'use strict';

// A community's colour (#852): frontend/src/lib/community-color.ts.
//
// The project page's header, its tabs and Open app wear it, always behind
// white text. dapp.json's `icon.color` decides it when set; otherwise it is
// read off the icon (the dominant hue, in OKLab), an emoji the same way, a
// colourless icon is graphite, and a project with no icon at all takes its
// name's swatch. Whatever the source, it is darkened until white passes 4.5:1.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const color = loadTsx('frontend/src/lib/community-color.ts');

const px = (rgb, n) => {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(rgb[0], rgb[1], rgb[2], 255);
  return out;
};

test('every colour it hands out carries white text at 4.5:1 or better', () => {
  const inputs = ['#ffffff', '#ffeb3b', '#8fd14f', '#6fb3a8', '#c0532f', '#37477b', '#000000', '#ff00ff', '#9ad0ff'];
  for (const hex of inputs) {
    const fit = color.fitForWhiteText(hex);
    assert.match(fit, /^#[0-9a-f]{6}$/, `${hex} fits to a hex colour`);
    assert.ok(color.contrastWithWhite(fit) >= 4.5, `${hex} → ${fit} is ${color.contrastWithWhite(fit).toFixed(2)}:1`);
  }
  // A colour that already carries white keeps its hue and stays close.
  assert.equal(color.fitForWhiteText('#37477b'), '#37477b', 'Homeroom\'s own colour is left as it is');
  assert.equal(color.fitForWhiteText('red'), null, 'anything that is not a hex colour is not a colour');
});

test('an icon lends its dominant hue; a black-and-white one lends none', () => {
  // Mostly green with a little red: green wins, fitted for white text.
  const green = color.deriveFromPixels([...px([46, 160, 67], 80), ...px([220, 40, 40], 10), ...px([255, 255, 255], 30)]);
  assert.ok(green, 'a coloured icon has a colour');
  const [r, g, b] = color.parseHex(green);
  assert.ok(g > r && g > b, `${green} is green`);
  assert.ok(color.contrastWithWhite(green) >= 4.5);
  // Black on white (Homeroom's own mark): no hue to lend.
  assert.equal(color.deriveFromPixels([...px([0, 0, 0], 60), ...px([250, 250, 245], 60)]), null);
  // Transparent pixels are not counted at all.
  assert.equal(color.deriveFromPixels([0, 200, 0, 0, 0, 200, 0, 0]), null);
});

test('with no icon, the name picks a swatch, the same one every time', () => {
  assert.equal(color.swatchFor('garden'), color.swatchFor('garden'));
  const now = color.communityColorNow({ key: 'garden' });
  assert.equal(now, color.fitForWhiteText(color.swatchFor('garden'), color.SOFT), 'fitted as a read colour (#3523)');
  // A set colour wins over everything else, icon or not.
  assert.equal(color.communityColorNow({ key: 'x', color: '#2e6660', iconEmoji: '🧩' }), '#2e6660');
});

test('#3523: a colour read off an icon or a name flavours the header; a colour a project sets keeps its own', () => {
  const lch = (hex) => {
    const [L, a, b] = color.rgbToLab(...color.parseHex(hex));
    return { L, C: Math.hypot(a, b) };
  };
  // Saturated icons, every hue round the wheel: dusky, never neon, and
  // still readable behind white.
  for (const rgb of [[229, 57, 53], [67, 160, 71], [253, 216, 53], [142, 36, 170], [0, 172, 193], [251, 140, 0], [30, 136, 229], [236, 64, 122]]) {
    const read = color.deriveFromPixels(px(rgb, 64));
    const { L, C } = lch(read);
    assert.ok(C <= color.SOFT.C + 0.005, `${read} (from ${rgb}) has chroma ${C.toFixed(3)}`);
    assert.ok(L <= color.SOFT.L + 0.005, `${read} (from ${rgb}) has lightness ${L.toFixed(3)}`);
    assert.ok(color.contrastWithWhite(read) >= 4.5);
  }
  // The same hue, only quieter: a red icon still reads red.
  const red = color.parseHex(color.deriveFromPixels(px([229, 57, 53], 64)));
  assert.ok(red[0] > red[1] && red[0] > red[2], 'the hue survives');
  // A name's swatch is a read colour too.
  assert.ok(lch(color.communityColorNow({ key: 'garden' })).C <= color.SOFT.C + 0.005);
  // A set colour is fitted only for white text: dapp.json's is the group's
  // choice (and Homeroom's own is left as it is, above).
  assert.equal(color.communityColorNow({ key: 'x', color: '#c0532f' }), color.fitForWhiteText('#c0532f', color.SET));
  assert.ok(lch(color.fitForWhiteText('#c0532f')).C > color.SOFT.C, 'the set fit is the looser one');
  // Readings are cached fitted, so the softer fit moved the cache on.
  assert.match(fs.readFileSync(path.join(ROOT, 'frontend/src/lib/community-color.ts'), 'utf8'), /const CACHE_PREFIX = 'communityColor:v2:';/);
});

test('dapp.json\'s icon.color reaches the page: manifest, column, list and app reads, store', () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  assert.match(read('src/db/schema.sql'), /ALTER TABLE apps ADD COLUMN IF NOT EXISTS icon_color VARCHAR\(7\);/);
  assert.match(read('src/services/app-access.js'), /'icon_image_id', 'icon_color',/, 'the client-facing column list carries it');
  assert.match(read('frontend/src/features/improve/improve-status.js'), /iconColor: appData\.icon_color \|\| null,/);
  assert.match(read('frontend/src/features/workshop/community-scope.ts'), /iconColor: r\.icon_color \|\| null,/);
  const dapp = JSON.parse(read('dapp.json'));
  assert.deepEqual(dapp.icon, { image: 'public/apple-touch-icon.png', color: '#37477b' },
    'Homeroom sets its own: its mark is black and white, so it has no hue to read');
});

test('the header wears the colour on every place of a project, the running app\'s too', () => {
  // #852 review took the colour off the running app; on 8 Dec 2026 the owner
  // asked for it back: opening the app keeps the bar the Hub wears.
  const { renderToHtml, createElement } = require('./lib/render-tsx');
  const fixed = (state) => ({ get: () => state, set() {}, subscribe: () => () => {} });
  const tintFor = (improve, screen) => {
    const mod = loadTsx('frontend/src/features/header/community-tint.ts', {
      stubs: {
        '../improve/improve-store.js': { improveStore: fixed(improve) },
        '../nav/nav-store.js': { navStore: fixed({ screen }) },
        '../../lib/community-color': { useResolvedCommunityColor: (src) => (src ? '#2e6660' : null) },
      },
    });
    const Probe = () => createElement('i', null, mod.useCommunityHeaderTint() || 'none');
    return renderToHtml(createElement(Probe, {})).replace(/<\/?i>/g, '');
  };
  const app = { slug: 'garden', iconUrl: null, iconEmoji: '🌱', iconColor: null };
  assert.equal(tintFor({ ...app, tab: 'dev' }, 'app-view'), '#2e6660', 'the project\'s pages: its colour');
  assert.equal(tintFor({ ...app, tab: 'app' }, 'app-view'), '#2e6660', 'the running app: the same colour');
  assert.equal(tintFor({ ...app, tab: 'dev' }, 'workshop-screen'), 'none', 'off the app view: nothing');
  assert.equal(tintFor({ slug: null, tab: 'app', iconUrl: null, iconEmoji: null, iconColor: null }, 'app-view'), 'none',
    'no target and nothing held yet: nothing');
});

test('from 768px the top bar wears the project\'s colour on every place, darkened in the dark (8 Dec 2026)', () => {
  const lab = (hex) => {
    const [L, a, b] = color.rgbToLab(...color.parseHex(hex));
    return { L, C: Math.hypot(a, b), h: Math.atan2(b, a) };
  };
  // The dark bar: the night-blue bar's depth, the project's own hue.
  for (const hex of ['#5a7d49', '#846a9e', '#837605', '#986d24', '#37477b', '#c0532f']) {
    const dark = color.darkBarColor(hex);
    const d = lab(dark); const o = lab(hex);
    assert.ok(d.L <= color.DARK_BAR.L + 0.005, `${hex} → ${dark} has lightness ${d.L.toFixed(3)}`);
    assert.ok(d.C <= color.DARK_BAR.C + 0.005, `${hex} → ${dark} has chroma ${d.C.toFixed(3)}`);
    const turn = Math.abs(Math.atan2(Math.sin(d.h - o.h), Math.cos(d.h - o.h)));
    assert.ok(turn < 0.15, `${hex} → ${dark} keeps its hue (turned ${turn.toFixed(3)} rad)`);
    // The dark's cream ink (#e5e4d5) reads on it with room to spare.
    const [r, g, b] = color.parseHex(dark);
    const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const Y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const cream = 0.2126 * lin(0xe5) + 0.7152 * lin(0xe4) + 0.0722 * lin(0xd5);
    assert.ok((cream + 0.05) / (Y + 0.05) >= 7, `cream ink on ${dark}`);
  }
  assert.equal(color.darkBarColor('nope'), null);
  // Every colour the bar can wear carries white words, so its ink is light.
  assert.equal(color.takesLightInk(color.fitForWhiteText('#ffee6f')), true);
  assert.equal(color.takesLightInk('#ffee6f'), false);

  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const tint = read('frontend/src/features/header/community-tint.ts');
  // The running app is a place of the project too: both bars' colours are
  // published on every place (8 Dec 2026: the phone's too).
  assert.match(tint, /const project = inView \? \(live \|\| \(slug \? knownBarColor\(slug\) : null\) \|\| held\.current\) : null;/);
  assert.match(tint, /const tint = inView \? \(live \|\| held\.current\) : null;/);
  assert.match(tint, /root\.setAttribute\('data-project-color', ''\);/);
  // A reload paints it before the first frame, from what the hook kept.
  assert.match(tint, /export const PROJECT_BAR_KEY = 'homeroom:project-bar:';/);
  assert.ok(read('frontend/src/head.html').includes("localStorage.getItem('homeroom:project-bar:' + decodeURIComponent(m[1]))"));

  const css = read('public/css/app.css');
  const scope = 'body:has(> #platform-tabs:not(.hidden):not(.platform-tabs-route-hidden)):not(:has(#admin-screen:not(.hidden))) #platform-header';
  // A running app's own tone (`data-app-tone`) never takes the bar back.
  assert.ok(css.includes(`html:root[data-project-color] ${scope} {\n    --h-bar-bg: var(--project-color);\n    --h-bar-ink: #fff;`));
  assert.ok(css.includes(`html:root.dark[data-project-color] ${scope} {\n    --h-bar-bg: var(--project-color-dark);\n    --h-bar-ink: var(--dark-cream-ink);`));
  assert.ok(!css.includes('[data-project-color]:not([data-app-tone])'), 'no project-colour rule gives way to the app\'s tone');
  assert.ok(css.includes(`html:root:is(:not([data-app-tone]), [data-project-color]) ${scope} {`), 'the H bar stays up in a running app with a tone');
});

test('the bar\'s logotype starts where the menu\'s words do, and the fold button sits over its glyphs (8 Dec 2026)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public/css/app.css'), 'utf8');
  const block = css.slice(css.indexOf('/* ── THE TOP BAR AND THE MENU, VERSION H'));
  const val = (name) => Number(block.match(new RegExp(`${name}: (\\d+)px;`))[1]);
  // The fold button's glyph is centred on 32px (10 + 12 + 20 / 2, the base
  // measures it is placed by, folded and open); H's rows centre theirs there.
  assert.equal(val('--h-menu-pad') + val('--h-menu-row-pad') + val('--h-menu-ic') / 2, 32);
  assert.match(block, /--h-brand-x: calc\(var\(--h-menu-pad\) \+ var\(--h-menu-row-pad\) \+ var\(--h-menu-ic\) \+ var\(--h-menu-gap\)\);/);
  // …after a system inset at the bar's start, as the menu's rows are (THE TOP BAR'S TWO ENDS, the opened iPhone Duo's tray).
  assert.match(block, /#platform-header \.admin-header-home \{[^}]*inset-inline-start: calc\(var\(--h-brand-x\) \+ var\(--platform-edge-inset-start, 0px\)\);[^}]*top: calc\(var\(--platform-safe-top, 0px\) \+ var\(--h-bar-h\) \/ 2\);/);
  assert.match(block, /--wip-nav-pad: var\(--h-menu-pad\);/);
  // The old bar's 0.75rem over its row is gone: one centre line for every control.
  assert.match(block, /padding-top: var\(--platform-safe-top, 0px\) !important;/);
});

test('a project wears one colour on every place, the running app\'s too, and only its own record decides it (8 Dec 2026)', () => {
  const fixed = (state) => ({ get: () => state, set() {}, subscribe: () => () => {} });
  const mod = loadTsx('frontend/src/features/header/community-tint.ts', {
    stubs: {
      '../improve/improve-store.js': { improveStore: fixed({}) },
      '../nav/nav-store.js': { navStore: fixed({ screen: null }) },
    },
  });
  // The Hub and the App tab, once the app's own record is in: the same source.
  const record = { slug: 'plant-pal', iconUrl: null, iconEmoji: '🪴', iconColor: '#a9cf97' };
  const hub = mod.barColorSource({ ...record, pending: false });
  const app = mod.barColorSource({ ...record, pending: false });
  assert.deepEqual(hub, app);
  assert.equal(color.communityColorNow(hub), color.communityColorNow(app));
  // The App tab's launch names it first from a cached record. One without the
  // colour dapp.json sets lends nothing: reading its emoji gave another colour.
  assert.equal(mod.barColorSource({ slug: 'plant-pal', iconEmoji: '🪴', pending: true }), null);
  assert.notEqual(color.communityColorNow({ key: 'plant-pal', iconEmoji: '🪴' }), color.communityColorNow(hub),
    'the colour read off the emoji is not the set one (why a pending record must not lend it)');
  // One that carries the set colour lends exactly the colour the record will.
  assert.equal(color.communityColorNow(mod.barColorSource({ slug: 'plant-pal', iconEmoji: '🪴', iconColor: '#a9cf97', pending: true })),
    color.communityColorNow(hub));

  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  // The launch's records carry the set colour, and say they are pending.
  assert.match(read('frontend/src/features/improve/improve-status.js'), /iconColor: record\.icon_color \|\| null,[\s\S]{0,200}pending: true,/);
  assert.match(read('frontend/src/features/improve/improve-controller.js'), /pending: !!target\.pending,/);
  assert.match(read('public/js/app.js'), /icon_color: known\.iconColor \|\| null,/);
  assert.match(read('frontend/src/features/nav/app-names.ts'), /iconColor: community\.iconColor \|\| null,/);
  // Kept for the next reload only from the app's own record.
  assert.match(read('frontend/src/features/header/community-tint.ts'), /if \(live && slug && !pending\) keepBarColor\(slug, live, dark, ink\);/);
  // Words on a project's bar are full white: the colour is fitted for white at 4.6:1.
  const css = read('public/css/app.css');
  assert.match(css, /--h-bar-bg: var\(--project-color\);\n    --h-bar-ink: #fff;\n[^}]*--h-bar-ink-2: #fff;\n    --h-bar-ink-3: #fff;/);
});
