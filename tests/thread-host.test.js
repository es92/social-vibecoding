'use strict';

// THE THREAD HOST (11 Dec 2026; stage 3 of one thread host).
//
// The page an item opens beside a list (a request's, a change's or a
// decision's) is drawn by one host, frontend/src/features/thread-host/
// thread-host.tsx, which a view mounts: the project Workshop's side panel
// today, All workshop threads in stage 4. It moved there whole from the
// Workshop's panel, so the Workshop's markup is what it was; the panel keeps
// only its own chrome around it. One host at a time (host-actions.ts), since
// its ids are document ids.
//
// tests/thread-header-pill.test.js runs the claim and the pill's × through
// it; tests/dev-workshop.test.js, tests/group-chat-autocomplete.test.js and
// tests/group-chat-spec-share-card.test.js pin its open, Escape and detail
// rules. This renders it and pins where it may be drawn.
//
// Run with: node --test tests/thread-host.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const HOST = 'frontend/src/features/thread-host/thread-host.tsx';
const PANEL = 'frontend/src/features/dev-board/workshop/side-panel.tsx';

test('the host draws the Workshop\'s markup when the Workshop mounts it', () => {
  const { ThreadHost } = loadTsx(HOST);
  const html = renderToHtml(createElement(ThreadHost, {
    item: { kind: 'issue', id: 7 },
    surface: 'workshop',
    className: 'dev-ws-side-body',
    pageClassName: 'dev-ws-side-page',
    onClose() {},
  }));
  // The page's host first, an empty leaf AppView fills, then the detail slot,
  // both inside the body the view names.
  assert.match(html, /^<div class="dev-ws-side-body"><div id="dev-topic-thread" class="dev-ws-side-page"><\/div>/);
  assert.match(html, /id="gc-spec-side-panel"[^>]*data-detail-surface="workshop"|data-detail-surface="workshop"[^>]*id="gc-spec-side-panel"/,
    'the detail slot, on the view\'s surface');
  assert.equal(html.split('id="dev-topic-thread"').length, 2, 'one page host');
  assert.equal(html.split('id="gc-spec-side-panel"').length, 2, 'one detail slot');
});

test('the Workshop\'s panel is its chrome around the host, and nothing else draws the page beside a list', () => {
  const panel = read(PANEL);
  assert.match(panel, /<SideDivider \/>\s+<div className="dev-ws-side-bar">[\s\S]*?<\/div>\s+\{\/\*[\s\S]*?\*\/\}\s+<ThreadHost item=\{item\} surface="workshop" className="dev-ws-side-body" pageClassName="dev-ws-side-page" onClose=\{onClose\} \/>\s+<\/aside>/,
    'divider, bar, then the host, last in the panel as the body was');
  assert.doesNotMatch(panel, /id="dev-topic-thread"|<DetailSlot|openTopicInPanel|addEventListener\('keydown'/,
    'the page, its slot, its open and Escape are the host\'s');
  assert.equal(fs.existsSync(path.join(ROOT, 'frontend/src/features/dev-board/workshop/side-actions.ts')), false,
    'the panel\'s own actions module is the host\'s now');

  // Where `#dev-topic-thread` is drawn: the host alone. The full page's frame
  // drew it too until stage 6 of one thread host (13 Dec 2026) retired it.
  const drawers = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name) && /id="dev-topic-thread"/.test(read(rel))) drawers.push(rel);
    }
  };
  walk('frontend/src');
  assert.deepEqual(drawers.sort(), [HOST]);
});

test('until its page has drawn itself, the host shows the thread\'s loading placeholder, with the title when it is known', () => {
  // 26 Dec 2026: a tapped row opened a blank sheet, though the row had said
  // what it was. The title is the view's, else the one AppView's lists hold.
  const { ThreadHost } = loadTsx(HOST);
  const drawn = (props) => renderToHtml(createElement(ThreadHost, {
    item: { kind: 'proposal', id: 7 }, surface: 'topic', className: 'dev-ws-side-body', pageClassName: 'dev-ws-side-page', onClose() {}, ...props,
  }));
  const said = (html) => /<b class="page-ph-thread-title">([^<]*)<\/b>/.exec(html)?.[1];
  const loading = (html) => /<div class="sr-only" role="status">([^<]*)<\/div>/.exec(html)?.[1];
  assert.equal(said(drawn({ title: 'Bigger buttons' })), 'Bigger buttons');
  assert.equal(said(drawn({})), '', 'not known: a shape in its place');
  assert.equal(loading(drawn({})), message('agent:sidePanel.thread.loading'), 'and it is said to be loading');
  global.window = { AppView: { _knownTitle: (kind, id) => (kind === 'proposal' && id === 7 ? 'From the list' : null) } };
  try { assert.equal(said(drawn({})), 'From the list'); } finally { delete global.window; }
  assert.match(drawn({}), /data-thread-placeholder="" data-steps=""/);
  assert.doesNotMatch(drawn({ item: { kind: 'gov', id: 7 } }), /data-steps/, 'a decision has no steps');
});

test('the host opens the page through AppView, claims the one host, and closes both on its way out', () => {
  const src = read(HOST);
  assert.match(src, /queueMicrotask\(\(\) => \{ if \(live\) void callAppView\('openTopicInPanel', item\.kind, item\.id, project \|\| null\); \}\);\s*return \(\) => \{ live = false; callAppView\('closeTopicPanel', item\.kind, item\.id\); \};\s*\}, \[item\.kind, item\.id\]\);/);
  assert.match(src, /useEffect\(\(\) => claimThreadHost\(\{ close: \(\) => closeRef\.current\(\) \}\), \[\]\);/,
    'claimed once while mounted, so another item in the same host keeps the claim');
  const actions = read('frontend/src/features/thread-host/host-actions.ts');
  assert.match(actions, /if \(previous && previous !== actions\) previous\.close\(\);/, 'a second host closes the first');
  const exits = read('frontend/src/features/dev-board/topic/thread-exits.tsx');
  assert.match(exits, /const host = threadHostActions\(\);\s*if \(host && event\.currentTarget\.closest\('#dev-topic-thread'\)\) \{\s*host\.close\(\);/,
    'the page\'s × asks the host it is drawn in, whichever view mounted it');
  assert.doesNotMatch(exits, /\.dev-ws-side/, 'not the Workshop\'s panel by name');
});
