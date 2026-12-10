'use strict';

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
// Skipped (with the reason) where Chromium cannot launch.
//
// Run with: node --test tests/workshop-chat-foot-browser.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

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
