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

test('the jump-down arrow keeps to the card column beside the timeline', () => {
  // The overlay is the arrow's box (group-chat/thread-page.tsx's `foot`
  // renders JumpToLatest in a TranscriptOverlay). Insetting it by the rail's
  // width centres the arrow over the reply box, not over the rail too.
  const wide = blocks(CSS, '@container thread-page (min-width: 888px)');
  const foot = /\.dev-request-sheet > :is\(\.messages-composer, \.dev-thread-notice, \[data-transcript-overlay="foot"\], \.messages-status-line\) \{\s+margin-inline-end: calc\(var\(--thread-gutter, 0px\) \+ var\(--composer-end\)\);/;
  assert.ok(wide.some((b) => foot.test(b.body)), 'the wide foot rule insets the arrow\'s overlay');
  // The read-only notice takes the reply box's place (it is drawn where the
  // composer would be), so the same wide rule has to end it at the card's
  // edge: with `.messages-composer` alone the strip ran past the card and
  // under "How it got here".
  assert.ok(wide.some((b) => /\.dev-request-sheet > :is\(\.messages-composer, \.dev-thread-notice,/.test(b.body)), 'the wide foot rule insets the read-only notice');
  const notice = read('frontend/src/features/group-chat/thread-shell.tsx');
  assert.match(notice, /shrink-0 dev-thread-notice \$\{SAFE_BAR\}/, 'the read-only branch carries the notice\'s marker class');
  // 7 Dec 2026: the cards' scroller keeps the page's gutter as padding (12px
  // beside the Workshop's list), so the box's end margin is that gutter and
  // the timeline's column, as the typing line's is. The timeline's column
  // alone left the box 12px past the cards above it.
  const ends = wide.map((b) => b.body.match(/\.dev-request-sheet > :is\(\.messages-composer, \.dev-thread-notice, \[data-transcript-overlay="foot"\], \.messages-status-line\) \{([^}]*)\}/)).filter(Boolean).map((m) => m[1]);
  assert.ok(ends.length, 'a wide block sets the foot\'s end margin');
  for (const body of ends) {
    assert.match(body, /margin-inline-end: calc\(var\(--thread-gutter, 0px\) \+ [^;]+\);/, 'the foot\'s end margin starts with the page\'s gutter');
    assert.doesNotMatch(body, /margin-inline-end: calc\(var\(--thread-rail-w\) \+ var\(--thread-rail-gap\)\);/, 'not the timeline\'s column alone');
  }
  assert.match(CSS, /--composer-end: calc\(var\(--thread-rail-w\) \+ var\(--thread-rail-gap\)\);/, 'the timeline\'s column is the rest of it');
  // `.messages-jump` named no element; only Messages' jump-to-present link remains.
  assert.doesNotMatch(CSS, /\.messages-jump(?![\w-])/, 'no rule selects a `.messages-jump` class');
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

// 15 Dec 2026: a decision's page is cards, as a request's and a change's
// are (governance-head.tsx), so it no longer keeps a sheet of its own beside
// the Workshop's list: every page there lies on the Workshop's ground.
test('a decision lies on the Workshop\'s ground beside the list as a request does, and its head card replaces the panel\'s bar', () => {
  assert.match(CSS, /html:root \.dev-ws-side \{\s+background: transparent;/);
  assert.match(CSS, /html:root \.dev-ws-side :is\(\.dev-ws-side-body, \.dev-ws-side-page, \.dev-request-sheet\) \{ background: transparent !important; \}/);
  assert.match(CSS, /html:root \.dev-ws-side:has\(\.dev-thread-card\) > \.dev-ws-side-bar \{ display: none; \}/);
  assert.doesNotMatch(CSS, /:has\(\.dev-decision\)/, 'no rule sets a decision\'s page apart');
});

test('a decision\'s head is the head card a request\'s and a change\'s are, its × after its ⋯', () => {
  assert.match(GOV, /import \{ ThreadExits, ThreadShowList \} from '\.\/thread-exits';/);
  const bar = GOV.slice(GOV.indexOf('export function GovernanceBar'), GOV.indexOf('/** What the vote does'));
  assert.match(bar, /<ThreadHeadCard\s+lead=\{<ThreadShowList \/>\}\s+tile=\{<ThreadBarTile \/>\}/);
  assert.match(bar, /menu=\{\(\s*<>\s*\{shortcut\}\s*\{g\.menuKey \? <CardMenuButton menuKey=\{g\.menuKey\}[^}]*\} \/> : null\}\s*<\/>\s*\)\}\s+exits=\{<ThreadExits \/>\}\s+\/>/, 'the discs come after ⋯ and end the head');
  assert.doesNotMatch(bar, /below=/, 'no five steps: a decision is never planned or built');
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
  // 11 Dec 2026: at any width; with no room beside the list, it stands over it.
  assert.match(WORKSHOP, /if \(!v\.slug \|\| tab !== 'all' \|\| !pageShown\) return;/);
  assert.match(WORKSHOP, /\}, \[v\.slug, tab, pageShown\]\);/);
  // The List is where the panel opens.
  assert.match(WORKSHOP, /const sideOpen = !!sideItem && \(tab === 'all' \|\| tab === 'bot'\);/);
  assert.match(WORKSHOP, /return tab === 'workshop' \? 'all' : tab;/);
});

// 12 Dec 2026, the owner, on a project's Workshop panel and with its list
// put away: "issue with timeline not being on the side, when it could be?",
// "even making the screen super wide doesn't fix it". The panel's thread was
// one column capped at 880px and centred (11 Dec), under the page's 888px,
// so "How it got here" never stood beside the card. A thread in a panel now
// runs the panel's width, as the page of its own does, and goes two-column at
// the same 888px of page, with no maximum width; in both views alike.
test('a thread in a panel takes the panel\'s width and stands the timeline beside the card from 888px', () => {
  assert.equal(CSS.indexOf('/* ONE COLUMN, CENTRED, HOWEVER WIDE THE PANEL'), -1, 'the centred column is gone');
  assert.doesNotMatch(CSS, /\) > #dev-topic-thread \{\s*width: 100%;\s*max-width: \d+px;\s*margin-inline: auto;\s*\}/,
    'no cap on the panel\'s page host');
  const at = CSS.indexOf("/* A THREAD IN A PANEL TAKES THE PANEL'S WIDTH (12 Dec 2026");
  assert.ok(at > 0, 'the rule is said where it is written');
  const after = CSS.slice(CSS.indexOf('*/', at) + 2);
  const rule = after.slice(0, after.indexOf('}\n}') + 3);
  assert.match(rule, /^\s*@container thread-page \(min-width: 888px\) \{/, 'one threshold for the page and the panel');
  assert.match(rule, /:is\(html:root body \.dev-ws-side-body\)/,
    'the project Workshop\'s panel, and All workshop threads\' column, whose host wears its classes (no item is framed since stage 5)');
  assert.match(rule, /> #dev-topic-thread:not\(\.thread-page-any\) \.dev-request:has\(\.dev-request-rail:not\(:empty\)\) \{\s*max-width: none;\s*\}/,
    'the wide block\'s 1132px lifted, as the page of its own lifts it');
  // The wide block it lifts, and the panel's body among the places it lays out.
  const wide = blocks(CSS, '@container thread-page (min-width: 888px)');
  assert.ok(wide.some((b) => /:is\(\.gc-tab-body, \.dev-ws-side-body\):not\(\.thread-page-any\) > #dev-topic-thread:not\(\.thread-page-any\) \.dev-request:has\(\.dev-request-rail:not\(:empty\)\) \{[^}]*max-width: 1132px;/.test(b.body)));
  assert.ok(wide.some((b) => /:is\(\.gc-tab-body, \.dev-ws-side-body\)[^{]*\.dev-request-rail-divider \{/.test(b.body)), 'and its divider');
  // The panel's own rule gives the page the panel's whole width, its own padding only.
  assert.match(CSS, /:is\(html:root \.side-panel-thread, \.dev-ws-side\) \.dev-request,[^{]*\{[^}]*max-width: none;[^}]*margin-inline: 0;/);
  // The thread host is the page's container: its width is the panel's.
  assert.match(CSS, /html:root :has\(> \.dev-request\[data-thread-page\]\) \{ container: thread-page \/ inline-size; \}/);
});
