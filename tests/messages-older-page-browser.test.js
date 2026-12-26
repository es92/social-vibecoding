'use strict';

// test:changed: when frontend/src/features/messages/read-place.ts (keepPlace)
// test:changed: when frontend/src/features/messages/unread-anchor.ts (the line's hold)
// test:changed: when frontend/src/features/messages/stick-to-bottom.ts (what pins)
// test:changed: when frontend/src/features/messages/store.ts (beforeDraw)

// AN OLDER PAGE LOADING ABOVE DOES NOT MOVE WHAT IS BEING READ (26 Dec 2026),
// in Chromium.
//
// A conversation with 47 or more messages after the last one read opened at
// its "New" line and half a second later was at its end. The page of older
// messages it loads there was added twice to the scroll position: Chromium
// moves the scroller itself when rows arrive above the view (scroll
// anchoring), and the transcript then added the page's height as well. That
// reached the bottom, or a point below the last place the transcript had
// followed to, and either pinned it to the newest message.
//
// Each case runs twice: as Chromium is, and with scroll anchoring off, which
// is how Safari on an iPhone scrolls. The conversations are made up here and
// answered by tests/lib/fixture-shell.js; the older page comes after a short
// wait, as it does from a server.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell).
//
// Run with: node --test tests/messages-older-page-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { launch, push, server, shellBuilt } = require('./lib/fixture-shell');

const CHAT = 4242;
const FIRST = 50001;
const ROOT = 60000;
const REPLY_FIRST = 60001;
const REPLIES = 120;
const PAGE = 50;
const me = { id: 1, username: 'me' };
const ada = { id: 2, username: 'ada' };

/** A made-up conversation of `total` messages with `after` of them behind the last one read, and a thread off its newest. */
function answers({ total, after, threadAfter = 0 }) {
  const chat = { total, after };
  const last = () => FIRST + chat.total - 1;
  const conversation = () => ({
    id: CHAT, kind: 'group', title: 'Launch crew', membershipStatus: 'member', memberCount: 2,
    unreadCount: chat.after, lastReadMessageId: last() - chat.after,
  });
  const at = (day, minute) => new Date(Date.UTC(2026, 11, day, 10, minute)).toISOString();
  const line = (id) => ({ id, conversationId: CHAT, sender: ada, content: `Line ${id - FIRST + 1}.`, createdAt: at(1, id - FIRST), reactions: [] });
  const reply = (id) => ({ id, conversationId: CHAT, threadRootId: last(), sender: id % 2 ? ada : me, content: `Reply ${id - ROOT}.`, createdAt: at(2, id - ROOT), reactions: [] });
  const span = (make, a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => make(a + i));
  const page = (make, first, newest, before) => {
    const b = (Number(before) || newest + 1) - 1;
    const a = Math.max(first, b - PAGE + 1);
    return { messages: span(make, a, b), nextBefore: a > first ? a : null };
  };
  return {
    chat,
    overrides: {
      has: (asked) => asked === '/api/conversations' || /^\/api\/conversations\/4242(\/|$|\?)/.test(asked),
      get: (asked) => {
        const url = new URL(asked, 'http://x');
        const before = url.searchParams.get('before');
        if (url.pathname === '/api/conversations') return { conversations: [conversation()] };
        if (url.pathname === `/api/conversations/${CHAT}`) return { conversation: conversation() };
        if (url.pathname === `/api/conversations/${CHAT}/messages`) return page(line, FIRST, last(), before);
        if (url.pathname.startsWith(`/api/conversations/${CHAT}/threads/`)) {
          return {
            root: line(last()), ...page(reply, REPLY_FIRST, ROOT + REPLIES, before),
            read: { firstUnreadId: threadAfter ? ROOT + REPLIES - threadAfter + 1 : null },
          };
        }
        return {};
      },
    },
  };
}

/** What the transcript shows: the first message in view and its offset, the "New" line's offset, rows drawn, distance to the end. */
function view(page, thread = false) {
  return page.evaluate((reply) => {
    const el = [...document.querySelectorAll('.messages-thread-scroll')]
      .find((item) => item.clientHeight > 0 && !!item.closest('.messages-reply-pane') === reply);
    if (!el) return null;
    const top = el.getBoundingClientRect().top;
    const rows = [...el.querySelectorAll('[id^="messages-message-"]')];
    const first = rows.find((row) => row.getBoundingClientRect().bottom > top + 1);
    const line = el.querySelector('[data-unread-line]');
    return {
      first: first ? Number(first.id.slice('messages-message-'.length)) : null,
      offset: first ? Math.round(first.getBoundingClientRect().bottom - top) : null,
      line: line ? Math.round(line.getBoundingClientRect().top - top) : null,
      rows: rows.length,
      toEnd: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight),
    };
  }, thread);
}

/** Put the transcript `top` px from its top, as a reader's own scroll. */
function scrollTo(page, top) {
  return page.evaluate((to) => {
    const el = [...document.querySelectorAll('.messages-thread-scroll')].find((item) => item.clientHeight > 0);
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    el.scrollTop = to;
  }, top);
}

/** Once more than `rows` are drawn, and two frames later. */
async function drawn(page, rows, thread = false) {
  await page.waitForFunction(([count, reply]) => {
    const el = [...document.querySelectorAll('.messages-thread-scroll')]
      .find((item) => item.clientHeight > 0 && !!item.closest('.messages-reply-pane') === reply);
    return !!el && el.querySelectorAll('[id^="messages-message-"]').length > count;
  }, [rows, thread], { timeout: 30_000 });
  await page.waitForTimeout(150);
}

/** A picture loading in the newest message: the last row grows. */
async function growLast(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.messages-thread-scroll')) {
      const row = [...el.querySelectorAll('[id^="messages-message-"]')].at(-1);
      if (!row) continue;
      const picture = document.createElement('div');
      picture.style.cssText = 'flex:none;width:10px;height:240px';
      row.appendChild(picture);
    }
  });
  await page.waitForTimeout(150);
}

const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];

/** Run `each` at both sizes, with the browser's scroll anchoring and without. */
async function everyWay(t, made, hash, each) {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  try {
    await Promise.all(SIZES.flatMap((viewport) => [true, false].map(async (anchoring) => {
      const { chat, overrides } = answers(made);
      const sockets = [];
      const { srv, wss } = server(overrides, sockets, []);
      await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
      try {
        const ctx = await browser.newContext({ viewport, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.route(/[?&]before=/, async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 250));
          await route.continue().catch(() => {});
        });
        if (!anchoring) {
          await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style');
            style.textContent = '* { overflow-anchor: none !important; }';
            document.head.appendChild(style);
          }));
        }
        await page.goto(`http://127.0.0.1:${srv.address().port}/?demo=1#${hash}`);
        await each({ page, chat, sockets, how: `${viewport.width}px, scroll anchoring ${anchoring ? 'on' : 'off'}` });
        assert.deepEqual(errors, [], 'nothing throws');
        await ctx.close();
      } finally {
        for (const s of sockets) s.ws.terminate();
        wss.close();
        srv.closeAllConnections();
        await new Promise((resolve) => srv.close(resolve));
      }
    })));
  } finally {
    await browser.close();
  }
}

test('47 messages after the last one read: it stays at the "New" line as the older page loads, and as the newest message grows or another arrives', { timeout: 120_000 }, async (t) => {
  await everyWay(t, { total: 130, after: 47 }, `messages/${CHAT}`, async ({ page, chat, sockets, how }) => {
    await drawn(page, PAGE);
    const opened = await view(page);
    assert.equal(opened.line, 64, `${how}: the line where the opening put it`);
    assert.ok(opened.toEnd > 1000, `${how}: and the end a long way below (${opened.toEnd}px)`);
    await growLast(page);
    const grown = await view(page);
    assert.ok(grown.toEnd > opened.toEnd + 100, `${how}: the newest message is taller`);
    assert.deepEqual({ ...grown, toEnd: opened.toEnd }, opened, `${how}: a picture in the newest message moves nothing`);

    chat.total += 1;
    chat.after += 1;
    push(sockets, '/ws/events', { type: 'conversation_message_created', conversationId: CHAT, messageId: FIRST + chat.total - 1 });
    await page.waitForSelector(`#messages-message-${FIRST + chat.total - 1}`, { state: 'attached', timeout: 30_000 });
    await page.waitForTimeout(150);
    assert.equal((await view(page)).line, 64, `${how}: nor does a message that arrives`);
  });
});

test('more unread than a page holds: the pages load until the first unread message, and it stays there', { timeout: 120_000 }, async (t) => {
  await everyWay(t, { total: 130, after: 120 }, `messages/${CHAT}`, async ({ page, how }) => {
    await drawn(page, 129);
    const now = await view(page);
    assert.equal(now.rows, 130, how);
    assert.equal(now.line, 64, `${how}: the line where the opening put it`);
    const next = await page.evaluate(() => document.querySelector('[data-unread-line]').nextElementSibling.id);
    assert.equal(next, `messages-message-${FIRST + 10}`, `${how}: above message 11, the first after the 10 that were read`);
  });
});

test('scrolling up page after page keeps what is in view, also when the reader scrolls while a page loads, and nothing takes them down after', { timeout: 120_000 }, async (t) => {
  await everyWay(t, { total: 330, after: 0 }, `messages/${CHAT}`, async ({ page, how }) => {
    await drawn(page, PAGE - 1);
    assert.equal((await view(page)).toEnd, 0, `${how}: nothing unread, it opens at the end`);
    for (let n = 1; n <= 3; n += 1) {
      await scrollTo(page, 190); // the third or fourth message of the page at the top
      const before = await view(page);
      await drawn(page, before.rows);
      const after = await view(page);
      assert.deepEqual([after.first, after.offset], [before.first, before.offset], `${how}: page ${n}, the same message in the same place`);
    }
    await scrollTo(page, 190);
    await page.waitForTimeout(80); // the page is on its way
    await scrollTo(page, 420);
    const moved = await view(page);
    await drawn(page, moved.rows);
    const kept = await view(page);
    assert.deepEqual([kept.first, kept.offset], [moved.first, moved.offset], `${how}: where they had scrolled to, not where they were when it was asked for`);
    await growLast(page);
    const last = await view(page);
    assert.deepEqual([last.first, last.offset], [kept.first, kept.offset], `${how}: a picture in the newest message moves nothing`);
  });
});

test('a reply thread opens at its first unread reply and stays there', { timeout: 120_000 }, async (t) => {
  await everyWay(t, { total: 60, after: 0, threadAfter: 47 }, `messages/${CHAT}/thread/${FIRST + 59}`, async ({ page, how }) => {
    await drawn(page, PAGE, true);
    const opened = await view(page, true);
    assert.equal(opened.line, 64, `${how}: its "New" line where the opening put it, not at the newest reply`);
    await growLast(page);
    assert.equal((await view(page, true)).line, 64, `${how}: and a picture in the newest reply moves nothing`);
  });
});
