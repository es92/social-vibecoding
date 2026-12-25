'use strict';

// THE STATUS CARD OVER THE REPLY BOX (10 Dec 2026). A request's page and a
// change's own page said where the thread stands in up to four places, two of
// them bold lines with nothing under them. Now one card says it, the last
// thing in the thread over the reply box, and the head's shortcut takes a
// reader who scrolled away back to its main button.
//
// What this pins, without a browser and without a database:
//   1. The model (frontend/src/features/dev-board/topic/status-card-model.ts),
//      a pure function: the state a row and a change's phase put it in, its
//      icon, its words, its short fact and one sentence, its five steps, and
//      its buttons with the one expected of the viewer first, for members,
//      non-members (Join in place of what takes part) and signed-out
//      visitors (none).
//   2. Every sentence and word it names is in the catalog.
//   3. The shortcut's rule: shown only while something is expected of the
//      viewer and the card is not on screen (the card is the one place to
//      vote, 10 Dec 2026, so a vote has no panel of its own to go to).
//   4. The card's markup, and that it reuses the private thread's step line.
//   5. The page wiring: the host is the scroller's last child, the request's
//      and the change's heads draw the card and pass the shortcut, and the
//      pill is drawn in every state with a row (Reading it included).
//
// Run with: node --test tests/thread-status-card.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const TOPIC = 'frontend/src/features/dev-board/topic';
const MODEL = `${TOPIC}/status-card-model.ts`;
const CARD = `${TOPIC}/status-card.tsx`;

const model = loadTsx(MODEL);

const member = { signedIn: true, member: true };
const row = (stage, extra = {}) => ({ stage, ...extra });
const view = (input) => model.statusView({ kind: 'request', viewer: member, can: {}, ...input });
const ids = (v) => v.actions.map((a) => `${a.primary ? '*' : ''}${a.id}`);

test('each state the row can be in, read off its stage, its why and its line', () => {
  const key = (r, extra = {}) => model.statusKey({ kind: 'request', row: r, ...extra });
  assert.equal(key(null), 'notStarted', 'nothing stored yet');
  assert.equal(key(row('reading', { line: { code: 'queued', place: 1 } })), 'notStarted');
  assert.equal(key(row('reading', { words: { stage: { id: 'core:work.stage.notStarted' } } })), 'notStarted');
  assert.equal(key(row('reading')), 'reading');
  assert.equal(key(row('planning')), 'planning');
  assert.equal(key(row('waiting_for_you', { why: 'question' })), 'question');
  assert.equal(key(row('waiting_for_you', { why: 'plan' })), 'plan');
  assert.equal(key(row('waiting_for_you', { why: 'already_works' })), 'alreadyWorks');
  assert.equal(key(row('waiting_for_you', { why: 'decide' })), 'waiting');
  assert.equal(key(row('building', { line: { code: 'held_builds' } })), 'readyToBuild');
  assert.equal(key(row('building')), 'building');
  assert.equal(key(row('checking')), 'checking');
  assert.equal(key(row('checking', { line: { code: 'shots' } })), 'shots');
  assert.equal(key(row('checking', { line: { code: 'fixing_check' } })), 'fixing');
  assert.equal(key(row('checking', { line: { code: 'syncing' } })), 'syncing');
  assert.equal(key(row('checking', { line: { code: 'checks_failing', failing: 2 } })), 'waitingFix');
  assert.equal(key(row('up_for_vote')), 'vote');
  assert.equal(key(row('going_live', { line: { code: 'github_checks' }, words: { stage: { id: 'core:work.stage.approved' } } })), 'approved');
  assert.equal(key(row('going_live', { line: { code: 'github_wait' } })), 'waitingToMerge');
  assert.equal(key(row('going_live', { line: { code: 'github_stuck' } })), 'stuck');
  assert.equal(key(row('going_live')), 'goingLive');
  assert.equal(key(row('live')), 'live');
  assert.equal(key(row('stopped')), 'stopped');
  assert.equal(key(row('reading'), { closed: true }), 'closed');
  // The change's own status is newer than any row once it is live, merging or stuck.
  assert.equal(key(row('checking'), { phase: 'live' }), 'live');
  assert.equal(key(row('up_for_vote'), { phase: 'going' }), 'goingLive');
  assert.equal(key(row('up_for_vote'), { phase: 'stuck' }), 'stuck');
  // A request's change closed does not close the request; a change's own page does.
  assert.equal(key(row('reading'), { phase: 'closed' }), 'reading');
  assert.equal(model.statusKey({ kind: 'change', row: null, phase: 'closed' }), 'closed');
  // With no row, a change's phase says it.
  assert.equal(model.statusKey({ kind: 'change', row: null, phase: 'vote' }), 'vote');
  assert.equal(model.statusKey({ kind: 'change', row: null, phase: 'failed', fix: 'fixing' }), 'fixing');
  assert.equal(model.statusKey({ kind: 'change', row: null, phase: 'failed' }), 'waitingFix');
});

test('the icon: a spinner while at work, a hand while it waits on a person, a check, a cross, a clock', () => {
  const { statusIcon } = model;
  for (const key of ['reading', 'planning', 'building', 'checking', 'shots', 'fixing', 'syncing']) assert.equal(statusIcon(key), 'working', key);
  // Going live is publishing, not still at work: its own mark.
  assert.equal(statusIcon('goingLive'), 'goingLive');
  assert.equal(statusIcon('goingLive', { waits: true }), 'idle', 'a going-live row whose line waits keeps the clock');
  for (const key of ['question', 'plan', 'alreadyWorks', 'waiting']) assert.equal(statusIcon(key), 'asks', key);
  assert.equal(statusIcon('vote', { owed: true }), 'asks', 'a vote the viewer still has to cast');
  assert.equal(statusIcon('vote'), 'idle', 'once they voted, or may not');
  assert.equal(statusIcon('approved'), 'done');
  assert.equal(statusIcon('live'), 'live');
  for (const key of ['waitingFix', 'stuck', 'stopped']) assert.equal(statusIcon(key), 'failed', key);
  for (const key of ['notStarted', 'readyToBuild', 'waitingToMerge', 'closed']) assert.equal(statusIcon(key), 'idle', key);
  assert.equal(statusIcon('reading', { waits: true }), 'idle', 'a working stage whose row says it waits');
});

test('its words: the row\'s own stage words, a short fact, and one sentence', () => {
  // The row's words, as its requester or anyone else reads them.
  const plan = row('waiting_for_you', { why: 'plan', words: { stage: { id: 'core:work.why.plan' }, stageOthers: { id: 'core:work.whyOthers.plan' }, line: null } });
  const waiting = view({ row: plan });
  assert.deepEqual(waiting.title, { id: 'core:work.why.plan' });
  assert.deepEqual(view({ row: plan, yours: false }).title, { id: 'core:work.whyOthers.plan' });
  assert.deepEqual(waiting.sentence, { id: 'project:topic.rail.note.plan' }, 'the timeline\'s own note');
  // Its place in line is the fact, not the sentence too.
  const queued = view({ row: row('reading', { line: { code: 'queued', place: 1 }, words: { stage: { id: 'core:work.stage.notStarted' }, stageOthers: { id: 'core:work.stage.notStarted' }, line: { id: 'core:work.line.queuedAt', values: { place: 1 } } } }) });
  assert.deepEqual(queued.fact, { id: 'core:work.line.queuedAt', values: { place: 1 } });
  assert.deepEqual(queued.sentence, { id: 'project:topic.status.note.notStarted' });
  // A vote's tally, and the viewer's own vote in the sentence.
  const vote = view({ row: row('up_for_vote'), tally: { yes: 1, needed: 2 } });
  assert.deepEqual(vote.fact, { id: 'project:topic.status.fact.tally', values: { yes: 1, needed: 2 } });
  assert.deepEqual(vote.sentence, { id: 'project:topic.rail.note.vote' });
  assert.deepEqual(view({ row: row('up_for_vote'), myVote: 'yes' }).sentence, { id: 'project:topic.status.note.youApproved' });
  assert.deepEqual(view({ row: row('up_for_vote'), myVote: 'no' }).sentence, { id: 'project:topic.status.note.youAskedChanges' });
  // Homeroom bot's try, from the second on, while it works; never once it is settled.
  assert.deepEqual(view({ row: row('building'), attempt: 2 }).fact, { id: 'messages:bot.track.try', values: { number: '2' } });
  assert.equal(view({ row: row('building'), attempt: 1 }).fact, null, 'the first try says nothing');
  assert.equal(view({ row: row('live'), attempt: 2 }).fact, null, 'a settled state says no try');
  assert.equal(message('messages:bot.track.try', { number: '2' }), 'Try 2');
  // How many tests failed.
  assert.deepEqual(view({ row: row('checking', { line: { code: 'checks_failing', failing: 2 } }) }).fact, { id: 'core:work.line.checksFailingCount', values: { count: 2 } });
  // The four states the timeline never explained have sentences of their own.
  assert.deepEqual(view({ row: row('checking', { line: { code: 'syncing' } }) }).sentence, { id: 'project:topic.status.note.syncing' });
  assert.deepEqual(view({ row: row('going_live', { line: { code: 'github_wait' } }) }).sentence, { id: 'project:topic.status.note.waitingToMerge' });
  assert.deepEqual(view({ row: row('going_live', { line: { code: 'github_stuck' } }) }).sentence, { id: 'project:topic.status.note.stuck' });
  assert.deepEqual(view({ row: null }).sentence, { id: 'project:topic.status.note.notStarted' });
  // A settled change's own words, whatever an older row says.
  assert.deepEqual(view({ row: row('up_for_vote'), phase: 'live' }).title, { id: 'core:work.stage.live' });
  assert.deepEqual(model.statusView({ kind: 'request', row: row('live'), viewer: member, can: {} }, 'Dec 4').fact, { id: 'project:topic.card.foot.since', values: { when: 'Dec 4' } });
});

test('every word and sentence the card can say is in the catalog', () => {
  const said = new Set();
  const src = read(MODEL);
  for (const [, id] of src.matchAll(/'((?:core|project):[A-Za-z.]+)'/g)) said.add(id);
  assert.ok(said.size > 30);
  // Every value any of them takes, so a counted one picks its form.
  const values = { count: 1, place: 1, yes: 1, needed: 2, when: 'Dec 4' };
  for (const id of said) assert.notEqual(message(id, values), id, `${id} is in the catalog`);
  for (const id of ['project:topic.status.label', 'project:topic.status.actions', 'project:topic.status.shortcut', 'project:topic.status.short.answer',
    'project:topic.status.action.addDetail', 'project:topic.status.action.readQuestion', 'project:topic.status.action.seeChecks',
    'project:topic.status.action.seeMerge', 'project:topic.status.action.approve', 'project:topic.status.action.vote', 'project:topic.status.action.askChanges',
    'project:topic.status.action.takeBack', 'project:topic.status.action.tryIt', 'project:topic.status.action.openChange',
    'project:topic.status.action.openApp', 'project:topic.status.action.openAppNamed', 'project:topic.status.action.ownAgent']) {
    assert.notEqual(message(id), id, `${id} is in the catalog`);
  }
  assert.equal(message('project:topic.status.action.vote'), 'Vote');
  assert.equal(message('project:topic.status.fact.tally', { yes: 1, needed: 2 }), '1 of 2 yes');
  assert.equal(message('project:topic.status.shortcut', { action: 'Build it' }), 'Go to Build it below');
});

test('the buttons: the one expected of a member first and filled, then what changes something, then what reads', () => {
  const all = Object.fromEntries(['join', 'next', 'ownAgent', 'addDetail', 'readQuestion', 'build', 'readPlan', 'changePlan', 'seeChecks', 'seeFailed', 'fix', 'tryIt', 'approve', 'askChanges', 'takeBack', 'openChange', 'seeMerge', 'openApp'].map((id) => [id, true]));
  const at = (r, extra = {}) => ids(view({ row: r, can: all, ...extra }));
  assert.deepEqual(at(null), ['*next', 'ownAgent', 'readPlan'], 'not started: ask the bot, or build it yourself');
  assert.deepEqual(at(row('reading')), ['addDetail', 'readPlan'], 'nothing is expected of anyone reading');
  assert.deepEqual(at(row('waiting_for_you', { why: 'question' })), ['*next', 'readQuestion', 'readPlan']);
  assert.deepEqual(at(row('waiting_for_you', { why: 'plan' })), ['*build', 'readPlan', 'changePlan']);
  assert.deepEqual(at(row('building', { line: { code: 'held_builds' } })), ['readPlan']);
  // 10 Dec 2026 (one place to vote): its vote is cast here whenever it is
  // open, tests running or failed included, as the vote panel allowed.
  assert.deepEqual(at(row('checking')), ['approve', 'askChanges', 'seeChecks', 'tryIt']);
  assert.deepEqual(at(row('checking', { line: { code: 'shots' } })), ['approve', 'askChanges', 'seeChecks', 'tryIt']);
  assert.deepEqual(at(row('checking', { line: { code: 'fixing_check' } })), ['approve', 'askChanges', 'seeFailed']);
  assert.deepEqual(at(row('checking', { line: { code: 'checks_failing' } })), ['*fix', 'approve', 'askChanges', 'seeFailed']);
  assert.deepEqual(at(row('up_for_vote')), ['*approve', 'askChanges', 'tryIt', 'readPlan']);
  assert.deepEqual(at(row('up_for_vote'), { myVote: 'yes' }), ['takeBack', 'tryIt', 'readPlan'], 'once they voted, nothing is expected of them');
  assert.deepEqual(at(row('checking'), { myVote: 'no' }), ['takeBack', 'seeChecks', 'tryIt'], 'in any state its vote is open in');
  assert.deepEqual(ids(view({ row: row('up_for_vote'), can: { readPlan: true } })), ['readPlan'], 'a row up for a vote before its thread shows the change still offers the plan');
  assert.deepEqual(at(row('going_live', { line: { code: 'github_checks' }, words: { stage: { id: 'core:work.stage.approved' } } })), ['tryIt', 'openChange']);
  assert.deepEqual(at(row('going_live', { line: { code: 'github_stuck' } })), ['*seeMerge', 'openChange']);
  assert.deepEqual(at(row('live')), ['*openApp']);
  assert.deepEqual(at(row('stopped')), ['*next', 'approve', 'askChanges', 'seeFailed', 'readPlan'], 'a stopped change\'s open vote too');
  assert.deepEqual(ids(view({ row: row('stopped'), can: { next: true, readPlan: true } })), ['*next', 'readPlan']);
  assert.deepEqual(at(row('reading'), { closed: true }), ['next'], 'closed: Reopen, nothing expected');
  // Only what the page can press now is offered; a state none fits shows the card alone.
  assert.deepEqual(ids(view({ row: row('building'), can: {} })), []);
  assert.deepEqual(ids(view({ row: row('waiting_for_you', { why: 'plan' }), can: { readPlan: true } })), ['readPlan'], 'no Build it to press: nothing is primary');
  const v = view({ row: row('waiting_for_you', { why: 'plan' }), can: all });
  assert.equal(v.primary, 'build');
});

test('who is looking: a non-member gets Join in place of what takes part, a signed-out visitor none', () => {
  const all = { join: true, next: true, readQuestion: true, readPlan: true, build: true, changePlan: true, approve: true, askChanges: true, tryIt: true };
  const outsider = { signedIn: true, member: false };
  const as = (r, viewer, can = all) => ids(model.statusView({ kind: 'request', row: r, viewer, can }));
  assert.deepEqual(as(row('waiting_for_you', { why: 'plan' }), outsider), ['*join', 'readPlan'], 'Join is the one thing expected of them');
  assert.deepEqual(as(row('up_for_vote'), outsider), ['*join', 'tryIt', 'readPlan']);
  assert.deepEqual(as(row('waiting_for_you', { why: 'question' }), outsider), ['*join', 'readQuestion', 'readPlan']);
  assert.deepEqual(as(row('checking', { line: { code: 'shots' } }), outsider, { join: true, tryIt: true, seeChecks: true }), ['seeChecks', 'tryIt'], 'nothing to take part in: no Join');
  assert.deepEqual(as(row('waiting_for_you', { why: 'plan' }), outsider, { readPlan: true, build: true }), ['readPlan'], 'a viewer who cannot join (a view-only page) keeps what reads');
  assert.deepEqual(as(row('up_for_vote'), { signedIn: false, member: null }), [], 'a signed-out visitor sees the card alone');
  assert.deepEqual(as(row('up_for_vote'), { signedIn: true, member: null }), ['*approve', 'askChanges', 'tryIt', 'readPlan'], 'membership not known yet: nothing is held back');
  // What the card put back on 10 Dec 2026 takes part too, except Watch it work.
  for (const id of ['stop', 'propose', 'rerun', 'tryAgain']) assert.equal(model.takesPart(id), true, id);
  assert.equal(model.takesPart('watch'), false);
  assert.deepEqual(as(row('building'), outsider, { join: true, stop: true, watch: true, readPlan: true }), ['join', 'watch', 'readPlan'], 'a non-member watches; Stop gives way to Join');
  assert.equal(model.takesPart('approve'), true);
  assert.equal(model.takesPart('readPlan'), false);
  assert.equal(model.takesPart('openApp'), false);
});

test('the steps: the head\'s five, none before it started or once closed, red where it failed, green once live', () => {
  assert.equal(view({ row: null }).steps, null);
  assert.equal(view({ row: row('reading'), closed: true }).steps, null);
  assert.deepEqual(view({ row: row('waiting_for_you', { why: 'plan' }) }).steps, { step: 'plan', live: false, busy: false });
  const failed = view({ row: row('checking', { line: { code: 'checks_failing' } }), changes: [{ state: 'underway' }] });
  assert.deepEqual(failed.steps, { step: 'build', live: false, busy: true });
  assert.equal(failed.failed, true);
  assert.deepEqual(view({ row: row('live') }).steps, { step: 'live', live: true, busy: false });
  // A change's own page reads its phase.
  assert.deepEqual(model.statusView({ kind: 'change', row: null, phase: 'vote', viewer: member, can: {} }).steps, { step: 'vote', live: false, busy: false });
});

test('the presses PR #7620 left out: Stop and Watch it work while it is worked on, Let it try again once the bot stopped', () => {
  const every = Object.fromEntries(['join', 'next', 'ownAgent', 'addDetail', 'readQuestion', 'build', 'readPlan', 'changePlan', 'seeChecks', 'seeFailed',
    'fix', 'tryAgain', 'tryIt', 'approve', 'askChanges', 'takeBack', 'openChange', 'seeMerge', 'openApp', 'stop', 'watch', 'propose', 'rerun']
    .map((id) => [id, true]));
  const at = (r, extra = {}) => ids(view({ row: r, can: every, ...extra }));
  // While Homeroom bot reads, plans or builds it: Stop first (it changes
  // something), then the reply box, then Watch it work and the plan (they
  // only read). Nothing is expected of anyone reading, so none is primary.
  assert.deepEqual(at(row('reading')), ['stop', 'addDetail', 'watch', 'readPlan']);
  assert.deepEqual(at(row('planning')), ['stop', 'addDetail', 'watch', 'readPlan']);
  assert.deepEqual(at(row('building')), ['stop', 'propose', 'watch', 'readPlan']);
  assert.deepEqual(at(row('building', { line: { code: 'held_builds' } })), ['watch', 'readPlan'], 'waiting its turn: nothing to stop, its place in line to watch');
  // A turn on the change itself: its fix, its sync with main, its screenshots.
  assert.deepEqual(at(row('checking', { line: { code: 'fixing_check' } })), ['approve', 'askChanges', 'stop', 'rerun', 'seeFailed']);
  assert.deepEqual(at(row('checking', { line: { code: 'syncing' } })), ['approve', 'askChanges', 'stop', 'propose', 'rerun', 'openChange']);
  assert.deepEqual(at(row('checking', { line: { code: 'shots' } })), ['approve', 'askChanges', 'stop', 'propose', 'rerun', 'seeChecks', 'tryIt']);
  assert.deepEqual(at(row('checking')), ['approve', 'askChanges', 'propose', 'rerun', 'seeChecks', 'tryIt'], 'tests running are no turn to stop');
  // Let it try again: the main button once Homeroom bot stopped fixing its
  // tests, for a viewer with no Fix it of their own.
  assert.deepEqual(ids(model.statusView({ kind: 'change', row: null, phase: 'failed', fix: 'stopped', viewer: member, can: { tryAgain: true, rerun: true, seeFailed: true } })),
    ['*tryAgain', 'rerun', 'seeFailed']);
  assert.deepEqual(ids(model.statusView({ kind: 'change', row: null, phase: 'failed', viewer: member, can: { fix: true, tryAgain: true, seeFailed: true } })),
    ['*fix', 'tryAgain', 'seeFailed'], 'Fix it stays the main button for its author');
  assert.deepEqual(at(row('stopped'), { can: { next: true, tryAgain: true } }), ['*next', 'tryAgain'], 'a request\'s own next step leads');
  // Submit for review, for its author, while it is not up for a vote yet.
  assert.deepEqual(ids(model.statusView({ kind: 'change', row: null, phase: 'vote', viewer: member, can: { propose: true, tryIt: true } })), ['propose', 'tryIt']);
  // At most one primary in every state.
  for (const key of Object.keys(model.STATE_ACTIONS)) {
    const actions = model.statusActions(key, { viewer: member, can: every, myVote: null });
    assert.ok(actions.filter((a) => a.primary).length <= 1, key);
  }
  // Their words are in the catalog.
  for (const id of ['project:topic.status.action.stop', 'project:topic.status.action.watch', 'project:topic.status.stop.confirmTitle',
    'project:topic.status.stop.confirmMessage', 'project:topic.status.stop.done', 'project:topic.status.stop.failed']) {
    assert.notEqual(message(id), id, `${id} is in the catalog`);
  }
  assert.equal(message('project:topic.status.action.watch'), 'Watch it work');
  assert.equal(message('project:topic.status.action.stop'), 'Stop');
});

test('Stop: offered to who the server lets stop it, and sent to the session\'s stop', () => {
  const parts = loadTsx(`${TOPIC}/status-parts.tsx`);
  const saved = global.window;
  try {
    global.window = { App: { user: { id: 1 } }, AppView: { appData: {} } };
    assert.equal(parts.mayStop(false), false, 'a member who neither asked for it nor manages the project');
    assert.equal(parts.mayStop(true), true, 'the change\'s author, or who asked for the request');
    global.window.AppView.appData.can_manage = true;
    assert.equal(parts.mayStop(false), true, 'the project\'s managers');
    global.window = { App: { user: { id: 1, canAdminWrite: true } }, AppView: { appData: {} } };
    assert.equal(parts.mayStop(false), true, 'a write admin');
    global.window = { App: { user: { id: 1, isSynthetic: true } }, AppView: { appData: { can_manage: true } } };
    assert.equal(parts.mayStop(true), false, 'never a synthetic account');
    global.window = { App: { user: null }, AppView: {} };
    assert.equal(parts.mayStop(true), false, 'nor anybody signed out');
  } finally {
    global.window = saved;
  }
  const src = read(`${TOPIC}/status-parts.tsx`);
  assert.match(src, /fetch\(`\/api\/sessions\/\$\{sessionId\}\/stop`, \{\s*method: 'POST',\s*credentials: 'same-origin',/);
  assert.match(src, /const ok = await ui\.confirm\(\{/, 'asked once first');
  // The route still answers for exactly those people.
  const sessions = read('src/routes/sessions.js');
  assert.match(sessions, /router\.post\('\/api\/sessions\/:id\/stop', sameOriginBrowserOnly,/);
  assert.match(sessions, /mayStopBotBuild\(pool, sessionId, user\)/);
  // The pages: a change's own session on its page; on a request's, the
  // session Homeroom bot is at work in this minute.
  const change = read(`${TOPIC}/change-head.tsx`);
  assert.match(change, /stop: !!id && mayStop\(v\.mine === true\),/);
  assert.match(change, /\.\.\.\(id \? \{ stop: stopButton\(id\) \} : \{\}\),/);
  const request = read(`${TOPIC}/request-head.tsx`);
  assert.match(request, /const stopSession = track && track\.busy && track\.sessionId \? track\.sessionId : null;/);
  assert.match(request, /stop: !!stopSession && mayStop\(\(r\.standing as \{ mine\?: boolean \} \| null \| undefined\)\?\.mine === true\),/);
  // Watch it work opens Homeroom bot's progress card, the timeline's layer.
  assert.match(request, /const trackShown = !!track && !r\.status\.closed && !holding && !\(layout\.close && layout\.close\.status === 'open'\)\s*&& layout\.changes\.every\(\(c\) => c\.state === 'underway'\);/,
    'Homeroom bot\'s progress card while the thread\'s only change is still being built (its owner sees the draft)');
  assert.match(request, /const watchable = trackShown;/);
  assert.match(request, /\{track && trackShown \? \(/);
  assert.match(request, /watch: \{ label: t\('project:topic\.status\.action\.watch'\), run: \(\) => openRail\(\{ kind: 'track' \}\) \},/);
});

test('what the vote panel said that the card does not is its detail line', () => {
  const { panelDetail } = loadTsx(`${TOPIC}/change-head.tsx`);
  const votes = {
    name: 'Votes', figure: 'Needs 1 more yes', tone: 'ask', done: false,
    note: ['maya said yes.', 'Any of the 5 members can vote yes.'],
    facts: [{ key: 'tally', text: '1 yes · 3 waiting' }, { key: 'ends', text: 'Countdown ends Fri 12 Dec, 3:00 pm' }, { key: 'mine', text: 'You haven’t voted.', ask: true }],
  };
  const testing = { name: 'Testing', figure: 'All 40 passed', tone: 'done', done: true, note: [] };
  const v = { votes, testing, merge: null, work: null };
  assert.equal(panelDetail(v, 'vote'), '1 yes · 3 waiting · Countdown ends Fri 12 Dec, 3:00 pm · You haven’t voted · maya said yes. Any of the 5 members can vote yes.');
  assert.equal(panelDetail(v, 'vote', { myVote: 'yes' }), '1 yes · 3 waiting · Countdown ends Fri 12 Dec, 3:00 pm · maya said yes. Any of the 5 members can vote yes.', 'a vote cast is the card\'s own sentence');
  // Tests running or failed: how far, or what failed, then the open vote.
  assert.equal(panelDetail({ ...v, testing: { ...testing, figure: '12 of 40', done: false } }, 'testing'), '12 of 40 · 1 yes · 3 waiting · Countdown ends Fri 12 Dec, 3:00 pm · You haven’t voted');
  const failed = { ...v, votes: { ...votes, facts: [] }, testing: { ...testing, figure: 'The preview didn’t start', tone: 'bad', note: ['It could not boot.'] } };
  assert.equal(panelDetail(failed, 'failed'), 'The preview didn’t start · It could not boot.');
  assert.equal(panelDetail({ ...failed, work: { stage: 'checking', line: { code: 'checks_failing', failing: 2 } } }, 'failed'), 'It could not boot.', 'the card\'s own fact counts them');
  // Settled: who said yes, why it was closed; nothing that only repeats it.
  assert.equal(panelDetail({ ...v, votes: { ...votes, facts: [], note: ['maya and jo said yes.'] } }, 'approved'), 'maya and jo said yes.');
  assert.equal(panelDetail({ ...v, votes: { ...votes, facts: [], note: [message('changes:page.votes.note.live')] } }, 'live'), null);
  assert.equal(panelDetail({ ...v, votes: { ...votes, facts: [], note: ['This change was closed without going live.', 'Closed as a duplicate.'] } }, 'closed'),
    'This change was closed without going live. Closed as a duplicate.');
  assert.equal(panelDetail({ ...v, votes: { ...votes, facts: [], note: [] } }, 'going', { release: 'Goes live in about 20 minutes' }), 'Goes live in about 20 minutes.');
  // The card draws it under its sentence.
  const { StatusCard } = loadTsx(CARD);
  const card = model.statusView({ kind: 'change', row: null, phase: 'vote', tally: { yes: 1, needed: 2 }, detail: '1 yes · 3 waiting', viewer: member, can: {} });
  assert.equal(card.detail, '1 yes · 3 waiting');
  assert.match(renderToHtml(createElement(StatusCard, { view: card, buttons: {} })), /<p class="dev-status-sentence">[^<]+<\/p><p class="dev-status-detail" data-status-detail="">1 yes · 3 waiting<\/p><\/div>/);
  assert.equal(model.statusView({ kind: 'change', row: null, phase: 'vote', detail: '  ', viewer: member, can: {} }).detail, null);
});

// 11 Dec 2026, later: the head's shortcut ("Build it ↓"), which only scrolled
// down to the card, is gone. The head holds a copy of the card's main action
// itself (tests/action-places.test.js); what is left here is the way a copy
// that needs a choice first, with nowhere nearer to choose, brings the card
// into view.
test('the shortcut in the head is replaced by the main action itself; the card is still brought into view', () => {
  assert.equal(model.showShortcut, undefined, 'no shortcut rule');
  assert.equal(model.shortcutTarget, undefined, 'no vote panel to go to instead');
  const src = read(CARD);
  assert.doesNotMatch(src, /export function StatusShortcut|IntersectionObserver|data-status-jump/, 'no shortcut, and nothing watches for one');
  assert.match(src, /const into = node\.closest<HTMLElement>\('#gc-thread-status'\) \|\| node;\s+bringIntoThread\(into, 'end'\);/, 'the card\'s host, whose foot clears the reply box, in the thread\'s own scroller');
  assert.doesNotMatch(src, /dev-thread-foot|\.dev-vote-btn/, 'there is no vote panel to watch or go to');
  assert.match(src, /node\.focus\?\.\(\{ preventScroll: true \}\);/, 'it moves focus to the button it brings into view');
  // A button drawn by its owner (the vote picker's) sits in a box-less
  // `contents` wrapper, which focus cannot land on.
  assert.match(src, /marked\?\.classList\.contains\('contents'\) \? marked\.querySelector<HTMLElement>\('button, a\[href\]'\)/, 'the button inside a drawn button\'s wrapper is what is focused');
});

test('the card\'s markup: icon, words, the private thread\'s step line, then its buttons', () => {
  const { StatusCard } = loadTsx(CARD);
  const v = model.statusView({
    kind: 'request', row: row('waiting_for_you', { why: 'plan', words: { stage: { id: 'core:work.why.plan' }, stageOthers: { id: 'core:work.whyOthers.plan' }, line: null } }),
    viewer: member, can: { build: true, readPlan: true, changePlan: true },
  });
  const buttons = {
    build: { label: 'Build it', run() {} },
    readPlan: { label: 'Read plan', run() {} },
    changePlan: { label: 'Give input on the plan', run() {} },
  };
  const html = renderToHtml(createElement(StatusCard, { view: v, buttons }));
  assert.match(html, new RegExp(`^<section class="dev-status-card" data-status-card="plan" data-status-icon="asks" aria-label="${message('project:topic.status.label')}" tabindex="-1"><div class="dev-status-top"><span class="dev-status-icon" data-icon="asks" aria-hidden="true"><svg`));
  assert.match(html, new RegExp(`<div class="dev-status-words" role="status"><p class="dev-status-title"><b class="dev-status-state">${message('core:work.why.plan')}</b></p><p class="dev-status-sentence">${message('project:topic.rail.note.plan')}</p></div>`));
  assert.match(html, /<div class="dev-status-steps" data-status-steps="plan"><ol class="thread-change-steps"/, 'the private thread\'s step line (messages/thread-changes.tsx StepLine)');
  assert.match(html, /<div class="dev-status-acts" role="group" aria-label="[^"]+"><button type="button" class="dev-request-primary" data-status-act="build" data-status-primary="">Build it<\/button><button type="button" class="gc-vote-btn" data-status-act="readPlan">Read plan<\/button><button type="button" class="gc-vote-btn" data-status-act="changePlan">Give input on the plan<\/button><\/div><\/section>$/);
  // A state with nothing to press is the card alone.
  const alone = renderToHtml(createElement(StatusCard, { view: model.statusView({ kind: 'request', row: row('building'), viewer: member, can: {} }), buttons: {} }));
  assert.doesNotMatch(alone, /dev-status-acts/);
  assert.match(alone, /data-icon="working"/);
});

test('the pages draw it over the reply box, pass the shortcut to their heads, and always draw the pill', () => {
  const shell = read('frontend/src/features/group-chat/thread-shell.tsx');
  assert.match(shell, /<div id="gc-thread-status" className="dev-thread-status" \/>\s*<\/ThreadPage>/, 'the scroller\'s last child, so new replies arrive above it');
  for (const file of ['request-head.tsx', 'change-head.tsx']) {
    const src = read(`${TOPIC}/${file}`);
    assert.match(src, /const statusHost = host\('gc-thread-status'\);/, file);
    assert.match(src, /createPortal\(<StatusCard view=\{status\} buttons=\{buttons\}/, file);
    // 11 Dec 2026: the head draws its copy of the main action
    // (./status-card.tsx StatusHead, tests/action-places.test.js).
    assert.match(src, /const places = useActionPlaces\(status\);\s+const shortcut = <StatusHead buttons=\{buttons\} places=\{places\} \/>;/, file);
    assert.match(src, /\{shortcut\}\s*\{menuKey \? \(/, `${file}: the shortcut comes before the ⋯`);
  }
  // 25 Dec 2026: and a decision's page, whose vote is cast in the same places.
  const gov = read(`${TOPIC}/governance-head.tsx`);
  assert.match(gov, /createPortal\(<StatusCard view=\{status\} buttons=\{buttons\} places=\{places\} \/>, statusHost\)/);
  assert.match(gov, /shortcut=\{<StatusHead buttons=\{buttons\} places=\{places\} \/>\}/);
  assert.match(gov, /<StatusVoteRow view=\{status\} buttons=\{buttons\} places=\{places\} \/>/);
  // The vote: the card's Approve opens the vote panel's own picker.
  assert.match(read(`${TOPIC}/status-parts.tsx`), /\(cls: string, words\?: string\): ReactNode => <VoteButton yes=\{yes\} no=\{no\} face=\{\{ side: 'yes', label: words \|\| label, className: cls \}\} \/>/);
  assert.match(read(CARD), /export function StatusHead\(/, 'the head\'s copy of the main action, in place of the shortcut');
  // #7684: a group's vote reads Vote, and only a one-person approval (a Yes
  // whose spec approves) reads Approve.
  assert.match(read(`${TOPIC}/status-parts.tsx`),
    /translate\(yes\.approve \? 'project:topic\.status\.action\.approve' : 'project:topic\.status\.action\.vote'\)/);
  assert.match(read('frontend/src/features/dev-board/card/dev-card.tsx'), /const startSide = \(\): 'yes' \| 'no' \| null => \(face \? face\.side : mine\);/);
  // #7681: Ask for changes is the ⋯ row's press (the private chat with
  // Homeroom bot), never the vote picker's No side.
  const partsSrc = read(`${TOPIC}/status-parts.tsx`);
  assert.match(partsSrc, /out\.askChanges = \{\s+label: translate\('project:topic\.status\.action\.askChanges'\),\s+act: 'askBotForChanges',\s+run: \(\) => call\('askBotForChanges', \[parts\.id, ask\.title, parts\.number\]\),\s+\};/);
  assert.doesNotMatch(partsSrc, /askChanges[^\n]*vote\('no'/);
  // It shows only where the bot can revise the change, as the ⋯ row does.
  const parts = loadTsx(`${TOPIC}/status-parts.tsx`);
  const open = { yes: {}, no: {}, askBot: null };
  assert.equal(parts.changeCan(open, { onRequestPage: false }).askChanges, false, 'no bot-built change, no Ask for changes');
  assert.equal(parts.changeCan({ ...open, askBot: { title: null } }, { onRequestPage: false }).askChanges, true, 'the bot built it and the vote is open');
  assert.equal(parts.changeCan({ ...open, askBot: { title: null }, no: null }, { onRequestPage: false }).askChanges, false, 'only while the vote is open');

  const { requestPill, threadLayout } = loadTsx(`${TOPIC}/thread-model.ts`);
  const layout = threadLayout(null, { type: 'request', id: 1 });
  const say = (id) => id;
  assert.equal(requestPill(layout, { stage: 'reading' }, say).key, 'reading', 'Reading it has its pill');
  assert.equal(requestPill(layout, { stage: 'planning' }, say).key, 'planning');
  assert.equal(requestPill(layout, { stage: 'waiting_for_you', why: 'plan' }, say).key, 'waiting_for_you');
  assert.deepEqual([requestPill(layout, 'closed', say).key, requestPill(layout, 'closed', say).label], ['closed', 'core:work.stage.closed']);

  const css = read('public/css/app.css');
  assert.match(css, /\.dev-status-icon \{\s+flex: none; display: inline-flex; align-items: center; justify-content: center;\s+width: 40px; height: 40px; border-radius: 999px;/);
  assert.match(css, /\.dev-status-state \{ min-width: 0; font-size: 15px; line-height: 20px; font-weight: 650;/);
  assert.match(css, /\.dev-status-sentence \{ margin: 2px 0 0; font-size: 13px;/);
  assert.match(css, /html:is\(\.un-kb, \.platform-kb-open\) \.dev-status-card :is\(\.dev-status-sentence, \.dev-status-detail, \.dev-status-steps, \.dev-status-acts, \[data-request-plan-refused\]\) \{ display: none; \}/, 'with the keyboard up on a phone it folds to its title line');
  assert.match(css, /\.dev-status-detail \{ margin: 2px 0 0; font-size: 13px; line-height: 18px; color: var\(--text-muted\);/);
  assert.match(css, /\.dev-status-jump \{\s+flex: 0 1 auto; align-self: center; min-width: 0; max-width: 42%;/, 'the shortcut takes its room from the title, never the ⋯');
});

// 11 Dec 2026: the head said "Up for a vote" while the timeline said
// Approved. The request's stored row is read with the request and not again
// when a yes lands on its change; the timeline already let the change's live
// phase speak over a row that only says "Up for a vote". The head's pill and
// the status card read the same rule now (card-model.ts pastTheVote).
test('a stored "Up for a vote" gives way once the change\'s votes are in, in the card and in the head', () => {
  const { pastTheVote, PAST_THE_VOTE } = loadTsx(`${TOPIC}/card-model.ts`);
  assert.deepEqual([...PAST_THE_VOTE].sort(), ['approved', 'going', 'live', 'stuck']);
  assert.equal(pastTheVote({ stage: 'up_for_vote' }, 'approved'), true);
  assert.equal(pastTheVote({ stage: 'up_for_vote' }, 'vote'), false, 'the vote is still open');
  assert.equal(pastTheVote({ stage: 'up_for_vote' }, 'testing'), false, 'tests running do not close a vote');
  assert.equal(pastTheVote({ stage: 'checking' }, 'approved'), false, 'a row that says more keeps its words');
  assert.equal(pastTheVote(null, 'approved'), false);
  assert.equal(pastTheVote({ stage: 'up_for_vote' }, null), false);

  const stale = row('up_for_vote', { words: { stage: { id: 'core:work.stage.upForVote' }, stageOthers: { id: 'core:work.stage.upForVote' }, line: null } });
  const can = { approve: true, askChanges: true, tryIt: true, rerun: true, openChange: true };
  for (const kind of ['request', 'change']) {
    assert.equal(model.statusKey({ kind, row: stale, phase: 'approved' }), 'approved', kind);
    const card = model.statusView({ kind, row: stale, phase: 'approved', tally: { yes: 2, needed: 2 }, viewer: member, can });
    assert.deepEqual(card.title, { id: 'core:work.stage.approved' }, `${kind}: the phase's words, not the row's`);
    assert.deepEqual(card.sentence, { id: 'project:topic.rail.note.approved' }, `${kind}: the timeline's own sentence`);
    assert.ok(!card.actions.some((a) => a.id === 'approve' || a.id === 'askChanges'), `${kind}: no vote asked for`);
    assert.equal(card.vote, null, `${kind}: no vote open`);
  }
  // Still open: the row speaks.
  assert.equal(model.statusKey({ kind: 'request', row: stale, phase: 'vote' }), 'vote');
  assert.equal(model.statusKey({ kind: 'request', row: stale, phase: 'testing' }), 'vote');

  const { requestPill, threadLayout } = loadTsx(`${TOPIC}/thread-model.ts`);
  const layout = threadLayout(null, { type: 'request', id: 1 });
  const say = (id) => id;
  assert.deepEqual([requestPill(layout, stale, say).key, requestPill(layout, stale, say).label], ['vote', 'core:work.stage.upForVote'], 'with no phase, the row');
  assert.deepEqual([requestPill(layout, stale, say, true, 'vote').key], ['vote']);
  const approved = requestPill(layout, stale, say, true, 'approved');
  assert.deepEqual([approved.key, approved.label, approved.tone], ['approved', 'core:work.stage.approved', 'progress']);
  assert.deepEqual([requestPill(layout, stale, say, true, 'going').key, requestPill(layout, stale, say, true, 'going').label], ['going_live', 'core:work.stage.goingLive']);
  assert.deepEqual([requestPill(layout, stale, say, true, 'live').key, requestPill(layout, stale, say, true, 'live').label], ['live', 'core:work.stage.live']);
  assert.equal(requestPill(layout, row('checking', { line: { code: 'shots' } }), say, true, 'approved').key, 'checking', 'a row that says more keeps its pill');

  // The request's head reads the row its timeline's last step reads, and the
  // change's phase, for its pill, its steps and its status card.
  const head = read(`${TOPIC}/request-head.tsx`);
  assert.match(head, /const headRow = useMemo\(\s*\(\) => \(lead && !r\.status\.closed \? leadRow\(standing, lead\.work \|\| null, lead\.id\) : standing\),/);
  assert.match(head, /const pill = requestPill\(\s*layout, closedNow \? 'closed' : headRow, \(id, values\) => translate\(id, values\), headYours, leadPhase,\s*leadFailure \? failedTitle\(leadFailure\) : null,\s*\)/);
  assert.match(head, /requestSteps\(\{ standing: headRow, changes: layout\.changes, closed: closedNow \}\)/);
  // Closed, or its vote to close passed here a moment ago (./decision-vote.ts).
  assert.match(head, /const closedNow = !!r\.status\.closed \|\| !!closePassed;/);
  assert.match(head, /const status = statusView\(\{\s*kind: 'request',\s*\/\/[^\n]*\n\s*row: headRow,\s*yours: headYours,/);
});

// 11 Dec 2026: since the card over the reply box became the one place to
// vote (#7649), nothing near the top of a long thread said how its vote
// stood or let the reader vote. The description card ends on the card's own
// vote while the card is out of view at the thread's top.
test('the vote at the foot of the description card: the card\'s own vote buttons and where the vote stands', () => {
  const { voteRow, VOTE_ROW_ACTIONS } = model;
  assert.deepEqual([...VOTE_ROW_ACTIONS], ['join', 'approve', 'askChanges', 'takeBack', 'tryIt']);
  const can = { approve: true, askChanges: true, tryIt: true, rerun: true, propose: true, readPlan: true };
  const open = (extra = {}) => model.statusView({ kind: 'change', row: null, phase: 'vote', tally: { yes: 1, needed: 2 }, waiting: 3, viewer: member, can, ...extra });
  const ids = (r) => r.actions.map((a) => `${a.primary ? '*' : ''}${a.id}`);

  // Owed: Approve first and filled, Ask for changes, Try it; nothing else of the card's.
  const owed = voteRow(open());
  assert.deepEqual(ids(owed), ['*approve', 'askChanges', 'tryIt']);
  assert.deepEqual(owed.facts, [
    { id: 'project:topic.status.fact.tally', values: { yes: 1, needed: 2 } },
    { id: 'changes:page.votes.facts.waiting', values: { count: 3 } },
    { id: 'changes:page.votes.facts.notVoted' },
  ]);
  // Voted: Take back my vote, and their vote said.
  const voted = voteRow(open({ myVote: 'yes', can: { ...can, takeBack: true } }));
  assert.deepEqual(ids(voted), ['takeBack', 'tryIt']);
  assert.deepEqual(voted.facts.map((f) => f.id), ['project:topic.status.fact.tally', 'changes:page.votes.facts.waiting', 'changes:page.votes.facts.youSaidYes']);
  assert.equal(voteRow(open({ myVote: 'no', can: { ...can, takeBack: true } })).facts.at(-1).id, 'changes:page.votes.facts.youSaidNo');
  // A non-member: Join in the vote's place, and no "you".
  const outsider = voteRow(open({ viewer: { signedIn: true, member: false }, can: { ...can, join: true } }));
  assert.deepEqual(ids(outsider), ['*join', 'tryIt']);
  assert.ok(!outsider.facts.some((f) => f.id.startsWith('changes:page.votes.facts.you') || f.id.endsWith('notVoted')));
  // Unknown counts are left out.
  assert.deepEqual(voteRow(open({ tally: null, waiting: null })).facts.map((f) => f.id), ['changes:page.votes.facts.notVoted']);
  // #7681: Ask for changes opens the chat with Homeroom bot and casts no
  // vote; where the bot did not build the change the card has none, and the
  // row is the vote and Try it.
  assert.deepEqual(ids(voteRow(open({ can: { approve: true, tryIt: true } }))), ['*approve', 'tryIt']);
  assert.equal(voteRow(open({ can: { askChanges: true, tryIt: true } })), null, 'Ask for changes alone is no vote');
  // Nothing to cast, take back or join for: no row.
  assert.equal(voteRow(open({ viewer: { signedIn: false, member: null } })), null, 'signed out');
  assert.equal(voteRow(open({ can: { tryIt: true } })), null, 'the vote cannot be sent from here (an update on its way)');
  assert.equal(voteRow(model.statusView({ kind: 'change', row: null, phase: 'approved', viewer: member, can })), null, 'approved');
  assert.equal(voteRow(model.statusView({ kind: 'request', row: row('building'), viewer: member, can })), null, 'no vote in the state');
  // Tests still running with the vote open: the vote is offered there too.
  assert.deepEqual(ids(voteRow(model.statusView({ kind: 'change', row: null, phase: 'testing', viewer: member, can }))), ['approve', 'askChanges', 'tryIt']);
  for (const id of ['project:topic.status.vote.label', 'changes:page.votes.facts.waiting_other', 'changes:page.votes.facts.notVoted', 'changes:page.votes.facts.youSaidYes', 'changes:page.votes.facts.youSaidNo']) {
    assert.ok(message(id.replace(/_other$/, ''), { count: 2 }), id);
  }

  // Not drawn before the page's layout is read (and never on the server).
  const { StatusVoteRow } = loadTsx(CARD);
  const buttons = { approve: { label: 'Approve', run() {} }, askChanges: { label: 'Ask for changes', run() {} }, tryIt: { label: 'Try it', run() {} } };
  assert.equal(renderToHtml(createElement(StatusVoteRow, { view: open(), buttons })), '<div class="contents" data-status-vote-slot=""></div>');

  const src = read(CARD);
  const row0 = src.slice(src.indexOf('function useCardAtTop'));
  assert.match(row0, /const atTop = node\.getBoundingClientRect\(\)\.bottom \+ scroller\.scrollTop;/, 'where the buttons (and the words) would be with the thread at its top');
  assert.match(row0, /acts: onScreen\(acts && acts\.getBoundingClientRect\(\)\.height > 0 \? acts : card\),\s+words: onScreen\(words && words\.getBoundingClientRect\(\)\.height > 0 \? words : card\),/);
  assert.match(row0, /return atTop <= box\.bottom - covered \+ 1;/, 'above the reply box over the scroller\'s foot');
  // 11 Dec 2026, later: read before the first paint and again on a new
  // state; on the window's size; and, until the reader first moves the
  // thread, as its parts grow. Never on scroll.
  assert.match(row0, /useLayoutEffect\(\(\) => \{\s+settled\.current = false;/);
  assert.match(row0, /\}, \[slot, stateKey, active\]\);/);
  assert.match(row0, /window\.addEventListener\('resize', update\);/);
  assert.match(row0, /const moves = \['wheel', 'touchstart', 'pointerdown', 'keydown'\] as const;/);
  assert.match(row0, /new ResizeObserver\(settling\)/, 'read again when the scroller or a part of it changes size, while the page settles');
  assert.match(row0, /for \(const part of Array\.from\(scroller\.children\)\) sizes\.observe\(part\);/);
  assert.match(row0, /new MutationObserver\(/);
  assert.doesNotMatch(row0, /addEventListener\('scroll'|onScroll|IntersectionObserver/, 'never from where the reader is');
  // 11 Dec 2026: while the state expects something of the viewer, or their
  // vote is cast, always (one of the page's three copies,
  // tests/action-places.test.js); otherwise only once measured out of view.
  assert.match(src, /const always = !!standing && shown\.some\(\(a\) => \(standing\.kind === 'act' \? a\.id === standing\.id : a\.id === 'takeBack'\)\);/);
  assert.match(src, /const rowShown = always \|\| \(active && !!fits && !fits\.acts\);/, 'drawn only once measured out of view, unless it is one of the three');
  assert.match(src, /const away = !!fits && !fits\.words;/, 'where it stands, while the card\'s own words are not on screen with it');
  // Where it stands is drawn by the card's own pieces, from the same view:
  // its words are written once.
  const card0 = src.slice(src.indexOf('export function StatusCard('), src.indexOf('export function useStatusViewer'));
  assert.match(card0, /<StatusTitle view=\{view\} \/>/);
  assert.match(card0, /<StatusSteps view=\{view\} \/>/);
  const row1 = src.slice(src.indexOf('export function StatusVoteRow('));
  assert.match(row1, /<div className="dev-status-vote-status" data-status-vote-status="">\s+<StatusTitle view=\{view\} fact=\{!line\} \/>\s+\{view\.sentence \? <p className="dev-status-sentence">\{say\(view\.sentence\)\}<\/p> : null\}\s+<StatusSteps view=\{view\} \/>/);
  assert.match(src, /\{away \|\| rowShown \? \(/);
  assert.match(src, /<Act key=\{a\.id\} id=\{a\.id\} primary=\{a\.primary\} b=\{buttons\[a\.id\]!\} place="row" \/>/, 'the card\'s own Act, marked as the row\'s');
  assert.match(src, /\? \{ 'data-status-vote-act': id, 'data-status-vote-primary': primary \? '' : undefined \}/, 'what finds the card\'s buttons finds only those');
  for (const file of ['request-head.tsx', 'change-head.tsx']) {
    assert.match(read(`${TOPIC}/${file}`), /<StatusVoteRow view=\{status\} buttons=\{buttons\} places=\{places\} \/>/, `${file}: the card's own view and buttons`);
    assert.match(read(`${TOPIC}/${file}`), /waiting: (leadParts|parts) \? (leadParts|parts)\.waiting : null,/, file);
  }
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-status-vote \{\s+display: flex; flex-direction: column; gap: 10px;\s+margin-top: 14px; padding-top: 12px;\s+box-shadow: inset 0 1px 0 var\(--app-sheet-line\);/);
  assert.match(css, /\.dev-status-vote-line \{ margin: 0; font-size: 13px; line-height: 18px; color: var\(--text-muted\);/);
});
