'use strict';

// PRIVATE REQUESTS IN THE WORKSHOP'S LIST, PRESSED (11 Dec 2026,
// frontend/src/features/dev-board/list/private-card.tsx).
//
// The List reads a project's private requests through
// useListPrivateRequests and draws PrivateCard only with rows in it
// (board-list.tsx, pinned by tests/workshop-private-list.test.js). This
// mounts that same pair with the real React in Chromium, with public/css/
// app.css, against a page that answers the private-requests routes:
//
//   an admin    the section is drawn with its rows; pressing one opens it in
//               place with its comments (read from its own route), the
//               comment box and Close request, and pressing it again folds
//               it; Close request takes the row away
//   a member    nothing is asked for and nothing is drawn
//   a door      (the bell's row) opens the request it names once the rows
//               hold it
//
// Skipped (with the reason) where Chromium cannot launch.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const CARD = path.join(FRONTEND, 'src/features/dev-board/list/private-card.tsx');
const DOOR = path.join(FRONTEND, 'src/features/dev-board/workshop/private-request-door.ts');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));

const DAY = 24 * 60 * 60 * 1000;
const REQUESTS = [
  {
    id: 12, title: 'Sample: token in a log line', description: 'Staging demo: found in the worker logs.',
    status: 'open', createdBy: 'staging-demo-admin', createdAt: new Date(Date.now() - DAY - 60000).toISOString(), commentCount: 2,
  },
  {
    id: 13, title: 'Sample: partner plans', description: 'Staging demo: a partner\'s launch date.',
    status: 'open', createdBy: 'staging-demo-admin', createdAt: new Date(Date.now() - 2 * DAY - 60000).toISOString(), commentCount: 0,
  },
];
const COMMENTS = [
  { id: 1, author: 'staging-demo-admin', body: 'Staging demo: rotating it now.', createdAt: new Date(Date.now() - 3600000).toISOString() },
  { id: 2, author: 'staging-demo-other', body: 'Staging demo: done.', createdAt: new Date(Date.now() - 600000).toISOString() },
];

function bundle() {
  const esbuild = require(require.resolve('esbuild', { paths: [FRONTEND] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-private-list-'));
  const entry = path.join(dir, 'entry.tsx');
  fs.writeFileSync(entry, `
    import { createRoot } from 'react-dom/client';
    import { PrivateCard, useListPrivateRequests } from ${JSON.stringify(CARD)};
    import { openPrivateRequest } from ${JSON.stringify(DOOR)};
    function Harness({ slug }: { slug: string }) {
      const priv = useListPrivateRequests(slug, '', false);
      return (
        <div className="dev-ws" data-ws-tab="all" data-ws-view="list">
          <div id="dev-board-list" className="board-list"><div className="ai-lists flex min-w-0 flex-col gap-3">
            {priv.shown.length ? <PrivateCard slug={slug} requests={priv.shown} canWrite={priv.canWrite} narrowed={false} onClosed={priv.drop} /> : null}
          </div></div>
        </div>
      );
    }
    (window as any).mount = (admin: boolean) => {
      (window as any).App = { user: { id: 7, username: admin ? 'ada' : 'pat', isAdmin: admin, canAdminWrite: admin } };
      const host = document.createElement('div');
      host.id = 'dev-workshop';
      const body = document.createElement('div');
      body.id = 'dev-body';
      body.appendChild(host);
      document.body.appendChild(body);
      createRoot(host).render(<Harness slug="homeroom" />);
    };
    (window as any).openPrivateRequest = openPrivateRequest;
  `);
  try {
    const result = esbuild.buildSync({
      entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020',
      jsx: 'automatic', alias: { '@': path.join(FRONTEND, '@') }, nodePaths: [path.join(FRONTEND, 'node_modules')],
      define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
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

function serve(code) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<!doctype html><html lang="en" dir="ltr"><head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/app.css"><script src="/bundle.js"></script></head><body></body></html>`);
      return;
    }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    if (url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; }
    // The page's own furniture (the icon, app.css's fonts) is no part of this.
    if (url === '/favicon.ico' || url.startsWith('/fonts/')) { res.statusCode = 204; res.end(); return; }
    asked.push(`${req.method} ${url}`);
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && url === '/api/apps/homeroom/private-requests') {
      res.end(JSON.stringify({ requests: REQUESTS, canWrite: true }));
      return;
    }
    if (req.method === 'GET' && url === '/api/apps/homeroom/private-requests/12') {
      res.end(JSON.stringify({ request: REQUESTS[0], comments: COMMENTS, canWrite: true }));
      return;
    }
    if (req.method === 'GET' && url === '/api/apps/homeroom/private-requests/13') {
      res.end(JSON.stringify({ request: REQUESTS[1], comments: [], canWrite: true }));
      return;
    }
    if (req.method === 'POST' && url === '/api/apps/homeroom/private-requests/12/close') {
      res.end(JSON.stringify({ request: { ...REQUESTS[0], status: 'closed' } }));
      return;
    }
    res.statusCode = 404;
    res.end('{"error":"Not found"}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, asked })));
}

const settle = (page, ms = 400) => page.waitForTimeout(ms);

test('an admin\'s List draws Private requests, and a row opens its comments in place', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { server, asked } = await serve(bundle());
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const width of [1280, 390]) {
      asked.length = 0;
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(`${base}/`);
      await page.evaluate(() => window.mount(true));
      await page.waitForSelector('[data-board-list-group="private"]');
      const at = `at ${width}px`;
      const head = await page.$eval('[data-ai-sheet="private"] .board-card-head', (el) => ({
        name: el.querySelector('.board-card-name > .truncate').textContent,
        count: el.querySelector('.board-card-n').textContent,
        aside: el.querySelector('.board-card-aside').textContent,
        // Left to right as drawn: the name, its count, then who it is for.
        order: ['.board-card-name > .truncate', '.board-card-n', '.board-card-aside']
          .map((sel) => Math.round(el.querySelector(sel).getBoundingClientRect().left)),
        expanded: el.getAttribute('aria-expanded'),
        height: Math.round(el.getBoundingClientRect().height),
        asideColor: getComputedStyle(el.querySelector('.board-card-aside')).color,
        nameColor: getComputedStyle(el).color,
        lock: !!el.querySelector('.board-card-aside-lock'),
      }));
      assert.deepEqual([head.name, head.count, head.aside], ['Private requests', '2', 'admins only'], `${at}: the head says its name, its count and who it is for`);
      assert.ok(head.order[0] < head.order[1] && head.order[1] < head.order[2], `${at}: in that order, the lock and words after the count (${head.order})`);
      assert.equal(head.expanded, 'true', `${at}: open with nothing stored`);
      assert.ok(head.height <= 40, `${at}: one line, as the others' heads are (${head.height}px)`);
      assert.ok(head.lock, `${at}: the lock beside the count`);
      assert.notEqual(head.asideColor, head.nameColor, `${at}: "admins only" is in the muted ink`);
      const rows = await page.$$eval('[data-ai-line="private-request"]', (els) => els.map((el) => ({
        where: el.querySelector('[data-ai-line-where]').textContent,
        end: el.querySelector('[data-ai-row-end]').textContent,
        lock: !!el.querySelector('[data-ai-row-pic="glyph"] svg'),
      })));
      assert.deepEqual(rows.map((r) => r.where), ['R#12 · 1d ago · 2 comments', 'R#13 · 2d ago'], `${at}: each row's small line`);
      assert.deepEqual(rows.map((r) => r.end), ['Open', 'Open'], `${at}: a quiet Open at each row's end`);
      assert.ok(rows.every((r) => r.lock), `${at}: a lock in each row's picture place`);

      // Pressed, the row opens the request in place: what it says, its comments, the box and Close request.
      await page.click('[data-private-request="12"] [data-ai-line]');
      await page.waitForSelector('[data-private-request-detail="12"] [data-private-comment]');
      const detail = await page.$eval('[data-private-request="12"]', (el) => ({
        expanded: el.querySelector('[data-ai-line]').getAttribute('aria-expanded'),
        end: el.querySelector('[data-ai-row-end]').textContent,
        text: el.querySelector('[data-private-request-detail]').textContent,
        comments: el.querySelectorAll('[data-private-comment]').length,
        box: !!el.querySelector('textarea'),
        close: !!el.querySelector('[data-private-close]'),
      }));
      assert.equal(detail.expanded, 'true', `${at}: the row says it is open`);
      assert.equal(detail.end, 'Hide', `${at}: and how to fold it`);
      assert.match(detail.text, /found in the worker logs/, `${at}: what it says`);
      assert.equal(detail.comments, 2, `${at}: its comments, from its own route`);
      assert.ok(detail.box && detail.close, `${at}: the comment box and Close request`);
      assert.ok(asked.includes('GET /api/apps/homeroom/private-requests/12'));
      // Pressed again, it folds.
      await page.click('[data-private-request="12"] [data-ai-line]');
      await settle(page, 150);
      assert.equal(await page.$('[data-private-request-detail]'), null, `${at}: pressed again, it folds`);
      // Close request takes the row away.
      await page.click('[data-private-request="12"] [data-ai-line]');
      await page.waitForSelector('[data-private-request="12"] [data-private-close]');
      await page.click('[data-private-request="12"] [data-private-close]');
      await settle(page);
      assert.ok(asked.includes('POST /api/apps/homeroom/private-requests/12/close'));
      assert.equal(await page.$('[data-private-request="12"]'), null, `${at}: a closed request leaves the list`);
      assert.match(await page.$eval('[data-ai-sheet="private"] [data-board-card-n]', (el) => el.textContent), /^1$/, `${at}: and its count`);
      // The head folds the section and opens it again.
      await page.click('[data-ai-sheet="private"] [data-board-card-toggle]');
      await settle(page, 400);
      assert.equal(await page.$eval('[data-ai-sheet="private"]', (el) => el.getAttribute('data-board-card')), 'shut', `${at}: it folds as the others do`);
      await page.click('[data-ai-sheet="private"] [data-board-card-toggle]');
      await settle(page, 150);
      assert.equal(await page.$eval('[data-ai-sheet="private"]', (el) => el.getAttribute('data-board-card')), 'open');
      assert.deepEqual(errors, [], `${at}: no errors on the page (asked: ${asked.join(", ")})`);
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('a member\'s List asks for nothing and draws nothing', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { server, asked } = await serve(bundle());
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${base}/`);
    await page.evaluate(() => window.mount(false));
    await settle(page, 800);
    assert.deepEqual(asked.filter((a) => a.includes('private-requests')), [], 'no read of the private requests at all');
    assert.equal(await page.$('[data-board-list-group="private"]'), null, 'no section');
    assert.doesNotMatch(await page.content(), /admins only|Private requests|token in a log line/i, 'no markup of it');
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('a door that names one (the bell\'s row) opens it in the List', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { server } = await serve(bundle());
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
    await page.goto(`${base}/`);
    // The bell names the request before the Workshop is drawn.
    await page.evaluate(() => { window.openPrivateRequest('homeroom', 13); window.mount(true); });
    await page.waitForSelector('[data-private-request-detail="13"]');
    assert.equal(await page.$eval('[data-private-request="13"] [data-ai-line]', (el) => el.getAttribute('aria-expanded')), 'true');
    assert.match(await page.$eval('[data-private-request-detail="13"]', (el) => el.textContent), /No comments yet\./);
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
