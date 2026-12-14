// Tests for the `close_issue` governance kind's routes (src/routes/issues.js):
// creation validation (open-target verification, dedupe, reason cap) and the
// admin force-apply route's checks before it hands the proposal to the
// governance machine. What the machine does with a vote or a force (the
// target check, the gate, GitHub close-then-comment as work, bounty voiding,
// the bot's proposals) is pinned by tests/workflow-governance-postgres.test.js.
//
// Like the sibling suites (withdraw-gov-proposal.test.js), collaborators
// are stubbed via require.cache and handlers are driven directly off the
// router stack — no HTTP server, no real GitHub.
//
// Run with: node --test tests/close-issue-proposal.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyScript } = require('./lib/legacy-script');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');
// What a vm-realm object looks like as a plain value.
const plain = (value) => JSON.parse(JSON.stringify(value));

// ── Mock pool ───────────────────────────────────────────────────────────
// First matching [regex, rows] handler wins; every call is recorded.
// connect() returns a client sharing the same handlers/calls so the apply
// helper's transaction is observable.
function makePool(handlers) {
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params });
    for (const [re, rows] of handlers) {
      if (re.test(sql)) {
        return { rows: typeof rows === 'function' ? rows(params) : rows };
      }
    }
    return { rows: [] };
  };
  return {
    calls,
    query,
    async connect() {
      return { query, release() {} };
    },
    issued(re) { return calls.find((c) => re.test(c.sql)); },
    issuedAll(re) { return calls.filter((c) => re.test(c.sql)); },
  };
}

const APP = { id: 9, slug: 'cool-app', repo_url: 'https://github.com/acme/cool-app' };

// ── Load routes/issues with stubbed collaborators ─────────────────────────
// `gh` scripts the GitHub surface per test; `spies` records side effects.
function loadIssues(pool, { gh = {}, active = 2 } = {}) {
  const realActiveUsers = require('../src/services/active-users');
  const ids = {
    pool: require.resolve('../src/db/pool'),
    ws: require.resolve('../src/services/ws'),
    github: require.resolve('../src/services/github'),
    appAccess: require.resolve('../src/services/app-access'),
    activeUsers: require.resolve('../src/services/active-users'),
    workflow: require.resolve('../src/workflow/platform.ts'),
    subject: require.resolve('../src/routes/issues'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];

  const spies = { systemMessages: [], issueUpdates: [], ghCalls: [], filed: [], adminApplied: [] };
  const stub = (id, exports) => {
    require.cache[id] = { id, filename: id, loaded: true, exports, paths: [] };
  };

  stub(ids.pool, { getPool: () => pool });
  const realWs = orig.ws ? orig.ws.exports : require('../src/services/ws');
  stub(ids.ws, {
    ...realWs,
    sendSystemMessage: async (...args) => { spies.systemMessages.push(args); },
    pushIssueUpdate: (data) => { spies.issueUpdates.push(data); },
    pushAppUpdate: () => {},
  });
  stub(ids.github, {
    isEnabled: () => (gh.isEnabled ? gh.isEnabled() : true),
    safeMention: (s) => s,
    fetchPublicIssues: async (owner, repo) => {
      spies.ghCalls.push({ type: 'fetchPublicIssues', owner, repo });
      return gh.fetchPublicIssues
        ? gh.fetchPublicIssues(owner, repo)
        : { issues: [], truncatedList: false };
    },
    createIssue: async (owner, repo, args) => {
      spies.ghCalls.push({ type: 'createIssue', owner, repo, args });
      if (gh.createIssue) return gh.createIssue(owner, repo, args);
      return { number: 777 };
    },
    closeIssue: async (owner, repo, issueNumber) => {
      spies.ghCalls.push({ type: 'closeIssue', owner, repo, issueNumber });
      if (gh.closeIssue) return gh.closeIssue(owner, repo, issueNumber);
      return { number: issueNumber, state: 'closed' };
    },
    createIssueComment: async (owner, repo, issueNumber, body) => {
      spies.ghCalls.push({ type: 'createIssueComment', owner, repo, issueNumber, body });
      return { id: 1 };
    },
    getIssue: async (owner, repo, issueNumber) => {
      spies.ghCalls.push({ type: 'getIssue', owner, repo, issueNumber });
      if (gh.getIssue) return gh.getIssue(owner, repo, issueNumber);
      const err = new Error('not found');
      err.status = 404;
      throw err;
    },
  });
  stub(ids.appAccess, {
    ACCESS_COLUMNS: '*',
    issueCollabGuard: () => (_req, _res, next) => next(),
    getAppForUser: async () => ({ ...APP }),
  });
  stub(ids.activeUsers, {
    ...realActiveUsers,
    getActiveUserStats: async () => ({ active, majority: Math.floor(active / 2) + 1 }),
  });
  // The governance machine: the routes hand it what they accept.
  stub(ids.workflow, {
    async fileProposal(issueId, appId) { spies.filed.push([issueId, appId]); },
    async adminApplyProposal(issue, user) {
      spies.adminApplied.push([issue.id, user.username]);
      return { status: 200, body: { ok: true, applied: { applied: true }, secretChanged: null } };
    },
  });

  delete require.cache[ids.subject];
  const subject = require('../src/routes/issues');
  const router = subject.issueRoutes({ databaseUrl: 'postgres://test', jwtSecret: 's' });

  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k]; else delete require.cache[id];
    }
    delete require.cache[ids.subject];
  };
  return { subject, router, spies, restore };
}

// Pull the LAST handler for a route off the router stack (skips the
// rate-limit middleware on the create route).
function routeHandler(router, path, method = 'post') {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      return layer.route.stack[layer.route.stack.length - 1].handle;
    }
  }
  throw new Error(`${method} ${path} route not found`);
}

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const OPEN_LIST = { issues: [{ number: 42, title: 'Dark mode resets' }], truncatedList: false };

const CLOSE_PROPOSAL = (over) => ({
  id: 61, app_id: 9, created_by: 42, kind: 'close_issue', status: 'open',
  github_issue_number: null,
  title: 'Close issue #42: "Dark mode resets"',
  payload: { issueNumber: 42, issueTitle: 'Dark mode resets', reason: 'Already fixed.' },
  created_at: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString(),
  app_slug: 'cool-app',
  ...over,
});

// ── Creation ─────────────────────────────────────────────────────────────

test('CLI API cannot create credential-management proposals through the issue endpoint', async () => {
  const pool = makePool([]);
  const { router, spies, restore } = loadIssues(pool);
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      cliAuthenticated: true,
      body: {
        kind: 'secret_change',
        payload: { key: 'API_TOKEN', action: 'set', value: 'must-not-be-processed' },
      },
    }, res);

    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { error: 'credential_management_not_available_via_cli' });
    assert.equal(pool.calls.length, 0);
    assert.equal(spies.ghCalls.length, 0);
    assert.equal(spies.systemMessages.length, 0);
    assert.equal(spies.issueUpdates.length, 0);
  } finally { restore(); }
});

test('CLI API cannot mutate an existing secret-change proposal', async () => {
  const proposal = {
    id: 63,
    app_id: 9,
    app_slug: 'cool-app',
    app_created_by: 42,
    created_by: 42,
    kind: 'secret_change',
    status: 'open',
    payload: { key: 'API_TOKEN', action: 'set', valueEnc: 'ciphertext' },
  };
  const pool = makePool([
    [/SELECT i\.\*, a\.slug AS app_slug/, [proposal]],
  ]);
  const { router, spies, restore } = loadIssues(pool);
  try {
    for (const [route, body] of [
      ['/api/issues/:id/vote', { vote: 'up' }],
      ['/api/issues/:id/admin-apply', undefined],
      ['/api/issues/:id/close', undefined],
    ]) {
      const handler = routeHandler(router, route);
      const res = mockRes();
      await handler({
        params: { id: '63' },
        user: { id: 42, username: 'maker', canAdminWrite: true },
        cliAuthenticated: true,
        body,
      }, res);

      assert.equal(res.statusCode, 403, route);
      assert.deepEqual(
        res.body,
        { error: 'credential_management_not_available_via_cli' },
        route
      );
    }
    assert.equal(pool.issuedAll(/issue_votes/).length, 0);
    assert.equal(pool.issuedAll(/UPDATE issues/).length, 0);
    assert.equal(spies.ghCalls.length, 0);
    assert.equal(spies.systemMessages.length, 0);
    assert.equal(spies.issueUpdates.length, 0);
  } finally { restore(); }
});

// Requests are Homeroom's own rows now, so only a staging copy without
// GitHub (which serves its fixtures) refuses one.
test('a staging copy without GitHub refuses a general request before local writes', async () => {
  const pool = makePool([]);
  const priorEnv = process.env.USERNODE_ENV;
  process.env.USERNODE_ENV = 'staging';
  const { router, spies, restore } = loadIssues(pool, {
    gh: { isEnabled: () => false },
  });
  if (priorEnv === undefined) delete process.env.USERNODE_ENV; else process.env.USERNODE_ENV = priorEnv;
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      body: { kind: 'general', title: 'Visible board issue' },
    }, res);

    assert.equal(res.statusCode, 422);
    assert.match(res.body.error, /nothing was filed/i);
    assert.ok(!pool.issued(/INSERT INTO issues/));
    assert.equal(spies.systemMessages.length, 0);
    assert.equal(spies.issueUpdates.length, 0);
  } finally { restore(); }
});

test('create general issue fails without local writes when GitHub create fails', async () => {
  const pool = makePool([]);
  const { router, spies, restore } = loadIssues(pool, {
    gh: {
      createIssue: async () => {
        throw new Error('upstream unavailable');
      },
    },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      body: { kind: 'general', title: 'Visible board issue' },
    }, res);

    assert.equal(res.statusCode, 503);
    assert.match(res.body.error, /no local issue was created/i);
    assert.ok(!pool.issued(/INSERT INTO issues/));
    assert.equal(spies.systemMessages.length, 0);
    assert.equal(spies.issueUpdates.length, 0);
  } finally { restore(); }
});

test('create general issue persists the returned GitHub issue number', async () => {
  const pool = makePool([
    [/INSERT INTO issues/, (params) => [{
      id: 62,
      app_id: 9,
      github_issue_number: params[1],
      title: params[2],
      kind: params[4],
    }]],
  ]);
  const { router, spies, restore } = loadIssues(pool);
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      body: { kind: 'general', title: 'Visible board issue' },
    }, res);

    assert.equal(res.statusCode, 201);
    const insert = pool.issued(/INSERT INTO issues/);
    assert.equal(insert.params[1], 777);
    assert.equal(res.body.issue.github_issue_number, 777);
    assert.equal(spies.systemMessages.length, 1, 'the issue thread only; a channel carries no activity');
    assert.deepEqual(spies.systemMessages[0][5], { type: 'issue', ref: 777 });
    assert.equal(spies.issueUpdates[0].action, 'created');
  } finally { restore(); }
});

test('create: happy path files a vote-only proposal, no GitHub twin', async () => {
  const pool = makePool([
    [/kind = 'close_issue' AND status = 'open'/, []],
    [/INSERT INTO issues/, (params) => [{ id: 61, app_id: 9, kind: 'close_issue', payload: JSON.parse(params[5]) }]],
  ]);
  const { router, spies, restore } = loadIssues(pool, {
    gh: { fetchPublicIssues: async () => OPEN_LIST },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      body: { kind: 'close_issue', payload: { issueNumber: 42, reason: '  Already fixed.  ' } },
    }, res);

    assert.equal(res.statusCode, 201);
    const ins = pool.issued(/INSERT INTO issues/);
    assert.ok(ins, 'INSERT issued');
    assert.equal(ins.params[1], null, 'github_issue_number stays NULL (target lives in payload)');
    assert.equal(ins.params[4], 'close_issue');
    const payload = JSON.parse(ins.params[5]);
    assert.equal(payload.issueNumber, 42);
    assert.equal(payload.issueTitle, 'Dark mode resets');
    assert.equal(payload.reason, 'Already fixed.', 'reason trimmed');
    assert.match(ins.params[2], /^Close issue #42: "Dark mode resets"/, 'auto title');
    assert.equal(ins.params[3], 'Already fixed.', 'description = reason');

    // No twin created.
    assert.equal(spies.ghCalls.filter((c) => c.type === 'createIssue').length, 0);

    // The governance thread and the target issue's thread; no channel line.
    assert.equal(spies.systemMessages.length, 2);
    assert.match(spies.systemMessages[0][2], /proposed closing issue #42/);
    assert.deepEqual(spies.systemMessages[0][5], { type: 'governance', ref: 61 });
    assert.deepEqual(spies.systemMessages[1][5], { type: 'issue', ref: 42 });

    assert.equal(spies.issueUpdates[0].action, 'created');
    assert.equal(spies.issueUpdates[0].kind, 'close_issue');
    assert.deepEqual(spies.filed, [[61, 9]], 'enrolled with the governance machine');
  } finally { restore(); }
});

test('create: rejects a target that is not an open issue (404)', async () => {
  const pool = makePool([]);
  const { router, restore } = loadIssues(pool, {
    gh: { fetchPublicIssues: async () => ({ issues: [{ number: 7, title: 'other' }] }) },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'close_issue', payload: { issueNumber: 42 } },
    }, res);
    assert.equal(res.statusCode, 404);
    assert.ok(!pool.issued(/INSERT INTO issues/), 'nothing inserted');
  } finally { restore(); }
});

test('create: refuses on a degraded fetch (422) — no positive confirmation', async () => {
  const pool = makePool([]);
  const { router, restore } = loadIssues(pool, {
    gh: { fetchPublicIssues: async () => ({ issues: [], note: 'rate limited' }) },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'close_issue', payload: { issueNumber: 42 } },
    }, res);
    assert.equal(res.statusCode, 422);
    assert.ok(!pool.issued(/INSERT INTO issues/));
  } finally { restore(); }
});

test('create: rejects a duplicate open close proposal (409)', async () => {
  const pool = makePool([
    [/kind = 'close_issue' AND status = 'open'/, [{ id: 5 }]],
  ]);
  const { router, restore } = loadIssues(pool, {
    gh: { fetchPublicIssues: async () => OPEN_LIST },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'close_issue', payload: { issueNumber: 42 } },
    }, res);
    assert.equal(res.statusCode, 409);
    assert.ok(!pool.issued(/INSERT INTO issues/));
  } finally { restore(); }
});

test('create: rejects a bad issueNumber (400) and an over-long reason (400)', async () => {
  const pool = makePool([]);
  const { router, restore } = loadIssues(pool, {
    gh: { fetchPublicIssues: async () => OPEN_LIST },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    for (const payload of [{ issueNumber: 0 }, { issueNumber: 'x' }, {}]) {
      const res = mockRes();
      await handler({
        params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
        body: { kind: 'close_issue', payload },
      }, res);
      assert.equal(res.statusCode, 400);
    }
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'close_issue', payload: { issueNumber: 42, reason: 'x'.repeat(2001) } },
    }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(!pool.issued(/INSERT INTO issues/));
  } finally { restore(); }
});

test('create: a closed target files a vote-only reopen proposal (#6000)', async () => {
  const pool = makePool([
    [/kind = 'reopen_issue' AND status = 'open'/, []],
    [/INSERT INTO issues/, (params) => [{ id: 62, app_id: 9, kind: 'reopen_issue', payload: JSON.parse(params[5]) }]],
  ]);
  const { router, spies, restore } = loadIssues(pool, {
    gh: { getIssue: async () => ({ number: 42, title: 'Dark mode resets', state: 'closed' }) },
  });
  try {
    const handler = routeHandler(router, '/api/apps/:slug/issues');
    const res = mockRes();
    await handler({
      params: { slug: 'cool-app' },
      user: { id: 42, username: 'maker' },
      body: { kind: 'reopen_issue', payload: { issueNumber: 42, reason: '  Closed by mistake.  ' } },
    }, res);

    assert.equal(res.statusCode, 201);
    const ins = pool.issued(/INSERT INTO issues/);
    assert.equal(ins.params[1], null, 'github_issue_number stays NULL (the target lives in payload)');
    assert.equal(ins.params[4], 'reopen_issue');
    const payload = JSON.parse(ins.params[5]);
    assert.equal(payload.issueNumber, 42);
    assert.equal(payload.issueTitle, 'Dark mode resets');
    assert.equal(payload.reason, 'Closed by mistake.', 'reason trimmed');
    assert.match(ins.params[2], /^Reopen issue #42: "Dark mode resets"/, 'auto title');
    assert.equal(ins.params[3], 'Closed by mistake.', 'description = reason');

    assert.equal(spies.ghCalls.filter((c) => c.type === 'createIssue').length, 0, 'no twin');
    assert.equal(spies.systemMessages.length, 2);
    assert.match(spies.systemMessages[0][2], /proposed reopening issue #42/);
    assert.deepEqual(spies.systemMessages[0][5], { type: 'governance', ref: 62 });
    assert.deepEqual(spies.systemMessages[1][5], { type: 'issue', ref: 42 });
    assert.deepEqual(spies.filed, [[62, 9]], 'enrolled with the governance machine');
  } finally { restore(); }
});

test('create: refuses an open target (409), a missing or pull-request target (404), and a duplicate (409) (#6000)', async () => {
  const handlerFor = (pool, gh) => {
    const { router, restore } = loadIssues(pool, { gh });
    return { handler: routeHandler(router, '/api/apps/:slug/issues'), restore };
  };

  // Open: refused rather than made into a vote that changes nothing.
  let h = handlerFor(makePool([]), { getIssue: async () => ({ number: 42, title: 'x', state: 'open' }) });
  try {
    const res = mockRes();
    await h.handler({ params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'reopen_issue', payload: { issueNumber: 42 } } }, res);
    assert.equal(res.statusCode, 409);
  } finally { h.restore(); }

  // Missing: the raw read throws a 404.
  h = handlerFor(makePool([]), {});
  try {
    const res = mockRes();
    await h.handler({ params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'reopen_issue', payload: { issueNumber: 42 } } }, res);
    assert.equal(res.statusCode, 404);
  } finally { h.restore(); }

  // A pull request's number is not an issue to reopen.
  h = handlerFor(makePool([]), { getIssue: async () => ({ number: 42, title: 'x', state: 'closed', pull_request: {} }) });
  try {
    const res = mockRes();
    await h.handler({ params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'reopen_issue', payload: { issueNumber: 42 } } }, res);
    assert.equal(res.statusCode, 404);
  } finally { h.restore(); }

  // One open reopen proposal per issue per app.
  const pool = makePool([[/kind = 'reopen_issue' AND status = 'open'/, [{ id: 5 }]]]);
  h = handlerFor(pool, { getIssue: async () => ({ number: 42, title: 'x', state: 'closed' }) });
  try {
    const res = mockRes();
    await h.handler({ params: { slug: 'cool-app' }, user: { id: 42, username: 'maker' },
      body: { kind: 'reopen_issue', payload: { issueNumber: 42 } } }, res);
    assert.equal(res.statusCode, 409);
    assert.ok(!pool.issued(/INSERT INTO issues/), 'nothing inserted');
  } finally { h.restore(); }
});

// ── Admin force-apply route ───────────────────────────────────────────────

test('admin-apply: a non-admin is refused; an admin\'s force goes to the governance machine', async () => {
  const proposal = CLOSE_PROPOSAL({ created_at: new Date().toISOString() });
  const pool = makePool([[/SELECT i\.\*, a\.slug AS app_slug/, [proposal]]]);
  const { router, spies, restore } = loadIssues(pool);
  try {
    const handler = routeHandler(router, '/api/issues/:id/admin-apply');
    const denied = mockRes();
    await handler({ params: { id: '61' }, user: { id: 1, username: 'pleb' } }, denied);
    assert.equal(denied.statusCode, 403);
    assert.deepEqual(spies.adminApplied, [], 'nothing reaches the machine');

    const res = mockRes();
    await handler({ params: { id: '61' }, user: { id: 2, username: 'boss', canAdminWrite: true }, get: () => undefined }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true, applied: { applied: true }, secretChanged: null });
    assert.deepEqual(spies.adminApplied, [[61, 'boss']]);
    assert.ok(!pool.issued(/UPDATE issues/), 'the route writes nothing itself');
  } finally { restore(); }
});

test('close / admin-apply / vote: a malformed or out-of-range id is 404 without a DB query', async () => {
  const pool = makePool([]);
  const { router, restore } = loadIssues(pool);
  try {
    for (const [route, body] of [
      ['/api/issues/:id/close', undefined],
      ['/api/issues/:id/admin-apply', undefined],
      ['/api/issues/:id/vote', { vote: 'up' }],
    ]) {
      const handler = routeHandler(router, route);
      for (const id of ['abc', '0', '-1', '12abc', '99999999999']) {
        for (const user of [
          { id: 1, username: 'pleb' },
          { id: 2, username: 'boss', canAdminWrite: true },
        ]) {
          const res = mockRes();
          await handler({ params: { id }, user, body }, res);
          assert.equal(res.statusCode, 404, `${route} ${id} ${user.username}`);
          assert.deepEqual(res.body, { error: 'Issue not found' }, `${route} ${id}`);
        }
      }
    }
    assert.equal(pool.calls.length, 0, 'no query reached Postgres');
  } finally { restore(); }
});

// ── Twin policy ───────────────────────────────────────────────────────────

test('shouldCreateGithubTwin: false for close_issue and secret_change, true otherwise', () => {
  const { shouldCreateGithubTwin } = require('../src/routes/issues');
  assert.equal(shouldCreateGithubTwin('close_issue'), false);
  assert.equal(shouldCreateGithubTwin('secret_change'), false);
  assert.equal(shouldCreateGithubTwin('general'), true);
});

// ── #6988: the close dialog's entry point ────────────────────────────────
//
// The request page's ⋯ row, the folded pill and the bot's expired-offer
// button all reach AppView.promptCloseIssue. It used to return silently when
// the page had not recorded appData yet (the side panel's column), so the
// row only closed the menu. This runs the real app-view.js in a vm.

const APP_VIEW_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'app-view.js'),
  'utf8',
);

function loadAppView({ appData = null, currentApp = null, dialogs = {}, toasts = [] } = {}) {
  const sandbox = {
    console,
    relTime: () => 'just now',
    App: { user: { id: 1 }, currentApp, currentSubTab: null },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => ({ forEach: () => {} }),
      addEventListener: () => {},
      createElement: () => ({ style: {}, classList: { add: () => {}, remove: () => {} } }),
      body: { appendChild: () => {} },
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    alert: () => {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.PlatformI18n = englishPlatformI18n();
  sandbox.PlatformUI = { toast: (...args) => toasts.push(args) };
  sandbox.UsernodeReact = { dialogs };
  // Whether a project's repository is on GitHub (frontend/src/lib/repo-link.js).
  require('./lib/repo-link').installRepoLink(sandbox);
  vm.createContext(sandbox);
  legacyScript(APP_VIEW_SRC, '\n;globalThis.__AppView = AppView;').runInContext(sandbox);
  const AppView = sandbox.__AppView;
  AppView.appData = appData;
  return { AppView, sandbox };
}

test('#6988: promptCloseIssue opens the dialog with the reason, from App.currentApp when appData is absent', () => {
  const opened = [];
  const { AppView } = loadAppView({
    currentApp: 'cool-app',
    dialogs: { closeIssue: { open: (payload) => opened.push(payload), close() {}, isOpen: () => false } },
  });
  AppView.promptCloseIssue(37, 'It already works.');
  assert.deepEqual(plain(opened), [{ issueNumber: 37, reason: 'It already works.', slug: 'cool-app', github: false }],
    'the request number, the bot\'s reason and the project the side frame is on');
  AppView.appData = { slug: 'page-app' };
  AppView.promptCloseIssue(38);
  assert.deepEqual(plain(opened[1]), { issueNumber: 38, reason: '', slug: 'page-app', github: false },
    'the page\'s own appData wins, and a row with no reason opens an empty box');
  // 14 Dec 2026: a project whose repository is on GitHub keeps its requests
  // as issues there, and the dialog says the vote is carried out there too.
  AppView.appData = { slug: 'gh-app', repo_url: 'https://github.com/acme/gh-app' };
  AppView.promptCloseIssue(39);
  assert.deepEqual(plain(opened[2]), { issueNumber: 39, reason: '', slug: 'gh-app', github: true }, 'on GitHub');
});

test('14 Dec 2026: promptReopenIssue names the project and whether its requests are on GitHub', () => {
  const opened = [];
  const { AppView } = loadAppView({
    appData: { slug: 'gh-app', repo_url: 'https://github.com/acme/gh-app' },
    dialogs: { reopenIssue: { open: (payload) => opened.push(payload), close() {}, isOpen: () => false } },
  });
  AppView.promptReopenIssue(40);
  AppView.appData = { slug: 'hosted-app', repo_url: null };
  AppView.promptReopenIssue(41);
  assert.deepEqual(plain(opened), [
    { issueNumber: 40, slug: 'gh-app', github: true },
    { issueNumber: 41, slug: 'hosted-app', github: false },
  ]);
});

test('14 Dec 2026: the two dialogs say "here and on GitHub" only for a project whose requests are there', () => {
  for (const [file, id] of [['close-issue.tsx', 'closeIssue'], ['reopen-issue.tsx', 'reopenIssue']]) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'features', 'dialogs', file), 'utf8');
    assert.match(src, new RegExp(`github \\? t\\('dialogs:${id}\\.explanationGithub'\\) : t\\('dialogs:${id}\\.explanation'\\)`), `${file}: the explanation`);
    assert.match(src, new RegExp(`github \\? t\\('dialogs:${id}\\.reason\\.hintGithub'\\) : t\\('dialogs:${id}\\.reason\\.hint'\\)`), `${file}: the hint`);
    assert.match(src, /github: payload\.github === true/, `${file}: from the open payload`);
  }
  assert.match(message('dialogs:closeIssue.explanationGithub'), /on GitHub/);
  assert.doesNotMatch(message('dialogs:closeIssue.explanation'), /GitHub/);
  assert.match(message('dialogs:closeIssue.reason.hintGithub'), /GitHub issue/);
  assert.doesNotMatch(message('dialogs:closeIssue.reason.hint'), /GitHub/);
  assert.equal(message('dialogs:closeIssue.title', { number: 42 }), 'Propose closing request <0>#42</0>?');
});

test('#6988: promptCloseIssue says so instead of returning silently when the dialog cannot open', () => {
  const toasts = [];
  const { AppView } = loadAppView({ currentApp: 'cool-app', toasts });
  AppView.promptCloseIssue(37);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0][0], /Couldn’t open the close form.*Reload and try again/);
  assert.deepEqual(plain(toasts[0][1]), { error: true });
});

test('#6988: the dialog prefills from an object payload and files on the payload\'s slug', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'frontend', 'src', 'features', 'dialogs', 'close-issue.tsx'),
    'utf8',
  );
  assert.match(src, /reasonRef\.current\.value = next\.reason/, 'the reason box starts with the bot\'s reason');
  assert.match(src, /slugRef\.current \|\| appData\?\.slug \|\| app\?\.currentApp/, 'the payload slug comes first');
  assert.match(src, /fetch\(`\/api\/apps\/\$\{slug\}\/issues`/, 'the vote is filed on that slug');
  assert.match(src, /setError\(t\('dialogs:closeIssue\.error\.noApp'\)\)/, 'no silent return when there is nowhere to file');
});
