'use strict';

// 4 Dec 2026 (one thread, every step): the staging seed the before & after
// shots open a private thread with three changes from (src/db/migrate.js
// seedStagingThreadChanges). Against the full schema: the shots' member
// fixture's thread holds three plan cards, and the thread's read
// (private-thread-changes.js changesFor) gives its head one line for each:
// the request being built, the one posted and held, the plan still waiting
// for its answer. A second boot adds nothing; outside staging it writes
// nothing; and a copy without the hold's table keeps the thread.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { Pool } = require('pg');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

test('the thread changes seed, against the full schema', { timeout: 120000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check'); return;
  }
  const dbName = 'thread_changes_seed_' + crypto.randomBytes(6).toString('hex');
  // The whole schema, copied from a template (tests/lib/schema-db.js).
  await require('./lib/schema-db').create(admin, dbName);
  const url = new URL(DSN); url.pathname = '/' + dbName;
  const pool = new Pool({ connectionString: String(url), max: 4 });
  pool.on('error', () => {});
  const env = process.env.USERNODE_ENV;
  t.after(async () => {
    process.env.USERNODE_ENV = env;
    await pool.end();
    await admin.query(`DROP DATABASE ${dbName}`);
    await admin.end();
  });
  const { seedStagingThreadChanges } = require('../src/db/migrate');
  const { changesFor } = require('../src/services/private-thread-changes');

  const user = async (name, synthetic = false) => (await pool.query(
    'INSERT INTO users (username, password, is_synthetic) VALUES ($1, \'x\', $2) RETURNING id', [name, synthetic])).rows[0];
  const member = await user('usernode-capture');
  const bot = await user('homeroom_bot', true);
  await pool.query(
    `INSERT INTO apps (name, slug, status, created_by) VALUES ('Staging demo: recipe box', 'staging-demo-recipe-box', 'running', $1)`,
    [member.id]);
  const { rows: [c] } = await pool.query(`INSERT INTO conversations (kind, created_by) VALUES ('direct', $1) RETURNING id`, [member.id]);
  await pool.query('INSERT INTO conversation_direct_pairs (conversation_id, user_low_id, user_high_id) VALUES ($1, $2, $3)',
    [c.id, Math.min(member.id, bot.id), Math.max(member.id, bot.id)]);

  process.env.USERNODE_ENV = 'production';
  await seedStagingThreadChanges(pool);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM bot_cards')).rows[0].n, 0, 'nothing outside staging');

  process.env.USERNODE_ENV = 'staging';
  await seedStagingThreadChanges(pool);
  await seedStagingThreadChanges(pool);
  const { rows: cards } = await pool.query(
    `SELECT c.status, c.issue_number, c.title, m.thread_root_id, m.content, m.metadata
       FROM bot_cards c JOIN conversation_messages m ON m.id = c.message_id
      WHERE c.kind = 'file_request' ORDER BY c.id`);
  assert.deepEqual(cards.map((c) => [c.status, c.issue_number]), [['done', 9133], ['done', 9134], ['open', null]],
    'three plan cards, and a second boot adds nothing');
  const rootId = Number(cards[0].thread_root_id);
  assert.ok(cards.every((c) => Number(c.thread_root_id) === rootId), 'all in one thread');
  assert.ok(cards.every((c) => c.title.startsWith('Staging demo:') && c.content.includes('Staging demo:')), 'obviously fake');
  // Each is the plan card the client draws, naming its own row.
  for (const c of cards) {
    const bot = c.metadata.homeroomBot;
    assert.equal(bot.kind, 'confirm');
    assert.equal(bot.planOffer.title, c.title);
    assert.equal(bot.planOffer.steps.length, 3);
    assert.match(c.content, /\*\*Staging demo: recipe box\*\* · new request: Staging demo:/);
  }
  assert.deepEqual(cards.map((c) => c.metadata.homeroomBot.outcome?.state || null), ['filed', 'posted', null]);

  const { rows: [thread] } = await pool.query(
    `SELECT p.state, p.result_ref, p.app_id, p.title FROM private_threads p WHERE p.root_message_id = $1`, [rootId]);
  assert.deepEqual([thread.state, Number(thread.result_ref)], ['filed', 9133]);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM bot_request_holds WHERE issue_number = 9134 AND lifted_at IS NULL')).rows[0].n, 1);

  // The thread's head: one line for each change, the oldest first.
  const changes = await changesFor(pool, { user: { id: member.id }, rootId });
  assert.deepEqual(changes.map((c) => [c.kind, c.step, c.turn]).sort(), [
    ['plan', 'plan', 'you'],
    ['request', 'plan', 'posted'],
    ['request', changes.find((c) => c.number === 9133)?.step, changes.find((c) => c.number === 9133)?.turn],
  ].sort());
  assert.deepEqual(changes.map((c) => c.number || c.kind), [9133, 9134, 'plan'], 'in the order they were asked');
  const built = changes.find((c) => c.number === 9133);
  assert.ok(built && built.turn !== 'posted' && built.turn !== 'you', 'the request the bot queued is the bot\'s to move');
  assert.equal(built.href, '#app/staging-demo-recipe-box/dev/issues/9133');
  assert.equal(changes.find((c) => c.kind === 'plan').href, undefined, 'a plan is not public yet');

  // 4 Dec 2026: the list reads where each open thread's head stands
  // (headsFor), with no titles or links, and a thread with nothing going has
  // no head. privateFor puts it on the thread's row.
  const { headsFor } = require('../src/services/private-thread-changes');
  const { rows: [plain] } = await pool.query(
    `INSERT INTO conversation_messages (conversation_id, sender_id, content) VALUES ($1, $2, 'Staging demo: just a question') RETURNING id`,
    [c.id, member.id]);
  const heads = await headsFor(pool, { user: { id: member.id }, rootIds: [Number(plain.id), rootId] });
  assert.deepEqual([...heads.keys()], [rootId], 'only the thread with changes going has a head');
  assert.deepEqual(heads.get(rootId).map((l) => l.turn), changes.map((c) => c.turn));
  assert.ok(heads.get(rootId).every((l) => !('title' in l) && !('href' in l)), 'where it stands, nothing else');
  await pool.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING',
    [c.id, member.id, bot.id]);
  const { privateFor } = require('../src/services/ai-work');
  const listed = await privateFor(pool, { user: { id: member.id }, deps: { bot } });
  const row = listed.find((p) => p.rootId === rootId);
  assert.ok(row, 'the thread is listed');
  assert.deepEqual(row.head, heads.get(rootId));

  // 10 Dec 2026 (pinned bar, plain card): a second thread, its change up for
  // the member's own vote, with the plan card, the card that followed it and
  // the ready card; verified shots and passing checks on its head, so a fresh
  // derive keeps it up for a vote.
  const { seedStagingThreadAtVote, seedStagingThreadAtVoteShots } = require('../src/db/migrate');
  for (let boot = 0; boot < 2; boot += 1) {
    await seedStagingThreadAtVote(pool);
    await seedStagingThreadAtVoteShots(pool);
  }
  const { rows: voteRoots } = await pool.query(
    `SELECT root_message_id FROM private_threads WHERE title = 'Staging demo: one change up for your vote'`);
  assert.equal(voteRoots.length, 1, 'one thread, and a second boot adds nothing');
  const voteRoot = Number(voteRoots[0].root_message_id);
  const { rows: said } = await pool.query(
    `SELECT metadata->'homeroomBot'->>'kind' AS kind, metadata->'homeroomBot'->>'askedText' AS asked
       FROM conversation_messages WHERE thread_root_id = $1 ORDER BY id`, [voteRoot]);
  assert.deepEqual(said.map((m) => m.kind), ['confirm', 'activity', 'proposal'], 'the plan, the card that followed it, the ready card');
  assert.ok(said.slice(1).every((m) => m.asked.startsWith('### What is asked')), 'sent before the asked line was plain, as the phone showed it');
  const [atVote] = await changesFor(pool, { user: { id: member.id }, rootId: voteRoot });
  assert.deepEqual([atVote.kind, atVote.step, atVote.turn, atVote.number], ['request', 'vote', 'you', 9137]);
  const workState = require('../src/services/work-state');
  const { rows: [recipeBox] } = await pool.query("SELECT id FROM apps WHERE slug = 'staging-demo-recipe-box'");
  await workState.touched(pool, [{ appId: Number(recipeBox.id), issueNumber: 9137 }, { sessionId: 999999949 }]);
  const { rows: stages } = await pool.query(
    `SELECT item_kind, stage FROM work_states WHERE (item_kind = 'request' AND item_ref = 9137) OR (item_kind = 'change' AND item_ref = 999999949) ORDER BY item_kind`);
  assert.deepEqual(stages.map((r) => [r.item_kind, r.stage]), [['change', 'up_for_vote'], ['request', 'up_for_vote']], 'derived again from its facts, still up for a vote');
  const { rows: [shots] } = await pool.query('SELECT shots_state, check_state, reviewed_head_sha, checks_commit_sha FROM chat_sessions WHERE id = 999999949');
  assert.deepEqual([shots.shots_state, shots.check_state], ['verified', 'passing']);
  assert.equal(shots.reviewed_head_sha, null, 'no reviewed head: nothing pins a preview the copy cannot build');
  assert.equal(shots.checks_commit_sha, '8'.repeat(40), 'its checks and its shots are on one head');
  assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM shot_artifacts WHERE run_id = $1", [`${999999949}`.padEnd(32, 'a')])).rows[0].n, 2, 'a before and an after');

  // 10 Dec 2026 (it's live, as one card): a third thread, its change live,
  // with the bot's news as it sends it: its words, its Open button and the
  // change's card. Still the member's to finish: going live did not.
  const { seedStagingThreadLive } = require('../src/db/migrate');
  for (let boot = 0; boot < 2; boot += 1) await seedStagingThreadLive(pool);
  const { rows: liveRoots } = await pool.query(
    `SELECT root_message_id, state FROM private_threads WHERE title = 'Staging demo: one change that went live'`);
  assert.equal(liveRoots.length, 1, 'one thread, and a second boot adds nothing');
  assert.equal(liveRoots[0].state, 'filed', 'not done: Mark done is the member\'s');
  const liveRoot = Number(liveRoots[0].root_message_id);
  const { rows: liveSaid } = await pool.query(
    `SELECT m.id, m.metadata->'homeroomBot' AS bot,
            (SELECT array_agg(o.object_type || ':' || o.object_ref) FROM conversation_message_objects o WHERE o.message_id = m.id) AS objects
       FROM conversation_messages m WHERE m.thread_root_id = $1 ORDER BY m.id`, [liveRoot]);
  assert.deepEqual(liveSaid.map((m) => m.bot.kind), ['confirm', 'merged']);
  const live = liveSaid[1];
  assert.deepEqual([live.bot.live, live.bot.issueNumber, live.bot.actions.map((a) => a.id)], [true, 9143, ['open_app']]);
  assert.deepEqual(live.objects, ['code_proposal:999999947'], 'the change\'s card, as the bot sends it');
  const [gone] = await changesFor(pool, { user: { id: member.id }, rootId: liveRoot });
  assert.deepEqual([gone.kind, gone.step, gone.number], ['request', 'live', 9143]);
  await workState.touched(pool, [{ appId: Number(recipeBox.id), issueNumber: 9143 }, { sessionId: 999999947 }]);
  const { rows: liveStages } = await pool.query(
    `SELECT item_kind, stage FROM work_states WHERE (item_kind = 'request' AND item_ref = 9143) OR (item_kind = 'change' AND item_ref = 999999947) ORDER BY item_kind`);
  assert.deepEqual(liveStages.map((r) => [r.item_kind, r.stage]), [['change', 'live'], ['request', 'live']], 'derived again from its facts, still live');

  // A copy without the hold's table (the before side of the shots) keeps the thread.
  await pool.query('DROP TABLE bot_request_holds');
  await pool.query('DELETE FROM private_threads WHERE root_message_id = $1', [rootId]);
  await seedStagingThreadChanges(pool);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM private_threads WHERE root_message_id = $1', [rootId])).rows[0].n, 1);
});
