/**
 * HOW MANY ROWS NEEDS YOU HAD, KEPT ON THIS DEVICE (26 Dec 2026).
 *
 * While Needs you is being read, both task lists (../../ai/lists.tsx AiCards,
 * ./board-list.tsx) draw rows in its place (./needs-wait.tsx), so that what
 * is under it stays where it is when the real rows arrive. How many is the
 * number this device last drew for this account and this list:
 *
 *   kept, and not zero   that many rows, each two or three lines tall
 *   kept as zero         none: the section is its head alone
 *   nothing kept         a project's Workshop: the rows of the board, which
 *                        has been read by then, that ask you something;
 *                        All workshop threads: three
 *   nobody signed in     none
 *   a search or a filter none: how many match is not known
 *
 * AT REST. What is kept is what the list folds to (its usual first rows and
 * the unread ones), without the rows shown only because they were new on this
 * visit, moved while the page was up or are open beside the list: by the next
 * visit those are folded again.
 *
 * WHOSE IT IS. The numbers carry the session's cache partition
 * (../../../lib/api-cache-identity.ts), as the kept copies of people's reads
 * do (../../../lib/kept-copies.ts), and are read back only under that one. A
 * sign-out removes them (App._dropCachedSession). They are in localStorage
 * and not among those copies because app.js's boot step draws the rows on a
 * cold load, before the bundle has arrived (App._drawBootNeeds). The key, the
 * name of the tab's list and the three rows are written in both places, and
 * tests/task-model.test.js holds the two to each other.
 */

import { useSyncExternalStore } from 'react';

import { readApiCacheScope } from '../../../lib/api-cache-identity';
import { rowLines, type Line } from '../../ai/lines';

export const NEEDS_ROWS_KEY = 'usernode.needs-rows.v1';

/** The name All workshop threads' number is kept under; a project's Workshop is `app:<slug>`. */
export const ALL_THREADS = 'all';

/** How many lists are remembered; the one drawn longest ago goes first. */
const MAX_LISTS = 40;
/** More rows than any window shows. */
const MAX_ROWS = 40;

/** Needs you's rows, counted by how tall each is drawn, and whether Show more is under them. */
export interface NeedsRows {
  /** Two lines: a title and where it is. */
  two: number;
  /** Three: its project's name over them. */
  three: number;
  more: boolean;
}

/** All workshop threads, where this device has no number yet. */
export const UNKNOWN_ROWS: NeedsRows = { two: 0, three: 3, more: false };

/** Pure: the rows a section of these lines rests at. `first`: where it folds; `more`: something reads further. */
export function restRows(lines: readonly Line[], first: number, more = false): NeedsRows {
  const shown = lines.filter((line, i) => i < first || line.fresh).slice(0, MAX_ROWS);
  const three = shown.filter((line) => rowLines(line) === 3).length;
  return { two: shown.length - three, three, more: more || shown.length < lines.length };
}

/** Pure: as kept, and as a snapshot React can compare: "2,5,1". */
export function writtenRows(rows: NeedsRows): string {
  return [rows.two, rows.three, rows.more ? 1 : 0].join(',');
}

/** Pure: what was kept, or null for anything else. */
export function readRows(raw: unknown): NeedsRows | null {
  const match = /^(\d{1,2}),(\d{1,2}),([01])$/.exec(typeof raw === 'string' ? raw : '');
  if (!match) return null;
  return { two: Math.min(MAX_ROWS, Number(match[1])), three: Math.min(MAX_ROWS, Number(match[2])), more: match[3] === '1' };
}

interface Stored { scope: string; lists: Record<string, string> }

/** The numbers kept for the session signed in now; null when nobody is. */
function stored(): Stored | null {
  const scope = readApiCacheScope();
  if (!scope) return null;
  try {
    const kept = JSON.parse(window.localStorage.getItem(NEEDS_ROWS_KEY) || 'null');
    if (kept && kept.scope === scope && kept.lists && typeof kept.lists === 'object') return kept as Stored;
  } catch { /* nothing kept */ }
  return { scope, lists: {} };
}

/** A demo's made-up rows are kept apart, as the kept copies' are. */
function nameOf(list: string): string {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1' ? `demo:${list}` : list;
  } catch { return list; }
}

/** Keep the rows this list rests at. */
export function keepNeedsRows(list: string, rows: NeedsRows): void {
  const kept = stored();
  if (!kept) return;
  const name = nameOf(list);
  const value = writtenRows(rows);
  // Written again only when it says something new, the order lists were drawn in included.
  if (kept.lists[name] === value && Object.keys(kept.lists).pop() === name) return;
  delete kept.lists[name];
  kept.lists[name] = value;
  for (const old of Object.keys(kept.lists).slice(0, -MAX_LISTS)) delete kept.lists[old];
  try { window.localStorage.setItem(NEEDS_ROWS_KEY, JSON.stringify(kept)); } catch { /* the next visit draws what it does with nothing kept */ }
}

/**
 * As the document draws them (App._drawBootNeeds), or '' where it has no
 * numbers: the prerender itself, and a page the boot step left alone.
 */
function drawnRows(): string {
  const style = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#ai-board-list [data-needs-wait]')?.style;
  const rows = ['two', 'three', 'more'].map((part) => style?.getPropertyValue(`--needs-${part}`).trim() || '');
  return rows.every(Boolean) ? rows.join(',') : '';
}

const never = () => () => {};
/** Marks the first render's answer, which is the document's whatever it holds. */
const DOCUMENT = 'document:';

/**
 * The rows to draw while `list` is read; null draws nothing. `list` is null
 * once it has been read, or while it is narrowed. `guess`: the rows already
 * known to ask, where nothing is kept. In the first render, which has to be
 * the document's own, they are the document's: 'document' where it has no
 * numbers (./needs-wait.tsx).
 */
export function useNeedsWait(list: string | null, guess: readonly Line[] | null, first: number): NeedsRows | 'document' | null {
  const wait = useSyncExternalStore(
    never,
    () => {
      const kept = list == null ? null : stored();
      if (!kept) return '';
      return writtenRows(readRows(kept.lists[nameOf(list!)]) || (guess ? restRows(guess, first) : UNKNOWN_ROWS));
    },
    () => (list == null ? '' : DOCUMENT + drawnRows()),
  );
  if (wait.startsWith(DOCUMENT)) return readRows(wait.slice(DOCUMENT.length)) || 'document';
  const rows = readRows(wait);
  return rows && (rows.two || rows.three || rows.more) ? rows : null;
}
