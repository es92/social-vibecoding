'use strict';

// test:changed: when frontend/src/features/review-flow (draws the placeholder and the vote's card)
// test:changed: when frontend/src/features/workshop/needs-shape.ts (which placeholder is drawn)

// NEEDS YOU WHILE IT LOADS (26 Dec 2026), in Chromium.
//
// A project's Needs you said "You're all caught up" for a moment before its
// votes: the feed had been read, and the page drew once before it used it.
// Needs you's own page had a title and nothing else until it was read.
// And two states said "caught up" for as long as the page stayed open while a
// vote waited: after a first read that failed, and after one that found
// nothing, whatever a later read found.
//
// These hold the page's reads, look at what stands in their place, let them
// go, and compare. A MutationObserver notes every time the empty page enters
// the document, so a single frame of it counts.
//
// The page is the shell as built, on the recorded answers of
// tests/lib/fixture-shell.js. Skipped (with the reason) where Chromium cannot
// launch or the shell has not been built (npm run ensure:shell).
//
// Run with: node --test tests/needs-you-loading-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { FIXTURE, launch, server, shellBuilt } = require('./lib/fixture-shell');
const { message } = require('./lib/platform-i18n');

// The fixture's project: its slug, and the name its answers give it.
const ALPHA = { slug: 'alpha', name: 'Homeroom', icon_url: null, icon_emoji: null };
const vote = (id) => ({
  kind: 'proposal', id, title: `Sample change ${id} with a title long enough that it takes two lines on a phone and beside a card`,
  summary: 'A made-up change, described in a sentence long enough to take the two lines its card has for it on any screen this opens.',
  author: 'sample', number: 500 + id, epoch: 1, at: null, yes: 1, no: 0, app: ALPHA,
});
const feed = (n) => ({ items: Array.from({ length: n }, (_, i) => vote(i + 1)), max: 60 });

// The project's own page as it is read before its Needs you: with a change up
// for your vote, or with none.
const PROMOTED = FIXTURE['/api/apps/SLUG/promoted?results=failing'];
const CHANGE = {
  ...FIXTURE['/api/apps/SLUG/proposals/9000043?results=failing'].proposal,
  check_state: 'passing', check_error_detail: null, staging_error: null, work: { stage: 'up_for_vote', why: null, reason: null, line: null, since: null },
};

const PROJECT = '/app/alpha/workshop?ws=needs';
const NEEDS = '/#needs';
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const COMPUTER = { viewport: { width: 1280, height: 800 } };

/** The boxes of the vote's card and its placeholder, which share their classes. */
function boxes() {
  const at = (sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map(Math.round).join(',');
  };
  const shown = '[data-workshop-pane="needs"], .rf-project';
  return {
    card: at(':is(.rf-page-wrap) > .rf-page'), top: at('.rf-top'), picture: at('.rf-picture'), vote: at('.rf-vrow'),
    beside: at('.rf-desc-wrap'), back: at('.rf-back'), bar: at('#back-btn'),
    placeholder: !!document.querySelector('.rf-loading'),
    loaded: !!document.querySelector('[data-rf-page]'),
    empty: at('[data-needs-empty]'), doors: at('.wip-caught-doors'), error: at('[data-needs-error]'),
    elements: document.querySelectorAll(`:is(${shown}) *`).length,
    words: document.querySelector(shown)?.innerText || '',
  };
}

test('Needs you holds its place while it loads, and says nothing waits only once a read has said so', { timeout: 170000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { srv, wss } = server(new Map(), [], []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  t.after(async () => { await browser.close(); wss.close(); srv.close(); });

  /**
   * Open `address` with its feed read answered by `answers` (a value, or a
   * status to fail with), held until `letGo()`. `kept` is what this device
   * remembers of the page.
   */
  async function open(address, context, answers, kept = null) {
    const ctx = await browser.newContext({ ...context, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    let letGo;
    let gate;
    const hold = () => { gate = new Promise((resolve) => { letGo = resolve; }); };
    hold();
    const reply = (key) => async (route) => {
      await gate;
      const a = answers[key];
      await route.fulfill(typeof a === 'number'
        ? { status: a, contentType: 'application/json', body: '{"error":"no"}' }
        : { contentType: 'application/json', body: JSON.stringify(a) }).catch(() => {});
    };
    await page.route('**/api/workshop/needs-feed**', reply('feed'));
    await page.route('**/api/apps/alpha/promoted**', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...PROMOTED, promoted: answers.feed.items?.length === 0 ? [] : [CHANGE] }),
    }));
    await page.addInitScript((shape) => {
      window.sawEmpty = 0;
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) {
          if (n.nodeType === 1 && (n.matches('[data-needs-empty]') || n.querySelector('[data-needs-empty]'))) window.sawEmpty += 1;
        }
      }).observe(document, { childList: true, subtree: true });
      if (shape) localStorage.setItem('usernode.needs-shape.v1', JSON.stringify(shape));
    }, kept);
    await page.goto(`${base}${address}`);
    await page.waitForSelector('.rf-loading', { state: 'attached', timeout: 10000 });
    await page.waitForTimeout(150);
    const read = () => page.evaluate(boxes);
    return {
      page, read, answers, hold,
      letGo: async (until) => { letGo(); await page.waitForSelector(until, { timeout: 15000 }); await page.waitForTimeout(150); return read(); },
      sawEmpty: () => page.evaluate(() => window.sawEmpty),
      close: () => ctx.close(),
    };
  }
  const viewer = async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(1) });
    await p.letGo('[data-rf-page]');
    const name = await p.page.evaluate(() => JSON.parse(localStorage.getItem('usernode.needs-shape.v1')).viewer);
    await p.close();
    return name;
  };

  for (const [name, context] of [['a phone', PHONE], ['a computer', COMPUTER]]) {
    await t.test(`${name}: a project's vote lands where its placeholder stood, and "caught up" is never drawn first`, async () => {
      const p = await open(PROJECT, context, { feed: feed(3) });
      try {
        const before = await p.read();
        assert.ok(before.card && before.picture && before.vote, 'the placeholder is the vote\'s card');
        assert.equal(!!before.beside, context === COMPUTER, 'with what it does in a second card on a computer');
        assert.match(before.words.trim(), /^(H\n)?Homeroom$/, 'it says the project, which is known, and nothing else');
        assert.ok(before.elements <= 40, `few elements: ${before.elements}`);
        const after = await p.letGo('[data-rf-page]');
        for (const part of ['card', 'top', 'picture', 'vote', 'back']) assert.equal(after[part], before[part], `the ${part} did not move`);
        assert.equal(after.placeholder, false);
        assert.equal(await p.sawEmpty(), 0, 'the empty page was never in the document');
      } finally { await p.close(); }
    });
  }

  await t.test('a project with nothing waiting says so after its read, not before', async () => {
    const p = await open(PROJECT, PHONE, { feed: feed(0) });
    try {
      const before = await p.read();
      assert.equal(before.empty, null);
      assert.ok(before.doors, 'its own page has nothing waiting, so the ways on stand under a grey card');
      assert.doesNotMatch(before.words, /caught up|Nothing is waiting/);
      const after = await p.letGo('[data-needs-empty]');
      assert.match(after.words, /You're all caught up/);
      assert.equal(after.doors, before.doors, 'and stay where they were');
      assert.equal(after.placeholder, false);
    } finally { await p.close(); }
  });

  await t.test('a first read that failed says so with a way to try again, and trying again opens on the votes', async () => {
    for (const address of [PROJECT, NEEDS]) {
      const p = await open(address, PHONE, { feed: 500 });
      try {
        const failed = await p.letGo('[data-needs-error]');
        assert.equal(failed.placeholder, false);
        // The project's page and Needs you read the same address, so neither
        // sends a person to the other.
        assert.equal(await p.page.locator('[data-needs-error]').innerText(), `${message('communities:reel.error')}\n\n${message('core:common.tryAgain')}`);
        assert.equal(message('communities:reel.error'), "Couldn't load what is waiting on you.");

        // Pressed while it still cannot be read: the placeholder while it
        // asks, and the same line again.
        const again = p.page.getByRole('alert').getByRole('button', { name: message('core:common.tryAgain') });
        p.hold();
        await again.click();
        await p.page.waitForSelector('.rf-loading', { state: 'attached' });
        assert.equal((await p.read()).error, null, 'the line goes while it is read again');
        assert.equal((await p.letGo('[data-needs-error]')).error, failed.error);

        // And once it can be: the votes, where the placeholder stood.
        p.answers.feed = feed(2);
        p.hold();
        await again.click();
        await p.page.waitForSelector('.rf-loading', { state: 'attached' });
        const asking = await p.read();
        const votes = await p.letGo('[data-rf-page]');
        if (asking.card) assert.equal(votes.card, asking.card, 'the card did not move');
        else assert.equal(address, NEEDS, 'a project draws the card it is reading');
        assert.equal(votes.error, null);
        assert.equal(await p.sawEmpty(), 0, 'it never said "caught up"');
      } finally { await p.close(); }
    }
  });

  await t.test('a first read that failed gives way to a later one nobody asked for', async () => {
    const p = await open(NEEDS, PHONE, { feed: 500 });
    try {
      await p.letGo('[data-needs-error]');
      p.answers.feed = feed(2);
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.waitForSelector('[data-rf-page]', { timeout: 10000 });
      assert.equal(await p.sawEmpty(), 0, 'it did not go from the error to "caught up"');
    } finally { await p.close(); }
  });

  await t.test('a page that found nothing opens on a vote a later read finds', async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(0) });
    try {
      await p.letGo('[data-needs-empty]');
      p.answers.feed = feed(1);
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.waitForSelector('[data-rf-page]', { timeout: 10000 });
      assert.equal((await p.read()).empty, null);
    } finally { await p.close(); }
  });

  await t.test('Needs you draws the shape this device saw last: a card, or the page that says nothing waits', async () => {
    const who = await viewer();
    let p = await open(NEEDS, PHONE, { feed: feed(2) }, { viewer: who, votes: true });
    try {
      const before = await p.read();
      assert.equal(before.bar, null, 'the card has the way back, so the bar has none');
      const after = await p.letGo('[data-rf-page]');
      for (const part of ['card', 'picture', 'vote', 'back', 'bar']) assert.equal(after[part], before[part], part);
    } finally { await p.close(); }
    p = await open(NEEDS, PHONE, { feed: feed(0) }, { viewer: who, votes: false });
    try {
      const before = await p.read();
      assert.ok(before.doors, 'the ways on are known, so they are there');
      assert.doesNotMatch(before.words, /caught up|Nothing is waiting/);
      const after = await p.letGo('[data-needs-empty]');
      assert.equal(after.doors, before.doors, 'and stay where they were');
    } finally { await p.close(); }
    p = await open(NEEDS, PHONE, { feed: feed(0) }, { viewer: 'somebody-else', votes: false });
    try {
      assert.ok((await p.read()).card, 'what was kept for another account is not used');
    } finally { await p.close(); }
  });

  await t.test('a page already drawn is read again without a placeholder', async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(2) });
    try {
      await p.letGo('[data-rf-page]');
      await p.page.evaluate(() => {
        window.sawLoading = 0;
        new MutationObserver(() => { if (document.querySelector('.rf-loading')) window.sawLoading += 1; })
          .observe(document.getElementById('workshop-screen'), { childList: true, subtree: true });
      });
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.evaluate(() => { window.UsernodeReact.workshop.close(); return window.UsernodeReact.workshop.open(); });
      await p.page.waitForTimeout(200);
      assert.equal(await p.page.evaluate(() => window.sawLoading), 0);
      assert.ok((await p.read()).card, 'the card is still there');
    } finally { await p.close(); }
  });

  await t.test('a project\'s card follows the window when it is made narrower than 768px', async () => {
    const p = await open(PROJECT, { viewport: { width: 1000, height: 800 } }, { feed: feed(2) });
    try {
      await p.letGo('[data-rf-page]');
      const heights = [];
      for (const width of [768, 767, 700, 500, 900]) {
        await p.page.setViewportSize({ width, height: 800 });
        await p.page.waitForTimeout(250);
        heights.push(Number((await p.read()).card.split(',')[3]));
      }
      assert.ok(heights.every((h) => h > 400), `it stays as tall as its room: ${heights.join(', ')}`);
    } finally { await p.close(); }
  });
});
