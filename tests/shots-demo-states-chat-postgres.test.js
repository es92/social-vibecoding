'use strict';
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const demoStates = require('../src/services/shots-demo-states');
const liveDrafts = require('../src/services/live-drafts');
const { pairOfCopies, cleanupPair, SLUG } = require('./lib/shots-demo-pair');

// The chat and existing-screen cases for the before & after shots demo states,
// beside tests/shots-demo-states-postgres.test.js (the both-or-neither pin)
// and tests/shots-demo-states-readback-postgres.test.js (each state's read).
// Split into their own file so each gets its own Node test-runner limit.

after(cleanupPair);

// 18 Nov 2026 (#6822): a declared change about a screen both copies already
// have, which no ready-made state holds, is recorded as no visible change
// (so the card says "Can't be shown on a copy", with the reason) and told
// to the platform once, not once per round. The shots machine is the
// platform's (stubbed here, as tests/shots-state.test.js stubs it), so what
// is read is the declaration it is handed and the report that is filed.
test('an existing-screen claim no copy can show is recorded as no visible change, and Homeroom is told once', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t);
  if (!copies) return;
  const pool = copies.base.pool;
  const homeroomBot = require('../src/services/homeroom-bot');
  const shotsState = require('../src/services/shots-state');
  const shotsView = require('../src/services/shots-view');
  const github = require('../src/services/github');
  const appended = [];
  shotsState._setWorkflowForTests({ shotsDeclared: async (d) => { appended.push(d); return null; } });
  const filed = [];
  const originalIssue = github.createIssue;
  github.createIssue = async (owner, repo, issue) => {
    filed.push({ owner, repo, ...issue });
    return { number: 9000 + filed.length, html_url: null };
  };
  t.after(() => {
    shotsState._setWorkflowForTests(null);
    github.createIssue = originalIssue;
  });
  const bot = (await pool.query(`INSERT INTO users (username, password, is_synthetic, display_name)
       VALUES ('homeroom_bot', 'x', TRUE, 'Homeroom bot') RETURNING id`)).rows[0];
  const installed = await demoStates.installDemoStates({ base: copies.base.input, head: copies.head.input },
    ['shots-demo-member-vote-update-running-v1']);
  assert.deepEqual(installed.skipped, []);
  assert.equal(installed.installed.length, 1);
  // The change is one to Homeroom itself: only its own copies get demo states.
  const app = { id: demoStates.IDS.workStatusApp, slug: homeroomBot.PLATFORM_SELF_APP_SLUG };
  const session = { id: demoStates.IDS.updateRunningProposal };
  const head = 'a'.repeat(40);
  const reason = 'A staged copy has no change with an update running on it, and no state holds one';
  const config = { platformRepoUrl: 'https://github.com/Usernode-Labs/social-vibecoding' };
  await homeroomBot.recordUnstageable(pool, config, { app, bot, session, head, reason });

  assert.equal(appended.length, 1, 'the declaration reaches the shots machine');
  assert.equal(appended[0].sessionId, session.id);
  assert.equal(appended[0].head, head);
  assert.deepEqual(appended[0].intent, {
    version: 1, impact: 'none', rationale: `${shotsView.UNSTAGEABLE_PREFIX} ${reason}`, stories: [],
  });
  // A stored declaration like it reads as \`unstageable\` in the view the
  // card draws from, with the reason; an ordinary no-visible-change does not.
  const shown = shotsView.fromSnapshot({
    shots_state: 'not_required',
    shots_detail: { impact: 'none', required: false, rationale: `${shotsView.UNSTAGEABLE_PREFIX} ${reason}` },
  }, head);
  assert.deepEqual(shown.unstageable, { reason });
  assert.equal(shotsView.fromSnapshot({
    shots_state: 'not_required', shots_detail: { impact: 'none', required: false, rationale: 'Nothing visible.' },
  }, head).unstageable, undefined);
  assert.equal(filed.length, 1, 'one report names the state the copies lack');
  assert.match(filed[0].title, /Before & after shots: no demo state for/);
  assert.match(filed[0].body, new RegExp(reason));

  // The same missing state again: nothing new is filed.
  await homeroomBot.recordUnstageable(pool, config, { app, bot, session, head, reason });
  assert.equal(filed.length, 1);
  // And nothing when the platform repository is not configured: the
  // rationale is still recorded.
  await homeroomBot.recordUnstageable(pool, { ...config, platformRepoUrl: null },
    { app, bot, session, head, reason: 'A change whose update failed' });
  assert.equal(filed.length, 1, 'no signal without a board to file it on');
  assert.equal(appended.length, 3);
  assert.equal(appended[2].intent.rationale,
    `${shotsView.UNSTAGEABLE_PREFIX} A change whose update failed`);
  // Another app's change: Homeroom's demo states are never on its copies, so
  // nothing is filed on Homeroom's board. The reason is still recorded on
  // the change.
  await homeroomBot.recordUnstageable(pool, config,
    { app: { id: demoStates.IDS.workStatusApp, slug: 'shots-demo-vote-updates' }, bot, session, head,
      reason: 'A ledger of that app with pending and approved expenses' });
  assert.equal(filed.length, 1, 'no report on Homeroom\'s board for another app\'s change');
  assert.equal(appended.length, 4);
  assert.equal(appended[3].intent.rationale,
    `${shotsView.UNSTAGEABLE_PREFIX} A ledger of that app with pending and approved expenses`);
  // #7512: a reason naming a failed read is not a missing demo state: the
  // shots agent can fail that one API GET itself, so the skip is recorded on
  // the change but nothing is filed on the board.
  const readReason = 'a Home where the Communities to join directory read fails, showing the could not load card with Try again';
  await homeroomBot.recordUnstageable(pool, config, { app, bot, session, head, reason: readReason });
  assert.equal(appended.length, 5, 'the declaration is still recorded');
  assert.equal(appended[4].intent.rationale, `${shotsView.UNSTAGEABLE_PREFIX} ${readReason}`);
  assert.equal(filed.length, 1, 'a failed read is not filed as a missing demo state');
});

// A real copy's staging seeds open the member's chat with Homeroom bot at
// boot (src/db/migrate.js seedStagingMainChatLastVisit and the private
// thread seeds), with an id of the sequence's, before any demo state is
// written. Until 18 Nov 2026 every chat state asked for no chat at all, so
// a real copy got none of them: the first version's Building it, the close
// offer, the drafted request and the bot's rings were never on the copies.
test('the chat states go into the chat a copy\'s staging seeds already opened', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t);
  if (!copies) return;
  const { base, head } = copies;
  for (const { pool } of [base, head]) {
    await pool.query(
      `INSERT INTO users (username, password, is_synthetic, display_name)
       VALUES ('homeroom_bot', 'staging-demo-not-a-login', TRUE, 'Homeroom bot')`);
    const { rows: people } = await pool.query(
      `SELECT id, username FROM users WHERE username IN ('usernode-capture', 'homeroom_bot')`);
    const member = people.find((row) => row.username === 'usernode-capture').id;
    const bot = people.find((row) => row.username === 'homeroom_bot').id;
    const { rows: [chat] } = await pool.query(
      `INSERT INTO conversations (kind, created_by) VALUES ('direct', $1) RETURNING id`, [member]);
    await pool.query(
      `INSERT INTO conversation_direct_pairs (conversation_id, user_low_id, user_high_id)
       VALUES ($1, LEAST($2::int, $3::int), GREATEST($2::int, $3::int))`, [chat.id, member, bot]);
    await pool.query(
      `INSERT INTO conversation_members (conversation_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'member'), ($1, $3, 'member', 'member')`, [chat.id, member, bot]);
    await pool.query(
      `INSERT INTO conversation_messages (conversation_id, sender_id, content, idempotency_key, created_at)
       VALUES ($1, $2, 'Staging demo: anything else?', 'staging-demo-main-chat-caught-up', NOW() - INTERVAL '2 days')`,
      [chat.id, bot]);
  }
  const chatStates = ['shots-demo-member-first-version-thanks-v1', 'shots-demo-member-bot-close-offer-v1',
    'shots-demo-member-bot-file-offer-v1', 'shots-demo-member-bot-laid-out-reply-v1', 'shots-demo-member-bot-rings-v1'];
  for (const side of [base, head]) {
    const ready = await demoStates.inspectDemoStates(side.input);
    for (const id of chatStates) assert.ok(ready.includes(id), `${id} is ready beside the seeds' chat`);
  }
  const result = await demoStates.installDemoStates({ base: base.input, head: head.input }, chatStates);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.installed.map((state) => state.id), chatStates);
  const pool = base.pool;
  const { rows: [seeded] } = await pool.query(
    `SELECT p.conversation_id FROM conversation_direct_pairs p
       JOIN users m ON m.username = 'usernode-capture' JOIN users b ON b.username = 'homeroom_bot'
      WHERE p.user_low_id = LEAST(m.id, b.id) AND p.user_high_id = GREATEST(m.id, b.id)`);
  const chatId = Number(seeded.conversation_id);
  assert.notEqual(chatId, demoStates.IDS.botConversation, 'the seeds\' own chat');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM conversations WHERE id = $1',
    [demoStates.IDS.botConversation])).rows[0].n, 0, 'no second chat with the bot');
  const { rows: threads } = await pool.query(
    'SELECT kind, conversation_id, root_message_id FROM private_threads ORDER BY root_message_id');
  assert.deepEqual(threads.map((row) => [row.kind, Number(row.conversation_id)]),
    [['first_version', chatId], ['idea', chatId], ['idea', chatId], ['idea', chatId]]);
  // The laid-out answer (#6975) is a chat reply, under its ask, with the
  // words laid out beside them, and no record of news about a request.
  const { rows: [layoutAsk] } = await pool.query(
    "SELECT id FROM conversation_messages WHERE idempotency_key = 'shots-fixture-hrbot-layout-ask'");
  const { rows: [layoutReply] } = await pool.query(
    `SELECT id, thread_root_id, metadata FROM conversation_messages
      WHERE idempotency_key = 'shots-fixture-hrbot-layout-reply'`);
  assert.equal(layoutReply.metadata.homeroomBot.kind, 'chat');
  assert.match(layoutReply.metadata.homeroomBot.html, /<h3>.*<\/h3>[\s\S]*<ul>[\s\S]*<table>/);
  assert.equal(Number(layoutReply.thread_root_id), Number(layoutAsk.id));
  assert.equal((await pool.query(
    'SELECT COUNT(*)::int AS n FROM homeroom_bot_dm_messages WHERE message_id = $1', [layoutReply.id])).rows[0].n, 0,
  'a plain chat answer records no news about a request');
  // Where the brief sends the agent is that thread, in that chat.
  assert.equal(result.installed[0].shows[0].path, `/#workshop/thread/${Number(threads[0].root_message_id)}`);
  const { rows: rings } = await pool.query(
    `SELECT conversation_id FROM notifications WHERE kind = 'build_needs_you'`);
  assert.equal(rings.length, 3);
  assert.ok(rings.every((row) => Number(row.conversation_id) === chatId), 'the rings open the same chat');
  // The seeds' own line is left as it was.
  assert.equal((await pool.query(
    `SELECT COUNT(*)::int AS n FROM conversation_messages WHERE idempotency_key = 'staging-demo-main-chat-caught-up'`))
    .rows[0].n, 1);
});

// 25 Nov 2026 (#7145): a live draft open in the column beside the member's
// thread with Homeroom bot, which no copy starts with (only asking the bot
// opens one, and no copy has a model). The rows are the staging live-draft
// seed's, written here on the platform project every copy has.
test('a live draft opens in the column beside the member\'s thread with Homeroom bot', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t);
  if (!copies) return;
  const { base, head } = copies;
  const id = 'shots-demo-member-bot-live-draft-v1';
  for (const side of [base, head]) {
    assert.ok((await demoStates.inspectDemoStates(side.input)).includes(id), `${side.name} can hold it`);
  }
  const result = await demoStates.installDemoStates({ base: base.input, head: head.input }, [id]);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.installed.map((state) => state.id), [id]);
  // The two copies hold the same draft.
  const draftOf = async (pool) => {
    const member = Number((await pool.query(
      "SELECT id FROM users WHERE username = 'usernode-capture'")).rows[0].id);
    const { rows: [draft] } = await pool.query(
      `SELECT id, session_id, proposal_session_id, state, live_state, edits, root_message_id, base_sha, head_sha,
              proposed_head_sha
         FROM live_drafts WHERE user_id = $1`, [member]);
    return { member, draft };
  };
  const { member, draft } = await draftOf(base.pool);
  assert.deepEqual(
    [Number(draft.session_id), Number(draft.proposal_session_id), draft.state, draft.live_state, draft.edits],
    [demoStates.IDS.liveDraftSession, demoStates.IDS.liveDraftProposal, 'proposed', 'live', 2]);
  assert.deepEqual([draft.base_sha, draft.proposed_head_sha, draft.head_sha],
    ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)]);
  const { draft: otherDraft } = await draftOf(head.pool);
  assert.equal(Number(otherDraft.session_id), Number(draft.session_id));
  // Its two edits, both obviously fake.
  const { rows: edits } = await base.pool.query(
    `SELECT commit_sha, summary, paths FROM live_draft_edits WHERE draft_id = $1 ORDER BY created_at`, [draft.id]);
  assert.deepEqual(edits.map((row) => row.commit_sha), ['b'.repeat(40), 'c'.repeat(40)]);
  assert.ok(edits.every((row) => /^\[shots fixture\] /.test(row.summary)), 'every edit is marked');
  assert.deepEqual(edits.map((row) => row.paths), [['public/index.html'], ['public/index.html']]);
  // The draft is on the thread whose first message is the member's ask.
  const rootId = Number(draft.root_message_id);
  const { rows: [thread] } = await base.pool.query(
    'SELECT kind, app_id FROM private_threads WHERE root_message_id = $1 AND user_id = $2', [rootId, member]);
  assert.equal(thread.kind, 'ask');
  const platformApp = Number((await base.pool.query('SELECT id FROM apps WHERE slug = $1', [SLUG])).rows[0].id);
  assert.equal(Number(thread.app_id), platformApp);
  const { rows: messages } = await base.pool.query(
    `SELECT content, thread_root_id, metadata FROM conversation_messages
      WHERE idempotency_key LIKE 'shots-fixture-hrbot-live-draft-%' ORDER BY id`);
  assert.equal(messages.length, 4);
  assert.ok(messages.every((row) => /^\[shots fixture\] /.test(row.content)), 'every message is marked');
  // The member's two messages and the bot's two replies, all in the ask's
  // thread; the bot's are plain chat answers.
  assert.deepEqual(messages.map((row) => row.metadata.homeroomBot?.kind || null), [null, 'chat', null, 'chat']);
  assert.deepEqual(messages.map((row) => (row.thread_root_id == null ? null : Number(row.thread_root_id))),
    [null, rootId, rootId, rootId]);
  // Read through the code the column uses: the thread's live draft, open
  // because it has edits and its proposal has not ended.
  const live = await liveDrafts.forThread(base.pool, { userId: member, rootId });
  assert.ok(live, 'the thread has an editable draft');
  assert.equal(Number(live.id), Number(draft.id));
  assert.equal(live.state, 'proposed');
  assert.match(result.installed[0].shows[0].path, /^\/#workshop\/thread\/\d+\/design$/);
  // A second look finds nothing to add: the state's own messages are there.
  for (const side of [base, head]) {
    assert.ok(!(await demoStates.inspectDemoStates(side.input)).includes(id), `${side.name} holds it already`);
  }
  assert.equal((await base.pool.query('SELECT COUNT(*)::int AS n FROM live_drafts')).rows[0].n, 1);
  assert.equal((await base.pool.query(
    "SELECT COUNT(*)::int AS n FROM conversation_messages WHERE idempotency_key LIKE 'shots-fixture-hrbot-live-draft-%'"))
    .rows[0].n, 4);
});
