'use strict';

// A receipt in events pins measurement at creation. Losing that receipt
// (including by objection) stops later writers. No new grant on retry.
const { randomUUID } = require('node:crypto');
const leftOut = require('../services/journey-left-out');
const telemetry = require('../services/ui-telemetry');
const { VARIANT } = require('./eligibility');

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const SHA = /^[a-f0-9]{40}$/i;
const KINDS = new Set(['allocated', 'worker_ready', 'build_dispatched', 'preview_serving', 'starter_ready',
  'first_source_edit', 'first_feature_edit', 'revision_pushed', 'review_phase_ended', 'review_capture', 'vite_build', 'failed', 'proposed']);

// The same allowlist applies at ingestion and report time. In particular
// a capture's artifacts, error text and worker job handle never travel here.
function captureTiming(value) {
  if (!Number.isSafeInteger(value?.index) || value.index < 0
      || !['initial', 'repeat', 'final'].includes(value.purpose)
      || !['captured', 'not_booted', 'failed', 'reused'].includes(value.outcome)) return null;
  const { index, purpose, outcome } = value;
  const reused = outcome === 'reused';
  if (reused && purpose !== 'final') return null;
  if (!reused && (typeof value.id !== 'string' || !UUID.test(value.id))) return null;
  const stamp = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
  const end = stamp(value.end);
  if (!end) return null;
  return {
    index, purpose, outcome, end, id: reused ? null : value.id,
    recovery: !reused && ['resumed', 'restarted'].includes(value.recovery) ? value.recovery : null,
    start: reused ? null : stamp(value.start),
    workerMs: !reused && Number.isSafeInteger(value.workerMs) && value.workerMs >= 0 ? value.workerMs : null,
  };
}

async function begin(db, app, user, receivedAt, submittedAt) {
  if (Number(app.framework) !== 2 || app.tables_starter !== 'react-vite'
    || !await telemetry.isRecordable(db, user)) return;
  // Re-read under lock. A cached decision must never outlive an objection.
  await leftOut.ensureSetting(db);
  const { rows: [setting] } = await db.query('SELECT value FROM platform_settings WHERE key = $1 FOR SHARE', [leftOut.SETTING_KEY]);
  if (setting && leftOut.parseEntries(setting.value).some(e => e.userId === Number(user.id) && e.reason === 'objected')) return;
  const client = typeof submittedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(submittedAt)
    && Math.abs(Date.parse(submittedAt) - receivedAt.getTime()) <= 86400000 ? submittedAt : null;
  await db.query(
    `INSERT INTO events (app_id, user_id, event_type, metadata, created_at)
     SELECT app_id, user_id, 'tables_creation', $3::jsonb, $4 FROM homeroom_bot_first_versions
      WHERE app_id = $1 AND user_id = $2 AND bot_builds AND COALESCE(creation_contract_version = 2, creation_variant = $5)
     ON CONFLICT DO NOTHING`,
    [app.id, user.id, JSON.stringify({ key: 'request', journeyId: randomUUID(), clientAt: client }), receivedAt, VARIANT]);
}

// The fallback inserts after the create transaction. Hold the consent lock
// until its receipt commits, with the same failure isolation as the savepoint.
async function beginFallback(pool, ...args) {
  let db;
  try {
    db = await pool.connect();
    await db.query('BEGIN');
    await begin(db, ...args);
    await db.query('COMMIT');
  } catch {
    if (db) await db.query('ROLLBACK').catch(() => {});
  } finally { db?.release(); }
}

// Classify only a completed change, discarding the path immediately. Feature
// files are a proxy, never evidence that a feature actually works.
function editKinds(file) {
  const path = String(file || '').replace(/^(?:\.\/|\/home\/node\/workspace\/)/, '');
  if (!/^src\/(?:[\w-]+\/)*[\w.-]+\.(?:[jt]sx?|css)$/.test(path)
    || /(?:\.gen|\.test|\.spec|\.d)\.|\b(?:__tests__|generated)\//.test(path)) return [];
  return /^src\/(?:routes\/(?!(?:__root|example)\.)|features\/|components\/)/.test(path) && !path.endsWith('.css')
    ? ['first_source_edit', 'first_feature_edit'] : ['first_source_edit'];
}

// Shell writes are unknown. For Claude retain only the classes pending a
// successful result, never tool input, output, or the name of a file.
function observeEdits(state, event) {
  const emit = kinds => { for (const kind of kinds) void state.observeCreation(kind); };
  if (event?.type === 'item.completed' && event.item?.type === 'file_change') {
    const { status, changes } = event.item;
    if (status !== 'completed' || !Array.isArray(changes)) return;
    for (const change of changes) {
      if (['add', 'update'].includes(change?.kind)) emit(editKinds(change.path));
    }
  }
  const content = event?.message?.content;
  if (!Array.isArray(content)) return;
  const pending = state.pendingCreationEdits ??= new Map();
  for (const block of content) {
    if (event.type === 'assistant' && block?.type === 'tool_use' && block.id && ['Edit', 'Write', 'MultiEdit'].includes(block.name)) {
      pending.set(block.id, editKinds(block.input?.file_path));
    } else if (event.type === 'user' && block?.type === 'tool_result') {
      if (!block.is_error) emit(pending.get(block.tool_use_id) || []);
      pending.delete(block.tool_use_id);
    }
  }
}

async function forRun(pool, appId, runId) {
  try {
    const { rows: [receipt] } = await pool.query(
      `SELECT e.id FROM events e JOIN homeroom_bot_first_versions f ON f.app_id = e.app_id AND f.user_id = e.user_id
         JOIN homeroom_bot_runs r ON r.app_id = f.app_id AND r.issue_number = f.issue_number
        WHERE e.event_type = 'tables_creation' AND e.metadata->>'key' = 'request' AND e.app_id = $1
          AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $2) AND f.bot_builds AND r.id = $3 AND r.mode = 'live'`, [appId, VARIANT, runId]);
    if (!receipt) return null;
    const seen = new Set();
    return async (sessionId, kind, revision = null, attempt = null, timing = null) => {
      if (!KINDS.has(kind) || !Number.isSafeInteger(Number(sessionId)) || Number(sessionId) <= 0) return;
      const sha = typeof revision === 'string' && SHA.test(revision) ? revision.toLowerCase() : null;
      const turnId = UUID.test(attempt) ? attempt : null;
      const capture = kind === 'review_capture' ? captureTiming(timing) : null;
      if (kind === 'review_capture' && !capture) return;
      const build = kind === 'vite_build' ? require('./vite-builds').valid(timing) : null;
      if (kind === 'vite_build' && !build) return;
      const accessConflict = kind === 'failed' && timing ? require('./access').diagnostic(timing) : null;
      const detail = capture ? [capture.id || 'reuse', capture.index] : build ? [build.id] : [];
      const key = [runId, sessionId, turnId, kind, sha, ...detail].join(':');
      if (seen.has(key)) return;
      seen.add(key);
      try {
        await pool.query(
          `INSERT INTO events (app_id, user_id, session_id, event_type, metadata, created_at)
           SELECT e.app_id, e.user_id, s.id, 'tables_creation', $3::jsonb, $4
             FROM events e JOIN chat_sessions s ON s.app_id = e.app_id
            WHERE e.id = $1 AND s.id = $2 AND e.event_type = 'tables_creation' FOR SHARE OF e
           ON CONFLICT DO NOTHING`,
          [receipt.id, sessionId, JSON.stringify({ key, kind, runId: Number(runId), turnId, sha, ...(capture ? { capture } : {}), ...(build ? { build } : {}),
            ...(accessConflict ? { accessConflict } : {}) }), new Date()]);
      } catch { seen.delete(key); } // Measurement must never interrupt a build.
    };
  } catch { return null; }
}

module.exports = { captureTiming, begin, beginFallback, forRun, observeEdits, editKinds, KINDS, SHA, UUID };
