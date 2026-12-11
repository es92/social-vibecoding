'use strict';

// test:changed: when frontend/src/features/dev-board/list (the tray, its store and the list it is drawn in)

// THE TRAY IS AT THE PANEL'S FOOT AT EVERY LENGTH OF LIST (11 Dec 2026;
// frontend/src/features/dev-board/list/list-tray.tsx, app.css THE TRAY).
//
// The tray (In progress and Done, at the foot of the thread list) shipped
// sticky inside a list that was only as tall as its rows. With Needs you and
// Waiting on someone short or empty the shut bar sat right under the last
// row, halfway up the panel, and the panel under it was empty. Open, it grew
// up from there past the top of the list, under the pinned head, so its own
// heads and the chevron that shuts it were out of sight and Needs you was
// covered. And anyone who had left Done open before the tray existed got it
// open over their list on every visit.
//
// All workshop threads (features/ai/index.tsx AiScreen), the page both lists
// share their renderer with, is bundled with the frontend's own esbuild and
// laid out on public/css/app.css in a frame drawn as the shell draws it: the
// body a column the window's height, the screen the box that scrolls, and on
// a phone the tab bar the screen keeps clear of. Its list is read from
// /api/ai/work: one row in Needs you, or none at all. On a desktop window and
// a phone, with Done left open by a save from before the tray, each must
// draw the shut bar with its foot on the panel's foot; opened, the tray must
// rise from there to no more than half the panel, with its chevron on screen,
// under the head and pressable, and the list's first head still in sight
// above it. Before the fix the bar's foot sat 400px and more above the
// panel's, the old save opened it, and the open tray's chevron was under the
// head.
//
// A THREAD OPEN BESIDE THE LIST DOES NOT OPEN THE TRAY (11 Dec 2026;
// frontend/src/features/dev-board/list/task-cards.tsx). The tray opened by
// itself whenever the thread open beside the list was one of its rows, and
// saved itself open as it did. Every load reopens that thread, so a person
// who shut the tray with a Done or In progress thread open found it open
// again after a reload, their close overwritten. The second test signs in,
// keeps a shut tray in this browser, and loads the page with a Done thread,
// an In progress thread, and New chat beside the list: each must leave the
// tray shut and write nothing on load; the bar still opens it, on the thread's
// row lit in its section, and a tray shut again by the bar stays shut across
// a reload. An address that asks for Done (`?cards=done`) still opens it, and
// still writes nothing. Before the fix the Done and In progress loads drew the
// tray open and wrote it open twice.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/list-tray-dock-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const PAGE = path.join(FRONTEND, 'src/features/ai/index.tsx');
const SIDE_PANEL = path.join(FRONTEND, 'src/features/side-panel/store.js');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));

// Done left open before the tray existed: the save it must not be opened by.
const OLD_SAVE = '{"needs":true,"others":false,"progress":false,"done":true}';

const NOW = Date.now();
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const app = { slug: 'sample-garden', name: 'Sample garden', icon_url: null, icon_emoji: '🌱' };
const row = (threadId, number, title, minutes, extra = {}) => ({
  threadId, number, kind: 'work', title, app, change: null, href: `#app/sample-garden/dev/issues/${number}`,
  group: 'sample-garden', what: 'Pick one', at: ago(minutes), lastAt: ago(minutes), work: { stage: 'review', line: null }, ...extra,
});
const live = Array.from({ length: 6 }, (_, i) => row(9100 + i, 200 + i, `Sample finished thing ${i + 1}`, 2000 + i * 60, { what: 'Live', change: { id: 9100 + i, number: 300 + i } }));
const LISTS = {
  one: { private: [], needs: [row(9001, 21, 'Sample request that needs you', 50)], next: [], waiting: [], live },
  none: { private: [], needs: [], next: [], waiting: [], live },
};

// A desktop window, a phone over its tab bar, and a window so short that half
// the panel is more than the room under the head: there the open tray is
// held under the head by what it measures (list-tray.tsx trayCap), and the
// list above it may be covered, there being no room for it.
const SHAPES = [
  { name: 'desktop', viewport: { width: 1280, height: 800 }, tabs: false },
  { name: 'phone', viewport: { width: 390, height: 844 }, tabs: true },
  { name: 'short window', viewport: { width: 900, height: 340 }, tabs: false, cramped: true },
];

function bundle() {
  const esbuild = require(require.resolve('esbuild', { paths: [FRONTEND] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'list-tray-dock-'));
  const entry = path.join(dir, 'entry.tsx');
  fs.writeFileSync(entry, `
    import { createRoot } from 'react-dom/client';
    import { AiScreen } from ${JSON.stringify(PAGE)};
    import { sidePanelStore } from ${JSON.stringify(SIDE_PANEL)};
    (window as any).mount = (el: Element) => createRoot(el).render(<AiScreen />);
    // A page open beside the list, as the shell's side panel holds it after a reload.
    (window as any).openBeside = (route: string) => sidePanelStore.set({ open: true, route });
  `);
  try {
    const result = esbuild.buildSync({
      entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020',
      jsx: 'automatic', alias: { '@': path.join(FRONTEND, '@') }, nodePaths: [path.join(FRONTEND, 'node_modules')],
      define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
    });
    return result.outputFiles[0].text;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { return { skip: 'Playwright is not installed' }; }
  try { return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) }; } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

// The shell's frame, as the built document draws it with the utilities
// Tailwind compiles there (not loaded here): the body a column the window's
// height that does not scroll, the screen the box that does, and, on a
// phone, the tab bar fixed at the foot, which app.css's `--platform-foot`
// reads to keep the screen's last 56px clear of it.
function pageHtml(tabs) {
  return `<!doctype html><html lang="en" dir="ltr"><head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="/app.css">
    <style>
      html, body { margin: 0; height: 100%; }
      body { display: flex; flex-direction: column; overflow: hidden; }
      .hidden { display: none; }
      .flex-1 { flex: 1 1 0%; }
      .overflow-y-auto { overflow-y: auto; }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
      #platform-tabs { position: fixed; inset-inline: 0; bottom: 0; height: 56px; }
    </style>
    <script src="/bundle.js"></script></head>
    <body data-tabs="${tabs ? '1' : ''}"></body></html>`;
}

// In the page: draw the screen in the body, as the shell does (app.css
// places it as `body > #ai-screen`), add the tab bar beside it on a phone,
// show it as the boot step does, and let it read its list.
const SHOW = async () => {
  const w = window;
  w.mount(document.body);
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (document.body.dataset.tabs) {
    const bar = document.createElement('nav');
    bar.id = 'platform-tabs';
    bar.className = 'platform-tabs';
    document.body.appendChild(bar);
  }
  if (!w.__usernodeVisibility) w.__usernodeVisibility = { visible: Object.create(null), listeners: new Set() };
  const s = w.__usernodeVisibility;
  s.visible['ai-screen'] = true;
  for (const listener of [...s.listeners]) listener();
  document.getElementById('ai-screen').classList.remove('hidden');
  await new Promise((resolve) => setTimeout(resolve, 1200));
};

const MEASURE = () => {
  const box = (el) => (el ? el.getBoundingClientRect() : null);
  const screen = document.getElementById('ai-screen');
  const css = getComputedStyle(screen);
  const outer = box(screen);
  // The panel: what the screen shows, inside its border and its foot's clearance.
  const panel = {
    top: outer.top + parseFloat(css.borderTopWidth),
    foot: outer.bottom - parseFloat(css.borderBottomWidth) - parseFloat(css.paddingBottom),
  };
  const tray = document.querySelector('#ai-board-list .ai-tray');
  const sheet = tray && tray.querySelector('.ai-tray-sheet');
  const toggle = tray && tray.querySelector('[data-ai-tray-toggle]');
  const t = box(toggle);
  const hit = t ? document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2) : null;
  const firstHead = document.querySelector('#ai-board-list .ai-lists > .board-card .board-card-head');
  return {
    panel,
    head: box(document.querySelector('#ai-screen .dev-ws-pane-head'))?.bottom ?? null,
    state: tray ? tray.getAttribute('data-ai-tray') : null,
    sheet: sheet ? { top: box(sheet).top, bottom: box(sheet).bottom } : null,
    toggle: t ? { top: t.top, bottom: t.bottom } : null,
    pressable: !!(hit && toggle && toggle.contains(hit)),
    firstHead: firstHead ? { top: box(firstHead).top, bottom: box(firstHead).bottom } : null,
    saved: localStorage.getItem('aiTabCardsOpen'),
  };
};

test('the tray rests at the foot of the list\'s panel, opens to half of it under the head, and an old save does not open it', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  let lists = LISTS.one;
  let tabs = false;
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(pageHtml(tabs)); return; }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    if (url === '/api/ai/work') { json(200, lists); return; }
    if (url === '/api/workshop/needs-feed') { json(200, { items: [], max: 50 }); return; }
    // Everything else the page reads answers nothing: the list is all this measures.
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const shape of SHAPES) {
      for (const [which, read] of Object.entries(LISTS)) {
        lists = read;
        tabs = shape.tabs;
        const at = `${shape.name}, ${which === 'none' ? 'nothing in Needs you' : 'one row in Needs you'}`;
        const context = await browser.newContext({ viewport: shape.viewport });
        // Written once, before the first visit: the save is the browser's, not the page's.
        await context.addInitScript((saved) => {
          try {
            if (sessionStorage.getItem('old-save')) return;
            sessionStorage.setItem('old-save', '1');
            localStorage.setItem('aiTabCardsOpen', saved);
          } catch { /* none kept */ }
        }, OLD_SAVE);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${base}/`);
        await page.evaluate(SHOW);
        const shut = await page.evaluate(MEASURE);
        assert.deepEqual(errors, [], `${at}: no page errors`);

        assert.equal(shut.state, 'shut', `${at}: Done left open before the tray opens nothing; the tray starts shut`);
        assert.ok(shut.sheet, `${at}: the tray is drawn`);
        const panelH = shut.panel.foot - shut.panel.top;
        assert.ok(Math.abs(shut.sheet.bottom - shut.panel.foot) <= 2,
          `${at}: the shut bar rests on the panel's foot (bar ${Math.round(shut.sheet.bottom)}, foot ${Math.round(shut.panel.foot)})`);
        assert.ok(shut.sheet.bottom - shut.sheet.top <= 50, `${at}: shut, it is one bar`);
        assert.ok(shut.pressable, `${at}: the bar is pressable`);

        await page.click('#ai-board-list [data-ai-tray-toggle]');
        await page.waitForTimeout(400);
        const open = await page.evaluate(MEASURE);
        assert.equal(open.state, 'open', `${at}: the bar opens it`);
        assert.ok(Math.abs(open.sheet.bottom - open.panel.foot) <= 2, `${at}: open, it still stands on the panel's foot`);
        assert.ok(open.sheet.bottom - open.sheet.top <= panelH / 2 + 1,
          `${at}: open, it is at most half the panel (${Math.round(open.sheet.bottom - open.sheet.top)} of ${Math.round(panelH)})`);
        assert.ok(open.sheet.top >= open.head, `${at}: open, it stays under the list's head (top ${Math.round(open.sheet.top)}, head ${Math.round(open.head)})`);
        assert.ok(open.toggle.top >= open.head && open.toggle.bottom <= open.panel.foot,
          `${at}: the chevron that shuts it is on the panel, under the head (${Math.round(open.toggle.top)}–${Math.round(open.toggle.bottom)})`);
        assert.ok(open.pressable, `${at}: and nothing covers it`);
        if (!shape.cramped) {
          assert.ok(open.firstHead && open.firstHead.bottom <= open.sheet.top,
            `${at}: Needs you's head is still in sight above the open tray`);
        }
        assert.match(open.saved || '', /"tray":1/, `${at}: what is done to it now is kept, marked as saved since the tray`);

        // Kept: the next visit finds it as it was left, open.
        await page.reload();
        await page.evaluate(SHOW);
        assert.equal((await page.evaluate(MEASURE)).state, 'open', `${at}: opened since the tray, it is open on the next visit`);
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

// A tray shut by hand, as the store saves it since the tray.
const SHUT_SAVE = '{"needs":true,"others":false,"progress":false,"done":false,"tray":1}';

// One thread under way (In progress) beside the one row of Needs you, and
// the week's finished things (Done).
const BESIDE_LISTS = {
  ...LISTS.one,
  next: [row(9050, 31, 'Sample thing being built', 40, { what: 'Building', work: { stage: 'building', line: null } })],
};

// What is open beside the list on load: a Done thread's page, an In progress
// thread's page, or nothing (New chat). `sheet` is the tray's section its row is in.
const BESIDE = [
  { name: 'a Done thread', route: 'app/sample-garden/dev/issues/200', sheet: 'live', title: 'Sample finished thing 1' },
  { name: 'an In progress thread', route: 'app/sample-garden/dev/issues/31', sheet: 'busy', title: 'Sample thing being built' },
  { name: 'New chat', route: null },
];

// In the page: sign in, open the page beside the list as the shell does on a
// reload, draw the screen and show it, then wait for the lists to be read.
const ARRIVE = async (route) => {
  const w = window;
  w.App = { user: { id: 7, username: 'ada' } };
  if (route) w.openBeside(route);
  w.mount(document.body);
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (!w.__usernodeVisibility) w.__usernodeVisibility = { visible: Object.create(null), listeners: new Set() };
  const s = w.__usernodeVisibility;
  s.visible['ai-screen'] = true;
  for (const listener of [...s.listeners]) listener();
  document.getElementById('ai-screen').classList.remove('hidden');
  const end = Date.now() + 5000;
  while (Date.now() < end && !document.querySelector('#ai-board-list [data-ai-tray-part="done"] [data-ai-tray-count]')) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // The lists are read: give anything that answers them its turn.
  await new Promise((resolve) => setTimeout(resolve, 600));
};

const READ_TRAY = () => {
  const tray = document.querySelector('#ai-board-list .ai-tray');
  return {
    state: tray ? tray.getAttribute('data-ai-tray') : null,
    read: !!document.querySelector('#ai-board-list [data-ai-tray-part="done"] [data-ai-tray-count]'),
    lit: [...document.querySelectorAll('#ai-board-list .ai-tray [data-ai-lit]')].map((el) => ({
      sheet: el.closest('[data-ai-sheet]')?.getAttribute('data-ai-sheet') || null,
      text: el.textContent,
    })),
    saved: localStorage.getItem('aiTabCardsOpen'),
    writes: window.__trayWrites.slice(),
  };
};

test('a thread open beside the list leaves a tray shut by hand shut, and writes nothing on load', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(pageHtml(false)); return; }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    if (url === '/api/ai/work') { json(200, BESIDE_LISTS); return; }
    if (url === '/api/workshop/needs-feed') { json(200, { items: [], max: 50 }); return; }
    // The chat with the bot: known, so what is beside the list is the page's.
    if (req.method === 'POST' && url === '/api/conversations/homeroom-bot') { json(200, { conversationId: 42 }); return; }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const visit = async (address, beside) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript((saved) => {
      try {
        // The person's shut tray, kept before the first visit; after it, what the page saved.
        if (!sessionStorage.getItem('shut-save')) {
          sessionStorage.setItem('shut-save', '1');
          localStorage.setItem('aiTabCardsOpen', saved);
        }
      } catch { /* none kept */ }
      // Every write of the tray's store during this load.
      window.__trayWrites = [];
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'aiTabCardsOpen') window.__trayWrites.push(String(value));
        return setItem.call(this, key, value);
      };
    }, SHUT_SAVE);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}${address}`);
    await page.evaluate(ARRIVE, beside);
    return { context, page, errors };
  };
  try {
    for (const beside of BESIDE) {
      const at = `${beside.name} open beside the list`;
      const { context, page, errors } = await visit('/', beside.route);
      const loaded = await page.evaluate(READ_TRAY);
      assert.equal(loaded.read, true, `${at}: the lists were read`);
      assert.equal(loaded.state, 'shut', `${at}: the tray the person shut stays shut on load`);
      assert.deepEqual(loaded.writes, [], `${at}: nothing is written to the tray's store on load`);
      assert.equal(loaded.saved, SHUT_SAVE, `${at}: the person's close is still what is kept`);

      if (beside.route) {
        // The bar still opens it, on the thread's row, lit in its section.
        await page.click('#ai-board-list [data-ai-tray-toggle]');
        await page.waitForTimeout(300);
        const opened = await page.evaluate(READ_TRAY);
        assert.equal(opened.state, 'open', `${at}: the bar opens it`);
        assert.equal(opened.lit.length, 1, `${at}: one row is lit in the tray`);
        assert.equal(opened.lit[0].sheet, beside.sheet, `${at}: in its own section`);
        assert.ok(opened.lit[0].text.includes(beside.title), `${at}: and it is the thread open beside the list`);

        // Shut again by the bar, it stays shut across a reload with the same thread open.
        await page.click('#ai-board-list [data-ai-tray-toggle]');
        await page.waitForTimeout(300);
        assert.equal((await page.evaluate(READ_TRAY)).state, 'shut', `${at}: the bar shuts it`);
        await page.reload();
        await page.evaluate(ARRIVE, beside.route);
        const again = await page.evaluate(READ_TRAY);
        assert.equal(again.state, 'shut', `${at}: shut by the bar, it is shut after a reload`);
        assert.deepEqual(again.writes, [], `${at}: and nothing is written on that load either`);
      }
      assert.deepEqual(errors, [], `${at}: no page errors`);
      await context.close();
    }

    // An address that asks for Done still opens the tray, and is never written back.
    const { context, page, errors } = await visit('/?cards=done', BESIDE[0].route);
    const asked = await page.evaluate(READ_TRAY);
    assert.equal(asked.state, 'open', '?cards=done: the address opens the tray');
    assert.deepEqual(asked.writes, [], '?cards=done: and writes nothing');
    assert.deepEqual(errors, [], '?cards=done: no page errors');
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
