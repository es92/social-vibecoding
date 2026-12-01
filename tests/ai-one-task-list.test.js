'use strict';

// ONE TASK LIST (1 Dec 2026). The Homeroom bot tab, for everyone, is the
// list the new Workshop draws, scoped to all of your threads:
// frontend/src/features/ai/lists.tsx AiLists (its head) and AiCards (its
// four cards, the Workshop's own ListCard), ./lines.ts `pictures`, the
// pictures and makers the server puts on each thread (services/ai-work.js
// pictureOf, whoOf) and on each Needs you card (model.ts shotsPicture), and
// the tab's own open/shut store (dev-board/list/open-cards.ts botTabCards).
// The new Workshop's list (experimental) lists the viewer's own private
// threads about the project as Only you rows.
//
// What this pins:
//   1. The head is one card: the project picker first, New chat last on its
//      first line; the search and Filters on its second. No counts.
//   2. Four cards in order (Needs you, Waiting on someone, In progress,
//      Done), Needs you open and the rest shut, each with its number; the
//      cards keep the bands' sheet names.
//   3. Rows are picture rows: a picture where one is known, else the row's
//      glyph (a private thread its lock), the project over the number
//      ("Only you" for a private thread), and who · when under the title.
//   4. Waiting on someone is split out of In progress: what waits, and what
//      nobody is moving.
//   5. The tab keeps its cards under a key of its own.
//   6. The server's pictures are same-origin addresses, and its makers say
//      Homeroom bot and you apart from people.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderComponent } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const LISTS = 'frontend/src/features/ai/lists.tsx';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const garden = { slug: 'garden', name: 'Garden club', icon_url: null, icon_emoji: null };
const club = { slug: 'book-swap', name: 'Book swap', icon_url: null, icon_emoji: null };

const thread = (threadId, stage, extra = {}) => ({
  threadId, number: 100 + threadId, kind: 'work', title: `Thread ${threadId}`, app: garden, change: null,
  href: `#app/garden/dev/issues/${100 + threadId}`, group: 'next', at: '2026-11-30T10:00:00Z',
  work: { stage, why: null, reason: null, line: null, since: null },
  ...extra,
});

function lists(extra = {}) {
  return renderComponent(LISTS, 'AiLists', {
    ready: true, owed: 0, rows: [], progress: [], waiting: [], live: [],
    openRow() {}, openThread() {},
    ...extra,
  });
}

test('the head is one card: the project picker, then New chat; the search, then Filters; no counts', () => {
  const html = renderComponent(LISTS, 'AiLists', {
    ready: true, owed: 0, rows: [], progress: [], waiting: [], live: [], openRow() {}, openThread() {},
    newChat: '<NEW>', search: '<SEARCH>',
  });
  const head = html.slice(html.indexOf('data-ai-sheet="head"'), html.indexOf('data-ai-sheet="open"'));
  assert.match(head, /data-ai-hero=""><div role="heading" aria-level="1" class="sr-only">Homeroom bot<\/div><button[^>]*data-ai-project-more=""/, 'the picker leads the first line');
  assert.match(head, /data-ai-project-more=""[\s\S]*?<\/button><span class="min-w-0 flex-1" aria-hidden="true"><\/span>&lt;NEW&gt;<\/section>/, 'a spacer, then New chat at its end');
  assert.match(head, /data-ai-tools="">&lt;SEARCH&gt;<button[^>]*data-ai-filters=""/, 'the search, then Filters');
  assert.match(head, new RegExp(`>${message('messages:ai.filters.button')}<`));
  assert.doesNotMatch(head, /data-ai-hero-sub|<img/, 'no counts, no mark');
  assert.match(head, new RegExp(message('messages:ai.filter.allProjects')));
});

test('four cards in the Workshop\'s order, Needs you open and the rest shut, each with its number', () => {
  const rows = [{
    key: 'need:proposal:1', title: 'Add a high score table', app: garden, who: 'all', unread: 0,
    sub: { id: 'messages:ai.row.where', values: { project: garden.name, number: 473 } },
    pill: { id: 'messages:ai.pill.vote' }, href: '#app/garden/dev/changes/473', rootId: null, threadId: 473, at: null,
  }];
  const html = lists({
    rows, owed: 1,
    progress: [thread(1, 'building'), thread(2, 'stopped')],
    waiting: [thread(3, 'up_for_vote', { group: 'waiting' }), thread(4, 'building', { group: 'waiting', work: { stage: 'building', line: { code: 'queued' } } })],
    live: [thread(5, 'live', { group: 'live', at: new Date().toISOString() })],
  });
  const at = (sheet) => html.indexOf(`data-ai-sheet="${sheet}"`);
  assert.ok(at('open') > 0 && at('others') > at('open') && at('busy') > at('others') && at('live') > at('busy'));
  assert.match(html, /class="board-card" data-ai-sheet="open" data-board-card="open"/, 'Needs you starts open');
  for (const sheet of ['others', 'busy', 'live']) assert.match(html, new RegExp(`data-ai-sheet="${sheet}" data-board-card="shut"`), `${sheet} starts shut`);
  const card = (sheet, next) => html.slice(at(sheet), next ? at(next) : undefined);
  assert.match(card('open', 'others'), /data-board-card-n="">1</);
  // 1 Dec 2026 (one task list): Waiting on someone is what waits on another
  // person: the one nobody is moving (stopped).
  assert.match(card('others', 'busy'), /data-board-card-n="">1</);
  assert.match(card('others', 'busy'), new RegExp(message('messages:ai.cards.others.still', { count: 1 })));
  // In progress: what is being made, a build waiting its turn among it, and
  // the change up for a vote that is not yours to vote on (rule 1).
  assert.match(card('busy', 'live'), /data-board-card-n="">3</);
  assert.match(card('busy', 'live'), new RegExp(message('project:boardList.card.progress.making', { count: 2 })));
  assert.match(card('busy', 'live'), new RegExp(message('project:boardList.card.progress.review', { count: 1 })));
  // Done: this week's count, its day bar and what went live today.
  assert.match(card('live'), /data-board-card-n="">1</);
  assert.match(card('live'), /data-board-card-days=""/);
  assert.match(card('live'), new RegExp(`data-board-card-badge="">${message('project:boardList.card.today', { count: 1 })}<`));
  // A shut card shows its deck: the row's glyph where it has no picture.
  assert.match(card('busy', 'live'), /data-board-card-peek-one="glyph"/);
});

test('rows are picture rows: the picture, else the glyph (a lock for a private thread), Only you, and who · when', () => {
  const pic = '/api/apps/garden/proposals/7/shots/0123456789abcdef0123456789abcdef?size=thumb';
  const rows = [
    {
      key: 'need:proposal:7', title: 'A vote with shots', app: garden, who: 'all', unread: 0,
      sub: { id: 'messages:ai.row.where', values: { project: garden.name, number: 7 } },
      pill: { id: 'messages:ai.pill.vote' }, href: '#app/garden/dev/changes/7', rootId: null, threadId: 7,
      at: '2026-11-30T10:00:00Z', pic, maker: { name: 'jo' },
    },
    {
      key: 'private:9', title: 'A private idea', app: club, who: 'me', unread: 0,
      sub: { id: 'messages:ai.row.privateDraft', values: { project: club.name } },
      pill: null, href: null, rootId: 9, threadId: null, at: '2026-11-30T10:00:00Z',
    },
  ];
  const html = lists({ rows, owed: 1 });
  const row = (title) => html.slice(html.lastIndexOf('<button', html.indexOf(title)), html.indexOf('</button>', html.indexOf(title)));
  assert.match(row('A vote with shots'), new RegExp(`data-ai-row-pic="shot"><img src="${pic.replace(/[?]/g, '\\?')}"`), 'its after still');
  assert.match(row('A vote with shots'), /data-ai-row-project=""><span[^>]*>Garden club<\/span><span[^>]*data-ai-line-number="">#7</, 'its project over its number');
  assert.match(row('A vote with shots'), new RegExp(`data-ai-line-why="">${message('messages:ai.row.whoWhen', { who: '@jo', when: '[^<]+' })}<`), 'who made it, then when');
  assert.match(row('A private idea'), /data-ai-row-pic="glyph"/, 'a private thread has no picture');
  assert.match(row('A private idea'), new RegExp(`data-ai-line-number="">${message('messages:ai.short.private')}<`), 'Only you where the number is');
  assert.match(row('A private idea'), new RegExp(`data-ai-line-why="">${message('messages:ai.row.whoWhen', { who: message('messages:ai.row.byYou'), when: '[^<]+' })}<`));
  // The narrow row (under 520px of list) keeps the project and number line.
  assert.match(row('A vote with shots'), /data-ai-line-where="">Garden club · #7</);
});

test('the lines: a thread is placed by the one set of rules (task-model.ts), off its facts (model.ts threadTask)', () => {
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const r = loadTsx('frontend/src/features/dev-board/list/task-model.ts');
  const card = (th) => r.cardOf(m.threadTask(th));
  assert.equal(card(thread(1, 'building')), 'progress');
  assert.equal(card(thread(2, 'stopped')), 'others', 'began and stalled: waits on somebody');
  assert.equal(card(thread(3, 'waiting_for_you', { who: 'jo' })), 'others');
  assert.equal(m.threadTask(thread(3, 'waiting_for_you', { who: 'jo' })).waitsOn, 'jo');
  assert.equal(card(thread(4, 'up_for_vote')), 'progress', 'a vote that is not yours to cast (or cast already) waits for approval');
  assert.equal(card(thread(5, 'reading', { work: { stage: 'reading', line: { code: 'waiting' } } })), 'others', 'nobody has started it');
  // Rule 2b: yours (filed, or being made by you) and nobody has started it, or it stalled: Needs you.
  assert.equal(card(thread(6, 'reading', { whoYou: true, work: { stage: 'reading', line: { code: 'waiting' } } })), 'needs');
  assert.equal(card(thread(7, 'stopped', { by: 'you' })), 'needs');
  assert.equal(card(thread(8, 'checking')), 'progress');
  assert.equal(m.threadTask(thread(8, 'going_live', { mergeHeld: true })).stage, 'merging', 'rule 15');
  assert.deepEqual({ ...m.threadTask(thread(9, 'up_for_vote', { votes: { yes: 2, need: 3 }, myVote: 'yes' })).vote }, { yes: 2, need: 3, mine: 'yes' });
});

test('Needs you cards and threads carry their picture and who made them', () => {
  const m = loadTsx('frontend/src/features/ai/model.ts');
  const url = (id, size) => `/api/apps/garden/proposals/7/shots/${id}${size ? `?size=${size}` : ''}`;
  const a = 'a'.repeat(32);
  const b = 'b'.repeat(32);
  const shots = {
    state: 'verified',
    claims: [{ id: 'c1', viewports: ['phone'] }],
    artifacts: [
      { storyId: 'c1', viewport: 'phone', side: 'base', variant: 'context', media: 'png', theme: 'light', url: url(b) },
      { storyId: 'c1', viewport: 'phone', side: 'head', variant: 'context', media: 'png', theme: 'dark', url: url(b) },
      { storyId: 'c1', viewport: 'phone', side: 'head', variant: 'context', media: 'png', url: url(a), sizes: [{ size: 'thumb', url: url(a, 'thumb') }] },
    ],
  };
  // 1 Dec 2026: the after screen in both modes: light in its small copy, and
  // the same screen's dark one (no small copy, so the still itself).
  assert.deepEqual(m.shotsPicture(shots), { light: url(a, 'thumb'), dark: url(b) }, 'the after screen, light and dark');
  assert.deepEqual(m.shotsPicture({ ...shots, artifacts: [shots.artifacts[0], shots.artifacts[2]] }), { light: url(a, 'thumb'), dark: null }, 'no dark copy: light only');
  assert.equal(m.shotsPicture({ ...shots, state: 'pending' }), null, 'only verified shots');
  assert.equal(m.shotsPicture({ ...shots, artifacts: [{ ...shots.artifacts[2], url: 'https://elsewhere.example/x.png', sizes: [] }] }), null, 'never another origin');
  assert.deepEqual(m.cardMaker('homeroom_bot'), { bot: true });
  assert.deepEqual(m.cardMaker('jo'), { name: 'jo' });
  assert.equal(m.cardMaker(null), null);
  assert.deepEqual(m.makerOf({ whoYou: true }), { you: true });
  const rows = m.needsYou([{ kind: 'proposal', id: 7, title: 'With shots', app: garden, author: 'jo', shots }], {
    private: [], needs: [thread(8, 'waiting_for_you', { pic: '/issue-images/12', whoBot: true })], next: [], waiting: [], live: [],
  });
  assert.deepEqual(rows[0].pic, { light: url(a, 'thumb'), dark: url(b) });
  assert.deepEqual(rows[0].maker, { name: 'jo' });
  assert.equal(rows[1].pic, '/issue-images/12');
  assert.deepEqual(rows[1].maker, { bot: true });
});

test('the server\'s pictures are same-origin, and its makers say the bot and you apart', () => {
  const w = require('../src/services/ai-work');
  const id = 'c'.repeat(32);
  const dk = 'd'.repeat(32);
  const shot = (sid, size) => `/api/apps/garden/proposals/7/shots/${sid}?size=${size}`;
  // 1 Dec 2026: a change's still is its light and dark pair, the row picks by the page's mode.
  assert.deepEqual(w.pictureOf({ slug: 'garden', change_id: 7, shot_pick: { light: id, lightRow: false, dark: null, darkRow: false }, request_image: '12' }),
    { light: shot(id, 'thumb'), dark: null }, 'the change\'s after still first; no dark copy, light in both modes');
  assert.deepEqual(w.pictureOf({ slug: 'garden', change_id: 7, shot_pick: { light: id, lightRow: true, dark: dk, darkRow: true }, request_image: '12' }),
    { light: shot(id, 'row'), dark: shot(dk, 'row') }, 'its row pictures, light and dark, where it has them');
  assert.deepEqual(w.pictureOf({ slug: 'garden', change_id: 7, shot_pick: { light: id, lightRow: true, dark: dk, darkRow: false } }),
    { light: shot(id, 'row'), dark: shot(dk, 'thumb') }, 'each mode in its own best copy');
  assert.deepEqual(w.pictureOf({ slug: 'garden', change_id: 7, shot_pick: { light: id, lightRow: true, dark: 'nope', darkRow: true } }),
    { light: shot(id, 'row'), dark: null }, 'a dark id that is not one is left out');
  assert.equal(w.pictureOf({ slug: 'garden', change_id: null, request_image: '12' }), '/issue-images/12', 'else the request\'s screenshot, one address in both modes');
  assert.equal(w.pictureOf({ slug: 'garden', change_id: 7, shot_pick: { light: 'not-an-id' }, request_image: 'x' }), null, 'nothing that is not an id');
  assert.deepEqual(w.whoOf({ change_id: 7, change_user: 3, change_author: 'homeroom_bot' }, 1, 3), { whoBot: true });
  assert.deepEqual(w.whoOf({ change_id: null, request_user: 1, request_author: 'me' }, 1, 3), { whoYou: true });
  assert.deepEqual(w.whoOf({ change_id: null, request_user: 5, request_author: 'jo' }, 1, 3), { who: 'jo' });
  assert.deepEqual(w.whoOf({ change_id: null, request_user: null, request_author: null }, 1, 3), {});
  // The SQL reads both, from the same places the Workshop's rows read them.
  // 1 Dec 2026: its row picture first (services/shots-row-picture.js), else its small copy.
  assert.match(w.THREADS_SQL, /a\.side = 'head' AND a\.variant = 'context' AND a\.media = 'png'\s+AND a\.theme = 'light' AND \(a\.thumb_width IS NOT NULL OR a\.row_width IS NOT NULL\)\s+ORDER BY \(a\.row_width IS NOT NULL\) DESC/);
  // 1 Dec 2026: and the dark copy of the same screen (same story and viewport).
  assert.match(w.THREADS_SQL, /a\.story_id = l\.story_id AND a\.viewport = l\.viewport\s+AND a\.side = 'head' AND a\.variant = 'context' AND a\.media = 'png'\s+AND a\.theme = 'dark'/);
  assert.match(w.THREADS_SQL, /regexp_match\(r\.body, '[^']*issue-images/);
});

test('the tab keeps which cards are open under a key of its own; the Workshop keeps its own', () => {
  const o = loadTsx('frontend/src/features/dev-board/list/open-cards.ts');
  assert.equal(o.BOT_TAB_KEY, 'aiTabCardsOpen');
  assert.equal(typeof o.botTabCards.useOpenCards, 'function');
  assert.equal(typeof o.botTabCards.setCardOpen, 'function');
  const src = read('frontend/src/features/dev-board/list/open-cards.ts');
  assert.match(src, /const workshop = cardsStore\(KEY\);/);
  assert.match(src, /export const botTabCards = cardsStore\(BOT_TAB_KEY\);/);
  const listsSrc = read(LISTS);
  assert.match(listsSrc, /botTabCards\.setCardOpen\(key, next\)/, 'the tab writes its own store');
  assert.doesNotMatch(listsSrc, /(?<!\.)\bsetCardOpen\(|import \{[^}]*\bsetCardOpen\b/, 'never the Workshop\'s');
});

test('the new Workshop lists your private threads about the project as Only you rows, in the card their state puts them in', () => {
  const src = read('frontend/src/features/dev-board/list/board-list.tsx');
  assert.match(src, /const onlyYou = \(line: Line\): Line => \(line\.done \|\| line\.kind === 'private' \|\| line\.kind === 'closed'\s*\? \{ \.\.\.line, project: '', ref: tm\('messages:ai\.short\.private'\), pic: null \}/);
  assert.match(src, /item\.line \? \[newWorkshop \? onlyYou\(/, 'a private thread in Needs you');
  assert.match(src, /const closedMine = newWorkshop && !filtering \? lines\.liveLines\.filter\(\(line\) => line\.kind === 'closed'\)/, 'one marked done this week in Done');
  assert.match(src, /pictures: newWorkshop,/, 'picture rows only with the new Workshop on');
});

test('AGENTS.md describes the tab as the cards', () => {
  const agents = read('AGENTS.md');
  assert.match(agents, /Homeroom bot tab is the new Workshop's list/);
});
