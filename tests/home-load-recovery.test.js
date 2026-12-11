'use strict';

// Home on a quiet network (offline test, 2 Nov 2026). Its /api/apps read
// now gives up instead of waiting a minute (frontend/src/lib/read-timeout.ts),
// and while the probe still says online that failure used to draw the error
// card over a grid already on screen. Now:
//
//   1. a read the network never answered keeps the grid that was drawn;
//   2. with nothing drawn yet it is the error card and its Retry, as before;
//   3. an answer that failed (a 500) is still the error card;
//   4. coming back online reads Home again when its last read failed, not
//      only when it never loaded, and once: the resync the same return starts
//      may already be loading it.
//
// Run with: node --test tests/home-load-recovery.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { HOME_SRC, PANELS_SRC } = require('./helpers/home-modules');
const { installGridStore, installPanelsStore } = require('./helpers/home-grid-store');
const { installAppCard } = require('./helpers/app-card');
const { englishPlatformI18n } = require('./lib/platform-i18n');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const APP = {
  id: 1, slug: 'demo-app', name: 'Demo App', status: 'running', created_by: 2,
  created_at: '2026-06-01T00:00:00Z', is_collaborator: true, active_users: '0',
};

function makeHome({ apps = 'unreached' } = {}) {
  const listeners = new Map();
  const later = [];
  const cleared = [];
  const nudges = [];
  const calls = [];
  let answer = apps;
  const sandbox = {
    console,
    AbortController,
    App: { user: { id: 1 }, _isScreenVisible: () => true },
    PlatformUI: { toast: () => {} },
    Offline: { isOffline: () => false, nudge: () => nudges.push(1) },
    HomeLayout: null,
    document: {
      createElement: () => ({ style: {}, textContent: '', innerHTML: '' }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      body: { appendChild: () => {} },
    },
    fetch: async (url, init) => {
      if (!String(url).startsWith('/api/apps')) return { ok: true, json: async () => ({}) };
      calls.push({ url: String(url), init });
      if (answer === 'unreached') throw new TypeError('Network request timed out');
      if (answer === 'refused') return { ok: false, status: 500, json: async () => ({}) };
      // Headers arrive, the body never settles: the stall that left Home's
      // skeleton up for good.
      if (answer === 'stalled') return { ok: true, json: () => new Promise(() => {}) };
      return { ok: true, json: async () => ({ apps: answer }) };
    },
    location: { search: '', origin: 'https://sv.test' },
    URL,
    URLSearchParams,
    setTimeout: (fn, ms) => { later.push({ fn, ms }); return later.length; },
    clearTimeout(id) { cleared.push(id); },
    setInterval: () => 0,
    clearInterval() {},
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = englishPlatformI18n();
  vm.createContext(sandbox);
  installAppCard(sandbox);
  const gridStore = installGridStore(sandbox);
  installPanelsStore(sandbox);
  vm.runInContext(
    `${read('frontend/src/features/home/home-layout.js')}\n;globalThis.HomeLayout = HomeLayout;`,
    sandbox,
  );
  vm.runInContext(`${PANELS_SRC}\n;globalThis.HomePanels = HomePanels;`, sandbox);
  vm.runInContext(`${HOME_SRC}\n;globalThis.__Home = Home;`, sandbox);
  const backOnline = () => {
    for (const fn of listeners.get('usernode:offline-change') || []) fn({ detail: { offline: false } });
  };
  return {
    Home: sandbox.__Home,
    grid: () => JSON.parse(JSON.stringify(gridStore.get())),
    answer(next) { answer = next; },
    backOnline,
    later,
    cleared,
    calls,
    nudges,
  };
}

test('a read the network never answered keeps the grid already drawn', async () => {
  const h = makeHome({ apps: [APP] });
  await h.Home.load();
  assert.equal(h.grid().items.length, 1, 'the first read drew the app');
  h.answer('unreached');
  await h.Home.load();
  const state = h.grid();
  assert.equal(state.notice, null, 'no error card over it');
  assert.equal(state.items.length, 1, 'the app is still there');
  assert.equal(h.Home._lastLoadFailed, true);
});

test('with nothing drawn yet, it is the error card and its Retry, as before', async () => {
  const h = makeHome();
  await h.Home.load();
  assert.deepEqual(h.grid().notice, { text: "Couldn't load your apps", tone: 'error' });
});

test('an answer that failed is still the error card', async () => {
  const h = makeHome({ apps: [APP] });
  await h.Home.load();
  h.answer('refused');
  await h.Home.load();
  assert.deepEqual(h.grid().notice, { text: "Couldn't load your apps", tone: 'error' });
});

test('back online, Home is read again when its last read failed, and once', async () => {
  const h = makeHome({ apps: [APP] });
  await h.Home.load();
  h.answer('unreached');
  await h.Home.load();
  let loads = 0;
  const realLoad = h.Home.load;
  h.Home.load = () => { loads += 1; return realLoad.call(h.Home); };
  h.later.length = 0;

  h.backOnline();
  assert.equal(loads, 0, 'not at once: the reconnect\'s own resync may be loading it');
  const wait = h.later.find((entry) => entry.ms === 1500);
  assert.ok(wait, 'it waits a moment');
  h.answer([APP]);
  wait.fn();
  assert.equal(loads, 1, 'and then reads it');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.Home._lastLoadFailed, false);

  // Heard again with a current grid: nothing to do.
  h.later.length = 0;
  h.backOnline();
  assert.equal(h.later.length, 0);

  // A resync already loading Home by then: it stands down.
  h.answer('unreached');
  await realLoad.call(h.Home);
  h.later.length = 0;
  h.backOnline();
  h.Home._loadInFlight = Promise.resolve();
  h.later.find((entry) => entry.ms === 1500).fn();
  assert.equal(loads, 1, 'no second read of the same return');
});

// ── The whole answer is bounded, not only its headers ─────────────────
//
// read-timeout.ts gives up when no headers arrive; a body that stops
// partway never rejects, so /api/apps's res.json() (the platform's largest
// read) left Home on its skeleton, and every later load() queued behind the
// read that never settled. Home now races the whole read against
// APPS_READ_DEADLINE_MS and takes the same failure path.

// The latest 15 s deadline registered: earlier reads (and loads that answered)
// leave their own, already-settled or cleared timers in the same list.
const deadlineOf = (h) => h.later.filter((entry) => entry.ms === 15000).pop();

test('a stalled body with nothing drawn becomes the error card and its Try again', async () => {
  const h = makeHome({ apps: 'stalled' });
  const run = h.Home.load();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(h.grid().notice, null, 'still the skeleton while it waits');
  const deadline = deadlineOf(h);
  assert.ok(deadline, 'the read has a deadline');
  deadline.fn();
  await run;
  assert.deepEqual(h.grid().notice, { text: "Couldn't load your apps", tone: 'error' });
  assert.equal(h.Home._appsSettled, true);
  assert.equal(h.Home._appsLoaded, false);
  assert.equal(h.Home._loadInFlight, null, 'the single flight let go');
});

test('a stalled body leaves a grid already drawn as it is', async () => {
  const h = makeHome({ apps: [APP] });
  await h.Home.load();
  assert.equal(h.grid().items.length, 1);
  h.answer('stalled');
  const run = h.Home.load();
  await new Promise((resolve) => setImmediate(resolve));
  deadlineOf(h).fn();
  await run;
  const state = h.grid();
  assert.equal(state.notice, null, 'no error card over it');
  assert.equal(state.items.length, 1, 'the app is still there');
  assert.equal(h.Home._lastLoadFailed, true);
  assert.equal(h.nudges.length, 1, 'the probe was nudged');
});

test('Try again after the deadline starts a fresh read at once', async () => {
  const h = makeHome({ apps: 'stalled' });
  const run = h.Home.load();
  await new Promise((resolve) => setImmediate(resolve));
  deadlineOf(h).fn();
  await run;
  assert.equal(h.calls.length, 1);

  h.answer([APP]);
  await h.Home.load();
  assert.equal(h.calls.length, 2, 'a new request, not queued behind the stalled one');
  assert.equal(h.grid().notice, null);
  assert.equal(h.grid().items.length, 1, 'and the apps are drawn');
});

test('the deadline aborts the request; a read that answers in time is never aborted', async () => {
  const stalledHome = makeHome({ apps: 'stalled' });
  const run = stalledHome.Home.load();
  await new Promise((resolve) => setImmediate(resolve));
  const signal = stalledHome.calls[0].init.signal;
  assert.equal(signal.aborted, false);
  deadlineOf(stalledHome).fn();
  assert.equal(signal.aborted, true, 'the stalled request was aborted');
  await run;

  const h = makeHome({ apps: [APP] });
  await h.Home.load();
  assert.equal(h.calls[0].init.signal.aborted, false);
  const deadline = deadlineOf(h);
  assert.ok(h.cleared.includes(h.later.indexOf(deadline) + 1), 'the deadline timer was cleared');
});

// The card only reaches the screen if the section stays: an empty grid with
// no create tile hid My apps, error card and Try again with it, and the card
// sat in one fixed-height tile row.
test('the failed grid keeps the My apps section and its card is a full row', () => {
  const index = read('frontend/src/features/home/index.tsx');
  const noApps = /const noApps = ([^;]+);/s.exec(index);
  assert.ok(noApps, 'the hiding rule is still there');
  assert.match(noApps[1], /grid\.notice/, 'an error notice keeps the section');
  const css = read('public/css/app.css');
  assert.match(css, /#app-list:has\(> \.apps-load-error\)\s*\{\s*grid-auto-rows: auto;/,
    'the card sizes its row instead of being clipped to one tile cell');
});
