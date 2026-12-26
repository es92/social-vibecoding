import { useSyncExternalStore } from 'react';

import { t } from '../../lib/i18n/runtime';
import { ACTION_OUTBOX_EVENT, actionOutbox, type ActionOutcome } from '../../lib/action-outbox';
import { communityFace, communityNameOf, onAppFace, patchFace } from '../../lib/app-face';
import { KEPT_DRAW_MS, keptLoaded } from '../../lib/kept-copies';
import { isOffline, probe } from '../../lib/offline';
import { startThreadAbout } from '../../lib/thread-about';
import { botNewAddress, botOldAddress, botTabFromMessages, goBotAddress, knownBotConversation, noteBotConversation, openBotTab } from '../ai/door';
import { openBotMessage, openFirstVersion } from '../ai/where';
import { navStore } from '../nav/nav-store.js';
import { messagesDrawerApplies } from '../nav-drawer/messages-drawer';
import * as api from './api';
import { closeNewMessage } from './new-message-store';
import { botDraftsChanged, resyncBotDrafts } from './bot-drafts';
import { WORK_CHANGED_EVENT, inMainStream, openAppTarget, threadsAllowed } from './bot-shared';
import { channelDirectory, normalizeHandle, type ChannelRef } from './channels';
import { platformHubServed, platformSlug, subscribePlatformSlug } from './channel-hub';
import { type AppDiscussion } from './inbox';
import { MAX_UNSENT, messagesOutbox, type PendingSend, type UnsentState } from './outbox';
import { carryToNewChat } from './new-chat-carry';
import { showingFor } from './showing';
import { openRequestPage, requestPage, requestPageOf, type RequestPage } from './request-page';
import { markFor } from './unread-anchor';
import { conversationReturn } from './read-place';
import type {
  ConversationDetail,
  DiscussionContext,
  ConversationEvent,
  ConversationMessage,
  ConversationSummary,
  HomeroomBotAction,
  MessageAttachment,
  MessageReaction,
  MessagesSnapshot,
  ReplyThreadState,
  SharedObjectReference,
  StagedObject,
} from './types';
import { DESKTOP_QUERY } from '../../lib/layout';

const MAX_ID = 2_147_483_647;

/**
 * A name on the typing line. The line shows each name once, as it always has:
 * two people shown by the same word are one entry, and that word leaves when
 * either of them stops (see `typingHolders`). `unnamed` says the word is only
 * the stand-in for a member with no username; it is worked out from who is
 * typing under the word now, so it leaves with that person.
 */
export interface Typist {
  name: string;
  unnamed: boolean;
  /**
   * 1 Nov 2026: the Homeroom bot, whose typing is drawn as its working card
   * at the transcript's foot (./bot-working.tsx), not as a name on the line.
   */
  bot?: boolean;
  /** What the bot says it is doing now (its typing event's `doing`); null while it thinks. */
  doing?: BotDoing | null;
  /**
   * Task 2148: the viewer's message the bot is answering, when that answer
   * can be stopped (its typing event's `answering`, services/homeroom-bot-
   * dm.js pushTyping). The composer's Stop sends it back (./bot-stop.ts).
   */
  answering?: number;
}

/**
 * 1 Nov 2026: what the Homeroom bot is doing as it answers, as its typing
 * event carries it (services/homeroom-bot-dm.js typingDoing): a kind and
 * what it names. The words are this screen's (./bot-working.tsx).
 */
export interface BotDoing {
  kind: string;
  number?: number;
  project?: string;
  /** #6354: the page Homeroom is opening to copy (kind 'capturing'). */
  page?: string;
  /** #6864: the design version a drawing is saved as (kind 'drawing'): "Drawing version 4". */
  version?: number;
}

/**
 * The `doing` of a typing event, or null: only a kind word, a request
 * number and a short name. #6581, step 4 (11 Nov 2026): never words. The
 * answer appears once, whole, as the bot's message; a word shown is never
 * replaced or wiped, so none is shown before it is final.
 */
export function botDoingOf(raw: unknown): BotDoing | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const kind = typeof value.kind === 'string' && /^[a-z_]{1,32}$/.test(value.kind) ? value.kind : null;
  if (!kind) return null;
  const number = Number(value.number);
  const project = typeof value.project === 'string' ? value.project.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const version = Number(value.version);
  return {
    kind,
    ...(Number.isSafeInteger(number) && number > 0 ? { number } : {}),
    ...(project ? { project } : {}),
    ...(Number.isSafeInteger(version) && version > 0 ? { version } : {}),
  };
}

/**
 * 4 Nov 2026 (#6302): the Homeroom bot's entry on the typing line, from what
 * its newest event says. The server names a new doing as each tool step
 * starts and sends none while it thinks, so a step with no name of its own
 * keeps the last one named, rather than dropping back to "Thinking". No
 * words are held: the bot's message takes the card's place when the typing
 * stops.
 */
export function botTypist(prior: Typist | undefined, shown: string, doing: BotDoing | null, answering: number | null = null): Typist {
  // The furthest step named this turn, kept through a wordless one.
  const held = doing ?? prior?.doing ?? null;
  // Task 2148: the message it answers, as its newest event names it; an
  // event that names none keeps the one before (every event of an answer
  // that can be stopped names it).
  const answered = answering ?? prior?.answering ?? null;
  return { name: shown, unnamed: false, bot: true, doing: held, ...(answered ? { answering: answered } : {}) };
}

interface InternalState extends MessagesSnapshot {
  // By composer scope (scopeKey): a conversation's main stream under its id,
  // a thread under `<id>:t<root>` (31 Oct 2026: typing in a thread is drawn
  // in that thread's pane).
  typing: Record<ComposerScope, Typist[]>;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let state: InternalState = {
  route: { open: false, conversationId: null, appSlug: null, threadRootId: null, focusMessageId: null },
  conversations: [],
  active: null,
  messages: [],
  loadingList: false,
  loadingThread: false,
  loadingOlder: false,
  listLoaded: false,
  error: null,
  threadError: null,
  threadErrorStatus: null,
  threadGone: null,
  nextBefore: null,
  online: true,
  demo: false,
  revision: 0,
  typing: {},
  discussions: [],
  discussionsLoaded: false,
  discussionContext: null,
  discussionError: null,
  thread: null,
  nextAfter: null,
  listCollapsed: false,
  showMoreChannels: false,
  unreadMark: null,
  returnPlace: null,
};

/*
 * DRAFTS AND STAGED REPLIES ARE PER COMPOSER, not per conversation (#2387):
 * a conversation's own composer and the composer of a thread open beside it
 * each keep their own half-typed words and their own quoted reply. A scope is
 * the conversation id alone, or `<id>:t<root>` for a thread — the first is the
 * key the drafts were always stored under, so existing drafts survive.
 */
export type ComposerScope = number | string;
export function scopeKey(conversationId: number, threadRootId?: number | null): ComposerScope {
  return threadRootId ? `${conversationId}:t${threadRootId}` : conversationId;
}
function scopeConversation(scope: ComposerScope): number {
  return typeof scope === 'number' ? scope : Number(String(scope).split(':')[0]);
}
function scopeThread(scope: ComposerScope): number | null {
  if (typeof scope === 'number') return null;
  const match = /:t(\d+)$/.exec(scope);
  return match ? Number(match[1]) : null;
}

const drafts = new Map<ComposerScope, string>();
const replyTargets = new Map<ComposerScope, ConversationMessage>();
/*
 * THE SENDER'S OWN ROWS OUTLIVE A REFRESH (#2907). A send draws its message
 * at once, faded. The realtime echo of that same send re-reads the thread,
 * and the page it reads back must not take the row away (it is still in
 * flight) nor draw it twice (the server already has it). `unsent` holds each
 * local row by its client key: its payload, which a failed row's Retry sends
 * again under the same idempotency key so the server never stores it twice,
 * and the row itself as last drawn. `sentKeys` maps a confirmed server id back
 * to the client key the row was drawn under, so the row keeps its React key
 * and is updated in place rather than remounted. `after` is the newest server
 * id the transcript held when the row was drawn: the server's copy of that
 * send can only be newer (withLocalRows).
 *
 * AND THEY OUTLIVE THE SCREEN (offline test, 2 Nov 2026, finding 1). A
 * message sent on a network that connects but passes nothing looked sent and
 * then vanished: the transcript was the only place its row was kept, so
 * opening the conversation again, or any re-read that started from an empty
 * one, dropped it. Every page read now draws its conversation's unsent rows
 * from here, in the order they were written, until the server confirms each
 * or the sender discards it; and each one written on a row is kept on the
 * device too (./outbox.ts), so a reload brings it back.
 */
interface LocalSend {
  conversationId: number;
  payload: PendingSend;
  after: number;
  /** The row as last drawn, with its state's flags (rowIn). */
  row: ConversationMessage;
  state: UnsentState;
  /**
   * Drawn on a row the sender can see. An answer tapped on a moment of the
   * chat with Homeroom bot whose thread is not open has none (send
   * `anyThread`): it is sent once, never queued or kept, and a failure is
   * the caller's to say.
   */
  drawn: boolean;
  /** The account that wrote it; 0 when none was signed in, and then it is not kept. */
  viewer: number;
  savedAt: number;
}
const unsent = new Map<string, LocalSend>();
const sentKeys = new Map<number, string>();
const typingSentAt = new Map<ComposerScope, number>();
const typingExpiry = new Map<string, number>();
/**
 * #4220: a "stopped typing" that waits for its message. The bot sends its
 * message and then stops typing (services/homeroom-bot-dm.js whileTyping),
 * but realtime carries ids only, so the message shows once the re-read it
 * started publishes, and in the bot's DM that read is the slow one: the line
 * went away and the conversation sat still before the answer came. So while
 * a re-read for a new message is in flight in a conversation (`landing`, by
 * how many), a stop there holds its name (`heldTyping`, by the typingExpiry
 * key) until that read publishes, and never longer than TYPING_HOLD_MS.
 */
const landing = new Map<number, number>();
const heldTyping = new Map<string, { conversationId: number; scope: ComposerScope; shown: string }>();
/**
 * Who is typing under each shown word: `conversationId:word` to user id to
 * whether that person has no username. The word is the stand-in only while
 * everybody typing under it is nameless; one real account makes it a name.
 * Emptied when the word leaves the line, so nothing outlives the person.
 */
const typingHolders = new Map<string, Map<number, boolean>>();
const TYPING_HOLD_MS = 5000;
/**
 * #6674: the bot's card while the tab is away, and the answers that correct
 * it. `staleBotTyping` marks a scope whose bot entry outlived its expiry
 * because the page was hidden (a phone app does not run timers while it is
 * gone, and coming back must not flash an empty space);
 * `botWorkingGeneration` tells a live typing event from a status read that
 * started before it, so the newest news wins.
 */
const staleBotTyping = new Set<ComposerScope>();
const botWorkingGeneration = new Map<ComposerScope, number>();
let pendingShare: SharedObjectReference | null | undefined;
/** A `#messages/channel/<handle>` link followed before the lists landed. */
let pendingChannel: string | null = null;
let listRequest = 0;
let threadRequest = 0;
let replyThreadRequest = 0;
/**
 * The conversation the viewer just marked unread (#2387), which stays unread
 * while it is still the open one: opening a thread normally reads it to the
 * end, and doing that here would undo the act a second after it was done.
 * Leaving the conversation lifts it.
 */
let unreadHold: number | null = null;

function browserDemo(): boolean {
  return typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('demo') === '1';
}

function publish(next: Partial<InternalState>): void {
  state = { ...state, ...next, revision: state.revision + 1 };
  for (const listener of [...listeners]) listener();
  if (next.conversations || next.discussions || next.route || next.active) syncTabBadge();
}

/**
 * A project's face changed (../../lib/app-face.ts): its channel's row and the
 * open channel's header tile take the new name and icon, the community's name
 * where it has its own. Nothing is fetched.
 */
onAppFace((face) => {
  const patch = communityFace(face);
  const fields = ['name', 'iconUrl', 'iconEmoji'] as const;
  const discussions = state.discussions.map((row) => patchFace(row, patch, fields));
  const context = state.discussionContext ? patchFace(state.discussionContext, patch, fields) : null;
  const rowsMoved = discussions.some((row, i) => row !== state.discussions[i]);
  if (!rowsMoved && context === state.discussionContext) return;
  publish({
    ...(rowsMoved ? { discussions } : {}),
    ...(context !== state.discussionContext ? { discussionContext: context } : {}),
  });
});

/**
 * The Messages tab's badge (#2794): how many conversations have something
 * unread, i.e. how many rows on this screen draw a count.
 *
 * Derived here, from every write to `conversations`, rather than from each
 * caller, because every path that changes an unread count already ends in
 * one: the boot load, a socket event's reload, markRead's local zeroing, a
 * leave or a block. The nav store drops a patch that changes nothing, so the
 * common case — a reload with the same unread rows — notifies no one.
 */
function syncTabBadge(): void {
  // A CHANNEL IS A COMMUNITY'S, NOT MESSAGES'. #general is Homeroom's
  // channel and every project's channel lives on its hub, so a channel with
  // something unread counts on the Communities tab and Messages counts the
  // people and group chats alone. Only your own communities' channels count
  // there — the `more` rows are apps you were merely active in.
  //
  // #6019: THE HOMEROOM BOT'S CHAT IS THE AI TAB'S, not Messages': its row
  // left this list, so its unread counts on AI, and the AI tab is the one
  // lit while it is the conversation on screen.
  const botId = state.conversations.find((item) => item.homeroomBot && item.kind !== 'channel')?.id
    || (state.active?.homeroomBot ? state.active.id : null);
  navStore.set({
    messages: state.conversations
      .filter((item) => item.kind !== 'channel' && !item.homeroomBot && item.unreadCount > 0).length,
    communities: state.conversations.filter((item) => item.kind === 'channel' && item.unreadCount > 0).length
      + state.discussions.filter((item) => item.section !== 'more' && (item.unreadCount || 0) > 0).length,
    ai: Math.max(0, Number(state.conversations.find((item) => item.homeroomBot && item.kind !== 'channel')?.unreadCount) || 0),
    bot: !!state.route.open && !!botId && state.route.conversationId === botId,
  });
}

/**
 * Unread messages in a project's channel, for its row on the Communities
 * screen: the app's own discussion, or #general for Homeroom's own row
 * (`selfHosted`), whose channel it is. Zero when nothing is known.
 */
export function channelUnread(slug: string, selfHosted = false): number {
  if (selfHosted) {
    const general = state.conversations.find((item) => item.kind === 'channel' && item.channelKey === 'general');
    return general ? general.unreadCount || 0 : 0;
  }
  const row = state.discussions.find((item) => item.slug === slug);
  return row ? row.unreadCount || 0 : 0;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): InternalState {
  return state;
}

export function useMessagesSnapshot(): InternalState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * The messages state as it stands, without subscribing: for a handler that
 * acts once (the Workshop's Back claim asks whether the column's thread is
 * its own before closing it).
 */
export function messagesSnapshot(): MessagesSnapshot {
  return state;
}

function sortConversations(items: ConversationSummary[]): ConversationSummary[] {
  return [...items].sort((a, b) => {
    const time = Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt);
    return time || b.id - a.id;
  });
}

function upsertConversation(conversation: ConversationSummary): void {
  leftConversations.delete(conversation.id);
  const items = state.conversations.filter((item) => item.id !== conversation.id);
  items.push(conversation);
  const active = state.active?.id === conversation.id
    ? { ...state.active, ...conversation }
    : state.active;
  publish({ conversations: sortConversations(items), active });
}

function currentUser(): { id: number; username: string; avatarUrl?: string | null } {
  const user = typeof window !== 'undefined' ? window.App?.user : null;
  return {
    id: Number(user?.id) || 0,
    username: typeof user?.username === 'string' ? user.username : t('messages:store.you'),
    avatarUrl: typeof user?.avatarUrl === 'string' ? user.avatarUrl : null,
  };
}

/**
 * QA 2026-09-24 Q2: the server's answer to a second message into a direct
 * request the other person has not accepted yet (409 `awaiting_acceptance`).
 */
function isAwaitingAcceptance(error: unknown): boolean {
  return error instanceof api.MessagesApiError && error.status === 409 && error.message === 'awaiting_acceptance';
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof api.MessagesApiError) {
    if (isAwaitingAcceptance(error)) return t('messages:store.error.awaitingAcceptance');
    if (error.status === 404) return t('messages:store.error.gone');
    if (error.status === 429) return t('messages:store.error.tooFast');
    return error.message || fallback;
  }
  // Anything but the server's answer is said in the screen's own words, never
  // as the exception: offline, the browser's was "FetchEvent.respondWith
  // received an error: TypeError: Load failed", drawn in red (offline test,
  // 2 Nov 2026).
  return fallback;
}

/**
 * Whether a read failed without an answer from the server: offline, a
 * connection that dropped, a read given up on, the service worker's own
 * failure. Every answer, a refusal or a server error, is a MessagesApiError.
 */
function unreachable(error: unknown): boolean {
  return !(error instanceof api.MessagesApiError);
}

// The one look again after a read with no answer (lookAgainSoon).
const NO_ANSWER_LOOK_MS = 3000;
let noAnswerTimer: ReturnType<typeof setTimeout> | null = null;
let noAnswerLooked = false;

/**
 * WHAT FAILED FOR WANT OF A CONNECTION IS READ AGAIN WHEN IT IS BACK
 * (10 Dec 2026). An iPhone on Wi-Fi that passed no traffic showed a private
 * thread in a project's Workshop as "Couldn't load this thread." with Try
 * again as the only way out: the thread was read again on the browser's
 * `online` event alone, and a network that is joined but carries nothing
 * never fires it (`navigator.onLine` stays true throughout). The shell's own
 * probe hears such a network (../../lib/offline.ts), and its word that the
 * connection is back (`usernode:offline-change`) reads again too: the inbox
 * and the conversation open when their reads got no answer, and the thread
 * open when its read failed at all, as the `online` event always did.
 */
function readUnansweredAgain(): void {
  noAnswerLooked = false;
  if (state.error && state.errorOffline) void loadConversations(true);
  const route = state.route;
  const conversationId = route.conversationId;
  if (!conversationId) return;
  if (onScreen(conversationId) && state.threadError && state.threadErrorOffline && !state.messages.length) {
    void loadThread(conversationId, true);
  }
  if (route.threadRootId && state.thread?.error
      && state.thread.conversationId === conversationId && state.thread.rootId === route.threadRootId) {
    void loadReplyThread(conversationId, route.threadRootId, true);
  }
}

/**
 * A READ WITH NO ANSWER ON A CONNECTION THAT IS NOT DOWN. The words say "when
 * you're back", and the shell's probe, which every such failure nudges
 * (../../lib/read-timeout.ts), decides within NO_ANSWER_LOOK_MS whether the
 * connection is down: then its end reads again (readUnansweredAgain). When it
 * still is not down, the network dropped one request (an iPhone's pooled
 * connection after the phone wakes answers "Load failed" once), nothing would
 * ever say it is back, and the words would stand over a working connection:
 * so what failed is read again, once, until a read is answered or the
 * connection comes back.
 */
function lookAgainSoon(): void {
  if (noAnswerTimer || noAnswerLooked) return;
  noAnswerTimer = setTimeout(() => {
    noAnswerTimer = null;
    if (offlineNow()) return;
    readUnansweredAgain();
    noAnswerLooked = true;
  }, NO_ANSWER_LOOK_MS);
}

/**
 * The channels the viewer can name — #general and their apps' (#2783).
 *
 * Memoised on the two arrays it is built from, so a caller that asks on
 * every render (a transcript row, the legacy app chat) gets the same object
 * until one of them actually changes.
 */
let directoryCache: { conversations: unknown; discussions: unknown; value: ChannelRef[] } | null = null;
export function channels(): ChannelRef[] {
  if (!directoryCache || directoryCache.conversations !== state.conversations
      || directoryCache.discussions !== state.discussions) {
    directoryCache = {
      conversations: state.conversations,
      discussions: state.discussions,
      value: channelDirectory(state.conversations, state.discussions),
    };
  }
  return directoryCache.value;
}

/** The handles alone, for the renderers that chip `#name`. */
export function useChannelHandles(): ReadonlySet<string> {
  useMessagesSnapshot();
  const list = channels();
  return handleSetFor(list);
}
/** The same handles, read once without subscribing (a Discussion post's `#name` links). */
export function channelHandles(): ReadonlySet<string> {
  return handleSetFor(channels());
}
const handleSets = new WeakMap<ChannelRef[], ReadonlySet<string>>();
function handleSetFor(list: ChannelRef[]): ReadonlySet<string> {
  let set = handleSets.get(list);
  if (!set) { set = new Set(list.map((item) => item.handle)); handleSets.set(list, set); }
  return set;
}

/**
 * Follow a `#handle` link: `#messages/channel/<handle>` becomes the address
 * of the channel it names, in place (the link's own entry is replaced, so
 * Back does not bounce through it).
 *
 * The lists may not have landed yet — a chip clicked in an app's chat on a
 * cold Messages store — so an unknown handle waits for both reads and then
 * resolves, or falls back to the bare inbox when nothing answers to it.
 */
export function openChannel(raw: string): void {
  if (typeof window === 'undefined') return;
  const handle = normalizeHandle(raw);
  if (!handle) { window.location.replace('#messages'); return; }
  pendingChannel = handle;
  void loadConversations();
  void loadAppDiscussions();
  resolvePendingChannel();
}

/**
 * The address a `#handle` names, when the lists already know it — the
 * router follows it at once rather than drawing the inbox on the way
 * (#3653) — or null, and openChannel waits for the lists.
 */
export function channelTarget(raw: string): string | null {
  const handle = normalizeHandle(raw);
  if (!handle) return null;
  return channels().find((item) => item.handle === handle)?.target || null;
}

/**
 * #3653: A CHANNEL IS ITS COMMUNITY'S DISCUSSION TAB, #general included.
 *
 * #general is a conversation of this store, of kind `channel`, and the
 * Homeroom community's room: Homeroom's Discussion tab draws it in place
 * (EmbeddedConversation, #3494). Its address here, `#messages/<id>` (and a
 * thread or a message in it), is what its notifications, message links and
 * `#general` references open — and they opened it on this screen, with a
 * chevron up to the hub, a page apart from the community it belongs to.
 *
 * The project whose tab it is: the platform's, once anything has said its
 * slug (channelHub's answer). Null for any other conversation, while nothing
 * knows the conversation is a channel or the platform's slug, and for a
 * viewer the platform's page is not served to, whose room stays here.
 */
export function channelHubSlug(conversationId: number): string | null {
  if (!validId(conversationId) || typeof window === 'undefined') return null;
  const row = state.active && state.active.id === conversationId
    ? state.active
    : state.conversations.find((item) => item.id === conversationId) || null;
  if (!row || row.kind !== 'channel' || !platformHubServed()) return null;
  return platformSlug();
}

/**
 * The conversation on this screen turned out to be a channel (its detail or
 * the list landed, or the platform's slug did): take the reader to its tab,
 * at the thread or the message the address named, replacing the address
 * (App.openDiscussionInHub). The router does the same at once when it
 * already knows; this is a cold link's half.
 */
function channelToHub(): boolean {
  if (typeof window === 'undefined' || !state.route.open || state.route.embedded) return false;
  const conversationId = state.route.conversationId;
  if (!conversationId) return false;
  const hub = channelHubSlug(conversationId);
  const door = (window as { App?: { openDiscussionInHub?: (slug: string, target: unknown) => void } }).App?.openDiscussionInHub;
  if (!hub || !door) return false;
  // Only from this conversation's own address: a route that has already
  // moved on is not this redirect's to take.
  if (!new RegExp(`^#messages/${conversationId}(?:/|$)`).test(window.location.hash)) return false;
  door(hub, {
    conversationId,
    threadRootId: state.route.threadRootId,
    focusMessageId: state.route.focusMessageId,
  });
  return true;
}

/**
 * The person's chat with Homeroom bot, when anything has said which it is:
 * the list, the conversation on screen, or the bot tab that opened it.
 */
function botConversationId(): number | null {
  return state.conversations.find((item) => item.homeroomBot && item.kind !== 'channel')?.id
    || (state.active?.homeroomBot && state.active.kind !== 'channel' ? state.active.id : null)
    || knownBotConversation();
}

/**
 * 1 Nov 2026: the conversation on this screen turned out to be the chat with
 * Homeroom bot (its detail or the list landed), which is its tab's alone
 * (../ai/door.ts): take the reader there, at the thread or the message the
 * address named, replacing the address. The router does the same at once
 * when it already knows; this is a cold link's half, as channelToHub is.
 */
function botToTab(): boolean {
  if (typeof window === 'undefined' || !state.route.open || state.route.embedded) return false;
  const conversationId = state.route.conversationId;
  if (!conversationId || conversationId !== botConversationId()) return false;
  // Only from this conversation's own address, read as the router reads it
  // (public/js/app.js: the query off, the id as a number), so every address
  // the router opened the chat from here goes on to the tab. The chat's own
  // stream is drawn on no screen: nothing here may be left showing it.
  const parts = window.location.hash.replace(/^#/, '').split('?')[0].split('/');
  if (parts[0] !== 'messages' || Number(parts[1]) !== conversationId) return false;
  // The chat itself was Main Chat: its old address, which the tab resolves
  // to the thread those messages are in now (../ai/where.ts).
  const href = botOldAddress({ threadRootId: state.route.threadRootId, focusMessageId: state.route.focusMessageId });
  try {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}${href}`);
  } catch {
    window.location.replace(href);
    return true;
  }
  (window as { App?: { restoreFromHash?: () => void } }).App?.restoreFromHash?.();
  return true;
}

function resolvePendingChannel(): void {
  if (!pendingChannel || typeof window === 'undefined') return;
  const found = channels().find((item) => item.handle === pendingChannel);
  if (found) {
    pendingChannel = null;
    window.location.replace(found.target);
    return;
  }
  if (state.listLoaded && state.discussionsLoaded) {
    pendingChannel = null;
    window.location.replace('#messages');
  }
}

/**
 * The app discussions beside the conversations.
 *
 * FAILS QUIETLY. The conversations are this screen's reason to exist and the
 * discussions are an addition to it; a list that refuses to draw because a
 * second request failed is worse than one that draws what it has. The Apps
 * filter then shows nothing, which is the honest report of what arrived.
 */
let discussionsRead: Promise<void> | null = null;

/**
 * `join` is for a read that says nothing new happened: the store filling at
 * sign-in, and the screen opening. On a page load that lands on Messages the
 * two ask in the same moment, and the second takes the first one's request
 * rather than making its own (#6591). A read after something changed (a
 * block, a reconnect, a refresh) never joins: it asks the server.
 */
export function loadAppDiscussions({ join = false }: { join?: boolean } = {}): Promise<void> {
  if (join && discussionsRead) return discussionsRead;
  const read = readAppDiscussions();
  discussionsRead = read;
  const settle = () => { if (discussionsRead === read) discussionsRead = null; };
  read.then(settle, settle);
  return read;
}

async function readAppDiscussions(): Promise<void> {
  try {
    const query = browserDemo() ? '?demo=1' : '';
    const response = await fetch(`/api/messages/app-discussions${query}`);
    if (!response.ok) return;
    const data = await response.json().catch(() => null);
    if (!data || !Array.isArray(data.discussions)) return;
    publish({ discussions: data.discussions as AppDiscussion[], discussionsLoaded: true });
  } catch {
    // Offline is a state, not a crash.
  } finally {
    // A failed read still settles a waiting `#handle`: it falls back to the
    // inbox rather than leaving the link going nowhere.
    if (pendingChannel && !state.discussionsLoaded) publish({ discussionsLoaded: true });
    resolvePendingChannel();
  }
}

export async function loadConversations(force = false): Promise<void> {
  // A forced reconciliation must supersede an older request. This matters
  // after block/removal: the pre-revocation response may still contain the
  // now-inaccessible direct conversation and must never win the race.
  if (state.loadingList && !force) return;
  if (state.listLoaded && !force) return;
  const request = ++listRequest;
  publish({ loadingList: true, error: null, demo: browserDemo() });
  // Nothing on screen and no answer yet: the list this device kept, while
  // the read goes on (kept-copies.ts KEPT_DRAW_MS). Its answer replaces it.
  const early = setTimeout(() => {
    if (request !== listRequest || !state.loadingList || state.conversations.length) return;
    if (drawKeptList()) slowRead();
  }, KEPT_DRAW_MS);
  try {
    // A forced read follows a change, so it asks the server (api.ts ReadOptions).
    const conversations = await api.listConversations({ fresh: force });
    if (request !== listRequest) return;
    for (const item of conversations) leftConversations.delete(item.id);
    publish({
      conversations: sortConversations(conversations),
      loadingList: false,
      listLoaded: true,
      online: true,
    });
    noAnswerLooked = false;
    noteBotConversation(conversations.find((item) => item.homeroomBot && item.kind !== 'channel')?.id);
    resolvePendingChannel();
    channelToHub();
    botToTab();
  } catch (error) {
    if (request !== listRequest) return;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    // A read with no answer (offline test, 2 Nov 2026) keeps the list on
    // screen, or draws the one this device kept (api.ts keptConversations),
    // and says nothing over it: the shell's own banner says it is offline.
    // With neither, it says so in words, with Try again. A server that is
    // down draws the kept one too, as an open does (loadThread); any other
    // answer is the server's word.
    const noAnswer = unreachable(error);
    const answered = error instanceof api.MessagesApiError && error.status < 500;
    // Offline, a read can fail before this device's copies have loaded
    // (kept-copies.ts keptLoaded): wait for them before saying there are none.
    if (!answered && !state.conversations.length) await keptLoaded();
    if (request !== listRequest) return;
    if (!answered && !state.conversations.length && drawKeptList(online)) return;
    publish({
      loadingList: false,
      listLoaded: true,
      online,
      error: !noAnswer ? errorMessage(error, t('messages:store.error.loadList'))
        : state.conversations.length ? null : t('messages:store.error.unreachableList'),
      errorOffline: noAnswer,
    });
    if (noAnswer) lookAgainSoon();
    resolvePendingChannel();
  } finally {
    clearTimeout(early);
  }
}

/**
 * Draw the conversation list this device kept (api.ts keptConversations).
 * True when there was one to draw. `online` is the browser's word, kept on
 * the state as an answered read sets it.
 */
function drawKeptList(online = state.online): boolean {
  const kept = api.keptConversations?.();
  if (!kept) return false;
  publish({ conversations: sortConversations(kept), loadingList: false, listLoaded: true, online, error: null });
  noteBotConversation(kept.find((item) => item.homeroomBot && item.kind !== 'channel')?.id);
  resolvePendingChannel();
  channelToHub();
  botToTab();
  return true;
}

/**
 * A read drew its kept copy before it was answered: ask the connectivity
 * probe now rather than when the read gives up, so a network that carries
 * nothing raises the shell's "showing saved content" banner within seconds.
 */
function slowRead(): void {
  if (!isOffline()) void probe();
}

/**
 * The message link whose window has been read (#2387). The link's message
 * anchors the FIRST read of the conversation only: every later refresh — the
 * realtime echo of a message or a reaction — keeps the window the reader is
 * on now (`reading` below), or the present once they have reached it.
 * Anchoring each refresh on the link snapped a reader who had paged on back
 * to it, and dropped their own new message outside the window.
 */
let focusLoaded: number | null = null;

/**
 * The newest message of the conversation itself on screen — the read cursor's
 * position. Since the #2387 follow-up the main stream also carries its
 * threads' replies as lines, and a reply is no position in it: the server
 * reads a thread when handed one, and leaves the cursor where it was.
 */
function newestMainId(messages: ConversationMessage[]): number | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const item = messages[i];
    if (item.id > 0 && inMainStream(item)) return item.id;
  }
  return null;
}

/** Server rows by id; local rows (negative ids) after them, in the order sent. */
function transcriptOrder(a: ConversationMessage, b: ConversationMessage): number {
  return a.id < 0 || b.id < 0 ? Number(a.id < 0) - Number(b.id < 0) : a.id - b.id;
}

/**
 * Conversations the viewer left in this tab (QA 2026-09-24 Q16). Their
 * addresses are still in the history, so Back after Leave group opens one:
 * it used to fetch, get the 404 that leaving is supposed to produce, and draw
 * it in red beside a Try again that could never work. A left conversation is
 * answered from here instead, and stops being one the moment it is listed
 * again (invited back).
 */
const leftConversations = new Set<number>();

/**
 * #4243: whether the browser says it is offline. Only a `false` counts: where
 * the property is missing nothing says the network is gone.
 */
function browserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function loadThread(conversationId: number, force = false): Promise<void> {
  if (!validId(conversationId)) return;
  if (leftConversations.has(conversationId)) {
    threadRequest += 1;
    publish({
      loadingThread: false, threadError: null, threadErrorStatus: null, threadGone: 'left',
      active: null, messages: [], nextBefore: null, nextAfter: null,
    });
    return;
  }
  if (state.route.threadsOnly && state.route.embedded && state.route.conversationId === conversationId) {
    await loadThreadsOnly(conversationId, force);
    return;
  }
  const linked = state.route.conversationId === conversationId ? state.route.focusMessageId : null;
  const focus = linked && linked !== focusLoaded ? linked : null;
  if (!force && !focus && state.active?.id === conversationId && state.messages.length) return;
  const request = ++threadRequest;
  const preserveVisibleThread = force && state.active?.id === conversationId;
  // A refresh of a linked page (#2387) re-reads the same window rather than
  // snapping to the present: the realtime echo of a reaction would otherwise
  // take the reader away from the message they followed a link to.
  const reading = preserveVisibleThread && state.nextAfter ? state.messages.find((item) => item.id > 0)?.id || null : null;
  // 14 Dec 2026: a return to where it was read reads the window around that
  // message, as a message link does, but lands on it unflashed (index.tsx).
  const returning = !focus && !preserveVisibleThread && state.returnPlace?.conversationId === conversationId
    ? state.returnPlace.messageId : null;
  // THE PANE OPENS AT ITS FINAL SHAPE. With nothing active until the detail
  // answered, the header and composer mounted only then: the transcript drew
  // full height on the first frames and shrank under them as they arrived.
  // The inbox row is already a full summary (ConversationDetail adds nothing
  // to it), so it stands in until the detail replaces it.
  const listed = preserveVisibleThread ? null : state.conversations.find((item) => item.id === conversationId) || null;
  publish({
    loadingThread: true,
    threadError: null,
    threadErrorStatus: null,
    threadGone: null,
    active: preserveVisibleThread ? state.active : listed,
    messages: preserveVisibleThread ? state.messages : [],
    nextBefore: preserveVisibleThread ? state.nextBefore : null,
    nextAfter: preserveVisibleThread ? state.nextAfter : null,
  });
  // A FORCED READ RE-READS WHAT IS ON SCREEN BECAUSE SOMETHING CHANGED — a
  // realtime event, a send, a reconnect — so it goes to the server, past the
  // service worker's offline copy (#3705, #3706; api.ts ReadOptions). That
  // copy was the page from before the change, and drawing it lost the very
  // message the event was about.
  // AN OPEN GOES TO THE SERVER TOO WHILE THE BROWSER IS ONLINE (#4243). Its
  // offline copy is the last visit's transcript: on a read slower than the
  // worker's second it was drawn, and the newest messages snapped in under
  // the reader when the worker's correction came. The skeleton stays a beat
  // longer instead. An open that gets no answer draws the copy this device
  // kept: two seconds in (`early`, below), or when it fails (the catch).
  const fresh = force || !browserOffline();
  const read = { fresh };
  // An open with nothing drawn and no answer yet draws the copy this device
  // kept, while the read goes on (kept-copies.ts KEPT_DRAW_MS); the answer
  // replaces it. Not a refresh of what is on screen, and not a message
  // link's open: the copy is the newest page, not the window the link asks for.
  const early = preserveVisibleThread || focus || returning ? null : setTimeout(() => {
    if (request !== threadRequest || !state.loadingThread || state.messages.length) return;
    if (drawKeptThread(conversationId)) slowRead();
  }, KEPT_DRAW_MS);
  try {
    // Invitation metadata is deliberately readable before acceptance, but
    // retained history is not. Resolve membership first and never request
    // message bytes for an invitee.
    const active = await api.getConversation(conversationId, read);
    if (request !== threadRequest || state.route.conversationId !== conversationId) return;
    // Old Preview links resolve to the viewer's persisted sample thread.
    // Use its canonical address for messages, writes, drafts and WS events.
    if (active.id !== conversationId) {
      const suffix = state.route.threadRootId ? `/thread/${state.route.threadRootId}`
        : state.route.focusMessageId ? `/m/${state.route.focusMessageId}` : '';
      openAddress(`#messages/${active.id}${suffix}`);
      return;
    }
    // #3653: a channel opened on this screen goes to its community's tab as
    // soon as this says it is one, before its messages are read here.
    if (active.kind === 'channel' && state.route.open && !state.route.embedded) {
      publish({ active });
      if (channelToHub()) return;
    }
    // 1 Nov 2026: and the chat with Homeroom bot to its tab, the same way.
    if (active.homeroomBot && active.kind !== 'channel') {
      noteBotConversation(active.id);
      if (state.route.open && !state.route.embedded) {
        publish({ active });
        if (botToTab()) return;
      }
    }
    const member = active.membershipStatus === 'member';
    const anchor = focus || reading || returning;
    const page: { messages: ConversationMessage[]; nextBefore: number | null; nextAfter: number | null; threadRootId?: number | null; focusMessageId?: number | null } = !member
      ? { messages: [], nextBefore: null, nextAfter: null }
      : anchor
        ? await api.listMessagesAround(conversationId, anchor, read).then((around) => ({
          messages: around.messages, nextBefore: around.nextBefore, nextAfter: around.nextAfter,
          threadRootId: around.focus.threadRootId, focusMessageId: around.focus.messageId,
        })).catch(() => api.listMessages(conversationId, null, read).then((latest) => ({ ...latest, nextAfter: null })))
        : { ...(await api.listMessages(conversationId, null, read)), nextAfter: null };
    if (request !== threadRequest || state.route.conversationId !== conversationId) return;
    if (focus && page.focusMessageId && page.focusMessageId !== focus) {
      // In its community's page the room has no address of its own (#3653):
      // the message it lands on moves in place.
      if (state.route.embedded) {
        publish({ route: { ...state.route, focusMessageId: page.focusMessageId } });
        void loadThread(conversationId);
        return;
      }
      openAddress(`#messages/${conversationId}/m/${page.focusMessageId}`);
      return;
    }
    const messages = withLocalRows(conversationId, [...page.messages].sort((a, b) => a.id - b.id), member && !page.nextAfter);
    if (focus) focusLoaded = focus;
    // WHERE READING HAD STOPPED, taken from this read of the conversation
    // and before anything below reads it (readMainWhenThere), so the
    // transcript can open there and draw its "New" line (./unread-anchor.ts).
    // Once per open: a refresh of the conversation on screen is not an open,
    // and the line stays where it was until the conversation closes (route,
    // close and embed let it go).
    const unreadMark = state.unreadMark?.conversationId === conversationId
      ? state.unreadMark
      : preserveVisibleThread ? null : markFor(conversationId, active);
    publish({ active, messages, nextBefore: page.nextBefore, nextAfter: page.nextAfter, loadingThread: false, online: true, unreadMark });
    noAnswerLooked = false;
    upsertConversation(active);
    // #6674: in the chat with Homeroom bot, ask what it is doing in the place
    // on screen, so a thread opened while it works draws the card at once.
    seedBotWorkingOnScreen();
    // A link to a reply inside a thread opens that thread beside it.
    if (focus && page.threadRootId && state.route.threadRootId !== page.threadRootId) {
      publish({ route: { ...state.route, threadRootId: page.threadRootId } });
    }
    if (state.route.threadRootId) void loadReplyThread(conversationId, state.route.threadRootId);
    const last = newestMainId(messages);
    // Read up to the newest message DRAWN — and only once the transcript
    // reaches the present, or a message link would mark everything after it
    // read. Never straight after "Mark unread" (#2387): the reader asked for
    // this conversation to stay unread, and it is still open. And only with
    // somebody there to read it (readWhenThere): a message that lands in a
    // conversation left open on an unattended screen waits for them.
    if (last && member && !page.nextAfter && unreadHold !== conversationId) readMainWhenThere(conversationId);
  } catch (error) {
    if (request !== threadRequest) return;
    // An open that failed on the network or the server, not with an answer
    // like a 404, draws the conversation as this device kept it (offline
    // test, 2 Nov 2026). It used to read again for the service worker's
    // offline copy (#4243), which these reads no longer have: they answer
    // `private, no-store` (api.ts ReadOptions).
    const answered = error instanceof api.MessagesApiError && error.status < 500;
    if (!answered && !preserveVisibleThread) await keptLoaded();
    if (request !== threadRequest) return;
    if (!answered && !preserveVisibleThread && drawKeptThread(conversationId)) return;
    const noAnswer = unreachable(error);
    publish({
      // A failed open says so on its own, with no composer under it
      // (index.tsx). With no answer at all, the conversation is still named
      // in the header, as the inbox (or its kept copy) knows it: the reader
      // tapped a person's name, and a blank header read as a broken screen
      // (offline test, 2 Nov 2026). An answer, a 404 or a server error,
      // takes the header away as it did before.
      ...(preserveVisibleThread ? {} : { active: noAnswer ? listedConversation(conversationId) : null }),
      loadingThread: false,
      threadError: noAnswer ? t('messages:store.error.unreachableThread') : errorMessage(error, t('messages:store.error.loadThread')),
      threadErrorStatus: error instanceof api.MessagesApiError ? error.status : null,
      threadErrorOffline: noAnswer,
      // A 404 is an answer, not a failure: trying again reads the same one.
      threadGone: error instanceof api.MessagesApiError && error.status === 404 ? 'missing' : null,
    });
    if (noAnswer) lookAgainSoon();
  } finally {
    if (early) clearTimeout(early);
  }
}

/**
 * THE CHAT WITH HOMEROOM BOT, THREADS ONLY (14 Nov 2026). Its tab draws the
 * person's threads and nothing else (../ai/index.tsx): there is no stream of
 * the conversation's own to show, so none is read. Only who is in it is
 * (`active`: the thread pane's gate, its typing line and what its box may
 * send), once, and then the thread the route names. No page of messages, no
 * "New" line, and nothing marked read here: a thread marks itself read when
 * it is drawn (loadReplyThread).
 *
 * A forced read is a refresh after an event: the open thread re-reads itself
 * (handleEvent, resync), and the conversation's detail is read again only
 * when it is not known yet.
 */
async function loadThreadsOnly(conversationId: number, force: boolean): Promise<void> {
  const openThreadNamed = () => {
    const rootId = state.route.conversationId === conversationId ? state.route.threadRootId : null;
    if (rootId) void loadReplyThread(conversationId, rootId);
  };
  if (state.active?.id === conversationId) {
    if (state.messages.length || state.loadingThread) publish({ messages: [], nextBefore: null, nextAfter: null, loadingThread: false });
    if (!force) openThreadNamed();
    return;
  }
  const request = ++threadRequest;
  const listed = state.conversations.find((item) => item.id === conversationId) || null;
  publish({
    loadingThread: !listed, threadError: null, threadErrorStatus: null, threadGone: null,
    active: listed, messages: [], nextBefore: null, nextAfter: null,
  });
  // The inbox row is a full summary: the thread can open on it at once.
  if (listed) openThreadNamed();
  try {
    const active = await api.getConversation(conversationId, { fresh: force || !browserOffline() });
    if (request !== threadRequest || state.route.conversationId !== conversationId || !state.route.threadsOnly) return;
    if (active.homeroomBot && active.kind !== 'channel') noteBotConversation(active.id);
    publish({ active, loadingThread: false, online: true });
    upsertConversation(active);
    openThreadNamed();
  } catch {
    if (request !== threadRequest) return;
    const kept = listed || listedConversation(conversationId);
    // The conversation as the list (or this device) knows it stands in; the
    // thread is asked for either way, and says so itself when it cannot load.
    publish({ active: kept, loadingThread: false, threadError: null, threadErrorStatus: null });
    if (!listed) openThreadNamed();
  }
}

/** The conversation as the inbox knows it, or as this device kept it; null when neither does. */
function listedConversation(conversationId: number): ConversationDetail | null {
  return state.conversations.find((item) => item.id === conversationId)
    || api.keptConversation?.(conversationId)?.detail
    || api.keptConversations?.()?.find((item) => item.id === conversationId)
    || null;
}

/**
 * Draw a conversation from the copy this device kept of it (api.ts
 * keptConversation), when its open got no answer. True when it was drawn,
 * or when, kept as a channel or as the chat with Homeroom bot, it went to
 * where those are drawn, as an answered open does.
 *
 * Only what was kept is drawn: no read cursor moves (the server is not
 * there to move it), no "New" line is placed, and the viewer's own sends
 * that are still on their way stay on the end (withLocalRows). The next
 * read that has an answer, a reconnect's or Try again's, replaces it all.
 */
function drawKeptThread(conversationId: number): boolean {
  if (state.route.conversationId !== conversationId) return false;
  const kept = api.keptConversation?.(conversationId);
  if (!kept) return false;
  const { detail, page } = kept;
  const member = detail.membershipStatus === 'member';
  if (member && !page) return false;
  if (detail.kind === 'channel' && state.route.open && !state.route.embedded) {
    publish({ active: detail });
    if (channelToHub()) return true;
  }
  if (detail.homeroomBot && detail.kind !== 'channel') {
    noteBotConversation(detail.id);
    if (state.route.open && !state.route.embedded) {
      publish({ active: detail });
      if (botToTab()) return true;
    }
  }
  const rows = member && page ? [...page.messages].sort((a, b) => a.id - b.id) : [];
  publish({
    active: detail,
    messages: withLocalRows(conversationId, rows, member),
    nextBefore: member && page ? page.nextBefore : null,
    nextAfter: null,
    loadingThread: false,
    threadError: null,
    threadErrorStatus: null,
    threadGone: null,
    unreadMark: null,
  });
  return true;
}

/**
 * A page read from the server, with the viewer's own rows it cannot know of
 * kept.
 *
 * Confirmed rows get back the client key they were first drawn under. A
 * local row (pending or failed) stays at the end unless the page already
 * holds it: the realtime echo can land before the POST that caused it
 * returns, and then the server's copy — the viewer's, same words, NEWER than
 * anything the transcript held when the row was drawn, not yet claimed by
 * another local row — IS that row, so it takes its key and the local one
 * goes. Newer, because the same words are sent again and again in the
 * Homeroom bot's DM, whose suggested answers are "Yes" and "File it" every
 * time (#3706): matched on the words alone, the OLDEST such message on the
 * page took the new row's key, the next confirmation took that old message
 * off the screen, and two rows went on sharing one React key.
 *
 * And a row the POST already confirmed stays when the page is older than it
 * (#3706): a page that reaches the present and holds nothing as new was read
 * before the send landed — a refresh already in flight, or a cached copy —
 * and taking its word took the sender's message away until a reload. A
 * later page that holds it, or anything newer, settles it as usual.
 *
 * The local rows come from `unsent`, not from the transcript on screen
 * (offline test, finding 1): an open starts from an empty transcript, and
 * reading them from there lost every one still in flight, waiting for a
 * connection or not sent. They follow the server's rows in the order they
 * were written.
 */
function withLocalRows(conversationId: number, page: ConversationMessage[], reachesPresent = true): ConversationMessage[] {
  const me = currentUser().id;
  const claimed = new Set(sentKeys.values());
  const messages = page.map((item) => {
    const key = sentKeys.get(item.id);
    return key ? { ...item, clientKey: key } : item;
  });
  const newest = newestServerId(messages);
  const local: ConversationMessage[] = [];
  for (const row of state.messages) {
    if (row.conversationId !== conversationId || !row.clientKey || row.id <= 0) continue;
    if (reachesPresent && row.id > newest && sentKeys.get(row.id) === row.clientKey) local.push(row);
  }
  for (const [key, entry] of unsent) {
    if (entry.conversationId !== conversationId || !entry.drawn || entry.payload.threadRootId || claimed.has(key)) continue;
    const match = messages.find((item) => !item.clientKey && item.id > entry.after
      && item.sender.id === me && item.content === entry.row.content);
    if (match && entry.state === 'sending') {
      sentKeys.set(match.id, key);
      match.clientKey = key;
      continue;
    }
    local.push(entry.row);
  }
  return messages.concat(local.sort(transcriptOrder));
}

/** The newest message the server has given these rows, or 0. */
function newestServerId(rows: ConversationMessage[]): number {
  return rows.reduce((top, item) => Math.max(top, item.id), 0);
}

async function refreshActiveAfterMembershipChange(conversationId: number): Promise<void> {
  await loadThread(conversationId, true);
  if (state.route.conversationId !== conversationId) return;
  // The reload answered 404: read from state, not from the sentence shown.
  if (state.threadGone === 'missing') {
    await finishDirectBlock(conversationId);
  }
}

/**
 * #2387: the newer half of a transcript a message link opened part-way back.
 * Reaching the present marks it read, as opening it normally would have.
 * #6148: read as the reader scrolls down to the window's foot, one page at a
 * time (the same `loadingOlder` flag as the top's). Resolves `true` when a
 * page was read (or there was nothing to read), `false` only when the
 * request failed: the foot then offers "Load newer messages" as the retry.
 */
export async function loadNewer(): Promise<boolean> {
  const conversationId = state.route.conversationId;
  if (!conversationId || !state.nextAfter || state.loadingOlder) return true;
  publish({ loadingOlder: true });
  try {
    const page = await api.listMessagesAfter(conversationId, state.nextAfter);
    if (state.route.conversationId !== conversationId) return true;
    const known = new Set(state.messages.map((message) => message.id));
    const newer = page.messages.filter((message) => !known.has(message.id));
    const messages = [...state.messages, ...newer].sort(transcriptOrder);
    publish({ messages, nextAfter: page.nextAfter, loadingOlder: false });
    const last = newestMainId(messages);
    if (!page.nextAfter && last && unreadHold !== conversationId) readMainWhenThere(conversationId);
    return true;
  } catch (error) {
    publish({ loadingOlder: false, threadError: errorMessage(error, t('messages:store.error.loadNewer')) });
    return false;
  }
}

/** #2387: leave a linked page for the newest messages. */
export function jumpToPresent(): void {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  publish({ route: { ...state.route, focusMessageId: null }, nextAfter: null });
  void loadThread(conversationId, true);
}

// #5019: resolves `true` when a page was read (or there was nothing to read),
// `false` only when the request failed — the caller offers the button back as
// a manual retry on `false`. `beforeDraw` runs once the page is read, just
// before it is drawn: what the caller measures then is what it adds rows to,
// however far the reader scrolled while the page was on its way.
export async function loadOlder(beforeDraw?: () => void): Promise<boolean> {
  const conversationId = state.route.conversationId;
  if (!conversationId || !state.nextBefore || state.loadingOlder) return true;
  publish({ loadingOlder: true });
  try {
    const page = await api.listMessages(conversationId, state.nextBefore);
    if (state.route.conversationId !== conversationId) return true;
    const known = new Set(state.messages.map((message) => message.id));
    const older = page.messages.filter((message) => !known.has(message.id));
    beforeDraw?.();
    publish({
      messages: [...older, ...state.messages].sort(transcriptOrder),
      nextBefore: page.nextBefore,
      loadingOlder: false,
    });
    return true;
  } catch (error) {
    publish({ loadingOlder: false, threadError: errorMessage(error, t('messages:store.error.loadOlder')) });
    return false;
  }
}

function validId(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) <= MAX_ID;
}

/**
 * Tell the bell that a conversation has been read.
 *
 * `POST /api/conversations/:id/read` clears that conversation's notification
 * rows server-side; this is the same clearing applied to the copy the open
 * document is holding, so the badge falls when you read rather than at the
 * next refresh. See Notifications.markConversationRead for why it is a window
 * seam rather than an import (that module loads as a classic script in two
 * test harnesses and cannot carry one).
 *
 * A no-op wherever the shell has not booted — the notifications module
 * publishes itself on load, and the first refresh reconciles anything missed.
 */
function notifyConversationRead(conversationId: number): void {
  if (typeof window === 'undefined') return;
  window.Notifications?.markConversationRead?.(conversationId);
}

export function route(
  conversationId?: number | null,
  appSlug?: string | null,
  extras: { threadRootId?: number | null; focusMessageId?: number | null } = {},
): void {
  const nextId = validId(conversationId) ? conversationId : null;
  // #2387: a reply thread and a message link ride on a conversation or an
  // app channel, never on the bare list.
  const nextRoot = (nextId || validSlug(appSlug)) && validId(extras.threadRootId) ? extras.threadRootId : null;
  const nextFocus = (nextId || validSlug(appSlug)) && validId(extras.focusMessageId) ? extras.focusMessageId : null;
  if (unreadHold && unreadHold !== nextId) unreadHold = null;
  // ONE THREAD IS OPEN (#2718 review). An app's discussion and a conversation
  // are both threads of this inbox, addressed differently because one is an
  // app and the other a row in this database — so naming one clears the
  // other rather than leaving two panes' worth of state half-set.
  const nextSlug = nextId ? null : validSlug(appSlug);
  if (state.route.open && state.route.conversationId === nextId
      && state.route.appSlug === nextSlug) {
    const threadChanged = state.route.threadRootId !== nextRoot;
    const focusChanged = !!nextFocus && state.route.focusMessageId !== nextFocus;
    if (threadChanged || focusChanged) {
      publish({ route: { ...state.route, threadRootId: nextRoot, focusMessageId: nextFocus || state.route.focusMessageId } });
      if (!nextRoot) publish({ thread: null });
    }
    if (!state.listLoaded) void loadConversations();
    if (!state.discussionsLoaded) void loadAppDiscussions({ join: true });
    if (nextId && (!state.active || state.active.id !== nextId || focusChanged)) void loadThread(nextId, focusChanged);
    else if (nextId && nextRoot && threadChanged) void loadReplyThread(nextId, nextRoot);
    if (nextSlug && state.discussionContext?.slug !== nextSlug) void loadDiscussion(nextSlug);
    revealAppFocus(nextSlug, nextFocus);
    return;
  }
  // A new address reads its link afresh, even one followed before.
  focusLoaded = null;
  // 14 Dec 2026: Back or Forward to an entry that kept where this
  // conversation was read opens there (./read-place.ts). A message link's
  // own message wins; a fresh open's entry keeps nothing.
  const back = nextId && !nextFocus ? conversationReturn(nextId) : null;
  publish({
    returnPlace: back && nextId ? { conversationId: nextId, messageId: back.messageId, offset: back.offset } : null,
    route: { open: true, conversationId: nextId, appSlug: nextSlug, threadRootId: nextRoot, focusMessageId: nextFocus },
    thread: null,
    nextAfter: null,
    // A conversation opened again is read afresh: its "New" line was the
    // last visit's (loadThread takes the next one).
    unreadMark: null,
    threadError: null,
    threadErrorStatus: null,
    discussionError: null,
    // The previous thread's app, if there was one. Held until the next one
    // lands and cleared outright when the next thread is a conversation, so
    // the pane never draws one app's name over another's transcript.
    discussionContext: nextSlug && state.discussionContext?.slug === nextSlug
      ? state.discussionContext : null,
  });
  void loadConversations();
  // #2718: beside the conversations, never instead of them. It is a separate
  // request with its own failure, so a slow or broken discussions read costs
  // the Apps filter and nothing else — see loadAppDiscussions.
  void loadAppDiscussions({ join: true });
  if (nextId) void loadThread(nextId);
  else publish({ active: null, messages: [], nextBefore: null, loadingThread: false });
  if (nextSlug) void loadDiscussion(nextSlug);
  revealAppFocus(nextSlug, nextFocus);
}

/**
 * A slug out of the address bar. Same shape the platform mints (#2718) —
 * `<name>-<hex>` — and nothing here builds a URL from it without encoding,
 * but a route segment is viewer input and the pane renders its name.
 */
function validSlug(slug?: string | null): string | null {
  if (typeof slug !== 'string') return null;
  const trimmed = slug.trim();
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(trimmed) ? trimmed : null;
}

/**
 * The open discussion's app.
 *
 * The inbox row already carries the name, but not whether this viewer may
 * WRITE: that is `can_collaborate`, a fact about the app rather than about
 * its last message, so it comes from the app itself. Getting it wrong either
 * way is worse than waiting — a composer that cannot send, or no composer
 * where there should be one — so the pane holds until this lands.
 */
export async function loadDiscussion(slug: string): Promise<void> {
  const want = validSlug(slug);
  if (!want) return;
  const telemetry = (window as any).UITelemetry;
  telemetry?.screen?.('app_discussion', { appSlug: want });
  const attemptId = telemetry?.attempt?.('app_discussion_load', {
    screen: 'app_discussion', appSlug: want, timeoutMs: 10_000, abandonOnHide: true,
  });
  let errorCode = 'network';
  try {
    // `manifest=summary`: the same address AppView and the Improve target read,
    // so the service worker's cached copy is shared rather than kept twice;
    // nothing here reads the manifest's declared tests or platform env.
    const response = await fetch(`/api/apps/${encodeURIComponent(want)}?manifest=summary`);
    if (!response.ok) {
      errorCode = telemetry?.errorCodeFor?.(response.status) || 'unavailable';
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json().catch(() => null);
    const app = (data && (data.app || data)) || null;
    if (!app || !app.slug) { errorCode = 'invalid_response'; throw new Error('No such app'); }
    // A slower request for a thread the reader has already left must not
    // paint over the one they are looking at.
    if (state.route.appSlug !== want) { telemetry?.cancel?.(attemptId); return; }
    publish({
      discussionContext: {
        slug: app.slug,
        // The channel is the community's.
        name: communityNameOf(app),
        // Homeroom's own row: its old project discussion, read-only since
        // #general became the Homeroom community's channel.
        archived: app.self_hosted === true,
        readOnly: app.can_collaborate === false || app.self_hosted === true,
        // The header tile's artwork when the inbox has no row for this app.
        // `/api/apps/:slug` sends the raw row, so the image is its
        // `icon_image_id` at the platform's own `/app-icons/<id>` address —
        // the one spelling src/routes/messages-overview.js uses for the row.
        iconUrl: app.icon_url || (app.icon_image_id ? `/app-icons/${app.icon_image_id}` : null),
        iconEmoji: app.icon_emoji || null,
      },
      discussionError: null,
    });
    telemetry?.outcome?.(attemptId, 'success');
  } catch {
    if (state.route.appSlug !== want) { telemetry?.cancel?.(attemptId); return; }
    telemetry?.outcome?.(attemptId, 'failure', { errorCode });
    publish({ discussionContext: null, discussionError: t('messages:store.error.discussion') });
  }
}

export function close(): void {
  threadRequest += 1;
  // An external share waiting on the bare list is navigation intent, not a
  // durable draft. Leaving Messages cancels it instead of surprising the user
  // in an unrelated conversation later.
  pendingShare = undefined;
  replyThreadRequest += 1;
  unreadHold = null;
  publish({
    route: { open: false, conversationId: null, appSlug: null, threadRootId: null, focusMessageId: null },
    active: null, messages: [], loadingThread: false, threadError: null, threadErrorStatus: null,
    discussionContext: null, discussionError: null, thread: null, nextAfter: null, unreadMark: null,
  });
}

/**
 * #3494: a conversation open IN ITS COMMUNITY'S PAGE rather than on this
 * screen. #general is the Homeroom community's channel, and Homeroom's
 * Discussion tab mounts it in place (ConversationThread, `embedded`) the way
 * any other project's tab mounts its own chat, so the page keeps its header
 * and its tabs. It is the same thread, drafts and realtime included — the
 * store has one route, so the page takes it and the Messages screen shows
 * none while it does (MessagesScreen).
 *
 * `open` stays false: this screen's chrome, Back and the router all ask
 * whether Messages is ON SCREEN, and it is not. Any route here takes the
 * store back (route() never short-circuits an embedded route), and the page
 * gives it back when it leaves the screen (release).
 */
export function embed(
  conversationId: number,
  at: { threadRootId?: number | null; focusMessageId?: number | null } | null = null,
  { threadsOnly = false, host = null }: { threadsOnly?: boolean; host?: string | null } = {},
): void {
  if (!validId(conversationId) || state.route.open) return;
  // #3653: a door into the room can name a place in it — a reply thread to
  // open beside it, or a message to land on — as its addresses here do.
  const askedRoot = at?.threadRootId;
  const askedFocus = at?.focusMessageId;
  const root = validId(askedRoot) ? askedRoot : null;
  const focus = validId(askedFocus) ? askedFocus : null;
  if (state.route.embedded && state.route.conversationId === conversationId) {
    // Already in place: the room stays, and moves to what the door names.
    // A page that names itself takes it over from the page that held it
    // (30 Nov 2026, `host`), with the thread or new chat open in it.
    if (host && state.route.host !== host) {
      publish({ route: { ...state.route, host } });
    }
    if (root && state.route.threadRootId !== root) {
      publish({ thread: null, route: { ...state.route, threadRootId: root } });
    }
    if (focus && state.route.focusMessageId !== focus) {
      focusLoaded = null;
      publish({ route: { ...state.route, focusMessageId: focus } });
      // Threads only: the message is the open thread's, which shows it
      // (ReplyThreadPanel reads `route.focusMessageId`); no stream to window.
      if (!state.route.threadsOnly) void loadThread(conversationId);
    }
    return;
  }
  focusLoaded = null;
  unreadHold = null;
  publish({
    route: {
      open: false, embedded: true, conversationId, appSlug: null, threadRootId: root, focusMessageId: focus,
      ...(threadsOnly ? { threadsOnly: true } : {}),
      ...(host ? { host } : {}),
    },
    thread: null, nextAfter: null, threadError: null, threadErrorStatus: null, discussionContext: null, discussionError: null, unreadMark: null,
    // A conversation whose stream this embed never reads starts with none of
    // the last one's rows.
    ...(threadsOnly ? { messages: [], nextBefore: null } : {}),
  });
  void loadConversations();
  void loadThread(conversationId);
}

/**
 * The page is leaving: close the room it embedded, unless Messages has since
 * taken the store, or (30 Nov 2026) another page holds it now: a page that
 * names itself (`host`) gives back only a room it holds, or one nobody named.
 */
export function release(conversationId: number, host: string | null = null): void {
  if (!state.route.embedded || state.route.conversationId !== conversationId) return;
  if (host && state.route.host && state.route.host !== host) return;
  close();
}

export function isOpen(): boolean {
  return state.route.open;
}

export function handleBack(): boolean {
  // 10 Dec 2026: New message open over the list (./new-message-store.ts) is
  // a level of its own, as a conversation is: Back closes it first.
  if (state.route.open && !state.route.conversationId && !state.route.appSlug && closeNewMessage()) return true;
  const onThread = !!state.route.conversationId || !!state.route.appSlug;
  if (!state.route.open || !onThread || !listAside()) return false;
  // A CHANNEL is not a level of this list: it is its community's room, and
  // its way back is that community's hub, which the header's arrow names
  // (syncChrome). Declining leaves the press to follow it.
  if (!state.route.threadRootId && channelHub()) return false;
  // #4229: wider than a phone a channel's reply thread sits beside it, and
  // the arrow still names the hub.
  if (!isMobile() && channelHub()) return false;
  // #2387: on a phone a reply thread is a level of its own over the
  // conversation, so Back closes it first. Wider than a phone it sits beside
  // its chat, and the arrow goes to the list (#4229).
  if (state.route.threadRootId && isMobile()) {
    const parent = state.route.appSlug
      ? `#messages/app/${encodeURIComponent(state.route.appSlug)}`
      : `#messages/${state.route.conversationId}`;
    try { history.replaceState(null, '', parent); } catch { /* non-fatal */ }
    route(state.route.conversationId, state.route.appSlug);
    syncChrome();
    return true;
  }
  const current = typeof location !== 'undefined' ? location.hash : '';
  if (current.startsWith('#messages/') && typeof history !== 'undefined') {
    try { history.replaceState(null, '', '#messages'); } catch { /* non-fatal */ }
  }
  route(null);
  syncChrome();
  return true;
}

export function isMobile(): boolean {
  try { return typeof window !== 'undefined' && !window.matchMedia(DESKTOP_QUERY).matches; }
  catch { return false; }
}

/**
 * One pane at a time: a phone. (#4229's strip too narrow for both is gone:
 * from 768px the list sits beside the conversation, ./index.tsx.)
 */
function listAside(): boolean {
  return isMobile();
}

/**
 * The hub a CHANNEL on screen belongs to, or null when the route is not a
 * channel. A project's channel (`#messages/app/<slug>`) is its own hub's;
 * #general (a conversation of kind `channel`) is the Homeroom community's,
 * whose slug the platform target knows once the shell has read it.
 *
 * Channels live in their communities now, not in Messages: they are not
 * listed here, and one that is open lights the Communities tab and hangs off
 * its hub rather than off this list.
 */
export function channelHub(): string | null {
  // The project's Hub (App._placeAddress `dev/hub`), not its Workshop.
  if (state.route.appSlug) return `#app/${encodeURIComponent(state.route.appSlug)}/dev/hub`;
  const id = state.route.conversationId;
  if (!id) return null;
  const row = state.active && state.active.id === id
    ? state.active
    : state.conversations.find((item) => item.id === id) || null;
  if (!row || row.kind !== 'channel') return null;
  // The same read the pane's own disc draws from (channel-hub.ts), so the
  // header's arrow and the disc name one hub.
  const platform = typeof window !== 'undefined' ? platformSlug() : null;
  return platform ? `#app/${encodeURIComponent(platform)}/dev/hub` : '/';
}

/**
 * #general's hub is found late on a cold load (#3407): the platform's slug
 * lands after the header was set, and the disc in the pane hears it through
 * PlatformTarget.onSlug. This keeps the header's arrow hearing the same
 * thing, so the two never point at different places. Returns the
 * unsubscribe; the screen holds it for as long as it is mounted.
 */
export function followPlatformSlug(): () => void {
  // #3653: and once it is known, a channel on screen goes to that hub's tab.
  return subscribePlatformSlug(() => { if (state.route.open && !channelToHub()) syncChrome(); });
}

/** Whether the conversation open here, not embedded elsewhere, is the chat with Homeroom bot (for the moment before it goes to its tab). */
function botOnShow(): boolean {
  return !!state.route.conversationId && !state.route.embedded
    && !!state.active && state.active.id === state.route.conversationId && !!state.active.homeroomBot;
}

export function syncChrome(): void {
  const app = typeof window !== 'undefined' ? window.App : undefined;
  if (!app) return;
  // WHICH TAB IS LIT follows what is open: a channel is its community's, so
  // Communities; anything else here is Messages'. Only while this screen is
  // the one on screen — the router lights the tab for every other.
  const hub = channelHub();
  if (navStore.get().screen === 'messages-screen') {
    navStore.set({ tab: hub ? 'workshop' : 'messages' });
  }
  if (hub && !(isMobile() && state.route.threadRootId)) {
    app.setBackIcon?.('arrow', hub);
    app.setHeaderTitle?.(state.route.appSlug
      ? state.discussionContext?.name || t('messages:store.header.channel')
      : `#${chromeTitle(state.active)}`);
    return;
  }
  // A DISCUSSION IS A THREAD OF THIS SCREEN (#2718 review), so it answers the
  // chrome the same way: the list's chevron on a phone, nothing on a desktop
  // where the list is still beside it. It used to be a route into #app-view,
  // which is why backing out of one landed wherever that screen's slot
  // pointed — the Workshop, when that is where the app had been opened from.
  // #4229: and on a strip too narrow for the list beside it, where the list
  // has stepped aside just as it does on a phone.
  // THE PHONE'S DRAWER (../nav-drawer/messages-drawer.ts): a conversation
  // with people is its second level, and the header draws the drawer's own
  // arrow (a button, not this href'd one, so WebKit's history swipe stays
  // off while a finger pans the drawer) and names it.
  if (state.route.conversationId && messagesDrawerApplies({
    phone: isMobile(),
    open: state.route.open,
    conversationId: state.route.conversationId,
    appSlug: state.route.appSlug,
    threadRootId: state.route.threadRootId,
    embedded: state.route.embedded,
    activeKind: state.active && state.active.id === state.route.conversationId ? state.active.kind : null,
    bot: botOnShow(),
  })) {
    app.setBackIcon?.('none');
    app.setHeaderTitle?.(t('messages:store.header.messages'));
    return;
  }
  const thread = listAside() && !!(state.route.conversationId || state.route.appSlug);
  // #2387: a reply thread, on a phone, is a level over its conversation: the
  // chevron goes back to the conversation, and the bar says "Thread".
  if (isMobile() && state.route.threadRootId && (state.route.conversationId || state.route.appSlug)) {
    app.setBackIcon?.('arrow', state.route.appSlug
      ? `#messages/app/${encodeURIComponent(state.route.appSlug)}`
      : `#messages/${state.route.conversationId}`);
    app.setHeaderTitle?.(t('messages:store.header.thread'));
    return;
  }
  // 'none' ON THE INBOX (#2718 review). This is a second writer over the
  // slot App._BACK_SLOT already set for #messages-screen, and it was
  // publishing the house — so Messages was the one tab root still offering
  // a jump to a screen its own bar already reaches. A THREAD is a level
  // inside this screen and keeps its chevron up to the list.
  app.setBackIcon?.(thread ? 'arrow' : 'none', thread ? '#messages' : undefined);
  // #5383: a conversation's own header under the bar is the one place its
  // name appears, so the bar over it says "Messages" — on a phone as it
  // already does on a desktop, where the list stays beside the conversation.
  app.setHeaderTitle?.(t('messages:store.header.messages'));
}

/**
 * The bar's name for a channel (#5383: an open conversation is named by its
 * own header now, and the bar over it says "Messages"): its title — which
 * for an accepted direct one is the other person's username. QA 2026-09-24
 * Q33a: an unanswered direct request has no peer yet and is titled "Direct
 * message", so it takes its requester's name instead, as its header and row
 * do.
 */
function chromeTitle(active: ConversationDetail | null): string {
  if (!active) return t('messages:store.header.messages');
  if (active.kind === 'direct' && active.membershipStatus === 'invited' && active.requester?.username) {
    return active.requester.username;
  }
  return active.title || t('messages:store.header.messages');
}

/**
 * THE SIDE PANEL (desktop): while an app is running on its App tab, a
 * conversation opened from outside the inbox — a notification, a saved
 * message — goes to a panel beside the app instead of replacing it
 * (frontend/src/features/side-panel/). False whenever that is not the moment,
 * and the caller navigates as it always has.
 */
function sidePanelTakes(target: string): boolean {
  const panel = (window as unknown as {
    UsernodeReact?: { sidePanel?: { take?: (route: string) => boolean } };
  }).UsernodeReact?.sidePanel;
  try {
    return !!panel?.take?.(target.replace(/^#/, ''));
  } catch {
    return false;
  }
}

/**
 * #3653: a channel's address — an app's, or #general's — while its project
 * page is the page on screen: the page turns to its Discussion tab, at the
 * place the address names, instead of a second address for the page the
 * reader is already on (App._discussionInPlace). False whenever that is not
 * the moment, and the caller navigates, which the router takes to the tab.
 */
function turnsPageInPlace(href: string): boolean {
  try {
    return !!(window as { App?: { _discussionInPlace?: (href: string) => boolean } }).App?._discussionInPlace?.(href);
  } catch {
    return false;
  }
}

export function open(conversationId?: number | null): void {
  if (typeof window === 'undefined') return;
  // 14 Nov 2026: the chat with Homeroom bot is its tab's, and every
  // conversation in it is a thread: a door that only knows the chat opens a
  // new one.
  if (validId(conversationId) && conversationId === botConversationId()) { goBotAddress(botNewAddress(null)); return; }
  const target = validId(conversationId) ? `#messages/${conversationId}` : '#messages';
  if (sidePanelTakes(target)) return;
  // #7045: BACK TO THE LIST IS A STEP BACK WHEN THE LIST IS THE ENTRY BELOW
  // (App._stepBackTo, the rule the header's arrow follows, #3620). A phone's
  // drawer wrote `#messages` on top instead, every time: list, chat, list,
  // chat, list, and the device's Back then reopened the chat just left.
  if (!validId(conversationId) && window.location.hash !== target) {
    try {
      if ((window as { App?: { _stepBackTo?: (href: string) => boolean } }).App?._stepBackTo?.(target)) return;
    } catch { /* no router to ask: write the address as before */ }
  }
  if (window.location.hash === target) route(conversationId || null);
  else window.location.hash = target;
}

/** What a door into the bot's chat is about: an item, and for a change its pull request's number when the door knows it. */
export type BotDoorReference = StagedObject & { number?: number | null };

/**
 * B8: the signed-in person's chat with Homeroom bot, from any door that says
 * "ask Homeroom bot". 14 Nov 2026: there is no Main Chat to open, so the
 * door opens what it is about:
 *
 *   a change, by its number   the private thread about that change, started
 *                             or found (../../lib/thread-about.ts), as "Work
 *                             on this with Homeroom bot" opens it;
 *   any other item            a new chat set to its project, with the item
 *                             attached in its box and the box asking what
 *                             should change (./new-chat-carry.ts);
 *   a project                 a new chat set to that project;
 *   nothing                   a new chat.
 *
 * Nothing is sent or made by the door itself beyond that thread: a new chat
 * becomes a thread when its first message is sent.
 */
export async function openBot(reference?: BotDoorReference | null): Promise<void> {
  const slug = typeof reference?.appSlug === 'string' && reference.appSlug.trim() ? reference.appSlug.trim() : null;
  if (reference?.type === 'proposal' && slug && validId(reference.number)) {
    try {
      const thread = await startThreadAbout(slug, reference.number, 'change');
      goBotAddress(thread.href);
      return;
    } catch { /* a new chat about it instead */ }
  }
  if (reference && reference.type !== 'app' && stagedComplete(reference)) {
    const { number: _number, ...object } = reference;
    carryToNewChat(object, t(ASK_FOR_CHANGES_PLACEHOLDER));
  } else {
    carryToNewChat(null);
  }
  goBotAddress(botNewAddress({ project: slug }));
}

/**
 * 16 Oct 2026 (C4): "See progress" on a request's page or its card in a
 * project's channel. 14 Nov 2026: a plan said in the private thread its
 * request started in opens there, at the plan; anything else is the
 * request's own page, its thread, where its news is (./request-page.ts).
 * It used to open Main Chat at the last thing said about the request.
 */
export async function openBotRequest(slug: string, number: number): Promise<void> {
  try {
    const work = await api.getHomeroomBotWork({ fresh: true });
    const track = (work.tracks || []).find((item) => item.appSlug === slug && item.issueNumber === Number(number));
    if (track?.askId && track.askThreadId) {
      openBotTab({ threadRootId: track.askThreadId, focusMessageId: track.askId });
      return;
    }
  } catch { /* the request's page, then */ }
  const page = requestPage({ appSlug: slug, issueNumber: Number(number) });
  if (page) openRequestPage(page);
  else void openBot({ type: 'app', appSlug: slug });
}

/** What the composer's box asks once Ask for changes has attached a change. */
export const ASK_FOR_CHANGES_PLACEHOLDER = 'messages:store.askForChangesPlaceholder';

/** Pure: whether a staged item names its project and itself, so it can be attached as it is. */
export function stagedComplete(reference: SharedObjectReference): boolean {
  const app = validId(reference.appId) || (typeof reference.appSlug === 'string' && reference.appSlug.trim() !== '');
  if (!app) return false;
  if (reference.type === 'app') return true;
  if (reference.type === 'issue') return validId(reference.issueNumber);
  if (reference.type === 'governance') return validId(reference.proposalId);
  if (reference.type === 'spec') return validId(reference.sessionId) && validId(reference.version);
  return validId(reference.sessionId);
}

// B6: a message of the bot's to quote in its thread's reply box, once that
// thread has drawn it.
let pendingQuote: { conversationId: number; messageId: number } | null = null;

/**
 * B6: open the chat with Homeroom bot at one of its messages, quoted in the
 * reply box as a reply to it, with the caret after it. 14 Nov 2026: every
 * message is in a thread, so this opens that thread at the message
 * (../ai/where.ts asks which) and the quote goes to the thread's own box. A
 * message in no thread, or not among the thread's replies as loaded, is not
 * quoted: the page still opens.
 */
export async function quoteBotMessage(conversationId?: number | null, messageId?: number | null): Promise<void> {
  let id: number | null = validId(conversationId) ? Number(conversationId) : null;
  if (!id) id = botConversationId();
  if (!id) {
    try { id = await api.openBotConversation(); } catch { id = null; }
  }
  noteBotConversation(id);
  pendingQuote = id && validId(messageId) ? { conversationId: id, messageId: Number(messageId) } : null;
  await openBotMessage(validId(messageId) ? Number(messageId) : null);
}

/** Quote the pending message in its thread's box, once that thread is the one open with it loaded. */
function applyPendingQuote(): void {
  const wanted = pendingQuote;
  const thread = state.thread;
  if (!wanted || !thread || thread.loading || thread.conversationId !== wanted.conversationId) return;
  const message = thread.root?.id === wanted.messageId ? thread.root : thread.messages.find((item) => item.id === wanted.messageId);
  // Another thread, or one that does not hold it: nothing to quote there.
  pendingQuote = null;
  if (!message) return;
  setReply(scopeKey(wanted.conversationId, thread.rootId), message);
  if (typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLTextAreaElement>('.messages-reply-pane .messages-composer-input')?.focus({ preventScroll: true });
    });
  }
}

/** The app-channel message link last revealed (see revealAppFocus). */
let revealedAppFocus: string | null = null;

/**
 * Open any Messages address (#2387): a thread, a message link. The bell's
 * rows come through here rather than assigning the hash themselves, because
 * assigning the address already in the bar fires no hashchange — and the
 * fallback that used to run then, open(conversationId), moved to the bare
 * conversation and shut the very thread the row was about. When the address
 * is already current, the router runs on it again instead.
 */
export function openAddress(href: string): void {
  if (typeof window === 'undefined') return;
  // 1 Nov 2026: the chat with Homeroom bot is its tab's, by either address
  // (`#workshop…`, or `#homeroom-bot…` in a message written before 11 Dec 2026).
  if (/^#(?:workshop|homeroom-bot)(?:\/|$)/.test(href)) { goBotAddress(href); return; }
  if (!/^#messages(?:\/|$)/.test(href)) return;
  const botTab = botTabFromMessages(href, botConversationId());
  if (botTab) { goBotAddress(botTab); return; }
  if (turnsPageInPlace(href)) return;
  if (sidePanelTakes(href)) return;
  if (window.location.hash !== href) { window.location.hash = href; return; }
  revealedAppFocus = null;
  (window as { App?: { restoreFromHash?: () => void } }).App?.restoreFromHash?.();
}

/**
 * An app channel's message link (#2387) lands on its message. The channel's
 * transcript is the legacy GroupChat's, so the scroll and the flash are its
 * revealMessage — which pages back for a message older than the first page,
 * and opens the reply thread a reply lives in.
 */
function revealAppFocus(slug: string | null, messageId: number | null): void {
  // Once per address: the router re-runs on the same address for reasons of
  // its own, and a re-run must not drag a reader back who has scrolled on.
  const key = slug && messageId ? `${slug}:${messageId}` : null;
  if (key === revealedAppFocus) return;
  revealedAppFocus = key;
  if (!slug || !messageId) return;
  (window as { GroupChat?: { revealMessage?: (slug: string, id: number) => void } })
    .GroupChat?.revealMessage?.(slug, messageId);
}

/** The same, for the app-discussion half of the inbox (#2718 review). */
export function openDiscussion(slug: string): void {
  if (typeof window === 'undefined') return;
  const safe = validSlug(slug);
  if (!safe) return;
  const target = `#messages/app/${encodeURIComponent(safe)}`;
  if (turnsPageInPlace(target)) return;
  if (sidePanelTakes(target)) return;
  if (window.location.hash === target) route(null, safe);
  else window.location.hash = target;
}

export function selectConversation(conversationId: number): void {
  if (!validId(conversationId) || typeof window === 'undefined') return;
  window.location.hash = `#messages/${conversationId}`;
}

export async function createDirect(userId: number): Promise<ConversationDetail> {
  const conversation = await api.createConversation({ kind: 'direct', userId });
  upsertConversation(conversation);
  open(conversation.id);
  return conversation;
}

export async function createGroup(title: string, memberIds: number[], inviteNote?: string): Promise<ConversationDetail> {
  const conversation = await api.createConversation({ kind: 'group', title, memberIds, inviteNote: inviteNote || undefined });
  upsertConversation(conversation);
  open(conversation.id);
  return conversation;
}

/**
 * NEW MESSAGE'S SEND (10 Dec 2026, MESSAGES IS THE WORKSHOP'S CARD;
 * ./new-message.tsx). One To field covers both kinds: one person is their
 * direct conversation (the same one, if there is one already), several are a
 * new group, named after them until its owner renames it. Then the words are
 * that conversation's first message, and it opens.
 *
 * The same two calls the create dialog makes (createDirect, createGroup, so
 * the server's consent and block rules answer as they do there), and the
 * message goes as Share to does, by the conversation's id, because the route
 * does not reach the new conversation until its address changes. A message
 * that does not go is not lost: it waits in that conversation's box, and the
 * error says so.
 */
export async function startConversation(people: readonly { id: number }[], content: string, groupTitle: string): Promise<{ conversation: ConversationDetail; sent: boolean }> {
  const ids = people.map((person) => person.id).filter((id) => validId(id));
  if (!ids.length) throw new Error(t('messages:create.error.direct'));
  const conversation = ids.length === 1
    ? await api.createConversation({ kind: 'direct', userId: ids[0] })
    : await api.createConversation({ kind: 'group', title: groupTitle, memberIds: ids });
  upsertConversation(conversation);
  const words = content.trim().slice(0, 8000);
  let sent = !words;
  if (words) {
    try {
      await api.sendMessage(conversation.id, { content: words, idempotencyKey: idempotencyKey() }, { timeoutMs: SEND_TIMEOUT_MS });
      sent = true;
    } catch {
      setDraft(scopeKey(conversation.id), words);
    }
  }
  open(conversation.id);
  void loadConversations(true);
  return { conversation, sent };
}

export async function respond(action: 'accept' | 'decline'): Promise<void> {
  const id = state.route.conversationId;
  if (!id) return;
  const conversation = await api.respondToInvitation(id, action);
  if (action === 'accept' && conversation) {
    upsertConversation(conversation);
    await loadThread(id, true);
  } else {
    publish({ conversations: state.conversations.filter((item) => item.id !== id) });
    open(null);
  }
}

export async function inviteMembers(userIds: number[], inviteNote?: string): Promise<void> {
  const id = state.route.conversationId;
  if (!id) return;
  const conversation = await api.addMembers(id, userIds, inviteNote || undefined);
  upsertConversation(conversation);
}

/**
 * QA 2026-09-24 Q14: rename the open group. The server keeps 1 to 80
 * characters with the whitespace collapsed (normalizeTitle) and takes the
 * change from the owner only; the bounds are checked here first so an empty
 * or overlong name says why rather than coming back as a 404.
 */
export async function renameConversation(title: string): Promise<void> {
  const id = state.route.conversationId;
  if (!id) return;
  const next = title.trim().replace(/\s+/g, ' ');
  if (!next) throw new Error(t('messages:store.error.groupNeedsName'));
  if (next.length > 80) throw new Error(t('messages:store.error.groupNameTooLong'));
  if (next === state.active?.title) return;
  try {
    upsertConversation(await api.updateConversation(id, { title: next }));
  } catch (error) {
    throw new Error(errorMessage(error, 'Couldn’t rename this group.'));
  }
}

export async function removeMember(userId: number): Promise<void> {
  const id = state.route.conversationId;
  if (!id) return;
  await api.removeMember(id, userId);
  await loadThread(id, true);
}

export async function leave(): Promise<void> {
  const id = state.route.conversationId;
  if (!id) return;
  await api.leaveConversation(id);
  leftConversations.add(id);
  api.forgetKeptConversation?.(id);
  publish({ conversations: state.conversations.filter((item) => item.id !== id) });
  open(null);
}

/**
 * Apply the local half of a successful direct-message block. The server has
 * already made this conversation inaccessible; remove every retained byte
 * before refreshing the authoritative list and returning to level 1.
 */
export async function finishDirectBlock(conversationId: number): Promise<void> {
  if (!validId(conversationId)) return;
  threadRequest += 1;
  // And the copy this device kept to draw offline (api.ts keptConversation).
  api.forgetKeptConversation?.(conversationId);
  publish({
    conversations: state.conversations.filter((item) => item.id !== conversationId),
    active: null,
    messages: [],
    loadingThread: false,
    threadError: null,
    threadErrorStatus: null,
    nextBefore: null,
  });
  open(null);
  await loadConversations(true);
}

/** Reconcile the open thread and inbox after changing a sender block. */
export async function setUserBlocked(userId: number, blocked: boolean): Promise<void> {
  await api.setBlock(userId, blocked);
  await refreshBlockedView(userId, blocked);
}

async function refreshBlockedView(userId: number, blocked: boolean): Promise<void> {
  void loadAppDiscussions();
  (window as any).GroupChat?.refreshAfterBlock?.();
  const active = state.active;
  if (blocked && active?.kind === 'direct'
      && (active.peer?.id === userId || active.requester?.id === userId
        || active.members.some((member) => member.id === userId))) {
    await finishDirectBlock(active.id);
    return;
  }
  const conversationId = state.route.conversationId;
  if (blocked) publish({ messages: [] });
  await Promise.all([
    loadConversations(true),
    ...(conversationId ? [loadThread(conversationId, true)] : []),
  ]);
}

export function draftFor(scope: ComposerScope): string {
  if (drafts.has(scope)) return drafts.get(scope) || '';
  try {
    const value = localStorage.getItem(`usernode:messages-draft:${scope}`) || '';
    drafts.set(scope, value);
    return value;
  } catch { return ''; }
}

export function setDraft(scope: ComposerScope, value: string): void {
  drafts.set(scope, value);
  try {
    if (value) localStorage.setItem(`usernode:messages-draft:${scope}`, value);
    else localStorage.removeItem(`usernode:messages-draft:${scope}`);
  } catch { /* storage unavailable */ }
  // NOT published. Nothing reads a draft from the snapshot: the composer
  // holds its own text and reads `draftFor` only when its scope changes. A
  // publish here ran on every keystroke and re-rendered every subscriber —
  // the open thread and all of its rows, the inbox, the nav recents — which
  // on a phone made typing in a long chat visibly lag.
}

/*
 * ATTACHED FILES ARE KEPT WITH THE DRAFT (#6249). The composer used to drop
 * its chips whenever its scope changed, so a screenshot attached and then
 * left behind had to be uploaded again. They follow the words: one saved
 * list per composer scope, on this device, holding what the server answered
 * when each file was uploaded — so coming back re-shows the same chips
 * without uploading anything.
 *
 * THEY AGE OUT ON READ. Homeroom deletes an upload no message took after a
 * day (src/services/upload-retention.js), so an entry older than
 * DRAFT_ATTACHMENT_MAX_AGE_MS is dropped rather than drawn as a chip whose
 * send could only fail.
 */
interface SavedDraftAttachment {
  attachment: MessageAttachment;
  savedAt: number;
}

/** A little under the 24-hour cleanup in src/services/upload-retention.js. */
export const DRAFT_ATTACHMENT_MAX_AGE_MS = 23 * 60 * 60 * 1000;

const draftAttachments = new Map<ComposerScope, SavedDraftAttachment[]>();

function draftAttachmentsKey(scope: ComposerScope): string {
  return `usernode:messages-draft-attachments:${scope}`;
}

/** Pure: the saved files a stored value names, and whether any entry was dropped. */
function readSavedAttachments(raw: string | null): { kept: SavedDraftAttachment[]; dropped: boolean } {
  if (!raw) return { kept: [], dropped: false };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { kept: [], dropped: false }; }
  if (!Array.isArray(parsed)) return { kept: [], dropped: false };
  const now = Date.now();
  const kept: SavedDraftAttachment[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const item = record.attachment;
    const savedAt = record.savedAt;
    if (!item || typeof item !== 'object') continue;
    const file = item as Record<string, unknown>;
    if (typeof file.id !== 'string' || !file.id) continue;
    if (typeof file.name !== 'string' || typeof file.url !== 'string') continue;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) continue;
    if (now - savedAt > DRAFT_ATTACHMENT_MAX_AGE_MS) continue;
    kept.push({
      attachment: {
        id: file.id,
        name: file.name,
        size: Number(file.size) || 0,
        contentType: typeof file.contentType === 'string' ? file.contentType : '',
        kind: typeof file.kind === 'string' ? file.kind : null,
        url: file.url,
        viewUrl: typeof file.viewUrl === 'string' ? file.viewUrl : null,
      },
      savedAt,
    });
  }
  return { kept, dropped: kept.length !== parsed.length };
}

function writeDraftAttachments(scope: ComposerScope, saved: SavedDraftAttachment[]): void {
  try {
    if (saved.length) localStorage.setItem(draftAttachmentsKey(scope), JSON.stringify(saved));
    else localStorage.removeItem(draftAttachmentsKey(scope));
  } catch { /* storage unavailable */ }
}

function savedAttachmentsFor(scope: ComposerScope): SavedDraftAttachment[] {
  const known = draftAttachments.get(scope);
  if (known) return known;
  let saved: SavedDraftAttachment[] = [];
  try {
    const raw = localStorage.getItem(draftAttachmentsKey(scope));
    const read = readSavedAttachments(raw);
    saved = read.kept;
    // The key is rewritten now, so an entry that has aged out is not read
    // again by the next open or another tab.
    if (read.dropped) writeDraftAttachments(scope, saved);
  } catch { return []; }
  draftAttachments.set(scope, saved);
  return saved;
}

export function draftAttachmentsFor(scope: ComposerScope): MessageAttachment[] {
  return savedAttachmentsFor(scope).map((entry) => entry.attachment);
}

/**
 * Save a composer's attached files. An attachment already saved keeps the
 * time it was first saved, so a re-save does not give it another day.
 * NOT published, for the reason setDraft is not.
 */
export function setDraftAttachments(scope: ComposerScope, items: MessageAttachment[]): void {
  const previous = new Map(savedAttachmentsFor(scope).map((entry) => [entry.attachment.id, entry.savedAt]));
  const now = Date.now();
  const saved = items.map((attachment) => ({ attachment, savedAt: previous.get(attachment.id) ?? now }));
  draftAttachments.set(scope, saved);
  writeDraftAttachments(scope, saved);
}

export function replyFor(scope: ComposerScope): ConversationMessage | null {
  return replyTargets.get(scope) || null;
}

export function setReply(scope: ComposerScope, message: ConversationMessage | null): void {
  if (message) replyTargets.set(scope, message);
  else replyTargets.delete(scope);
  publish({});
}

/**
 * One request, one story: the request thread a bot message belongs to in the
 * chat with Homeroom bot (a reply's root), or null: the main stream, and
 * any chat that keeps no threads (bot-shared.ts threadsAllowed).
 */
function botThreadOf(message: ConversationMessage): number | null {
  if (!message.sender.bot || !threadsAllowed(state.active) || state.active?.kind !== 'direct') return null;
  const root = validId(message.threadRootId) ? message.threadRootId as number : null;
  if (!root || state.route.threadRootId === root) return root;
  // 31 Oct 2026: a request's story thread from before is not drawn any more
  // (./request-page.ts), so what answers a moment from one, shown in the
  // main stream, is said there. A thread of the person's own keeps its own.
  const rootRow = findRow(root);
  if (rootRow) return requestPageFor(rootRow) ? null : root;
  return requestPageOf(message) ? null : root;
}

/**
 * Quote a bot message in the composer and put the caret there, for an
 * answer of one's own (Write my own, Change something, a `reply` button).
 * A message in a request's thread is quoted in that thread's composer, the
 * thread opened beside the chat first when it is not the one open.
 */
export function quoteInComposer(message: ConversationMessage, conversationId: number): void {
  const rootId = conversationId === state.route.conversationId ? botThreadOf(message) : null;
  setReply(scopeKey(conversationId, rootId), message);
  if (rootId && state.route.threadRootId !== rootId) openThread(rootId);
  if (typeof window === 'undefined') return;
  // The thread's composer is drawn once its pane is: look for it a few frames.
  const selector = rootId ? '.messages-reply-pane .messages-composer-input' : '.messages-composer-input';
  let tries = 10;
  const focus = () => {
    const input = document.querySelector<HTMLTextAreaElement>(selector);
    if (input) { input.focus({ preventScroll: true }); return; }
    tries -= 1;
    if (tries > 0) window.requestAnimationFrame(focus);
  };
  window.requestAnimationFrame(focus);
}

/**
 * #3624: answer the Homeroom bot's question with one of its suggested
 * answers. Sent as an ordinary message quoting the question, which is how
 * the server knows which request it answers; whatever the person had
 * typed, and any other reply they had staged, is left as it was.
 */
export async function answerBotQuestion(question: ConversationMessage, answer: string): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId || conversationId !== question.conversationId) return;
  // One request, one story: the answer goes in the thread the question is in.
  const rootId = botThreadOf(question);
  const scope = scopeKey(conversationId, rootId);
  const draft = draftFor(scope);
  const files = draftAttachmentsFor(scope);
  const staged = replyFor(scope);
  replyTargets.set(scope, question);
  const sending = send({ content: answer, threadRootId: rootId, anyThread: true });
  if (draft) setDraft(scope, draft);
  if (files.length) setDraftAttachments(scope, files);
  if (staged && staged.id !== question.id) setReply(scope, staged);
  await sending;
}

/**
 * B3: press one of a bot message's buttons (types.ts HomeroomBotAction).
 * A `server` one is decided once on the server (api.decideBotAction), which
 * updates the message on every device; `prompt` sends its words as the
 * person's own message, quoting nothing; `open` goes to its in-app address,
 * a project's app the way the shell opens one (bot-shared.ts openAppTarget).
 * Rejects when a `server` press was refused (a 409: decided already).
 * 4 Dec 2026 (one thread, every step): a `server` press answers what the
 * server decided (api.ts BotDecision), which a plan card's editor button
 * reads for the draft it started.
 */
export async function tapBotAction(message: ConversationMessage, action: HomeroomBotAction): Promise<api.BotDecision | void> {
  // #6632: Verify, under the bot's "I work for verified accounts": the
  // verify sheet with the bot's wording; Settings where there is no sheet.
  if (action.type === 'open' && action.id === 'verify_account') {
    const ask = (window as unknown as { UsernodeReact?: { verifyIdentity?: { askForBot?: (signals?: string[]) => Promise<boolean> } } })
      .UsernodeReact?.verifyIdentity?.askForBot;
    if (typeof ask === 'function') {
      const signals = (message.metadata?.homeroomBot as { signals?: string[] } | undefined)?.signals;
      void ask(Array.isArray(signals) ? signals : undefined);
      return;
    }
  }
  if (action.type === 'open') {
    openAppTarget(action.target);
    return;
  }
  if (action.type === 'prompt') {
    const conversationId = state.route.conversationId;
    if (!conversationId || conversationId !== message.conversationId) return;
    // In the chat with Homeroom bot, a button on a message in a request's
    // thread says its words in that thread.
    const rootId = botThreadOf(message);
    const scope = scopeKey(conversationId, rootId);
    const staged = replyFor(scope);
    // A `quote` prompt replies to the message it sits on, so it is about what
    // that message is about; any other is sent on its own. Either way a
    // reply they had staged is theirs again after.
    if (action.quote) setReply(scope, message);
    else if (staged) setReply(scope, null);
    const sending = send({ content: action.label, threadRootId: rootId, anyThread: true });
    if (action.quote || staged) setReply(scope, staged || null);
    await sending;
    return;
  }
  const actionId = message.metadata?.homeroomBot?.actionId;
  if (!actionId) throw new Error('This choice has nothing to decide');
  return api.decideBotAction(actionId, action.id);
}

function idempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * How long a send may go unanswered before it is given up (offline test,
 * finding 1). A network that connects but passes nothing never fails a
 * request: the POST waited for as long as the web view let it, a minute and
 * more, with the row looking sent. Its idempotency key makes giving up safe:
 * if the server did store it, sending it again returns that message.
 */
export const SEND_TIMEOUT_MS = 15_000;

/**
 * Whether the app takes itself to be offline: the browser's word, or the
 * shell's own probe of /health (../../lib/offline.ts), which also hears a
 * network that connects but passes nothing, and is what the offline banner
 * shows.
 */
function offlineNow(): boolean {
  return browserOffline() || isOffline();
}

/** A send the server never answered: it did not go, or went unanswered until SEND_TIMEOUT_MS. */
function unanswered(error: unknown): boolean {
  return !(error instanceof api.MessagesApiError);
}

/** A row drawn for an unconfirmed message in `next` state: faded on its way, a note when waiting or not sent. */
function rowIn(row: ConversationMessage, next: UnsentState): ConversationMessage {
  return { ...row, pending: next === 'sending', queued: next === 'queued', failed: next === 'failed' };
}

/** Keep an unconfirmed message on the device (./outbox.ts): one drawn on a row, written by somebody signed in. */
function keepOnDevice(key: string): void {
  const entry = unsent.get(key);
  if (!entry || !entry.drawn || !entry.viewer) return;
  messagesOutbox().save({
    key, viewer: entry.viewer, conversationId: entry.conversationId, payload: entry.payload,
    row: entry.row, after: entry.after, state: entry.state, savedAt: entry.savedAt,
  });
}

function forgetLocal(key: string): void {
  const entry = unsent.get(key);
  unsent.delete(key);
  if (entry?.drawn) messagesOutbox().drop(key);
}

/** The server has this message, as `messageId`. */
function confirmLocal(key: string, messageId: number): void {
  forgetLocal(key);
  sentKeys.set(messageId, key);
}

/** Move an unconfirmed message to `next`, on the device and on every row that draws it. */
function settleLocal(key: string, next: UnsentState): void {
  const entry = unsent.get(key);
  if (!entry) return;
  entry.state = next;
  entry.row = rowIn(entry.row, next);
  keepOnDevice(key);
  const paint = (item: ConversationMessage) => (item.clientKey === key && item.id < 0 ? rowIn(item, next) : item);
  const thread = state.thread;
  publish({
    messages: state.messages.map(paint),
    ...(thread ? { thread: { ...thread, messages: thread.messages.map(paint) } } : {}),
  });
}

function queuedCount(conversationId?: number): number {
  let count = 0;
  for (const entry of unsent.values()) {
    if (entry.state === 'queued' && (conversationId === undefined || entry.conversationId === conversationId)) count += 1;
  }
  return count;
}

export async function send(input: {
  content: string; attachmentIds?: string[]; object?: SharedObjectReference; attachments?: ConversationMessage['attachments']; threadRootId?: number | null;
  /**
   * Send into `threadRootId`'s thread even when it is not the one open: an
   * answer tapped on a moment the chat with Homeroom bot also shows in its
   * main stream goes in its request's thread (answerBotQuestion).
   */
  anyThread?: boolean;
}): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const open = !!input.threadRootId && state.thread?.rootId === input.threadRootId;
  const threadRootId = input.threadRootId && (open || (input.anyThread && validId(input.threadRootId))) ? input.threadRootId : null;
  const scope = scopeKey(conversationId, threadRootId);
  const content = input.content.slice(0, 8000);
  const reply = replyFor(scope);
  // 20 Nov 2026 (C, I): in a thread with Homeroom bot, what its column shows.
  const showing = threadRootId && state.active?.homeroomBot ? showingFor(threadRootId) : null;
  const pending: PendingSend = {
    content,
    attachmentIds: input.attachmentIds,
    object: input.object,
    replyToId: reply?.id,
    ...(threadRootId ? { threadRootId } : {}),
    idempotencyKey: idempotencyKey(),
    ...(showing ? { showing } : {}),
  };
  const drawn = !threadRootId || (open && !!state.thread);
  // OFFLINE, IT WAITS INSTEAD OF GOING (offline test, finding 1): when the
  // app says it has no connection, which a network passing nothing makes it
  // say once its probe has looked, and not only when the browser says so.
  // And behind anything of this conversation's already waiting, so the
  // messages arrive in the order they were written.
  const wait = drawn && (offlineNow() || queuedCount(conversationId) > 0) && queuedCount() < MAX_UNSENT;
  const optimistic: ConversationMessage = rowIn({
    id: -Date.now(),
    conversationId,
    sender: currentUser(),
    content,
    createdAt: new Date().toISOString(),
    reply: reply ? { id: reply.id, sender: reply.sender, content: reply.content } : null,
    // The files already uploaded draw with the row, so a file-only send is
    // not an empty line while it is in flight.
    reactions: [], attachments: input.attachments || [], objects: [], clientKey: pending.idempotencyKey,
    threadRootId,
  }, wait ? 'queued' : 'sending');
  unsent.set(pending.idempotencyKey, {
    conversationId, payload: pending, after: newestServerId(state.messages), row: optimistic,
    state: wait ? 'queued' : 'sending', drawn, viewer: currentUser().id, savedAt: Date.now(),
  });
  keepOnDevice(pending.idempotencyKey);
  setDraft(scope, '');
  setDraftAttachments(scope, []);
  setReply(scope, null);
  if (threadRootId && open && state.thread) {
    publish({ thread: { ...state.thread, messages: [...state.thread.messages, optimistic], error: null } });
  } else if (threadRootId) {
    // Into a thread that is not open: drawn in that thread once it lands,
    // and the row it answers says so meanwhile (its own pressed state).
  } else {
    publish({ messages: [...state.messages, optimistic], threadError: null, threadErrorStatus: null });
    // Sending from a linked window part-way back (#2387) goes to the present,
    // where the message lands — the way every messenger does it.
    if (state.nextAfter) jumpToPresent();
  }
  if (wait) {
    const offline = offlineNow();
    publish({ online: !offline, ...(offline ? { threadError: t('messages:store.error.queued') } : {}) });
    if (!offline) void flushQueued();
    return;
  }
  await deliver(conversationId, pending);
}

/** How a send settled: the server has it, it waits for a connection, it was not sent, or it is no longer there to settle. */
type Delivery = 'sent' | 'queued' | 'failed' | 'gone';

/**
 * Send a local row's payload and settle the row: the server's message in its
 * place (same client key, so it is updated rather than remounted), or the
 * row marked failed with its Retry. The row is found by client key, not by
 * its temporary id, because a refresh can have re-read the thread meanwhile.
 */
async function deliver(conversationId: number, pending: PendingSend): Promise<Delivery> {
  const key = pending.idempotencyKey;
  if (pending.threadRootId) return deliverToThread(conversationId, pending);
  try {
    const message = await api.sendMessage(conversationId, pending, { timeoutMs: SEND_TIMEOUT_MS });
    confirmLocal(key, message.id);
    if (state.route.conversationId === conversationId) {
      // The member-scoped WS event can win the race with this HTTP response
      // and refresh the real row into the thread first. Remove both the
      // local row and any already-present server id before the
      // authoritative POST response is inserted.
      const messages = state.messages
        .filter((item) => item.clientKey !== key && item.id !== message.id)
        .concat({ ...message, clientKey: key })
        .sort(transcriptOrder);
      publish({ messages });
    }
    await loadConversations(true);
    return 'sent';
  } catch (error) {
    if (isAwaitingAcceptance(error)) {
      // QA 2026-09-24 Q2: a send that cannot go through until the other
      // person accepts is not a failed row — a Retry there could never
      // succeed, and a reload dropped it. The words go back to the draft
      // (unless a new one has been started) and the conversation is re-read,
      // so the thread says who it is waiting for in place of the composer.
      forgetLocal(key);
      const scope = scopeKey(conversationId, null);
      if (!draftFor(scope) && pending.content) setDraft(scope, pending.content);
      publish({ messages: state.messages.filter((item) => item.clientKey !== key) });
      if (state.route.conversationId === conversationId) void loadThread(conversationId, true);
      return 'gone';
    }
    return settleFailed(key, error, t('messages:store.error.send'));
  }
}

/**
 * A send that did not go through. One the server answered is not sent, with
 * its Retry. One it never answered asks the shell's connectivity probe first
 * (offline test, finding 1: nothing else would have noticed a network that
 * passes nothing): when the connection is gone the message waits for it and
 * goes by itself when it is back, and when the connection is there it is not
 * sent, with its Retry. Either way it keeps its idempotency key, so nothing
 * that sends it again can post it twice.
 */
async function settleFailed(key: string, error: unknown, words: string): Promise<Delivery> {
  // A re-read already drew the server's copy (withLocalRows): it went, and
  // only its answer was lost.
  for (const claimed of sentKeys.values()) {
    if (claimed === key) { forgetLocal(key); return 'sent'; }
  }
  const network = unanswered(error);
  if (network && !offlineNow()) {
    try { await probe(); } catch { /* the state it leaves is the answer */ }
  }
  if (!unsent.has(key)) return 'gone';
  const offline = network && offlineNow();
  const queue = offline && queuedCount() < MAX_UNSENT;
  settleLocal(key, queue ? 'queued' : 'failed');
  // Plain words for a network that did not answer, never its exception's.
  publish({
    online: !offline,
    threadError: queue ? t('messages:store.error.queued') : network ? words : errorMessage(error, words),
  });
  return queue ? 'queued' : 'failed';
}

/**
 * A reply sent into the thread open beside the conversation (#2387). The
 * same optimistic row and idempotency key as a send into the conversation,
 * settled in the thread's own page; the conversation's transcript is then
 * re-read for the reply count on the message the thread hangs off.
 */
async function deliverToThread(conversationId: number, pending: PendingSend): Promise<Delivery> {
  const key = pending.idempotencyKey;
  const rootId = pending.threadRootId as number;
  try {
    const message = await api.sendMessage(conversationId, pending, { timeoutMs: SEND_TIMEOUT_MS });
    confirmLocal(key, message.id);
    const thread = state.thread;
    if (thread && thread.conversationId === conversationId && thread.rootId === rootId) {
      const messages = thread.messages
        .filter((item) => item.clientKey !== key && item.id !== message.id)
        .concat({ ...message, clientKey: key })
        .sort((a, b) => (a.id < 0 || b.id < 0 ? Number(a.id < 0) - Number(b.id < 0) : a.id - b.id));
      publish({ thread: { ...thread, messages } });
    }
    if (state.route.conversationId === conversationId) void loadThread(conversationId, true);
    return 'sent';
  } catch (error) {
    if (unsent.get(key)?.drawn === false) {
      // Sent into a thread that is not open (send `anyThread`): it has no
      // row of its own to fail on, so the conversation says it.
      forgetLocal(key);
      if (state.route.conversationId === conversationId) {
        publish({ threadError: errorMessage(error, t('messages:store.error.sendReply')) });
        throw error;
      }
      return 'gone';
    }
    const outcome = await settleFailed(key, error, t('messages:store.error.sendReply'));
    const thread = state.thread;
    if (outcome === 'failed' && thread && thread.rootId === rootId) {
      const words = t('messages:store.error.sendReply');
      publish({ thread: { ...thread, error: unanswered(error) ? words : errorMessage(error, words) } });
    }
    return outcome;
  }
}

/** Apply `fn` to the matching rows of the conversation AND of the open thread. */
function mapRows(fn: (item: ConversationMessage) => ConversationMessage): void {
  const thread = state.thread;
  publish({
    messages: state.messages.map(fn),
    ...(thread ? { thread: { ...thread, root: thread.root ? fn(thread.root) : null, messages: thread.messages.map(fn) } } : {}),
  });
}

/** Every row this store is drawing, wherever it is drawn. */
function findRow(messageId: number): ConversationMessage | undefined {
  return state.messages.find((item) => item.id === messageId)
    || (state.thread?.root?.id === messageId ? state.thread.root : undefined)
    || state.thread?.messages.find((item) => item.id === messageId);
}

/**
 * Send a failed row again, in place (#2907). Offline, it waits for the
 * connection instead, and the shell's probe looks again, since a Retry is
 * somebody saying the connection may be back.
 */
export async function retrySend(clientKey: string): Promise<void> {
  const entry = unsent.get(clientKey);
  if (!entry) return;
  publish({ threadError: null, threadErrorStatus: null });
  if (offlineNow()) {
    settleLocal(clientKey, 'queued');
    void probe().catch(() => {});
    return;
  }
  settleLocal(clientKey, 'sending');
  await deliver(entry.conversationId, entry.payload);
}

/** Drop a row the sender no longer wants to send: not sent, or waiting for a connection. */
export function discardFailed(clientKey: string): void {
  forgetLocal(clientKey);
  const keep = (item: ConversationMessage) => !(item.clientKey === clientKey && (item.failed || item.queued));
  const thread = state.thread;
  publish({
    messages: state.messages.filter(keep),
    ...(thread ? { thread: { ...thread, messages: thread.messages.filter(keep) } } : {}),
  });
}

let flushing: Promise<void> | null = null;
let flushAgain = false;

/**
 * Send what waited for a connection, oldest first, under the keys it was
 * written with. Run when the connection is back: the browser's `online`, the
 * shell's probe saying so (`usernode:offline-change`), the events socket
 * reopening (resync), and a reload that brought messages back. One run at a
 * time; a message queued while it runs is sent by the same run. A message
 * that finds the connection gone again stops it, and the rest wait with it.
 */
export function flushQueued(): Promise<void> {
  if (offlineNow()) return Promise.resolve();
  if (flushing) { flushAgain = true; return flushing; }
  if (!queuedCount()) return Promise.resolve();
  flushing = (async () => {
    publish({ online: true });
    do {
      flushAgain = false;
      for (const [key, entry] of [...unsent]) {
        if (entry.state !== 'queued' || unsent.get(key) !== entry) continue;
        if (offlineNow()) return;
        settleLocal(key, 'sending');
        if (await deliver(entry.conversationId, entry.payload) === 'queued') return;
      }
    } while (flushAgain && !offlineNow());
  })().finally(() => { flushing = null; });
  return flushing;
}

/**
 * The unconfirmed messages this account left on the device, back in their
 * conversations (offline test, finding 1): one that was waiting waits again,
 * and goes once the connection allows; one not sent keeps its Retry; one
 * that was on its way when the app closed waits too, since sending it again
 * under its key cannot post it twice. Once per account per document.
 */
let restoredFor = 0;
export async function restoreUnsent(): Promise<void> {
  const viewer = currentUser().id;
  if (!viewer || restoredFor === viewer) return;
  restoredFor = viewer;
  const records = await messagesOutbox().load(viewer);
  if (currentUser().id !== viewer || restoredFor !== viewer) return;
  let restored = 0;
  for (const record of records) {
    if (unsent.has(record.key)) continue;
    const next: UnsentState = record.state === 'failed' ? 'failed' : 'queued';
    unsent.set(record.key, {
      conversationId: record.conversationId, payload: record.payload, after: record.after,
      row: rowIn(record.row, next), state: next, drawn: true, viewer, savedAt: record.savedAt,
    });
    restored += 1;
  }
  if (!restored) return;
  drawLocalRows();
  void flushQueued();
}

/**
 * Put the open conversation's unsent rows on screen when they arrived after
 * its page did (a restore). A page still loading draws them itself
 * (withLocalRows, loadReplyThread).
 */
function drawLocalRows(): void {
  const conversationId = state.route.conversationId;
  if (!conversationId || state.loadingThread || state.active?.id !== conversationId) return;
  const shown = new Set(state.messages.map((item) => item.clientKey).filter(Boolean));
  const thread = state.thread;
  const threadShown = new Set((thread?.messages || []).map((item) => item.clientKey).filter(Boolean));
  const main: ConversationMessage[] = [];
  const replies: ConversationMessage[] = [];
  for (const [key, entry] of unsent) {
    if (entry.conversationId !== conversationId || !entry.drawn) continue;
    if (!entry.payload.threadRootId) { if (!shown.has(key)) main.push(entry.row); continue; }
    if (thread && !thread.loading && thread.conversationId === conversationId && thread.rootId === entry.payload.threadRootId
        && !threadShown.has(key)) replies.push(entry.row);
  }
  if (!main.length && !replies.length) return;
  publish({
    ...(main.length ? { messages: [...state.messages, ...main].sort(transcriptOrder) } : {}),
    ...(replies.length && thread ? { thread: { ...thread, messages: [...thread.messages, ...replies] } } : {}),
  });
}

/**
 * Forget every unconfirmed message, on screen and on the device: the session
 * is over (App._dropCachedSession, on sign-out or another account), and what
 * one account wrote is never left for the next.
 */
export function clearUnsent(): void {
  const keys = new Set(unsent.keys());
  unsent.clear();
  restoredFor = 0;
  messagesOutbox().clear();
  if (!keys.size) return;
  const keep = (item: ConversationMessage) => !(item.id < 0 && item.clientKey && keys.has(item.clientKey));
  const thread = state.thread;
  publish({
    messages: state.messages.filter(keep),
    ...(thread ? { thread: { ...thread, messages: thread.messages.filter(keep) } } : {}),
  });
}

export async function edit(messageId: number, content: string): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const message = await api.editMessage(conversationId, messageId, content.slice(0, 8000));
  // The server's copy of the edited row, keeping what the row already knew
  // that an edit response does not carry (its thread summary, its client key).
  mapRows((item) => item.id === message.id ? { ...item, ...message, thread: item.thread, clientKey: item.clientKey } : item);
}

/**
 * React to a message, or take the reaction back. It asks for the state the
 * tap means (on when the viewer has not reacted with it, off when they
 * have) rather than a flip, so it can be sent again safely.
 *
 * With no answer (offline, or a network that passes nothing: offline
 * follow-up, 2 Nov 2026) it is kept on the device and sent once the
 * connection is back (../../lib/action-outbox.ts), and drawn at once as if
 * it had gone. A refusal is the server's word, said under the row as before.
 */
export async function react(messageId: number, emoji: string): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const on = !(findRow(messageId)?.reactions || []).some((item) => item.emoji === emoji && item.reacted);
  const key = `reaction:${messageId}:${emoji}`;
  try {
    const reactions = await api.toggleReaction(conversationId, messageId, emoji, on);
    actionOutbox().drop(key);
    mapRows((item) => item.id === messageId ? { ...item, reactions } : item);
  } catch (error) {
    if (error instanceof api.MessagesApiError) throw error;
    const kept = await actionOutbox().queue({
      key, kind: 'reaction', url: api.reactionPath(conversationId, messageId), body: { emoji, on },
    }).catch(() => false);
    // Said in words: the browser's own text ("Load failed") is not a sentence.
    if (!kept) throw new Error(t('messages:row.error.reaction'));
    mapRows((item) => item.id === messageId ? { ...item, reactions: withReaction(item.reactions, emoji, on) } : item);
  }
}

/** `reactions` with the viewer's `emoji` on or off, as the server would draw it. */
export function withReaction(reactions: MessageReaction[], emoji: string, on: boolean): MessageReaction[] {
  const me = typeof window !== 'undefined' ? (window as { App?: { user?: { username?: string } } }).App?.user?.username || null : null;
  const at = reactions.findIndex((item) => item.emoji === emoji);
  if (at < 0) return on ? [...reactions, { emoji, count: 1, reacted: true, users: me ? [me] : [] }] : reactions;
  const current = reactions[at];
  if (current.reacted === on) return reactions;
  const count = Math.max(0, current.count + (on ? 1 : -1));
  if (!count) return reactions.filter((_, index) => index !== at);
  const others = (current.users || []).filter((name) => name !== me);
  const next = { ...current, count, reacted: on, users: on && me ? [...others, me] : others };
  return reactions.map((item, index) => (index === at ? next : item));
}

/**
 * A reaction kept while offline was answered (ACTION_OUTBOX_EVENT). Sent,
 * the row takes the server's reactions; refused (the message was deleted,
 * the viewer left), the conversation on screen is read again, which takes
 * the reaction drawn for it away.
 */
function reactionAnswered(detail: ActionOutcome | null | undefined): void {
  const record = detail?.record;
  if (!record || record.kind !== 'reaction') return;
  const messageId = Number(record.key.split(':')[1]);
  if (!Number.isSafeInteger(messageId) || messageId <= 0 || !findRow(messageId)) return;
  if (detail.outcome === 'sent') {
    const reactions = api.reactionsOf(detail.data);
    mapRows((item) => item.id === messageId ? { ...item, reactions } : item);
    return;
  }
  if (detail.outcome !== 'refused') return;
  const open = state.route.conversationId;
  if (open) void loadThread(open, true);
}

/**
 * Delete your own message (#2387). The row becomes the placeholder at once —
 * the server keeps the same placeholder — and comes back if it refuses.
 */
export async function deleteMessage(messageId: number): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const before = findRow(messageId);
  if (!before) return;
  const placeholder = (item: ConversationMessage): ConversationMessage => ({
    ...item, deleted: true, content: '', attachments: [], objects: [], reactions: [], editedAt: null, saved: false,
  });
  mapRows((item) => item.id === messageId ? placeholder(item) : item);
  try {
    const message = await api.deleteMessage(conversationId, messageId);
    if (message) mapRows((item) => item.id === messageId ? { ...placeholder(item), ...message, thread: item.thread } : item);
    void loadConversations(true);
  } catch (error) {
    mapRows((item) => item.id === messageId ? before : item);
    throw error;
  }
}

/**
 * Make a message and everything after it unread (#2387). The conversation's
 * row takes its count back, and it stays unread while it is open (unreadHold)
 * — on a phone the list comes back, the way a mail client leaves a message
 * you have just marked unread.
 */
export async function markUnread(messageId: number): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const { unreadCount } = await api.markUnread(conversationId, messageId);
  unreadHold = conversationId;
  publish({
    conversations: state.conversations.map((item) => item.id === conversationId ? { ...item, unreadCount } : item),
    // The "New" line moves to the message, as the reader asked: the first
    // unread is now the first message from somebody else at or after it.
    ...(unreadCount > 0 && state.route.conversationId === conversationId
      ? { unreadMark: { conversationId, lastReadId: messageId - 1, count: unreadCount } }
      : {}),
  });
  void loadConversations(true);
  // Not from a community's page (#3494): there is no list there to return to.
  if (isMobile() && !state.route.embedded) open(null);
}

/** The address a message link opens (#2387): the conversation, scrolled to it. */
export function messageAddress(conversationId: number, messageId: number): string {
  return `#messages/${conversationId}/m/${messageId}`;
}

/** The address of a reply thread beside its conversation (#2387). */
export function threadAddress(conversationId: number, rootId: number): string {
  return `#messages/${conversationId}/thread/${rootId}`;
}

/** The open conversation's own stream as loaded: none for the chat with Homeroom bot, which reads its threads only. */
export function loadedMessages(): readonly ConversationMessage[] {
  return state.messages;
}

/**
 * 31 Oct 2026: in the chat with Homeroom bot, the page a thread off `root`
 * stands for, when it is a request's story rather than a thread of the
 * person's own (./request-page.ts). Null anywhere else.
 */
function requestPageFor(root: ConversationMessage | null | undefined): RequestPage | null {
  if (!root || state.active?.kind !== 'direct' || !threadsAllowed(state.active)) return null;
  return requestPageOf(root);
}

/** Open the thread that hangs off a message of the open conversation. */
export function openThread(rootId: number): void {
  const conversationId = state.route.conversationId;
  if (typeof window === 'undefined' || !conversationId || !validId(rootId)) return;
  // A request's story opens on the request's page, never as a thread here.
  const page = requestPageFor(findRow(rootId));
  if (page) { openRequestPage(page); return; }
  // #3494: in its community's page the thread opens beside the room there,
  // with no address of its own: the page's address is the page's.
  if (state.route.embedded) {
    if (state.route.threadRootId !== rootId) publish({ thread: null, route: { ...state.route, threadRootId: rootId } });
    return;
  }
  const target = threadAddress(conversationId, rootId);
  if (window.location.hash === target) route(conversationId, null, { threadRootId: rootId });
  else window.location.hash = target;
}

/**
 * #3701: is a reply thread open beside `conversationId`'s room in its
 * community's page (#general on Homeroom's)? The Communities tab pressed
 * while it is lit closes it before it goes any higher
 * (features/workshop/tab-ladder.ts).
 */
export function embeddedThreadOpen(conversationId: number): boolean {
  return !!state.route.embedded && state.route.conversationId === conversationId && !!state.route.threadRootId;
}

/** Close the thread beside the conversation, keeping the conversation open. */
export function closeThread(): void {
  const conversationId = state.route.conversationId;
  replyThreadRequest += 1;
  publish({ thread: null, route: { ...state.route, threadRootId: null } });
  if (typeof window === 'undefined' || !conversationId || state.route.embedded) return;
  const target = `#messages/${conversationId}`;
  if (window.location.hash !== target) {
    try { history.replaceState(null, '', target); } catch { window.location.hash = target; }
  }
}

/**
 * The sender's unconfirmed replies in a thread, from `unsent` as
 * withLocalRows draws a conversation's (offline test, finding 1): a thread
 * opened again starts empty. One still on its way gives way to the server's
 * copy of the same words in `page`; one waiting or not sent is not there.
 */
function localReplies(conversationId: number, rootId: number, page: ConversationMessage[]): ConversationMessage[] {
  const claimed = new Set(sentKeys.values());
  return [...unsent].filter(([key, entry]) => entry.conversationId === conversationId && entry.drawn
    && entry.payload.threadRootId === rootId && !claimed.has(key)
    && !(entry.state === 'sending' && page.some((row) => row.sender.id === entry.row.sender.id && row.content === entry.row.content)))
    .map(([, entry]) => entry.row);
}

/**
 * A reply thread's page (#2387): the message it hangs off and its replies.
 * Its own request counter, so a slow thread cannot paint over the next one.
 */
export async function loadReplyThread(conversationId: number, rootId: number, force = false): Promise<void> {
  if (!validId(conversationId) || !validId(rootId)) return;
  const current = state.thread;
  const same = current && current.conversationId === conversationId && current.rootId === rootId;
  if (same && !force && current.messages.length && !current.error) return;
  const request = ++replyThreadRequest;
  publish({
    thread: same && current
      ? { ...current, loading: true, error: null, errorStatus: null, errorOffline: false }
      : { conversationId, rootId, root: findRow(rootId) || null, messages: [], loading: true, error: null, errorStatus: null, nextBefore: null, discussion: null },
  });
  try {
    // Forced: a re-read after a change, from the server (see loadThread).
    const page = await api.listThread(conversationId, rootId, null, { fresh: force });
    if (request !== replyThreadRequest || state.route.threadRootId !== rootId) return;
    if (page.root?.id && page.root.id !== rootId) {
      // In its community's page the thread has no address of its own
      // (#3653): it moves to its canonical root in place.
      if (state.route.embedded) {
        publish({ thread: null, route: { ...state.route, threadRootId: page.root.id } });
        void loadReplyThread(conversationId, page.root.id);
        return;
      }
      openAddress(threadAddress(conversationId, page.root.id));
      return;
    }
    const local = localReplies(conversationId, rootId, page.messages);
    const known = page.messages.map((item) => {
      const key = sentKeys.get(item.id);
      return key ? { ...item, clientKey: key } : item;
    });
    // A link to a request's story from before (a bookmark, a notification)
    // lands on the request's page: the thread is not drawn.
    const story = requestPageFor(page.root || findRow(rootId));
    if (story) {
      closeThread();
      openRequestPage(story);
      return;
    }
    noAnswerLooked = false;
    publish({
      thread: {
        conversationId, rootId, root: page.root || findRow(rootId) || null,
        messages: [...known.sort((a, b) => a.id - b.id), ...local],
        loading: false, error: null, errorStatus: null, nextBefore: page.nextBefore,
        // #5219: the request's public discussion behind a bot-card thread, merged in by the pane.
        discussion: page.discussion,
        // B19 follow-up: where it opens, taken once, before the open reads it.
        firstUnreadId: same && current && current.firstUnreadId !== undefined ? current.firstUnreadId : page.firstUnreadId,
      },
    });
    applyPendingQuote();
    // #6674: the thread was opened while Homeroom bot works in it: ask now
    // rather than wait for its next renewal.
    if (state.active?.peer?.bot) void seedBotWorking(conversationId, rootId);
    // 14 Nov 2026: in the chat with Homeroom bot a thread's first message is
    // unread like any reply (the bot's hello, with nothing under it yet:
    // services/private-threads.js THREAD_UNREAD_WHERE), so a thread nobody
    // has replied in is read up to it. Opening the hello left its row's new
    // mark and the tab's badge standing for good. Only there: anywhere else
    // a thread's first message is the main stream's, and reading up to it
    // would move the conversation's own cursor.
    const first = state.route.threadsOnly && state.route.conversationId === conversationId ? rootId : 0;
    const newest = known.reduce((top, item) => Math.max(top, item.id), first);
    if (newest) {
      readWhenThere(`thread:${conversationId}:${rootId}`, conversationId, () => {
        // The newest reply drawn when they are back, in the thread still open.
        if (state.thread?.conversationId !== conversationId || state.thread.rootId !== rootId) return;
        const now = state.thread.messages.reduce((top, item) => Math.max(top, item.id), first);
        if (now > 0) void markThreadRead(conversationId, rootId, now);
      });
    }
  } catch (error) {
    if (request !== replyThreadRequest) return;
    const thread = state.thread;
    // A refusal (401, 403, 404) is an answer; anything else with no answer is
    // a connection or server failure that Try again, or a connection coming
    // back, can change (7 Dec 2026).
    const errorStatus = error instanceof api.MessagesApiError ? error.status : null;
    // 10 Dec 2026: no answer at all says so, as the conversation's own read
    // does (unreachableThread), rather than blaming the thread; it is read
    // again when the connection is back (readUnansweredAgain).
    const noAnswer = unreachable(error);
    publish({
      thread: thread ? {
        ...thread, loading: false, errorStatus, errorOffline: noAnswer,
        error: noAnswer ? t('messages:store.error.unreachableReplies') : errorMessage(error, t('messages:store.error.loadReplies')),
      } : null,
    });
    if (noAnswer) lookAgainSoon();
  }
}

/**
 * The thread's earlier replies. #6148: read as the reader scrolls up to the
 * top of the replies, one page at a time. Resolves `true` when a page was
 * read (or there was nothing to read), `false` only when the request failed.
 * A failed page leaves the replies drawn as they are, with no error in their
 * place: the pane offers "Load earlier replies" back as the retry, as a
 * conversation's top does (#5019).
 */
export async function loadOlderReplies(beforeDraw?: () => void): Promise<boolean> {
  const thread = state.thread;
  if (!thread || !thread.nextBefore || thread.loading) return true;
  publish({ thread: { ...thread, loading: true } });
  try {
    const page = await api.listThread(thread.conversationId, thread.rootId, thread.nextBefore);
    const now = state.thread;
    if (!now || now.rootId !== thread.rootId) return true;
    const known = new Set(now.messages.map((item) => item.id));
    beforeDraw?.();
    publish({
      thread: {
        ...now,
        loading: false,
        messages: [...page.messages.filter((item) => !known.has(item.id)), ...now.messages].sort((a, b) => (a.id < 0 || b.id < 0 ? Number(a.id < 0) - Number(b.id < 0) : a.id - b.id)),
        nextBefore: page.nextBefore,
      },
    });
    return true;
  } catch {
    const now = state.thread;
    if (!now || now.rootId !== thread.rootId) return true;
    publish({ thread: { ...now, loading: false } });
    return false;
  }
}

/** #2387: fold the list pane away on a desktop, or bring it back. Remembered per device. */
export function setListCollapsed(collapsed: boolean): void {
  if (state.listCollapsed === collapsed) return;
  try { localStorage.setItem('usernode:messages-list-collapsed', collapsed ? '1' : '0'); } catch { /* storage unavailable */ }
  publish({ listCollapsed: collapsed });
}

/** #2967: show or hide the channels outside Your apps. Remembered per device. */
export function setShowMoreChannels(show: boolean): void {
  if (state.showMoreChannels === show) return;
  try { localStorage.setItem('usernode:messages-more-channels', show ? '1' : '0'); } catch { /* storage unavailable */ }
  publish({ showMoreChannels: show });
}

/**
 * Toggle the viewer's save on one message.
 *
 * OPTIMISTIC, and for the reason app group chat's toggle is (see
 * GroupChat.toggleBookmark): a save is a personal, instantly reversible act,
 * and a spinner on a bookmark reads as breakage. The flip is published first
 * and reverted if the server refuses, so the button never sits in a state the
 * server disagrees with — and the error is rethrown so the row can say so.
 *
 * The drawer's pinned "Saved" section is fed by the notifications payload, so
 * it only learns about this through a refresh. Notifications is published on
 * `window` by the React bundle; guard for the harnesses where it is absent.
 */
export async function toggleSaved(messageId: number): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const current = findRow(messageId);
  if (!current) return;
  const next = !current.saved;
  const paint = (saved: boolean) => mapRows((item) => item.id === messageId ? { ...item, saved } : item);
  paint(next);
  try {
    await api.setMessageSaved(conversationId, messageId, next);
    const host = window as unknown as { Notifications?: { refresh?: () => void } };
    host.Notifications?.refresh?.();
  } catch (err) {
    paint(!next);
    throw err;
  }
}

/**
 * A reply thread read up to its newest reply (#2387). The server clears that
 * thread's alerts — a reply, a mention in it — and leaves the conversation's
 * own read position alone: thread and main-stream ids interleave. The bell
 * clears the same rows here, and only those.
 */
const threadReadUpTo = new Map<string, number>();

async function markThreadRead(conversationId: number, rootId: number, replyId: number): Promise<void> {
  // Once per new reply: a refresh for a reaction reads nothing new.
  const key = `${conversationId}:${rootId}`;
  if ((threadReadUpTo.get(key) || 0) >= replyId) return;
  threadReadUpTo.set(key, replyId);
  if (typeof window !== 'undefined') window.Notifications?.markConversationThreadRead?.(conversationId, rootId);
  try { await api.markRead(conversationId, replyId); } catch { /* the next open reads it again */ }
}

/**
 * A MESSAGE IS READ WHEN SOMEBODY IS THERE TO READ IT (5 October, Page
 * Turners). A conversation open on screen used to be read up to its newest
 * message the moment one landed, whoever was looking: a background tab, an
 * app whose socket outlived the screen, a phone left on the table. Alex
 * approved his first version from his chat with Homeroom bot and put the
 * phone down; "Page Turners is live" landed in that open chat four minutes
 * later and was read on the spot, which cleared its bell row and the
 * Messages badge (both read off the same cursor,
 * services/conversations.js markRead) before he ever looked.
 *
 * Now a read waits while the page is hidden or nobody has touched it for
 * PRESENCE_MS, and happens when they are back: their next touch, key,
 * scroll or return to the page (initializeMessagesStore), if that
 * conversation is still on screen and not marked unread. Opening a
 * conversation is touching the page, so an open still reads at once; a
 * conversation left before they came back stays unread, as it should.
 */
const PRESENCE_MS = 2 * 60 * 1000;
let lastPresence = Date.now();
const heldReads = new Map<string, { conversationId: number; read: () => void }>();

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function someoneThere(): boolean {
  return !pageHidden() && Date.now() - lastPresence < PRESENCE_MS;
}

/** Run `read` now if somebody is there, or when they are back (notePresence). The newest wins per `key`. */
function readWhenThere(key: string, conversationId: number, read: () => void): void {
  if (someoneThere()) {
    heldReads.delete(key);
    read();
    return;
  }
  heldReads.set(key, { conversationId, read });
}

/** The open conversation read up to its newest message drawn, then. */
function readMainWhenThere(conversationId: number): void {
  readWhenThere(`main:${conversationId}`, conversationId, () => {
    if (state.route.conversationId !== conversationId || state.nextAfter) return;
    const last = newestMainId(state.messages);
    if (last) void markRead(last);
  });
}

/**
 * Somebody used the page (or came back to it): reads that waited for them
 * happen now, for the conversation still on screen.
 */
export function notePresence(): void {
  if (pageHidden()) return;
  lastPresence = Date.now();
  if (!heldReads.size) return;
  const held = [...heldReads.values()];
  heldReads.clear();
  for (const item of held) {
    if (onScreen(item.conversationId) && unreadHold !== item.conversationId) item.read();
  }
}

export async function markRead(messageId: number): Promise<void> {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const items = state.conversations.map((item) => item.id === conversationId ? { ...item, unreadCount: 0 } : item);
  publish({ conversations: items });
  notifyConversationRead(conversationId);
  try { await api.markRead(conversationId, messageId); } catch { /* next open reconciles */ }
}

function eventConversationId(event: ConversationEvent): number | null {
  return api.strictId(event.conversationId ?? event.conversation_id);
}

/** Is this conversation's thread drawn — on this screen, or in its community's page (#3494)? */
function onScreen(conversationId: number): boolean {
  return showing() && state.route.conversationId === conversationId;
}

/** Is anything of this store's on screen: the Messages screen, or a room embedded in its community's page? */
function showing(): boolean {
  return state.route.open || !!state.route.embedded;
}

/**
 * Re-read everything this store draws, from the server (#3705): the inbox
 * and, when one is on screen, the conversation and the thread open beside it.
 *
 * Two callers, both of which used to stop at the inbox. A reconnect of the
 * events socket (App.resyncCurrentView): a message that arrived while it was
 * down — a phone locked, a network handed over — had its event dropped, and
 * the conversation open in front of the reader never read it. And the service
 * worker's late-answer correction (App.refreshActiveScreen): a conversation
 * opened on a slow link is drawn from the worker's offline copy after a
 * second, and the worker's word that the server has since said otherwise had
 * nothing on this screen listening to it.
 *
 * #8 (WP3): and, in the Homeroom bot's DM, its activity tray and cards
 * (./bot-work.tsx, ./bot-activity-store.ts): their reads are the worker's to
 * correct too, and the header's status line read from a stale copy said
 * "Working on…" for work long done. Through the window event both already
 * re-read on, fresh: this module cannot import them, since the cards' store
 * imports this one.
 *
 * A reconnect is the connection back, too: what waited for it goes now
 * (flushQueued, which does nothing while the app is offline).
 */
export async function resync(): Promise<void> {
  void flushQueued();
  void loadAppDiscussions();
  // The saved drafts on screen in the chat with Homeroom bot (./bot-drafts.ts).
  resyncBotDrafts();
  const reads = [loadConversations(true)];
  const conversationId = state.route.conversationId;
  if (conversationId && onScreen(conversationId)) {
    reads.push(loadThread(conversationId, true));
    // #6674: a reconnect is a return to the page: what Homeroom bot is doing
    // now is read rather than waited for (loadThread asks the main scope).
    seedBotWorkingOnScreen();
    const rootId = state.route.threadRootId;
    if (rootId && state.thread?.rootId === rootId) reads.push(loadReplyThread(conversationId, rootId, true));
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent(WORK_CHANGED_EVENT));
  }
  await Promise.all(reads);
}

export function handleEvent(raw: ConversationEvent): void {
  const event = raw || { type: '' };
  const conversationId = eventConversationId(event);
  if (!conversationId) return;
  switch (event.type) {
    case 'conversation_message_created':
    case 'conversation_message_updated': {
      // Realtime deliberately carries ids only: hydrated messages and shared
      // object cards must be resolved under this viewer's REST permissions.
      // A reply inside a thread (#2387) re-reads that thread when it is the
      // one open, and the conversation either way — the reply count on the
      // message the thread hangs off is the conversation's to draw.
      const rootId = api.strictId(event.threadRootId ?? event.thread_root_id);
      if (onScreen(conversationId)) {
        const load = loadThread(conversationId, true);
        // The open thread's own read, when the message is in it: a stop
        // typed there holds its line until that read has drawn it too.
        const threadLoad = rootId && state.thread?.rootId === rootId
          ? loadReplyThread(conversationId, rootId, true) : null;
        if (event.type === 'conversation_message_created') {
          landing.set(conversationId, (landing.get(conversationId) || 0) + 1);
          const landed = () => {
            const left = (landing.get(conversationId) || 1) - 1;
            if (left > 0) { landing.set(conversationId, left); return; }
            landing.delete(conversationId);
            releaseHeldTyping(conversationId);
          };
          void Promise.all([load, threadLoad]).then(landed, landed);
        }
      }
      void loadConversations(true);
      break;
    }
    case 'conversation_reaction_updated': {
      const messageId = api.strictId(event.messageId ?? event.message_id);
      if (!messageId) break;
      // Like message create/edit, reaction realtime is intentionally id-only.
      // Rehydrate under this viewer's current membership/block permissions.
      if (onScreen(conversationId)) {
        void loadThread(conversationId, true);
        // A reply in the open thread pane (#2387), or its first message.
        const thread = state.thread;
        if (thread && thread.conversationId === conversationId
            && (thread.rootId === messageId || thread.messages.some((item) => item.id === messageId))) {
          void loadReplyThread(conversationId, thread.rootId, true);
        }
      }
      break;
    }
    case 'conversation_drafts_changed':
      // Another tab or device of the viewer's saved, sent or deleted a draft
      // in their chat with Homeroom bot: the list on screen there is read
      // again (./bot-drafts.ts). The event carries no words.
      botDraftsChanged(event);
      break;
    case 'conversation_read': {
      // The event goes to every member, and the list holds only the viewer's
      // own cursor and unread count (services/conversations.js
      // serializeConversation): somebody else's read moves nothing in it, so
      // it is not read again for one (#6591; in a busy group that was a whole
      // list read for every member each time anyone caught up). An event that
      // names no reader is read as before.
      const reader = api.strictId(event.userId ?? event.user_id);
      const mine = reader === currentUser().id;
      if (mine || !reader) void loadConversations(true);
      // The reader's OWN other tabs, and only those: someone else reaching
      // the end of the thread has cleared nothing of this viewer's.
      // …and not when the reader marked it UNREAD (#2387): that moved the
      // cursor back, and nothing in the bell was read by it.
      if (mine && event.unread !== true) {
        // A thread read clears that thread's alerts only (#2387).
        const threadRoot = api.strictId(event.threadRootId ?? event.thread_root_id);
        if (threadRoot) window.Notifications?.markConversationThreadRead?.(conversationId, threadRoot);
        else notifyConversationRead(conversationId);
      }
      break;
    }
    case 'conversation_membership_changed':
      void loadConversations(true);
      if (state.route.conversationId === conversationId) {
        // A removal, departure, or either-side block can make the active
        // conversation 404. Treat that as revocation: discard retained local
        // content and return to the list instead of showing a stale thread.
        void refreshActiveAfterMembershipChange(conversationId);
      }
      break;
    case 'conversation_typing': {
      const userId = api.strictId(event.userId ?? event.user_id);
      // The wire event carries no profile data. Resolve the active member
      // locally so a typing event cannot smuggle a stale/unauthorized name.
      const typist = state.active?.id === conversationId
        ? state.active.members.find((member) => member.id === userId && member.status === 'member') || null
        : null;
      const username = typist?.username || '';
      // B5: the bot types as its name, "Homeroom bot is typing…".
      const botPeer = state.active?.id === conversationId && state.active.peer?.bot && state.active.peer.id === userId
        ? state.active.peer.displayName || '' : '';
      if (!userId || userId === currentUser().id || !username) break;
      // Where they type: the main stream, or the thread the event names.
      const scope = scopeKey(conversationId, api.strictId(event.threadRootId ?? event.thread_root_id) || null);
      // #6674: a live event is newer than any answer a status read started
      // before it can bring, and it says where the bot is now: a card held
      // for the background is no longer held.
      botWorkingGeneration.set(scope, (botWorkingGeneration.get(scope) || 0) + 1);
      staleBotTyping.delete(scope);
      const current = state.typing[scope] || [];
      const expiryKey = `${scope}:${userId}`;
      const existingExpiry = typingExpiry.get(expiryKey);
      if (existingExpiry && typeof window !== 'undefined') window.clearTimeout(existingExpiry);
      typingExpiry.delete(expiryKey);
      heldTyping.delete(expiryKey);
      const shown = botPeer || username;
      const isShown = current.some((entry) => entry.name === shown);
      // #4220: a stop while the message it typed is still being read keeps
      // the line until that read publishes (releaseHeldTyping), or the cap.
      if (event.typing === false && landing.get(conversationId) && isShown && typeof window !== 'undefined') {
        heldTyping.set(expiryKey, { conversationId, scope, shown });
        typingExpiry.set(expiryKey, window.setTimeout(() => {
          typingExpiry.delete(expiryKey);
          heldTyping.delete(expiryKey);
          dropTyping(scope, shown);
        }, TYPING_HOLD_MS));
        break;
      }
      const holdersKey = `${scope}:${shown}`;
      let next: Typist[];
      if (event.typing === false) {
        // The word leaves the line, and with it everybody typing under it.
        typingHolders.delete(holdersKey);
        next = current.filter((entry) => entry.name !== shown);
      } else {
        const holders = typingHolders.get(holdersKey) || new Map<number, boolean>();
        holders.set(userId, !botPeer && !!typist?.unnamed);
        typingHolders.set(holdersKey, holders);
        // The stand-in only while every holder is nameless: a real account under the same word is named.
        // 1 Nov 2026: the bot, with what it says it is doing (its card's words);
        // nobody else's event carries that.
        const prior = current.find((each) => each.name === shown);
        const entry: Typist = botPeer
          ? botTypist(prior?.bot ? prior : undefined, shown, botDoingOf(event.doing), api.strictId(event.answering) || null)
          : { name: shown, unnamed: [...holders.values()].every(Boolean) };
        next = isShown ? current.map((each) => (each.name === shown ? entry : each)) : [...current, entry];
      }
      publish({ typing: { ...state.typing, [scope]: next } });
      if (event.typing !== false && typeof window !== 'undefined') {
        typingExpiry.set(expiryKey, window.setTimeout(() => {
          typingExpiry.delete(expiryKey);
          // #6674: a page in the background expires the card while its
          // reader is away. The bot's card is held instead, and coming back
          // asks what the bot is doing now (seedBotWorking); a person's
          // typing line still leaves as it always did.
          if (botPeer && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            staleBotTyping.add(scope);
            return;
          }
          staleBotTyping.delete(scope);
          dropTyping(scope, shown);
        }, 6000));
      }
      break;
    }
  }
}

function dropTyping(scope: ComposerScope, shown: string): void {
  const now = state.typing[scope] || [];
  const next = now.filter((entry) => entry.name !== shown);
  if (next.length === now.length) return;
  typingHolders.delete(`${scope}:${shown}`);
  publish({ typing: { ...state.typing, [scope]: next } });
}

/** #4220: the message the held names were typing has been drawn. */
function releaseHeldTyping(conversationId: number): void {
  for (const [key, held] of [...heldTyping]) {
    if (held.conversationId !== conversationId) continue;
    heldTyping.delete(key);
    const timer = typingExpiry.get(key);
    if (timer && typeof window !== 'undefined') window.clearTimeout(timer);
    typingExpiry.delete(key);
    dropTyping(held.scope, held.shown);
  }
}

/**
 * #6674: ask the server what Homeroom bot is doing in the place on screen,
 * and feed the answer through the typing event's own path. A returning page
 * (from another app, a locked phone, a reconnect) draws the bot's working
 * card at once instead of waiting for the next renewal of its ephemeral
 * typing event, which took five to ten seconds.
 *
 * A live event for the same place that arrives while the read is in flight
 * is newer news and wins; a failed read leaves the card the reader last saw
 * on its ordinary expiry.
 */
export async function seedBotWorking(conversationId: number, threadRootId: number | null = null): Promise<void> {
  if (!validId(conversationId)) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const active = state.active;
  if (!active || active.id !== conversationId || !active.peer?.bot) return;
  const scope = scopeKey(conversationId, threadRootId);
  const generation = (botWorkingGeneration.get(scope) || 0) + 1;
  botWorkingGeneration.set(scope, generation);
  let working: api.BotWorking;
  try {
    working = await api.getBotWorking(conversationId, threadRootId);
  } catch {
    expireHeldBotTyping(scope);
    return;
  }
  if (botWorkingGeneration.get(scope) !== generation) return;
  if (state.route.conversationId !== conversationId) return;
  const botId = working.botId || (active.peer?.bot ? active.peer.id : 0);
  if (!botId) return;
  staleBotTyping.delete(scope);
  // A synthetic typing event: renewal, the 6s expiry and #4220's hold of the
  // card while the bot's message is being read behave exactly as live ones.
  handleEvent({
    type: 'conversation_typing',
    conversationId,
    userId: botId,
    typing: working.typing,
    ...(threadRootId ? { threadRootId } : {}),
    ...(working.typing && working.doing ? { doing: working.doing } : {}),
    ...(working.typing && working.answering ? { answering: working.answering } : {}),
  });
}

/** #6674: the status read failed, so a card held for the background goes on its ordinary expiry. */
function expireHeldBotTyping(scope: ComposerScope): void {
  if (!staleBotTyping.delete(scope)) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (typeof window === 'undefined') return;
  const bot = (state.typing[scope] || []).find((entry) => entry.bot);
  if (!bot) return;
  const expiryKey = `${scope}:${api.strictId(state.active?.peer?.id) || 0}`;
  const existing = typingExpiry.get(expiryKey);
  if (existing) window.clearTimeout(existing);
  typingExpiry.set(expiryKey, window.setTimeout(() => {
    typingExpiry.delete(expiryKey);
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      staleBotTyping.add(scope);
      return;
    }
    dropTyping(scope, bot.name);
  }, 6000));
}

/** #6674: seed the scope on screen, when it is the chat with Homeroom bot. */
function seedBotWorkingOnScreen(): void {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  if (!state.active || state.active.id !== conversationId || !state.active.peer?.bot) return;
  void seedBotWorking(conversationId, state.route.threadRootId || null);
}

/** The names on a conversation's typing line, or a thread's in it, in the order they came. */
export function typingUsers(conversationId: number, threadRootId: number | null = null): Typist[] {
  return state.typing[scopeKey(conversationId, threadRootId)] || [];
}

/** That the viewer is typing, or stopped, in the open conversation, or in a thread of it (`threadRootId`). */
export function notifyTyping(typing: boolean, threadRootId: number | null = null): void {
  const conversationId = state.route.conversationId;
  if (!conversationId) return;
  const scope = scopeKey(conversationId, threadRootId);
  const now = Date.now();
  if (typing && now - (typingSentAt.get(scope) || 0) < 1800) return;
  // "Stopped typing" is only news after "typing" was sent. The composer
  // says it on blur and on unmount, and its unmount for one conversation
  // runs after the route has already moved to the next one — so without
  // this a hop between threads pinged a conversation nobody had typed in,
  // which the demo routes answer with a 404 and the check harness counts
  // as a console error.
  if (!typing && !typingSentAt.get(scope)) return;
  typingSentAt.set(scope, typing ? now : 0);
  void api.setTyping(conversationId, typing, threadRootId).catch(() => { /* ephemeral */ });
}

export async function share(reference?: SharedObjectReference): Promise<void> {
  if (typeof window === 'undefined') return;
  const conversationId = state.route.conversationId;
  pendingShare = reference || null;
  open(conversationId || null);
  // With a current destination the mounted composer consumes this event
  // synchronously. On the bare list, retain pendingShare until selecting or
  // creating a conversation changes the composer route to a nonzero id.
  if (conversationId) {
    window.dispatchEvent(new CustomEvent('usernode:messages-share', { detail: pendingShare }));
  }
}

/**
 * #3660: a card posted straight into a conversation from outside it — the
 * Share to… dialog (./share-to-dialog.tsx) — with the sharer's note as its
 * words. Not `send()`, which writes into whichever conversation is open:
 * this one names its destination. The server checks the sharer can see the
 * card, and each reader's view of it, exactly as for a card shared from the
 * composer. When that conversation is the one on screen the message is
 * drawn at once, as the composer's own send draws it; either way the inbox
 * is re-read so the conversation moves to the top.
 */
export async function shareToConversation(conversationId: number, object: SharedObjectReference, note = ''): Promise<void> {
  if (!validId(conversationId)) throw new Error(t('messages:store.error.chooseConversation'));
  // Bounded like the composer's sends: the dialog says it failed rather than waiting on a dead network.
  const message = await api.sendMessage(conversationId, {
    content: note.trim().slice(0, 8000),
    object,
    idempotencyKey: idempotencyKey(),
  }, { timeoutMs: SEND_TIMEOUT_MS });
  if (state.route.conversationId === conversationId && message.id > 0) {
    publish({
      messages: state.messages
        .filter((item) => item.id !== message.id)
        .concat(message)
        .sort(transcriptOrder),
    });
  }
  await loadConversations(true);
}

export function takePendingShare(): SharedObjectReference | null | undefined {
  const value = pendingShare;
  pendingShare = undefined;
  return value;
}

/**
 * Repaint one message's save state from OUTSIDE this feature.
 *
 * The notifications drawer can unsave a message from its pinned section, and
 * when that conversation happens to be open the star behind it must stop being
 * filled. This is the Messages twin of GroupChat._paintBookmark, and it works
 * the same way: it writes the MODEL and lets the component re-render, rather
 * than reaching for the button — the row is React's, and a direct DOM write
 * would be a second author that the next publish silently reverted.
 *
 * A no-op when that message is not on screen, which is the common case.
 */
function paintSaved(messageId: number, saved: boolean): void {
  if (!state.messages.some((item) => item.id === messageId)) return;
  publish({
    messages: state.messages.map((item) => (
      item.id === messageId ? { ...item, saved } : item
    )),
  });
}

export const messagesController = {
  open,
  // B8: a door that says "ask Homeroom bot" (app-view.js's): the thread it
  // is about, or a new chat set to its project (14 Nov 2026: no Main Chat).
  openBot: (reference?: BotDoorReference | null) => { void openBot(reference); },
  // 16 Oct 2026: a request's page's See progress: its plan's thread, else the request's page.
  openBotRequest: (slug: string, number: number) => { void openBotRequest(slug, number); },
  // #6019: one of the bot chat's threads, on the bot's tab (1 Nov 2026: ../ai/door.ts).
  openBotThread: (rootId: number) => { openBotTab({ threadRootId: rootId, focusMessageId: null }); },
  // A project's first-version thread, or the Homeroom bot page when it has none (../ai/where.ts).
  openBotFirstVersion: (slug: string) => { void openFirstVersion(slug); },
  // B6: one of the bot's messages, quoted in its thread's reply box.
  quoteBotMessage: (conversationId?: number | null, messageId?: number | null) => { void quoteBotMessage(conversationId, messageId); },
  openAddress,
  openDiscussion,
  openThread,
  closeThread,
  route,
  close,
  isOpen,
  handleBack,
  syncChrome,
  handleEvent,
  refreshBlockedView: (userId: number, blocked: boolean) => { void refreshBlockedView(userId, blocked); },
  share,
  paintSaved,
  // #2783: the channel directory, for the app chat's `#name` chips and its
  // `#` autocomplete (public/js/group-chat.js), and the link resolver.
  channels,
  openChannel,
  // #3653: what the router asks before it draws a channel on this screen.
  channelTarget,
  channelHubSlug,
  refresh: () => {
    void loadAppDiscussions();
    return loadConversations(true);
  },
  // #3705: the inbox AND the conversation on screen (see resync).
  resync,
  showing,
  // Offline test, finding 1: App._dropCachedSession's sweep, when a session ends.
  clearUnsent,
};

export function initializeMessagesStore(): () => void {
  const onOnline = () => {
    void flushQueued();
    // 7 Dec 2026: a thread that failed to read with no answer is read again
    // by itself when the connection comes back, as its Try again would.
    readUnansweredAgain();
  };
  const onOffline = () => publish({ online: false });
  // Offline test, finding 1: the shell's own probe of the connection
  // (../../lib/offline.ts), which also hears a network that connects and
  // passes nothing, where the browser never fires `online`. Back online by
  // its word, what waited goes, and what failed for want of it is read
  // again (10 Dec 2026, readUnansweredAgain).
  const onConnectivity = (event: Event) => {
    const offline = (event as CustomEvent<{ offline?: boolean }>).detail?.offline;
    if (typeof offline !== 'boolean') return;
    publish({ online: !offline });
    if (offline) return;
    void flushQueued();
    readUnansweredAgain();
  };
  // #2783: the app channels too, so a `#name` for one chips in any chat — an
  // app's own discussion included — before Messages has ever been opened.
  // And the messages this account left unsent on the device (restoreUnsent).
  const onAuthed = () => { void loadConversations(); void loadAppDiscussions({ join: true }); void restoreUnsent(); };
  // A reaction kept while offline was answered (reactionAnswered).
  const onAction = (event: Event) => { reactionAnswered((event as CustomEvent<ActionOutcome>).detail); };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('usernode:offline-change', onConnectivity);
  window.addEventListener(ACTION_OUTBOX_EVENT, onAction);
  // 5 October: somebody using the page, or coming back to it, is somebody
  // there to read what is open (notePresence, readWhenThere). Captured and
  // passive: it only notes the time, and never stands in a gesture's way.
  const PRESENCE_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel', 'scroll', 'focus'];
  const presence = { capture: true, passive: true };
  const onPresence = () => { notePresence(); };
  for (const type of PRESENCE_EVENTS) window.addEventListener(type, onPresence, presence);
  document.addEventListener('visibilitychange', onPresence);
  // #6674: coming back to the page asks Homeroom bot what it is doing now,
  // instead of waiting for the next renewal of its typing event.
  const onVisible = () => { if (document.visibilityState === 'visible') seedBotWorkingOnScreen(); };
  document.addEventListener('visibilitychange', onVisible);
  // The header's title is written from here: say it again in the language on screen.
  const onLanguage = () => { if (state.route.open) syncChrome(); };
  document.addEventListener('homeroom:language-changed', onLanguage);
  // The store is always mounted, but the endpoint is session-gated. Seed the
  // conversation list as soon as an already-resolved user exists, or wait for
  // the shell's one-shot authenticated boot event on an anonymous document.
  //
  // It also seeds the Messages tab's unread badge (#2794, see syncTabBadge),
  // which is why it runs on every signed-in load and not only when the
  // screen opens — and a warm list is the difference between Messages
  // opening populated and opening on a spinner.
  if (window.App?.user) void loadConversations();
  else document.addEventListener('sv:authed', onAuthed, { once: true });
  if (window.App?.user) void loadAppDiscussions({ join: true });
  if (window.App?.user) void restoreUnsent();
  // #2387 / #2967: the two layout preferences, read after mount so the first
  // render matches the prerendered shell.
  let listCollapsed = false;
  let showMoreChannels = false;
  try {
    listCollapsed = localStorage.getItem('usernode:messages-list-collapsed') === '1';
    showMoreChannels = localStorage.getItem('usernode:messages-more-channels') === '1';
  } catch { /* storage unavailable */ }
  publish({ online: navigator.onLine, demo: browserDemo(), listCollapsed, showMoreChannels });
  return () => {
    if (noAnswerTimer) clearTimeout(noAnswerTimer);
    noAnswerTimer = null;
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('usernode:offline-change', onConnectivity);
    window.removeEventListener(ACTION_OUTBOX_EVENT, onAction);
    for (const type of PRESENCE_EVENTS) window.removeEventListener(type, onPresence, presence);
    document.removeEventListener('visibilitychange', onPresence);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('homeroom:language-changed', onLanguage);
    document.removeEventListener('sv:authed', onAuthed);
  };
}

/** 14 Dec 2026: the transcript has opened at the place a return kept (or found it gone). */
export function returnPlaceSpent(): void {
  if (state.returnPlace) publish({ returnPlace: null });
}
