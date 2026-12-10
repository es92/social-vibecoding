'use strict';

// THE SIDEBAR'S FOOT STAYS ON SCREEN AT A SHORT HEIGHT (10 Dec 2026).
//
// The owner, on an iPhone Duo held sideways (about 890 x 630, the sidebar
// folded to its strip) with an app open: "The recents list is too long, so I
// can't see my profile / settings? And, I should be able to scroll recents?"
// The whole sidebar was one scroller, so You and Settings were laid out under
// the window's edge, and scrolling to them took Home, Communities and
// Messages away.
//
// Now the pinned and the recent communities are one scrolling middle
// (frontend/src/features/nav/rail-scroll.tsx, `.platform-rail-scroll` in
// public/css/app.css) between the top three and the foot. This lays the
// sidebar's real markup (PlatformTabs and RailCommunities, rendered as the
// prerender renders them) out with the real app.css in Chromium, with five
// pinned communities and six recent rows, at the owner's size and at other
// short windows, folded and open, and checks:
//
//   - You and Settings are inside the window, and the sidebar itself does not
//     overflow: the middle took the cut;
//   - the middle scrolls, and scrolling it to its end moves neither the top
//     three nor the foot, and shows its last row above the foot;
//   - in a tall window nothing scrolls and the foot is still at the bottom.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/desktop-sidebar-short-height-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { renderComponent } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { return { skip: 'Playwright is not installed' }; }
  try { return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) }; } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

/** The sidebar as the prerender draws it, then with its rows: five pinned, six recent. */
function sidebar() {
  const bar = renderComponent('frontend/src/features/nav/tab-bar.tsx', 'PlatformTabs', {});
  const rows = (slugs) => {
    const html = renderComponent('frontend/src/features/nav/rail-communities.tsx', 'RailCommunities', { shown: slugs });
    return html.slice(html.indexOf('<div class="platform-rail-row"'), html.lastIndexOf('</div>'));
  };
  const pinned = rows(['pin-one', 'pin-two', 'pin-three', 'pin-four', 'pin-five']);
  const recent = rows(['just-opened', 'recent-one', 'recent-two', 'recent-three', 'recent-four', 'recent-five']);
  const withPinned = bar.replace(
    /(<div id="platform-rail-pinned" class="platform-rail-pinned) hidden(" role="group" aria-labelledby="platform-rail-pinned-label"><div class="platform-rail-head">[\s\S]*?<\/div>)/,
    `$1$2${pinned}`,
  );
  assert.notEqual(withPinned, bar, 'the pinned section was found and filled');
  const filled = withPinned.replace(
    /(<div id="platform-rail-communities"[^>]*><div class="platform-rail-head">[\s\S]*?<\/a><\/div>)/,
    `$1${recent}`,
  );
  assert.notEqual(filled, withPinned, 'the recent section was found and filled');
  return filled;
}

const SHAPES = [
  // The owner's: an iPhone Duo held sideways, where the sidebar starts folded.
  { name: '890x630 folded', width: 890, height: 630, folded: true },
  { name: '1024x600 open', width: 1024, height: 600, folded: false },
  { name: '1024x600 folded', width: 1024, height: 600, folded: true },
  { name: '1280x560 open', width: 1280, height: 560, folded: false },
  { name: '1280x560 folded', width: 1280, height: 560, folded: true },
];

test('the sidebar\'s foot stays on screen at a short height, and its middle scrolls', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const nav = sidebar();
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/app.css') {
      res.setHeader('Content-Type', 'text/css');
      res.end(APP_CSS);
      return;
    }
    const folded = url === '/folded';
    res.setHeader('Content-Type', 'text/html');
    // `.hidden` is Tailwind's, which this page does not load.
    res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/app.css"><style>.hidden{display:none!important}</style></head>
      <body style="margin:0">${folded ? nav.replace('class="platform-tabs"', 'class="platform-tabs platform-tabs-folded"') : nav}</body></html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const measure = (page) => page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; };
    const bar = document.getElementById('platform-tabs');
    const middle = bar.querySelector('.platform-rail-scroll');
    const rows = middle.querySelectorAll('.platform-rail-community');
    return {
      vh: window.innerHeight,
      bar: { ...box(bar), scrollH: bar.scrollHeight, clientH: bar.clientHeight },
      middle: { ...box(middle), scrollH: middle.scrollHeight, clientH: middle.clientHeight, scrollTop: middle.scrollTop },
      home: box(document.getElementById('platform-tab-home')),
      messages: box(document.getElementById('platform-tab-messages')),
      me: box(document.getElementById('platform-tab-me')),
      settings: box(document.getElementById('platform-rail-settings')),
      rows: rows.length,
      last: box(rows[rows.length - 1]),
    };
  });

  try {
    for (const shape of SHAPES) {
      await t.test(shape.name, async () => {
        const context = await browser.newContext({ viewport: { width: shape.width, height: shape.height } });
        const page = await context.newPage();
        try {
          await page.goto(`${base}/${shape.folded ? 'folded' : 'open'}`);
          const at = await measure(page);
          assert.equal(at.rows, 11, 'five pinned and six recent rows');
          assert.ok(at.home.h > 0 && at.me.h > 0 && at.settings.h > 0, 'the top and the foot are drawn');
          // The foot is inside the window.
          assert.ok(at.me.bottom <= at.vh, `You ends at ${at.me.bottom}px, inside the ${at.vh}px window`);
          assert.ok(at.settings.bottom <= at.vh, `Settings ends at ${at.settings.bottom}px, inside the ${at.vh}px window`);
          // The sidebar itself does not overflow; its middle does, and scrolls.
          assert.ok(at.bar.scrollH <= at.bar.clientH, `the sidebar fits (${at.bar.scrollH} in ${at.bar.clientH})`);
          assert.ok(at.middle.scrollH > at.middle.clientH, `the middle has more than it shows (${at.middle.scrollH} in ${at.middle.clientH})`);
          assert.ok(at.middle.top >= at.messages.bottom, 'the middle starts under Messages');
          assert.ok(at.middle.bottom <= Math.min(at.me.top, at.settings.top), 'and ends above the foot');
          // Scrolled to its end: the top three and the foot stay where they were,
          // and the last row shows above the foot.
          await page.evaluate(() => {
            const m = document.querySelector('.platform-rail-scroll');
            m.scrollTop = m.scrollHeight;
          });
          const end = await measure(page);
          assert.ok(end.middle.scrollTop > 0, 'the middle scrolled');
          assert.deepEqual([end.home, end.messages, end.me, end.settings], [at.home, at.messages, at.me, at.settings],
            'scrolling the middle moves neither the top nor the foot');
          assert.ok(end.last.bottom <= end.middle.bottom + 1 && end.last.top >= end.middle.top,
            `the last row (${end.last.top}–${end.last.bottom}) is in view in the middle (${end.middle.top}–${end.middle.bottom})`);
        } finally {
          await context.close();
        }
      });
    }

    await t.test('a tall window: nothing scrolls, and the foot is at the bottom', async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
      const page = await context.newPage();
      try {
        await page.goto(`${base}/open`);
        const at = await measure(page);
        assert.ok(at.middle.scrollH <= at.middle.clientH + 1, 'the middle shows all it holds');
        assert.ok(at.bar.scrollH <= at.bar.clientH, 'the sidebar fits');
        assert.ok(at.vh - at.me.bottom < 40, `You is at the window's foot (${at.me.bottom}px of ${at.vh}px)`);
      } finally {
        await context.close();
      }
    });

    await t.test('the cut edge fades: data-more-above and data-more-below mask the middle', async () => {
      const context = await browser.newContext({ viewport: { width: 1024, height: 600 } });
      const page = await context.newPage();
      try {
        await page.goto(`${base}/open`);
        const masks = await page.evaluate(() => {
          const m = document.querySelector('.platform-rail-scroll');
          const read = () => getComputedStyle(m).maskImage || getComputedStyle(m).webkitMaskImage || 'none';
          const out = { none: read() };
          m.setAttribute('data-more-below', '');
          out.below = read();
          m.setAttribute('data-more-above', '');
          out.both = read();
          return out;
        });
        assert.equal(masks.none, 'none', 'no fade until there is more');
        assert.match(masks.below, /linear-gradient/, 'more below: the foot of the middle fades');
        assert.match(masks.both, /linear-gradient/, 'more both ways: both edges fade');
        assert.notEqual(masks.both, masks.below);
      } finally {
        await context.close();
      }
    });
  } finally {
    await browser.close();
    server.close();
  }
});
