'use strict';

// #7103: the Homeroom bot tab's Needs you count opens Waiting on you.
//
// What this pins:
//   1. The view has its own address (frontend/src/features/ai/filter-address.ts):
//      `#workshop/waiting` is asked, keeps the project filter, and the
//      bare tab (any query) is not it.
//   2. The head's Needs you count is a button that opens it, only when
//      something needs the person; a zero stays plain text.
//   3. Waiting on you lists every row of Needs you, each with its action
//      pill and no Show more, in place of In progress and Done; its heading,
//      its way back, its empty, loading and failed states say what the
//      catalog says.
//   4. A vote that a `work_state` push closes leaves the rows and the count
//      at once (frontend/src/features/ai/model.ts applyWorkState).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ADDRESS = 'frontend/src/features/ai/filter-address.ts';
const MODEL = 'frontend/src/features/ai/model.ts';
const LISTS = 'frontend/src/features/ai/lists.tsx';

const garden = { slug: 'garden', name: 'Garden club', icon_url: null, icon_emoji: null };
const club = { slug: 'book-swap', name: 'Book swap', icon_url: null, icon_emoji: null };

function need(key, title, app, number) {
  return {
    key, title, app, who: 'all', unread: 0,
    sub: { id: 'messages:ai.row.where', values: { project: app.name, number } },
    pill: { id: 'messages:ai.pill.vote' },
    href: `#app/${app.slug}/dev/issues/${number}`,
    rootId: null,
    threadId: number,
  };
}

function lists(extra = {}) {
  return renderComponent(LISTS, 'AiLists', {
    hero: null,
    ready: true,
    owed: 0,
    rows: [],
    progress: [],
    waiting: [],
    live: [],
    openRow() {},
    openThread() {},
    ...extra,
  });
}

test('Waiting on you has its own address, kept beside the project filter', () => {
  const a = loadTsx(ADDRESS);
  assert.equal(a.waitingAsked('#workshop/waiting'), true);
  assert.equal(a.waitingAsked('#workshop/waiting?project=garden,book-swap'), true);
  assert.equal(a.waitingAsked('#workshop/waiting/'), true, 'a trailing slash is the same place');
  assert.equal(a.waitingAsked('#workshop'), false);
  assert.equal(a.waitingAsked('#workshop/history'), false);
  assert.equal(a.waitingAsked('#workshop/request/garden/1'), false);
  assert.equal(a.historyAsked('#workshop/waiting'), false, 'not History');
  assert.equal(a.waitingAddress(['garden', 'book-swap']), '#workshop/waiting?project=garden,book-swap');
  assert.equal(a.waitingAddress(), '#workshop/waiting');
  assert.equal(a.bareTab('#workshop'), true);
  assert.equal(a.bareTab('#workshop?project=garden'), true, 'the tab itself, narrowed');
  assert.equal(a.bareTab('#workshop/waiting'), false);
  assert.equal(a.bareTab('#workshop/request/garden/1'), false);
});

// 1 Dec 2026 (one task list): the tab's head says no counts (its cards
// carry them); Waiting on you keeps its address. (The head's line that made
// the count the way in, BotHero, went with the old Workshop's list on 9 Dec
// 2026.)
test('Waiting on you lists every pending item with its action, and nothing else', () => {
  const rows = Array.from({ length: 9 }, (_, i) => need(`need:proposal:${i + 1}`, `Release note ${i + 1}`, i % 2 ? club : garden, 500 + i));
  const html = lists({ rows, owed: 9, waitingOpen: true, onOpenWaiting() {}, onCloseWaiting() {} });
  assert.match(html, /data-ai-sheet="waiting"/);
  assert.match(html, /data-ai-list="waiting"/);
  assert.match(html, new RegExp(`>${message('messages:ai.waiting.title')}<`), 'its heading is Waiting on you');
  assert.match(html, /data-ai-band-count="">9</, 'the count is the rows');
  for (let i = 1; i <= 9; i += 1) assert.match(html, new RegExp(`Release note ${i}<`), `row ${i}`);
  assert.equal((html.match(/data-ai-line="need"/g) || []).length, 9, 'every row, none folded');
  assert.doesNotMatch(html, /data-ai-group-more/, 'no Show more');
  assert.doesNotMatch(html, /data-ai-list="busy"/, 'no In progress');
  assert.doesNotMatch(html, /data-ai-list="live"/, 'no Done');
  assert.match(html, /data-ai-row-end="act"/, 'each row keeps its action pill');
  assert.match(html, new RegExp(message('messages:ai.waiting.all')), 'the way back');
  assert.match(html, /data-ai-waiting-close=""/);
  // The head, its search and its filter stay above it.
  assert.match(html, /data-ai-sheet="head"/);
  assert.match(html, /data-ai-project-more=""/);
});

test('Waiting on you says when it is empty, loading or unreadable', () => {
  const open = { waitingOpen: true, onCloseWaiting() {} };
  const empty = lists(open);
  assert.match(empty, /data-ai-empty="waiting"/);
  assert.match(empty, new RegExp(`>${message('messages:ai.waiting.empty')}<`));
  const loading = lists({ ...open, ready: false });
  assert.match(loading, /data-ai-loading=""/);
  assert.match(loading, new RegExp(message('messages:ai.waiting.loading')));
  const failed = lists({ ...open, failed: 'failed', ready: false });
  assert.match(failed, /data-ai-failed="failed"/);
  // A search with no match says the search's words, not "Nothing is waiting".
  const searched = lists({ ...open, rows: [need('need:proposal:1', 'Dark mode', garden, 403)], owed: 1, query: 'zzz' });
  assert.match(searched, /data-ai-empty="waiting"/);
  assert.match(searched, new RegExp(message('messages:ai.search.noneThreads', { query: 'zzz' })));
  assert.doesNotMatch(searched, new RegExp(`>${message('messages:ai.waiting.empty')}<`));
});

test('coming back to Waiting on you from a row reads the list again', () => {
  // A row opened from the list takes the item's address, so the waiting
  // view sees it was left; returning bumps the lists' read, and a vote or
  // answer saved on that page drops its row and the count (index.tsx).
  const src = fs.readFileSync('frontend/src/features/ai/index.tsx', 'utf8');
  assert.match(src, /const askedWaiting = waitingAsked\(hash\);/);
  assert.match(src, /if \(!waitingWas\.current\) setMoved\(\(n\) => n \+ 1\);/);
  assert.match(src, /waitingWas\.current = askedWaiting;/, 'a row\'s address means the next waiting address is a return');
});

test('a vote a work_state push closes leaves the rows and the count at once', () => {
  const { needsYou, owedCount, applyWorkState } = loadTsx(MODEL);
  const needs = [
    { kind: 'proposal', id: 5, title: 'Quieter notification sounds', app: garden, threadId: 1 },
    { kind: 'question', id: 6, title: 'Which colour?', app: garden, threadId: 2 },
  ];
  const before = needsYou(needs, null);
  assert.equal(owedCount(before), 2);
  const push = {
    type: 'work_state',
    appId: 1,
    appSlug: 'garden',
    item: { kind: 'change', ref: 5, issueNumber: 500, sessionId: 5 },
    state: { stage: 'live', change: { id: 5 } },
  };
  const after = applyWorkState(null, needs, push).needs;
  const rows = needsYou(after, null);
  assert.deepEqual(rows.map((row) => row.title), ['Which colour?'], 'the decided vote is gone');
  assert.equal(owedCount(rows), 1, 'and the count it is drawn beside');
});
