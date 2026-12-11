'use strict';

// #3736: activity cards in the Homeroom bot's DM.
//
// tests/homeroom-bot-activity-postgres.test.js pins a card's whole life on
// the real schema and through the real route: started by the live loop,
// moving through the steps, ending, and whose cards are read. This file
// pins the rest without a database:
//
//   - the service's pure rules: what a piece of work came to, from the first
//     live run after its card began; a card still going takes its step from
//     progressFor; where a card's links go;
//   - starting a card: only for somebody the bot talks to in a DM, one per
//     claimed queue row, recorded as the bot's news about the request, and
//     never a reason the work fails;
//   - where it starts: beside the "looking into it" post, so never for a
//     follow-up, a restart or a backlog pass;
//   - work already under way without a card (catchUpCards): which stages
//     are a piece of work a card follows, the key and the start each one is
//     given, which requests a card already follows, and the words of a card
//     that joins work begun earlier. The PostgreSQL side is
//     tests/homeroom-bot-activity-catch-up-postgres.test.js;
//   - the client: what it keeps of a read, the card drawn in every state,
//     the row drawing it in place of the message's words, the store reading
//     again on `homeroom_bot_work_changed` and on the bot's news, and asking
//     once per opening of the DM for the cards work under way is missing.
//
// Run with: node --test tests/homeroom-bot-activity.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const CARD = 'frontend/src/features/messages/bot-activity.tsx';
const STORE = 'frontend/src/features/messages/bot-activity-store.ts';
const API = 'frontend/src/features/messages/api.ts';

const activity = require('../src/services/homeroom-bot-activity');
const dmSvc = require('../src/services/homeroom-bot-dm');
const homeroomBot = require('../src/services/homeroom-bot');

// ── What a piece of work came to ──

test('a card\'s outcome is the first live run after it began: its verdict, and for a build what the build came to', () => {
  const run = (extra) => ({ run_id: 1, ...extra });
  assert.equal(activity.outcomeOf({}), null, 'no run yet: still going');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready' })), null, 'a build not finished: still going');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted' })), 'proposed');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'merging' })), 'going_live',
    '#4227: merged and not live yet is going live, with its spinner');
  // #4242: not "waiting for approval" until its news (the ready card) went out.
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted', told: false })), 'checking');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted', told: true })), 'proposed');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted', told: true, first_version: true })), 'going_live',
    'D1: a first version merges without a vote, so it is never waiting for approval');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted', told: false, first_version: true })), 'checking',
    'until its news goes out it is still being checked');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted', told: false, needs_look: true })), 'needs_look',
    'nothing will offer it without a person, and its requester was told so');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'merged' })), 'live');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', proposal_session_id: 4, proposal_status: 'closed' })), 'closed');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', build_ok: true })), 'checking', '#4242: built, no proposal recorded: never waiting for approval');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', build_ok: true, needs_look: true })), 'needs_look');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', build_ok: false, build_error: 'turn timed out' })), 'build_failed');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', build_ok: false, build_error: 'blocked: needs a paid API' })), 'blocked');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', build_ok: false, build_error: 'skipped: the request was closed before its build started' })), 'stopped',
    'a build its request was closed before never started: nothing went wrong in it');
  assert.equal(activity.outcomeOf(run({ verdict: 'ready', cap_suppressed: 'proposals_per_app' })), 'held');
  assert.equal(activity.outcomeOf(run({ verdict: 'question', cap_suppressed: 'questions_per_day' })), 'held',
    'a question held back by a cap was never asked');
  for (const verdict of ['question', 'person', 'empty', 'failed', 'answer', 'revise']) {
    assert.equal(activity.outcomeOf(run({ verdict })), verdict);
  }
  assert.equal(activity.outcomeOf(run({ verdict: 'something new' })), 'failed');
  for (const outcome of ['question', 'proposed', 'live', 'closed', 'blocked', 'build_failed', 'person', 'empty', 'failed', 'held', 'stopped',
    'checking', 'needs_look', 'going_live']) {
    assert.ok(activity.OUTCOMES.includes(outcome), outcome);
  }
});

// 11 Nov 2026: a card still going says where its request stands from the
// request's stored work state (services/work-state.js), in the words every
// screen says it.
test('a card still going takes its step from its request\'s work state; with nothing in progress it stopped', () => {
  const row = { message_id: 31, created_at: '2026-10-02T11:51:00Z', slug: 'ear trainer', issue_number: 12 };
  const work = { stage: 'building', why: null, reason: null, line: { code: 'reviewing', round: 1, of: 2 },
    whoseMove: 'bot', since: '2026-10-02T11:56:00.000Z' };
  const entry = activity.entryOfWork(work);
  const going = activity.cardOf(row, entry);
  assert.deepEqual(going, {
    messageId: 31, startedAt: '2026-10-02T11:51:00.000Z', workedFrom: '2026-10-02T11:51:00.000Z',
    links: { request: '#app/ear%20trainer/dev/issues/12', proposal: null },
    state: 'working', stage: 'building', step: 2, of: 5, stepName: null, doing: 'Building · Reviewing, round 1 of 2',
    stepSince: '2026-10-02T11:56:00.000Z', typicalMinutes: { from: 5, to: 25 },
  });
  assert.equal(activity.cardOf(row, activity.entryOfWork({ ...work, stage: 'waiting_for_you', why: 'question', whoseMove: 'requester' })).waitingOn, 'them');
  // Waiting its turn to be read, or on hold, it says so.
  assert.equal(activity.entryOfWork({ stage: 'reading', line: { code: 'queued', place: 2 }, whoseMove: 'bot' }).stage, 'queued');
  assert.equal(activity.entryOfWork({ stage: 'reading', line: { code: 'cooldown' }, whoseMove: 'bot' }).stage, 'cooldown');
  // 13 Nov 2026: and whose line it waits in, in the bot's own words: its own,
  // which starts by itself. "Ready to build · Number 1 in line" did not say
  // whether it waited for the bot, for another person or for its requester.
  const doing = (w) => activity.entryOfWork({ whoseMove: 'bot', ...w }).doing;
  assert.equal(doing({ stage: 'building', line: { code: 'queued', place: 1 } }), 'Ready to build · Number 1 in my own line; I\'ll start by myself');
  assert.equal(doing({ stage: 'building', line: { code: 'queued' } }), 'Ready to build · Waiting its turn in my own line; I\'ll start by myself');
  assert.equal(doing({ stage: 'reading', line: { code: 'queued', place: 2 } }), 'Not started yet · Number 2 in my own line; I\'ll start by myself');
  // A limit that holds it keeps the words every screen says.
  assert.equal(doing({ stage: 'building', line: { code: 'held_builds' } }), 'Ready to build · Waiting for one of the project\'s builds to finish');
  // A credit wait is waiting too: its card does not spin as a build under way.
  const credit = activity.entryOfWork({ stage: 'building', line: { code: 'credit_wait' }, whoseMove: 'bot' });
  assert.equal(credit.building, false, 'no build under way while it waits for credit');
  assert.equal(activity.entryOfWork({ stage: 'building', line: null, whoseMove: 'bot' }).building, true, 'a build with no line is under way');
  // Held for its requester's plan, whatever it had reached: it waits on them, and is no build under way.
  const planning = activity.entryOfWork({ stage: 'planning', line: { code: 'planning_with_you', ready: true }, whoseMove: 'requester' });
  assert.deepEqual([planning.doing, planning.waitingOn, planning.typicalMinutes],
    ['Planning · Planning it with you in a private thread', 'them', undefined]);
  // A request that ended, or was handed back, has no work going on.
  for (const ended of [{ stage: 'live' }, { stage: 'closed' }, { stage: 'stopped', reason: 'build_failed' },
    { stage: 'waiting_for_you', why: 'decide' }]) {
    assert.equal(activity.entryOfWork(ended), null, JSON.stringify(ended));
  }

  const gone = activity.cardOf(row, null);
  assert.equal(gone.state, 'done');
  assert.equal(gone.outcome, 'stopped', 'no run and nothing in progress: it stopped, never "still going" forever');
  assert.equal(gone.endedAt, null);
  const superseded = activity.cardOf({ ...row, next_at: '2026-10-02T11:58:00Z' }, entry);
  assert.equal(superseded.outcome, 'stopped', 'a newer card on the same request is the one going');

  const asked = activity.cardOf({ ...row, run_id: 5, verdict: 'question', run_at: '2026-10-02T11:53:00Z' }, entry);
  assert.equal(asked.state, 'done');
  assert.equal(asked.outcome, 'question', 'an outcome wins over whatever the request is doing since');
  assert.equal(asked.endedAt, '2026-10-02T11:53:00.000Z');
  const proposed = activity.cardOf({
    ...row, run_id: 5, verdict: 'ready', proposal_session_id: 40, proposal_status: 'promoted',
    run_at: '2026-10-02T11:53:00Z', proposal_at: '2026-10-02T12:14:00Z',
  }, null);
  assert.equal(proposed.outcome, 'proposed');
  assert.equal(proposed.endedAt, '2026-10-02T12:14:00.000Z', 'a build ends when its proposal goes up');
  assert.deepEqual(proposed.links, { request: '#app/ear%20trainer/dev/issues/12', proposal: '#app/ear%20trainer/dev/proposals/40' });
  assert.equal(activity.cardOf({ ...row, run_id: 5, verdict: 'ready', build_ok: false }, null).endedAt, null,
    'no record says when a build stopped');
});

// WP1 (#9): Plant Pal #1's card read "Didn't finish" the moment a second
// look at the request began, with its build healthy and nothing said.
test('WP1: a card whose build still waits or runs is working, whatever began after it', () => {
  const row = {
    message_id: 31, created_at: '2026-10-03T16:44:00Z', slug: 'plant-pal', issue_number: 1,
    run_id: 776, verdict: 'ready', run_at: '2026-10-03T16:45:36Z', next_at: '2026-10-03T16:55:03Z',
  };
  const waiting = activity.cardOf({ ...row, build_waiting_at: '2026-10-03T16:45:36Z' }, null);
  assert.deepEqual([waiting.state, waiting.stage, waiting.doing], ['working', 'build_queued', 'ready to build; waiting its turn to be built']);
  const building = activity.cardOf({ ...row, build_status: 'active' }, null);
  assert.deepEqual([building.state, building.stage, building.step, building.doing], ['working', 'building', null, 'building it'],
    'a newer card on its request does not end it');
  assert.equal(activity.cardOf({ ...row, build_status: 'paused' }, null).state, 'working', 'proposing it');
  // The newer card's progress is the request's, not this card's.
  const entry = { stage: 'reading', step: 1, of: 6, stepName: 'Reading', doing: 'reading the request' };
  assert.equal(activity.cardOf({ ...row, build_status: 'active' }, entry).stage, 'building');
  // Its own progress, while it is the newest card, is read as before.
  const own = activity.cardOf({ ...row, next_at: null, build_status: 'active' },
    activity.entryOfWork({ stage: 'building', line: null, whoseMove: 'bot', since: '2026-10-03T16:50:00Z' }));
  assert.deepEqual([own.stage, own.step, own.doing], ['building', 2, 'Building']);
  // A build with nothing under way any more (its session put away, never
  // recorded) is not working for ever, and an outcome always wins.
  assert.equal(activity.cardOf({ ...row, build_status: 'archived' }, null).outcome, 'stopped');
  assert.equal(activity.cardOf({ ...row, build_status: 'active', build_ok: false, build_error: 'skipped: the request already has a proposal (6190)' }, null).outcome, 'stopped');
  assert.equal(activity.cardOf({ ...row, build_waiting_at: '2026-10-03T16:45:36Z', cap_suppressed: 'proposals_per_app' }, null).outcome, 'held');
  // A proposal withdrawn (a duplicate, noteRequestMerged) is closed.
  assert.equal(activity.outcomeOf({ run_id: 1, verdict: 'ready', proposal_session_id: 6191, proposal_status: 'archived' }), 'closed');
  // The read carries what the rule needs.
  const service = read('src/services/homeroom-bot-activity.js');
  assert.match(service, /run\.live_build_waiting_at AS build_waiting_at, bs\.status AS build_status,/);
  assert.match(service, /LEFT JOIN chat_sessions bs ON bs\.id = run\.build_session_id/);
});

// WP1 (#10): the bot's model reads the DM as text and never sees a card, so
// its history says what each card shows, in the card's own words.
test('WP1: a card in words, as the person reads it, in the client\'s own labels', () => {
  assert.equal(activity.cardWords({ state: 'done', outcome: 'stopped' }), 'Didn\'t finish: Stopped before it finished');
  assert.equal(activity.cardWords({ state: 'done', outcome: 'proposed' }), 'Built: Built it. Waiting for approval');
  assert.equal(activity.cardWords({ state: 'done', outcome: 'live' }), 'Done: Built it. It\'s live');
  assert.equal(activity.cardWords({ state: 'working', step: 3, of: 6, stepName: 'Building', doing: 'building it' }), 'Step 3 of 6 · Building: building it');
  assert.equal(activity.cardWords({ state: 'working', step: null, of: null, doing: 'building it' }), 'Working on it: building it');
  assert.equal(activity.cardWords(null), null);
  assert.equal(activity.cardWords({ state: 'done', outcome: 'something new' }), null);
  // The same words the client draws (curly apostrophes there).
  const tsx = read(CARD);
  const table = (name) => {
    const body = tsx.slice(tsx.indexOf(`export const ${name}`), tsx.indexOf('};', tsx.indexOf(`export const ${name}`)));
    return Object.fromEntries([...body.matchAll(/(\w+): '([^']*)'/g)].map((m) => [m[1], (m[2].startsWith('messages:') ? message(m[2]) : m[2]).replace(/’/g, '\'')]));
  };
  assert.deepEqual(table('ACTIVITY_OUTCOME_LABELS'), { ...activity.OUTCOME_LABELS });
  assert.deepEqual(table('ACTIVITY_OUTCOME_TONES'), { ...activity.OUTCOME_TONES });
  assert.deepEqual(table('TONE_WORDS'), { ...activity.TONE_WORDS });
  for (const outcome of activity.OUTCOMES) assert.ok(activity.OUTCOME_LABELS[outcome], outcome);
});

test('a card links its request, and its proposal only once people can open it', () => {
  const row = { slug: 'x', issue_number: 3, proposal_session_id: 9 };
  for (const status of ['promoted', 'merging', 'merged']) {
    assert.equal(activity.linksOf({ ...row, proposal_status: status }).proposal, '#app/x/dev/proposals/9', status);
  }
  for (const status of ['active', 'paused', 'closed', null]) {
    assert.equal(activity.linksOf({ ...row, proposal_status: status }).proposal, null, String(status));
  }
  assert.equal(activity.linksOf(row).request, '#app/x/dev/issues/3');
});

test('a card that joined work under way starts when that work began, not when the card was sent', () => {
  const row = {
    message_id: 40, created_at: '2026-10-02T12:00:00Z', began: '2026-10-02T11:22:00Z', slug: 'x', issue_number: 3,
  };
  assert.equal(activity.cardOf(row, { project: 'x', number: 3, stage: 'planning' }).startedAt, '2026-10-02T11:22:00.000Z');
  assert.equal(activity.cardOf({ ...row, began: null }, null).startedAt, '2026-10-02T12:00:00.000Z',
    'a card the loop sent began when it was sent');
  // The read pairs each card with the first run from that moment, and reads
  // past a build a restart sent back to be looked at again.
  const service = read('src/services/homeroom-bot-activity.js');
  assert.match(service, /CASE WHEN m\.metadata->'homeroomBot'->>'startedAt'/);
  // B4: a card carried on through several looks is read from the newest
  // look's start, and counts its time from the first.
  assert.match(service, /CASE WHEN m\.metadata->'homeroomBot'->>'lookAt'/);
  assert.match(service, /COALESCE\(started_at, created_at\) AS first_at,\s+COALESCE\(look_at, started_at, created_at\) AS began/);
  assert.equal(activity.cardOf({ ...row, first_at: '2026-10-02T10:00:00Z' }, { project: 'x', number: 3, stage: 'planning' }).startedAt,
    '2026-10-02T10:00:00.000Z');
  assert.match(service, /AND r\.created_at >= c\.began\s+AND \(nxt\.began IS NULL OR r\.created_at < nxt\.began\)/);
  assert.match(service, /AND NOT \(r\.build_ok IS FALSE AND right\(COALESCE\(r\.build_error, ''\), char_length\(\$3::text\)\) = \$3::text\)/);
  // No build is sent back by a restart any more; the runs that were end
  // their error with the note, and the read still passes over them.
  assert.match(service, /\[userId, limit, RESTARTED_BUILD_NOTE, EARLIER_LOOKS\],/);
  const bot = read('src/services/homeroom-bot.js');
  assert.match(bot, /const RESTARTED_BUILD_NOTE = 'by a restart; the issue was sent back to be triaged again';/,
    'the note those runs end with');
});

// ── Starting one ──

function startDeps({ sendResult, sendThrows = false } = {}) {
  const sent = [];
  const queries = [];
  const pool = { async query(sql, params) { queries.push([String(sql), params]); return { rows: [] }; } };
  const dm = {
    hasBot: dmSvc.hasBot,
    requestLine: dmSvc.requestLine,
    async requestStart() { return 77; },
    async sendDm(_pool, args) {
      if (sendThrows) throw new Error('database gone');
      sent.push(args);
      return sendResult === undefined ? { conversationId: 5, messageId: 900, duplicate: false } : sendResult;
    },
  };
  return { pool, dm, sent, queries, settings: { mode: 'shadow' } };
}

const app = { id: 11, slug: 'ear-trainer', name: 'Ear Trainer' };
const bot = { id: 1, username: 'homeroom_bot' };
// The bot works for anybody Homeroom has let in (homeroom-bot-dm.js hasBot).
const ada = { userId: 7, username: 'ada', hasPlatformAccess: true, issueTitle: 'Sort by date', firstVersion: false };

// 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): a request's card no
// longer goes to its requester's chat with the bot, but a first version's,
// which has no page yet; where an ordinary request stands is on its page.
test('starting work on an ordinary request sends no card; a first version\'s ONE card, keyed by its queue row, recorded', async () => {
  const ordinary = startDeps();
  assert.equal(await activity.startCard(ordinary.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings: ordinary.settings, deps: { dm: ordinary.dm } }), null);
  assert.deepEqual(ordinary.sent, []);
  assert.ok(!ordinary.queries.some(([sql]) => /INSERT INTO homeroom_bot_dm_messages/.test(sql)), 'nothing recorded');

  const { pool, dm, sent, queries, settings } = startDeps();
  const out = await activity.startCard(pool, { inDm: true, app, issueNumber: 1, requester: { ...ada, firstVersion: true }, bot, jobKey: 345, settings, deps: { dm } });
  assert.deepEqual(out, { conversationId: 5, messageId: 900, duplicate: false });
  assert.equal(sent.length, 1);
  const [card] = sent;
  assert.equal(card.userId, 7);
  assert.equal(card.idempotencyKey, 'hrbot-activity-345', 'a look handed back and started again keeps its card');
  assert.equal(card.replyToId, 77, 'it quotes the message the request started from, as the bot\'s other news does');
  assert.equal(card.metadata.kind, 'activity');
  assert.equal(card.metadata.firstVersion, true);
  const insert = queries.find(([sql]) => /INSERT INTO homeroom_bot_dm_messages/.test(sql));
  assert.ok(insert, 'recorded as the bot\'s news about the request');
  assert.deepEqual(insert[1], [900, 7, 5, 11, 1, 'activity']);
});

test('a first version has its card however it was asked; an ordinary request has none, however it was asked', async () => {
  // 5 Nov 2026 (step 4): the card was every request's (one story per
  // request); now only a first version's, which has no page yet.
  const elsewhere = startDeps();
  assert.equal(await activity.startCard(elsewhere.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings: elsewhere.settings, deps: { dm: elsewhere.dm } }), null);
  assert.equal(elsewhere.sent.length, 0, 'filed elsewhere: nothing in the DM');
  const first = startDeps();
  await activity.startCard(first.pool, { app, issueNumber: 1, requester: { ...ada, firstVersion: true }, bot, jobKey: 9, settings: first.settings, deps: { dm: first.dm } });
  assert.equal(first.sent.length, 1, 'a project\'s first version always has one');
  const here = startDeps();
  await activity.startCard(here.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings: here.settings, deps: { dm: here.dm } });
  assert.equal(here.sent.length, 0, 'asked for in the DM: its page, not a card');
});

test('a first version\'s card says so', async () => {
  const { pool, dm, sent, settings } = startDeps();
  await activity.startCard(pool, { inDm: true,
    app, issueNumber: 1, requester: { ...ada, issueTitle: null, firstVersion: true }, bot, jobKey: 9, settings, deps: { dm },
  });
  assert.equal(sent[0].metadata.firstVersion, true);
  assert.match(sent[0].content, /^\*\*Ear Trainer\*\*, its first version\n\nI'm working on the first version now\./);
});

test('no card for somebody the bot does not talk to in a DM, nor without a requester or a job', async () => {
  const off = startDeps();
  for (const requester of [{ ...ada, hasPlatformAccess: false }, { ...ada, isSynthetic: true }]) {
    assert.equal(await activity.startCard(off.pool, { inDm: true, app, issueNumber: 12, requester, bot, jobKey: 1, settings: off.settings, deps: { dm: off.dm } }), null);
  }
  assert.equal(off.sent.length, 0);
  const on = startDeps();
  assert.equal(await activity.startCard(on.pool, { inDm: true, app, issueNumber: 12, requester: null, bot, jobKey: 1, settings: on.settings, deps: { dm: on.dm } }), null);
  assert.equal(await activity.startCard(on.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: null, settings: on.settings, deps: { dm: on.dm } }), null);
  assert.equal(await activity.startCard(on.pool, { inDm: true, app, issueNumber: 0, requester: ada, bot, jobKey: 1, settings: on.settings, deps: { dm: on.dm } }), null);
  assert.equal(on.sent.length, 0);
});

test('the same piece of work sent again is not recorded twice, and a card that cannot be sent never costs the work', async () => {
  const dup = startDeps({ sendResult: { conversationId: 5, messageId: 900, duplicate: true } });
  await activity.startCard(dup.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: 3, settings: dup.settings, deps: { dm: dup.dm } });
  assert.ok(!dup.queries.some(([sql]) => /INSERT INTO homeroom_bot_dm_messages/.test(sql)));
  const refused = startDeps({ sendResult: null });
  assert.equal(await activity.startCard(refused.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: 3, settings: refused.settings, deps: { dm: refused.dm } }), null);
  const broken = startDeps({ sendThrows: true });
  assert.equal(await activity.startCard(broken.pool, { inDm: true, app, issueNumber: 12, requester: ada, bot, jobKey: 3, settings: broken.settings, deps: { dm: broken.dm } }), null);
});

test('the live loop starts a card where it tells the request it is looking: never for a follow-up, a restart or a backlog pass', () => {
  const source = read('src/services/homeroom-bot.js');
  const body = source.slice(source.indexOf('async function runTriage('), source.indexOf('function isPlatformRepo('));
  const followUp = body.indexOf('return runFollowUp(pool, config, {');
  const looking = body.indexOf("kind: 'looking', text: live.lookingText(), sender: bot,");
  const start = body.indexOf('await activity().startCard(pool, {');
  const reading = body.indexOf("const readAt = await look.once('readAt'");
  assert.ok(followUp > -1 && looking > -1 && start > -1 && reading > -1);
  assert.ok(followUp < looking && looking < start && start < reading,
    'after a follow-up has returned and the looking post is made, before the request is read');
  // Its card key: a new request's goes on with the card its refresh started;
  // any other look has its own, by the look's number, the same across retries.
  assert.match(body.slice(looking, reading),
    /if \(item\.reason !== RESTART_REASON && item\.reason !== APP_AGAIN_REASON && item\.reason !== READ_AGAIN_REASON\s+&& item\.reason !== BACKLOG_REASON\) \{\s*await activity\(\)\.startCard\(pool, \{[\s\S]*?app, issueNumber, requester, bot, settings, inDm: DM_REASONS\.has\(item\.reason\), reason: item\.reason,[\s\S]*?payerUserId: billing\.charged \? payerId : null,[\s\S]*?jobKey: item\.reason === 'new' \? cardKeyOf\(app\.id, issueNumber\)\s*: \(look\.n \? loopRules\.lookCardKey\(app\.id, issueNumber, look\.n\) : item\.id\),\s*deps: \{ dm: deps\.dm \},\s*\}\);/);
  // Work asked for in the DM says so in its thread ("Filed from our chat.").
  assert.match(source, /const DM_REASONS = new Set\(\['dm_request', 'dm_start', 'dm_go_ahead', 'dm_answer', 'dm_comment', 'dm_revise', 'plan_change', 'dm_own_version'\]\);/);
  // Inside the live branch: shadow triage has no card.
  const live = body.lastIndexOf('if (liveMode) {', looking);
  assert.ok(live > -1 && body.indexOf('const open = await live.openBotProposal', live) < looking);
});

// ── #6133: the week is nearly spent, said before the work ──

function allowanceDeps({ low = true, spent = false, existing = true, sendResult } = {}) {
  const sent = [];
  const steps = [];
  const queries = [];
  const pool = {
    async query(sql, params) {
      const text = String(sql);
      queries.push([text, params]);
      if (/FROM homeroom_bot_dm_messages d\s+JOIN conversation_messages m ON m\.id = d\.message_id AND m\.deleted_at IS NULL/.test(text)) {
        return { rows: existing ? [{ message_id: 800, conversation_id: 5, look_at: null }] : [] };
      }
      return { rows: [] };
    },
  };
  const dm = {
    hasBot: dmSvc.hasBot,
    requestLine: dmSvc.requestLine,
    async requestStart() { return 77; },
    async allowanceLow() { return low; },
    async overWeeklyAllowance() { return spent; },
    weekKey() { return '20261102'; },
    async noteStep(_pool, args) { steps.push(args); return { messageId: 990 }; },
    async sendDm(_pool, args) {
      sent.push(args);
      return sendResult === undefined ? { conversationId: 5, messageId: 900, duplicate: false } : sendResult;
    },
  };
  return { pool, dm, sent, steps, queries, settings: { mode: 'shadow' } };
}

test('#6133: an existing card warns in its thread when the look starts and the week is nearly gone', async () => {
  const { pool, dm, steps, settings } = allowanceDeps();
  const out = await activity.startCard(pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings, deps: { dm } });
  assert.deepEqual(out, { messageId: 800, conversationId: 5, duplicate: true, continued: true });
  const low = steps.filter((s) => s.step === 'allowance_low');
  assert.equal(low.length, 1);
  assert.equal(low[0].content, 'You\'re close to this week\'s building time.');
  assert.equal(low[0].key, 'hrbot-step-low-11-12-20261102', 'once per request per week');
  assert.equal(low[0].userId, 7);
  // Said when the look starts, after "Reading it again." and before the card
  // moves forward (continueCard): the warning leads the work it is about.
  assert.equal(steps[0].step, 'reading');
  assert.equal(steps[1].step, 'allowance_low');

  // The same look started again in the same week: the key is the same, so
  // the DM layer says it once (the fake records the call; noteStep dedupes).
  const again = allowanceDeps();
  again.dm.noteStep = async (_pool, args) => {
    if (again.steps.some((s) => s.key && s.key === args.key)) return null;
    again.steps.push(args);
    return { messageId: 991 };
  };
  await activity.startCard(again.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings: again.settings, deps: { dm: again.dm } });
  await activity.startCard(again.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 346, settings: again.settings, deps: { dm: again.dm } });
  assert.equal(again.steps.filter((s) => s.step === 'allowance_low').length, 1);
});

test('#6133: no warning when the week is not low, is spent, nobody is charged, or somebody else pays', async () => {
  for (const deps of [allowanceDeps({ low: false }), allowanceDeps({ spent: true })]) {
    await activity.startCard(deps.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, settings: deps.settings, deps: { dm: deps.dm } });
    assert.equal(deps.steps.filter((s) => s.step === 'allowance_low').length, 0);
  }
  // A look the bot started itself is charged to nobody.
  const free = allowanceDeps();
  await activity.startCard(free.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, payerUserId: null, settings: free.settings, deps: { dm: free.dm } });
  assert.equal(free.steps.filter((s) => s.step === 'allowance_low').length, 0);
  // Somebody else asked for it on their own week: not the requester's.
  const other = allowanceDeps();
  await activity.startCard(other.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, payerUserId: 99, settings: other.settings, deps: { dm: other.dm } });
  assert.equal(other.steps.filter((s) => s.step === 'allowance_low').length, 0);
  // Filing or queuing a request that already has a card starts no look.
  const filed = allowanceDeps();
  for (const flag of ['filed', 'queued']) {
    await activity.startCard(filed.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 345, [flag]: true, settings: filed.settings, deps: { dm: filed.dm } });
  }
  assert.equal(filed.steps.length, 0);
});

test('#6133: a card made after the week is spent says so, not that it is close', async () => {
  // A first version's card, which still goes to its maker's chat with the bot.
  const fv = { ...ada, firstVersion: true };
  const spent = allowanceDeps({ existing: false, low: true, spent: true });
  await activity.startCard(spent.pool, { app, issueNumber: 1, requester: fv, bot, jobKey: 345, settings: spent.settings, deps: { dm: spent.dm } });
  assert.match(spent.sent[0].content, /Your building time for this week is used up\.$/);
  assert.ok(!/close to this week's building time/.test(spent.sent[0].content));

  const close = allowanceDeps({ existing: false, low: true, spent: false });
  await activity.startCard(close.pool, { app, issueNumber: 1, requester: fv, bot, jobKey: 345, settings: close.settings, deps: { dm: close.dm } });
  assert.match(close.sent[0].content, /You're close to this week's building time\.$/);

  // 5 Nov 2026: an ordinary request has no card; the week nearly spent is
  // said as the account notice it is (dm.noteAllowanceLow), and a spent
  // week by its hold (noteOverAllowance), not here.
  const notices = [];
  const ordinary = allowanceDeps({ existing: false, low: true, spent: false });
  ordinary.dm.noteAllowanceLow = async (_pool, args) => { notices.push(args.userId); return { messageId: 991 }; };
  assert.equal(await activity.startCard(ordinary.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 346, settings: ordinary.settings, deps: { dm: ordinary.dm } }), null);
  assert.deepEqual([ordinary.sent.length, notices], [0, [7]]);
  const used = allowanceDeps({ existing: false, low: true, spent: true });
  used.dm.noteAllowanceLow = async () => assert.fail('a spent week is not "close"');
  await activity.startCard(used.pool, { app, issueNumber: 12, requester: ada, bot, jobKey: 347, settings: used.settings, deps: { dm: used.dm } });
  assert.equal(used.sent.length, 0);
});

test('#6133: a look and a build both check the week, the look at startCard and the build before buildOne', () => {
  const source = read('src/services/homeroom-bot.js');
  const start = source.indexOf('async function startBuild(');
  const body = source.slice(start, source.indexOf('async function refresh(config', start));
  const hold = body.indexOf("return { outcome: 'held'");
  const note = body.indexOf('await activity().noteLowAllowance(pool, {');
  const one = body.indexOf('const r = await buildOne(');
  assert.ok(hold > -1 && note > hold && one > note, 'after the allowance hold, before the build runs');
  assert.match(body.slice(note, one), /payerUserId: payerId, settings, deps: \{ dm \}/);
});

// ── Work already under way without a card ──

const progressSvc = require('../src/services/homeroom-bot-progress');

// 19 Nov 2026 (docs/plans/bot-one-model.md): which of the person's requests
// is under way is its stored work state (services/work-state.js), the row
// every surface draws; requestStates' stages read the same records before.
// Each point of the bot's work on a request, as the work state stores it
// (tests/lib/work-at.js: the derive's reading of that situation's facts).
const ws = require('../src/services/work-state');
const { workAt } = require('./lib/work-at');
const stored = (stage, row = {}) => ({
  kind: 'request', appId: 1, issueNumber: 3, ...workAt(stage, row, { now: new Date('2026-10-02T12:00:00Z'), since: '2026-10-02T11:50:00.000Z' }),
});

test('work under way is a look being read, or the plan and build its ready verdict started', () => {
  // The stages a card follows: the bot is at it this minute (busyNow), on
  // the request's own look.
  const under = ['reading', 'starting', 'planning', 'building', 'reviewing', 'proposing'];
  for (const stage of under) {
    const work = stored(stage);
    assert.equal(work.whoseMove, 'bot', `${stage}: the bot's to do`);
    assert.equal(activity.workUnderWay(work), true, `${stage}: under way`);
  }
  // Everything else the tray lists under Now is not a look of the request's
  // own: waiting in the queue, a ready verdict waiting its turn to be built,
  // a follow-up on its proposal, a merge, a project being set up. None of
  // them is given a card.
  const others = ['build_queued', 'fix_queued', 'fixing', 'followup_queued', 'merging', 'queued', 'revising', 'setting_up'];
  for (const stage of [...others, 'question', 'plan', 'held', 'stalled', 'checks', 'checks_failed', 'vote', 'fix_stopped']) {
    const work = stage === 'setting_up' ? null : stored(stage, { check_state: 'passing' });
    assert.equal(activity.workUnderWay(work), false, stage);
  }
  // A reply about to be read is not a look under way yet; one being read is.
  assert.equal(activity.workUnderWay({ ...stored('reading'), line: { code: 'reply', soon: true } }), false);
  assert.equal(activity.workUnderWay({ ...stored('reading'), line: { code: 'reply' } }), true);
  // Somebody building it, a plan its requester writes, a change's own row.
  assert.equal(activity.workUnderWay({ ...stored('building'), line: { code: 'claimed', by: 'ada' }, whoseMove: 'builder' }), false);
  assert.equal(activity.workUnderWay({ ...stored('planning'), line: { code: 'planning_with_you' }, whoseMove: 'requester' }), false);
  assert.equal(activity.workUnderWay({ ...stored('building'), kind: 'change' }), false);
});

test('a look being read is keyed as the loop keys its card; a plan or build by its run, begun when its look began', () => {
  const reading = stored('reading');
  const row = { queue_id: 345, started_at: '2026-10-02T11:50:00Z', queue_reason: 'new', run_id: 8, run_at: '2026-10-01T09:00:00Z' };
  assert.deepEqual(activity.pieceOf(row, reading), { key: 'hrbot-activity-345', startedAt: '2026-10-02T11:50:00.000Z' });
  assert.equal(activity.pieceOf(row, reading).key, activity.jobCardKey(345),
    'the same message as the loop\'s own card for that look, whichever is sent first');
  assert.equal(activity.pieceOf({ ...row, queue_reason: 'restart' }, reading).key, 'hrbot-activity-345',
    'a restart\'s look is keyed the same way (whether it already has a card is the read\'s to say)');
  assert.equal(activity.pieceOf({ ...row, queue_reason: 'app_again' }, reading, { quietReasons: ['app_again'] }), null,
    'a backlog pass says nothing while it reads');
  assert.equal(activity.pieceOf({ ...row, queue_id: null }, reading), null);

  const ran = { run_id: 9, run_at: '2026-10-02T12:00:00Z', run_duration_ms: 300000, queue_id: null, queue_reason: null };
  for (const stage of ['starting', 'planning', 'building', 'proposing', 'reviewing']) {
    assert.deepEqual(activity.pieceOf(ran, stored(stage)), { key: 'hrbot-activity-run-9', startedAt: '2026-10-02T11:55:00.000Z' }, stage);
  }
  assert.equal(activity.pieceOf({ ...ran, run_duration_ms: null }, stored('building')).startedAt, '2026-10-02T12:00:00.000Z');
  assert.ok(activity.pieceOf(ran, stored('planning'), { quietReasons: ['app_again'] }),
    'a backlog pass that went on to build is work under way like any other');
  assert.equal(activity.pieceOf({ ...ran, run_id: null }, stored('building')), null);

  for (const stage of ['queued', 'build_queued', 'question', 'held', 'stalled', 'revising', 'fixing', 'followup_queued', 'fix_queued', 'merging', 'checks', 'vote']) {
    assert.equal(activity.pieceOf({ ...row, ...ran }, stored(stage, { check_state: 'passing' })), null, stage);
  }
  assert.equal(activity.pieceOf(ran, { ...stored('building'), stage: 'waiting_for_you', why: 'plan', whoseMove: 'requester' }), null);
  assert.equal(activity.pieceOf(ran, null), null);
  assert.equal(activity.pieceOf(null, stored('building')), null, 'no records to key it by');
});

test('catching up reads the person\'s stored work states, and keys each piece by its records', async () => {
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql: String(sql), params });
      return { rows: [
        { app_id: 1, issue_number: 3, queue_id: 345, started_at: '2026-10-02T11:50:00Z', queue_reason: 'new', run_id: null },
        { app_id: 1, issue_number: 4, queue_id: null, run_id: 9, run_at: '2026-10-02T12:00:00Z', run_duration_ms: 60000 },
      ] };
    },
  };
  const works = [
    { ...stored('reading'), issueNumber: 3 },
    { ...stored('planning'), issueNumber: 4 },
    // Waiting its turn, and up for a vote: no piece of work under way.
    { ...stored('queued'), issueNumber: 5 },
    { ...stored('vote', { check_state: 'passing' }), issueNumber: 6 },
  ];
  const under = works.filter(activity.workUnderWay);
  assert.deepEqual(under.map((w) => w.issueNumber), [3, 4]);
  const records = await activity.underWayRecords(pool, under);
  assert.deepEqual([...records.keys()], ['1#3', '1#4']);
  assert.equal(queries.length, 1, 'one read for them all');
  assert.deepEqual(queries[0].params, [[1, 1], [3, 4]]);
  assert.match(queries[0].sql, /q\.id AS queue_id, q\.started_at, q\.reason AS queue_reason,\s+run\.id AS run_id, run\.created_at AS run_at, run\.duration_ms AS run_duration_ms/);
  assert.match(queries[0].sql, /LEFT JOIN homeroom_bot_queue q ON q\.app_id = it\.app_id AND q\.issue_number = it\.issue_number/,
    'the shared per-request record (requestRecordJoinsSql) the work state is derived from');
  assert.deepEqual(activity.pieceOf(records.get('1#3'), under[0]), { key: 'hrbot-activity-345', startedAt: '2026-10-02T11:50:00.000Z' });
  assert.deepEqual(activity.pieceOf(records.get('1#4'), under[1]), { key: 'hrbot-activity-run-9', startedAt: '2026-10-02T11:59:00.000Z' });
  assert.deepEqual(await activity.underWayRecords(pool, []), new Map(), 'nothing under way reads nothing');
  assert.equal(queries.length, 1);
  // catchUpCards reads the person's own rows, never requestStates.
  const src = read('src/services/homeroom-bot-activity.js');
  const body = src.slice(src.indexOf('async function catchUpCards('), src.indexOf('// ── The staging demo ──'));
  assert.match(body, /const works = \(await ws\.forRequester\(pool, userId\)\)\.filter\(workUnderWay\);/);
  assert.match(body, /const records = await underWayRecords\(pool, works\);/);
  assert.doesNotMatch(body, /requestStates/);
});

test('a request whose newest card has come to nothing yet is followed by it; one whose newest card ended is not', () => {
  const followed = activity.followedRequests([
    { app_id: 1, issue_number: 3, run_id: null },
    { app_id: 1, issue_number: 4, run_id: 5, verdict: 'question' },
    { app_id: 1, issue_number: 5, run_id: 6, verdict: 'ready' },
    { app_id: 1, issue_number: 6, run_id: 7, verdict: 'ready', build_ok: false, build_error: 'the build ran past its time limit' },
    { app_id: 2, issue_number: 3, run_id: 8, verdict: 'ready', proposal_session_id: 4, proposal_status: 'promoted' },
    // Older cards: the newest on each request decides.
    { app_id: 1, issue_number: 4, run_id: null },
    { app_id: 1, issue_number: 3, run_id: 2, verdict: 'empty' },
  ]);
  assert.deepEqual([...followed].sort(), ['1#3', '1#5'], 'no run yet, or a build not finished');
});

test('a card that joins work under way says, in plain words, that the work was started earlier', () => {
  const context = { appName: 'Ear Trainer', issueNumber: 12, issueTitle: 'Sort by date', firstVersion: false };
  assert.equal(activity.cardText(context, dmSvc, { joined: true }),
    '**Ear Trainer** · request #12: Sort by date\n\nI started on this earlier and I\'m still working on it. This card updates as I go.');
  assert.equal(activity.cardText({ ...context, firstVersion: true }, dmSvc, { joined: true }),
    '**Ear Trainer**, its first version\n\nI started on the first version earlier and I\'m still working on it. This card updates as I go.');
  assert.equal(activity.cardText(context, dmSvc),
    '**Ear Trainer** · request #12: Sort by date\n\nI\'m working on this now. This card updates as I go.', 'unchanged for a card sent as the work starts');
  for (const joined of [true, false]) assert.doesNotMatch(activity.cardText(context, dmSvc, { joined }), /—/);
});

test('catching up gives nobody else\'s work a card, and does nothing for somebody the bot does not DM, while it is off, or on staging', async () => {
  const queries = [];
  const pool = {
    async query(sql) { queries.push(String(sql)); return { rows: [] }; },
    async connect() { throw new Error('no lock is taken when there is nothing to do'); },
  };
  const deps = (over = {}) => ({
    dm: { hasBot: dmSvc.hasBot },
    liveSvc: { isStaging: () => false, isLiveFor: () => true, ...over.liveSvc },
    botSvc: { APP_AGAIN_REASON: 'app_again', async readSettings() { throw new Error('settings were passed'); } },
  });
  const ada = { id: 7, username: 'ada', hasPlatformAccess: true };
  const on = { mode: 'shadow' };
  assert.deepEqual(await activity.catchUpCards(pool, { user: { id: 8, username: 'sam' }, settings: on, deps: deps() }), { added: 0 });
  assert.deepEqual(await activity.catchUpCards(pool, { user: ada, settings: { ...on, mode: 'off' }, deps: deps() }), { added: 0 });
  assert.deepEqual(await activity.catchUpCards(pool, { user: ada, settings: on, deps: deps({ liveSvc: { isStaging: () => true } }) }), { added: 0 });
  assert.deepEqual(await activity.catchUpCards(pool, { user: null, settings: on, deps: deps() }), { added: 0 });
  assert.deepEqual(queries, [], 'nothing is read for any of them');
  // A fault is never the page's problem.
  const broken = { async query() { throw new Error('database gone'); }, async connect() { throw new Error('database gone'); } };
  assert.deepEqual(await activity.catchUpCards(broken, { user: ada, settings: on, deps: deps() }), { added: 0 });
});

// ── The route and the demo ──

test('the route reads the signed-in person\'s cards and nothing the request names', () => {
  const routes = read('src/routes/conversations.js');
  const start = routes.indexOf("router.get('/api/conversations/homeroom-bot/activity'");
  assert.ok(start > -1, 'the route exists');
  assert.ok(start < routes.indexOf("router.get('/api/conversations/:id',"), 'and is declared before the id routes');
  const body = routes.slice(start, routes.indexOf('\n  });', start));
  assert.match(body, /activity\.cardsFor\(pool, \{ user: req\.user, config \}\)/);
  // ?demo=1 adds the demo's own card states; a card a staging seed wrote is
  // read as it is, never hidden by the demo (request #6803's shots).
  assert.match(body, /if \(isDemo\(req\)\) \{[\s\S]*?activity\.demoCards\(pool, req\.user\)[\s\S]*?activity\.cardsFor\(pool, \{ user: req\.user, config \}\)[\s\S]*?demo\.cards, \.\.\.real\.cards\.filter/);
  assert.doesNotMatch(body, /req\.(?:params|body)|req\.query\.(?!demo)/, 'no user, conversation or message is read from the request');
  const service = read('src/services/homeroom-bot-activity.js');
  assert.match(service, /WHERE d\.user_id = \$1 AND d\.kind = 'activity'/);
});

test('catching up is a POST of its own, for the signed-in person, naming nothing, from the page only', () => {
  const routes = read('src/routes/conversations.js');
  // The page sends it as the chat opens: the page-open bucket, not the one
  // for sending messages (tests/rate-limits.test.js).
  const start = routes.indexOf("router.post('/api/conversations/homeroom-bot/activity', botChatOpenLimiter, sameOriginBrowserOnly, async (req, res) => {");
  assert.ok(start > -1, 'the route exists, rate-limited and same-origin only');
  assert.ok(start < routes.indexOf("router.post('/api/conversations/:id/"), 'and is declared before the id routes');
  const body = routes.slice(start, routes.indexOf('\n  });', start));
  assert.match(body, /return res\.json\(await activity\.catchUpCards\(pool, \{ user: req\.user \}\)\);/);
  assert.match(body, /if \(isDemo\(req\)\) return res\.json\(await stagingMessages\.ensureDemoUnderWayCard\(pool, req\.user\)\);/);
  assert.doesNotMatch(body, /req\.(?:params|body)|req\.query\.(?!demo)/, 'no user, conversation or message is read from the request');
  // The read stays a read.
  const getStart = routes.indexOf("router.get('/api/conversations/homeroom-bot/activity'");
  assert.doesNotMatch(routes.slice(getStart, routes.indexOf('\n  });', getStart)), /catchUpCards|ensureDemoUnderWayCard/);
});

test('the staging demo has one card being built and one that ended in a proposal, opening nothing', () => {
  const now = Date.parse('2026-10-02T12:00:00Z');
  const demo = activity.demoState({ working: 41, done: 40 }, now);
  const [working, done] = demo.cards;
  assert.equal(working.messageId, 41);
  assert.equal(working.state, 'working');
  assert.deepEqual([working.step, working.of, working.stepName], [3, 6, 'Building'], 'one story: the steps are named for what happens');
  assert.equal(done.messageId, 40);
  assert.equal(done.outcome, 'proposed');
  for (const card of demo.cards) assert.deepEqual(card.links, { request: null, proposal: null });
  assert.deepEqual(activity.demoState({}, now), { cards: [] }, 'a fixture without its cards has no state to show');
  // #4046: two first versions' cards, which their plans carry: one waiting
  // for Build it, one being built under the plan that was built.
  const [waits, builds] = activity.demoState({ plan: 43, building: 44 }, now).cards;
  assert.deepEqual([waits.messageId, waits.state, waits.step, waits.of, waits.waitingOn], [43, 'working', 3, 7, 'them']);
  assert.equal(waits.typicalMinutes, undefined, 'a plan waiting on its maker has no usual time');
  assert.deepEqual([builds.messageId, builds.step, builds.of, builds.typicalMinutes], [44, 4, 7, { from: 10, to: 25 }]);
  assert.deepEqual([waits.stepName, builds.stepName], [progressSvc.FIRST_VERSION_STEPS[2], progressSvc.FIRST_VERSION_STEPS[3]], 'by their own names');
  // And the card opening the demo DM gives work already under way: its plan,
  // begun well before the card, as the tray's demo lists it.
  const [joined] = activity.demoState({ underWay: 42 }, now).cards;
  assert.equal(joined.messageId, 42);
  assert.deepEqual([joined.state, joined.step, joined.of, joined.stepName], ['working', 2, 6, 'Planning']);
  assert.equal(joined.startedAt, new Date(now - activity.DEMO_UNDER_WAY.startedMinutesAgo * 60000).toISOString());
  const fixtureSource = read('src/services/staging-messages.js');
  assert.match(fixtureSource, /async function ensureDemoUnderWayCard\(pool, user\) \{\n  if \(process\.env\.USERNODE_ENV !== 'staging' \|\| !user\?\.id\) return \{ added: 0 \};/);
  assert.match(fixtureSource, /idempotency_key: activity\.DEMO_CARD_KEYS\.underWay,/);
  assert.match(fixtureSource, /kind: 'activity', appName: 'Staging demo app', issueNumber, issueTitle, mirrors: true, startedAt,/);
  // The fixture sends its two cards with the keys demoCards finds them by.
  const fixture = read('src/services/staging-messages.js');
  assert.match(fixture, /require\('\.\/homeroom-bot-activity'\)\.DEMO_CARD_KEYS/);
  assert.match(fixture, /key: cardKeys\.done, issueNumber: 9/);
  assert.match(fixture, /key: cardKeys\.working, issueNumber: 14/);
  assert.match(fixture, /kind: 'activity', appName: 'Staging demo app'/);
});

// ── The client ──

test('the client keeps only in-app links, whole steps and known endings, and never reads an unknown state as going', () => {
  const { normalizeBotActivity } = loadTsx(API);
  const cards = normalizeBotActivity({
    cards: [
      {
        messageId: 31, state: 'working', startedAt: 'a', step: 3, of: 6, stepName: 'Building', doing: 'building it',
        links: { request: '#app/x/dev/issues/3', proposal: 'javascript:alert(1)' }, outcome: 'proposed',
      },
      { messageId: 32, state: 'working', step: 7, of: 6, links: { request: 'https://example.test/x' } },
      { messageId: 33, state: 'done', outcome: 'live', endedAt: 'b', step: 2, of: 6, doing: 'x', links: { proposal: '#app/x/dev/proposals/9' } },
      { messageId: 34, state: 'done', outcome: 'nonsense' },
      { messageId: 35, state: 'paused' },
      { state: 'working' },
    ],
  });
  assert.deepEqual(cards.map((c) => c.messageId), [31, 32, 33, 34, 35], 'a card without a message is dropped');
  assert.deepEqual(cards[0], {
    messageId: 31, state: 'working', startedAt: 'a', workedFrom: null, links: { request: '#app/x/dev/issues/3', proposal: null },
    step: 3, of: 6, stepName: 'Building', doing: 'building it', outcome: null, endedAt: null,
  });
  assert.equal(cards[1].step, null, 'step 7 of 6 is not a step');
  assert.equal(cards[1].links.request, null);
  assert.deepEqual([cards[2].state, cards[2].outcome, cards[2].endedAt, cards[2].step, cards[2].doing], ['done', 'live', 'b', null, null]);
  assert.equal(cards[2].links.proposal, '#app/x/dev/proposals/9');
  assert.equal(cards[3].outcome, 'stopped');
  assert.deepEqual([cards[4].state, cards[4].outcome], ['done', 'stopped']);
  assert.deepEqual(normalizeBotActivity(null), []);
});

const NOW = new Date('2026-10-02T12:00:00Z');
const minutesAgo = (m) => new Date(NOW.getTime() - m * 60000).toISOString();
const META = { kind: 'activity', appSlug: 'ear-trainer', appName: 'Ear Trainer', issueNumber: 12, issueTitle: 'Sort by date', mirrors: true };
// One request, one story: the steps are named as the chat says them
// (Reading · Planning · Building · Testing · Ready to try · Live).
const working = (extra = {}) => ({
  messageId: 31, state: 'working', startedAt: minutesAgo(9), links: { request: '#app/ear-trainer/dev/issues/12', proposal: null },
  step: 3, of: 6, stepName: 'Building', doing: 'building it', outcome: null, endedAt: null, ...extra,
});
const done = (outcome, extra = {}) => ({
  messageId: 31, state: 'done', startedAt: minutesAgo(90), links: { request: '#app/ear-trainer/dev/issues/12', proposal: null },
  step: null, of: null, stepName: null, doing: null, outcome, endedAt: minutesAgo(67), ...extra,
});

function draw(props) {
  const { BotActivityCardView } = loadTsx(CARD);
  return renderToHtml(createElement(BotActivityCardView, { meta: META, loaded: true, now: NOW, ...props }));
}

test('a card going: its step as a ring and in words, what it is doing, how long so far, and its request', () => {
  const html = draw({ card: working() });
  assert.match(html, /^<div class="[^"]*rounded-2xl[^"]*" role="group" aria-label="Homeroom bot activity: Ear Trainer #12: Sort by date" data-bot-activity="working" data-bot-activity-request="ear-trainer#12">/,
    '#4241: naming its request, for a #N chip to find');
  assert.match(html, /<svg [^>]*role="img" aria-label="Step 3 of 6: Building"[ >]/);
  assert.match(html, />3\/6<\/text>/);
  assert.match(html, /stroke-dasharray="47\.125 94\.25"/, 'half the ring: step 3 of 6');
  // One request, one story: the state line leads with the step's name
  // ("Building · step 3 of 6 · usually 10 to 25 min").
  assert.match(html, /data-bot-activity-eyebrow="">Building · step 3 of 6</);
  // #4199: an arc circling the ring while it goes, still under reduced
  // motion; the ring and its step stay. No pulsing dot beside the eyebrow.
  assert.match(html, /<svg [^>]*overflow="visible" data-progress-ring-spinning="">/);
  assert.match(html, /<circle [^>]*r="20" [^>]*stroke-dasharray="18 125\.66" class="[^"]*motion-safe:animate-\[spin_1\.6s_linear_infinite\] motion-reduce:animate-none[^"]*"/);
  assert.doesNotMatch(html, /animate-ping/);
  assert.match(html, />Ear Trainer #12: Sort by date</);
  assert.match(html, /<span role="status">Building it<\/span><span> · 9m so far<\/span>/,
    'only what it is doing is announced; the clock beside it is not, every half minute');
  assert.match(html, /<a href="#app\/ear-trainer\/dev\/issues\/12" class="[^"]*rounded-full[^"]*" data-bot-activity-link="">Request #12<\/a>/);
  // #4200: the link pill is one step darker than the card in both themes,
  // and neutral: zinc-100 and zinc-800 were the card's own fills.
  assert.match(html, /class="[^"]*rounded-full bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-700 dark:hover:bg-zinc-600[^"]*" data-bot-activity-link=""/);
  assert.doesNotMatch(html, /Open change/);

  const queued = draw({ card: working({ step: 1, stepName: 'Reading', doing: 'waiting in the queue (number 3) to be read', startedAt: minutesAgo(75) }) });
  assert.match(queued, /Waiting in the queue \(number 3\) to be read<\/span><span> · 1h 15m so far/);
  // Waiting on the person reading it (a question, a plan for Build it): it needs them.
  const waits = draw({ card: working({ step: 2, stepName: 'Planning', doing: 'the plan is ready and waits for Build it', waitingOn: 'them' }) });
  assert.match(waits, /data-bot-activity-eyebrow="">Needs you</);
  const unstepped = draw({ card: working({ step: null, of: null, stepName: null, doing: null }) });
  assert.match(unstepped, /data-bot-activity-eyebrow="">Working on it</);
  assert.match(unstepped, /<svg [^>]*role="img" aria-label="Working on it" overflow="visible" data-progress-ring-spinning="">/,
    'no step yet: an empty ring with the arc circling it, in place of the clock');
  assert.doesNotMatch(unstepped, /stroke-dasharray="[0-9.]+ 94\.25"|<text/);
  assert.match(unstepped, /<span role="status">Working on it<\/span>/);
});

test('a card done: what it came to, at a glance and in words, how long it took, and where to open it', () => {
  const proposed = draw({ card: done('proposed', { links: { request: '#app/ear-trainer/dev/issues/12', proposal: '#app/ear-trainer/dev/proposals/40' } }) });
  assert.match(proposed, /data-bot-activity="done" data-bot-activity-outcome="proposed"/);
  // 4 October: "DONE" over a change still waiting for approval read as
  // finished. One request, one story: the card says it in the chat's words,
  // "Ready to try · waiting for approval"; "Live" is for what went live.
  assert.match(proposed, /data-bot-activity-eyebrow="">Ready to try</);
  assert.match(draw({ card: done('live') }), /data-bot-activity-eyebrow="">Live</);
  assert.match(draw({ card: done('live') }), /<span role="status">It’s live<\/span>/);
  assert.match(draw({ card: done('going_live') }), /data-bot-activity-eyebrow="">Approved<[\s\S]*<span role="status">Going live<\/span>/);
  assert.match(draw({ card: done('closed') }), /data-bot-activity-eyebrow="">Ended</);
  assert.match(proposed, /<span role="status">Waiting for approval<\/span><span> · took 23m<\/span>/);
  assert.match(proposed, /d="M5 13l4 4L19 7"/, 'a check where the ring was');
  assert.match(proposed, />Open change<\/a><a [^>]*>Request #12<\/a>/, 'the change first');
  assert.doesNotMatch(proposed, /animate-ping|role="img"|data-progress-ring-spinning/);

  const asked = draw({ card: done('question') });
  assert.match(asked, /data-bot-activity-eyebrow="">Needs you</);
  assert.match(asked, /<span role="status">A question<\/span>/, '"Needs you · a question"');
  const failed = draw({ card: done('build_failed', { endedAt: null }) });
  assert.match(failed, /data-bot-activity-eyebrow="">Stopped</, 'one request, one story: a build that did not finish stopped');
  assert.match(failed, /<span role="status">Couldn’t finish building it<\/span><\/p>/, 'no "took" without an end');
  assert.match(failed, /bg-red-500\/10 text-red-700 [^"]*dark:text-red-400/);
  assert.match(draw({ card: done('person') }), /data-bot-activity-eyebrow="">Ended</);
  assert.match(draw({ card: done('stopped', { endedAt: null }) }), /Stopped before it finished/);
});

test('a card before its state is read, when the read failed, and when there is none to show', () => {
  const pending = draw({ card: null, loaded: false });
  assert.match(pending, /data-bot-activity="pending"/);
  assert.match(pending, />Ear Trainer #12: Sort by date</, 'the title, from the message itself, at once');
  assert.match(pending, /aria-hidden="true"><\/div><\/div><\/div><\/div>$/, 'and a placeholder line for its state');
  const failed = draw({ card: null, failed: true });
  assert.match(failed, /role="alert"/);
  assert.match(failed, /Couldn’t load how far along this is\./);
  assert.match(failed, /<button type="button" class="[^"]*">Try again<\/button>/);
  const none = draw({ card: null, loaded: true });
  assert.match(none, /No progress to show for this one\./);
  assert.doesNotMatch(none, /data-bot-activity-link/);
});

test('every ending has words and a look, and the title is the tray\'s name for the same work', () => {
  const { ACTIVITY_OUTCOME_LABELS, ACTIVITY_OUTCOME_TONES, activityTitle, spanText } = loadTsx(CARD);
  assert.deepEqual(Object.keys(ACTIVITY_OUTCOME_LABELS).sort(), [...activity.OUTCOMES].sort());
  assert.deepEqual(Object.keys(ACTIVITY_OUTCOME_TONES).sort(), [...activity.OUTCOMES].sort());
  assert.equal(activityTitle(META), 'Ear Trainer #12: Sort by date');
  assert.equal(activityTitle({ kind: 'activity', appName: 'Ear Trainer', issueNumber: 1, firstVersion: true }), 'Ear Trainer first version');
  assert.equal(activityTitle({ kind: 'activity', appSlug: 'notes', issueNumber: 3 }), 'notes #3');
  assert.equal(spanText(minutesAgo(0.5), NOW), 'under a minute');
  assert.equal(spanText(minutesAgo(59), NOW), '59m');
  assert.equal(spanText(minutesAgo(60), NOW), '1h');
  assert.equal(spanText(minutesAgo(60 * 26 + 5), NOW), '1d 2h');
  assert.equal(spanText(minutesAgo(-5), NOW), 'under a minute', 'a clock ahead of the server never reads negative');
  assert.equal(spanText(null, NOW), null);
});

test('the row draws a bot\'s activity message as the card, in place of its words', () => {
  const { isActivityMessage } = loadTsx(CARD);
  const message = (extra) => ({
    id: 31, sender: { id: 1, username: 'homeroom_bot', bot: true }, content: 'words', metadata: { homeroomBot: META }, ...extra,
  });
  assert.equal(isActivityMessage(message()), true);
  assert.equal(isActivityMessage(message({ sender: { id: 2, username: 'ada' } })), false, 'only the bot\'s');
  assert.equal(isActivityMessage(message({ metadata: { homeroomBot: { ...META, kind: 'spec' } } })), false);
  assert.equal(isActivityMessage(message({ deleted: true })), false);
  const row = read('frontend/src/features/messages/message-row.tsx');
  // #3770: handed the words a message is drawn with, for a card with nothing on record.
  // #4097: led by the card of what they are about when they open with its line.
  // Task 2020: or a chat answer laid out, with the words as its fallback (./bot-html.tsx).
  assert.match(row, /const markdown = <MessageMarkdown content=\{fixedLine \|\| message\.content\} channels=\{channels\} appSlug=\{botMeta\(message\)\?\.appSlug\} requestColors=\{!!botMeta\(message\)\} marks=\{marks\} \/>;\s*const words = !message\.content \? null : head\s*\? <BotHeadWords head=\{head\} objects=\{message\.objects\} channels=\{channels\} draft=\{draft\} marks=\{marks\} \/>\s*: richHtml \? <BotHtmlReply html=\{richHtml\} fallback=\{markdown\} \/> : markdown;/);
  // B5: led by the bot's hello, on the first card it sends somebody.
  // B6: then a plan and two questions at once, which stand in place of their words too.
  assert.match(row, /\) : isActivityMessage\(message\) \? \([\s\S]{0,600}homeroomBot\?\.hello \? <p className="messages-bot-hello">[\s\S]{0,120}<BotCardOrTrack message=\{message\} words=\{words\} \/>\s*<\/>\s*\) : isPlanMessage\(message\) \? \(/);
  // B7: and a change ready to try.
  assert.match(row, /<BotPlanCard message=\{message\} conversationId=\{conversationId\} cardId=\{planCardId\} \/>\s*\) : isTwoQuestions\(message\) \? \(\s*<BotTwoQuestions message=\{message\} conversationId=\{conversationId\} \/>\s*\) : isReadyMessage\(message\) \? \([\s\S]{0,120}<BotReadyCard message=\{message\} conversationId=\{conversationId\} \/>\s*\) : merged \? \([\s\S]{0,200}<BotMergedCard message=\{message\} \/>\s*\) : step && words \? \([\s\S]{0,200}data-bot-step=""[\s\S]{0,40}\) : words\}/);
  // One request, one story: a quiet step line in a request's thread reads quietly.
  assert.match(row, /const step = !!message\.sender\.bot && message\.metadata\?\.homeroomBot\?\.kind === 'step';/);
});

// ── #3770: an older card keeps its words ──

/** What a landed read returned: a card on each of `ids`. The third read asked for. */
const landedWith = (ids, extra = {}) => ({
  cards: new Map(ids.map((id) => [id, done('proposed', { messageId: id })])), loaded: true, failed: false, landed: 3, ...extra,
});

test('what the reads say of a card: its state, nothing from a read that knew of it, or not yet', () => {
  const { cardRecord } = loadTsx(STORE);
  assert.equal(cardRecord({ cards: new Map(), loaded: false, failed: false, landed: 0 }, 31, 0), 'pending', 'before the first read lands');
  assert.equal(cardRecord({ cards: new Map(), loaded: false, failed: true, landed: 0 }, 31, 0), 'failed');
  assert.equal(cardRecord(landedWith([40, 41]), 41, 3), 'record');
  assert.equal(cardRecord(landedWith([40, 41]), 31, 3), 'none', 'older than a card the server answered for: past its newest');
  assert.equal(cardRecord(landedWith([40, 41], { failed: true }), 31, 3), 'none', 'a failed refresh does not bring it back');
  assert.equal(cardRecord(landedWith([40, 41]), 45, 3), 'pending',
    'newer than every card the last read answered for: the bot has just sent it, and its news is being read');
  assert.equal(cardRecord(landedWith([40, 41], { failed: true }), 45, 3), 'failed');
  assert.equal(cardRecord(landedWith([40, 41]), 45, 2), 'none', 'a read asked for after it was drawn had nothing for it');
  assert.equal(cardRecord(landedWith([]), 45, 3), 'pending');
  assert.equal(cardRecord(landedWith([]), 45, 2), 'none');
});

test('an older card the server keeps no state for draws its message\'s words; one not read yet stays the card', () => {
  const { cardRecord } = loadTsx(STORE);
  let snapshot = null;
  let drawnAt = 3;
  const { BotActivityCard } = loadTsx(CARD, {
    stubs: {
      './bot-activity-store': {
        cardRecord,
        readsAsked: () => drawnAt,
        useBotActivity: () => snapshot,
        ensureBotActivity() {},
        loadBotActivity() {},
        useBotActivitySync() {},
      },
    },
  });
  const draw = (snap, { at = 3, content = 'I’m looking at **Ear Trainer #12** now.' } = {}) => {
    snapshot = snap;
    drawnAt = at;
    const message = { id: 31, sender: { id: 1, username: 'homeroom_bot', bot: true }, content, metadata: { homeroomBot: META } };
    // The row hands the card the words it draws any message with (message-row.tsx).
    const words = content ? createElement('div', { className: 'messages-markdown' }, content) : null;
    return renderToHtml(createElement(BotActivityCard, { message, words }));
  };
  assert.equal(draw(landedWith([40])), '<div class="messages-markdown">I’m looking at **Ear Trainer #12** now.</div>',
    'the words, and no "No progress to show"');
  const loading = draw({ cards: new Map(), loaded: false, failed: false, landed: 0 }, { at: 0 });
  assert.match(loading, /data-bot-activity="pending"/, 'the first read in flight: the card, waiting');
  assert.doesNotMatch(loading, /messages-markdown|No progress/);
  const fresh = draw(landedWith([30]));
  assert.match(fresh, /data-bot-activity="pending"/, 'just sent, newer than the last read: still the card');
  assert.doesNotMatch(fresh, /messages-markdown|No progress/);
  assert.match(draw(landedWith([31])), /data-bot-activity="done" data-bot-activity-outcome="proposed"/, 'one on record is the card');
  assert.match(draw(landedWith([40]), { content: '' }), /No progress to show for this one\./, 'with no words to keep, it says so');
  assert.match(draw(landedWith([30], { failed: true })), /Couldn’t load how far along this is\./);
});

test('only the bot\'s chat keeps the cards current, beside its tray, while one of its threads is drawn', () => {
  const screen = read('frontend/src/features/messages/index.tsx');
  // 14 Nov 2026: the chat is its threads only, and the open thread's newest
  // message from the bot is the news that moves them on (BotThreadsSync).
  const sync = screen.slice(screen.indexOf('function BotThreadsSync('), screen.indexOf('export function MessagesScreen('));
  assert.match(sync, /const newsKey = thread \? newestBotMessageId\(thread\.messages\) : null;/);
  assert.match(sync, /<BotWorkSync conversationId=\{conversationId\} newsKey=\{newsKey\} \/>\s+<BotActivitySync conversationId=\{conversationId\} newsKey=\{newsKey\} \/>/);
  assert.match(screen, /\{here && conversationId != null \? <BotThreadsSync conversationId=\{conversationId\} \/> : null\}/, 'mounted by the threads-only chat alone');
  // A conversation's own transcript mounts neither: no chat with the bot is drawn as one.
  const stream = screen.slice(screen.indexOf('function ConversationThread('), screen.indexOf('function ThreadActivityRow('));
  assert.doesNotMatch(stream, /BotWorkSync|BotActivitySync/);
});

test('the staging preview\'s declared check follows the demo DM to the Homeroom bot tab, which has New chat and no Main Chat row', () => {
  // 1 Nov 2026: the chat with the bot is the Homeroom bot tab's alone. Its
  // Activity bar was drawn over it on the Messages screen only, where it is
  // no longer drawn: the tab's own lists say what needs you and what is in
  // progress. Its check follows the demo DM's Messages address to the tab.
  // 14 Nov 2026: there it finds no Main Chat row and no Main Chat head, and
  // New chat, the labelled button, in the page's head.
  const tests = JSON.parse(read('dapp.json')).tests;
  assert.ok(!tests.some((t) => t.id === 'homeroom-bot-dm-activity-tray'), 'the bar\'s check is retired');
  assert.ok(!tests.some((t) => t.id === 'homeroom-bot-main-chat-row'), 'and so is Main Chat\'s row\'s');
  const check = tests.find((t) => t.id === 'homeroom-bot-new-chat');
  assert.equal(check.path, '/?demo=1#messages/910005', 'its old address, which lands on the tab');
  assert.match(check.expectSelector, /^#ai-screen:not\(\.hidden\):not\(:has\(\[data-ai-main-row\], \[data-ai-main-head\]\)\)/);
  // 24 Nov 2026: the head holds New chat and the search field.
  // 10 Dec 2026 (one Workshop shell): New chat is the Workshop's line in it.
  assert.match(check.expectSelector, /\[data-ai-sheet=head\]:has\(\[data-ai-tools\] input\[data-ai-search\]\) \[data-ws-new-chat\] > button\[data-ai-new-chat\]$/);
  assert.ok(check.expectSelector.length <= 256, 'within what the runner reads');
  assert.equal(check.expectText, 'New chat');
  for (const file of ['frontend/src/features/ai/**', 'src/services/staging-messages.js', 'src/routes/conversations.js']) {
    assert.ok(check.impact.includes(file), file);
  }
});

// ── Kept current: the loop's announcement and the bot's news ──

/** A React small enough to step through: the three hooks the store uses, effects included. */
function createFakeReact() {
  const slots = [];
  let cursor = 0;
  let renderFn = null;
  let effects = [];
  const changed = (prev, next) => !prev || !next || prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]));
  const slot = (init) => {
    const i = cursor++;
    if (!(i in slots)) slots[i] = init();
    return slots[i];
  };
  function render() {
    cursor = 0;
    effects = [];
    renderFn();
    for (const run of effects) run();
  }
  const React = {
    useRef: (current) => slot(() => ({ current })),
    useEffect(effect, deps) {
      const s = slot(() => ({ fresh: true, deps: undefined, cleanup: undefined }));
      if (!s.fresh && !changed(s.deps, deps)) return;
      s.fresh = false;
      s.deps = deps;
      effects.push(() => {
        if (typeof s.cleanup === 'function') s.cleanup();
        s.cleanup = effect();
      });
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      slot(() => ({ unsubscribe: subscribe(() => render()) }));
      return getSnapshot();
    },
  };
  return {
    React,
    mount(fn) { renderFn = fn; render(); },
    render,
    unmount() { for (const s of slots) if (s && typeof s.cleanup === 'function') s.cleanup(); },
  };
}

function loadStore(t, { responses, catchUps = [] }) {
  const saved = ['window', 'document'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  t.after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const win = new EventTarget();
  const timers = new Map();
  let timerId = 0;
  win.setInterval = (fn, ms) => { timerId += 1; timers.set(timerId, { fn, ms }); return timerId; };
  win.clearInterval = (id) => { timers.delete(id); };
  globalThis.window = win;
  globalThis.document = { visibilityState: 'visible' };
  const reads = [];
  const asked = [];
  const events = [];
  const api = {
    getHomeroomBotActivity(options) {
      reads.push(options);
      const next = responses.shift();
      // A read answers the cards and (5 October) the ready cards beside them.
      const read = (cards) => ({ cards: cards || [], ready: [] });
      return typeof next === 'function' ? next().then(read) : Promise.resolve(read(next));
    },
    catchUpHomeroomBotActivity() {
      asked.push(true);
      const next = catchUps.shift();
      return typeof next === 'function' ? next() : Promise.resolve(next || 0);
    },
  };
  const fake = createFakeReact();
  const store = loadTsx(STORE, {
    stubs: {
      react: fake.React,
      './api': api,
      './bot-work': { WORK_CHANGED_EVENT: 'homeroom-bot-work-changed' },
      './store': { handleEvent(event) { events.push(event); } },
    },
  });
  return { store, fake, reads, timers, win, asked, events };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the store reads again when the loop announces work for the viewer, and when the bot\'s news lands', async (t) => {
  const { WORK_CHANGED_EVENT } = loadTsx('frontend/src/features/messages/bot-work.tsx');
  assert.equal(WORK_CHANGED_EVENT, 'homeroom-bot-work-changed', 'the window event app.js turns homeroom_bot_work_changed into');

  const reading = { messageId: 31, state: 'working', step: 1, of: 6, doing: 'reading the request', links: {} };
  const building = { ...reading, step: 3, doing: 'building it' };
  const ended = { messageId: 31, state: 'done', outcome: 'proposed', links: {} };
  const { store, fake, reads, timers, win } = loadStore(t, { responses: [[reading], [building], [ended]] });
  let newsKey = 50;
  fake.mount(() => store.useBotActivitySync(5, newsKey));
  await settle();
  assert.deepEqual(reads, [{ fresh: false }], 'opening the DM reads once; its first news is what was there');
  assert.equal(store.getBotActivity().cards.get(31).step, 1);
  // 5 Nov 2026 (docs/plans/bot-one-model.md, step 3): no timer. A card
  // going reads again when its request's stage moves (the window event).
  assert.equal(timers.size, 0, 'nothing is asked about on a timer');

  // The live loop started or ended a piece of work for this person.
  win.dispatchEvent(new Event('homeroom-bot-work-changed'));
  await settle();
  assert.deepEqual(reads, [{ fresh: false }, { fresh: true }], 'a re-read, past the worker\'s offline copy');
  assert.equal(store.getBotActivity().cards.get(31).doing, 'building it');

  // The bot's news landed in the DM.
  newsKey = 51;
  fake.render();
  await settle();
  assert.equal(reads.length, 3);
  assert.equal(store.getBotActivity().cards.get(31).outcome, 'proposed');
  assert.equal(timers.size, 0, 'still no timer');

  fake.unmount();
  win.dispatchEvent(new Event('homeroom-bot-work-changed'));
  await settle();
  assert.equal(reads.length, 3, 'leaving the DM stops listening');
});

test('only the newest read lands, a failed one keeps what was read, and a card drawn first reads once', async (t) => {
  let release;
  const slow = () => new Promise((resolve) => { release = () => resolve([{ messageId: 31, state: 'working', links: {} }]); });
  const { store, reads } = loadStore(t, {
    responses: [slow, [{ messageId: 31, state: 'done', outcome: 'question', links: {} }], () => Promise.reject(new Error('offline'))],
  });
  store.ensureBotActivity();
  store.ensureBotActivity();
  assert.equal(reads.length, 1, 'cards drawn before any read ask once between them');
  const newer = store.loadBotActivity();
  await newer;
  assert.equal(store.getBotActivity().cards.get(31).outcome, 'question');
  release();
  await settle();
  assert.equal(store.getBotActivity().cards.get(31).outcome, 'question', 'the older read, landing late, is dropped');
  await store.loadBotActivity();
  assert.equal(store.getBotActivity().failed, true);
  assert.equal(store.getBotActivity().cards.get(31).outcome, 'question', 'what was read before stays');
  store.ensureBotActivity();
  assert.equal(reads.length, 3, 'already read: nothing more to ensure');
});

test('opening the DM asks once for the cards work under way is missing; one added re-reads the transcript and the cards', async (t) => {
  const joined = { messageId: 60, state: 'working', step: 2, of: 6, doing: 'writing the plan for the build', links: {} };
  const { store, fake, reads, asked, events } = loadStore(t, {
    responses: [[], [joined], []],
    catchUps: [1, 0, () => Promise.reject(new Error('offline'))],
  });
  let conversationId = 5;
  let newsKey = 50;
  fake.mount(() => store.useBotActivitySync(conversationId, newsKey));
  await settle();
  assert.equal(asked.length, 1, 'asked once, as the DM opens');
  assert.deepEqual(events, [{ type: 'conversation_message_created', conversationId: 5 }],
    'the new card is read into the transcript as the bot\'s news is, whether or not the socket said so');
  assert.deepEqual(reads, [{ fresh: false }, { fresh: true }], 'and the cards read again, past the offline copy');
  assert.equal(store.getBotActivity().cards.get(60).step, 2);

  // The card landing in the transcript is news like any other; nothing asks again.
  newsKey = 60;
  fake.render();
  await settle();
  assert.equal(asked.length, 1);

  // Another conversation asks again; nothing added means nothing more to read.
  conversationId = 6;
  fake.render();
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(events.length, 1);
  assert.equal(reads.length, 4, 'the news re-read, then only the read every opening makes');

  // A failed ask costs nothing.
  conversationId = 7;
  fake.render();
  await settle();
  assert.equal(asked.length, 3);
  assert.equal(events.length, 1);
  fake.unmount();
});

test('#3770: what was read says which read it was, so a card knows whether one was asked for after it was drawn', async (t) => {
  const { store } = loadStore(t, {
    responses: [[{ messageId: 40, state: 'done', outcome: 'live', links: {} }], () => Promise.reject(new Error('offline'))],
  });
  assert.deepEqual([store.readsAsked(), store.getBotActivity().landed], [0, 0]);
  await store.loadBotActivity();
  assert.deepEqual([store.readsAsked(), store.getBotActivity().landed], [1, 1]);
  await store.loadBotActivity();
  assert.deepEqual([store.readsAsked(), store.getBotActivity().landed, store.getBotActivity().failed], [2, 1, true],
    'a failed read leaves the one that landed');
});

test('#3767: a request filed in the DM gets its card at once, and the card says it was filed', () => {
  const ctx = { appName: 'Ear Trainer', issueNumber: 13, issueTitle: 'Use MIDI', firstVersion: false };
  assert.equal(activity.cardText(ctx, dmSvc, { filed: true }), '**Ear Trainer** · request #13: Use MIDI\n\nFiled. This card follows it from here.');
  assert.match(activity.cardText(ctx, dmSvc), /I'm working on this now\. This card updates as I go\.$/);
});

// ── B6: a first version's card, under its plan (first session, 4 October) ──
//
// A first version's card starts when its request is queued, so it sat above
// the plan, and above a second plan after "Change something". Build it
// collapsed the plan to its answers and nothing appeared under it: the
// build's progress went on in the card the person had scrolled past, and
// only the tray said so. Build it now moves the request's card under the
// plan, the same card read from the plan's run, and the one above is no
// longer drawn.

function underPlanDeps({ existing = null, runAt = new Date('2026-10-04T10:02:00.123Z'), sendResult } = {}) {
  const sent = [];
  const queries = [];
  const moved = [];
  const pool = {
    async query(sql, params) {
      const text = String(sql);
      queries.push([text, params]);
      if (/FROM homeroom_bot_dm_messages d\s+JOIN conversation_messages m ON m\.id = d\.message_id AND m\.deleted_at IS NULL/.test(text)) {
        return { rows: existing ? [{ message_id: existing.messageId, conversation_id: 5, look_at: null }] : [] };
      }
      if (/SELECT created_at FROM homeroom_bot_runs WHERE id = \$1/.test(text)) return { rows: runAt ? [{ created_at: runAt }] : [] };
      return { rows: [] };
    },
  };
  const dm = {
    hasBot: dmSvc.hasBot,
    requestLine: dmSvc.requestLine,
    askedLine: dmSvc.askedLine,
    async requestStart() { return null; },
    async sendDm(_pool, args) {
      sent.push(args);
      return sendResult === undefined ? { conversationId: 5, messageId: 950, duplicate: false } : sendResult;
    },
    async setQuestionState(_pool, messageId, patch, opts) { moved.push([messageId, patch, opts.userId]); },
  };
  return { pool, dm, sent, queries, moved, settings: { mode: 'shadow' } };
}

const maker = { userId: 7, username: 'ada', hasPlatformAccess: true, issueTitle: 'First version of Flat 4B Chores', firstVersion: true, askedText: 'A chores rota for our flat' };
const flat = { id: 21, slug: 'flat-4b-chores', name: 'Flat 4B Chores' };

test('B6: Build it moves the request\'s card under the plan, read from the plan\'s run, and the card above stops being drawn', async () => {
  const { pool, dm, sent, queries, moved, settings } = underPlanDeps({ existing: { messageId: 800 } });
  const out = await activity.cardUnderPlan(pool, {
    app: { ...flat, icon_emoji: '🧹' }, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings, deps: { dm },
  });
  assert.deepEqual(out, { conversationId: 5, messageId: 950, duplicate: false });
  assert.equal(sent.length, 1, 'one card, under the plan');
  const [card] = sent;
  assert.equal(card.idempotencyKey, 'hrbot-activity-run-61', 'the key catching up gives the same run\'s build: never two messages');
  // #4392: drawn over the app's card (bot-thanks-card.tsx), and the inbox's
  // preview. One story: what is next, not a thanks.
  assert.equal(card.content, 'Building it now. I\'ll tell you when it\'s ready to try.');
  assert.equal(card.content, activity.thanksText());
  assert.ok(!/—/.test(card.content));
  assert.deepEqual(card.metadata, {
    kind: 'activity', appSlug: 'flat-4b-chores', appName: 'Flat 4B Chores', issueNumber: 1,
    issueTitle: 'First version of Flat 4B Chores', firstVersion: true, askedText: 'A chores rota for our flat',
    lookAt: '2026-10-04T10:02:00.123Z', thanks: true, appEmoji: '🧹',
  }, 'read from the run the plan came from; no startedAt, so its time counts from the tap; drawn as the thanks, with its icon');
  assert.equal(card.moment, undefined, 'a card rings nothing (homeroom-bot-dm.js MOMENTS has no activity)');
  assert.equal(dmSvc.momentOf(card.metadata), null);
  const insert = queries.find(([sql]) => /INSERT INTO homeroom_bot_dm_messages/.test(sql));
  assert.deepEqual(insert[1], [950, 7, 5, 21, 1, 'activity'], 'it is the request\'s card now');
  const removed = queries.find(([sql]) => /DELETE FROM homeroom_bot_dm_messages WHERE message_id = \$1 AND kind = \$2/.test(sql));
  assert.deepEqual(removed[1], [800, 'activity'], 'the card above is not the request\'s any more');
  assert.deepEqual(moved, [[800, { movedTo: 950 }, 7]], 'and says where it went, on every device');
});

test('one story: a plan in its request\'s thread is answered there: the card stays its first message, and a quiet line says what is next', async () => {
  const { pool, dm, sent, moved, settings } = underPlanDeps({ existing: { messageId: 800 } });
  const realQuery = pool.query;
  pool.query = async (sql, params) => (/SELECT thread_root_id FROM conversation_messages WHERE id = \$1/.test(String(sql))
    ? { rows: [{ thread_root_id: 800 }] } : realQuery(sql, params));
  const steps = [];
  dm.noteStep = async (_pool, args) => { steps.push(args); return { messageId: 990 }; };
  const out = await activity.cardUnderPlan(pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings, deps: { dm },
  });
  assert.deepEqual(out, { messageId: 800, conversationId: 5, duplicate: true, continued: true }, 'the same card');
  assert.equal(sent.length, 0, 'no second card');
  assert.deepEqual(moved, [], 'the card does not move');
  assert.equal(steps.length, 1);
  assert.equal(steps[0].content, 'Building it now. I\'ll tell you when it\'s ready to try.');
  assert.equal(steps[0].key, 'hrbot-step-go-61');
});

test('B6: a card already under the plan carries on; with none, Build it gives the request one; never for somebody the bot does not DM', async () => {
  const under = underPlanDeps({ existing: { messageId: 960 } });
  const kept = await activity.cardUnderPlan(under.pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings: under.settings, deps: { dm: under.dm },
  });
  assert.deepEqual(kept, { messageId: 960, conversationId: 5, duplicate: true, continued: true });
  assert.equal(under.sent.length, 0);
  assert.equal(under.moved.length, 0);

  const none = underPlanDeps();
  assert.equal((await activity.cardUnderPlan(none.pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings: none.settings, deps: { dm: none.dm },
  })).messageId, 950);
  assert.equal(none.sent.length, 1);
  assert.equal(none.sent[0].metadata.thanks, true);
  assert.equal(none.sent[0].metadata.appEmoji, undefined, 'no icon yet: the row draws its first letter');
  assert.ok(!none.queries.some(([sql]) => /DELETE FROM homeroom_bot_dm_messages/.test(sql)), 'nothing to move');
  assert.equal(none.moved.length, 0);

  const off = underPlanDeps({ existing: { messageId: 800 } });
  assert.equal(await activity.cardUnderPlan(off.pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: { ...maker, hasPlatformAccess: false }, bot, settings: off.settings, deps: { dm: off.dm },
  }), null);
  assert.equal(off.sent.length + off.moved.length, 0);

  const gone = underPlanDeps({ existing: { messageId: 800 }, runAt: null });
  assert.equal(await activity.cardUnderPlan(gone.pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings: gone.settings, deps: { dm: gone.dm },
  }), null, 'no run to read it from: the card stays where it is');
  assert.equal(gone.sent.length + gone.moved.length, 0);

  const refused = underPlanDeps({ existing: { messageId: 800 }, sendResult: null });
  assert.equal(await activity.cardUnderPlan(refused.pool, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings: refused.settings, deps: { dm: refused.dm },
  }), null);
  assert.equal(refused.moved.length, 0, 'the card above stays until one is under the plan');
  const thrown = await activity.cardUnderPlan({ async query() { throw new Error('database gone'); } }, {
    app: flat, issueNumber: 1, runId: 61, planMessageId: 900, requester: maker, bot, settings: refused.settings, deps: { dm: refused.dm },
  });
  assert.equal(thrown, null, 'Build it is decided by then: a card that cannot move never undoes it');
});

test('B6: Build it moves the card once it is decided, before the tray hears; Change something leaves the card where it is', () => {
  const source = read('src/services/homeroom-bot-dm.js');
  const body = source.slice(source.indexOf('async function decidePlanTap('), source.indexOf('async function changePlan('));
  const answered = body.indexOf("status: 'answered', chosen: 'build', answer: BUILD_IT");
  const move = body.indexOf("require('./homeroom-bot-activity').cardUnderPlan(pool, {");
  const tray = body.indexOf("require('./bot-work-changed').noteWorkChanged(user.id, deps)");
  assert.ok(answered > -1 && move > answered && tray > move, 'after the plan reads "Building it", before the viewer\'s pages re-read');
  assert.match(body, /if \(app && requester && Number\(requester\.userId\) === Number\(user\.id\) && bot\) \{/,
    'only for the person the plan was for');
  assert.match(body, /runId: Number\(card\.run_id\), planMessageId: Number\(action\.message_id\),/);
  assert.match(body.slice(move - 400, move), /try \{/, 'never a reason the tap fails');
  const change = source.slice(source.indexOf('async function changePlan('), source.indexOf('async function waitingPlan('));
  assert.doesNotMatch(change, /cardUnderPlan/, 'a plan being changed is not a build: its card keeps following the request');
});

test('B6: a card going says how long its step usually takes, beside how long so far', () => {
  const row = { message_id: 31, created_at: '2026-10-04T10:03:00Z', slug: 'flat-4b-chores', issue_number: 1 };
  const entry = {
    project: 'flat-4b-chores', number: 1, firstVersion: true, stage: 'building', step: 4, of: 7, stepName: 'Building',
    doing: 'building it', since: '2026-10-04T10:06:00.000Z', typicalMinutes: { from: 10, to: 25 },
  };
  assert.deepEqual(activity.cardOf(row, entry).typicalMinutes, { from: 10, to: 25 }, 'progress.typicalMinutes, as the bot answers "how long?"');
  assert.equal('typicalMinutes' in activity.cardOf(row, { ...entry, typicalMinutes: undefined }), false, 'a step that waits on somebody has none');
  assert.equal('typicalMinutes' in activity.cardOf(row, { ...entry, typicalMinutes: { from: 'x', to: 3 } }), false);
  assert.deepEqual(activity.demoState({ working: 41 }).cards[0].typicalMinutes, { from: 10, to: 25 }, 'the staging demo shows it too');

  const { normalizeBotActivity } = loadTsx(API);
  const [kept, odd, done] = normalizeBotActivity({
    cards: [
      { messageId: 31, state: 'working', step: 4, of: 7, typicalMinutes: { from: 10, to: 25 }, links: {} },
      { messageId: 32, state: 'working', typicalMinutes: { from: 30, to: 5 }, links: {} },
      { messageId: 33, state: 'done', outcome: 'proposed', typicalMinutes: { from: 10, to: 25 }, links: {} },
    ],
  });
  assert.deepEqual(kept.typicalMinutes, { from: 10, to: 25 });
  assert.equal('typicalMinutes' in odd, false, 'whole minutes, the shorter first');
  assert.equal('typicalMinutes' in done, false, 'only while it is going');

  const { typicalText } = loadTsx(CARD);
  // One request, one story: "Building · step 3 of 6 · usually 10 to 25 min".
  assert.equal(typicalText({ from: 10, to: 25 }), 'usually 10 to 25 min');
  assert.equal(typicalText({ from: 3, to: 3 }), 'usually about 3 min');
  assert.equal(typicalText(null), null);
  const html = draw({
    meta: { ...META, issueNumber: 1, issueTitle: null, firstVersion: true, appName: 'Flat 4B Chores' },
    card: working({ step: 4, of: 7, stepName: 'Building', typicalMinutes: { from: 10, to: 25 }, startedAt: minutesAgo(11) }),
  });
  assert.match(html, /data-bot-activity-eyebrow="">Building · step 4 of 7</);
  assert.match(html, /<span role="status">Building it<\/span><span> · usually 10 to 25 min<\/span><span> · 11m so far<\/span>/);
  assert.match(html, />Open request<\/a>/);
  assert.doesNotMatch(draw({ card: working() }), /usually/, 'nothing said without a range');
});

test('B6: a thread leaves out a card Build it moved under its plan, and the client keeps where it went', () => {
  const { isMovedActivity } = loadTsx(CARD);
  const message = (meta, extra = {}) => ({
    id: 800, sender: { id: 1, username: 'homeroom_bot', bot: true }, content: 'words', metadata: { homeroomBot: { ...META, ...meta } }, ...extra,
  });
  assert.equal(isMovedActivity(message({ movedTo: 950 })), true);
  assert.equal(isMovedActivity(message({})), false, 'a card that follows its request is drawn');
  assert.equal(isMovedActivity(message({ kind: 'plan', movedTo: 950 })), false, 'only an activity card moves');
  assert.equal(isMovedActivity(message({ movedTo: 950 }, { sender: { id: 2, username: 'ada' } })), false);
  const { normalizeBotMeta } = loadTsx(API);
  assert.equal(normalizeBotMeta({ homeroomBot: { kind: 'activity', movedTo: 950 } }).homeroomBot.movedTo, 950);
  assert.equal('movedTo' in normalizeBotMeta({ homeroomBot: { kind: 'activity', movedTo: 'x' } }).homeroomBot, false);
  const screen = read('frontend/src/features/messages/index.tsx');
  // 14 Nov 2026: a first version's cards are replies of its own thread,
  // read there as the stream they were: the moved card is not among the
  // replies drawn (nor one whose step its plan carries).
  assert.match(screen, /const carried = \(message: ConversationMessage\) => botChat && !cardId\s+&& \(flatPlans\.hidden\.has\(message\.id\) \|\| isMovedActivity\(message\)\);/);
  assert.match(screen, /\.\.\.replies\.filter\(\(message\) => !carried\(message\)\)\.map\(\(message\) => \(\{ kind: 'reply' as const, message \}\)\),/,
    'left out before the rows are ordered and grouped, so the row after it is drawn as it would be');
  assert.match(screen, /import \{ BotActivitySync, isActivityMessage, isMovedActivity \} from '\.\/bot-activity';/);
});

// ── #6806: once a first version is live, no stray "Reading it." ──

// The pool allowanceDeps builds, answering the two reads a live first
// version's thread adds: its project's first version (firstVersionsLive),
// and whether a live look ever began after the card (noteReading's `again`).
function liveFirstVersionDeps({ liveAt = '2026-11-18T10:00:00Z', issueNumber = 1, looked = false, existing = true } = {}) {
  const deps = allowanceDeps({ low: false, existing });
  const real = deps.pool.query.bind(deps.pool);
  deps.pool.query = async (sql, params) => {
    const text = String(sql);
    if (/FROM homeroom_bot_first_versions fv/.test(text)) {
      return { rows: liveAt ? [{ app_id: 11, issue_number: issueNumber, live_at: liveAt }] : [] };
    }
    if (/SELECT EXISTS \(SELECT 1 FROM homeroom_bot_runs r JOIN conversation_messages m/.test(text)) {
      return { rows: [{ any: looked }] };
    }
    return real(sql, params);
  };
  return deps;
}

test('#6806: a live first version\'s thread says nothing when a look begins on its own', async () => {
  const { pool, dm, steps, settings } = liveFirstVersionDeps();
  const out = await activity.startCard(pool, { app, issueNumber: 1, requester: maker, bot, jobKey: 345, reason: 'changed', settings, deps: { dm } });
  assert.deepEqual(out, { messageId: 800, conversationId: 5, duplicate: true, continued: true }, 'the card still follows the look');
  assert.deepEqual(steps.filter((s) => s.step === 'reading'), [], 'no stray "Reading it." under the live buttons');
});

test('#6806: the line after the person answers is still said on a live first version', async () => {
  const { pool, dm, steps, settings } = liveFirstVersionDeps({ looked: true });
  await activity.startCard(pool, { app, issueNumber: 1, requester: maker, bot, jobKey: 345, reason: 'dm_answer', settings, deps: { dm } });
  const reading = steps.filter((s) => s.step === 'reading');
  assert.equal(reading.length, 1);
  assert.equal(reading[0].content, 'Reading it again with your answer.');
});

test('#6806: a first version that is not live yet keeps its "Reading it."', async () => {
  const { pool, dm, steps, settings } = liveFirstVersionDeps({ liveAt: null });
  await activity.startCard(pool, { app, issueNumber: 1, requester: maker, bot, jobKey: 345, reason: 'changed', settings, deps: { dm } });
  const reading = steps.filter((s) => s.step === 'reading');
  assert.equal(reading.length, 1);
  assert.equal(reading[0].content, 'Reading it.');
});

test('#6806: a live first version\'s new card still opens with "Reading it.", before the plan', async () => {
  const { pool, dm, steps, sent, settings } = liveFirstVersionDeps({ existing: false });
  await activity.startCard(pool, { app, issueNumber: 1, requester: maker, bot, jobKey: 345, reason: 'changed', settings, deps: { dm } });
  assert.equal(sent.length, 1, 'the card itself is still sent');
  const reading = steps.filter((s) => s.step === 'reading');
  assert.equal(reading.length, 1);
  assert.equal(reading[0].content, 'Reading it.');
});

test('#6806: the bot\'s own post on a request does not queue a look', () => {
  const issueAt = (ms) => ({ number: 12, state: 'open', createdAt: '2026-11-18T09:00:00Z', updatedAt: new Date(ms).toISOString() });
  const seen = '2026-11-18T09:30:00Z';
  const ownPostMs = Date.parse('2026-11-18T10:00:00Z');
  const lastRun = { thread_seen_at: seen };

  // The comment's insert moved updated_at a second later, and nobody said
  // anything on Homeroom since the last read: nothing to read.
  assert.equal(homeroomBot.classifyIssue({
    issue: issueAt(ownPostMs + 1000), lastRun, ownPostAt: new Date(ownPostMs).toISOString(),
  }).reason, 'unchanged');

  // A person's message past the last read is still a change.
  const byThread = homeroomBot.classifyIssue({
    issue: issueAt(ownPostMs + 1000), lastRun, ownPostAt: new Date(ownPostMs).toISOString(),
    threadLastAt: new Date(ownPostMs + 2000).toISOString(),
  });
  assert.equal(byThread.reason, 'changed');
  assert.equal(byThread.changedBy, 'discussion');

  // A title or text edit a minute after the post is not the post's doing.
  const later = homeroomBot.classifyIssue({
    issue: issueAt(ownPostMs + 60 * 1000), lastRun, ownPostAt: new Date(ownPostMs).toISOString(),
  });
  assert.equal(later.reason, 'changed');
  assert.equal(later.changedBy, 'github');

  // A caller that reads no own posts (the older-requests order) behaves as
  // it did: the issue moved, so it is read.
  assert.equal(homeroomBot.classifyIssue({ issue: issueAt(ownPostMs + 1000), lastRun }).reason, 'changed');
});

// T2.12 (19 Nov 2026): a card about its request's newest look says what the
// request's stored work state says; an older look's card keeps its own.
test('T2.12: a card on the newest look reads its request\'s stored row', () => {
  const act = require('../src/services/homeroom-bot-activity');
  const asked = { run_id: 40, verdict: 'question' };
  assert.equal(act.outcomeFor(asked, null), 'question', 'no row: the run says it');
  // The question was answered and its reply is being read: the card works.
  assert.equal(act.outcomeFor(asked, { stage: 'reading', line: { code: 'reply' }, runId: 40 }), null);
  // A newer look than this card's: the row is not about it.
  assert.equal(act.outcomeFor(asked, { stage: 'reading', runId: 41 }), 'question');
  assert.equal(act.outcomeFor({ ...asked, next_at: '2026-11-19T10:00:00Z' }, { stage: 'reading', runId: 40 }), 'question');
  // A stop and a hand-back by the row's words.
  const built = { run_id: 40, verdict: 'ready', build_ok: false, build_error: 'no plan could be written' };
  assert.equal(act.outcomeFor(built, { stage: 'planning', line: { code: 'retry_plan' }, runId: 40 }), null, 'its plan is tried again');
  assert.equal(act.outcomeFor(built, { stage: 'stopped', reason: 'build_failed', runId: 40 }), 'build_failed');
  assert.equal(act.outcomeFor({ run_id: 40, verdict: 'empty' }, { stage: 'waiting_for_you', why: 'needs_detail', cause: 'blocked', runId: 40 }), 'blocked');
  assert.equal(act.outcomeFor({ run_id: 40, verdict: 'ready', proposal_session_id: 9, proposal_status: 'archived' },
    { stage: 'stopped', reason: 'change_closed', runId: 40 }), 'closed');
  // A build that became a change keeps its ending while a second look on the
  // same card reads (B4, WP1): work still going never undoes a change's state.
  const proposedRun = { run_id: 40, verdict: 'ready', build_ok: true, proposal_session_id: 9, proposal_status: 'promoted', told: false };
  assert.equal(act.outcomeFor(proposedRun, { stage: 'reading', runId: 40 }), 'checking');
  assert.equal(act.outcomeFor({ ...proposedRun, told: true }, { stage: 'building', runId: 40 }), 'proposed');
});

// The one rule (frontend/src/lib/work-state.ts): the stored row gives the
// word on every surface. A request whose row said "Stopped: its tests still
// fail" (Homeroom bot gave up fixing its change's tests) had no case in the
// cards' mapping, so its card fell through to its run's own record and read
// "Testing". The request's row here is the one the server stores and sends
// (tests/lib/stored-row.js); the card is the server's own (cardOf), drawn by
// the client's own component.
test('a card whose request\'s row says the bot stopped fixing its tests says Stopped, never Testing', () => {
  const { storedRow, storedChange } = require('./lib/stored-row');
  const { message } = require('./lib/platform-i18n');
  const row = {
    message_id: 31, created_at: '2026-10-02T10:30:00Z', slug: 'ear-trainer', issue_number: 12,
    run_id: 40, verdict: 'ready', build_ok: true, run_at: '2026-10-02T10:40:00Z',
    proposal_session_id: 51, proposal_status: 'promoted', proposal_at: '2026-10-02T10:53:00Z',
    // Neither the ready card nor the "needs a look" message has gone out.
    told: false, needs_look: false,
  };
  const failing = storedChange({ id: 51, checks: { state: 'failing', phase: 'done', failing: 2 } });
  // The fix's own look is the request's newest run, not this card's.
  const stopped = storedRow({ stage: 'stopped', reason: 'fix_stopped', change: failing, runId: 44 });
  assert.equal(stopped.words.stage.id, 'core:work.reason.fixStopped');
  const card = activity.cardOf(row, null, { work: stopped });
  assert.equal(card.state, 'done');
  assert.equal(card.outcome, 'needs_look', 'not "checking"');
  const html = draw({ card: JSON.parse(JSON.stringify(card)) });
  assert.match(html, new RegExp(`data-bot-activity-eyebrow="">${message('messages:bot.state.stopped')}<`));
  assert.ok(html.includes(message('messages:bot.state.line.needsLook')), html);
  assert.ok(!html.includes(message('messages:bot.state.testing')), 'never Testing under a request that stopped');
  // The same when this card's run is the request's newest.
  assert.equal(activity.cardOf(row, null, { work: { ...stopped, runId: 40 } }).outcome, 'needs_look');
  assert.equal(activity.outcomeFromWork(stopped), 'needs_look');
  // Still being tested, by the row: Testing, as before.
  const checking = storedRow({ stage: 'checking', change: storedChange({ id: 51, checks: { state: 'pending', phase: 'running', failing: null } }), runId: 40 });
  const going = activity.cardOf(row, null, { work: checking });
  assert.equal(going.outcome, 'checking');
  assert.match(draw({ card: JSON.parse(JSON.stringify(going)) }), new RegExp(`data-bot-activity-eyebrow="">${message('messages:bot.state.testing')}<`));
  // Another change than the one this card's run proposed: the card's own record.
  const other = storedRow({ stage: 'stopped', reason: 'fix_stopped', change: storedChange({ id: 77 }), runId: 44 });
  assert.equal(activity.cardOf(row, null, { work: other }).outcome, 'checking');
});
