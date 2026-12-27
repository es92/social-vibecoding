'use strict';

// QA sweep 2026-09-24, shared polish: the smaller Leaderboard, Profile,
// Settings and notifications findings, each pinned where it lives.
//
//   Q34   Settings → Anthropic API key: spaces either side of the link
//   Q32c  Standings "done · View challenges" spacing; My history kind chips
//   Q30e  Profile header on a phone: the button drops under the name
//   Q30f  Notifications sheet: invites flow in the sheet, fold past three
//   Q24   Settings: the open section's sheet runs to the bottom of the screen
//
// Q17, Q21, Q25, Q28 and Q31 are pinned beside the code they touch
// (home-panels-*, challenge-*, standings-screen, overlay-scrim, native-kit,
// platform-ui and nav-recents tests).
//
// Run with: node --test tests/qa-sweep-shared-polish.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');
const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// Q34 pinned the spacing round the link in the Anthropic API key's note.
// That section went with people's own Anthropic keys (task 2275).

test('Q32c: the standings line reads "done · View challenges", spaced both sides', () => {
  const src = read('frontend/src/features/leaderboard/topochain-standings.tsx');
  const line = src.slice(src.indexOf('function ChallengeLine('), src.indexOf('function Cell('));
  // The whole line is one catalog message: the tally, the dot in its own
  // span (tag 0) and the link (tag 1).
  assert.match(line, /id=\{line\.done == null \? 'leaderboard:standings\.viewChallenges' : 'leaderboard:standings\.challengesDone'\}/);
  assert.equal(message('leaderboard:standings.challengesDone', { done: 3, count: 9 }),
    '3 of 9 challenges done <0>· </0><1>View challenges →</1>', 'the space before the dot, and the one after it inside the dot\'s own span');
  assert.equal(message('leaderboard:standings.viewChallenges'), '<0>· </0><1>View challenges →</1>');
  assert.match(line, /components=\{\[\s*<span className="text-zinc-500 dark:text-zinc-500" \/>,\s*<button/,
    'the dot\'s own span, then the button');
});

test('Q32c: My history names a proposal\'s kind in words, never the column value', () => {
  const had = Object.prototype.hasOwnProperty.call(global, 'window');
  const saved = global.window;
  global.window = {};
  global.PlatformI18n = englishPlatformI18n();
  try {
    loadTsx('frontend/src/features/leaderboard/leaderboard.js');
    const { Leaderboard } = global.window;
    assert.ok(Leaderboard && typeof Leaderboard._kindLabel === 'function');
    assert.deepEqual(
      ['secret_change', 'rename', 'close_issue', 'featured_illustration', 'maintenance_campaign']
        .map((k) => Leaderboard._kindLabel(k)),
      ['Secret change', 'Rename', message('leaderboard:kudos.history.kind.closeIssue'), 'Featured illustration', 'Maintenance campaign']);
    assert.equal(Leaderboard._kindLabel('brand_new_kind'), 'Brand new kind', 'a newer kind still reads as words');
    assert.equal(Leaderboard._kindLabel(''), '');
    // Every governance kind the server knows has a label of its own.
    const kinds = [...read('src/workflow/rules/governance-kinds.ts')
      .matchAll(/^ {2}'([a-z_]+)',$/gm)].map((m) => m[1]);
    assert.ok(kinds.length >= 5);
    for (const kind of kinds) {
      assert.ok(Object.prototype.hasOwnProperty.call(Leaderboard._KIND_LABELS, kind), `${kind} has a label`);
    }
    const lb = read('frontend/src/features/leaderboard/leaderboard.js');
    assert.match(lb, /tone: 'sky', text: Leaderboard\._kindLabel\(it\.issue\.kind\)/);
  } finally {
    if (had) global.window = saved;
    else delete global.window;
  }
});

test('Q30e: on a phone the Edit button drops under the name, lined up with it', () => {
  const src = read('frontend/src/features/profile/profile-view.tsx');
  const at = src.indexOf('function IdentityCard(');
  const card = src.slice(at, src.indexOf('</Button>', at));
  assert.match(card, /<div className="flex flex-col gap-3 sm:flex-row sm:items-center">/,
    'stacked below sm, one row from sm up');
  // The button's place is its group's now (request 7217): Edit profile, Admin
  // and Sign out together.
  assert.match(card, /<div id="profile-id-actions" className="flex flex-wrap items-center gap-2 self-start ms-\[68px\] sm:self-auto sm:ms-0">/,
    'under the text column: the 56px avatar plus the 12px gap, at the start edge');
  assert.match(card, /font-bold break-words line-clamp-2">\{identity\.name\}/,
    'a long name wraps to two lines rather than losing its end');
  assert.doesNotMatch(card, /font-bold truncate/);
});

test('Q30f: invites scroll with the sheet and fold past three behind "Show N more"', () => {
  const { visibleInvites, INVITES_SHOWN, INVITES_FOLD_AFTER } = loadTsx('frontend/src/features/notifications/notifications-list.tsx');
  assert.equal(INVITES_SHOWN, 2);
  assert.equal(INVITES_FOLD_AFTER, 3);
  const list = (n) => Array.from({ length: n }, (_, i) => i + 1);
  assert.deepEqual(visibleInvites(list(3), false), { shown: [1, 2, 3], hidden: 0 },
    'three fit: folding one would take the room it saves');
  assert.deepEqual(visibleInvites(list(5), false), { shown: [1, 2], hidden: 3 });
  assert.deepEqual(visibleInvites(list(5), true), { shown: list(5), hidden: 0 }, 'opened: all of them');
  assert.deepEqual(visibleInvites([], false), { shown: [], hidden: 0 });

  const src = read('frontend/src/features/notifications/notifications-list.tsx');
  // The ref keeps the section's height for its loading placeholder.
  assert.match(src, /<div ref=\{invitesRef\} id="notifications-invites" className="shrink-0">/,
    'no scroller of its own inside the sheet\'s scroller (it was overflow-y-auto max-h-48)');
  assert.match(src, /\{t\('notifications:invite\.showMore', \{ count: hiddenInvites \}\)\}/);
  assert.equal(message('notifications:invite.showMore', { count: 1 }), 'Show 1 more invite');
  assert.equal(message('notifications:invite.showMore', { count: 3 }), 'Show 3 more invites');
  assert.match(src, /const \[invitesOpen, setInvitesOpen\] = useState\(false\);/);
});

test('Q24, then #121: the open section\'s sheet hugs its content, on rounded corners', () => {
  const css = read('public/css/app.css');
  const sheet = css.slice(css.indexOf('.settings-sheet {'), css.indexOf('}', css.indexOf('.settings-sheet {')));
  assert.doesNotMatch(sheet, /min-height/, 'no fixed 60vh box that ends mid-screen');
  assert.match(css, /html\[data-browser-scroller="settings-screen"\] #settings-screen:has\(#settings-section-content:not\(\.hidden\)\) \{\n  flex: 1 0 auto;\n\}/,
    'on a phone the strip fills the screen instead of stopping at its content');
  // Phone review #121 (23 Nov 2026): a short pane was a card from the top bar
  // to behind the tab bar, mostly empty, with its foot cut off.
  assert.match(css, /#settings-content-col > \.settings-sheet \{\n  flex: 0 0 auto;\n  border-end-end-radius: 1\.75rem;\n  border-end-start-radius: 1\.75rem;\n\}/,
    'the sheet is as tall as what it holds, with a rounded foot, and does not run under the tab bar');
  // Scoped to an open section: the phone's level-1 menu keeps its layout.
  for (const sel of ['#settings-screen:not(.hidden):has(', '#settings-root:has(', '#settings-content-col:has(']) {
    assert.ok(css.includes(`${sel}${sel.startsWith('#settings-content-col') ? '> ' : ''}#settings-section-content:not(.hidden))`),
      `${sel} is scoped to an open section`);
  }
  // The sheet is still the lift's session plane; its foot is rounded here.
  const island = read('frontend/src/features/settings/index.tsx');
  assert.match(island, /<div id="settings-section-content" className="settings-sheet dc-lift dc-lift-session">/);
});
