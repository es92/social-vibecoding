// One island's blast radius.
//
// ── The hole ───────────────────────────────────────────────────────────
//
// main.tsx hydrates `document.body`, so the React tree IS the document.
// React's answer to an uncaught render or commit error is to unmount the
// root — which here means emptying the page. Reproduced in a browser before
// this was written: one island made to throw took the header, every screen
// and every listener with it, leaving `html`'s background — a black,
// unresponsive screen on a phone in dark mode. Which is how it gets reported.
//
// So: a boundary below the root, per island. A throw then costs that island
// and nothing else, and names itself in `window.UsernodeReact.islandErrors`
// so the next report can say WHICH one.
//
// And it says so (lib/stopped-part.tsx): a page that stopped has a short text
// and a Reload button in its place, a part that is not a page one line at the
// foot of the screen. The second half of this file makes parts of the built
// shell stop in Chromium and looks (skipped, with the reason, where Chromium
// or the built shell is missing).
//
// Run with: node --test tests/island-boundary.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { launch, server, shellBuilt } = require('./lib/fixture-shell');
const { message } = require('./lib/platform-i18n');
const { stopIsland } = require('./lib/stop-island');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const SHELL = read('frontend/src/Shell.tsx');
const PORTALS = read('frontend/src/lib/legacy-portals.tsx');

let mod = null;
const boundary = () => (mod = mod || loadTsx('frontend/src/lib/island-boundary.tsx'));
let stoppedMod = null;
const stopped = () => (stoppedMod = stoppedMod || loadTsx('frontend/src/lib/stopped-part.tsx'));
const TITLE = 'This page stopped because of an error.';

test('the boundary catches, records which island, and renders the fallback', () => {
  const { Island, islandErrors } = boundary();
  const before = islandErrors.length;

  // getDerivedStateFromError is what flips it; componentDidCatch is what
  // makes the failure answerable afterwards.
  assert.deepEqual(Island.getDerivedStateFromError(), { failed: true });

  const inst = new Island({ name: 'HeaderMenu', children: 'live' });
  inst.componentDidCatch(new Error('boom'), { componentStack: '\n  at HeaderMenu' });
  assert.equal(islandErrors.length, before + 1);
  assert.deepEqual(
    { island: islandErrors[before].island, message: islandErrors[before].message },
    { island: 'HeaderMenu', message: 'boom' }
  );

  // Healthy: children, untouched.
  inst.state = { failed: false };
  assert.equal(inst.render(), 'live');
  // Failed: nothing in its place for a part that is no page, unless a caller
  // supplied something.
  inst.state = { failed: true };
  assert.equal(inst.render(), null, 'a part that is not a page is simply absent');
  inst.props = { name: 'HeaderMenu', children: 'live', fallback: 'sorry' };
  assert.equal(inst.render(), 'sorry');
});

test('it renders NO DOM of its own, so the prerender and hydration are unchanged', () => {
  const { Island } = boundary();
  const html = renderToHtml(createElement(Island, { name: 'x' }, createElement('p', null, 'hi')));
  assert.equal(html, '<p>hi</p>', 'no wrapper element around the island');
});

test('the list is published for a bug report to read', () => {
  const SRC = read('frontend/src/lib/island-boundary.tsx');
  assert.match(SRC, /w\.UsernodeReact\.islandErrors = islandErrors;/,
    'window.UsernodeReact.islandErrors names what went, after the console is gone');
  // No retry and no reload: re-rendering the subtree that just threw usually
  // throws again, and a self-reloading page destroys whatever the reader was
  // in the middle of.
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!code.includes('location.reload'), 'the boundary never reloads the page');
  assert.ok(!/setState\(\{ failed: false/.test(code), 'and never retries on its own');
});

test('EVERY island in the Shell is wrapped — none may be added bare', () => {
  // The invariant that decays: someone adds the 25th island and forgets, and
  // the whole document is one throw away again. A bare `<Capitalized />` at
  // the tree's own indentation is what that looks like.
  const bare = [];
  for (const line of SHELL.split('\n')) {
    const m = /^ {6}<([A-Z][A-Za-z0-9]*) \/>$/.exec(line);
    if (m) bare.push(m[1]);
  }
  assert.deepEqual(bare, [], 'these islands render outside any <Island> boundary');

  const wrapped = Array.from(SHELL.matchAll(/<Island name="([A-Za-z0-9]+)"><([A-Za-z0-9]+) \/><\/Island>/g));
  assert.ok(wrapped.length >= 20, `expected the shell's islands to be wrapped, saw ${wrapped.length}`);
  for (const [, name, comp] of wrapped) {
    assert.equal(name, comp, 'the boundary is named for the component it guards');
  }
});

test('each legacy PORTAL is wrapped too, not the map around them', () => {
  // Every runtime-injected region — the dev board, the chat, the topic view,
  // an admin section — arrives through this one map. A boundary around the
  // map would let one of them take all the others down, and then the root.
  assert.match(
    PORTALS,
    /createElement\(Island, \{ name: `portal:\$\{entry\.host\.id \|\| 'anonymous'\}`, host: entry\.host \}, entry\.node\)/,
    'the boundary is inside the per-entry createPortal call'
  );
});

// ── What stands in its place ──────────────────────────────────────────

/** The names in an array literal of public/js/app.js. */
function routerIds(name) {
  const m = new RegExp(`(?<![A-Z_])${name}:\\s*\\[([\\s\\S]*?)\\]`).exec(read('public/js/app.js'));
  return [...m[1].replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

test('every island in the Shell is a page, a part the line speaks for, or silent on purpose', () => {
  const { STOPPED_PAGES, STOPPED_SAID, STOPPED_SILENT } = stopped();
  const names = [...SHELL.matchAll(/<Island name="([A-Za-z0-9]+)">/g)].map((m) => m[1]);
  assert.ok(names.length >= 30);
  for (const name of names) {
    const lists = [name in STOPPED_PAGES, STOPPED_SAID.has(name), STOPPED_SILENT.has(name)].filter(Boolean).length;
    assert.equal(lists, 1, `${name} is in exactly one list of lib/stopped-part.tsx: say what a person sees when it stops`);
  }
  for (const name of [...Object.keys(STOPPED_PAGES), ...STOPPED_SAID, ...STOPPED_SILENT]) {
    assert.ok(names.includes(name), `${name} is an island of the Shell`);
  }
});

test('a stopped page keeps its root: the same id, with the same owner of its `hidden`', () => {
  const { STOPPED_PAGES, ROUTER_ROOTS, stoppedInPlace } = stopped();
  const ids = Object.values(STOPPED_PAGES);
  const screens = routerIds('SCREEN_IDS');
  const store = routerIds('REACT_SCREEN_IDS');
  for (const id of [...screens, ...store]) assert.ok(ids.includes(id), `${id} is a page's root, and has its text`);
  assert.deepEqual([...ROUTER_ROOTS].sort(), screens.filter((id) => !store.includes(id)).sort(),
    'the roots the router toggles itself are the ones its visibility store does not hold');
  for (const [name, id] of Object.entries(STOPPED_PAGES)) {
    const html = renderToHtml(stoppedInPlace(name));
    assert.match(html, new RegExp(`^<(?:main|div)[^>]* id="${id}"`), `${name} stands in #${id}`);
    assert.match(html, /^<[^>]* class="hidden /, 'hidden until its owner shows it: a page that stopped unseen covers nothing');
    assert.equal(html.match(/role="alert"/g).length, 1, 'said once');
    assert.ok(html.includes(TITLE) && /<button[^>]*data-stopped-reload/.test(html));
  }
  assert.equal(stoppedInPlace('PlatformHeader'), null, 'and a part that is not a page leaves no box where it was');
});

test('its words need no catalog: the English is in the code, and is the catalog\'s', () => {
  const { stoppedInPlace, stoppedWords } = stopped();
  const had = globalThis.PlatformI18n;
  const words = {
    page: 'core:stopped.page.title', pageDetail: 'core:stopped.page.detail', region: 'core:stopped.region.title',
    notice: 'core:stopped.notice.text', reload: 'core:stopped.action.reload', dismiss: 'core:stopped.action.dismiss',
  };
  assert.deepEqual(Object.keys(stoppedWords).sort(), Object.keys(words).sort());
  try {
    const noAnswer = [undefined, {}, { t: () => { throw new Error('no catalog'); } }, { t: () => '' }, { t: (id) => id }, { t: (id) => id.split(':')[1] }];
    for (const catalog of noAnswer) {
      globalThis.PlatformI18n = catalog;
      for (const [key, id] of Object.entries(words)) assert.equal(stoppedWords[key](), message(id), id);
      assert.ok(renderToHtml(stoppedInPlace('MessagesScreen')).includes(TITLE));
    }
    globalThis.PlatformI18n = { t: (id) => `[${id}]` };
    assert.ok(renderToHtml(stoppedInPlace('MessagesScreen')).includes('[core:stopped.page.title]'), 'the language in use, where it has the words');
  } finally {
    globalThis.PlatformI18n = had;
  }
});

test('Reload is on the press alone, and the start-up check leaves a stopped page be', () => {
  const src = read('frontend/src/lib/stopped-part.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(src.match(/location\.reload/g).length, 1);
  assert.match(src, /onClick=\{\(\) => \{ window\.location\.reload\(\); \}\}/);
  assert.doesNotMatch(src, /setTimeout|setInterval|fetch\(/, 'no timer and no read');

  // lib/boot-recovery.ts loads a fresh copy when no page came up. A stopped
  // page has a root with something in it, so it is not one of those.
  const { shellCameUp } = loadTsx('frontend/src/lib/boot-recovery.ts');
  const win = { App: {}, __unBoot: { steps: [{ step: 'hydrate' }], errors: [] } };
  const doc = (roots) => ({ body: { __reactContainer$x: {} }, documentElement: {}, querySelectorAll: () => roots });
  assert.equal(shellCameUp(doc([]), win).ok, false, 'with its root gone, it read as a start-up that failed');
  assert.equal(shellCameUp(doc([{ classList: { contains: () => false }, innerText: TITLE }]), win).ok, true);
});

// ── In a browser ──────────────────────────────────────────────────────

const LOOKS = [
  { name: 'phone, light', width: 390, colorScheme: 'light', dir: 'ltr' },
  { name: 'phone, dark, right to left', width: 390, colorScheme: 'dark', dir: 'rtl' },
  { name: 'computer, dark', width: 1280, colorScheme: 'dark', dir: 'ltr' },
  { name: 'computer, light, right to left', width: 1280, colorScheme: 'light', dir: 'rtl' },
];

// Four cases at a time: most of one is the shell starting.
test('a page or a part made to stop, in Chromium', { timeout: 150000, concurrency: 4 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { srv, wss } = server(new Map(), [], []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  t.after(async () => { await browser.close(); wss.close(); srv.close(); });

  /** A page of the shell, with how many documents it has loaded. */
  async function open(look, hash) {
    const phone = look.width < 768;
    const ctx = await browser.newContext({
      viewport: { width: look.width, height: 844 }, isMobile: phone, hasTouch: phone, colorScheme: look.colorScheme, serviceWorkers: 'block',
    });
    ctx.setDefaultTimeout(12000);
    const page = await ctx.newPage();
    const seen = { loads: 0, errors: [] };
    page.on('domcontentloaded', () => { seen.loads += 1; });
    page.on('pageerror', (err) => seen.errors.push(err.message));
    await page.goto(`${base}/?demo=1${hash}`);
    await page.waitForFunction(() => window.App && window.App.user && window.UsernodeReact, null, { timeout: 20000 });
    if (look.dir === 'rtl') await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    return { ctx, page, seen };
  }

  /** What the page's stopped text looks like now. */
  const look = (page) => page.evaluate(() => {
    const el = document.querySelector('main[data-stopped]');
    const shown = !!el && el.getClientRects().length > 0;
    const box = shown && el.querySelector('[role="alert"]').getBoundingClientRect();
    const clear = shown && [...el.querySelectorAll('p, button')].every((one) => {
      const r = one.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.left >= 0 && r.right <= innerWidth && one.contains(top);
    });
    return {
      shown, clear,
      // Against what it stands in, inside the root: the root's own box runs under the sidebar.
      middle: shown ? Math.round(Math.abs(box.left + box.right - el.firstElementChild.getBoundingClientRect().left - el.firstElementChild.getBoundingClientRect().right) / 2) : null,
      upright: shown ? Math.round(Math.abs(box.top + box.bottom - el.getBoundingClientRect().top - el.getBoundingClientRect().bottom + parseFloat(getComputedStyle(el).paddingBottom)) / 2) : null,
      fills: shown && Math.abs(el.getBoundingClientRect().bottom - innerHeight) <= 1,
      pages: [...document.querySelectorAll('[id$="-screen"], #app-view')].filter((one) => one.getClientRects().length).map((one) => one.id),
    };
  });

  const looks = LOOKS.map((at) => t.test(`a page, ${at.name}`, async () => {
    const { ctx, page, seen } = await open(at, '#settings');
    try {
      await page.locator('#settings-screen').waitFor({ state: 'visible' });
      assert.equal(await page.locator('[data-stopped], #stopped-notice').count(), 0, 'a page that works holds none of it');

      assert.equal(await page.evaluate(stopIsland, 'SettingsScreen'), true);
      const text = page.locator('#settings-screen[data-stopped]');
      await text.waitFor({ state: 'visible' });
      assert.equal(await text.innerText().then((s) => s.replace(/\s+/g, ' ')),
        `${TITLE} ${message('core:stopped.page.detail')} ${message('core:stopped.action.reload')}`);
      // On a computer the browser holds the entering page's picture over it for a moment.
      let now = await look(page);
      for (let i = 0; i < 60 && !now.clear; i += 1) { await page.waitForTimeout(50); now = await look(page); }
      assert.deepEqual(now.pages, ['settings-screen'], 'in the page\'s place, and only there');
      assert.ok(now.clear, 'its words and its button are in the window, with nothing over them');
      assert.ok(now.fills, 'the page is as tall as the screen, as the page it stands for was');
      assert.ok(now.middle <= 1 && now.upright <= 1, `in the middle of the page (${now.middle}px across, ${now.upright}px down)`);
      assert.ok(await page.locator('#platform-tabs').isVisible(), 'the tabs are still there');
      assert.equal(await page.getByRole('alert').count(), 1, 'a screen reader is told once');
      assert.equal(await page.locator('#stopped-notice').count(), 0, 'and the line for the other parts stays away');
      assert.deepEqual(await page.evaluate(() => window.UsernodeReact.islandErrors.map((e) => e.island)), ['SettingsScreen']);

      // Another page, and back.
      await page.evaluate(() => { location.hash = '#messages'; });
      await page.locator('#messages-screen').waitFor({ state: 'visible' });
      assert.deepEqual(await look(page).then(({ shown, pages }) => ({ shown, pages })), { shown: false, pages: ['messages-screen'] });
      await page.evaluate(() => { location.hash = '#settings'; });
      await text.waitFor({ state: 'visible' });

      // By keyboard: the button is reached with Tab, and Enter reloads.
      assert.equal(seen.loads, 1, 'nothing reloaded by itself');
      await page.evaluate(() => { document.activeElement?.blur?.(); });
      await text.locator('p').first().click();
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => document.activeElement?.matches('[data-stopped-reload]')), 'Tab goes to Reload');
      await Promise.all([page.waitForEvent('domcontentloaded'), page.keyboard.press('Enter')]);
      await page.locator('#settings-screen:not([data-stopped])').waitFor({ state: 'visible', timeout: 20000 });
      assert.equal(seen.loads, 2);
      assert.deepEqual(seen.errors, []);
    } finally {
      await ctx.close();
    }
  }));

  const hidden = t.test('a page that stopped while another was on screen covers nothing, and says it when it is opened', async () => {
    const { ctx, page, seen } = await open(LOOKS[0], '#settings');
    try {
      await page.locator('#settings-screen').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(stopIsland, 'MessagesScreen'), true);
      assert.deepEqual(await look(page).then(({ shown, pages }) => ({ shown, pages })), { shown: false, pages: ['settings-screen'] });
      assert.equal(await page.getByRole('alert').count(), 0);
      await page.evaluate(() => { location.hash = '#messages'; });
      await page.locator('#messages-screen[data-stopped]').waitFor({ state: 'visible' });
      assert.deepEqual((await look(page)).pages, ['messages-screen']);
      assert.equal(seen.loads, 1);
      assert.deepEqual(seen.errors, []);
    } finally {
      await ctx.close();
    }
  });

  const linked = t.test('a page that stopped takes off the loading placeholder a link was opened on', async () => {
    const { ctx, page, seen } = await open(LOOKS[0], '#messages');
    try {
      await page.locator('#messages-screen').waitFor({ state: 'visible' });
      for (const [island, name, hash] of [['ProfileScreen', 'profile', '#profile'], ['LeaderboardScreen', 'leaderboard', '#leaderboard'], ['SettingsScreen', 'settings', '#settings/account']]) {
        assert.equal(await page.evaluate(stopIsland, island), true);
        assert.equal(await page.evaluate((h) => { window.PagePlaceholder.show(window.PagePlaceholder.pageOf(h)); return window.PagePlaceholder.up(); }, hash), name);
        await page.evaluate((h) => { location.hash = h; }, hash);
        await page.locator(`#${name}-screen[data-stopped]`).waitFor({ state: 'visible' });
        await page.waitForFunction(() => !document.documentElement.hasAttribute('data-page-placeholder'));
        await page.locator(`#${name}-screen [data-stopped-reload]`).click({ trial: true, timeout: 5000 });
      }
      assert.deepEqual(seen.errors, []);
    } finally {
      await ctx.close();
    }
  });

  const projects = ['portal:dev-workshop', 'portal:app-content', 'AppViewIsland'].map((part) => (
    t.test(`a project's page with a thread open beside it (${part})`, async () => {
      const { ctx, page, seen } = await open(LOOKS[2], '#app/alpha/dev/changes/900143');
      try {
        const thread = page.locator('body > .dev-ws-side');
        await thread.waitFor({ state: 'visible', timeout: 20000 });
        // Its address is written a moment after it is drawn. On a busy machine
        // that can fail to come, which is not this test's: it asks only that
        // the address there is does not move.
        await page.waitForFunction(() => /\/dev\/changes\/900143\b/.test(location.pathname), null, { timeout: 5000 }).catch(() => {});
        const at = await page.evaluate(() => location.pathname);
        assert.equal(await page.evaluate(stopIsland, part), true);
        // The Workshop draws the thread into <body>, over the page.
        await page.locator('#app-view[data-stopped="page"], #app-view [data-stopped="page"]').waitFor({ state: 'visible' });
        await thread.waitFor({ state: 'detached' });
        await page.locator('[data-stopped-reload]').click({ trial: true, timeout: 5000 });
        assert.equal(await page.getByRole('alert').count(), 1);
        assert.equal(await page.evaluate(() => location.pathname), at, 'the address stays the thread\'s, for Reload to open it again');
        assert.equal(seen.loads, 1);
        assert.deepEqual(seen.errors, []);
      } finally {
        await ctx.close();
      }
    })
  ));
  const line = t.test('a part that is not a page: one line, until it is closed', async () => {
    const { ctx, page, seen } = await open(LOOKS[1], '#settings');
    try {
      await page.locator('#settings-screen').waitFor({ state: 'visible' });
      const line = page.locator('#stopped-notice');
      assert.equal(await page.evaluate(stopIsland, 'OnboardingTour'), true);
      assert.equal(await line.count(), 0, 'nobody misses the tour');

      assert.equal(await page.evaluate(stopIsland, 'Dialogs'), true);
      await line.waitFor({ state: 'visible' });
      assert.equal(await line.locator('span').first().innerText(), message('core:stopped.notice.text'));
      assert.equal(await page.getByRole('alert').count(), 1);
      const box = await line.boundingBox();
      const tabs = await page.locator('#platform-tabs').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 390, 'inside the window');
      assert.ok(box.y + box.height <= tabs.y, 'above the tab bar');
      assert.ok(await page.locator('#settings-screen').isVisible(), 'the page stays');

      await line.locator('[data-stopped-dismiss]').click();
      assert.equal(await line.count(), 0);
      assert.equal(await page.evaluate(stopIsland, 'PlatformHeader'), true);
      await line.waitFor({ state: 'visible' });
      await Promise.all([page.waitForEvent('domcontentloaded'), line.locator('[data-stopped-reload]').click()]);
      assert.equal(seen.loads, 2);
      assert.deepEqual(seen.errors, []);
    } finally {
      await ctx.close();
    }
  });

  await Promise.all([...looks, hidden, linked, ...projects, line]);
});
