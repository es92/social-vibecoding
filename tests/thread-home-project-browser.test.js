'use strict';

// A THREAD'S HOME IN ITS OWN PROJECT, FROM ALL WORKSHOP THREADS (14 Dec
// 2026), in Chromium.
//
// All workshop threads holds no project of its own, and the column beside
// its list draws a row of any project. Where a thread lives was asked of
// `App.currentApp || AppView.appData.slug`: no project there, or the last
// one visited. So a row for a change built for a request opened as the
// change's own page instead of the request's page at that change, and a row
// for a vote to close a request opened as a bare decision instead of the
// request with its close card. Both are asked of the row's own project now
// (public/js/app-view.js `_homeSlug`; tests/thread-home-project.test.js).
//
// Each case opens All workshop threads, where neither App nor AppView holds
// a project (a project's Workshop visited first is let go on the way), and
// opens the row in the column. The recorded answers
// (tests/lib/fixture-shell.js) serve any slug; only the row's project,
// alpha, says where its change and its vote live. The unit suite covers a
// different project held.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has
// not been built (npm run ensure:shell).
//
// Run with: node --test tests/thread-home-project-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { launch, server, shellBuilt } = require('./lib/fixture-shell');

const REQUEST = 900003;
const CLOSE_ID = 9000077;

/** alpha's answers: change 9000043 lives on request #900003; decision 9000077 is a vote to close it. */
function alphaHomes(overrides) {
  overrides.set('/api/apps/alpha/threads/change/9000043', { request: REQUEST, draft: null });
  overrides.set(`/api/apps/alpha/governance/${CLOSE_ID}`, {
    proposal: {
      id: CLOSE_ID, kind: 'close_issue', row_type: 'close_issue', status: 'open', title: `Close #${REQUEST}`,
      payload: { issueNumber: REQUEST, issueTitle: '[Mock] Topic cards overflow on narrow phones', reason: 'Fixed by the narrow-phone layout.' },
      created_at: '2026-12-10T10:00:00.000Z', proposer_username: 'staging-demo-user', yes: 0, no: 0,
    },
  });
  // The request's thread, holding the change and the open vote to close it.
  overrides.set(`/api/apps/alpha/threads/${REQUEST}?with=changes`, {
    thread: { id: 31, number: REQUEST, kind: 'work', lead: 'request', title: '[Mock] Topic cards overflow on narrow phones', state: 'open', requests: 1 },
    items: [
      { type: 'request', id: REQUEST, number: REQUEST, title: '[Mock] Topic cards overflow on narrow phones', status: 'open', replies: 0 },
      { type: 'close', id: CLOSE_ID, number: null, title: `Close #${REQUEST}`, status: 'open', target: REQUEST, reason: 'Fixed by the narrow-phone layout.', replies: 0, by: 'staging-demo-user', at: '2026-12-10T10:00:00.000Z' },
    ],
    follow: null,
  });
}

/** All workshop threads, no project held, and the row in the column. */
async function openFromAllThreads(page, base, route) {
  await page.goto(`${base}/?demo=1#workshop`);
  await page.waitForFunction(() => window.UsernodeReact?.sidePanel?.canTake?.('app/alpha/dev/issues/1'), null, { timeout: 30_000 });
  const held = await page.evaluate(() => ({ app: window.App.currentApp || null, data: (window.AppView.appData && window.AppView.appData.slug) || null }));
  assert.deepEqual(held, { app: null, data: null }, 'no project held');
  assert.equal(await page.evaluate((r) => window.UsernodeReact.sidePanel.take(r), route), true);
}

test('from All workshop threads, a change built for a request opens the request\'s page at it, and a vote to close opens the request at its vote', { timeout: 300_000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const overrides = new Map();
  alphaHomes(overrides);
  const sockets = [];
  const log = [];
  const { srv, wss } = server(overrides, sockets, log);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const SEL = '#platform-side-panel #dev-topic-thread';
  try {
    // (1) The change, by its id.
    {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openFromAllThreads(page, base, 'app/alpha/dev/proposals/9000043');
      await page.waitForFunction(() => {
        const t = window.AppView._devTopic;
        return !!t && t.kind === 'issue' && Number(t.id) === 900003;
      }, null, { timeout: 30_000 });
      await page.waitForFunction((sel) => /Topic cards overflow/.test(document.querySelector(sel)?.innerText || ''), SEL, { timeout: 30_000 });
      const shown = await page.evaluate(() => ({ topic: { ...window.AppView._devTopic }, project: window.AppView._topicApp().slug }));
      assert.deepEqual(shown, { topic: { kind: 'issue', id: 900003 }, project: 'alpha' }, 'the request\'s page, in the row\'s project');
      assert.ok(log.includes('/api/apps/alpha/threads/change/9000043'), 'asked the row\'s project where the change lives');
      assert.deepEqual(errors, [], 'nothing throws');
      await ctx.close();
    }
    // (2) The vote to close.
    {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openFromAllThreads(page, base, `app/alpha/dev/governance/${CLOSE_ID}`);
      await page.waitForFunction(() => {
        const t = window.AppView._devTopic;
        return !!t && t.kind === 'issue' && Number(t.id) === 900003;
      }, null, { timeout: 30_000 });
      // Its vote is the request's status card's (25 Dec 2026), as a change's is.
      await page.waitForSelector(`${SEL} #gc-thread-status .dev-status-card [data-status-act="approve"]`, { timeout: 30_000 });
      const card = await page.evaluate((sel) => {
        const el = document.querySelector(`${sel} #gc-thread-status .dev-status-card`);
        const r = el.getBoundingClientRect();
        return { text: el.innerText, onScreen: r.top >= 0 && r.top < innerHeight };
      }, SEL);
      assert.match(card.text, /every request here closes/, 'the request\'s status card, with the vote to close it');
      assert.equal(card.onScreen, true, 'in view');
      assert.ok(log.includes(`/api/apps/alpha/governance/${CLOSE_ID}`), 'asked the row\'s project what the decision is');
      assert.deepEqual(errors, [], 'nothing throws');
      await ctx.close();
    }
  } finally {
    await browser.close();
    for (const s of sockets) s.ws.terminate();
    wss.close();
    await new Promise((resolve) => srv.close(resolve));
  }
});
