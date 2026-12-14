'use strict';
require('./lib/media-store').useMemoryMedia(require('node:test'));

// The steps of a before & after shots run (services/shots-orchestrator.js),
// as the shots machine's work runs them, against the full PostgreSQL schema
// for the agent's workspace (services/shots-control.js): the copies and the
// workspace they leave, the agent's turn and what its workspace adds up to,
// the comparison, and the cleanup. The outside world (builds, runtimes,
// GitHub, the worker) is faked; the decisions on these results are the
// machine's (tests/workflow-shots-postgres.test.js).
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/shots-run-steps-postgres.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const contract = require('../src/services/visible-changes');
const shotsControl = require('../src/services/shots-control');
const orchestrator = require('../src/services/shots-orchestrator');
const fixtures = require('./fixtures/shots');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const ORIGINS = { base: 'http://base.internal:3000', head: 'http://head.internal:3000' };
const TOKENS = { member: 'member.jwt', read_only_admin: 'admin.jwt', full_admin: 'full-admin.jwt' };
const TILES = {
  base: { name: 'Demo', icon: { kind: 'letter', letter: 'D' }, color: null },
  head: { name: 'Demo 2', icon: { kind: 'emoji', emoji: '🧭' }, color: '#123456' },
};

test('the steps of a shots run against the full PostgreSQL schema', { timeout: 120000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  admin.on('error', () => {});
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check'); return;
  }
  const dbName = 'shots_steps_' + crypto.randomBytes(6).toString('hex');
  // The whole schema, copied from a template (tests/lib/schema-db.js).
  await require('./lib/schema-db').create(admin, dbName);
  const url = new URL(DSN); url.pathname = '/' + dbName;
  const pool = new Pool({ connectionString: String(url), max: 6 });
  pool.on('error', () => {});
  // A second process's pool: the agent's calls land on whichever serves them.
  const other = new Pool({ connectionString: String(url), max: 2 });
  other.on('error', () => {});
  t.after(async () => {
    await pool.end(); await other.end();
    await admin.query(`DROP DATABASE ${dbName}`);
    await admin.end();
  });

  let seq = 0;
  async function proposal({ source = null, selfApp = false } = {}) {
    const { rows: [u] } = await pool.query(`INSERT INTO users (username, password) VALUES ($1, 'x') RETURNING id`, [`st_${++seq}`]);
    const slug = selfApp ? 'homeroom' : `steps-${++seq}`;
    const { rows: [a] } = await pool.query(
      `INSERT INTO apps (name, slug, created_by, repo_url) VALUES ($1, $1, $2, $3) ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING *`,
      [slug, u.id, `https://github.com/acme/${slug}.git`]);
    const { rows: [s] } = await pool.query(
      `INSERT INTO chat_sessions (app_id, user_id, status, source, branch_name, pr_number, reviewed_head_sha, pr_title)
       VALUES ($1, $2, 'promoted', $3, 'proposal', $4, $5, 'Show suggestions') RETURNING *`,
      [a.id, u.id, source, ++seq, HEAD]);
    return { ...s, app: a };
  }
  const runId = () => crypto.randomBytes(16).toString('hex');
  // The run is the proposal's current one and its agent at work: what the
  // control plane answers a proposal's run for.
  const taking = (s, id) => pool.query(`UPDATE chat_sessions SET shots_run_id = $2, shots_state = 'exploring' WHERE id = $1`, [s.id, id]);

  const github = {
    compareRefs: async () => ({ files: [{ filename: 'public/js/app.js' }], filesComplete: true, mergeBaseSha: BASE }),
    getRepoHead: async () => ({ defaultBranch: 'main' }),
    getProposalDiff: async () => ({ diff: '+ suggestions', fileCount: 1, truncated: false }),
  };
  function copiesDeps({ provenance = {}, afterOnly = false, removed = [], deviceDensity = null } = {}) {
    const calls = { prepare: [], reset: 0, guest: 0, removed: [], tiles: 0 };
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usernode-shots-test-'));
    return {
      calls, rootDir,
      deps: {
        github,
        // The experimental density switch (services/shots-density.js): the
        // real setting, off, unless a test turns it on.
        ...(deviceDensity === null ? {} : { shotsDensity: { enabledOrOff: async () => deviceDensity } }),
        removeCopies: async (_config, ref) => { calls.removed.push(ref); return removed; },
        environment: {
          preparePair: async (_config, o) => {
            calls.prepare.push({ images: o.images });
            const images = o.images || { base: { imageRef: 'img:base', imageDigest: 'sha256:base' }, head: { imageRef: 'img:head', imageDigest: 'sha256:head' } };
            if (o.onImages) await o.onImages(images);
            return { runId: o.run.id, rootDir, fixtureFingerprint: 'fixture-1', preparedSource: {},
              sides: { base: { ...images.base, checkout: rootDir }, head: { ...images.head, checkout: rootDir } } };
          },
          resetPair: async () => {
            calls.reset += 1;
            return { origins: { ...ORIGINS }, baseSha: BASE, headSha: HEAD, fixtureFingerprint: 'fixture-1',
              baseImageDigest: 'sha256:base', headImageDigest: 'sha256:head', ...provenance };
          },
        },
        identities: {
          shotsGuestIdentity: async () => { calls.guest += 1; return { kind: 'guest', token: 'guest.jwt' }; },
          mintShotsAuthTokens: async () => ({ ...TOKENS }),
        },
        shotsHomeTile: { tilesForPair: async () => { calls.tiles += 1; return TILES; } },
        shotsStarter: { beforeIsStarter: async () => afterOnly },
      },
    };
  }
  const intent = contract.parseIntent(fixtures.intent());
  const copies = (s, id, extra = {}, deps) => orchestrator.buildCopies({ selfAppSlug: 'homeroom' }, pool, {
    runId: id, sessionId: s.id, intent, baseSha: BASE, headSha: HEAD, budgetMs: 60_000, ...extra,
  }, deps);

  await t.test('the copies leave the agent\'s workspace: its brief, the addresses, no fixture secret', async () => {
    const s = await proposal();
    const id = runId();
    const { deps, calls, rootDir } = copiesDeps();
    let kept = null;
    const out = await copies(s, id, { onImages: (images) => { kept = images; } }, deps);
    const { copiesStagesMs, ...rest } = out;
    assert.deepEqual(rest, { fixtureFingerprint: 'fixture-1', baseImageDigest: 'sha256:base', headImageDigest: 'sha256:head', afterOnly: false });
    assert.ok(copiesStagesMs && typeof copiesStagesMs === 'object', 'the copies say how long each stage took');
    assert.ok(Object.values(copiesStagesMs).every((ms) => Number.isFinite(ms) && ms >= 0), 'each stage is a duration in ms');
    assert.deepEqual(kept.base.imageRef, 'img:base', 'the images are handed over once built (the step\'s checkpoint)');
    assert.equal(fs.existsSync(rootDir), false, 'the checkouts are this process\'s and go');
    assert.deepEqual(calls.removed, [], 'nothing to remove on a fresh step');
    const { rows: [row] } = await pool.query('SELECT * FROM shot_run_control WHERE run_id = $1', [id]);
    assert.equal(row.kind, 'run');
    assert.equal(row.context.declaredChanges[0].id, 'invite-suggestions');
    assert.deepEqual(row.context.addresses, { before: ORIGINS.base, after: ORIGINS.head });
    assert.equal(row.context.phoneSignIn, undefined, 'a child app\'s copies have no phone sign-in');
    assert.deepEqual(row.agent.origins, ORIGINS);
    assert.equal(row.agent.phoneTestCode, null);
    assert.deepEqual(row.home_tiles, TILES);
    assert.equal(row.context.homeTile.differs, true, 'the brief describes the tiles, never their bytes');
    assert.doesNotMatch(JSON.stringify(row), /member\.jwt|admin\.jwt|guest\.jwt/, 'no sign-in token is kept');
  });

  await t.test('a step taken again reuses the built images and removes what the earlier attempt left first', async () => {
    const s = await proposal();
    const id = runId();
    const { deps, calls } = copiesDeps();
    const images = { base: { imageRef: 'old:base', imageDigest: 'sha256:base' }, head: { imageRef: 'old:head', imageDigest: 'sha256:head' } };
    await copies(s, id, { images, fresh: false }, deps);
    assert.deepEqual(calls.prepare[0].images, images);
    assert.deepEqual(calls.removed.map((r) => r.runId), [id]);
    const left = copiesDeps({ removed: [new Error('still there')] });
    await assert.rejects(copies(s, runId(), { fresh: false }, left.deps), (err) => {
      assert.equal(err.code, 'shots_copies_left');
      assert.equal(err.shotsPlatformFault, 'database', 'a platform fault: taken again once');
      return true;
    });
    assert.equal(left.calls.reset, 0, 'nothing is built over what was left');
  });

  await t.test('copies of a run that ended stop at their next phase, leaving what they made to its cleanup', async () => {
    const s = await proposal();
    const id = runId();
    const ended = copiesDeps();
    assert.deepEqual(await copies(s, id, { current: async () => false }, ended.deps), { stale: true });
    assert.equal(ended.calls.prepare.length, 0, 'nothing is built for a run that already ended');
    let asked = 0;
    const late = copiesDeps();
    const out = await copies(s, id, { current: async () => (asked += 1) === 1 }, late.deps);
    assert.deepEqual(out, { stale: true });
    assert.equal(late.calls.prepare.length, 1);
    assert.equal(late.calls.reset, 0, 'the run ended while its copies were built: they stop there');
    assert.equal(fs.existsSync(late.rootDir), false, 'the checkouts still go');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 0, 'no workspace');
    // The step's own question: the proposal's current run, in the state named.
    await pool.query(`INSERT INTO shot_runs (id, session_id, base_sha, head_sha, intent, state) VALUES ($1, $2, $3, $4, '{}'::jsonb, 'provisioning')`,
      [id, s.id, BASE, HEAD]);
    assert.equal(await orchestrator.runCurrent(pool, id, ['provisioning']), false, 'not the slot\'s run');
    await pool.query('UPDATE chat_sessions SET shots_run_id = $2 WHERE id = $1', [s.id, id]);
    assert.equal(await orchestrator.runCurrent(pool, id, ['provisioning']), true);
    assert.equal(await orchestrator.runCurrent(pool, id, ['exploring']), false);
    await pool.query(`UPDATE shot_runs SET state = 'cancelled', completed_at = NOW() WHERE id = $1`, [id]);
    assert.equal(await orchestrator.runCurrent(pool, id, ['provisioning']), false, 'a run that ended');
  });

  await t.test('builds that do not match their fixture and images fail before any guest or workspace', async () => {
    const s = await proposal();
    const id = runId();
    const { deps, calls } = copiesDeps({ provenance: { headImageDigest: 'sha256:other' } });
    await assert.rejects(copies(s, id, {}, deps), { code: 'shots_provenance_mismatch' });
    assert.equal(calls.guest, 0);
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 0);
  });

  await t.test('a first version takes the after side only; Homeroom itself never asks', async () => {
    const s = await proposal();
    const id = runId();
    const out = await copies(s, id, {}, copiesDeps({ afterOnly: true }).deps);
    assert.equal(out.afterOnly, true);
    assert.equal((await pool.query('SELECT after_only FROM shot_run_control WHERE run_id = $1', [id])).rows[0].after_only, true);
    const own = await proposal({ selfApp: true });
    const ownId = runId();
    const d = copiesDeps({ afterOnly: true, provenance: { phoneTestCode: '482913' } });
    const mine = await copies(own, ownId, {}, d.deps);
    assert.equal(mine.afterOnly, false, 'the starter check is not read for Homeroom');
    const { rows: [row] } = await pool.query('SELECT context, agent FROM shot_run_control WHERE run_id = $1', [ownId]);
    assert.equal(row.agent.platformAssets, false, 'Homeroom serves its own bridge and kit');
    assert.match(JSON.stringify(row.context.phoneSignIn), /482913/, 'Homeroom\'s copies hand the agent the run\'s phone code');
  });

  // ── The agent's turn ──────────────────────────────────────────────────

  async function prepared(s, extra = {}) {
    const id = runId();
    await copies(s, id, {}, copiesDeps(extra).deps);
    await taking(s, id);
    return id;
  }
  function agentDeps(behaviour) {
    const calls = { dispatches: [], stops: [], clears: 0 };
    return {
      calls,
      deps: {
        identities: { shotsGuestIdentity: async () => ({ kind: 'guest', token: 'guest.jwt' }), mintShotsAuthTokens: async () => ({ ...TOKENS }) },
        worker: { stopTurn: async (id) => { calls.stops.push(id); }, clearPendingStop: () => { calls.clears += 1; } },
        shotsAgent: {
          dispatch: async (_config, options) => {
            calls.dispatches.push(options);
            return behaviour(options);
          },
        },
      },
    };
  }
  // What the agent's tools do, through another process's pool.
  const save = (options, change, side, shade) => shotsControl.withControl(other, { runId: options.runId, sessionId: options.session.id },
    (c) => c.saveShot({ change, screen: 'desktop', side, kind: 'screen' }, fixtures.screenPng({ shade })));
  const agent = (s, id, deps, extra = {}) => orchestrator.dispatchAgent({}, pool, { runId: id, sessionId: s.id, budgetMs: 60_000, ...extra }, deps);

  await t.test('the agent saves through any process; a complete set is a verdict to publish, its slots named', async () => {
    const s = await proposal();
    const id = await prepared(s);
    const { deps, calls } = agentDeps(async (options) => {
      await save(options, 'invite-suggestions', 'before', 10);
      await save(options, 'invite-suggestions', 'after', 200);
      await save(options, 'invite-suggestions', 'after', 201);   // a retake replaces the slot
      return { backend: 'claude_code', model: 'claude-sonnet-5-5', result: { exitCode: 0 } };
    });
    const out = await agent(s, id, deps);
    assert.deepEqual(out.agent, { outcome: 'completed' });
    assert.equal(out.passed, true);
    assert.deepEqual(out.slots.sort(), ['invite-suggestions/desktop/base/context', 'invite-suggestions/desktop/head/context']);
    assert.match(out.manifestHash, /^[0-9a-f]{64}$/);
    assert.equal(out.verdict.stories[0].status, 'ready');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM shot_run_files WHERE run_id = $1', [id])).rows[0].n, 2);
    const [options] = calls.dispatches;
    assert.deepEqual(options.authTokens, { ...TOKENS, guest: 'guest.jwt' }, 'the sign-in tokens reach the dispatch only');
    assert.equal(options.resumeThreadId, null, 'never the proposal\'s coding thread');
    assert.deepEqual(options.origins, ORIGINS);
    // A shots turn is its run's work item's: a person's Stop is an event to
    // the shots machine, never a marker left on the session to clear.
    assert.equal(calls.clears, 0, 'no stop marker is read or cleared');
    // Stills at the screen's own density are experimental and off.
    assert.equal(options.deviceDensity, false);
  });

  await t.test('a run started with the density experiment on takes all its stills at device density', async () => {
    const s = await proposal();
    const id = await prepared(s, { deviceDensity: true });
    const { deps, calls } = agentDeps(async (options) => {
      await save(options, 'invite-suggestions', 'before', 10);
      // The worker says this one was saved at 2x: kept as its 1x copy and its original.
      await shotsControl.withControl(other, { runId: options.runId, sessionId: options.session.id },
        (c) => c.saveShot({ change: 'invite-suggestions', screen: 'desktop', side: 'after', kind: 'screen', density: '2' },
          fixtures.png({ width: 2560, height: 1600, shade: 200 })));
      return { backend: 'claude_code', model: 'claude-sonnet-5-5', result: { exitCode: 0 } };
    });
    await agent(s, id, deps);
    assert.equal(calls.dispatches[0].deviceDensity, true);
    const { rows: [file] } = await pool.query(
      `SELECT width, height, density, dense_width, dense_height, dense_object_key IS NOT NULL AS kept
         FROM shot_run_files WHERE run_id = $1 AND side = 'head'`, [id]);
    assert.deepEqual(file, { width: 1280, height: 800, density: 2, dense_width: 2560, dense_height: 1600, kept: true });
    assert.equal((await shotsControl.read(pool, id)).agent.deviceDensity, true, 'the run keeps its own choice');
  });

  // Close-ups (services/shots-closeups.js): a small change on a dense run's
  // screen is wanted, checked against the after still and kept.
  await t.test('a small change in a dense run wants a close-up, kept only when it is the after screen there', async () => {
    const { PNG } = require('pngjs');
    // A 1280 x 800 desktop screen at 2x, with a 30 x 20 badge that is new on the after side.
    const scene = (k, { badge, ox = 0, oy = 0, w = 1280, h = 800 }) => {
      const png = new PNG({ width: Math.round(w * k), height: Math.round(h * k) });
      for (let y = 0; y < png.height; y += 1) {
        for (let x = 0; x < png.width; x += 1) {
          const cx = ox + x / k; const cy = oy + y / k;
          const on = badge && cx >= 600 && cx < 630 && cy >= 300 && cy < 320;
          png.data.set(on ? [220, 38, 38, 255] : [246, 246, 248, 255], (y * png.width + x) * 4);
        }
      }
      return PNG.sync.write(png);
    };
    const s = await proposal();
    const id = await prepared(s, { deviceDensity: true });
    let asked = null;
    let kept = null;
    const control = (fn) => shotsControl.withControl(other, { runId: id, sessionId: s.id }, fn);
    const { deps } = agentDeps(async () => {
      await control((c) => c.saveShot({ change: 'invite-suggestions', screen: 'desktop', side: 'before', density: '2' }, scene(2, {})));
      await control((c) => c.saveShot({ change: 'invite-suggestions', screen: 'desktop', side: 'after', density: '2' }, scene(2, { badge: true })));
      asked = await control((c, db) => shotsControl.wantedCloseups(db, c));
      const [ask] = asked;
      const save = (image) => control(async (c, db) => c.saveCloseup({ change: ask.change, screen: ask.screen, part: ask.part }, image, {
        asked: await shotsControl.wantedCloseups(db, c),
        ...(await shotsControl.stillsFor(db, c, { change: ask.change, screen: ask.screen })),
      }));
      // Of the before side (no badge there): refused.
      await assert.rejects(save(scene(ask.scale, { ox: ask.rect.x, oy: ask.rect.y, w: ask.rect.w, h: ask.rect.h })),
        { code: 'closeup_not_the_after_screen' });
      kept = await save(scene(ask.scale, { badge: true, ox: ask.rect.x, oy: ask.rect.y, w: ask.rect.w, h: ask.rect.h }));
      return { backend: 'claude_code', model: 'claude-sonnet-5-5', result: { exitCode: 0 } };
    });
    const out = await agent(s, id, deps);
    assert.equal(asked.length, 1);
    const [ask] = asked;
    assert.deepEqual([ask.change, ask.screen, ask.part, ask.saved], ['invite-suggestions', 'desktop', 1, false]);
    assert.ok(ask.rect.x <= 600 && ask.rect.x + ask.rect.w >= 630 && ask.scale > 2, JSON.stringify(ask));
    assert.equal(kept.saved, true);
    const { rows: [file] } = await pool.query(
      `SELECT slot, variant, side, part, scale::float AS scale, focus_rect, width
         FROM shot_run_files WHERE run_id = $1 AND variant = 'closeup'`, [id]);
    assert.deepEqual(file, { slot: 'invite-suggestions/desktop/head/closeup/1', variant: 'closeup', side: 'head', part: 1,
      scale: ask.scale, focus_rect: ask.rect, width: Math.round(ask.rect.w * ask.scale) });
    assert.ok(out.slots.includes('invite-suggestions/desktop/head/closeup/1'), 'published with the change');
    const again = await control((c, db) => shotsControl.wantedCloseups(db, c));
    assert.equal(again[0].saved, true);
  });

  await t.test('a skipped change, a broken one, and nothing saved: each says why, for the machine to fail on', async () => {
    const s = await proposal();
    const skipped = await prepared(s);
    let out = await agent(s, skipped, agentDeps(async (options) => {
      await shotsControl.withControl(other, { runId: options.runId, sessionId: s.id },
        (c) => c.skipChange({ change: 'invite-suggestions', reason: 'These copies have no members to invite.' }));
      return { result: {} };
    }).deps);
    assert.deepEqual([out.passed, out.skippedAny, out.failedCount], [false, true, 0]);
    assert.match(out.incompleteReason, /no members to invite/);
    const s2 = await proposal();
    const broken = await prepared(s2);
    out = await agent(s2, broken, agentDeps(async (options) => {
      await shotsControl.withControl(other, { runId: options.runId, sessionId: s2.id },
        (c) => c.skipChange({ change: 'invite-suggestions', reason: 'Typing showed a server error.', outcome: 'failed' }));
      return { result: {} };
    }).deps);
    assert.equal(out.failedCount, 1);
    assert.match(out.failedReason, /^Tried "Typing a username shows suggestions/);
    const s3 = await proposal();
    const empty = await prepared(s3);
    out = await agent(s3, empty, agentDeps(async () => { throw Object.assign(new Error('boom'), { code: 'shots_agent_failed' }); }).deps);
    assert.deepEqual([out.agent.outcome, out.agent.code, out.passed, out.skippedAny], ['failed', 'shots_agent_failed', false, false]);
    assert.match(out.incompleteReason, /did not save/);
  });

  await t.test('how the turn ended: another turn took the agent, its process died, its clock ran out', async () => {
    const s = await proposal();
    const id = await prepared(s);
    let out = await agent(s, id, agentDeps(async () => {
      throw Object.assign(new Error('durable active turn could not be persisted'), { code: 'TURN_IN_FLIGHT' });
    }).deps);
    assert.equal(out.agent.outcome, 'busy');
    out = await agent(s, id, agentDeps(async () => {
      throw Object.assign(new Error('x'), { code: 'shots_agent_failed', shotsExitCause: 'oom_killed', shotsExitCode: 137 });
    }).deps);
    assert.deepEqual([out.agent.outcome, out.agent.exitCause, out.agent.exitCode, out.agent.platformFault.kind],
      ['died', 'oom_killed', 137, 'agent_exit']);
    out = await agent(s, id, agentDeps(async () => {
      throw Object.assign(new Error('The shots agent ran out of time.'), { code: 'shots_agent_timeout' });
    }).deps);
    assert.equal(out.agent.outcome, 'timed_out');
  });

  await t.test('a run that ended starts no turn: its step stops instead', async () => {
    const s = await proposal();
    const id = await prepared(s);
    const { deps, calls } = agentDeps(async () => ({ backend: 'claude_code', result: { exitCode: 0 } }));
    await assert.rejects(agent(s, id, deps, { current: async () => false }), (err) => err.stopped === true);
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(agent(s, id, deps, { signal: aborted.signal }), (err) => err.stopped === true);
    assert.equal(calls.dispatches.length, 0, 'no turn was started');
  });

  await t.test('a call from a turn that outlived its run changes nothing', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await pool.query(`UPDATE chat_sessions SET shots_state = 'failed' WHERE id = $1`, [s.id]);
    await assert.rejects(shotsControl.withControl(other, { runId: id, sessionId: s.id },
      (c) => c.saveShot({ change: 'invite-suggestions', screen: 'desktop', side: 'before', kind: 'screen' }, fixtures.screenPng())),
    { code: 'shots_control_not_found' });
    await assert.rejects(shotsControl.withControl(other, { runId: id, sessionId: s.id + 1000 }, (c) => c.getContext()),
      { code: 'shots_scope_mismatch' }, 'another proposal\'s token');
  });

  await t.test('a refused save is kept for the owner\'s diagnostics, and saves nothing', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await assert.rejects(shotsControl.withControl(other, { runId: id, sessionId: s.id },
      (c) => c.saveShot({ change: 'nope', screen: 'desktop', side: 'before', kind: 'screen' }, fixtures.screenPng())));
    const { rows: [row] } = await pool.query('SELECT last_tool_failure FROM shot_run_control WHERE run_id = $1', [id]);
    assert.equal(row.last_tool_failure.operation, 'save-shot');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_files WHERE run_id = $1', [id])).rowCount, 0);
  });

  // ── Comparing, and cleaning up ────────────────────────────────────────

  await t.test('the comparison outlines the ready screens and marks the ones that came out the same', async () => {
    const s = await proposal();
    const id = await prepared(s);
    const out = await agent(s, id, agentDeps(async (options) => {
      await save(options, 'invite-suggestions', 'before', 10);
      await save(options, 'invite-suggestions', 'after', 200);
      return { result: {} };
    }).deps);
    const seen = [];
    const verdict = await orchestrator.compareScreens(pool, { runId: id, verdict: out.verdict }, {
      shotsDiff: {
        screensFor: async (stories, files) => { seen.push(stories.map((st) => st.id), files.length); return [{ change: 'invite-suggestions' }]; },
        unchangedStories: () => new Set(['invite-suggestions']),
      },
    });
    assert.deepEqual(seen, [['invite-suggestions'], 2]);
    assert.deepEqual(verdict.screens, [{ change: 'invite-suggestions' }]);
    assert.equal(verdict.stories[0].unchanged, true);
    const failing = await orchestrator.compareScreens(pool, { runId: id, verdict: out.verdict }, {
      shotsDiff: { screensFor: async () => { throw new Error('decode'); } },
    });
    // 23 Nov 2026: a comparison that fails publishes without outlines, but
    // still with a screen for each one the run shot, off the saved PNGs'
    // headers, and marks nothing unchanged; the machine compares it again.
    const { screens: fallback, screensFallback, ...rest } = failing;
    assert.deepEqual(rest, out.verdict, 'the verdict is otherwise the agent\'s own: nothing marked unchanged');
    assert.equal(screensFallback, true);
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].shot, 'invite-suggestions');
    assert.deepEqual(fallback[0].regions, [], 'nothing outlined');
    assert.ok(fallback[0].width > 0 && fallback[0].heightBefore > 0 && fallback[0].heightAfter > 0);
  });

  await t.test('cleanup stops only the run\'s own turn, removes its copies and workspace, and keeps trying while any is left', async () => {
    const s = await proposal();
    const id = await prepared(s);
    const stops = [];
    const released = [];
    // By its journal: a turn started after it is never the one killed.
    const worker = { stopTurnByJournal: async (sid, journal) => { stops.push(sid); assert.match(journal, /turn-t-1\.log$/); return 'stopped'; },
      finishTurn: async (sid, o) => { released.push([sid, o.turnId]); },
      destroyCcVolume: async (sid) => { stops.push(['volume', sid]); } };
    await pool.query(`UPDATE chat_sessions SET active_turn = $2::jsonb WHERE id = $1`,
      [s.id, JSON.stringify({ mode: 'shots', telemetryCorrelationId: 'someone-else', turnId: 't-0', journal: '/home/node/.claude/turn-t-0.log' })]);
    await assert.rejects(orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true },
      { worker, removeCopies: async () => [new Error('db busy')] }), { code: 'shots_cleanup_incomplete' });
    assert.deepEqual(stops, [], 'another run\'s turn is left alone');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 1, 'kept until the copies go');
    await pool.query(`UPDATE chat_sessions SET active_turn = $2::jsonb WHERE id = $1`,
      [s.id, JSON.stringify({ mode: 'shots', telemetryCorrelationId: id, turnId: 't-1', journal: '/home/node/.claude/turn-t-1.log' })]);
    const done = await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true, worker: true },
      { worker, removeCopies: async () => [] });
    assert.equal(done.cleaned, true);
    assert.deepEqual(stops, [s.id, ['volume', s.id]]);
    assert.equal(released.length, 1, 'its turn record is released');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 0);
  });

  // 14 Dec 2026: #7786's shots browsers filled its worker's 1,024 processes.
  // The stop could not fork, the cleanup logged it and released the record,
  // and the next runs dispatched into the same worker. A stop that was not
  // confirmed releases nothing; a worker at its process limit is replaced
  // (its volume kept) before the record is released.
  const exhausted = () => Object.assign(new Error('sh: 2: Cannot fork'), { code: 2, stderr: 'sh: 2: Cannot fork\n' });
  const ownTurn = async (s, id, turnId) => pool.query(`UPDATE chat_sessions SET active_turn = $2::jsonb WHERE id = $1`,
    [s.id, JSON.stringify({ mode: 'shots', telemetryCorrelationId: id, turnId, journal: `/home/node/.claude/turn-${turnId}.log` })]);

  await t.test('a stop that could not fork keeps the record held until the worker is replaced', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await ownTurn(s, id, 'pid-1');
    const released = [];
    const removed = [];
    const recovered = [];
    let recovery = { recovered: false, reason: 'session_busy' };
    const worker = { stopTurnByJournal: async () => { throw exhausted(); },
      finishTurn: async (sid, o) => { released.push([sid, o.turnId]); return true; }, destroyCcVolume: async () => {} };
    const injected = { worker, removeCopies: async (_config, ref) => { removed.push(ref.runId); return []; },
      recoverExhausted: async (_pool, sid) => { recovered.push(sid); return recovery; } };
    await assert.rejects(orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true }, injected),
      (err) => err.code === 'shots_cleanup_incomplete' && /process limit/.test(err.message) && /session_busy/.test(err.message));
    assert.deepEqual(recovered, [s.id], 'the replacement is asked for');
    assert.deepEqual(released, [], 'a turn that was not stopped keeps its record');
    assert.deepEqual(removed, [id], 'the copies still go on the attempt that failed');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 1, 'the workspace waits for the next attempt');
    recovery = { recovered: true, reason: 'exhausted' };
    const done = await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true }, injected);
    assert.equal(done.cleaned, true);
    assert.deepEqual(released, [[s.id, 'pid-1']], 'released once its worker, and so its turn, is gone');
  });

  await t.test('any other stop that was not confirmed keeps the record held, and replaces nothing', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await ownTurn(s, id, 'pid-2');
    const released = [];
    const recovered = [];
    let stop = async () => { throw Object.assign(new Error('stopTurnByJournal: the stop was not confirmed'), { code: 'stop_unconfirmed' }); };
    const worker = { stopTurnByJournal: (...args) => stop(...args), probeWorkerForks: async () => 'unknown',
      finishTurn: async (sid) => { released.push(sid); return true; }, destroyCcVolume: async () => {} };
    const injected = { worker, removeCopies: async () => [], recoverExhausted: async (_pool, sid) => { recovered.push(sid); return { recovered: true }; } };
    await assert.rejects(orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true }, injected),
      (err) => err.code === 'shots_cleanup_incomplete' && /could not be confirmed stopped/.test(err.message));
    assert.deepEqual(released, []);
    assert.deepEqual(recovered, [], 'a worker that is not at its limit is not replaced');
    stop = async () => 'stopped';
    assert.equal((await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true }, injected)).cleaned, true);
    assert.deepEqual(released, [s.id]);
  });

  await t.test('a stop that failed some other way is replaced only when a probe finds the worker at its limit', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await ownTurn(s, id, 'pid-3');
    const released = [];
    const recovered = [];
    const worker = { stopTurnByJournal: async () => { throw Object.assign(new Error('Worker exec timed out after 15000ms'), { code: 'ETIMEDOUT' }); },
      probeWorkerForks: async () => 'exhausted',
      finishTurn: async (sid) => { released.push(sid); return true; }, destroyCcVolume: async () => {} };
    const injected = { worker, removeCopies: async () => [], recoverExhausted: async (_pool, sid) => { recovered.push(sid); return { recovered: true, reason: 'exhausted' }; } };
    assert.equal((await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true }, injected)).cleaned, true);
    assert.deepEqual(recovered, [s.id]);
    assert.deepEqual(released, [s.id]);
  });

  await t.test('a turn record that could not be released fails the cleanup, so it is tried again', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await pool.query(`UPDATE chat_sessions SET active_turn = $2::jsonb WHERE id = $1`,
      [s.id, JSON.stringify({ mode: 'shots', telemetryCorrelationId: id, turnId: 't-2' })]);
    let finishes = 0;
    const removed = [];
    const worker = (released) => ({ stopTurn: async () => {}, destroyCcVolume: async () => {},
      finishTurn: async () => { finishes += 1; return released; } });
    const removeCopies = async (_config, ref) => { removed.push(ref.runId); return []; };
    await assert.rejects(orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true },
      { worker: worker(false), removeCopies }), { code: 'shots_cleanup_incomplete' });
    assert.deepEqual(removed, [id], 'the copies still go on the attempt that failed');
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 1, 'the workspace waits for the next attempt');
    const done = await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true },
      { worker: worker(true), removeCopies });
    assert.equal(done.cleaned, true);
    assert.equal(finishes, 2);
  });

  await t.test('a turn record that could not be read fails the cleanup too: its turn may still hold the agent', async () => {
    const s = await proposal();
    const id = await prepared(s);
    await pool.query(`UPDATE chat_sessions SET active_turn = $2::jsonb WHERE id = $1`,
      [s.id, JSON.stringify({ mode: 'shots', telemetryCorrelationId: id, turnId: 't-3', journal: '/home/node/.claude/turn-t-3.log' })]);
    let fail = true;
    const flaky = { query: (sql, values) => {
      if (fail && /SELECT active_turn FROM chat_sessions/.test(sql)) { fail = false; return Promise.reject(new Error('connection reset')); }
      return pool.query(sql, values);
    } };
    const stops = [];
    const worker = { stopTurnByJournal: async (sid) => { stops.push(sid); return 'stopped'; }, destroyCcVolume: async () => {}, finishTurn: async () => true };
    await assert.rejects(orchestrator.cleanupRun({}, flaky, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true },
      { worker, removeCopies: async () => [] }), /connection reset/);
    assert.equal((await pool.query('SELECT 1 FROM shot_run_control WHERE run_id = $1', [id])).rowCount, 1, 'nothing reported cleaned');
    const done = await orchestrator.cleanupRun({}, flaky, { runId: id, sessionId: s.id, appSlug: s.app.slug, stopTurn: true },
      { worker, removeCopies: async () => [] });
    assert.equal(done.cleaned, true);
    assert.deepEqual(stops, [s.id], 'the next attempt stops its turn');
  });

  await t.test('a cleanup that comes late keeps the temporary worker a newer run of the proposal is under way in', async () => {
    const s = await proposal({ source: 'imported' });
    const id = runId();
    const volumes = [];
    const worker = { stopTurn: async () => {}, finishTurn: async () => {}, destroyCcVolume: async (sid) => { volumes.push(sid); } };
    const instance = async (state, run) => {
      const c = await pool.connect();
      try {
        await c.query(`BEGIN; SET LOCAL app.wf_writer = 'transition'`);
        await c.query(
          `INSERT INTO wf_instances (machine, key, state, data, machine_version) VALUES ('shots', $1, $2, $3::jsonb, 1)
           ON CONFLICT (machine, key) DO UPDATE SET state = EXCLUDED.state, data = EXCLUDED.data`,
          [`session:${s.id}`, state, JSON.stringify({ run })]);
        await c.query('COMMIT');
      } finally { c.release(); }
    };
    await instance('taking_shots', { id: runId() });
    await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, worker: true },
      { worker, removeCopies: async () => [] });
    assert.deepEqual(volumes, [], 'a newer run is at work in it');
    await instance('taking_shots', { id });
    await orchestrator.cleanupRun({}, pool, { runId: id, sessionId: s.id, appSlug: s.app.slug, worker: true },
      { worker, removeCopies: async () => [] });
    assert.deepEqual(volumes, [s.id], 'its own run (or none) under way: it goes');
  });
});
