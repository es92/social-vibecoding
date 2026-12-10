'use strict';

// THE LIST BESIDE THE CHAT WHEREVER THERE IS ROOM FOR BOTH (iPhone Duo held
// sideways, 10 Dec 2026; frontend/src/features/dev-board/workshop/
// side-room.ts).
//
// The Workshop's List and the column beside it stood side by side only in a
// window of 1180px. An opened Duo held sideways, its rail folded, leaves the
// card about 800px and showed one at a time. The question is asked of the
// card's room now: from 1180px as always ('wide'); below it, from 768px,
// when the page's box beside the rail and the Duo's column leaves the card
// 700px ('compact', the List view only); otherwise one at a time.
//
// Run with: node --test tests/workshop-side-room.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, ROOT } = require('./lib/render-tsx');

const ROOM = 'frontend/src/features/dev-board/workshop/side-room.ts';
const WORKSHOP = fs.readFileSync(path.join(ROOT, 'frontend/src/features/dev-board/workshop/workshop.tsx'), 'utf8');

test('the room for a column beside the List: from 1180px, or a card of 700px from 768px', () => {
  const { sideRoomFor, WORKSHOP_SIDE_COMPACT_MIN } = loadTsx(ROOM);
  assert.equal(WORKSHOP_SIDE_COMPACT_MIN, 700);
  // A window of 1180px or more, whatever its page: as it always was.
  assert.equal(sideRoomFor({ wide: true, desktop: true, page: 400 }), 'wide');
  // A phone: one at a time.
  assert.equal(sideRoomFor({ wide: false, desktop: false, page: 900 }), null);
  // The page's box less the card's 20px of gaps, against the 700px.
  assert.equal(sideRoomFor({ wide: false, desktop: true, page: 720 }), 'compact');
  assert.equal(sideRoomFor({ wide: false, desktop: true, page: 719 }), null);
  // Measured in the built shell (the page's box is #app-content):
  const cases = [
    ['890px window, rail folded', 826, 'compact'],
    ['890px window, rail open', 646, null],
    ['opened Duo held sideways (951px, its 84px column), rail folded', 803, 'compact'],
    ['the same, rail open', 623, null],
    ['1024px window, rail open', 780, 'compact'],
    ['800px window, rail folded', 736, 'compact'],
    ['768px window, rail folded', 704, null],
  ];
  for (const [shape, page, want] of cases) {
    assert.equal(sideRoomFor({ wide: false, desktop: true, page }), want, shape);
  }
});

test('it is measured off the page\'s box beside the rail, and again as that box or the window changes', () => {
  const src = fs.readFileSync(path.join(ROOT, ROOM), 'utf8');
  assert.match(src, /document\.getElementById\('app-content'\)/);
  assert.match(src, /new ResizeObserver\(\(\) => onChange\(\)\)/, 'folding or opening the rail moves the answer');
  assert.match(src, /window\.addEventListener\('resize', onChange\);/);
  assert.match(src, /useSyncExternalStore\(subscribe, workshopSideRoom, \(\) => null\)/);
});

test('the Workshop takes the compact room on its List view only; the Board keeps the chat over it', () => {
  assert.match(WORKSHOP, /const sideRoom = useWorkshopSideRoom\(\);/);
  assert.match(WORKSHOP, /const listView = tab === 'all' && group === 'stage' && boardPrefs\.view === 'list';[\s\S]{0,600}const sideWide = sideRoom === 'wide' \|\| \(sideRoom === 'compact' && listView\);/);
  // The chat stands beside the List wherever `sideWide` does, as from 1180px.
  assert.match(WORKSHOP, /const chatBeside = listView && sideWide;/);
  assert.match(WORKSHOP, /data-ws-list-split=\{listView && sideWide \? '' : undefined\}/);
  assert.match(WORKSHOP, /data-ws-list-compact=\{listView && sideRoom === 'compact' \? '' : undefined\}/);
  // Nothing else in the Workshop asks the window alone any more.
  assert.doesNotMatch(WORKSHOP, /useMediaFlag\(WORKSHOP_SIDE_QUERY\)/);
});
