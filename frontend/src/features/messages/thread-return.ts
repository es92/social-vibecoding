/**
 * BACK TO A THREAD, WHERE IT WAS READ (10 Dec 2026).
 *
 * A private thread open in a project's Workshop has its own address
 * (`/app/<slug>/workshop/thread/<id>`, ../dev-board/workshop/thread-address.ts)
 * and its own history entry. A link out of it (Open public thread, a request's
 * card, Open the app) leaves that entry below the page it opens, and Back
 * lands on it again: the Workshop opens the thread once more
 * (../../lib/back-stack.ts, "Unless an address was written over it"). It
 * opened at its newest reply, wherever the person had been reading.
 *
 * So the entry keeps where the thread was read: while the address is the
 * thread's, its scroll is written into the entry's state in place, a moment
 * after the reader stops scrolling (`keepThreadScroll`). When the Workshop
 * takes an arrival at that address it lifts the scroll off the entry before
 * rewriting it (`liftThreadScroll`), and the thread spends it once, as it
 * opens (`useThreadReturn`). Only an entry Back or Forward lands on carries
 * one: a thread opened from its row is pushed from the Workshop's own entry,
 * which never does, and opens at its newest reply (or its first unread one)
 * as before. A reader who was at the newest reply is put there again.
 */

import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';

import { threadFromWorkshopAddress } from '../dev-board/workshop/thread-address';
import { isNearBottom } from './stick-to-bottom';

/** The key the entry's state keeps it under. */
export const THREAD_SCROLL_KEY = '__unThreadScroll';

export interface ThreadScroll {
  root: number;
  top: number;
  pinned: boolean;
}

/** Pure: the scroll a history state keeps for `rootId`, or null. */
export function keptScrollOf(state: unknown, rootId: number): ThreadScroll | null {
  if (!state || typeof state !== 'object') return null;
  const kept = (state as Record<string, unknown>)[THREAD_SCROLL_KEY] as Partial<ThreadScroll> | undefined;
  if (!kept || typeof kept !== 'object' || kept.root !== rootId) return null;
  const top = Number(kept.top);
  if (!Number.isFinite(top) || top < 0) return null;
  return { root: rootId, top: Math.round(top), pinned: kept.pinned === true };
}

function onThreadAddress(rootId: number): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const hash = String(window.location.hash || '');
  const at = threadFromWorkshopAddress(hash.startsWith('#app/') ? hash : String(window.location.pathname || ''));
  return !!at && at.rootId === rootId;
}

function writeState(next: Record<string, unknown>): void {
  try {
    window.history.replaceState(next, '');
  } catch {
    /* A history a sandbox will not let us write keeps the thread as it is. */
  }
}

/** Write where `rootId` is read into the entry on screen, while the address is that thread's. */
export function keepThreadScroll(rootId: number, top: number, pinned: boolean): void {
  if (!onThreadAddress(rootId) || !window.history) return;
  const state = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
  const had = keptScrollOf(state, rootId);
  if (had && had.top === Math.round(top) && had.pinned === pinned) return;
  writeState({ ...state, [THREAD_SCROLL_KEY]: { root: rootId, top: Math.round(top), pinned } });
}

let lifted: ThreadScroll | null = null;

/**
 * The Workshop is taking an arrival at `rootId`'s address: lift the scroll
 * its entry keeps, before the entry is rewritten to the Workshop's own and a
 * record is pushed over it, for the thread to spend as it opens.
 */
export function liftThreadScroll(rootId: number): void {
  lifted = null;
  if (typeof window === 'undefined' || !window.history) return;
  const state = window.history.state;
  const kept = keptScrollOf(state, rootId);
  if (!kept) return;
  lifted = kept;
  const rest = { ...(state as Record<string, unknown>) };
  delete rest[THREAD_SCROLL_KEY];
  writeState(rest);
}

/** The scroll lifted for `rootId`, spent once; null when there is none. */
export function takeThreadReturn(rootId: number): ThreadScroll | null {
  if (!lifted || lifted.root !== rootId) return null;
  const at = lifted;
  lifted = null;
  return at;
}

const KEEP_AFTER_MS = 150;

/**
 * The thread's side: keep where it is read while it is open, and once it has
 * loaded, open where a return left it. `ready` is true once its replies are
 * drawn; `pinned` is the thread's own follow-the-newest flag.
 */
export function useThreadReturn(
  scroller: RefObject<HTMLElement | null>,
  { rootId, ready, pinned }: { rootId: number | null; ready: boolean; pinned: MutableRefObject<boolean> },
): void {
  const spent = useRef<number | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !rootId || !ready || spent.current === rootId) return;
    spent.current = rootId;
    const back = takeThreadReturn(rootId);
    if (!back || back.pinned) return;
    // The thread's follow (./stick-to-bottom.ts) reads its own scroll events:
    // one landing at or past where it last followed to re-pins it, and the
    // rows still sizing would then carry the reader back to the newest
    // reply. The scroll this makes is the reader's place, not a follow: the
    // listener added after the follow's own keeps it unpinned for it.
    pinned.current = false;
    const keep = () => { pinned.current = false; };
    el.addEventListener('scroll', keep, { passive: true });
    el.scrollTop = Math.min(back.top, Math.max(0, el.scrollHeight - el.clientHeight));
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 16);
    frame(() => frame(() => el.removeEventListener('scroll', keep)));
  }, [rootId, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (!el || !rootId) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; keepThreadScroll(rootId, el.scrollTop, isNearBottom(el)); }, KEEP_AFTER_MS);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { if (timer) clearTimeout(timer); el.removeEventListener('scroll', onScroll); };
  }, [rootId]); // eslint-disable-line react-hooks/exhaustive-deps
}
