'use strict';

// THE LIST DRAGGED AWAY MOVES THE COLUMN (1 Dec 2026).
//
// With the Workshop's List snapped away (#7328, workshop/list-closed.ts sets
// `data-ws-list-closed` on <html>), app.css starts the column beside it, an
// item's page, the chat or the empty box, where the list did. That one rule
// competes with every rule that places the column AFTER the list. #7338 made
// one of those, THE WORKSHOP'S PANEL DRAWS NO SHEET, `html:root
// .dev-ws-side:not(:has(.dev-decision))` (0,3,1), heavier than the
// list-closed rule (0,2,2), so with the list away the column stayed where the
// list had ended and the list's place stood empty.
//
// What this pins, by reading the cascade rather than one selector's text:
// every top-level rule that sets the column's `inset-inline-start` without
// the attribute loses to the list-closed rule, by weight or, at equal weight,
// by coming earlier. A rule added later that outweighs it fails here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');

const css = fs.readFileSync(path.join(__dirname, '..', 'public/css/app.css'), 'utf8');
// app.css carries a stray top-level `}` (members-vis status line) that
// browsers skip and postcss refuses; parse around it (as
// reduce-motion-setting.test.js does).
const root = postcss.parse(css.replace('#f87171; } }', '#f87171; }'));

/** Selectors Level 4 specificity of one complex selector, as [a, b, c]. */
function specificity(node) {
  let a = 0; let b = 0; let c = 0;
  const add = ([x, y, z]) => { a += x; b += y; c += z; };
  const max = (list) => list.nodes.map(specificity)
    .reduce((m, s) => (cmp(s, m) > 0 ? s : m), [0, 0, 0]);
  node.each((n) => {
    if (n.type === 'id') a += 1;
    else if (n.type === 'class' || n.type === 'attribute') b += 1;
    else if (n.type === 'tag') c += 1;
    else if (n.type === 'pseudo') {
      const name = n.value.toLowerCase();
      if (name === ':where') return;
      if ([':is', ':not', ':has', ':matches'].includes(name)) add(max(n));
      else if (name.startsWith('::')) c += 1;
      else b += 1;
    }
  });
  return [a, b, c];
}
function cmp(x, y) {
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** The selector's subject (its last compound) names this class itself. */
function subjectHas(sel, cls) {
  const nodes = sel.nodes;
  let i = nodes.length - 1;
  while (i >= 0 && nodes[i].type !== 'combinator') i -= 1;
  return nodes.slice(i + 1).some((n) => n.type === 'class' && n.value === cls);
}

/** Each top-level (unconditional) selector that sets the column's start edge. */
function placements() {
  const out = [];
  let order = 0;
  root.walkRules((rule) => {
    order += 1;
    if (rule.parent.type !== 'root') return;
    if (!rule.nodes.some((d) => d.type === 'decl' && d.prop === 'inset-inline-start')) return;
    selectorParser((sels) => {
      sels.each((sel) => {
        if (!subjectHas(sel, 'dev-ws-side')) return;
        out.push({ text: String(sel).trim(), order, spec: specificity(sel), empty: subjectHas(sel, 'dev-ws-side-empty') });
      });
    }).processSync(rule.selector);
  });
  return out;
}

test('with the List snapped away, its column starts where the list did: no rule placing it after the list outweighs that (1 Dec 2026)', () => {
  const all = placements();
  const closed = all.filter((p) => p.text.includes('[data-ws-list-closed]'));
  const column = closed.find((p) => !p.empty);
  const empty = closed.find((p) => p.empty);
  assert.ok(column, 'the list-closed rule for the column');
  assert.ok(empty, 'and for the empty box');
  assert.match(css, /html:root\[data-ws-list-closed\] body > \.dev-ws-side \{\s+inset-inline-start: calc\(var\(--dev-ws-side-start\) \+ var\(--platform-gutter, 0px\) \+ 24px - 12px\);/,
    'the column starts the Workshop\'s inset in, its box 12px out of that');

  const rivals = all.filter((p) => !p.text.includes('[data-ws-list-closed]'));
  assert.ok(rivals.some((p) => p.text === 'html:root .dev-ws-side:not(:has(.dev-decision))'),
    'THE WORKSHOP\'S PANEL DRAWS NO SHEET is among the rules it must win against');
  for (const rival of rivals) {
    // The empty box carries both classes, so every rival reaches it; the
    // item's column is not the empty box, so a rival naming it does not.
    const targets = rival.empty ? [empty] : [column, empty];
    for (const mine of targets) {
      const c = cmp(mine.spec, rival.spec);
      assert.ok(c > 0 || (c === 0 && mine.order > rival.order),
        `\`${mine.text}\` (${mine.spec}) must win over \`${rival.text}\` (${rival.spec})`);
    }
  }
});

test('the specificity reader counts :not/:has by their heaviest argument and :where as nothing', () => {
  const spec = (s) => {
    let out;
    selectorParser((sels) => { out = specificity(sels.first); }).processSync(s);
    return out;
  };
  assert.deepEqual(spec('html:root .dev-ws-side:not(:has(.dev-decision))'), [0, 3, 1]);
  assert.deepEqual(spec('html[data-ws-list-closed] body > .dev-ws-side'), [0, 2, 2]);
  assert.deepEqual(spec('html:root[data-ws-list-closed] body > .dev-ws-side'), [0, 3, 2]);
  assert.deepEqual(spec('html:root .dev-ws-side:where(:not(.x))'), [0, 2, 1]);
  assert.deepEqual(spec('#a:is(.b, #c) > p'), [2, 0, 1]);
});
