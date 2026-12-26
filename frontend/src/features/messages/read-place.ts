/**
 * WHERE A CONVERSATION WAS BEING READ (14 Dec 2026).
 *
 * A conversation left by a link out of it, or by any other way away, opened
 * at its end when Back or Forward came back to it. On the Messages page the
 * screen was routed afresh; in the column beside All workshop threads the
 * framed conversation was dropped with the column and a new frame built on
 * Back. Either way the reader lost their place.
 *
 * WHAT IS KEPT. The message at the top of the view, and how far its top sits
 * from the view's (`offset`, negative when it is partly scrolled past), so
 * the same line is at the top again however much loaded above it since; and
 * whether the reader was at the end (`atEnd`), who is put at the end again.
 * A pixel scroll would not do: a return reads the conversation afresh, and
 * rows above the place (pictures, link cards, a page more or less) move it.
 *
 * WHERE IT IS KEPT: in the top window's history entry, not sessionStorage.
 * The entry is exactly the "where" that Back and Forward return to: each
 * entry keeps its own place, a fresh open (a row, the bell, a link, a push)
 * pushes an entry that has none and so opens at the end, and the browser
 * drops it with the tab. A store keyed by conversation would also need to
 * know whether an open is a return, which is what the entry already says.
 * The top window's, because a conversation in the column is framed and the
 * frame is gone by the time Back comes; same-origin, its history is ours to
 * write. It is written in place (replaceState), a moment after the reader
 * stops scrolling, and only while the top window's address is that
 * conversation's (its `#messages/<id>` address, or All workshop threads'
 * `?side=messages/<id>`), so a write that lands after a link was followed
 * never reaches the entry the link pushed.
 *
 * A thread's replies keep theirs the same way under their own key
 * (./thread-return.ts), with the same place inside.
 */

/** A place in a scroller of message rows. */
export interface ReadPlace {
  messageId: number;
  offset: number;
  atEnd: boolean;
}

/** The key a conversation's place is kept under in the entry's state. */
export const CONVERSATION_READ_KEY = '__unConversationRead';

/** The rows a place is measured by: messages, by their own ids. */
const ROW_PREFIX = 'messages-message-';

interface Box { getBoundingClientRect(): { top: number; bottom: number } }
interface Scroller extends Box {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  querySelectorAll(selector: string): ArrayLike<Box & { id: string; isConnected?: boolean }>;
  querySelector(selector: string): (Box & { id: string }) | null;
}

function rowId(el: { id: string }): number | null {
  if (!el.id.startsWith(ROW_PREFIX)) return null;
  const n = Number(el.id.slice(ROW_PREFIX.length));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * The place at the top of `scroller`: its first message row whose bottom is
 * below the view's top. `atEnd` is the caller's (it knows whether the
 * present is drawn).
 */
export function placeIn(scroller: Scroller, atEnd: boolean): ReadPlace | null {
  const top = scroller.getBoundingClientRect().top;
  const rows = scroller.querySelectorAll(`[id^="${ROW_PREFIX}"]`);
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const id = rowId(row);
    if (!id) continue;
    const box = row.getBoundingClientRect();
    if (box.bottom <= top + 1) continue;
    return { messageId: id, offset: Math.round(box.top - top), atEnd };
  }
  return null;
}

/** Put `place`'s message `offset` below the view's top. False when the message is not drawn. */
export function goToPlace(scroller: Scroller, place: ReadPlace): boolean {
  const row = scroller.querySelector(`[id="${ROW_PREFIX}${place.messageId}"]`);
  if (!row) return false;
  const delta = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.offset;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  scroller.scrollTop = Math.max(0, Math.min(max, scroller.scrollTop + delta));
  return true;
}

/** What `keepPlace` reads of the row a list of older rows is drawn under. */
interface Marker { compareDocumentPosition(other: unknown): number }

/** Node.DOCUMENT_POSITION_FOLLOWING, where there is no Node (a test's stand-in). */
const FOLLOWING = 4;

/**
 * Take where the rows in view are, just before an older page is drawn above
 * them; the function returned puts them back there once it is.
 *
 * By their place on screen and not by how much taller the content became:
 * Chrome keeps the reader's place by itself when rows arrive above it (scroll
 * anchoring) and Safari does not, so adding the new height moved the reader
 * twice in Chrome, past messages they had not read. Measured, what is left to
 * move is nothing in Chrome and the whole page in Safari.
 *
 * By a row's BOTTOM: the first row loses its sender's line when the page above
 * ends with the same sender, and the words under that line stay where they
 * are. The rows from the first in view down are all kept, because a card can
 * be folded into a run that starts on the older page; the first still drawn
 * is measured. `after` leaves out the rows above it: a reply thread's older
 * replies are drawn under the message it hangs off, which does not move.
 */
export function keepPlace(scroller: Scroller, after: Marker | null = null): () => void {
  const bottomOf = (row: Box) => row.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top;
  const kept = Array.from(scroller.querySelectorAll(`[id^="${ROW_PREFIX}"]`))
    .filter((row) => !after || !!(after.compareDocumentPosition(row) & FOLLOWING))
    .map((row) => ({ row, bottom: bottomOf(row) }))
    .filter(({ bottom }) => bottom > 0);
  return () => {
    const still = kept.find(({ row }) => row.isConnected !== false);
    if (!still) return;
    const drift = bottomOf(still.row) - still.bottom;
    if (Math.abs(drift) >= 1) scroller.scrollTop += drift;
  };
}

/** Pure: a place kept in a state under `key`, for `id` (its `field`), or null. */
export function keptPlaceOf(state: unknown, key: string, field: string, id: number): ReadPlace | null {
  if (!state || typeof state !== 'object') return null;
  const kept = (state as Record<string, unknown>)[key] as Record<string, unknown> | undefined;
  if (!kept || typeof kept !== 'object' || kept[field] !== id) return null;
  const messageId = Number(kept.anchor);
  const offset = Number(kept.offset);
  if (!Number.isSafeInteger(messageId) || messageId <= 0 || !Number.isFinite(offset)) return null;
  return { messageId, offset: Math.round(offset), atEnd: kept.pinned === true };
}

/**
 * The top window, when this document may read and write it; else this one.
 * Null where there is no window with a location and a history to keep a
 * place in (a test's stand-in, a worker).
 */
export function topWindow(): Window | null {
  if (typeof window === 'undefined' || !window) return null;
  try {
    const top = window.top;
    if (top && top !== window && top.location && typeof top.location.href === 'string' && top.history) return top;
  } catch {
    /* another origin's frame: this document's own */
  }
  try {
    return window.location && window.history ? window : null;
  } catch {
    return null;
  }
}

/**
 * The route the top window shows a conversation at: its own hash on the
 * Messages page (`messages/<id>…`), or the column's page on All workshop
 * threads (`?side=messages/<id>…`).
 */
export function shownRoutes(win: { location?: { hash?: string; search?: string } | null }): string[] {
  const out: string[] = [];
  if (!win.location) return out;
  const hash = String(win.location.hash || '').replace(/^#/, '').split('?')[0];
  if (hash) out.push(hash);
  const raw = String(win.location.search || '').replace(/^\?/, '');
  for (const part of raw ? raw.split('&') : []) {
    const at = part.indexOf('=');
    if (at === -1 || part.slice(0, at) !== 'side') continue;
    try { out.push(decodeURIComponent(part.slice(at + 1).replace(/\+/g, ' '))); } catch { /* not a route */ }
  }
  return out;
}

/** Pure: whether `route` shows conversation `id` (its stream, a message in it or a thread beside it). */
export function routeShowsConversation(route: string, id: number): boolean {
  const m = /^messages\/(\d{1,15})(?:\/|$)/.exec(route);
  return !!m && Number(m[1]) === id;
}

function writeTopState(win: Window, next: Record<string, unknown>): void {
  try {
    win.history.replaceState(next, '');
  } catch {
    /* a history a sandbox will not let us write keeps the conversation as it is */
  }
}

function stateOf(win: Window): Record<string, unknown> {
  const state = win.history ? win.history.state : null;
  return state && typeof state === 'object' ? state as Record<string, unknown> : {};
}

/** Keep where conversation `id` is read in the top window's entry, while its address shows it. */
export function keepConversationRead(id: number, place: ReadPlace | null): void {
  const win = topWindow();
  if (!win || !place || !shownRoutes(win).some((route) => routeShowsConversation(route, id))) return;
  const state = stateOf(win);
  const had = keptPlaceOf(state, CONVERSATION_READ_KEY, 'conversation', id);
  if (had && had.messageId === place.messageId && had.offset === place.offset && had.atEnd === place.atEnd) return;
  writeTopState(win, {
    ...state,
    [CONVERSATION_READ_KEY]: { conversation: id, anchor: place.messageId, offset: place.offset, pinned: place.atEnd },
  });
}

/**
 * Where conversation `id` was being read, kept on the top window's entry
 * that shows it: a return (Back or Forward) lands on an entry that has one,
 * a fresh open on one that has none. Null too for a reader who was at the
 * end: they open at the end, as a fresh open does.
 */
export function conversationReturn(id: number): ReadPlace | null {
  const win = topWindow();
  if (!win || !shownRoutes(win).some((route) => routeShowsConversation(route, id))) return null;
  const place = keptPlaceOf(stateOf(win), CONVERSATION_READ_KEY, 'conversation', id);
  return place && !place.atEnd ? place : null;
}

/**
 * A fresh open in the column on the entry already shown (the column's page
 * is written in place, `?side=`): what that entry kept is not this open's.
 */
export function forgetConversationRead(): void {
  const win = topWindow();
  if (!win) return;
  const state = stateOf(win);
  if (!(CONVERSATION_READ_KEY in state)) return;
  const rest = { ...state };
  delete rest[CONVERSATION_READ_KEY];
  writeTopState(win, rest);
}
