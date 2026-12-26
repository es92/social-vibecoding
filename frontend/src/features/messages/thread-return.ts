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
 *
 * 14 Dec 2026: every thread does it, where it has an address of its own: a
 * Workshop's (above), All workshop threads' column (`#workshop/thread/<id>`),
 * and the Messages page's (`#messages/<id>/thread/<root>`), framed in that
 * column too. The place kept is the reply at the top of the view and its
 * offset (./read-place.ts), so the same line is at the top again however
 * the rows above it load; an entry from before keeps its pixel scroll. A
 * reply that is not drawn is read in from the thread's earlier pages; one
 * that is gone leaves the thread at its newest reply. The kept place is in
 * the top window's entry, as a conversation's is (./read-place.ts says why),
 * and is taken from it as the thread opens there; the Workshop still lifts
 * it before it rewrites its entry.
 */

import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';

import { threadFromWorkshopAddress } from '../dev-board/workshop/thread-address';
import { goToPlace, placeIn, shownRoutes, topWindow, type ReadPlace } from './read-place';
import { isNearBottom } from './stick-to-bottom';

/** The key the entry's state keeps it under. */
export const THREAD_SCROLL_KEY = '__unThreadScroll';

export interface ThreadScroll {
  root: number;
  top: number;
  pinned: boolean;
  /** The reply at the top of the view, and its offset there (14 Dec 2026). */
  anchor?: number;
  offset?: number;
}

/** Pure: the scroll a history state keeps for `rootId`, or null. */
export function keptScrollOf(state: unknown, rootId: number): ThreadScroll | null {
  if (!state || typeof state !== 'object') return null;
  const kept = (state as Record<string, unknown>)[THREAD_SCROLL_KEY] as Partial<ThreadScroll> | undefined;
  if (!kept || typeof kept !== 'object' || kept.root !== rootId) return null;
  const top = Number(kept.top);
  if (!Number.isFinite(top) || top < 0) return null;
  const out: ThreadScroll = { root: rootId, top: Math.round(top), pinned: kept.pinned === true };
  const anchor = Number(kept.anchor);
  const offset = Number(kept.offset);
  if (Number.isSafeInteger(anchor) && anchor > 0 && Number.isFinite(offset)) {
    out.anchor = anchor;
    out.offset = Math.round(offset);
  }
  return out;
}

/** Pure: whether a top-window route shows thread `rootId`: the bot tab's, or a conversation's. */
export function routeShowsThread(route: string, rootId: number): boolean {
  const bot = /^(?:workshop|homeroom-bot)\/thread\/(\d{1,15})(?:\/|$)/.exec(route);
  if (bot) return Number(bot[1]) === rootId;
  const conv = /^messages\/\d{1,15}\/thread\/(\d{1,15})(?:\/|$)/.exec(route);
  return !!conv && Number(conv[1]) === rootId;
}

/** The window whose entry keeps `rootId`'s place, while its address shows that thread; else null. */
function threadWindow(rootId: number): Window | null {
  if (typeof window === 'undefined' || !window.location) return null;
  // A project's Workshop: the thread's own address, in this document.
  const hash = String(window.location.hash || '');
  const at = threadFromWorkshopAddress(hash.startsWith('#app/') ? hash : String(window.location.pathname || ''));
  if (at && at.rootId === rootId) return window;
  // All workshop threads' column, or the Messages page (framed in that column too).
  const win = topWindow();
  return win && shownRoutes(win).some((route) => routeShowsThread(route, rootId)) ? win : null;
}

function writeState(win: Window, next: Record<string, unknown>): void {
  try {
    win.history.replaceState(next, '');
  } catch {
    /* A history a sandbox will not let us write keeps the thread as it is. */
  }
}

function stateOf(win: Window): Record<string, unknown> {
  return win.history && win.history.state && typeof win.history.state === 'object' ? win.history.state : {};
}

/** Write where `rootId` is read into the entry on screen, while the address is that thread's. */
export function keepThreadScroll(rootId: number, top: number, pinned: boolean, place: ReadPlace | null = null): void {
  const win = threadWindow(rootId);
  if (!win || !win.history) return;
  const state = stateOf(win);
  const had = keptScrollOf(state, rootId);
  if (had && had.top === Math.round(top) && had.pinned === pinned
      && (had.anchor ?? null) === (place ? place.messageId : null) && (had.offset ?? null) === (place ? place.offset : null)) return;
  writeState(win, {
    ...state,
    [THREAD_SCROLL_KEY]: {
      root: rootId, top: Math.round(top), pinned,
      ...(place ? { anchor: place.messageId, offset: place.offset } : {}),
    },
  });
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
  writeState(window, rest);
}

/**
 * Where `rootId` was read, spent once as it opens: what the Workshop lifted,
 * else what the entry on screen keeps (All workshop threads' column, the
 * Messages page). A fresh open pushes an entry with none; null when there
 * is none.
 */
export function takeThreadReturn(rootId: number): ThreadScroll | null {
  if (lifted && lifted.root === rootId) {
    const at = lifted;
    lifted = null;
    return at;
  }
  const win = threadWindow(rootId);
  return win ? keptScrollOf(stateOf(win), rootId) : null;
}

/** How many of a thread's earlier pages a return reads in, looking for its reply. */
export const RETURN_PAGES = 5;

const KEEP_AFTER_MS = 150;

/**
 * The thread's side: keep where it is read while it is open, and once it has
 * loaded, open where a return left it. `ready` is true once its replies are
 * drawn; `pinned` is the thread's own follow-the-newest flag.
 */
export function useThreadReturn(
  scroller: RefObject<HTMLElement | null>,
  { rootId, ready, pinned, loadEarlier = null }: {
    rootId: number | null; ready: boolean; pinned: MutableRefObject<boolean>;
    /** Read the thread's next earlier page in; false when there is none, or it failed. */
    loadEarlier?: (() => Promise<boolean>) | null;
  },
): void {
  const spent = useRef<number | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !rootId || !ready || spent.current === rootId) return;
    spent.current = rootId;
    const back = takeThreadReturn(rootId);
    if (!back || back.pinned) return;
    // The thread's follow (./stick-to-bottom.ts) reads its own scroll events:
    // one landing near the end pins it, which a place further up can be while
    // the rows below it are not at their size yet, and those rows would then
    // carry the reader back to the newest reply. The scroll this makes is
    // the reader's place, not a follow: the listener added after the
    // follow's own keeps it unpinned for it.
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 16);
    const place = (go: () => void) => {
      pinned.current = false;
      const keep = () => { pinned.current = false; };
      el.addEventListener('scroll', keep, { passive: true });
      go();
      frame(() => frame(() => el.removeEventListener('scroll', keep)));
    };
    if (back.anchor == null) {
      place(() => { el.scrollTop = Math.min(back.top, Math.max(0, el.scrollHeight - el.clientHeight)); });
      return;
    }
    const at: ReadPlace = { messageId: back.anchor, offset: back.offset || 0, atEnd: false };
    if (goToPlace(el, at)) { place(() => goToPlace(el, at)); return; }
    // Not drawn: read the earlier pages in until it is, a few at most. Gone,
    // the thread stays at its newest reply.
    if (!loadEarlier) return;
    void (async () => {
      for (let i = 0; i < RETURN_PAGES; i += 1) {
        if (spent.current !== rootId || !(await loadEarlier())) return;
        await new Promise<void>((resolve) => frame(() => resolve()));
        if (spent.current !== rootId || scroller.current !== el) return;
        if (goToPlace(el, at)) { place(() => goToPlace(el, at)); return; }
      }
    })();
  }, [rootId, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (!el || !rootId) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const atEnd = isNearBottom(el);
        keepThreadScroll(rootId, el.scrollTop, atEnd, placeIn(el, atEnd));
      }, KEEP_AFTER_MS);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { if (timer) clearTimeout(timer); el.removeEventListener('scroll', onScroll); };
  }, [rootId]); // eslint-disable-line react-hooks/exhaustive-deps
}
