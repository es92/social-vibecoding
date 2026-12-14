'use strict';

const { VARIANT } = require('./eligibility');
const journey = require('./preview-journey');

// Always resolve the newest live run first. Filtering by the requested
// session before ordering would resurrect an old attempt during a retry.
async function current(pool, userId, slug, sessionId) {
  const { rows: [s] } = await pool.query(`
    SELECT cs.*, a.slug AS app_slug, a.name AS app_name, a.framework AS preview_framework,
           a.repo_url, r.id AS hub_run_id, a.view_visibility, a.collab_visibility, a.moderation_suspended_at
      FROM apps a
      JOIN homeroom_bot_first_versions f ON f.app_id = a.id AND f.user_id = a.created_by
      JOIN community_members m ON m.community_id = a.community_id AND m.user_id = f.user_id
      JOIN LATERAL (
        SELECT id, build_session_id FROM homeroom_bot_runs
         WHERE app_id = a.id AND issue_number = f.issue_number AND mode = 'live'
         ORDER BY id DESC LIMIT 1
      ) r ON true
      JOIN chat_sessions cs ON cs.id = r.build_session_id AND cs.app_id = a.id
     WHERE a.slug = $1 AND a.created_by = $2 AND cs.id = $3
       AND a.framework = 2 AND a.tables_starter = 'react-vite' AND NOT a.self_hosted
       AND f.bot_builds AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $4) AND f.status = 'filed'
       AND cs.status IN ('active', 'promoted') AND cs.check_state = 'pending'
       AND cs.live_at IS NULL AND cs.checks_commit_sha = cs.staging_commit_sha`,
  [slug, userId, sessionId, VARIANT]);
  return s;
}

async function inspect(pool, req, access, slug, sessionId, expected = null) {
  if (!req.user?.id || req.query?.demo || process.env.USERNODE_ENV === 'staging'
      || !Number.isSafeInteger(sessionId) || sessionId <= 0) return null;
  const read = async () => {
    const s = await current(pool, req.user.id, slug, sessionId);
    if (!s || !access.mayOpenPreview(s, req.user.id)) return null;
    const ref = journey.revision(s);
    if (!ref || !await require('../services/app-access').checkAppAccess(pool, {
      id: s.app_id, view_visibility: s.view_visibility, collab_visibility: s.collab_visibility,
      moderation_suspended_at: s.moderation_suspended_at,
    }, req.user, 'view')) return null;
    return { s, ref: { sessionId, ...ref } };
  };
  const before = await read();
  if (!before || (expected && (before.ref.sha !== expected.sha || before.ref.release !== expected.release))) return null;
  const result = await access.inspectPreview(before.s);
  if (result.status !== 'ready') return null;
  const after = await read();
  if (!after || after.ref.sha !== before.ref.sha || after.ref.release !== before.ref.release
      || after.s.hub_run_id !== before.s.hub_run_id || after.s.staging_url !== before.s.staging_url
      || after.s.wasm_twin.db !== before.s.wasm_twin.db) return null;
  if (!expected) {
    await journey.available(pool, req, after.s).catch(() => {});
  }
  return { ...after, result };
}

module.exports = { inspect };
