'use strict';

// WHERE A CONVERSATION WAS BEING READ, KEPT FOR BACK (14 Dec 2026).
//
// frontend/src/features/messages/read-place.ts keeps the message at the top
// of the view (and its offset) in the top window's history entry while the
// address shows the conversation, and a return to that entry opens there;
// thread-return.ts keeps a thread's the same way, now for every thread with
// an address of its own. This pins the pure parts and the wiring: the place
// measured and gone back to, the entry written only while its address shows
// the conversation or the thread (so a write that lands after a link was
// followed never reaches the link's entry), a reader at the end keeping no
// place, a fresh open in the column forgetting what its entry kept while
// Back and a reload keep it, and the store reading the window around the
// kept message. In Chromium: tests/read-place-browser.test.js.
//
// Run with: node --test tests/read-place.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const place = loadTsx('frontend/src/features/messages/read-place.ts');
const ret = loadTsx('frontend/src/features/messages/thread-return.ts');

/** A window at `hash` and `search`, whose history is one entry; `top` another window, or itself. */
function fakeWindow(hash = '', search = '', top = null) {
  const win = {
    location: { hash, search, pathname: '/', href: `https://homeroom.test/${search}${hash}` },
    history: { state: null, replaceState(state) { this.state = state; } },
  };
  win.top = top || win;
  return win;
}

function withWindow(win, fn) {
  const previous = globalThis.window;
  globalThis.window = win;
  try { return fn(); } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

/** A scroller with rows at the given tops (px, in the viewport), 40 px each; its own top at `top`. */
function fakeScroller(rows, { top = 100, scrollTop = 500, scrollHeight = 4000, clientHeight = 600 } = {}) {
  const els = rows.map(([id, at]) => ({ id: `messages-message-${id}`, getBoundingClientRect: () => ({ top: at - (el.scrollTop - 500), bottom: at + 40 - (el.scrollTop - 500) }) }));
  const el = {
    scrollTop, scrollHeight, clientHeight,
    getBoundingClientRect: () => ({ top, bottom: top + clientHeight }),
    querySelectorAll: () => els,
    querySelector: (sel) => els.find((r) => sel === `[id="${r.id}"]`) || null,
  };
  return el;
}

test('the place is the first message whose bottom is below the view\'s top, and going back puts it at its offset', () => {
  const el = fakeScroller([[7, 30], [8, 80], [9, 120], [10, 160]]);
  assert.deepEqual(place.placeIn(el, false), { messageId: 8, offset: -20, atEnd: false }, 'the row cut by the top, 20 px above it');
  // The rows move (a page read in above): going back puts message 8 at -20 again.
  el.scrollTop = 900;
  assert.equal(place.goToPlace(el, { messageId: 8, offset: -20, atEnd: false }), true);
  assert.deepEqual(place.placeIn(el, false), { messageId: 8, offset: -20, atEnd: false });
  assert.equal(place.goToPlace(el, { messageId: 404, offset: 0, atEnd: false }), false, 'a message not drawn');
  assert.equal(place.placeIn(fakeScroller([]), true), null);
});

// A page of older messages drawn above what is being read (keepPlace). The
// rows are placed in the content and seen through the scroller, as a
// browser's are; `height` moves the bottom of a row as well.
function fakeContent(rows, { scrollTop, top = 100 }) {
  const el = {
    scrollTop, scrollHeight: 9000, clientHeight: 600,
    getBoundingClientRect: () => ({ top, bottom: top + 600 }),
    querySelectorAll: () => el.rows,
  };
  el.rows = rows.map(([id, at, height = 40]) => {
    const row = {
      id: `messages-message-${id}`, at, height, isConnected: true,
      getBoundingClientRect: () => ({ top: top + row.at - el.scrollTop, bottom: top + row.at + row.height - el.scrollTop }),
    };
    return row;
  });
  return el;
}

test('an older page drawn above moves the reader once, whether or not the browser already did', () => {
  for (const anchored of [true, false]) {
    const el = fakeContent([[81, 84], [82, 124], [83, 164]], { scrollTop: 130 });
    const putBack = place.keepPlace(el);
    for (const row of el.rows) row.at += 2000;
    if (anchored) el.scrollTop += 2000; // Chrome's scroll anchoring; Safari has none
    putBack();
    assert.equal(el.scrollTop, 2130, `browser anchoring ${anchored}`);
  }
});

test('a row is measured at its bottom, the next one when it is gone, and a thread\'s first message not at all', () => {
  // The page above ends with the same sender: row 81 is drawn without its 36px line of name and time.
  let el = fakeContent([[81, 84, 76], [82, 160]], { scrollTop: 100 });
  let putBack = place.keepPlace(el);
  Object.assign(el.rows[0], { at: 2084, height: 40 });
  el.rows[1].at = 2124;
  putBack();
  assert.equal(el.scrollTop, 100 + 2000 - 36, 'the words under the line stay where they were');

  // A card folded into a run that starts on the page above: the next row still drawn is measured.
  el = fakeContent([[81, 84], [82, 124], [83, 164]], { scrollTop: 90 });
  putBack = place.keepPlace(el);
  el.rows[0].isConnected = false;
  for (const row of el.rows) row.at += 1500;
  putBack();
  assert.equal(el.scrollTop, 1590);

  // A reply thread: its first message is in view and does not move; the replies under it do.
  el = fakeContent([[70, 10], [71, 110], [72, 150]], { scrollTop: 0 });
  const after = { compareDocumentPosition: (row) => (row === el.rows[0] ? 2 : 4) };
  putBack = place.keepPlace(el, after);
  for (const row of el.rows.slice(1)) row.at += 900;
  putBack();
  assert.equal(el.scrollTop, 900);

  // Nothing drawn, or nothing left of it: the scroller is left alone.
  el = fakeContent([], { scrollTop: 40 });
  place.keepPlace(el)();
  assert.equal(el.scrollTop, 40);
});

test('the conversation and a reply thread measure just before an older page is drawn, and put it right in the same commit', () => {
  const store = read('frontend/src/features/messages/store.ts');
  const view = read('frontend/src/features/messages/index.tsx');
  // After the read, so a reader who scrolled while it was on its way is measured where they are.
  assert.match(store, /const page = await api\.listMessages\(conversationId, state\.nextBefore\);[\s\S]{0,400}beforeDraw\?\.\(\);\s*publish\(\{\s*messages: \[\.\.\.older,/);
  assert.match(store, /const page = await api\.listThread\(thread\.conversationId, thread\.rootId, thread\.nextBefore\);[\s\S]{0,400}beforeDraw\?\.\(\);\s*publish\(\{\s*thread: \{/);
  assert.match(view, /if \(pinned\.current\) return;\s*if \(!settleLine\(\)\) putBack\?\.\(\);[\s\S]{0,60}\}, \[snap\.messages\]\);/);
  assert.match(view, /if \(!pinned\.current\) putBack\?\.\(\);\s*\}, \[thread\?\.messages\]\);/);
  assert.doesNotMatch(view, /scrollTop \+= el\.scrollHeight - /, 'never by how much taller the content became: the browser may have added it already');
});

test('what an entry keeps is read back for its conversation only, and a malformed one is nothing', () => {
  const key = place.CONVERSATION_READ_KEY;
  const state = { other: 1, [key]: { conversation: 42, anchor: 700, offset: -12.4, pinned: false } };
  assert.deepEqual(place.keptPlaceOf(state, key, 'conversation', 42), { messageId: 700, offset: -12, atEnd: false });
  assert.equal(place.keptPlaceOf(state, key, 'conversation', 43), null);
  assert.equal(place.keptPlaceOf({ [key]: { conversation: 42, anchor: 0, offset: 0 } }, key, 'conversation', 42), null);
  assert.equal(place.keptPlaceOf(null, key, 'conversation', 42), null);
});

test('the routes a top window shows a conversation at: its own hash, and the column\'s ?side=', () => {
  assert.deepEqual(place.shownRoutes(fakeWindow('#messages/42/m/700', '')), ['messages/42/m/700']);
  assert.deepEqual(place.shownRoutes(fakeWindow('#workshop', '?demo=1&side=messages%2F42')), ['workshop', 'messages/42']);
  assert.equal(place.routeShowsConversation('messages/42', 42), true);
  assert.equal(place.routeShowsConversation('messages/42/thread/9', 42), true);
  assert.equal(place.routeShowsConversation('messages/420', 42), false);
  assert.equal(place.routeShowsConversation('workshop', 42), false);
  assert.equal(ret.routeShowsThread('workshop/thread/9', 9), true);
  assert.equal(ret.routeShowsThread('messages/42/thread/9', 9), true);
  assert.equal(ret.routeShowsThread('workshop/thread/90', 9), false);
});

test('a conversation keeps its place in the top window\'s entry while that address shows it, and a return reads it', () => {
  // The Messages page.
  const page = fakeWindow('#messages/42', '');
  page.history.state = { keep: 'yes' };
  withWindow(page, () => {
    place.keepConversationRead(42, { messageId: 700, offset: -12, atEnd: false });
    assert.deepEqual(page.history.state, { keep: 'yes', [place.CONVERSATION_READ_KEY]: { conversation: 42, anchor: 700, offset: -12, pinned: false } });
    assert.deepEqual(place.conversationReturn(42), { messageId: 700, offset: -12, atEnd: false });
    assert.equal(place.conversationReturn(43), null, 'another conversation');
    // At the end: kept as such, and a return opens at the end as a fresh one does.
    place.keepConversationRead(42, { messageId: 760, offset: 0, atEnd: true });
    assert.equal(place.conversationReturn(42), null);
  });
  // A link followed: the address is the request's now, and a late write never reaches its entry.
  const away = fakeWindow('#app/alpha/dev/issues/7', '');
  withWindow(away, () => {
    place.keepConversationRead(42, { messageId: 700, offset: -12, atEnd: false });
    assert.equal(away.history.state, null);
    assert.equal(place.conversationReturn(42), null);
  });
  // Framed in the column: written into the top window's entry, read back from it.
  const top = fakeWindow('#workshop', '?side=messages/42');
  const frame = fakeWindow('#messages/42', '?panel=1', top);
  withWindow(frame, () => {
    place.keepConversationRead(42, { messageId: 701, offset: -3, atEnd: false });
    assert.equal(frame.history.state, null, 'not the frame\'s own entry: the frame is gone by Back');
    assert.deepEqual(top.history.state[place.CONVERSATION_READ_KEY], { conversation: 42, anchor: 701, offset: -3, pinned: false });
    assert.deepEqual(place.conversationReturn(42), { messageId: 701, offset: -3, atEnd: false });
  });
  // A fresh open in the column forgets it, the rest of the entry kept.
  top.history.state.other = 1;
  withWindow(top, () => place.forgetConversationRead());
  assert.deepEqual(top.history.state, { other: 1 });
});

test('a thread keeps the reply at the top too, for any thread with an address of its own, and a return takes it off the entry', () => {
  const column = fakeWindow('#workshop/thread/9', '');
  withWindow(column, () => {
    ret.keepThreadScroll(9, 1234.6, false, { messageId: 71, offset: -8, atEnd: false });
    assert.deepEqual(column.history.state[ret.THREAD_SCROLL_KEY], { root: 9, top: 1235, pinned: false, anchor: 71, offset: -8 });
    assert.deepEqual(ret.takeThreadReturn(9), { root: 9, top: 1235, pinned: false, anchor: 71, offset: -8 });
    ret.keepThreadScroll(10, 5, false, null);
    assert.equal(ret.keptScrollOf(column.history.state, 10), null, 'another thread is not written over this entry');
  });
  const messages = fakeWindow('#messages/42/thread/9', '');
  withWindow(messages, () => {
    ret.keepThreadScroll(9, 10, false, { messageId: 72, offset: 0, atEnd: false });
    assert.equal(ret.takeThreadReturn(9).anchor, 72);
  });
  const away = fakeWindow('#app/alpha/dev/issues/7', '');
  withWindow(away, () => {
    ret.keepThreadScroll(9, 10, false, { messageId: 72, offset: 0, atEnd: false });
    assert.equal(away.history.state, null, 'not on the thread\'s address');
  });
  // An entry from before keeps its pixel scroll and no reply.
  assert.deepEqual(ret.keptScrollOf({ [ret.THREAD_SCROLL_KEY]: { root: 9, top: 40, pinned: false } }, 9), { root: 9, top: 40, pinned: false });
});

test('the wiring: the store opens a return around its message, the transcript lands on it unflashed and keeps it, the column forgets on a fresh open only', () => {
  const store = read('frontend/src/features/messages/store.ts');
  assert.match(store, /const back = nextId && !nextFocus \? conversationReturn\(nextId\) : null;/, 'taken on a new address, a message link\'s own message winning');
  assert.match(store, /returnPlace: back && nextId \? \{ conversationId: nextId, messageId: back\.messageId, offset: back\.offset \} : null,/);
  assert.match(store, /const anchor = focus \|\| reading \|\| returning;/, 'read around the kept message');
  assert.match(store, /const early = preserveVisibleThread \|\| focus \|\| returning \? null/, 'not the newest page kept offline first');
  const view = read('frontend/src/features/messages/index.tsx');
  assert.match(view, /if \(row && goToPlace\(el, \{ messageId: back\.messageId, offset: back\.offset, atEnd: false \}\)\) \{\s*pinned\.current = false;\s*previousLast\.current = last;\s*holdLine\(el, row\);\s*return;\s*\}/);
  assert.match(view, /keepConversationRead\(conversationId, placeIn\(el, atEnd\)\);/);
  assert.match(view, /loadEarlier: \(\) => \(earlierGate\.current\.nextBefore && !earlierGate\.current\.loading \? earlierReplies\(\) : Promise\.resolve\(false\)\)/);
  const controller = read('frontend/src/features/side-panel/controller.ts');
  assert.match(controller, /export function open\(route: string, given\?: PanelHint \| null\): void \{\s*watchEdge\(\);[\s\S]{0,600}if \(!returning\) forgetConversationRead\(\);/);
  assert.match(controller, /returning = true;\s*try \{\s*if \(take\(route\)\) return true;\s*\} finally \{\s*returning = false;\s*\}/, 'Back keeps it');
  assert.match(controller, /returning = true;\s*try \{ open\(route, null\); \} finally \{ returning = false; \}/, 'a reload keeps it');
});
