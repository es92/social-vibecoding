// Home's first paint is its final shape (#10, and the web half of #1, on the
// polish board of 19 Oct 2026).
//
// A cold load drew Home in skeletons and then rearranged it: the grid's real
// rows and "Show all 21 apps" pushed Discover and Challenges down, Discover
// grew from its heading into a card, the Challenges heading changed words,
// the desktop sidebar's community rows arrived 185px tall over "All 31
// communities", the tab bar renamed its fifth tab and found its community,
// and the challenge art arrived a frame after its card. Measured on a desktop
// at one layout shift of 0.0585 on every cold load. This file pins each part
// of the fix:
//
//   1. the heights this device last drew at, kept (lib/first-paint-reserve.ts)
//      and put on <html> before the first paint (the head's inline script),
//      held by app.css only while a box is still a skeleton;
//   2. HomePanels' first paint waits for both reads, and the sections hold a
//      skeleton and the heading's box (not its words) until then;
//   3. the tab bar's viewer and the sidebar's list of communities applied in
//      the same task as hydration (lib/shell-snapshot-apply.ts);
//   4. the challenge art: precached, decoded before the cards draw, sized;
//   5. the welcome hero's late parts (26 Dec 2026): the greeting, the buttons
//      and what stands with the words are held by name (`data-home-hold`), each
//      by a placeholder in its own classes, so Pinned apps does not move;
//   6. the desktop sidebar's Recents (27 Dec 2026): its heading stood over
//      nothing until the bundle ran, about two seconds. It is held by its
//      number of rows (`data-rail-wait`), counted in the lists the rows are
//      drawn from. Their places are measured in Chromium by
//      tests/desktop-sidebar-short-height-browser.test.js.
//
// The layout-shift numbers themselves need a browser; the proposal's history
// records them (CLS 0.038 → 0 on a desktop, 0.084 → 0 on a phone, in Chrome).
//
// Run with: node --test tests/home-first-paint.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { PANELS_SRC, HOME_RAW, PANELS_RAW } = require('./helpers/home-modules');
const { installPanelsStore } = require('./helpers/home-grid-store');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { englishPlatformI18n } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const RESERVE = 'frontend/src/lib/first-paint-reserve.ts';
const SECTIONS = 'frontend/src/features/home/panels/sections.tsx';
const SCOPE = 'frontend/src/features/workshop/community-scope.ts';
const APPLY = 'frontend/src/lib/shell-snapshot-apply.ts';
const NAV_STORE = 'frontend/src/features/nav/nav-store.js';
const HEAD = read('frontend', 'src', 'head.html');
const CSS = read('public', 'css', 'app.css');

function fakeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test.afterEach(() => {
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.fetch;
});

// ── 1. The heights, kept and held ──────────────────────────────────────

/** The head's inline script, as it ships. */
const headScript = (() => {
  const at = HEAD.indexOf("localStorage.getItem('usernode.first-paint.v1')");
  assert.ok(at !== -1, 'the head reads the kept heights');
  const start = HEAD.lastIndexOf('<script>', at) + '<script>'.length;
  return HEAD.slice(start, HEAD.indexOf('</script>', at));
})();

function runHead({ storage, width = 1440, height = 900, textSize = null, lang = 'en', cookie = '', protocol = 'https:', pathname = '/', hash = '', hour = 9 }) {
  const props = {};
  const classes = new Set();
  let hold = null;
  let rail = null;
  const links = [];
  const root = {
    lang,
    getAttribute: (n) => (n === 'data-text-size' ? textSize : null),
    setAttribute: (n, v) => {
      if (n === 'data-rail-wait') { rail = v; return; }
      assert.equal(n, 'data-home-hold');
      hold = v;
    },
    style: { setProperty: (k, v) => { props[k] = v; } },
    classList: { add: (c) => classes.add(c) },
  };
  class At extends Date { getHours() { return hour; } }
  const sandbox = { window: { innerWidth: width, innerHeight: height }, document: { documentElement: root, cookie, createElement: () => ({}), head: { appendChild: (el) => links.push(el) } }, location: { protocol, pathname, hash }, localStorage: storage, JSON, Number, isFinite, Date: At };
  vm.runInNewContext(headScript, sandbox);
  return { props, classes, hold, rail, links };
}

// The placeholder is the tile's own size (27 Nov 2026): on a phone its three rows lie on the grid's rows and fill the
// card exactly (7 Dec 2026: three, the rows the folded launcher draws). From 768px the tiles are icons (18 Dec 2026), and
// so is the placeholder since 26 Dec 2026: it had stayed four wide cards a row, where up to nine icons land.
test('Pinned projects\' placeholder lies on the grid\'s rows, at today\'s tile size', () => {
  const at = CSS.indexOf('html:root #app-list:not([data-view]) > .tile-skeleton {');
  assert.ok(at !== -1, 'the placeholder\'s own rule');
  assert.match(CSS.slice(at, CSS.indexOf('}', at) + 1), /grid-row: span 3;\s*grid-auto-rows: var\(--home-cell-h\);/);
  const rest = CSS.slice(at);
  assert.match(rest, /\.tile-skeleton > \.tile-skeleton-card \{\s*background-color: var\(--one-surface\);\s*box-shadow: inset 0 0 0 1px var\(--one-hair\);/,
    'on a phone each placeholder is a card');
  assert.match(rest, /@media \(max-width: 639\.98px\) \{[^@]*html:root #app-list:not\(\[data-view\]\) \{ min-height: calc\(3 \* var\(--home-cell-h\) \+ 1\.875rem\); \}/);

  // From 768px: the real grid's own columns, gap, icon and padding, read off its rules.
  const list = 'html:root #home-screen #home-apps-section #app-list';
  const rule = (selector, from = 0) => {
    const start = CSS.indexOf(`${selector} {`, from);
    assert.ok(start > 0, selector);
    return CSS.slice(start, CSS.indexOf('}', start));
  };
  const grid = rule(list);
  const wait = rule(`${list} > .tile-skeleton`);
  for (const part of ['grid-template-columns: repeat(auto-fill, 104px);', 'gap: 6px 8px;']) {
    assert.ok(grid.includes(part) && wait.includes(part), part);
  }
  assert.match(wait, /grid-row: span 2; height: calc\(2 \* var\(--home-cell-h\) \+ 6px\); overflow: hidden;/, 'two rows, as the folded grid (Home.WIDE_ROWS)');
  assert.match(CSS, /#app-list:not\(\[data-view\]\) \{\s*min-height: calc\(2 \* var\(--home-cell-h\) \+ 6px\);/, 'and the grid holds those two rows');
  assert.match(rule(`${list} > .app-card`), /gap: 8px;\s*padding: 8px 4px 6px;/);
  assert.match(rule(`${list} > .tile-skeleton > .tile-skeleton-card`), /gap: 8px; padding: 8px 4px 6px; background: none;/);
  assert.match(rule(`${list} > .app-card > .relative > .app-icon-tile`), /width: 64px; height: 64px; border-radius: 17px;/);
  assert.match(rule(`${list} .tile-skeleton-card > :first-child`), /width: 64px; height: 64px; border-radius: 17px;/);
});

// Three more placeholders are the size of what lands (27 Nov 2026): Challenges' held label row is the linked label's
// 54px, the inbox placeholder leads with the heading's own box, and a Featured card's words are a real card's height.
// Each was shorter, so what was under it dropped when the real part arrived (16px, 40px, and 4px a row of covers).
test('Challenges\', the inbox\'s and Featured\'s placeholders hold what lands under them', () => {
  assert.match(CSS, /html:root #home-screen #home-challenges-section\.home-section-pending > \.home-area-label \{ min-height: 3\.375rem; \}/);
  assert.match(CSS, /html:root #home-screen #home-apps-section > \.home-area-label \{ min-height: 3\.375rem; \}/, 'the height a label row with its link has');
  // "Show all" has 6px of padding of its own: taken back in the row, or the tiles move 5.5px when it arrives.
  assert.match(CSS, /\.wip-head-more:has\(> \.wip-fold-pill\) \{ gap: 0\.625rem; padding-block: 0\.1875rem; \}/);
  assert.ok(CSS.includes('html:root #home-screen #home-apps-section > .home-area-label .wip-head-more { margin-block: -0.1875rem; }'));
  // The placeholder's leading line is named in the heading's own rules, on a phone and from 768px.
  const lead = 'html:root #messages-screen .messages-list-pane .messages-list-scroll > .loading-shape::before';
  const head = 'html:root #messages-screen .messages-list-pane .messages-section-head';
  assert.ok(CSS.includes(`${lead} { content: "\\00A0"; display: block; }`), 'an empty line, a block');
  assert.ok(CSS.includes(`${head},\n${lead} {\n  padding: 15px 6px 8px;`), 'the heading\'s box on a phone');
  assert.ok(CSS.includes(`  ${head},\n  ${lead} { padding: 16px 6px 8px; }`), 'and from 768px');
  // Featured on the Communities page is Home's rows since 25 Dec 2026 (home/featured-rows.tsx): a larger card's words
  // are 200px and the others' 181px, More apps' own.
  assert.ok(CSS.includes('.home-h-grid .cm-card-skel[data-cm-size="lead"] .cm-card-skel-body { height: 200px; }'));
  assert.ok(CSS.includes('.home-h-grid .cm-card-skel-body { height: 181px; }'));
});

// 27 Dec 2026: a placeholder stands still, and a cover over an empty card read as a finished card with nothing in it.
test('an app card on its way draws what every loaded card has, on the elements it already had', () => {
  const { CommunityCardSkeleton } = loadTsx('frontend/src/features/communities/card.tsx');
  assert.equal(renderToHtml(createElement(CommunityCardSkeleton, {})),
    '<span class="cm-card cm-card-skel" aria-hidden="true"><span class="cm-card-pic"></span><span class="cm-card-skel-body"></span></span>');
  const at = CSS.indexOf('.home-h-grid .cm-card-skel-body {\n');
  const words = CSS.slice(at, CSS.indexOf('}', at));
  // The name, the members and the collaborators' line, each with its two round ends, and the face.
  assert.equal((words.match(/radial-gradient\(/g) || []).length, 7);
  assert.equal((words.match(/linear-gradient\(/g) || []).length, 3);
  assert.match(CSS, /\.home-h-grid \.cm-card-skel-body::before \{\s*content: ""; position: absolute; top: calc\(-1 \* var\(--sk-up\)\);/, 'the icon, over the cover\'s foot');
  assert.match(CSS, /\.gh-shared-grid \.cm-card-skel \.cm-card-pic::after \{/, 'the signed-out list has it in the cover\'s middle');
});

test('the head and the module keep the same record: key, size and property names', () => {
  const reserve = loadTsx(RESERVE);
  assert.equal(reserve.RESERVE_KEY, 'usernode.first-paint.v1');
  assert.equal(reserve.reserveKey({ innerWidth: 1440, innerHeight: 900 }, null), '1440x900|normal');
  assert.equal(reserve.reserveKey({ innerWidth: 390, innerHeight: 844 }, 'large'), '390x844|large');
  assert.match(headScript, /window\.innerWidth \+ 'x' \+ window\.innerHeight \+ '\|'\s*\+ \(root\.getAttribute\('data-text-size'\) \|\| 'normal'\)/,
    'the head builds the same key');
  const at = HEAD.indexOf(headScript);
  assert.ok(HEAD.indexOf('window.Display = ') < at, 'after the Display module has put the text size on <html>');
  assert.ok(HEAD.indexOf('name="viewport"') < at, 'and after the viewport meta, so the width is the page\'s');
});

test('the head puts a kept size on <html>, and nothing without one', () => {
  const sizes = { '1440x900|normal': { homeApps: 354, homeDiscover: 120.5, homeChallenges: 377, at: 1 } };
  const kept = JSON.stringify({ sizes });
  const signedIn = { 'usernode.session.v1': '{"user":{"id":1}}', 'usernode.first-paint.v1': kept };

  const hit = runHead({ storage: fakeStorage(signedIn) });
  assert.deepEqual(hit.props, {
    '--reserve-home-apps': '354px',
    '--reserve-home-discover': '120.5px',
    '--reserve-home-challenges': '377px',
  });
  assert.ok(hit.classes.has('first-paint-reserved'));

  const otherSize = runHead({ storage: fakeStorage(signedIn), width: 1280 });
  assert.deepEqual(otherSize.props, {}, 'a window of another size draws the skeletons at their own shape');
  assert.equal(otherSize.classes.size, 0);

  const signedOut = runHead({ storage: fakeStorage({ 'usernode.first-paint.v1': kept }) });
  assert.deepEqual(signedOut.props, {}, 'no session snapshot: the landing comes, not Home');

  const odd = runHead({ storage: fakeStorage({ ...signedIn, 'usernode.first-paint.v1': JSON.stringify({ sizes: { '1440x900|normal': { homeApps: 'tall', homeDiscover: -4, homeChallenges: 1e6 } } }) }) });
  assert.deepEqual(odd.props, {}, 'only a plausible height is applied');

  const corrupt = runHead({ storage: fakeStorage({ ...signedIn, 'usernode.first-paint.v1': '{' }) });
  assert.deepEqual(corrupt.props, {}, 'a corrupt record is nothing kept');
});

test('app.css holds each box at its kept height only while it is a skeleton', () => {
  const rules = [
    ['html.first-paint-reserved #home-apps-section:has(#app-list:not([data-view]))', /height: var\(--reserve-home-apps\);\s*overflow: hidden;/],
    ['html.first-paint-reserved #home-discover-section.home-section-pending', /height: var\(--reserve-home-discover\);\s*overflow: hidden;/],
    ['html.first-paint-reserved #home-challenges-section.home-section-pending', /height: var\(--reserve-home-challenges\);\s*overflow: hidden;/],
  ];
  for (const [selector, body] of rules) {
    const at = CSS.indexOf(`${selector} {`);
    assert.ok(at !== -1, `missing: ${selector}`);
    assert.match(CSS.slice(at, CSS.indexOf('}', at) + 1), body, selector);
  }
  // `data-view` is the grid's first READY render (app-grid.tsx), the same
  // marker the two-row reserve above it keys on.
  assert.match(read('frontend', 'src', 'features', 'home', 'app-grid.tsx'), /data-view=\{state\.ready \? state\.view : undefined\}/);
});

// ── 1a. The sidebar's Recents, held by its number of rows ──────────────

const RAIL = 'frontend/src/features/nav/rail-communities.tsx';
const PINS = 'frontend/src/features/nav/pinned-apps-store.js';

/** The head on a device that keeps `list` and `pins` for `who`, with member 1 signed in. */
const headWithRail = ({ list, pins = [], who = 'usernode-one', pinner = who, scope = 'c'.repeat(64), raw = {}, ...over }) => runHead({
  cookie: `__Host-usernode_api_scope=${'c'.repeat(64)}`,
  storage: fakeStorage({
    'usernode.session.v1': JSON.stringify({ user: { id: 1, username: 'usernode-one' }, cacheScope: scope }),
    ...(list ? { 'communityScopeList:v1': JSON.stringify({ viewer: who, list, info: {} }) } : null),
    usernode_community_pins_v1: JSON.stringify({ owner: pinner, apps: pins.map((slug) => ({ slug, name: slug })) }),
    ...raw,
  }),
  ...over,
});
const slugs = (n, from = 0) => Array.from({ length: n }, (_, i) => `app-${from + i}`);

test('the head counts the rows the sidebar will draw, from the same two lists', () => {
  const at = (r) => [r.rail, r.props['--rail-wait-pins'], r.props['--rail-wait-recents']];
  assert.deepEqual(at(headWithRail({ list: slugs(9), pins: ['app-0', 'app-8'] })), ['pins recents', 2, 5], 'the pinned, then five at most of the others');
  assert.deepEqual(at(headWithRail({ list: slugs(4), pins: ['app-0', 'app-3'] })), ['pins recents', 2, 2], 'a pinned one is not counted twice');
  assert.deepEqual(at(headWithRail({ list: slugs(3) })), ['recents', undefined, 3]);
  assert.deepEqual(at(headWithRail({ list: slugs(2), pins: slugs(2) })), ['pins', 2, undefined], 'all of them pinned');
  assert.deepEqual(at(headWithRail({ list: [] })), [null, undefined, undefined], 'in no community: no rows are coming');

  // The bundle's own answer, for as many lists as the two rules can tell apart.
  const { railCommunities, RAIL_COMMUNITIES } = loadTsx(RAIL);
  const { readPinnedApps, PINNED_APPS_MAX } = loadTsx(PINS);
  for (const n of [0, 1, 4, 5, 6, 30]) {
    for (const p of [0, 1, PINNED_APPS_MAX, PINNED_APPS_MAX + 2]) {
      const list = slugs(n);
      const pins = slugs(p, 2);
      globalThis.window = { localStorage: fakeStorage({ usernode_community_pins_v1: JSON.stringify({ owner: 'usernode-one', apps: pins.map((slug) => ({ slug })) }) }) };
      const pinned = readPinnedApps('usernode-one').map((a) => a.slug);
      const recents = railCommunities([], list.filter((s) => !pinned.includes(s)), RAIL_COMMUNITIES);
      const { props } = headWithRail({ list, pins });
      assert.deepEqual([props['--rail-wait-pins'] || 0, props['--rail-wait-recents'] || 0], [pinned.length, recents.length], `${n} communities, ${p} pinned`);
    }
  }
});

test('the rows are held for the person they were kept for, on a computer, and a damaged list costs nothing else', () => {
  const none = (r, why) => assert.deepEqual([r.rail, r.props], [null, {}], why);
  none(headWithRail({ list: slugs(9), who: 'someone-else' }), 'kept for somebody else');
  none(headWithRail({ list: slugs(9), scope: 'd'.repeat(64) }), 'the browser is signed in as another session');
  none(headWithRail({ list: slugs(9), cookie: '' }), 'signed out');
  none(headWithRail({ pins: ['app-0'] }), 'no list kept: how many rows are coming is not known');
  none(headWithRail({ list: slugs(9), width: 390, height: 844 }), 'a phone has no sidebar');
  const theirs = headWithRail({ list: slugs(9), pins: ['app-0', 'app-1'], pinner: 'someone-else' });
  assert.equal(theirs.rail, 'recents', 'somebody else\'s pins are not counted');
  const damaged = headWithRail({ raw: { 'communityScopeList:v1': '{', 'usernode.first-paint.v1': JSON.stringify({ sizes: { '1440x900|normal': { homeApps: 354 } } }) } });
  assert.equal(damaged.rail, null);
  assert.deepEqual(damaged.props, { '--reserve-home-apps': '354px' }, 'Home keeps its heights');
});

test('the empty rows are in the prerender, and go with the first render that has the list', () => {
  const scope = loadTsx(SCOPE);
  const { RailCommunities } = loadTsx(RAIL, { stubs: { '../workshop/community-scope': scope } });
  const draw = (shown) => renderToHtml(createElement(RailCommunities, { shown }));
  const wait = '<span class="platform-rail-wait" data-rail-wait-for="pins" aria-hidden="true"></span>'
    + '<span class="platform-rail-wait" data-rail-wait-for="recents" aria-hidden="true"></span>';
  assert.ok(draw([]).endsWith(`${wait}</div>`), 'under the heading, empty');
  scope.communityScopeStore.set({ list: ['app-0'], info: { 'app-0': { slug: 'app-0', name: 'App', iconUrl: null, iconEmoji: null, iconColor: null } } });
  assert.doesNotMatch(draw(['app-0']), /platform-rail-wait/, 'the rows are drawn in their place');
  assert.match(draw(['app-0']), /data-rail-community="app-0"/);
  scope.communityScopeStore.set({ list: [], info: {} });
  assert.doesNotMatch(draw([]), /platform-rail-wait/, 'nor is a member of nothing left waiting');
});

test('the empty rows are drawn only where the head counted some, and stand still', () => {
  assert.match(CSS, /\n {2}\.platform-rail-wait \{ display: none; \}\n {2}html\[data-rail-wait~="pins"\] \.platform-rail-wait\[data-rail-wait-for="pins"\],/);
  const rules = CSS.match(/[^{}]*platform-rail-wait[^{}]*\{[^}]*\}/g);
  assert.ok(rules.length > 5);
  for (const rule of rules) assert.doesNotMatch(rule.replace(/\/\*[\s\S]*?\*\//g, ''), /animation|transition|url\(/, rule);
});

// ── 1b. The welcome hero's parts, held by name ─────────────────────────
// Pinned apps moved 312px down a phone on a cold load, 188px from the Home
// tab, and 134 and 70px on a computer, as the greeting, the buttons and Get
// started arrived above it (measured 26 Dec 2026 in Chrome, 400ms a read).

const SCOPE_A = 'a'.repeat(64);
const SCOPE_B = 'b'.repeat(64);
const HERO_KEPT = {
  scope: SCOPE_A, lang: 'en', votes: ['3 votes waiting', '3 votes waiting on you'], beside: 'started',
  greeting: ['Good morning, Jo', 'Good afternoon, Jo', 'Good evening, Jo'],
};
const cookieOf = (scope) => `theme=x; __Host-usernode_api_scope=${scope}`;
/** The head on a device where `hero` was kept, for whoever is signed in now. */
const headWith = (hero, { user = { id: 1 }, snapScope = SCOPE_A, ...over } = {}) => runHead({
  cookie: cookieOf(SCOPE_A),
  storage: fakeStorage({
    'usernode.session.v1': JSON.stringify({ user, cacheScope: snapScope }),
    ...(hero ? { 'usernode.first-paint.v1': JSON.stringify({ sizes: {}, hero }) } : null),
  }),
  ...over,
});

test('the head names the hero\'s parts this device last drew, at any window and text size', () => {
  const kept = headWith(HERO_KEPT);
  assert.equal(kept.hold, 'actions beside started votes greeting');
  assert.deepEqual(kept.props, {
    '--home-greeting': '"Good morning, Jo"', '--home-votes': '"3 votes waiting"', '--home-votes-long': '"3 votes waiting on you"',
  }, 'the words last drawn, as CSS strings');
  assert.equal(headWith(HERO_KEPT, { width: 390, height: 844, textSize: 'x200' }).hold, kept.hold, 'no size was kept for this window, and none is needed');
  assert.equal(headWith({ ...HERO_KEPT, votes: [], beside: '' }).hold, 'actions greeting');
  // A name is only ever a string to CSS.
  assert.equal(headWith({ ...HERO_KEPT, greeting: ['Hi "x" \\ }', '', ''] }).props['--home-greeting'], '"Hi \\"x\\" \\\\ }"');
});

test('the greeting is the one for the hour, cut into the same parts as the hero\'s own', () => {
  const { dayPart } = loadTsx('frontend/src/features/home/hero.tsx');
  const words = { morning: 0, afternoon: 1, evening: 2 };
  for (const hour of [0, 11, 12, 17, 18, 23]) {
    assert.equal(headWith(HERO_KEPT, { hour }).props['--home-greeting'], JSON.stringify(HERO_KEPT.greeting[words[dayPart(hour)]]), `${hour}:00`);
  }
  assert.equal(headWith(HERO_KEPT, { lang: 'pt-BR' }).hold, 'actions beside started', 'words in another language are not drawn');
});

test('the greeting\'s font is asked for with it, and only where the greeting is in the first frame', () => {
  const at = (over) => headWith(HERO_KEPT, over).links.map((link) => ({ ...link }));
  const serif = /font-family: 'Source Serif 4';\s*src: url\('([^']+)'\)/.exec(CSS)[1];
  assert.deepEqual(at({}), [{ rel: 'preload', as: 'font', type: 'font/woff2', crossOrigin: '', href: serif }]);
  assert.equal(at({ hash: '#home' }).length, 1);
  assert.equal(at({ hash: '#messages' }).length, 0, 'another screen');
  assert.equal(at({ pathname: '/app/trail-log' }).length, 0);
  assert.equal(headWith({ ...HERO_KEPT, greeting: undefined }).links.length, 0, 'no greeting kept');
});

test('beside the side menu, Home leaves the menu\'s column free before the menu is in the page', () => {
  // The document is painted as it is read, and #platform-tabs comes after Home.
  const doc = read('public', 'index.html');
  assert.ok(doc.indexOf('id="home-screen"') < doc.indexOf('id="platform-tabs"'));
  const early = 'html:root[data-home-hold] body:not(:has(> #platform-tabs)) #home-screen:has([data-home-greeting-wait]) {';
  assert.ok(CSS.includes(`@media (min-width: 768px) {\n  ${early}\n    padding-inline: calc(var(--wip-nav-w) + 1.5rem) 1.5rem;`));
  assert.ok(CSS.includes(`@media (min-width: 768px) and (max-width: 1023.98px) {\n  ${early}\n    padding-inline-start: calc(var(--wip-nav-mini-w) + 1.5rem);`));
});

test('from 768px to 1023px the sky is as wide from the first frame as once the side menu folds', () => {
  // The document is painted with the menu open; App._foldBootRail folds it a moment later, at these widths.
  const rule = CSS.slice(CSS.indexOf('html:root[data-home-hold] body:has(> #platform-tabs:not(.platform-tabs-folded)) #home-screen'));
  assert.match(rule, /^[^\n]*:has\(\[data-home-greeting-wait\]\) \{ overflow-x: clip; \}\n[^\n]*:has\(\[data-home-greeting-wait\]\) \.home-sky \{\s*margin-inline-end: calc\(var\(--wip-gutter\) - var\(--platform-rail-w\) \+ var\(--wip-nav-mini-w\)\);/);
  assert.match(CSS, /html:root #home-screen \.home-sky \{[^}]*margin: 1\.25rem var\(--wip-gutter\) 0;/, 'the margin it takes the difference from');
});

test('the newest change is held only while it is still in its week', () => {
  const at = (until) => headWith({ ...HERO_KEPT, beside: 'latest', until }).hold;
  assert.equal(at(Date.now() + 60_000), 'actions beside latest votes greeting');
  assert.equal(at(Date.now() - 1), 'actions votes greeting');
  assert.equal(at(undefined), 'actions votes greeting');
});

test('nothing kept for one session is used by another, and nobody signed in is held nothing', () => {
  const bare = (over) => {
    const run = headWith(HERO_KEPT, over);
    assert.deepEqual(run.props, {}, 'no name');
    return run.hold;
  };
  assert.equal(bare({ snapScope: SCOPE_B, cookie: cookieOf(SCOPE_B) }), 'actions', 'another account signed in');
  assert.equal(bare({ cookie: cookieOf(SCOPE_B) }), 'actions', 'the browser\'s session changed under the snapshot');
  assert.equal(bare({ cookie: '' }), 'actions');
  // As App._sessionCacheScope reads it: the protected name, and only once.
  assert.equal(bare({ cookie: `usernode_api_scope=${SCOPE_A}` }), 'actions');
  assert.equal(bare({ cookie: `${cookieOf(SCOPE_A)}; __Host-usernode_api_scope=${SCOPE_B}` }), 'actions');
  assert.equal(headWith(HERO_KEPT, { protocol: 'http:', cookie: `usernode_api_scope=${SCOPE_A}` }).hold, 'actions beside started votes greeting');
  // A first visit: New project is every member's but a private member's.
  assert.equal(headWith(null).hold, 'actions');
  assert.equal(headWith(null, { user: { id: 1, privateMember: true } }).hold, '');
  const signedOut = runHead({ storage: fakeStorage({ 'usernode.first-paint.v1': JSON.stringify({ sizes: {}, hero: HERO_KEPT }) }), cookie: cookieOf(SCOPE_A) });
  assert.equal(signedOut.hold, null);
  assert.deepEqual(signedOut.props, {});
  // Sign-out, a refused session and a changed one all pass through this sweep.
  const app = read('public', 'js', 'app.js');
  const sweep = app.slice(app.indexOf('\n  _dropCachedSession('), app.indexOf('\n  },', app.indexOf('\n  _dropCachedSession(')));
  assert.match(sweep, /localStorage\.removeItem\('usernode\.first-paint\.v1'\);/);
});

test('what the hero held is kept for the session signed in, merged, and rewritten only when it changes', () => {
  const reserve = loadTsx(RESERVE);
  const storage = fakeStorage({ 'usernode.first-paint.v1': JSON.stringify({ sizes: { '390x844|normal': { homeApps: 330, at: 1 } } }) });
  let writes = 0;
  globalThis.window = { localStorage: { ...storage, setItem: (k, v) => { writes += 1; storage.setItem(k, v); } }, location: { protocol: 'https:' } };
  globalThis.document = { cookie: cookieOf(SCOPE_A) };
  const kept = () => JSON.parse(storage.getItem('usernode.first-paint.v1'));
  reserve.saveHero({ votes: ['1 vote waiting'] });
  reserve.saveHero({ beside: 'latest', until: 5 });
  assert.deepEqual(kept().hero, { scope: SCOPE_A, votes: ['1 vote waiting'], beside: 'latest', until: 5 });
  assert.equal(kept().sizes['390x844|normal'].homeApps, 330, 'beside the heights');
  reserve.saveHero({ votes: ['1 vote waiting'] });
  assert.equal(writes, 2, 'the same again is not written');
  globalThis.document.cookie = cookieOf(SCOPE_B);
  reserve.saveHero({ beside: '' });
  assert.deepEqual(kept().hero, { scope: SCOPE_B, beside: '' }, 'another session starts from nothing');
  globalThis.document.cookie = '';
  reserve.saveHero({ beside: 'started' });
  assert.equal(kept().hero.beside, '', 'nobody to keep it for');
});

test('what stands with the words is read off the panels, and a failed read says nothing', () => {
  const panels = loadTsx('frontend/src/features/home/panels-store.ts');
  const reserve = loadTsx(RESERVE, { stubs: { '../features/home/panels-store': panels } });
  globalThis.window = { HomePanels: { _data: {} } };
  const now = (state) => { panels.panelsStore.set({ painted: true, started: null, week: null, ...state }); return reserve.besideNow(); };
  assert.equal(now({ painted: false }), null);
  assert.equal(now({ started: { mode: 'cards' }, week: { latest: { liveAt: '2026-12-20T00:00:00Z' } } }).beside, 'started');
  assert.deepEqual({ ...now({ started: { mode: 'done' }, week: { latest: { liveAt: '2026-12-20T00:00:00Z' } } }) },
    { beside: 'latest', until: Date.parse('2026-12-27T00:00:00Z') }, 'until it is a week old, as src/services/home-week.js counts');
  assert.equal(now({ week: { latest: null } }).beside, '');
  globalThis.window.HomePanels._data = null;
  assert.equal(now({}), null, 'the read failed: the last visit\'s answer stands');
});

test('each part waits as itself: in its own classes, with nothing to read out, and gone once it is painted', () => {
  const hero = loadTsx('frontend/src/features/home/hero.tsx');
  const { StartedSectionView } = loadTsx('frontend/src/features/home/panels/get-started.tsx');
  const html = (component, props) => renderToHtml(createElement(component, props));
  // The words themselves are the head's, on <html>; the document carries none.
  assert.equal(html(hero.HeroGreeting, {}), '<div class="gh-hero-title home-hero-title" data-home-greeting-wait="" aria-hidden="true"></div>');
  const row = html(hero.HeroActionsView, { canCreate: false, votes: 0, waiting: true });
  assert.equal(row, '<div class="gh-hero-actions home-hero-actions" data-home-hero-actions="" data-waiting="New project"></div>',
    'the button\'s words are an attribute: the row\'s rules count its children');
  const started = html(StartedSectionView, { painted: false, started: null });
  assert.match(started, /^<section id="home-started-section" data-panel-slot="started" class="hidden home-started home-beside-wait" aria-hidden="true"><h2 class="home-area-label [^"]*"><span [^>]*><span class="home-wait-words">Get started<\/span><\/span><\/h2><div class="home-started-cards">/);
  assert.equal((started.match(/<div class="home-started-card">/g) || []).length, 2, 'the section always draws two cards');
  assert.doesNotMatch(started, /<button|data-started-group/, 'nothing to press');
  const latest = html(hero.HeroLatestView, { painted: false, startedShown: false, week: null });
  assert.match(latest, /^<div class="home-latest home-beside-wait" data-home-latest-wait="" aria-hidden="true"><span class="home-latest-picture"><\/span><span class="home-latest-words">[\s\S]*<span class="home-latest-line">/);
  // The launch cover waits for a pulse to stop (native-chrome.js), and must not wait for these.
  for (const part of [started, latest, row]) assert.doesNotMatch(part, /loading-shape/);
  assert.equal(html(StartedSectionView, { painted: true, started: null }).includes('home-beside-wait'), false);
  assert.equal(html(hero.HeroLatestView, { painted: true, startedShown: false, week: null }), '');
  assert.match(read('frontend', 'src', 'features', 'home', 'hero.tsx'), /waiting=\{!grid\.ready\}/, 'the grid always becomes ready, a failed read included');
});

test('app.css draws only the parts named on <html>, and lays the hero out as if they were there', () => {
  // As strong as the parts' own rules (`html:root #home-screen .home-started-cards { display: flex }`), or a
  // part that is not held keeps its room.
  assert.ok(CSS.includes(['greeting"]) #home-screen [data-home-greeting-wait]', 'latest"]) #home-screen .home-latest.home-beside-wait',
    'started"]) #home-screen .home-started.home-beside-wait > *'].map((part) => `html:root:not([data-home-hold~="${part}`).join(',\n') + ' { display: none; }'));
  assert.ok(CSS.includes('[data-home-greeting-wait]::before { content: var(--home-greeting); }'));
  // Every rule that asks whether something stands with the words asks for its placeholder too: two columns, the
  // hero's foot and the room above Pinned apps are decided there, and one that forgot would move the page.
  const rules = CSS.split('\n').filter((line) => line.includes('#home-started-section:not(.hidden)'));
  assert.ok(rules.length >= 9, `${rules.length} rules`);
  // <html> is asked outside `:has()`, where it costs the browser nothing when the page changes.
  const asked = [
    [':has(> .home-hero-aside > :is(#home-started-section:not(.hidden), [data-home-hero-latest]))', ', html[data-home-hold~="beside"] :has(> .home-hero-aside > .home-beside-wait)'],
    [':has(> :is(#home-started-section:not(.hidden), [data-home-hero-latest]))', ', html[data-home-hold~="beside"] :has(> .home-beside-wait)'],
    [':has(#home-started-section:not(.hidden))', ', html[data-home-hold~="started"] :has(.home-started.home-beside-wait)'],
  ];
  for (const line of rules) {
    const [real, held] = asked.find(([part]) => line.includes(part)) || [];
    assert.ok(real, line.trim().slice(0, 140));
    assert.ok(line.includes(real + held), `asks for the placeholder too: ${line.trim().slice(0, 140)}`);
  }
  // The buttons' shapes are drawn from their own words, so they are as wide as the buttons.
  assert.match(CSS, /html\[data-home-hold~="actions"\] #home-screen \.home-hero-actions\[data-waiting\]::after \{\s*content: attr\(data-waiting\);[^}]*height: 46px;/);
});

test('signed in on this page, only what is sure to be on Home is held', () => {
  const reserve = loadTsx(RESERVE);
  // Get started is on Home on an account's first day; on an older account's new device it may be long finished.
  const now = Date.parse('2026-12-26T12:00:00Z');
  assert.equal(reserve.firstHold({ createdAt: '2026-12-26T09:00:00Z' }, now), 'actions beside started');
  assert.equal(reserve.firstHold({ createdAt: '2026-12-20T09:00:00Z' }, now), 'actions');
  assert.equal(reserve.firstHold({ createdAt: null }, now), 'actions');
  assert.equal(reserve.firstHold({ createdAt: '2026-12-26T09:00:00Z', privateMember: true }, now), '', 'a private member has neither');
  const attrs = {};
  const listeners = {};
  globalThis.window = { ResizeObserver: class { observe() {} }, requestAnimationFrame: () => 1, localStorage: fakeStorage() };
  globalThis.document = {
    cookie: '', getElementById: () => null, addEventListener: (type, fn) => { listeners[type] = fn; },
    documentElement: { hasAttribute: (n) => n in attrs, setAttribute: (n, v) => { attrs[n] = v; }, getAttribute: () => null },
  };
  reserve.installFirstPaintReserve();
  const say = (user) => listeners['sv:session']({ detail: { user } });
  say(null);
  say({ id: 1, privateMember: true });
  assert.deepEqual(attrs, {});
  say({ id: 1 });
  assert.deepEqual(attrs, { 'data-home-hold': 'actions' });
  attrs['data-home-hold'] = 'actions greeting';
  say({ id: 1 });
  assert.equal(attrs['data-home-hold'], 'actions greeting', 'what the head said stands');
});

/** A document with Home's three areas at given heights. */
function fakePage({ homeShown = true, heights = {} } = {}) {
  const el = (id, h, extra = {}) => ({
    id,
    classList: { contains: (c) => c === 'hidden' && extra.hidden === true },
    getClientRects: () => (extra.hidden ? [] : [{}]),
    getBoundingClientRect: () => ({ height: h }),
  });
  const nodes = {
    'home-screen': el('home-screen', 800, { hidden: !homeShown }),
    'home-apps-section': el('home-apps-section', heights.apps ?? 354.004),
    'home-discover-section': el('home-discover-section', heights.discover ?? 121),
    'home-challenges-section': el('home-challenges-section', heights.challenges ?? 377),
  };
  return { getElementById: (id) => nodes[id] || null, documentElement: { getAttribute: () => null } };
}

test('what is kept: Home at rest with both sections painted', () => {
  const grid = loadTsx('frontend/src/features/home/grid-store.ts');
  const panels = loadTsx('frontend/src/features/home/panels-store.ts');
  const reserve = loadTsx(RESERVE, { stubs: { '../features/home/grid-store': grid, '../features/home/panels-store': panels } });
  globalThis.window = { Home: { _appsExpanded: false, _query: '' }, localStorage: fakeStorage() };

  assert.deepEqual({ ...reserve.measure(fakePage()) }, {}, 'skeletons: nothing is kept');

  grid.gridStore.set({ ready: true, view: 'grid', notice: null, editing: false });
  assert.deepEqual({ ...reserve.measure(fakePage()) }, {}, 'the grid is in but the sections are not painted yet');

  panels.panelsStore.set({ painted: true });
  assert.deepEqual({ ...reserve.measure(fakePage()) },
    { homeApps: 354, homeDiscover: 121, homeChallenges: 377 },
    'the resting shape, exact to the hundredth');

  window.Home._appsExpanded = true;
  assert.equal(reserve.measure(fakePage()).homeApps, undefined, '"Show all" pressed is not how a cold load draws');
  window.Home._appsExpanded = false;
  window.Home._query = 'todo';
  assert.equal(reserve.measure(fakePage()).homeApps, undefined, 'nor is a search');
  window.Home._query = '';
  grid.gridStore.set({ editing: true });
  assert.equal(reserve.measure(fakePage()).homeApps, undefined, 'nor edit mode');
  grid.gridStore.set({ editing: false, notice: { text: 'Offline', tone: 'muted' } });
  assert.equal(reserve.measure(fakePage()).homeApps, undefined, 'nor a load notice');
  grid.gridStore.set({ notice: null });
  assert.deepEqual({ ...reserve.measure(fakePage({ homeShown: false })) }, {}, 'nothing while Home is not the screen');
});

test('kept per size, merged, the newest four sizes only', () => {
  const reserve = loadTsx(RESERVE);
  const storage = fakeStorage();
  globalThis.window = { localStorage: storage };
  const kept = () => JSON.parse(storage.getItem('usernode.first-paint.v1')).sizes;
  reserve.saveReserve('390x844|normal', { homeChallenges: 0, homeApps: 330 }, 1);
  reserve.saveReserve('390x844|normal', { homeDiscover: 121 }, 2);
  assert.deepEqual(kept()['390x844|normal'], { homeChallenges: 0, homeApps: 330, homeDiscover: 121, at: 2 }, 'a patch merges');
  for (let i = 0; i < 5; i += 1) reserve.saveReserve(`${1000 + i}x900|normal`, { homeApps: i }, 10 + i);
  assert.deepEqual(Object.keys(kept()).sort(), ['1001x900|normal', '1002x900|normal', '1003x900|normal', '1004x900|normal']);
  const before = storage.getItem('usernode.first-paint.v1');
  reserve.saveReserve('1004x900|normal', { homeApps: 4 }, 99);
  assert.equal(storage.getItem('usernode.first-paint.v1'), before, 'an unchanged height is not written again');
});

test('the browser entry keeps them, after hydration', () => {
  const main = read('frontend', 'src', 'main.tsx');
  assert.match(main, /import \{ installFirstPaintReserve \} from '\.\/lib\/first-paint-reserve';/);
  assert.ok(main.indexOf("bootStep('installFirstPaintReserve'") > main.indexOf("bootStep('hydrate'"));
});

// ── 2. One paint, when both reads are in ───────────────────────────────

function panelsSandbox({ home } = {}) {
  const sandbox = {
    console,
    App: { user: { id: 1 } },
    ...(home ? { Home: home } : {}),
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
    fetch: async () => ({ ok: false, json: async () => ({}) }),
    setTimeout, clearTimeout, URLSearchParams, location: { search: '', hash: '' }, Date,
    addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = englishPlatformI18n();
  vm.createContext(sandbox);
  installPanelsStore(sandbox);
  vm.runInContext(`${PANELS_SRC}\n;globalThis.__HP = HomePanels;`, sandbox);
  return { HP: sandbox.__HP, sandbox, painted: () => sandbox.panelsStore.get().painted };
}

const DATA = { registry: [{ key: 'discover' }, { key: 'challenges' }], hidden: [], panels: [] };

test('HomePanels\' first paint waits for both the panels and the apps', () => {
  const home = { _appsLoaded: false, _apps: [] };
  const h = panelsSandbox({ home });
  h.HP.render();
  assert.equal(h.painted(), false, 'neither read in: the skeletons stay');
  h.HP._data = DATA;
  h.HP._answered = true;
  h.HP.render();
  assert.equal(h.painted(), false, 'the panels alone: Discover would draw from no apps and grow');
  home._appsLoaded = true;
  h.HP.render();
  assert.equal(h.painted(), true, 'both in: one paint');
  home._appsLoaded = false;
  h.HP.render();
  assert.equal(h.painted(), true, 'only the FIRST paint waits');

  const failedApps = panelsSandbox({ home: { _appsLoaded: false, _appsSettled: true, _apps: [] } });
  failedApps.HP._answered = true;
  failedApps.HP.render();
  assert.equal(failedApps.painted(), true, 'an apps read that failed does not hold the sections');

  const failedPanels = panelsSandbox({ home: { _appsLoaded: true, _apps: [] } });
  failedPanels.HP.render();
  assert.equal(failedPanels.painted(), false, 'the panels read has not answered');
  failedPanels.HP._answered = true;
  failedPanels.HP.render();
  assert.equal(failedPanels.painted(), true, 'it answered with nothing: the sections hide rather than wait');
  assert.equal(failedPanels.sandbox.panelsStore.get().challenges, null);

  const signedOut = panelsSandbox({ home: { _appsLoaded: false } });
  signedOut.sandbox.App.user = null;
  signedOut.HP.render();
  assert.equal(signedOut.painted(), true, 'signed out draws nothing, at once, as before');
});

test('the read marks itself answered after its art, and a failed apps read settles Home', () => {
  const ensure = /ensureLoaded\(opts\) \{([\s\S]*?)\n {2}\},/.exec(PANELS_RAW)[1];
  assert.match(ensure,
    /\.catch\(\(\) => \{\}\)\s*\.then\(\(\) => HomePanels\._warmArt\(\)\)\s*\.then\(\(\) => \{\s*HomePanels\._inflight = null;\s*HomePanels\._answered = true;\s*HomePanels\.render\(\);/);
  const load = /async _loadOnce\(\) \{([\s\S]*?)\n {2}\},/.exec(HOME_RAW)[1];
  assert.match(load, /catch \(err\) \{[\s\S]*?if \(!Home\._appsLoaded\) \{\s*Home\._appsSettled = true;\s*window\.HomePanels\?\.render\(\);\s*\}/);
});

// ── 2b. The sections while they wait ──────────────────────────────────

test('before the first paint each section holds a skeleton, and Challenges holds its heading\'s words', () => {
  const mod = loadTsx(SECTIONS);
  const challenges = renderToHtml(createElement(mod.ChallengesSectionView, { painted: false, discover: null, challenges: null }));
  assert.match(challenges, /^<section id="home-challenges-section" data-panel-slot="challenges" class="home-section-pending px-3 pb-3">/);
  assert.match(challenges, /<span class="invisible">Challenges<\/span>/,
    'the heading keeps its box, and no word that would change when the view lands');
  assert.equal((challenges.match(/h-\[104px\] rounded-3xl/g) || []).length, 3, 'three card skeletons');
  assert.match(challenges, /loading-shape/, 'what the app\'s launch cover waits to see gone');

  // Discover's section went with Home's Discover lane (One Home, #6361).
  assert.equal(mod.DiscoverSectionView, undefined);

  const after = renderToHtml(createElement(mod.ChallengesSectionView, { painted: true, discover: null, challenges: null }));
  assert.match(after, /class="hidden px-3 pb-3"/, 'painted with nothing: hidden, as before');
  assert.doesNotMatch(after, /loading-shape|home-section-pending/);
});

// ── 2c. Communities to join holds its place from the first paint ───────
// 7 Dec 2026: HomeJoin returned a hidden section until the pins were in, so
// the bottom of Home stayed blank and then jumped when the section drew. The
// section now draws at once, with the placeholders it already has, and the
// pins gate only the real list.

const HOME_JOIN = 'frontend/src/features/home/home-join.tsx';

test('HomeJoin always renders the section, and holds the real list back until the pins are known', () => {
  const src = read(HOME_JOIN);
  assert.doesNotMatch(src, /if \(!pins\.ready\) return <section[^>]*hidden \/>/,
    'the hidden early return is gone');
  // Version H draws the directory as Open apps; the pins still gate it.
  assert.match(src, /const ready = pins\.ready && \(grid\.pinned \|\| grid\.notice\) \? apps : null;/,
    'the directory is held back until the grid knows what to leave out and the pins what is joined');
  assert.match(src, /apps=\{pool\}/, 'Open apps is handed the gated directory');
  assert.match(src, /ready\.filter\(\(a\) => !exclude\.has\(a\.slug\)\)/,
    'and only that, less what is pinned, so nothing flashes in');
});

test('Communities to join draws its placeholders while the directory loads', () => {
  const { CommunitiesToJoin } = loadTsx('frontend/src/features/home/communities-to-join.tsx');
  const html = renderToHtml(createElement(CommunitiesToJoin, {
    apps: null, failed: false, exclude: new Set(), signedIn: true, query: '', onRetry: () => {},
  }));
  assert.match(html, /<section id="home-join-section"[^>]*aria-busy="true"/);
  assert.match(html, /class="wip-filterbar loading-shape" data-loading=""/, 'the filter line holds the chips\' place');
  assert.match(html, /<div data-home-join-featured="" data-loading="" class="[^"]*loading-shape"/,
    'Featured holds its cards\' place');
  // The four plain card placeholders, in the grid that will hold the list:
  // the list's own (Home's More apps list, more-list.tsx, 15 Dec 2026), under
  // its head. (Featured's are `cm-card-skel` too, marked
  // `data-cm-size="lead"`; the empty probe grid comes before them and has no cards.)
  const list = html.slice(html.indexOf('data-more-list=""'));
  assert.match(list, /data-home-join-rest="">More communities<\/h3>/, 'the list\'s head is drawn while it loads');
  const grid = /<div class="loading-shape" aria-label="[^"]*"><ul class="cm-grid home-h-grid" data-cm-grid="join">([\s\S]*?)<\/ul>/.exec(list);
  assert.ok(grid, 'the loading grid is drawn');
  assert.equal((grid[1].match(/class="cm-card cm-card-skel"/g) || []).length, 4, 'four card placeholders');
  assert.doesNotMatch(grid[1], /data-cm-size/, 'the plain ones, not Featured\'s larger ones');
  assert.doesNotMatch(html, /data-home-join-failed=""/, 'a read still in flight is not a failure');
});

test('a failed directory draw shows the error card at once, with no placeholders', () => {
  const { CommunitiesToJoin } = loadTsx('frontend/src/features/home/communities-to-join.tsx');
  const html = renderToHtml(createElement(CommunitiesToJoin, {
    apps: null, failed: true, exclude: new Set(), signedIn: true, query: '', onRetry: () => {},
  }));
  assert.match(html, /data-home-join-failed=""/);
  assert.match(html, /data-home-join-retry=""/);
  assert.doesNotMatch(html, /cm-card-skel/, 'the placeholders give way to the error');
  assert.doesNotMatch(html, /data-loading=""/);
});

// ── 3. The tab bar's own last state ────────────────────────────────────

test('the viewer comes from the session snapshot, under App\'s own rules', () => {
  const hydrated = [];
  const apply = loadTsx(APPLY, { stubs: { '../features/workshop/community-scope': { hydrateCommunityScope: (v) => hydrated.push(v) } } });
  const named = [];
  const day = 24 * 60 * 60 * 1000;
  const page = (snapshot, classes = []) => {
    if (snapshot) snapshot.cacheScope ??= 'a'.repeat(64);
    globalThis.window = {
      localStorage: fakeStorage(snapshot === undefined ? {} : { 'usernode.session.v1': JSON.stringify(snapshot) }),
      UsernodeReact: { nav: { setViewer: (v) => named.push(v) } },
    };
    globalThis.document = { cookie: '__Host-usernode_api_scope=' + 'a'.repeat(64),
      documentElement: { classList: { contains: (c) => classes.includes(c) } } };
  };
  page({ user: { id: 7, username: ' evan ' }, savedAt: Date.now() - day });
  assert.equal(apply.snapshotViewer(), 'evan');
  apply.applyNavSnapshot();
  assert.deepEqual(named, ['evan'], 'through the same bridge call App._syncViewer makes');
  assert.deepEqual(hydrated, ['evan'], 'and the community list is read back for them');

  page({ user: { id: 7, username: 'evan' }, savedAt: Date.now(), cacheScope: 'b'.repeat(64) });
  assert.equal(apply.snapshotViewer(), null, 'a different browser session cannot restore their navigation');

  page({ user: { id: 7, username: 'evan' }, savedAt: Date.now() - 31 * day });
  assert.equal(apply.snapshotViewer(), null, 'past the 30 days App ages it out at');
  page({ user: { username: 'evan' }, savedAt: Date.now() });
  assert.equal(apply.snapshotViewer(), null, 'a user with no id is no session');
  page(undefined);
  assert.equal(apply.snapshotViewer(), null);
  named.length = 0; hydrated.length = 0;
  apply.applyNavSnapshot();
  assert.deepEqual(named, [], 'nobody to name');
  assert.deepEqual(hydrated, [null]);

  page({ user: { id: 7, username: 'evan' }, savedAt: Date.now() }, ['in-side-panel']);
  named.length = 0; hydrated.length = 0;
  apply.applyNavSnapshot();
  assert.deepEqual([named, hydrated], [[], []], 'the side panel\'s document has no tab bar');
});

test('the browser entry applies it in the same task as hydration, committed by flushSync', () => {
  const main = read('frontend', 'src', 'main.tsx');
  const hydrate = main.indexOf("bootStep('hydrate'");
  const nav = main.indexOf("bootStep('applyNavSnapshot', () => {\n  flushSync(applyNavSnapshot);\n});");
  assert.ok(hydrate !== -1 && nav > hydrate, 'after hydration matched the prerender, never before it');
});

test('signing out takes the projects this device kept with it, a private one\'s description included', () => {
  const app = read('public', 'js', 'app.js');
  const from = app.indexOf('\n  _dropCachedSession(');
  const method = app.slice(from, app.indexOf('\n  },', from) + 5);
  const list = JSON.stringify({ viewer: 'ada', list: ['secret'], info: { secret: { slug: 'secret', name: 'Private plans', audience: 'invited', about: 'Nobody else\'s business' } } });
  const after = (options) => {
    const localStorage = fakeStorage({ 'communityScopeList:v1': list, 'communityScopeInfo:v1': '{"slug":"secret","name":"Private plans"}' });
    const sandbox = { localStorage, window: {}, navigator: {} };
    vm.runInNewContext(`App = { clearSessionSnapshot() {}, _forgetWorkshopView() {}, _rawDoLink() { return null; }, ${method} };`, sandbox);
    sandbox.App._dropCachedSession(options);
    return [localStorage.getItem('communityScopeList:v1'), localStorage.getItem('communityScopeInfo:v1')];
  };
  assert.deepEqual(after(), [null, null], 'a sign-out, and an answer that says another account is signed in');
  assert.equal(after({ keepUnsent: true })[0], list, 'a new token for the same session keeps the list, which says whose it is');
});

test('the sidebar\'s communities come back from this device, for the same viewer only, without counts', async () => {
  const nav = loadTsx(NAV_STORE);
  const load = () => loadTsx(SCOPE, { stubs: { '../nav/nav-store.js': nav } });
  const storage = fakeStorage();
  globalThis.window = { localStorage: storage, location: { search: '' }, setTimeout, clearTimeout };
  const apps = [
    { slug: 'recipes', name: 'Recipe Box', icon_url: '/app-icons/aa', is_member: true, last_active_at: '2026-10-19T10:00:00Z' },
    { slug: 'chores', name: 'Chores', icon_emoji: '🧹', is_member: true, last_active_at: '2026-10-18T10:00:00Z', first_version_line: 'building', audience: 'invited', manifest_snapshot: { description: ' Who does\n\twhat,\r\n and "when" \\ 🧹 ' } },
  ];
  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => (String(url).startsWith('/api/apps') ? { apps } : { counts: { recipes: { needs: 3, owed: ['proposal:1', 'proposal:2', 'proposal:3'] } } }),
  });
  nav.navStore.set({ viewer: 'evan' });
  const first = load();
  await first.loadCommunities(true);
  const kept = JSON.parse(storage.getItem('communityScopeList:v1'));
  assert.equal(kept.viewer, 'evan');
  assert.deepEqual(kept.list, ['recipes', 'chores']);
  assert.equal(kept.info.recipes.name, 'Recipe Box');
  assert.equal('owedCount' in kept.info.recipes || 'needs' in kept.info.recipes || 'owed' in kept.info.recipes, false,
    'the votes owed are not kept: a number is never shown before it is read');
  // What the Hub's loading placeholder draws its banner from (head.html).
  assert.deepEqual([kept.info.chores.firstVersion, kept.info.chores.about], ['building', 'Who does what, and "when" \\ 🧹'],
    'the words on one line, whatever breaks they were written with');
  assert.equal('firstVersion' in kept.info.recipes || 'about' in kept.info.recipes, false, 'nothing said of a project without them');
  // No more of a long one than the banner's two lines hold, and no half of a character.
  apps[1].manifest_snapshot.description = '🧹'.repeat(4000);
  await first.loadCommunities(true);
  assert.equal(JSON.parse(storage.getItem('communityScopeList:v1')).info.chores.about, '🧹'.repeat(300));
  // The chosen community's own copy does not say whose it is: no description in it.
  first.communityScopeStore.set({ slug: 'chores' });
  await first.loadCommunities(true);
  const chosen = JSON.parse(storage.getItem('communityScopeInfo:v1'));
  assert.deepEqual([chosen.slug, 'about' in chosen], ['chores', false]);
  first.communityScopeStore.set({ slug: null });
  delete apps[1].first_version_line;
  delete apps[1].manifest_snapshot;
  await first.loadCommunities(true);
  const later = JSON.parse(storage.getItem('communityScopeList:v1')).info.chores;
  assert.equal('firstVersion' in later || 'about' in later, false, 'gone with the read that no longer says them');

  // A cold document: the tab bar's effect hydrates first, naming nobody;
  // the snapshot's viewer follows in the same task.
  const cold = load();
  cold.hydrateCommunityScope();
  assert.equal(cold.communityScopeStore.get().list, null, 'nobody named yet');
  cold.hydrateCommunityScope('evan');
  assert.deepEqual(cold.communityScopeStore.get().list, ['recipes', 'chores'], 'drawn from this device');
  assert.equal(cold.communityScopeStore.get().info.chores.iconEmoji, '🧹');
  assert.equal(cold.communityScopeStore.get().totalNeeds, null, 'and no count until one is read');

  const other = load();
  other.hydrateCommunityScope('someone-else');
  assert.equal(other.communityScopeStore.get().list, null, 'another account on this device sees none of it');
});

// ── 4. The challenge art ───────────────────────────────────────────────

test('the built-in art is precached, every file of it (tests/pwa-sw-classify.test.js classifies it)', () => {
  const sw = require(path.join(ROOT, 'public', 'sw.js'));
  const files = fs.readdirSync(path.join(ROOT, 'public', 'illustrations', 'challenges')).filter((f) => f.endsWith('.svg'));
  assert.ok(files.length > 0);
  for (const f of files) assert.ok(sw.SHELL_ASSETS.includes(`/illustrations/challenges/${f}`), `precached: ${f}`);
});

test('the tile is sized in its own attributes and decoded with the frame that draws it', () => {
  const card = read('frontend', 'src', 'features', 'leaderboard', 'challenge-card.tsx');
  const img = /<img\s+src=\{art\.src\}([\s\S]*?)\/>/.exec(card)[1];
  assert.match(img, /width=\{64\}/);
  assert.match(img, /height=\{64\}/);
  assert.match(img, /decoding="sync"/);
});

test('warmIllustrations decodes each resolved picture once, and never waits past its cap', async () => {
  const lib = loadTsx('frontend/src/lib/challenge-illustrations.ts');
  const made = [];
  let hang = false;
  globalThis.Image = class {
    constructor() { made.push(this); }
    decode() { return hang ? new Promise(() => {}) : Promise.resolve(); }
  };
  try {
    await lib.warmIllustrations([{ slug: 'try-three-apps' }, { slug: 'try-three-apps' }, { slug: 'no-such-art' }, { slug: `u-${'a'.repeat(32)}`, tone: 'pink' }]);
    assert.deepEqual(made.map((i) => i.src), ['/illustrations/challenges/try-three-apps.svg', `/challenge-illustrations/${'a'.repeat(32)}`],
      'one decode per picture that draws; a slug that draws nothing costs nothing');
    await lib.warmIllustrations([{ slug: 'try-three-apps' }]);
    assert.equal(made.length, 2, 'decoded once per document');
    hang = true;
    const t0 = Date.now();
    await lib.warmIllustrations([{ slug: 'useful-feedback' }], 30);
    assert.ok(Date.now() - t0 < 500, 'a picture that never decodes holds nothing past the cap');
  } finally {
    delete globalThis.Image;
  }
});

// ── Unfolding keeps Home's place (phone review, 23 Nov 2026, item 141) ──
// frontend/src/features/home/scroll-anchor.ts remembers the section at the
// top of the view and scrolls it back there after a width change, which
// WebKit (no overflow-anchor) did not do on the iPhone Duo.
const anchorMod = loadTsx('frontend/src/features/home/scroll-anchor.ts');
const part = (name, top, height) => ({ el: { name }, box: { top, bottom: top + height, height } });

test('the anchor is the first part still in view, with how far its top is from the view\'s', () => {
  const parts = [part('pinned', -900, 400), part('threads', -500, 450), part('challenges', -40, 160), part('featured', 140, 300)];
  const a = anchorMod.pickAnchor(parts, 0);
  assert.equal(a.el.name, 'challenges');
  assert.equal(a.offset, -40);
  // A part with no height (hidden) is passed over.
  assert.equal(anchorMod.pickAnchor([part('aside', 10, 0), part('featured', 20, 100)], 0).el.name, 'featured');
  assert.equal(anchorMod.pickAnchor([part('pinned', -500, 100)], 0), null, 'nothing below the top edge');
});

test('after a width change the anchor goes back where it stood, and an anchor already there moves nothing', () => {
  const anchor = { el: {}, offset: -40 };
  // Unfolded, the same scroll offset left the challenges 520px further up.
  assert.equal(anchorMod.anchorShift(anchor, -560, 0), -520);
  // The browser anchored it itself (Chromium): no second correction.
  assert.equal(anchorMod.anchorShift(anchor, -40, 0), 0);
  assert.equal(anchorMod.anchorShift(anchor, -40.4, 0), 0, 'less than a pixel is no move');
});

test('Home watches its scroller, and the sections it can anchor to are Home\'s own', () => {
  const index = fs.readFileSync(path.join(ROOT, 'frontend/src/features/home/index.tsx'), 'utf8');
  assert.match(index, /useEffect\(\(\) => keepHomeAnchor\(screenRef\.current\)/);
  for (const sel of ['#home-apps-section', '#home-challenges-section', '[data-home-join-featured]']) {
    assert.ok(anchorMod.ANCHORS.includes(sel), sel);
  }
});
