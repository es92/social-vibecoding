'use strict';

// D (18 Oct 2026) — on a desktop, from 768px, the rail is one sidebar of
// rows: Home, Discover and Messages, then your communities under a
// Communities heading (five, then the Communities tab as their "All 13
// communities" row), then Pinned and Recent apps, and you at the foot. The
// header's name is a name there, not the switcher, and All communities has a
// search at its head the heading's hover search opens. v3 (212px, its nested
// rows, All communities as one page) is ./desktop-sidebar-nested.test.js.
//
// What is pinned, each a way it could quietly go back:
//
//   1. WHICH FIVE: this device's order, a community opened from outside it
//      coming in at the top, a listed one never moving, only yours listed.
//   2. THE MARKUP: the section between Messages and the Communities tab, its
//      heading and search in the prerender and no rows; the All row's face.
//   3. THE PRESSES: a row switches in place; the lit one climbs its page and
//      stops at its Hub; the search asks the screen to focus its box.
//   4. THE WIDTH: one 768px block in app.css, after the rail's own; the
//      phone's bar untouched below it, the header's switcher there too.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const RAIL = 'frontend/src/features/nav/rail-communities.tsx';

test('which five: this device\'s order, then the most recently active of yours', () => {
  const { railCommunities, noteOpened, RAIL_COMMUNITIES } = loadTsx(RAIL);
  assert.equal(RAIL_COMMUNITIES, 5);
  const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual(railCommunities([], null), [], 'nothing before the list is read');
  assert.deepEqual(railCommunities([], list), ['a', 'b', 'c', 'd', 'e'], 'the most recently active, to begin with');
  assert.deepEqual(railCommunities(['f', 'x', 'b'], list), ['f', 'b', 'a', 'c', 'd'],
    'the kept order first, less a community you left (x), then the rest');
  // Opening one from outside the five brings it in at the top; the last goes.
  assert.deepEqual(noteOpened(['a', 'b', 'c', 'd', 'e'], 'g', list), ['g', 'a', 'b', 'c', 'd']);
  // Unless its app is still running: then the last one whose app is not.
  assert.deepEqual(noteOpened(['a', 'b', 'c', 'd', 'e'], 'g', list, 5, ['e']), ['g', 'a', 'b', 'c', 'e']);
  assert.deepEqual(noteOpened(['a', 'b', 'c', 'd', 'e'], 'g', list, 5, ['d', 'e', 'c']), ['g', 'a', 'c', 'd', 'e']);
  assert.deepEqual(noteOpened(['a', 'b'], 'g', list, 5, ['a', 'b']), ['g', 'a', 'b'], 'room for it, nothing goes');
  // A listed one keeps its row, so nothing moves under the pointer.
  assert.equal(noteOpened(['a', 'b', 'c', 'd', 'e'], 'c', list), null);
  // A page you are only visiting is not one of yours.
  assert.equal(noteOpened(['a', 'b'], 'stranger', list), null);
  assert.equal(noteOpened(['a', 'b'], null, list), null);
});

// 10 Dec 2026: the sidebar's middle (the pinned and the recent communities)
// scrolls, and its ends do not (frontend/src/features/nav/rail-scroll.tsx;
// the layout itself in tests/desktop-sidebar-short-height-browser.test.js).
test('the middle that scrolls: which edges fade, how far a row is brought into view, how much of the pill it hides', () => {
  const { railScrollEdges, railScrollTo, RAIL_SCROLL_FADE_PX, RAIL_SCROLL_CLASS } = loadTsx('frontend/src/features/nav/rail-scroll.tsx');
  assert.equal(RAIL_SCROLL_CLASS, 'platform-rail-scroll');
  assert.equal(RAIL_SCROLL_FADE_PX, 20);
  assert.deepEqual(railScrollEdges(0, 300, 300), { above: false, below: false }, 'it fits: no fade');
  assert.deepEqual(railScrollEdges(0, 500, 300), { above: false, below: true }, 'at the top: more below');
  assert.deepEqual(railScrollEdges(100, 500, 300), { above: true, below: true }, 'in the middle: both');
  assert.deepEqual(railScrollEdges(200, 500, 300), { above: true, below: false }, 'at the end: more above');
  const view = { scrollTop: 100, clientHeight: 300, scrollHeight: 800 };
  assert.equal(railScrollTo({ top: 200, bottom: 238 }, view), null, 'in view: it stays where the reader put it');
  assert.equal(railScrollTo({ top: 50, bottom: 88 }, view), 30, 'above: up to it, clear of the fade');
  assert.equal(railScrollTo({ top: 500, bottom: 538 }, view), 258, 'below: down to it, clear of the fade');
  assert.equal(railScrollTo({ top: 0, bottom: 38 }, view), 0, 'the first row needs no room from a fade');
  assert.equal(railScrollTo({ top: 762, bottom: 800 }, view), 500, 'nor does the last');
  const { railClip } = loadTsx('frontend/src/features/nav/tab-bar.tsx');
  assert.equal(railClip({ y: 200, h: 38 }, 150, 300), null, 'a row in the band: the pill is whole');
  assert.deepEqual(railClip({ y: 140, h: 38 }, 150, 300), { top: 10, bottom: 0 }, 'cut at the top as the row is');
  assert.deepEqual(railClip({ y: 430, h: 38 }, 150, 300), { top: 0, bottom: 18 }, 'cut at the foot');
  assert.deepEqual(railClip({ y: 600, h: 38 }, 150, 300), { top: 0, bottom: 38 }, 'scrolled out: hidden');
  const bar = read('frontend/src/features/nav/tab-bar.tsx');
  assert.match(bar, /if \(node && node !== bar && node === middle\) \{\n\s+x -= node\.scrollLeft;\n\s+y -= node\.scrollTop;/,
    'a lit row in the middle is placed where it is scrolled to');
  assert.match(bar, /clipPath: `inset\(\$\{marker\.clip\.top\}px 0 \$\{marker\.clip\.bottom\}px 0\)`/);
  assert.match(bar, /<RailScroll key="recents">\s*<RailPinned \/>\s*<RailCommunities shown=\{railShown\} \/>\s*<\/RailScroll>/);
});

test('the markup: the section follows the Communities row and comes before you, its heading and search prerendered', () => {
  const html = renderComponent('frontend/src/features/nav/tab-bar.tsx', 'PlatformTabs', {});
  const at = (id) => html.indexOf(`id="${id}"`);
  // The Communities row, then Recents under it: the pinned ones first.
  assert.ok(at('platform-tab-messages') < at('platform-tab-workshop'), 'Communities is under Messages');
  assert.ok(at('platform-tab-workshop') < at('platform-rail-pinned'), 'then the pinned ones');
  assert.ok(at('platform-rail-pinned') < at('platform-rail-communities'));
  assert.ok(at('platform-rail-communities') < at('platform-tab-me'));
  assert.match(html, /<div id="platform-rail-communities" class="platform-rail-communities" role="group" aria-labelledby="platform-rail-communities-label">/);
  assert.match(html, new RegExp(`<span id="platform-rail-communities-label" class="platform-rail-head-label">${message('core:rail.communities')}</span>`));
  // One Home (#6361): the search is Home's, so the link names Home.
  assert.match(html, new RegExp(`<a id="platform-rail-search" class="platform-rail-search" href="/" aria-label="${message('core:rail.search')}"`));
  assert.doesNotMatch(html, /data-rail-community=/, 'no rows before the community list is read');
  // The Communities row is a row like the others: its glyph and its word.
  // It was the section's "All 13 communities" row, under the list.
  const tab = html.slice(at('platform-tab-workshop'), html.indexOf('</a>', at('platform-tab-workshop')));
  assert.match(tab, new RegExp(`<span class="platform-tab-label">${message('core:tabs.communities')}</span>`));
  assert.doesNotMatch(tab, /platform-tab-all-glyph|platform-tab-all-label|platform-tab-all-votes/);
  assert.doesNotMatch(tab, /platform-tab-votes/, 'a zero says nothing');
  // Its text is its name.
  assert.doesNotMatch(tab.slice(0, tab.indexOf('>')), /aria-label=/);
});

test('the Communities row says Communities, with no count of how many you are in', () => {
  // It was the section's All row ("All 13 communities", audit Y04); its page
  // lists them, so the row is the tab's own word at every width.
  const tab = read('frontend/src/features/nav/tab-bar.tsx');
  assert.doesNotMatch(tab, /core:rail\.all|allCount|RAIL_COMMUNITIES/);
  assert.equal(message('core:tabs.communities'), 'Communities');
  const core = JSON.parse(read('frontend/locales/en/core.json'));
  assert.ok(!('rail.all_other' in core) && !('rail.all_one' in core), 'the counted words left the catalog with the row');
});

test('the presses: a row switches in place, the lit one climbs to its Hub and stops', () => {
  const src = read(RAIL);
  // From its app, the row goes to its page; on its page, up the page.
  // A press is a place switch, a cut like the tabs (pressPlace, 1 Nov 2026).
  assert.match(src, /if \(onPage === slug\) pressLitTab\(screen, \{ stopAtCommunity: true \}\);\s*else pressPlace\(\(\) => goToCommunity\(slug\)\);/);
  assert.match(src, /const href = `#app\/\$\{encodeURIComponent\(slug\)\}\/workshop`;[\s\S]*?href=\{href\}/, 'a modified click opens its page');
  assert.match(src, /onPage: screen === 'app-view' && tab === 'workshop' \? scoped : null,/);
  // The ladder's root step is All communities; the row stops short of it.
  const calls = [];
  const mod = loadTsx('frontend/src/features/workshop/tab-ladder.ts', {
    stubs: { './community-scope': { goToCommunity: (slug) => calls.push(slug) } },
  });
  const had = { window: global.window, document: global.document };
  global.window = {
    App: { currentApp: 'notes' },
    AppView: { _onProjectPage: () => true },
    location: { hash: '' },
    PlatformUI: { scrollElement: (el) => el },
    matchMedia: () => ({ matches: false }),
  };
  global.document = { getElementById: () => null };
  try {
    assert.equal(mod.pressLitTab('app-view', { stopAtCommunity: true }), 'none');
    assert.deepEqual(calls, [], 'never All communities');
    assert.equal(mod.pressLitTab('app-view'), 'root', 'the tab itself still goes there');
    assert.deepEqual(calls, [null]);
  } finally {
    global.window = had.window;
    global.document = had.document;
  }
});

test('the search: Home, with its search box focused (One Home, #6361)', () => {
  const closed = [];
  const search = loadTsx('frontend/src/features/workshop/communities-search.ts', {
    stubs: { './community-scope': { closeSwitcher: () => closed.push(true) } },
  });
  const had = global.window;
  const asked = [];
  global.window = { Home: { focusSearch: () => asked.push('search') } };
  try {
    search.openCommunitiesSearch();
    search.openCommunitiesSearch();
  } finally {
    global.window = had;
  }
  assert.deepEqual(asked, ['search', 'search'], 'each press focuses Home\'s search');
  assert.equal(closed.length, 2, 'and closes the switcher first');
  const home = read('frontend/src/features/home/home.js');
  assert.match(home, /focusSearch\(\) \{\n\s*if \(typeof App !== 'undefined' && App\.navigateHome\) App\.navigateHome\(\);[\s\S]*?document\.getElementById\('home-search-input'\);[\s\S]*?input\.focus\(/);
  // The Communities screen's own search is gone with its list.
  assert.doesNotMatch(read('frontend/src/features/workshop/index.tsx'), /id="workshop-search"|communitiesSearchStore/);
});

test('the width: one block on every desktop window, from 768px; the phone\'s bar and the header\'s switcher below it', () => {
  const { SIDEBAR_ROWS_QUERY } = loadTsx('frontend/src/features/nav/sidebar-rows.ts');
  // It began at 1024px, but the strip and its column below that were 340px
  // where the sidebar holding the same things is 212px.
  assert.equal(SIDEBAR_ROWS_QUERY, '(min-width: 768px)');
  const css = read('public/css/app.css');
  assert.match(css, /\.platform-rail-communities,\n\.platform-rail-pinned,\n\.platform-rail-scroll \{\n  display: none;\n\}/,
    'nothing of it is drawn outside the block, the middle that scrolls included');
  const at = css.indexOf('@media (min-width: 768px) {\n  /* THE ONE NUMBER THE REST FOLLOWS.');
  assert.ok(at > 0, 'the block');
  // After the rail's own 768px block, so at the same width it wins.
  assert.ok(at > css.indexOf('@media (min-width: 768px) {\n  /* THE BAND AT THE FOOT GOES AWAY ENTIRELY.'), 'after the rail\'s block');
  const block = css.slice(at, css.indexOf('\n}\n', at));
  assert.match(block, /body \{\n    --platform-rail-full: 212px;\n  \}/, 'the token everything placed by the strip reads');
  assert.match(block, /\.platform-rail-communities:hover \.platform-rail-search,\n  \.platform-rail-search:focus-visible \{\n    opacity: 1;/,
    'the search shows over the section');
  assert.match(block, /@media \(hover: none\) \{\n    \.platform-rail-search \{ opacity: 1; \}/, 'and stays where there is no hover');
  assert.match(block, /\.platform-tabs:has\(\.platform-rail-community\[aria-current="page"\]\) #platform-tab-workshop\[aria-current="page"\] \{/,
    'a community\'s own row is lit on its page, not Communities');
  // The header's name: the switcher on a phone, a name beside the sidebar.
  const header = read('frontend/src/features/header/header-title.tsx');
  assert.match(header, /const appSwitch = communityPage && !sidebarRows;/);
  assert.doesNotMatch(header, /allAppsSwitcher/, 'the Communities screen\'s switcher left with its list (One Home, #6361)');
  // The tab's own name is its word, plus the votes waiting, at every width.
  const bar = read('frontend/src/features/nav/tab-bar.tsx');
  assert.match(bar, /\? communitiesAriaLabel\(votes\)/);
  // v3: there is no section column beside the sidebar, which nests the
  // places; since the strip went, there is none at all.
  assert.ok(!fs.existsSync(path.join(ROOT, 'frontend/src/features/nav/section-column.tsx')), 'the column is gone');
  assert.doesNotMatch(read('frontend/src/Shell.tsx'), /SectionColumn|platform-section-column/);
});

test('the apps: none apart from their communities; the pinned group, above them under Recents, only while something is pinned', () => {
  const bar = read('frontend/src/features/nav/tab-bar.tsx');
  assert.doesNotMatch(bar, /StripApps/, 'no Pinned and Recent apps sections');
  const src = read('frontend/src/features/nav/rail-pinned.tsx');
  assert.match(src, /<span id="platform-rail-pinned-label" className="platform-rail-head-label">\{t\('core:rail\.pinned'\)\}<\/span>/);
  assert.match(src, /useHiddenClass\(ref, items\.length === 0 && !drop\);/);
  const css = read('public/css/app.css');
  assert.match(css, /\.platform-rail-pinned:not\(\.hidden\) \{\n    display: flex;/, 'drawn in the block once shown');
  // One Home (#6361): one Recents heading over the pinned group and the
  // rest; the rest's own heading hides while the group carries it.
  assert.equal(message('core:rail.pinned'), 'Recents');
  assert.match(css, /#platform-rail-pinned:not\(\.hidden\) \+ #platform-rail-communities > \.platform-rail-head \{ display: none; \}/);
});

test('#6025: the community rows drag onto Pinned apps while Home is on show', () => {
  const mod = loadTsx(RAIL);
  assert.equal(mod.RAIL_DRAG_ITEMS, '.platform-rail-community[data-rail-community]',
    'the rows, not their App line or the places under them');

  // A rendered row carries the slug the recognizer reads, and its open tag is
  // unchanged: the browser's own link drag, which would otherwise take the
  // pointer, is refused on the node (a ref) rather than as an attribute.
  const html = renderComponent(RAIL, 'RailCommunityRow', {
    slug: 'block-game',
    here: { sidebarRows: true, screen: 'home-screen', onPage: null, onApp: null, live: [] },
  });
  assert.match(html, /data-rail-community="block-game"/);
  assert.doesNotMatch(html, /draggable/, 'no attribute on the row');

  const src = read(RAIL);
  assert.match(src, /const dragToHome = !pin && sidebarRows && screen === 'home-screen';/,
    'a section row, and only while Home is on show');
  assert.match(src, /ref=\{\(el\) => \{\n {10}if \(el\) el\.draggable = !dragToHome;/,
    'the node refuses the link drag while the row can be dragged onto My apps');
  assert.match(src, /const onHome = here\.sidebarRows && here\.screen === 'home-screen';/,
    'only while the sidebar holds and Home is the screen on show');
  assert.match(src, /ref=\{railRef\}/, 'the section the recognizer attaches to');
  assert.match(src, /_attachDiscoverPlacement\?\.\(el, \{ itemSelector: RAIL_DRAG_ITEMS \}\)/);
  assert.match(src, /return Home\?\._attachDiscoverPlacement\?\.\([^)]*\) \|\| undefined;/,
    'leaving Home, or dropping below 768px, hands the detach back');
  const section = src.slice(src.indexOf('export function RailCommunities'));
  assert.match(section, /id="platform-rail-communities"/);
  assert.doesNotMatch(section, /platform-rail-pinned[\s\S]*_attachDiscoverPlacement/,
    'a pinned row keeps its own drag-out to unpin');

  const css = read('public/css/app.css');
  assert.match(css, /\.platform-rail-community\.un-reorder-ghost \{\n    background: var\(--bg-primary\);\n    border-radius: 10px;\n  \}/,
    'the floating copy is solid, so it reads over the grid');
});

test('one icon column, and every row fades its tint in (9 Dec 2026)', () => {
  const css = read('public/css/app.css');
  // A community's 22px tile stands centred on the rows' 18px glyph column:
  // the padding gives up the half tile it overhangs, the gap takes the other.
  assert.match(css, /html:root #platform-tabs:is\(:not\(\.platform-tabs-folded\), \.platform-tabs-peek\) \.platform-rail-community \{\n    padding-inline-start: calc\(var\(--wip-nav-row-pad\) - \(var\(--wip-nav-tile\) - var\(--wip-nav-ic-size\)\) \/ 2\);\n    gap: calc\(var\(--wip-nav-row-gap\) - \(var\(--wip-nav-tile\) - var\(--wip-nav-ic-size\)\) \/ 2\);\n  \}/,
    'the tile is centred on the glyphs\' column, its name with the top rows\' names');
  // The pointer's tint and a row's colour change over about a seventh of a
  // second, on every row kind, and at once under reduced motion.
  assert.match(css, /html:root #platform-tabs :is\(\.platform-tab, \.platform-rail-settings, \.platform-rail-community, \.dev-ws-place, \.platform-rail-sub, \.platform-rail-pin\) \{\n  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;\n\}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  html:root #platform-tabs :is\(\.platform-tab, \.platform-rail-settings, \.platform-rail-community, \.dev-ws-place, \.platform-rail-sub, \.platform-rail-pin\) \{ transition: none; \}\n\}/,
    'the system\'s reduced motion changes at once');
  assert.match(css, /html:root:where\(\[data-motion="reduce"\]\) #platform-tabs :is\(\.platform-tab, \.platform-rail-settings, \.platform-rail-community, \.dev-ws-place, \.platform-rail-sub, \.platform-rail-pin\) \{ transition: none; \}/,
    'and so does Homeroom\'s own setting');
});
