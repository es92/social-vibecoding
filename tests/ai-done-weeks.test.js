// One task list, Proposal 2 (1 Dec 2026): the Homeroom bot tab's Done is the
// new Workshop's Done. What went live this week, one Show more, then every
// week before it as one row (frontend/src/features/dev-board/list/
// done-weeks.tsx DoneWeeks, the Workshop's own WeekRow), each opening that
// week's page across every project (frontend/src/features/ai/week-page.tsx,
// built on ../dev-board/workshop/week-pages.tsx WeekTop and EarlierWeeks).
// The weeks are the server's (GET /api/ai/history/weeks, services/
// ai-history.js weeksFor), filed by Monday 00:00 UTC; a week's page reads
// GET /api/ai/history/week (weekFor). History stays as it was for a search,
// a filter and #homeroom-bot/history.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const h = require('../src/services/ai-history');

test('the server files what finished by its Monday (UTC) and counts what went live', () => {
  assert.equal(new Date(h.mondayUtc(Date.parse('2026-12-01T10:00:00Z'))).toISOString(), '2026-11-30T00:00:00.000Z');
  assert.equal(new Date(h.mondayUtc(Date.parse('2026-11-29T23:59:00Z'))).toISOString(), '2026-11-23T00:00:00.000Z', 'Sunday is the week before');
  assert.equal(h.parseWeek('2026-11-30'), Date.parse('2026-11-30T00:00:00Z'));
  assert.equal(h.parseWeek('2026-12-01'), null, 'only a Monday names a week');
  assert.equal(h.parseWeek('nope'), null);
  const weeks = h.weekBuckets([
    { at: '2026-11-27T09:00:00Z', outcome: 'live' },
    { at: '2026-11-25T09:00:00Z', outcome: 'closed' },
    { at: '2026-11-24T09:00:00Z', outcome: 'shipped' },
    { at: '2026-11-11T09:00:00Z', outcome: 'merged' },
    { at: '2026-11-10T09:00:00Z', outcome: 'passed' },
  ], { partial: true });
  assert.deepEqual(weeks, [
    { start: '2026-11-23T00:00:00.000Z', live: 2, done: 3 },
    { start: '2026-11-09T00:00:00.000Z', live: 1, done: 2, partial: true },
  ], 'newest first, only weeks that hold something, the oldest a floor when the read stopped');
  for (const outcome of ['live', 'shipped', 'merged', 'filed_shipped']) assert.ok(h.LIVE_OUTCOMES.has(outcome), outcome);
  for (const outcome of ['closed', 'passed', 'done', 'put_away']) assert.ok(!h.LIVE_OUTCOMES.has(outcome), outcome);
});

test('the weeks count from the moment a thing finished (no Live this week wait), up to this Monday', async () => {
  const asked = [];
  const pool = {
    async query(sql, params) {
      asked.push({ threads: sql === h.HISTORY_THREADS_SQL, params });
      if (sql === h.HISTORY_THREADS_SQL) {
        return { rows: [
          { id: 1, number: 5, slug: 'garden', name: 'Garden', change_status: 'merged', change_user: 7, change_id: 3, at: '2026-11-26T10:00:00Z', visible: true },
          { id: 2, number: 6, slug: 'garden', name: 'Garden', request_state: 'closed', request_mine: true, at: '2026-11-18T10:00:00Z', visible: true },
        ] };
      }
      return { rows: [] };
    },
  };
  const user = { id: 7 };
  const now = Date.parse('2026-12-02T12:00:00Z');
  const { weeks } = await h.weeksFor(pool, { user, now, deps: { bot: null } });
  assert.deepEqual(weeks.map((w) => [w.start, w.live, w.done]), [
    ['2026-11-23T00:00:00.000Z', 1, 1],
    ['2026-11-16T00:00:00.000Z', 0, 1],
  ]);
  const threadRead = asked.find((a) => a.threads);
  assert.equal(threadRead.params[4], '2026-11-30T00:00:00.000Z', 'nothing from this week: before this Monday');
  assert.equal(threadRead.params[6], 0, 'no wait for Live this week: last week\'s live change is last week\'s');
  assert.equal(asked.find((a) => !a.threads).params[4], 0);

  asked.length = 0;
  const week = await h.weekFor(pool, { user, start: Date.parse('2026-11-23T00:00:00Z'), deps: { bot: null } });
  assert.equal(week.start, '2026-11-23T00:00:00.000Z');
  assert.deepEqual(week.rows.map((r) => r.key), ['thread:1'], 'only what finished in that week');
  assert.equal(week.partial, false);
  assert.equal(asked.find((a) => a.threads).params[4], '2026-11-30T00:00:00.000Z', 'read back from the week\'s end');

  const routes = read('src/routes/ai-work.js');
  assert.match(routes, /router\.get\('\/api\/ai\/history\/weeks', async/);
  assert.match(routes, /router\.get\('\/api\/ai\/history\/week', async/);
  assert.match(routes, /const start = aiHistory\.parseWeek\(req\.query\.start\);\s+if \(start == null\) return res\.status\(400\)/);
  // The staging demo has weeks too, from its own finished rows.
  const { demoFinished } = require('../src/routes/ai-work');
  const demo = h.weekBuckets(demoFinished({}, now));
  assert.ok(demo.length >= 4, 'several earlier weeks in the demo');
});

test('the client reads the weeks as the Workshop\'s weeks, and names a week by its Monday in the address', () => {
  const hist = loadTsx('frontend/src/features/ai/history.ts');
  const now = Date.parse('2026-12-02T12:00:00Z');
  assert.equal(hist.weekYmd(Date.parse('2026-11-23T00:00:00Z')), '2026-11-23');
  const last = hist.sinceWeekOf({ start: '2026-11-23T00:00:00.000Z', live: 3, done: 5 }, now);
  assert.equal(last.key, 'lastWeek', 'the week before this one is Last week');
  assert.deepEqual({ ...last.counts }, { closed: 3, partial: false }, 'its count is what went live');
  assert.equal(last.endMs - last.startMs, 7 * 86400000);
  const older = hist.sinceWeekOf({ start: '2026-11-09T00:00:00.000Z', live: 1, done: 1, partial: true }, now);
  assert.equal(older.key, 'week:2026-11-09');
  assert.equal(older.counts.partial, true);
  assert.deepEqual(hist.cleanWeeks({ weeks: [{ start: '2026-11-09T00:00:00.000Z', live: 1, done: 1 }, { nope: 1 }, { start: '2026-11-23T00:00:00.000Z', live: 2, done: 2 }] }, now).map((w) => w.key),
    ['lastWeek', 'week:2026-11-09'], 'newest first, anything that is not a week left out');
  assert.equal(hist.weeksPath({ projects: ['garden'], kind: 'change' }), '/api/ai/history/weeks?project=garden&kind=change');
  assert.equal(hist.weeksPath({ projects: ['a', 'b'], kind: null, demo: true }), '/api/ai/history/weeks?demo=1', 'several projects are narrowed by the list');
  assert.equal(hist.weekPath(Date.parse('2026-11-23T00:00:00Z'), { projects: [], kind: null }), '/api/ai/history/week?start=2026-11-23');

  const page = loadTsx('frontend/src/features/ai/week-page.tsx');
  assert.equal(page.weekAsked('#homeroom-bot/week/2026-11-23'), Date.parse('2026-11-23T00:00:00Z'));
  assert.equal(page.weekAsked('#homeroom-bot/week/2026-11-23?project=garden'), Date.parse('2026-11-23T00:00:00Z'), 'the filter rides on it');
  assert.equal(page.weekAsked('#homeroom-bot/week/2026-11-24'), null, 'only a Monday');
  assert.equal(page.weekAsked('#homeroom-bot/history'), null);
  assert.equal(page.weeksAsked('#homeroom-bot/weeks'), true);
  assert.equal(page.weeksAsked('#homeroom-bot/weeks?kind=vote'), true);
  assert.equal(page.weeksAsked('#homeroom-bot'), false);
  assert.equal(page.weekAddress(Date.parse('2026-11-23T00:00:00Z')), '#homeroom-bot/week/2026-11-23');
  const known = { key: 'lastWeek', startMs: 5, endMs: 6, counts: { closed: 1, partial: false } };
  assert.equal(page.weekFor([known], 5), known, 'the list\'s own week');
  assert.equal(page.weekFor([], Date.parse('2026-11-09T00:00:00Z')).counts, null, 'a week the list has not read: its count unknown');
});

const app = { slug: 'garden', name: 'Garden club', icon_url: null, icon_emoji: '🌱' };
const ALL_CARDS_OPEN = { needs: true, others: true, progress: true, done: true };
const now = Date.now();
const iso = (days) => new Date(now - days * 86400000).toISOString();
const liveThread = (id, days) => ({
  threadId: id, number: id, kind: 'request', title: `Live ${id}`, app, href: `#app/garden/dev/issues/${id}`,
  group: 'live', at: iso(days), work: { stage: 'live', line: null }, unread: 0,
});
const weeks = [
  { key: 'lastWeek', title: '', startMs: now - 10 * 86400000, endMs: now - 3 * 86400000, live: false, line: '', counts: { closed: 4, partial: false }, fresh: [], seen: [] },
  { key: 'week:a', title: '', startMs: now - 17 * 86400000, endMs: now - 10 * 86400000, live: false, line: '', counts: { closed: 2, partial: false }, fresh: [], seen: [] },
];

test('Done on the tab is the Workshop\'s Done: this week\'s rows, then a row per earlier week; History when narrowed', () => {
  const base = { openCards: ALL_CARDS_OPEN, ready: true, owed: 0, rows: [], progress: [], waiting: [], live: [liveThread(11, 0)], openRow() {}, openThread() {} };
  const html = renderComponent('frontend/src/features/ai/lists.tsx', 'AiLists', { ...base, weeks, onWeek() {}, onEarlierWeeks() {} });
  assert.match(html, /data-ai-done-weeks=""/, 'the weeks view');
  assert.match(html, /data-board-done-weeks=""/, 'the Workshop\'s Earlier weeks');
  assert.match(html, /data-ws-week="lastWeek"/, 'each week the Workshop\'s own week row');
  assert.ok(html.includes(message('project:weeks.lastWeek')), 'Last week by name');
  assert.ok(html.includes('Live 11'), 'this week\'s rows above them');

  const narrowed = renderComponent('frontend/src/features/ai/lists.tsx', 'AiLists', { ...base, weeks, historyKind: 'change', onWeek() {} });
  assert.doesNotMatch(narrowed, /data-ai-done-weeks=""/, 'a filter is History\'s run, as it was');
  const unread = renderComponent('frontend/src/features/ai/lists.tsx', 'AiLists', { ...base, weeks: null });
  assert.doesNotMatch(unread, /data-ai-done-weeks=""/, 'until the weeks are read, Done is as it was');

  // A week's page in place of the cards, under the same head.
  const page = renderComponent('frontend/src/features/ai/week-page.tsx', 'TabWeekPage', {
    week: weeks[0], lines: [], loading: false, failed: false, partial: false, onBack() {},
  });
  assert.match(page, /data-ai-week-page="/);
  assert.match(page, /data-ws-week-top=""/, 'the Workshop\'s week top');
  assert.ok(page.includes(message('messages:ai.weeks.back')), 'the way back names the tab');
  assert.ok(page.includes(message('project:weekPage.none')), 'an empty week says so');
});

test('the tab draws its week pages with the Workshop\'s pieces, and the addresses keep them', () => {
  const pages = read('frontend/src/features/dev-board/workshop/week-pages.tsx');
  assert.match(pages, /export function WeekTop\(/);
  assert.match(pages, /<WeekTop\s+week=\{week\}\s+back=\{t\('project:weekPage\.back'\)\}/, 'the Workshop\'s own page opens with it too');
  const page = read('frontend/src/features/ai/week-page.tsx');
  assert.match(page, /import \{ EarlierWeeks, WeekTop \} from '\.\.\/dev-board\/workshop\/week-pages';/);
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /<DoneWeeks\s+items=\{doneItems\}\s+narrowed=\{false\}\s+footer=\{null\}\s+weeks=\{pastWeeks\}/);
  assert.match(lists, /const byWeek = !narrowed && !doneAsked && !!weeks;/, 'a search, a filter or #homeroom-bot/history keeps History\'s run');
  assert.match(lists, /\{page \? page\(lines\) : \(/, 'a page in place of the cards');
  const index = read('frontend/src/features/ai/index.tsx');
  assert.match(index, /: weekOpen != null \? weekAddress\(weekOpen\)\s+: weeksOpen \? WEEKS_ADDRESS/, 'the column keeps the page\'s address');
  assert.match(index, /lines=\{lines\.weekLines\}/, 'a week\'s rows are drawn as History\'s');
  const lines = read('frontend/src/features/ai/lines.ts');
  assert.match(lines, /const historyLines = kept\(\(history\?\.rows \|\| \[\]\)\.filter\(\(row\) => shows\(row\.app\)\)\.map\(historyLine\)\);/);
  assert.match(lines, /const weekLines = kept\(\(week \|\| \[\]\)\.filter\(/);
  assert.match(read('public/css/app.css'), /html:root :is\(#dev-board-list, #ai-screen\) \.board-done-weeks \{/);
});
