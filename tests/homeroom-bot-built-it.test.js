'use strict';

// 10 Dec 2026 (rct-reference-guide request #3): a complicated change whose
// requester already said Build it, on the plan card in their private thread
// with Homeroom bot that the request was filed from, is not put to them for
// a second Build it.
//
// That card ("Here is what I would build", homeroom-bot-mayor.js
// settleOffer) filed the request; its triage labelled it complicated; and
// its build slot drafted a plan and asked the same person to Build it again,
// with the card's "Still undecided" points as that plan's two questions.
// Now the run records that Build it was said (homeroom-bot.js noteBuiltIt,
// read off the settled card, never off the request's words), and its slot:
//
//   - with no choices left open, builds at once, from the plan it drafted
//     (presetSpec, its screens as approvedSpecHtml reads them), which is
//     posted on the request to read, as a build's plan is: nothing waits;
//   - with choices, asks those alone: "1 choice before I build", Build with
//     this / these, and the request reads "Waiting for your answer".
//
// Unchanged: a request posted with Just post it (held, then started), one
// filed by somebody else or outside that card, a first version, a person's
// own plan, and every plan after the first (Change something re-plans it,
// and the revised plan waits for Build it as before).
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/homeroom-bot-built-it.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const bot = require('../src/services/homeroom-bot');
const dm = require('../src/services/homeroom-bot-dm');
const live = require('../src/services/homeroom-bot-live');
const configs = require('../src/services/bot-configs');
const workState = require('../src/services/work-state');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const BULLETS = ['A weekly leaderboard tab', 'Points for each chore done'];
const ONE_CHOICE = [{ question: 'Who shows on the leaderboard?', answers: ['Everyone in the flat', 'Only people who opt in'] }];
const BUILT_IT = { cardId: 70, userId: 2 };
const CURRENT = {
  id: 11, key: 'fv', label: 'First versions', version: 1, role: 'current',
  recipe: { models: { triage: 'z/glm', spec: 'a/opus', build: 'z/glm' }, reviewer: { model: 'a/opus', maxRounds: 3, budgetMinutes: 25 }, pack: null },
};
const DRAFTED = {
  ok: false, planned: true, sessionId: 55, specMd: '# Leaderboard\n\nA weekly board.', specVersion: 1,
  specHtml: '<ol data-changes></ol>', costUsd: 0.4,
};

function fakePool(over = () => null) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push([String(sql), params]);
      const answered = over(String(sql), params);
      if (answered) return answered;
      if (/RETURNING id/.test(String(sql)) && /homeroom_bot_run_snapshots/.test(String(sql))) return { rows: [{ id: 321 }] };
      return { rows: [], rowCount: 1 };
    },
  };
}

function buildArgs(over = {}) {
  const pool = over.pool || fakePool();
  return {
    pool, config: {}, bot: { id: 77, username: 'homeroom_bot' }, app: { id: 9, slug: 'chores', name: 'Chores' },
    repo: { owner: 'o', repo: 'r' }, issueNumber: 12, issue: { title: 'Leaderboard' },
    parsed: { verdict: 'ready', buildNote: 'Add a leaderboard tab.' }, runId: 900, complicated: true,
    seed: 's', seedReadAt: '2026-12-10T10:00:00Z', postedAt: [], turnBudgetMs: 1000, model: 'stage/build', specModel: 'stage/spec',
    deps: {
      github: { getBotUsername: async () => 'usernode-bot', async fetchIssueComments() { return { comments: [] }; } },
      ws: {}, threadContext: { async loadIssueThread() { return { messages: [] }; } },
      limits: { async recordSpend() {}, async checkBudget() { return {}; } },
      managedOpenRouter: { async usesIncludedKey() { return false; } }, domain: 'x',
    },
    ...over,
  };
}

// The plan turn drafts the plan; any later turn is the build, stopped here.
function stubLive(t) {
  const real = { buildAndPropose: live.buildAndPropose, post: live.post };
  const seen = { built: [], posts: [] };
  live.post = async (a) => { seen.posts.push(a); return {}; };
  live.buildAndPropose = async (a) => { seen.built.push(a); return a.planOnly ? { ...DRAFTED } : { ok: false, error: 'stop here', costUsd: 0 }; };
  t.after(() => Object.assign(live, real));
  return seen;
}

function stubConfigs(t) {
  const real = { currentVersion: configs.currentVersion, laterVersion: configs.laterVersion, finishLive: configs.finishLive };
  configs.currentVersion = async () => CURRENT;
  configs.laterVersion = async () => null;
  configs.finishLive = async () => true;
  t.after(() => Object.assign(configs, real));
}

function withRequester(args, requester, cards = []) {
  args.deps.dm = {
    async sendPlanCard(_pool, a) { cards.push(a); return { messageId: 31, conversationId: 4 }; },
    async requesterOf() { return requester; },
  };
  return cards;
}

// ── Its slot ──

test('Build it said on the plan card, no choices left: built now from the plan it drafted, which is posted to read, and nothing waits', async (t) => {
  const seen = stubLive(t);
  stubConfigs(t);
  const pool = fakePool((sql) => (/SELECT content_html FROM chat_session_specs/.test(sql)
    ? { rows: [{ content_html: '<ol data-changes>the version shown</ol>' }] } : null));
  const args = buildArgs({ pool, plan: { bullets: BULLETS, questions: [], builtIt: BUILT_IT } });
  const cards = withRequester(args, { userId: 2, username: 'maya' });
  await bot.buildLive(args);

  assert.equal(seen.built.length, 2, 'the plan, then the build, in the same slot');
  assert.equal(seen.built[0].planOnly, true);
  assert.match(seen.built[0].buildNote, /This spec is posted on the request for everyone to read, and the build will follow it as written/);
  assert.doesNotMatch(seen.built[0].buildNote, /BEFORE anything is built/);
  const build = seen.built[1];
  assert.equal(build.planOnly, undefined, 'a real build');
  assert.equal(build.presetSpec, DRAFTED.specMd, 'from exactly the plan it drafted');
  assert.equal(build.presetSpecHtml, '<ol data-changes>the version shown</ol>', 'its screens, read back as an approved plan\'s are');
  assert.equal(build.presetVersion, 1);
  assert.equal(build.checkedFirst, true);
  assert.deepEqual(build.review.owner, { botRunId: 900 }, 'reviewed as a complicated change is');

  assert.ok(!pool.queries.some(([sql]) => /awaiting_go_at = NOW\(\)/.test(sql)), 'never waits for Build it');
  const recorded = pool.queries.find(([sql]) => /SET plan = \$2::jsonb, build_spec_md = \$3/.test(sql));
  assert.ok(recorded, 'the plan and its spec are kept on the run');
  assert.match(recorded[0], /AND awaiting_go_at IS NULL/);
  assert.deepEqual(JSON.parse(recorded[1][1]), {
    bullets: BULLETS, questions: [], complicated: true, spec: { sessionId: 55, version: 1 }, builtIt: BUILT_IT, chosen: [],
  });
  assert.equal(recorded[1][2], DRAFTED.specMd);
  assert.ok(pool.queries.some(([sql, p]) => /SET shared_to_group_at = NOW\(\)/.test(sql) && p[0] === 55), 'readable by the group');

  assert.deepEqual(cards, [], 'no plan card asks them again');
  assert.ok(!seen.posts.some((p) => p.kind === 'plan'), 'nothing posted as waiting for Build it');
  const post = seen.posts.find((p) => p.kind === 'spec');
  assert.match(post.text, /^Homeroom bot wrote a plan for this request and is building it now\./);
  assert.match(post.text, /<details><summary>The plan<\/summary>\n\n# Leaderboard/);
  assert.equal(post.threadMessage.metadata.specShare.botNote, 'building');
  assert.equal(post.threadMessage.metadata.specShare.sessionId, 55);
  assert.deepEqual(post.dm, { building: true, plan: 'Leaderboard' });
});

test('Build it said on the plan card, with choices: it waits for the answers alone, asked as choices', async (t) => {
  const seen = stubLive(t);
  stubConfigs(t);
  const pool = fakePool();
  const args = buildArgs({ pool, plan: { bullets: BULLETS, questions: ONE_CHOICE, builtIt: BUILT_IT } });
  const cards = withRequester(args, { userId: 2, username: 'maya' });
  assert.equal(await bot.buildLive(args), 'awaiting_go');
  assert.equal(seen.built.length, 1, 'nothing built yet');
  assert.match(seen.built[0].buildNote, /BEFORE anything is built/, 'its screens are shown with the choices');

  const waited = pool.queries.find(([sql]) => /SET live_build_waiting_at = NULL, awaiting_go_at = NOW\(\), plan = \$2::jsonb/.test(sql));
  assert.deepEqual(JSON.parse(waited[1][1]).builtIt, BUILT_IT, 'the run says Build it was said already');
  assert.equal(cards.length, 1);
  assert.deepEqual(cards[0].plan.builtIt, BUILT_IT, 'its card asks the choices alone');

  const post = seen.posts.find((p) => p.kind === 'plan');
  assert.match(post.text, /already said Build it, and one choice is theirs before it builds/);
  assert.doesNotMatch(post.text, /once the person who asked for it says Build it/);
  assert.match(post.text, /- Who shows on the leaderboard\? \(suggested: Everyone in the flat\)/);
  const share = post.threadMessage.metadata.specShare;
  assert.deepEqual([share.botNote, share.waitingFor, share.waitingOn, share.choices], ['waiting', 'maya', 'choices', 1]);
  assert.match(post.threadMessage.content, /@maya said Build it, and it waits for their answer to one choice\.$/);
});

test('the same plan is put for Build it as before: no press recorded, another person to ask, or a first version', async (t) => {
  for (const [label, plan, requester, extra] of [
    ['no Build it on its card (Just post it, filed elsewhere, or by someone else)', { bullets: BULLETS, questions: [] }, { userId: 2, username: 'maya' }, {}],
    ['the person it would ask is not the one who pressed it', { bullets: BULLETS, questions: [], builtIt: BUILT_IT }, { userId: 3, username: 'sam' }, {}],
  ]) {
    const seen = stubLive(t);
    stubConfigs(t);
    const pool = fakePool();
    const args = buildArgs({ pool, plan, ...extra });
    const cards = withRequester(args, requester);
    assert.equal(await bot.buildLive(args), 'awaiting_go', label);
    assert.equal(seen.built.length, 1, `${label}: nothing built`);
    const waited = pool.queries.find(([sql]) => /SET live_build_waiting_at = NULL, awaiting_go_at = NOW\(\)/.test(sql));
    assert.ok(waited, `${label}: it waits for Build it`);
    assert.equal(JSON.parse(waited[1][1]).builtIt, undefined, label);
    assert.equal(cards[0].plan.builtIt, undefined, label);
    assert.match(seen.posts.find((p) => p.kind === 'plan').text, /will build it once the person who asked for it says Build it/, label);
  }
});

test('the triage records whether Build it was said, only for a complicated change that is not a person\'s own plan', async (t) => {
  const real = live.post;
  live.post = async () => ({});
  t.after(() => { live.post = real; });
  const run = async (parsedOver, over = () => null) => {
    const pool = fakePool(over);
    const args = buildArgs({
      pool, parsed: { verdict: 'ready', buildNote: 'Add a leaderboard tab.', complicated: true, plan: { bullets: BULLETS, questions: [] }, ...parsedOver },
      capSuppressed: null,
    });
    args.deps.requestSpecs = { async personPlanOf() { return null; } };
    return { acted: await bot.actOnVerdict(args), pool };
  };
  const card = (sql) => (/FROM bot_cards c/.test(sql) ? { rows: [{ id: 70, user_id: 2 }] } : null);
  const pressed = await run({}, card);
  assert.equal(pressed.acted, 'plan_queued');
  const asked = pressed.pool.queries.find(([sql]) => sql === bot.BUILT_IT_SQL);
  assert.deepEqual(asked[1], [9, 12, 900], 'read off the settled card, for this run');
  const wrote = pressed.pool.queries.find(([sql]) => /jsonb_build_object\('builtIt', \$2::jsonb\)/.test(sql));
  assert.deepEqual([wrote[1][0], JSON.parse(wrote[1][1])], [900, BUILT_IT]);
  const order = pressed.pool.queries.indexOf(wrote);
  assert.ok(order < pressed.pool.queries.findIndex(([sql]) => /SET live_build_waiting_at = COALESCE/.test(sql)), 'before its slot is queued');

  const none = await run({});
  const cleared = none.pool.queries.find(([sql]) => /plan - 'builtIt'/.test(sql));
  assert.equal(cleared[1][1], null, 'no press: the run carries none, even from a reused verdict');

  const small = await run({ complicated: false }, card);
  assert.equal(small.acted, 'build_queued');
  assert.ok(!small.pool.queries.some(([sql]) => sql === bot.BUILT_IT_SQL), 'a small change is built as before');
});

// ── What it says ──

test('a choices-only wait reads "Waiting for your answer", and its card keeps its Build it', () => {
  const standing = workState.requestStandingOf({
    row: { plan_waiting_at: '2026-12-10T10:00:00Z', plan_choices_only: true, build_session_id: null },
    next: { stage: 'waiting_for_you', why: 'plan' },
  });
  assert.deepEqual([standing.asks.plan.waitingGo, standing.asks.plan.choices], [true, true]);
  const item = { stage: 'waiting_for_you', why: 'plan', standing };
  assert.deepEqual(workState.phrasesOf(item).stage, { id: 'core:work.why.question' });
  assert.deepEqual(workState.phrasesOf(item).stageOthers, { id: 'core:work.whyOthers.question' });
  assert.equal(message('core:work.why.question'), 'Waiting for your answer');
  // Its plan still waits, under its card's Build it (bot-cards.js keeps it while why is plan).
  assert.match(read('src/services/bot-cards.js'), /keep: \(s\) => s\.stage === 'waiting_for_you' && s\.why === 'plan',/);

  const plain = workState.requestStandingOf({
    row: { plan_waiting_at: '2026-12-10T10:00:00Z', plan_choices_only: false, build_session_id: null },
    next: { stage: 'waiting_for_you', why: 'plan' },
  });
  assert.equal(plain.asks.plan.choices, undefined);
  assert.deepEqual(workState.phrasesOf({ stage: 'waiting_for_you', why: 'plan', standing: plain }).stage, { id: 'core:work.why.plan' });
});

test('the chat\'s and the request\'s cards ask the choices before it builds, with Build with these', () => {
  const plan = { bullets: BULLETS, questions: ONE_CHOICE, complicated: true };
  assert.equal(dm.planCardText({ appName: 'Chores', plan: { ...plan, choicesOnly: true }, issueNumber: 12 }),
    'One choice before I build **Chores** request #12. I picked what I suggest; change it and tap Build with this, or Change something.'
    + '\n\n- A weekly leaderboard tab\n- Points for each chore done');
  assert.match(dm.planCardText({ appName: 'Chores', plan, issueNumber: 12 }), /^Before I build \*\*Chores\*\* request #12, here's my plan:/, 'as before');

  const { normalizeBotMeta } = loadTsx('frontend/src/features/messages/api.ts');
  const read2 = (p) => normalizeBotMeta({ homeroomBot: { kind: 'plan', issueNumber: 12, plan: p } })?.homeroomBot.plan;
  assert.equal(read2({ ...plan, choicesOnly: true }).choicesOnly, true);
  assert.equal(read2({ ...plan, questions: [], choicesOnly: true }).choicesOnly, undefined, 'nothing to choose, nothing to ask');

  const { PlanCardView } = loadTsx('frontend/src/features/messages/bot-plan-view.tsx');
  const draw = (p) => renderToHtml(createElement(PlanCardView, { appName: 'Chores', plan: p, state: 'open' }));
  const asking = draw({ ...plan, choicesOnly: true });
  assert.match(asking, /data-bot-plan-choices-head="">1 choice before I build<\/p>|data-bot-plan-choices-head="">One choice before I build<\/p>/);
  assert.match(asking, /data-bot-plan-build="">Build with this<\/button>/);
  const two = draw({ ...plan, questions: [...ONE_CHOICE, { question: 'Weekly or monthly?', answers: ['Weekly', 'Monthly'] }], choicesOnly: true });
  assert.match(two, /data-bot-plan-choices-head="">2 choices before I build<\/p>/);
  assert.match(two, /data-bot-plan-build="">Build with these<\/button>/);
  const before = draw(plan);
  assert.doesNotMatch(before, /data-bot-plan-choices-head/);
  assert.match(before, /data-bot-plan-build="">Build it<\/button>/);

  const { PlanActions, planFromRead } = loadTsx('frontend/src/features/dev-board/topic/request-plan.tsx');
  const waiting = planFromRead({ plan: {
    runId: 5, state: 'waiting', reason: null, change: null, title: 'Leaderboard', summary: '', lines: [{ n: 1, text: 'A tab' }],
    choices: ONE_CHOICE, choicesOnly: true, spec: null, postId: null, requester: 'maya', mine: true, changing: false,
  } });
  assert.equal(waiting.choicesOnly, true);
  assert.match(renderToHtml(createElement(PlanActions, { ctl: { plan: waiting, busy: false } })), /data-thread-foot-build="">Build with this<\/button>/);
  assert.match(renderToHtml(createElement(PlanActions, { ctl: { plan: { ...waiting, choicesOnly: false }, busy: false } })), /data-thread-foot-build="">Build it<\/button>/);

  assert.equal(message('project:topic.request.stream.botPlanChoices', { version: 1, title: 'Leaderboard', requester: 'maya', count: 1 }),
    'Plan v1: Leaderboard. Nothing is built yet. @maya said Build it, and it waits for their answer to one choice.');
  assert.equal(message('project:topic.request.stream.botPlanChoices', { version: 1, title: 'Leaderboard', requester: 'maya', count: 2 }),
    'Plan v1: Leaderboard. Nothing is built yet. @maya said Build it, and it waits for their answers to 2 choices.');
  assert.match(read('public/js/group-chat.js'),
    /waitingChoices: meta\.botNote === 'waiting' && meta\.waitingOn === 'choices' \? \(Number\(meta\.choices\) === 1 \? 1 : 2\) : null,/);
});

test('a choices-only plan is sent again as one, and its page and its request say it', () => {
  const src = read('src/services/homeroom-bot.js');
  const retry = src.slice(src.indexOf('async function retryUnsentPlans('), src.indexOf('async function carryApprovedPlan('));
  assert.match(retry, /\.\.\.\(row\.plan\?\.complicated && builtItOf\(row\.plan\) \? \{ builtIt: builtItOf\(row\.plan\) \} : \{\}\),/);
  assert.equal(bot.builtItOf({ builtIt: { cardId: '7', userId: 3 } }).cardId, 7);
  assert.equal(bot.builtItOf({ builtIt: { cardId: 0, userId: 3 } }), null);
  assert.equal(bot.builtItOf(null), null);
});

// ── Against the full schema: how Build it is read ──

test('Build it is read off the settled plan card, against the full PostgreSQL schema', { timeout: 120000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check');
    return;
  }
  const name = `hrbot_built_it_${crypto.randomBytes(6).toString('hex')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(DSN); url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 4 });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  await pool.query(read('src/db/schema.sql'));
  const user = async (username) => (await pool.query(
    'INSERT INTO users (username, password, has_platform_access) VALUES ($1, \'x\', TRUE) RETURNING id', [username],
  )).rows[0].id;
  const maya = await user('maya');
  const sam = await user('sam');
  const { rows: [app] } = await pool.query(
    `INSERT INTO apps (name, slug, status, created_by, view_visibility, collab_visibility)
     VALUES ('Chores', 'chores', 'running', $1, 'private', 'private') RETURNING id`, [maya],
  );
  // A request, its requester, and the plan card (or File it card) it was filed from.
  const request = async (issue, requester, { card = maya, plan = true, status = 'done', hold = null } = {}) => {
    await pool.query(
      `INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title) VALUES ($1, $2, $3, 'Add a leaderboard')`,
      [app.id, issue, requester],
    );
    const { rows: [c] } = await pool.query(
      `INSERT INTO bot_cards (user_id, app_id, kind, title, details, status, issue_number, args)
       VALUES ($1, $2, 'file_request', 'Add a leaderboard', 'A weekly board', $3, $4, $5::jsonb) RETURNING id`,
      [card, app.id, status, issue, JSON.stringify(plan ? { plan: true } : {})],
    );
    if (hold) {
      await pool.query(
        `INSERT INTO bot_request_holds (app_id, issue_number, user_id, lifted_at, lifted_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [app.id, issue, card, hold === 'started' ? new Date() : null, hold === 'started' ? 'go' : null],
      );
    }
    return Number(c.id);
  };
  const run = async (issue, plan = { bullets: BULLETS, questions: [] }) => Number((await pool.query(
    `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, build_note, complicated, plan)
     VALUES ($1, $2, 'live', 'ready', 'Add a leaderboard tab.', TRUE, $3::jsonb) RETURNING id`,
    [app.id, issue, JSON.stringify(plan)],
  )).rows[0].id);
  const planOf = async (id) => (await pool.query('SELECT plan FROM homeroom_bot_runs WHERE id = $1', [id])).rows[0].plan;
  const note = async (issue, id, ownPlan = false) => bot.noteBuiltIt(pool, { runId: id, appId: app.id, issueNumber: issue, ownPlan });

  await t.test('Build it on its plan card, by its requester: recorded on the run', async () => {
    const cardId = await request(12, maya);
    const id = await run(12);
    assert.deepEqual(await note(12, id), { cardId, userId: maya });
    assert.deepEqual((await planOf(id)).builtIt, { cardId, userId: maya });
    assert.deepEqual((await planOf(id)).bullets, BULLETS, 'the rest of its plan kept');
  });

  await t.test('Just post it: held, and still held or started later, is no Build it on the card', async () => {
    await request(13, maya, { hold: 'held' });
    const held = await run(13);
    assert.equal(await note(13, held), null);
    assert.equal((await planOf(held)).builtIt, undefined);
    await request(14, maya, { hold: 'started' });
    const started = await run(14);
    assert.equal(await note(14, started), null, 'its later Build it started a request posted without one');
    assert.equal((await planOf(started)).builtIt, undefined);
  });

  await t.test('another requester, a File it card, or an undecided card: no Build it to carry', async () => {
    await request(15, sam, { card: maya });
    assert.equal(await note(15, await run(15)), null, 'the card is not the requester\'s');
    await request(16, maya, { plan: false });
    assert.equal(await note(16, await run(16)), null, 'File it, not a plan card');
    await request(17, maya, { status: 'open' });
    assert.equal(await note(17, await run(17)), null, 'never pressed');
  });

  await t.test('only its first plan: one put to them before (then Change something) waits for Build it again', async () => {
    await request(18, maya);
    await run(18, { bullets: BULLETS, questions: [], complicated: true, builtIt: { cardId: 1, userId: maya } });
    const again = await run(18, { bullets: BULLETS, questions: [], builtIt: { cardId: 1, userId: maya } });
    assert.equal(await note(18, again), null);
    assert.equal((await planOf(again)).builtIt, undefined, 'a plan carried from a verdict reused loses it');
  });

  await t.test('a person\'s own plan is planned as before', async () => {
    await request(19, maya);
    const id = await run(19, { bullets: BULLETS, questions: [], builtIt: { cardId: 1, userId: maya } });
    assert.equal(await note(19, id, true), null);
    assert.equal((await planOf(id)).builtIt, undefined);
  });

  await t.test('a choices-only wait is stored as the plan it is, said as a question', async () => {
    await request(20, maya);
    await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, build_note, complicated, plan, awaiting_go_at)
       VALUES ($1, 20, 'live', 'ready', 'x', TRUE, $2::jsonb, NOW())`,
      [app.id, JSON.stringify({ bullets: BULLETS, questions: ONE_CHOICE, complicated: true, builtIt: { cardId: 1, userId: maya } })],
    );
    await request(21, maya);
    await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, build_note, complicated, plan, awaiting_go_at)
       VALUES ($1, 21, 'live', 'ready', 'x', TRUE, $2::jsonb, NOW())`,
      [app.id, JSON.stringify({ bullets: BULLETS, questions: ONE_CHOICE, complicated: true })],
    );
    await workState.refresh(pool, [{ appId: app.id, issueNumber: 20 }, { appId: app.id, issueNumber: 21 }]);
    const stored = await workState.forRequests(pool, app.id, [20, 21]);
    assert.deepEqual([stored.get(20).stage, stored.get(20).why], ['waiting_for_you', 'plan']);
    assert.deepEqual(stored.get(20).asks.plan.choices, true);
    assert.deepEqual([stored.get(20).words.stage.id, stored.get(20).words.stageOthers.id],
      ['core:work.why.question', 'core:work.whyOthers.question'], 'the words every screen draws');
    assert.equal(workState.phrasesOf(stored.get(20)).stage.id, 'core:work.why.question', 'and read again off the shaped row');
    assert.equal(stored.get(21).asks.plan.choices, undefined);
    assert.equal(stored.get(21).words.stage.id, 'core:work.why.plan', 'a plan put for Build it, as before');
  });
});
