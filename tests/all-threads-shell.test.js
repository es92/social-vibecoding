'use strict';

// ONE WORKSHOP SHELL (10 Dec 2026). All workshop threads (#homeroom-bot,
// frontend/src/features/ai/index.tsx) is a project's Workshop with every
// project in it, drawn by the Workshop's own pane (dev-board/list/list-pane.tsx),
// title line (dev-board/workshop/workshop-head.tsx ListHeadHero) and chat
// column (dev-board/list/beside-chat.tsx), and by the Workshop's own CSS: a
// rule that draws the Workshop's List from inside the project's page carries
// a twin selector for the bot page's root, of the same weight, in the same
// rule. This file holds the two pages to that, so a change to the
// Workshop's list reaches both, and a new rule for it cannot leave the bot
// page behind.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

/** The project page's host, as a List rule names it, and the bot page's twin of the same weight. */
const HOSTS = [
  ['#dev-body #dev-workshop#dev-workshop ', '#ai-screen#ai-screen#ai-screen '],
  ['#dev-workshop#dev-workshop ', '#ai-screen#ai-screen '],
  ['#dev-workshop ', '#ai-screen '],
];

/** Pure: the bot page's twin of a Workshop List selector, or null when it is not one. */
function twinOf(part) {
  const host = /(#dev-body #dev-workshop#dev-workshop|#dev-workshop#dev-workshop|#dev-workshop) (\.dev-ws(?:\[[^\]]*\])+)/.exec(part);
  if (!host) return null;
  const attrs = host[2];
  if (/data-ws-tab(?:="(?:status|needs|bot)"|\^=)/.test(attrs)) return null;
  if (!/data-ws-tab="all"|data-ws-new|data-ws-headcard|data-ws-view="list"/.test(attrs)) return null;
  // The Board's own parts are not the List's.
  if (/kanban(?!-search|-filters-btn|-filterbar|-active-chips)|dev-ws-themes|dev-ws-sort|dev-ws-viewbar|dev-ws-front-private|data-ws-private-page/.test(part)) return null;
  const [, to] = HOSTS.find(([from]) => part.slice(host.index).startsWith(from));
  return (part.slice(0, host.index) + to + part.slice(host.index + host[1].length + 1))
    .replace(/#dev-board-list/g, '#ai-board-list')
    .replace(/#dev-kanban-search/g, '#ai-search-input')
    .replace(/#dev-kanban-filters-btn/g, '#ai-filters-btn')
    .replace(/#dev-actions, #dev-kanban-filterbar, #dev-filter-row/g, '#dev-actions, #dev-kanban-filterbar, #dev-filter-row, [data-ai-tools]');
}

test('every rule that draws the Workshop\'s List from its page draws All workshop threads\' too, with the same weight', () => {
  // (The sheet's one stray brace, after the Members modal's status line, as the other parsing suites drop it.)
  const root = postcss.parse(read('public/css/app.css').replace('#f87171; } }', '#f87171; }'));
  let twins = 0;
  const missing = [];
  root.walkRules((rule) => {
    const parts = postcss.list.comma(rule.selector).map((p) => p.replace(/\s+/g, ' ').trim());
    for (const part of parts) {
      const twin = twinOf(part);
      if (!twin) continue;
      if (parts.includes(twin)) twins += 1;
      else missing.push(part);
    }
  });
  assert.deepEqual(missing, [], 'a Workshop List rule with no #ai-screen twin: add the twin to the same rule (its selector, with the host swapped as HOSTS says)');
  assert.ok(twins > 100, `the rules found (${twins}) are the Workshop's List's`);
});

test('the two pages draw one pane, one title line and one chat column', () => {
  const pane = read('frontend/src/features/dev-board/list/list-pane.tsx');
  assert.match(pane, /<section className="dev-ws-pane" data-ws-pane="" \{\.\.\.marks\}>\s*\{hero\}\s*<div className="dev-ws-pane-head">\s*<div className="dev-ws-allbar" data-ws-allbar="">\{bar\}<\/div>/);
  const workshop = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  const bot = read('frontend/src/features/ai/lists.tsx');
  for (const [name, src] of [['the Workshop', workshop], ['All workshop threads', bot]]) {
    assert.match(src, /<ListPane\b/, `${name} draws the pane`);
    assert.doesNotMatch(src, /<section className="dev-ws-pane"|className="dev-ws-allbar"/, `${name} draws no pane of its own`);
  }
  // The title line: the Workshop's project, or All projects with its picker.
  const head = read('frontend/src/features/dev-board/workshop/workshop-head.tsx');
  assert.match(head, /export function ListHeadHero\(/);
  assert.match(head, /<ListHeadHero\s+tile=/, 'the Workshop\'s');
  assert.match(read('frontend/src/features/ai/all-projects-head.tsx'), /<ListHeadHero\s+tile=/, 'and All workshop threads\'');
  // The chat: the Workshop's column, the bot page's own chat and addresses in it.
  const index = read('frontend/src/features/ai/index.tsx');
  assert.match(index, /import \{ BesideChat, type ChatAt \} from '\.\.\/dev-board\/list\/beside-chat';/);
  assert.match(index, /<BesideChat\s+botId=\{botId!\}\s+slug=\{null\}\s+host=\{AI_CHAT_HOST\}\s+preset=\{restingPreset\}\s+list=\{AI_LIST_ROOT\}\s+at=\{at\}\s+over=\{!chatBeside\}\s+\/>/);
  // Beside the list where the Workshop's List has room for it (side-room.ts:
  // from 1180px, or compact in a card of 700px), over it elsewhere; the room
  // measured off this page's own box, since #app-content is not drawn here.
  assert.match(index, /const sideRoom = useSideRoomOf\(aiRoomBox\);\s*const sideWide = sideRoom === 'wide' \|\| sideRoom === 'compact';/, 'beside the list where the Workshop has room for it, over it elsewhere');
  assert.match(index, /data-ws-list-compact=\{visible && sideRoom === 'compact' \? '' : undefined\}/);
  assert.match(read('frontend/src/features/dev-board/workshop/side-room.ts'), /export function useSideRoomOf\(box: RoomBox\): WorkshopSideRoom \{/);
  assert.match(read('public/css/app.css'), /html:root body:has\(> #ai-screen:not\(\.hidden\) > \.dev-ws\[data-ws-tab="all"\]\[data-ws-view="list"\]\[data-ws-list-compact\]\) \{\n\s+--dev-ws-side-list-w: clamp\(260px, calc\(\(var\(--platform-usable-w\) - var\(--ws-card-gap-start\) - var\(--ws-card-gap-end\)\) \* 0\.36\), 300px\) !important;/, 'its compact List is the Workshop\'s');
  // The root is the Workshop's List, its view and split only while the page is up.
  assert.match(index, /className="dev-ws"\s+data-ws-tab="all"[\s\S]*?data-ws-view=\{visible \? 'list' : undefined\}/);
});

test('the twin of a List rule swaps the host and keeps the weight', () => {
  assert.equal(twinOf('html:root #dev-workshop .dev-ws[data-ws-tab="all"] .dev-ws-allbar'), 'html:root #ai-screen .dev-ws[data-ws-tab="all"] .dev-ws-allbar');
  assert.equal(
    twinOf('html:root body #dev-body #dev-workshop#dev-workshop .dev-ws[data-ws-tab="all"][data-ws-view="list"] #dev-board-list .ai-lists'),
    'html:root body #ai-screen#ai-screen#ai-screen .dev-ws[data-ws-tab="all"][data-ws-view="list"] #ai-board-list .ai-lists',
  );
  assert.equal(twinOf('html:root #dev-workshop .dev-ws[data-ws-tab="status"] .dev-ws-hero'), null, 'the Hub is the project\'s alone');
  assert.equal(twinOf('#dev-kanban .dev-kanban-col'), null);
});

test('the bot page\'s own shell is gone: no file, store, key, rule or word of it is left', () => {
  // 10 Dec 2026: All workshop threads is the Workshop's page, so its own
  // shell (a docked column and its widths, a list it could put away, a phone
  // drawer and its Ask bar, a column that waited beside New chat) was removed
  // in the same change that mounted it on the Workshop's.
  for (const gone of [
    'frontend/src/features/ai/phone-drawer.tsx', 'frontend/src/features/ai/new-chat-bar.ts',
    'frontend/src/features/ai/live-column.ts', 'frontend/src/features/messages/live-start-pane.tsx',
  ]) assert.ok(!fs.existsSync(path.join(__dirname, '..', gone)), gone);
  const listClosed = read('frontend/src/features/ai/list-closed.ts');
  assert.doesNotMatch(listClosed, /setListClosed|setDocked|readListClosed|listLayout/, 'only whose list a head brings back is left');
  const resize = read('frontend/src/features/side-panel/resize.ts');
  assert.doesNotMatch(resize, /AI_MAIN_WIDTH_KEY|AI_PREVIEW_COLUMN_WIDTH_KEY|AI_PREVIEW_WIDTH_KEY|AI_LIVE_|AI_LIST_CLOSED_KEY|aiPageUp/);
  assert.doesNotMatch(read('frontend/src/features/ai/detail.ts'), /setDetailOwner|claimDetail|holdDetail|takeHeldDetail/);
  assert.doesNotMatch(read('frontend/src/features/messages/new-thread.tsx'), /LiveStartBeside|LiveStartReopen|liveStartStore|liveOpeningStore/);
  assert.doesNotMatch(read('frontend/src/features/side-panel/controller.ts'), /LIST_HIDDEN_CLASS|showList/);
  const css = read('public/css/app.css');
  for (const token of ['[data-ai-docked]', '.ai-drawer', '.ai-askbar', '#ai-main-pane', '[data-ai-list-closed]', '[data-ai-live-wait]',
    '[data-ai-hero]', '.ai-screen-body', '[data-ai-open]', '[data-ai-preview="three"]', '#ai-main-divider', '#ai-preview-divider',
    '--ai-main-w', '--ai-room:', '--ai-edge:', '--ai-list-min', 'side-panel-list-hidden']) {
    assert.ok(!css.includes(token), `${token} is drawn nowhere`);
  }
});
