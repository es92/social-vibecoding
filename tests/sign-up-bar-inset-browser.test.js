'use strict';

// THE SIGN-UP BAR AND WHAT AN APP KEEPS AT THE BOTTOM OF THE SCREEN.
//
// At an app's own address, somebody who is not signed in sees a bar at the
// bottom left: "You're looking around. Make an account to join in." It lay
// over whatever the app had there (on three templates' welcome pages, the
// link "See an example" at 390x844 and at 360x640), and nothing told the app.
// While it shows, the space it takes is now part of --un-safe-inset-bottom,
// the value apps already keep their bottom bars clear of the home indicator
// with (public/usernode-bridge/v1/bridge.js, the safe-area and guest blocks).
//
// The served bridge runs here in Chromium, on a page with one bar that reads
// the variable the way the conventions say and one that never reads it, with
// a phone's insets set over the DevTools protocol:
//   * the bar's words and the app's button do not meet, in each of the three
//     wordings, on phones and on a computer;
//   * the value is the bar's real space plus the device's own inset, the
//     numbers and the event say the same, and closing the bar unsets it;
//   * it follows rotation, larger text and a page that removes the bar;
//   * nothing on the page moves when the bar is drawn;
//   * nothing at all happens to somebody signed in, in a frame, or in an
//     embed.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/sign-up-bar-inset-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const BRIDGE = fs.readFileSync(path.join(__dirname, '..', 'public/usernode-bridge/v1/bridge.js'), 'utf8');

const HEAD = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>window.said = []; window.addEventListener('usernode:safe-area-changed', (e) => window.said.push(e.detail));</script>
<script src="/bridge.js"></script>
<style>
  body { margin: 0; font: 16px/20px sans-serif; }
  nav { position: fixed; left: 0; right: 0; bottom: 0; padding-bottom: var(--un-safe-inset-bottom, env(safe-area-inset-bottom, 0px)); }
  nav a { display: block; height: 44px; }
  aside { position: fixed; right: 0; bottom: 0; width: 20px; height: 20px; }
</style></head>
<body><nav><a href="#x">See an example</a></nav><aside></aside>
<script>window.early = getComputedStyle(document.querySelector('nav')).paddingBottom;</script>
`;

let browser; let server; let base; let skip = null;
test.before(async () => {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { skip = 'Playwright is not installed'; return; }
  try { browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); } catch (err) {
    skip = `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}`;
    return;
  }
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/bridge.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(BRIDGE); return; }
    if (url.pathname === '/' || url.pathname === '/frame') {
      res.setHeader('Content-Type', 'text/html');
      if (url.pathname === '/frame') { res.end(`<!doctype html><iframe id="f" src="/?${url.searchParams.get('q') || ''}" style="width:390px;height:700px"></iframe>`); return; }
      // The rest of the page arrives after the browser has painted: the bar
      // is drawn only once the whole document has been read.
      res.write(HEAD);
      setTimeout(() => res.end('<p>The end</p></body></html>'), url.searchParams.has('slow') ? 400 : 0);
      return;
    }
    res.statusCode = 404; res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); });
});

const PHONE = { top: 47, right: 0, bottom: 34, left: 0 };
const FLAT = { top: 0, right: 0, bottom: 0, left: 0 };

async function open(t, { kind = '1', viewport = { width: 390, height: 844 }, insets = FLAT, url = '/' } = {}) {
  const context = await browser.newContext({ viewport });
  t.after(() => context.close());
  if (kind) await context.addCookies([{ name: '__usernode_guest', value: kind, url: base }]);
  // The bar lives in a closed root; the test looks inside it.
  await context.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function open(init) { return attach.call(this, { ...init, mode: 'open' }); };
    // What the page did as it loaded, before anybody asks.
    window.shifts = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) window.shifts.push(e.value); }).observe({ type: 'layout-shift', buffered: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  const cdp = await context.newCDPSession(page);
  const setInsets = (to) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: to });
  await setInsets(insets);
  await page.goto(base + url);
  return { page, setInsets, errors };
}

const read = (page) => page.evaluate(() => {
  const host = document.getElementById('__un-guest');
  const strip = host && host.shadowRoot.querySelector('.strip');
  const box = strip && !strip.hidden ? strip.getBoundingClientRect() : null;
  return {
    words: box ? strip.querySelector('span').textContent : null,
    barTop: box ? box.top : null,
    barHeight: box ? box.height : null,
    window: innerHeight,
    button: document.querySelector('nav a').getBoundingClientRect().bottom,
    own: document.querySelector('aside').getBoundingClientRect().bottom,
    padding: getComputedStyle(document.querySelector('nav')).paddingBottom,
    value: document.documentElement.style.getPropertyValue('--un-safe-inset-bottom'),
    others: ['top', 'right', 'left'].map((e) => document.documentElement.style.getPropertyValue(`--un-safe-inset-${e}`)).join(''),
    numbers: { ...window.usernode.safeAreaInsets },
    early: window.early,
    said: window.said,
  };
});
const close = (page) => page.evaluate(() => document.getElementById('__un-guest').shadowRoot.querySelector('.strip button').click());

test('in each of its three wordings the bar leaves the app\'s button clear, on phones and on a computer', async (t) => {
  if (skip) { t.skip(skip); return; }
  const words = { 1: /Make an account to join in/, link: /A member can invite you/, look: /what a visitor sees/ };
  for (const kind of Object.keys(words)) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 1280, height: 800 }]) {
      const { page, errors } = await open(t, { kind, viewport });
      const m = await read(page);
      const at = `${kind} at ${viewport.width}x${viewport.height}`;
      assert.match(m.words, words[kind], at);
      assert.ok(m.button <= m.barTop, `${at}: the button ends at ${m.button}, the bar starts at ${m.barTop}`);
      assert.ok(m.barTop - m.button < 1, `${at}: and no more room is taken than the bar needs`);
      assert.equal(m.value, `${Math.ceil(m.window - m.barTop)}px`, `${at}: the value is the bar's real space`);
      assert.equal(m.own, m.window, `${at}: what never reads the variable stays where it is`);
      assert.equal(m.others, '', `${at}: the other three stay unset`);
      assert.deepEqual(errors, [], at);
    }
  }
});

test('the device\'s own inset stays in the value, and is all that is left once the bar is closed', async (t) => {
  if (skip) { t.skip(skip); return; }
  const { page } = await open(t, { insets: PHONE });
  const shown = await read(page);
  const room = Math.ceil(shown.window - shown.barTop);
  assert.equal(room, 34 + 12 + Math.ceil(shown.barHeight), 'the bar floats 12px over the home indicator\'s strip');
  assert.equal(shown.padding, `${room}px`);
  assert.deepEqual(shown.numbers, { ...PHONE, bottom: room }, 'the numbers: the device\'s own, with the bar in `bottom`');
  assert.deepEqual(shown.said, [shown.numbers], 'and the event, once');

  await close(page);
  const closed = await read(page);
  assert.equal(closed.words, null);
  assert.equal(closed.value, '', 'unset, not 0px');
  assert.equal(closed.padding, '34px', 'so env() answers again');
  assert.deepEqual(closed.numbers, PHONE);
  assert.deepEqual(closed.said, [shown.numbers, PHONE]);
});

test('it follows rotation, a changed inset and larger text, and a page that removes the bar', async (t) => {
  if (skip) { t.skip(skip); return; }
  const { page, setInsets, errors } = await open(t, { insets: PHONE });
  const settled = async (what, want) => {
    await page.waitForFunction((v) => document.documentElement.style.getPropertyValue('--un-safe-inset-bottom') === v, want, { timeout: 5000 })
      .catch(() => {});
    const m = await read(page);
    assert.equal(m.value, want, what);
    return m;
  };
  const before = await read(page);
  const held = { top: 0, right: 47, bottom: 21, left: 47 };
  await setInsets(held);
  await page.setViewportSize({ width: 844, height: 390 });
  const turned = await settled('held sideways', `${21 + 12 + Math.ceil(before.barHeight)}px`);
  assert.deepEqual(turned.numbers, { ...held, bottom: 21 + 12 + Math.ceil(before.barHeight) });
  assert.ok(turned.button <= turned.barTop);

  // A browser's own bar slides away: the inset changes, the window may not.
  await setInsets({ ...held, bottom: 0 });
  await settled('the inset alone', `${12 + Math.ceil(before.barHeight)}px`);

  await page.evaluate(() => { document.getElementById('__un-guest').shadowRoot.querySelector('.strip').style.fontSize = '30px'; });
  await page.waitForFunction((v) => document.documentElement.style.getPropertyValue('--un-safe-inset-bottom') !== v, `${12 + Math.ceil(before.barHeight)}px`, { timeout: 5000 });
  const large = await read(page);
  assert.ok(large.barHeight > before.barHeight + 10, 'the bar grew');
  assert.equal(large.value, `${Math.ceil(large.window - large.barTop)}px`, 'and so did its room');
  assert.ok(large.button <= large.barTop);

  await page.evaluate(() => document.getElementById('__un-guest').remove());
  await settled('an app that empties its page leaves no gap', '');
  assert.deepEqual(errors, []);
});

test('the room is there before the bar is, so nothing moves when it is drawn', async (t) => {
  if (skip) { t.skip(skip); return; }
  for (const insets of [FLAT, PHONE]) {
    const { page } = await open(t, { insets, url: '/?slow=1' });
    await page.waitForFunction(() => document.getElementById('__un-guest'));
    await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
    const m = await read(page);
    assert.equal(m.early, m.padding, 'the app\'s bar was given its place before the first paint');
    assert.deepEqual(await page.evaluate(() => window.shifts), [], 'and no layout shift was recorded');
  }
});

test('nothing changes for somebody signed in, inside Homeroom\'s frame or in an embed', async (t) => {
  if (skip) { t.skip(skip); return; }
  const signedIn = await read((await open(t, { kind: null, insets: PHONE })).page);
  assert.equal(signedIn.words, null);
  assert.equal(signedIn.value, '');
  assert.equal(signedIn.early, '34px');
  assert.equal(signedIn.padding, '34px');
  assert.deepEqual(signedIn.numbers, FLAT, 'the numbers are the shell\'s to give: zeros, as before');
  assert.deepEqual(signedIn.said, []);

  for (const q of ['', 'un-embed=1']) {
    const { page } = await open(t, { url: `/frame?q=${encodeURIComponent(q)}` });
    const frame = page.frames().find((f) => f !== page.mainFrame());
    await frame.waitForFunction(() => window.usernode && document.readyState === 'complete');
    const framed = await read(frame);
    assert.equal(framed.words, null, 'no bar in a frame');
    assert.equal(framed.value, '');
    assert.equal(framed.early, '0px');
    assert.deepEqual(framed.said, []);
  }
});
