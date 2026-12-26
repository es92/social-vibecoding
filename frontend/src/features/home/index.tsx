/**
 * The home screen — `#home-screen`, the launcher grid a signed-in viewer lands
 * on (#1083 chunk F, step 4; the last of the chunk's four regions).
 *
 * ── What the island owns ───────────────────────────────────────────────
 *
 * The screen's STRUCTURE, and nothing else: the `.home-column` body, the
 * welcome hero at its top with Home's search in it (./hero.tsx), and the
 * hosts inside it. THIS component renders once and
 * never again — it holds no state, and the only effect it runs is the
 * visibility subscription below. What lives inside it has moved on, one host at
 * a time:
 *
 *   * `<AppGrid/>` and `<WidgetStrip/>` are stateful islands
 *     rendering plain view models `home.js` pushes (./grid-store.ts and
 *     ./chrome-store.ts) — the grid's trailing "Create an app" tile
 *     (./create-tile.tsx) included;
 *   * `<DiscoverSection/>` and `<ChallengesSection/>` are the same
 *     arrangement for the two blocks below the grid, from ./panels-store.ts.
 *
 * ── THREE AREAS, in this order ─────────────────────────────────────────
 *
 * THE UI OVERHAUL gave this screen a shape: Your apps, Discover, Challenges,
 * Create app, stacked. The middle two used to be draggable WIDGETS on the
 * launcher canvas — see the block comment beside them below for what that
 * traded away and why the fixed order is worth more than the freedom was.
 * Create app has since moved INTO Your apps, as the grid's last tile (the
 * prototype's scrHome), so the page reads: your apps and a way to make
 * another, then what to try next, then what the group is working towards.
 *
 * That is deliberate rather than incidental. Two things depend on it:
 *
 *   * **The search input keeps its focus and caret.** `Home.render()` replaces
 *     `#app-list`'s innerHTML on every WS app event and every keystroke, so the
 *     input has always had to live OUTSIDE the grid — that is why it is in the
 *     hero above it and not part of it. Rendering it from React would
 *     regress the same thing in a new way if the island ever re-rendered, so it
 *     doesn't: `#home-search-input` is emitted once at hydration and no React
 *     update ever touches it again.
 *   * **Drag-to-rearrange stays with PlatformUI and the native kit.** The
 *     gesture, its grid overlay, the drop-cell maths and the layout write all
 *     stay in `home.js`, driving `#app-list`'s own children. React never
 *     reconciles inside that subtree, so a drag cannot race a render.
 *
 * ── What is stateful, and what that cost ───────────────────────────────
 *
 * The stateful-island rule (AGENTS.md): a region may hold state only when its
 * whole subtree is React-owned. This screen shipped with none — every dynamic
 * part of it was written by a `public/js`-era module — and it has gained three,
 * each paid for by moving that module's RENDERER (not its data, not its
 * gestures) across the line:
 *
 *   * `#app-list` (#1191): `Home.render()` computes a view model instead of an
 *     HTML string. The layout engine, the WS fan-out, the drag geometry and
 *     the kit attachment all stayed in home.js.
 *   * `#home-widget-strip-section`: the same split for the host outside the
 *     canvas, on the same push.
 *   * the panel sections: `HomePanels.render()` computes their view models
 *     where it used to build ~800 lines of HTML string and then re-attach
 *     eight families of listener over the result.
 *
 * Nothing on this screen is an `innerHTML` host any more. The data, the
 * fetches and the gestures all stayed where they were.
 *
 * `data-revealed` on the hero is written by `home.js` at runtime through
 * `dataset` (Home._searchReveal; the hero keeps the id `#home-search-bar` of
 * the search row it replaced, so the controller and its tests find it
 * unchanged), which is safe for exactly the reason
 * `frontend/src/lib/legacy-dom.ts` documents: React renders its `className`
 * once, as a constant prop, and never writes the attribute again.
 *
 * ── Visibility ─────────────────────────────────────────────────────────
 *
 * `#home-screen` is the first converted root that ships VISIBLE, so
 * `shippedVisible` is `true` here where every other island passes `false`. The
 * matching read-side change is in `App._isScreenVisible` (public/js/app.js),
 * which now falls back to the DOM for a converted screen nobody has published
 * yet — see the comment there.
 *
 * ── Prerender parity ───────────────────────────────────────────────────
 *
 * The initial render is byte-for-byte the markup the hand-written shell shipped:
 * an empty widget strip, an empty grid, an empty panels section, and no `hidden`
 * on the root. Nothing fetches from render — `Home.load()` is still called by
 * app.js's router.
 */

import { useEffect, useRef } from 'react';

import { SearchIcon } from '@/components/ui/icons';

import { AppGrid } from './app-grid';
import { openAddAppsSheet } from './add-apps-sheet';
import { chromeStore } from './chrome-store';
import { useHomeSearchPlaceholder } from './search-hint';
import { CreateCompact } from './create-tile';
import { HeroActions, HeroGreeting, HeroLatest, HeroSearchKey } from './hero';
import { StartedSection } from './panels/get-started';
import { ChallengesSection } from './panels/sections';
import { CHALLENGES_PAUSED } from '../leaderboard/challenges-paused';
import { HomeJoin, HomeMonth } from './home-join';
import { HomeFooter } from './home-footer';
import { HomeCommunityMatches } from './pinned-communities';
import { HomeSearchMake } from './search-make';
import { SectionHeading } from './panels/ui';
import { WipCard, WipHeadMore } from './wip-kit';
import { VerifyCard } from './verify-card';
import { WaitlistCard } from './waitlist-card';
import { WidgetStrip } from './widget-strip';

import { onAppFace } from '../../lib/app-face';
import { useMessages } from '../../lib/i18n/react';
import { useStoreState } from '../../lib/use-store-state';
import { useVisibilityHiddenClass } from '../../lib/visibility-store';
import { gridStore } from './grid-store';
import { HOME_SEARCH_SHORTCUT_KEYS } from './search-shortcut';
import { keepHomeAnchor } from './scroll-anchor';

// The three modules that fill this screen, imported in the order their
// <script> tags had: HomeLayout (pure geometry) is read by both of the others,
// and home-panels.js is read by home.js's grid renderer. Each still publishes
// its global for the classic half — see the note at the bottom of each file.
import './home-layout.js';
import './home-panels.js';
import './home.js';

// An app's face changed (../../lib/app-face.ts): Home's own copy of each app,
// which its tiles draw and the router reads as the launcher's record, takes
// the new one (Home.applyAppFace). Subscribed from here because the suites
// run home.js with its imports stripped.
onAppFace((patch) => {
  if (typeof window === 'undefined') return;
  (window as any).Home?.applyAppFace?.(patch);
});

/** Fold or unfold Pinned projects' grid: the flag "Show all N apps" has always set. */
function foldApps(fold: boolean) {
  const home = (window as any).Home;
  if (!home) return;
  home._appsExpanded = !fold;
  home.render();
}

export function HomeScreen() {
  const t = useMessages('home');
  const screenRef = useRef<HTMLElement | null>(null);
  useVisibilityHiddenClass(screenRef, 'home-screen', true);
  // Unfolding the Duo keeps the section that was at the top of the view there
  // (./scroll-anchor.ts).
  useEffect(() => keepHomeAnchor(screenRef.current), []);
  // EDIT MODE (#4669) is read here for the heading's doors: "Edit" that
  // starts it (#5871) and "Done" that ends it. The store starts not ready,
  // with no items and editing off, so the prerender and the first client
  // render draw no action at all.
  const grid = useStoreState(gridStore);
  const { moreCount, canFold } = useStoreState(chromeStore);
  // The field's words, with this device's shortcut when it has one (./search-hint.ts).
  const searchPlaceholder = useHomeSearchPlaceholder();
  const canEdit = grid.ready && grid.view === 'grid' && !grid.editing
    && grid.items.some((item) => !item.app.demo);
  // ONE HOME (#6361): Pinned apps appears once something is pinned. A new
  // member meets the communities to join first, and this pin when they
  // choose it (the app's Pin to Home, the hub's ⋯, "Pin its app too").
  // My apps is hidden only when the loaded grid has nothing at all to show:
  // an account at rest with no apps still draws the trailing New project tile
  // (#6522), so an empty grid whose create view Home.render() hands it keeps
  // the section — a private member, who gets no create view, is the case that
  // hides it. Never hidden before the grid's first paint, so the prerender
  // agrees. The error card is something to show too: the failure path sets no
  // create tile beside it (#7699), and the section hiding would take the card
  // and its Try again off the screen.
  const noApps = grid.ready && grid.view === 'grid' && !grid.editing
    && grid.items.length === 0 && !grid.create
    && !(grid.notice && grid.notice.tone === 'error');

  return (
    <main ref={screenRef} id="home-screen" className="flex-1 overflow-y-auto" style={{ position: 'relative' }} data-page-bounce="">
      {/*
          .home-body-fill (app.css) makes this a flex column and clears the
          tab bar.
          (It used to do double duty as the flex context for
          .home-bottom-anchor on the two trailing sections; those are widgets
          in the grid now, so nothing below the grid is anchored any more.)
      */}
      <div id="home-body" className="home-column home-body-fill">
        <div className="home-main">
        {/*
            THE WELCOME HERO, AND THE SKY PINNED APPS SIT IN (18 Dec 2026,
            ./hero.tsx). The sky runs from the hero down behind Pinned apps
            and fades into the page (app.css "THE SIGNED-IN HOME'S HERO").
            The hero took the place of the search row that topped the page:
            its words are the greeting, Home's search and the actions; beside
            them, or under them where the sky is narrow, is Get started, else
            the newest change, else nothing.

            THE SEARCH FIELD IS EMITTED HERE, ONCE. Home.render() never
            touches it (it is outside #app-list, which home.js re-renders on
            every WS app event and every keystroke), and this component's own
            renders leave it be: everything beside it that changes (the
            greeting, the actions, the right column) is its own island
            reading its own store. Wired once by Home._wireSearch().
        */}
        <div className="home-sky" data-home-sky="">
          <section id="home-search-bar" className="gh-hero home-hero" data-home-hero="" data-revealed="true">
            <div className="home-hero-words">
              <HeroGreeting />
              {/* PROTOTYPE: held as this device last drew them (head.html, app.css). */}
              <div className="home-hold-greeting gh-hero-title home-hero-title" aria-hidden="true" />
              <div className="relative home-hero-search">
                <SearchIcon
                  className="home-hero-search-glyph absolute start-4 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="home-search-input"
                  type="text"
                  autoComplete="off"
                  placeholder={searchPlaceholder}
                  aria-label={t('home:search.label')}
                  aria-keyshortcuts={HOME_SEARCH_SHORTCUT_KEYS}
                  className="w-full focus:outline-none"
                />
                <button
                  id="home-search-clear"
                  className="hidden absolute end-3 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-500/10 text-base leading-none dark:text-zinc-400"
                  title={t('home:search.clear')}
                  aria-label={t('home:search.clear')}
                >
                  &times;
                </button>
                <HeroSearchKey />
              </div>
              <HeroActions />
              <div className="home-hold-buttons" aria-hidden="true"><span /><span /></div>
            </div>
            <div className="home-hero-aside" data-home-hero-aside="">
              <StartedSection />
              <div className="home-hold-started" aria-hidden="true"><span className="home-hold-title" /><span className="home-hold-card" /><span className="home-hold-card" /></div>
              <HeroLatest />
            </div>
          </section>
        {/*
            #1561's once-per-account explainer stood here, above everything,
            because it was the thing a first-time viewer needed before the
            grid meant anything. #2255 replaced it with the welcome tour,
            which goes on to POINT at the places the banner could only name;
            since #3240 it runs when asked, from Settings. The tour is a
            fixed overlay mounted from Shell.tsx (features/home/tour), not a
            block in this column, so nothing takes its place here: Home opens
            on the widget strip and the grid. The Getting started card that
            sat here for a while (communities, stage 5) is gone too (#4635):
            every new account gets a tour, and its first steps are Get
            started's, a section of its own further down this column
            (./panels/get-started.tsx).
        */}
        {/*
            iOS in-app only: the "Homeroom widget" editing strip, mirroring
            the pinned grid the homescreen widget renders. It lives ABOVE the
            launcher grid rather than inside it — a full-width flow item
            cannot coexist with the explicit cell placement #app-list now
            uses. Stateful (chromeStore), and it ships EMPTY and hidden
            everywhere but the iOS app — see widget-strip.tsx for what the
            component took over from Home._wireWidgetStrip and what it left
            there.
        */}
        <WidgetStrip />
        {/* One Home (#6361): no continue card. The change you last worked on
            is a row of the bell and of Homeroom bot's list. */}
        {/*
            ── AREA 1 of 4: YOUR APPS ─────────────────────────────────

            THE LAUNCHER GRID. Every child is placed at an explicit
            (column, row) cell by Home.render() — so a viewer's arrangement
            can have holes in it, exactly like a phone home screen. Nothing
            here flows.

            FOUR COLUMNS AT EVERY WIDTH, and two rows by default. It was
            `grid-cols-4 sm:grid-cols-5` until THE UI OVERHAUL: a launcher
            reads as a launcher at phone density, and a second breakpoint
            bought a fifth column at the price of a whole second stored
            layout per viewer (see the note this removed in
            features/home/home-layout.js). The desktop grid is width-capped
            by .home-column rather than stretched, so four columns there are
            four bigger tiles, not four tiny ones with a gulf beside them.
            HomeLayout.COLS mirrors this and tests/home-layout-model.test.js
            greps both files.

            `grid-auto-rows` and `position: relative` (needed by the
            drag-time grid overlay) live in app.css. How many rows the
            collapsed grid draws is Home.visibleRowBudget: as many as fit in
            the first two-thirds of the screen, floored at
            HomeLayout.DEFAULT_ROWS. Either way it is a cap on what is SHOWN,
            never on what a viewer may have — a ninth app grows the grid
            rather than being stranded.

            NO TOP PADDING ON THIS SECTION. It used to carry `pt-1.5 sm:pt-2`
            on top of the `pt-1.5 sm:pt-2` #app-list already has, so the first
            row of tiles sat a doubled gutter below the header for no reason
            anybody could point at. The grid keeps its own — and it has to,
            because `.home-grid-overlay`'s inset mirrors #app-list's padding
            EXACTLY (app.css says so, twice, once per breakpoint) and
            Home._rectForCell measures those overlay cells to land a committed
            drop. Trim the padding here, never there.
        */}
        <section id="home-apps-section" className="px-3" hidden={noApps}>
          {/*
              The area's label, in the same treatment the two below it use —
              see ./panels/ui.tsx's SectionHeading for why every area on this
              screen is now "grey label, then the thing". It was "Your apps",
              then "Shortcuts" once the UI overhaul gave your communities
              (every project you are in) the Communities tab, which left this
              set as what it always was: the apps you keep a tile for. It is
              "My apps" since #4187, in the sentence case of Recents and
              Discover. The rest of the product names the set the same way
              (the tile menus' "Add to My apps", the browse screen's badge),
              because two names for one collection is worse than either.
          */}
          <SectionHeading
            action={grid.editing ? (
              /* The screen's one job while the tiles wiggle is arranging them,
                 and "Done" is its primary action. The treatment is BrowseLink's
                 own: 14px semibold in the accent, riding the heading row the way
                 Discover's link does. "Add other apps" rides beside it (#4669; #5959 named it): the
                 mode's second entry, opening the same sheet the tile menu's
                 "Add to My apps" opens, so growing the shelf does not cost the
                 trailing tile its place.

                 #5825: otherwise the seat carries New project whenever the
                 folded grid holds its trailing tile back — the grid draws no
                 tile then, and this is where the one Create control on the
                 screen rides, the way Discover's "See all" rides its heading.
                 With few apps, or unfolded, the tile ends the grid and the
                 heading has no action. `heldBack` is never true while
                 editing, so the two branches cannot both draw.

                 Each of the row's links is 32px tall (min-h-8), the height of
                 the label's own Show all link, so the row is one height in
                 both states and the grid under it does not jump on entering
                 Edit (phone review, 23 Nov 2026: 54px, then 39). */
              <span className="flex items-center gap-4">
                <button
                  type="button"
                  className="home-edit-add shrink-0 flex min-h-8 items-center text-[14px] font-semibold text-[color:var(--accent)] hover:underline whitespace-nowrap un-touch-target"
                  aria-label={t('home:edit.addTile')}
                  onClick={() => { openAddAppsSheet(); }}
                >
                  <span className="whitespace-nowrap">{t('home:edit.addTile')}</span>
                </button>
                <button
                  type="button"
                  className="home-edit-done shrink-0 flex min-h-8 items-center text-[14px] font-semibold text-[color:var(--accent)] hover:underline whitespace-nowrap un-touch-target"
                  aria-label={t('home:edit.done')}
                  onClick={() => { (window as any).Home?.setEditing?.(false); }}
                >
                  <span className="whitespace-nowrap">{t('home:edit.done')}</span>
                </button>
              </span>
            ) : (canEdit || grid.create?.heldBack) ? (
              /* #5871: "Edit" is edit mode's own door. A hold on a tile used
                 to start it beside the tile's menu, so one press showed both;
                 a hold is the menu alone now, and arranging is asked for
                 here (or from the menu's "Edit My apps"). Shown only on the
                 grid view with a tile of your own to arrange. */
              <span className="flex items-center gap-4">
                {canEdit ? (
                  <button
                    type="button"
                    className="home-edit-start shrink-0 flex min-h-8 items-center text-[14px] font-semibold text-[color:var(--accent)] hover:underline whitespace-nowrap un-touch-target"
                    aria-label={t('home:edit.startLabel')}
                    onClick={() => { (window as any).Home?.setEditing?.(true); }}
                  >
                    <span className="whitespace-nowrap">{t('home:edit.start')}</span>
                  </button>
                ) : null}
                {grid.create?.heldBack ? <CreateCompact view={grid.create} /> : null}
              </span>
            ) : null}
          >
            {/* The label and the chevron after it are one thing to press, which unfolds the grid and folds it again.
                Down while rows are held back; up once they are out and
                folding would hide some; plain words when neither. */}
            {/* A search lists every project of yours that matches, pinned
                or not (Home.isYours), so its heading says that (phone
                review #13): "Pinned projects" over an unpinned one was
                wrong, beside "Your communities" under it. */}
            {grid.view === 'search' ? t('home:grid.headingSearch') : moreCount > 0 ? (
              /* "Show all 17", no noun: the heading it ends names them, and
                 "apps" there was a third name for one thing (phone review,
                 23 Nov 2026). Its accessible name says what it shows. */
              <WipHeadMore id="home-apps-see-all" direction="down" expanded={false} label={t('home:grid.showAllProjects', { count: moreCount })} pill={t('home:grid.showAllCount', { count: moreCount })} onClick={() => { foldApps(false); }}>
                {t('home:grid.headingProjects')}
              </WipHeadMore>
            ) : canFold ? (
              <WipHeadMore id="home-apps-see-less" direction="up" expanded label={t('home:grid.seeLess')} pill={t('home:grid.seeLess')} onClick={() => { foldApps(true); }}>
                {t('home:grid.headingProjects')}
              </WipHeadMore>
            ) : t('home:grid.headingProjects')}
          </SectionHeading>
          {/* The grid is one card (WipCard, ./wip-kit.tsx). It has no
              "Show all" line: See all rides the heading. */}
          <WipCard>
          <AppGrid />
          </WipCard>
        </section>
        </div>
        {/*
            A SEARCH NOTHING ANSWERS IS AN IDEA (./search-make.tsx, #5928):
            under the grid's own no-match line, once your communities and
            Communities to join have none either, Make opens "What do you
            want to make?" with the words typed in. Null in the prerender.
        */}
        <HomeSearchMake />
        {/* Challenges' row. Get started stood here until the welcome hero
            took it into its right column (18 Dec 2026). While point
            challenges are paused (../leaderboard/challenges-paused.ts) Home
            draws no Challenges section at all, not even its loading
            placeholder, and /api/home-panels sends no panel for one. The row
            stays so its `display: contents` and ordering rules keep their
            markup. */}
        <div id="home-row" className="home-row">
          {CHALLENGES_PAUSED ? null : <ChallengesSection />}
        </div>
        {/*
            ── AREAS 2-4: DISCOVER, WAITLIST, VERIFY, CHALLENGES ──────

            Discover moved up (#4937): it follows the launcher directly, so
            the community cards are on the first screen instead of a scroll
            below two cards that most viewers had already settled. The
            launcher's cap (Home.APPS_VIEWPORT_FRACTION, now a half) leaves
            the rail peeking under "Show all N apps".

            These were WIDGETS until THE UI OVERHAUL — draggable blocks
            placed on the launcher canvas alongside the app tiles, each with
            its own footprint, its own anchor cell and a per-column-count
            size table. They are fixed sections in a fixed order now, and the
            drag gesture applies to app tiles alone.

            What that bought: the home screen has a shape you can describe.
            "Your apps, then what to try next, then what the group is working
            towards" is a page; the same things at wherever-you-dropped-them
            was a canvas with no reading order, and it made every one of them
            optional in a way none of them are.

            CREATE APP WAS A FOURTH SECTION HERE, below Challenges. It is the
            launcher grid's trailing tile now (./create-tile.tsx, placed by
            Home.render()), as the prototype draws it: making an app is a
            thing you do from your shelf of apps, not a destination two
            sections further down. `#home-create-section` went with it
            (tests/shell-id-inventory.test.js records why).

            Each renders its own host now (./panels/sections.tsx) from a view
            model HomePanels.render() pushes — the `innerHTML` hosts and the
            `_stampState` pass that mirrored each block's state up onto them
            went together. Both still ship EMPTY and un-hidden: the panels
            cache is fetched, so drawing anything at hydration would disagree
            with the prerendered document.

            `data-panel-slot` rides along from the grid host each one
            replaces. It names WHICH block a host is for, which is as true of
            a section as it was of a cell, and it is the hook everything
            outside this file already selects on: the dapp.json checks and
            the screenshot assertions. That selector is why the block's own
            state attributes appear on the host as well as on the block — one
            model now feeds both, rather than a second pass copying one to
            the other.
        */}
        {/*
            YOUR COMMUNITIES THAT MATCH THE SEARCH (./pinned-communities.tsx
            HomeCommunityMatches). Home no longer lists your communities:
            they are the Communities tab's page (`#communities`,
            ../communities/). The section is hidden until something is typed
            in the field above, so a search here still finds them. It stays
            mounted, since it is what reads the pins.
        */}
        <HomeCommunityMatches />
        {/*
            A PRIVATE MEMBER'S WAITLIST CARD (./waitlist-card.tsx): an invite
            link let them into their group's apps, and this is where they join
            the waitlist to make their own. Nothing in the prerender; it draws
            once the shell knows who is signed in. Their Home has no
            Challenges (src/routes/home-panels.js leaves it out).
        */}
        <WaitlistCard />
        {/*
            "VERIFY YOUR ACCOUNT" (./verify-card.tsx): a member the
            verified-identity rule holds to it adds a phone here, or links
            GitHub and X. Nothing in the prerender, like the card above.
        */}
        <VerifyCard />
        <HomeJoin />
        <HomeFooter people={<HomeMonth />} />
        {/*
            THE "YOU" AREA IS GONE, and Profile did not go with it. A fifth
            area held one row — an avatar, "Profile", "Your points, settings
            and account" — as the entrance the retired hamburger took away.
            The chip's menu has carried that entrance since #1443: a "You"
            group with #switcher-row-profile and #switcher-row-settings in
            it, pinned by the destination-order check in dapp.json. So the
            row was a second door to the same screen, on the one screen
            people open to reach their apps, and the design's own answer is
            a Profile tab in a bottom bar rather than a card at the foot of
            the launcher.

            App.applyUserAvatar went with it: Home's pair was the only one
            left (the header chip's copy was retired in the same #1443
            round), so the function had no nodes to write to. Profile's own
            editor re-reads the picture from App.user when it saves.
        */}
        {/*
            #home-panels — the widgets' FALLBACK host — is gone with the
            placement it existed for. It caught the moment before the first
            grid paint and the active-search view, because a widget that
            lived IN the grid vanished whenever the grid did. The two
            sections above are outside #app-list and never re-rendered by a
            search keystroke, so there is nothing left to catch.
        */}
        </div>
      </div>
    </main>
  );
}
