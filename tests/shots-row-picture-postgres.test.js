'use strict';
require('./lib/media-store').useMemoryMedia(require('node:test'));

// ONE ROW PICTURE PER CHANGE against the REAL schema in a throwaway
// PostgreSQL database: the staging fixture (src/db/migrate.js
// seedStagingRowPictures) seeds two changes with verified shots and has the
// row copy made; the copy is stored as one more size of the after screen,
// served at ?size=row by the shots route, listed by the shots view, and read
// by both lists: the Workshop's rows (AppView._briefPicture) and the Homeroom
// bot tab (services/ai-work.js THREADS_SQL). The background pass then finds
// nothing left to do, and makes a copy for a change verified before it
// existed. Skipped when no server is reachable, and required when
// TEST_DATABASE_URL is set, the same contract as the other *-postgres suites.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client, Pool } = require('pg');

const { seedStagingRowPictures } = require('../src/db/migrate');
const rowPicture = require('../src/services/shots-row-picture');
const shotsView = require('../src/services/shots-view');
const media = require('../src/services/media-store');
globalThis.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
const AppView = require('../public/js/app-view.js');

const DSN = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const PENCIL = 999_999_950;
const CHIPS = 999_999_951;

const savedEnvironment = process.env.USERNODE_ENV;
test.after(() => {
  if (savedEnvironment === undefined) delete process.env.USERNODE_ENV;
  else process.env.USERNODE_ENV = savedEnvironment;
});

test('the row pictures fixture never writes outside staging', async () => {
  process.env.USERNODE_ENV = 'production';
  await seedStagingRowPictures({ query() { assert.fail('must not seed production'); } });
});

test('one row picture per change, made once and read by both lists (PostgreSQL)', { timeout: 60000 }, async (t) => {
  const root = new Client({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await root.connect(); }
  catch (err) {
    await root.end().catch(() => {});
    if (process.env.TEST_DATABASE_URL) throw err;
    return t.skip(`Local test database unavailable: ${err.code}`);
  }
  const database = `row_pictures_${crypto.randomBytes(6).toString('hex')}`;
  let pool;
  let server;
  try {
    await root.query(`CREATE DATABASE ${database}`);
    const url = new URL(DSN); url.pathname = `/${database}`;
    pool = new Pool({ connectionString: url.toString() });
    pool.on('error', () => {});
    await pool.query(fs.readFileSync(path.join(__dirname, '../src/db/schema.sql'), 'utf8'));
    const member = (await pool.query(
      `INSERT INTO users (username, password) VALUES ('usernode-capture', 'x') RETURNING id, username`
    )).rows[0];

    process.env.USERNODE_ENV = 'staging';
    await seedStagingRowPictures(pool);
    await seedStagingRowPictures(pool);
    const { rows: counts } = await pool.query(
      `SELECT s.id, COUNT(a.*)::int AS files, COUNT(a.row_object_key)::int AS rows
         FROM chat_sessions s JOIN shot_runs r ON r.session_id = s.id JOIN shot_artifacts a ON a.run_id = r.id
        WHERE s.id = ANY($1::int[]) GROUP BY s.id ORDER BY s.id`, [[PENCIL, CHIPS]]);
    assert.deepEqual(counts, [{ id: PENCIL, files: 4, rows: 2 }, { id: CHIPS, files: 4, rows: 2 }],
      'before and after, light and dark; the after screen\'s light and dark copies; a second boot adds nothing');

    const { rows: [pencil] } = await pool.query(
      `SELECT a.* FROM shot_artifacts a JOIN shot_runs r ON r.id = a.run_id
        WHERE r.session_id = $1 AND a.side = 'head' AND a.theme = 'light'`, [PENCIL]);
    assert.deepEqual([pencil.row_width, pencil.row_height], [192, 120]);
    assert.equal(pencil.row_content_type, 'image/webp');
    assert.deepEqual(pencil.row_rect, { x: 371, y: 107, w: 200, h: 125 },
      'the 38 px pencil, padded to 200 x 125 around it: not the whole page, nor the line lower down');
    const { rows: [chips] } = await pool.query(
      `SELECT a.row_rect FROM shot_artifacts a JOIN shot_runs r ON r.id = a.run_id
        WHERE r.session_id = $1 AND a.side = 'head' AND a.theme = 'light'`, [CHIPS]);
    assert.deepEqual(chips.row_rect, { x: 218, y: 0, w: 416, h: 260 });

    // Nothing left for the pass; the copy is in storage.
    assert.deepEqual(await rowPicture.sweep(pool), { looked: 0, made: 0, failed: 0 });
    const store = media.getStore();
    const bytes = await media.bytes(store, pencil, { key: 'row_object_key' });
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), pencil.row_sha256);
    assert.equal((await media.sweep(pool, store)).removed, 0, 'the row copy is a referenced object');

    // The shots route serves it at ?size=row, to a member who may see the change.
    t.mock.method(require('../src/db/pool'), 'getPool', () => pool);
    const express = require('express');
    const app = express();
    app.use((req, _res, next) => { req.user = { id: member.id, username: member.username }; next(); });
    app.use(require('../src/routes/shots').shotsRoutes({ shots: { present: true } }, { store }));
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const served = await fetch(`${base}/api/apps/staging-demo-row-pictures/proposals/${PENCIL}/shots/${pencil.id}?size=row`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/webp');
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), bytes);
    const whole = await fetch(`${base}/api/apps/staging-demo-row-pictures/proposals/${PENCIL}/shots/${pencil.id}`);
    assert.equal(whole.headers.get('content-type'), 'image/png', 'the still itself is unchanged');

    // The Workshop's rows: the shots view lists it, and the row reads it.
    const { rows: sessions } = await pool.query(
      `SELECT s.*, a.slug AS app_slug FROM chat_sessions s JOIN apps a ON a.id = s.app_id WHERE s.id = $1`, [PENCIL]);
    const shots = (await shotsView.getForSessions(pool, sessions, null, { viewer: member })).get(PENCIL);
    assert.equal(shots.state, 'verified');
    // 1 Dec 2026: both modes at once, { light, dark }; the row picks live.
    const pair = AppView._briefPicture('session', { shots });
    assert.equal(pair.light, `/api/apps/staging-demo-row-pictures/proposals/${PENCIL}/shots/${pencil.id}?size=row`);
    assert.match(pair.dark, /\?size=row$/);
    assert.notEqual(pair.dark, pair.light, 'the dark copy for a dark page');

    // The Homeroom bot tab: the member's own request, its change's row picture.
    const aiWork = require('../src/services/ai-work');
    const threads = (await pool.query(aiWork.THREADS_SQL, [member.id, false, false, aiWork.THREADS_MAX, aiWork.LIVE_DAYS])).rows;
    const thread = threads.find((row) => Number(row.change_id) === PENCIL);
    assert.ok(thread, 'the change\'s thread is on the member\'s tab');
    // 1 Dec 2026: the light pick and the same screen's dark copy, both row copies.
    assert.equal(thread.shot_pick.light, pencil.id);
    assert.equal(thread.shot_pick.lightRow, true);
    assert.match(String(thread.shot_pick.dark), /^[0-9a-f]{32}$/);
    assert.notEqual(thread.shot_pick.dark, pencil.id);
    assert.equal(thread.shot_pick.darkRow, true);
    assert.deepEqual(aiWork.pictureOf(thread), { light: pair.light, dark: pair.dark }, 'the tab and the Workshop hand the row the same pair');

    // A change verified before the copy existed: the pass makes it, once.
    await pool.query(
      `UPDATE shot_artifacts a SET row_object_key = NULL, row_width = NULL, row_height = NULL, row_bytes = NULL,
              row_sha256 = NULL, row_content_type = NULL, row_rect = NULL, row_made_at = NULL
         FROM shot_runs r WHERE r.id = a.run_id AND r.session_id = $1`, [CHIPS]);
    const older = (await pool.query(aiWork.THREADS_SQL, [member.id, false, false, aiWork.THREADS_MAX, aiWork.LIVE_DAYS]))
      .rows.find((row) => Number(row.change_id) === CHIPS);
    assert.equal(older.shot_pick.lightRow, false, 'until then the tab draws the small copy, as before');
    assert.equal(older.shot_pick.darkRow, false);
    assert.deepEqual(await rowPicture.sweep(pool), { looked: 1, made: 2, failed: 0 });
    assert.deepEqual(await rowPicture.sweep(pool), { looked: 0, made: 0, failed: 0 });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool?.end().catch(() => {});
    await root.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`).catch(() => {});
    await root.end().catch(() => {});
  }
});
