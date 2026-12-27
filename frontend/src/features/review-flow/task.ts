/**
 * A CARD THAT IS NOT A VOTE (26 Dec 2026). Needs you is one run of
 * everything that waits on the person, and a vote is only one of its kinds.
 * The others are answered on their own page: a plan to review, a request
 * Homeroom bot handed back, a change of theirs to fix, a mention to answer, a
 * question, competing changes to pick from, and a group decision whose vote
 * is on its page. Each is drawn as the vote's card is, with one main button
 * in place of Yes and No, and what it is about in a box where the picture
 * would be (./task-box.tsx).
 *
 * The button says and opens what the same thing's row does on All workshop
 * threads (../ai/model.ts needsYou, ../ai/verbs.ts verbOf), so a card and its
 * row cannot disagree. Everything a card shows is a stored fact the read
 * carried (src/services/needs-cards.js): with none, it has no box.
 *
 * Pure; no React, no catalog: words are message ids and their values.
 */

import type { NeedsFeedItem } from '../workshop/needs-reel';
import { withFixFlag } from '../../lib/fix-flag';
import type { WorkState } from '../../lib/work-state';
import { botTabAddress } from '../ai/door';
import { verbOf } from '../ai/verbs';
import { changeOnGithub, needsYou, type AiNamed, type AiThread } from '../ai/model';

export interface Words { id: string; values?: Record<string, string | number> }

/** What the box shows, as the read carried it. */
export type NeedsBox =
  | { kind: 'plan'; lines: { n: number | null; text: string }[]; more?: number }
  | { kind: 'choices'; lines: string[]; more?: number }
  | { kind: 'checks'; failing: { name: string; why: string | null }[]; more?: number }
  | { kind: 'said' | 'wrong'; text: string }
  | { kind: 'messages'; messages: { id: number; by?: string | null; bot?: boolean; at: string | null; text: string }[] }
  | { kind: 'versions'; lines: { title: string; by: string | null }[]; close: boolean };

/** What a change waits on its author to fix (needs-cards.js fixOf). */
export interface NeedsFix { checks?: { failed: number; total: number }; preview?: boolean; conflict?: boolean }

/** Where a card's talk is: the thread its Discussion shows and Ask privately is about. */
export interface TaskTalk { type: 'issue' | 'session' | 'governance'; ref: number; number: number | null }

export interface TaskCard {
  /** The main button: its words, and the page it opens. */
  action: string;
  href: string;
  /** A mention: the message the page opens at. */
  reveal: number | null;
  /** What it is called when nobody gave it a title. */
  untitled: Words | null;
  /** What it needs from the person, in a sentence. */
  summary: Words;
  box: NeedsBox | null;
  /** Which request, change or thread it is, in its details. */
  about: Words | null;
  /** The details' plain link to the same page, by what the page is. */
  open: string;
  talk: TaskTalk | null;
  /** A mention may be waved off: the thread it is in. */
  dismiss: number | null;
}

/** The items that are never a vote cast on their card: with no task (`taskOf`) they have no card at all. */
export function isTaskKind(kind: string): boolean {
  return kind === 'thread' || kind === 'mention' || kind === 'plan' || kind === 'question' || kind === 'ballot';
}

const page = (slug: string, rest: string) => `#app/${encodeURIComponent(slug)}/${rest}`;

/** Why a request came back, by the cause the server stored, else by its why. */
function handedBack(work: WorkState): Words {
  const cause = work.cause || '';
  switch (cause) {
    case 'operator_work': return { id: 'communities:review.task.setup' };
    case 'destructive_db': return { id: 'communities:review.task.data' };
    case 'platform': return { id: 'communities:review.task.aboutHomeroom' };
    case 'other_project': return { id: 'communities:review.task.otherProject' };
    case 'wrong_project': return { id: 'communities:review.task.wrongProject' };
    case 'close': return { id: 'communities:review.task.nothingToBuild' };
    default:
  }
  if (work.why === 'already_works') return { id: 'communities:review.task.works' };
  if (work.why === 'needs_detail') return { id: 'communities:review.task.detail' };
  if (work.why === 'question') return { id: 'communities:review.task.question' };
  return { id: 'communities:review.task.decide' };
}

function stopped(work: WorkState): Words {
  switch (work.reason) {
    case 'fix_stopped': return { id: 'communities:review.task.fixStopped' };
    case 'look_failed': return { id: 'communities:review.task.readStopped' };
    case 'change_closed': return { id: 'communities:review.task.changeClosed' };
    case 'stalled': return { id: 'communities:review.task.buildNotStarted' };
    default: return { id: 'communities:review.task.buildStopped' };
  }
}

/** What a change of theirs waits on, first thing first: its checks, its preview, its conflict. */
function toFix(fix: NeedsFix | null | undefined): Words {
  if (fix?.checks) {
    const { failed, total } = fix.checks;
    return failed > 0 && total > 0
      ? { id: 'communities:review.task.fixChecksCount', values: { count: failed, total } }
      : { id: 'communities:review.task.fixChecks' };
  }
  if (fix?.preview) return { id: 'communities:review.task.fixPreview' };
  if (fix?.conflict) return { id: 'communities:review.task.fixConflict' };
  return { id: 'communities:review.task.fixAny' };
}

function threadSummary(t: AiThread, fix: NeedsFix | null | undefined): Words {
  if (t.botFixFailed) return { id: 'communities:review.task.botFixFailed' };
  if (t.fixYours) return toFix(fix);
  if (t.unbuilt) return { id: 'communities:review.task.notBuilt' };
  if (t.work.stage === 'stopped') return stopped(t.work);
  if (t.work.why === 'plan') {
    // Only the plan's choices are left to answer (lib/work-state.ts waitsForChoices).
    return { id: t.work.words?.stage?.id === 'core:work.why.question' ? 'communities:review.task.choices' : 'communities:review.task.plan' };
  }
  return handedBack(t.work);
}

/** "Request #48", "Change #12" or "PR 12", as its row numbers it. */
function aboutThread(t: Pick<AiThread, 'kind' | 'number' | 'app' | 'change'>): Words | null {
  if (!t.number) return null;
  if (t.kind !== 'change') return { id: 'communities:review.task.aboutRequest', values: { number: t.number } };
  return { id: changeOnGithub(t as AiThread) ? 'communities:review.task.aboutPr' : 'communities:review.task.aboutChange', values: { number: t.number } };
}

const openOf = (t: Pick<AiThread, 'kind' | 'number'>) => (t.kind === 'change' ? 'communities:review.help.open'
  : t.number ? 'communities:review.help.openRequest' : 'communities:review.task.openThread');

function talkOf(t: Pick<AiThread, 'kind' | 'number' | 'change'>): TaskTalk | null {
  if (t.kind !== 'change' && t.kind !== 'decision' && t.number) return { type: 'issue', ref: t.number, number: t.number };
  return t.change ? { type: 'session', ref: t.change.id, number: t.change.number } : null;
}

const NONE = { untitled: null, reveal: null, box: null, about: null, talk: null, dismiss: null };

/** Pure: an item of the run as a card that is not a vote, or null for one whose vote is cast on its card. */
export function taskOf(item: NeedsFeedItem): TaskCard | null {
  const slug = item.app?.slug || '';
  const box = item.box || null;
  if (item.kind === 'thread' && item.thread) {
    const t = item.thread;
    const row = needsYou(null, { private: [], needs: [t], next: [], waiting: [], live: [] })[0];
    if (!row) return null;
    return {
      ...NONE,
      action: verbOf(row.pill),
      href: withFixFlag(t.href, row.fixChange),
      summary: threadSummary(t, item.fix),
      box,
      about: aboutThread(t),
      open: openOf(t),
      talk: talkOf(t),
    };
  }
  if (item.kind === 'mention' && item.named) {
    const n: AiNamed = item.named;
    return {
      ...NONE,
      action: 'messages:ai.pill.reply',
      href: n.href,
      reveal: n.messageId,
      summary: n.byBot ? { id: 'communities:review.task.mentionBot' }
        : n.by ? { id: 'communities:review.task.mention', values: { name: n.by } } : { id: 'communities:review.task.mentionSomebody' },
      box,
      about: aboutThread(n),
      open: 'communities:review.task.openThread',
      talk: talkOf(n),
      dismiss: n.threadId,
    };
  }
  if (item.kind === 'plan' && item.plan) {
    return {
      ...NONE,
      action: 'messages:ai.pill.buildIt',
      href: botTabAddress({ threadRootId: item.plan.rootId, focusMessageId: item.plan.messageId }),
      summary: { id: 'communities:review.task.privatePlan' },
      box,
      about: { id: 'communities:review.task.onlyYou' },
      open: 'communities:review.task.openThread',
    };
  }
  if (!slug) return null;
  if (item.kind === 'question') {
    return {
      ...NONE,
      action: 'messages:ai.pill.reply',
      untitled: { id: 'communities:reel.fallbackTitle.question' },
      href: item.number ? page(slug, `dev/issues/${item.number}`) : page(slug, 'workshop'),
      summary: { id: 'communities:review.task.question' },
      box: item.title ? { kind: 'said', text: item.title } : null,
      about: item.number ? { id: 'communities:review.task.aboutRequest', values: { number: item.number } } : null,
      open: 'communities:review.help.openRequest',
      talk: item.number ? { type: 'issue', ref: item.number, number: item.number } : null,
    };
  }
  if (item.kind === 'ballot' && item.ballot) {
    const { options, close, number } = item.ballot;
    const at = number ?? item.number;
    return {
      ...NONE,
      action: 'messages:ai.pill.pick',
      untitled: { id: 'communities:reel.ballot.fallbackTitle', values: { number: at ?? '' } },
      href: at ? page(slug, `dev/issues/${at}`) : page(slug, 'workshop'),
      summary: options.length > 1
        ? { id: 'communities:review.task.versions', values: { count: options.length } }
        : { id: 'communities:review.task.versionOrClose' },
      box: { kind: 'versions', lines: options.map((o) => ({ title: o.title, by: o.author })), close: !!close },
      about: at ? { id: 'communities:review.task.aboutRequest', values: { number: at } } : null,
      open: 'communities:review.help.openRequest',
      talk: at ? { type: 'issue', ref: at, number: at } : null,
    };
  }
  // Their own change, its votes in, that waits on their fix (#6389).
  if (item.kind === 'proposal' && item.waitingOn?.length) {
    const checks = item.waitingOn.includes('checks');
    const conflict = item.waitingOn.includes('conflict');
    return {
      ...NONE,
      action: 'messages:ai.pill.fixIt',
      href: page(slug, item.number ? `dev/changes/${item.number}` : `dev/proposals/${item.id}`),
      summary: { id: checks && conflict ? 'communities:review.task.approvedBoth' : checks ? 'communities:review.task.approvedChecks' : 'communities:review.task.approvedConflict' },
      box,
      about: null,
      open: 'communities:review.help.open',
      talk: { type: 'session', ref: item.id, number: item.number },
    };
  }
  // A group decision votes on its own page, but for a vote to close a request.
  if (item.kind === 'governance' && (item.decision as { kind?: string } | undefined)?.kind !== 'close_issue') {
    return {
      ...NONE,
      action: 'messages:ai.pill.vote',
      untitled: { id: 'communities:reel.fallbackTitle.decision' },
      href: page(slug, `dev/governance/${item.id}`),
      summary: { id: 'communities:review.task.decision' },
      open: 'communities:review.task.openDecision',
      talk: { type: 'governance', ref: item.id, number: null },
    };
  }
  return null;
}

/** Pure: what the run knows an item by. A thread that asks for something else than it did is another card. */
export function runKey(item: NeedsFeedItem): string {
  if (item.kind === 'thread' && item.thread) {
    const w = item.thread.work;
    return `thread:${item.id}:${item.thread.fixYours || item.thread.botFixFailed ? 'fix' : w.why || w.reason || w.stage}`;
  }
  if (item.kind === 'proposal' && item.waitingOn?.length) return `fix:${item.id}`;
  return `${item.kind}:${item.id}`;
}
