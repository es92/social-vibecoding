// Which screen a cold document SHOWS, before the router has decided.
//
// ── The lie this replaces ──────────────────────────────────────────────
//
// The prerender ships `#home-screen` visible and every other root hidden,
// because a static render has no route to read. public/sw.js then serves that
// document to every navigation it can win, so the home feed was the first
// thing painted on EVERY address — a board deep link, a settings link, a
// signed-out visitor headed for the marketing page.
//
// Measured on a 4x-throttled cold load of `/app/<slug>/board`: home visible at
// 263ms, home's own launcher skeleton filling in at 1744ms, the app view
// finally taking over at 2225ms. Two seconds of watching the wrong page load,
// and the skeleton made it worse — a screen that is visibly working is a
// screen you believe.
//
// ── Why it runs where it runs ──────────────────────────────────────────
//
// At app.js MODULE SCOPE, not on DOMContentLoaded and not after hydration.
// app.js is a classic script at the end of <body> and the React entry is a
// deferred module, so this is the earliest moment the roots exist. The two
// later seams were both measured and both lose: `init()` awaits
// `/api/auth/me` (a 2s budget) before it can route, and hydration itself
// landed at ~2000ms in the same trace. With a slow session endpoint the right
// screen is up at 653ms instead of ~2450ms.
//
// Run with: node --test tests/boot-screen.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const APP = read('public/js/app.js');

/**
 * `App._bootScreenFor` as a callable, lifted out of app.js by source.
 *
 * It is a PURE function of (hash, pathname, signedIn) precisely so it can be
 * exercised rather than pattern-matched: the mapping is the thing that has to
 * be right, and a regex over its source proves only that somebody typed a
 * screen id near a route name.
 */
function bootScreenFor() {
  const at = APP.indexOf('App._bootScreenFor = function');
  assert.ok(at > -1, 'App._bootScreenFor not found');
  const src = APP.slice(at, APP.indexOf('\n};', at) + 3);
  const sandbox = { App: {} };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.App._bootScreenFor;
}

// ── Signed in ──────────────────────────────────────────────────────────

test('a signed-in address resolves to the root it lands on', () => {
  const f = bootScreenFor();
  for (const [hash, expected] of [
    ['#app/demo-app/board', 'app-view'],
    ['#app/demo-app/activity', 'app-view'],
    ['#app/demo-app/dev/sessions/12', 'app-view'],
    // One Home (#6361): Discover's old addresses are rewritten in place,
    // its list to Home (the prerender), an app's details to its hub.
    ['#apps', null],
    ['#apps/demo-app', 'app-view'],
    ['#settings', 'settings-screen'],
    ['#settings/notifications', 'settings-screen'],
    ['#admin', 'admin-screen'],
    ['#messages', 'messages-screen'],
    // Global Chat's old address, removed with it: the inbox opens.
    ['#chat/95df0790-4873-43cc-9608-728f3349da50', 'messages-screen'],
    ['#leaderboard', 'leaderboard-screen'],
  ]) {
    assert.equal(f(hash, '/', true), expected, `${hash} → ${expected}`);
  }
});

test('home and anything unrecognised leave the prerender alone', () => {
  const f = bootScreenFor();
  // null means "do nothing", and the prerender already shows home. An address
  // this has not heard of gets today's behaviour rather than an invented guess.
  assert.equal(f('', '/', true), null, 'the bare root is home');
  assert.equal(f('#', '/', true), null);
  assert.equal(f('#nonsense/deep/path', '/', true), null);
  // #notifications is a SHEET presented over whatever screen you are on, and
  // on a cold boot that screen is home. Revealing a root for it would be wrong.
  assert.equal(f('#notifications', '/', true), null);
});

test('a clean /app/<slug> path counts, not just the fragment', () => {
  // The router reads both spellings (`_appRouteFromPath`), and the clean path
  // is what an app address normalises to — so a reload of an open app arrives
  // with no fragment at all.
  const f = bootScreenFor();
  assert.equal(f('', '/app/demo-app', true), 'app-view');
  assert.equal(f('', '/app/demo-app/board', true), 'app-view');
  assert.equal(f('', '/apps', true), null, '/apps is not an app route');
  assert.equal(f('', '/app/', true), null, 'a slugless /app/ names no app');
});

// ── Signed out ─────────────────────────────────────────────────────────

test('signed out, the anonymous shell outranks the route', () => {
  const f = bootScreenFor();
  // A signed-out DEEP LINK lands on the landing screen, which opens its
  // sign-in sheet titled for the link (AuthScreens.showSignInFor, #5264).
  // It used to land on the full-page sign-in form. An app PATH counts too:
  // the board deep link once showed no screen at all.
  assert.equal(f('#app/demo-app/board', '/', false), 'auth-landing-screen');
  assert.equal(f('#settings', '/', false), 'auth-landing-screen');
  assert.equal(f('', '/app/demo-app', false), 'auth-landing-screen');
  // …and the bare root does land on the marketing page.
  assert.equal(f('', '/', false), 'auth-landing-screen');
  // 'waiting' with no session is nobody's queue: the router sends it to
  // landing, so this does too.
  assert.equal(f('#waiting', '/', false), 'auth-landing-screen');
  // The sign-in addresses are the landing, with its sign-in sheet open at
  // their step: the full-page sign-in and register screens are gone.
  assert.equal(f('#login', '/', false), 'auth-landing-screen');
  assert.equal(f('#signup', '/', false), 'auth-landing-screen');
  assert.equal(f('#register/CODE', '/', false), 'auth-landing-screen');
  assert.equal(f('#reset-password/abc', '/', false), 'auth-landing-screen');
  // A bare #waitlist opens Continue on the landing (#5261); check your
  // status is the waitlist screen.
  assert.equal(f('#waitlist', '/', false), 'auth-landing-screen');
  assert.equal(f('#waitlist?confirm=1', '/', false), 'auth-waitlist-screen');
});

test('a public profile is the one address that answers the same either way', () => {
  const f = bootScreenFor();
  assert.equal(f('#profile/someone', '/', false), 'profile-screen',
    'no session needed to read a public profile');
  assert.equal(f('#profile/someone', '/', true), 'profile-screen');
  // The viewer's OWN profile is a signed-in screen, and signed out it is a
  // deep link like any other.
  assert.equal(f('#profile', '/', true), 'profile-screen');
  assert.equal(f('#profile', '/', false), 'auth-landing-screen');
});

// ── How it is applied ──────────────────────────────────────────────────

test('it runs at module scope, guarded, and writes BOTH owners', () => {
  // Module scope: the whole win is being earlier than DOMContentLoaded, which
  // is where App.init() — and its awaited /api/auth/me — begins.
  const call = APP.indexOf('App._applyBootScreen();');
  const hook = APP.indexOf("document.addEventListener('DOMContentLoaded'");
  assert.ok(call > -1 && hook > -1 && call < hook,
    'the call sits at module scope, ahead of the DOMContentLoaded hook — being '
    + 'earlier than App.init() is the entire win');
  assert.match(APP, /typeof document\.getElementById === 'function'/,
    'guarded: a dozen harnesses run this file as a script against a stub '
    + 'document, and a throw here would take App down with it');

  const at = APP.indexOf('App._revealBootScreen = function');
  assert.ok(at > -1, 'App._revealBootScreen not found');
  const body = APP.slice(at, APP.indexOf('\n};', at));
  // BOTH halves, and this is the load-bearing part. Publishing alone leaves
  // React rendering `hidden` over a document that still says visible, which is
  // a hydration mismatch — a console error, which fails proposal checks.
  // Writing the class alone is a write into React-owned DOM that the first
  // render reconciles away.
  assert.match(body, /App\.Visibility\.publish\(id, visible\)/, 'it publishes…');
  assert.match(body, /classList\.toggle\('hidden', !visible\)/, '…and writes the class');
  assert.match(body, /REACT_SCREEN_IDS\.includes\(id\)/,
    'the publish is for the converted roots; the class is for every root');
});

test('the snapshot read is a boolean question, never an identity one', () => {
  const at = APP.indexOf('App._applyBootScreen = function');
  const body = APP.slice(at, APP.indexOf('\n};', at));
  assert.match(body, /!!App\.readSessionSnapshot\(\)/,
    'coerced at the call site: it asks whether this device was signed in, '
    + 'never who as — the cookie stays the sole credential');
  assert.ok(!/isAdmin|hasPlatformAccess/.test(body),
    'no privilege is derived from it');
});

// ── The loading placeholder of the page a link opens (26 Dec 2026) ─────
//
// The head names the page an address opens on <html data-page-placeholder>
// before the first paint (`window.PagePlaceholder`, frontend/src/head.html),
// and the boot step above keeps it only while that page is the one coming.
// The drawing is tests/side-panel-native-browser.test.js's.

const HEAD = read('frontend/src/head.html');
const SCOPE = 'ab'.repeat(32);
const saved = (user, cacheScope = SCOPE) => JSON.stringify({ user: { id: 7, username: 'ada', ...user }, cacheScope });

/** The head's script on one address: the attributes and properties it left on <html>, and its object. */
function placeholderAt(address, { session = saved({}), cookie = `usernode_api_scope=${SCOPE}`, width = 390, kept = {}, classes = [], state = null } = {}) {
  const blocks = [...HEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const src = blocks.find((b) => b.includes('window.PagePlaceholder = '));
  assert.ok(src, 'the head has the loading placeholder\'s script');
  const url = new URL(address, 'http://homeroom.test');
  const attrs = new Map();
  const props = new Map();
  const timers = [];
  const store = { 'usernode.session.v1': session, ...kept };
  const heard = {};
  const window = { innerWidth: width, outerWidth: width, addEventListener: (type, fn) => { heard[type] = fn; } };
  vm.runInNewContext(src, {
    window, URLSearchParams, JSON, Map,
    location: { hash: url.hash, pathname: url.pathname, search: url.search, protocol: 'http:' },
    history: { state },
    localStorage: { getItem: (k) => store[k] ?? null },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    document: {
      cookie,
      getElementById: () => null,
      documentElement: {
        classList: { contains: (c) => classes.includes(c) },
        style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
        getAttribute: (k) => attrs.get(k) ?? null,
        hasAttribute: (k) => attrs.has(k),
        setAttribute: (k, v) => attrs.set(k, String(v)),
        removeAttribute: (k) => attrs.delete(k),
        toggleAttribute: (k, on) => { if (on) attrs.set(k, ''); else attrs.delete(k); },
      },
    },
  });
  return { attrs, props, timers, window, error: heard.error, api: window.PagePlaceholder, page: attrs.get('data-page-placeholder') ?? null };
}

const LINKS = [
  ['/app/alpha/dev/changes/12', 'thread', 'app-view'],
  ['/#app/alpha/dev/issues/12', 'thread', 'app-view'],
  ['/app/alpha/dev/proposals/12/3', 'thread', 'app-view'],
  ['/app/alpha/dev/governance/4', 'thread', 'app-view'],
  ['/app/alpha/dev/hub', 'hub', 'app-view'],
  ['/#apps/alpha', 'hub', 'app-view'],
  // A project's Discussion is on its Hub; its other channels are its topics.
  ['/app/alpha/dev/discussion', 'hub', 'app-view'],
  ['/app/alpha/dev/c/general', 'hub', 'app-view'],
  ['/app/alpha/dev/c/onboarding', 'topic', 'app-view'],
  ['/app/alpha/workshop', 'workshop', 'app-view'],
  ['/app/alpha/workshop?ws=status', 'hub', 'app-view'],
  ['/app/alpha', 'app', 'app-view'],
  ['/#messages', 'messages', 'messages-screen'],
  ['/#settings', 'settings', 'settings-screen'],
  ['/#communities', 'communities', 'communities-screen'],
  // One of Settings' pages is Settings; a project's settings are on its Hub.
  ['/#settings/contact-privacy', 'settings', 'settings-screen'],
  ['/app/alpha/workshop?ws=settings', 'hub', 'app-view'],
  ['/app/alpha/workshop?ws=charter', 'charter', 'app-view'],
  ['/#profile', 'profile', 'profile-screen'],
  ['/#leaderboard', 'leaderboard', 'leaderboard-screen'],
  ['/#leaderboard/topochain', 'leaderboard', 'leaderboard-screen'],
  // Needs you, every project's and one's own.
  ['/#needs', 'needs', 'workshop-screen'],
  ['/app/alpha/workshop?ws=needs', 'project-needs', 'app-view'],
];

test('an address names the placeholder of the page it opens, and the boot step keeps that one', () => {
  const screenFor = bootScreenFor();
  const at = APP.indexOf('App._PLACEHOLDER_SCREEN = ');
  assert.ok(at > -1, 'App._placeholderOver not found');
  const over = APP.slice(at, APP.indexOf('\n};', at) + 3);
  for (const [address, page, screen] of LINKS) {
    const got = placeholderAt(address);
    assert.equal(got.page, page, `${address}: ${page}`);
    const url = new URL(address, 'http://homeroom.test');
    assert.equal(screenFor(url.hash, url.pathname, true), screen, `${address}: the router's page is on ${screen}`);
    const sandbox = { App: {}, window: { PagePlaceholder: got.api } };
    vm.runInNewContext(over, sandbox);
    sandbox.App._placeholderOver(screen);
    assert.equal(got.api.up(), page, `${address}: kept while its own screen is shown`);
    sandbox.App._placeholderOver('auth-landing-screen');
    assert.equal(got.api.up(), null, `${address}: off when another screen is shown instead`);
  }
  assert.equal(placeholderAt('/app/alpha/dev/governance/4').attrs.has('data-page-placeholder-steps'), false, 'a decision has no steps');
  assert.equal(placeholderAt('/app/alpha/dev/issues/4').attrs.has('data-page-placeholder-steps'), true, 'a request has');
  // A reload comes back to the place the entry was left on.
  assert.equal(placeholderAt('/app/alpha/workshop', { state: { __unProjectTab: { slug: 'alpha', tab: 'status' } } }).page, 'hub');
  assert.equal(placeholderAt('/app/alpha/workshop', { state: { __unProjectTab: { slug: 'alpha', tab: 'c:onboarding' } } }).page, 'topic');
  // What it has no shape for is left as it was: Home, or what the page draws.
  // A Plan's address is the Hub's where a project has none, and nothing here says which.
  for (const address of ['/', '/app/alpha/dev/c/9%20x', '/#messages/42', '/app/alpha/dev/sessions/4', '/app/alpha/workshop?ws=members', '/app/alpha/workshop?ws=plan', '/#admin',
    '/#profile/ada', '/#leaderboard/challenge-history', '/#leaderboard/challenges/3/7']) {
    assert.equal(placeholderAt(address).page, null, `${address}: no placeholder`);
  }
});

test('nobody signed out sees a placeholder, and no other person\'s projects are named in one', () => {
  const link = '/app/alpha/dev/changes/12';
  for (const [why, options] of [
    ['no saved session', { session: null }],
    ['a session kept for another cookie', { cookie: `usernode_api_scope=${'cd'.repeat(32)}` }],
    ['no cookie', { cookie: '' }],
    ['the waiting room', { session: saved({ hasPlatformAccess: false }) }],
    ['the first session\'s own screen is next', { classes: ['first-session-boot'] }],
  ]) assert.equal(placeholderAt(link, options).page, null, why);
  assert.equal(placeholderAt('/?panel=1#app/alpha/dev/changes/12').page, null, 'the side panel\'s own document');

  const list = (viewer) => ({ 'communityScopeList:v1': JSON.stringify({ viewer, info: { alpha: { name: 'Alpha', iconUrl: '/icons/a.png' } } }) });
  assert.equal(placeholderAt(link, { kept: list('ada') }).props.get('--page-ph-name'), '"Alpha"', 'the name this device keeps for the sidebar');
  assert.equal(placeholderAt(link, { kept: list('ada') }).props.get('--page-ph-icon'), 'url("/icons/a.png")');
  assert.equal(placeholderAt(link, { kept: list('grace') }).props.has('--page-ph-name'), false, 'kept for somebody else: not said');
  const odd = { 'communityScopeList:v1': JSON.stringify({ viewer: 'ada', info: { alpha: { name: 'A"b', iconUrl: 'https://elsewhere.test/x.png' } } }) };
  assert.equal(placeholderAt(link, { kept: odd }).props.get('--page-ph-name'), '"A\\"b"', 'a name is one quoted string');
  assert.equal(placeholderAt(link, { kept: odd }).props.has('--page-ph-icon'), false, 'an icon is this site\'s own');
});

test('Communities holds as many cards as this session last saw here, and a few on a first visit', () => {
  const cards = (kept) => {
    const { attrs, api } = placeholderAt('/#communities', { kept: kept ? { 'usernode.first-paint.v1': JSON.stringify({ sizes: {}, communities: kept }) } : {} });
    const held = ['pins', 'joined'].map((group) => attrs.get(`data-page-placeholder-${group}`));
    api.drop('communities');
    assert.deepEqual([...attrs.keys()].filter((k) => k.startsWith('data-page-placeholder')), [], 'nothing of it is left');
    return held;
  };
  assert.deepEqual(cards({ scope: SCOPE, pinned: 3, joined: 1 }), ['3', '1']);
  assert.deepEqual(cards({ scope: SCOPE, pinned: 0, joined: 40 }), ['0', '12'], 'no more than a group folds to');
  const first = read('frontend/src/features/home/home-pins-store.ts').match(/FIRST_VISIT_HELD = \{ pinned: (\d+), joined: (\d+) \}/);
  assert.deepEqual(cards(null), first.slice(1), 'nothing kept: what the page itself holds then');
  assert.deepEqual(cards({ scope: 'cd'.repeat(32), pinned: 9, joined: 9 }), first.slice(1), 'kept for another session: not used');
});

test('You, Challenges and Standings hold the room their first part took here last, and say which parts there were', () => {
  const at = (address, name, room, options = {}) => {
    const got = placeholderAt(address, { kept: { 'usernode.kept-room.v1': JSON.stringify({ scope: SCOPE, rooms: { [`${name}|390|normal`]: room } }) }, ...options });
    return [got.attrs.get('data-page-placeholder-part'), got.props.get('--page-ph-first') ?? null];
  };
  assert.deepEqual(at('/#profile', 'you', [284.5, 'figs week']), ['figs week', '284.5px'], 'a profile with nothing missing from it');
  assert.deepEqual(at('/#profile', 'other', [1, 'x']), ['figs card week', null], 'never drawn here: a usual page');
  assert.deepEqual(at('/#leaderboard', 'standing', [318, 'card']), ['challenges card', '318px']);
  assert.deepEqual(at('/#leaderboard', 'standing', [0, 'none']), ['challenges', null], 'nobody without a place gets a card for one');
  assert.deepEqual(at('/#leaderboard/topochain', 'standings-lead', [162.5, 'lead']), ['standings lead', '162.5px']);
  assert.deepEqual(at('/#leaderboard/topochain', 'standing', [318, 'card']), ['standings', null], 'the table alone, where what is over it is not known');
  assert.deepEqual(at('/#profile', 'you', [284.5, 'week'], { width: 1280 }), ['figs card week', null], 'kept for another width');
  // The names the pages keep them under.
  assert.match(read('frontend/src/features/profile/profile-view.tsx'), /useKeepRoom\(card, pending \|\| editing \? null : 'you', under\);/);
  assert.match(read('frontend/src/features/leaderboard/my-standing.js'), /STANDING_ROOM = 'standing';/);
  assert.match(read('frontend/src/features/leaderboard/topochain-standings.tsx'), /LEAD_ROOM = 'standings-lead';/);
  // Your own banner stands where the sky does.
  assert.equal(placeholderAt('/#profile', { session: saved({ banner: 'dawn' }) }).attrs.get('data-page-placeholder-part'), 'figs card week banner');
  assert.equal(placeholderAt('/#profile', { session: saved({ banner: 'sky' }) }).attrs.get('data-page-placeholder-part'), 'figs card week');
});

test('Needs you holds a vote\'s card, or the page that says nothing waits where this person last saw that', () => {
  const part = (address, key, value) => placeholderAt(address, { kept: { [key]: JSON.stringify(value) } }).attrs.get('data-page-placeholder-part') ?? null;
  const all = (value) => part('/#needs', 'usernode.needs-shape.v1', value);
  assert.equal(all({ viewer: 'ada', votes: true }), null);
  assert.equal(all({ viewer: 'ada', votes: false }), 'empty');
  assert.equal(all({ viewer: 'grace', votes: false }), null, 'kept for somebody else');
  assert.ok(read('frontend/src/features/workshop/needs-shape.ts').includes("const KEY = 'usernode.needs-shape.v1';"), 'the name the page keeps it under');
  // A project's own: no votes in any project is none in this one.
  const one = (value) => part('/app/alpha/workshop?ws=needs', 'communityScopeList:v1', { viewer: 'ada', list: ['alpha'], info: {}, ...value });
  assert.deepEqual([one({}), one({ votes: true }), one({ votes: false })], [null, null, 'empty']);
});

test('a topic\'s placeholder says its name, and holds the room its figures took here last', () => {
  const at = (rooms, options = {}) => placeholderAt('/app/alpha/dev/c/Onboarding', {
    kept: { 'usernode.kept-room.v1': JSON.stringify({ scope: options.scope || SCOPE, rooms }) }, ...options,
  });
  const seen = at({ 'topic-figures:alpha/onboarding|390|normal': [74, 'folded:5'] });
  assert.equal(seen.props.get('--page-ph-topic'), '"onboarding"');
  assert.equal(seen.props.get('--page-ph-figs'), '74px');
  assert.equal(seen.attrs.get('data-page-placeholder-figs'), 'folded');
  assert.ok(read('frontend/src/features/dev-board/workshop/topic-figures.tsx').includes('return `topic-figures:${slug}/${handle}`;'), 'the name the page keeps it under');
  for (const [why, got] of [
    ['another topic\'s', at({ 'topic-figures:alpha/design|390|normal': [74, 'folded:5'] })],
    ['another width\'s', at({ 'topic-figures:alpha/onboarding|1280|normal': [266, 'tiles:5'] })],
    ['another session\'s', at({ 'topic-figures:alpha/onboarding|390|normal': [74, 'folded:5'] }, { scope: 'cd'.repeat(32) })],
  ]) assert.equal(got.attrs.has('data-page-placeholder-figs'), false, `${why}: no room held`);
});

test('the Hub\'s placeholder has a picture, its words and its apps as the project list on this device says', () => {
  const at = (info) => {
    const got = placeholderAt('/app/alpha/dev/hub', { kept: { 'communityScopeList:v1': JSON.stringify({ viewer: 'ada', info: { alpha: { name: 'Alpha', ...info } } }) } });
    return { bare: got.attrs.has('data-page-placeholder-bare'), apps: got.attrs.get('data-page-placeholder-apps') ?? null, about: got.props.get('--page-ph-about') ?? null, got };
  };
  const said = (info) => { const { got, ...rest } = at(info); return rest; };
  assert.deepEqual(said({}), { bare: false, apps: null, about: null }, 'a list kept before it said more: a picture, as ever');
  assert.deepEqual(said({ about: 'Swap "cuttings"' }), { bare: false, apps: null, about: '"Swap \\"cuttings\\""' }, 'its words, one quoted string');
  assert.equal(said({ firstVersion: 'building' }).bare, true, 'no app to picture while the first version is made');
  assert.equal(said({ firstVersion: 'live' }).bare, false, 'one once it is live');
  assert.equal(said({ selfHosted: true }).bare, true, 'Homeroom\'s own has none');
  assert.deepEqual(said({ apps: ['b', 'c'] }), { bare: true, apps: '3', about: null }, 'the apps beside it and itself, in place of a picture');
  assert.equal(said({ apps: Array(12).fill('b') }).apps, '8', 'as many as are drawn');
  assert.equal(said({ apps: [] }).bare, false);
  const { got } = at({ apps: ['b'], about: 'Words' });
  got.api.drop('hub');
  assert.deepEqual([...got.attrs.keys()].filter((k) => k.startsWith('data-page-placeholder')), [], 'nothing of it is left');
  assert.equal(placeholderAt('/app/alpha/dev/hub').attrs.has('data-page-placeholder-bare'), false, 'a project this device does not know');
  // The project's colour stands for its picture only where the project is known.
  const bar = { 'homeroom:project-bar:alpha': JSON.stringify({ c: '#85584c' }) };
  const known = { 'communityScopeList:v1': JSON.stringify({ viewer: 'ada', info: { alpha: { name: 'Alpha' } } }) };
  assert.equal(placeholderAt('/app/alpha/dev/hub', { kept: { ...bar, ...known } }).props.get('--page-ph-pic'), '#85584c');
  assert.equal(placeholderAt('/app/alpha/dev/hub', { kept: bar }).props.has('--page-ph-pic'), false, 'opened here once, and not in the list');
  assert.equal(placeholderAt('/app/alpha/dev/hub', { kept: bar }).props.get('--page-ph-tint'), '#85584c', 'the bar has it either way');
});

test('a description is drawn as it was written, and only for the person whose list it is in', () => {
  const kept = (about) => ({ 'communityScopeList:v1': JSON.stringify({ viewer: 'ada', info: { alpha: { name: 'Private\nplans', audience: 'invited', about } } }) });
  const drawn = (about, options = {}) => placeholderAt('/app/alpha/dev/hub', { kept: kept(about), ...options }).props;
  // CSS reads \n as the letter n: a break must be a space before it gets there.
  assert.equal(drawn('One\nline,\r\n\tthen "two" \\ 🧹').get('--page-ph-about'), '"One line, then \\"two\\" \\\\ 🧹"');
  assert.equal(drawn('Words').get('--page-ph-name'), '"Private plans"');
  const other = placeholderAt('/app/alpha/dev/hub', { kept: { 'communityScopeList:v1': kept('Secret')['communityScopeList:v1'].replace('"ada"', '"grace"') } });
  assert.equal(other.props.has('--page-ph-about'), false, 'kept for somebody else');
  assert.equal(other.attrs.has('data-page-placeholder-about'), false);
  assert.equal(drawn('Secret', { session: null }).has('--page-ph-about'), false, 'signed out');
  // Said once, by the page: a screen reader passes over the whole placeholder.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/page-placeholder/page-placeholder.tsx'), 'utf8'),
    /<div id="page-placeholder" aria-hidden="true">/);
});

test('what this device did not know of a project is said as its record comes in', () => {
  const record = { slug: 'alpha', name: 'Alpha', icon_url: '/icons/a.png', first_version: { line: 'building' }, manifest_snapshot: { description: 'One\nline' }, added_apps: null, self_hosted: false };
  const got = placeholderAt('/app/alpha/dev/hub');
  assert.equal(got.props.has('--page-ph-name'), false, 'nothing here knows its name');
  got.api.tell({ ...record, slug: 'beta', name: 'Beta' });
  got.api.tell(null);
  assert.equal(got.props.has('--page-ph-name'), false, 'another project\'s record, or none, says nothing of this one');
  got.api.tell(record);
  assert.equal(got.props.get('--page-ph-name'), '"Alpha"');
  assert.equal(got.props.get('--page-ph-icon'), 'url("/icons/a.png")');
  assert.equal(got.props.get('--page-ph-about'), '"One line"');
  assert.deepEqual(['alone', 'bare', 'own'].map((k) => got.attrs.has(`data-page-placeholder-${k}`)), [false, true, false], 'the record does not say how many are in it');
  assert.equal(got.api.up(), 'hub', 'and it stays until the page is in');
  got.api.drop('hub');
  got.props.clear();
  got.api.tell(record);
  assert.equal(got.props.size, 0, 'once it is off, nothing');

  // One this device knows is drawn already: its record says less (no count of
  // members), and nothing may move while the page is still coming.
  const knew = placeholderAt('/app/alpha/dev/hub', { kept: { 'communityScopeList:v1': JSON.stringify({ viewer: 'ada', info: { alpha: { name: 'Alpha', memberCount: 1, about: 'Words' } } }) } });
  const before = [[...knew.attrs], [...knew.props]];
  knew.api.tell(record);
  assert.deepEqual([[...knew.attrs], [...knew.props]], before);
});

test('an app\'s link has its name in the bar from 768px, where the bar is Homeroom\'s', () => {
  const css = read('public/css/app.css');
  const wide = css.slice(css.indexOf('/* An app\'s name is in the bar from here;'));
  assert.ok(css.lastIndexOf('@media (min-width: 768px) {', css.indexOf('/* An app\'s name is in the bar from here;')) > css.indexOf('.page-ph-hub { padding: 11px 16px 0; }'), 'in the block for a wide window');
  assert.match(wide, /^[^\n]*\n\s*html\[data-page-placeholder="app"\] \.page-ph-bar \{ display: block;/);
  assert.match(wide, /html\[data-page-placeholder="app"\] body #platform-header#platform-header #header-title,[^{]*\{ opacity: 0; \}/, 'over the header\'s own words, which said Homeroom');
  assert.match(read('frontend/src/features/page-placeholder/page-placeholder.tsx'), /<small data-ph-for="app">\{t\('project:places\.bar\.app'\)\}<\/small>/);
});

test('a page takes off its own placeholder only, and none outlives the limit', () => {
  const got = placeholderAt('/app/alpha/dev/changes/12', { width: 1280 });
  assert.equal(got.attrs.get('data-page-placeholder-room'), 'wide', 'the list beside it, as the page will be laid out');
  assert.equal(placeholderAt('/app/alpha/dev/changes/12', { width: 900 }).attrs.get('data-page-placeholder-room'), 'compact');
  assert.equal(placeholderAt('/app/alpha/dev/changes/12', { width: 768 }).attrs.get('data-page-placeholder-room'), 'over');
  assert.equal(got.api.drop('hub workshop'), false, 'the Workshop under a thread leaves the thread\'s up');
  assert.equal(got.page && got.api.up(), 'thread');
  assert.equal(got.api.drop('thread'), true);
  assert.deepEqual([...got.attrs.keys()].filter((k) => k.startsWith('data-page-placeholder')), [], 'nothing of it is left');
  const late = placeholderAt('/app/alpha/dev/changes/12');
  assert.equal(late.timers.length, 1);
  assert.equal(late.timers[0].ms, 20000, 'whatever happens, within 20 s');
  late.timers[0].fn();
  assert.equal(late.api.up(), null);
});

test('a shell whose code does not start keeps no placeholder', () => {
  const link = '/app/alpha/dev/changes/12';
  for (const [why, event] of [
    ['app.js did not load', { target: { src: 'http://homeroom.test/js/app.js?v=old' } }],
    ['the bundle did not load', { target: { src: 'http://homeroom.test/shell/assets/shell.old.js' } }],
    ['app.js threw as it ran', { filename: 'http://homeroom.test/js/app.js' }],
    ['the bundle threw as it ran', { filename: 'http://homeroom.test/shell/assets/shell.js' }],
  ]) {
    const got = placeholderAt(link);
    got.error(event);
    assert.equal(got.api.up(), null, why);
  }
  // A picture that is missing, another script, or an error once the app is
  // running is no reason to: the page is still coming.
  const got = placeholderAt(link);
  got.window.App = {};
  got.window.__unBoot = { steps: [{ step: 'hydrate' }] };
  for (const event of [
    { target: { src: 'http://homeroom.test/app-icons/x.png' } },
    { target: { src: 'http://homeroom.test/js/wallet-sheet.js' } },
    { filename: 'http://homeroom.test/js/app.js' },
    { filename: 'http://homeroom.test/shell/assets/shell.js' },
  ]) got.error(event);
  assert.equal(got.api.up(), 'thread');
});
