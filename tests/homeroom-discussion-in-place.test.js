'use strict';

// #3494: HOMEROOM'S DISCUSSION IS IN PLACE, UNDER THE PAGE'S OWN HEADER.
//
// Every project's Discussion tab draws its channel inside the page, under the
// community's header and tabs. Homeroom's channel is #general, a conversation
// of the Messages store rather than an app chat, so its tab was a door: it
// opened #general on the Messages screen, which swapped the header, the tabs
// and the community's colour for Messages' own (#3491). Now the tab turns like
// every other project's, and the room is Messages' own thread mounted in the
// page (EmbeddedConversation), holding the store's one route while the page is
// on screen. Pinned here:
//
//   1. THE STORE: `embed` opens the thread without opening Messages (`open`
//      stays false, so the screen's chrome, Back and the router hear nothing),
//      realtime still reaches it, a reply thread opens beside it without an
//      address, Messages takes the store back by routing, and `release` gives
//      it back only while it still holds it (executed against the real store).
//   2. ONE COPY: the hidden Messages screen draws no thread while the page
//      does, and the page's copy draws no header of Messages' own.
//   3. THE PAGE: the tab turns (no door), and the room is mounted only while
//      #app-view is the screen on show (executed against the real component).
//
// Run with: node --test tests/homeroom-discussion-in-place.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SCREEN = read('frontend/src/features/messages/index.tsx');
const LANDER = read('frontend/src/features/dev-board/workshop/workshop.tsx');
const PD_PATH = 'frontend/src/features/dev-board/workshop/project-discussion.tsx';
const PD = read(PD_PATH);

const GENERAL = 1;
const PAGE = '#app/usernode-2d5619/workshop';

function install() {
  const reads = [];
  const chrome = [];
  global.window = {
    location: { hash: PAGE, search: '' },
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    innerWidth: 390,
    App: {
      user: { id: 1, username: 'me' },
      setHeaderTitle(title) { chrome.push(`title:${title}`); },
      setBackIcon(kind) { chrome.push(`back:${kind}`); },
    },
    Notifications: { markConversationRead() {}, markConversationThreadRead() {} },
  };
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  global.history = { replaceState(_s, _t, url) { window.location.hash = String(url); } };
  global.fetch = async (url, init = {}) => {
    const address = String(url);
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (init.method === 'POST') return json({});
    if (address === `/api/conversations/${GENERAL}`) {
      reads.push('conversation');
      return json({ conversation: {
        id: GENERAL, kind: 'channel', title: 'general', channelKey: 'general', membershipStatus: 'member',
        members: [], memberCount: 12, canSend: true,
      } });
    }
    if (address.startsWith(`/api/conversations/${GENERAL}/messages?`)) {
      reads.push('messages');
      return json({ messages: [
        { id: 41, conversationId: GENERAL, sender: { id: 2, username: 'ada' }, content: 'Hello, #general', createdAt: '2026-09-30T10:00:00Z' },
      ], next_before: null });
    }
    if (address.startsWith('/api/conversations')) {
      return json({ conversations: [{ id: GENERAL, kind: 'channel', title: 'general', channelKey: 'general', membershipStatus: 'member' }] });
    }
    return json({ discussions: [] });
  };
  return { reads, chrome };
}

function uninstall() {
  delete global.window;
  delete global.fetch;
  delete global.localStorage;
  delete global.history;
}

const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 5)); };

function snapshotOf(store) {
  let snap = null;
  const Probe = () => { snap = store.useMessagesSnapshot(); return null; };
  renderToHtml(createElement(Probe));
  return snap;
}

test('#3494: the page embeds #general without opening Messages, and realtime still reaches it', async () => {
  const { reads, chrome } = install();
  try {
    const store = loadTsx('frontend/src/features/messages/store.ts');
    store.embed(GENERAL);
    await settle();
    let snap = snapshotOf(store);
    assert.equal(snap.route.embedded, true);
    assert.equal(snap.route.open, false, 'Messages is not open: it is not the screen on show');
    assert.equal(snap.route.conversationId, GENERAL);
    assert.equal(snap.active?.id, GENERAL, 'the thread is loaded');
    assert.equal(snap.messages.length, 1);
    assert.equal(store.isOpen(), false, 'the router and Improve hear that Messages is closed');
    assert.equal(store.handleBack(), false, 'Back is the page\'s, not a level of Messages');
    assert.deepEqual(chrome, [], 'and nothing writes the header');
    assert.equal(window.location.hash, PAGE, 'the page keeps its address');

    // A message lands in the room: the embedded thread re-reads it.
    reads.length = 0;
    store.handleEvent({ type: 'conversation_message_created', conversationId: GENERAL });
    await settle();
    assert.ok(reads.includes('messages'), 'realtime reaches the room in the page');

    // Embedding the room it already holds does nothing.
    reads.length = 0;
    store.embed(GENERAL);
    await settle();
    assert.deepEqual(reads, [], 'no second load');
  } finally {
    uninstall();
  }
});

test('#3494: a reply thread opens beside the room in the page, with no address of its own', async () => {
  install();
  try {
    const store = loadTsx('frontend/src/features/messages/store.ts');
    store.embed(GENERAL);
    await settle();
    store.openThread(41);
    assert.equal(snapshotOf(store).route.threadRootId, 41);
    assert.equal(window.location.hash, PAGE, 'opening it does not navigate to Messages');
    store.closeThread();
    assert.equal(snapshotOf(store).route.threadRootId, null);
    assert.equal(window.location.hash, PAGE, 'and closing it does not rewrite the page\'s address');
    assert.equal(snapshotOf(store).route.embedded, true, 'the room stays open');
  } finally {
    uninstall();
  }
});

test('#3494: Messages takes the store back by routing, and release gives back only what the page holds', async () => {
  install();
  try {
    const store = loadTsx('frontend/src/features/messages/store.ts');
    store.embed(GENERAL);
    await settle();
    // The Messages tab: the router routes the bare list.
    store.route(null, null, {});
    await settle();
    let snap = snapshotOf(store);
    assert.equal(snap.route.open, true);
    assert.ok(!snap.route.embedded, 'a route replaces the embedded one');
    // The page leaving now must not close Messages under the reader.
    store.release(GENERAL);
    snap = snapshotOf(store);
    assert.equal(snap.route.open, true, 'release is a no-op once Messages holds the store');
    // While Messages is up the page cannot take it.
    store.embed(GENERAL);
    assert.ok(!snapshotOf(store).route.embedded, 'embed waits for Messages to close');
    // #general on the Messages screen, by its own address: the same room, opened there.
    store.route(GENERAL, null, {});
    await settle();
    snap = snapshotOf(store);
    assert.equal(snap.route.open, true);
    assert.equal(snap.active?.id, GENERAL);
    store.close();
    store.embed(GENERAL);
    await settle();
    assert.equal(snapshotOf(store).route.embedded, true, 'back on the page, it embeds again');
    store.release(GENERAL);
    snap = snapshotOf(store);
    assert.ok(!snap.route.embedded && !snap.route.open && !snap.route.conversationId, 'release closes the page\'s room');
  } finally {
    uninstall();
  }
});

test('two pages embed one chat: the page that names itself holds it, and gives back only what it holds (30 Nov 2026)', async () => {
  // The Homeroom bot tab's column ('ai') and a project's All items list
  // ('workshop') both draw the chat with the bot. Their screens swap in
  // either order, so a page leaving must not close the room the other has.
  install();
  try {
    const store = loadTsx('frontend/src/features/messages/store.ts');
    store.embed(GENERAL, null, { threadsOnly: true, host: 'workshop' });
    await settle();
    assert.equal(snapshotOf(store).route.host, 'workshop');
    // The bot tab comes up before the list's page has gone: it takes the room, thread and all.
    store.openThread(41);
    store.embed(GENERAL, null, { threadsOnly: true, host: 'ai' });
    let snap = snapshotOf(store);
    assert.equal(snap.route.host, 'ai', 'the page on screen holds it now');
    assert.equal(snap.route.threadRootId, 41, 'with the thread open in it');
    // The list's page goes a moment later: it gives back nothing it no longer holds.
    store.release(GENERAL, 'workshop');
    snap = snapshotOf(store);
    assert.ok(snap.route.embedded && snap.route.threadRootId === 41, 'the late release leaves the bot tab\'s thread open');
    // The holder's own release closes it.
    store.release(GENERAL, 'ai');
    assert.ok(!snapshotOf(store).route.embedded, 'the page that holds it gives it back');
    // A room nobody named is anyone's to give back, as before.
    store.embed(GENERAL);
    await settle();
    store.release(GENERAL, 'workshop');
    assert.ok(!snapshotOf(store).route.embedded);
  } finally {
    uninstall();
  }
});

test('#3494: exactly one copy of the thread is drawn, and the page\'s has no header of Messages\' own', () => {
  const thread = SCREEN.slice(SCREEN.indexOf('function ConversationThread('), SCREEN.indexOf('function ThreadActivityRow('));
  assert.match(thread, /function ConversationThread\(\{ embedded = false \}: \{ embedded\?: boolean \} = \{\}\)/);
  // Before any other kind of thread: the store's route says which copy draws.
  const gate = thread.indexOf('if (!!snap.route.embedded !== embedded) {');
  assert.ok(gate > 0 && gate < thread.indexOf('if (snap.route.appSlug) return <AppDiscussionThread'), 'the gate comes first');
  assert.match(thread, /\{embedded \? null : <ThreadHeader \/>\}/, 'the page\'s own header names the room');
  assert.match(thread, /messages-thread-\$\{kind\}\$\{embedded \? ' messages-thread-embedded' : ''\}/);
  // The hidden Messages screen draws no reply thread for the page's room
  // either, nor for #general, which is a Discussion and never a chat here.
  assert.match(SCREEN, /\{snap\.route\.conversationId && snap\.route\.threadRootId && !snap\.route\.embedded && snap\.active\?\.kind !== 'channel' \? <ReplyThreadPanel \/> : null\}/);
  // The page's copy holds the store only while it is on screen, and gives it back.
  const embedded = SCREEN.slice(SCREEN.indexOf('export function EmbeddedConversation('), SCREEN.indexOf('export function MessagesScreen('));
  // #3653: with the place a door named in the room, taken once (`take`).
  // 30 Nov 2026: by its page's name (`host`), so it gives back only what it holds.
  // 11 Dec 2026: and once its chat is known; the chat takes the column's new
  // chat drawn before it was, in the same commit (new-thread.tsx adoptNewThread).
  assert.match(embedded, /if \(!active \|\| messagesOpen \|\| conversationId == null\) return undefined;\s*embed\(conversationId, take\(\), \{ threadsOnly, host \}\);(\s*\/\/[^\n]*)*\s*if \(threadsOnly\) adoptNewThread\(conversationId, host\);\s*return \(\) => release\(conversationId, host\);/);
  assert.match(embedded, /const here = conversationId != null && !!snap\.route\.embedded && snap\.route\.conversationId === conversationId\s*&& \(!host \|\| !snap\.route\.host \|\| snap\.route\.host === host\);/,
    'a copy draws the room only while its page holds it');
  // Polish board #19: until the room is in place, the room's own loading row.
  assert.match(embedded, /\{here \? <ConversationThread embedded \/> : <ChannelLoading \/>\}/);
  // The room's own reply thread opens beside it.
  assert.match(embedded, /\{here && snap\.route\.threadRootId \? <ReplyThreadPanel onBack=\{onBack\} \/> : null\}/);
  // 14 Nov 2026: the chat with Homeroom bot is mounted threads only
  // (`threadsOnly`): no copy of the conversation's own stream, the thread
  // alone under its own head, and the bot's work kept current beside it.
  // 11 Dec 2026: before the chat is known, the column's new chat stands in
  // the same place (so the chat taking it draws nothing again), and a thread
  // asked for meanwhile waits under a loading line (ChatOpeningLine).
  assert.match(embedded, /if \(threadsOnly\) \{\s*return \(\s*<div className=\{`messages-layout messages-layout-embedded messages-has-reply-thread\$\{blank \? ' messages-has-blank-thread' : ''\}`\} data-bot-threads="">\s*\{here && conversationId != null \? <BotThreadsSync conversationId=\{conversationId\} \/> : null\}\s*\{here && snap\.route\.threadRootId \? <ReplyThreadPanel alone onBack=\{onBack\} \/> : conversationId == null && !blank \? <ChatOpeningLine \/> : null\}\s*\{blank \? <NewThreadPanel conversationId=\{conversationId\} host=\{host\} \/> : null\}\s*<\/div>/);
  assert.match(embedded, /const blank = \(useNewThread\(conversationId\) && here && !snap\.route\.threadRootId\)\s*\|\| \(threadsOnly && waiting && !\(here && snap\.route\.threadRootId\)\);/);
});

test('#3494: the Discussion tab turns for Homeroom too; its #general is the Discussion\'s posts, not a chat (26 Nov 2026)', () => {
  // No door: the tab, the hub card's Open and a cold `?ws=discussion` all turn the page.
  assert.doesNotMatch(LANDER, /discussionElsewhere|openDiscussionElsewhere/);
  assert.match(LANDER, /const openTab = \(asked: TabKey\) => \{\s*const next = canonicalTab\(asked\);\s*setTab\(next\);\s*callAppView\('_setWorkshopTab', next, v\.slug\);/);
  assert.doesNotMatch(PD, /location\.hash|location\.replace|_setWorkshopTab/, 'the tab never navigates away');

  const { ProjectDiscussion, generalRoom } = loadTsx(PD_PATH, { stubs: { '../../messages': { EmbeddedConversation: () => null } } });
  const general = { channel: { handle: 'general', href: '#messages/1', post_url: '/api/conversations/1/messages', unread_count: 0 } };
  assert.equal(generalRoom(general), 1, '#general is conversation 1');
  assert.equal(generalRoom({ channel: { handle: 'garden', href: '#messages/app/garden' } }), null, 'an app\'s own channel is the group chat\'s');
  assert.equal(generalRoom({ channel: { handle: 'general', href: '#messages/1/thread/4' } }), null, 'only a bare conversation address');
  assert.equal(generalRoom({ channel: { handle: 'general', href: '#messages/0' } }), null);
  assert.equal(generalRoom({ channel: null }), null);
  assert.equal(generalRoom(null), null);

  // #general IS THE DISCUSSION: ProjectDiscussion draws a topic's channel
  // alone; #general, Homeroom's or a project's own, draws no chat.
  assert.equal(renderToHtml(createElement(ProjectDiscussion, { slug: 'usernode-2d5619', name: 'Homeroom', data: general })), '');
  assert.equal(renderToHtml(createElement(ProjectDiscussion, {
    slug: 'garden', name: 'Garden', data: { channel: { handle: null, href: '#messages/app/garden', post_url: '/api/apps/garden/messages' } },
  })), '');
  assert.doesNotMatch(PD, /<EmbeddedConversation|function GeneralChannel/);
  // Homeroom's Discussion reads its #general conversation, as posts.
  const card = read('frontend/src/features/dev-board/workshop/hub-discussion.tsx');
  assert.match(card, /return conversationId \? conversationSource\(conversationId, slug\) : appSource\(slug, viewer\);/);
  // 6 Dec 2026: the Discussion is the hub's card, so there is no page for it.
  assert.doesNotMatch(LANDER, /data-ws-discussion-page|mode="page"/);
  assert.match(LANDER, /\{talkHere \? <DiscussionCard slug=\{slug\} name=\{projectName\} data=\{community\} mode="full" \/> : null\}/);
});

test('#3494: the room fills the tab edge to edge, as a project\'s own chat does', () => {
  const CSS = read('public/css/app.css');
  assert.match(CSS, /\.dev-ws-discussion > \.messages-layout \{ flex: 1 1 auto; height: auto; min-height: 0; \}/);
  assert.match(CSS, /\.messages-layout-embedded > \.messages-thread-pane,\s*\.messages-layout-embedded > \.messages-reply-pane \{ margin: 0; \}/);
  // After the Messages strip's own margins, so equal specificity lands on these.
  assert.ok(CSS.indexOf('.messages-layout-embedded > .messages-thread-pane') > CSS.lastIndexOf('.messages-layout.messages-has-reply-thread > .messages-thread-pane'));
});
