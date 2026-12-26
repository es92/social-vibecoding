'use strict';

// Frontend contract for the Streamlined Concept's Notifications SHEET.
//
// It was a full-screen root. The bell is in the header on every route, so
// "back" from that screen was a guess — and it guessed home, which was wrong
// every time it was opened from anywhere else. These pin the seams where a
// React-owned OVERLAY meets the classic hash router and the notifications
// controller; the controller's own behaviour stays covered by the
// notifications-* suites.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const html = read('public/index.html');
const app = read('public/js/app.js');
const screen = read('frontend/src/features/notifications/notifications-sheet.tsx');
const sheetCtl = read('frontend/src/features/notifications/notifications-sheet-controller.js');
const headerTsx = read('frontend/src/features/header/platform-header.tsx');
const controllerSrc = read('frontend/src/features/notifications/notifications.js');
const storeSrc = read('frontend/src/features/notifications/notifications-store.js');
const dapp = JSON.parse(read('dapp.json'));

test('Notifications is a React-owned SHEET, not a screen root', () => {
  // Always mounted, closed at rest, `data-open` rather than `hidden` — the
  // app-context sheet's contract, which it now shares a chassis with.
  assert.match(html, /id="notifications-sheet"/);
  assert.match(html, /id="notifications-sheet-overlay"/);
  assert.match(screen, /notificationsSheetStore/);
  assert.match(screen, /\{\.\.\.\(open \? \{ 'data-open': '' \} : \{\}\)\}/);
  // A standing sheet of the Sheet's (lib/sheet.ts), since lib/sheet-controller.js folded into it.
  assert.match(sheetCtl, /createStandingSheet\(/, 'on the shared Sheet');

  // OUT of both screen registries: an overlay is not a mutually exclusive
  // root, and nothing may hide it through the visibility store.
  assert.ok(!/'notifications-screen'/.test(app),
    'no screen id survives in app.js');
  assert.doesNotMatch(screen, /useVisibilityHiddenClass/,
    'a sheet is not revealed by the screen machinery');
});

test('the bell opens it in place, and the hash stays a deep link', () => {
  // A plain click presents over the current screen with NO hash write, so
  // there is no history entry to back out of — the whole reason it stopped
  // being a screen. A modified click still gets the anchor's href.
  assert.match(headerTsx, /id="notifications-btn"[\s\S]{0,400}href="#notifications"/);
  assert.match(headerTsx, /NavLink\?\.isNativeClick\?\.\(event\)[\s\S]{0,120}NotificationsSheet\?\.toggle/);

  // The hash resolves a real screen and presents OVER it, then puts the
  // address back — an overlay must never be what the address names.
  assert.match(app, /parts\[0\] === 'notifications'[\s\S]{0,900}openNotificationsSheet/);
  // `project` (#7884): the slug `#notifications?app=<slug>` names, else nothing.
  assert.match(app, /openNotificationsSheet\(project\) \{[\s\S]{0,200}_restoreAddressUnderSheet/);
  // The address it puts back is `updateHash`'s, not one built by hand. A
  // hand-built `#app/<slug>/app` was wrong the moment the screen underneath
  // was a dev session: it claimed the app's default view and threw the
  // session's own address away.
  //
  // QA 2026-09-24 Q16: it REPLACES, and the sheet presents only after it. The
  // sheet claims the back button when it presents, which records the address
  // in the bar at that moment; presented first, that was `#notifications`,
  // and the rewrite then pushed the screen's own address over it, so Back
  // closed the sheet onto an address that opened it again.
  assert.match(app, /_restoreAddressUnderSheet\(present\) \{[\s\S]{0,900}App\.updateHash\(\{ replace: true \}\)/);
  assert.match(app, /_restoreAddressUnderSheet\(present\) \{[\s\S]{0,900}setTimeout\(/,
    'deferred one tick, because updateHash refuses to run while _isRestoring');
  assert.match(app,
    /App\.updateHash\(\{ replace: true \}\);[^\n]*\n\s*if \(typeof present === 'function'\) present\(\);/,
    'the sheet presents after the address is put back, in the same task');
  assert.match(app, /openNotificationsSheet\(project\) \{\s*App\._restoreAddressUnderSheet\(\(\) => App\.openNotifications\(project\)\);/);
  // QA 2026-09-24 Q30a: the PRERENDERED home under a cold #notifications is
  // settled like the bare root settles it, title included, rather than left
  // with whatever title the boot snapshot remembered (the last app's).
  assert.match(app,
    /_restoreAddressUnderSheet\(present\) \{[\s\S]{0,400}else if \(!App\.currentApp && App\._isScreenVisible\('home-screen'\)\) \{\s*App\._ensureHomeVisible\(\);\s*App\.setHeaderTitle\('Homeroom'\);/);
  // One declared check still renders it from that deep link.
  assert.ok(dapp.tests.some((entry) => entry.path === '/?demo=1#notifications'
    && /#notifications-sheet\[data-open\]/.test(entry.expectSelector)));
});

test('nothing tears it down as a screen any more', () => {
  // It had a navigate/exit pair and a place in every navigation prolog. A
  // sheet dismisses itself — on a row's own navigation (_dismissSheetForNav)
  // and on any hash change — so none of that machinery is left to go stale.
  assert.ok(!/_inNotifications/.test(app), 'no screen-state flag');
  assert.ok(!/_exitNotifications/.test(app), 'no exit helper');
  assert.doesNotMatch(app, /navigateToNotifications\(\) \{[\s\S]{0,200}PlatformUI\.transition/,
    'and no screen transition — there is no screen swap to animate');
});

test('the screen renders from the store: all rows, tabs, sections, pager', () => {
  // The controller publishes the FULL list for the screen — read and unread,
  // independent of the drawer's showOlder reveal — from both _renderList
  // branches.
  // Through screenViews now, which maps the same items and then collapses a
  // run of consecutive same-conversation rows into one counted row. Still
  // BOTH branches, which is what this count is protecting: publishing the
  // full list from only one of them is how the screen goes blank on an
  // otherwise-empty drawer.
  assert.equal((controllerSrc.match(/screenList: screenViews\(Notifications\.items\)/g) || []).length, 2);
  assert.match(controllerSrc, /function screenViews\(items\)/);
  assert.match(storeSrc, /screenList: null/);
  // rowView carries the screen's extra data; the drawer's renderer ignores it.
  assert.match(controllerSrc, /createdAtMs: Date\.parse\(n\.createdAt\) \|\| 0/);
  // The screen partitions client-side and acts through the controller.
  // #5289: two tabs, Unread and All; the Messages filter is gone.
  // #3206: on All a kind chip may narrow it (tests/notifications-kind-filter.test.js).
  assert.match(screen, /const rows = isThreads \? \[\]\s*: tab === 'unread' \? unread\s*: kindOn \? all\.filter\(/);
  assert.match(screen, /at: view\.createdAtMs \|\| 0/);
  // Phone review #118: All draws the cards Unread's older rows do, in the
  // same Today / Yesterday / Last 7 days / Older sections (groupOlderByTime).
  assert.match(screen, /const allSections = tab === 'all' && !searching \? groupOlderByTime\(rows, t\) : \[\];/);
  assert.match(screen, /_onItemClick\(view\.id\)/);
  assert.match(screen, /markAllRead\(\)/);
  assert.match(screen, /loadOlder\(\)/);
  assert.match(screen, /screenCanLoadMore/);
});

test('#6785: Recent threads never paints a blank list before its first fetch', () => {
  // There is a paint between choosing the tab and the effect that starts the
  // fetch: nothing is loaded and nothing is marked loading yet. A list that
  // waits only on `threadsLoading` draws an empty panel there, which reads as
  // "no threads" — so the placeholders are guarded by `threadsPending`, which
  // includes that gap, and the error/empty line waits until a page answered.
  assert.match(screen,
    /const threadsPending = !threadsLoaded \|\| \(threadsLoading && !\(threads \|\| \[\]\)\.length\)/);
  assert.match(screen,
    /!searching && isThreads && threadsPending && !threadsError \? \(\s*<div id="notifications-threads-list" aria-busy="true" className="animate-pulse">\s*\{\[0, 1, 2\]\.map\(\(i\) => \(\s*<ListRow/);
  assert.match(screen,
    /const threadsSettled = isThreads && threadsLoaded && !threadsLoading && !threadsPending/);
  assert.match(screen, /id="notifications-threads-empty"/);
  assert.match(screen, /id="notifications-threads-error"/);
});

test('#6785: a ?shot= link still opens the panel when the feed cannot be read', () => {
  // The opener used to run only after a populated refresh, so a feed failure
  // left the sheet shut and the capture showed the page underneath — the
  // shooting link has to present the panel, whose tabs draw their own empty
  // and error lines.
  assert.match(controllerSrc,
    /if \(!res\.ok\) \{\s*\/\/ #6785:[\s\S]{0,400}?Notifications\._maybeShotOpen\(\);\s*return false;/);
  // And the guard that keeps it harmless for an ordinary visit.
  assert.match(controllerSrc, /if \(Notifications\._shotOpened \|\| Notifications\.open\) return;/);
  // The shooting link itself lands on the tab (no declared check reads it).
  assert.match(screen, /if \(shot === 'notifications-threads'\) setTab\('threads'\);/);
});

test('#6785: a Recent threads row is one thread, with the app tile on the left', () => {
  // "Each row shows the icon of the app its thread belongs to, on the left."
  // The tile is the one the sheet's own rows already wear (`app-icon-tile`
  // with AppIconContent), and it is the shared row's leading tile: the row
  // reads [project's icon] [title over what it is and its project] [when].
  // There is no declared check on the tab's route (the request change adds
  // no slot to the manifest's pinned count), so the row's anatomy is pinned
  // here.
  const row = screen.slice(screen.indexOf('function ThreadRow'));
  const body = row.slice(0, row.indexOf('\n}\n'));
  assert.match(body, /<ListRow\s+as="button"\s+data-thread-id=\{thread\.threadId\}/, 'the shared row, as a button');
  assert.match(body,
    /leading=\{\(\s*<span\s+aria-hidden="true"\s+data-icon=\{appIconKind\(app\)\}\s+className="app-icon-tile[\s\S]{0,300}?<AppIconContent app=\{app\} \/>\s*<\/span>\s*\)\}/,
    'the project tile leads the row, drawn by AppIconContent');
  // Then the thread's own words at the shared row's scale: the title, an
  // untitled thread called what it is, over what it is and its project.
  assert.match(body, /title=\{thread\.title \|\| kind\}/, 'an untitled thread is called what it is');
  assert.match(body, /subtitle=\{thread\.title \? line : project\}/, 'and its line is then its project alone');
  assert.match(body, /t\('notifications:sheet\.threads\.line\.request', \{ number, project \}\)/, 'what it is, and the project it belongs to');
  assert.equal(message('notifications:sheet.threads.line.request', { number: '214', project: 'Plant Pal' }), 'Request #214 · Plant Pal');
  assert.equal(message('notifications:sheet.threads.line.decision', { project: 'Plant Pal' }), 'Decision · Plant Pal');
  // When, on the trailing edge, with the whole instant in its title (#1808).
  assert.match(body, /trailing=\{<ListRowMeta top=\{<time title=\{whenTitle\}>\{when\}<\/time>\} \/>\}/);
  // A row stands for a discussion, so it carries no unread dot and no
  // bookmark: it opens the thread and dismisses the sheet.
  assert.doesNotMatch(body, /data-notif-id|notifications-row/);
  assert.match(body, /window\.location\.hash = thread\.href;\s*NotificationsSheet\.close\(\);/);
});

test('#6785: the tab lists every page in the order the server sent it', () => {
  // "Every thread I have taken part in appears there, newest first" is the
  // server's order (services/recent-threads.js orders by last activity and
  // pages by cursor), so the sheet must neither sort nor drop rows: it
  // appends the next page behind the one before it.
  assert.match(screen,
    /setThreads\(\(previous\) => \(cursor \? \[\.\.\.\(previous \|\| \[\]\), \.\.\.rows\] : rows\)\);/,
    'a page appends in the server’s order');
  assert.equal((screen.match(/\{threads\.map\(\(thread\) => <ThreadRow key=\{thread\.threadId\} thread=\{thread\} \/>\)\}/g) || []).length, 1,
    'the tab draws the list once, unsorted and unfiltered');
});

// ── Before and after the first read ───────────────────────────────────
//
// The notifications sheet before and after its first read.
//
// From a link the sheet opened on "You're all caught up." for a second and
// then showed 32 unread, and a read the server refused, or that never
// arrived, ended in the same words. They are an answer, so they wait for one:
//   - until a first read lands there is a loading placeholder, on both tabs,
//     in one project's list and over a search;
//   - a first read that fails says the list could not be loaded, with Try
//     again, and trying again waits once more;
//   - a read that found nothing says so;
//   - a later refresh that fails leaves what is on screen.
// The shipped controllers run in a vm and fill the stores the shipped sheet
// is drawn from.
{
  const vm = require('node:vm');

  const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');
  const { englishPlatformI18n, message } = require('./lib/platform-i18n');

  const DIR = 'frontend/src/features/notifications/';
  const source = (file) => fs.readFileSync(path.join(__dirname, '..', DIR, file), 'utf8').replace(/^import [^;]*;$/gm, '');
  const { createStore } = loadTsx('frontend/src/lib/plain-store.js');
  const FEED = { ...loadTsx(`${DIR}notifications-store.js`).notificationsStore.get() };
  const PROJECT = { ...loadTsx(`${DIR}notifications-project-store.js`).notificationsProjectStore.get() };

  const row = (id, extra) => ({
    id, kind: 'vote_needed', appId: 31, appSlug: 'notes', appName: 'Notes', readAt: null,
    createdAt: new Date(Date.now() - id * 60000).toISOString(), ...extra,
  });
  const PAGE = { notifications: [row(1), row(2)], pendingInvites: [], savedMessages: [], unread: 2, messageUnread: 0, hasMore: false, nextBefore: null };
  const EMPTY = { ...PAGE, notifications: [], unread: 0 };
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  function sheet({ kept = null } = {}) {
    const calls = [];
    const sandbox = {
      console: { warn() {}, log() {}, error() {} },
      Date, JSON, Math, Set, Map, Promise, Number, String, Array, Object, URLSearchParams,
      location: { search: '', hash: '' },
      document: { title: 'Homeroom', getElementById: () => null, addEventListener() {} },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      agoStamp: () => ({ text: '1m ago', title: '' }),
      PlatformI18n: englishPlatformI18n(),
      PlatformUI: { toast() {}, isTouch: () => false },
      NotificationsSheet: { isOpen: () => true },
      fetch: (url) => new Promise((resolve, reject) => {
        calls.push({
          url: String(url),
          answer: async (body, status = 200) => {
            resolve({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) });
            await settle();
          },
          lose: async () => { reject(new TypeError('Failed to fetch')); await settle(); },
        });
      }),
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(source('notifications.js'), sandbox);
    vm.runInContext(source('notifications-project.js'), sandbox);
    const N = sandbox.Notifications;
    N._store = createStore(FEED);
    N._project._store = createStore(PROJECT);
    const draw = ({ tab = 'unread', query = '', open = true, project = null } = {}) => {
      // One render, so the sheet's own state starts where the test asks.
      const React = require(require.resolve('react', { paths: [path.join(__dirname, '../frontend')] }));
      const useState = (initial) => React.useState(initial === 'unread' ? tab : initial === '' ? query : initial);
      const mod = loadTsx(`${DIR}notifications-sheet.tsx`, {
        stubs: {
          react: { ...React, useState },
          './notifications-store.js': { notificationsStore: N._store },
          './notifications-project-store.js': { notificationsProjectStore: N._project._store },
          './notifications-sheet-store.js': { notificationsSheetStore: createStore({ open, adopted: false, project }) },
          '../../lib/kept-room': { keptRoom: (name) => (name === 'notifications-invites' ? kept : null), useKeepRoom() {} },
        },
      });
      const html = renderToHtml(createElement(mod.NotificationsSheetView));
      return {
        html,
        loading: html.includes('data-notifications-loading=""'),
        failed: html.includes('id="notifications-failed"'),
        empty: ['sheet.empty.unread', 'sheet.empty.other', 'sheet.empty.kind'].some((id) => html.includes(message(`notifications:${id}`))),
        noMatch: html.includes('id="notifications-search-empty"'),
        rows: [...html.matchAll(/data-notif-id="(\d+)"/g)].length,
      };
    };
    return { N, calls, draw };
  }
  const only = (view, state) => assert.deepEqual(
    { loading: view.loading, failed: view.failed, empty: view.empty },
    { loading: state === 'loading', failed: state === 'failed', empty: state === 'empty' }, state,
  );

  test('before the first read is answered the list is a loading placeholder, on every tab and over a search', () => {
    const { N, draw } = sheet();
    only(draw(), 'loading');
    void N.refresh();
    only(draw(), 'loading');
    only(draw({ tab: 'all' }), 'loading');
    const searched = draw({ query: 'bake' });
    only(searched, 'loading');
    assert.equal(searched.noMatch, false, 'nothing is said about a list that has not been read');
    assert.ok(draw().html.includes(message('notifications:sheet.loading')), 'and a screen reader is told');
  });

  test('a sheet that has not been opened, and so the prerendered page, carries neither', () => {
    const view = sheet().draw({ open: false });
    only(view, 'none');
    assert.equal(view.rows, 0);
  });

  test('a read that found nothing says so, and one that found rows draws them', async () => {
    const none = sheet();
    void none.N.refresh();
    await none.calls[0].answer(EMPTY);
    only(none.draw(), 'empty');
    assert.equal(none.draw({ query: 'bake' }).noMatch, true, 'a search of a list that was read may say it has no match');

    const some = sheet();
    void some.N.refresh();
    await some.calls[0].answer(PAGE);
    only(some.draw(), 'rows');
    assert.ok(some.draw().rows > 0);
  });

  test('a first read that is refused, or gets no answer, says so with a way to try again', async () => {
    for (const [how, end] of [['refused', (call) => call.answer({ error: 'x' }, 500)], ['lost', (call) => call.lose()]]) {
      const { N, calls, draw } = sheet();
      void N.refresh();
      await end(calls[0]);
      for (const at of [{}, { tab: 'all' }, { query: 'bake' }]) only(draw(at), 'failed');
      assert.equal(draw({ query: 'bake' }).noMatch, false, how);
      const { html } = draw();
      assert.ok(html.includes(message('notifications:sheet.failed')), how);
      assert.match(html, /<button[^>]*id="notifications-retry"[^>]*>Try again<\/button>/);
      // What the button does: the list waits again, and the answer replaces it.
      void N.refresh();
      only(draw(), 'loading');
      await calls[1].answer(PAGE);
      only(draw(), 'rows');
    }
  });

  test('only the newest read decides, and a later one that fails leaves the rows', async () => {
    const { N, calls, draw } = sheet();
    void N.refresh();
    void N.refresh();
    await calls[0].lose();
    only(draw(), 'loading');
    await calls[1].answer(PAGE);
    const { rows } = draw();
    assert.ok(rows > 0);
    void N.refresh();
    assert.equal(draw().rows, rows, 'no placeholder in front of real rows');
    await calls[2].answer({ error: 'x' }, 503);
    only(draw(), 'rows');
    assert.equal(draw().rows, rows);
  });

  test('one project\'s list waits, fails and is tried again the same way', async () => {
    const { N, calls, draw } = sheet();
    void N._project.open('notes');
    only(draw({ project: 'notes' }), 'loading');
    await calls[0].answer({ error: 'x' }, 500);
    only(draw({ project: 'notes' }), 'failed');
    void N._project.refresh();
    only(draw({ project: 'notes' }), 'loading');
    await calls[1].answer({ ...EMPTY, project: { id: 31, slug: 'notes', name: 'Notes' } });
    only(draw({ project: 'notes' }), 'empty');
    void N._project.refresh();
    await calls[2].lose();
    only(draw({ project: 'notes' }), 'empty');
  });

  test('the placeholder has the invitations\' room only on a device that drew some last time', () => {
    assert.doesNotMatch(sheet().draw().html, /data-notifications-loading-invites/);
    assert.doesNotMatch(sheet({ kept: { height: 0, as: '0' } }).draw().html, /data-notifications-loading-invites/);
    const kept = sheet({ kept: { height: 301, as: '2' } });
    assert.match(kept.draw().html, /style="height:301px" data-notifications-loading-invites="2"/);
    assert.doesNotMatch(kept.draw({ project: 'notes' }).html, /data-notifications-loading-invites/,
      'one project\'s list has no invitations');
  });
}
