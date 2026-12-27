'use strict';

// #4367: a change that has a pull request is addressed by that number,
// `/app/<slug>/dev/changes/<N>`, the "Change #N" it shows on screen, so a
// change and its pull request share one number the way a request and its
// GitHub issue already do. Homeroom's own session ids overlap PR numbers in
// range, so the two spellings never guess between each other:
//
//   * `dev/changes/<N>` is always a PR number, looked up on the server
//     (GET /api/apps/:slug/changes/:number, pinned in proposal-by-id.test.js);
//   * `dev/proposals/<id>` is always a session id. It keeps working, and once
//     the change it names turns out to have a pull request the address is
//     REPLACED (not pushed) by the changes/ form;
//   * a draft or plan with no pull request keeps its session-id link.
//
// This pins the router's parse and serialize (public/js/app.js), the
// Workshop's lookup of a number for the item it opens beside its list
// (workshop.tsx, through AppView._sessionIdForChange), and the link builders.
// The full-page view's lookup and its proposals/<id> redirect went with that
// page in stage 6 of one thread host (13 Dec 2026).
//
// Run with: node --test tests/change-addresses.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyFile } = require('./lib/legacy-script');

const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ── The router (public/js/app.js) ───────────────────────────────────────

function loadApp(initial = {}) {
  const origin = 'https://social-vibecoding.test';
  const location = {
    origin,
    pathname: initial.pathname || '/',
    search: initial.search || '',
    hash: initial.hash || '',
  };
  const calls = [];
  const applyUrl = (value) => {
    const next = new URL(value, `${origin}${location.pathname}${location.search}${location.hash}`);
    location.pathname = next.pathname;
    location.search = next.search;
    location.hash = next.hash;
  };
  const history = {
    state: null,
    pushState(_s, _t, value) { calls.push(['push', value]); applyUrl(value); },
    replaceState(_s, _t, value) { calls.push(['replace', value]); applyUrl(value); },
  };
  const element = {
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, removeAttribute() {}, appendChild() {},
  };
  const document = {
    visibilityState: 'visible', title: '', addEventListener() {},
    getElementById() { return element; }, querySelector() { return null; },
    createElement() { return { ...element }; }, head: element,
  };
  const AppView = {
    appData: null, pendingInnerPath: null,
    launchRecordFor() { return null; }, beginLaunch() { return true; },
    open() { return new Promise(() => {}); }, close() {},
    _getViewMode() { return 'workshop'; },
  };
  const window = { location, history, addEventListener() {}, AppView };
  const context = vm.createContext({
    window, document, location, history, AppView,
    PlatformUI: { transition(fn) { fn(); }, pullToRefresh() {} },
    URL, URLSearchParams, AbortController,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    navigator: {}, console, setTimeout, clearTimeout, fetch: async () => ({ ok: false }),
  });
  legacyFile('public/js/app.js').runInContext(context);
  // The item's own page (the dev tab's topic sub-view), which no document
  // reaches since stage 5 of one thread host and stage 6 deletes: its
  // routing is pinned by declining the Workshop's hand-off.
  if (initial.keepTopic) window.App._leaveTopicForWorkshop = () => false;
  return { App: window.App, AppView, calls, location };
}

test('a change with a pull request serializes as dev/changes/<N>/<id>; a number alone, or a draft, keeps its form', () => {
  const { App } = loadApp({ search: '?demo=1' });
  assert.equal(App._appUrl('notes', 'dev', { kind: 'proposal', id: 7296, pr: 4509 }, 'topic'),
    '/app/notes/dev/changes/4509/7296?demo=1');
  assert.equal(App._appUrl('notes', 'dev', { kind: 'proposal', id: 7296 }, 'topic'),
    '/app/notes/dev/proposals/7296?demo=1', 'a draft keeps its session-id address');
  // A caller that knows only the number (or before the page looked the
  // session up) gets the number alone.
  assert.equal(App._appUrl('notes', 'dev', { kind: 'proposal', id: null, pr: 4509 }, 'topic'),
    '/app/notes/dev/changes/4509?demo=1');
  // Only a proposal carries the number: an issue's address is its own.
  assert.equal(App._appUrl('notes', 'dev', { kind: 'issue', id: 12, pr: 99 }, 'topic'),
    '/app/notes/dev/issues/12?demo=1');
});

test('the PR number is digits only, never a guess', () => {
  const { App } = loadApp();
  assert.equal(App._changeNumber('4509'), 4509);
  assert.equal(App._changeNumber(4509), 4509);
  for (const bad of ['0', '-1', '12abc', 'abc', '', null, undefined, '1.5', '9999999999']) {
    assert.equal(App._changeNumber(bad), null, `${bad} is no change number`);
  }
  const norm = App._normalizeTab('dev', { kind: 'proposal', id: null, pr: '4509' }, 'topic');
  assert.deepEqual(JSON.parse(JSON.stringify(norm)),
    { tab: 'dev', subTab: 'topic', ref: { kind: 'proposal', id: null, pr: 4509 } });
  const bare = App._normalizeTab('dev', { kind: 'proposal', id: null, pr: 'x' }, 'topic');
  assert.equal(bare.subTab, 'forum', 'an unreadable number is the card list');
});

// 11 Dec 2026: an item's own page is retired from the top document: its
// addresses open the item on its project's Workshop (tests/
// workshop-address.test.js). Until stage 5 of one thread host its routing
// lived on in the column's own document (`?panel=1`); no document reaches
// it now, and these pin it, until stage 6 deletes it, by declining the
// Workshop's hand-off (loadApp keepTopic).
const TOPIC = { keepTopic: true };

test('restoreFromHash reads dev/changes/<N> as a change by its PR number, and a 6th segment as its own id', () => {
  for (const initial of [
    { pathname: '/app/notes/dev/changes/4509', ...TOPIC },
    { hash: '#app/notes/dev/changes/4509', ...TOPIC },
  ]) {
    const { App, location } = loadApp(initial);
    const seen = [];
    App.currentApp = 'notes';
    App.currentTab = 'dev';
    App.currentSubTab = 'forum';
    App.switchTab = (tab, ref, subTab) => { seen.push({ tab, ref, subTab }); };
    App.restoreFromHash();
    assert.equal(seen.length, 1, JSON.stringify(initial));
    assert.equal(seen[0].tab, 'dev');
    assert.equal(seen[0].subTab, 'topic');
    assert.deepEqual(JSON.parse(JSON.stringify(seen[0].ref)), { kind: 'proposal', id: null, pr: 4509 });
    assert.equal(location.pathname, '/app/notes/dev/changes/4509', 'the clean form is the address');
  }
  // #6718: two changes can share one pull request number, so the address
  // carries the change's own session id after it.
  for (const initial of [
    { pathname: '/app/notes/dev/changes/4509/7296', ...TOPIC },
    { hash: '#app/notes/dev/changes/4509/7296', ...TOPIC },
  ]) {
    const { App, location } = loadApp(initial);
    const seen = [];
    App.currentApp = 'notes';
    App.currentTab = 'dev';
    App.currentSubTab = 'forum';
    App.switchTab = (tab, ref, subTab) => { seen.push({ tab, ref, subTab }); };
    App.restoreFromHash();
    assert.deepEqual(JSON.parse(JSON.stringify(seen[0].ref)), { kind: 'proposal', id: 7296, pr: 4509 });
    assert.equal(location.pathname, '/app/notes/dev/changes/4509/7296', 'the id survives the canonical write');
  }
  // A 6th segment that is not a number is no id: the number alone still opens.
  const bad = loadApp({ pathname: '/app/notes/dev/changes/4509/x', ...TOPIC });
  const seen = [];
  bad.App.currentApp = 'notes';
  bad.App.currentTab = 'dev';
  bad.App.currentSubTab = 'forum';
  bad.App.switchTab = (tab, ref, subTab) => { seen.push({ tab, ref, subTab }); };
  bad.App.restoreFromHash();
  assert.deepEqual(JSON.parse(JSON.stringify(seen[0].ref)), { kind: 'proposal', id: null, pr: 4509 });
});

test('dev/proposals/<id> still reads as a session id', () => {
  const { App } = loadApp({ pathname: '/app/notes/dev/proposals/7296', ...TOPIC });
  const seen = [];
  App.currentApp = 'notes';
  App.currentTab = 'dev';
  App.currentSubTab = 'forum';
  App.switchTab = (tab, ref, subTab) => { seen.push({ tab, ref, subTab }); };
  App.restoreFromHash();
  assert.deepEqual(JSON.parse(JSON.stringify(seen[0].ref)), { kind: 'proposal', id: 7296 });
});

test('moving between the two spellings of a change page replaces, never pushes', () => {
  const { App, calls } = loadApp({ pathname: '/app/notes/dev/proposals/7296', ...TOPIC });
  App.currentApp = 'notes';
  App.currentTab = 'dev';
  App.currentSubTab = 'topic';
  App.updateHash({ ref: { kind: 'proposal', id: 7296, pr: 4509 } });
  assert.deepEqual(calls, [['replace', '/app/notes/dev/changes/4509/7296']]);
});

test('updateHash takes no change from a topic page any more (stage 7)', () => {
  // A later address write kept the PR number and the id the full page had
  // found (from AppView._devTopic) while that page was on screen. The page
  // went in stage 6 of one thread host and updateHash's topic branch in stage
  // 7: the panel writes an item's address itself (_followPanelAddress).
  const updateHash = read('public/js/app.js').slice(read('public/js/app.js').indexOf('  updateHash(options) {'));
  assert.doesNotMatch(updateHash.slice(0, updateHash.indexOf('\n  },\n')), /currentSubTab === 'topic'|AppView\._devTopic/);
});

// ── The topic page (public/js/app-view.js) ──────────────────────────────

function loadAppView({ pathname = '/app/notes/dev/proposals/7296', fetchAnswer = null } = {}) {
  const calls = [];
  const location = { pathname, search: '', hash: '' };
  const history = {
    replaceState(_s, _t, url) { calls.push(['replace', url]); location.pathname = url; },
    pushState(_s, _t, url) { calls.push(['push', url]); },
  };
  const fetched = [];
  const c = {
    console,
    App: {
      currentApp: 'notes', currentTab: 'dev', currentSubTab: 'topic', embeddedPanel: false,
      _appUrl: (slug, tab, ref) => (ref.pr
        ? `/app/${slug}/dev/changes/${ref.pr}${Number(ref.id) > 0 ? `/${ref.id}` : ''}`
        : `/app/${slug}/dev/proposals/${ref.id}`),
      _noteWorkshopView(url) { calls.push(['note', url]); },
      switchTab(...args) { calls.push(['switchTab', ...args]); },
    },
    document: { getElementById: () => ({}), querySelector: () => null, addEventListener() {} },
    localStorage: { getItem: () => null },
    addEventListener() {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    location, history, URLSearchParams,
    fetch: async (url) => {
      fetched.push(url);
      return fetchAnswer
        ? { ok: true, json: async () => fetchAnswer }
        : { ok: false, json: async () => ({}) };
    },
  };
  c.window = c;
  vm.createContext(c);
  legacyFile('public/js/app-view.js').runInContext(c);
  vm.runInContext('globalThis.av = AppView', c);
  c.av.appData = { slug: 'notes' };
  return { av: c.av, calls, fetched, location };
}

test('two changes share a pull request number: the address’s id names the change, so no number lookup runs', () => {
  const { App } = loadApp({ pathname: '/app/notes/dev/changes/4509/7300', ...TOPIC });
  App.currentApp = 'notes';
  App.currentTab = 'dev';
  App.currentSubTab = 'forum';
  const seen = [];
  App.switchTab = (tab, ref, subTab) => { seen.push({ tab, ref, subTab }); };
  App.restoreFromHash();
  assert.deepEqual(JSON.parse(JSON.stringify(seen[0].ref)),
    { kind: 'proposal', id: 7300, pr: 4509 },
    'the id comes from the address, not from looking the shared number up');
  // The Workshop looks a number up only for a ref with no id of its own.
  assert.match(read('frontend/src/features/dev-board/workshop/workshop.tsx'),
    /const asked = Number\.isSafeInteger\(known\) && known > 0 \? Promise\.resolve\(known\)\s+: kind === 'proposal' && Number\(ref\.pr\) > 0\s+\? Promise\.resolve\(callAppView\('_sessionIdForChange', Number\(ref\.pr\)\)\)\.then\(Number\)/);
});

test('the full-page view\'s proposals/<id> redirect is gone with its page (stage 6)', () => {
  // A change's address opens its project's Workshop with it beside the list
  // (App._leaveTopicForWorkshop); the page that rewrote an old proposals/<id>
  // address once its change resolved was unreachable, and went in stage 6.
  const { av } = loadAppView();
  assert.equal(av._canonicalizeChangeAddress, undefined);
  assert.equal(av._renderTopicSubView, undefined);
});

test('the topic page looks a PR number up on the server, and a miss is no session', async () => {
  const hit = loadAppView({ fetchAnswer: { sessionId: 7296, prNumber: 4509 } });
  assert.equal(await hit.av._sessionIdForChange(4509), 7296);
  assert.deepEqual(hit.fetched, ['/api/apps/notes/changes/4509']);
  const miss = loadAppView();
  assert.equal(await miss.av._sessionIdForChange(4509), null);
});

test('a number one of this page\'s lists has is answered from the list, with no read', async () => {
  // 26 Dec 2026: a tapped row's change is on screen already, and its page
  // opened only once the server had named it again.
  const { av, fetched } = loadAppView();
  av._boardListsHold = (slug) => slug === 'notes';
  av._merged = [{ id: 31, pr_number: 4509, row_type: 'close_issue' }];
  av._proposals = [{ id: 7296, pr_number: 4509 }];
  assert.equal(await av._sessionIdForChange(4509), 7296);
  assert.deepEqual(fetched, []);
  av._boardListsHold = () => false;
  await av._sessionIdForChange(4509);
  assert.deepEqual(fetched, ['/api/apps/notes/changes/4509'], 'another project\'s lists say nothing about this one');
});

test('a changes/<N> link with no change on this app opens nothing beside the list', () => {
  const src = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  const take = src.slice(src.indexOf("const ref = callAppView('_takeResumedPanel', slug)"));
  assert.match(take, /if \(live && slug === v\.slug && Number\.isSafeInteger\(id\) && id > 0\) setSideItem\(door \? \{ kind, id, door \} : \{ kind, id \}\);\s+else dropThreadCovers\(\);/,
    'no session for the number: the list stays, with nothing opened over it');
});

test('opening a change from a card goes straight to its PR-number address', () => {
  const { av, calls } = loadAppView();
  av._proposals = [{ id: 7296, pr_number: 4509 }];
  av.openTopic('proposal', 7296);
  const sw = calls.find(([kind]) => kind === 'switchTab');
  assert.deepEqual(JSON.parse(JSON.stringify(sw.slice(1))),
    ['dev', { kind: 'proposal', id: 7296, pr: 4509 }, 'topic']);
});

// ── The link builders ───────────────────────────────────────────────────

test('the shared builders pick the PR number and the session id when both are known', () => {
  const { changeHref } = require('../src/services/change-destination');
  assert.equal(changeHref('notes', 7296, 4509), '#app/notes/dev/changes/4509/7296');
  assert.equal(changeHref('notes', null, 4509), '#app/notes/dev/changes/4509',
    'a caller with only the number keeps the number-only form');
  assert.equal(changeHref('notes', 7296, null), '#app/notes/dev/proposals/7296');
  assert.equal(changeHref('notes', 7296, 0), '#app/notes/dev/proposals/7296');
  const fe = loadTsx('frontend/src/lib/change-href.ts');
  assert.equal(fe.changeHref('notes', 7296, 4509), '#app/notes/dev/changes/4509/7296');
  assert.equal(fe.changeHref('notes', null, 4509), '#app/notes/dev/changes/4509');
  assert.equal(fe.changeHref('notes', 7296), '#app/notes/dev/proposals/7296');
});

test('builders that know the PR number carry the session id after it', () => {
  // Request and change pages: "Addressed by" and "Went live as part of".
  const view = read('public/js/app-view.js');
  assert.match(view, /href: n \? `#app\/\$\{slug\}\/dev\/changes\/\$\{n\}\/\$\{ref\.sessionId\}` : `#app\/\$\{slug\}\/dev\/proposals\/\$\{ref\.sessionId\}`/);
  assert.match(view, /href: n \? `#app\/\$\{slug\}\/dev\/changes\/\$\{n\}\/\$\{id\}` : `#app\/\$\{slug\}\/dev\/proposals\/\$\{id\}`/);
  assert.match(view, /href: w\.number \? `#app\/\$\{slug\}\/dev\/changes\/\$\{w\.number\}\/\$\{w\.id\}` : `#app\/\$\{slug\}\/dev\/proposals\/\$\{w\.id\}`/);
  // Notifications open a change by its number.
  const notif = read('frontend/src/features/notifications/notifications.js');
  assert.match(notif, /_changeRef\(item\.sessionId, item\.prNumber\)/);
  // Shared cards, a request's track and activity cards, the PR body's shots link.
  for (const rel of [
    'src/services/shared-objects.js', 'src/services/homeroom-bot-track.js',
    'src/services/homeroom-bot-activity.js', 'src/services/pr-metadata.js',
    'src/services/homeroom-bot-live.js', 'src/services/suggest-back.js',
    'frontend/src/features/admin/admin-small-changes.tsx', 'frontend/src/features/admin/admin-gallery.tsx',
    'frontend/src/features/profile/profile-store.js',
    'frontend/src/features/dev-board/workshop/community-card.tsx',
  ]) {
    assert.match(read(rel), /changeHref|dev\/changes\//, `${rel} builds the PR-number link`);
  }
});

test('connector webPath keeps the session id an agent passes back', () => {
  // mcp-charter: "proposalId … the last number in webPath".
  const { changeWebPath } = require('../src/services/change-destination');
  assert.equal(changeWebPath('https://h.test', 'notes', 7296), 'https://h.test/app/notes/dev/proposals/7296');
});

test('the connector gives people the clean change page, by its pull request number', () => {
  const { changeLink, appWebPath } = require('../src/services/change-destination');
  assert.equal(changeLink('https://h.test', 'notes', 7296, 4509), 'https://h.test/app/notes/dev/changes/4509');
  assert.equal(changeLink('https://h.test', 'notes', 7296, null), 'https://h.test/app/notes/dev/proposals/7296',
    'a change with no pull request yet, by its session id');
  assert.equal(appWebPath('https://h.test', 'notes'), 'https://h.test/app/notes');
  assert.equal(appWebPath('https://h.test', 'notes', '/dev/issues/12'), 'https://h.test/app/notes/dev/issues/12');
  // The shell routes exactly this path: the same page as the fragment form.
  const app = read('public/js/app.js');
  assert.match(app, /_appRouteFromPath\(pathname\)/);
  // No connector answer is a #app/ fragment any more, and every one that
  // names a proposal carries the link beside the git host's prUrl.
  for (const rel of ['src/services/mcp-tools.js', 'src/services/external-agent-tasks.js']) {
    assert.doesNotMatch(read(rel), /\$\{origin\}\/#app\//, `${rel} hands out clean paths`);
  }
  const tools = read('src/services/mcp-tools.js');
  const withPrUrl = (tools.match(/^\s+prUrl: (?!z\.)/gm) || []).length;
  const withLink = (tools.match(/^\s+link: (?!z\.)/gm) || []).length;
  assert.ok(withLink >= 8, `the proposal answers carry link (${withLink})`);
  assert.ok(withPrUrl - withLink <= 4, 'only the error extras and the demo tools carry prUrl alone');
  const charter = read('src/services/mcp-charter.js');
  assert.match(charter, /When you LINK a person to a proposal, give them `link`/);
  assert.match(charter, /Never send a person to `prUrl`/);
});

test('the side panel and link embeds read dev/changes/<N> as a change', () => {
  const routes = loadTsx('frontend/src/features/side-panel/routes.ts');
  const page = routes.panelPage('app/notes/dev/changes/4509');
  assert.equal(page.kind, 'proposal');
  assert.equal(page.key, 'app/notes/dev/changes/4509');
  assert.equal(routes.parentRoute('app/notes/dev/changes/4509'), routes.parentRoute('app/notes/dev/proposals/7296'),
    'Back climbs to the same Workshop from either spelling');
  const links = loadTsx('frontend/src/features/messages/homeroom-links.ts');
  const link = links.pageOf('app/notes/dev/changes/4509');
  assert.equal(link.type, 'proposal');
  assert.equal(link.prNumber, 4509);
  assert.equal(link.sessionId, undefined, 'the number is never taken for a session id');
  assert.equal(link.href, '#app/notes/dev/changes/4509');
  assert.notEqual(link.key, links.pageOf('app/notes/dev/proposals/4509').key,
    'PR #4509 and session 4509 are two different cards');
  assert.equal(links.sameItem(link, { type: 'proposal', appSlug: 'notes', prNumber: 4509, sessionId: 7296 }), true);
  assert.equal(links.sameItem(link, { type: 'proposal', appSlug: 'notes', sessionId: 4509 }), false);
});

test('a fix asked with a changes/<N> link picks that change, by its PR number', () => {
  const { pickChange } = require('../src/services/homeroom-bot-chat');
  const changes = [
    { id: 7296, prNumber: 4509, issueNumber: 1, title: 'Dark mode' },
    { id: 4509, prNumber: 4600, issueNumber: 2, title: 'Light mode' },
  ];
  const byPr = pickChange({ words: 'fix https://h.test/app/notes/dev/changes/4509 please', changes, slug: 'notes' });
  assert.equal(byPr.change.id, 7296, 'the number is the PR, never taken for session 4509');
  const byId = pickChange({ words: 'fix #app/notes/dev/proposals/4509', changes, slug: 'notes' });
  assert.equal(byId.change.id, 4509, 'the old spelling is still a session id');
  assert.equal(pickChange({ words: 'see /app/other/dev/changes/4509', changes, slug: 'notes' }), null,
    'another app’s link is not this one’s change');
});
