'use strict';

// All items as one list (28 Nov 2026): the board's second view, in four
// groups, beside its columns (frontend/src/features/dev-board/list/).
//
// What this pins:
//   1. One row a thread: a request's row gives way to its change's or its
//      session's, and only when that row is on the list. A request worked
//      on in a session nobody else can see keeps its row, so nothing the
//      columns show is missing from the list.
//   2. Needs you is the Homeroom bot tab's own list for the project, each
//      drawn as its board row, then every other vote the board says the
//      viewer can cast. Where the board says no vote is asked, the board
//      wins: its rows are pushed, the tab's lists are read now and then.
//   3. A request Homeroom bot handed to somebody else is Waiting on someone;
//      the viewer's own is Needs you even before the tab's lists are read.
//   4. The row's brief carries that hand-back (AppView._workshopBrief).
//   5. Your work, ticked, is drawn from the tab's own row builder, not from
//      rules of this view's own; the list is a view the address can ask for.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');
const { loadAppView, plain } = require('./lib/app-view-vm');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const MODEL = 'frontend/src/features/dev-board/list/model.ts';
const LIST = 'frontend/src/features/dev-board/list/board-list.tsx';
const WORKSHOP = 'frontend/src/features/dev-board/workshop/workshop.tsx';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const brief = (over) => ({
  kind: 'change', noun: 'change', n: null, by: 'pat', mine: false, requested: false, category: '', replies: 0,
  linked: [], closed: [], stage: 'worked', at: 0, ago: '', tags: [], vote: null, ...over,
});
const card = (key, attrs, b) => ({ t: 'card', key, card: { key, attrs, title: { text: key } }, brief: brief(b) });
const request = (n, over = {}) => card(`issue:${n}`, { 'data-issue-row': String(n) }, { kind: 'request', noun: 'request', n, stage: 'request', ...over });
const change = (id, n, over = {}) => card(`proposal:${id}`, { 'data-proposal-row': String(id) }, { n, stage: 'vote', ...over });
const session = (id, over = {}) => card(`session:${id}`, { 'data-shared-session-row': String(id) }, { n: null, ...over });
const merged = (id, n, over = {}) => card(`merged:${id}`, { 'data-proposal-row': String(id) }, { kind: 'live', n, stage: 'live', ...over });
const cols = ({ issues = [], inprogress = [], inreview = [], done = [] }) => [
  { key: 'issues', rows: issues }, { key: 'inprogress', rows: inprogress }, { key: 'inreview', rows: inreview }, { key: 'done', rows: done },
];
const keys = (items) => items.map((item) => (item.entry ? item.entry.key : `line:${item.key}`));

test('one row a thread: a request yields to its change or session, and only then', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    issues: [request(21)],
    inprogress: [
      request(18), // its change is up for approval
      request(27), // its session is shared, so the session's row is here
      request(26), // worked on in a session only its maker sees: no other row
      session(9148, { linked: [27] }),
      { t: 'divider', key: 'others', d: { label: 'Others' } },
      { t: 'archived', key: 'archived', rows: [] },
    ],
    inreview: [change(9141, 41, { linked: [18] })],
    done: [merged(9140, 40, { closed: [18] })],
  }));
  assert.deepEqual(entries.map((e) => e.thread), ['r:21', 'r:18', 'r:27', 'r:26', 'r:27', 'r:18', 'c:9140']);
  const kept = m.onePerThread(entries).map((e) => e.key);
  assert.deepEqual(kept, ['issue:21', 'issue:26', 'session:9148', 'proposal:9141', 'merged:9140']);
  // A column's rows that are neither cards nor dividers are kept to be drawn as they are.
  assert.deepEqual(m.restOf(cols({ inprogress: [{ t: 'divider', key: 'd' }, { t: 'archived', key: 'archived', rows: [] }] }), 'inprogress').map((r) => r.t), ['archived']);
});

// 7 Dec 2026 (R#7471): Evan's own request read "Take a look" in Needs you
// while the change that closes it was going live. The merged change waits in
// the Done column; the request stays open until the close watcher's second
// look, and was drawn as a row of its own beside it.
test('one row a thread: a merged change going live covers its still-open request', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    issues: [request(71, { mine: true, live: false }), request(72), request(73), request(74)],
    done: [
      merged(9154, 54, { closed: [71], release: 'going' }),
      merged(9155, 55, { closed: [72], release: 'failed' }),
      merged(9156, 56, { closed: [73] }),
    ],
  }));
  assert.deepEqual(m.onePerThread(entries).map((e) => e.key), ['issue:73', 'issue:74', 'merged:9154', 'merged:9155', 'merged:9156'],
    'going live or failed, the change speaks for the thread; once live, or with no change, the request is its own row');
  const g = m.groupAll({ entries, needs: [] });
  assert.deepEqual(keys(g.backlog), ['issue:73', 'issue:74'], 'R#71 is not drawn as nobody having started it');
  assert.deepEqual(keys(g.done), ['merged:9154', 'merged:9155', 'merged:9156'], 'the list moves the going-live one to In progress (board-list.tsx goingLive)');
  // Only a release in flight covers: the narrow rule, not any Done change.
  assert.match(read(MODEL), /if \(b\.release === 'going' \|\| b\.release === 'failed'\) for \(const n of b\.closed \|\| \[\]\) covered\.add\(Number\(n\)\);/);
});

test('the groups: the tab\'s Needs you first, then the board\'s own votes, hand-backs, and the rest', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    issues: [
      request(21),
      request(25, { mine: true, waits: { why: 'plan', who: 'me' } }),
      request(34, { waits: { why: 'plan', who: 'pat' } }),
      request(35, { waits: { why: 'stopped', who: 'kai' } }),
    ],
    inprogress: [request(18), session(9148, { linked: [27] })],
    inreview: [
      change(9141, 41, { linked: [18], vote: { yes: 1, need: 3, ask: true } }),
      change(9143, 43, { linked: [22], mine: true, vote: { yes: 1, need: 3, ask: false } }),
      change(9144, 44, { vote: { yes: 1, need: 3, ask: true } }),
      change(9147, 47, { vote: { yes: 2, need: 3, ask: false } }),
    ],
    done: [merged(9140, 40)],
  }));
  const needs = [
    // A vote in a thread of the viewer's: the request's page, drawn as its change's row.
    { key: 'need:proposal:9141', thread: m.threadOfHref('#app/garden/dev/issues/18', 'garden', entries), vote: true, line: 'L-vote' },
    // The viewer's own request, waiting on their go-ahead.
    { key: 'plan:81025', thread: 'r:25', vote: false, line: 'L-plan' },
    // A private thread: no row on the board.
    { key: 'private:7', thread: null, vote: false, line: 'L-private' },
    // The tab still lists a vote the board says was cast a moment ago.
    { key: 'need:proposal:9147', thread: m.threadOfHref('#app/garden/dev/changes/47', 'garden', entries), vote: true, line: 'L-stale' },
  ];
  const g = m.groupAll({ entries, needs });
  assert.deepEqual(keys(g.needs), ['proposal:9141', 'issue:25', 'line:private:7', 'proposal:9144']);
  assert.deepEqual(g.needs.map((item) => item.end.kind), ['line', 'line', 'line', 'vote']);
  assert.equal(g.needs[0].line, 'L-vote');
  assert.deepEqual(keys(g.others), ['issue:34', 'issue:35']);
  assert.deepEqual(g.others.map((item) => item.end), [
    { kind: 'waits', why: 'plan', who: 'pat' }, { kind: 'waits', why: 'stopped', who: 'kai' },
  ]);
  assert.deepEqual(keys(g.making), ['session:9148']);
  assert.deepEqual(keys(g.review), ['proposal:9143', 'proposal:9147']);
  assert.deepEqual(keys(g.backlog), ['issue:21']);
  assert.deepEqual(keys(g.done), ['merged:9140']);
  assert.equal(m.progressCount(g), 4);
  // Every row the columns hold is in exactly one group, but for a request its change stands for.
  const drawn = [...g.needs, ...g.others, ...g.making, ...g.review, ...g.backlog, ...g.done].filter((item) => item.entry).map((item) => item.entry.key);
  assert.deepEqual(drawn.slice().sort(), m.onePerThread(entries).map((e) => e.key).sort());

  // With the filter bar narrowing the board, a need with no row waits for it to clear.
  assert.deepEqual(keys(m.groupAll({ entries, needs, filtering: true }).needs), ['proposal:9141', 'issue:25', 'proposal:9144']);
  // Before the tab's lists are read, the viewer's own hand-back is still Needs you's.
  const early = m.groupAll({ entries, needs: null });
  assert.deepEqual(keys(early.needs), ['issue:25', 'proposal:9141', 'proposal:9144']);
  assert.deepEqual(early.needs[0].end, { kind: 'yours', why: 'plan' });
  // Read, and the tab does not list it: the board does not decide what is the viewer's.
  assert.deepEqual(keys(m.groupAll({ entries, needs: [] }).needs), ['proposal:9141', 'proposal:9144']);
});

test('hiddenVoteCount: how many waiting votes a search hides, with answered votes left out', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    inreview: [
      change(9141, 41, { vote: { yes: 0, need: 2, ask: true } }),
      change(9142, 42, { vote: { yes: 1, need: 2, ask: true } }),
    ],
  }));
  const needs = [
    { key: 'need:proposal:9141', thread: 'c:9141', vote: true, line: 'L-1' },
    { key: 'need:proposal:9142', thread: 'c:9142', vote: true, line: 'L-2' },
  ];
  // No filter: every waiting vote is shown, so none is hidden.
  const shownAll = m.groupAll({ entries, needs, filtering: false }).needs;
  assert.equal(m.hiddenVoteCount({ entries, needs, shown: shownAll }), 0);
  // A search hiding both board rows hides the two feed votes too.
  const noneShown = m.groupAll({ entries: [], needs, filtering: true }).needs;
  assert.deepEqual(keys(noneShown), []);
  assert.equal(m.hiddenVoteCount({ entries: [], needs, shown: noneShown }), 2);
  // One row still matches: only the other vote is hidden.
  const oneEntry = entries.filter((e) => e.key === 'proposal:9141');
  const shownOne = m.groupAll({ entries: oneEntry, needs, filtering: true }).needs;
  assert.equal(m.hiddenVoteCount({ entries: oneEntry, needs, shown: shownOne }), 1);
  // A vote the viewer just cast is answered, so it is never counted as hidden.
  const answeredEntry = entries.filter((e) => e.key === 'proposal:9141');
  assert.equal(m.hiddenVoteCount({
    entries: answeredEntry,
    needs: [needs[0]],
    answered: new Set(['proposal:9141']),
    shown: [],
  }), 0);
  assert.equal(m.hiddenVoteCount({ entries: answeredEntry, needs: [needs[0]], shown: [] }), 1,
    'the same vote without the saved answer would count as hidden');
});

test('hidden waiting votes: the Needs you card names them and offers Clear filter', () => {
  const list = read(LIST);
  assert.match(list, /const hidden = filtering && read\s*\?\s*hiddenVoteCount\(\{ entries, needs: yourNeeds, answered, shown: groups\.needs \}\)\s*:\s*0;/);
  assert.match(list, /const noneText = \(key: 'needs' \| 'progress'\) => \(\s*key === 'needs' && hidden > 0\s*\?\s*t\('project:boardList\.card\.votesHidden', \{ count: hidden \}\)\s*:\s*t\(noneId\(key\)\)\s*\);/);
  assert.match(list, /className=\{MORE\}[\s\S]{0,160}data-board-list-clear-filter=""[\s\S]{0,160}onClick=\{\(\) => callAppView\('clearKanbanFilters'\)\}/);
  assert.match(list, /extra=\{\{ progress: progressExtra, others: othersNote, needs: clearFilter \}\}/);
  assert.match(list, /hidden > 0 \? \([\s\S]*?data-board-list-empty=""[\s\S]*?votesHidden[\s\S]*?clearFilter/,
    'a search that matches nothing anywhere names the hidden votes and keeps the note\'s marker');
  assert.equal(message('project:boardList.card.votesHidden', { count: 1 }), '1 waiting vote hidden by your filter');
  assert.equal(message('project:boardList.card.votesHidden', { count: 2 }), '2 waiting votes hidden by your filter');
  assert.equal(message('project:boardList.clearFilter'), 'Clear filter');
  assert.equal(message('project:boardList.card.filtered'), 'Nothing here matches');
});

// 11 Dec 2026: Fire Race's PR 34 merged with the owner's yes, and the List
// still asked for a Vote on it: the tab's feed had been read before the merge
// was recorded. A vote the feed asks for on a thread this board has only in
// Done is not asked any more; a thread with an open change still is.
test('a vote the tab\'s feed still asks for on a change the board has in Done is not Needs you', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    inreview: [change(9162, 62, { linked: [30], vote: { yes: 0, need: 2, ask: true } })],
    done: [merged(9160, 60), merged(9161, 61, { closed: [30] })],
  }));
  const needs = [
    { key: 'need:proposal:9160', thread: m.threadOfHref('#app/garden/dev/changes/60', 'garden', entries), vote: true, line: 'L-merged' },
    { key: 'need:proposal:9162', thread: m.threadOfHref('#app/garden/dev/issues/30', 'garden', entries), vote: true, line: 'L-open' },
  ];
  const g = m.groupAll({ entries, needs });
  assert.deepEqual(keys(g.needs), ['proposal:9162'], 'the merged one is Done\'s row; the open change on the same request still asks');
  assert.deepEqual(keys(g.done), ['merged:9160', 'merged:9161']);
});

test('a page address names the thread the board keys its rows by', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({ inreview: [change(9141, 41, { linked: [18] }), change(9150, 50)] }));
  assert.equal(m.threadOfHref('#app/garden/dev/issues/18', 'garden', entries), 'r:18');
  assert.equal(m.threadOfHref('#app/garden/dev/changes/41', 'garden', entries), 'r:18');
  assert.equal(m.threadOfHref('#app/garden/dev/changes/50', 'garden', entries), 'c:9150');
  assert.equal(m.threadOfHref('#app/garden/dev/governance/7', 'garden', entries), 'g:7');
  assert.equal(m.threadOfHref('#app/other/dev/issues/18', 'garden', entries), null);
  assert.equal(m.threadOfHref('#app/garden/workshop', 'garden', entries), null);
});

test('a request row says when Homeroom bot handed it to a person', () => {
  const AppView = loadAppView();
  const issue = (over) => ({
    number: 25, title: 'Share a bed', state: 'open', user: 'pat', created_by_username: 'pat', labels: [],
    createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z', ...over,
  });
  const standing = (stage, why) => ({ stage, why, line: null, whoseMove: 'requester', since: null, mine: false });
  assert.deepEqual(plain(AppView._workshopBrief('issue', issue({ standing: standing('waiting_for_you', 'plan') }), null).waits), { why: 'plan', who: 'pat' });
  assert.deepEqual(plain(AppView._workshopBrief('issue', issue({ standing: standing('stopped', null) }), null).waits), { why: 'stopped', who: 'pat' });
  assert.deepEqual(
    plain(AppView._workshopBrief('issue', issue({ user: 'homeroom_bot', created_by_username: 'homeroom_bot', standing: standing('waiting_for_you', 'decide') }), null).waits),
    { why: 'decide', who: '' },
    'the bot filed it, so the tag says "Waiting on someone", not "Waiting on @homeroom_bot"',
  );
  assert.deepEqual(
    plain(AppView._workshopBrief('issue', issue({ user: 'homeroom_bot', created_by_username: 'homeroom_bot', standing: standing('stopped', null) }), null).waits),
    { why: 'stopped', who: '' },
  );
  assert.equal(AppView._workshopBrief('issue', issue({ standing: standing('building', null) }), null).waits, undefined);
  assert.equal(AppView._workshopBrief('issue', issue({}), null).waits, undefined);
});

// 14 Dec 2026: the board by stage is gone and All items is the list, so no
// address asks for a view any more — an old board link lands on the list.
test('All items is the list at every address, and the Board/List switch is gone', () => {
  const workshop = read(WORKSHOP);
  assert.doesNotMatch(workshop, /data-board-view/, 'no Board/List switch');
  assert.doesNotMatch(workshop, /\bDevKanban\b|StageStrip|syncStrip/, 'no board, no stage strip');
  assert.doesNotMatch(workshop, /list\/prefs/, 'the stored view choice went with the board');
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/dev-board/list/prefs.ts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/dev-board/card/dev-kanban.tsx')), false);
  assert.match(workshop, /const listView = tab === 'all' && group === 'stage';/, 'All items is always the list');
  assert.match(workshop, /<BoardList\s+slug=\{slug \|\| ''\}/);
  // An old board route asks AppView for All items, and only for the tab: there
  // is no board view left for it to ask for.
  const AppView = loadAppView();
  AppView._overrideWorkshopTab('all');
  assert.equal(AppView._boardViewForVisit, undefined);
  assert.equal(AppView._workshopTabParam(), 'all');
});

test('one renderer: the list\'s rows are the Homeroom bot tab\'s row, and nothing folds', () => {
  // 30 Nov 2026: everyone's work is drawn with the tab's own parts; 9 Dec
  // 2026: the bands the old Workshop drew went with it, and the cards
  // (task-cards.tsx) are what is left.
  const list = read(LIST);
  assert.match(list, /import \{ BandNote, FoundCards, MORE, PLANE_FLUSH, type BandMore \} from '\.\.\/\.\.\/ai\/lists';/);
  assert.doesNotMatch(list, /AiBands|BotHero|HeadCard|<Band /, 'no band of the old Workshop is left');
  // No row of this file's own, no fold, no run divider, no Show all of its own.
  for (const gone of [/foldGroup/, /function RowBody/, /const lineRow/, /board-list-run/, /data-board-list-more/, /aria-expanded/]) {
    assert.doesNotMatch(list, gone, String(gone));
  }
  // A board row is the tab's row: this project's tile, its number in the number's column, its facts under its title.
  assert.match(list, /ref: b\.n \? codeWords\(b\) : '',\n\s+sub: rowWords\(b, \{ whoFirst: true, code: false \}\),/);
  const { rowWords } = loadTsx('frontend/src/features/dev-board/workshop/work-row.tsx');
  const b = { kind: 'change', noun: 'change', n: 40, by: 'pat', ago: '2h', linked: [], closed: [], tags: [] };
  assert.doesNotMatch(rowWords(b, { whoFirst: true, code: false }), /40/, 'the number is said once, in its column');
  assert.match(rowWords(b, { whoFirst: true }), /40/, 'everywhere else the code is still there');
  assert.equal(rowWords({ ...b, by: '', ago: '' }, { whoFirst: true, code: false }), '', 'nothing left to say is nothing');

  // The old fold, its strings and its stored choices are gone.
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  for (const id of ['boardList.fold.show', 'boardList.fold.hide', 'boardList.run.backlogAll_other']) {
    assert.equal(catalog[id], undefined, id);
  }
  assert.doesNotMatch(read(WORKSHOP), /devBoardListOpen/);
  assert.equal(message('project:boardList.heading.count', { count: 3, group: 'Needs you' }), 'Needs you · 3');
  // The tab's look reaches this list: no rule of the old cards is left.
  const css = read('public/css/app.css');
  assert.doesNotMatch(css, /\.board-list-(card|tile|fold|head|group|note)\b/);
});

test('the list reads the Homeroom bot tab\'s own lists, and the page offers both views', () => {
  const list = read(LIST);
  // The tab's reads, rules and row builder, not rules of this view's own.
  assert.match(list, /import \{ forgetDesk, readDesk, type DeskFailure \} from '\.\.\/\.\.\/ai\/desk';/);
  assert.match(list, /import \{ useAiLines, verbOf, type Glyph, type Line, type LineEnd \} from '\.\.\/\.\.\/ai\/lines';/);
  assert.match(list, /picked: \[slug\]/);

  // The tab's inputs: Mark done and Dismiss on its rows.
  assert.match(list, /onDone: markedDone,\n\s+onDismiss: dismissNamed,/);
  assert.match(list, /void postMentionDismiss\(named, threadId, demoQs\(\)\)/);
  assert.match(read('frontend/src/features/ai/index.tsx'), /void postMentionDismiss\(slug, threadId, demoQuery\(\)\)/, 'one request for the two pages');
  // The tab's look follows its bands here: app.css scopes them to both.
  const shared = read('public/css/app.css');
  assert.match(shared, /^:is\(#ai-screen, #dev-board-list\) \.ai-lists \{ container: ai-list \/ inline-size; \}$/m);
  assert.match(shared, /^html:root :is\(#ai-screen, #dev-board-list\) \[data-ai-band\] \{/m);
  assert.match(shared, /^html:root :is\(#ai-screen, #dev-board-list\) \.ai-lists \[data-ai-row\] \{ position: relative; \}$/m);
  for (const gone of ['boardList.empty.yourProgress', 'boardList.empty.yourDone', 'boardList.done.thisWeek_one']) {
    assert.equal(JSON.parse(read('frontend/locales/en/project.json'))[gone], undefined, `${gone} is the tab's words now`);
  }

  const workshop = read(WORKSHOP);
  assert.match(workshop, /<BoardList\s+slug=\{slug \|\| ''\}\s+openKey=\{sideKey\}\s+openRef=\{openRefBeside\}\s+openThread=\{openThreadBeside\}\s+weeks=\{weeks\}/);
  // 14 Dec 2026: one way to read the page, so no switch and no strip.
  assert.doesNotMatch(workshop, /data-board-view|StageStrip/);
  assert.throws(() => message('project:boardList.view.list'), /No English catalog entry/);
  assert.equal(JSON.parse(read('frontend/locales/en/project.json'))['boardList.yours.label'], undefined, 'Only your work went with the old Workshop');
  assert.equal(message('project:boardList.group.others'), 'Waiting on someone');

  // An item opened beside the list is drawn as the Homeroom bot tab draws one: no box of its own.
  const css = read('public/css/app.css');
  assert.match(css, /body:has\(\.dev-ws\[data-ws-view="list"\]\) > \.dev-ws-side:not\(\.dev-ws-side-empty\) \{\s*inset-inline-end: 0; bottom: 0;\s*border-radius: 0; background: transparent; background-color: transparent; box-shadow: none;/);
});

test('the empty box beside the list draws the same resize handle an open item has', () => {
  // 29 Nov 2026 (#7287): the line beside the empty box is draggable too, so
  // the list's width can be set before any item is opened. One handle, one
  // saved width, one set of floors.
  const beside = read('frontend/src/features/dev-board/list/beside.tsx');
  assert.match(beside, /import \{ ShowListButton, SideDivider \} from '\.\.\/workshop\/side-divider';/);
  assert.match(beside, /className="dev-ws-side dev-ws-side-empty" data-ws-side-empty="">\s*<SideDivider \/>/,
    'the handle is the empty box\'s first child');

  // 30 Nov 2026: portalled to <body> as the item's panel is, it goes with the
  // project page as the panel does (#6145), and is not left over the next
  // screen (it stood in the Homeroom bot tab's column with a request open).
  const workshopSrc = read(WORKSHOP);
  // 4 Dec 2026: or over the Workshop, where there is no room beside it and New chat was asked for (`chatShown`).
  assert.match(workshopSrc, /const chatShown = \(chatBeside \|\| chatOver\) && pageShown;/);
  // 11 Dec 2026: the chat whether or not its id is known yet: never white
  // while the server is asked (../list/beside-chat.tsx, BesideChat `botId`).
  assert.match(workshopSrc, /\{chatShown && !\(sideOpen && sideItem\)\n\s+\? \(signedIn && slug \? <BesideChat botId=\{botId\} failed=\{botFailed\} onRetry=\{retryBot\} slug=\{slug\} project=\{slug\} at=\{chatAt\} over=\{!chatBeside\} arrived=\{arrivedRoot\} onArrivedSettled=\{\(\) => setArrivedRoot\(null\)\} \/> : signedIn \? null : chatBeside \? <BesideEmpty \/> : null\)\n\s+: null\}/,
    'the place beside the list is drawn only while the project page is shown: the chat, or a guest\'s empty box');
  assert.match(workshopSrc, /const pageShown = useVisibility\('app-view', true\);/, 'the same flag the panel goes with');

  const panel = read('frontend/src/features/dev-board/workshop/side-panel.tsx');
  assert.match(panel, /import \{ ShowListButton, SideDivider \} from '\.\/side-divider';/);
  assert.doesNotMatch(panel, /function SideDivider\b/, 'one definition of the handle');

  const divider = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(divider, /const LIST_W_KEY = 'homeroom:ws-side-list-w';/, 'both panes keep one width');
  assert.match(divider, /const LIST_MIN = 360;/, 'the list keeps its floor');
  assert.match(divider, /- 520px\)/, 'the panel keeps its 440px floor');
  assert.match(divider, /onDoubleClick=\{reset\}/, 'a double-click goes back to the default');

  const css = read('public/css/app.css');
  assert.match(css, /body > \.dev-ws-side\.dev-ws-side-empty \{[^}]*overflow: visible;/,
    'the empty box does not clip the handle in the gap');
});

test('a read of the tab\'s lists that leaves one out says why, in the tab\'s words', () => {
  // 30 Nov 2026: Your work draws the tab's note for a read that failed, so
  // the Workshop's read says what the tab's does: no answer from the server
  // is 'unreachable', an error is 'failed', and both lists in is nothing.
  const { deskFailure } = loadTsx('frontend/src/features/ai/desk.ts');
  const got = { data: {}, reached: true };
  assert.equal(deskFailure([got, got]), null);
  assert.equal(deskFailure([got, { data: null, reached: true }]), 'failed');
  assert.equal(deskFailure([{ data: null, reached: true }, { data: null, reached: false }]), 'unreachable');
  // A read that left a list out is not kept, so Try again reads afresh.
  assert.match(read('frontend/src/features/ai/desk.ts'), /void read\.then\(\(\{ failed \}\) => \{ if \(failed && kept && kept\.read === read\) kept = null; \}\);/);
});

test('the new Workshop\'s list has one head box: New chat ends its first line, and no Homeroom bot card sits over the cards (1 Dec 2026)', () => {
  const list = read(LIST);
  const cards = list.slice(list.indexOf('// ── The board\'s rows, a card a section'));
  assert.ok(cards.length > 0);
  assert.doesNotMatch(cards, /headCard\(|BotHero/, 'the cards carry the counts: no BotHero over them');
  // 1 Dec 2026 (one task list): the cards are the tab's own, drawn once (task-cards.tsx).
  assert.match(cards, /<div className="ai-lists flex min-w-0 flex-col gap-3">\s*\{\/\*[^]*?\*\/\}\s*<TaskCards\s+rows=\{openRows\}/);
  const ws = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  // 10 Dec 2026: the pane is the one All workshop threads draws too (list-pane.tsx).
  assert.match(ws, /import \{ ListPane, NewChatLine \} from '\.\.\/list\/list-pane';/);
  const pane = read('frontend/src/features/dev-board/list/list-pane.tsx');
  assert.match(pane, /<div className="dev-ws-allbar" data-ws-allbar="">\{bar\}<\/div>/);
  assert.match(pane, /<span className="dev-ws-newchat" data-ws-new-chat="">\s*<NewChatButton onOpen=\{onOpen\} \/>\s*<\/span>/);
  // In the head's bar, after the switch, only with the new Workshop's list and somebody signed in.
  const bar = ws.slice(ws.indexOf('bar={('), ws.indexOf('</ListPane>'));
  assert.ok(bar.indexOf('<ListSwitch') > 0 && bar.indexOf('<ListSwitch') < bar.indexOf('<NewChatLine'));
  assert.match(bar, /\{group === 'stage' && listView && slug && signedInViewer\(\) \? \(\s*<NewChatLine onOpen=\{openNewChatFromHead\} \/>\s*\) : null\}/);
  // The card's own behaviour: beside the list where the chat is, else the tab's New chat set to this project.
  assert.match(ws, /const openNewChatFromHead = \(\) => \{\s*if \(newChatBeside\(\)\) return;\s*if \(v\.slug && typeof window !== 'undefined'\) window\.location\.hash = botNewAddress\(\{ project: v\.slug \}\);\s*\};/);
  // Laid out as one box: the switch beside Board/List, a spacer, New chat at the end; the search and the chips on the line under it.
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar > \.dev-ws-newchat \{ order: 1; display: inline-flex; flex: none; margin-inline-start: auto; \}/);
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar > \.dev-ws-viewbar \{ flex: 0 0 auto; \}/);
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar::after \{ content: ""; order: 2; flex: 0 0 100%; height: 0; \}/);
});

test('a private thread opens beside the list, and New chat beside it from the head (30 Nov 2026)', () => {
  const list = read(LIST);
  // 9 Dec 2026: the Homeroom bot tab's head over the old Workshop's list went
  // with it; New chat is the head bar's (workshop.tsx openNewChatFromHead).
  assert.doesNotMatch(list, /BotHero|onNewChat/);
  // A private thread beside the list, else on the tab; its row is lit while it is open there.
  assert.match(list, /if \(openThread && openThread\(rootId\)\) return;\s*window\.location\.hash = botTabAddress\(\{ threadRootId: rootId \}\);/);
  assert.match(list, /const chatRoot = chat\.embedded && chat\.host === WORKSHOP_CHAT_HOST \? chat\.threadRootId : null;\s*const lit = chatRoot \? `private:\$\{chatRoot\}` : litKey\(openKey, slug, entries\);/);
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  for (const id of ['boardList.empty.needs', 'boardList.empty.progress', 'boardList.empty.done']) assert.equal(catalog[id], undefined, id);

  // The chat beside the list is the tab's own, a second page that embeds it.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /export const WORKSHOP_CHAT_HOST = 'workshop';/);
  assert.match(chat, /<NewThreadDocked\.Provider value>(\s*\{\/\*[^*]*\*\/\})?\s*<ChatOpening\.Provider value=\{opening\}>\s*<EmbeddedConversation conversationId=\{botId\} active at=\{at\} threadsOnly host=\{host\} \/>\s*<\/ChatOpening\.Provider>\s*<\/NewThreadDocked\.Provider>/);
  assert.match(chat, /onArrivedSettled, host = WORKSHOP_CHAT_HOST, preset, list = WORKSHOP_LIST_ROOT,/, 'the Workshop\'s, unless the page says whose');
  assert.match(chat, /<aside id="dev-ws-chat" className="dev-ws-side dev-ws-side-chat" data-ws-side-chat="" data-ws-chat-over=\{over \? '' : undefined\} ref=\{asideRef\} style=\{bandStyle\}>\s*\{over \? null : <SideDivider \/>\}/);
  // Never empty: a new chat set to this project whenever nothing else is open in it.
  assert.match(chat, /if \(blank \|\| newThreadIn\(\) === botId \|\| threadOpen \|\| asked\.current\) return;\s*if \(over && closed\) \{ restoreWsList\(\); return; \}\s*startNewThread\(botId, newChatPreset\(\)\);/);
  // 11 Dec 2026: before the chat is known, from the column's first frame
  // (BEFORE THE CHAT IS KNOWN, ../../messages/new-thread.tsx).
  assert.match(chat, /useLayoutEffect\(\(\) => \{\s*const back = arriving\.current;\s*arriving\.current = false;\s*if \(botId != null\) return;\s*if \(threadAsked\) \{ if \(waiting\) closeNewThread\(host\); return; \}\s*if \(!waiting \|\| \(back && newThreadOutdated\(host\)\)\) startPendingNewThread\(host, newChatPreset\(\)\);\s*\}, \[botId, host, waiting, closes, threadAsked\]\);/);
  // 27 Dec 2026: this page's own, never another page's column's (tests/bot-new-thread.test.js).
  assert.match(chat, /const waiting = useNewThreadPending\(host\);/);
  // And again whenever it is closed under the column, also when no render saw
  // it open: opened and closed in one commit, it left the column empty (the
  // whole way there: tests/thread-links-browser.test.js, another project's Workshop).
  assert.match(chat, /const closes = useNewThreadCloses\(\);/);
  assert.match(chat, /\}, \[botId, slug, blank, closes, threadOpen, snap\.route\.threadRootId, at, over\]\);/);
  assert.match(chat, /const newChatPreset = \(\): NewThreadPreset => presetRef\.current\?\.\(\) \?\? \{ project: slug, builder: 'homeroom' \};/);
  // 10 Dec 2026: All workshop threads mounts this same column, under its own name ('ai'), so the two take turns.
  assert.match(read('frontend/src/features/ai/index.tsx'), /<BesideChat\s+botId=\{botId\}\s+failed=\{botFailed\}\s+onRetry=\{retryBot\}\s+threadWaiting=\{threadWaiting\}\s+slug=\{null\}\s+project=\{picked\.length === 1 \? picked\[0\] : null\}\s+host=\{AI_CHAT_HOST\}/);
  // The Workshop's openers.
  const workshop = read(WORKSHOP);
  assert.match(workshop, /const chatWanted = chatShown && signedIn;\s*const \{ botId, failed: botFailed, retry: retryBot \} = useBotChatId\(chatWanted\);/);
  assert.match(workshop, /<BoardList\s+slug=\{slug \|\| ''\}\s+openKey=\{sideKey\}\s+openRef=\{openRefBeside\}\s+openThread=\{openThreadBeside\}\s+weeks=\{weeks\}/);
  // And app.css draws what is inside it by the tab's column rules.
  const css = read('public/css/app.css');
  assert.match(css, /^#dev-ws-chat > \.ai-main-pane \{ position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; \}$/m);
  assert.match(css, /^html:root :is\(#ai-screen, #dev-ws-chat\) \.ai-main-pane \.messages-layout > \[data-bot-new-thread-docked\] \{$/m);
  // 10 Dec 2026: the tab's head card is gone; its head is this pane too
  // (list-pane.tsx), so nothing draws a card of its own around it.
  assert.doesNotMatch(css, /^html:root :is\(#ai-screen, #dev-board-list\) \[data-ai-sheet="head"\] \{/m);
  assert.doesNotMatch(css, /:is\(#dev-topic-thread, #ai-screen\)(?!, #dev-ws-chat)/, 'a private thread\'s page is drawn as it is on the tab');
});

test('the list\'s switch opens Your communities in its list mode: a pick opens that community\'s list, All projects the Homeroom bot tab (30 Nov 2026)', () => {
  // The switch: at the far end of the filters' line, on the list, signed in.
  const workshop = read(WORKSHOP);
  const bar = workshop.slice(workshop.indexOf('bar={('), workshop.indexOf('</ListPane>'));
  assert.match(bar, /\{group === 'stage' && listView && slug && signedInViewer\(\) \? \(\s*<ListSwitch\s+slug=\{slug\}\s+name=\{projectName\}/);
  assert.ok(bar.indexOf('<ListSwitch') > bar.indexOf('<DevActionsRow'), 'after the filters');
  const sw = read('frontend/src/features/dev-board/list/list-switch.tsx');
  assert.match(sw, /onClick=\{\(e\) => toggleSwitcher\('list', e\.currentTarget\)\}/);
  assert.match(sw, /aria-expanded=\{switcher === 'list'\}/);
  assert.match(sw, /data-ws-list-switch=""/);
  assert.match(message('project:boardList.switch.label', { project: 'DRANUS' }), /^DRANUS: /);
  // Drawn as the line's chips, after them; on a phone it shares their line.
  const css = read('public/css/app.css');
  // 30 Nov 2026: on the head's first line, after the view switch, not on a line of its own.
  assert.match(css, /\.dev-ws-allbar > \.dev-ws-switch \{ order: 0; margin-inline-start: auto; \}/);
  // Where the list is too narrow for its name on that line, the tile and ⌄ alone; the name stays its label.
  assert.match(css, /@container ws-board \(max-width: 699\.98px\) \{\s*\.dev-ws-allbar > \.dev-ws-switch \.dev-ws-switch-name \{ display: none; \}/);
  assert.match(sw, /<span className="dev-ws-switch-name min-w-0 truncate">\{name\}<\/span>/);
  assert.match(css, /@media \(max-width: 639\.98px\) \{\s*(?:[^\n{}]*#ai-screen[^\n{}]*,\n\s*)?html:root #dev-workshop \.dev-ws\[data-ws-tab="all"\] \.dev-ws-allbar > \.dev-ws-switch \{ order: 1; margin-inline-start: 0; \}/);

  // The switcher: the same rows, sent elsewhere, and All projects for All communities.
  const switcher = read('frontend/src/features/workshop/community-switcher.tsx');
  assert.match(switcher, /const list = st\.switcher === 'list';\s*const go = list \? goToCommunityList : goToCommunity;\s*const all = !st\.slug && !list;/);
  assert.match(switcher, /data-switcher-bot=""\s*onClick=\{\(\) => goToCommunityList\(null\)\}/);
  assert.match(switcher, /title=\{t\('communities:switcher\.allProjects\.name'\)\}/);
  assert.equal(message('communities:switcher.allProjects.name'), 'All projects');
  // All projects is the list's first row, above Recent and any search's results.
  const rows = switcher.slice(switcher.indexOf('<div className="community-switcher-list" onKeyDown={roveRows}>'));
  assert.ok(rows.indexOf('data-switcher-bot=""') < rows.indexOf('data-switcher-section="recent"'), 'All projects before Recent');
  assert.ok(rows.indexOf('data-switcher-bot=""') < rows.indexOf('data-switcher-results=""'), 'and before a search\'s results');
  assert.match(rows, /\{list \? null : <ListRow\s+as="button"\s+inset="none"\s+className=\{SWITCHER_ROW\}\s+data-switcher-community="all"\s+aria-current/);
  // Hung from the switch's right edge, inside the window.
  assert.match(switcher, /a && st\.switcher === 'list'\s*\? \{ left: `\$\{Math\.round\(Math\.max\(8, Math\.min\(a\.right - MENU_WIDTH, window\.innerWidth - MENU_WIDTH - 8\)\)\)\}px`/);

  // Where a pick goes.
  const calls = [];
  const mod = loadTsx('frontend/src/features/workshop/community-scope.ts');
  const had = { window: global.window, document: global.document };
  let hash = '#app/garden/dev';
  global.window = {
    location: { get hash() { return hash; }, set hash(next) { calls.push(['hash', next]); hash = next; } },
    App: { currentApp: 'garden', navigateToApp: (slug, tab) => { calls.push(['nav', slug, tab]); return Promise.resolve(); } },
    AppView: { _landOnTab: (slug, tab) => calls.push(['land', slug, tab]) },
  };
  global.document = { querySelector: () => null };
  try {
    mod.communityScopeStore.set({ switcher: 'list', slug: 'garden' });
    mod.goToCommunityList('swap');
    assert.deepEqual(calls, [['land', 'swap', 'all'], ['nav', 'swap', 'dev']], 'its All items, the List view being the viewer\'s own setting');
    assert.equal(mod.communityScopeStore.get().switcher, null, 'and the switcher closes');
    assert.equal(mod.communityScopeStore.get().slug, 'swap');
    calls.length = 0;
    mod.goToCommunityList(null);
    assert.deepEqual(calls, [['hash', '#workshop']], 'All projects: the bare Homeroom bot tab, every project');
  } finally {
    global.window = had.window;
    global.document = had.document;
  }
});

test('a Needs you row the tab listed keeps its Dismiss and its new-messages mark when the board draws it (30 Nov 2026)', () => {
  // Unticked, a thread the board has a row for is drawn as that row
  // (entryLine), and the tab's own line rides along as item.line: what the
  // tab's row carried that the board's data does not must come with it, or
  // the @ row loses the Dismiss the ticked view and the tab both show.
  const list = read(LIST);
  const fn = list.slice(list.indexOf('const entryLine = (item: Item<Line>): Line => {'), list.indexOf('const itemLines ='));
  assert.match(fn, /const tab = item\.line;/);
  assert.match(fn, /dismiss: tab\?\.dismiss \?\? null,/);
  assert.match(fn, /fresh: !!tab\?\.fresh,/);
  // The tab's own line sets Dismiss only for a thread somebody named you in.
  assert.match(read('frontend/src/features/ai/lines.ts'), /dismiss: row\.named && onDismiss \? \(\) => onDismiss\(row\) : null,/);
  // And the row draws it beside the row's button (../../ai/lists.tsx Row).
  assert.match(read('frontend/src/features/ai/lists.tsx'), /\{dismiss \? \(\s*<button[\s\S]{0,400}data-ai-dismiss=""/);
});

test('what nobody has started is Waiting on someone\'s last rows, tagged so (30 Nov 2026)', () => {
  const list = read(LIST);
  // In progress is only what moves: being made, then waiting for approval.
  // 1 Dec 2026 (release stalls): and a merged change of Homeroom itself not live yet, taken from the board's Done.
  assert.match(list, /const baseMoving = \[\.\.\.standing\(groups\.making, 'making'\), \.\.\.standing\(groups\.review, 'review'\), \.\.\.standing\(groups\.done\.filter\(goingLive\), 'review'\)\];/);
  // Waiting on someone: what waits on an answer, then what nobody has started, one band, in that order.
  assert.match(list, /const baseOthers = \[\s*\.\.\.standing\(groups\.others, 'others'\),\s*\.\.\.standing\(groups\.backlog, 'backlog'\)/);
  // Each not-started row says so in the row's one grey tag, and asks nothing of anybody.
  // 1 Dec 2026 (one task list): unless its work is live, when it is being made and keeps its own words.
  assert.match(list, /\.\.\.standing\(groups\.backlog, 'backlog'\)\.map\(\(\[line, as\]\) => \[\(line\.task && line\.task\.stage !== 'notStarted' \? line : \{\s*\.\.\.line, right: notStarted, owe: false, end: \{ kind: 'state', text: notStarted \},/);
  assert.doesNotMatch(list, /LightBulbIcon/);
  // The words.
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  assert.equal(catalog['boardList.group.backlog'], undefined, 'no Not started group any more');
  assert.equal(catalog['boardList.progress.notStarted_one'], undefined);
  assert.equal(message('project:boardList.notStarted'), 'Not started');
  assert.equal(message('project:boardList.waiting.notStarted', { count: 67 }), '67 not started');
  // 10 Dec 2026: a row waiting on one person ends in their @handle alone, without the reason.
  assert.equal(message('project:boardList.waits.handle', { who: 'jo' }), '@jo');
  assert.equal(message('project:boardList.waits.someone'), 'Waiting on someone');
  for (const gone of ['waits.plan', 'waits.question', 'waits.decide', 'waits.detail', 'waits.plain']) assert.equal(catalog[`boardList.${gone}`], undefined, gone);
  assert.match(list, /text: end\.who\s*\?\s*t\('project:boardList\.waits\.handle', \{ who: end\.who \}\)\s*:\s*t\('project:boardList\.waits\.someone'\),/);
  // 9 Dec 2026: the old Workshop's band head, which spoke these, is gone.
  assert.equal(catalog['boardList.waiting.spoken'], undefined);
  assert.equal(catalog['boardList.waiting.spokenNotStarted'], undefined);
  // Which rows are not started is still the model's one rule.
  const m = loadTsx(MODEL);
  const g = m.groupAll({ entries: m.entriesOf(cols({ issues: [request(21)], inprogress: [change(9, 20)] })), needs: [] });
  assert.deepEqual(keys(g.backlog), ['issue:21']);
});

test('the old Workshop is gone (9 Dec 2026): no Settings switch, no ?newWorkshop=0, and the Workshop place is its list', () => {
  // The new Workshop was everyone's from 1 Dec 2026; `?newWorkshop=0` kept the
  // old one for one visit until after 8 Dec 2026, and went with its code.
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/lib/new-workshop.ts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/dev-board/workshop/front-page.tsx')), false);
  const appView = read('public/js/app-view.js');
  assert.doesNotMatch(appView, /NEW_WORKSHOP_KEY|_newWorkshop\(|searchParams.*newWorkshop|get\(.newWorkshop.\)/);
  // The switch is gone from Experimental; Advanced mode stays.
  const section = read('frontend/src/features/settings/sections/experimental.tsx');
  assert.match(section, /<InterfaceModeControl \/>/);
  assert.doesNotMatch(section, /NewWorkshopControl/);
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/settings/new-workshop-control.tsx')), false);
  assert.equal(JSON.parse(read('frontend/locales/en/settings.json'))['experimental.newWorkshop.label'], undefined);
  const check = JSON.parse(read('dapp.json')).tests.find((t) => t.id === 'settings-interface-mode');
  assert.match(check.expectSelector, /:not\(:has\(\[data-new-workshop\]\)\)/, 'the check holds that the switch is gone');

  // The Workshop place is All items, the list.
  const AppView = loadAppView();
  assert.equal(AppView._canonicalPlace('workshop'), 'all');
  assert.equal(AppView._canonicalPlace('needs'), 'needs');
  assert.match(read('public/js/app-view.js'), /_landOnTab\(slug, tab\) \{\n\s*const key = AppView\._isWorkshopPlace\(tab\) \? AppView\._canonicalPlace\(tab\) : 'status';/, 'a door to the Workshop lands on it');
  const { canonicalTab, pageParent } = loadTsx(WORKSHOP);
  assert.equal(canonicalTab('workshop'), 'all');
  assert.equal(pageParent('all'), 'status', 'it is the Workshop, a place, up to the hub');
  assert.equal(pageParent('bot'), 'workshop');
  const ws = read(WORKSHOP);
  assert.doesNotMatch(ws, /<PageBack|data-board-yours|newWorkshop|WorkshopFront/, 'no way back, no Only your work box, no front page');
  assert.match(ws, /data-ws-new=\{tab === 'all' \? '' : undefined\}/);
  // 14 Dec 2026: the Board's quiet row went with the board; the List draws
  // Private requests as a section (tests/workshop-private-list.test.js).
  assert.doesNotMatch(ws, /PrivateRequestsDoor/, 'no Private requests row under the list');
  assert.match(ws, /onAll=\{\(\) => \{ openCard\('done'\); openTab\('workshop'\); \}\}/, 'the hub\'s All in Workshop opens Done');
});

test('Yours is the one switch for your own work on the list (30 Nov 2026)', () => {
  // 14 Dec 2026: the Board/List choice and the prefs it was kept in went with
  // the board; Yours is the list's own narrowing.
  const AppView = loadAppView();
  AppView._kanbanFilters = { ...AppView._defaultKanbanFilters(), yours: true };
  assert.equal('assignedToMe' in AppView._defaultKanbanFilters(), false);
  AppView._viewerUsername = () => 'me';
  const view = AppView._kanbanFilterView();
  assert.deepEqual(plain(view.quick), { yours: true });
  assert.equal(view.yours, true);
  AppView._toggleKanbanQuickFilter('assignedToMe');
  assert.equal(AppView._kanbanFilters.assignedToMe, undefined, 'a press on a key that is not offered does nothing');
  const strip = read('frontend/src/features/dev-board/kanban-filters.tsx');
  assert.match(strip, /QUICK_FILTERS\.filter\(\(\{ key \}\) => key in quick\)/, 'the strip draws what the board publishes');
  assert.match(strip, /const fits = measuredFits;/, 'and keeps Yours on a phone');
  assert.doesNotMatch(read('frontend/src/features/dialogs/board-filters.tsx'), /board-filters-assignedtome/);
  const list = read(LIST);
  // Yours narrows the list's rows and the cards stay as they were.
  assert.match(list, /const yoursOn = signedIn && !!filters\.yours;/);
  assert.match(list, /const narrowed = filtering \|\| yoursOn;/);
  assert.equal(message('project:boardList.card.yoursNone'), 'Nothing of yours here');
});

test('the new Workshop\'s sections: each rests as its name and its number, and opens in place (30 Nov 2026; the card form went 11 Dec 2026)', () => {
  const o = loadTsx('frontend/src/features/dev-board/list/open-cards.ts');
  assert.deepEqual({ ...o.DEFAULT_OPEN }, { needs: true, others: false, progress: false, done: false });
  // 11 Dec 2026: In progress and Done are the tray now, and only a save made since it opens them:
  // Done left open before the tray opens nothing (./list-tray.tsx starts shut for everyone).
  assert.deepEqual({ ...o.storedOpen('{"needs":false,"done":true,"x":1,"others":"yes"}') }, { needs: false, others: false, progress: false, done: false });
  assert.deepEqual({ ...o.storedOpen('{"needs":false,"progress":true,"done":true,"tray":1}') }, { needs: false, others: false, progress: true, done: true });
  assert.deepEqual({ ...o.storedOpen('{"needs":true,"others":true,"done":true,"tray":"1"}') }, { needs: true, others: true, progress: false, done: false }, 'the mark is the number the store writes');
  assert.deepEqual(JSON.parse(o.savedOpen({ needs: true, others: false, progress: false, done: true })), { needs: true, others: false, progress: false, done: true, tray: 1 });
  assert.deepEqual({ ...o.storedOpen(o.savedOpen({ needs: false, others: true, progress: true, done: true })) }, { needs: false, others: true, progress: true, done: true }, 'what is saved now reads back as it was');
  assert.match(read('frontend/src/features/dev-board/list/open-cards.ts'), /window\.localStorage\.setItem\(key, savedOpen\(open\)\)/, 'every save carries the mark');
  assert.deepEqual({ ...o.storedOpen('not json') }, { ...o.DEFAULT_OPEN });
  assert.equal(o.cardsAsked(''), null);
  assert.deepEqual({ ...o.cardsAsked('?cards=progress,done,nope') }, { needs: false, others: false, progress: true, done: true });
  assert.match(read('frontend/src/features/dev-board/list/open-cards.ts'), /const KEY = 'devBoardCardsOpen';/);

  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /<h3 className="m-0">\s*\{toggles \? \(\s*<button\s+type="button"\s+className=\{headClass\}\s+aria-expanded=\{said\}/);
  // 17 Dec 2026 (TWO STOPS): a section's head says what is drawn; Done's summary row in the tray says where it is going.
  assert.match(card, /const said = summary && toward != null \? toward && toggles : shown;\s*const headClass = summary \? 'board-card-head board-card-sum' : 'board-card-head';/);
  assert.match(card, /const shown = !loading && some && \(open \|\| held\);\s*const toggles = !loading && some && !held;/);
  // 10 Dec 2026: the Communities page's cards are a card of their own now (../communities/summary-card.tsx).
  assert.doesNotMatch(card, /href|data-board-card-door/, 'a list\'s card always opens in place');
  // 11 Dec 2026: no pictures and no faces beside the number: the old card form's deck went with it.
  assert.doesNotMatch(card, /<Peek|<Faces|PEEK_MAX|DECK_MAX/);
  assert.match(card, /<section data-ai-list=\{list\} data-board-list-group=\{id\}>/);

  const m = loadTsx(MODEL);
  const item = (key, end) => ({ key, entry: null, line: null, end });
  assert.deepEqual({ ...m.needsTally([
    item('need:proposal:4', { kind: 'line' }), item('issue:9', { kind: 'vote' }), item('plan:12', { kind: 'line' }),
    item('issue:3', { kind: 'yours', why: 'plan' }), item('named:44', { kind: 'line' }), item('decide:5', { kind: 'line' }),
  ]) }, { votes: 2, plans: 2, replies: 1, other: 1 });
  assert.equal(m.waitsOn([item('a', { kind: 'waits', why: 'plan', who: 'jo' }), item('b', { kind: 'waits', why: null, who: 'jo' })]), 'jo');
  assert.equal(m.waitsOn([item('a', { kind: 'waits', why: 'plan', who: 'jo' }), item('b', { kind: 'waits', why: null, who: 'sam' })]), null);
  assert.equal(message('project:boardList.card.needs.votes', { count: 2 }), '2 votes');
  assert.equal(message('project:boardList.card.others.on', { count: 1, who: 'jo' }), '1 waiting on @jo');
  assert.equal(message('project:boardList.card.done.quiet', { count: 41 }), 'None this week · 41 before');

  const list = read(LIST);
  assert.match(list, /\/\/ ── The board's rows, a card a section, what needs you first/);
  assert.match(list, /<div id="dev-board-list" className="board-list" data-board-list="all" data-board-list-look="cards">/);
  assert.match(list, /const doneCount = filtering \? doneLines\.length : yoursOn \? yoursDone\.week : week \?\? total;/, 'Done\'s number is this week\'s merges, of yours with Yours ticked');
  // 1 Dec 2026 (one task list): the cards are drawn once (task-cards.tsx), every card held open by the one flag.
  assert.match(list, /narrowed=\{filtering\}/, 'while the filter bar narrows the list, every card with a match is open');
  // 11 Dec 2026: In progress and Done are in the tray, open while it is (./list-tray.tsx).
  const cardsSrc = read('frontend/src/features/dev-board/list/task-cards.tsx');
  // 17 Dec 2026 (TWO STOPS, ./list-tray.tsx): the tray's as it is drawn, open while it is; Done is its summary row, held unfolded by a match.
  assert.equal((cardsSrc.match(/held=\{inTray \? inTray\.open : narrowed\}/g) || []).length, 1, 'the list\'s cards, held open by a match; the tray\'s by the tray');
  assert.equal((cardsSrc.match(/held=\{drawn\.open && doneHeld\}/g) || []).length, 1, 'and Done, in the tray, while a match holds it unfolded');
  // Picture rows.
  assert.match(list, /pic: b\.pic \|\| \(beside \? undefined : null\),/);
  assert.match(list, /project: '',/);
  assert.match(read('frontend/src/features/ai/lists.tsx'), /if \(pic !== undefined\) \{/);
  const AppView = loadAppView();
  assert.equal(AppView._briefPicture('issue', { shots: {} }), null, 'a request filed without a screenshot has no picture');
  // A request filed from a captured screen: its own screenshot, by id, from this origin.
  assert.equal(AppView._briefPicture('issue', { body: 'It breaks.\n\n**Screenshot:**\n![Screenshot](https://app.onhomeroom.com/issue-images/123)' }), '/issue-images/123');
  assert.equal(AppView._briefPicture('issue', { body: '![Screenshot 1](https://app.onhomeroom.com/issue-images/45#pin=0.4,0.3&note=x)' }), '/issue-images/45');
  assert.equal(AppView._briefPicture('issue', { body: '![a](https://elsewhere.example/x.png) ![b](https://h/issue-images/9abc)' }), null, 'nothing else, and nothing from another kind of address');
  assert.equal(AppView._briefPicture('proposal', {}), null);
  const css = read('public/css/app.css');
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list\[data-board-list-look="cards"\]\) \.ai-lists \[data-ai-line\] > \.ai-row-pic \{/, 'the picture rows are scoped to the cards');
  assert.match(css, /\/\* Under 520px of list, Show less is its chevron alone\. \*\/\n@container ai-list \(max-width: 519\.98px\) \{\n  html:root :is\(#ai-screen, #dev-board-list\) \.board-card-less \{ font-size: 0; gap: 0; \}\n\}/, 'on a phone Show less is its chevron');
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar \.dev-ws-search \{ order: 3; flex-basis: 160px; min-width: 140px; max-width: none; \}/, 'the search starts the head\'s second line');
});

test('the new Workshop\'s follow-ups: one Show more in Done, its earlier weeks, a glyph where there is no picture, and the app\'s own search (30 Nov 2026)', () => {
  const d = loadTsx('frontend/src/features/dev-board/list/done-weeks.tsx');
  // Monday 30 Nov 2026, 18:00 UTC.
  const now = Date.UTC(2026, 10, 30, 18);
  assert.equal(d.weekStartUtc(now), Date.UTC(2026, 10, 30));
  assert.equal(d.weekStartUtc(Date.UTC(2026, 10, 29, 23)), Date.UTC(2026, 10, 23), 'a Sunday is the week before');
  const line = (key) => ({ key });
  const items = [
    { line: line('a'), at: now - 3600000 },
    { line: line('b'), at: now - 7200000 },
    { line: line('c'), at: Date.UTC(2026, 10, 29, 12) },
  ];
  // This week's rows; the pager reads on only while the oldest read is still this week's.
  assert.deepEqual(d.doneRows(items, false, true, now).lines.map((l) => l.key), ['a', 'b']);
  assert.equal(d.doneRows(items, false, true, now).more, false, 'last week is read already: this week is whole');
  assert.equal(d.doneRows(items.slice(0, 2), false, true, now).more, true);
  assert.equal(d.doneRows(items.slice(0, 2), false, false, now).more, false);
  // Narrowed, every match, no weeks.
  assert.deepEqual(d.doneRows(items, true, true, now).lines.map((l) => l.key), ['a', 'b', 'c']);
  const weeks = [
    { key: 'thisWeek', live: true, startMs: Date.UTC(2026, 10, 30), endMs: now },
    { key: 'lastWeek', live: false, startMs: Date.UTC(2026, 10, 23), endMs: Date.UTC(2026, 10, 30) },
  ];
  assert.deepEqual(d.earlierWeeks(weeks, now).map((w) => w.key), ['lastWeek']);
  assert.equal(d.DONE_WEEKS_FIRST, 3);
  const src = read('frontend/src/features/dev-board/list/done-weeks.tsx');
  assert.match(src, /callAppView\('loadMoreMerged'\);/, 'one press reads on once what is read runs out');
  assert.match(src, /<BandRows lines=\{drawn\} first=\{Infinity\} lift=\{false\} since=\{since\} \/>/, 'the band draws no Show more of its own');
  assert.match(src, /<WeekRow key=\{week\.key\} week=\{week\} onOpen=\{\(\) => onWeek\?\.\(week\)\} \/>/);
  assert.equal(message('project:boardList.done.weeksHeading'), 'Earlier weeks');
  assert.equal(message('project:boardList.done.allEarlier'), 'All earlier weeks');
  const list = read(LIST);
  assert.doesNotMatch(list, /doneFoot/, 'no second pager under Done');
  // The week pages open inside the new Workshop, its list giving them its place.
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /const weekPages = tab === 'all';/);
  assert.match(workshop, /\{weekPages && weekUp \? \(\s*<WeekPage/);
  assert.match(workshop, /\{tab === 'all' && !\(frontPage \|\| weekUp\) \? \(/);

  // A row with no picture frames its glyph.
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /\{src \? <img src=\{src\} alt="" loading="lazy" decoding="async" \/> : <GlyphTile glyph=\{glyph\} \/>\}/);
  assert.match(list, /glyph: entryGlyph\(item\),/);
  const g = loadTsx('frontend/src/features/ai/glyph-tile.tsx');
  assert.deepEqual(Object.keys(g.GLYPH_ICON).sort(), ['again', 'ballot', 'bubble', 'camera', 'chat', 'check', 'clock', 'code', 'cog', 'eye', 'hand', 'lock', 'play', 'reply', 'upload', 'warning', 'x']);

  // The search is the app's own field: its glyph in a pill, the field keeping its id.
  const strip = read('frontend/src/features/dev-board/kanban-filters.tsx');
  assert.match(strip, /<label className="dev-ws-search" data-kanban-search-box="">\s*<SearchIcon className="dev-ws-search-glyph" aria-hidden="true" \/>\s*\{search\}/);
  assert.match(strip, /box\.id === 'dev-kanban-search' \|\| box\.dataset\.kanbanSearchBox !== undefined \? SEARCH_MIN_PX/, 'measured as the field was');
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-ws\[data-ws-new\] \.dev-ws-allbar \.dev-ws-search \{[^}]*border-radius: 9999px; background: var\(--one-surface\);[^}]*box-shadow: inset 0 0 0 1px var\(--one-field-line\);/);
});

test('the old card form is gone (11 Dec 2026): no deck, faces, facts bar, label or week chart, and nothing left to style them', () => {
  // From 30 Nov to 9 Dec each section was a card: a big number, a line of facts
  // with a dot and a bar for each, a deck of pictures or faces, and Done's
  // week as a bar chart. The quiet list (10 Dec) left all of that out, and only
  // a cold load that hydrated without the List's data-ws-view still drew it
  // (tests/ai-cold-entry-browser.test.js). The pieces went with their rules.
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  for (const gone of ['function Peek', 'function Faces', 'function Facts', 'function FactsBar', 'function BarTip', 'function Days', 'deckCard', 'peekLines', 'board-card-icon', 'data-board-card-look', 'data-board-card-quiet']) {
    assert.ok(!card.includes(gone), `list-card.tsx has no ${gone}`);
  }
  // What stays: the head's number, its name with one tag, its words for a screen reader, its line, and the fold.
  // (11 Dec 2026: and who it is for, where a section says so: Private requests' "admins only", ./private-card.tsx.)
  assert.match(card, /<span className="board-card-top">\s*<span className="board-card-name">\s*<span className="truncate" aria-hidden="true">\{name\}<\/span>\s*\{!loading && badge \? <StateTag state=\{badge\.state\} className="board-card-badge" data-board-card-badge="">\{badge\.text\}<\/StateTag> : null\}\s*\{aside \? <span className="board-card-aside" data-board-card-aside="">\{aside\}<\/span> : null\}\s*<\/span>\s*<span className="sr-only">\{spoken\}<\/span>\s*<span className="board-card-line" data-board-card-line="">\{line\}<\/span>/);
  assert.doesNotMatch(card, /dc-status-spinner-arc|board-card-live/, 'no turning mark beside In progress (30 Nov 2026: it never stopped)');
  // The line still says what a section is made of, in the one set of rules' words (the page's checks read it).
  const shared = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(shared, /line=\{settled \? \(lines\.length \? sentence\(key, lines\) : key === 'others' \? '' : none\(key\)\) : reading\(key\)\}/);
  assert.doesNotMatch(shared, /cardPeople|people=|facts=|peeks=|look=|Icon/);
  assert.match(read('frontend/src/features/dev-board/list/task-model.ts'), /return out\.filter\(\(f\) => f\.n > 0\);/, 'a kind with none is not a fact');
  assert.match(shared, /const fresh = newCount\(lines\);/, 'new since your last visit to this list, the tab\'s own mark (tests/workshop-new-since.test.js)');
  assert.equal(message('project:boardList.card.fresh', { count: 2 }), '2 new');
  assert.equal(message('project:boardList.card.today', { count: 3 }), '3 today');
  for (const id of ['project:boardList.card.day', 'project:boardList.card.dayUnread', 'project:boardList.card.people.needs', 'project:boardList.card.people.more']) {
    assert.throws(() => message(id, { count: 1, day: 'Monday', people: '@jo' }), /No English catalog entry/, `${id} went with the card form`);
  }
  // Neither list hands the cards a deck, faces or days any more.
  const list = read(LIST);
  const lists = read('frontend/src/features/ai/lists.tsx');
  for (const src of [list, lists]) assert.doesNotMatch(src, /doneDays|\bpeeks:|\bdays:|look="workshop"/);
  assert.doesNotMatch(list, /board-list-status|live=\{/, 'the Done card carries no deployment line');
  const d = loadTsx('frontend/src/features/dev-board/list/done-weeks.tsx');
  assert.equal(d.doneDays, undefined);
  assert.equal(loadTsx('frontend/src/features/dev-board/list/task-model.ts').cardPeople, undefined);
  assert.doesNotMatch(read('frontend/src/features/ai/lines.ts'), /\n\s+who: /, 'no row carries who made it for the faces');
  // And app.css has no rule left for any of them.
  const css = read('public/css/app.css');
  for (const sel of ['.board-card-peek', '.board-card-face', '.board-card-bar', '.board-card-days', '.board-card-day', '.board-card-tip', '.board-card-fact', '.board-card-key', '.board-card-icon', 'data-board-card-look', 'data-board-card-quiet', '--board-card-tone', '--board-card-shade']) {
    assert.ok(!css.includes(sel), `app.css has no ${sel}`);
  }
  // The quiet list still leaves the line out, but where a section is empty.
  assert.match(css, /#dev-board-list \.board-card-head :is\(\.board-card-line\) \{ display: none; \}/);
});

test('beside the list, the line between it and its column shows its grip: the column has no box to clip it (30 Nov 2026)', () => {
  const css = read('public/css/app.css');
  const rule = css.slice(css.indexOf('html:root body:has(.dev-ws[data-ws-view="list"]) > .dev-ws-side:not(.dev-ws-side-empty) {'));
  assert.match(rule.slice(0, rule.indexOf('\n}') + 2), /overflow: visible;\n\}$/, 'the standard look\'s `body > .dev-ws-side { overflow: hidden }` hid the grip in the gap');
  // The grip stands in the gap before the column's edge, outside its box.
  assert.match(css, /\.dev-ws-side-divider \{\s*position: absolute;\s*top: 0;\s*bottom: 0;\s*inset-inline-start: -28px;/);
});

test('the line beside the list centres its grip in the gap the reader sees, the chat\'s head card included (30 Nov 2026)', () => {
  const src = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(src, /panel\.querySelectorAll<HTMLElement>\('#gc-thread-bar \.messages-thread-header, #gc-thread-head, \.ai-main-pane \.messages-thread-header'\)\)\s*\.map\(\(node\) => node\.getBoundingClientRect\(\)\)\s*\.find\(\(rect\) => rect\.width > 0\)/,
    'the chat column beside the list stands in from its box as an item page\'s pill does, so its head card is the edge');
});

test('the line beside the list snaps the list away as the bot tab\'s does, under the Workshop\'s own key (1 Dec 2026)', () => {
  // One snap rule for both dividers (side-panel/resize.ts).
  const resize = loadTsx('frontend/src/features/side-panel/resize.ts');
  assert.equal(resize.snapsAway(resize.SNAP_PX), false, 'at the snap point the list stays');
  assert.equal(resize.snapsAway(resize.SNAP_PX + 1), true, 'past it, the list goes');
  assert.equal(resize.snapsBack(resize.SNAP_PX + 1), true);
  assert.equal(resize.snapsBack(resize.SNAP_PX - 10), false);
  const tab = read('frontend/src/features/side-panel/side-panel.tsx');
  assert.match(tab, /if \(!snapsBack\(\(e\.clientX - base\) \* dirSign\(\)\)\) return;/, 'the tab asks the same rule to come back');
  assert.match(tab, /if \(snapsAway\(raw - b\.max\)\) \{/, 'and to go');

  const divider = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(divider, /if \(snapsAway\(\(compactNow\(\) \? COMPACT_MIN : LIST_MIN\) - raw\)\) \{\s+flushSync\(\(\) => \{ setWsListClosed\(true\); \}\);/,
    'past the list\'s floor (360px, 260px in a compact card) by the snap distance, the list goes');
  assert.match(divider, /if \(!snapsBack\(\(e\.clientX - \(d\.collapseX \?\? d\.startX\)\) \* sign\)\) return;\s+flushSync\(\(\) => \{ setWsListClosed\(false\); \}\);/,
    'dragged back out by it, the list returns and the drag carries on');
  assert.match(divider, /if \(d\.moved && !d\.collapsed\) keepListWidth\(\);/, 'a drag that put the list away chose no width');
  assert.match(divider, /const min = compactNow\(\) \? COMPACT_MIN : LIST_MIN;\s+if \(e\.key === narrow && now <= min \+ 1\) \{\s+e\.preventDefault\(\);\s+setWsListClosed\(true\);/,
    'one more arrow press at the floor puts it away, as on the tab');
  assert.match(divider, /if \(wsListHidden\(\)\) \{\s+if \(e\.key === widen\) \{\s+e\.preventDefault\(\);\s+(?:\/\/[^\n]*\n\s+)?restoreWsList\(\);/,
    'the arrow back brings it back (closing a preview it stepped aside for, tests/workshop-preview-column.test.js)');
  assert.match(divider, /aria-valuetext=\{hidden \? t\('agent:sidePanel\.listHidden'\) : undefined\}/, 'the tab\'s words for the hidden list');
  assert.match(divider, /const reset = \(\) => \{\s+\/\/[^\n]*\n\s+setWsListClosed\(false\);/, 'a double-click brings it back too');

  // The choice: this device's, under the Workshop's own key, shown only while a divider is drawn.
  const store = new Map();
  global.window = { localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
  try {
    const ws = loadTsx('frontend/src/features/dev-board/workshop/list-closed.ts');
    assert.equal(ws.WS_LIST_CLOSED_KEY, 'homeroom:ws-side-list-closed');
    assert.equal(resize.AI_LIST_CLOSED_KEY, undefined, 'the tab\'s own went with its shell (10 Dec 2026)');
    ws.setWsListClosed(true);
    assert.equal(store.get('homeroom:ws-side-list-closed'), '1');
    assert.equal(ws.wsListHidden(), false, 'no divider drawn: nothing hides');
    const leave = ws.drawWsDivider();
    assert.equal(ws.wsListHidden(), true);
    assert.equal(ws.WS_LIST.shows(), true, 'the column\'s heads offer the way back');
    leave();
    assert.equal(ws.wsListHidden(), false, 'the choice waits while no divider is drawn');
    ws.WS_LIST.restore();
    assert.equal(store.has('homeroom:ws-side-list-closed'), false);
  } finally {
    delete global.window;
  }

  // The way back is the tab's own control, in the chat's heads and the item's page.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /<ListScopeContext\.Provider value=\{WS_LIST\}>/, 'the chat\'s heads bring back the Workshop\'s list');
  const scope = read('frontend/src/features/ai/list-closed.ts');
  // 10 Dec 2026: everywhere else there is no list beside the thread to bring back.
  assert.match(scope, /export const ListScopeContext = createContext<ListScope>\(NO_LIST\);/, 'no list everywhere else');
  assert.match(divider, /className=\{`messages-thread-action messages-thread-back \$\{className\}`\.trim\(\)\}[\s\S]*?aria-label=\{t\('agent:sidePanel\.showList'\)\}[\s\S]*?<ListBulletIcon aria-hidden="true" \/>/,
    'the bot tab\'s button, look and words');
  const css = read('public/css/app.css');
  assert.match(css, /html\[data-ws-list-closed\] body #dev-workshop \{ visibility: hidden; \}/);
  assert.match(css, /html:root\[data-ws-list-closed\] body > \.dev-ws-side \{\s+inset-inline-start: calc\(var\(--dev-ws-side-start\) \+ var\(--platform-gutter, 0px\) \+ 24px - 12px\);/,
    'the column takes the Workshop\'s width');
  assert.match(css, /html\[data-ws-list-closed\] \.dev-ws-side \.dev-thread-show-list \{ display: inline-flex; \}/);
});



test('the list\'s head is a card of its own in every state: thread open, pinned, any width (1 Dec 2026)', () => {
  const css = read('public/css/app.css');
  const LIST = 'html:root #dev-workshop .dev-ws\\[data-ws-tab="all"\\]\\[data-ws-view="list"\\]';
  const PINNED = `${LIST}\\[data-ws-head-pinned\\] \\.dev-ws-pane-head`;
  // Rounded on all four corners, and the bands at its own edges, with no
  // `:not([data-ws-side-open])` or `:not([data-ws-head-pinned])` gate: those
  // gates are what squared its foot and inset the bands once a row was open.
  assert.match(css, new RegExp(`\\n${LIST} \\{ --ws-head-gap: 8px; \\}`));
  assert.match(css, new RegExp(`\\n${LIST} \\.dev-ws-pane-head \\{ border-radius: var\\(--wip-card-radius\\); \\}`));
  assert.match(css, new RegExp(`\\n${LIST} :is\\(\\.dev-ws-pane-body, \\.dev-ws-board\\) \\{ padding-inline: 0; \\}`));
  // Pinned it keeps its corners: the card is its ::before, on a strip of the
  // page's own ground (::after) that reaches the gap above and below it.
  assert.match(css, new RegExp(`\\n${PINNED} \\{\\s*background-color: transparent;\\s*box-shadow: none;\\s*\\}`));
  assert.match(css, new RegExp(`\\n${PINNED}::before \\{\\s*z-index: -1;\\s*inset: 0;\\s*border-radius: inherit;\\s*background-color: var\\(--wip-card-bg\\);\\s*\\}`));
  assert.match(css, new RegExp(`\\n${PINNED}::after \\{\\s*z-index: -2;\\s*inset: calc\\(-1 \\* var\\(--ws-head-gap\\)\\) 0;\\s*background: var\\(--home-wallpaper, var\\(--home-ground\\)\\);\\s*background-attachment: fixed;\\s*\\}`));
  assert.match(css, /\nhtml\[data-browser-scroller\] #dev-workshop \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\]\[data-ws-head-pinned\] \.dev-ws-pane-head::after \{\s*background: var\(--home-ground\);\s*\}/,
    'where the document scrolls the body draws only its ground, so the strip does too');
  // Each sticky offset the head rests at is restated for the List with the
  // gap added, so the strip has room above it; the Board's are left as they are.
  const at = (q) => css.indexOf(q);
  const head = `${LIST} \\.dev-ws-pane-head \\{ top: calc\\(`;
  // From 700px unconditioned (dev-workshop.test.js holds that breakpoint to one block), then the narrower windows.
  assert.match(css, new RegExp(`\\n${head}var\\(--ws-pin-top, 0px\\) \\+ var\\(--dev-ws-head-top, 0px\\) \\+ var\\(--ws-head-gap\\)\\); \\}\\n@media \\(max-width: 699\\.98px\\) \\{\\s*(?:[^\\n{}]*#ai-screen[^\\n{}]*,\\n\\s*)?${head}var\\(--ws-band-top\\) \\+ 18px \\+ var\\(--ws-head-gap\\)\\); \\}\\s*\\}`));
  assert.match(css, new RegExp(`@media \\(min-width: 700px\\) and \\(max-width: 767\\.98px\\) \\{\\s*(?:[^\\n{}]*#ai-screen[^\\n{}]*,\\n\\s*)?${head}var\\(--ws-pin-top, 0px\\) - 15px \\+ 18px \\+ var\\(--ws-head-gap\\)\\); \\}\\s*\\}`));
  assert.match(css, /@media \(min-width: 768px\) \{\s*(?:[^\n{}]*#ai-screen[^\n{}]*,\n\s*)?html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.dev-ws-pane-head \{ top: calc\(var\(--ws-pin-top, 0px\) \+ var\(--ws-head-gap\)\); \}\s*\}/);
  const restated = at('#dev-workshop .dev-ws[data-ws-tab="all"] .dev-ws-pane-head {\n    top: var(--ws-pin-top, 0px);');
  assert.ok(restated > 0, 'the rule the widest offset restates');
  assert.ok(at('[data-ws-view="list"] .dev-ws-pane-head { top: calc(var(--ws-pin-top, 0px) + var(--ws-head-gap)); }') > restated, 'each after the rule it restates');
  // The Board keeps its pane: the list's rules come after the board's and name the list view.
  assert.ok(css.indexOf(`html:root #dev-workshop .dev-ws[data-ws-tab="all"][data-ws-view="list"] { --ws-head-gap: 8px; }`)
    > css.indexOf('#dev-workshop.dev-ws-has-board .dev-ws[data-ws-head-pinned] .dev-ws-pane-head {'), 'after the board\'s pinned head');
  assert.doesNotMatch(css, /\.dev-ws\[data-ws-tab="all"\]:not\(\[data-ws-view/, 'the Board view is not touched');
});

test('Yours narrows the rows and leaves every shut section as it was: Done keeps its tag, and says this week (1 Dec 2026)', () => {
  const list = read(LIST);
  const body = list.slice(list.indexOf('// ── The board\'s rows, a card a section'));
  // Only the filter bar's search and filters narrow how the sections are drawn.
  assert.match(body, /badge: !loading && !doneCol\?\.pending && !filtering && liveToday \?/, 'Yours keeps "3 today"');
  assert.match(body, /narrowed=\{filtering\}/, 'the open sections are not held open by Yours');
  assert.doesNotMatch(body, /badge:[^\n]*!narrowed/, 'no shut section\'s tag turns off for Yours');
  assert.match(body, /const doneSaid = yoursOn \? yoursDone\.said : /);

  // Done's line with Yours ticked: this week's, never everything ever.
  const d = loadTsx('frontend/src/features/dev-board/list/done-weeks.tsx');
  const now = Date.UTC(2026, 11, 1, 15); // Tuesday 1 Dec 2026
  const mine = [
    { line: { key: 'a' }, at: Date.UTC(2026, 11, 1, 9) },
    { line: { key: 'b' }, at: Date.UTC(2026, 10, 30, 9) },
    ...Array.from({ length: 363 }, (_, i) => ({ line: { key: `old${i}` }, at: Date.UTC(2026, 10, 20) - i * 3600000 })),
  ];
  const head = d.yoursDoneHead(mine, false, now);
  assert.equal(head.week, 2, 'the number is this week\'s, not 365');
  assert.deepEqual(head.said, { id: 'project:boardList.card.done.week', values: { count: 2 } });
  assert.equal(message('project:boardList.card.done.week', { count: 2 }), 'went live this week');
  const quiet = d.yoursDoneHead(mine.slice(2), true, now);
  assert.equal(quiet.week, 0);
  assert.deepEqual(quiet.said, { id: 'project:boardList.card.done.quietMore', values: { count: 363 } });
  assert.equal(message('project:boardList.card.done.quietMore', { count: 363 }), 'None this week · 363+ before');
  assert.deepEqual(d.yoursDoneHead(mine.slice(2), false, now).said.id, 'project:boardList.card.done.quiet');
  // And the rows are yours, this week's.
  assert.deepEqual(d.doneRows(mine, false, false, now).lines.map((l) => l.key), ['a', 'b']);
});

test('a vote saved here settles a board row the read predates (#7510, the card\'s own rule)', () => {
  const { rowVoteOf } = loadTsx(LIST);
  const voteCard = (id, n, specs = {}) => {
    const key = `proposal:${id}`;
    const actions = [
      {
        key: 'yes', label: 'Yes', cls: `gc-vote-btn-yes${specs.yesActive ? ' gc-vote-active' : ''}`,
        act: { fn: 'castVote', args: [id, 'yes', specs.epoch ?? 2] }, ...(specs.uncounted ? { uncounted: true } : {}),
        ...(specs.advisory ? { advisory: true } : {}),
      },
      {
        key: 'no', label: 'No', cls: `gc-vote-btn-no${specs.noActive ? ' gc-vote-active' : ''}`,
        act: { fn: 'castVote', args: [id, 'no', specs.epoch ?? 2] },
      },
    ];
    return {
      key,
      col: 'inreview',
      thread: `c:${id}`,
      ref: null,
      row: {
        t: 'card', key,
        card: {
          key, attrs: { 'data-proposal-row': String(id) }, title: { text: key }, actions,
          pill: { state: { key: 'approvals', yes: 1, no: 0, majority: 3, label: '1/3' } },
        },
        brief: brief({ n, stage: 'vote', vote: { yes: 1, need: 3, ask: true } }),
      },
    };
  };
  const t = (id, values) => (values ? `${id}:${values.yes}` : id);
  const saved = (vote, epoch = 2) => ({ 9141: { vote, epoch, seq: 1 } });
  const plain = voteCard(9141, 41);
  // The row read before the vote: no side, 1 of 3. The saved yes moves both.
  assert.deepEqual(rowVoteOf(plain, {}, t), { mine: null, yes: 1, need: 3, answered: false });
  assert.deepEqual(rowVoteOf(plain, saved('yes'), t), { mine: 'yes', yes: 2, need: 3, answered: true });
  assert.deepEqual(rowVoteOf(plain, saved('no'), t), { mine: 'no', yes: 1, need: 3, answered: true });
  // A vote at another epoch is a round the row has moved past: it asks again.
  assert.deepEqual(rowVoteOf(plain, { 9141: { vote: 'yes', epoch: 3, seq: 1 } }, t),
    { mine: null, yes: 1, need: 3, answered: false });
  // The row already shows the same side: not counted twice.
  const saidYes = voteCard(9141, 41, { yesActive: true });
  assert.deepEqual(rowVoteOf(saidYes, saved('yes'), t), { mine: 'yes', yes: 1, need: 3, answered: true });
  // An uncounted or advisory vote moves the face, not the count.
  assert.deepEqual(rowVoteOf(voteCard(9141, 41, { uncounted: true }), saved('yes'), t),
    { mine: 'yes', yes: 1, need: 3, answered: true });
  assert.deepEqual(rowVoteOf(voteCard(9141, 41, { advisory: true }), saved('yes'), t),
    { mine: 'yes', yes: 1, need: 3, answered: true });
  // Any other row says nothing.
  assert.equal(rowVoteOf({ ...plain, col: 'inprogress' }, saved('yes'), t), null);
  assert.equal(rowVoteOf({ ...plain, row: { ...plain.row, brief: brief({ vote: null }) } }, saved('yes'), t), null);
});

test('a saved vote leaves the List\'s Needs you at once, and its row falls through to In progress (#7510)', () => {
  const m = loadTsx(MODEL);
  const entries = m.entriesOf(cols({
    inreview: [
      change(9141, 41, { vote: { yes: 1, need: 3, ask: true } }),
      change(9144, 44, { vote: { yes: 1, need: 3, ask: true } }),
    ],
  }));
  const needs = [
    { key: 'need:proposal:9141', thread: m.threadOfHref('#app/garden/dev/changes/41', 'garden', entries), vote: true, line: 'L-vote' },
  ];
  const answered = new Set(['proposal:9141']);
  const g = m.groupAll({ entries, needs, answered });
  assert.deepEqual(keys(g.needs), ['proposal:9144'], 'the answered vote leaves Needs you');
  assert.deepEqual(keys(g.review), ['proposal:9141'], 'and is In progress, waiting for approval');
  // Without the set, today's result holds: the tab lists 9141 and the board's own ask 9144.
  const today = m.groupAll({ entries, needs });
  assert.deepEqual(keys(today.needs), ['proposal:9141', 'proposal:9144']);
  assert.deepEqual(keys(today.review), []);
  // The board's own ask for the same change is dropped too.
  const boardOnly = m.groupAll({ entries, needs: [], answered });
  assert.deepEqual(keys(boardOnly.needs), ['proposal:9144']);
  assert.deepEqual(keys(boardOnly.review), ['proposal:9141']);
});

test('the List reads the saved-vote store as its cards do (#7510)', () => {
  const list = read(LIST);
  assert.match(list, /const savedVotes = useStoreState\(voteSavedStore\);/);
  const end = list.slice(list.indexOf('const entryEnd ='), list.indexOf('const entryGlyph'));
  assert.match(end, /const votes = rowVoteOf\(e, savedVotes, t\)!;/);
  assert.match(list, /const myVoteOf = \(item: Item<Line>\): 'yes' \| 'no' \| null => \(item\.entry \? rowVoteOf\(item\.entry, savedVotes, t\)\?\.mine \?\? null : null\);/);
  assert.match(list, /const answered = new Set\(entries\.filter\(\(e\) => rowVoteOf\(e, savedVotes, t\)\?\.answered\)\.map\(\(e\) => e\.key\)\);/);
  // In progress's tag draws the saved vote's count too ("You said yes · 2/3").
  assert.match(list, /return votes && task\.vote \? \{ \.\.\.task, vote: \{ \.\.\.task\.vote, yes: votes\.yes, need: votes\.need \} \} : task;/);
  assert.match(list, /task: taskOf\(item\),/);
  assert.match(list, /const groups = groupAll<Line>\(\{ entries, needs: yourNeeds, filtering, answered \}\);/);
});

test('the Workshop list\'s head card, its sections\' fold and the new chat beside it (9 Dec 2026)', () => {
  // The head card: who this is over the controls, from 768px; the hero scrolls away and the controls pin.
  const head = read('frontend/src/features/dev-board/workshop/workshop-head.tsx');
  assert.match(head, /<div className="dev-ws-headhero" data-ws-head-hero="">/);
  assert.match(head, /onClick=\{\(e\) => toggleSwitcher\('list', e\.currentTarget\)\}/, 'the name is the switch to another community\'s list');
  assert.match(head, /data-ws-back-hub=""/);
  const ws = read(WORKSHOP);
  assert.match(ws, /const headCard = !!\(tab === 'all' && group === 'stage' && listView && slug && signedInViewer\(\)\);/);
  // 10 Dec 2026: the pane is list-pane.tsx's, its hero first, then the sticky head.
  const listPane = read('frontend/src/features/dev-board/list/list-pane.tsx');
  assert.match(listPane, /<section className="dev-ws-pane" data-ws-pane="" \{\.\.\.marks\}>\s*\{hero\}\s*<div className="dev-ws-pane-head">/, 'the hero stands over the sticky head, not in it');
  const pane = ws.slice(ws.indexOf('<ListPane'));
  assert.ok(pane.indexOf('hero={headCard && slug ? (') > 0 && pane.indexOf('<WorkshopHeadHero') < pane.indexOf('bar={('), 'the Workshop\'s hero is its project\'s');
  // 10 Dec 2026: Back to Hub ends the hero's own line, so the controls' line is the filters and the switch alone.
  assert.match(ws, /<WorkshopHeadHero[^>]*\bonHub=\{\(\) => upTab\('status'\)\}/);
  assert.doesNotMatch(pane, /<BackToHub/, 'not in the controls any more');
  assert.match(head, /end=\{onHub \? <BackToHub onHub=\{onHub\} \/> : null\}/);
  assert.match(head, /\{end\}\n\s*<\/div>\n\s*\);\n\}/, 'the hero\'s last child');
  for (const id of ['project:workshop.head.backToHub', 'project:boardList.group.doneWeek']) assert.ok(message(id), id);

  // The sections: their rows folding in and out once opened (every section's since 11 Dec 2026, when the card form went).
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /if \(shown && !unfolded\) setUnfolded\(true\);\s*const mounted = shown \|\| unfolded;/);
  assert.match(card, /className="board-card-fold" data-board-card-body="" data-fold=\{shown \? 'open' : 'shut'\} inert=\{!shown\}/, 'a shut fold cannot be reached');
  const css = read('public/css/app.css');
  assert.match(css, /html:root #dev-board-list \.board-card-fold\[data-fold="shut"\],\nhtml:root #ai-board-list \.board-card-fold\[data-fold="shut"\] \{ grid-template-rows: 0fr; \}/);
  assert.match(css, /html:root #dev-board-list :is\(\.board-card-fold, \.board-card-fold-in\),\n\s*html:root #ai-board-list :is\(\.board-card-fold, \.board-card-fold-in\) \{ transition: none; \}/, 'still for reduced motion');

  // The new chat beside it: one card, About and Agent over the box, the starts under it; the tab keeps its pane.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /<NewThreadLook\.Provider value="workshop">/);
  const pane2 = read('frontend/src/features/messages/new-thread.tsx');
  assert.match(pane2, /const workshop = useContext\(NewThreadLook\) === 'workshop' && docked;/);
  const ask = pane2.slice(pane2.indexOf('<div className="messages-ws-ask-card">'));
  assert.ok(ask.indexOf('{composerBar}') > 0 && ask.indexOf('{composerBar}') < ask.indexOf('className="messages-ws-starts"'), 'the box, then the starts');
  assert.match(pane2, /agent=\{workshop\}/);
  for (const id of ['messages:newThread.workshop.title', 'messages:newThread.builder.chipAgent']) assert.ok(message(id), id);
  // 10 Dec 2026: no line under the question any more, at any width; the tab's and Messages' pane keeps its own.
  assert.doesNotMatch(ask, /messages-ws-ask-sub|newThread\.workshop\.sub/);
  assert.throws(() => message('messages:newThread.workshop.sub'), /No English catalog entry/);
  assert.ok(message('messages:newThread.welcome.sub'), 'the pane\'s line stays');
});

test('the Workshop\'s new chat keeps About and Agent on one line over the box, at every width (10 Dec 2026)', () => {
  const css = read('public/css/app.css');
  const ONE = 'html:root body > #dev-ws-chat#dev-ws-chat .ai-main-pane .messages-layout > [data-bot-new-thread-look="workshop"] .messages-ws-ask-card';
  assert.ok(css.includes(`${ONE} .messages-project-row { flex-wrap: nowrap; justify-content: center; min-width: 0; }`), 'one line, centred while both fit');
  assert.ok(css.includes(`${ONE} .messages-project-chip.one-chip[data-bot-new-thread-project] { flex: 0 1 auto; min-width: 0; }`), 'About takes what is left');
  assert.ok(css.includes(`${ONE} .messages-project-chip.one-chip[data-bot-new-thread-builder] { flex: none; }`), 'Agent keeps its words');
  assert.ok(css.includes(`${ONE} .messages-project-chip-name { min-width: 0; }`), 'so the project\'s name can give way with an ellipsis');
  assert.match(css, /\.messages-project-chip-name \{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  assert.ok(css.includes(`@media (max-width: 767.98px) {\n  ${ONE} .messages-project-row { gap: 6px; }\n  ${ONE} .messages-project-chip.one-chip { padding-inline: 9px 6px; font-size: 13px; }`), 'set closer on a phone, as the bot tab\'s drawer sets them, so a short name fits whole at 390px');
  // The bot tab and Messages keep the pane's own row, which wraps.
  assert.match(css, /html:root \[data-bot-new-thread-pane\] \.messages-project-row \{ flex-wrap: wrap; gap: 8px; padding-bottom: 6px; \}/);
});

test('the head card wears its wash and its edge, its line parts with a dot, and the chat beside it reads from the start (9 Dec 2026)', () => {
  // As designed for #7551, which shipped without them: the hub hero's washes in the project's hue, one hairline round both halves.
  const css = read('public/css/app.css');
  const HC = 'html:root #dev-workshop .dev-ws[data-ws-headcard]';
  const LH = 'html:root #dev-workshop .dev-ws[data-ws-tab="all"][data-ws-view="list"][data-ws-headcard]';
  assert.ok(css.includes('--ws-headcard-crown: radial-gradient(60% 105% at 96% 10%, var(--wip-hero-wash-a), transparent 75%);'), 'the hero\'s wash, gone before the head overlaps it');
  assert.ok(css.includes('--ws-headcard-foot: radial-gradient(40% 120% at 0% 100%, var(--wip-hero-wash-c), transparent 70%);'), 'the head\'s, gone by its top');
  assert.ok(css.includes(`${HC} .dev-ws-headhero {\n    padding: 15px 15px 8px;\n    border: 1px solid var(--one-hair); border-block-end: 0;\n    background-image: var(--ws-headcard-crown);`));
  assert.ok(css.includes(`${LH} .dev-ws-pane-head {\n    border: 1px solid var(--one-hair); border-block-start: 0;\n    background-image: var(--ws-headcard-foot);\n    box-shadow: var(--one-lift);`), 'the lift under the card\'s foot');
  assert.ok(css.includes(`${LH}[data-ws-head-pinned] .dev-ws-pane-head {\n    border-color: transparent; background-image: none;`), 'pinning moves nothing: the border stays, unseen');
  assert.ok(css.includes(`${LH}[data-ws-head-pinned] .dev-ws-pane-head::before {\n    inset: -1px;\n    background-image: var(--ws-headcard-foot);\n    box-shadow: var(--one-card-edge);`));
  // The dot between who it is for and who was active, clipped when the faces lead a line of their own.
  assert.match(css, /\.dev-ws-headhero-meta \{ overflow-x: clip; \}/);
  assert.match(css, /\.dev-ws-headhero-meta > \.dev-ws-hero-active::before \{\n  content: "\\00B7"; content: "\\00B7" \/ "";\n  position: absolute; inset-block: 0; inset-inline-start: -14px; width: 14px;/);
  // The chat: its mark, question and line from the start side, the starts too, and the Workshop's own words in the box.
  const ASK = 'html:root #dev-ws-chat .ai-main-pane .messages-layout > [data-bot-new-thread-look="workshop"]';
  assert.ok(css.includes(`${ASK} .messages-ws-ask-card {\n  display: flex; flex-direction: column; align-items: stretch; gap: 0;`));
  assert.ok(css.includes(`${ASK} .messages-ws-ask-hello { display: flex; flex-direction: column; align-items: flex-start; text-align: start; }`));
  assert.ok(css.includes(`${ASK} .messages-ws-starts {\n  display: flex; flex-wrap: wrap; justify-content: flex-start; gap: 6px;`));
  const pane = read('frontend/src/features/messages/new-thread.tsx');
  assert.match(pane, /\(workshop \? t\('messages:newThread\.workshop\.placeholder'\) : t\('messages:newThread\.placeholder'\)\)/);
  assert.equal(message('messages:newThread.workshop.placeholder'), 'Tell Homeroom bot what to change…');
});

test('the chat beside the Workshop\'s list is centred on it (9 Dec 2026; the four cards\' join went with the card form, 11 Dec 2026)', () => {
  // Each section stays the list's own child (a declared check selects them so); app.css draws them flat (THE LIST, QUIET).
  const css = read('public/css/app.css');
  assert.ok(!css.includes('[data-board-card-look="workshop"]'), 'no join drawn between cards any more');

  // The chat's card centred on the list's column, from the head card's top to the cards' foot.
  const { listBand } = loadTsx('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.deepEqual(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 720 }, 330), { top: 53, bottom: 180 });
  assert.deepEqual(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 1015 }, 330), { top: 53, bottom: 0 }, 'a list taller than the window: down to the column\'s foot');
  assert.equal(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 400 }, 330), null, 'too short for the card: centred in the column as before');
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /const band = useListBand\(asideRef, !over, list\);/);
  assert.match(chat, /const bandStyle = band \? \{ '--ws-band-top': `\$\{band\.top\}px`, '--ws-band-bottom': `\$\{band\.bottom\}px` \} as CSSProperties : undefined;/);
  assert.match(css, /> \.messages-ws-ask::after \{\n  content: ""; flex: none; height: var\(--ws-band-bottom, 0px\);\n\}/, 'the space below is a spacer: .platform-safe-scroll holds the bottom padding');
});


test('Board/List and the gear finish the Workshop list\'s search line (#7712)', () => {
  const css = read('public/css/app.css');
  const at = css.indexOf('/* #7712: Board/List and the gear end the search\'s line');
  assert.ok(at > 0, 'the block is in the stylesheet');
  const block = css.slice(at, css.indexOf('/* The sections. */', at));
  const P = 'html:root body #dev-body #dev-workshop#dev-workshop .dev-ws[data-ws-tab="all"][data-ws-view="list"] .dev-ws-allbar';
  assert.match(block, /@container ws-board \(min-width: 370px\) \{/);
  // The search flexes; the switch and the gear follow it, and the filters take the full line under it.
  assert.ok(block.includes(`${P} .dev-ws-search { flex: 1 1 200px; }`));
  assert.ok(block.includes(`${P} > .dev-ws-viewbar { order: 3; margin-inline-start: 4px; }`));
  assert.ok(block.includes(`${P} > .dev-ws-plus { order: 3; }`));
  assert.ok(block.includes(`${P} #dev-filter-chips { order: 4; flex: 0 0 100%; }`), 'the filters take a full line under it, 8px down');
  assert.match(block, /#dev-kanban-active-chips > \* \{ order: 4; \}/);
  // A list under 370px keeps what it has: the search on its own line, the switch and the gear under it.
  assert.ok(css.includes(`${P} .dev-ws-search,\nhtml:root body #messages-screen#messages-screen .messages-list-pane .messages-toolbar > .dev-ws-search {\n  order: 2; flex: 0 0 100%;`));
  assert.ok(css.includes(`${P} > .dev-ws-viewbar { order: 4; margin: 0; margin-inline-start: auto; }`));
  assert.ok(css.includes(`${P} > .dev-ws-plus { order: 5; }`));
});

// 11 Dec 2026: the Workshop's List has no Filters button, so the Board's
// filters are not applied or published there. The List never counts a hidden
// filter, even if a late Board publish arrives.
test('the List never counts a Board filter it cannot show', () => {
  const list = read(LIST);
  assert.match(list, /const filtering = !!filters\.q \|\| \(!filters\.listView && filters\.count > 0\);/);
  assert.match(list, /useListPrivateRequests\(slug, filters\.q \|\| '', filters\.listView \? false : filters\.count > 0\)/);
});

test('a dashed hairline sits above Waiting on someone and Private requests (16 Dec 2026)', () => {
  const css = read('public/css/app.css');
  const at = css.indexOf('/* 16 Dec 2026: a dashed hairline above Waiting on someone and Private');
  assert.ok(at > 0, 'the dashed separator rule is in the stylesheet');
  const block = css.slice(at, css.indexOf('}', at) + 1);
  const selector = '.ai-lists > .board-card.board-card:has(> section:is([data-board-list-group="others"], [data-board-list-group="private"]))::before';
  assert.ok(block.includes(`#ai-board-list ${selector}`), 'the all-threads list draws it');
  assert.ok(block.includes(`#dev-board-list ${selector}`), 'the project Workshop list draws it');
  assert.ok(block.includes('content: ""; display: block; height: 0; margin: 0 6px 6px;\n  border-block-start: 1px dashed var(--one-hair);'), 'a 1px dashed hairline with the heading inset');
  assert.doesNotMatch(css, /\[data-board-list-group="needs"\][^}]*::before/, 'Needs you stays flush');
  assert.doesNotMatch(block, /data-board-list-group="needs"/);
});
