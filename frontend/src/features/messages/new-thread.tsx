/**
 * NEW CHAT: a new chat with Homeroom bot (#6071 follow-up; 14 Nov 2026).
 * Every conversation with the bot is a thread, so this is how one starts:
 * the labelled New chat button in the Homeroom bot tab's head, the phone's
 * Ask bar, and every door that names a project or a thing to ask about
 * (../ai/door.ts botNewAddress; ./store.ts openBot).
 *
 * It opens a NEW CHAT where a thread pane goes. Nothing is saved yet: the
 * thread is made when the person sends their first message
 * (POST /api/conversations/homeroom-bot/new-thread, then the message as its
 * first reply), and a stray tap leaves nothing behind. Nothing is ever sent
 * outside a thread.
 *
 * 5 Nov 2026 (Evan): it opens on what you can do, not on two web selects.
 *
 *            [H]
 *   What do you want to do?
 *   ( I want to fix an issue… )       ← starts, centred where messages go,
 *   ( I want to add a feature… )        each its own pill in the message
 *   ( I want to redesign the page… )    box's type; a tap writes its words
 *   ( I want to design a new page… )    into the box, caret after them
 *   ( I have a question about… )
 *
 *   [▦ Garden club ⌄]                  ← the project, floating over the box
 *   [ + | Message Homeroom bot | 🎙 | ↑ ] ← the same box as every chat
 *
 * The project is chosen as a community is (./project-picker.tsx: the "Your
 * communities" rows, a sheet on a phone, a menu from 768px). It comes
 * already set by whoever opened it (the page's one picked chip, the project
 * the person was last in, the project a door is about); Any project when
 * nothing says. The kind of change the thread is for is not picked: it is
 * read off the start the message begins with (`startOf`), so the server
 * still gets the kind it knows (services/private-threads.js CHANGE_KINDS)
 * and names the thread by it. A design start says Homeroom bot draws the
 * screen (services/design-bot.js write_screen), over the box.
 *
 * WHAT A DOOR CARRIED (14 Nov 2026). A door that used to put something in
 * Main Chat's box, an item to ask about (Ask for changes on a change, a
 * request open beside the lists), puts it here: the item is a chip in the
 * box's card, sent with the first message, and the box asks what the door
 * asked ("What should change?"). Its × takes it off.
 *
 * 10 Nov 2026: a second chip beside the project's says who works on it
 * (./thread-builder.tsx): Homeroom bot, as above, or the person's own Claude
 * Code or ChatGPT. For one of those nothing is sent here and no thread is
 * made: the send opens the product in a new tab with the box's words in it,
 * and until its connector is there the steps to add it take the thread's
 * place.
 *
 * The box is the conversation composer's card (./composer.tsx), drawn with
 * the same pieces: the "+" and its Attach files row, the field, dictation
 * (../dictation/speak-button.tsx) and the accent send disc.
 *
 * 26 Nov 2026: it is drawn as a thread is at every width, a title card
 * ("New chat" over who it is with) and then one card with the starts, the
 * choosers and the box (app.css, A TITLE CARD, THEN ONE CARD, AT EVERY
 * WIDTH), on a phone under a bar that says the tab's name. And once About is
 * a project whose app can be changed live, the title card offers Live
 * preview: START LIVE PREVIEW, below.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { ChatComposerBar } from '@/components/ui/chat';
import { AppWindowIcon, ArrowTopRightOnSquareIcon, ArrowUpIcon, ChatIcon, FlagIcon, GitHubIcon, ListBulletIcon, PaperClipIcon, PencilSquareIcon, PlayIcon, PlusIcon, SparklesIcon, XIcon } from '@/components/ui/icons';
import { useListButton } from '../ai/list-closed';
import { useMenu } from '../../lib/menu';
import { ThreadHeader } from '../dev-board/topic/thread-head';
import { wantsKeyboardFocus } from '../message-actions/focus';
import { useComposerKeyboard } from '../../lib/composer-keyboard';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { InlineError } from '../apps/load-error';
import { plainErrorText } from '../../lib/error-text';
import { useAutoGrow } from '../../lib/use-auto-grow';
import { useComposerStack } from '../../lib/use-composer-stack';
import { enterSends, useEnterSends } from '../../lib/enter-sends';
import { DropOverlay, useFileDrag } from '../attachments/file-drag';
import { MAX_ATTACHMENTS, stageFiles } from '../attachments/limits';
import { PendingStripRows } from '../attachments/pending-strip';
import { startLiveDraft } from './live-draft-bar';
import { attachmentView, pendingUploadView, type PendingUpload } from './attachment-views';
import { SpeakButton } from '../dictation/speak-button';
import * as api from './api';
import { closeThread, openThread } from './store';
import { useStagedCard } from './composer';
import { BOT_AVATAR, pendingObjectLabel } from './format';
import { takeCarried } from './new-chat-carry';
import { platformSlug } from './channel-hub';
import type { MessageAttachment, SharedObjectReference, StagedObject } from './types';
import { communityScopeStore, describe, loadCommunities } from '../workshop/community-scope';
import { ProjectChip, ProjectPicker } from './project-picker';
import {
  BUILDER_NAME, BUILDER_PRODUCT, BuilderChip, BuilderPicker, BuilderSetup, HANDOFF_MAX, builderLink, useBuilderConnections, type Builder,
} from './thread-builder';

export type ChangeKind = 'any' | 'fix' | 'add' | 'design';
export const CHANGE_KINDS: readonly ChangeKind[] = ['any', 'fix', 'add', 'design'];

/**
 * The ways to start, in order: the words each writes into the box (`text`),
 * the pill that says them (`label`, the same words and a fainter "…"), and
 * the kind of change a message that begins with them is for.
 */
export const NEW_THREAD_STARTS = [
  { key: 'fix', kind: 'fix', label: 'messages:newThread.starts.fix.label', text: 'messages:newThread.starts.fix.text', Icon: FlagIcon },
  { key: 'add', kind: 'add', label: 'messages:newThread.starts.add.label', text: 'messages:newThread.starts.add.text', Icon: SparklesIcon },
  { key: 'redesign', kind: 'design', label: 'messages:newThread.starts.redesign.label', text: 'messages:newThread.starts.redesign.text', Icon: PencilSquareIcon },
  { key: 'newPage', kind: 'design', label: 'messages:newThread.starts.newPage.label', text: 'messages:newThread.starts.newPage.text', Icon: AppWindowIcon },
  { key: 'ask', kind: 'any', label: 'messages:newThread.starts.ask.label', text: 'messages:newThread.starts.ask.text', Icon: ChatIcon },
] as const;

/**
 * A sixth start, offered only once a project of its own is picked (never Any
 * project; Homeroom itself only for its admins, #6961): changing the project
 * live. Since 26 Nov 2026 it is the head's Live preview button, not a pill
 * (START LIVE PREVIEW, below). Until 4 Dec 2026 pressing it sent these words
 * for the person; it starts the draft itself now, and types nothing. The
 * words are still a start a person may write themselves ("I want to make
 * changes to a live preview of" and the project's name), which Homeroom bot
 * reads as the request for that draft (homeroom-bot-mayor.js
 * open_app_preview, services/live-drafts.js). Its kind is any: the thread is
 * no particular kind of change.
 */
export const LIVE_START = {
  key: 'live', kind: 'any', text: 'messages:newThread.starts.live.text', Icon: PlayIcon,
} as const;

/**
 * Pure: whether the live start is offered for the picked project: any
 * project of its own, and Homeroom's own app (the platform's slug) only to
 * an admin who can change it. Every other self-hosted app is never offered.
 */
export function offersLive(
  project: string | null | undefined,
  info: Record<string, { selfHosted?: boolean } | undefined>,
  { platformSlug = null, isAdmin = false }: { platformSlug?: string | null; isAdmin?: boolean } = {},
): boolean {
  if (!project) return false;
  if (platformSlug && project === platformSlug) return !!isAdmin;
  return !info[project]?.selfHosted;
}

/**
 * Whether the Workshop's New chat offers Import a PR: for the project that
 * is open (the dialog reads AppView.appData), to somebody who may build it.
 */
export function canImportPr(project: string | null | undefined): boolean {
  if (typeof window === 'undefined' || !project) return false;
  const open = (window as unknown as { AppView?: { appData?: { slug?: string; can_collaborate?: boolean } | null } }).AppView?.appData;
  return !!open && open.slug === project && !!open.can_collaborate;
}

/**
 * Pure: the start a message begins with (its words, ignoring case and the
 * space before them), the longest when two share a beginning; null for
 * words of the person's own.
 */
export function startOf<T extends { text: string }>(words: string, starts: readonly T[]): T | null {
  const said = String(words || '').replace(/^\s+/, '').toLocaleLowerCase();
  let best: T | null = null;
  for (const start of starts) {
    const text = String(start.text || '').trim().toLocaleLowerCase();
    if (text && said.startsWith(text) && (!best || text.length > best.text.trim().length)) best = start;
  }
  return best;
}

/**
 * Pure: the box's words once a start is tapped. The start's words lead,
 * then whatever followed the start the box already began with, or the
 * person's own words when it began with none, then a space for the caret.
 */
export function withStart<T extends { text: string }>(words: string, start: T, starts: readonly T[]): string {
  const current = startOf(words, starts);
  const lead = String(words || '').replace(/^\s+/, '');
  const rest = (current ? lead.slice(current.text.trim().length) : lead).trim();
  return `${start.text.trim()} ${rest}`.replace(/\s+$/, ' ');
}

/**
 * Pure: what becomes of a live start a door asked for (an app's menu, Start
 * editor), for the project `asked`:
 *   drop  the new chat is no longer that request: another project is
 *         picked, the person began typing, or their own Claude Code or
 *         ChatGPT is to work on it. Nothing is sent for them.
 *   wait  the project's name is not read yet (the column names the app),
 *         the start is not offered yet, or a send or upload is under way.
 *   send  start it now, as the head's Live preview button would.
 */
export function liveAskNext({ asked, project, typed, own, named, ready, holding }: {
  asked: string; project: string; typed: boolean; own: boolean; named: boolean; ready: boolean; holding: boolean;
}): 'drop' | 'wait' | 'send' {
  if (!asked || asked !== project || typed || own) return 'drop';
  return named && ready && !holding ? 'send' : 'wait';
}

// Which conversation a blank thread is open beside, or none. One open before
// its page knows its chat is in no conversation yet: `waiting`, below.
let blankIn: number | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/**
 * BEFORE THE CHAT IS KNOWN (11 Dec 2026). A page's chat column
 * (../dev-board/list/beside-chat.tsx) draws its resting new chat the moment
 * it opens, while it still asks the server which chat is the person's with
 * the bot (POST /api/conversations/homeroom-bot). That answer can take
 * seconds, and the column used to stand white until it came. Until then the
 * new chat is open in no chat yet (`waiting`): it is drawn and typed in as
 * ever, and only what needs the chat waits for it, in place (a send, a file,
 * Live preview). The answer hands it to the chat as it stands
 * (`adoptNewThread`): nothing is drawn again, so what was typed, and where
 * the caret is, stay.
 *
 * IT IS THE PAGE'S THAT OPENED IT (27 Dec 2026), by the `host` the messages
 * store tells two pages' columns apart with. While one screen gives way to
 * another both are up, and so are both columns: a project's Workshop, which
 * knew its chat, and All workshop threads, which did not yet. The waiting new
 * chat and the known chat's were one value then. Each column found its own
 * gone and opened it again over the other's, until React stopped them (error
 * #185) and All workshop threads stayed an empty page until a reload.
 */
interface OpenNewThread {
  /** What its door set it to. */
  preset: NewThreadPreset | null;
  /** Which door's settings those are, counted over every new chat: a thread already open takes a later door's too. */
  presetTurn: number;
  /**
   * #7069: which press of New chat opened it. The caret goes in the box on
   * every open, including one pressed again over a chat already open.
   */
  openTurn: number;
}

/** What a new chat opens already set to, when its door named them (../ai/door.ts botNewAddress). */
export interface NewThreadPreset {
  project: string | null;
  builder: Builder;
  /** An item the door is about, attached in the box and sent with the first message. */
  object?: StagedObject | null;
  /** What the box asks while that item is attached (a catalog text, already read). */
  placeholder?: string | null;
  /**
   * 24 Nov 2026: words for the box, as a project's Workshop box took them
   * (./new-chat-carry.ts carryWordsToNewChat). They wait in the box, ready
   * to send; nothing is sent for the person.
   */
  words?: string | null;
  /** And a start to choose, by its key, as pressing it here would (`begin`). */
  start?: string | null;
  /**
   * 27 Nov 2026: start the live preview at once, as the head's Live preview
   * button does (an app's menu, Start editor: ./new-chat-carry.ts
   * carryLiveStartToNewChat). The one door that sends for the person.
   */
  send?: boolean;
}

const NOTHING_OPEN: OpenNewThread = { preset: null, presetTurn: 0, openTurn: 0 };
// The new chat of `blankIn`, and each page's that waits for its chat.
let opened: OpenNewThread = NOTHING_OPEN;
const waiting = new Map<string, OpenNewThread>();
let turns = 0;

/**
 * The new chat a panel draws: its page's own while that waits for its chat
 * (up to the moment the chat takes it, adoptNewThread), else its chat's.
 */
function drawnBy(conversationId: number | null, host: string | null): OpenNewThread {
  return waiting.get(host || '') || (conversationId ? opened : NOTHING_OPEN);
}

/**
 * Open a new chat in the bot chat `conversationId` (closing a thread open
 * there). Whoever opens it says what it is set to (`fresh`): the project,
 * who works on it, and an item it is about. An item a door carried for it
 * (./new-chat-carry.ts) is taken here, and is what the chat is about.
 */
export function startNewThread(conversationId: number, fresh?: NewThreadPreset | null): void {
  if (!conversationId) return;
  closeThread();
  opened = nextNewThread(fresh, opened);
  blankIn = conversationId;
  notify();
}

/**
 * Open the new chat of the page `host` before it knows which chat is the
 * bot's (BEFORE THE CHAT IS KNOWN, above), set as startNewThread sets it.
 * Nothing is open in a chat not known yet, so nothing is closed.
 */
export function startPendingNewThread(host: string, fresh?: NewThreadPreset | null): void {
  waiting.set(host, nextNewThread(fresh, waiting.get(host) || NOTHING_OPEN));
  notify();
}

/**
 * The page `host` knows its chat now: the new chat it drew before is that
 * chat's, as it stands. Nothing about it changes (no door's settings taken
 * again, no caret moved). Where the chat has a new chat opened since, by the
 * page taking this one's place, that one stays. False when this page had no
 * new chat waiting for its chat.
 */
export function adoptNewThread(conversationId: number, host: string | null | undefined): boolean {
  const own = waiting.get(host || '');
  if (!own || !conversationId) return false;
  waiting.delete(host || '');
  if (blankIn !== conversationId || own.openTurn > opened.openTurn) opened = own;
  blankIn = conversationId;
  notify();
  return true;
}

/** Whether the page `host` has a new chat open before its chat is known. */
export function useNewThreadPending(host: string | null | undefined): boolean {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => waiting.has(host || ''),
    () => false,
  );
}

/** The same, read at once. */
export function newThreadPending(host: string): boolean {
  return waiting.has(host);
}

/**
 * Whether another page has opened a new chat since the page `host` opened the
 * one it has waiting. The page come back to sets its own afresh then, as it
 * does where the chat is known: about the project just left.
 */
export function newThreadOutdated(host: string): boolean {
  const own = waiting.get(host);
  return !!own && own.openTurn < turns;
}

/** The new chat a door opens now: `fresh`, with what a door just carried, over the one it takes the place of. */
function nextNewThread(fresh: NewThreadPreset | null | undefined, last: OpenNewThread): OpenNewThread {
  const held = takeCarried();
  // What a door just carried is what this chat is about, over anything the
  // page would have attached on its own. Words and a start (a project's
  // Workshop box) carry no item, so the page's own item, if any, stays.
  // A live start names the project its door was pressed on, and the column
  // that opened the chat may be a stale page's: the carry wins over `fresh`.
  const preset = held
    ? {
        project: held.project || fresh?.project || null,
        builder: fresh?.builder || 'homeroom',
        object: held.object || (held.words || held.start ? fresh?.object || null : null),
        placeholder: held.object ? held.placeholder : (fresh?.placeholder ?? null),
        words: held.words,
        start: held.start,
        send: held.send,
      }
    : fresh || null;
  turns += 1;
  return { preset, presetTurn: preset ? turns : last.presetTurn, openTurn: turns };
}

/**
 * The project the last door asked a live preview of at once, and only once:
 * the request goes with the asking, so a new chat drawn again later (the
 * window resized, the tab left and come back to) sends nothing.
 */
function takeLiveAsk(from: OpenNewThread): string {
  if (!from.preset?.send) return '';
  const asked = from.preset.project || '';
  from.preset = { ...from.preset, send: false };
  return asked;
}

/** The chat a new chat is open in right now, else null: the live answer, for a caller that cannot wait for a render. */
export function newThreadIn(): number | null {
  // One opened before its chat is known is in no chat yet (newThreadPending).
  return blankIn;
}

// How many times a new chat has been closed.
let closeTurn = 0;

/**
 * Close the new chat: the page `host`'s own while it waits for its chat, else
 * the one open in the chat. One left open in the chat from before (the last
 * page's) goes with the page's own, which took its place there: the page
 * would find that one open once it knew its chat, set to another project.
 */
export function closeNewThread(host?: string): void {
  const own = waiting.get(host || '');
  if (!own && blankIn === null) return;
  waiting.delete(host || '');
  if (!own || own.openTurn > opened.openTurn) blankIn = null;
  closeTurn += 1;
  notify();
}

/**
 * How many times a new chat has been closed, for a column that is never empty
 * (../dev-board/list/beside-chat.tsx). One opened and closed again between two
 * of its renders leaves `useNewThread` as it was, so the column was not told
 * and stood empty: a project's page mounting over another's view opens the
 * column's new chat and closes it as the last project's in one commit.
 */
export function useNewThreadCloses(): number {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => closeTurn,
    () => 0,
  );
}

/** Whether a new chat is open in `conversationId`. */
export function useNewThread(conversationId: number | null | undefined): boolean {
  const open = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => blankIn,
    () => null,
  );
  return !!conversationId && open === conversationId;
}

/** A started thread's name in its head: the kind of change it is for, or New chat. */
export function startedThreadTitle(t: (id: string) => string, changeKind: string | null | undefined): string {
  if (changeKind === 'fix') return t('messages:newThread.kinds.fix');
  if (changeKind === 'add') return t('messages:newThread.kinds.add');
  if (changeKind === 'design') return t('messages:newThread.kinds.design');
  return t('messages:newThread.title');
}

/** The reference alone, as the server takes it: the staged title stays on the chip (./composer.tsx). */
function referenceOf(object: StagedObject): SharedObjectReference {
  const { type, appId, appSlug, issueNumber, sessionId, proposalId, version } = object;
  return { type, appId, appSlug, issueNumber, sessionId, proposalId, version };
}

const KEY_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
function key(): string {
  let out = 'newthread-';
  for (let i = 0; i < 16; i += 1) out += KEY_CHARS[Math.floor(Math.random() * KEY_CHARS.length)];
  return out;
}

/**
 * THE DOCKED COLUMN'S RESTING STATE (24 Nov 2026). From 768px the bot tab's
 * column is never empty (../ai/index.tsx, THE COLUMN IS NEVER EMPTY BESIDE
 * THE LISTS, #7039): with nothing else open there it holds a new chat. A ✕
 * on that new chat closed it only for the page to start another at once,
 * so there it has none, and it is drawn as a thread is (app.css, NEW CHAT
 * IS DRAWN AS CARDS); opening a thread is how it is left. The bot tab says
 * so around its docked column only: a phone's drawer and Messages keep the
 * ✕, and it still works there.
 */
export const NewThreadDocked = createContext(false);

/**
 * THE WORKSHOP'S OWN LOOK (9 Dec 2026). Beside a project's Workshop list
 * (../dev-board/list/beside-chat.tsx) the resting new chat is one short card
 * in the sky tint, centred in the column: Homeroom bot's mark, "What should
 * change in Homeroom?", then About and Agent on one line over the message
 * box, and under it four starts as small chips (Fix an issue, Add a
 * feature, Edit a live preview where it is offered, Ask a question). It had
 * a line under the question ("Pick a start, or just type."); 10 Dec 2026
 * took it out: the page was too busy on a phone, and the starts under the
 * box say it themselves. It has no head of its own (the list's way back
 * keeps one when the list is closed), so no "Only you can see it": the
 * thread it makes says so once it exists. The Homeroom bot tab and Messages
 * keep the pane as it is.
 */
export const NewThreadLook = createContext<'workshop' | null>(null);

/**
 * WHILE THE PAGE ASKS FOR ITS CHAT (11 Dec 2026; BEFORE THE CHAT IS KNOWN,
 * above). `failed`: the server could not say which chat is the bot's, or
 * did not answer in time, and this device knows none. A new chat drawn
 * before its chat is known then says so in its card, in Messages' own words
 * for a conversation that could not be loaded, with Try again (`retry`), and
 * keeps what was typed. Its page provides it (../dev-board/list/beside-chat.tsx).
 */
export const ChatOpening = createContext<{ failed: boolean; retry: (() => void) | null }>({ failed: false, retry: null });

/** The Workshop look's starts, in order, and their short words; the live start sits between add and ask. */
const WORKSHOP_STARTS = [
  { key: 'fix', label: 'messages:newThread.workshop.starts.fix' },
  { key: 'add', label: 'messages:newThread.workshop.starts.add' },
  { key: 'ask', label: 'messages:newThread.workshop.starts.ask' },
] as const;

/**
 * START LIVE PREVIEW (26 Nov 2026). Once About is a project whose app can be
 * changed live (`offersLive`), the head offers it as a button, where the
 * sixth start used to write its words into the box:
 *
 *   New chat                         [▶ Live preview]
 *   With Homeroom bot, only you can see it
 *
 * Pressing it starts the preview (4 Dec 2026): the thread is made for that
 * project, its draft is opened (./live-draft-bar.tsx startLiveDraft), and
 * the preview's column opens beside the thread while it starts. Nothing is
 * typed or sent in the person's name; it used to send "I want to make
 * changes to a live preview of <app>" for them and wait for Homeroom bot to
 * read it. What the box already held is still theirs: it is sent as their
 * own first message, in their own words, into the thread. A message sent the
 * usual way starts no preview.
 */

/**
 * The new chat itself, in a thread pane's place. `conversationId` is null
 * while its page, `host`, still asks which chat is the bot's (BEFORE THE CHAT
 * IS KNOWN, above).
 */
export function NewThreadPanel({ conversationId, host = null }: { conversationId: number | null; host?: string | null }): ReactNode {
  const t = useMessages('messages');
  const docked = useContext(NewThreadDocked);
  const workshop = useContext(NewThreadLook) === 'workshop' && docked;
  const opening = useContext(ChatOpening);
  // WHAT NEEDS THE CHAT WAITS FOR IT (11 Dec 2026). Typing, the starts, About
  // and Agent need nothing from the server. A file waits as an upload under
  // way until the chat is known; a send pressed before then waits too
  // (`queued`), its button quiet as while a message is sent, and goes the
  // moment the chat is known.
  const chatRef = useRef(conversationId);
  chatRef.current = conversationId;
  const chatWaiters = useRef<Array<(id: number) => void>>([]);
  const chatReady = (): Promise<number> => (chatRef.current
    ? Promise.resolve(chatRef.current)
    : new Promise((resolve) => { chatWaiters.current.push(resolve); }));
  useEffect(() => {
    if (!conversationId) return;
    for (const resolve of chatWaiters.current.splice(0)) resolve(conversationId);
  }, [conversationId]);
  const [queued, setQueued] = useState(false);
  // #6963: the bot tab's list is hidden, and a new chat under its own head
  // offers the same way back to it.
  const { show: showList, restore: restoreList } = useListButton();
  const { preset } = drawnBy(conversationId, host);
  const [project, setProject] = useState(() => preset?.project || '');
  // The project a door asked a live preview of at once (Start editor), until
  // it is sent or dropped: see START EDITOR, below.
  const [autoLive, setAutoLive] = useState('');
  const [picking, setPicking] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // #6256: files, the way every other thread takes them — dropped, pasted or
  // picked from the "+". They upload at once to the bot chat, before the
  // thread exists; the thread is still made only on the first send, and an
  // upload never sent is left to the orphan-attachment sweep.
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  // #6862: a file still uploading is drawn too — an image as its own local
  // preview, dimmed with a progress ring, with no × until it lands.
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const uploading = pending.length;
  const pendingRef = useRef<PendingUpload[]>([]);
  pendingRef.current = pending;
  const uploadSeq = useRef(0);
  const [addOpen, setAddOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chipRef = useRef<HTMLButtonElement | null>(null);
  // Who works on it: Homeroom bot, or the person's own Claude Code or ChatGPT.
  const [builder, setBuilder] = useState<Builder>(() => preset?.builder || 'homeroom');
  // What the door that opened it is about: a chip in the box's card, sent
  // with the first message; the box asks the door's own question meanwhile.
  const [object, setObject] = useState<StagedObject | null>(() => preset?.object || null);
  const [prompt, setPrompt] = useState<string | null>(() => preset?.placeholder || null);
  // The server's reading of the item, so its chip names its title and project (./composer.tsx).
  const stagedCard = useStagedCard(object);
  const [pickingBuilder, setPickingBuilder] = useState(false);
  const [missed, setMissed] = useState(false);
  const builderChipRef = useRef<HTMLButtonElement | null>(null);
  const links = useBuilderConnections();
  const own = builder === 'homeroom' ? null : builder;
  const ownName = own ? BUILDER_NAME[own] : '';
  // Its connector is known to be missing: the steps take the thread's place.
  const setup = !!own && links.phase === 'ready' && !links.connected[own];
  // The kit's keyboard avoidance, as a thread's own scroller has it.
  const scroller = useRef<HTMLDivElement>(null);
  useComposerKeyboard(scroller);
  useAutoGrow(inputRef, words);
  // Phone review #58: once the text wraps, it has the card's whole width.
  const stacked = useComposerStack(inputRef, words);
  // Plain Enter sends on this device: the hint and the tooltip say so.
  const enterKey = useEnterSends();
  // The starts in the reader's language: what each writes, and what it is for.
  const scope = useSyncExternalStore(communityScopeStore.subscribe, communityScopeStore.get, communityScopeStore.get);
  // #6961: an admin may change Homeroom itself live; the mask "View as
  // non-admin" leaves isAdmin false, so it hides the start as it hides the rest.
  const live = offersLive(project, scope.info as Record<string, { selfHosted?: boolean } | undefined>, {
    platformSlug: platformSlug(),
    isAdmin: typeof window !== 'undefined' && !!(window as any).App?.user?.isAdmin,
  });

  // The name the live start says: the project's own, or its address name
  // until the communities you are in are read.
  const appName = (project && scope.info[project]?.name) || project || '';
  const pills = NEW_THREAD_STARTS.map((start) => ({ ...start, text: t(start.text, { app: appName }) }));
  // The live start has no pill (26 Nov 2026: the head's Live preview button
  // sends it). Its words are still read (`startOf`), and still written when
  // a door carries them (a project's Workshop box).
  const liveWords = t(LIVE_START.text, { app: appName });
  const starts = live ? [...pills, { ...LIVE_START, text: liveWords }] : pills;
  const begun = startOf(words, starts);
  const drawing = begun?.kind === 'design';
  // What a door carried for the box (a project's Workshop): its words, and
  // the start it chose, written in as pressing that start here would.
  const takeWords = (from: NewThreadPreset | null) => {
    if (!from || (!from.words && !from.start)) return false;
    const chosen = from.start ? starts.find((start) => start.key === from.start) || null : null;
    const said = String(from.words || '');
    setWords((chosen ? withStart(said, chosen, starts) : said).slice(0, 8000));
    return true;
  };

  // A door named the project or who works on it while this thread was
  // already open: it takes them too. The first render read them above.
  const turn = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => drawnBy(conversationId, host).presetTurn,
    () => 0,
  );
  const turnTaken = useRef(turn);
  useEffect(() => {
    if (turn === turnTaken.current || !preset) return;
    turnTaken.current = turn;
    setProject(preset.project || '');
    setBuilder(preset.builder);
    setObject(preset.object || null);
    setPrompt(preset.placeholder || null);
    setMissed(false);
    if (takeWords(preset) || preset.object) toField();
    setAutoLive(takeLiveAsk(drawnBy(conversationId, host)));
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps
  // The first render's door may have asked for the live preview too.
  useEffect(() => { const asked = takeLiveAsk(drawnBy(conversationId, host)); if (asked) setAutoLive(asked); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The words a door carried go in once the starts are read, with the caret after them.
  useEffect(() => { if (takeWords(preset)) toField(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A door's item arrives with the caret in the box, ready for the question.
  useEffect(() => { if (object) toField(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // #7069: New chat puts the caret in the box, so the person can type at
  // once. On a touch-only phone it does not, so the keyboard stays down over
  // the starts they may want to tap (../message-actions/focus).
  const pressed = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => drawnBy(conversationId, host).openTurn,
    () => 0,
  );
  useEffect(() => { if (wantsKeyboardFocus()) toField(); }, [pressed]); // eslint-disable-line react-hooks/exhaustive-deps

  // A door named the project: the chip says its name once the communities
  // you are in are known, which the picker would otherwise read on opening.
  // 14 Nov 2026: a door can name a project the person is not in (a public
  // project's Workshop row, followed as a link, or a chip the bot page drew
  // from its address): the chip said "Any project" over a chat that was set
  // to that project all the same. Its name and icon are read once then.
  useEffect(() => {
    if (!project) return undefined;
    let live = true;
    void loadCommunities().then(() => {
      if (!live || communityScopeStore.get().info[project]) return null;
      return fetch(`/api/apps/${encodeURIComponent(project)}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          const app = body && typeof body === 'object' ? (body.app || body) : null;
          if (!live || !app || app.slug !== project || typeof app.name !== 'string' || !app.name) return;
          describe(project, {
            name: app.name,
            iconUrl: app.icon_url || (app.icon_image_id ? `/app-icons/${app.icon_image_id}` : null),
            iconEmoji: app.icon_emoji || null,
            iconColor: app.icon_color || null,
          });
        });
    }).catch(() => { /* the chip keeps Any project; the picker still chooses */ });
    return () => { live = false; };
  }, [project]);

  // Their own Claude Code or ChatGPT is picked, by the picker or by a door:
  // whether its connector is there is read once it matters.
  useEffect(() => {
    if (own && links.phase === 'idle') void links.load();
  }, [own, links.phase, links.load]);

  // Back from Claude or ChatGPT in another tab, with the steps up: look again.
  useEffect(() => {
    if (!setup) return undefined;
    const again = () => { void links.load(); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [setup, links.load]);

  /** #6862: an upload's row and its local preview go together. */
  const forgetPending = (key: string) => {
    setPending((items) => {
      const gone = items.find((item) => item.key === key);
      if (gone?.thumbUrl) URL.revokeObjectURL(gone.thumbUrl);
      return items.filter((item) => item.key !== key);
    });
  };
  // A preview outlives neither the box nor its host.
  useEffect(() => () => {
    for (const item of pendingRef.current) if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
  }, []);

  /** Attach a drop's, a paste's or a pick's files: stage them against the cap, then upload each. */
  const addFiles = async (files: File[]) => {
    const { upload, refused } = stageFiles(files, attachments.length + uploading, t);
    setError(refused || null);
    for (const file of upload) {
      // #6862: the row appears at once. An image shows its own picture, made
      // from the File and not yet on the server; anything else waits as a
      // card. Both say "uploading" and offer no × until the upload lands.
      const key = `p${(uploadSeq.current += 1)}`;
      const thumbUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      setPending((items) => [...items, { key, file, thumbUrl }]);
      try {
        const attachment = await api.uploadAttachment(await chatReady(), file);
        setAttachments((items) => [...items, attachment]);
        forgetPending(key);
      } catch (err) {
        setError(plainErrorText(err, t('messages:composer.uploadFailed', { file: file.name })));
        forgetPending(key);
      }
    }
  };

  // #4065: the same drop zone a reply thread has, in the same shared tracker.
  const drop = useFileDrag({ onFiles: (files) => { void addFiles(files); } });

  // The "+" menu is the Menu's (lib/menu.ts), as every other menu in the
  // shell is: a press outside it, Escape, Back, its row's keys, and focus in
  // and back to the "+".
  const { panelProps: addPanelProps } = useMenu(addOpen, {
    trigger: addBtnRef,
    panel: addMenuRef,
    onClose: () => setAddOpen(false),
  });

  /** The field, focused with its caret at the end of what it holds. */
  const toField = () => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      const end = input.value.length;
      input.setSelectionRange(end, end);
    });
  };

  /** A start tapped: its words lead the box, and the caret waits after them. */
  const begin = (start: (typeof pills)[number]) => {
    setWords((current) => withStart(current, start, starts).slice(0, 8000));
    toField();
  };

  const closePicker = useCallback(() => {
    setPicking(false);
    chipRef.current?.focus({ preventScroll: true });
  }, []);

  const closeBuilderPicker = useCallback(() => {
    setPickingBuilder(false);
    builderChipRef.current?.focus({ preventScroll: true });
  }, []);

  /** Check again, under the steps: read the connections, and say so when this product's is still not there. */
  const checkAgain = async () => {
    const found = await links.load();
    setMissed(!!own && !(found && found[own]));
  };

  /** The person's words, handed to their own Claude Code or ChatGPT in a new tab. Nothing is made here. */
  const handOff = (content: string) => {
    if (!own) return;
    if (attachments.length) { setError(t('messages:newThread.builder.files', { builder: ownName })); return; }
    // Nor can an attached item: only the person's own words go into the link.
    if (object) { setError(t('messages:newThread.builder.item', { builder: ownName })); return; }
    const link = builderLink(own, content, project || null);
    if (!link) { setError(t('messages:newThread.builder.tooLong', { max: HANDOFF_MAX })); return; }
    const tab = window.open(link, '_blank');
    if (!tab) { setError(t('messages:newThread.builder.blocked')); return; }
    try { tab.opener = null; } catch { /* another origin already */ }
    setError(null);
    closeNewThread();
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const content = words.trim();
    if (busy || dictating || uploading || (!content && !attachments.length && !object)) return;
    if (own) { handOff(content); return; }
    if (!conversationId) { setQueued(true); return; }
    setBusy(true);
    setError(null);
    try {
      const kind: ChangeKind = startOf(content, starts)?.kind || 'any';
      const made = await api.startBotThread({ project: project || null, kind });
      await api.sendMessage(conversationId, {
        content, threadRootId: made.rootId, attachmentIds: attachments.map((item) => item.id), idempotencyKey: key(),
        ...(object ? { object: referenceOf(object) } : {}),
      });
      closeNewThread();
      openThread(made.rootId);
    } catch (err) {
      setError(plainErrorText(err, t('messages:newThread.failed')));
    } finally {
      setBusy(false);
    }
  };

  /**
   * The head's Live preview, and the column's Start: the thread is made and
   * its draft opened here, with nothing typed or sent for the person (START
   * LIVE PREVIEW, above). What the box held goes as their own message. A
   * draft that could not be opened still opens its thread, which says why.
   */
  const liveReady = live && !own && !setup;
  const startLive = async () => {
    if (!liveReady || busy || dictating || uploading || !conversationId) return;
    const content = words.trim();
    const carries = !!content || attachments.length > 0 || !!object;
    setBusy(true);
    setError(null);
    try {
      const made = await api.startBotThread({ project: project || null, kind: 'any' });
      await startLiveDraft(made.rootId);
      if (carries) {
        await api.sendMessage(conversationId, {
          content, threadRootId: made.rootId, attachmentIds: attachments.map((item) => item.id), idempotencyKey: key(),
          ...(object ? { object: referenceOf(object) } : {}),
        }).catch(() => { /* the thread is open: they say it again there */ });
      }
      closeNewThread();
      openThread(made.rootId);
    } catch (err) {
      setError(plainErrorText(err, t('messages:newThread.failed')));
    } finally {
      setBusy(false);
    }
  };
  // Live preview makes its thread at once, so it waits for the chat too.
  const holding = busy || dictating || uploading > 0 || !conversationId;
  // The send pressed before the chat was known goes now (WHAT NEEDS THE CHAT
  // WAITS FOR IT, above), with the words the box holds as it goes, once any
  // file still uploading has landed.
  useEffect(() => {
    if (!queued || !conversationId || uploading || dictating) return;
    setQueued(false);
    void send();
  }, [queued, conversationId, uploading, dictating]); // eslint-disable-line react-hooks/exhaustive-deps
  // START EDITOR (27 Nov 2026): a door asked for the live preview at once (an
  // app's menu, ../app-context/app-context-sheet.tsx). It is started once the
  // project's name is read, so the column names the app as its own button
  // would. A new chat that has become something else (another project, words
  // of the person's own) starts nothing: liveAskNext.
  const named = !!(project && scope.info[project]?.name);
  useEffect(() => {
    if (!autoLive) return;
    const next = liveAskNext({ asked: autoLive, project, typed: !!words.trim(), own: !!own, named, ready: liveReady, holding });
    if (next === 'wait') return;
    setAutoLive('');
    if (next === 'send') void startLive();
  }, [autoLive, project, words, own, named, liveReady, holding]); // eslint-disable-line react-hooks/exhaustive-deps
  // In the head: the start itself, where it is offered. (10 Dec 2026: the
  // bot tab's column that waited beside New chat, with the button in it,
  // went with that tab's own shell.)
  const liveInHead = liveReady;

  // Where the count turns amber, as in every other box.
  const nearLimit = words.length > 7600;
  // What the keys do, once the text runs to a second line, as under every
  // message box (./composer.tsx).
  const keysHint = enterKey && words.includes('\n') && !nearLimit;

  // #6862: what is staged, as the pending strip draws it — the files already
  // uploaded, then the ones still in flight. Only a landed file carries a ×.
  const staged = [...attachments.map(attachmentView), ...pending.map(pendingUploadView)];
  const removeStaged = (index: number) => {
    const item = attachments[index];
    if (item) setAttachments((items) => items.filter((candidate) => candidate.id !== item.id));
  };

  // The thread's foot with its starts in the middle of it (the Workshop's look draws its own card instead).
  const scroll = (
      <div ref={scroller} className="messages-thread-scroll messages-reply-scroll platform-safe-scroll flex flex-col justify-end chat-transcript">
        <div className="messages-starts" data-bot-new-thread-start="">
          <div className="messages-starts-hello">
            <img src={BOT_AVATAR} alt="" />
            <h2 className="messages-starts-title">{t('messages:newThread.welcome.title')}</h2>
            <p className="messages-starts-sub">{t('messages:newThread.welcome.sub')}</p>
          </div>
          <div className="messages-starts-list" role="group" aria-label={t('messages:newThread.starts.label')} data-bot-new-thread-starts="">
            {pills.map((start) => (
              <button
                key={start.key}
                type="button"
                className="messages-start"
                data-bot-new-thread-opener={start.key}
                data-bot-new-thread-kind={start.kind}
                aria-pressed={begun?.key === start.key}
                // The field keeps the keyboard if it had it.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => begin(start)}
              >
                <start.Icon aria-hidden="true" />
                <span><RichMessage id={start.label} values={{ app: appName }} components={[<span className="messages-start-more" />]} /></span>
              </button>
            ))}
          </div>
        </div>
      </div>
  );

  // The box, with About and Agent over it: under the starts, or inside the Workshop's card.
  const composerBar = (
      <ChatComposerBar as="form" className={`messages-composer messages-composer-thread${drop.dragging ? ' messages-composer-dragging' : ''}`} onSubmit={(e) => { void send(e); }} {...drop.handlers}>
        {drawing && !own ? <p className="messages-composer-hint" data-bot-new-thread-draws="">{t('messages:newThread.draws')}</p> : null}
        {own ? <p className="messages-composer-hint" data-bot-new-thread-handoff="">{t('messages:newThread.builder.handoff', { builder: ownName })}</p> : null}
        {/* The project it is for, floating over the box rather than in its card. */}
        <div className="messages-project-row">
          <ProjectChip
            slug={project || null}
            open={picking}
            onOpen={(el) => { chipRef.current = el; setAddOpen(false); setPickingBuilder(false); setPicking((open) => !open); }}
          />
          <BuilderChip
            builder={builder}
            agent={workshop}
            open={pickingBuilder}
            onOpen={(el) => {
              builderChipRef.current = el;
              setAddOpen(false);
              setPicking(false);
              // Which products are connected is read here, the first time it is asked.
              if (!pickingBuilder && links.phase !== 'ready' && links.phase !== 'loading') void links.load();
              setPickingBuilder((open) => !open);
            }}
          />
        </div>
        <ProjectPicker
          open={picking}
          slug={project || null}
          anchor={chipRef.current}
          onPick={(slug) => { setProject(slug || ''); setPicking(false); toField(); }}
          onClose={closePicker}
        />
        <BuilderPicker
          open={pickingBuilder}
          builder={builder}
          links={links}
          anchor={builderChipRef.current}
          onPick={(next) => { setBuilder(next); setMissed(false); setError(null); setPickingBuilder(false); toField(); }}
          onClose={closeBuilderPicker}
        />
        {/* The conversation composer's card (./composer.tsx), piece for piece. */}
        <div className="messages-composer-card">
          {/* The files staged for the first message, as a reply thread draws
              them: name, size, and a × that takes it back off. */}
          {object ? (
            <div className="messages-pending-object" data-bot-new-thread-object={object.type}>
              <span aria-hidden="true">◆</span>
              <span className="truncate">{pendingObjectLabel(object, stagedCard)}</span>
              <button type="button" onClick={() => { setObject(null); setPrompt(null); }} aria-label={t('messages:composer.removeSharedItem')}>×</button>
            </div>
          ) : null}
          {staged.length ? (
            <div className="dc-attach-strip dc-attach-strip-active">
              <PendingStripRows items={staged} onRemove={removeStaged} />
              {uploading ? <span className="dc-attach-uploading">{t('messages:composer.uploading', { count: uploading })}</span> : null}
            </div>
          ) : null}
          <div className="messages-composer-row flex items-end gap-1.5" data-stacked={stacked ? '' : undefined}>
            <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { void addFiles([...(event.target.files || [])]); event.target.value = ''; }} />
            {/* The same "+" and menu a reply thread offers. The cap disables the
                Attach files ROW, never the "+" itself. */}
            <div className="messages-composer-add">
              <button ref={addBtnRef} type="button" className="messages-composer-action" onClick={() => setAddOpen((open) => !open)} aria-haspopup="menu" aria-expanded={addOpen} aria-label={t('messages:composer.addToMessage')} title={t('messages:composer.addToMessage')}><PlusIcon aria-hidden="true" /></button>
              {addOpen ? (
                <div ref={addMenuRef} className="messages-composer-menu" role="menu" aria-label={t('messages:composer.addToMessage')} {...addPanelProps}>
                  <button type="button" role="menuitem" disabled={attachments.length + uploading >= MAX_ATTACHMENTS} onClick={() => { setAddOpen(false); fileRef.current?.click(); }}>
                    <PaperClipIcon aria-hidden="true" />
                    <span>{t('messages:composer.attachFiles')}</span>
                  </button>
                </div>
              ) : null}
            </div>
            <textarea
              ref={inputRef}
              dir="auto"
              className="messages-composer-input"
              value={words}
              rows={1}
              maxLength={8000}
              placeholder={own ? t('messages:newThread.builder.placeholder') : (object && prompt) || (workshop ? t('messages:newThread.workshop.placeholder') : t('messages:newThread.placeholder'))}
              aria-label={own ? t('messages:newThread.builder.placeholderLabel', { builder: ownName }) : t('messages:newThread.placeholder')}
              onChange={(e) => setWords(e.currentTarget.value)}
              onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void addFiles(files); } }}
              onKeyDown={(e) => {
                // Enter sends where there is a keyboard, as in every message box (lib/enter-sends.ts).
                if (enterSends(e.nativeEvent)) { e.preventDefault(); void send(); }
              }}
            />
            <SpeakButton scope="messages:new-thread" getText={() => inputRef.current?.value || ''} onText={setWords} maxLength={8000} onBusyChange={setDictating} disabled={busy} />
            {own ? (
              // Not a send: it opens the product, so it says Open and wears the leaving-arrow.
              <button type="submit" className="messages-send messages-send-open" onMouseDown={(event) => event.preventDefault()} disabled={dictating || links.phase === 'loading' || !words.trim()} aria-label={t('messages:newThread.builder.open', { builder: ownName })} data-bot-new-thread-open={own}>
                <span>{t('messages:newThread.builder.openShort')}</span>
                <ArrowTopRightOnSquareIcon aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" className="messages-send" onMouseDown={(event) => event.preventDefault()} disabled={busy || queued || dictating || uploading > 0 || (!words.trim() && !attachments.length && !object)} aria-busy={busy || queued || undefined} aria-label={t('messages:composer.send')} title={enterKey ? t('messages:composer.sendShortcut') : undefined} data-bot-new-thread-send="" data-bot-new-thread-queued={queued ? '' : undefined}>
                <ArrowUpIcon aria-hidden="true" />
              </button>
            )}
          </div>
          {error ? <InlineError className="mt-1 text-xs" message={error} /> : null}
          {/* The page could not say which chat is the bot's (ChatOpening): said in place, with Try again; the box keeps its words. */}
          {!error && !conversationId && opening.failed ? (
            <InlineError className="mt-1 text-xs" message={t('messages:store.error.loadThread')} onRetry={opening.retry || undefined} rootAttrs={{ 'data-bot-chat-failed': '' }} />
          ) : null}
          {keysHint ? <p className="mt-1 px-3 text-end text-[11px] leading-[15px] text-zinc-500 dark:text-zinc-400" data-enter-hint="">{t('messages:composer.newLineHint')}</p> : null}
          <div className="messages-composer-count mt-1 px-1 flex justify-end h-[15px]" data-near-limit={nearLimit ? '' : undefined} aria-hidden={!words.length}><span className={`text-[10px] leading-[15px] ${nearLimit ? 'text-amber-800 dark:text-amber-300' : 'text-zinc-500 dark:text-zinc-400'}`}>{words.length ? `${words.length}/8000` : ''}</span></div>
        </div>
        {drop.dragging ? <DropOverlay className="messages-drop-overlay" /> : null}
      </ChatComposerBar>
  );

  const liveLabel = t('messages:newThread.live.startLabel', { app: appName });
  const startLiveNow = () => { void startLive(); };

  return (
    <aside className="messages-reply-pane platform-kb-column dc-lift dc-lift-session" aria-label={t('messages:newThread.title')} data-bot-new-thread-pane="" data-bot-new-thread-docked={docked ? '' : undefined} data-bot-new-thread-own={own || undefined} data-bot-new-thread-setup={setup ? builder : undefined} data-bot-new-thread-look={workshop ? 'workshop' : undefined} data-bot-new-thread-waiting={conversationId ? undefined : ''}>
      {workshop && !showList ? null : (
      <ThreadHeader
        lead={(
          <>
            {showList ? (
              <button type="button" className="messages-thread-action messages-thread-back" data-reply-show-list=""
                aria-label={t('messages:ai.list.show')} title={t('messages:ai.list.show')}
                onClick={restoreList}>
                <ListBulletIcon aria-hidden="true" />
              </button>
            ) : null}
          </>
        )}
        text={(
          <>
            <div className="messages-thread-name">{setup ? t('messages:newThread.builder.setup.title', { builder: ownName }) : t('messages:newThread.title')}</div>
            <div className="messages-thread-sub">
              {setup
                ? t('messages:newThread.builder.setup.sub')
                : own ? t('messages:newThread.builder.sub', { builder: ownName, product: BUILDER_PRODUCT[own] })
                // The button shares the head's one line with these words, so they are the short ones:
                // in a narrow column the long line was cut to "With Homeroom bo…" beside it.
                : liveInHead ? t('messages:newThread.barSub') : t('messages:newThread.sub')}
            </div>
          </>
        )}
        actions={(
          <>
            {liveInHead ? (
              <Button type="button" variant="unstyled" size="none" ink="none" className="messages-live-start" data-bot-new-thread-live="" disabled={holding}
                aria-label={liveLabel}
                title={liveLabel}
                // The field keeps the keyboard if it had it.
                onMouseDown={(event) => event.preventDefault()}
                onClick={startLiveNow}>
                <PlayIcon aria-hidden="true" />
                <span>{t('messages:newThread.live.button')}</span>
              </Button>
            ) : null}
            {/* Docked (the Workshop's column, on either page), Back and the list are the way out. */}
            {docked ? null : (
              <button type="button" className="messages-thread-action" aria-label={t('messages:newThread.close')} title={t('messages:newThread.close')} onClick={() => closeNewThread()}>
                <XIcon aria-hidden="true" />
              </button>
            )}
          </>
        )}
      />
      )}
      {/* Claude Code or ChatGPT picked, and Homeroom's connector is not in it
          yet: the steps to add it, where the starts and the box go. Those two
          stay mounted behind it (app.css hides them), so what was typed is
          still there once it is connected. */}
      {setup && own ? (
        <BuilderSetup
          builder={own}
          checking={links.phase === 'loading'}
          missed={missed}
          onCheck={() => { void checkAgain(); }}
          onUseBot={() => { setBuilder('homeroom'); setMissed(false); toField(); }}
        />
      ) : null}
      {/* A thread's foot, as every chat's (@/components/ui/chat, "A chat's
          foot"), with no typing line: nobody else is in a thread that does
          not exist yet. The starts sit in the middle of it, where the first
          message will land (app.css "THE BLANK THREAD'S OPENING"). */}
      {workshop ? (
        <div ref={scroller} className="messages-ws-ask platform-safe-scroll" data-bot-new-thread-start="">
          <div className="messages-ws-ask-card">
            <div className="messages-ws-ask-hello">
              <img src={BOT_AVATAR} alt="" />
              <h2 className="messages-ws-ask-title">
                {project ? t('messages:newThread.workshop.title', { app: appName }) : t('messages:newThread.workshop.titleAny')}
              </h2>
            </div>
            {composerBar}
            <div className="messages-ws-starts" role="group" aria-label={t('messages:newThread.starts.label')} data-bot-new-thread-starts="">
              {WORKSHOP_STARTS.map((chip) => {
                const start = pills.find((one) => one.key === chip.key);
                if (!start) return null;
                const button = (
                  <button
                    key={chip.key}
                    type="button"
                    className="messages-ws-start"
                    data-bot-new-thread-opener={start.key}
                    data-bot-new-thread-kind={start.kind}
                    aria-pressed={begun?.key === start.key}
                    // The field keeps the keyboard if it had it.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => begin(start)}
                  >
                    <start.Icon aria-hidden="true" />
                    <span>{t(chip.label)}</span>
                  </button>
                );
                // The live start, where it is offered, before Ask a question.
                return chip.key === 'ask' && liveInHead ? [(
                  <button
                    key="live"
                    type="button"
                    className="messages-ws-start"
                    data-bot-new-thread-live=""
                    disabled={holding}
                    aria-label={liveLabel}
                    title={liveLabel}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={startLiveNow}
                  >
                    <PlayIcon aria-hidden="true" />
                    <span>{t('messages:newThread.workshop.starts.live')}</span>
                  </button>
                ), button] : button;
              })}
              {/* A change already built as a pull request (#687): no chat is
                  started, so it opens its own dialog (../dialogs/import-pr.tsx).
                  It was a row of the hub's ⋯ until 16 Dec 2026. */}
              {canImportPr(project) ? (
                <button
                  type="button"
                  className="messages-ws-start"
                  data-bot-new-thread-import-pr=""
                  disabled={holding}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { (window as any).AppView?.openImportPrModal?.(); }}
                >
                  <GitHubIcon aria-hidden="true" />
                  <span>{t('messages:newThread.workshop.starts.importPr')}</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : scroll}
      {workshop ? null : composerBar}
    </aside>
  );
}

