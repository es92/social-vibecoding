// The boot's way back: a shell that opens blank asks for a fresh copy once.
//
// The structural judgement, the two loop guards, the skips, and the address
// cleanup are all pure or window-driven, so the whole module runs here with a
// stub window and document and no browser. The service worker's half of the
// contract (a `fresh-shell` navigation is bypassed) is pinned in
// tests/pwa-sw-classify.test.js. One case runs the built shell in Chromium;
// it is skipped, with the reason, where Chromium cannot launch or the shell
// has not been built (npm run ensure:shell).
//
// Run with: node --test tests/boot-recovery.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const MODULE = 'frontend/src/lib/boot-recovery.ts';
const KEY = 'sv:boot-recovery';

/** A screen root as the snapshot's "screens shown" line sees it. */
function screen({ id = 'home-screen', text = '', hidden = false, content = false, classes = [] } = {}) {
  return {
    id,
    hidden,
    classList: { contains: (name) => classes.includes(name) },
    innerText: text,
    querySelector: () => (content ? {} : null),
  };
}

function memoryStorage(initial = {}) {
  const values = { ...initial };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null),
    setItem: (key, value) => { values[key] = String(value); },
    values,
  };
}

function bootModule(stubs) {
  return loadTsx(MODULE, stubs ? { stubs } : {});
}

/**
 * One stub document/window pair. `install()` returns the captured timers,
 * listeners and window so a test can drive exactly one check.
 */
function fixture({
  doc = {},
  window: winOverrides = {},
  top,
  screens,
  storage = memoryStorage(),
} = {}) {
  const timers = [];
  const listeners = { window: {}, document: {} };
  const replaced = [];
  const replaceState = [];
  const document = {
    readyState: 'complete',
    visibilityState: 'visible',
    body: { __reactContainer$abc123: {} },
    documentElement: { classList: { contains: () => false } },
    querySelectorAll: () => (screens === undefined ? [screen({ text: 'Welcome home' })] : screens),
    addEventListener: (type, listener) => { listeners.document[type] = listener; },
    ...doc,
  };
  const window = {
    navigator: { onLine: true },
    sessionStorage: storage,
    location: {
      href: 'https://homeroom.example/#home',
      replace: (url) => replaced.push(url),
    },
    history: { replaceState: (data, title, url) => replaceState.push(url) },
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    addEventListener: (type, listener) => { listeners.window[type] = listener; },
    __unBoot: { errors: [], steps: [{ step: 'hydrate', at: 12 }] },
    App: {},
    document,
    ...winOverrides,
  };
  window.top = top === undefined ? window : top;
  return { window, document, timers, listeners, replaced, replaceState, storage };
}

// ── What "came up" means ───────────────────────────────────────────────

test('a hydrated shell with a shown screen of text came up', () => {
  const { shellCameUp } = bootModule();
  const { window, document } = fixture();
  assert.deepEqual(shellCameUp(document, window), { ok: true });
});

test('each structural failure has its own reason', () => {
  const { shellCameUp } = bootModule();

  const noHydrate = fixture();
  noHydrate.window.__unBoot.steps = [{ step: 'registerServiceWorker', at: 3 }];
  assert.deepEqual(shellCameUp(noHydrate.document, noHydrate.window),
    { ok: false, reason: 'not-hydrated' });

  const notAdopted = fixture();
  notAdopted.document.body = { someOtherKey: true };
  assert.deepEqual(shellCameUp(notAdopted.document, notAdopted.window),
    { ok: false, reason: 'not-hydrated' });

  const noApp = fixture({ window: { App: undefined } });
  assert.deepEqual(shellCameUp(noApp.document, noApp.window),
    { ok: false, reason: 'no-app' });

  const noScreen = fixture({ screens: [screen({ text: 'home', hidden: true })] });
  assert.deepEqual(shellCameUp(noScreen.document, noScreen.window),
    { ok: false, reason: 'no-screen' });

  const hiddenClass = fixture({ screens: [screen({ text: 'home', classes: ['hidden'] })] });
  assert.deepEqual(shellCameUp(hiddenClass.document, hiddenClass.window),
    { ok: false, reason: 'no-screen' });

  const empty = fixture({ screens: [screen({ text: '   ' })] });
  assert.deepEqual(shellCameUp(empty.document, empty.window),
    { ok: false, reason: 'empty-screen' });
});

test('a skeleton, an iframe or any drawn element counts as content', () => {
  const { shellCameUp } = bootModule();
  const skeleton = fixture({ screens: [screen({ text: '', content: true })] });
  assert.deepEqual(shellCameUp(skeleton.document, skeleton.window), { ok: true });

  // One empty screen beside a drawn one is still a shell that came up.
  const mixed = fixture({ screens: [screen({ text: '' }), screen({ id: 'messages-screen', text: 'hi' })] });
  assert.deepEqual(shellCameUp(mixed.document, mixed.window), { ok: true });
});

// ── The recovery itself ────────────────────────────────────────────────

test('a blank shell is remembered, recorded and replaced once with a fresh copy', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture({ screens: [] });

  installBootRecovery(f.window);
  assert.equal(f.timers.length, 1, 'the start-up check is scheduled once');
  assert.equal(f.timers[0].ms, 4000, 'a few seconds after load');

  f.timers[0].fn();
  // 14 Dec 2026: blank at one instant is looked at again before anything is
  // replaced (a screen being opened is shown empty for a moment).
  assert.equal(f.replaced.length, 0, 'not at the first look');
  assert.equal(f.storage.values[KEY], undefined, 'nothing is remembered yet');
  assert.equal(f.timers.length, 2, 'a second look is scheduled');
  assert.equal(f.timers[1].ms, 1500, 'a moment later');
  f.timers[1].fn();

  const marker = JSON.parse(f.storage.values[KEY]);
  assert.equal(marker.reason, 'no-screen');
  assert.equal(typeof marker.at, 'number');

  const recorded = f.window.__unBoot.errors.filter((e) => e.step === 'recovery');
  assert.equal(recorded.length, 1);
  assert.match(recorded[0].message, /shell did not come up \(no-screen\); loading a fresh copy/);

  assert.equal(f.replaced.length, 1);
  const target = new URL(f.replaced[0]);
  assert.ok(target.searchParams.has('fresh-shell'), 'asks for a copy the worker cannot answer');
  assert.equal(target.hash, '#home', 'the address keeps its place');
});

test('a stored marker, or a load that already carried fresh-shell, never replaces', () => {
  const { installBootRecovery } = bootModule();

  const marked = fixture({
    screens: [],
    storage: memoryStorage({ [KEY]: JSON.stringify({ at: 1, reason: 'no-screen' }) }),
  });
  installBootRecovery(marked.window);
  marked.timers[0].fn();
  assert.equal(marked.replaced.length, 0);

  const fresh = fixture({ screens: [] });
  fresh.window.location.href = 'https://homeroom.example/?fresh-shell=123#home';
  installBootRecovery(fresh.window);
  fresh.timers[0].fn();
  assert.equal(fresh.replaced.length, 0, 'the fresh copy is judged, never replaced again');
});

test('a page that cannot remember the attempt does not replace, and still records it', () => {
  const { installBootRecovery } = bootModule();

  const refuses = fixture({ screens: [] });
  refuses.storage.setItem = () => { throw new Error('quota'); };
  installBootRecovery(refuses.window);
  refuses.timers[0].fn();
  refuses.timers[1].fn();
  assert.equal(refuses.replaced.length, 0);
  assert.match(refuses.window.__unBoot.errors[0].message,
    /could not remember the attempt, so not reloading/);

  const unreadable = fixture({ screens: [] });
  Object.defineProperty(unreadable.window, 'sessionStorage', {
    get() { throw new Error('storage blocked'); },
  });
  installBootRecovery(unreadable.window);
  unreadable.timers[0].fn();
  assert.equal(unreadable.replaced.length, 0);
});

test('offline, hidden, framed or in the side panel: no check leaves a trace', () => {
  const { installBootRecovery } = bootModule();

  const offline = fixture({ screens: [], window: { navigator: { onLine: false } } });
  installBootRecovery(offline.window);
  offline.timers[0].fn();
  assert.equal(offline.replaced.length, 0);
  assert.equal(offline.window.__unBoot.errors.length, 0);

  const hidden = fixture({ screens: [], doc: { visibilityState: 'hidden' } });
  installBootRecovery(hidden.window);
  hidden.timers[0].fn();
  assert.equal(hidden.replaced.length, 0);

  const framed = fixture({ screens: [], top: {} });
  installBootRecovery(framed.window);
  framed.timers[0].fn();
  assert.equal(framed.replaced.length, 0);

  const panelModule = bootModule({
    './side-panel-mode': { isEmbeddedPanel: () => true, EMBEDDED_PANEL_CLASS: 'in-side-panel' },
  });
  const panel = fixture({ screens: [] });
  panelModule.installBootRecovery(panel.window);
  panel.timers[0].fn();
  assert.equal(panel.replaced.length, 0);
});

test('a screen shown empty for a moment (one being opened) is looked at again and left alone', () => {
  // 14 Dec 2026: a link from All workshop threads to another project's
  // thread shows the app view empty while that project loads. A check that
  // landed there replaced the page at that address, and the thread was lost.
  const { installBootRecovery } = bootModule();
  let shown = [screen({ id: 'app-view' })];
  const f = fixture({ doc: { querySelectorAll: () => shown } });
  installBootRecovery(f.window);
  f.timers[0].fn();
  assert.equal(f.timers.length, 2, 'blank at the first look: a second one is scheduled');
  shown = [screen({ id: 'app-view', text: 'Workshop' })];
  f.timers[1].fn();
  assert.equal(f.replaced.length, 0, 'up at the second look: left alone');
  assert.equal(f.window.__unBoot.errors.length, 0, 'nothing recorded');
  assert.equal(f.storage.values[KEY], undefined, 'nothing remembered, so a real blank later still gets its fresh copy');
});

test('an app view empty while its project is read is looked at again, not replaced', () => {
  // 26 Dec 2026: #general's address opens Homeroom's Hub after the Messages
  // screen. The Hub draws once the project and then its board are read; both
  // looks fell in that time, and the page was replaced and came back on the
  // Workshop.
  const { installBootRecovery } = bootModule();
  let shown = [screen({ id: 'app-view' })];
  const f = fixture({
    doc: { querySelectorAll: () => shown },
    window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: { _devDataInflight: null } },
  });
  installBootRecovery(f.window);
  for (let look = 0; look < 3; look += 1) f.timers[look].fn();
  f.window.App._appLoad = null;
  f.window.AppView._devDataInflight = Promise.resolve();
  for (let look = 3; look < 6; look += 1) f.timers[look].fn();
  assert.equal(f.timers.length, 7, 'every look schedules the next one');
  assert.equal(f.timers[6].ms, 1500);
  assert.equal(f.replaced.length, 0);
  assert.equal(f.window.__unBoot.errors.length, 0, 'nothing recorded');

  f.window.AppView._devDataInflight = null;
  shown = [screen({ id: 'app-view', text: 'Hub' })];
  f.timers[6].fn();
  assert.equal(f.timers.length, 7, 'drawn: no further look');
  assert.equal(f.replaced.length, 0);
  assert.equal(f.storage.values[KEY], undefined, 'a real blank later still gets its fresh copy');
});

test('an app view still empty after its project\'s reads have ended is replaced after two looks', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture({
    screens: [screen({ id: 'app-view' })],
    window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: { _devDataInflight: null } },
  });
  installBootRecovery(f.window);
  f.timers[0].fn();
  f.window.App._appLoad = null;
  f.timers[1].fn();
  assert.equal(f.replaced.length, 0, 'the look during the read does not count as the first one');
  f.timers[2].fn();
  assert.equal(f.replaced.length, 1);
  assert.equal(JSON.parse(f.storage.values[KEY]).reason, 'empty-screen');
});

test('a project read that never ends does not switch the recovery off: replaced after 30 s of waiting', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture({
    screens: [screen({ id: 'app-view' })],
    window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: { _devDataInflight: null } },
  });
  installBootRecovery(f.window);
  let waited = 0;
  for (let look = 0; look < 100 && !f.replaced.length; look += 1) {
    waited += f.timers[look].ms;
    f.timers[look].fn();
  }
  assert.equal(f.replaced.length, 1);
  assert.equal(waited, 4000 + 30_000 + 1500, 'the start-up look, the wait for the two reads, the second look');
  assert.equal(JSON.parse(f.storage.values[KEY]).reason, 'empty-screen');
});

test('a read on its way excuses an empty screen only, not a shell that never came up', () => {
  // Nothing shown, code that never loaded, a page React never took over: as
  // before, replaced at the second look, whatever is being read.
  const { installBootRecovery } = bootModule();
  const reading = { _devDataInflight: Promise.resolve() };
  const notStarted = {
    'no-screen': { screens: [], window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: reading } },
    'no-app': { window: { App: undefined, AppView: reading } },
    'not-hydrated': { doc: { body: {} }, window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: reading } },
  };
  for (const [reason, stubs] of Object.entries(notStarted)) {
    const f = fixture(stubs);
    installBootRecovery(f.window);
    f.timers[0].fn();
    f.timers[1].fn();
    assert.equal(f.replaced.length, 1, reason);
    assert.equal(JSON.parse(f.storage.values[KEY]).reason, reason);
  }
});

test('the two reads the recovery waits for keep their names and are cleared when they end', () => {
  // Read by name from the module: set before the read is waited for, cleared
  // whichever way it ends.
  const app = read('public/js/app.js');
  assert.match(app, /App\._appLoad = load;[\s\S]*?try \{[\s\S]*?await load\.promise;[\s\S]*?\} finally \{\s*if \(App\._appLoad === load\) App\._appLoad = null;/);
  const view = read('public/js/app-view.js');
  assert.match(view, /const clear = \(\) => \{\s*if \(AppView\._devDataInflight === run\) \{\s*AppView\._devDataInflight = null;/);
  assert.match(view, /\(ok\) => \{ clear\(\); return ok; \},\s*\(err\) => \{ clear\(\); throw err; \}/);
  assert.match(view, /AppView\._devDataInflight = run;/);
});

test('an empty screen under its loading placeholder is waited for, and only a blank one after it is replaced', () => {
  // A link's page on a slow connection: its first reads take longer than
  // both looks, and the reload threw away what had arrived.
  const { installBootRecovery } = bootModule();
  let placeholder = true;
  const f = fixture({
    screens: [screen({ id: 'app-view' })],
    doc: { documentElement: { hasAttribute: (name) => name === 'data-page-placeholder' && placeholder } },
  });
  installBootRecovery(f.window);
  for (let i = 0; i < 5; i += 1) f.timers[i].fn();
  assert.equal(f.replaced.length, 0, 'the placeholder is up: still loading');
  assert.equal(f.timers.length, 6, 'and looked at again each time');
  placeholder = false;
  f.timers[5].fn();
  assert.equal(f.replaced.length, 0, 'off, and blank at the first look');
  f.timers[6].fn();
  assert.equal(f.replaced.length, 1, 'still blank a moment later: a shell that never came up');
});

test('a placeholder that goes while its project is still being read does not end the wait', () => {
  // The two waits meet on a link's page: its placeholder comes off (its own
  // limit is 20 s) with the project's reads still running. It is replaced only
  // when nothing is left to wait for and it is still empty.
  const { installBootRecovery } = bootModule();
  let placeholder = true;
  const f = fixture({
    screens: [screen({ id: 'app-view' })],
    doc: { documentElement: { hasAttribute: (name) => name === 'data-page-placeholder' && placeholder } },
    window: { App: { _appLoad: { slug: 'staging-demo-app' } }, AppView: { _devDataInflight: null } },
  });
  installBootRecovery(f.window);
  let look = 0;
  const looks = (n) => { for (let i = 0; i < n; i += 1) { f.timers[look].fn(); look += 1; } };
  looks(3);
  assert.equal(f.replaced.length, 0, 'the placeholder is up');
  placeholder = false;
  looks(3);
  assert.equal(f.replaced.length, 0, 'the placeholder is off, the project is still being read');
  f.window.App._appLoad = null;
  f.window.AppView._devDataInflight = Promise.resolve();
  looks(3);
  assert.equal(f.replaced.length, 0, 'its board is still being read');
  f.window.AppView._devDataInflight = null;
  looks(1);
  assert.equal(f.replaced.length, 0, 'everything has ended: blank at the first look');
  looks(1);
  assert.equal(f.replaced.length, 1, 'and still blank at the second');
  assert.equal(JSON.parse(f.storage.values[KEY]).reason, 'empty-screen');
});

test('a healthy shell is checked and left alone', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture();
  installBootRecovery(f.window);
  f.timers[0].fn();
  assert.equal(f.timers.length, 1, 'no second look');
  assert.equal(f.replaced.length, 0);
  assert.equal(f.window.__unBoot.errors.length, 0);
  assert.equal(f.storage.values[KEY], undefined, 'nothing is written');
});

// ── The fresh copy's own start ─────────────────────────────────────────

test('a load carrying fresh-shell cleans the address and says what it followed', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture({
    screens: [],
    storage: memoryStorage({ [KEY]: JSON.stringify({ at: 1, reason: 'empty-screen' }) }),
  });
  f.window.location.href = 'https://homeroom.example/?a=1&fresh-shell=123#home';

  installBootRecovery(f.window);

  assert.equal(f.replaceState.length, 1);
  assert.equal(f.replaceState[0], '/?a=1#home', 'only fresh-shell is dropped; the rest stays');

  const recorded = f.window.__unBoot.errors.filter((e) => e.step === 'recovery');
  assert.equal(recorded.length, 1);
  assert.match(recorded[0].message, /fresh copy loaded after: empty-screen/);
});

// ── Back in the foreground ─────────────────────────────────────────────

test('several returns in a row collapse into one check', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture({ screens: [], doc: { readyState: 'interactive' } });

  installBootRecovery(f.window);
  assert.equal(f.timers.length, 0, 'the load event has not fired yet');

  f.listeners.window.load();
  assert.equal(f.timers.length, 1);
  assert.equal(f.timers[0].ms, 4000);

  const timer = f.timers[0];
  f.listeners.document.visibilitychange({});
  f.listeners.document.visibilitychange({});
  f.listeners.window.pageshow({ persisted: true });
  assert.equal(f.timers.length, 1, 'the pending timer absorbs the burst');

  timer.fn();
  f.timers[f.timers.length - 1].fn();
  assert.equal(f.replaced.length, 1);
});

test('a return after the start-up check schedules a new check', () => {
  const { installBootRecovery } = bootModule();
  const f = fixture();

  installBootRecovery(f.window);
  f.timers[0].fn();
  assert.equal(f.replaced.length, 0);

  f.listeners.document.visibilitychange({});
  assert.equal(f.timers.length, 2);
  assert.equal(f.timers[1].ms, 2000, 'a couple of seconds after the return');
});

// ── Source guards ──────────────────────────────────────────────────────

test('main.tsx arms the recovery after hydration', () => {
  const main = read('frontend/src/main.tsx');
  const hydrate = main.indexOf("bootStep('hydrate'");
  const recovery = main.indexOf("bootStep('installBootRecovery'");
  assert.ok(hydrate > 0, 'hydration is still the step this follows');
  assert.ok(recovery > hydrate, 'installed after hydration');
  assert.match(main, /installBootRecovery\(\)/);
});

test('boot-recovery records and warns, never console.error', () => {
  // A console.error on any route fails the platform's proposal checks; the
  // header explains this, so strip comments before scanning.
  const source = read(MODULE)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(source, /console\.error\s*\(/);
  assert.match(source, /console\.warn\s*\(/);
});

// ── In the built shell ─────────────────────────────────────────────────

test('a project whose reads outlast both looks opens where its link led, in the same page', { timeout: 60_000 }, async (t) => {
  // As #general's address does: a page that is up opens a project's
  // Discussion (App.openDiscussionInHub), and the project's reads are slow.
  // Replaced, the page came back at the project's bare address, which opens
  // its Workshop.
  const { launch, server, shellBuilt, until } = require('./lib/fixture-shell');
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const sockets = [];
  const { srv, wss } = server(new Map(), sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    // The project's own read, then its board's: each held until let go.
    const gate = () => { const g = { reads: 0 }; g.open = new Promise((resolve) => { g.release = resolve; }); return g; };
    const record = gate();
    const board = gate();
    await page.route((url) => url.pathname.startsWith('/api/apps/alpha'), async (route) => {
      const held = new URL(route.request().url()).pathname === '/api/apps/alpha' ? record : board;
      held.reads += 1;
      await held.open;
      await route.continue();
    });
    const documents = [];
    page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url()); });
    await page.goto(`http://127.0.0.1:${srv.address().port}/?demo=1`, { waitUntil: 'load' });
    const loadedAt = Date.now();
    const sinceLoad = (ms) => page.waitForTimeout(Math.max(0, ms - (Date.now() - loadedAt)));
    await page.waitForFunction(() => window.App?.openDiscussionInHub && window.App.user);
    await page.evaluate(() => window.App.openDiscussionInHub('alpha', null));

    // The looks are 4 s after the load and every 1.5 s from there: the first
    // falls in the project's own read, the next two in the board's.
    await until(() => record.reads > 0, 'the project is asked for');
    await sinceLoad(4700);
    record.release();
    await until(() => board.reads > 0, 'its board is asked for');
    await sinceLoad(7700);
    assert.equal(documents.length, 1, `the page was not replaced: ${documents.join(' ')}`);

    board.release();
    await page.waitForSelector('#app-view .dev-ws[data-ws-tab="status"][data-ws-slug="alpha"]', { timeout: 20_000 });
    assert.equal(documents.length, 1);
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});
