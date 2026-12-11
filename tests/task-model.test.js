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
//   And the invariant: a row's card, its card's fact and its tag come from
//   the same facts; only being made and almost live keep the list's words;
//   a row with the turning mark is counted as running, never waiting.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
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

test('rules 6 and 7: Needs you new first then newest; In progress what moved since your visit on top; Waiting by what it waits on', () => {
  const row = (key, extra) => ({ key, task: { stage: 'making' }, ...extra });
  const needs = r.orderOf('needs', [
    row('old', { at: '2026-11-20T10:00:00Z' }),
    row('newest', { at: '2026-12-01T10:00:00Z' }),
    row('fresh-old', { at: '2026-11-01T10:00:00Z', isNew: true }),
    row('no-time'),
  ]);
  assert.deepEqual(needs.map((x) => x.key), ['fresh-old', 'newest', 'old', 'no-time']);
  const progress = r.orderOf('progress', [row('a'), row('b', { isNew: true }), row('c')]);
  assert.deepEqual(progress.map((x) => x.key), ['b', 'a', 'c'], 'otherwise the list\'s own order');
  const wait = (key, stage, extra = {}) => ({ key, task: { stage }, ...extra });
  const others = r.orderOf('others', [wait('ns', 'notStarted'), wait('st', 'stalled'), wait('an', 'answer'), wait('ns2', 'notStarted', { isNew: true })]);
  assert.deepEqual(others.map((x) => x.key), ['ns2', 'an', 'st', 'ns']);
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

test('Needs you and Waiting on someone put settled rows last and fold at the first of them, never before three, never after the usual number', () => {
  const rows = (flags) => flags.map((settled, i) => ({ key: String(i), settled }));
  assert.equal(r.foldAt(rows([false, false, false, false, false, false, false, false]), 6), 6, 'nothing settled: the usual number');
  assert.equal(r.foldAt(rows([false, false, false, false, true, true, true, true]), 6), 4, 'at the first settled row');
  assert.equal(r.foldAt(rows([false, true, true, true, true]), 6), 3, 'never before three');
  assert.equal(r.foldAt(rows([true, true, true, true]), 5), 3, 'all of them settled: still three');
  assert.equal(r.foldAt(rows([false, false, false, false, false, false, false, true]), 6), 6, 'never after the usual number');
  assert.equal(r.FOLD_FLOOR, 3);

  const needs = [
    { key: 'old-seen', at: '2026-12-10T00:00:00Z', settled: true },
    { key: 'new', at: '2026-11-01T00:00:00Z', isNew: true },
    { key: 'recent', at: '2026-12-01T00:00:00Z' },
  ];
  assert.deepEqual(r.orderOf('needs', needs).map((x) => x.key), ['new', 'recent', 'old-seen'], 'new first, then newest, settled last');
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
  const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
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
    done: { count: 158, line: 'went live this week', badge: { text: '6 today', state: 'plain' }, some: true, open: false, onToggle: noop, children: null },
  });
  const html = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: false, done: false }));
  const others = html.slice(html.indexOf('data-board-list-group="others"'), html.indexOf('data-ai-tray='));
  const shown = others.slice(0, others.indexOf('data-ai-group-rest'));
  assert.ok(shown.indexOf('Made long ago, talked about yesterday') >= 0 && shown.indexOf('Made long ago') < shown.indexOf('Old and seen 1'), 'recent activity first, above the fold');
  assert.equal((shown.match(/data-ai-row=""/g) || []).length, 3, 'three rows before Show more: the one that moved and two old ones');
  assert.ok(shown.includes('Old and seen 2') && !shown.includes('Old and seen 3'), 'the old ones in their own order');
  assert.match(others, /Show 2 more/, 'the rest fold');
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
  assert.match(openTray, new RegExp(`aria-expanded="true" aria-controls="[^"]+" aria-label="${message('project:boardList.tray.hide')}"`));
  assert.match(openTray, /data-ai-sheet="progress" data-board-card="open"[\s\S]*data-ai-sheet="done" data-board-card="open"/);
  // A first visit has seen nothing: nothing folds early.
  const first = renderComponent('frontend/src/features/dev-board/list/task-cards.tsx', 'TaskCards', props({ needs: true, others: true, progress: false, done: false }, ''));
  assert.doesNotMatch(first.slice(first.indexOf('data-board-list-group="others"'), first.indexOf('data-ai-tray=')), /data-ai-group-rest/, 'five rows, under the usual five');
});

test('the tray docks at the foot of what scrolls the list, clear of a phone\'s tab bar, and asks no width of its own', () => {
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('/* ── THE TRAY (11 Dec 2026)'), css.indexOf('/* ── THE CHAT\'S SIDE: SMALL CARDS ON WHITE'));
  assert.match(block, /\.dev-ws\[data-ws-view="list"\] :is\(#ai-board-list, #dev-board-list\) \.ai-tray \{\s*position: sticky; bottom: 0;/);
  assert.match(block, /html\[data-browser-scroller="dev-forum-scroll"\] \.dev-ws\[data-ws-view="list"\] #dev-board-list \.ai-tray \{ bottom: var\(--platform-foot, 0px\); \}/);
  assert.equal((block.match(/@media/g) || []).length, 3, 'only the card from 768px, reduced motion and a phone browser\'s page (whose floor stops `--ws-gap` over the tab bar) ask the window anything');
  assert.match(block, /@media \(max-width: 767\.98px\) \{\s*html\[data-browser-scroller="dev-forum-scroll"\] \.dev-ws\[data-ws-view="list"\] #dev-board-list \.ai-tray \{ margin-block-end: calc\(-16px - var\(--ws-gap, 8px\)\); \}\s*\}/, 'on a phone browser\'s page it rests on the tab bar');
  assert.match(block, /@media \(min-width: 768px\) \{[\s\S]*border-end-start-radius: 8px;/, 'the card\'s corner under the tray');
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
  assert.equal(m.TRAY_MOTION_MS, 220);
  assert.equal(m.TRAY_EASE, 'cubic-bezier(0.2, 0, 0, 1)');
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /\{ duration: TRAY_MOTION_MS, easing: TRAY_EASE, direction: grows \? 'normal' : 'reverse', fill: 'forwards' \}/, 'a shut is an open played in reverse');
  assert.match(src, /const still = !armed\.current \|\| reducedMotion\(\) \|\| typeof sheet\.animate !== 'function';/, 'still before the person has done anything, and under reduced motion');
  assert.match(src, /window\.addEventListener\('pointerdown', arm, \{ capture: true, once: true \}\);/);
  assert.match(src, /hidden=\{!open\}/, 'the sections stay drawn while the sheet goes down, and are hidden once it is');
  const css = read('public/css/app.css');
  const block = css.slice(css.indexOf('/* ── THE TRAY (11 Dec 2026)'), css.indexOf('/* ── THE CHAT\'S SIDE: SMALL CARDS ON WHITE'));
  assert.match(block, /\.ai-tray\[data-ai-tray="half"\] \{ height: calc\(60px \+ var\(--ai-tray-peek, 52px\)\); \}/, 'half: the slot grows by its row, which covers nothing of the list');
  assert.match(block, /\.ai-tray\[data-ai-tray="half"\] \.ai-tray-sheet \{ height: auto; max-height: none; \}/);
  assert.match(block, /\.ai-tray-body :is\(\.board-card-fold, \.board-card-fold-in\) \{ transition: none; \}/, 'the sheet is what moves; its sections do not unfold as well');
});

test('an open tray is at most half the panel and never above the list\'s head (list-tray.tsx trayCap)', () => {
  const m = loadTsx('frontend/src/features/dev-board/list/list-tray.tsx');
  // A desktop panel from 55 to 888 with its head ending at 251: half the panel.
  assert.equal(m.trayCap(888, 55, 251), 416);
  // A short one, the head ending at 251 and the foot at 377: the room under the head, less its air.
  assert.equal(m.trayCap(377, 55, 251), 377 - 251 - m.TRAY_AIR);
  // A head scrolled away (above the panel's top) gives the panel's own top.
  assert.equal(m.trayCap(640, 48, -20), Math.floor((640 - 48) / 2));
  // Never less than the bar itself, so its chevron is always there to shut it.
  assert.equal(m.trayCap(300, 55, 290), m.TRAY_BAR);
  assert.equal(m.trayCap(NaN, 0, 0), null);
  assert.equal(m.trayCap(10, 20, null), null);
  const src = read('frontend/src/features/dev-board/list/list-tray.tsx');
  assert.match(src, /useIsomorphicLayoutEffect\(\(\) => \{\s*const tray = trayRef\.current;\s*if \(!open \|\| !tray\) return undefined;/, 'measured while open, before it is painted');
  assert.match(src, /tray\.style\.setProperty\('--ai-tray-room', `\$\{cap\}px`\)/);
});
