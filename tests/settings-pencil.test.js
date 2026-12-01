// The head's pencil (1 Dec 2026): a project's Settings & rules, opened at
// once from the first line of a list's head, right after its project chip.
// It is the ⋯'s own panel (actions-row.tsx DevPlusMenu, `direct`), not a
// second copy, and it draws on the new Workshop's List and on the Homeroom bot
// tab while exactly one project is picked.
//
// Run with: node --test tests/settings-pencil.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PENCIL = read('frontend/src/features/dev-board/settings-pencil.tsx');
const ROW = read('frontend/src/features/dev-board/actions-row.tsx');
const WORKSHOP = read('frontend/src/features/dev-board/workshop/workshop.tsx');
const LISTS = read('frontend/src/features/ai/lists.tsx');
const VIEW = read('public/js/app-view.js');
const CSS = read('public/css/app.css');

test('one catalog entry names the pencil, with the project as a named parameter', () => {
  assert.equal(message('project:menu.settings.pencil', { project: 'Homeroom' }), 'Settings & rules for Homeroom');
  assert.match(ROW, /aria-label=\{t\('project:menu\.settings\.pencil', \{ project: direct\.name \}\)\}\s+title=\{t\('project:menu\.settings\.pencil', \{ project: direct\.name \}\)\}/);
  assert.match(ROW, /<DraftEditIcon className="dev-ws-pencil-glyph" aria-hidden="true" \/>/);
  // Its panel is headed by its title, the project named under it on the bot
  // tab; the back row is the ⋯'s alone, and so is Leave (not a setting).
  assert.match(ROW, /<span data-plus-heading-title="">\{t\('project:menu\.settings\.heading'\)\}<\/span>/);
  assert.match(ROW, /\{direct\.showName \? <span data-plus-heading-sub="">\{direct\.name\}<\/span> : null\}/);
  assert.match(CSS, /html:root \.dev-ws-pencil-menu \[data-plus-back\] \{ display: none; \}/);
  assert.match(PENCIL, /onLeave=\{null\}/);
  assert.match(LISTS, /name=\{onlyPicked\.name \|\| onlyPicked\.slug\} showName \/>/);
});

test('the pencil renders the ⋯’s own panel, without its first list and without its ids', () => {
  assert.match(PENCIL, /<DevPlusMenu\s+direct=\{direct\}/);
  assert.match(ROW, /\{direct \? null : \(<>/, 'the first list is the ⋯’s alone');
  // The hub's ⋯ keeps its ids: the pencil's copy takes them off as it mounts.
  assert.match(ROW, /for \(const el of \[panel, \.\.\.Array\.from\(panel\.querySelectorAll\('\[id\]'\)\)\]\) el\.removeAttribute\('id'\);/);
  assert.match(ROW, /const attachPanel = \(panel: HTMLDivElement \| null\) => \{/);
  assert.match(ROW, /ref=\{attachPanel\}/);
  // The rows `_wirePlusMenu` binds on the ⋯ act for the pencil's project.
  assert.match(ROW, /const DIRECT_ACTS = new Set\(\['members', 'rename', 'app-settings', 'domain', 'secrets', 'fork', 'topics'\]\);/);
  assert.match(PENCIL, /if \(key === 'topics'\)|key === 'app-settings'/);
  // The back closes it and hands focus back: there is no first list.
  assert.match(ROW, /if \(row\.hasAttribute\('data-plus-back'\)\) \{\s+e\.stopPropagation\(\);\s+pencilRef\.current\?\.focus/);
});

test('wide it is a dropdown under the pencil; under 768px the + menu’s Settings & rules sheet', () => {
  assert.match(ROW, /window\.matchMedia\('\(max-width: 767\.98px\)'\)/);
  assert.match(ROW, /title: tChanges\('changes:board\.plusMenu\.settingsTitle'\),\s+cancelLabel: tCore\('core:common\.close'\),\s+actions: sheetRows\(rows\),/);
  // The sheet's rows come from the same mapper the ⋯'s sheets use.
  assert.match(VIEW, /_plusSheetActions\(nodes\) \{/);
  assert.match(VIEW, /const sheetActions = AppView\._plusSheetActions;/);
  // Escape and a press outside close it.
  assert.match(ROW, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); back\(\); return; \}/);
  assert.match(ROW, /document\.addEventListener\('pointerdown', onDown, true\);/);
});

test('it sits right after the project chip on both heads, the bot tab’s with one project picked', () => {
  const ws = WORKSHOP.slice(WORKSHOP.indexOf('<ListSwitch'));
  assert.ok(ws.indexOf('<SettingsPencil') > 0 && ws.indexOf('<SettingsPencil') < ws.indexOf('<NewChatButton'), 'after the switch, before New chat');
  assert.match(WORKSHOP, /\{newWorkshop && group === 'stage' && listView && slug && signedInViewer\(\) \? \(\s+<SettingsPencil slug=\{slug\} name=\{projectName\} \/>/);
  const head = LISTS.slice(LISTS.indexOf('data-ai-project-more=""'));
  assert.ok(head.indexOf('<SettingsPencil') < head.indexOf('{newChat}'));
  assert.match(LISTS, /\{onlyPicked \? <SettingsPencil slug=\{onlyPicked\.slug\} name=\{onlyPicked\.name \|\| onlyPicked\.slug\} showName \/> : null\}/);
});

test('whoever can open Settings & rules from the ⋯ sees it; signed out or read-only, nobody', () => {
  assert.match(PENCIL, /if \(!slug \|\| !win\(\)\?\.App\?\.user \|\| !app \|\| app\.can_collaborate === false\) return null;/);
});

test('the pencil’s panel wears the hub ⋯’s own look, one block for both', () => {
  assert.match(CSS, /html:root :is\(#dev-workshop \.dev-ws-hero-summary :is\(#dev-plus-menu\), \.dev-ws-pencil-menu > \[data-plus-direct\]\) \{\s+width: 19rem;/);
  assert.match(CSS, /html:root :is\(#dev-workshop \.dev-ws-hero-summary :is\(#dev-plus-menu\), \.dev-ws-pencil-menu > \[data-plus-direct\]\) :is\(button, a\) > svg:first-child \{/);
  assert.ok(!/html:root(:where\([^)]*\))? #dev-workshop \.dev-ws-hero-summary :is\(#dev-plus-menu\)/.test(CSS), 'no rule of the look left scoped to the hub alone');
  assert.match(ROW, /panel\.classList\.remove\('hidden'\);/);
});

test('a 38px circle with the head’s hairline, the quiet fill under a pointer, the sky tint while open', () => {
  assert.match(CSS, /width: 38px; height: 38px; min-width: 38px;[^}]*border-radius: 9999px;[^}]*box-shadow: inset 0 0 0 1px var\(--app-sheet-line\)/);
  assert.match(CSS, /html:root \.dev-ws-pencil:hover \{ background-color: var\(--one-quiet\); \}/);
  assert.match(CSS, /\.dev-ws-pencil\[aria-expanded="true"\] \{ background-color: var\(--one-sky-tint\); color: var\(--one-sky-ink\); \}/);
});

test('beside the pencil the switch hugs its content and only shrinks, never stretches', () => {
  // An intrinsic keyword is not allowed inside min(): `min(14rem, max-content)`
  // was dropped, and flex-grow stretched the chip past its ⌄.
  const rule = CSS.match(/\.dev-ws-allbar:has\(> \[data-ws-settings-pencil\]\) > \.dev-ws-switch \{([^}]*)\}/);
  assert.ok(rule, 'the switch has its rule beside the pencil');
  assert.match(rule[1], /flex: 1 1 0; min-width: 72px;/);
  assert.match(rule[1], /max-width: fit-content;/);
  assert.doesNotMatch(rule[1], /min\([^)]*max-content/);
  assert.match(CSS, /\.dev-ws-allbar:has\(> \[data-ws-settings-pencil\]\) > \.dev-ws-switch \.dev-ws-switch-name \{\s*max-width: 12rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
});
