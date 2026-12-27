// The Me page as the navigation prototype draws it (`scrMe`), regrouped by
// the navigation review: the profile card, three stat cards, then "Your
// work", "Rewards" (Challenges & standings, Kudos) and "Account" (Friends,
// App slots), lists whose rows say what is behind them — shaped in
// frontend/src/features/profile/profile-store.js and drawn by
// profile-view.tsx, two columns on a wide window. "Your contributions",
// which closed the page, is gone: Your changes lists every merged change.
//
// Pinned here: what each part SAYS for real data and for missing data, that
// every part of the older, longer Profile still has a home, and that the
// prerender still draws nothing (the island rule: data only from effects).
//
// Run with: node --test tests/me-page.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const fs = require('node:fs');
const path = require('node:path');

const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const STORE = 'frontend/src/features/profile/profile-store.js';
const NOW = Date.parse('2026-09-23T12:00:00Z');

const SUMMARY = {
  merged: 9, apps: 3, kudos: 3, memberSince: '2026-03-04T10:00:00Z',
  challenges: { done: 2, total: 7, season: { id: 3, name: 'Season 3' } },
  contributions: [
    { sessionId: 213, title: 'Messages as a tab', appSlug: 'usernode-2d5619', appName: 'Homeroom', platform: true, mergedAt: '2026-09-20T12:00:00Z', kudos: 4 },
    { sessionId: 188, title: 'CSV export', appSlug: 'recipe box', appName: 'Recipe Box', appIconEmoji: '🍲', mergedAt: '2026-08-01T12:00:00Z', kudos: 0 },
    { sessionId: 140, title: 'Lasso', appSlug: 'whiteboard', appName: 'Whiteboard', appIconUrl: '/app-icons/abc', mergedAt: '2025-06-01T12:00:00Z', kudos: 1 },
  ],
};

test('the three stat cards: merged, kudos, challenges — and a dash, not a zero, without data', () => {
  const { statsView } = loadTsx(STORE);
  // With kudos on (the switch passed explicitly, #5249).
  assert.deepEqual(statsView(SUMMARY, { kudosParked: false }).map((s) => [s.key, s.value, s.label]),
    [['merged', '9', 'live'], ['kudos', '3', 'kudos'], ['challenges', '2', 'challenges']]);
  assert.deepEqual(statsView(null, { kudosParked: false }).map((s) => s.value), ['–', '–', '–'],
    'a read that failed is not a claim of zero');
});

test('parked (#5249), two stat cards: merged and challenges, side by side', () => {
  const { statsView } = loadTsx(STORE);
  assert.deepEqual(statsView(SUMMARY).map((s) => [s.key, s.value, s.label]),
    [['merged', '9', 'live'], ['challenges', '2', 'challenges']], 'the default is the switch, which is on');
  assert.deepEqual(statsView(null).map((s) => s.value), ['–', '–']);
  const view = read('frontend/src/features/profile/profile-view.tsx');
  assert.match(view, /const STAT_GRID = KUDOS_PARKED \? 'grid grid-cols-2 gap-2 mb-2' : 'grid grid-cols-3 gap-2 mb-2';/,
    'the grid has as many columns as cards');
  assert.match(view, /<div id="profile-stats" className=\{shown === stats\.length \? STAT_GRID : SHOWN_GRID\[Math\.min\(shown, 3\)\]\}>/);
});

test('the rows say what is behind them, from the data only', () => {
  const { moreRowsView } = loadTsx(STORE);
  const rows = moreRowsView({
    ranking: { season_name: 'Season 3', rank: 3 },
    summary: { ...SUMMARY, inProgress: 2 },
    feedback: { sent: 4, counted: 1, reports: [] },
    requests: { requests: [{ number: 1 }], open: 2, done: 1 },
    votes: { items: [{ type: 'pr_vote', vote: 'yes', status: 'promoted', pr: { title: 'Weekly distance leaderboard' } }] },
    friends: { incoming: [{ id: 1 }], friends: [{ id: 2 }, { id: 3 }] },
  });
  assert.deepEqual(rows, {
    challenges: 'Season 3 · rank #3 · 2 of 7 done',
    kudos: '3 received',
    changes: '9 live · 2 in progress',
    requests: '2 open · 1 done',
    requestsPending: false,
    votes: 'Latest: Weekly distance leaderboard',
    friends: '1 request waiting',
    feedback: '4 sent · 1 counted',
  });
  // A zero says nothing: the half that is zero goes, and all-zero falls back.
  const quiet = moreRowsView({
    ranking: {}, summary: { ...SUMMARY, merged: 0, inProgress: 3 },
    requests: { requests: [], open: 0, done: 0 }, votes: { items: [] },
    friends: { incoming: [], friends: [{ id: 2 }] },
  });
  assert.equal(quiet.challenges, 'Season 3 · 2 of 7 done', 'no rank yet: no invented rank');
  assert.equal(quiet.changes, '3 in progress');
  assert.equal(quiet.requests, null);
  assert.equal(quiet.votes, null);
  assert.equal(quiet.friends, null, 'friends are never counted (#2386), only requests to answer');
  assert.equal(moreRowsView({ ranking: {}, summary: SUMMARY, feedback: { sent: 4, counted: 0, reports: [] } }).feedback,
    '4 sent', 'none counted yet: no "· 0 counted"');
  assert.equal(moreRowsView({ ranking: {}, summary: { ...SUMMARY, merged: 0 } }).changes, null);
  // A read that failed is not a claim that there is nothing.
  assert.deepEqual(moreRowsView({ ranking: null, summary: null }), {
    challenges: null, kudos: null, changes: null, requests: null, requestsPending: false, votes: null, friends: null, feedback: null,
  });
});

test('the card\'s one line of facts: @handle, building since, apps', () => {
  const { identityView } = loadTsx(STORE);
  const user = { username: 'evan', displayName: 'Evan S', links: {} };
  const view = identityView({ user, data: { summary: SUMMARY } });
  assert.equal(view.name, 'Evan S');
  // Month names are the runtime locale's; the shape is what is pinned.
  // "Changes live in": apps with a change of theirs live, not the apps they
  // made, which the App slots row counts (N18 of the 19 Oct polish board:
  // "21 apps" here beside "18 apps" there read as one count disagreeing).
  assert.match(view.sub, /^@evan · Building since \S+ 2026 · Changes live in 3 apps$/);
  const bare = identityView({ user: { username: 'evan' }, data: { summary: { ...SUMMARY, apps: 1 } } });
  assert.equal(bare.name, '@evan');
  assert.match(bare.sub, /^Building since \S+ 2026 · Changes live in 1 app$/, 'the handle is the headline, so not repeated');
  assert.equal(identityView({ user: { username: 'evan' }, data: null }).sub, null);
});

test('the page renders its six parts in order', () => {
  const state = {
    open: true,
    data: { ranking: { season_name: 'Season 3', rank: 3 }, summary: SUMMARY, ownerPublicProfile: null },
    user: { username: 'evan', links: {} },
    sheetOpen: false, publicStatus: '', publishing: false, previewOpen: false,
  };
  const real = loadTsx(STORE);
  const mod = loadTsx('frontend/src/features/profile/profile-view.tsx', {
    stubs: { './profile-store.js': { ...real, profileStore: { get: () => state, subscribe: () => () => {} } } },
  });
  const html = renderToHtml(createElement(mod.ProfileRoot, {}));
  const order = ['id="profile-identity-card"', 'id="profile-stats"', 'id="profile-work"',
    'id="profile-rewards"', 'id="profile-account"', 'id="profile-settings"']
    .map((needle) => html.indexOf(needle));
  assert.ok(order.every((i) => i >= 0), 'all six parts render');
  assert.deepEqual([...order].sort((a, b) => a - b), order,
    'card, stats, Your work, Rewards, Account, Settings');
  // The who block holds the card and its numbers alone, nothing between.
  const between = html.slice(html.indexOf('id="profile-identity-card"'), html.indexOf('id="profile-stats"'));
  assert.ok(!/id="profile-(work|rewards|account|settings)|id="profile-row-/.test(between),
    'the identity card and the stat cards stay adjacent');
  assert.match(html, /id="profile-edit-btn"/);
  // The Settings card shows at every width now (#5557): no md:hidden, and
  // the two rows the desktop Me page never had.
  const settingsCard = html.slice(html.indexOf('id="profile-settings"'), html.indexOf('id="profile-row-settings"'));
  assert.ok(!/md:hidden/.test(settingsCard), 'no md:hidden on the Settings card');
  assert.ok(settingsCard.includes('id="profile-row-profile"'),
    'the Profile row renders before Settings');
  // #7226: Notifications is listed once, in the Preferences card. The
  // Settings card used to draw a second row to the same page.
  assert.ok(!html.includes('id="profile-row-notifications"'),
    'no second Notifications row on Me');
  // Each Preferences row goes to a section Settings registers (#7226): the
  // Privacy row used #settings/privacy, which resolves to no section at all.
  const preferencesAt = html.indexOf('id="profile-preferences"');
  assert.ok(preferencesAt >= 0 && preferencesAt < html.indexOf('id="profile-account"'),
    'the Preferences card renders on Me, above the Account card');
  const preferences = html.slice(preferencesAt, html.indexOf('id="profile-account"'));
  for (const href of ['#settings/theme', '#settings/alerts', '#settings/contact-privacy']) {
    assert.ok(preferences.includes(`href="${href}"`), `Preferences links to ${href}`);
  }
  assert.ok(!html.includes('href="#settings/privacy"'), 'no link to a Settings key that does not exist');
  assert.ok(!/profile-contributions|data-contribution=/.test(html), 'Your contributions is gone');
  assert.ok(!/id="profile-friends"/.test(html), 'Friends is a row, not a section, until it is opened');
  assert.ok(!/id="profile-more"/.test(html), 'the "More" list is regrouped away');
  assert.ok(!/Log out|profile-row-admin|data-completed-challenge|Points breakdown/.test(html),
    'nothing that moved elsewhere is drawn twice');
});

/** The page over a given store state, with what this device kept from the last visit, in one column or two. */
function pageHtml(state, { kept = null, wide = false } = {}) {
  const real = loadTsx(STORE);
  const mod = loadTsx('frontend/src/features/profile/profile-view.tsx', {
    stubs: { './profile-store.js': { ...real, profileStore: { get: () => state, subscribe: () => () => {} } } },
  });
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const hadWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => (kept ? JSON.stringify(kept) : null) } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { matchMedia: (query) => ({ matches: wide && query === '(min-width: 1024px)' }) } });
  try {
    return renderToHtml(createElement(mod.ProfileRoot, {}));
  } finally {
    if (hadWindow) Object.defineProperty(globalThis, 'window', hadWindow); else delete globalThis.window;
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
}

const LOADING = {
  open: true,
  data: null,
  target: null,
  user: { id: 5, username: 'evan', displayName: 'Evan S', bio: 'Runs on Sundays.', avatarUrl: `/avatars/${'a'.repeat(32)}`, createdAt: '2026-03-04T10:00:00Z', links: {} },
  sheetOpen: false, publicStatus: '', publishing: false, previewOpen: false,
};
const shownStats = (html) => (html.match(/data-profile-stat="[a-z]+" class="[^"]*"/g) || []).filter((tag) => !/ hidden"/.test(tag)).length;

test('while its reads are out, your page is your own head and bars for what the reads bring', () => {
  const html = pageHtml(LOADING);
  assert.match(html, /class="profile-id-name[^"]*">Evan S</, 'the name is the account\'s, known before the page opens');
  assert.match(html, /@evan/);
  assert.match(html, /Runs on Sundays\./);
  assert.match(html, new RegExp(`<img src="/avatars/${'a'.repeat(32)}"`), 'and so is the picture, at its own size');
  assert.match(html, /<p class="profile-id-about">Building since \S+ 2026 <span[^>]*class="[^"]*bg-zinc-200\/70/, 'how many apps is still to come');
  assert.match(html, new RegExp(`role="status">${message('profile:screen.loading')}<`), 'one line for a screen reader');
  // The parts of the first window stand in the loaded page's boxes, in its
  // order; what is under the window is not drawn to be styled again.
  const PARTS = ['profile-identity-card', 'profile-stats', 'profile-completion', 'profile-activity', 'profile-main', 'profile-impact', 'profile-preferences', 'profile-account'];
  const inOrder = (out) => PARTS.map((id) => [id, out.indexOf(`id="${id}"`)]).filter(([, at]) => at >= 0)
    .sort((a, b) => a[1] - b[1]).map(([id]) => id);
  assert.deepEqual(inOrder(html), ['profile-identity-card', 'profile-stats', 'profile-completion', 'profile-activity', 'profile-main'], 'one column');
  const wide = pageHtml(LOADING, { wide: true });
  assert.deepEqual(inOrder(wide), ['profile-identity-card', 'profile-stats', 'profile-completion', 'profile-main', 'profile-impact', 'profile-preferences'], 'two');
  assert.match(wide, /class="profile-section-links"/, 'the tabs are the page\'s own');
  assert.doesNotMatch(wide, /profile-row-|profile-live-projects|href="#settings\/theme"/);
  assert.equal(shownStats(html), 2, 'two figures');
  assert.doesNotMatch(html + wide, /animate-pulse/, 'the bars stand still');
  assert.doesNotMatch(html, /–|>0</, 'no figure is claimed');
  assert.doesNotMatch(html, /profile-row-|profile-live-projects|profile-recent/, 'nothing says a list is empty before it is read');
  for (const id of ['profile-name-edit', 'profile-bio-edit']) {
    assert.match(html, new RegExp(`id="${id}"[^>]* disabled=""`), `${id} waits: a failed read would take what was typed with it`);
  }
  // Loaded, the same parts, and nothing of the placeholder.
  const loaded = pageHtml({ ...LOADING, data: { summary: SUMMARY, ranking: null } });
  assert.deepEqual(inOrder(loaded), PARTS.filter((id) => id !== 'profile-activity' && id !== 'profile-impact'), 'this summary has no week and no weeks');
  assert.doesNotMatch(loaded, /bg-zinc-200\/70|role="status"/);
  assert.doesNotMatch(loaded, /id="profile-(name|bio)-edit"[^>]* disabled/);
});

test('the bars take the shape this page had last time, for the account it was drawn for', () => {
  const kept = { user: 5, figures: 0, apps: false, week: 'empty' };
  const html = pageHtml(LOADING, { kept });
  assert.equal(shownStats(html), 0, 'nothing live and no challenge last time: no strip, so nothing under it moves up');
  assert.match(html, /<p class="profile-id-about">Building since \S+ 2026<\/p>/);
  assert.ok(html.includes(message('profile:activity.empty')), 'This week keeps the room of its one sentence');
  assert.match(html, /<span class="[^"]*bg-zinc-200\/70 text-transparent[^"]*" aria-hidden="true">/, 'covered: it is not said yet');
  assert.equal(shownStats(pageHtml(LOADING, { kept: { ...kept, user: 6 } })), 2, 'another account\'s are not used');
  assert.equal(shownStats(pageHtml(LOADING, { kept: { user: 5, figures: 'x' } })), 2, 'nor anything unreadable');

  const { shapeOf } = loadTsx('frontend/src/features/profile/you-shape.ts');
  assert.deepEqual(shapeOf(SUMMARY).figures, 2);
  assert.deepEqual(shapeOf({ merged: 0, apps: 0, challenges: { done: 0 } }), { figures: 0, apps: false, week: 'none' });
  const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-09-${10 + i}`, seconds: 0 }));
  assert.equal(shapeOf({ merged: 1, apps: 1, activity: { days } }).week, 'empty');
  assert.equal(shapeOf({ activity: { days, totalSeconds: 60, appsOpened: 1 } }).week, 'days');
  assert.match(read('frontend/src/features/profile/profile.js'), /if \(username\) keepShape\(Profile\._user\(\)\.id, summary\);/, 'kept as each read lands');
});

test('another person\'s page loads as the one card it is', () => {
  const html = pageHtml({ ...LOADING, target: 'lin' });
  assert.equal((html.match(/<div id="public-profile-card"/g) || []).length, 1);
  assert.doesNotMatch(html, /profile-identity-card|Evan S/, 'nothing of yours');
  assert.doesNotMatch(html, /animate-pulse/, 'its bars stand still too');
  const pills = (out) => (out.match(/rounded-full/g) || []).length;
  assert.equal(pills(html), 3, 'the picture, Message and the friend button');
  assert.equal(pills(pageHtml({ ...LOADING, target: 'Evan' })), 1, 'neither button on your own public page');
  assert.equal(pills(pageHtml({ ...LOADING, target: 'lin', user: {} })), 1, 'nor for somebody signed out');
});

test('the page\'s plain ground reaches the foot of a phone\'s screen, however short the page', () => {
  // In a phone's browser the document scrolls and a screen is as tall as what
  // is in it. This one has a ground of its own, which ended under a person's
  // one card, loading and loaded, with the wallpaper in a hard line below.
  const css = read('public/css/app.css');
  const asTall = css.indexOf('html[data-browser-scroller="profile-screen"] #profile-screen,');
  const fills = css.indexOf('html[data-browser-scroller="profile-screen"] #profile-screen { flex: 1 0 auto; }');
  assert.ok(asTall > 0 && fills > asTall, 'after the rule that sizes it to its content');
  assert.match(css, /html\[data-browser-scroller\] body \{[^}]*min-height: 100dvh;/, 'the window it fills');
});

test('from lg the left column is placed while the page loads too', () => {
  // Account comes with the reads; Preferences is always there. Placed by
  // Account, the column on the right stood 401px too low until they landed.
  assert.match(read('public/css/app.css'), /#profile-root > div > div:has\(> #profile-preferences\) \{ grid-column: 1; grid-row: 3 \/ span 2; \}/);
});

test('Preferences is drawn like Rewards and Account: a heading over the card, the shared rows', () => {
  const english = (id, params) => message(id, params);
  const { ProfilePreferences } = loadTsx('frontend/src/features/profile/profile-preferences.tsx', {
    stubs: {
      '../../lib/i18n/react': { useMessages: () => english },
      './profile.js': { Profile: {} },
    },
  });
  const html = renderToHtml(createElement(ProfilePreferences));
  // The heading is the section's own SectionHeader, ABOVE the card, as in
  // Rewards and Account; the card is GroupedList's.
  assert.match(html, /^<section id="profile-preferences" class="mt-2"><h2[^>]*>Preferences<\/h2><div class="ui-glist [^"]*\bmx-0"/);
  const rewards = read('frontend/src/features/profile/account-panel.tsx');
  const src = read('frontend/src/features/profile/profile-preferences.tsx');
  for (const shared of ["const TITLE = 'text-base font-semibold';", "const SUBTITLE = 'text-[0.8125rem]';", '<GroupedList className="mx-0" tone="plane">']) {
    assert.ok(rewards.includes(shared) && src.includes(shared), `the same ${shared} as Rewards and Account`);
  }
  // Three rows, each a door to the Settings page it always opened, with a
  // tile, a title and a second line.
  const rows = [...html.matchAll(/<a [^>]*href="(#settings\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.deepEqual(rows.map((row) => row[1]), ['#settings/theme', '#settings/alerts', '#settings/contact-privacy']);
  // Before the theme is read (and in a prerender) Appearance says what it holds.
  assert.ok(rows[0][2].includes(message('profile:preferences.appearanceHint')));
  assert.ok(rows[1][2].includes(message('profile:preferences.notificationsHint')));
  assert.ok(rows[2][2].includes(message('profile:preferences.privacyHint')));
  // Appearance is the sun Settings gives its page, not a settings cog.
  assert.doesNotMatch(src, /CogIcon/);
  assert.match(src, /leading=\{<IconTile size="sm"><SunIcon \/><\/IconTile>\}/);
  // The theme lines are whole messages, one per choice.
  for (const id of ['appearanceLight', 'appearanceDark', 'appearanceSystem']) {
    assert.ok(src.includes(`'profile:preferences.${id}'`), id);
  }
  // The old card's own rules are gone with it.
  assert.doesNotMatch(read('public/css/app.css'), /profile-preferences-card|#profile-preferences > a/);
});

test('Me sits in the Workshop tab\'s frame, and its labels on the rows\' edge (#2832)', () => {
  const state = {
    open: true,
    data: { ranking: { season_name: 'Season 3', rank: 3 }, summary: SUMMARY, ownerPublicProfile: null },
    user: { username: 'evan', links: {} },
    sheetOpen: false, publicStatus: '', publishing: false, previewOpen: false,
  };
  const real = loadTsx(STORE);
  const view = loadTsx('frontend/src/features/profile/profile-view.tsx', {
    stubs: { './profile-store.js': { ...real, profileStore: { get: () => state, subscribe: () => () => {} } } },
  });
  // The screen root: rendered with the view stubbed out, so this reads the
  // column's own classes and nothing the store draws inside it.
  const screen = loadTsx('frontend/src/features/profile/index.tsx', {
    stubs: { './profile-view': { ProfileRoot: () => null }, './mount': {} },
  });
  const rootHtml = renderToHtml(createElement(screen.ProfileScreen, {}));
  const rootClass = (rootHtml.match(/id="profile-root" class="([^"]*)"/) || [])[1];
  assert.ok(rootClass, '#profile-root renders');
  const classes = rootClass.split(/\s+/);
  // Workshop's column: the same width, and the same 8px notch + 12px of air.
  const workshop = read('frontend/src/features/workshop/index.tsx');
  assert.match(workshop, /className="max-w-2xl mx-auto pb-8"/, 'Workshop\'s column is still the reference');
  assert.match(workshop, /<div className="pt-5" aria-hidden="true" \/>/, 'and it still steps down pt-5 before its first element');
  for (const cls of ['max-w-2xl', 'lg:max-w-5xl', 'mx-auto', 'px-4', 'pt-5', 'pb-8']) {
    assert.ok(classes.includes(cls), `#profile-root carries ${cls}`);
  }
  assert.ok(!classes.includes('max-w-3xl') && !classes.includes('p-4'),
    'not the wider column, nor the p-4 that left the card 8px under the bar');

  // The section labels are SectionHeader at its own px-4 — on the rows'
  // content edge, as Settings and Discover set theirs — not the px-1 that
  // sat them 12px left of the cards' rows.
  const html = renderToHtml(createElement(view.ProfileRoot, {}));
  const headings = [...html.matchAll(/<h2 class="([^"]*)">(Your work|Rewards|Account)<\/h2>/g)];
  assert.deepEqual(headings.map((m) => m[2]), ['Your work', 'Rewards', 'Account']);
  for (const [, cls, label] of headings) {
    const list = cls.split(/\s+/);
    assert.ok(list.includes('px-4') && !list.includes('px-1'), `"${label}" sits on the rows' edge: ${cls}`);
  }
});

test('every part of the older Profile has a home', () => {
  // rank and token → the Challenges tab's standing card; the points by event
  // went with the seasons (the Semi design, 2026-10-16), and the points are
  // on that tab's summary line
  const standing = read('frontend/src/features/leaderboard/your-standing.tsx');
  assert.match(standing, /id="leaderboard:standing\.rankOf"/);
  assert.equal(message('leaderboard:standing.rankOf', { rank: 3, count: 12, number: '12' }), '<0>#3</0> of 12 ranked');
  assert.match(standing, /\{t\('leaderboard:standing\.token\.label'\)\}/);
  assert.equal(message('leaderboard:standing.token.label'), 'Token allocation');
  assert.match(read('frontend/src/features/leaderboard/challenges-pane.tsx'), /<YourStanding \/>/);
  // public-profile publishing → the Edit profile sheet
  const sheet = read('frontend/src/features/profile/profile-edit-sheet.tsx');
  assert.match(sheet, /id="public-profile-controls"/);
  assert.match(sheet, /Profile\._setPublished\(!published\)/);
  assert.match(sheet, /\{t\('profile:edit\.public\.copy'\)\}/);
  assert.equal(message('profile:edit.public.copy'), 'Copy public link');
  // node / wallet / staking → Settings; Log out already there. Admin &
  // moderation went to Settings too, and came back to Me (admins only) in
  // #5281: tests/admin-console-entry-row.test.js pins where it is.
  const rows = read('frontend/src/features/settings/account-rows.tsx');
  for (const needle of ['<NodePillRow />', '<WalletRow />', '<StakingRow />']) {
    assert.ok(rows.includes(needle), needle);
  }
  assert.ok(!rows.includes('settings-row-admin'), 'Admin & moderation is not a Settings row any more');
  assert.match(read('frontend/src/features/settings/index.tsx'), /id="settings-logout"/);
  // completions → counted on Me, listed on the Challenges tab
  assert.match(read(STORE), /summary\.challenges && summary\.challenges\.done/);
});

// #2787: "Publish profile" took five rows and a four-line footnote on a phone
// and never said what publishing meant. It is one switch row now, with the
// state spelled out underneath, and everything else behind a tap.
function renderPublicGroup(owner, extra = {}) {
  const real = loadTsx(STORE);
  const ProfileStub = {
    _user: () => ({ username: 'evan', links: {} }),
    _setPublished: () => {}, togglePreview: () => {}, copyPublicLink: () => {},
    _dismissSheet: () => {}, MAX_DISPLAY_NAME: 50, MAX_BIO: 280,
  };
  const mod = loadTsx('frontend/src/features/profile/profile-edit-sheet.tsx', {
    stubs: { './profile.js': { Profile: ProfileStub } },
  });
  const controls = real.publicControlsView({ data: { ownerPublicProfile: owner } });
  const html = renderToHtml(createElement(mod.ProfileEditSheet, {
    avatarUrl: null, initial: 'E', publicControls: controls, ...extra,
  }));
  const start = html.indexOf('id="public-profile-controls"');
  const end = html.indexOf('Verified social accounts');
  assert.ok(start >= 0 && end > start, 'the Public page group renders before social accounts');
  return html.slice(start, end);
}

test('Public page is one switch row that says what it means (#2787)', () => {
  const off = renderPublicGroup({ published: false, profile: { username: 'evan' } });
  assert.match(off, /<input[^>]*type="checkbox"[^>]*class="un-switch[^"]*"/, 'a switch, not a Publish button');
  assert.match(off, /id="public-profile-publish"/);
  assert.doesNotMatch(off, /<input[^>]*checked/, 'off while private');
  assert.match(off, />Public profile</);
  assert.match(off, /Off: your profile has no public link/);
  assert.doesNotMatch(off, /Copy public link|Open public page/, 'no link actions for a page nobody can open');
  assert.match(off, /What&#x27;s on it|What’s on it|What's on it/);
  assert.doesNotMatch(off, /Homeroom-hosted photo/, 'the field list waits behind the disclosure');
  assert.ok((off.match(/un-group-row/g) || []).length === 2, 'two rows while private');

  const on = renderPublicGroup({ published: true, profile: { username: 'evan', url: '/profile/evan' } });
  assert.match(on, /<input[^>]*checked/, 'on while published');
  assert.match(on, /On: anyone with the link can view it, no account needed/);
  assert.match(on, /href="\/profile\/evan"[^>]*>Open public page/);
  assert.match(on, /Copy public link/);

  const hidden = renderPublicGroup({ published: true, moderationDisabled: true, profile: { username: 'evan' } });
  assert.match(hidden, /Hidden by moderation/);
  assert.match(hidden, /public page stays unavailable/);
});

test('the disclosure holds the field list and the preview card (#2787)', () => {
  const open = renderPublicGroup(
    { published: false, profile: { username: 'evan', displayName: 'Evan' } },
    { previewOpen: true },
  );
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /Homeroom-hosted photo/);
  assert.match(open, /id="public-profile-card"/);
  const closed = renderPublicGroup({ published: false, profile: { username: 'evan' } });
  assert.match(closed, /aria-expanded="false"/);
  assert.doesNotMatch(closed, /id="public-profile-card"/);
});

test('the prerender draws nothing: the Me screen\'s data only ever arrives from effects', () => {
  const real = loadTsx(STORE);
  assert.deepEqual(real.buildProfileView(real.profileStore.get()), { kind: 'empty' });
  const rows = loadTsx('frontend/src/features/settings/account-rows.tsx');
  assert.equal(renderToHtml(createElement(rows.SettingsAccountRows, {})), '',
    'Settings\' account block renders nothing until mounted, so its footer hydrates as shipped');
});

test('Y03: a zero stat card says nothing: hidden, kept in the DOM', () => {
  const { statsView } = loadTsx(STORE);
  const fresh = { ...SUMMARY, merged: 0, challenges: { ...SUMMARY.challenges, done: 0 } };
  assert.deepEqual(statsView(fresh).map((s) => [s.key, !!s.zero]), [['merged', true], ['challenges', true]]);
  assert.deepEqual(statsView(SUMMARY).map((s) => !!s.zero), [false, false]);
  assert.deepEqual(statsView(null).map((s) => !!s.zero), [false, false], 'a dash is not a zero');
  const view = read('frontend/src/features/profile/profile-view.tsx');
  assert.match(view, /className=\{`\$\{PLANE_CARD\} px-2 py-3 text-center\$\{stat\.zero \? ' hidden' : ''\}`\}/);
  assert.match(view, /const SHOWN_GRID = \['hidden', 'grid grid-cols-1 gap-2 mb-2', 'grid grid-cols-2 gap-2 mb-2', 'grid grid-cols-3 gap-2 mb-2'\];/);
});
