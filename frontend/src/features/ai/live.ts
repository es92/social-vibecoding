/**
 * The Homeroom bot page's lists, kept current while the page is up (30 Oct
 * 2026: a thread that moved kept its old row, or no row, until a reload).
 * ./index.tsx reads them each time the page is shown; this says when to read
 * them again while it stays shown.
 *
 * WHAT MOVES A ROW. The lists are the threads you are in (GET /api/ai/work,
 * and the Needs you feed for them), so they are read again when:
 *   - a change or a request in a project they show moved (`work_state`,
 *     when its stage did): a change built,
 *     put up for a vote, voted on, merged or closed (`session_update`,
 *     `vote_update`), a request filed, claimed, answered or closed
 *     (`issue_update`), a merge gone live (`app_version_changed`). These go
 *     to everyone who may view the project, so one about a project the lists
 *     do not show is left alone, and a change's own banners (`behind_main`,
 *     `freshness`, `sync_status`, `staging_ready`) move no row;
 *   - something was asked of you, or what was asked was answered, in any
 *     project (`notification_new`, `notifications_changed`: yours alone);
 *   - a change's checks finished in a project they show (`session_event`
 *     `checks_ready` with a verdict: the server names its project, 1 Dec
 *     2026); a run still going moves no row;
 *   - Homeroom bot started or finished work for you (WORK_CHANGED_EVENT,
 *     which app.js also sends when its socket reconnects);
 *   - you voted, or took a vote back, anywhere on this page (the board's
 *     voteSavedStore, published as the server saves
 *     it): the row is taken out of Needs you at once (`voted`, YOUR VOTE
 *     below), and the read follows;
 *   - the chat with the bot had a message: a private thread is listed
 *     once it has a reply, shows what is new in it, and leaves once it is
 *     filed or posted;
 *   - the reads may have missed something (lib/live-reads.ts): the socket
 *     reconnected, the browser tab came back after a while, or the service
 *     worker corrected a read it first answered from its saved copy.
 *
 * ONE READ A BURST. A vote is a `vote_update`, a `session_update` and a
 * notification within a second. They are gathered for GATHER_MS and read
 * once, and reads are at least GAP_MS apart, so a busy project costs the
 * page a read every few seconds rather than one per event. Nothing is read
 * while the browser tab is hidden: what was asked for then is read when it
 * is seen again.
 *
 * public/js/app.js hands every events-socket message to `handleEvent`
 * (window.UsernodeReact.aiScreen), as it hands conversation events to
 * Messages; which of them matter is decided here.
 *
 * IN PLACE FIRST (11 Nov 2026). A `work_state` push carries the whole
 * standing of the item that moved (lib/work-state.ts). The page applies it
 * at once to the row it holds (`apply`, ./model.ts applyWorkState), so the
 * row's words and a Vote that closed change with the push, not a read later;
 * the read still follows, since which list a row is in is the server's.
 *
 * YOUR VOTE (1 Dec 2026). A vote you cast is in your rows at once, not after
 * the push and the read: a Needs you row asking for it leaves the moment the
 * server says it is saved (`withoutVoted`), the same moment the board's own
 * card and the Communities feed drop it. The read after it settles the rest.
 *
 * The same pace serves the project's Workshop List (../dev-board/list/
 * board-list.tsx), which shows these lists narrowed to one project. The
 * channel is the events socket the shell already holds: no second
 * connection, and nothing is polled.
 */

import { useEffect, useRef } from 'react';

import { newlySavedVotes, voteSavedStore } from '../dev-board/card/cards-store';
import { watch } from '../../lib/live-reads';
import { isWorkStatePush, type WorkStatePush } from '../../lib/work-state';
import { WORK_CHANGED_EVENT } from '../messages/bot-shared';

/** How long the events of one burst are gathered before the read. */
export const GATHER_MS = 400;

/** The least time between two reads of the lists. */
export const GAP_MS = 3_000;

/** An events-socket message, as much of it as `movesLists` reads. */
export interface SocketEvent {
  type?: string;
  appSlug?: string | null;
  action?: string | null;
  conversationId?: number | string | null;
  conversation_id?: number | string | null;
  [key: string]: unknown;
}

/** What the page shows: the projects in its lists, and the chat with the bot. */
export interface Showing {
  projects: ReadonlySet<string>;
  botId: number | null;
}

// `work_state`: a request's or a change's stage moved (services/work-state.js).
const PROJECT_EVENTS: ReadonlySet<string> = new Set(['session_update', 'vote_update', 'issue_update', 'app_version_changed', 'work_state']);
const CHECKS_EVENT = 'checks_ready';
const BANNER_ACTIONS: ReadonlySet<string> = new Set(['behind_main', 'freshness', 'sync_status', 'staging_ready']);
const YOUR_EVENTS: ReadonlySet<string> = new Set(['notification_new', 'notifications_changed']);
const CHAT_EVENTS: ReadonlySet<string> = new Set(['conversation_message_created', 'conversation_message_updated']);

/** Pure: whether an events-socket message can move a row of the lists. */
export function movesLists(event: SocketEvent | null | undefined, showing: Showing): boolean {
  if (!event) return false;
  const type = String(event.type || '');
  if (PROJECT_EVENTS.has(type)) {
    if (type === 'session_update' && BANNER_ACTIONS.has(String(event.action || ''))) return false;
    // One that names no project could be about any of them.
    return !event.appSlug || showing.projects.has(String(event.appSlug));
  }
  // A checks verdict moves a change's row ("Testing" to "Up for a vote");
  // a run starting or ticking does not.
  if (type === 'session_event') {
    if (event.event !== CHECKS_EVENT || !event.checkState || event.checkState === 'pending') return false;
    return !event.appSlug || showing.projects.has(String(event.appSlug));
  }
  if (YOUR_EVENTS.has(type)) return true;
  if (CHAT_EVENTS.has(type)) {
    const id = Number(event.conversationId ?? event.conversation_id);
    return !!showing.botId && id === showing.botId;
  }
  return false;
}

/** What a saved vote answered: changes by session id, group decisions by id. */
export interface Voted {
  sessions: ReadonlySet<number>;
  decisions: ReadonlySet<number>;
}

/** The kinds of a Needs you row that asks for a vote on a change (its id is the change's). */
const CHANGE_VOTE_KINDS: ReadonlySet<string> = new Set(['proposal', 'ballot']);

/**
 * Pure: Needs you without the rows a vote you just saved answered. The same
 * array when nothing goes, so a store that compares by reference keeps still.
 */
export function withoutVoted<T extends { kind: string; id: number }>(needs: T[] | null, voted: Voted): T[] | null {
  if (!needs || (!voted.sessions.size && !voted.decisions.size)) return needs;
  const left = needs.filter((item) => {
    const id = Number(item.id);
    if (CHANGE_VOTE_KINDS.has(item.kind)) return !voted.sessions.has(id);
    if (item.kind === 'governance') return !voted.decisions.has(id);
    return true;
  });
  return left.length === needs.length ? needs : left;
}

/**
 * Every vote this page saves from now on, to `listener`, with what it
 * answered. Returns the function that stops it. A take-back calls it with
 * nothing answered, so the caller still reads again.
 */
export function onVoteSaved(listener: (voted: Voted) => void): () => void {
  let seen = newlySavedVotes(voteSavedStore.get(), 0).seq;
  return voteSavedStore.subscribe(() => {
    const now = newlySavedVotes(voteSavedStore.get(), seen);
    seen = now.seq;
    const ids = (on: 'change' | 'decision') => new Set(now.votes.filter((v) => v.on === on).map((v) => v.id));
    listener({ sessions: ids('change'), decisions: ids('decision') });
  });
}

/** Pure: whether a read lib/live-reads.ts corrects is one of the lists'. */
export function isListRead(url: URL): boolean {
  const inParam = url.searchParams.get('in');
  return url.pathname === '/api/ai/work'
    || (url.pathname === '/api/workshop/needs-feed' && (inParam == null || inParam === 'threads'));
}

type Listener = (event: SocketEvent) => void;
const listeners = new Set<Listener>();

/**
 * Every events-socket message, to `listener` while it listens. Returns the
 * function that stops it. The Homeroom bot page uses it through
 * `useLiveLists`; another screen that needs one kind of frame (the invite
 * pane's join notice) adds a listener of its own.
 */
export function onSocketEvent(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** app.js's every events-socket message, to the page while it listens. */
export function handleEvent(event: SocketEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // The socket's other handlers run whatever the page does.
    }
  }
}

if (typeof window !== 'undefined') {
  const host = window as unknown as { UsernodeReact?: Record<string, unknown> };
  const bridge = (host.UsernodeReact ||= {});
  bridge.aiScreen = { handleEvent };
}

function tabHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * The reads' pace (ONE READ A BURST above): `ask` for a read, `seen` when
 * the browser tab is back, `stop` when the page goes. Starts as though it
 * had just read, since showing the page did.
 */
export function pacedReads(reread: () => void, hidden: () => boolean = tabHidden): {
  ask(): void;
  seen(): void;
  stop(): void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let owed = false;
  let lastAt = Date.now();
  const run = () => {
    timer = null;
    if (hidden()) { owed = true; return; }
    owed = false;
    lastAt = Date.now();
    reread();
  };
  const ask = () => {
    if (timer) return;
    timer = setTimeout(run, Math.max(GATHER_MS, lastAt + GAP_MS - Date.now()));
  };
  return {
    ask,
    seen() { if (owed && !hidden()) ask(); },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      owed = false;
    },
  };
}

/** What the listening reads each time: the hook's latest arguments. */
export interface LiveHandlers {
  reread: () => void;
  showing: Showing;
  apply?: ((push: WorkStatePush) => void) | null;
  voted?: ((answered: Voted) => void) | null;
}

/**
 * Listen as `useLiveLists` does while its page is shown, until the function
 * it returns is called: the socket's events, Homeroom bot's work, a vote you
 * saved, the browser tab coming back and live reads, each asking for a read
 * at the pace above. `latest` is read at each event, so the page's newest
 * handlers answer it.
 */
export function listenLive(latest: { readonly current: LiveHandlers }): () => void {
  const reads = pacedReads(() => latest.current.reread());
  const onEvent: Listener = (event) => {
    if (isWorkStatePush(event)) latest.current.apply?.(event);
    if (movesLists(event, latest.current.showing)) reads.ask();
  };
  listeners.add(onEvent);
  const offVotes = onVoteSaved((answered) => {
    latest.current.voted?.(answered);
    reads.ask();
  });
  window.addEventListener(WORK_CHANGED_EVENT, reads.ask);
  document.addEventListener('visibilitychange', reads.seen);
  const unwatch = watch(reads.ask, { reads: isListRead });
  return () => {
    reads.stop();
    listeners.delete(onEvent);
    offVotes();
    window.removeEventListener(WORK_CHANGED_EVENT, reads.ask);
    document.removeEventListener('visibilitychange', reads.seen);
    unwatch();
  };
}

/**
 * While `visible`, run `reread` again whenever something the lists show
 * may have moved (see the header), at the pace above. A `work_state` push
 * is handed to `apply` first (IN PLACE FIRST above), and a vote you saved
 * to `voted` (YOUR VOTE above).
 */
export function useLiveLists(
  reread: () => void,
  visible: boolean,
  showing: Showing,
  apply: ((push: WorkStatePush) => void) | null = null,
  voted: ((answered: Voted) => void) | null = null,
): void {
  const latest = useRef<LiveHandlers>({ reread, showing, apply, voted });
  latest.current = { reread, showing, apply, voted };
  useEffect(() => {
    if (!visible || typeof window === 'undefined') return undefined;
    return listenLive(latest);
  }, [visible]);
}
