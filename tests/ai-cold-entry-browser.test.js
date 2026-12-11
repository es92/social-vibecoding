'use strict';

// ALL WORKSHOP THREADS OPENED COLD LOOKS AS IT DOES WHEN YOU CLICK THERE
// (11 Dec 2026; frontend/src/lib/visibility-store.ts useVisibility).
//
// A link like `/?side=app/<slug>/dev/issues/<n>#homeroom-bot/request/<slug>/<n>`
// opened in a new tab, on a wide desktop window, drew the list beside the
// open request in the old card form: the head on a white patch, New chat a
// round "+" with its words wrapped under it, the search cut to "Search r",
// and Needs you, In progress and Done as big cards with a deck of pictures,
// faces and the week's bar chart. Arrived at by clicking, the same list is
// the quiet panel: New chat and the search across it, each section one line.
//
// The cause was the order of two things at boot. app.js reveals the screen
// an address names before React hydrates (App._applyBootScreen, for anyone
// whose device keeps a session record), and the hydrating render read that
// published value, so it drew `data-ws-view="list"` on the page's root while
// the prerendered document had none. React keeps a mismatched attribute as
// the server wrote it and never writes it later, since the prop never
// changes again, so every rule of the quiet list (`.dev-ws[data-ws-view=
// "list"]`, app.css) stayed off.
//
// The page itself (features/ai/index.tsx AiScreen) is bundled with the
// frontend's own esbuild, prerendered with react-dom/server, and hydrated
// over that document in Chromium with public/css/app.css, twice: once with
// the boot step's reveal done BEFORE hydration (the cold entry), once after
// it (arriving by a click). Both must give the List's root, New chat and the
// search across the bar, and every section a one-line head; and neither may
// draw the old card form's deck, faces, bar or days, which went with it.
// Before the fix the cold entry fails the first assertion: no
// `data-ws-view`, New chat 36px wide in a bar over 1900px wide, and section
// heads 116px tall.
//
// AN OLD ADDRESS OPENED COLD LANDS THE SAME WAY (11 Dec 2026). The page moved
// from `#homeroom-bot` to `#workshop`, and links already sent (an email, a bell
// row, a bookmark, the clean path `/workshop`) still arrive at the old one.
// app.js rewrites the address in place at module scope, before the boot
// step reads it and before React hydrates (App._workshopAddressFor,
// _healWorkshopAddress), so the boot step reveals this page and nothing
// else, the address bar says `#workshop…` with the rest of the address kept,
// no Back step is added, and the list is the quiet list again. The second
// test runs app.js's own code for that, lifted out by source, in the page.
//
// FROM THE FIRST PAINT, NOT FROM HYDRATION (11 Dec 2026; App._drawBootList,
// frontend/src/features/ai/list-marks.ts). That fix left the page bare for
// as long as the bundle took to arrive, 0.2 to 0.6s (1.4s at 4x CPU): the
// prerender has none of the three marks (`data-ws-view="list"` and the room
// beside the rail, `data-ws-list-split` / `data-ws-list-compact`), so the
// first paint drew New chat round, the search cut, 80px section cards and,
// from 768px, a page as wide as the window instead of its 380px card. The
// boot step now draws the marks on the page it reveals, and the page
// hydrates with what the document carries. So the cold entry here runs
// app.js's own boot functions on the prerender, measures the page as the
// first paint draws it (nothing has hydrated yet), hydrates, and requires
// the same page: every key box where it was, the same marks. The reads
// never answer, so both sides are the page waiting for its lists, which is
// what a first paint is.
//
// THE CHAT COLUMN IS NEVER WHITE WHILE THE PAGE ASKS FOR ITS CHAT (11 Dec
// 2026; dev-board/list/beside-chat.tsx, messages/new-thread.tsx BEFORE THE
// CHAT IS KNOWN). On production at 2000px the owner saw the list with the
// whole column beside it white: the column was mounted only once
// POST /api/conversations/homeroom-bot had said which chat is the person's
// with the bot. The third test signs in, holds that request back, and pins
// the resting chat drawn meanwhile (the question, About and Agent, the box,
// the three starts), the words typed in it kept in the same box with the
// caret when the answer lands, a send pressed meanwhile waiting quietly and
// going once it lands, and a failed answer said in the card with Try again.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/ai-cold-entry-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const PAGE = path.join(FRONTEND, 'src/features/ai/index.tsx');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));
const APP_JS = fs.readFileSync(path.join(ROOT, 'public/js/app.js'), 'utf8');

/**
 * The part of app.js a cold load runs before React: the address heal and the
 * boot screen's choice, with the URL helpers they use, lifted out by source so
 * the page runs the real code rather than a copy of it.
 */
function bootSource() {
  const between = (from, to) => {
    const at = APP_JS.indexOf(from);
    const end = APP_JS.indexOf(to, at);
    assert.ok(at > -1 && end > at, `app.js: ${from.trim()} not found`);
    return APP_JS.slice(at, end);
  };
  const heal = between('  _workshopAddressFor(hash, pathname) {', '  // Clean app URLs live in the pathname');
  const urls = between('  _routeSearch(innerPath) {', '  // A change\'s pull request number');
  const bootAt = APP_JS.indexOf('App._bootScreenFor = function');
  assert.ok(bootAt > -1, 'App._bootScreenFor not found');
  const boot = APP_JS.slice(bootAt, APP_JS.indexOf('\n};', bootAt) + 3);
  return `window.App = {\n${heal}\n${urls}\n};\n${boot}`;
}

// The owner's window, a common laptop's, a card with a compact List beside
// the chat (no rail is drawn here, so the page's box is the window), and a
// phone's.
const WIDTHS = [2000, 1440, 1100, 900, 390];

// app.js's boot functions, as app.js defines them (App._drawBootList and the
// room rule it reads).
function bootFunctions() {
  const draw = APP_JS.match(/App\._drawBootList = function _drawBootList\(\) \{[\s\S]*?\n\};\n/);
  const room = APP_JS.match(/App\._listRoomFor = function _listRoomFor\(\{ wide, desktop, page \}\) \{[\s\S]*?\n\};\n/);
  // …and the desktop query it reads, as app.js reads it.
  const desktop = APP_JS.match(/\n  _desktopQuery\(\) \{\n([\s\S]*?)\n  \},\n/);
  assert.ok(draw && room && desktop, 'app.js draws the List on the page its boot step reveals (App._drawBootList)');
  return `App._desktopQuery = function () {\n${desktop[1]}\n};\n${draw[0]}${room[0]}`;
}

function bundle() {
  const esbuild = require(require.resolve('esbuild', { paths: [FRONTEND] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cold-entry-'));
  const entry = path.join(dir, 'entry.tsx');
  fs.writeFileSync(entry, `
    import { renderToString } from 'react-dom/server';
    import { hydrateRoot } from 'react-dom/client';
    import { AiScreen } from ${JSON.stringify(PAGE)};
    (window as any).prerender = () => renderToString(<AiScreen />);
    (window as any).hydrate = (el: Element) => hydrateRoot(el, <AiScreen />);
  `);
  try {
    const result = esbuild.buildSync({
      entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020',
      jsx: 'automatic', alias: { '@': path.join(FRONTEND, '@') }, nodePaths: [path.join(FRONTEND, 'node_modules')],
      define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent',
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

// In the page: the prerendered document, app.js's boot reveal before or after
// hydration, then what the list looks like once React has settled. With
// `boot` (app.js's own source, bootSource), the reveal is app.js's: the
// address healed, then the screen the boot step picks for it. The cold entry
// is also measured before hydration: that is its first paint.
async function arrive(page, bootFirst, boot = null) {
  return page.evaluate(async ({ first, src, bootSrc }) => {
    const w = window;
    let address = null;
    if (src) {
      (0, eval)(src);
      const steps = history.length;
      w.App._healWorkshopAddress();
      address = {
        path: location.pathname,
        search: location.search,
        hash: location.hash,
        addedStep: history.length !== steps,
        screen: w.App._bootScreenFor(location.hash, location.pathname, true),
      };
    }
    document.body.innerHTML = w.prerender();
    // App.Visibility (public/js/app.js) and App._revealBootScreen: the store
    // publish and the class, both, as the boot step does; then, on the page
    // it revealed, App._drawBootList.
    const store = () => {
      if (!w.__usernodeVisibility) w.__usernodeVisibility = { visible: Object.create(null), listeners: new Set() };
      return w.__usernodeVisibility;
    };
    const App = {};
    new Function('App', bootSrc)(App);
    const reveal = () => {
      const s = store();
      if (s.visible['ai-screen'] !== true) {
        s.visible['ai-screen'] = true;
        for (const listener of [...s.listeners]) listener();
      }
      document.getElementById('ai-screen').classList.remove('hidden');
    };
    const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    };
    // The page's key boxes, where they are drawn now.
    const layout = () => {
      const root = document.querySelector('#ai-screen > .dev-ws');
      return {
        marks: root ? ['data-ws-view', 'data-ws-list-split', 'data-ws-list-compact'].map((a) => root.getAttribute(a)) : null,
        screen: box(document.getElementById('ai-screen')),
        hero: box(document.querySelector('#ai-screen .dev-ws-pane > :first-child')),
        bar: box(document.querySelector('#ai-screen .dev-ws-allbar')),
        newChat: box(document.querySelector('#ai-screen .dev-ws-newchat > .one-fab')),
        search: box(document.querySelector('#ai-screen .dev-ws-allbar .dev-ws-search')),
        list: box(document.getElementById('ai-board-list')),
        heads: [...document.querySelectorAll('#ai-board-list .board-card-head')].map(box),
        tray: box(document.querySelector('#ai-board-list .ai-tray [data-ai-tray-toggle]')),
      };
    };
    let firstPaint = null;
    if (first && (!address || address.screen === 'ai-screen')) {
      reveal();
      App._drawBootList();
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      firstPaint = layout();
    }
    w.hydrate(document.body);
    await settle(300);
    if (!first) reveal();
    await settle(900);
    const root = document.querySelector('#ai-screen > .dev-ws');
    const bar = box(document.querySelector('#ai-screen .dev-ws-allbar'));
    const newChat = box(document.querySelector('#ai-screen .dev-ws-newchat > .one-fab'));
    const search = box(document.querySelector('#ai-screen .dev-ws-allbar .dev-ws-search'));
    return {
      firstPaint,
      settled: layout(),
      view: root ? root.getAttribute('data-ws-view') : null,
      shown: !document.getElementById('ai-screen').classList.contains('hidden'),
      bar: bar ? bar[2] : null,
      newChat: newChat ? newChat[2] : null,
      search: search ? search[2] : null,
      heads: [...document.querySelectorAll('#ai-board-list .board-card-head')].map((h) => Math.round(h.getBoundingClientRect().height)),
      // 11 Dec 2026: In progress and Done are in the tray at the list's foot, one bar while shut.
      tray: (() => { const bar = document.querySelector('#ai-board-list .ai-tray[data-ai-tray="shut"] [data-ai-tray-toggle]'); return bar ? Math.round(bar.getBoundingClientRect().height) : null; })(),
      oldForm: document.querySelectorAll('#ai-board-list :is(.board-card-peek, .board-card-faces, .board-card-bar, .board-card-days, .board-card-tip, .board-card-icon)').length,
      address,
    };
  }, { first: bootFirst, src: boot, bootSrc: bootFunctions() });
}

// What React's development build reports at hydration that this page did not
// make. The boot reveal takes `hidden` off the page's root, whose className
// React renders constant (useVisibilityHiddenClass writes the class from
// then on; App._revealBootScreen), so a cold entry's hydration names that one
// attribute, and only with `hidden` as the difference. Any other line in its
// diff is a mismatch, the marks above all: the one React never repairs.
function unexplained(text) {
  if (!/A tree hydrated but some attributes/.test(text)) return text;
  // The diff of the tree, after the link (the bullets above it are its advice).
  const tree = text.slice(text.indexOf('react.dev/link/hydration-mismatch'));
  const lines = tree.split('\n').filter((l) => /^[+-]\s/.test(l));
  const plus = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1).trim());
  const minus = lines.filter((l) => l.startsWith('-')).map((l) => l.slice(1).trim());
  const cls = (l) => (l.match(/^className="([^"]*)"$/) || [])[1];
  const revealOnly = plus.length === 1 && minus.length === 1 && cls(plus[0]) != null && cls(minus[0]) != null
    && cls(plus[0]).split(/\s+/).filter((c) => c !== 'hidden').join(' ') === cls(minus[0])
    && /id="ai-screen"/.test(text);
  return revealOnly ? null : lines.join('\n');
}

/** A local server for the page: the bare document at `/` and `/workshop…`, the stylesheet and the bundle.
 * The page's reads (its lists, the chat) are never answered: the head and the
 * sections are drawn while they are read, which is all these tests measure.
 * They are held open until the test ends. */
async function serve(code) {
  const held = new Set();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/' || /^\/workshop(?:\/|$)/.test(url)) {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><script src="/bundle.js"></script></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    held.add(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}`, held };
}

/** The quiet list's facts, as both tests check them. */
function assertQuietList(got, at) {
  assert.equal(got.shown, true, `${at}: the page is on screen`);
  assert.equal(got.view, 'list', `${at}: the page's root is the List (data-ws-view="list"), so app.css draws it quiet`);
  assert.ok(got.bar > 0 && got.newChat >= got.bar - 2, `${at}: New chat spans the bar (${got.newChat}px of ${got.bar}px), not a round "+"`);
  assert.ok(got.search >= got.bar - 2, `${at}: the search spans the bar (${got.search}px of ${got.bar}px)`);
  assert.ok(got.heads.length >= 3, `${at}: Needs you, In progress and Done are drawn`);
  assert.ok(got.tray >= 40 && got.tray <= 56, `${at}: In progress and Done rest in the tray, one bar (${got.tray}px)`);
  for (const h of got.heads) assert.ok(h <= 40, `${at}: every section is one line, not a card (a head ${h}px tall)`);
  assert.equal(got.oldForm, 0, `${at}: nothing of the old card form (deck, faces, bar, days) is drawn`);
}

test('All workshop threads opened cold draws the quiet list, as it does when you click there', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { server, base, held } = await serve(bundle());
  try {
    for (const width of WIDTHS) {
      const seen = {};
      for (const [how, bootFirst] of [['cold', true], ['clicked', false]]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // React's development build says so when hydration finds the
        // document drawn otherwise than its first render.
        page.on('console', (m) => {
          if (m.type() !== 'error') return;
          const left = unexplained(m.text());
          if (left) errors.push(left.slice(0, 1200));
        });
        await page.goto(`${base}/`);
        const got = await arrive(page, bootFirst);
        await page.close();
        const at = `${how} at ${width}px`;
        assert.deepEqual(errors, [], `${at}: no page or console errors, a hydration mismatch included`);
        assertQuietList(got, at);
        if (bootFirst) {
          // The first paint, before anything hydrated, is the page hydration settles on.
          assert.deepEqual(got.firstPaint, got.settled, `${at}: the first paint is the settled page, box for box`);
        }
        seen[how] = got.settled;
      }
      assert.deepEqual(seen.cold, seen.clicked, `at ${width}px the list is the same however you arrived`);
      // A card beside the chat from 768px where the room holds both (here
      // the window, with no rail drawn): the room decides its width.
      const [view, split, compact] = seen.cold.marks;
      assert.equal(view, 'list');
      assert.equal(split, width >= 768 ? '' : null, `at ${width}px the List ${width >= 768 ? 'stands beside the chat' : 'is the page'}`);
      assert.equal(compact, width >= 768 && width < 1180 ? '' : null, `at ${width}px the List is ${width < 1180 && width >= 768 ? '' : 'not '}compact`);
    }
  } finally {
    await browser.close();
    for (const res of held) res.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('an old address opened cold says #workshop before the first paint, and the list is the same quiet list', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { server, base } = await serve(bundle());
  const boot = bootSource();
  // What each old link says, and where it must land: the rest of the address
  // kept, query and all, and the page's query (`?side=`) untouched. History
  // opens Done in the tray (#7692), so its list is not the resting list a
  // click on the page draws: its address and its first screen are checked,
  // not its list.
  const RESTING = (link) => !/\/history(?:[?/]|$)/.test(link);
  const OLD = [
    ['/?side=app/demo-app/dev/issues/3#homeroom-bot/request/demo-app/3', '/', '?side=app/demo-app/dev/issues/3', '#workshop/request/demo-app/3'],
    ['/#homeroom-bot?project=demo-app', '/', '', '#workshop?project=demo-app'],
    ['/#homeroom-bot/history?kind=vote', '/', '', '#workshop/history?kind=vote'],
    ['/#ai/thread/12', '/', '', '#workshop/thread/12'],
    ['/workshop', '/', '', '#workshop'],
    ['/workshop?demo=1', '/', '?demo=1', '#workshop'],
    ['/workshop/request/demo-app/3', '/', '', '#workshop/request/demo-app/3'],
  ];
  try {
    const page = await browser.newPage({ viewport: { width: WIDTHS[0], height: 1100 } });
    await page.goto(`${base}/`);
    const clicked = await arrive(page, false);
    await page.close();
    for (const [link, path, search, hash] of OLD) {
      const page = await browser.newPage({ viewport: { width: WIDTHS[0], height: 1100 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}${link}`);
      const got = await arrive(page, true, boot);
      await page.close();
      const at = `${link} opened cold`;
      assert.deepEqual(errors, [], `${at}: no page errors`);
      assert.deepEqual(got.address, { path, search, hash, addedStep: false, screen: 'ai-screen' },
        `${at}: the address says ${hash} before the boot step reads it, with no Back step, and the boot step reveals All workshop threads`);
      assert.equal(got.shown, true, `${at}: the page is on screen`);
      assert.equal(got.view, 'list', `${at}: the page's root is the List (data-ws-view="list"), so app.css draws it quiet`);
      if (!RESTING(link)) continue;
      assertQuietList(got, at);
      const { address, firstPaint, ...list } = got;
      const { address: none, firstPaint: noPaint, ...clickedList } = clicked;
      assert.deepEqual(list, clickedList, `${at}: the list is the same as arriving by a click`);
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

// THE COLUMN IS NEVER WHITE WHILE THE PAGE ASKS FOR ITS CHAT (header, above).

// The message box is drawn with the compiled utilities as well as app.css
// (its row, its buttons, the preflight): compiled fresh, as
// tests/tailwind-build.test.js does, since a test run has no compiled
// stylesheet. On app.css alone the box is another shape, wraps at its first
// letter, and its stacking (lib/use-composer-stack.ts) never settles.
function compileUtilities() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cold-entry-tw-'));
  const out = path.join(dir, 'tailwind.css');
  try {
    require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-tailwind.js'), '--output', out], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The page, signed in and on screen, hydrated over its prerender.
async function signedInArrive(page) {
  await page.evaluate(async () => {
    const w = window;
    document.body.innerHTML = w.prerender();
    w.App = { user: { id: 7, username: 'ada' } };
    if (!w.__usernodeVisibility) w.__usernodeVisibility = { visible: Object.create(null), listeners: new Set() };
    w.__usernodeVisibility.visible['ai-screen'] = true;
    document.getElementById('ai-screen').classList.remove('hidden');
    w.hydrate(document.body);
  });
}

// What the column holds now.
function readColumn(page) {
  return page.evaluate(() => {
    const aside = document.querySelector('body > #dev-ws-chat');
    const box = aside ? aside.getBoundingClientRect() : null;
    const pane = document.querySelector('#dev-ws-chat [data-bot-new-thread-pane]');
    const input = document.querySelector('#dev-ws-chat [data-bot-new-thread-pane] textarea.messages-composer-input');
    const send = document.querySelector('#dev-ws-chat [data-bot-new-thread-send]');
    const failed = document.querySelector('#dev-ws-chat [data-bot-chat-failed]');
    return {
      width: box ? Math.round(box.width) : 0,
      height: box ? Math.round(box.height) : 0,
      pane: !!pane,
      waiting: !!pane && pane.hasAttribute('data-bot-new-thread-waiting'),
      title: (document.querySelector('#dev-ws-chat .messages-ws-ask-title') || {}).textContent || null,
      about: !!document.querySelector('#dev-ws-chat [data-bot-new-thread-project]'),
      agent: !!document.querySelector('#dev-ws-chat [data-bot-new-thread-builder]'),
      starts: [...document.querySelectorAll('#dev-ws-chat .messages-ws-start')].map((el) => el.textContent.trim()),
      inputShown: !!input && input.getBoundingClientRect().width > 100,
      value: input ? input.value : null,
      marked: !!input && input.__typedHere === true,
      focused: !!input && document.activeElement === input,
      queued: !!send && send.hasAttribute('data-bot-new-thread-queued'),
      sendDisabled: !!send && send.disabled,
      failed: failed ? failed.textContent.trim() : null,
    };
  });
}

test('All workshop threads draws its resting chat while it asks which chat is the bot\'s, and keeps what was typed', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const utilities = compileUtilities();
  const seen = [];
  let open = null;
  const held = [];
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const json = (status, data) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
      if (url === '/') {
        res.setHeader('Content-Type', 'text/html');
        res.end(`<!doctype html><html lang="en" dir="ltr"><head>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/tailwind.css"><script src="/bundle.js"></script></head><body></body></html>`);
        return;
      }
      if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
      if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
      if (url === '/tailwind.css') { res.setHeader('Content-Type', 'text/css'); res.end(utilities); return; }
      if (req.method === 'POST') seen.push({ url, body });
      // The chat with the bot: held back, refused, or answered, as the case asks.
      if (req.method === 'POST' && url === '/api/conversations/homeroom-bot') {
        if (open === 'hold') { held.push(() => json(200, { conversationId: 42 })); return; }
        if (open === 'fail') { json(500, { error: 'Internal server error' }); return; }
        json(200, { conversationId: 42 });
        return;
      }
      if (req.method === 'POST' && url === '/api/conversations/homeroom-bot/new-thread') { json(200, { conversationId: 42, rootId: 900 }); return; }
      if (req.method === 'POST' && url === '/api/conversations/42/messages') {
        json(201, { message: { id: 901, conversation_id: 42, thread_root_id: 900, content: JSON.parse(body).content, sender: { id: 7, username: 'ada' }, created_at: new Date().toISOString() } });
        return;
      }
      // Everything else the page reads answers nothing: the chat needs none of it.
      json(404, {});
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const asked = () => seen.filter((call) => call.url === '/api/conversations/homeroom-bot').length;
  const until = async (what, fn, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 50)); }
    assert.fail(`timed out waiting for ${what}`);
  };
  try {
    // HELD BACK: the resting chat is there all the while, and the answer
    // hands it to the chat in place.
    for (const width of [2000, 1440]) {
      const at = `at ${width}px`;
      open = 'hold';
      seen.length = 0;
      const page = await browser.newPage({ viewport: { width, height: 1100 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/`);
      await signedInArrive(page);
      await until('the page to ask for its chat', () => asked() > 0);
      await page.waitForTimeout(600);
      const before = await readColumn(page);
      assert.ok(before.width >= 360 && before.height >= 400, `${at}: the column beside the list is drawn while the chat is asked for (${before.width}x${before.height})`);
      assert.equal(before.pane, true, `${at}: it holds the resting new chat, not white`);
      assert.equal(before.waiting, true, `${at}: drawn before its chat is known`);
      assert.equal(before.title, 'What should change?', `${at}: its question`);
      assert.ok(before.about && before.agent, `${at}: About and Agent`);
      assert.deepEqual(before.starts, ['Fix an issue', 'Add a feature', 'Ask a question'], `${at}: the three starts`);
      assert.equal(before.inputShown, true, `${at}: the message box`);
      assert.equal(held.length, 1, `${at}: the request is still held`);

      await page.click('#dev-ws-chat [data-bot-new-thread-pane] textarea.messages-composer-input');
      await page.keyboard.type('Make the list wider');
      await page.evaluate(() => { document.querySelector('#dev-ws-chat textarea.messages-composer-input').__typedHere = true; });
      if (width === 2000) {
        // Typing is never lost: the answer lands mid-sentence, and the same
        // box keeps the words and the caret.
        held.shift()();
        await until('the chat to take the new chat', async () => !(await readColumn(page)).waiting);
        await page.keyboard.type(' please');
        const after = await readColumn(page);
        assert.equal(after.pane, true, `${at}: the new chat is still there once the chat is known`);
        assert.equal(after.marked, true, `${at}: the same box, not one drawn again`);
        assert.equal(after.focused, true, `${at}: the caret stayed in it`);
        assert.equal(after.value, 'Make the list wider please', `${at}: nothing typed was lost`);
        assert.equal(seen.filter((call) => call.url.endsWith('/new-thread')).length, 0, `${at}: nothing was sent for the person`);
      } else {
        // A send pressed meanwhile waits, quietly, and goes once the answer lands.
        await page.click('#dev-ws-chat [data-bot-new-thread-send]');
        const waiting = await readColumn(page);
        assert.equal(waiting.queued, true, `${at}: the send waits for the chat`);
        assert.equal(waiting.sendDisabled, true, `${at}: its button is quiet meanwhile`);
        assert.equal(waiting.value, 'Make the list wider', `${at}: the words stay in the box while it waits`);
        assert.equal(seen.filter((call) => call.url.endsWith('/new-thread')).length, 0, `${at}: no thread is made before the chat is known`);
        held.shift()();
        await until('the waiting send to go', () => seen.some((call) => call.url === '/api/conversations/42/messages'));
        const sent = JSON.parse(seen.find((call) => call.url === '/api/conversations/42/messages').body);
        assert.equal(sent.content, 'Make the list wider', `${at}: the words sent are the ones typed`);
        assert.equal(sent.thread_root_id, 900, `${at}: into the thread made for them`);
      }
      assert.deepEqual(errors, [], `${at}: no page errors`);
      await page.close();
    }

    // REFUSED, with nothing known on this device: said in the card, with Try
    // again, and the words stay.
    open = 'fail';
    seen.length = 0;
    const page = await browser.newPage({ viewport: { width: 2000, height: 1100 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/`);
    await signedInArrive(page);
    await until('the refusal to be said', async () => !!(await readColumn(page)).failed);
    await page.click('#dev-ws-chat [data-bot-new-thread-pane] textarea.messages-composer-input');
    await page.keyboard.type('Still here');
    const refused = await readColumn(page);
    assert.equal(refused.pane, true, 'refused: the resting chat is still drawn');
    assert.match(refused.failed, /^Couldn’t load this conversation\./, 'refused: Messages\' own words for a conversation that could not be loaded');
    assert.match(refused.failed, /Try again$/, 'refused: with Try again');
    open = 'answer';
    await page.click('#dev-ws-chat [data-bot-chat-failed] button');
    await until('the chat to be known', async () => !(await readColumn(page)).waiting);
    const back = await readColumn(page);
    assert.equal(back.failed, null, 'refused, then Try again: the line goes once the chat is known');
    assert.equal(back.value, 'Still here', 'and the words typed meanwhile are still in the box');
    assert.equal(asked(), 2, 'Try again asked once more');
    assert.deepEqual(errors, [], 'refused: no page errors');
    await page.close();
  } finally {
    for (const release of held.splice(0)) release();
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
