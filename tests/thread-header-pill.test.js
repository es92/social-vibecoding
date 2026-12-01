'use strict';

// ONE THREAD, ONE HEADER (18 Nov 2026). A request's or a change's page is
// drawn on its own page, in the Workshop's side panel beside the list, and in
// the column beside Homeroom bot's list. It now draws the same header on all
// three, a sticky pill, and no panel draws chrome of its own around it:
//
//   - the sheet's bar (ChangeBar, RequestBar) leads with the project's tile,
//     says the project and the topic on its second line (the card's kicker
//     said them before) and ends with ↗ and × (thread-exits.tsx), which
//     app.css shows only inside a panel;
//   - the Workshop's panel hands those two discs its own close and
//     open-as-page (workshop/side-actions.ts) and draws no sheet or bar;
//   - the bot column puts its own header row away for those pages
//     (`data-thread-pill`) and the page in it paints no ground;
//   - the line between two columns is a grip that drags (lib/split-drag.ts),
//     shown only for a pointer that moved onto it, and at rest on touch,
//     where a finger has no hover to discover it with.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CHANGE = 'frontend/src/features/dev-board/topic/change-head.tsx';
const REQUEST = 'frontend/src/features/dev-board/topic/request-head.tsx';
const CSS = read('public/css/app.css');
// Loaded before any test fakes a window: the bundles run their module code once.
const { ChangeBar } = loadTsx(CHANGE);
const { RequestBar } = loadTsx(REQUEST);
const EXITS = loadTsx('tests/fixtures/thread-exits-api.ts');

function withProject(fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prev = globalThis.window;
  globalThis.window = { AppView: { appData: { slug: 'homeroom-x', name: 'Homeroom', icon_emoji: '🏠', icon_url: null } } };
  try { return fn(); } finally {
    if (had) globalThis.window = prev; else delete globalThis.window;
  }
}

const changeView = (patch = {}) => ({
  number: 9200, category: 'Project workflows', author: 'admin', at: null, time: '', timeTitle: '',
  via: null, status: null, votes: {}, testing: {}, shots: null, thanks: false, ...patch,
});

test('a change\'s bar is the head: the project\'s tile first, "Change #N", its title, the project and topic, ⋯, then ↗ and ×', () => {
  const html = withProject(() => renderToHtml(createElement(ChangeBar, { v: changeView(), menuKey: 'change:17' })));
  // #6973: the way back to the bot's list comes first (shown only beside the
  // hidden list), then the project's tile.
  assert.match(html, /^<header class="messages-thread-header"><button type="button" class="messages-thread-action messages-thread-back dev-thread-show-list" data-thread-show-list=""[^]*?<\/button><span class="app-icon-tile dev-thread-bar-tile"[^>]*aria-hidden="true">/,
    'the list button, then the tile');
  // 19 Nov 2026: "Change #N" is the small line's; the title is the change's
  // own, its number until it has one.
  assert.match(html, /<div class="min-w-0 flex-1 dev-thread-bar-text"><div class="flex min-w-0 items-center gap-2"><div class="messages-thread-kicker min-w-0" data-change-kicker="">Change #9200<\/div><\/div>/);
  assert.match(html, /<div class="messages-thread-name min-w-0"><span class="dev-thread-bar-title">Change #9200<\/span><\/div>/);
  assert.match(html, /<div class="messages-thread-sub" data-change-category="">Homeroom · Project workflows<\/div>/,
    'the project, then the topic, which app.css puts on the small line');
  // ⋯ stays a direct child of the header (a declared check selects on it), and
  // the two discs end the row after it.
  assert.match(html, /<button type="button" class="messages-thread-action dev-card-menu-btn" data-card-menu="change:17"[\s\S]*?<\/button><span class="dev-thread-exits" data-thread-exits="">/);
  assert.match(html, new RegExp(`data-thread-exit="expand" aria-label="${message('project:sidePanel.openAsPage')}"`));
  assert.match(html, new RegExp(`data-thread-exit="close" aria-label="${message('core:common.close')}"`));
  // With no topic, the project alone, and no category attribute.
  const bare = withProject(() => renderToHtml(createElement(ChangeBar, { v: changeView({ category: null }), menuKey: '' })));
  assert.match(bare, /<div class="messages-thread-sub">Homeroom<\/div>/);
  assert.doesNotMatch(bare, /data-change-category/);
});

test('a request\'s bar is the same head, its name kept beside its category for the checks that select on it', () => {
  const r = {
    number: 9107, title: 'Staging demo: a request', category: 'Project workflows', menuKey: null,
    status: { closed: false, stage: 'asked' },
  };
  const html = withProject(() => renderToHtml(createElement(RequestBar, { r, pill: null, threadMenu: true })));
  assert.match(html, /^<header class="messages-thread-header"><button type="button" class="messages-thread-action messages-thread-back dev-thread-show-list" data-thread-show-list=""[^]*?<\/button><span class="app-icon-tile dev-thread-bar-tile"/);
  assert.match(html, /<div class="min-w-0 flex-1 dev-thread-bar-text"><div class="messages-thread-kicker" data-request-kicker="">/);
  // #6081: the title the page shows, translated when the reader asked.
  const shown = withProject(() => renderToHtml(createElement(RequestBar, { r, pill: null, title: 'Demo de staging : une demande' })));
  assert.match(shown, /dev-request-bar-title">Demo de staging : une demande<\/div>/);
  assert.match(html, /<div class="messages-thread-kicker" data-request-kicker="">Request #9107<\/div>/);
  assert.match(html, /<div class="messages-thread-name line-clamp-2 dev-request-bar-title">Staging demo: a request<\/div><div class="messages-thread-sub" data-request-category="">Homeroom · Project workflows<\/div>/);
  assert.match(html, /<span class="dev-thread-exits" data-thread-exits="">/);
});

test('while a vote to close is open the bar reads "Close: " before the title (#7120)', () => {
  const r = {
    number: 9107, title: 'Staging demo: a request', category: 'Project workflows', menuKey: null,
    status: { closed: false, stage: 'asked' },
  };
  const close = { tier: 2, key: 'close', label: 'Vote to close', tone: 'neutral', yes: 0, no: 0, majority: 1, advisory: 0, lock: false };
  const html = withProject(() => renderToHtml(createElement(RequestBar, { r, pill: close, threadMenu: true })));
  const closing = message('project:topic.request.bar.closeTitle', { title: 'Staging demo: a request' });
  assert.ok(closing.startsWith('Close: '), 'the prefix is "Close:" and one space');
  assert.ok(html.includes(`dev-request-bar-title">${closing}</div>`), 'the bar\'s title carries the prefix');
  // The pill stays where it was.
  assert.match(html, /data-request-status="close"/);
  // A translated title is wrapped in the same prefix.
  const translated = withProject(() => renderToHtml(createElement(RequestBar, { r, pill: close, title: 'Demo de staging : une demande' })));
  assert.ok(translated.includes(`dev-request-bar-title">${message('project:topic.request.bar.closeTitle', { title: 'Demo de staging : une demande' })}</div>`));
  // A close vote competing with a change ('choosing'), and every other pill
  // (no pill at all), keep the plain title.
  for (const pill of [{ ...close, key: 'choosing', label: 'Choosing' }, null]) {
    const plain = withProject(() => renderToHtml(createElement(RequestBar, { r, pill, threadMenu: true })));
    assert.ok(plain.includes('dev-request-bar-title">Staging demo: a request</div>'), `plain title for ${pill ? pill.key : 'no pill'}`);
    assert.ok(!plain.includes('Close: '), 'no prefix');
  }
});

test('the discs do what the panel they are in offers: the Workshop\'s own actions, or the top window\'s panel', () => {
  const { act } = EXITS;
  const ws = EXITS;
  const calls = [];
  ws.setWorkshopSideActions({ close: () => calls.push('ws-close'), openFull: () => calls.push('ws-full') });
  const inWorkshop = { currentTarget: { closest: (sel) => (sel === '.dev-ws-side' ? {} : null) } };
  act(inWorkshop, 'expand');
  act(inWorkshop, 'close');
  assert.deepEqual(calls, ['ws-full', 'ws-close']);
  ws.setWorkshopSideActions(null);

  // In the column beside the bot's list: the panel's own document, same
  // origin, asking the top window's controller.
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = { documentElement: { classList: { contains: (c) => c === 'in-side-panel' } } };
  globalThis.window = { parent: { UsernodeReact: { sidePanel: { close: () => calls.push('top-close'), expand: () => calls.push('top-expand') } } } };
  try {
    const inColumn = { currentTarget: { closest: () => null } };
    act(inColumn, 'expand');
    act(inColumn, 'close');
  } finally {
    if (had) globalThis.document = prevDoc; else delete globalThis.document;
    globalThis.window = prevWin;
    if (prevWin === undefined) delete globalThis.window;
  }
  assert.deepEqual(calls.slice(2), ['top-expand', 'top-close']);
});

test('the Workshop\'s panel offers the pill its actions while open, and draws a handle on its edge', () => {
  const src = read('frontend/src/features/dev-board/workshop/side-panel.tsx');
  assert.match(src, /setWorkshopSideActions\(\{ close: onClose, openFull \}\);\s+return \(\) => setWorkshopSideActions\(null\);/);
  assert.match(src, /<SideDivider \/>\s+<div className="dev-ws-side-bar">/, 'the handle is the panel\'s first child');
  const divider = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(divider, /role="separator"[\s\S]{0,80}aria-orientation="vertical"/);
  assert.match(divider, /const LIST_W_KEY = 'homeroom:ws-side-list-w';/, 'the width is kept for the next visit');
});

test('the bot column steps its header aside for a request\'s or a change\'s page, never for a decision\'s', () => {
  const src = read('frontend/src/features/side-panel/side-panel.tsx');
  assert.match(src, /const ownPill = s\.route && \/\\\/dev\\\/\(issues\|changes\|proposals\|sessions\)\\\/\\d\+\/\.test\(s\.route\) \? '' : undefined;/);
  assert.match(src, /data-thread-pill=\{ownPill\}/);
  assert.match(CSS, /html:root body:has\(#ai-screen:not\(\.hidden\)\) \.side-panel\[data-thread-pill\] > \.side-panel-head \{ display: none; \}/,
    'the page draws the pill, so the column\'s own row is put away');
  // 19 Nov 2026: and the column starts on the list's top line in the
  // standard look too, so the head card stands level with the bot's own.
  assert.match(CSS, /@media \(min-width: 768px\) \{\s+html:root body:has\(#ai-screen:not\(\.hidden\)\) \.side-panel\[data-thread-pill\] \{\s+top: calc\(var\(--browser-banner-h, 0px\) \+ var\(--platform-header-h\) \+ var\(--platform-safe-top, 0px\) \+ \.5rem\);/);
});

test('app.css: the head floats over the scroller, the panels draw no sheet, the card starts at its words', () => {
  const at = CSS.indexOf('ONE THREAD, ONE HEADER (18 Nov 2026)');
  assert.ok(at > 0);
  const block = CSS.slice(at);
  assert.match(block, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \{\s+display: block !important;\s+position: absolute;/);
  // 19 Nov 2026: a card, the cards' 20px corners and edge, its tile and ⋯
  // level at the top, where the capsule was a pill with a drop shadow.
  assert.match(block, /\.dev-request-bar \.messages-thread-header \{\s+pointer-events: auto;\s+display: flex;\s+align-items: flex-start;[\s\S]{0,140}border-radius: 20px;\s+background: var\(--thread-card-solid, var\(--dc-sheet-solid\)\);\s+box-shadow: var\(--thread-card-edge, inset 0 0 0 1px var\(--app-sheet-line\)\);\n\}/);
  assert.doesNotMatch(block.slice(0, block.indexOf('THE VOTE FOLDS INTO THE HEADER')), /border-radius: 999px;\s+background: var\(--thread-card-solid/, 'no capsule');
  // The scroller starts under the head's measured height (thread-head-fit.ts).
  assert.match(block, /--pill-h: var\(--thread-head-h, 104px\);/);
  assert.match(block, /:is\(\.dev-ws-side, \.in-side-panel body\) \.dev-request:has\(\.dev-thread-card\),\n[^{]*:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread:has\(\.dev-thread-card\) \{ --pill-top: 0px; \}/,
    'in a panel the head starts on the column\'s top line');
  // The title in two lines, the small line over it, a request's and a change's alike.
  assert.match(block, /:is\(#gc-thread-bar, \.dev-request-bar\) :is\(\.messages-thread-name\.dev-request-bar-title, \.dev-thread-bar-title\) \{\s+display: -webkit-box;\s+-webkit-box-orient: vertical;\s+-webkit-line-clamp: 2;/);
  assert.match(block, /\.dev-thread-bar-text > \.messages-thread-sub \{ grid-row: 1; grid-column: 1; \}/);
  assert.match(block, /\.dev-thread-bar-text > \.messages-thread-name \{ grid-row: 2; grid-column: 1 \/ -1; \}/);
  // ⋯ is the one disc; ↗ and × are plain after a thin line.
  assert.match(block, /\.dev-request-bar \.messages-thread-action \{[^}]*background: transparent;\s+box-shadow: none;/);
  assert.match(block, /\.dev-request-bar :is\(\.messages-thread-action\[data-card-menu\], \[data-private-thread-menu\] > \.messages-thread-action, \.messages-thread-action\.dev-thread-head-text\) \{ box-shadow: inset 0 0 0 1px var\(--app-sheet-line\); \}/);
  assert.match(block, /\.messages-thread-header > :is\(\[data-card-menu\], \[data-private-thread-menu\]\) \+ \.dev-thread-exits::before \{/);
  // Scrolled, it tightens to one line of title over the small line.
  assert.match(block, /\.dev-request\[data-thread-head-tight\]:has\(\.dev-thread-card\) :is\(#gc-thread-bar, \.dev-request-bar\) :is\(\.messages-thread-name\.dev-request-bar-title, \.dev-thread-bar-title\) \{ -webkit-line-clamp: 1; \}/);
  // The card does not say the title again, except while it is being edited.
  assert.match(block, /\.dev-request:has\(\.dev-thread-card\) \.dev-thread-card > div > \.dev-request-title:not\(:has\(input\)\) \{ display: none; \}/);
  assert.match(block, /\.dev-request-scroll \{\s+padding-top: var\(--pill-under\) !important;\s+scroll-padding-top: var\(--pill-under\);/);
  assert.match(block, /\.dev-request:has\(\.dev-thread-card\) \.dev-thread-kicker \{ display: none; \}/);
  assert.match(block, /:is\(\.dev-ws-side, html\.in-side-panel\.side-panel-beside-ai\) \.dev-thread-exits,\n:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread \.dev-thread-exits \{ display: inline-flex; \}/,
    'the discs show only in a panel, and in the bot tab\'s column');
  // 1 Dec 2026: a decision's page keeps its sheet there, as in the bot
  // tab's column, and its own bar's ↗ and × put the panel's bar away too.
  assert.match(block, /html:root \.dev-ws-side:not\(:has\(\.dev-decision\)\) \{\s+background: transparent;\s+box-shadow: none;/);
  assert.match(block, /\.dev-ws-side:has\(\.dev-thread-card, \.dev-decision\) > \.dev-ws-side-bar \{ display: none; \}/);
  assert.match(block, /html:root \.dev-ws-side:not\(:has\(\.dev-decision\)\) :is\(\.dev-ws-side-body, \.dev-ws-side-page, \.dev-request-sheet\) \{ background: transparent !important; \}/);
});

test('app.css: the cards go under the pill and under the reply box, and no further', () => {
  const at = CSS.indexOf('THE CARDS GO UNDER THE PILL AND UNDER THE REPLY BOX');
  assert.ok(at > 0);
  const block = CSS.slice(at, at + 6000);
  // The top: cut past the head's upper corners, on the id so the looks' own fade
  // (`html[data-skin] … #gc-thread-scroll`) no longer wins in the brand look.
  assert.match(block, /\.dev-request:has\(\.dev-thread-card\) :is\(#gc-thread-scroll, \.dev-request-scroll\) \{\n  --pill-cut: calc\(var\(--pill-top\) \+ 24px\);\n[\s\S]{0,300}?  -webkit-mask-image: linear-gradient\(to bottom, transparent var\(--pill-cut\), #000 var\(--pill-cut\)\), linear-gradient\(#000, #000\), linear-gradient\(#000, #000\);/);
  assert.doesNotMatch(block, /transparent 4px/, 'no fade across the gap over the pill');
  // Both cuts are the cards' column's: the top one, and the strip under the
  // reply box, the whole scroller less the timeline's column (20 Nov 2026:
  // the strip stopped 12px short of the cards' edges, with the box). The
  // timeline's column is a third layer, shown whole: it rises to the head's
  // top line beside it.
  assert.match(block, /--cards-x: calc\(var\(--composer-end, 0px\) \* \(1 - var\(--rtl-sign\)\) \/ 2\);/);
  assert.match(block, /\bmask-size: calc\(100% - var\(--composer-end, 0px\)\) calc\(100% - var\(--composer-tuck, 0px\)\), calc\(100% - var\(--composer-end, 0px\)\) var\(--composer-tuck, 0px\), var\(--composer-end, 0px\) 100%;/);
  assert.match(block, /\bmask-position: var\(--cards-x\) 0, var\(--cards-x\) 100%, calc\(\(1 \+ var\(--rtl-sign\)\) \* 50%\) 0;/);
  // The reply box is as wide as the cards over it: the bar has no side padding.
  assert.match(block, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) \.dev-request-sheet > \.messages-composer \{ padding-inline: var\(--thread-gutter, 0px\); \}/);
  // The scroller runs on under the card by its corner radius.
  assert.match(CSS, /\.messages-composer-card \{\n  border-radius: 22px;/, 'the tuck is the card\'s corner radius');
  assert.match(block, /\.dev-request-sheet:has\(> \.chat-status:empty \+ \.messages-composer > \.messages-composer-card\):not\(:has\(> \.messages-composer > :not\(\.hidden, :empty\) ~ \.messages-composer-card\)\) > :is\(#gc-thread-scroll, \.dev-request-scroll\) \{\n  --composer-tuck: 22px;\n  margin-bottom: calc\(-1 \* var\(--composer-tuck\)\);\n\}/);
  // The newest reply ends 12px over the box, plus the tuck, by a spacer: WebKit
  // leaves a grid scroller's end padding out of what it scrolls, and the wide
  // page's scroller is the two-column grid.
  assert.match(block, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) :is\(#gc-thread-scroll, \.dev-request-scroll\) \{ padding-bottom: 0 !important; \}/);
  assert.match(block, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) :is\(#gc-thread-scroll, \.dev-request-scroll\)::after \{\n  content: "";\n  display: block;\n  grid-column: 1 \/ -1;\n  height: calc\(12px \+ var\(--composer-tuck, 0px\)\);\n\}/);
  assert.doesNotMatch(block, /> :is\(#gc-thread-scroll, \.dev-request-scroll\) \{[^}]*padding-bottom: calc/, 'no end padding for WebKit to drop');
  // On a wide page the reply box ends where the card does, before the timeline.
  assert.match(CSS, /--thread-rail-gap: 20px;\n[\s\S]{0,200}--composer-end: calc\(var\(--thread-rail-w\) \+ var\(--thread-rail-gap\)\);/);
});

test("app.css: from 768px the reply box, the card's foot, keeps the card's edges where the page has a gutter", () => {
  // The box paints the card's foot (its white, its hairline sides, its lower
  // corners) and its padding is the 16px around the field, so the page's gutter
  // has to be its margin. Without it, beside the Workshop's list and in the
  // Homeroom bot tab's column, the box ran 12px past the card on each side.
  const at = CSS.indexOf('The box is the card\'s foot, so it keeps the card\'s edges.');
  assert.ok(at > 0, 'the rule is in app.css');
  const media = CSS.lastIndexOf('@media (min-width: 768px) {', at);
  const block = CSS.slice(media, CSS.indexOf('\n}\n', at));
  const composer = '#dev-topic-thread \\.dev-request\\[data-thread-page="request"\\]:has\\(\\.dev-thread-card\\) \\.dev-request-sheet > \\.messages-composer';
  assert.match(block, new RegExp(`#dev-topic-thread#dev-topic-thread \\.dev-request\\[data-thread-page="request"\\]:has\\(\\.dev-thread-card\\) \\.dev-request-sheet > \\.messages-composer \\{[^}]*padding: 4px 16px 12px;[^}]*border-radius: 0 0 20px 20px;[^}]*background-color: var\\(--one-surface\\);`));
  assert.match(block, new RegExp(`html:root:is\\(\\.in-side-panel\\.side-panel-beside-ai\\) ${composer},\\n  html:root \\.dev-ws-side ${composer} \\{\\n    margin-inline: var\\(--thread-gutter, 0px\\);\\n  \\}`));
  // The two places are the ones that set the gutter; alone the page has none,
  // and its box keeps the end margin that clears the timeline.
  assert.match(CSS, /:is\(html\.in-side-panel\.side-panel-beside-ai, \.dev-ws-side\) \.dev-request,\n:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread \{[^}]*--thread-gutter: 12px;/);
});

test('app.css: the Workshop panel covers the list below 1760px only while a plan is open beside the page', () => {
  assert.match(CSS, /@media \(max-width: 1759px\) \{\s+body:has\(\.dev-ws-side-body > #gc-spec-side-panel\.gc-spec-side-panel-open\) #dev-workshop:has\(> \.dev-ws\[data-ws-side-open\]\) \{ margin-inline-start: 0; max-width: none; \}/);
  assert.doesNotMatch(CSS, /@media \(max-width: 1759px\) \{\s+#dev-workshop:has/, 'not whenever the window is under 1760px');
});

test('app.css: the halves layout draws its edge only while the detail is open', () => {
  assert.match(CSS, /\.gc-tab-body:has\(> #gc-spec-side-panel\.gc-spec-side-panel-open\[data-detail="halves"\]\) > #dev-topic-thread,/);
  assert.doesNotMatch(CSS, /\.gc-tab-body:has\(> #gc-spec-side-panel\[data-detail="halves"\]\) > #dev-topic-thread,/);
});

test('the grip shows for a pointer that moved onto the line, never one the line arrived under, and at rest on touch', () => {
  assert.match(CSS, /@media \(hover: hover\) \{\s+:is\(\.split-handle\[data-armed\], \.side-panel-divider\):hover::before \{ opacity: \.5; \}/);
  assert.match(CSS, /@media \(hover: none\), \(pointer: coarse\) \{\s+:is\(\.split-handle, html:root \.side-panel-divider\)::before \{ opacity: \.5; \}/,
    'the at-rest grip on touch matches the hide rule\'s selector weight, or it is out-specified');
  assert.doesNotMatch(CSS, /@media \(pointer: coarse\) \{\s+:is\(\.split-handle, \.side-panel-divider\)::before \{ opacity: \.5; \}/,
    'the lighter selector never beat the hide rule, so it must not come back');
  const { armOnMove } = loadTsx('frontend/src/lib/split-drag.ts');
  const listeners = {};
  const attrs = new Set();
  const el = {
    addEventListener: (t, fn) => { listeners[t] = fn; },
    removeEventListener: (t) => { delete listeners[t]; },
    setAttribute: (n) => attrs.add(n),
    removeAttribute: (n) => attrs.delete(n),
  };
  const off = armOnMove(el);
  listeners.pointermove({ movementX: 0, movementY: 0 });
  assert.equal(attrs.has('data-armed'), false, 'the browser\'s own re-hover after a layout reports no movement');
  listeners.pointermove({ movementX: 3, movementY: 0 });
  assert.equal(attrs.has('data-armed'), true);
  listeners.pointerleave();
  assert.equal(attrs.has('data-armed'), false);
  off();
  assert.deepEqual(Object.keys(listeners), []);
});

test('a drag moves the line from the width the column had, towards whichever side the column is on', () => {
  const lib = loadTsx('frontend/src/lib/split-drag.ts');
  const listeners = {};
  const classes = new Set();
  const prevDoc = globalThis.document;
  globalThis.document = { documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) }, dir: 'ltr', getAttribute: () => 'ltr' } };
  try {
    const el = { addEventListener: (t, fn) => { listeners[t] = fn; }, removeEventListener: (t) => { delete listeners[t]; }, setPointerCapture() {} };
    const widths = [];
    let done = 0;
    lib.startSplitDrag({ button: 0, clientX: 500, pointerId: 1, currentTarget: el, preventDefault() {} },
      { start: () => 300, apply: (px) => widths.push(px), done: () => { done += 1; } });
    assert.ok(classes.has('side-panel-resizing'), 'held: frames stand aside, nothing selects');
    listeners.pointermove({ clientX: 540 });
    listeners.pointerup();
    assert.deepEqual(widths, [340]);
    assert.equal(done, 1);
    assert.ok(!classes.has('side-panel-resizing'));
    // The timeline is on the far side of its line: moving towards it widens it.
    lib.startSplitDrag({ button: 0, clientX: 500, pointerId: 1, currentTarget: el, preventDefault() {} },
      { start: () => 332, apply: (px) => widths.push(px), done: () => {}, trailing: true });
    listeners.pointermove({ clientX: 460 });
    listeners.pointerup();
    assert.equal(widths.at(-1), 372);
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
});

test('the head measures itself while full and tightens once the thread scrolls (thread-head-fit.ts)', () => {
  const { fitThreadHead, HEAD_TIGHT_AFTER_PX, HEAD_OPEN_BELOW_PX } = loadTsx('frontend/src/features/dev-board/topic/thread-head-fit.ts');
  assert.equal(HEAD_TIGHT_AFTER_PX, 24);
  assert.equal(HEAD_OPEN_BELOW_PX, 8);
  const props = new Map();
  const attrs = new Set();
  const listeners = {};
  const scroller = {
    scrollTop: 0,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  const page = {
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
    toggleAttribute: (name, on) => { if (on) attrs.add(name); else attrs.delete(name); },
    removeAttribute: (name) => attrs.delete(name),
    querySelector: (sel) => (sel === ':scope > .dev-request-sheet > .dev-request-scroll' ? scroller : null),
  };
  let height = 102;
  const fades = [];
  const words = { animate: (frames) => fades.push(frames) };
  const head = {
    closest: (sel) => (sel === '.dev-request' ? page : null),
    getBoundingClientRect: () => ({ height }),
    querySelector: (sel) => (sel === '.dev-thread-bar-text' ? words : null),
  };
  const undo = fitThreadHead(head);
  assert.equal(props.get('--thread-head-h'), '102px', 'the scroller starts under the full head');
  assert.equal(attrs.has('data-thread-head-tight'), false);
  scroller.scrollTop = 30;
  listeners.scroll();
  assert.equal(attrs.has('data-thread-head-tight'), true, 'scrolled: the head tightens');
  assert.equal(fades.length, 1, 'its words come up into the new layout');
  // 20 Nov 2026: a few pixels back over the line does not open it again.
  scroller.scrollTop = 20;
  listeners.scroll();
  scroller.scrollTop = 10;
  listeners.scroll();
  assert.equal(attrs.has('data-thread-head-tight'), true, 'still tight short of the top');
  assert.equal(fades.length, 1);
  scroller.scrollTop = 4;
  listeners.scroll();
  assert.equal(attrs.has('data-thread-head-tight'), false, 'back at the top: full again');
  assert.equal(fades.length, 2);
  scroller.scrollTop = 20;
  listeners.scroll();
  assert.equal(attrs.has('data-thread-head-tight'), false, 'and full until past the tighten line again');
  undo();
  assert.equal(props.has('--thread-head-h'), false);
  assert.deepEqual(Object.keys(listeners), [], 'the scroll listener goes with it');
  // Outside a thread page it touches nothing.
  height = 0;
  const noop = fitThreadHead({ closest: () => null, getBoundingClientRect: () => ({ height }) });
  assert.equal(typeof noop, 'function');
  // 20 Nov 2026: every head is the one card (thread-head.tsx), which fits
  // itself; both bars draw it, and a private thread with the bot draws it too.
  const card = read('frontend/src/features/dev-board/topic/thread-head.tsx');
  assert.match(card, /const head = useRef<HTMLElement>\(null\);\s+useThreadHeadFit\(head, true\);/);
  assert.match(card, /<header \{\.\.\.attrs\} ref=\{head\} className="messages-thread-header">/);
  for (const file of [CHANGE, REQUEST]) {
    const src = read(file);
    assert.match(src, /<ThreadHeadCard\s+lead=\{<ThreadShowList \/>\}\s+tile=\{<ThreadBarTile \/>\}/,
      'the way back to the list leads, then the tile (#6973)');
    assert.doesNotMatch(src, /useThreadHeadFit\(/, 'the card fits itself');
  }
  assert.match(read('frontend/src/features/messages/index.tsx'), /<ThreadHeadCard\s+attrs=\{\{ 'data-reply-head': 'alone' \}\}/);
});

test('on a wide page the head is the thread column\'s, and the timeline stands level with it (20 Nov 2026)', () => {
  // The head no longer overrides the wide layout's own width for the bar.
  const one = CSS.slice(CSS.indexOf('ONE THREAD, ONE HEADER (18 Nov 2026)'));
  const bar = one.match(/:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \{[^}]*\}/);
  assert.ok(bar, 'the head\'s bar rule');
  assert.doesNotMatch(bar[0], /margin-inline-end/, 'the bar takes the wide layout\'s end margin');
  // 1 Dec 2026: on a wide PAGE (888px of it, wherever it is drawn), not a wide window.
  const scope = 'html:root:not(.thread-page-any) :is(.gc-tab-body, .dev-ws-side-body):not(.thread-page-any) > #dev-topic-thread:not(.thread-page-any) .dev-request:has(.dev-request-rail:not(:empty))';
  const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(CSS, new RegExp(`${esc(scope)} \\.dev-request-bar \\{ margin-inline-end: calc\\(var\\(--thread-rail-w\\) \\+ var\\(--thread-rail-gap\\)\\); \\}`));
  // The timeline rises from under the head's height to the head's top line, and sticks there.
  assert.match(CSS, new RegExp(`${esc(scope)}:has\\(\\.dev-thread-card\\) \\.dev-request-rail \\{\\s+--rail-rise: calc\\(var\\(--pill-top\\) - var\\(--pill-under\\)\\);\\s+top: var\\(--rail-rise\\);\\s+margin-top: var\\(--rail-rise\\);\\s+max-height: calc\\(100% - var\\(--pill-top\\)\\) !important;`));
  // The grip between the two columns runs from the same top line.
  assert.match(CSS, /\.dev-request-rail-divider \{\s+display: block;\s+position: absolute;\s+z-index: 4;\s+top: var\(--pill-top\);/);
});

test('the project\'s tile centres its emoji or letter at the tile\'s own size (#7170)', () => {
  for (const cls of ['dev-thread-bar-tile', 'dev-thread-kicker-tile']) {
    assert.match(CSS, new RegExp(`\\.${cls} \\{[^}]*display: grid; place-items: center;`), `${cls} centres its content`);
    assert.match(CSS, new RegExp(`\\.${cls} \\{[^}]*line-height: 1;`), `${cls} draws one line`);
  }
  assert.match(CSS, /\.app-icon-tile:is\(\.dev-thread-bar-tile, \.dev-thread-kicker-tile\) > span:not\(\.app-icon-wait\) \{ font-size: inherit; line-height: 1; \}/,
    'the emoji follows the tile\'s size instead of its own 30px');
});

test('the head eases between its sizes and is measured only once it has settled (20 Nov 2026)', async () => {
  const at = CSS.indexOf('THE HEAD EASES (20 Nov 2026)');
  assert.ok(at > 0);
  const block = CSS.slice(at, at + 3000);
  assert.match(block, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) \.dev-thread-bar-tile \{ transition: width 180ms ease, height 180ms ease, border-radius 180ms ease, font-size 180ms ease; \}/);
  assert.match(block, /\.dev-request:has\(\.dev-thread-card\) > \.dev-request-back \{ transition: top 180ms ease; \}/, 'the way back stays level with the tile');
  assert.match(CSS, /\.dev-request-bar > \.messages-thread-header \{ transition: border-radius 180ms ease, padding 180ms ease, box-shadow 180ms ease; \}/);

  const { fitThreadHead } = loadTsx('frontend/src/features/dev-board/topic/thread-head-fit.ts');
  const props = new Map();
  const scroller = { scrollTop: 0, addEventListener() {}, removeEventListener() {} };
  const page = {
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
    toggleAttribute() {},
    removeAttribute() {},
    querySelector: () => scroller,
  };
  let height = 78;
  let easing = [];
  const head = {
    closest: () => page,
    getBoundingClientRect: () => ({ height }),
    querySelector: () => null,
    getAnimations: () => easing,
  };
  const prevRO = globalThis.ResizeObserver;
  let observed = null;
  globalThis.ResizeObserver = class { constructor(fn) { observed = fn; } observe() {} disconnect() {} };
  try {
    const undo = fitThreadHead(head);
    assert.equal(props.get('--thread-head-h'), '78px');
    // Mid-ease: an in-between height is never written.
    let done;
    easing = [{ finished: new Promise((r) => { done = r; }) }];
    height = 64;
    observed();
    observed();
    assert.equal(props.get('--thread-head-h'), '78px', 'not while it eases');
    // Settled: measured once, at its own size.
    easing = [];
    height = 80;
    done();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(props.get('--thread-head-h'), '80px', 'measured once it has settled');
    undo();
  } finally {
    if (prevRO === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = prevRO;
  }
});

test('a private thread with the bot is drawn on the public thread\'s page, from the same rules (20 Nov 2026)', () => {
  const messages = read('frontend/src/features/messages/index.tsx');
  // The page and the head are the public thread's own components.
  assert.match(messages, /const page = sheet;/);
  assert.match(messages, /<ThreadPage\s+kind="private"/);
  assert.match(messages, /<ThreadHeadCard\s+attrs=\{\{ 'data-reply-head': 'alone' \}\}\s+tile=\{<span className="dev-thread-bar-tile dev-thread-bar-face" data-reply-avatar="">/);
  assert.match(messages, /<div className="messages-thread-sub" data-private-thread-sub="">/, 'the lock line is the small line\'s part that gives way first');
  // 20 Nov 2026 (live-draft review, I): the head's Artifacts button, a pill sized to its word.
  assert.match(messages, /<ArtifactsButton [^>]*\n\s*hasArtifact=\{isDesignThread\(root, replies\)\} liveDraft=\{liveDraft\}\n\s*className="messages-thread-action messages-thread-preview dev-thread-head-text" \/>/);
  assert.match(read('frontend/src/features/messages/artifacts-button.tsx'), /<button type="button" className=\{className\} data-reply-preview="" data-reply-artifacts=""/);
  // The opening message is the first card, its foot where the thread went; the replies the second.
  assert.match(messages, /<div className="dev-thread-page-post" data-thread-page-post="">\s*<div className="dev-request-root dev-thread-card" data-thread-card="">/);
  assert.match(messages, /<PrivateThreadFoot where=\{privateWhere\}/);
  assert.match(messages, /<div className="dev-thread-page-replies" data-thread-page-replies="">\{repliesPart\}<\/div>/);
  const page = read('frontend/src/features/group-chat/thread-page.tsx');
  assert.match(page, /private: 'dev-request dev-private-thread',/);
  assert.match(read('frontend/src/features/group-chat/thread-shell.tsx'), /<ThreadPage\s+kind=\{change \? 'change' : decision \? 'decision' : 'request'\}/);
  // One set of rules: the private sheet's own copy is gone, the head's rules
  // name the AI screen beside the topic page, and a panel's name the private page.
  assert.doesNotMatch(CSS, /\.messages-reply-pane\[data-bot-sheet\] > \.messages-thread-header/, 'no copy of the head');
  assert.doesNotMatch(CSS, /max-width: 446px/, 'no strip in the middle of the column');
  assert.match(CSS, /:is\(#dev-topic-thread, #ai-screen, #dev-ws-chat\) \.dev-request:has\(\.dev-thread-card\) \.dev-request-bar \{\s+display: block !important;/);
  assert.match(CSS, /:is\(html\.in-side-panel\.side-panel-beside-ai, \.dev-ws-side\) \.dev-request,\n:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread \{\n  \/\* The page's gutter[^*]*\*\/\n  --thread-gutter: 12px;/);
  assert.match(CSS, /:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread :is\(\[data-thread-page-post\], \[data-thread-page-replies\]\) \{\n  min-width: 0;\n  border-radius: var\(--thread-card-r\);/, 'its two cards are painted as a panel\'s');
  assert.match(CSS, /:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread:has\(\.dev-thread-card\) \.dev-request-bar \.dev-thread-bar-tile\.dev-thread-bar-face \{ border-radius: 999px; \}/, 'its tile is the round face');
  // The head's word button is sized to its word, never the 36px disc.
  assert.match(CSS, /\.dev-request-bar \.messages-thread-action\.dev-thread-head-text \{\n  width: auto;\n  padding-inline: 14px;/);
});
