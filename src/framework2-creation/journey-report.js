'use strict';

// Keep the report a projection of narrow facts. In particular, never spread
// events, workflow inputs, review issues, raw metrics or request bodies here.
const { KINDS, SHA, UUID, captureTiming } = require('./journey');
const { KINDS: PREVIEW } = require('./preview-journey');
const vite = require('./vite-builds');
const { version } = require('./eligibility');
const iso = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const sha = value => typeof value === 'string' && SHA.test(value) ? value.toLowerCase() : null;
const ms = (end, start) => end && start && Date.parse(end) >= Date.parse(start) ? Date.parse(end) - Date.parse(start) : null;
const STAGES = new Set(['plan_written', 'go_ahead', 'picked_up', 'spec_started', 'build_started',
  'build_done', 'review_round', 'testing_started', 'first_look_saved']);

function project({ app, runs, stages, sessions, turns, moments, facts, checks }) {
  const receipt = facts.find(e => e.metadata.key === 'request');
  if (!receipt || !UUID.test(receipt.metadata.journeyId)) return null;
  const receivedAt = iso(receipt.created_at);
  const runsById = new Map(runs.filter(r => r.mode === 'live' && r.issue_number != null
    && Number(r.issue_number) === Number(app.issue_number)).map(r => [Number(r.id), r]));
  // An automatic restart can set go_ahead_at to its queue time. Only
  // explicit go-aheads and recorded answers to the A3 plan start this clock.
  const confirmations = stages.filter(e => e.metadata.stage === 'go_ahead' && runsById.has(Number(e.metadata.runId)))
    .map(e => iso(runsById.get(Number(e.metadata.runId)).go_ahead_at) || iso(e.created_at));
  if (app.plan_questions > 0 && app.answers?.length) confirmations.push(iso(app.answered_at));
  const confirmedAt = confirmations.filter(Boolean).sort()[0] || null;
  const rows = new Map();
  const add = (kind, time, run = null, session = null, extra = {}) => {
    const at = iso(time);
    if (!at) return;
    const row = { kind, at, runId: run ? Number(run.id) : null, sessionId: session,
      fromRequestMs: ms(at, receivedAt), fromConfirmationMs: ms(at, confirmedAt), ...extra };
    const key = [kind, row.runId, session, extra.revision, extra.round, extra.checkId, extra.turnId, extra.release, extra.visitId, extra.clientAt, extra.captureId, extra.captureIndex, extra.buildId].join(':');
    if (!rows.has(key) || rows.get(key).at > at) rows.set(key, row);
  };
  add('request_received', receivedAt, null, null, { clientAt: iso(receipt.metadata.clientAt) });
  add('project_created', app.created_at);
  add('answers_recorded', app.answered_at);
  const observed = moments.filter(m => Number(m.user_id) === Number(app.created_by)
    && ['questions_shown', 'submit_tapped'].includes(m.metadata.kind));
  for (const m of observed) add(m.metadata.kind, m.created_at, null, null, { clientAt: iso(m.metadata.clientAt) });
  const shown = [...rows.values()].filter(m => m.kind === 'questions_shown');
  const taps = [...rows.values()].filter(m => m.kind === 'submit_tapped');
  const creatorWaitMs = shown.length === 1 && taps.length === 1
    ? ms(taps[0].clientAt, shown[0].clientAt) : null;

  // The claim counter is process-local. A successful claim links a distinct
  // build session to the run even after an automatic retry replaced its FK.
  const attempts = new Map();
  add('confirmed', confirmedAt);
  for (const run of runsById.values()) {
    if (run.build_session_id) attempts.set(Number(run.build_session_id), run);
  }
  for (const fact of facts) {
    const run = runsById.get(Number(fact.metadata.runId));
    if (run && fact.session_id && fact.metadata.kind === 'allocated') attempts.set(Number(fact.session_id), run);
  }
  for (const stage of stages) {
    const m = stage.metadata;
    if (!STAGES.has(m.stage) || m.stage === 'go_ahead') continue;
    const run = runsById.get(Number(m.runId));
    if (!run && (m.runId != null || !['plan_written', 'first_look_saved'].includes(m.stage))) continue;
    const session = stage.session_id ? Number(stage.session_id) : null;
    if (session && attempts.get(session) !== run) continue;
    const round = Number.isSafeInteger(m.round) ? m.round : null;
    const review = run && session && Number(run.build_session_id) === session && Array.isArray(run.review_rounds_json)
      ? run.review_rounds_json.find(r => r?.round === round) : null;
    add(m.stage, stage.created_at, run, session, round ? { round, revision: sha(review?.sha) } : {});
  }
  for (const fact of facts) {
    const m = fact.metadata;
    const session = Number(fact.session_id);
    const run = attempts.get(session);
    if (!run || Number(m.runId) !== Number(run.id)) continue;
    if (m.kind === 'vite_build') {
      const build = vite.valid(m.build);
      if (!build) continue;
      const { id, stage, inputs, durationMs, outcome } = build;
      add(m.kind, fact.created_at, run, session, {
        revision: sha(m.sha), turnId: UUID.test(m.turnId) ? m.turnId : null,
        buildId: id, stage, inputs, durationMs, outcome,
      });
    } else if (m.kind === 'review_capture') {
      const c = captureTiming(m.capture);
      if (!c) continue;
      // One point per actual execution. A final reuse references the source
      // index without adding another duration. A resume may span downtime.
      add(c.outcome === 'reused' ? 'review_capture_reused' : m.kind, c.end, run, session, {
        revision: sha(m.sha), captureId: c.id, captureIndex: c.index, purpose: c.purpose,
        outcome: c.outcome, recovery: c.recovery, startedAt: c.start,
        elapsedMs: ms(c.end, c.start), workerMs: c.workerMs,
      });
    } else if (PREVIEW.has(m.kind) && sha(m.sha) && (Number.isSafeInteger(m.release) || (m.release === null && m.kind === 'preview_unavailable'))) {
      add(m.kind, fact.created_at, run, session, { revision: sha(m.sha), release: m.release,
        ...(m.kind === 'preview_opened' && ['hub', 'workshop'].includes(m.surface) ? { surface: m.surface } : {}),
        visitId: UUID.test(m.visitId) ? m.visitId : null, clientAt: iso(m.clientAt) });
    } else if (KINDS.has(m.kind)) {
      const accessConflict = m.kind === 'failed' && require('./access').diagnostic(m.accessConflict);
      add(m.kind, fact.created_at, run, session, { revision: sha(m.sha), turnId: UUID.test(m.turnId) ? m.turnId : null,
        ...(accessConflict ? { accessConflict } : {}) });
    }
  }
  for (const item of checks) {
    const session = Number(item.session_id);
    const run = attempts.get(session);
    if (!run || !sha(item.head) || !UUID.test(item.id)) continue;
    const ref = { revision: sha(item.head), checkId: item.id };
    add('checks_requested', item.created_at, run, session, ref);
    add('checks_settled', item.settled_at, run, session, { ...ref,
      result: ['passing', 'failing', 'error', 'skipped'].includes(item.verdict) ? item.verdict : null });
  }
  for (const s of sessions) {
    const session = Number(s.id);
    const run = attempts.get(session);
    if (!run) continue;
    // These are independent workflow timestamps. The bot announces both
    // together, and a rollback can clear live_at.
    const refs = { revision: sha(s.merged_head_sha), mergeCommit: sha(s.merge_commit_sha) };
    add('merged', s.merged_at, run, session, refs);
    add('live', s.live_at, run, session, refs);
  }
  // Review fixes use the same telemetry component. Only the initial build
  // dispatch records a physical turn id, including each provider retry.
  const dispatched = new Set([...rows.values()].filter(e => e.kind === 'build_dispatched' && e.turnId)
    .map(e => e.sessionId + ':' + e.turnId));
  const clocks = [];
  for (const turn of turns) {
    const session = Number(turn.session_id);
    const run = attempts.get(session);
    if (!run || !UUID.test(turn.id) || turn.component !== 'homeroom_bot_build'
      || !dispatched.has(session + ':' + turn.id)) continue;
    // Relative to the worker's clock, not the database turn start.
    const offset = key => Number.isFinite(turn.metrics?.[key]) && turn.metrics[key] >= 0 ? turn.metrics[key] : null;
    clocks.push({ runId: Number(run.id), sessionId: session, turnId: turn.id, attempt: turn.attempt_number ?? null, turnStartedAt: iso(turn.started_at),
      firstEditToolMs: offset('first_file_change_ms'), firstBrowserCallMs: offset('first_browser_call_ms') });
  }
  const events = [...rows.values()].sort((a, b) => a.at.localeCompare(b.at) || JSON.stringify(a).localeCompare(JSON.stringify(b)));
  // Report discovery even if nobody opened the link. Both times use the
  // server clock and include delivery of the visibility observation.
  for (const e of events) {
    if (e.kind !== 'hub_visible') continue;
    const ready = events.find(r => r.kind === 'preview_ready' && r.runId === e.runId
      && r.sessionId === e.sessionId && r.revision === e.revision && r.release === e.release);
    e.readyToVisibleMs = ms(e.at, ready?.at);
  }
  return { id: receipt.metadata.journeyId, appId: Number(app.id), issueNumber: app.issue_number ?? null,
    confirmedAt, creatorWaitMs, events, clocks, viteBuilds: vite.summarize(events), previewVisits: visits(events) };
}

// Server times never subtract a browser clock. Only compare two browser
// observations of this revision. A generic write can come from app code.
function visits(events) {
  return events.filter(e => e.kind === 'preview_opened' && e.visitId).map(start => {
    const revision = events.filter(e => e.runId === start.runId && e.sessionId === start.sessionId
      && e.revision === start.revision && e.release === start.release);
    const find = kind => revision.find(e => e.visitId === start.visitId && e.kind === kind);
    const opened = start;
    // Only the first open can be paired with the one visibility fact.
    const visible = revision.find(e => e.kind === 'preview_opened' && e.surface !== 'hub') === opened
      ? revision.find(e => e.kind === 'workshop_visible' && e.clientAt <= opened.clientAt) : null;
    const hub = revision.find(e => e.kind === 'preview_opened' && e.surface === 'hub') === opened
      ? revision.find(e => e.kind === 'hub_visible' && e.clientAt <= opened.clientAt) : null;
    const origin = opened.surface === 'hub' ? hub : visible;
    const painted = find('preview_painted');
    const write = find('table_write_ok');
    return {
      runId: start.runId, sessionId: start.sessionId, revision: start.revision, release: start.release, visitId: start.visitId,
      readyObservedAt: revision.find(e => e.kind === 'preview_ready')?.at ?? null,
      surface: opened.surface ?? null, hubVisibleAt: hub?.at ?? null,
      workshopVisibleAt: visible?.at ?? null, openedAt: opened?.at ?? null, paintedAt: painted?.at ?? null,
      visibleToOpenMs: ms(opened?.clientAt, origin?.clientAt), openToPaintMs: ms(painted?.clientAt, opened?.clientAt),
      failedAt: find('preview_failed')?.at ?? null, revokedAt: find('preview_revoked')?.at ?? null,
      unavailableAt: find('preview_unavailable')?.at ?? null, writeFailedAt: find('table_write_failed')?.at ?? null,
      writeConfirmedAt: write?.at ?? null, requestToWriteMs: write?.fromRequestMs ?? null,
      confirmationToWriteMs: write?.fromConfirmationMs ?? null,
      creatorFlowCompletedAt: null,
    };
  });
}

async function read(db, rows) {
  const { app } = rows;
  if (!version(app) || !app.bot_builds || Number(app.framework) !== 2 || app.tables_starter !== 'react-vite') return null;
  const { rows: facts } = await db.query(
    `SELECT session_id, created_at, metadata FROM events
       WHERE app_id = $1 AND user_id = $2 AND event_type = 'tables_creation'
       ORDER BY created_at, id LIMIT 201`, [app.id, app.created_by]);
  if (!facts.some(e => e.metadata.key === 'request')) return null;
  const ids = [...new Set([
    ...facts.filter(f => f.metadata.kind === 'allocated').map(f => f.session_id),
    ...rows.runs.map(r => r.build_session_id),
  ].filter(Boolean).map(Number))];
  const { rows: checks } = await db.query(
    `SELECT w.id, s.id AS session_id, w.created_at, w.settled_at, w.input->>'head' AS head,
            w.result #>> '{value,state}' AS verdict
       FROM chat_sessions s JOIN wf_work w ON w.key = 'session:' || s.id::text
      WHERE s.app_id = $1 AND s.id = ANY($2::int[]) AND w.machine = 'preview' AND w.kind = 'checks.run'
      ORDER BY w.created_at, w.id LIMIT 101`, [app.id, ids]);
  const journey = project({ ...rows, facts: facts.slice(0, 200), checks: checks.slice(0, 100) });
  if (journey && (facts.length > 200 || checks.length > 100
    || [rows.turns, rows.runs, rows.sessions, rows.stages, rows.moments].some(group => group[0]?.total > group.length))) journey.truncated = true;
  return journey;
}

module.exports = { project, read };
