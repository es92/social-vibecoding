'use strict';

// A change's before and after clips, laid out in a real browser
// (frontend/src/features/review-flow/shots-viewer.tsx ScreenClips,
// public/css/app.css .shots-clip-set / .shots-clips).
//
// PR 7707's card drew its clips inside the list of changes beside the
// screen tiles: a column a row of tiles and a number narrower than the card,
// where a pair stacked into ~300px slivers with blank card to their left.
// The viewer is bundled with the frontend's own esbuild, drawn with the
// app's stylesheet in a card as wide as a desktop side panel's and as a
// phone's, and measured:
//
//   - the clips follow the tiles at the card's full width, from its edge;
//   - a desktop-sized pair sits side by side, the same width each, starting
//     together, at a desktop card's width, and stacks on a 390px phone;
//   - a phone-sized pair is never wider than 15rem a clip, side by side;
//   - a lone after clip (a new app's first version) is not stretched past
//     36rem;
//   - no "Not in these screenshots" note is drawn, and no size is named by
//     its raw id ("desktop-medium").
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/shots-clips-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const VIEWER = path.join(FRONTEND, 'src/features/review-flow/shots-viewer.tsx');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));

function bundle() {
  const esbuild = require(require.resolve('esbuild', { paths: [FRONTEND] }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-clips-'));
  const entry = path.join(dir, 'entry.tsx');
  fs.writeFileSync(entry, `
    import { flushSync } from 'react-dom';
    import { createRoot } from 'react-dom/client';
    import { ShotsViewer } from ${JSON.stringify(VIEWER)};
    const root = createRoot(document.getElementById('card')!);
    (window as any).draw = (shots: unknown, width: number) => {
      document.getElementById('card')!.style.width = width + 'px';
      flushSync(() => { root.render(<></>); });
      flushSync(() => { root.render(<ShotsViewer source={{ shots, sessionId: 42 }} />); });
    };
  `);
  const result = esbuild.buildSync({
    entryPoints: [entry], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020',
    jsx: 'automatic', alias: { '@': path.join(FRONTEND, '@') }, nodePaths: [path.join(FRONTEND, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return result.outputFiles[0].text;
}

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { return { skip: 'Playwright is not installed' }; }
  try { return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) }; } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

// PR 7707's run: a motion change at two desktop sizes its author named
// desktop-medium and desktop, and one at mobile and tablet, each with a
// still and a clip of both sides at every size, and a note on what the
// stills leave out.
const seq = (n) => n.toString(16).padStart(32, '0');
const seqUrl = (n) => `/api/apps/demo/proposals/42/shots/${seq(n)}`;
function run({ claims: only = null, afterOnly = false } = {}) {
  const sizes = { 'desktop-medium': [900, 800], desktop: [1440, 900], mobile: [390, 844], tablet: [768, 900] };
  const claims = [
    { id: 'threads-reload', claim: 'Reloading All workshop threads draws its settled layout from the first frame.', persona: 'member',
      viewports: ['desktop-medium', 'desktop'], steps: ['Reload the page'], baseState: 'present', animation: 'motion' },
    { id: 'settings-reload', claim: 'Reloading Settings shows its back arrow from the first frame.', persona: 'member',
      viewports: ['mobile', 'tablet'], steps: ['Reload the page'], baseState: 'present', animation: 'motion' },
  ].filter((claim) => !only || only.includes(claim.id));
  let n = 0;
  const artifacts = [];
  for (const claim of claims) {
    for (const viewport of claim.viewports) {
      const [width, height] = sizes[viewport];
      for (const side of afterOnly ? ['head'] : ['base', 'head']) {
        n += 1;
        artifacts.push({ id: seq(n), storyId: claim.id, viewport, side, variant: 'context', media: 'png', url: seqUrl(n), width: width * 3, height: height * 3, density: 3 });
        n += 1;
        artifacts.push({ id: seq(n), storyId: claim.id, viewport, side, variant: 'animation', media: 'webm', url: seqUrl(n), width: null, height: null, density: 1 });
      }
    }
  }
  return {
    state: 'verified', required: true, claims, afterOnly,
    shotResults: claims.map((claim) => ({ id: claim.id, status: 'ready', reason: null,
      note: 'The change is about the first frames of a reload, so the settled stills look alike on both sides.' })),
    baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40), planHash: 'c'.repeat(64),
    artifacts,
  };
}

const PAGE = (code) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/app.css"></head>
  <body style="margin:0;padding:16px"><div id="card" style="box-sizing:border-box"></div><script>${code}</script></body></html>`;

// Where the screen's clips are, against the card's own edges.
function measure(page) {
  return page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
    const card = document.querySelector('section.shots-one');
    const set = card && card.querySelector(':scope > .shots-clip-set');
    const figures = set ? [...set.querySelectorAll('.shots-clip')].map(box) : [];
    return {
      card: card ? box(card) : null,
      set: set ? box(set) : null,
      tiles: card ? box(card.querySelector('.dev-thread-tiles')) : null,
      figures,
      captions: set ? [...set.querySelectorAll('.shots-clip-caption')].map((el) => el.textContent) : [],
      text: document.body.innerText,
    };
  });
}

test('a change\'s clips span its card: side by side on a desktop card, stacked on a phone, a phone\'s capped', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const code = bundle();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(PAGE(code)); return; }
    if (url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(APP_CSS); return; }
    // The stills and clips: nothing behind them here, as on a preview whose
    // shots were cleared. The boxes are laid out all the same.
    res.statusCode = 404; res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await browser.close(); await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  const open = async (viewport) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(base);
    return { context, page, errors };
  };
  const draw = async (page, shots, width) => {
    await page.evaluate(([value, w]) => window.draw(value, w), [shots, width]);
    await page.waitForFunction(() => !!document.querySelector('.shots-clip-set'));
    return measure(page);
  };
  const near = (a, b, slack = 1.5) => Math.abs(a - b) <= slack;

  // A desktop: the Workshop's side panel card (about 540px) and a wide one.
  const desktop = await open({ width: 1280, height: 900 });
  for (const width of [540, 900]) {
    const m = await draw(desktop.page, run(), width);
    assert.ok(m.tiles && m.figures.length === 2, `${width}: a before and an after clip`);
    assert.ok(m.set.top >= m.tiles.bottom, `${width}: under the tiles`);
    assert.ok(near(m.set.left, m.card.left) && near(m.set.right, m.card.right), `${width}: from the card's edge to its edge`);
    const [before, after] = m.figures;
    // The set's 2px inset is the list's and the tiles' own (.dev-thread-tiles).
    assert.ok(near(before.left, m.card.left + 2), `${width}: the before clip starts at the card's edge, not past a row of tiles`);
    assert.ok(near(after.right, Math.min(m.card.right - 2, before.left + 2 * 576 + 12)), `${width}: the pair reaches the card's other edge`);
    assert.ok(near(before.top, after.top) && after.left > before.right, `${width}: side by side, starting together`);
    assert.ok(near(before.width, after.width), `${width}: the same width each`);
    assert.ok(before.width >= Math.min(576, (m.set.width - 4 - 12) / 2) - 1.5, `${width}: half the card each (${before.width}px)`);
    assert.ok(before.width <= 576.5, `${width}: never past 36rem`);
    assert.deepEqual(m.captions, ['Before clip · small desktop', 'After clip · small desktop']);
    assert.doesNotMatch(m.text, /Not in these screenshots|first frames of a reload|desktop-medium/);
  }
  // A phone's clips: no wider than 15rem each, side by side.
  const tall = await draw(desktop.page, run({ claims: ['settings-reload'] }), 540);
  assert.equal(tall.figures.length, 2);
  assert.ok(tall.figures.every((f) => f.width <= 240.5), `a phone's clip is capped (${tall.figures.map((f) => f.width)})`);
  assert.ok(near(tall.figures[0].top, tall.figures[1].top), 'side by side');
  assert.deepEqual(tall.captions, ['Before clip · phone', 'After clip · phone']);
  // A new app's first version: its after clip alone, not stretched across a wide card.
  const lone = await draw(desktop.page, run({ claims: ['threads-reload'], afterOnly: true }), 900);
  assert.equal(lone.figures.length, 1);
  assert.ok(lone.figures[0].width <= 576.5 && lone.figures[0].width >= 500, `a lone clip keeps a readable width (${lone.figures[0].width})`);
  assert.deepEqual(desktop.errors, []);
  await desktop.context.close();

  // A phone: the card is the screen less its margins.
  const phone = await open({ width: 390, height: 844 });
  const m = await draw(phone.page, run(), 358);
  const [before, after] = m.figures;
  assert.ok(near(before.left, m.card.left + 2) && near(before.width, m.card.width - 4), 'the before clip takes the card\'s width');
  assert.ok(after.top >= before.bottom, 'stacked: two desktop clips do not fit side by side on a phone');
  assert.ok(near(after.width, before.width));
  const phoneTall = await draw(phone.page, run({ claims: ['settings-reload'] }), 358);
  assert.ok(near(phoneTall.figures[0].top, phoneTall.figures[1].top), 'a phone\'s own clips still fit side by side');
  assert.ok(phoneTall.figures.every((f) => f.width <= 240.5));
  assert.deepEqual(phone.errors, []);
  await phone.context.close();
});
