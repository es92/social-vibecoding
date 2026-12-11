'use strict';

// ALL WORKSHOP THREADS LIVES AT `#workshop` (11 Dec 2026).
//
// The page (features/ai/) was at `#homeroom-bot` (and `#ai` before that), an
// address left over from the Homeroom bot tab. It moved to `#workshop`, which
// had been an old alias of the Communities page; that page is `#communities`
// only now. Links already sent (emails, bell rows, pushes, bookmarks, the
// links stored in a thread's messages) still say `#homeroom-bot…`, so every
// such address keeps its shape under `#workshop`, rewritten in place
// (replaceState: no Back step, no bounce) before anything reads it.
//
// Pinned here by running app.js itself in a vm: the mapping, the rewrite at
// module scope (a cold load) and on each route pass (a link, Back and
// Forward), the clean path `/workshop`, the signed-out shell's remembered
// link, which page each address lands on, and what the boot step paints.
// The page's own readers, the server's document paths and the sign-in sheet's
// title are pinned at the end. tests/ai-cold-entry-browser.test.js runs the
// same rewrite in Chromium before hydration.
//
// Run with: node --test tests/workshop-address.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { legacyScript } = require('./lib/legacy-script');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const APP_JS = read('public/js/app.js');
const ORIGIN = 'https://homeroom.test';

// One window: its location, and a history whose entries the test can read.
function makeWindow(start) {
  const location = new URL(start, ORIGIN);
  const entries = [location.href];
  let at = 0;
  const calls = [];
  const history = {
    state: null,
    get length() { return entries.length; },
    pushState(_s, _t, url) {
      calls.push(['push', url]);
      entries.splice(at + 1);
      entries.push(new URL(url, location.href).href);
      at = entries.length - 1;
      location.href = entries[at];
    },
    replaceState(_s, _t, url) {
      calls.push(['replace', url]);
      entries[at] = new URL(url, location.href).href;
      location.href = entries[at];
    },
    back() { if (at > 0) { at -= 1; location.href = entries[at]; } },
  };
  return { location, history, entries, calls, get at() { return at; } };
}

// app.js in a vm, with the screens it opens recorded rather than drawn.
function load(start, { signedIn = true } = {}) {
  const w = makeWindow(start);
  const noop = () => undefined;
  const elements = new Map();
  const context = vm.createContext({
    PlatformI18n: require('./lib/platform-i18n').englishPlatformI18n(),
    location: w.location, history: w.history, URL, URLSearchParams, console, setTimeout, clearTimeout,
    document: {
      title: '',
      getElementById: (id) => {
        if (!elements.has(id)) {
          elements.set(id, {
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            setAttribute() {}, getAttribute: () => null, removeAttribute() {}, style: {},
            querySelector: () => null, querySelectorAll: () => [], appendChild() {}, addEventListener() {},
          });
        }
        return elements.get(id);
      },
      querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, dispatchEvent() {},
    },
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    PlatformUI: new Proxy({ transition(fn) { fn(); } }, { get: (t, k) => (k in t ? t[k] : noop) }),
  });
  context.window = context;
  legacyScript(APP_JS).runInContext(context);
  const App = context.App;
  const went = [];
  App.navigateToAi = () => went.push('ai');
  App.navigateToCommunities = () => went.push('communities');
  App.navigateToWorkshop = () => went.push('needs');
  App.navigateHome = () => went.push('home');
  App.setChromeless = noop;
  const asked = [];
  context.UsernodeReact = {
    ai: {
      openItem: (hash) => asked.push(['item', hash]),
      openAt: (at) => asked.push(['at', at.threadRootId]),
      openOld: (hash) => asked.push(['old', hash]),
      openNew: (hash) => asked.push(['new', hash]),
      closeColumn: () => asked.push(['close']),
    },
  };
  context.AppView = new Proxy({}, { get: () => noop });
  context.Home = new Proxy({}, { get: () => noop });
  if (!signedIn) {
    const remembered = [];
    context.AuthScreens = {
      routeFromHash: () => null,
      hideAll: noop,
      show: noop,
      showSignInFor: (target) => remembered.push(target),
      rememberDeepLink: (target) => remembered.push(target),
    };
    App.user = null;
    return { App, w, went, asked, remembered, context };
  }
  App.user = { id: 1, username: 'demo', hasPlatformAccess: true };
  return { App, w, went, asked, context };
}

const route = (w) => `${w.location.pathname}${w.location.search}${w.location.hash}`;

test('every old address keeps its shape under #workshop; nothing else is touched', () => {
  const { App } = load('/');
  const cases = [
    ['#homeroom-bot', '/', '#workshop'],
    ['#homeroom-bot/', '/', '#workshop/'],
    ['#homeroom-bot?project=garden', '/', '#workshop?project=garden'],
    ['#homeroom-bot/request/garden/12', '/', '#workshop/request/garden/12'],
    ['#homeroom-bot/change/garden/7', '/', '#workshop/change/garden/7'],
    ['#homeroom-bot/decision/garden/3', '/', '#workshop/decision/garden/3'],
    ['#homeroom-bot/thread/55/m/60', '/', '#workshop/thread/55/m/60'],
    ['#homeroom-bot/thread/55/design/2?artifact=3', '/', '#workshop/thread/55/design/2?artifact=3'],
    ['#homeroom-bot/m/60', '/', '#workshop/m/60'],
    ['#homeroom-bot/new?project=garden&with=claude-code', '/', '#workshop/new?project=garden&with=claude-code'],
    ['#homeroom-bot/history?kind=vote', '/', '#workshop/history?kind=vote'],
    ['#homeroom-bot/waiting', '/', '#workshop/waiting'],
    ['#homeroom-bot/progress?project=a,b', '/', '#workshop/progress?project=a,b'],
    ['#homeroom-bot/week/2026-11-23', '/', '#workshop/week/2026-11-23'],
    ['#homeroom-bot/weeks', '/', '#workshop/weeks'],
    ['#homeroom-bot/main/m/4', '/', '#workshop/main/m/4'],
    ['#homeroom-bot/old/agent/9', '/', '#workshop/old/agent/9'],
    ['#ai', '/', '#workshop'],
    ['#ai/thread/5', '/', '#workshop/thread/5'],
    // The clean path: the page itself, and an address under it.
    ['', '/workshop', '#workshop'],
    ['', '/workshop/', '#workshop'],
    ['', '/workshop/request/garden/12', '#workshop/request/garden/12'],
    // A fragment beside the path wins, as it does beside an app path.
    ['#messages', '/workshop', '#messages'],
    ['#homeroom-bot/thread/5', '/workshop', '#workshop/thread/5'],
  ];
  for (const [hash, pathname, want] of cases) {
    assert.equal(App._workshopAddressFor(hash, pathname), want, `${pathname}${hash} → ${want}`);
  }
  for (const [hash, pathname] of [
    ['#workshop', '/'], ['#workshop/thread/5', '/'], ['#communities', '/'], ['#needs', '/'],
    ['#admin/homeroom-bot', '/'], ['#admin/homeroom-bot/configs', '/'], ['#homeroom-botx', '/'], ['#aim', '/'],
    ['#messages/910005', '/'], ['', '/'], ['', '/workshops'], ['', '/app/demo/workshop'],
    ['#app/demo/workshop', '/'], ['#app/demo/workshop/thread/5', '/'],
  ]) {
    assert.equal(App._workshopAddressFor(hash, pathname), null, `${pathname}${hash} stays as it is`);
  }
});

test('a cold load at an old address says #workshop before anything reads it, in place, its query kept', () => {
  const { w } = load('/?side=app/garden/dev/issues/12#homeroom-bot/request/garden/12');
  assert.equal(route(w), '/?side=app/garden/dev/issues/12#workshop/request/garden/12',
    'app.js rewrites it at module scope, ahead of the boot step and the bundle');
  assert.equal(w.entries.length, 1, 'in place: no entry for Back to bounce onto');
  assert.deepEqual(w.calls.map((c) => c[0]), ['replace']);
});

test('the clean path /workshop is the page, at its fragment, with the page\'s own query kept', () => {
  const { w } = load('/workshop?demo=1');
  assert.equal(route(w), '/?demo=1#workshop');
  assert.equal(w.entries.length, 1);
  const deep = load('/workshop/thread/42');
  assert.equal(route(deep.w), '/#workshop/thread/42');
});

test('#workshop opens All workshop threads; #communities is the Communities page, and only it takes ?ws=needs', () => {
  for (const [start, want, address] of [
    ['/#workshop', 'ai', '/#workshop'],
    ['/#workshop?project=garden', 'ai', '/#workshop?project=garden'],
    // A project Workshop's `?ws=needs` can linger in the page's query: the
    // threads page is still the threads page.
    ['/?ws=needs#workshop', 'ai', '/?ws=needs#workshop'],
    ['/#workshop?ws=needs', 'ai', '/#workshop?ws=needs'],
    ['/#communities', 'communities', '/#communities'],
    ['/?ws=needs#communities', 'needs', '/?ws=needs#needs'],
    ['/#communities?ws=needs', 'needs', '/#needs'],
    ['/#homeroom-bot', 'ai', '/#workshop'],
    ['/#ai', 'ai', '/#workshop'],
  ]) {
    const { App, w, went } = load(start);
    App.restoreFromHash();
    assert.deepEqual(went, [want], `${start} opens ${want}`);
    assert.equal(route(w), address, `${start} ends at ${address}`);
  }
});

test('an old address reaches the page with its place: a request, a thread, a new chat', () => {
  const request = load('/#homeroom-bot/request/garden/12');
  request.App.restoreFromHash();
  assert.deepEqual(request.asked, [['item', '#workshop/request/garden/12']]);
  const thread = load('/#homeroom-bot/thread/55');
  thread.App.restoreFromHash();
  assert.deepEqual(thread.asked, [['at', 55]]);
  const fresh = load('/#homeroom-bot/new?project=garden');
  fresh.App.restoreFromHash();
  assert.deepEqual(fresh.asked, [['new', '#workshop/new?project=garden']]);
  const bare = load('/#homeroom-bot');
  bare.App.restoreFromHash();
  assert.deepEqual(bare.asked, [['close']], 'the bare page closes what is open beside the list');
});

test('a link to an old address, and Back or Forward onto one, is rewritten in place before it is recorded', () => {
  const { App, w, went } = load('/#messages');
  App.restoreFromHash();
  App._currentRoute = w.location.hash; // as App.bindEvents records the address the document loaded at
  // A link in a message written before the move: the address moves, then the router follows it.
  w.history.pushState(null, '', '#homeroom-bot/thread/55');
  App._routeFromHash();
  assert.equal(route(w), '/#workshop/thread/55');
  assert.equal(w.entries.length, 2, 'the link is one step; the rewrite adds none');
  assert.equal(App._currentRoute, '#workshop/thread/55', 'the route recorded for the next page\'s origin is the new one');
  assert.equal(App._previousRoute, '#messages');
  assert.equal(went[went.length - 1], 'ai');
  // Back onto an entry from before the move, then forward again.
  const old = load('/#messages');
  old.App.restoreFromHash();
  old.w.entries.push(`${ORIGIN}/#homeroom-bot/history?kind=vote`);
  old.w.history.back();
  old.w.location.href = `${ORIGIN}/#homeroom-bot/history?kind=vote`;
  old.App._routeFromHash();
  assert.equal(route(old.w), '/#workshop/history?kind=vote', 'a traversal onto an old entry lands on its twin');
});

test('signed out, the link remembered for after the sign-in is the #workshop one', () => {
  const { App, w, remembered } = load('/#homeroom-bot/request/garden/12', { signedIn: false });
  App.restoreFromHash();
  assert.equal(route(w), '/#workshop/request/garden/12');
  assert.ok(remembered.length > 0, 'the landing asks to sign in for it');
  for (const target of remembered) assert.match(String(target), /^#workshop\/request\/garden\/12/, 'and remembers it by its new address');
});

test('the boot step paints All workshop threads for its address, old or new, path or fragment', () => {
  const { App } = load('/');
  for (const [hash, pathname] of [
    ['#workshop', '/'], ['#workshop/thread/5', '/'], ['#workshop?project=garden', '/'],
    ['#workshop/request/garden/1', '/'], ['#homeroom-bot', '/'], ['#homeroom-bot?project=garden', '/'],
    ['#ai/thread/5', '/'], ['', '/workshop'], ['', '/workshop/new'],
  ]) {
    assert.equal(App._bootScreenFor(hash, pathname, true), 'ai-screen', `${pathname}${hash}`);
  }
  assert.equal(App._bootScreenFor('#communities', '/', true), 'communities-screen');
  assert.equal(App._bootScreenFor('#needs', '/', true), 'workshop-screen');
  assert.equal(App._bootScreenFor('#workshop', '/', false), 'auth-landing-screen', 'signed out, the landing');
});

test('what the product writes says #workshop; nothing writes #homeroom-bot', () => {
  const { App } = load('/');
  assert.equal(App.profileWorkAddress('your-votes'), '#workshop/history?kind=vote');
  assert.equal(App._oldChatAddress(['agent', 'new']), '#workshop/new');
  assert.equal(App._oldChatAddress(['agent', '9']), '#workshop/old/agent/9');
  assert.equal(App._oldChatAddress(['app', 'garden', 'dev', 'sessions', 'new']), '#workshop/new?project=garden');
  // Every builder in the client and the server: none writes the old head.
  // (The readers that still take it say so beside it.)
  const writers = [
    'frontend/src/features/ai/door.ts', 'frontend/src/features/ai/filter-address.ts',
    'frontend/src/features/ai/week-page.tsx', 'frontend/src/features/notifications/notifications.js',
    'frontend/src/features/profile/account-panel.tsx', 'frontend/src/features/profile/profile-recent-activity.tsx',
    'frontend/src/features/dev-board/topic/request-head.tsx', 'frontend/src/features/improve/improve-controller.js',
    'public/js/app-view.js', 'public/js/group-chat.js',
    'src/services/activity-mail.js', 'src/services/private-threads.js', 'src/services/design-threads.js',
    'src/services/homeroom-bot-dm.js', 'src/services/homeroom-bot-mayor.js', 'src/services/mcp-tools.js',
  ];
  const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const file of writers) {
    const src = code(read(file));
    assert.doesNotMatch(src, /[`'"](?:\$\{[^}]*\}\/)?#?homeroom-bot\/(?:thread|request|change|decision|new|history|waiting|progress|week|m)\b/, `${file} writes no old address`);
    assert.doesNotMatch(src, /[`'"](?:\$\{[^}]*\}\/)?#homeroom-bot[`'"?]/, `${file} links to no old address`);
  }
});

test('the page\'s readers take the old heads; its writers say #workshop', async () => {
  const { loadTsx } = require('./lib/render-tsx');
  const door = loadTsx('frontend/src/features/ai/door.ts');
  assert.equal(door.BOT_TAB, '#workshop');
  assert.equal(door.botTabAddress({ threadRootId: 5 }), '#workshop/thread/5');
  assert.equal(door.botItemAddress({ kind: 'request', slug: 'garden', number: 12 }), '#workshop/request/garden/12');
  assert.equal(door.botNewAddress({ project: 'garden' }), '#workshop/new?project=garden');
  for (const head of ['#workshop', '#homeroom-bot', '#ai']) {
    assert.deepEqual(door.botTabAt(`${head}/thread/5`), { threadRootId: 5, focusMessageId: null }, `${head}/thread/5`);
    assert.deepEqual(door.botItemAt(`${head}/request/garden/12`), { kind: 'request', slug: 'garden', number: 12 });
    assert.deepEqual(door.botNewAt(`${head}/new?project=garden`), { project: 'garden', builder: 'homeroom' });
  }
  assert.equal(door.botTabHref('#homeroom-bot/thread/5?x=1'), '#workshop/thread/5?x=1');
  assert.equal(door.botTabHref('#ai'), '#workshop');
  assert.equal(door.botTabHref('#workshop/m/3'), '#workshop/m/3');
  assert.equal(door.botTabHref('#messages/3'), '#messages/3');
  assert.equal(door.botTabHref('#homeroom-botx'), '#homeroom-botx');
  const filter = loadTsx('frontend/src/features/ai/filter-address.ts');
  assert.equal(filter.projectTabAddress('garden'), '#workshop?project=garden');
  assert.equal(filter.historyAddress('vote'), '#workshop/history?kind=vote');
  for (const head of ['#workshop', '#homeroom-bot']) {
    assert.equal(filter.isBotTabHash(`${head}?project=garden`), true);
    assert.deepEqual(filter.projectsOf(`${head}?project=garden`), ['garden']);
    assert.equal(filter.bareTab(head), true);
  }
  assert.equal(filter.isBotTabHash('#workshop-screen'), false);
  // The sign-in sheet over a link names it a page, never Communities.
  const signIn = loadTsx('frontend/src/features/auth/deep-link-sign-in.tsx');
  assert.deepEqual(signIn.deepLinkPlace('#workshop'), { kind: 'page' });
  assert.deepEqual(signIn.deepLinkPlace('#communities'), { kind: 'screen', screen: 'communities' });
});

test('the server serves the shell at /workshop, signed out and waiting too, and nowhere it did not before', () => {
  const src = read('src/middleware/auth.js');
  const at = src.indexOf('function isSpaDocumentPath(pathname) {');
  const body = src.slice(at, src.indexOf('\n}\n', at) + 3);
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(`${body}\nthis.isSpaDocumentPath = isSpaDocumentPath;`, sandbox);
  const isSpa = sandbox.isSpaDocumentPath;
  for (const p of ['/workshop', '/workshop/', '/workshop/thread/5', '/workshop/request/garden/12', '/communities', '/', '/app/demo']) {
    assert.equal(isSpa(p), true, `${p} boots the shell`);
  }
  for (const p of ['/workshops', '/workshopx', '/admin/workshop', '/api/workshop/needs-feed']) {
    assert.equal(isSpa(p), false, `${p} keeps its old answer`);
  }
});
