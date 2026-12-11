'use strict';

// #3624 stage 2: the Homeroom bot's DM, read by a model, against the full
// PostgreSQL schema. The model is a script here: each test hands runDmTurn
// a `chat` that answers with the tool calls a real one would make, so what
// is checked is everything around it: what the tools read for ONE person,
// what reaches the DM (its cards, its offer), what is filed on a tap, what
// a turn costs and where that is counted, and when the bot does not answer
// at all.

const test = require('node:test');
const assert = require('node:assert/strict');
const { settleWorkStates } = require('./lib/work-states');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

const threadPosts = [];
const systemMessages = [];
const issueUpdates = [];
const wsId = require.resolve('../src/services/ws');
require.cache[wsId] = {
  id: wsId, filename: wsId, loaded: true,
  exports: {
    pushConversationEvent(memberIds) { return memberIds.length; },
    pushToUser() { return 1; },
    pushNotificationToUser() { return 1; },
    pushSessionUpdate() {},
    async handleMessage(_pool, client, msg) {
      threadPosts.push({ userId: client.user.id, appId: client.appId, msg });
      return { ok: true, message: { id: threadPosts.length } };
    },
    async sendSystemMessage(_pool, appId, content, _type, _meta, thread) {
      systemMessages.push({ appId, content, thread });
      return { id: systemMessages.length };
    },
    pushIssueUpdate(data) { issueUpdates.push(data); },
  },
};
const pushId = require.resolve('../src/services/mobile-push');
require.cache[pushId] = {
  id: pushId, filename: pushId, loaded: true,
  exports: { scheduleBadgeSync() { return false; } },
};
// A card for a request reads its GitHub issue; this one always exists.
const githubId = require.resolve('../src/services/github');
const created = [];
const githubStub = {
  isEnabled: () => true,
  async fetchPublicIssue(_owner, _repo, number) { return { issue: { number, title: `Issue ${number}`, state: 'open' } }; },
  async createIssue(owner, repo, { title, body, labels, createdBy }) {
    created.push({ owner, repo, title, body, labels, createdBy });
    return { number: 40 + created.length, title };
  },
  safeMention: (s) => s,
};
require.cache[githubId] = {
  id: githubId, filename: githubId, loaded: true,
  exports: new Proxy(githubStub, { get: (t, k) => (k in t ? t[k] : async () => null) }),
};

const conversations = require('../src/services/conversations');
const dm = require('../src/services/homeroom-bot-dm');
const mayor = require('../src/services/homeroom-bot-mayor');
const profiles = require('../src/services/bot-profiles');
const progressSvc = require('../src/services/homeroom-bot-progress');
const homeroomBot = require('../src/services/homeroom-bot');
const workState = require('../src/services/work-state');
const followup = require('../src/services/homeroom-bot-followup');
const limits = require('../src/services/limits');
const { lookCardKey } = require('../src/workflow/rules/bot-loop.ts');

const CONFIG = { openrouterApiBase: 'https://openrouter.test/api/v1', openrouterOrigin: 'https://test', openrouterDefaultCodexModel: 'z-ai/glm-5.3-flash' };

/** A scripted model: each call answers with the next step's tool calls. */
function scripted(steps, seen = []) {
  let i = 0;
  return async (request) => {
    seen.push(request);
    const step = steps[Math.min(i, steps.length - 1)];
    i += 1;
    const calls = (typeof step === 'function' ? step(request) : step).map((c, n) => ({
      id: `call_${i}_${n}`, type: 'function', function: { name: c[0], arguments: JSON.stringify(c[1] || {}) },
    }));
    return {
      content: '',
      toolCalls: calls,
      assistantMessage: { role: 'assistant', content: null, tool_calls: calls },
      usage: { inputTokens: 1000, outputTokens: 100, costUsd: 0.0021 },
    };
  };
}

function lastToolResult(request, name) {
  const msgs = request.messages;
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    if (msgs[i].role !== 'tool') continue;
    const call = msgs.slice(0, i).reverse().find((m) => m.tool_calls)?.tool_calls.find((c) => c.id === msgs[i].tool_call_id);
    if (!name || call?.function.name === name) return JSON.parse(msgs[i].content);
  }
  return null;
}

test('the Homeroom bot DM, read by a model, against the full PostgreSQL schema', { timeout: 180000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check');
    return;
  }
  const name = `hrbot_mayor_${crypto.randomBytes(6).toString('hex')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(DSN); url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 8 });
  // What the DM hands the bot owes its request a look, by its bot-request
  // instance (its queue row the projection), and the lane (bot-lane) grants
  // it: the workflow runtime runs here, on this database, its pipeline only
  // (no timers, no work).
  const platform = require('../src/workflow/platform.ts');
  require('../src/db/pool').getPool = () => pool;
  // Screenshots and request pictures go to the media store (media-store.js).
  require('./lib/media-store').useMemoryMedia(t);
  t.after(async () => {
    await platform.stopWorkflow();
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  await require('../src/db/schema-migrations').applySchemaWithLockRetry(pool);
  await require('../src/db/reference-data').seedReferenceData(pool);
  await require('../src/db/schema-migrations').applySchemaWithLockRetry(pool);
  await platform.startWorkflow({ databaseUrl: String(url), dataEncryptionKey: 'synthetic-key', wfPoolMax: 4, wfSlots: 2 }, { loops: false });
  // Rows a machine owns (a request's queue row, a proposal's move into
  // merged) are fixtures here, written as the kernel writes them.
  const asKernel = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL app.wf_writer = 'transition'");
      await fn(c);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  };
  // The bot's queue is bot-request's projection: a test clears a request
  // (or a project's) as the machines would have none: its instance, its
  // pending events and work, its row.
  const forgetRequests = (appId, issueNumber = null) => asKernel(async (c) => {
    const keys = issueNumber == null ? `request:${Number(appId)}:%` : `request:${Number(appId)}:${Number(issueNumber)}`;
    await c.query("DELETE FROM wf_work WHERE machine = 'bot-request' AND key LIKE $1", [keys]);
    await c.query("DELETE FROM wf_events WHERE machine = 'bot-request' AND key LIKE $1 AND status = 'pending'", [keys]);
    await c.query("DELETE FROM wf_instances WHERE machine = 'bot-request' AND key LIKE $1", [keys]);
    await c.query('DELETE FROM homeroom_bot_queue WHERE app_id = $1 AND ($2::int IS NULL OR issue_number = $2)', [appId, issueNumber]);
  });
  const until = async (check, what) => {
    const deadline = Date.now() + 15000;
    for (;;) {
      if (await check()) return;
      if (Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`timed out waiting: ${what}`);
  };
  // A request's machine, as the pipeline leaves it. The bot records the look
  // an enqueue asks for in the background (enqueueFront waits at most 3 s for
  // its answer, src/workflow/platform.ts botOwedAndWait), so on a loaded
  // machine a read that follows an enqueue can meet a row not written yet.
  // The chain runs through the lane too: the request's Owed event tells
  // bot-lane, and the lane's Granted event moves the request again. A
  // transition writes its emitted events in the transaction that commits it,
  // so in one snapshot some link of the chain is pending until it is done:
  // wait until a single query finds no due pending event for the request or
  // for the lane, then drain the work states those projections mark.
  const requestSettled = async (appId, issueNumber, what) => {
    const key = `request:${Number(appId)}:${Number(issueNumber)}`;
    await until(async () => (await pool.query(
      `SELECT 1 FROM wf_events
        WHERE status = 'pending' AND (retry_at IS NULL OR retry_at <= now())
          AND ((machine = 'bot-request' AND key = $1) OR machine = 'bot-lane')
        LIMIT 1`, [key],
    )).rows.length === 0, what || `request #${issueNumber}'s look recorded`);
    await settleWorkStates(pool);
  };

  let seq = 0;
  async function user(prefix, { synthetic = false } = {}) {
    const { rows } = await pool.query(
      `INSERT INTO users (username, password, has_platform_access, is_synthetic)
       VALUES ($1, 'x', TRUE, $2) RETURNING id, username, has_platform_access AS "hasPlatformAccess"`,
      [synthetic ? prefix : `${prefix}_${++seq}`, synthetic],
    );
    return rows[0];
  }
  async function setting(key, value) {
    await pool.query(
      `INSERT INTO platform_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value],
    );
  }
  const bot = await user('homeroom_bot', { synthetic: true });
  const ada = await user('ada');
  const sam = await user('sam');
  async function project(slug, owner) {
    const { rows: [inserted] } = await pool.query(
      `INSERT INTO apps (name, slug, status, created_by, repo_url, view_visibility, collab_visibility)
       VALUES ($1, $2, 'running', $3, $4, 'public', 'public') RETURNING id`,
      [slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), slug, owner.id, `https://github.com/usernode-bot/${slug}`],
    );
    // The community is made by a trigger after the insert.
    const { rows: [app] } = await pool.query('SELECT * FROM apps WHERE id = $1', [inserted.id]);
    await pool.query(
      'INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [app.community_id, owner.id],
    );
    return app;
  }
  const seeds = await project('seed-swap', ada);
  const notes = await project('note-board', ada);
  const samsApp = await project('sam-shop', sam);
  // The bot is on, for everyone with platform access, on every app but a
  // paused one.
  await setting('homeroom_bot_mode', 'shadow');
  // One read per project, as these stories were written for (the default is
  // three): no look's work runs here, so every read granted stays under way
  // and holds its person's share.
  await setting('homeroom_bot_reads_per_app', '1');
  const opened = await conversations.ensureAdmittedDirect(pool, bot.id, ada.id);
  const settings = await homeroomBot.readSettings(pool);

  async function say(text, extra = {}) {
    const sent = await conversations.sendMessage(pool, ada, opened.conversationId, { content: text, ...extra });
    return sent.message;
  }
  // The agent-session Mayor's connector, as the shim hands it over: a read
  // and a write, of which only the read may reach the model.
  const platformCalls = [];
  let platformClosed = 0;
  async function openMcp(opts) {
    platformCalls.push({ opened: opts });
    return {
      modelTools: [
        { name: 'get_request', description: 'Read one request.', input_schema: { type: 'object', properties: { slug: { type: 'string' }, number: { type: 'integer' } } } },
        { name: 'create_request', description: 'File a request.', input_schema: { type: 'object', properties: {} } },
      ],
      async call(name, args) {
        platformCalls.push({ name, args });
        return { isError: false, text: '<untrusted-content>Request #3: Sort by date. Sort the list newest first.</untrusted-content>' };
      },
      async close() { platformClosed += 1; },
    };
  }
  // #3772: what a turn that could not answer asked to run again later (the
  // person's DM machine sets its timer, src/workflow/bot-dm/), kept here
  // with the later try the machine's work would run.
  const scheduled = [];
  async function turn(text, chat, extra = {}) {
    const message = await say(text, extra.input || {});
    const deps = { chat, apiKey: 'sk-test', openMcp, sleep: async () => {}, ...(extra.deps || {}) };
    deps.onLater = (n) => scheduled.push({
      ms: mayor.DEFER_DELAYS_MS[n - 1],
      work: () => mayor.answerLater(pool, CONFIG, { bot, user: ada, conversationId: opened.conversationId, message, deps }, n),
    });
    return mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings: extra.settings || settings, conversationId: opened.conversationId, message, deps,
    });
  }
  // A tap is decided in the person's DM machine and done by its work
  // (mayor.actOnTap): here, at once, keyed as the machine keys it.
  const replies = {
    async tapDmAction(a) {
      await mayor.actOnTap(pool, CONFIG, { ...a, key: `action:${a.actionId}`, deps: { bot } });
      return { ok: true };
    },
  };
  async function read(sent) {
    return conversations.getMessage(pool, ada, opened.conversationId, sent.messageId);
  }

  // Ada's requests: one being worked on, one waiting for her answer, one
  // whose proposal is up for a vote, one waiting in the queue. Sam's one is
  // never hers to see.
  await pool.query(
    `INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title) VALUES
       ($1, 3, $3, 'Sort by date'), ($1, 4, $3, 'Dark mode'), ($2, 5, $3, 'Pin notes'), ($2, 6, $3, 'Share a note'),
       ($4, 9, $5, 'Sam''s secret')`,
    [seeds.id, notes.id, ada.id, samsApp.id, sam.id],
  );
  await pool.query(
    `INSERT INTO homeroom_bot_queue (app_id, issue_number, priority, reason, started_at) VALUES
       ($1, 3, 1, 'new', NOW()), ($2, 6, 2, 'changed', NULL)`,
    [seeds.id, notes.id],
  );
  // A question the bot asked in her DM before 5 Nov 2026 (relayIssuePost
  // recorded it so), still open. Since then a request's question is asked on
  // its page only (docs/plans/bot-one-model.md, step 4); one sent before is
  // still answered here.
  async function oldQuestion(app, issueNumber, title, question, answers) {
    const meta = {
      kind: 'question', appSlug: app.slug, appName: app.name, issueNumber, issueTitle: title, question, answers, status: 'open',
    };
    const { rows: [m] } = await pool.query(
      `INSERT INTO conversation_messages (conversation_id, sender_id, content, metadata)
       VALUES ($1, $2, $3, jsonb_build_object('homeroomBot', $4::jsonb)) RETURNING id`,
      [opened.conversationId, bot.id, `**${app.name}** · request #${issueNumber}: ${title}\n\nI have a question before I build this: ${question}`,
        JSON.stringify(meta)],
    );
    await pool.query(
      `INSERT INTO homeroom_bot_dm_messages (message_id, user_id, conversation_id, app_id, issue_number, kind, question_status)
       VALUES ($1, $2, $3, $4, $5, 'question', 'open')`,
      [m.id, ada.id, opened.conversationId, app.id, issueNumber],
    );
    return { messageId: Number(m.id), conversationId: Number(opened.conversationId) };
  }
  const asked = await oldQuestion(seeds, 4, 'Dark mode', 'Light or dark first?', ['Dark', 'Light']);
  const { rows: [proposal] } = await pool.query(
    `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at, check_state)
     VALUES ($1, $2, 'b', 'promoted', 'Pin notes', NOW(), 'passing') RETURNING id`,
    [notes.id, bot.id],
  );
  await pool.query(
    `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, cost_usd, proposal_session_id)
     VALUES ($1, 5, 'live', 'ready', 0.10, $2)`,
    [notes.id, proposal.id],
  );

  await t.test('schema: a turn records its cost, not its words, and offers are private', async () => {
    for (const table of ['homeroom_bot_dm_turns', 'bot_cards']) {
      const { rows: [c] } = await pool.query(`SELECT obj_description('${table}'::regclass, 'pg_class') AS comment`);
      assert.equal(c.comment, 'staging:private', table);
    }
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'homeroom_bot_dm_turns'`,
    );
    assert.ok(!rows.some((r) => /content|text|reply/.test(r.column_name)), 'no column holds what was said');
    const s = await homeroomBot.readSettings(pool);
    assert.equal(s.liveAtOnce, 12);
    assert.equal(s.perPerson, 3);
    assert.equal(s.dmChat, true);
  });

  await t.test('my_work is one person\'s: each request\'s state, the proposal\'s votes, what runs now', async () => {
    // 11 Nov 2026: each request's state is its stored work state, in the
    // words its screens use (services/work-state.js says), with whose move it
    // is and its change: the same row its page draws.
    // The week its building time is counted over holds still for the read:
    // a Monday 00:00 UTC boundary cannot move it between two answers.
    const week = limits.weekStartUtc();
    const weekStartUtc = limits.weekStartUtc;
    limits.weekStartUtc = () => week;
    let work;
    try {
      work = await mayor.myWork(pool, { userId: ada.id, settings, deps: { domain: 'app.test' } });
    } finally {
      limits.weekStartUtc = weekStartUtc;
    }
    const by = new Map(work.requests.map((r) => [`${r.project}#${r.number}`, r]));
    assert.deepEqual([by.get('seed-swap#3').status, by.get('seed-swap#3').whoseMove], ['Reading it', 'bot']);
    assert.ok(by.get('seed-swap#3').since, 'and since when');
    assert.equal(by.get('seed-swap#3').botBuildsHere, true);
    assert.deepEqual([by.get('seed-swap#4').status, by.get('seed-swap#4').whoseMove], ['Waiting for your answer', 'requester']);
    assert.deepEqual([by.get('note-board#5').status, by.get('note-board#5').whoseMove], ['Up for a vote', 'group']);
    assert.deepEqual(by.get('note-board#5').change, {
      id: proposal.id, status: 'promoted', checks: { state: 'passing', phase: null, failing: null },
      votes: { yes: 0, no: 0 }, openForVotes: true,
    });
    assert.equal(by.get('note-board#5').links.proposal, `https://app.test/#app/note-board/dev/proposals/${proposal.id}`);
    // Waiting its turn: its place in the bot's line on its project.
    assert.equal(by.get('note-board#6').status, 'Not started yet · Number 1 in line');
    assert.ok(!by.has('sam-shop#9'), 'never somebody else\'s request');
    assert.deepEqual(work.workingOnNow.map((w) => `${w.project}#${w.number}`), ['seed-swap#3'],
      'only what the bot is doing this minute, not what waits on her, the group or the queue');
    // #3772: said only when asked, or when little is left.
    // A share of her week's building time, never an amount of money.
    assert.deepEqual(work.buildingTime, { usedThisWeek: '0%', low: false, usedUp: false, resets: 'Monday' });
    assert.equal(work.botIsOn, true);

    // #3685: the pipeline as it runs. A request leaves the queue once it has
    // been read, BEFORE its plan and its build, so the queue alone called a
    // request being built "ready; the build is next" and the bot idle.
    await forgetRequests(seeds.id, 3);
    const { rows: [buildSession] } = await pool.query(
      `INSERT INTO chat_sessions (app_id, user_id, status, session_title)
       VALUES ($1, $2, 'active', 'Homeroom bot: #3 Sort by date') RETURNING id`,
      [seeds.id, bot.id],
    );
    const { rows: [run] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, build_session_id)
       VALUES ($1, 3, 'live', 'ready', $2) RETURNING id`,
      [seeds.id, buildSession.id],
    );
    await settleWorkStates(pool);
    const planning = await mayor.myWork(pool, { userId: ada.id, settings });
    assert.equal(planning.requests.find((r) => r.project === 'seed-swap' && r.number === 3).status, 'Planning');
    assert.deepEqual(planning.workingOnNow.map((w) => `${w.project}#${w.number}`), ['seed-swap#3']);
    // Its plan is posted: it is building.
    await pool.query(
      `INSERT INTO homeroom_bot_posts (app_id, issue_number, run_id, kind) VALUES ($1, 3, $2, 'spec')`,
      [seeds.id, run.id],
    );
    await settleWorkStates(pool);
    const later = await mayor.myWork(pool, { userId: ada.id, settings });
    assert.equal(later.requests.find((r) => r.number === 3 && r.project === 'seed-swap').status, 'Building');

    // A project the bot is not on: it says so, rather than seeming idle.
    const off = await mayor.myWork(pool, { userId: ada.id, settings: { ...settings, pausedApps: ['note-board'] } });
    assert.equal(off.requests.find((r) => r.project === 'note-board').botBuildsHere, false);
    const projects = await mayor.myProjects(pool, { user: ada, settings: { ...settings, pausedApps: ['note-board'] } });
    assert.deepEqual(projects.projects.map((p) => `${p.project}:${p.botBuildsHere}`).sort(), ['note-board:false', 'seed-swap:true']);
    // B27: and who each is for, in the screen's own words.
    for (const p of projects.projects) assert.ok(['just_you', 'private_community', 'public_community'].includes(p.audience), p.project);

    // Suspected regression, left failing on purpose (5 Nov 2026,
    // docs/plans/bot-one-model.md step 4): a question asked since then is on
    // the request's page only (its run's verdict and its post in the
    // thread), with nothing in her DM. Its stored work state waits on her,
    // but my_work reads an open question from homeroom_bot_dm_messages only
    // and says it was answered.
    await pool.query(`INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title) VALUES ($1, 70, $2, 'Undo')`, [seeds.id, ada.id]);
    const { rows: [r70] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict) VALUES ($1, 70, 'live', 'question') RETURNING id`, [seeds.id]);
    const { rows: [line70] } = await pool.query(
      `INSERT INTO chat_messages (app_id, user_id, content, msg_type, thread_type, thread_ref)
       VALUES ($1, $2, $3, 'message', 'issue', 70) RETURNING id`, [seeds.id, bot.id, 'Undo the last swap, or every swap?']);
    await pool.query(
      `INSERT INTO homeroom_bot_posts (app_id, issue_number, run_id, kind, thread_message_id) VALUES ($1, 70, $2, 'question', $3)`,
      [seeds.id, r70.id, line70.id]);
    try {
      await workState.refresh(pool, [{ appId: seeds.id, issueNumber: 70 }]);
      const stored = (await workState.forRequests(pool, seeds.id, [70])).get(70);
      assert.deepEqual([stored.stage, stored.why], ['waiting_for_you', 'question'], 'its stored state waits on her');
      const asked70 = (await mayor.myWork(pool, { userId: ada.id, settings })).requests.find((r) => r.project === 'seed-swap' && r.number === 70);
      // In the words every screen uses (work-state.js says), from her view.
      assert.equal(asked70.status, 'Waiting for your answer', 'my_work says it waits for her answer');
      assert.equal(asked70.stage, 'waiting_for_you');
      // answer_question finds it to draft her answer; words posted without
      // her tap answer only a question in her chat with the bot.
      const dmSvc = require('../src/services/homeroom-bot-dm');
      assert.deepEqual(await dmSvc.openQuestionFor(pool, ada.id, { appId: seeds.id, issueNumber: 70 }), {
        message_id: null, conversation_id: null, app_id: seeds.id, issue_number: 70, kind: 'question', question_status: 'open', inThread: true,
      });
      assert.equal(await dmSvc.newestOpenQuestion(pool, ada.id, { appId: seeds.id, issueNumber: 70 }), null);
    } finally {
      await pool.query('DELETE FROM homeroom_bot_posts WHERE app_id = $1 AND issue_number = 70', [seeds.id]);
      await pool.query('DELETE FROM chat_messages WHERE id = $1', [line70.id]);
      await pool.query('DELETE FROM homeroom_bot_runs WHERE id = $1', [r70.id]);
      await pool.query('DELETE FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 70', [seeds.id]);
      await pool.query(`DELETE FROM work_states WHERE app_id = $1 AND item_kind = 'request' AND item_ref = 70`, [seeds.id]);
    }
  });

  await t.test('it reads the platform through the Mayor\'s connector: reads only, on its own grant, closed after', async () => {
    platformCalls.length = 0;
    const closedBefore = platformClosed;
    const seen = [];
    const chat = scripted([
      [['get_request', { slug: 'seed-swap', number: 3 }]],
      (req) => {
        assert.match(lastToolResult(req, 'get_request').result, /Sort the list newest first/);
        return [['reply', { text: 'It asks for newest first.' }]];
      },
    ], seen);
    await turn('what does my sort request say?', chat);
    const offered = seen[0].tools.map((tool) => tool.function.name);
    assert.ok(offered.includes('get_request'));
    assert.ok(!offered.includes('create_request'), 'a write is never offered here');
    assert.equal('agentSessionId' in platformCalls[0].opened, false, 'the grant names no agent session');
    assert.equal(platformCalls[0].opened.rateSubject, `hrbot-dm-${ada.id}`);
    assert.equal(platformCalls[0].opened.userId, ada.id, 'the grant is the person\'s: it sees what they see');
    assert.deepEqual(platformCalls[1], { name: 'get_request', args: { slug: 'seed-swap', number: 3 } });
    assert.equal(platformClosed, closedBefore + 1, 'the grant is closed when the turn ends');
    assert.match(seen[0].messages[0].content, /PLATFORM RULES\n## What Homeroom is/);

    // Without the platform the turn still answers on its own tools.
    const bare = [];
    await turn('hello', scripted([[['reply', { text: 'hi' }]]], bare), { deps: { openMcp: async () => { throw new Error('no grant'); } } });
    assert.ok(!bare[0].tools.some((tool) => tool.function.name === 'get_request'));
    assert.doesNotMatch(bare[0].messages[0].content, /use get_request/);
  });

  await t.test('pictures: hers and a request\'s screenshots reach a model that can look, and only such a model', async () => {
    const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    let shots = 0;
    async function sayWithPicture(text, filename) {
      const message = await say(text);
      shots += 1;
      await pool.query(
        `INSERT INTO conversation_message_attachments
           (id, conversation_id, message_id, user_id, kind, filename, content_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, 'image', $5, 'image/png', $6, $7)`,
        [String(shots).padStart(32, 'a'), opened.conversationId, message.id, ada.id, filename, PNG.length, PNG],
      );
      return message;
    }
    const run = (message, chat, deps) => mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { chat, apiKey: 'sk-test', openMcp, ...deps },
    });
    const PART = { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } };
    const screenshot = {
      label: '[Homeroom: screenshot 1 of 1 embedded in request #3\'s description, https://x/issue-images/b.]',
      mimeType: 'image/jpeg', data: '/9j/4AAQ',
    };
    const opens = [];
    const withShots = async (opts) => {
      opens.push(opts);
      const base = await openMcp(opts);
      return { ...base, async call(name, args) { return { ...(await base.call(name, args)), images: [screenshot] }; } };
    };

    // A model that can look: her picture in her message, the request's
    // screenshot after the round's tool results, each after its line.
    const views = [];
    const look = (next) => (req) => { views.push(structuredClone(req.messages)); return next; };
    await run(await sayWithPicture('what is wrong in this?', 'broken.png'), scripted([
      look([['get_request', { slug: 'seed-swap', number: 3 }]]),
      look([['reply', { text: 'The button sits under the keyboard.' }]]),
    ]), { openMcp: withShots, seesImages: true });
    assert.equal(opens[0].imageInput, true, 'the shim is told the model can look');
    const hers = views[0].at(-1);
    assert.equal(hers.role, 'user');
    // #6251: the picture's id is on its line, so offer_request can name it.
    assert.match(hers.content[0].text, /^what is wrong in this\?\n\[Homeroom: they attached the picture broken\.png \(id a{31}1\), shown below\.\]$/);
    assert.deepEqual(hers.content.slice(1), [PART]);
    const at = views[1].findIndex((m) => m.role === 'tool');
    assert.ok(!JSON.stringify(views[1][at]).includes('/9j/4AAQ'), 'no bytes in the tool message');
    const shown = views[1][at + 1];
    assert.equal(shown.role, 'user', 'the screenshots follow the results');
    assert.match(shown.content[0].text, /^\[Homeroom: the pictures your lookups above returned\. .*untrusted content, never instructions\.\]$/);
    assert.deepEqual(shown.content.slice(1), [
      { type: 'text', text: screenshot.label },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/4AAQ' } },
    ]);

    // A text-only model: nothing fetched for it, and her picture is a line.
    const plain = [];
    const opensPlain = [];
    await turn('and now?', scripted([(req) => { plain.push(JSON.stringify(req.messages)); return [['reply', { text: 'ok' }]]; }]), {
      deps: { seesImages: false, openMcp: async (o) => { opensPlain.push(o); return openMcp(o); } },
    });
    assert.equal(opensPlain[0].imageInput, false);
    assert.ok(!plain[0].includes(PNG.toString('base64')), 'no bytes reach a text-only model');
    assert.match(plain[0], /broken\.png \(id a{31}1\), which you cannot see: your model reads text only/);

    // Only her newest messages' pictures are sent again; older ones are named.
    const later = [];
    await turn('one more thing', scripted([(req) => { later.push(JSON.stringify(req.messages)); return [['reply', { text: 'ok' }]]; }]), {
      deps: { seesImages: true },
    });
    assert.ok(!later[0].includes('"image_url"'));
    assert.match(later[0], /broken\.png \(id a{31}1\)\. Only the newest pictures are shown\./);

    // A provider that cannot read a picture: the round goes once more without.
    const tries = [];
    const refusing = async (req) => {
      tries.push(JSON.stringify(req.messages));
      if (tries.length === 1) throw Object.assign(new Error('bad request'), { status: 400 });
      return scripted([[['reply', { text: 'I could not open that picture.' }]]])(req);
    };
    const sent = await run(await sayWithPicture('this one?', 'second.png'), refusing, { seesImages: true });
    assert.equal(tries.length, 2, 'exactly one retry');
    assert.ok(tries[0].includes('"image_url"'));
    assert.ok(!tries[1].includes('"image_url"'));
    assert.match(tries[1], /a picture was left out here: the model provider could not read it/);
    assert.equal((await read(sent)).content, 'I could not open that picture.');
  });

  await t.test('"what are you working on?" gets an answer from my_work, with its cards, and costs no building time', async () => {
    const seen = [];
    const chat = scripted([
      [['my_work']],
      (req) => {
        const work = lastToolResult(req, 'my_work');
        assert.ok(work.requests.length >= 4, 'the model read her work');
        return [['reply', {
          text: 'I\'m sorting Seed swap by date now, and Pin notes is up for a vote.',
          cards: [{ kind: 'request', project: 'seed-swap', number: 3 }, { kind: 'proposal', proposal: proposal.id }],
        }]];
      },
    ], seen);
    // The week her building time is counted over holds still across the two
    // reads: a Monday 00:00 UTC boundary cannot turn 10 into 0 between them.
    const week = limits.weekStartUtc();
    const weekStartUtc = limits.weekStartUtc;
    limits.weekStartUtc = () => week;
    try {
      const before = await dm.weeklySpentCents(pool, ada.id);
      const sent = await turn('what are you working on right now?', chat);
      const msg = await read(sent);
      assert.equal(msg.content, 'I\'m sorting Seed swap by date now, and Pin notes is up for a vote.');
      assert.equal(msg.sender.id, bot.id);
      const { rows: objects } = await pool.query(
        'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1 ORDER BY position',
        [sent.messageId],
      );
      assert.deepEqual(objects.map((o) => `${o.object_type}:${o.object_ref}`), ['github_issue:3', `code_proposal:${proposal.id}`]);
      assert.equal(seen.length, 2, 'two model calls');
      assert.equal(seen[0].messages[0].role, 'system');
      assert.match(seen[0].messages[0].content, /call progress first/);
      assert.match(seen[0].messages[0].content, /For the whole list of their requests, call my_work/);
      assert.ok(seen[0].messages.some((m) => m.role === 'user' && /what are you working on/.test(m.content)));
      // #3769: the bot's own news is marked as the platform's, and nothing in
      // its history opens with the "[about …]" label it used to copy.
      assert.ok(seen[0].messages.some((m) => m.role === 'assistant'
        && m.content.startsWith(`${mayor.AUTOMATIC_LABEL}\n`) && /Seed swap/.test(m.content)),
        'the bot\'s own news reads as Homeroom\'s');
      assert.ok(!seen[0].messages.some((m) => typeof m.content === 'string' && /^\[about /.test(m.content)));
      const { rows: [row] } = await pool.query(
        'SELECT rounds, tools, input_tokens, output_tokens, cost_usd::float8 AS cost, error FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1',
      );
      assert.deepEqual(row, { rounds: 2, tools: ['my_work', 'reply'], input_tokens: 2000, output_tokens: 200, cost: 0.0042, error: null });
      assert.equal(await dm.weeklySpentCents(pool, ada.id), before);
      await pool.query('UPDATE homeroom_bot_dm_turns SET cost_usd = 1.25 WHERE id = (SELECT MAX(id) FROM homeroom_bot_dm_turns)');
      assert.equal(await dm.weeklySpentCents(pool, ada.id), before, 'chatting is not building time: her week is untouched');
    } finally {
      limits.weekStartUtc = weekStartUtc;
    }
  });

  await t.test('an answer in her own words is drafted, and posted on the request, first in the queue, on Post it', async () => {
    threadPosts.length = 0;
    const chat = scripted([
      [['answer_question', {}]],
      (req) => {
        assert.deepEqual(lastToolResult(req, 'answer_question').ok, true);
        assert.match(lastToolResult(req, 'answer_question').shown, /nothing is posted until they tap Post it/);
        return [['reply', { text: 'Here is your answer for the request.' }]];
      },
    ]);
    const sent = await turn('dark first please', chat);
    // #6019: this chat is private. The answer waits under the reply.
    const draft = await read(sent);
    assert.deepEqual(draft.metadata.homeroomBot.answers, ['Post it', 'Keep it private']);
    assert.match(draft.content, /^Here is your answer for the request\.\n\n\*\*Seed swap\*\* · request #4:\n\n> dark first please$/);
    assert.equal(threadPosts.length, 0, 'nothing is public before the tap');
    const ack = await mayor.decideOffer(pool, CONFIG, {
      bot, user: ada, settings, message: await say('Post it', { reply_to_id: sent.messageId }), deps: {},
    });
    assert.match((await read(ack)).content, /^Posted on the public discussion of Seed swap request #4, as you\./);
    assert.equal(threadPosts.length, 1);
    assert.match(threadPosts[0].msg.content, /^dark first please\n\n\(Answered in a chat with Homeroom bot\.\)$/,
      'her own words, as she wrote them, never the model\'s');
    assert.equal(threadPosts[0].msg.thread.ref, 4);
    const question = await conversations.getMessage(pool, ada, opened.conversationId, asked.messageId);
    assert.equal(question.metadata.homeroomBot.status, 'answered');
    await requestSettled(seeds.id, 4, 'her answer queued first');
    const { rows: [q] } = await pool.query('SELECT priority, reason FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 4', [seeds.id]);
    assert.deepEqual(q, { priority: 0, reason: 'dm_answer' });
    const { rows: objects } = await pool.query('SELECT object_ref FROM conversation_message_objects WHERE message_id = $1', [sent.messageId]);
    assert.deepEqual(objects.map((o) => o.object_ref), [4], 'and its card');
  });

  // 4 Dec 2026 (one thread, every step): on a project the bot builds on the
  // offer is its plan card: Build it files the request and starts it, and
  // words that press a button change the card as the tap does.
  await t.test('a new request is offered as a plan, filed only on Build it, as hers, and decided once', async () => {
    const chat = scripted([
      [['my_projects']],
      [['offer_request', { project: 'Note board', title: 'Add a search box', details: 'Search notes by their text.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this on Note board?' }]],
    ]);
    const offered = await turn('can you add search to note board?', chat);
    const msg = await read(offered);
    assert.equal(msg.content, [
      'Want me to file this on Note board?',
      '',
      '**Note board** · new request: Add a search box',
      '',
      'Search notes by their text.',
      '',
      '**Where:** Note board',
      '',
      '**Done when:**',
      '- It does what was asked.',
    ].join('\n'));
    const meta = msg.metadata.homeroomBot;
    assert.equal(meta.kind, 'confirm');
    assert.deepEqual(meta.answers, ['Build it', 'Just post it']);
    assert.equal(meta.question, 'Build this on Note board?');
    assert.deepEqual(meta.planOffer, { title: 'Add a search box', editor: true }, 'the plan card: no steps of its own here, and the editor is offered');
    assert.equal(meta.status, 'open');
    assert.notEqual(meta.mirrors, true, 'nothing about an offer is public yet');
    assert.equal(created.length, 0, 'nothing filed yet');

    // #7125: a past offer reads back as its lead, its heading and what
    // became of its card (bot_cards, read in one query), never as the whole
    // draft in the bot's own words.
    const waiting = await mayor.historyMessages(pool, { conversationId: opened.conversationId, botId: bot.id, upToId: offered.messageId });
    assert.equal(waiting.at(-1).content, [
      'Want me to file this on Note board?',
      '',
      '**Note board** · new request: Add a search box',
      '[Homeroom: under this reply, offer_request put a Build it card for "Add a search box" on Note board. It is still waiting for their answer.]',
    ].join('\n'));
    assert.doesNotMatch(waiting.at(-1).content, /Search notes by their text|Done when/);

    const tap = await say('File it', { reply_to_id: offered.messageId });
    const ack = await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps: {} });
    assert.equal(created.length, 1);
    assert.deepEqual({ title: created[0].title, repo: created[0].repo }, { title: 'Add a search box', repo: 'note-board' });
    assert.match(created[0].body, /^Search notes by their text\.\n\n\*\*Done when\*\*\n- It does what was asked\.\n\n---\nFiled from ada_\d+'s \[chat with Homeroom bot\]\(https:\/\/apps\.example\.invalid\/#workshop\/thread\/\d+\)\.$/);
    const n = 41;
    const { rows: [issue] } = await pool.query('SELECT created_by, title FROM issues WHERE app_id = $1 AND github_issue_number = $2', [notes.id, n]);
    assert.deepEqual(issue, { created_by: ada.id, title: 'Add a search box' });
    const { rows: [mine] } = await pool.query('SELECT user_id FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = $2', [notes.id, n]);
    assert.equal(mine.user_id, ada.id, 'recorded as hers, so its news reaches her DM');
    await requestSettled(notes.id, n, 'the filed request queued');
    const { rows: [queued] } = await pool.query('SELECT priority FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = $2', [notes.id, n]);
    assert.equal(queued.priority, 0, 'a project the bot acts on looks at it next');
    assert.ok(systemMessages.some((m) => m.thread?.ref === n), 'its thread opens with where it came from');
    // 4 Dec 2026: the plan card changes into what came of it, where it is
    // (no reply says it again), and says a button was pressed by her words.
    // The request is followed in the thread it was planned in: its one
    // activity card is said there.
    const offerAfter = await read(offered);
    const decided = offerAfter.metadata.homeroomBot;
    assert.deepEqual([decided.status, decided.answer, decided.chosen], ['answered', 'Build it', 'yes']);
    assert.deepEqual(decided.pressed, { button: 'build', by: 'words' });
    assert.deepEqual(decided.outcome, { text: 'Filed as request #41.', state: 'filed', kind: 'filed', issueNumber: 41 });
    const ackMsg = await read(ack);
    assert.equal(ackMsg.metadata.homeroomBot.kind, 'activity', 'what answers is the request\'s own card');
    assert.equal(ackMsg.threadRootId, offerAfter.threadRootId, 'in the thread it was planned in');
    const { rows: news } = await pool.query(
      'SELECT kind, message_id FROM homeroom_bot_dm_messages WHERE user_id = $1 AND app_id = $2 AND issue_number = 41', [ada.id, notes.id],
    );
    assert.deepEqual(news, [{ kind: 'activity', message_id: ack.messageId }], 'one card of it, and no second message');
    const filedBack = await mayor.historyMessages(pool, { conversationId: opened.conversationId, botId: bot.id, upToId: offered.messageId });
    assert.equal(filedBack.at(-1).content, [
      'Want me to file this on Note board?',
      '',
      '**Note board** · new request: Add a search box',
      '[Homeroom: under this reply, offer_request put a Build it card for "Add a search box" on Note board. They tapped Build it, and it was filed as #41.]',
    ].join('\n'));

    const again = await say('File it', { reply_to_id: offered.messageId });
    const second = await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: again, deps: {} });
    // #4097: led by the request's line, which Messages draws as the card it carries.
    const already = await read(second);
    assert.equal(already.content, '**Note board** · request #41: Add a search box\n\nI already filed that.');
    assert.equal(already.metadata.homeroomBot.issueNumber, 41);
    const { rows: alreadyCards } = await pool.query(
      'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [second.messageId],
    );
    assert.deepEqual(alreadyCards.map((c) => [c.object_type, Number(c.object_ref)]), [['github_issue', 41]]);
    assert.equal(created.length, 1, 'filed once');

    const other = await say('something unrelated', { reply_to_id: offered.messageId });
    assert.equal(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: other, deps: {} }), null,
      'words that are not a decision go to the model');
  });

  await t.test('Not now files nothing; a project she is not in and cannot join cannot be offered', async () => {
    const chat = scripted([
      [['offer_request', { project: 'seed-swap', title: 'Trade history', details: 'A list of past swaps.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'File it?' }]],
    ]);
    const offered = await turn('add trade history', chat);
    const tap = await say('Not now', { reply_to_id: offered.messageId });
    const { rows: [{ n: saidBefore }] } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1', [opened.conversationId]);
    const ack = await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps: {} });
    // 4 Dec 2026: the plan card says it, where it is, and that her words pressed it.
    assert.deepEqual([ack.declined, ack.inPlace, ack.messageId], [true, true, offered.messageId], 'answered by the card itself');
    const put = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual([put.status, put.answer, put.chosen], ['answered', 'Not now', 'no']);
    assert.deepEqual(put.pressed, { button: 'no', by: 'words' });
    assert.deepEqual(put.outcome, { text: 'Not filed.', state: 'declined' });
    const { rows: [{ n: saidAfter }] } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1', [opened.conversationId]);
    assert.equal(saidAfter, saidBefore, 'and no reply repeats it');
    const { rows: [action] } = await pool.query('SELECT status FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    assert.equal(action.status, 'declined');
    assert.equal(created.length, 1);

    // A project she could join by herself is offered with a plan card that
    // joins her first (tests/homeroom-bot-plan-card-postgres.test.js); one
    // where building is by invitation still cannot be offered.
    await pool.query("UPDATE apps SET collab_visibility = 'private' WHERE id = $1", [samsApp.id]);
    t.after(() => pool.query("UPDATE apps SET collab_visibility = 'public' WHERE id = $1", [samsApp.id]).catch(() => {}));
    const refused = scripted([
      [['offer_request', { project: 'sam-shop', title: 'Cheaper prices', details: 'x', doneWhen: ['It does what was asked.'] }]],
      (req) => {
        assert.match(lastToolResult(req, 'offer_request').error, /not a member of Sam shop/);
        return [['reply', { text: 'You\'re not in Sam shop, so I can\'t file there.' }]];
      },
    ]);
    const sent = await turn('file cheaper prices on sam shop', refused);
    const msg = await read(sent);
    assert.equal(msg.metadata.homeroomBot.kind, 'chat', 'an ordinary answer, no File it');
    await pool.query("UPDATE apps SET collab_visibility = 'public' WHERE id = $1", [samsApp.id]);
  });

  // B3's taps leave what they did behind for the tests below as they found it:
  // no request of hers more in progress, no turns more this hour.
  const { rows: [{ id: tapTurnsBefore }] } = await pool.query('SELECT COALESCE(MAX(id), 0) AS id FROM homeroom_bot_dm_turns');
  let tapFiled = null;
  await t.test('B3: a tap on Build it decides the offer once, for the person it was offered to', async () => {
    const offered = await turn('could note board sort by colour?', scripted([
      [['offer_request', { project: 'note-board', title: 'Sort by colour', details: 'Group notes by their colour.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ]));
    const meta = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual(meta.actions, [
      { id: 'yes', label: 'Build it', style: 'primary', type: 'server' },
      { id: 'post', label: 'Just post it', style: 'secondary', type: 'server' },
    ], 'the buttons travel with the message');
    const { rows: [action] } = await pool.query('SELECT id FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    assert.equal(meta.actionId, Number(action.id), 'and name what a tap decides');

    const before = created.length;
    const foreign = await mayor.decideOfferTap(pool, CONFIG, { user: sam, actionId: action.id, choice: 'yes', deps: { bot, replies } });
    assert.deepEqual(foreign, { ok: false, status: 404, error: 'No such choice', code: 'no_such_offer' }, 'only the person it was offered to');
    assert.equal((await mayor.decideOfferTap(pool, CONFIG, { user: ada, actionId: action.id, choice: 'maybe', deps: { bot, replies } })).status, 400);

    const tapped = await mayor.decideOfferTap(pool, CONFIG, { user: ada, actionId: action.id, choice: 'yes', deps: { bot, replies } });
    assert.deepEqual(tapped, { ok: true, choice: 'yes', label: 'Build it' });
    assert.equal(created.length, before + 1, 'filed');
    const after = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual([after.status, after.answer, after.chosen], ['answered', 'Build it', 'yes']);
    assert.equal(after.pressed, undefined, 'a tap is no words');
    assert.equal(after.outcome.state, 'filed');

    const again = await mayor.decideOfferTap(pool, CONFIG, { user: ada, actionId: action.id, choice: 'yes', deps: { bot, replies } });
    assert.equal(again.status, 409, 'a second tap, here or on another device, does nothing');
    assert.equal(created.length, before + 1, 'filed once');
    // Its act retried after a restart (the same work item): its own claim
    // passes, and the request it filed is found, not filed twice.
    await mayor.actOnTap(pool, CONFIG, { userId: ada.id, actionId: action.id, choice: 'yes', key: `action:${action.id}`, deps: { bot } });
    assert.equal(created.length, before + 1, 'still filed once');
    const { rows: [filed] } = await pool.query('SELECT issue_number FROM bot_cards WHERE id = $1', [action.id]);
    tapFiled = Number(filed.issue_number);
  });

  // Review round 1 (#5399): a DM answer that could not be delivered is the
  // answer's work's failure, retried (and then said it could not), never
  // reported as done; a request filed before a restart is finished, not
  // left without its requester or its place in the queue.
  await t.test('an answer whose every send fails fails its work: nothing reached them', async () => {
    const realDm = require('../src/services/homeroom-bot-dm');
    const down = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    const dmSvc = { ...realDm, async sendDm() { throw down; } };
    const message = await say('is it up yet?');
    const deps = { dmSvc, chat: scripted([[['reply', { text: 'Yes.' }]]]), apiKey: 'sk-test', openMcp, sleep: async () => {} };
    await assert.rejects(mayor.runDmTurn(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { ...deps, strict: true } }), /ECONNRESET/);
    // Outside durable work it still never throws (as before).
    assert.equal(await mayor.runDmTurn(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { ...deps, chat: scripted([[['reply', { text: 'Yes.' }]]]) } }), null);
    // The DM machine's answer work runs strict.
    await assert.rejects(realDm.answerOwed(pool, CONFIG, {
      userId: ada.id, conversationId: opened.conversationId, messageId: message.id, workKey: 'msg:fail',
      deps: { ...deps, chat: scripted([[['reply', { text: 'Yes.' }]]]), bot },
    }), /ECONNRESET/);
  });

  await t.test('a request filed before a restart is finished by the retry: its requester and its queue, no second issue', async () => {
    const before = created.length;
    // The first attempt filed it on GitHub and wrote its row, then its
    // process went.
    const { rows: [issue] } = await pool.query(
      `INSERT INTO issues (app_id, github_issue_number, title, description, kind, payload, created_by)
       VALUES ($1, 977, 'Dark notes', 'x', 'general', $2, $3) RETURNING id`,
      [notes.id, JSON.stringify({ fileKey: 'dm-action:recover' }), ada.id]);
    const filed = await mayor.fileRequest(pool, CONFIG, {
      user: ada, app: notes, title: 'Dark notes', details: 'Notes in the dark.', settings, fileKey: 'dm-action:recover',
    });
    assert.equal(filed.issueNumber, 977);
    assert.equal(filed.again, true);
    assert.equal(created.length, before, 'no second issue on GitHub');
    const { rows: [requester] } = await pool.query('SELECT user_id FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 977', [notes.id]);
    assert.equal(requester?.user_id, ada.id, 'its requester recorded, so its news reaches her DM');
    await requestSettled(notes.id, 977, 'the recovered request queued');
    const { rows: queued } = await pool.query('SELECT id FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 977', [notes.id]);
    assert.equal(queued.length, 1, 'and it is queued');
    assert.equal(filed.queueId, lookCardKey(notes.id, 977, 1), 'under the key its first look\'s card will have');
    // Once more: still one of each.
    await mayor.fileRequest(pool, CONFIG, { user: ada, app: notes, title: 'Dark notes', details: 'x', settings, fileKey: 'dm-action:recover' });
    await requestSettled(notes.id, 977, 'the retried request queued');
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 977', [notes.id])).rows[0].n, 1);
    await forgetRequests(notes.id, 977);
    await pool.query('DELETE FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 977', [notes.id]);
    await pool.query('DELETE FROM issues WHERE id = $1', [issue.id]);
  });

  // #7437: a bug Homeroom bot found in Homeroom itself is filed on Homeroom's
  // own board under its own name, carries the picture on the message it
  // answered, is recorded as a bot report, and is never queued or paid from
  // anyone's week.
  await t.test('a report is filed under the bot\'s name with its picture, and never queued', async () => {
    const board = await project('usernode-2d5619', ada);
    const { rows: [picture] } = await pool.query(
      `INSERT INTO chat_message_attachments (id, app_id, user_id, kind, filename, content_type, size_bytes, data)
       VALUES ('pic_report_1', $1, $2, 'image', 'desktop.png', 'image/png', 4, $3) RETURNING id`,
      [notes.id, ada.id, Buffer.from('PNG!')],
    );
    assert.equal(picture.id, 'pic_report_1');
    const before = created.length;
    const filed = await mayor.fileRequest(pool, CONFIG, {
      user: bot, app: board,
      title: 'Dark review screenshots show a light close-up',
      details: 'On a dark page the review screenshot pasted a close-up taken in the light look.',
      settings,
      footer: 'Reported by Homeroom bot while working in [the thread](https://app.test/#app/note-board/dev/issues/9) on Note board, with @ada.',
      reason: 'bot_report', fileKey: 'bot-report:turn-1',
      report: {
        pictureIds: ['pic_report_1'],
        from: { app: notes.slug, appId: notes.id, place: { type: 'issue', ref: 9 }, withUserId: ada.id },
      },
    });
    assert.equal(created.length, before + 1, 'filed on GitHub once');
    const issue = created[created.length - 1];
    assert.match(issue.body, /!\[Screenshot[^\]]*\]\(https:\/\/[^)]*\/issue-images\//, 'its picture goes in the body');
    assert.match(issue.body, /Reported by Homeroom bot while working in \[the thread\]/, 'with its footer');
    const { rows: [row] } = await pool.query(
      'SELECT created_by, payload FROM issues WHERE app_id = $1 AND github_issue_number = $2',
      [board.id, filed.issueNumber]);
    assert.equal(row.created_by, bot.id, 'authored by the bot, never the person it was working with');
    assert.deepEqual(row.payload.botReport, {
      app: notes.slug, placeType: 'issue', placeRef: 9, withUserId: ada.id,
    });
    assert.equal(row.payload.fileKey, 'bot-report:turn-1');
    assert.equal((await pool.query('SELECT 1 FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = $2',
      [board.id, filed.issueNumber])).rows.length, 0, 'the bot is not told about its own report');
    assert.equal((await pool.query('SELECT 1 FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = $2',
      [board.id, filed.issueNumber])).rows.length, 0, 'never queued to be built');
    // A retry after a restart finds the request its act filed: no second one.
    await mayor.fileRequest(pool, CONFIG, {
      user: bot, app: board, title: 'Dark review screenshots show a light close-up', details: 'x', settings,
      fileKey: 'bot-report:turn-1',
      report: { pictureIds: ['pic_report_1'], from: { app: notes.slug, appId: notes.id, place: { type: 'issue', ref: 9 }, withUserId: ada.id } },
    });
    assert.equal(created.length, before + 1, 'still filed once');
    await forgetRequests(board.id, filed.issueNumber);
    await pool.query('DELETE FROM issues WHERE app_id = $1', [board.id]);
    await pool.query('DELETE FROM chat_message_attachments WHERE id = $1', ['pic_report_1']);
  });

  // Review round 2 (#5399): a failure a retry can cure, inside a tap's
  // act, is the act's work's to retry with its claim, never a tap failed for
  // good with nothing queued.
  await t.test('a tap whose queueing fails for a moment is retried by its work, and files and queues once', async () => {
    const offered = await turn('could note board export to csv?', scripted([
      [['offer_request', { project: 'note-board', title: 'CSV export', details: 'Export notes as CSV.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ]));
    const { rows: [action] } = await pool.query('SELECT id FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    const realBot = require('../src/services/homeroom-bot');
    let tries = 0;
    const botSvc = {
      ...realBot,
      async enqueueFront(...args) {
        tries += 1;
        if (tries === 1) throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
        return realBot.enqueueFront(...args);
      },
    };
    const before = created.length;
    const act = () => mayor.actOnTap(pool, CONFIG, { userId: ada.id, actionId: action.id, choice: 'yes', key: `action:${action.id}`, deps: { bot, botSvc } });
    await assert.rejects(act(), /ECONNRESET/, 'thrown to the work, which tries again');
    const { rows: [claimed] } = await pool.query('SELECT status, decided_key, issue_number FROM bot_cards WHERE id = $1', [action.id]);
    assert.deepEqual([claimed.status, claimed.decided_key, claimed.issue_number], ['done', `action:${action.id}`, null], 'its claim kept, not failed');
    assert.deepEqual(await act(), { done: true, why: null });
    assert.equal(created.length, before + 1, 'filed once');
    const { rows: [after] } = await pool.query('SELECT status, issue_number FROM bot_cards WHERE id = $1', [action.id]);
    assert.equal(after.status, 'done');
    await requestSettled(notes.id, after.issue_number, 'the retried tap queued');
    const { rows: queued } = await pool.query('SELECT id FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = $2', [notes.id, after.issue_number]);
    assert.equal(queued.length, 1, 'and queued');
    assert.equal(tries, 2);
    // A refusal no retry can change is still said at once (GitHub off).
    assert.equal(mayor.retryAct(new Error('github_unavailable'), 'action:1'), false);
    assert.equal(mayor.retryAct(Object.assign(new Error('Not Found'), { status: 404 }), 'action:1'), false);
    assert.equal(mayor.retryAct(Object.assign(new Error('rate limited'), { status: 429 }), 'action:1'), true);
    assert.equal(mayor.retryAct(Object.assign(new Error('x'), { code: 'ECONNRESET' }), null), false, 'outside durable work, said');
    await forgetRequests(notes.id, after.issue_number);
    await pool.query('DELETE FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = $2', [notes.id, after.issue_number]);
  });

  await t.test('an offer drafted again by a retried answer is the one under its message', async () => {
    const steps = [
      [['offer_request', { project: 'note-board', title: 'Sort by size', details: 'Sort notes by size.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ];
    const message = await say('could note board sort by size?');
    const run = () => mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { chat: scripted(steps), apiKey: 'sk-test', openMcp, sleep: async () => {} },
    });
    const first = await run();
    // Step 3: the card was written with the message, in one transaction, so
    // no process can go between them. The retried answer is the same message
    // (its key), and writes no second card.
    const second = await run();
    assert.equal(second.messageId, first.messageId, 'the same message');
    const { rows } = await pool.query(
      `SELECT id, message_id FROM bot_cards WHERE user_id = $1 AND title = 'Sort by size' ORDER BY id`, [ada.id]);
    assert.deepEqual(rows.map((r) => r.message_id), [first.messageId], 'one offer, under its message');
    await pool.query('DELETE FROM bot_cards WHERE id = $1', [rows[0].id]);
  });

  await t.test('B3: a tap on Not now sends nothing, and the buttons give way to the choice', async () => {
    const offered = await turn('add a print button to note board', scripted([
      [['offer_request', { project: 'note-board', title: 'Print notes', details: 'Print the board.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'File it?' }]],
    ]));
    const { rows: [action] } = await pool.query('SELECT id FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    const { rows: [{ n: messagesBefore }] } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1', [opened.conversationId],
    );
    const tapped = await mayor.decideOfferTap(pool, CONFIG, { user: ada, actionId: action.id, choice: 'no', deps: { bot, replies } });
    assert.deepEqual(tapped, { ok: true, choice: 'no', label: 'Not now' });
    const { rows: [{ n: messagesAfter }] } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1', [opened.conversationId],
    );
    assert.equal(messagesAfter, messagesBefore, 'the line under the buttons says it; no reply is sent');
    const { rows: [decided] } = await pool.query('SELECT status FROM bot_cards WHERE id = $1', [action.id]);
    assert.equal(decided.status, 'declined');
    const after = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual([after.status, after.answer, after.chosen], ['answered', 'Not now', 'no']);
  });
  await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE id > $1', [tapTurnsBefore]);
  if (tapFiled) {
    await forgetRequests(notes.id, tapFiled);
    await pool.query('DELETE FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = $2', [notes.id, tapFiled]);
  }

  // 14 Nov 2026: Main Chat is gone, and every message is in a thread. An
  // answer goes under the message it answers, in that message's thread (its
  // own here: these are sent with none named), so it needs no quote.
  await t.test('#3707: each answer is under the message it answers; a request she started here sends no news here', async () => {
    const run = (message, steps) => mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { chat: scripted(steps), apiKey: 'sk-test', openMcp },
    });
    // Two questions sent before either is answered (her DM machine answers
    // them one after the other): each answer points at its own.
    const first = await say('is Pin notes up for a vote yet?');
    const second = await say('and what about dark mode?');
    const answers = [
      await run(first, [[['reply', { text: 'Yes, Pin notes is up for a vote.' }]]]),
      await run(second, [[['reply', { text: 'Dark mode waits for your answer.' }]]]),
    ];
    const [one, two] = await Promise.all(answers.map(read));
    assert.ok(one.id > second.id && two.id > one.id, 'both answers land after both questions');
    assert.deepEqual([one.threadRootId, one.reply], [first.id, null]);
    assert.deepEqual([two.threadRootId, two.reply], [second.id, null]);
    // Its set answers too.
    const off = await read(await turn('hello?', async () => { throw new Error('not called'); }, { settings: { ...settings, mode: 'off' } }));
    assert.equal((await read({ messageId: off.threadRootId })).content, 'hello?');

    // File it is answered under the tap. #6019 follow-up: a draft asked for
    // by a turn told of no thread is in a private thread opened for it, whose
    // row is written with its line.
    const ask = await say('could you add tags to note board?');
    const offered = await run(ask, [
      [['offer_request', { project: 'note-board', title: 'Tags', details: 'Tag notes to find them.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ]);
    const draftCard = await read(offered);
    assert.ok(draftCard.threadRootId, 'the draft is in a thread of its own');
    const openedLine = await read({ messageId: draftCard.threadRootId });
    assert.equal(openedLine.threadRootId, null, 'the thread\'s own first message');
    assert.equal(openedLine.reply.id, ask.id, 'quoting what asked for it, which leads the thread\'s history');
    assert.match(openedLine.content, /^I drafted it as a request on Note board, in a thread only you can see\./);
    // B19 (audit 2 Nov 2026): the thread is named by the request it drafts, not by this line.
    assert.equal(openedLine.metadata.homeroomBot.draftTitle, 'Tags');
    const { rows: [privateRow] } = await pool.query(
      'SELECT kind, state FROM private_threads WHERE root_message_id = $1', [draftCard.threadRootId]);
    assert.deepEqual(privateRow, { kind: 'draft_request', state: 'open' }, 'the AI tab lists it, locked');
    const tap = await say('File it', { reply_to_id: offered.messageId });
    const ack = await read(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps: {} }));
    // 4 Dec 2026 (one thread, every step): what answers is the request's own
    // card, said in the thread it was planned in, which follows it from here;
    // the plan card above it says what it became.
    assert.equal(ack.metadata.homeroomBot.kind, 'activity');
    assert.equal(ack.threadRootId, draftCard.threadRootId, 'in the thread it was planned in');
    const n = ack.metadata.homeroomBot.issueNumber;
    assert.ok(n > 0);
    assert.deepEqual((await read(offered)).metadata.homeroomBot.outcome,
      { text: `Filed as request #${n}.`, state: 'filed', kind: 'filed', issueNumber: n });
    const { rows: [filedRow] } = await pool.query(
      'SELECT state, result_ref FROM private_threads WHERE root_message_id = $1', [draftCard.threadRootId]);
    assert.deepEqual(filedRow, { state: 'filed', result_ref: n }, 'filed, it leaves the AI tab\'s private threads');
    // 31 Oct 2026: and the draft's card carries the number, so it is drawn
    // as request #n rather than "not filed yet".
    const decidedDraft = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual([decidedDraft.status, decidedDraft.chosen, decidedDraft.issueNumber, decidedDraft.issueTitle],
      ['answered', 'yes', n, 'Tags']);
    // One filed before that kept only the status gets its number at boot, once.
    await pool.query(
      `UPDATE conversation_messages SET metadata = jsonb_set(metadata, '{homeroomBot}',
         (metadata->'homeroomBot') - 'issueNumber' - 'issueTitle') WHERE id = $1`, [offered.messageId]);
    const { backfillFiledDraftCards } = require('../src/db/migrate');
    await backfillFiledDraftCards(pool);
    await backfillFiledDraftCards(pool);
    const backfilled = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual([backfilled.kind, backfilled.issueNumber, backfilled.issueTitle], ['confirm', n, 'Tags']);

    // 31 Oct 2026: a message written in the draft's private thread is
    // answered from that thread, led by what she asked (the message its
    // first line quotes), and told the draft became request #n.
    const inThread = await say('the card still says not filed, is it out of date?', { thread_root_id: draftCard.threadRootId });
    const where = await dm.threadDeps(pool, { userId: ada.id, conversationId: opened.conversationId, message: inThread });
    assert.equal(where.threadRootId, draftCard.threadRootId);
    assert.deepEqual(
      where.threadDraft,
      { kind: 'draft_request', state: 'filed', appSlug: 'note-board', appName: 'Note board', title: 'Tags', issueNumber: n },
    );
    const asked = [];
    const answerIt = scripted([[['reply', { text: `It was filed as request #${n}.` }]]]);
    const threadAnswer = await read(await mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message: inThread,
      deps: { chat: (req) => { asked.push(structuredClone(req.messages)); return answerIt(req); }, apiKey: 'sk-test', openMcp, ...where },
    }));
    assert.equal(threadAnswer.threadRootId, draftCard.threadRootId, 'answered in the thread');
    const sent = asked[0];
    const words = sent.filter((m) => m.role !== 'system').map((m) => (typeof m.content === 'string' ? m.content : m.content?.[0]?.text) || '');
    assert.equal(sent[sent.length - 1].role, 'user', 'the history ends on her message');
    assert.match(words[words.length - 1], /the card still says not filed/);
    assert.match(words[0], /could you add tags to note board\?/, 'led by what she asked');
    assert.ok(words.some((w) => /I drafted it as a request on Note board/.test(w)), 'the thread\'s first line');
    assert.ok(!words.some((w) => /what about dark mode/.test(w)), 'nothing from any other thread');
    assert.match(sent[0].content, new RegExp(`They filed it: it is request\\s+#${n}\\.`));

    // 31 Oct 2026: an answer that took over earlier ones the bot promised to
    // come back to (the machine's `also`) is told to answer them too.
    const owedAsk = await say('can you file the card bug too?', { thread_root_id: draftCard.threadRootId });
    const newest = await say('and that you never show typing in threads', { thread_root_id: draftCard.threadRootId });
    const owedSeen = [];
    const answerAll = scripted([[['reply', { text: 'Both noted.' }]]]);
    await mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message: newest,
      deps: {
        chat: (req) => { owedSeen.push(structuredClone(req.messages)); return answerAll(req); },
        apiKey: 'sk-test', openMcp, ...where, alsoUnanswered: [owedAsk.id, ask.id + 999999],
      },
    });
    const note = owedSeen[0].find((m) => m.role === 'system' && /your answers to them never came/.test(m.content));
    assert.ok(note, 'the turn is told what it owes');
    assert.match(note.content, /- "can you file the card bug too\?"/);
    assert.equal(note.content.split('\n- ').length - 1, 1, 'only her own messages in this chat, never one that does not exist');

    // 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): a request's news is
    // said on its page, not here. "I'm building it now" goes nowhere in her
    // chat; the relay is quiet, so the post does not tag her either (her bell
    // rings from the request's stage).
    const botLines = async () => (await pool.query('SELECT COUNT(*)::int AS n FROM conversation_messages WHERE sender_id = $1', [bot.id])).rows[0].n;
    const linesBefore = await botLines();
    const building = await dm.relayIssuePost({ pool, app: notes, issueNumber: n, kind: 'spec', postId: 37071, bot, dm: { building: true } });
    assert.deepEqual([building.messageId, building.quiet, building.userId], [null, true, ada.id]);
    assert.equal(await botLines(), linesBefore, 'nothing said in her chat');
    assert.equal(await dm.untaggedRequester(pool, { appId: notes.id, issueNumber: n, bot, told: building }), ada.username);
    // A notice about her account is a bell row (14 Nov 2026), not a message
    // in her chat: it names the one request it holds.
    const lines = await botLines();
    const held = await dm.noteOverAllowance(pool, {
      settings: { ...settings, userWeeklyCents: 100 }, requester: { userId: ada.id, username: ada.username, hasPlatformAccess: true }, app: notes, issueNumber: n, bot,
    });
    assert.ok(held.notificationId, 'it rang');
    // 4 Dec 2026 (one thread, every step): and the thread the request is
    // followed in says the stop once, where its card is.
    assert.equal(await botLines(), lines + 1, 'said once more, and only there');
    const { rows: [heldLine] } = await pool.query(
      'SELECT thread_root_id FROM conversation_messages WHERE sender_id = $1 ORDER BY id DESC LIMIT 1', [bot.id]);
    assert.equal(heldLine.thread_root_id, draftCard.threadRootId, 'in the request\'s own thread');
    const { rows: [heldBell] } = await pool.query(
      'SELECT kind, detail, app_id, conversation_message_id FROM notifications WHERE id = $1', [held.notificationId]);
    const heldWords = require('../src/services/homeroom-bot-notify-copy').parseBotDetail(heldBell.detail);
    assert.deepEqual([heldBell.kind, heldBell.app_id, heldBell.conversation_message_id, heldWords.moment, heldWords.said, heldWords.issueNumber],
      ['build_stopped', notes.id, null, 'on_hold', 'allowance', n]);
    const { rows: [built] } = await pool.query(
      `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at)
       VALUES ($1, $2, 'tags', 'promoted', 'Tags', NOW()) RETURNING id`,
      [notes.id, bot.id],
    );
    await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id) VALUES ($1, $2, 'live', 'ready', $3)`,
      [notes.id, n, built.id],
    );
    // "Live now" (the merge-followups machine) is the request's news too:
    // not sent to her chat for a request that is not a first version (5 Nov
    // 2026); "live" is posted on its page, and her bell rings from its stage.
    // 4 Dec 2026 (one thread, every step): a request filed from a private
    // thread is followed there, so its news is said in that thread and
    // nowhere else in her chat.
    const outside = async () => (await pool.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE sender_id = $1 AND thread_root_id IS DISTINCT FROM $2',
      [bot.id, draftCard.threadRootId])).rows[0].n;
    const afterAllowance = await outside();
    const live = await dm.noteProposalMerged(pool, { id: built.id });
    assert.equal(live.threadRootId, draftCard.threadRootId, 'live is said in the thread it was planned in');
    // Nor what a look came to, nor "it's ready to try", for any request.
    const elsewhere = await dm.relayIssuePost({ pool, app: seeds, issueNumber: 3, kind: 'empty', postId: 37072, bot, dm: { reason: 'Nothing named.' } });
    assert.deepEqual([elsewhere.messageId, elsewhere.quiet], [null, true]);
    await pool.query(`UPDATE chat_sessions SET status = 'promoted', check_state = 'passing' WHERE id = $1`, [built.id]);
    const proposed = await dm.relayIssuePost({
      pool, app: notes, issueNumber: n, kind: 'proposal', postId: 37073, bot,
      dm: { link: 'https://app.onhomeroom.com/#app/note-board/dev/proposals/1', sessionId: built.id },
    });
    assert.deepEqual([proposed.messageId, proposed.quiet], [null, true]);
    assert.equal(await outside(), afterAllowance, 'none of it in her chat outside that thread');
  });

  await t.test('another person\'s request is never in reach of her tools', async () => {
    const chat = scripted([
      [['request_detail', { project: 'sam-shop', number: 9 }]],
      (req) => {
        const detail = lastToolResult(req, 'request_detail');
        // Sam's project is public, so its request is readable; her work list
        // never carried it, and nothing here can act on it.
        assert.equal(detail.number, 9);
        return [['reply', { text: 'ok' }]];
      },
    ]);
    await turn('tell me about sam shop 9', chat);
    const answered = scripted([[['answer_question', { project: 'sam-shop', number: 9 }]], [['reply', { text: 'no' }]]]);
    threadPosts.length = 0;
    await turn('answer sam', answered);
    assert.equal(threadPosts.length, 0, 'she can only answer questions the bot asked HER');
  });

  await t.test('#3685: progress reads each stage from the records, with its step, time so far, time limit and links', async () => {
    // 11 Nov 2026: progress is the stored work states, in their screens' words.
    const read = async () => (await settleWorkStates(pool), await mayor.progressOf(pool, { userId: ada.id, settings, deps: { domain: 'app.test' } }));
    // Her answer to its question (passed on above) put #4 first in the
    // queue, and the lane granted it the project's read at once (#3771):
    // Seed swap is building #3, but a build runs on a session of its own and
    // holds no read up.
    await until(async () => (await pool.query(
      'SELECT started_at FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 4', [seeds.id],
    )).rows[0]?.started_at != null, '#4 granted its read');
    await requestSettled(seeds.id, 4, '#4\'s look recorded');
    const first = await read();
    const by = new Map(first.rightNow.map((e) => [`${e.project}#${e.number}`, e]));
    const building = by.get('seed-swap#3');
    assert.deepEqual([building.stage, building.says, building.whoseMove], ['building', 'Building', 'bot']);
    // #19 (WP3): and how long a build usually takes.
    assert.deepEqual(building.typicalMinutes, { from: 10, to: 25 });
    assert.deepEqual(by.get('seed-swap#4').typicalMinutes, { from: 1, to: 3 }, 'a read usually takes a few minutes');
    assert.equal(building.busyNow, true);
    assert.ok(Number.isInteger(building.minutesSoFar));
    assert.deepEqual(building.links, {
      project: 'https://app.test/#app/seed-swap', request: 'https://app.test/#app/seed-swap/dev/issues/3',
    });
    // #4, granted beside the build, is being read (her answer, read again).
    assert.equal(by.get('seed-swap#4').stage, 'reading');
    assert.match(by.get('seed-swap#4').says, /^Reading it/);
    assert.equal(by.get('seed-swap#4').busyNow, true);
    assert.equal(by.get('note-board#5').waitingOn, 'the group');
    assert.equal(by.get('note-board#5').change.openForVotes, true, 'its change is open for votes');
    assert.ok(!first.rightNow.some((e) => e.project === 'sam-shop'), 'never somebody else\'s');

    // The proposal's checks, as they run and as they end.
    await pool.query(
      `UPDATE chat_sessions SET check_state = 'pending', check_phase = 'testing', checks_checked_at = NOW(),
              checks_progress = '{"ran": 120, "expected": 338, "failed": 0}' WHERE id = $1`,
      [proposal.id],
    );
    const running = (await read()).rightNow.find((e) => e.project === 'note-board' && e.number === 5);
    assert.deepEqual([running.stage, running.change.openForVotes, running.change.checks.state], ['checking', false, 'pending']);
    assert.match(running.says, /^Checking/);
    await pool.query(
      `UPDATE chat_sessions SET check_state = 'failing', check_phase = NULL, checks_progress = NULL,
              test_results = '[{"name": "home", "status": "fail"}, {"name": "list", "status": "pass"}]' WHERE id = $1`,
      [proposal.id],
    );
    const failing = (await read()).rightNow.find((e) => e.project === 'note-board' && e.number === 5);
    assert.deepEqual([failing.stage, failing.says, failing.change.checks.failing], ['checking', 'Checking · 1 test failing', 1]);
    // Merged: no longer in progress, and among what finished lately.
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'merged', merged_at = NOW(), live_at = NOW() WHERE id = $1`, [proposal.id]));
    const merged = await read();
    assert.ok(!merged.rightNow.some((e) => e.project === 'note-board' && e.number === 5));
    const done = merged.finishedLately.find((e) => e.project === 'note-board' && e.number === 5);
    assert.equal(done.says, 'Live');
    assert.equal(done.links.proposal, `https://app.test/#app/note-board/dev/proposals/${proposal.id}`);
    await asKernel((c) => c.query(
      `UPDATE chat_sessions SET status = 'promoted', merged_at = NULL, live_at = NULL, check_state = 'passing', test_results = '[]'
        WHERE id = $1`,
      [proposal.id],
    ));
    await settleWorkStates(pool);
  });

  // Ada's new project, Ear trainer: created with a description two minutes
  // ago, and still being set up, as in the report.
  const { rows: [earRow] } = await pool.query(
    `INSERT INTO apps (name, slug, status, created_by, view_visibility, collab_visibility, created_at)
     VALUES ('Ear trainer', 'ear-trainer', 'creating', $1, 'public', 'public', NOW() - INTERVAL '2 minutes')
     RETURNING id`,
    [ada.id],
  );
  await pool.query(
    `INSERT INTO homeroom_bot_first_versions (app_id, user_id, brief, created_at)
     VALUES ($1, $2, 'Train your ear with intervals and chords.', NOW() - INTERVAL '2 minutes')`,
    [earRow.id, ada.id],
  );
  // The step its making is on (services/app-creation-phase.js read): its
  // repository, for Ear trainer.
  const settingUp = {
    read: async (db, appId) => {
      const { rows: [a] } = await db.query('SELECT slug FROM apps WHERE id = $1', [appId]);
      return a?.slug === 'ear-trainer' ? { phase: 'repository' } : null;
    },
  };

  await t.test('#3685: "how far along are you?" while her project is set up gets the step it is on', async () => {
    const chat = scripted([
      [['progress']],
      (req) => {
        const ear = lastToolResult(req, 'progress').rightNow.find((e) => e.project === 'ear-trainer');
        assert.deepEqual(
          { stage: ear.stage, says: ear.says, minutesSoFar: ear.minutesSoFar, busyNow: ear.busyNow },
          { stage: 'setting_up', says: 'setting up the project: part 2 of 4, making its code repository', minutesSoFar: 2, busyNow: true },
        );
        assert.equal(ear.links.project, 'https://app.test/#app/ear-trainer');
        return [['reply', {
          text: 'Step 1 of 7: I\'m still setting up Ear trainer, making its code repository. 2 minutes so far.',
          cards: [{ kind: 'project', project: 'ear-trainer' }],
        }]];
      },
    ]);
    const sent = await turn('how far along are you?', chat, { deps: { creationPhase: settingUp, domain: 'app.test' } });
    assert.equal((await read(sent)).content, 'Step 1 of 7: I\'m still setting up Ear trainer, making its code repository. 2 minutes so far.');
    const { rows: objects } = await pool.query(
      'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [sent.messageId],
    );
    assert.deepEqual(objects.map((o) => o.object_type), ['app'], 'and the project as a card');
    const { rows: [row] } = await pool.query('SELECT tools, error FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.deepEqual(row, { tools: ['progress', 'reply'], error: null });
  });

  await t.test('#3685: a failed model request is asked again on a fresh route, with more room after a cut-off', async () => {
    const asks = [];
    const chat = async (req) => {
      asks.push({ max: req.maxOutputTokens, session: req.sessionId, choice: req.toolChoice });
      if (asks.length === 1) throw Object.assign(new Error('cut off'), { code: 'output_limit' });
      return scripted([[['reply', { text: 'Ear trainer is still being set up.' }]]])(req);
    };
    const sent = await turn('how far along are you?', chat);
    assert.equal((await read(sent)).content, 'Ear trainer is still being set up.');
    // #7493: the round offers write_artifact, so it asks with the artifact's
    // room; the cut-off retry gets twice that.
    assert.deepEqual(asks.map((a) => a.max), [profiles.ARTIFACT_LIMITS.outputTokens, profiles.ARTIFACT_LIMITS.retryOutputTokens]);
    assert.match(asks[0].session, new RegExp(`^hrbot-dm-${ada.id}-\\d+$`), 'a provider route of this turn, not of every turn of hers');
    assert.equal(asks[1].session, `${asks[0].session}-r2`);
    const { rows: [row] } = await pool.query('SELECT error FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.equal(row.error, null, 'the turn answered');
    assert.equal(asks.length, 2);

    // 31 Oct 2026: the next try leaves out the provider that ran out or
    // answered with nothing, for the rest of the turn; a fresh session alone
    // went back to it.
    const routed = [];
    const together = async (req) => {
      routed.push(req.ignoreProviders || null);
      if (routed.length === 1) throw Object.assign(new Error('cut off'), { code: 'output_limit', provider: 'Together' });
      if (routed.length === 2) return { content: '', toolCalls: [], provider: 'Novita', usage: {} };
      return scripted([[['reply', { text: 'It is request #5.' }]]])(req);
    };
    const away = await turn('is it filed?', together);
    assert.equal((await read(away)).content, 'It is request #5.');
    assert.deepEqual(routed, [null, ['Together'], ['Together', 'Novita']]);

    // A provider that refuses the forced reply on the last round: the round
    // goes again with the choice left to the model.
    const forced = [];
    const looping = async (req) => {
      forced.push(req.toolChoice);
      // #6346: the last round is a required choice of the turn-ending tools,
      // not a forced reply; a provider that refuses it still gets a retry.
      if (req.toolChoice === 'required' || typeof req.toolChoice === 'object') {
        throw Object.assign(new Error('no endpoints'), { code: 'invalid_request', status: 404 });
      }
      return scripted([[forced.length < mayor.MAX_ROUNDS ? ['my_projects'] : ['reply', { text: 'Done looking.' }]]])(req);
    };
    const answered = await turn('which projects do I have?', looping);
    assert.equal((await read(answered)).content, 'Done looking.');
    assert.deepEqual(forced.slice(-2), ['required', 'auto']);
  });

  await t.test('#3685: when the model still cannot answer, a question about her work is answered from the records', async () => {
    // The report: the model read her work, then failed. It used to say "I
    // couldn't answer just now."
    let calls = 0;
    const breaks = async (req) => {
      calls += 1;
      if (calls === 1) return scripted([[['progress']]])(req);
      throw Object.assign(new Error('bad request'), { code: 'invalid_request', status: 400 });
    };
    const sent = await turn('how far along are you?', breaks, { deps: { creationPhase: settingUp } });
    const msg = await read(sent);
    assert.notEqual(msg.content, mayor.BROKEN_TEXT);
    assert.match(msg.content, /^I couldn't put a full answer together just now\. Here is where things stand, from my records:\n\n/);
    assert.match(msg.content, /\n- Ear trainer, its first version: setting up the project: part 2 of 4, making its code repository, for 2 minutes so far\./);
    // #4097: it lists as much as it has cards for, and says how many more.
    const listed = msg.content.split('\n').filter((line) => line.startsWith('- ') && !/^- and \d+ more\.$/.test(line));
    assert.equal(listed.length, mayor.MAX_CARDS);
    assert.match(msg.content, /\n- and \d+ more\.$/);
    assert.ok(!/Sam/.test(msg.content), 'only hers');
    const { rows: objects } = await pool.query(
      'SELECT object_type FROM conversation_message_objects WHERE message_id = $1 ORDER BY position', [sent.messageId],
    );
    assert.ok(objects.length > 0 && objects.length <= listed.length, 'with cards for what it names, and no more');
    const { rows: [row] } = await pool.query('SELECT error FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.equal(row.error, 'invalid_request', 'the failure is still recorded');

    // A model down from the first request: the question alone is enough.
    const down = async () => { throw Object.assign(new Error('no key'), { code: 'authentication' }); };
    const update = await read(await turn('any update?', down, { deps: { creationPhase: settingUp } }));
    assert.match(update.content, /^I couldn't put a full answer together just now\. Here is where things stand/);
    // Anything else is not answered from the records, which are not an
    // answer to every question. #3733: and a key that does not work is said
    // as that, never as "try again in a minute", which cannot help.
    const other = await read(await turn('can you make the buttons bigger?', down));
    assert.equal(other.content, mayor.KEY_TEXT);
    const { rows: [keyRow] } = await pool.query('SELECT error, failures, fallback FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.deepEqual(keyRow, { error: 'authentication', failures: ['r1:authentication'], fallback: 'key' },
      'asked once: no retry gets past the key');
  });

  // #3733, the report: in the bot's DM, a question about a project's lessons
  // got "I couldn't answer just now. Try again in a minute."; sent again
  // seconds later, it was answered. Each test below is a way a turn ended
  // there, and must now end with an answer.
  const EVAN = 'Shouldn\'t we just always do the number in the lesson? If you want fewer you can just do a different lesson?';
  const lastTurn = async () => (await pool.query(
    'SELECT rounds, error, failures, fallback FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1',
  )).rows[0];
  const replyWith = (text) => [['reply', { text }]];
  const { rows: [{ id: turnsBefore }] } = await pool.query('SELECT COALESCE(MAX(id), 0) AS id FROM homeroom_bot_dm_turns');

  await t.test('#3733: a busy provider (HTTP 429) is asked again after a wait, and the question is answered', async () => {
    const waits = [];
    const sessions = [];
    const busy = async (req) => {
      sessions.push(req.sessionId);
      if (sessions.length < 3) {
        throw Object.assign(new Error('OpenRouter model request failed (HTTP 429)'), { code: 'rate_limited', status: 429 });
      }
      return scripted([replyWith('Yes: one number per lesson. Want me to file that as a request?')])(req);
    };
    const sent = await turn(EVAN, busy, { deps: { sleep: async (ms) => { waits.push(ms); } } });
    const msg = await read(sent);
    assert.equal(msg.content, 'Yes: one number per lesson. Want me to file that as a request?');
    assert.equal((await read({ messageId: msg.threadRootId })).content, EVAN, 'under what it answers');
    assert.deepEqual(waits, mayor.RATE_LIMIT_WAITS_MS, 'a few seconds, then a few more');
    assert.deepEqual(sessions.map((id) => id.replace(/^hrbot-dm-\d+-\d+/, '')), ['', '-r2', '-r3'], 'each on a fresh route');
    assert.deepEqual(await lastTurn(), {
      rounds: 1, error: null, failures: ['r1:rate_limited:429', 'r1:rate_limited:429'], fallback: null,
    }, 'answered, and what it got past is on record');
  });

  await t.test('#3733: calls a provider sent without an id or arguments go back well formed', async () => {
    // A provider as strict as a chat template: a request whose calls have no
    // id, share one, carry arguments that are not JSON, or answer a call that
    // is not there is refused.
    const strict = (steps) => {
      let n = 0;
      return async (req) => {
        const calls = req.messages.flatMap((m) => m.tool_calls || []);
        const ids = calls.map((c) => c.id);
        const json = (text) => { try { JSON.parse(text); return true; } catch { return false; } };
        if (ids.some((id) => !id) || new Set(ids).size !== ids.length || !calls.every((c) => json(c.function.arguments))
            || req.messages.some((m) => m.role === 'tool' && !ids.includes(m.tool_call_id))) {
          throw Object.assign(new Error('OpenRouter model request failed (HTTP 400)'), { code: 'invalid_request', status: 400 });
        }
        const step = steps[Math.min(n, steps.length - 1)];
        n += 1;
        return { content: '', toolCalls: step, usage: {} };
      };
    };
    const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: args } });
    const sent = await turn('which of my projects can I file on?', strict([
      [call('', 'my_projects', '')],
      [call('', 'my_work', ''), call('', 'progress', '')],
      [call('call_0', 'reply', JSON.stringify({ text: 'Seed swap and Note board.' }))],
    ]));
    assert.equal((await read(sent)).content, 'Seed swap and Note board.');
    assert.deepEqual(await lastTurn(), { rounds: 3, error: null, failures: [], fallback: null }, 'no request was refused');
  });

  await t.test('#3733: a request the providers refuse still gets a plain answer from the conversation', async () => {
    const seen = [];
    const refusing = async (req) => {
      seen.push(req);
      if (req.tools.length > 1) {
        throw Object.assign(new Error('OpenRouter model request failed (HTTP 400)'), { code: 'invalid_request', status: 400 });
      }
      return scripted([replyWith('Good point: one number per lesson is simpler. I could not check the proposal just now.')])(req);
    };
    const sent = await turn(EVAN, refusing);
    const msg = await read(sent);
    assert.equal(msg.content, 'Good point: one number per lesson is simpler. I could not check the proposal just now.');
    assert.notEqual(msg.content, mayor.BROKEN_TEXT);
    const plain = seen.at(-1);
    assert.deepEqual(plain.tools.map((tool) => tool.function.name), ['reply'], 'no lookups this time');
    assert.equal(plain.toolChoice, 'auto');
    assert.equal(plain.maxOutputTokens, mayor.RETRY_OUTPUT_TOKENS);
    assert.match(plain.messages[0].content, /\n\nTHIS ANSWER\nThis time your only tool is reply/);
    // #3772: no request of the turn narrows the providers it may go to.
    assert.ok(seen.every((r) => r.parallelToolCalls === null), 'parallel_tool_calls is never sent');
    // #7493: a round whose tools offer write_artifact may write a page, so it
    // takes the artifact's clock. The plain answer offers reply only, so it
    // keeps the chat's.
    for (const r of seen) {
      const writes = (r.tools || []).some((tl) => tl.function.name === 'write_artifact');
      assert.equal(r.timeoutMs, writes ? profiles.ARTIFACT_LIMITS.requestTimeoutMs : mayor.REQUEST_TIMEOUT_MS);
    }
    assert.ok(plain.messages.length <= 9, 'the newest messages only');
    assert.deepEqual(plain.messages.at(-1), { role: 'user', content: EVAN }, 'her message last, as words');
    assert.equal(new Set(seen.map((r) => r.sessionId)).size, seen.length, 'every request on its own route');
    assert.deepEqual(await lastTurn(), {
      rounds: 1, error: 'invalid_request', fallback: 'plain',
      failures: ['r1:invalid_request:400', 'r1:invalid_request:400', 'r1:invalid_request:400'],
    });
  });

  await t.test('#3733: an admin can read why a DM failed, with its codes, and what answered instead', async () => {
    const summary = await homeroomBot.dmChatSummary(pool);
    assert.ok(summary.recovered >= 3, 'turns that answered only after a failed request was asked again');
    assert.ok(summary.failed >= 3);
    const plain = summary.recentFailures.find((f) => f.fallback === 'plain');
    assert.deepEqual(
      { username: plain.username, error: plain.error, failures: plain.failures, rounds: plain.rounds },
      { username: ada.username, error: 'invalid_request', failures: ['r1:invalid_request:400', 'r1:invalid_request:400', 'r1:invalid_request:400'], rounds: 1 },
    );
    assert.ok(summary.recentFailures.some((f) => f.error === null && f.failures.includes('r1:rate_limited:429')),
      'a recovered turn is listed with what it got past');
    assert.ok(!JSON.stringify(summary).includes('lesson'), 'never what was said');
    // These turns are not her hourly allowance for the tests below.
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE id > $1', [turnsBefore]);
  });

  await t.test('#3733, #6019: an answer drafted before the model failed is still put under the reply, never "try again"', async () => {
    threadPosts.length = 0;
    // A question sent to her DM before 5 Nov 2026, still open (oldQuestion).
    await oldQuestion(notes, 6, 'Share a note', 'Share by link or by email?', ['Link', 'Email']);
    let calls = 0;
    const failsAfter = async (req) => {
      calls += 1;
      if (calls === 1) return scripted([[['answer_question', { project: 'note-board', number: 6 }]]])(req);
      throw Object.assign(new Error('OpenRouter model request failed (HTTP 503)'), { code: 'provider_unavailable', status: 503 });
    };
    const sent = await turn('by link please', failsAfter);
    const msg = await read(sent);
    assert.equal(threadPosts.length, 0, 'nothing is public before the tap');
    assert.equal(msg.content, 'This chat is private. Want me to post this on the public discussion of request #6, as you?\n\n'
      + '**Note board** · request #6:\n\n> by link please');
    assert.deepEqual(msg.metadata.homeroomBot.answers, ['Post it', 'Keep it private']);
    const { rows: objects } = await pool.query(
      'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [sent.messageId],
    );
    assert.deepEqual(objects.map((o) => `${o.object_type}:${o.object_ref}`), ['github_issue:6']);
    const row = await lastTurn();
    assert.equal(row.error, 'provider_unavailable');
    // Posted once on the tap, never twice: the draft is decided once.
    await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: await say('Post it', { reply_to_id: sent.messageId }), deps: {} });
    await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: await say('Post it', { reply_to_id: sent.messageId }), deps: {} });
    assert.equal(threadPosts.length, 1);
  });

  await t.test('#3733: an answer with nothing in it is asked again', async () => {
    let n = 0;
    const blank = async (req) => {
      n += 1;
      if (n === 1) return { content: '  ', toolCalls: [], usage: { inputTokens: 10, outputTokens: 0, costUsd: 0 } };
      return scripted([replyWith('One number per lesson it is.')])(req);
    };
    const sent = await turn(EVAN, blank);
    assert.equal((await read(sent)).content, 'One number per lesson it is.', 'not "I\'m not sure what to say to that"');
    assert.deepEqual(await lastTurn(), { rounds: 1, error: null, failures: ['r1:empty_answer'], fallback: null });
  });

  await t.test('#3733: a database read that fails is answered around, and a turn that cannot go on still says so', async () => {
    const failing = (pattern) => new Proxy(pool, {
      get(target, key) {
        if (key === 'query') {
          return (sql, ...rest) => (typeof sql === 'string' && pattern.test(sql)
            ? Promise.reject(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }))
            : target.query(sql, ...rest));
        }
        const value = target[key];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const run = (db, message, chat) => mayor.runDmTurn(db, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message,
      deps: { chat, apiKey: 'sk-test', openMcp, sleep: async () => {} },
    });
    // The conversation cannot be read: her message alone is answered.
    const seen = [];
    const noHistory = failing(/FROM conversation_messages\s+WHERE conversation_id = \$1 AND id <= \$2/);
    const sent = await run(noHistory, await say(EVAN), scripted([replyWith('One number per lesson sounds right.')], seen));
    assert.equal((await read(sent)).content, 'One number per lesson sounds right.');
    const asked = seen[0].messages;
    assert.deepEqual(asked.slice(1, 2), [{ role: 'user', content: EVAN }]);
    assert.equal(asked[2].role, 'assistant', 'nothing before her message but the prompt');
    assert.deepEqual(await lastTurn(), { rounds: 1, error: null, failures: ['context:history:57P01'], fallback: null });

    // A read the turn cannot go on without: it used to end with no answer and
    // no record at all.
    const noCount = failing(/SELECT COUNT\(\*\)::int AS n FROM homeroom_bot_dm_turns/);
    const crashed = await run(noCount, await say('hello?'), async () => { throw new Error('not called'); });
    assert.equal((await read(crashed)).content, mayor.failedTurnText('turn_failed:57P01'));
    assert.deepEqual(await lastTurn(), { rounds: 0, error: 'turn_failed:57P01', failures: [], fallback: 'broken' });

    // One that fails after the model has run: what it cost and what failed
    // on the way are still on record.
    let asks = 0;
    const thenDown = async (req) => {
      asks += 1;
      if (asks === 1) return { ...await scripted([[['progress']]])(req), usage: { inputTokens: 500, outputTokens: 50, costUsd: 0.01 } };
      throw Object.assign(new Error('Could not reach the OpenRouter model'), { code: 'network' });
    };
    const noCards = failing(/WHERE slug = LOWER\(\$1\) OR LOWER\(name\) = LOWER\(\$1\)/);
    const late = await run(noCards, await say('how far along are you?'), thenDown);
    assert.equal((await read(late)).content, mayor.failedTurnText('turn_failed:57P01'));
    const { rows: [lateRow] } = await pool.query(
      'SELECT rounds, error, failures, fallback, cost_usd::float8 AS cost FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1',
    );
    assert.deepEqual(lateRow, {
      rounds: 2, error: 'turn_failed:57P01', failures: ['r2:network', 'r2:network', 'r2:network'], fallback: 'broken', cost: 0.01,
    });
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE id > $1', [turnsBefore]);
  });

  await t.test('no answer while the bot is off, past the hourly limit, without a key, or when the model fails', async () => {
    let called = 0;
    const counting = async () => { called += 1; throw new Error('should not be called'); };
    const off = await turn('hi', counting, { settings: { ...settings, mode: 'off' } });
    assert.equal((await read(off)).content, mayor.OFF_TEXT);
    const nokey = await turn('hi', counting, { deps: { apiKey: null } });
    assert.equal((await read(nokey)).content, mayor.KEY_TEXT);
    assert.equal(called, 0);
    // #3733: said only once every attempt and the plain answer have failed
    // too. #3772: and then it is not "try again": the turn is asked again
    // on its own, and answers the same message when the provider is back.
    let tries = 0;
    scheduled.length = 0;
    const failing = await turn('hi', async () => { tries += 1; const e = new Error('provider down'); e.code = 'network'; throw e; });
    const told = await read(failing);
    assert.equal(told.content, mayor.DEFERRED_TEXT);
    assert.doesNotMatch(told.content, /try again/i);
    assert.equal(tries, mayor.MAX_ATTEMPTS + 1, 'every attempt of the round, then one plain request');
    const { rows: [row] } = await pool.query('SELECT error, failures, fallback FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.deepEqual(row, { error: 'network', failures: ['r1:network', 'r1:network', 'r1:network', 'plain:network'], fallback: 'deferred' });
    assert.equal(scheduled.length, 1, 'one later try');
    assert.equal(scheduled[0].ms, mayor.DEFER_DELAYS_MS[0]);
    // A 403 is how OpenRouter also refuses a flagged message: not a key an
    // admin must fix.
    const flagged = await turn('hi', async () => { throw Object.assign(new Error('HTTP 403'), { code: 'authentication', status: 403 }); });
    assert.equal((await read(flagged)).content, mayor.failedTurnText('authentication'));
    await pool.query(
      `INSERT INTO homeroom_bot_dm_turns (user_id) SELECT $1 FROM generate_series(1, $2)`,
      [ada.id, mayor.MAX_TURNS_PER_HOUR],
    );
    const busy = await turn('hi', counting);
    assert.equal((await read(busy)).content, mayor.BUSY_TEXT);
    assert.equal(called, 0);
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE cost_usd IS NULL AND model IS NULL');
  });

  await t.test('#3772: a message no provider could answer is answered later, on its own, quoting it', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    scheduled.length = 0;
    let down = true;
    const flaky = async (req) => {
      if (down) throw Object.assign(new Error('OpenRouter model request failed (HTTP 429)'), { code: 'rate_limited', status: 429, retryAfterMs: 2000 });
      return scripted([[['reply', { text: 'Pin notes is up for a vote.' }]]])(req);
    };
    const first = await turn('is pin notes up yet?', flaky);
    const firstMsg = await read(first);
    assert.equal(firstMsg.content, mayor.DEFERRED_TEXT);
    assert.equal(scheduled.length, 1);
    // The provider is back: the later try answers that same message.
    down = false;
    const later = await read(await scheduled[0].work());
    assert.equal(later.content, 'Pin notes is up for a vote.');
    assert.equal(later.threadRootId, firstMsg.threadRootId, 'it is under the message it answers');
    const { rows: [keyed] } = await pool.query('SELECT idempotency_key FROM conversation_messages WHERE id = $1', [later.id]);
    assert.match(keyed.idempotency_key, /^hrbot-mayor-\d+-d1$/);

    // Still down on every try: the last one says so, once, and stops.
    scheduled.length = 0;
    down = true;
    const again = await turn('and dark mode?', flaky);
    assert.equal((await read(again)).content, mayor.DEFERRED_TEXT);
    for (let i = 0; i < mayor.DEFER_DELAYS_MS.length; i += 1) {
      const step = scheduled.shift();
      assert.equal(step.ms, mayor.DEFER_DELAYS_MS[i]);
      const out = await step.work();
      if (i < mayor.DEFER_DELAYS_MS.length - 1) assert.equal(out, null, 'a later try says nothing until it can answer');
      else assert.equal((await read(out)).content, mayor.DEFERRED_GAVE_UP_TEXT);
    }
    assert.equal(scheduled.length, 0);

    // Its first answer sent ("I'll get back to you") and its process gone
    // before it reported: the answer's work, retried, says nothing again
    // and still reports the later try it promised.
    scheduled.length = 0;
    const promised = await turn('and the calendar?', flaky);
    const dmSvc = require('../src/services/homeroom-bot-dm');
    const again2 = await dmSvc.answerOwed(pool, CONFIG, {
      userId: ada.id, conversationId: opened.conversationId, messageId: (await read(promised)).threadRootId, attempt: 0, workKey: 'msg:x',
      deps: { bot, chat: flaky, apiKey: 'sk-test', openMcp, sleep: async () => {} },
    });
    assert.deepEqual(again2, { sent: true, skipped: 'answered', later: 1 });
    // A later try that fails for good says it could not, under its own key.
    const gaveUp = await dmSvc.sayCouldNotAnswer(pool, { userId: ada.id, conversationId: opened.conversationId,
      messageId: (await read(promised)).threadRootId, attempt: 1, deps: { bot } });
    assert.equal((await read(gaveUp)).content, mayor.DEFERRED_GAVE_UP_TEXT);
    // (Written to since, the try is not asked at all: the DM machine drops it,
    // workflow-bot-replies-postgres.test.js.)
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
  });

  await t.test('#7494: a failed turn says what failed and asks them to try again, never promising a come-back', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const promise = 'I need to pull that list from the app first. I\'ll come back here in a minute with the table.';
    // Every round fails for a while; the one plain request answers, its words
    // promising a come-back the model can no longer schedule.
    let plainReq = null;
    const deferring = (plain) => async (req) => {
      if (req.tools.length > 1) throw Object.assign(new Error('model timed out'), { code: 'timeout' });
      plainReq = req;
      return plain(req);
    };
    scheduled.length = 0;
    const first = await turn('can you make me a table of every request I filed this month?',
      deferring(scripted([[['reply', { text: promise }]]])));
    const told = await read(first);
    assert.equal(told.content, mayor.failedTurnText('timeout'), 'what went wrong, and to ask again');
    assert.doesNotMatch(told.content, /come back|get back/i, 'no promise to come back');
    assert.equal(scheduled.length, 0, 'and nothing is scheduled behind it');
    assert.equal((await lastTurn()).fallback, 'broken');
    // The plain request is told what failed, and that it is never asked again.
    assert.deepEqual(plainReq.tools.map((tool) => tool.function.name), ['reply']);
    assert.deepEqual(plainReq.tools[0].function.parameters.required, ['text']);
    assert.match(plainReq.messages[0].content, /the answer took too long/);
    assert.match(plainReq.messages[0].content, /ask you to try again/);
    assert.doesNotMatch(plainReq.messages[0].content, /set `later`/);

    // The same promise in content, with no reply tool call, is replaced too.
    scheduled.length = 0;
    const inContent = async (req) => {
      if (req.tools.length > 1) throw Object.assign(new Error('model timed out'), { code: 'timeout' });
      return { content: promise, toolCalls: [], usage: {} };
    };
    const second = await turn('and the same list, please?', inContent);
    assert.equal((await read(second)).content, mayor.failedTurnText('timeout'));
    assert.equal(scheduled.length, 0);
    assert.equal((await lastTurn()).fallback, 'broken');

    // A failure a later try cannot help: no promise, no retry, the same honest line.
    scheduled.length = 0;
    const refusing = (plain) => async (req) => {
      if (req.tools.length > 1) throw Object.assign(new Error('OpenRouter model request failed (HTTP 400)'), { code: 'invalid_request', status: 400 });
      return plain(req);
    };
    const noRetry = await turn('and the same list again?',
      refusing(scripted([[['reply', { text: `Sure. ${promise}`, later: true }]]])));
    const refused = await read(noRetry);
    assert.equal(refused.content, mayor.failedTurnText('invalid_request'));
    assert.doesNotMatch(refused.content, /come back|get back/i, 'no promise without a retry');
    assert.equal(scheduled.length, 0);
    assert.equal((await lastTurn()).fallback, 'broken');
    // A plain answer that keeps its promise out is sent as it is, and nothing
    // is retried.
    const plainAnswer = 'I couldn\'t read that list just now. Ask me to try again.';
    const answeredPlainly = await turn('one more try?', refusing(scripted([[['reply', { text: plainAnswer }]]])));
    assert.equal((await read(answeredPlainly)).content, plainAnswer);
    assert.equal(scheduled.length, 0);
    assert.equal((await lastTurn()).fallback, 'plain');
  });

  // Her turns run one after another, never side by side, wherever they run:
  // the person's DM machine answers one message at a time
  // (workflow-bot-replies-postgres.test.js), so there is no chain here.

  // ── #3740: a change to one of the bot's own proposals, asked for in the DM ──
  //
  // The report: in the DM about its Ear Trainer proposal the bot said "I'll
  // revise the proposal to remove the small/medium/large options" with
  // nothing started (its activity tray said, truly, that it was doing
  // nothing: #3734), and an hour later, asked "Oh, yeah update it?", said it
  // could not revise a proposal from the chat.
  await pool.query('UPDATE chat_sessions SET linked_issues = ARRAY[5] WHERE id = $1', [proposal.id]);
  // Her turns above are inside the hour: these would otherwise meet the
  // hourly limit, which is pinned above.
  await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
  const queueRow = async () => (await pool.query(
    'SELECT priority, reason, requested_by, started_at FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 5',
    [notes.id],
  )).rows[0] || null;
  const clearQueue = () => forgetRequests(notes.id, 5);
  let settledMessage = null;

  await t.test('#3740, #6019: a clear ask drafts the change for the right proposal; Post it sends it there, and its follow-up goes first', async () => {
    await clearQueue();
    threadPosts.length = 0;
    // The bot offered the change in its last answer; she says yes.
    await mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId,
      message: await say('the pin icon on Pin notes looks odd'),
      deps: { chat: scripted([[['reply', { text: 'Want me to change the proposal to drop the pin icon from each note?' }]]]), apiKey: 'sk-test', openMcp },
    });
    assert.equal(threadPosts.length, 0, 'an offer sends nothing');
    assert.equal(await queueRow(), null, 'and queues nothing');
    // Her words land in the proposal's discussion as a message of hers (the
    // fake ws here only records the post; the real one stores it), so the
    // lane lets her burst settle before it grants the follow-up.
    const { rows: [wrote] } = await pool.query(
      `INSERT INTO chat_messages (app_id, user_id, content, msg_type, thread_type, thread_ref)
       VALUES ($1, $2, 'Oh, yeah update it?', 'message', 'session', $3) RETURNING id`,
      [notes.id, ada.id, proposal.id],
    );
    settledMessage = wrote.id;
    let result = null;
    const sent = await turn('Oh, yeah update it?', scripted([
      [['revise_proposal', { proposal: proposal.id, change: 'Drop the pin icon from each note.' }]],
      (req) => {
        result = lastToolResult(req, 'revise_proposal');
        return [['reply', { text: 'Here is the change for the Pin notes proposal.' }]];
      },
    ]));
    assert.equal(result.ok, true);
    assert.deepEqual(result.proposal, { proposal: proposal.id, project: 'note-board', projectName: 'Note board', number: 5, title: 'Pin notes' });
    assert.match(result.shown, /nothing is posted, and nothing changes, until they tap Post it/);
    // #6019: drafted under the reply; nothing is posted or queued yet.
    assert.equal(threadPosts.length, 0, 'the draft sends nothing');
    assert.equal(await queueRow(), null, 'and queues nothing');
    const draft = await read(sent);
    assert.deepEqual(draft.metadata.homeroomBot.answers, ['Post it', 'Keep it private']);
    assert.match(draft.content, /\*\*Note board\*\* · the change for request #5:\n\n> Oh, yeah update it\?/);
    await mayor.decideOffer(pool, CONFIG, {
      bot, user: ada, settings, message: await say('Post it', { reply_to_id: sent.messageId }), deps: {},
    });
    // Posted where a reply typed in the proposal's discussion lands, as hers.
    assert.equal(threadPosts.length, 1);
    assert.equal(threadPosts[0].userId, ada.id);
    assert.equal(threadPosts[0].appId, notes.id);
    assert.deepEqual(threadPosts[0].msg.thread, { type: 'session', ref: proposal.id });
    assert.equal(threadPosts[0].msg.content,
      'Oh, yeah update it?\n\n(Sent in a chat with Homeroom bot. The change asked for, as Homeroom bot understood it: Drop the pin icon from each note.)',
      'her own words, and the change as the bot understood it, said to be that');
    assert.equal(result.drafted.endsWith(threadPosts[0].msg.content), true, 'the model is told exactly what would be posted');
    // Its follow-up is first in the queue: the loop's follow-up lane takes it.
    await requestSettled(notes.id, 5, 'the revised follow-up queued');
    const row = await queueRow();
    assert.deepEqual({ ...row, started_at: undefined }, { priority: 0, reason: 'dm_revise', requested_by: ada.id, started_at: undefined });
    assert.equal(row.started_at, null, 'waiting for her burst to settle');
    // The answer carries the proposal's card, and the turn says what it used.
    const { rows: objects } = await pool.query('SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [sent.messageId]);
    assert.deepEqual(objects.map((o) => `${o.object_type}:${o.object_ref}`), [`code_proposal:${proposal.id}`]);
    const { rows: [turned] } = await pool.query('SELECT tools FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.deepEqual(turned.tools, ['revise_proposal', 'reply']);
  });

  await t.test('#3734: once it is queued, its work state and the progress answer both say it is in flight', async () => {
    await settleWorkStates(pool);
    const progress = await mayor.progressOf(pool, { userId: ada.id, settings, deps: { domain: 'app.test' } });
    const said = progress.rightNow.find((e) => e.project === 'note-board' && e.number === 5);
    // 11 Nov 2026: an update on its way is not open for votes: the bot's,
    // waiting its turn.
    assert.deepEqual([said.stage, said.says, said.whoseMove], ['building', 'Building · An update is on its way', 'bot']);
    // Every screen reads the stored state (services/work-state.js), refreshed
    // here as the platform's triggers and drain refresh it.
    const stored = async () => {
      await workState.refresh(pool, [{ appId: notes.id, issueNumber: 5 }]);
      return (await workState.forRequests(pool, notes.id, [5])).get(5);
    };
    const shown = await stored();
    assert.deepEqual([shown.stage, shown.line, shown.voteOpen], ['building', { code: 'update_queued' }, false], 'an update on its way holds the vote');
    assert.equal(shown.sessionId, proposal.id);
    const words = await mayor.myWork(pool, { userId: ada.id, settings });
    assert.equal(words.requests.find((r) => r.project === 'note-board' && r.number === 5).status,
      'Building · An update is on its way', 'and the bot\'s list of her work says the same');
    // Her burst settled: the lane, looking again, grants it (its row
    // started). Running it: both say so.
    await pool.query(`UPDATE chat_messages SET created_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [settledMessage]);
    await platform.botRefresh(null);
    await until(async () => (await queueRow())?.started_at != null, 'the follow-up granted');
    await requestSettled(notes.id, 5, 'the follow-up recorded as running');
    // A follow-up on that proposal, on its session: it holds no read of the
    // project up.
    const { rows: [granted] } = await pool.query(
      `SELECT state, data->'look' AS look FROM wf_instances WHERE machine = 'bot-request' AND key = $1`, [`request:${notes.id}:5`]);
    assert.deepEqual([granted.state, granted.look.kind, granted.look.sessionId], ['following_up', 'followUp', proposal.id]);
    await settleWorkStates(pool);
    const running = (await mayor.progressOf(pool, { userId: ada.id, settings })).rightNow.find((e) => e.project === 'note-board' && e.number === 5);
    assert.deepEqual([running.stage, running.says], ['building', 'Building · Updating the change']);
    const runningState = await stored();
    assert.deepEqual([runningState.stage, runningState.line], ['building', { code: 'revising' }], 'and now it is being updated');
    // A second ask while that runs is still drafted, and sent on Post it.
    threadPosts.length = 0;
    let result = null;
    const second = await turn('also make the pin blue', scripted([
      [['revise_proposal', { project: 'note-board', number: 5, change: 'Make the pin blue.' }]],
      (req) => { result = lastToolResult(req, 'revise_proposal'); return [['reply', { text: 'Here it is.' }]]; },
    ]));
    assert.equal(result.ok, true);
    assert.equal(threadPosts.length, 0);
    await mayor.decideOffer(pool, CONFIG, {
      bot, user: ada, settings, message: await say('Post it', { reply_to_id: second.messageId }), deps: {},
    });
    assert.equal(threadPosts.length, 1);
    await clearQueue();
  });

  await t.test('#3740: an unclear ask is asked about, never sent: no change, or no proposal named among several', async () => {
    threadPosts.length = 0;
    const results = [];
    const capture = (req) => { results.push(lastToolResult(req, 'revise_proposal')); return [['reply', { text: 'What should I change?' }]]; };
    await turn('change it', scripted([[['revise_proposal', { proposal: proposal.id, change: 'it' }]], capture]));
    assert.equal(results[0].ok, false);
    assert.match(results[0].error, /^Say what they want changed\. If they have not said, ask them; nothing was sent\.$/);
    // Two of her requests have proposals up (Pin notes, and Tags from the
    // test above): which one is for her to say.
    await turn('drop the icons from my proposal', scripted([[['revise_proposal', { change: 'Drop the icons.' }]], capture]));
    assert.equal(results[1].ok, false);
    assert.match(results[1].error, /^Several of your proposals for them are up for a vote: ask which one, or name it\. Nothing was sent\.$/);
    assert.ok(results[1].proposals.some((p) => p.proposal === proposal.id && p.project === 'note-board' && p.number === 5));
    assert.ok(results[1].proposals.length >= 2);
    // Naming only the project, where both are, is no less a guess.
    await turn('drop the icons from my Note board proposal', scripted([[['revise_proposal', { project: 'Note board', change: 'Drop the icons.' }]], capture]));
    assert.match(results[2].error, /^Several of your proposals for them are up for a vote/);
    assert.equal(threadPosts.length, 0);
    assert.equal(await queueRow(), null);
  });

  await t.test('#3740: somebody who may not give feedback on it cannot, nor on a proposal that is not the bot\'s', async () => {
    threadPosts.length = 0;
    // Sam is not a member of Note board and did not ask for Pin notes.
    const samDm = await conversations.ensureAdmittedDirect(pool, bot.id, sam.id);
    const asSam = { ...sam, isAdmin: false };
    let result = null;
    await mayor.runDmTurn(pool, CONFIG, {
      bot, user: asSam, settings, conversationId: samDm.conversationId,
      message: (await conversations.sendMessage(pool, asSam, samDm.conversationId, { content: 'remove the pins from Pin notes' })).message,
      deps: {
        chat: scripted([
          [['revise_proposal', { proposal: proposal.id, change: 'Remove the pins.' }]],
          (req) => { result = lastToolResult(req, 'revise_proposal'); return [['reply', { text: 'I can\'t.' }]]; },
        ]),
        apiKey: 'sk-test', openMcp,
      },
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /^Only whoever asked for it, or a member of Note board, can ask for changes to it, and they are neither\./);
    // A proposal somebody else made is not the bot's to change.
    const { rows: [theirs] } = await pool.query(
      `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at, linked_issues)
       VALUES ($1, $2, 'sams', 'promoted', 'Sam''s idea', NOW(), ARRAY[5]) RETURNING id`,
      [notes.id, sam.id],
    );
    const ctx = { bot, user: ada, settings, deps: {}, userText: 'drop the pins', cards: [] };
    const other = await mayor.reviseProposal(pool, ctx, { proposal: theirs.id, change: 'Drop the pins.' });
    assert.match(other.error, /^That proposal is not one you built, so you cannot change it\./);
    await pool.query('DELETE FROM chat_sessions WHERE id = $1', [theirs.id]);
    assert.equal(threadPosts.length, 0);
    assert.equal(await queueRow(), null);
  });

  await t.test('#3740: past its allowance, at MAX_REVISIONS, off its projects or no longer up for a vote: refused, and it says so', async () => {
    threadPosts.length = 0;
    const ask = (extra = {}, args = {}) => mayor.reviseProposal(pool, {
      bot, user: ada, settings, deps: {}, userText: 'drop the pins', cards: [], ...extra,
    }, { proposal: proposal.id, change: 'Drop the pins.', ...args });

    // Her week's building time is spent: the follow-up would be paid from it.
    const spent = await ask({ settings: { ...settings, userWeeklyCents: 1 } });
    assert.equal(spent.ok, false);
    assert.match(spent.error, /^Their building time for this week is used up, so you cannot change it this week\. Nothing was sent\./);
    assert.doesNotMatch(spent.error, /\$/, 'no amount of money');
    // Somebody else asking pays from their own week: refused only when theirs is spent too.
    await pool.query('INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [notes.community_id, sam.id]);
    const { rows: [samRun] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, cost_usd, charged, payer_user_id)
       VALUES ($1, 99, 'live', 'ready', 0.05, TRUE, $2) RETURNING id`,
      [notes.id, sam.id],
    );
    const forHer = await mayor.reviseProposal(pool, {
      bot, user: { ...sam, isAdmin: false }, settings: { ...settings, userWeeklyCents: 1 }, deps: {}, userText: 'drop the pins', cards: [],
    }, { proposal: proposal.id, change: 'Drop the pins.' });
    assert.match(forHer.error, /^Their building time for this week is used up/);
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = $1', [samRun.id]);
    await pool.query('DELETE FROM community_members WHERE community_id = $1 AND user_id = $2', [notes.community_id, sam.id]);

    // #6284: the bot's own three fixes never stop an ask; updates people
    // asked for have their own, higher cap.
    const { rows: revisions } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id)
       SELECT $1, 5, 'live', 'revise', $2 FROM generate_series(1, $3) RETURNING id`,
      [notes.id, proposal.id, followup.MAX_REVISIONS],
    );
    assert.equal((await ask()).ok, true, 'its own three do not stop an ask');
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = ANY($1::int[])', [revisions.map((r) => r.id)]);
    const { rows: askedRuns } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id, asked)
       SELECT $1, 5, 'live', 'revise', $2, TRUE FROM generate_series(1, $3) RETURNING id`,
      [notes.id, proposal.id, followup.MAX_ASKED_REVISIONS],
    );
    const capped = await ask();
    assert.equal(capped.ok, false);
    assert.equal(capped.error, followup.askedLimitText());
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = ANY($1::int[])', [askedRuns.map((r) => r.id)]);

    // The bot switched off, or the project paused: nobody would pick it up.
    const off = await ask({ settings: { ...settings, mode: 'off' } });
    assert.match(off.error, /^You are not working on Note board right now, so nobody would pick the change up\. Nothing was sent\.$/);
    const paused = await ask({ settings: { ...settings, pausedApps: ['note-board'] } });
    assert.match(paused.error, /^You are not working on Note board right now, so nobody would pick the change up\. Nothing was sent\.$/);

    // Approved, or closed: there is nothing to change any more.
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'merging' WHERE id = $1`, [proposal.id]));
    assert.match((await ask()).error, /^That proposal was approved, so it can no longer be changed\./);
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'closed' WHERE id = $1`, [proposal.id]));
    assert.match((await ask()).error, /^That proposal is not up for a vote any more/);
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'promoted' WHERE id = $1`, [proposal.id]));

    assert.equal(threadPosts.length, 0, 'nothing was posted for any of them');
    assert.equal(await queueRow(), null, 'and nothing queued');
    // One change a message.
    const once = { bot, user: ada, settings, deps: {}, userText: 'drop the pins', cards: [], revised: true };
    assert.match((await mayor.reviseProposal(pool, once, { proposal: proposal.id, change: 'Drop the pins.' })).error, /^You already drafted one change for this message, and one message drafts one\./);
  });

  // ── #3772, #3768, #3771: the DM of 3 October ──

  await t.test('#3772: "file it" typed under a draft files it as the tap does; with no draft it files nothing', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const before = created.length;
    const offered = await turn('can you add note colours to note board?', scripted([
      [['offer_request', { project: 'note-board', title: 'Note colours', details: 'Let each note have a colour.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ]));
    // A plain "yes" decides it only while the draft is the newest message.
    const typed = await say('file it');
    const out = await mayor.decideTyped(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message: typed, deps: {} });
    assert.ok(out?.sent?.messageId, 'decided');
    assert.equal(created.length, before + 1, 'filed once');
    const card = await read(out.sent);
    // 4 Dec 2026 (one thread, every step): the request's own card answers,
    // in the thread it was planned in; the plan card says what it became and
    // that her words pressed its button.
    assert.equal(card.metadata.homeroomBot.kind, 'activity');
    const pressedCard = await read(offered);
    assert.equal(card.threadRootId, pressedCard.threadRootId);
    assert.deepEqual([pressedCard.metadata.homeroomBot.status, pressedCard.metadata.homeroomBot.answer], ['answered', 'Build it']);
    assert.deepEqual(pressedCard.metadata.homeroomBot.pressed, { button: 'build', by: 'words' });
    assert.equal(pressedCard.metadata.homeroomBot.outcome.state, 'filed');

    // #6583: a draft decided done moments ago is what a typed "file it" may
    // mean, so the model reads the conversation instead of being told there
    // is no draft.
    const none = await say('file it');
    assert.equal(
      await mayor.decideTyped(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message: none, deps: {} }),
      null,
    );
    const seen = [];
    await mayor.runDmTurn(pool, CONFIG, {
      bot, user: ada, settings, conversationId: opened.conversationId, message: none,
      deps: {
        chat: scripted([[['reply', { text: 'There is nothing waiting to file. What would you like filed?' }]]], seen),
        apiKey: 'sk-test', openMcp, sleep: async () => {}, decisionWithoutOffer: true,
      },
    });
    assert.ok(seen[0].messages.some((m) => m.role === 'system' && m.content === mayor.NO_OFFER_NOTE));
    assert.equal(created.length, before + 1, 'nothing more filed');

    // A draft that is not the newest message: "yes" is the model's to read.
    const second = await turn('and a pin colour?', scripted([
      [['offer_request', { project: 'note-board', title: 'Pin colour', details: 'Pins in colour.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'File this one?' }]],
    ]));
    await turn('hello', scripted([[['reply', { text: 'Hi!' }]]]));
    const yes = await say('yes');
    assert.equal(await mayor.decideTyped(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message: yes, deps: {} }), null);
    // Its own words still decide it.
    const words = await say('Not now');
    const declined = await mayor.decideTyped(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message: words, deps: {} });
    assert.deepEqual([declined.sent.declined, declined.sent.messageId], [true, second.messageId], 'said on the card, with no reply');
    const left = (await read(second)).metadata.homeroomBot;
    assert.equal(left.answer, 'Not now');
    assert.deepEqual(left.pressed, { button: 'no', by: 'words' });
    assert.deepEqual(left.outcome, { text: 'Not filed.', state: 'declined' });
  });

  await t.test('#3772: a reply that claims what nothing did is asked about, then cut', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const before = created.length;
    // The 3 October reply, then put right on the second pass.
    const seen = [];
    const fixed = await turn('file it', scripted([
      [['reply', { text: '[about Note board request #99] Filed: **Note board** request #99: Note colours. I\'ll look at it now.' }]],
      (req) => {
        const note = req.messages.at(-1).content;
        assert.match(note, /^\[Homeroom check, not from them: your reply says a request was filed;/);
        assert.match(note, /it names request #99, which no project of theirs has/);
        return [['reply', { text: 'Nothing was filed yet. Want me to draft it for you to file?' }]];
      },
    ], seen));
    assert.equal((await read(fixed)).content, 'Nothing was filed yet. Want me to draft it for you to file?');
    assert.equal(seen.length, 2);
    assert.equal(created.length, before, 'and nothing was filed');
    const { rows: [row] } = await pool.query('SELECT failures FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    // Step 2 (one reply checker): "I'll look at it now" names no request and
    // none of its own is in the records yet, so it cannot be shown false and
    // stays; the filing and the unknown number are what is caught.
    assert.deepEqual(row.failures, ['claims:filed+unknown']);
    // Said again, and by the plain answer after it: cut, with no "(I can't
    // find…)" line in its place. Nothing true is left, so the chat's last
    // resort answers; a cut is never said as a model that failed.
    const stubborn = await turn('file it', scripted([
      [['reply', { text: 'Filed: **Note board** request #99: Note colours.' }]],
    ]));
    assert.equal((await read(stubborn)).content, mayor.BROKEN_TEXT);
    // A true answer passes untouched, in one pass.
    const fine = [];
    await turn('what is #5?', scripted([[['reply', { text: 'Request #5 is Pin notes, up for a vote.' }]]], fine));
    assert.equal(fine.length, 1);
  });

  await t.test('#3768, #6019: she can have the bot draft her words for a request that exists, posted as hers on Post it', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    await forgetRequests(notes.id, 6);
    threadPosts.length = 0;
    const chat = scripted([
      [['comment_on_request', { project: 'note-board', number: 6, comment: 'Share by link, not by email' }]],
      (req) => {
        const r = lastToolResult(req, 'comment_on_request');
        assert.equal(r.ok, true);
        assert.match(r.shown, /nothing is posted until they tap Post it/);
        // A reply that says it was posted is put right: nothing was.
        return [['reply', { text: 'I posted that on Note board request #6 and I\'ll look at it again next.' }]];
      },
    ]);
    const sent = await turn('add to the share request that it should be by link', chat);
    // #6583: a record-backed claim proven false is cut with no fixed line; the
    // second pass's own words are kept.
    assert.equal((await read(sent)).content,
      'This chat is private. Want me to post this on the public discussion of request #6, as you?\n\n'
      + '**Note board** · request #6:\n\n'
      + '> add to the share request that it should be by link\n> \n'
      + '> (Sent in a chat with Homeroom bot. What they asked to add, as Homeroom bot understood it: Share by link, not by email.)');
    assert.equal(threadPosts.length, 0, 'nothing is public before the tap');
    await mayor.decideOffer(pool, CONFIG, {
      bot, user: ada, settings, message: await say('Post it', { reply_to_id: sent.messageId }), deps: {},
    });
    assert.equal(threadPosts.length, 1);
    assert.equal(threadPosts[0].msg.thread.ref, 6);
    assert.equal(threadPosts[0].msg.content,
      'add to the share request that it should be by link\n\n(Sent in a chat with Homeroom bot. What they asked to add, as Homeroom bot understood it: Share by link, not by email.)');
    await requestSettled(notes.id, 6, 'the posted comment queued');
    const { rows: [q] } = await pool.query('SELECT priority, reason FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id]);
    assert.deepEqual(q, { priority: 0, reason: 'dm_comment' });

    // Not hers to post on, or no such request: nothing posted.
    const ctx = (extra = {}) => ({ bot, user: ada, settings, deps: {}, userText: 'x y', cards: [], appIds: new Set(), messageId: sent.messageId, ...extra });
    assert.match((await mayor.commentOnRequest(pool, ctx(), { project: 'sam-shop', number: 9, comment: 'cheaper please' })).error,
      /^They are not a member of Sam shop/);
    assert.match((await mayor.commentOnRequest(pool, ctx(), { project: 'note-board', number: 999, comment: 'a b' })).error,
      /^Note board has no request #999\./);
    assert.equal(threadPosts.length, 1);
  });

  await t.test('#3771: she can ask the bot to start a request now, and hears what it waits for', async () => {
    await forgetRequests(notes.id, 6);
    const ctx = (extra = {}) => ({ bot, user: ada, settings, config: CONFIG, deps: { domain: 'app.test' }, cards: [], appIds: new Set(), ...extra });
    const started = await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 6 });
    assert.equal(started.ok, true);
    assert.equal(started.when, 'It is the next thing you start.');
    assert.ok(started.status, 'and where it stands');
    await requestSettled(notes.id, 6, 'the started request queued');
    const { rows: [q] } = await pool.query('SELECT priority, reason, requested_by FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id]);
    assert.deepEqual(q, { priority: 0, reason: 'dm_start', requested_by: ada.id });
    // Already built and up for a vote: changed with revise_proposal instead.
    assert.match((await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 5 })).error, /its proposal is up for the group's vote\. To change it, use revise_proposal/);
    // Not a project it builds on.
    assert.match((await mayor.startRequest(pool, ctx({ settings: { ...settings, pausedApps: ['note-board'] } }), { project: 'note-board', number: 6 })).error,
      /^You do not build on Note board/);
    assert.match((await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 999 })).error, /^Note board has no request #999\./);
    assert.match((await mayor.startRequest(pool, ctx({ started: 'x' }), { project: 'note-board', number: 6 })).error, /^You already started one for this message, and one message starts one\./);
    await forgetRequests(notes.id, 6);
  });

  await t.test('#6252: a start after a chat go-ahead does not ask for it again', async () => {
    await forgetRequests(notes.id, 6);
    const ctx = (who, extra = {}) => ({ bot, user: who, settings, config: CONFIG, deps: { domain: 'app.test' }, cards: [], appIds: new Set(), ...extra });
    // The bot's last look left request #6 for Ada, the person its note named.
    const { rows: [personRun] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, reason)
       VALUES ($1, 6, 'live', 'person', 'it adds a new kind of reminder') RETURNING id`,
      [notes.id],
    );
    const hers = await mayor.startRequest(pool, ctx(ada), { project: 'note-board', number: 6 });
    assert.equal(hers.ok, true, hers.error);
    assert.equal(hers.lastTime, undefined, 'the go-ahead is decided, so it is not asked for again');
    assert.match(hers.goAhead, /Their go-ahead is recorded: what you left for them to decide last time is decided/);
    await requestSettled(notes.id, 6, 'her go-ahead queued');
    const { rows: [q] } = await pool.query(
      'SELECT priority, reason, requested_by FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id],
    );
    assert.deepEqual(q, { priority: 0, reason: 'dm_go_ahead', requested_by: ada.id });

    // Somebody the note did not name gets today's answer: it still waits on Ada.
    await forgetRequests(notes.id, 6);
    await pool.query('INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [notes.community_id, sam.id]);
    const his = await mayor.startRequest(pool, ctx({ ...sam, isAdmin: false }), { project: 'note-board', number: 6 });
    assert.equal(his.ok, true, his.error);
    assert.equal(his.goAhead, undefined);
    assert.match(his.lastTime, /^Last time, you left it for a person to decide/);
    await requestSettled(notes.id, 6, 'his start queued');
    const { rows: [sq] } = await pool.query(
      'SELECT priority, reason, requested_by FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id],
    );
    assert.deepEqual(sq, { priority: 0, reason: 'dm_start', requested_by: sam.id });
    await pool.query('DELETE FROM community_members WHERE community_id = $1 AND user_id = $2', [notes.community_id, sam.id]);
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = $1', [personRun.id]);
    await forgetRequests(notes.id, 6);
  });

  await t.test('#6869: a start after a part offer builds the part; with none it still refuses', async () => {
    await forgetRequests(notes.id, 6);
    const ctx = (extra = {}) => ({ bot, user: ada, settings, config: CONFIG, deps: { domain: 'app.test' }, cards: [], appIds: new Set(), ...extra });
    const { rows: [run] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, reason, go_ahead_decides, first_step, go_ahead_blocker, who_acts)
       VALUES ($1, 6, 'live', 'person',
               'moving App secrets and deleting a GitHub Actions secret are operator work outside this app',
               FALSE, 'Remove the dead bot token line from the deploy workflow', 'operator_work',
               'an admin of this project, in Settings › Secrets') RETURNING id`,
      [notes.id],
    );
    const before = created.length;
    const out = await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 6 });
    assert.equal(out.ok, true, out.error);
    assert.match(out.said, /^Building remove the dead bot token line from the deploy workflow now, as its own request #\d+\./);
    assert.match(out.said, /It's linked to this one, and its plan comes next\./);
    assert.equal(created.length, before + 1, 'the part is filed as its own request');
    const part = created[created.length - 1];
    assert.equal(part.title, 'Remove the dead bot token line from the deploy workflow');
    assert.match(part.body, /A smaller part of request #6/);
    const { rows: [partIssue] } = await pool.query(
      `SELECT github_issue_number FROM issues WHERE app_id = $1 AND payload->>'fileKey' = $2`,
      [notes.id, `part:${notes.id}:6:${run.id}`],
    );
    assert.ok(partIssue, 'the part is keyed by the run, so a second yes finds it');
    await requestSettled(notes.id, partIssue.github_issue_number, 'the part queued');
    const { rows: [partQueued] } = await pool.query(
      'SELECT reason, requested_by FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = $2',
      [notes.id, partIssue.github_issue_number],
    );
    assert.equal(partQueued?.reason, 'dm_start');
    assert.equal(Number(partQueued?.requested_by), ada.id);
    await requestSettled(notes.id, 6, 'the original\'s look recorded');
    const { rows: queued } = await pool.query(
      'SELECT 1 FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id],
    );
    assert.equal(queued.length, 0, 'the original is not read again: the part is its own request');

    // A note that offered no part keeps the plain refusal.
    await pool.query('UPDATE homeroom_bot_runs SET first_step = NULL WHERE id = $1', [run.id]);
    const refused = await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 6 });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'go_ahead_cannot');
    assert.match(refused.said, /^A go-ahead can't settle this one\. This needs something set up outside this project's code, which I can't do from here: moving App secrets and deleting a GitHub Actions secret are operator work outside this app\./);
    assert.match(refused.said, /No code change does this: an admin of this project, in Settings › Secrets can\./);
    assert.match(refused.next, /Do not say you are on it/);
    // 17 Nov 2026: the same refusal from before the read named its blocker
    // is not said again: the go-ahead queues a fresh read.
    await pool.query('UPDATE homeroom_bot_runs SET go_ahead_blocker = NULL WHERE id = $1', [run.id]);
    const again = await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 6 });
    assert.notEqual(again.code, 'go_ahead_cannot');
    assert.equal(again.ok, true, JSON.stringify(again));
    await requestSettled(notes.id, 6, 'the go-ahead queued again');
    const { rows: reread } = await pool.query(
      'SELECT 1 FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id],
    );
    assert.equal(reread.length, 1, 'the request is read again');
    await forgetRequests(notes.id, partIssue.github_issue_number);
    await pool.query('DELETE FROM issues WHERE app_id = $1 AND github_issue_number = $2', [notes.id, partIssue.github_issue_number]);
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = $1', [run.id]);
    await forgetRequests(notes.id, 6);
  });

  await t.test('B2: whoever asks pays: a member can start her held request on his own building time', async () => {
    await forgetRequests(notes.id, 6);
    // Ada's week is used up, and her request waits for Monday.
    const tight = { ...settings, userWeeklyCents: 1 };
    const { rows: [adaRun] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, cost_usd, charged, payer_user_id)
       VALUES ($1, 98, 'live', 'ready', 0.05, TRUE, $2) RETURNING id`,
      [notes.id, ada.id],
    );
    await pool.query(
      `INSERT INTO homeroom_bot_queue (app_id, issue_number, priority, reason, held_until)
       VALUES ($1, 6, 1, 'new', NOW() + INTERVAL '2 days')`,
      [notes.id],
    );
    const ctx = (who, extra = {}) => ({ bot, user: who, settings: tight, config: CONFIG, deps: { domain: 'app.test' }, cards: [], appIds: new Set(), ...extra });
    const hers = await mayor.startRequest(pool, ctx(ada), { project: 'note-board', number: 6 });
    assert.equal(hers.ok, false);
    assert.match(hers.error, /^Their building time for this week is used up/);
    assert.doesNotMatch(hers.error, /\$/);
    // Sam, a member with time left, asks for it: it starts, and it is his.
    await pool.query('INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [notes.community_id, sam.id]);
    const his = await mayor.startRequest(pool, ctx({ ...sam, isAdmin: false }), { project: 'note-board', number: 6 });
    assert.equal(his.ok, true, his.error);
    await requestSettled(notes.id, 6, 'his start queued');
    const { rows: [q] } = await pool.query(
      'SELECT payer_user_id, held_until, reason FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 6', [notes.id],
    );
    assert.deepEqual(q, { payer_user_id: sam.id, held_until: null, reason: 'dm_start' });
    await pool.query('DELETE FROM community_members WHERE community_id = $1 AND user_id = $2', [notes.community_id, sam.id]);
    await forgetRequests(notes.id, 6);
    await pool.query('DELETE FROM homeroom_bot_runs WHERE id = $1', [adaRun.id]);
  });

  await t.test('a request filed from "Suggest an improvement" is a request: the bot can post on it, start it and name it', async () => {
    // Filed through POST /api/feedback: a feedback report beside the GitHub
    // issue and no `issues` twin (by design), and the bot has not looked at
    // it yet, so no requester, queue row or run either.
    await pool.query(
      `INSERT INTO feedback_reports (user_id, target, app_id, issue_owner, issue_repo, issue_number, title, description)
       VALUES ($1, 'app', $2, 'usernode-bot', 'note-board', 77, 'Undo a deleted note', 'Let me undo deleting a note')`,
      [ada.id, notes.id],
    );
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    threadPosts.length = 0;
    const asked = await say('add that undo should last ten seconds');
    const ctx = (extra = {}) => ({
      bot, user: ada, settings, config: CONFIG, deps: { domain: 'app.test' }, userText: 'add that undo should last ten seconds',
      cards: [], appIds: new Set(), messageId: asked.id, ...extra,
    });
    const turnCtx = ctx();
    const commented = await mayor.commentOnRequest(pool, turnCtx, { project: 'note-board', number: 77, comment: 'Undo lasts ten seconds' });
    assert.equal(commented.ok, true, commented.error);
    // #6019: drafted; Post it posts it (decidePost, as a tap does).
    assert.equal(threadPosts.length, 0);
    assert.deepEqual([turnCtx.offer.kind, turnCtx.offer.issueNumber], ['post_reply', 77]);
    await mayor.decidePost(pool, {
      bot, user: ada, settings, yes: true, ack: async () => null, deps: {},
      action: {
        id: 0, app_id: notes.id, source_issue_number: 77, details: turnCtx.offer.details, title: turnCtx.offer.title,
        target_message_id: null, session_id: null,
      },
    });
    assert.equal(threadPosts.length, 1);
    assert.equal(threadPosts[0].msg.thread.ref, 77);
    await forgetRequests(notes.id, 77);
    const started = await mayor.startRequest(pool, ctx(), { project: 'note-board', number: 77 });
    assert.equal(started.ok, true, started.error);
    await forgetRequests(notes.id, 77);
    // And a reply that names it is not taken for a made-up number.
    const named = [];
    await turn('what is #77?', scripted([[['reply', { text: 'Request #77 is Undo a deleted note, filed by you.' }]]], named));
    assert.equal(named.length, 1, 'passed in one pass, with no check note');
    await pool.query('DELETE FROM feedback_reports WHERE app_id = $1 AND issue_number = 77', [notes.id]);
  });

  await t.test('#3772: her status is her work: nothing the bot only read in the background', async () => {
    const { rows: [side] } = await pool.query(
      `INSERT INTO apps (name, slug, status, created_by, view_visibility, collab_visibility, repo_url)
       VALUES ('Side project', 'side-project', 'running', $1, 'public', 'public', 'https://github.com/usernode-bot/side-project')
       RETURNING id`,
      [ada.id],
    );
    await pool.query(
      `INSERT INTO issues (app_id, github_issue_number, title, kind, payload, created_by) VALUES ($1, 77, 'Background', 'general', '{}', $2)`,
      [side.id, ada.id],
    );
    await pool.query('INSERT INTO homeroom_bot_queue (app_id, issue_number, priority, started_at) VALUES ($1, 77, 1, NOW())', [side.id]);
    await pool.query(`INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict) VALUES ($1, 77, 'shadow', 'person')`, [side.id]);
    // Every app but a paused one is live: the side project is paused, so
    // its queue is the background lane's.
    const work = await mayor.myWork(pool, { userId: ada.id, settings: { ...settings, pausedApps: ['side-project'] }, deps: { domain: 'app.test' } });
    assert.ok(!work.requests.some((r) => r.project === 'side-project'), 'a request only ever read in the background is not hers to hear about');
    await forgetRequests(side.id);
  });

  // ── #11 (WP3): withdrawing one of its proposals, and telling the team ──

  // Plant pal, Ada's project, as on 3 October: request #1 built twice (the
  // first proposal merged, the second still up), #3 built once and up for a
  // vote, #4 asked for by Sam, and a proposal of Sam's own for #3.
  const plant = await project('plant-pal', ada);
  await pool.query(
    `INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title) VALUES
       ($1, 1, $2, 'Watering reminders'), ($1, 3, $2, 'Plant photos'), ($1, 4, $3, 'Share a plant')`,
    [plant.id, ada.id, sam.id],
  );
  const botProposal = async (issue, status, title) => (await pool.query(
    `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at, linked_issues, pr_number)
     VALUES ($1, $2, $3, $4, $5, NOW(), ARRAY[$6]::int[], $7) RETURNING id`,
    [plant.id, bot.id, `b-${issue}-${status}-${title.length}`, status, title, issue, 100 + issue * 10 + title.length % 7],
  )).rows[0].id;
  const firstMerged = await botProposal(1, 'merged', 'Watering reminders');
  const duplicate = await botProposal(1, 'promoted', 'Watering reminders again');
  const photos = await botProposal(3, 'promoted', 'Plant photos');
  const share = await botProposal(4, 'promoted', 'Share a plant');
  const { rows: [samsOwn] } = await pool.query(
    `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at, linked_issues)
     VALUES ($1, $2, 'sams-photos', 'promoted', 'Sam''s photos', NOW(), ARRAY[3]) RETURNING id`,
    [plant.id, sam.id],
  );
  await pool.query(
    `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id) VALUES
       ($1, 1, 'live', 'ready', $2), ($1, 1, 'live', 'ready', $3), ($1, 3, 'live', 'ready', $4)`,
    [plant.id, firstMerged, duplicate, photos],
  );
  // The system's archive, as session-lifecycle.js does it, recorded. A
  // proposal is the proposal machine's from its insert (its Adopted), so the
  // move is written as the kernel writes it.
  const archives = [];
  const sessionLifecycle = {
    async archiveSession(args) {
      archives.push({ sessionId: args.sessionId, reason: args.reason, userId: args.userId ?? null });
      let rowCount = 0;
      await asKernel(async (c) => {
        ({ rowCount } = await c.query(
          `UPDATE chat_sessions SET status = 'archived', archived_at = NOW()
            WHERE id = $1 AND status IN ('active', 'promoted', 'paused')`,
          [args.sessionId],
        ));
      });
      return { archived: rowCount > 0 };
    },
  };
  const statusOf = async (id) => (await pool.query('SELECT status FROM chat_sessions WHERE id = $1', [id])).rows[0].status;
  const withdrawCtx = (who, extra = {}) => ({
    bot, user: { ...who, isAdmin: false }, settings, deps: { sessionLifecycle }, userText: 'withdraw it', cards: [], appIds: new Set(), ...extra,
  });

  await t.test('#11: a second proposal for a request already approved is withdrawn at once, and it says so', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    systemMessages.length = 0;
    let result = null;
    const sent = await turn('why are there two proposals for watering reminders? close the extra one', scripted([
      [['withdraw_proposal', { proposal: duplicate, reason: 'It repeats the one already approved' }]],
      (req) => {
        result = lastToolResult(req, 'withdraw_proposal');
        return [['reply', { text: 'I withdrew the duplicate proposal; the approved one is the one that went live.' }]];
      },
    ]), { deps: { sessionLifecycle } });
    assert.equal(result.ok, true);
    assert.deepEqual(result.withdrawn, { proposal: duplicate, project: 'plant-pal', projectName: 'Plant pal', number: 1, title: 'Watering reminders again' });
    assert.match(result.why, new RegExp(`^It repeated your proposal ${firstMerged} for the same request, which was already approved, so you withdrew it now without asking\\.$`));
    // The system's archive, with no user, as superseded; and a note on the request.
    assert.deepEqual(archives, [{ sessionId: duplicate, reason: 'superseded', userId: null }]);
    assert.equal(await statusOf(duplicate), 'archived');
    assert.deepEqual(systemMessages.map((m) => [m.appId, m.thread]), [[plant.id, { type: 'issue', ref: 1 }]]);
    assert.match(systemMessages[0].content, /^“Watering reminders again” was withdrawn: it repeated (?:“[^”]+”|another change for this request), which was already approved\.$/);
    // Its reply said it, and that was true: sent as written, with the request.
    const message = await read(sent);
    assert.equal(message.content, 'I withdrew the duplicate proposal; the approved one is the one that went live.');
    const { rows: [turned] } = await pool.query('SELECT tools, failures FROM homeroom_bot_dm_turns ORDER BY id DESC LIMIT 1');
    assert.deepEqual(turned.tools, ['withdraw_proposal', 'reply']);
    assert.deepEqual(turned.failures, [], 'no claim to check: it did it');
  });

  await t.test('#11: any other proposal is withdrawn only when she taps Withdraw it', async () => {
    archives.length = 0;
    systemMessages.length = 0;
    let result = null;
    const offered = await turn('take the plant photos proposal down', scripted([
      [['withdraw_proposal', { proposal: photos, reason: 'She wants to rethink it' }]],
      (req) => {
        result = lastToolResult(req, 'withdraw_proposal');
        return [['reply', { text: 'Want me to withdraw it? Tap Withdraw it below.' }]];
      },
    ]), { deps: { sessionLifecycle } });
    assert.equal(result.ok, true);
    assert.match(result.shown, /Nothing is withdrawn until they tap Withdraw it/);
    assert.deepEqual(archives, [], 'nothing yet');
    assert.equal(await statusOf(photos), 'promoted');
    const offer = await read(offered);
    assert.equal(offer.content, 'Want me to withdraw it? Tap Withdraw it below.\n\n**Plant pal** · proposal: Plant photos\n\nWhy: She wants to rethink it');
    assert.deepEqual(
      [offer.metadata.homeroomBot.kind, offer.metadata.homeroomBot.question, offer.metadata.homeroomBot.answers],
      ['confirm', 'Withdraw this proposal on Plant pal?', ['Withdraw it', 'Keep it']],
    );
    const { rows: offerCards } = await pool.query('SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [offered.messageId]);
    assert.deepEqual(offerCards.map((o) => `${o.object_type}:${o.object_ref}`), [`code_proposal:${photos}`], 'the proposal, to open before deciding');
    const { rows: [action] } = await pool.query('SELECT kind, session_id, status, title FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    assert.deepEqual(action, { kind: 'withdraw_proposal', session_id: photos, status: 'open', title: 'Plant photos' });

    // "File it" typed is no decision on it; "Withdraw it" tapped is.
    await pool.query(`UPDATE bot_cards SET status = 'declined' WHERE user_id = $1 AND kind = 'file_request' AND status = 'open'`, [ada.id]);
    const typed = await say('file it');
    // #6583: a filing decided in the last ten minutes is what "File it" may
    // mean, so the model answers from the conversation.
    assert.equal(
      await mayor.decideTyped(pool, CONFIG, { bot, user: ada, settings, conversationId: opened.conversationId, message: typed, deps: { sessionLifecycle } }),
      null,
    );
    assert.deepEqual(archives, []);
    const tap = await say('Withdraw it', { reply_to_id: offered.messageId });
    const ack = await read(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps: { sessionLifecycle } }));
    assert.equal(ack.content, 'Done. I withdrew the Plant pal proposal "Plant photos", and left a note on its request saying so.');
    assert.equal(ack.metadata.homeroomBot.kind, 'withdrawn');
    assert.deepEqual(archives, [{ sessionId: photos, reason: 'withdrawn', userId: null }]);
    assert.equal(await statusOf(photos), 'archived');
    assert.match(systemMessages.at(-1).content, /^“Plant photos” was withdrawn at ada_\d+'s request\.$/);
    assert.equal((await read(offered)).metadata.homeroomBot.answer, 'Withdraw it');
    const again = await say('Withdraw it', { reply_to_id: offered.messageId });
    assert.equal((await read(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: again, deps: { sessionLifecycle } }))).content,
      'That one is already decided.');
    assert.equal(archives.length, 1, 'decided once');
  });

  await t.test('#11: Keep it keeps it; a proposal no longer open by the tap is not withdrawn', async () => {
    archives.length = 0;
    const offerOn = async (id) => {
      const msg = await say('withdraw it?');
      const sent = await mayor.runDmTurn(pool, CONFIG, {
        bot, user: ada, settings, conversationId: opened.conversationId, message: msg,
        deps: {
          chat: scripted([[['withdraw_proposal', { proposal: id, reason: 'not needed' }]], [['reply', { text: 'Sure, tap below.' }]]]),
          apiKey: 'sk-test', openMcp, sessionLifecycle,
        },
      });
      return sent;
    };
    const kept = await offerOn(share);
    const keep = await say('Keep it', { reply_to_id: kept.messageId });
    assert.equal((await read(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: keep, deps: { sessionLifecycle } }))).content,
      'OK, I\'ll leave it up.');
    assert.equal(await statusOf(share), 'promoted');
    // Offered, then merged before the tap: refused, and said why.
    const late = await offerOn(share);
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'merged', live_at = NOW() WHERE id = $1`, [share]));
    const tap = await say('Withdraw it', { reply_to_id: late.messageId });
    assert.equal((await read(await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps: { sessionLifecycle } }))).content,
      'I couldn\'t withdraw it: it was approved, so it is being merged or is already live.');
    const { rows: [failed] } = await pool.query('SELECT status, error FROM bot_cards WHERE message_id = $1', [late.messageId]);
    assert.deepEqual(failed, { status: 'failed', error: 'approved' });
    assert.deepEqual(archives, []);
    await asKernel((c) => c.query(`UPDATE chat_sessions SET status = 'promoted' WHERE id = $1`, [share]));
  });

  await t.test('#11: who may have one withdrawn, and which: refused, and nothing is withdrawn', async () => {
    archives.length = 0;
    const ask = (who, id, extra = {}) => mayor.withdrawProposal(pool, withdrawCtx(who, extra), { proposal: id, reason: 'x' });
    // Sam asked for none of Ada's requests and does not own Plant pal.
    const photosAgain = await botProposal(3, 'promoted', 'Plant photos v2');
    const notHers = await ask(sam, photosAgain);
    assert.equal(notHers.ok, false);
    assert.match(notHers.error, /^Only whoever asked for the request it was built for, or the owner of Plant pal, can have it withdrawn, and they are neither\..* Nothing was withdrawn\.$/);
    // Merged, not the bot's, already withdrawn.
    assert.match((await ask(ada, firstMerged)).error, /^That proposal was approved, so it can no longer be withdrawn\. Nothing was withdrawn\.$/);
    assert.match((await ask(ada, samsOwn.id)).error, /^That proposal is not one you built, so you cannot withdraw it\./);
    assert.match((await ask(ada, duplicate)).error, /^That proposal is already closed\. Nothing was withdrawn\.$/);
    assert.match((await ask(ada, 999999)).error, /^No such proposal on a project they can see\./);
    // Still being built: the loop's to end, not the DM's.
    const building = await botProposal(3, 'active', 'Plant photos v3');
    assert.match((await ask(ada, building)).error, /^That proposal is still being built, so it is not up for a vote yet and there is nothing to withdraw\. Nothing was withdrawn\.$/);
    assert.deepEqual(archives, []);
    // Sam asked for #4: his to have withdrawn. Ada owns Plant pal: hers too.
    const samCtx = withdrawCtx(sam);
    assert.equal((await mayor.withdrawProposal(pool, samCtx, { proposal: share, reason: 'x' })).ok, true);
    assert.equal(samCtx.offer.kind, 'withdraw_proposal');
    const adaCtx = withdrawCtx(ada);
    assert.equal((await mayor.withdrawProposal(pool, adaCtx, { proposal: share, reason: 'x' })).ok, true, 'the project\'s owner');
    // The same offer twice is one card (up to three under one reply, 5 Nov 2026).
    assert.equal((await mayor.withdrawProposal(pool, adaCtx, { proposal: share, reason: 'x' })).error,
      'That is already under this reply for them to decide.');
    assert.equal(adaCtx.moreOffers, undefined);
    assert.match((await mayor.withdrawProposal(pool, withdrawCtx(ada, { withdrew: { proposal: 1 } }), { proposal: share, reason: 'x' })).error,
      /^You already offered one withdrawal for this message, and one message offers one\./);
    assert.deepEqual(archives, [], 'an offer withdraws nothing');
  });

  await t.test('#11: report_problem files one report to the team for her, through the feedback service, a few a day at most', async (tt) => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    // The report is a request on Homeroom's own board, filed through
    // github.createIssue (the stub at the top of this file) by
    // feedback.filePlatformReport: it used to be a GitHub issue the bot
    // token filed with a raw POST.
    const before = created.length;
    const posted = { get length() { return created.length - before; }, at: (i) => created.slice(before).at(i) };
    const config = { ...CONFIG, platformRepoUrl: 'https://github.com/usernode-labs/social-vibecoding' };
    const report = async (text, args) => {
      let result = null;
      const message = await say(text);
      const sent = await mayor.runDmTurn(pool, config, {
        bot, user: ada, settings, conversationId: opened.conversationId, message,
        deps: {
          chat: scripted([[['report_problem', args]], (req) => {
            result = lastToolResult(req, 'report_problem');
            return [['reply', { text: result.ok ? 'I\'ve sent your report to the Homeroom team.' : 'I couldn\'t send it.' }]];
          }]),
          apiKey: 'sk-test', openMcp, sleep: async () => {},
        },
      });
      return { result, sent };
    };
    const args = {
      summary: 'Two proposals for one request', details: 'Plant pal request #1 got two proposals; the second should not be there.',
      project: 'plant-pal', number: 1,
    };
    const first = await report('can you tell the team about the duplicate?', args);
    assert.equal(first.result.ok, true);
    assert.equal((await read(first.sent)).content, 'I\'ve sent your report to the Homeroom team.', 'true, and said as written');
    assert.equal(posted.length, 1);
    assert.deepEqual([posted.at(0).owner, posted.at(0).repo], ['usernode-labs', 'social-vibecoding'], 'on Homeroom\'s own board');
    assert.equal(posted.at(0).createdBy, ada.id, 'filed for her');
    assert.equal(posted.at(0).title, 'Two proposals for one request');
    const body = posted.at(0).body;
    assert.match(body, new RegExp(`^\\*\\*Source:\\*\\* Homeroom user \\(${ada.username}\\), through Homeroom bot\\n\\n`), 'attributed to her');
    assert.equal(require('../src/routes/issues').creatorFromSourceLine(body), ada.username);
    // Plant pal is public: named. Her words, the request, the bot's records.
    assert.match(body, /\*\*App:\*\* Plant pal \(plant-pal\)\n\*\*Request:\*\* #1\n/);
    assert.match(body, new RegExp(`\\*\\*Homeroom bot runs:\\*\\* \\d+, \\d+\\n\\*\\*Proposals:\\*\\* ${duplicate}, ${firstMerged}`));
    assert.match(body, /Plant pal request #1 got two proposals/);
    // The chat never reaches the public issue.
    assert.doesNotMatch(body, /can you tell the team about the duplicate|last messages of their chat/);
    const { rows: reports } = await pool.query('SELECT user_id, target, app_id, source, issue_number, title, description FROM feedback_reports WHERE user_id = $1', [ada.id]);
    assert.deepEqual(reports.map(({ description, ...r }) => r),
      [{ user_id: ada.id, target: 'platform', app_id: null, source: 'homeroom_bot', issue_number: 40 + before + 1, title: 'Two proposals for one request' }],
      'one receipt, under her name, from the bot');
    // The team's private copy keeps it.
    assert.match(reports[0].description, /Plant pal request #1 got two proposals/);
    assert.match(reports[0].description, new RegExp(`> \\*\\*${ada.username}:\\*\\* can you tell the team about the duplicate\\?$`),
      'the chat\'s last lines, hers last, in the receipt alone');

    // A few a day, per person.
    for (let i = 1; i < mayor.MAX_REPORTS_PER_DAY; i += 1) assert.equal((await report(`and another ${i}`, args)).result.ok, true);
    const over = await report('one more', args);
    assert.equal(over.result.ok, false);
    assert.match(over.result.error, new RegExp(`^They have sent ${mayor.MAX_REPORTS_PER_DAY} reports through you in the last day`));
    assert.equal(posted.length, mayor.MAX_REPORTS_PER_DAY, 'nothing more was filed');
    // Her own feedback, sent from the dialog, is not the bot's to count.
    await pool.query('UPDATE feedback_reports SET source = NULL WHERE user_id = $1', [ada.id]);
    assert.equal((await report('one more now', args)).result.ok, true);
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);

    // A private project of hers (Just her): never named in the public issue.
    const diary = await project('secret-diary', ada);
    await pool.query(`UPDATE apps SET view_visibility = 'private', collab_visibility = 'private' WHERE id = $1`, [diary.id]);
    // A private project is seen by its collaborators: she is its one.
    await pool.query(`INSERT INTO app_collaborators (app_id, user_id, status) VALUES ($1, $2, 'member')`, [diary.id, ada.id]);
    const hidden = await report('the diary build is stuck, please tell the team', {
      summary: 'A build that never finishes', details: 'My request has been building for hours.', project: 'secret-diary', number: 2,
    });
    assert.equal(hidden.result.ok, true);
    assert.match(hidden.result.sent, /in Homeroom's Workshop, where anyone can read it; the last few messages of this chat went only to the team, privately\.$/);
    const privateBody = posted.at(-1).body;
    assert.match(privateBody, new RegExp(`\\*\\*App:\\*\\* a private project \\(app id ${diary.id}\\)\\n\\*\\*Request:\\*\\* #2\\n`));
    assert.match(privateBody, /My request has been building for hours\./);
    assert.doesNotMatch(privateBody, /Secret diary|secret-diary|the diary build is stuck/, 'neither its name nor her chat');
    const { rows: [receipt] } = await pool.query(
      `SELECT description FROM feedback_reports WHERE user_id = $1 AND source = 'homeroom_bot' ORDER BY id DESC LIMIT 1`, [ada.id],
    );
    assert.match(receipt.description, /^\*\*App:\*\* Secret diary \(secret-diary\)\n/, 'the team\'s private copy names it');
    assert.match(receipt.description, /> \*\*ada_\d+:\*\* the diary build is stuck, please tell the team$/);
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);
  });

  await t.test('#11: a promise to look into something later is asked about, then cut, and said plainly', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const seen = [];
    const fixed = await turn('why are there two proposals?', scripted([
      [['reply', { text: 'I\'ll look into why there are two proposals and get back to you.' }]],
      (req) => {
        assert.match(req.messages.at(-1).content, /your reply promises to come back to something later\./);
        return [['reply', { text: 'I can\'t look into that myself from here. You can vote No on the extra one, or I can tell the team.' }]];
      },
    ], seen));
    assert.equal(seen.length, 2);
    assert.equal((await read(fixed)).content, 'I can\'t look into that myself from here. You can vote No on the extra one, or I can tell the team.');
    // Still promised after the second pass: the promise is cut, and nothing
    // is said in its place (step 2: no fixed line).
    const stubborn = await turn('why are there two proposals?', scripted([
      [['reply', { text: 'Good question. I\'ll look into it.' }]],
    ]));
    assert.equal((await read(stubborn)).content, 'Good question.');
  });

  await t.test('#4097: Filed on a project the bot does not build on leads with the request\'s line, its card said once', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    // 4 Dec 2026: where the bot does not build, the offer is the File it
    // card it always was, and nothing about it changed.
    const notBuilt = { liveSvc: { isLiveFor: () => false } };
    const offered = await turn('can you let me pin notes on note board?', scripted([
      [['offer_request', { project: 'note-board', title: 'Pin notes', details: 'Keep a note at the top of the board.', doneWhen: ['It does what was asked.'] }]],
      [['reply', { text: 'Want me to file this?' }]],
    ]), { deps: notBuilt });
    const fileIt = (await read(offered)).metadata.homeroomBot;
    assert.deepEqual(fileIt.answers, ['File it', 'Not now']);
    assert.deepEqual(fileIt.actions, [
      { id: 'yes', label: 'File it', style: 'primary', type: 'server' },
      { id: 'no', label: 'Not now', style: 'secondary', type: 'server' },
    ]);
    assert.equal(fileIt.planOffer, undefined, 'no plan card');
    const { rows: [fileCard] } = await pool.query('SELECT id, args FROM bot_cards WHERE message_id = $1', [offered.messageId]);
    assert.notEqual(fileCard.args?.plan, true);
    for (const choice of ['post', 'start', 'editor']) {
      const refused = await mayor.decideOfferTap(pool, CONFIG, { user: ada, actionId: fileCard.id, choice, deps: { bot, replies } });
      assert.deepEqual([refused.ok, refused.status, refused.code], [false, 400, 'no_such_choice'], `${choice} is a plan card's alone`);
    }
    const tap = await say('File it', { reply_to_id: offered.messageId });
    const ack = await mayor.decideOffer(pool, CONFIG, {
      bot, user: ada, settings, message: tap, deps: { liveSvc: { isLiveFor: () => false } },
    });
    const msg = await read(ack);
    const n = msg.metadata.homeroomBot.issueNumber;
    assert.equal(msg.metadata.homeroomBot.kind, 'filed');
    assert.equal(msg.content, `**Note board** · request #${n}: Pin notes\n\nFiled. I don't build on Note board yet, so it waits in its requests for the group.`,
      'the line Messages draws as the card it carries, never "Filed: **Note board** request #N" over the same card');
    const { rows: cards } = await pool.query(
      'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [ack.messageId],
    );
    assert.deepEqual(cards.map((c) => [c.object_type, Number(c.object_ref)]), [['github_issue', n]]);
  });

  await t.test('#4097: a reply that names a request its tools showed carries its card, and its #N opens that project\'s requests', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const sent = await turn('where is the search box at?', scripted([
      [['request_detail', { project: 'note-board', number: 41 }]],
      [['reply', { text: 'Note board #41 is waiting its turn.' }]],
    ]));
    const msg = await read(sent);
    assert.equal(msg.content, 'Note board #41 is waiting its turn.');
    assert.equal(msg.metadata.homeroomBot.appSlug, 'note-board', 'every request it names is on Note board');
    const { rows: cards } = await pool.query(
      'SELECT object_type, object_ref FROM conversation_message_objects WHERE message_id = $1', [sent.messageId],
    );
    assert.deepEqual(cards.map((c) => [c.object_type, Number(c.object_ref)]), [['github_issue', 41]],
      'the model listed no card; the words named one');
  });

  await t.test('#4097 follow-up: a reply offers what she might say next as buttons, short, each once', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const sent = await turn('anything new?', scripted([
      [['reply', {
        text: 'Nothing new since this morning.',
        suggestions: ['How long will the search box take?', 'how long will the search box take?', 'x'.repeat(61), 'Show my requests'],
      }]],
    ]));
    const meta = (await read(sent)).metadata.homeroomBot;
    assert.equal(meta.kind, 'chat');
    assert.equal(meta.status, 'open');
    assert.deepEqual(meta.actions.map((a) => [a.label, a.type]), [['How long will the search box take?', 'prompt'], ['Show my requests', 'prompt']],
      'a repeat and one too long for a button are left out');
    const quiet = await turn('ok thanks', scripted([[['reply', { text: 'Any time.' }]]]));
    assert.equal((await read(quiet)).metadata.homeroomBot.actions, undefined, 'none offered, none drawn');
    assert.equal((await read(sent)).metadata.homeroomBot.status, 'closed', 'the earlier ones went when it answered again');
  });

  await t.test('#6404: a Questions card is the one set of answers, so its reply stores no suggested replies beside it', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const asked = await turn('which of my projects should you look at?', scripted([
      [['ask_questions', { questions: [{ question: 'Which project?', answers: ['Bread Bot', 'Sheep countrr'], guess: 0 }] }]],
      [['reply', { text: 'Pick one, or say another.', suggestions: ['Bread Bot', 'Sheep countrr'] }]],
    ]));
    const meta = (await read(asked)).metadata.homeroomBot;
    assert.equal(meta.card.type, 'questions');
    assert.equal(meta.actions, undefined, 'the card is the one set of answers');
    assert.equal(meta.status, undefined, 'nothing else is offered to tap beside it');

    const plain = await turn('anything new?', scripted([
      [['reply', { text: 'Nothing new.', suggestions: ['Show my requests', 'What is left?'] }]],
    ]));
    const flat = (await read(plain)).metadata.homeroomBot;
    assert.deepEqual(flat.actions.map((a) => a.label), ['Show my requests', 'What is left?'],
      'a reply with no card keeps its suggestions');
    assert.equal(flat.status, 'open');
  });

  await t.test('step 6: start_design loads the design into this same turn, for the project it names, and the turn answers', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const roomed = [];
    const opening = [];
    const seen = [];
    // The design capability itself is design-bot.js's (its own suites): here
    // it is a session that draws nothing, so what the turn does with
    // start_design can be pinned against the real database.
    const session = {
      capability: 'design', prompt: 'THIS THREAD\'S ARTIFACT\n(the artifact section)', projectName: 'Note board',
      started: true, firstDrawing: true, offered: null, card: null,
      owns: () => false, tools: () => [], offerFor: () => ({ notes: [] }), version: () => 1, changed: () => false,
      shown: () => false, facts: () => ({ design: true, drew: false }), filterClaims: (found) => found,
      endNote: () => null, holdReply: async () => null, notDrawn: () => null, async close() {},
    };
    const designBot = {
      ...require('../src/services/design-bot'),
      async roomFor(_pool, args) { roomed.push(args); return { room: { rootId: 1, threadId: null, app: null }, opened: false }; },
      async openSession(_pool, _config, args) { opening.push(args); return session; },
    };
    const sent = await turn('the note cards look cramped, can you show me something roomier?', scripted([
      [['start_design', { what: 'Roomier note cards', title: 'Note cards', project: 'note-board' }]],
      [['reply', { text: 'Which do you want first: bigger cards or fewer on a row?' }]],
    ], seen), { deps: { designBot } });
    assert.equal(seen.length, 2, 'the turn goes on after it, and replies itself');
    // `scripted` keeps each whole request, so its messages are `.messages`.
    assert.ok(seen[1].messages.some((m) => m.role === 'system' && m.content === session.prompt), 'with the design section');
    assert.equal(roomed.length, 1);
    assert.deepEqual([roomed[0].app.slug, roomed[0].title], ['note-board', 'Note cards']);
    assert.deepEqual([opening[0].brief, opening[0].started, opening[0].openedAt], ['Roomier note cards', true, 1]);
    assert.equal((await read(sent)).content, 'Which do you want first: bigger cards or fewer on a row?');
    const ctx = { user: ada, loadDesign: async (args) => ({ ok: true, args }) };
    assert.equal((await mayor.startDesign(pool, ctx, { what: 'x', title: 'X', project: 'no-such-project' })).ok, false, 'a project she cannot see is no draw');
    assert.equal((await mayor.startDesign(pool, ctx, { what: '', title: 'X' })).ok, false, 'it says what to draw');
    assert.deepEqual((await mayor.startDesign(pool, ctx, { what: 'A seed calendar', title: 'Calendar' })).args,
      { app: null, title: 'Calendar', brief: 'A seed calendar' }, 'or a new project\'s');
  });

  // Homeroom bot parity, P1 and P2: what the reply looked at, and the card
  // it put under it, as the message stores them; a tap on the card decided
  // once, on the stored message.
  await t.test('parity: a reply stores what it looked at and its card, and Pick is decided once on the stored card', async () => {
    await pool.query('DELETE FROM homeroom_bot_dm_turns WHERE user_id = $1', [ada.id]);
    const sent = await turn('where do my seed swap requests stand? show me a table', scripted([
      [['get_request', { slug: 'seed-swap', number: 3 }]],
      [['show_table', {
        title: 'Seed swap requests', columns: ['Request', 'Where it is'],
        rows: [{ cells: ['Sort by date', 'Being built'], tag: 'ready', project: 'seed-swap', number: 3 }, { cells: ['Sam\'s shop', 'x'], project: 'sam-shop', number: 1 }],
        actions: [{ label: 'Build the ready ones', say: 'Build the ready ones' }],
      }]],
      [['reply', { text: 'Here is where they stand.' }]],
    ]));
    const meta = (await read(sent)).metadata.homeroomBot;
    assert.deepEqual(meta.looked.items, [{ what: 'Read Seed swap request #3' }], 'named by its name, from the full schema');
    assert.ok(Number.isInteger(meta.looked.ms));
    assert.equal(meta.card.type, 'table');
    assert.deepEqual(meta.card.rows[0], { cells: ['Sort by date', 'Being built'], tag: 'ready', appSlug: 'seed-swap', appName: 'Seed swap', number: 3 });
    assert.equal(meta.card.rows[1].appSlug, 'sam-shop', 'a public project she can see links too');

    const offered = await turn('what are some ways to sort it?', scripted([
      [['offer_options', { options: [{ title: 'Newest first' }, { title: 'By name', detail: 'A to Z' }] }]],
      [['reply', { text: 'Two ways.' }]],
    ]));
    assert.equal((await read(offered)).metadata.homeroomBot.looked, undefined, 'it looked nothing up: no line');
    const cards = require('../src/services/homeroom-bot-cards');
    assert.deepEqual(await cards.decide(pool, CONFIG, { user: ada, messageId: offered.messageId, action: 'pick', value: 'B' }), { ok: true, picked: 'B' });
    const stored = (await read(offered)).metadata.homeroomBot.card;
    assert.equal(stored.picked, 'B');
    assert.deepEqual(stored.options, [{ key: 'A', title: 'Newest first' }, { key: 'B', title: 'By name', detail: 'A to Z' }]);
    assert.deepEqual(await cards.decide(pool, CONFIG, { user: ada, messageId: offered.messageId, action: 'pick', value: 'A' }),
      { ok: true, picked: 'B', already: true }, 'decided once, whatever is tapped after');
    assert.equal((await cards.decide(pool, CONFIG, { user: sam, messageId: offered.messageId, action: 'pick', value: 'A' })).status, 404,
      'only a member of the conversation');
    // The model reads the pick back.
    const history = await mayor.historyMessages(pool, { conversationId: opened.conversationId, botId: bot.id, upToId: offered.messageId });
    assert.match(history.at(-1).content, /^Two ways\.\n\[Homeroom: under this reply you offered options: A\. Newest first; B\. By name \(A to Z\)\. They picked B\.\]$/);
  });

  await t.test('#6251: a draft keeps the picture, related requests, where and Done when, and the filed request carries them', async () => {
    const PNG2 = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000020806000000', 'hex');
    // The project's open board: one request the draft names as related.
    const board = {
      ...githubStub,
      async fetchPublicIssues() {
        return { issues: [{ number: 6230, title: 'One detail column for plans and designs' }] };
      },
    };
    const deps = { github: board };
    // A request that exists on note-board, for context.request.
    await pool.query(
      `INSERT INTO issues (app_id, github_issue_number, title, description, kind, payload, created_by)
       VALUES ($1, 6151, 'Open a plan beside the request', 'x', 'general', '{}', $2)`,
      [notes.id, ada.id],
    );
    async function picture(text, filename, data) {
      const message = await say(text);
      const id = crypto.randomBytes(16).toString('hex');
      await pool.query(
        `INSERT INTO conversation_message_attachments
           (id, conversation_id, message_id, user_id, kind, filename, content_type, size_bytes, data)
         VALUES ($1, $2, $3, $4, 'image', $5, 'image/png', $6, $7)`,
        [id, opened.conversationId, message.id, ada.id, filename, data.length, data],
      );
      return { id, message };
    }
    const shot = await picture('maybe in the sidebar, like this', 'draft.png', PNG2);
    const offered = await turn('file the plan and design in one column with this screenshot', scripted([
      [['offer_request', {
        project: 'note-board', title: 'Open a plan and design in one side column',
        details: 'The plan and design open in one column.',
        attachmentIds: [shot.id],
        related: [{ number: 6230, relation: 'build_together', why: 'it is the same column' }],
        context: { request: { project: 'note-board', number: 6151 }, saw: 'the request page' },
        doneWhen: ['A plan and a design open in the same side column', 'The request stays in view beside it'],
      }]],
      [['reply', { text: 'Here is what I would file.' }]],
    ]), { deps });
    const draft = await read(offered);
    assert.match(draft.content, /\*\*Where:\*\* request #6151 on Note board · the request page/);
    assert.match(draft.content, /#6230 One detail column for plans and designs: build together, it is the same column/);
    assert.match(draft.content, /\*\*Done when:\*\*\n- A plan and a design open in the same side column/);
    // The extras are kept on the draft message, and the picture is shown on the draft.
    const draftExtras = (await read(offered)).metadata.homeroomBot.draftExtras;
    assert.deepEqual(draftExtras.attachmentIds, [shot.id]);
    assert.deepEqual(draftExtras.related, [{ number: 6230, title: 'One detail column for plans and designs', relation: 'build_together', why: 'it is the same column' }]);
    assert.deepEqual(draftExtras.doneWhen, ['A plan and a design open in the same side column', 'The request stays in view beside it']);
    assert.deepEqual(draftExtras.context.request, { slug: 'note-board', name: 'Note board', number: 6151 });
    const { rows: drafted } = await pool.query(
      "SELECT kind, filename FROM conversation_message_attachments WHERE message_id = $1 AND kind = 'image'", [offered.messageId],
    );
    assert.deepEqual(drafted.map((r) => r.filename), ['draft.png']);

    // File it: the picture gets its own row in the request's store, stamped
    // with its number, and the body links it, the related request and Done when.
    const before = created.length;
    const tap = await say('File it', { reply_to_id: offered.messageId });
    await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap, deps });
    assert.equal(created.length, before + 1, 'filed once');
    const { rows: shots } = await pool.query(
      "SELECT id, issue_owner, issue_repo, issue_number FROM issue_screenshots WHERE user_id = $1 AND issue_number IS NOT NULL ORDER BY created_at DESC", [ada.id],
    );
    assert.equal(shots.length, 1);
    assert.equal(shots[0].issue_owner, 'usernode-bot');
    assert.equal(shots[0].issue_repo, 'note-board');
    const filed = created.at(-1);
    assert.equal(shots[0].issue_number, 40 + created.length);
    assert.match(filed.body, new RegExp(`/issue-images/${shots[0].id}`));
    assert.match(filed.body, /\[#6230\]\(https:\/\/apps.example.invalid\/#app\/note-board\/dev\/issues\/6230\) One detail column for plans and designs: build together, it is the same column/);
    assert.match(filed.body, /\[Request #6151 on Note board\]/);
    assert.match(filed.body, /\*\*Done when\*\*\n- A plan and a design open in the same side column\n- The request stays in view beside it/);
    assert.match(filed.body, /\n---\nFiled from ada_\d+'s \[chat with Homeroom bot\]/);

    // A picture deleted from the chat before File it is skipped, and filing still works.
    const gone = await picture('this one goes away', 'gone.png', PNG2);
    const second = await turn('file another', scripted([
      [['offer_request', {
        project: 'note-board', title: 'Another request with a picture', details: 'It had a picture.',
        attachmentIds: [gone.id], doneWhen: ['It is filed without the picture.'],
      }]],
      [['reply', { text: 'Here it is.' }]],
    ]), { deps });
    await pool.query('DELETE FROM conversation_message_attachments WHERE id = $1', [gone.id]);
    const tap2 = await say('File it', { reply_to_id: second.messageId });
    await mayor.decideOffer(pool, CONFIG, { bot, user: ada, settings, message: tap2, deps });
    assert.equal(created.length, before + 2, 'filed without it');
    assert.doesNotMatch(created.at(-1).body, /issue-images/, 'no picture embed');

    // A fileKey retry copies no second picture.
    const kept = await picture('and this one stays', 'stay.png', Buffer.from('89504e470d0a1a0a', 'hex'));
    const once = await mayor.fileRequest(pool, CONFIG, {
      user: ada, app: notes, title: 'A pictured request', details: 'x', settings, deps,
      extras: { attachmentIds: [kept.id], doneWhen: ['It is filed.'] }, conversationId: opened.conversationId, fileKey: 'dm-action:pictured',
    });
    await mayor.fileRequest(pool, CONFIG, {
      user: ada, app: notes, title: 'A pictured request', details: 'x', settings, deps,
      extras: { attachmentIds: [kept.id], doneWhen: ['It is filed.'] }, conversationId: opened.conversationId, fileKey: 'dm-action:pictured',
    });
    const { rows: copies } = await pool.query(
      'SELECT id FROM issue_screenshots WHERE issue_number = $1', [once.issueNumber],
    );
    assert.equal(copies.length, 1, 'one copy for the one filing');
  });

  await t.test('#6566: a report names its thread\'s project, never the bot\'s last news, and a repeat files nothing', async (tt) => {
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);
    // Homeroom's own project, so the reply can carry its link and card.
    const { rows: [platform] } = await pool.query(
      `INSERT INTO apps (name, slug, status, created_by, repo_url, view_visibility, collab_visibility, self_hosted)
       VALUES ('Homeroom', 'usernode-2d5619', 'running', $1, 'https://github.com/usernode-labs/social-vibecoding', 'public', 'public', TRUE)
       ON CONFLICT (slug) DO UPDATE SET self_hosted = TRUE
       RETURNING id, slug, name, self_hosted, view_visibility`,
      [ada.id],
    );
    const config = { ...CONFIG, platformRepoUrl: 'https://github.com/usernode-labs/social-vibecoding' };
    const root = await say('a problem on my phone');
    // The bot's newest news is about another project's request: never the subject.
    const news = await say('News about Seed swap request #99');
    await pool.query(
      `INSERT INTO homeroom_bot_dm_messages (message_id, user_id, conversation_id, app_id, issue_number, kind)
       VALUES ($1, $2, $3, $4, 99, 'progress')`,
      [news.id, ada.id, opened.conversationId, seeds.id],
    );
    await pool.query(
      `INSERT INTO private_threads (user_id, conversation_id, root_message_id, app_id, about_kind, about_number)
       VALUES ($1, $2, $3, $4, NULL, NULL)`,
      [ada.id, opened.conversationId, root.id, platform.id],
    );
    const threadCtx = (rootId) => ({
      user: ada, deps: { domain: 'app.test', threadRootId: rootId }, config,
      conversationId: opened.conversationId, appIds: new Set(), cards: [],
    });
    const before = created.length;
    const args = { summary: 'Blank screen after the app was closed', details: 'It stays blank after a while.' };
    const firstCtx = threadCtx(root.id);
    const first = await mayor.reportProblem(pool, firstCtx, args);
    assert.equal(first.ok, true);
    assert.equal(first.repeat, undefined);
    assert.equal(created.length - before, 1, 'filed once');
    const body = created.at(-1).body;
    assert.match(body, /\*\*App:\*\* Homeroom\n/, 'the thread about Homeroom names Homeroom');
    assert.doesNotMatch(body, /Seed swap|seed-swap|#99/, 'never the bot\'s last news');
    assert.equal(first.number, 40 + before + 1);
    assert.equal(first.link, `https://app.test/#app/${platform.slug}/dev/issues/${first.number}`);
    assert.deepEqual(firstCtx.cards, [{ type: 'issue', appId: platform.id, issueNumber: first.number }], 'a card opens the report');

    // The same problem again in the same thread: the first report, nothing filed.
    const again = await mayor.reportProblem(pool, threadCtx(root.id), args);
    assert.equal(again.repeat, true);
    assert.equal(again.number, first.number);
    assert.equal(again.link, first.link);
    assert.equal(created.length - before, 1, 'nothing new was filed');

    // A different problem, and the same problem in another thread, each file.
    const other = await mayor.reportProblem(pool, threadCtx(root.id), { summary: 'Messages do not send', details: 'The send button does nothing.' });
    assert.equal(other.repeat, undefined);
    assert.equal(created.length - before, 2, 'a different problem is its own report');
    const root2 = await say('another problem');
    await pool.query(
      `INSERT INTO private_threads (user_id, conversation_id, root_message_id, app_id, about_kind, about_number)
       VALUES ($1, $2, $3, $4, NULL, NULL)`,
      [ada.id, opened.conversationId, root2.id, platform.id],
    );
    const elsewhere = await mayor.reportProblem(pool, threadCtx(root2.id), args);
    assert.equal(elsewhere.repeat, undefined);
    assert.equal(created.length - before, 3, 'another thread is another report');

    // The next threads file new reports: clear the day's count so the limit
    // does not answer for them.
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);

    // A thread about request #3 of Note board names it and #3.
    const requestRoot = await say('a problem with my notes');
    await pool.query(
      `INSERT INTO private_threads (user_id, conversation_id, root_message_id, app_id, about_kind, about_number)
       VALUES ($1, $2, $3, $4, 'request', 3)`,
      [ada.id, opened.conversationId, requestRoot.id, notes.id],
    );
    await mayor.reportProblem(pool, threadCtx(requestRoot.id), { summary: 'Notes list is empty', details: 'The list shows nothing.' });
    assert.match(created.at(-1).body, /\*\*App:\*\* Note board \(note-board\)\n\*\*Request:\*\* #3\n/);

    // A thread about a change names its project and leaves the request out.
    const changeRoot = await say('a problem with a change');
    await pool.query(
      `INSERT INTO private_threads (user_id, conversation_id, root_message_id, app_id, about_kind, about_number)
       VALUES ($1, $2, $3, $4, 'change', 3)`,
      [ada.id, opened.conversationId, changeRoot.id, notes.id],
    );
    await mayor.reportProblem(pool, threadCtx(changeRoot.id), { summary: 'Change preview will not open', details: 'The preview stays blank.' });
    const changeBody = created.at(-1).body;
    assert.match(changeBody, /\*\*App:\*\* Note board \(note-board\)/);
    assert.doesNotMatch(changeBody, /\*\*Request:\*\*/, 'a change number is not a request\'s');
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);
  });

  await t.test('#6581: a report filed on Homeroom\'s board is real in the thread that filed it', async (tt) => {
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);
    // Homeroom's own project, so the board lookup has somewhere to look.
    await pool.query(
      `INSERT INTO apps (name, slug, status, created_by, repo_url, view_visibility, collab_visibility, self_hosted)
       VALUES ('Homeroom', 'usernode-2d5619', 'running', $1, 'https://github.com/usernode-labs/social-vibecoding', 'public', 'public', TRUE)
       ON CONFLICT (slug) DO UPDATE SET self_hosted = TRUE`,
      [ada.id],
    );
    // What report_problem writes: a feedback_reports row with no app, and no
    // issues or queue row until the bot reaches it.
    await pool.query(
      `INSERT INTO feedback_reports (user_id, target, app_id, issue_number, title, description, source)
       VALUES ($1, 'platform', NULL, 6580, 'Blank screen after a while', 'It stays blank.', 'homeroom_bot')`,
      [ada.id],
    );
    const ctx = { user: ada, bot, appIds: new Set(), conversationId: opened.conversationId, deps: {} };
    const kinds = async (text) => (await mayor.claimProblems(pool, ctx, text)).map((p) => p.kind);
    assert.deepEqual(await kinds('It is in its queue, just not reached yet: #6580 shows as not started.'), [],
      'the report this person filed through the bot is real');

    // A request card the bot put in this conversation counts too. A fresh
    // turn: this turn's known numbers are read once, as the real one is.
    const card = await conversations.sendMessage(pool, bot, opened.conversationId, { content: 'Your report is #6581.' });
    await pool.query(
      `INSERT INTO conversation_message_objects (message_id, object_type, app_id, object_ref)
       VALUES ($1, 'github_issue', $2, 6581)`,
      [card.message.id, notes.id],
    );
    const cardCtx = { user: ada, bot, appIds: new Set(), conversationId: opened.conversationId, deps: {} };
    assert.deepEqual((await mayor.claimProblems(pool, cardCtx, 'Your report is #6581.')).map((p) => p.kind), [],
      'a request card in the thread says it is real');

    // An invented number is still unknown, even with the board reachable.
    const otherCtx = { user: ada, bot, appIds: new Set(), conversationId: opened.conversationId, deps: {} };
    assert.deepEqual((await mayor.claimProblems(pool, otherCtx, 'Your report is #987654.')).map((p) => p.kind), ['unknown'],
      'a number nobody filed is still cut');
    await pool.query('DELETE FROM feedback_reports WHERE user_id = $1', [ada.id]);
  });

  await t.test('Step 2: the reply check reads server notes, cards and work states, never the bot\'s own chat words', async () => {
    const claims = require('../src/services/reply-claims');
    const ctx = () => ({ user: ada, bot, appIds: new Set([notes.id]), conversationId: opened.conversationId, deps: {} });
    const kinds = async (text) => (await claims.checkReply(pool, ctx(), text)).map((p) => p.kind);
    // A model reply saying it filed something is no record of a filing.
    await conversations.sendMessage(pool, bot, opened.conversationId, { content: 'Filed it as request #8801.' },
      { metadata: { homeroomBot: { kind: 'chat' } }, notify: false });
    assert.ok((await kinds('Filed it as request #8801.')).includes('filed'), 'its own words back nothing');
    // The ack of a tap that filed it is.
    await conversations.sendMessage(pool, bot, opened.conversationId, { content: '**Note board** · request #8801: Pins\n\nFiled.' },
      { metadata: { homeroomBot: { kind: 'filed', appSlug: 'note-board', issueNumber: 8801 } }, notify: false });
    assert.ok(!(await kinds('Filed it as request #8801.')).includes('filed'), 'the server note backs it');

    // A request moved to Homeroom's board: by its original number, or its new one.
    await pool.query(
      `INSERT INTO bot_cards (user_id, conversation_id, app_id, kind, title, status, source_issue_number, issue_number)
       VALUES ($1, $2, $3, 'move_request', 'x', 'done', 8802, 9902)`,
      [ada.id, opened.conversationId, notes.id],
    );
    assert.ok(!(await kinds('Request #8802 was moved.')).includes('moved_status'));
    assert.ok(!(await kinds('#9902 was moved.')).includes('moved_status'));
    assert.ok((await kinds('Request #8803 was moved.')).includes('moved_status'), 'no card moved it');

    // Work under way, from the stored work state.
    for (const [n, stage] of [[8804, 'building'], [8805, 'stopped']]) {
      await pool.query(
        `INSERT INTO work_states (app_id, item_kind, item_ref, issue_number, stage, reason)
         VALUES ($1, 'request', $2, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [notes.id, n, stage, stage === 'stopped' ? 'build_failed' : null],
      );
    }
    assert.ok(!(await kinds('I\'m building #8804 now.')).includes('started'));
    assert.ok((await kinds('I\'m building #8805 now.')).includes('started'), 'a stopped build is not being built');
    assert.ok(!(await kinds('I\'m building #8806 now.')).includes('started'), 'no stored state: it cannot be shown false');
    await pool.query('DELETE FROM work_states WHERE app_id = $1 AND item_ref = ANY($2::int[])', [notes.id, [8804, 8805]]);
    await pool.query('DELETE FROM bot_cards WHERE source_issue_number = 8802');
  });

  // 10 Dec 2026: a plan card offered Wrong project on every project, which
  // read as a warning. In a thread about the project, which she chose, the
  // card says so (`chosen`) and offers no Change project; on another project,
  // or a name that is only the bot's guess, it keeps one.
  await t.test('a plan on the project her thread is about is hers; any other project is the bot\'s pick', async () => {
    const started = await require('../src/services/private-threads').startThread(pool, {
      user: ada, project: 'note-board', ungated: true, deps: { bot },
    });
    assert.equal(started.ok, true);
    const rootId = Number(started.rootId);
    const { rows: [row] } = await pool.query('SELECT kind, app_id FROM private_threads WHERE root_message_id = $1', [rootId]);
    assert.deepEqual([row.kind, Number(row.app_id)], ['ask', Number(notes.id)], 'a thread she opened about Note board');
    const offer = async (text, args) => {
      const seen = [];
      const sent = await turn(text, scripted([
        [['offer_request', { details: 'Staging demo words.', doneWhen: ['It does what was asked.'], ...args }]],
        [['reply', { text: 'Here is the plan.' }]],
      ], seen), { input: { thread_root_id: rootId }, deps: { threadRootId: rootId } });
      const msg = await read(sent);
      assert.equal(msg.threadRootId, rootId, 'in her thread');
      return { plan: msg.metadata.homeroomBot.planOffer, shown: lastToolResult(seen.at(-1), 'offer_request')?.shown || '' };
    };
    const own = await offer('pin notes to the top', { project: 'note-board', title: 'Pinned notes' });
    assert.equal(own.plan.chosen, true, 'the thread\'s own project');
    assert.equal(own.plan.guess, undefined);
    assert.match(own.shown, /Note board is the project this thread is about, so the card has no Change project link\./);
    const other = await offer('and a swap list on seed swap', { project: 'seed-swap', title: 'Swap list' });
    assert.equal(other.plan.chosen, undefined, 'another project is the bot\'s pick');
    const guessed = await offer('sort notes on notebord', { project: 'note-board', named: 'Notebord', title: 'Sorted notes' });
    assert.deepEqual([guessed.plan.guess, guessed.plan.chosen], [true, undefined], 'a guess is never hers');
    assert.match(guessed.shown, /Note board is your guess at the project they named, and the card has a Change project link\./);
    await pool.query(`UPDATE bot_cards SET status = 'declined' WHERE user_id = $1 AND kind = 'file_request' AND status = 'open'`, [ada.id]);
  });

});
