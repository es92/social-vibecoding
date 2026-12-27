'use strict';

// THE COLUMN DRAWS A THREAD ITSELF (12 Dec 2026; stage 4a of one thread
// host, the default since stage 4b, the only way since stage 5).
//
// The column beside All workshop threads' list framed a second copy of the
// platform for every page (`/?panel=1#<route>`). Now a request's, a change's
// or a decision's page is drawn in the column itself, in the shared thread
// host (frontend/src/features/side-panel/native-thread.ts,
// column-thread.tsx). No switch frames one, a framed conversation hands a
// link to one up to the column, and one that will not read opens at its own
// address; a conversation is still framed.
//
// tests/side-panel-native-browser.test.js compares the two in Chromium.
//
// Run with: node --test tests/side-panel-native-thread.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');
const html = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const api = loadTsx('tests/fixtures/side-panel-native-api.ts');

/** The top document beside All workshop threads' list, 1280 wide, at `search`. */
function topWindow(search = '?demo=1') {
  const timers = [];
  const win = {
    location: new URL(`https://homeroom.test/${search}#workshop`),
    history: {
      state: null,
      pushState: () => {},
      replaceState: (s, t, url) => { win.location = new URL(url, win.location.href); },
    },
    matchMedia: (q) => ({ matches: /min-width/.test(q) }),
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    __timers: timers,
    App: {
      user: { id: 1 }, chromeless: false, currentApp: null, currentTab: 'ai',
      _isScreenVisible: (id) => id === 'ai-screen',
    },
  };
  globalThis.window = win;
  globalThis.document = { documentElement: { classList: { contains: () => false } } };
  return win;
}

function cleanup() {
  api._resetForTests();
  delete globalThis.window;
  delete globalThis.document;
}

const REQUEST = 'app/notes-ab12/dev/issues/7';
const CHANGE = 'app/notes-ab12/dev/proposals/55';
const CHANGE_BY_NUMBER = 'app/notes-ab12/dev/changes/12';
const DECISION = 'app/notes-ab12/dev/governance/9';
const CONVERSATION = 'messages/4242';

test('no switch frames an item any more (stage 5): `?thread-host=framed` changes nothing', () => {
  topWindow('?demo=1&thread-host=framed');
  assert.equal(api.native.nativeThreadsOn, undefined, 'the switch is gone');
  assert.equal(api.native.FRAMED_VALUE, undefined);
  for (const route of [REQUEST, CHANGE, CHANGE_BY_NUMBER, DECISION]) {
    assert.ok(api.native.nativeThreadOf(route), route);
  }
  assert.equal(api.take(REQUEST), true);
  const s = api.sidePanelStore.get();
  assert.ok(s.native, 'drawn in the column itself');
  assert.equal(s.frameSrc, null);
  assert.equal(api.INITIAL.native, null, 'the prerender has no native thread');
  cleanup();
  const controller = read('frontend/src/features/side-panel/controller.ts');
  assert.doesNotMatch(controller, /frameInstead/, 'nothing frames a thread the column could not draw');
});

test('by default, a request, a change and a decision are drawn in the column itself; a conversation is still framed', () => {
  const on = '?demo=1';
  assert.deepEqual({ ...api.native.nativeThreadOf(REQUEST, on) }, { slug: 'notes-ab12', kind: 'issue', id: 7, pr: null });
  assert.deepEqual({ ...api.native.nativeThreadOf(CHANGE, on) }, { slug: 'notes-ab12', kind: 'proposal', id: 55, pr: null });
  assert.deepEqual({ ...api.native.nativeThreadOf(DECISION, on) }, { slug: 'notes-ab12', kind: 'gov', id: 9, pr: null });
  assert.deepEqual({ ...api.native.nativeThreadOf(CHANGE_BY_NUMBER, on) }, { slug: 'notes-ab12', kind: 'proposal', id: null, pr: 12 },
    'a change by its number: the column reads its session');
  assert.deepEqual({ ...api.native.nativeThreadOf(`${CHANGE_BY_NUMBER}/55`, on) }, { slug: 'notes-ab12', kind: 'proposal', id: 55, pr: 12 },
    'with its session after it, as All workshop threads\' rows name it');
  assert.equal(api.native.nativeThreadOf(CONVERSATION, on), null);
  assert.equal(api.native.nativeThreadOf('app/notes-ab12/workshop', on), null);

  topWindow(on);
  assert.equal(api.take(REQUEST), true);
  let s = api.sidePanelStore.get();
  assert.equal(s.open, true);
  assert.equal(s.frameSrc, null, 'no second copy of the platform');
  assert.deepEqual({ ...s.native }, { slug: 'notes-ab12', kind: 'issue', id: 7, pr: null });
  assert.equal(s.route, REQUEST);
  assert.equal(api.isOpen(), true);
  assert.match(globalThis.window.location.search, /side=app\/notes-ab12\/dev\/issues\/7/, 'a reload brings it back');

  // Another item: the same column, the new thread; Back comes back to the first.
  api.open(CHANGE, null);
  s = api.sidePanelStore.get();
  assert.deepEqual({ ...s.native }, { slug: 'notes-ab12', kind: 'proposal', id: 55, pr: null });
  assert.equal(s.canBack, true);

  // A conversation is framed: a document is booted for it, and the thread goes.
  api.open(CONVERSATION, null);
  s = api.sidePanelStore.get();
  assert.equal(s.native, null);
  assert.equal(s.frameSrc, '/?demo=1&panel=1#messages/4242');
  assert.equal(api.isOpen(), true);

  // Back from it: the change, drawn in the column again, the frame gone.
  api.back();
  s = api.sidePanelStore.get();
  assert.equal(s.route, CHANGE);
  assert.deepEqual({ ...s.native }, { slug: 'notes-ab12', kind: 'proposal', id: 55, pr: null });
  assert.equal(s.frameSrc, null);

  // Close: the thread goes with the column (its host lets it go).
  api.close();
  s = api.sidePanelStore.get();
  assert.equal(s.open, false);
  assert.equal(s.native, null);
  assert.equal(api.isOpen(), false);
  assert.doesNotMatch(globalThis.window.location.search, /side=/);
  cleanup();
});

// 14 Dec 2026: a Needs you row's Fix it opens its change with `?fix=<id>`
// after the item's route (features/ai/index.tsx, lib/fix-flag.ts). The query
// made the item unknown to the column, which framed it; the framed page took
// the address to its project's Workshop, and the tab followed it there.
test('Fix it\'s `?fix=` after an item\'s route: the column draws the item itself, holds the flag for its thread on a fresh open only, and keeps it out of ?side=', () => {
  const on = '?demo=1';
  for (const route of [REQUEST, CHANGE, CHANGE_BY_NUMBER, `${CHANGE_BY_NUMBER}/55`, DECISION]) {
    assert.deepEqual({ ...api.native.nativeThreadOf(`${route}?fix=55`, on) }, { ...api.native.nativeThreadOf(route, on) },
      `${route}: the query is not part of which item it is`);
  }

  const win = topWindow(on);
  const fired = [];
  win.dispatchEvent = (e) => { fired.push(e.type); return true; };
  assert.equal(api.take(`${CHANGE_BY_NUMBER}?fix=55`), true, 'the column takes it');
  let s = api.sidePanelStore.get();
  assert.equal(s.frameSrc, null, 'drawn in the column, not framed');
  assert.deepEqual({ ...s.native }, { slug: 'notes-ab12', kind: 'proposal', id: null, pr: 12 });
  assert.equal(s.route, CHANGE_BY_NUMBER, 'opened without the flag');
  assert.equal(new URLSearchParams(win.location.search).get('side'), CHANGE_BY_NUMBER, '?side= never carries it');
  assert.equal(win.__usernodeFixFlag.changeId, 55, 'held for the change\'s thread, as the router holds it');
  assert.deepEqual(fired, ['usernode:fix-flag'], 'and the thread told');

  // Back onto the list with an address that still carries the flag (written
  // before this change): the item opens, and the flag is not held again.
  api.close();
  win.__usernodeFixFlag = null;
  fired.length = 0;
  win.location = new URL(`https://homeroom.test/?demo=1&side=${encodeURIComponent(`${CHANGE_BY_NUMBER}?fix=55`)}#workshop`);
  assert.equal(api.returnTo(), true);
  s = api.sidePanelStore.get();
  assert.equal(s.route, CHANGE_BY_NUMBER);
  assert.equal(s.frameSrc, null);
  assert.equal(win.__usernodeFixFlag, null, 'Back or a reload never writes the bot\'s message again');
  assert.deepEqual(fired, []);
  assert.equal(new URLSearchParams(win.location.search).get('side'), CHANGE_BY_NUMBER, 'and the address drops it');
  cleanup();
});

test('a thread the column cannot open says so in its place, with the way back to the list (stage 5)', () => {
  // What ./column-thread.tsx draws when the project or the change will not
  // read: not an empty Workshop elsewhere, but the column itself saying it.
  const gone = renderComponent('frontend/src/features/side-panel/column-thread.tsx', 'ColumnThreadFailed', { failure: 'gone', onRetry() {} });
  assert.match(gone, /class="dev-ws-side-body side-panel-thread side-panel-thread-failed" data-thread-failed="gone"/);
  assert.match(gone, /role="alert"/);
  assert.ok(gone.includes(html(message('agent:sidePanel.thread.failed.title'))));
  assert.ok(gone.includes(html(message('agent:sidePanel.thread.failed.gone'))));
  assert.match(gone, new RegExp(`<button[^>]*data-thread-failed-back=""[^>]*>${esc(html(message('agent:sidePanel.thread.failed.back')))}</button>`));
  assert.doesNotMatch(gone, /data-thread-failed-retry/, 'nothing to try again when it is not there');
  // Not read at all: Try again first, the way back under it. 14 Dec 2026:
  // the line says to check the connection while the shell is offline, and
  // otherwise that Homeroom did not answer and it opens here when it does
  // (the block asks again by itself, ../thread-host/read-failure.ts). The
  // block is the thread host's own now (../thread-host/thread-failed.tsx).
  const offline = renderComponent('frontend/src/features/side-panel/column-thread.tsx', 'ColumnThreadFailed', { failure: 'offline', onRetry() {} });
  assert.ok(offline.includes(html(message('agent:sidePanel.thread.failed.noAnswer'))), 'online: Homeroom did not answer');
  assert.ok(!offline.includes(html(message('agent:sidePanel.thread.failed.offline'))));
  assert.ok(offline.indexOf('data-thread-failed-retry') < offline.indexOf('data-thread-failed-back'));
  globalThis.window = { Offline: { isOffline: () => true } };
  const noNetwork = renderComponent('frontend/src/features/side-panel/column-thread.tsx', 'ColumnThreadFailed', { failure: 'offline', onRetry() {} });
  delete globalThis.window;
  assert.ok(noNetwork.includes(html(message('agent:sidePanel.thread.failed.offline'))), 'offline keeps its own words');
  const column = read('frontend/src/features/side-panel/column-thread.tsx');
  assert.match(column, /if \(!res\.ok\) return res\.status >= 500 \? 'offline' : 'gone';/, 'a project not there or not to be seen is gone; a server not answering is offline');
  assert.match(column, /else if \(item === 'offline'\) setReady\('offline'\);\s*else if \(!item\) setReady\('gone'\);/, 'a number no change has is gone; one whose read had no answer is not');
  assert.match(column, /back=\{\{ label: t\('agent:sidePanel\.thread\.failed\.back'\), onBack: close \}\}/, 'the way back closes the column, leaving the list');
  assert.doesNotMatch(column, /openInWorkshop/, 'it no longer sends the item to its project\'s Workshop');
  // The way back is the column's own close: the list, with nothing open beside it.
  topWindow('?demo=1');
  api.take(CHANGE_BY_NUMBER);
  assert.ok(api.sidePanelStore.get().native);
  api.close();
  const s = api.sidePanelStore.get();
  assert.equal(s.native, null);
  assert.equal(s.open, false);
  assert.equal(s.frameSrc, null);
  cleanup();
});

// 12 Dec 2026: A LINK TO A THREAD LANDS ON ITS OWN ADDRESS. The panel's
// document hands a framed conversation's link to an item up (stage 5), and
// the top window follows it there, as one entry, instead of the column
// drawing it. The entry it leaves keeps the conversation in its `?side=`,
// and Back onto it, the panel gone with the page, opens it again
// (`returnTo`; in Chromium, tests/thread-links-browser.test.js).
test('a framed conversation hands a link to an item up, and the top window follows it to the item\'s own address', () => {
  const win = topWindow('?demo=1');
  const pushed = [];
  const routed = [];
  win.history.pushState = (_s, _t, url) => pushed.push(url);
  win.App._rootUrl = (hash) => `/${win.location.search}${hash || ''}`;
  win.App._routeFromHash = () => routed.push(pushed.at(-1));
  assert.equal(api.take(CONVERSATION), true);
  assert.equal(api.sidePanelStore.get().frameSrc, '/?demo=1&panel=1#messages/4242');
  assert.equal(`${win.location.search}`, '?demo=1&side=messages/4242', 'the entry names the conversation');
  api.embeddedApi.open(REQUEST);
  for (const fn of win.__timers.splice(0)) fn();
  assert.deepEqual(pushed, [`/?demo=1&side=messages/4242#${REQUEST}`], 'one entry, the request\'s own address');
  assert.deepEqual(routed, pushed, 'routed at once');
  let s = api.sidePanelStore.get();
  assert.equal(s.native, null, 'the column does not draw it');
  assert.equal(s.route, CONVERSATION);

  // Leaving the page drops the panel; Back onto the entry it left opens the
  // conversation again, once.
  api.drop();
  win.location = new URL(`https://homeroom.test/?demo=1&side=messages/4242#workshop`);
  assert.equal(api.returnTo(), true);
  s = api.sidePanelStore.get();
  assert.equal(api.isOpen(), true);
  assert.equal(s.route, CONVERSATION);
  assert.equal(api.returnTo(), false, 'with it open, the tab\'s address closes it (#6425)');
  // An item an entry names comes back the same way; an entry naming none closes.
  api.drop();
  win.location = new URL(`https://homeroom.test/?demo=1&side=${REQUEST}#workshop`);
  assert.equal(api.returnTo(), true);
  assert.deepEqual({ ...api.sidePanelStore.get().native }, { slug: 'notes-ab12', kind: 'issue', id: 7, pr: null });
  api.drop();
  win.location = new URL('https://homeroom.test/?demo=1#workshop');
  assert.equal(api.returnTo(), false);
  cleanup();
});

test('the column draws the thread in the shared host, with its own project, keyed by both', () => {
  const panel = read('frontend/src/features/side-panel/side-panel.tsx');
  // The row's title, for the thread's loading placeholder, once it is this route's.
  assert.match(panel, /\{s\.native \? \(\s*<ColumnThread thread=\{s\.native\} title=\{s\.label && s\.label\.route === s\.route \? s\.label\.text : null\} \/>\s*\) : s\.frameSrc \? \(\s*<iframe/);
  const column = read('frontend/src/features/side-panel/column-thread.tsx');
  assert.match(column, /<ThreadHost\s+key=\{`\$\{ready\.project\.slug\}:\$\{ready\.item\.kind\}:\$\{ready\.item\.id\}`\}\s+item=\{ready\.item\}\s+project=\{ready\.project\}/,
    'another project\'s #7 is a fresh host');
  assert.match(column, /readOnly: app\.can_collaborate === false/, 'read-only as AppView.readOnly decides it');
  assert.match(column, /const answer = await prefetchChangePage\(thread\.slug, thread\.pr\);/, 'a change by its number: the page\'s own read');
  // AppView answers the host's project from the moment it opens.
  const view = read('public/js/app-view.js');
  assert.match(view, /const own = \(AppView\._devTopic \|\| AppView\._hostProject\) \? AppView\._topicProject : null;/);
  const css = read('public/css/app.css');
  assert.match(css, /\.side-panel-body > \.side-panel-thread \{\s*position: absolute;\s*inset: 0;\s*\}/);
});

// STAGE 5: NO RULE STYLES A FRAMED REQUEST, CHANGE OR DECISION ANY MORE.
// Stage 4b named the page the column draws (`.side-panel-thread`) in every
// rule that styled the framed page (`html.in-side-panel.side-panel-beside-ai`,
// `.in-side-panel body`), inside the same `:is()`. No item is framed now, so
// those alternatives are gone, each rule written for the native page at the
// specificity the :is() gave it, so its cascade did not move (compared style
// for style in Chromium before and after). What the framed document keeps is
// its own: its body's fill, the chrome it hides, its bars of 0, and the one
// sheet a framed conversation lies on (`.dc-lift`).
test('no rule styles a framed item page; the native host carries those rules at their old specificity', () => {
  const raw = read('public/css/app.css');
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludes = [];
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(css))) {
    const prelude = m[1].trim();
    if (!prelude || prelude.startsWith('@')) continue;
    preludes.push(prelude.replace(/\s+/g, ' '));
  }
  const bare = (sel) => sel.replace(/:not\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '');
  const framed = preludes.filter((p) => /side-panel-beside-ai|\.in-side-panel body/.test(bare(p)));
  const itemParts = /\.dev-request|#dev-topic-thread|\.dev-thread-card|\.dev-thread-kicker|\.dev-topic-back|\.gc-tab-body/;
  assert.deepEqual(framed.filter((p) => itemParts.test(p)), [], 'a framed-document rule for an item page\'s parts');
  // What is left for the framed document is a conversation's: one sheet, its ground, its chrome.
  for (const p of framed) {
    assert.match(p, /\.dc-lift$|body(::before)?$|^html\.in-side-panel body$/, `kept for a framed conversation: ${p}`);
  }
  const named = preludes.filter((p) => /\.side-panel-thread/.test(p));
  assert.ok(named.length >= 20, `the native host carries the page's rules (${named.length})`);
  // The specificity each :is() gave: (0,3,1), (0,2,1), (0,1,1).
  assert.match(raw, /html:root:not\(\.in-side-panel\) \.side-panel-thread \.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \{\s*padding-inline-end: calc\(var\(--thread-gutter, 12px\) \+ var\(--side-panel-edge, 0px\)\);/);
  assert.equal((raw.match(/:is\(html:root \.side-panel-thread, \.dev-ws-side\) /g) || []).length, 4);
  assert.match(raw, /html:root :is\(\.dev-ws-side, body \.side-panel-thread\) \.dev-request:has\(\.dev-thread-card\),/);
  assert.match(raw, /:is\(html:root body \.dev-ws-side-body\):not\(\.thread-page-any\)/, 'the panel\'s width rule, at (0,2,2)');
  // On a phone the column ends at the tab bar: the page in it has none to clear.
  assert.match(raw, /\.side-panel \.side-panel-thread \{\s*--platform-tabs-h: 0px;\s*--platform-safe-bottom: var\(--foot-over-safe\);\s*\}/);
});
