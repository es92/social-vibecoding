// 1 Dec 2026: the task lists stay current without a refresh.
//
// A vote on a change (yours, or somebody else's yes on yours) showed in the
// Homeroom bot tab's lists and the Workshop's List only after a reload. The
// shell already holds one events socket that pushes every such move
// (`vote_update`, `session_update`, `issue_update`, `work_state`, a checks
// verdict's `session_event`), so the fix keeps to it: no second connection,
// no polling. What this suite pins:
//
//   * the server: the vote route and a vote taken back push `vote_update`
//     naming the project, and a checks verdict reaches the project's viewers
//     naming it too (it named only its session, so a list of several
//     projects could not tell it was theirs);
//   * the client: the lists hear those, read again once per burst after a
//     short gather, only while the page is shown, once when the browser tab
//     comes back, and a vote you saved leaves Needs you at once;
//   * the Workshop's List (board-list.tsx) listens the same way, and its
//     read for a move goes past the 20-second kept copy that answered every
//     read before.
//
// Run with: node --test tests/live-lists.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const API = 'tests/fixtures/live-lists-api.ts';

// A window and a document as listenLive uses them: listeners, and whether
// the browser tab is hidden.
function fakeBrowser() {
  const win = new EventEmitter();
  win.addEventListener = (type, fn) => win.on(type, fn);
  win.removeEventListener = (type, fn) => win.off(type, fn);
  const doc = new EventEmitter();
  doc.visibilityState = 'visible';
  doc.addEventListener = (type, fn) => doc.on(type, fn);
  doc.removeEventListener = (type, fn) => doc.off(type, fn);
  return { win, doc };
}

// The stubs stay until the test's listening has stopped (`until`), which
// takes them down.
function withBrowser(t) {
  const { win, doc } = fakeBrowser();
  const had = { window: global.window, document: global.document };
  global.window = win;
  global.document = doc;
  const stops = [];
  t.after(() => {
    for (const stop of stops) stop();
    if (had.window === undefined) delete global.window; else global.window = had.window;
    if (had.document === undefined) delete global.document; else global.document = had.document;
  });
  return { win, doc, until: (stop) => { stops.push(stop); return stop; } };
}

test('a vote saved leaves Needs you: a change by its session, a decision by its id, nothing else', () => {
  const { withoutVoted } = loadTsx(API);
  const needs = [
    { kind: 'proposal', id: 4, title: 'Dark mode' },
    { kind: 'ballot', id: 5, title: 'Pick one' },
    { kind: 'governance', id: 4, title: 'Close #12' },
    { kind: 'question', id: 4, title: 'Which colour?' },
  ];
  const none = { sessions: new Set(), decisions: new Set() };
  assert.equal(withoutVoted(needs, none), needs, 'nothing answered: the same list');
  assert.equal(withoutVoted(null, { sessions: new Set([4]), decisions: new Set() }), null);
  assert.deepEqual(withoutVoted(needs, { sessions: new Set([4, 5]), decisions: new Set() }).map((n) => `${n.kind}:${n.id}`),
    ['governance:4', 'question:4'], 'a change vote answers that change and its ballot, not a decision or a question with the same id');
  assert.deepEqual(withoutVoted(needs, { sessions: new Set(), decisions: new Set([4]) }).map((n) => `${n.kind}:${n.id}`),
    ['proposal:4', 'ballot:5', 'question:4']);
  assert.equal(withoutVoted(needs, { sessions: new Set([99]), decisions: new Set() }), needs, 'an answer it does not hold: the same list');
});

test('only what was saved since the last look is new', () => {
  const { newlySavedVotes } = loadTsx('frontend/src/features/dev-board/card/cards-store.ts');
  const saved = { 9: { seq: 3, epoch: 2 }, 4: { seq: 1, epoch: null }, 'governance:4': { seq: 4, epoch: null } };
  const on = (after) => newlySavedVotes(saved, after).votes.map((v) => `${v.on}:${v.id}@${v.epoch}`);
  assert.deepEqual(on(0), ['change:4@null', 'change:9@2', 'decision:4@null'], 'oldest first, each by what it was on');
  assert.equal(newlySavedVotes(saved, 0).seq, 4);
  assert.deepEqual(on(1), ['change:9@2', 'decision:4@null']);
  assert.deepEqual(on(4), []);
  assert.equal(newlySavedVotes({}, 7).seq, 7);
});

test('a vote on a project the list shows reads the list again once, after the burst', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const { until } = withBrowser(t);
  const api = loadTsx(API, { cache: false });
  let reads = 0;
  const latest = { current: { reread: () => { reads += 1; }, showing: { projects: new Set(['garden']), botId: null } } };
  const stop = until(api.listenLive(latest));

  // Showing the page just read: a burst waits out the gap from that read.
  t.mock.timers.tick(api.GAP_MS * 2);
  // Another voter's yes: the tally, the change, and a notification arrive together.
  api.handleEvent({ type: 'vote_update', appSlug: 'garden', sessionId: 4, merged: false });
  api.handleEvent({ type: 'session_update', appSlug: 'garden', sessionId: 4, action: 'vote_update' });
  api.handleEvent({ type: 'vote_update', appSlug: 'garden', sessionId: 4, merged: false });
  assert.equal(reads, 0, 'not on the event itself');
  t.mock.timers.tick(api.GATHER_MS);
  assert.equal(reads, 1, 'one read for the burst');
  assert.ok(api.GATHER_MS <= 1000, 'read within about a second');

  // A project it does not show, and a checks run still going, read nothing.
  t.mock.timers.tick(api.GAP_MS * 2);
  api.handleEvent({ type: 'vote_update', appSlug: 'bread', sessionId: 8 });
  api.handleEvent({ type: 'session_event', event: 'checks_ready', checkState: 'pending', appSlug: 'garden', sessionId: 4 });
  t.mock.timers.tick(api.GAP_MS * 2);
  assert.equal(reads, 1);

  // A checks verdict on one of its changes does.
  api.handleEvent({ type: 'session_event', event: 'checks_ready', checkState: 'passed', appSlug: 'garden', sessionId: 4 });
  t.mock.timers.tick(api.GATHER_MS);
  assert.equal(reads, 2);

  // Stopped (the page went): nothing more.
  stop();
  t.mock.timers.tick(api.GAP_MS * 2);
  api.handleEvent({ type: 'vote_update', appSlug: 'garden', sessionId: 4 });
  t.mock.timers.tick(api.GAP_MS * 2);
  assert.equal(reads, 2);
});

test('nothing is read while the browser tab is hidden, and the read asked for then happens once it is back', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const { doc, until } = withBrowser(t);
  const api = loadTsx(API, { cache: false });
  let reads = 0;
  until(api.listenLive({ current: { reread: () => { reads += 1; }, showing: { projects: new Set(['garden']), botId: null } } }));
  t.mock.timers.tick(api.GAP_MS * 2);
  doc.visibilityState = 'hidden';
  api.handleEvent({ type: 'vote_update', appSlug: 'garden', sessionId: 4 });
  api.handleEvent({ type: 'issue_update', appSlug: 'garden', action: 'claimed' });
  t.mock.timers.tick(api.GAP_MS * 2);
  assert.equal(reads, 0);
  doc.visibilityState = 'visible';
  doc.emit('visibilitychange');
  t.mock.timers.tick(api.GATHER_MS);
  assert.equal(reads, 1, 'once on coming back');
  doc.emit('visibilitychange');
  t.mock.timers.tick(api.GAP_MS * 2);
  assert.equal(reads, 1, 'and only what was owed');
});

test('your own vote takes its row out at once, then reads; a vote taken back reads again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const { until } = withBrowser(t);
  const api = loadTsx(API, { cache: false });
  let reads = 0;
  const answered = [];
  until(api.listenLive({ current: {
    reread: () => { reads += 1; },
    showing: { projects: new Set(['garden']), botId: null },
    voted: (a) => answered.push({ sessions: [...a.sessions], decisions: [...a.decisions] }),
  } }));
  t.mock.timers.tick(api.GAP_MS * 2);

  api.publishVoteSaved(4, 'yes', 2);
  assert.deepEqual(answered, [{ sessions: [4], decisions: [] }], 'applied the moment it is saved, before any push or read');
  t.mock.timers.tick(api.GATHER_MS);
  assert.equal(reads, 1, 'and the read follows');

  api.publishVoteSaved(12, 'no', null, 'decision');
  assert.deepEqual(answered[1], { sessions: [], decisions: [12] });

  t.mock.timers.tick(api.GAP_MS * 2);
  api.publishVoteSaved(4, null, null);
  assert.deepEqual(answered[2], { sessions: [], decisions: [] }, 'a take-back answers nothing');
  t.mock.timers.tick(api.GATHER_MS);
  assert.equal(reads, 2, 'but its row comes back with the read');
});

test('the vote route and a vote taken back push the project\'s vote_update; nothing is polled', () => {
  const votes = read('src/routes/votes.js');
  const cast = votes.slice(votes.indexOf("router.post('/api/sessions/:id/vote'"), votes.indexOf("router.delete('/api/sessions/:id/vote'"));
  assert.match(cast, /pushVoteUpdate\(\{ sessionId: session\.id, appSlug: session\.app_slug, merged: false \}\);\s+log\.info\('votes', 'Vote cast'/,
    'a cast vote tells every viewer of the project, before the merge is asked for');
  assert.match(cast, /a\.slug as app_slug/, 'the session row carries the slug the push is scoped by');
  const back = votes.slice(votes.indexOf("router.delete('/api/sessions/:id/vote'"));
  assert.match(back.slice(0, 8000), /pushVoteUpdate\(\{ sessionId, appSlug: session\.app_slug, merged: false \}\);/,
    'a vote taken back too');
  // The lists hear both on the one events socket; no timer reads them.
  const live = read('frontend/src/features/ai/live.ts');
  assert.match(live, /const PROJECT_EVENTS: ReadonlySet<string> = new Set\(\['session_update', 'vote_update', 'issue_update', 'app_version_changed', 'work_state'\]\);/);
  assert.doesNotMatch(live, /setInterval|EventSource/);
});

test('the Workshop\'s List reads its lists again on the same pushes, past the kept copy', () => {
  const src = read('frontend/src/features/dev-board/list/board-list.tsx');
  assert.match(src, /const desk = useDeskLists\(slug, v, shown\);/, 'only while the list is on screen');
  assert.match(src, /useLiveLists\(\(\) => setMoved\(\(n\) => n \+ 1\), shown, showing, applyPush, applyVoted\);/);
  assert.match(src, /const showing = useMemo\(\(\) => \(\{ projects: new Set\(\[slug\]\), botId: null \}\), \[slug\]\);/, 'this project\'s pushes');
  assert.match(src, /const needs = withoutVoted\(now\.needs, answered\);/, 'your vote leaves Needs you at once');
  assert.match(src, /applyWorkState\(now\.work, now\.needs, push\)/, 'a work_state push is drawn in place');
  assert.match(src, /void readDesk\(Date\.now\(\), \{ fresh: past \}\)/);
  assert.match(src, /\}, \[slug, bump, again, moved\]\);/);
  const desk = read('frontend/src/features/ai/desk.ts');
  assert.match(desk, /const past = fresh \|\| freshNext;\s+freshNext = false;\s+if \(!past && kept && now - kept\.at < KEEP_MS\) return kept\.read;/, 'a read for a move (or a vote just saved) skips the kept copy');
  assert.match(desk, /const init = past \? FRESH : undefined;/, 'and the service worker\'s saved one');
  assert.match(desk, /json<AiWork>\(`\/api\/ai\/work\$\{qs\}`, init\)/);
});

test('a saved vote drops the desk\'s kept lists and makes the next read go fresh once (#7510)', async () => {
  // desk.ts subscribes to the saved-vote store, which holds a change's votes
  // and a group decision's alike (25 Dec 2026). A publish is newer than any
  // list the module kept, so the first read after it asks the server past the
  // kept copy and the service worker's saved one; the read after that may use
  // what it brought back.
  const listeners = () => {
    const set = new Set();
    return {
      get: () => ({}),
      set() {},
      subscribe(fn) { set.add(fn); return () => set.delete(fn); },
      emit() { for (const fn of [...set]) fn(); },
    };
  };
  const saved = listeners();
  const desk = loadTsx('frontend/src/features/ai/desk.ts', {
    cache: false,
    stubs: { '../dev-board/card/cards-store': { voteSavedStore: saved } },
  });
  const hadFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return { ok: true, json: async () => (String(url).startsWith('/api/ai/work') ? { items: [] } : { items: [] }) };
  };
  try {
    await desk.readDesk(1000);
    assert.equal(calls.length, 2, 'both lists are read');
    assert.ok(calls.every((c) => c.init && c.init.cache === undefined), 'the first read may take the worker\'s copy');

    await desk.readDesk(2000);
    assert.equal(calls.length, 2, 'inside KEEP_MS the kept copy answers');

    saved.emit();
    await desk.readDesk(3000);
    assert.equal(calls.length, 4, 'the read after a saved vote skips the kept copy');
    assert.ok(calls.slice(2).every((c) => c.init && c.init.cache === 'no-cache'), 'and asks past the worker\'s saved copy');

    await desk.readDesk(4000);
    assert.equal(calls.length, 4, 'the fresh read is one-shot: what it brought back is kept again');

    saved.emit();
    await desk.readDesk(5000);
    assert.equal(calls.length, 6, 'and the next saved vote forgets them again');
  } finally {
    if (hadFetch === undefined) delete global.fetch; else global.fetch = hadFetch;
  }
});
