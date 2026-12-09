/**
 * THE NEW WORKSHOP (30 Nov 2026; everyone's since 1 Dec 2026,
 * ../../../lib/new-workshop.ts) draws this list as the Workshop itself: each
 * section a card with a peek (./list-card.tsx: its number, its name over one
 * line saying what it is made of, its first three things as small pictures,
 * opening in place; Needs you starts open, ./open-cards.ts), every row led by
 * its change's after still or its project's tile, and the filters' Yours chip
 * in the place of "Only your work". With `?newWorkshop=0` (until 8 Dec
 * 2026), this list is drawn as below.
 *
 * ALL ITEMS AS ONE LIST (28 Nov 2026): the board's second view, beside its
 * four columns (../card/dev-kanban.tsx). The same items, read as Needs
 * you, Waiting on someone, In progress and Done. What nobody has started is
 * Waiting on someone's last rows, tagged so (30 Nov 2026): it waits for
 * somebody to move, as what waits on an answer does, and the Homeroom bot
 * tab calls both "Not moving". It has no band of its own.
 *
 * ONE RENDERER (30 Nov 2026): the Homeroom bot tab's. Ticked or not, the
 * list is drawn by ../../ai/lists.tsx: its band (Band, BandHead), its row
 * (Row: the project's tile, its name over the item's number, the title over
 * one small line, one tag at the end), its Show more under a long band, and
 * its look in app.css. Nothing folds, as nothing there does.
 *
 * Which row is in which band is ./model.ts. This file turns the board's
 * rows into the tab's rows (`entryLine`) and lays out the bands.
 *
 * YOUR WORK, ticked, is the Homeroom bot tab's own three bands narrowed to
 * this project, read, decided and drawn by the tab's own code: its reads
 * (../../ai/desk.ts readDesk), its rules (../../ai/model.ts), its rows'
 * words (../../ai/lines.ts useAiLines) and its bands (AiBands): the same
 * rows and ⋯, the same Show more, Done running on into this project's
 * History, and the same notes for a search, an empty band and a read that
 * failed. Nothing about what is yours is decided in this file, so the two
 * pages cannot disagree. Unticked, the same Needs you leads, each thread
 * drawn as its board row where it has one, and every other open row of the
 * project follows.
 *
 * WHAT IS NEW SINCE YOUR LAST VISIT (1 Dec 2026): the list marks it as the
 * tab marks its own, with the tab's code: a dot on each new row, the new
 * rows first with the accent line under them ("New since 9:40"), and a
 * count on each card's tag or band's heading ("2 new"). It is measured from
 * your last visit to THIS project's list, not to the tab: a visit of its own
 * per person per project, kept on the server like the tab's and by the
 * tab's own hook (../../ai/use-visit.ts, `app`), opened while the list is on
 * screen and closed when it goes. What counts as new, and what a visit
 * leaves for the next, is ./visit-marks.ts. Opening a row clears its own
 * mark at once; a first visit marks nothing but unread rows' dots.
 *
 * THE HEAD AND THE CHAT (30 Nov 2026), as on the tab: over the bands, the
 * tab's head line (BotHero: the Homeroom mark, the counts the bands carry,
 * New chat), and beside the list on a wide window, the tab's own chat
 * (./beside-chat.tsx), whose resting state is a new chat set to this project.
 * The new Workshop's cards draw no head card (1 Dec 2026): each card carries
 * its own count, and New chat ends the first line of the Workshop's own head
 * (../workshop/workshop.tsx `.dev-ws-newchat`), so the list has one head box.
 *
 * A row opens its item beside the list on a wide window (the Workshop's
 * panel, `openRef`) and as its page anywhere else. A private thread of the
 * viewer's opens in the chat beside the list (`openThread`), and in the
 * Homeroom bot tab, where it lives, where there is no room for it. New chat
 * opens beside the list the same way (`onNewChat`), else the tab's New chat
 * set to this project.
 *
 * React owns everything under `#dev-board-list`.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { CheckIcon, ClockIcon, UserGroupIcon, UserIcon } from '@/components/ui/icons';

import { changeHref } from '../../../lib/change-href';
import { useMessages } from '../../../lib/i18n/react';
import { useStoreState } from '../../../lib/use-store-state';
import { forgetDesk, readDesk, type DeskFailure } from '../../ai/desk';
import { botNewAddress, botTabAddress } from '../../ai/door';
import type { HistoryKind } from '../../ai/filter-address';
import { useHistory, type HistoryRow } from '../../ai/history';
import { BAND_FIRST, useAiLines, verbOf, type Glyph, type Line, type LineEnd } from '../../ai/lines';
import { AiBands, Band, BandHead, BandNote, BandRows, BotHero, FoundCards, HeadCard, LoadingLines, NothingNeedsYou, PLANE_FLUSH, type BandMore } from '../../ai/lists';
import { useLiveLists, withoutVoted, type Voted } from '../../ai/live';
import { NewChatButton } from '../../ai/new-chat-button';
import { useMessagesSnapshot } from '../../messages/store';
import { postMentionDismiss } from '../../ai/mention-dismiss';
import {
  NEED_PILLS, applyWorkState, cardMaker, inProgress, liveThisWeek, needsYou, owedCount, upNext, withoutDismissed,
  type AiApp, type AiThread, type AiWork, type NeedItem, type WorkRow,
} from '../../ai/model';
import { devKanbanStore, devWorkshopStore, voteSavedStore } from '../card/cards-store';
import { openHref, voteSpecs } from '../card/fold';
import { FooterView } from '../card/footer';
import { ListRowView } from '../card/list-rows';
import { pillWithSavedVote, savedSideFor, shownPill, votedSide } from '../card/model';
import { kanbanFiltersStore } from '../kanban-filters-store';
import { codeWords, rowWords, type TopicRef } from '../workshop/work-row';
import {
  entriesOf, entryKind, entryTask, groupAll, restOf, threadOfHref,
  type Entry, type Item, type YourNeed,
} from './model';
import type { WorkStatePush } from '../../../lib/work-state';
import { WORKSHOP_CHAT_HOST } from './beside-chat';
import { usePrefs } from './prefs';
import { SearchEmpty, TaskCards, joinFacts, withTag } from './task-cards';
import { doneWords, glyphOf, noneWordsOf, rowNumbers, type TaskWords } from './task-model';
import { useProjectSearch } from './project-search';
import { setCardOpen, useOpenCards, type CardKey } from './open-cards';
import { DoneWeeks, dayStartUtc, doneDays, doneRows, yoursDoneHead, type DoneItem } from './done-weeks';
import { useNewWorkshop } from '../../../lib/new-workshop';
import type { SinceWeek } from '../workshop/workshop';
import { noteOpened, useListVisit } from '../../ai/use-visit';
import {
  newCount, newFirst, openedHistory, openedNeed, openedThread, sinceWords, visitSeen, withOpened,
  type LastVisit, type OpenedEntry,
} from '../../ai/visit';
import { listSeen, marked, type BusyStanding, type MarkBand } from './visit-marks';

interface Desk {
  work: AiWork | null;
  needs: NeedItem[] | null;
  /** Why a list could not be read, in the tab's words (../../ai/desk.ts DeskFailure); null when both arrived. */
  failed: DeskFailure;
  /** The two reads have answered, whatever they said. */
  settled: boolean;
}

const NO_DESK: Desk = { work: null, needs: null, failed: null, settled: false };

/**
 * What a board row up for a vote says, with a vote this page has just saved
 * counted (#7510): the card's own rule (../card/model.ts savedSideFor and
 * pillWithSavedVote, #7101) read here so the List's row and its Need you
 * placement settle the moment the server takes the vote, not on the next
 * read. Null for any row that is not a change up for a vote.
 */
export interface RowVote {
  /** The side the viewer has said: the saved vote, else the row's own. */
  mine: 'yes' | 'no' | null;
  /** Yes votes counted, corrected by a saved vote the row's copy predates. */
  yes: number;
  /** How many Yes the change needs. */
  need: number;
  /** A vote saved at this row's epoch: the row leaves Needs you at once. */
  answered: boolean;
}

export function rowVoteOf(
  entry: Entry,
  saved: Record<string, { vote: 'yes' | 'no'; epoch: number | null }> | null | undefined,
  t: (id: string, values?: Record<string, string | number>) => string,
): RowVote | null {
  const b = entry.row.brief!;
  if (entry.col !== 'inreview' || !b.vote) return null;
  const specs = voteSpecs(entry.row.card);
  const specMine = specs ? (votedSide(specs.yes) || votedSide(specs.no)) : null;
  const savedSide = specs ? savedSideFor(specs.yes, saved) : null;
  // An uncounted or advisory vote moves the face, not the count (pillWithSavedVote's rule).
  const counted = !!specs && !specs.yes.uncounted && !specs.yes.advisory;
  let yes = b.vote.yes;
  const pill = shownPill(entry.row.card);
  if (pill && pill.key === 'approvals') {
    yes = pillWithSavedVote(pill, specMine, counted ? savedSide : null, t)?.yes ?? yes;
  } else if (counted && savedSide) {
    yes = Math.max(0, yes + (savedSide === 'yes' ? 1 : 0) - (specMine === 'yes' ? 1 : 0));
  }
  return { mine: savedSide || specMine, yes, need: b.vote.need, answered: savedSide != null };
}

/**
 * The Homeroom bot tab's two lists (../../ai/desk.ts keeps them a short
 * while, so this costs a read only now and then): after mount, when the
 * board publishes again, when Homeroom bot's work moves, and on `retry` (a
 * Try again, or a thread marked done), which reads them afresh.
 *
 * LIVE (1 Dec 2026): while the list is on screen it stays current as the
 * tab does, by the tab's own pace (../../ai/live.ts useLiveLists): a vote,
 * a checks verdict, a merge, a request filed, claimed or closed on this
 * project (the events socket's pushes), the browser tab coming back, and a
 * vote you saved, which leaves Needs you at once. A vote cast by somebody
 * else showed only after a reload: the kept copy answered every read the
 * board's own refresh asked for, and nothing else asked.
 */
function useDeskLists(slug: string, bump: unknown, shown: boolean): Desk & { retry: () => void } {
  const [desk, setDesk] = useState<Desk>(NO_DESK);
  const [again, setAgain] = useState(0);
  const [moved, setMoved] = useState(0);
  const showing = useMemo(() => ({ projects: new Set([slug]), botId: null }), [slug]);
  const applyPush = useCallback((push: WorkStatePush) => {
    setDesk((now) => (now.work || now.needs ? { ...now, ...applyWorkState(now.work, now.needs, push) } : now));
  }, []);
  const applyVoted = useCallback((answered: Voted) => {
    setDesk((now) => {
      const needs = withoutVoted(now.needs, answered);
      return needs === now.needs ? now : { ...now, needs };
    });
  }, []);
  useLiveLists(() => setMoved((n) => n + 1), shown, showing, applyPush, applyVoted);
  const lastMoved = useRef(0);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (!slug || !(window as unknown as { App?: { user?: unknown } }).App?.user) {
      setDesk({ work: null, needs: null, failed: null, settled: true });
      return undefined;
    }
    let live = true;
    // A read for something that moved goes past every kept copy; the first,
    // and the board's own publishes, may take the kept one.
    const fresh = moved !== lastMoved.current;
    lastMoved.current = moved;
    const read = (past = false) => {
      void readDesk(Date.now(), { fresh: past }).then(({ work, needs, failed }) => {
        if (live) setDesk({ work, needs, failed, settled: true });
      }, () => {
        if (live) setDesk({ work: null, needs: null, failed: 'failed', settled: true });
      });
    };
    read(fresh);
    const botMoved = () => { forgetDesk(); read(); };
    window.addEventListener('homeroom-bot-work-changed', botMoved);
    return () => { live = false; window.removeEventListener('homeroom-bot-work-changed', botMoved); };
  }, [slug, bump, again, moved]);
  const retry = useCallback(() => { forgetDesk(); setAgain((n) => n + 1); }, []);
  return { ...desk, retry };
}

/** The page's `?demo=1`, which every read and write of the tab's lists carries. */
function demoQs(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('demo') === '1' ? '?demo=1' : '';
}

/** This project as the tab's lists name one, from the page's own record of it. */
function appOf(slug: string): AiApp {
  const data = typeof window === 'undefined' ? null
    : (window as unknown as { AppView?: { appData?: Record<string, unknown> | null } }).AppView?.appData || null;
  const same = data && data.slug === slug ? data : null;
  return {
    slug,
    name: same && typeof same.name === 'string' ? same.name : slug,
    icon_url: same && typeof same.icon_url === 'string' ? same.icon_url : null,
    icon_emoji: same && typeof same.icon_emoji === 'string' ? same.icon_emoji : null,
  };
}

/** The Needs you feed's kinds that ask for a vote, by their row's key (../../ai/model.ts needsYou). */
const VOTE_KEY = /^need:(proposal|governance|ballot):/;

/** What a request of the viewer's own waits on them for, as the tab's pill says it. */
function yoursPill(why: string | null): string {
  const kind = why === 'plan' ? 'plan' : why === 'decide' ? 'decide' : why === 'stopped' ? 'stopped' : 'detail';
  return verbOf({ id: NEED_PILLS[kind] || 'messages:ai.pill.needsYou' });
}

/** The line under each card with nothing in it. */
/** One of AppView's named actions (the board pager's), as ../card/footer.tsx presses them. */
function callAppView(fn: string): void {
  const av = typeof window !== 'undefined' ? (window as unknown as { AppView?: Record<string, unknown> }).AppView : null;
  const go = av ? av[fn] : null;
  if (typeof go === 'function') (go as () => void).call(av);
}

const WAITS: Readonly<Record<string, string>> = {
  plan: 'project:boardList.waits.plan',
  question: 'project:boardList.waits.question',
  decide: 'project:boardList.waits.decide',
  needs_detail: 'project:boardList.waits.detail',
};

export interface BoardListProps {
  slug: string;
  /** `kind:id` of the item whose page is open beside the list, to light its row. */
  openKey?: string | null;
  /** Open a row's item beside the list. False when there is no room: then its address is followed. */
  openRef?: (ref: TopicRef) => boolean;
  /** Open one of the viewer's private threads in the chat beside the list. False when there is no room: then the tab opens it. */
  openThread?: (rootId: number) => boolean;
  /** Open a new chat set to this project beside the list. False when there is no room: then the tab's New chat opens. */
  onNewChat?: () => boolean;
  /** With the new Workshop on: the project's weeks (../workshop/workshop.tsx sinceWeeks), for Done's earlier weeks. */
  weeks?: readonly SinceWeek[];
  /** Open a week's page in the Workshop. */
  onWeek?: (week: SinceWeek) => void;
  /** Open the page of every earlier week. */
  onEarlier?: () => void;
  /** The list is on screen (the project's page is shown): its visit is open while it is. */
  shown?: boolean;
}

export function BoardList({ slug, openKey = null, openRef, openThread, onNewChat, weeks = [], onWeek, onEarlier, shown = true }: BoardListProps): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const v = useStoreState(devKanbanStore);
  // #7510: a vote this page just saved, as the card reads it: the row settles
  // from it until the next read carries the vote itself.
  const savedVotes = useStoreState(voteSavedStore);
  const filters = useStoreState(kanbanFiltersStore);
  const stored = usePrefs();
  const desk = useDeskLists(slug, v, shown);
  // 30 Nov 2026: the new Workshop (an experiment): the cards, the picture
  // rows, and the filters' Yours chip as the one switch for your own work.
  const newWorkshop = useNewWorkshop();
  const opened = useOpenCards();
  const dashboard = useStoreState(devWorkshopStore).dashboard || null;
  // Your work is somebody's: signed out, the list is everyone's whatever was stored.
  const signedIn = typeof window !== 'undefined' && !!(window as unknown as { App?: { user?: unknown } }).App?.user;
  // With the new Workshop on, Yours narrows the board's own rows (AppView
  // applies it, as it does on the Board) and the list keeps its cards: the
  // tab's bands, every one open, are the List's "Only your work" alone.
  const ownWork = newWorkshop ? false : stored.yours;
  const yoursOn = newWorkshop && signedIn && !!filters.yours;
  const prefs = signedIn ? { ...stored, yours: ownWork } : { ...stored, yours: false };
  // Done's kind chips (History's), this page's own pick; a project starts on All.
  const [historyKind, setHistoryKind] = useState<HistoryKind | null>(null);
  useEffect(() => { setHistoryKind(null); }, [slug]);
  // As the tab does it: a private thread marked done from its row's ⋯ leaves
  // at once, and an @ row's Dismiss takes it out of Needs you at once, its
  // thread back where it would be; the next read of the lists confirms both.
  const [doneRoots, setDoneRoots] = useState<ReadonlySet<number>>(() => new Set());
  const [dismissed, setDismissed] = useState<ReadonlyMap<number, string | null>>(() => new Map());
  useEffect(() => { setDoneRoots(new Set()); setDismissed(new Map()); }, [slug]);
  // 1 Dec 2026: your last visit to this project's list, as last drawn
  // (useListVisit, below, with the rows opened since patched in), and the
  // rows opened during this visit, whose unread dot goes at once too.
  const [shownVisit, setShownVisit] = useState<LastVisit | null>(null);
  const [cleared, setCleared] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { setCleared(new Set()); }, [slug]);

  const app = useMemo(() => appOf(slug), [slug]);
  const entries = useMemo(() => entriesOf(v.cols), [v.cols]);
  // With the new Workshop on, Yours narrows the rows without opening every
  // card (`yoursOn`, below): the filter bar's search and filters do both.
  const filtering = !!filters.q || filters.count > 0
    || (!newWorkshop && !!(filters.quick && (filters.quick.assignedToMe || filters.quick.yours)));

  // The tab's lists, by the tab's rules. `read`: both arrived, which is what
  // Unticked's Needs you takes as the viewer's word on what is theirs.
  // `listed`: at least one did, which Your work draws, as the tab draws what
  // it has under its note when the other could not be read.
  const read = desk.settled && !!desk.work && !!desk.needs;
  const listed = desk.settled && (!!desk.work || !!desk.needs);
  const listedWork = useMemo(() => withoutDismissed(desk.work, dismissed), [desk.work, dismissed]);
  const rows = useMemo(
    () => (listed ? needsYou(desk.needs, listedWork).filter((row) => !row.rootId || !doneRoots.has(row.rootId)) : []),
    [listed, desk.needs, listedWork, doneRoots],
  );
  const progress = useMemo(() => (listed ? inProgress(desk.needs, listedWork) : []), [listed, desk.needs, listedWork]);
  const waiting = useMemo(() => (listed ? upNext(desk.needs, listedWork) : []), [listed, desk.needs, listedWork]);
  const live = useMemo(() => (listed ? liveThisWeek(desk.work) : []), [listed, desk.work]);

  // Done runs on into this project's History, as the tab's does with this
  // project picked: read once Your work is shown, and again when Homeroom
  // bot's work moves (the server narrows it to the project).
  const [showings, setShowings] = useState(1);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const moved = () => setShowings((n) => n + 1);
    window.addEventListener('homeroom-bot-work-changed', moved);
    return () => window.removeEventListener('homeroom-bot-work-changed', moved);
  }, []);
  const history = useHistory({
    showing: prefs.yours && signedIn ? showings : 0,
    signedIn,
    projects: [slug],
    kind: historyKind,
    demo: !!demoQs(),
  });

  const dismissNamed = (row: WorkRow) => {
    const threadId = row.threadId;
    const named = row.app?.slug;
    if (!threadId || !named) return;
    setDismissed((had) => new Map([...had, [threadId, row.at]]));
    void postMentionDismiss(named, threadId, demoQs()).then((ok) => {
      if (ok) return;
      setDismissed((had) => {
        if (!had.has(threadId)) return had;
        const next = new Map(had);
        next.delete(threadId);
        return next;
      });
      (window as unknown as { PlatformUI?: { toast?: (text: string) => void } }).PlatformUI?.toast?.(tm('messages:ai.named.dismissFailed'));
    });
  };
  const markedDone = (rootId: number) => {
    setDoneRoots((had) => new Set([...had, rootId]));
    desk.retry();
  };
  // Done's strip says when the search narrows it, and its chip ends the
  // search: the Workshop's own, which the filter bar's Search chip clears.
  const clearQuery = () => {
    (window as unknown as { AppView?: { _dismissKanbanFilter?: (key: string) => void } }).AppView?._dismissKanbanFilter?.('q');
  };

  // A row of the tab's opens beside the list where the board has room, and
  // as its own address otherwise; a private thread is the tab's to show.
  const follow = (href: string | null | undefined, rootId: number | null | undefined) => {
    if (typeof window === 'undefined') return;
    if (rootId) {
      if (openThread && openThread(rootId)) return;
      window.location.hash = botTabAddress({ threadRootId: rootId });
      return;
    }
    const ref = refOfHref(href, slug, entries);
    if (ref && openRef && openRef(ref)) return;
    if (href) window.location.hash = href;
  };
  // 1 Dec 2026 (one task list, rule 9): with the new Workshop on, the search
  // finds what was said in this project's threads too (./project-search.ts),
  // listed under the cards; a message opens where a row does.
  const found = useProjectSearch(slug, newWorkshop ? filters.q || '' : '', (href) => follow(href, null));
  // The row lit is what is open beside the list: an item's page, or a
  // private thread in the chat there (the tab's own key for it).
  const chat = useMessagesSnapshot().route;
  const chatRoot = chat.embedded && chat.host === WORKSHOP_CHAT_HOST ? chat.threadRootId : null;
  const lit = chatRoot ? `private:${chatRoot}` : litKey(openKey, slug, entries);
  const lines = useAiLines({
    query: prefs.yours ? filters.q : '',
    lit,
    ready: read,
    rows,
    owed: owedCount(rows),
    progress,
    waiting,
    live,
    openRow: (row: WorkRow) => { if (prefs.yours) seeOpened(openedNeed(row)); follow(row.href, row.rootId); },
    openThread: (th: AiThread) => { if (prefs.yours) seeOpened(openedThread(th)); follow(th.href, th.rootId ?? null); },
    onDone: markedDone,
    onDismiss: dismissNamed,
    picked: [slug],
    appFor: (s: string) => (s === slug ? app : null),
    history,
    openHistory: (row: HistoryRow) => { if (prefs.yours) seeOpened(openedHistory(row)); follow(row.href, row.rootId ?? null); },
    historyKind,
    // 1 Dec 2026: Only your work's bands mark what is new since your last
    // visit to this list; the other views mark their own rows (below).
    visit: shownVisit,
    // 1 Dec 2026 (one task list): the new Workshop's rows are picture rows.
    pictures: newWorkshop,
  });

  const byKey = new Map(rows.map((row) => [row.key, row]));
  const yourNeeds: YourNeed<Line>[] | null = read ? lines.needLines.map((line) => {
    const row = byKey.get(line.key);
    return {
      key: line.key,
      thread: row && !row.rootId ? threadOfHref(row.href, slug, entries) : null,
      vote: VOTE_KEY.test(line.key),
      line,
    };
  }) : null;
  // #7510: the rows a vote this page just saved answered, so a change whose
  // board copy predates the vote leaves Needs you at once (./model.ts groupAll).
  const answered = new Set(entries.filter((e) => rowVoteOf(e, savedVotes, t)?.answered).map((e) => e.key));
  const groups = groupAll<Line>({ entries, needs: yourNeeds, filtering, answered });

  const loading = !!v.loading;

  // ── One row ────────────────────────────────────────────────────────────
  // Where a board row stands, said as the tab's row ends: what you do (act),
  // where it stands (state), or a tick once it is live.
  const entryEnd = (item: Item<Line>): LineEnd | null => {
    const e = item.entry!;
    const b = e.row.brief!;
    const end = item.end;
    if (end.kind === 'line') return item.line && item.line.end ? { kind: 'act', text: item.line.end.text } : null;
    if (end.kind === 'vote') return { kind: 'act', text: tm('messages:ai.pill.vote') };
    if (end.kind === 'yours') return { kind: 'act', text: tm(yoursPill(end.why)) };
    if (end.kind === 'waits') {
      return {
        kind: 'state',
        text: end.who
          ? t(WAITS[end.why || ''] || 'project:boardList.waits.plain', { who: end.who })
          : t('project:boardList.waits.someone'),
      };
    }
    if (end.kind === 'tick') return { kind: 'tick', text: t('project:boardList.live') };
    const pill = b.pill || e.row.card.pill?.state || null;
    // A change up for approval says where its vote stands, and the viewer's
    // own vote where they have cast one: its pill's own words unless those
    // are the bare tally, which alone ("1 / 3") says too little on a row.
    if (e.col === 'inreview' && b.vote) {
      const votes = rowVoteOf(e, savedVotes, t)!;
      const tally = { yes: votes.yes, need: b.vote.need };
      if (votes.mine === 'yes') return { kind: 'state', text: t('project:boardList.vote.saidYes', tally) };
      if (votes.mine === 'no') return { kind: 'state', text: t('project:boardList.vote.saidNo', tally) };
      if (!pill || pill.plainVote) return { kind: 'state', text: t('project:boardList.vote.open', tally) };
      return { kind: 'state', text: pill.label };
    }
    const word = b.tags[0]?.label || pill?.label || '';
    return word ? { kind: 'state', text: word } : null;
  };

  // A board row as the tab's row (../../ai/lists.tsx Row) draws one: this
  // project's tile, its name over the item's code ("PR#40", "R#18"), the
  // title over who, when and what it is for, one tag at its end. It opens
  // beside the list where the board has room, and as its page otherwise.
  // A Needs you row the tab listed keeps what the tab's row carried: the
  // Dismiss of a thread somebody named you in, and its new-messages mark.
  // What a board row is, in the glyph the tab's rows carry: on the new
  // Workshop's picture rows, it stands where a row with no picture has none
  // (../../ai/glyph-tile.tsx). A row the tab listed keeps the tab's.
  // 1 Dec 2026 (one row, both lists): by the one rule the tab's rows are
  // drawn by (./task-model.ts glyphOf): what it is, unless it asks you.
  const entryGlyph = (item: Item<Line>): Glyph => {
    if (item.line) return item.line.glyph;
    return glyphOf(entryTask(item, myVoteOf(item)), entryKind(item.entry!.row.brief!));
  };
  // The viewer's own vote on a change up for one, off the card's vote specs
  // and a vote this page just saved (#7510: rowVoteOf reads both).
  const myVoteOf = (item: Item<Line>): 'yes' | 'no' | null => (item.entry ? rowVoteOf(item.entry, savedVotes, t)?.mine ?? null : null);
  // #7510: and the count In progress's tag draws ("You said yes · 2/3") is
  // the saved vote's too, before the board's next read carries it.
  const taskOf = (item: Item<Line>) => {
    const task = entryTask(item, myVoteOf(item));
    const votes = item.entry ? rowVoteOf(item.entry, savedVotes, t) : null;
    return votes && task.vote ? { ...task, vote: { ...task.vote, yes: votes.yes, need: votes.need } } : task;
  };
  const entryLine = (item: Item<Line>): Line => {
    const e = item.entry!;
    const tab = item.line;
    const b = e.row.brief!;
    const title = e.row.card.title.text;
    const href = openHref(slug, e.row.card);
    const end = entryEnd(item);
    return {
      key: item.key,
      kind: b.kind,
      app,
      glyph: newWorkshop ? entryGlyph(item) : 'code',
      // Its number by the tab's rule too (./task-model.ts rowNumbers): a
      // change's own, said with what it is for ("PR#7315 · … · for #7329").
      number: rowNumbers({ kind: entryKind(b), own: Number(b.n) || null, change: b.noun === 'change' ? Number(b.n) || null : null, requests: b.linked }).number,
      title,
      right: end ? end.text : '',
      tooltip: title,
      why: null,
      owe: !!end && end.kind === 'act',
      lit: !!openKey && !!e.ref && `${e.ref.kind}:${e.ref.id}` === openKey,
      open: () => {
        if (e.ref && openRef && openRef(e.ref)) return;
        if (href && typeof window !== 'undefined') window.location.hash = href;
      },
      // On the new Workshop's list, one project's, the row names its number alone, beside its picture.
      project: newWorkshop ? '' : app.name || app.slug,
      ref: b.n ? codeWords(b) : '',
      sub: rowWords(b, { whoFirst: true, code: false }),
      // The narrow row's "R#7364 · 5d ago": the time its second line says.
      when: b.ago,
      end: end || undefined,
      dismiss: tab?.dismiss ?? null,
      fresh: !!tab?.fresh,
      pic: newWorkshop ? b.pic || null : undefined,
      // 1 Dec 2026 (one task list): on the new Workshop's cards, what the row
      // is as the one set of rules reads it, when it was made (Needs you is
      // newest first) and its kind.
      ...(newWorkshop ? {
        task: taskOf(item),
        at: b.at ? new Date(b.at).toISOString() : null,
        past: entryKind(b),
        // 9 Dec 2026: who made it, for its card's faces (./task-model.ts cardPeople).
        who: b.mine ? { you: true } : b.byBot ? { bot: true } : cardMaker(b.by),
      } : {}),
    };
  };
  // A row the tab lists that the board has no row for (a private thread, a
  // thread only the tab's lists reach) is the tab's own line already.
  // On the new Workshop's list every row is a picture row: a tab's line too, framed.
  // 1 Dec 2026 (one task list): a private thread of the viewer's is marked
  // Only you (only they see it) where the row's number would be, its lock
  // in the picture's place, as the Homeroom bot tab draws it.
  const onlyYou = (line: Line): Line => (line.done || line.kind === 'private' || line.kind === 'closed'
    ? { ...line, project: '', ref: tm('messages:ai.short.private'), pic: null }
    : line);
  const itemLines = (items: readonly Item<Line>[]): Line[] => items.flatMap((item) => (
    item.entry ? [entryLine(item)] : item.line ? [newWorkshop ? onlyYou({ ...item.line, pic: item.line.pic ?? null }) : item.line] : []
  ));

  // ── What is new since your last visit to this list (./visit-marks.ts) ─
  // The rows of each band as both views draw them, before any mark.
  const notStarted = t('project:boardList.notStarted');
  const standing = (items: readonly Item<Line>[], as: BusyStanding) => itemLines(items).map((line) => [line, as] as const);
  const baseNeeds = itemLines(groups.needs);
  // 1 Dec 2026 (one task list): a row of Requests whose work is live (a
  // fresh claim, a session under way) is being made, and keeps its own
  // words: "Not started" never stands on a row its card counts as made.
  const baseOthers = [
    ...standing(groups.others, 'others'),
    ...standing(groups.backlog, 'backlog').map(([line, as]) => [(line.task && line.task.stage !== 'notStarted' ? line : {
      ...line, right: notStarted, owe: false, end: { kind: 'state', text: notStarted },
    }) as Line, as] as const),
  ];
  // 1 Dec 2026 (release stalls): a merged change of Homeroom itself that is
  // not live yet is In progress, "Going live", in both lists (./model.ts
  // entryTask); the board's Done column holds it, so it is taken from there.
  const goingLive = (item: Item<Line>) => !!newWorkshop && item.entry?.col === 'done' && item.entry.row.brief?.release === 'going';
  const baseMoving = [...standing(groups.making, 'making'), ...standing(groups.review, 'review'), ...standing(groups.done.filter(goingLive), 'review')];
  // Done: when each went live; on the new Workshop, with the viewer's own
  // private threads about this project marked done this week, Only you.
  const closedMine = newWorkshop && !filtering ? lines.liveLines.filter((line) => line.kind === 'closed')
    .map((line) => ({ line: onlyYou({ ...line, pic: null }), at: Date.parse(String(line.at || '')) || 0 })) : [];
  const baseDone = [
    ...groups.done.filter((item) => !goingLive(item)).flatMap((item) => itemLines([item]).map((line) => ({ line, at: Number(item.entry?.row.brief?.at) || 0 }))),
    ...closedMine,
  ].sort((a, b) => b.at - a.at);
  // The visit: open while the list is on screen, its record what the list
  // holds once the board (this project's) and the tab's lists are read.
  const visitReady = !loading && desk.settled && v.slug === slug;
  const record = listSeen({
    needs: baseNeeds,
    busy: [...baseOthers, ...baseMoving],
    done: baseDone.map((item) => item.line),
  }, read ? visitSeen(rows, progress, waiting, live) : null);
  const [session, setSession] = useState(0);
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const again = () => setSession((n) => n + 1);
    document.addEventListener('sv:session', again);
    return () => document.removeEventListener('sv:session', again);
  }, []);
  const lastVisit = useListVisit({ visible: shown && signedIn, session, ready: visitReady, seen: record, demo: demoQs(), app: slug });
  useEffect(() => { setShownVisit(lastVisit); }, [lastVisit]);
  function seeOpened(entry: OpenedEntry) {
    if (!lastVisit) return;
    setShownVisit((now) => withOpened(now ?? lastVisit, ...entry));
    noteOpened(entry[0], entry[1], entry[2], demoQs(), slug);
  }
  const newSince = shownVisit ? sinceWords(shownVisit.since, lines.locale) : '';
  // A row with its mark, whose opening clears it at once: the record learns
  // it was seen (seeOpened), and its unread dot goes with it.
  const mark = (line: Line, band: MarkBand, as = '', at: number | null = null): Line => {
    if (cleared.has(line.key)) return { ...line, fresh: false, isNew: false };
    const drawn = marked(line, shownVisit, band, as, at);
    const open = drawn.open;
    return {
      ...drawn,
      open: () => {
        setCleared((had) => (had.has(line.key) ? had : new Set([...had, line.key])));
        seeOpened([band, line.key, as]);
        open();
      },
    };
  };
  const needsMarked = newFirst(baseNeeds.map((line) => mark(line, 'needs')));
  const othersMarked = newFirst(baseOthers.map(([line, as]) => mark(line, 'busy', as)));
  const movingMarked = newFirst(baseMoving.map(([line, as]) => mark(line, 'busy', as)));
  // 1 Dec 2026 (release stalls): a Done row whose source says more than
  // "Live" ("Release failed") wears that tag (./task-model.ts).
  const sayTag = (w: TaskWords) => t(w.id, w.values);
  const doneMarked = baseDone.map((item) => ({ line: mark(withTag(item.line, sayTag), 'done', '', item.at), at: item.at }));

  // ── The bands ──────────────────────────────────────────────────────────
  // The tab's own (../../ai/lists.tsx Band): its card, its strip, its rows
  // and its Show more under a long band. Nothing folds. A band keeps the
  // group's key the page's checks find it by (`data-board-list-group`).
  const names = {
    needs: t('project:boardList.group.needs'),
    others: t('project:boardList.group.others'),
    progress: t('project:boardList.group.progress'),
    done: t('project:boardList.group.done'),
  };
  // While the filter bar narrows the board, every match is in sight.
  const first = (n: number) => (filtering ? Infinity : n);
  const band = (key: string, list: string, head: ReactNode, body: ReactNode) => (
    <Band flush sheet={key} list={list} sectionProps={{ 'data-board-list-group': key }} head={head}>{body}</Band>
  );
  // `empty`: the words beside the name, and its whole spoken name, when a band says it is done (Needs you's "all done").
  // `news`: how many of its rows are new since your last visit, the tab's "2 new".
  const strip = (name: string, icon: ReactNode, count: number, owe = false, empty: { aside: string; spoken: string } | null = null, news = 0) => (
    <BandHead
      owe={owe}
      news={news}
      icon={icon}
      name={name}
      count={count || null}
      aside={empty ? empty.aside : null}
      spoken={count ? t('project:boardList.heading.count', { count, group: name }) : empty ? empty.spoken : name}
    />
  );
  const loadingRows = (name: string) => <LoadingLines label={t('project:kanban.column.loading', { column: name })} />;
  // The new Workshop's cards: while a section is read its card says so,
  // where its line will be; and short facts on one line, joined as the
  // language on screen joins them.
  const reading = (name: string) => t('project:kanban.column.loading', { column: name });
  const facts = (parts: readonly string[]) => joinFacts(parts, t);

  // ── The head: the tab's own line, over either view ────────────────────
  // New chat opens beside the list where the chat is (the Workshop's
  // `onNewChat`), else the tab's New chat set to this project. A guest has
  // nothing of their own to count and no chat, so no head.
  const openNewChat = () => {
    if (onNewChat && onNewChat()) return;
    if (typeof window !== 'undefined') window.location.hash = botNewAddress({ project: slug });
  };
  const headCard = (ready: boolean, needCount: number, progressCount: number) => (signedIn ? (
    <HeadCard flush>
      <BotHero heading={false} ready={ready} needCount={needCount} progressCount={progressCount} newChat={<NewChatButton onOpen={openNewChat} />} />
    </HeadCard>
  ) : null);

  // ── Your work: the tab's three bands for this project, drawn by the tab ─
  if (prefs.yours) {
    return (
      <div id="dev-board-list" className="board-list" data-board-list="yours">
        <div className="ai-lists flex min-w-0 flex-col gap-3">
          {headCard(read, lines.needCount, lines.progressCount)}
          <AiBands
            flush
            lines={lines}
            ready={read}
            failed={desk.settled ? desk.failed : null}
            onRetry={desk.retry}
            query={filters.q}
            onQueryClear={clearQuery}
            history={history}
            historyKind={historyKind}
            onHistoryKind={setHistoryKind}
          />
        </div>
      </div>
    );
  }

  // ── The new Workshop: the board's rows, a card a section, what needs you first
  // 1 Dec 2026 (one task list): drawn by the Homeroom bot tab's own cards
  // (./task-cards.tsx TaskCards) under the one set of rules (./task-model.ts):
  // every open row carries its facts (./model.ts entryTask, set in
  // entryLine above), and which card it is in, its card's facts, its tag and
  // the order are the rules'. This adapter supplies the rows, Done (this
  // week, then the earlier weeks), the search's messages and the notes.
  if (newWorkshop) {
  const doneCol = v.cols.find((c) => c.key === 'done') || null;
  const issuesCol = v.cols.find((c) => c.key === 'issues') || null;
  const rest = restOf(v.cols, 'inprogress');
  // Done: when each went live, for its weeks (./done-weeks.tsx), and the
  // viewer's own private threads about this project marked done this week,
  // Only you, in their place by day (1 Dec 2026, one task list).
  // 1 Dec 2026 (one task list): an archived session or change is done, in
  // Done by the week it was archived; it never sits in In progress.
  // 2 Dec 2026 (#7377): its row only opens the change, and Unarchive is its
  // own bordered button at the row's end, the one press that restores it
  // (as a done private thread keeps Reopen).
  const archivedDone: DoneItem[] = restOf(v.cols, 'inprogress').flatMap((row) => (row.t === 'archived' ? row.rows : [])).map((r) => ({
    line: {
      key: `archived:${r.id}`,
      kind: 'archived',
      app,
      glyph: 'code',
      number: null,
      title: r.label,
      right: t('project:kanban.archived.unarchive'),
      tooltip: r.label,
      why: null,
      owe: false,
      open: () => follow(changeHref(slug, r.id), null),
      project: '',
      ref: '',
      sub: t('project:kanban.archived.state'),
      action: {
        text: t('project:kanban.archived.unarchive'),
        title: t('project:kanban.archived.restoreTitle'),
        press: () => (window as unknown as { AppView?: { _unarchiveSession?: (id: number) => Promise<unknown> } }).AppView?._unarchiveSession?.(r.id),
      },
      pic: null,
      task: { stage: 'done' },
      at: r.at ? new Date(r.at).toISOString() : null,
      past: 'change',
    } as Line,
    at: Number(r.at) || 0,
  }));
  const doneItems: DoneItem[] = filtering ? doneMarked : [...doneMarked, ...archivedDone].sort((a, b) => b.at - a.at);
  const doneLines = doneItems.map((item) => item.line);
  // Yours narrows the rows as the filter bar does, but leaves the cards as they were.
  const narrowed = filtering || yoursOn;
  // An empty card's words: the one wording both lists use (./task-model.ts noneWordsOf).
  const noneId = (key: 'needs' | 'progress' | '') => noneWordsOf(key, { narrowed: filtering, yours: yoursOn });
  // Done's head (its number, line, days, tag and deck) is narrowed by the
  // filter bar alone: Yours leaves it this week's, of yours (1 Dec 2026).
  const doneShown = doneRows(doneItems, filtering, !!doneCol?.footer && doneCol.footer.kind === 'loadMerged', Date.now());
  // Every open row, whichever band the board had it in, for the rules to place.
  const openRows = [...needsMarked, ...othersMarked, ...movingMarked];

  // RULE 14: what In progress held that was no row (an archived session,
  // a note) is a picture row, pressed to restore it, or a quiet note; and
  // the board's pager under the requests is the card's one Show more.
  // (1 Dec 2026: an archived session is Done's, above.)
  const notes = rest.filter((row) => row.t === 'note');
  const progressExtra = notes.length ? (
    <>
      {notes.map((row) => (row.t === 'note' ? <BandNote key={row.key} data-board-list-note="">{row.text}</BandNote> : null))}
    </>
  ) : null;
  const pager = issuesCol && issuesCol.footer ? issuesCol.footer : null;
  const othersMore: BandMore | null = !pager ? null
    : pager.kind === 'github' ? {
      label: t('project:kanban.footer.moreRequests'),
      onPress: () => { if (typeof window !== 'undefined') window.open(pager.href, '_blank', 'noopener'); },
    }
      : pager.kind === 'showAll' ? { onPress: () => callAppView('showAllDone') }
        : pager.kind === 'loadMerged' ? { onPress: () => callAppView('loadMoreMerged'), busy: pager.loading }
          : null;
  const othersNote = pager && pager.kind === 'moreCompleted' ? <BandNote>{t('project:kanban.footer.moreCompleted', { count: pager.n })}</BandNote> : null;

  // Done's number is what went live this week (the Workshop's own count,
  // AppView's dashboard), its rows this week's and then each week before
  // it as one row (./done-weeks.tsx); while the list is narrowed, what
  // matches, newest first. With nothing live this week: "None this week ·
  // N before" (./task-model.ts doneWords).
  const nowMs = Date.now();
  const liveToday = doneItems.filter((item) => item.at >= dayStartUtc(nowMs)).length;
  const total = doneCol ? doneCol.count : doneLines.length;
  const week = dashboard ? Math.max(0, Number(dashboard.shippedWeek) || 0) : null;
  const yoursDone = yoursDoneHead(doneItems, !!doneCol?.footer && doneCol.footer.kind === 'loadMerged', nowMs);
  const doneCount = filtering ? doneLines.length : yoursOn ? yoursDone.week : week ?? total;
  // 9 Dec 2026: while its number is this week's alone, Done says so ("Done this week").
  const cardNames = !filtering && (yoursOn || week != null) ? { ...names, done: t('project:boardList.group.doneWeek') } : names;
  const doneSaid = yoursOn ? yoursDone.said : doneWords({ week, before: week ? 0 : total });
  const doneLine = filtering || (yoursOn && !doneLines.length)
    ? (doneLines.length ? t('project:boardList.card.done.live', { count: doneLines.length }) : t(noneId('')))
    : t(doneSaid.id, doneSaid.values);
  // Done's week, a bar a day, unless a search or filter narrows the list:
  // with Yours ticked it is your week (1 Dec 2026).
  const doneWeek = !filtering && doneShown.lines.length ? doneDays(doneItems, doneShown.more, nowMs) : null;

  // RULE 12: a search that matches nothing, rows or messages: one note.
  const q = (filters.q || '').trim();
  const nothingMatches = !!q && !loading && desk.settled && found.settled
    && !openRows.length && !doneLines.length && !found.foundLines.length;
  const noMatches = nothingMatches ? (
    <SearchEmpty
      plane={PLANE_FLUSH}
      text={t(found.foundFailed ? 'project:boardList.search.noneRows' : 'project:boardList.search.none', { query: q })}
      data-board-list-empty=""
    />
  ) : null;

  return (
    <div id="dev-board-list" className="board-list" data-board-list="all" data-board-list-look="cards">
      <div className="ai-lists flex min-w-0 flex-col gap-3">
        {/* No head card: the Workshop's head ends its first line with New chat
            (../workshop/workshop.tsx `.dev-ws-newchat`), and the cards carry the counts. */}
        <TaskCards
          rows={openRows}
          ready={{ needs: !loading && desk.settled, others: !loading, progress: !loading }}
          reading={(key) => reading(names[key])}
          names={cardNames}
          lists={{ needs: 'work', others: 'others', progress: 'busy', done: 'done' }}
          opened={opened}
          onToggle={(key, next) => setCardOpen(key, next)}
          narrowed={filtering}
          none={(key) => t(noneId(key))}
          since={newSince}
          extra={{ progress: progressExtra, others: othersNote }}
          more={{ others: othersMore }}
          // RULE 13: the tab's lists could not be read: the tab's card, with Try again.
          failed={desk.settled ? desk.failed : null}
          onRetry={desk.retry}
          plane={PLANE_FLUSH}
          // 9 Dec 2026: the project's own list wears the Workshop's look (./list-card.tsx).
          look="workshop"
          noMatches={noMatches}
          found={<FoundCards lines={found} flush project onFoundRetry={found.retry} />}
          done={{
            count: loading || doneCol?.pending ? null : doneCount,
            line: loading || doneCol?.pending ? reading(names.done) : doneLine,
            days: loading || doneCol?.pending ? null : doneWeek,
            badge: !loading && !doneCol?.pending && !filtering && liveToday ? { text: t('project:boardList.card.today', { count: liveToday }), state: 'plain' } : null,
            peeks: filtering ? doneLines : doneShown.lines,
            open: opened.done,
            some: doneLines.length > 0 || !!doneCol?.footer || (!narrowed && weeks.some((w) => !w.live)),
            onToggle: (next) => setCardOpen('done', next),
            children: (
              <DoneWeeks
                items={doneItems}
                narrowed={narrowed}
                footer={doneCol ? doneCol.footer : null}
                weeks={weeks}
                onWeek={onWeek}
                onEarlier={onEarlier}
                since={newSince}
              />
            ),
          }}
        />
      </div>
    </div>
  );
  }

  // ── Everyone's: the board's rows in the tab's bands, what needs you first
  const waitingNeeds = loading || !desk.settled;
  const doneCol = v.cols.find((c) => c.key === 'done') || null;
  const issuesCol = v.cols.find((c) => c.key === 'issues') || null;
  const extras = restOf(v.cols, 'inprogress');
  // Each band's rows with their marks, what is new since your last visit
  // first (above). In progress: what is being made, then what waits for
  // approval, each row's tag saying which. Only what moves.
  const needLines = needsMarked;
  const movingLines = movingMarked;
  // Waiting on someone: what waits on a person's answer, then what nobody
  // has started, last, each row tagged Not started. Both wait for somebody
  // to move, as the Homeroom bot tab's "Not moving" says of either. Its head
  // counts what waits on an answer and says the rest in words ("2 · 67 not
  // started"), so a long backlog does not bury the few somebody can unblock.
  const answerLines = baseOthers.filter(([, as]) => as === 'others');
  const backlogLines = baseOthers.filter(([, as]) => as === 'backlog');
  const othersLines = othersMarked;
  const othersHead = (
    <BandHead
      icon={<UserGroupIcon />}
      news={newCount(othersLines)}
      name={names.others}
      count={answerLines.length || null}
      aside={backlogLines.length ? t('project:boardList.waiting.notStarted', { count: backlogLines.length }) : null}
      spoken={backlogLines.length
        ? (answerLines.length
          ? t('project:boardList.waiting.spoken', { group: names.others, waiting: answerLines.length, count: backlogLines.length })
          : t('project:boardList.waiting.spokenNotStarted', { group: names.others, count: backlogLines.length }))
        : answerLines.length ? t('project:boardList.heading.count', { count: answerLines.length, group: names.others }) : names.others}
    />
  );
  // Done, newest first, with what went live since your last visit (or has
  // something unread) before the rest.
  const doneLines = newFirst(doneMarked.map((item) => item.line));
  const issuesFoot = issuesCol && issuesCol.footer ? <div className="board-list-foot"><FooterView f={issuesCol.footer} /></div> : null;
  return (
    <div id="dev-board-list" className="board-list" data-board-list="all">
      <div className="ai-lists flex min-w-0 flex-col gap-3">
        {headCard(!loading && desk.settled, needLines.length, movingLines.length)}
        {/* Empty, each band says so in the tab's own words (../../ai/lists.tsx). */}
        {band('needs', 'work', strip(names.needs, <UserIcon />, waitingNeeds ? 0 : needLines.length, true,
          !waitingNeeds && !needLines.length ? { aside: tm('messages:ai.band.allDone'), spoken: tm('messages:ai.band.allDoneSpoken') } : null,
          waitingNeeds ? 0 : newCount(needLines)),
          waitingNeeds ? loadingRows(names.needs)
            : needLines.length ? <BandRows lines={needLines} first={first(BAND_FIRST.needs)} since={newSince} />
              : <NothingNeedsYou progressCount={movingLines.length} />)}

        {!loading && (othersLines.length || issuesFoot) ? band('others', 'others', othersHead,
          <>
            {othersLines.length ? <BandRows lines={othersLines} first={first(BAND_FIRST.busy)} since={newSince} lift="moved" /> : null}
            {issuesFoot}
          </>) : null}

        {band('progress', 'busy', strip(names.progress, <ClockIcon />, loading ? 0 : movingLines.length, false, null, loading ? 0 : newCount(movingLines)),
          loading ? loadingRows(names.progress) : (
            <>
              {movingLines.length ? <BandRows lines={movingLines} first={first(BAND_FIRST.busy)} since={newSince} lift="moved" />
                : <BandNote>{filtering ? t('project:boardList.empty.filtered') : tm('messages:ai.band.progressEmpty')}</BandNote>}
              {extras.map((row) => <div key={row.key} className="board-list-extra"><ListRowView row={row} /></div>)}
            </>
          ))}

        {band('done', 'done', strip(names.done, <CheckIcon strokeWidth="2.25" />, loading || doneCol?.pending ? 0 : (doneCol ? doneCol.count : doneLines.length), false, null,
          loading || doneCol?.pending ? 0 : newCount(doneLines)),
          loading || doneCol?.pending ? loadingRows(names.done) : (
            <>
              {doneCol && doneCol.status ? <p className="board-list-status" title={doneCol.status.title}>{doneCol.status.text}</p> : null}
              {doneLines.length ? <BandRows lines={doneLines} first={first(BAND_FIRST.done)} since={newSince} />
                : <BandNote>{tm('messages:ai.history.empty')}</BandNote>}
              {doneCol && doneCol.footer ? <div className="board-list-foot"><FooterView f={doneCol.footer} /></div> : null}
            </>
          ))}
      </div>
    </div>
  );
}

/** The item a page address names, as the Workshop's panel opens one: by its number for a request or a decision, by the change's own id for a change. */
export function refOfHref(href: string | null | undefined, slug: string, entries: readonly Entry[]): TopicRef | null {
  const match = /^#?\/?app\/([^/?#]+)\/dev\/(issues|changes|governance)\/(\d{1,10})/.exec(String(href || ''));
  if (!match) return null;
  let named = match[1];
  try { named = decodeURIComponent(named); } catch { /* as written */ }
  if (named !== slug) return null;
  const n = Number(match[3]);
  if (match[2] === 'issues') return { kind: 'issue', id: n };
  if (match[2] === 'governance') return { kind: 'gov', id: n };
  const found = entries.find((e) => {
    const b = e.row.brief!;
    return b.kind !== 'request' && b.kind !== 'vote' && Number(b.n) === n && !!e.ref && e.ref.kind === 'proposal';
  });
  return found ? found.ref : null;
}

/** The tab's own key for the page open beside the list (../../ai/column.ts columnKey), so its row is lit. */
export function litKey(openKey: string | null, slug: string, entries: readonly Entry[]): string | null {
  const match = /^(issue|proposal|gov):(\d+)$/.exec(String(openKey || ''));
  if (!match) return null;
  const id = Number(match[2]);
  const app = `app/${slug}/dev`;
  if (match[1] === 'issue') return `page:${app}/issues/${id}`;
  if (match[1] === 'gov') return `page:${app}/governance/${id}`;
  const entry = entries.find((e) => !!e.ref && e.ref.kind === 'proposal' && e.ref.id === id);
  const n = entry ? Number(entry.row.brief!.n) : 0;
  // A change made for a request is its request's thread, and that is the row the tab lists.
  const linked = entry ? entry.row.brief!.linked : [];
  if (linked.length) return `page:${app}/issues/${linked[0]}`;
  return n ? `page:${app}/changes/${n}` : null;
}
