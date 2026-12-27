/**
 * #ai-screen — All workshop threads (#workshop): the person's work with
 * Homeroom bot across every project, and their private threads with it.
 * Needs you here is only the threads you are in; Communities › Needs you has
 * every decision you owe.
 *
 * ONE WORKSHOP SHELL (10 Dec 2026). This page is a project's Workshop with
 * every project in it, drawn by the Workshop's own parts, so a change to the
 * Workshop's list reaches it too:
 *
 *   ┌ [◉] All projects ⌄            ┐┌                                  ┐
 *   │     All workshop threads      ││      What should change?          │
 *   │ [        + New chat        ]  ││  [ Tell Homeroom bot what to …  ]  │
 *   │ [ 🔍 Search requests, …     ]  ││                                   │
 *   │ Filters ⌄                     ││                                   │
 *   │ ⌄ NEEDS YOU 2                 ││                                   │
 *   │   🔒 Earlier chat       Read  ││                                   │
 *
 *   - the pane (../dev-board/list/list-pane.tsx, ./lists.tsx): the
 *     Workshop's title line with the project picker where the Workshop names
 *     its project (./all-projects-head.tsx), New chat across it, the search
 *     and the filters; the cards under it (TaskCards, the Workshop's look);
 *   - the page around it: the Workshop's List root, so app.css draws both by
 *     one set of rules (THE WORKSHOP IS ONE CARD, ALL WORKSHOP THREADS IS THE
 *     WORKSHOP);
 *   - the chat (../dev-board/list/beside-chat.tsx): beside the list from
 *     1180px, its resting state a new chat; over the list below that, a
 *     phone included, its head's list button or Back bringing the list back.
 *
 * What is this page's own: the data (the person's threads across projects,
 * GET /api/ai/work and the threads' Needs you feed), the project picker and
 * its address (`?project=`, ./filter-address.ts), the doors and addresses
 * (./door.ts: #workshop/thread/<n>, /request/<slug>/<n>, /new…),
 * History, Waiting on you, In progress and Done's weeks (./week-page.tsx),
 * and the search of what was said (./search.ts). A row says which project
 * it belongs to.
 *
 * A REQUEST, A CHANGE OR A DECISION opens in the column, in the shell's side
 * panel, which holds a page of any project, standing where the Workshop's
 * column does: beside the list where there is room for it, over the list
 * where there is not, a phone included, as a thread does (11 Dec 2026: the
 * item's own page is retired; its own address opens its project's Workshop
 * with it beside that list, the other view of threads, ./door.ts). The
 * pill's × or Back brings the list back. A plan, or a change's before and
 * after, read beside that page shares the card with it in halves.
 *
 * THE CHAT IS MOUNTED THREADS ONLY (../messages EmbeddedConversation
 * `threadsOnly`, host 'ai'): the conversation's own stream is never read,
 * drawn or marked read. A thread marks itself read when it is drawn, and
 * its row here carries its own new mark.
 *
 * NEW CHAT opens "What should change?" with its project already set: the
 * page open in the column carried as the attached item, else the one
 * project picked here, else the project page the person last left
 * (../workshop/community-scope.ts), else Any project. Nothing is saved until
 * the first message is sent, which makes the thread.
 *
 * THE FIRST RENDER IS THE PRERENDER: the screen hidden, the bot's name and
 * no rows. The lists load in effects once the screen is shown to somebody
 * signed in, and the chat exists only after mount. While the screen is up
 * they are read again whenever a thread they list moves (./live.ts), not
 * only when it is shown again.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { SearchIcon, XIcon } from '@/components/ui/icons';

import { pushDismissible } from '../../lib/back-stack';
import { useMessages } from '../../lib/i18n/react';
import { KEPT_DRAW_MS, keepCopy, keptCopy } from '../../lib/kept-copies';
import { FRESH } from '../../lib/live-reads';
import { threadListPaths } from './tally';
import { useStoreState } from '../../lib/use-store-state';
import { useVisibility, useVisibilityHiddenClass } from '../../lib/visibility-store';
import { closeNewThread, startNewThread, startPendingNewThread, useNewThread, type NewThreadPreset } from '../messages/new-thread';
import { noteRowTitle, noteThreadNames } from '../messages/private-thread-bar';
import { closeThread, loadConversations, useMessagesSnapshot } from '../messages/store';
import { sidePanelStore } from '../side-panel/store.js';
import { columnAddress, columnKey, pageProject, routeOf, type Column, type ColumnDetail } from './column';
import {
  BOT_TAB, botDetailAt, botItemFromRoute, botItemRoute, botTabAddress, botTabAt, noteBotConversation, useBotTabAsk,
  type BotAt, type BotItem,
} from './door';
// The old Main Chat addresses, and a message named without its thread: the
// router hands them to this module's doors (window.UsernodeReact.ai.openOld).
import { oldAddressPending } from './where';
import { useLiveLists, withoutVoted, type Voted } from './live';
import { AiLists } from './lists';
import { postMentionDismiss } from './mention-dismiss';
import { bareTab, historyAsked, isBotTabHash, kindOf, progressAddress, progressAsked, projectsOf, waitingAddress, waitingAsked, withFilter, type HistoryKind } from './filter-address';
import { useHistory, useHistoryWeek, useHistoryWeeks, type HistoryRow } from './history';
import { TabEarlierWeeks, TabWeekPage, WEEKS_ADDRESS, weekAddress, weekAsked, weekFor, weeksAsked } from './week-page';
import type { SinceWeek } from '../dev-board/workshop/workshop';
import { cleanQuery, useBotSearch } from './search';
import { clearSearchMark, currentSearchMark } from './search-mark';
import { communityScopeStore } from '../workshop/community-scope';
import { BOT_SEARCH_SHORTCUT_KEYS, installBotSearchShortcut } from './search-shortcut';
import { useSearchHint } from '../home/search-hint';
import { usePhone } from './phone';
import { closeDetail, detailEntry, openDetail, useDetail } from './detail';
import { DetailPane } from '../detail/detail-pane';
import type { DetailLayout } from '../detail/arrangement';
import { BesideChat, askBotChat, type ChatAt } from '../dev-board/list/beside-chat';
import { NewChatLine } from '../dev-board/list/list-pane';
import { showWsChatOver } from '../dev-board/workshop/list-closed';
import { useSideRoomOf } from '../dev-board/workshop/side-room';
import { drawnListMarks, type ListMarks } from './list-marks';
import { handOverBootStandin } from './boot-standin';
import {
  applyWorkState, inProgress, liveThisWeek, movedSince, needsYou, owedCount, rankProjects, standingsOf, upNext, withoutDismissed, type AiApp, type AiThread, type AiWork, type NeedItem, type WorkRow,
} from './model';
import type { WorkStatePush } from '../../lib/work-state';
import { noteOpened, useListVisit } from './use-visit';
import { openedHistory, openedNeed, openedThread, visitSeen, withOpened, type OpenedEntry } from './visit';
import { readFixFlag, withFixFlag } from '../../lib/fix-flag';
import { withVoteTitles } from '../../lib/vote-title';
import { titledWork } from './desk';

function demoQuery(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('demo') === '1' ? '?demo=1' : '';
}

/** A read of the lists: its answer when it was one, and whether the server answered at all. */
interface ListRead<T> {
  data: T | null;
  reached: boolean;
}

async function readJson<T>(path: string, init?: RequestInit): Promise<ListRead<T>> {
  try {
    const res = await fetch(path, { ...init, credentials: 'same-origin' });
    return { data: res.ok ? ((await res.json()) as T) : null, reached: true };
  } catch {
    return { data: null, reached: false };
  }
}

/**
 * Why the lists show less than they should: nothing read and nothing kept
 * for one of them, with no answer from the server ('unreachable') or with
 * an error ('failed'). Null when every list has something to draw.
 */
export type ListsFailure = 'unreachable' | 'failed' | null;

function go(href: string | null): void {
  if (href && typeof window !== 'undefined') window.location.hash = href.replace(/^#/, '');
}

/**
 * The address says what the column shows, so a reload reopens it. Only while
 * the address is this page's.
 *
 * #7045: A ROW OPENED FROM THE LISTS IS A STEP BACK CAN UNDO. The address was
 * always replaced in place, so Back from a thread left the tab altogether
 * (on a phone, where the thread is the whole screen, that was the only Back
 * there is). Now the first thing opened from the bare tab is a new entry,
 * and closing it steps back onto the tab's own entry when that is the one
 * below (App._stepBackTo), so no second copy of the list is left behind.
 * One row to another, a filter, a detail: those still swap in place.
 */
let steppingBack = false;
function showAddress(href: string): void {
  if (typeof window === 'undefined' || !/^#workshop(\/|\?|$)/.test(window.location.hash)) return;
  // An address from before is still being resolved (./where.ts): the bar is
  // the server's to rewrite until it says where the address lands, and the
  // column's resting place (the bare tab) must not take it away first.
  if (oldAddressPending()) return;
  // A step back is on its way (history.back() lands a task later): the
  // address is about to be the tab's, and a second write now would step
  // back twice, off the tab.
  if (steppingBack) return;
  if (window.location.hash === href) return;
  const bare = (hash: string) => /^#workshop(\?|$)/.test(hash);
  const url = `${window.location.pathname}${window.location.search}${href}`;
  try {
    if (bare(window.location.hash) && !bare(href)) {
      // 12 Dec 2026: the tab's own entry stays the tab. The page the column
      // opened wrote itself onto it a moment ago (the side panel's `side=`),
      // before this entry of its own; left there, Back or Forward onto the
      // tab would open that page again (side-panel/controller.ts returnTo)
      // instead of closing the column (#6425).
      const kept = String(window.location.search || '').replace(/^\?/, '').split('&')
        .filter((part) => part && part.split('=', 1)[0] !== 'side').join('&');
      history.replaceState(history.state, '', `${window.location.pathname}${kept ? `?${kept}` : ''}${window.location.hash}`);
      history.pushState(history.state, '', url);
      return;
    }
    if (!bare(window.location.hash) && bare(href)) {
      const app = (window as { App?: { _stepBackTo?: (to: string) => boolean } }).App;
      if (app?._stepBackTo?.(href)) {
        steppingBack = true;
        const done = () => { steppingBack = false; };
        window.addEventListener('popstate', done, { once: true });
        window.setTimeout(done, 1500);
        return;
      }
    }
    history.replaceState(history.state, '', url);
  } catch { /* the column still shows it */ }
}

/** The side panel's controller (features/side-panel/), when the shell has one. */
function sidePanel(): {
  take?: (route: string, hint?: { place?: AiApp | null; label?: string | null } | null) => boolean;
  close?: () => void;
  /** Mobile 04: the page the panel took opens at this message of its thread. */
  revealMessage?: (slug: string, messageId: number) => void;
} | null {
  return typeof window === 'undefined' ? null : (window as any).UsernodeReact?.sidePanel || null;
}

/**
 * What a row opens, as the item a new chat's box can carry (the ◆ chip a
 * shared item gets): a request by its number, a change by its session, a
 * decision by its id. Null for a page that is none of those (a Workshop).
 */
export interface AboutItem {
  type: 'issue' | 'proposal' | 'governance';
  appSlug: string;
  issueNumber?: number;
  sessionId?: number;
  proposalId?: number;
  title: string | null;
}
export function aboutRow(row: { key?: string; href: string | null; title?: string | null; app: AiApp | null; change?: { id?: number } | null }): AboutItem | null {
  const slug = row.app?.slug;
  if (!slug) return null;
  const title = row.title || null;
  const issue = String(row.href || '').match(/^#?app\/[^/]+\/dev\/issues\/(\d+)$/);
  if (issue) return { type: 'issue', appSlug: slug, issueNumber: Number(issue[1]), title };
  const need = String(row.key || '').match(/^need:(proposal|governance):(\d+)$/);
  if (need?.[1] === 'proposal') return { type: 'proposal', appSlug: slug, sessionId: Number(need[2]), title };
  if (need?.[1] === 'governance') return { type: 'governance', appSlug: slug, proposalId: Number(need[2]), title };
  if (row.change?.id) return { type: 'proposal', appSlug: slug, sessionId: row.change.id, title };
  return null;
}

/**
 * A request, a change or a decision, opened from the list: in the column
 * (the side panel, drawn as this page's column), beside the list or over
 * it. Only a page the panel does not take is followed as a link.
 */
function openPublic(href: string | null, app: AiApp | null, label: string | null): boolean {
  if (!href) return false;
  try {
    if (sidePanel()?.take?.(href.replace(/^#/, ''), { place: app, label })) return true;
  } catch {
    /* followed as a link instead */
  }
  go(href);
  return false;
}

/** Pure: the item a page's route is, for a new chat's box, when no row named it (a reload). */
export function aboutRoute(route: string | null): AboutItem | null {
  const item = botItemFromRoute(route);
  if (!item || item.kind !== 'request') return null;
  return { type: 'issue', appSlug: item.slug, issueNumber: item.number, title: null };
}

/** The bot page's name for the chat it embeds (../messages/store.ts `host`). */
const AI_CHAT_HOST = 'ai';
/** The list's page, whose head and cards the resting chat is centred on (../dev-board/list/beside-chat.tsx). */
const AI_LIST_ROOT = '#ai-screen';
/**
 * This page's box beside the rail, which a project's Workshop measures as
 * `#app-content` (../dev-board/workshop/side-room.ts): an empty line as wide
 * as the page's usable width (app.css, `#ai-screen > .dev-ws-room`).
 */
const aiRoomBox = (): Element | null => document.querySelector('#ai-screen > .dev-ws-room');

export function AiScreen(): ReactNode {
  const t = useMessages('messages');
  const screenRef = useRef<HTMLElement | null>(null);
  const previewRef = useRef<HTMLElement | null>(null);
  useVisibilityHiddenClass(screenRef, 'ai-screen', false);
  const visible = useVisibility('ai-screen', false);
  // ONE WORKSHOP SHELL (10 Dec 2026): the chat stands beside the list where a
  // project's Workshop's List has room for it (../dev-board/workshop/
  // side-room.ts): from 1180px, or a compact List where the card is 700px
  // from 768px; over the list everywhere else, a phone included. The room is
  // measured off this page's own box beside the rail (AI_ROOM_BOX), since
  // the box a project's page measures is not drawn here.
  const sideRoom = useSideRoomOf(aiRoomBox);
  const sideWide = sideRoom === 'wide' || sideRoom === 'compact';
  const phone = usePhone();
  const [work, setWork] = useState<AiWork | null>(null);
  const [needs, setNeeds] = useState<NeedItem[] | null>(null);
  const [botId, setBotId] = useState<number | null>(null);
  const [at, setAt] = useState<ChatAt | null>(null);
  // A boot from the saved session draws this page before the server has
  // confirmed who you are, and a read made in that window can come back
  // with nothing; so could the chat beside it. `sv:session` (app.js)
  // is the shell saying who is signed in, so both are asked again then,
  // rather than staying empty until a reload (29 Oct 2026).
  const [session, setSession] = useState(0);
  useEffect(() => {
    const again = () => setSession((n) => n + 1);
    document.addEventListener('sv:session', again);
    return () => document.removeEventListener('sv:session', again);
  }, []);

  // THE FILTER IS THE ADDRESS'S (5 Nov 2026, ./filter-address.ts): the
  // projects the picker narrows the lists to, and History's kind. Read from
  // the address whenever it changes to one of the tab's (a project's
  // Workshop links here narrowed to it), and written back in place when the
  // picker changes, so a reload or a copied link keeps it. A plain
  // #workshop is every project.
  const [picked, setPicked] = useState<string[]>([]);
  const [historyKind, setHistoryKind] = useState<HistoryKind | null>(null);
  const [toHistory, setToHistory] = useState(0);
  // WAITING ON YOU (24 Nov 2026): every thing that needs you in one card,
  // with its own address (`#workshop/waiting`, ./filter-address.ts). A
  // row opened from it keeps it; Back to the bare tab leaves it.
  const [waitingOpen, setWaitingOpen] = useState(false);
  const waitingWas = useRef(false);
  // IN PROGRESS (25 Nov 2026): Waiting on you's sibling, with its own
  // address (`#workshop/progress`). Only one of the two is open at a time.
  const [progressOpen, setProgressOpen] = useState(false);
  const progressWas = useRef(false);
  // DONE'S WEEKS (1 Dec 2026, one task list, ./week-page.tsx): a week's
  // page (`#workshop/week/<Monday>`) or every earlier week
  // (`#workshop/weeks`), in place of the cards under the same head. A
  // week opened from the list of them goes back to it; else to the tab.
  const [weekOpen, setWeekOpen] = useState<number | null>(null);
  const [weeksOpen, setWeeksOpen] = useState(false);
  const weekFromList = useRef(false);
  const historyRef = useRef<HTMLDivElement | null>(null);
  // THE SEARCH BOX DOES NOT OUTLIVE THE VISIT (phone review, 23 Nov 2026, #3
  // and S14). This screen stays mounted while another is shown, so what was
  // typed here an hour ago was still narrowing every list when You › Your
  // changes opened History: one row of 2,330, the box scrolled out of sight.
  // So the box is emptied when the tab is left, and when a door asks for
  // History (`#workshop/history`), which is asking for all of it.
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const endSearch = useCallback(() => { setQuery(''); }, []);
  // Read again each time the tab is shown, too: an old address the router
  // swaps for one of the tab's in place (#profile/your-changes, which is
  // History on changes now) fires no hashchange.
  const takeFilter = useRef<() => void>(() => {});
  takeFilter.current = () => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!isBotTabHash(hash)) return;
    setPicked(projectsOf(hash));
    setHistoryKind(kindOf(hash));
    if (historyAsked(hash)) { setToHistory((n) => n + 1); endSearch(); }
    // Opening Waiting on you reads the lists again, so something finished
    // elsewhere (another screen, another device) is not still listed. Coming
    // back to it from a row reads them again too: the vote or answer may
    // have been saved on the page that row opened (#7103), and that row
    // must not linger.
    const askedWaiting = waitingAsked(hash);
    if (askedWaiting) {
      if (!waitingWas.current) setMoved((n) => n + 1);
      setWaitingOpen(true);
      setProgressOpen(false);
    } else if (bareTab(hash)) {
      setWaitingOpen(false);
    }
    waitingWas.current = askedWaiting;
    // In progress opens its own list the same way, reading the lists again
    // for the same reason (#7157).
    const askedProgress = progressAsked(hash);
    if (askedProgress) {
      if (!progressWas.current) setMoved((n) => n + 1);
      setProgressOpen(true);
      setWaitingOpen(false);
    } else if (bareTab(hash)) {
      setProgressOpen(false);
    }
    progressWas.current = askedProgress;
    const askedWeek = weekAsked(hash);
    if (askedWeek != null) {
      setWeekOpen(askedWeek);
      setWeeksOpen(false);
      setWaitingOpen(false);
      setProgressOpen(false);
    } else if (weeksAsked(hash)) {
      setWeekOpen(null);
      setWeeksOpen(true);
      setWaitingOpen(false);
      setProgressOpen(false);
    } else if (bareTab(hash) || askedWaiting || askedProgress || historyAsked(hash)) {
      setWeekOpen(null);
      setWeeksOpen(false);
    }
  };
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const take = () => takeFilter.current();
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);
  useEffect(() => { if (visible) takeFilter.current(); else endSearch(); }, [visible, endSearch]);
  const filterRef = useRef({ picked, historyKind });
  filterRef.current = { picked, historyKind };
  const writeFilter = (next: { picked: string[]; historyKind: HistoryKind | null }) => {
    if (typeof window === 'undefined' || !isBotTabHash(window.location.hash)) return;
    showAddress(withFilter(window.location.hash, { projects: next.picked, kind: next.historyKind }));
  };
  // ONE PROJECT PICKED IS THAT PROJECT'S WORKSHOP (11 Dec 2026). The two
  // ways of looking at threads are this page (yours, across every project)
  // and a project's own Workshop (that project's list): picking one project
  // here goes to its Workshop, which opens on Yours only, the threads this
  // list showed (AppView._loadKanbanFilters takes the seed). Its address
  // (`#workshop?project=<slug>`) is rewritten there too (App.
  // _projectWorkshopFor), so the page never stands on an address that a
  // fresh load would draw elsewhere. More than one project narrows in place.
  const pick = (slugs: string[]) => {
    if (slugs.length === 1 && typeof window !== 'undefined') {
      const view = (window as { AppView?: { _kanbanYoursUrlSeed?: unknown; _landOnTab?: (slug: string, tab: string) => void } }).AppView;
      if (view) {
        view._kanbanYoursUrlSeed = true;
        try { view._landOnTab?.(slugs[0], 'workshop'); } catch { /* the page's own place */ }
      }
      go(`#app/${encodeURIComponent(slugs[0])}/workshop`);
      return;
    }
    setPicked(slugs);
    writeFilter({ picked: slugs, historyKind });
  };
  const pickKind = (kind: HistoryKind | null) => {
    setHistoryKind(kind);
    writeFilter({ picked, historyKind: kind });
  };
  // All threads: back to the tab itself, from Waiting on you or In progress.
  const closeWaiting = () => {
    waitingWas.current = false;
    setWaitingOpen(false);
    showAddress(withFilter('#workshop', { projects: picked }));
  };
  const closeProgress = () => {
    progressWas.current = false;
    setProgressOpen(false);
    showAddress(withFilter('#workshop', { projects: picked }));
  };
  // A week's row opens its page; All earlier weeks the list of them; the
  // way back on each goes where the week was opened from.
  const openWeek = (week: SinceWeek) => {
    weekFromList.current = weeksOpen;
    setWeekOpen(week.startMs);
    setWeeksOpen(false);
    showAddress(withFilter(weekAddress(week.startMs), { projects: picked, kind: historyKind }));
  };
  const openEarlierWeeks = () => {
    setWeekOpen(null);
    setWeeksOpen(true);
    showAddress(withFilter(WEEKS_ADDRESS, { projects: picked, kind: historyKind }));
  };
  const closeWeek = () => {
    setWeekOpen(null);
    if (weekFromList.current) {
      weekFromList.current = false;
      setWeeksOpen(true);
      showAddress(withFilter(WEEKS_ADDRESS, { projects: picked, kind: historyKind }));
      return;
    }
    showAddress(withFilter('#workshop', { projects: picked, kind: historyKind }));
  };
  const closeWeeks = () => {
    setWeeksOpen(false);
    showAddress(withFilter('#workshop', { projects: picked, kind: historyKind }));
  };
  // A project a link picked that no list names yet: its name, from what
  // the Communities tab knows of it, else by its address alone, so the
  // lists still say there is nothing of yours there rather than showing
  // every project.
  const appFor = (slug: string): AiApp | null => {
    const info = communityScopeStore.get().info?.[slug];
    return info
      ? { slug, name: info.name || slug, icon_url: info.iconUrl || null, icon_emoji: info.iconEmoji || null }
      : { slug, name: slug, icon_url: null, icon_emoji: null };
  };

  // Read on every showing: what is yours changes while you are elsewhere.
  // And again while the page is up, each time a thread it lists moves
  // (./live.ts counts those in `moved`). Every read after the first asks
  // past the service worker's saved copy, since it is for what changed
  // since; one that fails keeps the lists as they were.
  //
  // Offline (offline test, 2 Nov 2026), a list with nothing drawn yet draws
  // the copy this device kept of it (../../lib/kept-copies.ts: GET
  // /api/ai/work answers `no-store`, so the worker keeps none), and one with
  // no copy either says so over Needs you, with Try again (`failed`),
  // instead of leaving an empty card. A list with nothing drawn draws its
  // copy once its read has gone KEPT_DRAW_MS unanswered too, the read still
  // going: a network that carries nothing answers no read for 15 s.
  const [moved, setMoved] = useState(0);
  const [failed, setFailed] = useState<ListsFailure>(null);
  const readBefore = useRef(false);
  const drawn = useRef({ work, needs });
  drawn.current = { work, needs };
  useEffect(() => {
    if (!visible || typeof window === 'undefined' || !(window as any).App?.user) return undefined;
    let live = true;
    const qs = demoQuery();
    const again = readBefore.current;
    readBefore.current = true;
    const init = again ? FRESH : undefined;
    const early = setTimeout(() => {
      if (!live) return;
      const keptWork = drawn.current.work ? null : keptCopy<AiWork>('ai:work');
      const keptNeeds = drawn.current.needs ? null : keptCopy<NeedItem[]>('ai:needs');
      // A vote to close or reopen a request is titled from its data (lib/vote-title.ts).
      if (keptWork) setWork(titledWork(keptWork));
      if (Array.isArray(keptNeeds)) setNeeds(withVoteTitles(keptNeeds));
    }, KEPT_DRAW_MS);
    // Each list as it lands; the read that left one with nothing to draw is handed on.
    const paths = threadListPaths(!!qs);
    const workDone = readJson<AiWork>(paths.work, init).then((read) => {
      if (!live) return null;
      if (read.data) {
        setWork(titledWork(read.data));
        keepCopy('ai:work', read.data);
        return null;
      }
      if (drawn.current.work) return null;
      const kept = keptCopy<AiWork>('ai:work');
      if (kept) setWork(titledWork(kept));
      return kept ? null : read;
    });
    const needsDone = readJson<{ items?: NeedItem[] }>(paths.needs, init).then((read) => {
      if (!live) return null;
      if (read.data) {
        const items = Array.isArray(read.data.items) ? read.data.items : [];
        setNeeds(withVoteTitles(items));
        keepCopy('ai:needs', items);
        return null;
      }
      if (drawn.current.needs) return null;
      const kept = keptCopy<NeedItem[]>('ai:needs');
      if (Array.isArray(kept)) setNeeds(withVoteTitles(kept));
      return Array.isArray(kept) ? null : read;
    });
    void Promise.all([workDone, needsDone]).then((reads) => {
      clearTimeout(early);
      if (!live) return;
      const missing = reads.flatMap((read) => (read ? [read] : []));
      setFailed(!missing.length ? null : missing.some((read) => !read.reached) ? 'unreachable' : 'failed');
    });
    return () => { live = false; clearTimeout(early); };
  }, [visible, session, moved]);

  // The threads the server names by what they are ("Earlier chat", a
  // project's first version): kept for the open thread's head, which must
  // say what its row says (../messages/private-thread-bar.tsx).
  useEffect(() => { noteThreadNames(work?.private); }, [work]);

  // Which chat is the bot's, asked once: a thread or a new chat opens in it.
  // The list of conversations is read here too, for the tab's badge.
  // Offline, or with no answer in time, the chat this device already knows
  // (Messages' list, or the copy of it kept here), so a thread can still be
  // asked for (../dev-board/list/beside-chat.tsx askBotChat).
  // 11 Dec 2026: the chat column does not wait for this (BesideChat is drawn
  // with its new chat while it is asked); when nothing can say, the column
  // says so in place, with Try again (`botFailed`, `retryBot`).
  const [botFailed, setBotFailed] = useState(false);
  const [botAsked, setBotAsked] = useState(0);
  const retryBot = useCallback(() => { setBotFailed(false); setBotAsked((n) => n + 1); }, []);
  useEffect(() => {
    if (!visible || botId || typeof window === 'undefined' || !(window as any).App?.user) return undefined;
    void loadConversations();
    return askBotChat((id) => {
      noteBotConversation(id);
      setBotFailed(false);
      setBotId(id);
    }, () => setBotFailed(true));
  }, [visible, botId, session, botAsked]);

  // What the column shows (1 Nov 2026): a thread, a new chat, or a page the
  // side panel holds there. Read after mount: the first render is the
  // prerender's.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  // THE LIST'S MARKS (./list-marks.ts): until mounted, the ones the document
  // carries, which app.js's boot step draws on a cold load that reveals this
  // page, so its first paint is already the List; this page's own after.
  const [bootMarks] = useState(drawnListMarks);
  const marks: ListMarks = !mounted ? bootMarks
    : { view: visible, split: visible && sideWide, compact: visible && sideRoom === 'compact' };
  // …AND THE CHAT'S COLUMN, which the boot step draws as a stand-in beside
  // the List (./boot-standin.ts): kept while the page is up with room for
  // the column, until the column is in <body>, so the place beside the List
  // is the column's from the first paint on and never the page's ground.
  useLayoutEffect(() => (mounted ? handOverBootStandin(visible && sideWide) : undefined), [mounted, visible, sideWide]);
  const signedIn = mounted && typeof window !== 'undefined' && !!(window as any).App?.user;
  const snap = useMessagesSnapshot();
  const blank = useNewThread(botId);
  const panel = useStoreState(sidePanelStore);
  // THE CHAT, AS ON A PROJECT'S WORKSHOP (10 Dec 2026; ../dev-board/list/
  // beside-chat.tsx). Beside the list where there is room for it, its
  // resting state a new chat (THE COLUMN IS NEVER EMPTY BESIDE THE LISTS,
  // #7039). Where there is not (a window under 1180px, a phone), the list is
  // the page, and a row's private thread, New chat or an address opens the
  // chat OVER it (`chatOver`): its head's list button, or Back, brings the
  // list back (../dev-board/workshop/list-closed.ts showWsChatOver).
  const [chatOver, setChatOver] = useState(false);
  const chatBeside = sideWide;
  const chatPlace = chatBeside || chatOver;
  const inChat = !!botId && snap.route.embedded && snap.route.conversationId === botId && snap.route.host === AI_CHAT_HOST;
  const openRoot = inChat ? snap.route.threadRootId : null;
  // THE COLUMN (./column.ts, 3 Nov 2026): the one answer to what is open
  // beside the list. The lit row and the address read it; nothing else keeps
  // a copy. A page the side panel holds is the column's from 1180px, where
  // the Workshop opens an item beside its list.
  const panelRoute = panel.open ? routeOf(panel.route) : null;
  const column: Column = !mounted || !botId ? null
    : panelRoute ? { at: 'page', route: panelRoute }
    : !chatPlace ? null
    : blank ? { at: 'new' }
    : openRoot ? { at: 'thread', rootId: openRoot } : null;
  // A private thread closed with its own × leaves the column to its new
  // chat: `at` named it, and keeping it would ask for it again.
  const hadThread = useRef<number | null>(null);
  useEffect(() => {
    const before = hadThread.current;
    hadThread.current = openRoot;
    if (before && !openRoot) setAt(null);
  }, [openRoot]);
  const shown = columnKey(column);
  const lit = shown === 'new' ? null : shown;
  // WHAT A PAGE IN THE COLUMN OPENED TO READ BESIDE IT (#6394): a plan, or a
  // change's before and after (./detail.ts). A design or a draft said in a
  // thread is the chat's own to draw beside the thread (beside-chat.tsx).
  // Beside a page the two share the card in halves, the list stepped aside,
  // as a project's Workshop does where its room holds no third column; the
  // whole screen on a phone.
  const detail = useDetail();
  const pageDetail = !!detail && !!botId && column?.at === 'page' && (detail.kind === 'plan' || detail.kind === 'shots');
  const pageDetailLayout: DetailLayout | null = pageDetail ? (phone ? 'full' : 'halves') : null;
  const detailSlot: ColumnDetail | undefined = !detail ? undefined
    : detail.kind === 'design' && column?.at === 'thread' && detail.ref.conversationId === botId && detail.ref.rootId === column.rootId ? { kind: 'design', version: detail.version }
      : pageDetail && detail.kind === 'plan' && detail.ref.sessionId ? { kind: 'plan', sessionId: detail.ref.sessionId, version: detail.version }
        : pageDetail && detail.kind === 'shots' && detail.ref.changeId ? { kind: 'shots', changeId: detail.ref.changeId }
          : undefined;
  const columnShown: Column = column && detailSlot ? { ...column, detail: detailSlot } as Column : column;
  // A plan or a change's shots read beside a page here goes with the page,
  // and with this page: the store is the whole shell's, and a request's or a
  // change's own page draws whatever is in it (phone review #5).
  const ourDetail = useRef<object | null>(null);
  useEffect(() => {
    if (pageDetail && detail) { ourDetail.current = detail; return; }
    const was = ourDetail.current;
    ourDetail.current = null;
    if (was && detailEntry() === was) closeDetail();
  }, [pageDetail, detail, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // #6159: a thread marked done from its row's ⋯ leaves at once; the next
  // read of the lists confirms it.
  const [doneRoots, setDoneRoots] = useState<ReadonlySet<number>>(() => new Set());
  // #6262: opening a thread clears its dot at once, before the next read of
  // the lists says so. The server keeps the cursor (POST threads/read), so
  // the next read agrees. 14 Nov 2026: a private thread's row carries its
  // own new mark (there is no Main Chat to count it), cleared the same way,
  // by its first message; the thread marks itself read when it is drawn
  // (../messages/store.ts loadReplyThread), so nothing is posted for it here.
  const [seenThreads, setSeenThreads] = useState<ReadonlySet<number>>(() => new Set());
  const [seenRoots, setSeenRoots] = useState<ReadonlySet<number>>(() => new Set());
  const markThreadRead = (threadId: number | null | undefined, app: AiApp | null, rootId?: number | null): void => {
    if (rootId) setSeenRoots((had) => (had.has(rootId) ? had : new Set([...had, rootId])));
    if (!threadId) return;
    setSeenThreads((had) => (had.has(threadId) ? had : new Set([...had, threadId])));
    // #6604: only a PRIVATE thread is marked read from here. A request's or
    // a change's page marks its own thread when its group chat mounts
    // (group-chat.js _noteThreadRead), so posting from both sent the same
    // read twice on every open.
    if (!rootId) return;
    if (!app?.slug || typeof window === 'undefined') return;
    void fetch(`/api/apps/${encodeURIComponent(app.slug)}/threads/read${demoQuery()}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ thread_id: threadId }),
    }).then((res) => (res.ok ? res.text() : null)).catch(() => { /* the next open reads it again */ });
  };
  // A private thread's mark is held off only until the lists are read again:
  // by then the server has its read (the thread marked itself read when it
  // was drawn), and a reply that lands later is new again. The thread open
  // now stays cleared.
  useEffect(() => {
    setSeenRoots((had) => {
      const keep = openRoot && had.has(openRoot) ? [openRoot] : [];
      return had.size === keep.length ? had : new Set(keep);
    });
  }, [work]); // eslint-disable-line react-hooks/exhaustive-deps
  const cleared = <T extends { threadId?: number | null; rootId?: number | null; unread?: number }>(row: T): T => (
    (row.threadId && seenThreads.has(row.threadId)) || (!row.threadId && row.rootId && seenRoots.has(row.rootId)) ? { ...row, unread: 0 } : row
  );
  // 24 Nov 2026 (mobile 04): an @ row's Dismiss takes it out of Needs you at
  // once, its thread back where it would be (./model.ts withoutDismissed),
  // by thread and the moment of the @ dismissed: a read already on its way
  // cannot bring it back, and a newer @ still can. The server keeps it
  // (POST threads/mentions/dismiss), so a reload agrees.
  const [dismissed, setDismissed] = useState<ReadonlyMap<number, string | null>>(() => new Map());
  const listedWork = useMemo(() => withoutDismissed(work, dismissed), [work, dismissed]);
  const dismissNamed = (row: WorkRow) => {
    const threadId = row.threadId;
    const slug = row.app?.slug;
    if (!threadId || !slug) return;
    setDismissed((had) => new Map([...had, [threadId, row.at]]));
    const undo = () => {
      setDismissed((had) => {
        if (!had.has(threadId)) return had;
        const next = new Map(had);
        next.delete(threadId);
        return next;
      });
      (window as any).PlatformUI?.toast?.(t('messages:ai.named.dismissFailed'));
    };
    void postMentionDismiss(slug, threadId, demoQuery()).then((ok) => { if (!ok) undo(); });
  };
  const allRows = useMemo(
    () => needsYou(needs, listedWork).map(cleared),
    [needs, listedWork, seenThreads, seenRoots], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const rows = useMemo(() => allRows.filter((row) => !row.rootId || !doneRoots.has(row.rootId)), [allRows, doneRoots]);
  const progress = useMemo(() => inProgress(needs, listedWork).map(cleared), [needs, listedWork, seenThreads, seenRoots]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = useMemo(() => upNext(needs, listedWork).map(cleared), [needs, listedWork, seenThreads, seenRoots]); // eslint-disable-line react-hooks/exhaustive-deps
  const live: AiThread[] = useMemo(() => liveThisWeek(work).map(cleared), [work, seenThreads, seenRoots]); // eslint-disable-line react-hooks/exhaustive-deps
  const owed = owedCount(rows);
  const projects = useMemo(
    () => new Set(rankProjects(rows, progress, waiting, live).map((p) => p.app.slug)),
    [rows, progress, waiting, live],
  );
  // A work_state push is drawn at once where the lists hold its item
  // (./model.ts applyWorkState); the read after it puts the row in its list.
  const applyPush = useCallback((push: WorkStatePush) => {
    setWork((now) => applyWorkState(now, null, push).work);
    setNeeds((now) => applyWorkState(null, now, push).needs);
  }, []);
  // #6595: a request or a change open in the column is a page of its own
  // project, so an update about that project re-reads the lists beside it
  // even when nothing of it was listed. Never by App.currentApp: on this
  // page that is null.
  const shownProjects = useMemo(() => {
    const slug = column?.at === 'page' ? pageProject(column.route) : null;
    return slug && !projects.has(slug) ? new Set([...projects, slug]) : projects;
  }, [projects, column]);
  // A vote you saved takes its row out of Needs you at once (./live.ts YOUR VOTE).
  const applyVoted = useCallback((answered: Voted) => {
    setNeeds((now) => withoutVoted(now, answered));
  }, []);
  useLiveLists(() => setMoved((n) => n + 1), visible, { projects: shownProjects, botId }, applyPush, applyVoted);
  // HISTORY (./history.ts): read on each showing, and again when the
  // projects picked or its kind change.
  const [showings, setShowings] = useState(0);
  useEffect(() => { if (visible) setShowings((n) => n + 1); }, [visible, session]);
  // 18 Nov 2026 (PR 6792): In progress and Waiting as this showing of the
  // page first had them, so a row that moves while the page is up is never
  // folded behind Show more (./model.ts movedSince, groupRows). Taken again
  // on every showing: what moved while the page was hidden is lifted when it
  // is seen, and nothing stays lifted from one showing to the next.
  const [seen, setSeen] = useState<{ showing: number; at: Map<number, string> } | null>(null);
  useEffect(() => {
    if (!visible || !work || !needs) return;
    setSeen((had) => (had && had.showing === showings ? had : { showing: showings, at: standingsOf([...progress, ...waiting]) }));
  }, [visible, showings, work, needs]); // eslint-disable-line react-hooks/exhaustive-deps
  const seenAt = seen && seen.showing === showings ? seen.at : null;
  const progressDrawn = useMemo(() => movedSince(seenAt, progress), [seenAt, progress]);
  const waitingDrawn = useMemo(() => movedSince(seenAt, waiting), [seenAt, waiting]);
  // Mobile polish 05 (24 Nov 2026): your last visit, which the cards mark
  // what is new since (./use-visit.ts, ./visit.ts), and what they hold now,
  // which this visit leaves for the next one to measure from.
  const listSeen = useMemo(() => visitSeen(rows, progress, waiting, live), [rows, progress, waiting, live]);
  const lastVisit = useListVisit({ visible, session, ready: !!work && !!needs, seen: listSeen, demo: demoQuery() });
  // #7121: a row opened during this visit stops being new at once: the
  // page's copy of the last visit learns it (withOpened), and the server's
  // does too (noteOpened), so a reload in the same visit agrees. A fresh
  // answer from the server replaces the patched copy, with the entries it
  // was told about already in it.
  const [shownVisit, setShownVisit] = useState(lastVisit);
  useEffect(() => { setShownVisit(lastVisit); }, [lastVisit]);
  const seeOpened = (entry: OpenedEntry) => {
    if (!lastVisit) return;
    setShownVisit((now) => withOpened(now ?? lastVisit, ...entry));
    noteOpened(entry[0], entry[1], entry[2], demoQuery());
  };
  const history = useHistory({
    showing: showings,
    signedIn,
    projects: picked,
    kind: historyKind,
    demo: !!demoQuery(),
  });
  // 1 Dec 2026 (one task list): Done's earlier weeks, read as History is,
  // and the open week's own rows, read when its page opens.
  const weeks = useHistoryWeeks({ showing: showings, signedIn, projects: picked, kind: historyKind, demo: !!demoQuery() });
  const weekRead = useHistoryWeek({ startMs: weekOpen, signedIn, projects: picked, kind: historyKind, demo: !!demoQuery() });
  // #workshop/history: the card, scrolled to once it has drawn.
  const scrolledFor = useRef(0);
  useEffect(() => {
    if (!toHistory || scrolledFor.current === toHistory || !visible || !history.ready) return;
    scrolledFor.current = toHistory;
    historyRef.current?.scrollIntoView?.({ block: 'start' });
  }, [toHistory, visible, history.ready]);

  // THE CHAT OVER THE LIST (10 Dec 2026), as over a project's Workshop: up
  // while asked for and there is no room beside the list. Its way back (the
  // head's list button, ../dev-board/workshop/list-closed.ts restoreWsList)
  // leaves it; so does the window widening, the chat then standing beside.
  const leaveOver = useCallback(() => {
    setChatOver(false);
    setAt(null);
    closeNewThread(AI_CHAT_HOST);
  }, []);
  useEffect(() => { if (chatBeside || !visible) setChatOver(false); }, [chatBeside, visible]);
  const overUp = chatOver && !chatBeside && visible && signedIn;
  useEffect(() => {
    if (!overUp) return undefined;
    return showWsChatOver(leaveOver);
  }, [overUp, leaveOver]);
  // The window narrowed with a thread open beside the list: it stays open,
  // over the list (phone review #11: a folded phone turned keeps its thread).
  const wideWas = useRef(sideWide);
  useEffect(() => {
    const was = wideWas.current;
    wideWas.current = sideWide;
    if (was && !sideWide && openRoot && visible) {
      setAt({ threadRootId: openRoot, focusMessageId: null });
      setChatOver(true);
    }
  }, [sideWide]); // eslint-disable-line react-hooks/exhaustive-deps

  // A thread of the chat, beside the list or over it, at a message of it
  // when one is named: a page the panel holds there gives the column back,
  // and a new chat gives way. A place with no thread is nothing to show (an
  // old Main Chat address is resolved to a thread first, ./where.ts).
  // The item a row opened, for a new chat's box.
  const opened = useRef<{ route: string; about: AboutItem | null } | null>(null);
  const showAt = (next: BotAt) => {
    if (!next.threadRootId) return;
    sidePanel()?.close?.();
    closeNewThread(AI_CHAT_HOST);
    setAt({ threadRootId: next.threadRootId, focusMessageId: next.focusMessageId ?? null });
    if (!sideWide) setChatOver(true);
  };
  // CLOSING THE COLUMN (6 Nov 2026, #6425): the tab pressed while something
  // is open, or Back to the tab's own address. Everything opened beside the
  // list goes, and the chat over it with it; beside the list the column
  // comes back to its new chat.
  const closeColumn = () => {
    sidePanel()?.close?.();
    closeNewThread(AI_CHAT_HOST);
    if (openRoot) closeThread();
    setAt(null);
    setChatOver(false);
  };
  // The router's ask (./door.ts): `/thread/<id>`, with a message in it, from
  // any door into the chat; a bare `#workshop` closes what is open. Each
  // once, once the page is on screen.
  //
  // A THREAD'S ASK WAITS FOR THE CHAT IT IS IN. On a cold load (a refresh on
  // `#workshop/thread/<id>`, that address in a new tab, the first visit
  // from a bell row) the page is up before it knows which chat is the bot's,
  // and the chat column needs it to open the thread. A page needs no chat
  // id, and is taken at once.
  const ask = useBotTabAsk();
  const askTaken = useRef(0);
  useEffect(() => {
    if (!ask || ask.seq === askTaken.current || !visible || !mounted) return;
    if (ask.at?.threadRootId && !botId) return;
    askTaken.current = ask.seq;
    if (ask.close) closeColumn();
    else if (ask.item) openItem(ask.item, ask.query || '');
    else if (ask.at) showAt(ask.at);
  }, [ask, visible, mounted, botId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A reload or a copied link reopens the detail the address names (#6230).
  // Declared after the ask above on purpose: both run in the commit that
  // learns the bot's chat, so a design named by `/thread/<id>/design/<v>` is
  // opened after its thread, not before it.
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!mounted || !botId || typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (restored.current === hash) return;
    restored.current = hash;
    const at = botDetailAt(hash);
    if (!at) return;
    if (at.kind === 'plan') openDetail({ kind: 'plan', ref: { sessionId: at.sessionId }, version: at.version });
    else if (at.kind === 'shots') openDetail({ kind: 'shots', ref: { changeId: at.changeId }, version: null });
    else {
      const where = botTabAt(hash);
      if (where?.threadRootId) {
        openDetail({
          kind: 'design',
          ref: { conversationId: botId, rootId: where.threadRootId, ...(at.artifactId ? { artifactId: at.artifactId } : {}) },
          version: at.version,
        });
      }
    }
  }, [mounted, botId]);

  // NEW CHAT (#6071 follow-up; 14 Nov 2026): a new chat with the bot, beside
  // the list or over it (../messages/new-thread.tsx). What it opens set to:
  // the page a row opened in the column (a request, a change, a decision) is
  // carried into its box as the attached item, with that item's project, so
  // what the person was looking at is not lost. Otherwise the project is the
  // one picked here, else the project page they last left (the Communities
  // tab's own memory of it, ../workshop/community-scope.ts; none once they
  // have gone back to every community), else Any project.
  function newChatPreset(): NewThreadPreset {
    const route = column?.at === 'page' ? column.route : null;
    const about = route ? (opened.current?.route === route ? opened.current.about : null) || aboutRoute(route) : null;
    if (about) return { project: about.appSlug, builder: 'homeroom', object: about };
    const project = picked.length === 1 ? picked[0] : communityScopeStore.get().slug || null;
    return { project, builder: 'homeroom' };
  }
  const presetRef = useRef(newChatPreset);
  presetRef.current = newChatPreset;
  const restingPreset = useCallback(() => presetRef.current(), []);
  // The head's New chat, and `#workshop/new…`. Before the chat is known
  // (a cold load), the address asks for it.
  // 11 Dec 2026: before the chat is known, the new chat opens at once all
  // the same, and is the chat's once it is (../messages/new-thread.tsx
  // BEFORE THE CHAT IS KNOWN); a phone's New chat did nothing until then.
  const startChat = (preset: NewThreadPreset) => {
    sidePanel()?.close?.();
    setAt(null);
    if (botId) startNewThread(botId, preset);
    else startPendingNewThread(AI_CHAT_HOST, preset);
    if (!sideWide) setChatOver(true);
  };
  const openNewChat = () => startChat(newChatPreset());
  // 10 Nov 2026: `#workshop/new…` is New chat pressed for you, with the
  // project and who works on it already set when the address names them
  // (./door.ts botNewAt); one that names no project takes the page's own.
  // 11 Dec 2026: at once, even before the page knows which chat is the
  // bot's: it opens set as the address says, and is that chat's once known
  // (../messages/new-thread.tsx BEFORE THE CHAT IS KNOWN). It used to wait.
  const freshTaken = useRef(0);
  useEffect(() => {
    if (!ask?.fresh || ask.seq === freshTaken.current || !visible || !mounted) return;
    freshTaken.current = ask.seq;
    const named = ask.fresh;
    const own = named.project ? null : newChatPreset();
    startChat(own ? { ...own, builder: named.builder } : named);
  }, [ask, visible, mounted, botId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A page the panel took is the column's while it is open, and closing it
  // gives the chat back: the thread that was open under it, else the new
  // chat (as closing an item beside a project's Workshop does).
  const underRoot = useRef<number | null>(null);
  const underPanel = () => {
    underRoot.current = openRoot;
    closeNewThread(AI_CHAT_HOST);
  };
  const pageWas = useRef(false);
  useEffect(() => {
    const was = pageWas.current;
    pageWas.current = !!panelRoute;
    if (!was || panelRoute) return;
    const root = underRoot.current;
    underRoot.current = null;
    if (root && visible && chatBeside) setAt({ threadRootId: root, focusMessageId: null });
  }, [panelRoute]); // eslint-disable-line react-hooks/exhaustive-deps
  // NO ROOM BESIDE THE LIST FOR A PAGE (a phone, a narrow window, or one
  // that narrowed with a page open): the page stands over the list, as a
  // thread does, and the list is put away while it is (11 Dec 2026: there
  // is no page of its own to send it to). Its pill's ×, or Back, closes it
  // and gives the list back.
  const pageOver = !!panelRoute && !sideWide && visible && signedIn;
  useEffect(() => {
    if (!pageOver) return undefined;
    return showWsChatOver(() => { sidePanel()?.close?.(); });
  }, [pageOver]);
  // A private thread is the chat's: beside the list, or over it.
  // `title` is the row's, for the thread's head while it is read.
  const openPrivate = (rootId: number, title: string | null) => {
    noteRowTitle(rootId, title);
    const next = { threadRootId: rootId, focusMessageId: null };
    if (!botId) { go(botTabAddress(next)); return; }
    showAt(next);
  };
  // A request, a change or a decision: its page in the column, beside the
  // list where there is room and over it where there is not (11 Dec 2026:
  // there is no page of its own to send it to). Every row goes to its own place
  // (#6210): a ▷ plan row to its request's page, where its plan and Build
  // it are, the same place a Vote or Needs reply row for it opens.
  const openPage = (href: string | null, app: AiApp | null, title: string | null, about: AboutItem | null): boolean => {
    const route = routeOf(href);
    opened.current = route ? { route, about } : null;
    const took = openPublic(href, app, title);
    if (took) underPanel();
    return took;
  };
  const openRow = (row: WorkRow) => {
    seeOpened(openedNeed(row));
    markThreadRead(row.threadId, row.app, row.rootId);
    if (row.rootId) {
      openPrivate(row.rootId, row.title);
      return;
    }
    // Mobile 04: Reply on a thread somebody named you in opens its page at
    // the message that named you, once its thread is drawn (group-chat.js
    // revealInThread): this document's, or the column's own when the column
    // took the page. An @ in a request's own text has no message: its page
    // opens at the top, where that text is.
    const messageId = row.named?.messageId;
    const slug = row.app?.slug;
    if (messageId && slug) (window as any).GroupChat?.revealInThread?.(slug, messageId);
    // Fix it on your own change: its page opens with a ready message to
    // Homeroom bot in its reply box (`?fix=<change id>`, read once by the
    // page: dev-board/topic/failed-checks.ts). The row stays the same item.
    const href = row.fixChange && row.href ? withFixFlag(row.href, row.fixChange) : row.href;
    if (openPage(href, row.app, row.title, aboutRow(row)) && messageId && slug) sidePanel()?.revealMessage?.(slug, messageId);
  };
  const openThread = (th: AiThread) => {
    seeOpened(openedThread(th));
    markThreadRead(th.threadId, th.app, th.rootId);
    // #6153: a request filed from a private thread opens that thread, where
    // its design and its story are, rather than the request's page.
    if (th.rootId) {
      openPrivate(th.rootId, th.title);
      return;
    }
    openPage(th.href, th.app, th.title, aboutRow(th));
  };
  // A History row opens what it names: a private thread in the chat, a
  // request, a change or a decision on its page, as the lists' rows do.
  const openHistory = (row: HistoryRow) => {
    seeOpened(openedHistory(row));
    if (row.rootId) {
      openPrivate(row.rootId, row.title);
      return;
    }
    openPage(row.href, row.app, row.title, aboutRow({ key: row.key, href: row.href, title: row.title, app: row.app }));
  };
  // A project as the lists name it, for the column's heading when an item is
  // reopened from its address (the row that named it is not to hand).
  function appFromLists(slug: string): AiApp | null {
    for (const list of [rows, progress, waiting, live]) {
      const row = (list as Array<{ app: AiApp | null }>).find((item) => item.app?.slug === slug);
      if (row?.app) return row.app;
    }
    return (needs || []).find((item) => item.app?.slug === slug)?.app ?? null;
  }
  // An item the router asked for by its address (#6215,
  // `#workshop/request/<slug>/<n>`): in the column, beside the list or over
  // it. The address's `?fix=<id>` goes with the page into the column's
  // document, which reads it as its own address. Nothing else is followed:
  // the item's own page is retired.
  function openItem(item: BotItem, query = '') {
    const route = botItemRoute(item);
    if (!route) { go(BOT_TAB); return; }
    opened.current = { route, about: null };
    const fix = readFixFlag(`#${route}${query}`);
    const shown = fix ? withFixFlag(route, fix.changeId) : route;
    try {
      if (sidePanel()?.take?.(shown, { place: appFromLists(item.slug), label: null })) underPanel();
    } catch { /* the list stays */ }
  }
  // THE ADDRESS IS THE COLUMN'S (#6215): a thread, or the item in it, so a
  // reload reopens it; a new chat and nothing are the tab itself. Not on the
  // column's first showing, which the address itself asked for.
  // 12 Dec 2026: nor on its first showing after the page comes back (Back
  // from a thread a link opened in its project's Workshop): the column was
  // let go while the page was away, and writing that as the tab's address
  // before the router's ask reopened the thread pushed a new entry over
  // the one Forward goes to.
  const addressed = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!visible) addressed.current = undefined;
    if (!mounted || !visible || !botId) return;
    const before = addressed.current;
    const now = `${shown}|${detailSlot ? JSON.stringify(detailSlot) : ''}|${waitingOpen ? 'waiting' : ''}|${progressOpen ? 'progress' : ''}|${weekOpen ?? ''}|${weeksOpen ? 'weeks' : ''}`;
    addressed.current = now;
    if (before === undefined) return;
    if (before === now) return;
    // A thread asked for (the router's ask, `at`) is on its way: the column
    // is empty until the chat has it, and the address names it already.
    // Writing the tab's own address in between, then the thread's again,
    // pushed an entry over the one Forward goes to.
    if (!columnShown && at?.threadRootId && botTabAt(window.location.hash)?.threadRootId === at.threadRootId) {
      addressed.current = before;
      return;
    }
    // #7103: while Waiting on you is the list, the column's own resting
    // state (a new chat) keeps the waiting address rather than the bare
    // tab's, so closing an item opened from it, or a window that changes
    // layout, comes back to the list. An item in the column still writes
    // its own address; All threads writes the bare tab's itself.
    const href = columnAddress(columnShown);
    const base = href !== BOT_TAB ? href
      : waitingOpen ? waitingAddress()
        : progressOpen ? progressAddress()
          : weekOpen != null ? weekAddress(weekOpen)
            : weeksOpen ? WEEKS_ADDRESS
              : href;
    showAddress(withFilter(base, { projects: filterRef.current.picked, kind: filterRef.current.historyKind }));
  }, [mounted, visible, botId, shown, detailSlot, waitingOpen, progressOpen, weekOpen, weeksOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // A NEW CHAT OVER THE LIST OWNS THE NEXT BACK (10 Dec 2026), as the chat
  // over a project's Workshop does: it has no address of its own (a new chat
  // is the tab itself), so Back would otherwise leave the page. A thread
  // over the list has its own address, which Back already undoes. Declared
  // after the address above, so a first message that makes the new chat a
  // thread writes the thread's address before this claim is handed back.
  const newOver = overUp && column?.at === 'new';
  useEffect(() => {
    if (!newOver) return undefined;
    let backed = false;
    const release = pushDismissible(() => { backed = true; leaveOver(); return true; });
    return () => { if (!backed) release({ navigating: true }); };
  }, [newOver, leaveOver]);

  // SEARCH (#6398, 6 Nov 2026): every list narrows to the threads whose
  // title, number or project matches what the box says (./lists.tsx). Its
  // state is declared above, with the filter, which empties it when the tab
  // is left or a door opens History; it is not kept in the address: the
  // project filter is what a link carries.
  const asked = query;
  // Ctrl+K (⌘K) puts the cursor in the box while the tab is showing
  // (./search-shortcut.ts); the box names the key at its end on a computer.
  useEffect(() => installBotSearchShortcut(() => (visible ? searchRef.current : null)), [visible]);
  const searchHint = useSearchHint();
  // 13 Nov 2026: the box also searches what was said, in the person's own
  // threads with the bot, on the server (./search.ts). Asked
  // only once something is typed, so the first render has none of it.
  const search = useBotSearch(asked, { signedIn, demo: !!demoQuery() });
  // 17 Nov 2026 (./search-mark.ts): the words a found result opened stay
  // marked in its message while it is read. Clearing the box, closing the
  // search or typing something else takes the marks with it; the box is not
  // in the address, so nothing else is left for a reload to find.
  const marked = cleanQuery(asked);
  useEffect(() => {
    const mark = currentSearchMark();
    if (mark && mark.q !== marked) clearSearchMark();
  }, [marked]);

  // THE SEARCH, THE WORKSHOP'S FIELD (10 Dec 2026): across the pane under New
  // chat, drawn as the Workshop's (app.css `.dev-ws-search`). Escape empties
  // it, and a second Escape leaves it.
  const searchField = (
    <label className="dev-ws-search" data-ai-search-box="">
      <SearchIcon className="dev-ws-search-glyph" aria-hidden="true" />
      <input
        ref={searchRef}
        id="ai-search-input"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          if (query) setQuery('');
          else e.currentTarget.blur();
        }}
        placeholder={t('messages:ai.search.placeholder')}
        aria-label={t('messages:ai.search.label')}
        aria-keyshortcuts={searchHint === 'none' ? undefined : BOT_SEARCH_SHORTCUT_KEYS}
        className="dev-ws-search-input [&::-webkit-search-cancel-button]:hidden"
        data-ai-search=""
      />
      {/* S14: a way to empty the box, drawn only while it holds something;
          the cursor stays in the box. (Ctrl+K still puts the cursor here; the
          Workshop's field names no key, and neither does this one.) */}
      {query ? (
        <button
          type="button"
          className="-me-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 focus-visible:shadow-[inset_0_0_0_2px_var(--accent)] outline-none dark:text-zinc-400 dark:hover:text-zinc-100 [&>svg]:h-4 [&>svg]:w-4"
          aria-label={t('messages:ai.search.clear')}
          title={t('messages:ai.search.clear')}
          data-ai-search-clear=""
          onClick={(e) => { e.preventDefault(); setQuery(''); searchRef.current?.focus(); }}
        >
          <XIcon aria-hidden="true" strokeWidth="2.25" />
        </button>
      ) : null}
    </label>
  );

  // The chat stands beside the list, or over it, while the page is up and
  // nothing else holds the column: a page the side panel took does.
  // 11 Dec 2026: whether or not the page knows which chat is the bot's yet:
  // the column is drawn at once, its new chat ready to type in, and is never
  // white while the server is asked (BesideChat `botId`).
  const chatUp = mounted && visible && signedIn && chatPlace && !panelRoute;
  // A thread the address asked for waits for the chat it is in (A THREAD'S
  // ASK WAITS FOR THE CHAT IT IS IN, above): the column says it is loading.
  const threadWaiting = !botId && !!ask?.at?.threadRootId && ask.seq !== askTaken.current;

  return (
    <main
      ref={screenRef}
      id="ai-screen"
      className="hidden flex-1 overflow-y-auto platform-safe-scroll"
      data-page-bounce=""
      data-ai-preview={pageDetailLayout || undefined}
      style={{ position: 'relative' }}
    >
      {/* ONE WORKSHOP SHELL (10 Dec 2026): this page is a project's Workshop
          with every project in it. Its root is the Workshop's, so app.css
          draws both by one set of rules: the List view, its head card, and
          the chat beside it (`data-ws-list-split`). */}
      <span className="dev-ws-room" aria-hidden="true" />
      <div
        className="dev-ws"
        data-ws-tab="all"
        // Only while the page is up: app.css places the Workshop's column by
        // whether a List is on the page (`body:has(.dev-ws[data-ws-view="list"])`),
        // and this page stays mounted, hidden, behind a project's Board.
        // Drawn from the first paint on a cold load (`marks`, above).
        data-ws-view={marks.view ? 'list' : undefined}
        data-ws-new=""
        data-ws-headcard=""
        data-ws-scope="all"
        data-ws-list-split={marks.split ? '' : undefined}
        // Under 1180px, the split in a card of 700px, where app.css draws
        // the List compact, as a project's Workshop does.
        data-ws-list-compact={marks.compact ? '' : undefined}
      >
        <AiLists
          newChat={<NewChatLine onOpen={openNewChat} />}
          search={searchField}
          query={asked}
          onQueryClear={endSearch}
          found={search.found}
          onFoundRetry={search.retry}
          lit={lit}
          // 17 Dec 2026: the tray's close chip closes the column, as the tab pressed with something open does.
          onCloseLit={closeColumn}
          ready={!!work && !!needs}
          failed={failed}
          onRetry={() => setMoved((n) => n + 1)}
          rows={rows}
          owed={owed}
          progress={progressDrawn}
          waiting={waitingDrawn}
          live={live}
          openRow={openRow}
          openThread={openThread}
          onDone={(rootId) => { setDoneRoots((had) => new Set([...had, rootId])); setMoved((n) => n + 1); }}
          onDismiss={dismissNamed}
          picked={picked}
          onPick={pick}
          appFor={appFor}
          history={history}
          historyKind={historyKind}
          onHistoryKind={pickKind}
          openHistory={openHistory}
          historyRef={historyRef}
          doneOpen={toHistory}
          visit={shownVisit}
          waitingOpen={waitingOpen}
          onCloseWaiting={closeWaiting}
          progressOpen={progressOpen}
          onCloseProgress={closeProgress}
          weeks={weeks.ready && !weeks.failed ? weeks.weeks : null}
          onWeek={openWeek}
          onEarlierWeeks={openEarlierWeeks}
          week={weekOpen != null ? weekRead.rows : null}
          page={weekOpen != null ? (lines) => (
            <TabWeekPage
              week={weekFor(weeks.weeks, weekOpen)}
              lines={lines.weekLines}
              loading={weekRead.loading}
              failed={weekRead.failed}
              partial={weekRead.partial}
              onBack={closeWeek}
            />
          ) : weeksOpen ? () => (
            <TabEarlierWeeks weeks={weeks.weeks} onWeek={openWeek} onBack={closeWeeks} />
          ) : null}
        />
      </div>

      {/* THE CHAT, THE WORKSHOP'S OWN (../dev-board/list/beside-chat.tsx):
          portalled into <body>, beside the list or over it, with this page's
          own chat in it ('ai'), its new chat set by this page, and its
          addresses this page's (#workshop/thread/<n>). */}
      {chatUp ? (
        <BesideChat
          botId={botId}
          failed={botFailed}
          onRetry={retryBot}
          threadWaiting={threadWaiting}
          slug={null}
          project={picked.length === 1 ? picked[0] : null}
          host={AI_CHAT_HOST}
          preset={restingPreset}
          list={AI_LIST_ROOT}
          at={at}
          over={!chatBeside}
        />
      ) : null}

      {/* A PLAN, OR A CHANGE'S BEFORE AND AFTER, BESIDE A PAGE IN THE COLUMN
          (#6394, ./detail.ts): the page and it share the card in halves, the
          list stepped aside; the whole screen on a phone. */}
      {pageDetail && detail ? (
        <aside
          ref={previewRef}
          id="ai-preview-pane"
          className="ai-preview-pane"
          data-ai-preview-pane={pageDetailLayout || undefined}
          aria-label={t('messages:design.pane.labelOpening')}
        >
          <DetailPane layout={pageDetailLayout || 'halves'} card />
        </aside>
      ) : null}
    </main>
  );
}
