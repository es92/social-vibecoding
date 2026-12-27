/**
 * WHERE THE PERSON WAS IN NEEDS YOU when a card's button took them to its
 * page (26 Dec 2026), so coming back goes on from there: the same card while
 * it still waits, else the next (./model.ts backInRun). Kept for this page
 * load, one place a page: every project's, or one project's own by its slug.
 * It is used once, by the visit that comes back.
 */

import type { RunPlace } from './model';

const places = new Map<string, RunPlace>();

/** Every project's Needs you, which has no slug. */
export const EVERY_PROJECT = '';

export function keepPlace(where: string, place: RunPlace): void {
  places.set(where, place);
}

export function keptPlace(where: string): RunPlace | null {
  return places.get(where) || null;
}

export function dropPlace(where: string): void {
  places.delete(where);
}
