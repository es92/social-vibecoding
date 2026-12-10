'use strict';

// 8 Dec 2026 (request #7529): a change's card in its part of a private
// thread with Homeroom bot, held under the thread's head while the reader is
// in that part, and the building card at the thread's foot
// (frontend/src/features/messages/thread-change-cards.tsx). Without a
// browser: where the cards go, which rows the head holds as the thread
// scrolls, what the building card says, and that the thread page mounts
// all of it. The server's side (startId, startedAt, typicalMinutes) is
// pinned by tests/private-thread-changes.test.js.
//
// Run with: node --test tests/thread-change-cards.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DIR = 'frontend/src/features/messages';
const CARDS = `${DIR}/thread-change-cards.tsx`;
const CHANGES = `${DIR}/thread-changes.tsx`;

const APP = { slug: 'sample-garden', name: 'Sample Garden' };
const change = (over) => ({ key: 'request:12', kind: 'request', title: 'Night theme', app: APP, step: 'build', turn: 'building', busy: true, ...over });

test('a line carries where its part begins and its build clock; what is not a time or a count is dropped', () => {
  const { threadChangesOf } = loadTsx(CHANGES);
  const [line] = threadChangesOf([change({ startId: 120, startedAt: '2026-12-08T10:02:00Z', checking: true, typicalMinutes: 12 })]);
  assert.equal(line.startId, 120);
  assert.equal(line.startedAt, '2026-12-08T10:02:00.000Z');
  assert.equal(line.checking, true);
  assert.equal(line.typicalMinutes, 12);
  const [bad] = threadChangesOf([change({ startId: -3, startedAt: 'soon', checking: 'yes', typicalMinutes: 9999 })]);
  for (const field of ['startId', 'startedAt', 'checking', 'typicalMinutes']) assert.equal(field in bad, false, field);
});

test('each change\'s card goes above the message its part begins at', () => {
  const { cardPlaces } = loadTsx(CARDS);
  const list = [
    change({ key: 'a', startId: 120 }),
    change({ key: 'b', startId: 141 }), // its own message is not drawn: the next one is
    change({ key: 'c', startId: 50 }), // on an earlier page: above the first drawn
    change({ key: 'd' }), // 10 Dec 2026: no start of its own (a draft): it begins with the thread
    change({ key: 'e', startId: 999 }), // after every message loaded: none yet
    change({ key: 'f', startId: 120 }),
  ];
  const places = cardPlaces([110, 120, 130, 150, -4], list);
  assert.deepEqual([...places.keys()], [120, 150, 110]);
  assert.deepEqual(places.get(120).map((c) => c.key), ['a', 'f'], 'in the thread\'s order');
  assert.deepEqual(places.get(150).map((c) => c.key), ['b']);
  assert.deepEqual(places.get(110).map((c) => c.key), ['c', 'd'], 'its bar is the only place its steps are said, so it has a card');
  assert.equal(cardPlaces([], list).size, 0);
  assert.equal(cardPlaces([-1, -2], list).size, 0, 'a message still being sent never takes a card');
});

test('a change that is still active holds on to the end of the thread; the others let go when their part ends', () => {
  const { holdsOn } = loadTsx(CARDS);
  for (const turn of ['building', 'planning', 'line', 'you']) assert.equal(holdsOn(turn), true, turn);
  for (const turn of ['waiting', 'paused', 'posted', 'editing', 'live']) assert.equal(holdsOn(turn), false, turn);
});

test('the head grabs each card as it passes, stacks them, and pushes out a part that ended', () => {
  const { grabStack, FLATTEN_PX, MAX_PINS, FOLDED_PX } = loadTsx(CARDS);
  const at = (key, top, end, held = false, h = 60) => ({ key, top, h, end, held });
  const keys = (pins) => pins.map((p) => p.key);
  const pin = (key, y, t, h = 60, folded = false) => ({ key, y, h, t, folded, full: 60 });

  assert.deepEqual(grabStack([at('a', 40, 400)]), [], 'not reached yet');
  // Just reached: grabbed, still the card (t 0); flattened over FLATTEN_PX.
  assert.deepEqual(grabStack([at('a', 0, 400)]), [pin('a', 0, 0)]);
  assert.equal(grabStack([at('a', -FLATTEN_PX / 2, 400)])[0].t, 0.5);
  assert.equal(grabStack([at('a', -FLATTEN_PX * 3, 400)])[0].t, 1);
  // Its part ends: the next card's top pushes it up and out from under the head.
  assert.deepEqual(grabStack([at('a', -300, 30), at('b', 50, 900)]), [pin('a', -30, 1)]);
  // ...and the next is grabbed where it stops: at the foot of what is left of it.
  assert.deepEqual(grabStack([at('a', -300, 30), at('b', 30, 900)]), [pin('a', -30, 1), pin('b', 30, 0)]);
  assert.deepEqual(keys(grabStack([at('a', -300, -10), at('b', -10, 900)])), ['b'], 'wholly gone, the next takes its place');
  // 10 Dec 2026: held, it stays, and the next passes under it until it
  // reaches the foot it will have folded to one line: there the row folds
  // and the next is grabbed where it stands, so nothing jumps.
  assert.equal(FOLDED_PX, 44);
  assert.deepEqual(grabStack([at('a', -300, Infinity, true), at('b', 60, 900)]), [pin('a', 0, 1)], 'under the full row: not grabbed yet');
  assert.deepEqual(grabStack([at('a', -300, Infinity, true), at('b', FOLDED_PX + 1, 900)]), [pin('a', 0, 1)]);
  assert.deepEqual(grabStack([at('a', -300, Infinity, true), at('b', FOLDED_PX, 900)]), [pin('a', 0, 1, FOLDED_PX, true), pin('b', FOLDED_PX, 0)],
    'the held row folds to one line once another is held under it, and keeps its full height to jump by');
  // A row that lets go never folds: the next card pushes it out instead.
  assert.equal(grabStack([at('a', -300, 30), at('b', 30, 900)])[0].folded, false);
  // One that let go, between two held ones: pushed out by the next, and the one under it slides up.
  // (A part ends where the next card begins, so that card is caught at the foot of the one leaving.)
  const three = grabStack([at('a', -900, Infinity, true), at('b', -500, 80, false), at('c', 80, Infinity, true)]);
  assert.deepEqual(three.map((p) => [p.key, p.y, p.t, p.h]), [['a', 0, 1, FOLDED_PX], ['b', 20, 1, 60], ['c', 80, 0, 60]]);
  const gone = grabStack([at('a', -900, Infinity, true), at('b', -500, 40, false), at('c', 40, Infinity, true)]);
  assert.deepEqual(gone.map((p) => [p.key, p.y, p.folded]), [['a', 0, true], ['c', FOLDED_PX, false]], 'b wholly under a: c is held at a\'s folded foot');
  // Three held: the two above fold, the part being read keeps its steps.
  const stacked = grabStack([at('a', -900, Infinity, true), at('b', -400, Infinity, true), at('c', -100, Infinity, true)]);
  assert.deepEqual(stacked.map((p) => [p.key, p.y, p.h, p.folded]), [['a', 0, 44, true], ['b', 44, 44, true], ['c', 88, 60, false]]);
  // Never more than MAX_PINS rows.
  const many = Array.from({ length: MAX_PINS + 2 }, (_, i) => at(`k${i}`, -1000 + i, Infinity, true));
  assert.equal(grabStack(many).length, MAX_PINS);
});

test('the rows\' store tells only when a row moved', () => {
  const { createPinStore, samePins } = loadTsx(CARDS);
  const store = createPinStore();
  let told = 0;
  const stop = store.subscribe(() => { told += 1; });
  const frame = { pins: [{ key: 'a', y: 0, h: 60, t: 1 }], top: 120, left: 8, width: 600, inset: { a: 16 } };
  store.set(frame);
  store.set({ ...frame, pins: [{ key: 'a', y: 0, h: 60, t: 1 }] });
  assert.equal(told, 1, 'the same rows again: nothing to redraw');
  store.set({ ...frame, pins: [{ key: 'a', y: -4, h: 60, t: 1 }] });
  assert.equal(told, 2);
  stop();
  store.set({ ...frame, pins: [] });
  assert.equal(told, 2);
  assert.equal(samePins([], []), true);
});

test('a change\'s card: its face is the bar (title, turn, the five steps by name), its foot the project', () => {
  const { ThreadChangeCard, createPinStore } = loadTsx(CARDS);
  const one = change({ key: 'request:12', startId: 120, href: '#app/sample-garden/dev/issues/12' });
  const html = renderToHtml(createElement(ThreadChangeCard, { change: one }));
  assert.match(html, /^<div class="thread-change-card" data-thread-change-card="" data-change-key="request:12" data-turn="building" data-held=""><div class="thread-change-face" data-thread-change-face="">/);
  assert.match(html, /<span class="thread-change-card-title" title="Night theme">Night theme<\/span>/);
  assert.ok(html.includes(message('messages:threadChanges.turn.building')), 'whose turn it is, as the one tag');
  // The steps as the lines drew them, with their names: a tick on the done ones, the one it is at current.
  assert.match(html, /<span class="thread-change-steps" data-thread-change-steps="">/, 'spans: a held row is a button');
  assert.equal(html.split('data-step-key=').length - 1, 5, 'five steps');
  for (const step of ['ask', 'plan', 'build', 'vote', 'live']) assert.ok(html.includes(`>${message(`messages:threadChanges.step.${step}`)}<`), step);
  assert.match(html, /<span class="thread-change-step" data-step-key="plan" data-state="done">/);
  assert.match(html, /<span class="thread-change-step" data-step-key="build" data-state="now" aria-current="step">/);
  assert.equal(html.split('thread-change-check').length - 1, 2, 'Ask and Plan are ticked');
  assert.doesNotMatch(html, /step \d of 5|thread-change-card-seg/, 'the compact face is gone');
  // The step's own name waits for a folded row (app.css hides it on the full bar).
  assert.match(html, /<span class="thread-change-card-stepword" data-thread-change-stepword="">Build<\/span>/);
  // The foot: its project. Its public thread is one link on the change's
  // one card in the thread (./public-thread-link.tsx), never on its bar.
  assert.match(html, /<\/div><div class="thread-change-card-foot" data-thread-change-foot=""><span class="thread-change-card-app" data-thread-change-app="">Sample Garden<\/span><\/div><\/div>$/);
  assert.doesNotMatch(html, /data-thread-change-open|Open public thread/, 'not on the bar\'s card');
  assert.doesNotMatch(html, /data-grabbed/, 'its first draw is never grabbed');
  const live = renderToHtml(createElement(ThreadChangeCard, { change: change({ step: 'live', turn: 'live', busy: false }), store: createPinStore() }));
  assert.match(live, /data-turn="live" data-live=""/);
  assert.doesNotMatch(live, /data-held/, 'live: its row lets go');
  assert.doesNotMatch(live, /data-thread-change-stepword/, 'live is said once, by its tag');
  assert.equal(live.split('data-state="done"').length - 1, 5, 'every step done');
});

test('the building card: one change is "building it" with the time left; several have a row and a bar each', () => {
  const { buildRows, buildingWords, rowStatus, ThreadBuildingCard } = loadTsx(CARDS);
  const now = Date.parse('2026-12-08T10:10:00Z');
  const b = change({ key: 'b', title: 'Bigger buttons', startedAt: '2026-12-08T10:06:00Z', typicalMinutes: 8 });
  const late = change({ key: 'l', title: 'Late', startedAt: '2026-12-08T09:00:00Z', typicalMinutes: 8 });
  const clockless = change({ key: 'n', title: 'No clock' });
  const checks = change({ key: 'c', title: 'Checked', checking: true, startedAt: '2026-12-08T10:00:00Z', typicalMinutes: 20 });
  const line = change({ key: 's', title: 'Snooze for a day', step: 'plan', turn: 'line', busy: false });
  const vote = change({ key: 'v', step: 'vote', turn: 'you', busy: false });

  assert.deepEqual(buildRows([vote], now), [], 'nothing building or in line: no card');
  assert.equal(buildingWords([]), null);
  const [row] = buildRows([b], now);
  assert.equal(row.left, 4);
  assert.equal(row.done, 0.5);
  assert.deepEqual(buildingWords([row]), {
    title: { id: 'messages:threadChanges.building.title' },
    sub: { id: 'messages:threadChanges.building.leftSub', values: { count: 4 } },
  });
  const [over] = buildRows([late], now);
  assert.equal(over.left, 0, 'past the usual time');
  assert.equal(over.done, 0.92, 'the bar stops short of its end');
  assert.equal(buildingWords([over]).sub.id, 'messages:threadChanges.building.longerSub');
  const [none] = buildRows([clockless], now);
  assert.equal(none.left, null);
  assert.equal(none.done, null);
  assert.equal(buildingWords([none]).sub.id, 'messages:threadChanges.building.sub');
  assert.equal(buildingWords(buildRows([checks], now)).title.id, 'messages:threadChanges.building.checkingTitle');
  assert.equal(buildingWords(buildRows([line], now)).title.id, 'messages:threadChanges.building.lineTitle');

  // Building first, then what waits its turn, each in the thread's order.
  const rows = buildRows([line, b, vote, checks], now);
  assert.deepEqual(rows.map((r) => [r.change.key, r.state]), [['b', 'building'], ['c', 'checking'], ['s', 'line']]);
  assert.deepEqual(buildingWords(rows).title, { id: 'messages:threadChanges.building.many', values: { count: 2 } });
  assert.deepEqual(rowStatus(rows[0]), { id: 'messages:threadChanges.building.rowLeft', values: { count: 4 } });
  assert.deepEqual(rowStatus(rows[2]), { id: 'messages:threadChanges.turn.line' });
  assert.deepEqual(buildingWords(buildRows([line, line], now)).title, { id: 'messages:threadChanges.building.manyLine', values: { count: 2 } });

  assert.equal(renderToHtml(createElement(ThreadBuildingCard, { changes: [vote] })), '');
  const single = renderToHtml(createElement(ThreadBuildingCard, { changes: [line] }));
  assert.match(single, /^<div class="thread-building" data-thread-building="" data-thread-building-count="1" role="status">/);
  assert.ok(single.includes(message('messages:threadChanges.building.lineTitle')));
  assert.ok(single.includes('Snooze for a day') && single.includes('Sample Garden'), 'one change: its name and project over the title');
  const several = renderToHtml(createElement(ThreadBuildingCard, { changes: [b, line] }));
  assert.equal(several.split('data-thread-building-row=').length - 1, 2);
  assert.ok(several.includes('Bigger buttons') && several.includes('Snooze for a day'));
  assert.doesNotMatch(several, /data-thread-building-eyebrow/, 'several: each row names its change');
});

test('the thread page mounts the cards, the held rows and the building card, on its own page alone', () => {
  const index = read(`${DIR}/index.tsx`);
  assert.match(index, /const changePins = useMemo\(\(\) => createPinStore\(\), \[rootId\]\);/);
  assert.match(index, /const changeCardsOn = sheet && privateMine && hasThreadChanges\(privateWhere\);/);
  // #7538: the card's held row is the one tracker under the head, so the
  // opening part is never held.
  assert.doesNotMatch(index, /data-thread-post-held|postHeld/, 'the opening part scrolls with the discussion');
  assert.match(index, /<ThreadChangeCard key=\{`change-\$\{change\.key\}`\} change=\{change\} store=\{changePins\} \/>/);
  assert.match(index, /\{changeCardsOn \? <ThreadBuildingCard changes=\{privateWhere\?\.changes\} \/> : null\}\n\s*\{privateRoot && privateMine && root \? \(/,
    'the building card is the discussion card\'s last block, before the doors');
  const footAt = index.indexOf('foot={(', index.indexOf('ThreadChangePins scroller') - 2000);
  const foot = index.slice(footAt, index.indexOf('<MessageComposer threadRootId={rootId}', footAt));
  assert.match(foot, /<JumpToLatest scroller=\{scroller\} \/>[\s\S]*<ThreadChangePins scroller=\{scroller\} changes=\{privateWhere\?\.changes \|\| \[\]\} store=\{changePins\} \/>/,
    'the held rows are the scroller\'s sibling, over it, and after Jump to latest, whose fade is for the box before it');

  const css = read('public/css/app.css');
  const at = css.indexOf('A CHANGE\'S BAR, PINNED UNDER THE THREAD\'S HEAD');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('/* THE EDITOR BUTTON', at));
  assert.match(block, /\.thread-change-card\[data-grabbed\] > \.thread-change-face \{ visibility: hidden; \}/, 'the face is held; the foot scrolls on under it');
  assert.match(block, /\.thread-change-pin\[data-folded\] > \.thread-change-steps \{ display: none; \}/, 'a folded row is one line');
  assert.doesNotMatch(block, /thread-change-card-seg/, 'no second, compact step bar');
  assert.match(block, /\.thread-change-pins \{ position: absolute; z-index: 5;/, 'under the head (6), over the replies');
  assert.match(block, /html:is\(\.un-kb, \.platform-kb-open\) \.thread-change-pins \{ display: none; \}/, 'the keyboard up: nothing held');
  // #7538: while a card is in the thread the opening part is never held, so
  // only the card's row stands under the head.
  assert.doesNotMatch(css, /\[data-thread-post-held\]|--thread-post-lead/, 'the opening part is never held: the rows are the one tracker');
  assert.match(block, /\.thread-building-bar > i \{[^}]*background: var\(--lit-ink\);/, 'a moving bar is the lit ink');
  assert.doesNotMatch(block, /animation:|—|#fff\b/);
});

test('every word of the cards is in the catalog', () => {
  const catalog = JSON.parse(read('frontend/locales/en/messages.json'));
  const source = read(CARDS);
  const ids = [...source.matchAll(/'messages:(threadChanges\.(?:card|building)\.[A-Za-z.]+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= 15, `${ids.length} ids`);
  for (const id of ids) {
    const entry = catalog[id] || (catalog[`${id}_one`] && catalog[`${id}_other`]);
    assert.ok(entry, `${id} is in the catalog`);
  }
  for (const pair of ['threadChanges.building.leftSub', 'threadChanges.building.many', 'threadChanges.building.manyLine', 'threadChanges.building.rowLeft']) {
    assert.ok(catalog[`${pair}_one`] && catalog[`${pair}_other`], `${pair} counts`);
  }
  // 10 Dec 2026: the compact face's "Vote · step 4 of 5" went with it.
  assert.deepEqual(Object.keys(catalog).filter((key) => key.startsWith('threadChanges.card.at.')), []);
});
