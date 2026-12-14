'use strict';

// test:changed: when public/js/app-view.js (openTopicInPanel installs the head card's handlers; the rows' actions read the thread's project)
// test:changed: when frontend/src/features/dialogs/reopen-issue.tsx (Propose reopening files on the project it is given)

// A THREAD'S ⋯ WORKS ON A COLD LOAD OF ALL WORKSHOP THREADS (14 Dec 2026),
// in Chromium.
//
// The ⋯ on a request's or a change's head card, its priority / category /
// assignee chips and "How voting works" are opened by document-level click
// handlers AppView installs once (_cardMenuInit, and _attrInit for the
// popover and its dismissers; #1324). They ran only at the top of
// renderDevView, a project's page. All workshop threads never draws one, so
// on a cold load of that page with a thread in its column, the ⋯ did nothing
// until a project's page had been drawn in the same tab (the owner hit it on
// /?side=app/usernode-2d5619/dev/changes/7778). They are installed when a
// thread host opens now (openTopicInPanel), in either view.
//
// Once the menu opened, several of its rows still did nothing there, or
// worked on no project: their actions read the project AppView holds
// (AppView.appData, App.currentApp), and on All workshop threads it holds
// none. They read the thread's own project now (`_topicApp`).
//
// So: every row the ⋯ offers is pressed, on All workshop threads loaded cold
// with the thread in its column and in the project's Workshop. Each row must
// do something, the same thing in both (a dialog, the popover, an editor, a
// write, a copy, a navigation), and whatever it names a project by names
// alpha, the thread's. Rows are matched by their place and words as the
// page draws them, not by words written here. The page is the shell as
// built, on the recorded answers of tests/lib/fixture-shell.js; a request
// the viewer wrote and works on, and a closed one, are those answers with
// the fields changed.
//
// Not covered: a decision's ⋯, which is in its page's bar; the column draws
// its own bar instead (its Copy link and Open in workshop), so a decision's
// rows are not offered there at all.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell).
//
// Run with: node --test tests/thread-menu-cold-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { FIXTURE, launch, server, shellBuilt } = require('./lib/fixture-shell');

const COLUMN = '#platform-side-panel #dev-topic-thread';
const PANEL = '.dev-ws-side #dev-topic-thread';

/** The request as the recorded answers hold it, changed by `edit`. */
function request(edit) {
  const one = JSON.parse(JSON.stringify(FIXTURE['/api/apps/SLUG/github-issues/900003']).replaceAll('SLUG', 'alpha'));
  edit(one.issue);
  return one;
}

const THREADS = [
  { name: 'a change', route: 'app/alpha/dev/proposals/9000043', shows: 'Imported-preview test' },
  { name: 'a request', route: 'app/alpha/dev/issues/900003', shows: 'Topic cards overflow' },
  {
    name: 'a request the viewer wrote and works on, with another person\'s claim',
    route: 'app/alpha/dev/issues/900003',
    shows: 'Topic cards overflow',
    onlyNew: true,
    answers: { '/api/apps/alpha/github-issues/900003': request((issue) => {
      issue.created_by_username = 'tester';
      issue.in_progress = { ...(issue.in_progress || {}), mine: true, claims: [
        { username: 'tester', userId: 7, mine: true, claimedAt: '2026-12-13T10:00:00.000Z', expiresAt: null },
        { username: 'other-person', userId: 99, mine: false, claimedAt: '2026-12-13T09:00:00.000Z', expiresAt: null },
      ] };
    }) },
  },
  {
    name: 'a closed request',
    route: 'app/alpha/dev/issues/900003',
    shows: 'Topic cards overflow',
    onlyNew: true,
    answers: { '/api/apps/alpha/github-issues/900003': request((issue) => { issue.state = 'closed'; }) },
  },
];

const VIEWS = [
  { name: 'All workshop threads, cold', host: COLUMN, address: (route) => `/?demo=1&side=${route}#workshop` },
  { name: 'its project\'s Workshop', host: PANEL, address: (route) => `/?demo=1#${route}` },
];

/** Load `view` on `thread`, cold, with the recorders the rows are judged by. */
async function load(page, base, view, thread) {
  // A fresh document each time: the same address again would only move to
  // its hash.
  await page.goto('about:blank');
  await page.goto(`${base}${view.address(thread.route)}`);
  await page.waitForFunction(([s, text]) => [...document.querySelectorAll(s)]
    .some((h) => h.getBoundingClientRect().width > 0 && (h.innerText || '').includes(text)), [view.host, thread.shows], { timeout: 30_000 });
  await page.waitForFunction((s) => [...document.querySelectorAll(`${s} [data-card-menu]`)].some((b) => b.getBoundingClientRect().width > 0), view.host, { timeout: 10_000 });
  await page.evaluate(() => {
    const rec = { copies: [], opens: [], events: [], shares: [] };
    window.__rec = rec;
    const dispatch = window.dispatchEvent.bind(window);
    window.dispatchEvent = (e) => { if (e instanceof CustomEvent) rec.events.push(e.type); return dispatch(e); };
    window.PlatformUI.copyText = (text) => { rec.copies.push(String(text)); return Promise.resolve(true); };
    window.open = (url) => { rec.opens.push(String(url)); return null; };
    const share = window.UsernodeReact?.dialogs?.shareTo;
    if (share && share.open) {
      const open = share.open.bind(share);
      share.open = (card) => { rec.shares.push(card); return open(card); };
    }
  });
}

/** The labels of the open ⋯ menu's rows, after pressing the head card's ⋯. */
async function openMenu(page, host) {
  await page.evaluate((s) => [...document.querySelectorAll(`${s} [data-card-menu]`)].find((b) => b.getBoundingClientRect().width > 0).click(), host);
  await page.waitForFunction(() => { const m = document.querySelector('.dev-card-menu'); return !!m && m.getBoundingClientRect().height > 0; }, null, { timeout: 3_000 }).catch(() => {});
  return page.evaluate(() => {
    const m = document.querySelector('.dev-card-menu');
    return m && m.getBoundingClientRect().height > 0 ? [...m.querySelectorAll('[data-menu-idx]')].map((r) => (r.innerText || '').trim()) : null;
  });
}

/** What is on screen that a row could have opened. */
const screen = (page) => page.evaluate(() => {
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open], #attr-popover')]
    .filter(shown)
    .map((d) => d.id || d.getAttribute('aria-label') || (d.querySelector('h1, h2, h3')?.textContent || '').trim() || d.className);
  const a = document.activeElement;
  const editor = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !a.closest('[role="dialog"], [role="alertdialog"], #attr-popover') ? (a.id || a.name || a.tagName) : null;
  return { dialogs, editor, at: location.pathname + location.search.replace(/[?&]demo=1/, '') + location.hash, rec: JSON.parse(JSON.stringify(window.__rec)) };
});

/** Press row `label` of the ⋯ and say what it did. */
async function press(page, view, label, requests) {
  const before = await screen(page);
  const rows = await openMenu(page, view.host);
  assert.ok(rows, `${view.name}: the ⋯ opens its menu`);
  const idx = rows.indexOf(label);
  assert.ok(idx >= 0, `${view.name}: the menu still offers "${label}" (${rows.join(' | ')})`);
  const from = requests.length;
  await page.evaluate((i) => document.querySelector(`.dev-card-menu [data-menu-idx="${i}"]`).click(), idx);
  let after = null;
  const end = Date.now() + 2_000;
  for (;;) {
    after = await screen(page);
    const writes = requests.slice(from).filter((r) => r.method !== 'GET');
    const moved = after.dialogs.length > before.dialogs.length || after.editor !== before.editor || after.at !== before.at
      || writes.length || after.rec.copies.length > before.rec.copies.length || after.rec.opens.length > before.rec.opens.length
      || after.rec.events.length > before.rec.events.length || after.rec.shares.length > before.rec.shares.length;
    if (moved || Date.now() > end) break;
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(300);
  after = await screen(page);
  const asked = requests.slice(from);
  return {
    dialogs: after.dialogs.filter((d) => !before.dialogs.includes(d)),
    editor: after.editor !== before.editor ? after.editor : null,
    moved: after.at !== before.at ? after.at : null,
    writes: asked.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`),
    reads: asked.filter((r) => r.method === 'GET').map((r) => r.path),
    copies: after.rec.copies.slice(before.rec.copies.length),
    opens: after.rec.opens.slice(before.rec.opens.length),
    events: after.rec.events.slice(before.rec.events.length),
    shares: after.rec.shares.slice(before.rec.shares.length),
  };
}

/** The kind of thing a row did, for comparing the two views. */
function kind(did) {
  return {
    dialogs: did.dialogs,
    editor: did.editor,
    moved: did.moved ? did.moved.split(/[?#]/)[0] + (did.moved.includes('#') ? `#${did.moved.split('#')[1].split(/[/?]/)[0]}` : '') : null,
    writes: did.writes.length > 0,
    copies: did.copies.length,
    opens: did.opens.length,
    events: did.events,
    shares: did.shares.length,
  };
}

// The rows already pressed for a thread before, which a variant of it skips.
const covered = new Set();

for (const thread of THREADS) test(`every row of the ⋯ on ${thread.name} does on a cold All workshop threads what it does in its project's Workshop, on the thread's own project`, { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const answers = new Map();
  const sockets = [];
  const { srv, wss } = server(answers, sockets, []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    for (const [path, body] of Object.entries(thread.answers || {})) answers.set(path, body);
    const did = {};
    let offered = null;
    for (const view of VIEWS) {
      const at = `${thread.name}, ${view.name}`;
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('dialog', (d) => { errors.push(`a native ${d.type()}`); d.dismiss().catch(() => {}); });
      const requests = [];
      page.on('request', (r) => {
        const u = new URL(r.url());
        if (!u.pathname.startsWith('/api/') || /^\/api\/(ui-telemetry|link-cards)\b/.test(u.pathname)) return;
        u.searchParams.delete('demo');
        requests.push({ method: r.method(), path: u.pathname + u.search, body: r.postData() || '' });
      });
      await load(page, base, view, thread);
      const rows = await openMenu(page, view.host);
      assert.ok(rows && rows.length, `${at}: the ⋯ opens its menu`);
      if (offered) assert.deepEqual(rows, offered, `${at}: the same rows as in the other view`);
      offered = rows;
      // Shut it as a second press of the ⋯ would (Escape would also close the column).
      await page.evaluate(() => window.AppView._closeCardMenu());

      for (const label of rows) {
        if (thread.onlyNew && covered.has(label)) continue;
        const row = `${at}, "${label}"`;
        const done = await press(page, view, label, requests);
        const k = kind(done);
        assert.ok(k.dialogs.length || k.editor || k.moved || k.writes || k.copies || k.opens || k.events.length || k.shares,
          `${row}: does something (${JSON.stringify(done)})`);
        // Whatever it names a project by is the thread's own: what it
        // writes, and the popover's read of its options. (A row that moves
        // to another page reads that page's lists, which the recorded
        // answers serve with any project in them.)
        for (const p of [...done.writes, ...done.reads.filter((r) => /\/topics\//.test(r))]) {
          const named = /\/api\/apps\/([^/?]+)/.exec(p);
          if (named) assert.equal(named[1], 'alpha', `${row}: asks the thread's project (${p})`);
        }
        for (const c of done.copies) assert.match(c, /[/#]app\/alpha\/dev\/(proposals|issues)\/\d+$/, `${row}: copies the thread's own address`);
        for (const s of done.shares) assert.equal(s.appSlug, 'alpha', `${row}: shares the thread with its project`);
        if (done.moved && /#workshop\/new/.test(done.moved)) assert.match(done.moved, /project=alpha/, `${row}: opens the bot on the thread's project`);
        // A popover a row opens stays open (the row's own click must not dismiss it).
        if (done.dialogs.includes('attr-popover')) {
          await page.waitForTimeout(400);
          assert.ok((await screen(page)).dialogs.includes('attr-popover'), `${row}: the popover stays open`);
        }
        // The dialogs and the editor that file something file it on the thread's project.
        const filed = requests.length;
        if (done.dialogs.includes('close-issue-modal') || done.dialogs.includes('reopen-issue-modal')) {
          const form = done.dialogs.includes('close-issue-modal') ? '#close-issue-form' : '#reopen-issue-form';
          await page.evaluate((f) => document.querySelector(f).requestSubmit(), form);
          await waitFor(() => requests.slice(filed).some((r) => r.method === 'POST'), `${row}: the vote is filed`);
          assert.ok(requests.slice(filed).some((r) => r.method === 'POST' && r.path === '/api/apps/alpha/issues'), `${row}: filed on the thread's project`);
        }
        if (done.editor === 'dev-issue-title-input') {
          await page.fill('#dev-issue-title-input', 'Topic cards overflow on narrow phones, again');
          await page.press('#dev-issue-title-input', 'Enter');
          await waitFor(() => requests.slice(filed).some((r) => r.method === 'PATCH'), `${row}: the title is saved`);
          assert.ok(requests.slice(filed).some((r) => r.method === 'PATCH' && r.path === '/api/apps/alpha/github-issues/900003/title'), `${row}: saved on the thread's project`);
        }
        (did[label] ||= []).push(k);
        // Back to the thread as it was: the menu and the popover shut, or
        // the page loaded again after anything else.
        await page.evaluate(() => { window.AppView._closeCardMenu(); window.AppView._closeAttrPopover(); });
        const now = await screen(page);
        if (now.dialogs.length || k.editor || k.moved || k.events.length || (k.dialogs.length && !k.dialogs.every((d) => d === 'attr-popover'))) {
          await load(page, base, view, thread);
        }
      }
      assert.deepEqual(errors, [], `${at}: nothing throws`);
      await ctx.close();
    }
    // The same thing in both views.
    for (const [label, kinds] of Object.entries(did)) {
      assert.equal(kinds.length, 2, `${thread.name}, "${label}": pressed in both views`);
      assert.deepEqual(kinds[0], kinds[1], `${thread.name}, "${label}": does the same on a cold All workshop threads as in the Workshop`);
      covered.add(label);
    }
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});

async function waitFor(ok, what, ms = 3_000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
