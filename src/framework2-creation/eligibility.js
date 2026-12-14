'use strict';

const VARIANT = 'v2-access-a3';

// The old label remains readable by older workers during deployment. A null
// version is never upgraded by a retry or by a later change to the pilot grant.
// Keep the static SQL predicates in journey, preview and Vite reads in
// sync with version(). COALESCE falls back only for unversioned records.
const VERSION = 2;
function version(row) {
  if (row?.creation_contract_version != null) return row.creation_contract_version === VERSION ? VERSION : null;
  return row?.creation_variant === VARIANT ? 1 : null;
}

function reactTables(app) {
  return Number(app?.framework) === 2 && app.tables_starter === 'react-vite';
}

// The create route checks the Admin grant under lock before inserting this
// project. Persist its selection once, including on the post-commit fallback.
// Retries resolve the stored variant without consulting the current grant.
function assignment(app) {
  return reactTables(app) ? VARIANT : null;
}

async function resolve(pool, app, issueNumber = null) {
  if (!reactTables(app)) return null;
  return resolveStored(pool, app.id, issueNumber);
}

// Design threads can supply a minimal app projection. Resolve against the
// actual app, including when its first design precedes the issue link.
async function resolveStored(pool, appId, issueNumber, firstDesign = false) {
  const { rows: [row] } = await pool.query(
    `SELECT f.user_id, f.creation_variant, f.creation_contract_version, a.framework, a.tables_starter
       FROM homeroom_bot_first_versions f JOIN apps a ON a.id = f.app_id
      WHERE f.app_id = $1 AND f.bot_builds AND COALESCE(f.creation_contract_version = 2, f.creation_variant = $2)
        AND ($3::int IS NULL OR f.issue_number = $3 OR ($4 AND f.issue_number IS NULL))`,
    [appId, VARIANT, issueNumber, firstDesign]);
  if (!row || !reactTables(row)) return null;
  const membership = await require('../services/communities').getMembership(pool, { id: appId }, row.user_id);
  return { variant: VARIANT, version: version(row), audience: membership?.is_member ? membership.audience : 'invited' };
}

// Recheck assignment at the tap. A change in membership cannot change the
// policy. Only a card explicitly covering current and future members is valid.
async function current(pool, appId, issueNumber, question) {
  const context = await resolveStored(pool, appId, issueNumber);
  return !!context && (context.version === VERSION
    ? question?.contractVersion === VERSION && question.preset === 'members'
    : !question?.contractVersion) && question?.question === require('./access').statement(question?.solo);
}

async function currentRun(pool, runId, question) {
  const { rows: [run] } = await pool.query(
    'SELECT app_id, issue_number FROM homeroom_bot_runs WHERE id = $1', [runId]);
  return !!run && current(pool, run.app_id, run.issue_number, question);
}

module.exports = { VERSION, version, VARIANT, assignment, resolve, resolveStored, current, currentRun };
