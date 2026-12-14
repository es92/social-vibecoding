'use strict';

const { VARIANT } = require('./eligibility');
const stages = new Set(['build_test', 'fix_test', 'staging_test', 'preview', 'release', 'release_test']);
const marker = /^__HR_VITE__ (\S+) (\S+) (\d{1,8}) (\S+)$/;

// Job output is untrusted. Only the platform chooses the stage and commit.
// Validate the same fields again when reading durable facts.
function parse(line, stage) {
  if (typeof line !== 'string' || line.length > 150) return null;
  const m = marker.exec(line);
  return m && valid({ stage, id: m[1], outcome: m[2], durationMs: Number(m[3]), inputs: m[4] === '-' ? null : m[4] });
}

function valid(b) {
  if (!b || !stages.has(b.stage) || !Number.isSafeInteger(b.durationMs) || b.durationMs < 0
      || b.durationMs > 99999999 || !['passed', 'failed'].includes(b.outcome)
      || typeof b.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.id)
      || !(b.inputs === null || (typeof b.inputs === 'string' && /^[a-f0-9]{64}$/.test(b.inputs)))) return null;
  const { stage, id, outcome, durationMs, inputs } = b;
  return { stage, id, outcome, durationMs, inputs };
}

// Release jobs have no session argument. Only the actual merge of the
// measured first-version session qualifies. Renames are excluded by caller.
async function job(pool, appId, sessionId, stage, sha) {
  if (!['staging_test', 'preview', 'release', 'release_test'].includes(stage) || !/^[a-f0-9]{40}$/.test(sha)) return null;
  try {
    const { rows: [row] } = await pool.query(
      `SELECT r.id, s.id AS session_id
         FROM apps a JOIN homeroom_bot_first_versions f ON f.app_id=a.id AND f.user_id=a.created_by
         JOIN homeroom_bot_runs r ON r.app_id=a.id AND r.issue_number=f.issue_number
         JOIN chat_sessions s ON s.app_id=a.id AND s.id=r.build_session_id
        WHERE a.id=$1 AND a.framework=2 AND a.tables_starter='react-vite'
          AND f.bot_builds AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $2) AND r.mode='live'
          AND CASE WHEN $3 IN ('release','release_test') THEN s.merge_commit_sha=$4 AND s.status='merged'
                   ELSE s.id=$5 AND s.status NOT IN ('merged','archived') END`,
      [appId, VARIANT, stage, sha, sessionId]);
    if (!row) return null;
    const measure = await require('./journey').forRun(pool, appId, row.id);
    if (!measure) return null;
    return async stdout => {
      // The wrapper invokes app test or the release worker once. Reject
      // ambiguous output instead of counting arbitrary lines as more jobs.
      if (Buffer.isBuffer(stdout)) stdout = stdout.toString();
      if (typeof stdout !== 'string') return;
      const lines = stdout.match(/^__HR_VITE__ .*$/gm) || [];
      const build = lines.length === 1 && parse(lines[0], stage);
      if (build) await measure(row.session_id, 'vite_build', sha, null, build);
    };
  } catch { return null; }
}

async function testJob(pool, appId, sessionId, sha) {
  const main = sessionId === 'main-' + appId;
  return job(pool, appId, main ? null : sessionId, main ? 'release_test' : 'staging_test', sha);
}

function summarize(events) {
  const groups = new Map();
  for (const e of events) {
    if (e.kind !== 'vite_build') continue;
    const { stage, revision, inputs } = e;
    const key = JSON.stringify([stage, revision, inputs]);
    const group = groups.get(key) || { stage, revision, inputs, count: 0, failed: 0, durationMs: 0 };
    group.count++;
    if (e.outcome === 'failed') group.failed++;
    group.durationMs += e.durationMs;
    groups.set(key, group);
  }
  return [...groups.values()];
}

module.exports = { parse, valid, job, testJob, summarize };
