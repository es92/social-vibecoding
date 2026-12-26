/**
 * What the Needs you page held when this device last drew it, so its loading
 * placeholder has the shape of what is on its way.
 *
 * The page opens with a list (what waits on you to act) or, with nothing to
 * act on, with a vote's card or the page that says nothing waits. Which one
 * is not known until it is read, and is mostly the same as last time.
 *
 * Two numbers, read for nothing but a shape: how many rows the list had and
 * whether a vote waited. Written for one viewer and read back for that viewer
 * alone, as the sidebar's list of communities is (./community-scope.ts). A
 * device with none draws a list.
 */

import { navStore } from '../nav/nav-store.js';

const KEY = 'usernode.needs-shape.v1';

export interface NeedsShape {
  /** Rows under "Waiting on you to act"; null when this device does not know. */
  acts: number | null;
  /** Whether a vote waited; null when this device does not know. */
  votes: boolean | null;
}

function viewer(): string | null {
  return (navStore.get() as { viewer?: string | null }).viewer || null;
}

export function keptNeedsShape(): NeedsShape {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    if (raw && raw.viewer && raw.viewer === viewer() && Number.isInteger(raw.acts) && raw.acts >= 0) {
      return { acts: raw.acts, votes: raw.votes === true };
    }
  } catch { /* nothing kept */ }
  return { acts: null, votes: null };
}

export function keepNeedsShape(acts: number, votes: boolean): void {
  const who = viewer();
  if (!who) return;
  try {
    const next = JSON.stringify({ viewer: who, acts, votes });
    if (window.localStorage.getItem(KEY) !== next) window.localStorage.setItem(KEY, next);
  } catch { /* the next visit draws a list */ }
}
