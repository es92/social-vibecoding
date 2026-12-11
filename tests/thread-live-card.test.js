'use strict';

// It's live, as one card, and Mark done on the card that ends a change
// (10 Dec 2026).
//
// What this pins:
//   1. The bot's news that a change went live (`kind: 'merged'`) is one card:
//      its sentence in the reader's language by what the message says it is,
//      Open <app> inside it (a long name cut, its accessible name whole),
//      a first version's other buttons, Open public thread to the request's
//      page, and Mark done. It is drawn from what every message already
//      carries, so one sent before reads the same.
//   2. The row draws it in place of the words, the loose Open button and the
//      change's card.
//   3. Mark done is the ⋯'s: the thread's own state, Done with a check and
//      no fill once done, and Reopen. Nothing outside a private thread.
//   4. A ready card whose change was withdrawn or closed offers it too; an
//      open one does not.
//   5. The catalog has the words, and the staging seed is registered.
//
// Run with: node --test tests/thread-live-card.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DIR = 'frontend/src/features/messages';
const MERGED = `${DIR}/bot-merged-card.tsx`;
const DONE = `${DIR}/private-thread-done.tsx`;
const READY = `${DIR}/bot-ready.tsx`;
const ROW = `${DIR}/message-row.tsx`;

const BOT = { id: 1, username: 'homeroom_bot', bot: true };
const news = (meta, objects = [{ type: 'proposal', appId: 7, sessionId: 4410, available: true }]) => ({
  id: 90, conversationId: 3, sender: BOT, content: 'It\'s live. Open Recipe Box to see it.', createdAt: '2026-12-10T12:00:00Z',
  objects, attachments: [], reactions: [],
  metadata: { homeroomBot: { kind: 'merged', appSlug: 'recipe-box', appName: 'Recipe Box', issueNumber: 12, issueTitle: 'A print button', live: true,
    actions: [{ id: 'open_app', label: 'Open Recipe Box', style: 'primary', type: 'open', target: '#app/recipe-box/app' }], ...meta } },
});

// One instance of the thread's done state for every module that reads it.
const done = loadTsx(DONE);
const merged = loadTsx(MERGED, { stubs: { './private-thread-done': done } });
const ready = loadTsx(READY, { stubs: { './private-thread-done': done } });
const inThread = (value, child) => createElement(done.ThreadDoneContext.Provider, { value }, child);
const thread = (over = {}) => ({ rootId: 55, done: false, onChanged() {}, ...over });

test('the sentence says what the message is: live or going live, a change or a first version, an app or none', () => {
  const { mergedSentenceId } = merged;
  assert.equal(mergedSentenceId({ live: true }, true), 'messages:bot.liveNews.live');
  assert.equal(mergedSentenceId({}, true), 'messages:bot.liveNews.live', 'a message sent before `live` reads live');
  assert.equal(mergedSentenceId({ live: false }, true), 'messages:bot.liveNews.going');
  assert.equal(mergedSentenceId({ live: true, firstVersion: true }, true), 'messages:bot.liveNews.firstLive');
  assert.equal(mergedSentenceId({ live: false, firstVersion: true }, true), 'messages:bot.liveNews.firstGoing');
  assert.equal(mergedSentenceId({ live: true }, false), 'messages:bot.liveNews.liveBare', 'nothing to open: when alone');
  assert.equal(mergedSentenceId({ live: false }, false), 'messages:bot.liveNews.goingBare');
  assert.equal(merged.mergedChangeId([{ type: 'issue', sessionId: 3 }, { type: 'proposal', sessionId: 4410 }]), 4410);
  assert.equal(merged.mergedChangeId([]), null);
  assert.equal(merged.isMergedMessage(news()), true);
  assert.equal(merged.isMergedMessage({ ...news(), sender: { id: 2, username: 'ada' } }), false, 'only the bot\'s');
  assert.equal(merged.isMergedMessage({ ...news(), deleted: true }), false);
});

test('it\'s live is one card: the sentence, Open <app> inside it, Open public thread and Mark done', () => {
  const html = renderToHtml(inThread(thread(), createElement(merged.BotMergedCard, { message: news() })));
  assert.match(html, /data-bot-merged="live"/);
  assert.equal(html.split('data-bot-merged="live"').length - 1, 1, 'one card');
  // A live card sits on the softer success tint (#7695, paler by request);
  // one still going live stays plain.
  assert.match(html, /<div class="[^"]*bg-\[color:var\(--state-ok-bg-soft\)\][^"]*"[^>]*data-bot-merged="live"/);
  const going = renderToHtml(createElement(merged.BotMergedCard, { message: news({ live: false }) }));
  assert.match(going, /data-bot-merged="going_live"/);
  assert.doesNotMatch(going, /state-ok-bg/);
  // The softer tint is the existing success green at reduced strength, in both looks.
  const soft = /--state-ok-bg-soft: color-mix\(in srgb, var\(--state-ok-bg\) 60%, transparent\);/g;
  assert.equal(read('public/css/app.css').match(soft)?.length, 2, 'light and dark');
  assert.ok(html.includes(message('messages:bot.liveNews.live', { app: 'Recipe Box' }).replace(/'/g, '&#x27;'))
    || html.includes(message('messages:bot.liveNews.live', { app: 'Recipe Box' })), 'its sentence, in the catalog\'s words');
  // The filled act, inside the card: a long name is cut (truncate), its name whole.
  assert.match(html, /<button[^>]*class="messages-bot-primary bot-merged-open"[^>]*aria-label="Open Recipe Box"[^>]*data-bot-merged-action="open_app"[^>]*><span class="truncate">Open Recipe Box<\/span><\/button>/);
  // The one link to the public thread: the request's page.
  assert.match(html, /<a class="bot-plan-link" href="#app\/recipe-box\/dev\/issues\/12" data-bot-merged-action="public">/);
  assert.match(html, /data-thread-done-act="done"/);
  assert.match(html, new RegExp(message('messages:privateThread.card.markDone')));
  assert.doesNotMatch(html, /messages-object-card|data-bot-question/, 'no loose card and no loose buttons');
  // A first version keeps its other buttons, outlined, and links its change's page.
  const first = renderToHtml(createElement(merged.BotMergedCard, { message: news({
    firstVersion: true, issueNumber: 1, issueTitle: undefined,
    actions: [
      { id: 'open_app', label: 'Open Recipe Box', style: 'primary', type: 'open', target: '#app/recipe-box/app' },
      { id: 'open_community', label: 'Open community', style: 'secondary', type: 'open', target: '#app/recipe-box/dev/hub' },
      { id: 'invite_people', label: 'Invite people', style: 'secondary', type: 'invite' },
    ],
  }) }));
  assert.match(first, /class="messages-bot-secondary" data-bot-merged-action="open_community"/);
  assert.match(first, /class="messages-bot-secondary" data-bot-merged-action="invite_people"/);
  assert.match(first, /href="#app\/recipe-box\/dev\/proposals\/4410"/, 'a first version\'s public page is its change\'s');
  assert.doesNotMatch(first, /data-thread-done-act/, 'no Mark done outside a private thread of the viewer\'s');
  // The platform's own change has nothing to open: the sentence says when, alone.
  const bare = renderToHtml(createElement(merged.BotMergedCard, { message: news({ actions: [] }) }));
  assert.doesNotMatch(bare, /bot-merged-open/);
  assert.ok(bare.includes(message('messages:bot.liveNews.liveBare').replace(/'/g, '&#x27;')) || bare.includes(message('messages:bot.liveNews.liveBare')));
});

test('the row draws the card in place of the words, the loose Open button and the change\'s card', () => {
  const row = read(ROW);
  assert.match(row, /\) : merged \? \(\s*\n(?:\s*\/\/[^\n]*\n)*\s*<BotMergedCard message=\{message\} \/>/);
  assert.match(row, /const objects = merged \? \[\] : message\.objects\.filter\(/);
  assert.match(row, /&& !isTwoQuestions\(message\) && !isReadyMessage\(message\) && !planOffer && !merged/);
  assert.match(row, /!message\.moderated && !merged \? <LinkEmbeds/);
  // A long name never wraps the button: the label is cut, not the button.
  const css = read('public/css/app.css');
  assert.match(css, /\.messages-bot-answers \.bot-merged-open \{ min-width: 0; \}/);
  assert.match(css, /\.messages-bot-answers \.bot-merged-open > span \{ min-width: 0; \}/);
});

test('Mark done is the thread\'s own: Done with a check and no fill once done, and Reopen', () => {
  const open = renderToHtml(inThread(thread(), createElement(done.ThreadDoneAction)));
  assert.match(open, /<button type="button" class="messages-bot-secondary" data-thread-done-act="done"><span>Mark done<\/span><\/button>/);
  const settled = renderToHtml(inThread(thread({ done: true }), createElement(done.ThreadDoneAction)));
  assert.match(settled, /<span class="bot-thread-done" data-thread-done="done"><span class="bot-thread-done-word"><svg[^]*<\/svg>Done<\/span><button type="button" class="bot-thread-reopen" data-thread-done-act="reopen">Reopen<\/button><\/span>/);
  assert.equal(renderToHtml(createElement(done.ThreadDoneAction)), '', 'nothing outside a private thread');
  // The same door as the ⋯'s Mark done and Reopen.
  const src = read(DONE);
  assert.match(src, /door === 'done' \? await markThreadDone\(thread\.rootId\) : await reopenThread\(thread\.rootId\)/);
  // Settled reads without a fill.
  const css = read('public/css/app.css');
  const rule = css.slice(css.indexOf('.bot-thread-done {'), css.indexOf('.bot-thread-done {') + 400);
  assert.doesNotMatch(rule.split('}')[0], /background/);
  // The panel hands the thread's own state down, so the ⋯ and the card agree.
  const index = read(`${DIR}/index.tsx`);
  assert.match(index, /const threadDone: ThreadDone \| null = privateMine && privateRoot && privateWhere \? \{/);
  assert.match(index, /done: privateWhere\.state === 'done',\s*\n\s*onChanged: \(state\) => setPrivateWhere\(\{ \.\.\.privateWhere, state \}\),/);
  assert.match(index, /<ThreadDoneContext\.Provider value=\{threadDone\}>/);
});

test('a ready card whose change was withdrawn or closed offers Mark done; an open one does not', () => {
  const meta = { kind: 'proposal', appSlug: 'recipe-box', appName: 'Recipe Box', issueNumber: 12, issueTitle: 'A print button', ready: { group: false, last: true }, sessionId: 4410 };
  const view = (state) => renderToHtml(inThread(thread(), createElement(ready.ReadyCardView, { meta, state, actions: [], publicLink: '#app/recipe-box/dev/issues/12' })));
  for (const state of ['withdrawn', 'closed']) {
    const html = view(state);
    assert.match(html, /data-bot-ready-links=""><a class="bot-plan-link" href="#app\/recipe-box\/dev\/issues\/12"[^>]*>[^<]*<\/a><button type="button" class="messages-bot-secondary" data-thread-done-act="done">/, state);
  }
  for (const state of ['open', 'approved', 'live']) assert.doesNotMatch(view(state), /data-thread-done-act/, state);
});

test('the catalog has the card\'s words, each with where it appears, and staging seeds its thread', () => {
  const catalog = JSON.parse(read('frontend/locales/en/messages.json'));
  for (const id of ['bot.liveNews.live', 'bot.liveNews.going', 'bot.liveNews.firstLive', 'bot.liveNews.firstGoing',
    'bot.liveNews.liveBare', 'bot.liveNews.goingBare', 'bot.liveNews.open',
    'privateThread.card.markDone', 'privateThread.card.done', 'privateThread.card.reopen']) {
    assert.ok(catalog[id] && catalog[id].text && catalog[id].description, id);
  }
  assert.match(catalog['bot.liveNews.open'].text, /\{\{app\}\}/);
  const migrate = read('src/db/migrate.js');
  assert.match(migrate, /stagingSeed\('seedStagingThreadLive', async \(pool, config\) => \{ await seedStagingThreadLive\(pool\); \}\),/);
  assert.match(migrate, /kind: 'merged', appSlug: app\.slug, appName: name, issueNumber: number, issueTitle: title,/);
});
