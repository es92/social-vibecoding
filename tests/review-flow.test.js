'use strict';

// The Needs you review flow (frontend/src/features/review-flow/), what every
// Needs you draws now, in the tab.
//
// What is pinned, and each is a way it can be quietly wrong:
//
//   1. THE SWITCH. Off until a person turns it on, kept where the screen
//      reads it, painted and saved by Settings through its bridge, and the
//      Communities tab draws the new flow only while it is on.
//   2. THE PICTURES' MATHS. The title shot crops the after side to what
//      changed; the slider places BOTH sides with one placement, so a seam
//      never moves what it compares; the seam resists past an edge and
//      settles softly on the edges of what changed.
//   3. THE RUN AND THE VOTE. No feed: the page opens on the first change,
//      under its own light bar (Back, the title, ⌄), whose ⌄, title or line
//      opens the change in full; Back always leaves the run. Votes go
//      through the platform's castVote with the epoch; a No counts in one
//      tap and may carry a line after; your own answer again goes through
//      retractVote; Next moves to the next change without a vote and
//      carries how many still wait; Done on the last one shows the run's
//      end.
//   4. THE COPY. Every message the flow asks for exists in English.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const model = loadTsx('frontend/src/features/review-flow/model.ts');
const compare = loadTsx('frontend/src/features/review-flow/compare.tsx');
const sheet = loadTsx('frontend/src/features/review-flow/vote-sheet.tsx');

const SCREEN = {
  viewport: 'mobile',
  width: 390,
  before: { url: '/api/apps/a/proposals/1/shots/' + 'a'.repeat(32), height: 844 },
  after: { url: '/api/apps/a/proposals/1/shots/' + 'b'.repeat(32), height: 900 },
  regions: [{ n: 1, b: [20, 300, 200, 40], a: [20, 300, 240, 60] }],
};

function feedItem(over = {}) {
  return {
    kind: 'proposal', id: 41, title: 'Unused invite links say so plainly',
    summary: '**A link** nobody used reads "No one joined yet".', author: 'ines',
    number: 4827, epoch: 3, at: '2026-10-19T10:00:00Z', yes: 1, no: 0,
    shots: { state: 'verified' }, visuals: null,
    app: { slug: 'homeroom', name: 'Homeroom', icon_url: null, icon_emoji: null },
    ...over,
  };
}

// ── 2. The pictures' maths ──────────────────────────────────────────────

test('feed items become review items: plain summary, shaped screens, phone first, ground by size', () => {
  const desktop = { ...SCREEN, viewport: 'desktop', width: 1280 };
  const shape = () => ({ screens: [desktop, SCREEN], protected: true });
  const [item] = model.toReviewItems([feedItem({ staging_url: 'https://preview.example/x' })], shape);
  assert.equal(item.key, 'proposal:41');
  assert.equal(item.summary, 'A link nobody used reads "No one joined yet".');
  assert.deepEqual(item.screens.map((s) => s.viewport), ['mobile'], 'a phone screen wins when there is one');
  assert.equal(item.ground, model.GROUNDS.quiet, 'one changed spot is quiet');
  assert.equal(item.stagingUrl, 'https://preview.example/x');
  assert.equal(item.epoch, 3);

  const many = { ...SCREEN, regions: [SCREEN.regions[0], SCREEN.regions[0]] };
  assert.equal(model.groundFor([many]), model.GROUNDS.notable);
  assert.equal(model.groundFor([SCREEN, SCREEN]), model.GROUNDS.loud, 'several screens are loud');

  const [gov] = model.toReviewItems([feedItem({ kind: 'governance', shots: null })], () => { throw new Error('not shaped'); });
  assert.equal(gov.kind, 'governance');
  assert.deepEqual(gov.screens, []);
  assert.equal(gov.stagingUrl, null);

  const [legacy] = model.toReviewItems([feedItem({ shots: null, visuals: {} })], () => ({ before: 'c'.repeat(32), after: 'd'.repeat(32) }));
  assert.deepEqual(legacy.pair, { before: '/visuals/' + 'c'.repeat(32), after: '/visuals/' + 'd'.repeat(32) });
});

test('everything the read holds is a card: what is not voted on here has one button that opens its page', () => {
  const thread = (over = {}) => ({
    threadId: 60, number: 48, kind: 'work', title: 'Remind members', app: { slug: 'homeroom', name: 'Homeroom', icon_url: null, icon_emoji: null }, change: null,
    href: '#app/homeroom/dev/issues/48', group: 'needs', at: null, whoYou: true,
    work: { stage: 'waiting_for_you', why: 'plan', reason: null, line: null, since: null, words: { stage: { id: 'core:work.why.plan' } } }, ...over,
  });
  const handed = (over) => thread({ work: { ...thread().work, why: 'decide', words: null, ...over } });
  const card = (kind, over) => feedItem({ kind, shots: null, summary: null, author: null, epoch: null, ...over });
  const read = [
    card('proposal', { id: 1, author: 'jo' }),
    card('governance', { id: 9, title: 'Rename the app to Recipe Box', number: null, decision: { kind: 'rename' } }),
    // #6439: a vote to close a request is cast on its card.
    card('governance', { id: 24, title: 'Close it', number: null, decision: { kind: 'close_issue', issueNumber: 7 } }),
    card('ballot', { id: 12, title: 'x', number: 4, ballot: { number: 3, title: 'Which sign-in screen should go live?', options: [{ id: 1, title: 'A', author: 'jo' }, { id: 2, title: 'B', author: null }], close: null } }),
    card('question', { id: 15, title: 'Who is it for?', number: 7, request: { number: 7, title: 'A sign-up sheet' } }),
    card('thread', { id: 60, title: 'Remind members', number: 48, thread: thread() }),
    card('thread', { id: 61, number: 48, thread: thread({ work: { ...thread().work, words: { stage: { id: 'core:work.why.question' } } } }) }),
    card('thread', { id: 62, number: 48, thread: handed({ cause: 'operator_work' }) }),
    card('thread', { id: 63, number: 48, thread: handed({ cause: 'wrong_project' }) }),
    card('thread', { id: 64, number: 48, thread: handed({ why: 'already_works' }) }),
    card('thread', { id: 65, number: 48, thread: handed({ stage: 'stopped', why: null, reason: 'build_failed' }) }),
    card('thread', { id: 66, number: 48, thread: thread({ fixYours: true, change: { id: 5, number: 512 }, work: { ...thread().work, stage: 'checking', why: null } }), fix: { checks: { failed: 2, total: 14 } } }),
    card('proposal', { id: 41, number: 77, waitingOn: ['conflict'] }),
    card('mention', { id: 67, number: 31, named: { threadId: 67, number: 31, kind: 'work', title: 'Route', app: thread().app, change: null, href: '#app/homeroom/dev/issues/31', at: null, by: 'maria', messageId: 90 } }),
    card('plan', { id: 3, number: null, plan: { rootId: 41, messageId: 43 } }),
    card('governance', { id: 30, title: 'No project here', app: null }),
    // Nothing says what this one asks: no card, and never one with Yes and No.
    card('thread', { id: 68, title: 'With no thread on it' }),
  ];
  const items = model.toReviewItems(read, () => null);
  const seen = items.map((it) => [it.key, it.task ? message(it.task.action) : 'its vote', it.task ? it.task.href : null]);
  assert.deepEqual(seen, [
    ['proposal:1', 'its vote', null],
    ['governance:9', 'Vote', '#app/homeroom/dev/governance/9'],
    ['governance:24', 'its vote', null],
    ['ballot:12', 'Choose a version', '#app/homeroom/dev/issues/3'],
    ['question:15', 'Reply', '#app/homeroom/dev/issues/7'],
    ['thread:60:plan', 'Review plan', '#app/homeroom/dev/issues/48'],
    ['thread:61:plan', 'Reply', '#app/homeroom/dev/issues/48'],
    ['thread:62:decide', 'Take a look', '#app/homeroom/dev/issues/48'],
    ['thread:63:decide', 'Close it', '#app/homeroom/dev/issues/48'],
    ['thread:64:already_works', 'Confirm it works', '#app/homeroom/dev/issues/48'],
    ['thread:65:build_failed', 'Restart build', '#app/homeroom/dev/issues/48'],
    ['thread:66:fix', 'Fix it', '#app/homeroom/dev/issues/48?fix=5'],
    ['fix:41', 'Fix it', '#app/homeroom/dev/changes/77'],
    ['mention:67', 'Reply', '#app/homeroom/dev/issues/31'],
    ['plan:3', 'Review plan', '#workshop/thread/41/m/43'],
  ], 'in the order of the read, and none without a project or a thing to do');
  const by = new Map(items.map((it) => [it.key, it]));
  const says = (key) => { const { id, values } = by.get(key).task.summary; return message(id, values); };
  assert.equal(says('thread:66:fix'), "Your change can't go to a vote yet: 2 of its 14 checks are failing.");
  assert.equal(says('fix:41'), "Your change is approved, but it can't go live: it conflicts with main.");
  assert.equal(says('mention:67'), 'maria mentioned you.');
  assert.equal(by.get('mention:67').task.reveal, 90, 'its page opens at the message');
  assert.equal(by.get('mention:67').task.dismiss, 67, 'and it can be waved off');
  assert.equal(items.filter((it) => it.task && it.task.dismiss).length, 1, 'nothing else can');
  assert.equal(by.get('question:15').title, 'A sign-up sheet', 'a question is called by its request');
  assert.deepEqual(by.get('question:15').task.box, { kind: 'said', text: 'Who is it for?' }, 'and is said in its box');
  assert.equal(by.get('ballot:12').title, 'Which sign-in screen should go live?');
  assert.equal(by.get('plan:3').task.talk, null, 'a private thread has no discussion to open but itself');
  assert.equal(by.get('governance:24').request, 7, '#6439: the review item knows the request its vote would close');
  assert.equal(by.get('governance:9').request, null, 'a rename has no request');
  // The card's row: one main button, a link, between Back and Skip.
  const html = sheetHtml({ item: by.get('thread:60:plan') });
  assert.match(html, /data-rf-prev=""[\s\S]*data-rf-one=""><a class="rf-vote-btn rf-vote-yes" href="#app\/homeroom\/dev\/issues\/48" data-rf-act=""><span>Review plan<\/span><\/a>[\s\S]*data-rf-skip=""/);
  assert.doesNotMatch(html, /data-rf-vote=/, 'no Yes and No');
});

test('what a card is about is drawn as text, and only when there is something stored to show', () => {
  const { TaskBox } = loadTsx('frontend/src/features/review-flow/task-box.tsx');
  const html = (box) => renderToHtml(createElement(TaskBox, { box }));
  const plan = html({ kind: 'plan', lines: [{ n: 1, text: '**Add** a reminder' }, { n: null, text: 'Only you see it' }, { n: 2, text: '<img src=x onerror=alert(1)>' }], more: 2 });
  assert.match(plan, /data-rf-box="plan"/);
  assert.match(plan, />Add a reminder</);
  assert.match(plan, /&lt;img src=x onerror=alert\(1\)/, 'never as markup');
  assert.match(plan, />2 more</);
  // Numbered as the plan's own page is: the note in the middle has none.
  assert.match(plan, /rf-box-n" aria-hidden="true">1<[\s\S]*<li class="rf-box-line"><span class="rf-box-words"><span class="rf-box-text" dir="auto">Only you see it<[\s\S]*rf-box-n" aria-hidden="true">2</);
  assert.equal(plan.match(/rf-box-n/g).length, 2);
  const checks = html({ kind: 'checks', failing: [{ name: 'Upload opens', why: null }], more: 0 });
  assert.match(checks, />Failing checks</);
  assert.doesNotMatch(checks, /rf-box-sub|rf-box-more/, 'no reason stored, none drawn');
  const said = html({ kind: 'messages', messages: [{ id: 1, by: 'jo', at: null, text: 'Closed.' }, { id: 2, bot: true, at: null, text: 'Is it?' }] });
  assert.equal(said.match(/data-named=""/g).length, 1, 'the last message is the one that names them');
  assert.match(said, /data-named=""[\s\S]*Homeroom bot/);
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(flow, /item\.picture\.kind === 'none' \? \(item\.task\?\.box \? <TaskBox box=\{item\.task\.box\} \/> : null\) : \(/);
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-box-room \{ flex: 1 1 0; min-height: 140px;/, 'the room a picture would have');
  assert.match(css, /\.rf-box \{ flex: 0 1 auto; min-height: 0;[^}]*overflow: hidden;/, 'as tall as what it holds, never taller than that');
});

test('coming back from a card\'s page the run goes on from that card, or from the next that still waits', () => {
  const run = (...keys) => keys.map((key) => ({ key }));
  const place = { at: 'b', order: ['a', 'b', 'c', 'd'], skipped: ['a', 'c'] };
  assert.deepEqual(model.backInRun(run('a', 'b', 'c', 'd'), null), { index: 0, skipped: [] }, 'a first visit starts at the top');
  assert.deepEqual(model.backInRun(run('a', 'b', 'c', 'd'), place), { index: 1, skipped: ['a', 'c'] }, 'the card still waits');
  assert.deepEqual(model.backInRun(run('a', 'c', 'd'), place), { index: 2, skipped: ['a', 'c'] }, 'it was answered: the next one not skipped');
  assert.deepEqual(model.backInRun(run('a', 'c'), place), { index: 0, skipped: ['a', 'c'] }, 'only skipped ones are left');
  assert.deepEqual(model.backInRun(run('new', 'a'), place), { index: 0, skipped: ['a'] }, 'one that arrived');
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(flow, /if \(item && opened\.current === item\.key && gone\[item\.key\]\) goNext\(\);/, 'a page left mounted goes on the same way');
  assert.match(flow, /const passed = useMemo\(\(\) => \(\{ \.\.\.skipped, \.\.\.dismissed, \.\.\.gone, \.\.\.votes \}\)/, 'and Next passes over what no longer waits');
});

test('the title shot crops the after side to what changed, at its own proportions', () => {
  const crop = model.titleCrop(SCREEN, { w: 300, h: 200 });
  // The after box (20,300,240,60) with 24px of room, clamped at the left
  // edge: 284 x 108.
  assert.ok(crop.w <= 300 && crop.h <= 200);
  assert.ok(Math.abs(crop.w / crop.h - 284 / 108) < 0.05, 'the plate keeps the crop\'s proportions');
  assert.ok(crop.place.scale >= 1 && crop.place.scale <= 2, 'a small spot is shown at least at its size, at most twice');
  assert.ok(crop.place.ty < 0, 'the screen is moved up so the spot shows');
});

test('one placement for both sides: the seam never moves what it compares', () => {
  const box = model.focusBox(SCREEN, ['before', 'after'], 16);
  assert.deepEqual(box, { x: 4, y: 284, w: 272, h: 92 });
  const place = model.placeBox(SCREEN, box, { w: 390, h: 292 }, 1.6);
  assert.ok(place.scale <= 1.6);
  // The box's middle lands in the view's middle (or as near as the screen's edges allow).
  const mid = (box.y + box.h / 2) * place.scale + place.ty;
  assert.ok(Math.abs(mid - 146) < 1, `middle at ${mid}`);
});

test('the seam resists past an edge and settles softly near what changed', () => {
  assert.equal(model.rubberBand(0, 390), 0);
  const far = model.rubberBand(400, 390);
  assert.ok(far > 0 && far < 400 && far < 390, 'it follows, less and less');
  assert.equal(model.rubberBand(-50, 390), -model.rubberBand(50, 390));
  assert.equal(model.magnet(100, [100]), 100);
  const pulled = model.magnet(108, [100]);
  assert.ok(pulled < 108 && pulled > 100, 'pulled toward the stop');
  assert.equal(model.magnet(140, [100]), 140, 'out of reach, untouched');
  const stops = model.seamStops(SCREEN, { scale: 1, tx: 0, ty: 0 }, 390);
  assert.ok(stops.length >= 3);
  assert.ok(stops.every((x, i) => i === 0 || stops[i - 1] <= x), 'in order');
});

test('the switch names the side most of the window shows, with hysteresis, and colour follows share', () => {
  assert.equal(compare.viewFor(0.55, 'after'), 'after');
  assert.equal(compare.viewFor(0.6, 'after'), 'before');
  assert.equal(compare.viewFor(0.45, 'before'), 'before');
  assert.equal(compare.viewFor(0.4, 'before'), 'after');
  assert.equal(compare.saturationFor(0.5), 1);
  assert.equal(compare.saturationFor(0.25), 0.5);
  assert.equal(compare.saturationFor(0), 0);
});

test('the magnifier shows what is under the finger at the zoom, and stays inside the window', () => {
  const place = { scale: 1.2, tx: -10, ty: -40 };
  const lens = compare.lensPlace(place, { x: 100, y: 80 }, 2.5, 132);
  assert.equal(lens.scale, 3, 'the drawn scale times the zoom');
  const layerX = (100 - place.tx) / place.scale;
  const layerY = (80 - place.ty) / place.scale;
  assert.ok(Math.abs(lens.tx + layerX * lens.scale - 66) < 1e-9, 'the point lands at the circle\'s centre');
  assert.ok(Math.abs(lens.ty + layerY * lens.scale - 66) < 1e-9);
  const identity = compare.lensPlace(null, { x: 50, y: 20 }, 2.5, 132);
  assert.equal(identity.scale, 2.5, 'a whole pair magnifies by the zoom alone');

  const size = { w: 366, h: 275 };
  assert.deepEqual(compare.lensBox({ x: 183, y: 200 }, size, 132, 0), { x: 117, y: 134 }, 'a mouse: centred under the pointer');
  assert.deepEqual(compare.lensBox({ x: 183, y: 200 }, size, 132, 24), { x: 117, y: 44 }, 'a finger: raised clear of the fingertip');
  assert.deepEqual(compare.lensBox({ x: 0, y: 0 }, size, 132, 0), { x: 0, y: 0 });
  assert.deepEqual(compare.lensBox({ x: 366, y: 275 }, size, 132, 0), { x: 234, y: 143 });
  assert.deepEqual(compare.lensBox({ x: 366, y: 275 }, size, 132, 24), { x: 234, y: 119 }, 'inside at every edge');
});

test('a still press of a third of a second opens the magnifier; moving early does not', () => {
  const src = read('frontend/src/features/review-flow/compare.tsx');
  assert.match(src, /const HOLD_TO_ZOOM = 300;/);
  assert.match(src, /const LENS_ZOOM = 2\.5;/);
  assert.match(src, /Math\.hypot\(dx, dy\) > HOLD_SLOP\) clearTimeout\(zoomTimer\.current\)/, 'moving off the spot cancels the hold');
  assert.match(src, /Math\.abs\(dy\) > 8 && Math\.abs\(dy\) > Math\.abs\(dx\)/, 'the vertical threshold is unchanged');
  assert.match(src, /Math\.abs\(dx\) < 6/, 'the drag threshold is unchanged');
  assert.match(src, /addEventListener\('touchmove', hold, \{ passive: false \}\)/, 'the page does not scroll while the magnifier is open');
  assert.match(src, /if \(lensRef\.current\) \{\n\s+const p = pointAt\(e\)/, 'once open it follows the finger, not the seam');
  assert.match(src, /className="rf-lens"\s+aria-hidden="true"/, 'the magnifier is visual only');
  assert.match(src, /onContextMenu=\{\(e\) => e\.preventDefault\(\)\}/, 'the phone\'s long-press menu stays shut');

  const css = read('public/css/app.css');
  assert.match(css, /\n\.rf-lens \{ position: absolute; inset-inline-start: 0; top: 0; z-index: 6; width: 132px; height: 132px; border-radius: 999px;/);
  assert.match(css, /\.rf-compare \{[^}]*\-webkit-touch-callout: none;/);
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{\n  \.rf-sheet-over, \.rf-scrim, \.rf-seam, \.rf-cap, \.rf-foot, \.rf-switch, [^}]*\{ transition: none; \}\n  \.rf-lens, \.rf-details, \.rf-panel \{ animation: none; \}/,
    'the magnifier opens at once when motion is reduced',
  );
});

test('each side carries its own caption, and the seam wipes it with its picture', () => {
  const src = read('frontend/src/features/review-flow/compare.tsx');
  // The After caption lies over the after picture; the Before caption is
  // inside the clip with the before picture, so the seam cuts both alike.
  assert.match(src, /<div className="rf-cap rf-cap-after"[\s\S]*?<div className="rf-layer-clip"/);
  assert.match(src, /<div className="rf-layer-clip"[^>]*>\s*<div className="rf-layer"[^>]*>\{img\('before', 'before'\)\}\{veilAt\}<\/div>\s*\{strips \? \(\s*<div className="rf-cap rf-cap-before"/);
  // Needs you's card names each side with a small plain pill in sentence
  // case (agreed redesign, Dec 2026); every other page keeps the capitals.
  assert.match(src, /\{pills \? <span className="rf-cap-line rf-cap-pill" data-rf-cap-side="after">\{pills\.after\}<\/span> : \(/);
  assert.equal(message('communities:review.compare.pillAfter'), 'After');
  assert.equal(message('communities:review.compare.pillBefore'), 'Before');
  assert.match(read('public/css/app.css'), /\.rf-cap-line\.rf-cap-pill \{[^}]*border-radius: 9999px;[^}]*text-transform: none;/);
  // The landing dim rides each side's own picture, so the seam wipes it too.
  assert.match(src, /data-rf-cam="">\{img\(after \? 'after' : 'before', after \? 'after' : 'before'\)\}\{closeups\(after \? 'after' : 'before'\)\}\{veilAt\}<\/div>/);
  assert.match(src, /RichMessage id="communities:review\.compare\.captionAfter"/);
  assert.match(src, /RichMessage id="communities:review\.compare\.captionBefore"/);
  assert.equal(message('communities:review.compare.captionBefore'), 'Before <0>· Today</0>');
  assert.equal(message('communities:review.compare.captionAfter'), '<0>If it passes ·</0> After');
  assert.doesNotMatch(src, /rf-pill|rf-tab/, 'the pill and the ›› tab are gone');
});

// #6825: a still takes the smallest copy sharp for the width it is drawn at,
// over the blurred preview, and the dense url stays the fallback. The change
// page's main frame is PLACED (the whole screen zoomed onto what changed),
// so it must take them too: the preview stretched to the same box, and the
// srcset sized at the width the placement draws it.
test('a placed picture draws its preview and picks a copy at its scaled width', () => {
  const url = '/api/apps/a/proposals/1/shots/' + 'a'.repeat(32);
  const thumb = `${url}?size=thumb`;
  const copy = {
    url, srcSet: `${thumb} 390w`, placeholder: 'data:image/webp;base64,AAAA',
  };
  const screen = { ...SCREEN, before: { ...copy, height: 844 }, after: { ...copy, height: 900 } };
  const html = (place) => renderToHtml(createElement(compare.CompareSlider, {
    screen, ground: model.GROUNDS.quiet, width: 300, height: 560, marks: false, place,
  }));

  // The zoomed frame: the full screen, drawn at 390 x 2 = 780 CSS px.
  const placed = html({ scale: 2, tx: -60, ty: -400 });
  const placedImgs = placed.match(/<img[^>]*class="rf-shot-img"[^>]*>/g) || [];
  assert.ok(placedImgs.length, 'the placed picture is drawn');
  for (const img of placedImgs) {
    assert.match(img, /srcSet|srcset/i, 'the placed picture picks a smaller copy');
    assert.match(img, /sizes="780px"/, 'sized to the width the placement draws it at');
    assert.match(img, /background-size:100% 100%/, 'the whole-screen preview stretches with the same box');
    assert.match(img, /background-image:url\(&quot;data:image\/webp;base64,AAAA&quot;\)/, 'and it draws the preview first');
  }
  // An older change's capture pair (no screen, so no placement and no
  // copies) is drawn whole and keeps its one url, exactly as it did.
  const legacy = renderToHtml(createElement(compare.CompareSlider, {
    screen: null, pair: { before: url, after: url }, ground: model.GROUNDS.quiet,
    width: 300, height: 560, marks: false,
  }));
  const legacyImgs = legacy.match(/<img[^>]*class="rf-shot-img rf-shot-whole"[^>]*>/g) || [];
  assert.equal(legacyImgs.length, 2, 'both sides are drawn whole');
  for (const img of legacyImgs) {
    assert.doesNotMatch(img, /srcset|sizes=/, 'no copies to pick from');
    assert.doesNotMatch(img, /background-image/, 'and no preview to draw');
  }

  const src = read('frontend/src/features/review-flow/compare.tsx');
  // One fallback for both cases: no copy loads, the dense picture takes over.
  assert.match(src, /onError=\{shot\?\.srcSet \? \(event\) => \{[\s\S]*?removeAttribute\('srcset'\)[\s\S]*?node\.style\.backgroundImage = 'none';/);
  const lib = read('frontend/src/lib/shot-img.ts');
  // Only this proposal's own shots route, with a copy's own query.
  assert.match(lib, /\^\\\/api\\\/apps\\\/\[\^\/\?#\]\+\\\/proposals\\\/\\d\+\\\/shots\\\/\[0-9a-f\]\{32\}\(\?:\\\?\(\?:density=device\|size=\(\?:thumb\|screen\)\)\)\?\$/);
  // The preview is a 20 px WebP data URI, and nothing else.
  assert.match(lib, /\^data:image\\\/webp;base64,\[A-Za-z0-9\+\/=\]\+\$/);
  assert.match(read('frontend/src/features/review-flow/shots-viewer.tsx'), /src=\{\(one\.screen \? shotThumb\(one\.screen\.after\) : null\) \|\| one\.thumb\}/,
    'a strip tile loads the thumbnail only');
});

test('the switch flips the view and its knob says which side, a press leans the seam in', () => {
  const src = read('frontend/src/features/review-flow/compare.tsx');
  assert.match(src, /role="switch"\s+aria-checked=\{word === 'before'\}/);
  assert.match(src, /const LEAN = 0\.08;/);
  assert.match(src, /onPointerDown=\{switchDown\}/);
  assert.match(src, /onClick=\{flip\}/);
  // A flip pins the knob to where it was sent while the seam glides there.
  assert.match(src, /pinned\.current = true;\s*setView\(to > 0 \? 'before' : 'after'\);\s*glide\(to, 320/);
  assert.match(src, /closest\('\[data-rf-switch\]'\)\) return;/, 'a press on the switch never starts a drag');
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-switch \{ position: absolute; inset-inline-start: 50%; bottom: 12px;[^}]*width: 72px; height: 40px;/);
  assert.match(css, /\.rf-switch\[data-view="before"\] \.rf-knob \{ inset-inline-start: 2\.5px;/, 'Before at the start edge');
  assert.match(css, /\.rf-knob \{ position: absolute; top: 2\.5px; inset-inline-start: 34\.5px;/, 'After at the end edge');
});

test('the picture takes what the card leaves, and gives way first: the room is read off the page, not assumed', () => {
  const flow = loadTsx('frontend/src/features/review-flow/review-flow.tsx');
  // The card is as tall as from its top to where its room ends, less the clearance under it.
  assert.equal(flow.pageRoom(68, 788, 12), 788 - 68 - 12, 'a phone: down to the tab bar, 12px clear');
  assert.equal(flow.pageRoom(68, 678, 12), 678 - 68 - 12, 'the iPhone Duo held sideways: the tab bar is at the side, the room runs to the foot');
  assert.equal(flow.pageRoom(147, 640, 16), 640 - 147 - 16, 'a project page from 768px: under its own header, 16px clear');
  assert.equal(flow.pageRoom(500, 600, 16), 240, 'never under the floor: past it the card\'s middle scrolls, never the window');
  assert.equal(flow.PICTURE_MIN, 140);
  assert.equal(flow.STRIPS_MIN, 180, 'a shorter picture drops the slider\'s strips');
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.doesNotMatch(src, /heroHeight|PAGE_CHROME/, 'no height budget that assumes a tab bar underneath');
  // The picture is a flexible part of the column, measured as it is laid out.
  assert.match(src, /const watch = typeof ResizeObserver === 'function' \? new ResizeObserver\(read\) : null;/);
  assert.match(src, /const strips = height >= STRIPS_MIN;/);
  const css = read('public/css/app.css');
  assert.match(css, /\n\.rf-picture \{ position: relative; flex: 1 1 0; min-height: 140px; border-radius: 16px; overflow: hidden; isolation: isolate; \}/);
  assert.match(css, /\.rf-page:has\(> \.rf-sheet-rest \.rf-panel\) \.rf-picture \{ min-height: 0; \}/, 'with a panel open it gives way further rather than being cut');
});
test('#6356 and the Duo: the card\'s room ends where the space it can use does, whatever is above or beside it', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  // Its pane's visible foot, less the pane's own bottom padding (a bar's room), a tab bar drawn across the foot under
  // the card (never the Duo's side column nor the sidebar), and the home indicator's strip.
  assert.match(src, /bottom = Math\.min\(bottom, box\.top \+ scroller\.clientTop \+ scroller\.clientHeight - pad\);/);
  assert.match(src, /if \(bar\.height > 0 && bar\.top > card\.top && bar\.left <= card\.left \+ 1 && bar\.right >= card\.right - 1\) bottom = Math\.min\(bottom, bar\.top\);/);
  assert.match(src, /let next = pageRoom\(top, visibleBottom\(page, scroller, safe\), wide \? FOOT_CLEAR : PHONE_CLEAR\);/);
  assert.match(src, /page\.style\.setProperty\('--rf-room', `\$\{next\}px`\);/);
  // What still overflows the pane (a trailing margin) is taken off once, so the pane never scrolls.
  assert.match(src, /if \(over > 0 && over <= TRIM_MAX\) \{/);
  assert.match(src, /window\.addEventListener\('resize', measure\);/, 'measured again on a resize');
  assert.match(src, /new ResizeObserver\(\(\) => measure\(\)\)/, 'and when the pane changes size');
  assert.match(src, /if \(!page\.getClientRects\(\)\.length\) return;/, 'a hidden pane keeps its last room');
  assert.match(src, /new IntersectionObserver\(/, 'measured again when a hidden pane shows');
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-page \{ position: relative; width: min\(100%, 520px\); margin-inline: auto; box-sizing: border-box; height: var\(--rf-room, calc\(/);
});
// ── 2b. The preview card ────────────────────────────────────────────────

test('the card is one column: the top row, the title, the summary, the picture and its strip, then the vote', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const body = src.slice(src.indexOf('<div className="rf-page-body"'), src.indexOf('/* ── The run ─', src.indexOf('<div className="rf-page-body"')));
  const title = body.indexOf('<h2 className="rf-title">');
  const about = body.indexOf('className="rf-about"');
  const picture = body.indexOf('className="rf-picture"');
  const strip = body.indexOf('<Strip');
  assert.ok(title > 0 && title < about && about < picture && picture < strip, 'the title, the summary, the picture, the strip');
  // The summary is the change's own description, with no project name before it: the top row has that.
  assert.match(src, /if \(item\.summary \|\| !item\.task\) return item\.summary \|\| item\.line;/);
  assert.doesNotMatch(src, /rf-claim-app|appName/, 'the project is named once, in the top row');
  assert.match(src, /className="rf-page"\s+role="region"\s+aria-label=\{item\.title\}/);
  assert.doesNotMatch(src, /rf-head|rf-preview|rf-thumbs|planTitleFlight|coverGhost|rf-bar-title/, 'no old head, no feed card, no flight, no bar');
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-page \{[^}]*display: flex; flex-direction: column; gap: 16px; padding: 16px;/, 'one gap between every part, and as much padding round them');
  assert.match(css, /\n\.rf-title \{ flex: none; margin: 0; font-size: 18px; font-weight: 700;/, 'the title is the one strong line');
  assert.match(css, /\.rf-title-btn \{ display: -webkit-box; -webkit-line-clamp: 2;/, 'two lines at most');
  assert.match(css, /\n\.rf-claim \{ margin: 0; font-size: 15px; font-weight: 400; line-height: 21px; color: var\(--rf-muted\);/, 'body text under the title, not a second title');
  assert.match(css, /\.rf-strip \{ position: relative; flex: none; height: 44px; margin: 0; \}/);
});

test('the strip is pictograms: an outline per screen, a bar on every place it changed, on grey tiles', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const strip = src.slice(src.indexOf('function Strip('), src.indexOf('/* ── One change\'s page body'));
  assert.doesNotMatch(strip, /<img/, 'no screenshots under the picture');
  assert.match(strip, /const marks = pictoMarks\(s, inW, inH\);/);
  assert.match(strip, /<span key=\{b\.screen\} className="rf-gbar" aria-hidden="true" style=\{\{ left: b\.x, top: b\.y, width: b\.w, height: b\.h \}\} \/>/, 'the overview glyph stays as it is whichever screen is open');
  assert.match(src, /const TILE = 44;/);
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-strip-all, \.rf-tile \{ position: absolute; padding: 0; border: 0; background: var\(--rf-fill\); color: var\(--rf-muted\);/, 'a grey ground says it can be pressed');
  assert.match(css, /\.rf-strip-all\[aria-current\], \.rf-tile\[aria-current\] \{ background: var\(--lit-tint\); color: var\(--lit-ink\); \}/, 'where you are: the lit tint and ink');
  assert.doesNotMatch(css, /\.rf-lit \{|\.rf-tile-in \{/);

  // Where the marks go: the screen's first phone-height, stretched to its lowest change.
  const screen = (regions, height = 844) => ({ viewport: 'phone', width: 390, after: { url: 'a.png', height }, before: null, regions });
  const r = (x, y, w, h) => ({ n: 1, b: null, a: [x, y, w, h] });
  assert.deepEqual(model.pictoMarks(screen([r(0, 422, 390, 84)]), 14, 24), [{ x: 0, y: 12, w: 14, h: 2.5 }], 'halfway down, the width of the screen');
  const two = model.pictoMarks(screen([r(20, 40, 100, 60), r(200, 700, 150, 80)]), 14, 24);
  assert.equal(two.length, 2, 'two places far apart, two marks');
  assert.ok(two[0].y < two[1].y, 'top to bottom');
  assert.equal(model.pictoMarks(screen([r(20, 100, 350, 40), r(20, 145, 350, 40)]), 14, 24).length, 1, 'touching at this size: one mark');
  assert.equal(model.pictoMarks(screen([r(0, 10, 50, 20), r(0, 200, 50, 20), r(0, 400, 50, 20), r(0, 600, 50, 20)]), 14, 24).length, 3, 'at most three');
  assert.deepEqual(model.pictoMarks(screen([]), 14, 24), [], 'nothing recorded: the outline alone, not a mark somewhere');
  const low = model.pictoMarks(screen([r(0, 1800, 390, 60)], 2400), 14, 24);
  assert.ok(low[0].y + low[0].h <= 24 && low[0].y > 20, 'a change below the first screenful still lands inside, at the foot');
});
// ── 3. The vote ──────────────────────────────────────────────────────────

test('votes go through the one vote path with the epoch, with the line written for either answer, and so does one taken back', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /callAppView\('voteOn', target, v, opts\)/);
  assert.deepEqual(model.voteTarget({ kind: 'proposal', id: 7, epoch: 3 }), { on: 'change', id: 7, epoch: 3 });
  assert.deepEqual(model.voteTarget({ kind: 'governance', id: 7, epoch: null }), { on: 'decision', id: 7, epoch: null });
  // A Yes carries its line as the change page's vote does (dev-card.tsx send(spec, trimmed || null)).
  assert.match(src, /reason: reason \|\| null,/);
  assert.match(src, /callAppView\('voteOn', target, null\)/);
  assert.match(src, /onAnswered\?\.\(target\)/);
  assert.match(src, /onRetracted\?\.\(target\)/);
  assert.equal(sheet.NO_LINE_MAX, 280, 'the server\'s VOTE_REASON_MAX');
  assert.match(read('frontend/src/features/dev-board/card/dev-card.tsx'), /send\(spec, trimmed \|\| null\);/, 'the change page sends a Yes\'s line the same way');
});

test('25 Dec 2026: a vote to close a request is cast on its card, after the changes; every other decision is a card that opens its page', () => {
  const shape = () => null;
  const items = model.orderForReview(model.toReviewItems([
    feedItem({ kind: 'governance', id: 24, title: 'Close request #7', number: null, epoch: null, shots: null, summary: 'stored words', decision: { kind: 'close_issue', issueNumber: 7, reason: 'The search page covers it.' } }),
    feedItem({ kind: 'governance', id: 25, title: 'Rename it', number: null, epoch: null, shots: null, decision: { kind: 'rename', newName: 'B' } }),
    feedItem({ id: 41, shots: null }),
  ], shape));
  assert.deepEqual(items.map((it) => [it.key, model.votesHere(it)]), [['proposal:41', true], ['governance:24', true], ['governance:25', false]]);
  const close = items[1];
  assert.equal(close.summary, 'The search page covers it.', 'it says why, in the words of whoever proposed it');
  assert.equal(model.itemHref(close), '#app/homeroom/dev/issues/7', 'and its page is the request it would close');
  assert.equal(model.nextIndex(items, 0), 1, 'Next goes on to it');
  assert.equal(model.nextIndex(items, 1, { 'proposal:41': 'yes' }), 2, 'and then to the rename');
  assert.deepEqual(model.trailIndex(items, ['governance:24']), { index: 1, rest: [] }, 'Back comes back to it');
  const html = sheetHtml({ item: close });
  assert.match(html, /data-rf-vote="yes"/);
  assert.match(html, /data-rf-vote="no"/);
  // Nothing to try, and the words are about the request.
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(flow, /\{item\.request \|\| task \? null : <HelpChip data-rf-help="try"/);
  assert.match(flow, /\{item\.request \|\| item\.task \? null : <HelpRow data-rf-help="try"/);
  for (const id of ['review.desc.byClosing', 'review.desc.showClosing', 'review.desc.hideClosing', 'review.help.openRequest', 'review.ask.inAiNoteClosing']) assert.ok(message(`communities:${id}`));
});

test('the page lives in the pane, so leaving the place unmounts it with the pane', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.doesNotMatch(src, /createPortal/);
  assert.doesNotMatch(src, /setShown\(/);
  assert.match(src, /<div ref=\{anchorRef\} className="rf-run" data-review-flow="" hidden=\{open\} \/>/);
});

test('the card\'s top row: back out of Needs you, the project and where it stands, then ⌄; ⌄, the title or the summary open the change in full', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const top = src.slice(src.indexOf('<div className="rf-top" data-rf-top="">'), src.indexOf('{beside ? ('));
  // The page's way back, the chevron the shell's back disc draws (never the step-back glyph), leaving the run.
  // One arrow for the card and its placeholder (loading-card.tsx).
  assert.match(top, /<CardBack label=\{backName\} onBack=\{leave\} \/>/);
  assert.match(read('frontend/src/features/review-flow/loading-card.tsx'), /<button type="button" className="rf-round rf-back" data-rf-back="" aria-label=\{label\} onClick=\{onBack\}>\s*<ChevronLeftIcon /);
  assert.doesNotMatch(top, /StepBackIcon|data-rf-prev/, 'the previous change is in the vote row');
  assert.match(src, /const backName = t\('communities:review\.back\.label', \{\s*place: header === 'project' && item && item\.app \? item\.app\.name : t\('core:tabs\.home'\),\s*\}\);/, 'its name says where it goes');
  assert.equal(message('communities:review.back.label', { place: 'Home' }), 'Back to Home');
  assert.match(top, /<AppIconContent app=\{item\.app as never\} \/>/, 'the project\'s icon tile');
  assert.match(top, /<span className="rf-top-name">\{item\.app\.name\}<\/span>/, 'and its name');
  assert.match(top, /t\('communities:review\.top\.position', \{ n: position, total: run\.length \}\)/, 'where this change is in the run');
  assert.match(top, /className="rf-round rf-bar-toggle"\s+aria-expanded=\{desc\}\s+aria-controls="rf-about"/);
  assert.ok(top.indexOf('<CardBack') < top.indexOf('rf-top-name') && top.indexOf('rf-top-name') < top.indexOf('rf-bar-toggle'), 'in that order');
  assert.equal(message('communities:review.top.position', { n: 3, total: 22 }), '3 of 22');
  assert.match(read('frontend/src/features/workshop/index.tsx'), /onDone=\{leaveNeeds\}/, 'from Needs you, back to Home (One Home, #6361)');
  assert.match(read('frontend/src/features/dev-board/workshop/workshop.tsx'), /<ProjectReviewFlow slug=\{slug\} onDone=\{\(\) => upTab\('status'\)\} project=\{projectName\} beside=\{besideApps\} \/>/, 'from a project, back to its hub');
  // Three ways in, one state, and the summary grows in place: no card over the page.
  assert.match(src, /<button type="button" className="rf-title-btn" onClick=\{onToggle\} aria-expanded=\{open\} aria-controls="rf-about">\{item\.title\}<\/button>/);
  assert.match(src, /<button type="button" className="rf-summary" onClick=\{onToggle\} aria-expanded=\{false\} aria-controls="rf-about" data-rf-more="">/);
  assert.match(src, /el\.animate\(\[\{ height: `\$\{from\}px`, overflow: 'hidden' \}, \{ height: `\$\{to\}px`, overflow: 'hidden' \}\], \{ duration: GROW_MS, easing: EASE \}\);/, 'its height is animated');
  assert.match(src, /if \(!el \|\| from == null \|\| rm\) return;/, 'not with reduced motion');
  assert.match(src, /if \(sheetOpen\(sheet\) \|\| panelOpen\(sheet\)\) setSheet\(rest\);\s*else if \(desc\) toggleDesc\(\);\s*else leave\(\);/, 'Escape closes what is open first');
  assert.match(src, /useEffect\(\(\) => \{ setDesc\(false\); \}, \[itemKey\]\);/, 'folded on every new change');
  assert.doesNotMatch(src, /createPortal/, 'the page is drawn in place');
  assert.match(src, /<div ref=\{anchorRef\} className="rf-run" data-review-flow="" hidden=\{open\} \/>/);
  const css = read('public/css/app.css');
  assert.match(css, /\n\.rf-page-wrap \{ position: relative; \}/);
  assert.match(css, /\[data-workshop-pane="needs"\]:has\(\[data-rf-page\]\) \[data-workshop-needs-head\] \{ display: none; \}/);
  assert.doesNotMatch(css, /\.rf-page-dim/, 'nothing dims the pane');
  assert.match(css, /\.rf-round \{ position: relative; flex: none; display: grid; place-items: center; width: 36px; height: 36px;[^}]*box-shadow: inset 0 0 0 1px var\(--rf-edge\);/, 'both round buttons 36px and bordered alike');
  assert.match(css, /\.rf-top > \.rf-round::after \{ content: ""; position: absolute; inset: -4px;/, 'pressed at 44');
  assert.match(css, /\.rf-round:disabled \{ opacity: \.4; cursor: default; \}/, 'the previous change greyed out on the first change');
  // One way out on screen: the shell's own back for the page steps aside while the card's is up. 
  assert.match(css, /body:has\(#workshop-screen:not\(\.hidden\) \[data-workshop-pane="needs"\] \[data-rf-back\]\) #platform-header #back-btn,/);
  // Where the shell's back has a place of its own the card's steps aside instead: the iPhone Duo's strip, and a
  // community's drawer disc on a phone (both go where the card's would).
  assert.match(css, /html\[data-side-strip\] body:not\(:has\(#platform-header\.hidden\)\):has\(#platform-side-strip-back:not\(\.hidden\):not\(\[data-back="close"\]\)\) \.rf-top > \.rf-back \{ display: none; \}/);
  assert.match(css, /html:root body:has\(#platform-header \[data-nav-drawer-back\]\) \.rf-top > \.rf-back \{ display: none; \}/);
  assert.match(css, /\.rf-bar-toggle\[aria-expanded="true"\] svg \{ transform: rotate\(180deg\); \}/, '⌄ becomes ⌃');
  assert.match(css, /\.rf-about\[data-open\] \.rf-claim \{ display: block; white-space: pre-line; \}/, 'open, the whole description');
  assert.match(css, /\.rf-stage \{[^}]*overflow-y: auto;/, 'only the middle may scroll, once open in full');
  assert.match(css, /\.rf-safe-probe \{ [^}]*height: var\(--platform-safe-bottom, 0px\);/);
});

test('both Needs you pages name the project once, in the top row: its tile and name, in ink, then where the change stands', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.doesNotMatch(src, /const appName = /, 'not only across all projects: a project\'s own Needs you draws the same card');
  // It is name text, not interface text: no catalog entry.
  assert.doesNotMatch(src, /t\('communities:[^']*app[^']*name/i);
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-top-where \{[^}]*font-size: 13px; line-height: 18px; color: var\(--rf-muted\);/, 'small, muted');
  assert.match(css, /\.rf-top-name \{[^}]*font-weight: 650; color: var\(--rf-ink\); \}/, 'the name in ink');
  assert.match(css, /\.rf-top-tile \{ flex: none; width: 20px; height: 20px;/);
});

test('Next change goes to the next change with no vote, wraps to an earlier one, and skips what you voted on', () => {
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  assert.equal(model.nextIndex(items, 0, {}), 1, 'nothing voted: the next one');
  assert.equal(model.nextIndex(items, 2, {}), 0, 'the last wraps to the first');
  assert.equal(model.nextIndex(items, 0, { b: 'yes' }), 2, 'a voted change is skipped');
  assert.equal(model.nextIndex(items, 1, { c: 'yes' }), 0, 'the one behind you, unvoted');
  assert.equal(model.nextIndex(items, 0, { b: 'yes', c: 'yes' }), -1, 'every other change has a vote');
  assert.equal(model.nextIndex([{ key: 'a' }], 0, {}), -1, 'a single change has none');
  const withDecision = [{ key: 'a' }, { key: 'g', kind: 'governance' }, { key: 'b' }];
  assert.equal(model.nextIndex(withDecision, 0, {}), 1, 'a group decision is a card like the others');
});

test('a help sheet covers the card; a Yes or No panel takes the row\'s place, with no dim', () => {
  for (const s of ['ask', 'voted', 'yes', 'reason']) assert.equal(sheet.sheetOpen(s), false, s);
  for (const s of ['askq', 'talk', 'try']) assert.equal(sheet.sheetOpen(s), true, s);
  for (const s of ['yes', 'reason']) assert.equal(sheet.panelOpen(s), true, s);
  for (const s of ['ask', 'voted', 'askq', 'talk', 'try']) assert.equal(sheet.panelOpen(s), false, s);
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /<div className=\{sheetOpen\(sheet\) \? 'rf-scrim rf-scrim-on' : 'rf-scrim'\}/, 'the dim is a help sheet\'s alone');
});

function sheetHtml(props) {
  const [item] = model.toReviewItems([feedItem()], () => ({ screens: [SCREEN] }));
  return renderToHtml(createElement(sheet.VoteSheet, {
    item, vote: null, state: 'ask', setState() {}, onVote: async () => true, onUndo: async () => true,
    onNext() {}, onSkip() {}, hasNext: true, maxHeight: 600, ...props,
  }));
}

test('Next passes the votes and the skips, and Done on the last one shows the run\'s end', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /const next = item \? nextIndex\(run, index, passed\) : -1;/);
  assert.match(src, /if \(n < 0\) \{ finishAll\(\); return; \}/);
  assert.match(src, /const finishAll = \(\) => \{ stop\(\); setDone\(true\); \};/);
  // Skip moves on without a vote; nothing is recorded.
  assert.match(src, /goTo\(nextIndex\(run, index, now\)\);/);
  assert.match(src, /if \(done \|\| \(list && !item && Object\.keys\(votes\)\.length\)\) \{[\s\S]*?rf-end rf-end-alone/);
  assert.match(read('public/css/app.css'), /\.rf-end-alone \{ min-height: 56vh; justify-content: center;/);
});

test('the end is done only when everything had your vote; skipped changes wait as a stack, with a way to look again', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /const waiting = run\.filter\(\(it\) => skipped\[it\.key\] && !votes\[it\.key\] && !dismissed\[it\.key\] && !gone\[it\.key\]\);/);
  const from = src.indexOf('{waiting.length ? (');
  const end = src.slice(from, src.indexOf(') : (', from));
  assert.doesNotMatch(end, /CheckIcon/, 'not done, so no check');
  assert.match(end, /waiting\.slice\(0, 3\)\.map/, 'at most three tiles, each on its own ground');
  assert.match(end, /t\('communities:review\.end\.throughAll'\)/);
  assert.match(end, /t\('communities:review\.end\.waiting', \{ count: waiting\.length \}\)/);
  assert.match(end, /onClick=\{again\} data-rf-again="">\{t\('communities:review\.end\.again', \{ count: waiting\.length \}\)\}/);
  assert.match(end, /className="rf-end-back" onClick=\{onDone\}/, 'and a quiet way back');
  // Looking again clears the skips and starts from the first change waiting.
  assert.match(src, /const again = \(\) => \{\s*const first = run\.findIndex\(\(it\) => !votes\[it\.key\] && !dismissed\[it\.key\] && !gone\[it\.key\]\);[\s\S]*?setSkipped\(\{\}\);\s*setIndex\(first\);\s*setDone\(false\);/);
  assert.equal(message('communities:review.end.throughAll'), "You've been through them all");
  assert.equal(message('communities:review.end.again_other'), 'Look at the {{count}} again');
});
test('at rest the vote is a row on the card: Yes filled, No bordered, equal widths, then Skip as quiet words', () => {
  const html = sheetHtml({});
  assert.match(html, /class="rf-sheet rf-sheet-rest"/);
  assert.doesNotMatch(html, /rf-grab|rf-sheet-over/, 'no handle and no sheet while it rests');
  assert.match(html, /<div class="rf-choice" role="group"/);
  assert.match(html, /class="rf-vote-btn rf-vote-yes" aria-pressed="false" data-rf-vote="yes"[\s\S]*class="rf-vote-btn rf-vote-no" aria-pressed="false" data-rf-vote="no"/);
  assert.match(html, /data-rf-morph="skip"[^>]*data-rf-skip=""/);
  assert.ok(html.includes(`aria-label="${message('communities:review.vote.skipLabel')}"`));
  assert.ok(html.includes(`>${message('communities:review.vote.skip')}</span>`));
  // #6919: the previous change leads the row, before Yes | No.
  assert.match(html, /<div class="rf-vrow" data-rf-vrow=""><button type="button" class="rf-round rf-prev" data-rf-prev="" disabled="" aria-label="[^"]+">[\s\S]*?<\/button><div class="rf-choice"/);
  // Skip turns the page: it is the run's skip, not a vote.
  assert.match(read('frontend/src/features/review-flow/vote-sheet.tsx'), /onClick=\{vote \? onNext : onSkip\}/);
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-choice \{ flex: 1; min-width: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; \}/, 'equal widths');
  assert.match(css, /\.rf-vote-btn > span:last-child \{[^}]*white-space: normal; text-wrap: balance; line-height: 19px; max-height: 38px;/, 'a long answer takes a second line beside the previous change');
  assert.match(css, /\.rf-vote-yes \{ background: var\(--rf-yes-bg\); color: var\(--rf-yes-ink\); box-shadow: var\(--rf-yes-edge\); \}/, 'Yes is the main action');
  assert.match(css, /\.rf-vote-no \{ background: var\(--rf-page\); color: var\(--rf-ink\); box-shadow: inset 0 0 0 1\.5px var\(--rf-edge\); \}/, 'No is plain and bordered');
  assert.match(css, /\.rf-morph \{[^}]*background: none; color: var\(--rf-muted\);/, 'Skip is quiet words, never the main action');
  assert.match(css, /--rf-yes-bg: var\(--one-sun, var\(--accent\)\);/);
  // A just-you project's words, in the same shapes.
  const [mine] = model.toReviewItems([feedItem({ approve: true })], () => ({ screens: [SCREEN] }));
  const approve = renderToHtml(createElement(sheet.VoteSheet, {
    item: mine, vote: null, state: 'ask', setState() {}, onVote: async () => true, onUndo: async () => true,
    onNext() {}, onSkip() {}, hasNext: true, maxHeight: 600,
  }));
  const esc = (text) => text.replace(/'/g, '&#x27;');
  assert.ok(approve.includes(`<span>${esc(message('communities:review.vote.approve'))}</span>`));
  assert.ok(approve.includes(`<span>${esc(message('communities:review.vote.dontApprove'))}</span>`));
});

// #6919: a round step-back arrow at the start of the vote row, left of
// Yes | No, which returns to the change shown just before this one. With
// nothing behind it, it is greyed out and cannot be pressed. It stays once a
// vote is in, and goes with the row while a Yes or No panel takes its place.
test('#6919: the previous change is a round arrow at the start of the vote row, grey with nothing behind', () => {
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  const vs = read('frontend/src/features/review-flow/vote-sheet.tsx');
  assert.match(vs, /className="rf-round rf-prev"\s+data-rf-prev=""\s+disabled=\{!hasPrev\}\s+aria-label=\{t\('communities:review\.vote\.prevLabel'\)\}\s+onClick=\{onPrev\}/, 'the native disabled attribute keeps it out of the keyboard\'s order');
  assert.match(vs, /<StepBackIcon /);
  assert.match(flow, /onPrev=\{goBack\}\s+hasPrev=\{hasPrev\}/);
  assert.doesNotMatch(flow, /data-rf-prev/, 'gone from the top row');
  assert.equal(message('communities:review.vote.prevLabel'), 'Go back to the previous one');
  // Pressable with a change behind it, at rest and once voted; gone while a panel is open.
  const first = sheetHtml({});
  assert.match(first, /data-rf-prev="" disabled=""/, 'greyed out on the first change');
  assert.match(sheetHtml({ hasPrev: true }), /data-rf-prev="" aria-label=/, 'pressable with one behind it');
  const voted = sheetHtml({ hasPrev: true, state: 'voted', vote: 'yes' });
  assert.ok(voted.indexOf('data-rf-prev') >= 0 && voted.indexOf('data-rf-prev') < voted.indexOf('data-rf-vote="yes"') && voted.indexOf('data-rf-vote="no"') < voted.indexOf('data-rf-next'), 'voted: back, your answer, the other, then Next');
  for (const state of ['yes', 'reason']) assert.doesNotMatch(sheetHtml({ hasPrev: true, state }), /data-rf-prev/, `not while the ${state} panel is open`);
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-vrow > \.rf-prev \{ width: 44px; height: 44px; \}/, 'pressed at 44, a round bordered disc');
  assert.match(css, /\.rf-vrow > \.rf-prev \{ width: 2\.75rem; height: 2\.75rem; \}/, 'and so under the look\'s round control too');
});

test('#6919: back then forward returns to the same change', () => {
  const a = { key: 'a', kind: 'proposal' };
  const g = { key: 'g', kind: 'governance' };
  const b = { key: 'b', kind: 'proposal' };
  const c = { key: 'c', kind: 'proposal' };
  const run = [a, g, b, c];
  assert.deepEqual(model.trailIndex(run, ['a', 'b']), { index: 2, rest: ['a'] }, 'the last change still in the run');
  assert.deepEqual(model.trailIndex(run, ['a', 'gone']), { index: 0, rest: [] }, 'a change that left the run is passed over');
  assert.deepEqual(model.trailIndex(run, ['g']), { index: 1, rest: [] }, 'a decision is a card of the run too');
  assert.deepEqual(model.trailIndex(run, []), { index: -1, rest: [] }, 'nothing behind: nothing to go back to');

  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  // Back puts the change on show onto the forward trail and goes to the one behind.
  assert.match(flow, /const goBack = \(\) => \{[\s\S]*?setAhead\(\(cur\) => \[\.\.\.cur, item\.key\]\);\s*setBehind\(prev\.rest\);\s*slide\.current = -1;\s*goTo\(prev\.index\);/);
  // Forward reads the trail it came back along before nextIndex, so the same
  // change comes back; the one left behind joins the trail back.
  assert.match(flow, /if \(dir === 1 && forward\.index >= 0\) n = forward\.index;/, 'forward reads the trail back first');
  assert.match(flow, /if \(forward\.index >= 0\) setAhead\(forward\.rest\);/, 'the one left behind joins the trail back');
  // The button is Done only when neither the trail ahead nor nextIndex has one.
  assert.match(flow, /const onward = forward\.index >= 0 \? forward\.index : next;/);
  assert.match(flow, /hasNext=\{onward >= 0\}/);
  // A card with one thing to do that is done has nothing left to look at, so
  // neither way stops on it; a vote that is in is looked at again.
  assert.match(flow, /const over = \(key: string\) => \(gone\[key\] \|\| dismissed\[key\]\) && !!run\.find\(\(it\) => it\.key === key\)\?\.task;/);
  assert.match(flow, /const prev = trailIndex\(run, behind\.filter\(\(key\) => !over\(key\)\)\);/);
  assert.match(flow, /const forward = trailIndex\(run, ahead\.filter\(\(key\) => !over\(key\)\)\);/);
  assert.match(flow, /const hasPrev = prev\.index >= 0;/);
  // The push multiplies both sides by which way the page goes.
  assert.match(flow, /const sign = dirSign\(\) \* from\.dir;/);
  assert.match(flow, /setFrom\(\{ index, view: views\.current\[item\.key\] \|\| SHEET_VIEW, dir \}\);/);
  // Looking again starts a fresh run.
  assert.match(flow, /setDone\(false\);\s*setBehind\(\[\]\);\s*setAhead\(\[\]\);\s*\};/, 'Look again clears the trail');
});

test('help is under the change opened in full, as chips: Try it, Discussion, Ask privately and its page; each but the page opens a sheet over the card', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const details = src.slice(src.indexOf('function Details('), src.indexOf('function ChangeBody('));
  const order = ['data-rf-help="try"', 'data-rf-help="talk"', 'data-rf-help="askq"', 'data-rf-help="open"'].map((k) => details.indexOf(k));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), 'in that order');
  for (const to of ['askq', 'talk', 'try']) assert.match(details, new RegExp(`data-rf-help="${to}" icon=[^>]* onClick=\\{help\\('${to}'\\)\\}`));
  assert.match(details, /data-rf-help="open"[^\n]* href=\{task \? task\.href : itemHref\(item\)\}/);
  assert.match(details, /t\(item\.request \? 'communities:review\.desc\.byClosing' : 'communities:review\.desc\.by', \{ name: item\.author \}\)/, 'who made it, above them');
  // #7045 noted Needs you as the origin of a change opened from it, for the
  // topic page's back; that origin went with the topic sub-view in stage 7 of
  // one thread host. Back from the change's address is Needs you.
  assert.doesNotMatch(src, /enterTopicFrom/);
  assert.equal(message('communities:review.help.open'), 'Open the change');
  // A help sheet opens over the card; the details stay open under it.
  assert.match(src, /const help = \(to: SheetState\) => \{ setSheet\(to\); \};/);
  const vs = read('frontend/src/features/review-flow/vote-sheet.tsx');
  assert.doesNotMatch(vs, /'unsure'|'about'/, 'no help sheet and no About of its own');
  assert.match(vs, /aria-label=\{t\('communities:review\.sheet\.close'\)\} onClick=\{\(\) => setState\(rest\)\}/, 'a help sheet\'s back closes it');
  const html = sheetHtml({ state: 'talk' });
  assert.match(html, /class="rf-sheet rf-sheet-over"[^>]*data-rf-sheet="talk"/);
  assert.match(html, /class="rf-sheet rf-sheet-rest"[^>]*inert=""/, 'the row stays where it is, under the dim');
  assert.ok(html.includes(message('communities:review.help.talk')));
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-sheet-over \{ position: absolute; z-index: 6;[^}]*background: var\(--rf-page\);/, 'opaque, in the card\'s colour');
  assert.match(css, /\.rf-help-chip \{ display: inline-flex;[^}]*height: 36px;[^}]*box-shadow: inset 0 0 0 1px var\(--rf-edge\);/);
});

test('after a vote the row stays: your answer carries its mark, and Skip becomes Next with how many still wait', () => {
  const html = sheetHtml({ vote: 'yes', state: 'voted', left: 2 });
  assert.match(html, /data-rf-voted="yes"/);
  assert.match(html, /aria-pressed="true" data-rf-vote="yes"/);
  assert.match(html, /aria-pressed="false" data-rf-vote="no"/);
  assert.match(html, /data-rf-morph="next"[^>]*data-rf-next=""/);
  assert.ok(html.includes(`<span>${message('communities:review.said.nextShort')}</span>`), 'the word, with no glyph and no chevron');
  assert.ok(html.includes(`aria-label="${message('communities:review.said.nextLeft_other').replace('{{count}}', '2')}"`));
  assert.match(html, /<span class="rf-count" data-rf-count="" aria-hidden="true">2<\/span>/, 'the number alone, no ring');
  assert.ok(html.includes(message('communities:review.said.yes')), 'said for a screen reader');
  assert.doesNotMatch(html, /data-rf-undo/, 'your own answer again takes it back');
  assert.match(sheetHtml({ vote: 'yes', state: 'voted', left: 29 }), /data-rf-count="" aria-hidden="true">29<\/span>/);
  assert.match(sheetHtml({ vote: 'yes', state: 'voted', left: 140 }), /data-rf-count="" aria-hidden="true">99\+<\/span>/, 'past 99 it says 99+');
  const css = read('public/css/app.css');
  // A state that is done gets no fill (AGENTS.md): the quiet fill and a mark; the loud thing is Next.
  assert.match(css, /\.rf-choice\[data-rf-voted\] \.rf-vote-btn\[aria-pressed="true"\] \{ background: var\(--rf-fill\);/);
  assert.match(css, /\.rf-morph\[data-rf-morph="next"\] \{[^}]*background: var\(--rf-yes-bg\);/);
  assert.match(css, /\.rf-count \{ font-weight: 400; font-variant-numeric: tabular-nums;/);
  assert.doesNotMatch(css, /\.rf-ring\b/);
  const last = sheetHtml({ vote: 'yes', state: 'voted', hasNext: false });
  assert.ok(last.includes(message('communities:review.said.done')));
  assert.doesNotMatch(last, /rf-count/, 'Done is the word alone');
  const src = read('frontend/src/features/review-flow/vote-sheet.tsx');
  assert.match(src, /if \(vote === v\) \{ void undo\(\); return; \}\s*ask\(v\);/, 'your own answer takes it back; the other opens its panel');
});

test('nothing is cast on the first tap: Yes and No each open a panel in the row\'s place, with an optional line, and Send casts', () => {
  const src = read('frontend/src/features/review-flow/vote-sheet.tsx');
  assert.match(src, /setState\(v === 'yes' \? 'yes' : 'reason'\);/, 'a tap opens its answer\'s panel');
  // Yes: its question, Cancel, one optional line for whoever made it, Send yes.
  const yes = sheetHtml({ state: 'yes' });
  assert.match(yes, /class="rf-sheet rf-sheet-rest"[^>]*data-rf-sheet="yes"/, 'in the row\'s place, not a sheet');
  assert.doesNotMatch(yes, /rf-sheet-over|rf-grab/);
  assert.match(yes, /class="rf-panel" role="group" aria-labelledby="[^"]+" data-rf-panel="yes"/);
  assert.ok(yes.includes(`>${message('communities:review.panel.yesHead')}</h3>`));
  assert.ok(yes.includes(`data-rf-cancel="">${message('core:common.cancel')}</button>`));
  assert.ok(yes.includes(`placeholder="${message('communities:review.note.placeholder', { name: 'ines' })}"`));
  assert.match(yes, /maxLength="280"/);
  assert.ok(yes.includes(`data-rf-send="yes">${message('communities:review.panel.sendYes')}</button>`), 'Send yes is not held back');
  assert.equal(message('communities:review.panel.yesHead'), 'Yes. Anything to add?');
  assert.equal(message('communities:review.note.placeholder', { name: 'evan' }), 'One line for evan (optional)');
  // No: its question, the four answers (one is picked), the same line, Send no.
  const no = sheetHtml({ state: 'reason' });
  assert.match(no, /data-rf-panel="no"/);
  assert.ok(no.includes(`>${message('communities:review.panel.noHead')}</h3>`));
  for (const key of ['notWorking', 'approach', 'notNeeded', 'other']) {
    assert.match(no, new RegExp(`role="radio" aria-checked="false" data-rf-why-choice="${key}"`));
    assert.ok(no.includes(message(`communities:review.why.${key}`)), key);
  }
  assert.match(no, /<button type="submit" class="rf-panel-send" data-rf-send="no" disabled="">/, 'Send no waits for an answer');
  assert.match(src, /onValueChange=\{\(next\) => setChoice\(next as NoChoice\)\}/, 'a chip picks the answer');
  assert.match(src, /if \(!choice\) return;/, 'nothing is sent without one');
  // Send: a Yes with its line, a No led by its answer, within the server's limit.
  assert.match(src, /sent\(await cast\('yes', detail \|\| undefined\), 'yes', detail \|\| null, from, key\);/);
  assert.match(src, /const text = \(detail\s*\? t\('communities:review\.why\.withDetail', \{ choice: choiceText, detail \}\)\s*: choiceText\)\.slice\(0, NO_LINE_MAX\);/);
  // A vote the server refused puts its panel back, the line still in it.
  assert.match(src, /if \(!ok\) \{ setState\(from\); return; \}/);
  // Cancel puts the row back with nothing cast, and Escape is Cancel.
  assert.match(src, /const cancel = \(\) => \{\s*const from: Vote = state === 'yes' \? 'yes' : 'no';\s*setState\(rest\);/);
  assert.match(src, /if \(e\.key !== 'Escape'\) return;[\s\S]*?cancel\(\);/);
  // A just-you project's words.
  const [mine] = model.toReviewItems([feedItem({ approve: true })], () => ({ screens: [SCREEN] }));
  const approve = renderToHtml(createElement(sheet.VoteSheet, {
    item: mine, vote: null, state: 'yes', setState() {}, onVote: async () => true, onUndo: async () => true,
    onNext() {}, onSkip() {}, hasNext: true, maxHeight: 600,
  }));
  assert.ok(approve.includes(message('communities:review.panel.approveHead')));
  assert.ok(approve.includes(`>${message('communities:review.panel.sendApprove')}</button>`));
  // A No this page did not cast has no known line: the link opens the No panel.
  const offered = sheetHtml({ vote: 'no', state: 'voted' });
  assert.match(offered, /data-rf-voted="no"/);
  assert.match(offered, /data-rf-why=""/);
  assert.ok(offered.includes(message('communities:review.reason.add')));
  assert.doesNotMatch(sheetHtml({ vote: 'yes', state: 'voted' }), /data-rf-why=""/, 'a Yes is not asked why');
  // No dim over the card for either panel; readable in both looks.
  const css = read('public/css/app.css');
  assert.match(css, /\.rf-panel-send:disabled \{ opacity: \.45; box-shadow: none; cursor: not-allowed; \}/);
  assert.match(css, /html\.dark \.rf-panel-send:disabled \{ opacity: 1;/);
  assert.match(css, /\.rf-panel \.rf-why-chips \[role="radio"\]\[aria-checked="false"\] \{[^}]*box-shadow: inset 0 0 0 1px var\(--rf-edge\);/, 'each answer reads as one to press');
});

// ── 4. The copy ──────────────────────────────────────────────────────────

test('every message the flow asks for exists in English', () => {
  const dir = 'frontend/src/features/review-flow/';
  const ids = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, dir))) {
    const src = read(dir + f);
    for (const m of src.matchAll(/'((?:communities|settings):[a-zA-Z0-9_.]+)'/g)) ids.add(m[1]);
  }
  assert.ok(ids.size > 40, `found ${ids.size} ids`);
  const has = (id) => { try { return !!message(id); } catch { return false; } };
  for (const id of ids) {
    // A message read with a count is written as its _one/_other pair.
    assert.ok(has(id) || (has(`${id}_one`) && has(`${id}_other`)), `missing ${id}`);
  }
});

test('a vote taken back leaves the saved-vote store, so no screen keeps it answered', () => {
  const cards = loadTsx('frontend/src/features/dev-board/card/cards-store.ts');
  cards.publishVoteSaved(9001, 'yes', 4);
  assert.equal(cards.voteSavedStore.get()['9001'].vote, 'yes');
  cards.publishVoteSaved(9001, null, 4);
  assert.equal('9001' in cards.voteSavedStore.get(), false);
  const before = cards.voteSavedStore.get();
  cards.publishVoteSaved(9002, null, null);
  assert.equal(cards.voteSavedStore.get(), before, 'nothing to forget: the store is untouched');
});

// ── 5. A picture for every card, a short line, changes first ──────────

test('every item gets a picture: shots, a pair, a drawn benefit or a drawn decision', () => {
  const shape = (v, shots) => (shots && shots.screens ? { screens: shots.screens } : null);
  const items = model.toReviewItems([
    feedItem({ id: 1, shots: { screens: [SCREEN] } }),
    feedItem({ id: 2, title: 'Fix the invite link that never opened', shots: null }),
    feedItem({ id: 3, kind: 'governance', shots: null, decision: { kind: 'close_issue', issueNumber: 5 } }),
    feedItem({ id: 4, kind: 'governance', shots: null, decision: { kind: 'something_new' } }),
    feedItem({ id: 5, shots: { claims: [], benefit: { kind: 'speed', area: 'messages', before: '85 KB', after: '46 KB' } } }),
    feedItem({ id: 6, shots: null, benefit: { kind: 'security', area: 'accounts' } }),
  ], shape);
  assert.deepEqual(items.pop().picture, { kind: 'benefit', benefit: 'security', area: 'accounts', token: null }, 'the feed row\'s own benefit counts too');
  assert.deepEqual(items.map((i) => i.picture.kind), ['shots', 'benefit', 'decision', 'decision', 'benefit']);
  assert.equal(items[1].picture.benefit, 'fixed');
  assert.equal(items[2].picture.decision, 'close_issue');
  assert.equal(items[3].picture.decision, 'decision', 'an unknown decision kind is drawn as a group decision');
  assert.deepEqual(items[4].picture, { kind: 'benefit', benefit: 'speed', area: 'messages', token: { before: '85 KB', after: '46 KB' } }, 'a declared benefit wins over the guess');
  for (const i of items) assert.match(i.ground, /^#[0-9A-F]{6}$/i);
});

test('the benefit is read from the title first, the summary only for work nobody sees', () => {
  const g = model.guessBenefit;
  assert.equal(g('Make the deferred tap-save tests run on mock timers'), 'behind');
  assert.equal(g('Add a one-tap light/dark switch to the top bar'), 'effort');
  assert.equal(g('Usage analytics are off by default, with a Share usage analytics switch'), 'security');
  assert.equal(g('Add rest timer to Gym Tracker'), 'more', '"Tracker" in a name is not privacy');
  assert.equal(g('Stop the rest timer when you go back from a workout'), 'fixed');
  assert.equal(g('Explain retry limit with last deploy error in Build log panel'), 'clarity');
  assert.equal(g('Polish the home lobby'), 'results');
  assert.equal(g('Category', 'Nothing in the game changes.'), 'behind');
  assert.equal(g('Category'), 'more');
});

test('the area is the project for an app, and named for Homeroom itself', () => {
  assert.equal(model.guessArea('Add a timer', 'gym-tracker-1'), 'app');
  assert.equal(model.guessArea('The Mayor answers in threads', model.PLATFORM_SLUG), 'agents');
  assert.equal(model.guessArea('Votes show at once', model.PLATFORM_SLUG), 'proposals');
  assert.equal(model.guessArea('Something else', model.PLATFORM_SLUG), 'platform');
});

test('the change line is the first declared change, else the first sentence, never a wall', () => {
  assert.equal(model.changeLine('A link nobody used says so.', 'Long summary. More.'), 'A link nobody used says so.');
  assert.equal(model.changeLine('', 'What changes for people Nothing in the game changes. The tests do.'), 'Nothing in the game changes.');
  const long = model.changeLine('', 'word '.repeat(80));
  assert.ok(long.length <= 141 && long.endsWith('…'), long);
  // The title is the one model of a change's, cleaned once for every summary.
  const change = loadTsx('frontend/src/features/dev-board/card/change.ts');
  assert.equal(change.cleanTitle('implement this change in the app: TITLE: Add comments'), 'Add comments');
  assert.equal(model.toReviewItems([feedItem({ title: 'Implement this change in the app: Add comments' })], () => null)[0].title, 'Add comments');
});

test('changes come first, group decisions after', () => {
  const order = model.orderForReview([{ key: 'g1', kind: 'governance' }, { key: 'p1', kind: 'proposal' }, { key: 'g2', kind: 'governance' }, { key: 'p2', kind: 'proposal' }]);
  assert.deepEqual(order.map((i) => i.key), ['p1', 'p2', 'g1', 'g2']);
});

test('the title shot zooms in on the biggest change, not every change at once', () => {
  const busy = { ...SCREEN, regions: [{ n: 1, a: [10, 10, 40, 20], b: null }, { n: 2, a: [20, 600, 300, 120], b: null }] };
  assert.deepEqual(model.largestRegion(busy), { x: 20, y: 600, w: 300, h: 120 });
  const crop = model.titleCrop(busy, { w: 300, h: 200 });
  assert.ok(crop.place.ty < -400, 'it moves to the big change far down the screen');
});

test('a project\'s Needs you always draws the same flow', () => {
  const src = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.doesNotMatch(src, /useReviewFlowEnabled/);
  assert.match(src, /tab === 'needs' && slug \? \([\s\S]*?<ProjectReviewFlow slug=\{slug\}/);
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(flow, /export function ProjectReviewFlow\(/);
  assert.match(flow, /all\.filter\(\(it\) => it\.app && slugs\.includes\(it\.app\.slug\)\)/);
});


// ── 6. The title shot's composition (the prototype's rules) ─────────────

const CARD = { w: 358, h: 268 };
function screenWith(regions, over = {}) {
  return { viewport: 'phone', width: 390, before: { url: 'b.png', height: 844 }, after: { url: 'a.png', height: 844 }, regions, ...over };
}

test('one change: 62% of the binding side, or real size when it fits, centred at 48%, never past the captured pixels', () => {
  // A small control (60x30): real size fits, so it is not blown up past 1x.
  const small = model.composeTitle(model.piecesOf([screenWith([{ n: 1, a: [100, 200, 60, 30], b: null }])]), CARD, '#ECE6CE');
  assert.equal(small.rule, 'single');
  const p = small.plates[0];
  assert.ok(Math.abs(p.img.width - 390) < 0.5, 'shown at 1x: the still has one pixel per point');
  assert.ok(Math.abs((p.y + p.h / 2) - CARD.h * 0.48) < 0.5, 'centred 48% down');
  // A wide section (370x300): framed at 62% of the binding side.
  const big = model.composeTitle(model.piecesOf([screenWith([{ n: 1, a: [10, 100, 370, 300], b: null }])]), CARD, '#ECE6CE');
  const q = big.plates[0];
  assert.ok(q.w <= CARD.w * 0.92 + 0.5 && q.h <= CARD.h * 0.92 + 0.5, 'inside the wide allowance');
  assert.ok(Math.max(q.w / CARD.w, q.h / CARD.h) >= 0.62 - 0.01, 'binding side at least 62%');
});

test('a thin strip gets real context, never a sliver', () => {
  const [piece] = model.piecesOf([screenWith([{ n: 1, a: [0, 400, 390, 20], b: null }])]);
  assert.ok(piece.box.w / piece.box.h <= 3.3, `strip widened to ${piece.box.w}x${piece.box.h}`);
});

test('noise is dropped and near areas are one piece', () => {
  const pieces = model.piecesOf([screenWith([
    { n: 1, a: [20, 100, 200, 60], b: null },
    { n: 1, a: [20, 170, 200, 40], b: null },
    { n: 0, a: [300, 700, 10, 10], b: null },
  ])]);
  assert.equal(pieces.length, 1, 'the two named areas 10px apart merge; the unnamed speck goes');
});

test('two to four changes: a grid at one common scale; too small becomes a deck', () => {
  const two = model.composeTitle(model.piecesOf([screenWith([{ n: 1, a: [20, 100, 160, 60], b: null }, { n: 2, a: [20, 500, 160, 60], b: null }])]), CARD, '#F7E07A');
  assert.equal(two.rule, 'grid');
  assert.equal(two.plates.length, 2);
  assert.ok(Math.abs(two.plates[0].img.width - two.plates[1].img.width) < 0.01, 'one common scale');
  const many = model.composeTitle(model.piecesOf([1, 2, 3, 4, 5].map(() => null).map((_, i) => screenWith([{ n: 1, a: [10, 50, 370, 300], b: null }], { after: { url: `s${i}.png`, height: 844 } }))), CARD, '#F2958A');
  assert.equal(many.rule, 'deck');
  assert.equal(many.plates.length, 4, 'a lead and three back plates at most');
  assert.ok(many.plates.slice(1).every((p) => p.img === null && /^#[0-9a-f]{6}$/.test(p.fill)), 'back plates are plain tones');
  assert.ok(many.plates[1].w < many.plates[0].w && many.plates[2].w < many.plates[1].w, 'each back plate narrower');
});

test('a still is never shown larger than its saved pixels allow on the display', () => {
  const at = (density, display) => model.densityOf({ ...SCREEN, density }, display);
  assert.equal(at(undefined, 3), 1, 'a 1x still keeps today\'s size');
  assert.equal(at(3, 3), 1);
  assert.equal(at(3, 2), 1.5);
  assert.equal(at(8.2, 2), 4.1);
  const view = read('public/js/app-view.js');
  assert.match(view, /const density = Number\(screen\.density\) >= 1 \? Number\(screen\.density\) : 1;/);
});

test('transitions end on their last frame, with a timer only as rescue', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /whenDone\(opening, \(\) => settle\(k\), OPEN_MS\)/, 'a screen opening from its plate');
  assert.match(src, /whenDone\(closing, done, CLOSE_MS\)/, 'and back onto it');
  assert.match(src, /whenDone\(sliding, end, OPEN_MS\)/, 'from tile to tile');
  assert.match(src, /whenDone\(sliding, settle, PUSH_MS\)/, 'Next\'s push');
  assert.match(src, /later\(once, ms \+ 1500\)/);
});
// ── 6b. The sheet, the strip and an opened screen ───────────────────────

const sheetScreen = (regions, extra = {}) => ({
  viewport: 'phone', width: 390, density: 1,
  before: { url: 'b.png', height: 844 }, after: { url: 'a.png', height: 844 },
  regions, ...extra,
});

test('a row the change only pushed along is not what it changed; a removed part keeps its place', () => {
  const moved = { n: 1, b: [16, 212, 357, 17], a: [16, 239, 357, 18] };
  const line = { n: 1, b: null, a: [111, 180, 170, 18], bMark: [111, 180, 170] };
  assert.equal(model.onlyMoved(moved), true, 'the same size, somewhere else');
  assert.equal(model.onlyMoved(line), false, 'new on the after side');
  assert.equal(model.onlyMoved({ n: 1, b: [10, 10, 50, 20], a: [10, 10, 50, 20] }), false, 'changed in place');
  assert.deepEqual(model.changedRegions(sheetScreen([moved, line])), [line]);
  // A part the change took away keeps only a mark line after; its box is where it was.
  const removed = { n: 1, b: [29, 378, 332, 212], a: null, aMark: [37, 521, 65] };
  assert.deepEqual(model.afterBox(removed), { x: 29, y: 378, w: 332, h: 212 });
  // The title piece is built from the same rule, so it never frames a row that only moved.
  const [piece] = model.piecesOf([sheetScreen([moved, line])]);
  assert.equal(piece.box.x, 111);
});

test('the sheet has one plate per screen at one scale, stacked or two to a row, never a deck', () => {
  const wide = sheetScreen([{ n: 1, a: [16, 300, 358, 60], b: [16, 300, 358, 60] }]);
  const three = model.composeSheet([wide, wide, wide], { w: 351, h: 368 });
  assert.equal(three.length, 3, 'every screen can be tapped');
  assert.deepEqual(three.map((p) => p.screen), [0, 1, 2]);
  assert.ok(three.every((p) => Math.abs(p.s - three[0].s) < 1e-9), 'one scale');
  assert.ok(three[1].y > three[0].y + three[0].h - 1, 'stacked, in order');
  assert.ok(three.every((p) => p.x >= 0 && p.x + p.w <= 351 + 1e-6 && p.y >= 0 && p.y + p.h <= 368 + 1e-6), 'inside the picture');
  assert.ok(three.every((p) => p.s <= 1 + 1e-9), 'a 1x still is never drawn larger than itself');
  // Tall, narrow changes would be cut to slivers in a stack: they sit two to a row, whole.
  const narrow = sheetScreen([{ n: 1, a: [20, 300, 120, 200], b: [20, 300, 120, 200] }], { density: 3 });
  const pairs = model.composeSheet([narrow, narrow, narrow], { w: 351, h: 368 }, 3);
  assert.ok(pairs[1].x > pairs[0].x, 'two to a row');
  assert.ok(pairs.every((p) => p.box.y <= 300 && p.box.y + p.box.h >= 500), 'each change whole in its plate');
});

test('crops end on blank rows, and never cut into the change', () => {
  // A still read at one sample per point: a flat ground with text rows at 100-110 and 140-150.
  const w = 390; const h = 844;
  const lum = new Uint8Array(w * h).fill(240);
  const text = (y0, y1) => { for (let y = y0; y < y1; y++) for (let x = 20; x < 300; x += 3) lum[y * w + x] = 20; };
  text(100, 110); text(140, 150);
  const ink = { w, h, lum };
  const snapped = model.snapRows({ x: 0, y: 105, w: 390, h: 60 }, ink, { x: 20, y: 140, w: 280, h: 10 }, 120);
  assert.ok(snapped.y <= 100 || (snapped.y >= 110 && snapped.y <= 140), 'the top is on a blank row');
  assert.ok(snapped.y <= 140 && snapped.y + snapped.h >= 150, 'the change stays whole');
  assert.deepEqual(model.snapRows({ x: 0, y: 105, w: 390, h: 60 }, null, null, 120), { x: 0, y: 105, w: 390, h: 60 }, 'without the still, as computed');
});

test('an opened screen is framed on its declared change, at real size at most', () => {
  const s = sheetScreen([
    { n: 1, b: null, a: [111, 180, 170, 18], bMark: [111, 180, 170] },
    { n: 0, b: [16, 212, 357, 17], a: [16, 239, 357, 18] },
    { n: 0, b: [35, 700, 321, 47], a: [35, 727, 321, 47] },
  ], { density: 3 });
  const { place, cut } = model.openPlace(s, { w: 351, h: 360 }, 3);
  assert.equal(place.scale, 1, 'a 3x still on a 3x screen: real size, not the whole screen shrunk');
  assert.ok(cut && cut.y >= 175 && cut.y <= 185, 'the dim\'s hole is the declared change');
  // A tile is a square round where that change starts.
  const tile = model.tileCrop(s, 64, 3);
  assert.ok(tile.scale > 0 && tile.scale <= 1);
  assert.ok(-tile.ty / tile.scale <= 180 && -tile.ty / tile.scale + 64 / tile.scale >= 198, 'the change is inside the tile');
});

// ── 7. A wide window ─────────────────────────────────────────────────────

// The vote card's hairline is drawn OUTSIDE its edge. Under the standard
// look the page, its bar and the stage behind the picture are all the card's
// own colour and fill the card, so an inset line is painted over on their
// sides and only shows round the details panel. Just outside the rounded
// edge nothing covers it, and the brand look draws its card line there too.
test('the vote card\'s hairline is drawn outside its edge, so every side shows it', () => {
  const css = read('public/css/app.css');
  const rule = css.match(/^html:root :is\(#dev-workshop \.dev-ws\[data-ws-tab="needs"\], #workshop-screen \[data-workshop-pane="needs"\]\) \.rf-page \{([^}]*)\}$/m);
  assert.ok(rule, 'the standard look\'s Needs you vote card rule is there');
  const shadow = (rule[1].match(/box-shadow:\s*([^;]*);/) || [])[1];
  assert.equal(shadow && shadow.trim(), '0 0 0 1px var(--wip-card-line)',
    'the line sits outside the card: its bar and stage are its own colour and would cover an inset line');
  assert.doesNotMatch(rule[1], /inset 0 0 0 1px var\(--wip-card-line\)/);
  // The card itself is unchanged: the look's corners and colour.
  assert.match(rule[1], /border-radius: var\(--wip-card-radius\);/);
  assert.match(rule[1], /background: var\(--wip-card-bg\);/);
});

test('on a wide window the run is one column as wide as the page', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const css = read('public/css/app.css');
  const cap = Number((src.match(/^const COLUMN = (\d+);$/m) || [])[1]);
  assert.equal(cap, 520, 'the change page\'s own width');
  // The picture is drawn to the box it gets, whatever the column's width (beside its details it is wider);
  // the window's width only seeds the first change's guess.
  assert.match(src, /w: Math\.max\(1, Math\.min\(COLUMN, typeof window !== 'undefined' \? window\.innerWidth : 390\) - 56\),/);
  assert.doesNotMatch(src, /Math\.min\(520\b/, 'one number, not two copies of it');
  const col = css.match(/\.rf-run, \.rf-feed-note \{([^}]*)\}/);
  assert.ok(col, 'the run\'s pane and its notes share one column rule');
  assert.match(col[1], new RegExp(`max-width: ${cap}px;`));
  assert.match(col[1], /margin-inline-start: auto; margin-inline-end: auto;/);
  assert.match(css, new RegExp(`\\.rf-page \\{[^}]*width: min\\(100%, ${cap}px\\); margin-inline: auto;`));
  assert.match(src, /<div role="alert" className="rf-feed-note [^"]*" data-needs-error="">/);
  assert.match(src, /data-needs-empty="" data-review-flow="">/);
  // The run is fixed in the render that has the read.
  assert.match(src, /if \(shaped && !list && !error\) \{[\s\S]{0,160}\s+const back = backInRun\(shaped, came\.current\);\s+setList\(shaped\);/);
  assert.match(src, /<div ref=\{anchorRef\} className="rf-run rf-loading" data-review-flow=""/);
});
test('Needs you\'s own page draws as a project\'s does: what a change does beside it, the same card and end page (2 Dec 2026)', () => {
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  const needs = read('frontend/src/features/review-flow/project-needs.tsx');
  const css = read('public/css/app.css');
  // The run asks for the side card on the cross-project page too, where there is no project to name it.
  assert.match(flow, /const beside = useDescBeside\(slug, project, header === 'communities'\);/);
  // The hook honours the third argument: the side card is drawn with or without a project.
  assert.match(needs, /export function useDescBeside\(slug\?: string, project\?: string, everywhere = false\): boolean \{/);
  assert.match(needs, /const drawn = useDrawn\(slug, project\) \|\| everywhere;/);
  // app.css matches the cross-project pane wherever it draws a project's Needs you.
  const scope = ':is(#dev-workshop .dev-ws[data-ws-tab="needs"], #workshop-screen [data-workshop-pane="needs"])';
  assert.ok(css.includes(`html:root ${scope} .rf-page {`), 'the change card is the look\'s card here too');
  assert.ok(css.includes(`html:root ${scope} .rf-end-alone {`), 'the end page is the look\'s page here too');
  assert.ok(css.includes(`html:root ${scope} .rf-page-wrap { --rf-page: var(--wip-card-bg); }`), 'its page ground is the card\'s colour');
  assert.ok(css.includes('html:root :is(#dev-workshop, #workshop-screen) .rf-page-wrap[data-rf-beside] {'), 'the side card is placed beside the change here too');
  // The 672px column it was given gives way to the page\'s own gutters and type.
  assert.ok(css.includes('html:root #workshop-screen > div:has(> [data-workshop-pane="needs"]) { max-width: none;'), 'the page takes the look\'s width, type and accent');
});

test('Needs you\'s own page, with nothing waiting anywhere, shows the caught-up card and three doors on (3 Dec 2026)', () => {
  const flow = read('frontend/src/features/review-flow/review-flow.tsx');
  const needs = read('frontend/src/features/review-flow/project-needs.tsx');
  // The empty branch keeps the one call every caller makes: with no project it is Needs you's own page.
  assert.match(flow, /<ProjectNeedsEmpty slug=\{slug\} project=\{project\} anchorRef=\{anchorRef\}>/);
  // The plain line stays for every other caller.
  assert.match(flow, /data-needs-empty="" data-review-flow="">/);
  // Drawn with no project, it speaks for every project and offers its own doors.
  assert.match(needs, /const drawn = useDrawn\(slug, project\) \|\| \(!slug && !project\);/);
  assert.match(needs, /project \? t\('communities:reel\.emptyProject', \{ project \}\) : t\('communities:reel\.empty'\)/);
  assert.match(needs, /\{project \? <ProjectWaysIn slug=\{slug\} project=\{project\} \/> : <NeedsWaysOn \/>\}/);
  assert.match(needs, /openCommunitiesPage/);
  assert.match(needs, /window\.location\.hash = BOT_TAB/);
  for (const id of [
    'communities:reel.caughtUp.all.communities.title', 'communities:reel.caughtUp.all.communities.text',
    'communities:reel.caughtUp.all.threads.title', 'communities:reel.caughtUp.all.threads.text',
    'communities:reel.caughtUp.all.home.title', 'communities:reel.caughtUp.all.home.text',
  ]) assert.ok(needs.includes(`t('${id}')`), `${id} is drawn`);

  // The card as a person gets it: the look's check mark, its heading and the cross-project sentence, then three doors.
  const mod = loadTsx('frontend/src/features/review-flow/project-needs.tsx');
  const ref = { current: null };
  const html = renderToHtml(createElement(mod.ProjectNeedsEmpty, { anchorRef: ref },
    createElement('p', { className: 'rf-feed-note', 'data-needs-empty': '', 'data-review-flow': '' }, 'fallback')));
  assert.match(html, /^<div class="wip-needs" data-needs-empty="" data-review-flow="">/, 'the wrapper is kept');
  assert.match(html, /class="wip-caught"/);
  assert.match(html, /class="wip-caught-title">You&#x27;re all caught up</);
  assert.match(html, /class="wip-caught-text">Nothing is waiting on you in any of your projects\.</);
  assert.match(html, /class="wip-ways" data-needs-ways=""/);
  assert.match(html, />While you&#x27;re here</);
  assert.doesNotMatch(html, /See what&#x27;s being built/, 'a project\'s own doors are not drawn here');
  for (const [mark, title, text] of [
    ['1', 'Your communities', 'Every community you are in'],
    ['2', 'All workshop threads', 'What is being built across your projects'],
    ['3', 'Home', 'Your pinned apps and communities to join'],
  ]) {
    assert.match(html, new RegExp(`data-mark="${mark}"`));
    assert.ok(html.includes(`class="wip-caught-door-title">${title}<`), `${title} is a door`);
    assert.ok(html.includes(`class="wip-caught-door-sub">${text}<`), `${title}'s line is drawn`);
  }

  // A project's own page is untouched: its name in the sentence, its own three doors.
  const projectHtml = renderToHtml(createElement(mod.ProjectNeedsEmpty, { slug: 'plant-pal', project: 'Plant Pal', anchorRef: ref },
    createElement('p', null, 'fallback')));
  assert.match(projectHtml, /class="wip-caught-text">Nothing is waiting on you in Plant Pal\.</);
  assert.match(projectHtml, /See what&#x27;s being built/);
  assert.doesNotMatch(projectHtml, /All workshop threads/);
});

test('a small change inside a close-up is drawn from it, big and sharp; without one it keeps the still\'s size', () => {
  const small = { ...SCREEN, regions: [{ n: 1, b: [100, 300, 50, 20], a: [100, 300, 50, 20] }] };
  const card = { w: 358, h: 358 };
  const plain = model.composeTitle(model.piecesOf([small]), card, '#ffffff').plates[0];
  assert.equal(plain.img.url, small.after.url);
  assert.ok(Math.abs(plain.w / 82 - 1) < 1e-6, 'a 1x still is never shown larger than itself');
  const closeup = { url: `/api/apps/a/proposals/1/shots/${'c'.repeat(32)}?density=device`, rect: { x: 80, y: 260, w: 100, h: 100 }, density: 8.2 };
  const sharp = model.composeTitle(model.piecesOf([{ ...small, closeups: [closeup] }]), card, '#ffffff').plates[0];
  assert.equal(sharp.img.url, closeup.url);
  const s = sharp.w / 82;
  assert.ok(s > 2.4 && s < 2.6, `the piece takes its 62% of the card (${s})`);
  assert.equal(Math.round(sharp.img.width), Math.round(100 * s), 'the close-up is laid out at the plate\'s scale');
  assert.equal(Math.round(sharp.img.left), Math.round((80 - 84) * s));
  // On a 3x display the same close-up allows 8.2 / 3 = 2.7x.
  assert.ok(model.pieceDensity({ screen: { ...small, closeups: [closeup] }, box: { x: 100, y: 282, w: 50, h: 56 } }, { x: 84, y: 266, w: 82, h: 88 }, 3) > 2.7);
  // A close-up that does not hold the whole plate is not used.
  const elsewhere = { ...closeup, rect: { x: 200, y: 260, w: 100, h: 100 } };
  assert.equal(model.composeTitle(model.piecesOf([{ ...small, closeups: [elsewhere] }]), card, '#ffffff').plates[0].img.url, small.after.url);
});

test('_workshopVisuals passes a screen\'s close-ups through, and only valid ones', () => {
  const src = read('public/js/app-view.js');
  assert.match(src, /a\.variant === 'closeup' && a\.side === 'head' && a\.media === 'png'\s*&& a\.storyId === screen\.shot && a\.viewport === screen\.viewport && urlOk\(a\.url\)/);
  assert.match(src, /Number\(a\.density\) > 1/);
  // #7438: close-ups are taken in the light look only, so a dark after still
  // carries none rather than pasting a pale box over the dark screen.
  assert.match(src, /const closeups = \(head\.theme \|\| 'light'\) !== 'light' \? \[\] : /);
});

test('from 768px the change card is a panel in the pane, as tall as its room, and nothing behind it dimmed', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  const css = read('public/css/app.css');
  const at = css.indexOf('/* From 768px the change card is a panel inside the pane:');
  assert.ok(at > 0, 'the wide-window block is there');
  const block = css.slice(at, css.indexOf('\n}\n', css.indexOf('@media (min-width: 768px) {', at)) + 3);
  assert.match(block, /@media \(min-width: 768px\) \{\n  \.rf-page \{ border-radius: 20px; box-shadow: 0 0 0 1px var\(--rf-line\); \}/, 'rounded, one hairline');
  // Its room is read off the page with 16px clear under it, on a phone 12.
  assert.match(src, /const PHONE_CLEAR = 12;\nconst FOOT_CLEAR = 16;/);
  // Nothing behind the page is dimmed or clickable, and no shadow lifts it.
  assert.doesNotMatch(block, /rf-page-dim/);
  assert.doesNotMatch(block, /0 24px 64px/);
  assert.doesNotMatch(src, /dimRef|rf-page-dim/);
});

test('a downward swipe on a change moves on: Skip before a vote, Next after one, never on the picture', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  // Touch and pen only, and only from the top of the stage.
  assert.match(src, /if \(e\.pointerType !== 'touch' && e\.pointerType !== 'pen'\) return;/);
  assert.match(src, /const stage = stageRef\.current;\s*if \(!item \|\| !stage \|\| stage\.scrollTop > 0 \|\| sheetOpen\(sheet\) \|\| panelOpen\(sheet\) \|\| desc \|\| busy\.current\) return;/);
  // The picture keeps its own gestures, and controls their taps.
  assert.match(src, /el\?\.closest\('\[data-rf-picture\], \.rf-sheet, \.rf-desc-wrap, button, a, input, textarea'\)/);
  // On release: down, and clearly down rather than sideways.
  assert.match(src, /if \(dy >= 72 && dy > 2 \* Math\.abs\(dx\)\) \{/);
  assert.match(src, /onPointerMove=\{swipeMove\}/);
  assert.match(src, /if \(votes\[item\.key\]\) goNext\(\); else skip\(\);/);
  assert.match(src, /onPointerDown=\{swipeStart\}/);
  assert.match(src, /onPointerUp=\{\(e\) => swipeEnd\(e, false\)\}/);
  assert.match(src, /onPointerCancel=\{\(e\) => swipeEnd\(e, true\)\}/);
  // No preventDefault and no touch-action change: native scrolling stays.
  assert.doesNotMatch(src, /preventDefault\(\)/);
  assert.doesNotMatch(src.replace(/[\s\S]*?const swipeStart/, ''), /touch-action/);
});

// ── #6098: a keyboard vote keeps the reader's place ────────────────────
//
// The pair used to be `disabled` while a vote was on its way, which dropped
// keyboard focus to the page. It is shown busy (`aria-disabled`) instead, so
// it keeps focus, and a No sent with its reason comes back to No.

test('#6098: Yes and No are shown busy, not switched off, so they keep keyboard focus; a panel gives focus back to its answer', () => {
  const vs = read('frontend/src/features/review-flow/vote-sheet.tsx');
  assert.doesNotMatch(vs, /rf-vote-btn[^"]*"[^>]*disabled=\{busy\}/, 'no answer is switched off mid-vote');
  assert.match(vs, /data-rf-vote="yes" aria-disabled=\{busy \|\| undefined\}/);
  assert.match(vs, /data-rf-vote="no" aria-disabled=\{busy \|\| undefined\}/);
  // A button that can still be pressed has to refuse the press itself.
  assert.match(vs, /const tap = \(v: Vote\) => \{\s*\/\/[\s\S]*?if \(busy\) return;/);
  // The rendered answers carry no disabled attribute, at rest or on a vote.
  for (const props of [{}, { state: 'voted', vote: 'yes' }]) {
    assert.doesNotMatch(sheetHtml(props), /rf-vote-btn[^>]*\sdisabled=/, JSON.stringify(props));
  }
  // A panel opens on its first thing to do, and Send or Cancel comes back to the answer it was about.
  assert.match(vs, /if \(state === 'yes'\) sendRef\.current\?\.focus\(\{ preventScroll: true \}\);/, 'Send, not the optional box: no keyboard raised for a one-tap Yes');
  assert.match(vs, /querySelector<HTMLElement>\(`\[data-rf-vote="\$\{refocus\.to\}"\]`\)\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(read('public/css/app.css'), /\.rf-vote-btn\[aria-disabled="true"\] \{ opacity: \.6; \}/);
});

// #6199: the run's order is the feed's — the changes that decide come first
// (the server's decidingFirst). A fresh or remounted run opens on the first
// change, so a feed of [deciding, advisory] opens on the deciding one rather
// than on the advisory row below it. The vote-type chips that narrowed the run
// to one kind are gone (Dec 2026): nothing above the card, on either page.
test('#6199: the run opens on the change that decides, with no vote-type chips to narrow it', () => {
  const src = read('frontend/src/features/review-flow/review-flow.tsx');
  assert.match(src, /const run = list \|\| \[\];/, 'the run is the feed as it came');
  assert.doesNotMatch(src, /VoteTypeChips|filterByVoteType|voteTallies|pickFilter|vote-filter/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'frontend/src/features/workshop/vote-filter.tsx')), 'the chips\' module is gone');
  assert.doesNotMatch(read('public/css/app.css'), /needs-vote-chips/);
  // The card's first row is its top row.
  const card = src.slice(src.indexOf('<div ref={safeRef} className="rf-safe-probe"'));
  assert.match(card, /^<div ref=\{safeRef\} className="rf-safe-probe" aria-hidden="true" \/>\s*\{\/\*[^*]*\*\/\}\s*<div className="rf-top" data-rf-top="">/);
  const feed = [feedItem({ id: 41 }), feedItem({ id: 42, advisory: true })];
  const shaped = model.orderForReview(model.toReviewItems(feed, () => null));
  assert.equal(shaped.find((it) => it.kind !== 'governance').id, 41, 'the deciding change is where a remounted run opens');
  assert.equal(shaped.filter((it) => it.advisory).length, 1, 'the advisory mark survives to the flow');
  // The server still puts the votes that decide first.
  assert.match(read('src/routes/workshop-overview.js'), /decidingFirst/);
});

test('a long URL or word wraps in the summary and the side card instead of running off the side', () => {
  const css = read('public/css/app.css');
  assert.match(css, /\n\.rf-desc-text \{[^}]*white-space: pre-line; overflow-wrap: anywhere; \}/);
  // The summary keeps its two-line clamp; a long run wraps inside it and ends in the ellipsis.
  assert.match(css, /\n\.rf-claim \{[^}]*overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; \}/);
  assert.match(css, /\.rf-title-btn \{[^}]*overflow-wrap: anywhere;/, 'and the title');
});

// ── Frames: what each change is about (PR 6958) ──────────────────────────
//
// The run publishes each change's frame (the element its shots agent shot,
// services/shots-diff.js) beside the areas that differ. Every framing here
// takes, best first, the frame, the declared areas, the undeclared ones, the
// screen's top; outlines and the seam's soft stops stay on the areas.

// PR 6958's desktop screen: the claim is the top bar's line; what differed
// was two strips of card text far below, numbered for no change.
const PR6958 = (over = {}) => ({
  viewport: 'desktop', width: 1280, density: 1,
  before: { url: 'b.png', height: 800 }, after: { url: 'a.png', height: 800 },
  regions: [{ n: 0, b: [40, 615, 400, 12], a: [40, 615, 400, 12] }, { n: 0, b: [40, 671, 400, 12], a: [40, 671, 400, 12] }],
  frames: [{ n: 1, b: [0, 0, 1280, 52], a: [0, 0, 1280, 52] }],
  changes: [1],
  ...over,
});
const insideTop = (b, label) => assert.ok(b.y <= 0 + 1 && b.y + b.h >= 52 - 1 && b.y + b.h < 600, `${label}: ${JSON.stringify(b)}`);
// Where a placement puts the screen's top rows: on screen, inside the view.
const showsTop = (place, view, label) => {
  const top = place.ty; const foot = 52 * place.scale + place.ty;
  assert.ok(top >= -1 && foot <= view.h + 1, `${label}: the top bar is in view (${top}..${foot})`);
};

test('every framing frames on the change\'s frame, not on what differs elsewhere', () => {
  const s = PR6958();
  insideTop(model.focusBox(s, ['before', 'after'], 16), 'focusBox');
  assert.deepEqual(model.frameBox(s, ['after']), { x: 0, y: 0, w: 1280, h: 52 });
  const title = model.titleCrop(s, { w: 300, h: 200 });
  assert.ok(title.place.ty > -10, 'the title shot is the top of the screen');
  const view = { w: 351, h: 360 };
  const { place, cut } = model.openPlace(s, view, 1);
  showsTop(place, view, 'openPlace');
  assert.ok(cut && cut.y < 20 && cut.y + cut.h <= 53 && cut.w > 1200, `the landing dim's hole is the top bar (kept 4pt inside the picture): ${JSON.stringify(cut)}`);
  const tile = model.tileCrop(s, 64, 1);
  assert.ok(-tile.ty / tile.scale < 52, 'the tile starts in the top bar');
  const [piece] = model.piecesOf([s]);
  assert.ok(piece.box.y === 0 && piece.box.h >= 52, 'the sheet\'s piece is the top bar, widened to readable context');
  assert.ok(model.mainPiece(s).box.y === 0);
  const [mark] = model.pictoMarks(s, 14, 24);
  assert.ok(mark.y === 0 && mark.w === 14, 'the pictogram points at the top bar, across the screen');
  // The seam's soft stops are on what differs, never on the frame.
  const stops = model.seamStops(s, { scale: 1, tx: 0, ty: 0 }, 1280);
  assert.ok(stops.length > 0);
  assert.ok(model.seamStops({ ...s, regions: [] }, { scale: 1, tx: 0, ty: 0 }, 1280).length === 0, 'a frame is no stop');
});

test('without a frame, the declared areas lead; then any area; then the screen\'s top', () => {
  const declared = { n: 1, b: [20, 300, 200, 40], a: [20, 300, 240, 60] };
  const other = { n: 0, b: [40, 615, 400, 12], a: [40, 615, 400, 12] };
  const both = PR6958({ frames: [], regions: [other, declared] });
  const box = model.focusBox(both, ['before', 'after'], 16);
  assert.ok(box.y >= 280 && box.y + box.h <= 380, `the declared area: ${JSON.stringify(box)}`);
  assert.ok(model.titleCrop(both, { w: 300, h: 200 }).place.ty < -200, 'the title shot moves to the declared area');
  const undeclared = PR6958({ frames: [] });
  const loose = model.focusBox(undeclared, ['after'], 16);
  assert.ok(loose.y >= 590 && loose.y + loose.h <= 700, `any area: ${JSON.stringify(loose)}`);
  assert.deepEqual(model.focusBox(PR6958({ frames: [], regions: [] }), ['after'], 16), { x: 0, y: 0, w: 1280, h: 800 }, 'the top');
  // A frame with only its after side (something new) frames both sides there.
  const fresh = PR6958({ frames: [{ n: 1, b: null, a: [20, 400, 300, 80] }] });
  assert.deepEqual(model.frameBox(fresh, ['before']), { x: 20, y: 400, w: 300, h: 80 });
  // A frame numbered for no change is not one.
  assert.equal(model.frameBox(PR6958({ frames: [{ n: 0, b: [0, 0, 10, 10], a: [0, 0, 10, 10] }] }), ['after']), null);
});

test('the feed shapes a run\'s frames onto its screens, and outlines only its areas', () => {
  const src = read('public/js/app-view.js');
  const shape = src.slice(src.indexOf('  _workshopVisuals(visuals, shots = null, theme = null) {'), src.indexOf('  _workshopExcerpt(text'));
  assert.match(shape, /const frames = \(Array\.isArray\(screen\.frames\) \? screen\.frames : \[\]\)\.map\(\(f\) => \(\{\n\s+n: f && f\.story \? Math\.max\(0, numberOf\(f\.story\)\) : 0,/);
  assert.match(shape, /\.\.\.\(frames\.length \? \{ frames \} : \{\}\),/);
  // A change's page draws the same screens with the slider, which frames on
  // them and outlines nothing (review-flow/shots-viewer.tsx).
  assert.match(read('frontend/src/features/review-flow/shots-model.ts'), /const shaped = shape \? shape\(null, raw, mode\) : null;/);
});
