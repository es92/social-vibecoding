/**
 * How tall one late part of a page was when this device last drew it, so its
 * loading placeholder can take the same room.
 *
 * A topic's figures are one line or twelve tiles, and somebody's standing is
 * four lines or nine, or no card at all. None of that is known before the
 * read, and a placeholder of another height moves everything under it when
 * the read lands. This device drew the part last time, so it can keep its
 * height. ./first-paint-reserve.ts does the same for Home's boxes, before the
 * bundle has run; this is for a part that React draws later.
 *
 * Kept per part, window width and text size, for the session that drew it:
 * another account on this device starts with none. Only a height and a word
 * for what was drawn (`as`) are kept, never what it said. With nothing kept
 * a placeholder has its own shape, which is a guess.
 */

import { useEffect, type RefObject } from 'react';

import { readApiCacheScope } from './api-cache-identity';

export const KEPT_ROOM_KEY = 'usernode.kept-room.v1';

/** How many parts are kept, at one width each; the oldest goes first. */
export const KEPT_ROOM_MAX = 32;

export interface KeptRoom {
  /** Its height in px, or null when it was last drawn at another width. */
  height: number | null;
  /** What was drawn there, in the words of the part that keeps it. */
  as: string;
}

type Stored = { scope: string; rooms: Record<string, [number, string]> };

/**
 * `outerWidth`, because this is asked while a page is being drawn: a phone's
 * browser answers `innerWidth` with a layout of everything drawn so far,
 * which is most of what a placeholder costs. It is a key, not a measure.
 */
function sizeKey(): string {
  return `${window.outerWidth}|${document.documentElement.getAttribute('data-text-size') || 'normal'}`;
}

function read(): Stored {
  const scope = readApiCacheScope(document) || '';
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEPT_ROOM_KEY) || 'null');
    if (raw && raw.scope === scope && raw.rooms && typeof raw.rooms === 'object') return raw as Stored;
  } catch { /* nothing kept, or nowhere to keep it */ }
  return { scope, rooms: {} };
}

/** What was drawn last for `name`, or null when this device has not drawn it. */
export function keptRoom(name: string): KeptRoom | null {
  if (typeof window === 'undefined') return null;
  const { rooms } = read();
  const here = rooms[`${name}|${sizeKey()}`];
  if (Array.isArray(here)) return { height: Number(here[0]), as: String(here[1]) };
  const other = Object.keys(rooms).reverse().find((key) => key.startsWith(`${name}|`));
  return other ? { height: null, as: String(rooms[other][1]) } : null;
}

/** Keep what `name` was drawn as, and how tall. Never throws. */
export function keepRoom(name: string, height: number, as: string): void {
  if (typeof window === 'undefined') return;
  const stored = read();
  const key = `${name}|${sizeKey()}`;
  const had = stored.rooms[key];
  if (had && had[0] === height && had[1] === as) return;
  // Last written, last to go.
  delete stored.rooms[key];
  stored.rooms[key] = [height, as];
  for (const old of Object.keys(stored.rooms).slice(0, -KEPT_ROOM_MAX)) delete stored.rooms[old];
  try {
    window.localStorage.setItem(KEPT_ROOM_KEY, JSON.stringify(stored));
  } catch { /* storage full or refused: the next placeholder guesses */ }
}

/**
 * Keep the height of `ref`'s element under `name` for as long as it is drawn,
 * following every change of size. Nothing is kept while `name` is null.
 * `cut` says how much of it scrolls out of sight for want of room: the whole
 * height is kept, so a placeholder is cut short by what is beside it now.
 */
export function useKeepRoom(ref: RefObject<HTMLElement | null>, name: string | null, as: string, cut?: (el: HTMLElement) => number): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !name || typeof ResizeObserver !== 'function') return undefined;
    // The observer is told the size after layout, so nothing is measured here.
    const seen = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1]?.borderBoxSize?.[0];
      // A part on a hidden screen has no boxes, and is not zero tall.
      if (!box || !el.getClientRects().length) return;
      keepRoom(name, Math.round((box.blockSize + (cut ? cut(el) : 0)) * 10) / 10, as);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, name, as, cut]);
}
