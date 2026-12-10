/**
 * THE LIST BESIDE THE CHAT WHEREVER THERE IS ROOM FOR BOTH (iPhone Duo held
 * sideways, 10 Dec 2026). The Workshop's List and the column beside it (the
 * chat, an item's page) stood side by side only in a window of 1180px
 * (`WORKSHOP_SIDE_QUERY`); below it the chat was drawn over the List and ≡
 * switched between the two. An opened Duo held sideways with its rail folded
 * leaves the Workshop's card about 800px, room for a List and a chat, and
 * showed one at a time.
 *
 * So the question is asked of the room the card actually has, not of the
 * window alone:
 *   - `wide`: a window of 1180px or more. Everything there is as it was: the
 *     List at its 380px (or dragged) width, an item's panel beside it, on the
 *     List and the Board alike.
 *   - `compact`: from 768px, below that, when the Workshop's card has at
 *     least `WORKSHOP_SIDE_COMPACT_MIN` (a compact List of 260 to 300px and a
 *     chat of 400px or more). The Workshop draws the two side by side on its
 *     List view only (./workshop.tsx); the Board needs the width and keeps
 *     the chat over it. app.css narrows the List
 *     (THE LIST BESIDE THE CHAT IN A NARROWER CARD).
 *   - null: one at a time, as before (a phone, a narrower card).
 *
 * The card's room is the page's box beside the rail and the Duo's column
 * (`#app-content`, which the rail's width and the strip are taken off, so
 * folding or opening the rail moves the answer) less the card's own gaps off
 * it. It is measured, and measured again whenever that box changes size.
 *
 * Read at mount, as ./workshop.tsx's media flags are: the Workshop mounts on
 * the client into a host AppView makes, so there is no prerender to agree
 * with; the server snapshot (none) is never read for it.
 */

import { useCallback, useSyncExternalStore } from 'react';

import { WORKSHOP_SIDE_QUERY } from './panel-target';

/** The least room the card needs for a compact List and a chat beside it, in px. */
export const WORKSHOP_SIDE_COMPACT_MIN = 700;
/** Where a window has the sidebar layout (no tab bar): the shell's own 768px. */
const DESKTOP_QUERY = '(min-width: 768px)';
/** The card's gaps off the page's box: `--ws-card-gap-start` and `--ws-card-gap-end` (app.css). */
const CARD_GAPS = 8 + 12;

export type WorkshopSideRoom = 'wide' | 'compact' | null;

/** Pure: what a window of `wide`/`desktop` and a page box of `page` px makes room for. */
export function sideRoomFor({ wide, desktop, page }: { wide: boolean; desktop: boolean; page: number }): WorkshopSideRoom {
  if (wide) return 'wide';
  if (!desktop) return null;
  return page - CARD_GAPS >= WORKSHOP_SIDE_COMPACT_MIN ? 'compact' : null;
}

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/**
 * The page's box beside the rail. A project's page is drawn in
 * `#app-content`; a page drawn outside it (All workshop threads, the
 * Workshop with every project in it, ../../ai/index.tsx) names a box of its
 * own that is as wide (`useSideRoomOf`).
 */
export type RoomBox = () => Element | null;
const APP_CONTENT: RoomBox = () => document.getElementById('app-content');

/** The room the Workshop's card has now. */
export function workshopSideRoom(box: RoomBox = APP_CONTENT): WorkshopSideRoom {
  if (typeof document === 'undefined') return null;
  const page = box();
  return sideRoomFor({
    wide: matches(WORKSHOP_SIDE_QUERY),
    desktop: matches(DESKTOP_QUERY),
    page: page ? page.getBoundingClientRect().width : 0,
  });
}

function subscribeTo(box: RoomBox, onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const queries = typeof window.matchMedia === 'function'
    ? [window.matchMedia(WORKSHOP_SIDE_QUERY), window.matchMedia(DESKTOP_QUERY)]
    : [];
  for (const mq of queries) mq.addEventListener('change', onChange);
  window.addEventListener('resize', onChange);
  // The rail folding or opening changes the page's box and not the window.
  const page = box();
  const observer = page && typeof ResizeObserver === 'function' ? new ResizeObserver(() => onChange()) : null;
  if (observer && page) observer.observe(page);
  return () => {
    for (const mq of queries) mq.removeEventListener('change', onChange);
    window.removeEventListener('resize', onChange);
    observer?.disconnect();
  };
}

function subscribe(onChange: () => void): () => void {
  return subscribeTo(APP_CONTENT, onChange);
}

/** The room the Workshop's card has, kept current. */
export function useWorkshopSideRoom(): WorkshopSideRoom {
  return useSyncExternalStore(subscribe, workshopSideRoom, () => null);
}

/**
 * The same answer for a page drawn outside `#app-content`, off the box it
 * names (`box` is a function kept for the page's life). Null until the page
 * is mounted, as the prerender is.
 */
export function useSideRoomOf(box: RoomBox): WorkshopSideRoom {
  const sub = useCallback((onChange: () => void) => subscribeTo(box, onChange), [box]);
  const snap = useCallback(() => workshopSideRoom(box), [box]);
  return useSyncExternalStore(sub, snap, () => null);
}
