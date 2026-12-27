// THE DARK INK CEILING (public/css/app.css, Dec 2026).
//
// On a near-black page a light thing is a light source. The top of the ramp
// (#fff, #f5f5f7, the brand's #fffeea) and the sun (#ffee6f) measured APCA
// Lc 94 to 106 on the dark grounds, and a column of cream pills glared. WCAG 2
// has no upper limit, so nothing caught it. The shell now keeps to APCA's
// dark-mode ceiling: light text near Lc 90 on the darkest ground it sits on,
// a large light fill under Lc 85. The values live once, as --dark-* tokens,
// and More contrast puts the old ones back.
//
// This suite measures those tokens, holds every dark block to them, and
// fails if a bright literal comes back into a dark rule.
//
// Run with: node --test tests/dark-ink-ceiling.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'app.css'), 'utf8');
const read = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');

// ── colour maths ────────────────────────────────────────────────────────
function hex(h) {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
}
function over(fg, alpha, bg) {
  return fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)));
}
function relLum(c) {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// APCA-W3 0.0.98G: the magnitude of Lc for text `t` on background `b`.
function apca(t, b) {
  const Y = (c) => {
    const [r, g, bl] = c.map((v) => (v / 255) ** 2.4);
    return 0.2126729 * r + 0.7151522 * g + 0.072175 * bl;
  };
  const clamp = (y) => (y < 0.022 ? y + (0.022 - y) ** 1.414 : y);
  const yt = clamp(Y(t));
  const yb = clamp(Y(b));
  if (Math.abs(yb - yt) < 0.0005) return 0;
  let out;
  if (yb > yt) {
    const s = (yb ** 0.56 - yt ** 0.57) * 1.14;
    out = s < 0.1 ? 0 : s - 0.027;
  } else {
    const s = (yb ** 0.65 - yt ** 0.62) * 1.14;
    out = s > -0.1 ? 0 : s + 0.027;
  }
  return Math.abs(out * 100);
}

// ── the token block ─────────────────────────────────────────────────────
const HEAD = CSS.indexOf('THE DARK INK CEILING (Dec 2026)');
function blockFrom(marker, from) {
  const i = CSS.indexOf(marker, from);
  assert.ok(i >= 0, `expected ${marker}`);
  const open = CSS.indexOf('{', i);
  return CSS.slice(open + 1, CSS.indexOf('}', open));
}
function decls(body) {
  const out = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

test('the ceiling is one block of app.css, declared on :root with a More contrast way back', () => {
  assert.ok(HEAD > 0, 'app.css names THE DARK INK CEILING');
  const tokens = decls(blockFrom(':root {', HEAD));
  const more = decls(blockFrom('html[data-contrast="more"] {', HEAD));
  for (const name of Object.keys(tokens)) {
    assert.ok(name.startsWith('--dark-'), `${name} is one of the ceiling's own tokens`);
    assert.ok(more[name], `More contrast sets ${name} back`);
  }
  // More contrast is exactly what the ceiling replaced.
  assert.deepEqual(
    { ink: more['--dark-ink'], ink2: more['--dark-ink-2'], cream: more['--dark-cream-ink'], fill: more['--dark-cream-fill'], sun: more['--dark-sun'], nav: more['--dark-nav-ink'] },
    { ink: '#f5f5f7', ink2: '#e3e3e6', cream: '#fffeea', fill: '#fffeea', sun: '#ffee6f', nav: '#ffffff' },
  );
});

test('every token sits under its ceiling on the darkest ground it is drawn on, and stays readable', () => {
  const t = decls(blockFrom(':root {', HEAD));
  const v = (name) => hex(t[name]);
  const askTint = over(hex('#fffeea'), 0.12, hex('#171715'));
  // [token colour, ground, kind, label]. Text: at most Lc 90 and at least 75;
  // a fill: at most Lc 85.
  const pairs = [
    [v('--dark-ink'), hex('#0b0b0c'), 'text', 'shell words on the ground'],
    [v('--dark-ink'), hex('#1c1c1e'), 'text', 'shell words on a card'],
    [v('--dark-ink-2'), hex('#0b0b0c'), 'text', 'shell body text on the ground'],
    [v('--dark-fill'), hex('#1c1c1e'), 'fill', 'an inverted chip on a card'],
    [v('--dark-cream-ink'), hex('#0b0b0c'), 'text', 'cream words on the page'],
    [v('--dark-cream-ink'), hex('#171715'), 'text', 'cream words on the card'],
    [v('--dark-cream-fill'), hex('#0b0b0c'), 'fill', 'a cream pill on the page'],
    [v('--dark-cream-fill'), hex('#171715'), 'fill', 'a cream pill on the card'],
    [v('--dark-cream-ink'), askTint, 'text', "an ask tag's words on its tint"],
    [v('--dark-sun'), hex('#171715'), 'fill', 'the sun on the card'],
    [v('--dark-sun'), hex('#122a52'), 'fill', 'the sun on the sky panel'],
    [v('--dark-nav-ink'), hex('#122a52'), 'text', "the panel's strong words"],
    [v('--dark-nav-fill'), hex('#122a52'), 'fill', "a count's disc on the panel"],
    [v('--dark-thread-ink'), hex('#0d1421'), 'text', "a thread page's words"],
    [v('--dark-thread-ink-2'), hex('#0d1421'), 'text', "a thread page's body text"],
    [v('--dark-thread-fill'), hex('#182135'), 'fill', "a thread page's solid pill"],
  ];
  for (const [fg, bg, kind, label] of pairs) {
    const lc = apca(fg, bg);
    if (kind === 'text') {
      assert.ok(lc <= 90, `${label}: Lc ${lc.toFixed(1)} is over the text ceiling of 90`);
      assert.ok(lc >= 75, `${label}: Lc ${lc.toFixed(1)} is under the body-text floor of 75`);
    } else {
      assert.ok(lc <= 85, `${label}: Lc ${lc.toFixed(1)} is over the fill ceiling of 85`);
    }
  }
});

test('the dark blocks read the ceiling tokens, not literals', () => {
  const expected = [
    // the shell
    '--text-primary: var(--dark-ink);',
    '--text-secondary: var(--dark-ink-2);',
    // the brand look, its buttons, the task list and the editorial pages
    '--wip-ink: var(--dark-cream-ink);',
    '--wip-cta-from: var(--dark-sun);',
    '--wip-count-bg: var(--dark-sun);',
    '--wip-path-pill-bg: var(--dark-cream-fill);',
    '--wip-btn-1-bg: var(--dark-sun);',
    '--one-ink: var(--dark-cream-ink);',
    '--one-tag-strong-bg: var(--dark-cream-fill);',
    '--one-seg-thumb: var(--dark-cream-fill);',
    '--one-sun: var(--dark-sun);',
    '--ed-ink: var(--dark-cream-ink);',
    // the sky panel
    '--wip-nav-ink-strong: var(--dark-nav-ink);',
    '--wip-nav-count-bg: var(--dark-nav-fill);',
    '--wip-nav-on-bg: var(--dark-sun);',
    // the console, the signed-out pages and the thread look
    '--adm-ink: var(--dark-cream-ink);',
    '--stk-ink: var(--dark-cream-ink);',
    '--site-ink: var(--dark-cream-ink);',
    '--text-primary: var(--dark-thread-ink);',
    '--bl-solid: var(--dark-thread-fill);',
    // H's menu count disc: a blank disc in the dark until 9 Dec 2026.
    '--h-menu-count-bg: var(--dark-cream-fill);',
  ];
  for (const line of expected) assert.ok(CSS.includes(line), `app.css declares ${line}`);
  // A row's title is one weight lighter in the dark, where light words read heavier.
  assert.match(CSS, /html:root\.dark \{[^}]*--wip-title-weight: 600;/);
});

test("H's dark count disc is the ceiling's cream, with H's own dark ink in it", () => {
  const at = CSS.indexOf('--h-menu-count-bg: var(--dark-cream-fill);');
  assert.ok(at > 0, "H's dark block names the ceiling's cream fill for its count disc");
  const blockStart = CSS.lastIndexOf('html:root.dark {', at);
  assert.ok(blockStart > 0 && blockStart < at, "inside H's dark token block");
  const block = CSS.slice(blockStart, CSS.indexOf('}', at));
  assert.match(block, /--h-menu-count-ink: #15140f;/, "the figures are H's own dark ink");
  assert.doesNotMatch(block, /--h-menu-count-ink: var\(--h-field-bg\)/,
    'the near-cream ink that made the disc look blank is not the dark one');
});

// ── no bright literal in a dark rule ────────────────────────────────────
function rules(css) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{') { stack.push([s.slice(start, i).trim(), i]); start = i + 1; }
    else if (ch === '}') {
      const top = stack.pop();
      if (top) {
        const [prelude, open] = top;
        const body = s.slice(open + 1, i);
        if (!prelude.startsWith('@') && !body.includes('{')) out.push({ sel: prelude, body, ctx: stack.map((x) => x[0]) });
      }
      start = i + 1;
    } else if (ch === ';' && !stack.length) start = i + 1;
  }
  return out;
}
const DARK = /\.dark\b|data-app-tone="dark"|data-preview-theme="dark"|prefers-color-scheme:\s*dark/;
const LIGHT_ONLY = /:not\(\.dark\)|data-preview-theme="light"|\.dark\[data-app-tone="light"\]|data-contrast="more"/;
// Allowed, each for its reason: the night sky's stars are points of light;
// a count's white numerals sit on a saturated blue disc, not on the ground.
const ALLOWED = [
  { sel: /site-clouds::before/ },
  { prop: /^--bl-on-count$/ },
];
const PROPS = /^(color|background|background-color|background-image|fill|stroke|border|border-color|outline-color|--[\w-]+)$/;

test('no dark rule paints a colour from the top of the ramp straight onto the page', () => {
  const offenders = [];
  for (const { sel, body, ctx } of rules(CSS)) {
    if (!(DARK.test(sel) || ctx.some((c) => DARK.test(c)))) continue;
    if (LIGHT_ONLY.test(sel)) continue;
    for (const decl of body.split(';')) {
      const at = decl.indexOf(':');
      if (at < 0) continue;
      const prop = decl.slice(0, at).trim();
      if (!PROPS.test(prop)) continue;
      if (ALLOWED.some((a) => (a.sel && a.sel.test(sel)) || (a.prop && a.prop.test(prop)))) continue;
      // A var()'s fallback is not what is drawn when the token is set.
      const value = decl.slice(at + 1).replace(/var\(\s*--[\w-]+\s*,[^()]*\)/g, '');
      const found = [
        ...[...value.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map((m) => {
          const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
          return { text: m[0], rgb: hex(h), alpha: 1 };
        }),
        ...[...value.matchAll(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)\s*(?:[,/]\s*([\d.]+))?\s*\)/g)].map((m) => ({
          text: m[0], rgb: [+m[1], +m[2], +m[3]], alpha: m[4] === undefined ? 1 : +m[4],
        })),
        ...(/(^|[^\w-])white([^\w-]|$)/.test(value) ? [{ text: 'white', rgb: [255, 255, 255], alpha: 1 }] : []),
      ];
      for (const c of found) {
        // Relative luminance 0.80 is about Lc 92 on #0b0b0c: the ceiling, and a little room.
        if (c.alpha >= 0.9 && relLum(c.rgb) >= 0.8) offenders.push(`${sel.slice(0, 80)} { ${prop}: ${c.text} }`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'name a --dark-* token (THE DARK INK CEILING) rather than a literal');
});

test('the Tailwind utilities at the top of the ramp are held to the ceiling, below their own hover variants', () => {
  const remap = /html\.dark:where\(:not\(\[data-contrast="more"\]\)\) :is\(\.dark\\:text-white, \.dark\\:text-zinc-50, \.dark\\:text-zinc-100\) \{ color: var\(--dark-ink\); \}/;
  assert.match(CSS, remap, 'zinc-100, zinc-50 and white text draw as --dark-ink in the dark');
  assert.match(CSS, /html\.dark:where\(:not\(\[data-contrast="more"\]\)\) \.dark\\:bg-zinc-100 \{ background-color: var\(--dark-fill\); \}/);
  // The Apple button's white fill is its maker's rule: only a white fill over zinc-900 words is remapped.
  assert.match(CSS, /\.dark\\:bg-white:where\(\.dark\\:text-zinc-900\) \{ background-color: var\(--dark-fill\); \}/);
  assert.doesNotMatch(CSS, /\.dark\\:bg-white \{ background-color: var\(--dark-fill\)/);
});

test('in the dark only a decision is a filled tag: any other ask is the ask tint', () => {
  const tag = read('frontend/@/components/ui/state-tag.tsx');
  assert.match(tag, /compoundVariants: \[\{ state: 'needs', ask: true, class: 'one-tag-ask' \}\]/);
  assert.match(CSS, /html:root \.one-tag\.one-tag-strong\.one-tag-ask \{ background: var\(--one-tag-ask-bg, var\(--one-tag-strong-bg\)\); color: var\(--one-tag-ask-ink, var\(--one-tag-strong-ink\)\); \}/,
    'the ask tag falls back to the strong pill, so light mode is unchanged');
  assert.match(CSS, /--one-tag-ask-bg: var\(--dark-ask-bg\);/, 'and is a tint in the dark');
  const lines = read('frontend/src/features/ai/lines.ts');
  const verbs = read('frontend/src/features/ai/verbs.ts');
  for (const id of ['messages:ai.pill.vote', 'messages:ai.pill.approve', 'messages:ai.pill.pick']) {
    assert.ok(verbs.includes(`'${id}'`), `${id} is a decision`);
  }
  assert.match(lines, /decision: DECISION_VERBS\.has\(verbOf\(row\.pill\)\)/);
  assert.match(read('frontend/src/features/ai/lists.tsx'), /<StateTag state="needs" ask=\{!end\.decision\} data-ai-row-end="act">/);
});
