'use strict';

// ONE-LINE LABELS IN THE APP'S COMMENT PICTURE (#7947), in Chromium.
//
// When a comment is pinned on an app, the bridge draws the app's frame with
// SnapDOM. SnapDOM writes each element's computed width onto its copy and
// keeps `white-space: normal`, so a shrink-to-fit button has no slack: text
// that measures a hair wider in the SVG wraps onto a second line and spills
// out of its box, while the page showed it on one line. Emoji in another
// colour face are a likely source of that extra width, so the routed
// `snapdom.js` here adds `word-spacing: 1.5px` to every copy through a test
// plugin ahead of the bridge's.
//
// The real snapshot block and SnapDOM run in an app frame; the platform
// frame asks for the picture and checks it:
//   - no label pixels appear in the gap below the 36px buttons, for the
//     three reported labels both as plain text and as spans;
//   - the wrapping paragraph still has several lines.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/app-picture-one-line-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PLATFORM = 'https://app.onhomeroom.com';
const APP = 'https://app.example';

const BRIDGE = fs.readFileSync(path.join(ROOT, 'public/usernode-bridge/v1/bridge.js'), 'utf8');
const SNAPDOM = fs.readFileSync(path.join(ROOT, 'public/usernode-bridge/v1/snapdom.js'), 'utf8');

// Wraps the pinned library so every copy is a little wider than the live
// page, the way emoji measure in the picture, and lets the bridge's own
// plugins run after it.
const SNAPDOM_ROUTED = `${SNAPDOM}
;(function () {
  var real = window.snapdom;
  window.snapdom = function (el, opts) {
    opts = opts || {};
    var plugins = (opts.plugins || []).slice();
    plugins.unshift({
      name: 'test-wide-word-spacing',
      afterClone: function (ctx) {
        var map = ctx && ctx.nodeMap;
        if (!map || typeof map.forEach !== 'function') return;
        map.forEach(function (a, b) {
          try {
            var live = a && a.nodeType === 1 && a.isConnected ? a : b && b.nodeType === 1 && b.isConnected ? b : null;
            var copy = live === b ? a : b;
            if (live && copy && copy.nodeType === 1 && !copy.isConnected && copy.style) {
              copy.style.setProperty('word-spacing', '1.5px', 'important');
            }
          } catch (_) { /* one odd element changes nothing */ }
        });
      },
    });
    var next = {};
    for (var k in opts) next[k] = opts[k];
    next.plugins = plugins;
    return real(el, next);
  };
})();`;

const APP_PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; padding: 0; background: #000; color: #fff; font: 15px/20px system-ui, sans-serif; }
.row { position: absolute; left: 20px; display: flex; gap: 8px; }
#plain { top: 20px; }
#spans { top: 90px; }
button { box-sizing: border-box; height: 36px; padding: 8px 12px; border: 0; border-radius: 12px;
  background: #28304f; color: #fff; font: 500 15px/20px system-ui, sans-serif;
  text-align: center; white-space: normal; overflow: visible; }
.e { margin-right: 4px; }
.para { position: absolute; left: 20px; top: 165px; width: 240px; margin: 0; }
</style></head><body>
<div class="row" id="plain">
<button>🍳 Cook Mode</button><button>🛒 Shopping checklist</button><button>🛒 Shopping list</button>
</div>
<div class="row" id="spans">
<button><span class="e">🍳</span> <span>Cook Mode</span></button><button><span class="e">🛒</span> <span>Shopping checklist</span></button><button><span class="e">🛒</span> <span>Shopping list</span></button>
</div>
<p class="para">A rich, savory chili built on toasted dried chiles and two kinds of beans. Best made a day ahead. Serve with warm tortillas and avocado.</p>
<script src="/usernode-bridge/v1/bridge.js"></script>
</body></html>`;

const PLATFORM_PAGE = `<!doctype html><html><body style="margin:0">
<iframe src="${APP}/" width="600" height="400" style="border:0"></iframe>
<script>
window.shoot = function () {
  var iframe = document.querySelector('iframe');
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('no snapshot reply')); }, 20000);
    function on(e) {
      if (e.origin !== ${JSON.stringify(APP)}) return;
      var d = e.data;
      if (!d || d.__usernode_snapshot !== 'picture' || d.id !== 't1') return;
      clearTimeout(timer);
      window.removeEventListener('message', on);
      if (d.error) { reject(new Error(d.error)); return; }
      createImageBitmap(d.blob).then(function (bmp) {
        var c = new OffscreenCanvas(bmp.width, bmp.height);
        var ctx = c.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        var img = ctx.getImageData(0, 0, bmp.width, bmp.height);
        var w = bmp.width, h = bmp.height, data = img.data;
        function ink(x0, y0, x1, y1) {
          var n = 0;
          for (var y = Math.max(0, y0); y < Math.min(h, y1); y++) {
            for (var x = Math.max(0, x0); x < Math.min(w, x1); x++) {
              var i = (y * w + x) * 4;
              if (data[i] + data[i + 1] + data[i + 2] > 90) n++;
            }
          }
          return n;
        }
        function rowsWithInk(y0, y1) {
          var rows = [];
          for (var y = Math.max(0, y0); y < Math.min(h, y1); y++) rows.push(ink(0, y, w, y + 1) > 0);
          return rows;
        }
        function bands(y0, y1) {
          var rows = rowsWithInk(y0, y1), count = 0, inBand = false;
          for (var i = 0; i < rows.length; i++) {
            if (rows[i] && !inBand) { count++; inBand = true; }
            else if (!rows[i]) inBand = false;
          }
          return count;
        }
        resolve({
          width: w, height: h,
          gapInk: ink(0, 58, w, 80) + ink(0, 128, w, 150),
          paragraphBands: bands(155, Math.min(h, 360)),
        });
      }, reject);
    }
    window.addEventListener('message', on);
    iframe.contentWindow.postMessage({ __usernode_snapshot: 'render', id: 't1', scale: 1 }, ${JSON.stringify(APP)});
  });
};
</script></body></html>`;

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { return { skip: 'Playwright is not installed' }; }
  try {
    return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) };
  } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

test('one-line button labels stay on one line in the app\'s picture, and wrapping stays wrapped', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 800, height: 600 }, ignoreHTTPSErrors: true, serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    const headers = { 'content-type': 'text/html; charset=utf-8' };
    if (url === `${PLATFORM}/frame`) {
      return route.fulfill({ status: 200, headers, body: PLATFORM_PAGE });
    }
    if (url === `${APP}/`) {
      return route.fulfill({ status: 200, headers, body: APP_PAGE });
    }
    if (url === `${APP}/usernode-bridge/v1/platform.json`) {
      return route.fulfill({
        status: 200, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform_origin: PLATFORM }),
      });
    }
    if (url === `${APP}/usernode-bridge/v1/bridge.js`) {
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/javascript' }, body: BRIDGE });
    }
    if (url === `${APP}/usernode-bridge/v1/snapdom.js`) {
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/javascript' }, body: SNAPDOM_ROUTED });
    }
    return route.abort();
  });
  await page.goto(`${PLATFORM}/frame`, { waitUntil: 'load' });
  const appFrame = page.frame({ url: `${APP}/` });
  assert.ok(appFrame, 'the app frame is mounted');
  await appFrame.waitForLoadState('load');
  const result = await page.evaluate(() => window.shoot());
  assert.equal(result.width, 600);
  assert.equal(result.gapInk, 0, 'no label pixels spill out below the 36px buttons');
  assert.ok(result.paragraphBands >= 3, `the paragraph still wraps several lines (${result.paragraphBands})`);
});
