/**
 * YOUR WORK ON ONE PROJECT, as the Homeroom bot tab counts it (5 Nov 2026).
 * The tab is the desk for everything of yours (./index.tsx); a project's
 * Workshop and its Hub no longer keep lists of their own of the same work.
 * Each draws one row, "Your work", that says how much of yours there is on
 * the project and opens the tab narrowed to it (./filter-address.ts
 * projectTabAddress):
 *
 *   [bot] Your work                     Needs you: 2 · In progress: 1  ›
 *         Next: Dark mode
 *
 * The counts are the tab's own, read from the same two lists the tab reads
 * (GET /api/ai/work and the Needs you feed) and
 * worked out by the same functions (./model.ts needsYou, inProgress,
 * upNext), so the row and the page it opens never disagree. They were
 * counted by AppView from the board's own buckets, which named different
 * things (a change up for a vote was "in progress" there, Waiting here).
 *
 * The two reads are shared by every row on screen and kept for a short
 * while, and dropped when Homeroom bot's work moves
 * (`homeroom-bot-work-changed`, public/js/app.js). Nothing is read in the
 * first render, which is the prerender's.
 */

import { useEffect, useState } from 'react';

import { voteSavedStore } from '../dev-board/card/cards-store';
import { FRESH } from '../../lib/live-reads';
import { withVoteTitles } from '../../lib/vote-title';
import { threadListPaths } from './tally';
import { inProgress, needsYou, upNext, type AiThread, type AiWork, type NeedItem, type Phrase } from './model';

export interface DeskSummary {
  /** The lists have been read (until then the row says nothing of counts). */
  ready: boolean;
  /** Rows of Needs you that ask something of you (a pill). */
  needs: number;
  /** Being worked on. */
  progress: number;
  /** Waiting on somebody else. */
  waiting: number;
  /** The first thing you owe, by its title. */
  first: string | null;
  /**
   * The read has come back, whatever it said: `ready` stays false when it
   * failed. The Workshop holds its Your work card's place until then
   * (../dev-board/workshop/your-work.tsx), and no longer once it has.
   */
  settled?: boolean;
}

export const EMPTY_DESK: DeskSummary = { ready: false, needs: 0, progress: 0, waiting: 0, first: null };

/** Pure: one project's share of the tab's lists. */
export function deskOf(slug: string, needs: NeedItem[] | null, work: AiWork | null): DeskSummary {
  if (!work || !needs) return EMPTY_DESK;
  const here = (row: { app: { slug: string } | null }) => row.app?.slug === slug;
  const owed = needsYou(needs, work).filter(here).filter((row) => row.pill);
  const progress = inProgress(needs, work).filter(here);
  return {
    ready: true,
    needs: owed.length,
    progress: progress.length,
    waiting: upNext(needs, work).filter(here).length,
    first: owed[0]?.title || null,
  };
}

/**
 * Pure: the row's count, in the tab's own words ("Needs you: 2 · In
 * progress: 1", ./model.ts heroWords): each half only above zero, Waiting
 * only when nothing else is, and nothing at all for none.
 */
export function deskWords(d: DeskSummary): Phrase | null {
  if (!d.ready) return null;
  if (d.needs > 0 && d.progress > 0) return { id: 'project:workshop.desk.both', values: { needs: d.needs, progress: d.progress } };
  if (d.needs > 0) return { id: 'project:workshop.desk.needs', values: { needs: d.needs } };
  if (d.progress > 0) return { id: 'project:workshop.desk.progress', values: { progress: d.progress } };
  if (d.waiting > 0) return { id: 'project:workshop.desk.waiting', values: { waiting: d.waiting } };
  return null;
}

/** Pure: the row's second line: the first thing you owe, or that there is nothing of yours. */
export function deskLine(d: DeskSummary): Phrase | null {
  if (!d.ready) return null;
  if (d.first) return { id: 'project:workshop.desk.next', values: { title: d.first } };
  if (d.progress + d.waiting > 0) return null;
  return { id: 'project:workshop.desk.empty' };
}

const KEEP_MS = 20000;
let kept: { at: number; read: Promise<{ work: AiWork | null; needs: NeedItem[] | null; failed: DeskFailure }> } | null = null;
/** #7510: a vote was saved since the last read, so the next read goes fresh once. */
let freshNext = false;

function demo(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';
}

/**
 * Why a read of the lists came back empty-handed, as the Homeroom bot tab
 * says it (./index.tsx ListsFailure): no answer from the server
 * ('unreachable'), or an error ('failed'). Null when both lists arrived.
 */
export type DeskFailure = 'unreachable' | 'failed' | null;

interface DeskRead<T> {
  data: T | null;
  /** The server answered, whatever it said. */
  reached: boolean;
}

async function json<T>(path: string, init?: RequestInit): Promise<DeskRead<T>> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, credentials: 'same-origin' });
  } catch {
    return { data: null, reached: false };
  }
  if (!res.ok) return { data: null, reached: true };
  try {
    return { data: (await res.json()) as T, reached: true };
  } catch {
    return { data: null, reached: true };
  }
}

/** Pure: why the two reads left a list out, as the tab words it; null when neither did. */
export function deskFailure(reads: readonly DeskRead<unknown>[]): DeskFailure {
  const missing = reads.filter((read) => read.data == null);
  if (!missing.length) return null;
  return missing.some((read) => !read.reached) ? 'unreachable' : 'failed';
}

/**
 * The tab's two lists, read once for every row on screen, and kept a little
 * while. A list that could not be read is null, and `failed` says why.
 *
 * `fresh` (1 Dec 2026) is a read for what just moved (a vote, a checks
 * verdict, a request filed: ./live.ts): it skips the kept copy and asks past
 * the service worker's saved one (../../lib/live-reads.ts FRESH), and what
 * it brings back is kept for the next row to ask.
 */
export function readDesk(now = Date.now(), { fresh = false }: { fresh?: boolean } = {}): Promise<{ work: AiWork | null; needs: NeedItem[] | null; failed: DeskFailure }> {
  // #7510: a vote this page just saved makes the FIRST read after it go past
  // the kept copy (and the service worker's), so the list does not bring the
  // voted row back from a list read before the vote.
  const past = fresh || freshNext;
  freshNext = false;
  if (!past && kept && now - kept.at < KEEP_MS) return kept.read;
  const qs = demo() ? '?demo=1' : '';
  const init = past ? FRESH : undefined;
  const read = Promise.all([
    json<AiWork>(`/api/ai/work${qs}`, init),
    json<{ items?: NeedItem[] }>(threadListPaths(demo()).needs, init),
  ]).then(([work, feed]) => ({
    work: titledWork(work.data),
    // A vote to close or reopen a request is titled from its data (lib/vote-title.ts).
    needs: feed.data ? (Array.isArray(feed.data.items) ? withVoteTitles(feed.data.items) : []) : null,
    failed: deskFailure([work, feed]),
  }));
  kept = { at: now, read };
  // A read that left a list out is not kept: the next row to ask, or a Try
  // again, reads again.
  void read.then(({ failed }) => { if (failed && kept && kept.read === read) kept = null; });
  return read;
}

/** Drop the kept lists: the next row to ask reads them again. */
export function forgetDesk(): void {
  kept = null;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('homeroom-bot-work-changed', forgetDesk);
}

/**
 * #7510: a vote the server saved (cards-store.ts voteSavedStore) is newer than
 * any list this module keeps. Drop the kept copy and make the next read past
 * the service worker's saved one, as the Workshop's own stripSavedQueue does
 * for its queue.
 */
function forgetForSavedVote(): void {
  forgetDesk();
  freshNext = true;
}
voteSavedStore.subscribe(forgetForSavedVote);

/** One project's Your work, for a row: read after mount, again when the project changes. */
export function useDesk(slug: string | null | undefined): DeskSummary {
  const [summary, setSummary] = useState<DeskSummary>(EMPTY_DESK);
  useEffect(() => {
    if (!slug || typeof window === 'undefined' || !(window as any).App?.user) return undefined;
    let live = true;
    void readDesk().then(({ work, needs }) => {
      if (live) setSummary({ ...deskOf(slug, needs, work), settled: true });
    }, () => {
      if (live) setSummary({ ...EMPTY_DESK, settled: true });
    });
    return () => { live = false; };
  }, [slug]);
  return summary;
}

/**
 * The thread lists with a vote to reopen a request named from its data
 * (lib/vote-title.ts): its thread's own title is a copy of the vote's stored
 * one, in the words it was filed in.
 */
export function titledWork(work: AiWork | null): AiWork | null {
  if (!work) return work;
  const lists = (rows: AiThread[] | undefined) => (Array.isArray(rows) ? withVoteTitles(rows) : rows);
  return {
    ...work,
    needs: lists(work.needs),
    next: lists(work.next) || [],
    waiting: lists(work.waiting) || [],
    live: lists(work.live) || [],
    named: Array.isArray(work.named) ? withVoteTitles(work.named) : work.named,
  };
}
