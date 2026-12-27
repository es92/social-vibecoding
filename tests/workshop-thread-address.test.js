'use strict';

// 7 Dec 2026: a private thread opened in a project's Workshop has an address
// of its own — `/app/<slug>/workshop/thread/<id>` — so a reload, a copied
// link or a bookmark opens the same thread again.
//
// What this pins:
//   1. The pure helpers: the thread's Workshop address and the Workshop's own,
//      and the thread read back from an address (pathname or hash spelling),
//      with a bad id, slug or shape refused.
//   2. The arrival the router notes is spent once, and only for its slug.
//   3. The two in-place writers: they follow the thread only from the
//      Workshop's own address or the same project's thread address, and put
//      it back only while the address is still the thread's — a panel item's
//      address is left alone.
//   4. The router: `_appUrl` keeps `/workshop/thread/<id>`, and app.js reads
//      `thread/<id>` before clearing the route.
//   5. AppView counts the thread address as the Workshop page, so an item
//      opened over it keeps the thread's address as `from` and restores it.
//   6. The store still writes no `#messages/…` address for the embedded
//      Workshop chat (#3494).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');
const AppView = require('../public/js/app-view.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const APP_JS = read('public/js/app.js');
const THREAD_ADDRESS = 'frontend/src/features/dev-board/workshop/thread-address.ts';
const BESIDE = 'frontend/src/features/dev-board/list/beside-chat.tsx';

const helpers = loadTsx(THREAD_ADDRESS);

// ── 1. The pure helpers ─────────────────────────────────────────────────

test('a thread\'s Workshop address, and the Workshop\'s own', () => {
  assert.equal(helpers.workshopThreadAddress('plant-pal', 48213), '/app/plant-pal/workshop/thread/48213');
  assert.equal(helpers.workshopThreadAddress('a b/c', 7), '/app/a%20b%2Fc/workshop/thread/7', 'the slug is encoded');
  assert.equal(helpers.workshopAddress('plant-pal'), '/app/plant-pal/workshop');
  for (const bad of [0, -1, 1.5, NaN, Infinity, '48213', null, undefined]) {
    assert.equal(helpers.workshopThreadAddress('plant-pal', bad), null, `a bad id: ${String(bad)}`);
  }
  for (const bad of ['', null, undefined, 7]) {
    assert.equal(helpers.workshopThreadAddress(bad, 1), null, `a bad slug: ${String(bad)}`);
    assert.equal(helpers.workshopAddress(bad), null, `a bad slug: ${String(bad)}`);
  }
});

test('the thread read back from an address, pathname or hash spelling', () => {
  const at = { slug: 'plant-pal', rootId: 48213 };
  assert.deepEqual(helpers.threadFromWorkshopAddress('/app/plant-pal/workshop/thread/48213'), at);
  assert.deepEqual(helpers.threadFromWorkshopAddress('/app/plant-pal/workshop/thread/48213/'), at, 'an optional trailing slash');
  assert.deepEqual(helpers.threadFromWorkshopAddress('#app/plant-pal/workshop/thread/48213'), at, 'the hash spelling');
  assert.deepEqual(helpers.threadFromWorkshopAddress('/app/plant-pal/workshop/thread/48213?ws=all'), at, 'the query is ignored');
  assert.deepEqual(helpers.threadFromWorkshopAddress('/app/plant-pal/workshop/thread/48213#x'), at, 'so is the fragment');
  for (const bad of [
    '/app/plant-pal/workshop/thread/abc',
    '/app/plant-pal/workshop/thread/0',
    '/app/plant-pal/workshop/thread/007',
    '/app/plant-pal/workshop',
    '/app/plant-pal/workshop/thread/12/m/13',
    '/app/plant-pal/workshop/thread',
    '/app/plant-pal/board/thread/12',
    '/app/plant-pal/dev/thread/12',
    '/app/plant%2Fpal/workshop/thread/12',
    '/app/%E0%A4%A/workshop/thread/12',
    '/other/plant-pal/workshop/thread/12',
    '',
    null,
    42,
  ]) {
    assert.equal(helpers.threadFromWorkshopAddress(bad), null, `refused: ${String(bad)}`);
  }
  assert.deepEqual(helpers.threadFromWorkshopAddress(helpers.workshopThreadAddress('garden', 9)), { slug: 'garden', rootId: 9 }, 'round-trips');
});

test('an arrival is spent once, and only for its slug', () => {
  helpers.noteThreadArrival('garden', 31);
  assert.equal(helpers.takeThreadArrival('other'), null, 'another project does not take it');
  assert.equal(helpers.takeThreadArrival('garden'), 31);
  assert.equal(helpers.takeThreadArrival('garden'), null, 'spent once');
  // Noting the same arrival twice in one tick (popstate + hashchange) is one.
  helpers.noteThreadArrival('garden', 41);
  helpers.noteThreadArrival('garden', 41);
  assert.equal(helpers.takeThreadArrival('garden'), 41);
  assert.equal(helpers.takeThreadArrival('garden'), null);
  helpers.noteThreadArrival('garden', 0); // a bad id is not kept
  assert.equal(helpers.takeThreadArrival('garden'), null);
});

// ── 2. The in-place writers ─────────────────────────────────────────────

const ORIGIN = 'https://homeroom.test';

function fakeWindow(start) {
  const entries = [{ url: new URL(start, ORIGIN), state: null }];
  let at = 0;
  const here = () => entries[at].url;
  return {
    entries,
    get at() { return at; },
    location: {
      get pathname() { return here().pathname; },
      get search() { return here().search; },
      get hash() { return here().hash; },
    },
    history: {
      get state() { return entries[at].state; },
      replaceState(state, _t, url) {
        entries[at] = { url: url == null ? entries[at].url : new URL(url, here()), state: state == null ? null : structuredClone(state) };
      },
    },
  };
}

function withWindow(win, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const was = globalThis.window;
  globalThis.window = win;
  try { return fn(); } finally {
    if (had) globalThis.window = was; else delete globalThis.window;
  }
}

test('the address follows the Workshop thread, in place, and comes back when it closes', () => {
  const win = fakeWindow('/app/plant-pal/workshop?ws=all');
  withWindow(win, () => {
    assert.equal(helpers.followThreadAddress('plant-pal', 48213), true);
    assert.equal(win.entries.length, 1, 'no step for Back');
    assert.equal(win.entries[0].url.href, `${ORIGIN}/app/plant-pal/workshop/thread/48213?ws=all`);
    // Another thread of the same project replaces it in place.
    assert.equal(helpers.followThreadAddress('plant-pal', 48214), true);
    assert.equal(win.entries[0].url.pathname, '/app/plant-pal/workshop/thread/48214');
    assert.equal(helpers.restoreThreadAddress('plant-pal'), true);
    assert.equal(win.entries[0].url.href, `${ORIGIN}/app/plant-pal/workshop?ws=all`);
    assert.equal(helpers.restoreThreadAddress('plant-pal'), false, 'not a thread address any more');
  });
});

test('the writers leave a panel item\'s address and another screen\'s alone', () => {
  for (const start of [
    '/app/plant-pal/dev/issues/12',
    '/app/other/workshop',
    '/#messages',
    '/app/plant-pal',
  ]) {
    const win = fakeWindow(start);
    withWindow(win, () => {
      assert.equal(helpers.followThreadAddress('plant-pal', 5), false, start);
      assert.equal(helpers.restoreThreadAddress('plant-pal'), false, start);
      assert.equal(win.entries[0].url.href, new URL(start, ORIGIN).href, `${start}: untouched`);
    });
  }
  // Following works from the hash spelling too, and writes the clean path.
  const hash = fakeWindow('/#app/plant-pal/workshop');
  withWindow(hash, () => {
    assert.equal(helpers.followThreadAddress('plant-pal', 5), true);
    assert.equal(hash.entries[0].url.pathname, '/app/plant-pal/workshop/thread/5');
  });
});

// ── 3. The router ───────────────────────────────────────────────────────

// One method of the App object literal in app.js, lifted out by its name.
function liftAppMethod(signature) {
  const start = APP_JS.indexOf(`\n  ${signature} {`);
  assert.ok(start !== -1, `${signature} located in app.js`);
  const end = APP_JS.indexOf('\n  },\n', start);
  return APP_JS.slice(start + 1, end + 4);
}

test('_appUrl keeps a Workshop thread address, and drops a bad id', () => {
  const source = liftAppMethod('_appUrl(slug, tab, ref, subTab, options)');
  const locationStub = { search: '' };
  const App = {
    _routeSearch: () => '',
    _changeNumber: (v) => (/^\d+$/.test(String(v)) ? Number(v) : null),
    _normalizeTab: (tab, ref, subTab) => (tab === 'dev'
      ? { tab: 'dev', subTab: subTab || 'forum', ref: null }
      : { tab: 'app', subTab: null, ref: null }),
  };
  const methods = new Function('App', 'location', 'AppView', `return ({ ${source} });`)(App, locationStub, undefined);
  Object.assign(App, methods);
  assert.equal(
    App._appUrl('plant-pal', 'dev', null, null, { boardView: 'workshop', workshopThread: 48213 }),
    '/app/plant-pal/workshop/thread/48213',
  );
  assert.equal(App._appUrl('plant-pal', 'dev', null, null, { boardView: 'workshop' }), '/app/plant-pal/workshop');
  assert.equal(App._appUrl('plant-pal', 'dev', null, null, { boardView: 'workshop', workshopThread: 0 }), '/app/plant-pal/workshop', 'a bad id stays the Workshop');
  assert.equal(App._appUrl('plant-pal', 'dev', null, null, { boardView: 'workshop', workshopThread: 'x' }), '/app/plant-pal/workshop');
  assert.equal(App._appUrl('a b', 'dev', null, null, { boardView: 'workshop', workshopThread: 7 }), '/app/a%20b/workshop/thread/7');
});

test('the router drops a pending arrival when the route settles elsewhere', () => {
  assert.match(APP_JS, /window\.UsernodeReact\?\.workshopThread\?\.drop\?\.\(\)/, 'the router drops it');
  assert.match(APP_JS, /\^app\\\/\[\^\/\]\+\\\/workshop\\\/thread\\\/\[1-9\]\\d\*\\\/\?\$/, 'and leaves a thread address alone');
  // The drop is before the branches that route, so any other destination wins.
  const start = APP_JS.indexOf('const fragQuery');
  const drop = APP_JS.indexOf('workshopThread?.drop', start);
  assert.ok(drop !== -1, 'drop wired');
  assert.ok(drop < APP_JS.indexOf("if (parts[0] === 'messages')", drop), 'and runs before the route dispatch');
});

test('the router reads thread/<id> before it clears the Workshop route', () => {
  assert.match(APP_JS, /parts\[3\] === 'thread' && \/\^\[1-9\]\\d\*\$\/\.test\(parts\[4\] \|\| ''\)/, 'a valid positive id is read');
  assert.match(APP_JS, /workshopThread = parseInt\(parts\[4\], 10\);/);
  assert.match(APP_JS, /window\.UsernodeReact\?\.workshopThread\?\.arrive\?\.\(slug, workshopThread\)/, 'noted for the page');
  assert.match(APP_JS, /boardView, workshopThread,/, 'passed to the canonical address');
  // The read is before the branch clears parts[3].
  const branch = APP_JS.slice(APP_JS.indexOf("if (tab === 'workshop' || tab === 'activity')"), APP_JS.indexOf("else if (tab === 'board')"));
  assert.ok(branch.indexOf("parts[3] === 'thread'") < branch.indexOf('parts[3] = null'), 'read before clearing');
});

// ── 4. AppView counts it as the Workshop page ───────────────────────────

function withAppWindow(start, fn, existing) {
  const win = existing || fakeWindow(start);
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const wasWindow = globalThis.window;
  const hadApp = Object.prototype.hasOwnProperty.call(globalThis, 'App');
  const wasApp = globalThis.App;
  globalThis.window = win;
  globalThis.App = {
    currentApp: 'garden',
    _appUrl: (slug, tab, ref) => (ref && ref.kind && ref.id ? `/app/${slug}/dev/issues/${ref.id}` : `/app/${slug}/workshop`),
  };
  try { return fn(win); } finally {
    if (hadWindow) globalThis.window = wasWindow; else delete globalThis.window;
    if (hadApp) globalThis.App = wasApp; else delete globalThis.App;
  }
}

test('_onProjectPage accepts the Workshop thread address and no other shape', () => {
  const on = (start, slug = 'garden') => withAppWindow(start, () => AppView._onProjectPage(slug));
  assert.equal(on('/app/garden/workshop/thread/12'), true);
  assert.equal(on('/#app/garden/workshop/thread/12'), true, 'the hash spelling');
  assert.equal(on('/app/garden/workshop/thread/12', 'other'), false);
  assert.equal(on('/app/garden/workshop/thread/x'), false);
  assert.equal(on('/app/garden/workshop/thread/0'), false);
  assert.equal(on('/app/garden/workshop/thread/007'), false);
  assert.equal(on('/app/garden/workshop/thread/12/m/13'), false, 'no extra segments');
  assert.equal(on('/app/garden/board/thread/12'), false);
});

test('#6110: an item opened over the thread keeps the thread address and restores it', () => {
  const win = fakeWindow('/app/garden/workshop/thread/12');
  const wasPanel = AppView._devTopicInPanel;
  const wasAddress = AppView._panelAddress;
  AppView._devTopicInPanel = true;
  AppView._panelAddress = null;
  try {
    withAppWindow('/app/garden/workshop/thread/12', () => {
      assert.equal(AppView._followPanelAddress('issue', 12), true);
      assert.equal(win.entries.length, 1, 'the item\'s address, in place');
      assert.equal(win.entries[0].url.pathname, '/app/garden/dev/issues/12');
      assert.deepEqual(AppView._panelAddress.from, '/app/garden/workshop/thread/12', 'the thread is the page it was');
      assert.equal(AppView._restorePanelAddress(), true);
      assert.equal(win.entries[0].url.pathname, '/app/garden/workshop/thread/12', 'the thread\'s address comes back');
    }, win);
  } finally {
    AppView._devTopicInPanel = wasPanel;
    AppView._panelAddress = wasAddress;
  }
});

// ── 5. The store writes no Messages address for the Workshop chat ────────

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the Workshop chat embedded at a thread writes no #messages/… address', async () => {
  const conversation = { id: 77, kind: 'direct', homeroomBot: true, membershipStatus: 'member', members: [], unreadCount: 0, title: 'Homeroom bot' };
  const api = new Proxy({
    strictId: (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null),
    async listConversations() { return { conversations: [conversation] }; },
    async getConversation() { return conversation; },
    async listThread(id, rootId) {
      return { root: { id: rootId, sender: { id: 2, bot: true }, content: 'Hello', createdAt: 'now' }, messages: [], nextBefore: null, discussion: null, firstUnreadId: null };
    },
    keptConversations: () => null,
    keptConversation: () => null,
    MessagesApiError: class extends Error {},
  }, { get: (t, k) => (k in t ? t[k] : () => { throw new Error(`api.${String(k)} not stubbed`); }) });
  const writes = [];
  const win = {
    location: { hash: '#homeroom-bot/thread/5', pathname: '/app/garden/workshop/thread/5', search: '' },
    history: { replaceState: (_s, _t, url) => writes.push(url), state: null },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const was = globalThis.window;
  globalThis.window = win;
  try {
    const store = loadTsx('frontend/src/features/messages/store.ts', { stubs: { './api': api } });
    store.embed(77, { threadRootId: 5, focusMessageId: null }, { threadsOnly: true, host: 'workshop' });
    await settle(); await settle();
    store.openThread(6);
    await settle();
    assert.equal(win.location.hash, '#homeroom-bot/thread/5', 'no #messages/… address was written');
    assert.deepEqual(writes.filter((url) => /#messages\//.test(String(url))), [], 'no Messages address through history either');
  } finally {
    if (had) globalThis.window = was; else delete globalThis.window;
  }
});

// ── 6. The wiring is in place ───────────────────────────────────────────

test('BesideChat follows and restores the thread address, and falls back only when refused', () => {
  const src = read(BESIDE);
  assert.match(src, /followThreadAddress\(slug, rootId\)/);
  assert.match(src, /restoreThreadAddress\(slug\)/);
  assert.match(src, /arrived\?: number \| null;/);
  assert.match(src, /threadRefused\(arrivalThread, snap\)/, 'only a refusal falls back');
  assert.doesNotMatch(src, /!arrivalThread\.messages\.length/, 'a merge failure is not a refusal');
  assert.match(src, /closeThread\(\);/, 'to the column\'s new chat');
  assert.match(src, /noteWorkshopChatRoot\(slug, rootId\)/, 'the column reports its open thread');
  assert.match(src, /noteWorkshopChatRoot\(slug, null\)/, 'and its closing');
});

test('a pending arrival can be dropped, matching or all', () => {
  helpers.noteThreadArrival('garden', 51);
  helpers.dropThreadArrival('other');
  assert.equal(helpers.takeThreadArrival('garden'), 51, 'another project\'s drop leaves it');
  helpers.noteThreadArrival('garden', 52);
  helpers.dropThreadArrival('garden', 99);
  assert.equal(helpers.takeThreadArrival('garden'), 52, 'another root\'s drop leaves it');
  helpers.noteThreadArrival('garden', 53);
  helpers.dropThreadArrival('garden', 53);
  assert.equal(helpers.takeThreadArrival('garden'), null, 'a matching drop clears it');
  helpers.noteThreadArrival('garden', 54);
  helpers.dropThreadArrival();
  assert.equal(helpers.takeThreadArrival('garden'), null, 'no arguments clears every arrival');
  helpers.dropThreadArrival();
  assert.equal(helpers.takeThreadArrival('garden'), null, 'and dropping nothing is harmless');
});

test('the Workshop takes an arrival and opens it beside the list', () => {
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /takeThreadArrival\(v\.slug\)/);
  assert.match(workshop, /openThreadBeside\(rootId\)/);
  assert.match(workshop, /arrived=\{arrivedRoot\}/);
  assert.match(workshop, /restoreThreadAddress\(v\.slug\)/, 'a guest gets the Workshop\'s own address back');
  assert.match(read('frontend/src/features/dev-board/workshop/thread-address.ts'), /UsernodeReact[\s\S]*workshopThread = \{/,
    'published for the router');
  assert.match(read('frontend/src/features/dev-board/workshop/thread-address.ts'), /drop: dropThreadArrival/, 'drop published too');
});

test('the arrival restores the address before opening the column, and drops elsewhere', () => {
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  const effect = workshop.slice(workshop.indexOf('const threadArrival = useThreadArrival()'), workshop.indexOf('// OPEN EDITOR'));
  const restore = effect.indexOf('restoreThreadAddress(v.slug)');
  const open = effect.indexOf('openThreadBeside(rootId)');
  assert.ok(restore !== -1 && restore < open, 'entry N reads /workshop before any Back claim is pushed');
  assert.match(effect, /dropThreadArrival\(v\.slug\)/, 'an arrival on another tab is forgotten');
  // The wide-window claim: restore, then push, then follow.
  const claim = workshop.slice(workshop.indexOf('const threadBeside'), workshop.indexOf('// OPEN EDITOR'));
  const claimRestore = claim.indexOf('restoreThreadAddress(slug)');
  const claimPush = claim.indexOf('pushDismissible(');
  const claimFollow = claim.indexOf('followThreadAddress(slug');
  assert.ok(claimRestore !== -1 && claimRestore < claimPush && claimPush < claimFollow,
    'the record sits at /workshop before the thread address follows it');
  assert.match(claim, /route\.host === WORKSHOP_CHAT_HOST/, 'only the Workshop\'s own chat is closed');
});

test('closing a side item asks for the column\'s remembered thread root', () => {
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /setChatAt\(\{ threadRootId: chatRoot, focusMessageId: null \}\)/, 'the thread comes back after the item');
  assert.match(workshop, /const chatRoot = useWorkshopChatRoot\(v\.slug \|\| ''\)/, 'the root is the one the column reported');
  assert.match(read('frontend/src/features/dev-board/workshop/thread-address.ts'), /export function noteWorkshopChatRoot\(/, 'and it is kept by the address module');
});

// ── 7. A column's thread belongs to the project it was opened for (#7651) ──

test('each thread records the project it was opened for, per page and root', () => {
  helpers.clearChatProjects();
  helpers.noteChatProject('workshop', 41, 'garden');
  helpers.noteChatProject('ai', 41, 'books');
  assert.equal(helpers.chatProjectOf('workshop', 41), 'garden');
  assert.equal(helpers.chatProjectOf('ai', 41), 'books', 'the two pages keep their own records');
  assert.equal(helpers.chatProjectOf('workshop', 42), null, 'another root was never recorded');
  assert.equal(helpers.chatProjectOf('workshop', 0), null, 'a bad root is refused');
  assert.equal(helpers.chatProjectOf('', 41), null, 'a bad page is refused');
  helpers.noteChatProject('workshop', 43, null);
  helpers.noteChatProject('workshop', 43, '');
  helpers.noteChatProject('workshop', 0, 'garden');
  assert.equal(helpers.chatProjectOf('workshop', 43), null, 'a null project is ignored');
  assert.equal(helpers.chatProjectOf('workshop', 0), null, 'and a bad root too');
  // The project record is what notices the move: clearing the remembered roots
  // on every slug change must not take it with them.
  helpers.clearWorkshopChatRoots();
  assert.equal(helpers.chatProjectOf('workshop', 41), 'garden', 'it survives clearWorkshopChatRoots');
  helpers.clearChatProjects();
  assert.equal(helpers.chatProjectOf('workshop', 41), null, 'the test seam forgets every one');
});

test('a thread is from elsewhere only when another project owns it and nobody asked for it here', () => {
  const { threadFromElsewhere } = loadTsx(BESIDE);
  assert.equal(threadFromElsewhere('garden', 'books', false), true, 'another project\'s thread');
  assert.equal(threadFromElsewhere('garden', 'garden', false), false, 'the same project');
  assert.equal(threadFromElsewhere(null, 'books', false), false, 'a thread never recorded (a new chat\'s first message)');
  assert.equal(threadFromElsewhere('garden', null, false), false, 'a column for no single project (Any project)');
  assert.equal(threadFromElsewhere('garden', 'books', true), false, 'a row or link asked for it here');
});

test('another project\'s thread is never followed, and the Workshop closes it on a real move', () => {
  const beside = read(BESIDE);
  assert.match(beside, /export function threadFromElsewhere\(/, 'the rule is a pure export');
  assert.match(beside, /chatProjectOf\(host, rootId as number\), project, askedHere\)/, 'the open thread\'s recorded project is checked');
  const address = beside.slice(beside.indexOf('const hadOpenThread'), beside.indexOf('Leaving the column'));
  assert.match(address, /if \(foreign\) return;/, 'the address effect skips while another project\'s thread is open');
  assert.match(beside, /noteChatProject\(host, rootId, project\)/, 'a thread opened here is recorded for this project');
  assert.match(beside, /const askedHere = threadOpen && rootId != null && \(rootId === asked\.current \|\| rootId === arrived\)/,
    'a consumed ask does not count forever: All workshop threads keeps its `at`');
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /if \(was === undefined \|\| was === \(v\.slug \?\? null\)\) return;/, 'only a real project change closes it');
  assert.match(workshop, /route\.host === WORKSHOP_CHAT_HOST && route\.threadRootId\) closeThread\(\)/, 'the Workshop\'s own thread is closed');
  assert.match(workshop, /newThreadIn\(\)[\s\S]{0,140}closeNewThread\(WORKSHOP_CHAT_HOST\)/, 'and its unsent new chat');
  assert.match(workshop, /<BesideChat botId=\{botId\} failed=\{botFailed\} onRetry=\{retryBot\} slug=\{slug\} project=\{slug\}/, 'the Workshop passes the project explicitly');
});
