/**
 * A PRIVATE THREAD OPENED BESIDE A PROJECT'S LIST HAS AN ADDRESS (7 Dec 2026).
 *
 * The Workshop's chat column (../list/beside-chat.tsx) holds one of the
 * viewer's private threads beside the All items list, or over the Workshop
 * where there is no room beside it. Until now the thread lived only in the
 * page's memory (`chatAt`), so a reload opened a new chat, Copy link handed
 * out the Workshop's address, and a bookmark could not reach the thread.
 *
 * Its address is the Workshop's own with the thread named after it:
 *
 *   /app/<slug>/workshop/thread/<rootId>
 *
 * All workshop threads' `#workshop/thread/<id>`, an old Messages
 * `#messages/<id>/thread/<id>` link and a reply thread beside a community's
 * room (#3494) are untouched: only the Workshop's column gets this address.
 *
 * The helpers here are pure but for two small seams, both modelled on the
 * side panel's own (#6110, public/js/app-view.js `_followPanelAddress` /
 * `_restorePanelAddress`):
 *
 *   - the address is written IN PLACE (`history.replaceState`), so opening a
 *     thread adds no step to Back, exactly as an item opened in the panel
 *     does;
 *   - the router (public/js/app.js) reads the address once and notes the
 *     arrival here, and the Workshop takes it (`takeThreadArrival`).
 */

import { useSyncExternalStore } from 'react';

export interface WorkshopThreadAt {
  slug: string;
  rootId: number;
}

function validSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && slug.length > 0;
}

function validRoot(rootId: unknown): rootId is number {
  return typeof rootId === 'number' && Number.isSafeInteger(rootId) && rootId > 0;
}

/** The thread's own address in `slug`'s Workshop, or null for a bad slug or id. */
export function workshopThreadAddress(slug: string, rootId: number): string | null {
  if (!validSlug(slug) || !validRoot(rootId)) return null;
  return `/app/${encodeURIComponent(slug)}/workshop/thread/${rootId}`;
}

/** The Workshop's own address, or null for a bad slug. */
export function workshopAddress(slug: string): string | null {
  if (!validSlug(slug)) return null;
  return `/app/${encodeURIComponent(slug)}/workshop`;
}

/**
 * The thread a Workshop address names. Takes a pathname (`/app/…`) or a hash
 * spelling (`#app/…`) and ignores any `?` or `#` after the path. Exactly
 * `app/<slug>/workshop/thread/<digits>` is accepted, with an optional
 * trailing slash; a non-numeric, zero or leading-zero id, extra segments, an
 * undecodable slug, a slug containing `/`, and the `board`/`dev` spellings
 * are all refused.
 */
export function threadFromWorkshopAddress(path: unknown): WorkshopThreadAt | null {
  if (typeof path !== 'string') return null;
  let value = path.trim();
  if (value.startsWith('#')) value = value.slice(1);
  const cut = value.search(/[?#]/);
  if (cut !== -1) value = value.slice(0, cut);
  value = value.replace(/^\/+/, '').replace(/\/+$/, '');
  const segs = value.split('/');
  if (segs.length !== 5) return null;
  const [root, slugPart, place, thread, idPart] = segs;
  if (root !== 'app' || place !== 'workshop' || thread !== 'thread') return null;
  if (!/^[1-9]\d*$/.test(idPart)) return null;
  const rootId = Number(idPart);
  if (!Number.isSafeInteger(rootId) || rootId <= 0) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(slugPart);
  } catch {
    return null;
  }
  if (!validSlug(slug) || slug.includes('/')) return null;
  return { slug, rootId };
}

// ── The arrival: read by the router, taken once by the Workshop ──────────

let arrivals: WorkshopThreadAt | null = null;
let version = 0;
const listeners = new Set<() => void>();

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The router read `slug`'s thread address: the Workshop opens it once. */
export function noteThreadArrival(slug: string, rootId: number): void {
  if (!validSlug(slug) || !validRoot(rootId)) return;
  if (arrivals && arrivals.slug === slug && arrivals.rootId === rootId) return;
  arrivals = { slug, rootId };
  emit();
}

/** The page's root id waiting for `slug`, spent once; null when there is none. */
export function takeThreadArrival(slug: string): number | null {
  if (!arrivals || arrivals.slug !== slug) return null;
  const rootId = arrivals.rootId;
  arrivals = null;
  return rootId;
}

/**
 * Forget a pending arrival: all of them, or only `slug`'s (and `rootId`'s,
 * when given). The router calls this when a route settles anywhere other
 * than a Workshop thread address, so a thread that named a link never pops
 * open by surprise the next time the person opens All items.
 */
export function dropThreadArrival(slug?: string, rootId?: number): void {
  if (!arrivals) return;
  if (slug != null && arrivals.slug !== slug) return;
  if (rootId != null && arrivals.rootId !== rootId) return;
  arrivals = null;
  emit();
}

/** A page already mounted hears a new arrival. */
export function useThreadArrival(): number {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}

// ── The column's thread root, kept when an item takes the column ─────────
//
// A thread started by New chat has no row to hand the Workshop its root; the
// chat itself is the only one that knows it (../list/beside-chat.tsx). An
// item opened in the side panel unmounts the chat, so the root is kept here
// (per project) while it is gone, and the Workshop asks for it when the item
// closes. A thread the person closes clears it.

let chatRoots: Record<string, number> = {};
let rootVersion = 0;
const rootListeners = new Set<() => void>();

function emitRoot(): void {
  rootVersion += 1;
  for (const listener of rootListeners) listener();
}

function subscribeRoot(listener: () => void): () => void {
  rootListeners.add(listener);
  return () => { rootListeners.delete(listener); };
}

/** The chat column opened `rootId` in `slug`, or closed it with null. */
export function noteWorkshopChatRoot(slug: string, rootId: number | null): void {
  if (!validSlug(slug)) return;
  const had = chatRoots[slug] ?? null;
  const next = validRoot(rootId) ? rootId : null;
  if (had === next) return;
  if (next == null) delete chatRoots[slug];
  else chatRoots[slug] = next;
  emitRoot();
}

/** The root the chat column last opened in `slug`, or null when it closed it. */
export function workshopChatRoot(slug: string): number | null {
  return validSlug(slug) ? chatRoots[slug] ?? null : null;
}

/** Forget every project's remembered root (a page move starts clean). */
export function clearWorkshopChatRoots(): void {
  if (Object.keys(chatRoots).length === 0) return;
  chatRoots = {};
  emitRoot();
}

/** The remembered root for `slug`, re-rendering the Workshop as it changes. */
export function useWorkshopChatRoot(slug: string): number | null {
  return useSyncExternalStore(subscribeRoot, () => workshopChatRoot(slug), () => null);
}

// ── Which project each column thread was opened for (11 Dec 2026, request 7651) ──
//
// A chat thread open in the messages store outlives a project change: moving
// from one project's Workshop to another's left the first project's thread
// drawn beside the second's list, and wrote its address under the second
// project. The store's route carries no project, so each column records here
// which project a thread was opened for, keyed by the page that opened it
// (../list/beside-chat.tsx `host`) and the thread's root.
//
// This is deliberately NOT `chatRoots`: `clearWorkshopChatRoots()` runs on
// every slug change, which would erase exactly the fact needed to notice the
// move. It is in memory only, gone on reload (the address then decides).

const chatProjects = new Map<string, string>();

function chatKey(host: string, rootId: number): string {
  return `${host}\u0000${rootId}`;
}

/** The column named `host` opened `rootId` for `project` (a bad root or a null project is ignored). */
export function noteChatProject(host: string, rootId: number, project: string | null | undefined): void {
  if (!validRoot(rootId) || !validSlug(host) || !validSlug(project)) return;
  chatProjects.set(chatKey(host, rootId), project);
}

/** The project `host`'s thread `rootId` was opened for, or null when it was not recorded. */
export function chatProjectOf(host: string, rootId: number): string | null {
  if (!validRoot(rootId) || !validSlug(host)) return null;
  return chatProjects.get(chatKey(host, rootId)) ?? null;
}

/** Forget every thread's project (a test seam; a page move keeps them on purpose). */
export function clearChatProjects(): void {
  chatProjects.clear();
}

// ── The address writers: the page's address follows the column ───────────

/** The address on screen as a Workshop path, or '' when another screen's. */
function currentWorkshopPath(): string {
  if (typeof window === 'undefined' || !window.location) return '';
  const loc = window.location;
  const hash = String(loc.hash || '').replace(/^#/, '');
  if (hash) return hash.startsWith('app/') ? `/${hash}`.replace(/\/+$/, '') : '';
  return String(loc.pathname || '').replace(/\/+$/, '');
}

function hereAddress(): string {
  const loc = window.location;
  return `${loc.pathname || ''}${loc.search || ''}${loc.hash || ''}`;
}

/**
 * Write the open thread's address in place, as the side panel writes its
 * item's (#6110): only from this Workshop's own address or another thread
 * address of the same slug, so a panel item's address, another project's, or
 * another screen's is never overwritten. A no-op without `history`, and it
 * swallows an exception rather than breaking the chat.
 */
export function followThreadAddress(slug: string, rootId: number): boolean {
  // The thread is open again: a restore waiting from its last going is stale.
  cancelRestoreSoon(slug);
  const to = workshopThreadAddress(slug, rootId);
  if (!to || typeof window === 'undefined' || !window.history) return false;
  const here = currentWorkshopPath();
  if (here !== workshopAddress(slug)) {
    const at = threadFromWorkshopAddress(here);
    if (!at || at.slug !== slug) return false;
  }
  const search = typeof window.location !== 'undefined' && window.location ? String(window.location.search || '') : '';
  const target = `${to}${search}`;
  if (hereAddress() === target) return true;
  try {
    const state = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    window.history.replaceState(state, '', target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Put the Workshop's own address back when the thread closes, only while the
 * address is still that thread's of the same slug. A no-op elsewhere (a
 * panel item's address, another screen, an address already restored).
 */
export function restoreThreadAddress(slug: string): boolean {
  const back = workshopAddress(slug);
  if (!back || typeof window === 'undefined' || !window.history) return false;
  const here = currentWorkshopPath();
  const at = threadFromWorkshopAddress(here);
  if (!at || at.slug !== slug) return false;
  const search = typeof window.location !== 'undefined' && window.location ? String(window.location.search || '') : '';
  const target = `${back}${search}`;
  if (hereAddress() === target) return false;
  try {
    const state = window.history.state && typeof window.history.state === 'object' ? { ...window.history.state } : {};
    window.history.replaceState(state, '', target);
    return true;
  } catch {
    return false;
  }
}

/**
 * restoreThreadAddress a task later (10 Dec 2026): for a column that is
 * going because the page is going somewhere (Open the app, another place, a
 * link). The page writes that address in the same task, after the column has
 * gone; restoring first rewrote the thread's own entry to /workshop under it,
 * so Back from the app or the place could not reach the thread again. A task
 * later, the address is the new page's and this is a no-op; with nothing
 * written in between it restores as it always did.
 */
const restoringSoon = new Map<string, unknown>();

function cancelRestoreSoon(slug: string): void {
  const timer = restoringSoon.get(slug);
  if (timer == null) return;
  restoringSoon.delete(slug);
  if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') window.clearTimeout(timer as number);
}

/** …and a follow before it runs (the column claiming the thread again) cancels it. */
export function restoreThreadAddressSoon(slug: string): void {
  if (typeof window === 'undefined') return;
  cancelRestoreSoon(slug);
  const run = () => { restoringSoon.delete(slug); restoreThreadAddress(slug); };
  if (typeof window.setTimeout !== 'function') { run(); return; }
  restoringSoon.set(slug, window.setTimeout(run, 0));
}

if (typeof window !== 'undefined') {
  const host = ((window as any).UsernodeReact ||= {});
  host.workshopThread = { ...(host.workshopThread || {}), arrive: noteThreadArrival, drop: dropThreadArrival };
}
