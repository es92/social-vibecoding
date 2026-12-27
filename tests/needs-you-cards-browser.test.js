'use strict';

// test:changed: when frontend/src/features/review-flow (draws the cards and the run)
// test:changed: when frontend/src/features/workshop/index.tsx (holds what was read)

// NEEDS YOU AS ONE RUN OF CARDS (26 Dec 2026), in Chromium.
//
// A plan, a request handed back, a change that needs a fix, a mention and a
// plan in a private thread are cards in the same run as the votes, each with
// one link where a vote has Yes and No. Pinned here, on the shell as built
// and the recorded answers of tests/lib/fixture-shell.js:
//
//   - the count takes in every card, and each card's link names what it does
//     and opens the page the thing waits on;
//   - the card keeps its height and its buttons their place whatever a card
//     holds, and what people wrote is drawn as text;
//   - coming back finds the run on the card that was opened, or on the next
//     one when that one was answered; a card that goes away while another is
//     read moves nothing;
//   - a mention can be dismissed from its details, and waits again when that
//     could not be sent;
//   - a read that fails on the way back keeps the cards, and never says that
//     nothing waits.
//
// Skipped (with the reason) where Chromium cannot launch or the shell has not
// been built (npm run ensure:shell).
//
// Run with: node --test tests/needs-you-cards-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');

const { launch, server, shellBuilt } = require('./lib/fixture-shell');
const { message } = require('./lib/platform-i18n');

const ALPHA = { slug: 'alpha', name: 'Homeroom', icon_url: null, icon_emoji: null };
const AT = '2026-12-20T10:00:00.000Z';
const work = (stage, over = {}) => ({ stage, why: null, reason: null, line: null, since: AT, words: require('../src/services/work-state').phrasesOf({ stage, ...over }), ...over });
const thread = (id, title, w, over = {}, box) => ({
  kind: 'thread', id, title, at: AT, app: ALPHA, href: `#app/alpha/dev/issues/${id}`, number: id, threadId: id,
  thread: { threadId: id, number: id, kind: 'work', title, app: ALPHA, change: null, href: `#app/alpha/dev/issues/${id}`, group: 'needs', work: w, at: AT, ...over },
  ...(box ? { box } : {}),
});
const LONG = 'A line somebody wrote that goes on for long enough to need every row the card can give it, and then goes on some more. ';
const PLAN = thread(701, 'Remind people when a tool is due back', work('waiting_for_you', { why: 'plan' }), {},
  { kind: 'plan', lines: Array.from({ length: 6 }, (_, i) => ({ n: i + 1, text: `${i + 1}. ${LONG}` })), more: 3 });
const BACK = thread(702, 'Take a deposit <img src=x onerror="window.ran=1">', work('waiting_for_you', { why: 'decide', cause: 'operator_work' }), {},
  { kind: 'said', text: 'It needs <b>an account</b> <img src=x onerror="window.ran=1">' });
const FIX = {
  ...thread(703, 'Show which tools are out', work('checking', { line: { code: 'checks_failing', failing: 1 } }), { fixYours: true, change: { id: 77, number: 704 } },
    { kind: 'checks', failing: [{ name: 'A tool that is out says so', why: 'Expected text "Out until" was not found' }], more: 0 }),
  fix: { checks: { failed: 1, total: 2 } },
};
const NAMED = {
  kind: 'mention', id: 705, title: 'What comes with each tool', at: AT, app: ALPHA, href: '#app/alpha/dev/issues/705', number: 705, threadId: 705,
  named: { threadId: 705, number: 705, title: 'What comes with each tool', app: ALPHA, href: '#app/alpha/dev/issues/705', messageId: 9, by: 'sample', at: AT },
  box: { kind: 'messages', messages: [{ id: 8, by: 'other', at: AT, text: 'The drill has parts.' }, { id: 9, by: 'sample', at: AT, text: '@you both batteries?' }] },
};
const PRIVATE = {
  kind: 'plan', id: 31, title: 'Servings on each recipe', at: AT, app: ALPHA, href: null, number: null, threadId: null,
  plan: { rootId: 41, messageId: 42 }, box: { kind: 'plan', lines: [{ n: 1, text: 'Show servings' }], more: 0 },
};
const VOTE = {
  kind: 'proposal', id: 5, title: 'Sort the tools by name', summary: 'The tools are in alphabetical order.',
  author: 'sample', number: 505, epoch: 1, at: AT, yes: 1, no: 0, app: ALPHA,
};
const RUN = [PLAN, BACK, FIX, NAMED, PRIVATE, VOTE];

const position = (n, total) => message('communities:review.top.position').replace('{{n}}', n).replace('{{total}}', total);

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const SMALL = { viewport: { width: 390, height: 667 }, isMobile: true, hasTouch: true };
const COMPUTER = { viewport: { width: 1280, height: 800 } };

/** The card on screen, as a person has it. */
function card() {
  const page = document.querySelector('[data-rf-page]');
  if (!page) return { page: false, empty: !!document.querySelector('[data-needs-empty]'), error: !!document.querySelector('[data-needs-error]') };
  const box = (el) => {
    const r = el?.getBoundingClientRect();
    return r ? [r.x, r.y, r.width, r.height].map(Math.round).join(',') : null;
  };
  const act = page.querySelector('[data-rf-act]');
  const stage = document.querySelector('.rf-stage');
  return {
    page: true,
    title: page.querySelector('.rf-title')?.textContent,
    at: page.querySelector('.rf-top-pos')?.textContent.replace(/^\W+/, ''),
    act: act?.textContent || null,
    opens: act?.getAttribute('href') || null,
    votes: [...page.querySelectorAll('[data-rf-vote]')].map((b) => b.textContent),
    box: page.querySelector('[data-rf-box]')?.getAttribute('data-rf-box') || null,
    cardAt: box(page.closest('.rf-page') || page), rowAt: box(page.querySelector('[data-rf-vrow]')),
    scrolls: stage ? stage.scrollHeight - stage.clientHeight > 1 : null,
  };
}

test('Needs you as one run of cards', { timeout: 170000 }, async (t) => {
  if (!shellBuilt()) { t.skip('the shell is not built (npm run ensure:shell)'); return; }
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const { srv, wss } = server(new Map(), [], []);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  t.after(async () => { await browser.close(); wss.close(); srv.close(); });

  async function open(context, { items = RUN, address = '/#needs' } = {}) {
    const ctx = await browser.newContext({ ...context, timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const state = { items, dismiss: 200, sent: [], asked: [] };
    await page.route('**/api/workshop/needs-feed**', (route) => {
      state.asked.push(route.request().url());
      return route.fulfill(state.items === null
        ? { status: 500, contentType: 'application/json', body: '{"error":"no"}' }
        : { contentType: 'application/json', body: JSON.stringify({ items: state.items, capped: false, max: 60 }) });
    });
    await page.route('**/mentions/dismiss**', (route) => {
      state.sent.push(route.request().postDataJSON());
      return route.fulfill({ status: state.dismiss, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto(`${base}${address}`);
    await page.waitForSelector('[data-rf-page]', { timeout: 15000 });
    const read = () => page.evaluate(card);
    const until = async (title) => {
      await page.waitForFunction((words) => document.querySelector('[data-rf-page] .rf-title')?.textContent === words, title, { timeout: 10000 });
      return read();
    };
    // Skip on from the card on show to `item`, which is after it.
    const to = async (item) => {
      const shown = (await read()).title;
      for (const next of state.items.slice(state.items.findIndex((it) => it.title === shown))) {
        const now = await until(next.title);
        if (next === item) return now;
        await page.locator('[data-rf-page] [data-rf-skip]').click();
      }
      return null;
    };
    const follow = async (link, address) => {
      await page.locator(link).click();
      await page.waitForFunction((words) => window.location.href.includes(words), address);
    };
    return { page, state, read, until, to, follow, close: () => ctx.close() };
  }

  for (const [name, context] of [['a phone', PHONE], ['a short phone', SMALL], ['a computer', COMPUTER]]) {
    await t.test(`${name}: every card is in the count, says what it does, and nothing on it moves`, async () => {
      const p = await open(context);
      try {
        assert.match(p.state.asked[0], /[?&]cards=1/);
        const seen = [];
        for (const item of RUN) seen.push(await p.to(item));
        assert.deepEqual(seen.map((c) => c.at), RUN.map((_, i) => position(i + 1, RUN.length)));
        assert.deepEqual(seen.map((c) => c.act), [
          message('messages:ai.pill.buildIt'), message('messages:ai.pill.needsYou'), message('messages:ai.pill.fixIt'),
          message('messages:ai.pill.reply'), message('messages:ai.pill.buildIt'), null,
        ]);
        assert.deepEqual(seen.map((c) => c.box), ['plan', 'said', 'checks', 'messages', 'plan', null]);
        assert.deepEqual(seen.at(-1).votes, [message('communities:reel.yes'), message('communities:reel.no')], 'a vote is still a vote');
        assert.ok(seen.slice(0, 4).every((c) => /^#app\/alpha\/dev\//.test(c.opens)), seen.map((c) => c.opens).join(' '));
        for (const c of seen) {
          assert.equal(c.cardAt, seen[0].cardAt, `${c.title}: the card`);
          assert.equal(c.rowAt, seen[0].rowAt, `${c.title}: its buttons`);
          assert.equal(c.scrolls, false, `${c.title}: nothing scrolls`);
        }
        assert.equal(seen[1].title, BACK.title, 'what people wrote is drawn as text');
        assert.equal(await p.page.evaluate(() => window.ran), undefined);
      } finally { await p.close(); }
    });
  }

  await t.test('coming back finds the run where it was, and past a card that was answered', async () => {
    const p = await open(PHONE);
    try {
      const opened = await p.to(BACK);
      await p.follow('[data-rf-act]', '/issues/702');
      await p.page.goBack();
      const again = await p.until(BACK.title);
      assert.equal(again.at, opened.at);
      assert.equal(again.rowAt, opened.rowAt);

      // Answered on its page: the run is on the next one, in its place, as
      // after a vote, and the arrow back passes the answered one over.
      await p.follow('[data-rf-act]', '/issues/702');
      p.state.items = RUN.filter((item) => item !== BACK);
      await p.page.goBack();
      assert.equal((await p.until(FIX.title)).at, position(3, RUN.length));
      await p.page.locator('[data-rf-prev]').click();
      await p.until(PLAN.title);
      await p.page.locator('[data-rf-skip]').click();
      await p.until(FIX.title);

      // One that goes away while another is read moves nothing.
      p.state.items = [FIX, NAMED, PRIVATE, VOTE];
      const reads = p.state.asked.length;
      const still = await p.read();
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.waitForFunction(() => document.querySelectorAll('[data-rf-page]').length > 0);
      assert.ok(p.state.asked.length > reads);
      const after = await p.read();
      assert.deepEqual([after.title, after.cardAt, after.rowAt], [still.title, still.cardAt, still.rowAt]);
    } finally { await p.close(); }
  });

  await t.test('a mention is dismissed from its details, and waits again when that was not sent', async () => {
    const p = await open(PHONE, { items: [NAMED, VOTE] });
    try {
      await p.until(NAMED.title);
      p.state.dismiss = 500;
      const dismiss = async () => {
        await p.page.locator('[data-rf-page] [data-rf-desc-toggle]').click();
        await p.page.getByRole('button', { name: message('messages:ai.named.dismiss') }).click();
      };
      await dismiss();
      await p.page.getByText(message('messages:ai.named.dismissFailed')).first().waitFor();
      await p.until(VOTE.title);
      await p.page.locator('[data-rf-prev]').click();
      await p.until(NAMED.title);

      p.state.dismiss = 200;
      p.state.items = [VOTE];
      await dismiss();
      await p.until(VOTE.title);
      assert.equal(await p.page.locator('[data-rf-prev]').isDisabled(), true, 'nothing to go back to');
      assert.equal(p.state.sent.length, 2);
    } finally { await p.close(); }
  });

  await t.test('a read that fails on the way back keeps the cards, and says nothing about being caught up', async () => {
    const p = await open(PHONE);
    try {
      await p.to(BACK);
      p.state.items = null;
      await p.page.evaluate(() => window.UsernodeReact.workshop.refreshNeeds());
      await p.page.evaluate(() => { window.UsernodeReact.workshop.close(); return window.UsernodeReact.workshop.open(); });
      await p.page.waitForTimeout(300);
      const now = await p.read();
      assert.equal(now.page, true, JSON.stringify(now));
      assert.equal(await p.page.locator('[data-needs-empty]').count(), 0);
    } finally { await p.close(); }
  });

  await t.test('a project\'s own page: Back from a card\'s page is its Needs you again, and with nothing left it says so', async () => {
    const p = await open(PHONE, { items: [PLAN, BACK], address: '/app/alpha/workshop?ws=needs' });
    try {
      const opened = await p.to(BACK);
      assert.equal(opened.at, position(2, 2));
      await p.follow('[data-rf-act]', '/issues/702');
      await p.page.goBack();
      assert.equal((await p.until(BACK.title)).at, opened.at, 'on the card that was opened');

      await p.follow('[data-rf-act]', '/issues/702');
      p.state.items = [];
      await p.page.goBack();
      await p.page.waitForSelector('[data-needs-empty]', { timeout: 10000 });
      const words = await p.page.locator('#dev-workshop [data-rf-project]').innerText();
      assert.ok(words.includes(message('communities:reel.caughtUp.title')), words);
      assert.ok(words.includes(message('communities:reel.emptyProject').replace('{{project}}', ALPHA.name)), words);
    } finally { await p.close(); }
  });
});
