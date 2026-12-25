// governance-proposal: one instance per governance row in `issues`
// (rules/governance-kinds.ts lists the kinds; a rename is only an old one). Votes, the gate, the apply and its follow-ups are
// transitions of this machine; see workflow-foundation's
// machine-governance-proposal.md for the design.

import { NONE, defineMachine, ok, reject } from '../kernel/index.ts';
import type {
  Check, DomainWrite, Event, Json, Machine, Outcome, Push, TransitionContext, Tx, WorkRequest,
  WorkResultPayload, WriteContext,
} from '../kernel/index.ts';
import { allowConnection } from '../rules/app-connections.ts';
import { turnLinkOn } from '../rules/app-links.ts';
import { setCommunityName } from '../rules/community-name.ts';
import { applyProposal } from '../rules/illustrations.ts';
import { applyMove } from '../rules/thread-moves.ts';
import { decrypt, encrypt } from '../rules/secrets.ts';
import { deleteValue, setValue } from '../rules/platform-vars.ts';
import { appUpdate, boardMoved, chatLine, issueUpdate as issuePush } from '../pushes.ts';
import { GOVERNANCE_KINDS, readFacts } from './facts.ts';
import type { Facts, Issue } from './facts.ts';
import { evaluate, nextCheck, withVote } from './gate.ts';
import type { Evaluation, Vote, Voter } from './gate.ts';

export const MACHINE = 'governance-proposal';
export const issueKey = (issueId: number) => `issue:${issueId}`;

// ── States ──────────────────────────────────────────────────────────────

interface Followup { kind: string; input: Json; status: 'pending' | 'done' | 'failed' | 'exhausted' | 'retried'; error?: string }

interface OpenData {
  issueId: number;
  kind: string;
  evaluation: Evaluation | null;
  targetCheck: string | null;        // work key of the close-issue target check in flight
  targetCheckedAt: string | null;
  // The gate passed (or an admin applied) and the target check decides:
  // admin null is the group vote.
  applyAfterCheck?: { admin: string | null; adminId?: number | null } | null;
}
interface ClosedData {
  issueId: number;
  kind: string;
  audit: Record<string, Json>;       // the keys projected into issues.payload
  followups: Record<string, Followup>;
}
export type GovState =
  | { name: 'open'; data: OpenData }
  | { name: 'applied' | 'refused' | 'withdrawn' | 'superseded'; data: ClosedData }
  | { name: typeof NONE; data: null };

type Closed = Exclude<GovState['name'], 'open' | typeof NONE>;

// ── Events ──────────────────────────────────────────────────────────────

const int = (v: unknown, what: string) => {
  if (!Number.isInteger(v) || (v as number) <= 0) throw new Error(`${what} must be a positive integer`);
  return v as number;
};
const person = (p: any) => ({ userId: int(p?.userId, 'userId'), username: String(p?.username || '') });

const EVENTS = {
  Filed: (p: any) => ({ issueId: int(p?.issueId, 'issueId') }),
  // `vote` null takes the voter's vote back. `exact` says the same side again
  // changes nothing, as on a change; without it (an event from before 25 Dec
  // 2026, or a tab opened before then) it takes the vote back.
  VoteCast: (p: any) => {
    if (p?.vote !== 'up' && p?.vote !== 'down' && p?.vote !== null) throw new Error('vote must be up, down or null');
    const reason = typeof p.reason === 'string' && p.reason.trim() ? p.reason.trim() : null;
    return { ...person(p), vote: p.vote as Vote | null, reason, ...(p.exact === true ? { exact: true } : {}) };
  },
  Evaluate: () => ({}),
  AdminApply: person,
  Withdraw: person,
  // #6601: the proposer swapped the waiting picture. `payload` is the
  // complete new record; the machine owns issues.payload, so the transition
  // writes it (title and description with it) rather than the route.
  Revise: (p: any) => {
    const record = p?.payload;
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('payload must be an object');
    if (typeof p?.title !== 'string' || typeof p?.description !== 'string') throw new Error('title and description are required');
    return { ...person(p), title: p.title as string, description: p.description as string, payload: record as Json };
  },
  TargetClosed: (p: any) => {
    const cause = p?.cause?.kind === 'pr-merge'
      ? { kind: 'pr-merge' as const, prNumber: int(p.cause.prNumber, 'prNumber') }
      : { kind: 'github-close' as const };
    return { issueNumber: int(p?.issueNumber, 'issueNumber'), cause };
  },
  RetryFollowup: (p: any) => {
    if (typeof p?.workKey !== 'string' || !p.workKey) throw new Error('workKey is required');
    return { workKey: p.workKey as string };
  },
  // app-delivery's answer to a secret change's redeploy (its request stays
  // open there after a failure, so a later deploy still answers Delivered).
  Delivered: (p: any) => ({ sha: typeof p?.sha === 'string' ? p.sha : null }),
  DeliveryFailed: (p: any) => ({ message: typeof p?.message === 'string' && p.message ? p.message : 'the deploy failed' }),
};

const DELIVERY = 'app-delivery';
// A message from a merge's follow-ups (merge-followups' issues.closeAfterMerge result).
const fromMerge = (e: Event<any>) => e.source.kind === 'message' && e.source.from.machine === 'merge-followups';
// A secret change's redeploy, asked of app-delivery: recorded as a
// follow-up of this kind, answered by message rather than by a work result.
const DELIVERY_FOLLOWUP = 'app-delivery';
// The rebuild a secret change ran itself before every deploy was
// app-delivery's: no item of it is left to run, and a follow-up of it in an
// old record is asked again of app-delivery.
const OWN_REBUILD = 'app.rebuildProduction';
// The follow-up kinds a retry can queue: those with a handler (services.ts).
const RETRYABLE_WORK: ReadonlySet<string> = new Set(['github.closeIssue', 'github.reopenIssue', 'governance.checkTarget', 'bot.requestsClosed', 'threads.closeChanges',
  'communityApps.make']);
const deliveryRequest = (appId: number) => ({
  to: { machine: DELIVERY, key: `app:${appId}` }, event: { type: 'DeployRequested', payload: { appId, reason: 'secret_change' } },
});

export interface MachineDeps {
  dataKey: string;               // config.dataEncryptionKey, to check a secret decrypts
  backstopMs?: number;           // re-evaluate an open proposal at least this often
  targetCheckMs?: number;        // how often an open close proposal checks its target on GitHub
}

// ── Copy ────────────────────────────────────────────────────────────────
//
// 15 Dec 2026: the lines a person reads call a request a request, as the
// rest of the platform does: "Request #N closed by group vote", "close
// proposal for request #N". Lines written before say "Issue"; every reader
// of them matches what is still true of both (services/story-history.js
// reads "closed by group vote" and "proposed closing"). The comment posted ON
// GitHub keeps the words it had: there the request is a GitHub issue.

function voteSubject(issue: Issue): string {
  const p = issue.payload;
  switch (issue.kind) {
    case 'rename': return `rename proposal "${p.newName || issue.title}"`;
    case 'secret_change': return `secret ${p.action === 'delete' ? 'removal' : 'change'} "${p.key || issue.title}"`;
    case 'close_issue': return `close proposal for request #${p.issueNumber || '?'}`;
    case 'reopen_issue': return `reopen proposal for request #${p.issueNumber || '?'}`;
    case 'maintenance_campaign': return `maintenance campaign "${p.title || issue.title}"`;
    case 'featured_illustration':
      return p.remove ? 'the proposal to remove the featured illustration' : 'the proposed featured illustration';
    case 'thread_move': return `the move "${issue.title}"`;
    case 'community_app': return `adding ${p.name || 'an app'} to the community`;
    case 'app_link': return `a public link for ${issue.app.name}`;
    case 'app_connection': return `letting ${p.readerName || 'an app'} read ${p.offerName || 'this app'}`;
    case 'community_name': return p.name ? `calling the community "${p.name}"` : `calling the community by its first app's name`;
    default: return `issue: "${issue.title}"`;
  }
}

const REFUSALS = new Map([
  ['missing_new_name', 'it names no new name.'],
  ['missing_issue_number', 'it names no request to close.'],
  ['missing_instructions', 'it has no instructions.'],
  ['no_image', 'it names no image.'],
  ['image_unavailable', 'the proposed image is no longer available.'],
  ['missing_key', 'it names no variable.'],
  ['unwritable', 'that variable is now set by the deploy from a GitHub secret and cannot be written here.'],
  ['undecryptable', 'its value can no longer be read.'],
  ['invalid_value', 'its value is not a valid value for that variable.'],
  ['missing_move', 'it names no move.'],
  ['move_decided', 'that move was decided some other way.'],
  ['missing_name', 'it names no app.'],
  ['community_full', 'this community has as many apps as it can have.'],
  ['template_gone', 'the template it would start from is no longer offered.'],
  ['missing_link', 'it names no link.'],
  ['link_is_on', 'that link is already on.'],
  ['app_is_public', 'anybody can already open this app.'],
  ['missing_connection', 'it does not say what would be read.'],
  ['connection_is_on', 'that was already allowed.'],
  ['reader_gone', 'the app that would read it is not in this community.'],
  ['missing_community_name', 'it says no name for the community.'],
]);

function appliedLine(issue: Issue, how: string, campaignTitle: string): string {
  const p = issue.payload;
  switch (issue.kind) {
    case 'rename': return `App renamed from "${issue.app.name}" to "${String(p.newName).trim()}" ${how}`;
    case 'featured_illustration':
      return p.proposed ? `Featured illustration changed ${how}` : `Featured illustration removed ${how}`;
    case 'close_issue': return `Request #${p.issueNumber} closed ${how}`;
    case 'reopen_issue': return `Request #${p.issueNumber} reopened ${how}`;
    case 'thread_move': return `${issue.title}: done ${how}`;
    case 'community_app': return `${p.name} added to the community ${how}. It is being set up.`;
    case 'app_link': return `Public link for ${issue.app.name} turned on ${how}`;
    case 'app_connection': return `${p.readerName} may now read ${p.offerName} from ${issue.app.name}, ${how}`;
    case 'community_name': return `The community is now called "${p.name || issue.app.name}" ${how}`;
    case 'maintenance_campaign':
      return `Maintenance campaign "${campaignTitle}" approved ${how}. `
        + 'The platform is now opening one PR per app. Progress is on the campaign dashboard.';
    default: {
      const verb = p.action === 'delete' ? 'removed' : 'set';
      return issue.app.selfHosted
        ? `Platform variable "${String(p.key).trim()}" ${verb} ${how}; takes effect on the platform's next deploy.`
        : `Secret "${String(p.key).trim()}" ${verb} ${how}; redeploying…`;
    }
  }
}

// ── Outcomes ────────────────────────────────────────────────────────────

const chat = (event: Event<any>, issue: Issue, content: string, thread: { type: string; ref: number }, msgType = 'system'): DomainWrite =>
  ({ type: 'chat', eventId: event.id, appId: issue.appId, content, msgType, thread });
const governanceThread = (issue: Issue) => ({ type: 'governance', ref: issue.id });
const issueUpdate = (issue: Issue, action: string, extra: Record<string, Json> = {}): Push =>
  issuePush({ action, appId: issue.appId, appSlug: issue.app.slug, issueId: issue.id, ...extra });

// The thread lines an outcome writes push themselves (the chat and vote
// writes), with the rows they inserted.
interface Extra { writes?: DomainWrite[]; push?: Push[] }

function close(
  name: Closed, issue: Issue, event: Event<any>, ctx: TransitionContext,
  audit: Record<string, Json>, extra: Extra & { work?: WorkRequest[]; asked?: { key: string; input: Json }[] },
): Outcome<GovState> {
  const work = [...(extra.work || [])];
  const asked = extra.asked || [];
  // The proposal's own GitHub twin (only legacy renames have one) closes with it.
  if (issue.githubIssueNumber && issue.app.repo) {
    work.push({ kind: 'github.closeIssue', key: 'twin', input: { ...issue.app.repo, number: issue.githubIssueNumber, comment: null } });
  }
  const followups: Record<string, Followup> = {};
  for (const w of work) followups[w.key] = { kind: w.kind, input: w.input, status: 'pending' };
  for (const a of asked) followups[a.key] = { kind: DELIVERY_FOLLOWUP, input: a.input, status: 'pending' };
  return {
    next: { name, data: { issueId: issue.id, kind: issue.kind, audit, followups } },
    writes: extra.writes,
    work,
    messages: asked.length ? [deliveryRequest(issue.appId)] : undefined,
    timer: null,
    // A request board changed: the Workshop re-places its cards.
    push: [...(extra.push || []), boardMoved(issueUpdate(issue, 'closed'))],
  };
}

function apply(
  issue: Issue, event: Event<any>, ctx: TransitionContext, e: Evaluation, refusal: string | null,
  by: { admin: string; adminId?: number | null } | null, extra: Extra,
): Outcome<GovState> {
  const at = ctx.now.toISOString();
  const tally = { upCount: e.yes, required: by ? e.yes : e.required, active: e.active };
  const writes = [...(extra.writes || [])];
  if (refusal) {
    const text = REFUSALS.get(refusal) || 'it can no longer be applied.';
    writes.push(chat(event, issue, `Proposal closed without applying: ${text}`, governanceThread(issue)));
    return close('refused', issue, event, ctx, { appliedAt: at, appliedBy: `refused:${refusal}`, ...tally }, { ...extra, writes });
  }
  const p = issue.payload;
  const how = by ? `by admin override (${by.admin})` : `by group vote (${tally.upCount}/${tally.required})`;
  const campaignTitle = String((typeof p.title === 'string' && p.title.trim()) || issue.title.replace(/^Maintenance campaign:\s*/, ''));
  const line = appliedLine(issue, how, campaignTitle);
  // The row is locked since the facts read it: its payload is current.
  writes.push({ type: 'apply', kind: issue.kind, issueId: issue.id, appId: issue.appId, selfHosted: issue.app.selfHosted,
    authorId: issue.createdBy, payload: issue.payload, campaignTitle, admin: by?.admin || null, adminId: by?.adminId ?? null,
    threadRequests: issue.kind === 'close_issue' ? (issue.threadRequests || []) : [] });
  writes.push(chat(event, issue, line, governanceThread(issue)));
  const work: WorkRequest[] = [];
  const asked: { key: string; input: Json }[] = [];
  const push: Push[] = [...(extra.push || [])];
  if (issue.kind === 'close_issue') {
    const n = Number(p.issueNumber);
    // #6019: a vote to close covers the whole thread: the request it was
    // filed on and every other request still open in the thread.
    const others = (issue.threadRequests || []).filter((m) => m !== n);
    writes.push(chat(event, issue, line, { type: 'issue', ref: n }));
    for (const m of others) writes.push(chat(event, issue, `Request #${m} closed with #${n} ${how}`, { type: 'issue', ref: m }));
    if (issue.app.repo) {
      let comment = by ? `Closed by admin override (${by.admin}) on Homeroom.` : `Closed by group vote (${tally.upCount}/${tally.required}) on Homeroom.`;
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (reason) comment += `\n\n${issue.authorName || 'The proposer'}'s reason: ${reason}`;
      work.push({ kind: 'github.closeIssue', key: 'target',
        input: { ...issue.app.repo, number: n, comment, marker: `homeroom-governance:${issueKey(issue.id)}:close`,
          appId: issue.appId, appSlug: issue.app.slug } });
      for (const m of others) {
        work.push({ kind: 'github.closeIssue', key: `target:${m}`,
          input: { ...issue.app.repo, number: m, comment, marker: `homeroom-governance:${issueKey(issue.id)}:close:${m}`,
            appId: issue.appId, appSlug: issue.app.slug } });
      }
    }
    // The Homeroom bot's proposals for that request come down once every
    // request they are linked to is closed (services/homeroom-bot-closed-requests.js).
    work.push({ kind: 'bot.requestsClosed', key: 'bot', input: { appId: issue.appId, closed: [n, ...others] } });
    // #6019: the changes up for a vote that would close one of those
    // requests lose to it, and close (a change closing nothing stays).
    if (issue.threadId) {
      work.push({ kind: 'threads.closeChanges', key: 'changes',
        input: { appId: issue.appId, threadId: issue.threadId, closedBy: n, closed: [n, ...others] } });
    }
  } else if (issue.kind === 'reopen_issue') {
    const n = Number(p.issueNumber);
    // The target's thread hears the result, as it heard the proposal start.
    writes.push(chat(event, issue, line, { type: 'issue', ref: n }));
    if (issue.app.repo) {
      let comment = by ? `Reopened by admin override (${by.admin}) on Homeroom.` : `Reopened by group vote (${tally.upCount}/${tally.required}) on Homeroom.`;
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (reason) comment += `\n\n${issue.authorName || 'The proposer'}'s reason: ${reason}`;
      work.push({ kind: 'github.reopenIssue', key: 'target',
        input: { ...issue.app.repo, number: n, comment, marker: `homeroom-governance:${issueKey(issue.id)}:reopen`,
          appId: issue.appId, appSlug: issue.app.slug } });
    }
  } else if (issue.kind === 'secret_change' && !issue.app.selfHosted) {
    asked.push({ key: 'rebuild', input: { appId: issue.appId } });
  } else if (issue.kind === 'rename') {
    push.push(appUpdate({ action: 'renamed', appId: issue.appId, slug: issue.app.slug,
      oldName: issue.app.name, newName: String(p.newName).trim() }));
  } else if (issue.kind === 'featured_illustration') {
    push.push(appUpdate({ action: 'illustration_changed', appId: issue.appId, slug: issue.app.slug,
      illustration: p.proposed || null }));
  } else if (issue.kind === 'community_app') {
    // Making an app reads files and asks the bot: work, not this transaction's.
    work.push({ kind: 'communityApps.make', key: 'make', input: { issueId: issue.id } });
  } else if (issue.kind === 'app_link' || issue.kind === 'app_connection') {
    push.push(appUpdate({ action: 'community_apps_changed', appId: issue.appId, slug: issue.app.slug }));
  } else if (issue.kind === 'community_name') {
    push.push(appUpdate({ action: 'community_named', appId: issue.appId, slug: issue.app.slug,
      communityName: p.name || null, appName: issue.app.name }));
  }
  // A maintenance campaign is started by the apply's own write: it inserts
  // the campaign's row and messages the campaign machine (src/workflow/campaign/).
  const audit = { appliedAt: at, appliedBy: by ? `admin:${by.admin}` : 'group-vote', ...tally };
  return close('applied', issue, event, ctx, audit, { writes, work, asked, push });
}

// What a VoteCast does to the voter's one vote: `cast` it (new, or the other
// side), take it `back`, give it new words (`reason`), or nothing (`none`).
type VoteMove = 'cast' | 'back' | 'reason' | 'none';
function voteMove(voter: Voter, p: { vote: Vote | null; reason: string | null; exact?: boolean }): VoteMove {
  if (p.vote === null) return voter.existing ? 'back' : 'none';
  if (voter.existing !== p.vote) return 'cast';
  if (!p.exact) return 'back';
  return p.reason && p.reason !== voter.reason ? 'reason' : 'none';
}

type Timing = Required<Pick<MachineDeps, 'backstopMs' | 'targetCheckMs'>>;

// A close proposal applies only once a target check finds the issue still
// open on GitHub: an issue closed there by hand is announced by nothing
// else. [main] read its cached open-issue list at apply time and applied
// anyway when that read failed; a failed check here does the same.
const checksTarget = (issue: Issue) =>
  issue.kind === 'close_issue' && !!issue.app.repo && Number(issue.payload.issueNumber) > 0;

// Start a target check, unless one is in flight (its result decides too).
function targetCheckWork(data: OpenData, issue: Issue, ctx: TransitionContext): WorkRequest[] {
  if (data.targetCheck) return [];
  data.targetCheck = `target-check:${ctx.version + 1}`;
  return [{ kind: 'governance.checkTarget', key: data.targetCheck,
    input: { ...issue.app.repo!, number: Number(issue.payload.issueNumber) } }];
}

// Stay open until the target check answers, then apply as `by` says.
function awaitTarget(
  s: { data: OpenData }, issue: Issue, e: Evaluation, ctx: TransitionContext, timing: Timing,
  by: { admin: string | null; adminId?: number | null }, extra: Extra = {},
): Outcome<GovState> {
  const data: OpenData = { ...s.data, evaluation: e, applyAfterCheck: by };
  return {
    next: { name: 'open', data }, writes: extra.writes, push: extra.push, work: targetCheckWork(data, issue, ctx),
    timer: { at: new Date(ctx.now.getTime() + timing.backstopMs), event: { type: 'Evaluate' } },
  };
}

// Evaluate the gate (with this event's vote folded in, if any) and either
// apply or stay open with the next check armed. `confirmed`: a target check
// has just answered.
function decide(
  s: { name: 'open'; data: OpenData }, event: Event<any>, f: Facts, ctx: TransitionContext,
  timing: Timing, gate = f.gate!, extra: Extra = {}, confirmed = false,
): Outcome<GovState> {
  const issue = f.issue!;
  const e = evaluate(gate, ctx.now);
  const admin = s.data.applyAfterCheck?.admin ? s.data.applyAfterCheck : null;
  if (e.mergeable && (confirmed || !checksTarget(issue))) return apply(issue, event, ctx, e, f.refusal, null, extra);
  if (e.mergeable || admin) return awaitTarget(s, issue, e, ctx, timing, admin || { admin: null }, extra);
  const data: OpenData = { ...s.data, evaluation: e, applyAfterCheck: null };
  const stale = !data.targetCheckedAt || ctx.now.getTime() - Date.parse(data.targetCheckedAt) >= timing.targetCheckMs;
  const work = checksTarget(issue) && stale ? targetCheckWork(data, issue, ctx) : [];
  return {
    next: { name: 'open', data }, writes: extra.writes, push: extra.push, work,
    timer: { at: nextCheck(e, ctx.now, timing.backstopMs), event: { type: 'Evaluate' } },
  };
}

function supersede(issue: Issue, event: Event<any>, ctx: TransitionContext, cause: { kind: string; prNumber?: number }) {
  const n = issue.payload.issueNumber;
  const line = cause.kind === 'pr-merge'
    ? `Close proposal for request #${n} resolved automatically: PR #${cause.prNumber} closed the request`
    : `Close proposal for request #${n} resolved automatically: the request was closed on GitHub`;
  return close('superseded', issue, event, ctx,
    { supersededAt: ctx.now.toISOString(), supersededBy: cause.kind === 'pr-merge' ? `pr-merge:#${cause.prNumber}` : 'github-close' },
    { writes: [chat(event, issue, line, governanceThread(issue))] });
}

// A follow-up result on a closed proposal updates its record.
// A closed request tells open boards to re-read their database-backed list.
function followupResult(s: { name: Closed; data: ClosedData }, e: Event<WorkResultPayload>, status: Followup['status']): Outcome<GovState> {
  const prev = s.data.followups[e.payload.workKey]!;
  const followups = { ...s.data.followups, [e.payload.workKey]: { ...prev, status, ...(e.payload.error ? { error: e.payload.error.message } : {}) } };
  const input = (prev.input || {}) as Record<string, Json>;
  const synced = status === 'done' && (e.payload.kind === 'github.closeIssue' || e.payload.kind === 'github.reopenIssue')
    && !(e.payload.result as { gone?: boolean } | null)?.gone;
  return {
    next: { name: s.name, data: { ...s.data, followups } },
    push: synced ? [
      boardMoved(issuePush({ action: 'github_synced', appSlug: input.appSlug ?? null, appId: input.appId ?? null,
        source: e.payload.kind === 'github.reopenIssue' ? 'reopen_issue_vote' : 'close_issue_vote' })),
    ] : undefined,
  };
}

// Something other than this machine closed or deleted the issue row: it
// was closed before the machine enrolled it (the old paths, before they were
// deleted, or a write in the moment between filing and enrolling), or the
// app was deleted. The proposal ends without applying, and the row, which
// already says what happened, is left as it is (see project).
const OUTSIDE = new Set(['closed_outside', 'issue_gone']);
const outside = (f: Facts) => (!f.issue ? 'issue_gone' : f.issue.status !== 'open' ? 'closed_outside' : null);

function endOutside(s: { data: OpenData }, cause: string, ctx: TransitionContext): Outcome<GovState> {
  return {
    next: { name: 'superseded', data: { issueId: s.data.issueId, kind: s.data.kind,
      audit: { supersededAt: ctx.now.toISOString(), supersededBy: cause }, followups: {} } },
    timer: null,
  };
}

// Every transition from `open` checks that first.
function watchingOutside(t: { guard?: (s: any, e: Event<any>, f: Facts, ctx: TransitionContext) => Check;
  to: (s: any, e: Event<any>, f: Facts, ctx: TransitionContext) => Outcome<GovState> }) {
  return {
    guard: (s: any, e: Event<any>, f: Facts, ctx: TransitionContext) => (outside(f) || !t.guard ? ok() : t.guard(s, e, f, ctx)),
    to: (s: any, e: Event<any>, f: Facts, ctx: TransitionContext) => {
      const cause = outside(f);
      return cause ? endOutside(s, cause, ctx) : t.to(s, e, f, ctx);
    },
  };
}

// app-delivery's answer settles the newest redeploy asked of it: a failure
// leaves the request open there, so a later Delivered still marks it done.
const fromDelivery = (s: any, e: Event<any>): Check =>
  (e.source.kind === 'message' && e.source.from.machine === DELIVERY && askedKey(s.data) ? ok() : reject('not_asked'));
function askedKey(d: ClosedData): string | null {
  const keys = Object.keys(d.followups).filter((k) => d.followups[k].kind === DELIVERY_FOLLOWUP
    && ['pending', 'failed'].includes(d.followups[k].status));
  return keys.length ? keys[keys.length - 1] : null;
}
function deliveryAnswer(s: { name: Closed; data: ClosedData }, status: 'done' | 'failed', message: string | null): Outcome<GovState> {
  const key = askedKey(s.data)!;
  const prev = s.data.followups[key];
  const followups = { ...s.data.followups, [key]: { ...prev, status, ...(message ? { error: message } : {}) } };
  return { next: { name: s.name, data: { ...s.data, followups } } };
}

const pendingFollowup = (s: any, e: Event<WorkResultPayload>): Check =>
  s.data.followups[e.payload.workKey]?.status === 'pending' ? ok() : reject('stale_result');

// ── The machine ─────────────────────────────────────────────────────────

export function governanceProposal(deps: MachineDeps): Machine<GovState, Facts> {
  const timing = { backstopMs: deps.backstopMs ?? 10 * 60 * 1000, targetCheckMs: deps.targetCheckMs ?? 60 * 60 * 1000 };
  const user = (e: Event<any>) => e.actor === `user:${e.payload.userId}`;
  const closedRow = {
    '*': { ignore: 'not_open' },
    WorkSucceeded: { guard: pendingFollowup, to: (s: any, e: Event<any>) => followupResult(s, e, 'done') },
    WorkFailed: { guard: pendingFollowup, to: (s: any, e: Event<any>) => followupResult(s, e, 'failed') },
    WorkExhausted: { guard: pendingFollowup, to: (s: any, e: Event<any>) => followupResult(s, e, 'exhausted') },
    Delivered: { guard: fromDelivery, to: (s: any, e: Event<any>) => deliveryAnswer(s, 'done', null) },
    DeliveryFailed: { guard: fromDelivery, to: (s: any, e: Event<any>) => deliveryAnswer(s, 'failed', e.payload.message) },
    RetryFollowup: {
      guard: (s: any, e: Event<any>) => {
        const f = s.data.followups[e.payload.workKey];
        const retryable = !!f && (f.kind === DELIVERY_FOLLOWUP || f.kind === OWN_REBUILD || RETRYABLE_WORK.has(f.kind));
        return retryable && ['failed', 'exhausted'].includes(f.status) ? ok() : reject('not_retryable');
      },
      to: (s: any, e: Event<any>, f: Facts, ctx: TransitionContext): Outcome<GovState> => {
        const prev = s.data.followups[e.payload.workKey] as Followup;
        const key = `${e.payload.workKey.replace(/~\d+$/, '')}~${ctx.version + 1}`;
        const followups = { ...s.data.followups, [e.payload.workKey]: { ...prev, status: 'retried' }, [key]: { ...prev, status: 'pending' } };
        // A redeploy is asked of app-delivery again (also one this machine
        // rebuilt itself, before every deploy was app-delivery's).
        if (prev.kind === DELIVERY_FOLLOWUP || prev.kind === OWN_REBUILD) {
          const asked = { kind: DELIVERY_FOLLOWUP, input: prev.input, status: 'pending' as const };
          return { next: { name: s.name, data: { ...s.data, followups: { ...followups, [key]: asked } } },
            messages: [deliveryRequest(Number((prev.input as any).appId))] };
        }
        // The retry starts from the failed item's checkpoint: a close that
        // already commented does not comment again.
        return {
          next: { name: s.name, data: { ...s.data, followups } },
          work: [{ kind: prev.kind, key, input: prev.input, continues: e.payload.workKey }],
        };
      },
    },
  } as const;
  const targetCheckResult = (status: 'done' | 'failed') => ({
    guard: (s: any, e: Event<WorkResultPayload>) => (s.data.targetCheck === e.payload.workKey ? ok() : reject('stale_result')),
    to: (s: any, e: Event<WorkResultPayload>, f: Facts, ctx: TransitionContext): Outcome<GovState> => {
      const result = e.payload.result as { open?: boolean } | undefined;
      if (status === 'done' && result?.open === false && f.issue) return supersede(f.issue, e, ctx, { kind: 'github-close' });
      const checked = { name: 'open' as const, data: { ...s.data, targetCheck: null, targetCheckedAt: ctx.now.toISOString() } };
      const pending = (s.data as OpenData).applyAfterCheck;
      if (!pending) return { next: checked };
      // Still open (or GitHub could not say): apply as the gate or the admin decided.
      if (pending.admin) return apply(f.issue!, e, ctx, evaluate(f.gate!, ctx.now), f.refusal, { admin: pending.admin, adminId: pending.adminId ?? null }, {});
      return decide(checked, e, f, ctx, timing, f.gate!, {}, true);
    },
  });

  return defineMachine<GovState, Facts>({
    name: MACHINE,
    // 2: campaign.run work (the startCampaign notifier went), the issue lists'
    // push, the forcing admin as a platform variable's author. 3: a secret
    // change's redeploy asked of app-delivery (Delivered, DeliveryFailed).
    // 4: bot.requestsClosed work on a close vote's apply. 5: every secret
    // change's redeploy is asked of app-delivery (an app.rebuildProduction
    // item from before hands off to it). 6: a maintenance campaign is
    // started by a message to the campaign machine, not campaign.run work.
    // 7: a merge's follow-ups file and supersede a close proposal by
    // message. During a rollout an older Pod leaves the instances a newer
    // version wrote alone. 8: the proposer can replace a waiting
    // featured-illustration change in place (Revise). 9: a community's votes
    // about its apps (community_app, app_link, app_connection), and
    // communityApps.make work. 10: a vote on the community's own name
    // (community_name). 11: a vote that says it is `exact`, a vote taken back
    // (`vote` null), and a vote's new words (voteReason).
    version: 11,
    events: EVENTS,
    create: ['Filed'],
    // What web appends: a proposal filed, a vote, a withdrawal, a replacement
    // of a waiting illustration, an admin's apply, and the admin console's
    // Re-check now and Retry follow-up.
    web: ['Filed', 'VoteCast', 'Evaluate', 'AdminApply', 'Withdraw', 'Revise', 'RetryFollowup'],
    terminal: ['applied', 'refused', 'withdrawn', 'superseded'],
    decode: (row) => ({ name: row.state, data: row.data } as GovState),
    facts: (tx, state, event, ctx) => {
      // Before Filed, only Filed names the issue; any other event (one a
      // route sends to a row not enrolled yet) reads it off the key.
      const issueId = state.data ? state.data.issueId : event.payload.issueId ?? Number(ctx.key.slice('issue:'.length));
      return readFacts(tx, issueId, event, state.name === 'open' || state.name === NONE, deps.dataKey);
    },
    authorize: {
      // A merge's follow-ups file a close proposal whose target it saw
      // closed, then tell it (TargetClosed): messages, in its transaction.
      Filed: (e) => (['route', 'system', 'admin'].includes(e.source.kind) || fromMerge(e) ? ok() : reject('not_allowed')),
      VoteCast: (e) => (e.source.kind === 'route' && user(e) ? ok() : reject('not_the_voter')),
      Evaluate: (e) => (e.source.kind === 'timer' || e.source.kind === 'admin' ? ok() : reject('internal_only')),
      AdminApply: (e) => (e.source.kind === 'admin' && user(e) ? ok() : reject('admin_only')),
      Withdraw: (e, f) => (user(e) && f.issue?.createdBy === e.payload.userId ? ok() : reject('not_author')),
      // #6601: only the proposition's author replaces their waiting change,
      // the same rule Withdraw uses. The route has already written the new
      // record and cleared the votes; this re-evaluates the gate and says so.
      Revise: (e, f) => (e.source.kind === 'route' && user(e) && f.issue?.createdBy === e.payload.userId
        ? ok() : reject('not_author')),
      TargetClosed: (e) => (e.source.kind === 'system' || e.source.kind === 'route' || fromMerge(e) ? ok() : reject('internal_only')),
      RetryFollowup: (e) => (e.source.kind === 'admin' ? ok() : reject('admin_only')),
      Delivered: (e) => (e.source.kind === 'message' && e.source.from.machine === DELIVERY ? ok() : reject('internal_only')),
      DeliveryFailed: (e) => (e.source.kind === 'message' && e.source.from.machine === DELIVERY ? ok() : reject('internal_only')),
    },
    transitions: {
      [NONE]: {
        Filed: {
          guard: (s, e, f) => (!f.issue ? reject('no_issue')
            : !GOVERNANCE_KINDS.has(f.issue.kind) ? reject('not_governance')
              : f.issue.status !== 'open' ? reject('not_open') : ok()),
          to: (s, e, f, ctx) => decide(
            { name: 'open', data: { issueId: f.issue!.id, kind: f.issue!.kind, evaluation: null, targetCheck: null, targetCheckedAt: null, applyAfterCheck: null } },
            e, f, ctx, timing),
        },
      },
      open: {
        Filed: { ignore: 'already_filed' },
        VoteCast: watchingOutside({
          // A No may carry its line; a lineless No is a vote like any other.
          to: (s, e, f, ctx) => {
            const issue = f.issue!;
            const move = voteMove(f.voter!, e.payload);
            if (move === 'none') return decide(s as any, e, f, ctx, timing);
            const r = e.payload.reason;
            if (move === 'reason') {
              // The same vote with new words: the roster reads the row, and
              // nothing is announced or counted again.
              return decide(s as any, e, f, ctx, timing, f.gate!, {
                writes: [{ type: 'voteReason', issueId: issue.id, userId: e.payload.userId, reason: r }],
                push: [issueUpdate(issue, 'voted', { vote: e.payload.vote })],
              });
            }
            const vote: Vote | null = move === 'back' ? null : e.payload.vote;
            // The vote, its events row and its thread line are one statement.
            const line = vote
              ? chat(e, issue, `${e.payload.username} voted ${vote === 'up' ? 'yes' : 'no'} on ${voteSubject(issue)}${r ? `: “${r}”` : ''}`, governanceThread(issue), 'vote')
              : null;
            const writes: DomainWrite[] = [{ type: 'vote', issueId: issue.id, appId: issue.appId, userId: e.payload.userId, vote, reason: r, line }];
            // The vote's own line stays in the thread, as a change's does;
            // this one says it no longer stands.
            if (!vote) writes.push(chat(e, issue, `${e.payload.username} took back their vote on ${voteSubject(issue)}`, governanceThread(issue)));
            // The Workshop re-places the board's cards. A vote cast is scored for
            // "Vote on a change" by the route once it is accepted (routes/issues.js),
            // as a vote on a request or a change is.
            const push = [boardMoved(issueUpdate(issue, 'voted', vote ? { vote } : { toggled: true }))];
            return decide(s as any, e, f, ctx, timing, withVote(f.gate!, f.voter!, vote), { writes, push });
          },
        }),
        Evaluate: watchingOutside({ to: (s, e, f, ctx) => decide(s as any, e, f, ctx, timing) }),
        AdminApply: watchingOutside({
          guard: (s, e, f) => (f.issue!.kind === 'rename' ? reject('not_admin_appliable') : ok()),
          to: (s, e, f, ctx) => (checksTarget(f.issue!)
            ? awaitTarget(s, f.issue!, evaluate(f.gate!, ctx.now), ctx, timing, { admin: e.payload.username, adminId: e.payload.userId })
            : apply(f.issue!, e, ctx, evaluate(f.gate!, ctx.now), f.refusal, { admin: e.payload.username, adminId: e.payload.userId }, {})),
        }),
        Withdraw: watchingOutside({
          to: (s, e, f, ctx) => close('withdrawn', f.issue!, e, ctx,
            { withdrawnAt: ctx.now.toISOString(), withdrawnBy: e.payload.username },
            { writes: [chat(e, f.issue!, `${e.payload.username} withdrew their proposal: "${f.issue!.title}"`, governanceThread(f.issue!))] }),
        }),
        // #6601: the proposer swapped the waiting picture. The route has
        // already replaced the pending bytes and deleted the old votes; this
        // writes the new record (the machine owns issues.payload) and
        // re-evaluates the gate from the empty tally.
        Revise: watchingOutside({
          guard: (s, e, f) => (f.issue!.kind === 'featured_illustration' ? ok() : reject('not_revisable')),
          to: (s, e, f, ctx) => {
            // The facts were read before this transition's write; decide on
            // the new record, so an apply (a zero-vote quorum) applies it.
            const issue = { ...f.issue!, title: e.payload.title, payload: e.payload.payload };
            return decide(s as any, e, { ...f, issue }, ctx, timing, f.gate!, {
              writes: [
                { type: 'revise', issueId: issue.id, title: e.payload.title, description: e.payload.description, payload: e.payload.payload },
                chat(e, issue, `${e.payload.username} changed the proposed picture. `
                  + 'Votes cast before the change were cleared.', governanceThread(issue)),
              ],
              push: [boardMoved(issueUpdate(issue, 'updated'))],
            });
          },
        }),
        TargetClosed: watchingOutside({
          guard: (s, e, f) => (f.issue!.kind === 'close_issue' && Number(f.issue!.payload.issueNumber) === e.payload.issueNumber
            ? ok() : reject('not_target')),
          to: (s, e, f, ctx) => supersede(f.issue!, e, ctx, e.payload.cause),
        }),
        RetryFollowup: { ignore: 'no_followups' },
        Delivered: { ignore: 'not_asked' },
        DeliveryFailed: { ignore: 'not_asked' },
        WorkSucceeded: watchingOutside(targetCheckResult('done')),
        WorkFailed: watchingOutside(targetCheckResult('failed')),
        WorkExhausted: watchingOutside(targetCheckResult('failed')),
      },
      applied: closedRow,
      refused: closedRow,
      withdrawn: closedRow,
      superseded: closedRow,
    },
    writes: {
      vote: writeVote,
      voteReason: async (tx, w) => {
        await tx.query('UPDATE issue_votes SET reason = $3 WHERE issue_id = $1 AND user_id = $2', [w.issueId, w.userId, w.reason]);
      },
      // #6601: the new record of a waiting picture change. The machine owns
      // the row's payload, so the route asks rather than writing it itself.
      revise: async (tx, w) => {
        await tx.query(
          `UPDATE issues SET title = $2, description = $3, payload = $4::jsonb WHERE id = $1`,
          [w.issueId, w.title, w.description, JSON.stringify(w.payload)]);
      },
      chat: async (tx, w, ctx) => {
        const { rows: [row] } = await tx.query(
          `INSERT INTO chat_messages (app_id, content, msg_type, metadata, thread_type, thread_ref)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, app_id, content, msg_type, metadata, thread_type, thread_ref, created_at`, chatValues(w));
        ctx.push(chatLine(row));
      },
      apply: (tx, w, ctx) => applyKind(tx, w, deps.dataKey, ctx),
    },
    async project(tx, before, after) {
      // On entering a closed state, from open or straight from Filed (a
      // proposal already decided, or already broken, when it is enrolled).
      if (after.name === 'open' || before.name === after.name) return;
      const data = after.data as ClosedData;
      if (OUTSIDE.has(String(data.audit.supersededBy))) return;
      // A secret's ciphertext never outlives the proposal, however it ended.
      await tx.query(
        `UPDATE issues i
            SET status = 'closed',
                payload = (CASE WHEN i.kind = 'secret_change' THEN i.payload - 'valueEnc' ELSE i.payload END)
                          || $2::jsonb
                          || CASE WHEN i.kind = 'maintenance_campaign' AND $3::boolean THEN COALESCE(
                               (SELECT jsonb_build_object('campaignId', c.id) FROM maintenance_campaigns c
                                 WHERE c.issue_id = i.id ORDER BY c.id DESC LIMIT 1), '{}'::jsonb)
                             ELSE '{}'::jsonb END
          WHERE i.id = $1`,
        [data.issueId, JSON.stringify(data.audit), after.name === 'applied']);
    },
    // What the vote and admin-apply routes answer, recorded with the receipt
    // so a retried request gets the answer it got the first time. What a
    // vote did to the voter's earlier one is read off the facts (voteMove):
    // taken back, new words, or nothing. A vote on a row closed outside the
    // machine recorded nothing.
    async reply(tx, event, after, ctx, facts): Promise<Json | undefined> {
      if (event.type !== 'VoteCast' && event.type !== 'AdminApply') return undefined;
      if (event.type === 'VoteCast' && facts.issue?.status === 'open' && facts.voter) {
        const move = voteMove(facts.voter, event.payload);
        if (move === 'back') return { toggled: true, was: facts.voter.existing };
        if (move === 'none') return { unchanged: true };
        if (move === 'reason') return { reasonUpdated: true };
      }
      return { result: await kindResult(tx, after, facts) };
    },
  });
}

// ── Domain writes ───────────────────────────────────────────────────────

// The per-kind result the client has always read off a vote or an admin
// apply: { applied, superseded, refused, awaitingAdmin, ... }. It is what
// the projection wrote into the row: the payload the facts read, and the
// audit (only a campaign's id, set by the projection, is read back).
async function kindResult(tx: Tx, after: GovState, facts: Facts): Promise<Json> {
  if (after.name === 'open') {
    const e: Partial<Evaluation> = after.data.evaluation || {};
    return { applied: false, awaitingAdmin: e.waiting === 'awaiting_admin', upCount: e.yes, required: e.required,
      active: e.active, windowEndsAt: e.windowEndsAt, waitingForWindow: e.waiting === 'waiting_for_window',
      checkingTarget: !!after.data.applyAfterCheck } as Json;
  }
  if (after.name === 'superseded') return { applied: false, superseded: true };
  const audit = (after.data as ClosedData).audit;
  if (after.name === 'applied') {
    const p = facts.issue?.payload || {};
    const campaignId = facts.issue?.kind === 'maintenance_campaign'
      ? (await tx.query('SELECT payload->\'campaignId\' AS id FROM issues WHERE id = $1', [facts.issue.id])).rows[0]?.id
      : undefined;
    return { applied: true, issueNumber: p.issueNumber, newName: p.newName, campaignId,
      illustration: p.proposed || null, upCount: audit.upCount, required: audit.required, active: audit.active } as Json;
  }
  if (after.name === 'refused') return { applied: false, refused: true, error: String(audit.appliedBy || '').replace(/^refused:/, '') };
  return { applied: false };
}

const chatValues = (w: any) => [w.appId, w.content, w.msgType, JSON.stringify({ wfEvent: w.eventId }), w.thread.type, w.thread.ref];

// One statement: the vote, its `events` row and its thread line. A flip
// replaces the line: the old sentence argued for the side this vote left.
async function writeVote(tx: Tx, w: any, ctx: WriteContext) {
  if (!w.vote) {
    await tx.query('DELETE FROM issue_votes WHERE issue_id = $1 AND user_id = $2', [w.issueId, w.userId]);
    return;
  }
  const line = w.line ? chatValues(w.line) : [null, null, null, null, null, null];
  const { rows } = await tx.query(
    `WITH voted AS (
       INSERT INTO issue_votes (issue_id, user_id, vote, reason) VALUES ($1, $2, $3, $4)
       ON CONFLICT (issue_id, user_id) DO UPDATE
         SET vote = EXCLUDED.vote, reason = EXCLUDED.reason, created_at = NOW()
       RETURNING id),
     logged AS (
       INSERT INTO events (user_id, app_id, event_type, metadata)
       SELECT $2, $5, $6, jsonb_build_object('vote', $3::text, 'issueId', $1::int, 'issueVoteId', voted.id) FROM voted),
     line AS (
       INSERT INTO chat_messages (app_id, content, msg_type, metadata, thread_type, thread_ref)
       SELECT $7, $8, $9, $10::jsonb, $11, $12 WHERE $8::text IS NOT NULL
       RETURNING id, app_id, content, msg_type, metadata, thread_type, thread_ref, created_at)
     SELECT * FROM line`,
    [w.issueId, w.userId, w.vote, w.reason, w.appId, 'issue_vote_cast', ...line]);
  for (const row of rows) ctx.push(chatLine(row));
}

// The kind's own change, in the transaction that closes the proposal.
async function applyKind(tx: Tx, w: any, dataKey: string, ctx?: WriteContext) {
  const p = w.payload || {};
  switch (w.kind) {
    case 'rename': {
      const { rows: [renamed] } = await tx.query('UPDATE apps SET name = $1 WHERE id = $2 RETURNING framework', [String(p.newName).trim(), w.appId]);
      // An app made on the new framework shows its name in its built
      // frontend: a release made again, from the serving commit, carries it.
      if (Number(renamed?.framework) === 2 && ctx) {
        ctx.message({ to: { machine: 'framework2-release', key: `app:${w.appId}` },
          event: { type: 'ReleaseRequested', payload: { appId: w.appId, reason: 'rename' } }, appId: w.appId });
      }
      return;
    }
    case 'featured_illustration':
      await applyProposal(tx, w.appId, p, w.issueId);
      return;
    case 'community_app':
      return;   // the follow-up makes it
    case 'app_link':
      await turnLinkOn(tx, { appId: w.appId, kind: p.linkKind, issueId: w.issueId, createdBy: w.authorId });
      return;
    case 'app_connection':
      await allowConnection(tx, w.appId, p, w.issueId);
      return;
    case 'community_name':
      await setCommunityName(tx, w.appId, p.name);
      return;
    case 'close_issue': {
      // The platform's open twin rows for the target, and its open bounties
      // (no merged PR, so nobody earns them). #6019: every request still
      // open in its thread goes with it.
      const numbers = [Number(p.issueNumber), ...(Array.isArray(w.threadRequests) ? w.threadRequests.map(Number) : [])];
      await tx.query(
        `UPDATE issues SET status = 'closed'
          WHERE app_id = $1 AND github_issue_number = ANY($2::int[]) AND status = 'open' AND kind = 'general'`,
        [w.appId, numbers]);
      await tx.query(
        `UPDATE issue_bounties SET status = 'voided', awarded_at = NOW()
          WHERE app_id = $1 AND github_issue_number = ANY($2::int[]) AND status = 'open'`,
        [w.appId, numbers]);
      return;
    }
    case 'reopen_issue': {
      // #6000: the platform's twin rows for the target come back. Bounties
      // stay returned; people can pledge again once it is open.
      await tx.query(
        `UPDATE issues SET status = 'open'
          WHERE app_id = $1 AND github_issue_number = $2 AND status = 'closed' AND kind = 'general'`,
        [w.appId, Number(p.issueNumber)]);
      return;
    }
    case 'maintenance_campaign': {
      const targetFilter = Array.isArray(p.targetFilter) && p.targetFilter.length ? p.targetFilter : null;
      const { rows: [c] } = await tx.query(
        `INSERT INTO maintenance_campaigns (issue_id, title, instructions, target_filter, status, created_by)
         VALUES ($1, $2, $3, $4, 'running', $5) RETURNING id`,
        [w.issueId, w.campaignTitle.slice(0, 300), p.instructions.trim(),
          targetFilter ? JSON.stringify(targetFilter) : null, w.authorId]);
      // Only this write knows the row's id, which names the campaign's instance.
      ctx!.message({ to: { machine: 'campaign', key: `campaign:${c.id}` }, event: { type: 'Start', payload: { campaignId: Number(c.id) } } });
      return;
    }
    case 'secret_change':
      await applySecret(tx, w, p, w.authorId, dataKey);
      return;
    case 'thread_move':
      // #6019: the threads' rows move (rules/thread-moves.ts), once.
      await applyMove(tx, Number(p.moveId));
      return;
    default:
      throw new Error(`governance-proposal: no apply for kind ${w.kind}`);
  }
}

async function applySecret(tx: Tx, w: any, p: any, createdBy: number | null, dataKey: string) {
  const key = String(p.key).trim();
  const isPrivate = !!(p.private || p.sensitive);
  if (p.action === 'delete') {
    if (w.selfHosted) await deleteValue(tx, w.appId, key);
    else await tx.query('DELETE FROM app_secrets WHERE app_id = $1 AND key = $2', [w.appId, key]);
  } else {
    const plaintext = decrypt(p.valueEnc, dataKey)!;
    if (w.selfHosted) {
      // The DAO re-encrypts, re-checks writability and takes `private` from the declaration.
      await setValue(tx, w.appId, key, plaintext, { userId: createdBy, dataKey });
    } else {
      await tx.query(
        `INSERT INTO app_secrets (app_id, key, value_enc, value_last4, updated_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (app_id, key)
         DO UPDATE SET value_enc = EXCLUDED.value_enc, value_last4 = EXCLUDED.value_last4,
                       updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
        [w.appId, key, encrypt(plaintext, dataKey), isPrivate ? null : plaintext.slice(-4), createdBy]);
    }
  }
  if (w.selfHosted) {
    // One event type for a platform-variable change whichever path wrote
    // it, recorded as [main] did: by the admin who forced it, else by the
    // proposal's author.
    await tx.query(
      `INSERT INTO events (user_id, app_id, event_type, metadata) VALUES ($1, $2, 'platform_env_changed', $3::jsonb)`,
      [w.admin ? (w.adminId ?? null) : createdBy, w.appId, JSON.stringify({
        key, action: p.action === 'delete' ? 'clear' : 'set', private: isPrivate,
        appliedBy: w.admin ? 'admin-force-apply' : 'group-vote',
      })]);
  }
}
