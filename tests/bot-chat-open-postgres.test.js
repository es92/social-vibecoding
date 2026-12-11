'use strict';

// OPENING THE CHAT WITH HOMEROOM BOT READS IT WITHOUT A LOCK (11 Dec 2026),
// against the full PostgreSQL schema.
//
// Every page that draws the chat with Homeroom bot asks which chat it is as
// it opens (POST /api/conversations/homeroom-bot, routes/conversations.js).
// The answer came from ensureAdmittedDirect: a pooled client for a
// transaction, the pair's advisory lock and a row lock on the person's
// membership, the lock every message sent in that chat holds while it is
// written. The chat beside the list waited for that answer, so a page open
// queued behind whatever held the lock (the owner saw the column white on
// production). services/conversations.js findAdmittedDirect reads a chat that
// already stands without any of that, and answers exactly where
// ensureAdmittedDirect would change nothing; everywhere else it answers null
// and the route makes or reopens the chat under the lock as before.
//
// Skips when no database is reachable, unless TEST_DATABASE_URL is set.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const conversations = require('../src/services/conversations');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

test('the chat with the bot is found without a lock where it already stands, and only there', { timeout: 120000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check');
    return;
  }
  const name = `bot_chat_open_${crypto.randomBytes(6).toString('hex')}`;
  // The whole schema, copied from a template (tests/lib/schema-db.js).
  await require('./lib/schema-db').create(admin, name);
  const url = new URL(DSN); url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 6 });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });

  const { rows: [bot] } = await pool.query("INSERT INTO users (username, password, is_synthetic) VALUES ('homeroom_bot', 'x', TRUE) RETURNING id");
  const person = async (username) => (await pool.query('INSERT INTO users (username, password) VALUES ($1, $2) RETURNING id', [username, 'x'])).rows[0];
  const ada = await person('ada');
  const find = (user) => conversations.findAdmittedDirect(pool, bot.id, user.id);
  const ensure = (user) => conversations.ensureAdmittedDirect(pool, bot.id, user.id);

  await t.test('none yet: it is made under the lock, then found as it stands', async () => {
    assert.equal(await find(ada), null, 'nothing to find before the first open');
    const made = await ensure(ada);
    assert.ok(made?.conversationId);
    const found = await find(ada);
    assert.deepEqual(found, { conversationId: made.conversationId, created: false, memberIds: [bot.id, ada.id] });
    assert.deepEqual(await ensure(ada), found, 'the same answer the locked open gives');
  });

  await t.test('found at once while a message in the chat holds the pair\'s lock and the person\'s row', async () => {
    const { conversationId } = await find(ada);
    const [low, high] = bot.id < ada.id ? [bot.id, ada.id] : [ada.id, bot.id];
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      // What every message sent there takes first (conversations.js lockInteractionMembership).
      await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`conversation-direct:${low}:${high}`]);
      await holder.query('SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 FOR UPDATE', [conversationId, ada.id]);
      const started = Date.now();
      const found = await find(ada);
      assert.equal(found?.conversationId, conversationId);
      assert.ok(Date.now() - started < 1000, `answered without waiting for the lock (${Date.now() - started}ms)`);
      // The locked open waits for it, as the page open used to.
      let locked = false;
      const waiting = ensure(ada).then((opened) => { locked = true; return opened; });
      // fixed wait: that the locked open is still waiting is measured over this window
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(locked, false, 'the locked open queues behind the message');
      await holder.query('COMMIT');
      assert.equal((await waiting).conversationId, conversationId);
    } finally {
      holder.release();
    }
  });

  await t.test('anything ensureAdmittedDirect would change or refuse is left to it', async () => {
    const { conversationId } = await find(ada);
    // The person left: the locked open keeps them out (they opted out).
    await pool.query("UPDATE conversation_members SET status = 'left' WHERE conversation_id = $1 AND user_id = $2", [conversationId, ada.id]);
    assert.equal(await find(ada), null, 'a person who left is not found');
    assert.equal(await ensure(ada), null, 'and the locked open keeps them out');
    await pool.query("UPDATE conversation_members SET status = 'member' WHERE conversation_id = $1 AND user_id = $2", [conversationId, ada.id]);
    // The bot's own row, or the chat itself, not as they should be: reopened under the lock.
    await pool.query("UPDATE conversation_members SET status = 'left' WHERE conversation_id = $1 AND user_id = $2", [conversationId, bot.id]);
    assert.equal(await find(ada), null, 'the bot not a member: not found');
    assert.equal((await ensure(ada)).conversationId, conversationId, 'the locked open brings it back');
    assert.equal((await find(ada))?.conversationId, conversationId);
    await pool.query("UPDATE conversations SET status = 'archived' WHERE id = $1", [conversationId]);
    assert.equal(await find(ada), null, 'an archived chat: not found');
    assert.equal((await ensure(ada)).conversationId, conversationId, 'the locked open makes it active again');
    assert.equal((await find(ada))?.conversationId, conversationId);
    // A block either way: neither answers.
    await pool.query('INSERT INTO user_blocks (blocker_id, blocked_user_id) VALUES ($1, $2)', [ada.id, bot.id]);
    assert.equal(await find(ada), null, 'a block: not found');
    assert.equal(await ensure(ada), null, 'nor opened');
    await pool.query('DELETE FROM user_blocks');
    assert.equal((await find(ada))?.conversationId, conversationId);
    // Another person's chat is theirs.
    const bob = await person('bob');
    assert.equal(await find(bob), null, 'another person has none yet');
    assert.notEqual((await ensure(bob)).conversationId, conversationId);
  });

  await t.test('the route asks it first, and makes the chat under the lock only when it is not found', () => {
    const route = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'conversations.js'), 'utf8');
    assert.match(route, /const opened = await conversations\.findAdmittedDirect\(pool, bot\.id, req\.user\.id\)\n\s+\|\| await conversations\.ensureAdmittedDirect\(pool, bot\.id, req\.user\.id\);/);
  });
});
