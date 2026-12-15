// Tests for the public read-only apps + contributors API
// (src/routes/public-api.js):
//   - GET /api/public/apps — view-public apps with embedded contributors.
//   - GET /api/public/apps/:slug/contributors — one app's contributors.
//   - the guest Discover's card fields on the list, and
//     GET /api/public/apps/:slug/overview — the read-only project page.
//   - the include_wallets opt-out.
//   - 404 (non-disclosure) for view-private / self-hosted / suspended /
//     hidden-status / unknown slugs.
//   - GET /api/public/waitlist/options — the survey definitions plus the
//     configured marketing waitlist URL.
//
// Same harness style as tests/leaderboard-users-fields.test.js: the router
// is mounted on a throwaway Express app with NO auth middleware (the real
// gate lives in PUBLIC_PATHS, exercised separately below), and getPool() is
// swapped for an in-memory mock that dispatches on the SQL it sees. The
// app-selection WHERE clause and the contributor UNION live in SQL, so the
// mock returns canned rows for those queries; the assertions cover the
// handler's JS-side wiring (embedding, shaping, include_wallets, 404 paths).
//
// Run with: node --test tests/public-api.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function withMockPool(mockPool, fn) {
  const poolModulePath = require.resolve('../src/db/pool');
  const original = require.cache[poolModulePath];
  require.cache[poolModulePath] = {
    exports: { getPool: () => mockPool },
    loaded: true,
    id: poolModulePath,
    filename: poolModulePath,
    paths: original ? original.paths : [],
  };
  delete require.cache[require.resolve('../src/routes/public-api')];
  try {
    return fn();
  } finally {
    if (original) require.cache[poolModulePath] = original;
    else delete require.cache[poolModulePath];
    delete require.cache[require.resolve('../src/routes/public-api')];
  }
}

// Canned contributor rows keyed by app id. app 1 has two contributors (one
// with a wallet, one without); app 2 has one.
const CONTRIBUTORS = {
  1: [
    { app_id: 1, user_id: 10, username: 'alice', wallet_address: 'ut1alice0000000000000000000000000000000001' },
    { app_id: 1, user_id: 11, username: 'bob', wallet_address: null },
  ],
  2: [
    { app_id: 2, user_id: 10, username: 'alice', wallet_address: 'ut1alice0000000000000000000000000000000001' },
  ],
};

// View-public apps the list query would return (collab-public + collab-
// private, both view-public). The presentation columns (icon_emoji,
// icon_image_id, anon_shell, active_users) ride the same SELECT — the
// three anon_shell values here cover the requires_login mapping: only a
// positive 'public' classification reads as no-login; 'gated' and
// 'unknown' both fail safe to account-required.
const APPS = [
  {
    id: 1, name: 'App One', slug: 'app-one', status: 'running',
    collab_visibility: 'public', view_visibility: 'public',
    created_at: '2026-06-01T00:00:00.000Z', last_deploy_at: '2026-06-10T00:00:00.000Z',
    icon_emoji: '🎯', icon_image_id: null, anon_shell: 'public', active_users: '5',
    guest_shell: 'public', icon_color: '#2e6660',
    description: '  A shared   todo list,\nshaped together.  ', category: 'Tools', inferred_category: 'money',
    featured: true, featured_order: 2,
    illustration_id: 'abcabcabcabcabcabcabcabcabcabcab', illustration_dark_id: null,
    preview_id: 'cdecdecdecdecdecdecdecdecdecdecd',
    member_count: '12', open_votes: '3', last_merged_at: '2026-06-09T00:00:00.000Z',
    approver_policy: 'anyone', approvals_required: null, has_creator: true,
    governance_rules: { preset: 'you_or_the_group', groups: [], rules: [{ group: 'creator', kind: 'atLeast', n: 1 }, { group: 'members', kind: 'majority', n: null }] },
  },
  {
    id: 2, name: 'App Two', slug: 'app-two', status: 'running',
    collab_visibility: 'private', view_visibility: 'public',
    created_at: '2026-06-02T00:00:00.000Z', last_deploy_at: '2026-06-09T00:00:00.000Z',
    icon_emoji: null, icon_image_id: 'deadbeefdeadbeefdeadbeefdeadbeef', anon_shell: 'gated', active_users: '0',
    guest_shell: 'public', icon_color: null,
    description: null, category: 'not-a-category',
    featured: false, featured_order: null,
    illustration_id: null, illustration_dark_id: null,
    member_count: '0', open_votes: '0', last_merged_at: null,
    approver_policy: 'invited', approvals_required: 2, governance_rules: null, has_creator: true,
  },
  {
    id: 3, name: 'App Three', slug: 'app-three', status: 'running',
    collab_visibility: 'public', view_visibility: 'public',
    created_at: '2026-06-03T00:00:00.000Z', last_deploy_at: '2026-06-08T00:00:00.000Z',
    icon_emoji: null, icon_image_id: null, anon_shell: 'unknown', active_users: '0',
    guest_shell: 'gated', icon_color: null,
    description: 'x'.repeat(260), category: null, inferred_category: 'food',
    featured: false, featured_order: null,
    illustration_id: null, illustration_dark_id: null,
    member_count: '2', open_votes: '0', last_merged_at: null,
  },
];

// The overview's own reads, for app-one (id 1).
const VOTES = [
  { id: 501, pr_number: 41, title: 'Named sections in the list', pr_summary_md: '## What changes\n\nYou can **name** a [section](https://x.test).\n\nSecond paragraph.', promoted_at: '2026-06-11T00:00:00.000Z', yes_count: '4', no_count: '1' },
];
const MERGED = [
  { id: 480, pr_number: 37, title: 'Swipe to archive', pr_summary_md: 'Swipe a done task away.', merged_at: '2026-06-09T00:00:00.000Z', yes_people: '3', creator_yes: true },
  { id: 470, pr_number: 35, title: 'Bigger buttons', pr_summary_md: null, merged_at: '2026-06-08T00:00:00.000Z', yes_people: '1', creator_yes: true },
  { id: 460, pr_number: 33, title: 'A first look', pr_summary_md: null, merged_at: '2026-06-07T00:00:00.000Z', yes_people: '0', creator_yes: false },
];

// The hub's Top contributors read (communities.js contributorsSummary): who
// took part, with ids and display names the public route must not pass on.
const TOP_CONTRIBUTORS = [
  { id: 10, username: 'alice', display_name: 'Alice A', all_time: 9, month: 2, last_at: '2026-06-10T00:00:00.000Z' },
  { id: 11, username: 'bob', display_name: null, all_time: 4, month: 0, last_at: '2026-05-10T00:00:00.000Z' },
];

// Per-slug resolve table for the contributors route.
const APP_BY_SLUG = {
  'app-one': { id: 1, slug: 'app-one', self_hosted: false, view_visibility: 'public', status: 'running', moderation_suspended_at: null },
  'secret-app': { id: 9, slug: 'secret-app', self_hosted: false, view_visibility: 'private', status: 'running', moderation_suspended_at: null },
  'self-app': { id: 10, slug: 'self-app', self_hosted: true, view_visibility: 'public', status: 'running', moderation_suspended_at: null },
  // View-public but left out of the public directory: suspended by
  // moderators, or in one of the hidden statuses.
  'suspended-app': { id: 11, slug: 'suspended-app', self_hosted: false, view_visibility: 'public', status: 'running', moderation_suspended_at: '2026-09-01T00:00:00.000Z' },
  'error-app': { id: 12, slug: 'error-app', self_hosted: false, view_visibility: 'public', status: 'error', moderation_suspended_at: null },
  'creating-app': { id: 13, slug: 'creating-app', self_hosted: false, view_visibility: 'public', status: 'creating', moderation_suspended_at: null },
  'secrets-app': { id: 14, slug: 'secrets-app', self_hosted: false, view_visibility: 'public', status: 'awaiting_secrets', moderation_suspended_at: null },
};

function makeMockPool() {
  const calls = [];
  async function query(sql, params = []) {
    const s = String(sql);
    calls.push({ sql: s, params });

    // Apps list query; params[1] narrows it to one slug (the overview).
    if (/FROM apps/i.test(s) && /last_deploy_at DESC NULLS LAST/i.test(s)) {
      const slug = params[1];
      return { rows: APPS.filter((a) => !slug || a.slug === slug).map((a) => ({ ...a })) };
    }
    // The landing's "This month" figures (publicMonthActivity), read beside
    // the list.
    if (/AS contributors/.test(s) && /INTERVAL '30 days'/.test(s)) {
      return { rows: [{ changes: 12, contributors: 5 }] };
    }
    // The pictures anybody may see of those changes (services/shots-public.js):
    // none here; tests/shots-public-postgres.test.js runs that query.
    if (/FROM shot_artifacts|JOIN shot_artifacts f/i.test(s)) return { rows: [] };
    // Contributor UNION CTE — params[0] is an int[] of app ids. Read before
    // the change queries below: the merged branch is itself a `chat_sessions
    // cs` read with `status = 'merged'` (#7189 credited a bot build to its
    // requester there), and would answer these with session rows.
    if (/contributor_ids/i.test(s)) {
      const ids = params[0] || [];
      const rows = [];
      for (const id of ids) {
        for (const r of CONTRIBUTORS[id] || []) rows.push({ ...r });
      }
      return { rows };
    }
    // The overview's changes up for a vote, and voted in.
    if (/FROM chat_sessions cs/i.test(s) && /status IN \('promoted', 'merging'\)/.test(s)) {
      return { rows: params[0] === 1 ? VOTES.map((r) => ({ ...r })) : [] };
    }
    if (/FROM chat_sessions cs/i.test(s) && /status = 'merged'/.test(s)) {
      return { rows: params[0] === 1 ? MERGED.map((r) => ({ ...r })) : [] };
    }
    // The week's people and the month's changes, as numbers (communities.js activityCounts).
    if (/AS active_week/.test(s) && /AS shipped_month/.test(s)) {
      return { rows: [{ active_week: params[0] === 1 ? 14 : 0, shipped_month: params[0] === 1 ? 9 : 0 }] };
    }
    if (/SELECT repo_url FROM apps WHERE id = \$1/i.test(s)) {
      return { rows: [{ repo_url: 'https://github.com/usernode-bot/app-one' }] };
    }
    // Per-slug resolve.
    if (/FROM apps WHERE slug = \$1/i.test(s)) {
      const app = APP_BY_SLUG[params[0]];
      return { rows: app ? [{ ...app }] : [] };
    }
    // The hub's Top contributors (contributorsSummary), for app-one.
    if (/WITH acts AS/.test(s) && /AS all_time/.test(s)) {
      return { rows: params[0] === 1 ? TOP_CONTRIBUTORS.map((r) => ({ ...r })) : [] };
    }
    throw new Error(`unhandled mock SQL: ${s.slice(0, 80)}`);
  }
  return { query, calls };
}

async function startTestServer(pool, config = {}) {
  return withMockPool(pool, async () => {
    const { publicApiRoutes } = require('../src/routes/public-api');
    const app = express();
    app.use(express.json());
    app.use(publicApiRoutes(config));
    return new Promise((resolve) => {
      const server = app.listen(0, () => {
        resolve({
          baseUrl: `http://127.0.0.1:${server.address().port}`,
          close: () => new Promise((r) => server.close(r)),
        });
      });
    });
  });
}

function get(baseUrl, path) {
  return fetch(`${baseUrl}${path}`).then(async (res) => ({
    status: res.status,
    body: await res.json(),
  }));
}

// ─── GET /api/public/apps ─────────────────────────────────────────

// WHO SAYS YES, by name, on every card (15 Dec 2026): the signed-out project
// page says how a change goes live in the project's own terms, so the
// directory names the rule. The name only: no rules, groups or people.
test('apps list: each card names its approval rule, and nothing else about it', async () => {
  const { approvalRuleOf } = require('../src/services/public-app-directory');
  const stored = (preset, rules, groups = []) => ({ preset, groups, rules });
  const MAJORITY = { group: 'members', kind: 'majority', n: null };
  const CREATOR = { group: 'creator', kind: 'atLeast', n: 1 };
  // The four presets, by their stored name or by rules that are one.
  assert.equal(approvalRuleOf({ governance_rules: stored('you_or_the_group', [CREATOR, MAJORITY]), has_creator: true }), 'you_or_the_group');
  assert.equal(approvalRuleOf({ governance_rules: stored(null, [MAJORITY, CREATOR]) }), 'you_or_the_group');
  assert.equal(approvalRuleOf({ governance_rules: stored('two_yeses', [{ group: 'members', kind: 'atLeast', n: 2 }]) }), 'two_yeses');
  assert.equal(approvalRuleOf({ governance_rules: stored('open_floor', [{ group: 'members', kind: 'atLeast', n: 1 }]) }), 'open_floor');
  assert.equal(approvalRuleOf({ governance_rules: stored('group_vote', [MAJORITY]) }), 'group_vote');
  // Rules of its own.
  assert.equal(approvalRuleOf({ governance_rules: stored(null, [{ group: 'admins', kind: 'atLeast', n: 2 }]) }), 'custom');
  // You or the group with no creator left is the group's vote, the half that can pass.
  assert.equal(approvalRuleOf({ governance_rules: stored('you_or_the_group', [CREATOR, MAJORITY]), has_creator: false }), 'group_vote');
  // Still on the two columns: Group vote on the default rule, its own otherwise.
  assert.equal(approvalRuleOf({ approver_policy: 'anyone', approvals_required: null, governance_rules: null }), 'group_vote');
  assert.equal(approvalRuleOf({ approver_policy: 'anyone', approvals_required: 3, governance_rules: null }), 'custom');
  assert.equal(approvalRuleOf({ approver_policy: 'invited', approvals_required: null, governance_rules: null }), 'custom');
  assert.equal(approvalRuleOf({ governance_rules: 'not json' }), 'group_vote', 'rules nobody can read are the columns\' rule');

  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps');
    const rule = (slug) => body.apps.find((a) => a.slug === slug).approval_rule;
    assert.equal(rule('app-one'), 'you_or_the_group');
    assert.equal(rule('app-two'), 'custom');
    assert.equal(rule('app-three'), 'group_vote');
    for (const app of body.apps) {
      for (const key of ['governance_rules', 'approver_policy', 'approvals_required', 'has_creator', 'created_by']) {
        assert.ok(!(key in app), `${key} stays off the card`);
      }
    }
  } finally {
    await srv.close();
  }
  // The row carries what the name is read from.
  const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src/services/public-app-directory.js'), 'utf8');
  assert.match(sql, /a\.approver_policy, a\.approvals_required, a\.governance_rules,\n\s*\(a\.created_by IS NOT NULL\) AS has_creator,/);
});

test('apps list: 200 with apps + embedded contributors, wallets by default', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps');
    assert.equal(status, 200);
    assert.equal(body.apps.length, 3);

    const one = body.apps.find((a) => a.slug === 'app-one');
    assert.equal(one.collab_visibility, 'public');
    assert.equal(one.view_visibility, 'public');
    assert.equal(one.status, 'running');
    assert.equal(one.contributors.length, 2);

    const alice = one.contributors.find((c) => c.username === 'alice');
    const bob = one.contributors.find((c) => c.username === 'bob');
    assert.deepEqual(Object.keys(alice).sort(), ['user_id', 'username', 'wallet_address']);
    assert.equal(alice.wallet_address, 'ut1alice0000000000000000000000000000000001');
    assert.equal(bob.wallet_address, null); // unlinked → explicit null
  } finally { await srv.close(); }
});

test('apps list: both build-visibility statuses appear (collab public + private)', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps');
    const statuses = body.apps.map((a) => a.collab_visibility).sort();
    assert.deepEqual(statuses, ['private', 'public', 'public']);
  } finally { await srv.close(); }
});

test('apps list: home-card fields (icon, active_users) and requires_login mapping', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps');
    const one = body.apps.find((a) => a.slug === 'app-one');
    const two = body.apps.find((a) => a.slug === 'app-two');
    const three = body.apps.find((a) => a.slug === 'app-three');

    // Icons: emoji passthrough; icon_url server-built from icon_image_id.
    assert.equal(one.icon_emoji, '🎯');
    assert.equal(one.icon_url, null);
    assert.equal(two.icon_emoji, null);
    assert.equal(two.icon_url, '/app-icons/deadbeefdeadbeefdeadbeefdeadbeef');
    assert.equal(three.icon_url, null);

    // active_users: numeric (pg COUNT arrives as a string).
    assert.equal(one.active_users, 5);
    assert.equal(two.active_users, 0);

    // requires_login: only anon_shell='public' reads as open; 'gated'
    // and 'unknown' both fail safe to account-required.
    assert.equal(one.requires_login, false);
    assert.equal(two.requires_login, true);
    assert.equal(three.requires_login, true);

    // The raw probe column never rides the wire shape.
    assert.ok(!('anon_shell' in one));
  } finally { await srv.close(); }
});

test('apps list: include_wallets=0 omits wallet_address everywhere', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps?include_wallets=0');
    for (const app of body.apps) {
      for (const c of app.contributors) {
        assert.deepEqual(Object.keys(c).sort(), ['user_id', 'username']);
        assert.ok(!('wallet_address' in c));
      }
    }
  } finally { await srv.close(); }
});

// The landing's "This month" (frontend/src/features/auth/story.tsx): how many
// changes went live across the public directory in 30 days and how many
// people made them, beside the list and under its rules.
test('apps list: the month\'s changes and the people who made them ride beside it', async () => {
  const pool = makeMockPool();
  const srv = await startTestServer(pool);
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps?include_wallets=0');
    assert.equal(status, 200);
    assert.deepEqual(body.month, { changes: 12, contributors: 5 });
    const read = pool.calls.find((c) => /AS contributors/.test(c.sql) && /INTERVAL '30 days'/.test(c.sql));
    assert.ok(read, 'one read for the two figures');
    // A change that went live, in an app the directory lists: the list's own
    // WHERE clause and its merged counts' own rule.
    assert.match(read.sql, /cs\.status = 'merged' AND cs\.live_at IS NOT NULL/);
    assert.match(read.sql, /COALESCE\(cs\.merged_at, cs\.created_at\) >= NOW\(\) - INTERVAL '30 days'/);
    assert.match(read.sql, /NOT a\.self_hosted\s+AND a\.moderation_suspended_at IS NULL\s+AND a\.view_visibility = 'public'\s+AND a\.status <> ALL\(\$1::text\[\]\)\s+AND a\.directory_review_status <> ALL\(\$2::text\[\]\)/);
    // A person once, however many changes; an account that is not a person, never.
    assert.match(read.sql, /COUNT\(DISTINCT cs\.user_id\) FILTER \(WHERE u\.is_synthetic IS NOT TRUE\)::int AS contributors/);
    assert.deepEqual(read.params[0], ['error', 'creating', 'awaiting_secrets']);
  } finally { await srv.close(); }

  // The figures are an extra: when they cannot be read the list still answers.
  const failing = makeMockPool();
  const query = failing.query;
  failing.query = async (sql, params) => {
    if (/AS contributors/.test(String(sql))) throw new Error('db down');
    return query(sql, params);
  };
  const srv2 = await startTestServer(failing);
  try {
    const { status, body } = await get(srv2.baseUrl, '/api/public/apps?include_wallets=0');
    assert.equal(status, 200);
    assert.equal(body.month, null);
    assert.ok(body.apps.length > 0);
  } finally { await srv2.close(); }
});

// #6591: the directory's query is the heaviest a page load makes and its
// answer is the same for everybody, so it is read once for a short while.
test('apps list: read once and kept, per wallets choice; a failed read is kept for nobody', async () => {
  const pool = makeMockPool();
  const srv = await startTestServer(pool);
  const listReads = () => pool.calls.filter((c) => /last_deploy_at DESC NULLS LAST/i.test(c.sql)).length;
  try {
    const [a, b] = await Promise.all([
      get(srv.baseUrl, '/api/public/apps?include_wallets=0'),
      get(srv.baseUrl, '/api/public/apps?include_wallets=0'),
    ]);
    const c = await get(srv.baseUrl, '/api/public/apps?include_wallets=0');
    assert.equal(listReads(), 1, 'two requests at once and one after share one read');
    assert.deepEqual(b.body, a.body);
    assert.deepEqual(c.body, a.body);
    // With wallets is its own answer, never the one without them.
    const withWallets = await get(srv.baseUrl, '/api/public/apps');
    assert.equal(listReads(), 2);
    assert.ok(withWallets.body.apps[0].contributors.some((x) => 'wallet_address' in x));
    assert.ok(a.body.apps[0].contributors.every((x) => !('wallet_address' in x)));
  } finally { await srv.close(); }

  const failing = makeMockPool();
  const query = failing.query;
  let fail = true;
  failing.query = async (sql, params) => {
    if (fail && /last_deploy_at DESC NULLS LAST/i.test(String(sql))) throw new Error('db down');
    return query(sql, params);
  };
  const srv2 = await startTestServer(failing);
  try {
    assert.equal((await get(srv2.baseUrl, '/api/public/apps')).status, 500);
    fail = false;
    const again = await get(srv2.baseUrl, '/api/public/apps');
    assert.equal(again.status, 200);
    assert.ok(again.body.apps.length > 0);
  } finally { await srv2.close(); }
});

test('apps list: include_wallets=1 (and unset) keeps wallet_address', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    for (const qs of ['', '?include_wallets=1', '?include_wallets=true']) {
      const { body } = await get(srv.baseUrl, `/api/public/apps${qs}`);
      const alice = body.apps[0].contributors.find((c) => c.username === 'alice');
      assert.ok('wallet_address' in alice, `wallet kept for "${qs}"`);
    }
  } finally { await srv.close(); }
});

test('apps list: the guest Discover card fields', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps');
    const one = body.apps.find((a) => a.slug === 'app-one');
    const two = body.apps.find((a) => a.slug === 'app-two');
    const three = body.apps.find((a) => a.slug === 'app-three');

    // The description is dapp.json's, one line, capped for a two-line card.
    assert.equal(one.description, 'A shared todo list, shaped together.');
    assert.equal(two.description, null);
    assert.equal(three.description.length, 200);
    assert.ok(three.description.endsWith('…'));
    // Only the categories app-manifest.js knows, lower-cased.
    assert.equal(one.category, 'tools');
    assert.equal(two.category, null);
    // Featured by an admin, in their order.
    assert.equal(one.featured, true);
    assert.equal(one.featured_order, 2);
    assert.equal(two.featured, false);
    assert.equal(two.featured_order, null);
    // The card's picture and colour, from what the group chose.
    assert.equal(one.illustration_url, '/app-illustrations/abcabcabcabcabcabcabcabcabcabcab');
    assert.equal(one.illustration_dark_url, null);
    assert.equal(two.illustration_url, null);
    // Its animated preview loop, only ever with a picture under it.
    assert.equal(one.preview_url, '/app-previews/cdecdecdecdecdecdecdecdecdecdecd');
    assert.equal(two.preview_url, null);
    assert.equal(one.icon_color, '#2e6660');
    // Counts arrive as numbers.
    assert.equal(one.member_count, 12);
    assert.equal(one.open_votes, 3);
    assert.equal(two.open_votes, 0);
    // The raw guest probe column never rides the wire shape either.
    assert.ok(!('guest_shell' in one));
  } finally { await srv.close(); }
});

test('apps list: a kind the group did not choose is the one worked out from the description', async () => {
  const pool = makeMockPool();
  const srv = await startTestServer(pool);
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps');
    const one = body.apps.find((a) => a.slug === 'app-one');
    const three = body.apps.find((a) => a.slug === 'app-three');
    assert.equal(one.category, 'tools', 'a kind the group chose always wins');
    assert.equal(three.category, 'food', 'no chosen kind: the inferred one stands in');
    const list = pool.calls.find((c) => /last_deploy_at DESC NULLS LAST/.test(c.sql));
    assert.match(list.sql, /LEFT JOIN app_inferred_categories ic/);
    assert.match(list.sql, /ic\.source_description = COALESCE\(a\.manifest_snapshot->>'description', ''\)/,
      'the stored kind counts only while the description it came from still matches');
  } finally { await srv.close(); }
});

test('apps list: guest_ready reads both probes, and the guest one only where guests exist', () => {
  const { guestReady } = require('../src/services/public-app-directory');
  // Open to anybody: ready whether or not the app host has guests.
  assert.equal(guestReady({ anon_shell: 'public', guest_shell: 'unknown' }, false), true);
  // Open to a guest's token: ready only where the sign-in half is on.
  assert.equal(guestReady({ anon_shell: 'gated', guest_shell: 'public' }, true), true);
  assert.equal(guestReady({ anon_shell: 'gated', guest_shell: 'public' }, false), false);
  // Anything not positively public fails safe.
  assert.equal(guestReady({ anon_shell: 'unknown', guest_shell: 'gated' }, true), false);
  assert.equal(guestReady({ anon_shell: 'gated', guest_shell: 'unknown' }, true), false);
});

// ─── GET /api/public/apps/:slug/overview ─────────────────────────

test('overview: the card, the votes with plain summaries and tallies, and the changes voted in', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps/app-one/overview');
    assert.equal(status, 200);
    assert.equal(body.app.slug, 'app-one');
    assert.equal(body.app.description, 'A shared todo list, shaped together.');
    // How many built it, never who: the overview drops the contributor list.
    assert.equal(body.app.builders, 2);
    assert.ok(!('contributors' in body.app));
    assert.deepEqual(body.votes, [{
      id: 501, pr_number: 41, title: 'Named sections in the list',
      summary: 'What changes', yes: 4, no: 1, promoted_at: '2026-06-11T00:00:00.000Z',
      // No still anybody may see: no pictures (services/shots-public.js).
      pictures: null,
    }]);
    assert.equal(body.merged[0].title, 'Swipe to archive');
    assert.equal(body.merged[0].summary, 'Swipe a done task away.');
    // Its after still where anybody may see it: none here.
    assert.equal(body.merged[0].picture, null);
    // How many took part this week and went live this month: numbers, never who.
    assert.deepEqual(body.activity, { active_week: 14, merged_month: 9 });
    // GitHub is not configured in the test process: the open requests are
    // unknown, which the page shows as nothing rather than "none".
    assert.equal(body.requests, null);
  } finally { await srv.close(); }
});

test('overview: each change that went live says who said yes, in words that name nobody', async () => {
  const { approvedBy } = require('../src/services/public-project');
  assert.equal(approvedBy('3', true), 'community');
  assert.equal(approvedBy(2, false), 'community');
  assert.equal(approvedBy(1, true), 'creator');
  assert.equal(approvedBy('1', false), 'member');
  assert.equal(approvedBy(0, false), null);
  assert.equal(approvedBy(null, false), null);
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps/app-one/overview');
    assert.deepEqual(body.merged.map((m) => [m.title, m.approved_by]), [
      ['Swipe to archive', 'community'],
      ['Bigger buttons', 'creator'],
      ['A first look', null],
    ]);
    assert.ok(!('yes_people' in body.merged[0]) && !('creator_yes' in body.merged[0]));
    // The yeses are the counted ones (the tallies' own predicate), on that revision.
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src/services/public-project.js'), 'utf8');
    assert.match(src, /COUNT\(DISTINCT pv\.user_id\) FROM pr_votes pv\s+WHERE pv\.session_id = cs\.id AND pv\.vote = 'yes'\s+AND \$\{countedVotePredicateSql\('pv', 'cs'\)\}\) AS yes_people/);
    assert.match(src, /pv\.user_id = a\.created_by\s+AND \$\{countedVotePredicateSql\('pv', 'cs'\)\}\) AS creator_yes/);
  } finally { await srv.close(); }
});

test('top contributors: a public project\'s five most, this month and all time, each a username and a count and nothing else', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps/app-one/top-contributors');
    assert.equal(status, 200);
    assert.deepEqual(body, {
      month: [{ username: 'alice', n: 2 }],
      all_time: [{ username: 'alice', n: 9 }, { username: 'bob', n: 4 }],
    });
    assert.ok(!/display_name|Alice A|"id"|wallet/.test(JSON.stringify(body)));
  } finally { await srv.close(); }
});

test('top contributors: 404 for everything the public directory does not list', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    for (const slug of ['secret-app', 'self-app', 'suspended-app', 'error-app', 'no-such-app', 'Bad_Slug']) {
      const { status, body } = await get(srv.baseUrl, `/api/public/apps/${slug}/top-contributors`);
      assert.equal(status, 404, slug);
      assert.deepEqual(body, { error: 'App not found' });
    }
  } finally { await srv.close(); }
});

test('overview: nothing in it names a person or a wallet', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps/app-one/overview');
    const text = JSON.stringify(body);
    assert.ok(!/alice|bob|wallet_address|username/.test(text), text);
  } finally { await srv.close(); }
});

test('overview: 404 for everything the public directory does not list', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    for (const slug of ['secret-app', 'self-app', 'suspended-app', 'error-app', 'no-such-app', 'Bad_Slug']) {
      const { status, body } = await get(srv.baseUrl, `/api/public/apps/${slug}/overview`);
      assert.equal(status, 404, slug);
      assert.deepEqual(body, { error: 'App not found' });
    }
  } finally { await srv.close(); }
});

test('plainSummary: the first paragraph, as plain words', () => {
  const { plainSummary } = require('../src/services/public-project');
  assert.equal(plainSummary('**Bold** and `code` and [a link](https://x.test).\n\nMore.'), 'Bold and code and a link.');
  assert.equal(plainSummary('- one\n- two'), 'one two');
  assert.equal(plainSummary(''), null);
  assert.equal(plainSummary(null), null);
  // A single word longer than the limit has no word break: the hard cut stands.
  const unbroken = plainSummary('y'.repeat(300));
  assert.equal(unbroken.length, 240);
  assert.ok(unbroken.endsWith('…'));
});

test('plainSummary: a long preview ends on a whole word, marker dropped', () => {
  const { plainSummary } = require('../src/services/public-project');
  const long = 'alpha beta, '.repeat(40);
  const preview = plainSummary(long);
  assert.ok(preview.endsWith('…'), preview);
  assert.ok(preview.length <= 240, preview);
  const body = preview.slice(0, -1);
  assert.match(body[body.length - 1], /[a-z]/, preview); // never ",…" or " …"
  assert.ok(long.startsWith(body), preview); // nothing invented or reordered
  assert.ok([' ', ','].includes(long[body.length]), preview); // ends at a word boundary
});

test('plainSummary: a word ending exactly at the limit is kept whole', () => {
  const { plainSummary } = require('../src/services/public-project');
  const word = 'b'.repeat(119);
  const preview = plainSummary(`${'a'.repeat(119)} ${word} tail`);
  assert.equal(preview, `${'a'.repeat(119)} ${word}…`);
  assert.ok(preview.endsWith(`${word}…`), preview);
});

test('openRequests: titles and a count from the public issues, null when unreadable', async () => {
  const { openRequests } = require('../src/services/public-project');
  const gh = {
    isEnabled: () => true,
    fetchPublicIssues: async () => ({
      issues: [
        { number: 3, title: '  Seven day forecast ' },
        { number: 4, title: 'A pull request', pull_request: {} },
        { number: 5, title: 'Wind arrows' },
      ],
      truncatedList: false,
    }),
  };
  assert.deepEqual(await openRequests('https://github.com/o/r', gh), {
    total: 2, more: false, items: [{ number: 3, title: 'Seven day forecast' }, { number: 5, title: 'Wind arrows' }],
  });
  assert.equal(await openRequests('https://github.com/o/r', { ...gh, isEnabled: () => false }), null);
  assert.equal(await openRequests('https://github.com/o/r', { ...gh, fetchPublicIssues: async () => ({ issues: [], note: 'issues unavailable' }) }), null);
  assert.equal(await openRequests('https://github.com/o/r', { ...gh, fetchPublicIssues: async () => { throw new Error('down'); } }), null);
  assert.equal(await openRequests('not a repo', gh), null);
});

// ─── GET /api/public/apps/:slug/contributors ─────────────────────

test('contributors: 200 for a view-public app', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps/app-one/contributors');
    assert.equal(status, 200);
    assert.equal(body.slug, 'app-one');
    assert.equal(body.contributors.length, 2);
    assert.deepEqual(
      body.contributors.map((c) => c.username).sort(),
      ['alice', 'bob']
    );
  } finally { await srv.close(); }
});

test('contributors: include_wallets=0 omits wallet_address', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/apps/app-one/contributors?include_wallets=0');
    for (const c of body.contributors) {
      assert.ok(!('wallet_address' in c));
    }
  } finally { await srv.close(); }
});

test('contributors: 404 for a view-private app (non-disclosure)', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status } = await get(srv.baseUrl, '/api/public/apps/secret-app/contributors');
    assert.equal(status, 404);
  } finally { await srv.close(); }
});

test('contributors: 404 for a self-hosted app', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status } = await get(srv.baseUrl, '/api/public/apps/self-app/contributors');
    assert.equal(status, 404);
  } finally { await srv.close(); }
});

test('contributors: 404 for an app moderators suspended', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/apps/suspended-app/contributors');
    assert.equal(status, 404);
    assert.deepEqual(body, { error: 'App not found' });
  } finally { await srv.close(); }
});

test('contributors: 404 for every hidden app status, same body as unknown', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const unknown = await get(srv.baseUrl, '/api/public/apps/nope/contributors');
    for (const slug of ['error-app', 'creating-app', 'secrets-app']) {
      const { status, body } = await get(srv.baseUrl, `/api/public/apps/${slug}/contributors`);
      assert.equal(status, 404, slug);
      assert.deepEqual(body, unknown.body, slug);
    }
  } finally { await srv.close(); }
});

test('contributors: the per-slug read and the directory share one hidden-status list', () => {
  const route = withMockPool(makeMockPool(), () => require('../src/routes/public-api'));
  const directory = require('../src/services/public-app-directory');
  assert.equal(route.HIDDEN_APP_STATUSES, directory.HIDDEN_APP_STATUSES);
  for (const status of directory.HIDDEN_APP_STATUSES) {
    assert.equal(directory.isPublicDirectoryApp({ ...APP_BY_SLUG['app-one'], status }), false, status);
  }
  assert.equal(directory.isPublicDirectoryApp(APP_BY_SLUG['app-one']), true);
  assert.equal(directory.isPublicDirectoryApp(undefined), false);
});

test('contributors: 404 for an unknown slug', async () => {
  const srv = await startTestServer(makeMockPool());
  try {
    const { status } = await get(srv.baseUrl, '/api/public/apps/nope/contributors');
    assert.equal(status, 404);
  } finally { await srv.close(); }
});

// ─── Unit tests for the exported helpers ─────────────────────────

test('shapeContributor: wallet included by default, omitted when off', () => {
  const { shapeContributor } = withMockPool(makeMockPool(), () =>
    require('../src/routes/public-api')
  );
  const row = { user_id: 10, username: 'alice', wallet_address: 'ut1abc' };
  assert.deepEqual(shapeContributor(row, true), {
    user_id: 10, username: 'alice', wallet_address: 'ut1abc',
  });
  assert.deepEqual(shapeContributor(row, false), { user_id: 10, username: 'alice' });
  // null wallet surfaces as explicit null when included.
  assert.equal(
    shapeContributor({ user_id: 11, username: 'bob', wallet_address: null }, true).wallet_address,
    null
  );
});

test('loadContributors: groups rows by app id; empty ids → empty map', async () => {
  const pool = makeMockPool();
  const { loadContributors } = withMockPool(pool, () => require('../src/routes/public-api'));
  const empty = await loadContributors(pool, []);
  assert.equal(empty.size, 0);

  const byApp = await loadContributors(pool, [1, 2]);
  assert.deepEqual(byApp.get(1).map((r) => r.username).sort(), ['alice', 'bob']);
  assert.deepEqual(byApp.get(2).map((r) => r.username), ['alice']);
});

// ─── PUBLIC_PATHS wiring ─────────────────────────────────────────

test('the /api/public/ prefix is in the auth middleware allowlist', () => {
  const src = require('node:fs').readFileSync(
    require.resolve('../src/middleware/auth'), 'utf8'
  );
  assert.match(src, /'\/api\/public\/'/);
});

// ─── GET /api/public/waitlist/options ────────────────────────────
//
// There was no route-level test for this endpoint at all: the CORS suite
// mounts a stand-in handler and asserts headers only, and the questions
// suite tests the service beneath it. So the composition the route does —
// the static option maps PLUS a `waitlist_url` built from config — was
// unpinned in both directions. It needs no rows; the pool mock goes unused.

test('waitlist options: the marketing waitlist URL comes from config', async () => {
  const srv = await startTestServer(makeMockPool(), { marketingBaseUrl: 'https://example.test' });
  try {
    const { status, body } = await get(srv.baseUrl, '/api/public/waitlist/options');
    assert.equal(status, 200);
    // Absolute, this deployment's configured origin, no query, no trailing
    // slash. The landing's primary pill is this string, so a client never
    // hardcodes the host.
    assert.equal(body.waitlist_url, 'https://example.test/waitlist');
    // The site's front door rides along, for the landing's "Learn more".
    assert.equal(body.marketing_url, 'https://example.test');
    // And the privacy notice the sign-in line and Settings › About link to
    // (#5094, #5106), on the same site.
    assert.equal(body.privacy_link, 'https://example.test/legal/privacy-notice');
    // And the two other legal pages the terms name, which Settings › About
    // lists beside them (#6043).
    assert.equal(body.child_safety_link, 'https://example.test/legal/child-safety-standards');
    assert.equal(body.account_deletion_link, 'https://example.test/legal/account-deletion');
  } finally { await srv.close(); }
});

test('waitlist options: an unconfigured origin still serves a usable URL', async () => {
  // waitlistUrl() is never null — normalizeBaseUrl falls back — so the field
  // is always present and always absolute. A client may rely on that.
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/waitlist/options');
    assert.equal(body.waitlist_url, 'https://onhomeroom.com/waitlist');
    assert.equal(body.marketing_url, 'https://onhomeroom.com');
    assert.equal(body.privacy_link, 'https://onhomeroom.com/legal/privacy-notice');
    assert.equal(body.child_safety_link, 'https://onhomeroom.com/legal/child-safety-standards');
    assert.equal(body.account_deletion_link, 'https://onhomeroom.com/legal/account-deletion');
  } finally { await srv.close(); }
});

test('waitlist options: the seven question maps are served untouched beside it', async () => {
  // The route spreads publicOptions() into a fresh object, so the added field
  // must not disturb — or mutate — the service's constants.
  const questions = require('../src/services/waitlist-questions');
  // By VALUE, before the request: publicOptions() builds a fresh outer object
  // around the same seven constant maps every call, so holding its return
  // value would be holding the very objects a mutation would change — the
  // comparison below would pass however badly the route misbehaved. The maps
  // are plain string records, so a deep clone is a faithful snapshot.
  const expected = structuredClone(questions.publicOptions());
  const srv = await startTestServer(makeMockPool(), { marketingBaseUrl: 'https://example.test' });
  try {
    const { body } = await get(srv.baseUrl, '/api/public/waitlist/options');
    for (const key of Object.keys(expected)) {
      assert.deepEqual(body[key], expected[key], `${key} no longer matches the service`);
    }
    assert.deepEqual(
      Object.keys(body).sort(),
      [...Object.keys(expected), 'account_deletion_link', 'child_safety_link', 'data_protection_email', 'marketing_url', 'native_sign_in_providers', 'phone_sign_in', 'privacy_link', 'sign_in_providers', 'story_landing', 'terms_link', 'waitlist_enabled', 'waitlist_url'].sort(),
      'the public payload grew or lost a field'
    );
    // And the service's own constants are unmutated by the spread: the live
    // maps still equal the pre-request snapshot.
    assert.deepEqual(questions.publicOptions(), expected);
  } finally { await srv.close(); }
});

test('waitlist options: whether new accounts wait is on unless an admin switched the waitlist off (#6633)', async () => {
  const on = await startTestServer(makeMockPool());
  try {
    const { body } = await get(on.baseUrl, '/api/public/waitlist/options');
    assert.equal(body.waitlist_enabled, true, 'no stored setting is the waitlist');
  } finally { await on.close(); }

  const base = makeMockPool();
  const stored = {
    ...base,
    query: async (sql, params = []) => {
      if (/FROM platform_settings s/.test(String(sql)) && params[0] === 'waitlist_enabled') {
        return { rows: [{ value: 'false', updated_at: new Date(), updated_by: 'admin' }] };
      }
      return base.query(sql, params);
    },
  };
  const off = await startTestServer(stored);
  try {
    const { body } = await get(off.baseUrl, '/api/public/waitlist/options');
    assert.equal(body.waitlist_enabled, false);
  } finally { await off.close(); }
});

test('waitlist options: the never-public fields are still absent', async () => {
  // Mirrors tests/waitlist-questions.test.js's two absence assertions, one
  // level up: `max_invites` is server-side policy and `discovery_detail_labels`
  // belongs to a retired question. Neither may reappear through the route.
  const srv = await startTestServer(makeMockPool());
  try {
    const { body } = await get(srv.baseUrl, '/api/public/waitlist/options');
    assert.equal('max_invites' in body, false);
    assert.equal('discovery_detail_labels' in body, false);
  } finally { await srv.close(); }
});

test('a waitlist join stores where the landing page sent them, a host only (#6540)', async () => {
  const calls = [];
  const pool = {
    query: async (sql, params = []) => {
      const s = String(sql);
      calls.push({ sql: s, params });
      if (/INSERT INTO waitlist_signups/.test(s)) return { rows: [{ submitted_at: '2026-11-09T10:00:00Z' }] };
      if (/FROM waitlist_signups WHERE invite_code/.test(s)) return { rows: [] };
      throw new Error(`unhandled mock SQL: ${s.slice(0, 90)}`);
    },
  };
  const srv = await startTestServer(pool, {});
  const join = (body) => fetch(`${srv.baseUrl}/api/public/waitlist`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());
  try {
    // A full URL is kept as its host, never its path or query.
    await join({ email: 'ada@example.com', referrer_host: 'https://discord.com/channels/12?secret=1',
      utm_source: 'x', utm_campaign: 'launch', ref: 'post-1' });
    const first = calls.find((c) => /INSERT INTO waitlist_signups/.test(c.sql));
    // $6 is which form the signup came from (Admin › Journey's "where they
    // signed up"); the landing page's arrival facts follow it.
    assert.equal(first.params[5], 'form');
    assert.deepEqual(first.params.slice(6), ['discord.com', 'x', 'launch', 'post-1']);

    // Present but empty: looked for, none given, never a blank field.
    calls.length = 0;
    await join({ email: 'bo@example.com', referrer_host: '' });
    const none = calls.find((c) => /INSERT INTO waitlist_signups/.test(c.sql));
    assert.deepEqual(none.params.slice(6), ['none', null, null, null]);

    // Absent: not recorded at all.
    calls.length = 0;
    await join({ email: 'cy@example.com' });
    const absent = calls.find((c) => /INSERT INTO waitlist_signups/.test(c.sql));
    assert.deepEqual(absent.params.slice(6), [null, null, null, null]);

    // A tag that fails its pattern is dropped, not stored.
    calls.length = 0;
    await join({ email: 'di@example.com', utm_source: 'two words', utm_campaign: 'a/b', ref: '<script>' });
    const bad = calls.find((c) => /INSERT INTO waitlist_signups/.test(c.sql));
    assert.deepEqual(bad.params.slice(6), [null, null, null, null]);
  } finally { await srv.close(); }
});
