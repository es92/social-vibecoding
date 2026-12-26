/**
 * `#workshop-screen` — Needs you: every decision owed by you, across all of
 * your projects, as one page (`#needs`).
 *
 * ── What is left of the Communities screen (One Home, #6361) ───────────
 *
 * This root was the Communities screen: the list of every community you
 * are in, under a search and audience chips, with a Needs you row at its
 * top that opened the cross-project feed as a page of its own. One Home
 * (#6361) took the list to Home, and it is the Communities tab's page now
 * (../communities/, `#communities`, 18 Nov 2026). The feed stays here, as
 * its own page: the vote digest's notification opens it, and so do the
 * Needs you tile on the Communities page and Home's Needs you card, each
 * with the number of votes waiting. `#communities`, the old screen's
 * address, opens the Communities page; with `?ws=needs` it lands here
 * (public/js/app.js restoreFromHash). `#workshop`, its other old address, is
 * All workshop threads since 11 Dec 2026.
 *
 * The header names the page and holds the way back, an arrow up to Home
 * (App._BACK_SLOT): the page is a level under Home, as Challenges is under
 * Me. The root keeps its id, so the router, App.REACT_SCREEN_IDS and the
 * declared checks address it as they did.
 *
 * ── The feed ────────────────────────────────────────────────────────────
 *
 * GET /api/workshop/needs-feed (src/routes/workshop-overview.js): every
 * decision owed by you across your projects, newest first, drawn by the
 * review flow (../review-flow/): a page per change with a before/after
 * picture and a vote bar. GET /api/workshop/counts is read beside it for the
 * one count of votes waiting (`takeCounts`, ./community-scope.ts), which
 * Home's tile and the tab badge read: a vote cast here lowers both.
 *
 * ── The island rules it keeps ──────────────────────────────────────────
 *
 * Nothing in `public/js/**` writes inside this root, so the region may hold
 * state. Its FIRST render is the shipped document — `hidden`, and nothing in
 * it — and both reads run from `open()`, never during render. Screen
 * visibility is the shell's store (`#workshop-screen` is in
 * App.REACT_SCREEN_IDS) and the root's `className` is a constant, so the
 * class has exactly one owner.
 */

import { useDeferredValue, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

import { useStoreState } from '../../lib/use-store-state';
import { sharedJson } from '../../lib/shared-read';
import { useVisibilityHiddenClass } from '../../lib/visibility-store';
import { voteMoved, withoutClosedVote } from '../../lib/work-state';
import { WORK_CHANGED_EVENT } from '../messages/bot-shared';
import {
  newlySavedVotes,
  publishVoteSaved,
  voteSavedStore,
} from '../dev-board/card/cards-store';
import { communityScopeStore, takeCounts } from './community-scope';
import type { NeedsFeedItem } from './needs-reel';
import { ReviewFlow, type Placeholder } from '../review-flow/review-flow';
import { NeedsActList, NeedsActLoading } from './needs-act';
import { keepNeedsShape, keptNeedsShape, type NeedsShape } from './needs-shape';
import { needsBand } from '../ai/tally';
import type { AiThread, AiWork, NeedItem, WorkRow } from '../ai/model';
import { titledWork } from '../ai/desk';
import { useNeedsSeen } from './needs-seen';
import { workshopStore } from './workshop-store.js';
import { withVoteTitles } from '../../lib/vote-title';

// The legacy router reads the DOM on the line after it routes — the ?shot=
// capture fixtures assert the revealed screen inside the same task — so the
// store's notification has to land synchronously. Same install, same reason,
// as features/header/mount.ts.
workshopStore.setFlush(flushSync);

type WorkshopState = {
  open: boolean;
  feed: NeedsFeedItem[] | null;
  work: AiWork | null;
  workError?: boolean;
  reading?: boolean;
  feedError: boolean;
  feedCapped: boolean;
};

/**
 * The reel is done, or there was nothing in it: back to Home, by a step Back
 * when Home is the entry below (the way the header's arrow goes), else to it.
 */
function leaveNeeds(): void {
  const app = (window as any).App;
  try {
    if (app?._stepBackTo?.('/')) return;
  } catch { /* fall through to Home */ }
  if (app?.navigateHome) app.navigateHome();
  else window.location.hash = '';
}

/**
 * A list this long fills a phone's screen and most of a computer's, so
 * nothing under it is drawn while it loads.
 */
const LIST_FILLS = 8;

/**
 * Pure: what the page draws while it is read. A list, as long as it was last
 * time or a screenful when this device does not know (`rows`), and under a
 * short one, or in its place, what the review flow stands in with.
 * `waiting` is the votes counted so far in this visit, which are newer than
 * what was kept; null before they are.
 */
export function needsPlaceholder(kept: NeedsShape, waiting: number | null): { list: boolean; rows: number | null; flow: Placeholder } {
  const list = kept.acts !== 0;
  if (list && (kept.acts === null || kept.acts >= LIST_FILLS)) return { list, rows: kept.acts, flow: 'none' };
  const votes = waiting === null ? kept.votes !== false : waiting > 0;
  return { list, rows: kept.acts, flow: votes ? 'card' : list ? 'none' : 'empty' };
}

export function WorkshopScreen() {
  const screenRef = useRef<HTMLElement | null>(null);
  const state = useStoreState(workshopStore) as WorkshopState;
  useVisibilityHiddenClass(screenRef, 'workshop-screen', false);
  useNeedsSeen();
  const band = needsBand(state.feed as unknown as NeedItem[] | null, state.work);
  const actRows: WorkRow[] = band.rows.filter((row) => !row.key.startsWith('need:'));
  const actThreads: AiThread[] = band.threads;
  const hasActs = actRows.length > 0 || actThreads.length > 0;
  // LOADING UNTIL A READ HAS ANSWERED, and only with nothing to draw: what the
  // last visit left stays up while it is read again. A visit that left the
  // page empty says nothing until this one's read has said the same.
  const loading = state.open && (state.feed === null || (!!state.reading && state.feed.length === 0 && !hasActs));
  // Under a list the votes come a moment after it: the list is what is in
  // view, and drawing the vote's card with it held the list back.
  const feed = loading ? null : state.feed;
  const feedNext = useDeferredValue(feed);
  const votesFeed = hasActs ? feedNext : feed;
  const standIn = useRef<ReturnType<typeof needsPlaceholder> | null>(null);
  if (!state.open || votesFeed) standIn.current = null;
  else if (!standIn.current) standIn.current = needsPlaceholder(keptNeedsShape(), communityScopeStore.get().totalNeeds);
  const feedEmpty = !loading && Array.isArray(state.feed) && state.feed.length === 0 && !state.feedError;
  // Nothing to vote on, and what else waits could not be read: not "caught up".
  const failed = state.feedError || (feedEmpty && !!state.workError);
  const acts = actRows.length + actThreads.length;
  const votes = !!state.feed?.length;
  const read = state.open && !loading && !state.reading && !state.feedError && !state.workError;
  useEffect(() => { if (read) keepNeedsShape(acts, votes); }, [read, acts, votes]);

  return (
    <main
      ref={screenRef}
      id="workshop-screen"
      className="hidden flex-1 overflow-y-auto platform-safe-scroll"
      data-page-bounce=""
      style={{ position: 'relative' }}
    >
      <div className="max-w-2xl mx-auto pb-8">
        {/* `pt-5` CLEARS THE HEADER'S NOTCH (#2718 review): the bar is
            `rounded-b-2xl -mb-2`, so a screen starts 8px under its bottom
            edge, and what leads it steps down the 8 plus 12 of air. No title
            here: the bar says "Needs you". */}
        <div className="pt-5" aria-hidden="true" />
        {/* ONE FEED, EVERYTHING MIXED (#3270): every decision owed by you
            across your projects, one per screen, newest first. All client
            data, so it renders only while the page is open, which keeps the
            cold document as small as it was. */}
        {state.open ? (
          <div data-workshop-pane="needs">
            {hasActs ? <NeedsActList rows={actRows} threads={actThreads} />
              : loading && standIn.current?.list ? <NeedsActLoading rows={standIn.current.rows} /> : null}
            {!(feedEmpty && hasActs) ? (
              <ReviewFlow
                items={votesFeed}
                error={!loading && failed}
                placeholder={standIn.current?.flow}
                underList={hasActs || !!standIn.current?.list}
                capped={state.feedCapped}
                onDone={leaveNeeds}
                onAnswered={({ on, id, epoch }) => (on === 'decision' ? workshopController.answeredGov(id) : workshopController.answered(id, epoch))}
                onRetracted={({ on, id }) => workshopController.retracted(id, on)}
                onSettled={({ on, id }) => (on === 'decision' ? workshopController.answeredGov(id) : workshopController.settled(id))}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </main>
  );
}

/**
 * The votes cast in a Needs you feed this visit, by `proposal:<id>@<epoch>`
 * (`proposal:<id>` when the row carried no epoch). The store's feed is a copy
 * read BEFORE the vote: once the reel unmounts its "Voted yes" state goes
 * with it, and a remount would redraw the answered card as still owed — the
 * report this answers. The set takes the voted items out of every read that
 * hands the feed its rows, so a read issued before the vote and landing after
 * it cannot bring one back. A NEWER epoch passes: the card changed under the
 * vote and asks again. `close()` clears the set — a fresh visit starts from
 * what the server says.
 */
const answeredVotes = new Set<string>();

function answeredVoteKey(id: number, epoch: number | null): string {
  return `proposal:${id}@${epoch == null ? '' : epoch}`;
}

/** #6990: the key a group decision is answered by (no epoch to match). */
function answeredGovKey(id: number): string {
  return `governance:${id}`;
}

/** Whether this feed item is a vote answered here, at its own epoch. */
function voteAnswered(item: NeedsFeedItem): boolean {
  // #6990: a group decision is answered by its own key, the one a saved
  // governance vote writes; it has no epoch to compare.
  if (item.kind === 'governance') return answeredVotes.has(answeredGovKey(item.id));
  if (item.kind !== 'proposal') return false;
  for (const key of answeredVotes) {
    const at = key.indexOf('@');
    if (Number(key.slice('proposal:'.length, at)) !== item.id) continue;
    const raw = key.slice(at + 1);
    const epoch = raw === '' ? null : Number(raw);
    if (item.epoch == null || epoch == null || item.epoch === epoch) return true;
  }
  return false;
}

/** The feed's rows, less the votes answered here. */
function stripAnswered(items: NeedsFeedItem[]): NeedsFeedItem[] {
  return answeredVotes.size ? items.filter((item) => !voteAnswered(item)) : items;
}

/** How often the open page quietly re-reads what waits on you (#5164). */
export const WORKSHOP_REFRESH_MS = 30_000;

/**
 * The quiet refresh behind #5164: while the page is showing, the counts and
 * the feed are read again every WORKSHOP_REFRESH_MS, and once more the
 * moment the browser tab comes back to the front — the moment people most
 * often notice the lag and reach for a page reload.
 *
 * A module-level watch rather than an effect, because the page's root
 * outlives React's mounts the way the controller does: `open()` starts it and
 * `close()` stops it, so nothing runs while the page is hidden and
 * re-entering never stacks a second timer. The interval skips its tick while
 * the tab is hidden; the listener answers the return instead. Guarded on
 * `document` because the tests run in node with only `window` faked.
 */
let watchTimer: number | null = null;
let watchVisibility: (() => void) | null = null;

function startWatch() {
  if (typeof document === 'undefined') return;
  stopWatch();
  watchTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void workshopController.refreshNeeds();
  }, WORKSHOP_REFRESH_MS);
  watchVisibility = () => {
    if (document.visibilityState === 'visible') void workshopController.refreshNeeds();
  };
  document.addEventListener('visibilitychange', watchVisibility);
}

function stopWatch() {
  if (watchTimer !== null) {
    window.clearInterval(watchTimer);
    watchTimer = null;
  }
  if (watchVisibility) {
    document.removeEventListener('visibilitychange', watchVisibility);
    watchVisibility = null;
  }
}

/** `?demo=1` on the page's own address reads the demo's answers. */
function demoQuery(): string {
  try {
    return new URLSearchParams(location.search).get('demo') === '1' ? '?demo=1' : '';
  } catch {
    return '';
  }
}

/** The counts read: handed to the one count of votes waiting (#5296). */
async function takeCountsFrom(res: Response | null): Promise<void> {
  if (!res || !res.ok) return;
  takeCountsBody(await res.json().catch(() => null));
}

/** The same, from an answer already parsed. Read only: it may be shared. */
function takeCountsBody(data: any): void {
  if (data && data.counts && typeof data.counts === 'object') takeCounts(data.counts);
}

/** The feed read, or null when it failed. */
async function feedFrom(res: Response | null): Promise<{ feed: NeedsFeedItem[]; capped: boolean } | null> {
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data || !Array.isArray(data.items)) return null;
  // A vote to close or reopen a request is titled from its data (lib/vote-title.ts).
  const feed = stripAnswered(withVoteTitles(data.items as NeedsFeedItem[]));
  return { feed, capped: Number(data.max) > 0 && feed.length >= Number(data.max) };
}

/**
 * The feed as this page lists it, read for somewhere else (1 Dec 2026): the
 * Communities page's Needs you card (../communities/all-cards.tsx) says how
 * many things this page will show, so it reads the same address and leaves
 * out the same answered votes. The current answer, past the worker's saved
 * copy, as refreshNeeds() asks; null when it could not be read. The page's
 * own store is untouched.
 */
export async function readNeedsFeed(): Promise<{ feed: NeedsFeedItem[]; capped: boolean } | null> {
  try {
    return await feedFrom(await fetch(`/api/workshop/needs-feed${demoQuery()}`, { cache: 'no-cache' }).catch(() => null));
  } catch {
    return null;
  }
}

/** The viewer's workshop lists from GET /api/ai/work, or null when it failed. */
async function workFrom(res: Response | null): Promise<AiWork | null> {
  if (!res || !res.ok) return null;
  try {
    return titledWork((await res.json()) as AiWork);
  } catch {
    return null;
  }
}

/**
 * The legacy seam, the same shape as `window.UsernodeReact.messages`.
 *
 * `App.navigateToWorkshop()` calls `open()` on the still-hidden root and
 * `_exitWorkshop` calls `close()` on the way out. `open` is not decoration:
 * it is the LIVENESS flag a load checks before it publishes, so a fetch that
 * lands after the viewer has left cannot paint into a page they are no
 * longer on — and cannot race the next entry's own load. The re-entry guard
 * is the router's (see App.navigateToWorkshop), not this flag's.
 */
export const workshopController = {
  open() {
    workshopStore.set({ open: true, reading: true });
    // #5164: the quiet refresh runs for as long as the page is showing.
    startWatch();
    return workshopController.reload();
  },
  close() {
    workshopStore.set({ open: false });
    answeredVotes.clear();
    stopWatch();
  },
  isOpen() {
    return workshopStore.get().open;
  },
  /**
   * A vote taken back (the review flow's Undo, DELETE /api/sessions/:id/vote):
   * the change is owed again, so it may come back into every read, and the
   * counts and the feed are read again quietly. So is a vote to close.
   */
  retracted(id: number, on: 'change' | 'decision' = 'change') {
    if (on === 'decision') answeredVotes.delete(answeredGovKey(id));
    else for (const key of [...answeredVotes]) {
      if (Number(key.slice('proposal:'.length, key.indexOf('@'))) === id) answeredVotes.delete(key);
    }
    void this.refreshNeeds();
  },
  /**
   * A vote cast in the feed, taken down at once (#4794): the item leaves the
   * store's feed, so leaving and coming back cannot draw it as still owed,
   * and every read until the page closes skips it too.
   */
  answered(id: number, epoch: number | null) {
    answeredVotes.add(answeredVoteKey(id, epoch));
    const state = workshopStore.get();
    if (state.feed) workshopStore.set({ feed: stripAnswered(state.feed) });
  },
  /**
   * #6101: a vote refused because the change had already merged (or left the
   * vote) while this feed was on screen. No epoch is recorded — the id alone
   * matches, so no read at any epoch can draw the card as still owed — and
   * the store's copy loses it at once, then is read again.
   */
  settled(id: number) {
    answeredVotes.add(answeredVoteKey(id, null));
    const state = workshopStore.get();
    if (state.feed) workshopStore.set({ feed: stripAnswered(state.feed) });
    void this.refreshNeeds();
  },
  /**
   * #6990: a group decision's vote the server SAVED (a vote to close, in the
   * feed or on its page, or any other decision's). Its row leaves the feed at once, as a change
   * vote does through `answered`, and the counts are read again — so the
   * list and the sidebar badge stop asking together, instead of the badge
   * leaving while the list still shows the item.
   */
  answeredGov(id: number) {
    answeredVotes.add(answeredGovKey(id));
    const state = workshopStore.get();
    if (state.feed) workshopStore.set({ feed: stripAnswered(state.feed) });
    void this.refreshNeeds();
  },
  /**
   * The quiet reload: the counts and the feed again. What is on screen stays
   * until the answers land, and a failed read leaves its half untouched. A
   * read that lands after the viewer left the page publishes nothing.
   */
  async refreshNeeds() {
    if (!workshopStore.get().open) return;
    const demo = demoQuery();
    try {
      // `no-cache` (the #4177 spelling): a quiet read asks for the CURRENT
      // answer, not the worker's saved copy.
      const [countsRes, feedRes, workRes] = await Promise.all([
        fetch(`/api/workshop/counts${demo}`, { cache: 'no-cache' }).catch(() => null),
        fetch(`/api/workshop/needs-feed${demo}`, { cache: 'no-cache' }).catch(() => null),
        fetch(`/api/ai/work${demo}`, { cache: 'no-cache' }).catch(() => null),
      ]);
      if (!workshopStore.get().open) return;
      await takeCountsFrom(countsRes);
      const [read, work] = await Promise.all([feedFrom(feedRes), workFrom(workRes)]);
      if (!workshopStore.get().open || !read) return;
      workshopStore.set({ feed: read.feed, reading: false, feedError: false, feedCapped: read.capped, ...(work ? { work, workError: false } : {}) });
    } catch {
      // Offline is a state, not a crash: the page keeps what it had.
    }
  },
  async reload() {
    const demo = demoQuery();
    // #5462: RE-ENTRY asks for the current answer, the same spelling
    // refreshNeeds() sends — the store already holding a feed is what says
    // this is not the first read. Without it the worker's boot lane answers
    // a read whose network leg misses its deadline with the saved copy from
    // BEFORE a vote, and the proposal just voted on is drawn as still owed.
    // The FIRST entry keeps the boot lane (#5164): the cold start's fast
    // paint.
    const fresh = workshopStore.get().feed != null;
    const opts = fresh ? { cache: 'no-cache' as const } : undefined;
    let read: { feed: NeedsFeedItem[]; capped: boolean } | null = null;
    try {
      // THE FIRST ENTRY'S COUNTS ARE THE COMMUNITY LIST'S READ TOO (#6591).
      // On a page load that lands here the scope asks the same address in
      // the same moment (./community-scope.ts loadCommunities, from the
      // sidebar and the tab bar), and each sent its own. This read says
      // nothing new happened, so it takes a request already on its way, or
      // lends its own (lib/shared-read.ts: in flight only, nothing kept).
      // A re-entry may follow a vote, so it asks the server itself, as
      // refreshNeeds() does, and so does the feed either way.
      const countsRead: Promise<unknown> = fresh
        ? fetch(`/api/workshop/counts${demo}`, opts)
          .then((res) => (res.ok ? res.json() : null))
        : sharedJson(`/api/workshop/counts${demo}`);
      const [countsBody, feedRes, workRes] = await Promise.all([
        countsRead.catch(() => null),
        fetch(`/api/workshop/needs-feed${demo}`, opts).catch(() => null),
        fetch(`/api/ai/work${demo}`, opts).catch(() => null),
      ]);
      takeCountsBody(countsBody);
      const [readFeed, work] = await Promise.all([feedFrom(feedRes), workFrom(workRes)]);
      read = readFeed;
      if (!workshopStore.get().open) return;
      workshopStore.set({
        feed: read ? read.feed : [],
        // A read that failed leaves the list as the last one left it.
        work: work || workshopStore.get().work,
        workError: !work,
        reading: false,
        feedError: !read,
        feedCapped: read ? read.capped : false,
      });
      return;
    } catch {
      // The feed says it could not load, and offers the read again.
    }
    if (!workshopStore.get().open) return;
    workshopStore.set({ feed: read ? read.feed : [], workError: true, reading: false, feedError: !read, feedCapped: read ? read.capped : false });
  },
};

if (typeof window !== 'undefined') {
  const host = (window as unknown as { UsernodeReact?: Record<string, unknown> });
  const bridge = (host.UsernodeReact ||= {});
  bridge.workshop = workshopController;
}

/**
 * #5463: a vote the server saved ANYWHERE — in the feed, on the change's own
 * page, from a notification's "Still yes" — reaches the page through the dev
 * board's voteSavedStore, shown or not: `open()` paints the kept store copy,
 * so it has to be right before that paint, not corrected by the read that
 * lands after it. Each new entry takes the card out of the feed, exactly as
 * `answered()` does for a vote cast in the feed. The seq (cards-store.ts)
 * marks what is new, so a re-vote of the same side is seen too.
 */
let savedVoteSeqSeen = 0;
voteSavedStore.subscribe(() => {
  const now = newlySavedVotes(voteSavedStore.get(), savedVoteSeqSeen);
  savedVoteSeqSeen = now.seq;
  for (const { on, id, epoch } of now.votes) {
    // #6990: a group decision's row leaves the feed the same way, and its
    // counts are read again, so the list and the sidebar badge drop it
    // together.
    if (on === 'decision') workshopController.answeredGov(id);
    else workshopController.answered(id, epoch);
  }
});

// 11 Nov 2026 (one model): a change whose vote a `work_state` push says
// closed leaves the feed at once (lib/work-state.ts withoutClosedVote), and
// the feed is read again. T2.12 (19 Nov 2026): so is any other vote news, a
// change that just OPENED for votes among it: the feed lists it without the
// page being left and opened again. A burst of pushes reads it once.
let voteNewsTimer: ReturnType<typeof setTimeout> | null = null;
export const VOTE_NEWS_READ_MS = 400;
// Whether each change's vote was open, as the pushes this page heard said.
const votesHeard = new Map<number, boolean>();
/** Whether a work_state push moved a change's vote, opened or closed (lib/work-state.ts voteMoved). */
export function isVoteNews(detail: unknown): boolean {
  return voteMoved(detail, votesHeard);
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener(WORK_CHANGED_EVENT, (event) => {
    const state = workshopStore.get();
    const feed = withoutClosedVote(state.feed, (event as CustomEvent).detail);
    if (feed !== state.feed) workshopStore.set({ feed });
    // Heard every time, so what each change's vote was stays current.
    const news = isVoteNews((event as CustomEvent).detail);
    if (feed === state.feed && !news) return;
    if (!workshopStore.get().open || voteNewsTimer !== null) return;
    voteNewsTimer = setTimeout(() => {
      voteNewsTimer = null;
      void workshopController.refreshNeeds();
    }, VOTE_NEWS_READ_MS);
  });
}

// `publishVoteSaved` and `voteSavedStore` are re-exported so the saved-vote
// tests can drive the real publish path against this page's own store.
export { workshopStore, publishVoteSaved, voteSavedStore };
