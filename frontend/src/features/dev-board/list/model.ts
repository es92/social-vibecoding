/**
 * ALL ITEMS AS ONE LIST (28 Nov 2026). The board's second view: the same
 * items its four columns hold, read as what needs you, what waits on other
 * people, what is in progress and what is done, in the Homeroom bot tab's
 * short rows. This file is its arithmetic: which group each row is in.
 *
 * Two sources, and neither is copied:
 *
 *   the board     the four columns' rows, as AppView publishes them for the
 *                 columns (../card/cards-store, already through the filter
 *                 bar). Every row here is one of those rows.
 *   your work     the Homeroom bot tab's own lists for this project
 *                 (../../ai/desk.ts readDesk, ../../ai/lines.ts useAiLines),
 *                 which say what needs YOU by the tab's rules.
 *
 * NEEDS YOU is the tab's Needs you for this project, each drawn as its
 * board row where it has one, then every other vote the board says the
 * viewer can cast (the tab lists a vote only in a thread they are in).
 * WAITING ON SOMEONE is a request Homeroom bot handed to a person who is not
 * the viewer. IN PROGRESS is the rest of what is open: being made, waiting
 * for approval, not started. DONE is the Done column.
 *
 * ONE ROW A THREAD. The columns draw a request under Underway and the
 * change made for it under Waiting for approval. Here the request's row
 * gives way to its change's, and only then: a request with no change or
 * session row of its own on the list keeps its row, so nothing the columns
 * show is missing here.
 *
 * Pure; no React, no catalog. The component words what this decides.
 */

import type { ListRow, RowBrief } from '../card/model';
import { topicRef, type CardRow, type TopicRef } from '../workshop/work-row';
import { askOfKey, type TaskFacts } from './task-model';

export type BoardCol = 'issues' | 'inprogress' | 'inreview' | 'done';
export const BOARD_COLS: readonly BoardCol[] = ['issues', 'inprogress', 'inreview', 'done'];

/** One card row of the board, with where it came from and which thread it is. */
export interface Entry {
  key: string;
  col: BoardCol;
  row: CardRow;
  /** The thread it belongs to: its request's (`r:18`), else its own. */
  thread: string;
  ref: TopicRef | null;
}

/** A row of the tab's Needs you for this project, as much of it as placing it takes. */
export interface YourNeed<L> {
  key: string;
  /** The thread its page is (./model.ts threadOfHref), or null for a private thread. */
  thread: string | null;
  /** It asks for a vote (the Needs you feed's proposal, decision or pick). */
  vote: boolean;
  line: L;
}

/** What a row ends in: the model's half of it. */
export type RowEnd =
  /** The tab's own verb for it ("Vote", "Fix it", "Review plan"): the line's. */
  | { kind: 'line' }
  /** A vote the board says the viewer can cast. */
  | { kind: 'vote' }
  /** A request of the viewer's own that waits on them, with the tab's lists not read. */
  | { kind: 'yours'; why: string | null }
  /** A request that waits on somebody else. */
  | { kind: 'waits'; why: string | null; who: string }
  /** Where the board's row says it stands (its tag or its pill), or nothing. */
  | { kind: 'row' }
  /** Live. */
  | { kind: 'tick' };

export interface Item<L> {
  key: string;
  entry: Entry | null;
  line: L | null;
  end: RowEnd;
}

export interface Groups<L> {
  needs: Item<L>[];
  others: Item<L>[];
  /** Open work in three runs: being made and waiting for approval (In progress), and not started (Waiting on someone's last rows, tagged so). */
  making: Item<L>[];
  review: Item<L>[];
  backlog: Item<L>[];
  done: Item<L>[];
}

const isCard = (row: ListRow): row is CardRow => row.t === 'card';

/** Pure: the thread a board row belongs to. */
export function threadOfRow(row: CardRow, ref: TopicRef | null = topicRef(row.card)): string {
  const b = row.brief;
  if (b && b.kind === 'request' && b.n) return `r:${b.n}`;
  // A vote to close a request is decided on the request's page.
  if (ref && ref.kind === 'issue') return `r:${ref.id}`;
  if (ref && ref.kind === 'gov') return `g:${ref.id}`;
  if (b && b.kind !== 'live' && b.linked.length) return `r:${b.linked[0]}`;
  if (ref) return `c:${ref.id}`;
  return `k:${row.key}`;
}

/** Pure: the board's card rows, column by column, in the order the columns draw them. */
export function entriesOf(cols: readonly { key: string; rows: readonly ListRow[] }[]): Entry[] {
  const out: Entry[] = [];
  for (const col of cols) {
    if (!BOARD_COLS.includes(col.key as BoardCol)) continue;
    for (const row of col.rows) {
      if (!isCard(row) || !row.brief) continue;
      const ref = topicRef(row.card);
      out.push({ key: row.key, col: col.key as BoardCol, row, thread: threadOfRow(row, ref), ref });
    }
  }
  return out;
}

/** Pure: a column's rows that are not cards or dividers (its archived sessions, a note): drawn as they are. */
export function restOf(cols: readonly { key: string; rows: readonly ListRow[] }[], key: BoardCol): ListRow[] {
  const col = cols.find((c) => c.key === key);
  return col ? col.rows.filter((row) => row.t !== 'card' && row.t !== 'divider') : [];
}

/**
 * Pure: one row a thread. A request's row is left out when a change or a
 * session for it has a row of its own among the open columns, and only then.
 */
export function onePerThread(entries: readonly Entry[]): Entry[] {
  const covered = new Set<number>();
  for (const e of entries) {
    const b = e.row.brief!;
    if (e.col === 'done' || b.kind === 'request') continue;
    for (const n of b.linked) covered.add(Number(n));
  }
  return entries.filter((e) => {
    const b = e.row.brief!;
    return !(e.col !== 'done' && b.kind === 'request' && b.n != null && covered.has(Number(b.n)));
  });
}

/**
 * Pure: the thread a page address names, as the board keys its rows:
 * `#app/<slug>/dev/issues/18` is the request's, `…/dev/changes/41` the
 * thread of the change the board numbers 41, `…/dev/governance/7` the
 * decision's. Null for another project's page or any other address.
 */
export function threadOfHref(href: string | null | undefined, slug: string, entries: readonly Entry[]): string | null {
  const match = /^#?\/?app\/([^/?#]+)\/dev\/(issues|changes|governance|proposals|sessions|shared)\/(\d{1,10})/.exec(String(href || ''));
  if (!match) return null;
  let named = match[1];
  try { named = decodeURIComponent(named); } catch { /* as written */ }
  if (named !== slug) return null;
  const n = Number(match[3]);
  if (match[2] === 'issues') return `r:${n}`;
  if (match[2] === 'governance') return `g:${n}`;
  const byNumber = match[2] === 'changes';
  const found = entries.find((e) => {
    const b = e.row.brief!;
    if (b.kind === 'request' || b.kind === 'vote') return false;
    return byNumber ? Number(b.n) === n : !!e.ref && e.ref.kind === 'proposal' && e.ref.id === n;
  });
  return found ? found.thread : `c:${byNumber ? `n${n}` : n}`;
}

/** Pure: the row of a thread a need is drawn as: the one asking for a vote when the need is a vote, else its first. */
function rowFor(thread: string, vote: boolean, open: readonly Entry[]): Entry | null {
  const rows = open.filter((e) => e.thread === thread);
  if (!rows.length) return null;
  if (vote) return rows.find((e) => e.row.brief!.vote?.ask) || rows.find((e) => !!e.row.brief!.vote) || rows[0];
  return rows[0];
}

/**
 * Pure: the four groups.
 *
 * `needs` is the tab's Needs you for this project, in the tab's order, or
 * null while it has not been read (then a request of the viewer's own that
 * waits on them is still Needs you's, by the board's own word for it).
 * `filtering` is the filter bar narrowing the board: then only rows the
 * board still shows are listed, so a need with no row of its own (a private
 * thread) waits for the filter to clear.
 */
export function groupAll<L>({ entries, needs, filtering = false }: {
  entries: readonly Entry[];
  needs: readonly YourNeed<L>[] | null;
  filtering?: boolean;
}): Groups<L> {
  const kept = onePerThread(entries);
  const open = kept.filter((e) => e.col !== 'done');
  const taken = new Set<string>();
  const out: Groups<L> = { needs: [], others: [], making: [], review: [], backlog: [], done: [] };

  for (const need of needs || []) {
    const entry = need.thread ? rowFor(need.thread, need.vote, open.filter((e) => !taken.has(e.key))) : null;
    if (entry) {
      // The board is pushed every vote and every check; the tab's lists are
      // read now and then. Where the board says no vote is asked of the
      // viewer (they voted a moment ago, or it is being checked again), the
      // row stays where the board has it.
      const vote = entry.row.brief!.vote;
      if (need.vote && vote && !vote.ask) continue;
      taken.add(entry.key);
      out.needs.push({ key: need.key, entry, line: need.line, end: { kind: 'line' } });
    } else if (!filtering) {
      out.needs.push({ key: need.key, entry: null, line: need.line, end: { kind: 'line' } });
    }
  }
  for (const e of open) {
    if (taken.has(e.key)) continue;
    const b = e.row.brief!;
    if (b.vote?.ask) {
      taken.add(e.key);
      out.needs.push({ key: e.key, entry: e, line: null, end: { kind: 'vote' } });
    } else if (b.kind === 'request' && b.waits && b.mine && needs === null) {
      taken.add(e.key);
      out.needs.push({ key: e.key, entry: e, line: null, end: { kind: 'yours', why: b.waits.why } });
    }
  }
  for (const e of open) {
    if (taken.has(e.key)) continue;
    const b = e.row.brief!;
    if (b.kind === 'request' && b.waits && !b.mine) {
      out.others.push({ key: e.key, entry: e, line: null, end: { kind: 'waits', why: b.waits.why, who: b.waits.who } });
      continue;
    }
    const item: Item<L> = { key: e.key, entry: e, line: null, end: { kind: 'row' } };
    if (e.col === 'inprogress') out.making.push(item);
    else if (e.col === 'inreview') out.review.push(item);
    else out.backlog.push(item);
  }
  for (const e of kept) {
    if (e.col === 'done') out.done.push({ key: e.key, entry: e, line: null, end: { kind: 'tick' } });
  }
  return out;
}

/** Pure: how many rows In progress holds, its three runs together. */
export function progressCount<L>(g: Groups<L>): number {
  return g.making.length + g.review.length + g.backlog.length;
}

/* ── The cards' one line (30 Nov 2026, ./board-list.tsx) ──────────────── */

/** The Needs you feed's kinds that ask for a vote, by their row's key (../../ai/model.ts needsYou). */
export const VOTE_KEY = /^need:(proposal|governance|ballot):/;

/** What Needs you is made of, for its card's line ("2 votes · 1 plan · 1 reply"). */
export interface NeedsTally { votes: number; plans: number; replies: number; other: number }

/**
 * Pure: Needs you's rows by what they ask. A vote (the board's own ask, or
 * the tab's vote rows); a plan to review (a request Homeroom bot handed back
 * with its plan: the tab's `plan:` rows, the board's own word `plan`); a
 * reply (somebody named you: the tab's `named:` rows); anything else.
 */
export function needsTally<L>(items: readonly Item<L>[]): NeedsTally {
  const out: NeedsTally = { votes: 0, plans: 0, replies: 0, other: 0 };
  for (const item of items) {
    if (item.end.kind === 'vote' || VOTE_KEY.test(item.key)) out.votes += 1;
    else if (/^plan:/.test(item.key) || (item.end.kind === 'yours' && item.end.why === 'plan')) out.plans += 1;
    else if (/^named:/.test(item.key)) out.replies += 1;
    else out.other += 1;
  }
  return out;
}

/** Pure: who Waiting on someone's answers wait on: the one name when it is one person, else null. */
export function waitsOn<L>(items: readonly Item<L>[]): string | null {
  const who = new Set<string>();
  for (const item of items) if (item.end.kind === 'waits' && item.end.who) who.add(item.end.who);
  return who.size === 1 ? [...who][0] : null;
}

/* ── One task list (1 Dec 2026, ./task-model.ts) ─────────────────────── */

/**
 * Pure: a row of the Workshop's List as the one set of rules reads it
 * (./task-model.ts), so the new Workshop's cards and the Homeroom bot tab
 * place, tag and order the same row the same way. `myVote` is the viewer's
 * own vote on a change up for one (the board's vote specs, which this file
 * does not read).
 *
 *   a row of the tab's Needs you   asks what its key says
 *   a vote the board says you can cast   asks a vote
 *   a request handed to its requester (`waits`)   stalled when the bot
 *                         stopped on it, else waits on that answer; the move
 *                         is the viewer's when they filed it
 *   a request with no live work on it   not started: claimed is not being
 *                         made (an old claim, an assignee alone, only closed
 *                         or quiet sessions); live work (brief.live) is
 *   a session quiet for 7 days (brief.quiet)   stalled: Not moving
 *   up for a vote, its checks, preview or shots still running   checking, in
 *                         its stored row's own word where it has one
 *   up for review, its tests failing   stalled, "Tests are failing": Needs
 *                         you for its author, else Waiting on someone
 *   up for a vote you cannot or did not cast   waiting for approval
 *   approved, held while main is re-run   merging
 *   up for review with no vote (merging, going live)   almost live
 *   being made (Underway)   being made
 *   Done                    done
 */
export function entryTask<L>(item: Item<L>, myVote: 'yes' | 'no' | null = null): TaskFacts {
  const end = item.end;
  if (end.kind === 'line') return { stage: 'making', asks: askOfKey(item.key) };
  // A vote is asked only once its checks are through: while they run it is being checked.
  if (end.kind === 'vote') {
    const vb = item.entry?.row.brief;
    return vb?.checking ? { stage: 'checking', yours: !!vb.mine, word: vb.checkingWord || null } : { stage: 'approval', asks: 'vote' };
  }
  if (end.kind === 'tick' || !item.entry) return { stage: 'done' };
  const e = item.entry;
  const b = e.row.brief!;
  const yours = !!(b.mine || b.claimedYou);
  if (b.kind === 'request' && b.waits) {
    if (b.waits.why === 'stopped') return { stage: 'stalled', yours, yourMove: !!b.mine };
    return { stage: 'answer', yours, yourMove: !!b.mine, waitsOn: b.waits.who || null, waitsFor: b.waits.why || null };
  }
  if (e.col === 'done') return { stage: 'done' };
  if (b.mergeHeld) return { stage: 'merging', yours };
  if (b.kind === 'request' && e.col !== 'inreview') {
    const live = b.live ?? (e.col === 'issues' ? b.unclaimed === false : true);
    return { stage: live ? 'making' : 'notStarted', yours };
  }
  if (e.col === 'issues') return { stage: 'notStarted', yours };
  if (b.checking) return { stage: 'checking', yours, word: b.checkingWord || null };
  // Its tests failed: it waits on its author's fix, as the Homeroom bot tab says it.
  if (e.col === 'inreview' && b.failing) return { stage: 'stalled', yours, yourMove: !!b.mine, word: { id: 'core:work.line.checksFailing' } };
  if (e.col === 'inprogress' && b.quiet) return { stage: 'stalled', yours };
  if (e.col === 'inreview') {
    if (b.vote) return { stage: 'approval', yours, vote: { yes: b.vote.yes, need: b.vote.need || null, mine: myVote } };
    return { stage: 'almost', yours };
  }
  return { stage: 'making', yours };
}

/** Pure: a board row's kind, as the Filters name kinds (History's): a request, a vote, else a change. */
export function entryKind(b: Pick<RowBrief, 'kind' | 'noun'>): 'request' | 'vote' | 'change' {
  if (b.kind === 'request') return 'request';
  if (b.kind === 'vote' || b.noun === 'vote') return 'vote';
  return 'change';
}
