/**
 * What the Needs you page held when this device last drew it, so its loading
 * placeholder has the shape of what is on its way.
 *
 * The page opens with a vote's card or the page that says nothing waits. Which
 * one is not known until it is read, and is mostly the same as last time.
 *
 * One flag, read for nothing but a shape: whether a vote waited. Written for
 * one viewer and read back for that viewer alone, as the sidebar's list of
 * communities is (./community-scope.ts). A device with none draws a card.
 */

import { navStore } from '../nav/nav-store.js';

const KEY = 'usernode.needs-shape.v1';

export interface NeedsShape {
  /** Whether a vote waited; null when this device does not know. */
  votes: boolean | null;
}

function viewer(): string | null {
  return (navStore.get() as { viewer?: string | null }).viewer || null;
}

export function keptNeedsShape(): NeedsShape {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    if (raw && raw.viewer && raw.viewer === viewer() && typeof raw.votes === 'boolean') {
      return { votes: raw.votes };
    }
  } catch { /* nothing kept */ }
  return { votes: null };
}

export function keepNeedsShape(votes: boolean): void {
  const who = viewer();
  if (!who) return;
  try {
    const next = JSON.stringify({ viewer: who, votes });
    if (window.localStorage.getItem(KEY) !== next) window.localStorage.setItem(KEY, next);
  } catch { /* the next visit draws a card */ }
}
