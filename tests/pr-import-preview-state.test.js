// #866 — the Preview slot has THREE states on an imported proposal.
//
// A native proposal is promoted only after its staging preview is already up,
// so `staging_url ? Preview : nothing` was an honest two-way branch. An
// imported PR is promoted the instant it's imported and its preview is built
// afterwards (minutes), so that branch rendered NOTHING for the whole build —
// indistinguishable from a preview that will never exist, and read by
// reviewers as a broken card.
//
// The state is derived on READ, not persisted (no staging_state column):
//   staging_building = no staging_url AND check_state 'pending' AND
//                      check_phase 'building' (the phase the preview machine
//                      writes when it starts a build: every Pod sees it, and
//                      it survives a restart)
//   staging_error    = no staging_url AND check_state 'error' AND the
//                      check_error_detail the failure path already captured
//
// Covered here:
//   - services/staging.previewDisplayState over the row's own columns;
//   - the client's three renderings — Preview button / non-interactive
//     "Preview building…" pill / "Preview unavailable" chip (+ "Retry
//     preview" for viewers who can act, and none for read-only viewers);
//   - the matching prose in the proposal detail view;
//   - source invariants on routes/votes.js: both proposal queries derive the
//     two fields, and the ?demo=1 mock rows cover all three states so they're
//     reviewable in a staging preview.
//
// Run with: node --test tests/pr-import-preview-state.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyScript } = require('./lib/legacy-script');
const { detailsHtml } = require('./lib/dev-card-html');

// ── services/staging.previewDisplayState ────────────────────────────────

function stub(id, exports) {
  require.cache[id] = { id, filename: id, loaded: true, exports, paths: [] };
}

// Same collaborator stubbing as tests/pr-import-fork-clone.test.js: staging.js
// binds its collaborators at load, and none of them is reached here.
function loadStaging() {
  const ids = {
    logger: require.resolve('../src/services/logger'),
    docker: require.resolve('../src/services/docker'),
    caddy: require.resolve('../src/services/caddy'),
    dbManager: require.resolve('../src/services/db-manager'),
    github: require.resolve('../src/services/github'),
    appManifest: require.resolve('../src/services/app-manifest'),
    appSecrets: require.resolve('../src/services/app-secrets'),
    appLlmEnv: require.resolve('../src/services/app-llm-env'),
    pool: require.resolve('../src/db/pool'),
    subject: require.resolve('../src/services/staging'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];

  stub(ids.logger, { info() {}, warn() {}, error() {}, debug() {} });
  stub(ids.github, { getCloneUrl: async () => 'https://x/clone.git', isEnabled: () => true });
  stub(ids.appManifest, { read: () => ({}) });
  stub(ids.appSecrets, {
    getRawValues: async () => ({}),
    platformDefaultsFromEnv: () => ({}),
    mergeForDeploy: () => ({ missingRequired: [], missingPrivateStagingDefault: [], env: {} }),
  });
  stub(ids.appLlmEnv, {
    // #1213: platformStagingEnv() injects the app-platform API base URL
    // into previews (URL only, no token), so the staging path calls this.
    platformApiBaseUrl: () => 'http://usernode:3000/api/app-platform',
  });
  stub(ids.pool, { getPool: () => ({ query: async () => ({ rows: [] }) }) });
  stub(ids.caddy, {
    stagingHostname: (slug, u) => `${slug}--${u}.example.test`,
    warmCert: async () => ({ ok: true, code: 200 }),
  });
  stub(ids.docker, {
    execFileAsync: async () => ({ stdout: '' }),
    buildImage: async () => {},
    runContainer: async () => 'cid123',
    waitForHealthy: async () => {},
    stopAndRemove: async () => {},
    getHostPort: async () => null,
  });
  stub(ids.dbManager, {
    appDbName: (slug) => `app_${slug}`,
    stagingDbName: (slug, u, hash) => `app_${slug}_staging_${u}_${String(hash).substring(0, 6)}`,
    cloneDatabase: async () => ({ password: 'pw' }),
    connectionUrl: () => 'postgres://x',
  });

  delete require.cache[ids.subject];
  const subject = require(ids.subject);
  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k]; else delete require.cache[id];
    }
  };
  return { subject, restore };
}

test('a build the machine is running makes the row read as building — and stops once it lands', () => {
  const { subject, restore } = loadStaging();
  try {
    const during = subject.previewDisplayState({ id: 91, staging_url: null, check_state: 'pending', check_phase: 'building' });
    assert.equal(during.staging_building, true, "the row's building phase is what lights the pill");
    assert.equal(during.staging_error, null, 'a build in progress is not a failure');
    assert.equal(during.preview_state, 'building');

    // A row that already HAS a preview never shows the pill, even mid-rebuild:
    // the working Preview button is the more useful affordance.
    const withUrl = subject.previewDisplayState({ id: 91, staging_url: 'https://x', check_state: 'pending', check_phase: 'building' });
    assert.equal(withUrl.staging_building, false, 'staging_url wins over a rebuild');

    // Once the build lands the checks run against it: still pending, no
    // longer building.
    const after = subject.previewDisplayState({ id: 91, staging_url: null, check_state: 'pending', check_phase: 'running' });
    assert.equal(after.staging_building, false, 'the flag clears when the build finishes');
    assert.equal(
      subject.previewDisplayState({ id: 91, staging_url: null, check_state: 'pending', check_phase: null }).staging_building,
      false, "a 'pending' with no building phase is not a build"
    );
  } finally { restore(); }
});

test('a checks error with no preview surfaces its reason as staging_error', async () => {
  const { subject, restore } = loadStaging();
  try {
    const reason = 'app failed to boot: missing required secret DEMO_API_KEY';
    assert.deepEqual(
      subject.previewDisplayState({ id: 4, staging_url: null, check_state: 'error', check_error_detail: reason }),
      { staging_building: false, staging_error: reason, preview_state: 'failed' }
    );
    // A live preview means the reviewer can look for themselves — an older
    // checks error is not a preview failure.
    assert.equal(
      subject.previewDisplayState({ id: 4, staging_url: 'https://x', check_state: 'error', check_error_detail: reason }).staging_error,
      null, 'a working preview is never reported as unavailable'
    );
    // Only 'error' means "the build/run itself broke". Failing tests ran
    // against a preview that exists.
    assert.equal(
      subject.previewDisplayState({ id: 4, staging_url: null, check_state: 'failing', check_error_detail: reason }).staging_error,
      null, "'failing' is a test verdict, not a broken preview"
    );
    // No detail → no chip. An empty tooltip would be worse than the plain
    // "not previewable yet" empty slot.
    assert.equal(
      subject.previewDisplayState({ id: 4, staging_url: null, check_state: 'error', check_error_detail: null }).staging_error,
      null, 'a reasonless error stays silent'
    );
  } finally { restore(); }
});

// ── client rendering (public/js/app-view.js) ────────────────────────────

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app-view.js'), 'utf8');

function makeAppView({ readOnly = false } = {}) {
  const sandbox = {
    console,
    relTime: () => 'just now',
    App: { user: { id: 42, canAdminWrite: false } },
    Kudos: { renderButton: () => '' },
    MergeStatus: null,
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => ({ forEach: () => {} }),
      addEventListener: () => {},
      createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} } }),
      body: { appendChild: () => {} },
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  vm.createContext(sandbox);
  legacyScript(SRC, '\n;globalThis.__AppView = AppView;').runInContext(sandbox);
  const AppView = sandbox.__AppView;
  AppView._proposalsCtx = { majority: 1 };
  AppView._visualsOpen = new Set();
  AppView._sessionTesting = {};
  // readOnly is a getter derived from appData.can_collaborate.
  AppView.appData = { slug: 'widget', can_collaborate: !readOnly };
  return AppView;
}

const PR = (over) => ({
  id: 77, pr_number: 900141, pr_title: 'Imported thing', username: 'octo-contributor',
  user_id: 9, status: 'promoted', source: 'imported', created_at: '2026-07-01T00:00:00Z',
  yes_count: 1, no_count: 0, staging_url: null, staging_building: false, staging_error: null,
  ...over,
});

// #6236: the chat's inline vote row, whose voteButtonsHtml spelled these
// three states beside Yes and No, is retired. The ONE preview affordance is
// card/dev-card.tsx's `Preview` from `_cardPreviewSpec`
// (tests/dev-preview-affordance.test.js pins its three states); the chat's
// vote card offers Preview only once the preview is live, and says
// "Preview building…" in words before (tests/vote-row-card.test.js).
test('the retired inline row left one preview renderer', () => {
  const AppView = makeAppView();
  assert.equal(typeof AppView.voteButtonsHtml, 'undefined');
  assert.equal(typeof AppView._previewAffordanceHtml, 'undefined');
  assert.equal(typeof AppView._cardPreviewSpec, 'function');
});

test('the detail view explains the same three states in prose', () => {
  const AppView = makeAppView();
  const building = detailsHtml(AppView, PR({ staging_building: true }), { majority: 1 });
  assert.match(building, /staging preview is being built/i);
  assert.match(building, /few minutes/i, 'sets an expectation for how long');

  const failed = detailsHtml(AppView, 
    PR({ staging_error: 'missing required secret DEMO_API_KEY' }), { majority: 1 }
  );
  assert.match(failed, /couldn(&#x27;|')t be built/i);
  assert.ok(failed.includes('missing required secret DEMO_API_KEY'), 'names the reason');

  const ready = detailsHtml(AppView, PR({ staging_url: 'https://x' }), { majority: 1 });
  assert.doesNotMatch(ready, /being built/i, 'a ready preview says nothing about building');
});

// ── routes/votes.js source invariants ──────────────────────────────────

const VOTES_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'votes.js'), 'utf8');

test('both proposal queries derive the two preview fields', () => {
  const calls = VOTES_SRC.match(/previewDisplayState\(/g) || [];
  assert.ok(calls.length >= 2,
    'the app proposal list AND the home-strip/work-drawer list both need the fields — '
    + 'a card that renders in two places must not disagree with itself');
  // The home-strip query has to actually select what the derivation reads.
  assert.match(VOTES_SRC, /cs\.staging_url, cs\.source,/,
    '/api/me/proposals selects staging_url (the derivation is "no url AND …")');
});

test('the staging ?demo=1 mocks cover all three preview states', () => {
  const start = VOTES_SRC.indexOf('function stagingMockProposals(');
  const end = VOTES_SRC.indexOf('function stagingMockMerged(');
  assert.ok(start >= 0 && end > start, 'found the mock-proposal factory');
  const body = VOTES_SRC.slice(start, end);

  const imported = body.match(/source: 'imported'/g) || [];
  assert.ok(imported.length >= 3,
    'one imported mock per preview state, so all three are reviewable in a staging preview');
  assert.match(body, /staging_building: true/, 'the building pill has a fixture');
  assert.match(body, /staging_error: '[^']+'/, 'the unavailable chip has a fixture');
  assert.match(body, /staging_url: 'https:\/\/mock-preview/, 'the Preview button has a fixture');
  // Staging-fixture conventions: obviously fake, and never in production.
  const titles = [...body.matchAll(/'(\[Mock\] Imported-preview test[^']*)'/g)].map((m) => m[1]);
  assert.equal(titles.length, 3, 'all three are [Mock]-prefixed');
  assert.match(VOTES_SRC, /const IS_STAGING = process\.env\.USERNODE_ENV === 'staging'/,
    'mock rows are staging-gated');
});

test('dapp.json asserts the text the new pills render', () => {
  const dapp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dapp.json'), 'utf8'));
  const mine = (dapp.tests || []).filter((t) => /#866/.test(t.name || ''));
  assert.ok(mine.length >= 2, 'the new states are checked on merge');
  for (const t of mine) {
    assert.match(t.path, /demo=1/, 'the mock rows only render under ?demo=1');
    // The Board's own route since the Workshop became the Dev screen's
    // lander; `dev` stays accepted for the deep links that still use it.
    assert.match(t.path, /#app\/[^/]+\/(dev|board)\b/, 'and only on the Dev screen');
  }
  const texts = mine.map((t) => t.expectText).filter(Boolean);
  assert.ok(texts.some((t) => /Preview building/.test(t)), 'building pill checked');
  // #4455: a change's page says it in its Testing card, beside the retry.
  // 11 Dec 2026: its status card says it in its own words, "Preview didn't
  // start" (tests/failed-checks-words.test.js).
  assert.ok(texts.some((t) => /Preview unavailable|The preview didn’t start|Preview didn't start/.test(t)), 'unavailable chip checked');
});

// ── what replaced the leader's sweeper passes ──────────────────────────
//
// These are source invariants over call sites whose absence is silent and
// destructive, so they're worth pinning even at this coarse granularity.
//
//  The heal (once the leader's Pass 3): an imported proposal's first build
//  takes minutes, during which staging_url is NULL. The preview-runtimes
//  clock (staging-recovery.lookForLostPreviews) looks only at previews the
//  machine says serve, so one it is preparing, retiring or retrying is left
//  to it rather than reported lost into a second build of the same commit.
//
//  The idle give-back (once the leader's Pass 2 idle GC): the machine's own
//  IdleDue deadline, taken only in a state that serves, so it never retires
//  the container a build is about to publish; never under review, and later
//  while someone works on the session. A withdrawn proposal's container is
//  pure waste: the preview-gc clock takes an archived row's preview
//  (staging-reap FINISHED_STATUSES).
test('the clocks and the machine\'s own deadlines leave a live build to the preview machine', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const server = read('server.js');
  assert.ok(!/hasInFlightBuild/.test(server), 'no per-process build registry is consulted any more');
  assert.ok(!/reason: 'heal'|reason: 'idle-gc'|checkRecoveryInFlight/.test(server), 'the leader\'s passes are gone');

  const clock = read('src/workflow/clock/services.ts');
  assert.match(clock, /name: 'preview-runtimes', everyMs: 2 \* MIN, leaseMs: 10 \* MIN,\s+run: \(ctx: WorkContext, \{ config \}: JobDeps\) => legacy\('services\/staging-recovery'\)\.lookForLostPreviews\(config, \{ signal: ctx\.signal \}\),/);
  const recovery = read('src/services/staging-recovery.js');
  const look = recovery.slice(recovery.indexOf('async function lookForLostPreviews('));
  assert.match(look.slice(0, look.indexOf('\n}\n')),
    /WHERE w\.machine = 'preview' AND w\.state IN \('settled', 'deferred'\)\s+AND NOT \(w\.state = 'settled' AND w\.data->>'verdict' = 'error'\)\s+AND jsonb_typeof\(w\.data->'serving'\) = 'object'/,
    'a preview being built, retired or retried is the machine\'s');

  const machine = read('src/workflow/preview/machine.ts');
  assert.match(machine, /const SERVES: ReadonlySet<string> = new Set\(\['settled', 'deferred', 'failed'\]\);/);
  assert.match(machine, /IdleDue: SERVES\.has\(name\) \? idleDue : notHere\('not_serving'\),/);
  const idle = machine.slice(machine.indexOf('const idleDue: Entry = {'));
  const body = idle.slice(0, idle.indexOf('\n  };\n'));
  assert.match(body, /underReview\(f\)/, 'never under review');
  assert.match(body, /if \(worked\(s, f\)\) return step\(\{ name: s\.name, data: s\.data, timer: \{ at: new Date\(ctx\.now\.getTime\(\) \+ WORKED_RECHECK_MS\), event: \{ type: 'IdleDue' \} \} \}\);/,
    'nor while someone works on it');
  assert.match(body, /return toRetiring\(s, 'idle', false, ctx, deps\);/);

  assert.match(read('src/services/staging-reap.js'), /const FINISHED_STATUSES = new Set\(\['merged', 'archived'\]\);/,
    'archived rows are reclaimable: that is the withdrawn-mid-build leak');
});
