// A thread's page beside the Workshop's list is drawn as it is in the
// Homeroom bot tab's column (1 Dec 2026).
//
// The column draws the page in a frame, so its viewport is the column; the
// Workshop's panel mounts the same page in the Workshop's own document,
// where a viewport query asks the window. These pin the four places the
// panel's page had drifted from the column's:
//
//   1. the page's width rules ask the page's own container, in every place;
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

// The thread page's own parts: a rule about any of them is the page's. The
// holder itself (#dev-topic-thread, sized by its host beside the reader) is not.
const PAGE_PART = /\.dev-rail|\.dev-thread-card|\.dev-thread-foot|#gc-thread-(?:rail|head|messages|bar|scroll)|\.dev-request(?:-sheet|-bar|-scroll|-rail|-root)?(?![\w-])|\.dev-change-root/;

/** The selectors of the rules in a block's body that style the thread page's parts. */
function pageRules(body) {
  return body.split('}').filter((r) => r.includes('{'))
    .map((r) => r.slice(r.lastIndexOf('{') === -1 ? 0 : 0, r.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').trim())
    .filter((sel) => PAGE_PART.test(sel));
}

// The window widths the phone layout still keys on (a separate change, 1 Dec
// 2026): anything else that styles the thread page asks the page's container.
const PHONE_WIDTHS = /^\((?:max|min)-width: (?:767|767\.98|768|640|520)px\)(?: and \((?:max|min)-width: (?:767|768|1023)px\))?$/;

test('the thread page\'s holder is the one container its width rules ask', () => {
  assert.match(CSS, /html:root :has\(> \.dev-request\[data-thread-page\]\) \{ container: thread-page \/ inline-size; \}/);
  assert.match(CSS, /THE THREAD PAGE ASKS ITS OWN WIDTH/);
  // #7338's twins and their own container are gone.
  assert.doesNotMatch(CSS, /ws-page \/ inline-size|@container ws-page/);
});

test('no window width query styles the thread page\'s parts, beyond the phone\'s', () => {
  const offenders = [];
  for (const b of blocks(CSS, '@media')) {
    const q = b.prelude.replace(/^@media\s*/, '');
    if (!/width/.test(q) || PHONE_WIDTHS.test(q)) continue;
    const hits = pageRules(b.body);
    if (hits.length) offenders.push(`${q} at ${CSS.slice(0, b.start).split('\n').length}: ${hits[0].slice(0, 90)}`);
  }
  assert.deepEqual(offenders, [], 'write the rule as @container thread-page instead');
});

test('the page goes wide at 888px of page, the width it had at a 1180px window beside the sidebar', () => {
  const wide = blocks(CSS, '@container thread-page (min-width: 888px)');
  const narrow = blocks(CSS, '@container thread-page (max-width: 887.98px)');
  assert.ok(wide.length >= 4, `wide blocks: ${wide.length}`);
  assert.ok(narrow.length >= 3, `narrow blocks: ${narrow.length}`);
  // No other thresholds for the page.
  for (const b of blocks(CSS, '@container thread-page')) assert.match(b.prelude, /\((?:min-width: 888px|max-width: 887\.98px)\)$/);
  // The wide grid reaches every place the page is drawn: none of the old
  // exclusions of the panels and the open reader is left in it.
  for (const b of wide) {
    assert.doesNotMatch(b.body, /:not\(\.in-side-panel\)|:not\(\.dev-ws-side-page\)|:not\(:has\(> \.gc-spec-side-panel-open\)\)/);
  }
  assert.ok(wide.some((b) => /grid-template-columns: minmax\(0, 1fr\) var\(--thread-rail-w\);/.test(b.body)), 'the two columns');
  assert.ok(narrow.some((b) => /\.dev-rail\[data-rail-fold="shut"\] \.dev-rail-pile \{ display: flex; \}/.test(b.body)), 'the fold');
  assert.match(CSS, /@container thread-page \(min-width: 888px\) \{ \.dev-thread-card \{ --foot-x: 20px; --foot-b: 18px; \} \}/);
});

test('the request card keeps the design its plan was made from, so its door is drawn', () => {
  const at = APP_VIEW.indexOf('_fromThreadOf(issue) {');
  const body = APP_VIEW.slice(at, APP_VIEW.indexOf('\n  },', at));
  const vm = require('node:vm');
  const run = vm.runInNewContext(`(function ${body}\n})`);
  const fn = (issue) => JSON.parse(JSON.stringify(run(issue)));
  assert.deepEqual(fn({ fromThread: { rootId: 41, designVersion: 3, artifactId: 2 } }), { rootId: 41, designVersion: 3, artifactId: 2 });
  assert.deepEqual(fn({ fromThread: { rootId: 41 } }), { rootId: 41 });
  assert.deepEqual(fn({ fromThread: { rootId: 41, designVersion: 'x', artifactId: -1 } }), { rootId: 41 });
  assert.equal(fn({ fromThread: { rootId: 0 } }), null);
  assert.equal(fn({}), null);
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
