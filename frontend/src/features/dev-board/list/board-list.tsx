/**
 * ALL ITEMS AS ONE LIST (28 Nov 2026): the board's second view, beside its
 * four columns (../card/dev-kanban.tsx). The same items, read as Needs
 * you, Waiting on someone, In progress, Not started and Done.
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
 * pages cannot disagree. Only the marks for what is new since a visit stay
 * the tab's: they measure a visit to the tab, which this page is not.
 * Unticked, the same Needs you leads, each thread drawn as its board row
 * where it has one, and every other open row of the project follows.
 *
 * THE HEAD AND THE CHAT (30 Nov 2026), as on the tab: over the bands, the
 * tab's head line (BotHero: the Homeroom mark, the counts the bands carry,
 * New chat), and beside the list on a wide window, the tab's own chat
 * (./beside-chat.tsx), whose resting state is a new chat set to this project.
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

import { CheckIcon, ClockIcon, LightBulbIcon, UserGroupIcon, UserIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { useStoreState } from '../../../lib/use-store-state';
import { forgetDesk, readDesk, type DeskFailure } from '../../ai/desk';
import { botNewAddress, botTabAddress } from '../../ai/door';
import type { HistoryKind } from '../../ai/filter-address';
import { useHistory, type HistoryRow } from '../../ai/history';
import { BAND_FIRST, useAiLines, verbOf, type Line, type LineEnd } from '../../ai/lines';
import { AiBands, Band, BandHead, BandNote, BandRows, BotHero, HeadCard, LoadingLines, NothingNeedsYou } from '../../ai/lists';
import { NewChatButton } from '../../ai/new-chat-button';
import { useMessagesSnapshot } from '../../messages/store';
import { postMentionDismiss } from '../../ai/mention-dismiss';
import {
  NEED_PILLS, inProgress, liveThisWeek, needsYou, owedCount, upNext, withoutDismissed,
  type AiApp, type AiThread, type AiWork, type NeedItem, type WorkRow,
} from '../../ai/model';
import { devKanbanStore } from '../card/cards-store';
import { openHref, voteSpecs } from '../card/fold';
import { FooterView } from '../card/footer';
import { ListRowView } from '../card/list-rows';
import { votedSide } from '../card/model';
import { kanbanFiltersStore } from '../kanban-filters-store';
import { codeWords, rowWords, type TopicRef } from '../workshop/work-row';
import {
  entriesOf, groupAll, restOf, threadOfHref,
  type Entry, type Item, type YourNeed,
} from './model';
import { WORKSHOP_CHAT_HOST } from './beside-chat';
import { usePrefs } from './prefs';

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
}

export function BoardList({ slug, openKey = null, openRef, openThread, onNewChat }: BoardListProps): ReactNode {
  const t = useMessages('project');
  const tm = useMessages('messages');
  const v = useStoreState(devKanbanStore);
  const filters = useStoreState(kanbanFiltersStore);
  const stored = usePrefs();
  const desk = useDeskLists(slug, v);
  // Your work is somebody's: signed out, the list is everyone's whatever was stored.
  const signedIn = typeof window !== 'undefined' && !!(window as unknown as { App?: { user?: unknown } }).App?.user;
  const prefs = signedIn ? stored : { ...stored, yours: false };
  // Done's kind chips (History's), this page's own pick; a project starts on All.
  const [historyKind, setHistoryKind] = useState<HistoryKind | null>(null);
  useEffect(() => { setHistoryKind(null); }, [slug]);
  // As the tab does it: a private thread marked done from its row's ⋯ leaves
  // at once, and an @ row's Dismiss takes it out of Needs you at once, its
  // thread back where it would be; the next read of the lists confirms both.
  const [doneRoots, setDoneRoots] = useState<ReadonlySet<number>>(() => new Set());
  const [dismissed, setDismissed] = useState<ReadonlyMap<number, string | null>>(() => new Map());
  useEffect(() => { setDoneRoots(new Set()); setDismissed(new Map()); }, [slug]);

  const app = useMemo(() => appOf(slug), [slug]);
  const entries = useMemo(() => entriesOf(v.cols), [v.cols]);
  const filtering = !!filters.q || filters.count > 0 || !!(filters.quick && (filters.quick.assignedToMe || filters.quick.yours));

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
    openRow: (row: WorkRow) => follow(row.href, row.rootId),
    openThread: (th: AiThread) => follow(th.href, th.rootId ?? null),
    onDone: markedDone,
    onDismiss: dismissNamed,
    picked: [slug],
    appFor: (s: string) => (s === slug ? app : null),
    history,
    openHistory: (row: HistoryRow) => follow(row.href, row.rootId ?? null),
    historyKind,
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
  const entryLine = (item: Item<Line>): Line => {
    const e = item.entry!;
    const b = e.row.brief!;
    const title = e.row.card.title.text;
    const href = openHref(slug, e.row.card);
    const end = entryEnd(item);
    return {
      key: item.key,
      kind: b.kind,
      app,
      glyph: 'code',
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
      project: app.name || app.slug,
      ref: b.n ? codeWords(b) : '',
      sub: rowWords(b, { whoFirst: true, code: false }),
      end: end || undefined,
    };
  };
  // A row the tab lists that the board has no row for (a private thread, a
  // thread only the tab's lists reach) is the tab's own line already.
  const itemLines = (items: readonly Item<Line>[]): Line[] => items.flatMap((item) => (
    item.entry ? [entryLine(item)] : item.line ? [item.line] : []
  ));

  // ── The bands ──────────────────────────────────────────────────────────
  // The tab's own (../../ai/lists.tsx Band): its card, its strip, its rows
  // and its Show more under a long band. Nothing folds. A band keeps the
  // group's key the page's checks find it by (`data-board-list-group`).
  const names = {
    needs: t('project:boardList.group.needs'),
    others: t('project:boardList.group.others'),
    progress: t('project:boardList.group.progress'),
    backlog: t('project:boardList.group.backlog'),
    done: t('project:boardList.group.done'),
  };
  // While the filter bar narrows the board, every match is in sight.
  const first = (n: number) => (filtering ? Infinity : n);
  const band = (key: string, list: string, head: ReactNode, body: ReactNode) => (
    <Band flush sheet={key} list={list} sectionProps={{ 'data-board-list-group': key }} head={head}>{body}</Band>
  );
  // `empty`: the words beside the name, and its whole spoken name, when a band says it is done (Needs you's "all done").
  const strip = (name: string, icon: ReactNode, count: number, owe = false, empty: { aside: string; spoken: string } | null = null) => (
    <BandHead
      owe={owe}
      icon={icon}
      name={name}
      count={count || null}
      aside={empty ? empty.aside : null}
      spoken={count ? t('project:boardList.heading.count', { count, group: name }) : empty ? empty.spoken : name}
    />
  );
  const loadingRows = (name: string) => <LoadingLines label={t('project:kanban.column.loading', { column: name })} />;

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

  // ── Everyone's: the board's rows in the tab's bands, what needs you first
  const waitingNeeds = loading || !desk.settled;
  const doneCol = v.cols.find((c) => c.key === 'done') || null;
  const issuesCol = v.cols.find((c) => c.key === 'issues') || null;
  const extras = restOf(v.cols, 'inprogress');
  const needLines = itemLines(groups.needs);
  const othersLines = itemLines(groups.others);
  // In progress: what is being made, then what waits for approval, each row's
  // tag saying which. What has not started is a band of its own below it.
  const progressLines = itemLines([...groups.making, ...groups.review]);
  const backlogLines = itemLines(groups.backlog);
  const doneLines = itemLines(groups.done);
  const issuesFoot = issuesCol && issuesCol.footer ? <div className="board-list-foot"><FooterView f={issuesCol.footer} /></div> : null;
  return (
    <div id="dev-board-list" className="board-list" data-board-list="all">
      <div className="ai-lists flex min-w-0 flex-col gap-3">
        {headCard(!loading && desk.settled, needLines.length, progressLines.length)}
        {/* Empty, each band says so in the tab's own words (../../ai/lists.tsx). */}
        {band('needs', 'work', strip(names.needs, <UserIcon />, waitingNeeds ? 0 : needLines.length, true,
          !waitingNeeds && !needLines.length ? { aside: tm('messages:ai.band.allDone'), spoken: tm('messages:ai.band.allDoneSpoken') } : null),
          waitingNeeds ? loadingRows(names.needs)
            : needLines.length ? <BandRows lines={needLines} first={first(BAND_FIRST.needs)} />
              : <NothingNeedsYou progressCount={progressLines.length} />)}

        {!loading && othersLines.length ? band('others', 'others', strip(names.others, <UserGroupIcon />, othersLines.length),
          <BandRows lines={othersLines} first={first(BAND_FIRST.busy)} />) : null}

        {band('progress', 'busy', strip(names.progress, <ClockIcon />, loading ? 0 : progressLines.length),
          loading ? loadingRows(names.progress) : (
            <>
              {progressLines.length ? <BandRows lines={progressLines} first={first(BAND_FIRST.busy)} />
                : <BandNote>{filtering ? t('project:boardList.empty.filtered') : tm('messages:ai.band.progressEmpty')}</BandNote>}
              {extras.map((row) => <div key={row.key} className="board-list-extra"><ListRowView row={row} /></div>)}
            </>
          ))}

        {!loading && (backlogLines.length || issuesFoot) ? band('backlog', 'backlog', strip(names.backlog, <LightBulbIcon />, backlogLines.length),
          <>
            {backlogLines.length ? <BandRows lines={backlogLines} first={first(BAND_FIRST.busy)} /> : null}
            {issuesFoot}
          </>) : null}

        {band('done', 'done', strip(names.done, <CheckIcon strokeWidth="2.25" />, loading || doneCol?.pending ? 0 : (doneCol ? doneCol.count : doneLines.length)),
          loading || doneCol?.pending ? loadingRows(names.done) : (
            <>
              {doneCol && doneCol.status ? <p className="board-list-status" title={doneCol.status.title}>{doneCol.status.text}</p> : null}
              {doneLines.length ? <BandRows lines={doneLines} first={first(BAND_FIRST.done)} />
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
