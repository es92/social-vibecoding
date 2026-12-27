/**
 * THE LIST'S CHAT, BESIDE IT (30 Nov 2026). On a wide window the place
 * beside a project's All items list (./board-list.tsx) holds what the
 * Homeroom bot tab's column holds: a new chat set to this project whenever
 * nothing else is open there, or one of the viewer's own private threads,
 * opened from its row. As on the tab (THE COLUMN IS NEVER EMPTY BESIDE THE
 * LISTS, ../../ai/index.tsx, #7039) the new chat is the column's resting
 * state: nothing is made until its first message, and closing a thread lands
 * on a new chat again. An item opened from the list (a request, a change, a
 * decision) takes the column's place in the Workshop's own panel
 * (../workshop/side-panel.tsx), and closing it brings the chat back.
 *
 * IT IS THE TAB'S OWN CHAT. The chat with the bot (../../messages
 * EmbeddedConversation, threads only) is mounted here as a second page that
 * embeds it, named 'workshop' (../../messages/store.ts `host`): only the page
 * on screen draws it, and a page leaving gives back only what it holds, so
 * this column and the tab's take turns and never close each other's thread.
 * The tab's copy is named 'ai'.
 *
 * Into <body>, as the item's panel and the empty box are (./beside.tsx): the
 * Workshop sits inside the page's frosted layers, whose transforms would make
 * `position: fixed` relative to them. app.css draws what is inside it by the
 * tab's column rules, scoped to `#dev-ws-chat` too.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { EmbeddedConversation } from '../../messages';
import { EditorInMenu } from '../../messages/editor-button';
import { keptConversations, openBotConversation } from '../../messages/api';
import {
  ChatOpening, NewThreadDocked, NewThreadLook, closeNewThread, newThreadIn, newThreadOutdated, startNewThread, startPendingNewThread, useNewThread, useNewThreadCloses, useNewThreadPending,
  type NewThreadPreset,
} from '../../messages/new-thread';
import { closeThread, useMessagesSnapshot } from '../../messages/store';
import type { MessagesSnapshot, ReplyThreadState } from '../../messages/types';
import { knownBotConversation, noteBotConversation } from '../../ai/door';
import { liveStartWaiting } from '../../messages/new-chat-carry';
import { ListScopeContext } from '../../ai/list-closed';
import { PHONE_QUERY } from '../../ai/phone';
import { closeDetail, detailEntry, useDetail, useDetailLayout, type DetailEntry } from '../../ai/detail';
import { WORKSHOP_FLOORS } from '../../detail/arrangement';
import { DetailPane } from '../../detail/detail-pane';
import { SidePanelDivider } from '../../side-panel/side-panel';
import { MIN_PANEL_W, WS_PREVIEW_WIDTH_KEY, inlineStartOf, probeLayout } from '../../side-panel/resize';
import { useMessages } from '../../../lib/i18n/react';
import { WS_LIST, restoreWsList, useWsPreview } from '../workshop/list-closed';
import { chatProjectOf, followThreadAddress, noteChatProject, noteWorkshopChatRoot, restoreThreadAddress, restoreThreadAddressSoon } from '../workshop/thread-address';
import { SideDivider } from '../workshop/side-divider';

/** This page's name for the chat it embeds (../../messages/store.ts `host`). */
export const WORKSHOP_CHAT_HOST = 'workshop';

/** A place in the chat to open: one of the viewer's private threads, at a message of it when one is named. */
export interface ChatAt {
  threadRootId: number | null;
  focusMessageId: number | null;
}

/**
 * How long a page waits to hear which chat is the bot's before the column
 * says it could not open it (11 Dec 2026). The column is drawn all the
 * while; an answer that comes later still lands.
 */
export const BOT_CHAT_PATIENCE_MS = 15000;

/** The chat this device already knows to be the bot's: the one the shell noted, else Messages' list as this device kept it. */
export function botChatOnDevice(): number | null {
  return knownBotConversation()
    || keptConversations()?.find((item) => item.homeroomBot && item.kind !== 'channel')?.id
    || null;
}

/**
 * Ask which chat is the signed-in person's with the bot (POST
 * /api/conversations/homeroom-bot, B8: found, or made the first time), and
 * hear the answer: `onChat` with the server's chat, else, when it fails or
 * says nothing in BOT_CHAT_PATIENCE_MS, the one this device knows; `onFailed`
 * when neither can say. An answer after that still calls `onChat`. Returns a
 * function that stops listening.
 */
export function askBotChat(onChat: (id: number) => void, onFailed: () => void): () => void {
  let live = true;
  const fallBack = () => {
    if (!live) return;
    const known = botChatOnDevice();
    if (known) onChat(known);
    else onFailed();
  };
  const late = setTimeout(fallBack, BOT_CHAT_PATIENCE_MS);
  void openBotConversation().then((id) => {
    if (!live) return;
    clearTimeout(late);
    if (id) onChat(id);
    else fallBack();
  }, () => {
    clearTimeout(late);
    fallBack();
  });
  return () => { live = false; clearTimeout(late); };
}

/** The signed-in person's chat with the bot, as a page asks for it (useBotChatId). */
export interface BotChat {
  /** The chat, once known; null until then, and for a guest. */
  botId: number | null;
  /** Nothing said which chat it is (askBotChat): the column says so, with Try again. */
  failed: boolean;
  /** Ask again. */
  retry: () => void;
}

/**
 * The signed-in person's chat with the bot, asked for once the list wants
 * it (`wanted`): the one the shell already knows, else the server's answer
 * (askBotChat). The column is drawn while it is asked for (BesideChat), so
 * the wait is never a white column.
 */
export function useBotChatId(wanted: boolean): BotChat {
  const [botId, setBotId] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!wanted || botId || typeof window === 'undefined') return undefined;
    const known = knownBotConversation();
    if (known) { setBotId(known); return undefined; }
    return askBotChat((id) => {
      noteBotConversation(id);
      setFailed(false);
      setBotId(id);
    }, () => setFailed(true));
  }, [wanted, botId, asked]);
  const retry = useCallback(() => { setFailed(false); setAsked((n) => n + 1); }, []);
  return { botId, failed: failed && !botId, retry };
}

/**
 * Pure: whether the detail open now is this chat's thread's, to draw beside
 * it: a design's preview or a request draft said in the thread on screen,
 * as the bot tab draws one only beside its own thread; or a live draft's
 * running preview (kind `preview`, ../../staging/placement.ts), which opens
 * the column for the staging overlay to stand over. It used to find no
 * column here and take the whole window.
 */
export function chatPreviewHere(entry: Pick<DetailEntry, 'kind' | 'ref'> | null | undefined, botId: number, rootId: number | null | undefined): boolean {
  if (!entry || !rootId) return false;
  if (entry.kind === 'preview') return true;
  if (entry.kind !== 'design' && entry.kind !== 'draft') return false;
  return entry.ref.conversationId === botId && entry.ref.rootId === rootId;
}

/**
 * Pure (11 Dec 2026, #7651): whether the open thread belongs to another
 * project than this column's. True only when the thread was recorded for a
 * project (`owner`), this column is for one (`project`) and they differ —
 * and not when the person asked for it here (a row of this list, its link),
 * which always opens and becomes this project's thread.
 */
export function threadFromElsewhere(owner: string | null | undefined, project: string | null | undefined, askedHere: boolean): boolean {
  if (askedHere) return false;
  if (!owner || !project) return false;
  return owner !== project;
}

/** The statuses that mean a thread will never open for this viewer: signed out, not theirs, or gone. */
const REFUSED_STATUSES = new Set([401, 403, 404]);

/**
 * Pure: whether a thread the address named cannot open at all (7 Dec 2026),
 * rather than merely failed to load this time. True only for a refusal —
 * 401 (signed out), 403 (not yours) or 404 (gone) — from the reply thread's
 * own read, or, when it has no state of its own, from the conversation-level
 * read beside it. A 5xx, a 429, a timeout and being offline are passing
 * failures: the thread keeps its address and offers Try again.
 */
export function threadRefused(
  thread: Pick<ReplyThreadState, 'errorStatus'> | null | undefined,
  snap: Pick<MessagesSnapshot, 'threadGone' | 'threadErrorStatus'>,
): boolean {
  if (thread) return thread.errorStatus != null && REFUSED_STATUSES.has(thread.errorStatus);
  if (snap.threadGone === 'missing') return true;
  return snap.threadErrorStatus != null && REFUSED_STATUSES.has(snap.threadErrorStatus);
}

/**
 * Whether the window is a phone's width now, read at once: the column is
 * never prerendered (it is portalled in on the client), so there is no first
 * paint to disagree with, and the head is drawn right from its first frame.
 */
function subscribePhone(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}
function phoneNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
}
function usePhoneWidth(): boolean {
  return useSyncExternalStore(subscribePhone, phoneNow, () => false);
}

/** The space above and below the resting chat's card that centres it on the list's column. */
export interface ListBand {
  top: number;
  bottom: number;
}

/**
 * THE RESTING CHAT IS CENTRED ON THE LIST (9 Dec 2026). The column is the
 * window's height and the list beside it is not, so the resting new chat's
 * card is centred on the list's own column, from the top of its head card
 * to the foot of its cards, rather than on the window. Pure: the space to
 * leave above and below the card in the chat's box (`ask`), from where the
 * list's column stands (`column`, unscrolled), both in the window's
 * coordinates. Null when the card (`card`, its height) would not fit in
 * that band: it is then centred in the column as before.
 */
export function listBand(ask: ListBand, column: ListBand, card: number): ListBand | null {
  const top = Math.max(0, Math.round(column.top - ask.top));
  const bottom = Math.max(0, Math.round(ask.bottom - Math.min(column.bottom, ask.bottom)));
  if (ask.bottom - ask.top - top - bottom < card) return null;
  return { top, bottom };
}

/** A section of the list (its `.board-card`) as the band reads it. */
export interface ListSection {
  /** Which section it is (`data-ai-sheet`). */
  key: string;
  /** Its height now. */
  height: number;
  /** It rests shut: shut, and its rows folded all the way away. */
  resting: boolean;
}

/**
 * THE CHAT HOLDS STILL AS THE LIST OPENS (9 Dec 2026). Pure: how tall the
 * list (`total`, its height now) stands with every section shut, which is
 * what the chat is centred on, so opening a section, or folding one away,
 * never moves it. A section that rests shut counts as it is and is kept in
 * `seen`; an open one, or one still folding, counts at the height it last
 * rested at, else at a resting sibling's (not Done's, which is taller),
 * else as it is. What the list holds besides its sections (the space
 * between them, what a search found) counts as it is.
 */
export function restingHeight(total: number, sections: readonly ListSection[], seen: Map<string, number>): number {
  let now = 0;
  for (const s of sections) {
    now += s.height;
    if (s.resting) seen.set(s.key, s.height);
  }
  const sibling = sections.find((s) => s.resting && s.key !== 'done')?.height;
  let rest = 0;
  for (const s of sections) rest += s.resting ? s.height : seen.get(s.key) ?? sibling ?? s.height;
  return total - now + rest;
}

/** The list's sections as they stand, for restingHeight. */
function sectionsOf(list: Element): ListSection[] {
  return [...list.querySelectorAll<HTMLElement>(':scope > .board-card')].map((el) => {
    const fold = el.querySelector('.board-card-fold');
    return {
      key: el.dataset.aiSheet || '',
      height: el.getBoundingClientRect().height,
      resting: el.dataset.boardCard === 'shut' && (!fold || fold.getBoundingClientRect().height < 0.5),
    };
  });
}

/** How far the list's page is scrolled: its nearest scrolling box's, else the window's. */
function scrolledBy(el: Element): number {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const y = getComputedStyle(box).overflowY;
    if ((y === 'auto' || y === 'scroll') && box.scrollHeight > box.clientHeight) return box.scrollTop;
  }
  return window.scrollY || 0;
}

/**
 * The band (above, `listBand`) for the chat in `aside`, measured again when
 * the list, its head card, the column or what the column holds changes, and
 * never as the page scrolls: it is where the list stands unscrolled, so the
 * card holds still while the list moves under the pointer. The list's foot
 * is where it rests with every section shut (`restingHeight`), so the card
 * holds still as a section opens and shuts too.
 */
function useListBand(aside: RefObject<HTMLElement | null>, on: boolean, root = WORKSHOP_LIST_ROOT): ListBand | null {
  const [band, setBand] = useState<ListBand | null>(null);
  useEffect(() => {
    if (!on || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') {
      setBand(null);
      return undefined;
    }
    let frame = 0;
    const seen = new Map<string, number>();
    const lead = () => document.querySelector(`${root} [data-ws-head-hero]`);
    const cards = () => document.querySelector(`${root} .board-list .ai-lists`);
    const measure = () => {
      frame = 0;
      const ask = aside.current?.querySelector('.messages-ws-ask');
      const card = ask?.querySelector<HTMLElement>('.messages-ws-ask-card');
      const top = lead();
      const list = cards();
      let next: ListBand | null = null;
      if (ask && card && top && list) {
        const by = scrolledBy(list);
        const box = ask.getBoundingClientRect();
        const rect = list.getBoundingClientRect();
        next = listBand(
          { top: box.top, bottom: box.bottom },
          { top: top.getBoundingClientRect().top + by, bottom: rect.top + by + restingHeight(rect.height, sectionsOf(list), seen) },
          card.offsetHeight,
        );
      }
      setBand((was) => (was?.top === next?.top && was?.bottom === next?.bottom ? was : next));
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const sizes = new ResizeObserver(soon);
    const watch = () => {
      sizes.disconnect();
      for (const el of [aside.current, lead(), cards(), aside.current?.querySelector('.messages-ws-ask-card')]) {
        if (el) sizes.observe(el);
      }
      soon();
    };
    // What the column holds comes and goes (a thread, the new chat), and the list mounts after it.
    const changes = new MutationObserver(watch);
    if (aside.current) changes.observe(aside.current, { childList: true, subtree: true });
    const page = document.querySelector(root);
    if (page) changes.observe(page, { childList: true });
    watch();
    window.addEventListener('resize', soon);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      changes.disconnect();
      window.removeEventListener('resize', soon);
    };
  }, [aside, on, root]);
  return band;
}

/** Where a project's Workshop list stands, which the resting chat is centred on. */
const WORKSHOP_LIST_ROOT = '#dev-workshop';

export function BesideChat({
  botId, slug, project = slug, at, over = false, arrived = null, onArrivedSettled, host = WORKSHOP_CHAT_HOST, preset, list = WORKSHOP_LIST_ROOT,
  failed = false, onRetry, threadWaiting = false,
}: {
  /**
   * The person's chat with the bot (useBotChatId). 11 Dec 2026: null while
   * the page still asks for it. The column is drawn all the same, from its
   * first frame: its new chat, typed in as ever (../../messages/new-thread.tsx
   * BEFORE THE CHAT IS KNOWN), or a quiet loading line where a thread is
   * asked for. It used to be mounted only once the answer came, and the
   * column stood white until then (seconds, on production at 2000px).
   */
  botId: number | null;
  /** Nothing could say which chat is the bot's (useBotChatId `failed`): the column says so in place. */
  failed?: boolean;
  /** Ask for it again (useBotChatId `retry`). */
  onRetry?: () => void;
  /**
   * The page holds a thread to open until the chat is known (All workshop
   * threads' address, `#workshop/thread/<n>`, ../../ai/index.tsx): the
   * column waits for it with a loading line, not a new chat.
   */
  threadWaiting?: boolean;
  /**
   * The project the list is of: a new chat here is set to it, as the tab's
   * is to the project picked there. Null on All workshop threads, the same
   * page with every project (../../ai/index.tsx), whose new chat is set by
   * `preset` and whose addresses are its own (#workshop/thread/<n>).
   */
  slug: string | null;
  /**
   * The project the column is for now (11 Dec 2026, #7651), when that is not
   * just `slug`: a thread this column opened for another project is closed
   * and a new chat set to this one takes its place. Null where it is for no
   * single project (All workshop threads' Any project, or several picked).
   */
  project?: string | null;
  /** The page that embeds the chat (../../messages/store.ts `host`): the Workshop's, or the bot page's 'ai'. */
  host?: string;
  /** What a new chat here is set to, when it is not just this project (All workshop threads: the one picked, or the item open). */
  preset?: () => NewThreadPreset;
  /** The list's page, whose head and cards the resting chat is centred on. */
  list?: string;
  /** A private thread a row of the list asked for (taken once, as the tab's `at` is). */
  at: ChatAt | null;
  /**
   * Drawn over the Workshop, not beside its List (4 Dec 2026): where there
   * is no room beside it (a narrower window, a phone, the board's columns),
   * the chat takes the Workshop's place and its heads' list button goes
   * back to it (../workshop/list-closed.ts showWsChatOver). There is no line
   * to drag: nothing stands beside the column.
   */
  over?: boolean;
  /**
   * A thread the address named (7 Dec 2026, `../workshop/thread-address.ts`):
   * `/app/<slug>/workshop/thread/<id>`. It is the one the column is about to
   * take, so a thread the viewer cannot open falls back to a new chat
   * quietly instead of drawing the failed one, and the caller hears when it
   * has settled (`onArrivedSettled`).
   */
  arrived?: number | null;
  /** The arrival has loaded or fallen back: one address does not outlive it. */
  onArrivedSettled?: () => void;
}): ReactNode {
  const snap = useMessagesSnapshot();
  const blank = useNewThread(botId);
  const here = botId != null && !!snap.route.embedded && snap.route.conversationId === botId && snap.route.host === host;
  const threadOpen = here && !!snap.route.threadRootId;
  const asideRef = useRef<HTMLElement | null>(null);
  const band = useListBand(asideRef, !over, list);
  // What a new chat here is set to: this project, or what the page says.
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const newChatPreset = (): NewThreadPreset => presetRef.current?.() ?? { project: slug, builder: 'homeroom' };
  // A PHONE'S HEAD (10 Dec 2026): over the Workshop on a phone a thread's head
  // is ≡, the bot's face, its name and ⋯. Its ✕ did what ≡ does (both go back
  // to the Workshop, the effect below), so it is not drawn there (app.css,
  // `#dev-ws-chat[data-ws-chat-over]`), and the Editor button is the ⋯'s first
  // item (../../messages/editor-button.tsx EditorInMenu), so the name has room.
  const phone = usePhoneWidth();
  const editorInMenu = over && phone;
  // A PREVIEW BESIDE THE THREAD (1 Dec 2026), as on the Homeroom bot tab: a
  // design's Open preview, or a request draft's, opens the one detail column
  // (../../ai/detail.ts, drawn by ../../detail/detail-pane.tsx) beside the
  // thread it was said in. Where the Workshop's room holds the List, the
  // thread and the preview, the three side by side, the List at its floor;
  // where it does not, the thread and the preview in halves and the List
  // stepped aside (../workshop/list-closed.ts), back when the preview closes.
  const t = useMessages('messages');
  const detail = useDetail();
  const layout = useDetailLayout('workshop');
  const rootId = threadOpen ? snap.route.threadRootId : null;
  const previewHere = botId != null && chatPreviewHere(detail, botId, rootId);
  useWsPreview(previewHere ? layout : null);
  // THE LINE BETWEEN THE THREAD AND ITS PREVIEW IS A BAR (6 Dec 2026), as
  // the tab's is (#6359): dragging it sets the preview's width and the thread
  // takes the rest. Its probe reads the preview's own box as the tab's does,
  // with the thread's floor as its neighbour — or, where the three columns
  // stand side by side, the List's and the thread's floors and the page's
  // chrome together, so the List keeps its own width while the bar is
  // dragged. In the whole-screen layout there is no line to hold.
  const previewRef = useRef<HTMLElement | null>(null);
  const wsPreviewProbe = useCallback(() => {
    const probe = probeLayout();
    const neighbourMin = layout === 'three'
      ? WORKSHOP_FLOORS.list + WORKSHOP_FLOORS.thread + WORKSHOP_FLOORS.chrome
      : WORKSHOP_FLOORS.thread;
    const pane = previewRef.current;
    const box = pane ? pane.getBoundingClientRect() : null;
    if (!box || box.width <= 0) return { ...probe, neighbourMin, selfMin: MIN_PANEL_W };
    return { ...probe, neighbourMin, selfMin: MIN_PANEL_W, endAt: inlineStartOf(box) + box.width };
  }, [layout]);
  // The preview is its thread's: another thread, or the chat leaving (an
  // item opened from the List takes the column), closes it, so it never
  // stands beside a page it was not opened from.
  useEffect(() => () => {
    const entry = detailEntry();
    if (!entry || !rootId) return;
    if (entry.kind === 'preview' || ((entry.kind === 'design' || entry.kind === 'draft') && entry.ref.conversationId === botId && entry.ref.rootId === rootId)) closeDetail();
  }, [botId, rootId]);
  // A thread a row asked for counts as open until the chat has taken it, so
  // the resting new chat below does not close it on its way in. It is taken
  // in the render that first sees it (not after), so #7651's check below sees
  // the ask before the layout effect runs; the effect below clears it once
  // the chat has it, and a page that keeps `at` (All workshop threads) does
  // not keep it counting as asked.
  const asked = useRef<number | null>(null);
  const atActive = useRef<number | null>(null);
  const atRoot = at?.threadRootId ?? null;
  if (atActive.current !== atRoot) { atActive.current = atRoot; asked.current = atRoot; }
  // THIS PROJECT'S CHAT ONLY (11 Dec 2026, #7651). The messages store outlives
  // a project change, so a thread opened in one project's Workshop was still
  // drawn beside another's list, and its address written under the wrong
  // project. A thread the person asked for here (a row, its link) is always
  // this column's; any other thread recorded for another project is closed
  // before paint and replaced by a new chat set to this project.
  const askedHere = threadOpen && rootId != null && (rootId === asked.current || rootId === arrived);
  const foreign = threadOpen && threadFromElsewhere(chatProjectOf(host, rootId as number), project, askedHere);
  const replacing = useRef(false);
  useLayoutEffect(() => {
    if (!foreign) return;
    replacing.current = true;
    closeThread();
  }, [foreign]);
  // NEVER EMPTY: a new chat set to this project whenever nothing else is
  // open in the column, as the tab's column does (#7039).
  // Over the Workshop (`over`) a thread that is closed goes back to the
  // Workshop it was opened from, rather than leaving a new chat nobody asked
  // for in its place: there the column is a visit, not a standing place.
  const hadThread = useRef(false);
  // Asked again when the new chat is closed under it, seen by a render or not.
  const closes = useNewThreadCloses();
  useEffect(() => {
    // Before the chat is known, the new chat is the layout effect's below.
    if (botId == null) return;
    if (threadOpen && snap.route.threadRootId === asked.current) asked.current = null;
    const closed = hadThread.current && !threadOpen;
    hadThread.current = threadOpen;
    // Another project's thread was closed above: this column gets a new chat
    // set to the project it is for, even over the Workshop (that is a page
    // move, not a person closing a thread). startNewThread takes any carry
    // waiting, as the live start below does.
    if (replacing.current) {
      if (threadOpen) return;
      replacing.current = false;
      startNewThread(botId, newChatPreset());
      return;
    }
    // A LIVE START IS WAITING (Open editor, 6 Dec 2026): start the chat that
    // takes it even where a new chat is already open and resting here —
    // startNewThread hands it the carry, so the preview starts at once
    // rather than being left untaken (../../messages/new-chat-carry.ts).
    if (!threadOpen && !asked.current && liveStartWaiting()) {
      startNewThread(botId, newChatPreset());
      return;
    }
    // newThreadIn: the new chat drawn before the chat was known, which the
    // chat took over in this same commit (../../messages EmbeddedConversation).
    if (blank || newThreadIn() === botId || threadOpen || asked.current) return;
    if (over && closed) { restoreWsList(); return; }
    startNewThread(botId, newChatPreset());
  }, [botId, slug, blank, closes, threadOpen, snap.route.threadRootId, at, over]);
  // BEFORE THE CHAT IS KNOWN (11 Dec 2026): the new chat is open in the
  // column from its first frame (a layout effect, so the frame before it is
  // never painted), set as it will be. Typing, the starts, About and Agent
  // work at once; what needs the chat waits in place. A thread asked for
  // meanwhile (a row, an address) waits under a loading line instead.
  // It is this page's own (`host`): another page's column, up for a moment
  // while one screen gives way to the other, neither takes it nor closes it.
  const waiting = useNewThreadPending(host);
  const threadAsked = threadWaiting || at?.threadRootId != null || arrived != null;
  const arriving = useRef(true);
  useLayoutEffect(() => {
    const back = arriving.current;
    arriving.current = false;
    if (botId != null) return;
    if (threadAsked) { if (waiting) closeNewThread(host); return; }
    if (!waiting || (back && newThreadOutdated(host))) startPendingNewThread(host, newChatPreset());
  }, [botId, host, waiting, closes, threadAsked]); // eslint-disable-line react-hooks/exhaustive-deps
  // THE ADDRESS FOLLOWS THE THREAD (7 Dec 2026), as the side panel's follows
  // its item (#6110, public/js/app-view.js). A row, a door or a new chat's
  // first message makes the column's thread the address
  // (`/app/<slug>/workshop/thread/<id>`); closing it, or New chat, puts the
  // Workshop's own address back. `followThreadAddress` writes only from the
  // Workshop's address or the same project's thread address, so a panel
  // item's address is never overwritten.
  // The root is also reported to `noteWorkshopChatRoot`: the Workshop needs
  // it after this component has gone (an item taking the column), and a
  // close while it is still here tells the Workshop that root is done.
  const hadOpenThread = useRef(false);
  useEffect(() => {
    // All workshop threads (no project) writes its own addresses (../../ai/index.tsx).
    if (!here || slug == null) return;
    // Another project's thread (#7651) is never followed or noted here: its
    // address stays that project's, and the close above gives this column a
    // new chat instead.
    if (foreign) return;
    if (threadOpen && rootId) {
      followThreadAddress(slug, rootId);
      noteWorkshopChatRoot(slug, rootId);
    } else if (hadOpenThread.current) {
      restoreThreadAddress(slug);
      noteWorkshopChatRoot(slug, null);
    }
    hadOpenThread.current = threadOpen;
  }, [here, threadOpen, rootId, slug, foreign]);
  // WHICH PROJECT THE OPEN THREAD IS THIS COLUMN'S FOR (#7651). A thread the
  // person asks for here (a row, its link) is recorded for this project even
  // when it was first opened under another; the tab's and the Workshop's
  // records are kept apart by `host`.
  useEffect(() => {
    if (!threadOpen || !rootId || foreign) return;
    noteChatProject(host, rootId, project);
  }, [host, rootId, project, threadOpen, foreign]);
  // Leaving the column (another place, an item in the panel, the page gone):
  // the Workshop's address comes back, unless something else has written its
  // own over it.
  // 10 Dec 2026: a task later, so a page written in the same task (Open the
  // app, another place) leaves the thread's entry at its own address for
  // Back to reopen (../workshop/thread-address.ts restoreThreadAddressSoon).
  const slugForAddress = useRef(slug);
  slugForAddress.current = slug;
  // (All workshop threads mounts the column with no project: its own
  // #workshop addresses say where the thread is, ../../ai/index.tsx.)
  useEffect(() => () => { if (slugForAddress.current != null) restoreThreadAddressSoon(slugForAddress.current); }, []);
  // A THREAD THE ADDRESS NAMED THAT CANNOT OPEN (7 Dec 2026: somebody else's
  // root id, a thread gone, signed out) falls back to the column's new chat,
  // quietly: the failed thread is not drawn (a layout effect keeps the
  // correction ahead of the paint) and the address goes back above. Only an
  // arrival goes this way; a thread opened from a row keeps its own answer.
  const arrivalThread = arrived != null && snap.thread && snap.thread.rootId === arrived ? snap.thread : null;
  useLayoutEffect(() => {
    if (arrived == null) return;
    const openRoot = snap.route.threadRootId;
    if (openRoot === arrived) {
      // Only a refusal falls back to a new chat (7 Dec 2026). A thread that
      // could not be read for a passing reason (offline, a 5xx, a 429, a
      // timeout) keeps its address and its own error with Try again, and the
      // arrival stays pending until a read succeeds or is refused.
      const failed = threadRefused(arrivalThread, snap);
      if (failed) {
        onArrivedSettled?.();
        closeThread();
        return;
      }
      if (arrivalThread && !arrivalThread.loading && !arrivalThread.error) onArrivedSettled?.();
      return;
    }
    // The chat moved on to something else (a row, New chat): the arrival is
    // spent. While the route is still between the page and the thread
    // (nothing embedded yet), it is not.
    if ((at?.threadRootId ?? null) !== arrived) onArrivedSettled?.();
  }, [arrived, snap.route.threadRootId, snap.threadGone, snap.threadErrorStatus, at, arrivalThread?.loading, arrivalThread?.error, arrivalThread?.errorStatus, arrivalThread?.messages.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const opening = useMemo(() => ({ failed: botId == null && failed, retry: onRetry || null }), [botId, failed, onRetry]);
  if (typeof document === 'undefined') return null;
  // The resting chat's card centred on the list's column (useListBand, above).
  const bandStyle = band ? { '--ws-band-top': `${band.top}px`, '--ws-band-bottom': `${band.bottom}px` } as CSSProperties : undefined;
  return createPortal((
    <aside id="dev-ws-chat" className="dev-ws-side dev-ws-side-chat" data-ws-side-chat="" data-ws-chat-over={over ? '' : undefined} ref={asideRef} style={bandStyle}>
      {over ? null : <SideDivider />}
      <div className="ai-main-pane" data-ai-main="" data-ai-column={blank || (botId == null && waiting) ? 'new' : threadOpen ? 'thread' : undefined}>
        {/* The column's resting new chat has no ✕ of its own (NewThreadDocked), as on the tab.
            Its heads' list button brings back the Workshop's list, not the tab's (1 Dec 2026). */}
        <ListScopeContext.Provider value={WS_LIST}>
          {/* 10 Dec 2026: a phone's head over the Workshop holds the editor in its ⋯ (editorInMenu, above). */}
          <EditorInMenu.Provider value={editorInMenu}>
            {/* 9 Dec 2026: the resting new chat in the Workshop's own look, one short card (../../messages/new-thread.tsx NewThreadLook). */}
            <NewThreadLook.Provider value="workshop">
              <NewThreadDocked.Provider value>
                {/* 11 Dec 2026: what the page knows of its ask for the chat, for the column drawn before it is known. */}
                <ChatOpening.Provider value={opening}>
                  <EmbeddedConversation conversationId={botId} active at={at} threadsOnly host={host} />
                </ChatOpening.Provider>
              </NewThreadDocked.Provider>
            </NewThreadLook.Provider>
          </EditorInMenu.Provider>
        </ListScopeContext.Provider>
      </div>
      {previewHere && detail ? (
        <section
          className="dev-ws-chat-preview"
          data-ws-chat-preview={layout}
          ref={previewRef}
          id="dev-ws-chat-preview"
          aria-label={detail.kind === 'draft' ? t('messages:draft.pane.label') : t('messages:design.pane.labelOpening')}
        >
          {layout === 'full' ? null : (
            <SidePanelDivider
              panelRef={previewRef}
              shown
              id="ws-preview-divider"
              controls="dev-ws-chat-preview"
              widthKey={WS_PREVIEW_WIDTH_KEY}
              probe={wsPreviewProbe}
            />
          )}
          <ListScopeContext.Provider value={WS_LIST}>
            <DetailPane layout={layout} card />
          </ListScopeContext.Provider>
        </section>
      ) : null}
    </aside>
  ), document.body);
}
