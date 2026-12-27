'use strict';

// ALL WORKSHOP THREADS' COLUMN DRAWS ITS ITEM ITSELF (12 Dec 2026; one thread
// host, in Chromium: stage 4a drew it behind a flag, 4b made it the default
// and compared it with the framed page style for style, 5 retired the framed
// page).
//
// The column framed a second copy of the platform for every page it showed
// (`/?panel=1#<route>`). It draws a request's, a change's or a decision's
// page itself, in the shared thread host
// (frontend/src/features/side-panel/column-thread.tsx), and since stage 5
// nothing frames one: not the old `?thread-host=framed` switch, not a
// framed conversation's link (tests/side-panel.test.js). This opens each
// item the recorded answers hold (tests/lib/fixture-shell.js) beside the
// list, with and without that old switch, and reads where it is drawn.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell; npm test builds it).
//
// Run with: node --test tests/side-panel-native-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { answer, launch, push, server, shellBuilt, until } = require('./lib/fixture-shell');

const ITEMS = [
  { name: 'a request', route: 'app/alpha/dev/issues/900003', shows: /Topic cards overflow/ },
  { name: 'a change, by its id', route: 'app/alpha/dev/proposals/9000043', shows: /Imported-preview test/ },
  { name: 'a change, by its pull request number', route: 'app/alpha/dev/changes/900143', shows: /Imported-preview test/ },
];

/**
 * Waits until `sel` is drawn and the page change that brought it is over.
 *
 * While one page gives way to another (the kit's transition, about 250 ms) the
 * browser answers every "what is on top here" with the document itself. The
 * checks below waited a fixed 300 ms for that to pass, counted from when the
 * column had its page: on a fast machine a transition that began later was
 * still running, and the conversation was "covered by html" (27 Dec 2026).
 *
 * And nothing on `sel`, or around it, is see-through or still fading. A
 * conversation's frame is transparent until its page has opened (app.css,
 * `.side-panel-frame`), which "on top" does not tell. A frame that never
 * becomes ready, or a transition that never ends, times out here.
 */
function drawn(page, sel) {
  return page.waitForFunction((q) => {
    const el = document.querySelector(q);
    if (!el || document.activeViewTransition) return false;
    if (el.id === 'side-panel-frame' && !el.classList.contains('side-panel-frame-ready')) return false;
    for (let e = el; e; e = e.parentElement) {
      const fading = e.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(a.effect.getComputedTiming().endTime));
      if (fading || getComputedStyle(e).opacity !== '1') return false;
    }
    return true;
  }, sel, { polling: 'raf', timeout: 30_000 });
}

/** Open `route` in the column beside All workshop threads and say where it is drawn. */
async function columnPage(browser, base, query, item) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${base}/?demo=1${query}#workshop`);
    await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/issues/1'), null, { timeout: 30_000 });
    assert.equal(await page.evaluate((r) => window.UsernodeReact.sidePanel.take(r), item.route), true, `the column takes ${item.name}`);
    const sel = '#platform-side-panel .side-panel-thread > #dev-topic-thread';
    await page.waitForFunction(([s, re]) => new RegExp(re).test(document.querySelector(s)?.innerText || ''), [sel, item.shows.source], { timeout: 30_000 });
    // Its reads settle: replies, the head's reads, the rail.
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({
      frame: !!document.querySelector('#side-panel-frame'),
      native: !!document.querySelector('#platform-side-panel .side-panel-thread > #dev-topic-thread'),
      card: !!document.querySelector('#platform-side-panel .dev-thread-card'),
    }));
    return { state, errors };
  } finally {
    await ctx.close();
  }
}

test('the column draws each item itself, and nothing frames one, the old switch included', { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(new Map(), sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    for (const item of ITEMS) {
      for (const query of ['', '&thread-host=framed']) {
        const { state, errors } = await columnPage(browser, base, query, item);
        assert.deepEqual(state, { frame: false, native: true, card: true }, `${item.name}${query ? ' (?thread-host=framed)' : ''}: in the column itself`);
        assert.deepEqual(errors, [], `${item.name}: nothing throws`);
      }
    }
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('a request drawn in the column stays current, with no project loaded in AppView', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const overrides = new Map();
  const sockets = [];
  const log = [];
  const { srv, wss } = server(overrides, sockets, log);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/?demo=1#workshop`);
    await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/issues/1'), null, { timeout: 30_000 });
    await page.evaluate(() => window.UsernodeReact.sidePanel.take('app/alpha/dev/issues/900003'));
    const SEL = '#platform-side-panel #dev-topic-thread';
    await page.waitForFunction((sel) => /Topic cards overflow/.test(document.querySelector(sel)?.innerText || ''), SEL, { timeout: 30_000 });
    const held = await page.evaluate(() => ({ app: window.AppView.appData && window.AppView.appData.slug, thread: window.AppView._topicApp().slug }));
    assert.deepEqual(held, { app: null, thread: 'alpha' }, 'AppView holds no project; the thread holds its own');
    await until(() => sockets.some((s) => s.name === '/ws/events' && s.ws.readyState === 1), 'the events socket opens');
    await until(() => sockets.some((s) => s.name === '/ws/chat/alpha' && s.ws.readyState === 1), 'alpha\'s chat socket opens');

    // A reply on its own project's chat socket.
    push(sockets, '/ws/chat/alpha', {
      type: 'chat', id: 9999002, user_id: 42, username: 'someone', msg_type: 'message', app_id: 1,
      content: 'A reply in the column itself', thread: { type: 'issue', ref: 900003 },
      created_at: new Date().toISOString(), reactions: [],
    });
    await page.waitForFunction((sel) => /A reply in the column itself/.test(document.querySelector(sel)?.innerText || ''), SEL, { timeout: 15_000 });

    // Edited: its row is read again from its own project, and the page shows it.
    const key = '/api/apps/alpha/github-issues/900003';
    const issue = answer(key, new Map());
    overrides.set(key, { ...issue, issue: { ...issue.issue, title: 'Topic cards fit on narrow phones now' } });
    push(sockets, '/ws/events', { type: 'issue_update', appSlug: 'alpha', issueNumber: 900003 });
    await page.waitForFunction((sel) => /fit on narrow phones now/.test(document.querySelector(sel)?.innerText || ''), SEL, { timeout: 15_000 });

    // Its × closes the column, and the thread goes with it.
    await page.click(`${SEL} [data-thread-exit="close"]`);
    await page.waitForFunction(() => !document.querySelector('#platform-side-panel #dev-topic-thread'), null, { timeout: 10_000 });
    assert.deepEqual(await page.evaluate(() => ({ topic: window.AppView._devTopic, open: window.UsernodeReact.sidePanel.isOpen() })), { topic: null, open: false });
    assert.deepEqual(errors, [], 'nothing on the page throws');
    await ctx.close();
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

// A LINK TO AN ITEM IN A FRAMED CONVERSATION (stage 5) is followed to the
// item's own address since 12 Dec 2026, its project's Workshop, and Back
// returns to the conversation beside the list: tests/thread-links-browser.test.js.

// AN ITEM THE COLUMN CANNOT OPEN (stage 5): a change by a number no change
// has. The column says so in the page's place, with the way back to the
// list, and nothing is left empty elsewhere.
test('a change the column cannot open says so in the column, and its way back leaves the list', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(new Map(), sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/?demo=1#workshop`);
    await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/changes/1'), null, { timeout: 30_000 });
    const before = await page.evaluate(() => location.pathname + location.hash);
    // The recorded answers know no change #424242: its page answers {}.
    assert.equal(await page.evaluate(() => window.UsernodeReact.sidePanel.take('app/alpha/dev/changes/424242')), true);
    const FAILED = '#platform-side-panel .side-panel-thread-failed[data-thread-failed="gone"]';
    await page.waitForSelector(FAILED, { timeout: 30_000 });
    const shown = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      const panel = document.querySelector('#platform-side-panel').getBoundingClientRect();
      return { text: el.innerText, inside: r.left >= panel.left - 1 && r.right <= panel.right + 1, frame: !!document.querySelector('#side-panel-frame'), where: location.pathname + location.hash };
    }, FAILED);
    assert.match(shown.text, /Couldn.t open this thread/);
    assert.match(shown.text, /may have been removed, or it.s in a project you can.t see/);
    assert.match(shown.text, /Back to All workshop threads/);
    assert.equal(shown.inside, true, 'in the column');
    assert.equal(shown.frame, false, 'nothing framed');
    assert.equal(shown.where, before, 'still on All workshop threads: not sent to an empty Workshop');
    await page.click(`${FAILED} [data-thread-failed-back]`);
    await page.waitForFunction(() => !window.UsernodeReact.sidePanel.isOpen() && !document.querySelector('.side-panel-thread-failed'), null, { timeout: 10_000 });
    assert.equal(await page.evaluate(() => location.pathname + location.hash), before, 'the list, with nothing beside it');
    assert.doesNotMatch(await page.evaluate(() => location.search), /[?&]side=/);
    assert.deepEqual(errors, [], 'nothing on the page throws');
    await ctx.close();
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

// THE COLUMN'S STAND-IN GIVES WAY TO THE SIDE PANEL (12 Dec 2026). A
// returning browser's cold load paints All workshop threads before it
// hydrates, the chat's column held by a stand-in (App._drawBootColumn,
// features/ai/boot-standin.ts), which went only when the chat's own column
// came. With a request, a change or a decision in the column that never
// happens (the side panel holds its place), so the stand-in stayed drawn
// over it: a blank column over the page, its loading, and the message that
// it could not be opened (Homeroom's shots of this proposal, blank on both
// sides). Each case here is that cold load, and reads what is on top at the
// thing's own centre.
test('a returning browser\'s cold load shows the column\'s message, its loading and its page, not the boot stand-in', { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(new Map(), sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  /** A browser that has been here: its session saved against the scope cookie (App.saveSessionSnapshot). */
  const returning = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await ctx.addCookies([{ name: 'usernode_api_scope', value: 'ab'.repeat(32), url: base }]);
    await ctx.addInitScript(() => {
      window.__standinSeen = false;
      const look = () => { if (document.querySelector('body > [data-boot-standin]')) window.__standinSeen = true; else if (!window.__standinSeen) setTimeout(look, 5); };
      look();
    });
    const page = await ctx.newPage();
    await page.goto(`${base}/?demo=1#workshop`);
    await page.waitForFunction(() => { try { return !!localStorage.getItem('usernode.session.v1'); } catch { return false; } }, null, { timeout: 30_000 });
    await page.goto('about:blank');
    return { ctx, page };
  };
  /** Whether `sel` is on screen and on top at its own centre, or what covers it. */
  const onTop = (page, sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return 'off screen';
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 120));
    if (at && el.contains(at)) return 'on top';
    return `covered by ${at ? `${at.tagName.toLowerCase()}.${[...at.classList].join('.')}${at.closest('[data-boot-standin]') ? ' (the boot stand-in)' : ''}` : 'nothing'}`;
  }, sel);
  const CASES = [
    { name: 'a change nobody has', address: '#workshop/change/alpha/424242', sel: '#platform-side-panel .side-panel-thread-failed[data-thread-failed="gone"] [role="alert"]' },
    {
      name: 'no connection to its project',
      address: '#workshop/change/alpha/900143',
      route: [(url) => url.pathname === '/api/apps/alpha' && url.searchParams.get('manifest') === 'summary', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' })],
      sel: '#platform-side-panel .side-panel-thread-failed[data-thread-failed="offline"] [role="alert"]',
    },
    {
      name: 'a change that reads slowly',
      address: '#workshop/change/alpha/900143',
      route: [(url) => url.pathname === '/api/apps/alpha/changes/900143/page', async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); }],
      waiting: '#platform-side-panel',
      sel: '#platform-side-panel #dev-topic-thread .dev-thread-card',
    },
    { name: 'a change that reads', address: '#workshop/change/alpha/900143', sel: '#platform-side-panel #dev-topic-thread .dev-thread-card' },
  ];
  try {
    for (const c of CASES) {
      const { ctx, page } = await returning();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      if (c.route) await page.route(...c.route);
      await page.goto(`${base}/?demo=1${c.address}`);
      if (c.waiting) {
        // While it reads: the column's own loading, not the stand-in over it.
        await page.waitForFunction(() => !!document.querySelector('#platform-side-panel:not(.hidden)'), null, { timeout: 30_000 });
        await drawn(page, c.waiting);
        assert.equal(await page.evaluate(() => !!document.querySelector('#platform-side-panel .dev-thread-card')), false, `${c.name}: still reading`);
        assert.equal(await onTop(page, c.waiting), 'on top', `${c.name}: the column, while it reads`);
      }
      await drawn(page, c.sel);
      assert.equal(await page.evaluate(() => window.__standinSeen), true, `${c.name}: the cold load drew the stand-in (the case is real)`);
      assert.equal(await onTop(page, c.sel), 'on top', `${c.name}: on screen, on top`);
      assert.equal(await page.evaluate(() => document.querySelectorAll('body > [data-boot-standin]').length), 0, `${c.name}: the stand-in went`);
      assert.deepEqual(errors, [], `${c.name}: nothing throws`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

// A RELOAD KEEPS WHAT STANDS BESIDE THE LIST (12 Dec 2026). The column's
// address is `side=<route>` on All workshop threads' own (`#workshop`,
// features/side-panel/controller.ts writeAddress), and a reload or the link
// opened in a new tab reopens it (restoreFromAddress). From #7624 (10 Dec)
// the router's bare `#workshop` closed the column on that first route too,
// taking `side=` away before the column read it: the request, the change or
// the conversation was gone after a reload, on a laptop and on a phone
// (public/js/app.js, the `workshop` route). This opens each in the column
// (a phone's takes no conversation), reloads, and opens the same address in
// a fresh tab; then takes the router's own way to the bare tab, which still
// closes it.
test('a reload, or the address in a new tab, keeps the request, the change or the conversation beside the list', { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(new Map(), sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const PAGES = [
    { name: 'a request', route: 'app/alpha/dev/issues/900003', shows: 'Topic cards overflow' },
    { name: 'a change', route: 'app/alpha/dev/proposals/9000043', shows: 'Imported-preview test' },
    { name: 'a conversation', route: 'messages/4242', framed: true },
  ];
  /** What the column shows: the page it draws, or the conversation it frames. */
  const shown = (page) => page.evaluate(() => {
    const host = document.querySelector('#platform-side-panel #dev-topic-thread');
    const frame = document.querySelector('#side-panel-frame');
    return {
      open: !!window.UsernodeReact?.sidePanel?.isOpen?.(),
      text: host ? host.innerText || '' : '',
      frame: frame ? frame.getAttribute('src') || '' : '',
      side: new URLSearchParams(location.search).get('side'),
      hash: location.hash,
    };
  });
  /** A browser that has been here: the scope cookie its saved session is kept against (App.saveSessionSnapshot). */
  const returning = async (ctx) => {
    await ctx.addCookies([{ name: 'usernode_api_scope', value: 'ab'.repeat(32), url: base }]);
    await ctx.addInitScript(() => {
      window.__standinSeen = false;
      const look = () => { if (document.querySelector('body > [data-boot-standin]')) window.__standinSeen = true; else if (!window.__standinSeen) setTimeout(look, 5); };
      look();
    });
  };
  /** Whether `sel` is on screen and on top at its own centre, or what covers it. */
  const onTop = (page, sel) => page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el) return 'missing';
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return 'off screen';
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 120));
    if (at && (el === at || el.contains(at))) return 'on top';
    return `covered by ${at ? `${at.tagName.toLowerCase()}.${[...at.classList].join('.')}${at.closest('[data-boot-standin]') ? ' (the boot stand-in)' : ''}` : 'nothing'}`;
  }, sel);
  const waitShown = (page, p) => (p.framed
    ? page.waitForFunction(() => /[?&]panel=1#messages\//.test(document.querySelector('#side-panel-frame')?.getAttribute('src') || '') && window.UsernodeReact?.sidePanel?.isOpen?.(), null, { timeout: 30_000 })
    : page.waitForFunction((text) => (document.querySelector('#platform-side-panel #dev-topic-thread')?.innerText || '').includes(text), p.shows, { timeout: 30_000 }));
  try {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844, phone: true }]) {
      for (const p of PAGES) {
        // A phone's column takes no conversation: it opens in Messages.
        if (p.framed && viewport.phone) continue;
        const at = `${p.name} at ${viewport.width}px`;
        const sel = p.framed ? '#side-panel-frame' : '#platform-side-panel #dev-topic-thread .dev-thread-card';
        const options = { viewport: { width: viewport.width, height: viewport.height }, serviceWorkers: 'block', ...(viewport.phone ? { isMobile: true, hasTouch: true } : {}) };
        const ctx = await browser.newContext(options);
        await returning(ctx);
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${base}/?demo=1#workshop`);
        await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/issues/1'), null, { timeout: 30_000 });
        await page.waitForFunction(() => { try { return !!localStorage.getItem('usernode.session.v1'); } catch { return false; } }, null, { timeout: 30_000 });
        assert.equal(await page.evaluate((r) => window.UsernodeReact.sidePanel.take(r), p.route), true, `${at}: the column takes it`);
        await waitShown(page, p);
        const address = page.url();
        assert.match(address, /[?&]side=/, `${at}: the address names it`);
        // On a laptop the address is the tab's own, `side=` alone naming the
        // page; on a phone a request or a change also has its `#workshop/…`.
        if (!viewport.phone) assert.equal(new URL(address).hash, '#workshop', `${at}: on the tab's own address`);

        // A reload: the same thing beside the list, the address kept, and on
        // screen, not under the boot step's stand-in for the chat's column.
        await page.reload();
        await waitShown(page, p);
        let s = await shown(page);
        assert.equal(s.open, true, `${at}: open after a reload`);
        await drawn(page, sel);
        assert.equal(await onTop(page, sel), 'on top', `${at}: on screen after a reload`);
        if (!viewport.phone) assert.equal(await page.evaluate(() => window.__standinSeen), true, `${at}: the reload drew the stand-in (a returning browser's first paint)`);
        // (The recorded answers hold no conversation, so the framed page names
        // `messages/0` once it has looked: a conversation is kept as one.)
        if (p.framed) assert.match(s.side || '', /^messages\//, `${at}: the address kept after a reload`);
        else assert.equal(s.side, new URL(address).searchParams.get('side'), `${at}: the address kept after a reload`);

        // The router's own way to the bare tab (the tab pressed): it closes, as before.
        await page.evaluate(() => { location.hash = '#workshop/progress'; });
        await page.waitForFunction(() => location.hash === '#workshop/progress', null, { timeout: 10_000 });
        await page.evaluate(() => { location.hash = '#workshop'; });
        await page.waitForFunction(() => !window.UsernodeReact.sidePanel.isOpen() && !new URLSearchParams(location.search).get('side'), null, { timeout: 15_000 });
        assert.deepEqual(errors, [], `${at}: nothing throws`);
        await ctx.close();

        // The address opened in a new tab.
        const fresh = await browser.newContext(options);
        await returning(fresh);
        const tab = await fresh.newPage();
        const tabErrors = [];
        tab.on('pageerror', (e) => tabErrors.push(e.message));
        await tab.goto(address);
        await waitShown(tab, p);
        s = await shown(tab);
        assert.equal(s.open, true, `${at}: open in a new tab`);
        await drawn(tab, sel);
        assert.equal(await onTop(tab, sel), 'on top', `${at}: on screen in a new tab`);
        if (!p.framed) assert.ok(s.text.includes(p.shows), `${at}: the same page in a new tab`);
        assert.deepEqual(tabErrors, [], `${at}: nothing throws in the new tab`);
        await fresh.close();
      }
    }
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

// ── The loading placeholder (26 Dec 2026, features/page-placeholder/) ──
//
// A link to a thread painted Home's placeholder, then a blank page, then the
// Workshop or a blank sheet, and the thread last; a tapped row opened a blank
// sheet. Read here on every frame of a real load: what stands where the page
// will be.

/** Records, in the page, each thing drawn in turn: a frame at a time, from the first with its shapes and its sidebar parsed. */
function watchFrames() {
  window.__seen = [];
  const drawn = (sel) => [...document.querySelectorAll(sel)].some((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  const look = () => {
    if (document.getElementById('platform-tabs')) {
      const now = drawn('#dev-topic-thread .dev-request-bar .messages-thread-name') ? 'the thread'
        : drawn('#page-placeholder .page-ph-thread, .thread-host-loading .page-ph-thread') ? 'its placeholder'
          : drawn('#home-screen') ? 'Home' : drawn('#dev-app-unavailable') ? 'could not be loaded' : 'nothing';
      if (window.__seen[window.__seen.length - 1] !== now) window.__seen.push(now);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** Communities had three pinned cards and one joined here last. */
function keptCards() {
  try { localStorage.setItem('usernode.first-paint.v1', JSON.stringify({ sizes: {}, communities: { scope: 'ab'.repeat(32), pinned: 3, joined: 1 } })); } catch { /* about:blank */ }
}

async function linkShell(run) {
  const { browser, skip } = await launch();
  if (skip) return skip;
  const sockets = [];
  const log = [];
  const { srv, wss } = server(new Map(), sockets, log);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  // A browser that has been here: its session saved against the scope cookie.
  const open = async (width, height) => {
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    await ctx.addCookies([{ name: 'usernode_api_scope', value: 'ab'.repeat(32), url: base }]);
    const page = await ctx.newPage();
    await page.goto(`${base}/?demo=1`);
    await page.waitForFunction(() => { try { return !!localStorage.getItem('usernode.session.v1'); } catch { return false; } }, null, { timeout: 30_000 });
    await page.goto('about:blank');
    await page.addInitScript(watchFrames);
    return { ctx, page };
  };
  try { await run({ base, open, log }); } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
  return null;
}

test('a link to a thread draws the thread\'s placeholder from the first paint until the thread is in', { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    for (const [width, height, route] of [
      [390, 844, 'changes/900143'], [390, 844, 'issues/900003'],
      [767, 800, 'changes/900143'], [768, 800, 'changes/900143'], [1280, 800, 'changes/900143'],
    ]) {
      const at = `${route} at ${width}px`;
      const { ctx, page } = await open(width, height);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/app/alpha/dev/${route}?demo=1`);
      await page.waitForFunction(() => window.__seen.includes('the thread'), null, { timeout: 30_000 });
      await page.waitForTimeout(300);
      assert.deepEqual(await page.evaluate(() => window.__seen), ['its placeholder', 'the thread'], `${at}: no other page and no blank step on the way`);
      assert.deepEqual(await page.evaluate(() => [document.documentElement.getAttribute('data-page-placeholder'), !!document.querySelector('.thread-host-loading')]),
        [null, false], `${at}: and nothing of it left`);
      assert.deepEqual(errors, [], `${at}: nothing throws`);
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('a link asks for what its page waits for beside the project, not after it, and the bar works meanwhile', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open, log }) => {
    for (const [route, up, first] of [
      // The change's page draws from this one read (#6827). An item's address
      // leaves the route before that is looked at, since #7714.
      ['dev/changes/900143', 'thread', '/api/apps/alpha/changes/900143/page'],
      // The Hub and the Workshop hold their placeholder for this one
      // (community-card.tsx communityPending).
      ['workshop', 'workshop', '/api/apps/alpha/community'],
    ]) {
      const { ctx, page } = await open(390, 844);
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route((url) => url.pathname === '/api/apps/alpha', async (r) => { await held; await r.continue(); });
      log.length = 0;
      await page.goto(`${base}/app/alpha/${route}?demo=1`);
      const asked = (path) => log.filter((p) => p.split('?')[0] === path).length;
      await until(() => asked(first), `${route}: asked for while the project's record is still out`, 10_000);
      assert.equal(asked('/api/apps/alpha'), 0);
      // Notifications, whose closed sheet is not drawn under a placeholder, opens.
      const sheet = () => page.evaluate(() => {
        const el = document.getElementById('notifications-sheet');
        return { up: document.documentElement.getAttribute('data-page-placeholder'), open: el.hasAttribute('data-open'), drawn: [...el.children].some((c) => c.checkVisibility({ visibilityProperty: true })) };
      });
      assert.deepEqual(await sheet(), { up, open: false, drawn: false });
      await page.click('#notifications-btn');
      await page.waitForFunction(() => document.getElementById('notifications-sheet').hasAttribute('data-open'), null, { timeout: 10_000 });
      assert.deepEqual(await sheet(), { up, open: true, drawn: true });
      await page.keyboard.press('Escape');
      release();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder'), null, { timeout: 30_000 });
      assert.equal(asked(first), 1, `${route}: the page shares that read`);
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('every link\'s first paint is the page it opens, before any script of the shell has run', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    const blocks = (n) => Array.from({ length: n }, (_, i) => `#page-placeholder .page-ph-cards > i:nth-child(${i + 1})`);
    for (const [width, height] of [[390, 844], [768, 800], [1280, 800]]) {
      const { ctx, page } = await open(width, height);
      await page.addInitScript(keptCards);
      // Held, never answered: what is on screen is the document's own.
      await page.route((url) => /^\/(?:js|shell\/assets)\//.test(url.pathname), () => {});
      for (const [address, shown, hidden = []] of [
        ['/app/alpha/dev/hub', ['#page-placeholder .page-ph-hub .apb']],
        ['/app/alpha/workshop', ['#page-placeholder .page-ph-list'], ['#page-placeholder .page-ph-thread']],
        ['/app/alpha', ['#page-placeholder .page-ph-app .app-launch-cover-icon']],
        // On a phone, and at 768px, Messages is one column.
        ['/?demo=1#messages', ['#messages-screen .messages-list-pane'], width < 784 ? ['#messages-screen .messages-new-pane'] : []],
        ['/?demo=1#settings', ['#settings-screen .page-ph-settings > i']],
        ['/app/alpha/dev/c/onboarding', ['#page-placeholder .page-ph-topic-sheet'], ['#page-placeholder .page-ph-topic-figs']],
        ['/?demo=1#communities', ['#communities-overview-section .all-card', '#communities-pinned-section .cm-card-held:nth-child(3)', '#communities-joined-section .cm-card-held'],
          ['#communities-pinned-section .cm-card-held:nth-child(4)', '#communities-joined-section .cm-card-held:nth-child(2)']],
        // One of Settings' pages: from 1024px that is Settings, with its heading and its list.
        ['/?demo=1#settings/contact-privacy', ['#settings-screen .page-ph-settings > i', ...(width < 1024 ? [] : ['#settings-screen .settings-frame-title'])], width < 1024 ? ['#settings-screen .settings-frame-title'] : []],
        ['/?demo=1#profile', ['#profile-screen', ...blocks(3)]],
        ['/?demo=1#leaderboard', ['#leaderboard-screen', ...blocks(2)], ['#standings-tabs', '#page-placeholder .page-ph-cards > i:nth-child(3)']],
        ['/?demo=1#leaderboard/topochain', ['#page-placeholder .page-ph-cards > i:nth-child(3)'], ['#page-placeholder .page-ph-cards > i:nth-child(2)']],
        ['/app/alpha/workshop?ws=charter', blocks(2)],
        // Its settings are under the Hub's banner, and that is all of them that is known.
        ['/app/alpha/workshop?ws=settings', ['#page-placeholder .page-ph-hub .apb'], ['#page-placeholder .page-ph-hub-below']],
        // What a change does has a card of its own beside it from 1280px.
        ['/?demo=1#needs', ['#workshop-screen', ...blocks(width < 1280 ? 1 : 2)], width < 1280 ? ['#page-placeholder .page-ph-cards > i:nth-child(2)'] : []],
        ['/app/alpha/workshop?ws=needs', blocks(1)],
      ]) {
        await page.goto('about:blank');
        await page.goto(base + address, { waitUntil: 'commit' });
        await page.waitForSelector('#platform-tabs', { state: 'attached' });
        const seen = await page.evaluate(([on, off]) => {
          const drawn = (sel) => { const el = document.querySelector(sel); return !!el && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 20; };
          return { missing: on.filter((sel) => !drawn(sel)), extra: ['#home-screen', ...off].filter(drawn) };
        }, [shown, hidden]);
        assert.deepEqual(seen, { missing: [], extra: [] }, `${address} at ${width}px`);
      }
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('You, Challenges, one Settings page and Needs you take their placeholder off as they draw themselves, with nothing faded', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    const { ctx, page } = await open(1280, 800);
    await page.addInitScript(() => {
      // How often the screen that is opening was faded, and what stood in it as its placeholder went.
      window.__faded = 0;
      const start = document.startViewTransition;
      if (start) document.startViewTransition = function (...a) { window.__faded += 1; return start.apply(document, a); };
      new MutationObserver(() => {
        if (window.__at || document.documentElement.hasAttribute('data-page-placeholder')) return;
        window.__at = [...document.querySelectorAll('#profile-identity-card, #profile-root [role="status"], [data-profile-load-error], #standings-tabs > *, #settings-section-content > *, #workshop-screen [data-review-flow], #workshop-screen [data-workshop-pane] > *')].some((el) => el.checkVisibility());
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-page-placeholder'] });
    });
    for (const [address, name] of [['#profile', 'profile'], ['#leaderboard', 'leaderboard'], ['#leaderboard/topochain', 'leaderboard'], ['#settings/contact-privacy', 'settings'], ['#needs', 'needs']]) {
      await page.goto('about:blank');
      await page.goto(`${base}/?demo=1${address}`, { waitUntil: 'commit' });
      await page.waitForFunction((want) => document.documentElement.getAttribute('data-page-placeholder') === want, name, { timeout: 10_000 });
      await page.waitForFunction(() => window.__at !== undefined, null, { timeout: 30_000 });
      await page.waitForTimeout(150);
      assert.deepEqual(await page.evaluate(() => [window.__at, window.__faded]), [true, 0], address);
    }
    await ctx.close();
  });
  if (skip) t.skip(skip);
});

test('a link whose project cannot be read says so, in the placeholder\'s place', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    for (const [why, answerWith] of [
      ['the server not answering for it', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' })],
      ['no connection', (r) => r.abort()],
    ]) {
      const { ctx, page } = await open(390, 844);
      await page.route((url) => url.pathname === '/api/apps/alpha', answerWith);
      await page.goto(`${base}/app/alpha/dev/changes/900143?demo=1`);
      // Shown, not only in the page: a thread's link covers the page under it on a phone.
      await page.waitForFunction(() => window.__seen.includes('could not be loaded'), null, { timeout: 8_000 });
      assert.doesNotMatch((await page.evaluate(() => window.__seen)).join(', '), /Home/, why);
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-page-placeholder')), null, `${why}: the placeholder is off`);
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('a link whose page\'s code never starts keeps no placeholder, and still asks for a fresh copy', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    const APP_JS = (url) => url.pathname === '/js/app.js';
    const throws = (r) => r.fulfill({ contentType: 'text/javascript', body: 'throw new Error("did not start")' });
    const gone = (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: '' });
    await Promise.all([
      ['app.js did not load', APP_JS, (r) => r.abort(), true],
      ['app.js threw as it ran', APP_JS, throws, true],
      ['the bundle threw as it ran', (url) => /^\/shell\/assets\/.*\.js$/.test(url.pathname), throws, false],
      // An old cached document after a release: what it names is not there.
      ['neither is there any more', (url) => APP_JS(url) || /^\/shell\/assets\/.*\.js$/.test(url.pathname), gone, false],
    ].map(async ([why, which, answerWith, recovers]) => {
      const { ctx, page } = await open(390, 844);
      await page.route(which, answerWith);
      let fresh = 0;
      page.on('request', (r) => { if (r.isNavigationRequest() && /[?&]fresh-shell=/.test(r.url())) fresh += 1; });
      const up = () => page.evaluate(() => document.documentElement.getAttribute('data-page-placeholder'));
      await page.goto(`${base}/app/alpha/dev/changes/900143?demo=1`, { waitUntil: 'load' });
      assert.equal(await up(), null, `${why}: off as the script fails, not after its 20 s limit`);
      // lib/boot-recovery.ts, which is in the bundle: 4 s after the load, and once more 1.5 s later.
      if (!recovers) { await ctx.close(); return; }
      await until(() => fresh === 1, `${why}: a fresh copy is asked for`, 20_000);
      await page.waitForFunction(() => /fresh-shell=/.test(performance.getEntriesByType('navigation')[0]?.name || '') && document.readyState === 'complete');
      assert.equal(await up(), null, `${why}: nor on the fresh copy`);
      await ctx.close();
    }));
  });
  if (skip) t.skip(skip);
});

test('a channel, and Homeroom\'s own bare address, opened inside Homeroom show their page\'s shape while the project is read', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    for (const [address, shape, sel] of [
      ['#app/alpha/dev/c/onboarding', 'topic', '#page-placeholder .page-ph-topic-sheet'],
      // It runs no app: the router waited for the record to say so, over an empty page.
      ['#app/alpha', 'hub', '#page-placeholder .page-ph-hub .apb'],
    ]) {
      const { ctx, page } = await open(390, 844);
      await page.goto(`${base}/?demo=1#messages`);
      await page.waitForFunction(() => !!window.UsernodeReact?.nav?.knownApp && !document.documentElement.hasAttribute('data-page-placeholder'), null, { timeout: 30_000 });
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route((url) => url.pathname === '/api/apps/alpha', async (r) => { await held; await r.continue(); });
      await page.evaluate((to) => {
        // The project this device knows as Homeroom's own.
        window.UsernodeReact.nav.knownApp = (slug) => ({ slug, name: 'Homeroom', selfHosted: true });
        location.hash = to;
      }, address);
      await page.waitForFunction((want) => document.documentElement.getAttribute('data-page-placeholder') === want, shape, { timeout: 10_000 });
      assert.equal(await page.evaluate((s) => document.querySelector(s).checkVisibility({ visibilityProperty: true }), sel), true, address);
      release();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder'), null, { timeout: 15_000 });
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('a topic\'s channel drawn before its project has loaded is named in the header at once, with no bar of its own over it', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    const { ctx, page } = await open(1280, 800);
    const link = `${base}/app/alpha/dev/c/onboarding?demo=1`;
    const channel = '#dev-workshop > .dev-ws[data-ws-tab="c:onboarding"]';
    // Once, so that this browser has kept the project's channels.
    await page.goto(link);
    await page.waitForFunction((sel) => !!document.querySelector(sel) && !!document.querySelector('#platform-header .header-place-name'), channel, { timeout: 30_000 });
    await page.goto('about:blank');
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route((url) => /^\/api\/apps\/alpha\/(?!community)/.test(url.pathname), async (r) => { await held; await r.continue().catch(() => {}); });
    await page.goto(link);
    await page.waitForFunction((sel) => !!document.querySelector(sel)?.checkVisibility(), channel, { timeout: 30_000 });
    assert.deepEqual(await page.evaluate((sel) => ({
      bar: document.querySelector(`${sel} > .dev-ws-placebar`).offsetHeight,
      named: document.querySelector('#platform-header .header-place-name')?.textContent ?? null,
    }), channel), { bar: 0, named: '#onboarding' });
    release();
    await ctx.close();
  });
  if (skip) t.skip(skip);
});

test('Communities keeps its cards\' places from the link to the answer, and does not wait for the votes', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    const { ctx, page } = await open(390, 844);
    await page.addInitScript(keptCards);
    const doors = {};
    for (const path of ['/api/me/home-pins', '/api/workshop/counts']) {
      const held = new Promise((resolve) => { doors[path] = resolve; });
      await page.route((url) => url.pathname === path, async (r) => { await held; await r.continue(); });
    }
    await page.goto(`${base}/?demo=1#communities`);
    const cards = (kind) => page.evaluate((c) => [...document.querySelectorAll(`#communities-body ${c}`)].filter((el) => el.checkVisibility()).length, kind);
    // The document's, then the page's own in their place.
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder') && !!document.querySelector('[data-communities-holding]'), null, { timeout: 30_000 });
    assert.deepEqual([await cards('.cm-card-held'), await cards('.cm-grid:not([data-cm-grid="join"]) > .cm-card-skel')], [0, 4]);
    doors['/api/me/home-pins']();
    await page.waitForSelector('#communities-pinned-section a.cm-card', { timeout: 10_000 });
    assert.equal(await cards('.cm-grid:not([data-cm-grid="join"]) > .cm-card-skel'), 0, 'drawn while the votes are still counted');
    doors['/api/workshop/counts']();
    await ctx.close();
  });
  if (skip) t.skip(skip);
});

test('a row opened beside the list shows the thread\'s placeholder at once, with the row\'s title', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    for (const [width, height] of [[390, 844], [1280, 800]]) {
      const { ctx, page } = await open(width, height);
      await page.goto(`${base}/?demo=1#workshop`);
      await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/issues/1'), null, { timeout: 30_000 });
      // Caught as it is put up, not a few frames later: on a busy machine the
      // thread can be there by then.
      const seen = await page.evaluate(() => new Promise((resolve) => {
        const look = () => {
          const el = document.querySelector('#platform-side-panel .thread-host-loading .page-ph-thread-title');
          if (!el || !el.checkVisibility({ visibilityProperty: true })) return;
          watch.disconnect();
          resolve({
            title: el.textContent,
            thread: !!document.querySelector('#platform-side-panel #dev-topic-thread .messages-thread-name'),
            spinner: document.getElementById('side-panel-loading').checkVisibility(),
          });
        };
        const watch = new MutationObserver(look);
        watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
        setTimeout(() => resolve(null), 20_000);
        window.UsernodeReact.sidePanel.take('app/alpha/dev/changes/900143', { label: 'Imported-preview test' });
      }));
      assert.deepEqual(seen, { title: 'Imported-preview test', thread: false, spinner: false }, `at ${width}px: before the thread, and no spinner over it`);
      await page.waitForFunction(() => !!document.querySelector('#platform-side-panel #dev-topic-thread .messages-thread-name')?.textContent, null, { timeout: 30_000 });
      await page.waitForFunction(() => !document.querySelector('.thread-host-loading'), null, { timeout: 5_000 });
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});

test('a link followed in the Workshop shows the thread\'s placeholder while its change is looked up, and the list again when there is none', { timeout: 120_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const skip = await linkShell(async ({ base, open }) => {
    for (const [width, height] of [[390, 844], [1280, 800]]) {
      const { ctx, page } = await open(width, height);
      await page.goto(`${base}/app/alpha/workshop?demo=1`);
      await page.waitForSelector('#dev-workshop .ai-lists', { timeout: 30_000 });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder'));
      let answer;
      const asked = new Promise((resolve) => { answer = resolve; });
      await page.route((url) => url.pathname === '/api/apps/alpha/changes/424242', async (r) => { await asked; await r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }); });
      await page.evaluate(() => { location.hash = '#app/alpha/dev/changes/424242'; });
      const at = `at ${width}px`;
      await page.waitForFunction(() => document.documentElement.getAttribute('data-page-placeholder') === 'panel', null, { timeout: 10_000 });
      // The thread's shape is on top where the thread will be; at computer width the list stays beside it.
      const seen = () => page.evaluate(() => {
        const shape = document.querySelector('#page-placeholder .page-ph-main > .page-ph-thread');
        return { shape: shape.checkVisibility({ visibilityProperty: true }), list: [...document.querySelectorAll('#page-placeholder .page-ph-list, #page-placeholder .page-ph-bar')].some((el) => el.checkVisibility()), real: document.querySelector('#dev-workshop .ai-lists').checkVisibility({ visibilityProperty: true }) };
      });
      assert.deepEqual(await seen(), { shape: true, list: false, real: true }, at);
      answer();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder'), null, { timeout: 10_000 });
      assert.deepEqual(await seen(), { shape: false, list: false, real: true }, `${at}: no such change`);
      await ctx.close();
    }
  });
  if (skip) t.skip(skip);
});
