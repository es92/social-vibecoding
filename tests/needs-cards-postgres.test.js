'use strict';

// NEEDS YOU AS ONE RUN OF CARDS (26 Dec 2026, services/needs-cards.js),
// against the FULL PostgreSQL schema in a throwaway database.
//
// What this pins:
//   1. Everything that stops until the viewer acts is a card, once, newest
//      first, a vote that decides nothing last: a vote, a plan, a hand-back,
//      a stopped build, a fix of theirs, a mention, and a plan in a private
//      thread.
//   2. Not a card: a request of theirs nobody started, a change of theirs
//      they left, a private thread with no open plan. One they left with its
//      checks failing is.
//   3. A hand-back its project's creator or admins decide is theirs, not its
//      requester's (setup outside the app stays the requester's: #7928).
//   4. A private plan is its owner's alone, and leaves once it is answered,
//      replaced, put away or lapsed, or its thread is marked done.
//   5. What each card shows is stored: a plan's lines, the checks that failed
//      with their reasons (none that is advisory), the bot's reason, the
//      message that names them with the one before it, and nothing a
//      moderator hid.
//   6. The short read (NEEDS_THREADS_SQL) loses no thread the full one finds,
//      one whose state was never stored among them.
//   7. The staging project with one of each (migrate.js seedStagingNeedsRun),
//      which the declared check and the before and after shots open.
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/needs-cards-postgres.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const DSN = process.env.TEST_DATABASE_URL
  || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

test('Needs you as one run of cards, against the full schema', { timeout: 180000 }, async (t) => {
  let Pool;
  try { ({ Pool } = require('pg')); } catch { return t.skip('pg is not installed'); }
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 3000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    return t.skip(`PostgreSQL unavailable: ${err.message}`);
  }
  const name = `needs_cards_${crypto.randomBytes(6).toString('hex')}`;
  await require('./lib/schema-db').create(admin, name);
  const url = new URL(DSN);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 6 });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  require('../src/db/pool').getPool = () => pool;
  const aiWork = require('../src/services/ai-work');
  const { needsCardsFor } = require('../src/services/needs-cards');
  const notifications = require('../src/services/notifications');

  const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
  const user = (username, synthetic = false) => one(
    `INSERT INTO users (username, password, is_synthetic) VALUES ($1, 'x', $2) RETURNING id, username`, [username, synthetic]);
  const ada = await user('nc_ada');
  const bob = await user('nc_bob');
  const cid = await user('nc_cid');
  const bot = await user('homeroom-bot-nc', true);
  const app = await one(
    `INSERT INTO apps (name, slug, status, created_by, view_visibility, collab_visibility)
     VALUES ('Garden club', 'nc-garden', 'running', $1, 'public', 'public') RETURNING id, slug`, [bob.id]);
  for (const who of [ada, cid]) {
    await pool.query(
      'INSERT INTO community_members (community_id, user_id) SELECT community_id, $2 FROM apps WHERE id = $1 ON CONFLICT DO NOTHING',
      [app.id, who.id]);
  }
  const ago = (hours) => new Date(Date.now() - hours * 3600e3).toISOString();
  const request = (number, by, title) => one(
    'INSERT INTO requests (app_id, number, title, created_by, state) VALUES ($1, $2, $3, $4, \'open\') RETURNING id, thread_id',
    [app.id, number, title, by.id]);
  /** Where a request or a change stands, as services/work-state.js stores it. */
  const stands = (kind, ref, { stage, why = null, reason = null, line = null, by = null, hours = 0, voteOpen = false, session = null, standing = {} }) => pool.query(
    `INSERT INTO work_states (app_id, item_kind, item_ref, issue_number, session_id, stage, why, reason, line, requester_id, since, vote_open, standing)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (app_id, item_kind, item_ref) DO UPDATE SET stage = EXCLUDED.stage, why = EXCLUDED.why, reason = EXCLUDED.reason, line = EXCLUDED.line,
       requester_id = EXCLUDED.requester_id, since = EXCLUDED.since, vote_open = EXCLUDED.vote_open, standing = EXCLUDED.standing`,
    [app.id, kind, ref, kind === 'request' ? ref : null, session, stage, why, reason, line, by ? by.id : null, ago(hours), voteOpen, standing]);
  const change = (pr, by, status, { hours = 1, issues = [], checks = null, results = null } = {}) => one(
    `INSERT INTO chat_sessions (app_id, user_id, pr_number, pr_title, linked_issues, status, shared_at, promoted_at, last_activity_at, check_state, test_results)
     VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7, $8, $9, $10) RETURNING id, thread_id`,
    [app.id, by.id, pr, `Change ${pr}`, issues, status, status === 'promoted' ? ago(hours) : null, ago(hours), checks, JSON.stringify(results || [])]);
  const say = (by, issue, content, hours) => one(
    `INSERT INTO chat_messages (app_id, user_id, content, thread_type, thread_ref, created_at)
     VALUES ($1, $2, $3, 'issue', $4, $5) RETURNING id, thread_id`, [app.id, by.id, content, issue, ago(hours)]);
  const cards = async (who) => (await needsCardsFor(pool, { user: { id: who.id }, deps: { bot } })).items;
  const listed = async (who) => (await cards(who)).map((c) => `${c.kind}:${c.title}`);

  // ── 1, 2. What waits on Ada, and what does not ─────────────────────────
  const vote = await change(501, bob, 'promoted', { hours: 5 });
  await stands('change', vote.id, { stage: 'up_for_vote', voteOpen: true, session: vote.id });
  await request(11, ada, 'A plan to answer');
  await stands('request', 11, { stage: 'waiting_for_you', why: 'plan', by: ada, hours: 2 });
  await pool.query(
    `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, plan) VALUES ($1, 11, 'live', 'ready', $2)`,
    [app.id, { complicated: true, bullets: ['Add a reminder', 'Send it'] }]);
  await request(12, ada, 'Setup outside the app');
  await stands('request', 12, {
    stage: 'waiting_for_you', why: 'decide', by: ada, hours: 3, standing: { cause: 'operator_work' }, line: { code: 'reason', text: 'It needs an email account.' },
  });
  await request(13, ada, 'A build that stopped');
  await stands('request', 13, { stage: 'stopped', reason: 'build_failed', by: ada, hours: 4 });
  const broken = await change(502, ada, 'promoted', {
    hours: 6, checks: 'failing', results: [
      { name: 'Opens on a phone', status: 'fail', failureReason: 'The button is not there | # fail 1' },
      { name: 'Only advice', status: 'fail', advisory: true }, { name: 'Loads', status: 'pass' },
    ],
  });
  await stands('change', broken.id, { stage: 'checking', line: { code: 'checks_failing', failing: 1 }, session: broken.id, hours: 6 });
  await request(14, ada, 'Nobody started this');
  await stands('request', 14, { stage: 'reading', line: { code: 'waiting' }, by: ada, hours: 1 });
  const left = await change(503, ada, 'paused', { hours: 24 * 9 });
  await stands('change', left.id, { stage: 'building', session: left.id, hours: 24 * 9 });
  const wrong = await change(504, ada, 'paused', { hours: 24 * 9, checks: 'failing', results: [{ name: 'Loads', status: 'fail' }] });
  await stands('change', wrong.id, { stage: 'building', session: wrong.id, hours: 24 * 9 });
  await request(15, bob, 'Which route on Sunday?');
  await stands('request', 15, { stage: 'reading', line: { code: 'waiting' }, by: bob });
  await say(cid, 15, 'The river path is closed.', 9);
  await pool.query('UPDATE chat_messages SET moderation_hidden_at = NOW() WHERE id = $1', [(await say(cid, 15, 'Something a moderator hid.', 8)).id]);
  const named = await say(bob, 15, `@${ada.username} is it all right for **beginners**?`, 7);
  await notifications.createMentionNotifications(pool, { appId: app.id, chatMessageId: named.id, senderId: bob.id, content: `@${ada.username} is it?` });

  // A private thread with a plan the bot wrote in it, and one without.
  const conversation = await one(`INSERT INTO conversations (kind) VALUES ('direct') RETURNING id`, []);
  for (const who of [ada, bot]) await pool.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)', [conversation.id, who.id]);
  const dm = (by, content, root = null, metadata = {}) => one(
    `INSERT INTO conversation_messages (conversation_id, sender_id, content, thread_root_id, metadata) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [conversation.id, by.id, content, root, metadata]);
  const thread = async (words) => {
    const root = await dm(ada, words);
    await dm(bot, 'Sure.', root.id);
    await pool.query(`INSERT INTO private_threads (user_id, conversation_id, root_message_id, app_id) VALUES ($1, $2, $3, $4)`, [ada.id, conversation.id, root.id, app.id]);
    return root.id;
  };
  const plan = async (root, title, hours) => {
    const msg = await dm(bot, 'Here is what I would build.', root, { homeroomBot: { planOffer: { title, steps: ['Show servings', 'Ask for them'] } } });
    return one(
      `INSERT INTO bot_cards (user_id, conversation_id, message_id, app_id, kind, title, status, place, args, created_at)
       VALUES ($1, $2, $3, $4, 'file_request', $5, 'open', 'dm', '{"plan":true}', $6) RETURNING id, message_id`,
      [ada.id, conversation.id, msg.id, app.id, title, ago(hours)]);
  };
  const talk = await thread('Servings on each recipe?');
  await thread('Just a chat');
  const first = await plan(talk, 'Servings on each recipe', 0.5);

  const run = await cards(ada);
  assert.deepEqual(run.map((c) => `${c.kind}:${c.title}`), [
    'plan:Servings on each recipe',
    'thread:A plan to answer',
    'thread:Setup outside the app',
    'thread:A build that stopped',
    'proposal:Change 501',
    'thread:Change 502',
    'mention:Which route on Sunday?',
    'thread:Change 504',
  ], 'one card a thing, newest first; not the request nobody started, the change she left, or the chat');

  // ── 5. What each shows ─────────────────────────────────────────────────
  const by = new Map(run.map((c) => [c.title, c]));
  assert.deepEqual(by.get('Servings on each recipe').box, { kind: 'plan', lines: [{ n: 1, text: 'Show servings' }, { n: 2, text: 'Ask for them' }], more: 0 });
  assert.deepEqual(by.get('Servings on each recipe').plan, { rootId: talk, messageId: first.message_id }, 'it opens her thread at the plan');
  assert.deepEqual(by.get('A plan to answer').box, { kind: 'plan', lines: [{ n: null, text: 'Add a reminder' }, { n: null, text: 'Send it' }], more: 0 });
  assert.deepEqual(by.get('Setup outside the app').box, { kind: 'said', text: 'It needs an email account.' });
  assert.equal(by.get('Setup outside the app').thread.work.cause, 'operator_work', 'its button is picked by the stored cause');
  assert.equal(by.get('A build that stopped').box, undefined, 'nothing stored to show: no box');
  assert.deepEqual(by.get('Change 502').fix, { checks: { failed: 1, total: 2 } }, 'an advisory check is not one that holds it');
  assert.deepEqual(by.get('Change 502').box, { kind: 'checks', failing: [{ name: 'Opens on a phone', why: 'The button is not there' }], more: 0 });
  assert.deepEqual(by.get('Which route on Sunday?').box.messages.map((m) => [m.by, m.text]), [
    ['nc_cid', 'The river path is closed.'], ['nc_bob', '@nc_ada is it all right for **beginners**?'],
  ], 'the message that names her and the one before it that people can read');

  // A thread that owes her a vote or a plan has that card alone, however
  // often she is named in it.
  const twice = await say(bob, 11, `@${ada.username} what do you think?`, 0.1);
  await notifications.createMentionNotifications(pool, { appId: app.id, chatMessageId: twice.id, senderId: bob.id, content: `@${ada.username} what?` });
  assert.equal((await listed(ada)).filter((c) => c.endsWith('A plan to answer')).length, 1);

  // ── 3. Who a hand-back waits on ────────────────────────────────────────
  assert.ok((await listed(bob)).includes('thread:Setup outside the app') === false, 'he is in no part of that thread');
  await stands('request', 12, { stage: 'waiting_for_you', why: 'decide', by: ada, hours: 3, standing: { cause: 'others', causeNames: [bob.username] } });
  assert.equal((await listed(ada)).includes('thread:Setup outside the app'), false, 'somebody else decides it');
  await say(bob, 12, 'I will look at it.', 1);
  assert.ok((await listed(bob)).includes('thread:Setup outside the app'), 'and it waits on him');
  const waits = (await aiWork.workFor(pool, { user: { id: ada.id }, deps: { bot } })).waiting.find((r) => r.title === 'Setup outside the app');
  assert.deepEqual(waits.work.causeNames, [bob.username], 'she has it under Waiting, which says who');

  // ── 4. The private plan ────────────────────────────────────────────────
  for (const who of [bob, cid]) assert.equal((await listed(who)).some((c) => c.startsWith('plan:')), false, 'nobody else has a card for it');
  const plans = async () => (await listed(ada)).filter((c) => c.startsWith('plan:'));
  const second = await plan(talk, 'Servings, and who eats', 0.2);
  await pool.query(`UPDATE bot_cards SET status = 'retired', retired_reason = 'superseded' WHERE id = $1`, [first.id]);
  assert.deepEqual(await plans(), ['plan:Servings, and who eats'], 'a newer plan takes its place');
  for (const [state, set] of [['done', ''], ['declined', '']]) {
    await pool.query(`UPDATE bot_cards SET status = $2 WHERE id = $1`, [second.id, state + set]);
    assert.deepEqual(await plans(), [], `gone once ${state}`);
  }
  await pool.query(`UPDATE bot_cards SET status = 'open', expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [second.id]);
  assert.deepEqual(await plans(), [], 'gone once it lapsed');
  await pool.query(`UPDATE bot_cards SET expires_at = NOW() + INTERVAL '1 day' WHERE id = $1`, [second.id]);
  assert.deepEqual(await plans(), ['plan:Servings, and who eats']);
  for (const state of ['done', 'dropped']) {
    await pool.query('UPDATE private_threads SET state = $2 WHERE root_message_id = $1', [talk, state]);
    assert.deepEqual(await plans(), [], `gone with its thread ${state}`);
  }

  // ── 6. The short read loses nothing ────────────────────────────────────
  for (const who of [ada, bob, cid]) {
    const ids = (list) => list.map(Number).sort((a, b) => a - b);
    const full = (await aiWork.workFor(pool, { user: { id: who.id }, deps: { bot } })).needs.map((r) => r.threadId);
    const short = (await aiWork.needsThreadsFor(pool, { user: { id: who.id }, bot })).map((r) => r.thread.threadId);
    assert.deepEqual(ids(short), ids(full), who.username);
  }

  // ── 7. The staging project with one of each ────────────────────────────
  // Nothing has read these threads yet, so no state is stored for them: the
  // short read has to find them all the same.
  const { seedStagingNeedsRun } = require('../src/db/migrate');
  const env = process.env.USERNODE_ENV;
  t.after(() => { process.env.USERNODE_ENV = env; if (env === undefined) delete process.env.USERNODE_ENV; });
  const member = await user('usernode-capture');
  const viewer = await user('usernode-capture-admin');
  process.env.USERNODE_ENV = 'production';
  await seedStagingNeedsRun(pool);
  assert.deepEqual(await listed(member), [], 'nothing outside staging');
  process.env.USERNODE_ENV = 'staging';
  await seedStagingNeedsRun(pool);
  await seedStagingNeedsRun(pool);
  process.env.USERNODE_ENV = 'test';
  assert.equal((await pool.query("SELECT 1 FROM work_states ws JOIN apps a ON a.id = ws.app_id WHERE a.slug = 'staging-demo-tool-library'")).rows.length, 0);
  assert.deepEqual((await listed(member)).map((c) => c.split(':')[0]), ['thread', 'thread', 'thread', 'mention']);
  // Whether a change can still be voted on is read off its stored state,
  // which the boot's own pass writes.
  const toVote = (await one("SELECT cs.id FROM chat_sessions cs JOIN apps a ON a.id = cs.app_id WHERE a.slug = 'staging-demo-tool-library' AND cs.pr_number = 9306")).id;
  await require('../src/services/work-state').ensureChanges(pool, [Number(toVote)]);
  const seeded = await cards(member);
  assert.deepEqual(seeded.map((c) => [c.kind, c.thread?.work.stage || null, c.box?.kind || null]), [
    ['thread', 'waiting_for_you', 'plan'],
    ['thread', 'waiting_for_you', 'said'],
    ['thread', 'checking', 'checks'],
    ['mention', null, 'messages'],
    ['proposal', null, null],
  ], 'a plan, a hand-back, a fix, a mention and a vote, once each however often it runs');
  assert.equal(seeded[1].thread.work.cause, 'operator_work', 'its hand-back is for setup outside the app (#7928)');
  // The declared checks open the same page as another account.
  assert.deepEqual((await cards(viewer)).map((c) => [c.kind, c.box?.kind || null, c.number]), [['thread', 'plan', 9307], ['proposal', null, 9306]],
    'whose first card there is a plan too, and nothing of the member\'s');
});

test('the run\'s order and boxes, with no database', () => {
  const { inOrder, planBox, requestPlanBox, stepsBox, fixOf } = require('../src/services/needs-cards');
  const at = (id, hour, over = {}) => ({ id, at: `2026-12-26T${String(hour).padStart(2, '0')}:00:00Z`, ...over });
  const feed = [at('new vote', 12), at('old vote', 8), at('counts for nothing', 13, { advisory: true })];
  assert.deepEqual(inOrder(feed, [at('plan', 10), at('mention', 14), { id: 'no date', at: null }]).map((i) => i.id),
    ['mention', 'new vote', 'plan', 'old vote', 'no date', 'counts for nothing']);
  assert.equal(planBox([{ n: 1, text: ' ' }, null]), null, 'a plan with no lines has no box');
  const long = stepsBox(Array.from({ length: 9 }, (_, i) => `Line ${i}`));
  assert.deepEqual([long.lines.length, long.more], [6, 3], 'its page has the rest');
  // A line's number is the plan's own, so "change 2" is the same line on the
  // card and on the plan's page. A note between two steps has none.
  assert.deepEqual(requestPlanBox({ card: { lines: [{ n: 1, text: 'Add a photo' }, { n: null, text: 'Nobody else sees it' }, { n: 2, text: 'Show it in the list' }] } }).lines,
    [{ n: 1, text: 'Add a photo' }, { n: null, text: 'Nobody else sees it' }, { n: 2, text: 'Show it in the list' }]);
  assert.deepEqual(requestPlanBox({ bullets: ['One', 'Two'] }).lines.map((l) => l.n), [null, null], 'an older plan has no numbers on its page either');
  assert.deepEqual(stepsBox(['One', 'Two']).lines.map((l) => l.n), [1, 2], 'a private thread\'s plan numbers its steps in turn');
  assert.deepEqual(fixOf({ check_state: 'passing', conflict: true, failing: null }), { conflict: true });
  assert.deepEqual(fixOf({ preview_failed: true, why: 'npm install failed' }), { preview: true, box: { kind: 'wrong', text: 'npm install failed' } });
});
