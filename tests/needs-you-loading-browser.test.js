'use strict';

// test:changed: when frontend/src/features/review-flow (draws the placeholder and the vote's card)
// test:changed: when frontend/src/features/workshop/needs-act.tsx (the list and its placeholder)
// test:changed: when frontend/src/features/workshop/needs-shape.ts (which placeholder is drawn)

// NEEDS YOU WHILE IT LOADS (26 Dec 2026), in Chromium.
//
// A project's Needs you said "You're all caught up" for a moment before its
// votes: the feed had been read, and the page drew once before it used it.
// Needs you's own page had a title and nothing else until its list was read.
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

// The fixture's project: its slug, and the name its answers give it.
const ALPHA = { slug: 'alpha', name: 'Homeroom', icon_url: null, icon_emoji: null };
const vote = (id) => ({
  kind: 'proposal', id, title: `Sample change ${id} with a title long enough that it takes two lines on a phone and beside a card`,
  summary: 'A made-up change, described in a sentence long enough to take the two lines its card has for it on any screen this opens.',
  author: 'sample', number: 500 + id, epoch: 1, at: null, yes: 1, no: 0, app: ALPHA,
});
const feed = (n) => ({ items: Array.from({ length: n }, (_, i) => vote(i + 1)), max: 60 });
const row = (n) => ({
  threadId: 9000 + n, number: 20 + n, kind: 'request', title: `Sample request ${n}`, app: ALPHA, change: null,
  href: `#app/alpha/dev/issues/${20 + n}`, group: 'waiting', what: null, at: null, lastAt: null, whoYou: true, by: 'you',
  work: { stage: 'waiting_for_you', why: 'decide', reason: null, line: null, since: null },
});
const work = (n) => ({ private: [], needs: [], next: [], waiting: Array.from({ length: n }, (_, i) => row(i + 1)), live: [] });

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
    list: at('[data-needs-acts] .ui-glist'), row: at('[data-needs-act] > a'),
    placeholder: !!document.querySelector('.rf-loading, [data-needs-loading]'),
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
   * Open `address` with its two reads answered by `answers` (a value, or a
   * status to fail with), held until `letGo()`. `kept` is what this device
   * remembers of the page.
   */
  async function open(address, context, answers, kept = null) {
    const ctx = await browser.newContext({ ...context, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    let letGo;
    const gate = new Promise((resolve) => { letGo = resolve; });
    const reply = (key) => async (route) => {
      await gate;
      const a = answers[key];
      await route.fulfill(typeof a === 'number'
        ? { status: a, contentType: 'application/json', body: '{"error":"no"}' }
        : { contentType: 'application/json', body: JSON.stringify(a) }).catch(() => {});
    };
    await page.route('**/api/workshop/needs-feed**', reply('feed'));
    await page.route('**/api/ai/work**', reply('work'));
    await page.route('**/api/apps/alpha/promoted**', (route) => route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...PROMOTED, promoted: answers.feed.items?.length ? [CHANGE] : [] }),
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
      page, read, answers,
      letGo: async (until) => { letGo(); await page.waitForSelector(until, { timeout: 15000 }); await page.waitForTimeout(150); return read(); },
      sawEmpty: () => page.evaluate(() => window.sawEmpty),
      close: () => ctx.close(),
    };
  }
  const viewer = async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(1), work: work(0) });
    await p.letGo('[data-rf-page]');
    const name = await p.page.evaluate(() => JSON.parse(localStorage.getItem('usernode.needs-shape.v1')).viewer);
    await p.close();
    return name;
  };

  for (const [name, context] of [['a phone', PHONE], ['a computer', COMPUTER]]) {
    await t.test(`${name}: a project's vote lands where its placeholder stood, and "caught up" is never drawn first`, async () => {
      const p = await open(PROJECT, context, { feed: feed(3), work: work(0) });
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
    const p = await open(PROJECT, PHONE, { feed: feed(0), work: work(0) });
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

  await t.test('a first read that failed says so, and a later one opens on its votes', async () => {
    for (const [address, again] of [
      [PROJECT, () => window.dispatchEvent(new CustomEvent('homeroom-bot-work-changed', { detail: { slug: 'alpha', app: 'alpha' } }))],
      [NEEDS, () => window.UsernodeReact.workshop.refreshNeeds()],
    ]) {
      const p = await open(address, PHONE, { feed: 500, work: work(0) });
      try {
        const failed = await p.letGo('[data-needs-error]');
        assert.equal(failed.placeholder, false);
        assert.doesNotMatch(failed.words, /caught up/);
        if (address === PROJECT) continue;
        p.answers.feed = feed(2);
        await p.page.evaluate(again);
        await p.page.waitForSelector('[data-rf-page]', { timeout: 10000 });
        assert.equal(await p.sawEmpty(), 0, 'it did not go from the error to "caught up"');
      } finally { await p.close(); }
    }
  });

  await t.test('a page that found nothing opens on a vote a later read finds', async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(0), work: work(0) });
    try {
      await p.letGo('[data-needs-empty]');
      p.answers.feed = feed(1);
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.waitForSelector('[data-rf-page]', { timeout: 10000 });
      assert.equal((await p.read()).empty, null);
    } finally { await p.close(); }
  });

  await t.test('Needs you: nothing to vote on is not "caught up" when what else waits could not be read', async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(0), work: 500 });
    try {
      const after = await p.letGo('[data-needs-error]');
      assert.equal(after.empty, null);
      assert.equal(await p.sawEmpty(), 0);
    } finally { await p.close(); }
  });

  for (const [name, context] of [['a phone', PHONE], ['a computer', COMPUTER]]) {
    await t.test(`${name}: Needs you's list lands on its placeholder, and the bar keeps its way back`, async () => {
      const p = await open(NEEDS, context, { feed: feed(2), work: work(9) });
      try {
        const before = await p.read();
        assert.ok(before.list, 'a device that knows nothing of the page draws a list');
        assert.ok(before.elements <= 12, `few elements: ${before.elements}`);
        assert.ok(before.bar, 'the way back is in the bar');
        const after = await p.letGo('[data-needs-act]');
        const at = (box) => box.split(',').slice(0, 3).join(',');
        assert.equal(at(after.list), at(before.list), 'the list starts where it stood, as wide');
        const rowHeight = await p.page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
        assert.equal(Number(after.row.split(',')[3]), Math.round((context === PHONE ? 4.375 : 4.25) * rowHeight), 'a row is as tall as app.css makes its bars');
        assert.equal(after.bar, before.bar, 'the arrow neither moved nor went');
        assert.equal(after.back, null, 'and the card under the list has none of its own');
        await p.page.waitForSelector('[data-rf-page]', { timeout: 10000 });
        assert.equal(await p.sawEmpty(), 0, 'the votes come a moment after the list, with no empty page between');
      } finally { await p.close(); }
    });
  }

  await t.test('Needs you draws the shape this device saw last: a card, a short list over one, or the page that says nothing waits', async () => {
    const who = await viewer();
    let p = await open(NEEDS, PHONE, { feed: feed(2), work: work(0) }, { viewer: who, acts: 0, votes: true });
    try {
      const before = await p.read();
      assert.equal(before.list, null);
      assert.equal(before.bar, null, 'the card has the way back, so the bar has none');
      const after = await p.letGo('[data-rf-page]');
      for (const part of ['card', 'picture', 'vote', 'back', 'bar']) assert.equal(after[part], before[part], part);
    } finally { await p.close(); }
    p = await open(NEEDS, PHONE, { feed: feed(2), work: work(2) }, { viewer: who, acts: 2, votes: true });
    try {
      const before = await p.read();
      const after = await p.letGo('[data-needs-act]');
      for (const part of ['list', 'card', 'picture', 'vote', 'bar']) assert.equal(after[part], before[part], part);
    } finally { await p.close(); }
    p = await open(NEEDS, PHONE, { feed: feed(0), work: work(0) }, { viewer: who, acts: 0, votes: false });
    try {
      const before = await p.read();
      assert.ok(before.doors, 'the ways on are known, so they are there');
      assert.doesNotMatch(before.words, /caught up|Nothing is waiting/);
      const after = await p.letGo('[data-needs-empty]');
      assert.equal(after.doors, before.doors, 'and stay where they were');
    } finally { await p.close(); }
    p = await open(NEEDS, PHONE, { feed: feed(0), work: work(0) }, { viewer: 'somebody-else', acts: 0, votes: false });
    try {
      assert.ok((await p.read()).list, 'what was kept for another account is not used');
    } finally { await p.close(); }
  });

  await t.test('a page already drawn is read again without a placeholder', async () => {
    const p = await open(NEEDS, PHONE, { feed: feed(2), work: work(3) });
    try {
      await p.letGo('[data-needs-act]');
      await p.page.evaluate(() => {
        window.sawLoading = 0;
        new MutationObserver(() => { if (document.querySelector('.rf-loading, [data-needs-loading]')) window.sawLoading += 1; })
          .observe(document.getElementById('workshop-screen'), { childList: true, subtree: true });
      });
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.evaluate(() => { window.UsernodeReact.workshop.close(); return window.UsernodeReact.workshop.open(); });
      await p.page.waitForTimeout(200);
      assert.equal(await p.page.evaluate(() => window.sawLoading), 0);
      assert.ok((await p.read()).row, 'the list is still there');
    } finally { await p.close(); }
  });

  await t.test('a project\'s card follows the window when it is made narrower than 768px', async () => {
    const p = await open(PROJECT, { viewport: { width: 1000, height: 800 } }, { feed: feed(2), work: work(0) });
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
