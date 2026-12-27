'use strict';

// test:changed: when frontend/src/features/dev-board/workshop/topic-strip.tsx (the strips above a topic's channel)
// test:changed: when frontend/src/features/dev-board/workshop/topic-figures.tsx (the first of them)
// test:changed: when frontend/src/features/dev-board/workshop/topic-signals.tsx (the second)
// test:changed: when public/css/app.css (who gives way to whom)
// test:changed: when frontend/src/features/page-placeholder/page-placeholder.tsx (the outline of the channel)

// THE CHAT OVER THE WORKSHOP RESTS ON ITS CARD'S FOOT (iPhone Duo held
// sideways, 10 Dec 2026; public/css/app.css).
//
// From 768px to 1179px a project's Workshop chat (New chat, a private
// thread) is drawn over the Workshop as one card that stands 12px off the
// window's foot, beside the rail, with no tab bar under it. On the Duo held
// sideways (a 34px home-indicator inset) a private thread's reply box ended
// 46px over that card's foot instead of 12px, an empty band of card under
// it: everything in the chat still cleared the inset, inside a card that is
// already clear of it.
//
// The thread's markup is laid out here as the column draws it (the
// classes and attributes features/messages renders inside #dev-ws-chat),
// on public/css/app.css alone, at a mid width, over the Workshop and beside
// a compact List, with the inset at 0 and at the Duo's 34px (`--un-safe-inset-bottom`, which `--platform-safe-bottom`
// reads before env(), as `?shot=safe-bottom` uses it). The reply box must
// rest the same distance over the card's foot both times, the distance a
// desktop window shows, and stay clear of the inset. The first version of
// the sheet (the clearance unchanged inside the card) fails: 59px against
// 25px.
//
// A TOPIC'S CHANNEL UNDER ITS FIGURES (26 Dec 2026) is the second test here: the
// figures come before the channel in a page of fixed height, and eleven of
// them left the messages 20px, with the message box behind a phone's tab bar.
// The strip is drawn by its own component, from the server's demo answers.
// The third test adds the topic's open problems, which come between the two:
// six of them did the same.
// The fourth lays the outline drawn before the code runs (#page-placeholder)
// over the page: its strips and its sheet are where the page's are.
//
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/workshop-chat-foot-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const topicFigures = require('../src/services/topic-figures');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const APP_CSS = fs.readFileSync(path.join(ROOT, 'public/css/app.css'));

const said = Array.from({ length: 14 }, (_, i) => `
  <article id="messages-message-${100 + i}" data-message-id="${100 + i}" class="messages-message group${i % 2 ? '' : ' messages-message-self messages-message-end'}">
    <div class="min-w-0 flex-1"><p>Sample line ${i + 1} about the watering rota, long enough to wrap once on a narrow card.</p></div>
  </article>`).join('');

// `over`: the chat drawn over the Workshop (one at a time). `beside`: the
// chat beside a compact List (THE LIST BESIDE THE CHAT IN A NARROWER CARD),
// the List view's host carrying the split.
function pageHtml(inset, mode) {
  const over = mode === 'over';
  const workshop = over ? '' : `
  <div id="dev-forum-scroll"><div id="dev-body"><div id="dev-workshop">
    <div class="dev-ws" data-ws-tab="all" data-ws-view="list" data-ws-list-split="" data-ws-list-compact=""><div id="dev-board-list"></div></div>
  </div></div></div>`;
  return `<!doctype html>
<html lang="en" dir="ltr"${over ? ' data-ws-chat-over="" data-ws-list-closed=""' : ''} style="--un-safe-inset-bottom: ${inset}px">
<head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head>
<body>
  <nav id="platform-tabs" class="platform-tabs${over ? '' : ' platform-tabs-folded'}"></nav>${workshop}
  <aside id="dev-ws-chat" class="dev-ws-side dev-ws-side-chat" data-ws-side-chat=""${over ? ' data-ws-chat-over=""' : ''}>
    <div class="ai-main-pane" data-ai-main="" data-ai-column="thread">
      <div class="messages-layout messages-layout-embedded messages-has-reply-thread" data-bot-threads="">
        <aside class="messages-reply-pane platform-kb-column" data-bot-sheet="" data-thread-page-host="" data-reply-thread="99">
          <div class="dev-request dev-private-thread" data-thread-page="private">
            <section class="dev-request-sheet dc-lift dc-lift-session">
              <div class="dev-request-bar">
                <header data-reply-head="alone" class="messages-thread-header">
                  <div class="min-w-0 flex-1 dev-thread-bar-text"><div class="messages-thread-name dev-request-bar-title" data-reply-title="">Watering rota</div></div>
                </header>
              </div>
              <div class="messages-thread-scroll dev-request-scroll chat-transcript messages-reply-scroll platform-safe-scroll">
                <div class="dev-thread-page-post" data-thread-page-post=""><div class="dev-request-root dev-thread-card" data-thread-card="">Watering rota</div></div>
                <div class="dev-thread-page-replies" data-thread-page-replies="">${said}</div>
              </div>
              <div data-transcript-overlay="foot" style="position: relative; height: 0"></div>
              <div class="messages-typing chat-status"></div>
              <div class="messages-composer messages-composer-thread chat-composer-bar platform-safe-bar">
                <div class="messages-composer-card"><textarea rows="1" aria-label="Reply in thread" style="display: block; width: 100%; height: 40px"></textarea></div>
              </div>
            </section>
          </div>
        </aside>
      </div>
    </div>
  </aside>
</body>
</html>`;
}

async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); } catch { return { skip: 'Playwright is not installed' }; }
  try { return { browser: await chromium.launch({ headless: true, args: ['--no-sandbox'] }) }; } catch (err) {
    return { skip: `Chromium will not launch here: ${String(err.message || err).slice(0, 300)}` };
  }
}

test('from 768px to 1179px the Workshop chat\'s reply box rests on its card\'s foot, whatever the home-indicator inset', async (t) => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(pageHtml(Number(url.searchParams.get('inset')) || 0, url.searchParams.get('mode') || 'over'));
      return;
    }
    if (url.pathname === '/app.css') {
      res.setHeader('Content-Type', 'text/css');
      res.end(APP_CSS);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const measure = async (viewport, inset, mode = 'over') => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await page.goto(`${base}/?inset=${inset}&mode=${mode}`);
      const m = await page.evaluate(() => {
        const col = document.getElementById('dev-ws-chat');
        const box = col.querySelector('.messages-composer-card');
        const foot = col.querySelector('.messages-composer');
        const r = (el) => el.getBoundingClientRect();
        return {
          safe: getComputedStyle(document.body).getPropertyValue('--platform-safe-bottom').trim(),
          cardFoot: r(col).bottom,
          footBottom: r(foot).bottom,
          boxBottom: r(box).bottom,
          boxHeight: r(box).height,
          colWidth: r(col).width,
          listWidth: parseFloat(getComputedStyle(col).getPropertyValue('--dev-ws-side-list-w')) || null,
          window: window.innerHeight,
        };
      });
      await context.close();
      return m;
    };
    // The iPhone Duo held sideways (the report's 890x630), a small laptop's
    // window, and the widest the chat is still drawn over the List.
    for (const viewport of [{ width: 900, height: 630 }, { width: 1024, height: 768 }, { width: 1179, height: 800 }]) {
      const flat = await measure(viewport, 0);
      const duo = await measure(viewport, 34);
      assert.ok(flat.boxHeight > 0 && duo.boxHeight > 0, 'the reply box is laid out');
      assert.equal(duo.safe, '34px', 'the page reads the inset');
      const overCard = (m) => Math.round(m.cardFoot - m.boxBottom);
      assert.equal(overCard(flat), 25, `${viewport.width}px: on a desktop the box rests 12px inside the thread card, which ends 12px inside the card`);
      assert.equal(overCard(duo), overCard(flat), `${viewport.width}px: with the Duo's inset the box rests where it does on a desktop (${overCard(duo)}px over the card's foot)`);
      assert.equal(Math.round(duo.cardFoot - duo.footBottom), 13, 'the thread card ends 12px inside the card (its hairline is the 13th)');
      assert.ok(duo.window - duo.boxBottom >= 34, `${viewport.width}px: and clear of the home-indicator strip (${Math.round(duo.window - duo.boxBottom)}px over the window's foot)`);
      // The same column beside a compact List (the opened Duo with its rail
      // folded): the box rests there as it does over the Workshop.
      const beside = await measure(viewport, 34, 'beside');
      assert.equal(overCard(beside), overCard(flat), `${viewport.width}px: beside a compact List the box rests where it does on a desktop too`);
      assert.ok(beside.colWidth >= 400, `${viewport.width}px: the column beside the List keeps 400px or more (${Math.round(beside.colWidth)}px)`);
    }
  } finally {
    server.close();
    await browser.close();
  }
});

// ── A topic's channel under its figures ──────────────────────────────────

const { TopicFiguresView, TopicFiguresLoading } = loadTsx('frontend/src/features/dev-board/workshop/topic-figures.tsx');
const { TopicSignalsView } = loadTsx('frontend/src/features/dev-board/workshop/topic-signals.tsx');
const TOPICS = JSON.parse(fs.readFileSync(path.join(ROOT, 'dapp.json'), 'utf8')).topics.filter((t) => (t.figures || []).length);

/** The page of a topic's channel: its line, its strips, and the room with a list and a message box, under notices of these heights. */
function channelHtml(strip, { textSize, notices = [], dir = 'ltr', thread = false } = {}) {
  return `<!doctype html>
<html lang="en" dir="${dir}" data-browser-scroller="dev-forum-scroll"${textSize ? ` data-text-size="${textSize}"` : ''}>
<head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css">
<style>*, ::before, ::after { box-sizing: border-box; } body, p { margin: 0; }
h2 { margin: 0; font-size: 11px; line-height: 16px; } .ui-lrow { height: 68px; } /* Tailwind's part of a label, a row, and a strip beside a thread. */
.dev-ws-discussion-threaded > [class*="]:hidden"] { display: none; }</style></head>
<body>
  <div id="app-view"><div id="dev-forum-scroll">${notices.map((h) => `<div style="flex: none; height: ${h}px"></div>`).join('')}<div id="dev-body"><div id="dev-workshop">
    <div class="dev-ws" data-ws-tab="c:x">
      <section class="dev-ws-discussion dev-ws-topic-channel${thread ? ' dev-ws-discussion-threaded' : ''}">
        <p class="dev-ws-topic-head">Sample words on what the topic is for</p>
        ${strip}
        <div class="dev-ws-discussion-host dev-ws-topic-host"><div style="display: flex; flex-direction: column; min-height: 0">
          <div id="list" style="flex: 1 1 0; min-height: 0; overflow: auto"><div style="height: 2000px"></div></div>
          <div id="box" style="flex: none; height: 65px"></div>
        </div></div>
        <div class="dev-ws-topic-sheet"></div>
        ${thread ? '<aside class="messages-reply-pane"></aside>' : ''}
      </section>
    </div>
  </div></div></div></div>
</body>
</html>`;
}

const phones = [[390, 844], [390, 667], [320, 568]];
const sideways = [[844, 390], [667, 375]];
const computers = [[1280, 800], [1280, 600], [1024, 640]];
/** A strip drawn closed, as if its line had been tapped. */
const opened = (html) => html.replace(/^<section /, '<section data-strip-open="" ');

/** A page to measure topics' channels in, or null (with the test skipped) where there is no browser. */
async function channelPage(t) {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return null; }
  const page = await (await browser.newContext()).newPage();
  await page.route('**/*', (route) => (route.request().url().endsWith('/app.css')
    ? route.fulfill({ contentType: 'text/css', body: APP_CSS })
    : route.fulfill({ contentType: 'text/html', body: channelHtml('') })));
  await page.goto('http://topic.test/');
  // The stylesheet is read once; each measure puts its own page under it.
  const measure = async ([width, height], strip, over) => {
    await page.setViewportSize({ width, height });
    return page.evaluate((html) => {
      const next = new DOMParser().parseFromString(html, 'text/html');
      const root = document.documentElement;
      for (const name of ['dir', 'data-text-size']) {
        if (next.documentElement.hasAttribute(name)) root.setAttribute(name, next.documentElement.getAttribute(name)); else root.removeAttribute(name);
      }
      document.body.replaceWith(next.body);
      const r = (sel) => { const el = document.querySelector(sel); return el && el.getClientRects().length ? el.getBoundingClientRect() : null; };
      const line = r('.dev-ws-topic-strip-line');
      const at = (sel) => { const box = r(sel); return box && { top: box.top, bottom: box.bottom, height: box.height }; };
      return {
        list: r('#list')?.height, box: r('#box')?.bottom, page: r('.dev-ws').bottom, screen: r('#dev-forum-scroll').height,
        line: line && line.height, strip: r('.dev-ws-figs')?.height, figure: !!r('.dev-ws-fig, .dev-ws-figs-folded'),
        figures: at('.dev-ws-figs'), problems: at('[data-topic-signals], [data-topic-signals-loading]'), row: at('.ui-lrow'), room: at('.dev-ws-topic-host'),
      };
    }, channelHtml(strip, over));
  };
  return { browser, page, measure };
}

test('a topic\'s messages and message box keep their room under its figures, folded and open, at every size', async (t) => {
  assert.ok(TOPICS.length >= 4);
  const bench = await channelPage(t);
  if (!bench) return;
  const { browser, page, measure } = bench;
  try {
    for (const topic of TOPICS) {
      const data = { topic: topic.id, ...topicFigures.demoFiguresFor(topic.figures) };
      const closed = renderToHtml(createElement(TopicFiguresView, { handle: topic.id, data }));
      const open = opened(closed);
      const waiting = renderToHtml(createElement(TopicFiguresLoading, { slug: 'demo', handle: topic.id, ids: topic.figures }));
      for (const [width, height] of [...phones, ...sideways, ...computers]) {
        const at = `#${topic.id} at ${width}x${height}`;
        const phone = width < 768 || height <= 500;
        const shut = await measure([width, height], closed);
        assert.ok(shut.box <= shut.page + 1, `${at}: the message box ends in the page (${shut.box} of ${shut.page})`);
        assert.equal(!!shut.line, phone, `${at}: ${phone ? 'one line' : 'the figures themselves'}`);
        assert.equal(shut.figure, !phone, at);
        const least = height < 500 ? 90 : 135;
        assert.ok(shut.list >= least, `${at}: ${shut.list}px of messages`);
        if (!phone) continue;
        assert.ok(shut.line >= 44, `${at}: ${shut.line}px to tap`);
        assert.equal((await measure([width, height], waiting)).strip, shut.strip, `${at}: the room held is the line's`);
        const wide = await measure([width, height], open);
        assert.ok(wide.figure && wide.strip >= shut.strip + 60, `${at}: open, the figures show (${wide.strip}px)`);
        assert.ok(wide.box <= wide.page + 1, `${at}: open, the message box ends in the page`);
        assert.ok(wide.list >= (height < 500 ? 15 : 135), `${at}: open, ${wide.list}px of messages`);
      }
      // The line is as tall whatever it says, at a large text size too.
      const size = [390, 667];
      const large = await measure(size, closed, { textSize: 'xxlarge' });
      assert.equal((await measure(size, waiting, { textSize: 'xxlarge' })).strip, large.strip, `#${topic.id}: the room held is the line's at 150%`);
      assert.ok(large.list >= 135 && large.box <= large.page + 1, `#${topic.id} at 150%: ${large.list}px of messages`);
    }

    // NOTICES OVER THE PAGE (merges paused, a release that has not gone live)
    // take their height from the channel in a phone's or a tablet's browser.
    // Each pushed the message box under the page's foot by its own height.
    const data = { topic: 'x', ...topicFigures.demoFiguresFor(TOPICS[0].figures) };
    const strip = renderToHtml(createElement(TopicFiguresView, { handle: 'x', data }));
    for (const [width, height] of [...phones, [820, 1180], [1180, 820]]) {
      const none = await measure([width, height], strip);
      for (const notices of [[90], [90, 100]]) {
        const at = `${width}x${height} under ${notices.length} of them`;
        const m = await measure([width, height], strip, { notices });
        assert.ok(m.box <= m.page + 1, `${at}: the message box ends in the page`);
        assert.ok(m.list >= 50, `${at}: ${m.list}px of messages`);
        if (height > 600) assert.equal(m.screen, none.screen, `${at}: the page is no taller`);
      }
      const tall = await measure([width, height], strip, { notices: [height] });
      assert.ok(tall.screen > none.screen && tall.box <= tall.page + 1, `${width}x${height}: with no room left the page grows, and its foot is still the message box's`);
    }

    // RIGHT TO LEFT the line reads from its other side, the arrow at its end,
    // and the first figure is at the start of its row.
    for (const dir of ['ltr', 'rtl']) {
      await measure([390, 844], opened(strip), { dir });
      const at = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        return {
          words: box('.dev-ws-topic-strip-text').left, arrow: box('.dev-ws-topic-strip-line > svg').left,
          first: box('.dev-ws-fig').left, second: box('.dev-ws-fig + .dev-ws-fig').left,
          line: getComputedStyle(document.querySelector('.dev-ws-fig')).boxShadow.match(/(-?1)px -1px/)[1],
        };
      });
      assert.deepEqual([at.arrow > at.words, at.second > at.first, at.line], dir === 'ltr' ? [true, true, '-1'] : [false, false, '1'], dir);
    }

    // A LONG TRANSLATION is cut at its end, or takes the second line where
    // there is one: the line keeps its height and the arrow stays in it.
    const words = 'Kennzahlen, die ihr Ziel in diesem Zeitraum nicht erreicht haben, und noch ein paar Worte mehr';
    const long = strip.replace(/(<span class="dev-ws-topic-strip-text">)[\s\S]*?(<\/span><svg)/, `$1${words}$2`);
    assert.notEqual(long, strip);
    for (const size of [[390, 844], [320, 568]]) {
      const usual = await measure(size, strip);
      const m = await measure(size, long);
      assert.equal(m.strip, usual.strip, `${size[0]}px: the line is as tall`);
      const [line, arrow] = await page.evaluate(() => ['.dev-ws-topic-strip-line', '.dev-ws-topic-strip-line > svg'].map((sel) => {
        const { left, right, width } = document.querySelector(sel).getBoundingClientRect();
        return { left, right, width };
      }));
      assert.ok(arrow.width >= 16 && arrow.right <= line.right && line.right <= size[0], `${size[0]}px: the arrow stays in the line`);
    }
  } finally {
    await browser.close();
  }
});

test('nor do its open problems take the messages\' room: a line on a phone, a list that scrolls on a computer', async (t) => {
  const bench = await channelPage(t);
  if (!bench) return;
  const { browser, measure } = bench;
  const problems = (n) => renderToHtml(createElement(TopicSignalsView, {
    slug: 'demo',
    handle: 'x',
    signals: Array.from({ length: n }, (_, i) => ({
      id: i + 1, kind: 'release_stalled', title: `Sample problem ${i + 1}`, who: i % 3 ? 'bot' : 'person', whoText: 'Waiting for a person',
      state: 'open', since: '2026-12-26T10:00:00.000Z', lastSeen: '2026-12-26T12:00:00.000Z', occurrences: 2, issueNumber: null, adminSection: null,
    })),
  }));
  const waiting = (n) => {
    const { TopicSignalsLoading } = loadTsx('frontend/src/features/dev-board/workshop/topic-signals.tsx', {
      stubs: { '../../../lib/kept-room': { keptRoom: () => ({ height: 0, as: String(n) }), keepRoom() {}, useKeepRoom() {} } },
    });
    return renderToHtml(createElement(TopicSignalsLoading, { slug: 'demo', handle: 'x' }));
  };
  const figures = renderToHtml(createElement(TopicFiguresView, { handle: 'x', data: { topic: 'x', ...topicFigures.demoFiguresFor(TOPICS[0].figures) } }));
  try {
    for (const size of [...phones, ...sideways]) {
      const [width, height] = size;
      const alone = await measure(size, figures);
      for (const n of [1, 2, 6, 20]) {
        const at = `${n} at ${width}x${height}`;
        const shut = await measure(size, figures + problems(n));
        assert.ok(shut.box <= shut.page + 1, `${at}: the message box ends in the page`);
        assert.deepEqual([shut.problems.height, shut.row, shut.figure], [shut.strip, null, false], `${at}: one line, as tall as the figures'`);
        if (height > 500) assert.ok(shut.list >= 90, `${at}: ${shut.list}px of messages`);
        // Held sideways the two share a row: the messages lose nothing but
        // the line's second line, where half the width is short for one.
        else assert.deepEqual([shut.problems.top, shut.list], [shut.figures.top, alone.list - (shut.strip - alone.strip)], `${at}: beside the figures' line`);
        const held = await measure(size, figures + waiting(n));
        assert.deepEqual([held.problems, held.list], [shut.problems, shut.list], `${at}: the place held is the line's`);
        // Open: a row at least, and messages with their box under it.
        for (const [what, html] of [['the list', figures + opened(problems(n))], ['the figures', opened(figures) + problems(n)]]) {
          const wide = await measure(size, html);
          const strip = what === 'the list' ? wide.problems : wide.figures;
          assert.ok(wide.box <= wide.page + 1, `${at}, ${what} open: the message box ends in the page`);
          assert.ok(strip.height >= shut.strip + 60, `${at}, ${what} open: ${strip.height}px of it`);
          assert.ok(wide.room.top >= Math.max(wide.problems.bottom, wide.figures.bottom), `${at}, ${what} open: over the channel, not on it`);
          assert.ok(wide.list >= (height > 500 ? 85 : 20), `${at}, ${what} open: ${wide.list}px of messages`);
        }
      }
      // Notices over the page: nothing goes under its foot (a phone's browser).
      for (const html of [figures + problems(6), figures + opened(problems(6)), opened(figures) + problems(6)]) {
        for (const notices of [[90], [90, 100], [height]]) {
          const m = await measure(size, html, { notices });
          const at = `${width}x${height} under ${notices.join(' and ')}px of notices`;
          assert.ok(m.box <= m.page + 1, `${at}: the message box ends in the page`);
          assert.ok(m.list >= (html.includes('data-strip-open') ? 15 : 50), `${at}: ${m.list}px of messages`);
        }
      }
      // Beside a reply thread the list steps aside, and the figures stay as they were.
      if (width >= 768) {
        const m = await measure(size, figures + problems(6), { thread: true });
        assert.deepEqual([m.problems, m.list], [null, (await measure(size, figures, { thread: true })).list], `${width}x${height} beside a thread`);
        const wide = await measure(size, opened(figures) + problems(6), { thread: true });
        assert.ok(wide.list >= 40 && wide.box <= wide.page + 1, `${width}x${height} beside a thread, the figures open: ${wide.list}px of messages`);
      }
    }
    for (const size of computers) {
      const [width, height] = size;
      for (const html of ['', figures]) {
        for (const n of [1, 3, 6, 20]) {
          const at = `${n} at ${width}x${height}${html ? ' under the figures' : ''}`;
          const m = await measure(size, html + problems(n));
          assert.ok(m.row.height > 0 && m.box <= m.page + 1, `${at}: the rows, and the message box in the page`);
          assert.ok(m.list >= 135, `${at}: ${m.list}px of messages`);
          assert.ok(m.problems.bottom >= m.row.bottom, `${at}: a whole row at least`);
          assert.deepEqual((await measure(size, html + waiting(n))).problems, m.problems, `${at}: the place held is the list's`);
        }
      }
    }
  } finally {
    await browser.close();
  }
});

test('the outline drawn before the code runs has the strips and the sheet where the page has them', async (t) => {
  const bench = await channelPage(t);
  if (!bench) return;
  const { browser, page, measure } = bench;
  const outline = fs.readFileSync(path.join(ROOT, 'frontend/src/features/page-placeholder/page-placeholder.tsx'), 'utf8')
    .match(/<div className="page-ph-topic">([\s\S]*?)<\/div>/)[1].replace(/className="([^"]+)" \/>/g, 'class="$1"></i>');
  assert.equal(outline.match(/<i class/g).length, 4, 'its line, two strips and the sheet');
  const figures = renderToHtml(createElement(TopicFiguresView, { handle: 'x', data: { topic: 'x', ...topicFigures.demoFiguresFor(TOPICS[0].figures) } }));
  const problems = (n) => renderToHtml(createElement(TopicSignalsView, {
    slug: 'demo',
    handle: 'x',
    signals: Array.from({ length: n }, (_, i) => ({ id: i + 1, kind: 'x', title: 'Sample problem', who: 'bot', whoText: 'Homeroom bot is on it', state: 'open', since: '2026-12-26T10:00:00.000Z', lastSeen: '2026-12-26T12:00:00.000Z', occurrences: 1, issueNumber: null, adminSection: null })),
  }));
  try {
    for (const size of [...phones, ...sideways, ...computers]) {
      for (const n of [0, 1, 6]) {
        await measure(size, figures + (n ? problems(n) : ''));
        const { real, drawn } = await page.evaluate(({ html, count }) => {
          const root = document.documentElement;
          const channel = document.querySelector('.dev-ws-topic-channel');
          const { left, top, width, height } = channel.getBoundingClientRect();
          const tops = (list) => list.map((el) => {
            const box = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
            return box && [box.left - left, box.top - top, box.width, box.height].map(Math.round);
          });
          const strips = ['.dev-ws-figs', '[data-topic-signals]'].map((sel) => channel.querySelector(sel));
          const real = tops([...strips, channel.querySelector('.dev-ws-topic-host')]);
          // What lib/kept-room.ts keeps: the strip's height with what scrolls in its card.
          const kept = strips.map((el) => { const card = el && el.querySelector('.dev-ws-topic-strip-card'); return el ? el.getBoundingClientRect().height + card.scrollHeight - card.clientHeight : 0; });
          root.setAttribute('data-page-placeholder', 'topic');
          root.setAttribute('data-page-placeholder-figs', 'tiles');
          if (count) root.setAttribute('data-page-placeholder-problems', count); else root.removeAttribute('data-page-placeholder-problems');
          root.style.setProperty('--page-ph-figs', `${kept[0]}px`);
          root.style.setProperty('--page-ph-problems', `${kept[1]}px`);
          document.body.insertAdjacentHTML('beforeend', `<div id="page-placeholder" style="display: block; position: fixed; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px"><div class="page-ph-topic" style="inset: 0; width: auto">${html}</div></div>`);
          const drawn = tops([...document.querySelectorAll('.page-ph-topic > :is(.page-ph-topic-strip, .page-ph-topic-sheet)')]);
          for (const name of ['', '-figs', '-problems']) root.removeAttribute(`data-page-placeholder${name}`);
          return { real, drawn };
        }, { html: outline, count: n });
        const at = `${n} problems at ${size.join('x')}`;
        assert.equal(!!drawn[1], n > 0, `${at}: ${n ? 'their place is drawn' : 'nothing is drawn for them'}`);
        real.forEach((box, i) => {
          if (!box) return;
          box.forEach((v, j) => assert.ok(Math.abs(v - drawn[i][j]) <= 2, `${at}: ${['the figures', 'the problems', 'the messages'][i]} at ${drawn[i]}, on the page at ${box}`));
        });
      }
    }
  } finally {
    await browser.close();
  }
});
