'use strict';

// #1688: the line behind a vote (src/routes/votes.js).
//
//   1. normalizeVoteReason: whitespace collapsed, an empty line is "no
//      line", a paragraph is refused, and so is anything not a string;
//   2. recordVote writes the line, and its upsert keeps an earlier line on
//      a same-side re-cast and drops it on a flip;
//   3. the route: a No without its line is recorded with reason null and
//      announced; a No with one is recorded and the thread quotes it; a Yes
//      needs none and its line reads exactly as before; the same side with
//      new words updates the row without a second announcement; a re-cast
//      No that already has its line keeps it, and a flip to No without one
//      stores null;
//   3b. #3977: a No's line on a change Homeroom bot built goes to the bot
//      (homeroom-bot-dm.js handVoteLine), and the vote row then leaves the
//      line out, so the discussion shows it once, as the voter's reply;
//   4. the roster names each counted vote's line, and the people whose vote
//      was on an earlier version of the proposal;
//   5. the merge credits: who is named when a proposal lands, and how the
//      sentence reads (src/workflow/rules/merge-credits.ts, which the
//      merge-followups machine runs).
//
// Run with: node --test tests/vote-reasons.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { mergeGate } = require('../src/services/active-users');

const HEAD = 'a'.repeat(40);

function stub(id, exports) {
  require.cache[id] = { id, filename: id, loaded: true, exports, paths: [] };
}

function makeRecordingPool(handlers) {
  const queries = [];
  const pool = {
    queries,
    issued(re) { return queries.some((q) => re.test(q.sql)); },
    async query(sql, params) {
      queries.push({ sql: String(sql), params });
      for (const [re, rows] of handlers) {
        if (re.test(String(sql))) {
          const out = typeof rows === 'function' ? rows(params) : rows;
          return Array.isArray(out) ? { rows: out, rowCount: out.length } : out;
        }
      }
      return { rows: [], rowCount: 0 };
    },
  };
  // recordVote is one transaction now (#6736): BEGIN, the row lock, the
  // previous vote, the upsert. This client delegates to the same recorder,
  // so every query the test pins is still the one that ran.
  pool.connect = async () => ({ query: (...args) => pool.query(...args), release() {} });
  return pool;
}

// An imported proposal up for a vote: the reviewed head is the import head,
// so the route reaches the vote itself without a GitHub round-trip.
const sessionRow = {
  id: 7, app_id: 5, app_slug: 'widget', app_name: 'Widget',
  repo_url: 'https://github.com/acme/widget', branch_name: null,
  pr_number: 26, pr_title: 'Native iOS look', user_id: 9, status: 'promoted',
  source: 'imported', imported_pr_head_sha: HEAD, approval_epoch: 2, stale_notified_at: null,
};

function votePool({ prev = [], roster = [] } = {}) {
  const inserted = [];
  const pool = makeRecordingPool([
    [/cs\.status IN \('promoted', 'merging'\)/, [{ ...sessionRow }]],
    // The upsert's CASE, in miniature: a line that arrives wins; none
    // arriving keeps the old one on the same side and drops it on a flip.
    // Before the row-lock branch below: the upsert statement also carries a
    // `SELECT id, approval_epoch … FROM chat_sessions` CTE.
    [/INSERT INTO pr_votes/, (params) => {
      const p = prev[0] || null;
      const reason = params[4] != null ? params[4] : (p && p.vote === params[2] ? p.reason : null);
      inserted.push({ params, reason });
      return [{ id: 1, reason }];
    }],
    // recordVote's own row lock, read under the transaction.
    [/SELECT id, approval_epoch\s+FROM chat_sessions/, [{ id: sessionRow.id, approval_epoch: sessionRow.approval_epoch }]],
    // The previous vote, read in its own statement once the row is held.
    [/SELECT vote, reason, approval_epoch\s+FROM pr_votes/, prev],
    [/cs\.approval_epoch AS current_epoch/, prev],
    [/AS current\s+FROM pr_votes pv/, roster],
    [/SELECT app_id FROM chat_sessions WHERE id = \$1/, [{ app_id: 5 }]],
  ]);
  pool.inserted = inserted;
  return pool;
}

function loadVotes({ pool }) {
  const ids = {
    logger: require.resolve('../src/services/logger'),
    pool: require.resolve('../src/db/pool'),
    github: require.resolve('../src/services/github'),
    staging: require.resolve('../src/services/staging'),
    docker: require.resolve('../src/services/docker'),
    ws: require.resolve('../src/services/ws'),
    activeUsers: require.resolve('../src/services/active-users'),
    notifications: require.resolve('../src/services/notifications'),
    adminApproval: require.resolve('../src/services/admin-approval'),
    events: require.resolve('../src/services/events'),
    appAccess: require.resolve('../src/services/app-access'),
    topicAttrs: require.resolve('../src/services/topic-attributes'),
    visuals: require.resolve('../src/services/visuals'),
    prImportSync: require.resolve('../src/services/pr-import-sync'),
    governance: require.resolve('../src/services/governance'),
    conversation: require.resolve('../src/services/conversation-prompt'),
    subject: require.resolve('../src/routes/votes'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];

  const systemMessages = [];
  const voteUpdates = [];
  const voteNotifications = [];
  const prompts = [];

  stub(ids.logger, { info() {}, warn() {}, error() {}, debug() {} });
  stub(ids.pool, { getPool: () => pool });
  stub(ids.github, {
    isEnabled: () => true,
    getPR: async () => ({ state: 'open', merged: false, head: { sha: HEAD } }),
    getInstallationOctokit: async () => ({ request: async () => ({ data: {} }) }),
  });
  stub(ids.staging, { teardownStaging: async () => {} });
  stub(ids.docker, {});
  stub(ids.ws, {
    sendSystemMessage: async (_pool, appId, content, msgType, metadata, thread) => {
      systemMessages.push({ appId, content, msgType, metadata, thread });
      return { id: 100 + systemMessages.length, createdAt: new Date().toISOString() };
    },
    pushNotificationToUser() {},
    pushVoteUpdate(data) { voteUpdates.push(data); },
    pushSessionUpdate() {},
    broadcastGlobalScoped() {},
  });
  stub(ids.activeUsers, {
    getActiveUserStats: async () => ({ active: 3, majority: 2 }),
    isUserActive: async () => true,
    isContested: () => false,
    listActiveUserIds: async () => [],
    mergeGate,
  });
  stub(ids.notifications, {
    markReadForSession: async () => 0,
    createProposalVoteNotification: async (_pool, args) => { voteNotifications.push(args); return []; },
    hydrateAndPush: async () => {},
    serialize: (x) => x,
  });
  stub(ids.adminApproval, { isAppLocked: async () => false, hasAdminYesVote: async () => true });
  stub(ids.events, {
    record: () => {},
    EVENT_TYPES: {
      PR_VOTE_CAST: 'pr_vote_cast', PR_VOTE_RECEIVED: 'pr_vote_received',
      PR_PROMOTED: 'pr_promoted', PR_MERGED: 'pr_merged',
    },
  });
  stub(ids.appAccess, { sessionCollabGuard: () => (_req, _res, next) => next() });
  stub(ids.topicAttrs, {});
  stub(ids.visuals, { setChecksPending: async () => true, notifyChecksPending() {} });
  stub(ids.prImportSync, {
    rerunChecksForNewHead: async () => {},
    reconcileImportedHead: async () => ({ reconciled: false, reason: 'fork_head' }),
  });
  // Below the bar on every count, so the background merge check that a
  // vote kicks off goes nowhere.
  stub(ids.governance, {
    getGovernance: async () => ({ approverPolicy: 'anyone' }),
    getApproverSet: async () => ({ ids: [] }),
    governedGate: async () => ({
      mergeable: false, thresholdMet: false, lazyArmed: false, windowElapsed: false,
      qualifiedYes: 0, qualifiedNo: 0, activeCount: 3, required: 2,
    }),
  });
  stub(ids.conversation, {
    promptIfContested: async (_pool, session) => {
      prompts.push(session.id);
      return { prompted: false, why: 'not_contested' };
    },
  });

  delete require.cache[ids.subject];
  const subject = require(ids.subject);

  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k]; else delete require.cache[id];
    }
  };
  return { subject, systemMessages, voteUpdates, voteNotifications, prompts, restore };
}

async function withServer(poolOpts, fn) {
  const pool = votePool(poolOpts);
  const ctx = loadVotes({ pool });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 3, username: 'evan' };
    next();
  });
  app.use(ctx.subject.voteRoutes({ jwtSecret: 's', maxUserPromotedSessions: 3 }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/sessions/7/vote`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    await fn({ ...ctx, pool, base, post });
  } finally {
    server.close();
    ctx.restore();
  }
}

// ── 1. The line, normalised ───────────────────────────────────────────

test('normalizeVoteReason: collapsed, capped, and "no line" when empty', () => {
  const { subject, restore } = loadVotes({ pool: makeRecordingPool([]) });
  try {
    const { normalizeVoteReason, VOTE_REASON_MAX } = subject;
    assert.equal(VOTE_REASON_MAX, 280);
    assert.deepEqual(normalizeVoteReason(undefined), { reason: null });
    assert.deepEqual(normalizeVoteReason(null), { reason: null });
    assert.deepEqual(normalizeVoteReason('   '), { reason: null });
    assert.deepEqual(normalizeVoteReason('  The  new\n colors   clash. '), { reason: 'The new colors clash.' });
    assert.deepEqual(normalizeVoteReason('x'.repeat(280)), { reason: 'x'.repeat(280) });
    assert.deepEqual(normalizeVoteReason('x'.repeat(281)), { error: 'Reason must be 280 characters or fewer' });
    assert.deepEqual(normalizeVoteReason(5), { error: 'Reason must be a string' });
    assert.deepEqual(normalizeVoteReason({ text: 'no' }), { error: 'Reason must be a string' });
  } finally {
    restore();
  }
});

// ── 2. The row ────────────────────────────────────────────────────────

test('recordVote writes the line, and the upsert carries or drops the old one by side', async () => {
  const pool = makeRecordingPool([
    [/INSERT INTO pr_votes/, (params) => [{ id: 1, reason: params[4] }]],
    [/SELECT id, approval_epoch\s+FROM chat_sessions/, [{ id: 41, approval_epoch: 0 }]],
  ]);
  const { subject, restore } = loadVotes({ pool });
  try {
    const r = await subject.recordVote({
      pool, session: { id: 41 }, userId: 8, vote: 'no', headSha: HEAD,
      revisionEnforced: false, reason: 'The new colors clash on mobile.',
    });
    assert.deepEqual(r.rows, [{ id: 1, reason: 'The new colors clash on mobile.' }]);
    // One statement for every proposal, an imported one's included (the
    // proposal machine's bug 5): the row is locked and must still be up for
    // a vote; an epoch is held to only when the revision is enforced.
    const plain = pool.queries.find((q) => /INSERT INTO pr_votes/.test(q.sql));
    assert.match(plain.sql, /FOR UPDATE/);
    assert.match(plain.sql, /status IN \('promoted', 'merging'\)/, 'only a proposal still up for a vote');
    assert.match(plain.sql, /INSERT INTO pr_votes \(session_id, user_id, vote, head_sha, approval_epoch, reason\)/);
    assert.match(plain.sql, /WHEN EXCLUDED\.reason IS NOT NULL THEN EXCLUDED\.reason/, 'a line that arrives replaces the old one');
    assert.match(plain.sql, /WHEN pr_votes\.vote = EXCLUDED\.vote THEN pr_votes\.reason/, 'none arriving keeps it on the same side');
    assert.match(plain.sql, /ELSE NULL END/, 'and drops it on a flip');
    assert.match(plain.sql, /RETURNING id, reason/);
    assert.deepEqual(plain.params, [41, 8, 'no', HEAD, 'The new colors clash on mobile.', null, null, true],
      'no previous vote: a real vote, so the bot is told');

    await subject.recordVote({
      pool, session: { id: 41 }, userId: 8, vote: 'yes', headSha: HEAD, revisionEnforced: true,
    });
    const locked = pool.queries.filter((q) => /INSERT INTO pr_votes/.test(q.sql))[1];
    assert.equal(locked.sql, plain.sql, 'the revision-enforced path is the same locked statement');
    assert.match(locked.sql, /WHEN pr_votes\.vote = EXCLUDED\.vote THEN pr_votes\.reason/);
    assert.deepEqual(locked.params, [41, 8, 'yes', HEAD, null, null, null, true], 'no line: null, never the empty string; no epoch stamp: null');
  } finally {
    restore();
  }
});

// ── 3. The route ──────────────────────────────────────────────────────

test('a No without its line is recorded with reason null and announced', async () => {
  await withServer({}, async (ctx) => {
    const r = await ctx.post({ vote: 'no' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, merged: false });
    assert.equal(ctx.pool.inserted.length, 1);
    assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'no', HEAD, null, null, 'evan', true],
      'no line: null, never the empty string');
    assert.equal(ctx.systemMessages[0].content, 'evan voted no on PR #26: Native iOS look',
      'the row reads without a quote, as a lineless Yes already does');
    assert.deepEqual(ctx.systemMessages[0].metadata, { vote: { sessionId: 7, prNumber: 26, reason: null } });
    assert.deepEqual(ctx.voteUpdates, [{ sessionId: 7, appSlug: 'widget', merged: false }]);
    assert.deepEqual(ctx.prompts, [7], 'a No is the one vote that can make a proposal contested');
  });
  await withServer({}, async (ctx) => {
    const blank = await ctx.post({ vote: 'no', reason: '   ' });
    assert.equal(blank.status, 200, 'whitespace is no line, not a refusal');
    assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'no', HEAD, null, null, 'evan', true]);
  });
  await withServer({}, async (ctx) => {
    const long = await ctx.post({ vote: 'no', reason: 'x'.repeat(281) });
    assert.equal(long.status, 400);
    assert.deepEqual(await long.json(), { error: 'Reason must be 280 characters or fewer' });
    const odd = await ctx.post({ vote: 'yes', reason: 5 });
    assert.equal(odd.status, 400);
    assert.deepEqual(await odd.json(), { error: 'Reason must be a string' });
  });
});

test('a No with its line is recorded, quoted in the thread, and checks whether the proposal is now contested', async () => {
  await withServer({}, async (ctx) => {
    const r = await ctx.post({ vote: 'no', reason: '  The new   colors clash on mobile. ' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, merged: false });
    assert.equal(ctx.pool.inserted.length, 1);
    assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'no', HEAD, 'The new colors clash on mobile.', null, 'evan', true],
      'the line goes in normalised, beside the vote');

    assert.equal(ctx.systemMessages.length, 1);
    const line = ctx.systemMessages[0];
    assert.equal(line.content, 'evan voted no: “The new colors clash on mobile.”',
      'the row is the sentence, in the proposal\'s own thread');
    assert.equal(line.msgType, 'vote');
    assert.deepEqual(line.thread, { type: 'session', ref: 7 });
    assert.deepEqual(line.metadata, { vote: { sessionId: 7, prNumber: 26, reason: 'The new colors clash on mobile.' } });

    assert.deepEqual(ctx.voteUpdates, [{ sessionId: 7, appSlug: 'widget', merged: false }]);
    assert.deepEqual(ctx.voteNotifications, [{ userId: 9, appId: 5, sessionId: 7, voterId: 3, vote: 'no' }],
      'the proposer is told; their notification reads the line off the row');
    assert.deepEqual(ctx.prompts, [7], 'a No is the one vote that can make a proposal contested');
  });
});

test('a Yes needs no line, and without one reads exactly as before', async () => {
  await withServer({}, async (ctx) => {
    const r = await ctx.post({ vote: 'yes' });
    assert.equal(r.status, 200);
    assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'yes', HEAD, null, null, 'evan', true]);
    assert.equal(ctx.systemMessages[0].content, 'evan voted yes on PR #26: Native iOS look');
    assert.deepEqual(ctx.systemMessages[0].metadata, { vote: { sessionId: 7, prNumber: 26, reason: null } });
    assert.deepEqual(ctx.prompts, [], 'a Yes never asks for a conversation');
  });
  await withServer({}, async (ctx) => {
    await ctx.post({ vote: 'yes', reason: 'Love the colors' });
    assert.equal(ctx.systemMessages[0].content, 'evan voted yes: “Love the colors”');
  });
});

test('the same side with new words updates the row and nothing else', async () => {
  await withServer({ prev: [{ vote: 'yes', reason: 'old words', approval_epoch: 2, current_epoch: 2 }] }, async (ctx) => {
    const r = await ctx.post({ vote: 'yes', reason: 'new words' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, merged: false, unchanged: false, reasonUpdated: true });
    assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'yes', HEAD, 'new words', null, 'evan', false],
      'same side with new words: the bot hears nothing new');
    assert.equal(ctx.systemMessages.length, 0, 'the vote did not move: no second announcement');
    assert.equal(ctx.voteNotifications.length, 0, 'and no second ping to the proposer');
    assert.deepEqual(ctx.voteUpdates, [{ sessionId: 7, appSlug: 'widget', merged: false }],
      'one tally push, so the roster re-reads the line');
  });
});

test('a re-cast No that already has its line keeps it; a flip to No without a line stores null', async () => {
  await withServer({ prev: [{ vote: 'no', reason: 'Clash', approval_epoch: 2, current_epoch: 2 }] }, async (ctx) => {
    const r = await ctx.post({ vote: 'no' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, merged: false, unchanged: true });
    assert.equal(ctx.pool.inserted[0].reason, 'Clash', 'the upsert keeps the line');
  });
  await withServer({ prev: [{ vote: 'yes', reason: 'Loved v1', approval_epoch: 2, current_epoch: 2 }] }, async (ctx) => {
    const r = await ctx.post({ vote: 'no' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, merged: false });
    assert.equal(ctx.pool.inserted[0].reason, null, 'the old line argued for the other side');
  });
});

// ── 3b. A No's line, on Homeroom bot's change (#3977) ─────────────────

// The route asks homeroom-bot-dm.js where a No's line goes (its gates are
// tests/homeroom-bot-vote-line-postgres.test.js) and hands it over; here
// that module is a stand-in that says where, and records each hand-off
// with how many vote rows the thread had at that moment.
async function withBotDm({ target = null, handed = { ok: true, queued: true, messageId: 501 } } = {}, fn) {
  const id = require.resolve('../src/services/homeroom-bot-dm');
  const { voteLineFor } = require(id);
  const orig = require.cache[id];
  const asked = [];
  const hands = [];
  // 4 Dec 2026: a No is also said to whoever asked for the change, in the
  // private thread they follow it in (noteVoteAgainst): recorded here.
  const against = [];
  let rowsSoFar = () => 0;
  stub(id, {
    noteApproved: async () => null,
    noteVoteAgainst: async (_pool, args) => {
      against.push({ sessionId: args.sessionId, voter: args.voter.id, reason: args.reason, revising: args.revising });
      return null;
    },
    voteLineFor,
    voteLineTarget: async (_pool, args) => { asked.push(args.sessionId); return target; },
    handVoteLine: async (_pool, args) => {
      hands.push({ userId: args.user.id, line: args.line, target: args.target, rowsBefore: rowsSoFar() });
      return handed;
    },
  });
  try {
    await fn({ asked, hands, against, watch: (ctx) => { rowsSoFar = () => ctx.systemMessages.length; } });
  } finally {
    if (orig) require.cache[id] = orig; else delete require.cache[id];
  }
}
const BOT_TARGET = { app: { id: 5, slug: 'widget', name: 'Widget' }, sessionId: 7, issueNumber: 3 };

test('#3977: a No\'s line on the bot\'s change goes to the bot first, and the vote row leaves it out', async () => {
  await withBotDm({ target: BOT_TARGET }, async (bot) => {
    await withServer({}, async (ctx) => {
      bot.watch(ctx);
      const r = await ctx.post({ vote: 'no', reason: '  Sort the list   by date ' });
      assert.equal(r.status, 200);
      assert.deepEqual(ctx.pool.inserted[0].params, [7, 3, 'no', HEAD, 'Sort the list by date', null, 'evan', true], 'the vote keeps its line');
      assert.deepEqual(bot.asked, [7]);
      assert.deepEqual(bot.hands, [{ userId: 3, line: 'Sort the list by date', target: BOT_TARGET, rowsBefore: 0 }],
        'handed once, as the voter, before the vote row');
      assert.equal(ctx.systemMessages.length, 1);
      assert.equal(ctx.systemMessages[0].content, 'evan voted no on PR #26: Native iOS look',
        'the line is the voter\'s reply just above, so the row does not repeat it');
      assert.deepEqual(ctx.systemMessages[0].metadata, {
        vote: { sessionId: 7, prNumber: 26, reason: null, reasonMessageId: 501 },
      }, 'the row names the reply that carried the reason (#7216)');
      assert.deepEqual(ctx.prompts, [7], 'everything else a No does, as before');
      // 4 Dec 2026: and whoever asked for the change hears of it, once, with
      // the voter's reason and that the bot is looking at it (`revising`).
      assert.deepEqual(bot.against, [{ sessionId: 7, voter: 3, reason: 'Sort the list by date', revising: true }]);
    });
  });
});

test('4 Dec 2026: a vote against is told to the requester with what happens next; a Yes tells nobody', async () => {
  // The bot could not take the line: nothing changes by itself, and the line says so.
  await withBotDm({ target: BOT_TARGET, handed: { ok: false, why: 'something went wrong on my side' } }, async (bot) => {
    await withServer({}, async (ctx) => {
      await ctx.post({ vote: 'no', reason: 'Sort the list by date' });
      assert.deepEqual(bot.against, [{ sessionId: 7, voter: 3, reason: 'Sort the list by date', revising: false }]);
    });
  });
  await withBotDm({ target: BOT_TARGET }, async (bot) => {
    await withServer({}, async (ctx) => {
      const r = await ctx.post({ vote: 'yes' });
      assert.equal(r.status, 200);
      assert.deepEqual(bot.against, [], 'a Yes is no vote against');
    });
  });
  // A stand-in of the module without it (an older build's) costs the vote nothing.
  const votes = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/routes/votes.js'), 'utf8');
  assert.match(votes, /Promise\.resolve\(botDm\.noteVoteAgainst\?\.\(pool, \{/);
});

test('#3977: when the bot cannot take the line, or the change is not its own, the row keeps it', async () => {
  await withBotDm({ target: BOT_TARGET, handed: { ok: false, why: 'something went wrong on my side' } }, async (bot) => {
    await withServer({}, async (ctx) => {
      await ctx.post({ vote: 'no', reason: 'Sort the list by date' });
      assert.equal(bot.hands.length, 1);
      assert.equal(ctx.systemMessages[0].content, 'evan voted no: “Sort the list by date”');
      assert.equal(ctx.systemMessages[0].metadata.vote.reasonMessageId, undefined, 'nothing was handed, so no reply to point at');
    });
  });
  await withBotDm({ target: null }, async (bot) => {
    await withServer({}, async (ctx) => {
      await ctx.post({ vote: 'no', reason: 'Sort the list by date' });
      assert.deepEqual(bot.asked, [7], 'asked where it goes');
      assert.deepEqual(bot.hands, [], 'and it goes nowhere: not the bot\'s change, or past its gates');
      assert.equal(ctx.systemMessages[0].content, 'evan voted no: “Sort the list by date”');
    });
  });
});

test('#3977: a Yes, with or without words, never reaches the bot', async () => {
  await withBotDm({ target: BOT_TARGET }, async (bot) => {
    await withServer({}, async (ctx) => {
      await ctx.post({ vote: 'yes' });
      await ctx.post({ vote: 'yes', reason: 'Love it' });
      assert.deepEqual(bot.asked, [], 'not even asked');
      assert.deepEqual(bot.hands, []);
    });
  });
});

test('#3977: new words on the same No reach the bot once; the same words again do not', async () => {
  const prev = [{ vote: 'no', reason: 'Sort it', approval_epoch: 2, current_epoch: 2 }];
  await withBotDm({ target: BOT_TARGET }, async (bot) => {
    await withServer({ prev }, async (ctx) => {
      const r = await ctx.post({ vote: 'no', reason: 'Sort it by date, newest first' });
      assert.deepEqual(await r.json(), { ok: true, merged: false, unchanged: false, reasonUpdated: true });
      assert.deepEqual(bot.hands.map((h) => h.line), ['Sort it by date, newest first']);
      assert.equal(ctx.systemMessages.length, 0, 'no second vote row, as for any new words');
    });
  });
  await withBotDm({ target: BOT_TARGET }, async (bot) => {
    await withServer({ prev }, async (ctx) => {
      const same = await ctx.post({ vote: 'no', reason: 'Sort it' });
      assert.deepEqual(await same.json(), { ok: true, merged: false, unchanged: true });
      const bare = await ctx.post({ vote: 'no' });
      assert.deepEqual(await bare.json(), { ok: true, merged: false, unchanged: true });
      assert.deepEqual(bot.asked, [], 'a re-cast that moved nothing is never handed again');
      assert.deepEqual(bot.hands, []);
    });
  });
});

// ── 4. The roster ─────────────────────────────────────────────────────

test('the roster carries each counted line and the people whose vote was on an earlier version', async () => {
  const roster = [
    { vote: 'yes', reason: 'Love it', username: 'alice', user_id: 11, current: true },
    { vote: 'no', reason: 'Clash', username: 'carol', user_id: 12, current: true },
    { vote: 'yes', reason: null, username: 'bob', user_id: 13, current: false },
    { vote: 'no', reason: null, username: 'dave', user_id: 14, current: false },
    { vote: 'yes', reason: null, username: 'erin', user_id: 15, current: true },
  ];
  await withServer({ roster }, async (ctx) => {
    const r = await fetch(`${ctx.base}/api/sessions/7/votes`);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), {
      yes: ['alice', 'erin'],
      no: ['carol'],
      reasons: [
        { username: 'alice', vote: 'yes', reason: 'Love it' },
        { username: 'carol', vote: 'no', reason: 'Clash' },
      ],
      earlier: { yes: ['bob'], no: ['dave'] },
    });
    const q = ctx.pool.queries.find((x) => /AS current\s+FROM pr_votes pv/.test(x.sql));
    assert.match(q.sql, /\(pv\.approval_epoch = cs\.approval_epoch\) AS current/,
      'every row is read, with whether it still counts');
    assert.doesNotMatch(q.sql, /WHERE pv\.session_id = \$1\s+AND/, 'not filtered to the current epoch in SQL');
  });
});

// ── 5. The credits ────────────────────────────────────────────────────

test('creditsSentence: built, backed, shaped — and the older wording with nobody to name', () => {
  const { creditsSentence } = require('../src/workflow/rules/merge-credits.ts');
  const all = { author: 'evan', backers: ['alice', 'bob'], shapers: ['carol'] };
  assert.equal(creditsSentence(all), 'Built by evan, backed by alice and bob, shaped by carol.');
  assert.equal(creditsSentence(all, { withAuthor: false }), 'Backed by alice and bob, shaped by carol.',
    'the author is left out of the sentence that goes to the author');
  assert.equal(creditsSentence({ author: 'evan', backers: ['alice'], shapers: [] }), 'Built by evan, backed by alice.');
  assert.equal(creditsSentence({ author: 'evan', backers: [], shapers: [] }), 'Built by evan.');
  assert.equal(creditsSentence({ author: null, backers: ['alice', 'bob', 'carol'], shapers: [] }), 'Backed by alice, bob and carol.');
  assert.equal(creditsSentence({ author: null, backers: [], shapers: ['carol'] }), 'Shaped by carol.');
  assert.equal(creditsSentence({ author: null, backers: [], shapers: [] }), 'Thanks to everyone who voted');
  assert.equal(creditsSentence({ author: null, backers: [], shapers: [] }, { withAuthor: false }), '');
  const many = Array.from({ length: 10 }, (_, i) => `u${i + 1}`);
  assert.equal(creditsSentence({ author: null, backers: many, shapers: [] }),
    'Backed by u1, u2, u3, u4, u5, u6, u7, u8 and 2 more.', 'a sentence, not a roll call');
});

test('mergeCredits: the author, the counted Yes voters, then the objectors with a line and the people in the thread', async () => {
  const pool = makeRecordingPool([
    [/SELECT username FROM users WHERE id = \$1/, [{ username: 'evan' }]],
    [/FROM pr_votes pv/, [
      { username: 'evan', vote: 'yes', reason: null },   // voting for your own is allowed; being thanked for it is odd
      { username: 'alice', vote: 'yes', reason: 'Love it' },
      { username: 'carol', vote: 'no', reason: 'The colors clash on mobile.' },
      { username: 'dave', vote: 'no', reason: null },     // a No without a line shaped nothing
      { username: 'bob', vote: 'yes', reason: null },
    ]],
    [/FROM chat_messages cm/, [{ username: 'frank' }, { username: 'alice' }, { username: 'evan' }]],
  ]);
  const subject = require('../src/workflow/rules/merge-credits.ts');
  const credits = await subject.mergeCredits(pool, { id: 41, app_id: 5, user_id: 7 });
  assert.deepEqual(credits, { author: 'evan', backers: ['alice', 'bob'], shapers: ['carol', 'frank'] },
    'in vote order, nobody named twice');
  const votes = pool.queries.find((q) => /FROM pr_votes pv/.test(q.sql));
  assert.match(votes.sql, /pv\.approval_epoch = cs\.approval_epoch/, 'only the votes that counted at merge');
  const talk = pool.queries.find((q) => /FROM chat_messages cm/.test(q.sql));
  assert.match(talk.sql, /cm\.thread_type = 'session' AND cm\.thread_ref = \$2/, 'the proposal\'s own thread');
  assert.match(talk.sql, /cm\.msg_type = 'message'/, 'a word from a person, not a vote row or a notice');
  assert.deepEqual(talk.params, [5, 41, null], 'no bound unless one is asked for');
  // The merge-followups machine names them when the change goes live, which
  // can be well after the merge: only those who spoke before it count.
  const bounded = makeRecordingPool([]);
  await subject.mergeCredits(bounded, { id: 41, app_id: 5, user_id: null }, { before: '2026-10-07T12:00:00.000Z' });
  const boundedTalk = bounded.queries.find((q) => /FROM chat_messages cm/.test(q.sql));
  assert.match(boundedTalk.sql, /cm\.created_at <= \$3::timestamptz/);
  assert.deepEqual(boundedTalk.params, [5, 41, '2026-10-07T12:00:00.000Z']);

  const nobody = makeRecordingPool([]);
  assert.deepEqual(await subject.mergeCredits(nobody, { id: 41, app_id: 5, user_id: null }),
    { author: null, backers: [], shapers: [] });
});

// ── 6. The issue side (#2603) ─────────────────────────────────────────
//
// A governance proposal is a proposal, so its votes carry the same line:
// required on a No, optional on a Yes, the same 280-character cap and the
// same normaliser — reused from routes/votes.js rather than restated in
// routes/issues.js. What differs is the toggle: an issue vote re-cast on the
// same side RETRACTS, so there is no same-side upsert to carry a line
// across, and the line must not be demanded of somebody taking a vote back.

function makeIssuePool(handlers) {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql: String(sql), params });
    for (const [re, rows] of handlers) {
      if (re.test(String(sql))) {
        const out = typeof rows === 'function' ? rows(params) : rows;
        return { rows: out, rowCount: out.length };
      }
    }
    return { rows: [], rowCount: 0 };
  };
  return {
    calls,
    query,
    async connect() { return { query, release() {} }; },
    issued(re) { return calls.find((c) => re.test(c.sql)); },
  };
}

// A request (kind 'general'): the route records its vote itself. A
// governance proposal's vote goes to the governance machine, which applies
// the same rules (tests/workflow-governance-routes-postgres.test.js).
const GOV_ROW = (over) => ({
  id: 61, app_id: 9, app_slug: 'cool-app', kind: 'general', status: 'open',
  created_by: 42, title: 'Dark mode resets',
  payload: {},
  ...over,
});

function loadIssueVotes(pool) {
  const realActiveUsers = require('../src/services/active-users');
  const realWs = require('../src/services/ws');
  const ids = {
    pool: require.resolve('../src/db/pool'),
    ws: require.resolve('../src/services/ws'),
    appAccess: require.resolve('../src/services/app-access'),
    activeUsers: require.resolve('../src/services/active-users'),
    adminApproval: require.resolve('../src/services/admin-approval'),
    events: require.resolve('../src/services/events'),
    subject: require.resolve('../src/routes/issues'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];

  const systemMessages = [];
  const eventCalls = [];
  stub(ids.pool, { getPool: () => pool });
  stub(ids.ws, {
    ...realWs,
    sendSystemMessage: async (_pool, appId, content, msgType, metadata, thread) => {
      systemMessages.push({ appId, content, msgType, metadata, thread });
    },
    pushIssueUpdate() {},
    pushAppUpdate() {},
  });
  stub(ids.appAccess, {
    ACCESS_COLUMNS: '*',
    issueCollabGuard: () => (_req, _res, next) => next(),
    getAppForUser: async () => ({ id: 9, slug: 'cool-app' }),
  });
  stub(ids.activeUsers, {
    ...realActiveUsers,
    getActiveUserStats: async () => ({ active: 3, majority: 2 }),
  });
  stub(ids.adminApproval, { isAppLocked: async () => false });
  stub(ids.events, {
    EVENT_TYPES: { ISSUE_VOTE_CAST: 'issue_vote_cast' },
    record: (_pool, event) => { eventCalls.push(event); },
  });

  delete require.cache[ids.subject];
  const router = require(ids.subject).issueRoutes({ databaseUrl: 'postgres://test', jwtSecret: 's' });
  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k]; else delete require.cache[id];
    }
    delete require.cache[ids.subject];
  };
  return { router, systemMessages, eventCalls, restore };
}

function issueRouteHandler(router, routePath, method = 'post') {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack[layer.route.stack.length - 1].handle;
    }
  }
  throw new Error(`${method} ${routePath} not found`);
}

function issueRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

// `existing` is the voter's current row, if any.
async function castIssueVote(body, { existing = [], row, method = 'post' } = {}) {
  const pool = makeIssuePool([
    [/FROM issues i JOIN apps a ON a\.id = i\.app_id/, [GOV_ROW(row)]],
    [/SELECT vote, reason FROM issue_votes WHERE issue_id/, existing],
    [/INSERT INTO issue_votes/, [{ id: 91 }]],
    [/DELETE FROM issue_votes/, []],
    [/UPDATE issue_votes SET reason/, []],
  ]);
  const ctx = loadIssueVotes(pool);
  try {
    const res = issueRes();
    await issueRouteHandler(ctx.router, '/api/issues/:id/vote', method)(
      { params: { id: '61' }, user: { id: 3, username: 'evan' }, body }, res
    );
    return { ...ctx, pool, res };
  } finally {
    ctx.restore();
  }
}

test('issue vote: a No without a line is recorded with reason null', async () => {
  const { res, pool, systemMessages } = await castIssueVote({ vote: 'down' });
  assert.equal(res.statusCode, 200);
  const insert = pool.issued(/INSERT INTO issue_votes/);
  assert.ok(insert, 'the row is written');
  assert.deepEqual(insert.params, [61, 3, 'down', null], 'no line stored as null');
  assert.equal(systemMessages[0].content, 'evan voted no on issue: "Dark mode resets"',
    'the thread reads without a quote, as for a lineless up vote');
});

test('issue vote: a No with a line is recorded, and the proposal\'s thread quotes it', async () => {
  const { res, pool, systemMessages } = await castIssueVote({
    vote: 'down', reason: '  This  one\n is still broken. ',
  });
  assert.equal(res.statusCode, 200);
  const insert = pool.issued(/INSERT INTO issue_votes/);
  assert.match(insert.sql, /INSERT INTO issue_votes \(issue_id, user_id, vote, reason\)/);
  assert.match(insert.sql, /SET vote = EXCLUDED\.vote, reason = EXCLUDED\.reason/,
    'a flip replaces the line: the old sentence argued for the other side');
  assert.deepEqual(insert.params, [61, 3, 'down', 'This one is still broken.'],
    'normalised by votes.js\'s normaliser, whitespace and all');
  assert.equal(systemMessages[0].content,
    'evan voted no on issue: "Dark mode resets": “This one is still broken.”');
  assert.deepEqual(systemMessages[0].thread, { type: 'governance', ref: 61 });
});

test('issue vote: a Yes needs no line, emits a durable action, and the thread reads as before', async () => {
  const { res, pool, systemMessages, eventCalls } = await castIssueVote({ vote: 'up' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(pool.issued(/INSERT INTO issue_votes/).params, [61, 3, 'up', null],
    'no line: null, never the empty string');
  assert.equal(systemMessages[0].content, 'evan voted yes on issue: "Dark mode resets"');
  assert.deepEqual(eventCalls, [{
    type: 'issue_vote_cast', userId: 3, appId: 9,
    metadata: { vote: 'up', issueId: 61, issueVoteId: 91 },
  }], 'a later flip or retraction cannot erase the day this vote was cast');
});

test('issue vote: a Yes may carry a line, and then the thread quotes that too', async () => {
  const { systemMessages, pool } = await castIssueVote({ vote: 'up', reason: 'Fixed weeks ago.' });
  assert.deepEqual(pool.issued(/INSERT INTO issue_votes/).params, [61, 3, 'up', 'Fixed weeks ago.']);
  assert.match(systemMessages[0].content, /“Fixed weeks ago\.”$/);
});

test('issue vote: a paragraph is refused by the shared cap, and nothing is written', async () => {
  const { res, pool } = await castIssueVote({ vote: 'up', reason: 'x'.repeat(281) });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'Reason must be 280 characters or fewer');
  assert.equal(pool.issued(/INSERT INTO issue_votes/), undefined);
  const { res: wrongType } = await castIssueVote({ vote: 'up', reason: 5 });
  assert.equal(wrongType.statusCode, 400);
  assert.equal(wrongType.body.error, 'Reason must be a string');
});

test('issue vote: an older tab re-casting the same side still RETRACTS, and is never asked for a line', async () => {
  const { res, pool, eventCalls } = await castIssueVote({ vote: 'down' }, { existing: [{ vote: 'down' }] });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, toggled: true });
  assert.ok(pool.issued(/DELETE FROM issue_votes/), 'the vote is taken back');
  assert.equal(pool.issued(/INSERT INTO issue_votes/), undefined);
  assert.deepEqual(eventCalls, [], 'taking a vote back does not fabricate another cast');
});

// 25 Dec 2026: the shape a change's vote has. The same side again changes
// nothing (or replaces its line), so a vote can be sent twice, and a DELETE
// is what takes one back.
test('issue vote: yes and no are the change\'s own words, and sending one twice is safe', async () => {
  const cast = await castIssueVote({ vote: 'no', reason: 'Not yet.' });
  assert.equal(cast.res.statusCode, 200);
  assert.deepEqual(cast.pool.issued(/INSERT INTO issue_votes/).params, [61, 3, 'down', 'Not yet.'], 'stored as it always was');
  assert.equal(cast.systemMessages[0].content, 'evan voted no on issue: "Dark mode resets": “Not yet.”');

  const again = await castIssueVote({ vote: 'no', reason: 'Not yet.' }, { existing: [{ vote: 'down', reason: 'Not yet.' }] });
  assert.deepEqual(again.res.body, { ok: true, unchanged: true });
  assert.equal(again.pool.issued(/INSERT INTO|DELETE FROM|UPDATE issue_votes/), undefined, 'nothing is written');
  assert.deepEqual([again.systemMessages, again.eventCalls], [[], []], 'and nothing is announced again');

  const reworded = await castIssueVote({ vote: 'no', reason: 'We still use it.' }, { existing: [{ vote: 'down', reason: 'Not yet.' }] });
  assert.deepEqual(reworded.res.body, { ok: true, unchanged: false, reasonUpdated: true });
  assert.deepEqual(reworded.pool.issued(/UPDATE issue_votes SET reason/).params, [61, 3, 'We still use it.']);
  assert.deepEqual(reworded.systemMessages, []);
});

test('issue vote: DELETE takes the vote back, once', async () => {
  const back = await castIssueVote({}, { method: 'delete', existing: [{ vote: 'up', reason: null }] });
  assert.equal(back.res.statusCode, 200);
  assert.deepEqual(back.res.body, { ok: true, retracted: true, vote: 'yes' });
  assert.ok(back.pool.issued(/DELETE FROM issue_votes/));
  const none = await castIssueVote({}, { method: 'delete' });
  assert.deepEqual(none.res.body, { ok: true, unchanged: true }, 'none to take back is an answer, not an error');
  const ended = await castIssueVote({}, { method: 'delete', existing: [{ vote: 'up' }], row: { status: 'closed' } });
  assert.deepEqual([ended.res.statusCode, ended.res.body.code], [409, 'vote_locked'], 'an ended vote stays as it is');
});

// #3410: the state check is about the vote, never about the issue's
// existence. An OPEN row takes the vote; a settled one answers 409 "Issue
// is not open" — the one message that says the decision was already made —
// and never "Issue not found", which is the 404 a missing row gets.
test('issue vote: an open issue accepts the vote, and a settled one says it is not open', async () => {
  const { res: open, pool } = await castIssueVote({ vote: 'up' });
  assert.equal(open.statusCode, 200, 'the vote the card offered is the vote the route takes');
  assert.ok(pool.issued(/INSERT INTO issue_votes/), 'recorded on the open row');

  const { res: settled, pool: settledPool } = await castIssueVote(
    { vote: 'up' }, { row: { status: 'closed' } }
  );
  assert.equal(settled.statusCode, 409);
  assert.equal(settled.body.error, 'Issue is not open');
  assert.equal(settled.body.code, 'not_up_for_vote', 'so the client closes the vote, as a change\'s (#6101)');
  assert.equal(settledPool.issued(/INSERT INTO issue_votes/), undefined, 'nothing recorded');
  assert.notEqual(settled.body.error, 'Issue not found', 'the issue exists; it is settled');
});

test('governance roster: up/down become yes/no, and every line is listed with its voter', async () => {
  const pool = makeIssuePool([
    [/FROM issue_votes iv/, [
      { vote: 'up', reason: null, username: 'alice' },
      { vote: 'down', reason: 'It still happens on my phone.', username: 'carol' },
      { vote: 'up', reason: 'Fixed weeks ago.', username: 'bob' },
    ]],
  ]);
  const ctx = loadIssueVotes(pool);
  try {
    const res = issueRes();
    await issueRouteHandler(ctx.router, '/api/apps/:slug/governance/:id/votes', 'get')(
      { params: { slug: 'cool-app', id: '61' }, user: { id: 3, username: 'evan' }, query: {} }, res
    );
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.yes, ['alice', 'bob']);
    assert.deepEqual(res.body.no, ['carol']);
    assert.deepEqual(res.body.reasons, [
      { username: 'carol', vote: 'no', reason: 'It still happens on my phone.' },
      { username: 'bob', vote: 'yes', reason: 'Fixed weeks ago.' },
    ], 'in vote order, and only the votes that left a line');
    const q = pool.issued(/FROM issue_votes iv/);
    assert.match(q.sql, /JOIN issues i ON i\.id = iv\.issue_id/);
    assert.match(q.sql, /WHERE iv\.issue_id = \$1 AND i\.app_id = \$2/, 'scoped to the app the slug gated');
    assert.deepEqual(q.params, [61, 9]);
  } finally {
    ctx.restore();
  }
});

// ── 7. The line on screen (#2603) ─────────────────────────────────────

test('a governance topic renders the roster under its words, and nothing when there is none', () => {
  const { renderComponent } = require('./lib/render-tsx');
  const HEAD_TSX = 'frontend/src/features/dev-board/topic/topic-head.tsx';
  const body = (roster) => ({ note: 'Obsolete since the theme rework.', roster });
  const html = renderComponent(HEAD_TSX, 'TopicBodySections', {
    body: body({
      phase: 'ready',
      yes: { label: 'Yes (1)', names: '@alice' },
      no: { label: 'No (1)', names: '@carol' },
      reasons: [{ who: '@carol', vote: 'no', text: 'It still happens on my phone.' }],
    }),
  });
  assert.match(html, /class="dev-ledger-review-line dev-topic-roster"/, 'the review line, outside the ledger');
  assert.match(html, /class="dev-ledger-yes">Yes \(1\):<\/span> @alice /);
  assert.match(html, /class="dev-ledger-reason" data-vote="no">@carol: “It still happens on my phone\.”<\/span>/,
    'the same markup a change\'s Review row draws — the reasons are not a second design');

  // Nobody has voted (or the fetch failed): the roster stands down, and it
  // must not be what holds the About sheet open.
  const hidden = renderComponent(HEAD_TSX, 'TopicBodySections', { body: body({ phase: 'hidden' }) });
  assert.doesNotMatch(hidden, /dev-topic-roster/);
  assert.match(hidden, /Obsolete since the theme rework\./, 'the words are still there');
  const empty = renderComponent(HEAD_TSX, 'TopicBodySections', { body: { note: null, roster: { phase: 'hidden' } } });
  assert.doesNotMatch(empty, /dev-topic-sheet dev-topic-about/, 'no sheet with nothing to put in it');
});

test('a side nobody has taken is left out, not drawn as a bare dash (QA 2026-09-24)', () => {
  // "Waiting for votes. Yes (0): — No (0): —" read as a glitch. The loaders
  // send an empty string for an empty side and the line leaves it out.
  const { renderComponent } = require('./lib/render-tsx');
  const HEAD_TSX = 'frontend/src/features/dev-board/topic/topic-head.tsx';
  const draw = (roster) => renderComponent(HEAD_TSX, 'TopicBodySections', { body: { note: 'x', roster } });
  const nobody = draw({ phase: 'ready', yes: { label: 'Yes (0)', names: '' }, no: { label: 'No (0✓)', names: '' } });
  assert.match(nobody, /class="dev-ledger-lead dev-ledger-lead-vote">Waiting for votes\.<\/span>/, 'the lead is the whole line');
  assert.doesNotMatch(nobody, /dev-ledger-yes|dev-ledger-no|—|\(0/, 'no empty side, no dash, no zero count');
  const oneSide = draw({ phase: 'ready', yes: { label: 'Yes (2)', names: '@alice, @bob' }, no: { label: 'No (0)', names: '' } });
  assert.match(oneSide, /class="dev-ledger-yes">Yes \(2\):<\/span> @alice, @bob/);
  assert.doesNotMatch(oneSide, /dev-ledger-no|—/, 'the empty No side is left out');
  const both = draw({ phase: 'ready', yes: { label: 'Yes (1)', names: '@alice' }, no: { label: 'No (1)', names: '@carol' } });
  assert.match(both, /@alice · <span class="dev-ledger-no">No \(1\):<\/span> @carol/, 'two sides are separated');
  // The loaders' side of it.
  const fs = require('node:fs');
  const path = require('node:path');
  const view = fs.readFileSync(path.join(__dirname, '..', 'public/js/app-view.js'), 'utf8');
  for (const fn of ['async _loadVoteRoster(', 'async _loadGovVoteRoster(']) {
    const at = view.indexOf(fn);
    const body = view.slice(at, view.indexOf('\n  },\n', at));
    assert.doesNotMatch(body, /'—'/, `${fn} sends no placeholder dash`);
  }
});

test('the browser sends the line, and re-reads the roster once the vote lands', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const view = fs.readFileSync(path.join(__dirname, '..', 'public/js/app-view.js'), 'utf8');
  const at = view.indexOf('  async _castOn(what, vote, expectedEpoch = null, opts = null) {');
  assert.ok(at > -1, 'the one cast takes an options bag');
  const fn = view.slice(at, view.indexOf('\n  },\n', at));
  assert.match(fn, /reason = await AppView\._awaitVoteReason\(vote, opts\);/,
    '#6987: one resolver, bounded so a box that never opens cannot strand the vote');
  assert.match(fn, /const body = \{ vote, [^\n]*\.\.\.\(reason \? \{ reason \} : \{\}\) \};/);
  assert.match(fn, /PlatformUI\.toast\(PlatformI18n\.errorText\(data\) \|\|/,
    'a refused vote says so in the server\'s words');
  assert.doesNotMatch(fn, /reason_required/, 'no No-specific refusal is read any more');
  assert.match(view, /_voteAnswered\(what, data, rows\) \{\s+if \(what\.on === 'decision'\) \{\s+(?:\/\/[^\n]*\s+)*AppView\._invalidateGovVoteRoster\(what\.id\);/);
  // The roster is the governance twin of _loadVoteRoster, with the same
  // re-entry guard — publishing repaints, and a paint calls the loader. A
  // fresh read asked for meanwhile is queued behind it (#4177), not run.
  assert.match(view, /if \(AppView\._govVoteRosterInFlight\.has\(issueId\)\) \{\s*if \(fresh\) AppView\._govVoteRosterStale\.add\(Number\(issueId\)\);\s*return;\s*\}/);
  assert.match(view, /`\/api\/apps\/\$\{slug\}\/governance\/\$\{issueId\}\/votes\$\{AppView\._demoQS\(\)\}`/);
  assert.match(view, /if \(t\.kind === 'gov'\) AppView\._loadGovVoteRoster\(item\.id\);/);
  assert.match(view, /roster: AppView\._govVoteRoster\[item\.id\] \|\| \{ phase: 'loading' \},/);
});
