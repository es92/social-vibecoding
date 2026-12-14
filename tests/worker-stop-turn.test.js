// #889: the in-container stop procedure, and why it exists.
//
// The turn runs as a detached `docker exec` wrapper:
//   sh -c 'run-cc.sh > "$TURN_JOURNAL" 2>&1; echo "__USERNODE_EXIT__ $?" >> …'
// The kill walks /proc for anything matching (claude|run-cc.sh) — which
// includes that wrapper shell, since its cmdline contains the run-cc.sh
// path. So the wrapper dies before it can ever write its own exit marker,
// and the host-side journal consumer (a `tail -f` that never exits on its
// own) was left to discover the death via its 10s/2-strike liveness
// watchdog: a measured 18.8s of dead air in production between the click
// and the chat unwinding.
//
// stopTurn therefore writes the marker itself, and these tests pin the
// three properties that make that safe and fast:
//   1. ONE exec, and the order within it: TERM → wait → KILL → marker.
//      Killing before appending is what stops the marker interleaving with
//      a half-written agent line (the wrapper's stdout fd is gone by then).
//   2. The marker goes to the journal the host recorded for THIS turn, with
//      an in-container discovery fallback when the registry doesn't know it.
//   3. Feeding that marker through the real parseLine resolves the watch
//      state the same way a natural exit does.
//
// Run with: node --test tests/worker-stop-turn.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

// #937: the tests that drive a FULL execInWorker dispatch reach
// mintWorkerJwt, which refuses to run unsecreted. (The gated tests never
// get that far — which is itself the point: the pre-dispatch check sits
// ahead of the JWT mint and the prompt write, so a stop that has already
// landed costs nothing at all.)
process.env.WORKER_JWT_SECRET = process.env.WORKER_JWT_SECRET || 'test-worker-secret';

function stub(id, exports) {
  require.cache[id] = { id, filename: id, loaded: true, exports, paths: [] };
}

// Load worker.js against a fake docker + logger so no daemon is involved.
// Returns the module plus the recorded `docker.execFileAsync` calls.
//
// #937: `opts.onExec` lets a test react to a recorded call — used to
// simulate a stop landing DURING the dispatch round-trip. `opts.journal`
// installs a fake `child_process.spawn` so _consumeJournal's `tail -f`
// resolves immediately off canned lines instead of shelling out.
// `opts.onPromptWrite` and `opts.onActiveTurnRead` run while the dispatch
// writes its prompt and reads chat_sessions.active_turn, so a test can land
// another turn's claim at either point of the race.
function loadWorker({
  onExec = null, journalLines = null, onPromptWrite = null, onActiveTurnRead = null, queryAnswer = null,
} = {}) {
  const ids = {
    docker: require.resolve('../src/services/docker'),
    publication: require.resolve('../src/services/turn-publication'),
    logger: require.resolve('../src/services/logger'),
    pool: require.resolve('../src/db/pool'),
    subject: require.resolve('../src/services/worker'),
  };
  if (journalLines) ids.childProcess = require.resolve('child_process');
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];

  const calls = [];
  const dbCalls = [];
  const stdinCalls = [];
  const realDocker = require('../src/services/docker');
  stub(ids.docker, {
    ...realDocker,
    execFileAsync: async (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      // A test's onExec may answer for the container (a stop's confirmation).
      const answer = onExec ? await onExec({ cmd, args, opts }) : null;
      return answer || { stdout: '', stderr: '' };
    },
    // execInWorker writes the turn prompt through this one.
    execShellStdin: async (runtimeName, script, opts) => {
      stdinCalls.push({ runtimeName, script, opts });
      if (onPromptWrite) await onPromptWrite({ runtimeName, script, opts });
      return { stdout: '', stderr: '' };
    },
  });
  stub(ids.publication, { captureTarget: async () => ({}), beforeCleanup: async () => {}, eligible: () => false, publish: async ({ result }) => result });
  const noop = () => {};
  stub(ids.logger, { info: noop, warn: noop, error: noop, debug: noop });

  // Full dispatches now require the durable lifecycle write to succeed
  // before docker is invoked. Model that contract in memory so these stop
  // race tests continue to exercise the real lifecycle code without a DB.
  const activeTurns = new Map();
  stub(ids.pool, {
    getPool: () => ({
      query: async (sql, params = []) => {
        dbCalls.push({ sql: String(sql), params });
        const text = String(sql);
        const sessionId = Number(params[0]);
        if (/SELECT active_turn FROM chat_sessions/i.test(text)) {
          if (onActiveTurnRead) await onActiveTurnRead(sessionId);
          return { rows: [{ active_turn: activeTurns.get(sessionId) || null }], rowCount: 1 };
        }
        if (/SET active_turn = \$2::jsonb/i.test(text)) {
          if (activeTurns.has(sessionId)) return { rows: [], rowCount: 0 };
          const turn = JSON.parse(params[1]);
          activeTurns.set(sessionId, turn);
          return { rows: [{ active_turn: turn }], rowCount: 1 };
        }
        if (/SET active_turn = active_turn \|\| \$3::jsonb/i.test(text)) {
          const current = activeTurns.get(sessionId);
          if (!current) return { rows: [], rowCount: 0 };
          const next = { ...current, ...JSON.parse(params[2]) };
          activeTurns.set(sessionId, next);
          return { rows: [{ active_turn: next }], rowCount: 1 };
        }
        const answered = queryAnswer ? queryAnswer(text, params) : null;
        if (answered) return answered;
        if (/SET active_turn = NULL/i.test(text)) {
          if (!activeTurns.has(sessionId)) return { rows: [], rowCount: 0 };
          activeTurns.delete(sessionId);
          return { rows: [{ id: sessionId }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    }),
  });

  if (journalLines) {
    const realCp = require('child_process');
    stub(ids.childProcess, {
      ...realCp,
      spawn: () => {
        const handlers = {};
        const proc = {
          stdout: { on: (ev, fn) => { if (ev === 'data') handlers.data = fn; } },
          stderr: { on: () => {} },
          on: (ev, fn) => { if (ev === 'close') handlers.close = fn; },
          kill: () => {},
        };
        // Feed the canned journal on the next tick, exactly as a real tail
        // would: the consumer stops the moment it parses the exit marker.
        setImmediate(() => {
          handlers.data?.(Buffer.from(`${journalLines.join('\n')}\n`));
          handlers.close?.(0);
        });
        return proc;
      },
    });
  }

  delete require.cache[ids.subject];
  const worker = require('../src/services/worker');

  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k];
      else delete require.cache[id];
    }
    delete require.cache[require.resolve('../src/services/worker')];
  };
  return { worker, calls, dbCalls, stdinCalls, activeTurns, restore };
}

// A warm worker execInWorker will accept a dispatch for.
function warmSession(worker, sessionId) {
  worker.adoptWarmWorker(sessionId, `usernode-worker-${sessionId}`);
}

const DISPATCH_ARGS = {
  mode: 'build',
  prompt: 'do the thing',
  systemPrompt: 'authoritative platform conventions',
  model: 'claude-opus-5',
  commitMsg: 'wip',
  branchName: 'dev/test',
};

const isDispatch = (c) => c.args?.[0] === 'exec' && c.args?.[1] === '-d';
const isStopScript = (c) => typeof c.args?.[4] === 'string'
  && c.args[4].includes('__USERNODE_EXIT__ 143');

// ── The script the stop runs inside the container ───────────────────────

test('stop script: TERMs, waits, KILLs, then appends the exit marker', () => {
  const { worker, restore } = loadWorker();
  try {
    const script = worker.buildTurnStopScript('/home/node/.claude/turn-123.log');

    const term = script.indexOf('kill -TERM');
    const wait = script.indexOf('sleep 0.1');
    const kill = script.indexOf('kill -KILL');
    const marker = script.indexOf('__USERNODE_EXIT__ 143');

    assert.ok(term >= 0, 'sends SIGTERM');
    assert.ok(wait > term, 'waits for the SIGTERMed processes after signalling');
    assert.ok(kill > wait, 'escalates to SIGKILL only after the grace window');
    // THE ordering invariant: the marker must be written against a dead
    // turn, or it can interleave with agent output still being flushed.
    assert.ok(marker > kill, 'marker is appended last, after everything is dead');

    // Append, never truncate — a natural exit marker that landed first must
    // survive, and the tail stops at whichever came first either way.
    assert.match(script, /echo "__USERNODE_EXIT__ 143" >> "\$J"/);
    assert.ok(!script.includes('> "$J"\n'), 'never truncates the journal');
    // A stop must never fail loudly; the watchdog is behind it regardless.
    assert.match(script, /exit 0$/);
  } finally { restore(); }
});

test('stop script: targets the recorded journal path, guarded on existence', () => {
  const { worker, restore } = loadWorker();
  try {
    const script = worker.buildTurnStopScript('/home/node/.claude/turn-999.log');
    assert.match(script, /J='\/home\/node\/\.claude\/turn-999\.log'/);
    assert.match(script, /\[ -f "\$J" \]/, 'no marker if the journal vanished');
    assert.ok(!script.includes('ls -t'), 'no discovery needed when the path is known');
  } finally { restore(); }
});

test('stop script includes the Codex request adapter in every signal and liveness check', () => {
  const { worker, restore } = loadWorker();
  try {
    const script = worker.buildTurnStopScript('/home/node/.claude/turn-123.log');
    const patterns = [...script.matchAll(/grep -qE '([^']+)'/g)].map(match => new RegExp(match[1]));
    assert.ok(patterns.length >= 3, 'TERM, liveness and KILL all match the same processes');
    for (const pattern of patterns) {
      assert.match('node /usr/local/bin/codex-openrouter-request.js exec --json', pattern);
      assert.match('codex exec --json', pattern);
      assert.doesNotMatch('tail -f /home/node/.claude/turn-codex-openrouter-request.js.log', pattern);
    }
  } finally { restore(); }
});

test('stop script: discovers the journal in-container when the path is unknown', () => {
  const { worker, restore } = loadWorker();
  try {
    // An adopted worker after a platform restart has no registry journal.
    // The dispatch wrapper rm's stale journals first, so newest-wins is
    // unambiguous.
    const script = worker.buildTurnStopScript(null);
    assert.match(script, /J=\$\(ls -t \/home\/node\/\.claude\/turn-\*\.log 2>\/dev\/null \| head -1\)/);
    assert.match(script, /__USERNODE_EXIT__ 143/);
  } finally { restore(); }
});

// ── stopTurn's exec ─────────────────────────────────────────────────────

test('stopTurn issues exactly one docker exec carrying the stop script', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    await worker.stopTurn(4242);

    assert.equal(calls.length, 1, 'one exec — a stop is latency-critical');
    const { cmd, args, opts } = calls[0];
    assert.equal(cmd, 'docker');
    assert.equal(args[0], 'exec');
    assert.equal(args[1], 'usernode-worker-4242');
    assert.deepEqual(args.slice(2, 4), ['sh', '-c']);
    assert.match(args[4], /kill -TERM/);
    assert.match(args[4], /__USERNODE_EXIT__ 143/);
    // Must outlast the in-container SIGTERM grace, or the exec is cut off
    // before the marker is written and we're back to the 19s watchdog.
    assert.ok(opts.timeout >= 8000, `timeout ${opts.timeout} covers the kill grace`);
  } finally { restore(); }
});

test('stopTurn flags the session so the watchdog tightens its cadence', async () => {
  const { worker, restore } = loadWorker();
  try {
    const before = worker.warmRegistrySnapshot().find((e) => e.sessionId === 777);
    assert.ok(!before?.stopRequestedAt, 'precondition: no stop pending');

    await worker.stopTurn(777);

    const entry = worker.warmRegistrySnapshot().find((e) => e.sessionId === 777);
    assert.ok(entry, 'stopTurn registers the session');
    assert.ok(entry.stopRequestedAt > 0, 'stamped so _consumeJournal can read it');
  } finally { restore(); }
});

test('the web stop gate records intent without runtime I/O or a last-use write', async () => {
  const { worker, calls, dbCalls, restore } = loadWorker();
  try {
    worker.noteStopPending(778);
    assert.ok(worker.getPendingStop(778) > 0);
    assert.deepEqual(calls, []);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(dbCalls, [], 'does not invalidate the queued stop snapshot by marking the worker used');
    const state = await worker.execInWorker(778, { ...DISPATCH_ARGS, logicalTurnId: 'stopped-778' });
    assert.equal(state.exitCode, 143); assert.deepEqual(calls, []);
  } finally { restore(); }
});

test('stopTurn swallows docker failures — the watchdog is the fallback', async () => {
  const ids = {
    docker: require.resolve('../src/services/docker'),
    publication: require.resolve('../src/services/turn-publication'),
    logger: require.resolve('../src/services/logger'),
    subject: require.resolve('../src/services/worker'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];
  try {
    stub(ids.docker, {
      ...require('../src/services/docker'),
      execFileAsync: async () => { throw new Error('daemon unreachable'); },
    });
    const noop = () => {};
    stub(ids.logger, { info: noop, warn: noop, error: noop, debug: noop });
    delete require.cache[ids.subject];
    const worker = require('../src/services/worker');

    await worker.stopTurn(5150); // must not throw

    // The flag is still set, so the 1s/1-strike watchdog bounds the wait
    // even though the marker never got written.
    const entry = worker.warmRegistrySnapshot().find((e) => e.sessionId === 5150);
    assert.ok(entry.stopRequestedAt > 0);
  } finally {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k];
      else delete require.cache[id];
    }
  }
});

// ── The marker, once the consumer reads it ──────────────────────────────

test('the appended marker resolves the watch state like a natural exit', () => {
  const worker = require('../src/services/worker');
  const state = worker.newWatchState();
  assert.equal(state.execExitSeen, false);

  worker.parseLine('__USERNODE_EXIT__ 143', () => {}, state);

  assert.equal(state.execExitSeen, true, 'consumer stops tailing immediately');
  assert.equal(state.exitCode, 143, '128 + SIGTERM — what a docker stop would have produced');
  // NOT a markerless turn: describeMarkerlessExit's "the agent was killed"
  // wording must never surface for a deliberate stop.
  assert.equal(state.markerlessCause, null);
});

// ── #937: the pending-stop record survives the dispatch it guards ───────
//
// The defect these pin: `execInWorker` used to write `stopRequestedAt:
// null` in its dispatch upsert, commented as clearing "any flag a previous
// turn left behind". It could not tell a previous turn's leftover from a
// stop requested for THIS turn two seconds ago — so a stop clicked during
// worker spin-up was erased by the very dispatch it was meant to prevent.
// Production session 2974: clicked at 17:46:09, "Claude Code is running…"
// landed at 17:46:14, and the agent ran until 18:03:59.

test('clearPendingStop / getPendingStop round-trip the record', async () => {
  const { worker, restore } = loadWorker();
  try {
    assert.equal(worker.getPendingStop(8001), null, 'nothing pending initially');

    await worker.stopTurn(8001);
    assert.ok(worker.getPendingStop(8001) > 0, 'stopTurn stamps it');

    worker.clearPendingStop(8001);
    assert.equal(worker.getPendingStop(8001), null, 'and only this clears it');
  } finally { restore(); }
});

test('clearPendingStop on an unknown session does not invent a registry entry', () => {
  const { worker, restore } = loadWorker();
  try {
    worker.clearPendingStop(8002);
    const entry = worker.warmRegistrySnapshot().find((e) => e.sessionId === 8002);
    assert.equal(entry, undefined, 'no phantom warm worker');
  } finally { restore(); }
});

test('a pending stop makes execInWorker skip the dispatch entirely', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    warmSession(worker, 8100);
    worker.noteStopPending(8100);
    const afterStop = calls.length;

    const state = await worker.execInWorker(8100, {
      ...DISPATCH_ARGS,
      agentBackend: 'codex_openrouter',
      logicalTurnId: 'registered-stop-turn-8100',
    });

    // THE assertion: no agent was started. Before this fix the exec ran
    // and the user paid for the whole run they had just cancelled.
    assert.ok(
      !calls.slice(afterStop).some(isDispatch),
      'no `docker exec -d` — the agent must never start'
    );
    // The prompt file isn't even written: the gate is ahead of that work.
    assert.equal(calls.length, afterStop, 'no dispatch-side work at all');

    // And it hands back the shape a genuinely killed turn produces, so the
    // caller's stopped branch and the tail behave identically either way.
    assert.equal(state.execExitSeen, true);
    assert.equal(state.exitCode, 143, '128 + SIGTERM, as a real kill produces');
    assert.equal(state.markerlessCause, null, 'a stop is not a markerless death');
    assert.equal(state.sha, null);
    assert.equal(state.ahead, 0);
    assert.equal(state.turnId, 'registered-stop-turn-8100',
      'the atomically registered owner survives the pre-dispatch stop');
    assert.equal(state.agentBackend, 'codex_openrouter');
  } finally { restore(); }
});

// Change 7490 (9 Oct 2026): attempt registration (startCodexAttempt) writes
// the turn's record in dispatch_pending BEFORE execInWorker. The pending-stop
// gate returned ahead of the try/finally that releases a turn, so a skipped
// dispatch left that record behind; the Homeroom bot's follow-ups never
// finish turns themselves, and the proposal read as running for good.
test('a skipped dispatch releases the record registered for it', async () => {
  const { worker, activeTurns, restore } = loadWorker();
  try {
    warmSession(worker, 8104);
    activeTurns.set(8104, { turnId: 'registered-8104', phase: 'dispatch_pending', journal: '/home/node/.claude/turn-a.log' });
    await worker.stopTurn(8104);

    const state = await worker.execInWorker(8104, {
      ...DISPATCH_ARGS, agentBackend: 'codex_openrouter', logicalTurnId: 'registered-8104',
    });

    assert.equal(state.exitCode, 143, 'still skipped, with the killed-turn shape');
    assert.equal(activeTurns.has(8104), false, 'and its record is cleared, as a finished turn\'s is');
    assert.equal(await worker.finishTurn(8104, { turnId: 'registered-8104' }), true,
      'a caller that finishes the turn itself finds nothing left, and that is fine');
  } finally { restore(); }
});

test('a skipped dispatch hands a tail-holding caller its record, and never touches another turn\'s', async () => {
  const { worker, activeTurns, restore } = loadWorker();
  try {
    warmSession(worker, 8105);
    activeTurns.set(8105, { turnId: 'registered-8105', phase: 'dispatch_pending' });
    await worker.stopTurn(8105);
    await worker.execInWorker(8105, {
      ...DISPATCH_ARGS, agentBackend: 'codex_openrouter', logicalTurnId: 'registered-8105', holdTurnRecord: true,
    });
    assert.equal(activeTurns.get(8105)?.phase, 'tail_pending', 'handed to the tail, as the finally would');

    // A record that is not this attempt's, or has moved past dispatch, stays.
    warmSession(worker, 8106);
    activeTurns.set(8106, { turnId: 'someone-else', phase: 'dispatch_pending' });
    await worker.stopTurn(8106);
    await worker.execInWorker(8106, { ...DISPATCH_ARGS, agentBackend: 'codex_openrouter', logicalTurnId: 'mine-8106' });
    assert.deepEqual(activeTurns.get(8106), { turnId: 'someone-else', phase: 'dispatch_pending' });

    activeTurns.set(8106, { turnId: 'mine-8106', phase: 'executing' });
    assert.equal(await worker.releaseSkippedDispatch(8106, 'mine-8106'), false, 'executing is not a skipped dispatch');
    assert.equal(activeTurns.get(8106).phase, 'executing');
  } finally { restore(); }
});

test('a dispatch cancelled before registration does not invent a durable turn owner', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    warmSession(worker, 8103);
    await worker.stopTurn(8103);
    const afterStop = calls.length;

    const state = await worker.execInWorker(8103, DISPATCH_ARGS);

    assert.equal(calls.length, afterStop, 'the pending stop still prevents every dispatch-side write');
    assert.equal(state.turnId, null,
      'a generated fallback id is not exposed when no active_turn was registered');
    assert.equal(state.agentBackend, 'claude_code');
  } finally { restore(); }
});

// A build runner starts by resetting its checkout. Preserve the earlier
// finished build before any prompt, provider request or runner can run.
test('a new turn pushes the earlier commit before dispatching its runner', async t => {
  let pending = { sha: 'a'.repeat(40), branchName: 'dev/test' };
  const order = [];
  const { worker, restore } = loadWorker({
    journalLines: ['__USERNODE_RESULT__ cc_exit=0 ahead=1 sha=abcdef1 push_ok=1', '__USERNODE_EXIT__ 0'],
    onExec: call => { if (isDispatch(call)) { assert.equal(pending, null); order.push('runner'); } },
    queryAnswer: (sql, params) => {
      if (sql.includes('SELECT sw.unpushed_sha AS sha')) return { rows: pending ? [{ ...pending, active: false }] : [] };
      if (sql.includes('SELECT cs.app_id, cs.user_id, cs.branch_name')) return { rows: [{ branch_name: 'dev/test', repo_url: 'https://github.com/Trusted-Owner/stored-repo.git',
        unpushed_sha: pending?.sha, unpushed_branch_name: pending?.branchName }] };
      if (sql.includes('UPDATE session_workers SET unpushed_sha = NULL')) { assert.equal(params[1], pending.sha); pending = null; }
    },
  });
  t.mock.method(require('../src/services/github-pause'), 'codeChangesPaused', () => false);
  t.mock.method(require('../src/services/github'), 'checkRepoPublic', async () => ({ ok: true, private: false }));
  t.mock.method(require('../src/services/github'), 'getInstallationToken', async () => 'fake-rescue-token');
  t.mock.method(require('../src/services/worker-git-push'), 'push', async () => { order.push('push'); return { sha: 'a'.repeat(40), stderr: '' }; });
  try {
    warmSession(worker, 8314);
    await worker.execInWorker(8314, DISPATCH_ARGS);
    assert.deepEqual(order, ['push', 'runner']);
  } finally { restore(); }
});

test('an unpushed commit refuses a new turn without a runner, charge or retained pending turn', async t => {
  for (const cause of ['github_paused', 'no_token', 'bad_branch', 'transient']) {
    for (const preRegistered of [false, true]) for (const path of ['ensure', 'dispatch']) await t.test(`${cause}, ${path}, own pending turn: ${preRegistered}`, async t => {
      const commit = { sha: 'a'.repeat(40), branchName: cause === 'bad_branch' ? 'bad..branch' : 'dev/test' };
      let activeTurns;
      const fx = loadWorker({ queryAnswer: sql => {
        if (sql.includes('SELECT sw.unpushed_sha AS sha')) {
          const active = activeTurns.get(8315);
          return { rows: [{ ...commit, active: !!active, turn_id: active?.turnId, phase: active?.phase }] };
        }
        if (sql.includes('SELECT cs.app_id, cs.user_id, cs.branch_name')) return { rows: [{ branch_name: commit.branchName,
          repo_url: 'https://github.com/Trusted-Owner/stored-repo.git', unpushed_sha: commit.sha, unpushed_branch_name: commit.branchName }] };
      } });
      ({ activeTurns } = fx);
      t.mock.method(require('../src/services/github-pause'), 'codeChangesPaused', () => cause === 'github_paused');
      t.mock.method(require('../src/services/github'), 'checkRepoPublic', async () => ({ ok: true, private: false }));
  t.mock.method(require('../src/services/github'), 'getInstallationToken', async () => cause === 'no_token' ? null : 'fake-rescue-token');
      t.mock.method(require('../src/services/worker-git-push'), 'push', async () => { throw new Error('Synthetic network outage'); });
      try {
        warmSession(fx.worker, 8315);
        if (preRegistered) activeTurns.set(8315, { turnId: 'new-turn', phase: 'dispatch_pending', journal: '/home/node/.claude/turn-new-turn.log' });
        const attempt = path === 'ensure'
          ? fx.worker.ensureWorker(8315, { branchName: 'dev/test', turnId: 'new-turn' })
          : fx.worker.execInWorker(8315, { ...DISPATCH_ARGS, logicalTurnId: 'new-turn', holdTurnRecord: true });
        await assert.rejects(attempt, err => {
          assert.equal(err.unpushedCommit, true);
          assert.equal(err.permanent, cause !== 'transient');
          assert.equal(err.code, cause === 'transient' ? 'push_failed' : cause);
          assert.match(err.message, /commit aaaaaaaa/);
          assert.ok(err.message.includes(commit.branchName));
          assert.match(err.message, /kept in this session/);
          assert.match(err.message, cause === 'transient' ? /Synthetic network outage/ : cause === 'github_paused' ? /GitHub.*paused/ : cause === 'no_token' ? /no credential/ : /valid git branch/);
          return true;
        });
        assert.equal(activeTurns.has(8315), false, 'only the refused attempt is cleaned up');
        assert.equal(fx.worker.isInFlight(8315), false);
        assert.equal(fx.calls.some(isDispatch), false, 'the runner and its reset never run');
        assert.equal(fx.stdinCalls.length, 0, 'no prompt or paid invocation is prepared');
        assert.equal(fx.dbCalls.some(c => /INSERT INTO (llm_usage|agent_turns)/.test(c.sql)), false);
      } finally { fx.restore(); }
    });
  }
});

test('a rescue-record write failure retains the turn and journal without leaving a physical execution in flight', async () => {
  for (const path of ['dispatch', 'dispatch-held', 'adopt']) {
    const { worker, calls, activeTurns, restore } = loadWorker({
      journalLines: ['__USERNODE_RESULT__ cc_exit=0 ahead=1 sha=abcdef1 push_ok=0', '__USERNODE_EXIT__ 0'],
      queryAnswer: sql => { if (sql.includes('INSERT INTO session_workers (session_id, unpushed_sha')) throw new Error('synthetic record outage'); },
    });
    try {
      const id = 8313; warmSession(worker, id);
      const turnId = 'rescue-record-turn'; const journal = '/home/node/.claude/turn-rescue-record.log';
      if (path === 'adopt') activeTurns.set(id, { turnId, journal, phase: 'executing', mode: 'build' });
      const run = () => path === 'adopt'
        ? worker.resumeTurnFromJournal(id, { turnId, journal, mode: 'build', branchName: 'dev/test' })
        : worker.execInWorker(id, { ...DISPATCH_ARGS, holdTurnRecord: path === 'dispatch-held', logicalTurnId: turnId });
      await assert.rejects(run(), err => err.retainActiveTurn && /synthetic record outage/.test(err.message), path);
      assert.equal(worker.isInFlight(id), false, path);
      assert.ok(activeTurns.has(id), 'the durable record survives for replay');
      assert.equal(calls.some(c => c.args?.includes('rm') && c.args?.includes(activeTurns.get(id).journal)), false, 'the journal survives');
    } finally { restore(); }
  }
});

test('a recovered turn mirrors new BYOK spend onto its exact durable owner', async () => {
  const { worker, dbCalls, restore } = loadWorker({
    journalLines: ['__USERNODE_PHASE__thinking', '__USERNODE_EXIT__ 0'],
  });
  try {
    warmSession(worker, 8102);
    const turnId = '22222222-2222-4222-8222-222222222222';
    await worker.resumeTurnFromJournal(8102, {
      journal: '/home/node/.claude/turn-recovered.log',
      turnId,
      onProgress: () => worker.noteTurnByokSpend(8102, 7),
    });
    // noteTurnByokSpend deliberately mirrors asynchronously.
    await new Promise((resolve) => setImmediate(resolve));

    const mirror = dbCalls.find((call) => call.sql.includes("'{byokCents}'"));
    assert.ok(mirror, 'proxy-observed spend reaches the durable lifecycle update');
    assert.equal(mirror.params[0], 7);
    assert.equal(mirror.params[1], 8102);
    assert.equal(mirror.params[2], turnId, 'never mutates whichever turn happens to be current');
  } finally { restore(); }
});

test('the skipped dispatch leaves the pending stop standing', async () => {
  const { worker, restore } = loadWorker();
  try {
    warmSession(worker, 8101);
    await worker.stopTurn(8101);
    const stampedAt = worker.getPendingStop(8101);

    await worker.execInWorker(8101, DISPATCH_ARGS);

    // The record must outlive the turn it stopped: the caller's post-run
    // stopped-check still reads it, and a second dispatch attempt in the
    // same turn must be refused too.
    assert.equal(worker.getPendingStop(8101), stampedAt, 'untouched');
    assert.equal(worker.warmRegistrySnapshot().find((e) => e.sessionId === 8101).inFlight,
      false, 'and no in-flight turn was registered');
  } finally { restore(); }
});

test('a stop landing DURING the dispatch re-issues the kill', async () => {
  // The residual race the pre-dispatch gate cannot close: the stop arrives
  // in the milliseconds while `docker exec -d` is in flight, so its kill
  // found no turn process. The re-arm fires once the registry knows this
  // turn's journal path, which is what makes the marker land.
  let worker; const confirmations = [];
  const interrupts = require('../src/services/worker-interrupt');
  const originalConfirm = interrupts.confirmDispatchedStop;
  interrupts.confirmDispatchedStop = async (_pool, target) => { confirmations.push(target); };
  const { calls, restore, worker: w } = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 143'],
    onExec: async ({ args }) => {
      // Simulate the click landing between `exec -d` being issued and it
      // returning — stamp the record the way POST /stop would.
      if (args[0] === 'exec' && args[1] === '-d') worker.noteStopPending(8200, 'root');
    },
  });
  worker = w;
  try {
    warmSession(worker, 8200);

    await worker.execInWorker(8200, DISPATCH_ARGS);

    const dispatchIdx = calls.findIndex(isDispatch);
    assert.ok(dispatchIdx >= 0, 'this turn really did dispatch');
    const killsAfter = calls.slice(dispatchIdx + 1).filter(isStopScript);
    assert.ok(
      killsAfter.length >= 1,
      'the kill is re-issued once the turn is actually running'
    );
    // The re-issued kill must still carry the full ordered script — the
    // TERM → wait → KILL → marker invariant the tests above pin.
    const script = killsAfter[0].args[4];
    assert.ok(script.indexOf('kill -TERM') < script.indexOf('kill -KILL'));
    assert.ok(script.indexOf('kill -KILL') < script.indexOf('__USERNODE_EXIT__ 143'));
    // Targeted at THIS turn's journal, not a discovery fallback — that is
    // the whole point of re-arming after dispatch rather than before.
    assert.match(script, /J='\/home\/node\/\.claude\/turn-[A-Za-z0-9-]+\.log'/,
      'the kill targets this UUID-safe logical turn journal');
    assert.equal(confirmations.length, 1);
    assert.equal(confirmations[0].sessionId, 8200);
    assert.equal(confirmations[0].by, 'root', 'the real stopper reaches the system backstop');
    assert.equal(confirmations[0].journal, `/home/node/.claude/turn-${confirmations[0].turnId}.log`);
    assert.ok(script.includes(confirmations[0].journal), 'the durable backstop targets the same dispatched job');
  } finally { interrupts.confirmDispatchedStop = originalConfirm; restore(); }
});

test('with no stop pending, a dispatch proceeds and issues no kill', async () => {
  const { worker, calls, restore } = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 0'],
  });
  try {
    warmSession(worker, 8300);

    await worker.execInWorker(8300, DISPATCH_ARGS);

    const dispatch = calls.find(isDispatch);
    assert.ok(dispatch, 'the ordinary path still dispatches');
    assert.ok(dispatch.args.includes('COMMIT_MSG=wip'),
      'the requested commit message reaches the runner as non-secret configuration');
    assert.ok(!calls.some(isStopScript), 'and nothing kills a healthy turn');
  } finally { restore(); }
});

test('a hosted Claude build cannot dispatch without authoritative system context', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    warmSession(worker, 8302);

    await assert.rejects(
      () => worker.execInWorker(8302, { ...DISPATCH_ARGS, systemPrompt: null }),
      /hosted Claude build requires systemPrompt/
    );

    assert.equal(calls.length, 0, 'validation fails before either context file or the provider is touched');
  } finally { restore(); }
});

// Every shots turn runs on Claude Code. An OpenRouter evidence
// turn, on either harness, is refused before a token is minted, a context
// file is written, or the provider is touched.
test('a shots turn on an OpenRouter backend is refused before anything is dispatched', async () => {
  const { worker, calls, restore } = loadWorker({ journalLines: ['__USERNODE_EXIT__ 0'] });
  try {
    for (const [sessionId, agentHarness] of [[8304, null], [8305, 'codex'], [8306, 'claude']]) {
      warmSession(worker, sessionId);
      await assert.rejects(
        () => worker.execInWorker(sessionId, {
          mode: 'shots',
          prompt: 'open the run context',
          systemPrompt: 'Shots agent contract.',
          branchName: 'dev/test',
          agentBackend: 'codex_openrouter',
          agentHarness,
          agentModel: 'z-ai/glm-5.3-flash',
          agentModelMetadata: { supportsTools: true },
          openrouterApiKey: 'sk-or-must-not-appear-in-argv',
          shotsRunId: '1'.repeat(32),
          shotsOrigins: { base: 'http://base.test/', head: 'http://head.test/' },
          shotsAuthTokens: { member: 'member', read_only_admin: 'admin', full_admin: 'full-admin' },
        }),
        /execInWorker: shots turns run on Claude Code/,
        String(agentHarness),
      );
    }
    assert.equal(calls.length, 0, 'validation fails before either context file or the provider is touched');
  } finally { restore(); }
});

test('a shots turn refuses a clip size that is not WIDTHxHEIGHT before anything is dispatched', async () => {
  const { worker, calls, restore } = loadWorker({ journalLines: ['__USERNODE_EXIT__ 0'] });
  try {
    warmSession(worker, 8307);
    for (const shotsClipSize of ['390', '390x844 --flag', '0x844', 12]) {
      await assert.rejects(
        () => worker.execInWorker(8307, {
          mode: 'shots',
          prompt: 'open the run context',
          systemPrompt: 'Shots agent contract.',
          branchName: 'dev/test',
          agentBackend: 'claude_code',
          model: 'claude-sonnet-5-5',
          shotsRunId: '1'.repeat(32),
          shotsOrigins: { base: 'http://base.test/', head: 'http://head.test/' },
          shotsAuthTokens: { member: 'member', read_only_admin: 'admin', full_admin: 'full-admin' },
          shotsRecordClips: true,
          shotsClipSize,
        }),
        /execInWorker: shots clip size must be WIDTHxHEIGHT/,
        String(shotsClipSize),
      );
    }
    assert.equal(calls.length, 0);
  } finally { restore(); }
});

// A persona with a phone screen gets a phone browser beside its desktop one
// (worker/write-shots-mcp-config.js reads SHOTS_PHONE_PERSONAS).
test('a shots turn names the personas that get a phone browser, and refuses anything else', async () => {
  const { worker, calls, restore } = loadWorker({ journalLines: ['__USERNODE_EXIT__ 0'] });
  const shots = (extra) => ({
    mode: 'shots',
    prompt: 'open the run context',
    systemPrompt: 'Shots agent contract.',
    branchName: 'dev/test',
    agentBackend: 'claude_code',
    model: 'claude-sonnet-5-5',
    shotsRunId: '1'.repeat(32),
    shotsOrigins: { base: 'http://base.test/', head: 'http://head.test/' },
    shotsAuthTokens: { member: 'member', read_only_admin: 'admin', full_admin: 'full-admin' },
    ...extra,
  });
  try {
    warmSession(worker, 8309);
    for (const bad of [
      { shotsPhonePersonas: ['admin'] }, { shotsPhonePersonas: ['member', '../state'] },
      { shotsPhonePersonas: 'member' }, { shotsPhonePersonas: null },
      { shotsRecordClips: true, shotsPhoneClipSize: '390' },
    ]) {
      await assert.rejects(() => worker.execInWorker(8309, shots(bad)),
        /execInWorker: shots (?:phone personas must be a list of personas|clip size must be WIDTHxHEIGHT)/,
        JSON.stringify(bad));
    }
    assert.equal(calls.length, 0, 'refused before anything is dispatched');

    await worker.execInWorker(8309, shots({
      shotsRecordClips: true, shotsClipSize: '1280x800', shotsPhoneClipSize: '390x844',
      shotsPhonePersonas: ['member', 'guest', 'member'],
    }));
    const dispatch = calls.find(isDispatch);
    assert.ok(dispatch, 'a valid shots turn dispatches');
    assert.ok(dispatch.args.includes('SHOTS_PHONE_PERSONAS=["member","guest"]'));
    assert.ok(dispatch.args.includes('SHOTS_CLIP_SIZE=1280x800'));
    assert.ok(dispatch.args.includes('SHOTS_PHONE_CLIP_SIZE=390x844'));
    // Stills at the screen's own density only when the run asks
    // (services/shots-density.js): every other shots turn says so too.
    assert.ok(dispatch.args.includes('SHOTS_DEVICE_DENSITY=0'));
    calls.length = 0;
    await worker.execInWorker(8309, shots({ shotsDeviceDensity: true }));
    assert.ok(calls.find(isDispatch).args.includes('SHOTS_DEVICE_DENSITY=1'));
  } finally { restore(); }
});

test('a complete resume fallback is accepted only for a resumed hosted-Claude build', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    warmSession(worker, 8303);
    await assert.rejects(
      () => worker.execInWorker(8303, {
        ...DISPATCH_ARGS,
        resumeFallbackPrompt: 'complete prompt with full spec',
      }),
      /resumeFallbackPrompt requires resumeSessionId/,
    );

    warmSession(worker, 8304);
    await assert.rejects(
      () => worker.execInWorker(8304, {
        mode: 'build',
        prompt: 'compact prompt',
        resumeFallbackPrompt: 'complete prompt with full spec',
        resumeSessionId: 'codex-thread',
        branchName: 'dev/openrouter-test',
        agentBackend: 'codex_openrouter',
      }),
      /resumeFallbackPrompt is only supported for Claude turns/,
    );

    assert.equal(calls.length, 0,
      'invalid fallback transport fails before context files or a provider are touched');
  } finally { restore(); }
});

// The Homeroom bot's nudge (homeroom-bot-live.js buildTurnRunner) resumes
// a build's conversation with a short prompt; when Claude Code cannot resume
// it, run-cc.sh starts afresh, and must do so from the whole build prompt,
// on OpenRouter as on Anthropic.
test('a resumed Claude Code build on OpenRouter carries its complete fresh fallback to the runner', async () => {
  const { worker, calls, restore } = loadWorker({ journalLines: ['__USERNODE_EXIT__ 0'] });
  const env = (dispatch, name) => dispatch.args.find((a) => typeof a === 'string' && a.startsWith(`${name}=`));
  try {
    const args = {
      mode: 'build',
      prompt: 'the nudge',
      resumeSessionId: 'claude-session-1',
      branchName: 'dev/openrouter-test',
      agentBackend: 'codex_openrouter',
      agentHarness: 'claude',
      agentModel: 'z-ai/glm-5.3-flash',
      openrouterApiKey: 'sk-or-must-not-appear-in-argv',
      openrouterApiBase: 'https://openrouter.ai/api/v1',
    };
    warmSession(worker, 8311);
    await worker.execInWorker(8311, { ...args, resumeFallbackPrompt: 'the whole build prompt, then the nudge' });
    const withFallback = calls.filter(isDispatch).at(-1);
    // #4575: the turn's own file, named by its id, never a path another
    // turn on the session shares.
    assert.match(env(withFallback, 'RESUME_FALLBACK_PROMPT_FILE'),
      /^RESUME_FALLBACK_PROMPT_FILE=\/home\/node\/\.claude\/turn-resume-fallback-prompt-[A-Za-z0-9-]+\.txt$/);
    assert.equal(env(withFallback, 'CLAUDE_RESUME_SESSION_ID'), 'CLAUDE_RESUME_SESSION_ID=claude-session-1');

    warmSession(worker, 8312);
    await worker.execInWorker(8312, args);
    assert.equal(env(calls.filter(isDispatch).at(-1), 'RESUME_FALLBACK_PROMPT_FILE'), 'RESUME_FALLBACK_PROMPT_FILE=',
      'every other OpenRouter turn has none');
  } finally { restore(); }
});

test('Codex dispatch forwards OpenRouter model metadata without exposing its key in argv', async () => {
  const { worker, calls, restore } = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 0'],
  });
  try {
    warmSession(worker, 8301);
    await worker.execInWorker(8301, {
      mode: 'scout',
      prompt: 'inspect the repository',
      branchName: 'dev/openrouter-test',
      agentBackend: 'codex_openrouter',
      agentModel: '~deepseek/deepseek-v4-flash-latest',
      agentReasoningEffort: 'medium',
      agentModelMetadata: {
        name: 'DeepSeek V4 Flash Latest',
        contextWindow: 1_048_576,
        maxOutputTokens: 131_072,
        supportsReasoning: true,
        reasoningEfforts: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsImages: true,
      },
      openrouterApiKey: 'sk-or-must-not-appear-in-argv',
      openrouterApiBase: 'https://openrouter.ai/api/v1',
    });

    const dispatch = calls.find(isDispatch);
    assert.ok(dispatch, 'Codex turn was dispatched');
    for (const expected of [
      'AGENT_MODEL=~deepseek/deepseek-v4-flash-latest',
      'AGENT_MODEL_NAME=DeepSeek V4 Flash Latest',
      'AGENT_MODEL_CONTEXT_WINDOW=1048576',
      'AGENT_MODEL_MAX_OUTPUT_TOKENS=131072',
      'AGENT_MODEL_SUPPORTS_REASONING=1',
      'AGENT_MODEL_REASONING_EFFORTS=low,medium,high',
      'AGENT_MODEL_SUPPORTS_TOOLS=1',
      // #3426: the catalog builder declares image input from this.
      'AGENT_MODEL_SUPPORTS_IMAGES=1',
    ]) {
      assert.ok(dispatch.args.includes(expected), `${expected} reaches the runner`);
    }
    // Text only unless the catalog said images, on both OpenRouter runtimes.
    const workerSrc = require('node:fs').readFileSync(require.resolve('../src/services/worker'), 'utf8');
    assert.equal((workerSrc.match(/safeEnv\.AGENT_MODEL_SUPPORTS_IMAGES = agentModelMetadata\?\.supportsImages === true \? '1' : '';/g) || []).length, 2);
    // #3557: PDFs only on the Claude Code runtime, whose Read tool sends them.
    assert.equal((workerSrc.match(/safeEnv\.AGENT_MODEL_SUPPORTS_FILES = agentModelMetadata\?\.supportsFiles === true \? '1' : '';/g) || []).length, 1);
    assert.ok(dispatch.args.includes('OPENROUTER_API_KEY'),
      'Docker copies the secret from the host environment by name');
    assert.ok(!dispatch.args.some((arg) => String(arg).includes('sk-or-must-not-appear-in-argv')),
      'the OpenRouter key value never enters docker argv');
  } finally { restore(); }
});


test('immediate Stop kills the process tree without a TERM grace window and confirms before the journal marker', () => {
  const { worker, restore } = loadWorker();
  try {
    const script = worker.buildTurnStopScript('/tmp/turn.log', { force: true });
    assert.doesNotMatch(script, /kill -TERM/);
    assert.ok(script.indexOf('kill -STOP') < script.indexOf('kill -KILL'), 'freeze before collecting descendants');
    assert.match(script, /PPid:/, 'tool subprocesses are included');
    assert.ok(script.indexOf('kill -KILL') < script.indexOf('__USERNODE_EXIT__ 137'));
    assert.ok(script.indexOf('exit 75') < script.indexOf('__USERNODE_EXIT__ 137'), 'a live survivor is an error, never a fake exit');
  } finally { restore(); }
});

test('immediate stop errors reach the caller, and its remote command has a short timeout', async () => {
  const { worker, calls, restore } = loadWorker({ onExec: async () => { throw new Error('runtime unavailable'); } });
  try {
    await assert.rejects(worker.stopTurn(4242, { force: true }), /runtime unavailable/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].opts.timeout, 5000);
    assert.match(calls[0].args[4], /kill -KILL/);
    assert.doesNotMatch(calls[0].args[4], /kill -TERM/);
  } finally { restore(); }
});

// #4575: the before & after shots lost a race with the Homeroom bot's turn
// on the same session. The bot's turn held chat_sessions.active_turn, the
// shots dispatch wrote its prompt and then could not claim the session, and
// the card read "execInWorker: durable active turn could not be persisted".
test('a dispatch that loses the session to another turn says why, and leaves the winner alone', async () => {
  const { worker, calls, stdinCalls, activeTurns, restore } = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 0'],
  });
  try {
    warmSession(worker, 8330);
    // The winner: its durable record, and the in-memory state a previous
    // turn left on the registry (its journal and mode).
    const winner = { turnId: 'bot-turn-1', phase: 'executing', mode: 'build',
      journal: '/home/node/.claude/turn-bot-turn-1.log' };
    activeTurns.set(8330, winner);
    worker._registryUpsertForTests(8330, {
      activeTurnMode: 'build', journal: winner.journal, activeTurnId: winner.turnId,
    });

    await assert.rejects(
      () => worker.execInWorker(8330, {
        ...DISPATCH_ARGS, mode: 'build', logicalTurnId: 'shots-turn-1',
      }),
      (err) => {
        assert.equal(err.code, 'durable_turn_persist_failed');
        assert.equal(err.persistCode, 'session_busy');
        assert.equal(err.sessionBusy, true);
        assert.match(err.message, /another turn already owns this session/);
        return true;
      },
    );

    assert.deepEqual(activeTurns.get(8330), winner, 'the winner keeps the session');
    const own = worker.turnPromptPaths('shots-turn-1');
    // The loser wrote only its own files, never the shared prompt path.
    const written = stdinCalls.map((c) => c.script).join('\n');
    assert.match(written, new RegExp(`> ${own.prompt}\n`));
    assert.match(written, new RegExp(`> ${own.system}\n`));
    assert.doesNotMatch(written, new RegExp(`> ${worker.TURN_PROMPT_PATH}\n`));
    assert.doesNotMatch(written, new RegExp(`> ${worker.TURN_SYSTEM_PROMPT_PATH}\n`));
    // ...and removed them again, since no turn will read them.
    const rm = calls.find((c) => c.args?.[0] === 'exec' && c.args.includes('rm'));
    assert.ok(rm && rm.args.includes(own.prompt) && rm.args.includes(own.system));
    assert.ok(!calls.some(isDispatch), 'nothing was dispatched');
    assert.equal(worker.isInFlight(8330), false);
    // The in-memory record the dispatch replaced is put back: a Stop still
    // writes its marker to the winner's own journal.
    await worker.stopTurn(8330);
    const stop = calls.find(isStopScript);
    assert.ok(stop && stop.args[4].includes(winner.journal),
      'the stop targets the journal the losing dispatch would have wiped');
  } finally { restore(); }
});

// Session 8599: a sync-on-resume and a build turn dispatched on the same
// worker together. The build claimed the session; the sync, backing out,
// wrote `inFlight: false` over the build's registry entry, and the idle
// sweep (which skips only in-flight workers) evicted the worker five minutes
// later with the build still running. The loser may back out after the
// winner's claim landed on the registry before its own, or after.
function raceTwoDispatches(sessionId, winnerClaims) {
  const winner = { turnId: 'build-turn-1', phase: 'executing', mode: 'build',
    journal: '/home/node/.claude/turn-build-turn-1.log' };
  let worker = null;
  let activeTurns = null;
  let claimed = false;
  const claim = () => {
    if (claimed) return;
    claimed = true;
    activeTurns.set(sessionId, winner);
    worker._registryUpsertForTests(sessionId, {
      inFlight: true, activeTurnMode: 'build', journal: winner.journal, activeTurnId: winner.turnId,
    });
  };
  const loaded = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 0'],
    // Before the loser's own registry claim...
    onPromptWrite: winnerClaims === 'before' ? claim : null,
    // ...or between it and the loser's active_turn read.
    onActiveTurnRead: winnerClaims === 'after' ? claim : null,
  });
  ({ worker, activeTurns } = loaded);
  return { ...loaded, winner };
}

for (const winnerClaims of ['before', 'after']) {
  test(`a dispatch that loses the session leaves the running turn in flight (winner claims ${winnerClaims})`, async () => {
    const { worker, activeTurns, winner, restore } = raceTwoDispatches(8599, winnerClaims);
    try {
      warmSession(worker, 8599);
      await assert.rejects(
        () => worker.execInWorker(8599, { ...DISPATCH_ARGS, mode: 'sync', logicalTurnId: 'sync-turn-1' }),
        (err) => err.sessionBusy === true,
      );
      assert.deepEqual(activeTurns.get(8599), winner, 'the winner keeps the session');
      assert.equal(worker.isInFlight(8599), true, 'the running turn is still in flight');
      const [meta] = worker.warmRegistrySnapshot().filter((m) => m.sessionId === 8599);
      assert.equal(meta.inFlight, true, 'so the idle sweep leaves its worker alone');
      assert.equal(worker.getActiveTurnMode(8599), 'build');
    } finally { restore(); }
  });
}

test('concurrent turns on one session write their prompts to different files', () => {
  const worker = require('../src/services/worker');
  const a = worker.turnPromptPaths('11111111-1111-4111-8111-111111111111');
  const b = worker.turnPromptPaths('22222222-2222-4222-8222-222222222222');
  assert.notEqual(a.prompt, b.prompt);
  assert.notEqual(a.system, b.system);
  assert.notEqual(a.resumeFallback, b.resumeFallback);
  for (const path of Object.values(a)) {
    assert.match(path, /^\/home\/node\/\.claude\/turn-[a-z-]+-11111111-1111-4111-8111-111111111111\.txt$/);
    // The dispatch wrapper's `rm -f turn-*.log` must never reach a prompt.
    assert.doesNotMatch(path, /\.log$/);
  }
  // An id that is not path-safe falls back to the fixed paths.
  assert.equal(worker.turnPromptPaths('../x').prompt, worker.TURN_PROMPT_PATH);
});

// ── Stopping a turn workflow work started (src/workflow/turn-stop.ts) ───
// A machine's turn.stop kills the turn by its journal, so it can run in any
// process (the registry entry is only the web process's). The fence is what
// makes that safe: a kill that arrives after the turn ended, and another
// turn began on the same worker, finds a newer journal and stops nothing.

const JOURNAL = '/home/node/.claude/turn-owned-1.log';
const ownedTurn = (o = {}) => ({
  turnId: 'owned-1', phase: 'executing', mode: 'build', journal: JOURNAL,
  owner: { machine: 'proposal', key: 'session:8400', kind: 'branch.sync', workKey: 'sync:1', workId: 7 }, ...o,
});

test('a stop by journal is fenced on the newest journal in the worker, and says what it found', async () => {
  let stdout = '__USERNODE_STOP_CONFIRMED__';
  const { worker, calls, restore } = loadWorker({ onExec: async () => ({ stdout, stderr: '' }) });
  try {
    await assert.rejects(worker.stopTurnByJournal(8400, null), /journal path is required/);
    await assert.rejects(worker.stopTurnByJournal(8400, "/home/node/.claude/turn-x.log'; rm -rf /"), /journal path is required/);
    assert.equal(calls.length, 0, 'nothing is run without a journal path it can quote');

    assert.equal(await worker.stopTurnByJournal(8400, JOURNAL), 'stopped');
    const script = calls[0].args[4];
    assert.match(script, /ls -t \/home\/node\/\.claude\/turn-\*\.log/);
    assert.ok(script.indexOf(`[ "$N" = '${JOURNAL}' ]`) < script.indexOf('kill -KILL'), 'the fence comes before any kill');
    // A substitution that failed (no process slot left to fork) is the
    // exec's failure, never an empty answer read as "not current".
    assert.match(script, /head -1\) \|\| exit \$\?; \[ "\$N" = /);

    stdout = '__USERNODE_STOP_NOT_CURRENT__';
    assert.equal(await worker.stopTurnByJournal(8400, JOURNAL), 'not_current');
    stdout = '';
    await assert.rejects(worker.stopTurnByJournal(8400, JOURNAL), (err) => err.code === 'stop_unconfirmed');
  } finally { restore(); }
});

test('a stop by journal on a session with no worker stops nothing, and does not fail', async () => {
  const { worker, restore } = loadWorker({ onExec: async () => { throw new Error('Error: No such container: usernode-worker-8401'); } });
  try {
    assert.equal(await worker.stopTurnByJournal(8401, JOURNAL), 'not_current');
  } finally { restore(); }
});

test('ordinary journal stop preserves TERM grace and fences the journal before signalling', async () => {
  const { worker, calls, restore } = loadWorker();
  try {
    assert.equal(await worker.stopTurnByJournal(8402, JOURNAL, { force: false, timeoutMs: 4321 }), 'signalled');
    const script = calls[0].args[4];
    assert.ok(script.indexOf(`[ "$N" = '${JOURNAL}' ]`) < script.indexOf('kill -TERM'));
    assert.ok(script.indexOf('kill -TERM') < script.indexOf('sleep 0.1'));
    assert.ok(script.indexOf('sleep 0.1') < script.indexOf('kill -KILL'));
    assert.equal(calls[0].opts.timeout, 4321);
  } finally { restore(); }
});

test('a machine stops only its own turn: another machine\'s, a person\'s or another kind is left alone', async () => {
  const { worker, calls, dbCalls, activeTurns, restore } = loadWorker();
  try {
    const stop = (o = {}) => worker.stopOwnedTurn(require('../src/db/pool').getPool(),
      { sessionId: 8402, machine: 'proposal', key: 'session:8400', kinds: ['branch.sync'], by: 'ana', ...o });
    assert.deepEqual(await stop(), { stopped: false, reason: 'no_turn' });
    activeTurns.set(8402, ownedTurn({ owner: undefined }));
    assert.deepEqual(await stop(), { stopped: false, reason: 'not_this_turn' }, 'a person\'s own turn');
    activeTurns.set(8402, ownedTurn({ owner: { ...ownedTurn().owner, machine: 'shots' } }));
    assert.deepEqual(await stop(), { stopped: false, reason: 'not_this_turn' }, 'another machine\'s');
    activeTurns.set(8402, ownedTurn({ owner: { ...ownedTurn().owner, key: 'session:1' } }));
    assert.deepEqual(await stop(), { stopped: false, reason: 'not_this_turn' }, 'another instance\'s');
    activeTurns.set(8402, ownedTurn());
    assert.deepEqual(await stop({ kinds: ['shots.agent'] }), { stopped: false, reason: 'not_this_turn' }, 'another kind of work');
    assert.deepEqual(await stop({ workKey: 'sync:2' }), { stopped: false, reason: 'not_this_turn' },
      'the instance\'s next sync: a stop retried after its own item ended');
    assert.equal(calls.length, 0, 'nothing killed');
    assert.ok(!dbCalls.some((c) => /stopRequestedAt/.test(c.sql)), 'nothing stamped');
    assert.equal(activeTurns.get(8402).stopRequestedAt, undefined);
  } finally { restore(); }
});

test('a machine\'s own turn is stamped stopped by the person, then killed by its journal', async () => {
  const { worker, calls, activeTurns, restore } = loadWorker({ onExec: async () => ({ stdout: '__USERNODE_STOP_CONFIRMED__', stderr: '' }) });
  try {
    activeTurns.set(8403, ownedTurn());
    const out = await worker.stopOwnedTurn(require('../src/db/pool').getPool(),
      { sessionId: 8403, machine: 'proposal', key: 'session:8400', kinds: ['branch.sync'], by: 'ana', release: false });
    assert.deepEqual(out, { stopped: true, reason: 'stopped', turnId: 'owned-1', released: false });
    assert.equal(activeTurns.get(8403).stopRequestedBy, 'ana', 'durable-turn reads it back as stopped by them');
    assert.ok(activeTurns.get(8403).stopRequestedAt);
    assert.equal(calls.length, 1);
    assert.match(calls[0].args[4], new RegExp(`"\\$N" = '${JOURNAL.replace(/[.]/g, '\\.')}'`));
  } finally { restore(); }
});

test('a turn\'s own clock kills it without recording that anybody stopped it', async () => {
  const { worker, calls, activeTurns, restore } = loadWorker({ onExec: async () => ({ stdout: '__USERNODE_STOP_CONFIRMED__', stderr: '' }) });
  try {
    activeTurns.set(8404, ownedTurn());
    const out = await worker.stopOwnedTurn(require('../src/db/pool').getPool(),
      { sessionId: 8404, machine: 'proposal', key: 'session:8400', stamp: false, release: false });
    assert.equal(out.stopped, true);
    assert.equal(activeTurns.get(8404).stopRequestedAt, undefined);
    assert.equal(calls.length, 1);
  } finally { restore(); }
});

// A machine's turn.stop that lands while `docker exec -d` is in flight finds
// no journal to kill and releases the record it stamped. The exec then
// starts a turn with no record and no clock; execInWorker reads the record
// right after the exec, and a held workflow turn whose record is gone (or is
// another turn's) is killed by its own journal.
const isJournalStop = (c) => typeof c.args?.[4] === 'string' && c.args[4].includes('ls -t /home/node/.claude/turn-*.log');
const OWNED = { machine: 'bot-request', key: 'request:7:3', kind: 'bot.look', workKey: 'look:1', workId: '7b0c2f52-1d3e-4c55-9a8e-2f6d1c0e9a11' };

test('a workflow turn whose record a Stop released while its exec was in flight is killed by its journal', async () => {
  let activeTurns;
  const { worker, calls, restore, activeTurns: at } = loadWorker({
    journalLines: ['__USERNODE_EXIT__ 137'],
    onExec: async ({ args }) => {
      if (args[0] === 'exec' && args[1] === '-d') activeTurns.delete(8500);
      if (isJournalStop({ args })) return { stdout: '__USERNODE_STOP_CONFIRMED__', stderr: '' };
      return null;
    },
  });
  activeTurns = at;
  try {
    warmSession(worker, 8500);
    await worker.execInWorker(8500, { ...DISPATCH_ARGS, owner: OWNED, holdTurnRecord: true, onTurnRecord: async () => {} });
    const dispatchIdx = calls.findIndex(isDispatch);
    assert.ok(dispatchIdx >= 0);
    const kills = calls.slice(dispatchIdx + 1).filter(isJournalStop);
    assert.equal(kills.length, 1, 'killed once, by its journal');
    assert.match(kills[0].args[4], /\[ "\$N" = '\/home\/node\/\.claude\/turn-[A-Za-z0-9-]+\.log' \]/);
  } finally { restore(); }
});

test('a workflow turn whose record is still its own and unstamped after the exec is left to run', async () => {
  const { worker, calls, restore } = loadWorker({ journalLines: ['__USERNODE_EXIT__ 0'] });
  try {
    warmSession(worker, 8501);
    await worker.execInWorker(8501, { ...DISPATCH_ARGS, owner: OWNED, holdTurnRecord: true, onTurnRecord: async () => {} });
    assert.ok(calls.some(isDispatch));
    assert.ok(!calls.some(isJournalStop), 'nothing kills a healthy turn');
  } finally { restore(); }
});

// A Stop that lands before the turn's record exists cancels its work item;
// the record the dispatch then writes has no next owner (the item is
// settled), so the refused checkpoint releases it at once. A lost lease
// leaves it for the next attempt, which follows the turn.
test('a workflow turn whose item was cancelled before it dispatched releases its record; a lost lease keeps it', async () => {
  for (const [status, kept] of [['settled', false], ['running', true]]) {
    const { worker, calls, activeTurns, restore } = loadWorker({
      queryAnswer: (sql) => (/FROM wf_work WHERE id::text = \$1/.test(sql) ? { rows: [{ status }], rowCount: 1 } : null),
    });
    try {
      warmSession(worker, 8600);
      await assert.rejects(worker.execInWorker(8600, {
        ...DISPATCH_ARGS, owner: OWNED, holdTurnRecord: true,
        onTurnRecord: async () => { throw Object.assign(new Error('stopped'), { code: 'steps_stopped', stopped: true }); },
      }), /stopped/);
      assert.ok(!calls.some(isDispatch), 'nothing dispatched');
      assert.equal(activeTurns.has(8600), kept, status === 'settled' ? 'released' : 'kept for the next attempt');
    } finally { restore(); }
  }
});

// 14 Dec 2026: #7786's shots browsers filled its worker's process limit, and
// the next run's prompt could not be written (`sh: 2: Cannot fork`). The
// turn fails as the worker's fault, and asks for the worker's replacement
// (worker-eviction.js recoverExhausted decides whether it may).
function withEviction(recoverExhausted) {
  const id = require.resolve('../src/services/worker-eviction');
  const prior = require.cache[id];
  stub(id, { ...require('../src/services/worker-eviction'), recoverExhausted });
  return () => { if (prior) require.cache[id] = prior; else delete require.cache[id]; };
}

test('a turn whose prompt cannot be written in a worker at its process limit asks for its replacement and fails as the worker\'s fault', async () => {
  const asked = [];
  const restoreEviction = withEviction(async (_pool, sid) => { asked.push(sid); return { recovered: true, reason: 'exhausted' }; });
  const { worker, calls, activeTurns, restore } = loadWorker({
    onPromptWrite: async () => { throw new Error('writeTurnPrompt: docker exec exited 2: sh: 2: Cannot fork'); },
  });
  try {
    warmSession(worker, 8350);
    await assert.rejects(worker.execInWorker(8350, { ...DISPATCH_ARGS, logicalTurnId: 'pid-1' }), (err) => {
      assert.equal(err.workerFault, 'pid_exhausted');
      assert.equal(worker.isWorkerStartFailure(err), true, 'the worker\'s fault, which a shots run takes again once');
      assert.match(worker.workerStartReason(err), /no room left for new processes/);
      return true;
    });
    assert.deepEqual(asked, [8350]);
    assert.equal(activeTurns.has(8350), false, 'no turn record is written');
    assert.ok(!calls.some(isDispatch), 'nothing is dispatched');
  } finally { restore(); restoreEviction(); }
});

test('a replacement that fails does not hide why the turn could not start, and other prompt failures ask for none', async () => {
  const asked = [];
  const restoreEviction = withEviction(async (_pool, sid) => { asked.push(sid); throw new Error('lock unavailable'); });
  let failure = 'writeTurnPrompt: docker exec exited 2: sh: 2: Cannot fork';
  const { worker, restore } = loadWorker({ onPromptWrite: async () => { throw new Error(failure); } });
  try {
    warmSession(worker, 8351);
    await assert.rejects(worker.execInWorker(8351, { ...DISPATCH_ARGS, logicalTurnId: 'pid-2' }),
      (err) => err.workerFault === 'pid_exhausted' && /Cannot fork/.test(err.message));
    assert.deepEqual(asked, [8351]);
    failure = 'writeTurnPrompt: docker exec exited 1: disk full';
    await assert.rejects(worker.execInWorker(8351, { ...DISPATCH_ARGS, logicalTurnId: 'pid-3' }),
      (err) => !err.workerFault && /disk full/.test(err.message));
    assert.deepEqual(asked, [8351], 'only a worker at its process limit is replaced');
  } finally { restore(); restoreEviction(); }
});
