'use strict';

// #5468, the scope's half: a vote the server SAVED anywhere (the change's
// own page, a notification's "Still yes", a chat's proposal card, a Needs
// you feed) leaves the Communities tab's count, the switcher's "N to vote"
// and the sidebar's count the moment it lands — the card says "Voted yes"
// at once, and these numbers agree with it instead of waiting for the next
// read, which is throttled to thirty seconds and can be served from the
// service worker's cache with the pre-vote counts.
//
// The match is EXECUTED (tests/lib/render-tsx.js `loadTsx`): `owedLessSaved`
// is the pure rule `derive` strips with, and which key it answers is exactly
// the kind of thing a source scan gets wrong. The counts themselves are run
// through the real store, with cards-store shared into the scope the way the
// browser shares one module instance (the `stubs` pattern of
// tests/needs-seen.test.js).
//
// Run with: node --test tests/community-scope-saved-vote.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsx } = require('./lib/render-tsx');

const CARDS = 'frontend/src/features/dev-board/card/cards-store.ts';
const SCOPE = 'frontend/src/features/workshop/community-scope.ts';
const SEEN = 'frontend/src/features/workshop/needs-seen.ts';

/** A browser's worth of window: an account and a storage. */
function fakeWindow(userId) {
  const store = new Map();
  globalThis.window = {
    App: { user: { id: userId } },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    location: { search: '' },
  };
}

test.afterEach(() => { delete globalThis.window; delete globalThis.fetch; });

/** The scope against one shared cards-store (and seen record), as in the app. */
function loadScope({ withSeen = false } = {}) {
  const cards = loadTsx(CARDS);
  const stubs = { '../dev-board/card/cards-store': cards };
  if (withSeen) stubs['./needs-seen'] = loadTsx(SEEN);
  const scope = loadTsx(SCOPE, { stubs });
  return { cards, scope, seen: stubs['./needs-seen'] };
}

// ── The match ──────────────────────────────────────────────────────────

test('owedLessSaved matches the way savedVoteFor matches a card', () => {
  const { scope } = loadScope();
  const saved = { 7: { vote: 'yes', epoch: 2, seq: 1 } };
  assert.deepEqual(
    scope.owedLessSaved(['proposal:7@2', 'proposal:8@1'], saved),
    ['proposal:8@1'],
    'the same vote, at the same epoch, is answered',
  );
  assert.deepEqual(
    scope.owedLessSaved(['proposal:7', 'proposal:7@3'], saved),
    ['proposal:7@3'],
    'either side without an epoch is decided by the id; a newer epoch is the change moved under the vote, asking again',
  );
  assert.deepEqual(
    scope.owedLessSaved(['proposal:7@2'], { 7: { vote: 'yes', epoch: null, seq: 1 } }),
    [],
    'a vote saved without an epoch answers the id',
  );
  assert.deepEqual(
    scope.owedLessSaved(['governance:4', 'proposal:9@2'], { 4: { vote: 'yes', epoch: 2, seq: 1 }, 9: { vote: 'no', epoch: 2, seq: 2 } }),
    ['governance:4'],
    'a group decision is never answered here',
  );
  assert.deepEqual(scope.owedLessSaved(['proposal:7@2'], {}), ['proposal:7@2'], 'nothing saved, nothing answered');
});

// ── The counts ─────────────────────────────────────────────────────────

test('a saved vote lowers the tab, switcher and sidebar counts the moment it lands', () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  scope.communityScopeStore.set({ list: ['a'], totalNeeds: 0, badgeNeeds: 0 });
  scope.describe('a', { owedCount: 2, owed: ['proposal:7@2', 'proposal:8@1'] });
  const st = () => scope.communityScopeStore.get();
  assert.equal(st().info.a.needs, 2);
  assert.equal(st().totalNeeds, 2);
  assert.equal(st().badgeNeeds, 2);

  cards.publishVoteSaved(7, 'yes', 2);
  assert.equal(st().info.a.needs, 1, 'the count drops by one, at once');
  assert.equal(st().totalNeeds, 1, 'the All communities line drops with it');
  assert.equal(st().badgeNeeds, 1, 'the tab\'s badge drops with it');

  // A re-publish of the same vote, and a second one for a vote already
  // saved: the stored count is what the describer handed in, so deriving
  // again cannot lower it twice.
  cards.publishVoteSaved(7, 'yes', 2);
  assert.equal(st().info.a.needs, 1);
  cards.publishVoteSaved(8, 'no', 1);
  assert.equal(st().info.a.needs, 0);
  assert.equal(st().totalNeeds, 0);
});

test('a vote cast on a mounted project page is not lowered twice', () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  cards.publishVoteSaved(7, 'yes', 2);
  scope.communityScopeStore.set({ list: ['a'], totalNeeds: 0, badgeNeeds: 0 });
  // The page's describe hands in the queue it already dropped the row from.
  scope.describe('a', { owedCount: 1, owed: ['proposal:8@1'] });
  assert.equal(scope.communityScopeStore.get().info.a.needs, 1, 'stripping finds nothing more to remove');
});

test('a vote also passed over is never subtracted twice', () => {
  fakeWindow(7);
  const { cards, scope, seen } = loadScope({ withSeen: true });
  seen.hydrateNeedsSeen();
  seen.markNeedsSeen('a', 'proposal:8@1');
  scope.communityScopeStore.set({ list: ['a'], totalNeeds: 0, badgeNeeds: 0 });
  scope.describe('a', { owedCount: 2, owed: ['proposal:7@2', 'proposal:8@1'] });
  assert.equal(scope.communityScopeStore.get().info.a.needs, 1, 'the passed-over one is already out');
  cards.publishVoteSaved(7, 'yes', 2);
  assert.equal(scope.communityScopeStore.get().info.a.needs, 0, 'the saved one is stripped first, the seen one is not counted again');
});

test('an entry with a count but no list keeps its number, and a newer epoch counts again', () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  cards.publishVoteSaved(7, 'yes', 2);
  scope.communityScopeStore.set({ list: ['b'], totalNeeds: 0, badgeNeeds: 0 });
  scope.describe('b', { owedCount: 3 });
  assert.equal(scope.communityScopeStore.get().info.b.needs, 3,
    'a count this cannot check is never lowered on a guess');
  scope.describe('c', { owedCount: 1, owed: ['proposal:7@3'] });
  assert.equal(scope.communityScopeStore.get().info.c.needs, 1,
    'the change moved to a newer epoch after the vote: it asks again');
});

test('a stale read that lands after the vote stays stripped', async () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  cards.publishVoteSaved(7, 'yes', 2);
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('/api/workshop/counts')) {
      // The service worker's cached copy: it still counts the vote cast.
      return { ok: true, json: async () => ({ counts: { a: { needs: 2, owed: ['proposal:7@2', 'proposal:8@1'] } } }) };
    }
    return { ok: true, json: async () => ([{ slug: 'a', name: 'A', is_member: true }]) };
  };
  await scope.loadCommunities(true);
  const st = scope.communityScopeStore.get();
  assert.deepEqual(st.info.a.owed, ['proposal:7@2', 'proposal:8@1'], 'the stored list stays what the read handed in');
  assert.equal(st.info.a.owedCount, 2);
  assert.equal(st.info.a.needs, 1, 'the count is worked out through the saved votes, so the stale read cannot bring it back');
  assert.equal(st.totalNeeds, 1);
  assert.equal(st.badgeNeeds, 1);
});
// ── #6990: a group decision's saved vote ───────────────────────────────

test('a saved group decision answers its governance key, and the count falls', () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  assert.deepEqual(
    scope.owedLessSaved(['governance:4', 'proposal:9@2'], { 9: { epoch: 2 } }),
    ['governance:4'],
    'a change\'s saved vote does not answer a group decision',
  );
  cards.publishVoteSaved(4, 'yes', null, 'decision');
  assert.deepEqual(
    scope.owedLessSaved(['governance:4', 'proposal:9@2'], { ...cards.voteSavedStore.get(), 9: { epoch: 2 } }),
    [],
    'its own saved vote does, by id',
  );
  assert.deepEqual(scope.owedLessSaved(['governance:5'], {}), ['governance:5'], 'another decision stays');

  scope.communityScopeStore.set({ list: ['a'], totalNeeds: 0, badgeNeeds: 0 });
  scope.describe('a', { owedCount: 2, owed: ['governance:4', 'proposal:9@2'] });
  const st = () => scope.communityScopeStore.get();
  assert.equal(st().info.a.needs, 1, 'the count drops by the decision the moment the vote lands');
  assert.equal(st().totalNeeds, 1);
  assert.equal(st().badgeNeeds, 1, 'the tab\'s badge falls with the list');

  cards.publishVoteSaved(4, null, null, 'decision');
  assert.equal(st().info.a.needs, 2, 'a toggle-off asks again');
});

// ── A community with several apps (docs/plans/community-apps.md) ────────

test('a community\'s count is all its apps\', and each vote counts once', () => {
  fakeWindow(7);
  const { cards, scope } = loadScope();
  // GET /api/workshop/counts: the community's total has its added apps' in it.
  const counts = { runs: { needs: 3, owed: ['proposal:1@1', 'governance:5', 'proposal:9@1'], added: { news: { needs: 1, owed: ['proposal:9@1'] } } }, news: { needs: 1, owed: ['proposal:9@1'] } };
  assert.deepEqual(scope.ownCounts(counts)('runs'), { owedCount: 2, owed: ['proposal:1@1', 'governance:5'], unchosen: false });
  scope.communityScopeStore.set({ list: ['runs'], info: { runs: { slug: 'runs', name: 'Runs', apps: ['news'] }, news: { slug: 'news', name: 'Club News', home: 'runs' } } });
  scope.takeCounts(counts);
  const info = () => scope.communityScopeStore.get().info;
  assert.deepEqual([info().runs.needs, info().news.needs], [3, 1]);
  assert.equal(scope.communityScopeStore.get().badgeNeeds, 3);
  cards.publishVoteSaved(9, 'yes', 1);
  assert.deepEqual([info().runs.needs, info().news.needs], [2, 0], 'a vote on the added app leaves both');
  assert.equal(scope.communityScopeStore.get().badgeNeeds, 2);
});

test('on an added app\'s page the community you are in is its community', () => {
  fakeWindow(7);
  const { scope } = loadScope();
  scope.communityScopeStore.set({ list: ['runs'], info: { runs: { slug: 'runs', name: 'Runs', apps: ['news'] }, news: { slug: 'news', name: 'Club News', home: 'runs' } } });
  assert.equal(scope.homeOf('news'), 'runs');
  assert.equal(scope.homeOf('runs'), 'runs');
  assert.equal(scope.homeOf('unknown'), 'unknown');
  scope.setScope('news');
  assert.equal(scope.communityScopeStore.get().slug, 'runs');
  // A page opened before anything said whose it is: its own word moves the scope.
  scope.communityScopeStore.set({ slug: 'site', info: { ...scope.communityScopeStore.get().info } });
  scope.describe('site', { name: 'Website', home: 'runs' });
  assert.equal(scope.communityScopeStore.get().slug, 'runs');
});

test('a visitor\'s sidebar has a community\'s apps from its page, which no list of theirs names', () => {
  fakeWindow(7);
  const { scope } = loadScope();
  scope.communityScopeStore.set({ slug: 'runs', info: { runs: { slug: 'runs', name: 'Runs' } } });
  scope.describeApps('runs', [{ slug: 'runs', name: 'Runs' }, { slug: 'news', name: 'Club News', status: 'running', icon_emoji: '📰' }]);
  const { slug, info } = scope.communityScopeStore.get();
  assert.equal(slug, 'runs');
  assert.deepEqual(info.runs.apps, ['news']);
  assert.deepEqual([info.news.home, info.news.name, info.news.iconEmoji], ['runs', 'Club News', '📰']);
  scope.describeApps('runs', [{ slug: 'runs', name: 'Runs' }]);
  assert.deepEqual(scope.communityScopeStore.get().info.runs.apps, [], 'and one that went is gone from it');
});
