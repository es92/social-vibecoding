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
  assert.match(list, /import \{ AiBands, Band, BandHead, BandNote, BandRows, BotHero, HeadCard, LoadingLines, NothingNeedsYou \} from '\.\.\/\.\.\/ai\/lists';/);
  const all = list.slice(list.indexOf('// ── Everyone\'s'), list.indexOf('/** The item a page address names'));
  assert.match(all, /<div className="ai-lists flex min-w-0 flex-col gap-3">/, 'in the tab\'s column, where its look applies');
  for (const key of ['needs', 'others', 'progress', 'backlog', 'done']) {
    assert.match(all, new RegExp(`band\\('${key}', '`), `${key} is one of the tab's bands`);
  }
  assert.match(list, /<Band flush sheet=\{key\} list=\{list\} sectionProps=\{\{ 'data-board-list-group': key \}\} head=\{head\}>/,
    'each band keeps the group key the declared checks find it by');
  assert.match(all, /<BandRows lines=\{needLines\} first=\{first\(BAND_FIRST\.needs\)\} \/>/, 'Show more as the tab has it');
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
  assert.equal(message('project:boardList.group.backlog'), 'Not started');
  assert.equal(message('project:boardList.heading.count', { count: 3, group: 'Needs you' }), 'Needs you · 3');
  // The tab's look reaches this list: no rule of the old cards is left.
  const css = read('public/css/app.css');
  assert.doesNotMatch(css, /\.board-list-(card|tile|fold|head|group|note)\b/);
});

test('Your work is the Homeroom bot tab\'s own lists, and the page offers both views', () => {
  const list = read(LIST);
  // The tab's reads, rules and row builder, not rules of this view's own.
  assert.match(list, /import \{ forgetDesk, readDesk, type DeskFailure \} from '\.\.\/\.\.\/ai\/desk';/);
  assert.match(list, /import \{ BAND_FIRST, useAiLines, verbOf, type Line, type LineEnd \} from '\.\.\/\.\.\/ai\/lines';/);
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
  assert.match(workshop, /<BoardList slug=\{slug \|\| ''\} openKey=\{sideKey\} openRef=\{openRefBeside\} openThread=\{openThreadBeside\} onNewChat=\{newChatBeside\} \/>/);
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
  assert.match(beside, /import \{ SideDivider \} from '\.\.\/workshop\/side-divider';/);
  assert.match(beside, /className="dev-ws-side dev-ws-side-empty" data-ws-side-empty="">\s*<SideDivider \/>/,
    'the handle is the empty box\'s first child');

  // 30 Nov 2026: portalled to <body> as the item's panel is, it goes with the
  // project page as the panel does (#6145), and is not left over the next
  // screen (it stood in the Homeroom bot tab's column with a request open).
  const workshopSrc = read(WORKSHOP);
  assert.match(workshopSrc, /\{listView && sideWide && pageShown && !\(sideOpen && sideItem\)\n\s+\? \(botId && slug \? <BesideChat botId=\{botId\} slug=\{slug\} at=\{chatAt\} \/> : signedInViewer\(\) \? null : <BesideEmpty \/>\)\n\s+: null\}/,
    'the place beside the list is drawn only while the project page is shown: the chat, or a guest\'s empty box');
  assert.match(workshopSrc, /const pageShown = useVisibility\('app-view', true\);/, 'the same flag the panel goes with');

  const panel = read('frontend/src/features/dev-board/workshop/side-panel.tsx');
  assert.match(panel, /import \{ SideDivider \} from '\.\/side-divider';/);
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

test('the list leads with the Homeroom bot tab\'s head, and New chat and a private thread open beside it (30 Nov 2026)', () => {
  const list = read(LIST);
  // The tab's own head line over either view, for somebody signed in.
  assert.match(list, /import \{ AiBands, Band, BandHead, BandNote, BandRows, BotHero, HeadCard, LoadingLines, NothingNeedsYou \} from '\.\.\/\.\.\/ai\/lists';/);
  assert.match(list, /<HeadCard flush>\s*<BotHero heading=\{false\} ready=\{ready\} needCount=\{needCount\} progressCount=\{progressCount\} newChat=\{<NewChatButton onOpen=\{openNewChat\} \/>\} \/>\s*<\/HeadCard>/);
  assert.match(list, /\{headCard\(read, lines\.needCount, lines\.progressCount\)\}/, 'ticked: the tab\'s own counts');
  assert.match(list, /\{headCard\(!loading && desk\.settled, needLines\.length, progressLines\.length\)\}/, 'unticked: the bands\' counts');
  // New chat beside the list, else the tab's New chat set to this project.
  assert.match(list, /if \(onNewChat && onNewChat\(\)\) return;\s*if \(typeof window !== 'undefined'\) window\.location\.hash = botNewAddress\(\{ project: slug \}\);/);
  // A private thread beside the list, else on the tab; its row is lit while it is open there.
  assert.match(list, /if \(openThread && openThread\(rootId\)\) return;\s*window\.location\.hash = botTabAddress\(\{ threadRootId: rootId \}\);/);
  assert.match(list, /const chatRoot = chat\.embedded && chat\.host === WORKSHOP_CHAT_HOST \? chat\.threadRootId : null;\s*const lit = chatRoot \? `private:\$\{chatRoot\}` : litKey\(openKey, slug, entries\);/);
  // Empty, everyone's bands say so in the tab's words.
  assert.match(list, /: <NothingNeedsYou progressCount=\{progressLines\.length\} \/>/);
  assert.match(list, /tm\('messages:ai\.band\.progressEmpty'\)/);
  assert.match(list, /<BandNote>\{tm\('messages:ai\.history\.empty'\)\}<\/BandNote>/);
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  for (const id of ['boardList.empty.needs', 'boardList.empty.progress', 'boardList.empty.done']) assert.equal(catalog[id], undefined, id);

  // The chat beside the list is the tab's own, a second page that embeds it.
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /export const WORKSHOP_CHAT_HOST = 'workshop';/);
  assert.match(chat, /<NewThreadDocked\.Provider value>\s*<EmbeddedConversation conversationId=\{botId\} active at=\{at\} threadsOnly host=\{WORKSHOP_CHAT_HOST\} \/>\s*<\/NewThreadDocked\.Provider>/);
  assert.match(chat, /<aside id="dev-ws-chat" className="dev-ws-side dev-ws-side-chat" data-ws-side-chat="">\s*<SideDivider \/>/);
  // Never empty: a new chat set to this project whenever nothing else is open in it.
  assert.match(chat, /if \(blank \|\| threadOpen \|\| asked\.current\) return;\s*startNewThread\(botId, \{ project: slug, builder: 'homeroom' \}\);/);
  // The tab's own copy is named too, so the two take turns.
  assert.match(read('frontend/src/features/ai/index.tsx'), /<EmbeddedConversation conversationId=\{botId!\} active=\{visible && columnOpen\} at=\{at\} threadsOnly host="ai" \/>/);
  // The Workshop's openers.
  const workshop = read(WORKSHOP);
  assert.match(workshop, /const chatWanted = listView && sideWide && pageShown && signedInViewer\(\);\s*const botId = useBotChatId\(chatWanted\);/);
  assert.match(workshop, /<BoardList slug=\{slug \|\| ''\} openKey=\{sideKey\} openRef=\{openRefBeside\} openThread=\{openThreadBeside\} onNewChat=\{newChatBeside\} \/>/);
  // And app.css draws what is inside it by the tab's column rules.
  const css = read('public/css/app.css');
  assert.match(css, /^#dev-ws-chat > \.ai-main-pane \{ position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; \}$/m);
  assert.match(css, /^html:root :is\(#ai-screen, #dev-ws-chat\) \.ai-main-pane \.messages-layout > \[data-bot-new-thread-docked\] \{$/m);
  assert.match(css, /^html:root :is\(#ai-screen, #dev-board-list\) \[data-ai-sheet="head"\] \{/m);
  assert.doesNotMatch(css, /:is\(#dev-topic-thread, #ai-screen\)(?!, #dev-ws-chat)/, 'a private thread\'s page is drawn as it is on the tab');
});
