'use strict';

// A worker at its process limit (14 Dec 2026: #7786's shots run, Chrome
// holding 842 of its pod's 1,024 threads). Its stop could not fork, the stop
// fence read the failure as "not the current turn", the shots cleanup
// released a turn it never stopped, and the retries' prompts failed with
// `sh: 2: Cannot fork` in the same pod. These pin how the worker reads that
// state, and that nothing reads it as a stop.

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const worker = require('../src/services/worker');
const kubernetes = require('../src/services/kubernetes');

const JOURNAL = '/home/node/.claude/turn-pid-1.log';
const originalRuntime = process.env.WORKER_RUNTIME;
test.beforeEach(() => { process.env.WORKER_RUNTIME = 'kubernetes'; });
test.afterEach(() => {
  if (originalRuntime === undefined) delete process.env.WORKER_RUNTIME;
  else process.env.WORKER_RUNTIME = originalRuntime;
});

// What the Kubernetes exec rejects with (kubernetes.js execInWorker): the
// shell's stderr as the message, its exit code as `code`.
const execFailure = (stderr, code) => Object.assign(new Error(stderr), { stderr, ...(code === undefined ? {} : { code }) });
const CANNOT_FORK = () => execFailure('sh: 2: Cannot fork\n', 2);
// Fewer slots still: the runtime could not start the exec (reproduced with
// `docker run --pids-limit 24`).
const RUNC_EAGAIN = () => execFailure('OCI runtime exec failed: exec failed: unable to start container process: '
  + 'error executing setns process: exit status 1; runc init error(s): nsexec-0[11690]: unable to spawn stage-1: '
  + 'Resource temporarily unavailable');

test('a worker at its process limit is told apart from any other failed exec', () => {
  assert.equal(worker.isPidExhausted(CANNOT_FORK()), true);
  assert.equal(worker.isPidExhausted(RUNC_EAGAIN()), true);
  // The Docker stdin exec says it only in its message.
  assert.equal(worker.isPidExhausted(new Error('writeTurnPrompt: docker exec exited 2: sh: 2: Cannot fork')), true);
  assert.equal(worker.isPidExhausted({ workerFault: 'pid_exhausted' }), true);
  for (const other of [
    execFailure('sh: 2: Cannot fork', 1),
    execFailure('mkdir: cannot create directory: No space left on device', 1),
    Object.assign(new Error('Worker exec timed out after 15000ms'), { code: 'ETIMEDOUT' }),
    Object.assign(new Error('Worker Pod for sv-worker-s1 not found'), { code: 'WORKER_NOT_FOUND' }),
    null, 'Cannot fork',
  ]) assert.equal(worker.isPidExhausted(other), false, String(other?.message || other));
});

test('a stop by journal in a worker at its process limit fails as that, never "not the current turn"', async (t) => {
  for (const failure of [CANNOT_FORK, RUNC_EAGAIN]) {
    t.mock.method(kubernetes, 'execInWorker', async () => { throw failure(); });
    await assert.rejects(worker.stopTurnByJournal(86001, JOURNAL), (err) => err.workerFault === 'pid_exhausted');
    await assert.rejects(worker.stopTurnByJournal(86001, JOURNAL, { force: false }), (err) => err.workerFault === 'pid_exhausted');
    t.mock.restoreAll();
  }
});

// The fence as it runs: with one or two free slots the subshell forks but its
// pipeline cannot, and dash prints `sh: 1: Cannot fork` and gives the
// substitution status 2. That case is stood in for by a substitution that
// fails the same way; the real one was reproduced with
// `docker run --pids-limit 24 debian:bookworm-slim`.
test('the stop fence ends with the substitution\'s failure, and says "not current" only for a real answer', { skip: process.platform === 'win32' }, async (t) => {
  let script = '';
  t.mock.method(kubernetes, 'execInWorker', async (_config, _name, command) => { script = command[2]; return { stdout: '__USERNODE_STOP_CONFIRMED__' }; });
  assert.equal(await worker.stopTurnByJournal(86002, JOURNAL), 'stopped');
  const fence = script.slice(0, script.indexOf('|| { echo __USERNODE_STOP_NOT_CURRENT__; exit 0; }') + 50);
  assert.match(fence, /^N=\$\(ls -t \/home\/node\/\.claude\/turn-\*\.log 2>\/dev\/null \| head -1\) \|\| exit \$\?; /);
  const run = (substitution) => promisify(execFile)('sh', ['-c',
    `${fence.replace('ls -t /home/node/.claude/turn-*.log 2>/dev/null | head -1', substitution)}; echo FENCE_PASSED`])
    .then(({ stdout }) => ({ code: 0, stdout }), (err) => ({ code: err.code, stdout: err.stdout, stderr: err.stderr }));
  const failed = await run(`echo 'sh: 1: Cannot fork' >&2; exit 2`);
  assert.equal(failed.code, 2);
  assert.doesNotMatch(failed.stdout, /NOT_CURRENT|FENCE_PASSED/);
  assert.match(failed.stderr, /Cannot fork/);
  // No journal at all, or a newer one: an answer, so not this turn.
  assert.deepEqual(await run('true'), { code: 0, stdout: '__USERNODE_STOP_NOT_CURRENT__\n' });
  assert.deepEqual(await run('echo /home/node/.claude/turn-newer.log'), { code: 0, stdout: '__USERNODE_STOP_NOT_CURRENT__\n' });
  assert.deepEqual(await run(`echo ${JOURNAL}`), { code: 0, stdout: 'FENCE_PASSED\n' });
});

test('the fork probe says whether the worker can start processes again', async (t) => {
  const answers = [
    [async () => ({ stdout: '__USERNODE_FORKS_OK__\n' }), 'ok'],
    [async () => { throw CANNOT_FORK(); }, 'exhausted'],
    [async () => { throw RUNC_EAGAIN(); }, 'exhausted'],
    [async () => { throw Object.assign(new Error('Worker Pod for sv-worker-s86003 not found'), { code: 'WORKER_NOT_FOUND' }); }, 'gone'],
    // The Deployment is there and its new pod still starting: the exhausted pod is gone.
    [async () => { throw new Error('Worker Pod for sv-worker-s86003 not found'); }, 'gone'],
    [async () => { throw Object.assign(new Error('Worker exec timed out after 10000ms'), { code: 'ETIMEDOUT' }); }, 'unknown'],
    [async () => ({ stdout: '' }), 'unknown'],
  ];
  for (const [answer, expected] of answers) {
    let command = null;
    t.mock.method(kubernetes, 'execInWorker', async (_config, _name, cmd) => { command = cmd; return answer(); });
    assert.equal(await worker.probeWorkerForks(86003), expected);
    assert.match(command[2], /: \| : \| :/, 'more than one fork: a slot or two left is not a healthy worker');
    t.mock.restoreAll();
  }
});

test('an exhausted worker is replaced with its state volume kept, and a deletion not confirmed is an error', async (t) => {
  const deletes = [];
  t.mock.method(require('../src/db/pool'), 'getPool', () => ({ query: async () => ({ rows: [] }) }));
  t.mock.method(kubernetes, 'deleteWorker', async (_config, sid, options) => { deletes.push([sid, options]); });
  worker.adoptWarmWorker(86004, 'sv-worker-s86004');
  await worker.replaceExhaustedWorker(86004);
  assert.deepEqual(deletes, [[86004, { deleteVolume: false, waitGone: true }]]);
  assert.equal(worker.warmRegistrySnapshot().some((e) => e.sessionId === 86004), false, 'the next ensureWorker starts a fresh one');
  t.mock.method(kubernetes, 'deleteWorker', async () => { throw new Error('Worker sv-worker-s86005 is still being deleted after 90 s'); });
  await assert.rejects(worker.replaceExhaustedWorker(86005), /still being deleted/);
});

// The browser servers outlive a Claude Code a TERM stop killed (they are
// its children, not matched themselves) and are reparented out of reach.
// Every stop now ends them too; the busy probe does not count them, so a
// browser left behind never reads as a running turn.
test('the stops end the shots browser servers; the busy probe does not count them', async (t) => {
  const servers = [
    'node /usr/local/bin/shots-browser-observer.js member --browser chromium --headless ',
    'node /usr/local/bin/playwright-mcp --browser chromium --headless ',
    'node /usr/local/bin/shots-mcp.js ',
    'node /usr/local/bin/shots-origin-proxy.js ',
  ];
  const patterns = (script) => [...script.matchAll(/grep -qE '([^']+)'/g)].map((m) => new RegExp(m[1]));
  for (const script of [worker.buildTurnStopScript(JOURNAL), worker.buildTurnStopScript(JOURNAL, { force: true })]) {
    const found = patterns(script);
    assert.ok(found.length >= 1);
    for (const pattern of found) {
      for (const server of servers) assert.match(server, pattern);
      assert.doesNotMatch('tail -f /home/node/.claude/turn-shots-mcp.js.log', pattern);
      assert.doesNotMatch('sleep infinity', pattern);
    }
  }
  let probe = '';
  t.mock.method(kubernetes, 'execInWorker', async (_config, _name, command) => { probe = command[2]; return { stdout: 'idle\n' }; });
  assert.equal(await worker.isWorkerExecuting('sv-worker-s86006'), false);
  const [busy] = patterns(probe);
  assert.match('claude -p --output-format stream-json', busy);
  for (const server of servers) assert.doesNotMatch(server, busy);
});
