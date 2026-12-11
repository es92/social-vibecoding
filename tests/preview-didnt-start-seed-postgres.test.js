'use strict';

// The staging fixture behind the before & after shots of 11 Dec 2026's
// change (src/db/migrate.js seedStagingPreviewDidntStart), against the REAL
// schema in a throwaway PostgreSQL database: a person's change on Homeroom's
// own project whose preview never started, so none of its tests ran. Pinned
// here: it writes nothing outside staging; a second boot adds nothing; the
// server stores it as the page the owner saw did (Checking, its tests
// failing, the change and its request alike); and its page's Testing card
// says the preview did not start, with the preview's own error, which the
// status card leaves to the layer (tests/failed-checks-words.test.js).
// Skipped when no server is reachable, and required when TEST_DATABASE_URL
// is set, the same contract as the other *-postgres suites.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client, Pool } = require('pg');

const { seedStagingPreviewDidntStart } = require('../src/db/migrate');
const workState = require('../src/services/work-state');
const { previewDisplayState } = require('../src/services/staging');
globalThis.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
const AppView = require('../public/js/app-view.js');

const DSN = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const SESSION_ID = 999_999_986;
const NUMBER = 900092;

const savedEnvironment = process.env.USERNODE_ENV;
test.after(() => {
  if (savedEnvironment === undefined) delete process.env.USERNODE_ENV;
  else process.env.USERNODE_ENV = savedEnvironment;
});

test('the preview-didn\'t-start fixture never writes outside staging', async () => {
  process.env.USERNODE_ENV = 'production';
  await seedStagingPreviewDidntStart({ query() { assert.fail('must not seed production'); } });
});

test('a staging preview holds a change whose preview never started, stored as Checking with its tests failing (PostgreSQL)', async (t) => {
  const root = new Client({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await root.connect(); }
  catch (err) {
    await root.end().catch(() => {});
    if (process.env.TEST_DATABASE_URL) throw err;
    return t.skip(`Local test database unavailable: ${err.code}`);
  }
  const database = `preview_didnt_start_${crypto.randomBytes(6).toString('hex')}`;
  let pool;
  try {
    await require('./lib/schema-db').create(root, database);
    const url = new URL(DSN); url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.toString() });
    pool.on('error', () => {});
    const owner = (await pool.query(
      `INSERT INTO users (username, password) VALUES ('staging-demo-owner', 'staging-demo-not-a-login') RETURNING id`
    )).rows[0];
    await pool.query(
      `INSERT INTO apps (name, slug, status, view_visibility, created_by, self_hosted)
       VALUES ('Homeroom', 'usernode-2d5619', 'running', 'public', $1, TRUE)`,
      [owner.id]
    );

    process.env.USERNODE_ENV = 'staging';
    await seedStagingPreviewDidntStart(pool);
    await seedStagingPreviewDidntStart(pool);
    const counts = (await pool.query(
      `SELECT (SELECT COUNT(*) FROM chat_sessions WHERE id = $1)::int AS sessions,
              (SELECT COUNT(*) FROM requests WHERE number = $2)::int AS requests,
              (SELECT COUNT(*) FROM users WHERE username = 'staging-demo-preview-author')::int AS authors`,
      [SESSION_ID, NUMBER]
    )).rows[0];
    assert.deepEqual(counts, { sessions: 1, requests: 1, authors: 1 }, 'a second boot adds nothing');

    const row = (await pool.query('SELECT * FROM chat_sessions WHERE id = $1', [SESSION_ID])).rows[0];
    assert.equal(row.status, 'promoted');
    assert.deepEqual(row.linked_issues, [NUMBER]);
    assert.match(row.pr_title, /^Staging demo/);
    assert.match(row.check_error_detail, /obviously fake/);
    assert.ok(!/^[0-9a-f]{40}$/.test(row.reviewed_head_sha), 'no real head, so the preview machine never builds it');

    // What the server stores for it, as for any change whose preview failed.
    await workState.refresh(pool, [{ sessionId: SESSION_ID }]);
    const stored = (await pool.query(
      `SELECT item_kind, item_ref, stage, line FROM work_states
        WHERE (item_kind = 'change' AND item_ref = $1) OR (item_kind = 'request' AND item_ref = $2)
        ORDER BY item_kind`,
      [SESSION_ID, NUMBER]
    )).rows;
    assert.deepEqual(stored.map((r) => [r.item_kind, r.stage, r.line && r.line.code]), [
      ['change', 'checking', 'checks_failing'],
      ['request', 'checking', 'checks_failing'],
    ]);

    // Its page's Testing card: the preview did not start, and why.
    const item = { ...row, ...previewDisplayState(row) };
    assert.equal(item.preview_state, 'failed');
    const testing = AppView._changeTestingView(item);
    assert.equal(testing.failure, 'preview');
    assert.equal(testing.tone, 'bad');
    assert.deepEqual(testing.note, [row.check_error_detail]);
  } finally {
    await pool?.end().catch(() => {});
    await root.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`).catch(() => {});
    await root.end().catch(() => {});
  }
});
