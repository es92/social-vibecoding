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
const PREFS = 'frontend/src/features/dev-board/list/prefs.ts';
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

test('the list is a view the address can ask for, and the board is the default', () => {
  const p = loadTsx(PREFS);
  assert.equal(p.viewAsked('?ws=all&board=list'), 'list');
  assert.equal(p.viewAsked('?board=board'), 'board');
  assert.equal(p.viewAsked('?board=cards'), null);
  assert.equal(p.viewAsked(''), null);
  // 30 Nov 2026: nothing folds any more, so which groups were open is not kept.
  assert.deepEqual(p.DEFAULT_PREFS, { view: 'board', yours: false });
});

test('one renderer: ticked or not, the list is drawn by the Homeroom bot tab\'s band and row, and nothing folds', () => {
  // 30 Nov 2026: everyone's work is drawn with the tab's own parts too, so
  // ticking Only your work changes what is listed, never how it looks.
  const list = read(LIST);
  assert.match(list, /import \{ AiBands, Band, BandHead, BandNote, BandRows, BotHero, FoundCards, HeadCard, LoadingLines, NothingNeedsYou, PLANE_FLUSH, type BandMore \} from '\.\.\/\.\.\/ai\/lists';/);
  const all = list.slice(list.indexOf('// ── Everyone\'s'), list.indexOf('/** The item a page address names'));
  assert.match(all, /<div className="ai-lists flex min-w-0 flex-col gap-3">/, 'in the tab\'s column, where its look applies');
  for (const key of ['needs', 'others', 'progress', 'done']) {
    assert.match(all, new RegExp(`band\\('${key}', '`), `${key} is one of the tab's bands`);
  }
  assert.doesNotMatch(all, /band\('backlog'/, 'what nobody has started is In progress\'s, not a band of its own');
  assert.match(list, /<Band flush sheet=\{key\} list=\{list\} sectionProps=\{\{ 'data-board-list-group': key \}\} head=\{head\}>/,
    'each band keeps the group key the declared checks find it by');
  assert.match(all, /<BandRows lines=\{needLines\} first=\{first\(BAND_FIRST\.needs\)\} since=\{newSince\} \/>/, 'Show more as the tab has it (and its line, tests/workshop-new-since.test.js)');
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
  assert.doesNotMatch(read(PREFS), /devBoardListOpen/);
  assert.equal(message('project:boardList.heading.count', { count: 3, group: 'Needs you' }), 'Needs you · 3');
  // The tab's look reaches this list: no rule of the old cards is left.
  const css = read('public/css/app.css');
  assert.doesNotMatch(css, /\.board-list-(card|tile|fold|head|group|note)\b/);
});

test('Your work is the Homeroom bot tab\'s own lists, and the page offers both views', () => {
  const list = read(LIST);
  // The tab's reads, rules and row builder, not rules of this view's own.
  assert.match(list, /import \{ forgetDesk, readDesk, type DeskFailure \} from '\.\.\/\.\.\/ai\/desk';/);
  assert.match(list, /import \{ BAND_FIRST, useAiLines, verbOf, type Glyph, type Line, type LineEnd \} from '\.\.\/\.\.\/ai\/lines';/);
  assert.match(list, /picked: \[slug\]/);

  // 30 Nov 2026: and the tab's own drawing. Ticked, the list is the tab's
  // bands (AiBands): its rows, Show more, Done into History, its notes. No
  // row of Your work goes through this file's own row, and nothing folds.
  assert.match(list, /import \{ AiBands, [^}]*\} from '\.\.\/\.\.\/ai\/lists';/);
  assert.match(list, /<div className="ai-lists flex min-w-0 flex-col gap-3">\n\s+\{headCard\(read, lines\.needCount, lines\.progressCount\)\}\n\s+<AiBands\n\s+flush\n\s+lines=\{lines\}\n\s+ready=\{read\}\n\s+failed=\{desk\.settled \? desk\.failed : null\}\n\s+onRetry=\{desk\.retry\}/);
  for (const band of ['needLines', 'progressLines', 'doneLines']) {
    assert.doesNotMatch(list, new RegExp(`lines\\.${band}\\.map\\(lineRow\\)`), `${band} is drawn by the tab's bands`);
  }
  const yours = list.slice(list.indexOf('if (prefs.yours) {'), list.indexOf('// ── Everyone\'s'));
  assert.doesNotMatch(yours, /foldGroup\(/, 'Your work\'s bands never fold, as the tab\'s do not');
  // The tab's inputs: Mark done and Dismiss on its rows, and this project's History under Done.
  assert.match(list, /onDone: markedDone,\n\s+onDismiss: dismissNamed,/);
  assert.match(list, /projects: \[slug\],/);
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
  assert.match(workshop, /<BoardList\s+slug=\{slug \|\| ''\}\s+openKey=\{sideKey\}\s+openRef=\{openRefBeside\}\s+openThread=\{openThreadBeside\}\s+onNewChat=\{newChatBeside\}\s+weeks=\{newWorkshop \? weeks : undefined\}/);
  assert.match(workshop, /data-board-view-option="board"/);
  assert.match(workshop, /data-board-view-option="list"/);
  // The columns' strip belongs to the columns.
  assert.match(workshop, /\{group === 'stage' && !listView \? <StageStrip \/> : null\}/);

  assert.equal(message('project:boardList.view.list'), 'List');
  assert.equal(message('project:boardList.yours.label'), 'Only your work');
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
  assert.match(workshopSrc, /\{chatShown && !\(sideOpen && sideItem\)\n\s+\? \(botId && slug \? <BesideChat botId=\{botId\} slug=\{slug\} at=\{chatAt\} over=\{!chatBeside\} arrived=\{arrivedRoot\} onArrivedSettled=\{\(\) => setArrivedRoot\(null\)\} \/> : signedIn \? null : chatBeside \? <BesideEmpty \/> : null\)\n\s+: null\}/,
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
  const cards = list.slice(list.indexOf('// ── The new Workshop: the board\'s rows'), list.indexOf('// ── Everyone\'s'));
  assert.ok(cards.length > 0);
  assert.doesNotMatch(cards, /headCard\(/, 'the cards carry the counts: no BotHero over them');
  // 1 Dec 2026 (one task list): the cards are the tab's own, drawn once (task-cards.tsx).
  assert.match(cards, /<div className="ai-lists flex min-w-0 flex-col gap-3">\s*\{\/\*[^]*?\*\/\}\s*<TaskCards\s+rows=\{openRows\}/);
  // The old Workshop's list and Your work keep the tab's head line.
  assert.match(list, /\{headCard\(read, lines\.needCount, lines\.progressCount\)\}/);
  const ws = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(ws, /import \{ NewChatButton \} from '\.\.\/\.\.\/ai\/new-chat-button';/);
  // In the head's bar, after the switch, only with the new Workshop's list and somebody signed in.
  const bar = ws.slice(ws.indexOf('<div className="dev-ws-allbar" data-ws-allbar="">'), ws.indexOf('{group === \'stage\' && !listView ? <StageStrip /> : null}'));
  assert.ok(bar.indexOf('<ListSwitch') > 0 && bar.indexOf('<ListSwitch') < bar.indexOf('data-ws-new-chat'));
  assert.match(bar, /\{newWorkshop && group === 'stage' && listView && slug && signedInViewer\(\) \? \(\s*<span className="dev-ws-newchat" data-ws-new-chat="">\s*<NewChatButton onOpen=\{openNewChatFromHead\} \/>\s*<\/span>\s*\) : null\}/);
  // The card's own behaviour: beside the list where the chat is, else the tab's New chat set to this project.
  assert.match(ws, /const openNewChatFromHead = \(\) => \{\s*if \(newChatBeside\(\)\) return;\s*if \(v\.slug && typeof window !== 'undefined'\) window\.location\.hash = botNewAddress\(\{ project: v\.slug \}\);\s*\};/);
  // Laid out as one box: the switch beside Board/List, a spacer, New chat at the end; the search and the chips on the line under it.
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar > \.dev-ws-newchat \{ order: 1; display: inline-flex; flex: none; margin-inline-start: auto; \}/);
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar > \.dev-ws-viewbar \{ flex: 0 0 auto; \}/);
  assert.match(css, /\.dev-ws\[data-ws-new\]\[data-ws-view="list"\] \.dev-ws-allbar::after \{ content: ""; order: 2; flex: 0 0 100%; height: 0; \}/);
});

test('the list leads with the Homeroom bot tab\'s head, and New chat and a private thread open beside it (30 Nov 2026)', () => {
  const list = read(LIST);
  // The tab's own head line over either view, for somebody signed in.
  assert.match(list, /import \{ AiBands, Band, BandHead, BandNote, BandRows, BotHero, FoundCards, HeadCard, LoadingLines, NothingNeedsYou, PLANE_FLUSH, type BandMore \} from '\.\.\/\.\.\/ai\/lists';/);
  assert.match(list, /<HeadCard flush>\s*<BotHero heading=\{false\} ready=\{ready\} needCount=\{needCount\} progressCount=\{progressCount\} newChat=\{<NewChatButton onOpen=\{openNewChat\} \/>\} \/>\s*<\/HeadCard>/);
  assert.match(list, /\{headCard\(read, lines\.needCount, lines\.progressCount\)\}/, 'ticked: the tab\'s own counts');
  assert.match(list, /\{headCard\(!loading && desk\.settled, needLines\.length, movingLines\.length\)\}/, 'unticked: the bands\' counts, In progress\'s being what moves');
  // New chat beside the list, else the tab's New chat set to this project.
  assert.match(list, /if \(onNewChat && onNewChat\(\)\) return;\s*if \(typeof window !== 'undefined'\) window\.location\.hash = botNewAddress\(\{ project: slug \}\);/);
  // A private thread beside the list, else on the tab; its row is lit while it is open there.
  assert.match(list, /if \(openThread && openThread\(rootId\)\) return;\s*window\.location\.hash = botTabAddress\(\{ threadRootId: rootId \}\);/);
  assert.match(list, /const chatRoot = chat\.embedded && chat\.host === WORKSHOP_CHAT_HOST \? chat\.threadRootId : null;\s*const lit = chatRoot \? `private:\$\{chatRoot\}` : litKey\(openKey, slug, entries\);/);
  // Empty, everyone's bands say so in the tab's words.
  assert.match(list, /: <NothingNeedsYou progressCount=\{movingLines\.length\} \/>/);
  assert.match(list, /tm\('messages:ai\.band\.progressEmpty'\)/);
  assert.match(list, /<BandNote>\{tm\('messages:ai\.history\.empty'\)\}<\/BandNote>/);
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  for (const id of ['boardList.empty.needs', 'boardList.empty.progress', 'boardList.empty.done']) assert.equal(catalog[id], undefined, id);

  // The chat beside the list is the tab's own, a second page that embeds it.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /export const WORKSHOP_CHAT_HOST = 'workshop';/);
  assert.match(chat, /<NewThreadDocked\.Provider value>\s*<EmbeddedConversation conversationId=\{botId\} active at=\{at\} threadsOnly host=\{WORKSHOP_CHAT_HOST\} \/>\s*<\/NewThreadDocked\.Provider>/);
  assert.match(chat, /<aside id="dev-ws-chat" className="dev-ws-side dev-ws-side-chat" data-ws-side-chat="" data-ws-chat-over=\{over \? '' : undefined\} ref=\{asideRef\} style=\{bandStyle\}>\s*\{over \? null : <SideDivider \/>\}/);
  // Never empty: a new chat set to this project whenever nothing else is open in it.
  assert.match(chat, /if \(blank \|\| threadOpen \|\| asked\.current\) return;\s*if \(over && closed\) \{ restoreWsList\(\); return; \}\s*startNewThread\(botId, \{ project: slug, builder: 'homeroom' \}\);/);
  // The tab's own copy is named too, so the two take turns.
  assert.match(read('frontend/src/features/ai/index.tsx'), /<EmbeddedConversation conversationId=\{botId!\} active=\{visible && columnOpen\} at=\{at\} threadsOnly host="ai" \/>/);
  // The Workshop's openers.
  const workshop = read(WORKSHOP);
  assert.match(workshop, /const chatWanted = chatShown && signedIn;\s*const botId = useBotChatId\(chatWanted\);/);
  assert.match(workshop, /<BoardList\s+slug=\{slug \|\| ''\}\s+openKey=\{sideKey\}\s+openRef=\{openRefBeside\}\s+openThread=\{openThreadBeside\}\s+onNewChat=\{newChatBeside\}\s+weeks=\{newWorkshop \? weeks : undefined\}/);
  // And app.css draws what is inside it by the tab's column rules.
  const css = read('public/css/app.css');
  assert.match(css, /^#dev-ws-chat > \.ai-main-pane \{ position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; \}$/m);
  assert.match(css, /^html:root :is\(#ai-screen, #dev-ws-chat\) \.ai-main-pane \.messages-layout > \[data-bot-new-thread-docked\] \{$/m);
  assert.match(css, /^html:root :is\(#ai-screen, #dev-board-list\) \[data-ai-sheet="head"\] \{/m);
  assert.doesNotMatch(css, /:is\(#dev-topic-thread, #ai-screen\)(?!, #dev-ws-chat)/, 'a private thread\'s page is drawn as it is on the tab');
});

test('the list\'s switch opens Your communities in its list mode: a pick opens that community\'s list, All projects the Homeroom bot tab (30 Nov 2026)', () => {
  // The switch: at the far end of the filters' line, on the list, signed in.
  const workshop = read(WORKSHOP);
  const bar = workshop.slice(workshop.indexOf('<div className="dev-ws-allbar" data-ws-allbar="">'), workshop.indexOf('<StageStrip />'));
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
  assert.match(css, /@media \(max-width: 639px\) \{\s*html:root #dev-workshop \.dev-ws\[data-ws-tab="all"\] \.dev-ws-allbar > \.dev-ws-switch \{ order: 1; margin-inline-start: 0; \}/);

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
    assert.deepEqual(calls, [['hash', '#homeroom-bot']], 'All projects: the bare Homeroom bot tab, every project');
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

test('what nobody has started is Waiting on someone\'s last rows, tagged so, and its head counts what waits on an answer (30 Nov 2026)', () => {
  const list = read(LIST);
  const all = list.slice(list.indexOf('// ── Everyone\'s'), list.indexOf('/** The item a page address names'));
  // In progress is only what moves: being made, then waiting for approval.
  // 1 Dec 2026 (release stalls): and a merged change of Homeroom itself not live yet, taken from the board's Done.
  assert.match(list, /const baseMoving = \[\.\.\.standing\(groups\.making, 'making'\), \.\.\.standing\(groups\.review, 'review'\), \.\.\.standing\(groups\.done\.filter\(goingLive\), 'review'\)\];/);
  assert.match(all, /const movingLines = movingMarked;/);
  assert.match(all, /\{movingLines\.length \? <BandRows lines=\{movingLines\} first=\{first\(BAND_FIRST\.busy\)\} since=\{newSince\} lift="moved" \/>/);
  // Waiting on someone: what waits on an answer, then what nobody has started, one band, in that order.
  assert.match(list, /const baseOthers = \[\s*\.\.\.standing\(groups\.others, 'others'\),\s*\.\.\.standing\(groups\.backlog, 'backlog'\)/);
  assert.match(all, /const othersLines = othersMarked;/);
  // Each not-started row says so in the row's one grey tag, and asks nothing of anybody.
  // 1 Dec 2026 (one task list): unless its work is live, when it is being made and keeps its own words.
  assert.match(list, /\.\.\.standing\(groups\.backlog, 'backlog'\)\.map\(\(\[line, as\]\) => \[\(line\.task && line\.task\.stage !== 'notStarted' \? line : \{\s*\.\.\.line, right: notStarted, owe: false, end: \{ kind: 'state', text: notStarted \},/);
  // The head's pill counts what waits on an answer; the rest is said in words beside it.
  assert.match(all, /count=\{answerLines\.length \|\| null\}/);
  assert.match(all, /aside=\{backlogLines\.length \? t\('project:boardList\.waiting\.notStarted', \{ count: backlogLines\.length \}\) : null\}/);
  // The band shows when either has rows, and the board's request footer goes with them.
  assert.match(all, /\{!loading && \(othersLines\.length \|\| issuesFoot\) \? band\('others', 'others', othersHead,/);
  const others = all.slice(all.indexOf("band('others'"), all.indexOf("band('progress'"));
  assert.match(others, /\{issuesFoot\}/);
  // The bot's head line and Needs you's empty note count what moves.
  assert.match(all, /\{headCard\(!loading && desk\.settled, needLines\.length, movingLines\.length\)\}/);
  assert.match(all, /<NothingNeedsYou progressCount=\{movingLines\.length\} \/>/, 'nor does Nothing needs you count what nobody works on as work');
  assert.doesNotMatch(list, /LightBulbIcon/);
  // The words.
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  assert.equal(catalog['boardList.group.backlog'], undefined, 'no Not started group any more');
  assert.equal(catalog['boardList.progress.notStarted_one'], undefined);
  assert.equal(message('project:boardList.notStarted'), 'Not started');
  assert.equal(message('project:boardList.waiting.notStarted', { count: 67 }), '67 not started');
  assert.equal(message('project:boardList.waiting.spoken', { group: 'Waiting on someone', waiting: 2, count: 67 }), 'Waiting on someone: 2 waiting for an answer, 67 not started');
  assert.equal(message('project:boardList.waiting.spokenNotStarted', { group: 'Waiting on someone', count: 3 }), 'Waiting on someone: 3 not started', 'no "0 waiting" when nothing waits on an answer');
  // Which rows are not started is still the model's one rule.
  const m = loadTsx(MODEL);
  const g = m.groupAll({ entries: m.entriesOf(cols({ issues: [request(21)], inprogress: [change(9, 20)] })), needs: [] });
  assert.deepEqual(keys(g.backlog), ['issue:21']);
});

test('the new Workshop is everyone\'s (1 Dec 2026): no Settings switch, and ?newWorkshop=0 the old one for one visit until 8 Dec 2026', () => {
  const nw = loadTsx('frontend/src/lib/new-workshop.ts');
  assert.equal(nw.workshopAsked('?newWorkshop=1'), true);
  assert.equal(nw.workshopAsked('?newWorkshop=0'), false);
  assert.equal(nw.workshopAsked('?ws=all'), null, 'an address that names nothing asks for nothing');
  assert.equal(nw.newWorkshopOn(), false, 'off with no window: the prerender\'s first render');
  const had = global.window;
  try {
    global.window = { location: { search: '' } };
    assert.equal(nw.newWorkshopOn(), true, 'on in a page whose address asks for nothing');
    global.window = { location: { search: '?newWorkshop=0' } };
    assert.equal(nw.newWorkshopOn(), false, 'the escape hatch');
  } finally {
    if (had === undefined) delete global.window; else global.window = had;
  }
  assert.equal(nw.NEW_WORKSHOP_KEY, undefined, 'no device setting is read or kept');
  assert.match(read('frontend/src/lib/new-workshop.ts'), /go after 8 Dec 2026/, 'the escape hatch is dated');
  // The two halves read the same address.
  const appView = read('public/js/app-view.js');
  assert.doesNotMatch(appView, /NEW_WORKSHOP_KEY/);
  assert.match(appView, /_newWorkshop\(\) \{\n\s*try \{\n\s*return new URLSearchParams\(window\.location\.search\)\.get\('newWorkshop'\) !== '0';/);
  assert.match(appView, /escape hatch that goes after 8 Dec 2026/);
  // The switch is gone from Experimental; Advanced mode stays.
  const section = read('frontend/src/features/settings/sections/experimental.tsx');
  assert.match(section, /<InterfaceModeControl \/>/);
  assert.doesNotMatch(section, /NewWorkshopControl/);
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/settings/new-workshop-control.tsx')), false);
  assert.equal(JSON.parse(read('frontend/locales/en/settings.json'))['experimental.newWorkshop.label'], undefined);
  const check = JSON.parse(read('dapp.json')).tests.find((t) => t.id === 'settings-interface-mode');
  assert.match(check.expectSelector, /:not\(:has\(\[data-new-workshop\]\)\)/, 'the check holds that the switch is gone');

  // Off, every place is its own page; on, the Workshop place is All items, the list.
  const AppView = loadAppView();
  AppView._newWorkshop = () => false;
  assert.equal(AppView._canonicalPlace('workshop'), 'workshop');
  AppView._newWorkshop = () => true;
  assert.equal(AppView._canonicalPlace('workshop'), 'all');
  assert.equal(AppView._canonicalPlace('needs'), 'needs');
  assert.match(read('public/js/app-view.js'), /_landOnTab\(slug, tab\) \{\n\s*const key = AppView\._isWorkshopPlace\(tab\) \? AppView\._canonicalPlace\(tab\) : 'status';/, 'a door to the Workshop lands on it');
  const { canonicalTab, pageParent } = loadTsx(WORKSHOP);
  assert.equal(canonicalTab('workshop', false), 'workshop');
  assert.equal(canonicalTab('workshop', true), 'all');
  assert.equal(pageParent('all', false), 'workshop', 'off, All items goes back to the Workshop');
  assert.equal(pageParent('all', true), 'status', 'on, it is the Workshop, a place, up to the hub');
  assert.equal(pageParent('bot', true), 'workshop');
  const ws = read(WORKSHOP);
  assert.match(ws, /\{newWorkshop \? null : \(\s*<PageBack/, 'on, no way back');
  assert.match(ws, /\{listView && signedInViewer\(\) && !newWorkshop \? \(\s*<label className="dev-ws-yours" data-board-yours="">/, 'and no Only your work box');
  assert.match(ws, /data-ws-new=\{newWorkshop && tab === 'all' \? '' : undefined\}/);
  assert.match(ws, /\{newWorkshop && slug \? <PrivateRequestsDoor slug=\{slug\} onOpen=\{\(\) => openFrontPage\(PRIVATE_PAGE\)\} \/> : null\}/, 'Private requests\' row under the list');
  assert.match(ws, /onAll=\{\(\) => \{ if \(newWorkshop\) openCard\('done'\); openTab\('workshop'\); \}\}/, 'the hub\'s All in Workshop opens Done');
});

test('with the new Workshop on, the list is its own view, the board one press away, and Yours the one switch for your own work (30 Nov 2026)', () => {
  const p = loadTsx(PREFS);
  assert.equal(p.defaultView(false), 'board', 'off, the board, as today');
  assert.equal(p.defaultView(true), 'list');
  assert.equal(p.defaultView(true, true), 'board', 'unless the retired Board view mode was the viewer\'s');
  assert.equal(p.viewAsked('?ws=all'), null, 'off, an old All items link names no view');
  assert.equal(p.viewAsked('?ws=all', true), 'board', 'on, it asks for the board it opened as');
  assert.equal(p.viewAsked('?view=kanban', true), 'board');
  assert.equal(p.viewAsked('?ws=all&board=list', true), 'list', 'a named view wins');
  assert.equal(p.storedChoice('board'), 'board');
  assert.equal(p.storedChoice('list'), 'list');
  assert.equal(p.storedChoice(null), null);
  // An old board route asks AppView for the board, on the new Workshop only.
  const AppView = loadAppView();
  AppView._newWorkshop = () => false;
  AppView._overrideWorkshopTab('all');
  assert.equal(AppView._boardViewForVisit, null, 'off (?newWorkshop=0): the board is the default anyway');
  AppView._newWorkshop = () => true;
  AppView._overrideWorkshopTab('all');
  assert.equal(AppView._boardViewForVisit, 'board');
  // Yours alone on the strip and in the dialog; Assigned to you neither offered nor applied.
  AppView._kanbanFilters = { ...AppView._defaultKanbanFilters(), assignedToMe: true, yours: true };
  AppView._viewerUsername = () => 'me';
  const view = AppView._kanbanFilterView();
  assert.deepEqual(plain(view.quick), { yours: true });
  assert.equal(view.yours, true);
  AppView._toggleKanbanQuickFilter('assignedToMe');
  assert.equal(AppView._kanbanFilters.assignedToMe, true, 'the toggle is not offered, so a press does nothing');
  const strip = read('frontend/src/features/dev-board/kanban-filters.tsx');
  assert.match(strip, /QUICK_FILTERS\.filter\(\(\{ key \}\) => key in quick\)/, 'the strip draws what the board publishes');
  assert.match(strip, /const fits = measuredFits && \(oneYours \|\| !phone\);/, 'and keeps Yours on a phone');
  assert.match(read('frontend/src/features/dialogs/board-filters.tsx'), /\{oneYours \? null : <label\s+htmlFor="board-filters-assignedtome"/);
  const list = read(LIST);
  // Yours narrows the board's rows (AppView applies it, as on the Board) and the cards stay as they were:
  // not the tab's bands, every one open.
  assert.match(list, /const ownWork = newWorkshop \? false : stored\.yours;\s*const yoursOn = newWorkshop && signedIn && !!filters\.yours;/, 'on, Yours keeps the cards');
  assert.match(list, /const narrowed = filtering \|\| yoursOn;/);
  assert.equal(message('project:boardList.card.yoursNone'), 'Nothing of yours here');
});

test('the new Workshop\'s cards: each section rests as its number, its name over one line and its first three pictures, and opens in place (30 Nov 2026)', () => {
  const o = loadTsx('frontend/src/features/dev-board/list/open-cards.ts');
  assert.deepEqual({ ...o.DEFAULT_OPEN }, { needs: true, others: false, progress: false, done: false });
  assert.deepEqual({ ...o.storedOpen('{"needs":false,"done":true,"x":1,"others":"yes"}') }, { needs: false, others: false, progress: false, done: true });
  assert.deepEqual({ ...o.storedOpen('not json') }, { ...o.DEFAULT_OPEN });
  assert.equal(o.cardsAsked(''), null);
  assert.deepEqual({ ...o.cardsAsked('?cards=progress,done,nope') }, { needs: false, others: false, progress: true, done: true });
  assert.match(read('frontend/src/features/dev-board/list/open-cards.ts'), /const KEY = 'devBoardCardsOpen';/);

  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /export const PEEK_MAX = 3;/);
  assert.match(card, /<h3 className="m-0">\s*\{href \? \(\s*<a href=\{href\} className="board-card-head" aria-label=\{label\} data-board-card-door="">\s*\{head\}\s*<\/a>\s*\) : toggles \? \(\s*<button\s+type="button"\s+className="board-card-head"\s+aria-expanded=\{shown\}/);
  assert.match(card, /const shown = !href && !loading && some && \(open \|\| held\);\s*const toggles = !href && !loading && some && !held;/, 'a door (the Communities page\'s cards, 1 Dec 2026) never opens in place');
  // 9 Dec 2026: the Workshop's look draws faces there instead, under the same condition.
  assert.match(card, /\{!loading && !shown && some \? \(\n\s+look === 'workshop'[^\n]*\n\s+\? <Faces [^\n]*\n\s+: <Peek lines=\{peeks\} \/>\n\s+\) : null\}/, 'no pictures beside a number still being read');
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

  // The cards are the new Workshop's alone; off, the bands are drawn as today.
  const list = read(LIST);
  assert.match(list, /\/\/ ── The new Workshop: the board's rows, a card a section, what needs you first\n(?: {2}\/\/[^\n]*\n)* {2}if \(newWorkshop\) \{/);
  assert.match(list, /<div id="dev-board-list" className="board-list" data-board-list="all" data-board-list-look="cards">/);
  assert.match(list, /const doneCount = filtering \? doneLines\.length : yoursOn \? yoursDone\.week : week \?\? total;/, 'Done\'s number is this week\'s merges, of yours with Yours ticked');
  // 1 Dec 2026 (one task list): the cards are drawn once (task-cards.tsx), every card held open by the one flag.
  assert.match(list, /narrowed=\{filtering\}/, 'while the filter bar narrows the list, every card with a match is open');
  assert.equal((read('frontend/src/features/dev-board/list/task-cards.tsx').match(/held=\{narrowed\}/g) || []).length, 2, 'the three open cards and Done');
  assert.match(list, /\/\/ ── Everyone's: the board's rows in the tab's bands, what needs you first/, 'the bands are still there for the switch off');
  // Picture rows, on the new Workshop's list only.
  assert.match(list, /pic: newWorkshop \? b\.pic \|\| null : undefined,/);
  assert.match(list, /project: newWorkshop \? '' : app\.name \|\| app\.slug,/);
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
  assert.match(css, /@container ai-list \(max-width: 519\.98px\) \{\s*html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-head \{[^}]*\}\s*html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-n \{[^}]*\}\s*html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-peek \{ display: none; \}/, 'and on a phone the pictures go');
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
  assert.doesNotMatch(list.slice(list.indexOf('if (newWorkshop) {'), list.indexOf('// ── Everyone\'s:')), /doneFoot/, 'no second pager under Done');
  // The week pages open inside the new Workshop, its list giving them its place.
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /const weekPages = tab === 'workshop' \|\| \(newWorkshop && tab === 'all'\);/);
  assert.match(workshop, /\{weekPages && weekUp \? \(\s*<WeekPage/);
  assert.match(workshop, /\{tab === 'all' && !\(newWorkshop && \(frontPage \|\| weekUp\)\) \? \(/);

  // A row with no picture frames its glyph, and the peek puts pictures first.
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /\{src \? <img src=\{src\} alt="" loading="lazy" decoding="async" \/> : <GlyphTile glyph=\{glyph\} \/>\}/);
  const card = loadTsx('frontend/src/features/dev-board/list/list-card.tsx');
  assert.deepEqual(card.peekLines([{ key: 'a' }, { key: 'b', pic: '/x' }, { key: 'c' }, { key: 'd', pic: '/y' }]).map((l) => l.key), ['b', 'd', 'a']);
  assert.match(list, /glyph: newWorkshop \? entryGlyph\(item\) : 'code',/);
  const g = loadTsx('frontend/src/features/ai/glyph-tile.tsx');
  assert.deepEqual(Object.keys(g.GLYPH_ICON).sort(), ['again', 'ballot', 'bubble', 'camera', 'chat', 'check', 'clock', 'code', 'cog', 'eye', 'hand', 'lock', 'play', 'reply', 'upload', 'warning', 'x']);

  // The search is the app's own field: its glyph in a pill, the field keeping its id.
  const strip = read('frontend/src/features/dev-board/kanban-filters.tsx');
  assert.match(strip, /\{oneYours \? \(\s*<label className="dev-ws-search" data-kanban-search-box="">\s*<SearchIcon className="dev-ws-search-glyph" aria-hidden="true" \/>\s*\{search\}/);
  assert.match(strip, /box\.id === 'dev-kanban-search' \|\| box\.dataset\.kanbanSearchBox !== undefined \? SEARCH_MIN_PX/, 'measured as the field was');
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-ws\[data-ws-new\] \.dev-ws-allbar \.dev-ws-search \{[^}]*border-radius: 9999px; background: var\(--one-surface\);[^}]*box-shadow: inset 0 0 0 1px var\(--one-field-line\);/);
});

test('the new Workshop\'s cards, more visual: what each is made of drawn under its line, Done\'s days, and what is moving (30 Nov 2026)', () => {
  // The bar's parts are the line's facts: one each, in order, in the dot's shade.
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /\{!loading && facts\.length > 1 \? <Facts facts=\{facts\} \/> : <span className="board-card-line" data-board-card-line="">\{line\}<\/span>\}/, 'one kind is the line alone');
  assert.match(card, /<span key=\{fact\.text\} className="board-card-fact" data-shade=\{Math\.min\(i, SHADES - 1\)\}>\s*<i className="board-card-key" aria-hidden="true" \/>/);
  assert.match(card, /<i key=\{fact\.text\} data-shade=\{Math\.min\(i, SHADES - 1\)\} style=\{\{ flexGrow: fact\.n \}\} \/>/);
  assert.match(card, /<StateTag state=\{badge\.state\} className="board-card-badge" data-board-card-badge="">/, 'the tag is the shell\'s one tag');
  assert.doesNotMatch(card, /dc-status-spinner-arc|board-card-live/, 'no turning mark beside In progress (30 Nov 2026: it never stopped)');
  const list = read(LIST);
  // 1 Dec 2026 (one task list): the facts are the one set of rules' (task-model.ts), drawn by the shared cards.
  assert.match(read('frontend/src/features/dev-board/list/task-model.ts'), /return out\.filter\(\(f\) => f\.n > 0\);/, 'a kind with none is not a fact');
  const shared = read('frontend/src/features/dev-board/list/task-cards.tsx');
  assert.match(shared, /line=\{settled \? \(lines\.length \? sentence\(list\) : key === 'others' \? '' : none\(key\)\) : reading\(key\)\}\s*facts=\{settled \? list : undefined\}/, 'the line and the bar say the same facts');
  assert.doesNotMatch(list, /live=\{/);
  // The Done card carries no deployment line ("Live in production through PR …").
  assert.doesNotMatch(list.slice(list.indexOf('if (newWorkshop) {'), list.indexOf('// ── Everyone\'s:')), /board-list-status/);
  assert.match(shared, /const fresh = newCount\(lines\);/, 'new since your last visit to this list, the tab\'s own mark (tests/workshop-new-since.test.js)');
  assert.equal(message('project:boardList.card.fresh', { count: 2 }), '2 new');
  assert.equal(message('project:boardList.card.today', { count: 3 }), '3 today');
  assert.equal(message('project:boardList.card.day', { day: 'Monday', count: 6 }), 'Monday: 6 went live');

  // Done's days: Monday first, by the week's UTC clock; a day not read yet is not a zero.
  const d = loadTsx('frontend/src/features/dev-board/list/done-weeks.tsx');
  const now = Date.UTC(2026, 11, 2, 15); // Wednesday 2 Dec 2026
  assert.equal(d.dayStartUtc(now), Date.UTC(2026, 11, 2));
  const at = (day, hour) => Date.UTC(2026, 10, 30 + day, hour);
  const items = [{ at: at(2, 9) }, { at: at(1, 20) }, { at: at(1, 8) }, { at: at(0, 7) }, { at: Date.UTC(2026, 10, 29, 12) }];
  const days = d.doneDays(items, false, now);
  assert.deepEqual(days.map((x) => x.n), [1, 2, 1, 0, 0, 0, 0]);
  assert.deepEqual(days.map((x) => x.later), [false, false, false, true, true, true, true]);
  assert.equal(days.findIndex((x) => x.today), 2);
  // The oldest row read is Tuesday's and the history reads on: Monday is not known.
  assert.deepEqual(d.doneDays(items.slice(0, 2), true, now).map((x) => x.n), [null, 1, 1, 0, 0, 0, 0]);
  assert.match(list, /const doneWeek = !filtering && doneShown\.lines\.length \? doneDays\(doneItems, doneShown\.more, nowMs\) : null;/);

  // More room, and the pictures a size up.
  const css = read('public/css/app.css');
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-head \{\s*display: flex; align-items: center; gap: 18px; width: 100%; min-height: 80px; padding: 18px 20px;/);
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-peek-one \{\s*position: absolute; top: 2px; display: grid; place-items: center; width: 64px; height: 42px;/);
  assert.match(css, /html:root #dev-board-list\[data-board-list-look="cards"\] > \.ai-lists,\s*html:root #ai-screen \.ai-lists\[data-ai-look="cards"\] \{ gap: 16px; \}/);
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card \[data-shade="1"\] \{ --board-card-shade: color-mix\(in srgb, var\(--board-card-tone\) 40%, transparent\); \}/);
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
  assert.match(divider, /if \(snapsAway\(LIST_MIN - raw\)\) \{\s+flushSync\(\(\) => \{ setWsListClosed\(true\); \}\);/,
    'past the list\'s 360px floor by the snap distance, the list goes');
  assert.match(divider, /if \(!snapsBack\(\(e\.clientX - \(d\.collapseX \?\? d\.startX\)\) \* sign\)\) return;\s+flushSync\(\(\) => \{ setWsListClosed\(false\); \}\);/,
    'dragged back out by it, the list returns and the drag carries on');
  assert.match(divider, /if \(d\.moved && !d\.collapsed\) keepListWidth\(\);/, 'a drag that put the list away chose no width');
  assert.match(divider, /if \(e\.key === narrow && now <= LIST_MIN \+ 1\) \{\s+e\.preventDefault\(\);\s+setWsListClosed\(true\);/,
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
    assert.notEqual(ws.WS_LIST_CLOSED_KEY, resize.AI_LIST_CLOSED_KEY, 'apart from the tab\'s');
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
  assert.match(scope, /export const ListScopeContext = createContext<ListScope>\(BOT_LIST\);/, 'the tab\'s list everywhere else');
  assert.match(divider, /className=\{`messages-thread-action messages-thread-back \$\{className\}`\.trim\(\)\}[\s\S]*?aria-label=\{t\('agent:sidePanel\.showList'\)\}[\s\S]*?<ListBulletIcon aria-hidden="true" \/>/,
    'the bot tab\'s button, look and words');
  const css = read('public/css/app.css');
  assert.match(css, /html\[data-ws-list-closed\] body #dev-workshop \{ visibility: hidden; \}/);
  assert.match(css, /html:root\[data-ws-list-closed\] body > \.dev-ws-side \{\s+inset-inline-start: calc\(var\(--dev-ws-side-start\) \+ var\(--platform-gutter, 0px\) \+ 24px - 12px\);/,
    'the column takes the Workshop\'s width');
  assert.match(css, /html\[data-ws-list-closed\] \.dev-ws-side \.dev-thread-show-list \{ display: inline-flex; \}/);
});

test('the shut card\'s pictures are a deck: a solitaire cascade of up to eight, each card 2% smaller than the one in front (30 Nov 2026)', () => {
  const card = loadTsx('frontend/src/features/dev-board/list/list-card.tsx');
  assert.equal(card.DECK_MAX, 8, 'the three shown, then up to five backs');
  assert.equal(card.PEEK_MAX, 3);
  // The cascade's two steps, and a steady 2% shrink: the eighth is 87%.
  assert.deepEqual([0, 1, 2, 3, 7].map((i) => card.deckCard(i).x), [0, 16, 32, 37, 57]);
  assert.deepEqual([0, 1, 2, 7].map((i) => card.deckCard(i).scale), [1, 0.98, 0.96, 0.868]);
  assert.ok(card.deckCard(7).veil > card.deckCard(3).veil && card.deckCard(3).veil > card.deckCard(1).veil, 'darker the further back');
  const src = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(src, /const n = Math\.min\(lines\.length, DECK_MAX\);/, 'a card for each thing, up to eight');
  // 1 Dec 2026: each in the page's mode (task-model.ts pictureFor, pinned in task-model.test.js).
  assert.match(src, /data-board-card-peek-one=\{card\.line \? \(card\.src \? 'shot' : 'glyph'\) : 'back'\}/, 'the top three are the things, the rest plain backs');
  assert.match(src, /data-cast=\{card\.i < n - 1 \? '' : undefined\}/, 'each card casts onto the one behind it');
  const css = read('public/css/app.css');
  assert.match(css, /border-radius: 10px; overflow: hidden; background: var\(--one-surface\); transform-origin: 0% 50%;/, 'shrunk about its own start edge, so its slice stays in view');
  assert.match(css, /html:root\[dir="rtl"\] :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-peek-one \{ transform-origin: 100% 50%; \}/);
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-peek-one\[data-cast\] \{ box-shadow: -4px 0 7px -2px var\(--peek-cast\); \}/);
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-peek-one\[data-board-card-peek-one="glyph"\] \{ background: linear-gradient\(var\(--one-quiet\), var\(--one-quiet\)\), var\(--one-surface\);/, 'opaque, so the cards behind do not show through');
});

test('an open card\'s head is compact: about 56px, its name and line on one line over a thin bar; a shut card is as it was (1 Dec 2026, option B)', () => {
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  // The name and its line share a wrapper; the bar and Done's days stand under it.
  assert.match(card, /<span className="board-card-top">\s*<span className="board-card-name">[\s\S]*?<span className="sr-only">\{spoken\}<\/span>\s*\{!loading && facts\.length > 1 \? <Facts facts=\{facts\} \/> : <span className="board-card-line" data-board-card-line="">\{line\}<\/span>\}\s*<\/span>\s*\{!loading && facts\.length > 1 \? <FactsBar facts=\{facts\} \/> : null\}\s*\{!loading && days && days\.length \? <Days days=\{days\} \/> : null\}/);
  assert.match(card, /<span className="board-card-bar" aria-hidden="true" data-board-card-bar="">/);
  const css = read('public/css/app.css');
  const at = (sel) => `html:root :is\\(#ai-screen, #dev-board-list, #communities-all-cards\\) \\.board-card\\[data-board-card="open"\\] ${sel}`;
  // The head: 10 by 16, 12 between, at least 56 high, on its fill.
  assert.match(css, new RegExp(`${at('\\.board-card-head')} \\{ gap: 12px; min-height: 56px; padding: 10px 16px; background: var\\(--one-quiet\\); \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-n')} \\{ min-width: 30px; font-size: 22px; line-height: 26px; \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-text')} \\{ gap: 6px; \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-top')} \\{ flex-direction: row; align-items: center; gap: 14px; \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-line')} \\{[^}]*font-size: 13px;`));
  assert.match(css, new RegExp(`${at('\\.board-card-bar')} \\{ height: 4px; margin-top: 0; \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-days')} \\{ height: 18px; margin-top: 0; \\}`));
  assert.match(css, new RegExp(`${at('\\.board-card-day > b')} \\{ display: none; \\}`), 'no day letters');
  // Shut, the name stays over its line, as the column did.
  assert.match(css, /html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) \.board-card-top \{ display: flex; flex-direction: column; gap: 4px; min-width: 0; \}/);
  // Under 520px of list the name and the line may wrap.
  assert.match(css, new RegExp(`@container ai-list \\(max-width: 519\\.98px\\) \\{[^@]*${at('\\.board-card-top')} \\{ flex-wrap: wrap; gap: 2px 10px; \\}`));
  // The size eases, but not for reduced motion.
  assert.match(css, /\.board-card-head \{ transition: min-height \.2s ease, padding \.2s ease, gap \.2s ease; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*html:root :is\(#ai-screen, #dev-board-list, #communities-all-cards\) :is\(\.board-card-head, \.board-card-n\) \{ transition: none; \}/);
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
  assert.match(css, new RegExp(`\\n${head}var\\(--ws-pin-top, 0px\\) \\+ var\\(--dev-ws-head-top, 0px\\) \\+ var\\(--ws-head-gap\\)\\); \\}\\n@media \\(max-width: 699\\.98px\\) \\{\\s*${head}var\\(--ws-band-top\\) \\+ 18px \\+ var\\(--ws-head-gap\\)\\); \\}\\s*\\}`));
  assert.match(css, new RegExp(`@media \\(min-width: 700px\\) and \\(max-width: 767\\.98px\\) \\{\\s*${head}var\\(--ws-pin-top, 0px\\) - 15px \\+ 18px \\+ var\\(--ws-head-gap\\)\\); \\}\\s*\\}`));
  assert.match(css, /@media \(min-width: 768px\) \{\s*html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.dev-ws-pane-head \{ top: calc\(var\(--ws-pin-top, 0px\) \+ var\(--ws-head-gap\)\); \}\s*\}/);
  const restated = at('#dev-workshop .dev-ws[data-ws-tab="all"] .dev-ws-pane-head {\n    top: var(--ws-pin-top, 0px);');
  assert.ok(restated > 0, 'the rule the widest offset restates');
  assert.ok(at('[data-ws-view="list"] .dev-ws-pane-head { top: calc(var(--ws-pin-top, 0px) + var(--ws-head-gap)); }') > restated, 'each after the rule it restates');
  // The Board keeps its pane: the list's rules come after the board's and name the list view.
  assert.ok(css.indexOf(`html:root #dev-workshop .dev-ws[data-ws-tab="all"][data-ws-view="list"] { --ws-head-gap: 8px; }`)
    > css.indexOf('#dev-workshop.dev-ws-has-board .dev-ws[data-ws-head-pinned] .dev-ws-pane-head {'), 'after the board\'s pinned head');
  assert.doesNotMatch(css, /\.dev-ws\[data-ws-tab="all"\]:not\(\[data-ws-view/, 'the Board view is not touched');
});

test('Yours narrows the rows and leaves every shut card as it was: Done keeps its days, its tag and its deck, and says this week (1 Dec 2026)', () => {
  const list = read(LIST);
  const body = list.slice(list.indexOf('if (newWorkshop) {'), list.indexOf('// ── Everyone\'s:'));
  // Only the filter bar's search and filters narrow how the cards are drawn.
  assert.match(body, /const doneShown = doneRows\(doneItems, filtering,/, 'Done\'s head is this week\'s, of yours, under Yours');
  assert.match(body, /const doneWeek = !filtering && /, 'Yours keeps Done\'s days');
  assert.match(body, /badge: !loading && !doneCol\?\.pending && !filtering && liveToday \?/, 'Yours keeps "3 today"');
  assert.match(body, /peeks: filtering \? doneLines : doneShown\.lines,/, 'the deck is this week\'s, of yours');
  assert.match(body, /narrowed=\{filtering\}/, 'the open cards are not held open by Yours');
  assert.doesNotMatch(body, /(?:days|badge|peeks):[^\n]*!narrowed/, 'no shut card\'s look turns off for Yours');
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
  // And the days are yours, this week's.
  assert.deepEqual(d.doneDays(mine, false, now).map((x) => x.n), [1, 1, 0, 0, 0, 0, 0]);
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

test('the Workshop list\'s head card, its cards\' own look and the new chat beside it (9 Dec 2026)', () => {
  // The head card: who this is over the controls, from 768px; the hero scrolls away and the controls pin.
  const head = read('frontend/src/features/dev-board/workshop/workshop-head.tsx');
  assert.match(head, /<div className="dev-ws-headhero" data-ws-head-hero="">/);
  assert.match(head, /onClick=\{\(e\) => toggleSwitcher\('list', e\.currentTarget\)\}/, 'the name is the switch to another community\'s list');
  assert.match(head, /data-ws-back-hub=""/);
  const ws = read(WORKSHOP);
  assert.match(ws, /const headCard = !!\(newWorkshop && tab === 'all' && group === 'stage' && listView && slug && signedInViewer\(\)\);/);
  const pane = ws.slice(ws.indexOf('<section className="dev-ws-pane" data-ws-pane="">'));
  assert.ok(pane.indexOf('<WorkshopHeadHero') < pane.indexOf('<div className="dev-ws-pane-head">'), 'the hero stands over the sticky head, not in it');
  assert.ok(pane.indexOf('<BackToHub') < pane.indexOf('<div className="dev-ws-viewbar"'), 'Back to Hub, then Board | List');
  assert.match(ws, /\{headCard \? <BackToHub onHub=\{\(\) => upTab\('status'\)\} \/> : null\}/);
  for (const id of ['project:workshop.head.backToHub', 'project:boardList.group.doneWeek']) assert.ok(message(id), id);

  // The cards: the Workshop's look, its rows folding in and out once opened, and its line a label over the bar.
  const list = read(LIST);
  assert.match(list, /look="workshop"/);
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /const folds = look === 'workshop' && !href;/);
  assert.match(card, /className="board-card-fold" data-board-card-body="" data-fold=\{shown \? 'open' : 'shut'\} inert=\{!shown\}/, 'a shut fold cannot be reached');
  const css = read('public/css/app.css');
  assert.match(css, /html:root #dev-board-list \.board-card-fold\[data-fold="shut"\] \{ grid-template-rows: 0fr; \}/);
  assert.match(css, /html:root #dev-board-list :is\(\.board-card-fold, \.board-card-fold-in, \.board-card-tip\) \{ transition: none; \}/, 'still for reduced motion');

  // The new chat beside it: one card, About and Agent over the box, the starts under it; the tab keeps its pane.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /<NewThreadLook\.Provider value="workshop">/);
  const pane2 = read('frontend/src/features/messages/new-thread.tsx');
  assert.match(pane2, /const workshop = useContext\(NewThreadLook\) === 'workshop' && docked;/);
  const ask = pane2.slice(pane2.indexOf('<div className="messages-ws-ask-card">'));
  assert.ok(ask.indexOf('{composerBar}') > 0 && ask.indexOf('{composerBar}') < ask.indexOf('className="messages-ws-starts"'), 'the box, then the starts');
  assert.match(pane2, /agent=\{workshop\}/);
  for (const id of ['messages:newThread.workshop.title', 'messages:newThread.workshop.sub', 'messages:newThread.builder.chipAgent']) assert.ok(message(id), id);
});

test('the Workshop\'s four cards are one card, and the chat beside them is centred on them (9 Dec 2026)', () => {
  // The join is drawn: each section stays the list's own child (a declared check selects them so).
  const css = read('public/css/app.css');
  const W = '.board-card[data-board-card-look="workshop"]';
  const P = `html:root #dev-board-list .ai-lists > ${W}`;
  assert.ok(css.includes(`${P} + ${W} { margin-top: -16px; }`), 'a section after another pulls up over the list\'s 16px gap');
  assert.match(css, /html:root #dev-board-list\[data-board-list-look="cards"\] > \.ai-lists,\nhtml:root #ai-screen \.ai-lists\[data-ai-look="cards"\] \{ gap: 16px; \}/, 'the gap the join pulls over');
  assert.ok(css.includes(`${P}:not(${W} + *) {\n  border-start-start-radius: 20px; border-start-end-radius: 20px;`), 'the first keeps the top corners');
  assert.ok(css.includes(`${P}:not(:has(+ ${W})) {\n  border-end-start-radius: 20px; border-end-end-radius: 20px;`), 'the last keeps the bottom ones');
  assert.match(css, /inset 0 1px 0 var\(--one-line\), var\(--one-lift\);/, 'the lift under the last alone');

  // The chat's card centred on the list's column, from the head card's top to the cards' foot.
  const { listBand } = loadTsx('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.deepEqual(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 720 }, 330), { top: 53, bottom: 180 });
  assert.deepEqual(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 1015 }, 330), { top: 53, bottom: 0 }, 'a list taller than the window: down to the column\'s foot');
  assert.equal(listBand({ top: 56, bottom: 900 }, { top: 109, bottom: 400 }, 330), null, 'too short for the card: centred in the column as before');
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /const band = useListBand\(asideRef, !over\);/);
  assert.match(chat, /const bandStyle = band \? \{ '--ws-band-top': `\$\{band\.top\}px`, '--ws-band-bottom': `\$\{band\.bottom\}px` \} as CSSProperties : undefined;/);
  assert.match(css, /> \.messages-ws-ask::after \{\n  content: ""; flex: none; height: var\(--ws-band-bottom, 0px\);\n\}/, 'the space below is a spacer: .platform-safe-scroll holds the bottom padding');
});

test('the Workshop\'s one card shows who each section is about, as faces in the deck\'s place (9 Dec 2026)', () => {
  const { cardPeople, CARD_FACES } = loadTsx('frontend/src/features/dev-board/list/task-model.ts');
  assert.equal(CARD_FACES, 3);
  const rows = [
    { who: { name: 'sam' }, task: { stage: 'approval', asks: 'vote' } },
    { who: { you: true }, task: { stage: 'making' } },
    { who: { name: '@Sam' }, task: { stage: 'making' } },
    { who: { bot: true }, task: { stage: 'making' } },
    { who: { name: 'pat' }, task: { stage: 'answer', waitsOn: 'lee' } },
    { who: null, task: { stage: 'making' } },
    { who: { name: 'jo' }, task: { stage: 'making' } },
  ];
  // Needs you and In progress: who made each row, each once, never you, Homeroom bot by its mark.
  assert.deepEqual(plain(cardPeople('needs', rows)), { people: [{ name: 'sam' }, { bot: true }, { name: 'pat' }], total: 4 });
  assert.deepEqual(plain(cardPeople('progress', rows.slice(0, 4))), { people: [{ name: 'sam' }, { bot: true }], total: 2 });
  // Waiting on someone: the one person a request waits on, else who made it.
  assert.deepEqual(plain(cardPeople('others', rows.slice(3, 5))), { people: [{ name: 'lee' }], total: 1 }, 'never Homeroom bot');
  // Done keeps its deck; nobody to show is the deck too.
  assert.deepEqual(plain(cardPeople('done', rows)), { people: [], total: 0 });
  assert.deepEqual(plain(cardPeople('needs', [{ who: { you: true } }])), { people: [], total: 0 });

  // Each list says who made each row: the Workshop's board rows and the tab's lines alike.
  assert.match(read('frontend/src/features/dev-board/list/board-list.tsx'), /who: b\.mine \? \{ you: true \} : b\.byBot \? \{ bot: true \} : cardMaker\(b\.by\),/);
  assert.match(read('public/js/app-view.js'), /kind: 'change', noun: 'change', n: null, by, mine: !!mineBy,\n(?:\s+\/\/.*\n)+\s+byBot: isBot,/, 'the bot is told by its account, never by its name on screen');
  const lines = read('frontend/src/features/ai/lines.ts');
  assert.match(lines, /who: row\.rootId \? \{ you: true \} : row\.maker \|\| null,/);
  assert.match(lines, /by: th\.by \|\| null,\n\s+who: makerOf\(th\),/);

  // Drawn on the Workshop's look alone, in the deck's place, Done and a door excepted.
  assert.match(read('frontend/src/features/dev-board/list/task-cards.tsx'), /people=\{look === 'workshop' \? cardPeople\(key, lines\) : null\}/);
  const card = read('frontend/src/features/dev-board/list/list-card.tsx');
  assert.match(card, /look === 'workshop' && people && people\.people\.length && id !== 'done' && id !== 'threads'\n\s+\? <Faces card=\{id\} people=\{people\.people\} total=\{people\.total\} \/>\n\s+: <Peek lines=\{peeks\} \/>/);
  assert.match(card, /<PersonAvatar key=\{p\.name!\} name=\{p\.name!\} size=\{null\} className="board-card-face" data-board-card-face="" \/>/, 'a person is the one round picture every surface draws');
  assert.match(card, /<span className="sr-only">\{t\(PEOPLE_WORDS\[card\], \{ people: said \}\)\}<\/span>/, 'a screen reader hears who');
  assert.equal(message('project:boardList.card.people.needs'), 'Asked by {{people}}');
  assert.equal(message('project:boardList.card.people.others'), 'Waiting on {{people}}');
  assert.equal(message('project:boardList.card.people.progress'), 'Started by {{people}}');
  const css = read('public/css/app.css');
  assert.match(css, /html:root #dev-board-list \.board-card-face \+ \.board-card-face \{ margin-inline-start: -8px; \}/);
  assert.match(css, /box-shadow: 0 0 0 2px var\(--one-surface\);/, 'ringed in the card\'s surface');
  assert.match(css, /@container ai-list \(max-width: 519\.98px\) \{\n  html:root #dev-board-list \.board-card-faces \{ display: none; \}\n\}/, 'a narrow list drops them as it drops the deck');
});
