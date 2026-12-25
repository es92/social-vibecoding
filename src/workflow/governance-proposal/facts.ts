// What the governance machine reads inside its transaction, after the
// instance lock: the issue and its app, the gate's inputs, the voter, and
// whether applying now would fail. Read fresh every event; nothing cached.

import type { Event, Tx } from '../kernel/index.ts';
import { electorate } from '../rules/electorate.ts';
import { appMetaFromRow, governanceFromRow } from '../rules/governance-gate.ts';
import { GOVERNANCE_KINDS as KINDS } from '../rules/governance-kinds.ts';
import type { RulesFacts } from '../rules/governance-rules.ts';
import { parseRepoAddress } from '../rules/github-url.ts';
import { connectionRefusal } from '../rules/app-connections.ts';
import { linkRefusal } from '../rules/app-links.ts';
import { addRefusal, readKeptGroups } from '../rules/community-apps.ts';
import { nameRefusal } from '../rules/community-name.ts';
import { missingProposalImage } from '../rules/illustrations.ts';
import { isWritableKey, normalizeValue, validateValue } from '../rules/platform-vars.ts';
import { decrypt } from '../rules/secrets.ts';
import type { GateInputs, Vote, Voter } from './gate.ts';

export const GOVERNANCE_KINDS: ReadonlySet<string> = new Set(KINDS);

export interface Issue {
  id: number;
  appId: number;
  kind: string;
  status: string;
  title: string;
  payload: Record<string, any>;
  createdBy: number | null;
  authorName: string | null;
  createdAt: string;
  githubIssueNumber: number | null;
  app: { slug: string; name: string; selfHosted: boolean; repo: { owner: string; repo: string } | null; locked: boolean };
  /** #6019: the thread it is in, and for a close vote the other requests still open in it. */
  threadId: number | null;
  threadRequests: number[];
}

export interface Facts {
  issue: Issue | null;
  gate: GateInputs | null;     // while the proposal is open
  voter: Voter | null;         // for VoteCast
  refusal: string | null;      // why applying now would fail
}

// The platform's own parser: https, ssh, a .git suffix, and dotted names.
function parseRepo(url: string | null): Issue['app']['repo'] {
  return parseRepoAddress(url || '');
}

// One vote on the proposal, as the facts read it.
interface VoteRow { userId: number; vote: string; reason: string | null; counts: boolean; admin: boolean }

// The issue, and its app as far as naming it goes. The row is locked:
// anything else that writes it (a row closed before the machine enrolled
// it, an app's deletion) waits for this transition, or this transition
// waits for it and sees the row closed. Only the locked row is read as it is after
// a wait; what decides the proposal is read after it (readOpen).
async function readIssue(tx: Tx, issueId: number) {
  const { rows: [r] } = await tx.query(
    `SELECT i.id, i.app_id, i.kind, i.status, i.title, i.payload, i.created_by, i.created_at,
            i.github_issue_number, u.username AS author_name, i.thread_id,
            a.slug, a.name, a.self_hosted, a.repo_url, a.locked
       FROM issues i
       JOIN apps a ON a.id = i.app_id
       LEFT JOIN users u ON u.id = i.created_by
      WHERE i.id = $1
        FOR UPDATE OF i`, [issueId]);
  if (!r) return null;
  const issue: Issue = {
    id: r.id, appId: r.app_id, kind: r.kind, status: r.status, title: r.title, payload: r.payload || {},
    createdBy: r.created_by, authorName: r.author_name, createdAt: new Date(r.created_at).toISOString(),
    githubIssueNumber: r.github_issue_number,
    app: { slug: r.slug, name: r.name, selfHosted: !!r.self_hosted, repo: parseRepo(r.repo_url), locked: !!r.locked },
    threadId: r.thread_id == null ? null : Number(r.thread_id),
    threadRequests: [],
  };
  // #6019: a vote to close covers its whole thread, so it closes every
  // request still open in it, not only the one it was filed on.
  if (issue.kind === 'close_issue' && issue.threadId) {
    const { rows } = await tx.query(
      `SELECT number FROM requests
        WHERE thread_id = $1 AND app_id = $2 AND state = 'open' AND number <> $3
        ORDER BY number`,
      [issue.threadId, issue.appId, Number(issue.payload.issueNumber) || 0]);
    issue.threadRequests = rows.map((row: any) => Number(row.number));
  }
  return issue;
}

// What decides an open proposal, read in a statement of its own AFTER the
// row lock: a statement keeps the snapshot it started with, so a vote or a
// settings change committed while this transition waited for the lock would
// be missing from a read folded into the locking statement. The app's
// settings, its lock and self-hosting, its community's size, and the votes.
//
// Each vote carries counts_toward_issue_outcome (the shared rule: identity,
// test accounts) and whether its voter is a full admin; the counts are taken
// from them once the electorate is known (countVotes).
async function readOpen(tx: Tx, issue: Issue, voterId: number | null) {
  const { rows: [r] } = await tx.query(
    `SELECT a.approver_policy, a.approvals_required, a.governance_rules, a.self_hosted, a.collab_visibility, a.locked,
            -- #4666: what a project's own rules read (rules/governance-rules.ts): its
            -- creator, everyone in its community, and its admins.
            a.created_by,
            (SELECT COUNT(*)::int FROM community_members cm WHERE cm.community_id = a.community_id) AS all_members,
            COALESCE((SELECT array_agg(ad.user_id) FROM app_admins ad WHERE ad.app_id = a.id), '{}') AS admin_ids,
            (SELECT COALESCE(json_agg(json_build_object(
                      'userId', v.user_id, 'vote', v.vote, 'reason', v.reason,
                      'counts', counts_toward_issue_outcome(v.user_id, v.issue_id),
                      'admin', COALESCE(vu.is_admin AND NOT vu.admin_readonly, FALSE))), '[]'::json)
               FROM issue_votes v JOIN users vu ON vu.id = v.user_id
              WHERE v.issue_id = $1) AS votes,
            CASE WHEN $2::int IS NOT NULL THEN counts_toward_issue_outcome($2::int, $1) END AS voter_counts,
            CASE WHEN $2::int IS NOT NULL
              THEN COALESCE((SELECT is_admin AND NOT admin_readonly FROM users WHERE id = $2::int), FALSE) END AS voter_admin,
            -- governance.communityMemberCount, for the member floor of a secret change
            CASE WHEN $3::boolean THEN (SELECT COUNT(*)::int FROM community_members m
                                         WHERE m.community_id = a.community_id) END AS member_count
       FROM apps a
      WHERE a.id = $4`,
    [issue.id, voterId, issue.kind === 'secret_change', issue.appId]);
  return r;
}

// services/governance.js qualifiedCounts, over the vote rows already read:
// a vote counts when counts_toward_issue_outcome holds and its voter is in
// the electorate (approverIds null: everyone); otherYes leaves out the
// author's own Yes (a null author: every Yes is someone else's).
export function countVotes(votes: VoteRow[], approverIds: number[] | null, authorId: number | null) {
  const counted = votes.filter((v) => v.counts && (approverIds === null || approverIds.includes(v.userId)));
  return {
    yes: counted.filter((v) => v.vote === 'up').length,
    no: counted.filter((v) => v.vote === 'down').length,
    otherYes: counted.filter((v) => v.vote === 'up' && v.userId !== authorId).length,
  };
}

// The electorate (rules/electorate.ts, which services/governance.js uses
// too), with the app row passed in so it costs one query.
async function readGate(tx: Tx, issue: Issue, v: any): Promise<{ gate: GateInputs; approverIds: number[] | null }> {
  const gov = governanceFromRow(v);
  const { active, approverIds } = await electorate(tx, issue.appId, gov, appMetaFromRow(v));
  const explicitApproval = issue.kind === 'secret_change';
  const votes = v.votes as VoteRow[];
  const counts = countVotes(votes, approverIds, issue.createdBy);
  // #4666: a project with rules decides by who voted, and by the facts its
  // rules read, all from the row above (governance.js rulesFacts is the same
  // read for every other path). The active people are not read here: a share
  // of a named group's active people counts the whole group instead, which
  // only ever asks for more yeses.
  let rulesFacts: RulesFacts | null = null;
  let voters: { yes: number[]; no: number[] } | null = null;
  if (gov.rules) {
    const rules = gov.rules;
    // #6669: a group an app keeps is read live, as every other path reads it.
    const kept = await readKeptGroups(tx, issue.appId, rules.groups.filter((g) => g.keptByApp).map((g) => g.key));
    rulesFacts = {
      creatorId: !v.self_hosted && v.created_by ? Number(v.created_by) : null,
      memberCount: Number(v.all_members) || 0,
      membersActive: active,
      adminIds: ((v.admin_ids || []) as unknown[]).map(Number).filter(Number.isFinite),
      groups: new Map(rules.groups.map((g) => [g.key, g.keptByApp ? kept.get(g.key)?.ids ?? [] : g.ids])),
      activeIds: null,
    };
    const counted = votes.filter((x) => x.counts);
    voters = {
      yes: counted.filter((x) => x.vote === 'up').map((x) => x.userId),
      no: counted.filter((x) => x.vote === 'down').map((x) => x.userId),
    };
  }
  return {
    approverIds,
    gate: {
      gov, active, yes: counts.yes, no: counts.no, otherYes: counts.otherYes,
      explicitApproval, memberCount: explicitApproval ? Number(v.member_count) || 0 : null,
      authorId: issue.createdBy, openedAt: issue.createdAt, locked: issue.app.locked,
      adminUpVoters: votes.filter((x) => x.vote === 'up' && x.admin).map((x) => x.userId),
      voters, rulesFacts,
    },
  };
}

function voterOf(r: any, userId: number, approverIds: number[] | null): Voter {
  const own = (r.votes as VoteRow[]).find((v) => v.userId === userId);
  const existing = own?.vote;
  return {
    userId,
    existing: (existing === 'up' || existing === 'down') ? existing as Vote : null,
    reason: own?.reason || null,
    qualifies: !!r.voter_counts && (approverIds === null || approverIds.includes(userId)),
    isAdmin: !!r.voter_admin,
  };
}

// The per-kind reasons [main] would fail (or loop) at apply time, checked
// up front so the proposal ends `refused` instead of staying open.
async function readRefusal(tx: Tx, issue: Issue, dataKey: string): Promise<string | null> {
  const p = issue.payload;
  switch (issue.kind) {
    case 'rename':
      return String(p.newName || '').trim() ? null : 'missing_new_name';
    case 'close_issue':
    case 'reopen_issue':
      return Number.isInteger(Number(p.issueNumber)) && Number(p.issueNumber) > 0 ? null : 'missing_issue_number';
    case 'maintenance_campaign':
      return typeof p.instructions === 'string' && p.instructions.trim() ? null : 'missing_instructions';
    case 'featured_illustration':
      return missingProposalImage(tx, issue.appId, p, issue.id);
    case 'community_app':
      return addRefusal(tx, issue.appId, p);
    case 'app_link':
      return linkRefusal(tx, issue.appId, p);
    case 'app_connection':
      return connectionRefusal(tx, issue.appId, p);
    case 'community_name':
      return nameRefusal(p);
    case 'thread_move': {
      // #6019: the move it votes on, still waiting for this vote.
      if (!(Number(p.moveId) > 0)) return 'missing_move';
      const { rows: [move] } = await tx.query('SELECT state FROM thread_moves WHERE id = $1', [Number(p.moveId)]);
      return move && move.state === 'voting' ? null : 'move_decided';
    }
    case 'secret_change': {
      const key = String(p.key || '').trim();
      if (!key) return 'missing_key';
      if (issue.app.selfHosted && !isWritableKey(key)) return 'unwritable';
      if (p.action === 'delete') return null;
      // Without the data key every value reads as unreadable: a fault of
      // this process's configuration, never a verdict on the proposal.
      if (!dataKey) throw new Error('The data encryption key is not configured; the proposed value cannot be read');
      const plaintext = decrypt(p.valueEnc, dataKey);
      if (!plaintext) return 'undecryptable';
      if (issue.app.selfHosted && validateValue(normalizeValue(plaintext))) return 'invalid_value';
      return null;
    }
    default:
      return 'not_governance';
  }
}

export async function readFacts(tx: Tx, issueId: number, event: Event<any>, open: boolean, dataKey: string): Promise<Facts> {
  const locked = await readIssue(tx, issueId);
  if (!locked || !open) return { issue: locked, gate: null, voter: null, refusal: null };
  const voterId = event.type === 'VoteCast' ? event.payload.userId as number : null;
  const now = await readOpen(tx, locked, voterId);
  const issue: Issue = { ...locked, app: { ...locked.app, selfHosted: !!now.self_hosted, locked: !!now.locked } };
  const { gate, approverIds } = await readGate(tx, issue, now);
  const voter = voterId === null ? null : voterOf(now, voterId, approverIds);
  return { issue, gate, voter, refusal: await readRefusal(tx, issue, dataKey) };
}
