/**
 * The first paint's boxes, held at the height this device last drew them
 * (#10 and #1, the polish board of 19 Oct 2026).
 *
 * ── The jumps this removes ─────────────────────────────────────────────
 *
 * The prerendered document paints before the bundle hydrates, and it is
 * skeletons: eight tile placeholders in Home's grid, a card placeholder under
 * Discover and three under Challenges. Then the reads land and the real page
 * takes their place at different heights: the grid shows as many rows as the
 * screen has room for plus "Show all 21 apps", Discover is a rail of cards or
 * one card, and Challenges is one to five cards. On a desktop that was one layout
 * shift of 0.0585 on every cold load (Discover 54 → 121px, Challenges pushed
 * from y 392 to 523), and on a phone the "Show all" row pushing the page
 * down.
 *
 * No skeleton can know those heights; this device can, because it drew them
 * last time. So once they are drawn in their resting shape they are kept
 * here, per window size and text size, and the next load's skeletons are
 * held at them: an inline script in frontend/src/head.html puts them on
 * <html> before the first paint (the `first-paint-reserved` class and one
 * `--reserve-*` property per box), and public/css/app.css applies each one
 * only while its box is still a skeleton. The page then lands in boxes of
 * its own size.
 *
 * ── It is display-only ─────────────────────────────────────────────────
 *
 * A few numbers, read for nothing but a box's height while it is empty, and
 * overwritten by the next paint. A device with none (a first visit, a new
 * window size) draws the skeletons at their own shape, as before.
 *
 * The storage key, the key of a size and the property names are spelled in
 * two places, here and in the head script, and the two must agree:
 * tests/home-first-paint.test.js holds them to each other.
 *
 * ── The welcome hero: what it held, not how tall it was ────────────────
 *
 * Pinned apps stands under the hero, and three of the hero's parts arrive
 * late: the greeting, the buttons under the search, and what stands with the
 * words (Get started, else the newest change). Pinned apps moved 312px down a
 * phone on a cold load as they landed, and 134px on a computer.
 *
 * For these a height would be the wrong thing to keep. It would hold for one
 * window size only, and the greeting takes one line or two by the time of
 * day. So what is kept is WHICH parts were there (`hero` below), whatever the
 * window's size, and each part draws a placeholder in its own classes while
 * it waits (features/home/hero.tsx, panels/get-started.tsx), so the browser
 * gives it the part's own height at any width, text size and language. The
 * head script writes the parts on <html> as `data-home-hold`, and app.css
 * shows only the placeholders named there ("WHILE THE HERO'S PARTS ARE ON
 * THEIR WAY").
 *
 * The desktop sidebar's Recents is held the same way, by its number of rows.
 * Nothing is kept here for it: the head script counts them in the two lists
 * the sidebar draws them from (features/nav/rail-communities.tsx).
 *
 * The greeting is kept as its words, the morning's, the afternoon's and the
 * evening's, and drawn as they are; the votes button's words are kept for its
 * width alone. The greeting has the member's own name in it, so the
 * record names the session it was drawn for (`scope`), the head uses it only
 * while both the session snapshot and the browser's cookie still name that
 * session, and App._dropCachedSession removes it at sign-out.
 *
 * ── The Communities page: how many cards it had ────────────────────────
 *
 * A link to `#communities` is held by its number of cards, Pinned and Joined
 * (`communities` below; features/communities/index.tsx), and that number is
 * the session's own too.
 */

import { gridStore } from '../features/home/grid-store';
import { panelsStore } from '../features/home/panels-store';
import { readApiCacheScope } from './api-cache-identity';

export const RESERVE_KEY = 'usernode.first-paint.v1';

/** How many window sizes are remembered; the oldest goes first. */
const MAX_SIZES = 4;

/** What is kept for one size: each box's height in px, when known. */
export interface Reserve {
  /** #home-apps-section: My apps, the grid and "Show all N apps". */
  homeApps?: number;
  /** #home-discover-section. */
  homeDiscover?: number;
  /** #home-challenges-section. */
  homeChallenges?: number;
}

/** `<width>x<height>|<text size>`: what decides how tall these draw. */
export function reserveKey(win: { innerWidth: number; innerHeight: number }, textSize: string | null): string {
  return `${win.innerWidth}x${win.innerHeight}|${textSize || 'normal'}`;
}

/** What the welcome hero held when this device last drew it. */
export interface HeroKept {
  /** The session it was drawn for (lib/api-cache-identity.ts): no other session uses it. */
  scope: string;
  /** The greeting's words in the morning, the afternoon and the evening. */
  greeting?: string[];
  /** The language they are in, <html lang>. */
  lang?: string;
  /** What stood with the words. */
  beside?: 'started' | 'latest' | '';
  /** When the newest change is a week old, in ms, and is no longer shown. */
  until?: number;
  /** The votes button's words, short and long, or none when no votes waited. */
  votes?: string[];
}

/** How many cards the Communities page had, for the session that saw them. */
export interface CommunitiesKept { scope: string; pinned: number; joined: number }

type Stored = { sizes: Record<string, Reserve & { at: number }>; hero?: HeroKept; communities?: CommunitiesKept };

function read(): Stored {
  try {
    const raw = JSON.parse(window.localStorage.getItem(RESERVE_KEY) || 'null');
    if (raw && raw.sizes && typeof raw.sizes === 'object') return raw as Stored;
  } catch { /* nothing kept */ }
  return { sizes: {} };
}

/** Merge `patch` into what is kept for `key`, dropping the oldest sizes past MAX_SIZES. Never throws. */
export function saveReserve(key: string, patch: Reserve, now = Date.now()): void {
  try {
    const stored = read();
    const prev = stored.sizes[key] || { at: 0 };
    const changed = (Object.keys(patch) as (keyof Reserve)[]).some((k) => prev[k] !== patch[k]);
    if (!changed) return;
    stored.sizes[key] = { ...prev, ...patch, at: now };
    const keys = Object.keys(stored.sizes).sort((a, b) => stored.sizes[b].at - stored.sizes[a].at);
    for (const old of keys.slice(MAX_SIZES)) delete stored.sizes[old];
    window.localStorage.setItem(RESERVE_KEY, JSON.stringify(stored));
  } catch { /* the next load draws the skeletons at their own shape */ }
}

/** Merge `patch` into what is kept of the hero, for the session signed in now. Never throws. */
export function saveHero(patch: Omit<HeroKept, 'scope'>): void {
  try {
    const scope = readApiCacheScope(document);
    if (!scope) return;
    const stored = read();
    const prev = stored.hero && stored.hero.scope === scope ? stored.hero : { scope };
    const next = { ...prev, ...patch };
    if (JSON.stringify(next) === JSON.stringify(stored.hero)) return;
    stored.hero = next;
    window.localStorage.setItem(RESERVE_KEY, JSON.stringify(stored));
  } catch { /* the next load draws Home without them, as a first visit does */ }
}

/** Keep how many cards the Communities page has, for the session signed in now. Never throws. */
export function saveCommunities(pinned: number, joined: number): void {
  try {
    const scope = readApiCacheScope(document);
    if (!scope) return;
    const stored = read();
    const had = stored.communities;
    if (had && had.scope === scope && had.pinned === pinned && had.joined === joined) return;
    stored.communities = { scope, pinned, joined };
    window.localStorage.setItem(RESERVE_KEY, JSON.stringify(stored));
  } catch { /* the next load holds a first visit's number */ }
}

/** How many cards the Communities page had when this device last read it, or null. */
export function keptCommunities(): CommunitiesKept | null {
  try {
    const kept = read().communities;
    return kept && kept.scope === readApiCacheScope(document) && kept.pinned >= 0 && kept.joined >= 0 ? kept : null;
  } catch { return null; }
}

/** How long the newest change is shown for (src/services/home-week.js). */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * What stands with the hero's words now, or null while that is not known: before
 * the panels' first paint, or when their read failed, which draws nothing and
 * says nothing about the next visit.
 */
export function besideNow(): Pick<HeroKept, 'beside' | 'until'> | null {
  const { painted, started, week } = panelsStore.get();
  const panels = (window as unknown as { HomePanels?: { _data?: unknown } }).HomePanels;
  if (!painted || !panels?._data) return null;
  if (started?.mode === 'cards') return { beside: 'started', until: undefined };
  if (week?.latest) return { beside: 'latest', until: (Date.parse(week.latest.liveAt || '') || 0) + WEEK_MS };
  return { beside: '', until: undefined };
}

/**
 * What Home will hold for somebody signed in on this page, where the head knew
 * nobody: only what is sure. New project is on every member's Home but a
 * private member's (no invite lets them make one), and Get started is on it on
 * the account's first day. For an older account on a new device it may be long
 * finished, so nothing is held.
 */
export function firstHold(user: { privateMember?: boolean; createdAt?: string | null } | null | undefined, now = Date.now()): string {
  if (!user || user.privateMember) return '';
  const age = now - (Date.parse(user.createdAt || '') || 0);
  return age < 24 * 60 * 60 * 1000 ? 'actions beside started' : 'actions';
}

function heightOf(el: Element | null): number {
  // Exact to the hundredth, not rounded to the pixel: a box half a pixel out
  // is still a shift.
  return el ? Math.round(el.getBoundingClientRect().height * 100) / 100 : 0;
}

function shown(el: Element | null): boolean {
  return !!el && !el.classList.contains('hidden') && el.getClientRects().length > 0;
}

/**
 * What is on screen now, for the boxes that are in their resting shape: Home
 * when the launcher is at rest (not a search, not edit mode, not "Show all"
 * pressed, no load notice) and both sections are painted.
 */
export function measure(doc: Document = document): Reserve {
  const out: Reserve = {};
  const screen = doc.getElementById('home-screen');
  if (!shown(screen)) return out;
  const grid = gridStore.get();
  const home = (window as unknown as { Home?: { _appsExpanded?: boolean; _query?: string } }).Home;
  if (grid.ready && grid.view === 'grid' && !grid.notice && !grid.editing && panelsStore.get().painted
      && !home?._appsExpanded && !(home?._query || '').trim()) {
    out.homeApps = heightOf(doc.getElementById('home-apps-section'));
    out.homeDiscover = heightOf(doc.getElementById('home-discover-section'));
    out.homeChallenges = heightOf(doc.getElementById('home-challenges-section'));
  }
  return out;
}

let installed = false;
/**
 * Keep the heights whenever one of the boxes changes size in its resting
 * shape. Installed once, by the browser entry after hydration (main.tsx).
 */
export function installFirstPaintReserve(): void {
  if (installed || typeof window === 'undefined' || typeof window.ResizeObserver !== 'function') return;
  installed = true;
  let frame = 0;
  const record = () => {
    frame = 0;
    const r = measure();
    if (!Object.keys(r).length) return;
    saveReserve(reserveKey(window, document.documentElement.getAttribute('data-text-size')), r);
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(record);
  };
  const observer = new window.ResizeObserver(schedule);
  for (const id of ['home-apps-section', 'home-discover-section', 'home-challenges-section']) {
    const el = document.getElementById(id);
    if (el) observer.observe(el);
  }
  gridStore.subscribe(schedule);
  panelsStore.subscribe(schedule);
  panelsStore.subscribe(() => {
    const beside = besideNow();
    if (beside) saveHero(beside);
  });
  document.addEventListener('sv:session', (event) => {
    const root = document.documentElement;
    const hold = root.hasAttribute('data-home-hold') ? '' : firstHold((event as CustomEvent).detail?.user);
    if (hold) root.setAttribute('data-home-hold', hold);
  });
}
