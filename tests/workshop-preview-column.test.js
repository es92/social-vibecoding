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

test('both pages ask the one rule: the bot tab through detailLayout and listLayout, the Workshop through useDetailLayout', () => {
  const detail = read('frontend/src/features/ai/detail.ts');
  assert.match(detail, /import \{ BOT_FLOORS, WORKSHOP_FLOORS, previewFit, threeNeeds, useRoom, workshopRoom, type DetailLayout \} from '\.\.\/detail\/arrangement';/);
  assert.match(detail, /if \(surface === 'workshop'\) return previewFit\(\{ phone: flags\.phone, room, floors: WORKSHOP_FLOORS \}\);/);
  assert.match(detail, /return previewFit\(\{ phone, room: wide \? threeNeeds\(floors\) : 0, floors \}\);/);
  assert.match(read('frontend/src/features/ai/list-closed.ts'), /const \{ snaps, oneUp, layout \} = previewArrangement\(at\);/);
  // The bot tab's own call is unchanged, and its listLayout keeps its answers.
  const { listLayout } = loadTsx('frontend/src/features/ai/list-closed.ts');
  assert.deepEqual(listLayout({ closed: true, open: true, preview: true, fits: 'three', phone: false }), { snaps: true, oneUp: true, layout: 'halves' });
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
