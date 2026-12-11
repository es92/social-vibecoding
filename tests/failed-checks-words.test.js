'use strict';

// A change whose checks did not pass says what happened, in one voice,
// everywhere its status is worded (11 Dec 2026, PR 7721's page).
//
// Nothing is stored for "its preview didn't start" or "its tests failed":
// the server keeps such a change Checking, with the line that its tests fail
// (src/services/work-state.js promotedChange). PR 7721's page then said, all
// at once: "Checking" with a spinner in its timeline; a red cross titled
// "Checking" over "Its tests are running. Then the before and after
// screenshots are taken, and it goes up for a vote."; and under that, "The
// preview didn't start · You haven't voted · Database provisioner login does
// not match its required privileges".
//
// Its Testing card already told the failures apart (AppView._changeTestingView
// `failure`), so the page words the change from it
// (frontend/src/features/dev-board/topic/card-model.ts failedChecks):
//   1. the title and the timeline's last step say what happened ("Preview
//      didn't start", "Tests failed"), with the failed mark and no spin;
//   2. the sentence says what to do next, by the button the viewer has, and
//      only what happened to one who has none;
//   3. the failure's own account (the server's error) stays in the layer See
//      what failed opens, and the line under the sentence keeps short facts;
//   4. Vote, Retry preview and See what failed stay.
// A change still running its checks, and one Homeroom bot is fixing, read as
// they did.
//
// Run with: node --test tests/failed-checks-words.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { withWords } = require('./lib/work-words');
const { message } = require('./lib/platform-i18n');

const TOPIC = 'frontend/src/features/dev-board/topic';
const card = loadTsx(`${TOPIC}/card-model.ts`);
const status = loadTsx(`${TOPIC}/status-card-model.ts`);
const rail = loadTsx(`${TOPIC}/rail-model.ts`);

const say = (p) => (p == null ? null : typeof p === 'string' ? p : message(p.id, p.values));
const ids = (v) => v.actions.map((a) => `${a.primary ? '*' : ''}${a.id}`);
const member = { signedIn: true, member: true };

// The change's own row as the server stores and words it.
const failingRow = (failing = null) => withWords({ stage: 'checking', line: { code: 'checks_failing', ...(failing ? { failing } : {}) } });
const runningRow = () => withWords({ stage: 'checking', line: { code: 'checks_running', minutes: 6 } });

// The Testing card, as AppView._changeTestingView draws each failure.
const testing = {
  preview: { name: 'Testing', figure: 'The preview didn’t start', tone: 'bad', done: false, note: ['Database provisioner login does not match its required privileges'], actions: [{ key: 'retry-preview' }], details: true, failure: 'preview' },
  tests: { name: 'Testing', figure: 'Found a problem', tone: 'bad', done: false, note: ['2 of this change’s checks failed on its preview.'], actions: [{ key: 'recheck' }], details: true, failure: 'tests', authorNote: 'maya made this change and needs to fix this before it can go live.' },
  run: { name: 'Testing', figure: 'Couldn’t finish', tone: 'bad', done: false, note: ['connect ECONNREFUSED 10.0.0.4:5432'], actions: [{ key: 'recheck' }], details: true, failure: 'run' },
};
const votes = {
  name: 'Votes', figure: 'Needs 1 more yes', tone: 'ask', done: false, note: ['Any of the 5 members can vote yes.'],
  facts: [{ key: 'tally', text: '1 yes · 3 waiting' }, { key: 'mine', text: 'You haven’t voted.', ask: true }],
};
const pill = { tier: 2, key: 'work_checking', label: 'Checking', tone: 'blocked', yes: 1, no: 0, majority: 2, advisory: 0, lock: false, title: 'Tests are failing' };

const cardView = (over = {}) => status.statusView({
  kind: 'change', row: failingRow(), phase: 'failed', fix: 'waiting', failure: 'preview',
  viewer: member, can: { approve: true, askChanges: false, rerun: true, seeFailed: true }, ...over,
});

test('which failure a change is said by: its Testing card, its failed phase, and a row that does not say more', () => {
  const { failedChecks, checksFailure } = card;
  const on = (over = {}) => failedChecks({ phase: 'failed', failure: 'preview', fix: 'waiting', row: failingRow(), ...over });
  assert.equal(on(), 'preview');
  assert.equal(on({ failure: 'tests' }), 'tests');
  assert.equal(on({ failure: 'run' }), 'run');
  assert.equal(on({ row: null }), 'preview', 'with no row stored, the Testing card says it');
  assert.equal(on({ row: withWords({ stage: 'checking', line: { code: 'bot_fix_failed' } }), failure: 'tests' }), 'tests', 'any line that says its tests fail');
  // A preview that never started is not running anything, whatever the row
  // says is still to come; a failing verdict the row reads as checks still to
  // come (it is about an older version) is not this one's failure.
  assert.equal(on({ row: runningRow() }), 'preview');
  assert.equal(on({ row: runningRow(), failure: 'tests' }), null);
  assert.equal(on({ row: withWords({ stage: 'checking' }), failure: 'run' }), null);
  // Homeroom or its bot is at it: their words stand.
  for (const code of ['syncing', 'sync_wait', 'fixing_check', 'shots']) {
    assert.equal(on({ row: withWords({ stage: 'checking', line: { code } }) }), null, code);
  }
  assert.equal(on({ fix: 'fixing' }), null, 'Homeroom bot is fixing it');
  assert.equal(on({ fix: 'stopped' }), null, 'Homeroom bot stopped: Stopped keeps its words');
  assert.equal(on({ row: withWords({ stage: 'building', line: { code: 'fixing' } }) }), null, 'a fix is being built');
  assert.equal(on({ row: withWords({ stage: 'stopped', reason: 'fix_stopped' }) }), null);
  assert.equal(on({ phase: 'testing' }), null, 'checks still running');
  assert.equal(on({ phase: 'vote' }), null);
  assert.equal(on({ failure: null }), null, 'a Testing card that does not say which');
  assert.equal(on({ failure: 'broken' }), null, 'the screenshots found it broken: not a failure of its checks');
  assert.equal(checksFailure(testing.preview), 'preview');
  assert.equal(checksFailure({ failure: 'nope' }), null);
  assert.equal(checksFailure(null), null);
});

test('the words: what happened, then what to press, by the button the viewer has', () => {
  const { failedTitle, failedSentence } = card;
  assert.equal(say(failedTitle('preview')), 'Preview didn\'t start');
  assert.equal(say(failedTitle('tests')), 'Tests failed');
  assert.equal(say(failedTitle('run')), 'Tests couldn\'t finish');
  const s = (failure, opts) => say(failedSentence(failure, opts));
  assert.equal(s('preview', { next: 'rerun' }), 'Its tests couldn\'t run, so it can\'t merge yet. Retry the preview to run them.');
  assert.equal(s('preview'), 'Its tests couldn\'t run, so it can\'t merge yet.', 'no button: what happened, and nothing to press');
  assert.equal(s('run', { next: 'rerun' }), 'Its tests couldn\'t finish, so it can\'t merge yet. Re-run the checks to try again.');
  assert.equal(s('run'), 'Its tests couldn\'t finish, so it can\'t merge yet.');
  assert.equal(s('tests', { next: 'fix', count: 2 }), '2 tests failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix them.');
  assert.equal(s('tests', { next: 'fix', count: 1 }), '1 test failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix it.');
  assert.equal(s('tests', { next: 'fix' }), 'Its tests failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix them.');
  assert.equal(s('tests', { next: 'rerun', count: 3 }), '3 tests failed, so it can\'t merge yet. Re-run the checks to test it again.');
  assert.equal(s('tests', { next: 'rerun' }), 'Its tests failed, so it can\'t merge yet. Re-run the checks to test it again.');
  assert.equal(s('tests', { count: 1 }), '1 test failed, so it can\'t merge yet. It is tested again when a new version arrives.');
  assert.equal(s('tests'), 'Its tests failed, so it can\'t merge yet. It is tested again when a new version arrives.');
  assert.equal(s('preview', { count: 4, next: 'rerun' }), 'Its tests couldn\'t run, so it can\'t merge yet. Retry the preview to run them.', 'no count where no test ran');
  for (const failure of ['preview', 'tests', 'run']) {
    for (const next of [null, 'rerun', 'fix']) {
      for (const count of [null, 1, 2]) assert.doesNotMatch(s(failure, { next, count }), /running|Checking/, `${failure} ${next} ${count}`);
    }
  }
});

test('the status card: PR 7721\'s page reads "Preview didn\'t start", with what to press and its buttons', () => {
  const v = cardView({ myVote: null, detail: 'You haven’t voted' });
  assert.equal(v.key, 'waitingFix');
  assert.equal(v.icon, 'failed', 'the red cross');
  assert.equal(v.failed, true, 'the red step');
  assert.equal(say(v.title), 'Preview didn\'t start');
  assert.equal(v.fact, null);
  assert.equal(say(v.sentence), 'Its tests couldn\'t run, so it can\'t merge yet. Retry the preview to run them.');
  assert.deepEqual(ids(v), ['approve', 'rerun', 'seeFailed'], 'Vote, Retry preview and See what failed stay');

  const { StatusCard } = loadTsx(`${TOPIC}/status-card.tsx`);
  const buttons = { approve: { label: 'Vote' }, rerun: { label: 'Retry preview' }, seeFailed: { label: 'See what failed' } };
  const html = renderToHtml(createElement(StatusCard, { view: v, buttons }));
  const text = html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, '\'');
  assert.match(text, /\|Preview didn't start\|Its tests couldn't run, so it can't merge yet\. Retry the preview to run them\.\|You haven’t voted\|/);
  assert.match(text, /\|Vote\|Retry preview\|See what failed\|$/);
  assert.match(html, /data-status-icon="failed"/);
  assert.doesNotMatch(html, /Checking|Its tests are running|provisioner/);

  // On a request's page with one change, the request's row and the change's phase.
  const request = status.statusView({
    kind: 'request', row: failingRow(), phase: 'failed', fix: 'waiting', failure: 'preview', changes: [{ state: 'review' }],
    viewer: member, can: { approve: true, rerun: true, seeFailed: true },
  });
  assert.equal(say(request.title), 'Preview didn\'t start');
  assert.equal(say(request.sentence), 'Its tests couldn\'t run, so it can\'t merge yet. Retry the preview to run them.');
  // A row that says only that its checks are still to come is no failure of
  // its tests, but a preview that never started runs nothing.
  const ran = cardView({ row: runningRow() });
  assert.equal(ran.key, 'waitingFix');
  assert.equal(ran.icon, 'failed');
  assert.equal(say(ran.title), 'Preview didn\'t start');
});

test('a viewer with no Retry or Fix is told what happened, never to press a button they do not have', () => {
  const outsider = cardView({ viewer: { signedIn: true, member: false }, can: { approve: true, rerun: true, seeFailed: true, join: true } });
  assert.ok(!ids(outsider).includes('rerun'), 'a non-member does not get the re-run');
  assert.equal(say(outsider.sentence), 'Its tests couldn\'t run, so it can\'t merge yet.');
  const visitor = cardView({ viewer: { signedIn: false, member: null } });
  assert.deepEqual(ids(visitor), []);
  assert.equal(say(visitor.title), 'Preview didn\'t start');
  assert.equal(say(visitor.sentence), 'Its tests couldn\'t run, so it can\'t merge yet.');
  const readOnly = cardView({ can: { approve: true, seeFailed: true } });
  assert.equal(say(readOnly.sentence), 'Its tests couldn\'t run, so it can\'t merge yet.');
  const tests = cardView({ failure: 'tests', row: failingRow(2), can: { approve: true, seeFailed: true } });
  assert.equal(say(tests.sentence), '2 tests failed, so it can\'t merge yet. It is tested again when a new version arrives.');
});

test('failed tests: counted where the row counts them, Fix it for its author, else the re-run', () => {
  const own = cardView({ failure: 'tests', row: failingRow(2), can: { fix: true, approve: true, seeFailed: true } });
  assert.equal(say(own.title), 'Tests failed');
  assert.equal(own.fact, null, 'the count is the sentence\'s, said once');
  assert.equal(say(own.sentence), '2 tests failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix them.');
  assert.equal(ids(own)[0], '*fix', 'Fix it is still its main button');
  const other = cardView({ failure: 'tests', row: failingRow(1), can: { rerun: true, approve: true, seeFailed: true } });
  assert.equal(say(other.sentence), '1 test failed, so it can\'t merge yet. Re-run the checks to test it again.');
  const unknown = cardView({ failure: 'tests', row: failingRow(), can: { rerun: true, seeFailed: true } });
  assert.equal(say(unknown.sentence), 'Its tests failed, so it can\'t merge yet. Re-run the checks to test it again.');
  // With no row stored, the change's phase and its Testing card say it.
  const bare = cardView({ failure: 'tests', row: null, can: { fix: true, seeFailed: true } });
  assert.equal(say(bare.title), 'Tests failed');
  assert.equal(say(bare.sentence), 'Its tests failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix them.');
  // A row that says more than that its tests fail keeps that beside the title.
  const gaveUp = cardView({ failure: 'tests', row: withWords({ stage: 'checking', line: { code: 'bot_fix_failed' } }), can: { seeFailed: true } });
  assert.equal(say(gaveUp.title), 'Tests failed');
  assert.equal(say(gaveUp.fact), 'Homeroom bot couldn\'t fix it');
  const broke = cardView({ failure: 'run', can: { rerun: true, seeFailed: true } });
  assert.equal(say(broke.title), 'Tests couldn\'t finish');
  assert.equal(say(broke.sentence), 'Its tests couldn\'t finish, so it can\'t merge yet. Re-run the checks to try again.');
});

test('checks still running, and a fix Homeroom bot is making, read exactly as before', () => {
  // The same input with and without a failure says the same: the rule is
  // keyed on the failed phase alone.
  const running = { kind: 'change', row: runningRow(), phase: 'testing', fix: 'waiting', viewer: member, can: { approve: true, seeChecks: true } };
  const before = status.statusView(running);
  const after = status.statusView({ ...running, failure: 'preview' });
  assert.deepEqual(JSON.parse(JSON.stringify(after)), JSON.parse(JSON.stringify(before)));
  assert.equal(after.key, 'checking');
  assert.equal(after.icon, 'working');
  assert.equal(say(after.title), 'Checking');
  assert.equal(say(after.fact), 'About 6 min left');
  assert.equal(say(after.sentence), message('project:topic.rail.note.checking'), 'its tests are running: they are');

  const fixing = { kind: 'change', row: withWords({ stage: 'checking', line: { code: 'fixing_check' } }), phase: 'failed', fix: 'fixing', viewer: member, can: { seeFailed: true } };
  assert.deepEqual(JSON.parse(JSON.stringify(status.statusView({ ...fixing, failure: 'tests' }))), JSON.parse(JSON.stringify(status.statusView(fixing))));
  assert.equal(status.statusView({ ...fixing, failure: 'tests' }).key, 'fixing');
  const building = { kind: 'request', row: withWords({ stage: 'building', line: { code: 'fixing' } }), phase: 'failed', fix: 'fixing', viewer: member, can: {} };
  assert.deepEqual(JSON.parse(JSON.stringify(status.statusView({ ...building, failure: 'tests' }))), JSON.parse(JSON.stringify(status.statusView(building))));
  const stopped = { kind: 'request', row: withWords({ stage: 'stopped', reason: 'fix_stopped' }), phase: 'failed', fix: 'stopped', viewer: member, can: { tryAgain: true } };
  assert.deepEqual(JSON.parse(JSON.stringify(status.statusView({ ...stopped, failure: 'tests' }))), JSON.parse(JSON.stringify(status.statusView(stopped))));
  assert.equal(say(status.statusView({ ...stopped, failure: 'tests' }).title), 'Stopped: its tests still fail');
});

test('a row whose tests fail never says they are running, even where the page does not know how they failed', () => {
  // A request's page with several changes has no Testing card to ask: its
  // card keeps the row's word, under a sentence that is true of both.
  const v = status.statusView({ kind: 'request', row: failingRow(), viewer: member, can: {} });
  assert.equal(v.icon, 'failed');
  assert.equal(say(v.sentence), message('project:topic.rail.note.waitingFix'));
  assert.notEqual(say(v.sentence), message('project:topic.rail.note.checking'));
  const steps = rail.requestRail({
    asker: 'maya', askedAt: '2026-12-10T09:00:00Z', specs: [], changes: [], standing: failingRow(2),
  });
  const now = steps[steps.length - 1];
  assert.equal(now.icon, 'failed');
  assert.equal(now.tone, 'bad');
  assert.equal(now.busy, false, 'not drawn as running');
});

test('the detail line keeps the vote\'s facts; the server\'s error and the title are not said again', () => {
  const { panelDetail } = loadTsx(`${TOPIC}/change-head.tsx`);
  const v = { votes, testing: testing.preview, merge: null, work: failingRow() };
  assert.equal(panelDetail(v, 'failed'), '1 yes · 3 waiting · You haven’t voted');
  assert.equal(panelDetail(v, 'failed', { myVote: 'yes' }), '1 yes · 3 waiting', 'a vote cast is the card\'s own sentence');
  // Failed tests: who has to fix them, in the Testing card's own words.
  assert.equal(panelDetail({ ...v, testing: testing.tests }, 'failed'), '1 yes · 3 waiting · You haven’t voted · maya made this change and needs to fix this before it can go live.');
  assert.equal(panelDetail({ ...v, testing: testing.run }, 'failed'), '1 yes · 3 waiting · You haven’t voted');
  // A request's page words its card from the request's row (leadRow).
  assert.equal(panelDetail({ ...v, work: runningRow(), testing: testing.tests }, 'failed', { row: failingRow() }),
    '1 yes · 3 waiting · You haven’t voted · maya made this change and needs to fix this before it can go live.');
  // Where the card keeps its old words (the bot is fixing it), its line does too.
  const fixing = { ...v, testing: { ...testing.tests, botFix: 'fixing' } };
  assert.match(panelDetail(fixing, 'failed'), /^Found a problem · 1 yes · 3 waiting · You haven’t voted · 2 of this change’s checks failed on its preview\.$/);
});

test('the timeline ends on what happened, with the failed mark, and never spins', () => {
  const gate = (over = {}) => ({ name: 'Votes', figure: '', tone: 'muted', done: false, note: [], ...over });
  const input = {
    id: 7721, author: 'maya', at: '2026-12-11T10:00:00Z', plan: null,
    status: { key: 'needs_vote', label: 'Vote · 1/2', yes: 1, majority: 2 },
    votes: gate({ figure: 'Needs 1 more yes', tone: 'ask' }),
    testing: testing.preview, work: failingRow(),
  };
  const preview = rail.changeRail(input);
  assert.deepEqual(preview.map((s) => say(s.title)), ['Built', 'Preview didn\'t start'], 'no "Tests failed" for tests that never ran, no "Checking"');
  const now = preview[preview.length - 1];
  assert.equal(now.now, true);
  assert.equal(now.icon, 'failed');
  assert.equal(now.tone, 'bad');
  assert.equal(now.busy, false);
  assert.equal(say(now.note), 'Its tests couldn\'t run, so it can\'t merge yet.');
  assert.equal(say(now.link.label), 'See what failed');
  assert.deepEqual(JSON.parse(JSON.stringify(now.link.open)), { kind: 'checks', changeId: 7721 });

  const tests = rail.changeRail({ ...input, testing: testing.tests, work: failingRow(3) });
  assert.deepEqual(tests.map((s) => say(s.title)), ['Built', 'Tests failed']);
  assert.equal(say(tests[1].note), '3 tests failed, so it can\'t merge yet. It is tested again when a new version arrives.');
  const named = rail.changeRail({ ...input, testing: testing.tests, work: failingRow(3), fixNote: testing.tests.authorNote });
  assert.equal(say(named[1].note), testing.tests.authorNote, 'who has to fix them, where the Testing card names them');
  assert.deepEqual(rail.changeRail({ ...input, testing: testing.run }).map((s) => say(s.title)), ['Built', 'Tests couldn\'t finish']);
  assert.deepEqual(rail.changeRail({ ...input, work: null }).map((s) => say(s.title)), ['Built', 'Preview didn\'t start'], 'with no row stored');

  // A request's page with one change ends on the same step.
  const page = rail.requestRail({
    asker: 'maya', askedAt: '2026-12-10T09:00:00Z', specs: [], changes: [], standing: failingRow(), lead: input,
  });
  assert.deepEqual(page.map((s) => say(s.title)), ['Asked', 'Built', 'Preview didn\'t start']);

  // Unchanged: tests running, and Homeroom bot fixing them.
  const running = rail.changeRail({ ...input, testing: gate({ name: 'Testing', figure: 'about 6 min left' }), work: runningRow() });
  assert.deepEqual(running.map((s) => say(s.title)), ['Built', 'Checking']);
  assert.equal(running[1].busy, true);
  const fixing = rail.changeRail({ ...input, testing: { ...testing.tests, botFix: 'fixing' }, work: null });
  assert.deepEqual(fixing.map((s) => say(s.title)), ['Built', 'Tests failed', 'Fixing']);
  assert.equal(fixing[2].busy, true);
});

test('the foot says it in the same words, with nothing of the server\'s error', () => {
  const input = {
    status: { key: 'needs_vote', label: 'Vote · 1/2', yes: 1, majority: 2 },
    votes, testing: testing.preview, merge: null, work: failingRow(),
  };
  const foot = card.changeFoot(input);
  assert.equal(foot.key, 'failed');
  assert.equal(foot.tone, 'bad');
  assert.equal(say(foot.title), 'Preview didn\'t start');
  assert.equal(say(foot.say), 'Its tests couldn\'t run, so it can\'t merge yet. Retry the preview to run them.');
  assert.deepEqual(foot.facts, []);
  assert.deepEqual(foot.sub, [], 'the error is the layer\'s');
  const fix = card.changeFoot({ ...input, testing: { ...testing.tests, fix: { changeId: 1 } }, work: failingRow(2) });
  assert.equal(say(fix.title), 'Tests failed');
  assert.equal(say(fix.say), '2 tests failed, so it can\'t merge yet. Press Fix it to ask Homeroom bot to fix them.');
  assert.deepEqual(fix.sub, [testing.tests.authorNote]);
  const none = card.changeFoot({ ...input, testing: { ...testing.preview, actions: [] } });
  assert.equal(say(none.say), 'Its tests couldn\'t run, so it can\'t merge yet.');
  // Bot fixing: the stored row's words, as before.
  const fixing = card.changeFoot({ ...input, testing: { ...testing.tests, botFix: 'fixing' }, work: withWords({ stage: 'building', line: { code: 'fixing' } }) });
  assert.equal(fixing.say, undefined);
  assert.equal(say(fixing.title), 'Building');
});

test('the head\'s pill says what happened too, in place of the row\'s "Checking"', () => {
  const { headPill } = loadTsx(`${TOPIC}/change-head.tsx`);
  const status = { tier: 1, key: 'needs_vote', label: 'Vote · 1/2', tone: 'neutral', yes: 1, no: 0, majority: 2, advisory: 0, lock: false };
  const v = { pill, status, votes, testing: testing.preview, merge: null, work: failingRow() };
  const out = headPill(v);
  assert.equal(out.label, 'Preview didn\'t start');
  assert.equal(out.tone, 'blocked');
  assert.ok(!out.spinner);
  assert.equal(out.key, 'work_checking', 'the same key: only its words change');
  assert.equal(out.title, 'Tests are failing');
  assert.equal(headPill({ ...v, testing: testing.tests }).label, 'Tests failed');
  assert.deepEqual(headPill({ ...v, pill: null }), status, 'a vote\'s own pill stays as it was');
  assert.deepEqual(headPill({ ...v, testing: { ...testing.tests, botFix: 'fixing' } }), pill, 'a fix under way keeps the row\'s words');
  assert.deepEqual(headPill({ pill, status }), pill, 'a view without its gates');

  const { requestPill, threadLayout } = loadTsx(`${TOPIC}/thread-model.ts`);
  const layout = threadLayout(null, { type: 'request', id: 1 });
  const words = (id, values) => message(id, values);
  const plain = requestPill(layout, failingRow(), words, true, 'failed');
  assert.equal(plain.label, 'Checking');
  const said = requestPill(layout, failingRow(), words, true, 'failed', card.failedTitle('preview'));
  assert.deepEqual([said.key, said.label, said.tone, !!said.spinner], ['checking', 'Preview didn\'t start', 'blocked', false]);
  const ran = requestPill(layout, runningRow(), words, true, 'failed', card.failedTitle('preview'));
  assert.deepEqual([ran.label, ran.tone, !!ran.spinner], ['Preview didn\'t start', 'blocked', false], 'no spinner over a preview that never started');
});
