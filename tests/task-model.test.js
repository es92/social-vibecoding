'use strict';

// ONE TASK LIST, ONE SET OF RULES (1 Dec 2026). The Homeroom bot tab's cards
// (frontend/src/features/ai/lists.tsx AiCards) and the new Workshop's List
// (frontend/src/features/dev-board/list/board-list.tsx) hand every open row
// to one pure module (frontend/src/features/dev-board/list/task-model.ts)
// and draw what it decides through one component (task-cards.tsx). The
// rules are pinned here, once; each list's own mapping into the facts is
// pinned beside it (the tab's threadTask, the Workshop's entryTask), so the
// two lists say the same of the same row.
//
// What this pins, by the agreed rules:
//   1. A vote you can still cast is Needs you; one you cast, or that is not
//      yours to cast, is In progress, tagged "Up for a vote · 2/3".
//   2. Waiting on someone is waiting on another person, with one set of
//      facts, each only above zero.
//   2b. Yours (filed or claimed), nobody started it or it stalled with the
//      move yours: Needs you, "Take a look".
//   3. In progress's facts: N running · N waiting (runningOf): every stage
//      of In progress is one or the other, and a working tag only runs.
//   4. Not started when nobody began it; Not moving when it began and stalled.
//   5. Done with nothing live this week: "None this week · N before".
//   6. Needs you: new since your visit first, then newest first.
//   7. In progress: a row that moved since your visit at the top.
//   15. Approved and held while main is re-run: "Merging in a few minutes".
//   16. Checks, preview or shots still running: "Checking", being made.
//   17. Claimed is not being made: only live work is.
//   18. An open change or session quiet for 7 days is Not moving.
//   19. Waiting on someone with nothing in it is not drawn (a search or a
//       filter that empties it too); Needs you, In progress and Done are, at 0.
//   While Needs you is read it draws rows, as many as it last had here.
//   And the invariant: a row's card, its card's fact and its tag come from
//   the same facts; only being made and almost live keep the list's words;
//   a row with the turning mark is counted as running, never waiting.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const RULES = 'frontend/src/features/dev-board/list/task-model.ts';
const r = loadTsx(RULES);
const say = (w) => (w ? message(w.id, w.values) : null);

// One vm copy of public/js/app-view.js for the whole file: compiling its
// 1.7 MB is the dearest thing any test here does, and no test changes what a
// later one reads (only `_ghIssues`, which only the test that sets it uses).
let appView = null;
const appViewOnce = () => {
  if (!appView) appView = require('./lib/app-view-vm').loadAppView();
  return appView;
};

test('rule 1: a vote you can cast asks you; one you cast or cannot cast waits for approval, with its tally', () => {
  assert.equal(r.cardOf({ stage: 'approval', asks: 'vote' }), 'needs');
  assert.equal(r.tagOf({ stage: 'approval', asks: 'vote' }), null, 'Needs you keeps the list\'s own verb (Vote, Approve)');
  const waiting = { stage: 'approval', vote: { yes: 2, need: 3 } };
  assert.equal(r.cardOf(waiting), 'progress');
  assert.equal(say(r.tagOf(waiting)), 'Up for a vote · 2/3');
  assert.equal(say(r.tagOf({ ...waiting, vote: { yes: 2, need: 3, mine: 'yes' } })), 'You said yes · 2/3');
  assert.equal(say(r.tagOf({ stage: 'approval', vote: { yes: 1, need: null } })), 'Up for a vote · 1 yes', 'how many it needs is not always known');
  assert.equal(say(r.tagOf({ stage: 'approval', vote: null })), 'Up for a vote');
  // Your own change is not yours to vote on: In progress, whatever you made.
  assert.equal(r.cardOf({ stage: 'approval', yours: true, vote: { yes: 0, need: 1 } }), 'progress');
});

test('rule 2: Waiting on someone is what waits on another person, its facts each above zero', () => {
  for (const stage of ['answer', 'notStarted', 'stalled']) assert.equal(r.cardOf({ stage }), 'others', stage);
  const facts = (rows) => r.factsOf('others', rows).map((f) => message(f.id, f.values));
  assert.deepEqual(facts([{ stage: 'answer', waitsOn: 'jo' }, { stage: 'answer', waitsOn: 'jo' }, { stage: 'notStarted' }]),
    ['2 waiting on @jo', '1 not started'], 'one person named: by name');
  assert.deepEqual(facts([{ stage: 'answer', waitsOn: 'jo' }, { stage: 'answer', waitsOn: 'sam' }, { stage: 'stalled' }]),
    ['2 waiting for an answer', '1 not moving'], 'several, or nobody named: for an answer');
  assert.deepEqual(facts([{ stage: 'answer' }]), ['1 waiting for an answer']);
  assert.deepEqual(facts([]), [], 'a zero says nothing');
});

test('rule 2b: yours (filed or claimed) and not started, or stalled with the move yours, is Needs you: Take a look', () => {
  // The real case: your own requests nobody had started sat in Waiting on someone, tagged Not started.
  const mine = { stage: 'notStarted', yours: true };
  assert.equal(r.cardOf(mine), 'needs');
  assert.equal(say(r.tagOf(mine)), message('messages:ai.pill.needsYou'));
  assert.equal(r.tagOf(mine).kind, 'act');
  assert.equal(r.cardOf({ stage: 'stalled', yours: true }), 'needs');
  assert.equal(r.cardOf({ stage: 'answer', yourMove: true }), 'needs', 'what waits on your answer');
  assert.equal(r.cardOf({ stage: 'answer', yours: true }), 'others', 'yours, but it waits on somebody else');
  assert.equal(r.cardOf({ stage: 'making', yours: true }), 'progress', 'yours and moving: In progress');
  assert.deepEqual(r.factsOf('needs', [mine, { stage: 'making', asks: 'vote' }]).map((f) => message(f.id, f.values)), ['1 vote', '1 more to look at']);
});

test('rule 3: In progress\'s facts: N running · N waiting', () => {
  const rows = [
    { stage: 'making' }, { stage: 'making' }, { stage: 'approval', vote: { yes: 1, need: 2 } },
    { stage: 'almost' }, { stage: 'merging' },
  ];
  for (const row of rows) assert.equal(r.cardOf(row), 'progress');
  assert.deepEqual(r.factsOf('progress', rows).map((f) => message(f.id, f.values)),
    ['4 running', '1 waiting']);
  assert.deepEqual(r.factsOf('progress', [{ stage: 'making' }]).map((f) => message(f.id, f.values)), ['1 running'], 'a zero says nothing');
  assert.deepEqual(r.factsOf('progress', [{ stage: 'approval', vote: null }]).map((f) => message(f.id, f.values)), ['1 waiting']);
  assert.deepEqual(r.factsOf('progress', []), []);
});

test('rule 4: Not started when nobody began it, Not moving when it began and stalled', () => {
  assert.equal(say(r.tagOf({ stage: 'notStarted' })), 'Not started');
  assert.equal(say(r.tagOf({ stage: 'stalled' })), 'Not moving');
  // 1 Dec 2026: what it waits on is said in its card fact's words, not "Not moving".
  assert.equal(say(r.tagOf({ stage: 'answer', waitsOn: 'jo' })), '@jo');
  assert.equal(say(r.tagOf({ stage: 'answer', waitsOn: 'jo', waitsFor: 'plan' })), message('project:boardList.waits.handle', { who: 'jo' }));
  assert.equal(say(r.tagOf({ stage: 'answer' })), 'Waiting on someone');
  assert.equal(r.tagOf({ stage: 'making' }), null);
});

test('rule 5: Done with nothing live this week says what went before', () => {
  assert.equal(say(r.doneWords({ week: 3, before: 40 })), 'went live this week');
  assert.equal(say(r.doneWords({ week: 0, before: 41 })), 'None this week · 41 before');
  assert.equal(say(r.doneWords({ week: 0, before: 12, more: true })), 'None this week · 12+ before', 'more not read yet');
  assert.equal(say(r.doneWords({ week: 0, before: 0 })), message('messages:ai.history.empty'));
  assert.equal(say(r.doneWords({ week: null, before: 7 })), 'went live');
});

// 11 Dec 2026 (the owner's pick): Needs you is newest first, always, by the
// date each row shows. A mark (unread, or arrived since the visit) is a dot
// and keeps its row above Show more, but reorders nothing: new first put two
// requests from Nov 4 and Oct 10 above a change from 12 minutes ago.
test('rules 6 and 7: Needs you newest first, marks or not; In progress what moved since your visit on top; Waiting by what it waits on, then yours, then newest', () => {
  const row = (key, extra) => ({ key, task: { stage: 'making' }, ...extra });
  const needs = r.orderOf('needs', [
    row('old', { at: '2026-11-20T10:00:00Z' }),
    row('newest', { at: '2026-12-01T10:00:00Z' }),
    row('fresh-old', { at: '2026-11-01T10:00:00Z', isNew: true, fresh: true }),
    row('no-time'),
  ]);
  assert.deepEqual(needs.map((x) => x.key), ['newest', 'old', 'fresh-old', 'no-time'], 'a new mark does not put an old row first');
  // The owner's Needs you after a refresh: two requests unread for weeks, and the change opened 12 minutes ago.
  const owner = r.orderOf('needs', [
    row('R#6277', { at: '2026-11-04T11:55:18Z', isNew: true, fresh: true }),
    row('R#4678', { at: '2026-10-10T13:57:45Z', isNew: true, fresh: true }),
    row('PR#7704', { at: '2026-12-11T16:41:59Z', lit: true }),
    row('R#6005', { at: '2026-10-28T10:00:00Z', settled: true }),
  ]);
  assert.deepEqual(owner.map((x) => x.key), ['PR#7704', 'R#6277', 'R#4678', 'R#6005'], 'the change first; the settled row still last');
  const progress = r.orderOf('progress', [row('a'), row('b', { isNew: true }), row('c')]);
  assert.deepEqual(progress.map((x) => x.key), ['b', 'a', 'c'], 'In progress still puts what moved first, otherwise the list\'s own order');
  const wait = (key, stage, extra = {}) => ({ key, task: { stage }, ...extra });
  const others = r.orderOf('others', [
    wait('ns', 'notStarted', { at: '2026-12-02T00:00:00Z' }),
    wait('st', 'stalled'),
    wait('an', 'answer'),
    wait('ns2', 'notStarted', { isNew: true, at: '2026-12-01T00:00:00Z' }),
    wait('ns3', 'notStarted', { at: '2026-12-03T00:00:00Z', tookPart: true }),
  ]);
  assert.deepEqual(others.map((x) => x.key), ['an', 'st', 'ns', 'ns2', 'ns3'],
    'by what it waits on; in each, yours before what you only took part in, then newest first; a mark moves nothing');
  // However the rows arrive (the tab hands them over new first), the order is read off them.
  assert.deepEqual(r.orderOf('others', [...others].reverse()).map((x) => x.key), ['an', 'st', 'ns', 'ns2', 'ns3'], 'the same, from any input order');
  // Every row in its card, a row without facts in none.
  const placed = r.placeRows([row('m'), wait('w', 'notStarted'), { key: 'v', task: { stage: 'approval', asks: 'vote' } }, { key: 'x' }]);
  assert.deepEqual([placed.needs, placed.others, placed.progress, placed.done].map((list) => list.map((x) => x.key)), [['v'], ['w'], ['m'], []]);
});

test('rule 15: approved and held while main is re-run reads "Merging in a few minutes", a working tag', () => {
  const tag = r.tagOf({ stage: 'merging' });
  assert.equal(say(tag), 'Merging in a few minutes');
  assert.equal(tag.kind, 'work');
  assert.equal(r.cardOf({ stage: 'merging' }), 'progress');
  // Drawn with the working tag's spinner, in both lists' rows.
  assert.match(read('frontend/src/features/ai/lists.tsx'), /if \(end\.kind === 'work'\) return <StateTag state="working" data-ai-row-end="work">\{end\.text\}<\/StateTag>;/);
  // The tab: the server says so off main-watch's `confirming`; the Workshop: off the merge ledger's main_healthy step.
  const work = read('src/services/ai-work.js');
  assert.match(work, /if \(status === 'promoted' && row\.main_check_state === 'confirming'\s*&& \(state\.stage === 'going_live' \|\| code === 'approved_checking'\)\) out\.mergeHeld = true;/);
  const view = read('public/js/app-view.js');
  assert.match(view, /const held = AppView\._mainPauseOf\(it\);\s*const mergeHeld = !!\(held && held\.confirming\) && it\.votes_in === true;/);
});

test('each list maps its own data into the facts: the tab\'s threads (threadTask) and the Workshop\'s rows (entryTask)', () => {
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const t = (stage, { work = {}, ...extra } = {}) => ({ threadId: 1, number: 7, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'waiting', at: null, work: { stage, ...work }, ...extra });
  assert.equal(m.threadTask(t('reading', { work: { line: { code: 'waiting' } } })).stage, 'notStarted');
  assert.equal(m.threadTask(t('reading', { work: { line: { code: 'queued' } } })).stage, 'making', 'waiting its turn is moving');
  assert.equal(m.threadTask(t('stopped')).stage, 'stalled');
  assert.equal(m.threadTask(t('waiting_for_you', { who: 'jo' })).waitsOn, 'jo');
  assert.equal(m.threadTask(t('up_for_vote', { votes: { yes: 1, need: 2 } })).vote.need, 2);
  assert.equal(m.threadTask(t('checking')).stage, 'checking', 'its checks still running: Checking');
  assert.equal(m.threadTask(t('checking', { work: { line: { code: 'checks_failing' } } })).stage, 'stalled', 'failed checks wait on their author: Tests are failing');
  assert.equal(m.threadTask(t('checking', { work: { line: { code: 'approved_checking' } } })).stage, 'almost', 'approved: almost live');
  assert.equal(m.threadTask(t('reading', { whoYou: true, work: { line: { code: 'waiting' } } })).yours, true);
  // Live case (1 Dec 2026, PR 7335): a change syncing with main that the server
  // grouped under Waiting is In progress, whatever its group; and the person's
  // own request that nobody is moving (#6277) is Needs you, Take a look.
  for (const stage of ['up_for_vote', 'building', 'checking', 'going_live']) {
    assert.equal(r.cardOf(m.threadTask(t(stage, { group: 'waiting', work: { line: { code: 'syncing' } } }))), 'progress', stage);
  }
  for (const th of [
    t('reading', { whoYou: true, group: 'waiting', work: { line: { code: 'waiting' } } }),
    t('stopped', { whoYou: true, group: 'waiting' }),
    t('waiting_for_you', { whoYou: true, group: 'waiting', work: { why: 'decide' } }),
  ]) {
    assert.equal(r.cardOf(m.threadTask(th)), 'needs', th.work.stage);
    assert.equal(say(r.tagOf(m.threadTask(th))), message('messages:ai.pill.needsYou'));
  }

  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = (extra = {}) => ({ kind: 'request', noun: 'request', n: 9, by: '', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'request', at: 0, ago: '', tags: [], vote: null, ...extra });
  const item = (col, b, end = { kind: 'row' }) => ({ key: 'k', entry: { key: 'k', col, row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:9', ref: null }, line: null, end });
  assert.equal(l.entryTask(item('issues', brief())).stage, 'notStarted');
  assert.equal(r.cardOf(l.entryTask(item('issues', brief({ mine: true })))), 'needs', 'rule 2b, on the Workshop too');
  assert.equal(r.cardOf(l.entryTask(item('issues', brief({ claimedYou: true })))), 'needs', 'claimed by you');
  assert.equal(l.entryTask(item('issues', brief({ unclaimed: false }))).stage, 'making', 'somebody picked it up');
  assert.equal(l.entryTask(item('issues', brief({ waits: { why: 'stopped', who: 'jo' } }))).stage, 'stalled');
  assert.equal(l.entryTask(item('issues', brief({ waits: { why: 'question', who: 'jo' } }))).waitsOn, 'jo');
  assert.equal(r.cardOf(l.entryTask(item('issues', brief({ mine: true, waits: { why: 'plan', who: 'me' } })))), 'needs', 'it waits on you');
  const change = brief({ kind: 'change', noun: 'change', stage: 'vote', vote: { yes: 1, need: 3, ask: false } });
  assert.equal(say(r.tagOf(l.entryTask(item('inreview', change), 'yes'))), 'You said yes · 1/3');
  assert.equal(l.entryTask(item('inreview', change, { kind: 'vote' })).asks, 'vote');
  assert.equal(l.entryTask(item('inreview', { ...change, mergeHeld: true })).stage, 'merging');
  assert.equal(l.entryTask(item('inreview', { ...change, vote: null })).stage, 'almost');
  assert.equal(l.entryTask(item('inprogress', brief({ kind: 'change', noun: 'change' }))).stage, 'making');
  assert.equal(l.entryTask({ key: 'need:proposal:4', entry: null, line: null, end: { kind: 'line' } }).asks, 'vote');
  assert.equal(l.entryTask({ key: 'plan:12', entry: null, line: null, end: { kind: 'line' } }).asks, 'plan');
});

test('both lists draw the four cards through the one component, and neither works out a card, a fact or a tag of its own', () => {
  const lists = read('frontend/src/features/ai/lists.tsx');
  const board = read('frontend/src/features/dev-board/list/board-list.tsx');
  const tab = lists.slice(lists.indexOf('export function AiCards('));
  const ws = board.slice(board.indexOf('// ── The board\'s rows, a card a section'));
  for (const [name, src] of [['tab', tab], ['workshop', ws]]) {
    assert.match(src, /<TaskCards\s/, `${name}: the shared cards`);
    assert.doesNotMatch(src, /<ListCard\s+id="(needs|others|progress)"/, `${name}: no card of its own`);
    assert.doesNotMatch(src, /needsTally|waitsOn\(|notMoving\(/, `${name}: no rule of its own`);
  }
  const cards = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(cards, /const placed = placeRows\(rows\.map\(\(line\) => \{\s*const tagged = withTag\(line, say\);\s*return settledRow\(tagged, !!since, now\) \? \{ \.\.\.tagged, settled: true \} : tagged;\s*\}\)\);/);
  assert.match(cards, /const needs = useHeld\(placed\.needs\);/, 'Needs you holds still under the pointer');
  assert.equal((cards.match(/lift="moved"/g) || []).length, 2, 'what moved stays above Show more');
});

test('the shared cards, rendered: a row of yours nobody has started is in Needs you with Take a look; one you voted on waits in In progress', () => {
  const noop = () => {};
  const line = (key, task, title) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'own words', tooltip: title, why: null, owe: false, open: noop, task, end: { kind: 'state', text: 'own words' }, pic: null });
  const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', {
    rows: [
      line('a', { stage: 'notStarted', yours: true }, 'Mine, not started'),
      line('b', { stage: 'approval', vote: { yes: 2, need: 3, mine: 'yes' } }, 'Voted already'),
      line('c', { stage: 'notStarted' }, 'Somebody else'),
    ],
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened: { needs: true, others: true, progress: true, done: false },
    onToggle: noop,
    narrowed: false,
    none: () => 'none',
    plane: '',
    done: { count: 0, line: 'none', peeks: [], some: false, open: false, onToggle: noop, children: null },
  });
  const at = (key) => html.indexOf(`data-board-list-group="${key}"`);
  const needs = html.slice(at('needs'), at('others'));
  const others = html.slice(at('others'), at('progress'));
  const progress = html.slice(at('progress'), at('done'));
  assert.match(needs, /Mine, not started[\s\S]*?data-ai-row-end="act">Take a look</);
  assert.match(others, /Somebody else[\s\S]*?data-ai-row-end="state">Not started</);
  assert.match(progress, /Voted already[\s\S]*?data-ai-row-end="state">You said yes · 2\/3</);
  assert.match(needs, /data-board-card-n="">1</);
  assert.match(others, /1 not started/);
  assert.match(progress, /data-board-card-line="">1 waiting</, 'a vote you cast waits: nothing runs on it now');
});

test('rule 19: Waiting on someone is drawn only with something in it; Needs you, In progress and Done are drawn at 0', () => {
  assert.equal(r.cardShown('others', 0), false, 'nothing waits: gone');
  assert.equal(r.cardShown('others', 0, true), true, 'a Show more that reads further keeps it');
  assert.equal(r.cardShown('others', 2), true);
  assert.equal(r.cardShown('others', 0, false, false), true, 'its rows still being read: it stands, its number to come');
  for (const card of ['needs', 'progress', 'done']) assert.equal(r.cardShown(card, 0), true, `${card} at 0`);

  const noop = () => {};
  const line = (key, task, title) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'own words', tooltip: title, why: null, owe: false, open: noop, task, end: { kind: 'state', text: 'own words' }, pic: null });
  const render = (rows, narrowed = false) => renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', {
    rows,
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened: { needs: true, others: false, progress: false, done: false },
    onToggle: noop,
    narrowed,
    none: (key) => `none:${key}`,
    plane: '',
    done: { count: 0, line: 'none:done', peeks: [], some: false, open: false, onToggle: noop, children: null },
  });
  // Nothing at all (or a search or filter that left nothing): three cards at 0, no Waiting on someone.
  for (const narrowed of [false, true]) {
    const empty = render([], narrowed);
    assert.doesNotMatch(empty, /data-board-list-group="others"|Waiting on someone/, 'no empty Waiting on someone');
    for (const key of ['needs', 'progress', 'done']) assert.match(empty, new RegExp(`data-board-list-group="${key}"`), `${key} stays at 0`);
    assert.match(empty, /none:needs/);
    assert.match(empty, /none:progress/);
  }
  const some = render([line('c', { stage: 'notStarted' }, 'Somebody else')]);
  assert.match(some, /data-board-list-group="others"/, 'something waits: drawn');
  assert.doesNotMatch(read('frontend/src/features/ai/lists.tsx') + read('frontend/src/features/dev-board/list/board-list.tsx'), /card\.others\.none/, 'neither list has words for an empty Waiting on someone');
});

test('an empty Needs you card keeps its hidden-votes line when it carries a Clear filter action', () => {
  const noop = () => {};
  const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', {
    rows: [],
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened: { needs: true, others: false, progress: false, done: false },
    onToggle: noop,
    narrowed: true,
    none: (key) => (key === 'needs' ? '2 waiting votes hidden by your filter' : `none:${key}`),
    extra: { needs: createElement('button', { type: 'button', 'data-board-list-clear-filter': '' }, 'Clear filter') },
    plane: '',
    done: { count: 0, line: 'none:done', some: false, open: false, onToggle: noop, children: null },
  });
  const at = html.indexOf('data-board-list-group="needs"');
  const needs = html.slice(at, html.indexOf('data-board-list-group="others"', at));
  assert.match(needs, /data-empty=""/, 'the card stays in its empty form');
  assert.doesNotMatch(needs, /data-board-card-body/, 'no fold opens for an empty card');
  assert.match(needs, /2 waiting votes hidden by your filter[\s\S]*?<\/h3>\s*<button[^>]*data-board-list-clear-filter=""[^>]*>Clear filter<\/button>/,
    'the line stays in the head and the action follows it');
});

test('rules 8 to 14: the heads, the search, one Filters, one note, a failed read, and no old-style rows on the Workshop\'s cards', () => {
  const css = read('public/css/app.css');
  const pins = css.slice(css.indexOf('/* ONE TASK LIST: THE HEAD PINS FROM 768PX'));
  // 8. One head, the Workshop's, on both pages (10 Dec 2026: the tab's own
  // head card and its pins went with its shell); it scrolls away on a phone.
  assert.doesNotMatch(css, /--ai-head-gap|> \[data-ai-sheet="head"\]/);
  // Below either pinned head the ground fades out rather than stopping on a line.
  assert.match(pins, /html:root \{ --list-head-fade: 20px; \}/);
  assert.equal((pins.match(/mask-image: linear-gradient\(to bottom, #000 calc\(100% - var\(--list-head-fade\)\), transparent\);/g) || []).length, 2, 'the one head\'s, with its -webkit- twin');
  assert.match(pins, /@media \(max-width: 767\.98px\) \{\s*(?:[^\n{}]*#ai-screen[^\n{}]*,\n\s*)?html:root #dev-workshop \.dev-ws\[data-ws-new\]\[data-ws-tab="all"\]\[data-ws-view="list"\] \.dev-ws-pane-head \{\s*position: relative; top: auto;/);
  // 9. One placeholder, ⌘K in both, and the Workshop finds the project's messages too.
  assert.equal(message('messages:ai.search.placeholder'), 'Search requests, changes, comments or #');
  assert.equal(message('project:filters.search.placeholder'), message('messages:ai.search.placeholder'));
  const strip = read('frontend/src/features/dev-board/kanban-filters.tsx');
  assert.match(strip, /installBotSearchShortcut\(\(\) => document\.getElementById\('dev-kanban-search'\) as HTMLInputElement \| null\)/);
  const search = require('../src/services/ai-search');
  const hit = search.shapeProjectHit({ id: 5, user_id: 3, content: 'The calendar should start on Monday', created_at: '2026-12-01T10:00:00Z', thread_type: 'issue', thread_ref: 18, username: 'jo', thread_title: 'Week view', pr_number: null }, 'monday', 3);
  assert.deepEqual({ ...hit, ranges: undefined }, { messageId: 5, kind: 'issue', ref: 18, prNumber: null, threadTitle: 'Week view', who: 'jo', mine: true, snippet: '…should start on Monday', ranges: undefined, at: '2026-12-01T10:00:00.000Z' });
  assert.equal(search.shapeProjectHit({ id: 6, content: 'x', thread_type: 'issue', thread_ref: null }, 'x', 1), null);
  assert.match(search.PROJECT_SEARCH_SQL, /m\.deleted_at IS NULL\s+AND m\.moderation_hidden_at IS NULL/);
  assert.match(read('src/routes/ai-work.js'), /router\.get\('\/api\/apps\/:slug\/message-search', userDirectoryLimiter, sameOriginBrowserOnly,[\s\S]*?appAccess\.getAppForUser\(\s*pool, req\.params\.slug, req\.user, 'view'/);
  const ps = loadTsx('frontend/src/features/dev-board/list/project-search.ts');
  assert.equal(ps.hitHref('garden', { kind: 'session', ref: 41, prNumber: 12 }), '#app/garden/dev/changes/12/41');
  assert.equal(ps.hitHref('garden', { kind: 'issue', ref: 18, prNumber: null }), '#app/garden/dev/issues/18');
  assert.deepEqual(ps.cleanProjectFound({ rows: [{ messageId: 1, kind: 'nope', ref: 2, snippet: 's' }, { messageId: 2, kind: 'governance', ref: 3, snippet: 's' }] }, 'q').rows.map((x) => x.messageId), [2]);
  // 10. One Filters: the tab's kinds and who it is assigned to narrow every card; the Workshop's Filters offers the kind.
  const lists = loadTsx('frontend/src/features/ai/lists.tsx');
  assert.equal(lists.passesFilters({ past: 'change', by: 'bot' }, 'change', 'bot'), true);
  assert.equal(lists.passesFilters({ past: 'request', by: 'bot' }, 'change', null), false);
  assert.equal(lists.passesFilters({ past: 'change', by: null }, null, 'you'), false);
  const view = read('public/js/app-view.js');
  assert.match(view, /if \(f\.kind && AppView\.KANBAN_KINDS\.includes\(f\.kind\) && AppView\._devCardKind\(kind, it\) !== f\.kind\) return false;/);
  assert.match(read('frontend/src/features/dialogs/board-filters.tsx'), /<Select\s+id="board-filters-kind"/);
  // 12, 13. One note for a search with no match anywhere; the tab's failed card in the Workshop's cards too.
  const board = read('frontend/src/features/dev-board/list/board-list.tsx');
  const ws = board.slice(board.indexOf('// ── The board\'s rows, a card a section'));
  assert.match(ws, /const nothingMatches = !!q && !loading && desk\.settled && found\.settled\s*&& !openRows\.length && !doneLines\.length && !found\.foundLines\.length && !priv\.shown\.length;/);
  assert.match(ws, /failed=\{desk\.settled \? desk\.failed : null\}\s*onRetry=\{desk\.retry\}/);
  assert.match(read('frontend/src/features/dev-board/list/task-cards.tsx'), /\{failed \? <div className=\{plane\} data-ai-sheet="failed"><ListsFailed failed=\{failed\} onRetry=\{\(\) => onRetry\?\.\(\)\} \/><\/div> : null\}/);
  // 14. No old-style rows: an archived session is a picture row, and the board's pager is the card's one Show more.
  assert.doesNotMatch(ws, /ListRowView|FooterView/);
  assert.match(ws, /more=\{\{ others: othersMore \}\}/);
  assert.match(read('frontend/src/features/ai/lists.tsx'), /const further = !!more && \(!hidden \|\| open\);/);
});

// 1 Dec 2026: a row's picture is drawn in the page's mode, in both lists. A
// change's after still comes as its light and dark pair (the tab's server,
// services/ai-work.js pictureOf; the Workshop's AppView._briefPicture), and
// the one row (lists.tsx RowTile) and the cards' peek deck pick with
// pictureFor by the page's mode as it is now (lib/page-theme.ts usePageDark,
// which follows a switch live). A request's screenshot is one address.
test('a row\'s picture: the pair from both lists, drawn in the page\'s mode by the one row', () => {
  const light = '/api/apps/garden/proposals/7/shots/' + 'a'.repeat(32) + '?size=row';
  const dark = '/api/apps/garden/proposals/7/shots/' + 'b'.repeat(32) + '?size=row';
  assert.equal(r.pictureFor({ light, dark }, false), light);
  assert.equal(r.pictureFor({ light, dark }, true), dark);
  assert.equal(r.pictureFor({ light, dark: null }, true), light, 'no dark copy: the light one in dark mode too');
  assert.equal(r.pictureFor('/issue-images/12', true), '/issue-images/12', 'a request\'s screenshot is one address in both modes');
  assert.equal(r.pictureFor(null, true), null);
  assert.equal(r.pictureFor(undefined, false), null);

  // The one row picks by the live mode; neither list picks on its own. (The
  // sections' deck of pictures went with the old card form, 11 Dec 2026.)
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /function RowTile\([^)]*pic\?: RowPicture \| null[^)]*\)[^{]*\{[\s\S]{0,400}const dark = usePageDark\(\);\s*if \(pic !== undefined\) \{\s*const src = pictureFor\(pic, dark\);/);
  assert.doesNotMatch(read('frontend/src/features/dev-board/list/list-card.tsx'), /pictureFor|<img/);
  assert.match(read('frontend/src/lib/page-theme.ts'), /window\.Theme\?\.onChange\?\./, 'the mode is followed live, not read once');

  // The Workshop's adapter hands the row the same pair: the light row picture,
  // and the dark copy of the same screen where the run took one.
  const AppView = appViewOnce();
  const row = (id, theme, extra = {}) => ({ storyId: 's1', viewport: 'desktop', side: 'head', variant: 'context', media: 'png', theme,
    url: `/api/apps/garden/proposals/7/shots/${id}`, row: { url: `/api/apps/garden/proposals/7/shots/${id}?size=row` }, ...extra });
  const a = 'a'.repeat(32);
  const b = 'b'.repeat(32);
  const c = 'c'.repeat(32);
  const shots = (artifacts) => ({ state: 'verified', claims: [{ id: 's1', viewports: ['desktop'] }], artifacts });
  assert.deepEqual({ ...AppView._briefPicture('proposal', { shots: shots([row(b, 'dark'), row(a, 'light')]) }) },
    { light: `/api/apps/garden/proposals/7/shots/${a}?size=row`, dark: `/api/apps/garden/proposals/7/shots/${b}?size=row` });
  assert.deepEqual({ ...AppView._briefPicture('proposal', { shots: shots([row(a, 'light')]) }) },
    { light: `/api/apps/garden/proposals/7/shots/${a}?size=row`, dark: null }, 'no dark copy: null, and the row draws light');
  assert.deepEqual({ ...AppView._briefPicture('proposal', { shots: shots([row(c, 'dark', { viewport: 'phone' }), row(a, 'light')]) }) },
    { light: `/api/apps/garden/proposals/7/shots/${a}?size=row`, dark: null }, 'the dark copy is the same screen\'s, never another viewport\'s');
  assert.equal(AppView._briefPicture('issue', { body: '![Screenshot](https://h/issue-images/9)' }), '/issue-images/9', 'a request keeps its one screenshot');
  // The tab's server sends the pair too (services/ai-work.js pictureOf, pinned in ai-one-task-list.test.js).
  assert.match(read('src/services/ai-work.js'), /'dark', d\.id, 'darkRow', d\.row_width IS NOT NULL/);
});

// 1 Dec 2026: three wrong rows on the Workshop List's In progress card
// ("3 being made · 2 waiting for approval"): the user's own changes just
// submitted, tagged "Up for a vote · 0/1" while their checks ran; two of
// their requests counted as being made, tagged "Not started" by the board's
// own words, because a claim of any age (or an assignee) read as made; and a
// session quiet for two months counted as being made, tagged "Started".
test('rule 16: a change whose checks, preview or shots still run is Checking, a working tag, counted as being made', () => {
  const tag = r.tagOf({ stage: 'checking', yours: true });
  assert.equal(say(tag), 'Checking');
  assert.equal(tag.kind, 'work', 'drawn with the turning mark, like the other working tags');
  assert.equal(r.cardOf({ stage: 'checking', yours: true }), 'progress');
  assert.deepEqual(r.factsOf('progress', [{ stage: 'checking', yours: true }, { stage: 'checking' }, { stage: 'approval', vote: { yes: 0, need: 1 } }])
    .map((f) => message(f.id, f.values)), ['2 running', '1 waiting'], 'checking runs; only the vote waits');

  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const change = { kind: 'change', noun: 'change', n: 7343, by: 'evan', mine: true, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'vote', at: 0, ago: '', tags: [], vote: { yes: 0, need: 1, ask: false } };
  const item = (b, end = { kind: 'row' }) => ({ key: 'k', entry: { key: 'k', col: 'inreview', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'c:1', ref: null }, line: null, end });
  // Checks running, then passed.
  assert.equal(say(r.tagOf(l.entryTask(item({ ...change, checking: true })))), 'Checking');
  assert.equal(say(r.tagOf(l.entryTask(item(change)))), 'Up for a vote · 0/1', 'once they pass: up for a vote');
  assert.equal(l.entryTask(item({ ...change, checking: true, vote: { yes: 0, need: 1, ask: true } }, { kind: 'vote' })).stage, 'checking', 'no vote is asked while it is checked');

  // The board says so off what it already reads: a spinning checks or preview chip, or a busy stored row (shots).
  const AppView = appViewOnce();
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'pending' }, null), true, 'checks running');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'passing' }, { spinner: true }), true, 'shots still being taken');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'passing' }, null), false, 'passed: up for a vote');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'failing' }, { spinner: true }), false, 'failed: its Fix it');
  assert.match(read('public/js/app-view.js'), /const checking = !mergeHeld && AppView\._proposalChecking\(it, rowPill\);/);
});

test('rule 17: claimed is not being made: an old claim, an assignee alone or only closed or quiet sessions is not started', () => {
  const AppView = appViewOnce();
  const now = Date.parse('2026-12-01T12:00:00Z');
  const ago = (days) => new Date(now - days * 86400000).toISOString();
  const live = (it) => AppView._issueLiveWork(it, now);
  assert.equal(AppView.STALL_DAYS, 7);
  assert.equal(live({ in_progress: { claims: [{ username: 'evan', mine: true, claimedAt: ago(52) }] } }), false, 'R#4678: claimed in October');
  assert.equal(live({ in_progress: { claims: [{ username: 'evan', claimedAt: ago(6.9) }] } }), true, 'a claim this week');
  assert.equal(live({ in_progress: { claims: [{ username: 'evan', claimedAt: ago(7) }] } }), false, 'the 7-day boundary: quiet');
  assert.equal(live({ assignee: { top: 'evan' } }), false, 'an assignee alone');
  assert.equal(live({ in_progress: { sessions: [{ status: 'active', busy: false, lastActivityAt: ago(66) }] } }), false, 'only a quiet session');
  assert.equal(live({ in_progress: { sessions: [{ status: 'active', busy: false, lastActivityAt: ago(1) }] } }), true, 'a session under way');
  assert.equal(live({ in_progress: { sessions: [{ status: 'promoted', lastActivityAt: ago(30) }] } }), true, 'an open change for it');
  assert.equal(live({ in_progress: { count: 1 } }), true, 'an older payload, taken at its word');

  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = (extra = {}) => ({ kind: 'request', noun: 'request', n: 4678, by: 'evan', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'request', at: 0, ago: '', tags: [], vote: null, ...extra });
  const item = (col, b) => ({ key: 'k', entry: { key: 'k', col, row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:4678', ref: null }, line: null, end: { kind: 'row' } });
  // Yours: Needs you, Take a look. Somebody else's: Waiting on someone, Not started. Either column.
  for (const col of ['issues', 'inprogress']) {
    const mine = l.entryTask(item(col, brief({ mine: true, unclaimed: false, live: false })));
    assert.equal(mine.stage, 'notStarted', col);
    assert.equal(r.cardOf(mine), 'needs', col);
    assert.equal(say(r.tagOf(mine)), message('messages:ai.pill.needsYou'));
    const theirs = l.entryTask(item(col, brief({ unclaimed: false, live: false })));
    assert.equal(r.cardOf(theirs), 'others', col);
    assert.equal(say(r.tagOf(theirs)), 'Not started');
    assert.equal(l.entryTask(item(col, brief({ unclaimed: false, live: true }))).stage, 'making', `${col}: live work is being made`);
  }
  // The bot tab agrees: the server lapses a claim after CLAIM_DAYS, so the request reads as waiting.
  assert.match(read('src/services/work-state.js'), /const CLAIM_DAYS = 7;/);
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const th = { threadId: 1, number: 4678, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'waiting', at: null, whoYou: true, work: { stage: 'reading', line: { code: 'waiting' } }, quietDays: 52 };
  assert.equal(r.cardOf(m.threadTask(th)), 'needs');
  // A "Not started" word never stands on a row being made.
  assert.match(read('frontend/src/features/dev-board/list/board-list.tsx'), /\(line\.task && line\.task\.stage !== 'notStarted' \? line : \{\s*\.\.\.line, right: notStarted,/);
});

test('rule 18: an open change or session with no activity for 7 days is Not moving, in both lists; an untitled session takes its request\'s title', () => {
  const AppView = appViewOnce();
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(AppView._quietFor(now - 7 * 86400000, now), true, 'the 7-day boundary');
  assert.equal(AppView._quietFor(now - 7 * 86400000 + 60000, now), false);
  assert.equal(AppView._quietFor(null, now), false, 'unknown is not quiet');
  assert.equal(r.quietSince(now - 7 * 86400000, now), true);
  assert.equal(r.quietSince('2026-11-25T12:00:01Z', now), false);
  assert.equal(r.STALL_DAYS, 7);

  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const session = { kind: 'change', noun: 'change', n: null, by: 'batun11', mine: false, requested: false, category: '', replies: 0, linked: [3138], closed: [], stage: 'worked', at: 0, ago: '', tags: [], vote: null };
  const item = (b) => ({ key: 'k', entry: { key: 'k', col: 'inprogress', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:3138', ref: null }, line: null, end: { kind: 'row' } });
  const quiet = l.entryTask(item({ ...session, quiet: true }));
  assert.equal(quiet.stage, 'stalled');
  assert.equal(r.cardOf(quiet), 'others', 'somebody else\'s: Waiting on someone');
  assert.equal(say(r.tagOf(quiet)), 'Not moving');
  assert.equal(r.cardOf(l.entryTask(item({ ...session, mine: true, quiet: true }))), 'needs', 'yours: Needs you, Take a look');
  assert.equal(l.entryTask(item(session)).stage, 'making');

  // The bot tab: the server's quietDays on a person's open session.
  const work = require('../src/services/ai-work');
  const nowD = new Date(now);
  const row = { state: 'open', change_status: 'active', change_user: 9, change_id: 5000, last_activity_at: new Date(now - 66 * 86400000).toISOString(), own: true };
  const ws = { stage: 'building', line: null, since: new Date(now - 70 * 86400000).toISOString() };
  const st = work.standing(row, 9, nowD, 1, ws);
  assert.equal(st.quietDays, 66);
  assert.equal(work.standing({ ...row, last_activity_at: new Date(now - 6 * 86400000).toISOString() }, 9, nowD, 1, ws).quietDays, undefined, 'six days: still moving');
  assert.equal(work.standing({ ...row, change_user: 1 }, 9, nowD, 1, ws)?.quietDays, undefined, 'Homeroom bot\'s own work is never quiet here');
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const th = (extra) => ({ threadId: 1, number: 3138, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'next', at: null, work: { stage: 'building' }, ...extra });
  assert.equal(m.threadTask(th({ quietDays: 66, by: 'you', whoYou: true })).stage, 'stalled');
  assert.equal(r.cardOf(m.threadTask(th({ quietDays: 66, by: 'you', whoYou: true }))), 'needs');
  assert.equal(m.threadTask(th({ quietDays: 66, by: 'bot' })).stage, 'making');

  // "Session #5000 · for #3138" is called by #3138's title.
  AppView._ghIssues = [{ number: 3138, title: 'Sample request title' }];
  assert.equal(AppView._sessionCardLabel({ id: 5000, linked_issues: [3138] }), 'Sample request title');
  assert.equal(AppView._sessionCardLabel({ id: 5001, linked_issues: [] }), message('changes:session.fallbackTitle', { id: 5001 }));
});

test('the invariant: a row\'s tag never contradicts its card; only being made and almost live keep the list\'s own words', () => {
  const stages = ['notStarted', 'stalled', 'answer', 'making', 'checking', 'approval', 'almost', 'merging'];
  for (const stage of stages) {
    for (const yours of [false, true]) {
      const f = { stage, yours, vote: stage === 'approval' ? { yes: 0, need: 1 } : null };
      const card = r.cardOf(f);
      const tag = r.tagOf(f);
      const facts = r.factsOf(card, [f]);
      if (card !== 'needs') assert.equal(facts.length, 1, `${stage}: its card counts it once`);
      if (tag && card === 'progress') {
        assert.notEqual(tag.id, 'project:boardList.notStarted', stage);
        assert.notEqual(tag.id, 'messages:ai.state.notMoving', stage);
      }
      if (['notStarted', 'stalled', 'answer', 'checking', 'approval', 'merging'].includes(stage)) assert.ok(tag, `${stage}${yours ? ' (yours)' : ''}: said by its tag`);
      if (tag === null && card === 'progress') assert.ok(['making', 'almost'].includes(stage), `${stage}: the list's own words only while it is being made`);
    }
  }
  const made = r.factsOf('progress', [{ stage: 'making' }])[0];
  assert.equal(made.id, r.factsOf('progress', [{ stage: 'checking' }])[0].id, 'Checking is counted as running, as being made is');
  // The turning mark and the count agree: a working tag is only ever on a
  // running row, and an idle row (waiting) never carries one.
  for (const stage of stages) {
    for (const idle of [false, true]) {
      const f = { stage, idle, vote: stage === 'approval' ? { yes: 0, need: 1 } : null };
      if (r.cardOf(f) !== 'progress') continue;
      const tag = r.tagOf(f);
      if (tag && tag.kind === 'work') assert.equal(r.runningOf(f), true, `${stage}${idle ? ' (idle)' : ''}: its working tag runs`);
      const [only] = r.factsOf('progress', [f]);
      assert.equal(only.id, r.runningOf(f) ? 'project:boardList.card.progress.running' : 'project:boardList.card.progress.waiting', stage);
    }
  }
});

// 1 Dec 2026 (the user's call): In progress's line is two counts. Running:
// something works on it right now. Waiting: in the pipeline, nothing runs on
// it now. Every stage of In progress, mapped, in both lists; row tags and
// cards are unchanged.
test('running or waiting: every stage of In progress, in the rules and in both lists', () => {
  const ROW = {
    making: true, checking: true, merging: true, almost: true, approval: false,
  };
  for (const [stage, running] of Object.entries(ROW)) {
    const f = { stage, vote: stage === 'approval' ? { yes: 0, need: 1 } : null };
    assert.equal(r.cardOf(f), 'progress', stage);
    assert.equal(r.runningOf(f), running, stage);
    if (stage === 'making' || stage === 'almost') {
      assert.equal(r.runningOf({ ...f, idle: true }), false, `${stage}, idle: waiting`);
      assert.equal(r.cardOf({ ...f, idle: true }), 'progress', `${stage}, idle: still In progress`);
      assert.deepEqual(r.tagOf({ ...f, idle: true }), r.tagOf(f), `${stage}, idle: its tag unchanged`);
    }
  }
  for (const stage of ['notStarted', 'stalled', 'answer', 'done']) assert.equal(r.runningOf({ stage }), false, `${stage} is never running`);
  assert.deepEqual([...r.IDLE_WORDS].sort(), ['core:work.stage.notStarted', 'core:work.stage.readyToBuild', 'core:work.stage.stuck']);

  // The bot tab, by the server's own words for each stage.
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const { phrasesOf } = require('../src/services/work-state');
  const t = (stage, code, extra = {}) => {
    const work = { stage, line: code ? { code } : null, why: null };
    return { threadId: 1, number: 7, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'next', at: null, work: { ...work, words: phrasesOf(work) }, ...extra };
  };
  const tab = [
    // Running: the bot or a person building it, checks, shots, syncing, going live, merging.
    [t('reading', 'reply'), true, null],
    [t('planning', null), true, null],
    [t('building', null, { by: 'bot' }), true, null],
    // #7356: a turn running on its change is "Fixing", a working tag, and runs.
    [t('building', 'fixing', { by: 'you', quietDays: 2 }), true, message('core:work.stage.fixing')],
    [t('checking', 'fixing_check'), true, message('core:work.stage.fixing')],
    [t('checking', 'checks_running'), true, 'Checking'],
    [t('checking', 'syncing'), true, 'Syncing with main'],
    [t('checking', 'shots'), true, 'Taking screenshots'],
    [t('checking', 'approved_checking'), true, null],
    [t('going_live', null), true, null],
    [t('going_live', 'github_wait'), true, null],
    [t('going_live', null, { mergeHeld: true }), true, message('project:boardList.mergingSoon')],
    // Waiting: up for a vote, waiting its turn, ready to build, stuck going live.
    [t('up_for_vote', null, { votes: { yes: 0, need: 1 } }), false, 'Up for a vote · 0/1'],
    [t('reading', 'queued'), false, 'Waiting its turn'],
    [t('reading', 'on_hold'), false, 'Waiting its turn'],
    [t('building', 'queued'), false, null],
    [t('building', 'held_builds'), false, null],
    [t('building', 'held_waiting'), false, null],
    [t('going_live', 'github_stuck'), false, null],
  ];
  for (const [th, running, tag] of tab) {
    const f = m.threadTask(th);
    const name = `${th.work.stage}/${th.work.line?.code || '-'}`;
    assert.equal(r.cardOf(f), 'progress', name);
    assert.equal(r.runningOf(f), running, name);
    assert.equal(say(r.tagOf(f)), tag, `${name}: its tag unchanged`);
    if (!running) assert.notEqual(r.tagOf(f)?.kind, 'work', `${name}: no turning mark on a waiting row`);
  }
  // Without the server's words (an older server), its line says the same.
  const bare = (stage, code) => ({ threadId: 1, number: 7, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'next', at: null, work: { stage, line: { code } } });
  assert.equal(r.runningOf(m.threadTask(bare('building', 'held_builds'))), false);
  assert.equal(r.runningOf(m.threadTask(bare('reading', 'queued'))), false);
  assert.equal(r.runningOf(m.threadTask(bare('going_live', 'github_stuck'))), false);
  assert.equal(r.runningOf(m.threadTask(bare('building', 'starting'))), true);
  const all = tab.map(([th]) => m.threadTask(th));
  assert.deepEqual(r.factsOf('progress', all).map((f) => message(f.id, f.values)), ['12 running', '7 waiting']);
  // Every working tag (the turning mark) in the tab is on a running row.
  for (const f of all) if (r.tagOf(f)?.kind === 'work') assert.equal(r.runningOf(f), true, JSON.stringify(f));

  // The Workshop's List: the same, off its rows' briefs.
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = (extra = {}) => ({ kind: 'request', noun: 'request', n: 9, by: '', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'request', at: 0, ago: '', tags: [], vote: null, ...extra });
  const item = (col, b, end = { kind: 'row' }) => ({ key: 'k', entry: { key: 'k', col, row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:9', ref: null }, line: null, end });
  const change = brief({ kind: 'change', noun: 'change', stage: 'vote', vote: { yes: 0, need: 1, ask: false } });
  const ws = [
    [item('inprogress', brief({ live: true })), true],
    [item('inprogress', brief({ kind: 'change', noun: 'change', stage: 'worked' })), true],
    [item('inreview', { ...change, checking: true }), true],
    [item('inreview', { ...change, mergeHeld: true }), true],
    [item('inreview', { ...change, vote: null }), true],
    [item('inreview', change), false],
    [item('inprogress', brief({ live: true, idle: true })), false],
    [item('inreview', { ...change, vote: null, idle: true }), false],
  ];
  for (const [it, running] of ws) {
    const f = l.entryTask(it);
    assert.equal(r.cardOf(f), 'progress', JSON.stringify(f));
    assert.equal(r.runningOf(f), running, JSON.stringify(f));
  }
  // The board says idle off the stored row's own stage word (AppView._idleWork).
  const AppView = appViewOnce();
  const row = (stage, code) => ({ stage, line: code ? { code } : null, words: phrasesOf({ stage, line: code ? { code } : null }) });
  assert.deepEqual([...AppView.IDLE_STAGE_WORDS].sort(), [...r.IDLE_WORDS].sort(), 'one set of words, in both');
  for (const [stage, code] of [['reading', 'queued'], ['building', 'held_builds'], ['building', 'queued'], ['going_live', 'github_stuck']]) {
    assert.equal(AppView._idleWork(row(stage, code)), true, `${stage}/${code}`);
  }
  for (const [stage, code] of [['building', 'starting'], ['building', null], ['going_live', 'github_wait'], ['checking', 'syncing']]) {
    assert.equal(AppView._idleWork(row(stage, code)), false, `${stage}/${code}`);
  }
  assert.equal(AppView._idleWork(null), false);
  const view = read('public/js/app-view.js');
  assert.match(view, /\.\.\.\(ws && ws\.key === 'bot' && AppView\._idleWork\(standing\) \? \{ idle: true \} : \{\}\),/);
  assert.match(view, /return \{ \.\.\.out, stage: 'vote', \.\.\.\(AppView\._idleWork\(it\.work\) \? \{ idle: true \} : \{\}\) \};/);
});

// 1 Dec 2026 (the audit of the bot tab's words against #7335's rules): the
// bot tab's own words stand wherever they are more specific and true of the
// card; the rules' words where the old ones contradicted it.
test('the bot tab\'s more specific words stand where they are true; the rules\' where the old ones contradicted the card', () => {
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const { phrasesOf } = require('../src/services/work-state');
  const t = (stage, code, extra = {}) => {
    const work = { stage, line: code ? { code } : null, why: extra.why || null };
    return { threadId: 1, number: 7, kind: 'work', title: 'T', app: null, change: null, href: '', group: 'waiting', at: null, work: { ...work, words: phrasesOf(work) }, ...extra };
  };
  const tag = (th) => say(r.tagOf(m.threadTask(th)));
  const card = (th) => r.cardOf(m.threadTask(th));
  // Checking, in the stage's own word where it has one.
  assert.equal(tag(t('checking', 'syncing')), 'Syncing with main');
  assert.equal(tag(t('checking', 'shots')), 'Taking screenshots');
  assert.equal(tag(t('checking', 'fixing_check')), 'Fixing');
  assert.equal(tag(t('checking', 'checks_running')), 'Checking');
  for (const code of ['syncing', 'shots', 'checks_running']) assert.equal(r.tagOf(m.threadTask(t('checking', code))).kind, 'work', code);
  // Failing checks of someone else's wait on them; yours are Needs you.
  assert.equal(tag(t('checking', 'checks_failing')), 'Tests are failing');
  assert.equal(card(t('checking', 'checks_failing')), 'others');
  assert.deepEqual(r.factsOf('others', [m.threadTask(t('checking', 'checks_failing'))]).map((f) => message(f.id, f.values)), ['1 not moving']);
  // Queued for the bot: being made, never "Not started yet" under being made.
  for (const code of ['queued', 'on_hold', 'cooldown']) {
    assert.equal(card(t('reading', code)), 'progress', code);
    assert.equal(tag(t('reading', code)), 'Waiting its turn', code);
  }
  assert.equal(r.tagOf(m.threadTask(t('building', 'queued'))), null, 'Ready to build keeps its own word');
  // Waiting on its requester: the @handle alone ("@jo"), not "Not moving".
  const ask = t('waiting_for_you', null, { who: 'jo', why: 'plan' });
  assert.equal(card(ask), 'others');
  assert.equal(tag(ask), message('project:boardList.waits.handle', { who: 'jo' }));
  assert.match(r.factsOf('others', [m.threadTask(ask)]).map((f) => message(f.id, f.values))[0], /waiting on @jo/);
  // Going live keeps the tab's own words.
  assert.equal(r.tagOf(m.threadTask(t('going_live', 'github_wait'))), null);

  // The Workshop says the same of the same row.
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const change = { kind: 'change', noun: 'change', n: 7, by: 'jo', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'vote', at: 0, ago: '', tags: [], vote: { yes: 0, need: 1, ask: false } };
  const item = (b) => ({ key: 'k', entry: { key: 'k', col: 'inreview', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'c:1', ref: null }, line: null, end: { kind: 'row' } });
  assert.equal(say(r.tagOf(l.entryTask(item({ ...change, checking: true, checkingWord: { id: 'core:work.stage.syncing' } })))), 'Syncing with main');
  const failing = l.entryTask(item({ ...change, failing: true }));
  assert.equal(say(r.tagOf(failing)), 'Tests are failing');
  assert.equal(r.cardOf(failing), 'others');
  assert.equal(r.cardOf(l.entryTask(item({ ...change, mine: true, failing: true }))), 'needs', 'your own: Needs you');
  const req = { ...change, kind: 'request', noun: 'request', vote: null, waits: { why: 'plan', who: 'jo' } };
  assert.equal(say(r.tagOf(l.entryTask({ ...item(req), entry: { ...item(req).entry, col: 'issues' } }))), message('project:boardList.waits.handle', { who: 'jo' }));
  const AppView = appViewOnce();
  const word = AppView._checkingWord({ work: { stage: 'checking', line: { code: 'syncing' }, words: phrasesOf({ stage: 'checking', line: { code: 'syncing' } }) } });
  assert.equal(word.id, 'core:work.stage.syncing');
  assert.equal(AppView._checkingWord({ work: { stage: 'checking', line: { code: 'checks_running' }, words: phrasesOf({ stage: 'checking', line: { code: 'checks_running' } }) } }), null, 'the plain word: Checking');
});

test('an archived session or change is Done, by the week it was archived, with Unarchive its own button; never In progress', () => {
  const board = read('frontend/src/features/dev-board/list/board-list.tsx');
  const ws = board.slice(board.indexOf('// ── The board\'s rows, a card a section'));
  assert.match(ws, /const archivedDone: DoneItem\[\] = restOf\(v\.cols, 'inprogress'\)\.flatMap\(\(row\) => \(row\.t === 'archived' \? row\.rows : \[\]\)\)/);
  assert.match(ws, /task: \{ stage: 'done' \},/);
  assert.match(ws, /open: \(\) => follow\(changeHref\(slug, r\.id\), null\),/);
  assert.match(ws, /action: \{\s*text: t\('project:kanban\.archived\.unarchive'\),\s*title: t\('project:kanban\.archived\.restoreTitle'\),/);
  assert.match(ws, /press: \(\) => \(window as unknown as \{ AppView\?: \{ _unarchiveSession\?: \(id: number\) => Promise<unknown> \} \}\)\.AppView\?\._unarchiveSession\?\.\(r\.id\),/);
  assert.doesNotMatch(ws, /end: \{ kind: 'word', text: t\('project:kanban\.archived\.unarchive'\) \},/, 'the row ends in its own button, not a plain word');
  assert.match(ws, /const doneItems: DoneItem\[\] = filtering \? doneMarked : \[\.\.\.doneMarked, \.\.\.archivedDone\]\.sort\(\(a, b\) => b\.at - a\.at\);/);
  assert.doesNotMatch(ws, /archivedLines/, 'no archived rows drawn in In progress');
  assert.equal(r.cardOf({ stage: 'done' }), 'done');
  assert.deepEqual(r.factsOf('progress', [{ stage: 'done' }]), [], 'never counted in In progress\'s facts');
  // Dated by when it was archived.
  assert.match(read('public/js/app-view.js'), /at: Date\.parse\(s\.archived_at \|\| s\.last_activity_at \|\| s\.updated_at \|\| s\.created_at \|\| ''\) \|\| 0,/);
});

test('release stalls: a merged change of Homeroom itself reads Going live while its release runs, Release failed in Done once it failed', () => {
  // The rules: Going live turns while its release runs, and is a state while nothing does.
  assert.deepEqual(r.tagOf({ stage: 'almost', word: r.GOING_LIVE_WORD }), { kind: 'work', id: 'project:boardList.goingLive' });
  assert.equal(say(r.tagOf({ stage: 'almost', word: r.GOING_LIVE_WORD })), 'Going live');
  assert.equal(r.tagOf({ stage: 'almost', idle: true, word: r.GOING_LIVE_WORD }).kind, 'state');
  assert.equal(r.tagOf({ stage: 'almost' }), null, 'any other change keeps the list\'s own words');
  assert.equal(r.runningOf({ stage: 'almost', word: r.GOING_LIVE_WORD }), true, 'a working tag only on a running row');
  assert.equal(r.cardOf({ stage: 'done', word: r.RELEASE_FAILED_WORD }), 'done');
  assert.deepEqual(r.tagOf({ stage: 'done', word: r.RELEASE_FAILED_WORD }), { kind: 'state', id: 'project:boardList.releaseFailed' });
  assert.equal(say(r.tagOf({ stage: 'done', word: r.RELEASE_FAILED_WORD })), 'Release failed');
  assert.equal(r.tagOf({ stage: 'done' }), null, 'Done keeps its own words otherwise');

  // The tab: its thread carries the release (services/ai-work.js markReleases).
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const th = (extra = {}) => ({ threadId: 1, number: 7, kind: 'work', title: 'T', app: null, change: { id: 4, number: 7 }, href: '', group: 'next', at: null, work: { stage: 'going_live' }, ...extra });
  assert.equal(say(r.tagOf(m.threadTask(th({ release: { state: 'next', etaAt: null } })))), 'Going live');
  assert.equal(r.tagOf(m.threadTask(th())), null, 'a child app\'s change, with no release, keeps its words');
  const failed = m.threadTask(th({ releaseFailed: true, release: { state: 'waiting', etaAt: null } }));
  assert.equal(r.cardOf(failed), 'done');
  assert.equal(say(r.tagOf(failed)), 'Release failed');

  // The Workshop: its Done row's brief says where its release is (AppView, off routes/votes.js).
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = { kind: 'live', noun: 'change', n: 9, by: '', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'live', at: 0, ago: '', tags: [], vote: null };
  const done = (b) => ({ key: 'k', entry: { key: 'k', col: 'done', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'c:9', ref: null }, line: null, end: { kind: 'tick' } });
  // One place for it in both lists: not live yet is In progress, Going live, running; failed is Done.
  const tabGoing = m.threadTask(th({ release: { state: 'next', etaAt: null } }));
  const shopGoing = l.entryTask(done({ ...brief, release: 'going' }));
  for (const [who, f] of [['tab', tabGoing], ['workshop', shopGoing]]) {
    assert.equal(r.cardOf(f), 'progress', `${who}: not live yet is In progress`);
    assert.deepEqual(r.tagOf(f), { kind: 'work', id: 'project:boardList.goingLive' }, who);
    assert.equal(r.runningOf(f), true, `${who}: counted as running`);
  }
  assert.deepEqual(r.factsOf('progress', [shopGoing]).map((f) => f.id), ['project:boardList.card.progress.running']);
  const shopFailed = l.entryTask(done({ ...brief, release: 'failed' }));
  assert.equal(r.cardOf(shopFailed), 'done');
  assert.deepEqual(r.tagOf(shopFailed), { kind: 'state', id: 'project:boardList.releaseFailed' });
  assert.deepEqual(r.tagOf(shopFailed), r.tagOf(failed), 'the same words in both lists');
  assert.equal(r.cardOf(l.entryTask(done(brief))), 'done', 'live: Done');
  assert.equal(r.tagOf(l.entryTask(done(brief))), null, 'live: its tick');

  // 7 Dec 2026 (R#7471): a request whose change merged and is going live is
  // In progress, "Going live", like its change, never rule 2b's "Take a
  // look". Since #7501 its standing alone is live work (_issueLiveWork), so
  // it is never "not started"; `goingLive` gives it its change's own word
  // rather than "Making". The brief is AppView's own, off the request's
  // standing.
  const AppView = appViewOnce();
  const issue = (standing) => ({
    number: 71, title: 'Auto-generate titles', state: 'open', user: 'evan', created_by_username: 'evan', labels: [],
    createdAt: '2026-12-07T10:00:00Z', updatedAt: '2026-12-07T12:33:00Z',
    in_progress: { sessions: [{ id: 16084, status: 'merged' }], claims: [] },
    standing: { stage: standing, why: null, line: null, whoseMove: null, since: null, mine: true },
  });
  const going = AppView._workshopBrief('issue', issue('going_live'), null);
  assert.equal(going.goingLive, true, 'the request brief carries it from the standing');
  assert.equal(going.live, true, 'its going_live standing is live work (#7501, _issueLiveWork)');
  const request = (b) => ({ key: 'k', entry: { key: 'k', col: 'issues', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:71', ref: null }, line: null, end: { kind: 'row' } });
  const shopRequest = l.entryTask(request({ ...going, mine: true }));
  assert.deepEqual({ ...shopRequest }, { stage: 'almost', word: r.GOING_LIVE_WORD, yours: true });
  assert.equal(r.cardOf(shopRequest), 'progress', 'In progress, not Needs you');
  assert.deepEqual(r.tagOf(shopRequest), r.tagOf(shopGoing), '"Going live", as its change reads');
  assert.equal(say(r.tagOf(shopRequest)), 'Going live');
  // Any other standing keeps today's reading: with no live work, yours and not started.
  for (const stage of ['live', 'up_for_vote', 'building']) {
    assert.equal(AppView._workshopBrief('issue', issue(stage), null).goingLive, undefined, stage);
  }
  const notStarted = l.entryTask(request({ ...AppView._workshopBrief('issue', issue('live'), null), mine: true }));
  assert.equal(notStarted.stage, 'notStarted', 'rule 2b itself is unchanged');

  // Where the brief and the Done rows read it.
  const appView = read('public/js/app-view.js');
  assert.match(appView, /\.\.\.\(standing && standing\.stage === 'going_live' \? \{ goingLive: true \} : \{\}\),/);
  assert.match(appView, /it\.release_failed === true \? 'failed'\s*: \(it\.deployment_state === 'deploying' \|\| it\.deployment_state === 'stalled'\) \? 'going' : null/);
  const boardList = read('frontend/src/features/dev-board/list/board-list.tsx');
  assert.match(boardList, /mark\(withTag\(item\.line, sayTag\), 'done'/);
  assert.match(boardList, /\.\.\.standing\(groups\.done\.filter\(goingLive\), 'review'\)/, 'the Workshop takes a going-live row out of Done into In progress');
  assert.match(boardList, /groups\.done\.filter\(\(item\) => !goingLive\(item\)\)/);
  assert.match(read('src/routes/votes.js'), /if \(releaseWatch\.ESCALATED\.has\(stall\.phase\)\) row\.release_failed = true;/);
});

// #7501: a request filed on the platform where Homeroom bot will take it is
// In progress ("Waiting its turn") from its first paint, never Needs you
// ("Take a look"); and a request whose own standing is a change's stage is
// being worked on whatever `in_progress` says. Both rest on the one decider,
// _issueLiveWork, that the Workshop's brief carries into entryTask.
test('#7501: a filed request the bot took reads waiting its turn, so the List puts it In progress', () => {
  const workState = require('../src/services/work-state');
  const AppView = appViewOnce();
  const at = '2026-12-07T12:00:00.000Z';
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = (extra = {}) => ({ kind: 'request', noun: 'request', n: 9, by: '', mine: false, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'request', at: 0, ago: '', tags: [], vote: null, ...extra });
  const item = (col, b) => ({ key: 'k', entry: { key: 'k', col, row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:9', ref: null }, line: null, end: { kind: 'row' } });

  // The queue row owePlatformFiling leaves: reason 'new', enqueued now.
  const queued = workState.derive({ queue_id: 1, enqueued_at: at, queue_reason: 'new', queue_priority: 1 });
  assert.equal(queued.stage, 'reading');
  assert.equal(queued.line.code, 'queued', 'waiting its turn, not "Not read yet"');
  const issue = { standing: { stage: queued.stage, line: queued.line, since: queued.since } };
  assert.ok(AppView._botOn(issue), 'the bot is on it');
  assert.equal(AppView._issueLiveWork(issue), true, 'being made');
  const mine = l.entryTask(item('issues', brief({ mine: true, live: AppView._issueLiveWork(issue) })));
  assert.equal(mine.stage, 'making');
  assert.equal(r.cardOf(mine), 'progress', 'In progress');

  // The bot will not take it: no queue row, nothing started, so Needs you.
  const waiting = workState.derive({ enqueued_at: at });
  assert.equal(waiting.stage, 'reading');
  assert.equal(waiting.line.code, 'waiting');
  const kept = { standing: { stage: waiting.stage, line: waiting.line, since: waiting.since } };
  assert.equal(AppView._botOn(kept), null);
  assert.equal(AppView._issueLiveWork(kept), false);
  const notStarted = l.entryTask(item('issues', brief({ mine: true, live: false })));
  assert.equal(notStarted.stage, 'notStarted');
  assert.equal(r.cardOf(notStarted), 'needs');
  assert.equal(say(r.tagOf(notStarted)), message('messages:ai.pill.needsYou'));
});

test('#7501: a request whose standing is a change stage is being worked on with no in_progress', () => {
  const AppView = appViewOnce();
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const brief = (extra = {}) => ({ kind: 'request', noun: 'request', n: 7495, by: '', mine: true, requested: true, category: '', replies: 0, linked: [], closed: [], stage: 'request', at: 0, ago: '', tags: [], vote: null, ...extra });
  const item = (col, b) => ({ key: 'k', entry: { key: 'k', col, row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'r:7495', ref: null }, line: null, end: { kind: 'row' } });

  // Reproduce the stale row: a work_state push moves its standing to the
  // change's stage while in_progress stays as it was loaded (null here).
  const row = { number: 7495, standing: null, in_progress: null };
  AppView._ghIssues = [row];
  AppView._applyWorkStatePush({
    type: 'work_state', appSlug: 'demo-app', appId: 1,
    item: { kind: 'request', issueNumber: 7495 }, state: { stage: 'up_for_vote' },
  });
  assert.equal(row.standing.stage, 'up_for_vote', 'the push moved the row');

  for (const stage of ['checking', 'up_for_vote', 'going_live']) {
    row.standing = { stage };
    assert.equal(AppView._issueLiveWork(row), true, stage);
    const task = l.entryTask(item('issues', brief({ live: AppView._issueLiveWork(row) })));
    assert.equal(task.stage, 'making', stage);
    assert.equal(r.cardOf(task), 'progress', `${stage}: never Needs you as Take a look`);
    assert.notEqual(say(r.tagOf(task)), message('messages:ai.pill.needsYou'), stage);
  }
  row.standing = { stage: 'reading', line: { code: 'waiting' } };
  assert.equal(AppView._issueLiveWork(row), false, 'waiting to be read is not being worked on');
});

// #7683: a version of your own change that was submitted while the change
// was paused and never built. It waits on you to build it: Needs you,
// tagged "Not built yet", in both lists.
test('#7683: an unbuilt version of yours is Needs you, tagged Not built yet', () => {
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const th = {
    threadId: 1, number: 7, kind: 'change', title: 'T', app: null, change: { id: 1, number: 7 },
    href: '', group: 'next', at: null, whoYou: true, unbuilt: true,
    work: { stage: 'building', line: null, why: null, reason: null, since: null },
  };
  const tab = m.threadTask(th);
  assert.equal(tab.stage, 'stalled');
  assert.equal(r.cardOf(tab), 'needs', 'in Needs you');
  assert.equal(say(r.tagOf(tab)), 'Not built yet');
  assert.equal(r.tagOf(tab).kind, 'state', 'the same grey state tag as "Not started"');

  const change = {
    kind: 'change', noun: 'change', n: 7, by: 'you', mine: true, requested: false,
    category: '', replies: 0, linked: [], closed: [], stage: 'worked', at: 0, ago: '', tags: [], vote: null,
    unbuilt: true,
  };
  const item = (b) => ({
    key: 'k',
    entry: { key: 'k', col: 'inprogress', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'c:7', ref: null },
    line: null, end: { kind: 'row' },
  });
  const board = l.entryTask(item(change));
  assert.equal(board.stage, 'stalled');
  assert.equal(r.cardOf(board), 'needs', 'in Needs you');
  assert.equal(say(r.tagOf(board)), 'Not built yet');
  // Somebody else's row carries no such fact, and keeps its own words.
  assert.equal(l.entryTask(item({ ...change, unbuilt: false })).stage, 'making');
});

// ── 11 Dec 2026: Show more folds early at old, seen threads; In progress and Done in the tray ──

test('a settled row is seen (no mark since a last visit) and quiet for a week, by the later of its last activity and its own time', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.parse('2026-12-11T12:00:00Z');
  const ago = (days) => new Date(now - days * DAY).toISOString();
  assert.equal(r.lastActiveMs({ at: ago(30), lastAt: ago(1) }), now - DAY, 'the later of the two');
  assert.equal(r.lastActiveMs({ at: ago(3), lastAt: null }), now - 3 * DAY);
  assert.equal(r.lastActiveMs({}), 0);
  assert.equal(r.settledRow({ at: ago(30), lastAt: ago(8) }, true, now), true, 'seen, quiet 8 days');
  assert.equal(r.settledRow({ at: ago(30), lastAt: ago(1) }, true, now), false, 'made a month ago, talked about yesterday: not settled');
  assert.equal(r.settledRow({ at: ago(30), lastAt: ago(8), isNew: true }, true, now), false, 'not seen since the last visit');
  assert.equal(r.settledRow({ at: ago(30), lastAt: ago(8), fresh: true }, true, now), false, 'unread messages');
  assert.equal(r.settledRow({ at: ago(30), lastAt: ago(8) }, false, now), false, 'a first visit has seen nothing');
  assert.equal(r.settledRow({}, true, now), false, 'no time to read: never settled');
});

test('Needs you and Waiting on someone put settled rows last and fold at the first of them, never after the usual number; no settled row is above the fold', () => {
  const rows = (flags) => flags.map((settled, i) => ({ key: String(i), settled }));
  assert.equal(r.foldAt(rows([false, false, false, false, false, false, false, false]), 6), 6, 'nothing settled: the usual number');
  assert.equal(r.foldAt(rows([false, false, false, false, true, true, true, true]), 6), 4, 'at the first settled row');
  assert.equal(r.foldAt(rows([false, true, true, true, true]), 6), 1, 'one row that is not settled, then the fold');
  assert.equal(r.foldAt(rows([true, true, true, true]), 5), 0, 'all of them settled: no rows above the fold');
  assert.equal(r.foldAt(rows([false, false, false, false, false, false, false, true]), 6), 6, 'never after the usual number');
  assert.equal(r.foldAt([], 6), 6, 'an empty section');
  assert.equal(r.FOLD_FLOOR, undefined, 'the floor of three rows is gone');
  // What its Show more says: older while every row it hides is settled.
  assert.equal(r.foldsOlder(rows([true, true, true])), true, 'all settled: older');
  assert.equal(r.foldsOlder(rows([false, true, true])), false, 'one that is not: more');
  assert.equal(r.foldsOlder([]), false, 'nothing hidden says nothing');

  const needs = [
    { key: 'old-seen', at: '2026-12-10T00:00:00Z', settled: true },
    { key: 'new', at: '2026-11-01T00:00:00Z', isNew: true },
    { key: 'recent', at: '2026-12-01T00:00:00Z' },
  ];
  assert.deepEqual(r.orderOf('needs', needs).map((x) => x.key), ['recent', 'new', 'old-seen'], 'newest first (a new mark moves nothing), settled last');
  const others = [
    { key: 'settled-answer', task: { stage: 'answer' }, settled: true },
    { key: 'not-started', task: { stage: 'notStarted' } },
  ];
  assert.deepEqual(r.orderOf('others', others).map((x) => x.key), ['not-started', 'settled-answer'], 'Waiting on someone too');
  const progress = [{ key: 'a', settled: true }, { key: 'b' }];
  assert.deepEqual(r.orderOf('progress', progress).map((x) => x.key), ['a', 'b'], 'In progress keeps its own order');
});

test('the shared cards, rendered: Waiting on someone folds at its first old, seen row; In progress and Done are in the tray, shut as one bar', () => {
  const noop = () => {};
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const ago = (days) => new Date(now - days * DAY).toISOString();
  const line = (key, task, title, extra = {}) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'own words', tooltip: title, why: null, owe: false, open: noop, task, end: { kind: 'state', text: 'own words' }, pic: null, ...extra });
  const old = (i) => line(`old${i}`, { stage: 'notStarted' }, `Old and seen ${i}`, { at: ago(40), lastAt: ago(10 + i) });
  const props = (opened, since = '9:40') => ({
    rows: [
      old(1), old(2), old(3), old(4),
      line('talked', { stage: 'notStarted' }, 'Made long ago, talked about yesterday', { at: ago(40), lastAt: ago(1) }),
      line('run', { stage: 'checking' }, 'Being checked'),
    ],
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened,
    onToggle: noop,
    narrowed: false,
    none: (key) => `none:${key}`,
    since,
    plane: '',
    done: { count: 158, line: 'went live this week', badge: { text: '6 today', state: 'plain' }, some: true, open: !!opened.done, onToggle: noop, children: null },
  });
  const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: false, done: false }));
  const others = html.slice(html.indexOf('data-board-list-group="others"'), html.indexOf('data-ai-tray='));
  const shown = others.slice(0, others.indexOf('data-ai-group-rest'));
  assert.ok(shown.includes('Made long ago, talked about yesterday'), 'recent activity first, above the fold');
  assert.equal((shown.match(/data-ai-row=""/g) || []).length, 1, 'one row before Show more: the one that moved, and no old one');
  assert.ok(!shown.includes('Old and seen'), 'every old, seen row is folded');
  const rest = others.slice(others.indexOf('data-ai-group-rest'));
  assert.ok(['1', '2', '3', '4'].every((i, k, all) => rest.includes(`Old and seen ${i}`) && (k === 0 || rest.indexOf(`Old and seen ${all[k - 1]}`) < rest.indexOf(`Old and seen ${i}`))), 'the old ones in their own order, under the fold');
  assert.match(others, new RegExp(`aria-expanded="false" data-ai-group-more="">${message('messages:ai.work.showOlder', { count: 4 })}<`), 'its Show more says how many older');
  assert.equal(message('messages:ai.work.showOlder', { count: 4 }), 'Show 4 older');
  // The tray: shut, one button with the numbers, the sections in the page but hidden.
  const tray = html.slice(html.indexOf('data-ai-tray='));
  assert.match(tray, /^data-ai-tray="shut"/);
  assert.match(tray, /<button type="button" class="ai-tray-toggle" aria-expanded="false" data-ai-tray-toggle="">/, 'no id while shut: the shell declares its ids');
  assert.match(tray, /data-ai-tray-part="progress"><span class="dc-status-spinner-arc ai-tray-spin" aria-hidden="true" data-ai-tray-running=""><\/span><span class="ai-tray-name">In progress<\/span><span class="ai-tray-n" data-ai-tray-count="">1<\/span>/, 'its spinner while something runs');
  assert.match(tray, /data-ai-tray-part="done"><span class="ai-tray-name">Done<\/span><span class="ai-tray-n" data-ai-tray-count="">158<\/span><span class="ai-tray-extra" data-ai-tray-extra="">6 today<\/span>/);
  assert.match(tray, new RegExp(`role="region" aria-label="${message('project:boardList.tray.region')}" hidden="" data-ai-tray-body="">`));
  assert.match(tray, /data-ai-sheet="progress" data-board-card="shut"[\s\S]*data-ai-sheet="done" data-board-card="shut"/, 'In progress, then Done, shut in it');
  assert.doesNotMatch(html.slice(0, html.indexOf('data-ai-tray=')), /data-board-list-group="(progress|done)"/, 'neither is in the list any more');
  // Open (In progress or Done open in the store): both sections open, the chevron its way back.
  const open = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: true, done: false }));
  const openTray = open.slice(open.indexOf('data-ai-tray='));
  assert.match(openTray, /^data-ai-tray="open"/);
  // 11 Dec 2026 (THE BAR IS THE OPEN TRAY'S HEAD): open, the bar is still the one button, named by its own words.
  // 12 Dec 2026 (DRAG THE BAR): a handle too, which changes neither its name nor its role; the keys that resize it are said beside it.
  assert.match(openTray, new RegExp(`<button type="button" class="ai-tray-toggle" aria-expanded="true" aria-controls="[^"]+" title="${message('project:boardList.tray.hide')}" aria-keyshortcuts="ArrowUp ArrowDown" data-ai-tray-toggle=""><span class="ai-tray-parts">`));
  assert.doesNotMatch(openTray, /aria-label="Hide|role="(slider|separator)"/, 'no label over its words, and no role but a button\'s');
  assert.doesNotMatch(tray.slice(0, tray.indexOf('</button>')), /aria-keyshortcuts/, 'shut, it is not a handle');
  // 17 Dec 2026 (TWO STOPS): In progress open, and Done under it one summary row, folded, its chevron the way the tray grows.
  assert.match(openTray, /data-ai-sheet="progress" data-board-card="open"[\s\S]*data-ai-sheet="done" data-board-card="shut" data-board-card-sum="">/);
  assert.match(openTray, /<button type="button" class="board-card-head board-card-sum" aria-expanded="false" data-board-card-toggle=""><span class="board-card-sum-mark" aria-hidden="true"><svg class="board-card-sum-tick"[\s\S]*?<\/svg><\/span><span class="board-card-sum-text"><span class="sr-only">Done · 158<\/span><span class="board-card-n" aria-hidden="true" data-board-card-n="">158<\/span><span class="board-card-line" data-board-card-line="">went live this week<\/span><span class="board-card-sum-extra" data-board-card-badge="">6 today<\/span><\/span><svg class="board-card-sum-chev"/, 'the tick, the number and the line, today\'s number after them, and the chevron');
  // Done unfolded (the second stop, `?cards=done`): its rows open under the same row, which says so.
  const full = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: true, done: true }));
  const fullTray = full.slice(full.indexOf('data-ai-tray='));
  assert.match(fullTray, /data-ai-sheet="progress" data-board-card="open"[\s\S]*data-ai-sheet="done" data-board-card="open" data-board-card-sum=""><section[^>]*><h3 class="m-0"><button type="button" class="board-card-head board-card-sum" aria-expanded="true"/);
  // A first visit has seen nothing: nothing folds early.
  const first = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: false, done: false }, ''));
  assert.doesNotMatch(first.slice(first.indexOf('data-board-list-group="others"'), first.indexOf('data-ai-tray=')), /data-ai-group-rest/, 'five rows, under the usual five');
});

test('a Needs you of only old, seen threads is its heading and count over Show N older; past its usual number it says Show N more', () => {
  const noop = () => {};
  const DAY = 24 * 60 * 60 * 1000;
  const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
  const vote = { stage: 'approval', asks: 'vote' };
  const line = (key, title, extra = {}) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'Vote', tooltip: title, why: null, owe: true, open: noop, task: vote, end: { kind: 'act', text: 'Vote' }, pic: null, ...extra });
  const old = (i, extra = {}) => line(`old${i}`, `Old and seen ${i}`, { at: ago(40), lastAt: ago(10 + i), ...extra });
  const recent = (i) => line(`recent${i}`, `Talked about this week ${i}`, { at: ago(40 + i), lastAt: ago(1) });
  const needsOf = (rows) => {
    const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', {
      rows,
      ready: { needs: true, others: true, progress: true },
      reading: () => 'Reading',
      names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
      lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
      opened: { needs: true, others: true, progress: false, done: false },
      onToggle: noop,
      narrowed: false,
      none: (key) => `none:${key}`,
      since: '9:40',
      plane: '',
      done: { count: 0, line: '', badge: null, some: false, open: false, onToggle: noop, children: null },
    });
    const card = html.slice(html.indexOf('data-board-list-group="needs"'), html.indexOf('data-ai-tray='));
    const rest = card.indexOf('data-ai-group-rest');
    return { card, above: rest < 0 ? card : card.slice(0, rest) };
  };
  const rowsIn = (part) => (part.match(/data-ai-row=""/g) || []).length;
  const button = (id, count) => new RegExp(`aria-expanded="false" data-ai-group-more="">${message(id, { count })}<`);

  // Only old, seen threads: the heading and its count, no row, and Show 3 older.
  const all = needsOf([old(1), old(2), old(3)]);
  assert.match(all.card, /data-board-card-n="">3</, 'the heading keeps its count');
  assert.equal(rowsIn(all.above), 0, 'no row above the fold');
  assert.equal(rowsIn(all.card), 3, 'all three are in the fold');
  assert.match(all.card, button('messages:ai.work.showOlder', 3));
  assert.doesNotMatch(all.card, /Show 3 more/);

  // The thread open beside the list is never folded away, settled or not
  // (../../ai/model.ts groupRows lifts the lit row): it stands alone above
  // Show 2 older, as a lit row past the fold did before.
  const lit = needsOf([old(1), old(2, { lit: true }), old(3)]);
  assert.equal(rowsIn(lit.above), 1);
  assert.match(lit.above, /aria-current="true"[\s\S]*Old and seen 2/);
  assert.match(lit.card, button('messages:ai.work.showOlder', 2));

  // Past its usual six before any settled row: the fold hides one that is
  // not settled too, and says more.
  const many = needsOf([1, 2, 3, 4, 5, 6, 7].map(recent).concat([old(1), old(2)]));
  assert.equal(rowsIn(many.above), 6);
  assert.match(many.card, button('messages:ai.work.showMore', 3));

  // One hidden row: the singular.
  assert.equal(message('messages:ai.work.showOlder', { count: 1 }), 'Show 1 older');
});

test('the tray docks at the foot of what scrolls the list, clear of a phone\'s tab bar, and asks no width of its own', () => {
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('/* ── THE TRAY (11 Dec 2026)'), css.indexOf('/* ── THE CHAT\'S SIDE: SMALL CARDS ON WHITE'));
  assert.match(block, /\.dev-ws\[data-ws-view="list"\] :is\(#ai-board-list, #dev-board-list\) \.ai-tray \{\s*position: sticky; bottom: 0;/);
  // From 768px, where the document scrolls (a tablet's browser), it sticks
  // over the viewport's foot by the strip, or by the card's foot gap where
  // the strip is deeper (AT THE PANEL'S FOOT, DOWN TO THE FOOT).
  assert.match(block, /html\[data-browser-scroller="dev-forum-scroll"\] \.dev-ws\[data-ws-view="list"\] #dev-board-list \.ai-tray \{\s*bottom: min\(var\(--platform-foot, 0px\), var\(--ws-card-gap-foot\)\);\s*\}/);
  assert.equal((block.match(/@media/g) || []).length, 4, 'only the card from 768px (its column, and its corner), a phone (where only the rows scroll) and reduced motion ask the window anything');
  assert.match(block, /@media \(min-width: 768px\) \{[\s\S]*border-end-start-radius: 8px;/, 'the card\'s corner under the tray');
  // FLUSH AT THE FOOT, AT EVERY SIZE (12 Dec 2026, the owner's iPhone Duo):
  // the card keeps nothing under the tray, and the shut sheet is the 48px
  // bar alone, its bottom edge the panel's foot: nothing kept under it for
  // the home-indicator strip at any width (it kept that strip, 11 Dec).
  const wide = block.slice(block.indexOf('@media (min-width: 768px) {'), block.indexOf('\n}\n', block.indexOf('@media (min-width: 768px) {')));
  assert.match(wide, /#ai-screen#ai-screen:has\(> \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.ai-tray\),\s*html:root body #dev-forum-scroll#dev-forum-scroll:has\(> #dev-body > #dev-workshop > \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.ai-tray\) \{\s*padding-bottom: 0 !important;\s*\}/);
  assert.match(block, /\.ai-tray-sheet \{[^}]*box-sizing: border-box; height: 48px; max-height: 48px;\s*border: 1px solid/, 'shut, the sheet is the bar alone');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /--ai-tray-under/, 'nothing is kept under the bar anywhere');
  // UNDER 768px ONLY THE ROWS SCROLL (11 Dec 2026): the panel held still, the
  // list's own box of rows the one scroller, the tray's slot in the flow at
  // the rows' end and its sheet placed on the list, outside that box.
  const phone = block.slice(block.indexOf('@media (max-width: 767.98px) {'), block.indexOf('\n}\n', block.indexOf('@media (max-width: 767.98px) {')));
  assert.match(phone, /\{\s*display: flex; flex-direction: column; flex: 1 1 0%; min-height: 0;\s*overflow: hidden; overflow: clip; overscroll-behavior: none;\s*\}/, 'the panel is held still');
  assert.match(phone, /#dev-board-list > \.ai-lists \{\s*flex: 1 1 0%; min-height: 0;\s*margin-inline: -8px; padding: 6px 8px 0;\s*overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain;/, 'the rows scroll, their overscroll contained');
  assert.match(phone, /#dev-board-list \{\s*position: relative; padding-block: 0;/, 'the list is what the sheet stands on');
  assert.match(phone, /#dev-board-list \.ai-tray \{\s*position: static; margin: auto 0 0;\s*\}/, 'the slot is in the rows\' flow, not sticky');
  assert.match(phone, /html\[data-side-strip\]:not\(\.un-kb\):not\(\.platform-kb-open\) body #dev-forum-scroll#dev-forum-scroll:not\(\.hidden\):has\(> #dev-body > #dev-workshop > \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\]\) \{\s*padding-bottom: 0 !important;\s*\}/, 'on the folded Duo the panel, and the bar, run to the screen\'s foot');
  assert.doesNotMatch(block, /data-browser-scroller="dev-forum-scroll"\][^{]*\{ margin-block-end: calc\(-16px - var\(--ws-gap/, 'a phone browser no longer pages the List (lib/browser-scroll.ts)');
  assert.doesNotMatch(block, /violet|--accent-tint|--lit-/, 'no accent on the tray');
  // 11 Dec 2026: at the panel's foot at every length of list. Every box from the
  // page's root to the list takes the room left under it, by flex-grow and never
  // a percentage height, and the tray is pushed to the foot of the list.
  assert.match(block, /html:root body > #ai-screen:not\(\.hidden\):has\(> \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.ai-tray\) \{ display: flex; flex-direction: column; \}/, 'All workshop threads is a column');
  assert.match(block, /> \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\]:has\(\.ai-tray\) \{ flex: 1 0 auto; \}/);
  assert.match(block, /\.dev-ws-pane:has\(\.ai-tray\) > \.dev-ws-pane-body \{\s*flex: 1 0 auto;\s*\}/);
  assert.match(block, /\.dev-ws-pane-body > \.dev-ws-board:has\(\.ai-tray\) \{\s*display: flex; flex-direction: column; flex: 1 0 auto;\s*\}/);
  assert.match(block, /> \.ai-lists:has\(> \.ai-tray\) \{\s*display: flex; flex-direction: column; flex: 1 0 auto;\s*\}/, 'the list is a column of its own, not one a utility class makes');
  assert.match(block, /\.ai-tray \{\s*position: sticky; bottom: 0; z-index: 25;\s*flex: none; box-sizing: border-box; height: 60px; padding-block-start: 12px;\s*margin: auto -8px -16px;\s*pointer-events: none;\s*\}/, 'pushed to the foot, with its own air over the bar, which a press passes through');
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ''), /(min-)?height: \d+%/, 'no percentage heights in this chain');
  assert.match(block, /max-height: var\(--ai-tray-room, calc\(/, 'open, as tall as the tray measured it may be');
});

// ── 11 Dec 2026: the tray half opens on the thread beside the list, says its zeros, and moves both ways ──

test('the tray is shut, half or open, worked out from what is asked, never kept (list-tray.tsx trayState)', () => {
  const { trayState } = loadTsx('frontend/src/features/dev-board/list/list-tray.tsx');
  // Nothing asked, no tray row beside the list: shut.
  assert.equal(trayState({ chosen: false, peek: false }), 'shut');
  // A row of the tray beside the list (a Done or In progress thread): half.
  assert.equal(trayState({ chosen: false, peek: true }), 'half');
  // The person's own open, or an address's ask (`?cards=`, the history door), both in the store: open, whatever is beside it.
  assert.equal(trayState({ chosen: true, peek: false }), 'open');
  assert.equal(trayState({ chosen: true, peek: true }), 'open');
  // A search or a filter that finds something only in the tray: open, not kept.
  assert.equal(trayState({ chosen: false, matched: true, peek: false }), 'open');
  assert.equal(trayState({ chosen: false, matched: true, peek: true }), 'open');
  // Half is not a thing the store holds: task-cards.tsx works it out on each render and writes it nowhere.
  const cards = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(cards, /const peekLine = progress\.held\.find\(\(line\) => line\.lit\) \|\| done\.lit \|\| null;\s*const tray = trayState\(\{ chosen: asked, matched: matchOpen, peek: !!peekLine \}\);/);
  assert.doesNotMatch(cards, /litInTray|setTray\(true\)/, 'the old rule that opened it for the row beside the list, and saved it open, is gone');
});

test('the shared cards, rendered: a tray row beside the list half opens the tray, that row alone under the bar', () => {
  const noop = () => {};
  const line = (key, task, title, extra = {}) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'own words', tooltip: title, why: null, owe: false, open: noop, task, end: { kind: 'state', text: 'own words' }, pic: null, ...extra });
  const props = (opened, lit) => ({
    rows: [
      line('ask', { stage: 'notStarted', asks: 'vote' }, 'Needs your vote'),
      line('run', { stage: 'checking' }, 'Being checked', { lit: lit === 'run' }),
      line('more', { stage: 'building' }, 'Being built'),
    ],
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened,
    onToggle: noop,
    narrowed: false,
    none: (key) => `none:${key}`,
    plane: '',
    done: {
      count: 0, line: 'none this week', badge: null, some: false, open: !!opened.done, onToggle: noop, children: null,
      lit: lit === 'done' ? line('shipped', { stage: 'done' }, 'Went live', { lit: true }) : null,
    },
  });
  const render = (opened, lit) => {
    const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props(opened, lit));
    return html.slice(html.indexOf('data-ai-tray='));
  };
  const shut = { needs: true, others: false, progress: false, done: false };
  // An In progress row beside the list: half, its row under the bar, lit, and nothing else.
  const half = render(shut, 'run');
  assert.match(half, /^data-ai-tray="half"/);
  assert.match(half, /<button type="button" class="ai-tray-toggle" aria-expanded="false" data-ai-tray-toggle="">/, 'still the one button, not expanded, no id');
  const peek = half.slice(half.indexOf('data-ai-tray-peek'), half.indexOf('data-ai-tray-body'));
  assert.equal((peek.match(/data-ai-row=""/g) || []).length, 1, 'one row under the bar');
  assert.match(peek, /data-ai-lit=""[^>]*aria-current="true"[\s\S]*Being checked/, 'the thread open beside the list, lit as the list draws it');
  assert.doesNotMatch(peek, /Being built|board-card-head/, 'and nothing else of the tray');
  assert.match(half, /hidden="" data-ai-tray-body=""/, 'the sections stay in the page, hidden');
  // A Done row beside the list: half too, Done's own row.
  assert.match(render(shut, 'done'), /^data-ai-tray="half"[\s\S]*data-ai-tray-peek=""[\s\S]*Went live/);
  // No tray row beside the list: the plain bar.
  const plain = render(shut, null);
  assert.match(plain, /^data-ai-tray="shut"/);
  assert.doesNotMatch(plain, /data-ai-tray-peek/);
  // Opened by the person: open, the row in its section and not under the bar.
  const open = render({ ...shut, progress: true }, 'run');
  assert.match(open, /^data-ai-tray="open"/);
  assert.doesNotMatch(open, /data-ai-tray-peek/);
  assert.match(open, /data-ai-sheet="progress" data-board-card="open"[\s\S]*data-ai-lit=""/);
  // A ZERO IS SAID ON THE BAR: nothing done is "Done 0", with nothing after it.
  assert.match(plain, /data-ai-tray-part="done"><span class="ai-tray-name">Done<\/span><span class="ai-tray-n" data-ai-tray-count="">0<\/span><\/span>/);
  // Still being read: the name alone.
  const reading = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', { ...props(shut, null), ready: { needs: false, others: false, progress: false }, done: { ...props(shut, null).done, count: null } });
  const bar = reading.slice(reading.indexOf('data-ai-tray='));
  assert.match(bar, /data-ai-tray-part="progress">(?:<span[^>]*data-ai-tray-running=""><\/span>)?<span class="ai-tray-name">In progress<\/span><\/span>/, 'no number while it is read');
  assert.match(bar, /data-ai-tray-part="done"><span class="ai-tray-name">Done<\/span><\/span>/);
});

test('the close chip: the thread open beside the list, under the shut bar, closes from its own row, as its header\'s × does (17 Dec 2026)', () => {
  const noop = () => {};
  const line = (key, task, title, extra = {}) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title, right: 'own words', tooltip: title, why: null, owe: false, open: noop, task, end: { kind: 'state', text: 'own words' }, pic: null, ...extra });
  const props = (opened, lit, closeLit) => ({
    rows: [
      line('run', { stage: 'checking' }, 'Being checked', { lit: lit === 'run' }),
      line('more', { stage: 'building' }, 'Being built'),
    ],
    ready: { needs: true, others: true, progress: true },
    reading: () => 'Reading',
    names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
    lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
    opened,
    onToggle: noop,
    narrowed: false,
    none: (key) => `none:${key}`,
    plane: '',
    closeLit,
    done: {
      count: 0, line: 'none this week', badge: null, some: false, open: !!opened.done, onToggle: noop, children: null,
      lit: lit === 'done' ? line('shipped', { stage: 'done' }, 'Went live', { lit: true }) : null,
    },
  });
  const render = (...args) => {
    const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props(...args));
    return html.slice(html.indexOf('data-ai-tray='));
  };
  const shut = { needs: true, others: false, progress: false, done: false };
  const chip = (title) => new RegExp(`data-ai-row-close-room=""><button type="button" aria-label="${message('messages:ai.row.closeLabel', { title })}" title="${message('core:common.close')}" data-ai-row-close="" class="ai-row-close [^"]*"><span class="ai-row-close-disc" aria-hidden="true"><svg`);
  // Half: the row under the bar ends in the chip, named for its thread.
  const half = render(shut, 'run', noop);
  const peek = half.slice(half.indexOf('data-ai-tray-peek'), half.indexOf('data-ai-tray-body'));
  assert.match(peek, chip('Being checked'));
  assert.equal((half.match(/data-ai-row-close=""/g) || []).length, 1, 'the row under the bar alone: the hidden sections draw no rows while shut');
  // Done's row beside the list has one too.
  assert.match(render(shut, 'done', noop), chip('Went live'));
  // Open: the lit row in its section keeps it, which the tray folds (app.css THE CLOSE CHIP).
  const open = render({ ...shut, progress: true }, 'run', noop);
  assert.match(open, /data-ai-sheet="progress" data-board-card="open"[\s\S]*data-ai-lit=""[\s\S]*data-ai-row-close=""/);
  assert.equal((open.match(/data-ai-row-close=""/g) || []).length, 1, 'only the lit row');
  // The tray gives it to every row inside it, so Done's rows (the adapter's own) have it too; the list above it has none.
  const tc = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(tc, /<TrayClose\.Provider value=\{closeLit\}>\s*<ListTray\b[\s\S]*<\/ListTray>\s*<\/TrayClose\.Provider>/);
  assert.equal((tc.match(/TrayClose\.Provider/g) || []).length, 2, 'around the tray alone');
  // Nothing to close: no chip. Nothing beside the list, or a list that cannot close it.
  assert.doesNotMatch(render(shut, null, noop), /data-ai-row-close/);
  assert.doesNotMatch(render(shut, 'run', null), /data-ai-row-close/);
  // One button, the primitive, at the row's end; a row lit whole, as with Dismiss.
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /const whole = !!line\.lit && \([^)]*!!close\);/);
  assert.match(lists, /const trayClose = useContext\(TrayClose\);\s*const close = line\.lit \? trayClose : null;/, 'the lit row alone');
  assert.match(lists, /<Button\s+type="button"\s+variant="unstyled"\s+size="none"\s+ink="none"\s+className=\{ROW_CLOSE\}\s+onClick=\{close\}/);
  assert.match(lists, /const ROW_CLOSE = `ai-row-close [^`]*text-\[color:var\(--lit-ink\)\]/, 'the lit row\'s own ink');
  // Wired to what the thread's own × does: the column in the bot tab, the item beside the Workshop's list.
  assert.match(read('frontend/src/features/ai/index.tsx'), /onCloseLit=\{closeColumn\}/);
  assert.match(read('frontend/src/features/dev-board/workshop/workshop.tsx'), /<BoardList\b[\s\S]*?\n\s*closeOpen=\{closeSide\}/);
  assert.match(read('frontend/src/features/dev-board/list/board-list.tsx'), /closeLit=\{chatRoot == null && openKey && closeOpen \? closeOpen : null\}/, 'an item beside the list, never a private thread\'s chat');
  // The open tray folds it as the row slides into the list, and unfolds it on the way back.
  const tray = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(tray, /if \(off != null\) foldChip\(0, 1\);/);
  assert.match(tray, /if \(off != null\) foldChip\(1, 0\);/);
  assert.match(tray, /chipMotion\.current\?\.cancel\(\);[\s\S]*chipMotion\.current\?\.cancel\(\);/, 'stopped with the rest of the motion, and on unmount');
  const css = read('public/css/app.css');
  assert.match(css, /\.ai-tray-body \.ai-row-close-room \{ width: 0; overflow: hidden; visibility: hidden; \}/, 'folded in the open tray');
  assert.match(css, /\.ai-tray \.ai-row-close-disc \{[^}]*width: 26px; height: 26px; border-radius: 9999px;\s*background: color-mix\(in srgb, currentColor 14%, transparent\);/);
});

test('a zero is said on the bar, and the sections\' own heads in the tray say theirs (list-tray.tsx, list-card.tsx)', () => {
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /A ZERO IS SAID ON THE BAR \(11 Dec 2026\)/, 'the exception to "a zero says nothing" is written down where it is made');
  assert.match(src, /\{count != null \? <span className="ai-tray-n" data-ai-tray-count="">\{count\}<\/span> : null\}/, 'a number whenever it is read, zero included');
  assert.match(src, /\{count \? \(part\.extra \? <span className="ai-tray-extra"/, 'no "0 new", no "0 today"');
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /data-board-card-n="">\{loading \? '' : count\}<\/span>/, 'a section\'s head draws its 0 too');
});

test('the tray moves both ways, on one curve, never on a load, never under reduced motion (list-tray.tsx IT MOVES BOTH WAYS)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/list-tray.tsx');
  // 17 Dec 2026 (NOTHING JUMPS AS IT MOVES): 300ms, easing in and out, played forward both ways from where it is.
  assert.equal(m.TRAY_MOTION_MS, 300);
  assert.equal(m.TRAY_EASE, 'cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(m.TRAY_FADE_MS, 180, 'the rows\' fade is quicker than the sheet');
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /\[\{ height: `\$\{from\}px` \}, \{ height: `\$\{to\}px` \}\],\s*\{ duration: TRAY_MOTION_MS, easing: TRAY_EASE, fill: 'forwards' \}/, 'from where it is to where it goes, forward both ways');
  assert.match(src, /bodyRef\.current\?\.style\.setProperty\('overflow-y', 'hidden'\);/, 'the rows do not scroll while it moves, so no scroll bar comes and goes');
  // Which way it moves: shut, half, open, open with Done unfolded.
  assert.deepEqual(['shut', 'half', 'open'].map((state) => m.trayRank(state, false)), [0, 1, 2]);
  assert.equal(m.trayRank('open', true), 3);
  assert.equal(m.trayRank('half', true), 1, 'Done unfolds only in the open tray');
  // THE ROW SLIDES: dragged up from half open, the rows' shift goes from the whole offset to none at the first stop.
  assert.equal(m.slideAt(100, 100, 300, 120), -120);
  assert.equal(m.slideAt(200, 100, 300, 120), -60);
  assert.equal(m.slideAt(300, 100, 300, 120), 0);
  assert.equal(m.slideAt(500, 100, 300, 120), 0, 'past the first stop, in place');
  assert.equal(m.slideAt(200, 100, 300, 0), 0, 'no row to slide: nothing shifts');
  assert.match(src, /const still = !armed\.current \|\| reducedMotion\(\) \|\| typeof sheet\.animate !== 'function';/, 'still before the person has done anything, and under reduced motion');
  assert.match(src, /window\.addEventListener\('pointerdown', arm, \{ capture: true, once: true \}\);/);
  assert.match(src, /hidden=\{!open\}/, 'the sections stay drawn while the sheet goes down, and are hidden once it is');
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('/* ── THE TRAY (11 Dec 2026)'), css.indexOf('/* ── THE CHAT\'S SIDE: SMALL CARDS ON WHITE'));
  assert.match(block, /\.ai-tray\[data-ai-tray-row-room\] \{ height: calc\(60px \+ var\(--ai-tray-peek, 52px\)\); \}/, 'half: the slot grows by its row, which covers nothing of the list, and keeps it while the tray opens and shuts');
  assert.match(read('frontend/src/features/dev-board/list/list-tray.tsx'), /data-ai-tray-row-room=\{peek \|\| drawn === 'half' \? '' : undefined\}/);
  // The colours follow what is asked, and fade over the motion, not before the person has done anything.
  assert.match(block, /\.ai-tray\[data-ai-tray-to="open"\] \.ai-tray-sheet \{\s*border-color: var\(--ws-tray-line\);\s*background: var\(--ws-tray-open\);/);
  assert.match(block, /\.ai-tray\[data-ai-tray-armed\] \.ai-tray-sheet \{ transition: background-color 300ms ease, border-color 300ms ease; \}/);
  assert.match(block, /\.ai-tray\[data-ai-tray="half"\] \.ai-tray-sheet \{ height: auto; max-height: none; \}/);
  assert.match(block, /\.ai-tray-body :is\(\.board-card-fold, \.board-card-fold-in\) \{ transition: none; \}/, 'the sheet is what moves; its sections do not unfold as well');
});

test('an open tray fits what it holds, up to the room under the list\'s head (list-tray.tsx trayCap, THE TRAY FITS WHAT IT HOLDS)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/list-tray.tsx');
  // A desktop panel from 55 to 888 with its head ending at 251: the room under the head (until 17 Dec 2026, half the panel).
  assert.equal(m.trayCap(888, 55, 251), 888 - 251 - m.TRAY_AIR);
  // A short one, the head ending at 251 and the foot at 377: the room under the head, less its air.
  assert.equal(m.trayCap(377, 55, 251), 377 - 251 - m.TRAY_AIR);
  // A head scrolled away (above the panel's top) gives the panel's own top.
  assert.equal(m.trayCap(640, 48, -20), 640 - 48 - m.TRAY_AIR);
  // Never less than the bar itself, so its chevron is always there to shut it.
  assert.equal(m.trayCap(300, 55, 290), m.TRAY_BAR);
  assert.equal(m.trayCap(NaN, 0, 0), null);
  assert.equal(m.trayCap(10, 20, null), null);
  // A kept share of the room (DRAG THE BAR): that share of the room under the head, held between the smallest open tray and the room.
  const room = 888 - 251 - m.TRAY_AIR;
  assert.equal(m.trayRoom(888, 55, 251), room);
  assert.equal(m.trayCap(888, 55, 251, 1), room, 'all of it: up to just under the head');
  assert.equal(m.trayCap(888, 55, 251, 0.5), Math.round(room / 2));
  assert.equal(m.trayCap(888, 55, 251, 0.01), m.TRAY_OPEN_MIN, 'never so short that it would have shut');
  assert.equal(m.trayCap(888, 55, 251, null), room, 'nothing kept: the room, and the sheet as tall as what it holds within it');
  assert.equal(m.trayCap(377, 55, 251, 0.9), Math.round((377 - 251 - m.TRAY_AIR) * 0.9), 'a share of a short room is short');
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /useIsomorphicLayoutEffect\(\(\) => \{\s*const tray = trayRef\.current;\s*if \(!open \|\| !tray\) return undefined;/, 'measured while open, before it is painted');
  assert.match(src, /tray\.style\.setProperty\('--ai-tray-room', `\$\{cap\}px`\)/);
  assert.match(src, /cap: trayCap\(foot, top, headFoot, readTrayShare\(\)\)/, 'measured with the kept share, on open and on every resize');
});

// ── 12 Dec 2026: the open bar is a handle (list-tray.tsx DRAG THE BAR) ──

test('the open tray\'s bar drags it taller or shorter, between the bar and the room under the head (list-tray.tsx DRAG THE BAR)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.equal(m.TRAY_PRESS_SLOP, 6);
  assert.equal(m.TRAY_OPEN_MIN, m.TRAY_BAR + m.TRAY_SHUT_SLACK);
  // Under the slop it is a press (it shuts the tray); past it, a drag.
  assert.equal(m.pastPress(0, 0), false);
  assert.equal(m.pastPress(3, 4), false);
  assert.equal(m.pastPress(0, -6), true);
  assert.equal(m.pastPress(5, 5), true);
  // The sheet follows the pointer: up grows it, down shrinks it, between the bar and the room.
  assert.equal(m.dragHeight(300, -100, 500), 400);
  assert.equal(m.dragHeight(300, 100, 500), 200);
  assert.equal(m.dragHeight(300, -400, 500), 500, 'no higher than the room under the head');
  assert.equal(m.dragHeight(300, 400, 500), m.TRAY_BAR, 'no lower than the bar');
  assert.equal(m.dragHeight(300, 0, 20), m.TRAY_BAR, 'a room shorter than the bar is the bar');
  // Let go under the bar and the slack, it shuts; else it keeps that height.
  assert.equal(m.dragRelease(m.TRAY_BAR), 'shut');
  assert.equal(m.dragRelease(m.TRAY_OPEN_MIN - 1), 'shut');
  assert.equal(m.dragRelease(m.TRAY_OPEN_MIN), 'keep');
  assert.equal(m.dragRelease(400), 'keep');
  // Kept as a share of the room, and a share back to a height, held between the smallest open tray and the room.
  assert.equal(m.trayShareOf(250, 500), 0.5);
  assert.equal(m.trayShareOf(900, 500), 1);
  assert.equal(m.trayShareOf(250, 0), null);
  assert.equal(m.shareHeight(0.5, 500), 250);
  assert.equal(m.shareHeight(0.5, 1000), 500, 'a taller window keeps the share, not the height');
  assert.equal(m.shareHeight(0.05, 500), m.TRAY_OPEN_MIN);
  assert.equal(m.shareHeight(1, 60), 60, 'never taller than the room');
  // Arrow Up and Arrow Down: TRAY_KEY_STEP a step, between the smallest open tray and the room.
  assert.equal(m.stepHeight(200, 1, 500), 200 + m.TRAY_KEY_STEP);
  assert.equal(m.stepHeight(200, -1, 500), 200 - m.TRAY_KEY_STEP);
  assert.equal(m.stepHeight(480, 1, 500), 500);
  assert.equal(m.stepHeight(90, -1, 500), m.TRAY_OPEN_MIN, 'a key never shuts it');
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /DRAG THE BAR \(12 Dec 2026/, 'written down where it is made');
  assert.match(src, /e\.currentTarget\.setPointerCapture\(e\.pointerId\)/, 'the bar takes the pointer');
  assert.match(src, /if \(lock && !lock\.claim\(drag\.seq, TRAY_GESTURE\)\)/, 'and the kit\'s gesture lock, so the page\'s pull and a row\'s swipe back off the finger');
  assert.match(src, /if \(Date\.now\(\) < swallowUntil\.current\) \{ swallowUntil\.current = 0; return; \}/, 'a drag never presses as well');
  assert.match(src, /if \(cancelled \? drag\.opens : dragRelease\(drag\.height\) === 'shut'\) \{[\s\S]*?carry\.current = drag\.height;\s*onToggle\(false\);/, 'let go low, it shuts as a press does, down from where it was let go');
  assert.match(src, /if \(e\.key !== 'ArrowUp' && e\.key !== 'ArrowDown'\) return;/);
  assert.match(src, /const handle = asked && open;/, 'resized only while it is open');
  // A DRAG UP FROM THE SHUT BAR OPENS IT: opened and drawn open before the sheet grows, so no frame shows an empty sheet.
  assert.match(src, /A DRAG UP FROM THE SHUT BAR OPENS IT \(12 Dec 2026/);
  assert.match(src, /opens: !handle,/, 'shut or half open, a drag may open it');
  assert.match(src, /if \(drag\.opens && dy >= 0\) \{ drag\.idle = true; return; \}/, 'down the shut bar: nothing');
  assert.match(src, /if \(drag\.opens\) \{[\s\S]*?flushSync\(\(\) => \{\s*onToggle\(true\);\s*setDrawn\('open'\);\s*if \(unfold\) \{ onFull\?\.\(true\); setDrawnFull\(true\); \}\s*\}\);/, 'opened and drawn open in one synchronous render, Done unfolded with it (TWO STOPS)');
  assert.match(src, /if \(drag\.idle\) \{ swallowUntil\.current = Date\.now\(\) \+ CLICK_AFTER_DRAG_MS; return; \}/, 'and not the press it began as');
  assert.match(src, /if \(barDrag\.current\?\.height != null\) \{\s*if \(state === 'open' && drawn !== 'open'\) setDrawn\('open'\);\s*if \(fullAsked && !drawnFull\) setDrawnFull\(true\);\s*return;\s*\}/, 'a drag has the sheet: the tray\'s own motion stands aside');
  // TWO STOPS: a drag draws everything, and let go near the first stop it lands there, Done folded; a key does the same.
  assert.equal(m.TRAY_STOP_SLACK, 40);
  assert.match(src, /const unfold = !!onFull && !fullAsked;/, 'Done unfolds as a drag starts');
  assert.match(src, /if \(onFull && drag\.stop != null && \(cancelled \? drag\.unfolded : Math\.abs\(drag\.height - drag\.stop\) < TRAY_STOP_SLACK\)\) \{[\s\S]*?onFull\(false\);\s*return;\s*\}/);
  assert.match(src, /if \(up && !fullAsked && from >= stop - 1\) \{ onFull\(true\); return; \}/, 'Arrow Up at the first stop unfolds Done');
  assert.match(src, /\(was\.state === 'open' && state !== 'open'\) \|\| \(was\.full && !fullAsked\)\)\) \{\s*forgetTrayShare\(\);/, 'a height dragged to holds until Done folds or the tray shuts');
  assert.match(src, /if \(cancelled \? drag\.opens : dragRelease\(drag\.height\) === 'shut'\) \{/, 'a drag that opened it and is taken away puts it back shut');
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('/* ── THE TRAY (11 Dec 2026)'), css.indexOf('/* ── THE CHAT\'S SIDE: SMALL CARDS ON WHITE'));
  assert.match(block, /\.ai-tray-toggle \{ -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: none; \}/, 'a finger on the bar pans nothing, open or shut');
  assert.match(block, /\.ai-tray\[data-ai-tray="open"\]\[data-ai-tray-to="open"\] \.ai-tray-toggle::before \{\s*content: ''; position: absolute; top: 5px; inset-inline: 0; width: 36px; height: 4px; margin-inline: auto;/, 'a grip on its top edge, open only');
  assert.equal((block.match(/\.ai-tray-toggle::before/g) || []).length, 1, 'not drawn shut: the open bar\'s is the only one');
  assert.match(block, /\.ai-tray\[data-ai-tray-drag\] \.ai-tray-toggle:active \{ transform: none; \}/, 'a dragged bar does not shrink as if pressed');
});

test('the open tray\'s height is kept in this browser as a share of its room (open-cards.ts keepTrayShare)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/open-cards.ts');
  assert.equal(m.storedTrayShare(null), null, 'nothing kept: the default');
  assert.equal(m.storedTrayShare(''), null);
  assert.equal(m.storedTrayShare('0.5'), 0.5);
  assert.equal(m.storedTrayShare('1'), 1);
  assert.equal(m.storedTrayShare('0'), null);
  assert.equal(m.storedTrayShare('1.5'), null, 'more than the room is nothing readable');
  assert.equal(m.storedTrayShare('tall'), null);
  assert.equal(m.savedTrayShare(0.123456), '0.123');
  assert.equal(m.savedTrayShare(2), '1');
  assert.equal(m.storedTrayShare(m.savedTrayShare(0.4)), 0.4, 'a share read back is the share kept');
  const src = read('frontend/src/features/dev-board/list/open-cards.ts');
  assert.match(src, /const TRAY_KEY = 'workshopTrayShare';/);
  assert.match(src, /HOW TALL THE OPEN TRAY IS, KEPT \(12 Dec 2026/);
  // 17 Dec 2026 (THE TRAY FITS WHAT IT HOLDS): forgotten when Done folds or the tray shuts.
  assert.match(src, /export function forgetTrayShare\(\): void \{\s*if \(trayShare === null\) return;\s*trayShare = null;\s*try \{ window\.localStorage\.removeItem\(TRAY_KEY\); \}/);
});

test('?scrolldiag=1 is a developer\'s readout, off unless asked, and never in a first render (scroll-diag.tsx)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/scroll-diag.tsx');
  assert.equal(m.diagAsked('', ''), null, 'nothing asked');
  assert.equal(m.diagAsked('?scrolldiag=1', '#workshop'), true);
  assert.equal(m.diagAsked('', '#app/alpha/workshop?scrolldiag=1'), true, 'in the fragment\'s own query too');
  assert.equal(m.diagAsked('?scrolldiag=0', ''), false, 'and switched off the same way');
  assert.equal(m.diagAsked('?demo=1', '#workshop'), null);
  assert.equal(m.diagAsked('?scrolldiag=yes', ''), null);
  const html = renderComponent('frontend/src/features/dev-board/list/list-tray.tsx', 'ListTray', {
    state: 'open', onToggle: () => {}, progress: { name: 'In progress', count: 1 }, done: { name: 'Done', count: 2 }, children: null,
  });
  assert.doesNotMatch(html, /data-scroll-diag/, 'the tray draws nothing of it in its first render');
  const src = read('frontend/src/features/dev-board/list/scroll-diag.tsx');
  assert.match(src, /useEffect\(\(\) => \{\s*if \(!diagOn\(\)\) return undefined;/, 'asked once, after it mounts; nothing runs while it is off');
  assert.match(src, /createPortal\(<Readout \/>, document\.body\)/, 'drawn outside the list');
  assert.match(src, /pointerEvents: 'none'/, 'and it takes no pointer');
});

// ── NEEDS YOU'S ROWS WHILE THEY ARE READ (26 Dec 2026) ─────────────────────
// Since PR 7304 (30 Nov 2026) a section still being read was its head alone.
// Needs you opens by itself, so while it is read it draws rows now
// (dev-board/list/needs-wait.tsx), as many as this device last drew for this
// account and list (needs-rows.ts), and Waiting on someone stands where it
// will be. A section that holds nothing, that the person folded, or that is
// not Needs you is its head alone, as before. The whole of it in a browser,
// from the first paint to the rows: tests/ai-cold-entry-browser.test.js.

const ROWS = 'frontend/src/features/dev-board/list/needs-rows.ts';
const waitLine = (key, extra = {}) => ({ key, kind: 'x', app: null, glyph: 'code', number: 1, title: key, right: '', tooltip: key, why: null, owe: true, open() {}, task: { stage: 'approval', asks: 'vote' }, end: { kind: 'act', text: 'Vote' }, pic: null, ref: 'R#1', ...extra });

test('Needs you, while it is read, is its rows\' placeholder; folded, searched, read or with nothing to say how many, it is its head alone', () => {
  const noop = () => {};
  const render = (props) => {
    const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', {
      rows: [],
      ready: { needs: false, others: false, progress: false },
      reading: (key) => `Reading ${key}`,
      names: { needs: 'Needs you', others: 'Waiting on someone', progress: 'In progress', done: 'Done' },
      lists: { needs: 'work', others: 'others', progress: 'busy', done: 'done' },
      opened: { needs: true, others: true, progress: true, done: false },
      onToggle: noop,
      narrowed: false,
      waits: { list: 'all' },
      none: (key) => `none:${key}`,
      plane: '',
      done: { count: null, line: 'Reading done', some: false, open: false, onToggle: noop, children: null },
      ...props,
    });
    const at = (key) => html.indexOf(`data-board-list-group="${key}"`);
    return { html, needs: html.slice(at('needs'), at('others') > 0 ? at('others') : at('progress')) };
  };
  const reading = render({});
  // One element for all of them, said once to a screen reader. The first
  // render is the prerender's: it has no numbers, so app.css gives it no height.
  assert.match(reading.needs, /<div class="board-card-fold" data-fold="open" data-wait=""><div class="board-card-fold-in"><div class="pt-1"><div class="sr-only" role="status">Reading needs<\/div><div class="needs-wait animate-none [^"]*" aria-hidden="true" data-needs-wait=""><\/div><\/div><\/div><\/div>/);
  assert.equal((reading.html.match(/data-needs-wait/g) || []).length, 1, 'Needs you\'s alone: every other section being read is its head');
  assert.match(reading.html, /data-ai-sheet="needs" data-board-card="shut"/, 'there is nothing to open or fold yet');
  assert.doesNotMatch(reading.needs, /data-board-card-toggle/);
  for (const [why, props] of [
    ['folded by the person', { opened: { needs: false, others: false, progress: false, done: false } }],
    ['narrowed by a search or a filter', { narrowed: true }],
    ['nobody signed in', { waits: { list: null } }],
    ['a list that keeps no number', { waits: undefined }],
    ['read, and empty', { ready: { needs: true, others: true, progress: true } }],
    ['read', { ready: { needs: true, others: true, progress: true }, rows: [waitLine('a')] }],
    // A list that could not be read says so, with Try again: no rows are coming.
    ['a read that failed', { ready: { needs: true, others: true, progress: true }, failed: 'unreachable', onRetry: noop }],
  ]) {
    const got = render(props);
    assert.doesNotMatch(got.html, /data-needs-wait|data-wait=/, `${why}: no placeholder`);
    if (why === 'a read that failed') assert.match(got.html, /data-ai-failed="unreachable"[\s\S]*?data-ai-retry=""/);
  }
});

test('the number kept is what Needs you rests at: its first rows and the unread ones, each two or three lines tall', () => {
  const m = loadTsx(ROWS);
  const plain = (n, extra) => Array.from({ length: n }, (_, i) => waitLine(`k${i}`, extra));
  const rest = (...args) => ({ ...m.restRows(...args) });
  assert.deepEqual(rest([], 6), { two: 0, three: 0, more: false });
  assert.deepEqual(rest(plain(4), 6), { two: 4, three: 0, more: false });
  assert.deepEqual(rest(plain(9), 6), { two: 6, three: 0, more: true }, 'the rest is under Show more');
  // Unread stays above the fold on the next visit too; new since the last visit, moved while the page was up and open beside the list do not.
  const past = (extra) => [...plain(6), waitLine('past', extra), waitLine('last')];
  assert.deepEqual(rest(past({ fresh: true }), 6), { two: 7, three: 0, more: true });
  for (const extra of [{ isNew: true }, { moved: true }, { lit: true }]) assert.deepEqual(rest(past(extra), 6), { two: 6, three: 0, more: true }, JSON.stringify(extra));
  // Every row settled folds at none: Show more alone.
  assert.deepEqual(rest(plain(3), 0), { two: 0, three: 0, more: true });
  assert.deepEqual(rest(plain(2), 6, true), { two: 2, three: 0, more: true }, 'a Show more that reads further');
  // As tall as the row is drawn (ai/lists.tsx RowButton, one rule: ai/lines.ts).
  const { rowLines } = loadTsx('frontend/src/features/ai/lines.ts');
  assert.equal(rowLines({ kind: 'x', project: 'Garden', ref: 'R#1' }), 3, 'its project\'s name, its title, its number');
  assert.equal(rowLines({ kind: 'x', project: '', ref: 'R#1' }), 2, 'one project\'s list names no project');
  assert.equal(rowLines({ kind: 'x', project: 'Garden', ref: '' }), 2, 'the name and the title');
  assert.equal(rowLines({ kind: 'private', project: 'Only you', ref: '', sub: 'You · today' }), 2, 'a private thread in no project');
  assert.equal(rowLines({ kind: 'private', project: 'Garden', ref: 'Only you', sub: 'You · today' }), 3);
  assert.match(read('frontend/src/features/ai/lists.tsx'), /const named = namesProject\(line\);/, 'the row itself draws by it');
  assert.deepEqual(rest([waitLine('a', { project: 'Garden' }), waitLine('b')], 6), { two: 1, three: 1, more: false });
});

test('the numbers are one account\'s, a sign-out removes them, and app.js draws a cold load by the same ones', () => {
  const m = loadTsx(ROWS);
  const A = 'a'.repeat(64);
  const B = 'b'.repeat(64);
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
  const had = { window: globalThis.window, document: globalThis.document, location: globalThis.location };
  const as = (scope, search = '') => {
    const cookie = scope ? `usernode_api_scope=${scope}` : '';
    globalThis.document = { cookie };
    globalThis.location = { protocol: 'http:', search };
    globalThis.window = { localStorage, location: globalThis.location };
  };
  const kept = () => JSON.parse(store.get(m.NEEDS_ROWS_KEY) || 'null');

  // app.js's own step, run on the same storage: what it writes on the element.
  const APP = read('public/js/app.js');
  const scopeOf = APP.match(/\n  _sessionCacheScope\(\) \{\n[\s\S]*?\n  \},\n/);
  const step = APP.match(/App\._drawBootNeeds = function _drawBootNeeds\(frag\) \{[\s\S]*?\n\};\n/);
  assert.ok(scopeOf && step, 'app.js draws the rows on a cold load');
  const boot = (scope, frag = 'workshop', search = '') => {
    let style = null;
    const rows = { setAttribute: (name, value) => { assert.equal(name, 'style'); style = value; } };
    const document = { cookie: scope ? `usernode_api_scope=${scope}` : '', querySelector: (sel) => (sel === '#ai-board-list [data-needs-wait]' ? rows : null) };
    new Function('document', 'location', 'localStorage', `const App = {${scopeOf[0]}};\n${step[0]}App._drawBootNeeds(${JSON.stringify(frag)});`)(document, { protocol: 'http:', search }, localStorage);
    if (style == null) return null;
    // Spelled as React spells the element's style, so hydration finds what it renders.
    const said = /^--needs-two:(\d+);--needs-three:(\d+);--needs-more:([01])$/.exec(style);
    assert.ok(said, style);
    return said.slice(1).join(',');
  };
  try {
    as(null);
    m.keepNeedsRows('all', { two: 2, three: 1, more: false });
    assert.equal(kept(), null, 'nobody signed in: nothing kept');
    assert.equal(boot(null), null, 'and nothing drawn');

    as(A);
    assert.equal(boot(A), m.writtenRows(m.UNKNOWN_ROWS), 'nothing kept yet: the same few on both sides');
    m.keepNeedsRows('all', { two: 2, three: 5, more: true });
    m.keepNeedsRows('app:garden', { two: 1, three: 0, more: false });
    assert.deepEqual(kept(), { scope: A, lists: { all: '2,5,1', 'app:garden': '1,0,0' } });
    assert.equal(boot(A), '2,5,1');
    assert.deepEqual({ ...m.readRows('2,5,1') }, { two: 2, three: 5, more: true });
    for (const bad of [null, 3, '2,5', '2,5,2', '-1,0,0', '100,0,0', {}]) assert.equal(m.readRows(bad), null);
    // None waiting on the last visit is a number too.
    m.keepNeedsRows('all', { two: 0, three: 0, more: false });
    assert.equal(boot(A), '0,0,0');
    m.keepNeedsRows('all', { two: 2, three: 5, more: true });

    // Where the page will draw none, neither does the first paint.
    for (const frag of ['workshop?project=garden,shed', 'workshop?kind=vote', 'workshop/waiting', 'workshop/progress', 'workshop/week/2026-12-21', 'workshop/weeks']) assert.equal(boot(A, frag), null, frag);
    for (const frag of ['workshop', 'workshop/thread/12', 'workshop/request/garden/3']) assert.equal(boot(A, frag), '2,5,1', frag);
    assert.equal(boot(A, 'workshop', '?cards=done'), null);
    assert.equal(boot(A, 'workshop', '?cards=done,needs'), '2,5,1');
    const { savedOpen, BOT_TAB_KEY } = loadTsx('frontend/src/features/dev-board/list/open-cards.ts');
    localStorage.setItem(BOT_TAB_KEY, savedOpen({ needs: false, others: false, progress: false, done: false }));
    assert.equal(boot(A), null, 'folded by the person');
    localStorage.removeItem(BOT_TAB_KEY);

    // A demo's made-up rows are kept apart.
    as(A, '?demo=1');
    m.keepNeedsRows('all', { two: 0, three: 9, more: false });
    assert.equal(boot(A, 'workshop', '?demo=1'), '0,9,0');
    assert.equal(boot(A), '2,5,1');

    // ANOTHER ACCOUNT ON THIS DEVICE sees none of it, and its first number replaces it all.
    assert.equal(boot(B), m.writtenRows(m.UNKNOWN_ROWS));
    as(B);
    m.keepNeedsRows('all', { two: 1, three: 0, more: false });
    assert.deepEqual(kept(), { scope: B, lists: { all: '1,0,0' } });

    // One answer does while the same person is signed in, since React asks at
    // every render; somebody else signed in, or a new number, and it is read again.
    let reads = 0;
    const counted = (scope, id) => {
      as(scope);
      globalThis.document = { get cookie() { reads += 1; return `usernode_api_scope=${scope}`; } };
      globalThis.window.App = { user: { id } };
    };
    counted(B, 2);
    assert.equal(m.answer('all'), '1,0,0');
    const once = reads;
    assert.equal(m.answer('all'), '1,0,0');
    assert.equal(reads, once, 'not read again');
    assert.equal(m.answer('app:garden'), 'unknown', 'another list has its own answer');
    m.keepNeedsRows('all', { two: 0, three: 0, more: false });
    assert.equal(m.answer('all'), '0,0,0', 'a new number');
    counted(A, 1);
    assert.equal(m.answer('all'), 'unknown', 'another account: none of it');
    counted(B, 2);

    // The lists drawn longest ago go first.
    for (let i = 0; i < 60; i += 1) m.keepNeedsRows(`app:p${i}`, { two: 1, three: 0, more: false });
    assert.equal(Object.keys(kept().lists).length, 40);
    assert.equal(kept().lists['app:p59'], '1,0,0');
    assert.equal(kept().lists['app:p19'], undefined);
  } finally {
    for (const key of Object.keys(had)) { if (had[key] === undefined) delete globalThis[key]; else globalThis[key] = had[key]; }
  }
  const drop = APP.slice(APP.indexOf('\n  _dropCachedSession('));
  assert.ok(drop.slice(0, drop.indexOf('\n  },\n')).includes(`localStorage.removeItem('${m.NEEDS_ROWS_KEY}')`), 'a sign-out removes them');
});

test('each list says which number is its own, and none while another project\'s rows are still drawn', () => {
  assert.match(read('frontend/src/features/ai/lists.tsx'), /waits=\{\{ list: \[ALL_THREADS, \.\.\.lines\.picked\]\.join\(' '\), prerendered: true \}\}/, 'All workshop threads, and each choice of projects');
  // Its first render is the document's, and no render of its own follows it:
  // the list is in every page's document, so every cold load would draw it twice.
  const rows = read(ROWS);
  assert.doesNotMatch(rows.replace(/\/\*[\s\S]*?\*\//g, ''), /useSyncExternalStore|useState|useLayoutEffect/);
  // The rows change after the project's name does: until they agree nothing is drawn or kept.
  assert.match(read('frontend/src/features/dev-board/list/board-list.tsx'), /waits=\{\{ list: signedIn && v\.slug === slug \? `app:\$\{slug\}\$\{yoursOn \? ' yours' : ''\}` : null, guess: baseNeeds \}\}/);
  const css = read('public/css/app.css');
  // The rows take the placeholder's place: nothing unfolds between them, in either list.
  assert.match(css, /html:root \.dev-ws\[data-ws-view="list"\] :is\(#ai-board-list, #dev-board-list\) \.board-card-fold\[data-wait\],\nhtml:root \.dev-ws\[data-ws-view="list"\] :is\(#ai-board-list, #dev-board-list\) \.board-card-fold\[data-wait\] > \.board-card-fold-in \{ transition: none; \}/);
});
