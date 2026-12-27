'use strict';

// Needs you while it loads, the parts that need no browser (26 Dec 2026):
// which placeholder its own page draws, what this device remembers for that,
// what the page's controller says it knows, and the Communities tab's quiet
// count, which waits for the votes that take its place (it read 46 and then
// 24). What is drawn is tests/needs-you-loading-browser.test.js.
//
// Run with: node --test tests/needs-you-loading.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const PAGE = 'frontend/src/features/workshop/index.tsx';
const SHAPE = 'frontend/src/features/workshop/needs-shape.ts';
const SCOPE = 'frontend/src/features/workshop/community-scope.ts';
const NAV = 'frontend/src/features/nav/nav-store.js';
const TABS = 'frontend/src/features/nav/tab-bar.tsx';

function fakeWindow() {
  const kept = new Map();
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    location: { search: '' },
    localStorage: {
      getItem: (k) => (kept.has(k) ? kept.get(k) : null),
      setItem: (k, v) => { kept.set(k, String(v)); },
      removeItem: (k) => { kept.delete(k); },
    },
  };
  return kept;
}
test.afterEach(() => { delete globalThis.window; delete globalThis.fetch; });

const item = (id) => ({
  kind: 'proposal', id, epoch: 0, title: `Change ${id}`, summary: null, author: null, number: null, at: null, yes: 0, no: 0,
  app: { slug: 'garden', name: 'Garden', icon_url: null, icon_emoji: null },
});

test('Needs you draws the shape it had last time, and a card when this device does not know', () => {
  const { needsPlaceholder } = loadTsx(PAGE);
  assert.equal(needsPlaceholder({ votes: null }, null), 'card', 'a first visit');
  assert.equal(needsPlaceholder({ votes: true }, null), 'card');
  assert.equal(needsPlaceholder({ votes: false }, null), 'empty');
  // The votes counted in this visit are newer than what was kept.
  assert.equal(needsPlaceholder({ votes: false }, 3), 'card');
  assert.equal(needsPlaceholder({ votes: true }, 0), 'empty');
});

test('what this device remembers of the page is one flag, for one account', () => {
  const kept = fakeWindow();
  const nav = loadTsx(NAV);
  const shape = loadTsx(SHAPE, { stubs: { '../nav/nav-store.js': nav } });
  shape.keepNeedsShape(true);
  assert.equal(kept.size, 0, 'nobody signed in: nothing kept');
  nav.navStore.set({ viewer: 'ada' });
  shape.keepNeedsShape(true);
  assert.deepEqual(JSON.parse(kept.get('usernode.needs-shape.v1')), { viewer: 'ada', votes: true });
  assert.deepEqual(shape.keptNeedsShape(), { votes: true });
  nav.navStore.set({ viewer: 'lin' });
  assert.deepEqual(shape.keptNeedsShape(), { votes: null });
  kept.set('usernode.needs-shape.v1', '{"viewer":"lin","votes":"many"}');
  assert.deepEqual(shape.keptNeedsShape(), { votes: null }, 'an entry it cannot read is none');
});

test('the page says "caught up" only when this visit\'s read found nothing', async () => {
  fakeWindow();
  const { WorkshopScreen, workshopController, workshopStore } = loadTsx(PAGE);
  const html = () => renderToHtml(createElement(WorkshopScreen, {}));
  let feed = [];
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('/api/workshop/needs-feed')) return { ok: feed !== null, json: async () => ({ items: feed || [], max: 60 }) };
    return { ok: true, json: async () => ({ counts: {} }) };
  };
  const EMPTY = /data-needs-empty=""/;
  const LOADING = /class="rf-run rf-loading"/;

  let read = workshopController.open();
  assert.match(html(), LOADING);
  assert.doesNotMatch(html(), EMPTY);
  await read;
  assert.match(html(), EMPTY, 'the read found nothing');
  assert.doesNotMatch(html(), LOADING);

  // Left, and opened again: the empty page of the last visit is not repeated
  // before this visit has read anything.
  workshopController.close();
  feed = [item(1)];
  read = workshopController.open();
  assert.doesNotMatch(html(), EMPTY);
  await read;
  assert.equal(workshopStore.get().feed.length, 1);

  // The read failed: not "caught up".
  workshopController.close();
  feed = null;
  workshopStore.set({ feed: null });
  await workshopController.open();
  assert.match(html(), /data-needs-error=""/);
  assert.doesNotMatch(html(), EMPTY);
  feed = [];
  await workshopController.refreshNeeds();
  assert.match(html(), EMPTY, 'a later read that finds nothing says so');
  workshopController.close();
});

test('a first read that hangs does not hold the page once a later one has answered', async () => {
  fakeWindow();
  const { WorkshopScreen, workshopController, workshopStore } = loadTsx(PAGE);
  workshopStore.set({ feed: [] });
  let hang = true;
  globalThis.fetch = () => (hang ? new Promise(() => {}) : Promise.resolve({
    ok: true,
    json: async () => ({ items: [], max: 60, counts: {} }),
  }));
  const html = () => renderToHtml(createElement(WorkshopScreen, {}));
  void workshopController.open();
  assert.match(html(), /class="rf-run rf-loading"/);
  hang = false;
  await workshopController.refreshNeeds();
  assert.match(html(), /data-needs-empty=""/);
  workshopController.close();
});

// ── The Communities tab's quiet count ──────────────────────────────────

test('the Communities tab\'s count of unread channels waits until the votes are counted, or could not be', async () => {
  fakeWindow();
  const nav = loadTsx(NAV);
  const load = () => loadTsx(SCOPE, { stubs: { '../nav/nav-store.js': nav } });
  nav.navStore.set({ viewer: 'ada' });
  const apps = [{ slug: 'garden', name: 'Garden', is_member: true }, { slug: 'chores', name: 'Chores', is_member: true }];
  let owed = 2;
  let ok = true;
  globalThis.fetch = async (url) => ({
    ok,
    json: async () => (String(url).startsWith('/api/apps') ? { apps } : { counts: { garden: { needs: owed }, chores: { needs: 0 } } }),
  });
  const first = load();
  const st = (scope) => scope.communityScopeStore.get();
  assert.equal(st(first).votesSettled, false, 'nothing counted yet: the tab waits');
  await first.loadCommunities(true);
  assert.equal(st(first).votesSettled, true);
  assert.equal(st(first).badgeNeeds, 2);

  // The next load on this device: some waited last time, so it waits, and a
  // project's page telling its own votes is not taken for all of them.
  const second = load();
  second.hydrateCommunityScope();
  second.hydrateCommunityScope('ada');
  assert.deepEqual(st(second).list, ['garden', 'chores']);
  assert.equal(st(second).votesSettled, false);
  second.describe('garden', { owedCount: 1 });
  assert.equal(st(second).badgeNeeds, null, 'one project\'s votes are not every community\'s');
  assert.equal(st(second).info.garden.needs, 1, 'its own number is still its own');
  owed = 0;
  await second.loadCommunities(true);
  assert.equal(st(second).badgeNeeds, 0);

  // None waited last time: nothing to wait for.
  const third = load();
  third.hydrateCommunityScope();
  third.hydrateCommunityScope('ada');
  assert.equal(st(third).votesSettled, true);

  // The read fails: the unread count is all there is to say.
  const fourth = load();
  ok = false;
  await fourth.loadCommunities(true);
  assert.equal(st(fourth).votesSettled, true);
  assert.equal(st(fourth).badgeNeeds, null);
});

test('the tab draws the unread count once the votes are settled, not before', () => {
  fakeWindow();
  const nav = loadTsx(NAV);
  const scope = loadTsx(SCOPE, { stubs: { '../nav/nav-store.js': nav } });
  const tabs = loadTsx(TABS, { stubs: { './nav-store.js': nav, '../workshop/community-scope': scope } });
  const badge = () => /<span id="platform-tabs-badge-communities"[^>]*>([^<]*)<\/span>/.exec(renderToHtml(createElement(tabs.PlatformTabs, {})))[1];
  nav.navStore.set({ viewer: 'ada', communities: 40, ai: 6 });
  assert.equal(badge(), '');
  scope.communityScopeStore.set({ votesSettled: true });
  assert.equal(badge(), '46');
});

test('Try again asks for the current answer, with the placeholder up until it lands', async () => {
  fakeWindow();
  const { WorkshopScreen, workshopController, workshopStore } = loadTsx(PAGE);
  workshopStore.set({ feed: null });
  const html = () => renderToHtml(createElement(WorkshopScreen, {}));
  let ok = false;
  let asked = [];
  globalThis.fetch = async (url, opts) => {
    asked.push([String(url), opts && opts.cache]);
    if (String(url).startsWith('/api/workshop/needs-feed')) return { ok, json: async () => ({ items: [item(1)], max: 60 }) };
    return { ok: true, json: async () => ({ counts: {} }) };
  };
  await workshopController.open();
  assert.match(html(), /role="alert"[^>]*data-needs-error=""/);
  assert.match(html(), /<button[^>]*data-needs-retry=""[^>]*>Try again<\/button>/);

  ok = true;
  asked = [];
  const read = workshopController.retry();
  assert.doesNotMatch(html(), /data-needs-error=""/);
  assert.match(html(), /class="rf-run rf-loading"|data-needs-loading=""/);
  await read;
  // A saved copy could be from before a vote (#5462), so the read passes it by.
  assert.deepEqual(asked.filter(([url]) => /needs-feed/.test(url)).map(([, cache]) => cache), ['no-cache']);
  assert.equal(workshopStore.get().feed.length, 1);
  assert.equal(workshopStore.get().feedError, false);
  workshopController.close();
});
