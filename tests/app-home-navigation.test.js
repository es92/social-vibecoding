'use strict';

// Exercise the actual router, directory lifecycle, and header click handler
// together. Testing Browse.handleBack alone misses a hidden directory claiming
// the Home button after its detail page has launched an app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyFile } = require('./lib/legacy-script');
const { englishPlatformI18n } = require('./lib/platform-i18n');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function harness() {
  const nodes = new Map();
  function element(id) {
    if (nodes.has(id)) return nodes.get(id);
    const classes = new Set(id === 'home-screen' ? [] : ['hidden']);
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      id, innerHTML: '', listeners,
      classList: {
        add: value => classes.add(value), remove: value => classes.delete(value),
        contains: value => classes.has(value),
        toggle(value, on) { if (on) classes.add(value); else classes.delete(value); },
      },
      setAttribute: (name, value) => attrs.set(name, value),
      getAttribute: name => attrs.get(name),
      addEventListener: (name, fn) => listeners.set(name, fn),
    };
    nodes.set(id, el);
    return el;
  }
  const location = new URL('https://homeroom.test/');
  const history = {
    pushState(_state, _title, url) { location.href = new URL(url, location).href; },
    replaceState(_state, _title, url) { location.href = new URL(url, location).href; },
  };
  let releaseOpen;
  let failOpen;
  let frameMounted = false;
  let closes = 0;
  let tabRenders = 0;
  // Each project the page was moved straight on to: what it was told, and
  // what the address and the sidebar's lit project said when it was.
  const moves = [];
  let scope = null;
  const AppView = {
    appData: null,
    startNextProject(tab, subTab) { moves.push({ tab, subTab, path: location.pathname, scope, read: AppView.appData !== null }); },
    beginLaunch() { frameMounted = true; },
    open() { return new Promise((resolve, reject) => { releaseOpen = resolve; failOpen = reject; }); },
    close() { closes++; AppView.appData = null; },
    _teardownDevRoots() {},
    _unmountAppFrame() { frameMounted = false; },
    // #2902: Home retires the frame (kept loaded, hidden) — off screen either way.
    _retireAppFrame() { frameMounted = false; },
  };
  const context = vm.createContext({
    location, history, URL, URLSearchParams, console, setTimeout,
    document: { title: '', getElementById: element, querySelector: () => null, addEventListener() {} },
    addEventListener() {}, localStorage: { getItem: () => null },
    PlatformUI: { transition(fn, opts) { fn(); opts?.after?.(); } },
    Home: { load() {}, publishImproveTarget() {}, _apps: [] },
    AppView,
    PlatformI18n: englishPlatformI18n(),
  });
  context.window = context;
  context.UsernodeReact = { communityScope: { setScope(slug) { scope = slug; } } };
  legacyFile('public/js/app.js').runInContext(context);
  const { App } = context;
  // Only rendering/network infrastructure is replaced. Visibility publications
  // are applied synchronously, as the React screen hook does in the browser.
  App.Visibility._store().listeners.add(() => {
    for (const [id, visible] of Object.entries(App.Visibility._store().visible)) {
      element(id).classList.toggle('hidden', !visible);
    }
  });
  App.ImproveStatus = { setAppOpen() {} };
  App._wirePullToRefresh = () => {};
  App.switchTab = () => { tabRenders++; };
  App.bindEvents();
  return {
    App, location, context, moves,
    visible: id => !element(id).classList.contains('hidden'),
    get frameMounted() { return frameMounted; },
    get closes() { return closes; },
    get tabRenders() { return tabRenders; },
    clickBack() {
      const el = element('back-btn');
      el.listeners.get('click')({ currentTarget: el, preventDefault() {} });
    },
    finishOpen(appData = { slug: 'coffee', name: 'Pourover Coffee' }) {
      AppView.appData = appData;
      releaseOpen();
    },
    loseOpen() { failOpen(new TypeError('Failed to fetch')); },
  };
}

// THE ✕ RETURNS TO THE PAGE THE APP WAS OPENED FROM (App.closeApp). One
// Home (#6361) retired the directory (#apps), so Home is that page here; the
// ✕ leaves the app the way every exit does, and Home's zoom-out drops the
// frame, as it always has.
test('the ✕ closes an app opened from Home back to Home', async () => {
  const h = harness();
  const opening = h.App.navigateToApp('coffee');
  h.finishOpen();
  await opening;
  assert.equal(h.visible('app-view'), true);
  h.clickBack();
  assert.equal(h.location.pathname + h.location.hash, '/');
  assert.equal(h.visible('home-screen'), true);
  assert.equal(h.visible('app-view'), false);
  assert.equal(h.frameMounted, false);
  assert.equal(h.App.currentApp, null);
});

test('the ✕ during a pending app load cannot be intercepted or undone by its completion', async () => {
  const h = harness();
  const opening = h.App.navigateToApp('coffee');
  h.clickBack();
  h.finishOpen();
  await opening;
  assert.equal(h.location.pathname + h.location.hash, '/', 'back on Home, where the app was opened from');
  assert.equal(h.visible('home-screen'), true);
  assert.equal(h.visible('app-view'), false);
  assert.equal(h.App.currentApp, null);
  assert.equal(h.tabRenders, 0, 'the old async router tail must not reopen the app');
});

test('app navigation retires the previous report target before loading, including when loading fails', async t => {
  const {loadTsx, renderToHtml, createElement} = require('./lib/render-tsx');
  const ui = loadTsx('tests/fixtures/app-report-actions-api.ts');
  const h = harness();
  const previousWindow = global.window;
  global.window = h.context;
  h.context.Improve = ui.Improve;
  h.App.ImproveStatus = ui.ImproveStatus;
  ui.Improve._prefetched = true;
  t.after(() => { global.window = previousWindow; });
  ui.Improve.setTarget({kind:'platform',slug:'homeroom',name:'Homeroom',canReport:true});
  const menu = () => renderToHtml(createElement(ui.AppsSwitcherSheet));
  assert.match(menu(), /improve-row-report/);
  const opening = h.App.navigateToApp('missing');
  assert.equal(ui.improveStore.get().slug, null, 'the pending route cannot report the old app');
  assert.doesNotMatch(menu(), /improve-row-report/);
  h.finishOpen(null);
  await opening;
  assert.doesNotMatch(menu(), /improve-row-report/, 'a failed load cannot restore the old target');
  assert.match(h.context.document.title, /App not available/);
  const retry = h.App.navigateToApp('coffee');
  h.finishOpen({slug:'coffee',name:'Pourover Coffee',can_report:true});
  await retry;
  assert.equal(ui.improveStore.get().slug, 'coffee');
  assert.match(menu(), /improve-row-report/, 'an available app gets its own report action');
});

// Row 27 of the loading survey. #app-view is on screen already on the way from
// one project to another, so the reveal's own clean-up (`staleDev`) never ran
// for it: the last project's rows, member count and chat box stood under the
// next one's name until its reads were in.
test('from one project straight to another, the page moves on at the switch, before anything is read', async () => {
  const h = harness();
  const open = async (go, slug) => { const going = go(); h.finishOpen({ slug, name: slug }); await going; };
  await open(() => h.App.navigateToApp('coffee', 'dev'), 'coffee');
  assert.deepEqual(h.moves, [], 'from another screen the view is hidden, and its reveal clears it');

  // A link, a menu, a card.
  let going = h.App.navigateToApp('tea', 'dev');
  assert.deepEqual(h.moves, [{ tab: 'dev', subTab: 'forum', path: '/app/tea/workshop', scope: 'tea', read: false }],
    'in the same task as the press: the address and the lit project are the new one, and nothing of it is read yet');
  h.finishOpen({ slug: 'tea', name: 'tea' });
  await going;

  // The sidebar: a press that waits for the record before it reveals.
  h.App._tabPress = true;
  going = h.App.navigateToApp('cocoa', 'dev');
  h.App._tabPress = false;
  assert.equal(h.moves.length, 2, 'the wait is not spent on the last project');
  assert.equal(h.moves[1].path, '/app/cocoa/workshop');
  h.finishOpen({ slug: 'cocoa', name: 'cocoa' });
  await going;

  // Back and Forward: the address is the entry's, and nothing is written over it.
  h.location.href = 'https://homeroom.test/app/tea/workshop';
  h.App._isRestoring = true;
  going = h.App.navigateToApp('tea', 'dev');
  h.App._isRestoring = false;
  assert.deepEqual(h.moves[2], { tab: 'dev', subTab: 'forum', path: '/app/tea/workshop', scope: 'tea', read: false });
  h.finishOpen({ slug: 'tea', name: 'tea' });
  await going;

  // Another project's app: its page goes too, for the app to be drawn.
  await open(() => h.App.navigateToApp('coffee', 'app'), 'coffee');
  assert.equal(h.moves[3].tab, 'app');

  await open(() => h.App.navigateToApp('coffee', 'dev'), 'coffee');
  assert.equal(h.moves.length, 4, 'the same project is not another one');
});

test('another project whose read gets no answer goes on to say so, since the last one\'s page is gone', async () => {
  const h = harness();
  const first = h.App.navigateToApp('coffee', 'dev');
  h.finishOpen({ slug: 'coffee', name: 'coffee' });
  await first;
  const rendered = h.tabRenders;
  const going = h.App.navigateToApp('tea', 'dev');
  h.loseOpen();
  await going;
  assert.equal(h.tabRenders, rendered + 1, 'the board is drawn against no record: it asks once more, then offers Try again');
});
