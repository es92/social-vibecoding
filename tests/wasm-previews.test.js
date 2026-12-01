// Wasm previews, a pilot (runtime/wasm/README.md): the rules the platform
// shares about a preview's Wasm twin (src/services/wasm-previews.js), how the
// databases and the sweeps see a twin's copy, and the app gate's part: the
// platform's pass passed on, an operation ID on every write, one more send,
// with the same ID, when a runner fails before answering, and each twin kept
// on one runner, which holds its pages' live updates.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

const previews = require('../src/services/wasm-previews');
const dbManager = require('../src/services/db-manager');
const { createGate, highestFor } = require('../scripts/app-gate');

const ATTEMPT = 'app_grocery_staging_s101_abc123';

function withEnv(vars, fn) {
  const saved = new Map(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  previews._resetForTest();
  try { return fn(); } finally {
    for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    previews._resetForTest();
  }
}

const passKey = crypto.generateKeyPairSync('ed25519');
const passEnv = { WASM_PASS_KEY: passKey.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() };

test('a twin database is its attempt database with _w, short enough for its owner login', () => {
  assert.equal(previews.twinDb(ATTEMPT), `${ATTEMPT}_w`);
  assert.ok(previews.isTwinDb(`${ATTEMPT}_w`));
  assert.equal(previews.isTwinDb(ATTEMPT), false);
  // The longest attempt name (57 bytes) still leaves room for `_owner`.
  const long = `app_${'x'.repeat(57 - 'app_'.length - '_staging_s123456_abcdef'.length)}_staging_s123456_abcdef`;
  assert.equal(long.length, 57);
  const twin = previews.twinDb(long);
  assert.ok(twin.length + '_owner'.length <= 63, twin);
  assert.ok(twin.endsWith('_staging_s123456_abcdef_w'));
  // A name that is not an attempt's (a platform preview, an older build) gets none.
  assert.equal(previews.twinDb('app_grocery_staging_s101_latest'), null);
  assert.equal(previews.twinDb('app_grocery'), null);
});

test('a twin copy is a preview database: on the preview server and swept with its session', () => {
  assert.ok(dbManager.isStagingCloneDb(`${ATTEMPT}_w`));
  assert.ok(dbManager.isStagingCloneDb(ATTEMPT));
  assert.equal(dbManager.isStagingCloneDb(`${ATTEMPT}_x`), false);
  const reap = require('node:fs').readFileSync(require.resolve('../src/services/staging-reap.js'), 'utf8');
  const re = new RegExp(/const STAGING_DB_NAME_RE = \/(.+)\/;/.exec(reap)[1]);
  assert.deepEqual(re.exec(`${ATTEMPT}_w`).slice(1, 3), ['101', 'abc123_w']);
});

test('a twin address is its preview address with --wasm, which the gate reads as that preview', () => {
  assert.equal(previews.twinLabel('grocery', 101), 'grocery--s101--wasm');
  assert.deepEqual(previews.twinOfLabel('grocery--s101--wasm'), { slug: 'grocery', sessionId: 101 });
  assert.equal(previews.twinOfLabel('grocery--s101'), null);
  assert.equal(previews.twinOfLabel('grocery'), null);
  const { parseAppHost } = require('../src/services/app-access');
  const parsed = parseAppHost(`grocery--s101--wasm.${process.env.USERNODE_PREVIEWS_DOMAIN || process.env.USERNODE_APPS_DOMAIN || 'onhomeroom.app'}`);
  if (parsed) assert.equal(parsed.slug, 'grocery');
});

test('a pass names the project, preview, module, database and person, signed with Ed25519', () => withEnv(passEnv, () => {
  const mod = 'a'.repeat(64);
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const pass = previews.signPass({ appId: 7, sessionId: 101, moduleHash: mod, db: `${ATTEMPT}_w`, userId: 42 }, { now });
  const [body, sig] = pass.split('.');
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
  assert.deepEqual(claims, { v: 1, app: 7, ses: 101, mod, db: `${ATTEMPT}_w`, user: 42, scope: 'req', exp: now / 1000 + 60 });
  assert.ok(crypto.verify(null, Buffer.from(body), passKey.publicKey, Buffer.from(sig, 'base64url')));
  // The raw public half the runners and the data service are given.
  const raw = Buffer.from(previews.passPublicKey(), 'base64');
  assert.equal(raw.length, 32);
  const spki = passKey.publicKey.export({ format: 'der', type: 'spki' });
  assert.deepEqual(raw, spki.subarray(spki.length - 32));
  const setup = previews.signPass({ appId: 7, sessionId: 101, moduleHash: mod, db: `${ATTEMPT}_w`, scope: 'setup' }, { now });
  assert.equal(JSON.parse(Buffer.from(setup.split('.')[0], 'base64url').toString()).exp, now / 1000 + 300);
  // What the twin's code finds in process.env rides in the pass, as its container's env would.
  const env = previews.twinEnv({ name: 'Grocery List', slug: 'grocery' });
  assert.equal(env.USERNODE_APP_NAME, 'Grocery List');
  assert.equal(env.USERNODE_APP_SLUG, 'grocery');
  const withEnv = previews.signPass({ appId: 7, sessionId: 101, moduleHash: mod, db: `${ATTEMPT}_w`, env }, { now });
  assert.deepEqual(JSON.parse(Buffer.from(withEnv.split('.')[0], 'base64url').toString()).env, env);
  assert.throws(() => previews.signPass({ appId: 7, sessionId: 101, moduleHash: mod, db: ATTEMPT }), /twin database/);
  assert.throws(() => previews.signPass({ appId: 7, sessionId: 101, moduleHash: 'nope', db: `${ATTEMPT}_w` }), /SHA-256/);
}));

test('a twin login password is derived from the database name, and only for twins', () => {
  withEnv({ WASM_DB_SECRET: 's'.repeat(40) }, () => {
    const p = previews.dbPassword(`${ATTEMPT}_w`);
    assert.match(p, /^[0-9a-f]{64}$/);
    assert.equal(p, crypto.createHmac('sha256', 's'.repeat(40)).update(`${ATTEMPT}_w`).digest('hex'));
    assert.throws(() => previews.dbPassword(ATTEMPT), /twin/);
  });
  withEnv({ WASM_DB_SECRET: 'short' }, () => assert.throws(() => previews.dbPassword(`${ATTEMPT}_w`), /WASM_DB_SECRET/));
});

test('only a Kubernetes deploy with WASM_PREVIEWS=on builds twins, and only for listed projects', async () => {
  const pool = { query: async () => ({ rows: [{ value: '[7, 9]' }] }) };
  const on = { wasmPreviews: { mode: 'on' }, appRuntime: 'kubernetes' };
  assert.equal(await previews.enabledFor(on, pool, 7), true);
  assert.equal(await previews.enabledFor(on, pool, 8), false);
  assert.equal(await previews.enabledFor({ ...on, wasmPreviews: { mode: 'off' } }, pool, 7), false);
  assert.equal(await previews.enabledFor({ ...on, appRuntime: 'docker' }, pool, 7), false);
  const broken = { query: async () => { throw new Error('down'); } };
  assert.equal(await previews.enabledFor(on, broken, 7), false);
  assert.equal(previews.validate([1, 2]), null);
  assert.match(previews.validate('1'), /list/);
  assert.match(previews.validate([0]), /ids/);
});

test('the gate passes a twin request on with the pass, an operation ID per write, and sends it once more if the runner dies first', async () => {
  const pass = 'PASS.SIG';
  const platform = http.createServer((req, res) => {
    res.writeHead(200, {
      'x-usernode-upstream': 'usernode-wasm-runner', 'x-usernode-runtime': 'wasm',
      'x-usernode-pass': pass, 'x-usernode-identity': 'ID.TOKEN',
    });
    res.end('ok');
  });
  const seen = [];
  let drops = 1;
  const runner = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      // The first write: the runner goes away after reading it, before answering.
      if (req.method === 'POST' && drops > 0) { drops -= 1; req.socket.destroy(); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ n: seen.length }));
    });
  });
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const platformPort = await listen(platform);
  const runnerPort = await listen(runner);
  const gate = createGate({
    platformUrl: `http://127.0.0.1:${platformPort}`,
    resolveUpstream: () => ({ host: '127.0.0.1', port: runnerPort }),
    log: { error() {}, warn() {} },
  });
  const gatePort = await listen(gate);
  const ask = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: gatePort, method, path,
      headers: { host: 'grocery--s101--wasm.example', ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let data = ''; res.on('data', (c) => { data += c; }); res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', reject);
    req.end(body || undefined);
  });
  try {
    const write = await ask('POST', '/api/items', '{"text":"milk"}', { 'x-usernode-pass': 'forged', 'x-usernode-op': 'mine' });
    assert.equal(write.status, 200);
    const posts = seen.filter((s) => s.method === 'POST');
    assert.equal(posts.length, 2, 'sent once more after the runner died');
    assert.equal(posts[0].headers['x-usernode-op'], posts[1].headers['x-usernode-op'], 'with the same operation ID');
    assert.equal(posts[0].headers['x-usernode-resend'], undefined);
    assert.equal(posts[1].headers['x-usernode-resend'], '1', 'the resend says so, and a runner applies no test hook to it');
    assert.match(posts[0].headers['x-usernode-op'], /^[0-9a-f-]{36}$/);
    assert.notEqual(posts[0].headers['x-usernode-op'], 'mine', "a client's operation ID is never used");
    for (const p of posts) {
      assert.equal(p.headers['x-usernode-pass'], pass, "the platform's pass, never the client's");
      assert.equal(p.headers['x-usernode-token'], 'ID.TOKEN');
      assert.equal(p.body, '{"text":"milk"}');
    }
    const read = await ask('GET', '/api/list');
    assert.equal(read.status, 200);
    const get = seen.find((s) => s.method === 'GET');
    assert.equal(get.headers['x-usernode-op'], undefined, 'a read carries no operation ID');
    assert.equal(get.headers['x-usernode-pass'], pass);
  } finally {
    for (const s of [gate, runner, platform]) {
      if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
      await new Promise((r) => s.close(() => r()));
    }
  }
});

test('the runners are Kata microVMs with no init container, one per node, and their keys only from the Secret', () => {
  const { wasmRunnerManifest, wasmDataManifest } = require('../src/services/kubernetes')._wasmManifestsForTest;
  const cfg = { generatedAppServiceAccount: 'social-generated-app', wasmRunnerImage: 'r@sha256:1', wasmDataImage: 'd@sha256:2',
    wasmRuntimeClass: 'kata', wasmRunnerReplicas: 2 };
  const runner = wasmRunnerManifest({ namespace: 'social-apps', cfg, name: previews.RUNNER_NAME, platformUrl: 'http://platform' });
  const pod = runner.spec.template.spec;
  assert.equal(pod.runtimeClassName, 'kata');
  // Work in an init container killed a Kata VM 45 s in (27 Nov 2026).
  assert.equal(pod.initContainers, undefined);
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution[0].topologyKey, 'kubernetes.io/hostname');
  const env = new Map(pod.containers[0].env.map((e) => [e.name, e]));
  for (const key of ['WASM_PASS_PUBKEY', 'WASM_RUNNER_TOKEN', 'USERNODE_JWT_PUBLIC_KEY']) {
    assert.ok(env.get(key).valueFrom.secretKeyRef, `${key} comes from the Secret`);
  }
  assert.equal(env.get('WASM_MODULE_URL').value, 'http://platform/internal/wasm/modules');
  assert.equal(env.get('WASM_DATA_ADDR').value, `${previews.DATA_NAME}.social-apps.svc:3000`);
  // Warm instances are the runner's own default: the platform passes WASM_WARM
  // only when KUBERNETES_WASM_WARM sets it (0 turns them off).
  assert.equal(env.has('WASM_WARM'), false);
  const off = wasmRunnerManifest({ namespace: 'social-apps', cfg: { ...cfg, wasmWarm: 0 }, name: previews.RUNNER_NAME, platformUrl: 'http://platform' });
  assert.equal(off.spec.template.spec.containers[0].env.find((e) => e.name === 'WASM_WARM').value, '0');
  assert.equal(env.has('WASM_DB_SECRET'), false, 'a runner never holds the database secret');
  // Runners carry no environment label, so the preview database never admits them.
  assert.equal(runner.spec.template.metadata.labels['social.usernode.io/environment'], undefined);
  const data = wasmDataManifest({ namespace: 'social-apps', cfg, name: previews.DATA_NAME, pgHost: '10.0.0.5', pgPort: 5432 });
  const dataPod = data.spec.template.spec;
  assert.equal(dataPod.runtimeClassName, undefined);
  // Their own identity, so no app-runtime policy selects either (finding 4 of the review).
  assert.equal(data.spec.template.metadata.labels['app.kubernetes.io/managed-by'], 'social-vibecoding-wasm');
  assert.equal(runner.spec.template.metadata.labels['app.kubernetes.io/managed-by'], 'social-vibecoding-wasm');
  assert.equal(data.spec.template.metadata.labels['social.usernode.io/environment'], undefined);
  // Replaced one at a time: with one runner per node and as many runners as nodes, a surge has nowhere to go.
  assert.deepEqual(runner.spec.strategy.rollingUpdate, { maxUnavailable: 1, maxSurge: 0 });
  const dataEnv = new Map(dataPod.containers[0].env.map((e) => [e.name, e]));
  assert.equal(dataEnv.get('WASM_PG_HOST').value, '10.0.0.5');
  assert.ok(dataEnv.get('WASM_DB_SECRET').valueFrom.secretKeyRef);
  assert.equal(dataPod.containers[0].ports[0].containerPort, 3000);
});

test('the chart keeps the runner\'s warm default: KUBERNETES_WASM_WARM only when config.wasmWarm is set', {
  skip: require('node:child_process').spawnSync('helm', ['version', '--short'], { stdio: 'ignore' }).status !== 0 && 'helm is not installed',
}, () => {
  // The chart passed `wasmWarm | default 0`, so switching Wasm previews on
  // started every runner with fresh instances, whatever the runner's default
  // (warm instances since #7310). Unset, nothing is passed and the platform
  // passes no WASM_WARM; 0 still turns warm instances off.
  const { execFileSync } = require('node:child_process');
  const digest = `sha256:${'a'.repeat(64)}`;
  const render = (...extra) => execFileSync('helm', ['template', 'wasm-warm-test', 'deploy/helm/social-vibecoding-platform',
    '--set', 'enabled=true,secrets.create=true',
    '--set-string', `release.sourceRevision=${'a'.repeat(40)}`,
    '--set-string', 'secrets.databasePassword=test-only-password',
    '--set-string', 'secrets.githubAppId=123,secrets.githubPrivateKey=test-key,secrets.topochainPartnerApiKey=test-partner',
    '--set-string', ['image', 'workerImage', 'captureImage', 'wasmRunnerImage', 'wasmDataImage'].map((i) => `platform.${i}.digest=${digest}`).join(','),
    '--set-string', 'config.wasmPreviews=on', ...extra], { encoding: 'utf8' });
  const warm = (out) => (/- \{name: KUBERNETES_WASM_WARM, value: "([^"]*)"\}/.exec(out) || [])[1];
  const unset = render();
  assert.match(unset, /- \{name: KUBERNETES_WASM_RUNNER_IMAGE, value: "[^"]+@sha256:a{64}"\}/, 'Wasm previews are on in this render');
  assert.equal(warm(unset), undefined, 'unset: the runner keeps its own default');
  assert.equal(warm(render('--set', 'config.wasmWarm=0')), '0', '0 turns warm instances off');
  assert.equal(warm(render('--set', 'config.wasmWarm=50')), '50');
});

test('the Wasm images pass the release image check: no Node probe, patched base, a scannable SBOM, esbuild from source', () => {
  // #7278 put these images in the release and every release failed until #7279
  // took them out (27 Nov 2026): the check probed Node in images without it,
  // the Debian base carried a fixed high finding, and the SBOM scanned empty.
  const fs = require('node:fs');
  const check = fs.readFileSync(require.resolve('../scripts/check-image-security.sh'), 'utf8');
  const wasmCase = /\n\s+wasm-runner\|wasm-data\)\n([\s\S]*?);;/.exec(check);
  assert.ok(wasmCase, 'the check has its own case for the two Wasm images');
  assert.doesNotMatch(wasmCase[1], /--entrypoint node/, 'and runs no Node in them');
  assert.match(wasmCase[1], /docker pull --quiet "\$image"/, 'but still pulls the image for the full-image scan');
  // A pull request's image is built here under a local tag, which no registry holds (#7297's first run).
  assert.match(wasmCase[1], /! docker image inspect "\$image"/, 'only when it is not already here');
  for (const name of ['data', 'runner']) {
    const file = fs.readFileSync(require.resolve(`../runtime/wasm/Dockerfile.${name}`), 'utf8');
    assert.match(file, /cargo auditable build --release --locked/, `${name}: the crates are embedded for the SBOM`);
    assert.match(file, /apt-get upgrade -y --no-install-recommends/, `${name}: the base's packages are upgraded`);
  }
  const runner = fs.readFileSync(require.resolve('../runtime/wasm/Dockerfile.runner'), 'utf8');
  assert.match(runner, /go install -trimpath "github\.com\/evanw\/esbuild\/cmd\/esbuild@v\$\{ESBUILD_VERSION\}"/);
  assert.doesNotMatch(runner, /registry\.npmjs\.org\/@esbuild/, "npm's prebuilt esbuild carries an old Go");
});

test('a resend goes to another runner, also when the first one accepts and never answers', async () => {
  // Two runners by address (the headless Service): one hangs, one answers.
  const platform = http.createServer((req, res) => {
    res.writeHead(200, { 'x-usernode-upstream': 'usernode-wasm-runner', 'x-usernode-runtime': 'wasm', 'x-usernode-pass': 'P.S' });
    res.end('ok');
  });
  const hung = [];
  const silent = http.createServer((req) => { hung.push(req.headers); });
  const good = [];
  const answering = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => { good.push(req.headers); res.writeHead(201, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
  });
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const platformPort = await listen(platform);
  const silentPort = await listen(silent);
  const goodPort = await listen(answering);
  // Both runners on 127.0.0.1 here, told apart by port through the seam.
  const ports = new Map([['10.0.0.1', silentPort], ['10.0.0.2', goodPort]]);
  let firstPick = true;
  const gate = createGate({
    platformUrl: `http://127.0.0.1:${platformPort}`,
    resolveUpstream: () => ({ host: '127.0.0.1', port: 0 }),
    resolveRunners: async () => (firstPick ? (firstPick = false, ['10.0.0.1']) : ['10.0.0.1', '10.0.0.2']),
    wasmAnswerMs: 300,
    log: { error() {}, warn() {} },
  });
  const realRequest = http.request;
  http.request = (opts, cb) => realRequest({ ...opts, hostname: '127.0.0.1', port: ports.get(opts.hostname) ?? opts.port }, cb);
  const gatePort = await listen(gate);
  try {
    const answer = await new Promise((resolve, reject) => {
      const req = realRequest({ host: '127.0.0.1', port: gatePort, method: 'POST', path: '/api/items',
        headers: { host: 'grocery--s101--wasm.example', 'content-type': 'application/json' } }, (res) => {
        let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, d }));
      });
      req.on('error', reject);
      req.end('{"text":"milk"}');
    });
    assert.equal(answer.status, 201, 'answered by the other runner');
    assert.equal(hung.length, 1);
    assert.equal(good.length, 1);
    assert.equal(good[0]['x-usernode-resend'], '1');
    assert.equal(good[0]['x-usernode-op'], hung[0]['x-usernode-op'], 'the same operation');
  } finally {
    http.request = realRequest;
    for (const s of [gate, silent, answering, platform]) {
      if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
      await new Promise((r) => s.close(() => r()));
    }
  }
});

test('each twin ranks the runners the same way, and a runner that goes moves only its own twins', () => {
  const three = ['10.0.0.1', '10.0.0.2', '10.0.0.3'];
  const twins = Array.from({ length: 300 }, (_, i) => `app${i}--s${i}--wasm.example`);
  const first = new Map(twins.map((t) => [t, highestFor(t, three)]));
  for (const t of twins) assert.equal(highestFor(t, [...three].reverse()), first.get(t), 'the order the addresses come in does not matter');
  const share = new Map(three.map((a) => [a, twins.filter((t) => first.get(t) === a).length]));
  for (const [addr, n] of share) assert.ok(n > 60, `${addr} has its share of twins: ${n}`);
  const two = three.filter((a) => a !== '10.0.0.3');
  for (const t of twins) {
    if (first.get(t) !== '10.0.0.3') assert.equal(highestFor(t, two), first.get(t), 'a twin on a runner that stayed does not move');
  }
  assert.equal(highestFor('x', []), null);
});

test('the gate keeps a twin on one runner, its live updates on their own connections, and moves them when that runner fails', async () => {
  const platform = http.createServer((req, res) => {
    res.writeHead(200, { 'x-usernode-upstream': 'usernode-wasm-runner', 'x-usernode-runtime': 'wasm', 'x-usernode-pass': 'P.S' });
    res.end('ok');
  });
  const twin = 'grocery--s101--wasm.example';
  const addrs = ['10.0.0.1', '10.0.0.2'];
  const preferred = highestFor(twin, addrs);
  const other = addrs.find((a) => a !== preferred);
  const seen = []; // { at, method, url, connection }
  const runner = (at) => http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      seen.push({ at, method: req.method, url: req.url, connection: req.headers.connection });
      if (req.url === '/api/changes') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        res.write('retry: 3000\n\n');
        return; // kept open, as a runner keeps a live-update stream
      }
      // The preferred runner dies on a write, before answering.
      if (req.method === 'POST' && at === preferred) { req.socket.destroy(); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const runners = new Map(addrs.map((a) => [a, runner(a)]));
  const platformPort = await listen(platform);
  const ports = new Map();
  for (const [a, s] of runners) ports.set(a, await listen(s));
  const gate = createGate({
    platformUrl: `http://127.0.0.1:${platformPort}`,
    resolveUpstream: () => ({ host: '127.0.0.1', port: 0 }),
    resolveRunners: async () => addrs,
    log: { error() {}, warn() {} },
  });
  const realRequest = http.request;
  http.request = (opts, cb) => realRequest({ ...opts, hostname: '127.0.0.1', port: ports.get(opts.hostname) ?? opts.port }, cb);
  const gatePort = await listen(gate);
  const ask = (method, path, body) => new Promise((resolve, reject) => {
    const req = realRequest({ host: '127.0.0.1', port: gatePort, method, path,
      headers: { host: twin, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, d }));
    });
    req.on('error', reject);
    req.end(body || undefined);
  });
  const stream = () => new Promise((resolve, reject) => {
    const req = realRequest({ host: '127.0.0.1', port: gatePort, method: 'GET', path: '/api/changes',
      headers: { host: twin, accept: 'text/event-stream' } }, (res) => {
      let text = '';
      const ended = new Promise((r) => { res.on('end', r); res.on('close', r); });
      res.on('data', (c) => { text += c; });
      res.once('data', () => resolve({ status: res.statusCode, ended, text: () => text, close: () => req.destroy() }));
    });
    req.on('error', reject);
    req.end();
  });
  let page;
  try {
    for (let i = 0; i < 6; i += 1) assert.equal((await ask('GET', `/api/list?i=${i}`)).status, 200);
    assert.deepEqual([...new Set(seen.map((s) => s.at))], [preferred], "every request of the twin went to its runner");
    assert.ok(seen.every((s) => s.connection === 'keep-alive'), 'reads share the pooled connections');

    page = await stream();
    assert.equal(page.status, 200);
    assert.match(page.text(), /retry: 3000/);
    const opened = seen.find((s) => s.url === '/api/changes');
    assert.equal(opened.at, preferred, 'the page listens where the writes go');
    assert.equal(opened.connection, 'close', 'a live-update stream has its own connection, outside the pool');

    // Its runner fails a write: the write is answered by the other runner, and
    // the page's stream on the failed one ends, so the page reconnects there.
    const write = await ask('POST', '/api/items', '{"text":"milk"}');
    assert.equal(write.status, 200);
    assert.equal(seen.filter((s) => s.method === 'POST').at(-1).at, other);
    const ended = await Promise.race([page.ended.then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]);
    assert.ok(ended, "the stream on the runner the twin left was ended");

    const again = await stream();
    assert.equal(seen.filter((s) => s.url === '/api/changes').at(-1).at, other, 'the page reconnects to the runner its writes now reach');
    again.close();
  } finally {
    page?.close();
    http.request = realRequest;
    for (const s of [gate, ...runners.values(), platform]) {
      if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
      await new Promise((r) => s.close(() => r()));
    }
  }
});

test('a release puts its runner and data images in place when it starts, not at the next twin build', async () => {
  const { JOBS } = require('../src/workflow/clock/services.ts');
  const job = JOBS.find((j) => j.name === 'wasm-backends');
  assert.ok(job, 'the clock runs it');
  assert.equal(job.newestOnly, true, 'only the newest build applies its images, as for the gate');
  assert.deepEqual(await job.run({}, { config: { appRuntime: 'docker' } }), { off: true }, 'nothing off Kubernetes');
  const k8s = require('../src/services/kubernetes');
  const real = k8s.ensureWasmBackends;
  const seen = [];
  k8s.ensureWasmBackends = async (config) => {
    seen.push(config.appRuntime);
    return seen.length === 1 ? { runner: 'usernode-wasm-runner', data: 'usernode-wasm-data', namespace: 'social-apps' } : null;
  };
  try {
    assert.deepEqual(await job.run({}, { config: { appRuntime: 'kubernetes' } }), { applied: 'usernode-wasm-runner' });
    assert.deepEqual(await job.run({}, { config: { appRuntime: 'kubernetes' } }), { off: true }, 'Wasm previews off: nothing applied');
    assert.deepEqual(seen, ['kubernetes', 'kubernetes']);
  } finally {
    k8s.ensureWasmBackends = real;
  }
});

test("the Node preview's stylesheet is asked for again while the preview is still coming up, and only then", async () => {
  const runtime = require('../src/services/wasm-runtime');
  const ref = { runtimeName: 'node-preview', runtimeKind: 'docker' };
  const css = 'body{color:red}';
  const realFetch = globalThis.fetch;
  const run = async (answers, opts = {}) => {
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      const a = answers[Math.min(calls.length - 1, answers.length - 1)];
      if (a === 'down') throw new TypeError('fetch failed');
      return new Response(a === 200 ? css : 'nope', { status: a, headers: { 'content-type': a === 200 ? 'text/css' : 'text/plain' } });
    };
    try {
      const got = await runtime.nodeStylesheet({ appRuntime: 'docker' }, ref, { retriesMs: [1, 1], ...opts });
      return { got: got && got.toString(), calls: calls.length };
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  assert.deepEqual(await run(['down', 200]), { got: css, calls: 2 }, 'not answering yet: asked again');
  assert.deepEqual(await run([503, 503, 200]), { got: css, calls: 3 }, 'a 5xx: asked again');
  assert.deepEqual(await run([404]), { got: null, calls: 1 }, "no stylesheet is the preview's answer: not asked again");
  assert.deepEqual(await run(['down']), { got: null, calls: 3 }, 'three tries at most');
  const done = new AbortController();
  done.abort();
  assert.deepEqual(await run(['down'], { signal: done.signal }), { got: null, calls: 1 }, "past the twin's deadline: no second try");
});
