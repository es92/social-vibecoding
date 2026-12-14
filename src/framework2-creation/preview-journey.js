'use strict';

// A visit is a short-lived correlation id, never an access credential.
// Only the normal preview routes authorize access. Recheck their decision
// on every observation, including the exact revision and release.
const { randomUUID, createHmac, timingSafeEqual } = require('node:crypto');
const { VARIANT } = require('./eligibility');
const { SHA, UUID } = require('./journey');
const { recheckHeadSha } = require('../services/staging-recovery');
const WRITES = ['table_write_ok', 'table_write_failed'];
const CLIENT = ['preview_opened', 'preview_painted', 'preview_failed', ...WRITES];
const KINDS = new Set(['hub_visible', 'workshop_visible', 'preview_ready', 'preview_unavailable', 'preview_revoked', ...CLIENT]);
const TTL = 30 * 60 * 1000;

function mac(...parts) {
  return createHmac('sha256', process.env.EDGE_JWT_SECRET)
    .update(JSON.stringify(['preview-observation-v1', ...parts])).digest('base64url');
}

function matches(value, expected) {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value)
    && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

// Only the platform and gate see both possible receipts. The gate returns
// the one selected by the table service's HTTP status. No request data.
function writeReceipts(visit, user, session, release) {
  if (!process.env.EDGE_JWT_SECRET || !user || !session || typeof visit !== 'string') return null;
  const [id, time, tag, extra] = visit.split('.');
  if (extra !== undefined || !UUID.test(id) || !/^\d{13}$/.test(time)
      || Date.now() - Number(time) > TTL || !matches(tag, mac(id, time, user, session, release))) return null;
  return WRITES.map(kind => mac(visit, kind)).join('.');
}

function revision(s) {
  const sha = s.staging_commit_sha;
  if (s.staging_runtime_kind !== 'wasm' || s.wasm_twin?.framework !== 2
      || !SHA.test(sha) || s.wasm_twin.commit !== sha || recheckHeadSha(s) !== sha
      || !Number.isSafeInteger(s.wasm_twin.release) || s.wasm_twin.release !== Number(s.release_seq)
      || s.wasm_twin.url !== s.staging_url || !s.staging_url) return null;
  return { sha, release: Number(s.release_seq) };
}

// Insert from the same receipt as build milestones, sharing its erasure
// lock. Never backfill a receipt for an earlier project or a later change.
async function record(pool, s, user, ref, kind, { at = null, visitId = null, surface = null } = {}) {
  if (!KINDS.has(kind)) return false;
  const key = [s.id, ref.sha, ref.release, kind, visitId].join(':');
  const { rowCount } = await pool.query(
    `INSERT INTO events (app_id, user_id, session_id, event_type, metadata, created_at)
     SELECT e.app_id, e.user_id, cs.id, 'tables_creation',
            $6::jsonb || jsonb_build_object('runId', r.id), clock_timestamp()
       FROM events e JOIN apps a ON a.id = e.app_id AND a.created_by = e.user_id
       JOIN homeroom_bot_first_versions f ON f.app_id = a.id AND f.user_id = e.user_id
       JOIN homeroom_bot_runs r ON r.app_id = a.id AND r.issue_number = f.issue_number
       JOIN chat_sessions cs ON cs.app_id = a.id AND cs.id = r.build_session_id
      WHERE cs.id = $1 AND e.user_id = $2 AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $3) AND f.bot_builds
        AND a.framework = 2 AND a.tables_starter = 'react-vite' AND r.mode = 'live'
        AND cs.staging_commit_sha IS NOT DISTINCT FROM $4 AND cs.release_seq IS NOT DISTINCT FROM $5
        AND cs.checks_commit_sha IS NOT DISTINCT FROM $9 AND cs.reviewed_head_sha IS NOT DISTINCT FROM $10
        AND cs.handoff_head_sha IS NOT DISTINCT FROM $11 AND cs.status = $7
        AND cs.status NOT IN ('merged', 'archived') AND (cs.shared_at IS NOT NULL) = $8
        AND e.event_type = 'tables_creation' AND e.metadata->>'key' = 'request'
      FOR SHARE OF e, cs ON CONFLICT DO NOTHING`,
    [s.id, user.id, VARIANT, s.staging_commit_sha, s.release_seq,
      JSON.stringify({ key, kind, ...ref, visitId, clientAt: at, ...(surface ? { surface } : {}) }), s.status, s.shared_at != null,
      s.checks_commit_sha, s.reviewed_head_sha, s.handoff_head_sha]);
  return rowCount === 1;
}

// Project only whether this creator has a measured first version. The
// actual session, authorization and revision are checked when observed.
async function measured(pool, appId, userId, sessionId = null) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM events e JOIN homeroom_bot_first_versions f ON f.app_id = e.app_id AND f.user_id = e.user_id
      WHERE e.app_id = $1 AND e.user_id = $2 AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $3) AND f.bot_builds
        AND e.event_type = 'tables_creation' AND e.metadata->>'key' = 'request'
        AND ($4::int IS NULL OR EXISTS (
          SELECT 1 FROM homeroom_bot_runs r JOIN chat_sessions cs ON cs.id = r.build_session_id
           WHERE r.app_id = f.app_id AND cs.app_id = r.app_id AND r.issue_number = f.issue_number
             AND r.mode = 'live' AND cs.id = $4 AND cs.status NOT IN ('merged', 'archived')
        )) LIMIT 1`,
    [appId, userId, VARIANT, sessionId]);
  return rowCount === 1;
}

function browser(req) {
  return req.headers?.['sec-fetch-site'] === 'same-origin' && !req.headers.authorization
    && !req.user?.is_synthetic && !req.query?.demo && process.env.USERNODE_ENV !== 'staging';
}

// Discovery observes availability only. It never issues a visit or a write receipt.
async function available(pool, req, session) {
  const ref = revision(session);
  if (!ref || !browser(req) || !process.env.EDGE_JWT_SECRET) return;
  await record(pool, session, req.user, ref, 'preview_ready');
}

async function prepare(pool, req, session, result) {
  if (!browser(req) || !process.env.EDGE_JWT_SECRET) return;
  const ref = revision(session);
  if (!ref || result.status !== 'ready') {
    const head = recheckHeadSha(session);
    if (SHA.test(head)) await record(pool, session, req.user, ref || { sha: head, release: null }, 'preview_unavailable');
    return;
  }
  if (!await measured(pool, session.app_id, req.user.id, session.id)) return;
  const id = randomUUID();
  const time = String(Date.now());
  const tag = mac(id, time, req.user.id, session.id, ref.release);
  // A readiness poll is not a visit. Only the shell that starts navigation
  // will send preview_opened with this id.
  await record(pool, session, req.user, ref, 'preview_ready');
  result.observation = { sessionId: session.id, ...ref, visit: [id, time, tag].join('.') };
}

async function observe(pool, req, session, allowed, inspect) {
  if (!browser(req) || !session) return;
  const ref = revision(session);
  const body = req.body;
  if (!ref || body?.sha !== ref.sha || typeof body.at !== 'string'
      || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(body.at)
      || !(Math.abs(Date.now() - Date.parse(body.at)) <= 86400000)) return;
  const at = body.at;
  if (body.kind === 'hub_visible') {
    if (!allowed || body.release !== ref.release || (await inspect(session)).status !== 'ready') return;
    return record(pool, session, req.user, ref, body.kind, { at });
  }
  if (body.kind === 'workshop_visible') {
    if (!allowed || !await record(pool, session, req.user, ref, body.kind, { at })) return;
    const status = (await inspect(session)).status;
    return record(pool, session, req.user, ref, status === 'ready' ? 'preview_ready' : 'preview_unavailable');
  }
  if (!CLIENT.includes(body.kind) || body.release !== ref.release) return;
  const pair = writeReceipts(body.visit, req.user.id, session.id, ref.release);
  if (!pair) return;
  const visitId = body.visit.split('.')[0];
  if (!allowed) return record(pool, session, req.user, ref, 'preview_revoked', { visitId });
  const index = WRITES.indexOf(body.kind);
  if (index >= 0 && !matches(body.proof, pair.split('.')[index])) return;
  if ((await inspect(session)).status !== 'ready') return record(pool, session, req.user, ref, 'preview_unavailable', { visitId });
  const surface = body.kind === 'preview_opened' && ['hub', 'workshop'].includes(body.surface) ? body.surface : null;
  return record(pool, session, req.user, ref, body.kind, { at, visitId, surface });
}

module.exports = { revision, available, measured, prepare, observe, writeReceipts, KINDS };
