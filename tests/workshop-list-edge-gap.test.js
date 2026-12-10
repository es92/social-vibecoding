'use strict';

// THE WORKSHOP'S LIST STARTS WHERE THE BOT TAB'S DOES (1 Dec 2026).
//
// Beside an open column the Homeroom bot tab's list stood 16px after the rail
// and the Workshop's List 52px (the page's 24px gutter, #dev-body's 4px and
// the list's own 24px), measured at 1280, 1440 and 1920 with the sidebar
// shown and folded. The gap from the list to the column beside it was 28px in
// both and the tops matched. Both now read one figure, `--list-edge-gap`, so
// they cannot drift: the bot tab's cards' side margin (PLANE in
// features/ai/lists.tsx) and its folded list's gap, and the Workshop List's
// start.
//
// 7 Dec 2026: the Workshop List's gap to the column is the Workshop's own
// `--ws-column-gap` now (16px), the gap the thread leaves before its preview
// (workshop-preview-column.test.js pins the two together). The bot tab keeps
// its 28px.
//
// 10 Dec 2026: the List view is one card (workshop-one-card.test.js). Its
// block sets the same two figures again for the List view, the inset to the
// card's start and the gap to nothing, and places the column by the same
// sum, so what is pinned here still holds: one sum, no figure of a rule's own.
//
// What this pins, read off app.css's parsed rules:
//  - `--list-edge-gap` is declared once, on :root.
//  - The bot tab's two readers use it (its cards' margin, its folded gap).
//  - On a window of 768px or more, the List view sets the Workshop's inset
//    from it and its gap from `--ws-column-gap`, and every rule that places
//    the column after the list reads those two (no 24px or 32px of its own),
//    so the column follows.
//  - The list's own margin reads the inset, and the page strip gives back the
//    gutter the inset counts through.
//  - The list dragged away keeps its own placement (it does not read them).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
// app.css carries a stray top-level `}` that browsers skip and postcss
// refuses; parse around it (as workshop-list-closed-cascade.test.js does).
const root = postcss.parse(css.replace('#f87171; } }', '#f87171; }'));
const lists = fs.readFileSync(path.join(ROOT, 'frontend/src/features/ai/lists.tsx'), 'utf8');

const SPLIT = '.dev-ws[data-ws-tab="all"][data-ws-list-split]';
const GAP = /var\(--list-edge-gap(?:,\s*16px)?\)/;

function decls(prop) {
  const out = [];
  root.walkDecls(prop, (d) => { out.push(d); });
  return out;
}
function inMedia(node) {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === 'media') return p.params;
  return null;
}

test('--list-edge-gap is one figure, declared once on :root', () => {
  const found = decls('--list-edge-gap');
  assert.equal(found.length, 1, 'declare it once: a second value is a second figure');
  assert.equal(found[0].parent.selector, ':root');
  assert.equal(found[0].value, '16px');
});

test('the bot tab reads it: its cards\' side margin', () => {
  assert.match(lists, /const PLANE = `mx-\[var\(--list-edge-gap,16px\)\] \$\{SHEET\}`;/);
  // 10 Dec 2026: the tab's own folded list (and the column widths it set) went
  // with its shell; its list is the Workshop's, placed by the same sum.
  assert.equal(decls('--ai-main-w').length, 0);
});

test('the List view takes its inset and gap from it, on a window of 768px or more', () => {
  const rules = [];
  root.walkRules((r) => { if (r.selector.startsWith('body:has(#dev-workshop > ' + SPLIT + ')')) rules.push(r); });
  assert.equal(rules.length, 1);
  const [rule] = rules;
  assert.match(inMedia(rule) || '', /min-width:\s*768px/);
  const get = (p) => rule.nodes.find((n) => n.type === 'decl' && n.prop === p)?.value;
  assert.match(get('--dev-ws-list-inset') || '', /^var\(--list-edge-gap(?:,\s*16px)?\)$/);
  assert.match(get('--dev-ws-list-gap') || '', /^var\(--ws-column-gap\)$/, 'the gap beside the preview, one figure for both');
  // Elsewhere the defaults keep the board's and the boxed panel's placement.
  const body = decls('--dev-ws-list-inset').filter((d) => d.parent.selector === 'body');
  assert.equal(body.length, 1);
  assert.equal(body[0].value, 'calc(var(--platform-gutter, 0px) + 24px)');
});

test('every rule that puts the column after the list reads the inset and the gap', () => {
  const after = decls('inset-inline-start').filter((d) => /\.dev-ws-side\b/.test(d.parent.selector)
    && /--dev-ws-side-list-w/.test(d.value));
  assert.ok(after.length >= 2, 'the panel and the sheetless panel both place the column');
  for (const d of after) {
    assert.match(d.value, /var\(--dev-ws-list-inset\)/, `${d.parent.selector} reads the list's inset`);
    assert.match(d.value, /var\(--dev-ws-list-gap\)/, `${d.parent.selector} reads the gap`);
    assert.doesNotMatch(d.value, /\+ 24px|\+ 32px/, `${d.parent.selector} keeps a figure of its own`);
  }
});

test('the list stands at the inset, and the page strip gives the gutter back', () => {
  let margin = null; let strip = null;
  root.walkRules((r) => {
    if (r.selector === `html:root body #dev-workshop:has(> ${SPLIT})`) {
      margin = r.nodes.find((n) => n.type === 'decl' && n.prop === 'margin-inline-start')?.value;
    }
    if (r.selector === `html:root body #app-content > :has(> #dev-forum-scroll > #dev-body > #dev-workshop > ${SPLIT})`) {
      strip = r.nodes.find((n) => n.type === 'decl' && n.prop === 'margin-inline-start')?.value;
    }
  });
  assert.equal(margin, 'calc(var(--dev-ws-list-inset) - 4px)', "#dev-body's 4px is the only figure left");
  assert.equal(strip, 'calc(-1 * var(--platform-gutter, 0px))');
  assert.match(css, /#dev-body:has\(> #dev-workshop\) \{[^}]*padding-inline: 4px;/, 'the 4px the margin counts');
});

test('the list dragged away keeps its own placement', () => {
  const closed = decls('inset-inline-start').filter((d) => /data-ws-list-closed/.test(d.parent.selector));
  assert.ok(closed.length >= 2);
  for (const d of closed) {
    assert.doesNotMatch(d.value, /--dev-ws-list-inset|--dev-ws-list-gap|--list-edge-gap/, d.parent.selector);
  }
});
