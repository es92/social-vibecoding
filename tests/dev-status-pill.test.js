// The composite status pill (app-view.js statusPillState / statusPillHtml /
// blockReasons).
//
// A proposal card used to be able to show SEVEN separate elements all
// answering "where is this in its life": the proportional tally pill, a
// pulsing "Vote" badge, a merge-state badge, a checks badge, a console-errors
// badge, an advisory chip and an explicit-approval chip. They collapse into
// ONE pill chosen by a strict precedence, and this file is that precedence's
// contract:
//
//   0 settled → 1 in flight → 2 blocked → 3 contested → 4 counting down
//   → 5 needs your vote → 6 plain tally
//
// The load-bearing rule: a proposal whose checks FAIL must never degrade to
// reading as a neutral tally, because the pill's whole job is that a glance
// says whether the thing can land.
//
// Run with: node --test tests/dev-status-pill.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { api, mergedCardHtml } = require('./lib/dev-card-html');
const { message } = require('./lib/platform-i18n');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

// ── Rendering the pill ──────────────────────────────────────────────────
//
// `statusPillHtml` built the markup as a string; #1367's card chunk moved it
// to frontend/src/features/dev-board/card/dev-card.tsx (`StatusPill`), which
// renders `statusPillState`'s output — the half this file mostly tests, and
// the half worth unit-testing. This composes the two exactly as a card does.
// A state with no label draws nothing, which is what the '' cases below mean.
function pillHtml(AppView, item, opts) {
  const s = AppView.statusPillState(item, opts);
  if (!s || !s.label) return '';
  return renderToHtml(createElement(api().StatusPill, { s, inline: !!(opts && opts.inline) }));
}


const MERGE_STATUS_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'merge-status.js'), 'utf8');
const SRC = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'app-view.js'), 'utf8');

const ME = 42;

function makeAppView(opts) {
  const o = opts || {};
  const sandbox = {
    console,
    relTime: () => 'just now',
    escapeHtml: (s) => String(s == null ? '' : s),
    escapeAttr: (s) => String(s == null ? '' : s),
    App: { user: { id: o.userId != null ? o.userId : ME, canAdminWrite: !!o.admin } },
    Kudos: { renderButton: () => '<button class="gc-vote-btn">kudos</button>',
      attach: () => {}, _ensureCache: () => ({ count: 0 }), give: () => {}, retract: () => {} },
    PlatformUI: { isTouch: () => !!o.touch, actionSheet: (spec) => { sandbox.__sheet = spec; },
      toast: () => {} },
    ConfirmModal: { show: async () => true },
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
  vm.runInContext(`${MERGE_STATUS_SRC}\n${SRC}\n;globalThis.__AppView = AppView;`, sandbox);
  const AppView = sandbox.__AppView;
  AppView._proposalsCtx = { majority: o.majority != null ? o.majority : 3 };
  AppView._mergedCtx = { majority: 3 };
  AppView._visualsOpen = new Set();
  AppView._govProposals = [];
  AppView._ghIssuesMeta = {};
  if (o.readOnly) AppView.appData = { slug: 'x', can_collaborate: false };
  AppView.__sandbox = sandbox;
  return AppView;
}

const PR = (over) => ({
  id: 7, pr_number: 700, pr_title: 'Tidy the header', username: 'someone',
  user_id: 999, status: 'promoted', created_at: '2026-06-01T00:00:00Z',
  yes_count: 0, no_count: 0, ...over,
});

function menuKeyOf(html) {
  const m = html.match(/data-card-menu="([^"]+)"/);
  return m ? m[1] : null;
}
function menuItems(AppView, html) {
  const k = menuKeyOf(html);
  return k ? (AppView._cardMenus[k] || []) : [];
}
function menuLabels(AppView, html) {
  return menuItems(AppView, html).map((it) => it.label);
}

const hoursAhead = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

// ── Precedence, tier by tier ────────────────────────────────────────────

test('tier 0 — a merged row is settled and reads ✓ Live, in green', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({ status: 'merged', yes_count: 5 }));
  assert.equal(s.tier, 0);
  // The newcomer's word (first-session run-through, 4 Oct 2026). #3848 drew
  // it grey, as a done state with no fill; #3873 brought the green back for
  // Live: the `ok` tone, the green wash with a check.
  assert.equal(s.label, '✓ Live');
  assert.equal(s.tone, 'ok');
  assert.match(pillHtml(AppView, PR({ status: 'merged', yes_count: 5 })),
    /class="gc-vote-count gc-vote-count-ok dev-status-pill dev-status-pill-block"[^>]*><span class="gc-vote-count-label">✓ Live<span class="gc-vote-count-suffix" title="5 yes and 0 no\. It needed 3 yes to pass\."> · 5 yes<\/span><\/span>/,
    'the block pill takes the green wash (app.css `.dev-status-pill-block.gc-vote-count-ok`) and keeps its final tally');
  // No counted votes: nothing follows the word, never "0/3".
  assert.match(pillHtml(AppView, PR({ status: 'merged' })),
    /<span class="gc-vote-count-label">✓ Live<\/span>/);
  // The card's spine, and the folded row's, follow the tone (edgeFor).
  const { edgeFor } = loadTsx('frontend/src/features/dev-board/card/dev-card.tsx');
  assert.equal(edgeFor({ key: 'session:1', pill: { state: s } }), 'ok');
  const deployed = AppView.statusPillState(PR({ status: 'merged', deployment_state: 'deployed' }));
  assert.equal(edgeFor({ key: 'session:1', pill: { state: deployed } }), 'ok');
});

test('#6233: a Live change this tab is older than says so, and offers the reload', () => {
  const AppView = makeAppView();
  AppView.appData = { slug: 'usernode', self_hosted: true };
  const item = PR({ status: 'merged', deployment_state: 'deployed', live_at: '2026-11-03T10:00:00Z' });
  const plain = AppView.statusPillState(item);
  assert.equal(plain.key, 'deployed', 'a tab on the running build reads plain Live');
  assert.equal(plain.label, '✓ Live');
  // The tab-build store (frontend/src/lib/tab-build.ts) says this tab's
  // build is older than the change.
  AppView.__sandbox.UsernodeReact = { tabBuild: { tabLacks: () => true } };
  const stale = AppView.statusPillState(item);
  assert.equal(stale.key, 'deployed_reload');
  assert.equal(stale.label, '✓ Live · reload to get it');
  assert.match(stale.title, /reload to get it here/);
});

test('tier 0 — derived deployment state distinguishes live, pending, and stalled merges', () => {
  const AppView = makeAppView();
  const deployed = AppView.statusPillState(PR({ status: 'merged', deployment_state: 'deployed' }));
  assert.equal(deployed.label, '✓ Live');
  assert.equal(deployed.key, 'deployed');
  assert.equal(deployed.tone, 'ok');

  const deploying = AppView.statusPillState(PR({ status: 'merged', deployment_state: 'deploying' }));
  assert.equal(deploying.label, 'Going live…');
  assert.equal(deploying.tone, 'progress');
  assert.equal(deploying.spinner, true);

  const stalled = AppView.statusPillState(PR({ status: 'merged', deployment_state: 'stalled' }));
  assert.equal(stalled.label, 'Stuck going live');
  assert.equal(stalled.tone, 'blocked');
});

test('merged child proposals say whether delivery is pending, failed or confirmed; unknown reads as plain Live', () => {
  const AppView = makeAppView();
  const state = deployment_state => AppView.statusPillState(PR({
    status: 'merged', deployment_kind: 'child', deployment_state,
  }));
  assert.equal(state('deployed').label, '✓ Live');
  assert.equal(state('pending').label, 'Going live…');
  assert.equal(state('pending').key, 'delivery_pending');
  assert.equal(state('failed').label, 'Couldn’t go live');
  assert.equal(state('failed').tone, 'blocked');
  // #3368: `unknown` is the absence of evidence (e.g. a container deployed
  // before revision labels existed), not a problem to flag on every row.
  assert.equal(state('unknown').label, '✓ Live');
  assert.equal(state('unknown').key, 'merged');
  assert.equal(state('unknown').tone, 'ok');
  assert.equal(state(undefined).label, '✓ Live');
  // #3873 greens only the Live pill: a change that is still going live stays
  // grey, and one that could not go live stays red.
  assert.equal(state('deployed').tone, 'ok');
  assert.equal(state('pending').tone, 'neutral');
});

// #3873: "live should be green". A live card on the board wears the green
// pill and the green spine together; one still going live keeps the grey of
// both. The declared check walks the same chain on the demo's Done column
// (9100027 is seeded `deployed` there), so this resolves it against the
// markup the real card renders before a staging run has to.
test('a live card wears the green pill and the green edge; one going live stays grey', () => {
  const AppView = makeAppView();
  const live = mergedCardHtml(AppView, PR({
    id: 9100027, status: 'merged', merged_at: '2026-06-01T00:00:00Z', yes_count: 3,
    deployment_state: 'deployed',
  }), 3);
  assert.match(live, /^<div class="gc-vote-item[^"]*"[^>]*data-edge="ok"[^>]*data-proposal-row="9100027"/);
  assert.match(live, /<span class="gc-vote-count gc-vote-count-ok dev-status-pill dev-status-pill-block"[^>]*><span class="gc-vote-count-label">✓ Live<span class="gc-vote-count-suffix" title="3 yes and 0 no\. It needed 3 yes to pass\."> · 3 yes<\/span><\/span>/);

  const going = mergedCardHtml(AppView, PR({
    id: 9100000, status: 'merged', merged_at: '2026-06-01T00:00:00Z', yes_count: 3,
    deployment_kind: 'child', deployment_state: 'pending',
  }), 3);
  assert.match(going, /^<div class="gc-vote-item[^"]*"[^>]*data-edge="neutral"/);
  assert.match(going, /gc-vote-count-neutral[^"]*"[^>]*><span class="gc-vote-count-label">Going live…<\/span>/);

  // The declared check reads the board's Done row, where people see it: the
  // full card that drew this pill on the board (`?cards=open`) is gone.
  const DAPP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dapp.json'), 'utf8'));
  const check = DAPP.tests.find((t) => /#3873/.test(t.name || ''));
  assert.ok(check, 'a declared check pins the green Live row');
  assert.match(check.path, /[?&]demo=1[&#][\s\S]*col=done/);
  assert.ok(check.expectSelector.includes(
    ':has([data-proposal-row="9100027"][data-ws-for="900006"] .dev-ws-wrow-status > .dev-ws-wrow-live[data-state-tag])'));
});

test('the Done summary reports a child app’s latest delivery outcome', () => {
  const AppView = makeAppView();
  const status = state => {
    AppView._mergedCtx = { deployment: { kind: 'child', state,
      runningSha: 'abcdef0123456789abcdef0123456789abcdef01' } };
    return AppView._doneDeploymentStatus();
  };
  assert.match(status('pending').text, /awaiting deployment/);
  assert.match(status('failed').text, /deploy failed/);
  assert.equal(status('unknown'), null, 'no evidence either way is not worth a summary line (#3368)');
  assert.match(status('deployed').text, /abcdef0/);
});

test('tier 1 — merging stays in the bar; resolving became a tag', () => {
  const AppView = makeAppView();
  // Merging, even with failing checks and a conflict recorded: the merge is
  // happening, which is the highest-signal thing the BAR can say — and it is
  // still about the vote, because merging is what a won vote turns into.
  const merging = AppView.statusPillState(PR({
    status: 'merging', check_state: 'failing', merge_conflict_state: 'failed',
  }));
  assert.equal(merging.tier, 1);
  assert.equal(merging.label, 'Going live…');
  assert.equal(merging.tone, 'progress');
  assert.ok(merging.spinner, 'in-flight stages carry the spinner');

  // Resolving conflicts is mechanical plumbing, not a stage of the vote, so
  // it left the bar. The bar falls through to the vote; the fact is a tag.
  const row = PR({ resolving: true, check_state: 'failing' });
  const resolving = AppView.statusPillState(row);
  assert.ok(resolving.key !== 'resolving', 'the bar no longer says it');
  assert.ok(['needs_vote', 'tally'].includes(resolving.key), 'the bar is the vote');
  const tag = AppView.statusTagSpecs(row, {}).find((t) => t.key === 'tag-resolving');
  assert.ok(tag, 'and the fact is a tag');
  assert.equal(tag.label, 'Resolving conflicts automatically…');
  assert.ok(tag.spinner, 'in flight, so it spins');
});

test('a hard block no longer takes the bar: the vote shows, the block is a tag', () => {
  const AppView = makeAppView();
  // The vote is won and a merge window is running. The bar used to drop the
  // tally and say "Checks failing · 2" instead, on the reasoning that a count
  // does not matter when it cannot land. The bar is the VOTE now, so it keeps
  // counting, and the block is said beside it.
  const row = PR({
    check_state: 'failing',
    test_results: [
      { name: 'Home', status: 'pass' },
      { name: 'Feed', status: 'fail' },
      { name: 'Board', status: 'fail' },
    ],
    yes_count: 5, votes_required: 3, merge_window_ends_at: hoursAhead(4),
  });
  const s = AppView.statusPillState(row);
  assert.ok(s.tier !== 2, 'the bar is not a block tier any more');
  assert.ok(!/Checks failing/.test(s.label), 'and says nothing about checks');
  assert.ok(s.fill, 'the tally rides again — that is the point of the move');

  const tags = AppView.statusTagSpecs(row, {});
  const failing = tags.find((t) => t.key === 'tag-checks_failing');
  assert.ok(failing, 'the block is a tag');
  assert.equal(failing.label, 'Checks failing · 2', 'counting the failures, as the bar did');
  assert.match(failing.cls, /red/, 'blocking tags are red');
});

test('every hard blocking state is a red tag, in severity order', () => {
  const AppView = makeAppView();
  const cases = [
    [{ merge_conflict_state: 'failed' }, 'Needs manual resolution'],
    // #2221: the label names the next action now. The TONE is what this
    // test is about and it is unchanged — a refused merge is still red,
    // because a person really does have to act on it.
    [{ merge_conflict_state: 'conflict' }, 'Needs author to sync with main'],
    [{ check_state: 'error' }, 'Checks couldn’t run'],
    [{ check_state: 'error', preview_state: 'failed', staging_error: 'app exited' }, 'Preview won’t boot'],
    [{ check_state: 'failing', test_results: [] }, 'Checks failing'],
  ];
  for (const [row, label] of cases) {
    const tags = AppView.statusTagSpecs(PR(row), {});
    const tag = tags.find((t) => t.label === label);
    assert.ok(tag, label);
    assert.match(tag.cls, /red/, `${label} blocks, so it is red`);
    // ...and the bar is untouched by any of them.
    assert.ok(!/Conflict|conflict|Checks|boot/.test(AppView.statusPillState(PR(row)).label),
      `the bar says nothing about ${label}`);
  }
  // BOTH are drawn now. The bar could only ever admit one, which is why a
  // conflict used to HIDE a checks failure; severity still decides the order.
  const both = PR({ merge_conflict_state: 'failed', check_state: 'failing', test_results: [] });
  // Joined rather than deep-compared: arrays built inside the vm realm carry
  // that realm's prototypes, which trips deepStrictEqual on identity alone.
  const labels = AppView.statusTagSpecs(both, {}).map((t) => t.label).join(' | ');
  assert.equal(labels, 'Needs manual resolution | Checks failing',
    'every reason, worst first');
});

test('soft reasons are amber tags, and the bar just counts the vote', () => {
  const AppView = makeAppView();
  // Behind main resolves itself, so it never stopped the thing landing. It
  // used to ride the bar as "Behind main · 3 · 1/3" — the fact and the tally
  // sharing one label. They are two things now, said in two places.
  const row = PR({ behind_main: 3, yes_count: 1, votes_required: 3 });
  const s = AppView.statusPillState(row);
  assert.ok(!/Behind main/.test(s.label), 'the bar is the vote alone');
  assert.match(s.label, /1\s*\/\s*3|1\/3/, 'and still carries the count');

  const tag = AppView.statusTagSpecs(row, {}).find((t) => t.key === 'tag-behind');
  assert.ok(tag, 'behind main is a tag');
  assert.equal(tag.label, 'Behind main · 3');
  assert.match(tag.cls, /amber/, 'soft, so amber rather than red');
});

test('checks in flight are a neutral, spinning tag — they outrank nothing now', () => {
  const AppView = makeAppView();
  const pending = PR({ check_state: 'pending' });
  const running = AppView.statusTagSpecs(pending, {}).find((t) => t.key === 'tag-checks-running');
  assert.ok(running);
  assert.equal(running.label, 'Checks', '#4628: one word for the whole run');
  assert.ok(running.progress && running.progress.indeterminate, 'the bar pulses before the total is known');
  assert.match(running.cls, /zinc/, 'nobody has to act, so neutral');
  assert.ok(running.spinner, 'in flight, so it spins');
  assert.ok(!/Checks/.test(AppView.statusPillState(pending).label), 'the bar is the vote');

  // #607: nothing recorded at all — the first run hasn't stamped 'pending'.
  const fresh = PR({});
  const starting = AppView.statusTagSpecs(fresh, {}).find((t) => t.key === 'tag-checks-running');
  assert.ok(starting);
  assert.equal(starting.label, 'Checks starting…');
  assert.ok(starting.progress && starting.progress.indeterminate, 'the busy bar covers the build too');
  assert.ok(starting.spinner);
});

test('a deferred run is not "running": the tag says deferred and does not spin (#2247)', () => {
  // check_state 'pending' with check_phase 'deferred' is a run that stopped
  // on purpose after the build: the head conflicts with main and the tests
  // wait for one that merges. merge-status.js and the checks panel said so;
  // the card's tag kept a spinner and "Checks running…" beside a body that
  // read "Checks deferred until this merges cleanly".
  const AppView = makeAppView();
  const deferred = PR({ check_state: 'pending', check_phase: 'deferred' });
  const tags = AppView.statusTagSpecs(deferred, {});
  assert.equal(tags.find((t) => t.key === 'tag-checks-running'), undefined, 'no spinner over nothing');
  const tag = tags.find((t) => t.key === 'tag-checks-deferred');
  assert.ok(tag, 'the tag exists');
  assert.equal(tag.label, 'Checks deferred', 'the same words as the panel (CHECKS_PHASE_COPY)');
  assert.ok(!tag.spinner);
  assert.match(tag.cls, /amber/, 'worth knowing, nobody has to act: soft');
  assert.match(tag.title, /conflicts with main/);
  assert.equal(tag.data['data-status-tag'], 'checks-deferred');
  // And the pill agrees.
  const ms = AppView.__sandbox.MergeStatus.lifecycle(deferred);
  assert.equal(ms.key, 'checks_deferred');
});

// services/main-watch.js pauses an app's merges when main's unit suite is
// red; the per-row main_healthy gate in mergeRequirements says so.
const PAUSED_GATE = (over) => ({
  key: 'main_healthy', label: 'Main is healthy', actor: 'admin', state: 'blocked',
  detail: {
    paused: true, confirming: false,
    note: "main's unit suite is failing since fffffff (shared-sessions returns linked_issues per row); merges are paused until a fix lands or an admin resumes them",
    ...over,
  },
});
const PASSED = { status: 'promoted', check_state: 'passing', yes_count: 3, votes_required: 3 };

test('votes passed, checks green, main paused: the card says so instead of "merging shortly"', () => {
  // The afternoon a flaky test paused the platform's merges, every card read
  // "Passed, merging shortly" while nothing merged. The pause is the app's
  // state, and it is the one thing that decides whether "shortly" is true.
  // Two surfaces read it: the board card's TAG (blockReasons → statusTagSpecs)
  // and the one-slot pill of the dev-chat header and home strip
  // (MergeStatus.lifecycle).
  const AppView = makeAppView();
  const MergeStatus = AppView.__sandbox.MergeStatus;
  const paused = PR({ ...PASSED, mergeRequirements: { gates: [PAUSED_GATE()] } });

  const s = MergeStatus.lifecycle(paused);
  assert.equal(s.key, 'main_paused');
  assert.equal(s.label, 'Approved, going live is paused', 'the same shape as "Passed, merging shortly", which it replaces');
  assert.equal(s.tone, 'amber', 'a condition somebody may need to act on');
  assert.match(s.title, /shared-sessions returns linked_issues per row/, 'the tooltip names the test');
  assert.match(s.title, /Nothing about this change is wrong/);

  // The board card: the bar is the vote, the tag is the pause, and the pill
  // carries the reason for the detail view.
  const tag = AppView.statusTagSpecs(paused, {}).find((t) => t.key === 'tag-main_paused');
  assert.ok(tag, 'the tag exists');
  assert.equal(tag.label, 'Going live is paused');
  assert.match(tag.title, /^Main's unit suite is failing since fffffff/);
  assert.match(tag.title, /Nothing about this change is wrong/);
  assert.ok(!tag.spinner);
  assert.match(tag.cls, /red/, 'it stops the merge, so blocking tone');
  assert.ok(AppView.statusPillState(paused).reasons.some((r) => r.key === 'main_paused'));

  // A provisional pause says the re-run is on.
  const confirming = PR({ ...PASSED, mergeRequirements: { gates: [PAUSED_GATE({ confirming: true })] } });
  assert.equal(AppView.statusTagSpecs(confirming, {}).find((t) => t.key === 'tag-main_paused').label,
    'Going live is paused · re-checking main');
  assert.equal(MergeStatus.lifecycle(confirming).key, 'main_paused');

  // Not paused: the pill it always was.
  const fine = PR({ ...PASSED, mergeRequirements: { gates: [{ ...PAUSED_GATE(), state: 'done', detail: null }] } });
  assert.equal(MergeStatus.lifecycle(fine).key, 'ready');
  assert.equal(AppView.statusTagSpecs(fine, {}).find((t) => t.key === 'tag-main_paused'), undefined);
  // A level-and-green head under the pause is going to merge: its step is
  // 'done' with the pass-through named, and it keeps the green pill.
  const through = PR({
    ...PASSED,
    mergeRequirements: { gates: [{ ...PAUSED_GATE(), state: 'done', detail: { passThrough: 'level_and_green', note: 'x' } }] },
  });
  assert.equal(MergeStatus.lifecycle(through).key, 'ready');
  assert.equal(AppView.statusTagSpecs(through, {}).find((t) => t.key === 'tag-main_paused'), undefined);
  // No requirements block at all (an older row): nothing invented.
  assert.equal(MergeStatus.lifecycle(PR(PASSED)).key, 'ready');
  // Merged rows are settled; the pause is about what has not merged yet.
  assert.equal(MergeStatus.lifecycle(PR({ ...paused, status: 'merged' })).key, 'merged');
});

test('tier 3 — contested turns the timed path off and says so', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({
    check_state: 'passing', contested: true, yes_count: 4, no_count: 3, votes_required: 6,
  }));
  assert.equal(s.tier, 3);
  assert.equal(s.label, 'Needs a conversation · 4/6');
  assert.equal(s.tone, 'attention');
  assert.ok(s.fill);
});

test('tier 4 — merge countdown, with the tally riding along below threshold', () => {
  const AppView = makeAppView();
  const reached = AppView.statusPillState(PR({
    check_state: 'passing', yes_count: 3, votes_required: 3, merge_window_ends_at: hoursAhead(48),
  }));
  assert.equal(reached.tier, 4);
  assert.match(reached.label, /^Goes live in /);
  assert.equal(reached.suffix, '', 'at threshold the tally is redundant');
  assert.equal(reached.tone, 'ok');

  // Lazy consensus: below threshold but unopposed, so the count matters.
  const lazy = AppView.statusPillState(PR({
    check_state: 'passing', yes_count: 1, no_count: 0, votes_required: 2,
    merge_window_ends_at: hoursAhead(60),
  }));
  assert.equal(lazy.tier, 4);
  assert.match(lazy.label, /Goes live in .* · 1\/2$/);
});

test('tier 4 — a rejection countdown reads BLOCKED', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({
    check_state: 'passing', yes_count: 0, no_count: 2, votes_required: 3,
    rejection_armed: true, reject_window_ends_at: hoursAhead(6),
  }));
  assert.equal(s.tier, 4);
  assert.match(s.label, /^Set aside in /);
  assert.equal(s.tone, 'blocked');
  assert.ok(s.reject);
});

test('an admins-changing proposal NEVER promises a merge countdown', () => {
  const AppView = makeAppView();
  // The server sends no window for one of these; this is the belt-and-braces
  // guard so a stale cached row can't promise a merge that will never happen.
  const s = AppView.statusPillState(PR({
    check_state: 'passing', requires_explicit_approval: true,
    yes_count: 3, votes_required: 3, merge_window_ends_at: hoursAhead(4), my_vote: 'yes',
  }));
  assert.notEqual(s.tier, 4);
  assert.doesNotMatch(s.label, /Goes live in/);
  assert.ok(s.lock, 'the lock modifier explains why');
});

test('tier 5 — needs your vote absorbs the pulsing "Vote" badge', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({ check_state: 'passing', yes_count: 2, votes_required: 5 }));
  assert.equal(s.tier, 5);
  assert.equal(s.label, 'Vote · 2/5');
  assert.equal(s.tone, 'progress');
  assert.ok(s.dot, 'the pulsing dot moved INSIDE the pill');
  assert.ok(s.fill);
});

// Club Votes, 12 to 13 Oct 2026 (D1): a project's first version is not put
// to a vote, so nothing on its card asks for one: no "Vote", no "Waiting for
// your approval", no Yes or No.
test('D1: a first version\'s pill says no vote is needed, and its card offers none', () => {
  const AppView = makeAppView();
  const first = PR({ first_version: true, check_state: 'pending', votes_required: 0 });
  const s = AppView.statusPillState(first);
  assert.equal(s.key, 'no_vote');
  assert.equal(s.label, 'No vote needed');
  assert.equal(s.title, 'A project’s first version goes live without a vote once testing passes.');
  assert.equal(s.tone, 'ok');
  assert.ok(!s.dot, 'nothing pulses for a vote');
  assert.match(pillHtml(AppView, first), /No vote needed/);
  assert.equal(AppView._cardVoteButtonSpecs(first).length, 0, 'no Yes, no No');
  assert.equal(AppView._waitingWords(first), 'Goes live without a vote');
  assert.equal(AppView._yesPutsItLive(first), false);
  // Just you: a later change is still the maker's to approve; the first is not.
  AppView.appData = { slug: 'x', audience: 'solo', can_collaborate: true };
  assert.equal(AppView._approveSolo(first), false);
  const later = PR({ check_state: 'passing', votes_required: 1 });
  assert.equal(AppView._approveSolo(later), true);
  assert.equal(AppView._waitingWords(later), 'Waiting for your approval');
  assert.equal(AppView.statusPillState(later).key, 'needs_vote');
  assert.equal(AppView._cardVoteButtonSpecs(later).length, 2);
  // Its tags still say what is wrong: a failing check is not hidden by it.
  const failing = PR({ first_version: true, check_state: 'failing', test_results: [{ name: 'a', status: 'fail' }] });
  assert.ok(AppView.statusTagSpecs(failing, {}).some((t) => /Checks failing/.test(t.label)));
});

test('tier 5 is skipped for a read-only viewer (they cannot vote)', () => {
  const AppView = makeAppView({ readOnly: true });
  const s = AppView.statusPillState(PR({ check_state: 'passing', yes_count: 2, votes_required: 5 }));
  assert.equal(s.tier, 6);
  assert.equal(s.label, '2 / 5');
  assert.ok(!s.dot);
});

test('tier 6 — the plain tally, and the at-least-N approvals variant', () => {
  const AppView = makeAppView();
  const voted = AppView.statusPillState(PR({
    check_state: 'passing', yes_count: 2, no_count: 0, votes_required: 5, my_vote: 'yes',
  }));
  assert.equal(voted.tier, 6);
  assert.equal(voted.label, '2 / 5');
  assert.equal(voted.tone, 'progress');

  // Settled is Live, and Live is green (tier 0, #3873).
  const won = AppView.statusPillState(PR({
    status: 'merged', yes_count: 5, votes_required: 5,
  }));
  assert.equal(won.tone, 'ok');

  const approvals = AppView.statusPillState(PR({
    check_state: 'passing', approvals_required: 3, yes_count: 2,
  }));
  assert.equal(approvals.label, '2 of 3 approvals');
  assert.ok(approvals.fill, 'clock-free, but still a progress pill');
});

// #7101: a board row read before a vote kept "0 of 1 approval" until the
// next read. The pure helper corrects the at-least-N approvals pill from the
// saved vote; every other pill and a pill with nothing to change stay put.
test('#7101: a saved yes corrects the approvals pill in place', () => {
  const { pillWithSavedVote } = api();
  const s = {
    tier: 6, key: 'approvals', label: '0 of 1 approval', tone: 'progress', fill: true,
    yes: 0, no: 0, majority: 1, advisory: 0, lock: false,
  };
  const after = pillWithSavedVote(s, null, 'yes', message);
  assert.notEqual(after, s, 'a changed pill is a new object');
  assert.equal(after.label, '1 of 1 approval');
  assert.equal(after.yes, 1);
  assert.equal(after.tone, 'ok');
  // The row already showing the saved side needs no correction, so the SAME
  // object comes back (the stores' no-op rule).
  assert.equal(pillWithSavedVote(after, 'yes', 'yes', message), after, 'same object when nothing differs');
  // Any other status is never re-worded or re-counted.
  const merged = { ...s, key: 'merged', label: '✓ Live', tone: 'ok', yes: 2, majority: 2 };
  assert.equal(pillWithSavedVote(merged, null, 'yes', message), merged);
  // Leaving a counted yes lowers it, and it stops reading reached.
  const left = pillWithSavedVote(after, 'yes', 'no', message);
  assert.equal(left.label, '0 of 1 approval');
  assert.equal(left.yes, 0);
  assert.equal(left.tone, 'progress');
  // A No saved on a row with no vote moves the No side beside the same words.
  const two = { ...s, label: '0 of 2 approvals', majority: 2 };
  const no = pillWithSavedVote(two, null, 'no', message);
  assert.equal(no.no, 1);
  assert.equal(no.label, '0 of 2 approvals');
  assert.equal(no.tone, 'progress');
});

// #3826 — the member floor's wait gets words on the card, not a bare count.
// The tally reads full, so "3 / 3" in the pass tone read as a mistake and
// the lock glyph alone never said why it was not going live.
test('tier 6 — the member floor wait says so in words, not a bare count (#3826)', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({
    check_state: 'passing', my_vote: 'yes', yes_count: 3, votes_required: 3,
    requires_explicit_approval: true, explicit_approval_reason: 'visibility',
    needs_other_member_yes: true, other_member_yes_count: 0,
  }));
  assert.equal(s.tier, 6);
  assert.equal(s.key, 'needs_member');
  assert.equal(s.label, 'Needs another member’s Yes · 3/3');
  assert.equal(s.tone, 'attention');
  assert.equal(s.title, 'Changes to who can see this app need a Yes from another member.');
  assert.ok(s.lock, 'the lock glyph still rides along');
  // Once the floor is met it is a plain pass again — no words left over.
  const met = AppView.statusPillState(PR({
    check_state: 'passing', my_vote: 'yes', yes_count: 3, votes_required: 3,
    requires_explicit_approval: true, explicit_approval_reason: 'visibility',
    needs_other_member_yes: true, other_member_yes_count: 1,
  }));
  assert.equal(met.key, 'tally');
  assert.equal(met.tone, 'ok');
});

test('tier 5 — when the viewer is the member it waits on, the pill says so (#3826)', () => {
  const AppView = makeAppView();
  const s = AppView.statusPillState(PR({
    check_state: 'passing', my_vote: null, yes_count: 3, votes_required: 3,
    requires_explicit_approval: true, explicit_approval_reason: 'visibility',
    needs_other_member_yes: true, other_member_yes_count: 0,
  }));
  assert.equal(s.tier, 5);
  assert.equal(s.key, 'needs_vote');
  assert.equal(s.label, 'Needs your Yes · 3/3');
  assert.equal(s.tone, 'progress');
  assert.ok(s.dot);
  assert.match(s.title, /none is from another member yet/);
  // An invited-approver app's non-approver vote is advisory, so the pill
  // keeps the plain vote label and only states the floor is unmet.
  const invited = AppView.statusPillState(PR({
    check_state: 'passing', my_vote: null, yes_count: 3, votes_required: 3,
    approval_policy: 'invited', requires_explicit_approval: true,
    explicit_approval_reason: 'visibility', needs_other_member_yes: true,
    other_member_yes_count: 0,
  }));
  assert.equal(invited.label, 'Vote · 3/3');
  assert.equal(invited.title, 'It has the Yes votes it needs, but a Yes from another member is still missing.');
});

// ── Modifiers folded into the pill ──────────────────────────────────────

test('the advisory surplus rides inside the label, not beside the pill', () => {
  const AppView = makeAppView();
  const html = pillHtml(AppView, PR({
    check_state: 'passing', approval_policy: 'invited',
    yes_count: 3, qualified_yes_count: 1, votes_required: 2, my_vote: 'yes',
  }));
  assert.match(html, /gc-vote-count-suffix[^>]*>\+2</);
  assert.doesNotMatch(html, /gc-vote-advisory/, 'no separate chip any more');
});

test('explicit approval is a lock glyph inside the pill, not a chip', () => {
  const AppView = makeAppView();
  const html = pillHtml(AppView, PR({
    check_state: 'passing', requires_explicit_approval: true,
    yes_count: 1, votes_required: 3, my_vote: 'yes',
  }));
  assert.match(html, /gc-vote-count-lock/);
  assert.match(html, /won’t merge on a timer/, 'the tooltip carries the explanation');
  assert.doesNotMatch(html, /gc-vote-explicit/, 'no separate chip any more');
});

test('multiple reasons: every one is its own tag, and none of them is the bar', () => {
  const AppView = makeAppView();
  const pr = PR({
    check_state: 'failing', test_results: [{ name: 'a', status: 'fail' }],
    behind_main: 2, console_check_state: 'errors', console_errors: [{ message: 'x' }],
  });
  // The bar used to name the worst and count the rest in a tooltip — "and 2
  // more reasons, open for details" — because it had one slot. Every reason
  // is its own tag.
  const tags = AppView.statusTagSpecs(pr, {});
  assert.equal(tags.map((t) => t.label).join(' | '),
    'Checks failing · 1 | Behind main · 2');
  assert.match(tags[0].cls, /red/);
  assert.match(tags[1].cls, /amber/);
  // #2038: the console errors on this row are NOT a third tag. They already
  // block through check_state when they land on a declared check — which is
  // the red tag above — and a second amber tag over the capture routes said
  // the same kind of thing in a different voice. The data stays, and the
  // detail view still enumerates it.
  assert.equal(tags.length, 2, 'no console tag');
  assert.equal(AppView.blockReasons(pr).length, 2, 'and no console reason');
  assert.equal(AppView.statusPillState(pr).reasons.length, 2);
});

// ── Markup contract ─────────────────────────────────────────────────────

test('the proportional fill markup is preserved on the tally tiers', () => {
  const AppView = makeAppView();
  const partial = pillHtml(AppView, PR({
    check_state: 'passing', yes_count: 1, no_count: 1, votes_required: 4, my_vote: 'yes',
  }));
  assert.match(partial, /gc-vote-fill gc-vote-fill-yes" style="width:25%/);
  assert.match(partial, /gc-vote-fill gc-vote-fill-no" style="width:25%/);

  // A side crossing the threshold still fills the pill solid.
  const wonYes = pillHtml(AppView, PR({
    check_state: 'passing', yes_count: 4, votes_required: 4, my_vote: 'yes',
  }));
  assert.match(wonYes, /gc-vote-fill-full gc-vote-fill-full-yes/);
  const wonNo = pillHtml(AppView, PR({
    check_state: 'passing', yes_count: 0, no_count: 4, votes_required: 4, my_vote: 'no',
  }));
  assert.match(wonNo, /gc-vote-fill-full gc-vote-fill-full-no/);
});

test('the two bars face each other at full height, and meet rather than overlap', () => {
  // The geometry lives in CSS, so that is where it is pinned: Yes anchored
  // left, No anchored right, both the pill's whole height. Before this they
  // were half-height lanes stacked one above the other, which meant a tally
  // with votes on one side only — nearly all of them — drew a bar covering
  // half the pill and read as a rendering fault.
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  const base = css.slice(css.indexOf('.gc-vote-fill {'), css.indexOf('.gc-vote-fill-full-yes'));
  assert.match(base, /\.gc-vote-fill \{[^}]*height: 100%/, 'both bars are the pill\'s full height');
  assert.doesNotMatch(base, /height: 50%/, 'no half-height lanes left');
  assert.match(base, /\.gc-vote-fill-yes \{ inset-inline-start: 0;/, 'Yes grows from the start edge');
  assert.match(base, /\.gc-vote-fill-no \{ inset-inline-end: 0;/, 'and No from the end edge');
  // The solid fill has no side of its own, so it needs an anchor to sit on.
  assert.match(css, /\.gc-vote-fill-full \{ inset-inline-start: 0; top: 0; width: 100%; height: 100%; \}/);
});

test('facing bars can meet but never overlap, and keep their ratio when they would', () => {
  const AppView = makeAppView();
  // Spread into THIS realm: AppView is evaluated in a vm context, so the
  // object it hands back is structurally right and reference-wrong for a
  // strict deep compare.
  const widths = (yes, no, maj) => ({ ...AppView.voteFillWidths(yes, no, maj) });

  // The ordinary case: each side is simply its share of the threshold.
  assert.deepEqual(widths(1, 0, 2), { yes: 50, no: 0 });
  assert.deepEqual(widths(1, 1, 4), { yes: 25, no: 25 });
  assert.deepEqual(widths(0, 0, 4), { yes: 0, no: 0 });
  // Exactly meeting is allowed — that is the bar full, split between them.
  assert.deepEqual(widths(1, 1, 2), { yes: 50, no: 50 });

  // Past that they would overlap, and the later bar would paint over the
  // earlier one. Scaled by a common factor instead, so which side is ahead
  // stays readable. A contested tally is exactly this case: 5 active, 3
  // needed, 2 yes and 2 no is 133% between them.
  const contested = widths(2, 2, 3);
  assert.equal(Math.round(contested.yes + contested.no), 100, 'they fill the bar, no more');
  assert.equal(contested.yes, contested.no, 'and a tie still looks like a tie');
  const uneven = widths(3, 1, 3);
  assert.equal(Math.round(uneven.yes + uneven.no), 100);
  assert.ok(uneven.yes > uneven.no * 2.9 && uneven.yes < uneven.no * 3.1,
    'three to one still reads as three to one');

  // Nothing ever exceeds the pill, whatever it is handed.
  for (const [y, n, m] of [[9, 9, 1], [5, 0, 2], [0, 5, 2], [1, 0, 0], [-1, -1, 2]]) {
    const w = widths(y, n, m);
    assert.ok(w.yes >= 0 && w.no >= 0 && w.yes + w.no <= 100.001, `${y}/${n} of ${m}`);
  }
});

test('the React pill and the legacy pill compute the same bar, to the pixel', () => {
  // Two renderers draw this bar — StatusPill and voteCountPill — and the
  // rule is transcribed rather than imported, because a bundled component
  // cannot import a classic script. So the transcription is pinned.
  const AppView = makeAppView();
  const { voteFillWidths } = api();
  for (const [y, n, m] of [[0, 0, 2], [1, 0, 2], [1, 1, 4], [2, 2, 3], [3, 1, 4], [1, 0, 0], [7, 2, 5]]) {
    assert.deepEqual({ ...voteFillWidths(y, n, m) }, { ...AppView.voteFillWidths(y, n, m) }, `${y}/${n} of ${m}`);
  }
});

test('the approvals pill draws its bar by the same rule', () => {
  // "1 of 2 approvals" renders a Yes bar alone, and it must be the same
  // half-width bar the tally would draw rather than a second convention.
  const AppView = makeAppView();
  assert.match(
    AppView.voteCountPill(PR({ approvals_required: 2, yes_count: 1, check_state: 'passing' })),
    /gc-vote-fill gc-vote-fill-yes" style="width:50%/
  );
});

test('a rendered tally that would overlap is drawn scaled, in both pills', () => {
  // The tallies above all leave a gap, so they cannot tell the shared rule
  // from the formula it replaced. This one can: 2 yes and 2 no of 3 needed
  // is 133% between them, and what must reach the DOM is 50/50.
  const AppView = makeAppView();
  const over = { yes_count: 2, no_count: 2, votes_required: 3, check_state: 'passing' };
  const legacy = AppView.voteCountPill(PR(over));
  assert.match(legacy, /gc-vote-fill-yes" style="width:50%/);
  assert.match(legacy, /gc-vote-fill-no" style="width:50%/);
  assert.doesNotMatch(legacy, /width:66/, 'never the unscaled share, which would overlap');

  const composite = pillHtml(AppView, PR({ ...over, my_vote: 'yes' }));
  assert.match(composite, /gc-vote-fill-yes" style="width:50%/);
  assert.match(composite, /gc-vote-fill-no" style="width:50%/);
  assert.doesNotMatch(composite, /width:66/);
});

test('a countdown carries the ticker contract the 30s timer reads', () => {
  const AppView = makeAppView();
  const html = pillHtml(AppView, PR({
    check_state: 'passing', yes_count: 1, no_count: 0, votes_required: 2,
    merge_window_ends_at: hoursAhead(30),
  }));
  assert.match(html, /gc-merge-countdown/);
  assert.match(html, /data-window-ends="\d+"/);
  assert.match(html, /data-label-suffix=" · 1\/2"/, 'the ticker preserves the tally suffix');
});

test('an armed set-aside wins over the at-least-N approvals pill, in both pills', () => {
  // #5803: an at-least-N project has no MERGE clock, but its rejection clock
  // is armed like every other mode's (since #2494), and an admin's lone No
  // arms one too. The card must say the change is counting down to being set
  // aside, not "0 of 1 approval" over a clock that is in fact running.
  const AppView = makeAppView();
  const row = PR({
    approvals_required: 1, yes_count: 0, no_count: 1, check_state: 'passing',
    rejection_armed: true, reject_window_ends_at: hoursAhead(120),
  });
  const legacy = AppView.voteCountPill(row);
  assert.match(legacy, /gc-reject-countdown/);
  assert.doesNotMatch(legacy, /dev-status-pill-vote/);
  assert.doesNotMatch(legacy, />0 of 1 approval</);
  const state = AppView.statusPillState(row, { majority: 1 });
  assert.equal(state.key, 'reject_countdown');
  assert.equal(state.reject, true);
  assert.equal(state.tone, 'blocked');
});

test('the pill is FULL WIDTH on a card, and the one tag in the detail head', () => {
  const AppView = makeAppView();
  const pr = PR({ my_vote: 'yes', check_state: 'passing', yes_count: 1, votes_required: 4 });
  // Default (the board): a block that spans the card's content width, so the
  // proportional fill reads as a progress bar rather than a thumbnail-sized
  // capsule wedged between chips.
  const block = pillHtml(AppView, pr);
  assert.match(block, /dev-status-pill-block/);
  assert.match(block, /gc-vote-fill gc-vote-fill-yes" style="width:25%/, 'the bar scales with the tally');
  // opts.inline is the one tag (dev-card.tsx ChangeTag, @/components/ui/
  // state-tag): where a change's state is a tag, it is the same tag as
  // every other state's, its words the server's and no fill of its own.
  const inline = pillHtml(AppView, pr, { inline: true });
  assert.doesNotMatch(inline, /dev-status-pill-block|gc-vote-count|gc-vote-fill/);
  assert.match(inline, /^<span data-state-tag="plain" class="one-tag one-tag-plain" data-pill-key="tally"[^>]*><span class="one-tag-words">1 \/ 4<\/span><\/span>$/);
  // Its three states: turning while under way, strong while it waits on you.
  const going = pillHtml(AppView, PR({ status: 'merging' }), { inline: true });
  assert.match(going, /^<span data-state-tag="working" class="one-tag one-tag-plain one-tag-working"[^>]*><span class="dc-status-spinner-arc" aria-hidden="true"><\/span>/);
  const owed = pillHtml(AppView, PR({ check_state: 'passing', yes_count: 0, votes_required: 2 }), { inline: true });
  assert.match(owed, /^<span data-state-tag="needs" class="one-tag one-tag-strong" data-pill-key="needs_vote"/);
});

test('the fill still stretches the whole pill at every level', () => {
  const AppView = makeAppView();
  // Empty, partial and full — the widths are a pure function of the tally,
  // and full width is what makes them legible.
  const at = (yes) => pillHtml(AppView, PR({
    check_state: 'passing', my_vote: 'yes', yes_count: yes, votes_required: 4,
  }));
  assert.match(at(0), /gc-vote-fill-yes" style="width:0%/);
  assert.match(at(2), /gc-vote-fill-yes" style="width:50%/);
  assert.match(at(4), /gc-vote-fill-full gc-vote-fill-full-yes/, 'solid once past threshold');
});

test('every tone maps to a declared class, and the pill is one element', () => {
  const AppView = makeAppView();
  for (const tone of AppView.STATUS_PILL_TONES) {
    assert.ok(typeof tone === 'string' && tone.length);
  }
  const html = pillHtml(AppView, PR({ check_state: 'passing', yes_count: 1, votes_required: 2, my_vote: 'yes' }));
  assert.equal((html.match(/class="gc-vote-count /g) || []).length, 1, 'exactly one pill');
  assert.match(html, /dev-status-pill/);
  // A row with nothing to say draws no pill at all.
  assert.equal(pillHtml(AppView, null), '');
  // And the card carries the very state this file tests — the model's `pill`
  // is statusPillState's output, handed straight to the component above.
  const pr = PR({ check_state: 'passing', yes_count: 1, votes_required: 2, my_vote: 'yes' });
  assert.equal(AppView._proposalCardModel(pr).pill.state.label,
    AppView.statusPillState(pr, { majority: 1 }).label);
});

// ── A governance proposal has no checks ─────────────────────────────────

test('kind "gov" skips every checks/conflict state', () => {
  const AppView = makeAppView();
  // A gov row has no check_state, which the #607 branch would otherwise read
  // as "the first run hasn't stamped pending yet" and label Checks starting….
  const s = AppView.statusPillState(
    { status: 'promoted', yes_count: 0, no_count: 0, approvals_required: 1 },
    { kind: 'gov', majority: 1 }
  );
  assert.equal(s.label, '0 of 1 approval');
  assert.doesNotMatch(s.label, /Checks/);
  assert.equal(AppView.blockReasons({}).length, 0);
});

// ── blockReasons is the shared source of truth ──────────────────────────

test('blockReasons: severity order, labels, and the detail sentences', () => {
  const AppView = makeAppView();
  assert.equal(AppView.blockReasons(null).length, 0);
  assert.equal(AppView.blockReasons({ check_state: 'passing' }).length, 0);

  const r = AppView.blockReasons({
    merge_conflict_state: 'conflict',
    check_state: 'failing',
    test_results: [{ name: 'Feed renders', status: 'fail' }],
    behind_main: 4,
    console_check_state: 'errors',
    console_errors: [{ message: 'x' }],
  });
  assert.equal(r.map((x) => x.key).join(','), 'merge_conflict,checks_failing,behind');
  assert.match(r[1].detail, /Feed renders/, 'the detail names WHICH test failed');
  assert.ok(r[2].soft, 'behind main is soft — it resolves itself');
  assert.match(r[2].detail, /4 commits behind main/);
  assert.ok(!r[0].soft && !r[1].soft, 'a refused merge and a failing check do block');
});

// Request 6265: an approved, passing change whose merge GitHub held back
// (still finishing an earlier merge, or a plain refusal) draws an amber tag
// that says so, with the queue's next try in the viewer's clock.
test('blockReasons: a merge GitHub held back draws an amber "Waiting on GitHub" tag', () => {
  const AppView = makeAppView();
  const future = new Date(Date.now() + 3 * 60 * 1000).toISOString();
  const time = new Date(Date.parse(future)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const pr = { status: 'promoted', check_state: 'passing',
    integration: { blockReasons: ['github_busy'], heldUntil: future } };
  const tag = AppView.statusTagSpecs(pr, {}).find((t) => t.key === 'tag-github_busy');
  assert.ok(tag, 'the tag is drawn');
  assert.equal(tag.label, 'Waiting on GitHub');
  assert.equal(tag.cls, AppView.STATUS_TAG_CLS.soft, 'amber: nobody has to act on it');
  assert.match(tag.title, /already in progress/);
  assert.ok(tag.title.includes(time), `the tooltip names ${time}: ${tag.title}`);
  assert.equal(tag.data['data-status-tag'], 'github_busy');

  // A plain refusal says GitHub refused it, under the same label.
  const refused = AppView.statusTagSpecs({ ...pr, integration: { blockReasons: ['github_refused'], heldUntil: future } }, {})
    .find((t) => t.key === 'tag-github_refused');
  assert.equal(refused.label, 'Waiting on GitHub');
  assert.match(refused.title, /GitHub refused the merge/);

  // Past its time, or no time recorded: "in a few minutes".
  const soon = AppView.blockReasons({ ...pr, integration: { blockReasons: ['github_busy'], heldUntil: null } });
  assert.match(soon.find((r) => r.key === 'github_busy').detail, /tries again in a few minutes/);

  // Nothing served: no tag.
  assert.equal(AppView.blockReasons({ status: 'promoted', check_state: 'passing' }).length, 0);
});


test('the bar can only ever be a vote state, whatever is wrong with the row', () => {
  const AppView = makeAppView();
  // Every non-vote thing a proposal can be, at once. The bar used to pick the
  // worst of these; now none of them can reach it.
  const worst = PR({
    merge_conflict_state: 'failed', resolving: true,
    check_state: 'failing', test_results: [{ name: 'a', status: 'fail' }],
    behind_main: 4, console_check_state: 'errors', console_errors: [{ message: 'x' }],
    yes_count: 1, votes_required: 3,
  });
  const s = AppView.statusPillState(worst);
  const VOTE_KEYS = ['merged', 'merging', 'contested', 'approvals',
    'merge_countdown', 'reject_countdown', 'needs_vote', 'tally'];
  assert.ok(VOTE_KEYS.includes(s.key), `the bar is a vote state, got ${s.key}`);
  // And the five facts are five tags, not one label and a tooltip count.
  const labels = AppView.statusTagSpecs(worst, {}).map((t) => t.label).join(' | ');
  for (const expected of ['Resolving conflicts automatically…', 'Needs manual resolution',
    'Checks failing · 1', 'Behind main · 4']) {
    assert.ok(labels.includes(expected), `${expected} is drawn — got: ${labels}`);
  }
});

test('a governance proposal has no branch, so it has no tags', () => {
  const AppView = makeAppView();
  // The same guard statusPillState carries: gov rows have no staging build
  // and no checks, so every one of these states is inapplicable rather than
  // merely absent.
  const gov = PR({ check_state: 'failing', behind_main: 2 });
  assert.equal(AppView.statusTagSpecs(gov, { kind: 'gov' }).length, 0);
  assert.ok(AppView.statusTagSpecs(gov, {}).length > 0, 'but a code proposal does');
});

test('the declared checks still describe the row the tags are actually on', () => {
  // A declared selector is a STRING in dapp.json: nothing local resolves it,
  // so only the staging gate notices when the markup moves out from under
  // one. That has already cost a red gate once this week. The tags moved from
  // the facts row to the meta line; these assert the checks moved with them.
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  const dapp = JSON.parse(fs2.readFileSync(path2.join(__dirname, '..', 'dapp.json'), 'utf8'));
  // The blocked-proposal pair read the full board card (`?cards=open`), which
  // is gone; it is one check on the board's row now: the row keeps its vote
  // band, and says why in a tag.
  const mine = dapp.tests.filter((t) => /9000050/.test(t.expectSelector || ''));
  assert.equal(mine.length, 1, 'one check on the blocked proposal\'s row');
  assert.match(mine[0].expectSelector, /\[data-proposal-row="9000050"\]:has\(\.dev-ws-row-band > \[data-state-tag\]/,
    'the row keeps its vote band');
  assert.match(mine[0].expectSelector, /\.dev-ws-wrow-status > \.dev-ws-tag$/,
    'and says why in a tag');
  assert.equal(mine[0].expectText, 'Checks failing');
  // NAMED, not positional. `.dev-card-meta > .dev-badge` matched — but its
  // first hit on the detail head is an unset attr placeholder ("Set
  // priority"), which renders before the status tags there and would have
  // failed the expectText. Every status tag carries data-status-tag so a
  // check can ask for the one it means.
  for (const t of dapp.tests.filter((x) => /data-status-tag/.test(x.expectSelector || ''))) {
    assert.match(t.expectSelector, /\[data-status-tag="[a-z_-]+"\]/, t.name);
  }
});

test('every status tag is addressable by name', () => {
  const AppView = makeAppView();
  const row = PR({
    merge_conflict_state: 'failed', resolving: true, check_state: 'failing',
    test_results: [{ name: 'a', status: 'fail' }], behind_main: 4,
    console_check_state: 'errors', console_errors: [{ message: 'x' }],
  });
  for (const tag of AppView.statusTagSpecs(row, {})) {
    assert.ok(tag.data && tag.data['data-status-tag'],
      `${tag.label} carries a data-status-tag`);
  }
});

// ── Declared checks are pinned against the REAL staging fixtures ────────
//
// Every declared selector this change owns is asserted here against the rows
// `stagingMockProposals` actually serves, not against a hand-made row. Three
// gate failures came from guessing those values: a fixture with a merge
// window reaches `merge_countdown` once the soft block stops intercepting it,
// so the bar is `ok` and counts down — not the `progress` tally I predicted.

function stagingRows() {
  const fs2 = require('node:fs');
  const vm2 = require('node:vm');
  const src = fs2.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'votes.js'), 'utf8');
  const start = src.indexOf('function stagingMockProposals(viewer)');
  let depth = 0; let end = -1;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') { depth -= 1; if (depth === 0) { end = j + 1; break; } }
  }
  const ctx = { module: {}, console, connectionExhaustionMessage: () => '', ROLLOUT_RETRY_DETAIL: '' };
  ctx.globalThis = ctx;
  ctx.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
  vm.createContext(ctx);
  vm.runInContext(`${src.slice(start, end)}\n;globalThis.__rows = stagingMockProposals;`, ctx);
  // What /promoted actually serves: every row passes through readIntegration
  // on the way out (routes/votes.js), which is what turns the flat
  // integration_* columns into the nested block the card reads. A fixture
  // asserted WITHOUT that step is not the row the browser sees — #2038's
  // `integrating` tag renders only from the nested shape, so leaving this out
  // would have let a declared check pass here and fail on staging.
  const readIntegration = require('../src/services/integration').readIntegration;
  return ctx.__rows('me').map((r) => ({ ...r, integration: readIntegration(r) }));
}

test('the declared checks match what the real staging fixtures render', () => {
  const AppView = makeAppView();
  const rows = stagingRows();
  const row = (id) => JSON.parse(JSON.stringify(rows.find((r) => r.id === id)));

  // 9000033 — behind main, clean, inside its merge window.
  const clean = row(9000033);
  const cleanPill = AppView.statusPillState(clean);
  assert.equal(cleanPill.key, 'merge_countdown',
    'the soft block no longer intercepts, so the countdown is reached');
  assert.equal(cleanPill.tone, 'ok');
  assert.equal(AppView.statusTagSpecs(clean, {}).map((t) => t.data['data-status-tag']).join(), 'behind');

  // 9000034 — behind AND predicted to conflict.
  const conflict = row(9000034);
  assert.equal(AppView.statusPillState(conflict).key, 'needs_vote');
  assert.equal(AppView.statusTagSpecs(conflict, {}).map((t) => t.data['data-status-tag']).join(),
    'mergeability_conflict,behind');

  // 9000050 — the multi-reason card the board checks read.
  const multi = row(9000050);
  assert.equal(AppView.statusTagSpecs(multi, {}).map((t) => t.data['data-status-tag']).join(),
    'checks_failing');

  // 9000082 — approved and being brought up to date. The tag the SERVER
  // names: it comes from integration.blockReasons, not from any column the
  // browser can read, which is the whole point of #2038's served reason.
  // Note what is NOT here: the row is six commits behind, and no `behind`
  // tag renders. "Behind main" describes a proposal sitting still; this one
  // is being worked on, and saying both would be two tags for one fact.
  const integrating = row(9000082);
  assert.equal(AppView.statusTagSpecs(integrating, {}).map((t) => t.data['data-status-tag']).join(),
    'integrating');
  assert.equal(AppView.statusTagSpecs(integrating, {})[0].label, 'Bringing up to date…');

  // 9000083 — the platform asked GitHub to merge and GitHub said no. Named
  // for what happened rather than as a prediction about conflicting files,
  // which is a different tag (`mergeability_conflict`, on 9000034 above).
  const refused = row(9000083);
  assert.equal(AppView.statusTagSpecs(refused, {}).map((t) => t.data['data-status-tag']).join(),
    'merge_conflict');
  assert.equal(AppView.statusTagSpecs(refused, {})[0].label, 'Needs author to sync with main');

  // 9000003 — automatic resolution in flight. Toned `running`, because
  // nobody has to act; the wording says so rather than reporting our state.
  const resolving = row(9000003);
  assert.equal(AppView.statusTagSpecs(resolving, {}).map((t) => t.data['data-status-tag']).join(),
    'resolving');
  assert.equal(AppView.statusTagSpecs(resolving, {})[0].label, 'Resolving conflicts automatically…');

  // ...and every declared selector naming one of these rows asks for a tag
  // those rows actually produce.
  const dapp = JSON.parse(require('node:fs').readFileSync(path.join(__dirname, '..', 'dapp.json'), 'utf8'));
  const produced = new Set([...AppView.statusTagSpecs(clean, {}), ...AppView.statusTagSpecs(conflict, {}),
    ...AppView.statusTagSpecs(multi, {}), ...AppView.statusTagSpecs(integrating, {}),
    ...AppView.statusTagSpecs(refused, {}), ...AppView.statusTagSpecs(resolving, {})]
    .map((t) => t.data['data-status-tag']));
  for (const t of dapp.tests) {
    const m = /\[data-status-tag="([a-z_-]+)"\]/.exec(t.expectSelector || '');
    if (m) assert.ok(produced.has(m[1]), `${t.name} asks for a tag the fixtures produce: ${m[1]}`);
  }
});

// The ledger's one control. A red main pauses every merge on the app until a
// fix lands or an admin resumes them; the admin reading the ledger is the one
// person who can, so the gate carries the verb for them and for nobody else.
test('the main_healthy gate carries "Resume merges" for an admin, and for nobody else', () => {
  const gate = { key: 'main_healthy', label: 'Main is healthy', actor: 'admin', state: 'blocked',
    detail: { note: "main's unit suite is failing since abc1234" } };
  const admin = makeAppView({ admin: true });
  admin.appData = { slug: 'demo-app' };
  const act = admin._requirementAction(gate, { isAdmin: true, isAuthor: false, hasVoted: false });
  assert.equal(act.label, 'Resume merges');
  assert.equal(JSON.stringify(act.act), JSON.stringify({ fn: 'resumeMainMerges', args: ['demo-app'] }));
  assert.match(act.title, /unit suite is failing/);
  // Wired through requirementsSpec, so the React row sees it on the gate.
  const spec = admin.requirementsSpec({ id: 1, status: 'promoted', mergeRequirements: { gates: [gate] } });
  assert.equal(spec.gates[0].action.label, 'Resume merges');
  assert.equal(spec.headline, 'Waiting on you', 'the admin is who the ledger is waiting on');

  // Not for a non-admin: a control they cannot use is a chore, not a hint.
  const viewer = makeAppView();
  viewer.appData = { slug: 'demo-app' };
  assert.equal(viewer._requirementAction(gate, { isAdmin: false }), null);
  assert.equal(viewer.requirementsSpec({ id: 1, status: 'promoted', mergeRequirements: { gates: [gate] } }).gates[0].action, null);
  // Not once main is green again, or while the post-merge run is going.
  for (const state of ['done', 'active', 'pending']) {
    assert.equal(admin._requirementAction({ ...gate, state }, { isAdmin: true }), null, state);
  }
  // Never on any other gate, whatever its state.
  assert.equal(admin._requirementAction({ key: 'checks', state: 'blocked', actor: 'author' }, { isAdmin: true }), null);
});

// ── One tag for where something stands ──────────────────────────────────
//
// How far along a change or a request is used to be drawn by about seven
// tags of their own, each in its own tones: the inline pill on a change's
// and a request's page, the rows' state pill (fold.tsx StatePill), the
// Workshop rows' small tags, the Homeroom bot tab's row-end pills, This
// week's tags, the hub's count pills and Home's. They are one part now,
// in three states, drawn once.
test('the one tag has three states, drawn once, and no surface keeps a tag look of its own', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const { StateTag } = loadTsx('frontend/@/components/ui/state-tag.tsx');
  const html = (props) => renderToHtml(createElement(StateTag, props, 'Words'));
  assert.equal(html({}), '<span data-state-tag="plain" class="one-tag one-tag-plain">Words</span>', 'plain by default');
  assert.equal(html({ state: 'working' }),
    '<span data-state-tag="working" class="one-tag one-tag-plain one-tag-working"><span class="dc-status-spinner-arc" aria-hidden="true"></span>Words</span>',
    'working is plain with the turning mark');
  assert.equal(html({ state: 'needs' }), '<span data-state-tag="needs" class="one-tag one-tag-strong">Words</span>');
  assert.match(html({ state: 'needs', className: 'cm-card-votes', 'data-x': '1' }), /^<span data-state-tag="needs" class="one-tag one-tag-strong cm-card-votes" data-x="1">/,
    'a caller adds its hooks, never a colour');
  const src = read('frontend/@/components/ui/state-tag.tsx');
  assert.match(src, /plain: 'one-tag-plain',\n\s*working: 'one-tag-plain one-tag-working',\n\s*needs: 'one-tag-strong',\n\s*\},/, 'three states and no fourth');

  // Drawn once, in ONE LOOK · SHARED PARTS.
  const css = read('public/css/app.css');
  assert.match(css, /html:root \.one-tag \{ display: inline-flex;[^}]*background: transparent; color: var\(--one-ink-2\);[^}]*box-shadow: inset 0 0 0 1px var\(--one-field-line\);/);
  assert.match(css, /html:root \.one-tag\.one-tag-strong \{ background: var\(--one-tag-strong-bg\); color: var\(--one-tag-strong-ink\); box-shadow: none; \}/);
  assert.doesNotMatch(css, /one-tag-(?:grey|quiet)|--one-tag-bg|--one-tag-ink\b/, 'the grey, quiet and blue tags are gone');
  // Dec 2026: `ask` is no fourth state. It is the needs pill, unchanged in light (it falls back to the strong pill's
  // tokens) and a tint in the dark, so only a decision is filled there (THE DARK INK CEILING).
  assert.equal(html({ state: 'needs', ask: true }), '<span data-state-tag="needs" class="one-tag one-tag-strong one-tag-ask">Words</span>');
  assert.equal(html({ state: 'plain', ask: true }), '<span data-state-tag="plain" class="one-tag one-tag-plain">Words</span>', 'ask modifies needs only');
  assert.match(css, /html:root \.one-tag\.one-tag-strong\.one-tag-ask \{ background: var\(--one-tag-ask-bg, var\(--one-tag-strong-bg\)\); color: var\(--one-tag-ask-ink, var\(--one-tag-strong-ink\)\); \}/);
  assert.doesNotMatch(css, /\.dev-ws-tag\[data-tone|\.dev-ws-hrow-tag\[data-tone|\.dev-ws-row-state|\.dev-ws-foryou-pill/, 'no surface repaints its tag by tone');
  // Each surface draws it.
  const uses = {
    'frontend/src/features/dev-board/card/dev-card.tsx': /<StateTag\n\s*state=\{tagStateOf\(s\)\}/,
    'frontend/src/features/dev-board/card/fold.tsx': /<ChangeTag s=\{afterVote\} detail=\{false\} \/>/,
    'frontend/src/features/dev-board/workshop/work-row.tsx': /<StateTag\n\s*state=\{t\.tone === 'run' \|\| t\.tone === 'bot' \? 'working' : 'plain'\}/,
    'frontend/src/features/dev-board/workshop/week-pages.tsx': /<StateTag state="working" className="dev-ws-hrow-tag">/,
    'frontend/src/features/dev-board/workshop/hub-cards.tsx': /<StateTag state="needs">/,
    'frontend/src/features/ai/lists.tsx': /<StateTag state="needs" ask=\{!end\.decision\} data-ai-row-end="act">/,
    'frontend/src/features/home/needs-you-card.tsx': /<StateTag key=\{key\} state="needs"/,
    'frontend/src/features/communities/card.tsx': /<StateTag state="needs" className="cm-card-votes"/,
  };
  for (const [file, re] of Object.entries(uses)) assert.match(read(file), re, file);
  for (const file of ['request-head', 'change-head', 'governance-head', 'thread-changes', 'topic-head']) {
    assert.doesNotMatch(read(`frontend/src/features/dev-board/topic/${file}.tsx`), /<StatusPill /, `${file}: a page's head wears the tag`);
  }
});
