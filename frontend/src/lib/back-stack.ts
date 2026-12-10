/**
 * The device back button, for things that are open rather than navigated to.
 *
 * SCREENS ALREADY WORK. Settings, admin, browse, apps and chats are hash
 * routes — `app.js` writes `location.hash` in seventeen places — so a device
 * back walks the browser history and the shell's own popstate handler
 * (`App._routeFromHash`) rebuilds the screen. Nothing here touches that.
 *
 * DIALOGS AND SHEETS DO NOT. They are React state with no history entry at
 * all, so the press falls past them: on Android it reached the native shell,
 * which had nothing left to pop and did nothing (usernode#1521), and once
 * that shell exits at its root instead, the same press would close the whole
 * app while the viewer was only trying to dismiss a dialog. A dismissible
 * surface has to own a history record for back to mean "close this".
 *
 * ── Why a same-URL record ──────────────────────────────────────────────
 *
 * Opening a dialog pushes a record at the SAME address. It is deliberately
 * not a route: a dialog is not a place, its identity is not in the URL, and
 * making it one would put every dialog in the shell's router and in every
 * shared link. The record exists only to give back something to consume.
 *
 * Popping it must therefore NOT reach the page's own popstate listeners, and
 * the shell's router (`App._routeFromHash`) above all. Re-running it at an
 * unchanged address is not the no-op it looks like: on a project's Dev page
 * `restoreFromHash` -> `switchTab` rebuilds `#dev-section`
 * from scratch, so the whole page blanked for a few hundred ms every
 * time a dialog closed over it (#2811). The listener at the bottom of this
 * file runs in the capture phase and stops the event when `handlePopstate`
 * says the traversal was one of ours AND left the address where it was. A
 * traversal that did move the address (something navigated while the
 * surface was open) is passed on, because then there IS a route to restore.
 *
 * ── Dismissing by other means ──────────────────────────────────────────
 *
 * Tapping ✕ or the backdrop closes the surface without a back press, and the
 * record it pushed is still there. Left alone, the NEXT back would spend
 * itself on a dialog that is already gone. So a release consumes its own
 * record with `history.back()`, flagged so the popstate that follows is not
 * mistaken for the user pressing back.
 *
 * Only the TOP entry consumes a record. Releasing one underneath (two
 * surfaces closing out of order) would otherwise eat a record belonging to
 * something still open. The address and marker must also still belong to
 * that entry: blocking an app navigates Home while its report receipt stays
 * open, and closing the receipt must not undo that newer navigation.
 *
 * ── Refusing to close ──────────────────────────────────────────────────
 *
 * `close()` may answer `false` — a dialog guarding unsaved work. The record
 * is then put back, so the surface keeps its claim on the next press instead
 * of silently handing it to whatever is underneath.
 *
 * ── Closing because something is navigating (QA 2026-09-24 Q16) ────────
 *
 * Sheets and menus close on the way to somewhere: a notification row, a menu
 * row, a link inside the profile editor. The caller closes the surface and
 * then writes the address in the same task. Spending the record there is
 * wrong in both of the ways a browser can order it: `history.back()` is
 * queued, the navigation lands first, and the queued traversal then either
 * undoes the navigation or is dropped and leaves the record behind it. So a
 * release can say `{ navigating: true }`: the entry leaves the stack at once,
 * and the record is spent one task later, and only if the page is still
 * standing on it. If an address was written in between, the record stays
 * where it is, under the new entry.
 *
 * Any release checks the same thing before it spends: a record is only ever
 * spent from on top of it. A dialog that closes after its own caller already
 * navigated (Leave group does exactly that) would otherwise send the viewer
 * back to the page they just left.
 *
 * ── Handing off to another surface ─────────────────────────────────────
 *
 * One surface can close and another open in the same task: App settings'
 * "Who can see & change it" button, and the same row in Members. The close
 * spends its record with `history.back()`, which is queued; opening the next
 * surface in that same task pushes a record on top and clears the flag that
 * marked the traversal as ours. When the traversal lands it looks like a Back
 * press, so it closes the surface that just opened (#5801). `afterSpent(fn)`
 * runs `fn` only once the close's record has been spent, and the module-level
 * `afterBackSettles` is the form `useDialog`'s `closeThen` uses. A navigating
 * release defers its own `spend()` through `later()`, so `afterSpent` cannot
 * see it coming; a hand-off therefore uses a plain close.
 *
 * ── A record nobody owns is a step to pass through ─────────────────────
 *
 * Every record carries an id, so a record whose surface has gone is
 * recognisable when a traversal lands on it. It sits at the same address as
 * the entry below it, so stopping there would cost the viewer a press that
 * does nothing. `handlePopstate` passes through it instead: onward in the
 * direction of travel, which the Navigation API reports where the browser
 * has it and which is otherwise taken to be back (the device button, and the
 * only direction a phone has).
 *
 * ── Unless an address was written over it: then it is a place ─────────
 *
 * Some surfaces write their own address over their record (a Workshop
 * thread, `/app/<slug>/workshop/thread/<id>`; an item in the side panel).
 * Left behind by a link out of it, that record no longer sits at the address
 * below it: it is where the person was. Passing through it took Back from
 * the request page to the Workshop's list instead of the thread it was
 * opened from (10 Dec 2026). So a record this document made, landed on at
 * an address other than the one it was pushed at, is stopped at: the router
 * hears the landing as any other, and the surface it names opens again with
 * a record of its own. The address each record was pushed at is remembered
 * when it leaves the stack (`leftAt`); a record from an earlier document has
 * none, and is passed through as before.
 */

import { useSyncExternalStore } from 'react';
import { isEmbeddedPanel } from './side-panel-mode';

/** What a dismissible surface answers when back reaches it. */
export type DismissResult = boolean | void;

export interface BackStackEntry {
  close: () => DismissResult;
  /** The address the surface opened at — the one its record was pushed at. */
  href?: string | null;
  /** Written into the record, so the page can tell whether it stands on it. */
  id?: string;
  /**
   * The record's Navigation API key, where the browser has one. It survives a
   * `replaceState` over the record (the id in its state does not), so it is
   * the better answer to "is the page standing on it".
   */
  key?: string | null;
}

export interface ReleaseOptions {
  /**
   * The surface is closing because the caller is about to navigate, in this
   * same task. The record is spent a task later, and only if nothing moved.
   */
  navigating?: boolean;
}

/** Hand the claim back. See the header on navigating releases. */
export type Release = (options?: ReleaseOptions) => void;

export interface BackStack {
  /** Claim the next back press. Returns the release for when it closes. */
  push(close: () => DismissResult): Release;
  /** Run one back press. True when a surface consumed it. */
  handlePop(): boolean;
  /**
   * Run `fn` once a self-spent traversal has landed — at once when none is
   * pending. See the header on handing off to another surface.
   */
  afterSpent(fn: () => void): void;
  /**
   * Run one popstate: `handlePop`, plus whether the traversal belonged
   * entirely to a surface — a press it consumed, or a release spending its own
   * record — and left the address unchanged. True means the rest of the page
   * must not see this popstate: nothing was navigated.
   */
  handlePopstate(): boolean;
  readonly size: number;
  /** Called after every change to `size`. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

type HistoryLike = {
  state?: unknown;
  pushState(state: unknown, title: string): void;
  back(): void;
  forward?(): void;
};
/** The slice of the Navigation API this uses: which way a traversal went. */
type NavigationLike = {
  currentEntry?: { index: number; key?: string } | null;
  canGoBack?: boolean;
  canGoForward?: boolean;
  addEventListener?(
    type: 'currententrychange',
    listener: (event: { navigationType?: string; from?: { index: number; url?: string | null } | null }) => void,
  ): void;
};
type WindowLike = {
  history: HistoryLike;
  location?: { href: string };
  navigation?: NavigationLike | null;
  setTimeout?: (fn: () => void, ms?: number) => unknown;
};

/** The marker on our own records, so they are recognisable in a debugger. */
export const DISMISS_STATE_KEY = '__unDismissDepth';
/** Which surface a record belongs to. Unique per document. */
export const DISMISS_ID_KEY = '__unDismissId';
/**
 * How long a hand-off waits for the close's traversal before opening anyway.
 * Long enough for any browser's popstate, short enough not to feel stuck.
 */
const SPENT_FALLBACK_MS = 400;

export function createBackStack(win: WindowLike): BackStack {
  const stack: BackStackEntry[] = [];
  const listeners = new Set<() => void>();
  const changed = () => { for (const listener of listeners) listener(); };
  // Set while we spend a record ourselves, so the popstate it causes is not
  // read as a fresh press. Cleared by that popstate, or by a push that
  // overtakes it.
  let selfSpent = false;
  // Where that self-spent traversal started — see handlePopstate.
  let spentFrom: string | null = null;
  // Callbacks waiting for that traversal to land (a close-then-open hand-off).
  const spentWaiters: Array<() => void> = [];
  let spentTimer: unknown = null;
  // Which way a pass through an unowned record is going, while it goes.
  let skipping: 'back' | 'forward' | null = null;

  // Ids are unique per document: a counter under a per-document prefix, so a
  // record left by an earlier load never matches a surface open in this one.
  const idPrefix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}:`;
  let nextId = 0;

  // The current address, or null where the host has none to report (a test
  // double), in which case no traversal is ever judged to be in place.
  const href = (): string | null => {
    try {
      return win.location?.href ?? null;
    } catch {
      return null;
    }
  };

  // The id of the record the page is standing on, if it is standing on one.
  const currentId = (): string | null => {
    try {
      const state = win.history.state as Record<string, unknown> | null | undefined;
      const id = state && typeof state === 'object' ? state[DISMISS_ID_KEY] : null;
      return typeof id === 'string' ? id : null;
    } catch {
      return null;
    }
  };

  // The direction of the traversal that is landing now, from the Navigation
  // API where there is one — its `currententrychange` fires before popstate.
  const nav = win.navigation || null;
  const currentKey = (): string | null => {
    try {
      return nav?.currentEntry?.key ?? null;
    } catch {
      return null;
    }
  };
  // Keys of records left behind by a surface that has gone. The ids in their
  // state answer the same question, unless something replaced that state.
  const deadKeys = new Set<string>();

  // A record whose surface has gone: released, closed out of order, or left
  // under a navigation.
  const unownedHere = (): boolean => {
    const id = currentId();
    if (id !== null && !stack.some((entry) => entry.id === id)) return true;
    const key = currentKey();
    return key !== null && deadKeys.has(key) && !stack.some((entry) => entry.key === key);
  };

  // Is the page on this entry's record right now? A copied or replayed
  // marker can still match by id/key at a different address (blocking an
  // app navigates Home while its report receipt's copied state tags along),
  // so the address it was pushed at must also still be the current one.
  const standingOn = (entry: BackStackEntry): boolean => {
    if (entry.href != null && href() !== entry.href) return false;
    const key = currentKey();
    if (entry.key && key) return key === entry.key;
    return currentId() === entry.id;
  };

  // Where each record that left the stack was pushed, by its id and its key:
  // landed on at another address, it is a place (see the header). Bounded:
  // only the newest few can still be reached by a press or two.
  const pushedAt = new Map<string, string>();
  const LEFT_KEPT = 64;
  const noteLeft = (entry: BackStackEntry) => {
    if (entry.href == null) return;
    for (const name of [entry.id ? `id:${entry.id}` : null, entry.key ? `key:${entry.key}` : null]) {
      if (!name) continue;
      pushedAt.delete(name);
      pushedAt.set(name, entry.href);
    }
    while (pushedAt.size > LEFT_KEPT) pushedAt.delete(pushedAt.keys().next().value as string);
  };
  // The address the record the page stands on was pushed at, when this
  // document pushed it and it has left the stack; null otherwise.
  const leftAt = (): string | null => {
    const key = currentKey();
    if (key && pushedAt.has(`key:${key}`)) return pushedAt.get(`key:${key}`) ?? null;
    const id = currentId();
    return id && pushedAt.has(`id:${id}`) ? pushedAt.get(`id:${id}`) ?? null : null;
  };

  // Left behind: remembered, so a traversal onto it passes through.
  const abandon = (entry: BackStackEntry) => {
    if (entry.key) deadKeys.add(entry.key);
    noteLeft(entry);
  };
  let traversedFrom: { index: number; url: string | null } | null = null;
  try {
    nav?.addEventListener?.('currententrychange', (event) => {
      traversedFrom = event.navigationType === 'traverse' && event.from
        ? { index: event.from.index, url: event.from.url ?? null }
        : null;
    });
  } catch {
    /* No Navigation API: every pass through goes back. */
  }
  const traversal = (): { dir: 'back' | 'forward'; from: string | null } | null => {
    const from = traversedFrom;
    traversedFrom = null;
    const at = nav?.currentEntry?.index;
    if (!from || typeof at !== 'number' || at === from.index) return null;
    return { dir: at < from.index ? 'back' : 'forward', from: from.url };
  };

  const later = (fn: () => void) => {
    const schedule = win.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
    if (schedule) schedule(fn, 0);
    else fn();
  };

  // Each queued callback runs exactly once, from whichever path gets here
  // first: the traversal's popstate, or the fallback timer below.
  const drainSpent = () => {
    const waiting = spentWaiters.splice(0);
    for (const fn of waiting) fn();
  };

  function afterSpent(fn: () => void): void {
    if (!selfSpent) {
      fn();
      return;
    }
    spentWaiters.push(fn);
    // A browser can drop the traversal (a history it will not move, a record
    // replaced under us). The hand-off must never be left unopened.
    if (spentTimer == null) {
      const schedule = win.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
      if (schedule) spentTimer = schedule(() => { spentTimer = null; drainSpent(); }, SPENT_FALLBACK_MS);
      else drainSpent();
    }
  }

  const record = (entry: BackStackEntry) => {
    try {
      const prev = (win.history.state ?? null) as Record<string, unknown> | null;
      win.history.pushState({
        ...(prev || {}),
        [DISMISS_STATE_KEY]: stack.length,
        [DISMISS_ID_KEY]: entry.id,
      }, '');
      entry.key = currentKey();
    } catch {
      /* A history a sandbox will not let us write is not worth throwing over. */
    }
  };

  // Spend the record the page is standing on, flagged as ours.
  function spend(): void {
    selfSpent = true;
    spentFrom = href();
    try {
      win.history.back();
    } catch {
      selfSpent = false;
    }
  }

  // Keep travelling past an unowned record, flagged as ours.
  function passThrough(dir: 'back' | 'forward'): void {
    // Nowhere to go that way: stay put rather than hold `selfSpent` for a
    // traversal that is never coming.
    if (dir === 'forward' && !(nav?.canGoForward && win.history.forward)) return;
    if (dir === 'back' && nav && nav.canGoBack === false) return;
    selfSpent = true;
    spentFrom = href();
    skipping = dir;
    try {
      if (dir === 'back') win.history.back();
      else win.history.forward?.();
    } catch {
      selfSpent = false;
      skipping = null;
    }
  }

  function push(close: () => DismissResult): Release {
    nextId += 1;
    const entry: BackStackEntry = { close, href: href(), id: `${idPrefix}${nextId}` };
    stack.push(entry);
    selfSpent = false;
    skipping = null;
    record(entry);
    changed();
    return (options?: ReleaseOptions) => release(entry, options);
  }

  function release(entry: BackStackEntry, options?: ReleaseOptions): void {
    const at = stack.indexOf(entry);
    // Already gone: handlePop took it before the surface's own close ran,
    // which is the ordinary path when the viewer pressed back.
    if (at === -1) return;
    stack.splice(at, 1);
    changed();
    // Not the top — somebody else's record is newer than ours. Dropping the
    // entry is enough; spending a record here would steal theirs. Ours is now
    // unowned, so a traversal that lands on it later passes through.
    if (at !== stack.length) {
      abandon(entry);
      return;
    }
    if (options?.navigating) {
      // See the header: the caller is about to write an address.
      later(() => {
        if (standingOn(entry)) { noteLeft(entry); spend(); }
        else abandon(entry);
      });
      return;
    }
    // Only ever spent from on top of it. Somewhere else, a back() would take
    // the viewer off the page they are on.
    if (!standingOn(entry)) {
      abandon(entry);
      return;
    }
    noteLeft(entry);
    spend();
  }

  function handlePop(): boolean {
    if (selfSpent) {
      selfSpent = false;
      // A hand-off's open runs a task later, once the popstate listener has
      // finished — including any passThrough it decides on below.
      if (spentWaiters.length) later(drainSpent);
      return false;
    }
    const top = stack[stack.length - 1];
    if (!top) return false;
    stack.pop();
    // Popped BEFORE close runs, so the surface's own release finds nothing
    // and does not spend a second record.
    if (top.close() === false) {
      stack.push(top);
      record(top);
    } else {
      noteLeft(top);
    }
    changed();
    return true;
  }

  function handlePopstate(): boolean {
    // Read before handlePop, which clears the flag and pops the entry.
    const from = selfSpent ? spentFrom : (stack[stack.length - 1]?.href ?? null);
    const ours = selfSpent || stack.length > 0;
    const passing = skipping;
    skipping = null;
    const travelled = traversal();
    spentFrom = null;
    const consumed = handlePop();
    let inPlace = ours && from !== null && href() === from;
    // Landed on a record whose surface has gone (QA 2026-09-24 Q16). A press
    // a surface just consumed was a step back; a pass already under way keeps
    // its direction; otherwise the browser says which way, or it is back.
    // 10 Dec 2026: unless an address was written over it since it was
    // pushed; then it is a place, and the router opens it again (the header).
    const pushedHere = unownedHere() ? leftAt() : null;
    const place = pushedHere !== null && href() !== null && pushedHere !== href();
    if (unownedHere() && !place) {
      const dir = consumed ? 'back' : (passing || travelled?.dir || 'back');
      // Arriving from the entry below it, at the same address: nothing moved.
      if (!ours && travelled?.from && travelled.from === href()) inPlace = true;
      passThrough(dir);
    }
    return inPlace;
  }

  return {
    push,
    handlePop,
    handlePopstate,
    afterSpent,
    get size() {
      return stack.length;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

// ── The shell's one instance ────────────────────────────────────────────
//
// Registered here rather than per surface: the order listeners run in decides
// who sees a press first, and one subscription keeps that answerable.

let shared: BackStack | null = null;

/** The shell's back stack, created on first use. */
export function backStack(): BackStack | null {
  return shared;
}

/**
 * Claim the next back press for a surface that is open now.
 *
 * A no-op returning a no-op where there is no window (the SSG prerender pass
 * evaluates this module's graph in Node), so callers need no guard.
 */
export function pushDismissible(close: () => DismissResult): Release {
  if (!shared) return () => {};
  return shared.push(close);
}

/**
 * Run `fn` once the back stack has finished spending a record it queued —
 * used when one surface closes and another opens in the same task. Runs at
 * once where there is no shared stack (prerender, side panel) and where
 * nothing is being spent.
 */
export function afterBackSettles(fn: () => void): void {
  if (!shared) {
    fn();
    return;
  }
  shared.afterSpent(fn);
}

const noSubscription = () => () => {};

/**
 * Whether a dismissible surface (a dialog, a sheet) is open right now. False
 * in the prerender pass and in the side panel, which have no back stack.
 */
export function useDismissibleOpen(): boolean {
  return useSyncExternalStore(
    shared ? shared.subscribe : noSubscription,
    () => (shared?.size ?? 0) > 0,
    () => false,
  );
}

// NOT IN THE SIDE PANEL'S DOCUMENT (`?panel=1`, framed beside a running app).
// A frame's history entries are the top window's, so a record pushed there is
// a Back press the top window inherits, and the release's history.back() would
// move the TOP document. The panel is a desktop surface with no device back
// button to claim; its dialogs close by their own controls, and
// `pushDismissible` is a no-op there. Nor where `window` is not a browser's
// (a test's stand-in with no events): there is no history to claim.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !isEmbeddedPanel()) {
  shared = createBackStack(window);
  (window as unknown as { UsernodeBackStack?: BackStack }).UsernodeBackStack = shared;
  // Capture phase, so this runs before the shell router's own (bubble-phase)
  // popstate listener on the same target, whichever registered first; a
  // traversal that only closed a surface stops here (#2811).
  window.addEventListener('popstate', (event) => {
    if (shared?.handlePopstate()) event.stopImmediatePropagation();
  }, true);
}
