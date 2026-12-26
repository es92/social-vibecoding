// The signed-in Home's welcome hero (frontend/src/features/home/hero.tsx,
// its place in ./index.tsx, and its week: src/services/home-week.js, read
// with Home's blocks by GET /api/home-panels and shaped by
// HomePanels.weekView).
//
// What this pins:
//
//   1. The pieces: the greeting by the part of the day and the first name,
//      the votes only above zero and then the sun pill, New project only
//      where the grid offers it (white beside the votes, the sun pill without
//      them), and the newest change, with the week's count, only once Get
//      started is not drawn.
//   2. The structure: the hero keeps the search row's id and Home's one
//      search field, the sky wraps the hero and Pinned apps, and the right
//      column holds Get started and the newest change.
//   3. The week: who counts as "your apps", what "went live" means, the
//      route carrying it beside the panels, and the view the client draws.
//
// Run with: node --test tests/home-hero.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { PANELS_SRC } = require('./helpers/home-modules');
const { installPanelsStore } = require('./helpers/home-grid-store');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { englishPlatformI18n } = require('./lib/platform-i18n');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const HERO = 'frontend/src/features/home/hero.tsx';
const ISLAND = read('frontend/src/features/home/index.tsx');
const CSS = read('public/css/app.css');
const hero = () => loadTsx(HERO);
const html = (name, props) => renderToHtml(createElement(hero()[name], props));

const LATEST = {
  number: 12,
  title: 'Trails can be sorted by length',
  slug: 'trail-log',
  name: 'Trail log',
  icon: { url: null, emoji: '🥾', color: '#cfe6ff' },
  picture: '/app-illustrations/abc',
  liveAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  href: '#app/trail-log/dev/changes/12',
};

// ── The pieces ────────────────────────────────────────────────────────

test('the greeting: the part of the day, and the first word of the chosen name', () => {
  const { dayPart, firstName } = hero();
  assert.deepEqual([0, 11, 12, 17, 18, 23].map(dayPart), ['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
  assert.equal(firstName('Jo Smith'), 'Jo');
  assert.equal(firstName('  Ana  '), 'Ana');
  assert.equal(firstName('[Staging demo] usernode-capture'), 'usernode-capture', 'a bracketed tag is not a name');
  assert.equal(firstName(''), '');
  assert.equal(firstName(null), '');
  // The prerender cannot know the clock or the name, and the served document
  // carries no <h1>: an empty box, which becomes the greeting before the first
  // paint once somebody is signed in (tests/home-first-paint.test.js has its room).
  assert.equal(html('HeroGreeting', {}).replace(/<[^>]*>/g, ''), '');
  assert.doesNotMatch(html('HeroGreeting', {}), /<h1|data-home-hero-title/);
  const src = read(HERO);
  assert.match(src, /useIsomorphicLayoutEffect\(\(\) => \{/);
  assert.match(src, /document\.addEventListener\('sv:session', read\)/);
  assert.match(src, /return user \? \{ name: greetingName\(user\) \} : null;/);
  assert.match(src, /<h1 ref=\{heading\} className="gh-hero-title home-hero-title" data-home-hero-title="">\{words\}<\/h1>/);
  // One line on a computer: a greeting with the name that overflows the
  // heading greets without it, measured when the heading's box changes and
  // when the fonts arrive, and a resize greets afresh. A phone's wraps.
  assert.match(src, /if \(!now \|\| !now\.name \|\| !el\.clientWidth \|\| !oneLineGreeting\(\)\) return;/);
  assert.match(src, /if \(el\.scrollWidth > el\.clientWidth \+ 1\) setSaid\(\{ part: now\.part, name: '' \}\);/);
  assert.match(src, /new ResizeObserver\(check\)/);
  assert.match(src, /document\.fonts\?\.ready\?\.then\(check\)/);
  assert.match(src, /window\.addEventListener\('resize', read\)/);
  assert.match(CSS, /html:root #home-screen \.home-hero-title \{[^}]*white-space: nowrap; overflow: hidden;/);
  // The clipped box reaches below the line, or it cuts the tail of a "g".
  assert.match(CSS, /html:root #home-screen \.home-hero-title \{[^}]*padding-bottom: 0\.16em; margin-bottom: -0\.16em;/);
  for (const id of ['morning', 'afternoon', 'evening', 'morningPlain', 'afternoonPlain', 'eveningPlain']) {
    assert.ok(src.includes(`'home:hero.greeting.${id}'`), id);
  }
});

test('the greeting\'s name: the chosen name, else a username they chose, else none', () => {
  const { greetingName } = hero();
  assert.equal(greetingName({ displayName: 'Christopher Robin', username: 'cr' }), 'Christopher');
  assert.equal(greetingName({ displayName: '', username: 'evan' }), 'evan', 'no display name: the username');
  assert.equal(greetingName({ displayName: null, username: 'evan' }), 'evan');
  assert.equal(greetingName({ displayName: '[Staging demo]', username: 'evan' }), 'evan', 'a tag alone is no name');
  assert.equal(greetingName({ displayName: '', username: 'jo-smith-4821', usernameProvisional: true }), '', 'a provisional handle is not theirs');
  assert.equal(greetingName({ displayName: '', username: 'jo@example.com', needsUsernameChoice: true }), '', 'nor one still to be chosen');
  assert.equal(greetingName({ displayName: 'Jo', username: 'jo-4821', usernameProvisional: true }), 'Jo', 'the chosen name wins either way');
  assert.equal(greetingName({ displayName: '', username: '' }), '');
  assert.equal(greetingName(null), '');
});

test('one line on a computer, two on a phone, where the name is kept', () => {
  const src = read(HERO);
  assert.match(src, /function oneLineGreeting\(\): boolean \{\s*try \{ return !!window\.matchMedia\?\.\(DESKTOP_QUERY\)\.matches; \}/);
  assert.match(CSS, /@media \(max-width: 767\.98px\) \{[\s\S]*?html:root #home-screen \.home-hero-title \{ font-size: 2rem; line-height: 1\.04; white-space: normal; overflow: visible; overflow-wrap: anywhere; text-wrap: balance; \}/);
});

test('the actions: New project where the grid offers it, the votes only above zero', () => {
  assert.equal(html('HeroActionsView', { canCreate: false, votes: 0 }),
    '<div class="gh-hero-actions home-hero-actions" data-home-hero-actions=""></div>');
  // ONE SUN PILL: the votes while any wait, first and with a ballot box, and
  // New project white after them; with none, New project is the sun pill.
  const both = html('HeroActionsView', { canCreate: true, votes: 2 });
  assert.match(both, /^<div [^>]*><a href="#needs" class="gh-pill gh-pill-sun" data-home-hero-votes="" aria-label="2 votes waiting on you"><span class="home-hero-votes-mark" aria-hidden="true">🗳️<\/span><span class="home-hero-votes-long" aria-hidden="true">2 votes waiting on you<\/span><span class="home-hero-votes-short" aria-hidden="true">2 votes waiting<\/span><\/a><button type="button" id="home-new-project-top" class="gh-pill gh-pill-white"><svg [^>]*class="gh-pill-plus"[^>]*>[\s\S]*?<\/svg>New project<\/button><\/div>$/);
  const quiet = html('HeroActionsView', { canCreate: true, votes: 0 });
  assert.match(quiet, /^<div [^>]*><button type="button" id="home-new-project-top" class="gh-pill gh-pill-sun">/);
  assert.doesNotMatch(quiet, /data-home-hero-votes|🗳️/);
  for (const [canCreate, votes] of [[true, 2], [true, 0], [false, 2]]) {
    assert.equal((html('HeroActionsView', { canCreate, votes }).match(/gh-pill-sun/g) || []).length, 1, `${canCreate} ${votes}`);
  }
  // Home's own rule for New project paints it, so the white one is said there too.
  assert.match(CSS, /html:root #home-screen #home-search-bar #home-new-project-top\.gh-pill-white \{ background: var\(--gh-white\); color: var\(--gh-white-ink\); \}/);
  assert.match(html('HeroActionsView', { canCreate: false, votes: 1 }), /aria-label="1 vote waiting on you"/);
  // The votes are the Communities tab's own count.
  assert.match(read(HERO), /votes=\{Number\(scope\.badgeNeeds\) \|\| 0\}/);
  assert.match(read(HERO), /canCreate=\{!!\(grid\.ready && grid\.create\)\}/);
});

test('the newest change: only once Get started is not drawn, and it opens the change', () => {
  const week = { changes: 3, latest: LATEST };
  assert.doesNotMatch(html('HeroLatestView', { painted: false, startedShown: false, week }), /<a |data-home-hero-latest|Trail/, 'before the first paint, its shape alone');
  assert.equal(html('HeroLatestView', { painted: true, startedShown: true, week }), '');
  assert.equal(html('HeroLatestView', { painted: true, startedShown: false, week: { changes: 3, latest: null } }), '');
  assert.equal(html('HeroLatestView', { painted: true, startedShown: false, week: null }), '');
  const card = html('HeroLatestView', { painted: true, startedShown: false, week });
  // One link, named by what both of its forms show.
  assert.match(card, /^<a href="#app\/trail-log\/dev\/changes\/12" class="home-latest" data-home-hero-latest="" aria-label="3 changes went live this week\. The newest, in Trail log: Trails can be sorted by length">/);
  assert.equal((card.match(/<a /g) || []).length, 1);
  assert.match(card, /<span class="home-latest-picture" aria-hidden="true"><img src="\/app-illustrations\/abc" alt="" loading="lazy" draggable="false"\/><\/span>/);
  assert.match(card, /<span class="home-latest-top"><b class="home-latest-app">Trail log<\/b><span class="home-latest-when"><svg [\s\S]*?<\/svg>2h ago<\/span><\/span><span class="home-latest-title">Trails can be sorted by length<\/span>/);
  assert.match(card, /<span class="home-latest-count">3 went live this week<\/span><span class="home-latest-open">See it →<\/span>/);
  // Under the words it is one line: the app's icon and the count.
  assert.match(card, /<span class="home-latest-line" aria-hidden="true"><span class="home-latest-icon" style="background:#cfe6ff" aria-hidden="true"><span>🥾<\/span><\/span><span class="home-latest-line-words"><b>3 changes<\/b> went live this week<\/span><span>→<\/span><\/span><\/a>$/);
  // With no picture, the app's icon stands in its place.
  const plain = html('HeroLatestView', { painted: true, startedShown: false, week: { changes: 1, latest: { ...LATEST, picture: null } } });
  assert.match(plain, /<span class="home-latest-picture" aria-hidden="true"><span class="home-latest-icon"/);
  assert.match(plain, /aria-label="1 change went live this week, in Trail log: Trails can be sorted by length"/);
  assert.match(plain, /<b>1 change<\/b> went live this week/);
});

// ── The structure ─────────────────────────────────────────────────────

test('the hero keeps the search row\'s id and Home\'s one search field, inside the sky with Pinned apps', () => {
  assert.equal((ISLAND.match(/id="home-search-input"/g) || []).length, 1);
  assert.equal((ISLAND.match(/id="home-search-bar"/g) || []).length, 1);
  const sky = ISLAND.slice(ISLAND.indexOf('<div className="home-sky" data-home-sky="">'), ISLAND.indexOf('<HomeSearchMake />'));
  assert.ok(sky.includes('<section id="home-search-bar" className="gh-hero home-hero" data-home-hero="" data-revealed="true">'));
  assert.match(sky, /<div className="home-hero-words">\s*<HeroGreeting \/>\s*<div className="relative home-hero-search">[\s\S]*?id="home-search-input"[\s\S]*?<\/div>\s*<HeroActions \/>/);
  assert.match(sky, /<div className="home-hero-aside" data-home-hero-aside="">\s*<StartedSection \/>\s*<HeroLatest \/>\s*<\/div>/);
  assert.ok(sky.indexOf('<section id="home-apps-section"') > sky.indexOf('data-home-hero-aside'), 'Pinned apps under the hero, in the sky');
  // The row it replaced is gone, and the sky is inside #home-body, where the checks look for Pinned apps.
  assert.doesNotMatch(ISLAND, /wip-topbar|<WipCta id="home-new-project-top"/);
  assert.ok(ISLAND.indexOf('id="home-body"') < ISLAND.indexOf('data-home-sky'));
  // The prerendered document ships it.
  const doc = read('public/index.html');
  assert.match(doc, /<div class="home-sky" data-home-sky=""><section id="home-search-bar" class="gh-hero home-hero" data-home-hero="" data-revealed="true">/);
  assert.doesNotMatch(doc, /data-home-hero-title/, 'no greeting before anybody is known');
});

test('the search: plain words and a key chip on a computer, the ellipsis and no chip on a phone', () => {
  const { message } = require('./lib/platform-i18n');
  assert.equal(message('home:search.placeholderPlain'), 'Search apps and communities');
  assert.equal(message('home:search.placeholder'), 'Search apps and communities…');
  assert.equal(message('home:search.keyCtrl'), 'Ctrl K');
  assert.equal(html('HeroSearchKey', {}), '', 'no chip in the prerender, nor on a phone');
  const src = read(HERO);
  assert.match(src, /<kbd className="home-hero-search-key" aria-hidden="true">\s*\{key === 'cmd' \? t\('home:search\.keyCmd'\) : t\('home:search\.keyCtrl'\)\}/);
  const hint = read('frontend/src/features/home/search-hint.ts');
  assert.match(hint, /return wide \? hint : 'none';/);
  assert.match(hint, /return key === 'none' \? t\('home:search\.placeholder'\) : t\('home:search\.placeholderPlain'\);/);
  assert.match(ISLAND, /<HeroSearchKey \/>\s*<\/div>\s*<HeroActions \/>/);
  assert.ok(CSS.includes('html:root #home-screen #home-search-input:not(:placeholder-shown) ~ .home-hero-search-key { display: none; }'));
});

test('the layout: the sky\'s own width decides, two level columns from 760px of it, one line for the newest change under that', () => {
  assert.match(CSS, /html:root #home-screen \.home-sky \{[^}]*container: home-sky \/ inline-size;/);
  const at = (from) => {
    const start = CSS.indexOf(from);
    assert.ok(start > 0, from);
    return CSS.slice(start, CSS.indexOf('\n}\n', start));
  };
  const narrow = at('@container home-sky (max-width: 759.98px) {');
  assert.ok(narrow.includes('.home-latest > :is(.home-latest-picture, .home-latest-words) { display: none; }'));
  const two = at('@container home-sky (min-width: 760px) {');
  assert.match(two, /\.home-hero:is\(:has\(> \.home-hero-aside > :is\(#home-started-section:not\(\.hidden\), \[data-home-hero-latest\]\)\), html\[data-home-hold~="beside"\] :has\(> \.home-hero-aside > \.home-beside-wait\)\) \{ grid-template-columns: minmax\(0, 1fr\) min\(48\.5%, 440px\); column-gap: 24px; \}/);
  assert.ok(two.includes('.home-latest > .home-latest-line { display: none; }'));
  // Level: the words spread to the card's height, and the card stretches to theirs.
  assert.match(CSS, /html:root #home-screen \.home-hero-words \{[^}]*justify-content: space-between;/);
  assert.match(two, /\.home-latest \{\s*flex: 1 1 auto; display: flex; min-height: 168px;/);
  // The votes button says its whole sentence where there is room for it.
  assert.ok(CSS.includes('html:root #home-screen .home-hero-votes-long { display: none; }'));
  assert.match(at('@container home-sky (min-width: 1000px) {'), /\.home-hero-votes-long \{ display: inline; \}\s*html:root #home-screen \.home-hero-votes-short \{ display: none; \}/);
  assert.match(CSS, /html:root #home-screen \.home-hero \{\s*display: grid;[^}]*padding: 30px 40px;/);
  assert.ok(CSS.includes('html:root #home-screen .home-sky > #home-apps-section { padding-inline: 40px; margin-top: -15px; }'));
  assert.match(CSS, /mask-image: linear-gradient\(180deg, #000 0, #000 36%, rgb\(0 0 0 \/ 0\.6\) 62%, rgb\(0 0 0 \/ 0\.18\) 84%, transparent 100%\);/);
  // Nothing fades the hero as it scrolls.
  assert.doesNotMatch(CSS, /#home-search-bar\[data-revealed="false"\]/);
});

// ── The week ──────────────────────────────────────────────────────────

const homeWeek = require('../src/services/home-week');

test('your apps are the ones you pinned or chose to join; went live is live_at in the last week', () => {
  for (const sql of [homeWeek.COUNT_SQL, homeWeek.LATEST_SQL]) {
    assert.match(sql, /m\.user_id = \$1 AND m\.source <> 'auto'/, 'the community every account is put in is not yours until you take part');
    assert.match(sql, /f\.user_id = \$1 AND NOT f\.hidden/);
    assert.match(sql, /a\.view_visibility = 'public'/, 'a pinned private app you are not in is left out');
    assert.match(sql, /cs\.status = 'merged' AND cs\.live_at IS NOT NULL\s+AND cs\.live_at >= NOW\(\) - INTERVAL '7 days'/);
    assert.match(sql, /a\.moderation_suspended_at IS NULL/);
  }
  assert.match(homeWeek.LATEST_SQL, /ORDER BY cs\.live_at DESC, cs\.id DESC\s+LIMIT 5/);
});

test('buildWeek: the count and the newest change with a real title', async () => {
  const at = new Date('2026-12-18T10:00:00Z');
  const pool = {
    query: async (sql, params) => {
      assert.deepEqual(params, [7]);
      if (sql.includes('COUNT(*)')) return { rows: [{ changes: 4 }] };
      return {
        rows: [
          { pr_number: 30, title: "jo's changes", live_at: at, slug: 'x', name: 'X' },
          { pr_number: 29, title: 'Darker header', live_at: at, slug: 'recipes', name: 'Recipes', icon_image_id: 'ic1', icon_emoji: null, icon_color: '#fff', illustration_id: 'ill1' },
        ],
      };
    },
  };
  const week = await homeWeek.buildWeek(pool, { id: 7 });
  assert.equal(week.changes, 4);
  assert.deepEqual(week.latest, {
    number: 29,
    title: 'Darker header',
    slug: 'recipes',
    name: 'Recipes',
    icon: { url: '/app-icons/ic1', emoji: null, color: '#fff' },
    picture: '/app-illustrations/ill1',
    liveAt: at.toISOString(),
  });
  const quiet = { query: async (sql) => ({ rows: sql.includes('COUNT(*)') ? [{ changes: 0 }] : [] }) };
  assert.deepEqual(await homeWeek.buildWeek(quiet, { id: 7 }), { changes: 0, latest: null });
  assert.deepEqual(await homeWeek.buildWeek(quiet, null), { changes: 0, latest: null });
  assert.equal(homeWeek.demoWeek({ week: 'none' }).changes, 0);
  assert.equal(homeWeek.demoWeek({}).latest.slug, 'demo-trail-log');
});

test('the route carries the week beside the panels, and a failed read is no week', () => {
  const route = read('src/routes/home-panels.js');
  assert.match(route, /week = demo\s*\? homeWeek\.demoWeek\(\{ week: typeof req\.query\.week === 'string' \? req\.query\.week : '' \}\)\s*: await homeWeek\.buildWeek\(pool, req\.user\);/);
  assert.match(route, /return res\.json\(\{ registry, hidden: \[\], panels, week \}\);/);
  assert.match(read('frontend/src/features/home/home-panels.js'), /const week = here\.get\('week'\);\s*if \(week\) params\.set\('week', week\);/);
});

function makeHomePanels() {
  const sandbox = {
    console,
    App: { user: { id: 1 } },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    setTimeout, clearTimeout, URLSearchParams, Date,
    location: { search: '', hash: '' },
    addEventListener: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = englishPlatformI18n();
  vm.createContext(sandbox);
  installPanelsStore(sandbox);
  vm.runInContext(`${PANELS_SRC}\n;globalThis.__HP = HomePanels;`, sandbox);
  return { HP: sandbox.__HP, sandbox };
}

test('weekView: nothing at zero or without an answer, and the change\'s own page', () => {
  const { HP, sandbox } = makeHomePanels();
  const plain = (v) => JSON.parse(JSON.stringify(v));
  assert.equal(HP.weekView(null), null);
  assert.equal(HP.weekView({ changes: 0, latest: null }), null);
  assert.deepEqual(plain(HP.weekView({ changes: 2, latest: null })), { changes: 2, latest: null });
  const { href, ...latest } = LATEST;
  assert.deepEqual(plain(HP.weekView({ changes: 3, latest: { ...latest, slug: 'trail log' } })).latest.href, '#app/trail%20log/dev/changes/12');
  assert.equal(HP.weekView({ changes: 3, latest: { ...latest, number: 0 } }).latest, null, 'no change number, no card');
  HP._data = { registry: [], hidden: [], panels: [], week: { changes: 3, latest } };
  HP._answered = true;
  HP.render();
  assert.equal(sandbox.panelsStore.get().week.changes, 3);
  assert.equal(sandbox.panelsStore.get().week.latest.href, '#app/trail-log/dev/changes/12');
});

// ── The icon grid ─────────────────────────────────────────────────────

const HomeLayout = (() => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(`${read('frontend/src/features/home/home-layout.js').replace(/^export .*$/gm, '')}\n;globalThis.__L = HomeLayout;`, sandbox);
  return sandbox.__L;
})();

test('repack: the stored cells in reading order, as many columns as the icons have, and back', () => {
  const at = (l) => l.map((it) => `${it.slug}@${it.col},${it.row}`);
  // A phone's layout with a hole (b at col 2, c on the next row).
  const stored = [
    { type: 'app', slug: 'c', col: 0, row: 1 },
    { type: 'app', slug: 'a', col: 0, row: 0 },
    { type: 'app', slug: 'b', col: 2, row: 0 },
    { type: 'app', slug: 'o', col: 0, row: HomeLayout.MAX_ROWS },
  ];
  assert.deepEqual(at(HomeLayout.repack(stored, 9)), ['a@0,0', 'b@1,0', 'c@2,0', 'o@3,0'], 'the icons keep the order and drop the hole');
  assert.deepEqual(at(HomeLayout.repack(stored, 2)), ['a@0,0', 'b@1,0', 'c@0,1', 'o@1,1']);
  // A drop on the icons is saved back as the stored four columns, in the same order.
  const view = HomeLayout.repack(stored, 9);
  const moved = HomeLayout.place(view, view[0], 6, 0, 9);
  assert.deepEqual(at(HomeLayout.repack(HomeLayout.repack(moved, 9), 4)), ['b@0,0', 'c@1,0', 'o@2,0', 'a@3,0']);
  // Past the canvas is the overflow region, in order.
  const many = Array.from({ length: 4 * HomeLayout.MAX_ROWS + 2 }, (_, i) => ({ type: 'app', slug: `s${i}`, col: i % 4, row: Math.floor(i / 4) }));
  const packed = HomeLayout.repack(many, 4);
  assert.equal(packed.filter((it) => it.row >= HomeLayout.MAX_ROWS).length, 2);
});

test('home.js draws the stored layout as icons from 768px and saves a drop as four columns', () => {
  const home = read('frontend/src/features/home/home.js');
  assert.match(home, /const layout = wide \? HomeLayout\.repack\(stored, cols\) : stored;\s*Home\._viewLayout = wide \? layout : null;/);
  assert.match(home, /const rowBound = wide \? Home\.WIDE_ROWS - 1 : HomeLayout\.defaultRowBound\(layout, cols, rowBudget\);/);
  assert.match(home, /WIDE_TILE_W: 104,\s*WIDE_TILE_GAP: 8,\s*WIDE_ROWS: 2,/);
  assert.match(home, /Math\.floor\(\(width \+ Home\.WIDE_TILE_GAP\) \/ pitch\)/, 'as many columns as auto-fill makes');
  assert.match(home, /const next = placed && Home\._viewLayout \? HomeLayout\.repack\(placed, cols\) : placed;/);
  assert.match(home, /const next = Home\._viewLayout \? HomeLayout\.repack\(plan\.next, storedCols\) : plan\.next;[\s\S]{0,200}?Home\._persistLayout\(storedCols, next\);/);
  assert.match(home, /const layout = Home\._viewLayout \|\| Home\._layoutCache \|\| Home\.currentLayout\(cols\);/);
  // The server's four columns are untouched.
  assert.match(read('frontend/src/features/home/home-layout.js'), /MAX_COLS: 4,/);
});

test('the icons: 104px columns from 768px, four on a phone, no card and no box', () => {
  assert.ok(CSS.includes('padding: 0; grid-template-columns: repeat(auto-fill, 104px); gap: 6px 8px;'));
  assert.ok(CSS.includes('grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px 4px;'));
  assert.match(CSS, /html:root #home-screen #home-apps-section #app-list > \.app-card > \.relative > \.app-icon-tile \{\s*width: 64px; height: 64px; border-radius: 17px;/);
  assert.match(CSS, /html:root #home-screen #home-apps-section > \.wip-card:has\(> #app-list\) \{\s*padding: 0; border-radius: 0; background: none;/);
  assert.ok(CSS.includes('html:root #home-screen #home-apps-section #app-list :is(.app-card-desc, .app-card-people) { display: none; }'));
});
