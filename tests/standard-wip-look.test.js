// The standard look's kit. It began as Standard (WIP), "Homeroom brand kit
// (WIP)", a look where changes to the standard one were tried first; the
// standard look took them on 20 Nov 2026 and the WIP look was removed on 24
// Nov 2026 (#7071). Its block in app.css kept its name ("STANDARD (WIP)"),
// its `--wip-*` tokens and its `.wip-*` classes, and this file holds its rules:
//
//   1. Nothing asks for the removed look: no `data-skin-wip`, no
//      `data-wip-tokens`, in the head or in a rule.
//   2. Every value in its block is a token: colours are written once, in the
//      block's first rule, and nowhere after it.
//   3. Nothing of the standard look is hidden in it except what WIP_HIDES
//      lists, each a decision somebody made.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

/** What Standard (WIP) deliberately does not display, by selector. */
const WIP_HIDES = [
  // Home has no Pinned communities section under the look.
  'html:root #home-communities-section',
  // A pinned project's tile has no description under the look (asked 19 Nov 2026).
  'html:root #app-list .app-card-desc',
  // Under 1024px a project's tile is its icon and name alone.
  'html:root #app-list .app-card-people',
  // On a phone New project is the grid's last tile, not a button on the search row that waits under the header (phone review, 23 Nov 2026).
  'html:root #home-search-bar #home-new-project-top',
  // While words are in the Communities page's search, New community gives the field its place, as New project does on Home (phone review, 23 Nov 2026).
  'html:root #communities-screen .communities-top:has(#communities-search-input:not(:placeholder-shown)) > #communities-new-top',
  // So it is beside the open sidebar up to 1280px, where the tile stays stacked: as a row its name had about 75px.
  'html:root body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-folded)) #app-list .app-card-people',
  // A project's hub has no Topics card under the look (asked 18 Nov 2026).
  'html:root #dev-workshop [data-ws-hub-topics]',
  // A board card's category tag shows in Advanced mode only (asked 18 Nov 2026).
  'html:root[data-interface-mode="basic"] #dev-kanban [data-attr-field="category"]',
  // The Workshop's door opens the board under the look, so the board has no "‹ All items" line of its own.
  // Under this look alone: the standard look's door opens the overview, and its board keeps the line (20 Nov 2026).
  // For you's label heads the vote line alone on the hub, so it goes when there is no vote line.
  'html:root #dev-workshop [data-ws-hub-for-you]:not(:has(> .dev-ws-foryou > :is(.dev-ws-week-note, [data-ws-hub-needs]))) > :first-child',
  // The end of a run shows a picture of the brand's where the little pile, or the tick, was (20 Nov 2026), and Needs you's own page (#needs) draws it the same (2 Dec 2026).
  'html:root :is(#dev-workshop .dev-ws[data-ws-tab="needs"], #workshop-screen [data-workshop-pane="needs"]) .rf-end-alone > :is(.rf-end-stack, .rf-end-mark)',
  // Needs you does not carry the project's paused-changes notice: voting goes on (20 Nov 2026).
  'html:root #dev-forum-scroll:has(> #dev-body > #dev-workshop > .dev-ws[data-ws-tab="needs"]) > #dev-code-pause-notice',
  // From 1280px a project's Needs you shows what a change does beside it: no arrow to open it (20 Nov 2026), and Needs
  // you's own page (#needs) draws it the same (2 Dec 2026). Its dim
  // stays, unseen, until a sheet is up on the change, when it dims the side card as the scrim does the change (24 Nov 2026).
  'html:root :is(#dev-workshop, #workshop-screen) .rf-page-wrap[data-rf-beside] .rf-bar-toggle',
  // And the short claim over the picture: the full text is beside it, so it is said once, and Needs you's own page (#needs) draws it the same (2 Dec 2026).
  'html:root :is(#dev-workshop .dev-ws[data-ws-tab="needs"], #workshop-screen [data-workshop-pane="needs"]) .rf-page-wrap[data-rf-beside] .rf-claim-row',
  // Messages' empty pane holds the guide from 768px: its own heading and line give way to the guide's.
  'html:root .messages-layout.messages-list-page > .messages-thread-pane.messages-no-selection > :is(h2, p)',
  // (24 Nov 2026: the Workshop's four figure cards, and the dot they hid, went with its front page: the path's stops say it.)
  // Beside the open sidebar, on Homeroom's own pages, the bar shows the place alone: the panel's brand is the community's name already.
  'html:root body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-folded)) #platform-header #header-title > span:has(> span > #header-title-name > svg):has(.header-place-name) > #header-app-tile, html:root body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-folded)) #platform-header #header-title > span:has(.header-place-name) > span > #header-title-name:has(> svg)',
  // A request's page has no title of its own while the top bar names the place.
  'html:root:not(.in-side-panel) body:has(#platform-header .header-place-name) #app-view > #app-content > .dc-lift-strip:not(:has(> .gc-tab-body > .gc-spec-side-panel-open)) > .dev-thread-place-title',
  // The project's preview is a card beside the hero from 1024px; narrower, the hero keeps the picture at its side (20 Nov 2026).
  'html:root #dev-workshop .wip-hero-preview',
  // And where the card is there, the hero's own tilted copy of the picture is not.
  'html:root #dev-workshop .dev-ws-hero-summary[data-has-preview] .wip-hero-art-pic',
  // A pinned app's tile does not say when it was last opened under the look: its tiles say less (#4025).
  'html:root #app-list .app-card-opened',
];

/**
 * The left menu and the top bar were drawn for this look first and are the
 * standard look's too since 20 Nov 2026: their rules moved to a block of
 * their own, after this look's, scoped to the two together
 * (html:root). The same rules hold there: every value a token,
 * declared once, and nothing hidden but what MENU_HIDES lists.
 */
const MENU_SCOPE = 'html:root';
const MENU_HIDES = [
  // With the sidebar open, Homeroom's logo is the panel's brand, so the top bar does not repeat it (asked 19 Nov 2026).
  'html:root body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-folded)) #platform-header #header-title > span:has(> span > #header-title-name > svg)',
  // The sidebar's glass sheet and the top bar's fill: the panel and the page are the ground now.
  'html:root #platform-tabs::before',
  'html:root body #platform-header#platform-header::before',
  // Home's and Communities' bar layer is off while the overlay scrim paints: in Firefox on a Mac the scrim over it was a darker band (24 Nov 2026).
  'html:root body:has(:is(#home-screen, #communities-screen):not(.hidden)):has(.overlay-scrim[data-painting]) #platform-header#platform-header::before',
  // Folded, the menu is a strip of icons and logos: the fold button has the logo's line, so the brand is not drawn in the strip (the top bar says it there),
  'html:root #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek)::before',
  // and the words, headings, pins and nested places are the open menu's (asked 20 Nov 2026); the counts on the
  // places stay, on their glyphs' corners (phone review #81, 23 Nov 2026).
  'html:root #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek) :is(.platform-tab-label, .platform-rail-name, .platform-rail-head, .platform-side-apps-head, .platform-rail-pin, .platform-rail-nest, .platform-rail-votes, .platform-side-app-x)',
];

function menuBlock() {
  const css = read('public', 'css', 'app.css');
  const start = css.indexOf('── THE LEFT MENU AND THE TOP BAR');
  const end = css.indexOf('END OF THE LEFT MENU AND THE TOP BAR.');
  assert.ok(start > 0 && end > start, 'app.css has the menu and top bar block, start to end');
  assert.ok(start > css.indexOf('END OF STANDARD (WIP).'), 'after the look\'s own block, which it is no part of');
  return css.slice(css.indexOf('*/', start) + 2, css.lastIndexOf('/*', end)).replace(/\/\*[\s\S]*?\*\//g, '');
}

function wipBlock() {
  const css = read('public', 'css', 'app.css');
  const start = css.indexOf('STANDARD (WIP): the standard look');
  const end = css.indexOf('END OF STANDARD (WIP).');
  assert.ok(start > 0 && end > start, 'app.css has the Standard (WIP) block, start to end');
  // From the end of the block's own opening comment to the start of the next block's.
  const from = css.indexOf('*/', start) + 2;
  const to = css.lastIndexOf('/*', end);
  return css.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every `selector { body }` of the block, media queries flattened. */
function rules(block) {
  const out = [];
  const flat = block.replace(/@media[^{]*\{/g, '').replace(/\}\s*\}/g, '}');
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] });
  }
  return out;
}

/** A selector list's members: split on the commas outside every bracket. */
function topLevel(selector) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) { out.push(selector.slice(from, i)); from = i + 1; }
  }
  out.push(selector.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Arithmetic on the menu's tokens, so a rule's measures can be held as what
 * they come to, with the tokens as they are and with others (`given`, in px).
 */
function menuMath(all) {
  const tokens = all.find((r) => r.selector === MENU_SCOPE && /--wip-nav-row-h:/.test(r.body)).body;
  const decl = (body, prop) => {
    const m = body.match(new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;]+);`));
    assert.ok(m, `it sets ${prop}`);
    return m[1].trim();
  };
  const parts = (value) => {
    const out = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i <= value.length; i += 1) {
      const ch = value[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if ((ch === ' ' || ch === undefined) && depth === 0) { if (i > from) out.push(value.slice(from, i)); from = i + 1; }
    }
    return out;
  };
  const token = (name, given) => {
    if (given && name in given) return given[name];
    const m = tokens.match(new RegExp(`${name}:\\s*([0-9.]+)(px|rem);`));
    assert.ok(m, `${name} is a length in the token rule`);
    return Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
  };
  const px = (expr, given) => {
    const js = expr.replace(/var\((--wip-nav-[a-z0-9-]+)\)/g, (_, name) => `(${token(name, given)})`).replace(/calc\(/g, '(').replace(/(\d)px/g, '$1');
    assert.match(js, /^[-+*/(). 0-9]+$/, `${expr} is arithmetic on the menu's tokens`);
    return Function(`return (${js});`)();
  };
  return { decl, parts, token, px };
}

test('the removed looks leave nothing behind: the head sets no attribute for one, and no rule asks for one', () => {
  const head = read('frontend', 'src', 'head.html');
  assert.doesNotMatch(head, /setAttribute\('data-skin-wip'|setAttribute\('data-wip-tokens'|WIP_TOKENS/);
  // 26 Nov 2026: the brand and Paper looks went too, and with them data-skin.
  assert.doesNotMatch(head, /data-skin|SKINS/);
  const rulesOnly = read('public', 'css', 'app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(rulesOnly, /data-skin/, 'no rule is written for a removed look');
});

test('every rule of its block is scoped to the look or is a component of its kit', () => {
  for (const { selector } of rules(wipBlock())) {
    for (const one of topLevel(selector)) {
      // Home's rules are the standard look's too since 20 Nov 2026 (html:root: the two looks, and no other).
      assert.match(one, /^html:root|^\.wip-|^\.app-card-(desc|people)$/, `"${one}" would restyle another look`);
    }
  }
});

test('colours are written once, as tokens in the block\'s first rule', () => {
  const all = rules(wipBlock());
  // The token rules: the look's own (the config called Current) and each other config's, in light and dark.
  const tokens = all.filter((r) => /^html:root(\.dark)?$/.test(r.selector) && /--(wip|lit)-/.test(r.body));
  assert.ok(tokens.length >= 1, 'the block declares its tokens');
  const declared = new Set();
  for (const r of tokens) for (const m of r.body.matchAll(/(--wip-[a-z0-9-]+)\s*:/g)) declared.add(m[1]);
  for (const r of all) {
    if (tokens.includes(r)) continue;
    // The filled action's inner edge is the one literal: a white hairline on its own gradient.
    const body = r.selector === '.wip-cta' ? r.body.replace(/inset 0 0 0 1px rgb\(255 255 255 \/ 0\.2\)/, '') : r.body;
    assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, `${r.selector} writes a colour of its own; make it a --wip-* token`);
    for (const m of r.body.matchAll(/var\((--wip-[a-z0-9-]+)/g)) {
      assert.ok(declared.has(m[1]), `${m[1]} (used by ${r.selector}) is declared in the block's first rule`);
    }
  }
});

test('the menu and the top bar: one block for the standard look and this one, every value a token', () => {
  const all = rules(menuBlock());
  assert.ok(all.length > 30, 'the block holds the menu\'s rules');
  for (const { selector } of all) {
    for (const one of topLevel(selector)) {
      assert.ok(one.startsWith(MENU_SCOPE), `"${one}" is not scoped to the standard look`);
      assert.ok(!/data-skin-wip|data-skin="/.test(one), `"${one}" names another look`);
    }
  }
  // Colours are written in the token rules alone (light, then dark), and every token a rule reads is declared there.
  const tokens = all.filter((r) => /^html:root(\.dark)?$/.test(r.selector) && /--wip-nav-/.test(r.body));
  assert.equal(tokens.length, 2, 'one rule in light and one in dark');
  const declared = new Set();
  for (const r of tokens) for (const m of r.body.matchAll(/(--wip-nav-[a-z0-9-]+)\s*:/g)) declared.add(m[1]);
  for (const r of all) {
    if (tokens.includes(r)) continue;
    assert.doesNotMatch(r.body, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, `${r.selector} writes a colour of its own; make it a --wip-nav-* token`);
    for (const m of r.body.matchAll(/var\((--wip-[a-z0-9-]+)/g)) {
      assert.ok(declared.has(m[1]), `${m[1]} (used by ${r.selector}) is declared in the block's token rule`);
    }
  }
  // The standard look has none of the brand kit's own tokens, so the block's token rules read the shell's only.
  for (const r of tokens) assert.doesNotMatch(r.body, /var\(--wip-(?!nav-)/, 'a token here points at the shell, never at the brand kit');
  // The menu's colours are the brand kit's in both looks (asked 20 Nov 2026): its sky, and the sun for the place you are on.
  assert.match(tokens[0].body, /--wip-nav-bg: #3090e1;[\s\S]*--wip-nav-on-bg: #ffee6f;\s*[^\n]*\n\s*--wip-nav-on-ink: #121a0e;/);
  assert.match(tokens[1].body, /--wip-nav-bg: #122a52;/);
  assert.doesNotMatch(wipBlock(), /--wip-nav-bg:/, 'the panel\'s colour is written once, in the menu\'s block');
  // Nothing of the old menu and bar is hidden but what MENU_HIDES lists.
  const hidden = all.filter((r) => /display:\s*none|visibility:\s*hidden|content:\s*none/.test(r.body)).map((r) => r.selector);
  assert.deepEqual(hidden.sort(), [...MENU_HIDES].sort());
  // A folded sidebar opens from its arrow alone.
  assert.match(read('frontend', 'src', 'features', 'nav', 'rail-peek.ts'),
    /export function enterPeek\(\): void \{\s*clearPeekTimer\(\);\s*(?:\/\/[^\n]*\n\s*)*\}/);
});

test('the pin on the lit row is drawn in the row\'s dark ink, not the panel\'s white', () => {
  const all = rules(menuBlock());
  const tokens = all.find((r) => r.selector === MENU_SCOPE && /--wip-nav-on-pin-hover:/.test(r.body));
  assert.ok(tokens, 'the menu declares the pin\'s hover ground');
  assert.match(tokens.body,
    /--wip-nav-on-pin-hover:\s*color-mix\(in srgb, var\(--wip-nav-on-ink\) 12%, transparent\);/,
    'a tint of the lit row\'s own ink');

  // The pin is the lit link's sibling, not its child, so it needs a rule of its own.
  const ROW = '.platform-rail-row:has(> .platform-rail-community:not([data-rail-open])[aria-current="page"]) > .platform-rail-pin';
  const pinRules = all.filter((r) => r.selector.includes(ROW));
  assert.ok(pinRules.length >= 1, 'the lit row\'s pin has a rule of its own');
  const base = pinRules.find((r) => /--lit-tint:/.test(r.body));
  assert.ok(base, 'the rule that sets the pin\'s tokens');
  assert.match(base.selector, /^html:root #platform-tabs /);
  assert.match(base.body, /color:\s*var\(--wip-nav-on-ink\);/, 'its glyph is the row\'s ink');
  assert.match(base.body, /--lit-ink:\s*var\(--wip-nav-on-ink\);/, 'hover and pressed take that ink');
  assert.match(base.body, /--lit-tint:\s*var\(--wip-nav-on-pin-hover\);/, 'its ground is the ink\'s tint');
  assert.match(base.body, /--accent:\s*var\(--wip-nav-on-ink\);/, 'and its focus ring');
  assert.ok(pinRules.some((r) => r.selector.endsWith(':is(:hover, [aria-pressed="true"], :focus-visible)') && /color:\s*var\(--wip-nav-on-ink\);/.test(r.body)),
    'the hovered, pressed and focused pin is that ink too');
  // No white ink is left on the sun row.
  for (const r of pinRules) {
    assert.doesNotMatch(r.body, /--wip-nav-ink\b|--wip-nav-ink-strong|--wip-nav-hover\b/,
      `${r.selector} still reads the panel's white`);
    assert.doesNotMatch(r.body, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, `${r.selector} writes a colour of its own`);
  }
});

test('the top bar has a foot: a hairline from the menu\'s edge to the window\'s, on every page (20 Nov 2026)', () => {
  const all = rules(menuBlock());
  const line = all.find((r) => r.selector === `${MENU_SCOPE} body #platform-header#platform-header::after`);
  assert.ok(line, 'the top bar ends in a line');
  assert.match(line.body, /content: "";/);
  assert.match(line.body, /position: absolute;/, 'on the bar itself, which is the positioned box');
  assert.match(line.body, /inset-block-end: 0\.5rem;/, 'at the page\'s top edge: the bar\'s -mb-2 overlap (#7048)');
  assert.match(line.body, /inset-inline-start: var\(--platform-rail-w, 0px\);/, 'from the menu\'s edge, open or folded to its strip');
  assert.match(line.body, /inset-inline-end: 0;/, 'to the window\'s');
  assert.match(line.body, /height: 1px;/);
  assert.match(line.body, /background: var\(--wip-nav-bar-line\);/, 'in the bar\'s own line');
  assert.match(line.body, /pointer-events: none;/);
  // Not scoped away from a project's page: the bar is the frame's on every page.
  assert.doesNotMatch(line.selector, /data-community-tint/);
  // From 768px, where the bar sits beside a sidebar: it is in the bar's own block of that query.
  const css = read('public', 'css', 'app.css');
  const at = css.indexOf('THE BAR HAS A FOOT');
  assert.ok(at > 0);
  const query = css.lastIndexOf('@media', at);
  assert.equal(css.slice(query, css.indexOf('{', query)).trim(), '@media (min-width: 768px)');
  assert.ok(css.indexOf('\n}\n', query) > at, 'inside that query, not after it');

  // THE PAGE STARTS AT THE FOOT (phone review #68, 23 Nov 2026): the bar no
  // longer overlaps the page, the line stops at an iPhone Duo's column of
  // system chrome, and a project's page keeps its gutter inside the box that
  // clips it, so the clip is the line's own span.
  const flush = all.find((r) => r.selector === `${MENU_SCOPE} body #platform-header#platform-header`);
  assert.ok(flush && /margin-bottom: 0;/.test(flush.body), 'the page starts under the line');
  const strip = all.find((r) => r.selector.includes('[data-side-strip="right"] body #platform-header#platform-header::after'));
  assert.ok(strip, 'the line has a rule for the Duo\'s column');
  assert.match(strip.body, /inset-inline-end: var\(--platform-strip-w, 0px\);/, 'and ends where the column starts');
  const view = all.find((r) => r.selector.endsWith('#app-view[data-app-surface="platform"]:not(.hidden)'));
  assert.ok(view, 'a project\'s page');
  assert.match(view.body, /padding-inline: var\(--platform-rail-w, 0px\) 0;/, 'stands beside the menu with no gutter outside its clip');
  const content = all.find((r) => r.selector.endsWith('#app-view[data-app-surface="platform"] > #app-content'));
  assert.ok(content && /padding-inline: var\(--platform-gutter\);/.test(content.body), 'the gutter is inside the clip');

  // THE PAGE SCROLLS UNDER THE BAR (asked 23 Nov 2026): on Home and
  // Communities the bar paints the page's own ground again, so the search
  // field and the page's action pass behind it instead of showing through it
  // and letting the foot line be drawn across them. The line does not move.
  const UNDER = `${MENU_SCOPE} body:has(:is(#home-screen, #communities-screen):not(.hidden)) #platform-header#platform-header::before`;
  const under = all.find((r) => r.selector === UNDER);
  assert.ok(under, 'Home and Communities paint the bar\'s layer');
  assert.match(under.body, /content: "" !important;/, 'it turns the layer back on against the content-none rule above');
  assert.match(under.body, /background: var\(--home-wallpaper\);/, 'with the page\'s own wallpaper, as the body paints it');
  assert.match(under.body, /clip-path: inset\(0 0 0\.5rem calc\(var\(--platform-rail-w, 0px\) \+ var\(--wip-nav-page-radius\)\)\);/,
    'clipped past the menu\'s edge and the rounded page corner, and by the bar\'s -mb-2 at the foot');
  const rtlUnder = all.find((r) => r.selector === `${MENU_SCOPE}[dir="rtl"] body:has(:is(#home-screen, #communities-screen):not(.hidden)) #platform-header#platform-header::before`);
  assert.ok(rtlUnder, 'right to left the menu is on the right');
  assert.match(rtlUnder.body, /clip-path: inset\(0 calc\(var\(--platform-rail-w, 0px\) \+ var\(--wip-nav-page-radius\)\) 0\.5rem 0\);/,
    'so its strip is cut on the other side, and its foot by the bar\'s -mb-2');
  // The layer is never content of its own, so the hidden-rule list does not grow.
  assert.ok(!MENU_HIDES.includes(UNDER));
  // …BUT NOT UNDER A SCRIM (24 Nov 2026): in Firefox on a Mac the scrim over
  // this fixed layer composited about 7% darker than over the page, a band
  // across the bar. While lib/overlay-scrim.js's paint layer is painting
  // (`data-painting`), the layer is off and the bar shows the body's own
  // wallpaper, the same pixels.
  const SCRIM_UP = `${MENU_SCOPE} body:has(:is(#home-screen, #communities-screen):not(.hidden)):has(.overlay-scrim[data-painting]) #platform-header#platform-header::before`;
  const off = all.find((r) => r.selector === SCRIM_UP);
  assert.ok(off, 'Home and Communities turn the layer off while the scrim paints');
  assert.match(off.body, /^\s*content: none !important;\s*$/, 'and only that: the layer\'s own rule stays as it is');
  assert.ok(all.indexOf(off) > all.indexOf(under) && all.indexOf(off) > all.indexOf(rtlUnder),
    'after both directions\' rules, and it out-ranks them by its extra :has()');
  // The key is the paint layer's own mark (tests/overlay-scrim.test.js holds that it follows the dim).
  assert.match(read('frontend', 'src', 'lib', 'overlay-scrim.js'), /data\.painting = ''/, 'the scrim marks itself while it paints');
  // NEVER THE INLINE STYLE. The first version read `[style*="visibility: visible"]`
  // inside this body:has(): every inline-style write on any page then
  // re-matched it, style recalcs ran about a hundred times slower and the
  // Dev board's declared checks timed out (PR #7089). No :has() in app.css
  // reads the style attribute.
  const sheet = read('public', 'css', 'app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of sheet.matchAll(/:has\(([^{}]*)\{/g)) {
    assert.doesNotMatch(m[1], /\[style[\]*^$|~]?=?/, `a :has() keyed on the style attribute: ${m[0].slice(0, 160)}`);
  }
});

test('on a community\'s page the Communities tab gives way to its row', () => {
  const block = menuBlock();
  const GIVE = 'html:root #platform-tabs:has(.platform-rail-community[aria-current="page"]) #platform-tab-workshop[aria-current="page"]';
  const all = rules(block);
  const row = all.find((r) => r.selector === GIVE);
  assert.ok(row, 'the tab gives up its fill while a community\'s row is current');
  assert.match(row.body, /background: transparent;/, 'the lit-row rule above would otherwise paint it');
  assert.match(row.body, /color: var\(--wip-nav-ink\);/, 'it wears an unlit row\'s ink');
  const glyph = all.find((r) => r.selector === `${GIVE} :is(.platform-tab-glyph, .platform-tab-label)`);
  assert.ok(glyph, 'the glyph and the word stop wearing the lit row\'s on-ink');
  assert.match(glyph.body, /color: inherit;/);
  const count = all.find((r) => r.selector === `${GIVE} :is(.platform-tab-votes, .platform-tab-badge)`);
  assert.ok(count, 'its count goes back to an unlit row\'s disc');
  assert.match(count.body, /background: var\(--wip-nav-count-bg\);/);
  assert.match(count.body, /color: var\(--wip-nav-count-ink\);/);
  // It is a wide display's rule and it is in this block, whose scope is what out-ranks the lit row.
  assert.ok(block.includes(`@media (min-width: 768px) {\n  ${GIVE} {`), 'the give-way rules sit in a wide-display group of the menu block');
  // The look's own lit row is still there, so the give-way rule is what makes the difference.
  assert.match(block, /html:root #platform-tabs :is\(\.platform-tab, [^{]*\)\[aria-current="page"\] \{\s*background: var\(--wip-nav-on-bg\);/);
});

test('folded, the menu is a strip of icons and logos, and a medium display starts on it', () => {
  const css = read('public', 'css', 'app.css');
  const block = menuBlock();
  const STRIP = 'html:root #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek)';
  const FOLDED = 'html:root body:has(> #platform-tabs.platform-tabs-folded:not(.hidden):not(.platform-tabs-route-hidden))';
  // It is still drawn (the shell's own rule takes a folded rail away), at the strip's width, which the page keeps clear.
  // …unless the route has taken the rail away: an id outranks Tailwind's `.hidden`, so without `:not(.hidden)` a hidden
  // folded rail stayed laid out under the signed-out landing, and every view transition lifted it over the page.
  assert.ok(block.includes(`${STRIP}:not(.hidden) { display: flex; }`));
  assert.ok(!block.includes(`${STRIP} { display: flex; }`), 'the strip rule no longer draws a hidden rail');
  assert.ok(block.includes(`${FOLDED} {\n    --platform-rail-full: var(--wip-nav-mini-w);\n    --platform-rail-w: var(--wip-nav-mini-w);`));
  assert.ok(block.includes(`${FOLDED} #app-view {\n    padding-inline-start: calc(var(--platform-rail-w, 0px) + var(--platform-gutter));`));
  // The fold button heads it, so no brand is drawn in the strip (20 Nov 2026; it was Homeroom's mark), and a hairline parts the places from the communities' logos.
  assert.ok(block.includes(`${STRIP}::before { content: none; }`));
  assert.ok(block.includes(`${STRIP} :is(.platform-rail-pinned, .platform-rail-communities)::before {`));
  // The top bar starts beside the strip as it does beside the open menu, and says Homeroom there: only the open menu hides the bar's own brand.
  assert.ok(block.includes(`${FOLDED} #platform-header { padding-inline-start: calc(var(--wip-nav-mini-w) + 1rem); }`));
  assert.ok(!rules(block).some((r) => r.selector.startsWith(FOLDED) && r.selector.includes('#header-title')), 'folded, the top bar shows its own title');
  // Nothing slides away: the strip stays, so the rail has no leaving slide.
  const slide = read('frontend', 'src', 'features', 'nav', 'rail-slide.ts');
  assert.doesNotMatch(slide, /platform-tabs-leaving|data-skin/);
  assert.match(slide, /if \(bar\.classList\.contains\('platform-tabs-folded'\) === open\) return;/);
  // A medium display starts on the strip.
  const auto = read('frontend', 'src', 'features', 'nav', 'rail-auto.ts');
  assert.match(auto, /export const RAIL_MEDIUM = '\(min-width: 768px\) and \(max-width: 1023\.98px\)';/);
  assert.doesNotMatch(auto, /data-skin/);
  assert.match(read('frontend', 'src', 'features', 'nav', 'tab-bar.tsx'), /useEffect\(\(\) => followDisplaySize\(\), \[\]\);/);
  // A phone's bar keeps the shell's height: the lit pill's inset comes out of the tab, so the resume strip is not covered.
  assert.match(css, /html:root #platform-tabs \.platform-tab \{ height: calc\(var\(--wip-nav-bar-h\) - 2 \* var\(--wip-nav-tab-inset\)\);/);
});

test('no rule draws a rail the route has hidden, but the side strip beside a running app', () => {
  // The router hides the rail with Tailwind's `.hidden`, one class. A rule that draws the rail with more than that
  // (an id, or two classes) outranks it, and a rail laid out under the page is not out of sight: a view transition
  // lifts its `platform-tabs` group over everything, and the "rail is going away" rule holds it there (the folded
  // strip flashed down the left of the signed-out landing for every card pressed, 26 Nov 2026).
  const css = read('public', 'css', 'app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const offenders = [];
  for (const { selector, body } of rules(css)) {
    if (!/(?:^|[;\s])display:\s*(?!none\b)[a-z-]+/.test(body)) continue;
    for (const sel of topLevel(selector)) {
      const subject = sel.split(/\s+(?![^(]*\))/).pop();
      if (!/(?:#platform-tabs|\.platform-tabs)(?![-\w])/.test(subject)) continue;
      // One class ties with `.hidden`, and tailwind.css is the last stylesheet, so `.hidden` wins it.
      if (subject === '.platform-tabs') continue;
      if (subject.includes(':not(.hidden)')) continue;
      // The iPhone Duo's strip draws the bar beside a running app on purpose (app.css "AND IN A RUNNING APP TOO").
      if (sel.startsWith('html[data-side-strip]') && subject.includes('.platform-tabs-route-hidden')) continue;
      offenders.push(sel);
    }
  }
  assert.deepEqual(offenders, []);
});

test('folded, a count is pinned by its end so its figures stay whole inside the tab (asked 23 Nov 2026, #7055)', () => {
  const STRIP = 'html:root #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek)';
  const count = rules(menuBlock()).find((r) => r.selector === `${STRIP} .platform-tab :is(.platform-tab-votes, .platform-tab-badge)`);
  assert.ok(count, 'the folded strip draws the counts on their glyphs\' corners');
  // The tab is 44px wide and clips its overflow: a start anchor let a second figure ("25") run past the edge and be cut.
  assert.match(count.body, /inset-inline-start: auto;/, 'its start is no longer measured from the middle of the tab');
  assert.match(count.body, /inset-inline-end: 2px;/, 'its end is pinned 2px inside the tab, room for its 2px ring');
  assert.ok(!count.body.includes('calc(50% + 4px)'), 'it no longer grows outward from the glyph\'s right edge');
  // The anchor moves, not the pill: one size, the same type and the same padding as the bar's.
  assert.match(count.body, /min-width: 16px;/);
  assert.match(count.body, /height: 16px;/);
  assert.match(count.body, /padding: 0 4px;/);
  assert.match(count.body, /font-size: 10px;/);
});

test('the fold button leads the logo\'s line, on the same spot open and folded, with one glyph', () => {
  const css = read('public', 'css', 'app.css');
  const block = menuBlock();
  const all = rules(block);
  const RAIL = 'html:root body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden))';
  // ONE RULE PLACES IT, whatever the menu's state: its glyph in the rows' icon column, on the logo's line.
  // The column starts after a system inset at the bar's start (the opened iPhone Duo's tray in Arabic, a
  // notch), and so does the button (tests/top-bar-system-inset.test.js lays the two out together).
  assert.ok(block.includes(`${RAIL} #platform-header #sidebar-toggle {\n    position: absolute;\n`
    + '    inset-block-start: calc(var(--platform-safe-top, 0px) + var(--wip-nav-brand-top) + (var(--wip-nav-brand-tile) - var(--wip-nav-fold)) / 2);\n'
    + '    inset-inline-start: calc(var(--wip-nav-pad) + var(--wip-nav-row-pad) - (var(--wip-nav-fold) - var(--wip-nav-ic-size)) / 2 + var(--platform-edge-inset-start, 0px));'));
  assert.deepEqual(all.filter((r) => r.selector.includes('#sidebar-toggle') && /folded|peek/.test(r.selector)).map((r) => r.selector), [],
    'no rule moves or repaints it for the folded menu (it jumped 240px to the top bar\'s start there)');
  // …and the strip centres its glyphs on that same column, which is what keeps the one rule true folded.
  const tokens = all.find((r) => r.selector === MENU_SCOPE && /--wip-nav-/.test(r.body));
  const px = (name) => {
    const m = tokens.body.match(new RegExp(`${name}: ([0-9.]+)px;`));
    assert.ok(m, `${name} is a length in px`);
    return Number(m[1]);
  };
  assert.equal((px('--wip-nav-mini-w') - px('--wip-nav-ic-size')) / 2, px('--wip-nav-pad') + px('--wip-nav-row-pad'),
    'the strip\'s glyphs stand where the open rows\' do');
  // The logotype starts where the rows' words do, after the button.
  assert.match(block, /html:root #platform-tabs::before \{[^}]*inset-inline-start: calc\(var\(--wip-nav-pad\) \+ var\(--wip-nav-row-pad\) \+ var\(--wip-nav-ic-size\) \+ var\(--wip-nav-row-gap\)\);/);
  // ONE GLYPH: the shell's own SidebarIcon, the same in both states, at the rows' weight; no drawing of the look's own.
  assert.doesNotMatch(css, /--wip-nav-ic-(un)?fold\b/);
  const glyph = all.find((r) => r.selector === 'html:root #platform-header #sidebar-toggle > svg');
  assert.ok(glyph, 'the look styles the icon the button renders');
  assert.match(glyph.body, /stroke-width: var\(--wip-nav-fold-stroke\);/);
  assert.doesNotMatch(glyph.body, /mask|background/, 'it is the icon itself, not a mask over it');
  assert.match(tokens.body, /--wip-nav-fold-stroke: 1\.8;/);
  assert.match(tokens.body, /--wip-nav-ic-home: url\("[^"]*stroke-width='1\.8'/, 'the weight the rows\' glyphs are drawn at');
  const toggle = read('frontend', 'src', 'features', 'nav', 'sidebar-toggle.tsx');
  assert.deepEqual(toggle.match(/<[A-Za-z]*(Icon|svg)\b[^>]*>/g), ['<SidebarIcon className="w-5 h-5" />']);
});

test('the page is a sheet tucked into the menu: its corners are rounded where it meets it (20 Nov 2026)', () => {
  const all = rules(menuBlock());
  const tokens = all.find((r) => r.selector === MENU_SCOPE && /--wip-nav-page-radius:/.test(r.body));
  assert.ok(tokens, 'the corners\' radius is a token of the block');
  assert.match(tokens.body, /--wip-nav-page-radius: 20px;/);
  // The corners: a fixed layer on <body>, just past the menu's edge, while the menu is docked.
  const docked = 'body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-peek)):not(:has(#platform-header.hidden))::after';
  const corners = all.find((r) => r.selector === `${MENU_SCOPE} ${docked}`);
  assert.ok(corners, 'drawn while the menu is docked, beside a running app too (its frame is a card on the page); not while it peeks over the page, nor while an app has the whole window');
  assert.match(corners.body, /position: fixed;/);
  assert.match(corners.body, /inset-inline-start: var\(--platform-rail-w, 0px\);/, 'just past the menu\'s edge, open or folded to its strip');
  assert.match(corners.body, /width: var\(--wip-nav-page-radius\);/);
  assert.match(corners.body, /pointer-events: none;/, 'it takes no pointer from the page');
  const quarter = /radial-gradient\(circle at [^,]+, transparent calc\(var\(--wip-nav-page-radius\) - 0\.5px\), var\(--wip-nav-bg\) var\(--wip-nav-page-radius\)\)/g;
  assert.equal((corners.body.match(quarter) || []).length, 2, 'two quarter circles in the menu\'s own blue: the top corner and the bottom one');
  assert.match(corners.body, /circle at 100% 100%[\s\S]*0 0 \/[\s\S]*circle at 100% 0[\s\S]*0 100% \//, 'the top corner at the top, the bottom one at the foot');
  const rtl = all.find((r) => r.selector === `${MENU_SCOPE}[dir="rtl"] ${docked}`);
  assert.ok(rtl, 'right to left the menu is on the right');
  assert.match(rtl.body, /circle at 0 100%[\s\S]*circle at 0 0/, 'so the quarter circles open the other way');
  // From 768px only, where the menu is a sidebar: a phone's is the bar at the screen's foot.
  const css = read('public', 'css', 'app.css');
  const at = css.indexOf('THE PAGE IS A SHEET TUCKED INTO THE MENU');
  assert.ok(at > 0);
  assert.match(css.slice(css.indexOf('*/', at) + 2, css.indexOf('*/', at) + 40), /^\n@media \(min-width: 768px\) \{/);
});

test('where the page scrolls under the top bar, the bar has a ground from the menu\'s edge and keeps the page\'s corner (audit, 23 Nov 2026)', () => {
  const css = read('public', 'css', 'app.css');
  const all = rules(menuBlock());
  const DOCKED = 'body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden):not(.platform-tabs-peek))';
  // A touch browser scrolls the document under the sticky bar (a project's
  // Workshop ran under the logo and the bell on a tablet), and Safari's own
  // ground covered the menu's top (its fold button was white on white).
  const ltr = all.find((r) => r.selector.startsWith(`${MENU_SCOPE}[data-browser-scroller] ${DOCKED} #platform-header,`));
  assert.ok(ltr, 'where the document scrolls, with the menu docked, the bar has a ground');
  const [, safari] = topLevel(ltr.selector);
  assert.ok(safari.startsWith(`${MENU_SCOPE}.un-ios.web-browser-chrome:not([data-community-tint]) ${DOCKED}:has(`), 'and on the screens Safari gives a ground of its own');
  // …exactly those: the screens of Safari's own ground rule, and the platform's surface of #app-view.
  const at = css.indexOf('html.un-ios.web-browser-chrome:not([data-community-tint]) body:has(:is(#home-screen');
  assert.ok(at > 0, 'Safari\'s own ground rule');
  const screens = (s) => [...new Set(s.match(/#[a-z-]+-screen\b/g))].sort();
  assert.deepEqual(screens(safari), screens(css.slice(at, css.indexOf('{', at))));
  assert.ok(safari.includes('#app-view:not(.hidden)[data-app-surface="platform"]'));
  // The page's plane from the menu's edge, so the menu still reaches the top…
  assert.match(ltr.body, /background-color: transparent;/);
  assert.match(ltr.body, /linear-gradient\(to right, transparent var\(--platform-rail-w, 0px\), var\(--dc-sheet-solid\) 0\)/);
  // …and the page's top corner at that edge, drawn as the corner layer draws it, since the bar lies over that layer.
  assert.match(ltr.body, /radial-gradient\(circle at 100% 100%, transparent calc\(var\(--wip-nav-page-radius\) - 0\.5px\), var\(--wip-nav-bg\) var\(--wip-nav-page-radius\)\),\s*linear-gradient/, 'the corner is the top layer');
  assert.match(ltr.body, /background-position: var\(--platform-rail-w, 0px\) 0, 0 0;/);
  assert.match(ltr.body, /background-size: var\(--wip-nav-page-radius\) var\(--wip-nav-page-radius\), 100% calc\(100% - 0\.5rem\);/, 'the plane ends at the line, 0.5rem above the box bottom (#7048)');
  assert.match(ltr.body, /background-repeat: no-repeat;/);
  assert.doesNotMatch(ltr.body, /radius: 0/, 'no corner is squared off');
  const rtl = all.find((r) => r.selector.startsWith(`${MENU_SCOPE}[dir="rtl"][data-browser-scroller] ${DOCKED} #platform-header,`));
  assert.ok(rtl, 'right to left the menu is on the right');
  assert.match(rtl.body, /radial-gradient\(circle at 0 100%,[\s\S]*linear-gradient\(to left, transparent var\(--platform-rail-w, 0px\), var\(--dc-sheet-solid\) 0\)/);
  assert.match(rtl.body, /background-position: right var\(--platform-rail-w, 0px\) top 0, 0 0;/);
  // The menu starts under the strips above the header, and its brand's band, the brand and the fold button under the status bar.
  const menu = all.find((r) => r.selector === `${MENU_SCOPE} #platform-tabs` && /z-index: 9;/.test(r.body));
  assert.match(menu.body, /top: var\(--browser-banner-h, 0px\);/);
  assert.match(menu.body, /padding-top: calc\(var\(--platform-safe-top, 0px\) \+ var\(--wip-nav-brand-h\)\);/);
  const brand = all.find((r) => r.selector === `${MENU_SCOPE} #platform-tabs::before` && /mask:/.test(r.body));
  assert.match(brand.body, /inset-block-start: calc\(var\(--platform-safe-top, 0px\) \+ var\(--wip-nav-brand-top\)\);/);
  // The project's pause pill stands in the bar's row from 900px; where the bar is sticky at 30 with a ground, it rises over it.
  assert.match(css, /html:root\[data-browser-scroller\] body:has\(#platform-header \.header-place-name\) #dev-forum-scroll:has\([^{]*\) > #dev-code-pause-notice \{ z-index: 31; \}/);
  assert.match(css, /html\[data-browser-scroller\] :is\(#platform-header, #landing-header\) \{\s*position: sticky;\s*top: var\(--browser-banner-h\);\s*z-index: 30;/, 'the bar it rises over');
});

test('the All items head meets the top bar where the place bar is folded (asked 23 Nov 2026, #7050)', () => {
  const css = read('public', 'css', 'app.css');
  // The place bar is folded from 768px, so its height plus the column gap
  // (`--dev-ws-head-top`, 10px) left a strip cards scrolled through above
  // the pinned head. In that same block the All items head drops it and rests
  // on the top bar's measured foot (`--ws-pin-top`), as the Hub's header does.
  assert.match(css,
    /html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\] \.dev-ws-pane-head \{\s*top: var\(--ws-pin-top, 0px\);\s*\}/);
  const fold = css.indexOf('body:has(#platform-header .header-place-name) #dev-workshop .dev-ws > .dev-ws-placebar');
  const head = css.indexOf('#dev-workshop .dev-ws[data-ws-tab="all"] .dev-ws-pane-head');
  assert.ok(fold > 0 && head > fold, 'it goes in the 768px block that folds the bar, so it applies exactly when the bar is gone');
  // The base rule keeps the measured gap for every other look and tab.
  assert.match(css, /#dev-workshop \.dev-ws-pane-head \{[^}]*top: calc\(var\(--ws-pin-top, 0px\) \+ var\(--dev-ws-head-top, 0px\)\)/);
});

test('the All items board starts closer under the top bar (asked 25 Nov 2026, #7154)', () => {
  const css = read('public', 'css', 'app.css');
  // The head's card sat about 40px under the bar: the page's top padding plus
  // the tab body's shared 0.75rem. All items keeps only a few pixels of air.
  const own = css.match(/html:root body:has\(#platform-header \.header-place-name\) #dev-workshop \.dev-ws\[data-ws-tab="all"\] > \.dev-ws-tabbody \{\s*padding-block-start: 0;\s*\}/);
  assert.ok(own, 'the All items tab body drops the shared padding');
  const page = css.match(/html:root body:has\(#platform-header \.header-place-name\) #dev-body:has\(> #dev-workshop > \.dev-ws\[data-ws-tab="all"\]\) \{\s*padding-top: 4px;\s*\}/);
  assert.ok(page, 'the page keeps 4px above the board');
  // Both sit in the 768px block that folds the place bar, after the shared
  // rule they override (same specificity, so the later rule wins), so the
  // other three places keep 0.75rem and the phones and other looks keep theirs.
  const shared = css.indexOf('body:has(#platform-header .header-place-name) #dev-workshop .dev-ws:is([data-ws-tab="status"], [data-ws-tab="needs"], [data-ws-tab="all"], [data-ws-tab="workshop"]) > .dev-ws-tabbody { padding-block-start: 0.75rem; }');
  const fold = css.indexOf('body:has(#platform-header .header-place-name) #dev-workshop .dev-ws > .dev-ws-placebar');
  assert.ok(shared > 0, 'the shared rule still lists all four tabs');
  assert.ok(own.index > shared && fold > 0 && own.index > fold, 'it goes in the 768px block, after the rule it overrides');
  assert.ok(page.index > own.index, 'the page padding follows it, in the same block');
});

test('open, Settings is a square at the end of You\'s row, centred on its line, its glyph in the middle', () => {
  const block = menuBlock();
  const all = rules(block);
  const cogRule = (r) => /\.platform-rail-settings(?!-)/.test(r.selector);
  // It is not a row. With a row's height and start padding it stood 5px above
  // You and its glyph sat off centre, so its hover and lit fill poked out over
  // the row's corner (20 Nov 2026).
  const row = all.find((r) => /min-height: var\(--wip-nav-row-h\);/.test(r.body));
  assert.ok(row, 'the rows share one rule');
  assert.ok(!cogRule(row), 'Settings takes no row measure');
  for (const r of all.filter(cogRule)) {
    assert.doesNotMatch(r.body, /min-height:/, `${r.selector} gives it a row's height`);
    for (const m of r.body.matchAll(/padding[a-z-]*:\s*([^;]+);/g)) {
      assert.match(m[1].trim(), /^0( 0)*$/, `${r.selector} pads it, which moves its glyph off its centre`);
    }
  }
  // Unpadded, the shell's own rule for the button puts the glyph in its middle.
  const css = read('public', 'css', 'app.css');
  const desk = css.indexOf('\n  .platform-rail-settings {\n    position: relative;\n    z-index: 2;');
  assert.ok(desk > 0, 'the shell\'s rule for the button');
  assert.match(css.slice(desk, css.indexOf('}', desk)), /display: inline-flex;\s*align-items: center;\s*justify-content: center;/);
  // Its own box, every measure from the menu's tokens.
  const COG = 'html:root #platform-tabs .platform-rail-settings';
  const cog = all.find((r) => r.selector === COG && /width:/.test(r.body));
  assert.ok(cog, 'Settings has a box of its own in the menu block');
  const { decl, parts, token, px } = menuMath(all);
  assert.equal(decl(cog.body, 'width'), 'var(--wip-nav-settings)');
  assert.equal(decl(cog.body, 'height'), 'var(--wip-nav-settings)');
  assert.equal(token('--wip-nav-settings'), 32, 'a 32px square');
  // The space it gives back is the menu's own space between rows.
  assert.ok(block.includes(`${MENU_SCOPE} #platform-tabs.platform-tabs { padding-inline: var(--wip-nav-pad); gap: var(--wip-nav-row-space); }`));
  // On the row's height as it is, and on a taller one: the margins follow the token.
  for (const given of [{}, { '--wip-nav-row-h': 48 }]) {
    const R = token('--wip-nav-row-h', given);
    const S = px(decl(cog.body, 'width'), given);
    const G = token('--wip-nav-row-space', given);
    const [top, foot] = parts(decl(cog.body, 'margin-block')).map((v) => px(v, given));
    const [start, end] = parts(decl(cog.body, 'margin-inline')).map((v) => px(v, given));
    assert.equal(top + S + foot + G, 0, `row ${R}px: it takes no height, so You starts on its line`);
    assert.equal(top + S / 2, R / 2, `row ${R}px: its centre is You's centre`);
    assert.equal(start, 0);
    assert.equal(end, top, `row ${R}px: the same air at the row's end as above and below it`);
    assert.equal(px(decl(cog.body, 'border-radius'), given), token('--wip-nav-row-radius') - top, 'its corner runs beside the row\'s');
  }
  // Folded, the strip still puts it on a line of its own above You.
  assert.ok(block.includes(`${MENU_SCOPE} #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek) .platform-rail-settings { align-self: center; margin: 0 0 2px; }`));
});

test('open, You\'s row ends short of Settings, and on Settings only Settings is lit', () => {
  const block = menuBlock();
  const all = rules(block);
  const { decl, parts, px } = menuMath(all);
  // You's row ran on under Settings, so its lit, hover and focus grounds lay
  // under the button; and on Settings, which lights You's tab too, two things
  // were lit (20 Nov 2026).
  const OPEN = `${MENU_SCOPE} #platform-tabs:not(.platform-tabs-folded)`;
  const me = all.find((r) => r.selector === `${OPEN} #platform-tab-me`);
  assert.ok(me, 'the open menu ends You\'s row before Settings');
  const cog = all.find((r) => r.selector === `${MENU_SCOPE} #platform-tabs .platform-rail-settings` && /width:/.test(r.body));
  assert.ok(cog, 'Settings\' own box');
  // Both are measured in from the row's end: Settings' box starts its width and
  // its end margin in, and You's ground stops at its own end margin. Between
  // them is the menu's space between rows, as the tokens are and as they might be.
  for (const given of [{}, { '--wip-nav-row-h': 48 }, { '--wip-nav-settings': 28 }, { '--wip-nav-row-space': 4 }]) {
    const youEnd = px(decl(me.body, 'margin-inline-end'), given);
    const width = px(decl(cog.body, 'width'), given);
    const [start, cogEnd] = parts(decl(cog.body, 'margin-inline')).map((v) => px(v, given));
    assert.equal(start, 0);
    assert.equal(youEnd - (width + cogEnd), px('var(--wip-nav-row-space)', given),
      `${JSON.stringify(given)}: the space between rows parts You's ground from Settings, and no more is left unpressable`);
  }
  // The open menu's rule, beside Settings' box; the folded strip keeps its own.
  const at = block.indexOf(`${OPEN} #platform-tab-me {`);
  const group = block.lastIndexOf('@media (min-width: 768px) {', at);
  assert.ok(group > 0 && block.indexOf('\n}', group) > at, 'a wide display\'s rule');
  assert.ok(group < block.indexOf(`${MENU_SCOPE} #platform-tabs .platform-rail-settings {\n    width:`), 'in the group that draws Settings\' box');
  assert.ok(block.includes(`${MENU_SCOPE} #platform-tabs.platform-tabs-folded:not(.platform-tabs-peek) #platform-tab-me { padding-inline-end: 0; }`));

  // On Settings, You's tab keeps `aria-current` (it is Settings' section), and
  // its row steps back to rest: no ground, a resting row's ink and weight.
  // Open or folded (phone review #80): the folded strip stacks Settings'
  // square over You's tile, and both were lit.
  const GIVE = `${MENU_SCOPE} #platform-tabs:has(> .platform-rail-settings[aria-current="page"]) #platform-tab-me[aria-current="page"]`;
  const rest = all.find((r) => r.selector === GIVE);
  assert.ok(rest, 'You\'s row gives up its light while Settings is current');
  assert.equal(decl(rest.body, 'background'), 'transparent', 'the lit-row rule would otherwise paint it');
  assert.equal(decl(rest.body, 'font-weight'), '600');
  assert.match(block, /:is\(\.platform-tab, \.platform-rail-community\) \{ min-height: var\(--wip-nav-row-h\);[^}]*font-weight: 600; \}/, 'a resting row\'s weight');
  assert.equal(decl(rest.body, 'color'), 'var(--text-primary)');
  assert.match(read('public', 'css', 'app.css'), /\n {2}\.platform-tab \{\n {4}flex: none;\n {4}flex-direction: row;[^}]*color: var\(--text-primary\);/,
    'the ink the shell\'s own row rule gives a resting row');
  assert.match(all.find((r) => r.selector === `${MENU_SCOPE} #platform-tabs` && /--text-primary:/.test(r.body)).body, /--text-primary: var\(--wip-nav-ink-strong\);/);
  const words = all.find((r) => r.selector === `${GIVE} :is(.platform-tab-glyph, .platform-tab-label)`);
  assert.ok(words, 'the glyph and the word stop wearing the lit row\'s on-ink');
  assert.equal(decl(words.body, 'color'), 'inherit');
  // It answers the pointer with a resting row's ground.
  const hover = all.find((r) => r.selector === `${GIVE}:hover`);
  assert.ok(hover, 'under the pointer it is a row at rest under the pointer');
  const rowHover = all.find((r) => /\.platform-rail-settings, [^)]*\):not\(\[aria-current="page"\]\):hover$/.test(r.selector));
  assert.ok(rowHover, 'the menu\'s hover rule');
  assert.equal(decl(hover.body, 'background'), decl(rowHover.body, 'background'));
  // Settings keeps the lit row's own rule, so it is the one thing lit.
  const lit = all.find((r) => /^html:root #platform-tabs :is\(\.platform-tab, \.platform-rail-settings, .*\)\[aria-current="page"\]$/.test(r.selector) && /background:/.test(r.body));
  assert.ok(lit, 'the lit-row rule lights Settings');
  assert.equal(decl(lit.body, 'background'), 'var(--wip-nav-on-bg)');
  assert.ok(block.indexOf(GIVE) > block.indexOf(lit.selector), 'after the lit-row rule, which it out-ranks');
  // A wide display's rules, for the open menu and the folded strip alike;
  // the phone's bar has no Settings.
  assert.ok(block.includes(`@media (min-width: 768px) {\n  ${GIVE} {`), 'the give-way rules sit in a wide-display group of the menu block');
});

test('buttons: the Sticker drawing, one block for the standard look and this one, every value a token', () => {
  const css = read('public', 'css', 'app.css');
  const start = css.indexOf('── BUTTONS (20 Nov 2026)');
  const end = css.indexOf('END OF BUTTONS.');
  assert.ok(start > css.indexOf('END OF THE LEFT MENU AND THE TOP BAR.') && end > start, 'its own block, after the menu\'s');
  const all = rules(css.slice(css.indexOf('*/', start) + 2, css.lastIndexOf('/*', end)).replace(/\/\*[\s\S]*?\*\//g, ''));
  assert.ok(all.length > 15);
  for (const { selector } of all) {
    for (const one of topLevel(selector)) {
      assert.ok(one.startsWith('html:root'), `"${one}" is not scoped to the standard look and its brand drawing`);
      assert.match(one, /^html:root(\.dark)?$|#admin-screen \*|^html:root \.gc-vote-btn|^html:root(\.dark)? \.(rf-pair|rf-morph|rf-prev|rf-switch|platform-parked-pill)|#home-new-project-top|#communities-new-top/, `"${one}" leaves the admin console alone`);
    }
  }
  // Colours are written in the token rules alone, and every token a rule reads is declared there.
  const tokens = all.filter((r) => /^html:root(\.dark)?$/.test(r.selector) && /--wip-btn-/.test(r.body));
  assert.equal(tokens.length, 3, 'the levels in light and in dark, then the vote pair');
  const declared = new Set();
  for (const r of tokens) for (const m of r.body.matchAll(/(--wip-btn-[a-z0-9-]+)\s*:/g)) declared.add(m[1]);
  for (const r of all) {
    if (tokens.includes(r)) continue;
    assert.doesNotMatch(r.body, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, `${r.selector.slice(0, 80)} writes a colour of its own; make it a --wip-btn-* token`);
    for (const m of r.body.matchAll(/var\((--wip-[a-z0-9-]+)/g)) assert.ok(declared.has(m[1]), `${m[1]} is declared in the block's token rules`);
  }
  // The levels (design review, 25 Nov 2026): the main action in the sun with the sticker edge, pressed onto it; the
  // secondary and the destructive flat, in the shared sky and red tints, a press shrinking them a little.
  assert.match(tokens[0].body, /--wip-btn-1-bg: #ffee6f;[\s\S]*--wip-btn-2-bg: var\(--one-sky-tint\);[\s\S]*--wip-btn-2-ink: var\(--one-sky-ink\);[\s\S]*--wip-btn-bad-bg: var\(--one-red-tint\);[\s\S]*--wip-btn-bad-ink: var\(--one-red\);/);
  assert.match(tokens[0].body, /--wip-btn-edge: 2px 2px 0 0 var\(--wip-btn-line\);/);
  assert.match(tokens[0].body, /--wip-btn-flat-press: scale\(0\.97\);/);
  const level2 = all.find((r) => r.selector.includes('.border.border-zinc-300):is(.rounded') && /background: var\(--wip-btn-2-bg\);/.test(r.body));
  assert.ok(level2, 'the level 2 rule is there');
  assert.match(level2.body, /border-color: transparent;[\s\S]*box-shadow: none;/, 'level 2 is flat: no outline, no edge');
  const bad = all.find((r) => r.selector.includes('.bg-red-500\\/10') && /background: var\(--wip-btn-bad-bg\);/.test(r.body));
  assert.ok(bad, 'the destructive rule is there');
  assert.match(bad.body, /border-color: transparent;[\s\S]*box-shadow: none;/, 'destructive is flat too');
  // Phone review S2 (23 Nov 2026): the label is the page's typeface, set once here.
  assert.match(tokens[0].body, /--wip-btn-font: var\(--wip-font\);/);
  assert.doesNotMatch(tokens[0].body, /Source Serif/);
  // S8: in dark the hard edge is darker than the ground, never the pale outline again.
  assert.match(tokens[1].body, /--wip-btn-edge: 2px 2px 0 0 var\(--wip-btn-shade\);/);
  assert.match(tokens[1].body, /--wip-btn-shade: rgb\(0 0 0 \/ 0\.7\);/);
  // The rule that shapes every level reads the shell's classes through :where(), so a level's own rule outranks it.
  assert.match(css.slice(start, end), /html:root :is\(button, a, label, summary, \[role="button"\]\):where\(\.bg-violet-600, \.wip-cta,[^{]*\{\s*border: 1px solid var\(--wip-btn-line\);\s*border-radius: var\(--wip-btn-radius\);\s*box-shadow: var\(--wip-btn-edge\);/);
  // Level 4, an action written as text, leaves a control that cannot be pressed out,
  // and one rule gives it the muted look instead (request 7131).
  const link = all.find((r) => r.selector.includes(':is(.text-violet-600, .text-violet-700') && /color: var\(--wip-btn-link-ink\);/.test(r.body));
  assert.ok(link, 'the level 4 rule is there');
  assert.match(link.selector, /:not\(:disabled, \[aria-disabled="true"\]\)$/,
    'a disabled text action is not drawn as an active link');
  const linkHover = all.find((r) => r.selector.includes(':is(.text-violet-600, .text-violet-700') && /:hover\s*$/.test(r.selector));
  assert.ok(linkHover, 'its hover rule is there');
  assert.match(linkHover.selector, /:not\(:disabled, \[aria-disabled="true"\]\):hover$/,
    'a pointer brings no underline back to a disabled text action');
  const linkOff = all.find((r) => /:is\(:disabled, \[aria-disabled="true"\]\)$/.test(r.selector) && r.selector.includes(':is(.text-violet-600, .text-violet-700'));
  assert.ok(linkOff, 'the disabled text action has its own rule');
  assert.match(linkOff.body, /color: var\(--wip-btn-link-off\);/);
  assert.match(linkOff.body, /text-decoration: none;/);
  assert.match(linkOff.body, /cursor: default;/);
  assert.match(tokens[0].body, /--wip-btn-link-off: #a1a1aa;/, 'the light grey is a token');
  assert.match(tokens[1].body, /--wip-btn-link-off: #71717a;/, 'the dark grey is a token');
});

test('New community wears the Communities page\'s typeface, not the buttons\' serif (21 Nov 2026)', () => {
  const all = rules(wipBlock());
  // Its own rule gives it the page's font, which is Geist in this look.
  const rule = all.find((r) => r.selector === 'html:root #communities-screen #communities-new-top');
  assert.ok(rule, 'the page action\'s family is a rule of the look\'s own block');
  assert.equal(rule.body.trim(), 'font-family: var(--wip-font);');
  const token = all.find((r) => /^html:root(\.dark)?$/.test(r.selector) && /--wip-font: 'Geist'/.test(r.body));
  assert.ok(token, 'the page\'s font is the one the rest of the page reads');
  // Two ids, so it outranks the BUTTONS block's shape (its classes are inside :where()).
  assert.equal((rule.selector.match(/#/g) || []).length, 2, 'it beats the class rules and the one-id page top action rule');
  // Since phone review S2 every button wears the page's typeface (the buttons'
  // own token), and the shared page top action rule names no family, so Home's
  // New project takes that one too.
  const css = read('public', 'css', 'app.css');
  const start = css.indexOf('── BUTTONS (20 Nov 2026)');
  const end = css.indexOf('END OF BUTTONS.');
  const buttons = rules(css.slice(css.indexOf('*/', start) + 2, css.lastIndexOf('/*', end)).replace(/\/\*[\s\S]*?\*\//g, ''));
  const serif = buttons.filter((r) => /^html:root(\.dark)?$/.test(r.selector) && /--wip-btn-/.test(r.body))[0];
  assert.match(serif.body, /--wip-btn-font: var\(--wip-font\);/);
  const top = buttons.find((r) => r.selector === 'html:root :is(#home-new-project-top, #communities-new-top)');
  assert.ok(top, 'the page top action rule is still the buttons block\'s');
  assert.doesNotMatch(top.body, /font-family/, 'Home\'s New project reads the buttons\' face');
});

test('in the dark New community is the cream pill, not the sun (request 7425)', () => {
  const css = read('public', 'css', 'app.css');
  const start = css.indexOf('── BUTTONS (20 Nov 2026)');
  const end = css.indexOf('END OF BUTTONS.');
  const all = rules(css.slice(css.indexOf('*/', start) + 2, css.lastIndexOf('/*', end)).replace(/\/\*[\s\S]*?\*\//g, ''));
  const dark = all.find((r) => r.selector === 'html:root.dark #communities-screen #communities-new-top');
  assert.ok(dark, 'a dark rule gives New community the cream fill');
  assert.match(dark.body, /background: var\(--dark-cream-fill\);/);
  const hover = all.find((r) => r.selector === 'html:root.dark #communities-screen #communities-new-top:hover');
  assert.ok(hover, 'its pointer state is the cream pill\'s lighter cream');
  assert.match(hover.body, /background: var\(--dark-cream-fill-on\);/);
  // The shared page top action keeps the sun, so Home's New project does too.
  const top = all.find((r) => r.selector === 'html:root :is(#home-new-project-top, #communities-new-top)');
  assert.match(top.body, /background: var\(--wip-btn-1-bg\);/);
  assert.equal(all.filter((r) => /\.dark/.test(r.selector) && r.selector.includes('#home-new-project-top')).length, 0,
    'no dark rule paints Home\'s New project cream');
  // Two ids and the .dark class, which outranks the phone's disc rule (two ids, no class).
  const weight = (selector) => [(selector.match(/#/g) || []).length, (selector.match(/\.[a-z]/g) || []).length];
  const [darkIds, darkClasses] = weight(dark.selector);
  const [phoneIds, phoneClasses] = weight('html:root #communities-screen #communities-new-top');
  assert.ok(darkIds === phoneIds && darkClasses > phoneClasses, 'it beats the phone disc rule whatever the media query');
});

test('nothing of the standard look is hidden under it but what WIP_HIDES lists', () => {
  const hidden = rules(wipBlock())
    .filter((r) => /display:\s*none|visibility:\s*hidden/.test(r.body))
    // A kit component arranging its own parts (an icon stack a phone has no room for) hides nothing of Standard.
    .filter((r) => !topLevel(r.selector).every((one) => /^\.wip-/.test(one)))
    .map((r) => r.selector);
  assert.deepEqual(hidden.sort(), [...WIP_HIDES].sort(),
    'a section the look stops displaying is a decision: add it to WIP_HIDES with its reason');
});

test('no sheen: a pointer sends no band of light across a project\'s icon, a community\'s or the hub\'s filled action (20 Nov 2026)', () => {
  assert.doesNotMatch(read('public', 'css', 'app.css'), /--wip-sheen/, 'its colour and its time went with it');
  const all = rules(wipBlock());
  for (const { selector } of all) {
    for (const one of topLevel(selector)) {
      // Nothing is laid over an icon's tile (the sheen was ::after, the gloss before it ::before) ...
      assert.doesNotMatch(one, /\.app-icon-tile::(after|before)/, `"${one}" draws over an icon`);
      // ... or over the hub's Open app and Join.
      assert.doesNotMatch(one, /\[data-ws-community-(open-app|join)\]\)(:hover)?::(after|before)/, `"${one}" draws over the hub's filled action`);
    }
  }
});

test('Home places what it does not name last, so a new standard section is drawn', () => {
  const block = wipBlock();
  assert.match(block, /html:root #home-screen \.home-main > \* \{ order: 4; \}/);
});

test('its pieces come from the kit, not from classes spelled in place', () => {
  const kit = read('frontend', 'src', 'features', 'home', 'wip-kit.tsx');
  for (const name of ['WipCard', 'WipCta', 'WipHeadMore']) assert.match(kit, new RegExp(`export (function|const) ${name}\\b`));
  const island = read('frontend', 'src', 'features', 'home', 'index.tsx');
  // The launcher grid is one card below 768px and a card per tile from it
  // (#7423): the wrapper is back in the island, and the tiles' own card face
  // is CSS, scoped to the desktop width.
  assert.match(island, /<WipCard>/);
  assert.match(island, /<WipCard>\s*<AppGrid \/>\s*<\/WipCard>/);
  assert.match(island, /<WipCta id="home-new-project-top"/);
  assert.doesNotMatch(island, /bg-gradient-to-br/, 'the filled action\'s gradient is the kit\'s, from tokens');
});

test('each pinned project on Home is a card of its own from 768px (#7423)', () => {
  const css = read('public', 'css', 'app.css');
  const at = css.indexOf('/* ── HOME: Pinned projects');
  assert.ok(at > 0, 'the ONE LOOK block that draws the live look');
  const block = css.slice(at, css.indexOf('/* ── HOME: Recent activity', at));
  // From the desktop width every tile carries the shared card's face, the
  // wrapper's own card dissolves, and the grid draws no padding with a 10px
  // gap as Recent activity's.
  assert.match(block, /@media \(min-width: 768px\) \{/);
  assert.match(block, /html:root #home-apps-section > \.wip-card:has\(> #app-list\) \{\s*border-radius: 0;\s*background-color: transparent;\s*box-shadow: none;\s*\}/);
  assert.match(block, /html:root #app-list \{ padding: 0; gap: 10px; \}/);
  assert.match(block, /html:root #app-list > :is\(\.app-card, \.home-create-tile\) \{\s*border-radius: var\(--wip-card-radius\);\s*background-color: var\(--wip-card-bg\);\s*box-shadow: inset 0 0 0 1px var\(--wip-card-line\), var\(--wip-card-shadow\);\s*\}/);
  // Below that width the grid keeps the one card that wraps it and the tiles
  // stay bare: the phone cell and padding are the tile it always was.
  assert.doesNotMatch(block, /#app-list \{ gap: 8px; \}/, 'a phone gets no per-tile grid gap');
  assert.match(block, /--home-cell-h: 5\.5rem; --home-budget-row: var\(--wip-tile-h-phone\);/);
  assert.match(block, /html:root #home-screen \{ --home-cell-h: 4\.25rem; --home-budget-row: var\(--wip-tile-h\); \}/);
  // And the card's own radius is not handed back to the inner one.
  assert.match(css, /@media \(max-width: 767\.98px\) \{\s*html:root #app-list > \.app-card \{ border-radius: var\(--wip-radius-inner\); \}\s*\}/);
});
