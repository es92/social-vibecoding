'use strict';

// THE TOP BAR KEEPS ITS CONTROLS OUT OF THE SYSTEM'S INSET (10 Dec 2026).
//
// Opened and held sideways, the iPhone Duo draws its tray (the moon, the
// clock and the Wi-Fi ring) over the app's top corner and hands the page that
// corner as a one-sided safe-area inset. From 768px the shell keeps clear of
// a side inset (app.css THE NOTCH; THE SIDE STRIP for the Duo's wider
// column): the body pads it, and the header reaches under it so its blue
// spans the screen while its controls stop beside it. That was the header's
// `1rem + inset` padding, and it was undone twice by a later rule of greater
// weight that set the bar's end padding to a bare length:
//
//   * #7305 (request 7327), a phone: the 25 Nov review's 10px end inset;
//   * #7494 (Version H's blue top bar, 8 Dec 2026), from 768px:
//     `padding-inline-end: 24px`, and the bell and the Homeroom app chip went
//     back under the opened Duo's tray.
//
// Each time the guard was a test of one selector's text, which a new rule
// elsewhere passes. So this file checks the outcome:
//
//   1. Always, in the source: from 768px, a rule that sets the bar's end
//      padding names a system inset.
//   2. In a real browser: the shell's own header and menu markup
//      (public/index.html, which the test preflight builds) under the shipped
//      native.css and app.css, at the opened Duo's 890x630. For every bar
//      (Home, a project's page, a running app, an app's own tone, a community
//      tint, Messages, You, Communities, the admin console), the menu open
//      and folded, in English and in Arabic, with the inset on either side
//      and as the Duo's 84px column: the bar's ground still spans the
//      screen, no control on it stands in the inset, the menu's rows under it
//      keep clear too, and the fold button stays over their icon column.
//      The inset is reported through the native kit's own override
//      (`--un-safe-inset-*`), which every inset reader takes before env(),
//      as `?side-strip=` does; the column through the two facts
//      frontend/src/lib/side-strip.ts publishes. Skipped where Chromium
//      cannot launch.
//   3. In the source: a change's preview over the whole window pads the
//      tray (THE NOTCH) as #7410 made it pad the column.
//
// app.css: THE TOP BAR'S TWO ENDS, `--platform-edge-inset-start` / `-end`.
// scripts/layout-audit/profiles.mjs `duo-open-tray` is the same pose for
// `npm run audit:layout`.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP = read('public/css/app.css');
const NATIVE = read('public/usernode-native/v1/native.css');

// ── 1. The source ──────────────────────────────────────────────────────────

/** Every style rule in `css` with the at-rules it sits in, comments blanked. */
function styleRules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const out = [];
  const stack = [];
  const re = /([^{}]+)\{|\}/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0] === '}') { stack.pop(); continue; }
    const prelude = m[1].trim();
    if (prelude.startsWith('@')) { stack.push(prelude); continue; }
    const end = src.indexOf('}', re.lastIndex);
    const at = m.index;
    out.push({ selector: prelude.replace(/\s+/g, ' '), body: src.slice(re.lastIndex, end), at: stack.join(' '), get line() { return src.slice(0, at).split('\n').length; } });
    re.lastIndex = end + 1;
  }
  return out;
}

/** The selector list's parts, split on the commas outside parentheses. */
function parts(selector) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) { out.push(selector.slice(start, i).trim()); start = i + 1; }
  }
  out.push(selector.slice(start).trim());
  return out;
}

/** Whether the part's subject (its last compound) is the bar itself, not a pseudo-element or something in it. */
function subjectIsBar(part) {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) cut = i + 1;
  }
  const subject = part.slice(cut);
  return /#platform-header/.test(subject) && !subject.includes('::');
}

const INSET_TOKEN = /--platform-(edge-inset-(start|end)|notch-(left|right)|strip-w|corner-w|float-(left|right))/;
const END_PADDING = /^(padding|padding-inline|padding-inline-end|padding-right|padding-left)$/;

test('from 768px, every rule that sets the top bar\'s end padding names a system inset', () => {
  const offenders = [];
  let seen = 0;
  for (const rule of styleRules(APP)) {
    // A phone's own rules are another layout, with their own guards (tests/side-strip.test.js).
    if (/max-width/.test(rule.at)) continue;
    if (!parts(rule.selector).some(subjectIsBar)) continue;
    for (const decl of rule.body.split(';')) {
      const at = decl.indexOf(':');
      if (at < 0) continue;
      const prop = decl.slice(0, at).trim();
      if (!END_PADDING.test(prop)) continue;
      seen++;
      if (!INSET_TOKEN.test(decl)) offenders.push(`app.css:${rule.line} ${prop}:${decl.slice(at + 1).trim()}  (${rule.selector.slice(-90)})`);
    }
  }
  assert.ok(seen >= 4, `the notch's, the column's, version H's and the console's bars set it (found ${seen})`);
  assert.deepEqual(offenders, [], 'a bare length here puts the bell and the app chip back under the opened Duo\'s tray: add `--platform-edge-inset-end` (THE TOP BAR\'S TWO ENDS)');
});

test('the bar\'s two ends are the side insets the body pads, in reading order', () => {
  assert.match(APP, /\nbody \{\n  --platform-edge-inset-start: var\(--platform-float-left, 0px\);\n  --platform-edge-inset-end: var\(--platform-float-right, 0px\);\n\}/);
  assert.match(APP, /\nhtml\[dir="rtl"\] body \{\n  --platform-edge-inset-start: var\(--platform-float-right, 0px\);\n  --platform-edge-inset-end: var\(--platform-float-left, 0px\);\n\}/);
  // Version H's bar (#7494), where the tray's regression was.
  assert.match(APP, /padding-inline-start: calc\(var\(--wip-nav-w\) \+ 1rem \+ var\(--platform-edge-inset-start, 0px\)\);\n    padding-inline-end: calc\(24px \+ var\(--platform-edge-inset-end, 0px\)\);/);
});

test('a change\'s preview over the whole window pads the tray as it pads the Duo\'s column', () => {
  // #7410 padded it by the column (84px and up); the opened Duo's narrower
  // tray is THE NOTCH from 768px, and its comment button stood under it.
  const at = APP.indexOf('html:not([data-side-strip]):not([data-side-corner]) #staging-overlay[data-placement="full"] {');
  assert.ok(at > 0);
  assert.equal(APP.lastIndexOf('@media (min-width: 768px) {', at), APP.lastIndexOf('@media', at), 'inside the wide layout, as THE NOTCH is');
  assert.match(APP.slice(at, APP.indexOf('}', at)), /padding-left: var\(--platform-notch-left\);\n    padding-right: var\(--platform-notch-right\);/);
  assert.match(APP, /html\[data-side-strip="right"\] #staging-overlay\[data-placement="full"\] \{\n  padding-right: var\(--platform-strip-w, 0px\);/);
});

// ── 2. In a browser ────────────────────────────────────────────────────────

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch {
    try { ({ chromium } = require('playwright-core')); } catch { return { skip: 'Playwright is not installed' }; }
  }
  try { return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) }; } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

/** The built document's <html> and <body> attributes and the body's markup, with no script and no stylesheet. */
function shellDocument() {
  const file = path.join(ROOT, 'public', 'index.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
  const body = html.match(/<body\b([^>]*)>([\s\S]*)<\/body>/i);
  if (!body) return null;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body${body[1]}>${body[2]}</body></html>`;
}

// The few Tailwind utilities that lay the bar and the menu out (the compiled
// sheet is an image-build output: AGENTS.md). Last, as tailwind.css is.
const LAYOUT_UTILITIES = `(() => {
  const rules = [];
  const rem = (n) => (Number(n) * 0.25) + 'rem';
  const add = (cls, body) => rules.push('.' + CSS.escape(cls) + '{' + body + '}');
  const seen = new Set();
  for (const el of document.querySelectorAll('#platform-header, #platform-header *, #platform-tabs, #platform-tabs *, body > *')) {
    for (const cls of el.classList) {
      if (seen.has(cls)) continue;
      seen.add(cls);
      let m;
      if (cls === 'hidden') add(cls, 'display:none');
      else if (cls === 'flex') add(cls, 'display:flex');
      else if (cls === 'inline-flex') add(cls, 'display:inline-flex');
      else if (cls === 'flex-col') add(cls, 'flex-direction:column');
      else if (cls === 'items-center') add(cls, 'align-items:center');
      else if (cls === 'justify-center') add(cls, 'justify-content:center');
      else if (cls === 'relative') add(cls, 'position:relative');
      else if (cls === 'absolute') add(cls, 'position:absolute');
      else if (cls === 'shrink-0') add(cls, 'flex-shrink:0');
      else if (cls === 'flex-1') add(cls, 'flex:1 1 0%');
      else if (cls === 'min-w-0') add(cls, 'min-width:0');
      else if (cls === 'ms-auto') add(cls, 'margin-inline-start:auto');
      else if (cls === 'truncate') add(cls, 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap');
      else if ((m = cls.match(/^(w|h)-([0-9.]+)$/))) add(cls, (m[1] === 'w' ? 'width:' : 'height:') + rem(m[2]));
      else if ((m = cls.match(/^(w|h|min-w)-\\[([0-9.]+(?:px|rem))\\]$/))) add(cls, ({ w: 'width', h: 'height', 'min-w': 'min-width' })[m[1]] + ':' + m[2]);
      else if ((m = cls.match(/^gap-([0-9.]+)$/))) add(cls, 'gap:' + rem(m[1]));
      else if ((m = cls.match(/^(px|pt|pb|pe|ps)-([0-9.]+)$/))) add(cls, ({ px: 'padding-inline', pt: 'padding-top', pb: 'padding-bottom', pe: 'padding-inline-end', ps: 'padding-inline-start' })[m[1]] + ':' + rem(m[2]));
    }
  }
  // Preflight's three rules that move a box: no body margin, border-box, and a border only where a class draws one.
  rules.unshift('*,::before,::after{box-sizing:border-box;border-width:0;border-style:solid}', 'html,body{margin:0}');
  const style = document.createElement('style');
  style.textContent = rules.join('\\n');
  document.head.appendChild(style);
  return rules.length;
})()`;

// One page's state: which screen shows, the bar's colour sources, the menu,
// the reading direction and what the device reports.
const SET_STATE = `(s) => {
  const html = document.documentElement;
  html.dir = s.dir;
  for (const a of ['data-project-color', 'data-app-tone', 'data-community-tint', 'data-side-strip']) html.removeAttribute(a);
  for (const p of ['--un-safe-inset-left', '--un-safe-inset-right', '--platform-strip-w', '--project-color', '--project-color-dark']) html.style.removeProperty(p);
  if (s.projectColor) { html.setAttribute('data-project-color', ''); html.style.setProperty('--project-color', '#5a6b2f'); html.style.setProperty('--project-color-dark', '#3b4720'); }
  if (s.appTone) html.setAttribute('data-app-tone', s.appTone);
  if (s.tint) html.setAttribute('data-community-tint', '');
  if (s.inset) html.style.setProperty('--un-safe-inset-' + s.inset.side, s.inset.px + 'px');
  if (s.strip) { html.setAttribute('data-side-strip', s.strip.side); html.style.setProperty('--platform-strip-w', s.strip.px + 'px'); }
  for (const id of ['home-screen', 'messages-screen', 'profile-screen', 'communities-screen', 'settings-screen', 'admin-screen', 'app-view']) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== s.screen);
  }
  const view = document.getElementById('app-view');
  if (view) view.setAttribute('data-app-surface', s.surface || 'platform');
  const tabs = document.getElementById('platform-tabs');
  tabs.classList.toggle('platform-tabs-folded', !!s.folded);
  tabs.classList.toggle('hidden', s.screen === 'admin-screen');
  return document.body.offsetWidth;
}`;

// What stands where, against the inset's zone on `side`, `px` wide and as
// tall as the opened Duo's tray (about 100px).
const MEASURE = `(z) => {
  const vw = innerWidth;
  const TRAY_H = 100;
  const shown = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const lo = z.side === 'right' ? vw - z.px : 0;
  const hi = z.side === 'right' ? vw : z.px;
  const inZone = (r) => r.right > lo + 0.5 && r.left < hi - 0.5 && r.top < TRAY_H;
  const label = (el, r) => (el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]) + ' ' + Math.round(r.left) + '..' + Math.round(r.right);
  const header = document.getElementById('platform-header');
  const hb = header.getBoundingClientRect();
  const things = [...header.querySelectorAll('a, button, #header-title')].filter(shown);
  const inTray = things.map((el) => [el, el.getBoundingClientRect()]).filter(([, r]) => inZone(r)).map(([el, r]) => label(el, r));
  const tabs = document.getElementById('platform-tabs');
  const glyphs = shown(tabs) ? [...tabs.querySelectorAll('.platform-tab')].filter(shown).map((t) => t.querySelector('svg')).filter(shown) : [];
  const rowsInTray = glyphs.map((g) => [g.closest('.platform-tab'), g.getBoundingClientRect()]).filter(([, r]) => inZone(r)).map(([el, r]) => label(el, r));
  const toggle = document.getElementById('sidebar-toggle');
  const centre = (r) => (r.left + r.right) / 2;
  const first = glyphs.slice().sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
  const cs = getComputedStyle(header);
  return {
    ground: [Math.round(hb.left), Math.round(hb.right)],
    inTray,
    rowsInTray,
    toggleOffColumn: shown(toggle) && first ? Math.abs(centre(toggle.getBoundingClientRect()) - centre(first.getBoundingClientRect())) : null,
    endInset: cs.getPropertyValue('--platform-edge-inset-end').trim(),
    startInset: cs.getPropertyValue('--platform-edge-inset-start').trim(),
  };
}`;

const BARS = [
  { name: 'Home', screen: 'home-screen' },
  { name: 'Messages', screen: 'messages-screen' },
  { name: 'You', screen: 'profile-screen' },
  { name: 'Communities', screen: 'communities-screen' },
  { name: 'a project\'s page', screen: 'app-view', projectColor: true },
  { name: 'a running app', screen: 'app-view', surface: 'app', projectColor: true, appTone: 'dark' },
  { name: 'an app\'s own tone', screen: 'app-view', surface: 'app', appTone: 'light' },
  { name: 'a community tint', screen: 'app-view', tint: true },
  { name: 'the admin console', screen: 'admin-screen', noMenu: true },
];

// The opened Duo's tray as the report measures it, turned both ways, and the
// column the simulator measured for the same pose.
const POSES = [
  { name: 'the tray on the right', inset: { side: 'right', px: 50 }, zone: { side: 'right', px: 50 } },
  { name: 'the tray on the left', inset: { side: 'left', px: 50 }, zone: { side: 'left', px: 50 } },
  { name: 'the Duo\'s column on the right', inset: { side: 'right', px: 84 }, strip: { side: 'right', px: 84 }, zone: { side: 'right', px: 84 } },
];

test('the top bar\'s controls stand beside the opened Duo\'s tray, on every bar, both ways round', async (t) => {
  const doc = shellDocument();
  if (!doc) { t.skip('public/index.html is not built (the test preflight builds it)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 890, height: 630 } });
  await page.route('**/*', (route) => route.abort());
  await page.setContent(doc);
  await page.addStyleTag({ content: NATIVE });
  await page.addStyleTag({ content: APP });
  assert.ok(await page.evaluate(LAYOUT_UTILITIES) > 10);
  const setState = (s) => page.evaluate(`(${SET_STATE})(${JSON.stringify(s)})`);
  const measure = (z) => page.evaluate(`(${MEASURE})(${JSON.stringify(z)})`);

  // Nothing is reported: the two ends are 0, so no bar moves.
  await setState({ screen: 'home-screen', dir: 'ltr' });
  const bare = await measure({ side: 'right', px: 0 });
  assert.equal(bare.endInset, '0px');
  assert.equal(bare.startInset, '0px');

  const problems = [];
  for (const pose of POSES) {
    for (const dir of ['ltr', 'rtl']) {
      for (const bar of BARS) {
        for (const folded of bar.noMenu ? [false] : [false, true]) {
          await setState({ ...bar, dir, folded, inset: pose.inset, strip: pose.strip });
          const m = await measure(pose.zone);
          const where = `${bar.name}, ${dir === 'rtl' ? 'Arabic' : 'English'}, ${pose.name}${bar.noMenu ? '' : folded ? ', menu folded' : ', menu open'}`;
          if (m.ground[0] > 0 || m.ground[1] < 890) problems.push(`${where}: the bar's ground is ${m.ground.join('..')}, not the screen's 0..890`);
          if (m.inTray.length) problems.push(`${where}: in the inset: ${m.inTray.join(', ')}`);
          if (m.rowsInTray.length) problems.push(`${where}: the menu's rows in the inset: ${m.rowsInTray.join(', ')}`);
          if (m.toggleOffColumn !== null && m.toggleOffColumn > 1) problems.push(`${where}: the fold button is ${m.toggleOffColumn.toFixed(1)}px off the rows' icon column`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});
