'use strict';

// ONE ROW PICTURE PER CHANGE (services/shots-row-picture.js): the crop a
// change's row picture shows, which after screen and frame it is cut from,
// the copy itself, and the two lists that read it (the Workshop's rows,
// AppView._briefPicture, and the Homeroom bot tab, services/ai-work.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const row = require('../src/services/shots-row-picture');
const view = require('../src/services/shots-view');
globalThis.PlatformI18n = require('./lib/platform-i18n').englishPlatformI18n();
const AppView = require('../public/js/app-view.js');

const DESKTOP = { width: 1280, height: 800 };
const ratio = (r) => r.w / r.h;
const inside = (r, screen) => r.x >= 0 && r.y >= 0 && r.x + r.w <= screen.width && r.y + r.h <= screen.height;
const holds = (r, [x, y, w, h]) => r.x <= x && r.y <= y && r.x + r.w >= x + w && r.y + r.h >= y + h;

test('a small element is padded to at least 200 x 125, in the row\'s shape, never swapped for the screen', () => {
  const pencil = [452, 150, 38, 38];
  const r = row.rowCrop(pencil, DESKTOP);
  assert.equal(r.whole, false);
  assert.deepEqual([r.w, r.h], [200, 125]);
  assert.ok(holds(r, pencil), 'the element is in it');
  // Centred on the element.
  assert.ok(Math.abs(r.x + r.w / 2 - (452 + 19)) <= 1);
  assert.ok(Math.abs(r.y + r.h / 2 - (150 + 19)) <= 1);
});

test('a larger element is padded by 30% of its size a side, then widened to 1.6:1', () => {
  const chips = [296, 96, 260, 28];
  const r = row.rowCrop(chips, DESKTOP);
  // 260 + 2 x 78 = 416 wide; 28 + 2 x 16 = 60, raised to 125, then 416 / 1.6.
  assert.deepEqual([r.w, r.h], [416, 260]);
  assert.ok(holds(r, chips));
  assert.ok(inside(r, DESKTOP));
});

test('a tall element is shown from its top, at its padded width, not widened to hold all of it', () => {
  // #7335: the bot tab's cards column on a 1280 x 900 screen. Padded it is
  // 512 x 907; widened to 1.6:1 that was the whole screen.
  const column = [260, 200, 320, 567];
  const screen = { width: 1280, height: 900 };
  const c = row.rowCrop(column, screen);
  // 320 + 2 x 96 = 512 wide, 512 / 1.6 = 320 tall, 96 above the element as
  // beside it, centred on it across.
  assert.deepEqual(c, { x: 164, y: 104, w: 512, h: 320, whole: false });
  assert.ok(inside(c, screen));
  // A thin tall element: the least box, its top up close.
  const thin = row.rowCrop([600, 300, 40, 200], DESKTOP);
  assert.deepEqual(thin, { x: 520, y: 284, w: 200, h: 125, whole: false });
  // One at the screen's bottom is clamped inside it.
  const low = row.rowCrop([600, 700, 40, 100], DESKTOP);
  assert.ok(inside(low, DESKTOP));
  assert.deepEqual([low.y + low.h, low.w, low.h], [800, 200, 125]);
  // Over half the screen but tall: still its top, not the whole screen.
  const big = row.rowCrop([200, 50, 500, 750], DESKTOP);
  assert.deepEqual(big, { x: 50, y: 0, w: 800, h: 500, whole: false });
});

test('the crop stays inside the screen at its edges and on a screen too small for it', () => {
  const corner = row.rowCrop([1260, 790, 20, 10], DESKTOP);
  assert.ok(inside(corner, DESKTOP));
  assert.deepEqual([corner.x + corner.w, corner.y + corner.h], [1280, 800]);
  const top = row.rowCrop([0, 0, 30, 30], DESKTOP);
  assert.deepEqual([top.x, top.y], [0, 0]);
  const small = { width: 150, height: 100 };
  const s = row.rowCrop([10, 10, 20, 20], small);
  assert.ok(inside(s, small));
  assert.ok(Math.abs(ratio(s) - 1.6) < 0.02);
  // A frame that runs off the screen counts only for its part on it.
  const off = row.rowCrop([1200, 100, 400, 30], DESKTOP);
  assert.ok(inside(off, DESKTOP));
  assert.equal(off.whole, false);
});

test('a wide frame over half the screen, one over 80% of it both ways, or none, is the whole screen cover-cropped to 1.6:1', () => {
  assert.deepEqual(row.rowCrop([0, 0, 1280, 500], DESKTOP), { x: 0, y: 0, w: 1280, h: 800, whole: true });
  assert.deepEqual(row.rowCrop([40, 40, 1100, 700], DESKTOP), { x: 0, y: 0, w: 1280, h: 800, whole: true });
  assert.equal(row.rowCrop([0, 100, 390, 700], { width: 390, height: 844 }).whole, true, 'a phone page\'s whole column');
  assert.deepEqual(row.rowCrop(null, DESKTOP), { x: 0, y: 0, w: 1280, h: 800, whole: true });
  // A phone screen: its middle band, as object-fit: cover drew it.
  assert.deepEqual(row.rowCrop(null, { width: 390, height: 844 }), { x: 0, y: 300, w: 390, h: 244, whole: true });
  assert.deepEqual(row.rowCrop({ x: 1, y: 1, w: 0, h: 4 }, DESKTOP).whole, true, 'an empty frame is no frame');
  assert.equal(row.rowCrop([1, 1, 2, 2], { width: 0, height: 0 }), null);
});

test('the picture comes from the first declared change\'s after screen and its OWN frame, never the areas that differ', () => {
  const art = (story, side, variant, theme = 'light', extra = {}) => ({
    id: `${story}-${side}-${variant}-${theme}`, story_id: story, viewport: 'desktop', side, variant, media: 'png', theme,
    width: 1280, height: 800, ...extra,
  });
  const stories = [
    { id: 'blocked', viewports: [{ name: 'desktop', width: 1280, height: 800 }] },
    { id: 'pencil', viewports: [{ name: 'desktop', width: 1280, height: 800 }, { name: 'phone', width: 390, height: 844 }] },
  ];
  const artifacts = [
    art('pencil', 'base', 'context'), art('pencil', 'head', 'context'), art('pencil', 'head', 'context', 'dark'),
    art('pencil', 'head', 'focus', 'light', { focus_rect: { x: 10, y: 10, w: 38, h: 38 } }),
  ];
  const screens = [{
    viewport: 'desktop', width: 1280, widthAfter: 1280,
    // An area that differs which the change did not make, first.
    regions: [{ story: null, a: [320, 720, 260, 16] }, { story: 'pencil', a: [452, 150, 38, 38] }],
    frames: [{ story: 'pencil', b: null, a: [452, 150, 38, 38] }],
  }];
  const picked = row.choose({ stories, artifacts, screens });
  assert.equal(picked.light.id, 'pencil-head-context-light', 'the first change with an after screen leads');
  assert.equal(picked.dark.id, 'pencil-head-context-dark');
  assert.deepEqual(picked.frame, [452, 150, 38, 38], 'its frame, not a region');
  // With no comparison frame, its element shot's recorded place.
  const fallback = row.choose({ stories, artifacts, screens: [] });
  assert.deepEqual(fallback.frame, [10, 10, 38, 38]);
  assert.equal(fallback.dark.id, 'pencil-head-context-dark');
  assert.equal(row.choose({ stories, artifacts: [], screens }), null);
});

test('the copy is cut from the dense still, 192 x 120, around the element', async () => {
  const sharp = require('sharp');
  // A 1280 x 800 CSS screen at 3x, grey, with a blue 38 px square.
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800">'
    + '<rect width="1280" height="800" fill="#fafaf9"/><rect x="452" y="150" width="38" height="38" fill="#2563eb"/></svg>');
  const png = await sharp(svg, { density: 216 }).flatten().png().toBuffer();
  const copy = await row.cutRow(png, { frame: [452, 150, 38, 38], frameWidth: 1280, cssWidth: 1280 });
  assert.deepEqual([copy.width, copy.height], [192, 120]);
  assert.equal(copy.contentType, 'image/webp');
  assert.deepEqual(copy.rect, { x: 371, y: 107, w: 200, h: 125 });
  const { data, info } = await sharp(copy.data).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  const [r, g, b] = at(96, 60);
  assert.ok(b > 180 && r < 90 && g < 140, `the element is in the middle (${[r, g, b]})`);
  const [er, eg, eb] = at(4, 4);
  assert.ok(er > 230 && eg > 230 && eb > 230, 'and its neighbours around it');
});

test('the shots view lists the row copy beside the still, never among the sizes a srcset picks', () => {
  const id = 'a'.repeat(32);
  const shot = {
    id, storyId: 'pencil', viewport: 'desktop', side: 'head', variant: 'context', media: 'png', theme: 'light',
    contentType: 'image/png', width: 1280, height: 800, thumbWidth: 600, thumbHeight: 375,
    rowWidth: 192, rowHeight: 120, rowRect: { x: 371, y: 107, w: 200, h: 125 },
  };
  const artifacts = view.cleanArtifacts([shot], { slug: 'demo', sessionId: 7, verified: true });
  const [one] = artifacts;
  assert.equal(one.row.url, `/api/apps/demo/proposals/7/shots/${id}?size=row`);
  assert.deepEqual(one.row.rect, { x: 371, y: 107, w: 200, h: 125 });
  assert.ok(!one.sizes.some((size) => /size=row/.test(size.url)));
  assert.equal(AppView._shotSrcSet(one).includes('size=row'), false);
});

test('the Workshop\'s rows prefer the row copy, in both modes, and fall back to today\'s choice', () => {
  const url = (id, size) => `/api/apps/demo/proposals/7/shots/${id}${size ? `?size=${size}` : ''}`;
  const L = '1'.repeat(32);
  const D = '2'.repeat(32);
  const B = '3'.repeat(32);
  const still = (id, side, theme, rowCopy) => ({
    id, storyId: 'pencil', viewport: 'desktop', side, variant: 'context', media: 'png', theme,
    url: url(id), sizes: [{ size: 'thumb', url: url(id, 'thumb'), width: 600, height: 375 }],
    row: rowCopy ? { url: url(id, 'row'), width: 192, height: 120 } : null,
  });
  const shots = (rows, dark = true) => ({
    state: 'verified', claims: [{ id: 'pencil', viewports: ['desktop'] }], screens: [],
    artifacts: [still(B, 'base', 'light', false), still(L, 'head', 'light', rows), ...(dark ? [still(D, 'head', 'dark', rows)] : [])],
  });
  // 1 Dec 2026: the pair { light, dark }, whatever the page's mode now: the
  // one row both lists draw picks between them live (task-model.ts pictureFor).
  assert.deepEqual({ ...AppView._briefPicture('session', { shots: shots(true) }) }, { light: url(L, 'row'), dark: url(D, 'row') });
  // Without a row copy: today's pick, the after still's small copy, in each mode.
  assert.deepEqual({ ...AppView._briefPicture('session', { shots: shots(false) }) }, { light: url(L, 'thumb'), dark: url(D, 'thumb') });
  assert.deepEqual({ ...AppView._briefPicture('session', { shots: shots(true, false) }) }, { light: url(L, 'row'), dark: null }, 'no dark copy: light in both');
  assert.equal(AppView._rowPictures({ ...shots(true), state: 'pending' }), null);
});

test('the Homeroom bot tab reads the same row copy, else the small copy, light and dark', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/ai-work.js'), 'utf8');
  assert.match(source, /ORDER BY \(a\.row_width IS NOT NULL\) DESC, a\.story_id, a\.viewport/);
  assert.match(source, /\?size=\$\{rowCopy === true \? 'row' : 'thumb'\}/);
  assert.match(source, /light: shot\(pick\.light, pick\.lightRow\)/);
  assert.match(source, /shot\(pick\.dark, pick\.darkRow\)/);
});

test('the shots route serves ?size=row like ?size=thumb', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/shots.js'), 'utf8');
  assert.match(source, /\['thumb', 'screen', 'row'\]\.includes\(req\.query\.size\)/);
  assert.match(source, /a\.row_sha256, a\.row_object_key, a\.row_bytes, a\.row_content_type/);
});
