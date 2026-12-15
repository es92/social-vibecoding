'use strict';
// The signed-out project page in version H (9 Dec 2026;
// docs/superpowers/specs/2026-12-09-signed-out-project-page-h-design.md):
// a visitor's `#app/<slug>…` wears the signed-out Home's bar, Browse menu,
// ground and footer, and its own cards in H.
//
// Run with: node --test tests/guest-project-h.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { renderComponent } = require('./lib/render-tsx');

const LANDING = 'frontend/src/features/auth/landing.tsx';
const HOME = 'frontend/src/features/guest/guest-home.tsx';
const DISCOVER = 'frontend/src/features/guest/guest-discover.tsx';
const PAGE = 'frontend/src/features/guest/guest-project-page.tsx';
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const APP = {
  slug: 'game-corner', name: 'Game Corner', description: 'Classic games, fresh every day.', category: 'games',
  featured: true, featured_order: 2, active_users: 43, open_votes: 7, created_at: '2026-06-19T00:00:00.000Z',
  member_count: 87, merged_count: 40, latest_change: 'Weekly leaderboard',
  contributors: [{}, {}, {}], guest_ready: true, requires_login: true, url: 'https://game-corner.example',
};
const pageProps = (extra = {}) => ({
  app: APP, apps: [APP], month: null, onIntent() {}, onOpenInside() {}, onShare() {},
  onKind() {}, onHow() {}, onStart() {}, ...extra,
});

test('landing turns H on for a project page: the screen, its bar and a full-width column', () => {
  const src = read(LANDING);
  assert.match(src, /const guestProjectPage = guestPages && !!guestProject && !openApp && !gate && !linkPending;/);
  // And the page about private communities (10 Dec 2026, tests/guest-communities.test.js).
  assert.match(src, /const guestHPage = guestHomePage \|\| guestProjectPage \|\| guestGroupsPage;/);
    assert.match(src, /data-guest-h=\{mounted && guestHPage \? '' : undefined\}/);
  assert.match(src, /\{guestBarH \? \(\s*<GuestBarSearch /);
  assert.match(src, /\{guestBarH && !session \? \(\s*<button[^>]*\n\s*type="button"\n\s*data-guest-h-bar-how=""/);
  assert.match(src, /data-guest-search-open=\{guestBarH && /);
  assert.match(src, /\$\{guestHPage \? 'w-full'/);
  assert.match(src, /<GuestProjectPage\b/);
});

test('the project page stands in Home\'s frame: the Browse menu, the page in the column, and Home\'s footer', () => {
  const html = renderComponent(PAGE, 'GuestProjectPage', pageProps());
  // (React's server render hoists a preload for each of the banner's drawn faces ahead of it.)
  assert.match(html, /^(?:<link rel="preload" as="image" href="\/brand\/groups\/avatar-[fm]\d\.webp"\/>)*<div data-guest-h="" data-guest-project-page="" class="gh-page"><div class="gh-lay"><aside class="gh-menu" data-guest-h-menu="">/);
  const col = html.indexOf('class="gh-col"');
  assert.ok(col > 0, 'the column');
  assert.ok(html.indexOf('data-guest-project="game-corner"') > col, 'the page in the column');
  assert.match(html, /id="guest-project-footer"/);
  assert.match(html, /data-guest-h-foot-join/);
  const waiting = renderComponent(PAGE, 'GuestProjectPage', pageProps({ signedIn: true }));
  assert.doesNotMatch(waiting, /data-guest-h-foot-join/);
});

test('the menu\'s How it works and kinds go where the page sends them', () => {
  const home = read(HOME);
  assert.match(home, /export function GuestMenu\(\{ apps, kind, onKind, month, account = null, onHow, here = null \}/);
  assert.match(home, /data-guest-h-how="" onClick=\{onHow \?\? \(\(\) => scrollToPart\(GUEST_HOW_ID\)\)\}/);
  const page = read(PAGE);
  assert.match(page, /<GuestMenu apps=\{apps \|\| \[\]\} kind=\{undefined\} onKind=\{onKind\} month=\{month\} onHow=\{onHow\} account=\{project\.signedIn \? null : account\} \/>/);
  // Home's kind can be the landing's, so a kind picked on a project page arrives there.
  const discover = read(DISCOVER);
  assert.match(discover, /const kind = onKindProp \? kindProp \?\? null : ownKind;/);
});

test('the search and How it works on a project page go Home, carrying what was asked', () => {
  const src = read(LANDING);
  assert.match(src, /const toHome = useCallback\(\(ask: \{ query\?: string; kind\?: string \| null; part\?: string \}\) =>/);
  assert.match(src, /if \(\(guestProject \|\| groupsPage\) && value\.trim\(\)\) \{ toHome\(\{ query: value \}\); return; \}/);
  // popstate's restore keeps the words the page carried Home.
  assert.match(src, /const pending = homeAsk\.current\.query;/);
  assert.match(src, /onHow=\{\(\) => toHome\(\{ part: GUEST_HOW_ID \}\)\}/);
  assert.match(src, /onKind=\{\(k\) => toHome\(\{ kind: k, part: GUEST_APPS_ID \}\)\}/);
});

const PROJECT = 'frontend/src/features/guest/guest-project.tsx';
const VISITOR = 'frontend/src/features/guest/visitor-view.tsx';
const TOKENS = ['--ghp-card', '--ghp-edge', '--ghp-ink', '--ghp-mut', '--ghp-line', '--ghp-sun', '--ghp-sun-ink', '--ghp-pill-line', '--ghp-serif', '--ghp-ground'];
const block = () => {
  const css = read('public/css/app.css');
  const start = css.indexOf('/* ── THE SIGNED-OUT PROJECT PAGE, VERSION H (9 Dec 2026)');
  assert.ok(start > 0, 'the block is there');
  const end = css.indexOf('/* ── ', start + 10);
  return css.slice(start, end > 0 ? end : undefined);
};

test('the project page carries its own H look: its hook and its colour, wherever it is drawn', () => {
  const html = renderComponent(PROJECT, 'GuestProject', { app: APP, onIntent() {}, onOpenInside() {}, onShare() {} });
  assert.match(html, /^(?:<link rel="preload" as="image" href="\/brand\/groups\/avatar-[fm]\d\.webp"\/>)*<div data-guest-project="game-corner" data-guest-h-project="" class="[^"]*" style="--ghp-color:[^"]+">/);
  const src = read(PROJECT);
  assert.match(src, /data-ghp-link=""[^>]*data-guest-votes-all=""|data-guest-votes-all=""[^>]*data-ghp-link=""/);
  assert.match(src, /data-guest-live-all=""[^>]*data-ghp-link=""|data-ghp-link=""[^>]*data-guest-live-all=""/);
  assert.equal((src.match(/data-ghp-more-pill=""/g) || []).length, 4, 'each More row\'s pill');
  assert.match(read(VISITOR), /data-ghp-ground=""/);
});

test('one CSS block draws it from tokens, declared for light and for dark', () => {
  const css = block();
  const light = css.match(/html:root \[data-guest-h-project\], html:root \[data-ghp-ground\] \{([^}]*)\}/);
  const dark = css.match(/html:root\.dark \[data-guest-h-project\], html:root\.dark \[data-ghp-ground\] \{([^}]*)\}/);
  assert.ok(light && dark, 'a light and a dark token rule');
  for (const tok of TOKENS) {
    assert.ok(light[1].includes(`${tok}:`), `light ${tok}`);
    if (tok !== '--ghp-serif') assert.ok(dark[1].includes(`${tok}:`), `dark ${tok}`);
  }
  // Below the token rules no rule names a colour of its own.
  const rules = css.slice(css.indexOf(dark[0]) + dark[0].length);
  for (const m of rules.matchAll(/(?:^|[;{\s])(color|background|background-color|box-shadow|border-color)\s*:\s*([^;}]+)/g)) {
    assert.ok(/var\(|^(none|transparent|inherit)\b/.test(m[2].trim()), `${m[1]}: ${m[2]}`);
  }
  // The dark rule's inks are the shell's --dark-* ones or translucent cream (THE DARK INK CEILING).
  for (const ink of ['--ghp-ink', '--ghp-mut', '--ghp-sun']) {
    const v = dark[1].match(new RegExp(`${ink}:\\s*([^;]+);`))[1];
    assert.match(v, /^(var\(--dark-[\w-]+\)|rgb\(255 254 234 \/ 0\.\d+\))$/, `${ink}: ${v}`);
  }
  // The banner is its own block (THE APP PAGE'S BANNER, Round 2 of 15 Dec
  // 2026), the hub's too. The project's colour stays behind its picture, and
  // beside the menu the words keep room for "Sign up to open" whole.
  const all = read('public/css/app.css');
  const at = all.indexOf("/* ── THE APP PAGE'S BANNER");
  assert.ok(at > 0, 'the banner block is there');
  const banner = all.slice(at);
  assert.match(banner, /html:root \.apb > \.apb-pic > \[data-project-preview\] \{[^}]*background: var\(--apb-color, #2a2e34\);/);
  assert.match(banner, /html:root \.apb > \.apb-pic \{ flex: 1\.15 1 380px; min-width: 0; \}\s*html:root \.apb > \.apb-words \{[^}]*flex: 1 1 340px;/);
  assert.doesNotMatch(css, /\[data-project-card="guest"\]/, 'the H block draws no card of its own any more');
  // In the dark, the join card's second pill is Home's white pill in the dark, as Explore apps.
  assert.match(dark[1], /--ghp-white: var\(--dark-cream-fill\)/);
  // Visitor view stands on the same ground.
  assert.match(css, /\[data-ghp-ground\][^{]*\{[^}]*background: var\(--ghp-ground\)/);
});

// Review of 9 Dec 2026: inside the Homeroom app, #apps is the app's own
// Discover under its back-arrow bar, which has no search: a project page
// there keeps the app's bar as it was, with no H search or How it works.
test('inside the Homeroom app a project page keeps its bar: no H search or How it works', () => {
  const src = read(LANDING);
  assert.match(src, /const guestBarH = guestTop && \(guestHomePage \|\| \(\(guestProjectPage \|\| guestGroupsPage\) && !\(storyOn && inApp\)\)\);/);
});

test('what a project page asked Home for never outlives the visit: cleared once neither page is drawn', () => {
  const src = read(LANDING);
  assert.match(src, /if \(!guestHomePage && !guestProjectPage\) homeAsk\.current = \{\};/);
});

test('on a project page no kind in the menu is pressed: it is not a list of apps', () => {
  assert.match(read(HOME), /aria-pressed=\{kind === null\} data-guest-h-kind="all"/);
  assert.match(read(PAGE), /<GuestMenu apps=\{apps \|\| \[\]\} kind=\{undefined\}/);
  const html = renderComponent(PAGE, 'GuestProjectPage', pageProps());
  const menu = html.slice(0, html.indexOf('</aside>'));
  assert.match(menu, /aria-pressed="false" data-guest-h-kind="all"/);
  assert.doesNotMatch(menu, /aria-pressed="true"/);
});

test('the project page\'s menu has Home\'s sign-in corner, and none for a waiting account', () => {
  const page = read(PAGE);
  assert.match(page, /month=\{month\} onHow=\{onHow\} account=\{project\.signedIn \? null : account\} \/>/);
  assert.match(read(LANDING), /onStart=\{startFromHome\}\n\s*account=\{menuAccount\}\n\s*\/>/);
});

// How this app works is laid out by the strip's own width, not the window's:
// the Browse menu beside the page takes a third of a laptop's window. A
// wrapping row of four left one pair alone on a row at 800 to 1200px and
// squeezed each pair's lines into two at 1280px. Each step starts where the
// longest line a project can show still fits on one line (15 Dec 2026: the
// pairs follow the project's rules, and those lines are longer), so there is
// no single row of all four.
test('How this app works never leaves a pair alone on a row: one grid, stepped by the strip\'s width', () => {
  const css = read('public/css/app.css');
  assert.match(css, /\[data-guest-how\] \{ border-radius: 22px; container: guest-how \/ inline-size; \}/);
  assert.match(css, /\[data-guest-how-parts\] \{ display: grid; grid-template-columns: minmax\(0, 1fr\); align-items: center; gap: 0\.875rem 1\.75rem; \}/);
  const steps = [...css.matchAll(/@container guest-how \(min-width: (\d+)px\) \{\n\s*html:root \[data-guest-h-project\] \[data-guest-how-parts\] \{ grid-template-columns: ([^;]+); \}/g)]
    .map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(steps, [
    [540, '220px minmax(0, 1fr)'],
    [890, 'repeat(3, minmax(0, 1fr))'],
  ]);
  // The heading stands beside the three, then over them.
  assert.match(css, /\(min-width: 540px\) \{[^@]*\[data-guest-how-head\] \{ grid-row: 1 \/ span 3; \}/);
  assert.match(css, /\(min-width: 890px\) \{[^@]*\[data-guest-how-head\] \{ grid-row: auto; grid-column: 1 \/ -1; \}/);
  // Room for the longest line at each step: beside a 220px heading and a
  // 28px gap, and in a third of the strip less two gaps, each less the
  // tile and its gap (42px).
  const LONGEST = 234;
  assert.ok(540 - 220 - 28 - 42 >= LONGEST, 'beside the heading');
  assert.ok((890 - 2 * 28) / 3 - 42 >= LONGEST, 'in a third of the strip');
  // The parts are the grid's own children, and nothing in the markup sizes them.
  const src = read('frontend/src/features/guest/guest-project.tsx');
  const how = src.slice(src.indexOf('<section data-guest-how=""'), src.indexOf('</section>', src.indexOf('<section data-guest-how=""')));
  assert.match(how, /<section data-guest-how="" className=\{cn\(PEOPLE_CARD, 'mt-4 px-5 py-4 md:mt-5'\)\}>\n\s*<div data-guest-how-parts="">\n\s*<div data-guest-how-head=""/);
  assert.doesNotMatch(how, /flex-\[|flex-wrap/);
});
