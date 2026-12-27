/**
 * `#dev-workshop` — the Dev screen's lander, as the only React writer below
 * that host. The host ELEMENT stays app-view.js's (`_repaintDevBody`
 * creates it inside #dev-body); everything under it renders from
 * `devWorkshopStore`, which `AppView._workshopView()` publishes on every
 * board repaint.
 *
 * ── What it replaced ─────────────────────────────────────────────────
 *
 * The Activity feed: the board's cards newest-first, each with a comment
 * preview and a reply box. A stream is the right shape for "what just
 * happened" and the wrong one for "what is this project about", and the
 * second question is the one a newcomer and a returning member both ask
 * first. So the lander groups the SAME cards by theme — what the work is
 * about, drafted by a model and corrected by the group — and keeps the
 * feed's two answers as strips above the themes: proposals waiting on this
 * viewer's vote, and what changed since they were last here.
 *
 * ── The row is the card, folded ──────────────────────────────────────
 *
 * A theme lists its items as one-line rows. Tapping a row unfolds it into
 * the Activity entry it always was — the dense card, the GitHub comment
 * preview and the app's own thread with its reply box (./card/feed-thread.tsx)
 * — so a reply from here lands in the same thread the Board and the topic
 * page show. One row per theme is open at a time, because a theme with
 * every row unfolded is the stream this replaced. The row, the open sheet
 * and the fold between them are ../card/fold.tsx's, shared with the Board's
 * columns, which fold their cards the same way now.
 *
 * One slot stays legacy-FILLED, rendered once, empty, with a constant
 * className: `[data-kudos-host]` inside merged cards — `_fillKudosHosts` +
 * Kudos, re-run from an effect (a call by name, like the footer buttons make).
 *
 * Both sizes carry the item's `data-issue-row` / `data-proposal-row` hooks,
 * and the delegated `#dev-body` handler stands aside for clicks inside a
 * fold wrapper (see fold.tsx's header); the item's full-screen route is the
 * link on the open card.
 */

import { Fragment, useCallback, useEffect, useId, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { CreatorDraftCard } from './creator-draft';
import { reducedMotion } from '../../../lib/reduced-motion';

import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/feed';
import { SectionHeader } from '@/components/ui/grouped-list';
import {
  ArrowRightIcon,
  ChatBubbleTailIcon,
  ChevronRightIcon,
  EllipsisHorizontalIcon,
  PlayIcon,
  SparklesIcon,
  SpeechCheckIcon,
  XIcon,
} from '@/components/ui/icons';

import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { listText, t as translate } from '../../../lib/i18n/runtime';
import { agoStamp } from '../../../lib/timestamp';
import { useStoreState } from '../../../lib/use-store-state';
import { navStore } from '../../nav/nav-store.js';
import { useVisibility } from '../../../lib/visibility-store';
import { Improve } from '../../improve/improve-controller.js';
import { improveStore } from '../../improve/improve-store.js';
import { swatchFor } from '../../../lib/community-color';
import { openBot } from '../../messages/store';
import { closeThread, messagesSnapshot } from '../../messages/store';
import { togglePin } from '../../nav/pin-actions';
import { pinnedAppsStore } from '../../nav/pinned-apps-store.js';
import { gridStore } from '../../home/grid-store';
import { homePinsStore, setHomePin } from '../../home/home-pins-store';
import { useSidebarRows } from '../../nav/sidebar-rows';
import type { StagedObject } from '../../messages/types';
import { devKanbanStore, devWorkshopStore, voteSavedStore } from '../card/cards-store';
import { DevActionsRow, DevPlusMenu } from '../actions-row';
import { useDevActions } from '../actions-store';
import { callAppView } from '../card/fold';
import { savedVoteKey, type DevCardModel, type DevKanbanView, type DevWorkshopView, type ListRow, type WorkshopTheme } from '../card/model';
import { CardSkeleton } from '../card/skeleton';
import { useWorkshopGroup } from './group-mode-store';
import { communityScopeStore, describe as describeCommunity, describeApps, openSwitcher } from '../../workshop/community-scope';
import { registerLevel } from '../../workshop/tab-ladder';
import { firstUnseenIndex, markNeedsSeen, needsRowKey, unseenNeeds, useNeedsSeen } from '../../workshop/needs-seen';
import {
  CommunityCard, HubCardClose, canLeave, communityPending, leaveCommunity, useCommunity,
} from './community-card';
import { HubHomeChip } from './hub-home-chip';
import {
  FirstVersionCard, ForYouCard, FromVersionsCard, HubSkeleton, PopularityCard, RecentlyLive, TopicsCard, UpdateCard, CharterCard, hubAlone, owesVote,
} from './hub-cards';
import { ContributorsCard } from './hub-cards';
import { CommunityAsk } from '../../notify-ask/community-ask';
import { GoesWellCard } from '../../shelf/hub-shelf';
import { GoesWellPick } from '../../shelf/goes-well';
import { canMakeHere } from '../../templates/start';
import { hasShelf, homeOfAdded, readSuggested } from '../../shelf/model';
import { AppChips, useOpenBeside } from '../../shelf/workshop-apps';
import { useHubDismissed } from './hub-dismissed';
import { ProjectDiscussion } from './project-discussion';
import {
  channelPlace, findChannel, isChannelPlace, isPlaceKey, placeHandle, placeHref, unreadTotal, type PlaceKey,
} from './places';
import { PlaceBar } from './place-bar';
import { PlacesTray, useEdgeSwipe } from './places-tray';
import { drawerStore } from '../../nav-drawer/drawer-store';
import { ProjectPlaces } from './project-places';
import { pushDismissible } from '../../../lib/back-stack';
import { watchBoardLinks } from './board-links';
import { ProjectReviewFlow } from '../../review-flow/review-flow';
import { clearPlace, publishPlace, registerPlaceOpener, registerTrayToggle, trayButton } from './place-store';
import { PlanPage } from './plan-page';
import { CharterPage } from './charter-page';
import { HubSettings } from './hub-settings';
import { DiscussionCard } from './hub-discussion';
import { takeWorkshopPanelItem } from './panel-target';
import { useWorkshopSideRoom } from './side-room';
import { BesideEmpty } from '../list/beside';
import { BesideChat, WORKSHOP_CHAT_HOST, useBotChatId, type ChatAt } from '../list/beside-chat';
import { clearWorkshopChatRoots, dropThreadArrival, followThreadAddress, noteWorkshopChatRoot, restoreThreadAddress, restoreThreadAddressSoon, takeThreadArrival, useThreadArrival, useWorkshopChatRoot } from './thread-address';
import { closeNewThread, newThreadIn, newThreadPending, startNewThread } from '../../messages/new-thread';
import { liveStartWaiting } from '../../messages/new-chat-carry';
import { showWsChatOver } from './list-closed';
import { liftThreadScroll } from '../../messages/thread-return';
import { BoardList } from '../list/board-list';
import { ListSwitch } from '../list/list-switch';
import { WorkshopHeadHero } from './workshop-head';
import { ListPane, NewChatLine } from '../list/list-pane';
import { botNewAddress } from '../../ai/door';
import { openCard } from '../list/open-cards';
import { BotSlotsPage, warmBotSlots } from './bot-slots';
import { readAskStream } from './ask-stream';
import {
  WorkList, type CardRow as WorkCardRow, type TopicRef,
} from './work-row';
import { TopicSidePanel } from './side-panel';
import { WeekPage } from './week-pages';
import { PrivateRequestsPage } from './private-requests';
import { EarlierWeeks } from './week-pages';
import { DESKTOP_QUERY, WORKSHOP_WIDE_QUERY } from '../../../lib/layout';

/** ONE HOME (#6361): is this project's app pinned to Home? Home's own rule. */
function homeAppPinned(slug: string): boolean {
  const home = (typeof window !== 'undefined' ? (window as any).Home : null);
  const app = Array.isArray(home?._apps) ? home._apps.find((a: { slug: string }) => a && a.slug === slug) : null;
  return !!(app && home?.isYours?.(app));
}

export type SortKey = 'people' | 'activity' | 'open';
// #4417: the page's places — a channel is `c:<handle>` (./places.ts).
type TabKey = PlaceKey;

/** The since list with nothing in it: a first visit's, which still has weeks. */
const EMPTY_SINCE: NonNullable<DevWorkshopView['since']> = {
  baseline: 0, through: 0, total: 0, shipped: 0, opened: 0, proposed: 0, rows: [], seen: { total: 0, rows: [] },
};

/**
 * THE PAGES OF A PROJECT: four tabs under its coloured header, and one page.
 *
 *   Hub · Discussion · Needs you · Workshop
 *
 * The HUB is the community's page: who is here and who it is for, what you
 * can do (Open app, Invite, the ⋯, Joined), how lively it has been, what
 * landed since you were last here, Needs you, the discussion's last two
 * messages, your work, and Start a new change. DISCUSSION is its channel,
 * whole. NEEDS YOU is one decision per screen. The WORKSHOP is OVERVIEW,
 * All items' numbers (whose See all opens ALL ITEMS, the whole board), where
 * most of the open work is, and the approval rule every change goes
 * through; YOUR WORK, one row that opens the Homeroom bot tab narrowed to
 * this project (5 Nov 2026: it was What's happening, your work in full and
 * what was new for you); WHAT HAPPENED, this week row by row, its new
 * requests ending with Build it, and a row for each week before it. All
 * items is the one page, with its way back
 * to the Workshop, and the Workshop tab stays lit over it.
 *
 * The tabs came back as a BAND in the community's colour, continuing the
 * header, rather than the pill the hub once shared with the Workshop: the
 * hub then read as one of two peers, and a second Workshop. Here the hub is
 * the first of four places in one community, and the colour says which. The
 * keys and the `?ws=` deep links are the ones the tabs and doors had, and
 * `discussion`.
 */

/**
 * The tab the page should open on now (AppView._workshopTab: a `?ws=` link,
 * else the one last chosen), or null where AppView is not there to ask.
 */
export function freshTab(slug?: string | null): TabKey | null {
  // #43: the place THIS project remembers, never another project's.
  const tab = callAppView('_workshopTab', slug || undefined);
  return isPlaceKey(tab) ? tab : null;
}

/**
 * Whether the hub's skeleton draws who is around: when the last read of your
 * communities (../../workshop/community-scope.ts) says other people are in
 * this one, as the hero draws that row only then (hubAlone).
 */
function hubSkeletonOthers(slug: string): boolean {
  const info = communityScopeStore.get().info[slug];
  return !!info && info.audience !== 'solo' && (Number(info.memberCount) || 0) > 1;
}

/**
 * Where a page's back button goes: the bot's slots to the Workshop, the rest
 * (the plan, #4074) to the hub. A channel, Needs you and the Workshop go to
 * the hub too (#4417: the places list's "up a level"). All items IS the
 * Workshop, a place, so it goes up to the hub.
 */
export function pageParent(tab: TabKey): TabKey {
  return tab === 'bot' ? 'workshop' : 'status';
}

/**
 * 30 Nov 2026: the page a place key is drawn as. The Workshop place draws
 * All items (`all`), its list (AppView._canonicalPlace says the same for
 * what it stores and links; the old Workshop's front page went on 9 Dec
 * 2026). 6 Dec 2026: the Discussion has no page of its own, so `discussion`
 * and `posts` are drawn as the Hub, whose Discussion card shows the whole
 * of it.
 */
export function canonicalTab(tab: TabKey): TabKey {
  if (tab === 'discussion' || tab === 'posts') return 'status';
  return tab === 'workshop' ? 'all' : tab;
}

/** Somebody is signed in: only then is there a "your work" to narrow to. */
function signedInViewer(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { App?: { user?: unknown } }).App?.user;
}

/** A page's own title. A channel is its handle (`#general`, `#onboarding`). */
export function pageTitle(tab: TabKey): string {
  if (tab === 'needs') return translate('project:page.title.needsYou');
  if (tab === 'all') return translate('project:page.title.allItems');
  if (tab === 'bot') return translate('project:page.title.bot');
  if (tab === 'plan') return translate('project:page.title.plan');
  if (tab === 'charter') return translate('project:page.title.charter');
  if (tab === 'settings') return translate('project:page.title.settings');
  // The Discussion has no page of its own (6 Dec 2026): its keys are the Hub.
  if (tab === 'discussion' || tab === 'posts') return translate('project:page.title.hub');
  const handle = placeHandle(tab);
  if (handle) return `#${handle}`;
  if (tab === 'status') return translate('project:page.title.hub');
  return translate('project:page.title.workshop');
}

/** Short independent facts on one line ("3 involved · 2 underway"), joined as the language on screen joins them. */
function factsLine(parts: readonly (string | null | undefined | false)[]): string {
  const said = parts.filter((part): part is string => typeof part === 'string' && part !== '');
  if (!said.length) return '';
  return said.reduce((first, second) => translate('project:facts.pair', { first, second }));
}

/** Whole sentences, one after another, as one short paragraph. */
function sentences(parts: readonly string[]): string {
  const said = parts.filter(Boolean);
  if (!said.length) return '';
  return said.reduce((first, second) => translate('project:sentences.pair', { first, second }));
}

/**
 * #3583: BACK TO THE HEAD OF THE PAGE, IN WHICHEVER ELEMENT SCROLLS IT.
 *
 * A tab press and a door both promise that the page they open starts at its
 * own head, and both kept it with `window.scrollTo`. That moves the page only
 * where the DOCUMENT scrolls: a phone or tablet browser, or a window under
 * 768px (../../../lib/browser-scroll.ts). On a computer, and in the installed
 * app and the native WebView, the page scrolls inside #dev-forum-scroll, so
 * the call moved nothing and the new tab opened at the old one's offset.
 * Press Hub from halfway down the Workshop and the hub came up scrolled past
 * its own hero, the tab strip already pinned over it on its band, and nothing
 * on screen to say why: "sometimes the hub looks like this".
 *
 * Both are reset; the one that is not scrolling has nothing to move. The
 * scroller is found from the page itself rather than by id from the
 * document, so a page that is not in one is left alone.
 */
export function scrollToHead(host: HTMLElement | null): void {
  try { window.scrollTo?.({ top: 0 }); } catch { /* no window to scroll */ }
  const feed = host?.closest<HTMLElement>('#dev-forum-scroll');
  if (feed && feed.scrollTop) feed.scrollTop = 0;
}

// The shared ago ladder (#1808) — this file used to carry its own, with a
// 90-second "just now" and a 48-hour bucket that read "36h ago" where every
// other surface said "1d ago". Both call sites drop it into a SENTENCE, so
// the degraded form lands as "drafted Jun 16" rather than "drafted 84d ago",
// which is the point.
//
// The epoch guard stays: these two take a millisecond number that is 0 when
// the thing never happened, and `agoStamp(0)` is a 1970 date, not nothing.
function relTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return agoStamp(ms).text;
}

/**
 * One stage lane of a By category group: the group's items at that stage, as
 * the board's rows (#4486, ./work-row.tsx, variant `board`) under the lane's
 * stage label. No tile, since the label says the stage, and no category chip,
 * since the group is the category. A tap on a row opens its page, beside the
 * list on a wide window; nothing unfolds in place any more.
 */
function Lane({
  lane, slug, openKey, onOpen,
}: {
  lane: WorkshopTheme['lanes'][number];
  slug: string;
  openKey: string | null;
  onOpen: (event: ReactMouseEvent<HTMLAnchorElement>, ref: TopicRef) => void;
}): ReactNode {
  // "Shipped this week" is the one lane that is a RECORD rather than a
  // question — nothing in it needs anybody — so a theme opens on the work
  // that still wants someone and keeps the record one tap away (#1787). The
  // hook runs before the early return below, because a hook may not be
  // conditional; the lane still renders nothing when it holds nothing.
  const collapsible = lane.key === 'shipped';
  const [laneOpen, setLaneOpen] = useState(!collapsible);
  const t = useMessages('project');
  if (!lane.rows.length && !lane.more) return null;
  const total = lane.rows.length + lane.more;
  const rows = lane.rows.filter((row): row is WorkCardRow => row.t === 'card' && !!row.brief);
  return (
    <div className={`dev-ws-lane dev-ws-lane-${lane.key}`} data-ws-lane={lane.key}>
      {collapsible ? (
        <h4
          className="dev-ws-lane-title"
          role="button"
          tabIndex={0}
          aria-expanded={laneOpen}
          onClick={() => setLaneOpen(!laneOpen)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLaneOpen(!laneOpen); } }}
        >
          <span className="dev-ws-dot" aria-hidden="true"></span>{lane.title}
          <span className="dev-ws-lane-n">{total}</span>
          <ChevronRightIcon className="dev-ws-chev" aria-hidden="true" />
        </h4>
      ) : (
        <h4 className="dev-ws-lane-title"><span className="dev-ws-dot" aria-hidden="true"></span>{lane.title}</h4>
      )}
      {laneOpen && rows.length ? (
        <WorkList rows={rows} slug={slug} openKey={openKey} onOpen={onOpen} variant="board" category={false} />
      ) : null}
      {laneOpen && lane.more ? <div className="dev-ws-more">{t('project:allItems.lane.more', { count: lane.more })}</div> : null}
    </div>
  );
}

function Faces({ people }: { people: string[] }): ReactNode {
  const shown = people.slice(0, 4);
  const extra = people.length - shown.length;
  const [open, setOpen] = useState(false);
  const t = useMessages('project');
  if (!people.length) return null;
  return (
    <span className="dev-ws-faces-wrap">
      <button
        type="button"
        className="dev-ws-faces"
        aria-label={t('project:allItems.theme.whoInvolved', { people: listText(people) })}
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
      >
        {shown.map((p) => (
          <PersonAvatar key={p} name={p} size={null} className="dev-ws-face" title={p} />
        ))}
        {extra > 0 ? <span className="dev-ws-face dev-ws-face-more">{`+${extra}`}</span> : null}
      </button>
      {open ? (
        <span className="dev-ws-roster" role="tooltip">
          {people.map((p) => <span key={p} className="dev-ws-roster-row">{p}</span>)}
        </span>
      ) : null}
    </span>
  );
}

function ThemeCard({
  theme, slug, open, onToggle, openKey, onOpen, onChannel,
}: {
  theme: WorkshopTheme;
  slug: string;
  open: boolean;
  onToggle: () => void;
  /** `kind:id` of the item open in the panel beside the list. */
  openKey: string | null;
  onOpen: (event: ReactMouseEvent<HTMLAnchorElement>, ref: TopicRef) => void;
  /** #4417: open a topic's channel on this page. */
  onChannel?: (place: TabKey) => void;
}): ReactNode {
  const t = useMessages('project');
  const c = theme.counts;
  const openItems = c.open + c.underway + c.review;
  const chips: ReactNode[] = [];
  if (c.fresh) chips.push(<span key="fresh" className="dev-ws-cnt dev-ws-cnt-fresh"><RichMessage id="project:allItems.theme.chip.fresh" values={{ count: c.fresh }} components={[<b />]} /></span>);
  if (c.review) chips.push(<span key="review" className="dev-ws-cnt dev-ws-cnt-review"><span className="dev-ws-dot"></span><RichMessage id="project:allItems.theme.chip.review" values={{ count: c.review }} components={[<b />]} /></span>);
  if (c.underway) chips.push(<span key="underway" className="dev-ws-cnt dev-ws-cnt-underway"><span className="dev-ws-dot"></span><RichMessage id="project:allItems.theme.chip.underway" values={{ count: c.underway }} components={[<b />]} /></span>);
  chips.push(<span key="open" className="dev-ws-cnt"><span className="dev-ws-dot"></span><RichMessage id="project:allItems.theme.chip.open" values={{ count: c.open }} components={[<b />]} /></span>);
  if (c.shipped) chips.push(<span key="shipped" className="dev-ws-cnt dev-ws-cnt-shipped"><span className="dev-ws-dot"></span><RichMessage id="project:allItems.theme.chip.shipped" values={{ count: c.shipped }} components={[<b />]} /></span>);

  // `counts` rather than `rows.length`: the lane caps its rows at
  // WORKSHOP_LANE_MAX, so a theme with twelve underway used to report eight.
  const bits: string[] = [];
  if (c.underway) bits.push(t('project:allItems.theme.foot.underway', { count: c.underway }));
  if (c.review) bits.push(t('project:allItems.theme.foot.review', { count: c.review }));
  const quietDays = theme.lastActive ? Math.floor((Date.now() - theme.lastActive) / 86400000) : null;
  const hidden = theme.lanes.reduce((n, l) => n + l.more, 0);
  // "nobody building yet" said something this cannot know. The condition is
  // only that nothing is in flight RIGHT NOW — a theme that shipped a dozen
  // changes and has a quiet week reads identically to one nobody has ever
  // touched, and the "yet" told newcomers the second story about both. What
  // the data actually supports is the present tense, so that is what it says;
  // where the theme shipped something this week it can say that instead, which
  // is the same fact with the history the old line was inventing.
  const idle = c.shipped
    ? t('project:allItems.theme.foot.shippedIdle', { count: c.shipped })
    : (quietDays != null && quietDays > 14
      ? t('project:allItems.theme.foot.quiet', { count: quietDays })
      : t('project:allItems.theme.foot.idle'));
  // Each fact is a whole message; the line joins them.
  const foot = factsLine([
    t('project:allItems.theme.foot.involved', { count: theme.people.length }),
    ...(bits.length ? bits : [idle]),
  ]);

  return (
    <article
      className={open ? 'dev-ws-theme dev-ws-theme-open' : 'dev-ws-theme'}
      data-ws-theme={theme.id}
      data-ws-ungrouped={theme.ungrouped ? '1' : undefined}
    >
      <div
        className="dev-ws-theme-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
      >
        {/* The model picks the glyph, so it means the part of the product
            rather than hashing to a stable-but-arbitrary one. With none —
            an older row, or an answer the sanitiser rejected — the theme's
            initial on its own swatch, which is the treatment `Faces` already
            uses and reads as deliberate where a random emoji would not. */}
        <div className="dev-ws-theme-name">
          {theme.icon
            ? <span className="dev-ws-theme-icon" aria-hidden="true">{theme.icon}</span>
            : (
              <span
                className="dev-ws-theme-icon dev-ws-theme-icon-letter"
                aria-hidden="true"
                style={{ backgroundColor: swatchFor(theme.name) }}
              >{theme.name.slice(0, 1).toUpperCase()}</span>
            )}
          {theme.name}
        </div>
        {/* Two stats, not one: how many people, and how big. `counts` is
            incremented before the lane cap in the publisher, so this is the
            theme's real size and not what happens to be drawn. SHIPPED is
            excluded on purpose — the question the number answers is "how
            much is left in here", and work that landed is not left. */}
        <div className="dev-ws-theme-people">
          <span className="dev-ws-stat"><RichMessage id="project:allItems.theme.stat.people" values={{ count: theme.people.length }} components={[<b />]} /></span>
          <span className="dev-ws-stat"><RichMessage id="project:allItems.theme.stat.items" values={{ count: openItems }} components={[<b />]} /></span>
        </div>
        {theme.saying ? (
          <p className="dev-ws-theme-say">{theme.saying}</p>
        ) : (theme.description ? <p className="dev-ws-theme-say">{theme.description}</p> : null)}
        <div className="dev-ws-theme-counts">{chips}</div>
        <div className="dev-ws-theme-foot">
          <Faces people={theme.people} />
          {/* #4417: A TOPIC'S FOOT IS ITS DOOR. The card is a category, and
              its channel is where the requests in it are talked about, so
              the foot's line gives way to "Discuss in #name". A link of its
              own inside the card's head: a press on it opens the channel
              and leaves the card shut. */}
          {theme.topic ? (
            <>
              <span className="flex-1 min-w-0 truncate"></span>
              <a
                className="dev-ws-link dev-ws-topic-link"
                data-ws-topic-channel={theme.topic.handle}
                href={placeHref(slug, channelPlace(theme.topic.handle))}
                onClick={(e) => {
                  e.stopPropagation();
                  const nav = (window as unknown as { NavLink?: { isNativeClick?: (ev: unknown) => boolean } }).NavLink;
                  if (nav?.isNativeClick?.(e)) return;
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || !onChannel) return;
                  e.preventDefault();
                  onChannel(channelPlace(theme.topic?.handle));
                }}
                onKeyDown={(e) => e.stopPropagation()}
              >
                {t('project:allItems.theme.discuss', { channel: theme.topic.handle })}
              </a>
            </>
          ) : (
            <span className="flex-1 min-w-0 truncate">{foot}</span>
          )}
          <ChevronRightIcon className="dev-ws-chev" aria-hidden="true" />
        </div>
      </div>
      {open ? (
        <div className="dev-ws-theme-body">
          {theme.lanes.map((lane) => (
            <Lane
              key={lane.key}
              lane={lane}
              slug={slug}
              openKey={openKey}
              onOpen={onOpen}
            />
          ))}
          {/* The whole theme on the Board, at the bottom of the theme rather
              than under whichever lane happened to overflow: the filter it
              applies is the theme's, not a lane's. */}
          <div className="dev-ws-theme-more">
            {hidden ? (
              <RichMessage
                id="project:allItems.theme.hiddenThenOpen"
                values={{ count: hidden }}
                components={[
                  <span />,
                  <button type="button" className="dev-ws-link" onClick={() => callAppView('openBoardForTheme', theme.id)} />,
                ]}
              />
            ) : (
              <button type="button" className="dev-ws-link" onClick={() => callAppView('openBoardForTheme', theme.id)}>
                {t('project:allItems.theme.openOnBoard')}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </article>
  );
}

/**
 * The footnote under the model's grouping: when the themes were drafted and
 * on what schedule, then how much of the board they hold right now — cards
 * on their way into a theme, cards the placer could not fit, and the last
 * failure if there was one. Each is a fact the viewer can see on the page
 * ("placing…" markers, the trailing group), so the note names it.
 */
function aiFootnote(meta: DevWorkshopView['meta'], written: boolean): string {
  const drafted = meta.discoveredAt ? Date.parse(meta.discoveredAt) : NaN;
  const parts: string[] = [
    Number.isFinite(drafted)
      ? translate('project:allItems.categories.draftedAt', { when: relTime(drafted) })
      : translate('project:allItems.categories.drafted'),
  ];
  const c = meta.coverage;
  if (c && c.pending) parts.push(translate('project:allItems.categories.pending', { count: c.pending }));
  if (c && c.unplaced) parts.push(translate('project:allItems.categories.unplaced', { count: c.unplaced }));
  if (meta.lastError) parts.push(translate('project:allItems.categories.lastError', { error: meta.lastError }));
  return sentences(parts);
}

/**
 * The no-items note, drawn where the items would have been.
 *
 * Two screens say it — the hub under its hero, and the All items pane under
 * its toolbar — and the second of those is the fix for #2090. The pane
 * used to be gated on having a theme to draw, so a search that matched
 * nothing unmounted the whole pane: the grouping tabs, the "+", and the
 * toolbar whose host the search field lives in. The one control that could
 * undo the search left the screen with the rows, and the viewer was stuck on
 * a board they could not widen back out. Now the pane stays, and this note
 * takes the rows' place beneath the box it is talking about.
 *
 * ── It says only what the screen can do ──────────────────────────────
 *
 * It read "Press + to propose a change or file an issue", and both halves had
 * stopped being true: the "+" was only in All items' search row, so on
 * Current status it pointed at nothing on screen, and it has had no propose
 * row since New change moved to Improve (#1490) and then to the Homeroom
 * menu (#2740 review), an owner decision this note does not undo. The "+"
 * became the hero's ⋯, on the hub, so the note names what it holds (and, on
 * All items, where it is), and sends "make one yourself" and "import a PR"
 * to the Workshop's New chat.
 *
 * Gated on the same facts as what it names: "import a PR" only where New
 * chat carries it (`canCollaborate`), and nothing to press at all for a
 * read-only viewer, whose ⋯ holds Fork alone (`AppView.readOnly`, the flag
 * the ⋯'s writable rows are gated on).
 *
 * NOT UNDER THE START-HERE BANNER (15 Oct 2026). On the hub an empty board
 * is nearly always an app nobody has started, and #2573's banner says what
 * to do about it, so the hub leaves the note out while the banner's state
 * holds (it used to stop at the ⋯ there, and still said what the banner
 * said). All items has no banner, so there it says the whole thing.
 */
const EMPTY_PRESS: Record<'hub' | 'away', Record<'collab' | 'plain', string>> = {
  hub: {
    collab: 'project:boardEmpty.press.hub.collab.full',
    plain: 'project:boardEmpty.press.hub.plain.full',
  },
  away: {
    collab: 'project:boardEmpty.press.away.collab.full',
    plain: 'project:boardEmpty.press.away.plain.full',
  },
};

function EmptyNote({ filtered, loadFailed, onHub = false, start = null }: {
  filtered: boolean;
  loadFailed: boolean;
  /** Drawn on the hub, under the hero whose ⋯ it names. */
  onHub?: boolean;
  /**
   * #6111: the one action that starts the first change, for a board that
   * really holds nothing. `bot` says Homeroom bot builds changes for this
   * viewer here, so the action is a new chat with it with this project
   * attached; otherwise it is a new chat set to this project, where they
   * pick who builds. It is a sibling of the note, never inside it, so the
   * sentence every check and pin selects on is unchanged.
   */
  start?: { slug: string; name: string; bot: boolean } | null;
}): ReactNode {
  const { readOnly, canCollaborate } = useDevActions();
  const improveReadOnly = useStoreState(improveStore).readOnly;
  const t = useMessages('project');
  // One whole sentence per case: where the ⋯ is, and what it holds for
  // this viewer.
  const press = EMPTY_PRESS[onHub ? 'hub' : 'away'][canCollaborate ? 'collab' : 'plain'];
  const board = readOnly ? t('project:boardEmpty.readOnly') : (
    <RichMessage id={press} components={[<span className="font-medium text-violet-700 dark:text-violet-400" />]} />
  );
  return (
    <>
      <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-2" data-ws-empty="">
        {filtered ? (
          t('project:boardEmpty.filtered')
        ) : loadFailed ? (
          // The sentence about the board follows the one about the load, where
          // the message puts it.
          <RichMessage id="project:boardEmpty.loadFailed" components={[<>{board}</>]} />
        ) : board}
      </div>
      {/* A search or a failed load means the board may not be empty, and a
          read-only viewer has nowhere to go: neither gets the button. The
          same goes for the hub's second gate, improveStore.readOnly, which
          is what the start-here card's own action reads. */}
      {start && !filtered && !loadFailed && !readOnly && !improveReadOnly ? (
        start.bot && start.slug ? (
          <Button
            type="button"
            data-ws-empty-start-bot=""
            size="sm"
            className="self-start mb-2"
            onClick={() => { void openBot(startHereBotReference(start.slug, start.name)); }}
          >
            {t('project:boardEmpty.startBot')}
          </Button>
        ) : (
          <Button
            type="button"
            data-ws-empty-start=""
            size="sm"
            className="self-start mb-2"
            onClick={() => Improve.startSession()}
          >
            {t('project:boardEmpty.start')}
          </Button>
        )
      ) : null}
    </>
  );
}

/**
 * #4896: what "Tell Homeroom bot what to change" hands the bot: this
 * project, as the object its chat attaches on the composer
 * (../../messages/store.ts openBot), so the bot reads which project is
 * meant and the box asks "What should change?". The name is the chip's
 * until the server's own reading of the project comes. Pure, for the tests.
 */
export function startHereBotReference(slug: string, name: string): StagedObject {
  return { type: 'app', appSlug: slug, title: name || null };
}

/**
 * #2573 — the start-here prompt, at the very top of Current status.
 *
 * ── When it is up ───────────────────────────────────────────────────────
 *
 * One state only: nothing open AND nothing ever landed. Both halves are
 * needed, and neither alone is this state. An app with no open items that
 * has shipped a hundred changes is FINISHED, not unstarted, and offering it
 * a "start working on this app" prompt reads as though the page had not
 * looked; an app with nothing shipped but a full board has already been
 * started, by whoever filed those. `everShipped` is the whole Done column,
 * not `shippedWeek` — see the model — because a quiet week on a busy app
 * zeroes the week count and would otherwise put this banner on it.
 *
 * There was a third condition, `meta.filtered`, because `dashboard.open`
 * used to count only the entries that survived the shared filter bar, so a
 * search matching nothing read as "no open items" on a board with plenty.
 * The search and filters narrow All items alone now (#2915) and the count is
 * the whole app's, so the two conditions above are the whole claim.
 *
 * ── Why the button is not a second "Start a new change" ─────────────────
 *
 * It is `Improve.startSession()`, the one the Homeroom menu's Start a new
 * change row calls: a new chat on the Homeroom bot tab, set to this project
 * (features/improve/improve-controller.js). Imported, not re-implemented,
 * so the two cannot drift. The gate is the same store field the
 * panel gates that row on, for the same reason: a viewer who may not start a
 * change from the panel must not be offered one here. They still get the
 * heading and the line, which say what the app's state IS — that part is not
 * a write action.
 *
 * The surface is `.dev-ws-strip` and its heading classes, unchanged, so the
 * prompt is another pane of this tab rather than a second visual language;
 * both themes come from the tokens every strip beside it already reads. The
 * action is the shell's own primary Button, which is the violet accent in
 * light and dark alike.
 *
 * ── Where Homeroom bot builds for you, it sends you to the bot (#4896) ──
 *
 * A newcomer reached this card at the end of the first-session tour
 * (onboarding run, 12 Oct 2026), and "Start working on this app … The first
 * change is yours to start" with Start a new change read like a developer
 * tool. So for a viewer Homeroom bot builds changes for here (`bot`, the
 * view's `mine.bot`, AppView._botDoor: the gate Your work's "tell Homeroom
 * bot" line uses) the card asks what they want changed and its one button
 * is "Tell Homeroom bot what to change": their chat with the bot, with this
 * project attached on the composer and the box asking "What should
 * change?" (../../messages/store.ts openBot, the change page's Ask for
 * changes' door; startHereBotReference). Building it yourself is not
 * offered twice: it is New chat's builder picker, in the Workshop. Everyone else (the bot does not build here, or
 * not for them) keeps the card as it was, with Start a new change.
 *
 * ── Under Share it, with a ✕ (15 Oct 2026) ─────────────────────────────
 *
 * It follows Share it on the hub, and either can be closed for good on
 * this project (./hub-dismissed.ts): the hero's ⋯ still has Suggest an
 * improvement. The board's empty note no longer follows it: it said the
 * same thing again, and offered to import a PR.
 */
function StartHereBanner({ slug, name, bot }: { slug: string; name: string; bot: boolean }): ReactNode {
  const readOnly = useStoreState(improveStore).readOnly;
  const t = useMessages('project');
  const [closed, close] = useHubDismissed(slug, 'start');
  if (closed) return null;
  if (bot && !readOnly && slug) {
    return (
      <section className="dev-ws-strip" data-ws-start-here="bot">
        <div className="dev-ws-head">
          <span className="dev-ws-head-title">{t('project:hub.startHere.bot.title')}</span>
          <HubCardClose card="start" onClose={close} />
        </div>
        <p className="dev-ws-strip-text">
          {t('project:hub.startHere.bot.text')}
        </p>
        <Button
          type="button"
          data-ws-start-here-bot=""
          size="sm"
          className="self-start"
          onClick={() => { void openBot(startHereBotReference(slug, name)); }}
        >
          {t('project:hub.startHere.bot.button')}
        </Button>
      </section>
    );
  }
  return (
    <section className="dev-ws-strip" data-ws-start-here="">
      <div className="dev-ws-head">
        <span className="dev-ws-head-title">{t('project:hub.startHere.title')}</span>
        <HubCardClose card="start" onClose={close} />
      </div>
      <p className="dev-ws-strip-text">
        {t('project:hub.startHere.text')}
      </p>
      {readOnly ? null : (
        <Button
          type="button"
          data-ws-start-here-btn=""
          size="sm"
          className="self-start"
          onClick={() => Improve.startSession()}
        >
          {t('project:hub.startHere.start')}
        </Button>
      )}
    </section>
  );
}

function sortThemes(themes: WorkshopTheme[], key: SortKey): WorkshopTheme[] {
  const list = themes.slice();
  // #4417: the project's topics lead, in dapp.json's order (the server's),
  // whatever the sort: they are the categories the group set itself.
  const topics = list.filter((t) => t.topic && !t.ungrouped);
  const real = list.filter((t) => !t.ungrouped && !t.topic);
  const tail = list.filter((t) => t.ungrouped);
  if (key === 'people') real.sort((a, b) => (b.people.length - a.people.length) || (b.lastActive - a.lastActive));
  if (key === 'activity') real.sort((a, b) => (b.lastActive - a.lastActive) || (b.people.length - a.people.length));
  if (key === 'open') real.sort((a, b) => (b.counts.open - a.counts.open) || (b.lastActive - a.lastActive));
  return topics.concat(real, tail);
}

// THE ORDER HOLDS BETWEEN SORTS. The list was re-sorted on every refetch, so
// a vote, a verdict or a new card anywhere on the board could move the theme
// the reader was looking at — the largest layout shift measured on the
// Workshop was a card dropping 255 px when a draft became a proposal and its
// theme's counts moved. A chip press (or the first paint) sorts; a refetch
// keeps every theme where it was, drops the ones that are gone and adds new
// ones at the end, above "Not yet grouped".
export type HeldThemeOrder = { key: SortKey; ids: string[] } | null;
export function orderThemesStable(held: HeldThemeOrder, themes: WorkshopTheme[], key: SortKey): WorkshopTheme[] {
  const sorted = sortThemes(themes, key);
  if (!held || held.key !== key) return sorted;
  const byId = new Map(themes.map((t) => [t.id, t]));
  const kept = held.ids.map((id) => byId.get(id)).filter((t): t is WorkshopTheme => !!t);
  const keptIds = new Set(kept.map((t) => t.id));
  const all = kept.concat(sorted.filter((t) => !keptIds.has(t.id)));
  // The topics keep their own order at the head (sortThemes), held or not.
  const topics = themes.filter((t) => t.topic && !t.ungrouped);
  return topics.concat(all.filter((t) => !t.ungrouped && !t.topic), all.filter((t) => t.ungrouped));
}
function useStableThemeOrder(themes: WorkshopTheme[], key: SortKey): WorkshopTheme[] {
  const held = useRef<HeldThemeOrder>(null);
  return useMemo(() => {
    const ordered = orderThemesStable(held.current, themes, key);
    held.current = { key, ids: ordered.map((t) => t.id) };
    return ordered;
  }, [themes, key]);
}

// A chip press re-sorts, and the themes slide to their new places rather than
// jumping there (FLIP: the positions are read on the press, before the
// re-render, and each card animates from its old place to its new one).
function useThemeReorderMotion(listRef: { current: HTMLElement | null }, themes: WorkshopTheme[]) {
  const from = useRef<Map<string, number> | null>(null);
  const capture = () => {
    const list = listRef.current;
    if (!list || typeof window === 'undefined'
      || reducedMotion()) return;
    const tops = new Map<string, number>();
    list.querySelectorAll<HTMLElement>(':scope > [data-ws-theme]').forEach((el) => {
      tops.set(el.dataset.wsTheme || '', el.getBoundingClientRect().top);
    });
    from.current = tops;
  };
  useLayoutEffect(() => {
    const tops = from.current;
    from.current = null;
    const list = listRef.current;
    if (!tops || !list) return;
    list.querySelectorAll<HTMLElement>(':scope > [data-ws-theme]').forEach((el) => {
      const was = tops.get(el.dataset.wsTheme || '');
      if (was == null || typeof el.animate !== 'function') return;
      const dy = was - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) return;
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    });
  }, [themes, listRef]);
  return capture;
}

// `label` is a message id (frontend/locales/en/project.json), read when the
// chips render.
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'people', label: 'project:allItems.sort.people' },
  { key: 'activity', label: 'project:allItems.sort.activity' },
  { key: 'open', label: 'project:allItems.sort.open' },
];

type Dash = NonNullable<DevWorkshopView['dashboard']>;

/**
 * The three cards: what landed last week, what has landed this week, what
 * the open work is about — one model-written line each, under a title.
 *
 * They replaced a single paragraph that was answering all three questions at
 * once, and answering them badly: asked to cover a week, its meaning and the
 * work in flight inside 100 words, the model picked a headline and
 * generalised from the top of its list. Three fields give each window its own
 * sentence and its own budget, and — the half that actually fixed the
 * accuracy — its own complete input, fetched per calendar week rather than
 * filtered out of a board snapshot that was capped at a hundred merges.
 *
 * A window that held nothing gets no card, which is what the empty string
 * from the server means. All three empty is not a card set at all (the
 * client's normaliser returns null), so the pane falls through to the
 * paragraph and then to the derived sentence, and never renders an empty box.
 */
type CardRow = Extract<ListRow, { t: 'card' }>;

/** One week of the since list: its heading, its line, and what moved in it. */
export interface SinceWeek {
  key: string;
  /** "This week" for the live window; '' for the rest, which are their dates. */
  title: string;
  startMs: number;
  endMs: number;
  live: boolean;
  /** The week's summary (the digest's line for it), or '' where there is none. */
  line: string;
  counts: Dash['weeks'][number]['counts'];
  /** Moved since the viewer's last visit, newest first. */
  fresh: CardRow[];
  /** Moved before it, which they have seen. */
  seen: CardRow[];
}

const WEEK_MS = 7 * 86400000;

/** The Monday 00:00 UTC a moment falls in: the weeks' own anchor (AppView._weekStart). */
export function mondayUtc(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * 86400000;
}

/**
 * The since list, filed by week, newest week first.
 *
 * The weeks are the digest's (`dashboard.weeks`, back to the project's
 * first), each with its line, whether or not anything in the list moved in
 * it: a week's heading and line are its history. A row whose week the
 * digest has no line for (a week in which nothing landed, which the digest
 * skips, or a board with no digest at all) gets a heading of its own dates
 * and no line. Rows file by `at`, the moment they moved, clamped to now so a
 * server clock a moment ahead cannot open a week that has not started.
 */
export function sinceWeeks(
  since: NonNullable<DevWorkshopView['since']>,
  weeks: Dash['weeks'] | null | undefined,
  nowMs: number,
): SinceWeek[] {
  const byStart = new Map<number, SinceWeek>();
  const thisMonday = mondayUtc(nowMs);
  for (const w of weeks || []) {
    const start = mondayUtc(w.startMs);
    if (byStart.has(start)) continue;
    byStart.set(start, {
      key: w.key,
      title: w.title,
      startMs: start,
      endMs: w.endMs,
      live: w.key === 'thisWeek',
      line: w.line || '',
      counts: w.counts || null,
      fresh: [],
      seen: [],
    });
  }
  const file = (row: ListRow, side: 'fresh' | 'seen') => {
    if (row.t !== 'card') return;
    const at = Math.min(Number(row.at) || nowMs, nowMs);
    const start = mondayUtc(at);
    let week = byStart.get(start);
    if (!week) {
      const live = start >= thisMonday;
      week = {
        key: `week:${start}`,
        title: live ? translate('project:since.week.thisWeek') : '',
        startMs: start,
        endMs: live ? nowMs : start + WEEK_MS,
        live,
        line: '',
        counts: null,
        fresh: [],
        seen: [],
      };
      byStart.set(start, week);
    }
    week[side].push(row);
  };
  for (const row of since.rows) file(row, 'fresh');
  for (const row of since.seen.rows) file(row, 'seen');
  return [...byStart.values()].sort((a, b) => b.startMs - a.startMs);
}

/**
 * What a week's unfolded state is remembered by: its Monday. Not `key`,
 * which is `week:<Monday>` while the week is built from rows alone and
 * becomes `thisWeek` / `lastWeek` when the digest's weeks ride in behind the
 * board's data. Keyed by `key`, a week opened in between snapped shut as
 * they landed. Both constructions share the `mondayUtc` start.
 */
export function sinceWeekStateKey(week: Pick<SinceWeek, 'startMs'>): string {
  return String(week.startMs);
}

/** The Workshop's Earlier weeks and Private requests, open in the tab as a week's page is (keys no week has). */
export const EARLIER_WEEKS = '@earlier';
export const PRIVATE_PAGE = '@private';

/* ── The feed ────────────────────────────────────────────────────────── */

/**
 * The side a saved vote (#5463, cards-store.ts voteSavedStore) gives this
 * row, or null when none of them is the same vote. It matches the way
 * `needsRowKey` names a row: a vote addressed to a change (`askAbout.kind`
 * `'proposal'`, the session id in `ref`) at the epoch its Yes act carries
 * (castVote's third argument), or to a group decision (`'gov'`, #6990) by its
 * id, which has no epoch. A change at a NEWER epoch than the vote never
 * matches: the card moved under the vote and asks again. Where either side
 * has no epoch the id alone decides, as the seen record does (needs-seen.ts).
 */
export function savedVoteFor(
  row: {
    kind?: string;
    askAbout?: { kind: string; ref: number | string } | null;
    yes?: { act?: { args?: unknown[] } | null } | null;
  } | null | undefined,
  saved: Record<string, { vote: 'yes' | 'no'; epoch: number | null }> | null | undefined,
): 'yes' | 'no' | null {
  if (!row || row.kind !== 'vote' || !row.askAbout || row.askAbout.ref == null || !saved) return null;
  const { kind, ref } = row.askAbout;
  const decision = kind === 'gov' || kind === 'governance';
  if (!decision && kind !== 'proposal') return null;
  const entry = saved[savedVoteKey(ref, decision ? 'decision' : 'change')];
  if (!entry || (entry.vote !== 'yes' && entry.vote !== 'no')) return null;
  const args = row.yes && row.yes.act && Array.isArray(row.yes.act.args) ? row.yes.act.args : [];
  const rowEpoch = !decision && typeof args[2] === 'number' ? args[2] : null;
  const savedEpoch = entry.epoch == null ? null : Number(entry.epoch);
  if (rowEpoch != null && savedEpoch != null && rowEpoch !== savedEpoch) return null;
  return entry.vote;
}

/**
 * #5466: a queue with the rows a saved vote (cards-store.ts voteSavedStore)
 * already answers taken out — the one pure rule both places that strip it
 * use, the module-level listener over `devWorkshopStore` below and mount.ts
 * `publishWorkshop` at the door. The match is `savedVoteFor`'s own: a row at
 * a newer epoch than the vote stays and asks again. Pure and cheap: the SAME
 * array comes back when nothing matches, so a store with no saved vote to
 * strip republishes nothing.
 */
export function withoutSavedVotes(
  queue: DevWorkshopView['queue'] | null | undefined,
  saved: Record<string, { vote: 'yes' | 'no'; epoch: number | null }> | null | undefined,
): DevWorkshopView['queue'] {
  const rows = queue || [];
  if (!saved || Object.keys(saved).length === 0) return rows;
  const left = rows.filter((row) => !savedVoteFor(row, saved));
  return left.length === rows.length ? rows : left;
}

// #5466: the project page's own copy of the queue hears a saved vote the way
// the Communities feed does (workshop/index.tsx's subscribe, the #4794
// pattern). Three surfaces read `devWorkshopStore.get().queue` — the hub's
// "For you" card and its "1 to vote" (hub-cards.tsx `owesVote`), the places
// list's Needs you count, and the Needs you deck itself — and the only thing
// that used to rewrite it was `publishWorkshop`, which publishes only while
// `#dev-workshop` is up and whose read (`refreshDevData`) no-ops outside the
// dev tab. So a vote cast off the project page left the kept queue holding
// the row until a page reload. Strip it here, whichever tab the viewer is on,
// through the same pure rule `publishWorkshop` uses, so a later publish built
// from a pre-vote list cannot bring the row back either (mount.ts guards the
// same way at the door). A mounted deck keeps its place as today: a row it
// voted on is held by `pinsRef`, and a row voted elsewhere is held by the
// `drawnRef` plus `savedAll` pin.
function stripSavedQueue() {
  const cur = devWorkshopStore.get();
  if (!cur.queue) return; // nothing published yet: nothing kept to strip
  const queue = withoutSavedVotes(cur.queue, voteSavedStore.get());
  if (queue === cur.queue) return;
  devWorkshopStore.set({ queue });
}
voteSavedStore.subscribe(stripSavedQueue);


/**
 * The breakpoint, in one place. app.css's `@media (min-width: 700px)` block is
 * the same decision written in the other language, and the two move together:
 * above it the tab strip is a segmented control at the head of the column and
 * the feed's sheets are panels beside it; below it the strip is a bar stuck to
 * the floor and the sheets rise from it, stopping above the keyboard.
 */
const WIDE_QUERY = WORKSHOP_WIDE_QUERY;

/**
 * (#5164) How often the hub's own places quietly re-read what waits on you
 * and what went live, while one of them is showing (./workshop.tsx
 * DevWorkshop's effect). The tick reads only what For you and Recently live
 * draw from; returning to the browser tab reads the whole board.
 */
export const HUB_REFRESH_MS = 30_000;
/**
 * #4417: from here the project's places are nested in the sidebar of rows
 * (v3, ../../nav/rail-communities.tsx); under it, the tray behind the bar.
 */
export const PLACES_COLUMN_QUERY = DESKTOP_QUERY;

/** `matchMedia` where there is one — the vm the tests render in has none. */
function matchesQuery(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false;
}

/**
 * Is this the wide layout?
 *
 * READ AT MOUNT, not in an effect. Nothing here is prerendered: the Workshop
 * mounts client-side
 * into a host `_repaintDevBody()` creates, so there is no first paint to
 * disagree with, and the component's own header says so. The seed matters
 * because the composer's resting state differs by width: a collapsed frame
 * followed a tick later by an expanded one is a flash on every visit to the
 * Needs-you tab.
 *
 * The effect is still there for the CROSSING — a rotated phone, a resized
 * window — which the seed alone cannot see.
 */
function useMediaFlag(query: string): boolean {
  const [on, setOn] = useState(() => matchesQuery(query));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(query);
    const apply = () => setOn(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [query]);
  return on;
}

/**
 * Everything `useStripInsets` publishes, so the teardown cannot miss one.
 *
 * WHERE THE PANE HEAD COMES TO REST, under the pinned strip, and where the
 * band behind the pinned strip reaches (QA 2026-09-24 Q7): offsets from the
 * strip's own edges to the pane's, zero on By category, where the strip and
 * the pane share the reading column, and negative on By stage, where the pane
 * goes full-bleed and the band has to cover the board columns either side.
 */
const STRIP_PROPS = ['--dev-ws-head-top', '--dev-ws-band-left', '--dev-ws-band-right'];

/** The header's measured foot, published on the host (see `usePinnedStrip`).
 *  app.css's sticky offsets fall back from it to their token arithmetic. */
const HEAD_FOOT_PROP = '--dev-ws-head-foot';

/** The column gap between the strip and the pane below it (`.dev-ws`). */
const WS_GAP_PX = 10;

/**
 * #3726: HOW FAR THE HEADER'S FOOT IS BELOW WHATEVER SCROLLS THE PAGE.
 *
 * Every sticky offset on this page is an offset from the SCROLLPORT's own top
 * (`top:` on the band, the strip and the pane head), so the header's foot is
 * that bottom edge measured in the same frame: the bar's `bottom` less the
 * scrolling box's `top`. NEGATIVE is a real answer and the one this exists
 * for, because the two edges need not meet: in-flow chrome between the header
 * and the frame (the "View as non-admin" reminder, a strip where it is not
 * fixed) pushes the scrollport down past the bar, and a negative offset is
 * what lets the sticky band sit back up on the bar's foot instead of below it.
 *
 * Which box scrolls is asked the way `usePinnedStrip` already asks it, by the
 * live layout rather than the shell: the nearest ancestor set to scroll, which
 * in the dev frame is #dev-forum-scroll. Its RANGE is deliberately not
 * required: a short tab that cannot scroll is still framed by the same box, and
 * its top is where the band would pin the moment it did. No such box means the
 * DOCUMENT scrolls (a phone browser, lib/browser-scroll.ts, where the CSS
 * forces this scroller's own overflow open), the sticky header is measured from
 * the viewport's top, and app.css's `--platform-header-h` arithmetic is the
 * answer; this returns null and the offset falls back to that.
 */
function headerFoot(host: HTMLElement): number | null {
  if (typeof document === 'undefined') return null;
  const header = document.getElementById('platform-header');
  if (!header || !header.getBoundingClientRect().height) return null;
  for (let n: HTMLElement | null = host.parentElement; n && n !== document.body; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.clientHeight > 0) {
      return header.getBoundingClientRect().bottom - n.getBoundingClientRect().top;
    }
  }
  return null;
}

/**
 * The host app.css declares its offsets on (#dev-workshop), one level above the
 * React root. The measured value has to land HERE, not on `.dev-ws`: a custom
 * property inherits DOWN, and `#dev-workshop { --ws-pin-top: var(--dev-ws-head-foot) }`
 * is read on that node, so a value on its child would resolve to the fallback.
 */
function offsetHost(host: HTMLElement): HTMLElement {
  const root = host.closest('#dev-workshop');
  return root instanceof HTMLElement ? root : host;
}

/**
 * Measure the strip against the pane on All items, from 700px up, where the
 * strip is sticky and the pane head pins under it.
 *
 * THE EAR IS GONE (#852). The grouping tabs used to hang off the pane's top
 * right corner, level with the tab pill, which took four more measurements
 * (the ear's left bound, its tabs' width) and a clip on the pane's outline.
 * They are the pane head's first row now at every width, as they always were
 * on a phone, so only the two facts the pinned header still needs are
 * measured: how tall the strip is, and how far the pane reaches past it.
 *
 * NO DEPENDENCY ARRAY, deliberately: this runs after every render, because a
 * grouping switch moves the pane's edges (By stage is full-bleed) and a
 * centred column can move without changing size, which a ResizeObserver does
 * not report. The observer covers what changes between renders.
 */
function useStripInsets(
  bar: HTMLElement | null,
  hostRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
): void {
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const pane = host.querySelector<HTMLElement>('[data-ws-pane]');
    if (!enabled || !bar || !pane) {
      for (const k of STRIP_PROPS) host.style.removeProperty(k);
      return undefined;
    }
    const measure = () => {
      // EVERY READ, THEN EVERY WRITE, and the header's foot with them. A
      // custom property inherits, so one that changes on `.dev-ws` or on
      // #dev-workshop makes the browser re-apply the stylesheet to everything
      // under it at the next question it is asked: about 9,000 elements and
      // 75ms on the board with every card open. `usePinnedStrip` publishes
      // the foot itself, in a later effect, and asks about the strip on its
      // next line; published only there, a page's first frame paid for the
      // board three times over (these properties, then the foot, after the
      // pass that drew it). Published here as well, in the same breath as the
      // other three, it is twice, and `usePinnedStrip` finds the value it was
      // about to write already there.
      const foot = headerFoot(host);
      const n = bar.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      const cssHost = offsetHost(host);
      if (foot == null) cssHost.style.removeProperty(HEAD_FOOT_PROP);
      else cssHost.style.setProperty(HEAD_FOOT_PROP, `${Math.round(foot)}px`);
      if (!n.width || !p.width) return;
      host.style.setProperty('--dev-ws-head-top', `${Math.round(n.height) + WS_GAP_PX}px`);
      host.style.setProperty('--dev-ws-band-left', `${Math.round(p.left - n.left)}px`);
      host.style.setProperty('--dev-ws-band-right', `${Math.round(n.right - p.right)}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    ro.observe(pane);
    return () => ro.disconnect();
  });
}

/**
 * QA 2026-09-24 Q7: IS THE TAB STRIP PINNED?
 *
 * Above 700px the strip is `position: sticky` at the scroller's top, and the
 * pane head pins under it. What scrolled past them showed: the strip had no
 * z-index, so the pane (positioned, and later in the tree) painted OVER it and
 * the tabs went under the cards, and the air around the pill (the gap to the
 * ear, the 10px down to the head, the board columns either side of the column
 * on By stage) had nothing behind it. app.css now stacks the strip above the
 * cards and draws a band behind it, but only while it is pinned: at rest the
 * pill sits on the page beside the ear, and a band there would swallow the
 * ear's shape.
 *
 * Pinned means what follows the strip has started to slide up under it: the
 * tab body, or on All items the back bar above it (#3651). At rest that
 * starts one column gap below the strip, and it only comes closer once the
 * strip has stuck and the page keeps scrolling. Measured, rather than read off
 * a scrollTop, because which element scrolls depends on the shell (the dev
 * frame's own scroller, or the document on a touch browser); a capturing
 * listener on the document hears a scroll from either.
 *
 * #3651: AND WHETHER THE PANE HEAD IS. On All items the head pins too, under
 * the strip, and pinned it squares its top corners (app.css), whose curves
 * otherwise leave a notch against the strip's flat foot. That is a second
 * answer, not the first one again: the band goes up behind the strip as soon
 * as the back bar slides under it, while the head is still on its way up, a
 * rounded pane top. The head has stuck once it has left the top of its pane
 * (sticky holds it, the pane goes on), which is `data-ws-head-pinned`.
 *
 * AT EVERY WIDTH (#3651). It ran from 700px only, where the strip was the
 * one thing that pinned; a phone's band pins as well now (#3522), with the
 * head under it. The band behind the strip is the wide layout's, and app.css
 * draws it from 700px alone, so on a phone `data-ws-pinned` is read by
 * nothing and the head's corners are what this is for.
 *
 * The attributes are written straight onto the host, like useStripInsets's
 * properties: they change on scroll, and a React state for them would
 * re-render the whole Workshop, board included, on the frame the strip sticks.
 *
 * #3583: NOT PINNED WHILE THE PAGE IS NOT DRAWN. A door pressed from another
 * screen (the Communities tab, Messages) switches this page's tab while
 * #app-view is still hidden, and the effect re-measured then: a hidden page
 * has no box, every edge reads 0, and `0 < 0 + 10` said pinned. The page
 * then came into view at its top with no scroll to correct it, and its band
 * stood behind the tabs at rest. A strip with no height is not pinned (nor is
 * a head whose pane reads 0 like it); and the host is watched for size, which
 * is how the page coming back into view — a box again — is heard when no
 * scroll comes with it.
 */
function usePinnedStrip(
  bar: HTMLElement | null,
  hostRef: React.RefObject<HTMLDivElement | null>,
  tab: string,
): void {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    if (!bar || typeof document === 'undefined') {
      host.removeAttribute('data-ws-pinned');
      host.removeAttribute('data-ws-head-pinned');
      offsetHost(host).style.removeProperty(HEAD_FOOT_PROP);
      return undefined;
    }
    let frame = 0;
    const check = () => {
      frame = 0;
      // #3726: the header's foot in the scrollport's frame, before the pinned
      // answers below, so a re-laid-out page is corrected on the same frame it
      // scrolls. Null where the document scrolls: app.css's own arithmetic is
      // the answer there, and the property is dropped so it takes over.
      const foot = headerFoot(host);
      const cssHost = offsetHost(host);
      if (foot == null) cssHost.style.removeProperty(HEAD_FOOT_PROP);
      else cssHost.style.setProperty(HEAD_FOOT_PROP, `${Math.round(foot)}px`);
      const below = bar.nextElementSibling;
      if (!below) return;
      const strip = bar.getBoundingClientRect();
      const pinned = strip.height > 0 && below.getBoundingClientRect().top < strip.bottom + WS_GAP_PX - 0.5;
      if (pinned !== host.hasAttribute('data-ws-pinned')) host.toggleAttribute('data-ws-pinned', pinned);
      const pane = host.querySelector<HTMLElement>(':scope > .dev-ws-tabbody > [data-ws-pane]');
      const head = pane && pane.querySelector<HTMLElement>(':scope > .dev-ws-pane-head');
      // 9 Dec 2026: the head card's hero (./workshop-head.tsx) stands over the
      // head at rest, so the head has stuck once it is further down than that.
      const lead = head?.previousElementSibling;
      const rest = lead instanceof HTMLElement && lead.hasAttribute('data-ws-head-hero') ? lead.offsetHeight : 0;
      const headPinned = !!pane && !!head && pane.getBoundingClientRect().top + rest < head.getBoundingClientRect().top - 0.5;
      if (headPinned !== host.hasAttribute('data-ws-head-pinned')) host.toggleAttribute('data-ws-head-pinned', headPinned);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    seen?.observe(host);
    check();
    return () => {
      document.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      seen?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      host.removeAttribute('data-ws-pinned');
      host.removeAttribute('data-ws-head-pinned');
      offsetHost(host).style.removeProperty(HEAD_FOOT_PROP);
    };
  }, [bar, hostRef, tab]);
}

/**
 * Three facts about this page that app.css lays its HOSTS out by, written as
 * classes on those hosts: `dev-ws-has-board` and `dev-ws-on-needs` on
 * #dev-workshop, `dev-ws-has-band` on #dev-forum-scroll.
 *
 * app.css used to ask for them itself, with `#dev-workshop:has(.dev-ws-board)`,
 * `#dev-workshop:has(.dev-ws[data-ws-tab="needs"])` and `#dev-forum-scroll:not(
 * :has(.dev-ws-band))`, on rules that go on to pick what is INSIDE the host. A
 * `:has()` like that is asked again whenever a node is added anywhere under
 * the host, and its answer could move every element the rule reaches, so the
 * browser re-applied the stylesheet to the whole board after every such
 * write. With every card open that was 43 passes in one load, about 9,000
 * elements and 67ms each (October 2026). None of the three facts changes
 * unless this component says so, which is what a class is for.
 *
 * Neither host is this component's node: #dev-workshop is the mount point
 * public/js/app-view.js creates, #dev-forum-scroll the frame's scroller. So
 * the classes go on with classList, before paint, and no rendered className
 * is involved (frontend/src/lib/legacy-dom.ts says why that matters). They
 * come off when the component unmounts.
 *
 * AS EARLY AS THE COMMIT ALLOWS. Putting a class on a host is itself one pass
 * over everything under it, and a layout effect here runs AFTER the layout
 * effects of the cards this commit just mounted, whose first measurement has
 * already made the browser draw the board once. Set there, the class made it
 * draw the board again. An insertion effect runs before any layout effect of
 * the commit, so the class is in place for that first pass and costs nothing
 * of its own. The root is not attached yet on the very first mount, so the
 * layout effect stays for that case, and does nothing when the insertion
 * effect has already said the same.
 *
 * A body replaced WITHOUT unmounting this component takes #dev-workshop, and
 * its two classes, with it. The scroller outlives that, which is why the
 * pull-to-refresh reads the band again at the moment it starts
 * (app-view.js, the `topEl` it hands the kit).
 */
const HOST_HAS_BOARD = 'dev-ws-has-board';
const HOST_ON_NEEDS = 'dev-ws-on-needs';
const SCROLLER_HAS_BAND = 'dev-ws-has-band';

function syncWorkshopHosts(el: HTMLElement | null, band: boolean, board: boolean, needs: boolean): void {
  if (!el) return;
  const workshop = el.closest('#dev-workshop');
  if (workshop) {
    workshop.classList.toggle(HOST_HAS_BOARD, board);
    workshop.classList.toggle(HOST_ON_NEEDS, needs);
  }
  const scroller = el.closest('#dev-forum-scroll');
  if (scroller) scroller.classList.toggle(SCROLLER_HAS_BAND, band);
}

function useWorkshopHostState(
  hostRef: React.RefObject<HTMLDivElement | null>,
  band: boolean,
  board: boolean,
  needs: boolean,
): void {
  useInsertionEffect(() => {
    syncWorkshopHosts(hostRef.current, band, board, needs);
  }, [hostRef, band, board, needs]);
  useLayoutEffect(() => {
    syncWorkshopHosts(hostRef.current, band, board, needs);
  }, [hostRef, band, board, needs]);
  // The way out is its own effect, so a tab or a pane changing above does not
  // take the classes off and put them straight back on.
  useLayoutEffect(() => {
    const el = hostRef.current;
    const workshop = el ? el.closest('#dev-workshop') : null;
    const scroller = el ? el.closest('#dev-forum-scroll') : null;
    return () => {
      if (workshop) workshop.classList.remove(HOST_HAS_BOARD, HOST_ON_NEEDS);
      if (scroller) scroller.classList.remove(SCROLLER_HAS_BAND);
    };
  }, [hostRef]);
}

/**
 * Take off the boot step's cover of the project's page (public/js/app.js
 * _bootItemOver, 11 Dec 2026): an item's link with no room beside the list
 * draws nothing under the header until the panel stands over the list.
 */
function dropBootItemOver(): void {
  if (typeof window === 'undefined') return;
  try { (window as any).App?._dropBootItemOver?.(); } catch { /* the timer takes it off */ }
}

// No thread is coming over this page: the cover comes off, and so does the
// placeholder a thread's link was opened with (window.PagePlaceholder,
// ../../../head.html). With one coming, its host takes that off as it mounts.
function dropThreadCovers(): void {
  dropBootItemOver();
  if (typeof window !== 'undefined') (window as any).PagePlaceholder?.drop?.('thread panel');
}

// A change named by its pull request alone, which no list here has: the
// thread's shape stands where its panel will while the server says which it
// is, unless the page is under a placeholder already.
function coverWhileAsked(slug: string, pr: number): void {
  const placeholder = (window as any).PagePlaceholder;
  if (!placeholder || placeholder.up() || callAppView('_listedChange', slug, pr)) return;
  placeholder.show({ page: 'panel', slug, steps: true });
}

export function DevWorkshop(): ReactNode {
  const t = useMessages('project');
  const v = useStoreState(devWorkshopStore);
  // THE OPEN APP'S NAME AND ARTWORK, for the hero and the channel below. The
  // same store the header's own tile draws from, so the two cannot disagree
  // about which app this is, and no second fetch: the controller publishes
  // both `app_icon_*` columns here already.
  const app = useStoreState(improveStore);
  const hostRef = useRef<HTMLDivElement>(null);
  const [sortKey, setSortKey] = useState<SortKey>('people');
  // Which themes are unfolded, keyed by id. The FIRST theme opens by
  // default: a lander whose every theme is shut is a list of headings.
  // Seeded once the first real publish lands, then the viewer's.
  // Seeded FROM the publish, not from an effect: `autoExpand` is how the
  // `?shot=` deep links reach a theme now that every one starts shut, and an
  // effect would paint the closed state first. Nothing hydrates this component
  // — it mounts client-side into a legacy host and is absent from the
  // prerendered shell — so there is no mismatch to cause. The effect below
  // still handles the case where the themes land after the first paint.
  const [openThemes, setOpenThemes] = useState<Record<string, boolean> | null>(
    () => (v.autoExpand ? { [v.autoExpand.theme]: true } : null),
  );
  // At most one unfolded row per theme (and one for the since strip).
  const [openRows, setOpenRows] = useState<Record<string, string>>(
    () => (v.autoExpand && v.autoExpand.key ? { [v.autoExpand.theme]: v.autoExpand.key } : {}),
  );
  // #4457: the week whose page is open in the tab, by its Monday
  // (sinceWeekStateKey), or null for the tab itself.
  // 24 Nov 2026: two more pages open in the tab the same way, by a key no
  // week has: Earlier weeks (EARLIER_WEEKS) and Private requests
  // (PRIVATE_PAGE). `weekFromEarlier` says a week's page was opened from
  // Earlier weeks, so its way back goes there.
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const weekFromEarlier = useRef(false);
  // #4457: the item whose page is open in the panel beside the list (wide
  // windows only; ./side-panel.tsx), as the kind and id AppView opens.
  // `door`: it was opened by its address (a link followed, Back or Forward
  // onto its entry), not by a row here (12 Dec 2026; AppView.
  // _leaveRowForWorkshop): the entry it arrived on is its own, so it claims
  // no Back of its own (below).
  const [sideItem, setSideItem] = useState<(TopicRef & { door?: boolean }) | null>(null);
  // 10 Dec 2026: the room for a column beside the list (./side-room.ts):
  // 'wide' from 1180px, 'compact' where the card is wide enough for a
  // compact List and a chat, null for one at a time. `sideWide`, below,
  // takes 'compact' on the List view only.
  const sideRoom = useWorkshopSideRoom();
  // Whether the Workshop tab's Your work shows every row or its first
  // WORKSHOP_WORK_FIRST.
  const [mineAll, setMineAll] = useState(false);
  // Which of the three tabs is up. Seeded from the publish so a `?ws=` deep
  // link paints the right one on the FIRST frame rather than showing Current
  // status and then swapping — the same reason `openThemes` is seeded from
  // `autoExpand` rather than from an effect.
  // A CALLBACK REF, NOT `useRef`, AND THAT IS THE WHOLE BUG IT FIXES. While the
  // board is loading this component returns a skeleton, so the bar does not
  // exist: the marker's effect ran, found nothing and returned. When the data
  // landed and the bar finally rendered, a `useRef` had not changed — refs are
  // stable — so the effect never re-ran and the marker was never measured. The
  // selection was simply invisible the first time the Workshop was opened.
  //
  // State re-renders when the node arrives, which wakes the effect exactly
  // then.
  const [bar, setBar] = useState<HTMLElement | null>(null);
  // Seeded from a FRESH read of the remembered tab, not from the publish: the
  // store keeps the last view published, so a page opened again (Back, or a
  // door that has just set the hub) would otherwise open on a tab the viewer
  // has since left. The first render is the loading skeleton either way, so
  // the prerendered page is unchanged; the publish is the fallback where
  // AppView is not there to ask.
  // 30 Nov 2026: every way a tab arrives (a press, a door, Back, a deep
  // link) goes through canonicalTab, so the Workshop place is its list.
  const [tab, setTabState] = useState<TabKey>(() => canonicalTab(freshTab(v.slug) || v.tab || 'status'));
  const setTab = useCallback((next: TabKey) => setTabState(canonicalTab(next)), []);
  // Moving between the hub and its pages, remembered the way a tab press
  // always was (AppView._setWorkshopTab), and back to the top: a page opened
  // from a door lower down should start at its own head — in the element
  // that actually scrolls it (#3583, scrollToHead).
  //
  // And the page's memory of where it was goes with it (#3583). AppView keeps
  // the feed's offset to put a reader back after an item and Back; that
  // offset was the OLD tab's, and coming back to the page later (Back from
  // another screen) laid it over the new one: the hub again, scrolled under
  // its own strip. A zero is how that memory is told the page is at its top.
  //
  // #3620: AND A PRESS IS A STEP BACK CAN UNDO. The tabs share the page's
  // address, so AppView._pushWorkshopTab pushes an entry at it naming the tab,
  // after writing the one being left onto the entry it leaves: Back from the
  // Workshop is the hub again, not the screen the project was opened from.
  // Up from All items to the Workshop (its back bar, or the Workshop tab lit
  // over it) is a step Back instead when the Workshop is the entry below
  // (AppView._upWorkshopTab), so it leaves no loop. `tabRef` is the tab up
  // now: it is read before the render this press causes, and by the listener
  // below, which outlives the render it was made in.
  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;
  const openTab = (asked: TabKey) => {
    const next = canonicalTab(asked);
    setTab(next);
    callAppView('_setWorkshopTab', next, v.slug);
    const was = tabRef.current;
    const up = (was === 'all' || was === 'bot') && next === canonicalTab(pageParent(was)) && !!callAppView('_upWorkshopTab', v.slug, next);
    if (!up) callAppView('_pushWorkshopTab', v.slug, was, next);
    callAppView('_saveFeedScroll', v.slug, 0);
    scrollToHead(hostRef.current);
  };
  // THE DISCUSSION IS THE HUB'S (6 Dec 2026): a door to it opens the hub
  // with its Discussion card in view (App.openDiscussionInHub lands the
  // page on the Hub and stashes a bare target, which the card scrolls to).
  const openDiscussion = () => {
    if (!v.slug) return;
    const app = (window as unknown as { App?: { openDiscussionInHub?: (slug: string) => void } }).App;
    if (app?.openDiscussionInHub) app.openDiscussionInHub(v.slug);
    else openTab('status');
  };
  // #7045: A PAGE'S OWN "‹" TO THE HUB (a project's Needs you, the plan) is
  // a step Back too when the Hub is the entry below, as All items' is to the
  // Workshop. It pushed the Hub on top instead, so Back from the Hub came
  // straight back to the page just left.
  const upTab = (asked: TabKey) => {
    const next = canonicalTab(asked);
    const was = tabRef.current;
    setTab(next);
    callAppView('_setWorkshopTab', next);
    if (was === next || !callAppView('_upWorkshopTab', v.slug, next)) callAppView('_pushWorkshopTab', v.slug, was, next);
    callAppView('_saveFeedScroll', v.slug, 0);
    scrollToHead(hostRef.current);
  };
  // #3701: THE LIT COMMUNITIES TAB ASKS THIS PAGE WHERE IT IS
  // (../../workshop/tab-ladder.ts). All items is a level below the Workshop
  // tab, so a press over it comes up to the Workshop, at its top, as a new
  // entry, the way a tab press pushes one; the page's own way up (openTab)
  // steps Back instead when the Workshop is the entry below. The host says
  // where the page scrolls, for the press that takes a tab to its top.
  const climb = () => {
    const was = tabRef.current;
    const next = canonicalTab(pageParent(was));
    setTab(next);
    callAppView('_setWorkshopTab', next, v.slug);
    callAppView('_pushWorkshopTab', v.slug, was, next);
    callAppView('_saveFeedScroll', v.slug, 0);
    scrollToHead(hostRef.current);
  };
  const climbRef = useRef(climb);
  climbRef.current = climb;
  useEffect(() => {
    if (!v.slug) return undefined;
    return registerLevel({
      slug: v.slug,
      // #4417: every place but the Hub is a step below it (a channel, Needs
      // you, the Workshop), and a page under a place (All items, the plan)
      // goes to that place first (pageParent).
      below: () => tabRef.current !== 'status',
      up: () => climbRef.current(),
      host: () => hostRef.current,
      depth: 1,
    });
  }, [v.slug]);
  // ...AND AGAIN WHEN THE PUBLISH LANDS, which is what the seed alone could
  // not do. The seed runs against whatever the store holds AT MOUNT, and that
  // is EMPTY_WORKSHOP_VIEW: the module publishes `_workshopView()` after its
  // data load, so on a cold open `v.tab` is undefined in that first frame and
  // the deep link was dropped on the floor. `autoExpand` has carried the same
  // late-arrival effect since it shipped, for exactly this reason — which is
  // why `?shot=themes` worked on staging while `?ws=all` silently did not,
  // and why 25 declared checks failed on a route that reads correctly.
  //
  // ONCE, guarded by the ref. `v.tab` is read from the URL, so it never
  // changes for the life of the page, while `_rerenderWorkshop()` republishes
  // on every data change: without the guard each republish would yank a
  // reader who had tapped another tab back to the deep-linked one.
  const deepTabApplied = useRef<boolean>(!!v.tab || !!freshTab(v.slug));
  useEffect(() => {
    if (deepTabApplied.current || !v.tab) return;
    deepTabApplied.current = true;
    setTab(v.tab);
  }, [v.tab]);
  // A DOOR TO THIS PROJECT'S HUB, pressed while its page is already open —
  // the logo menu's "Go to community hub" changes no address, so no route
  // runs. AppView._landOnHub says so; a door to another project is not ours.
  //
  // #3620: AND BACK OR FORWARD LANDING ON ONE OF THIS PAGE'S ENTRIES, which
  // the router announces the same way, marked `traversal`. That shows the
  // entry's tab and pushes nothing: Back and Forward are not doors, and a
  // traversal onto the tab already up leaves the page (and its scroll) alone.
  // A door pushes nothing here either: every door goes on to navigate to the
  // page's address, and that navigation is its entry.
  useEffect(() => {
    const onDoor = (event: Event) => {
      const door = (event as CustomEvent<{ slug: string | null; tab: TabKey; traversal?: boolean } | null>).detail;
      if (door && door.traversal && door.tab === tabRef.current) return;
      if (!door || (door.slug && door.slug !== v.slug)) return;
      setTab(door.tab);
      // #3583: the scroller that is really there (see scrollToHead). AppView
      // has forgotten the offset already (_landOnTab), and a door that goes
      // on to route reads this page at its top when it saves it.
      scrollToHead(hostRef.current);
    };
    window.addEventListener('usernode:workshop-tab', onDoor);
    return () => window.removeEventListener('usernode:workshop-tab', onDoor);
  }, [v.slug]);
  // ANOTHER PROJECT IN THE SAME PAGE (#3555). Going straight from one
  // project's page to another's keeps the host (#app-view keeps
  // #dev-workshop and republishes into it), so this is not mounted again,
  // and the seed above — which is how a door to ANOTHER project's tab is
  // read, since the listener leaves those alone — never ran for the new
  // one: it opened on whatever tab the last project was on. A Recents
  // channel's Discussion pressed beside one project's page, or the
  // community switcher's hub, landed on the previous project's tab. So when
  // the project changes, the tab is read afresh as a mount reads it, before
  // paint, so the old tab never shows under the new name.
  const tabSlug = useRef<string | null>(v.slug || null);
  useLayoutEffect(() => {
    if (!v.slug) return;
    const was = tabSlug.current;
    tabSlug.current = v.slug;
    if (was && was !== v.slug) setTab(freshTab(v.slug) || 'status');
  }, [v.slug]);
  // On the board, resting on a card draws what it is tied to
  // (./board-links.ts). Its layer is its own; nothing is written to the board.
  useEffect(() => (tab === 'all' ? watchBoardLinks() : undefined), [tab]);
  // (#5164) THE HUB'S QUIET REFRESH, while one of its own places is up
  // (Hub, Needs you, the Workshop): every HUB_REFRESH_MS, and again the
  // moment the browser tab comes back to the front — the moment a stale
  // screen is most often noticed. The tick re-reads only what For you and
  // Recently live draw from (AppView.refreshHubLive's parts), the return
  // re-reads the whole board, so whatever the missed time moved catches up.
  // Nothing runs while the tab is hidden or on another page (a channel, All
  // items, the plan), and the effect cleans up after itself on every change.
  useEffect(() => {
    const isHubPlace = tab === 'status' || tab === 'needs';
    if (!v.slug || !isHubPlace || typeof document === 'undefined') return undefined;
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      if (!hostRef.current?.getClientRects().length) return;
      callAppView('refreshHubLive');
    };
    const onReturn = () => {
      if (document.visibilityState === 'visible') callAppView('refreshHubLive', { whole: true });
    };
    document.addEventListener('visibilitychange', onReturn);
    const timer = window.setInterval(tick, HUB_REFRESH_MS);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.clearInterval(timer);
    };
  }, [v.slug, tab, hostRef]);
  // ALL ITEMS IS THE BOARD BY STAGE (request 6708). It had a second pane, by
  // category, behind a "By category" / "By stage" switch in the page's bar;
  // the switch is gone, in every look, and nothing publishes another pane to
  // this store, so `group` is 'stage' (./group-mode-store.ts). The category
  // pane's own code is still below, unreached in the product.
  const group = useWorkshopGroup();
  // From 700px the pane head pins under the strip at an offset only a
  // measurement knows (`useStripInsets`), and app.css draws a band behind
  // the strip while it is pinned (QA 2026-09-24 Q7). Whether it is pinned,
  // and whether the head is, is asked at every width (`usePinnedStrip`):
  // a phone's band and head pin too (#3522), at offsets app.css knows.
  const stripSticks = useMediaFlag(WIDE_QUERY);
  useStripInsets(bar, hostRef, stripSticks);
  usePinnedStrip(bar, hostRef, tab);
  // NO PULL HOOK HERE ANY MORE (pull-to-refresh under the tabs, evan,
  // 2026-10-01). #3514's usePullGap read the kit's transform off
  // #dev-forum-scroll and published it as `--ptr-gap` on <html>, so app.css
  // could paint the gap a pull opened between the header and the band. A pull
  // no longer moves the band or opens that gap: the kit publishes the pull
  // itself (`--dev-ptr-pull` on the scroller, public/js/app-view.js) and
  // app.css slides only what is under the band by it. Nothing in this
  // component takes part, which is how it stays the only writer of its tree.
  //
  // What it does say, here, is what app.css needs to know about this page on
  // its HOSTS, one of which is that there is a band at all (see
  // `useWorkshopHostState`). The loading skeleton below has no band, no board
  // and no tab, so none of the three holds while it is up. The board is the
  // All items page read by stage, and nothing else draws one.
  useWorkshopHostState(
    hostRef,
    !v.loading,
    !v.loading && tab === 'all' && group === 'stage',
    !v.loading && tab === 'needs',
  );
  // The toolbar's props reach this root through a store, not a prop — the
  // Workshop is a separate React root from the frame that receives them. See
  // ../actions-store.ts.
  const actions = useDevActions();

  const themes = useStableThemeOrder(v.themes, sortKey);
  const themesRef = useRef<HTMLDivElement | null>(null);
  const captureThemeTops = useThemeReorderMotion(themesRef, themes);
  // The eyebrow over the theme list: the count, then whatever the grouping
  // itself has to report. Named categories only — "Not yet grouped" is a
  // holding pen, not one of them — and counted here so the label can agree
  // with itself: it read "1 themes" before, which is the kind of thing a
  // reader trusts a screen slightly less for.
  const countOfThemes = themes.filter((theme) => !theme.ungrouped).length;
  // Each fact is a whole message; the eyebrow joins them.
  const groupingNote = factsLine([
    t('project:allItems.grouping.categories', { count: countOfThemes }),
    v.meta.source === 'category' ? t('project:allItems.grouping.byCategoryForNow') : '',
    v.meta.source === 'demo' ? t('project:allItems.grouping.demo') : '',
    v.meta.pending
      ? (v.meta.pendingStage === 'placement'
        ? t('project:allItems.grouping.placing')
        : (v.meta.source === 'ai' ? t('project:allItems.grouping.redrafting') : t('project:allItems.grouping.drafting')))
      : '',
  ]);
  // Every theme starts SHUT. The first one used to open itself, on the
  // reasoning that a lander whose every theme is closed is a list of
  // headings — but a list of headings is exactly what this screen is for,
  // and opening one of them for you spends the top of the page on whichever
  // theme happened to sort first rather than on the shape of the whole board.
  const isOpen = (id: string) => !!(openThemes && openThemes[id]);
  const toggleTheme = (id: string) => {
    setOpenThemes((cur) => ({ ...(cur || {}), [id]: !(cur && cur[id]) }));
  };
  const toggleRow = (scope: string, key: string) => {
    setOpenRows((cur) => (cur[scope] === key ? { ...cur, [scope]: '' } : { ...cur, [scope]: key }));
  };

  // Clear moves the baseline to now (AppView owns the stamp and its storage,
  // and republishes): what was new is then in its week, a tap away (#2183).
  const clearSince = () => {
    if (!v.since) return;
    callAppView('_workshopClearSince', slug, v.since.through);
  };

  // #4457: A ROW OPENS ITS ITEM'S PAGE in the panel beside the list
  // (./side-panel.tsx), and a click on the row already open closes it;
  // anything else (a modified click, a middle click) is the row's own link,
  // whose address opens this Workshop with the item open too. 11 Dec 2026:
  // at every width: where there is no room beside the list, a phone
  // included, the panel stands over it (ITEM OVER THE LIST, below), since an
  // item has no page of its own any more.
  const openItem = (event: ReactMouseEvent<HTMLAnchorElement>, ref: TopicRef) => {
    const nav = (window as unknown as { NavLink?: { isNativeClick?: (e: unknown) => boolean } }).NavLink;
    if (nav?.isNativeClick?.(event)) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    setSideItem((cur) => (cur && cur.kind === ref.kind && cur.id === ref.id ? null : ref));
  };
  const closeSide = useCallback(() => setSideItem(null), []);
  const sideKey = sideItem ? `${sideItem.kind}:${sideItem.id}` : null;
  // 14 Dec 2026: All items IS the list (../list/board-list.tsx) — the board
  // by stage, and its Board/List switch, are gone. Its rows are the Homeroom
  // bot tab's own (30 Nov 2026: buttons, no links), and open their item here.
  const listView = tab === 'all' && group === 'stage';
  // A COLUMN BESIDE THE LIST WHEREVER THERE IS ROOM (10 Dec 2026,
  // ./side-room.ts). From 1180px, as always. Below it the List view takes a
  // compact List and the chat or an item's page beside it when the card has
  // the room; the Board needs the width and keeps the chat over it, and an
  // item opens as its own page there, as before.
  const sideWide = sideRoom === 'wide' || (sideRoom === 'compact' && listView);
  const openRefBeside = (ref: TopicRef): boolean => {
    setSideItem(ref);
    return true;
  };
  // 11 Dec 2026: the List has no Filters button, so AppView publishes only
  // the search and Yours there and leaves the Board's filters out of what it
  // applies. It cannot know which view is showing by itself; this reports it.
  // After the first render, so hydration is unchanged; the cleanup restores
  // Board matching when this page goes.
  useLayoutEffect(() => {
    callAppView('_setKanbanListView', listView);
    return () => callAppView('_setKanbanListView', false);
  }, [listView]);
  // The panel goes with a change of tab (it opens from the Workshop tab's
  // lists and, #4486, from All items and the bot's slots page), the project
  // and the wide window; a week's page goes with the tab and the project.
  useEffect(() => {
    setSideItem(null);
    setOpenWeek(null);
  }, [tab]);
  // #7045: A WEEK'S PAGE IS OPEN, NOT NAVIGATED TO, so it had no history
  // entry and Back from it left the Workshop for whatever place came before.
  // While one is up it owns the next Back (lib/back-stack.ts), which closes
  // it; closed any other way (its own "‹", a change of place or project),
  // the claim is handed back.
  useEffect(() => {
    if (!openWeek) return undefined;
    let backed = false;
    const release = pushDismissible(() => {
      backed = true;
      const back = weekFromEarlier.current && openWeek !== EARLIER_WEEKS && openWeek !== PRIVATE_PAGE;
      weekFromEarlier.current = false;
      setOpenWeek(back ? EARLIER_WEEKS : null);
      callAppView('closeWorkshopWeek');
      return true;
    });
    return () => { if (!backed) release(); };
  }, [openWeek]);
  // #7045: THE PANEL BESIDE THE LIST IS OPEN, NOT NAVIGATED TO, either. Its
  // item's address is written over the page's entry (AppView.
  // _followPanelAddress), so Back from it skipped the page it was opened on
  // (All items, the Workshop) for the place before. While a panel is up it
  // owns the next Back, which closes it and leaves the list where it was.
  // One item to another keeps the one claim.
  // 12 Dec 2026: AN ITEM OPENED BY ITS ADDRESS WAS NAVIGATED TO (`door`): a
  // link to a thread, from anywhere, is a history entry of its own, the one
  // the item is open on. It claims nothing, so Back from it goes back to
  // where the link was followed (All workshop threads with its conversation,
  // another project's thread) in one press, and Forward comes back to it
  // (AppView._leavePanelAddress). Back onto this Workshop's own list closes
  // it (`usernode:workshop-panel-close`, below).
  const panelUp = !!sideItem && !sideItem.door;
  useEffect(() => {
    if (!panelUp) return undefined;
    let backed = false;
    const release = pushDismissible(() => {
      backed = true;
      setSideItem(null);
      return true;
    });
    return () => { if (!backed) release(); };
  }, [panelUp]);
  // #6145: the panel is portalled to <body>, so it stayed over the next
  // screen (the bot's tab, Messages, Home). It goes when the project page is
  // hidden (app.js publishes 'app-view'), and back to the Workshop shows none.
  const pageShown = useVisibility('app-view', true);
  useEffect(() => {
    if (!pageShown) setSideItem(null);
  }, [pageShown]);
  // 12 Dec 2026: AppView stamps the item's entry as one it arrived on
  // (_followPanelAddress), so a reload of it claims no Back either.
  useEffect(() => {
    callAppView('_notePanelDoor', sideItem?.door ? v.slug : null);
  }, [sideItem, v.slug]);
  // Back or Forward onto this Workshop's own list, with an item open that
  // the address opened (AppView._leavePanelAddress): the list it was.
  useEffect(() => {
    const onClose = (event: Event) => {
      const detail = (event as CustomEvent<{ slug?: string } | null>).detail;
      if (!detail || detail.slug !== v.slug) return;
      setSideItem((cur) => (cur && cur.door ? null : cur));
    };
    window.addEventListener('usernode:workshop-panel-close', onClose);
    return () => window.removeEventListener('usernode:workshop-panel-close', onClose);
  }, [v.slug]);
  // 1 Dec 2026: the List is on screen while the shell shows the project's
  // page (the nav store's screen); it is mounted only on the Workshop's list
  // view, so its visit (../list/board-list.tsx) ends when the person goes to
  // another place, another view or another screen.
  const screen = (useStoreState(navStore) as { screen: string | null }).screen;
  const listOnScreen = pageShown && screen === 'app-view';
  // 30 Nov 2026: THE LIST'S CHAT, BESIDE IT (../list/beside-chat.tsx). With
  // nothing opened, the place beside the list holds the Homeroom bot tab's
  // chat, as the tab's column does: a new chat set to this project, or a
  // private thread of the viewer's opened from its row. A guest keeps the
  // empty box. 11 Dec 2026: a viewer whose chat is not known yet sees the
  // chat at once all the same, its new chat ready to type in (the column
  // stood white until the server said which chat it was, seconds on
  // production), and, if nothing can say, why, with Try again.
  // 4 Dec 2026: NEW CHAT NEVER LEAVES THE PROJECT. Where there is no room
  // beside the Workshop (a window under 1180px, a phone, the board's
  // columns) New chat and a private thread's row used to go to the All
  // workshop threads page, under the Communities tab. They open the same
  // chat over the Workshop now (`chatOver`): the column takes its place as it
  // does with the List put away, and its heads' list button, or Back, brings
  // the Workshop back (./list-closed.ts showWsChatOver).
  const signedIn = signedInViewer();
  const chatBeside = listView && sideWide;
  const [chatOver, setChatOver] = useState(false);
  const chatShown = (chatBeside || chatOver) && pageShown;
  const chatWanted = chatShown && signedIn;
  const { botId, failed: botFailed, retry: retryBot } = useBotChatId(chatWanted);
  const [chatAt, setChatAt] = useState<ChatAt | null>(null);
  // The root of the thread the chat column is showing (7 Dec 2026). A row
  // hands one through `chatAt`, but a thread started by New chat is known
  // only to the messages store; the column reports its root here
  // (./thread-address.ts) so an item that takes the column can leave, and
  // closing it can bring the same thread back. It is kept while an item is
  // open in the side panel.
  const chatRoot = useWorkshopChatRoot(v.slug || '');
  // A thread the address named (`/app/<slug>/workshop/thread/<id>`), kept
  // until the chat has taken it or fallen back to a new chat (../list/beside-chat.tsx).
  const [arrivedRoot, setArrivedRoot] = useState<number | null>(null);
  // ANOTHER PROJECT'S WORKSHOP IS ANOTHER CHAT (#7651). The reset keeps what
  // it did; when the project actually changed (not on the first mount, not on
  // a tab change) it also closes what the column still holds for the old
  // project in the messages store, which outlives the page state and the
  // column itself (over the Workshop, or an item in the side panel, unmounts
  // it). The column then starts a new chat set to this project.
  const chatSlugWas = useRef<string | null | undefined>(undefined);
  const botIdRef = useRef(botId);
  botIdRef.current = botId;
  useEffect(() => {
    const was = chatSlugWas.current;
    chatSlugWas.current = v.slug ?? null;
    setChatAt(null); setChatOver(false); clearWorkshopChatRoots(); setArrivedRoot(null);
    if (was === undefined || was === (v.slug ?? null)) return;
    const route = messagesSnapshot().route;
    if (route.embedded && route.host === WORKSHOP_CHAT_HOST && route.threadRootId) closeThread();
    const fresh = newThreadIn();
    if ((fresh != null && fresh === botIdRef.current) || newThreadPending(WORKSHOP_CHAT_HOST)) closeNewThread(WORKSHOP_CHAT_HOST);
  }, [v.slug, tab]);
  // CLOSING AN ITEM BRINGS THE COLUMN'S THREAD BACK (7 Dec 2026): an item took
  // the column's place, unmounting the chat, so a thread started by New chat
  // (known only by its root) is asked for again at its own address.
  const hadSideItem = useRef(false);
  useEffect(() => {
    const had = hadSideItem.current;
    hadSideItem.current = !!sideItem;
    if (had && !sideItem && chatRoot != null) {
      setChatAt({ threadRootId: chatRoot, focusMessageId: null });
    }
  }, [sideItem, chatRoot]);
  // Room beside the list again (the window widened, the List chosen): the
  // chat is beside it, and nothing stands over the Workshop.
  useEffect(() => { if (chatBeside || !pageShown) setChatOver(false); }, [chatBeside, pageShown]);
  const overUp = chatOver && !chatBeside && pageShown && signedIn;
  useEffect(() => {
    if (!overUp) return undefined;
    const leave = () => {
      setChatOver(false);
      setChatAt(null);
      noteWorkshopChatRoot(v.slug || '', null);
      setArrivedRoot(null);
      if (v.slug) restoreThreadAddress(v.slug);
      closeNewThread(WORKSHOP_CHAT_HOST);
    };
    const hide = showWsChatOver(leave);
    let backed = false;
    const release = pushDismissible(() => { backed = true; leave(); return true; });
    // 10 Dec 2026: going without Back is the page going somewhere (Open the
    // app, another place), whose address is written in this same task: the
    // claim is released as navigating, spent a task later only if nothing
    // moved (../../../lib/back-stack.ts), so it never undoes that navigation.
    return () => { hide(); if (!backed) release({ navigating: true }); };
  }, [overUp, v.slug]);
  const openThreadBeside = (rootId: number): boolean => {
    if (!signedIn) return false;
    setSideItem(null);
    closeNewThread(WORKSHOP_CHAT_HOST);
    setChatAt({ threadRootId: rootId, focusMessageId: null });
    if (!chatBeside) setChatOver(true);
    return true;
  };
  const newChatBeside = (): boolean => {
    if (!signedIn || !v.slug) return false;
    setSideItem(null);
    setChatAt(null);
    noteWorkshopChatRoot(v.slug, null);
    // The column starts a new chat set to this project whenever nothing else
    // is open in it (../list/beside-chat.tsx), so over the Workshop, or
    // before the chat is known, showing it is enough.
    if (botId) startNewThread(botId, { project: v.slug, builder: 'homeroom' });
    if (!chatBeside) setChatOver(true);
    return true;
  };
  // AN ADDRESS NAMED THIS THREAD (7 Dec 2026): the router read
  // `/app/<slug>/workshop/thread/<id>` and noted it (./thread-address.ts).
  // Signed in, the column opens it beside the list, or over the Workshop
  // where there is no room; a guest gets the Workshop as it is and the
  // Workshop's own address back. Placed after the reset above (as Open
  // editor is), so its arrival wins over the reset the same render makes.
  const threadArrival = useThreadArrival();
  useEffect(() => {
    if (!v.slug) return;
    // The route settled somewhere other than All items or the Workshop (a
    // `?ws=` place, a remembered place, another screen): forget the arrival
    // so it does not open the thread later by surprise.
    if (tab !== 'all') { dropThreadArrival(v.slug); return; }
    const rootId = takeThreadArrival(v.slug);
    if (rootId == null) return;
    if (!signedIn) { restoreThreadAddress(v.slug); return; }
    // THE ADDRESS IS THE WORKSHOP'S BEFORE THE CHAT CLAIMS BACK (7 Dec 2026):
    // the over-chat claim is pushed at /workshop and the follow rewrites it,
    // exactly as when a row opens a thread. Left at the thread address, Back
    // landed on the same arrival again and could never leave the page.
    // 10 Dec 2026: a return (Back onto the thread's entry) opens it where it
    // was read; lifted off the entry before the entry is rewritten
    // (../../messages/thread-return.ts).
    liftThreadScroll(rootId);
    restoreThreadAddress(v.slug);
    openThreadBeside(rootId);
    setArrivedRoot(rootId);
  }, [v.slug, tab, threadArrival]); // eslint-disable-line react-hooks/exhaustive-deps
  // A THREAD OPEN BESIDE THE LIST OWNS THE NEXT BACK (7 Dec 2026), as an item
  // open in the side panel does: Back closes it and puts the Workshop's own
  // address back, and the next press leaves the page. The record must sit at
  // /workshop — a New chat's first message may already have written the
  // thread's address — so the address is restored before the record is
  // pushed and the thread's address is followed after it, as a row does.
  // Moving from one thread to another keeps the one claim.
  const threadBeside = chatBeside && pageShown && signedIn && chatRoot != null;
  const chatRootRef = useRef<number | null>(null);
  chatRootRef.current = chatRoot;
  useEffect(() => {
    if (!threadBeside || !v.slug) return undefined;
    const slug = v.slug;
    let backed = false;
    restoreThreadAddress(slug);
    const release = pushDismissible(() => {
      backed = true;
      noteWorkshopChatRoot(slug, null);
      setChatAt(null);
      // Only the Workshop's own copy of the chat is closed; another page's
      // thread is never this claim's to close.
      const route = messagesSnapshot().route;
      if (route.embedded && route.host === WORKSHOP_CHAT_HOST) closeThread();
      restoreThreadAddress(slug);
      return true;
    });
    if (chatRootRef.current != null) followThreadAddress(slug, chatRootRef.current);
    // 10 Dec 2026: going without Back may be the page going somewhere (Open
    // the app) in this same task. Restoring and spending at once rewrote the
    // thread's entry and queued a Back that undid the app's address: both
    // wait a task, the restore first, and a navigation in between wins.
    return () => {
      if (backed) return;
      restoreThreadAddressSoon(slug);
      release({ navigating: true });
    };
  }, [threadBeside, v.slug]);
  // OPEN EDITOR (6 Dec 2026): the Hub's button carries a live start and lands
  // here, on the Workshop. The chat column opens at once — over the Workshop
  // where there is no room beside its list, as New chat does — and
  // ../list/beside-chat.tsx takes the carry and starts the preview. Its
  // place after the reset above means it wins over that reset.
  useEffect(() => {
    if (!signedIn || !v.slug || tab !== 'all') return;
    if (!liveStartWaiting()) return;
    newChatBeside();
  }, [v.slug, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // 1 Dec 2026: the new Workshop's head ends its first line with New chat,
  // the Homeroom bot card's own button, which the list no longer draws
  // (../list/board-list.tsx): beside the list where the chat is, else over
  // the Workshop. A guest has no chat: the Homeroom bot page's door asks
  // them to sign in.
  const openNewChatFromHead = () => {
    if (newChatBeside()) return;
    if (v.slug && typeof window !== 'undefined') window.location.hash = botNewAddress({ project: v.slug });
  };
  // The panel and a week's page go with the project.
  useEffect(() => {
    setSideItem(null);
    setOpenWeek(null);
  }, [v.slug]);
  // #6380: THE COLUMN'S "OPEN IN WORKSHOP". Beside the Homeroom bot's list a
  // request, change or decision has no Workshop row to press, so the row
  // leaves it for this one (./panel-target.ts) and the tab opens it here, in
  // the panel, as its own row would. It runs AFTER the resets above, in the
  // same commit, so a page mounting straight onto the stash is not wiped by
  // them; a page already up takes it from the event. Only when the panel can
  // be there at all — this project's page, the Workshop tab, a wide window,
  // and the page on screen — so a stash is left for the visit that shows it
  // rather than taken by one that cannot.
  useEffect(() => {
    let live = true;
    const take = () => {
      // 1 Dec 2026: the Workshop place draws All items, its List
      // (canonicalTab), so the item left for it is taken there. Before, it
      // waited for a 'workshop' tab that never came, and the column's Open
      // in Workshop landed on the List with nothing open.
      if (!v.slug || tab !== 'all' || !pageShown) return;
      const slug = v.slug;
      void takeWorkshopPanelItem(slug).then((ref) => {
        if (live && ref && slug === v.slug) setSideItem(ref);
      });
    };
    take();
    // A door followed while the page is up: taken a turn later, once the
    // router's own pass (which may mount this page afresh) is over.
    let timer = 0;
    const onTarget = (event: Event) => {
      const detail = (event as CustomEvent<{ slug?: string } | null>).detail;
      if (!detail || detail.slug !== v.slug) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(take, 0);
    };
    window.addEventListener('usernode:workshop-panel-target', onTarget);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener('usernode:workshop-panel-target', onTarget);
    };
  }, [v.slug, tab, pageShown]);
  // 7 Dec 2026: A RELOAD WITH A ROW OPEN BESIDE THE LIST. The reload's entry
  // is the page again (AppView._resumePanelAddress), and the row that was
  // open waits for this page to take it, once: the same row, so it is the
  // one lit, and its panel's Back claim and address go on as a press's do.
  // After the resets above, as the column's item is, and only where the
  // panel is drawn (`sideOpen`'s places), on screen.
  // 11 Dec 2026: AN ITEM'S ADDRESS leaves its row here the same way
  // (AppView._leaveRowForWorkshop: a link, a bell row, a card elsewhere on
  // the page), a change by its pull request's number until this resolves
  // its session; a page already up takes it from the event. At every width:
  // the panel stands over the list where there is no room beside it.
  useEffect(() => {
    let live = true;
    const take = () => {
      if (!v.slug || !pageShown) return;
      if (tab !== 'all' && tab !== 'bot') return;
      const slug = v.slug;
      const ref = callAppView('_takeResumedPanel', slug) as (TopicRef & { pr?: number; door?: boolean }) | null | undefined;
      // Nothing waiting to open: the boot step's cover over this page (an
      // item's link, public/js/app.js _bootItemOver) comes off.
      if (!ref || (ref.kind !== 'issue' && ref.kind !== 'proposal' && ref.kind !== 'gov')) { dropThreadCovers(); return; }
      const kind = ref.kind;
      const door = !!ref.door;
      const known = Number(ref.id);
      const asked = Number.isSafeInteger(known) && known > 0 ? Promise.resolve(known)
        : kind === 'proposal' && Number(ref.pr) > 0
          ? Promise.resolve(callAppView('_sessionIdForChange', Number(ref.pr))).then(Number)
          : Promise.resolve(0);
      void asked.then((id) => {
        if (live && slug === v.slug && Number.isSafeInteger(id) && id > 0) setSideItem(door ? { kind, id, door } : { kind, id });
        else dropThreadCovers();
      }, () => { dropThreadCovers(); });
      if (kind === 'proposal' && !(known > 0)) coverWhileAsked(slug, Number(ref.pr));
    };
    take();
    let timer = 0;
    const onTarget = (event: Event) => {
      const detail = (event as CustomEvent<{ slug?: string } | null>).detail;
      if (!detail || detail.slug !== v.slug) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(take, 0);
    };
    window.addEventListener('usernode:workshop-panel-target', onTarget);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener('usernode:workshop-panel-target', onTarget);
    };
  }, [v.slug, tab, pageShown]);
  // A deep link that names a row (the ?shot= captures): open its theme and
  // unfold it once, on the publish that carries it.
  const autoKey = v.autoExpand ? `${v.autoExpand.theme}:${v.autoExpand.key}` : null;
  useEffect(() => {
    if (!v.autoExpand) return;
    const { theme, key } = v.autoExpand;
    setOpenThemes((cur) => ({ ...(cur || {}), [theme]: true }));
    // `?shot=themes` names a theme and no row: the lanes are the subject, and
    // every row in them stays folded.
    if (key) setOpenRows((cur) => ({ ...cur, [theme]: key }));
  }, [autoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The legacy filler, re-run whenever the set of open entries changes —
  // see the header. `_fillKudosHosts` skips filled hosts. A layout effect,
  // so a merged card's kudos pill is in its band on the card's first frame
  // rather than popping in after it.
  // A week's presses are part of it (#3524): each one mounts rows the
  // fillers have not seen, so the count, not only which weeks, goes in.
  const openSig = Object.values(openRows).join('|');
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    callAppView('_fillKudosHosts', host);
  }, [openSig, v]);

  // The project's community record — the hero, the hub's cards and the hub
  // tab's own label all read it. Before the loading return: it is a hook.
  const community = useCommunity(v.slug || '');
  const besideRows = useOpenBeside(v.slug || '', community?.shelf, listOnScreen);
  // The ⋯'s Pin to sidebar, beside the sidebar that draws the pins.
  const sidebarRows = useSidebarRows();
  const { apps: pins } = useStoreState(pinnedAppsStore);
  // ONE HOME (#6361): the ⋯'s two Home pins read Home's own records: the
  // pinned communities (../../home/home-pins-store.ts) and the apps grid,
  // whose store repaints whenever Home.toggleAdded lands.
  const homePins = useStoreState(homePinsStore);
  useStoreState(gridStore);
  const tHome = useMessages('home');
  // The improve store is the header's own record of the app, read only once
  // it is about this project, not the one the page was last pointed at.
  // THE COMMUNITY'S COLOUR is the header's (../../header/community-tint.ts):
  // it sets `--community-tint` on the root, and the band and Open app wear
  // that property, so the page works nothing out a second time.
  const own = !!v.slug && app.slug === v.slug;
  // The votes waiting on you: the band's Needs you count, the hub's row,
  // and the Communities tab's badge and switcher (features/workshop/
  // community-scope.ts), which learn it from here while the page is up.
  //
  // #3526: LESS THE ONES YOU HAVE SWIPED PAST. `owed` is the band's number,
  // so it counts only the votes not yet seen (../../workshop/needs-seen.ts,
  // which this re-renders on). The scope is handed every vote and which ones
  // rather than this page's answer, and works the same number out itself, so
  // the tab's badge and the band cannot disagree about a vote seen elsewhere.
  useNeedsSeen();
  const owedRows = (v.queue || []).filter((row) => row.kind === 'vote');
  const owedKeys = owedRows.map(needsRowKey).filter((k): k is string => !!k);
  // A community with several apps asks for every one of theirs on its own
  // page: the others' votes are counted by the same store the sidebar reads.
  const besideApps = hasShelf(community?.shelf) && community.shelf.home === v.slug
    ? community.shelf.apps.filter((a) => !a.home).map((a) => a.slug) : [];
  const { info: known } = useStoreState(communityScopeStore);
  const owed = unseenNeeds(v.slug || '', owedRows.length, owedKeys)
    + besideApps.reduce((n, a) => n + (Number(known[a]?.needs) || 0), 0);
  const owedSig = owedKeys.join(' ');
  useEffect(() => {
    if (!v.slug || v.loading) return;
    describeCommunity(v.slug, {
      owedCount: owedRows.length,
      owed: owedKeys,
      ...(own && app.name ? { name: app.name, communityName: app.communityName || null, iconUrl: app.iconUrl, iconEmoji: app.iconEmoji, iconColor: app.iconColor } : {}),
      ...(community ? { audience: community.audience, memberCount: Number(community.member_count) || 0 } : {}),
      // An app added to a community: the tab and the sidebar are on that.
      home: homeOfAdded(community?.shelf, v.slug)?.slug,
    });
    if (hasShelf(community?.shelf)) describeApps(community.shelf.home, community.shelf.apps);
  }, [v.slug, v.loading, owedRows.length, owedSig, own, app.name, app.communityName, app.iconUrl, app.iconEmoji, app.iconColor, community]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Workshop overview's Homeroom bot line (./bot-slots.tsx), asked for
  // as the page opens so it is in hand when the overview first draws,
  // rather than inserted under its figures after (polish board #13).
  useEffect(() => { warmBotSlots(v.slug); }, [v.slug]);

  // #4417: THE PLACES TRAY (./places-tray.tsx), the list behind the merged
  // header's button, and a swipe from the left edge on a phone. It shuts when
  // the place or the project changes under it (a door, Back), and a press on
  // a place in it shuts it as a navigating close, so the Back claim it took
  // cannot undo the entry the press pushes. The close itself is the open
  // played in reverse (#5386): `trayOpen` turns false at once and everything
  // that reads it sees it closed, while `trayShown` keeps the tray mounted
  // until its slide-out has run.
  const [trayOpen, setTrayOpen] = useState(false);
  const [trayShown, setTrayShown] = useState(false);
  const trayNav = useRef(false);
  const trayId = useId();
  const placesInColumn = useMediaFlag(PLACES_COLUMN_QUERY);
  useEffect(() => { setTrayOpen(false); }, [tab, v.slug, placesInColumn]);
  useEffect(() => { if (trayOpen) setTrayShown(true); }, [trayOpen]);
  // On a phone the Hub's rows lead to the places (../../nav-drawer/nav-drawer.tsx,
  // ./hub-cards.tsx TopicsCard), and the tray is the wide window's.
  const { on: drawerOn } = useStoreState(drawerStore);
  useEdgeSwipe(!placesInColumn && !drawerOn && !trayOpen && !!v.slug && !v.loading, () => {
    trayNav.current = false;
    setTrayOpen(true);
  });
  // THE PLACE ON SHOW, for what draws or moves it from outside this page
  // (./place-store.ts): the sidebar's nested list, a merged topic's card.
  const openTabRef = useRef(openTab);
  openTabRef.current = openTab;
  const upTabRef = useRef(upTab);
  upTabRef.current = upTab;
  useEffect(() => {
    if (!v.slug) return undefined;
    const mine = v.slug;
    const undo = registerPlaceOpener(mine, (key) => {
      if (key === tabRef.current) scrollToHead(hostRef.current);
      else openTabRef.current(key);
    }, (key) => {
      if (key === tabRef.current) scrollToHead(hostRef.current);
      else upTabRef.current(key);
    });
    return () => { undo(); clearPlace(mine); };
  }, [v.slug]);
  // What waits elsewhere: the channel on screen is being read. Computed ahead
  // of the publish below so the merged header's button carries it too (#4703).
  // The Discussion is #general, as posts.
  const here = isChannelPlace(tab) || tab === 'posts'
    ? findChannel(community?.places, tab === 'posts' ? 'general' : placeHandle(tab))
    : null;
  const unreadElsewhere = Math.max(0, unreadTotal(community?.places)
    - (here && here.state === 'live' ? Math.max(0, Number(here.unread) || 0) : 0));
  // A channel is drawn while the project still loads, and the header names it
  // from that frame on: from 768px the place bar is there only while the
  // header does not (app.css), and as it went the channel moved up by 56px.
  const drawnHere = !v.loading || isChannelPlace(tab);
  useLayoutEffect(() => {
    if (v.slug && drawnHere) publishPlace(v.slug, tab, owed, unreadElsewhere, trayOpen);
  }, [v.slug, drawnHere, tab, owed, unreadElsewhere, trayOpen]);
  // #4703: the merged header's places button (place-bar.tsx HeaderPlace)
  // opens this page's tray, published here so the header need not own it.
  // It is the only places button: the place bar draws none (#6671).
  const trayToggleRef = useRef(() => {});
  trayToggleRef.current = () => { trayNav.current = false; setTrayOpen((open) => !open); };
  useEffect(() => {
    if (!v.slug) return undefined;
    const mine = v.slug;
    const undo = registerTrayToggle(mine, () => trayToggleRef.current());
    return () => { undo(); };
  }, [v.slug]);
  // The bot's slots page (?ws=bot) opens its rows beside it too.
  const sideOpen = !!sideItem && (tab === 'all' || tab === 'bot');
  // ITEM OVER THE LIST (11 Dec 2026). Where there is no room beside the list
  // (a phone, a narrower window, the board's columns), the item's panel
  // stands over the Workshop as the chat does (./list-closed.ts
  // showWsChatOver): the list is put away while it is, and its × or Back
  // (the panel's own claim, above) gives the list back.
  const itemOver = sideOpen && !sideWide && pageShown;
  useEffect(() => {
    if (!itemOver) return undefined;
    return showWsChatOver(() => setSideItem(null));
  }, [itemOver]);
  // The panel is open, over the list (whose cover is the line above's now)
  // or beside it: the boot step's cover of the page (an item's link,
  // public/js/app.js _bootItemOver) comes off. After the effect above, so
  // over the list there is no frame between the two.
  const panelShown = sideOpen && pageShown;
  useEffect(() => {
    if (panelShown) dropBootItemOver();
  }, [panelShown]);

  // The hub is drawn once, with its community record (ONE DRAW, NOT TWO,
  // ./community-card.tsx communityPending).
  //
  // POLISH BOARD #3 AND #19: WHILE IT LOADS, A PLACE IS DRAWN IN ITS OWN
  // SHAPE. The hub's is its hero, For you and Recently live (./hub-cards.tsx
  // HubSkeleton), under the page's own bar; it was the Dev board's card list.
  // A channel waits for neither the board nor the record here: it draws the
  // bar and the room's own "Loading messages…" from the first frame
  // (./project-discussion.tsx), and keeps that one state until its messages
  // are in. The other places keep the card list, which is their shape.
  const pending = v.loading || communityPending(v.slug || '');
  // The placeholder the page was opened on (window.PagePlaceholder,
  // ../../../head.html) goes in the frame the page is drawn. A thread's stays
  // until its own page is (../../thread-host/thread-host.tsx).
  useLayoutEffect(() => {
    if (!pending) (window as any).PagePlaceholder?.drop?.('hub workshop charter project-needs');
  }, [pending]);
  const channelHere = isChannelPlace(tab);
  // A topic's channel has its own waiting state, in the placeholder's shape.
  useLayoutEffect(() => {
    if (channelHere) (window as any).PagePlaceholder?.drop?.('topic');
  }, [channelHere]);
  // The Hub, or its settings, which are drawn on it.
  const hubUp = tab === 'status' || tab === 'settings';
  if (pending && (!v.slug || (!hubUp && !channelHere))) {
    return <div ref={hostRef}><CardSkeleton n={4} label={t('project:page.loading')} /></div>;
  }
  const nextUp = v.nextUp && v.nextUp.t === 'card' ? v.nextUp : null;
  const slug = v.slug || '';
  // Settings are the Hub's, for somebody who may take part here; a link to
  // them opened by anybody else is the Hub.
  const settingsUp = tab === 'settings' && !!slug && !actions.readOnly;
  const canPost = !!v.canPost;
  // #2573's start-here banner: nothing open and nothing ever shipped. (All
  // items' search no longer narrows the count, so it is not a condition:
  // #2915.) Named once because the hub's empty note is left out while it
  // is the state (15 Oct 2026): the banner says what the note said.
  //
  // NOT WHILE HOMEROOM BOT BUILDS ITS FIRST VERSION (the hub's First version
  // card). Before its description is filed as a request the board is empty
  // too, and "The first change is yours to start" told its maker to start
  // the change the bot was already making. The same goes for the hub's
  // no-items note below.
  // #6826: AND NOT WHILE "EVER SHIPPED" IS UNKNOWN. `everShipped` is null
  // while the Done list is on its way — neither true nor false — so the
  // banner needs a stated false: a busy project must not be offered its
  // first change for the moment that read takes.
  const building = !!(community && community.first_version);
  const startHere = !!(v.dashboard && v.dashboard.open === 0 && v.dashboard.everShipped === false) && !building;
  // A project nobody else is in (hubAlone): its hub leaves out the zero a
  // group's hub says, "Nothing more to vote on." (./hub-cards.tsx
  // NothingToVote). The hub is otherwise the same from a project's first
  // day (15 Oct 2026): the first week's own layout is gone.
  const alone = hubAlone(community);
  // The hub draws #general as its Discussion card where this viewer may talk in it (./hub-discussion.tsx).
  const talkHere = !!community?.channel;
  // RECENTLY LIVE IS NEVER EMPTY: before any change has gone live it is the
  // app itself (./hub-cards.tsx RecentlyLive `own`), once the app is up and
  // not while Homeroom bot still builds its first version. Not on
  // Homeroom's own page, which has no App tab.
  const firstLive = !community?.first_version || community.first_version.line === 'live';
  const ownLive = !actions.selfHosted && community && community.live_since && firstLive ? {
    name: (own && app.name) || community.name || slug,
    iconUrl: own ? app.iconUrl : null,
    iconEmoji: own ? app.iconEmoji : null,
    since: community.live_since,
  } : null;
  // N13: a change with no picture shows the project's tile on its colour.
  const recentIdent = { name: app.name || community?.name || slug, iconUrl: own ? app.iconUrl : null, iconEmoji: own ? app.iconEmoji : null };

  /* ── The place bar, the tray behind it, and on All items its back bar ──
     #4417: the four tabs are gone; the project's places are one list (Hub,
     Needs you, Workshop, then its channels: ./project-places.tsx). On a
     phone it is a tray behind the merged header's button, the bar naming
     where you are (./place-bar.tsx); on a wide window it is nested under the
     community's row in the sidebar (../../nav/rail-communities.tsx) and the
     bar is the page's title row. Under the bar, All items leads with its way back to
     the Workshop it is a page of.

     THE BAR IS THE BAND'S BOX, ON EVERY PAGE (#3651). It is what pins, and
     what the pinned pane head and its band are measured against (`setBar`).
     The back bar scrolls away under it. */
  // The page of a community's first app is the community's, named as it is:
  // the name it set for itself, else that app's.
  const calledBy = (own && app.communityName) || null;
  const projectName = calledBy || app.name || community?.name || slug;
  // 9 Dec 2026: the Workshop's List, for someone signed in: its head card
  // leads with the project (./workshop-head.tsx), Back to Hub starts its
  // controls, and the project's switch is its name rather than a pill.
  const headCard = !!(tab === 'all' && group === 'stage' && listView && slug && signedInViewer());
  // #6111: the empty board's one start action. `v.emptyNote` is set only
  // when the board itself holds nothing (never for a search or a filter),
  // so a failed load is the one case that has to be taken out again; a
  // project Homeroom bot is still building gets no second start.
  const emptyStart = v.emptyNote && !v.emptyNote.loadFailed && !building
    ? { slug, name: projectName, bot: !!(v.mine && v.mine.bot) }
    : null;
  const choosePlace = (key: TabKey) => {
    trayNav.current = true;
    setTrayOpen(false);
    if (key === tabRef.current) scrollToHead(hostRef.current);
    else openTab(key);
  };
  const band = (
    <PlaceBar
      place={tab}
      barRef={setBar}
    />
  );
  const tray = trayOpen || trayShown ? (
    <PlacesTray
      id={trayId}
      label={t('project:places.tray.name', { project: projectName })}
      onClose={() => { trayNav.current = false; setTrayOpen(false); }}
      closing={!trayOpen}
      onClosed={() => setTrayShown(false)}
      // #4703: focus returns to the button that opened the tray, the merged
      // header's, when it is connected and visible. The bar draws no button
      // of its own (#6671), so nothing else can have opened it.
      returnTo={() => {
        const header = trayButton();
        return header && header.isConnected && header.offsetParent ? header : null;
      }}
      navigating={() => trayNav.current}
    >
      <ProjectPlaces
        slug={slug}
        name={projectName}
        place={tab}
        owed={owed}
        places={community?.places}
        // #2915: not while All items is up, where the search box says so.
        filtered={!!v.meta.filtered && tab !== 'all'}
        // Its app first, as in the sidebar; Homeroom's own has none.
        app={!actions.selfHosted}
        apps={hasShelf(community?.shelf) ? community.shelf.apps : null}
        onPlace={choosePlace}
        onSwitch={(el) => {
          trayNav.current = true;
          setTrayOpen(false);
          openSwitcher('header', el);
        }}
      />
    </PlacesTray>
  ) : null;

  // What happened: the since list, filed by week (sinceWeeks), this week
  // first. A first visit has no baseline and so nothing new, but the weeks
  // and their figures are still the history, so they are drawn without the
  // card's own controls.
  // 5 Nov 2026: the whole of the project's story, your own work in it too.
  // It used to leave out your work in flight and your merges still going
  // live, because What's happening listed them; your work is the Homeroom
  // bot tab's now (the Your work card opens it), and here it is news like
  // anyone's, marked You.
  const sinceList = v.since || EMPTY_SINCE;
  // The list is the Workshop: Done lists the weeks before this one, and
  // each opens its page here.
  const weekPages = tab === 'all';
  const weeks = weekPages ? sinceWeeks(sinceList, v.dashboard ? v.dashboard.weeks : null, Date.now()) : [];
  const thisWeek = weeks.length && weeks[0].live ? weeks[0] : null;
  const pastWeeks = thisWeek ? weeks.slice(1) : weeks;
  const firstWeek = v.dashboard ? v.dashboard.firstWeek : null;
  // #4457: the week whose page is open, while it is still in the list.
  const weekUp = openWeek ? weeks.find((w) => sinceWeekStateKey(w) === openWeek) || null : null;
  const sinceRows = (v.since ? sinceList.rows : [])
    .filter((r): r is WorkCardRow => r.t === 'card' && !!r.brief);
  const openWeekPage = (key: string) => {
    setOpenWeek(key);
    // A week further back than the since-list's capped rows draws nothing on
    // its own: opening one asks AppView to page the merged history back to
    // the week (openWorkshopWeek) and publish the week's rows as they land
    // (#4717). The key finds the week whose range is fetched.
    const week = weeks.find((w) => sinceWeekStateKey(w) === key);
    if (week) callAppView('openWorkshopWeek', week.startMs, week.endMs);
    scrollToHead(hostRef.current);
  };
  const closeWeekPage = () => {
    const back = weekFromEarlier.current;
    weekFromEarlier.current = false;
    setOpenWeek(back ? EARLIER_WEEKS : null);
    callAppView('closeWorkshopWeek');
    scrollToHead(hostRef.current);
  };
  // The Workshop's two other pages (Earlier weeks, Private requests), and a week opened from Earlier weeks.
  const openFrontPage = (key: typeof EARLIER_WEEKS | typeof PRIVATE_PAGE) => {
    weekFromEarlier.current = false;
    setOpenWeek(key);
    scrollToHead(hostRef.current);
  };
  const closeFrontPage = () => {
    weekFromEarlier.current = false;
    setOpenWeek(null);
    scrollToHead(hostRef.current);
  };
  const frontPage = openWeek === EARLIER_WEEKS || openWeek === PRIVATE_PAGE ? openWeek : null;
  // Mark all seen, where the log is read now (the week's page, Earlier weeks), on a returning visit.
  const markSeen = v.since ? { any: sinceRows.length > 0, onClear: clearSince } : null;

  return (
    <div
      ref={hostRef}
      className="dev-ws"
      // 16 Dec 2026: SETTINGS ARE DRAWN ON THE HUB (./hub-settings.tsx), so
      // the page keeps the Hub's name here and app.css dresses it as the
      // Hub; `data-ws-place` is the place itself, which AppView reads.
      data-ws-tab={tab === 'settings' ? 'status' : tab}
      // #3583: whose page this is, beside which tab it is on. AppView reads
      // both when it saves the list's offset on the way out (renderDevView),
      // because by then App.currentApp already names the page coming in.
      data-ws-slug={slug || undefined}
      data-ws-place={tab}
      // #4457: an item's page is open in the panel beside the list, and the
      // list makes room for it (app.css). An attribute, not a class: the
      // host's classes are written by useWorkshopHostState.
      data-ws-side-open={sideOpen ? '' : undefined}
      // 28 Nov 2026: All items as the list. On a wide window the list keeps
      // one width whether or not an item is open beside it (app.css).
      data-ws-view={listView ? 'list' : undefined}
      data-ws-list-split={listView && sideWide ? '' : undefined}
      // 10 Dec 2026: the split in a card under 1180px, where app.css draws
      // the List compact (THE LIST BESIDE THE CHAT IN A NARROWER CARD).
      data-ws-list-compact={listView && sideRoom === 'compact' ? '' : undefined}
      // 30 Nov 2026: this page is the Workshop itself, and app.css draws
      // its head for it.
      data-ws-new={tab === 'all' ? '' : undefined}
      // 9 Dec 2026: the Workshop's List leads its head card with who this
      // is (./workshop-head.tsx), and app.css draws the page around it.
      data-ws-headcard={headCard ? '' : undefined}
    >
      {band}
      {tray}
      {/* Everything but the bar lives in here. It is what carries the
          clearance under the last card: a sticky bar overlays whatever is
          beneath it while you scroll, so the content needs a bar's worth of
          empty space at its end or the final card can never be read clear of
          it. Above 700px the bar is not sticky and overlays nothing, so
          app.css takes the clearance back off. */}
      <div className="dev-ws-tabbody">
      {hubUp && pending ? <HubSkeleton others={hubSkeletonOthers(slug)} /> : null}
      {hubUp ? (pending ? null : (
      <>
      {/* ── The banner: what it is, who it is for, who is around ──
          FIRST ON THE PAGE, under the band: the project's picture on the
          brand's sky, the tile and the name over "Public community · 266
          members", the description, this week's faces and "40 active this
          week", and one row: the main button (Open, Join or Invite) and
          the ⋯. The same banner whoever is looking, and the signed-out
          page's too. See ./community-card.tsx.

          THE ⋯ IS THE HERO'S. It is ONE node (`DevPlusMenu`,
          ../actions-row.tsx) rendered here and nowhere else on this surface,
          which is what keeps `#dev-plus-btn` / `#dev-plus-menu` unique for
          `_wirePlusMenu`; it wires itself on mount, so arriving after the
          hero's read is no problem. */}
      {/* From 768px, "‹ Home" or "‹ All communities" over the banner: a
          computer's way back to where the community was opened from, which
          a phone's header disc is (./hub-home-chip.tsx). */}
      {slug && tab === 'status' ? <HubHomeChip slug={slug} /> : null}
      {slug ? (
        <CommunityCard
          slug={slug}
          name={app.name || undefined}
          communityName={calledBy}
          iconUrl={own ? app.iconUrl : null}
          iconEmoji={own ? app.iconEmoji : null}
          canOpenApp={!actions.selfHosted}
          platform={!!actions.selfHosted}
          // #3700: Join through the invite link this page was opened from
          // opens Needs you at its first card when votes are already
          // waiting on the new member, and otherwise stays on this hub.
          onJoinedByInvite={() => { if (owesVote(v.queue)) openTab('needs'); }}
          // The banner's ⋯ (./community-card.tsx), handed what the banner
          // wants it to lead with: Invite people and Share.
          menu={(hubActs) => (
            <DevPlusMenu
              illustrationApp={actions.illustrationApp}
              selfHosted={actions.selfHosted}
              readOnly={actions.readOnly}
              inHero
              onSettings={() => openTab('settings')}
              hubActs={hubActs}
              // SEE WHAT VISITORS SEE (11 Nov 2026): a member's, on a public
              // project; the platform's own has no page for visitors.
              visitorView={!actions.selfHosted && community?.is_member && community.audience === 'open' ? { slug } : null}
              onLeave={canLeave(community) ? () => { void leaveCommunity(slug); } : null}
              appName={calledBy || community?.name || app.name || slug}
              // ONE HOME (#6361): the two Home pins, separate acts, for
              // anyone signed in. No app row on Homeroom's own community,
              // which has no app.
              homeApp={!actions.selfHosted ? {
                pinned: homeAppPinned(slug),
                onToggle: () => { void (window as any).Home?.toggleAdded?.(slug, !homeAppPinned(slug)); },
              } : null}
              homeCommunity={{
                pinned: homePins.pins.some((p) => p.slug === slug),
                onToggle: () => {
                  const name = calledBy || community?.name || app.name || slug;
                  const on = !homePins.pins.some((p) => p.slug === slug);
                  void setHomePin({
                    slug, name, iconUrl: own ? app.iconUrl || null : null, iconEmoji: own ? app.iconEmoji || null : null,
                    iconColor: null, member: !!community?.is_member,
                  }, on, {
                    pinned: tHome('home:communities.pinned', { community: name }),
                    unpinned: tHome('home:communities.unpinned', { community: name }),
                    failed: (reason: string) => tHome('home:communities.failed', { reason }),
                  });
                },
              }}
              // A member's, and only beside the sidebar (../../nav/pin-actions.ts).
              pin={sidebarRows && community?.is_member ? {
                pinned: pins.some((p: { slug: string }) => p.slug === slug),
                onToggle: () => togglePin({
                  slug,
                  name: calledBy || community?.name || app.name || slug,
                  iconUrl: own ? app.iconUrl : null,
                  iconEmoji: own ? app.iconEmoji : null,
                }),
              } : null}
            />
          )}
        />
      ) : null}
      {/* ── SETTINGS, IN PLACE OF THE HUB'S CARDS (16 Dec 2026) ──
          The ⋯'s Settings row opens them under the banner, which stays as it
          is; their ✕ brings the cards back. See ./hub-settings.tsx. */}
      {settingsUp ? (
        <HubSettings
          key={slug}
          slug={slug}
          name={community?.name || app.name || slug}
          app={actions.illustrationApp}
          data={community}
          selfHosted={actions.selfHosted}
          showsMembers={actions.showsMembers}
          canManageIllustration={!!actions.canManageIllustration}
          onClose={() => upTab('status')}
        />
      ) : (
      <>
      {/* ── First version: where Homeroom bot's build stands ──
          Under the hero while the bot builds the project from its
          description, so a new project's hub says what it is becoming and
          how far along it is, and opens the bot's chat when the bot waits on
          its maker. Its maker's shows the first look once it is drawn, with
          the way to watch it built on the App tab (21 Oct 2026; a card of its
          own after For you until then). See ./hub-cards.tsx FirstVersionCard. */}
      {slug ? (
        <FirstVersionCard slug={slug} data={community} emoji={app.iconEmoji || null} onSeePlan={() => openTab('plan')} />
      ) : null}
      {slug && community?.creator_draft && <CreatorDraftCard slug={slug} data={community} />}
      {/* ── A version's update from its original (docs/plans/versions.md) ──
          Under the hero, on a version whose original has changed and whose
          change nobody has looked at yet ("Update from Tier list", See the
          update, Not now), or once on a version that does not get its
          updates. An update already up for a vote is Needs you's, in For
          you. See ./hub-cards.tsx UpdateCard. */}
      {slug ? <UpdateCard slug={slug} data={community} /> : null}
      {/* ── What its template suggests beside it (../../shelf/hub-shelf.tsx) ── */}
      {slug ? <GoesWellCard slug={slug} shelf={community?.shelf} /> : null}
      {/* ── On a template, what it goes well with, to make beside it ── */}
      {slug && community?.goes_well_with && canMakeHere() ? (
        <section className="dev-ws-hub-section">
          <GoesWellPick template={slug} name={projectName || slug} suggested={readSuggested(community.goes_well_with)} className="dev-ws-strip shelf-suggest" />
        </section>
      ) : null}
      {/* ── Getting it going: what to change (15 Oct 2026) ──
          #2573's "What do you want to change?" for an app nobody has
          started on. It has a ✕ that closes it on this project for good
          (./hub-dismissed.ts): Suggest an improvement stays in the hero's
          ⋯. The board's empty note is left out while the start-here state
          holds, closed or not: it said what the banner says, and offered to
          import a PR. See StartHereBanner for its conditions. */}
      {startHere ? <StartHereBanner slug={slug} name={projectName} bot={!!(v.mine && v.mine.bot)} /> : null}
      {v.emptyNote && !building && !startHere ? (
        <EmptyNote
          filtered={!!v.emptyNote.filtered}
          loadFailed={v.emptyNote.loadFailed}
          start={emptyStart}
          onHub
        />
      ) : null}

      {/* ── The hub, top to bottom: for you, then what went live ──
          One column at every width, each part under its small-caps label.
          FOR YOU is one card of doors: Needs you (the first vote you owe, a
          quiet line when none is, #3408), the Workshop (6 Nov 2026: it took
          Your work's place there, and opens where what happened and every
          item are) and the Discussion (its last line, or "No messages
          yet."), each opening its place, the same from a project's first
          day. RECENTLY LIVE is the last three
          changes that went live, as pictures, and its door is the Workshop,
          where what landed since your last visit, your work in full and
          "live this week" are; before any has, it is the app itself
          (`ownLive`). No numbers or charts about how the project performs:
          who is around is the hero's faces and names. On a project nobody
          else is in, the vote line's zero is left out (`alone`). See
          ./hub-cards.tsx. */}
      {/* Somebody in this community who did not make it: hear from it?
          (the notification ask, ../../notify-ask/community-ask.tsx). */}
      {slug ? <CommunityAsk data={community} name={app.name || slug} /> : null}
      {/* ── THE HUB IN TWO COLUMNS (owner, 26 Nov 2026) ──
          Under the hero, from 1024px: a thin column of the parts, one under
          another (For you, Recently live as a list, Top contributors), and
          the DISCUSSION filling the rest: #general drawn as posts with
          replies (./hub-discussion.tsx), the whole of it at every width (it
          has no page of its own since 6 Dec 2026). Under 1024px one column,
          For you then the Discussion then the rest. With no channel this
          viewer may talk in there is no Discussion, and the column is the
          page. For you has no #general row while the Discussion is drawn
          (`discussionHere`). app.css, THE HUB IN TWO COLUMNS. */}
      {slug ? (
        <div className="dev-ws-hub-cols" data-ws-hub-cols={talkHere ? 'two' : 'one'}>
          <div className="dev-ws-hub-side">
            {/* HEARTS AND PLAYS lead the column, above For you (owner, 27 Nov
                2026): how many times the app was played or opened and how many
                accounts gave it a heart, with the heart to give one. On a
                narrow window too, where the column's parts are placed by
                `order` (app.css). See ./hub-cards.tsx PopularityCard. */}
            <PopularityCard slug={slug} name={community?.name || app.name || slug} data={community} />
            <ForYouCard
              slug={slug}
              queue={v.queue}
              unclaimed={v.dashboard ? v.dashboard.unclaimed : 0}
              mine={v.mine}
              alone={alone}
              data={community}
              canPost={canPost}
              onNeeds={() => openTab('needs')}
              onWork={() => openTab('workshop')}
              onDiscussion={openDiscussion}
              discussionHere={talkHere}
            />
            {/* CHARTER (request 7430): what the project is trying to do, as
                dapp.json's charter line, opening the Project charter page
                under the Hub. Right under For you, where the request's
                screenshot put it. See ./hub-cards.tsx CharterCard. */}
            <CharterCard data={community} onOpen={() => openTab('charter')} />
            {/* TOPICS, at every width (request 6654): each live topic's channel has
                a row here. It was the phone's alone (3 Nov 2026), a wide window
                listing them in its sidebar only. See ./hub-cards.tsx TopicsCard. */}
            <TopicsCard data={community} onOpen={(key) => openTab(key)} />
            {/* FROM ITS VERSIONS, on an original (docs/plans/versions.md): what
                its versions sent it, what went live in them lately, and how its
                last update went down. Nothing on a project nobody has made a
                version of. See ./hub-cards.tsx FromVersionsCard. */}
            <FromVersionsCard slug={slug} data={community} />
            {/* #6826: Recently live is read from the Done list. Until it lands its
                own place holds two of the board's grey cards, so the hub does not
                say a project has gone live with nothing to show. */}
            {v.mergedPending ? (
              <section className="dev-ws-hub-section" data-ws-hub-recent="">
                <div className="dev-ws-hub-sechead">
                  <SectionHeader className="px-1 pb-0 pt-2">{t('project:hub.recent.title')}</SectionHeader>
                </div>
                <CardSkeleton n={2} label={t('project:page.loading')} />
              </section>
            ) : <RecentlyLive slug={slug} rows={v.recentLive} onAll={() => { openCard('done'); openTab('workshop'); }} own={ownLive} ident={recentIdent} month={community?.activity?.shipped_month} />}
            {/* TOP CONTRIBUTORS (request 6837): who took part most, by name and a
                count in words, after Recently live. Nothing until two people
                have taken part. See ./hub-cards.tsx ContributorsCard. */}
            <ContributorsCard data={community} />
          </div>
          {talkHere ? <DiscussionCard slug={slug} name={projectName} data={community} mode="full" /> : null}
        </div>
      ) : null}
      {/* Start a new change was the hub's last line; it is New chat's, in
          the Workshop, as well as the Homeroom menu's. */}
      </>
      )}
      </>
      )) : null}

      {/* ── THE PLAN, read only, for the people who joined (#4074) ──
          A page under the Hub, opened by the First version card's "See the
          plan"; Hub stays lit. See ./plan-page.tsx. */}
      {tab === 'plan' ? (
        <PlanPage
          name={calledBy || community?.name || app.name || slug}
          data={community}
          onBack={() => upTab('status')}
          onDiscussion={openDiscussion}
        />
      ) : null}

      {/* ── THE PROJECT CHARTER (request 7430) ──
          A page under the Hub, opened by its Charter row: what the project
          is trying to do, how a change to it is decided, and the way to
          propose a new one. Hub stays lit. See ./charter-page.tsx. */}
      {tab === 'charter' && slug ? (
        <CharterPage
          slug={slug}
          name={calledBy || community?.name || app.name || slug}
          data={community}
          onBack={() => upTab('status')}
        />
      ) : null}

      {/* ── A TOPIC'S CHANNEL, whole ── (./project-discussion.tsx) */}
      {isChannelPlace(tab) && tab !== 'discussion' ? (
        <ProjectDiscussion
          slug={slug}
          name={projectName}
          data={community}
          channel={placeHandle(tab)}
          onPlace={openTab}
        />
      ) : null}

      {/* ── THE WORKSHOP TAB (After-Workshop-B; 5 Nov 2026) ──
          OVERVIEW: All items' numbers, where most of the open work is, and
          the approval rule in one line (whose See all opens All items, the
          page under this tab). YOUR WORK: one row, opening the Homeroom bot
          tab narrowed to this project. WHAT HAPPENED: this week, row by
          row, its new requests nobody has picked up ending with Build it,
          then each week before it as one row. */}
      {/* ── A WEEK'S OWN PAGE, inside the Workshop tab (#4457) ──
          This week's "All of this week", or an earlier week's row, opens it,
          with "‹ Workshop" back; the tab stays lit. See ./week-pages.tsx. */}
      {weekPages && weekUp ? (
        <WeekPage
          week={weekUp}
          fetched={v.week && v.week.startMs === weekUp.startMs
            ? {
                loading: v.week.loading,
                failed: v.week.failed,
                fresh: v.week.fresh.filter((r): r is WorkCardRow => r.t === 'card'),
                seen: v.week.seen.filter((r): r is WorkCardRow => r.t === 'card'),
              }
            : null}
          slug={slug}
          openKey={sideKey}
          onOpen={openItem}
          onBack={closeWeekPage}
          seen={markSeen}
        />
      ) : null}
      {/* ── THE WORKSHOP'S OTHER PAGES (24 Nov 2026) ── Earlier weeks (every
          week before this one) and Private requests, each with "‹ Workshop"
          back; the tab stays lit. ./week-pages.tsx, ./private-requests.tsx. */}
      {weekPages && frontPage === EARLIER_WEEKS ? (
        <EarlierWeeks
          weeks={pastWeeks}
          firstWeek={firstWeek}
          seen={markSeen}
          onBack={closeFrontPage}
          onWeek={(w) => { openWeekPage(sinceWeekStateKey(w)); weekFromEarlier.current = true; }}
        />
      ) : null}
      {weekPages && frontPage === PRIVATE_PAGE && slug ? <PrivateRequestsPage slug={slug} onBack={closeFrontPage} /> : null}

      {/* ── The item's page, beside the list (#4457) or the board (#4486) ── ./side-panel.tsx */}
      {sideOpen && sideItem ? <TopicSidePanel item={sideItem} onClose={closeSide} /> : null}
      {/* The list's own place for an item, before one is opened: where its
          page will stand, so opening one moves nothing. Portalled to <body>
          as the panel is, so it goes with the project page as the panel does
          (#6145): it stayed over the Homeroom bot tab's column otherwise. */}
      {chatShown && !(sideOpen && sideItem)
        ? (signedIn && slug ? <BesideChat botId={botId} failed={botFailed} onRetry={retryBot} slug={slug} project={slug} at={chatAt} over={!chatBeside} arrived={arrivedRoot} onArrivedSettled={() => setArrivedRoot(null)} /> : signedIn ? null : chatBeside ? <BesideEmpty /> : null)
        : null}

      {tab === 'needs' && slug ? (
        // A project's Needs you drawn by the review flow, the same one the
        // Communities tab draws. ../../review-flow/. Its back, "‹ <community>",
        // leaves the run for the community's hub, never an earlier change.
        // It reads the feed again when a change's state moves, so it lists a
        // vote when the count above (`owed`) starts to count it; `project`
        // is the name its empty line says nothing waits in.
        <ProjectReviewFlow slug={slug} onDone={() => upTab('status')} project={projectName} beside={besideApps} />
      ) : null}
      {/* WHENEVER THE TAB IS UP, not only while there is a theme to draw. This
          was `tab === 'all' && themes.length`, and the second half was #2090:
          a search that matched nothing emptied `themes`, the whole pane went
          with them, and the search box — a node of the toolbar the pane's
          head renders — was gone before it could be cleared. The pane is the
          tab; its body is what may be empty (see EmptyNote). */}
      {tab === 'bot' && slug ? (
        <BotSlotsPage
          slug={slug}
          backLabel={t('project:page.backToWorkshop')}
          onBack={() => openTab(pageParent(tab))}
          openKey={sideKey}
          onOpen={openItem}
        />
      ) : null}
      {/* This is the Workshop itself: its list (14 Dec 2026; the board that
          stood beside it is gone), and its pages, a week's, Earlier weeks and
          Private requests, take its place while one is open. */}
      {tab === 'all' && !(frontPage || weekUp) ? (
        <>
          {/* ── All items is its list (14 Dec 2026) ─────────────────────
              The grouping is a CHOICE and its control is the one this pane
              held; "By stage" and its board went with the Board/List switch,
              so All items draws the list below (../list/board-list.tsx). */}
          {/* 10 Dec 2026: the pane is the one All workshop threads draws too
              (../list/list-pane.tsx): the title line, the controls, the body. */}
          {/* #4486: ONE ROW, the page's own bar: the way up to the hub,
              the switch, then the search and the filters.
              It wraps on a narrow window and on a phone (app.css
              `.dev-ws-allbar`). The "By category" / "By stage" switch
              stood here until request 6708; the old Workshop's way back
              and the page's name, until 9 Dec 2026. */}
          <ListPane
            hero={headCard && slug ? (
              <WorkshopHeadHero
                slug={slug}
                name={projectName}
                iconUrl={own ? app.iconUrl : null}
                iconEmoji={own ? app.iconEmoji : null}
                platform={!!actions.selfHosted}
                onHub={() => upTab('status')}
              />
            ) : null}
            bar={(
              <>
                {/* This is the place itself: no way back and no name of its
                    own, the place's name being said right above it (the top
                    bar, else the place bar). 14 Dec 2026: the Board/List
                    switch is gone with the board — All items is the list. */}
                {/* 10 Dec 2026: the way up to the hub ends the title's line, over
                    these (./workshop-head.tsx). */}
                {/* The search and the filters. NOT the ⋯: that is the hub's, in
                    its hero, so the row draws none of its own. */}
                <DevActionsRow
                  illustrationApp={actions.illustrationApp}
                  selfHosted={actions.selfHosted}
                  readOnly={actions.readOnly}
                  withPlus={false}
                />
                {/* 30 Nov 2026: on the list, the way to another community's
                    list, or to every project's on the Homeroom bot tab, at
                    the far end of the filters' line (../list/list-switch.tsx). */}
                {/* (With the head card, from 768px its name is the switch and
                    app.css hides this pill; a phone keeps it.) */}
                {group === 'stage' && listView && slug && signedInViewer() ? (
                  <ListSwitch
                    slug={slug}
                    name={projectName}
                    iconUrl={own ? app.iconUrl : null}
                    iconEmoji={own ? app.iconEmoji : null}
                  />
                ) : null}
                {/* 15 Dec 2026: the head's pencil is gone from the List
                    (request 7809). Settings are the project hub's, from its ⋯. */}
                {/* 1 Dec 2026: the head is the list's one box: Board/List and the switch, then New chat at the end
                    of the same line (app.css `.dev-ws-newchat`), the search,
                    Filters and Yours on the line under it, over the cards. */}
                {group === 'stage' && listView && slug && signedInViewer() ? (
                  <NewChatLine onOpen={openNewChatFromHead} />
                ) : null}
                {/* A community with several apps: a chip for each, and All. */}
                {slug ? <AppChips slug={slug} shelf={community?.shelf} /> : null}
              </>
            )}
          >
          {/* The pane's face is painted by its two PARTS, not by the pane —
              see app.css. A fill on the pane with a second one on the sticky
              head stacked 50% on 50% and drew a lighter band across the
              controls; giving head and body the same fill on the same
              backdrop makes them the same colour by construction. */}
          {group === 'stage' ? (
            <>
              {v.emptyNote ? (
                /* #6111: an empty board's columns each say "Nothing here
                   yet"; the note above them says what to do about it. */
                <EmptyNote filtered={false} loadFailed={v.emptyNote.loadFailed} start={emptyStart} />
              ) : null}
              <div className="dev-ws-board" data-ws-stage="">
                {/* 14 Dec 2026: the same items, as one list
                    (../list/board-list.tsx). The board's columns went with
                    the Board/List switch; the list is the one view. */}
                <BoardList
                  slug={slug || ''}
                  openKey={sideKey}
                  openRef={openRefBeside}
                  openThread={openThreadBeside}
                  weeks={weeks}
                  onWeek={(w) => openWeekPage(sinceWeekStateKey(w))}
                  onEarlier={() => openFrontPage(EARLIER_WEEKS)}
                  shown={listOnScreen}
                  closeOpen={closeSide}
                  beside={besideRows}
                />
              </div>
            </>
          ) : !themes.length ? (
            /* The rows' place, under the controls that emptied it. `filtered`
               is the live filter state rather than `emptyNote`'s: that note
               is about the BOARD having no entries, and a board whose every
               open item a search has hidden still has them, so it stays null
               while the theme list is bare. The stage pane needs none of
               this — a board with no entries cannot be narrowed, so it passes
               `false` — and its columns say "No matching cards" for
               themselves. */
            <EmptyNote filtered={v.meta.filtered} loadFailed={!!(v.emptyNote && v.emptyNote.loadFailed)} start={emptyStart} />
          ) : (
          <>
          <div className="dev-ws-sort">
            {groupingNote ? <span className="dev-ws-eyebrow">{groupingNote}</span> : null}
            <div className="dev-ws-sort-opts" role="group" aria-label={t('project:allItems.sort.label')}>
              {SORTS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="dev-ws-chip"
                  aria-pressed={sortKey === s.key}
                  onClick={() => { if (s.key !== sortKey) captureThemeTops(); setSortKey(s.key); }}
                >
                  {t(s.label)}
                </button>
              ))}
            </div>
          </div>
          {/* #4417: TOPICS, THEN OTHER CATEGORIES. A project's topics are the
              categories its members set, each with a channel, so they lead
              under a heading of their own, in dapp.json's order; whatever
              else the board is grouped into follows under its own. A project
              with no topics draws its categories as it always did, with no
              heading at all. */}
          <div className="dev-ws-themes" ref={themesRef}>
            {themes.some((theme) => theme.topic) ? (
              <SectionHeader className="pt-3" data-ws-themes-head="topics">{t('project:allItems.themes.topics')}</SectionHeader>
            ) : null}
            {themes.map((theme, i) => (
              <Fragment key={theme.id}>
                {themes.some((x) => x.topic) && !theme.topic && (i === 0 || themes[i - 1].topic) ? (
                  <SectionHeader className="pt-3" data-ws-themes-head="other">{t('project:allItems.themes.other')}</SectionHeader>
                ) : null}
                <ThemeCard
                  theme={theme}
                  slug={slug}
                  open={isOpen(theme.id)}
                  onToggle={() => toggleTheme(theme.id)}
                  openKey={sideKey}
                  onOpen={openItem}
                  onChannel={openTab}
                />
              </Fragment>
            ))}
          </div>
          {/* Four honest states for the fallback, because the first cut said
              "once an AI model is available" while the model was mid-draft —
              and, on the model's grouping, when it was drafted and how much
              of the board it holds. */}
          <div className="dev-ws-foot-note">
            {v.meta.source === 'ai'
              ? aiFootnote(v.meta, !!(v.dashboard && (v.dashboard.cards || v.dashboard.summary)))
              : v.meta.source === 'demo'
                ? t('project:allItems.categories.demo')
                : v.meta.pending
                  ? t('project:allItems.categories.beingDrafted')
                  : v.meta.lastError
                    ? t('project:allItems.categories.draftFailed', { error: v.meta.lastError })
                    : t('project:allItems.categories.noModel')}
          </div>
          </>
          )}
          </ListPane>
        </>
      ) : null}


      </div>
    </div>
  );
}
