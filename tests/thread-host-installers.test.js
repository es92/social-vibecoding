// A THREAD'S OWN CONTROLS DO NOT WAIT FOR A PROJECT'S PAGE (14 Dec 2026).
//
// The ⋯ on a thread's head card, its priority / category / assignee chips
// and "How voting works" are opened by document-level handlers AppView
// installs once (_attrInit, _cardMenuInit; #1324). They were installed only
// at the top of renderDevView, a project's page, which All workshop threads
// never draws: on a cold load of that page the ⋯ on a thread in its column
// did nothing. openTopicInPanel, which every thread host opens through,
// installs them now. And what the menu's rows ask of "the project" is the
// thread's own (`_topicApp`), since that page loads none: the attribute
// popover opened nothing there, Copy link copied `/app/null/…`, Claim it,
// Stop working, Release a claim, Pledge kudos, Propose reopening, Edit title
// and Take the shots again did nothing, and Explore, Share to… and Propose
// to close named no project. Which rows are offered at all follows whether
// the viewer may write to the thread's project, not the one AppView last
// held.
//
// The real public/js/app-view.js in a vm (the harness
// tests/thread-open-failed.test.js uses); in Chromium:
// tests/thread-menu-cold-browser.test.js.
//
// Run with: node --test tests/thread-host-installers.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { legacyScript } = require('./lib/legacy-script');
const { englishPlatformI18n } = require('./lib/platform-i18n');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app-view.js'), 'utf8');

function makeAppView() {
  const listeners = [];
  const el = () => ({ addEventListener() {}, setAttribute() {}, removeAttribute() {}, querySelector() { return null; }, querySelectorAll() { return { forEach() {} }; }, firstElementChild: null });
  const sandbox = {
    console, URLSearchParams, relTime: () => '',
    location: { search: '', hash: '#workshop', pathname: '/' },
    App: { user: { id: 1 }, currentApp: null, currentTab: 'ai', switchTab() {} },
    GroupChat: { unmountThread() {}, mountThread() {} },
    document: {
      getElementById: () => el(),
      querySelector: () => null,
      querySelectorAll: () => ({ forEach() {} }),
      addEventListener: (type) => listeners.push(type),
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
      body: { appendChild() {} },
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ issue: { number: 7, title: 'A request', state: 'open' } }) }),
    requestAnimationFrame: (fn) => fn(),
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener() {}, removeEventListener() {},
    history: { replaceState() {}, pushState() {} },
    localStorage: { getItem: () => null, setItem() {} },
    PlatformI18n: englishPlatformI18n(),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.UsernodeReact = { devBoard: { prefetchThread() { return Promise.resolve(null); }, publishThreadRead() {} }, liveReads: { resync() {}, watch() { return () => {}; } } };
  vm.createContext(sandbox);
  legacyScript(SRC, '\n;globalThis.__AppView = AppView;').runInContext(sandbox);
  const AppView = sandbox.__AppView;
  AppView.appData = null;
  AppView._followPanelAddress = () => {};
  AppView._renderTopicHead = () => {};
  AppView._mountTopicThread = () => {};
  return { AppView, listeners };
}

test('opening a thread installs the head card\'s handlers, with no project\'s page drawn first', async () => {
  const { AppView, listeners } = makeAppView();
  assert.ok(!AppView._attrInited && !AppView._cardMenuInited, 'nothing installed on a cold load');
  await AppView.openTopicInPanel('issue', 7, { slug: 'alpha', data: { slug: 'alpha', name: 'Alpha' }, readOnly: false });
  assert.equal(AppView._attrInited, true, 'the attribute popover\'s and "How voting works"\' handlers');
  assert.equal(AppView._cardMenuInited, true, 'the ⋯ menu\'s');
  const clicks = listeners.filter((type) => type === 'click').length;
  await AppView.openTopicInPanel('issue', 7, { slug: 'alpha', data: { slug: 'alpha', name: 'Alpha' }, readOnly: false });
  assert.equal(listeners.filter((type) => type === 'click').length, clicks, 'once: a second thread installs nothing more');
});

test('in the same order as a project\'s page installs them, at the top of every thread\'s open', () => {
  const open = SRC.slice(SRC.indexOf('  async openTopicInPanel(kind, id, project) {'));
  const head = open.slice(0, open.indexOf('// A host\'s own open says which project'));
  assert.match(head, /if \(!kind \|\| !id\) return;[\s\S]*AppView\._attrInit\(\);\s*AppView\._cardMenuInit\(\);/);
  assert.match(SRC, /AppView\._attrInit\(\);\s*AppView\._cardMenuInit\(\);\s*\n\s*\/\/ #1085 chunk H: PARK the app frame/, 'a project\'s page still installs them too');
});

test('what the menu\'s rows ask of the project is the thread\'s own', () => {
  const popover = SRC.slice(SRC.indexOf('  async _openAttrPopover(chip) {'), SRC.indexOf('  _publishAttrPopover(patch) {'));
  assert.match(popover, /const slug = AppView\._topicApp\(\)\.loadedSlug;/, 'the attribute popover');
  assert.doesNotMatch(popover, /AppView\.appData/);
  const copies = SRC.match(/const slug = AppView\._topicApp\(\)\.slug;\n\s*(?:\/\/[^\n]*\n\s*)*const (?:url|items)/g) || [];
  assert.equal(copies.length, 3, 'Copy link on a change\'s, a decision\'s and a request\'s ⋯');
  const { AppView } = makeAppView();
  AppView._recordTopicProject('alpha', { slug: 'alpha' }, false);
  AppView._hostProject = { slug: 'alpha' };
  assert.equal(AppView._topicApp().loadedSlug, 'alpha', 'no project loaded, the thread\'s own answers');
});

/**
 * AppView with a thread of `alpha` open and no project loaded (All workshop
 * threads' column), or none open and `held` loaded; what its rows ask is
 * recorded.
 */
function rowsHarness({ thread, held, heldReadOnly = false, threadReadOnly = false }) {
  const { AppView } = makeAppView();
  const sb = AppView._recordTopicProject.constructor('return this')();
  const asked = [];
  const opened = { bot: [], share: [], reopen: [], close: [], illustration: [] };
  sb.fetch = async (url, init) => { asked.push(`${(init && init.method) || 'GET'} ${url}`); return { ok: true, status: 200, json: async () => ({}) }; };
  sb.PlatformUI = { toast() {} };
  sb.Kudos = {};
  sb.UsernodeReact.messages = { openBot: (ref) => opened.bot.push(ref) };
  sb.UsernodeReact.dialogs = {
    shareTo: { open: (card) => opened.share.push(card) },
    reopenIssue: { open: (payload) => opened.reopen.push(payload) },
    closeIssue: { open: (payload) => opened.close.push(payload) },
  };
  sb.UsernodeReact.illustrationEditor = { open: (app) => opened.illustration.push(app) };
  sb.App._liveRefresh = () => {};
  AppView._repaintCards = () => {};
  AppView.refreshDevData = () => {};
  AppView._loadDevFeed = () => {};
  // AppView.readOnly reads the loaded project's `can_collaborate`.
  if (held) AppView.appData = { id: 2, slug: held, name: held, can_collaborate: !heldReadOnly };
  if (thread) {
    AppView._hostProject = { slug: 'alpha', data: { id: 1, slug: 'alpha', name: 'Alpha' }, readOnly: threadReadOnly };
    AppView._recordTopicProject('alpha', AppView._hostProject.data, threadReadOnly);
    AppView._devTopic = { kind: 'issue', id: 7 };
  }
  return { AppView, asked, opened };
}

test('the rows of a thread\'s ⋯ act on the thread\'s own project where none is loaded, and on the loaded one where no thread is open', async () => {
  for (const [where, opts, slug, id] of [
    ['a thread in All workshop threads\' column', { thread: true }, 'alpha', 1],
    ['a thread of alpha while AppView last held beta', { thread: true, held: 'beta' }, 'alpha', 1],
    ['no thread open, beta loaded', { held: 'beta' }, 'beta', 2],
  ]) {
    const { AppView, asked, opened } = rowsHarness(opts);
    await AppView.markIssueInProgress(7);
    await AppView.clearIssueClaim(7);
    await AppView.clearIssueClaim(7, 99);
    await AppView.giveIssueBounty(7);
    await AppView.rerunShots(5);
    assert.deepEqual(asked, [
      `POST /api/apps/${slug}/github-issues/7/claim`,
      `DELETE /api/apps/${slug}/github-issues/7/claim`,
      `DELETE /api/apps/${slug}/github-issues/7/claim`,
      `POST /api/apps/${slug}/issues/7/bounty`,
      `POST /api/apps/${encodeURIComponent(slug)}/proposals/5/shots/rerun`,
    ], `${where}: Claim it, Stop working, Release a claim, Pledge kudos and Take the shots again`);
    AppView.askBotForChanges(5, 'A change', 9);
    assert.equal(opened.bot[0].appSlug, slug, `${where}: Explore and Ask for changes`);
    assert.equal(opened.bot[0].appId, id);
    AppView._shareCardToMessages({ type: 'issue', issueNumber: 7, title: 'A request' });
    assert.equal(opened.share[0].appSlug, slug, `${where}: Share to…`);
    assert.equal(opened.share[0].appId, id);
    AppView.promptCloseIssue(7);
    assert.equal(opened.close[0].slug, slug, `${where}: Propose to close`);
    AppView.promptReopenIssue(7);
    assert.deepEqual(JSON.parse(JSON.stringify(opened.reopen[0])), { issueNumber: 7, slug, github: false }, `${where}: Propose reopening`);
    AppView._editWaitingIllustration();
    assert.equal(opened.illustration[0].slug, slug, `${where}: a waiting card picture's Edit`);
  }
});

test('which rows a thread\'s ⋯ offers follows whether the viewer may write to the thread\'s project', () => {
  const issue = { number: 7, title: 'A request', state: 'open', created_by_username: 'tester' };
  // The thread's project is writable; the project AppView last held was read-only.
  let { AppView } = rowsHarness({ thread: true, held: 'beta', heldReadOnly: true });
  assert.ok(AppView._attrMenuItems('issue', 7, issue).length > 0, 'the priority, category and assignee rows');
  // And the other way round.
  ({ AppView } = rowsHarness({ thread: true, held: 'beta', threadReadOnly: true }));
  assert.equal(AppView._attrMenuItems('issue', 7, issue).length, 0, 'none on a project the viewer may only read');
  // With no thread open, AppView's own, as before.
  ({ AppView } = rowsHarness({ held: 'beta', heldReadOnly: true }));
  assert.equal(AppView._attrMenuItems('issue', 7, issue).length, 0, 'none where AppView\'s project is read-only');
});
