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
// A THREAD OPEN BESIDE THE LIST HALF OPENS THE TRAY, AND NOTHING IS KEPT
// (11 Dec 2026; frontend/src/features/dev-board/list/task-cards.tsx,
// list-tray.tsx trayState). The tray opened by itself whenever the thread
// open beside the list was one of its rows, and saved itself open as it did.
// Every load reopens that thread, so a person who shut the tray with a Done
// or In progress thread open found it open again after a reload, their close
// overwritten. Now that thread's row alone is shown under the shut bar (half
// open), worked out and never written. The second test signs in, keeps a
// shut tray in this browser, and loads the page with a Done thread beside
// the list: half open, its row under the bar, the bar's aria-expanded false,
// nothing written, and never drawn fully open while the lists are read. The
// bar opens it, the row lit in Done; shut, it is half again; a Needs you
// thread gives the plain bar; opened by the person, it stays open whichever
// thread is picked. A reload is half again, an In progress thread is half
// too, New chat is shut, and `?cards=done` opens it, writing nothing. Before
// the fix the Done and In progress loads drew the tray open and wrote it open
// twice.
//
// IT MOVES BOTH WAYS (list-tray.tsx): the third test reads the sheet's height
// on every frame: opening and shutting, shut to half and half to shut, each
// passes through the heights between; nothing moves on a load, and nothing
// under Settings' Reduce motion (`html[data-motion="reduce"]`). Before, the
// sheet jumped both ways and only the chevron turned.
//
// A ZERO IS SAID ON THE BAR (list-tray.tsx): with nothing in progress, the
// second test's bar reads "In progress 0", and no "0 new".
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

// The pages a thread opens beside the list: Done's first row, the thread in
// progress, and the row in Needs you. `sheet` is the tray's section a row is in.
const BESIDE = {
  done: { route: 'app/sample-garden/dev/issues/200', sheet: 'live', title: 'Sample finished thing 1' },
  progress: { route: 'app/sample-garden/dev/issues/31', sheet: 'busy', title: 'Sample thing being built' },
  needs: { route: 'app/sample-garden/dev/issues/21', title: 'Sample request that needs you' },
};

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
  const sheet = tray && tray.querySelector('.ai-tray-sheet');
  const toggle = tray && tray.querySelector('[data-ai-tray-toggle]');
  const peek = tray && tray.querySelector('[data-ai-tray-peek]');
  const list = document.querySelector('#ai-board-list .ai-lists > .board-card:last-of-type');
  return {
    state: tray ? tray.getAttribute('data-ai-tray') : null,
    expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
    read: !!document.querySelector('#ai-board-list [data-ai-tray-part="done"] [data-ai-tray-count]'),
    peek: peek ? [...peek.querySelectorAll('[data-ai-row]')].map((el) => ({ lit: !!el.querySelector('[data-ai-lit]'), text: el.textContent })) : null,
    heads: tray ? tray.querySelectorAll('[data-ai-tray-body]:not([hidden]) .board-card-head').length : 0,
    lit: [...document.querySelectorAll('#ai-board-list .ai-tray [data-ai-tray-body] [data-ai-lit]')].map((el) => ({
      sheet: el.closest('[data-ai-sheet]')?.getAttribute('data-ai-sheet') || null,
      text: el.textContent,
    })),
    sheet: sheet ? { top: sheet.getBoundingClientRect().top, height: sheet.getBoundingClientRect().height } : null,
    toggleBottom: toggle ? toggle.getBoundingClientRect().bottom : null,
    listFoot: list ? list.getBoundingClientRect().bottom : null,
    saved: localStorage.getItem('aiTabCardsOpen'),
    writes: window.__trayWrites.slice(),
    seen: window.__traySeen.slice(),
    parts: Object.fromEntries([...document.querySelectorAll('#ai-board-list [data-ai-tray-toggle] > .ai-tray-parts:not(.ai-tray-measure) [data-ai-tray-part]')]
      .map((part) => [part.getAttribute('data-ai-tray-part'), [...part.children].map((el) => el.textContent).filter(Boolean)])),
  };
};

// Serve the page and the lists; `hold` keeps /api/ai/work back until released.
function server(code, state) {
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(pageHtml(false)); return; }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    if (url === '/api/ai/work') {
      const lists = state.lists || BESIDE_LISTS;
      if (state.hold) { setTimeout(() => json(200, lists), state.hold); return; }
      json(200, lists);
      return;
    }
    if (url === '/api/workshop/needs-feed') { json(200, { items: [], max: 50 }); return; }
    // The chat with the bot: known, so what is beside the list is the page's.
    if (req.method === 'POST' && url === '/api/conversations/homeroom-bot') { json(200, { conversationId: 42 }); return; }
    json(404, {});
  });
}

// A browser that keeps a shut tray before its first visit, and records every
// write of the tray's store and every state the tray is drawn in.
async function visitor(browser, base, { viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ saved }) => {
    try {
      if (!sessionStorage.getItem('shut-save')) {
        sessionStorage.setItem('shut-save', '1');
        localStorage.setItem('aiTabCardsOpen', saved);
      }
    } catch { /* none kept */ }
    window.__trayWrites = [];
    window.__traySeen = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'aiTabCardsOpen') window.__trayWrites.push(String(value));
      return setItem.call(this, key, value);
    };
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.target.classList && r.target.classList.contains('ai-tray')) window.__traySeen.push(r.target.getAttribute('data-ai-tray'));
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ai-tray'] });
    new MutationObserver((records) => {
      for (const r of records) {
        for (const node of r.addedNodes) {
          const tray = node.querySelector ? (node.matches?.('.ai-tray') ? node : node.querySelector('.ai-tray')) : null;
          if (tray) window.__traySeen.push(tray.getAttribute('data-ai-tray'));
        }
      }
    }).observe(document, { subtree: true, childList: true });
  }, { saved: SHUT_SAVE });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

const press = async (page) => {
  await page.click('#ai-board-list [data-ai-tray-toggle]');
  await page.waitForTimeout(400);
};
const pick = async (page, route) => {
  await page.evaluate((r) => window.openBeside(r), route);
  await page.waitForTimeout(400);
};

test('a thread of the tray open beside the list half opens it, and nothing is kept', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const state = { hold: 0 };
  const http0 = server(code, state);
  await new Promise((resolve) => http0.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${http0.address().port}`;
  try {
    // A DONE THREAD, its lists read slowly: plain until they are, then half.
    state.hold = 700;
    const { context, page, errors } = await visitor(browser, base);
    await page.goto(`${base}/`);
    await page.evaluate(ARRIVE, BESIDE.done.route);
    state.hold = 0;
    const half = await page.evaluate(READ_TRAY);
    assert.equal(half.read, true, 'the lists were read');
    assert.equal(half.state, 'half', 'a Done thread beside the list: the tray is half open');
    assert.ok(!half.seen.includes('open'), `never drawn open while the lists were read (${half.seen.join(', ')})`);
    assert.equal(half.expanded, 'false', 'the bar is still the one button, not expanded');
    assert.equal(half.peek.length, 1, 'one row under the bar');
    assert.ok(half.peek[0].lit && half.peek[0].text.includes(BESIDE.done.title), 'the thread open beside the list, lit as the list draws it');
    assert.equal(half.heads, 0, 'and nothing else of the tray: no section heads');
    assert.ok(half.peek && half.sheet.top >= half.listFoot, `the row covers nothing of the list (sheet ${Math.round(half.sheet.top)}, list ${Math.round(half.listFoot)})`);
    assert.deepEqual(half.writes, [], 'nothing is written on load');
    assert.equal(half.saved, SHUT_SAVE, 'the person\'s shut tray is what is kept');

    // The bar opens it, the row in its place; shut, it is half again.
    await press(page);
    const opened = await page.evaluate(READ_TRAY);
    assert.equal(opened.state, 'open', 'the bar opens it fully');
    assert.equal(opened.expanded, 'true');
    assert.equal(opened.peek, null, 'the row is in its section, not under the bar');
    assert.deepEqual(opened.lit.map((l) => l.sheet), [BESIDE.done.sheet], 'lit in Done');
    await press(page);
    const back = await page.evaluate(READ_TRAY);
    assert.equal(back.state, 'half', 'shut while the thread is still open beside the list: half again');
    assert.equal(back.saved, SHUT_SAVE, 'kept shut');

    // A thread not in the tray: the plain bar.
    await pick(page, BESIDE.needs.route);
    const plain = await page.evaluate(READ_TRAY);
    assert.equal(plain.state, 'shut', 'a Needs you thread beside the list: the plain bar');
    assert.equal(plain.peek, null);

    // Opened by the person, it stays open whichever thread is picked.
    await press(page);
    await pick(page, BESIDE.done.route);
    assert.equal((await page.evaluate(READ_TRAY)).state, 'open', 'opened by hand: a Done thread leaves it open');
    await pick(page, BESIDE.needs.route);
    assert.equal((await page.evaluate(READ_TRAY)).state, 'open', 'and so does a Needs you thread');
    await press(page);
    assert.equal((await page.evaluate(READ_TRAY)).state, 'shut', 'shut by hand with a Needs you thread open: the plain bar');

    // A reload on the Done thread: half again, nothing written.
    await page.reload();
    await page.evaluate(ARRIVE, BESIDE.done.route);
    const again = await page.evaluate(READ_TRAY);
    assert.equal(again.state, 'half', 'a reload on a Done thread is half open again, never open');
    assert.deepEqual(again.writes, [], 'and nothing is written on that load');
    assert.deepEqual(errors, [], 'no page errors');
    await context.close();

    // An In progress thread: half too; New chat: shut, and with nothing in
    // progress the bar says its zero (A ZERO IS SAID ON THE BAR).
    for (const [which, beside, want] of [['an In progress thread', BESIDE.progress, 'half'], ['New chat', null, 'shut']]) {
      state.lists = beside ? null : LISTS.one;
      const v = await visitor(browser, base);
      await v.page.goto(`${base}/`);
      await v.page.evaluate(ARRIVE, beside ? beside.route : null);
      const seen = await v.page.evaluate(READ_TRAY);
      assert.equal(seen.state, want, `${which} beside the list: ${want}`);
      if (beside) assert.ok(seen.peek[0].lit && seen.peek[0].text.includes(beside.title), `${which}: its row under the bar`);
      else {
        assert.deepEqual(seen.parts.progress, ['In progress', '0'], `${which}: nothing in progress says "In progress 0", and nothing after it`);
        assert.deepEqual(seen.parts.done, ['Done', '6'], `${which}: Done says its number`);
      }
      assert.deepEqual(seen.writes, [], `${which}: nothing written on load`);
      assert.deepEqual(v.errors, [], `${which}: no page errors`);
      await v.context.close();
    }
    state.lists = null;

    // An address that asks for Done still opens it, and is never written back.
    const v = await visitor(browser, base);
    await v.page.goto(`${base}/?cards=done`);
    await v.page.evaluate(ARRIVE, BESIDE.done.route);
    const asked = await v.page.evaluate(READ_TRAY);
    assert.equal(asked.state, 'open', '?cards=done: the address opens the tray');
    assert.deepEqual(asked.writes, [], '?cards=done: and writes nothing');
    assert.deepEqual(v.errors, [], '?cards=done: no page errors');
    await v.context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => http0.close(resolve));
  }
});

// The sheet's height on every frame for a while after `act` runs in the page.
const FRAMES = async (act) => {
  const sheet = () => document.querySelector('#ai-board-list .ai-tray-sheet');
  const heights = [];
  if (act === 'press') document.querySelector('#ai-board-list [data-ai-tray-toggle]').click();
  else window.openBeside(act);
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      heights.push(Math.round(sheet().getBoundingClientRect().height));
      if (performance.now() - t0 < 450) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  return heights;
};
const between = (heights) => {
  const first = heights[0];
  const last = heights[heights.length - 1];
  const lo = Math.min(first, last) + 2;
  const hi = Math.max(first, last) - 2;
  return heights.filter((h) => h > lo && h < hi).length;
};

test('the tray moves both ways between shut, half and open, never on a load, and not under reduced motion', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const http0 = server(code, { hold: 0 });
  await new Promise((resolve) => http0.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${http0.address().port}`;
  try {
    const { context, page, errors } = await visitor(browser, base);
    await page.goto(`${base}/`);
    await page.evaluate(ARRIVE, BESIDE.done.route);
    assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.classList?.contains('ai-tray-sheet')).length), 0, 'nothing moved on the load');
    assert.equal((await page.evaluate(READ_TRAY)).state, 'half');
    // The person's first press arms the motion (a press elsewhere on the page would too).
    await page.mouse.click(5, 5);
    const steps = [
      ['half to open', 'press', 'open'],
      ['open to half', 'press', 'half'],
      ['half to shut', BESIDE.needs.route, 'shut'],
      ['shut to half', BESIDE.done.route, 'half'],
    ];
    for (const [what, act, want] of steps) {
      const heights = await page.evaluate(FRAMES, act);
      await page.waitForTimeout(100);
      const now = await page.evaluate(READ_TRAY);
      assert.equal(now.state, want, `${what}: ends ${want}`);
      assert.ok(Math.abs(heights[0] - heights[heights.length - 1]) > 20, `${what}: the sheet changes height (${heights[0]} to ${heights[heights.length - 1]})`);
      assert.ok(between(heights) >= 3, `${what}: it moves through the heights between (${heights.join(' ')})`);
    }
    // Shut to open and back, the long way.
    await pick(page, BESIDE.needs.route);
    for (const [what, want] of [['shut to open', 'open'], ['open to shut', 'shut']]) {
      const heights = await page.evaluate(FRAMES, 'press');
      await page.waitForTimeout(100);
      assert.equal((await page.evaluate(READ_TRAY)).state, want, `${what}: ends ${want}`);
      assert.ok(between(heights) >= 3, `${what}: it moves through the heights between (${heights.join(' ')})`);
    }
    assert.deepEqual(errors, [], 'no page errors');
    await context.close();

    // Reduce motion (Settings' own, on <html>): it jumps, both ways.
    const still = await visitor(browser, base);
    await still.page.goto(`${base}/`);
    await still.page.evaluate(() => document.documentElement.setAttribute('data-motion', 'reduce'));
    await still.page.evaluate(ARRIVE, BESIDE.done.route);
    await still.page.mouse.click(5, 5);
    for (const [what, want] of [['half to open', 'open'], ['open to half', 'half']]) {
      const heights = await still.page.evaluate(FRAMES, 'press');
      assert.equal((await still.page.evaluate(READ_TRAY)).state, want, `reduced motion, ${what}: ends ${want}`);
      assert.equal(between(heights), 0, `reduced motion, ${what}: no heights between (${heights.join(' ')})`);
    }
    assert.deepEqual(still.errors, [], 'reduced motion: no page errors');
    await still.context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => http0.close(resolve));
  }
});
