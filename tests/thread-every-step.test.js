'use strict';

// One thread, every step (4 Dec 2026): what a private thread with Homeroom
// bot draws for the changes going in it, without a browser and without a
// database (the server's side of the same contract is pinned by
// tests/homeroom-bot-mayor.test.js and the *-postgres suites).
//
// What this pins:
//   1. The head lines: one per change, what waits for the reader first, one
//      open with its five steps, the turn as the one tag, past three a
//      summary. Nothing with no change.
//   2. The plan card: its buttons by what the plan allows, and what stays
//      on it once it is settled. A card without `planOffer` is not one.
//   3. The pressed line.
//   4. The vote card once the reader approved: its approvals, Nudge, and
//      the public thread.
//   5. The draft's card and the Editor button.
//   6. Earlier cards of one request fold; an open one never does.
//   7. The thread page mounts all of it, and the catalog has its words.
//
// Run with: node --test tests/thread-every-step.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DIR = 'frontend/src/features/messages';
const CHANGES = `${DIR}/thread-changes.tsx`;
const PLAN = `${DIR}/bot-plan-offer.tsx`;
const PRESSED = `${DIR}/bot-pressed.tsx`;
const DRAFT = `${DIR}/draft-changes-card.tsx`;
const EDITOR = `${DIR}/editor-button.tsx`;
const NUDGE = `${DIR}/bot-nudge.tsx`;
const EARLIER = `${DIR}/earlier-cards.tsx`;
const READY = `${DIR}/bot-ready.tsx`;

const plain = (value) => JSON.parse(JSON.stringify(value));
const draw = (file, name, props) => renderToHtml(createElement(loadTsx(file)[name], props));
const count = (html, needle) => html.split(needle).length - 1;

const APP = { slug: 'sample-garden', name: 'Sample Garden' };
const BOT = { id: 1, username: 'homeroom-bot', bot: true };
const change = (over) => ({ key: 'request:12', kind: 'request', title: 'Night theme', app: APP, step: 'build', turn: 'building', busy: true, ...over });

test('a head line is one change as the server said it; what it cannot draw is dropped', () => {
  const { threadChangesOf, MAX_THREAD_CHANGES } = loadTsx(CHANGES);
  assert.deepEqual(threadChangesOf(null), []);
  assert.deepEqual(threadChangesOf({ changes: [] }), []);
  const list = threadChangesOf([
    change({ number: 12, href: '#app/sample-garden/dev/issues/12', sessionId: 30, waitingOn: ['@maya', 'ravi', '', 4, 'li', 'zed'], more: 2, needed: 3, missing: 2, extra: 'x' }),
    change({ key: 'request:12', title: 'A second line under the same key' }),
    change({ key: 'plan:5', kind: 'plan', step: 'plan', turn: 'you', busy: false, actionId: 5, href: 'https://example.test/elsewhere' }),
    change({ key: 'draft:9', kind: 'draft', step: 'build', turn: 'editing', busy: false, draftId: 9, changes: 2, pending: 0 }),
    change({ key: 'no-title', title: '   ' }),
    change({ key: 'new-step', step: 'review' }),
    change({ key: 'new-turn', turn: 'thinking' }),
    change({ key: 'new-kind', kind: 'poll' }),
    'not a line',
  ]);
  assert.deepEqual(plain(list), [
    { key: 'request:12', kind: 'request', title: 'Night theme', app: APP, step: 'build', turn: 'building', busy: true,
      number: 12, href: '#app/sample-garden/dev/issues/12', sessionId: 30, waitingOn: ['maya', 'ravi', 'li'], more: 2, needed: 3, missing: 2 },
    { key: 'plan:5', kind: 'plan', title: 'Night theme', app: APP, step: 'plan', turn: 'you', busy: false, actionId: 5 },
    { key: 'draft:9', kind: 'draft', title: 'Night theme', app: APP, step: 'build', turn: 'editing', busy: false, draftId: 9, changes: 2, pending: 0 },
  ], 'a public thread\'s link never leaves the app, and a second line under one key is not drawn');
  const many = threadChangesOf(Array.from({ length: 30 }, (_, i) => change({ key: `request:${i + 1}` })));
  assert.equal(many.length, MAX_THREAD_CHANGES);

  // The thread's state carries them (GET …/threads/:rootId), and reads none from an older server.
  const bar = loadTsx(`${DIR}/private-thread-bar.tsx`);
  const state = bar.privateThreadStateOf({ state: 'open', kind: 'ask', app: APP, mine: true, changes: [change({})] });
  assert.equal(state.changes.length, 1);
  assert.equal(bar.hasThreadChanges(state), true);
  assert.equal(bar.hasThreadChanges(bar.privateThreadStateOf({ state: 'open', kind: 'ask', app: APP, mine: true })), false);
  assert.equal(bar.hasThreadChanges(null), false);
  const source = read(`${DIR}/private-thread-bar.tsx`);
  assert.match(source, /export const PRIVATE_THREAD_EVENT = 'private-thread-changed';/);
  assert.match(source, /window\.addEventListener\(PRIVATE_THREAD_EVENT, /, 'a new card in the thread reads where its changes stand again');
  assert.match(source, /window\.addEventListener\(LIVE_DRAFT_EVENT, /);
});

test('whose turn it is, in the one tag: the reader\'s asks, the bot at work turns, the rest is plain', () => {
  const { orderChanges, turnState, turnLine, stepStates, changesTally, CHANGE_STEPS } = loadTsx(CHANGES);
  const list = [change({ key: 'a' }), change({ key: 'b', turn: 'you', busy: false }), change({ key: 'c', turn: 'live', step: 'live', busy: false }), change({ key: 'd', turn: 'you', busy: false })];
  assert.deepEqual(orderChanges(list).map((c) => c.key), ['b', 'd', 'a', 'c'], 'what waits for the reader first, then the server\'s order');
  assert.deepEqual(plain(changesTally(list)), { all: 4, going: 3, needYou: 2 });

  assert.equal(turnState('you'), 'needs');
  assert.equal(turnState('planning'), 'working');
  assert.equal(turnState('building'), 'working');
  for (const turn of ['waiting', 'line', 'paused', 'posted', 'editing', 'live']) assert.equal(turnState(turn), 'plain', turn);

  const say = (c) => { const line = turnLine(c); return message(line.id, line.values); };
  assert.equal(say({ turn: 'you' }), 'Your turn');
  assert.equal(say({ turn: 'planning' }), 'Bot is planning');
  assert.equal(say({ turn: 'building' }), 'Bot is building');
  assert.equal(say({ turn: 'waiting' }), 'Waiting on votes');
  assert.equal(say({ turn: 'waiting', waitingOn: ['maya'] }), 'Waiting on maya');
  assert.equal(say({ turn: 'waiting', waitingOn: ['maya', 'ravi'] }), message('messages:threadChanges.turn.waitingOnMore', { name: 'maya', count: 1 }));
  assert.equal(say({ turn: 'waiting', waitingOn: ['maya', 'ravi'], more: 3 }), message('messages:threadChanges.turn.waitingOnMore', { name: 'maya', count: 4 }),
    'the names after the first and the ones not named');
  assert.match(say({ turn: 'waiting', waitingOn: ['maya', 'ravi'], more: 3 }), /maya.*4/);
  assert.equal(say({ turn: 'line' }), message('messages:threadChanges.turn.line'));
  assert.equal(say({ turn: 'paused' }), 'Paused');
  assert.equal(say({ turn: 'posted' }), message('messages:threadChanges.turn.posted'));
  assert.equal(say({ turn: 'editing' }), message('messages:threadChanges.turn.editing'));
  assert.equal(say({ turn: 'live' }), 'Live');

  assert.deepEqual([...CHANGE_STEPS], ['ask', 'plan', 'build', 'vote', 'live']);
  const states = (c) => stepStates(c).map((s) => s.state).join(' ');
  assert.equal(states({ step: 'plan', turn: 'you', busy: false }), 'done now next next next', 'asking is the thread itself');
  assert.equal(states({ step: 'vote', turn: 'waiting', busy: false }), 'done done done now next');
  assert.equal(states({ step: 'live', turn: 'building', busy: true }), 'done done done done now', 'still going live');
  assert.equal(states({ step: 'live', turn: 'live', busy: false }), 'done done done done done');
});

test('the head draws one line a change, one of them open, and nothing with no change', () => {
  assert.equal(draw(CHANGES, 'ThreadChanges', { changes: [] }), '');
  assert.equal(draw(CHANGES, 'ThreadChanges', { changes: null }), '');

  const one = draw(CHANGES, 'ThreadChanges', { changes: [change({ step: 'vote', turn: 'waiting', busy: false, waitingOn: ['maya'], href: '#app/sample-garden/dev/issues/12' })] });
  assert.match(one, /^<div class="thread-changes" data-thread-changes="" data-thread-changes-count="1" role="group" aria-label="Changes in this thread">/);
  assert.match(one, /<div class="thread-change" data-thread-change="request" data-step="vote" data-turn="waiting" data-open="">/);
  assert.match(one, /<span class="thread-change-title" title="Night theme">Night theme<\/span><span class="thread-change-app">Sample Garden<\/span>/);
  assert.match(one, /<button type="button" aria-expanded="true" data-thread-change-toggle="" class="thread-change-head">/);
  assert.match(one, /<span data-state-tag="plain" class="one-tag[^"]* thread-change-turn" data-thread-change-turn=""><span class="one-tag-words">Waiting on maya<\/span>/);
  assert.equal(count(one, 'data-step-key='), 5);
  assert.match(one, /<li class="thread-change-step" data-step-key="vote" data-state="now" aria-current="step">/);
  assert.match(one, /<li class="thread-change-step" data-step-key="build" data-state="done">/);
  assert.match(one, /<li class="thread-change-step" data-step-key="live" data-state="next">/);
  assert.match(one, /<a class="thread-change-open" href="#app\/sample-garden\/dev\/issues\/12" data-thread-change-open="">Open public thread<\/a>/);
  assert.doesNotMatch(one, /data-thread-changes-more/, 'three lines or fewer need no summary');

  // A plan nobody agreed has no public thread yet, and is the reader's.
  const plan = draw(CHANGES, 'ThreadChanges', { changes: [change({ key: 'plan:5', kind: 'plan', step: 'plan', turn: 'you', busy: false })] });
  assert.match(plan, /data-thread-change="plan" data-step="plan" data-turn="you" data-open=""/);
  assert.match(plan, /<span data-state-tag="needs" class="one-tag one-tag-strong thread-change-turn" data-thread-change-turn=""><span class="one-tag-words">Your turn<\/span><\/span>/,
    'the reader\'s turn is the tag\'s needs state');
  assert.doesNotMatch(plan, /data-thread-change-open/);

  // Two: the reader's comes first and is the open one; the other is folded to its step and turn.
  const two = draw(CHANGES, 'ThreadChanges', { changes: [change({}), change({ key: 'plan:5', kind: 'plan', title: 'Bigger buttons', step: 'plan', turn: 'you', busy: false })] });
  assert.ok(two.indexOf('Bigger buttons') < two.indexOf('Night theme'));
  assert.equal(count(two, 'data-open=""'), 1);
  assert.equal(count(two, 'data-thread-change-steps'), 1, 'one line open at a time');
  assert.equal(count(two, 'data-thread-change-turn'), 2, 'every line says whose turn it is');
  // A live change says Live once, by its tag: no step word beside it.
  const done = draw(CHANGES, 'ThreadChanges', { changes: [change({ key: 'z', step: 'live', turn: 'live', busy: false })] });
  assert.equal(count(done, 'data-thread-change-stepword'), 0);
  assert.equal(count(two, 'data-thread-change-stepword'), 2, 'any other line keeps its step word');

  // Past three the head says how many, and how many need the reader.
  const many = draw(CHANGES, 'ThreadChanges', { changes: [
    change({ key: 'a' }), change({ key: 'b', turn: 'you', busy: false }), change({ key: 'c' }), change({ key: 'd' }), change({ key: 'e', step: 'live', turn: 'live', busy: false }),
  ] });
  assert.equal(count(many, 'data-thread-change="'), 3);
  assert.match(many, /data-thread-changes-count="5"/);
  assert.match(many, /<span class="thread-changes-sum">4 changes going · 1 needs you<\/span>/);
  assert.match(many, /<button type="button" aria-expanded="false" data-thread-changes-all="" class="thread-changes-all">Show all<\/button>/);
  assert.equal(message('messages:threadChanges.going', { count: 1 }), '1 change going');
  assert.equal(message('messages:threadChanges.needYou', { count: 2 }), '2 need you');
  assert.equal(message('messages:threadChanges.showFewer'), 'Show fewer');

  // The tag is the shared one: this file draws no tag of its own.
  const source = read(CHANGES);
  assert.match(source, /import \{ StateTag, type TagState \} from '@\/components\/ui\/state-tag';/);
  assert.doesNotMatch(source, /<button/, 'its buttons are the Button primitive');
});

const offer = (homeroomBot, over = {}) => ({
  id: 900, conversationId: 41, sender: BOT, createdAt: '2026-12-04T10:00:00.000Z',
  content: 'Here is what I would build on Sample Garden.\n\n**Sample Garden** · new request: Night theme\n\nA dark look for the whole app.',
  metadata: { homeroomBot: { kind: 'confirm', status: 'open', appSlug: 'sample-garden', appName: 'Sample Garden', actionId: 5, ...homeroomBot } },
  ...over,
});
const HEAD = { before: 'Here is what I would build on Sample Garden.', appName: 'Sample Garden', title: 'Night theme', rest: 'A dark look for the whole app.' };
const PLAN_OFFER = { title: 'Night theme', steps: ['Add a Night theme switch to Settings', 'Darken every screen when it is on'], editor: true };

test('the plan card: the request and its plan, with the buttons the plan allows', () => {
  const { planOfferOf, planOfferState, planRequestHref, repeatsHeading } = loadTsx(PLAN);
  assert.deepEqual(plain(planOfferOf(offer({ planOffer: PLAN_OFFER }))), PLAN_OFFER);
  assert.equal(planOfferOf(offer({})), null, 'an offer sent before the plan card keeps its two buttons');
  assert.equal(planOfferOf(offer({ planOffer: PLAN_OFFER, kind: 'chat' })), null);
  assert.equal(planOfferOf(offer({ planOffer: PLAN_OFFER }, { sender: { id: 7, username: 'ada' } })), null, 'only the bot\'s own');
  assert.equal(planOfferOf(offer({ planOffer: PLAN_OFFER }, { deleted: true })), null);

  assert.equal(planOfferState({ status: 'open' }), 'open');
  assert.equal(planOfferState({ status: 'answered' }), 'answered');
  assert.equal(planOfferState({ status: 'closed' }), 'closed');
  assert.equal(planOfferState({ status: 'closed', replaced: true }), 'replaced');
  for (const state of ['filed', 'posted', 'editor', 'declined', 'failed']) {
    assert.equal(planOfferState({ status: 'closed', outcome: { state } }), state);
  }
  assert.equal(planOfferState({ status: 'closed', outcome: { state: 'done', issueNumber: 12 } }), 'filed', 'a card settled before the plan\'s own states');
  assert.equal(planOfferState({ status: 'closed', outcome: { state: 'done' } }), 'done');
  assert.equal(planRequestHref({ appSlug: 'sample-garden', outcome: { state: 'posted', issueNumber: 12 } }), '#app/sample-garden/dev/issues/12');
  assert.equal(planRequestHref({ appSlug: 'sample-garden' }), null);
  assert.equal(repeatsHeading('Here is what I would build.', 'Here is what I would build'), true);
  assert.equal(repeatsHeading('Here is what I would build on Sample Garden.', 'Here is what I would build'), false);
  // The bot's fixed lead says what the heading and the project's name say.
  assert.equal(repeatsHeading('Here is what I would build on Sample Garden.', 'Here is what I would build',
    'Here is what I would build on Sample Garden.'), true);
  assert.equal(repeatsHeading('Search should find ingredients too.', 'Here is what I would build',
    'Here is what I would build on Sample Garden.'), false, 'the model\'s own words stay');

  const card = (meta, over) => draw(PLAN, 'BotPlanOfferCard', { message: offer(meta, over), conversationId: 41, head: HEAD });
  const open = card({ planOffer: PLAN_OFFER });
  assert.match(open, /<div class="bot-plan-offer" data-bot-plan-offer="" data-plan-state="open">/);
  assert.match(open, /<p class="bot-plan-eyebrow">Here is what I would build<\/p>/);
  assert.match(open, /<p class="bot-plan-title" data-plan-offer-title="">Night theme<\/p>/);
  assert.ok(open.includes(`<span data-plan-offer-project="">Sample Garden</span><button type="button" data-plan-offer="wrong" class="bot-plan-wrong">${message('messages:planOffer.changeProject')}</button>`),
    'a project the bot picked can be changed, beside its name');
  assert.equal(message('messages:planOffer.changeProject'), 'Change project');
  assert.match(open, /data-plan-offer-details="">[\s\S]*A dark look for the whole app\./);
  assert.match(open, /<ol class="bot-plan-steps" data-plan-offer-steps=""><li><span class="bot-plan-n" aria-hidden="true">1<\/span><span class="bot-plan-step">Add a Night theme switch to Settings<\/span><\/li>/);
  assert.deepEqual([...open.matchAll(/data-plan-offer="([a-z]+)"/g)].map((m) => m[1]), ['wrong', 'build', 'change', 'post', 'editor']);
  assert.match(open, /data-plan-offer="build" class="messages-bot-primary"><span>Build it<\/span>/);
  assert.match(open, /data-plan-offer="change" class="messages-bot-secondary"><span>Change something<\/span>/);
  assert.match(open, /data-plan-offer="post" class="messages-bot-secondary"><span>Just post it<\/span>/);
  assert.match(open, /data-plan-offer="editor" class="messages-bot-secondary"><span>Work on it in the editor first<\/span>/);

  // No editor where a draft cannot start; a guessed project says so.
  const noEditor = card({ planOffer: { title: 'Night theme', guess: true } });
  assert.doesNotMatch(noEditor, /data-plan-offer="editor"/);
  assert.doesNotMatch(noEditor, /data-plan-offer-steps/);
  assert.ok(noEditor.includes(`<span data-plan-offer-project="">${message('messages:planOffer.projectGuess', { project: 'Sample Garden' })}</span>`));

  // 10 Dec 2026: the project the thread is about, which they chose, is not
  // the bot's to change: no link. The bot's guess always has one.
  const chosen = card({ planOffer: { ...PLAN_OFFER, chosen: true } });
  assert.ok(chosen.includes('<span data-plan-offer-project="">Sample Garden</span></p>'), 'the name stands alone');
  assert.doesNotMatch(chosen, /data-plan-offer="wrong"/);
  assert.doesNotMatch(chosen, /Wrong project|Change project/);
  const guessed = card({ planOffer: { ...PLAN_OFFER, guess: true, chosen: true } });
  assert.ok(guessed.includes(`data-plan-offer="wrong" class="bot-plan-wrong">${message('messages:planOffer.changeProject')}</button>`));
  assert.doesNotMatch(card({ planOffer: PLAN_OFFER, status: 'closed', outcome: { state: 'posted', issueNumber: 12, text: 'Posted.' } }), /data-plan-offer="wrong"/,
    'a settled card offers no change');
  const { offersProjectChange } = loadTsx(PLAN);
  assert.equal(offersProjectChange({}), true, 'a card from before `chosen` keeps it');
  assert.equal(offersProjectChange({ guess: true }), true);
  assert.equal(offersProjectChange({ chosen: true }), false);
  assert.equal(offersProjectChange({ chosen: true, guess: true }), true);
  // What the tap says as theirs reads as a request, not a complaint.
  assert.equal(message('messages:planOffer.changeProjectWords'), 'Put it on another project');
  assert.match(read(PLAN), /label: t\('messages:planOffer\.changeProjectWords'\), style: 'secondary', type: 'prompt', quote: true/);

  // A project the reader has not joined: two answers and Not now.
  const join = card({ planOffer: { ...PLAN_OFFER, join: true } });
  assert.match(join, /data-plan-join=""/);
  assert.deepEqual([...join.matchAll(/data-plan-offer="([a-z]+)"/g)].map((m) => m[1]), ['wrong', 'build', 'post', 'no']);
  assert.ok(join.includes(`data-plan-offer="build" class="messages-bot-primary"><span>${message('messages:planOffer.joinBuild')}</span>`));
  assert.ok(join.includes(`data-plan-offer="no" class="messages-bot-secondary"><span>${message('messages:planOffer.notNow')}</span>`));

  // Settled: the buttons go, and what came of it stays. Posted keeps Build it and the way to its public thread.
  const posted = card({ planOffer: PLAN_OFFER, status: 'closed', outcome: { state: 'posted', issueNumber: 12, text: 'Posted as request #12. Nobody is building it yet.' } });
  assert.match(posted, /data-plan-state="posted"/);
  assert.ok(posted.includes(`<p class="bot-plan-eyebrow">${message('messages:planOffer.headingSettled')}</p>`));
  assert.deepEqual([...posted.matchAll(/data-plan-offer="([a-z]+)"/g)].map((m) => m[1]), ['start', 'open']);
  assert.match(posted, /<a class="bot-plan-link" href="#app\/sample-garden\/dev\/issues\/12" data-plan-offer="open">Open public thread<\/a>/);
  const filed = card({ planOffer: PLAN_OFFER, status: 'closed', outcome: { state: 'filed', issueNumber: 12, text: 'Filed as request #12. I am building it now.' } });
  assert.doesNotMatch(filed, /data-plan-offer="/);
  assert.match(filed, /data-plan-state="filed"/);

  // 8 Dec 2026 (#7527): the filed plan card keeps its own settled line; the
  // explainer with the link lives on the request's new card (messages-bot-track.test.js).
  assert.match(filed, /data-bot-outcome="filed"/);
  assert.ok(filed.includes('Filed as request #12.'), 'the settled line says what it became');
  assert.doesNotMatch(filed, /data-plan-offer-request/);
  assert.doesNotMatch(filed, /was created and Homeroom bot is working on it/, 'the explainer is on the request\'s card');
  const replaced = card({ planOffer: PLAN_OFFER, status: 'closed', replaced: true });
  assert.ok(replaced.includes(`<p class="bot-plan-replaced" data-bot-plan-offer="" data-plan-state="replaced">${message('messages:planOffer.replaced')}</p>`));
  assert.doesNotMatch(replaced, /bot-plan-title/);

  // Every button is the server's to decide, through the one path a bot card's buttons take.
  const source = read(PLAN);
  assert.match(source, /void tapBotAction\(message, \{ id: choice, label: choice, style: 'secondary', type: 'server' \}\)/);
  assert.match(source, /draftStarted\(out\.draft as LiveDraft \| null\);/, 'the editor opens beside the thread');
  assert.match(source, /onClick=\{\(\) => quoteInComposer\(message, conversationId\)\}/, 'Change something is the person\'s own words');
  assert.doesNotMatch(source, /<button/);

  // The row draws it in the offer's place, and an older offer is drawn as before.
  const row = read(`${DIR}/message-row.tsx`);
  assert.match(row, /const planOffer = planOfferOf\(message\);/);
  assert.match(row, /\) : planOffer \? \(\n\s*<BotPlanOfferCard message=\{message\} conversationId=\{conversationId\} head=\{head\} channels=\{channels\} marks=\{marks\} \/>/);
  assert.match(row, /&& !isTwoQuestions\(message\) && !isReadyMessage\(message\) && !planOffer/, 'the old two buttons are not drawn under a plan card');
  assert.match(row, /<BotPressedLine message=\{message\} \/>/);
});

test('the client reads the plan, the pressed mark, the new outcomes and Nudge from a message', () => {
  const api = loadTsx(`${DIR}/api.ts`);
  assert.deepEqual(plain(api.normalizePlanOffer({ title: ' Night theme ', steps: ['One', '', 7, 'Two'], join: 1, editor: true, guess: false, extra: 'x' })),
    { title: 'Night theme', steps: ['One', 'Two'], editor: true });
  assert.deepEqual(plain(api.normalizePlanOffer({ title: 'Night theme', chosen: true })), { title: 'Night theme', chosen: true });
  assert.deepEqual(plain(api.normalizePlanOffer({ title: 'Night theme', chosen: true, guess: true })), { title: 'Night theme', guess: true },
    'a guess is never the thread\'s own project');
  assert.deepEqual(plain(api.normalizePlanOffer({ title: 'Night theme', chosen: 'yes' })), { title: 'Night theme' });
  assert.equal(api.normalizePlanOffer({ steps: ['One'] }), null, 'a plan has a title');
  assert.equal(api.normalizePlanOffer('Night theme'), null);
  assert.deepEqual(plain(api.normalizePressed({ button: 'build', by: 'words', at: 'x' })), { button: 'build', by: 'words' });
  assert.equal(api.normalizePressed({ button: 'build', by: 'tap' }), null);
  assert.equal(api.normalizePressed({ button: 'launch', by: 'words' }), null);
  // A line that only tells keeps its mark, so its request line is drawn as the request's card.
  assert.equal(api.normalizeBotMeta({ homeroomBot: { kind: 'confirm', inform: true } }).homeroomBot.inform, true);
  assert.equal(api.normalizeBotMeta({ homeroomBot: { kind: 'confirm', inform: 'yes' } }).homeroomBot.inform, undefined);
  const source = read(`${DIR}/api.ts`);
  assert.match(source, /const OUTCOME_STATES: ReadonlySet<string> = new Set\(\['done', 'declined', 'failed', 'filed', 'posted', 'editor'\]\);/);
  assert.match(source, /fetch\(`\/api\/conversations\/homeroom-bot\/nudge\/\$\{[^}]+\}`, \{\s*method: 'POST'/);
  assert.match(source, /too_soon/);
});

test('words that pressed a button say so in one line', () => {
  const { pressedLine, pressedOf } = loadTsx(PRESSED);
  const said = (pressed, over) => ({ id: 1, sender: BOT, content: 'On it.', metadata: { homeroomBot: { kind: 'chat', pressed } }, ...over });
  assert.deepEqual(plain(pressedOf(said({ button: 'build', by: 'words' }))), { button: 'build', by: 'words' });
  assert.equal(pressedOf(said(undefined)), null);
  assert.equal(pressedOf(said({ button: 'build', by: 'words' }, { sender: { id: 7, username: 'ada' } })), null);
  assert.equal(message(pressedLine('build')), 'Your words pressed Build it');
  assert.equal(message(pressedLine('post')), 'Your words pressed Just post it');
  assert.equal(message(pressedLine('approve')), 'Your words pressed Approve');
  for (const button of ['no', 'start', 'editor']) assert.match(message(pressedLine(button)), /^Your words pressed /, button);
  assert.equal(draw(PRESSED, 'BotPressedLine', { message: said({ button: 'post', by: 'words' }) }),
    '<p class="bot-pressed" data-bot-pressed="post">Your words pressed Just post it</p>');
  assert.equal(draw(PRESSED, 'BotPressedLine', { message: said(undefined) }), '');
});

test('an approved change that waits on others says its approvals, and offers a nudge and its public thread', () => {
  const { waitingOnOthers, publicThreadHref, ReadyCardView } = loadTsx(READY);
  const next = { soon: false, at: null, missing: 2, waitingOn: ['maya', 'ravi'], more: 0 };
  assert.deepEqual(plain(waitingOnOthers('approved', next, 3)), { yes: 1, needed: 3, names: ['maya', 'ravi'], more: 0 });
  assert.deepEqual(plain(waitingOnOthers('approved', next, null)), { yes: null, needed: null, names: ['maya', 'ravi'], more: 0 }, 'no count without the rule\'s number');
  assert.equal(waitingOnOthers('open', next, 3), null, 'the reader has not approved');
  assert.equal(waitingOnOthers('approved', { ...next, soon: true }, 3), null, 'nothing left but going live');
  assert.equal(waitingOnOthers('approved', { ...next, missing: 0 }, 3), null);
  assert.equal(waitingOnOthers('approved', { ...next, waits: { phrase: 'x' } }, 3), null, 'its approvals are in and it waits on something else');
  assert.equal(publicThreadHref({ appSlug: 'sample-garden', issueNumber: 12 }), '#app/sample-garden/dev/issues/12');
  assert.equal(publicThreadHref({ appSlug: 'sample-garden', issueNumber: 12, firstVersion: true }, 30), '#app/sample-garden/dev/proposals/30');
  assert.equal(publicThreadHref({ appSlug: 'sample-garden' }), null);

  const meta = { kind: 'proposal', status: 'answered', appSlug: 'sample-garden', appName: 'Sample Garden', issueNumber: 12, sessionId: 30,
    ready: { needed: 3 }, goesLive: next, actions: [] };
  const idle = { state: 'idle', said: null, press() {} };
  const view = (props) => renderToHtml(createElement(ReadyCardView, { meta, state: 'approved', actions: [], sessionId: 30, nudge: idle, ...props }));
  const html = view({});
  assert.match(html, /<p class="bot-ready-count" data-bot-ready-count="">1 of 3 approvals<\/p>/);
  assert.match(html, /data-bot-ready-waiting-acts="">/);
  assert.match(html, /<button type="button" data-bot-ready-action="nudge" data-nudge="idle" class="messages-bot-secondary"><span>Nudge them<\/span><\/button>/);
  assert.match(html, /<a class="bot-plan-link" href="#app\/sample-garden\/dev\/issues\/12" data-bot-ready-action="open">Open public thread<\/a>/);
  assert.equal(message('messages:ready.approvals', { yes: 0, count: 1 }), '0 of 1 approval');

  const done = view({ nudge: { state: 'done', said: null, press() {} } });
  assert.match(done, /<button type="button" data-bot-ready-action="nudge" data-nudge="done" disabled="" class="messages-bot-secondary"><span>Nudged<\/span>/,
    'pressed, it cannot be pressed again');
  const soon = view({ nudge: { state: 'soon', said: message('messages:ready.nudgeTooSoon'), press() {} } });
  assert.match(soon, /<p class="messages-bot-answered" role="status" data-nudge-said="soon">Already nudged today\.<\/p>/);
  assert.doesNotMatch(view({ state: 'open' }), /data-bot-ready-count|data-bot-ready-action="nudge"/, 'not before the reader approved');
  // With nobody named there is nobody to nudge; the public thread is still offered.
  const unnamed = view({ meta: { ...meta, goesLive: { ...next, waitingOn: [] } } });
  assert.doesNotMatch(unnamed, /data-bot-ready-action="nudge"/);
  assert.match(unnamed, /data-bot-ready-action="open"/);

  const { nudgeWords, nudgeStands } = loadTsx(NUDGE);
  const say = (...args) => { const words = nudgeWords(...args); return message(words.id, words.values); };
  assert.equal(say('idle', ['@maya']), 'Nudge maya');
  assert.equal(say('idle', ['maya'], 2), 'Nudge them');
  assert.equal(say('busy', ['maya']), message('messages:ready.nudging'));
  assert.equal(say('soon', ['maya']), 'Nudged');
  assert.equal(nudgeStands(1000, 1000 + 23 * 60 * 60 * 1000), true);
  assert.equal(nudgeStands(1000, 1000 + 25 * 60 * 60 * 1000), false);
  assert.equal(nudgeStands(undefined, 5), false);

  // A bot message's own Nudge button is the same button.
  const question = read(`${DIR}/bot-question.tsx`);
  assert.match(question, /action\.type === 'nudge'/);
  assert.match(question, /<NudgeSaid nudge=\{nudge\} \/>/);
});

const DRAFT_BASE = {
  id: 9, sessionId: 31, rootId: 77, state: 'open', live: 'live', edits: 2, title: 'Night theme', app: APP,
  changes: [{ n: 1, summary: 'Added a Night theme switch to Settings', inProposal: false }, { n: 2, summary: 'Darkened the home screen', inProposal: false }],
};

test('the draft\'s card says what is in it, and each state has its own buttons', () => {
  const { draftCardView } = loadTsx(DRAFT);
  assert.equal(draftCardView(null), null);
  assert.equal(draftCardView({ ...DRAFT_BASE, edits: 0, changes: [] }), null, 'nothing in it yet');
  assert.deepEqual(plain(draftCardView(DRAFT_BASE)), { state: 'draft', count: 2, list: DRAFT_BASE.changes });
  assert.equal(draftCardView({ ...DRAFT_BASE, changes: undefined }).count, 2, 'a server that lists none still counts its edits');

  const acts = (html) => [...html.matchAll(/data-draft-act="([a-z]+)"/g)].map((m) => m[1]);
  const html = draw(DRAFT, 'DraftChangesCard', { draft: DRAFT_BASE });
  assert.match(html, /^<div class="draft-card" data-draft-card="" data-draft-card-state="draft" data-draft-id="9" role="group"/);
  assert.match(html, /<p class="bot-plan-eyebrow">In your draft, 2 changes<\/p>/);
  assert.match(html, /<p class="bot-plan-title" data-draft-card-title="">Night theme<\/p>/);
  assert.match(html, /<span class="bot-plan-n" aria-hidden="true">2<\/span><span class="bot-plan-step">Darkened the home screen<\/span>/);
  assert.ok(html.includes(`<p class="draft-card-note">${message('messages:draftCard.note')}</p>`));
  assert.deepEqual(acts(html), ['undo', 'more', 'propose']);
  assert.match(html, /data-draft-act="undo" class="messages-bot-secondary"><span>Undo last change<\/span>/);
  assert.match(html, /data-draft-act="more" class="messages-bot-secondary"><span>Make more changes<\/span>/);
  assert.match(html, /data-draft-act="propose" class="messages-bot-primary"><span>Put it up for a vote<\/span>/);
  assert.equal(message('messages:draftCard.inDraft', { count: 1 }), 'In your draft, 1 change');
  assert.equal(draw(DRAFT, 'DraftChangesCard', { draft: null }), '');

  // Up for a vote: nothing to undo or propose, and the way to its public thread.
  const proposal = { sessionId: 30, prNumber: 4, open: true, pending: 0, headSha: null };
  const inVote = DRAFT_BASE.changes.map((c) => ({ ...c, inProposal: true }));
  const voted = { ...DRAFT_BASE, state: 'proposed', editable: true, proposal, changes: inVote };
  const vote = draw(DRAFT, 'DraftChangesCard', { draft: voted });
  assert.match(vote, /data-draft-card-state="vote"/);
  assert.ok(vote.includes(`<p class="bot-plan-eyebrow">${message('messages:draftCard.upForVote')}</p>`));
  assert.deepEqual(acts(vote), ['more', 'open']);
  assert.match(vote, /<a class="bot-plan-link" href="#app\/sample-garden\/dev\/proposals\/30" data-draft-act="open">Open public thread<\/a>/);
  assert.equal(draftCardView({ ...voted, editable: false }), null, 'a draft put away has no card');

  // Changed again after that: only what the vote does not hold, to add or to undo.
  const more = { ...voted, edits: 3, proposal: { ...proposal, pending: 1 }, changes: [...inVote, { n: 3, summary: 'Made the buttons bigger', inProposal: false }] };
  assert.deepEqual(plain(draftCardView(more)), { state: 'pending', count: 1, list: [{ n: 3, summary: 'Made the buttons bigger', inProposal: false }] });
  const pending = draw(DRAFT, 'DraftChangesCard', { draft: more });
  assert.match(pending, /data-draft-card-state="pending"/);
  assert.match(pending, /<p class="bot-plan-eyebrow">Not in the vote yet<\/p>/);
  assert.match(pending, /<p class="bot-plan-title" data-draft-card-title="">1 new change in your draft<\/p>/);
  assert.deepEqual(acts(pending), ['add', 'undo', 'open']);
  assert.match(pending, /data-draft-act="add" class="messages-bot-primary"><span>Add it to the vote<\/span>/);
  assert.match(pending, /data-draft-act="undo" class="messages-bot-secondary"><span>Undo it<\/span>/);
  assert.doesNotMatch(pending, /Darkened the home screen/, 'only what the vote does not hold');

  const source = read(DRAFT);
  assert.match(source, /const acts = useLiveDraftActs\(draft\);/, 'the buttons are the draft\'s own calls');
  assert.doesNotMatch(source, /<button/);
  const bar = read(`${DIR}/live-draft-bar.tsx`);
  assert.match(bar, /export function useLiveDraftState\(rootId: number \| null \| undefined\): \{ draft: LiveDraft \| null; enabled: boolean \}/);
  assert.match(bar, /export function draftStarted\(draft: LiveDraft \| null \| undefined\): void/);
});

test('up for a vote, the draft card offers Approve and then says what happens next', () => {
  const proposal = { sessionId: 30, prNumber: 4, open: true, pending: 0, headSha: null };
  const voted = {
    ...DRAFT_BASE, state: 'proposed', editable: true, proposal,
    changes: DRAFT_BASE.changes.map((c) => ({ ...c, inProposal: true })),
  };
  const acts = (html) => [...html.matchAll(/data-draft-act="([a-z]+)"/g)].map((m) => m[1]);
  // The activity read is the draft card's one source of where its proposal
  // stands; stub it, and a Yes cast here when a case needs one.
  const drawVote = (fresh, { kept = null } = {}) => {
    const snap = {
      cards: new Map(), ready: new Map(),
      drafts: new Map(fresh ? [[fresh.sessionId, fresh]] : []),
      loaded: true, failed: false, landed: 1,
    };
    const store = {
      useBotActivity: () => snap,
      ensureBotActivity() {},
      approvedHere: () => kept,
      loadBotActivity: async () => {},
      noteApprovedHere() {},
    };
    const mod = loadTsx(DRAFT, { stubs: { './bot-activity-store': store } });
    return renderToHtml(createElement(mod.DraftChangesCard, { draft: voted, rootId: 77 }));
  };
  const open = {
    sessionId: 30, epoch: 0, state: 'open', actions: [], approve: true,
    approval: { missing: 0, needed: 0, last: false, approved: false, waitingOn: [], more: 0, counts: true, firstVersion: false },
  };

  // Open, their own Yes counts and is not in: Approve is the card's one
  // filled button, Make more changes stays secondary and the link quiet.
  const before = drawVote(open);
  assert.match(before, /data-draft-act="approve" class="messages-bot-primary"><span>Approve<\/span>/);
  assert.match(before, /data-draft-act="more" class="messages-bot-secondary"><span>Make more changes<\/span>/);
  assert.match(before, /<a class="bot-plan-link" href="#app\/sample-garden\/dev\/proposals\/30" data-draft-act="open">Open public thread<\/a>/);
  assert.deepEqual(acts(before), ['more', 'approve', 'open']);
  assert.doesNotMatch(before, /data-draft-card-next/, 'nothing read yet says nothing');

  // Approved, nothing left: the ready card's own line, and no Approve.
  const soon = {
    ...open, approve: false,
    approval: { ...open.approval, approved: true },
    goesLive: { soon: true, at: null, missing: 0, waitingOn: [], more: 0 },
  };
  const after = drawVote(soon);
  assert.ok(after.includes(`<p class="messages-bot-answered" role="status" data-draft-card-next="">${message('messages:bot.ready.approved.soon')}</p>`));
  assert.doesNotMatch(after, /data-draft-act="approve"/);
  assert.deepEqual(acts(after), ['more', 'open'], 'the vote still goes on: Make more changes stays');
  // The same from a Yes cast here, before the read says it: "You approved it."
  const cast = drawVote({ ...open, approve: false }, { kept: { epoch: 0, goesLive: { soon: true, at: null, missing: 0, waitingOn: [], more: 0 } } });
  assert.ok(cast.includes(`<p class="messages-bot-answered" role="status" data-draft-card-next="">${message('messages:bot.ready.approved.soon')}</p>`));
  assert.doesNotMatch(cast, /data-draft-act="approve"/);

  // Approved and still waiting on somebody: how many are in, and Nudge.
  const waiting = {
    ...open, approve: false,
    approval: { missing: 1, needed: 2, last: false, approved: true, waitingOn: ['maya'], more: 0, counts: true, firstVersion: false },
    goesLive: { soon: false, at: null, missing: 1, waitingOn: ['maya'], more: 0 },
  };
  const nudge = drawVote(waiting);
  assert.match(nudge, /<p class="bot-ready-count" data-draft-card-count="">1 of 2 approvals<\/p>/);
  assert.match(nudge, /data-draft-act="nudge"[^>]*class="messages-bot-secondary"><span>Nudge maya<\/span>/);
  assert.doesNotMatch(nudge, /data-draft-act="approve"/);

  // Live, and closed without going live: said in the ready card's words, no Approve.
  const live = drawVote({ sessionId: 30, epoch: 0, state: 'live', actions: [], approve: false });
  assert.ok(live.includes(`<p class="messages-bot-answered" role="status" data-draft-card-next="">${message('messages:bot.ready.line.live')}</p>`));
  assert.doesNotMatch(live, /data-draft-act="approve"/);
  assert.deepEqual(acts(live), ['open'], 'a finished vote has no Make more changes');
  const closed = drawVote({ sessionId: 30, epoch: 0, state: 'closed', actions: [], approve: false });
  assert.ok(closed.includes(message('messages:bot.ready.line.withdrawn')),
    'a draft\'s vote says it was closed without going live, not "No longer needed."');
  assert.doesNotMatch(closed, /data-draft-act="approve"/);
  assert.deepEqual(acts(closed), ['open']);

  // Someone who does not build there: no Approve, and the look-only line.
  const lookOnly = drawVote({ ...open, canBuild: false, approve: false });
  assert.doesNotMatch(lookOnly, /data-draft-act="approve"/);
  assert.ok(lookOnly.includes(message('messages:bot.ready.line.lookOnly', { project: 'Sample Garden' })));

  // Checks still running: the card says so, and holds Approve back.
  const checking = drawVote({
    ...open, approve: false,
    checking: {
      stage: 'checking', line: null,
      words: { stage: { id: 'core:work.stage.checking' }, stageOthers: { id: 'core:work.stage.checking' }, line: null },
    },
  });
  assert.ok(checking.includes(`<p class="messages-bot-answered" role="status" data-draft-card-next="">${message('messages:draftCard.checking', { status: message('core:work.stage.checking') })}</p>`));
  assert.doesNotMatch(checking, /data-draft-act="approve"/);

  // The pure rule: no rule of its own, just the server's approve and the ready card's words.
  const { draftVoteNext } = loadTsx(DRAFT);
  assert.deepEqual(plain(draftVoteNext(null, null)), { state: 'open', approve: false, line: null, next: null });
  // A Yes cast here, before any read: approved already, in the ready card's words.
  assert.deepEqual(
    plain(draftVoteNext(null, { epoch: 0, goesLive: { soon: true, at: null, missing: 0, waitingOn: [], more: 0 } })),
    { state: 'approved', approve: false, line: message('messages:bot.ready.approved.soon'), next: { soon: true, at: null, missing: 0, waitingOn: [], more: 0 } },
  );
  assert.equal(draftVoteNext(open, null).approve, true);
  assert.equal(draftVoteNext(soon, null).state, 'approved');
  assert.equal(draftVoteNext(soon, null).line, message('messages:bot.ready.approved.soon'));
  assert.equal(draftVoteNext({ sessionId: 30, state: 'closed', actions: [], approve: false }, null).state, 'withdrawn');
  assert.equal(draftVoteNext({ ...open, canBuild: false, approve: false }, null).approve, false);

  // Changed again after the vote: the pending card is untouched (Add it to the vote is its main button).
  const more = { ...voted, edits: 3, proposal: { ...proposal, pending: 1 }, changes: [...voted.changes, { n: 3, summary: 'Made the buttons bigger', inProposal: false }] };
  const pending = draw(DRAFT, 'DraftChangesCard', { draft: more });
  assert.match(pending, /data-draft-act="add" class="messages-bot-primary"><span>Add it to the vote<\/span>/);
  assert.doesNotMatch(pending, /data-draft-act="approve"/);
});

test('the head has an Editor button wherever a draft exists or can start', () => {
  const { editorButtonShown, editorButtonLabel } = loadTsx(EDITOR);
  assert.equal(editorButtonShown({ mine: true, draft: null, enabled: true }), true);
  assert.equal(editorButtonShown({ mine: true, draft: DRAFT_BASE, enabled: false }), true);
  assert.equal(editorButtonShown({ mine: true, draft: null, enabled: false }), false);
  assert.equal(editorButtonShown({ mine: false, draft: DRAFT_BASE, enabled: true }), false);
  assert.equal(message(editorButtonLabel(true, DRAFT_BASE)), message('messages:threadEditor.hide'));
  assert.equal(message(editorButtonLabel(false, DRAFT_BASE)), message('messages:threadEditor.show'));
  assert.equal(message(editorButtonLabel(false, null)), message('messages:threadEditor.start'));

  const start = draw(EDITOR, 'EditorButton', { rootId: 77, draft: null, enabled: true, className: 'messages-thread-action' });
  assert.match(start, /^<button type="button" data-thread-editor="start" aria-pressed="false"[^>]*class="messages-thread-action">/);
  assert.match(start, /<span class="messages-thread-artifacts-word">Editor<\/span><\/button>$/);
  assert.match(draw(EDITOR, 'EditorButton', { rootId: 77, draft: DRAFT_BASE, enabled: true, className: 'x' }), /data-thread-editor="draft"/);
  assert.equal(draw(EDITOR, 'EditorButton', { rootId: 77, draft: null, enabled: false, className: 'x' }), '');
});

// 10 Dec 2026: over the Workshop on a phone the head is ≡, the face, the name
// and ⋯. The ✕ did what ≡ does there, and the Editor button is the ⋯'s first
// item, in words, pressing the same action as the head's button.
test('over the Workshop on a phone the editor is the ⋯\'s first item, and the head has no ✕', () => {
  const start = draw(EDITOR, 'EditorMenuItem', { rootId: 77, draft: null, enabled: true, onPressed() {} });
  assert.equal(start, '<button type="button" role="menuitem" data-private-thread-act="editor" data-thread-editor="start">Open the editor</button>');
  assert.match(draw(EDITOR, 'EditorMenuItem', { rootId: 77, draft: DRAFT_BASE, enabled: false, onPressed() {} }),
    /data-thread-editor="draft">Show the editor<\/button>$/);
  assert.equal(draw(EDITOR, 'EditorMenuItem', { rootId: 77, draft: null, enabled: false, onPressed() {} }), '', 'no draft and none can start: no item');
  assert.equal(message('messages:threadEditor.hide'), 'Hide the editor');

  const editor = read(EDITOR);
  assert.match(editor, /export const EditorInMenu = createContext\(false\);/, 'every other head keeps its button');
  assert.equal((editor.match(/useEditorAction\(rootId, draft\)/g) || []).length, 2, 'the button and the item press one action');

  const menu = read(`${DIR}/private-thread-done.tsx`);
  assert.match(menu, /\{editor \? <EditorMenuItem rootId=\{rootId\} draft=\{editor\.draft\} enabled=\{editor\.enabled\} onPressed=\{leave\} \/> : null\}\n\s*<button type="button" role="menuitem" data-private-thread-act="rename"/,
    'first, above Rename');

  const index = read(`${DIR}/index.tsx`);
  assert.match(index, /\{editorShown && privateRoot && !editorInMenu \? \(\s*<EditorButton /, 'the head draws the button only where the ⋯ does not hold it');
  assert.match(index, /editor=\{editorInMenu && editorShown \? \{ draft: liveDraft, enabled: editorOn \} : null\} \/>/,
    'by the same condition as the head\'s button');

  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /const phone = usePhoneWidth\(\);\n\s*const editorInMenu = over && phone;/);
  // 10 Dec 2026 (one Workshop shell): All workshop threads mounts this
  // column too, so its chat over the list on a phone is the same.
  assert.match(chat, /<EditorInMenu\.Provider value=\{editorInMenu\}>[^]*?<EmbeddedConversation conversationId=\{botId\} active at=\{at\} threadsOnly host=\{host\} \/>[^]*?<\/EditorInMenu\.Provider>/,
    'around the Workshop\'s column, on either page: every other head keeps its button');

  const css = read('public/css/app.css');
  assert.match(css, /\n#dev-ws-chat\[data-ws-chat-over\] \.dev-private-thread \.dev-thread-exits \{ display: none; \}\n/,
    'over the Workshop the ✕ and its line are not drawn; beside the list they stay');
});

test('earlier cards of one request fold to a line; a card still open never does', () => {
  const { earlierCardOf, earlierCards } = loadTsx(EARLIER);
  const planCard = (id, meta) => offer({ planOffer: PLAN_OFFER, ...meta }, { id });
  const live = (id, over = {}) => ({ id, sender: BOT, content: 'Building it now.', metadata: { homeroomBot: { kind: 'chat', liveWork: { appSlug: 'sample-garden', issueNumber: 12, ...over } } } });
  const ready = (id, meta = {}) => ({ id, sender: BOT, content: 'Ready.', metadata: { homeroomBot: { kind: 'proposal', status: 'open', appSlug: 'sample-garden', issueNumber: 12, ready: {}, actions: [{ id: 'try', label: 'Try it', style: 'primary', type: 'preview' }], ...meta } } });
  const filed = planCard(1, { status: 'closed', outcome: { state: 'filed', issueNumber: 12 } });
  // 10 Dec 2026: the card that follows a request filed from the thread.
  const follows = (id, meta = {}) => ({ id, sender: BOT, content: 'Filed. This card follows it from here.', metadata: { homeroomBot: { kind: 'activity', appSlug: 'sample-garden', issueNumber: 12, filedCard: 'builds', ...meta } } });

  assert.deepEqual(plain(earlierCardOf(filed)), { key: 'sample-garden#12', label: 'messages:threadChanges.earlier.planAgreed' });
  assert.equal(earlierCardOf(planCard(1, {})), null, 'a plan nobody answered is about no request yet');
  assert.equal(earlierCardOf(planCard(1, { status: 'closed', outcome: { state: 'declined' } })), null);
  assert.equal(earlierCardOf(live(2)).label, 'messages:threadChanges.earlier.buildStarted');
  assert.equal(earlierCardOf(ready(3)).label, 'messages:threadChanges.earlier.built');
  assert.equal(earlierCardOf(ready(3, { firstVersion: true })), null);
  assert.equal(earlierCardOf({ id: 4, sender: { id: 7, username: 'ada' }, content: 'hi' }), null);
  assert.equal(earlierCardOf({ ...live(2), pending: true }), null);
  assert.equal(earlierCardOf(follows(4)).label, 'messages:threadChanges.earlier.filed');
  assert.equal(earlierCardOf(follows(4, { filedCard: undefined })).label, 'messages:threadChanges.earlier.followed');
  assert.equal(earlierCardOf(follows(4, { firstVersion: true })), null, 'a first version\'s cards are its own thread\'s');
  assert.equal(earlierCardOf(follows(4, { thanks: true })), null, 'the thanks under a plan is drawn as its own card');

  const folded = (list) => [...earlierCards(list)].map(([id, label]) => [id, message(label)]);
  assert.deepEqual(folded([filed, live(2), ready(3)]), [[1, 'Plan agreed'], [2, 'Build started']], 'the newest card of the request is drawn in full');
  assert.deepEqual(folded([filed]), [], 'one card has nothing earlier');
  assert.deepEqual(folded([filed, live(2, { issueNumber: 13 })]), [], 'another request\'s card folds nothing');
  const openPosted = planCard(1, { status: 'open', outcome: { state: 'posted', issueNumber: 12 } });
  assert.deepEqual(folded([openPosted, live(2)]), [], 'an open card keeps its buttons in sight');
  assert.deepEqual(folded([ready(3, { status: 'open' }), live(5)]), [], 'a ready card still asking is never folded');
  assert.equal(message('messages:threadChanges.earlier.built'), 'Built');
  // At the vote there is one card: the ready card. The card that followed
  // the request folds under it, as every earlier card does.
  assert.deepEqual(folded([filed, follows(2), ready(3)]), [[1, 'Plan agreed'], [2, 'Request filed']]);
  assert.deepEqual(folded([filed, follows(2)]), [[1, 'Plan agreed']], 'before it is ready, the card that follows it is the one card');
  assert.deepEqual(folded([follows(2), ready(3, { issueNumber: 13 })]), [], 'another request\'s ready card folds nothing');

  const child = createElement('p', null, 'The card');
  const closed = renderToHtml(createElement(loadTsx(EARLIER).EarlierCard, { messageId: 1, label: 'messages:threadChanges.earlier.planAgreed' }, child));
  assert.match(closed, /^<div class="bot-earlier" id="messages-message-1" data-bot-earlier="closed"><button type="button" aria-expanded="false" data-bot-earlier-toggle="" class="bot-earlier-line">/);
  assert.match(closed, /<span>Plan agreed<\/span>/);
  assert.doesNotMatch(closed, /The card/);
  const opened = renderToHtml(createElement(loadTsx(EARLIER).EarlierCard, { messageId: 1, label: 'messages:threadChanges.earlier.planAgreed', focused: true }, child));
  assert.match(opened, /^<div class="bot-earlier" data-bot-earlier="open">/, 'opened, the message\'s own row carries its id');
  assert.match(opened, /<p>The card<\/p><\/div>$/);
});

// 10 Dec 2026 (pinned bar, plain card): at the vote the ready card is the
// one card of its change in the thread. The card that followed the change
// folds under it, so the ready card carries that card's before and after
// pictures (in the one before & after viewer) and the change's ONE link to
// its public thread: a change and its request are one thread.
test('at the vote the ready card is the one card: its buttons, the pictures and one Open public thread', () => {
  const { ReadyCardView, publicThreadHref } = loadTsx(READY);
  const { publicThreadOf } = loadTsx(`${DIR}/public-thread-link.tsx`);
  const meta = { kind: 'proposal', status: 'open', appSlug: 'sample-garden', appName: 'Sample Garden', issueNumber: 12, sessionId: 30,
    issueTitle: 'Night theme', askedText: '### What is asked The project shows a plain lett…', ready: {},
    actions: [
      { id: 'try', label: 'Try it', style: 'secondary', type: 'preview', sessionId: 30 },
      { id: 'approve', label: 'Approve', style: 'primary', type: 'vote', sessionId: 30, epoch: 0 },
      { id: 'change', label: 'Change something', style: 'secondary', type: 'reply' },
    ] };
  // Where the one link goes: the request's thread, which holds the change and its vote; the change's own page with no request.
  assert.equal(publicThreadOf({ request: '#app/a/dev/issues/12', change: '#app/a/dev/changes/7/30', issueNumber: 12 }), '#app/a/dev/issues/12');
  assert.equal(publicThreadOf({ request: '#app/a/dev/issues/12', change: '#app/a/dev/changes/7/30', issueNumber: 12, firstVersion: true }), '#app/a/dev/changes/7/30');
  assert.equal(publicThreadOf({ change: '#app/a/dev/proposals/30' }), '#app/a/dev/proposals/30');
  assert.equal(publicThreadOf({}), null);
  assert.equal(publicThreadHref(meta, 30), '#app/sample-garden/dev/issues/12');

  const view = (props) => renderToHtml(createElement(ReadyCardView, { meta, state: 'open', actions: meta.actions, ...props }));
  const alone = view({});
  assert.doesNotMatch(alone, /data-bot-ready-links/, 'anywhere else, as it was');
  assert.match(alone, /data-bot-ready-change-link=""/, 'its line links to the change, as it did');
  const one = view({ pictures: createElement('figure', { 'data-bot-track-pictures': 'viewer' }), publicLink: '#app/sample-garden/dev/issues/12' });
  assert.match(one, /<figure data-bot-track-pictures="viewer"><\/figure><div class="messages-bot-answers bot-plan-acts bot-ready-acts" data-bot-ready-links=""><a class="bot-plan-link" href="#app\/sample-garden\/dev\/issues\/12" data-bot-ready-action="open">Open public thread<\/a><\/div>/,
    'the pictures, then its one link, under its title');
  assert.equal(count(one, 'href="#app/'), 1, 'one way out: no The change, no Request #N');
  assert.doesNotMatch(one, /data-bot-ready-change-link/, 'its line under the title stays words');
  assert.ok(one.indexOf('data-bot-ready-links') < one.indexOf('data-bot-ready-action="try"'), 'its buttons stay its last word');
  // Its quiet answers are the plan card's outlined pills, beside the one filled Approve.
  assert.match(one, /<div class="messages-bot-answers bot-plan-acts bot-ready-acts" role="group" aria-label="[^"]+"><button type="button" class="messages-bot-secondary" data-bot-ready-action="try">/);
  assert.equal(count(one, 'class="messages-bot-primary"'), 1);
  // What they asked, in plain words, on a card sent with the request's markdown.
  assert.match(one, /data-bot-ready-asked="">You asked: The project shows a plain lett…<\/p>/);
  assert.doesNotMatch(one, /###/);

  // Approved and waiting on others: its row already says Open public thread, so it is said once.
  const waiting = renderToHtml(createElement(ReadyCardView, {
    meta: { ...meta, status: 'answered', ready: { needed: 3 }, goesLive: { soon: false, at: null, missing: 2, waitingOn: ['maya'], more: 0 } },
    state: 'approved', actions: [], sessionId: 30, nudge: { state: 'idle', said: null, press() {} }, publicLink: '#app/sample-garden/dev/issues/12',
  }));
  assert.equal(count(waiting, 'Open public thread'), 1);

  const card = read(READY);
  assert.match(card, /const track = useTrackOf\(thread\.oneCard &&/, 'the track of its request, read only as the one card');
  assert.match(card, /pictures=\{shots \? <TrackPictures track=\{shots\} viewer \/> : null\} publicLink=\{publicLink\}/);

  const css = read('public/css/app.css');
  assert.match(css, /\.messages-bot-answers\.bot-plan-acts \.messages-bot-secondary \{ background: transparent; box-shadow: inset 0 0 0 1px/, 'outlined, never bare words in the dark');
  assert.match(css, /@media \(max-width: 767\.98px\) \{\n\s*html:root \.messages-bot-answers\.bot-ready-acts :is\(button, \.bot-plan-link\) \{ min-height: 44px;/, 'a whole tap target on a phone');
});

test('the thread page mounts every part, for the reader\'s own private thread alone', () => {
  const index = read(`${DIR}/index.tsx`);
  assert.match(index, /const \{ draft: liveDraft, enabled: draftsOn \} = useLiveDraftState\(privateMine && privateRoot \? privateRoot : null\);/,
    'the draft is watched in every state of the thread, not only while it is open');
  // 10 Dec 2026 (pinned bar, plain card): on the thread's page the lines
  // are no longer under the opening message: each change's bar, held under
  // the head (./thread-change-cards.tsx), says its steps once.
  assert.match(index, /\{rootRow \? <div className="min-w-0">\{rootRow\}<\/div> : null\}\n\s*\{footShown \? \(/,
    'the opening card holds its message and its foot, no second copy of the steps');
  assert.equal(count(index, '<ThreadChanges '), 1, 'the lines are drawn only beside the chat');
  const exits = index.slice(index.indexOf('exits={('), index.indexOf('foot={(', index.indexOf('exits={(')));
  assert.doesNotMatch(exits, /ThreadChanges/, 'not in the head');
  assert.match(index, /\{looseChanges \? \(\n[^\n]*\n\s*<ThreadChanges changes=\{privateWhere\?\.changes\} className="thread-changes-loose" \/>/);
  // What the cards need to know: the bar says the steps, and earlier cards fold into one.
  assert.match(index, /const threadCards = threadCardsOf\(changeCardsOn \|\| looseChanges, privateMine\);/);
  assert.match(index, /<ThreadCardsContext\.Provider value=\{threadCards\}>/);
  // #7529, #7538: the opening part is never held. Each change's own row is
  // what holds under the head (./thread-change-cards.tsx); holding the part
  // too stood two trackers there.
  assert.doesNotMatch(index, /data-thread-post-held|--thread-post-lead|pagePostRef/,
    'the opening part and its lines scroll with the discussion');
  assert.match(index, /\{privateMine \? <DraftChangesCard draft=\{liveDraft\} \/> : null\}/,
    'the card is drawn where it always was');
  assert.match(index, /<DraftThreadContext\.Provider value=\{rootId\}>/,
    'it knows its thread through the pane, so it can say how a vote ended once the draft closes');
  assert.match(index, /<EditorButton /);
  assert.match(index, /const folded = privateMine \? earlierCards\(replies\) : NO_EARLIER_CARDS;/);
  assert.match(index, /<EarlierCard /);
  assert.match(index, /if \(seen !== null && seen !== cardsStamp && cardsStamp\) window\.dispatchEvent\(new Event\(PRIVATE_THREAD_EVENT\)\);/,
    'a card that came or settled reads where the changes stand again');

  const css = read('public/css/app.css');
  const at = css.indexOf('ONE THREAD, EVERY STEP (4 Dec 2026)');
  assert.ok(at > 0, 'one headed block');
  // The block ran to the end of the sheet until the Workshop's one card was
  // written after it (10 Dec 2026), whose floating head is its own business.
  const next = css.indexOf('THE WORKSHOP IS ONE CARD (10 Dec 2026)', at);
  const block = next > 0 ? css.slice(at, next) : css.slice(at);
  assert.equal(css.indexOf('ONE THREAD, EVERY STEP (4 Dec 2026)', at + 1), -1);
  for (const hook of ['.thread-changes', '.thread-change-head', '.thread-change-steps', '.thread-change-open', '.thread-changes-more',
    '.bot-plan-offer', '.draft-card', '.bot-plan-steps', '.bot-plan-link', '.bot-pressed', '.bot-ready-count', '.bot-earlier-line', '[data-thread-editor]']) {
    assert.ok(block.includes(hook), `${hook} is drawn`);
  }
  assert.match(block, /@media \(min-width: 768px\)/, 'phone first, then a desktop');
  assert.match(block, /@media \(prefers-reduced-motion: reduce\)/);
  // One discussion card: the opening part keeps the top corners, the replies
  // carry on under it with no gap, and the lines scroll with them.
  assert.match(block, /ONE DISCUSSION CARD/);
  assert.match(block, /\.dev-request-scroll > \[data-thread-page-post\] \{\n\s*border-end-start-radius: 0;\n\s*border-end-end-radius: 0;/);
  assert.match(block, /\[data-thread-page-post\]:not\(:has\(> \.dev-thread-card:empty\)\) \+ \[data-thread-page-replies\] \{\n\s*margin-top: 0;\n\s*border-start-start-radius: 0;/);
  assert.doesNotMatch(block, /\.dev-thread-card > \.thread-changes/, '10 Dec 2026: the lines are no longer in the opening card');
  assert.doesNotMatch(block, /\[data-thread-head-tight\]|\.messages-thread-header > \.thread-changes/, 'nothing of them is held in the head');
  assert.match(block, /\.thread-changes\.thread-changes-loose \{[^}]*max-height:/, 'beside the chat they stand loose, at most a third of a phone');
  // #7529, #7538: nothing holds the opening part; the change cards' rows are
  // the one tracker held under the head.
  assert.doesNotMatch(block, /\[data-thread-post-held\]|--thread-post-lead/, 'the opening part is never held');
  // Every box in the discussion card has its edge: the bot's cards are filled
  // with the card's own white there, so each takes the hairline.
  assert.match(block, /\.dev-private-thread \.messages-message :is\(\[data-bot-ready\], \[data-bot-live\], \.messages-object-card, \.messages-attachment, \.messages-pending-object\) \{\n\s*box-shadow: inset 0 0 0 1px var\(--app-sheet-line\);/);
  // The words in colour, as Messages draws a conversation: the bot's in cream
  // on the left, yours in sky tint on the right. Only a row's own words (its
  // direct child), so a card's text keeps the card's look.
  assert.match(block, /\.dev-private-thread \.messages-message > \.min-w-0 > \.messages-markdown \{[^}]*background: var\(--one-bubble-in\);/);
  // A laid-out answer shares the bot's bubble, only wider, and the words it
  // shows while it measures take the bubble's colour.
  assert.match(block, /\.dev-private-thread \.messages-message > \.min-w-0 > \.messages-bot-html \{[^}]*max-width: min\(100%, 720px\);[^}]*background: var\(--one-bubble-in\);/);
  assert.match(block, /\.messages-bot-html > \.messages-markdown\.gc-msg-content \{ color: inherit; \}/);
  assert.match(block, /\.dev-private-thread \.messages-message-self > \.min-w-0 > \.messages-markdown \{[^}]*margin-inline-start: auto;[^}]*background: var\(--one-bubble-out\);/);
  // What your words answer sits on their side, over them.
  assert.match(block, /\.dev-private-thread \.messages-message-self > \.min-w-0 > \.messages-quote \{[^}]*margin-inline-start: auto;/);
  assert.doesNotMatch(block, /animation:(?! none)/, 'and no animation of this block\'s own');
  assert.doesNotMatch(block, /\u2014/, 'no em dash');
  assert.doesNotMatch(block, /#fff\b|#ffffff|:\s*white\b/i, 'no bright literal: the tokens carry light and dark');
});

test('every word is in the catalog, as plain words', () => {
  const catalog = JSON.parse(read('frontend/locales/en/messages.json'));
  const mine = Object.keys(catalog).filter((key) => /^(threadChanges|planOffer|draftCard|pressed|threadEditor)\./.test(key)
    || /^ready\.(approvals|waitingActs|openPublic|nudge)/.test(key));
  assert.ok(mine.length >= 90, `${mine.length} entries`);
  for (const key of mine) {
    const { text, description } = catalog[key];
    assert.ok(text && description, `${key} is a whole message with a description`);
    assert.doesNotMatch(text, /\u2014/, `${key}: no em dash`);
    assert.doesNotMatch(text, /\b(PR|commit|branch|session|issue)s?\b/i, `${key}: plain words`);
  }
  for (const pair of ['threadChanges.going', 'threadChanges.needYou', 'draftCard.inDraft', 'draftCard.add', 'ready.approvals']) {
    assert.ok(catalog[`${pair}_one`] && catalog[`${pair}_other`], `${pair} counts`);
  }
});

// 4 Dec 2026: All workshop threads listed every open private thread under
// Needs you with Read, even one whose head waited on somebody's vote or was
// being built. Its head now places it, by the one set of rules.
test('a private thread is placed by where its head stands, not always under Needs you', () => {
  const { privateTask, needsYou } = loadTsx('frontend/src/features/ai/model.ts');
  const { cardOf, tagOf } = loadTsx('frontend/src/features/dev-board/list/task-model.ts');
  const card = (head) => { const f = privateTask(head); return f ? cardOf(f) : null; };
  const line = (turn, over = {}) => ({ kind: 'request', step: 'build', turn, ...over });

  assert.equal(privateTask(undefined), null, 'nothing going: the row stays as it was');
  assert.equal(privateTask([]), null);
  // Something for them: Needs you, its Read kept (no tag of the rules').
  for (const turn of ['you', 'live']) {
    const f = privateTask([line(turn)]);
    assert.equal(cardOf(f), 'needs', turn);
    assert.equal(tagOf(f), null, `${turn} keeps Read`);
  }
  assert.equal(card([line('posted', { step: 'plan' })]), 'needs', 'posted and not started is theirs (rule 2b)');
  // Under way: In progress, in the head's words.
  const vote = privateTask([line('waiting', { step: 'vote', needed: 2, missing: 1, waitingOn: ['maya'] })]);
  assert.equal(cardOf(vote), 'progress');
  assert.deepEqual(plain(tagOf(vote)), { kind: 'state', id: 'project:boardList.vote.open', values: { yes: 1, need: 2 } });
  assert.deepEqual(plain(tagOf(privateTask([line('building')]))), { kind: 'state', id: 'messages:threadChanges.turn.building' });
  assert.deepEqual(plain(tagOf(privateTask([line('line')]))), { kind: 'state', id: 'core:work.line.queued' });
  assert.deepEqual(plain(tagOf(privateTask([line('editing', { kind: 'draft' })]))), { kind: 'state', id: 'messages:threadChanges.turn.editing' });
  assert.deepEqual(plain(tagOf(privateTask([line('waiting', { waitingOn: ['jo'] })]))), { kind: 'state', id: 'messages:threadChanges.turn.waitingOn', values: { name: 'jo' } });
  // Several changes: the one whose card comes first places the thread.
  assert.equal(card([line('building'), line('waiting', { step: 'vote' }), line('you', { kind: 'plan', step: 'plan' })]), 'needs');
  assert.equal(card([line('building'), line('waiting', { step: 'vote' })]), 'progress');

  // needsYou puts the facts on the thread's row, and the list's needTask reads them.
  const p = (rootId, head) => ({ rootId, title: `T${rootId}`, kind: 'ask', app: APP, at: null, state: 'open', ...(head ? { head } : {}) });
  const rows = needsYou(null, { private: [p(1, [line('waiting', { step: 'vote', needed: 2, missing: 1 })]), p(2)] });
  assert.equal(rows[0].task.stage, 'approval');
  assert.equal(rows[1].task, undefined);
  const { needTask } = loadTsx('frontend/src/features/ai/lines.ts');
  assert.equal(needTask(rows[0]).stage, 'approval');
  assert.equal(needTask(rows[1]).asks, 'other', 'no head: Needs you, Read');

  // Drawn: the thread waiting on votes is under In progress with its vote's
  // tag; the one with nothing going stays under Needs you with Read.
  const { renderComponent } = require('./lib/render-tsx');
  const html = renderComponent('frontend/src/features/ai/lists.tsx', 'AiLists', {
    ready: true, owed: 0, rows, progress: [], waiting: [], live: [], openRow() {}, openThread() {},
    openCards: { progress: true },
  });
  const at = (sheet) => html.indexOf(`data-ai-sheet="${sheet}"`);
  const needs = html.slice(at('open'), at('busy'));
  const busy = html.slice(at('busy'), at('live'));
  assert.ok(needs.includes('T2') && !needs.includes('T1'), 'Needs you holds the thread with nothing going');
  assert.ok(busy.includes('T1'), 'In progress holds the one waiting on votes');
  assert.match(busy, new RegExp(message('project:boardList.vote.open', { yes: 1, need: 2 }).replace(/[·/]/g, '.')));
  // The Communities page's card counts it the same way.
  const { threadsTally } = loadTsx('frontend/src/features/ai/tally.ts');
  const tally = threadsTally({ private: [p(1, [line('waiting', { step: 'vote', needed: 2, missing: 1 })]), p(2)] }, null);
  assert.equal(tally.needs, 1);
  assert.equal(tally.waiting, 1, 'up for a vote is In progress, waiting');

  // Homeroom bot's answer and the server's read are the same rule (headAsks).
  assert.match(read('src/services/ai-work.js'), /headsFor\(pool, \{ user, rootIds: open\.map\(\(p\) => p\.rootId\), deps \}\)/);
});
