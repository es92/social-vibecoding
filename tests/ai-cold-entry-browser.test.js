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
// THE CHAT'S COLUMN AND THE LIST'S WIDTH FROM THE FIRST PAINT (11 Dec 2026;
// App._drawBootColumn, features/ai/boot-standin.ts). The column is a portal
// the client alone renders, once the page is mounted and knows who is signed
// in, so the place beside the List was the page's ground until then, and a
// width the person had dragged the List to applied only once the column's
// divider mounted. The boot step now draws a stand-in that app.css places
// and paints as the column, and the width the divider keeps. The third test
// runs that step with app.js's own functions, measures the first paint,
// hydrates, waits for the column, and requires the same column box and fill
// and the same List; without the step (the control) the first paint has no
// column, and the List its default width.
//
// A THREAD'S LINK WITH NO ROOM IS THE LIST FROM THE FIRST PAINT (11 Dec
// 2026). `#workshop/request/<slug>/<n>` opens beside the List where there is
// room, and over it anywhere else: the item has no page of its own any more,
// so the boot step no longer draws one in the List's place (#7707 did, as
// the page then sent a phone there). The fourth test runs app.js's own boot
// step on such an address and requires the first paint to be the List
// (with the column's stand-in only where there is room), hydration to agree
// (no mismatch at all), and the router to keep the address in #workshop.
//
// NEEDS YOU'S ROWS STAND WHERE THE ROWS WILL BE, FROM THE FIRST PAINT (26 Dec
// 2026; App._drawBootNeeds, dev-board/list/needs-rows.ts, needs-wait.tsx).
// While the lists were read their heads stood together, and Waiting on
// someone then moved from 302px to 1,574px on a phone. The last test signs
// in, answers the reads when it says so, and opens the page twice: the first
// visit leaves the number of rows on the device; on the second the first
// paint, the page hydration settles on and the page with its rows in must
// all have Waiting on someone at the same place. Then the lists are read
// again with the answers held back, and no placeholder may replace a row;
// and a read that fails must take the placeholder away and offer Try again.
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
    import { botItemAt, botItemRoute } from ${JSON.stringify(path.join(FRONTEND, 'src/features/ai/door.ts'))};
    (window as any).door = { botItemAt, botItemRoute };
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

/** A local server for the page: the bare document at `/` and `/workshop…`, the stylesheets and the bundle.
 * The page's reads (its lists, the chat) are never answered: the head and the
 * sections are drawn while they are read, which is all these tests measure.
 * They are held open until the test ends. */
async function serve(code) {
  const held = new Set();
  // 26 Dec 2026: with the compiled utilities, as the page is served: what
  // stands under Needs you while it is read has words for a screen reader
  // alone, and they take room without them.
  const utilities = compileUtilities();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/' || /^\/workshop(?:\/|$)/.test(url)) {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/tailwind.css"><script src="/bundle.js"></script></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/tailwind.css') { res.setHeader('Content-Type', 'text/css'); res.end(utilities); return; }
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
    // 11 Dec 2026: one project is that project's Workshop (tests/
    // workshop-address.test.js); two still narrow this page in place.
    ['/#homeroom-bot?project=demo-app,games', '/', '', '#workshop?project=demo-app,games'],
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
let compiled = null;
function compileUtilities() {
  if (compiled) return compiled;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-cold-entry-tw-'));
  const out = path.join(dir, 'tailwind.css');
  try {
    require('node:child_process').execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-tailwind.js'), '--output', out], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    compiled = fs.readFileSync(out);
    return compiled;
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

// THE COLUMN AND THE WIDTH FROM THE FIRST PAINT (header, above).

// app.js's boot step for the column, as app.js defines it.
function columnFunctions() {
  const pick = (re, what) => {
    const m = APP_JS.match(re);
    assert.ok(m, `app.js defines ${what}`);
    return m[0];
  };
  return bootFunctions()
    + pick(/App\._drawBootColumn = function _drawBootColumn\(\) \{[\s\S]*?\n\};\n/, 'App._drawBootColumn')
    + pick(/App\.WS_LIST_W_KEY = '[^']+';\n/, 'App.WS_LIST_W_KEY')
    + pick(/App\._bootListWidth = function _bootListWidth\(\) \{[\s\S]*?\n\};\n/, 'App._bootListWidth')
    + pick(/App\._listWidthValue = function _listWidthValue\(px\) \{[\s\S]*?\n\};\n/, 'App._listWidthValue');
}

test('the list\'s width and its divider\'s are one rule in app.js and side-divider.tsx', () => {
  const divider = fs.readFileSync(path.join(FRONTEND, 'src/features/dev-board/workshop/side-divider.tsx'), 'utf8');
  const key = divider.match(/const LIST_W_KEY = '([^']+)';/);
  const min = divider.match(/const LIST_MIN = (\d+);/);
  const value = divider.match(/return `clamp\(\$\{LIST_MIN\}px, \$\{Math\.round\(px\)\}px, (calc\([^`]*\))\)`;/);
  assert.ok(key && min && value, 'side-divider.tsx keeps the width under its key, over its floor, by its clamp');
  assert.match(APP_JS, new RegExp(`App\\.WS_LIST_W_KEY = '${key[1]}';`), 'app.js reads the divider\'s key');
  assert.match(APP_JS, new RegExp(`px < ${min[1]}\\) return;`), 'over the divider\'s floor');
  assert.ok(APP_JS.includes(`return \`clamp(${min[1]}px, \${Math.round(px)}px, ${value[1]})\`;`), 'and writes the divider\'s value');
});

test('All workshop threads opened cold draws the chat\'s column, and the List at its chosen width, from the first paint', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const utilities = compileUtilities();
  const boot = columnFunctions();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const json = (status, data) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
    if (url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/tailwind.css"><script src="/bundle.js"></script></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/tailwind.css') { res.setHeader('Content-Type', 'text/css'); res.end(utilities); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    if (req.method === 'POST' && url === '/api/conversations/homeroom-bot') { json(200, { conversationId: 42 }); return; }
    json(404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // In the page: the prerender, signed in, revealed as the boot step reveals
  // it, the List's marks, then (or not) the column and the width; the first
  // paint; hydration; the page's own column.
  const arrive = (page, { drawn, width }) => page.evaluate(async ({ drawn, width, bootSrc }) => {
    const w = window;
    try { if (width) localStorage.setItem('homeroom:ws-side-list-w', String(width)); else localStorage.removeItem('homeroom:ws-side-list-w'); } catch { /* none */ }
    document.body.innerHTML = w.prerender();
    w.App = { user: { id: 7, username: 'ada' } };
    new Function('App', bootSrc)(w.App);
    if (!w.__usernodeVisibility) w.__usernodeVisibility = { visible: Object.create(null), listeners: new Set() };
    w.__usernodeVisibility.visible['ai-screen'] = true;
    document.getElementById('ai-screen').classList.remove('hidden');
    w.App._drawBootList();
    if (drawn) w.App._drawBootColumn();
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    };
    const look = () => {
      const column = [...document.querySelectorAll('body > .dev-ws-side')].pop() || null;
      const cs = column ? getComputedStyle(column) : null;
      // The List's place and width: its height is its contents', which come later.
      const across = (el) => { const b = box(el); return b && b.slice(0, 3); };
      return {
        column: column ? { box: box(column), fill: cs.backgroundColor, ground: cs.backgroundImage, corners: cs.borderRadius } : null,
        list: across(document.getElementById('ai-screen')),
        card: across(document.querySelector('#ai-screen .dev-ws-pane')),
      };
    };
    await frame();
    const first = look();
    w.hydrate(document.body);
    const end = Date.now() + 5000;
    while (Date.now() < end && !document.querySelector('body > #dev-ws-chat')) await new Promise((resolve) => setTimeout(resolve, 50));
    await frame();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      first,
      settled: look(),
      chat: !!document.querySelector('body > #dev-ws-chat'),
      standins: document.querySelectorAll('body > [data-boot-standin]').length,
      columns: document.querySelectorAll('body > .dev-ws-side').length,
    };
  }, { drawn, width, bootSrc: boot });
  try {
    for (const { width, saved, control: check } of [
      { width: 2000 }, { width: 1100 }, { width: 900, control: true }, { width: 1440, saved: 520, control: true },
    ]) {
      const at = `at ${width}px${saved ? `, the List dragged to ${saved}px` : ''}`;
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        // The reads this server does not answer are the browser's lines, not the page's.
        if (m.type() !== 'error' || /^Failed to load resource/.test(m.text())) return;
        const left = unexplained(m.text());
        if (left) errors.push(left.slice(0, 1200));
      });
      await page.goto(`${base}/`);
      const got = await arrive(page, { drawn: true, width: saved });
      assert.deepEqual(errors, [], `${at}: no page or console errors, a hydration mismatch included`);
      assert.equal(got.chat, true, `${at}: the page's own column came`);
      assert.equal(got.standins, 0, `${at}: and the stand-in went`);
      assert.equal(got.columns, 1, `${at}: one column beside the List`);
      assert.ok(got.first.column && got.first.column.box[2] > 300, `${at}: the first paint has the column beside the List`);
      assert.deepEqual(got.first, got.settled, `${at}: the first paint's column and List are the settled ones`);
      if (saved) assert.ok(Math.abs(got.settled.list[2] - saved) <= 1, `${at}: the List stands at its width (${got.settled.list[2]}px)`);
      await page.close();
      if (!check) continue;
      // CONTROL, on a fresh page: without the step, the place beside the
      // List is bare at first, and a dragged List stands at its default width.
      const control = await browser.newPage({ viewport: { width, height: 1000 } });
      await control.goto(`${base}/`);
      const before = await arrive(control, { drawn: false, width: saved });
      await control.close();
      assert.equal(before.first.column, null, `control ${at}: without the step the first paint has no column`);
      if (saved) assert.notDeepEqual(before.first.list, before.settled.list, `control ${at}: and the List moves to its width at hydration`);
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

// A THREAD'S LINK WITH NO ROOM IS ITS PAGE FROM THE FIRST PAINT (header, above).

// app.js's boot step, whole, as app.js defines it, with what it reads that
// this page has no part of: the session (a saved one), the bar's chrome (its
// own test, tests/cold-load-chrome-browser.test.js) and the store's publish.
function bootStepFunctions() {
  const pick = (re, what) => {
    const m = APP_JS.match(re);
    assert.ok(m, `app.js defines ${what}`);
    return m[0];
  };
  const fn = (name, args = '') => pick(new RegExp(`App\\.${name} = function ${name}\\(${args}\\) \\{[\\s\\S]*?\\n\\};\\n`), `App.${name}`);
  return columnFunctions()
    + fn('_applyBootScreen')
    + fn('_revealBootScreen', 'id, visible')
    + fn('_bootScreenFor', 'hash, pathname, signedIn')
    + fn('_foldBootRail')
    + fn('_bootIsHome', 'frag, pathname')
    + fn('_bootAppIsRunning', 'frag, pathname')
    + pick(/App\.BOOT_ITEM_OVER_MS = \d+;\n/, 'App.BOOT_ITEM_OVER_MS')
    + fn('_bootItemOverAt', 'frag, pathname, search')
    + fn('_bootItemOver', 'frag, pathname, search')
    + fn('_dropBootItemOver');
}

test('a thread\'s link with no room beside the List is the List from the first paint, the thread over it once open', async (t) => {
  // The router keeps a thread's address in #workshop: the page opens it in
  // its column (features/ai/index.tsx openItem), over the List where the
  // column does not fit. There is no page of its own to go to first.
  const branch = APP_JS.match(/if \(parts\[0\] === 'workshop'\) \{[\s\S]*?App\.navigateToAi\(\);/);
  assert.ok(branch, 'the router has its `workshop` branch');
  assert.doesNotMatch(branch[0], /_bootItemRoute|location\.replace\(/, 'no jump to an item\'s page on the way');
  assert.doesNotMatch(APP_JS, /App\._bootItemPage = function|App\._botItemAddress = function/, 'and nothing left that drew one');

  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const boot = bootStepFunctions();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><script src="/bundle.js"></script>
        <style>.hidden{display:none!important}</style></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // In the page: the prerender with the app view after it (the shell's, which
  // this root does not render), app.js's boot step on the address, the first
  // paint, hydration.
  const arrive = (page, { hash }) => page.evaluate(async ({ hash, bootSrc }) => {
    const w = window;
    history.replaceState(null, '', `/${hash}`);
    document.body.innerHTML = `${w.prerender()}<main id="app-view" class="hidden"></main>`;
    const visibility = (w.__usernodeVisibility ||= { visible: Object.create(null), listeners: new Set() });
    const App = {
      REACT_SCREEN_IDS: ['ai-screen'],
      Visibility: { publish(id, on) { visibility.visible[id] = on; for (const fn of [...visibility.listeners]) fn(); } },
      readSessionSnapshot: () => ({ user: { id: 7 } }),
      _railBesideApp: () => false,
      _drawBootChrome: () => {},
    };
    new Function('App', bootSrc)(App);
    App._applyBootScreen();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const look = () => ({
      list: !document.getElementById('ai-screen').classList.contains('hidden'),
      page: !document.getElementById('app-view').classList.contains('hidden'),
      view: document.querySelector('#ai-screen > .dev-ws').getAttribute('data-ws-view'),
      standin: !!document.querySelector('body > [data-boot-standin]'),
    });
    const first = look();
    w.hydrate(document.body);
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { first };
  }, { hash, bootSrc: boot });
  try {
    for (const { width, room } of [{ width: 390, room: false }, { width: 700, room: false }, { width: 1440, room: true }]) {
      const at = `at ${width}px`;
      const tab = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      tab.on('pageerror', (e) => errors.push(e.message));
      // React's development build says so when hydration finds the document
      // drawn otherwise; here nothing at all may disagree.
      tab.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 1200)); });
      await tab.goto(`${base}/`);
      const got = await arrive(tab, { hash: '#workshop/request/audit-garden/21' });
      assert.deepEqual(got.first, { list: true, page: false, view: 'list', standin: room },
        `${at}: the first paint is the List${room ? ', with the column\'s stand-in beside it' : ', which the thread stands over once open'}`);
      // (The List's own cold paint and its hydration are the first test's:
      // this page's harness publishes no visibility to hydrate with.)
      assert.deepEqual(errors.filter((e) => !/hydrat/i.test(e)), [], `${at}: nothing else goes wrong`);
      await tab.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

// AN ITEM'S LINK ON A PHONE IS THE ITEM FROM THE FIRST PAINT (11 Dec 2026,
// App._bootItemOver). An item's own address (what emails and the bell link
// to) opens its project's Workshop with the item in the panel over the list
// where there is no room beside it (always under 768px). The panel is up
// only once the project and the item have loaded; until then a cold load drew the project's page
// under the header (the Workshop's head, then bare ground). The boot step
// now keeps that page undrawn from the first paint, as the panel over it
// shows, and the Workshop takes the mark off once its panel stands there.
test('an item\'s link with no room beside its project\'s list draws nothing of the page under the header from the first paint', async (t) => {
  // Who takes the mark off: the Workshop once its panel is over the list or
  // nothing waits, any route that is not a project's, and the timer.
  const workshop = fs.readFileSync(path.join(FRONTEND, 'src/features/dev-board/workshop/workshop.tsx'), 'utf8');
  assert.match(workshop, /const panelShown = sideOpen && pageShown;\s*useEffect\(\(\) => \{\s*if \(panelShown\) dropBootItemOver\(\);\s*\}, \[panelShown\]\);/, 'the panel open, over the list or beside it, takes it off');
  assert.match(workshop, /if \(!ref \|\| \(ref\.kind !== 'issue' && ref\.kind !== 'proposal' && ref\.kind !== 'gov'\)\) \{ dropThreadCovers\(\); return; \}/, 'and so does nothing waiting to open');
  assert.match(workshop, /function dropThreadCovers\(\): void \{\s*dropBootItemOver\(\);\s*if \(typeof window !== 'undefined'\) \(window as any\)\.PagePlaceholder\?\.drop\?\.\('thread panel'\);\s*\}/,
    'which also takes off the loading placeholder the link was opened with');
  assert.match(APP_JS, /if \(!\/\^#\?app\\\/\/\.test\(arriving\) && !\/\^\\\/app\\\/\/\.test\(String\(location\.pathname \|\| ''\)\)\) App\._dropBootItemOver\?\.\(\);/, 'and a route that is not a project\'s');
  assert.match(APP_JS, /setTimeout\(\(\) => App\._dropBootItemOver\(\), App\.BOOT_ITEM_OVER_MS\);/, 'and the timer, whatever happens');
  assert.match(String(APP_CSS), /html\[data-boot-item-over\] body #app-view > #app-content \{ visibility: hidden; \}/);

  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const boot = bootStepFunctions();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html lang="en" dir="ltr"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/app.css">
      <style>.hidden{display:none!important}</style></head><body></body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // app.js's boot step on `address`, the first paint, then what it drew.
  const arrive = (page, address) => page.evaluate(async ({ address, bootSrc }) => {
    history.replaceState(null, '', address);
    document.documentElement.removeAttribute('data-boot-item-over');
    document.body.innerHTML = '<main id="home-screen"></main>'
      + '<main id="app-view" class="hidden"><div id="app-content"><p id="probe">The project\'s Workshop</p></div></main>';
    const App = {
      REACT_SCREEN_IDS: [],
      Visibility: { publish() {} },
      readSessionSnapshot: () => ({ user: { id: 7 } }),
      _railBesideApp: () => false,
      _drawBootChrome: () => {},
    };
    new Function('App', bootSrc)(App);
    App._applyBootScreen();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const probe = document.getElementById('probe');
    const first = {
      appView: !document.getElementById('app-view').classList.contains('hidden'),
      covered: document.documentElement.hasAttribute('data-boot-item-over'),
      drawn: getComputedStyle(probe).visibility === 'visible',
    };
    App._dropBootItemOver();
    return { first, after: getComputedStyle(probe).visibility === 'visible' };
  }, { address, bootSrc: boot });
  try {
    const cases = [
      // [width, address, covered from the first paint]
      [390, '/#app/audit-garden/dev/issues/21', true],
      [390, '/#app/audit-garden/dev/changes/31/7', true],
      [390, '/app/audit-garden/dev/governance/4', true],
      [767, '/?demo=1#app/audit-garden/dev/proposals/12', true],
      // From 768px the page may have room beside the list: only it knows.
      [900, '/#app/audit-garden/dev/issues/21', false],
      // Since stage 5 of one thread host no `?panel=1` document draws an
      // item's own page: it opens the item on its project's Workshop too.
      [390, '/?panel=1#app/audit-garden/dev/issues/21', true],
      [390, '/#app/audit-garden/workshop', false],
      [390, '/#app/audit-garden/app', false],
      [1440, '/#app/audit-garden/dev/issues/21', false],
    ];
    for (const [width, address, covered] of cases) {
      const at = `${address} at ${width}px`;
      const tab = await browser.newPage({ viewport: { width, height: 844 } });
      const errors = [];
      tab.on('pageerror', (e) => errors.push(e.message));
      await tab.goto(`${base}/`);
      const got = await arrive(tab, address);
      assert.equal(got.first.covered, covered, `${at}: ${covered ? 'the item\'s link is marked' : 'nothing is marked'}`);
      if (got.first.appView) {
        assert.equal(got.first.drawn, !covered, `${at}: the page under the header is ${covered ? 'not drawn' : 'drawn'} on the first paint`);
      }
      if (covered) assert.equal(got.first.appView, true, `${at}: the project's page is the screen, as the router will have it`);
      assert.equal(got.after, true, `${at}: and drawn once the mark is off`);
      assert.deepEqual(errors, [], `${at}: nothing goes wrong`);
      await tab.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Needs you holds its rows\' place from the first paint until they are in, and a refresh or a failed read draws no placeholder over them', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const utilities = compileUtilities();
  const scopeOf = APP_JS.match(/\n  _sessionCacheScope\(\) \{\n[\s\S]*?\n  \},\n/);
  const needs = APP_JS.match(/App\._drawBootNeeds = function _drawBootNeeds\(frag\) \{[\s\S]*?\n\};\n/);
  assert.ok(scopeOf && needs, 'app.js draws the rows on the page its boot step reveals (App._drawBootNeeds)');
  const boot = `Object.assign(App, {${scopeOf[0]}});\n${bootFunctions()}${needs[0]}`;

  // Eight rows of Needs you, of both heights and one of them unread past the
  // sixth, and two threads that wait on somebody else.
  const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
  const app = { slug: 'sample-garden', name: 'Sample garden', icon_url: null, icon_emoji: null };
  const thread = (n, extra = {}) => ({
    threadId: 9000 + n, number: 20 + n, kind: 'work', title: `Sample thread ${n}`, app, change: null, href: `#app/sample-garden/dev/issues/${20 + n}`,
    group: 'sample-garden', what: 'Pick one', at: ago(n), lastAt: ago(n), work: { stage: 'review', line: null }, ...extra,
  });
  const mine = (n) => ({ rootId: 700 + n, threadId: null, title: `Sample private thread ${n}`, app: null, at: ago(n), lastAt: ago(n), unread: 1 });
  const WORK = {
    private: [mine(1), mine(2)], needs: [3, 4, 5, 6, 7].map((n) => thread(n)).concat(thread(8, { unread: 2 })),
    next: [], waiting: [11, 12].map((n) => thread(n, { who: 'jo', work: { stage: 'waiting_for_you', line: null, why: 'detail' } })), live: [],
  };
  let mode = 'answer';
  let held = [];
  const answer = (res, url) => {
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'fail') { res.statusCode = 500; res.end('{}'); return; }
    res.end(JSON.stringify(url === '/api/ai/work' ? WORK : { items: [] }));
  };
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const send = (type, body) => { res.setHeader('Content-Type', type); res.end(body); };
    if (url === '/') {
      send('text/html', `<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/tailwind.css"><script src="/bundle.js"></script></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { send('text/css', APP_CSS); return; }
    if (url === '/tailwind.css') { send('text/css', utilities); return; }
    if (url === '/bundle.js') { send('text/javascript', code); return; }
    if (url === '/api/ai/work' || url === '/api/workshop/needs-feed') {
      if (mode === 'hold') held.push(() => answer(res, url)); else answer(res, url);
      return;
    }
    res.statusCode = 404;
    send('application/json', '{}');
  });
  const release = (as) => { mode = as; const waiting = held; held = []; waiting.forEach((go) => go()); };
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // In the page: what is drawn under Needs you, and where Waiting on someone is.
  const look = (page) => page.evaluate(() => {
    const at = (el) => (el ? Math.round(el.getBoundingClientRect().y * 10) / 10 : null);
    const section = document.querySelector('#ai-board-list [data-board-list-group="needs"]');
    const wait = section.querySelector('[data-needs-wait]');
    return {
      needs: at(section.querySelector('.board-card-head')),
      others: at(document.querySelector('#ai-board-list [data-ai-sheet="others"] .board-card-head')),
      wait: wait ? Math.round(wait.getBoundingClientRect().height) : null,
      // What it costs while the page is drawing the rows: neither a pulse nor a picture.
      moves: wait ? wait.getAnimations({ subtree: true }).length : 0,
      pictures: wait ? ['::before', '::after'].filter((part) => { const at = getComputedStyle(wait, part); return /url\(/.test(at.backgroundImage + at.maskImage + at.webkitMaskImage); }).length : 0,
      rows: [...section.querySelectorAll('[data-ai-row]')].filter((row) => !row.closest('[data-ai-group-rest]')).length,
      retry: !!section.closest('.ai-lists').querySelector('[data-ai-retry]'),
    };
  });
  // The cold load: the prerender, revealed and drawn by the boot step; the first paint; then hydration.
  const arrive = async (page) => {
    await page.goto(`${base}/`);
    await page.evaluate(async (bootSrc) => {
      document.body.innerHTML = window.prerender();
      window.App = { user: { id: 7, username: 'ada' } };
      new Function('App', bootSrc)(window.App);
      window.__usernodeVisibility = { visible: Object.assign(Object.create(null), { 'ai-screen': true }), listeners: new Set() };
      document.getElementById('ai-screen').classList.remove('hidden');
      window.App._drawBootList();
      window.App._drawBootNeeds(location.hash.slice(1));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, boot);
    const first = await look(page);
    await page.evaluate(() => { window.hydrate(document.body); });
    await page.waitForFunction(() => document.querySelector('#ai-screen > .dev-ws')?.getAttribute('data-ws-view') === 'list');
    await page.waitForTimeout(500);
    return first;
  };
  const rowsIn = (page) => page.waitForSelector('#ai-board-list [data-board-list-group="needs"] [data-ai-row]');

  try {
    for (const width of [390, 1280]) {
      const at = `at ${width}px`;
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.addCookies([{ name: 'usernode_api_scope', value: 'c'.repeat(64), url: base }]);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() !== 'error' || /^Failed to load resource/.test(m.text())) return;
        const left = unexplained(m.text());
        if (left) errors.push(left.slice(0, 1200));
      });

      // THE FIRST VISIT: nothing is known, so a few rows, then the rows.
      mode = 'hold';
      const fresh = await arrive(page);
      assert.ok(fresh.wait > 100 && fresh.rows === 0, `${at}, first visit: a few rows stand from the first paint (${fresh.wait}px)`);
      assert.deepEqual([fresh.moves, fresh.pictures], [0, 0], `${at}: they stand still and load no picture, which made the first row late on a slow phone`);
      assert.deepEqual(await look(page), fresh, `${at}, first visit: hydration keeps them`);
      release('answer');
      await rowsIn(page);
      await page.waitForTimeout(500);
      const rows = await look(page);
      assert.deepEqual([rows.wait, rows.rows], [null, 7], `${at}: the six first rows and the unread one, no placeholder left`);

      // THE NEXT VISIT: Waiting on someone does not move, from the first paint to the rows.
      mode = 'hold';
      const paint = await arrive(page);
      assert.ok(paint.wait > 0 && paint.rows === 0, `${at}, next visit: rows stand from the first paint`);
      assert.deepEqual(await look(page), paint, `${at}, next visit: the first paint is the page hydration settles on`);
      release('answer');
      await rowsIn(page);
      await page.waitForTimeout(500);
      const settled = await look(page);
      assert.deepEqual([settled.wait, settled.rows], [null, 7]);
      assert.equal(settled.needs, paint.needs, `${at}: Needs you stays`);
      assert.ok(Math.abs(settled.others - paint.others) <= 1, `${at}: and so does Waiting on someone (${paint.others}px, then ${settled.others}px)`);

      // READ AGAIN, with the answers held back: the rows drawn stay drawn.
      mode = 'hold';
      await page.evaluate(() => { window.dispatchEvent(new Event('homeroom-bot-work-changed')); });
      for (let i = 0; i < 100 && !held.length; i += 1) await page.waitForTimeout(50);
      assert.ok(held.length > 0, `${at}: the lists are being read again`);
      assert.deepEqual(await look(page), settled, `${at}: no placeholder replaces a row`);
      release('answer');

      // A READ THAT FAILS, on a device with no copy of the lists: Try again, and no placeholder under it.
      await page.goto('about:blank');
      const bare = await browser.newContext({ viewport: { width, height: 900 } });
      await bare.addCookies([{ name: 'usernode_api_scope', value: 'd'.repeat(64), url: base }]);
      const broken = await bare.newPage();
      mode = 'hold';
      assert.ok((await arrive(broken)).wait > 0);
      release('fail');
      await broken.waitForSelector('#ai-board-list [data-ai-retry]');
      const failed = await look(broken);
      assert.deepEqual([failed.wait, failed.rows, failed.retry], [null, 0, true], `${at}: Try again, and nothing pretending rows are coming`);
      assert.equal(await broken.evaluate(() => localStorage.getItem('usernode.needs-rows.v1')), null, `${at}: and no number is kept from it`);
      mode = 'answer';
      await broken.click('#ai-board-list [data-ai-retry]');
      await rowsIn(broken);
      await bare.close();
      await context.close();
      assert.deepEqual(errors, [], `${at}: no page or console errors, a hydration mismatch included`);
    }
  } finally {
    held.forEach((go) => go());
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
