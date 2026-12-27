/**
 * #platform-tabs — the shell's five places, as a permanent bar.
 *
 * ── What this replaces ────────────────────────────────────────────────
 *
 * Nothing, structurally: it is new markup. What it replaces is a JOB the app
 * chip's menu was doing badly. That menu holds two unlike lists — the app's
 * own options (Workshop, discussion, feedback, terminal) and the platform's
 * places (Home, Discover, Challenges, Messages, Profile, Wallet, Validator,
 * Settings, Admin) — and #1443's charter put them together on the reasoning
 * that one control should name where you are and list everywhere you can go.
 *
 * Every host this shell is modelled on splits those two lists. WeChat,
 * Telegram, Discord, Slack and Teams all give a mini-app a flat menu of its
 * own options behind one button, AND keep a permanent bar of the host's
 * sections underneath; the menu's deeper rows link OUT to those sections,
 * filtered to the app you were in. This shell had the menu and no bar, so
 * there was nowhere to link out TO, and the platform's places sat in the
 * app's menu because there was no other list to put them in.
 *
 * This is that bar. The chip's menu becomes the app's menu in the same
 * change (see ../header/), and the rows that move here leave it.
 *
 * ── Why it is fixed, and not the last flex item in the body column ────
 *
 * The body is a 100dvh flex column, so a `flex: none` child at its end would
 * pin to the bottom of the screen — on the routes where that column is the
 * scroller. `html[data-browser-scroller]` is the routes where it is not: the
 * DOCUMENT scrolls there so browser toolbars can follow it (#1518), body
 * height goes `auto`, and a flex child at the end scrolls away with the page.
 * A tab bar that leaves the screen when you scroll is not a tab bar.
 *
 * So it is `position: fixed`, which is what public/css/app.css's
 * `.dev-ws-tabs` settled on for the same reason after `sticky` failed on a
 * real iOS PWA three times. Nothing in this element's ancestor chain
 * establishes a containing block — it is a direct child of <body>, above the
 * dialogs and outside every `backdrop-filter` wrapper in the shell — so it
 * needs no portal the way the Workshop's bar does.
 *
 * The space it covers is reserved in CSS, keyed off this element's own
 * `hidden` class (`body:has(#platform-tabs:not(.hidden))`), so the screens
 * reserve it exactly when it is there and nothing has to publish a second
 * fact for them to read. app.css carries that arithmetic and the reasoning.
 *
 * ── The two facts it reads, from two different stores ─────────────────
 *
 * WHETHER the bar is there comes from ../../lib/visibility-store.ts, with
 * the rest of the shell's chrome: `App.setChromeless()` and
 * `App._showOnlyScreen()` publish it, and it may be published BEFORE this
 * bundle has evaluated (public/js/app.js is a classic script and the React
 * entry is a deferred module), which the visibility store is the one that
 * survives.
 *
 * WHICH TAB is lit comes from ./nav-store.js through the bridge, like the
 * header title and the back button beside it, and so does WHOSE NAME the
 * fifth tab carries (#2760). Nothing writes either before hydration, so both
 * can be rendered directly.
 *
 * The visibility lands as `useHiddenClass` rather than a rendered
 * `className`, for the reason ../header/platform-header.tsx gives: this is
 * chrome, `PlatformUI` writes classes onto the shell's bars at runtime, and
 * a React-rendered class attribute would drop whatever the kit put there on
 * the next render. The class string below is a constant prop.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../lib/reduced-motion';

import {
  ChatIcon,
  CogIcon,
  HomeIcon,
  UserGroupIcon,
  UserIcon,
} from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { t as translate } from '../../lib/i18n/runtime';
import { useClassToggle, useHiddenClass } from '../../lib/legacy-dom';
import { capCount } from '../../lib/count-cap';
import { useStoreState } from '../../lib/use-store-state';
import { useVisibility } from '../../lib/visibility-store';
import {
  communityScopeStore, goToCommunity, hydrateCommunityScope, openCommunitiesPage, warmCommunities,
} from '../workshop/community-scope';
import { CommunitySwitcher } from '../workshop/community-switcher';
import { pressLitTab } from '../workshop/tab-ladder';
import { navStore } from './nav-store.js';
import { runningAppStore } from './parked-store.js';
import { SideApps } from './side-apps';
import { RailCommunities, useRailCommunities } from './rail-communities';
import { RailPinned } from './rail-pinned';
import { RAIL_SCROLL_CLASS, RailScroll } from './rail-scroll';
import { useSidebarRows } from './sidebar-rows';
import { clearPeekTimer, clearPeekTimerByMouse, enterPeekByMouse, leavePeekByMouse } from './rail-peek';
import { followDisplaySize } from './rail-auto';
import { drawnLitTab, drawnRailFolded, drawnSettingsLit } from '../../lib/boot-chrome';
import { schedulePress, type PendingPress } from './tab-press';

/**
 * The tabs, in the DESKTOP SIDEBAR's order: the markup is that order.
 *
 * WHY THESE, and why in this order: Home is the launcher, Communities is
 * the ones you are in (and, under it, All workshop threads, your work with
 * Homeroom bot across every project), Messages is the people and agents you
 * talk to, and You is your own account. Challenges, Settings, Wallet,
 * Validator and Admin are all reached from You, which is why four is enough
 * on a phone.
 *
 * TWO ORDERS, ONE MARKUP (Evan, 29 Oct 2026). The markup is Home, Messages,
 * Communities, You (the desktop sidebar's order then); app.css lays the
 * cells out with `order` ("TWO ORDERS, ONE MARKUP" there).
 *
 * ONE ORDER NOW (phone review #81, 23 Nov 2026): the sidebar is laid out by
 * the same `order` as the phone's bar, so turning a phone (an iPhone Duo's
 * cover, upright and sideways) never moves a tab. Since 1 Dec 2026 that
 * order is Home · Communities · Messages · You, then on the sidebar Recents
 * and you: the Homeroom bot tab, third, left both bars (TABS below). The
 * markup keeps its order for the declared checks; useTabReadingOrder gives
 * the drawn one to screen readers and the Tab key.
 *
 * THE COMMUNITIES TAB IS BACK (18 Nov 2026). One Home (#6361) had drawn it
 * on neither bar and kept your communities on Home, as Pinned communities.
 * It is a tab again, under Messages on the sidebar and next to Home on the
 * phone's bar, and its page (`#communities`, ../communities/) lists the
 * communities you pinned and the others you are in; Home no longer does.
 * Its key is still `workshop`: the declared checks select on
 * `#platform-tab-workshop`, while the words a person sees are Communities
 * and `#communities` (AGENTS.md, "Communities own projects"). It is lit on
 * its page and on a community's own page. Inside a project, "Workshop" is
 * the build tab beside its hub, the one place that word is shown.
 *
 * Discover was a compass tab until One Home (#6361) retired its screen:
 * Home's Communities to join is the directory now.
 */
// `label` is a message id (frontend/locales/en/core.json), read when the bar
// renders so the words follow the language on screen.
const TABS = [
  {
    key: 'home' as const,
    label: 'core:tabs.home',
    // A REAL PATH, not a fragment, and that is deliberate: Home is the only
    // one of the five that is a document address rather than a hash route,
    // so a cmd-click on it opens the launcher in a new tab the way the app
    // menu's Home row already does. The click handler below is what makes a
    // PLAIN click stay in this document.
    href: '/',
    Icon: HomeIcon,
  },
  // THE HOMEROOM BOT TAB LEFT THE BARS (1 Dec 2026). #6019 had given the
  // bot's chat a tab of its own; its page is All workshop threads now
  // (`#workshop`, ../ai/), every thread you are in across projects,
  // reached from the Communities page's All communities card and the
  // Workshop switcher's All projects. It lights Communities, which carries
  // its unread count. `#platform-tab-ai` is retired
  // (tests/shell-id-inventory.test.js RETIRED_IDS).
  { key: 'messages' as const, label: 'core:tabs.messages', href: '#messages', Icon: ChatIcon },
  { key: 'workshop' as const, label: 'core:tabs.communities', href: '#communities', Icon: UserGroupIcon },
  // "You", signed in or not (N7 of the 19 Oct polish board); the accessible
  // name adds whose account it is — see tabLabel below.
  { key: 'me' as const, label: 'core:tabs.me', href: '#profile', Icon: UserIcon },
];

/**
 * What a tab says, and what it is called (#2760).
 *
 * The fifth tab is the reader's own account, and "Me" was a word standing in
 * for a name the shell already has. So once somebody is signed in it carries
 * their USERNAME, on the phone's bar and the desktop rail alike — the owner
 * asked for both — the way the account row at the foot of Slack's, Discord's
 * and Linear's sidebars names you rather than a pronoun.
 *
 * "Me" STAYS THE PRERENDER. The document is built in Node with no session, so
 * the shipped markup can only say "Me", and a first client render that said
 * anything else would be React #418 on every route. `viewer` is null in the
 * nav store's INITIAL and is published from App.enterAuthed, which runs after
 * hydration, so the name arrives as an update — exactly how the lit tab does.
 *
 * THE ACCESSIBLE NAME KEEPS SAYING WHAT THE TAB IS. A bare username among
 * Home, Discover, Communities and Messages would be read out as a person rather
 * than a place, so the label names both, and it starts with the visible text
 * so a voice command that says what is on screen still finds it.
 *
 * …AND THE TAB SAYS "You" NOW (N7 of the 19 Oct 2026 polish board; the owner
 * agreed). A username is up to 32 characters, and in a fifth of a phone's
 * width a long one was cut to "newbie_t1…", the only label on the bar that
 * did not fit. "You" is the account's place, as Home and Messages are
 * places; it is the prerender too, so the name arriving changes no text on
 * screen, and the accessible name still says whose it is.
 */
export function tabLabel(
  key: string,
  label: string,
  viewer: string | null,
): { text: string; ariaLabel: string | undefined } {
  if (key === 'me' && viewer) return { text: label, ariaLabel: translate('core:tabs.meNamed', { username: viewer }) };
  return { text: label, ariaLabel: undefined };
}

/**
 * The Communities tab's accessible name (#3709, #5040).
 *
 * THE WORD IS "Communities" AND THE GLYPH IS THE PEOPLE, WHEREVER YOU ARE.
 * The tab once took the community it was on as its face, and named it
 * ("Communities, on Recipe Box"); it is a plain door to its page now (18 Nov
 * 2026), so the anchor's text is its name, as the prerender ships it. Only
 * the blue number adds to it: said in words after the tab's own word, which
 * comes first so a voice command that says what is on screen still finds it.
 */
export function communitiesAriaLabel(votes = 0): string | undefined {
  return votes > 0 ? translate('core:tabs.communitiesVotes', { count: votes }) : undefined;
}

/**
 * Home's plain click, routed in place.
 *
 * Copied in shape from `#switcher-row-home` in
 * ../app-context/app-context-sheet.tsx: let NavLink decide whether this was
 * a modified click (cmd/ctrl/middle/shift — "open it in a new tab", which
 * the href already does correctly), and otherwise stop the navigation and
 * hand it to the router. Without the guard a cmd-click both opened a tab
 * AND navigated this one.
 */
function onHomeClick(event: React.MouseEvent<HTMLAnchorElement>): void {
  const nav = (window as unknown as { NavLink?: { isNativeClick?: (e: unknown) => boolean } }).NavLink;
  if (nav?.isNativeClick?.(event)) return;
  event.preventDefault();
  // `viaTab`: a press on a tab swaps like one, even out of an app's Workshop,
  // where navigateHome otherwise shrinks the page into the app's tile (#2881).
  (window as unknown as { App?: { navigateHome?: (opts?: { viaTab?: boolean }) => void } })
    .App?.navigateHome?.({ viaTab: true });
}

/**
 * The Communities tab's plain click: its page, `#communities`.
 *
 * The tab is a plain door at every width since it came back (18 Nov 2026):
 * the page lists every community you are in, so there is nothing to resume.
 * It used to reopen the Workshop view you left (#2776) and, on a phone, open
 * the drawer's list (#5581); both went with the list that was the drawer's.
 * A modified click is left alone, as Home's is.
 */
function onWorkshopClick(event: React.MouseEvent<HTMLAnchorElement>): void {
  const nav = (window as unknown as { NavLink?: { isNativeClick?: (e: unknown) => boolean } }).NavLink;
  if (nav?.isNativeClick?.(event)) return;
  event.preventDefault();
  openCommunitiesPage();
}

/**
 * Every vote waiting on you (../workshop/community-scope.ts `badgeNeeds`,
 * which leaves an unchosen community's out), on the Communities tab, in the
 * accent, because it asks for you. Only above zero, and never in the
 * prerender (the store starts empty). While it shows, app.css hides the
 * quiet unread-channels count beside it: one number per glyph. A look whose
 * Home already says it with the Needs you card draws neither (app.css).
 */
function VotesBadge({ count }: { count: number }) {
  const t = useMessages();
  if (!(count > 0)) return null;
  return (
    <span className="platform-tab-votes" aria-label={t('core:tabs.votesWaiting', { count })}>
      {capCount(count)}
    </span>
  );
}

/**
 * The Messages tab's count — ALWAYS IN THE MARKUP, hidden until it has one.
 *
 * It renders unconditionally for the reason #notifications-badge in the
 * header does: the element is part of the shell's structural inventory
 * (tests/baselines/shell-markup.json), and an id that appears only once some
 * data has arrived is an id no declared check can select on a cold document.
 * The `hidden` class is therefore a CONSTANT in the class string — React
 * writes the attribute once at hydration and never again — and the toggle
 * goes through useHiddenClass, the same seam the shell uses everywhere a
 * class has to change without React owning it.
 *
 * The TEXT is React's, and it is empty at zero, so the prerender and the
 * first client render agree on an empty hidden span.
 */
function TabBadge({ count, id = 'platform-tabs-badge', label, title }: {
  count: number;
  id?: string;
  /** The accessible name, already in the language on screen. */
  label: string;
  /**
   * What the number counts, shown as a tooltip on the number itself (#6194).
   * Only above zero, as the badge is: at zero it is hidden and the prerender
   * (count 0) ships no title, so the first client render still agrees.
   */
  title?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useHiddenClass(ref, count <= 0);
  return (
    <span
      ref={ref}
      id={id}
      className="platform-tab-badge hidden"
      aria-label={label}
      title={count > 0 ? title : undefined}
    >
      {count > 0 ? capCount(count) : ''}
    </span>
  );
}

/**
 * The rail, peeked back over a folded rail (#2718, #2764, desktop only).
 *
 * ── Where it comes from now ───────────────────────────────────────────
 *
 * It began as the rail peeked back over an OPEN APP: on a laptop the pointer
 * is at the left edge half the time, so the rail came back on hover there.
 * That is exactly why it was taken away over a running app (#3138) — an app's
 * own menus, lists and scrollbars put the pointer at the left edge all the
 * time, and the rail kept landing on top of what the reader was using. Inside
 * an app the way out is the header's ✕, as on a phone.
 *
 * What remains is the FOLDED rail on a platform screen: hovering the window's
 * edge (the hot zone below) or #sidebar-toggle fades it in over the page, and
 * going anywhere from it is an ordinary tab press. Slack's collapsed rail and
 * a desktop OS's auto-hiding dock are the same move.
 *
 * ── Why the peek is its own fact ──────────────────────────────────────
 *
 * It is NOT the bar's visibility. A folded rail is still the route's rail,
 * and the peek is a temporary overlay ON TOP of that — the screens reserve no
 * band while it is up, and the page stays full width. That is why it is a
 * separate field and why the CSS that reserves the band excludes a peeking
 * bar explicitly: a rail that reserved 224px on the way in would reflow the
 * page under the pointer.
 *
 * ── The grace period, and what it is for ──────────────────────────────
 *
 * The pointer has to cross a gap to get from the hot zone onto the rail, and
 * on the way back out it crosses the same gap. ./rail-peek.ts holds the delay
 * that covers it — as module state now, because #sidebar-toggle is a second
 * way in (#2764) and the toggle's leave and this bar's enter must share one
 * timer. It is cancelled on unmount so a screen swap cannot land a timer on a
 * bar that has since become the real one.
 */
function useRailPeek(peek: boolean) {
  useEffect(() => clearPeekTimer, []);
  return { enter: enterPeekByMouse, leave: peek ? leavePeekByMouse : clearPeekTimerByMouse };
}

/**
 * The lit tab's marker on the phone's bar (#2824): a blue pill behind the
 * tab you are on that SLIDES to the next one, borrowed from the Workshop's
 * own tab strip (`useTabMarker` in ../dev-board/workshop/workshop.tsx, and
 * `.dev-ws-tab-marker` in app.css). Colour alone was the only mark the bar
 * had, and at 11px on a phone that is easy to miss.
 *
 * THE SAME THREE RULES as the Workshop's, for the same reasons:
 *   - `null` until the first measurement, so the prerender and the first
 *     client render agree on a bare, unstyled span (nothing is lit until the
 *     router has spoken — see the hydration test in tests/nav-tab-bar.test.js);
 *   - only a SELECTION CHANGE slides. The first placement, and a re-measure
 *     of the tab you are already on (a rotation, the bar coming back from
 *     hidden, a desktop window narrowed to a phone), land instantly;
 *   - unchanged geometry keeps the previous box, so the ResizeObserver's
 *     delivery on `observe()` cannot cancel a slide that is still running.
 *
 * One addition: with nothing lit (the tab is `null`) the box goes back to
 * null and the marker hides, so the next tab to light lands rather than
 * sliding in from wherever the last one was.
 *
 * THE BOX HUGS THE TAB'S GLYPH AND LABEL, not the tab. The tab is the full
 * 56px cell edge to edge, which is right for the thumb and wrong for the
 * pill: a pill inset 4px from the cell was sized by the bar's width divided
 * by five, so a long label ("Workshop", "Messages") met its edges with a
 * pixel to spare and a short one ("Home") floated in a wide lozenge. The
 * pill is now what it holds plus the same padding on every tab — 5px over
 * the glyph, 8px either side, 3px under the label — with a floor so a
 * three-letter label still gets a pill rather than a capsule, and the tab
 * under it keeps the whole cell as its target. A look can ask for another
 * fit (markerFit): the standard look's phone bar takes the lit tab's own box
 * (tabBoxFor), and its sidebar the lit row's (railLitRow, railBoxFor), where
 * the marker is the sun that slides from row to row. Elsewhere the desktop
 * rail's rows carry a fill of their own, and app.css hides the marker there.
 */
interface TabMarkerBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The lit row's own corner, on the sidebar, whose rows round theirs differently (tabs 12px, places 8px). */
  r?: number;
  /**
   * How much of the pill the sidebar's scrolling middle hides, at its top
   * and its foot (./rail-scroll.tsx): a lit row scrolled half out of it is
   * cut at its edge, as the row is. Absent when nothing is hidden.
   */
  clip?: { top: number; bottom: number };
  slide: boolean;
}

/** The fallback when the tab's contents cannot be measured: the cell, inset. */
const MARKER_INSET = 4;
/** The pill's padding around the glyph and label, and its narrowest width. */
const MARKER_PAD = { top: 5, x: 8, bottom: 3 } as const;
const MARKER_MIN_W = 58;

/** A box relative to the tab it sits in, as getBoundingClientRect deltas. */
export type ContentRect = { left: number; top: number; width: number; height: number };

/**
 * The marker's box on the bar. `content` is the union of the tab's glyph and
 * label relative to the tab; without one (not measurable, or nothing laid
 * out inside) the box falls back to the cell inset 4px, the old geometry.
 * Integers, so a re-measure that lands on the same pixel keeps the previous
 * box (useTabMarker compares them) rather than restarting a slide.
 *
 * `inCell`: the pill keeps to its cell's width, inset 4px a side, and hugs
 * the contents only up and down. That is the bar stood up in an iPhone
 * Duo's side strip (../../lib/side-strip.ts), a 64px column whose cells are
 * the pill's whole width: sized by its label there, the pill ran past the
 * column's sides ("Communities" made it 71px).
 */
export function markerBoxFor(
  el: { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number },
  content?: ContentRect | null,
  inCell = false,
): Omit<TabMarkerBox, 'slide'> | null {
  // A bar that is not laid out (hidden, or the keyboard is up) has nothing to
  // say about where the tab is; keep the last box rather than collapse it.
  if (!(el.offsetWidth > 0) || !(el.offsetHeight > 0)) return null;
  if (!content || !(content.width > 0) || !(content.height > 0)) {
    return {
      x: el.offsetLeft + MARKER_INSET,
      y: el.offsetTop + MARKER_INSET,
      w: Math.max(0, el.offsetWidth - MARKER_INSET * 2),
      h: Math.max(0, el.offsetHeight - MARKER_INSET * 2),
    };
  }
  const h = Math.round(content.height + MARKER_PAD.top + MARKER_PAD.bottom);
  const y = Math.round(el.offsetTop + content.top - MARKER_PAD.top);
  if (inCell) {
    return {
      x: el.offsetLeft + MARKER_INSET,
      y,
      w: Math.max(0, el.offsetWidth - MARKER_INSET * 2),
      h,
    };
  }
  const w = Math.round(Math.max(MARKER_MIN_W, content.width + MARKER_PAD.x * 2));
  const centre = el.offsetLeft + content.left + content.width / 2;
  return {
    x: Math.round(centre - w / 2),
    y,
    w,
    h,
  };
}

/**
 * THE PILL IS THE TAB (one look, 25 Nov 2026). Where the look sizes each tab
 * to its own label and keeps it a step clear of the bar's edges and of its
 * neighbours (the standard look's phone bar, app.css "ONE PILL, NOT TWO"),
 * the tab's own box already is the pill people agreed on, so the marker takes
 * it exactly: the yellow slides from one tab's box to the next and lands where
 * the tab's own fill used to be, with today's spacing. The look says so with
 * `--platform-tabs-marker-fit: tab` on the bar; anywhere else the marker hugs
 * the glyph and label as markerBoxFor measures it. Integers, as markerBoxFor's.
 */
export function tabBoxFor(
  el: { offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number },
): Omit<TabMarkerBox, 'slide'> | null {
  if (!(el.offsetWidth > 0) || !(el.offsetHeight > 0)) return null;
  return {
    x: Math.round(el.offsetLeft),
    y: Math.round(el.offsetTop),
    w: Math.round(el.offsetWidth),
    h: Math.round(el.offsetHeight),
  };
}

/**
 * How the look asks the marker to fit, from `--platform-tabs-marker-fit` on
 * the bar: `tab` (the phone's bar: the lit tab's own box, tabBoxFor), `row`
 * (the sidebar: the lit row, railLitRow and railBoxFor), or '' (hug the
 * glyph and label, markerBoxFor).
 */
export function markerFit(bar: Element | null): '' | 'tab' | 'row' {
  if (!bar || typeof getComputedStyle !== 'function') return '';
  try {
    const fit = getComputedStyle(bar).getPropertyValue('--platform-tabs-marker-fit').trim();
    return fit === 'tab' || fit === 'row' ? fit : '';
  } catch {
    return '';
  }
}

/**
 * THE SIDEBAR'S SUN SLIDES TOO (one look, 25 Nov 2026). From 768px the bar
 * is the sidebar of rows, and the row you are on was its own sun fill, which
 * jumped. Where the look asks for it (`--platform-tabs-marker-fit: row`) the
 * marker is that fill instead and slides from row to row, as the phone's does.
 *
 * WHICH ROW IS LIT is what app.css draws lit, which is not every row that
 * says `aria-current`: Settings over You's row ("ON SETTINGS, SETTINGS IS
 * LIT, NOT YOU"), a community's place over the community's row and the
 * Communities tab ("THE PARENT ROW GIVES ITS FILL TO THE ROW LIT UNDER IT"),
 * a community's own row over the tab ("ON A COMMUNITY'S PAGE ITS OWN ROW IS
 * LIT, NOT COMMUNITIES"), then the tab. Only a row that is laid out counts:
 * folded to its strip the sidebar draws no places. Null: nothing is lit.
 *
 * ON THE WAY FROM ONE COMMUNITY TO ANOTHER the place you left stays lit
 * inside its part while that part shuts, and the new community's place
 * lights only once its page has drawn (measured: 690ms after the press, the
 * parts done by 450). A row in a shutting part is leaving, so it is not the
 * lit one; until a place lights, the community you went to is, its open row,
 * which app.css draws at rest: the pill goes there at once and on to the
 * place when it lights.
 */
const RAIL_LIT = [
  '.platform-rail-settings[aria-current="page"]',
  ':is(.dev-ws-place, .platform-rail-sub)[aria-current="page"]',
  '.platform-rail-community:not([data-rail-open])[aria-current="page"]',
  '.platform-rail-community[data-rail-open][aria-current="page"]',
  '.platform-tab[aria-current="page"]',
] as const;

/** How long the sidebar may show no lit row before the pill goes (measureRail): about 400ms, in frames. */
const RAIL_UNLIT_FRAMES = 24;

export function railLitRow(bar: Element): HTMLElement | null {
  const communityLit = !!bar.querySelector('.platform-rail-community[aria-current="page"]');
  for (const selector of RAIL_LIT) {
    for (const el of Array.from(bar.querySelectorAll<HTMLElement>(selector))) {
      if (el.getClientRects().length === 0) continue;
      if (el.closest('.platform-rail-nest[data-nest="closing"]')) continue;
      if (communityLit && el.id === 'platform-tab-workshop') continue;
      return el;
    }
  }
  return null;
}

/**
 * The lit row's box in the sidebar's own (scrolled) content, where the
 * marker is laid out: offsets, so a row's own entrance (a nested place fades
 * in from 4px up) does not move it. A community's places open and shut with
 * an animation of their height (./rail-nest.tsx, NEST_MS), so a row under
 * one that is moving is not yet where it will rest: the box is where it WILL
 * be, each moving part above it taken at the height it is heading for (its
 * rows' height, or nothing as it shuts). The pill and the parts run for the
 * same time, so it lands as they settle.
 */
export function railBoxFor(el: HTMLElement, bar: HTMLElement): Omit<TabMarkerBox, 'slide'> | null {
  if (!(el.offsetWidth > 0) || !(el.offsetHeight > 0)) return null;
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  // THE MIDDLE SCROLLS (./rail-scroll.tsx, 10 Dec 2026). A row in it is
  // offset within the middle's content, which moves by its scrollTop; the
  // pill is laid out in the bar's, so the scroll comes off, and the part of
  // the row the middle hides is cut from the pill (`clip`).
  const middle = el.closest<HTMLElement>(`.${RAIL_SCROLL_CLASS}`);
  while (node && node !== bar) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
    if (node && node !== bar && node === middle) {
      x -= node.scrollLeft;
      y -= node.scrollTop;
    }
  }
  if (node !== bar) return null;
  // You and Settings stand at the sidebar's foot, under the space that takes
  // up what the rows leave, so a part opening or shutting above them does not
  // move them. They rest 8px from the column's bottom edge, more only where
  // a home indicator inset is reported (app.css, #7634).
  const atFoot = el.matches('#platform-tab-me, #platform-rail-settings');
  for (const part of atFoot ? [] : Array.from(bar.querySelectorAll<HTMLElement>('.platform-rail-nest'))) {
    if (part.contains(el)) continue;
    // Only the parts above the row move it, and a part inside another moves with it.
    if (!(part.compareDocumentPosition(el) & 4)) continue;
    const outer = part.parentElement?.closest('.platform-rail-nest');
    if (outer && !outer.contains(el)) continue;
    const inner = part.firstElementChild as HTMLElement | null;
    const settled = part.getAttribute('data-nest') === 'closing' ? 0 : (inner ? inner.scrollHeight : part.offsetHeight);
    y += settled - part.offsetHeight;
  }
  const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const box = { x: Math.round(x), y: Math.round(y), w: Math.round(el.offsetWidth), h: Math.round(el.offsetHeight), r: Math.round(r) };
  const clip = middle && bar.contains(middle) ? railClip(box, middle.offsetTop, middle.clientHeight) : null;
  return clip ? { ...box, clip } : box;
}

/**
 * How much of a pill at `box` (the bar's content offsets) the scrolling
 * middle hides when its visible band starts at `bandTop` and is `bandH`
 * tall: null when none is. Pure.
 */
export function railClip(box: { y: number; h: number }, bandTop: number, bandH: number): { top: number; bottom: number } | null {
  const top = Math.max(0, Math.min(box.h, Math.round(bandTop - box.y)));
  const bottom = Math.max(0, Math.min(box.h, Math.round(box.y + box.h - (bandTop + bandH))));
  return top || bottom ? { top, bottom } : null;
}

/**
 * The union of a tab's glyph and label, relative to the tab. Null when
 * either is missing or not laid out, which sends markerBoxFor to its
 * fallback.
 */
export function tabContentRect(tab: HTMLElement): ContentRect | null {
  const parts = [tab.querySelector('.platform-tab-mark'), tab.querySelector('.platform-tab-label')]
    .map((node) => (node as HTMLElement | null)?.getBoundingClientRect?.())
    .filter((r): r is DOMRect => !!r && r.width > 0 && r.height > 0);
  if (parts.length < 2) return null;
  const base = tab.getBoundingClientRect();
  const left = Math.min(...parts.map((r) => r.left));
  const top = Math.min(...parts.map((r) => r.top));
  const right = Math.max(...parts.map((r) => r.right));
  const bottom = Math.max(...parts.map((r) => r.bottom));
  return { left: left - base.left, top: top - base.top, width: right - left, height: bottom - top };
}

/**
 * Run `fn` once the NEXT frame has been produced — two animation frames out,
 * not one (#3046). Returns a cancel.
 *
 * WHY THE SLIDE WAITS A FRAME. A tab press is a screen swap, and on the phone
 * the swap is synchronous (PlatformUI.phoneMotion makes every push/pop
 * 'none'): the router reveals the incoming screen in the same task that
 * lights the tab. So the first frame after the press is the EXPENSIVE one —
 * style, layout and paint of a whole screen that was `hidden` a moment ago.
 * A CSS transition's clock starts at the frame its style change is resolved
 * in, so a marker written in that frame had already spent the heavy frame's
 * duration by the time anything was painted, and on this curve (a steep
 * ease-out: two-thirds of the travel in the first third of the time) that is
 * most of the slide. What showed was the pill appearing half-way across and
 * settling — "missing the first half of the animation". The Workshop's own
 * strip runs the same hook on the same curve and looked right, because
 * switching ITS tab swaps no screen.
 *
 * One `requestAnimationFrame` is not enough: it fires at the START of that
 * heavy frame, before its style and layout, so a write there still lands in
 * it. The second fires once it has been produced. The label colour still
 * changes with the press (it keys off `aria-current`); only the pill's start
 * is held, by one frame nobody saw anyway.
 *
 * A PRESS ON THE BAR NO LONGER TAKES THIS PATH (#3259). Waiting out one
 * heavy frame was not enough on a phone: the swap is several long frames
 * (measured in the iOS simulator: the router's own task, then frames of 40
 * to 150ms while the new screen lays out and its data lands), so a slide
 * started two frames out still began inside one of them and showed from its
 * middle. So a press moves the pill FIRST, in the press's own task, and it is
 * the NAVIGATION that waits, for the frame that lights the tab and no longer
 * (useTabMarker's `press`, ./tab-press.ts schedulePress says why). This
 * path is still what a tab change the bar did not start takes (Back, a link,
 * a deep link).
 *
 * Without rAF (a test environment) it runs at once.
 */
export function afterNextFrame(
  fn: () => void,
  raf: ((cb: () => void) => number) | undefined
    = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : undefined,
  caf: ((id: number) => void) | undefined
    = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : undefined,
): () => void {
  if (!raf) {
    fn();
    return () => {};
  }
  let id = raf(() => {
    id = raf(() => {
      id = 0;
      fn();
    });
  });
  return () => {
    if (id && caf) caf(id);
    id = 0;
  };
}

/**
 * THE SLIDE ITSELF: the Workshop strip's duration and curve
 * (`.dev-ws-tab-marker`), run as a transform-only animation (#3259).
 *
 * It was a CSS transition of transform, width and height. The transform ran
 * on the compositor, but width and height are layout and ran on the main
 * thread, so once a press started the slide ahead of the screen swap, the
 * swap froze them mid-slide: the pill glided at the old tab's width (from
 * Communities to Me it ran past the screen's right edge in the iOS
 * simulator) and snapped to size when the swap let go. So the pill takes its
 * new size at once, and the slide is a FLIP: it starts scaled to the box it
 * is leaving and eases into the new one, all transform, all compositor.
 *
 * NO DELAY, deliberately. Measured on a test page in the iOS simulator with
 * the main thread blocked for 250ms two frames after the press: a translate
 * transition, a translate+scale transition and this animation all painted
 * 20%, 43%, 68%… straight through the block, while the same animation or
 * transition given a 34ms delay stood still and then appeared at the end.
 * A delay keeps WebKit from handing it to the compositor.
 */
export const MARKER_SLIDE = { duration: 260, easing: 'cubic-bezier(.32, .72, 0, 1)' } as const;

type Box = { x: number; y: number; w: number; h: number };

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * The two transforms of a slide from `from` to `to`, for a marker laid out
 * at `to`'s size with `transform-origin: 0 0` (app.css).
 *
 * BOTH ENDS SPELL THE SAME FUNCTIONS, `translate() scale()`, the end with a
 * scale of 1, so the two interpolate function by function rather than as
 * matrices. That is the form measured running on the compositor through a
 * blocked main thread (MARKER_SLIDE); keep the lists matched when changing it.
 */
export function slideKeyframes(from: Box, to: Box): [string, string] {
  const sx = to.w > 0 ? round4(from.w / to.w) : 1;
  const sy = to.h > 0 ? round4(from.h / to.h) : 1;
  return [
    `translate(${from.x}px, ${from.y}px) scale(${sx}, ${sy})`,
    `translate(${to.x}px, ${to.y}px) scale(1, 1)`,
  ];
}

/**
 * Where a marker laid out at `laidOut`'s size is on screen under `transform`,
 * a computed `matrix(a, b, c, d, e, f)`. A press during a slide starts the
 * next one from where the pill IS, not from the box it was leaving.
 */
export function shownBox(laidOut: Box, transform: string): Box {
  const m = /^matrix\(([^)]+)\)$/.exec(String(transform || '').trim());
  const v = m ? m[1].split(',').map(Number) : [];
  if (v.length !== 6 || v.some((n) => !Number.isFinite(n))) return laidOut;
  return { x: v[4], y: v[5], w: laidOut.w * v[0], h: laidOut.h * v[3] };
}

/** Reduced motion asks for none; unreadable answers that motion is welcome. */
function motionWelcome(): boolean {
  return !reducedMotion();
}

/** A press slides only where a slide can show: a placed, drawn marker, with motion welcome. */
function canSlide(bar: HTMLElement): boolean {
  const marker = bar.querySelector<HTMLElement>('.platform-tabs-marker[data-marker-at]');
  // Unplaced (nothing lit yet), or `display: none` (the desktop rail).
  if (!marker || marker.getClientRects().length === 0) return false;
  // The sidebar's pill slides once the route has lit the row (useTabMarker):
  // a press there navigates at once, as it always did.
  if (markerFit(bar) === 'row') return false;
  return motionWelcome();
}

/**
 * What the marker lights while no tab is: the app on screen, in iPhone Duo's
 * side strip (./side-apps.tsx). Off the strip that element is never drawn,
 * so the marker finds nothing to measure there and keeps out of it.
 */
const APP_TARGET = 'app';

function useTabMarker(
  barRef: React.RefObject<HTMLElement | null>,
  tab: string | null,
  appLit = false,
): {
  box: TabMarkerBox | null;
  lit: string | null;
  markerRef: React.RefObject<HTMLSpanElement | null>;
  press: (el: HTMLElement, key: string, go: () => void, fallback?: () => void) => boolean;
} {
  const [box, setBox] = useState<TabMarkerBox | null>(null);
  const markerRef = useRef<HTMLSpanElement | null>(null);
  // The box the marker was last laid out at, which the next slide leaves.
  const laidOut = useRef<TabMarkerBox | null>(null);
  // THE TAB A PRESS LIT, until the router has answered it (#3259). The bar
  // answers a press at once, pill and label together, and the router's tab
  // takes over when it lands; `lit` is what the bar draws. Null at first,
  // so the first render is the prerender's.
  const [pressed, setPressed] = useState<string | null>(null);
  const lit = pressed ?? tab;
  const target = lit ?? (appLit ? APP_TARGET : null);
  // The press waiting for its route. A ref, not state: nothing renders from
  // it, and the callbacks that read it outlive the render they came from.
  const pending = useRef<PendingPress | null>(null);

  // The sidebar's lit row the marker last went to (railLitRow): a move to
  // another is a selection change, a re-measure of the same one is not.
  const railLit = useRef<HTMLElement | null>(null);
  const lastFit = useRef<string | null>(null);

  const place = (el: HTMLElement, selectionChanged: boolean) => {
    const inStrip = document.documentElement.hasAttribute('data-side-strip');
    const bar = barRef.current;
    const fit = inStrip ? '' : markerFit(bar);
    // The look's own fit first: the standard look's phone bar draws the pill
    // as the tab's box (tabBoxFor), its sidebar as the lit row's (railBoxFor).
    // The side strip keeps its cell's.
    const next = fit === 'row' && bar
      ? railBoxFor(el, bar)
      : fit === 'tab'
        ? tabBoxFor(el)
        : markerBoxFor(el, tabContentRect(el), inStrip);
    if (!next) return;
    if (fit === 'row') railLit.current = el;
    // The bar changing what it is (a window narrowed from the sidebar to the
    // phone's bar, or widened back) lands the pill rather than sliding it.
    if (fit !== lastFit.current) {
      lastFit.current = fit;
      selectionChanged = false;
    }
    setBox((prev) => {
      if (prev && prev.x === next.x && prev.y === next.y
        && prev.w === next.w && prev.h === next.h && prev.r === next.r
        && (prev.clip?.top || 0) === (next.clip?.top || 0) && (prev.clip?.bottom || 0) === (next.clip?.bottom || 0)) return prev;
      // On the sidebar, a pixel's difference while the pill is still sliding
      // (a part above it settling a rounding apart from where it was heading)
      // is not a move: restarting the slide for it would stall it.
      if (fit === 'row' && prev && !selectionChanged && sliding()
        && Math.abs(prev.x - next.x) <= 2 && Math.abs(prev.y - next.y) <= 2
        && Math.abs(prev.w - next.w) <= 2 && Math.abs(prev.h - next.h) <= 2) return prev;
      return { ...next, slide: !!prev && selectionChanged };
    });
  };
  const sliding = () => {
    const marker = markerRef.current;
    return !!marker && typeof marker.getAnimations === 'function' && marker.getAnimations().length > 0;
  };

  // The router lit the tab a press slid to: the press is answered, and the
  // bar is the router's again with nothing to move.
  useLayoutEffect(() => {
    if (!pending.current || pending.current.key !== tab) return;
    pending.current.cancel();
    pending.current = null;
    setPressed(null);
  }, [tab]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (!target) {
      setBox(null);
      return;
    }
    // A slide waiting for the swap's frame to be painted (see afterNextFrame).
    let cancelSlide: (() => void) | null = null;
    // The sidebar's wait before a row-less moment hides the pill (measureRail).
    let unlitWait = 0;
    const selector = target === APP_TARGET ? '.platform-side-app[aria-current="page"]' : '.platform-tab[aria-current="page"]';
    const measure = (selectionChanged: boolean) => {
      if (markerFit(bar) === 'row' && !document.documentElement.hasAttribute('data-side-strip')) {
        measureRail();
        return;
      }
      const el = bar.querySelector<HTMLElement>(selector);
      if (!el) return;
      place(el, selectionChanged);
    };
    // The sidebar: the row app.css draws lit, which can change with the tab
    // standing still (a community's Hub to its Workshop, one community to
    // another), so the bar's own changes are watched too (below). Nothing
    // lit, and the marker hides.
    //
    // A MOMENT WITH NOTHING LIT IS NOT AN ANSWER. Between one community and
    // another (or a tab and a community's page) the route lights the
    // community's row a frame or two before its places are drawn under it,
    // and that row gives its fill to them, so for those frames no row is lit.
    // Hiding the pill then made the move a jump; it stays where it was until
    // the row lands, and goes only if nothing is lit a beat later.
    // (Counted in frames: the bar's only timer is the rail peek's, ./rail-peek.ts.)
    const measureRail = () => {
      const el = railLitRow(bar);
      if (!el) {
        if (unlitWait || typeof requestAnimationFrame !== 'function') return;
        let frames = RAIL_UNLIT_FRAMES;
        const wait = () => {
          frames -= 1;
          if (frames > 0) {
            unlitWait = requestAnimationFrame(wait);
            return;
          }
          unlitWait = 0;
          if (railLitRow(bar)) return;
          railLit.current = null;
          setBox(null);
        };
        unlitWait = requestAnimationFrame(wait);
        return;
      }
      if (unlitWait) {
        cancelAnimationFrame(unlitWait);
        unlitWait = 0;
      }
      place(el, el !== railLit.current);
    };
    // This run is the tab having changed; the observer's are layout moving.
    // The first placement lands now; a move from a tab already marked waits
    // out the screen swap's frame and then slides, re-measuring then so it
    // goes where the tab IS rather than where it was a frame ago. After a
    // press the pill is already there, so this lands on the same box.
    const hadBox = bar.querySelector('.platform-tabs-marker[data-marker-at]') !== null;
    if (hadBox) {
      cancelSlide = afterNextFrame(() => {
        cancelSlide = null;
        measure(true);
      });
    } else {
      measure(true);
    }
    if (typeof ResizeObserver === 'undefined') return () => cancelSlide?.();
    // The observer delivers once on observe(); while a slide is pending that
    // delivery must not land the marker at the new tab without it (the
    // pending slide re-measures anyway), so it waits for the slide too.
    const ro = new ResizeObserver(() => { if (!cancelSlide) measure(false); });
    ro.observe(bar);
    // The pill is sized by the lit tab's label now, and a label can change
    // width with the bar standing still (the Me tab takes the viewer's name
    // once it has loaded), so the label is watched as well.
    const label = bar.querySelector(`${selector} .platform-tab-label`);
    if (label) ro.observe(label);
    // The sidebar's rows come and go and light without the tab changing:
    // re-measure once a frame after the bar's own markup has changed.
    let queued = 0;
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
      if (queued || markerFit(bar) !== 'row' || typeof requestAnimationFrame !== 'function') return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        if (!cancelSlide) measure(false);
      });
    });
    mo?.observe(bar, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-current', 'data-rail-open', 'data-nest', 'class'],
    });
    // The sidebar's middle scrolling moves a lit row in it (./rail-scroll.tsx):
    // the pill follows, once a frame, landing rather than sliding.
    const middle = bar.querySelector<HTMLElement>(`.${RAIL_SCROLL_CLASS}`);
    let scrolled = 0;
    const onScroll = () => {
      if (scrolled || markerFit(bar) !== 'row' || typeof requestAnimationFrame !== 'function') return;
      scrolled = requestAnimationFrame(() => {
        scrolled = 0;
        if (!cancelSlide) measure(false);
      });
    };
    middle?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      mo?.disconnect();
      middle?.removeEventListener('scroll', onScroll);
      if (scrolled && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(scrolled);
      if (queued && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(queued);
      if (unlitWait && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(unlitWait);
      cancelSlide?.();
    };
  }, [barRef, target]);

  // THE SLIDE (MARKER_SLIDE). React has just laid the marker out at `box`;
  // a selection change plays it in from the box it left, or from wherever a
  // slide still running had got to. Anything else lands where it is: the
  // first placement, a re-measure, reduced motion, nothing lit.
  useLayoutEffect(() => {
    const el = markerRef.current;
    const prev = laidOut.current;
    laidOut.current = box;
    if (!el || typeof el.animate !== 'function') return;
    const running = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
    const from = prev && running.length ? shownBox(prev, getComputedStyle(el).transform) : prev;
    for (const animation of running) animation.cancel();
    if (!box || !from || !box.slide || !motionWelcome()) return;
    const [start, end] = slideKeyframes(from, box);
    el.animate([{ transform: start }, { transform: end }], {
      duration: MARKER_SLIDE.duration,
      easing: MARKER_SLIDE.easing,
    });
  }, [box]);

  // Unmounting abandons a press: its navigation and its settle timer.
  useEffect(() => () => {
    pending.current?.cancel();
    pending.current = null;
  }, []);

  /**
   * A press on another tab (#3259): light it and slide to it NOW, and
   * navigate once that frame is painted (schedulePress). The slide is made in
   * the press's own task; the swap no longer waits for it to be running
   * (polish board #2: that wait held the old screen up for 120 to 205ms).
   * `go` is the tab's own navigation, run a frame late.
   *
   * False when the pill cannot slide (the desktop rail, reduced motion,
   * nothing lit yet): the caller navigates as it always did, at once.
   *
   * If the router never lights `key`, the bar goes back to the tab it did
   * light after PRESS_SETTLE_MS rather than sitting on the wrong one — unless
   * the press was given a `fallback` (tab-press.ts): then that runs once at
   * settle time, and the press is given the same wait again (#5730).
   */
  const press = (el: HTMLElement, key: string, go: () => void, fallback?: () => void): boolean => {
    const bar = barRef.current;
    if (!bar || !canSlide(bar)) return false;
    place(el, true);
    setPressed(key);
    // A second press before the first has navigated replaces it.
    schedulePress(pending, key, go, () => setPressed(null), undefined, undefined, undefined, fallback);
    return true;
  };

  return { box, lit, markerRef, press };
}

/**
 * A tab's navigation, run by a press after the pill has started (#3259). The
 * same roads the bar's clicks take at once: Home through the router
 * (onHomeClick), Communities to its page (onWorkshopClick), and otherwise
 * the tab's own href.
 */
function goToTab(key: string, href: string): void {
  const app = (window as unknown as {
    App?: { navigateHome?: (opts?: { viaTab?: boolean }) => void };
  }).App;
  if (key === 'home' && app?.navigateHome) {
    app.navigateHome({ viaTab: true });
    return;
  }
  if (key === 'workshop') {
    openCommunitiesPage();
    return;
  }
  window.location.assign(href);
}

/**
 * THE BAR IS READ IN THE ORDER IT IS SEEN (audit N01, 1 Nov 2026), ON
 * EVERY LAYOUT (phone review #81, 23 Nov 2026).
 *
 * The markup is the sidebar's old order (TWO ORDERS, ONE MARKUP above), and
 * the declared checks pin that sibling chain, so the drawn order is laid out
 * with `order` in app.css: Home, Communities, Messages, then
 * the sidebar's Recents (the pinned and the recent), then you and your
 * settings. It used to be the phone's bar alone; the sidebar kept the
 * markup's order, so turning an iPhone Duo sideways moved Communities from
 * second to fourth. It is one order everywhere now.
 *
 * A screen reader follows the markup, so `aria-owns` hands the bar's
 * children to the accessibility tree in the drawn order; the DOM, and so the
 * chain the checks select on, is untouched. What it does not name (iPhone
 * Duo's Apps section, drawn above the capsule and first in the markup; the
 * marker, which is aria-hidden) keeps its place, before the owned ones.
 *
 * …AND THE TAB KEY MOVES IN IT TOO (2 Nov 2026, the owner's call after
 * #6102). `aria-owns` reorders what a screen reader reads, not what Tab
 * focuses, so a Tab or Shift+Tab inside the bar moves to the next or
 * previous control in the drawn order (`drawnFocusOrder`). At the two ends
 * it is left to the browser, which leaves the bar where it always did: the
 * first and last controls are the same in the markup and on screen.
 *
 * Written from an effect, never rendered: a first client render that
 * differed from the prerender would be a hydration mismatch.
 */
// The bar's children in their drawn order (app.css `order`). Communities is
// second, next to Home, though it follows Messages in the markup.
export const TAB_DRAWN_ORDER = [
  'platform-tab-home',
  'platform-tab-workshop',
  'platform-tab-messages',
  'platform-rail-pinned',
  'platform-rail-communities',
  'platform-tab-me',
  'platform-rail-settings',
] as const;

/** The value `aria-owns` takes on the bar: the drawn order, on every layout. */
export function tabReadingOrder(): string {
  return TAB_DRAWN_ORDER.join(' ');
}

/**
 * Controls in markup order, put in the drawn order. `groupOf` names the
 * child of the bar each one is inside (an id in TAB_DRAWN_ORDER), or null for
 * one the order does not name, which keeps its place ahead of the rest. The
 * sort is stable, so the controls inside one child keep their own order.
 */
export function drawnFocusOrder<T>(items: readonly T[], groupOf: (item: T) => string | null): T[] {
  const rank = (item: T) => {
    const id = groupOf(item);
    const at = id ? (TAB_DRAWN_ORDER as readonly string[]).indexOf(id) : -1;
    return at;
  };
  return items.map((item, i) => ({ item, i, r: rank(item) }))
    .sort((a, b) => (a.r - b.r) || (a.i - b.i))
    .map(({ item }) => item);
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useTabReadingOrder(barRef: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    bar.setAttribute('aria-owns', tabReadingOrder());
    const groupOf = (el: HTMLElement): string | null => {
      for (let node: HTMLElement | null = el; node && node !== bar; node = node.parentElement) {
        if (node.id && (TAB_DRAWN_ORDER as readonly string[]).includes(node.id)) return node.id;
      }
      return null;
    };
    // Tab and Shift+Tab, in the drawn order (the note above).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const from = event.target as HTMLElement | null;
      if (!from || !bar.contains(from)) return;
      const shown = Array.from(bar.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => el.getClientRects().length > 0 && !el.closest('[inert]'));
      const order = drawnFocusOrder(shown, groupOf);
      const at = order.indexOf(from);
      if (at === -1) return;
      const to = order[at + (event.shiftKey ? -1 : 1)];
      if (!to) return;
      event.preventDefault();
      to.focus();
    };
    bar.addEventListener('keydown', onKey);
    return () => {
      bar.removeEventListener('keydown', onKey);
    };
  }, [barRef]);
}

export function PlatformTabs() {
  const barRef = useRef<HTMLElement | null>(null);
  const t = useMessages();
  useTabReadingOrder(barRef);
  // `true` is what the prerendered document ships: the bar is present and
  // visible, and the routes that hide it (an app, chromeless, the signed-out
  // shell) publish `false` once the router has run.
  const visible = useVisibility('platform-tabs', true);
  const { tab: routedTab, messages, communities, ai, bot, screen, routed, peek, peekOut, railOpen, viewer } = useStoreState(navStore);
  // WHAT APP.JS'S BOOT STEP DREW (../../lib/boot-chrome.ts): the lit tab,
  // the sidebar's Settings row and the sidebar folded to its strip, read off
  // the document once. Hydration renders them as drawn, and the bar keeps
  // them until the router has published a screen (`routed`), which lights
  // the same: the first paint is the lit bar, not a bare one.
  const [boot] = useState(() => ({ tab: drawnLitTab(), settings: drawnSettingsLit(), folded: drawnRailFolded() }));
  // #6019: the Homeroom bot's chat is on the Messages screen, and is not a
  // row of Messages. 1 Dec 2026: the bot's page (All workshop threads) is a
  // page under Communities, so Communities is lit there (its screen maps to
  // it, nav-store.js) and on the bot's chat. A topic opened from that page
  // published `ai` for the same until stage 7 of one thread host retired the
  // topic page's last state.
  const routedLit = routedTab === 'messages' && bot ? 'workshop' : routedTab;
  // The boot step's answers stand only until a screen is in the store.
  const fromBoot = !routed && !screen;
  const tab = fromBoot && boot.tab ? boot.tab : routedLit;
  const settingsLit = (fromBoot && boot.settings) || screen === 'settings-screen';
  // THE COMMUNITY THE FOURTH TAB IS ON (../workshop/community-scope.ts). Read
  // from storage by this effect, which is flushed with the hydration itself
  // (main.tsx hydrates in flushSync), so before the first paint; the viewer's
  // list of communities follows in the same task (lib/shell-snapshot-apply.ts),
  // and every community's votes owed a
  // moment after sign-in, so the badge can say so before anybody opens the
  // switcher.
  const scope = useStoreState(communityScopeStore);
  useEffect(() => { hydrateCommunityScope(); }, []);
  // On a desktop the sidebar's own rows are your communities (D), so they are
  // read at once rather than a moment after sign-in.
  const sidebarRows = useSidebarRows();
  useEffect(() => (viewer ? warmCommunities(sidebarRows ? 0 : undefined) : undefined), [viewer, sidebarRows]);
  // Every vote waiting on you, less an unchosen community's (the one every
  // account is put in, until you have taken part there): the one count the
  // tab carries, on the phone's bar and the sidebar alike.
  const votes = Number(scope.badgeNeeds) || 0;
  // The sidebar's own rows under Recents (./rail-communities.tsx).
  const railShown = useRailCommunities();
  // TWO WAYS TO HAVE NO RAIL, and they are not the same fact. The ROUTE can
  // say there is none (an app, chromeless, signed out) and the VIEWER can
  // fold the one there is (../header/../nav/sidebar-toggle.tsx). The peek
  // brings it back over either.
  const collapsed = !visible || !railOpen;
  // A peek un-hides the bar without the router having changed its mind, so
  // the class it renders is the OR of the two and the overlay treatment is a
  // second class app.css keys the peeking case off.
  useHiddenClass(barRef, !visible && !peek);
  // …AND THE ROUTE'S OWN ANSWER RIDES BESIDE IT, because `hidden` alone can
  // no longer carry it. app.css decides whether the header's sidebar toggle
  // exists from `#platform-tabs:not(.hidden)`, and a peek over a running app
  // takes `hidden` off: pointing at the window's edge inside an app drew the
  // toggle into the app's strip, shoved ✕, the tile and the name 34px right,
  // and a press on it folded the docked rail behind the app. A rail that only
  // the peek is showing is not the route's, so there is nothing to fold.
  useClassToggle(barRef, 'platform-tabs-route-hidden', !visible);
  useClassToggle(barRef, 'platform-tabs-peek', collapsed && peek);
  // THE FADE OUT (#2795). The peek stays up for the length of the fade and
  // this class is what app.css turns into it; ./rail-peek.ts times both.
  useClassToggle(barRef, 'platform-tabs-peek-out', collapsed && peek && peekOut);
  // FOLDED IS A CLASS, NOT A `hidden`, and that is the whole safety of it: a
  // phone's bar is at the FOOT of the screen and is the only navigation there
  // is, so folding must never reach it. app.css acts on this class inside
  // `@media (min-width: 768px)` and nowhere else, which means a desktop
  // window narrowed to a phone gets its bar back without this store having to
  // watch the viewport.
  //
  // FOLDED FROM THE FIRST PAINT (11 Dec 2026). From 768px to 1023px the boot
  // step draws the sidebar as its strip (App._foldBootRail), and the store
  // says open until followDisplaySize has run: the class the document
  // carries stays until it has, so hydration never unfolds it for a frame.
  const [followed, setFollowed] = useState(false);
  useClassToggle(barRef, 'platform-tabs-folded', !railOpen || (boot.folded && !followed));
  // On a medium display the menu starts as its strip (./rail-auto.ts). In a
  // microtask, still before the frame is painted: the store flushes its
  // updates synchronously (./mount.ts), which React refuses (and says so)
  // from inside the effects of the hydration's own synchronous commit.
  useEffect(() => {
    let live = true;
    let stop = () => {};
    queueMicrotask(() => {
      if (!live) return;
      stop = followDisplaySize();
      setFollowed(true);
    });
    return () => { live = false; stop(); };
  }, []);
  const { enter, leave } = useRailPeek(peek);
  // A RUNNING APP, as this store tells it: the app view with no tab lit. Its
  // Workshop and its threads light Workshop or Messages (App._syncPlatformTabs),
  // so they are not this. The hot zone below needs it since the rail stays
  // beside a running app on the desktop.
  const runningApp = screen === 'app-view' && !tab;
  // …which iPhone Duo's strip shows among its tabs, lit (./side-apps.tsx).
  const onScreenApp = useStoreState(runningAppStore).app;
  const { box: marker, lit, markerRef, press } = useTabMarker(barRef, tab, runningApp && !!onScreenApp);
  // A plain press on another tab lights it and slides the pill first, and
  // navigates a frame later (useTabMarker's `press`, #3259). A modified click
  // stays the browser's, a second press on a tab still waiting for its route
  // adds nothing, and a press the pill cannot slide for navigates at once,
  // the way every press did before.
  const onTabClick = (event: React.MouseEvent<HTMLAnchorElement>, key: string, href: string) => {
    const nav = (window as unknown as { NavLink?: { isNativeClick?: (e: unknown) => boolean } }).NavLink;
    if (nav?.isNativeClick?.(event)) return;
    if (key === lit && lit !== tab) {
      event.preventDefault();
      return;
    }
    // THE LIT COMMUNITIES TAB GOES UP A LEVEL (#3701), the same on the
    // phone's bar and the sidebar: from a page below a community's places
    // back to the community, then to the top, then to the Communities page,
    // whose own press only scrolls (../workshop/tab-ladder.ts).
    // IN THE SIDEBAR OF ROWS a community's own row is the way up its page,
    // so the tab goes straight to the Communities page from there. On the
    // page itself it only scrolls, as before.
    if (key === 'workshop' && sidebarRows && lit === 'workshop') {
      event.preventDefault();
      if (screen === 'communities-screen') pressLitTab(screen);
      else goToCommunity(null);
      return;
    }
    if (key === 'workshop' && lit === 'workshop' && tab === 'workshop') {
      event.preventDefault();
      pressLitTab(screen);
      return;
    }
    // Communities carries its page as a fallback (#5730), and only while
    // the screen it left is still the one on show: a Back or another
    // navigation during the wait is never overridden.
    const left = navStore.get().screen;
    const fallback = key === 'workshop'
      ? () => { if (navStore.get().screen === left) openCommunitiesPage(); }
      : undefined;
    // WHERE THIS PRESS GOES (#6714). Usually the tab's own href, but the AI
    // tab pressed from a project's page names that project, so its filter
    // offers it and starts on it. The anchor keeps the bare tab as its href
    // (a modified click opens the tab unfiltered, and the prerender is
    // untouched); `ask` is that rendered address, kept to tell the two apart
    // where no pill can slide.
    const ask = href;
    if (key !== lit && press(event.currentTarget, key, () => goToTab(key, href), fallback)) {
      event.preventDefault();
      return;
    }
    // No pill to slide (a phone's bar, or motion reduced): the press navigates
    // at once, and to the addressed destination rather than the bare tab.
    if (href !== ask) {
      event.preventDefault();
      window.location.assign(href);
      return;
    }
    const now = key === 'home' ? onHomeClick : key === 'workshop' ? onWorkshopClick : undefined;
    now?.(event);
  };

  return (
    <>
      {/*
          THE HOT ZONE. A strip at the window's left edge, and the only thing
          that can start a peek. It renders ONLY where the viewer folded a
          rail the route has — `visible && !railOpen` — and app.css hides it
          below the desktop breakpoint, because a phone has no pointer to
          hover with and a hidden touch target at the screen edge would eat
          swipes.

          NOT OVER A RUNNING APP (#3138). It used to render there too
          (#2718), so the rail came back over the app whenever the pointer
          drifted to the window's left edge — which is where an app's own
          menus, lists and scrollbars put the pointer all the time, and the
          rail landed on top of whatever the reader was reaching for. On a
          desktop the rail stays beside a running app now, and folding it
          there gives the app the window: the way back is #sidebar-toggle in
          the header's corner, never the edge (`!runningApp`). On a phone,
          or with "Keep sidebar open in apps" off, the way out is the
          header's ✕ and the rail is the route's to hide (`!visible`). That
          holds even with the rail folded by hand: `railOpen` outlives the
          screen, and a fold made on Home must not bring the hot zone into
          the next app opened.

          Nor on the chromeless and signed-out shells, the other routes with
          no rail: a strip that peeked one in there would be conjuring
          navigation out of nothing. `visible` answers all three at once.

          A folded rail on a platform screen keeps it: that is the fold's
          way back by hover, beside #sidebar-toggle, which docks it again
          (the toggle hovered peeks it too). On an app's Workshop the rail is
          UP, so this is that same case — and while the rail is open the strip
          is absent, because at `z-index: 39` against the rail's 30 it would
          lay an invisible 18px column down the left edge of the tabs and
          swallow the press meant for the one under the pointer.
      */}
      {visible && !railOpen && !runningApp ? (
        <div
          id="platform-rail-peek"
          className="platform-rail-peek"
          aria-hidden="true"
          onPointerEnter={enter}
          onPointerLeave={leave}
        />
      ) : null}
      <nav
        ref={barRef}
        id="platform-tabs"
        // Rendered once, as the document has it (the boot step's fold
        // included), and never again: useClassToggle owns the classes from
        // then on, as useHiddenClass owns `hidden`.
        className={boot.folded ? 'platform-tabs platform-tabs-folded' : 'platform-tabs'}
        aria-label={t('core:tabs.sections')}
        onPointerEnter={enter}
        onPointerLeave={leave}
      >
      {/*
          iPhone Duo's side strip: the app on screen and the app you left,
          under their Apps heading (./side-apps.tsx). First in the bar, even
          before the marker, so the sibling chain the declared checks pin
          (the marker, then Home, through to the settings row last) is
          untouched; app.css draws it under Communities, and only on the
          strip. Its tiles stand a step above the marker, which still
          paints behind them.
      */}
      <SideApps />
      {/*
          THE LIT TAB'S MARKER (#2824). Before the tabs so it paints behind
          them (app.css raises each tab one step), `aria-hidden` because
          `aria-current` already says which tab is lit, and bare until
          measured — see useTabMarker. `data-marker-at` is what makes it
          visible. The style is where it rests; the slide there is an
          animation useTabMarker plays over it (MARKER_SLIDE).
      */}
      <span
        ref={markerRef}
        className="platform-tabs-marker"
        aria-hidden="true"
        {...(marker ? { 'data-marker-at': '' } : {})}
        style={marker ? {
          transform: `translate(${marker.x}px, ${marker.y}px)`,
          width: `${marker.w}px`,
          height: `${marker.h}px`,
          ...(marker.r != null ? { borderRadius: `${marker.r}px` } : null),
          ...(marker.clip ? { clipPath: `inset(${marker.clip.top}px 0 ${marker.clip.bottom}px 0)` } : null),
        } : undefined}
      />
      {TABS.flatMap(({ key, label, href, Icon }) => [
        <a
          key={key}
          id={`platform-tab-${key}`}
          className="platform-tab"
          href={href}
          data-tab={key}
          // `aria-current="page"` and nothing else marks the active tab:
          // it is what a screen reader announces and what the declared
          // checks select on, and it costs no second attribute to keep in
          // step with. The colour comes from app.css keying off it. It is the
          // router's tab, except for the moment between a press and its route
          // landing, when it is the tab pressed (useTabMarker, #3259).
          aria-current={lit === key ? 'page' : undefined}
          // #5040: the blue number is said in words too, after the tab's name.
          aria-label={key === 'workshop'
            ? communitiesAriaLabel(votes)
            : tabLabel(key, t(label), viewer).ariaLabel}
          // Pointed at, the tab says what its blue number counts. None at
          // zero, as the prerender ships it.
          title={key === 'workshop' && votes > 0 ? t('core:tabs.votesWaiting', { count: votes }) : undefined}
          onClick={(event) => onTabClick(event, key, href)}
        >
          <span className="platform-tab-mark">
            <Icon className="platform-tab-glyph" aria-hidden="true" />
            {/*
                THE SECOND BADGE IN THE SHELL, and the first one that is not
                the bell's. #1443 argued the platform should carry exactly
                one count, on #notifications-badge, on the grounds that an
                unread message IS a notification and a menu is where you say
                where you are going, not where you learn something happened.
                That argument holds for a MENU ROW. A tab is a place you can
                see without opening anything, and a bar whose Messages tab
                cannot say "there is something here" makes the bell the only
                way to find out — which puts a conversation behind the same
                sheet the bar exists to get things out of.

                It counts CONVERSATIONS with something unread, not messages,
                because the number has to mean "how many things to open".
                Rendered only above zero, so the prerender (INITIAL is 0)
                and the first client render agree with no badge at all.

                AND IT IS THE QUIET ONE (#2912). Grey is "new to read"
                everywhere (#18, 19 Oct 2026): the bell's red counts what
                happened to you and leaves plain messages to this count, so
                one message lights one number. On the phone's bar a grey disc
                on the glyph's corner, on the desktop rail a grey pill at the
                row's far end. It stays
                HERE in the markup for both; app.css moves it on the rail by
                dissolving this wrapper, so the phone keeps its anchor and a
                declared check keeps finding it inside the Messages tab.
            */}
            {key === 'messages' ? <TabBadge count={messages} label={t('core:tabs.unreadConversations')} /> : null}
            {/*
                THE CHANNELS' COUNT, on Communities. A project's channel lives
                on its hub now, not in Messages, so "something was said in a
                room you are in" is counted where the room is: how many of
                your communities' channels have unread messages (#general is
                Homeroom's). The same quiet grey disc, for the same reason.
            */}
            {/*
                …AND THE BOT'S (1 Dec 2026): its conversation's unread
                count, which its own tab carried until the tab left the bars.
                Its page is under Communities now, so the count is too: one
                grey disc, the rooms with something unread and the bot's
                unread messages together, and its title says each.

                IT WAITS FOR THE VOTES, which take its place: drawn before
                they were counted it read 46 and then 24. `votesSettled`
                (../workshop/community-scope.ts) says when there is nothing
                to wait for.
            */}
            {key === 'workshop' ? (
              <TabBadge
                count={scope.votesSettled ? communities + ai : 0}
                id="platform-tabs-badge-communities"
                label={ai && !communities ? t('core:tabs.unreadAi') : t('core:tabs.unreadChannels')}
                title={ai ? t('core:tabs.unreadAiTitle', { count: ai }) : undefined}
              />
            ) : null}
            {key === 'workshop' ? <VotesBadge count={votes} /> : null}
          </span>
          <span className="platform-tab-label">{tabLabel(key, t(label), viewer).text}</span>
        </a>,
        // RECENTS, under the Communities row: THE COMMUNITIES YOU PINNED
        // to the sidebar (./rail-pinned.tsx; each community's app is the
        // first row under it), then the five you opened last
        // (./rail-communities.tsx). From 768px only; app.css keeps both off
        // the strip and the phone's bar. They followed Messages and stood
        // above the Communities row while it was their "All 13 communities"
        // row (18 Oct 2026); the row is the tab again and opens its page.
        // THE MIDDLE THAT SCROLLS (./rail-scroll.tsx, 10 Dec 2026): both
        // sections in one scroller, so the top three and You and Settings
        // at the foot stay on screen at any height. You and Settings rest
        // 8px from the sidebar's bottom edge (more only for a reported home
        // indicator inset), #7634.
        key === 'workshop' ? (
          <RailScroll key="recents">
            <RailPinned />
            <RailCommunities shown={railShown} />
          </RailScroll>
        ) : null,
        // Messages nested its five most recent conversations under its row
        // here (v3, 18 Oct 2026) until the sidebar kept its nesting for
        // communities alone (7 Nov 2026): the inbox draws its own list
        // beside an open conversation.
      ])}
      {/*
          SETTINGS, ONE CLICK FROM THE RAIL'S FOOT (#3120). A cog beside the
          account row, the way Slack, Discord and Linear put the settings
          control next to you rather than inside a page about you. Before
          this, Settings on a desktop was Me → scroll → the Settings row.

          DESKTOP ONLY. app.css draws it inside `@media (min-width: 768px)`
          and nowhere else: the phone's bar is five equal cells and stays
          that way, and Settings stays a row of the Profile screen there.

          AFTER Me in the markup, so the reading order is "you, then your
          settings" and the declared check's sibling chain that ENDS at
          #platform-tab-me is untouched. It is not a `.platform-tab` (the
          phone's marker and the bar's grid count those), and it lights on
          the Settings screen itself — the Me row stays lit too, because
          Settings still belongs to the Me section on both bars. (The
          standard look's menu, open or folded, draws Me's row at rest there, so only
          Settings is lit; Me keeps `aria-current`. app.css, "ON SETTINGS,
          SETTINGS IS LIT, NOT YOU".)
      */}
      <a
        id="platform-rail-settings"
        className="platform-rail-settings"
        href="#settings"
        aria-label={t('core:tabs.settings')}
        title={t('core:tabs.settings')}
        aria-current={settingsLit ? 'page' : undefined}
      >
        <CogIcon className="platform-rail-settings-glyph" aria-hidden="true" />
      </a>
      </nav>
      <CommunitySwitcher />
    </>
  );
}
