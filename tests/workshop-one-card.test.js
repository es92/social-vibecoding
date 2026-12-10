'use strict';

// THE WORKSHOP IS ONE CARD (10 Dec 2026).
//
// The Workshop's List view was a page of cards (a head card, four section
// cards) with a column of more cards beside it (a thread's head, its body,
// how it got here, its replies). It is one card now: the List a flat tinted
// panel of it, the chat the rest of it on white, and what stands in the chat
// a small card. The whole of it is one block at the end of app.css, drawn
// over the markup the page already had.
//
// What this pins, read off app.css's parsed rules:
//  - One headed block, the last in the sheet. Its tokens are declared once
//    for light and once for dark, and no rule after them names a colour.
//  - Every rule is scoped to the List view or to the column beside it, so
//    the Board, the Hub and every other page are as they were. The one
//    exception: under 768px a request or a change has no column and opens as
//    its own page, so the phone's rules for it name that page, and only
//    inside the phone's query.
//  - From 768px the page's scroller is the panel (its own box, the List's
//    width when a column stands beside it, the containing block of what it
//    scrolls) and the column starts on the panel's line: the shared inset
//    and gap, set to the card's start and to nothing.
//  - The List dragged away, or the chat over a narrow Workshop, makes the
//    column the whole card.
//  - A phone draws no card and never paints the column's ground over the
//    tab bar, and the chat over the Workshop stops at the Resume strip and
//    the tab bar, so they take their own taps (iPhone, 10 Dec 2026).
//    A thread there is cards from edge to edge: no gutter, the
//    small card's corners where a card meets a gap, the title card on the
//    header's foot and the reply box on the tab bar; a private thread, one
//    card, is the whole screen between the two.
//  - The list is quiet: a section is a small-caps line, its count blue only
//    when it asks for you, and a row's project column gives way to its
//    number and when.
//
// The first-visit Yours only is tests/dev-kanban-filters.test.js's; Back to
// Hub at the end of the head's line is tests/board-list.test.js's.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
const MARK = 'THE WORKSHOP IS ONE CARD (10 Dec 2026)';
const at = css.indexOf(MARK);
const block = css.slice(css.lastIndexOf('/*', at));
const root = postcss.parse(block);

const LIST = '.dev-ws[data-ws-tab="all"][data-ws-view="list"]';
const PANEL = `html:root body #dev-forum-scroll:has(> #dev-body > #dev-workshop > ${LIST})`;
const COLUMN = 'html:root :is(html[data-ws-chat-over] > body, body:has(.dev-ws[data-ws-view="list"])) > .dev-ws-side.dev-ws-side';
// What stands in the column (a thread, a chat), with the weight of two ids.
const IN_COLUMN = `${COLUMN}:is(#dev-ws-chat#dev-ws-chat, :has(#dev-topic-thread#dev-topic-thread))`;
// A phone: the page a request or a change opens as, and that page's root.
const PHONE = 'max-width: 767.98px';
const PAGE_HOST = 'html:root:not(.in-side-panel) body .gc-tab-body > #dev-topic-thread#dev-topic-thread:not(.dev-ws-side-page)';
const PAGE = `${PAGE_HOST} > .dev-request:is([data-thread-page="request"], [data-thread-page="change"]):has(.dev-thread-card)`;

function inMedia(node) {
  for (let p = node.parent; p; p = p.parent) if (p.type === 'atrule' && p.name === 'media') return p.params;
  return null;
}
function rules(selector, media) {
  const out = [];
  root.walkRules((r) => {
    // A rule may draw All workshop threads' list too (its `#ai-screen` twin,
    // app.css ALL WORKSHOP THREADS IS THE WORKSHOP): one selector of its list.
    if (r.selector !== selector && !postcss.list.comma(r.selector).includes(selector)) return;
    const m = inMedia(r);
    if (media === undefined || (media === null ? m === null : m && m.includes(media))) out.push(r);
  });
  return out;
}
function value(rule, prop) {
  const d = rule && rule.nodes.find((n) => n.type === 'decl' && n.prop === prop);
  return d ? d.value : null;
}

test('one headed block, the last in the sheet', () => {
  assert.ok(at > 0, 'the block is headed');
  assert.equal(css.indexOf(MARK, at + 1), -1, 'once');
  assert.doesNotMatch(block.slice(block.indexOf(MARK) + MARK.length), /\n\/\* ══ /, 'and it is the sheet\'s last headed block');
});

test('its tokens are declared once, light and dark, and nothing after them names a colour', () => {
  const light = rules('html:root');
  const dark = rules('html.dark:root');
  assert.equal(light.length, 1);
  assert.equal(dark.length, 1);
  for (const token of ['--ws-card-fill', '--ws-card-r', '--ws-panel', '--ws-panel-line', '--ws-panel-w', '--ws-kard-r', '--ws-kard-line', '--ws-kard-lift', '--ws-kard-edge', '--ws-kard-gap']) {
    assert.ok(value(light[0], token), `${token} is declared`);
  }
  // Dark changes the values an edge is made of, never the edge (as --one-card-edge is kept).
  for (const token of ['--ws-panel', '--ws-panel-line', '--ws-kard-line', '--ws-kard-lift']) assert.ok(value(dark[0], token), `${token} has a dark value`);
  assert.equal(value(dark[0], '--ws-kard-edge'), null);
  assert.equal(value(light[0], '--ws-kard-edge'), 'inset 0 0 0 1px var(--ws-kard-line), var(--ws-kard-lift)');
  assert.equal(value(light[0], '--ws-panel-w'), '380px', 'a panel, wider than the divider\'s 360px floor');
  root.walkDecls((d) => {
    if (d.parent === light[0] || d.parent === dark[0]) return;
    assert.doesNotMatch(d.value, /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i, `${d.parent.selector} { ${d.prop} } names a colour of its own`);
  });
});

test('every rule is the List view\'s, or the column\'s beside it', () => {
  root.walkRules((r) => {
    if (r.selector === 'html:root' || r.selector === 'html.dark:root') return;
    // A keyframe's steps select nothing; the one that names them is scoped.
    if (r.parent.type === 'atrule' && r.parent.name === 'keyframes') return;
    for (const part of postcss.list.comma(r.selector)) {
      // A phone has no column for a request or a change: it is its own page
      // there, and only the phone's query may name it.
      if (part.startsWith(PAGE_HOST)) {
        assert.ok((inMedia(r) || '').includes(PHONE), `${part} names the thread's page outside the phone's query`);
        assert.match(part, /data-thread-page="request"\], \[data-thread-page="change"\]/, `${part} reaches past a request's or a change's page`);
        continue;
      }
      assert.match(part, /data-ws-view="list"|\.dev-ws-side\b|#dev-ws-chat\b/, `${part} reaches past the Workshop's List`);
    }
  });
});

test('from 768px the page\'s scroller is the panel of the card', () => {
  const [panel] = rules(PANEL, 'min-width: 768px');
  assert.ok(panel, 'the panel is drawn from 768px');
  assert.equal(value(panel, 'background-color'), 'var(--ws-panel)');
  assert.equal(value(panel, 'border-radius'), 'var(--ws-card-r)');
  assert.equal(value(panel, 'border'), '1px solid var(--one-hair)');
  assert.equal(value(panel, 'box-shadow'), 'var(--one-lift)', 'the card\'s lift, with no hairline of its own over the border');
  assert.equal(value(panel, 'position'), 'relative', 'what it scrolls is placed from it, not from the strip');
  assert.equal(value(panel, 'overflow-x'), 'clip', 'clip, so it is no scroller of its own where the document scrolls');
  // Beside a column it is the List's width, square where the chat begins.
  const [split] = rules(`${PANEL}:has(${LIST}[data-ws-list-split])`, 'min-width: 768px');
  assert.ok(split, 'beside a column');
  assert.equal(value(split, 'width'), 'var(--dev-ws-side-list-w)');
  assert.equal(value(split, 'border-inline-end-color'), 'var(--ws-panel-line)', 'one line where the chat begins');
});

test('the column starts on the panel\'s line and ends with the card', () => {
  const [vars] = rules(`html:root body:has(#dev-workshop > ${LIST})`, 'min-width: 768px');
  assert.ok(vars);
  assert.equal(value(vars, '--dev-ws-side-list-w'), 'var(--ws-panel-w)');
  assert.equal(value(vars, '--dev-ws-list-inset'), 'var(--ws-card-gap-start)');
  assert.equal(value(vars, '--dev-ws-list-gap'), '0px', 'no gap: the two are one card');
  const placed = rules(COLUMN, 'min-width: 768px').find((r) => value(r, 'inset-inline-start'));
  assert.ok(placed);
  assert.equal(value(placed, 'inset-inline-start'),
    'calc(var(--dev-ws-side-start) + var(--dev-ws-list-inset) + var(--dev-ws-side-list-w) + var(--dev-ws-list-gap))',
    'the same sum every rule that places the column reads (workshop-list-edge-gap.test.js)');
  assert.equal(value(placed, 'inset-inline-end'), 'var(--ws-card-gap-end)');
  assert.equal(value(placed, 'bottom'), 'var(--ws-card-gap-foot)');
});

test('the List dragged away, or the chat over a narrow Workshop, makes the column the whole card', () => {
  const whole = [];
  root.walkRules((r) => {
    if (/^html:root:is\(\[data-ws-list-closed\], \[data-ws-chat-over\]\) /.test(r.selector) && value(r, 'inset-inline-start')) whole.push(r);
  });
  assert.equal(whole.length, 1);
  assert.match(inMedia(whole[0]) || '', /min-width:\s*768px/);
  assert.equal(value(whole[0], 'inset-inline-start'), 'calc(var(--dev-ws-side-start) + var(--ws-card-gap-start))',
    'it keeps a placement of its own (workshop-list-edge-gap.test.js: the list dragged away reads no inset)');
  assert.equal(value(whole[0], 'border-radius'), 'var(--ws-card-r)');
});

test('a phone draws no card, and the column\'s ground stops at the tab bar', () => {
  const [ground] = rules(`${COLUMN}::before`, 'max-width: 767.98px');
  assert.ok(ground, 'the white is a layer of its own on a phone');
  assert.match(value(ground, 'inset') || '', /max\(var\(--platform-tabs-h, 0px\), var\(--platform-safe-bottom, 0px\)\)$/,
    'the column\'s ground does not run on under the tab bar');
  for (const r of rules(COLUMN, 'max-width: 767.98px')) {
    assert.equal(value(r, 'background-color'), null, 'a fill on the column itself covered the tab bar');
    assert.equal(value(r, 'background'), null);
  }
  const [list] = rules(PANEL, 'max-width: 767.98px');
  assert.equal(value(list, 'background-color'), 'var(--ws-panel)', 'the List is the screen, on the panel\'s tint');
});

// THE CHAT OVER THE WORKSHOP STOPS AT THE BARS (iPhone, 10 Dec 2026). On a
// phone, with an app parked, the Resume strip's ✕ did nothing in the
// Workshop's chat (New chat, and an open thread): the column, a fixed layer
// over the strip and the tab bar, ran on to the screen's foot, and a tap at
// the ✕, at Resume or at any tab landed on the chat. It ends on the bars
// now, and what is in it is handed a bar of 0, so its reply box stays
// exactly where it was. Read off the whole sheet's cascade, so a rule added
// later that sets the column's foot again on a phone fails here.
test('on a phone the chat over the Workshop stops at the Resume strip and the tab bar, which take their own taps', () => {
  const selectorParser = require('postcss-selector-parser');
  // app.css carries a stray top-level `}` that browsers skip and postcss
  // refuses (workshop-list-closed-cascade.test.js parses around it the same way).
  const sheet = postcss.parse(css.replace('#f87171; } }', '#f87171; }'));
  const OVER = 'html:root[data-ws-chat-over] body > #dev-ws-chat.dev-ws-side';
  const all = [];
  sheet.walkRules((r) => { all.push(r); });
  const order = new Map(all.map((r, i) => [r, i]));
  const decl = (selector, prop, media) => {
    const r = all.find((x) => x.selector === selector && (media === undefined ? !inMedia(x) : (inMedia(x) || '').includes(media)));
    return r ? value(r, prop) : null;
  };

  // Why it may not reach under them: it is drawn over both.
  assert.equal(decl('.dev-ws-side', 'position'), 'fixed');
  const zColumn = Number(decl('.dev-ws-side', 'z-index'));
  const zStrip = Number(all.filter((r) => r.selector === '.platform-parked' && !inMedia(r)).map((r) => value(r, 'z-index')).find(Boolean));
  const zBar = Number(all.filter((r) => r.selector === '.platform-tabs' && !inMedia(r)).map((r) => value(r, 'z-index')).find(Boolean));
  assert.ok(zColumn > zStrip && zColumn > zBar, `the column (${zColumn}) is over the strip (${zStrip}) and the bar (${zBar})`);

  // So on a phone it ends where its ground did, on whatever the foot holds.
  // (From 768px a rule of the same selector hands what is in the card its
  // clearances and moves nothing: the next test's.)
  const overRules = all.filter((r) => r.selector === OVER);
  const column = overRules.filter((r) => !/min-width/.test(inMedia(r) || ''));
  assert.equal(column.length, 1, 'one rule on a phone');
  assert.match(inMedia(column[0]) || '', /max-width: 767\.98px/, 'a tablet and the desktop keep their card');
  for (const r of overRules) {
    if (r !== column[0]) assert.equal(value(r, 'bottom'), null, `the card's foot is not moved from 768px (${inMedia(r)})`);
  }
  assert.equal(value(column[0], 'bottom'), 'var(--platform-tabs-h, 0px)', 'the column ends on the strip, or the bar, or the keyboard\'s 0');
  assert.equal(value(column[0], '--ws-over-safe'), 'max(0px, calc(var(--platform-safe-bottom, 0px) - var(--platform-tabs-h, 0px)))',
    'what the home-indicator strip asks beyond the bars, read on the column');
  const [ground] = all.filter((r) => r.selector === `${OVER}::before`);
  assert.ok(ground && inMedia(ground) === inMedia(column[0]), 'its ground, in the same query');
  assert.equal(value(ground, 'bottom'), 'var(--ws-over-safe)', 'the ground ends with the column, not a bar\'s height above it');
  const inside = all.find((r) => r.selector === `${OVER} > *` && inMedia(r) === inMedia(column[0]));
  assert.ok(inside, 'what is in it, in the same query');
  assert.equal(value(inside, '--platform-tabs-h'), '0px', 'nothing in the column clears a bar it no longer runs under');
  assert.equal(value(inside, '--platform-safe-bottom'), 'var(--ws-over-safe)');

  // ...which the chat's clearances read: each one is max(bar, home-indicator
  // strip), so handed 0 and the rest it is exactly what the column gave up.
  assert.equal(decl('.platform-safe-scroll', 'padding-bottom'), 'max(var(--platform-tabs-h, 0px), var(--platform-safe-bottom))');
  assert.equal(decl('.platform-safe-bar', 'padding-bottom'), 'calc(0.5rem + max(var(--platform-tabs-h, 0px), var(--platform-safe-bottom)))');
  assert.equal(decl('html:root :is(#dev-topic-thread, #ai-screen, #dev-ws-chat) .dev-request:is([data-thread-page="request"], [data-thread-page="change"], [data-thread-page="private"]):has(.dev-thread-card)', '--foot-clear'),
    'max(var(--platform-tabs-h, 0px), var(--platform-safe-bottom, 0px))', 'a thread\'s foot, declared inside the column');

  // And nothing else that places the column's foot on a phone outweighs it.
  const cmp = (x, y) => { for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  const specificity = (node) => {
    let [a, b, c] = [0, 0, 0];
    node.each((n) => {
      if (n.type === 'id') a += 1;
      else if (n.type === 'class' || n.type === 'attribute') b += 1;
      else if (n.type === 'tag') c += 1;
      else if (n.type === 'pseudo') {
        const name = n.value.toLowerCase();
        if (name === ':where') return;
        if ([':is', ':not', ':has', ':matches'].includes(name)) {
          const [x, y, z] = n.nodes.map(specificity).reduce((m, s) => (cmp(s, m) > 0 ? s : m), [0, 0, 0]);
          a += x; b += y; c += z;
        } else if (name.startsWith('::')) c += 1;
        else b += 1;
      }
    });
    return [a, b, c];
  };
  const parts = (selector) => selectorParser().astSync(selector).nodes;
  // The subject (the last compound) is the column itself, or its ::before.
  const subject = (sel) => {
    const nodes = sel.nodes;
    let i = nodes.length - 1;
    while (i >= 0 && nodes[i].type !== 'combinator') i -= 1;
    const compound = nodes.slice(i + 1);
    const names = compound.filter((n) => n.type === 'class' || n.type === 'id').map((n) => n.value);
    if (!names.includes('dev-ws-side') && !names.includes('dev-ws-chat')) return null;
    const pseudo = compound.find((n) => n.type === 'pseudo' && n.value.startsWith('::'));
    return pseudo ? pseudo.value : 'box';
  };
  const FOOT = ['bottom', 'inset', 'inset-block', 'inset-block-end'];
  const mine = { box: column[0], '::before': ground };
  const weighed = new Set();
  for (const r of all) {
    if (r === column[0] || r === ground) continue;
    const media = inMedia(r) || '';
    if (/min-width/.test(media)) continue;
    if (!r.nodes.some((n) => n.type === 'decl' && FOOT.includes(n.prop))) continue;
    for (const sel of parts(r.selector)) {
      const which = subject(sel);
      if (!which || !mine[which]) continue;
      const theirs = specificity(sel);
      const ours = specificity(parts(mine[which].selector)[0]);
      const wins = cmp(ours, theirs) > 0 || (cmp(ours, theirs) === 0 && order.get(mine[which]) > order.get(r));
      assert.ok(wins, `${String(sel).trim()} (${theirs}) sets the column's foot over the phone's ${which} rule (${ours})`);
      weighed.add(String(sel).trim());
    }
  }
  // The two it replaces were among them: the chat's `bottom: 0` over the
  // Workshop, and the phone's ground that stopped short of the bars.
  assert.ok(weighed.has('html:root[data-ws-chat-over] body > .dev-ws-side'), 'the chat over the Workshop\'s own foot was weighed');
  assert.ok(weighed.has(`${COLUMN}::before`), 'the phone\'s ground was weighed');
});

// THE WORKSHOP'S COLUMN RESTS ON ITS CARD'S FOOT (iPhone Duo held sideways,
// 10 Dec 2026). From 768px to 1179px the chat over the Workshop, or the
// column beside a compact List, is the card (or its side of it), standing
// 12px off the window's foot, beside the rail, with no tab bar under it;
// inside it a private thread's reply box still cleared the home-indicator
// inset, so on the Duo (34px) it ended 46px over the card's foot instead of
// 12px, over an empty band of card. The column hands what is in it a bar of
// 0 and only the inset the card does not clear already, so the box rests
// where it does on a desktop. Pinned at a mid width by working the foot out
// from the sheet's own values for the Duo's inset, an iPad's and none;
// tests/workshop-chat-foot-browser.test.js lays it out, over the Workshop
// and beside a compact List.
test('from 768px to 1179px the Workshop\'s column rests its reply box on its card\'s foot, whatever the home-indicator inset', () => {
  const sheet = postcss.parse(css.replace('#f87171; } }', '#f87171; }'));
  const COL = COLUMN;
  const MID = '(min-width: 768px) and (max-width: 1179.98px)';
  const all = [];
  sheet.walkRules((r) => { all.push(r); });

  // From the phone's query up to the width the column has always stood
  // beside the List at (WORKSHOP_SIDE_QUERY), which keeps its look.
  const side = fs.readFileSync(path.join(ROOT, 'frontend/src/features/dev-board/workshop/panel-target.ts'), 'utf8');
  assert.match(side, /WORKSHOP_SIDE_QUERY = '\(min-width: 1180px\)'/, 'from 1180px the column is as it was');
  const mid = all.filter((r) => r.selector === COL && inMedia(r) === MID);
  assert.equal(mid.length, 1, 'one rule for the column, over the Workshop or beside a compact List');
  assert.equal(value(mid[0], 'bottom'), null, 'the card keeps its own foot');
  assert.equal(value(mid[0], '--ws-over-safe'), 'max(0px, calc(var(--platform-safe-bottom, 0px) - var(--ws-card-gap-foot) - 24px))',
    'what the home-indicator strip asks beyond the card\'s foot gap and the 24px the reply box keeps over it');
  const inside = all.filter((r) => r.selector === `${COL} > *` && inMedia(r) === MID);
  assert.equal(inside.length, 1, 'what is in it, in the same query');
  assert.equal(value(inside[0], '--platform-tabs-h'), '0px', 'no bar under the card');
  assert.equal(value(inside[0], '--platform-safe-bottom'), 'var(--ws-over-safe)');
  assert.equal(all.filter((r) => r.selector === `${COL}::before` && inMedia(r) === MID).length, 0, 'the card draws no ground of its own');

  // The foot, worked out from the sheet. The card stands its gap off the
  // window's foot; a thread's reply box keeps 12px to the thread card's foot,
  // which ends 12px plus its clearance inside the card.
  const px = (v) => { const m = /^(\d+(?:\.\d+)?)px$/.exec(String(v).trim()); assert.ok(m, `${v} is a length`); return Number(m[1]); };
  const gap = px(value(rules('html:root')[0], '--ws-card-gap-foot'));
  const THREAD = 'html:root :is(#dev-topic-thread, #ai-screen, #dev-ws-chat) .dev-request:is([data-thread-page="request"], [data-thread-page="change"], [data-thread-page="private"]):has(.dev-thread-card)';
  const threadVars = all.find((r) => r.selector === THREAD && !inMedia(r) && value(r, '--foot-clear'));
  assert.equal(value(threadVars, '--foot-clear'), 'max(var(--platform-tabs-h, 0px), var(--platform-safe-bottom, 0px))');
  const foot = all.find((r) => r.selector === `${THREAD} .dev-request-sheet > :is(.messages-composer, .platform-safe-bar)` && !inMedia(r) && value(r, 'margin-bottom'));
  assert.equal(value(foot, 'margin-bottom'), 'calc(12px + var(--foot-clear))', 'the thread card ends 12px plus its clearance inside the card');
  assert.equal(value(foot, 'padding'), '12px 16px', 'and the reply box 12px inside the thread card');
  const resting = (inset) => {
    // From 768px the bar's band is the inset (`--platform-tabs-h` on body).
    const handed = Math.max(0, inset - gap - 24);
    // --foot-clear: max(the bar the card hands in, 0px; the strip it hands in).
    const clear = Math.max(0, handed);
    const overCard = 12 + clear + 12;
    return { overCard, overWindow: gap + overCard };
  };
  const desktop = resting(0);
  assert.equal(desktop.overCard, 24, 'on a desktop window the box rests 24px over the card\'s foot');
  for (const [device, inset] of [['the iPhone Duo held sideways', 34], ['an iPad', 20], ['an iPhone Pro Max held sideways', 21]]) {
    const at = resting(inset);
    assert.equal(at.overCard, desktop.overCard, `on ${device} (${inset}px) the box rests where it does on a desktop`);
    assert.ok(at.overWindow >= inset, `and clear of its home-indicator strip (${at.overWindow}px over the window's foot)`);
  }
  // A deeper strip than any shipped today still keeps the box clear of it.
  assert.equal(resting(60).overWindow, 60);
});

// THE LIST BESIDE THE CHAT IN A NARROWER CARD (iPhone Duo held sideways,
// 10 Dec 2026, features/dev-board/workshop/side-room.ts). Under 1180px the
// List view stands a compact List beside the column when the card has 700px
// for them: the List 36% of the card, 260 to 300px, whatever width was
// dragged on a wider window, and no line to drag.
test('under 1180px a card with the room draws a compact List beside the column, the column 400px or more', () => {
  const sheet = postcss.parse(css.replace('#f87171; } }', '#f87171; }'));
  const all = [];
  sheet.walkRules((r) => { all.push(r); });
  const COMPACT = `${LIST}[data-ws-list-compact]`;
  const width = all.find((r) => r.selector === `html:root body:has(#dev-workshop > ${COMPACT})`);
  assert.ok(width && /min-width: 768px/.test(inMedia(width) || ''), 'the List\'s width, from 768px');
  const decl = width.nodes.find((n) => n.type === 'decl' && n.prop === '--dev-ws-side-list-w');
  assert.equal(decl.value, 'clamp(260px, calc((var(--platform-usable-w) - var(--ws-card-gap-start) - var(--ws-card-gap-end)) * 0.36), 300px)');
  assert.equal(decl.important, true, 'over a width dragged on a wider window (side-divider.tsx writes it on <body>\'s style)');
  const grip = all.find((r) => r.selector === `html:root body:has(.dev-ws[data-ws-view="list"][data-ws-list-compact]) > .dev-ws-side.dev-ws-side > .dev-ws-side-divider`);
  assert.equal(value(grip, 'display'), 'none', 'no line to drag: its floor is wider than this List');

  // The card's own gaps, which ./side-room.ts takes off the page's box too.
  const tokens = rules('html:root')[0];
  const gaps = Number.parseFloat(value(tokens, '--ws-card-gap-start')) + Number.parseFloat(value(tokens, '--ws-card-gap-end'));
  const room = fs.readFileSync(path.join(ROOT, 'frontend/src/features/dev-board/workshop/side-room.ts'), 'utf8');
  const [, a, b] = /const CARD_GAPS = (\d+) \+ (\d+);/.exec(room) || [];
  assert.equal(Number(a) + Number(b), gaps, 'side-room.ts measures the card as app.css draws it');
  const [, min] = /export const WORKSHOP_SIDE_COMPACT_MIN = (\d+);/.exec(room) || [];
  // At the least room the split is drawn in, and at the opened Duo's
  // (rail folded) and a 1179px window's, the column keeps 400px or more.
  const list = (card) => Math.min(300, Math.max(260, card * 0.36));
  for (const card of [Number(min), 783, 806, 1095]) {
    assert.ok(card - list(card) >= 400, `a ${card}px card leaves the column ${card - list(card)}px`);
  }
  assert.equal(list(Number(min)), 260);
  assert.equal(list(1095), 300);
});

test('on a phone a thread is cards from edge to edge, 12px apart, round where they meet a gap', () => {
  // The page's own tokens carry it, so the platform's rules still draw the
  // cards, the foot and the head's place.
  const [page] = rules(PAGE, PHONE);
  assert.ok(page, 'the phone names the page a request or a change opens as');
  assert.equal(value(page, '--thread-gutter'), '0px', 'no gutter: a card runs from edge to edge');
  assert.equal(value(page, 'padding-inline'), '0', 'the page\'s own 16px either side is gone');
  assert.equal(value(page, '--thread-card-r'), 'var(--ws-kard-r)', 'the small card\'s corners');
  assert.equal(value(page, '--foot-r'), 'var(--ws-kard-r)', 'the reply box joins the replies card over those corners');
  assert.equal(value(page, '--pill-top'), '0px', 'the title card stands on the header\'s foot');
  assert.equal(rules(PAGE).length, 1, 'and nowhere but on a phone');
  // :has() cannot be nested: a nested one drops the whole rule, and the page
  // kept 12px over its title card.
  const [host] = rules(`${PAGE_HOST}:has(> .dev-request:is([data-thread-page="request"], [data-thread-page="change"]) .dev-thread-card)`, PHONE);
  assert.equal(value(host, 'padding-top'), '0', 'nothing between the header and the title card');
  root.walkRules((r) => {
    for (const part of postcss.list.comma(r.selector)) {
      assert.doesNotMatch(part, /:has\([^()]*(\([^()]*\)[^()]*)*:has\(/, `${part} nests :has(), which no browser reads`);
    }
  });
  // The title card: round where it meets the gap under it, one hairline, and
  // the lift of a held head only once the thread has scrolled under it.
  const [head] = rules(`${PAGE} .dev-request-bar .messages-thread-header`, PHONE);
  assert.equal(value(head, 'border-radius'), '0 0 var(--ws-kard-r) var(--ws-kard-r)');
  assert.equal(value(head, 'box-shadow'), 'inset 0 0 0 1px var(--ws-kard-line)', 'no lift at rest');
  const [held] = rules(`${PAGE}[data-thread-head-tight] .dev-request-bar .messages-thread-header`, PHONE);
  assert.equal(value(held, 'box-shadow'), 'inset 0 0 0 1px var(--ws-kard-line), var(--ws-kard-under)');
  const [cards] = rules(`${PAGE} :is(#gc-thread-head, #gc-thread-rail)`, PHONE);
  assert.equal(value(cards, 'border-radius'), 'var(--ws-kard-r)', 'what was asked and how it got here: all four corners');
  assert.equal(value(cards, 'box-shadow'), 'inset 0 0 0 1px var(--ws-kard-line)', 'one hairline and no lift');
  const [replies] = rules(`${PAGE} #gc-thread-messages`, PHONE);
  assert.equal(value(replies, 'border-start-start-radius'), 'var(--ws-kard-r)');
  assert.equal(value(replies, 'border-start-end-radius'), 'var(--ws-kard-r)');
  assert.equal(value(replies, 'border-radius'), null, 'its foot is the reply box: the lower corners stay the platform\'s');
  // The reply box stands on the tab bar, square where it meets it.
  const [box] = rules(`${PAGE} .dev-request-sheet > :is(.messages-composer, .platform-safe-bar)`, PHONE);
  assert.equal(value(box, 'margin-bottom'), 'var(--foot-clear)', 'no 12px of page between the box and the tab bar');
  assert.equal(value(box, 'border-end-start-radius'), '0');
  assert.equal(value(box, 'border-end-end-radius'), '0');
  assert.equal(value(box, 'border-radius'), null, 'its upper corners are the platform\'s to open and close');
  // What scrolls up runs down to the message box's line there too.
  const TUCKED = `${PAGE} .dev-request-sheet:has(> .chat-status:empty + .messages-composer > .messages-composer-card):not(:has(> .messages-composer > :not(.hidden, :empty) ~ .messages-composer-card)) > .messages-composer`;
  assert.equal(value(page, '--ws-foot-open'), '22px');
  const [fill] = rules(`${TUCKED}::before`, PHONE);
  assert.equal(value(fill, 'inset'), 'var(--ws-foot-open) 1px 1px', 'the box\'s fill starts where the scroller ends');
  assert.equal(value(fill, 'background'), 'var(--foot-fill)');
  assert.equal(value(rules(TUCKED, PHONE)[0], 'isolation'), 'isolate');
  const [empty] = rules(`${PAGE}:has(#gc-thread-messages:empty) .dev-request-sheet > .messages-composer::before`, PHONE);
  assert.equal(value(empty, 'top'), '1px', 'with no replies the box is the whole card, filled from its top line');
  const [timed] = rules(`${PAGE}:has(#gc-thread-messages:not(:empty)) .dev-request-sheet > .messages-composer::before`, PHONE);
  assert.equal(timed.parent.params, '(view-timeline: --a) and (timeline-scope: --a)');
  assert.equal(value(timed, 'animation'), 'ws-foot-open linear both');
  assert.equal(value(timed, 'animation-range'), 'entry 0px entry var(--foot-r)');
});

test('on a phone a private thread is the whole screen between the header and the tab bar', () => {
  const [column] = rules(`${COLUMN}:has(.dev-private-thread)`, PHONE);
  assert.ok(column, 'only while the column holds a thread: a new chat keeps its place');
  assert.equal(value(column, 'top'), 'calc(var(--browser-banner-h, 0px) + var(--platform-header-h, 3.25rem) + var(--platform-safe-top, 0px))',
    'the column starts on the header\'s foot, not 8px under it');
  assert.equal(value(column, 'padding-block-start'), '0');
  assert.equal(value(rules(`${COLUMN}:has(.dev-private-thread)::before`, PHONE)[0], 'inset-block-start'), '0', 'its ground starts there too');
  const [thread] = rules(`${IN_COLUMN} .dev-request.dev-private-thread:has(.dev-thread-card)`, PHONE);
  assert.equal(value(thread, '--thread-gutter'), '0px');
  assert.equal(value(thread, '--foot-r'), null, 'the cards\' one radius stays the platform\'s to name (tests/thread-header-pill.test.js)');
  assert.equal(value(rules(`${IN_COLUMN} .dev-request.dev-private-thread .dev-request-bar .messages-thread-header`, PHONE)[0], 'border-radius'), '0');
  const [box] = rules(`${IN_COLUMN} .dev-request.dev-private-thread .dev-request-sheet > .messages-composer.messages-composer-thread`, PHONE);
  assert.equal(value(box, 'margin-bottom'), 'var(--foot-clear)', 'the reply box stands on the tab bar');
  assert.equal(value(box, 'border-radius'), '0');
  // Its words give way before its buttons: at 120px they pushed Close off
  // the card on a narrow phone.
  const [words] = rules(`${IN_COLUMN} .dev-request.dev-private-thread .dev-request-bar .dev-thread-bar-text`, PHONE);
  assert.equal(value(words, 'min-width'), '0');
});

test('the list is quiet: a section is a line, and a row says its number and when', () => {
  const W = `html:root body #dev-body #dev-workshop#dev-workshop ${LIST}`;
  assert.ok(block.includes(`${W} `), 'the List\'s rules outweigh the page\'s own, which name two ids');
  // A section's facts, bar, days and pictures are not drawn; its name and count are.
  const hidden = [];
  root.walkRules((r) => { if (value(r, 'display') === 'none') hidden.push(r.selector); });
  const gone = hidden.join('\n');
  for (const part of ['.board-card-line', '.board-card-bar', '.board-card-days', '.board-card-peek', '.board-card-faces', '.ai-row-project']) {
    assert.ok(gone.includes(part), `${part} is not drawn in the quiet list`);
  }
  // The one blue in a head is a number that asks for you, and on a row the ask: one token, declared once.
  assert.equal(value(rules('html:root')[0], '--ws-ask-ink'), 'var(--lit-ink)');
  assert.ok(block.includes(`${W} #dev-board-list .board-card[data-owe] .board-card-head > .board-card-n { color: var(--ws-ask-ink); }`));
  assert.ok(block.includes(`${W} #dev-board-list [data-ai-line] > .one-tag[data-state-tag="needs"] { color: var(--ws-ask-ink); }`), 'and on a row, the ask');
  assert.ok(block.includes(`${W} #dev-board-list [data-ai-row] [data-ai-line][data-ai-lit] { background: var(--lit-tint); }`), 'the open thread\'s row is lit, as where you are');
});

test('no rule is drawn between the new rows and the rest: the section\'s tag says since when', () => {
  // The line was a 1.5px accent rule across the panel, stronger than the
  // sections' own names. The list draws none (tests/workshop-new-since.test.js
  // holds the wiring), so the block styles none, and the tag, longer now
  // ("2 new since 9:40"), gives way before the section's name does.
  assert.ok(!block.includes('[data-ai-new-line]'), 'no rule for a line the list does not draw');
  const W = `html:root body #dev-body #dev-workshop#dev-workshop ${LIST}`;
  const tag = rules(`${W} #dev-board-list .board-card-head .board-card-badge`)[0];
  assert.ok(tag, 'the tag in a section\'s line');
  assert.equal(value(tag, 'flex'), '0 100 auto');
  assert.equal(value(tag, 'min-width'), '0');
  assert.equal(value(tag, 'text-overflow'), 'ellipsis');
  assert.equal(value(tag, 'white-space'), 'nowrap');
});

test('the reply box keeps the platform\'s shapes: the replies card\'s foot, or the whole card with no replies', () => {
  // The column's cards are 12px, so the box's lower corners are too. With no
  // replies there is no card over it and the platform rounds all four; the
  // rule that squares its top outranks the platform's, so the block says the
  // no-replies shape again, less the case where the next step stands over it.
  const T = `${COLUMN}:is(#dev-ws-chat#dev-ws-chat, :has(#dev-topic-thread#dev-topic-thread))`;
  const foot = rules(`${T} .dev-request .messages-composer.messages-composer-thread`)[0];
  assert.equal(value(foot, 'border-radius'), '0 0 var(--ws-kard-r) var(--ws-kard-r)');
  const alone = rules(`${T} .dev-request:is([data-thread-page="request"], [data-thread-page="change"]):has(#gc-thread-messages:empty):not(:has(#gc-thread-next:not(:empty))) .dev-request-sheet > .messages-composer.messages-composer-thread`)[0];
  assert.ok(alone, 'the box with no replies over it');
  assert.equal(value(alone, 'border-radius'), 'var(--ws-kard-r)');
  // Nothing in the block pins or re-spaces the box: where it stands, what
  // runs under it and how it joins the replies are the platform's. Its fill
  // alone is the block's (the next test). A phone is the one place it is
  // moved: down onto the tab bar, square on the two corners that meet it.
  root.walkRules((r) => {
    if (!/messages-composer|platform-safe-bar/.test(r.selector) || /::before$/.test(r.selector)) return;
    const phone = (inMedia(r) || '').includes(PHONE);
    const may = phone ? /^(border-radius|border-end-(start|end)-radius|margin-bottom|isolation|background|--[\w-]+)$/ : /^(border-radius|isolation|background|--[\w-]+)$/;
    for (const d of r.nodes) if (d.type === 'decl') assert.match(d.prop, may, `${r.selector} { ${d.prop} }`);
  });
});

test('what scrolls up runs down to the message box\'s line: the band over it is clear while the scroller runs under the box', () => {
  // The replies run on under the box and were cut flat on its top edge, 12px
  // of fill over the message box. The band is clear as far down as the
  // scroller runs (the platform's tuck), so the box's fill is a layer of its
  // own, inside its hairlines, starting where the scroller ends.
  const T = `${COLUMN}:is(#dev-ws-chat#dev-ws-chat, :has(#dev-topic-thread#dev-topic-thread))`;
  // Only in the state the platform tucks the scroller in: nothing typed at,
  // nothing standing over the message box. The condition is the platform's.
  const TUCKED = '.dev-request:has(.dev-thread-card) .dev-request-sheet:has(> .chat-status:empty + .messages-composer > .messages-composer-card):not(:has(> .messages-composer > :not(.hidden, :empty) ~ .messages-composer-card)) >';
  const before = css.slice(0, at);
  const tuck = before.match(/\n([^\n{}]+) > :is\(#gc-thread-scroll, \.dev-request-scroll\) \{\s*--composer-tuck: (\d+px);\s*margin-bottom: calc\(-1 \* var\(--composer-tuck\)\);/);
  assert.ok(tuck, 'the platform\'s tuck');
  assert.ok(tuck[1].endsWith(TUCKED.slice(0, -2)), 'on the same condition');
  const open = rules(`${T} .dev-request:has(.dev-thread-card)`).map((r) => value(r, '--ws-foot-open')).filter(Boolean);
  assert.deepEqual(open, [tuck[2]], 'the band is as deep as the tuck');

  const box = rules(`${T} ${TUCKED} .messages-composer`)[0];
  assert.ok(box, 'the box while the scroller runs under it');
  assert.equal(value(box, 'isolation'), 'isolate');
  // Its own ground is two 1px strips of the fill under its side hairlines:
  // the replies card's run on under them, and two read as a darker one.
  assert.equal(value(box, 'background'), 'linear-gradient(var(--foot-fill), var(--foot-fill)) 0 0 / 1px 100% no-repeat, linear-gradient(var(--foot-fill), var(--foot-fill)) 100% 0 / 1px 100% no-repeat');
  const fill = rules(`${T} ${TUCKED} .messages-composer::before`)[0];
  assert.ok(fill, 'the fill, a layer of the box');
  assert.equal(value(fill, 'content'), '""');
  assert.equal(value(fill, 'position'), 'absolute');
  assert.equal(value(fill, 'z-index'), '-1');
  assert.equal(value(fill, 'inset'), 'var(--ws-foot-open) 1px 1px');
  assert.equal(value(fill, 'border-radius'), 'inherit');
  assert.equal(value(fill, 'background'), 'var(--foot-fill)');
  assert.equal(value(fill, 'pointer-events'), 'none');
  // With no replies the box is the whole card, filled from its top line.
  const alone = rules(`${T} .dev-request:is([data-thread-page="request"], [data-thread-page="change"]):has(#gc-thread-messages:empty) .dev-request-sheet > .messages-composer::before`)[0];
  assert.ok(alone, 'the whole card with no replies');
  assert.equal(value(alone, 'top'), '1px');
  // Where the box stands apart as a card of its own it is filled whole, and
  // opens over the range the platform joins the two on.
  const timed = rules(`${T} #dev-topic-thread .dev-request:is([data-thread-page="request"], [data-thread-page="change"]):has(.dev-thread-card):has(#gc-thread-messages:not(:empty)) .dev-request-sheet > .messages-composer::before`)[0];
  assert.ok(timed, 'the fill on the replies\' timeline');
  assert.equal(timed.parent.type, 'atrule');
  assert.equal(timed.parent.name, 'supports');
  assert.equal(timed.parent.params, '(view-timeline: --a) and (timeline-scope: --a)');
  assert.equal(value(timed, 'animation'), 'ws-foot-open linear both');
  assert.equal(value(timed, 'animation-timeline'), '--thread-replies');
  assert.equal(value(timed, 'animation-range'), 'entry 0px entry var(--foot-r)');
  let frames = null;
  root.walkAtRules('keyframes', (a) => { if (a.params === 'ws-foot-open') frames = a; });
  assert.ok(frames, '@keyframes ws-foot-open');
  assert.equal(frames.toString().replace(/\s+/g, ' '), '@keyframes ws-foot-open { from { top: 1px; } to { top: var(--ws-foot-open); } }');
  assert.match(before, /animation-timeline: --thread-replies;\s*animation-range: entry 0px entry var\(--foot-r\);/);
  // No fade is drawn over the box.
  assert.doesNotMatch(block, /ws-foot-fade/);
});
