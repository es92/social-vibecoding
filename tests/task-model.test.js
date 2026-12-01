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
//   3. In progress's facts: being made, waiting for approval, almost live.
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
//   the same facts; only being made and almost live keep the list's words.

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

test('rule 3: In progress\'s facts: being made, waiting for approval, almost live', () => {
  const rows = [
    { stage: 'making' }, { stage: 'making' }, { stage: 'approval', vote: { yes: 1, need: 2 } },
    { stage: 'almost' }, { stage: 'merging' },
  ];
  for (const row of rows) assert.equal(r.cardOf(row), 'progress');
  assert.deepEqual(r.factsOf('progress', rows).map((f) => message(f.id, f.values)),
    ['2 being made', '1 waiting for approval', '2 almost live']);
  assert.deepEqual(r.factsOf('progress', [{ stage: 'making' }]).map((f) => f.n), [1]);
});

test('rule 4: Not started when nobody began it, Not moving when it began and stalled', () => {
  assert.equal(say(r.tagOf({ stage: 'notStarted' })), 'Not started');
  assert.equal(say(r.tagOf({ stage: 'stalled' })), 'Not moving');
  // 1 Dec 2026: what it waits on is said in its card fact's words, not "Not moving".
  assert.equal(say(r.tagOf({ stage: 'answer', waitsOn: 'jo' })), 'Waiting on @jo');
  assert.equal(say(r.tagOf({ stage: 'answer', waitsOn: 'jo', waitsFor: 'plan' })), message('project:boardList.waits.plan', { who: 'jo' }));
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
  const ws = board.slice(board.indexOf('if (newWorkshop) {'), board.indexOf('// ── Everyone\'s:'));
  for (const [name, src] of [['tab', tab], ['workshop', ws]]) {
    assert.match(src, /<TaskCards\s/, `${name}: the shared cards`);
    assert.doesNotMatch(src, /<ListCard\s+id="(needs|others|progress)"/, `${name}: no card of its own`);
    assert.doesNotMatch(src, /needsTally|waitsOn\(|notMoving\(/, `${name}: no rule of its own`);
  }
  const cards = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(cards, /const placed = placeRows\(rows\.map\(\(line\) => withTag\(line, say\)\)\);/);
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
  assert.match(progress, /1 waiting for approval/);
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
  // 8. The tab's head card pins from 768px on the page's own strip; the Workshop's head scrolls away on a phone.
  assert.match(pins, /@media \(min-width: 768px\) \{\s*html:root #ai-screen \.ai-lists\[data-ai-look="cards"\] > \[data-ai-sheet="head"\] \{[^}]*position: sticky;/);
  assert.match(pins, /\[data-ai-sheet="head"\]::after \{\s*z-index: -2; inset: calc\(-1 \* var\(--ai-head-gap\)\) 0 calc\(-1 \* var\(--list-head-fade\)\);\s*background: var\(--home-wallpaper, var\(--home-ground\)\);/);
  // Below either pinned head the ground fades out rather than stopping on a line.
  assert.match(pins, /html:root \{ --list-head-fade: 20px; \}/);
  assert.equal((pins.match(/mask-image: linear-gradient\(to bottom, #000 calc\(100% - var\(--list-head-fade\)\), transparent\);/g) || []).length, 4, 'the tab\'s and the Workshop\'s, each with its -webkit- twin');
  assert.match(pins, /@media \(max-width: 767\.98px\) \{\s*html:root #dev-workshop \.dev-ws\[data-ws-new\]\[data-ws-tab="all"\]\[data-ws-view="list"\] \.dev-ws-pane-head \{\s*position: relative; top: auto;/);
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
  const ws = board.slice(board.indexOf('if (newWorkshop) {'), board.indexOf('// ── Everyone\'s:'));
  assert.match(ws, /const nothingMatches = !!q && !loading && desk\.settled && found\.settled\s*&& !openRows\.length && !doneLines\.length && !found\.foundLines\.length;/);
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

  // The one row and the peek deck pick by the live mode; neither list picks on its own.
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /function RowTile\([^)]*pic\?: RowPicture \| null[^)]*\)[^{]*\{[\s\S]{0,400}const dark = usePageDark\(\);\s*if \(pic !== undefined\) \{\s*const src = pictureFor\(pic, dark\);/);
  const deck = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(deck, /const dark = usePageDark\(\);[\s\S]{0,400}src: card\.line \? pictureFor\(card\.line\.pic, dark\) : null/);
  assert.doesNotMatch(deck, /src=\{card\.line\.pic\}/);
  assert.match(read('frontend/src/lib/page-theme.ts'), /window\.Theme\?\.onChange\?\./, 'the mode is followed live, not read once');

  // The Workshop's adapter hands the row the same pair: the light row picture,
  // and the dark copy of the same screen where the run took one.
  const { loadAppView } = require('./lib/app-view-vm');
  const AppView = loadAppView();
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
    .map((f) => message(f.id, f.values)), ['2 being made', '1 waiting for approval'], 'never waiting for approval while it is checked');

  const l = loadTsx('frontend/src/features/dev-board/list/model.ts');
  const change = { kind: 'change', noun: 'change', n: 7343, by: 'evan', mine: true, requested: false, category: '', replies: 0, linked: [], closed: [], stage: 'vote', at: 0, ago: '', tags: [], vote: { yes: 0, need: 1, ask: false } };
  const item = (b, end = { kind: 'row' }) => ({ key: 'k', entry: { key: 'k', col: 'inreview', row: { t: 'card', key: 'k', card: {}, brief: b }, thread: 'c:1', ref: null }, line: null, end });
  // Checks running, then passed.
  assert.equal(say(r.tagOf(l.entryTask(item({ ...change, checking: true })))), 'Checking');
  assert.equal(say(r.tagOf(l.entryTask(item(change)))), 'Up for a vote · 0/1', 'once they pass: up for a vote');
  assert.equal(l.entryTask(item({ ...change, checking: true, vote: { yes: 0, need: 1, ask: true } }, { kind: 'vote' })).stage, 'checking', 'no vote is asked while it is checked');

  // The board says so off what it already reads: a spinning checks or preview chip, or a busy stored row (shots).
  const { loadAppView } = require('./lib/app-view-vm');
  const AppView = loadAppView();
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'pending' }, null), true, 'checks running');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'passing' }, { spinner: true }), true, 'shots still being taken');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'passing' }, null), false, 'passed: up for a vote');
  assert.equal(AppView._proposalChecking({ status: 'promoted', check_state: 'failing' }, { spinner: true }), false, 'failed: its Fix it');
  assert.match(read('public/js/app-view.js'), /const checking = !mergeHeld && AppView\._proposalChecking\(it, rowPill\);/);
});

test('rule 17: claimed is not being made: an old claim, an assignee alone or only closed or quiet sessions is not started', () => {
  const { loadAppView } = require('./lib/app-view-vm');
  const AppView = loadAppView();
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
  const { loadAppView } = require('./lib/app-view-vm');
  const AppView = loadAppView();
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
  assert.equal(made.id, r.factsOf('progress', [{ stage: 'checking' }])[0].id, 'Checking is counted as being made');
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
  // Waiting on its requester: "Waiting on @jo", the words of its card's fact, not "Not moving".
  const ask = t('waiting_for_you', null, { who: 'jo', why: 'plan' });
  assert.equal(card(ask), 'others');
  assert.equal(tag(ask), message('project:boardList.waits.plan', { who: 'jo' }));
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
  assert.equal(say(r.tagOf(l.entryTask({ ...item(req), entry: { ...item(req).entry, col: 'issues' } }))), message('project:boardList.waits.plan', { who: 'jo' }));
  const { loadAppView } = require('./lib/app-view-vm');
  const AppView = loadAppView();
  const word = AppView._checkingWord({ work: { stage: 'checking', line: { code: 'syncing' }, words: phrasesOf({ stage: 'checking', line: { code: 'syncing' } }) } });
  assert.equal(word.id, 'core:work.stage.syncing');
  assert.equal(AppView._checkingWord({ work: { stage: 'checking', line: { code: 'checks_running' }, words: phrasesOf({ stage: 'checking', line: { code: 'checks_running' } }) } }), null, 'the plain word: Checking');
});

test('an archived session or change is Done, by the week it was archived, keeping Unarchive; never In progress', () => {
  const board = read('frontend/src/features/dev-board/list/board-list.tsx');
  const ws = board.slice(board.indexOf('if (newWorkshop) {'), board.indexOf('// ── Everyone\'s:'));
  assert.match(ws, /const archivedDone: DoneItem\[\] = restOf\(v\.cols, 'inprogress'\)\.flatMap\(\(row\) => \(row\.t === 'archived' \? row\.rows : \[\]\)\)/);
  assert.match(ws, /task: \{ stage: 'done' \},/);
  assert.match(ws, /end: \{ kind: 'word', text: t\('project:kanban\.archived\.unarchive'\) \},/);
  assert.match(ws, /const doneItems: DoneItem\[\] = filtering \? doneMarked : \[\.\.\.doneMarked, \.\.\.archivedDone\]\.sort\(\(a, b\) => b\.at - a\.at\);/);
  assert.doesNotMatch(ws, /archivedLines/, 'no archived rows drawn in In progress');
  assert.equal(r.cardOf({ stage: 'done' }), 'done');
  assert.deepEqual(r.factsOf('progress', [{ stage: 'done' }]), [], 'never counted in In progress\'s facts');
  // Dated by when it was archived.
  assert.match(read('public/js/app-view.js'), /at: Date\.parse\(s\.archived_at \|\| s\.last_activity_at \|\| s\.updated_at \|\| s\.created_at \|\| ''\) \|\| 0,/);
});
