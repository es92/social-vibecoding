'use strict';

// test:changed: when frontend/src/features/side-panel/controller.ts (which links the column catches)
// test:changed: when frontend/src/features/ai/index.tsx (All workshop threads' address on the way back)
// test:changed: when frontend/src/features/dev-board/workshop/workshop.tsx (an item its address opened claims no Back)
// test:changed: when public/js/app-view.js (the item's entry, Back and Forward onto it)

// A LINK TO A THREAD LANDS ON THE THREAD'S OWN ADDRESS (12 Dec 2026). A link
// to a request, a change or a decision, wherever it is followed (a
// conversation beside All workshop threads, the replies of a thread open in
// its column or in a project's Workshop), opens the thread's project's
// Workshop with the thread open and that project's list beside it where
// the window has room (over it on a phone): the default way to view a
// thread. Before, a link followed on All workshop threads opened in that
// page's column instead, and a link that did reach a Workshop left two
// history entries (the list, then the panel's own Back claim), so Back only
// closed the panel and Forward never came back to the thread.
//
// Each case follows a real link with a plain click, then Back and Forward,
// in the whole shell as built, on the recorded answers of
// tests/fixtures/thread-project-browser.json (tests/lib/fixture-shell.js,
// which serves project `beta` as a second project). Back is exactly where
// the person was, on top; Forward is the thread again; each link is one
// history entry.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell; npm test builds it).
//
// Run with: node --test tests/thread-links-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { launch, server, shellBuilt } = require('./lib/fixture-shell');

const REQUEST = { route: 'app/alpha/dev/issues/900003', shows: 'Topic cards overflow' };
const OTHER = { slug: 'beta', href: '#app/beta/dev/proposals/9000043', shows: 'Imported-preview test' };
const SAME = { slug: 'alpha', href: '#app/alpha/dev/proposals/9000043', shows: 'Imported-preview test' };
const COLUMN_PAGE = '#platform-side-panel #dev-topic-thread';

// A conversation for the column to frame. The recorded answers hold none,
// and a conversation the server does not know is put back to the Messages
// list (`messages/0`), which is not one; these answers make 4242 a group the
// viewer is in, with nothing said in it yet.
const CONVERSATION = { id: 4242, kind: 'group', title: 'Launch crew', membershipStatus: 'member', memberCount: 3 };
const CONVERSATION_ANSWERS = {
  has: (asked) => asked === '/api/conversations' || asked.startsWith('/api/conversations/4242'),
  get: (asked) => {
    if (asked === '/api/conversations') return { conversations: [CONVERSATION] };
    if (asked === '/api/conversations/4242') return { conversation: CONVERSATION };
    if (asked.startsWith('/api/conversations/4242/messages')) return { messages: [] };
    return {};
  },
};

async function withShell(t, fn) {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(CONVERSATION_ANSWERS, sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await fn(browser, base);
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
}

async function open(browser, viewport) {
  const phone = viewport.width < 768;
  const ctx = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    serviceWorkers: 'block',
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}

/** Follow a plain link to `href` from inside `sel` (in `frame`, or the page). */
function follow(where, sel, href) {
  return where.evaluate(([s, h]) => {
    const host = document.querySelector(s);
    if (!host) throw new Error(`no ${s} to follow a link from`);
    const a = document.createElement('a');
    a.href = h;
    a.textContent = 'a thread';
    host.appendChild(a);
    a.click();
  }, [sel, href]);
}

/** How many history entries the tab has, and which one it is on. */
const entries = (page) => page.evaluate(() => ({ count: navigation.entries().length, at: navigation.currentEntry.index }));

/** Whether `sel` is on screen and on top at its own centre, or what covers it. */
const onTop = (page, sel) => page.evaluate((q) => {
  const el = [...document.querySelectorAll(q)].find((e) => e.getBoundingClientRect().width > 0);
  if (!el) return 'missing';
  const r = el.getBoundingClientRect();
  if (r.height < 1 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return 'off screen';
  const at = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 120));
  if (at && (el === at || el.contains(at))) return 'on top';
  return `covered by ${at ? `${at.tagName.toLowerCase()}.${[...at.classList].join('.')}` : 'nothing'}`;
}, sel);

/**
 * The project's Workshop with `shows` open: its page on screen, at the
 * thread's own address, the thread drawn in the Workshop's panel and, where
 * `beside`, its list beside it; All workshop threads' column shut.
 */
async function onWorkshop(page, slug, shows, beside, at) {
  await page.waitForFunction(([s, text]) => {
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
    if (!vis(document.getElementById('app-view'))) return false;
    if (!location.pathname.startsWith(`/app/${s}/dev/`)) return false;
    const side = [...document.querySelectorAll('.dev-ws-side')].find(vis);
    return !!side && (side.innerText || '').includes(text);
  }, [slug, shows], { timeout: 30_000 });
  const s = await page.evaluate(() => {
    const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
    const side = [...document.querySelectorAll('.dev-ws-side')].find(vis);
    const list = document.getElementById('dev-board-list');
    return {
      column: !!window.UsernodeReact?.sidePanel?.isOpen?.(),
      listBeside: vis(list) && list.getBoundingClientRect().right <= side.getBoundingClientRect().left + 1,
    };
  });
  assert.equal(s.column, false, `${at}: All workshop threads' column has gone with its page`);
  if (beside) assert.equal(s.listBeside, true, `${at}: the project's list is beside the thread`);
  await page.waitForTimeout(300);
  assert.equal(await onTop(page, '.dev-ws-side .dev-thread-card'), 'on top', `${at}: the thread is on screen`);
}

// The owner's case: a conversation open beside All workshop threads, a link
// in it to a request, Back, Forward.
test('a link to a thread in a conversation beside All workshop threads opens its project\'s Workshop, Back returns to the conversation and Forward to the thread', { timeout: 300_000 }, async (t) => {
  await withShell(t, async (browser, base) => {
    for (const viewport of [{ width: 1600, height: 900, beside: true }, { width: 1000, height: 760, beside: false }]) {
      const at = `${viewport.width}px`;
      const { ctx, page, errors } = await open(browser, viewport);
      await page.goto(`${base}/?demo=1#workshop`);
      await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('messages/4242'), null, { timeout: 30_000 });
      assert.equal(await page.evaluate(() => window.UsernodeReact.sidePanel.take('messages/4242')), true, `${at}: the column takes a conversation`);
      const conversation = async () => {
        await page.waitForFunction(() => {
          const f = document.querySelector('#side-panel-frame.side-panel-frame-ready');
          try { return !!f && /[?&]panel=1/.test(f.getAttribute('src') || '') && /^#messages\b/.test(f.contentWindow.location.hash) && window.UsernodeReact.sidePanel.isOpen(); } catch { return false; }
        }, null, { timeout: 30_000 });
        return page.frames().find((f) => /[?&]panel=1/.test(f.url()));
      };
      const frame = await conversation();
      const left = await page.evaluate(() => ({ hash: location.hash, side: new URLSearchParams(location.search).get('side') }));
      assert.equal(left.hash, '#workshop', `${at}: on All workshop threads`);
      assert.equal(left.side, 'messages/4242', `${at}: the address names the conversation`);
      const before = await entries(page);

      // The link, followed with a plain click inside the conversation.
      await follow(frame, 'body', `#${REQUEST.route}`);
      await onWorkshop(page, 'alpha', REQUEST.shows, viewport.beside, `${at}, followed`);
      assert.equal(await page.evaluate(() => location.pathname), `/${REQUEST.route}`, `${at}: at the thread's own address`);
      assert.doesNotMatch(await page.evaluate(() => location.search), /[?&]side=/, `${at}: the column's page is not carried along`);
      assert.deepEqual(await entries(page), { count: before.at + 2, at: before.at + 1 }, `${at}: one history entry, the thread's`);

      // Back: All workshop threads, the same conversation open beside the list, on top.
      await page.goBack();
      await conversation();
      const back = await page.evaluate(() => ({ hash: location.hash, side: new URLSearchParams(location.search).get('side') }));
      assert.deepEqual(back, left, `${at}: Back is where the link was followed`);
      await page.waitForTimeout(300);
      assert.equal(await onTop(page, '#side-panel-frame'), 'on top', `${at}: the conversation is on screen after Back`);
      assert.equal((await entries(page)).at, before.at, `${at}: one press back`);

      // Forward: the thread again.
      await page.goForward();
      await onWorkshop(page, 'alpha', REQUEST.shows, viewport.beside, `${at}, Forward`);
      assert.deepEqual(errors, [], `${at}: nothing throws`);
      await ctx.close();
    }
  });
});

// A link in the replies of a thread open in All workshop threads' column, to
// a thread of another project.
test('a link in a thread\'s replies to another project\'s thread opens that project\'s Workshop, and Back returns to the thread in the column', { timeout: 300_000 }, async (t) => {
  await withShell(t, async (browser, base) => {
    for (const viewport of [{ width: 1600, height: 900, beside: true }, { width: 390, height: 844, beside: false }]) {
      const at = `${viewport.width}px`;
      const { ctx, page, errors } = await open(browser, viewport);
      await page.goto(`${base}/?demo=1#workshop`);
      await page.waitForFunction((r) => window.UsernodeReact?.sidePanel?.canTake?.(r), REQUEST.route, { timeout: 30_000 });
      assert.equal(await page.evaluate((r) => window.UsernodeReact.sidePanel.take(r), REQUEST.route), true, `${at}: the column takes the request`);
      const inColumn = () => page.waitForFunction(([sel, text]) => (document.querySelector(sel)?.innerText || '').includes(text) && window.UsernodeReact.sidePanel.isOpen(), [COLUMN_PAGE, REQUEST.shows], { timeout: 30_000 });
      await inColumn();
      const left = await page.evaluate(() => location.search + location.hash);
      const before = await entries(page);

      await follow(page, `${COLUMN_PAGE} .dev-thread-card`, OTHER.href);
      await onWorkshop(page, OTHER.slug, OTHER.shows, viewport.beside, `${at}, followed`);
      assert.deepEqual(await entries(page), { count: before.at + 2, at: before.at + 1 }, `${at}: one history entry, the thread's`);

      await page.goBack();
      await inColumn();
      assert.equal(await page.evaluate(() => location.search + location.hash), left, `${at}: Back is where the link was followed`);
      await page.waitForTimeout(300);
      assert.equal(await onTop(page, `${COLUMN_PAGE} .dev-thread-card`), 'on top', `${at}: the request is on screen after Back`);
      assert.equal(await page.evaluate(() => document.getElementById('app-view').getBoundingClientRect().width > 0 && !document.getElementById('app-view').classList.contains('hidden')), false, `${at}: the Workshop has gone`);

      await page.goForward();
      await onWorkshop(page, OTHER.slug, OTHER.shows, viewport.beside, `${at}, Forward`);

      // The same link written as this site's whole address (a bot's message
      // writes its links so): followed in this document, as one entry, not
      // a fresh load of the shell.
      await page.goBack();
      await inColumn();
      await page.evaluate(() => { window.__sameDocument = true; });
      await follow(page, `${COLUMN_PAGE} .dev-thread-card`, `${base}/${OTHER.href}`);
      await onWorkshop(page, OTHER.slug, OTHER.shows, viewport.beside, `${at}, its whole address`);
      assert.equal(await page.evaluate(() => window.__sameDocument === true), true, `${at}: the same document`);
      assert.deepEqual(await entries(page), { count: before.at + 2, at: before.at + 1 }, `${at}: one history entry, in Forward's place`);
      await page.goBack();
      await inColumn();
      assert.equal(await page.evaluate(() => location.search + location.hash), left, `${at}: Back is where it was followed`);

      // A reference chip in the replies (`.gc-ref`, as a note Homeroom bot
      // writes has), which group-chat.js follows itself: still one entry, and
      // Back to the request (the column followed it too, once, and Back
      // landed on a bare Workshop: the before & after shots of this change).
      await page.evaluate(([sel, href]) => {
        const host = document.querySelector(`${sel} #gc-thread-messages .gc-msg`) || document.querySelector(`${sel} #gc-thread-messages`);
        const a = document.createElement('a');
        a.className = 'gc-ref';
        a.href = href;
        a.dataset.refType = 'pr';
        a.dataset.refNumber = '900143';
        a.textContent = '#900143';
        host.appendChild(a);
        a.click();
      }, ['#platform-side-panel', OTHER.href]);
      await onWorkshop(page, OTHER.slug, OTHER.shows, viewport.beside, `${at}, a reference chip`);
      assert.deepEqual(await entries(page), { count: before.at + 2, at: before.at + 1 }, `${at}: a chip is one history entry`);
      await page.goBack();
      await inColumn();
      assert.equal(await page.evaluate(() => location.search + location.hash), left, `${at}: Back from a chip's thread is where it was followed`);
      assert.deepEqual(errors, [], `${at}: nothing throws`);
      await ctx.close();
    }
  });
});

// From a project's Workshop: a link in its thread's replies to another
// project's thread, and one to a thread of the same project, which opens in
// the same Workshop's panel without drawing its list again.
test('from a project\'s Workshop, Back after a link returns to the thread it was followed from, and a link in the same project keeps the list', { timeout: 300_000 }, async (t) => {
  await withShell(t, async (browser, base) => {
    const at = '1600px';
    const { ctx, page, errors } = await open(browser, { width: 1600, height: 900 });
    await page.goto(`${base}/?demo=1#${REQUEST.route}`);
    await onWorkshop(page, 'alpha', REQUEST.shows, true, `${at}, the request's address`);
    const first = await entries(page);
    const SIDE_CARD = '.dev-ws-side .dev-thread-card';

    // Another project's thread, and back.
    await follow(page, SIDE_CARD, OTHER.href);
    await onWorkshop(page, OTHER.slug, OTHER.shows, true, `${at}, another project`);
    assert.deepEqual(await entries(page), { count: first.at + 2, at: first.at + 1 }, `${at}: one history entry`);
    await page.goBack();
    await onWorkshop(page, 'alpha', REQUEST.shows, true, `${at}, Back`);
    assert.equal(await page.evaluate(() => location.pathname), `/${REQUEST.route}`, `${at}: Back is the request's own address`);
    await page.goForward();
    await onWorkshop(page, OTHER.slug, OTHER.shows, true, `${at}, Forward`);
    await page.goBack();
    await onWorkshop(page, 'alpha', REQUEST.shows, true, `${at}, Back again`);

    // The same project's thread: the same list, kept.
    await page.evaluate(() => { document.getElementById('dev-board-list').__kept = true; });
    await follow(page, SIDE_CARD, SAME.href);
    await onWorkshop(page, 'alpha', SAME.shows, true, `${at}, the same project`);
    assert.equal(await page.evaluate(() => document.getElementById('dev-board-list').__kept === true), true, `${at}: the list is the one that was there`);
    await page.goBack();
    await onWorkshop(page, 'alpha', REQUEST.shows, true, `${at}, Back from the same project's thread`);
    assert.equal(await page.evaluate(() => document.getElementById('dev-board-list').__kept === true), true, `${at}: still the same list`);
    assert.deepEqual(errors, [], `${at}: nothing throws`);
    await ctx.close();
  });
});

// ── From one project's Workshop straight to another's ────────────────────
//
// Row 27 of the loading survey. The next project's answers are held, so what
// is on screen is what a person sees while it loads: nothing of the last
// project may be there under the next one's address, and there is no box to
// start a chat about the last one in.
const NEXT = '/app/beta/workshop';

/** What stands on the page, taken in the first frame `path` is the address and again whenever asked. */
const standing = (page, path) => page.waitForFunction((want) => {
  if (location.pathname !== want) return false;
  const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
  return {
    rows: [...document.querySelectorAll('#app-view [data-ai-line]')].filter(vis).length,
    heading: vis(document.querySelector('#app-view [data-place-title]')),
    beside: [...document.querySelectorAll('.dev-ws-side, #dev-ws-chat')].filter(vis).length,
    boxes: [...document.querySelectorAll('textarea, #dev-kanban-search')].filter(vis).length,
    placeholder: vis(document.querySelector('#dev-workshop .animate-pulse')),
    lit: document.querySelector('#platform-tabs [data-rail-open]')?.dataset.railCommunity || null,
  };
}, path, { polling: 'raf', timeout: 10_000 }).then((h) => h.jsonValue());

for (const viewport of [{ width: 1600, height: 900 }, { width: 390, height: 844 }]) {
  const phone = viewport.width < 768;
  test(`${viewport.width}px: another project's Workshop is its own from the first frame, by a link, by the sidebar's press and by Back`, { timeout: 120_000 }, async (t) => {
    await withShell(t, async (browser, base) => {
      const { ctx, page, errors } = await open(browser, viewport);
      // The viewer's chat with Homeroom bot, which the new chat beside the list is in.
      await page.route(/\/api\/conversations\/homeroom-bot(\?|$)/, (route) => (route.request().method() === 'POST'
        ? route.fulfill({ json: { conversationId: CONVERSATION.id } })
        : route.continue()));
      let release = null;
      let held = null;
      await page.route(/\/api\/apps\/(alpha|beta)[/?]/, async (route) => {
        if (held && route.request().url().includes(`/api/apps/${held.slug}`)) await held.gate;
        await route.continue().catch(() => {});
      });
      const hold = (slug) => { held = { slug, gate: new Promise((resolve) => { release = resolve; }) }; };
      const loaded = (slug) => page.waitForFunction((want) => {
        const vis = (e) => !!e && e.getBoundingClientRect().width > 0;
        return document.querySelector(`#dev-workshop .dev-ws[data-ws-slug="${want}"]`)
          && [...document.querySelectorAll('#app-view [data-ai-line]')].some(vis);
      }, slug, { timeout: 30_000 });
      const own = async (path, at) => {
        const empty = { rows: 0, heading: false, beside: 0, boxes: 0, placeholder: true };
        const { lit, ...first } = await standing(page, path);
        assert.deepEqual(first, empty, `${at}: the first frame at its address`);
        if (!phone && lit) assert.equal(path, `/app/${lit}/workshop`, `${at}: the sidebar's lit project`);
        await page.waitForTimeout(400);
        const { lit: _lit, ...later } = await standing(page, path);
        assert.deepEqual(later, empty, `${at}: and while it is read`);
      };

      // Alpha's Workshop, with a thread open: beside its list, or over it.
      await page.goto(`${base}/?demo=1#${REQUEST.route}`);
      await onWorkshop(page, 'alpha', REQUEST.shows, !phone, 'the request');

      hold('beta');
      await follow(page, '.dev-ws-side .dev-thread-card', '#app/beta/board');
      await own(NEXT, 'a link from a thread');
      release();
      await loaded('beta');
      if (!phone) {
        await page.waitForSelector('#dev-ws-chat h2');
        assert.match(await page.locator('#dev-ws-chat h2').innerText(), /Beta/, 'the new chat beside it is about Beta');
      }

      hold('alpha');
      await page.goBack();
      await own('/app/alpha/workshop', 'Back');
      release();
      await onWorkshop(page, 'alpha', REQUEST.shows, !phone, 'Back, once it is read');

      // The sidebar's press, or the phone's picker: App.navigateToApp marked as a tab's.
      hold('beta');
      await page.evaluate(() => {
        window.AppView._landOnTab('beta', 'all');
        window.App._tabPress = true;
        try { window.App.navigateToApp('beta', 'dev'); } finally { window.App._tabPress = false; }
      });
      await own(NEXT, 'the sidebar');
      release();
      await loaded('beta');

      // Left for Home while the next project is read, and back to the first:
      // the chat beside its list is there, about that project.
      if (!phone) {
        hold('alpha');
        await page.evaluate(() => { window.AppView._landOnTab('alpha', 'all'); window.App.navigateToApp('alpha', 'dev'); });
        await own('/app/alpha/workshop', 'the first project again');
        await page.evaluate(() => { window.App.navigateHome(); });
        await page.waitForTimeout(600);
        release();
        await page.evaluate(() => { window.AppView._landOnTab('beta', 'all'); window.App.navigateToApp('beta', 'dev'); });
        await loaded('beta');
        await page.waitForSelector('#dev-ws-chat h2', { timeout: 10_000 });
        assert.match(await page.locator('#dev-ws-chat h2').innerText(), /Beta/, 'never an empty column');
      }
      assert.deepEqual(errors, [], 'nothing throws');
      await ctx.close();
    });
  });
}

// ── From All workshop threads to an app ──────────────────────────────────
//
// 27 Dec 2026. A project's Workshop left for another screen stays mounted,
// hidden, and was taken down before the next page showed only where that was
// a Workshop too. Opening an app showed it again, under the app's name, until
// the app's record was read. On a computer it also brought its chat column up
// beside All workshop threads', which did not know its chat yet: each opened
// its own new chat over the other's until React stopped them, and All workshop
// threads was an empty page from then on. Both answers are held here, so the
// page stands where a slow connection leaves it.
for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  const phone = viewport.width < 768;
  test(`${viewport.width}px: an app opened from All workshop threads shows nothing of the last project, and All workshop threads is there afterwards`, { timeout: 120_000 }, async (t) => {
    await withShell(t, async (browser, base) => {
      const { ctx, page, errors } = await open(browser, viewport);
      const said = [];
      page.on('console', (m) => { if (m.type() === 'error' && /#185|Maximum update depth/.test(m.text())) said.push(m.text().slice(0, 200)); });
      // Which chat is the viewer's with Homeroom bot, and the app's own reads: answered, or held.
      const gates = { chat: null, app: null };
      const hold = (what) => { let release; gates[what] = new Promise((resolve) => { release = resolve; }); return () => { gates[what] = null; release(); }; };
      await page.route(/\/api\/conversations\/homeroom-bot(\?|$)/, async (route) => {
        if (route.request().method() !== 'POST') { await route.continue(); return; }
        if (gates.chat) await gates.chat;
        await route.fulfill({ json: { conversationId: CONVERSATION.id } }).catch(() => {});
      });
      await page.route(/\/api\/apps\/beta[/?]/, async (route) => { if (gates.app) await gates.app; await route.continue().catch(() => {}); });
      const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
      const screen = (id) => page.waitForFunction((want) => {
        const el = document.getElementById(want);
        return !!el && !el.classList.contains('hidden') && el.getBoundingClientRect().height > 0;
      }, id, { timeout: 15_000 });
      const crashed = () => page.evaluate(() => (window.UsernodeReact?.islandErrors || []).map((e) => `${e.island}: ${e.message}`));
      const workshop = async (slug) => {
        await page.waitForFunction((want) => {
          const el = document.querySelector(`#dev-workshop .dev-ws[data-ws-slug="${want}"]`);
          return !!el && el.getBoundingClientRect().height > 0;
        }, slug, { timeout: 30_000 });
        if (phone) return;
        await page.waitForSelector(`#dev-ws-chat [data-bot-new-thread-project="${slug}"]`, { timeout: 15_000 });
      };
      // All workshop threads as it stands: the page itself, New chat in it, and on a computer the one column.
      const allThreads = async (at) => {
        await screen('ai-screen');
        assert.equal(await page.locator('#ai-screen [data-ai-new-chat]').first().isVisible(), true, `${at}: New chat is on the page`);
        if (!phone) {
          await page.waitForSelector('#dev-ws-chat [data-bot-new-thread-pane]', { timeout: 10_000 });
          assert.equal(await page.locator('#dev-ws-chat').count(), 1, `${at}: one chat column`);
        }
        assert.deepEqual(await crashed(), [], `${at}: no part of the page has failed`);
      };

      // Alpha's Workshop, whose chat is known; All workshop threads, whose is not yet; then an app.
      await page.goto(`${base}/?demo=1#app/alpha/board`);
      await workshop('alpha');
      let answerChat = hold('chat');
      let readApp = hold('app');
      await go('#workshop');
      await allThreads('All workshop threads, its chat not known yet');
      await go('#app/beta');
      const first = await standing(page, '/app/beta');
      const bare = { rows: 0, heading: false, beside: 0, boxes: 0 };
      const facts = ({ rows, heading, beside, boxes }) => ({ rows, heading, beside, boxes });
      await screen('app-view');
      assert.equal(first.rows, 0, 'no row of the last project in the first frame at the app\'s address');
      for (const ms of [100, 400, 800]) {
        await page.waitForTimeout(ms);
        assert.deepEqual(facts(await standing(page, '/app/beta')), bare, `${ms} ms on, the app still being read: nothing of the last project`);
      }
      assert.deepEqual(await crashed(), [], 'opening the app fails no part of the page');
      readApp();
      await page.waitForTimeout(600);
      await go('#workshop');
      await allThreads('All workshop threads after the app');
      answerChat();
      if (!phone) await page.waitForFunction(() => !document.querySelector('#dev-ws-chat [data-bot-new-thread-waiting]'), null, { timeout: 10_000 });
      await allThreads('once its chat is known');

      // The other way round, cold: All workshop threads first, its chat not
      // known, then a project's Workshop, whose new chat is that project's own.
      const other = await open(browser, viewport);
      await other.page.route(/\/api\/conversations\/homeroom-bot(\?|$)/, async (route) => {
        if (route.request().method() !== 'POST') { await route.continue(); return; }
        if (gates.chat) await gates.chat;
        await route.fulfill({ json: { conversationId: CONVERSATION.id } }).catch(() => {});
      });
      answerChat = hold('chat');
      await other.page.goto(`${base}/?demo=1#workshop`);
      if (!phone) await other.page.waitForSelector('#dev-ws-chat [data-bot-new-thread-waiting]', { timeout: 30_000 });
      await other.page.evaluate(() => { location.hash = '#app/beta/board'; });
      if (!phone) {
        const own = other.page.locator('#dev-ws-chat [data-bot-new-thread-project="beta"]');
        await own.waitFor({ timeout: 30_000 });
        answerChat();
        await other.page.waitForFunction(() => !document.querySelector('#dev-ws-chat [data-bot-new-thread-waiting]'), null, { timeout: 10_000 });
        assert.equal(await own.count(), 1, 'the new chat is still about the Workshop\'s project once the chat is known');
      } else answerChat();
      assert.deepEqual(await other.page.evaluate(() => (window.UsernodeReact?.islandErrors || []).length), 0, 'nor this way round');

      assert.deepEqual(said, [], 'React stops no loop');
      assert.deepEqual([...errors, ...other.errors], [], 'nothing throws');
      await ctx.close();
      await other.ctx.close();
    });
  });
}
