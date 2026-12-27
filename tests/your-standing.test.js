// The Challenges tab's "your standing" card: "#22 of 161 ranked". It is where
// the Me screen's rank and token allocation went when Me became the
// prototype's compact page. The Semi design (2026-10-16) took the season off
// it: no season name, no update note and no points by event. #5473 brought
// the update note back, shorter and with the right timing: a rank moves when
// others earn points, and the card now says so.
//
// Run with: node --test tests/your-standing.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');

const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');

const STANDING = 'frontend/src/features/leaderboard/my-standing.js';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const RANKING = {
  scope: 'season', season_name: 'Season 3', rank: 3, total_points: 1750,
  total_participants: 12, terms_accepted: true, total_tokens: 0,
};

test('it says the rank among how many people, or nothing at all', () => {
  const { standingView } = loadTsx(STANDING);
  const view = standingView({ status: 'ready', ranking: RANKING, revealed: false });
  assert.equal(view.rank, 3);
  assert.equal(view.people, 12);
  assert.equal(view.pending, null);
  assert.equal(view.token.empty, true, 'no allocation: the token line is not drawn');
  for (const gone of ['season', 'sub', 'detail', 'note', 'breakdown']) {
    assert.equal(gone in view, false, `no ${gone}: the card names no season and keeps no breakdown`);
  }
  assert.equal(standingView({ status: 'ready', ranking: { ...RANKING, total_participants: null } }).people, 0,
    'an unknown count is 0, which the card leaves out');
  for (const state of [
    { status: 'idle', ranking: null },
    { status: 'none', ranking: null },
    { status: 'ready', ranking: { ...RANKING, rank: null, total_points: 0 } },
  ]) {
    assert.equal(standingView(state), null, `${state.status}: no card rather than "#–"`);
  }
});

test('the read is the ranking Me made, and the Reveal is remembered under the SAME key', () => {
  const src = read(STANDING);
  assert.match(src, /\/challenges-api\/me\/ranking\?season_id=active/);
  assert.doesNotMatch(src, /\/challenges-api\/me\/breakdown/, 'no breakdown read: nothing draws points by event');
  const { REVEAL_KEY } = loadTsx(STANDING);
  assert.equal(REVEAL_KEY, 'sv:profile_tokens_revealed',
    'someone who revealed the figure on Me is not asked again because it moved');
});

const renderCard = (state) => {
  const real = loadTsx(STANDING);
  const mod = loadTsx('frontend/src/features/leaderboard/your-standing.tsx', {
    stubs: { './my-standing.js': { ...real, myStandingStore: { get: () => state, subscribe: () => () => {} } } },
  });
  return renderToHtml(createElement(mod.YourStanding, {}));
};

test('the card reads "#3 of 12 ranked", inside the grid (polish N11: ranked, beside the event bar\'s "taking part")', () => {
  const html = renderCard({ status: 'ready', ranking: { ...RANKING, total_tokens: 4200 }, revealed: false });
  assert.match(html, /<section id="lb-your-standing" aria-label="Your standing"/);
  assert.match(html, /<span class="[^"]*text-2xl[^"]*">#3<\/span> of 12 ranked<\/p>/,
    'the rank drawn large, among how many people, in one message');
  assert.equal(message('leaderboard:standing.rankOf', { rank: 3, count: 12, number: '12' }), '<0>#3</0> of 12 ranked');
  // #3226: one line on what points are for, under the rank, before the tokens.
  const pointsNote = message('leaderboard:standing.pointsNote');
  assert.equal(pointsNote, 'Your place comes from the points you earn in challenges.');
  assert.ok(html.indexOf(pointsNote) > html.indexOf('of 12 ranked'), 'after the rank');
  assert.ok(html.indexOf(pointsNote) < html.indexOf('Token allocation'), 'before the token block');
  // #5473: under the points note, why the place can move with no activity,
  // and how soon the standings catch up.
  const updateNote = message('leaderboard:standing.updateNote');
  assert.equal(updateNote,
    'Your place updates live as new points are counted, so it can move even when you did nothing.');
  assert.ok(html.indexOf(updateNote) > html.indexOf(pointsNote), 'after the points note');
  assert.ok(html.indexOf(updateNote) < html.indexOf('Token allocation'), 'before the token block');
  assert.doesNotMatch(html, /Season 3|taking part|pts · you|Standings update|Points by event|<details/,
    'no season, no update note, no points by event');
  assert.match(html, /Token allocation/);
  assert.match(html, /blur-md select-none/, 'blurred until the one-time Reveal');
  assert.match(renderCard({ status: 'ready', ranking: { ...RANKING, total_participants: 0 } }),
    /<span class="[^"]*text-2xl[^"]*">#3<\/span><\/p>/, 'no count known: the rank alone');
  const pane = read('frontend/src/features/leaderboard/challenges-pane.tsx');
  const grid = pane.slice(pane.indexOf('<div id="tc-se-grid"'), pane.indexOf('<Grid view={state.grid} />'));
  assert.match(grid, /<YourStanding \/>/, 'first in #tc-se-grid, so it steps aside with a challenge page');
});

test('it says how many points behind the next place you are, and nothing when first (#6964)', () => {
  const { standingView } = loadTsx(STANDING);
  const view = (extra) => standingView({ status: 'ready', ranking: { ...RANKING, ...extra } });
  assert.equal(view({ next_rank: 2, points_to_next: 12 }).behind, '12 points behind #2');
  assert.equal(view({ next_rank: 2, points_to_next: 1 }).behind, '1 point behind #2');
  assert.equal(view({ next_rank: 1, points_to_next: 1500 }).behind, '1,500 points behind #1');
  assert.equal(message('leaderboard:standing.behind', { count: 12, points: '12', rank: 41 }), '12 points behind #41');
  for (const [why, extra] of [
    ['first place: the read carries neither number', { rank: 1 }],
    ['no gap known', { next_rank: 2 }],
    ['a zero says nothing', { next_rank: 2, points_to_next: 0 }],
    ['a place that is not ahead', { next_rank: 3, points_to_next: 12 }],
    ['no place of your own yet', { rank: null, total_points: 0, next_rank: 2, points_to_next: 12 }],
  ]) {
    const v = standingView({ status: 'ready', ranking: { ...RANKING, ...extra }, pending: 50 });
    assert.equal(v.behind, null, why);
  }

  const html = renderCard({ status: 'ready', ranking: { ...RANKING, next_rank: 2, points_to_next: 12 } });
  assert.match(html, /<p id="lb-your-standing-behind"[^>]*>12 points behind #2<\/p>/);
  assert.ok(html.indexOf('12 points behind #2') > html.indexOf('of 12 ranked'), 'under the place');
  assert.ok(html.indexOf('12 points behind #2') < html.indexOf(message('leaderboard:standing.pointsNote')),
    'before the notes');
  assert.doesNotMatch(renderCard({ status: 'ready', ranking: { ...RANKING, rank: 1 } }), /lb-your-standing-behind|behind #/,
    'first: no line and no empty element');
});

test('it says how many places you moved beside the place, and nothing when you did not (#6964)', () => {
  const { standingView } = loadTsx(STANDING);
  const view = (extra) => standingView({ status: 'ready', ranking: { ...RANKING, ...extra }, pending: 50 });
  assert.deepEqual(view({ rank_change: 3 }).moved, {
    up: true, text: 'Up 3 places', spoken: 'Up 3 places since the standings were last recorded',
  });
  assert.deepEqual(view({ rank_change: -2 }).moved, {
    up: false, text: 'Down 2 places', spoken: 'Down 2 places since the standings were last recorded',
  });
  assert.equal(view({ rank_change: 1 }).moved.text, 'Up 1 place');
  assert.equal(view({ rank_change: -1 }).moved.text, 'Down 1 place');
  for (const [why, extra] of [
    ['no earlier point: the read leaves the number out', {}],
    ['where you were: a zero says nothing', { rank_change: 0 }],
    ['not a whole number of places', { rank_change: 'x' }],
    ['no place of your own yet', { rank: null, total_points: 0, rank_change: 3 }],
  ]) assert.equal(view(extra).moved, null, why);

  const up = renderCard({ status: 'ready', ranking: { ...RANKING, rank_change: 3 } });
  assert.match(up, /of 12 ranked<span id="lb-your-standing-moved"[^>]*><span aria-hidden="true">\u2191 Up 3 places<\/span><span class="sr-only">Up 3 places since the standings were last recorded<\/span><\/span><\/p>/,
    'beside the place: an arrow and the words for the eye, one phrase for a screen reader');
  assert.match(renderCard({ status: 'ready', ranking: { ...RANKING, rank_change: -2 } }),
    /<span aria-hidden="true">\u2193 Down 2 places<\/span>/);
  assert.doesNotMatch(renderCard({ status: 'ready', ranking: { ...RANKING, rank_change: 0 } }),
    /lb-your-standing-moved|\u2191|\u2193/, 'unchanged: no element at all');
});

test('challenge points the standings have not caught up with keep the card (#3187)', () => {
  const { standingView } = loadTsx(STANDING);
  const empty = { ...RANKING, rank: null, total_points: 0 };
  const view = standingView({ status: 'ready', ranking: empty, pending: 1500, revealed: false });
  assert.ok(view, 'someone with 1,500 challenge points still sees the card');
  assert.equal(view.rank, null);
  assert.equal(view.pending, '1,500 pts earned, not in the standings yet');
  // #6735: the same line shows for a RANKED viewer whose new points the
  // standings have not counted yet — not only when the standing is empty.
  assert.equal(standingView({ status: 'ready', ranking: RANKING, pending: 1500 }).pending,
    '1,500 pts earned, not in the standings yet');
  assert.equal(standingView({ status: 'ready', ranking: RANKING, pending: 0 }).pending, null,
    'up to date: no line');

  const html = renderCard({ status: 'ready', ranking: empty, pending: 1500, revealed: false });
  assert.match(html, />Your standing<\/span>/, 'no rank yet: the card names itself');
  assert.match(html, /1,500 pts earned, not in the standings yet/);
  assert.match(html, /Your place comes from the points you earn in challenges\./,
    'the points note is there in the pending state too');
  assert.ok(html.indexOf(message('leaderboard:standing.updateNote')) > -1,
    'the update note (#5473) is there in the pending state too, under the points note');
  assert.doesNotMatch(html, /Standings update/, 'the old "every few hours" wording stays gone');
});

test('the ledger is read for every viewer with a season, and the gap to the ranking is what is pending', async () => {
  const { MyStanding, myStandingStore, ledgerPoints } = loadTsx(STANDING);
  assert.equal(ledgerPoints([{ activities_total: 500 }, { activities_total: 1000 }, { activities_total: 0 }, {}]), 1500);
  assert.equal(ledgerPoints(null), 0);

  const realFetch = globalThis.fetch;
  const run = async (ranking) => {
    const seen = [];
    globalThis.fetch = async (url) => {
      seen.push(url);
      let data = null;
      if (url.includes('/me/ranking')) data = ranking;
      else if (url.includes('/challenges-api/challenges?')) data = [{ activities_total: 500 }, { activities_total: 1000 }];
      return { ok: true, status: 200, json: async () => ({ success: true, data }) };
    };
    await MyStanding.load();
    return seen;
  };
  try {
    const seen = await run({ ...RANKING, season_id: 4, rank: null, total_points: 0 });
    assert.ok(seen.includes('/challenges-api/challenges?season_id=4'), 'the season the ranking resolved');
    assert.equal(myStandingStore.get().pending, 1500);
    // #6735: a RANKED viewer asks the ledger too — their points may be ahead
    // of the ranking even with a rank already stored.
    const ranked = await run({ ...RANKING, season_id: 4, total_points: 500 });
    assert.ok(ranked.includes('/challenges-api/challenges?season_id=4'), 'the ledger is always read');
    assert.equal(myStandingStore.get().pending, 1000, 'ledger 1,500 against a ranking of 500');
    await run({ ...RANKING, season_id: 4, total_points: 2000 });
    assert.equal(myStandingStore.get().pending, 0, 'the standings ahead of the ledger: nothing pending');
    const noSeason = await run({ ...RANKING, season_id: null });
    assert.deepEqual(noSeason, ['/challenges-api/me/ranking?season_id=active'],
      'no season to scope a ledger read to');
  } finally {
    globalThis.fetch = realFetch;
  }
});

// ── While it is read, and when it cannot be ─────────────────────────────
//
// "Point challenges are paused" was drawn at the top and then pushed down by
// the card. Its room is held for somebody it is expected for, and somebody
// with no place in the standings gets neither a card nor room for one.

const YOURS = 'frontend/src/features/leaderboard/your-standing.tsx';
const EMPTY = { ...RANKING, rank: null, total_points: 0, season_id: 3 };
const drawWait = (status, expected) => {
  const real = loadTsx(STANDING);
  const mod = loadTsx(YOURS, {
    stubs: { './my-standing.js': { ...real, standingExpected: () => expected, myStandingStore: { get: () => ({ status, ranking: null }), subscribe: () => () => {} } } },
  });
  return renderToHtml(createElement(mod.YourStanding, {}));
};

test('the card\'s room is held while it is read, and nobody without a standing gets any', () => {
  for (const status of ['idle', 'loading']) {
    const guess = drawWait(status, { card: 'card', height: null });
    assert.match(guess, /^<section class="[^"]*min-h-[^"]*" data-standing-loading="card">/, 'the usual height');
    assert.ok(guess.includes(message('leaderboard:standing.loading')));
    assert.match(drawWait(status, { card: 'card', height: 318 }), /style="height:318px;min-height:0" data-standing-loading="card"/);
    assert.match(drawWait(status, { card: 'unknown', height: null }), /data-standing-loading="unknown"/);
    assert.equal(drawWait(status, { card: 'none', height: 0 }), '', 'no empty room');
  }
  assert.equal(drawWait('none', { card: 'card', height: 318 }), '', 'signed out, or no season');
  const css = read('public/css/app.css');
  assert.match(css, /\[data-standing-loading="unknown"\] \+ \[data-challenges-paused\] \{ animation: standing-unknown 0s 1s backwards; \}/,
    'not known: what is under it waits for the answer, for a second at most');
  assert.match(css, /@keyframes standing-unknown \{ from \{ visibility: hidden; \} \}/);
});

test('a read with no answer says so where the card was expected, with a way to try again', () => {
  const html = drawWait('failed', { card: 'card', height: 318 });
  assert.match(html, /^<section id="lb-standing-failed" role="alert"/);
  assert.ok(html.includes(message('leaderboard:standing.failed')));
  assert.match(html, />Try again<\/button>/);
  assert.equal(drawWait('failed', { card: 'none', height: 0 }), '');
});

function browser({ user = { username: 'evan' }, profile = null } = {}) {
  const store = new Map();
  const real = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  Object.assign(globalThis, {
    window: { outerWidth: 390, localStorage, App: { user }, Profile: { _ownCache: profile } },
    document: { cookie: '', documentElement: { getAttribute: () => null } },
    localStorage,
  });
  return () => Object.assign(globalThis, real);
}

test('what is expected comes from what is already known: nobody signed in, the Me page\'s ranking, this device\'s last visit', () => {
  const ask = (options, before = () => {}) => {
    const restore = browser(options);
    try {
      const mod = loadTsx(STANDING);
      before(loadTsx('frontend/src/lib/kept-room.ts'));
      return mod.standingExpected();
    } finally { restore(); }
  };
  const me = (ranking, username = 'evan') => ({ profile: { username, data: { ranking } } });
  assert.deepEqual(ask({ user: null }), { card: 'none', height: null });
  assert.deepEqual(ask(), { card: 'unknown', height: null });
  assert.equal(ask(me(RANKING)).card, 'card');
  assert.equal(ask(me(EMPTY)).card, 'none');
  assert.equal(ask(me(RANKING, 'somebody-else')).card, 'unknown', 'another person\'s page says nothing about this one');
  assert.deepEqual(ask({}, (kept) => kept.keepRoom('standing', 318, 'card')), { card: 'card', height: 318 });
  assert.equal(ask({}, (kept) => kept.keepRoom('standing', 0, 'none')).card, 'none');
  assert.equal(ask(me(RANKING), (kept) => kept.keepRoom('standing', 0, 'none')).card, 'card', 'a place taken since');
});

test('a refusal draws no card, no answer is a failure, and neither a failed refresh nor a live one takes the card away', async () => {
  const restore = browser();
  const realFetch = globalThis.fetch;
  try {
    const { MyStanding, myStandingStore } = loadTsx(STANDING);
    const { keptRoom } = loadTsx('frontend/src/lib/kept-room.ts');
    const status = () => myStandingStore.get().status;
    const answer = (code, ranking) => {
      globalThis.fetch = async (url) => {
        if (code === 0) throw new TypeError('Failed to fetch');
        return { ok: code < 400, status: code, json: async () => ({ success: true, data: /ranking/.test(url) ? ranking : [] }) };
      };
    };
    answer(0);
    await MyStanding.load();
    assert.equal(status(), 'failed');
    const again = MyStanding.load();
    assert.equal(status(), 'loading', 'trying again waits again');
    await again;
    answer(500);
    // The live re-read of an open tab (#7803) can overtake the first one.
    void MyStanding.load();
    await MyStanding.load({ quiet: true });
    assert.equal(status(), 'failed', 'and is then the one that ends the wait');
    answer(401);
    await MyStanding.load();
    assert.equal(status(), 'none');
    answer(200, EMPTY);
    await MyStanding.load();
    assert.equal(status(), 'ready');
    assert.deepEqual(keptRoom('standing'), { height: 0, as: 'none' }, 'the next visit holds no room');
    answer(200, RANKING);
    await MyStanding.load();
    answer(0);
    await MyStanding.load();
    assert.equal(status(), 'ready');
    assert.equal(myStandingStore.get().ranking.rank, 3, 'a refresh with no answer leaves the card');
    // The app's limit on a read covers /api/ alone, so this one brings its own.
    assert.match(read(STANDING), /await fetchWithin\(\(input, init\) => fetch\(input, init\), path, \{ credentials: 'same-origin' \}, READ_TIMEOUT_MS\);/);
  } finally {
    globalThis.fetch = realFetch;
    restore();
  }
});

// ── The height a placeholder takes ────────────────────────────────────
//
// The heights a loading placeholder takes from the last time this device drew
// the part (frontend/src/lib/kept-room.ts): kept per part, window width and
// text size, for the session that drew it, and never more than a height and a
// word for what was drawn.
{
  const real = { window: globalThis.window, document: globalThis.document };
  test.afterEach(() => Object.assign(globalThis, real));

  const session = (letter) => `__Host-usernode_api_scope=${letter.repeat(64)}`;

  function device({ width = 390, textSize = null, full = false } = {}) {
    const store = new Map();
    globalThis.window = {
      // Asked while drawing: `innerWidth` would lay the page out first.
      get innerWidth() { throw new Error('forces a layout'); },
      outerWidth: width,
      localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => { if (full) throw new Error('QuotaExceededError'); store.set(key, value); },
      },
    };
    globalThis.document = {
      cookie: session('a'),
      documentElement: { getAttribute: () => textSize },
    };
    return { store, ...loadTsx('frontend/src/lib/kept-room.ts') };
  }

  test('a part is as tall as it was last drawn at this width, and only its word is known at another', () => {
    const { keepRoom, keptRoom } = device();
    assert.equal(keptRoom('strip'), null, 'never drawn here');
    keepRoom('strip', 74, 'folded:5');
    assert.deepEqual(keptRoom('strip'), { height: 74, as: 'folded:5' });
    assert.equal(keptRoom('strip-two'), null, 'another part, whose name starts the same');
    keepRoom('strip', 381, 'tiles:5');
    assert.deepEqual(keptRoom('strip'), { height: 381, as: 'tiles:5' }, 'the newest replaces it');
    globalThis.window.outerWidth = 1280;
    assert.deepEqual(keptRoom('strip'), { height: null, as: 'tiles:5' });
    keepRoom('strip', 314, 'tiles:5');
    assert.equal(keptRoom('strip').height, 314);
    globalThis.window.outerWidth = 390;
    assert.equal(keptRoom('strip').height, 381, 'the other width is untouched');
    globalThis.document.documentElement.getAttribute = () => 'large';
    assert.equal(keptRoom('strip').height, null, 'another text size is another height');
  });

  test('another session on this device starts with nothing kept', () => {
    const { keepRoom, keptRoom, KEPT_ROOM_KEY, store } = device();
    keepRoom('standing', 0, 'none');
    globalThis.document.cookie = session('b');
    assert.equal(keptRoom('standing'), null);
    keepRoom('standing', 318, 'card');
    assert.deepEqual(Object.values(JSON.parse(store.get(KEPT_ROOM_KEY)).rooms), [[318, 'card']], 'and the first one\'s is gone');
  });

  test('it is bounded, and a full or broken store only costs the height', () => {
    const { keepRoom, keptRoom, KEPT_ROOM_KEY, KEPT_ROOM_MAX, store } = device();
    for (let i = 0; i < KEPT_ROOM_MAX + 5; i += 1) keepRoom(`part-${i}`, i + 1, 'x');
    assert.equal(Object.keys(JSON.parse(store.get(KEPT_ROOM_KEY)).rooms).length, KEPT_ROOM_MAX);
    assert.equal(keptRoom('part-0'), null, 'the oldest went first');
    assert.equal(keptRoom(`part-${KEPT_ROOM_MAX + 4}`).height, KEPT_ROOM_MAX + 5);
    store.set(KEPT_ROOM_KEY, '{not json');
    assert.equal(keptRoom('part-9'), null);
    const refused = device({ full: true });
    assert.doesNotThrow(() => refused.keepRoom('strip', 74, 'folded:5'));
    assert.equal(refused.keptRoom('strip'), null);
  });

  test('with no window (the prerender) nothing is known', () => {
    const { keepRoom, keptRoom } = device();
    globalThis.window = undefined;
    assert.equal(keptRoom('strip'), null);
    assert.doesNotThrow(() => keepRoom('strip', 74, 'folded:5'));
  });
}
