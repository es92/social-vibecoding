'use strict';

// test:changed: when frontend/src/features/messages/messages-loading.tsx (what stands meanwhile)
// test:changed: when frontend/src/features/messages/loading-pictures.ts (the shapes)
// test:changed: when frontend/src/features/messages/private-thread-bar.tsx (noteRowTitle)
// test:changed: when frontend/src/features/messages/store.ts (loadingThread, thread)
// test:changed: when frontend/src/features/ai/index.tsx (the row that opens a private thread)
// test:changed: when public/css/app.css (where a message row's parts stand)

// WHAT MESSAGES DRAWS WHILE IT READS (26 Dec 2026; the survey of loading
// placeholders, rows 9, 12 and 19), in Chromium.
//
// A conversation showed a spinner near the top of a white page, though it
// opens at its newest message, at the bottom. A link to a reply thread said
// "No replies yet" before anything had been read. A private thread with
// Homeroom bot was called "Thread" until it was read, though the row that
// opened it had just said its name.
//
// The shapes are one picture on one element, not rows: drawn as rows, their
// styles made the messages come later on a slow phone.
//
// Each case holds the answers back, checks what stands in their place, lets
// them go and checks that nothing moved. The conversations are made up here
// and answered by tests/lib/fixture-shell.js.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell).
//
// Run with: node --test tests/messages-loading-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { FIXTURE, launch, server, shellBuilt } = require('./lib/fixture-shell');
const { message } = require('./lib/platform-i18n');

const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
const LOADING = message('messages:replies.loading');
const NONE = message('messages:replies.none');
const THREE = message('messages:replies.count_other').replace('{{count}}', '3');

const me = { id: 7, username: 'tester' };
const ada = { id: 2, username: 'ada' };
const bot = { id: 99, username: 'homeroom-bot', bot: true };
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();

const CHAT = 4242;
const ANSWERED = 50040;
const BARE = 50039;
const line = (id) => ({
  id, conversationId: CHAT, sender: id % 3 ? ada : me, content: `Line ${id - 50000}.`, createdAt: at(id - 50000), reactions: [],
  ...(id === ANSWERED ? { thread: { replyCount: 3, lastReplyAt: at(50) } } : {}),
});
const LAST = line(ANSWERED);
const GROUP = { id: CHAT, kind: 'group', title: 'Launch crew', membershipStatus: 'member', memberCount: 2, unreadCount: 0, latestMessage: LAST, lastReadMessageId: ANSWERED };
const EMPTY = { id: 4243, kind: 'group', title: 'Nothing said', membershipStatus: 'member', memberCount: 2, unreadCount: 0, latestMessage: null };

const BOT = { id: 777, kind: 'direct', homeroomBot: true, title: 'Homeroom bot', membershipStatus: 'member', memberCount: 2, peer: bot, latestMessage: null };
const VOTES = 70000;
const STYLES = 71000;
const LINKED = 72000;
const NAMES = { [VOTES]: 'Votes this week', [STYLES]: 'Style directions', [LINKED]: 'Opened by a link' };
const own = (id) => ({ id, conversationId: BOT.id, sender: me, content: `What ${id} asks`, createdAt: at(1), reactions: [] });
const answered = (root) => ({ id: root + 1, conversationId: BOT.id, threadRootId: root, sender: bot, content: 'Here it is.', createdAt: at(2), reactions: [] });
const work = (rootId) => ({ rootId, title: NAMES[rootId], kind: 'ask', app: null, at: at(3), state: 'open', unread: 0 });

const ANSWERS = {
  has: (asked) => asked === '/api/ai/work' || asked === '/api/conversations' || /^\/api\/conversations\/(4242|4243|777|homeroom-bot)(\/|$|\?)/.test(asked),
  get: (asked) => {
    const { pathname } = new URL(asked, 'http://x');
    if (pathname === '/api/ai/work') return { ...FIXTURE['/api/ai/work'], private: [work(VOTES), work(STYLES)] };
    if (pathname === '/api/conversations') return { conversations: [GROUP, EMPTY, BOT] };
    const [, id, kind, sub] = /^\/api\/conversations\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/.exec(pathname);
    if (id === 'homeroom-bot') return kind === 'threads' && sub ? { rootId: Number(sub), title: NAMES[sub], state: 'open' } : {};
    const chat = [GROUP, EMPTY, BOT].find((item) => item.id === Number(id));
    if (!kind) return { conversation: chat };
    if (kind === 'messages') return { messages: chat === GROUP ? Array.from({ length: 40 }, (_, i) => line(50001 + i)) : [], nextBefore: null };
    if (kind === 'threads') {
      const root = Number(sub);
      const replies = chat === BOT ? [answered(root)]
        : root === ANSWERED ? [1, 2, 3].map((n) => ({ ...line(root), id: 60000 + n, threadRootId: root, sender: ada, thread: undefined, content: `Reply ${n}.` })) : [];
      return { root: chat === BOT ? own(root) : line(root), messages: replies, nextBefore: null, read: { firstUnreadId: null } };
    }
    return {};
  },
};

/** Every count line the open thread has drawn, and every name it had while it was read, in order, once each time one changes. */
function keepWords() {
  window.__loadingNames = [];
  window.__counts = [];
  const seen = (el) => !!el && el.getClientRects().length > 0;
  const note = (list, text) => { if (text != null && list.at(-1) !== text) list.push(text); };
  new MutationObserver(() => {
    const pane = [...document.querySelectorAll('.messages-reply-pane')].find(seen);
    if (!pane) return;
    const name = pane.querySelector('.messages-thread-name');
    if (name && pane.querySelector('[data-messages-loading]')) note(window.__loadingNames, name.querySelector('[data-line-loading]') ? '(a bar)' : name.textContent.trim());
    const count = [...pane.querySelectorAll('.messages-reply-count')].find(seen);
    if (count) note(window.__counts, count.textContent.trim());
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
}

/** Where the pane's parts stand, and what is in its scroller. */
function parts(page, reply = false) {
  return page.evaluate((inReply) => {
    const seen = (el) => !!el && el.getClientRects().length > 0;
    const pane = [...document.querySelectorAll(inReply ? '.messages-reply-pane' : '.messages-thread-pane')].find((el) => seen(el) && !!el.querySelector('.messages-thread-scroll'));
    if (!pane) return null;
    const box = (el) => { if (!seen(el)) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), height: Math.round(r.height) }; };
    const scroller = [...pane.querySelectorAll('.messages-thread-scroll')].find(seen);
    const last = [...scroller.querySelectorAll('[id^="messages-message-"]')].filter(seen).at(-1);
    const loading = [...scroller.querySelectorAll('[data-messages-loading]')].filter(seen);
    return {
      name: pane.querySelector('.messages-thread-name')?.textContent.replace(/\u200b/g, '').trim() ?? null,
      head: box(scroller).top,
      box: box(pane.querySelector('.messages-composer-card')),
      scrolls: scroller.scrollHeight > scroller.clientHeight + 1,
      lastEnds: last ? Math.round(last.getBoundingClientRect().bottom) : null,
      // One bubble to a message, in the picture the element is masked with.
      shapes: loading.reduce((n, el) => n + (decodeURIComponent(getComputedStyle(el).maskImage).match(/rx='16'/g) || []).length, 0),
      inside: loading.reduce((n, el) => n + el.childElementCount, 0),
      rows: scroller.querySelectorAll('[id^="messages-message-"]').length,
      spinner: !!scroller.querySelector('.messages-spinner'),
      text: scroller.innerText.replace(/[\s\u200b]+/g, ' ').trim(),
    };
  }, reply);
}

/** Where the shapes in the transcript end on the page, as painted. */
async function paintedEnd(page) {
  const clip = await page.evaluate(() => {
    const r = [...document.querySelectorAll('.messages-thread-pane [data-messages-loading]')].find((el) => el.getClientRects().length).getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
  const png = (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
  const row = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, img.width, img.height);
    const grey = (x, y) => px[(y * img.width + x) * 4] < 245;
    for (let y = img.height - 1; y >= 0; y -= 1) {
      let n = 0;
      for (let x = 0; x < img.width; x += 1) n += grey(x, y) ? 1 : 0;
      if (n > 40) return y + 1;
    }
    return null;
  }, png);
  return row === null ? null : Math.round(clip.y + row);
}

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} then ${b}`);

/**
 * Run `each` at both sizes, each in a page of its own. `gate.holds` names
 * the reads (a pattern on the path) that wait until it is cleared;
 * `gate.fails` the ones answered 500.
 */
async function atBothSizes(t, each) {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(ANSWERS, sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}/?demo=1`;
  try {
    await Promise.all(SIZES.map(async (viewport) => {
      const ctx = await browser.newContext({ viewport, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(keepWords);
      const gate = { holds: null, fails: null };
      await page.route((url) => url.pathname.startsWith('/api/conversations'), async (route) => {
        const { pathname } = new URL(route.request().url());
        while (gate.holds && gate.holds.test(pathname)) await new Promise((resolve) => setTimeout(resolve, 20));
        // Which chat is the bot's, which the server is asked with a POST.
        if (pathname === '/api/conversations/homeroom-bot') await route.fulfill({ contentType: 'application/json', body: `{"conversationId":${BOT.id}}` }).catch(() => {});
        else if (gate.fails && gate.fails.test(pathname)) await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Not now"}' }).catch(() => {});
        else await route.continue().catch(() => {});
      });
      await each({ page, base, gate, phone: viewport.width < 768, where: `${viewport.width}px` });
      assert.deepEqual(errors, [], `${viewport.width}px: nothing throws`);
      await ctx.close();
    }));
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
}

const words = (page, list) => page.evaluate((key) => window[key], list);
const settled = (page) => page.waitForTimeout(300);
const rowsIn = (page, sel = '.messages-thread-pane') => page.waitForFunction((s) => [...document.querySelectorAll(`${s} [id^="messages-message-"]`)].some((el) => el.getClientRects().length), sel, { timeout: 30_000 });

test('a conversation opened by a link draws messages from the bottom up, and its head and its box do not move when they arrive', { timeout: 120_000 }, async (t) => {
  await atBothSizes(t, async ({ page, base, gate, where }) => {
    gate.holds = /./;
    await page.goto(`${base}#messages/${CHAT}`);
    await page.waitForSelector('[data-messages-loading="conversation"]', { timeout: 30_000 });
    await settled(page);
    const before = await parts(page);
    assert.equal(before.spinner, false, `${where}: no spinner`);
    assert.ok(before.shapes >= 8, `${where}: a page of messages, ${before.shapes} shapes`);
    assert.equal(before.inside, 0, `${where}: as one element`);
    const painted = await paintedEnd(page);
    assert.ok(painted, `${where}: and they are painted`);
    assert.equal(before.scrolls, false, `${where}: nothing to scroll while it loads`);
    assert.ok(before.box, `${where}: the box has its room`);
    assert.equal(before.text, message('messages:thread.loading'), `${where}: said once, to a screen reader`);

    gate.holds = null;
    await rowsIn(page);
    await settled(page);
    const after = await parts(page);
    assert.equal(after.shapes, 0, `${where}: the shapes go`);
    assert.equal(after.name, 'Launch crew');
    near(before.head, after.head, 1, `${where}: the head's end`);
    near(before.box.top, after.box.top, 1, `${where}: the box's top`);
    near(before.box.height, after.box.height, 1, `${where}: the box's height`);
    // A row goes on 7px under its words.
    near(painted + 7, after.lastEnds, 4, `${where}: where the newest message ends`);
  });
});

test('a conversation with nothing in it: no shapes from the list, and a refresh keeps the line that says so', { timeout: 120_000 }, async (t) => {
  await atBothSizes(t, async ({ page, base, gate, where }) => {
    await page.goto(`${base}#messages`);
    const row = page.locator(`a[href="#messages/${EMPTY.id}"]`).first();
    await row.waitFor({ timeout: 30_000 });
    gate.holds = /\/4243/;
    await row.click();
    await page.waitForFunction(() => [...document.querySelectorAll('.messages-thread-pane .messages-spinner')].some((el) => el.getClientRects().length), null, { timeout: 30_000 });
    const before = await parts(page);
    assert.equal(before.name, 'Nothing said', `${where}: the row's own name at once`);
    assert.equal(before.shapes, 0, `${where}: no messages promised where the list says there are none`);
    gate.holds = null;
    const said = message('messages:thread.emptyConversation');
    await page.waitForFunction((text) => [...document.querySelectorAll('.messages-thread-empty')].some((el) => el.getClientRects().length && el.innerText.includes(text)), said, { timeout: 30_000 });

    gate.holds = /\/4243/;
    await page.evaluate(() => { void window.UsernodeReact.messages.resync(); });
    await settled(page);
    const again = await parts(page);
    assert.ok(again.text.includes(said), `${where}: re-read, it still says so: ${again.text}`);
    assert.equal(again.shapes + Number(again.spinner), 0, `${where}: and nothing stands for messages`);
    gate.holds = null;
  });
});

test('a reply thread opened by a link says "No replies yet" only after a read that found none', { timeout: 120_000 }, async (t) => {
  await atBothSizes(t, async ({ page, base, gate, where }) => {
    // Three replies: message shapes meanwhile, and the line never says none.
    gate.holds = /./;
    await page.goto(`${base}#messages/${CHAT}/thread/${ANSWERED}`);
    await page.waitForSelector('[data-messages-loading="replies"]', { timeout: 30_000 });
    await settled(page);
    const before = await parts(page, true);
    assert.equal(before.shapes, 4, `${where}: the message and three replies`);
    const heard = await page.evaluate(() => [...document.querySelectorAll('.messages-reply-pane .messages-reply-count')].filter((el) => !el.closest('[aria-hidden="true"]')).map((el) => el.textContent.trim()));
    assert.deepEqual(heard, [LOADING], `${where}: a screen reader hears that it is loading`);
    assert.ok(before.box, `${where}: and the box's room`);
    gate.holds = null;
    await page.waitForFunction((n) => [...document.querySelectorAll('.messages-reply-pane [id^="messages-message-"]')].length === n, 4, { timeout: 30_000 });
    await settled(page);
    const after = await parts(page, true);
    near(before.head, after.head, 1, `${where}: the head's end`);
    near(before.box.top, after.box.top, 1, `${where}: the box's top`);
    assert.deepEqual(await words(page, '__counts'), [LOADING, THREE], `${where}: what the line said`);

    // None: said once the thread itself has been read, not when the message has.
    gate.holds = /\/threads\//;
    await page.evaluate((hash) => { window.__counts.length = 0; location.hash = hash; }, `#messages/${CHAT}/thread/${BARE}`);
    await page.waitForFunction((id) => !!document.querySelector(`.messages-reply-pane #messages-message-${id}, .messages-reply-pane [id="messages-message-${id}"]`), BARE, { timeout: 30_000 });
    await settled(page);
    assert.equal((await words(page, '__counts')).includes(NONE), false, `${where}: not said before the read`);
    gate.holds = null;
    await page.waitForFunction((none) => window.__counts.at(-1) === none, NONE, { timeout: 30_000 });
  });
});

test('a reply thread whose conversation could not be read says so, not "No replies yet", and Try again opens it', { timeout: 120_000 }, async (t) => {
  await atBothSizes(t, async ({ page, base, gate, phone, where }) => {
    gate.fails = /\/4242/;
    await page.goto(`${base}#messages/${CHAT}/thread/${ANSWERED}`);
    await page.waitForFunction(() => [...document.querySelectorAll('.messages-state button')].some((el) => el.getClientRects().length), null, { timeout: 30_000 });
    await settled(page);
    const pane = await parts(page, true);
    assert.equal(pane.shapes, 0, `${where}: nothing is on its way`);
    assert.equal((await words(page, '__counts')).includes(NONE), false, `${where}: nothing was found`);
    // On a phone the thread covers the conversation, so it says it itself.
    if (phone) assert.equal(pane.text, `Not now ${message('core:common.tryAgain')}`, where);
    gate.fails = null;
    await page.locator('.messages-state button:visible').first().click();
    await rowsIn(page, phone ? '.messages-reply-pane' : '.messages-thread-pane');
  });
});

test('a private thread is called what its row is called from the start, and never by another row\'s name', { timeout: 120_000 }, async (t) => {
  await atBothSizes(t, async ({ page, base, gate, phone, where }) => {
    await page.goto(`${base}#workshop`);
    const row = (id) => page.locator('[data-ai-line]', { hasText: NAMES[id] }).first();
    await row(VOTES).waitFor({ timeout: 30_000 });
    // These answers come at once, so the rows can be drawn before the page
    // has finished starting: a person's tap comes after it.
    await page.waitForLoadState('networkidle');
    const open = async (id, how) => {
      gate.holds = new RegExp(`/threads/${id}$`);
      await page.evaluate(() => { window.__loadingNames.length = 0; });
      await how();
      await page.waitForSelector('[data-messages-loading="private"]', { timeout: 30_000 });
      await settled(page);
      const before = await parts(page, true);
      gate.holds = null;
      await page.waitForFunction((n) => !!document.getElementById(`messages-message-${n}`), id + 1, { timeout: 30_000 });
      await settled(page);
      return { before, after: await parts(page, true), names: await words(page, '__loadingNames') };
    };
    for (const id of [VOTES, STYLES]) {
      const { before, after, names } = await open(id, () => row(id).click());
      assert.deepEqual(names, [NAMES[id]], `${where}: its row's name, while it was read`);
      assert.equal(after.name, NAMES[id], `${where}: and after`);
      assert.equal(before.shapes, 4, `${where}: shaped as messages`);
      near(before.head, after.head, 1, `${where}: the head's end`);
      near(before.box.top, after.box.top, 1, `${where}: the box's top`);
      if (phone) { await page.goBack(); await row(STYLES).waitFor({ timeout: 30_000 }); }
    }
    // A thread no row opened has no name to use, and takes nobody else's.
    const { after, names } = await open(LINKED, () => page.evaluate((hash) => { location.hash = hash; }, `#workshop/thread/${LINKED}`));
    assert.deepEqual(names, ['(a bar)'], `${where}: a bar while it is read`);
    assert.equal(after.name, NAMES[LINKED], `${where}: then its own name`);
  });
});
