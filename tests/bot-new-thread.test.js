'use strict';

// #6071 follow-up: a new thread with Homeroom bot, from its "+"
// (frontend/src/features/messages/new-thread.tsx), without a database (the
// thread itself is made against PostgreSQL in
// private-threads-postgres.test.js; 1 Nov 2026, a screen drawn in it in
// design-threads-postgres.test.js).
//
// What this pins:
//   1. The "+" is in the Homeroom bot tab's header and in the bot chat's
//      header in Messages, and is nothing without the chat it opens beside.
//   2. The blank thread's first render reads nothing and saves nothing. It
//      opens (5 Nov 2026) on the ways to start, each a pill whose words a tap
//      writes into the box, and on Any project, a chip over the box that
//      opens the "Your communities" rows (project-picker.tsx): no web select.
//   3. The kind of change is read off the start a message begins with.
//   4. The thread is made on the first send, through a same-origin door.
//   5. A started thread is headed by its kind of change and its project, and
//      in the Homeroom bot tab the blank thread takes Main Chat's place.
//   6. Its box is the conversation composer's card, piece for piece.
//   7. 1 Nov 2026: a design start says to describe the screen, and Homeroom
//      bot draws it: no screen to pick.
//   8. 10 Nov 2026: a second chip says who works on it (thread-builder.tsx).
//      Homeroom bot is the default and its send is untouched. With Claude
//      Code or ChatGPT nothing is sent here: the send opens the product with
//      the person's own words in the link, and until Homeroom's connector is
//      connected there the steps to add it take the thread's place.
//
// Run with: node --test tests/bot-new-thread.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const NEW_THREAD = 'frontend/src/features/messages/new-thread.tsx';

function load() {
  const calls = [];
  const api = new Proxy({}, { get: (_t, name) => (...args) => { calls.push([name, args]); return new Promise(() => {}); } });
  const mod = loadTsx(NEW_THREAD, {
    stubs: {
      './api': api,
      './store': { closeThread: () => calls.push(['closeThread']), openThread: () => {} },
    },
  });
  return { mod, calls };
}

test('New chat is the Homeroom bot tab\'s labelled button, at the end of its head\'s line, and is drawn before anything is read', () => {
  // 14 Nov 2026: where the "+" disc was. Every conversation with the bot is
  // a thread and there is no Main Chat to type into, so this is how one
  // starts; the bot chat's header in Messages, which had a "+" too, is no
  // longer drawn anywhere.
  const { NewChatButton } = loadTsx('frontend/src/features/ai/new-chat-button.tsx');
  const label = message('messages:newThread.start');
  assert.equal(label, 'New chat');
  assert.equal(message('messages:newThread.title'), 'New chat', 'and the screen it opens is called the same');
  const html = renderToHtml(createElement(NewChatButton, { onOpen() {} }));
  assert.match(html, /^<button type="button" title="New chat" data-bot-new-thread="" data-ai-new-chat="" class="rounded-full bg-violet-600 [^"]*"><svg/, 'the page\'s one filled button, in the accent');
  assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg><span>New chat<\/span><\/button>$/, 'a plus, then its words');
  // 10 Dec 2026 (one Workshop shell): the page hands it to the list's head,
  // the Workshop's pane, as the Workshop's full-width line, after the
  // picker's pill and before the search (../dev-board/list/list-pane.tsx).
  const ai = read('frontend/src/features/ai/index.tsx');
  assert.match(ai, /newChat=\{<NewChatLine onOpen=\{openNewChat\} \/>\}/);
  const lists = read('frontend/src/features/ai/lists.tsx');
  assert.match(lists, /<AllProjectsSwitch face=\{face\} \/>\s*\{newChat\}\s*<div className="dev-ws-tools" data-ai-tools="">/, 'in the head\'s line, before the search');
  assert.doesNotMatch(read('frontend/src/features/messages/index.tsx'), /NewThreadButton/);
  assert.doesNotMatch(read(NEW_THREAD), /NewThreadButton/);
  // Its look is the Workshop's line, the button and its words at any width.
  assert.match(read('frontend/src/features/dev-board/list/list-pane.tsx'), /<span className="dev-ws-newchat" data-ws-new-chat="">\s*<NewChatButton onOpen=\{onOpen\} \/>\s*<\/span>/);
});

test('New chat opens set to a project: the one chip picked, else the project last left, else Any project; a page in the column is carried', () => {
  const ai = read('frontend/src/features/ai/index.tsx');
  const fn = ai.slice(ai.indexOf('  function newChatPreset(): NewThreadPreset {'), ai.indexOf('  const openNewChat = () => {'));
  assert.match(fn, /const project = picked\.length === 1 \? picked\[0\] : communityScopeStore\.get\(\)\.slug \|\| null;\n\s+return \{ project, builder: 'homeroom' \};/);
  // What a row opened in the column (a request, a change, a decision) goes
  // into the new chat's box, with its own project: it used to ride in Main
  // Chat's box (#6212).
  assert.match(fn, /const route = column\?\.at === 'page' \? column\.route : null;/);
  assert.match(fn, /if \(about\) return \{ project: about\.appSlug, builder: 'homeroom', object: about \};/);
  // 10 Dec 2026 (one Workshop shell): it opens in the Workshop's column,
  // beside the list from 1180px and over it below. 11 Dec 2026: before the
  // chat is known (a cold load) it opens at once all the same, and is the
  // chat's once it is (new-thread.tsx BEFORE THE CHAT IS KNOWN).
  assert.match(ai, /const startChat = \(preset: NewThreadPreset\) => \{\n\s+sidePanel\(\)\?\.close\?\.\(\);\n\s+setAt\(null\);\n\s+if \(botId\) startNewThread\(botId, preset\);\n\s+else startPendingNewThread\(AI_CHAT_HOST, preset\);\n\s+if \(!sideWide\) setChatOver\(true\);\n\s+\};\n\s+const openNewChat = \(\) => startChat\(newChatPreset\(\)\);/);
  // An address that names no project takes the page's own; one that names it keeps it.
  assert.match(ai, /const own = named\.project \? null : newChatPreset\(\);\n\s+startChat\(own \? \{ \.\.\.own, builder: named\.builder \} : named\);/);
  // The column's resting New chat opens set the same way.
  assert.match(ai, /preset=\{restingPreset\}/);
  // The panel takes what it was opened set to, again when it is already open.
  const { mod, calls } = load();
  mod.startNewThread(7, { project: 'run-club', builder: 'homeroom' });
  assert.deepEqual(calls, [['closeThread']], 'a thread open there gives way; nothing is made or read');
  const html = renderToHtml(createElement(mod.NewThreadPanel, { conversationId: 7 }));
  assert.match(html, /data-bot-new-thread-project="run-club"/);
  assert.match(html, /<div class="messages-thread-name">New chat<\/div>/);
  mod.closeNewThread();
});

// 27 Dec 2026: two pages' chat columns are on the page together while one
// screen gives way to another. All workshop threads' waited for its chat, the
// project's Workshop knew it, and both new chats were one value: each column
// opened its own over the other's until React stopped them (error #185), and
// All workshop threads stayed an empty page until a reload. The whole way
// there: tests/thread-links-browser.test.js.
test('a new chat waiting for its chat is its own page\'s: another page\'s neither takes it, closes it nor changes what it is set to', () => {
  const about = (mod, conversationId, host) => (renderToHtml(createElement(mod.NewThreadPanel, { conversationId, host }))
    .match(/data-bot-new-thread-project="([^"]*)"/) || [])[1];

  // Side by side: All workshop threads', waiting, and a Workshop's, known.
  const { mod } = load();
  mod.startPendingNewThread('ai', { project: 'run-club', builder: 'homeroom' });
  mod.startNewThread(7, { project: 'gym-tracker', builder: 'homeroom' });
  assert.equal(mod.newThreadPending('ai'), true, 'opening one in the known chat leaves the waiting one open');
  assert.equal(mod.newThreadPending('workshop'), false, 'and it is not the Workshop\'s');
  assert.equal(mod.newThreadIn(), 7);
  assert.equal(about(mod, null, 'ai'), 'run-club', 'each keeps what it was set to');
  assert.equal(about(mod, 7, 'workshop'), 'gym-tracker');
  assert.equal(mod.adoptNewThread(7, 'workshop'), false, 'the Workshop has none waiting to take');
  assert.equal(mod.newThreadPending('ai'), true);

  // The page learns its chat after the other opened one there: the later one stays.
  assert.equal(mod.adoptNewThread(7, 'ai'), true);
  assert.equal(mod.newThreadPending('ai'), false);
  assert.equal(about(mod, 7, 'workshop'), 'gym-tracker', 'the arriving page\'s new chat is still about its own project');
  mod.closeNewThread('workshop');
  assert.equal(mod.newThreadIn(), null);

  // Two that wait are two.
  mod.startPendingNewThread('ai', { project: 'run-club', builder: 'homeroom' });
  mod.startPendingNewThread('workshop', { project: 'gym-tracker', builder: 'homeroom' });
  assert.equal(about(mod, null, 'ai'), 'run-club');
  assert.equal(about(mod, null, 'workshop'), 'gym-tracker');
  mod.closeNewThread('workshop');
  assert.equal(mod.newThreadPending('ai'), true, 'closing one leaves the other');
  mod.closeNewThread('ai');
  assert.equal(mod.newThreadPending('ai'), false);
});

test('a page\'s own new chat takes the place of one left open in the chat by the last page', () => {
  const about = (mod, conversationId, host) => (renderToHtml(createElement(mod.NewThreadPanel, { conversationId, host }))
    .match(/data-bot-new-thread-project="([^"]*)"/) || [])[1];
  const { mod } = load();

  // The last project's, left open in the chat; then this page's, before it knows the chat.
  mod.startNewThread(7, { project: 'gym-tracker', builder: 'homeroom' });
  mod.startPendingNewThread('workshop', { project: 'run-club', builder: 'homeroom' });
  assert.equal(about(mod, 7, 'workshop'), 'run-club', 'the page draws its own up to the moment the chat takes it');
  assert.equal(mod.adoptNewThread(7, 'workshop'), true);
  assert.equal(about(mod, 7, 'workshop'), 'run-club', 'and the chat\'s is that one from then on, not the last project\'s');

  // Closed before the chat is known: the older one goes with it, or the page
  // would find that open, about the last project, once it knew its chat.
  mod.startNewThread(7, { project: 'gym-tracker', builder: 'homeroom' });
  mod.startPendingNewThread('workshop', { project: 'run-club', builder: 'homeroom' });
  mod.closeNewThread('workshop');
  assert.equal(mod.newThreadPending('workshop'), false);
  assert.equal(mod.newThreadIn(), null);

  // A page come back to, its chat still not known: its new chat is outdated
  // once another page has opened one, and is set afresh.
  mod.startPendingNewThread('ai', { project: null, builder: 'homeroom' });
  assert.equal(mod.newThreadOutdated('ai'), false, 'its own is the last one opened');
  mod.startPendingNewThread('workshop', { project: 'run-club', builder: 'homeroom' });
  assert.equal(mod.newThreadOutdated('ai'), true);
  assert.equal(mod.newThreadOutdated('workshop'), false);
  mod.startPendingNewThread('ai', { project: 'run-club', builder: 'homeroom' });
  assert.equal(mod.newThreadOutdated('ai'), false);
  assert.equal(about(mod, null, 'ai'), 'run-club', 'about the project just left');
  mod.closeNewThread('ai');
  mod.closeNewThread('workshop');
});

const stripTags = (text) => text.replace(/<\/?\d+>/g, '');
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('the blank thread reads nothing and saves nothing in its first render, and opens on the ways to start', () => {
  const { mod, calls } = load();
  const html = renderToHtml(createElement(mod.NewThreadPanel, { conversationId: 7 }));
  assert.deepEqual(calls, [], 'no request, and no thread made, by opening it');
  assert.match(html, /data-bot-new-thread-pane=""/);
  assert.doesNotMatch(html, /<select/, 'no plain web select for the project or the kind');
  assert.match(html, new RegExp(escapeRe(message('messages:newThread.welcome.title'))));
  assert.match(html, new RegExp(escapeRe(message('messages:newThread.welcome.sub'))));
  // The five starts, in order, each a pill that is not yet the message's.
  const keys = [...html.matchAll(/data-bot-new-thread-opener="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys, ['fix', 'add', 'redesign', 'newPage', 'ask']);
  assert.equal((html.match(/class="messages-start"[^>]*aria-pressed="false"/g) || []).length, 5);
  for (const start of mod.NEW_THREAD_STARTS) {
    const words = message(start.text);
    assert.equal(stripTags(message(start.label)), `${words}…`, `${start.key}: the pill says the words it writes, then "…"`);
    assert.match(html, new RegExp(`${escapeRe(words)}<span class="messages-start-more">…</span>`));
  }
  // Any project, on the chip over the box; the picker is not drawn until it is opened.
  // One look (25 Nov 2026): the chip is also the shared menu chip (one-chip).
  assert.match(html, new RegExp(`class="messages-project-chip one-chip" data-bot-new-thread-project=""[^>]*aria-expanded="false"[^>]*>[\\s\\S]*?${escapeRe(message('messages:newThread.anyProject'))}`));
  assert.doesNotMatch(html, /id="bot-project-picker"/);
  assert.doesNotMatch(html, /data-bot-new-thread-draws/, 'the drawing line only once a design start begins the message');
  assert.deepEqual([...mod.CHANGE_KINDS], ['any', 'fix', 'add', 'design']);
  const server = require('../src/services/private-threads');
  assert.deepEqual(Object.keys(server.CHANGE_KINDS), [...mod.CHANGE_KINDS], 'the kinds the server knows');
  for (const start of mod.NEW_THREAD_STARTS) assert.ok(mod.CHANGE_KINDS.includes(start.kind), `${start.key} is for a kind the server knows`);
});

test('docked beside the bot tab\'s lists, New chat is the column\'s resting state: drawn as cards, with no ✕ (24 Nov 2026)', () => {
  const { mod } = load();
  const close = new RegExp(`aria-label="${escapeRe(message('messages:newThread.close'))}"`);
  // A phone's drawer and Messages: the ✕ is there, and closes the new chat.
  const loose = renderToHtml(createElement(mod.NewThreadPanel, { conversationId: 7 }));
  assert.match(loose, close);
  assert.doesNotMatch(loose, /data-bot-new-thread-docked/);
  // The docked column (#7039 never leaves it empty): no ✕, and no control in its place.
  const docked = renderToHtml(createElement(mod.NewThreadDocked.Provider, { value: true }, createElement(mod.NewThreadPanel, { conversationId: 7 })));
  assert.doesNotMatch(docked, close);
  assert.match(docked, /data-bot-new-thread-docked=""/);
  const head = docked.match(/<header class="messages-thread-header">([\s\S]*?)<\/header>/);
  assert.ok(head, 'the head is drawn');
  assert.doesNotMatch(head[1], /<button/, 'nothing to press in the head while the list is there');
  assert.match(head[1], new RegExp(escapeRe(message('messages:newThread.title'))));
  assert.match(head[1], new RegExp(escapeRe(message('messages:newThread.sub'))));
  // Only the Workshop's column provides it, and All workshop threads mounts
  // that same column (10 Dec 2026).
  const ai = read('frontend/src/features/ai/index.tsx');
  assert.doesNotMatch(ai, /<NewThreadDocked\.Provider value>/);
  assert.match(ai, /<BesideChat\b/);
  assert.equal((read('frontend/src/features/dev-board/list/beside-chat.tsx').match(/<NewThreadDocked\.Provider value>/g) || []).length, 1);
  // The look: no sheet round it, a title card, and one card under it for the
  // starts, the choosers and the box, laid in the pane's grid (no offset).
  const css = read('public/css/app.css');
  const pane = 'html:root :is\\(#ai-screen, #dev-ws-chat\\) \\.ai-main-pane \\.messages-layout > \\[data-bot-new-thread-docked\\]';
  assert.match(css, /#dev-ws-chat\[data-ws-side-chat\] \.ai-main-pane:has\(\[data-bot-new-thread-docked\]\) \{\s+background: none;\s+border: 0;\s+border-radius: 0;\s+\}/);
  assert.match(css, new RegExp(`${pane} \\{[^}]*display: grid;[^}]*grid-template-rows: auto minmax\\(0, 1fr\\) auto;`));
  assert.match(css, new RegExp(`${pane}::before \\{[^}]*grid-row: 2 / -1;[^}]*margin: 12px var\\(--thread-gutter\\) 8px;[^}]*border-radius: var\\(--thread-card-r\\);[^}]*background: var\\(--thread-card\\);[^}]*box-shadow: var\\(--thread-card-edge\\);`));
  assert.match(css, new RegExp(`${pane} > \\.messages-thread-header \\{[^}]*margin-inline: var\\(--thread-gutter\\);[^}]*border-radius: var\\(--thread-card-r\\);[^}]*background: var\\(--thread-card-solid\\);[^}]*box-shadow: var\\(--thread-card-edge\\);`));
});

test('the kind is read off the start a message begins with, and a tap writes the start into the box', () => {
  const { mod } = load();
  const starts = mod.NEW_THREAD_STARTS.map((start) => ({ ...start, text: message(start.text) }));
  const kindOf = (words) => (mod.startOf(words, starts) || { kind: 'any' }).kind;
  assert.equal(kindOf('I want to fix an issue with the login button'), 'fix');
  assert.equal(kindOf('I want to add a feature for reminders'), 'add');
  assert.equal(kindOf('  i want to REDESIGN the page where you vote'), 'design', 'case and the space before it do not matter');
  assert.equal(kindOf('I want to design a new page for stats'), 'design');
  assert.equal(kindOf('I have a question about checks'), 'any');
  assert.equal(kindOf('Fix the login button'), 'any', 'words of their own: any kind of change');
  assert.equal(kindOf(''), 'any');
  const fix = starts.find((start) => start.key === 'fix');
  const add = starts.find((start) => start.key === 'add');
  assert.equal(mod.withStart('', fix, starts), 'I want to fix an issue ', 'the caret waits after the words');
  assert.equal(mod.withStart('I want to fix an issue with login', add, starts), 'I want to add a feature with login', 'another start swaps the start and keeps the rest');
  assert.equal(mod.withStart('I want to fix an issue ', add, starts), 'I want to add a feature ');
  assert.equal(mod.withStart('the login button', fix, starts), 'I want to fix an issue the login button', 'their own words follow it');
  const src = read(NEW_THREAD);
  assert.match(src, /const begun = startOf\(words, starts\);/);
  assert.match(src, /aria-pressed=\{begun\?\.key === start\.key\}/, 'the start the message begins with is lit');
  assert.match(src, /setWords\(\(current\) => withStart\(current, start, starts\)\.slice\(0, 8000\)\);\n\s+toField\(\);/);
  assert.match(src, /input\.setSelectionRange\(end, end\);/, 'the caret goes to the end');
});

// #7069: New chat puts the caret in the box, so you can type at once; on a
// touch-only phone it does not, so the keyboard stays down over the starts.
test('#7069: opening a new chat focuses its box', () => {
  const src = read(NEW_THREAD);
  assert.ok(src.includes("import { wantsKeyboardFocus } from '../message-actions/focus';"), 'the same rule Reply uses');
  assert.ok(src.includes('let turns = 0;'));
  const next = src.slice(src.indexOf('function nextNewThread('), src.indexOf('/**\n * The project the last door asked a live preview of'));
  assert.ok(next.includes('turns += 1;\n  return { preset, presetTurn: preset ? turns : last.presetTurn, openTurn: turns };'),
    'every New chat press counts a turn, one over a chat already open too');
  // 11 Dec 2026: the chat taking over a new chat drawn before it was known
  // counts no turn: the caret is not moved and no door's settings are taken
  // again (BEFORE THE CHAT IS KNOWN).
  const adopt = src.slice(src.indexOf('export function adoptNewThread('), src.indexOf('/** Whether the page `host` has a new chat open before its chat is known. */'));
  assert.match(adopt, /if \(!own \|\| !conversationId\) return false;/);
  assert.match(adopt, /opened = own;\n\s+blankIn = conversationId;\n\s+notify\(\);\n\s+return true;/, 'taken as it stands, its turns with it');
  assert.doesNotMatch(adopt, /turns|nextNewThread|takeCarried/);
  assert.ok(src.includes('() => drawnBy(conversationId, host).openTurn,'), 'the panel reads that turn');
  assert.ok(src.includes('useEffect(() => { if (wantsKeyboardFocus()) toField(); }, [pressed]);'),
    'the caret goes in the box where there is a keyboard, never on a touch-only phone');
});

test('the project is chosen from the "Your communities" rows, Any project first', () => {
  const picker = loadTsx('frontend/src/features/messages/project-picker.tsx');
  const info = {
    a: { slug: 'a', name: 'Book Club' }, b: { slug: 'b', name: 'Trail Notes' }, c: { slug: 'c', name: 'Garden Swap' },
  };
  const plain = (value) => JSON.parse(JSON.stringify(value));
  const none = plain(picker.pickerSections(['a', 'b', 'c'], info, ['c', 'a'], ''));
  assert.equal(none.found, null);
  assert.deepEqual(none.recent.map((row) => row.slug), ['c', 'a'], 'Recent: the switcher\'s own');
  assert.deepEqual(none.rest.map((row) => row.slug), ['b'], 'then every other community you are in');
  const searched = plain(picker.pickerSections(['a', 'b', 'c'], info, ['c', 'a'], 'trail'));
  assert.deepEqual(searched.found.map((row) => row.slug), ['b'], 'words in the search take their place');
  assert.deepEqual(plain(picker.pickerSections(null, {}, [], '')), { found: null, recent: [], rest: [] });
  assert.equal(renderToHtml(createElement(picker.ProjectPicker, { open: false, slug: null, anchor: null, onPick() {}, onClose() {} })), '', 'nothing until it is opened');
  const src = read('frontend/src/features/messages/project-picker.tsx');
  // A sheet from the floor on a phone (the kit's when it is there), a menu from 768px.
  assert.match(src, /wide\n\s+\? <PickerMenu slug=\{slug\} anchor=\{anchor\} onPick=\{onPick\} onClose=\{onClose\} \/>\n\s+: <PickerSheet slug=\{slug\} onPick=\{onPick\} onClose=\{onClose\} \/>/);
  assert.match(src, /useSheet\(\{\n\s+kind: 'sheet',/);
  assert.match(src, /className="community-switcher community-switcher-sheet"/);
  assert.match(src, /className="community-switcher community-switcher-menu"/);
  // And the switcher's own row (the shared ListRow with its inset) and tick.
  assert.match(src, /import \{ SWITCHER_ROW, SwitcherTick, switcherRecent, switcherSub \} from '\.\.\/workshop\/community-switcher';/, 'the switcher\'s Recent and its "Public · 23 members" line');
  assert.doesNotMatch(src, /id="community-switcher/, 'its own ids, never the switcher\'s');
  assert.doesNotMatch(src, /goToCommunity/, 'picking a project goes nowhere');
});

test('the thread is made on the first send, through a same-origin door, and the message goes into it', () => {
  const src = read(NEW_THREAD);
  assert.match(src, /const kind: ChangeKind = startOf\(content, starts\)\?\.kind \|\| 'any';\n\s+const made = await api\.startBotThread\(\{ project: project \|\| null, kind \}\);\n\s+await api\.sendMessage\(conversationId, \{\n\s+content, threadRootId: made\.rootId, attachmentIds: attachments\.map\(\(item\) => item\.id\), idempotencyKey: key\(\),\n\s+\.\.\.\(object \? \{ object: referenceOf\(object\) \} : \{\}\),\n\s+\}\);\n\s+closeNewThread\(\);\n\s+openThread\(made\.rootId\);/);
  assert.match(read('frontend/src/features/messages/api.ts'), /request<unknown>\('\/api\/conversations\/homeroom-bot\/new-thread', \{ method: 'POST'/);
  assert.match(read('src/routes/conversations.js'), /router\.post\('\/api\/conversations\/homeroom-bot\/new-thread', conversationActionLimiter, sameOriginBrowserOnly,/);
});

test('a started thread is headed by what it is for, never as a request, and a new chat takes the tab\'s column', () => {
  const { mod } = load();
  const t = (id) => message(id);
  assert.equal(mod.startedThreadTitle(t, 'fix'), 'Fix something broken');
  assert.equal(mod.startedThreadTitle(t, 'design'), 'Design a screen');
  assert.equal(mod.startedThreadTitle(t, undefined), message('messages:newThread.title'));
  const index = read('frontend/src/features/messages/index.tsx');
  assert.match(index, /const started = rootMeta\?\.kind === 'opened_thread' \? rootMeta : null;\n\s+const request = rootMeta && !started \? botRequestNames\(rootMeta\) : null;/);
  assert.match(read('frontend/src/features/messages/api.ts'), /\{ changeKind: String\(pick\(bot, 'changeKind'\)\)/, 'the kind survives the client\'s reading of the metadata');
  const css = read('public/css/app.css');
  assert.match(css, /\.messages-layout-embedded\.messages-has-blank-thread > \.messages-thread-pane \{ display: none; \}/);
  assert.match(css, /\.messages-layout-embedded\.messages-has-blank-thread > \.messages-reply-pane \{ flex: 1 1 auto; margin-inline-start: 0; \}/);
  // On a phone its composer keeps clear of the tab bar, as a thread's does.
  // The chat foot's bar, as a form (1 November 2026), which brings the class.
  assert.match(read(NEW_THREAD), /<ChatComposerBar as="form" className=\{`messages-composer messages-composer-thread\$\{drop\.dragging \? ' messages-composer-dragging' : ''\}`\}/);
});

test('files are dropped, pasted or picked in a blank thread, and ride its first message', () => {
  // The way every other thread takes them (#6256), and the same shared rules
  // (../attachments/limits) so the cap cannot drift between the two boxes.
  const src = read(NEW_THREAD);
  assert.match(src, /import \{ DropOverlay, useFileDrag \} from '\.\.\/attachments\/file-drag';/);
  assert.match(src, /import \{ MAX_ATTACHMENTS, stageFiles \} from '\.\.\/attachments\/limits';/);
  assert.match(src, /const drop = useFileDrag\(\{ onFiles: \(files\) => \{ void addFiles\(files\); \} \}\);/);
  assert.match(src, /\.\.\.drop\.handlers/, 'a drop on the bar lands in attachFiles');
  assert.match(src, /\{drop\.dragging \? <DropOverlay className="messages-drop-overlay" \/> : null\}/);
  // 11 Dec 2026: a file dropped before the chat is known waits as an upload
  // under way until it is (WHAT NEEDS THE CHAT WAITS FOR IT).
  assert.match(src, /api\.uploadAttachment\(await chatReady\(\), file\)/, 'before the thread exists, the bot chat is where a file goes');
  assert.match(src, /onPaste=\{\(e\) => \{ const files = \[\.\.\.e\.clipboardData\.files\]; if \(files\.length\) \{ e\.preventDefault\(\); void addFiles\(files\); \} \}\}/);
  assert.match(src, /aria-haspopup="menu"/);
  assert.match(src, /role="menuitem" disabled=\{attachments\.length \+ uploading >= MAX_ATTACHMENTS\}/, 'the row greys out at four, the "+" does not');
  assert.equal(message('messages:composer.attachFiles'), 'Attach files');
  assert.match(src, /setAddOpen\(false\); fileRef\.current\?\.click\(\)/);
  for (const id of ['messages:composer.uploading', 'messages:composer.addToMessage', 'messages:composer.attachFiles']) {
    assert.ok(src.includes(`t('${id}'`), `${id} is the words the rest of Messages uses`);
  }
  // The × and the picture of a staged file are the shared strip's (#6862).
  assert.match(src, /<PendingStripRows items=\{staged\} onRemove=\{removeStaged\}/);
  assert.doesNotMatch(src, /messages:newThread\.(attach|drop|upload)/, 'no new catalog text');
  // Send is enabled by files alone, and held while an upload runs, or while
  // a send pressed before the chat was known waits for it (`queued`).
  assert.match(src, /disabled=\{busy \|\| queued \|\| dictating \|\| uploading > 0 \|\| \(!words\.trim\(\) && !attachments\.length && !object\)\}/);
  assert.match(src, /if \(busy \|\| dictating \|\| uploading \|\| \(!content && !attachments\.length && !object\)\) return;/);
  assert.match(src, /attachmentIds: attachments\.map\(\(item\) => item\.id\)/);
});

test('its box is the conversation composer\'s card, piece for piece', () => {
  const src = read(NEW_THREAD);
  const composer = read('frontend/src/features/messages/composer.tsx');
  // One message box (27 Nov 2026): the conversation's card also carries
  // its place's id, so the card's opening is matched up to its class.
  for (const piece of [
    '<div className="messages-composer-card"',
    '<div className="messages-composer-row flex items-end gap-1.5" data-stacked={stacked ? \'\' : undefined}>',
    // The "+" holder; its menu hangs off the "+" through the Menu here
    // (lib/menu.ts), so the holder needs no ref of its own.
    '<div className="messages-composer-add"',
    'className="messages-composer-input"',
    'className="messages-send"',
    "aria-label={t('messages:composer.send')}",
    '<ArrowUpIcon aria-hidden="true" />',
    '<div className="messages-composer-count mt-1 px-1 flex justify-end h-[15px]"',
    // The same keys: Enter sends where there is a keyboard, and the box says so.
    '{keysHint ? <p className="mt-1 px-3 text-end text-[11px] leading-[15px] text-zinc-500 dark:text-zinc-400" data-enter-hint="">',
    "title={enterKey ? t('messages:composer.sendShortcut') : undefined}",
  ]) {
    assert.ok(composer.includes(piece), `the conversation composer draws ${piece}`);
    assert.ok(src.includes(piece), `and so does the blank thread's`);
  }
  assert.match(src, /<SpeakButton scope="messages:new-thread" getText=\{\(\) => inputRef\.current\?\.value \|\| ''\} onText=\{setWords\} maxLength=\{8000\} onBusyChange=\{setDictating\} disabled=\{busy\} \/>/, 'dictation, as in every box');
  assert.match(src, /useAutoGrow\(inputRef, words\);/, 'the field grows with what is typed');
  // The project floats over the card, never inside it.
  const bar = src.slice(src.indexOf('<ChatComposerBar as="form"'), src.indexOf('<div className="messages-composer-card">'));
  assert.match(bar, /<div className="messages-project-row">\n\s+<ProjectChip/);
  assert.doesNotMatch(src, /newThread\.(send|hint|kind)\b/, 'the retired words');
  for (const id of ['newThread.send', 'newThread.hint', 'newThread.kind', 'newThread.kinds.any']) {
    assert.throws(() => message(`messages:${id}`), `${id} is retired`);
  }
  const css = read('public/css/app.css');
  assert.match(css, /\.messages-start \{[^}]*font-size: 17px;\n\s+line-height: 22px;/, 'a pill in the box\'s own type');
  assert.match(css, /@media \(min-width: 768px\) \{\n\s+\.messages-start \{ font-size: 15px; \}\n\}/, 'which is 15px from 768px, as the box is');
  assert.match(css, /\.messages-starts \{\n\s+margin-block: auto;/, 'in the middle of the empty thread');
});

test('a design start says to describe the screen, and Homeroom bot draws it: no screen to pick', () => {
  assert.equal(message('messages:newThread.draws'), 'Describe the screen and Homeroom bot draws it.');
  const src = read(NEW_THREAD);
  assert.match(src, /const drawing = begun\?\.kind === 'design';/);
  // 10 Nov 2026: only while Homeroom bot works on it. Claude Code and ChatGPT draw nothing here.
  assert.match(src, /\{drawing && !own \? <p className="messages-composer-hint" data-bot-new-thread-draws="">\{t\('messages:newThread\.draws'\)\}<\/p> : null\}/);
  assert.doesNotMatch(src, /startScreenPick|pickScreen/, 'the screen picker retired');
  // Its Button went with it; the one Button here now is the head's Live preview (26 Nov 2026).
  assert.deepEqual(src.match(/<Button [^>]*className="[^"]+"/g), ['<Button type="button" variant="unstyled" size="none" ink="none" className="messages-live-start"']);
  assert.throws(() => message('messages:newThread.pickScreen'));
});

const BUILDER = 'frontend/src/features/messages/thread-builder.tsx';

test('who works on it: Homeroom bot by default, on a chip beside the project\'s, and nothing is read to draw it', () => {
  const { mod, calls } = load();
  const html = renderToHtml(createElement(mod.NewThreadPanel, { conversationId: 7 }));
  assert.deepEqual(calls, [], 'the connections are not read until the picker is opened');
  // One look (25 Nov 2026): both chips are the shared menu chip, the label its quiet lead word.
  const chip = html.match(/<button type="button" class="messages-project-chip one-chip" data-bot-new-thread-builder="homeroom"[^>]*>[\s\S]*?<\/button>/);
  assert.ok(chip, 'the builder chip is the project chip\'s own class');
  assert.match(chip[0], /aria-haspopup="dialog" aria-expanded="false"/);
  assert.doesNotMatch(chip[0], /data-picked/, 'tinted only for a pick of the person\'s own');
  // Phone review S13: each chip says what it picks, in words that are also
  // its name for a screen reader, on one shared fill.
  assert.match(chip[0], /<span class="messages-project-chip-name"><span class="messages-project-chip-label one-chip-lead">With:<\/span> Homeroom bot<\/span>/);
  assert.doesNotMatch(chip[0], /aria-label=|title=|style=/, 'its words name it; no tint is set');
  const project = html.match(/<button type="button" class="messages-project-chip one-chip" data-bot-new-thread-project=""[^>]*>[\s\S]*?<\/button>/);
  assert.match(project[0], new RegExp(`<span class="messages-project-chip-label one-chip-lead">About:</span> ${escapeRe(message('messages:newThread.anyProject'))}`));
  assert.match(chip[0], new RegExp(escapeRe(message('messages:newThread.builder.homeroom.name'))));
  assert.ok(html.indexOf('data-bot-new-thread-project=""') < html.indexOf('data-bot-new-thread-builder="homeroom"'), 'after the project\'s chip');
  // Homeroom bot's thread is as it was: its own words under the title, its send, no steps.
  assert.match(html, new RegExp(escapeRe(message('messages:newThread.sub'))));
  assert.match(html, /data-bot-new-thread-send=""/);
  assert.doesNotMatch(html, /data-bot-new-thread-open=|data-bot-new-thread-handoff|data-bot-builder-setup|data-bot-new-thread-setup/);
  assert.doesNotMatch(html, /id="bot-builder-picker"/, 'the picker is not drawn until it is opened');
  const src = read(NEW_THREAD);
  assert.match(src, /const \[builder, setBuilder\] = useState<Builder>\(\(\) => preset\?\.builder \|\| 'homeroom'\);/, 'Homeroom bot, unless the door that opened it named another (ai-screen.test.js)');
  const bar = src.slice(src.indexOf('<div className="messages-project-row">'), src.indexOf('<div className="messages-composer-card">'));
  assert.match(bar, /<ProjectChip[\s\S]*?\/>\n\s+<BuilderChip/, 'both chips float over the card, in one row');
  assert.match(bar, /if \(!pickingBuilder && links\.phase !== 'ready' && links\.phase !== 'loading'\) void links\.load\(\);/, 'read on the first open');
  assert.match(read('public/css/app.css'), /\.messages-project-row \{ display: flex; gap: 6px; padding-bottom: 8px; \}\n\.messages-project-row > \[data-bot-new-thread-builder\] \{ flex-shrink: 0; \}/);
});

test('which products are connected is read off the names Settings sorts its cards by', () => {
  const builder = loadTsx(BUILDER, { stubs: { './api': {} } });
  const plain = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual([...builder.BUILDERS], ['homeroom', 'claude-code', 'chatgpt']);
  assert.deepEqual(plain(builder.connectedBuilders([])), { 'claude-code': false, chatgpt: false });
  assert.deepEqual(plain(builder.connectedBuilders([{ clientName: 'Claude', live: true }])), { 'claude-code': true, chatgpt: false });
  assert.deepEqual(plain(builder.connectedBuilders([{ clientName: 'ChatGPT', live: true }])), { 'claude-code': false, chatgpt: true });
  assert.deepEqual(plain(builder.connectedBuilders([{ clientName: 'Claude', live: false }])), { 'claude-code': false, chatgpt: false }, 'a sign-in that ran out is not a connection');
  assert.deepEqual(plain(builder.connectedBuilders([{ clientName: 'Codex CLI (OpenAI)', live: true }])), { 'claude-code': false, chatgpt: false }, 'Codex is its own client, not the ChatGPT chat');
  assert.deepEqual(plain(builder.connectedBuilders([{ clientName: 'Some other agent', live: true }])), { 'claude-code': false, chatgpt: false });
  // The list is Settings' own, read through the same-origin door, and Settings' demo flag rides along.
  const api = read('frontend/src/features/messages/api.ts');
  assert.match(api, /const path = flag\.startsWith\('connectors-'\) \? `\/api\/me\/connectors\?demo=\$\{encodeURIComponent\(flag\)\}` : '\/api\/me\/connectors';/);
  assert.match(api, /live: pick\(one, 'status'\) !== 'expired'/);
  assert.match(read('src/routes/mcp-remote.js'), /router\.get\('\/api\/me\/connectors', userRate,/);
  assert.equal(renderToHtml(createElement(builder.BuilderPicker, {
    open: false, builder: 'homeroom', anchor: null, onPick() {}, onClose() {},
    links: { phase: 'idle', connected: { 'claude-code': false, chatgpt: false }, load: async () => null },
  })), '', 'nothing until it is opened');
});

test('a pick of the person\'s own opens the product with their own words in the link, and makes nothing here', () => {
  const builder = loadTsx(BUILDER, { stubs: { './api': {} } });
  const words = 'I want to add a feature for reminders';
  const prompt = builder.builderPrompt(`  ${words}  `, 'run-club-1a2b3c');
  assert.ok(prompt.startsWith(`${words}\n\n`), 'their words first, as typed');
  assert.match(prompt, /Use the Homeroom connector for this, on the Homeroom app `run-club-1a2b3c`\./);
  assert.match(prompt, /submit_work so it goes to the group for a vote\.$/);
  const any = builder.builderPrompt(words, null);
  assert.match(any, /find the project with list_apps,/, 'no project picked: the agent finds it');
  assert.doesNotMatch(builder.builderPrompt(words, 'Not A Slug!'), /Not A Slug/, 'only a slug the platform would mint is named');
  const claude = builder.builderLink('claude-code', words, 'run-club-1a2b3c');
  assert.ok(claude.startsWith('https://claude.ai/code?prompt='), 'the address "Open in Claude Code" uses');
  assert.equal(decodeURIComponent(claude.slice('https://claude.ai/code?prompt='.length)), prompt);
  const chatgpt = builder.builderLink('chatgpt', words, null);
  assert.ok(chatgpt.startsWith('https://chatgpt.com/?q='), 'the address Settings\' "Ask ChatGPT to guide you" uses');
  assert.equal(decodeURIComponent(chatgpt.slice('https://chatgpt.com/?q='.length)), any);
  assert.match(read('frontend/src/features/settings/settings.js'), /\['connector-open-chatgpt', 'https:\/\/chatgpt\.com\/\?q='\]/);
  assert.equal(builder.builderLink('claude-code', '   ', null), null, 'no words, no link');
  assert.equal(builder.builderLink('claude-code', 'x'.repeat(builder.HANDOFF_MAX + 1), null), null, 'an address has a length');
  assert.ok(builder.builderLink('claude-code', 'x'.repeat(builder.HANDOFF_MAX), null));
  // In the panel, the hand-off comes before anything is made, and Homeroom bot's send is the one pinned above.
  const src = read(NEW_THREAD);
  assert.match(src, /if \(busy \|\| dictating \|\| uploading \|\| \(!content && !attachments\.length && !object\)\) return;\n\s+if \(own\) \{ handOff\(content\); return; \}\n\s+if \(!conversationId\) \{ setQueued\(true\); return; \}\n\s+setBusy\(true\);/,
    'a hand-off needs no chat with the bot, so it never waits for one');
  const handOff = src.slice(src.indexOf('const handOff = '), src.indexOf('const send = '));
  assert.doesNotMatch(handOff, /startBotThread|sendMessage/, 'no thread and no message in Homeroom');
  assert.match(handOff, /const link = builderLink\(own, content, project \|\| null\);/);
  assert.match(handOff, /const tab = window\.open\(link, '_blank'\);\n\s+if \(!tab\) \{ setError\(t\('messages:newThread\.builder\.blocked'\)\); return; \}\n\s+try \{ tab\.opener = null; \}/, 'a blocked tab keeps the words and says so');
  assert.match(handOff, /if \(attachments\.length\) \{ setError\(t\('messages:newThread\.builder\.files', \{ builder: ownName \}\)\); return; \}/, 'files cannot ride a link');
  assert.match(handOff, /if \(object\) \{ setError\(t\('messages:newThread\.builder\.item', \{ builder: ownName \}\)\); return; \}/, 'nor an attached item');
  assert.equal(message('messages:newThread.builder.item', { builder: 'Claude Code' }), 'The attached item can’t be handed to Claude Code. Remove it, or pick Homeroom bot.');
  assert.match(src, /className="messages-send messages-send-open"[^\n]*data-bot-new-thread-open=\{own\}>\n\s+<span>\{t\('messages:newThread\.builder\.openShort'\)\}<\/span>\n\s+<ArrowTopRightOnSquareIcon aria-hidden="true" \/>/, 'it says Open, beside the leaving-arrow');
  assert.match(src, /\{own \? <p className="messages-composer-hint" data-bot-new-thread-handoff="">\{t\('messages:newThread\.builder\.handoff', \{ builder: ownName \}\)\}<\/p> : null\}/);
  assert.equal(message('messages:newThread.builder.placeholder'), 'Your prompt');
});

test('until its connector is there, the steps to add it take the thread\'s place', () => {
  const builder = loadTsx(BUILDER, { stubs: { './api': {} } });
  const { message: settingsText } = require('./lib/platform-i18n');
  const steps = (key, extra) => renderToHtml(createElement(builder.BuilderSetup, {
    builder: key, checking: false, missed: false, onCheck() {}, onUseBot() {}, ...extra,
  }));
  const claude = steps('claude-code');
  assert.match(claude, /^<div class="messages-builder-setup" data-bot-builder-setup="claude-code">/);
  assert.match(claude, new RegExp(escapeRe(settingsText('settings:connectors.claudeSteps.open.title'))), 'Settings\' own walkthrough, not a second copy');
  assert.match(claude, /data-connector-setup-url="1"/, 'the MCP server URL, with its Copy');
  assert.match(claude, /data-bot-builder-check=""/);
  assert.match(claude, /data-bot-builder-use-bot=""/);
  assert.doesNotMatch(claude, /data-bot-builder-missed/);
  assert.doesNotMatch(claude, /data-connector-step-tick/, 'no ticks: those are Settings\'');
  const chatgpt = steps('chatgpt', { missed: true });
  assert.match(chatgpt, new RegExp(escapeRe(settingsText('settings:connectors.chatgptSteps.directory.title'))));
  assert.match(chatgpt, /role="status"[^>]*data-bot-builder-missed=""/, 'Check again found nothing: said, not silent');
  const src = read(NEW_THREAD);
  assert.match(src, /const setup = !!own && links\.phase === 'ready' && !links\.connected\[own\];/, 'only once the list was read and has no connection for it');
  assert.match(src, /data-bot-new-thread-setup=\{setup \? builder : undefined\}/);
  assert.match(src, /onUseBot=\{\(\) => \{ setBuilder\('homeroom'\); setMissed\(false\); toField\(\); \}\}/);
  assert.match(src, /setMissed\(!!own && !\(found && found\[own\]\)\);/);
  // The starts and the box stay mounted behind the steps, so what was typed is kept.
  const css = read('public/css/app.css');
  assert.match(css, /\.messages-reply-pane\[data-bot-new-thread-setup\] > \.messages-thread-scroll,\n\.messages-reply-pane\[data-bot-new-thread-setup\] > \.messages-composer \{ display: none; \}/);
  const walkthrough = read(BUILDER);
  assert.match(walkthrough, /import \{ ChatgptSetupSteps, ClaudeSetupSteps \} from '\.\.\/settings\/connector-setup-steps';/);
  assert.match(walkthrough, /import \{ ConnectorUrl \} from '\.\.\/settings\/connector-url';/);
});

// 14 Nov 2026: a door can name a project the person is not in (a public
// project's Workshop row followed as a link; a chip the bot page drew from
// its address). The chat was set to that project, and its chip said "Any
// project": the chip names a project only from the communities you are in.
// Its name and icon are read once, and told to the store the chip reads.
test('a new chat set to a project the person is not in still names it on its chip', () => {
  const thread = read('frontend/src/features/messages/new-thread.tsx');
  assert.match(thread, /void loadCommunities\(\)\.then\(\(\) => \{\s+if \(!live \|\| communityScopeStore\.get\(\)\.info\[project\]\) return null;\s+return fetch\(`\/api\/apps\/\$\{encodeURIComponent\(project\)\}`/,
    'only when the communities read does not know it');
  assert.match(thread, /if \(!live \|\| !app \|\| app\.slug !== project \|\| typeof app\.name !== 'string' \|\| !app\.name\) return;\s+describe\(project, \{\s+name: app\.name,/);
  assert.match(thread, /return \(\) => \{ live = false; \};\s+\}, \[project\]\);/);
  const chip = read('frontend/src/features/messages/project-picker.tsx');
  assert.match(chip, /const info = slug \? st\.info\[slug\] \|\| null : null;/, 'the chip reads that store');
});

test('New chat is a title card and then one card at every width; on a phone it is the Workshop\'s, over the list (26 Nov, 10 Dec 2026)', () => {
  const css = read('public/css/app.css');
  const thread = read('frontend/src/features/messages/new-thread.tsx');
  // 10 Dec 2026 (one Workshop shell): the bot tab's phone drawer is gone. On
  // a phone New chat is the Workshop's column over the list, docked as it is
  // from 768px, and the bar is not borrowed for its words.
  assert.doesNotMatch(thread, /NewChatInBar|publishNewChatWords|barTitle/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'frontend/src/features/ai/new-chat-bar.ts')), 'the bar\'s borrowed words went with the drawer');
  // From 768px the head is its own card again, 10px over the card under it.
  const docked = 'html:root :is\\(#ai-screen, #dev-ws-chat\\) \\.ai-main-pane \\.messages-layout > \\[data-bot-new-thread-docked\\]';
  assert.doesNotMatch(css, /\[data-bot-new-thread-docked\]::before \{ grid-row: 1 \/ -1; margin-top: 0; \}/);
  assert.doesNotMatch(css, /border-radius: var\(--thread-card-r\) var\(--thread-card-r\) 0 0; background: none; box-shadow: inset 0 -1px 0 var\(--one-hair\);/);
  assert.match(css, new RegExp(`${docked}::before \\{ margin-top: 10px; \\}`));
  assert.match(css, new RegExp(`${docked} > :is\\(\\.messages-thread-scroll, \\.messages-builder-setup\\) \\{ margin-top: 10px; \\}`));
  // About and With stack when the column has no room for both on a line (27 Nov 2026).
  assert.match(css, /html:root \[data-bot-new-thread-pane\] \.messages-project-row \{ flex-wrap: wrap; gap: 8px; padding-bottom: 6px; \}/);
  // The title card names the chat, name over line.
  assert.match(thread, /<div className="messages-thread-name">\{setup \? t\('messages:newThread\.builder\.setup\.title', \{ builder: ownName \}\) : t\('messages:newThread\.title'\)\}<\/div>\s+<div className="messages-thread-sub">/);
  // Docked, Back and the list are the way out, so the head has no ✕.
  assert.match(thread, /\{docked \? null : \(/);
  assert.equal(message('messages:newThread.barSub'), 'Only you can see it');
  assert.match(thread, /: liveInHead \? t\('messages:newThread\.barSub'\) : t\('messages:newThread\.sub'\)\}/, 'the short line where the button shares the card');
  // The one message box's placeholder rule (app.css THE MESSAGE BOX IS ONE BOX): New chat's selector heads its list.
  assert.match(css, /html:root \[data-bot-new-thread-pane\] \.messages-composer-input::placeholder,\n[^{}]*\.messages-composer-input::placeholder \{ color: var\(--one-ink-3\); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/, 'the box\'s question keeps to one line');
});
