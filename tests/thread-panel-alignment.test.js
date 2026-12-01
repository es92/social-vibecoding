// A thread's page beside the Workshop's list is drawn as it is in the
// Homeroom bot tab's column (1 Dec 2026).
//
// The column draws the page in a frame, so its viewport is the column; the
// Workshop's panel mounts the same page in the Workshop's own document,
// where a viewport query asks the window. These pin the four places the
// panel's page had drifted from the column's:
//
//   1. the page's width rules have container twins the panel's page reads;
//   2. a decision keeps its sheet there and ends its bar in ↗ and ×;
//   3. the head's topic is the item's own, never the board's placement;
//   4. the column's "Open in Workshop" opens the item beside the new
//      Workshop's List.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('public/css/app.css');
const APP_VIEW = read('public/js/app-view.js');
const GOV = read('frontend/src/features/dev-board/topic/governance-head.tsx');
const WORKSHOP = read('frontend/src/features/dev-board/workshop/workshop.tsx');

/** Every top-level at-rule block of app.css: its prelude, body and where it starts. */
function blocks(css, prefix) {
  const out = [];
  let at = 0;
  for (;;) {
    const i = css.indexOf(prefix, at);
    if (i < 0) return out;
    const open = css.indexOf('{', i);
    let depth = 1;
    let j = open + 1;
    while (depth && j < css.length) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') depth -= 1;
      j += 1;
    }
    out.push({ prelude: css.slice(i, open).trim(), body: css.slice(open + 1, j - 1), start: i, end: j });
    at = j;
  }
}

// The page's own pieces: a rule about any of them is the page's, not the
// Workshop's or the column's.
const PAGE_PART = /\.dev-rail|\.dev-thread-card|#gc-thread-rail/;

test('the Workshop panel\'s page is a container the page\'s width rules can ask', () => {
  assert.match(CSS, /html:root \.dev-ws-side-page \{ container: ws-page \/ inline-size; \}/);
  assert.match(CSS, /THE PANEL'S PAGE READS ITS OWN WIDTH/);
});

test('every narrow-page rule for the thread\'s cards has its container twin right after it', () => {
  const narrow = blocks(CSS, '@media (max-width: 1179.98px)').filter((b) => PAGE_PART.test(b.body)
    // The full page's own layout and the column's are scoped by hand already.
    && !/in-side-panel|dev-ws-side/.test(b.body));
  assert.ok(narrow.length >= 3, `found ${narrow.length} narrow blocks`);
  for (const b of narrow) {
    const rest = CSS.slice(b.end);
    const twin = blocks(rest, '@container ws-page (max-width: 1179.98px)')[0];
    assert.ok(twin, `no twin after the block at ${b.start}`);
    // Next to it (a comment between is fine), so the cascade between them
    // and the rules around them is the same in the panel as in the column.
    assert.match(rest.slice(0, twin.start), /^\s*(\/\*[\s\S]*?\*\/\s*)?$/, `the twin of the block at ${b.start} is not beside it`);
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    assert.equal(norm(twin.body), norm(b.body), `the twin of the block at ${b.start} says something else`);
  }
});

test('the wide card\'s gutters are undone for the panel\'s narrow page, as they are in the column', () => {
  assert.match(CSS, /@media \(min-width: 1180px\) \{ \.dev-thread-card \{ --foot-x: 20px; --foot-b: 18px; \} \}\n@container ws-page \(max-width: 1179\.98px\) \{ \.dev-thread-card \{ --foot-x: 16px; --foot-b: 16px; \} \}/);
});

test('the folded rail is a narrow page\'s, in the panel too', () => {
  // The fold itself: the pile shows and the earlier steps go, under 1180px of PAGE.
  const twin = blocks(CSS, '@container ws-page (max-width: 1179.98px)').find((b) => b.body.includes('data-rail-fold="shut"'));
  assert.ok(twin);
  assert.match(twin.body, /\.dev-rail\[data-rail-fold="shut"\] \.dev-rail-pile \{ display: flex; \}/);
  assert.match(twin.body, /\.dev-rail\[data-rail-fold="shut"\] \.dev-rail-step:not\(\[data-rail-now\], \[data-rail-after\]\) \{ display: none; \}/);
});

test('a decision keeps its sheet beside the Workshop list, and its bar replaces the panel\'s', () => {
  assert.match(CSS, /html:root \.dev-ws-side:not\(:has\(\.dev-decision\)\) \{\s+background: transparent;/);
  assert.match(CSS, /html:root \.dev-ws-side:not\(:has\(\.dev-decision\)\) :is\(\.dev-ws-side-body, \.dev-ws-side-page, \.dev-request-sheet\) \{ background: transparent !important; \}/);
  assert.match(CSS, /html:root \.dev-ws-side:has\(\.dev-thread-card, \.dev-decision\) > \.dev-ws-side-bar \{ display: none; \}/);
  // No rule makes every panel transparent any more.
  assert.doesNotMatch(CSS, /html:root \.dev-ws-side \{\s+background: transparent;/);
});

test('a decision\'s bar ends in ↗ and ×, after its ⋯, as a request\'s pill does', () => {
  assert.match(GOV, /import \{ ThreadExits, ThreadShowList \} from '\.\/thread-exits';/);
  const bar = GOV.slice(GOV.indexOf('export function GovernanceBar'), GOV.indexOf('/** What the vote does'));
  assert.match(bar, /<header className="messages-thread-header">[\s\S]*?<ThreadShowList \/>\s*<div className="min-w-0 flex-1">/);
  assert.ok(bar.indexOf('<ThreadExits />') > bar.indexOf('data-card-menu={g.menuKey}'), 'the discs come after ⋯');
  assert.match(bar, /<ThreadExits \/>\s*<\/header>/);
});

test('the head\'s topic is the item\'s own: the board\'s placement stays on the board', () => {
  for (const name of ['_requestView(issue) {', '_changeThreadView(kind, item, card, body) {']) {
    const at = APP_VIEW.indexOf(name);
    assert.ok(at > 0, name);
    const body = APP_VIEW.slice(at, APP_VIEW.indexOf('\n  },', at));
    assert.doesNotMatch(body, /_placedCategoryFor/, `${name} reads the board's placement`);
    assert.match(body, /let category = meta \? meta\.label : \(top \|\| null\);/);
  }
  // The board's cards still say where the model placed them.
  assert.match(APP_VIEW, /_placedCategoryFor\(targetType, targetRef\) \{/);
});

test('the column\'s Open in Workshop is taken on the new Workshop\'s List', () => {
  assert.match(WORKSHOP, /if \(!v\.slug \|\| tab !== canonicalTab\('workshop', newWorkshop\) \|\| !sideWide \|\| !pageShown\) return;/);
  assert.match(WORKSHOP, /\}, \[v\.slug, tab, sideWide, pageShown, newWorkshop\]\);/);
  // The List is where the panel opens.
  assert.match(WORKSHOP, /const sideOpen = !!sideItem && \(tab === 'workshop' \|\| tab === 'all' \|\| tab === 'bot'\);/);
  assert.match(WORKSHOP, /return newWorkshop && tab === 'workshop' \? 'all' : tab;/);
});
