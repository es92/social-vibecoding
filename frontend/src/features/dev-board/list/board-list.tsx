/**
 * THE NEW WORKSHOP (30 Nov 2026), an experiment (../../../lib/new-workshop.ts,
 * Settings › Experimental), draws this list as the Workshop itself: each
 * section a card with a peek (./list-card.tsx: its number, its name over one
 * line saying what it is made of, its first three things as small pictures,
 * opening in place; Needs you starts open, ./open-cards.ts), every row led by
 * its change's after still or its project's tile, and the filters' Yours chip
 * in the place of "Only your work". Off, this list is drawn as below.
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

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { CheckIcon, ClockIcon, UserGroupIcon, UserIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { useStoreState } from '../../../lib/use-store-state';
import { forgetDesk, readDesk, type DeskFailure } from '../../ai/desk';
import { botNewAddress, botTabAddress } from '../../ai/door';
import type { HistoryKind } from '../../ai/filter-address';
import { useHistory, type HistoryRow } from '../../ai/history';
import { BAND_FIRST, useAiLines, verbOf, type Glyph, type Line, type LineEnd } from '../../ai/lines';
import { AiBands, Band, BandHead, BandNote, BandRows, BotHero, FoundCards, HeadCard, LoadingLines, NothingNeedsYou, type BandMore } from '../../ai/lists';
import { NewChatButton } from '../../ai/new-chat-button';
import { useMessagesSnapshot } from '../../messages/store';
import { postMentionDismiss } from '../../ai/mention-dismiss';
import {
  NEED_PILLS, inProgress, liveThisWeek, needsYou, owedCount, upNext, withoutDismissed,
  type AiApp, type AiThread, type AiWork, type NeedItem, type WorkRow,
} from '../../ai/model';
import { devKanbanStore, devWorkshopStore } from '../card/cards-store';
import { openHref, voteSpecs } from '../card/fold';
import { FooterView } from '../card/footer';
import { ListRowView } from '../card/list-rows';
import { votedSide } from '../card/model';
import { kanbanFiltersStore } from '../kanban-filters-store';
import { codeWords, rowWords, type TopicRef } from '../workshop/work-row';
import {
  entriesOf, entryKind, entryTask, groupAll, restOf, threadOfHref,
  type Entry, type Item, type YourNeed,
} from './model';
import { WORKSHOP_CHAT_HOST } from './beside-chat';
import { usePrefs } from './prefs';
import { TaskCards } from './task-cards';
import { doneWords } from './task-model';
import { useProjectSearch } from './project-search';
import { setCardOpen, useOpenCards, type CardKey } from './open-cards';
import { DoneWeeks, dayStartUtc, doneDays, doneRows, type DoneItem } from './done-weeks';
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
 * The Homeroom bot tab's two lists (../../ai/desk.ts keeps them a short
 * while, so this costs a read only now and then): after mount, when the
 * board publishes again, when Homeroom bot's work moves, and on `retry` (a
 * Try again, or a thread marked done), which reads them afresh.
 */
function useDeskLists(slug: string, bump: unknown): Desk & { retry: () => void } {
  const [desk, setDesk] = useState<Desk>(NO_DESK);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (!slug || !(window as unknown as { App?: { user?: unknown } }).App?.user) {
      setDesk({ work: null, needs: null, failed: null, settled: true });
      return undefined;
    }
    let live = true;
    const read = () => {
      void readDesk().then(({ work, needs, failed }) => {
        if (live) setDesk({ work, needs, failed, settled: true });
      }, () => {
        if (live) setDesk({ work: null, needs: null, failed: 'failed', settled: true });
      });
    };
    read();
    const moved = () => { forgetDesk(); read(); };
    window.addEventListener('homeroom-bot-work-changed', moved);
    return () => { live = false; window.removeEventListener('homeroom-bot-work-changed', moved); };
  }, [slug, bump, again]);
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
const NONE_IDS = {
  needs: 'project:boardList.card.needs.none',
  others: 'project:boardList.card.others.none',
  progress: 'project:boardList.card.progress.none',
} as const;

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
  const filters = useStoreState(kanbanFiltersStore);
  const stored = usePrefs();
  const desk = useDeskLists(slug, v);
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
  const groups = groupAll<Line>({ entries, needs: yourNeeds, filtering });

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
      const specs = voteSpecs(e.row.card);
      const mine = specs ? (votedSide(specs.yes) || votedSide(specs.no)) : null;
      const tally = { yes: b.vote.yes, need: b.vote.need };
      if (mine === 'yes') return { kind: 'state', text: t('project:boardList.vote.saidYes', tally) };
      if (mine === 'no') return { kind: 'state', text: t('project:boardList.vote.saidNo', tally) };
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
  const entryGlyph = (item: Item<Line>): Glyph => {
    if (item.line) return item.line.glyph;
    const e = item.entry!;
    const end = item.end;
    if (end.kind === 'vote') return 'ballot';
    if (end.kind === 'tick') return 'check';
    if (end.kind === 'waits' || end.kind === 'yours') {
      if (end.why === 'question' || end.why === 'needs_detail') return 'chat';
      if (end.why === 'plan') return end.kind === 'yours' ? 'play' : 'clock';
      return end.kind === 'yours' ? 'hand' : 'clock';
    }
    if (e.row.brief!.kind === 'request') return 'bubble';
    return e.col === 'inreview' ? 'clock' : 'code';
  };
  // The viewer's own vote on a change up for one, off the card's vote specs.
  const myVoteOf = (item: Item<Line>): 'yes' | 'no' | null => {
    const e = item.entry;
    if (!e || e.col !== 'inreview' || !e.row.brief?.vote) return null;
    const specs = voteSpecs(e.row.card);
    return specs ? (votedSide(specs.yes) || votedSide(specs.no)) : null;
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
      number: Number(b.n) || null,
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
      end: end || undefined,
      dismiss: tab?.dismiss ?? null,
      fresh: !!tab?.fresh,
      pic: newWorkshop ? b.pic || null : undefined,
      // 1 Dec 2026 (one task list): on the new Workshop's cards, what the row
      // is as the one set of rules reads it, when it was made (Needs you is
      // newest first) and its kind.
      ...(newWorkshop ? {
        task: entryTask(item, myVoteOf(item)),
        at: b.at ? new Date(b.at).toISOString() : null,
        past: entryKind(b),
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
  const baseMoving = [...standing(groups.making, 'making'), ...standing(groups.review, 'review')];
  // Done: when each went live; on the new Workshop, with the viewer's own
  // private threads about this project marked done this week, Only you.
  const closedMine = newWorkshop && !filtering ? lines.liveLines.filter((line) => line.kind === 'closed')
    .map((line) => ({ line: onlyYou({ ...line, pic: null }), at: Date.parse(String(line.at || '')) || 0 })) : [];
  const baseDone = [
    ...groups.done.flatMap((item) => itemLines([item]).map((line) => ({ line, at: Number(item.entry?.row.brief?.at) || 0 }))),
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
  const doneMarked = baseDone.map((item) => ({ line: mark(item.line, 'done', '', item.at), at: item.at }));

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
  const facts = (parts: readonly string[]) => parts.filter(Boolean)
    .reduce((so, next) => (so ? t('project:facts.pair', { first: so, second: next }) : next), '');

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
  // Done by the week it was archived, keeping Unarchive as its row's action
  // (as a done private thread keeps Reopen); it never sits in In progress.
  const archivedDone: DoneItem[] = restOf(v.cols, 'inprogress').flatMap((row) => (row.t === 'archived' ? row.rows : [])).map((r) => ({
    line: {
      key: `archived:${r.id}`,
      kind: 'archived',
      app,
      glyph: 'code',
      number: null,
      title: r.label,
      right: t('project:kanban.archived.unarchive'),
      tooltip: t('project:kanban.archived.restoreTitle'),
      why: null,
      owe: false,
      open: () => {
        (window as unknown as { AppView?: { _unarchiveSession?: (id: number) => void } }).AppView?._unarchiveSession?.(r.id);
      },
      project: '',
      ref: '',
      sub: t('project:kanban.archived.state'),
      end: { kind: 'word', text: t('project:kanban.archived.unarchive') },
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
  const noneId = (key: string) => (filtering ? 'project:boardList.card.filtered' : yoursOn ? 'project:boardList.card.yoursNone' : key);
  const doneShown = doneRows(doneItems, narrowed, !!doneCol?.footer && doneCol.footer.kind === 'loadMerged', Date.now());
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
  const doneCount = narrowed ? doneLines.length : week ?? total;
  const doneSaid = doneWords({ week, before: week ? 0 : total });
  const doneLine = narrowed
    ? (doneLines.length ? t('project:boardList.card.done.live', { count: doneLines.length }) : t(noneId('')))
    : t(doneSaid.id, doneSaid.values);
  // Done's week, a bar a day, while the list is the whole project's.
  const doneWeek = !narrowed && doneShown.lines.length ? doneDays(doneItems, doneShown.more, nowMs) : null;

  // RULE 12: a search that matches nothing, rows or messages: one note.
  const q = (filters.q || '').trim();
  const nothingMatches = !!q && !loading && desk.settled && found.settled
    && !openRows.length && !doneLines.length && !found.foundLines.length;
  const noMatches = nothingMatches ? (
    <div className="rounded-[20px] bg-[color:var(--dc-sheet-solid)] px-4 py-3 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]" data-ai-search-empty="" data-board-list-empty="">
      <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">
        {t(found.foundFailed ? 'project:boardList.search.noneRows' : 'project:boardList.search.none', { query: q })}
      </p>
    </div>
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
          names={names}
          lists={{ needs: 'work', others: 'others', progress: 'busy', done: 'done' }}
          opened={opened}
          onToggle={(key, next) => setCardOpen(key, next)}
          narrowed={filtering}
          none={(key) => t(noneId(NONE_IDS[key]))}
          since={newSince}
          extra={{ progress: progressExtra, others: othersNote }}
          more={{ others: othersMore }}
          // RULE 13: the tab's lists could not be read: the tab's card, with Try again.
          failed={desk.settled ? desk.failed : null}
          onRetry={desk.retry}
          plane="rounded-[20px] bg-[color:var(--dc-sheet-solid)] shadow-[inset_0_0_0_1px_var(--app-sheet-line)]"
          noMatches={noMatches}
          found={<FoundCards lines={found} flush project onFoundRetry={found.retry} />}
          done={{
            count: loading || doneCol?.pending ? null : doneCount,
            line: loading || doneCol?.pending ? reading(names.done) : doneLine,
            days: loading || doneCol?.pending ? null : doneWeek,
            badge: !loading && !doneCol?.pending && !narrowed && liveToday ? { text: t('project:boardList.card.today', { count: liveToday }), state: 'plain' } : null,
            peeks: narrowed ? doneLines : doneShown.lines,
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
