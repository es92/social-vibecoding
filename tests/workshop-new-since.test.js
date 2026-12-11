'use strict';

// 1 Dec 2026: the Workshop's List marks what is new since your last visit to
// THAT project's list, as the Homeroom bot tab marks its own: a dot on each
// new row, the new rows first, and the count on each card's tag, drawn by
// the tab's own code. 10 Dec 2026: this list says when the visit was in
// that tag ("2 new since 9:40") and draws no line under the new rows; the
// tab keeps its accent line (tests/ai-new-since.test.js).
// frontend/src/features/dev-board/list/visit-marks.ts (the rules),
// board-list.tsx (the wiring), ../../ai/use-visit.ts (the visit, `app`);
// the server half is tests/ai-visits-postgres.test.js (scopes) and the demo
// answer below.
//
// What this pins:
//   1. What is new: a row that arrived in its band, one that moved between
//      Waiting on someone and In progress or along them, one with unread
//      messages; in Done, only what went live after the last visit. A first
//      visit marks nothing but unread rows' dots.
//   2. The record a visit leaves: the list's own rows, then the tab's
//      identities (for Only your work), never a key twice.
//   3. The list as wired: one visit per project, open while the list is on
//      screen, every band drawn with the tab's line and count, the cards'
//      tags, a row's own mark cleared when it is opened.
//   4. Staging's ?demo=1 answer for a project's list: what the page holds
//      less its first rows, so the shots show the marks.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const MARKS = 'frontend/src/features/dev-board/list/visit-marks.ts';
const LIST = 'frontend/src/features/dev-board/list/board-list.tsx';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const SINCE = '2026-12-01T09:40:00Z';
const visitOf = (seen) => ({ since: SINCE, seen: { needs: {}, busy: {}, done: {}, ...seen } });
const line = (key, extra = {}) => ({ key, title: key, right: '', tooltip: key, why: null, owe: false, open: () => {}, ...extra });

test('what is new since your last visit to this list: arrived, moved, unread; nothing on a first visit', () => {
  const m = loadTsx(MARKS);
  const visit = visitOf({
    needs: { 'need:proposal:4': '' },
    busy: { 'issue:9': 'backlog', 'proposal:7': 'making' },
    done: { 'merged:3': '' },
  });
  // Needs you: there before, or not.
  assert.equal(m.arrived(visit, 'needs', 'need:proposal:4'), false);
  assert.equal(m.arrived(visit, 'needs', 'issue:12'), true);
  // The middle bands: by where a row stands, so a move is news.
  assert.equal(m.arrived(visit, 'busy', 'issue:9', 'backlog'), false);
  assert.equal(m.arrived(visit, 'busy', 'issue:9', 'others'), true, 'not started, now waiting on an answer');
  assert.equal(m.arrived(visit, 'busy', 'proposal:7', 'review'), true, 'made, now up for approval');
  assert.equal(m.arrived(visit, 'busy', 'issue:44', 'others'), true);
  // Done: only what went live after the visit ended; older rows were never all in view.
  const since = Date.parse(SINCE);
  assert.equal(m.arrived(visit, 'done', 'merged:3', '', since + 1), false);
  assert.equal(m.arrived(visit, 'done', 'merged:5', '', since + 60000), true);
  assert.equal(m.arrived(visit, 'done', 'merged:6', '', since - 60000), false);
  assert.equal(m.arrived(visit, 'done', 'merged:8', '', null), false);
  // A row's mark: arrived, or unread messages; a first visit marks nothing.
  assert.equal(m.marked(line('issue:12'), visit, 'needs').isNew, true);
  assert.equal(m.marked(line('need:proposal:4', { fresh: true }), visit, 'needs').isNew, true, 'unread is new');
  assert.equal(m.marked(line('need:proposal:4'), visit, 'needs').isNew, false);
  assert.equal(m.marked(line('issue:12', { fresh: true }), null, 'needs').isNew, false, 'a first visit draws no mark (the unread dot is the row\'s own)');
  const same = line('need:proposal:4', { isNew: false });
  assert.equal(m.marked(same, visit, 'needs'), same, 'an unchanged row is the same row');
});

test('the record a visit leaves: the list\'s own rows, then the tab\'s identities, each once', () => {
  const m = loadTsx(MARKS);
  const seen = m.listSeen({
    needs: [line('need:proposal:4'), line('issue:12')],
    busy: [[line('issue:44'), 'others'], [line('issue:9'), 'backlog'], [line('proposal:7'), 'making']],
    done: [line('merged:3')],
  }, { needs: { 'need:proposal:4': 'x', 'thread:20': '' }, busy: { 'thread:21': 'next:building' }, done: { 'root:5': '' } });
  assert.deepEqual(Object.keys(seen.needs), ['need:proposal:4', 'issue:12', 'thread:20'], 'the list\'s rows first, for the demo answer');
  assert.equal(seen.needs['need:proposal:4'], '', 'the list\'s own entry wins');
  assert.deepEqual(seen.busy, { 'issue:44': 'others', 'issue:9': 'backlog', 'proposal:7': 'making', 'thread:21': 'next:building' });
  assert.deepEqual(seen.done, { 'merged:3': '', 'root:5': '' });
  // The server keeps it as the tab's record is kept.
  const { parseSeen } = require('../src/services/ai-visits');
  assert.deepEqual(parseSeen(seen), seen);
  assert.deepEqual(m.listSeen({ needs: [], busy: [], done: [] }), { needs: {}, busy: {}, done: {} });
});

test('the list as wired: a visit per project while it is on screen, the tab\'s marks in every band and card', () => {
  const list = read(LIST);
  // One visit per project, by the tab's own hook, open while the list is on screen.
  assert.match(list, /const visitReady = !loading && desk\.settled && v\.slug === slug;/, 'the record waits for THIS project\'s board');
  assert.match(list, /const lastVisit = useListVisit\(\{ visible: shown && signedIn, session, ready: visitReady, seen: record, demo: demoQs\(\), app: slug \}\);/);
  assert.match(list, /noteOpened\(entry\[0\], entry\[1\], entry\[2\], demoQs\(\), slug\);/);
  const ws = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(ws, /<BoardList\s+slug=\{slug \|\| ''\}[\s\S]*?shown=\{listOnScreen\}/, 'the list is on screen while the project\'s page is');
  assert.match(ws, /const listOnScreen = pageShown && screen === 'app-view';/, 'and leaves when the person goes to another screen');
  // Every band: new first, the tab's line, its count.
  for (const band of ['needsMarked', 'othersMarked', 'movingMarked']) assert.match(list, new RegExp(`const ${band} = newFirst\\(`));
  // The cards: their line and tags are the shared cards' (1 Dec 2026, one
  // task list, task-cards.tsx), and Done's runs through its weeks. (The old
  // Workshop's four bands went on 9 Dec 2026.)
  // 10 Dec 2026: when the visit was is said in each card's tag, and no line
  // is drawn for it: not under a card's new rows, not under Done's.
  assert.equal((list.match(/since=\{newSince\}/g) || []).length, 1, 'the cards are told when the visit was; Done\'s weeks are not');
  const shared = read('frontend/src/features/dev-board/list/task-cards.tsx');
  // 11 Dec 2026: both lists are quiet (the card form went), so neither hands its rows a time.
  // 11 Dec 2026: and the half-open tray's one row, the thread open beside the list (list-tray.tsx HALF OPEN).
  assert.equal((shared.match(/<BandRows /g) || []).length, 4, 'each open card\'s rows, and the half-open tray\'s one row');
  assert.doesNotMatch(shared, /<BandRows [^>]*since=/, 'the rows are handed no time, so they draw no line');
  assert.match(shared, /const fresh = newCount\(lines\);/);
  assert.match(shared, /const freshWords = since\s+\? tp\('project:boardList\.card\.freshSince', \{ count: fresh, time: since \}\)\s+: tp\('project:boardList\.card\.fresh', \{ count: fresh \}\);/, 'the tag says how many and since when');
  assert.match(shared, /badge=\{settled && fresh \? \{ text: freshWords, state: 'needs' \} : null\}/, 'the cards\' tags');
  assert.equal(message('project:boardList.card.freshSince', { count: 2, time: '9:40 AM' }), '2 new since 9:40 AM');
  assert.equal(message('project:boardList.card.fresh', { count: 2 }), '2 new', 'the tab\'s cards, and a list with no visit to name');
  // Opening a row clears its own mark at once: the record learns it, and its unread dot goes.
  assert.match(list, /setCleared\(\(had\) => \(had\.has\(line\.key\) \? had : new Set\(\[\.\.\.had, line\.key\]\)\)\);\s+seeOpened\(\[band, line\.key, as\]\);\s+open\(\);/);
  assert.match(list, /if \(cleared\.has\(line\.key\)\) return \{ \.\.\.line, fresh: false, isNew: false \};/);
  assert.doesNotMatch(list, /they measure a visit to the tab, which this page is not/);
  const weeks = read('frontend/src/features/dev-board/list/done-weeks.tsx');
  assert.match(weeks, /const lines = newFirst\(rowsNow\.lines\);/);
  assert.match(weeks, /<BandRows lines=\{drawn\} first=\{Infinity\} lift=\{false\} since=\{since\} \/>/);
  // The tab's own visits are unchanged: no place named.
  const index = read('frontend/src/features/ai/index.tsx');
  assert.match(index, /useListVisit\(\{ visible, session, ready: !!work && !!needs, seen: listSeen, demo: demoQuery\(\) \}\)/);
});

test('staging ?demo=1 for a project\'s list: what the page holds less its first rows, so the shots show the marks', () => {
  const { demoWorkshopVisit } = require('../src/services/ai-visits');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const seen = {
    needs: { 'need:proposal:4': '', 'issue:12': '', 'thread:20': '' },
    busy: { 'issue:44': 'others', 'issue:45': 'others', 'issue:9': 'backlog', 'issue:10': 'backlog', 'proposal:7': 'making', 'proposal:8': 'review' },
    done: { 'merged:3': '', 'merged:2': '' },
  };
  const answer = demoWorkshopVisit(seen, now);
  assert.equal(answer.since, '2026-12-01T10:50:00.000Z', 'a last visit 70 minutes ago');
  assert.deepEqual(answer.seen.needs, { 'thread:20': '' }, 'its first two rows of Needs you arrived since');
  assert.deepEqual(answer.seen.busy, { 'issue:45': 'others', 'issue:10': 'backlog' }, 'the first row of each standing arrived since');
  assert.deepEqual(answer.seen.done, { 'merged:2': '' });
  assert.deepEqual(demoWorkshopVisit(null, now), { visit: 'staging-demo-workshop', since: null, seen: null }, 'a list not read yet is a first visit');
  assert.equal(demoWorkshopVisit({ needs: { 'bad key': '' } }, now).seen, null, 'what the page sends is cleaned as any record is');
  const routes = read('src/routes/ai-work.js');
  assert.match(routes, /if \(IS_STAGING && req\.query\.demo === '1' && place\.appId\) \{\s+return res\.json\(aiVisits\.demoWorkshopVisit\(\(req\.body \|\| \{\}\)\.seen\)\);/);
  const hook = read('frontend/src/features/ai/use-visit.ts');
  assert.match(hook, /const demoWaits = !!demo && !!app && !ready;/, 'a demo list opens once it is read, with what it holds');
  assert.match(hook, /if \(demo && place && held\.current\?\.app === place\) fields\.seen = held\.current\.seen;/);
});
