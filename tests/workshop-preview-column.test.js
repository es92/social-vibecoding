'use strict';

// A PREVIEW BESIDE THE WORKSHOP'S COLUMN (1 Dec 2026). The Homeroom bot tab
// opens a design, a plan or a change's before and after in a column beside
// the thread: list | thread | preview where the three fit, thread and preview
// in halves with the list stepped aside where they do not, the whole screen
// on a phone. The Workshop does the same now, from the same rule
// (frontend/src/features/detail/arrangement.ts), its room measured from where
// its List starts. This pins the rule, the Workshop's wiring, and the List
// coming back when the preview closes.

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadTsx, ROOT, fs } = require('./lib/render-tsx');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('previewFit: three where the page\'s room holds its floors, halves where it does not, full on a phone', () => {
  const a = loadTsx('frontend/src/features/detail/arrangement.ts');
  // The bot tab's floors add to the 1500px it has always made three columns from.
  assert.equal(a.threeNeeds(a.BOT_FLOORS), 1500);
  assert.equal(a.previewFit({ phone: false, room: 1500, floors: a.BOT_FLOORS }), 'three');
  assert.equal(a.previewFit({ phone: false, room: 1499, floors: a.BOT_FLOORS }), 'halves');
  // The Workshop, measured from its List's start: a 1440px window beside the
  // 212px sidebar (the List 16px in) holds the three; 1280px does not.
  const ws = (win) => a.previewFit({ phone: false, room: win - 212 - 16, floors: a.WORKSHOP_FLOORS });
  assert.equal(ws(1440), 'three');
  assert.equal(ws(1280), 'halves');
  assert.equal(ws(1180), 'halves');
  // A phone is the whole screen whatever the room; unmeasured (0) is halves, the prerender's.
  assert.equal(a.previewFit({ phone: true, room: 3000, floors: a.WORKSHOP_FLOORS }), 'full');
  assert.equal(a.previewFit({ phone: false, room: 0, floors: a.WORKSHOP_FLOORS }), 'halves');
  // The List's floor is the divider's own.
  assert.match(read('frontend/src/features/dev-board/workshop/side-divider.tsx'), new RegExp(`const LIST_MIN = ${a.WORKSHOP_FLOORS.list};`));
});

test('previewArrangement: the list steps aside for a preview in halves, and for the choice to put it away', () => {
  const { previewArrangement } = loadTsx('frontend/src/features/detail/arrangement.ts');
  const at = (o) => previewArrangement({ closed: false, open: true, preview: true, fits: 'three', phone: false, ...o });
  assert.deepEqual(at({}), { snaps: true, oneUp: false, layout: 'three', listAside: false });
  assert.deepEqual(at({ fits: 'halves' }), { snaps: false, oneUp: false, layout: 'halves', listAside: true });
  assert.deepEqual(at({ closed: true }), { snaps: true, oneUp: true, layout: 'halves', listAside: true });
  assert.deepEqual(at({ preview: false, fits: 'halves' }), { snaps: true, oneUp: false, layout: 'halves', listAside: false });
  assert.equal(at({ fits: 'full', phone: true }).listAside, false, 'a phone has no list beside a column');
});

test('the one rule is asked through detailLayout, and the Workshop\'s list through previewArrangement', () => {
  const detail = read('frontend/src/features/ai/detail.ts');
  assert.match(detail, /import \{ BOT_FLOORS, WORKSHOP_FLOORS, previewFit, threeNeeds, useRoom, workshopRoom, type DetailLayout \} from '\.\.\/detail\/arrangement';/);
  assert.match(detail, /if \(surface === 'workshop'\) return previewFit\(\{ phone: flags\.phone, room, floors: WORKSHOP_FLOORS \}\);/);
  assert.match(detail, /return previewFit\(\{ phone, room: wide \? threeNeeds\(floors\) : 0, floors \}\);/);
  // 10 Dec 2026: All workshop threads' list is the Workshop's (its own
  // listLayout went with its shell), so the Workshop's list is the one that asks.
  assert.match(read('frontend/src/features/dev-board/workshop/list-closed.ts'), /const \{ layout, listAside \} = previewArrangement\(\{/);
  assert.doesNotMatch(read('frontend/src/features/ai/list-closed.ts'), /previewArrangement|listLayout/);
});

function fakeRoot() {
  const attrs = new Map();
  return {
    attrs,
    toggleAttribute(name, on) { if (on) attrs.set(name, ''); else attrs.delete(name); },
    setAttribute(name, v) { attrs.set(name, String(v)); },
    removeAttribute(name) { attrs.delete(name); },
  };
}

test('the Workshop: a preview in halves steps the List aside, three narrows it, and closing the preview brings it back', () => {
  const store = new Map();
  const root = fakeRoot();
  global.window = { setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {}, localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
  global.document = { documentElement: root, addEventListener() {}, removeEventListener() {} };
  try {
    const ws = loadTsx('frontend/src/features/dev-board/workshop/list-closed.ts');
    const detail = loadTsx('frontend/src/features/ai/detail.ts');
    ws.resetWsListClosed();
    const leave = ws.drawWsDivider();
    assert.equal(ws.wsListHidden(), false);

    // Halves: the List is stepped aside, drawn as put away; the choice is not kept.
    assert.equal(ws.placeWsPreview('halves'), 'halves');
    assert.equal(ws.wsListHidden(), true);
    assert.equal(root.attrs.has('data-ws-list-closed'), true);
    assert.equal(root.attrs.get('data-ws-preview'), 'halves');
    assert.equal(store.has('homeroom:ws-side-list-closed'), false, 'never written as the person\'s choice');

    // The preview goes: the List comes back by itself.
    ws.placeWsPreview(null);
    assert.equal(ws.wsListHidden(), false);
    assert.equal(root.attrs.has('data-ws-list-closed'), false);
    assert.equal(root.attrs.has('data-ws-preview'), false);

    // Three: the List stays, at its floor (app.css reads data-ws-preview="three").
    ws.placeWsPreview('three');
    assert.equal(ws.wsListHidden(), false);
    assert.equal(root.attrs.get('data-ws-preview'), 'three');
    ws.placeWsPreview(null);

    // The way back while stepped aside is the preview's closing, as on the bot tab.
    detail.openDetail({ kind: 'plan', ref: { sessionId: 9 }, payload: { markdown: 'x' } });
    ws.placeWsPreview('halves');
    assert.equal(ws.WS_LIST.shows(), true, 'the heads offer the list button');
    ws.WS_LIST.restore();
    assert.equal(detail.detailEntry(), null, 'the preview closed');
    ws.placeWsPreview(null);
    assert.equal(ws.wsListHidden(), false);

    // The List put away by choice stays away when a preview closes.
    ws.setWsListClosed(true);
    ws.placeWsPreview('three');
    ws.placeWsPreview(null);
    assert.equal(ws.wsListHidden(), true);
    ws.setWsListClosed(false);
    leave();
  } finally {
    delete global.window;
    delete global.document;
  }
});

test('the Workshop wiring: the item\'s panel and the chat beside the List both place their preview', () => {
  const panel = read('frontend/src/features/dev-board/workshop/side-panel.tsx');
  assert.match(panel, /const detailLayout = useDetailLayout\('workshop'\);\s+const detailOpen = slotOpens\(useDetailState\(\)\.entry\);\s+useWsPreview\(detailOpen \? detailLayout : null\);/);
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /const layout = useDetailLayout\('workshop'\);[\s\S]*?useWsPreview\(previewHere \? layout : null\);/);
  // The same detail column, never a copy.
  assert.match(chat, /<section\s+className="dev-ws-chat-preview"\s+data-ws-chat-preview=\{layout\}[\s\S]*?<DetailPane layout=\{layout\} card \/>/);
  assert.match(chat, /import \{ DetailPane \} from '\.\.\/\.\.\/detail\/detail-pane';/);
  const divider = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(divider, /onClick=\{restoreWsList\}/, 'the list button brings the List back, closing a preview it stepped aside for');

  const { chatPreviewHere } = loadTsx('frontend/src/features/dev-board/list/beside-chat.tsx');
  const design = { kind: 'design', ref: { conversationId: 7, rootId: 9 } };
  assert.equal(chatPreviewHere(design, 7, 9), true);
  assert.equal(chatPreviewHere(design, 7, 10), false, 'another thread\'s design is not drawn here');
  assert.equal(chatPreviewHere(design, 8, 9), false);
  assert.equal(chatPreviewHere({ kind: 'plan', ref: { sessionId: 3 } }, 7, 9), false);
  assert.equal(chatPreviewHere(design, 7, null), false, 'a new chat has no preview');
  // A live draft's running preview opens the column too, instead of the whole window.
  assert.equal(chatPreviewHere({ kind: 'preview', ref: { sessionId: 4 } }, 7, 9), true);
  assert.equal(chatPreviewHere({ kind: 'preview', ref: { sessionId: 4 } }, 7, null), false);
  assert.match(read('frontend/src/features/staging/placement.ts'), /return slots\.find\(\(el\) => typeof el\.getClientRects === 'function' && el\.getClientRects\(\)\.length > 0\) \|\| slots\[0\] \|\| null;/,
    'the slot on screen, not the hidden bot tab\'s');

  // Drawn here, Open preview stays on the Workshop instead of going to the bot tab's thread (#6315).
  assert.match(read('frontend/src/features/ai/detail.ts'), /doc\.querySelectorAll\('\[data-ai-preview-pane\], \[data-ws-chat-preview\]'\)/);

  const css = read('public/css/app.css');
  assert.match(css, /html\[data-ws-preview="three"\] body \{ --dev-ws-side-list-w: 360px !important; \}/);
  assert.match(css, /#dev-ws-chat:has\(> \.dev-ws-chat-preview\) \{ flex-direction: row; \}/);
});

// 6 Dec 2026: the line between the private thread and its preview is a drag
// bar, as the Homeroom bot tab's is: it sets the preview's width, the thread
// takes the rest, and this device remembers the choice under the Workshop's
// own key (the tab's room is a different one).
test('the Workshop: the line between the thread and its preview is a drag bar', () => {
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /import \{ SidePanelDivider \} from '\.\.\/\.\.\/side-panel\/side-panel';/);
  assert.match(chat, /const previewRef = useRef<HTMLElement \| null>\(null\);/);
  // Its probe reads the preview's own box, with the floors of what stands
  // beside it: the thread's alone, or the List's, the thread's and the page's
  // chrome when the three columns are side by side.
  assert.match(chat, /const neighbourMin = layout === 'three'\s+\? WORKSHOP_FLOORS\.list \+ WORKSHOP_FLOORS\.thread \+ WORKSHOP_FLOORS\.chrome\s+: WORKSHOP_FLOORS\.thread;/);
  assert.match(chat, /return \{ \.\.\.probe, neighbourMin, selfMin: MIN_PANEL_W, endAt: inlineStartOf\(box\) \+ box\.width \};/);
  // Drawn inside the section before what it holds, and never when the preview
  // has the whole screen.
  const section = chat.slice(chat.indexOf('<section'), chat.indexOf('</section>'));
  assert.match(section, /ref=\{previewRef\}\s+id="dev-ws-chat-preview"/);
  assert.match(section, /\{layout === 'full' \? null : \(\s+<SidePanelDivider[\s\S]*?id="ws-preview-divider"[\s\S]*?controls="dev-ws-chat-preview"[\s\S]*?widthKey=\{WS_PREVIEW_WIDTH_KEY\}[\s\S]*?probe=\{wsPreviewProbe\}/);
  assert.ok(section.indexOf('<SidePanelDivider') < section.indexOf('<DetailPane'), 'the bar is before what the preview holds');

  const resize = read('frontend/src/features/side-panel/resize.ts');
  assert.match(resize, /export const WS_PREVIEW_WIDTH_KEY = 'usernode_ws_preview_w_v1';/);
  assert.match(resize, /\[WS_PREVIEW_WIDTH_KEY\]: '--ws-preview-chosen-w',/);

  // The preview takes the remembered width, its default still the even half,
  // and the thread keeps its 360px; the bar stands on the section's edge.
  const css = read('public/css/app.css');
  assert.match(css, /#dev-ws-chat \{[^}]*--ws-preview-w: clamp\(320px, var\(--ws-preview-chosen-w, 50%\), calc\(100% - 360px\)\);/);
  assert.match(css, /#dev-ws-chat > \.dev-ws-chat-preview \{\s+position: relative; flex: 0 0 var\(--ws-preview-w\);/);
  assert.doesNotMatch(css, /#dev-ws-chat > \.dev-ws-chat-preview \{[^}]*flex: 1 1 50%/);
  assert.match(css, /#dev-ws-chat > \.dev-ws-chat-preview > #ws-preview-divider \{\s+position: absolute; inset-inline-start: calc\(var\(--ws-column-gap\) \/ 2 - 12px - var\(--divider-w\) \/ 2\); inset-inline-end: auto;\s+top: 20px; bottom: calc\(12px \+ 20px\);/);
  assert.match(css, /#dev-ws-chat > \.dev-ws-chat-preview\[data-ws-chat-preview="full"\] > #ws-preview-divider \{ display: none; \}/);
});

// 7 Dec 2026: "these aren't lined up? And, the divider bar with the artifact
// panel isn't centered". At 1920 × 907 the List's head stood at 67, the
// thread's at 60 and the artifact's at 68; the grip stood 4px towards the
// artifact in the 16px between the cards (1px from its card, 9px from the
// thread's) and 14px under their middle. The column's top line, 8px under the
// header, is the one the thread's head, a request's head, the List's pinned
// head and the bot tab's three heads already stand on, so the other two move
// to it, and the bar moves into the middle of the gap. Measured after: all
// three at 60 (also at 1440, and the thread and the artifact at 1280, where
// the List steps aside), the grip 5px from each card and level with their
// middle.
// Then: "maybe the gap should be slightly less wide on the area between the
// thread list and the thread? To match between the thread and the
// artifact?" The List and the thread stood 28px apart (620 → 648), the
// thread and the artifact 16px. Both gaps read `--ws-column-gap` now: 16px
// each (620 → 636 and 1260 → 1276), with the List and a thread alone, and
// with a request in the column, each grip in its gap's middle. These read the
// figures the arithmetic is made of, so a change to one of them shows here.
test('the Workshop: the List, the thread and the preview start on one top line, one gap apart, and each grip stands in the middle of its gap', () => {
  const css = read('public/css/app.css');
  const px = (s) => { const m = /^(-?\d+(?:\.\d+)?)px$/.exec(s.trim()); assert.ok(m, `a px figure: ${s}`); return Number(m[1]); };
  const ruleBody = (selectorRe) => { const m = selectorRe.exec(css); assert.ok(m, `rule ${selectorRe}`); return m[1]; };

  // The column's top line: 8px under the header.
  const side = ruleBody(/\n\.dev-ws-side \{([^}]*)\}/);
  const sideTop = /top: calc\(var\(--browser-banner-h, 0px\) \+ var\(--platform-header-h, 3\.25rem\) \+ var\(--platform-safe-top, 0px\) \+ (\d+px)\);/.exec(side);
  assert.ok(sideTop, 'the column starts a gap under the header');
  const LINE = px(sideTop[1]);
  assert.equal(LINE, 8);

  // The thread's head card stands on it.
  assert.match(css, /html:root :is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread:has\(\.dev-thread-card\) \{ --pill-top: 0px; \}/);

  // One gap between the Workshop's columns, declared once.
  const gapDecls = css.match(/--ws-column-gap: [^;]+;/g) || [];
  assert.deepEqual(gapDecls, ['--ws-column-gap: 16px;'], 'one figure, declared once');
  const GAP = 16;
  assert.match(ruleBody(/\nbody \{([^}]*--dev-ws-list-inset[^}]*)\}/), /--ws-column-gap: 16px;/, 'on body, where the column\'s figures are');

  // The cards inside a column keep 12px from its box (the pages'
  // `--thread-gutter`), the room for their shadows.
  assert.match(css, /:is\(#ai-screen, #dev-ws-chat\) \.dev-private-thread \{\s+\/\*[^*]*\*\/\s+--thread-gutter: 12px;/);
  const gutter = 12;

  // The List to the column: beside the List the gap is the shared one, and
  // the sheetless column's box starts 12px before it, so its cards start the
  // gap after the List's.
  assert.match(css, /@media \(min-width: 768px\) \{\s+body:has\(#dev-workshop > \.dev-ws\[data-ws-tab="all"\]\[data-ws-list-split\]\) \{\s+--dev-ws-list-inset: var\(--list-edge-gap, 16px\);\s+--dev-ws-list-gap: var\(--ws-column-gap\);\s+\}\s+\}/);
  assert.match(ruleBody(/\nhtml:root \.dev-ws-side:not\(:has\(\.dev-decision\)\) \{([^}]*)\}/), new RegExp(`inset-inline-start: calc\\(var\\(--dev-ws-side-start\\) \\+ var\\(--dev-ws-list-inset\\) \\+ var\\(--dev-ws-side-list-w\\) \\+ var\\(--dev-ws-list-gap\\) - ${gutter}px\\);`), 'the column\'s box reaches back by the cards\' gutter');
  // Its grip places itself in the middle of the gap it measures.
  const divider = read('frontend/src/features/dev-board/workshop/side-divider.tsx');
  assert.match(divider, /: \(rtl \? \(l\.left \+ c\.right\) \/ 2 : \(l\.right \+ c\.left\) \/ 2\);/, 'halfway from the List\'s edge to the column\'s card');

  // The thread to the preview: the thread's cards end `gutter` before the
  // section, and the section pads the rest of the gap at its start, so the
  // preview's cards start the same gap after the thread's. Its first card
  // stands on the column's line: it pads its far side and its foot, not its
  // top.
  const section = ruleBody(/\n#dev-ws-chat > \.dev-ws-chat-preview \{([^}]*)\}/);
  const pad = /padding: (\S+) (\S+) (\S+) calc\(var\(--ws-column-gap\) - (\d+px)\);/.exec(section);
  assert.ok(pad, 'the preview\'s start pads the rest of the shared gap');
  const [padTop, , padBottom] = pad.slice(1, 4).map((v) => (v === '0' ? 0 : px(v)));
  assert.equal(px(pad[4]), gutter, 'what the thread\'s gutter has not already left');
  const padStart = GAP - gutter;
  assert.equal(gutter + padStart, GAP, 'thread to preview is the List-to-column gap');
  assert.equal(padTop, 0, 'the preview\'s head card is on the column\'s top line, level with the thread\'s');

  // The List's head rests where it pins, `--ws-head-gap` under the header's
  // foot, which is the column's line: the margin takes back what stands above
  // it at rest (the sheet's 1px line, #dev-body's 4px, the 10px column gap).
  // Board and List share the one line now, with or without a column (#7521):
  // the Board is given the 8px fallback, since only the List declares it.
  const headGapRe = /\nhtml:root #dev-workshop \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \{ --ws-head-gap: (\d+)px; \}/;
  assert.match(css, headGapRe);
  assert.equal(Number(headGapRe.exec(css)[1]), LINE, 'pinned, the List\'s head is on the column\'s line');
  assert.match(css, /html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\] \.dev-ws-pane-head \{ top: calc\(var\(--ws-pin-top, 0px\) \+ var\(--ws-head-gap\)\); \}/);
  const sheetLine = px(/\n\.dc-lift \{[^}]*border-top: (\d+px) solid var\(--app-sheet-line\);/.exec(css)[1]);
  const bodyPad = px(/html:root body:has\(#platform-header \.header-place-name\) #dev-body:has\(> #dev-workshop > \.dev-ws\[data-ws-tab="all"\]\) \{ padding-top: (\d+px); \}/.exec(css)[1]);
  const wsGap = px(/\n\.dev-ws \{ display: flex; flex-direction: column; gap: (\d+px); \}/.exec(css)[1]);
  const rest = /@media \(min-width: 768px\) \{\s+(?:[^\n{}]*#ai-screen[^\n{}]*,\n\s*)?html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\] \.dev-ws-pane-head \{\s+margin-block-start: calc\(var\(--ws-head-gap, 8px\) - (\d+px) - (\d+px) - (\d+px)\);\s+\}\s+\}/.exec(css);
  assert.ok(rest, 'Board and List heads rest where they pin, with or without a column');
  // At rest the head is sheetLine + bodyPad + wsGap under the header, plus
  // the margin, `--ws-head-gap` less those three: the head gap, the line.
  assert.deepEqual(rest.slice(1).map(px), [sheetLine, bodyPad, wsGap], 'the margin takes back the sheet\'s line, the page padding and the column gap');
  assert.equal(sheetLine + bodyPad + wsGap, 15, 'the 15px it stood under the header at rest, 7px under the line');

  // Version H's drawn bar is `--h-bar-h` tall, not `--platform-header-h`, so
  // the column is placed from it: the same 8px line as the heads (#7521).
  assert.match(css, /html:root:is\(:not\(\[data-app-tone\]\), \[data-project-color\]\) body:has\(> #platform-tabs:not\(\.hidden\):not\(\.platform-tabs-route-hidden\)\):not\(:has\(#admin-screen:not\(\.hidden\)\)\) > \.dev-ws-side \{\s+top: calc\(var\(--browser-banner-h, 0px\) \+ var\(--h-bar-h\) \+ var\(--platform-safe-top, 0px\) \+ 8px\);\s+\}/, 'the column starts where the heads do, 8px under version H\'s drawn bar');
  assert.match(css, /html:root:is\(:not\(\[data-app-tone\]\), \[data-project-color\]\) body:has\(> #platform-tabs:not\(\.hidden\):not\(\.platform-tabs-route-hidden\)\):not\(:has\(#admin-screen:not\(\.hidden\)\)\) > \.dev-ws-side\.dev-ws-side-empty \{\s+top: calc\(var\(--browser-banner-h, 0px\) \+ var\(--h-bar-h\) \+ var\(--platform-safe-top, 0px\) \+ 10px\);\s+\}/, 'the empty box keeps its own slightly larger gap, measured from the same bar');

  // The preview's grip: centred on the bar, whose middle stands in the
  // middle of the gap, which runs from `gutter` before the section's edge to
  // `GAP - gutter` after it; and it runs from below the card's top corner to
  // above its foot's.
  const radius = px(/#dev-ws-chat > \.dev-ws-chat-preview :is\(\.detail-card-head, \.detail-card-body\) \{\s+border-radius: (\d+px);/.exec(css)[1]);
  const bar = ruleBody(/\n#dev-ws-chat > \.dev-ws-chat-preview > #ws-preview-divider \{([^}]*)\}/);
  const at = /inset-inline-start: calc\(var\(--ws-column-gap\) \/ 2 - (\d+px) - var\(--divider-w\) \/ 2\);/.exec(bar);
  assert.ok(at, 'the bar stands half the shared gap on from the thread\'s cards');
  assert.equal(px(at[1]), gutter, 'counted from the thread\'s cards, `gutter` before the section');
  const middle = GAP / 2 - gutter;
  assert.equal(middle, (-gutter + padStart) / 2, 'the middle of [-gutter, padStart]');
  assert.notEqual(middle, 0, 'the cards\' insets differ, so the section\'s edge alone is not the middle');
  const tb = /top: (\d+px); bottom: calc\((\d+px) \+ (\d+px)\);/.exec(bar);
  assert.ok(tb, 'the bar\'s top and foot');
  assert.equal(px(tb[1]), padTop + radius, 'from below the card\'s top corner');
  assert.deepEqual([px(tb[2]), px(tb[3])], [padBottom, radius], 'to above its foot\'s corner');
  assert.equal(px(tb[1]) - padTop, px(tb[3]), 'the same way in from both of the card\'s ends, so the grip is level with the cards\' middle');
});

// 4 Dec 2026: NEW CHAT NEVER LEAVES THE PROJECT. Under 1180px (and on a
// phone) there is no room beside the Workshop for the chat, and New chat, or
// a private thread's row, went to the All workshop threads page instead,
// under the Communities tab. They open the same chat over the Workshop now.
test('the Workshop: with no room beside it, New chat opens over the Workshop, and its list button goes back', () => {
  const store = new Map();
  const root = fakeRoot();
  global.window = { setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {}, localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } };
  global.document = { documentElement: root, addEventListener() {}, removeEventListener() {} };
  try {
    const ws = loadTsx('frontend/src/features/dev-board/workshop/list-closed.ts');
    ws.resetWsListClosed();
    assert.deepEqual([ws.wsChatOver(), ws.wsListHidden()], [false, false]);
    let left = 0;
    const gone = ws.showWsChatOver(() => { left += 1; });
    // No divider is drawn there (nothing stands beside the column), and the Workshop is still put away.
    assert.deepEqual([ws.wsChatOver(), ws.wsListHidden()], [true, true]);
    assert.deepEqual([root.attrs.has('data-ws-chat-over'), root.attrs.has('data-ws-list-closed')], [true, true]);
    assert.equal(ws.WS_LIST.shows(), true, 'the column\'s heads offer the list button');
    // The list button leaves the chat; the device's own choice for a wide window is not written.
    ws.WS_LIST.restore();
    assert.equal(left, 1);
    assert.equal(store.has('homeroom:ws-side-list-closed'), false);
    gone();
    assert.deepEqual([ws.wsChatOver(), ws.wsListHidden()], [false, false]);
    assert.deepEqual([root.attrs.has('data-ws-chat-over'), root.attrs.has('data-ws-list-closed')], [false, false]);
    // A later visit's going does not end the one that replaced it.
    const first = ws.showWsChatOver(() => {});
    const second = ws.showWsChatOver(() => {});
    first();
    assert.equal(ws.wsChatOver(), true);
    second();
    assert.equal(ws.wsChatOver(), false);
  } finally {
    delete global.window;
    delete global.document;
  }
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  // The chat is wanted beside the List on a wide window, or over the Workshop once it was asked for.
  assert.match(workshop, /const chatBeside = listView && sideWide;\s+const \[chatOver, setChatOver\] = useState\(false\);\s+const chatShown = \(chatBeside \|\| chatOver\) && pageShown;\s+const chatWanted = chatShown && signedIn;/);
  const newChat = workshop.slice(workshop.indexOf('const newChatBeside = (): boolean => {'), workshop.indexOf('const openNewChatFromHead = () => {'));
  assert.doesNotMatch(newChat, /sideWide/, 'a narrower window is no reason to leave the project');
  assert.match(newChat, /if \(!signedIn \|\| !v\.slug\) return false;/, 'only a guest, who has no chat, is sent to the bot page\'s door');
  assert.match(newChat, /if \(!chatBeside\) setChatOver\(true\);\s+return true;/);
  const row = workshop.slice(workshop.indexOf('const openThreadBeside = (rootId: number): boolean => {'), workshop.indexOf('const newChatBeside = (): boolean => {'));
  assert.match(row, /setChatAt\(\{ threadRootId: rootId, focusMessageId: null \}\);\s+if \(!chatBeside\) setChatOver\(true\);\s+return true;/, 'a private thread\'s row opens the same way');
  // While it is up it owns the list button and the next Back; room beside the List again ends it.
  assert.match(workshop, /const hide = showWsChatOver\(leave\);\s+let backed = false;\s+const release = pushDismissible\(\(\) => \{ backed = true; leave\(\); return true; \}\);/);
  assert.match(workshop, /useEffect\(\(\) => \{ if \(chatBeside \|\| !pageShown\) setChatOver\(false\); \}, \[chatBeside, pageShown\]\);/);
  // 7 Dec 2026: the column also takes the thread an address named
  // (`/app/<slug>/workshop/thread/<id>`), and hears when it has settled.
  assert.match(workshop, /<BesideChat botId=\{botId\} failed=\{botFailed\} onRetry=\{retryBot\} slug=\{slug\} project=\{slug\} at=\{chatAt\} over=\{!chatBeside\} arrived=\{arrivedRoot\} onArrivedSettled=\{\(\) => setArrivedRoot\(null\)\} \/>/);
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  // 9 Dec 2026: the aside also carries its ref and the list's band (useListBand).
  assert.match(chat, /data-ws-chat-over=\{over \? '' : undefined\} ref=\{asideRef\} style=\{bandStyle\}>\s+\{over \? null : <SideDivider \/>\}/, 'no line to drag over the Workshop');
  assert.match(chat, /if \(over && closed\) \{ restoreWsList\(\); return; \}/, 'a thread closed there goes back to the Workshop');
  const css = read('public/css/app.css');
  assert.match(css, /html\[data-ws-chat-over\] body #dev-forum-scroll \{ visibility: hidden; \}/);
  assert.match(css, /html:root\[data-ws-chat-over\] body > \.dev-ws-side \{\s+inset-inline-end: 0; bottom: 0;\s+border-radius: 0; background: transparent; background-color: transparent; box-shadow: none;\s+overflow: visible;\s+\}/);
});

// 4 Dec 2026: in a private thread's column the reply box is the discussion
// card's foot (1 Dec), but 12px of the page showed between the two, and the
// box lost New chat's edge and its ring the moment the first message was sent.
test('a private thread\'s reply box joins its discussion card, and keeps New chat\'s edge and focus ring', () => {
  const css = read('public/css/app.css');
  // The spacer under the card goes: the rule names the scroller as THE FOOT IS A SPACER does, so it outranks it.
  const spacer = 'html:root :is(#dev-topic-thread, #ai-screen, #dev-ws-chat) .dev-request:has(.dev-thread-card) :is(#gc-thread-scroll, .dev-request-scroll)::after';
  const none = 'html:root :is(#ai-screen, #dev-ws-chat) .dev-request.dev-private-thread:has(.dev-thread-card) :is(#gc-thread-scroll, .dev-request-scroll)::after';
  assert.ok(css.includes(`${spacer} {`), 'the spacer\'s rule');
  assert.ok(css.includes(`${none} { height: 0; }`), 'the private thread\'s rule that takes it away');
  assert.ok(css.indexOf(`${none} { height: 0; }`) > css.indexOf(`${spacer} {`), 'declared after it');
  // Ids, then classes and pseudo-classes, then elements: `:is()` and `:has()` count their heaviest argument.
  const weight = (selector) => {
    const flat = selector.replace(/:is\(([^()]*)\)/g, (_m, list) => (list.includes('#') ? '#x' : '.x')).replace(/:has\(([^()]*)\)/g, '.x');
    return [(flat.match(/#/g) || []).length, (flat.match(/\.|:(?!:)/g) || []).length, (flat.match(/(^|[\s>])[a-z]|::/g) || []).length];
  };
  const [a, b] = [weight(none), weight(spacer)];
  assert.ok(a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]), `outranks the spacer: ${a} over ${b}`);
  // The box: New chat's own hairline, lift and accent ring. Since 10 Dec 2026
  // (THE MESSAGE BOX IS ONE BOX) it is the same rule, not a copy in the same
  // words: one selector list carries the edge for New chat, Messages, a
  // request's replies and the private thread, and one carries the ring for
  // New chat and the private thread.
  const newChat = 'html:root [data-bot-new-thread-pane] .messages-composer-card';
  const box = 'html:root :is(#ai-screen, #dev-ws-chat) .dev-request.dev-private-thread .dev-request-sheet > .messages-composer .messages-composer-card';
  const messages = 'html:root :is(#messages-screen .messages-thread-pane, #messages-screen .messages-reply-pane, #dev-topic-thread .dev-request-sheet) .messages-composer-card';
  const edge = `${newChat},\n${messages},\n${box} {`;
  assert.ok(css.includes(edge), 'one rule gives every message box its edge');
  const edgeBody = css.slice(css.indexOf(edge), css.indexOf('}', css.indexOf(edge)));
  assert.match(edgeBody, /background: var\(--one-surface\);/);
  assert.match(edgeBody, /box-shadow: inset 0 0 0 1px var\(--one-field-line\), 0 6px 18px -10px rgb\(18 26 14 \/ 0\.35\);/);
  const ring = `${newChat}:focus-within,\n${box}:focus-within {`;
  assert.ok(css.includes(ring), 'one rule gives New chat\'s box and the thread\'s their ring');
  const ringBody = css.slice(css.indexOf(ring), css.indexOf('}', css.indexOf(ring)));
  assert.match(ringBody, /box-shadow: inset 0 0 0 2px var\(--accent\), 0 6px 18px -10px rgb\(18 26 14 \/ 0\.35\);/);
  // No second copy: the thread's box is named in no other rule that sets an edge.
  const copies = css.split(box).length - 1;
  assert.equal(copies, 2, 'the private thread\'s box is named only in the shared edge and ring');
  // A list, never one `:is()`: each selector keeps its own weight.
  assert.doesNotMatch(css, /:is\(\[data-bot-new-thread-pane\][^)]*#/);
});

// 6 Dec 2026: Open editor carries a live start to the Workshop, whose column
// opens at once and starts the preview even over a resting new chat.
test('a live start waiting opens the Workshop\'s chat column at once (Open editor)', () => {
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(workshop, /import \{ liveStartWaiting \} from '\.\.\/\.\.\/messages\/new-chat-carry';/);
  assert.match(workshop,
    /if \(!signedIn \|\| !v\.slug \|\| tab !== 'all'\) return;\s*if \(!liveStartWaiting\(\)\) return;\s*newChatBeside\(\);/,
    'the arrival opens the column, over the Workshop where there is no room beside its list');
  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /import \{ liveStartWaiting \} from '\.\.\/\.\.\/messages\/new-chat-carry';/);
  assert.match(chat,
    /if \(!threadOpen && !asked\.current && liveStartWaiting\(\)\) \{\s*startNewThread\(botId, newChatPreset\(\)\);\s*return;\s*\}/,
    'the resting new chat is started again so it takes the carry');
});

test('the Workshop\'s new chat holds still as the list beside it opens and shuts (9 Dec 2026)', () => {
  const { restingHeight } = loadTsx('frontend/src/features/dev-board/list/beside-chat.tsx');
  const seen = new Map();
  const shut = [
    { key: 'needs', height: 92, resting: true },
    { key: 'others', height: 92, resting: true },
    { key: 'progress', height: 92, resting: true },
    { key: 'done', height: 114, resting: true },
  ];
  // All shut: the list as it is (what it holds besides its sections counts too), and each section is kept.
  assert.equal(restingHeight(400, shut, seen), 400);
  assert.equal(seen.get('progress'), 92);
  // In progress open (or still folding away): it counts at the height it rested at, so the foot stays put.
  const open = shut.map((s) => (s.key === 'progress' ? { key: 'progress', height: 520, resting: false } : s));
  assert.equal(restingHeight(828, open, seen), 400);
  // Opened before it was ever seen shut: a resting sibling's height, never Done's.
  assert.equal(restingHeight(828, open, new Map()), 400);
  const doneOpen = shut.map((s) => (s.key === 'done' ? { key: 'done', height: 600, resting: false } : s));
  assert.equal(restingHeight(886, doneOpen, new Map()), 378, 'Done never seen shut: a sibling\'s height, the nearest there is');
  assert.equal(restingHeight(886, doneOpen, seen), 400);
  // Nothing resting and nothing seen: as it is.
  assert.equal(restingHeight(500, [{ key: 'needs', height: 500, resting: false }], new Map()), 500);

  const chat = read('frontend/src/features/dev-board/list/beside-chat.tsx');
  assert.match(chat, /bottom: rect\.top \+ by \+ restingHeight\(rect\.height, sectionsOf\(list\), seen\)/, 'the band\'s foot is the list at rest');
  assert.match(chat, /resting: el\.dataset\.boardCard === 'shut' && \(!fold \|\| fold\.getBoundingClientRect\(\)\.height < 0\.5\),/, 'a section folding away is not at rest yet');
});
