'use strict';

// ONE WAY TO VOTE (25 Dec 2026). Voting on closing a request had grown its
// own code beside voting on a change: its own request, its own bar with no
// way to take a vote back, its own waiting and its own words for a failure.
// Every fix to one left the other behind. They are one path now, and what
// differs is data:
//
//   public/js/app-view.js      `_VOTE_ON`, a row for each kind of thing voted
//                              on, and `_castOn` / `_takeBackOn` for both
//   card/model.ts              `VOTE_CALLS`, the same rows for the vote's Yes
//                              and No buttons
//   topic/status-parts.tsx     `voteCan` / `voteButtons`, the page's buttons
//   topic/status-card-model.ts the one card they are drawn in
//   services/vote-request.js   what both routes read and refuse
//
// This suite fails when the two split again:
//   1. The same steps on a change and on a decision do the same things: what
//      is sent, what the row and the buttons show meanwhile, what is said.
//   2. The two tables name the same calls, and nothing else sends a vote or
//      tells the two apart by the name of the call.
//   3. The page offers the same buttons, in the same order, with the same one
//      yellow, before a vote, after a Yes and after a No.
//   4. Both routes read a vote with the one reader, which still takes what a
//      tab opened before this sent.
//
// A new kind of thing to vote on is a row in the two tables. If a kind really
// needs its own behaviour, make it a field of its row.
//
// Run with: node --test tests/one-vote-path.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyScript } = require('./lib/legacy-script');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');
const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP_VIEW = read('public/js/app-view.js');
const FEATURES = 'frontend/src/features';

const card = loadTsx(`${FEATURES}/dev-board/card/model.ts`);
const status = loadTsx(`${FEATURES}/dev-board/topic/status-card-model.ts`);
const parts = loadTsx(`${FEATURES}/dev-board/topic/status-parts.tsx`);
const votes = require('../src/services/vote-request');

// ── 1. The same steps do the same things ──────────────────────────────

const ID = 7;
/** Each kind's row as the page holds it, up for a vote with one Yes in. */
const ROWS = {
  change: { id: ID, status: 'promoted', my_vote: null, yes_count: 1, no_count: 0, approval_epoch: 3 },
  decision: { id: ID, status: 'open', kind: 'close_issue', my_vote: null, up_count: 1, down_count: 0, votes_required: 3, payload: { issueNumber: 12 } },
};
const KINDS = Object.keys(ROWS);

/** AppView in a page that remembers everything a vote does to it. */
function page(on, { mine = null, fetch, keeps = false } = {}) {
  const seen = [];
  const kept = [];
  const said = [];
  const sandbox = {
    PlatformI18n: englishPlatformI18n(),
    console,
    relTime: () => 'just now',
    escapeHtml: String, escapeAttr: String,
    App: { user: { id: 42 }, currentApp: 'demo', currentTab: 'dev', currentSubTab: 'topic' },
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} },
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    dispatchEvent() {}, addEventListener() {}, removeEventListener() {},
    alert() {}, setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {} },
    location: { search: '', hash: '', href: 'http://localhost/' },
    URLSearchParams, AbortController,
    PlatformUI: { toast: (t) => said.push(t) },
    Notifications: { refresh: () => seen.push('notifications') },
    Leaderboard: { invalidateHistory: () => seen.push('history') },
    UsernodeReact: { actionOutbox: keeps ? { queue: async (item) => { kept.push(item); return true; }, drop() {} } : null },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  legacyScript(APP_VIEW, '\n;globalThis.__AppView = AppView;').runInContext(sandbox);
  const av = sandbox.__AppView;
  const what = av._voteSubject(on, ID);
  const row = { ...ROWS[on] };
  if (mine) av._applyVoteToRow(row, mine, on);
  av._proposals = on === 'change' ? [row] : [];
  av._govProposals = on === 'decision' ? [row] : [];
  // What the row says, whichever words it says it in.
  const now = () => `${av._voteSideOf(row, on) || 'none'} ${row[what.count.yes]}/${row[what.count.no]}${row.status === what.open ? '' : ' over'}`;
  av._repaintDevBody = () => seen.push(`paint ${now()}`);
  av._renderTopicHead = () => {};
  av.refreshDevData = async () => { seen.push('read again'); };
  av._reactDevBoard = () => ({
    publishVoteSending: (key, side) => { assert.equal(key, `${what.cast}:${ID}`); seen.push(`sending ${side}`); },
    publishVoteSaved: (id, vote, epoch, kind) => { assert.deepEqual([id, kind], [ID, on]); seen.push(`saved ${vote}`); },
  });
  sandbox.fetch = async (url, init) => {
    assert.equal(url, what.path(ID), 'every request about its vote goes to its one address');
    const { expectedEpoch, ...body } = JSON.parse(init.body);
    seen.push(`${init.method} ${JSON.stringify(body)}`);
    // The one thing only a change's vote says: the version it is on (#2038).
    assert.equal(expectedEpoch === undefined ? null : expectedEpoch, on === 'change' ? 3 : null);
    return fetch(url, init);
  };
  const target = { on, id: ID, epoch: on === 'change' ? 3 : null };
  return { av, seen, said, now, target, kept };
}

const answer = (body, code = 200) => async () => ({ ok: code < 400, status: code, json: async () => body });
const settle = () => new Promise((r) => { setTimeout(r, 5); });

/** What a kind's page did over one run of steps, with nothing of the kind in it. */
async function run(on, opts, steps) {
  const p = page(on, opts);
  const got = await steps(p);
  await settle();
  // A decision's page reads its own row as well as the board's lists.
  const seen = p.seen.filter((s, i) => !(s === 'read again' && p.seen[i - 1] === 'read again'));
  return { got, seen, said: p.said, ends: p.now() };
}

const SCENARIOS = {
  'a Yes with a line': [{ fetch: answer({ ok: true }) }, ({ av, target }) => av.voteOn(target, 'yes', { reason: '  Small and right. ' })],
  'a No': [{ fetch: answer({ ok: true }) }, ({ av, target }) => av.voteOn(target, 'no', { reason: 'Not needed' })],
  'a changed mind': [{ mine: 'yes', fetch: answer({ ok: true }) }, ({ av, target }) => av.voteOn(target, 'no', { reason: 'Not needed' })],
  'a vote taken back': [{ mine: 'yes', fetch: answer({ ok: true, retracted: true, vote: 'yes' }) }, ({ av, target }) => av.voteOn(target, null)],
  'a refusal': [{ fetch: answer({ error: 'Only members vote here.' }, 403) }, ({ av, target }) => av.voteOn(target, 'yes', { reason: null })],
  'a take-back that is refused': [{ mine: 'no', fetch: answer({ error: 'Too late.', code: 'vote_locked' }, 409) }, ({ av, target }) => av.voteOn(target, null)],
  'a vote that had ended': [{ fetch: answer({ error: 'Over.', code: 'not_up_for_vote' }, 409) }, async ({ av, target }) => {
    const settled = [];
    const took = await av.voteOn(target, 'yes', { reason: null, onSettled: (s) => settled.push(s) });
    return { took, settled };
  }],
  'no connection, and nowhere to keep it': [{ fetch: async () => { throw new Error('offline'); } }, ({ av, target }) => av.voteOn(target, 'yes', { reason: null })],
  'no connection, kept for later': [{
    fetch: async () => { throw new Error('offline'); },
    keeps: true,
  }, async ({ av, target, kept }) => {
    const took = await av.voteOn(target, 'yes', { reason: null });
    const [{ key, kind, url, body }] = kept;
    assert.equal(av._voteSubjectOf(key).on, target.on, 'and is known again by its key when it is sent');
    assert.equal(url, av._voteSubject(target.on, ID).path(ID));
    return { took, kind, vote: body.vote };
  }],
  'a second press while the first is on its way': [{
    fetch: () => new Promise((r) => { setTimeout(() => r({ ok: true, status: 200, json: async () => ({ ok: true }) }), 2); }),
  }, async ({ av, target }) => {
    const first = av.voteOn(target, 'yes', { reason: null });
    const second = await av.voteOn(target, 'no', { reason: 'x' });
    const third = await av.voteOn(target, null);
    return [await first, second, third];
  }],
  'a read that lands while the vote is on its way': [{ fetch: answer({ ok: true }) }, async ({ av, target }) => {
    const out = av.voteOn(target, 'yes', { reason: null });
    const stale = { ...ROWS[target.on] };
    av._overlayPendingVote(stale, target.on);
    await out;
    return av._voteSideOf(stale, target.on);
  }],
};

for (const [name, [opts, steps]] of Object.entries(SCENARIOS)) {
  test(`the same on a change and on a decision: ${name}`, async () => {
    const [change, decision] = await Promise.all(KINDS.map((on) => run(on, opts, steps)));
    // The one line that names what was voted on.
    const over = { change: message('changes:vote.toast.noLongerUp'), decision: message('changes:vote.toast.decisionOver') };
    const unnamed = (r, on) => ({ ...r, said: r.said.map((s) => (s === over[on] ? '(it is over)' : s)) });
    assert.deepEqual(unnamed(decision, 'decision'), unnamed(change, 'change'));
    assert.ok(change.seen.length, 'the steps did something');
  });
}

test('what the steps do, said once, so both cannot lose a step together', async () => {
  const [opts, steps] = SCENARIOS['a Yes with a line'];
  const yes = await run('decision', opts, steps);
  assert.equal(yes.got, true);
  assert.equal(yes.ends, 'yes 2/0');
  assert.deepEqual(yes.seen.slice(0, 3), ['paint yes 2/0', 'sending yes', 'POST {"vote":"yes","reason":"Small and right."}'],
    'on screen before it is sent');
  const back = await run('decision', ...SCENARIOS['a vote taken back']);
  assert.equal(back.ends, 'none 1/0');
  assert.ok(back.seen.includes('DELETE {}'));
  const refused = await run('decision', ...SCENARIOS['a refusal']);
  assert.deepEqual([refused.got, refused.ends, refused.said], [false, 'none 1/0', ['Only members vote here.']]);
});

test('the page of a decision, or of the request it would close, names its voters again after a vote, its own or another\'s', async () => {
  const p = page('decision', { fetch: answer({ ok: true }) });
  const asked = [];
  p.av._loadGovVoteRoster = async (id, opts) => { asked.push([id, opts.fresh]); };
  p.av._govVoteRoster = { [ID]: { phase: 'hidden' } };
  p.av._devTopic = { kind: 'gov', id: ID };
  await p.av.voteOn(p.target, 'yes', { reason: null });
  await settle();
  assert.deepEqual(asked, [[ID, true]], 'read past the saved copy, once the vote is in');
  await p.av._rereadDecision(ID + 1);
  assert.equal(asked.length, 1, 'another decision\'s vote is not this page\'s');
  p.av._devTopic = { kind: 'issue', id: 12 };
  await p.av._rereadDecision(ID);
  assert.equal(asked.length, 2, 'a request\'s page names those voting on closing it');
});

// ── 2. One table each side, and nothing beside them ───────────────────

/** Source with its comments out: a rule about code is not broken by a sentence about it. */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
function* sources(dir) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) yield* sources(at);
    else if (/\.(js|ts|tsx)$/.test(entry.name) && !/\.generated\./.test(entry.name)) yield at;
  }
}

test('the page\'s table and the buttons\' name the same votes and the same way back', () => {
  const { av } = page('change', { fetch: answer({}) });
  const rows = Object.entries(av._VOTE_ON);
  assert.deepEqual(Object.keys(card.VOTE_CALLS).sort(), rows.map(([, r]) => r.cast).sort());
  for (const [on, row] of rows) {
    const call = card.VOTE_CALLS[row.cast];
    assert.equal(call.on, on);
    assert.equal(call.epoch != null, row.epoch, `${on}: both say whether a vote names a version`);
    assert.equal(typeof av[row.cast], 'function');
    assert.equal(typeof av[call.takeBack], 'function');
    for (const id of [call.approveTitle, call.advisory, row.words.over]) assert.ok(message(id), id);
  }
  // Every row answers every question, so a new one cannot leave a step out.
  const [first, ...rest] = rows.map(([, r]) => Object.keys(r).sort());
  for (const keys of rest) assert.deepEqual(keys, first);
});

test('the four presses only name what is voted on: the work is _castOn and _takeBackOn', () => {
  const { av } = page('change', { fetch: answer({}) });
  for (const [press, shared] of [['castVote', '_castOn'], ['castIssueVote', '_castOn'], ['retractVote', '_takeBackOn'], ['retractIssueVote', '_takeBackOn']]) {
    const calls = [];
    av[shared] = (what, ...args) => { calls.push([what.on, what.id]); return args; };
    av[press](ID, 'yes');
    assert.deepEqual(calls, [[/Issue/.test(press) ? 'decision' : 'change', ID]], press);
    assert.doesNotMatch(code(av[press].toString()), /fetch|toast|_voteInFlight/, `${press} has no steps of its own`);
  }
  const src = code(APP_VIEW);
  assert.equal(src.match(/^ {2}async _castOn\(/gm).length, 1, 'one cast');
  assert.equal(src.match(/^ {2}async _takeBackOn\(/gm).length, 1, 'one take-back');
});

test('nothing else in the client sends a vote', () => {
  const senders = [];
  for (const dir of ['public/js', 'frontend/src']) {
    for (const file of sources(dir)) {
      const n = (code(read(file)).match(/\/vote[`'"]/g) || []).length;
      if (n) senders.push(`${file} ×${n}`);
    }
  }
  // api.ts is Approve on Homeroom bot's ready card in a private chat, about a
  // change alone; it answers in that card rather than on a vote's screens.
  assert.deepEqual(senders.sort(), ['frontend/src/features/messages/api.ts ×1', `public/js/app-view.js ×${KINDS.length}`],
    'send it through AppView.voteOn');
});

test('no control tells the two apart by the name of the call', () => {
  const names = /['"](castVote|castIssueVote|retractVote|retractIssueVote)['"]/;
  const found = [...sources('frontend/src')].filter((f) => names.test(code(read(f))));
  assert.deepEqual(found.sort(), [
    `${FEATURES}/dev-board/card/model.ts`,
    // Its feed rows are of changes: the row's own specs.
    `${FEATURES}/workshop/needs-reel.tsx`,
  ], 'ask VOTE_CALLS (card/model.ts voteCallOf) instead');
});

// ── 3. The page offers the same vote ──────────────────────────────────

const spec = (fn, side, epoch) => ({ label: side, act: { fn, args: [ID, side, ...(epoch == null ? [] : [epoch])] } });
const PAIRS = {
  change: { yes: spec('castVote', 'yes', 3), no: spec('castVote', 'no', 3) },
  decision: { yes: spec('castIssueVote', 'up'), no: spec('castIssueVote', 'down') },
};

for (const mine of [null, 'yes', 'no']) {
  test(`the status card offers the same vote on both, ${mine ? `after a ${mine}` : 'before voting'}`, () => {
    const seen = KINDS.map((on) => {
      const vote = { ...PAIRS[on], mine };
      const view = status.statusView({
        kind: on === 'change' ? 'change' : 'request',
        row: null,
        phase: on === 'change' ? 'vote' : null,
        decision: on === 'decision' ? { about: 'close', outcome: 'open' } : null,
        tally: { yes: 1, needed: 3 },
        waiting: 2,
        myVote: mine,
        viewer: { signedIn: true, member: true },
        can: parts.voteCan(vote),
      });
      const buttons = parts.voteButtons(vote);
      return {
        key: view.key,
        icon: view.icon,
        fact: view.fact,
        vote: view.vote,
        primary: view.primary,
        buttons: view.actions.map((a) => [a.id, a.primary, buttons[a.id].label]),
        row: status.voteRow(view),
      };
    });
    assert.deepEqual(seen[1], seen[0]);
    assert.deepEqual(seen[0].buttons, mine
      ? [['takeBack', false, message('project:topic.status.action.takeBack')]]
      : [['approve', true, message('project:topic.status.action.vote')]]);
  });
}

test('a non-member is offered Join on both', () => {
  const [change, decision] = KINDS.map((on) => status.statusView({
    kind: on === 'change' ? 'change' : 'request', row: null, phase: on === 'change' ? 'vote' : null,
    decision: on === 'decision' ? { about: 'close', outcome: 'open' } : null,
    viewer: { signedIn: true, member: false }, can: { ...parts.voteCan({ ...PAIRS[on], mine: null }), join: true },
  }).actions);
  assert.deepEqual(decision, change);
  assert.deepEqual(change, [{ id: 'join', primary: true }]);
});

// What a vote to close has that a change's has not: how it ended. The page
// stands at that from the vote that decided it, though the request itself is
// closed a moment later, and never falls back to "Not started yet" between.
test('a vote to close that has passed says so, with nothing left to press, and the timeline stands at it while it is open', () => {
  const { decisionStatus, closePassedStatus } = loadTsx(`${FEATURES}/dev-board/topic/decision-vote.ts`);
  const page = (given, can = {}) => status.statusView({
    kind: 'request', row: null, viewer: { signedIn: true, member: true }, ...given, can: { next: true, ownAgent: true, ...can, ...given.can },
  });
  const passed = page(closePassedStatus({ id: 5, myVote: 'yes', outcome: 'closed' }));
  assert.equal(passed.title.id, 'project:topic.thread.close.closedByVote');
  assert.deepEqual([passed.key, passed.icon, passed.actions, passed.vote], ['closed', 'done', [], null], 'what nobody had started is not offered on it');
  // Before its first read: the vote is open, never what the request's own row says.
  const reading = page(decisionStatus(null, 'close', 'no'));
  assert.deepEqual([reading.title.id, reading.sentence.id], ['project:topic.thread.pill.close', 'project:topic.status.note.closeNo']);
  assert.deepEqual(reading.actions.filter((a) => a.primary), [], 'and no yellow button about something else');

  const rail = loadTsx(`${FEATURES}/dev-board/topic/rail-model.ts`);
  const last = (over) => rail.requestRail({ asker: 'maya', askedAt: '2026-12-20T09:00:00Z', specs: [], changes: [], standing: null, ...over }).at(-1);
  const step = last({ closing: { by: 'dewi', at: '2026-12-24T09:00:00Z' } });
  assert.deepEqual([step.key, step.title.id, step.note.values.by, step.now], ['now:close-vote', 'project:topic.thread.pill.close', 'dewi', true]);
  assert.equal(last({ closing: { by: 'dewi', at: null }, closed: { how: 'vote', at: null } }).key, 'now:closed', 'once closed, Closed');
});

test('each page draws its vote from the shared parts, and none has a bar of its own', () => {
  const at = (f) => code(read(`${FEATURES}/dev-board/topic/${f}`));
  for (const f of ['request-head.tsx', 'governance-head.tsx']) {
    const src = at(f);
    assert.match(src, /useDecisionVote\(/, f);
    assert.match(src, /decisionStatus\(/, f);
    assert.match(src, /voteButtons\(/, f);
    for (const piece of ['StatusCard', 'StatusHead', 'StatusVoteRow']) assert.match(src, new RegExp(`<${piece}\\b`), `${f} draws ${piece}`);
  }
  assert.match(at('decision-vote.ts'), /can: voteCan\(vote\)/);
  assert.match(at('status-parts.tsx'), /export function changeCan\([\s\S]*?voteCan\(/, 'a change\'s buttons are the same two');
  assert.match(at('status-parts.tsx'), /export function changeButtons\([\s\S]*?voteButtons\(/);
  assert.doesNotMatch(at('thread-changes.tsx'), /castIssueVote|retractIssueVote/, 'the request\'s section draws no vote to close of its own');
});

// ── 4. The two routes ─────────────────────────────────────────────────

test('a vote is read the same way on both routes, and an older tab is still understood', () => {
  for (const decision of [false, true]) {
    assert.deepEqual(votes.readVote({ vote: 'yes', reason: '  so  small ' }, { decision }), { vote: 'yes', reason: 'so small', toggles: false });
    assert.deepEqual(votes.readVote({ vote: 'no' }, { decision }), { vote: 'no', reason: null, toggles: false });
    assert.ok(votes.readVote({ vote: 'maybe' }, { decision }).error);
    assert.ok(votes.readVote({}, { decision }).error);
    assert.ok(votes.readVote({ vote: 'yes', reason: 'x'.repeat(votes.VOTE_REASON_MAX + 1) }, { decision }).error);
  }
  // Until 25 Dec 2026 a decision was voted on 'up' or 'down', and the same
  // side again took the vote back.
  assert.deepEqual(votes.readVote({ vote: 'up' }, { decision: true }), { vote: 'yes', reason: null, toggles: true });
  assert.deepEqual(votes.readVote({ vote: 'down', reason: 'why' }, { decision: true }), { vote: 'no', reason: 'why', toggles: true });
  assert.ok(votes.readVote({ vote: 'up' }).error, 'a change never took them');
});

test('both routes read, refuse and take back through the shared module', () => {
  for (const file of ['src/routes/votes.js', 'src/routes/issues.js']) {
    const src = code(read(file));
    for (const fn of ['readVote', 'voteRefusal', 'notUpForVote', 'voteLocked']) {
      assert.match(src, new RegExp(`\\b${fn}\\(`), `${file} asks ${fn}`);
    }
    assert.match(src, /router\.post\('\/api\/(sessions|issues)\/:id\/vote'/, file);
    assert.match(src, /router\.delete\('\/api\/(sessions|issues)\/:id\/vote'/, file);
  }
});
