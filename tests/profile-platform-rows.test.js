'use strict';

// The Me tab's lists of rows (UI overhaul, regrouped by the navigation
// review): "Your work" (Your changes, Your requests, Your feedback, Your
// votes), "Rewards"
// (Challenges & standings, Kudos) and "Account" (Friends, App slots), each
// row with a line under it that says what is behind it (`scrMe` in the
// prototype), and a Settings card at the foot shown at every width (#5557).
//
// #2718 made Challenges, Settings and the Admin console rows of the Profile
// screen, with the native node / wallet / staking readouts and Log out under
// them. The prototype's Me keeps three rows and puts the rest inside
// Settings (the spec's "Me, with Admin and Validator inside Settings"), so
// this pins the new shape and the things that can go wrong on the way:
//
//   1. a destination reachable from nowhere, because a row left Me before its
//      new home existed (Admin and the native rows: tests/admin-console-entry-
//      row.test.js and tests/app-menu-wallet-validator.test.js pin Settings);
//   2. a button where an anchor belongs, which silently costs cmd-click,
//      middle-click, the context menu and drag-to-bookmark;
//   3. a row whose line claims something the data did not say;
//   4. Settings' line naming the admin console to an account without it;
//   5. the old "More" list.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const PANEL = fs.readFileSync(
  path.join(ROOT, 'frontend/src/features/profile/account-panel.tsx'), 'utf8');
// The code alone: the header explains where each moved row went, by name.
const CODE = PANEL.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** One `<ListRow … />` element's source, from its opening tag to the next. */
function rowSource(src, id) {
  const at = src.indexOf(`id="${id}"`);
  const start = src.lastIndexOf('<ListRow', at);
  const next = src.indexOf('<ListRow', at);
  const end = next === -1 ? src.indexOf('</GroupedList>', at) : next;
  return src.slice(start, end);
}

const ROWS = [
  // Your work: the three views of the Your work screen, at addresses no
  // username can have (a username has no hyphen).
  ['profile-row-proposals', '#workshop/history?kind=change'],
  ['profile-row-feedback', '#workshop/history?kind=request'],
  ['profile-row-feedback-history', '#profile?feedback'],
  ['profile-row-votes', '#workshop/history?kind=vote'],
  // Rewards.
  ['profile-row-challenges', '#leaderboard/challenges'],
  ['profile-row-kudos', '#leaderboard/kudos'],
  // Account. Both cards over Me, by the addresses Profile.open() honours:
  // Friends, and the App allowance card (#6466, where the row used to open
  // the create dialog).
  ['profile-row-friends', '#profile?friends'],
  ['profile-row-app-slots', '#profile?slots'],
  // Settings (#5557): Profile opens the Edit profile sheet in place; the
  // card shows at every width, so the Settings row is no longer a phone's
  // entrance only. Notifications is not here: it is the Preferences card's
  // row (#7226), and this card used to repeat it.
  ['profile-row-profile', '#profile?edit'],
  ['profile-row-settings', '#settings'],
];

test('the rows are anchors to their destinations', () => {
  for (const [id, href] of ROWS) {
    assert.ok(CODE.indexOf(`id="${id}"`) > 0, `#${id} must be a row of Me`);
    const row = rowSource(CODE, id);
    assert.match(row, /as="a"/,
      `#${id} must be an anchor — cmd-click, middle-click, the context menu `
      + 'and drag-to-bookmark are the browser\'s to give, and only an anchor '
      + 'with an href gets them');
    assert.ok(row.includes(`href="${href}"`), `#${id} points at ${href}`);
    assert.match(row, /subtitle=/, `#${id} carries the line that says what is behind it`);
  }
});

test('in order: Your changes, requests, feedback, votes; then Challenges & standings, Kudos; Friends, App slots; Profile, Settings', () => {
  const order = ROWS.map(([id]) => CODE.indexOf(`id="${id}"`));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // The regrouped panels: Your work, then Rewards, then Account, then the
  // phone's Settings card — and no "More" list mixing them again.
  const sections = ['id="profile-work"', 'id="profile-rewards"', 'id="profile-account"', 'id="profile-settings"']
    .map((needle) => CODE.indexOf(needle));
  assert.ok(sections.every((i) => i >= 0), 'all four groups render');
  assert.deepEqual([...sections].sort((a, b) => a - b), sections,
    'Your work, then Rewards, then Account, then Settings');
  assert.ok(!CODE.includes('id="profile-more"'), 'the "More" list is gone');
  // Friends opens its card in place on a plain click; the browser keeps the rest.
  assert.match(rowSource(CODE, 'profile-row-friends'), /if \(!plainClick\(event\)\) return;\s*event\.preventDefault\(\);\s*Profile\.showFriends\(\);/);
  // Your feedback opens its sheet the same way (#6452).
  assert.match(rowSource(CODE, 'profile-row-feedback-history'), /if \(!plainClick\(event\)\) return;\s*event\.preventDefault\(\);\s*Profile\.showFeedback\(\);/);
  const { validateUsername } = require('../src/services/usernames');
  const historyRows = ['profile-row-proposals', 'profile-row-feedback', 'profile-row-votes'];
  for (const [, href] of ROWS.filter(([id]) => historyRows.includes(id))) {
    const tail = href.split('/')[1];
    assert.equal(validateUsername(tail).ok, false, `${tail} can never be somebody's username`);
  }
});

test('the Settings card shows at every width, with its two rows (#5557, #7226)', () => {
  // md:hidden once hid it from 768px, where the sidebar's gear is a second
  // entrance — which left a desktop Me page with no settings at all, the
  // report. The card now ends the screen on both sides of the breakpoint.
  const section = CODE.slice(CODE.indexOf('id="profile-settings"'));
  assert.doesNotMatch(section, /md:hidden/);
  assert.match(section, /<SectionHeader>/, 'a labelled card, like the groups above it');
  // It is its own card at the foot: GroupedList's separators are
  // :not(:last-child), so a row hidden inside Account would leave a hairline.
  const at = CODE.indexOf('id="profile-settings"');
  const group = CODE.slice(at, CODE.indexOf('</GroupedList>', at));
  assert.equal((group.match(/<ListRow/g) || []).length, 2, 'Profile, Settings');
  assert.ok(!group.includes('profile-row-notifications'),
    'Notifications is the Preferences card\'s row alone (#7226)');
});

test('Profile opens the Edit profile sheet in place on a plain click', () => {
  // The same pattern as Friends: a modified click keeps #profile?edit, and
  // Profile.open() takes that ask off the address once data has loaded.
  assert.match(rowSource(CODE, 'profile-row-profile'),
    /if \(!plainClick\(event\)\) return;\s*event\.preventDefault\(\);\s*Profile\.showEditSheet\(\);/);
});

test('App slots says how much room is free, and always opens the allowance card', () => {
  // #6466: the row says how many slots are FREE and always opens the App
  // allowance card (Profile.showAppSlots); making a project is Home's job.
  const slotsRow = rowSource(CODE, 'profile-row-app-slots');
  assert.match(slotsRow,
    /if \(!plainClick\(event\)\) return;\s*event\.preventDefault\(\);\s*Profile\.showAppSlots\(\);/);
  assert.doesNotMatch(slotsRow, /showCreateModal/,
    'the row never opens the make screen');
  const { appSlotsLine } = loadTsx('frontend/src/features/dialogs/app-allowance.tsx');
  assert.equal(appSlotsLine(null, null), null, 'no allowance yet, no invented count');
  assert.equal(appSlotsLine({ used: 1, limit: 2, remaining: 1 }, null), '1 app slot free of 2',
    'the free count, not the used one');
  assert.equal(appSlotsLine({ used: 2, limit: 2, remaining: 0 }, null),
    'No app slots free · Request more');
  assert.equal(appSlotsLine({ used: 2, limit: 2, remaining: 0 }, '2026-09-07T12:00:00Z'),
    'No app slots free · more requested');
  assert.equal(appSlotsLine({ used: 1, limit: 3, remaining: 2 }, '2026-09-07T12:00:00Z'),
    '2 app slots free of 3 · more requested');
  // Only the limit is known: the row keeps today's line.
  assert.equal(appSlotsLine({ used: null, limit: 3, remaining: null }, null), '3 app slots');
  assert.equal(appSlotsLine({ used: null, limit: 3, remaining: null }, '2026-09-07T12:00:00Z'),
    '3 app slots · more requested');
  assert.equal(appSlotsLine({ used: 3, limit: null, remaining: null }, null), '3 apps made · no limit',
    'an admin without a slot limit is told so, not shown a fraction, and that these are the apps made');

  const store = loadTsx('frontend/src/features/dialogs/app-allowance-store.js');
  store.seedAppAllowance({ appCreationQuota: { used: 1, limit: 2, remaining: 1 } });
  const allowance = loadTsx('frontend/src/features/dialogs/app-allowance.tsx', {
    stubs: { './app-allowance-store.js': store },
  });
  const mod = loadTsx('frontend/src/features/profile/account-panel.tsx', {
    stubs: { '../dialogs/app-allowance': allowance },
  });
  const html = renderToHtml(createElement(mod.AccountPanel, { rows: { challenges: null, kudos: null } }));
  assert.match(html, /id="profile-row-app-slots"[\s\S]*?App slots[\s\S]*?1 app slot free of 2/);
  assert.match(html, /id="profile-account"/);
  // Phone review #125: with no limit the row says so and opens no card.
  store.seedAppAllowance({ appCreationQuota: { used: 23, limit: null, remaining: null } });
  const open = renderToHtml(createElement(mod.AccountPanel, { rows: { challenges: null, kudos: null } }));
  assert.match(open, /<div[^>]*id="profile-row-app-slots"[\s\S]*?23 apps made · no limit/);
  assert.doesNotMatch(open, /href="#profile\?slots"/);
  assert.match(html, /id="profile-row-friends"/, 'Friends sits in the Account group with it');
});

test('with no slot free the App allowance card says so, and offers Request more (#6446)', () => {
  const store = loadTsx('frontend/src/features/dialogs/app-allowance-store.js');
  const allowance = loadTsx('frontend/src/features/dialogs/app-allowance.tsx', {
    stubs: { './app-allowance-store.js': store },
  });
  const sheet = loadTsx('frontend/src/features/profile/app-slots-sheet.tsx', {
    stubs: { '../dialogs/app-allowance': allowance },
  });

  store.seedAppAllowance({ appCreationQuota: { used: 2, limit: 2, remaining: 0 } });
  const spent = renderToHtml(createElement(sheet.AppSlotsSheet, {}));
  assert.match(spent, /id="profile-app-slots-sheet"/);
  assert.match(spent, /id="profile-app-slots-close"/);
  // Phone review #125: one name, the row's.
  assert.match(spent, /App slots/);
  assert.doesNotMatch(spent, /App allowance/);
  assert.match(spent, /data-quota-state="spent"/);
  assert.match(spent, /2 of 2 app slots used/);
  assert.match(spent, /Request more/);

  // A full server is a no-slot state too, and more slots would not help, so
  // the card says so and offers no request.
  store.seedAppAllowance({
    appCreationQuota: { used: 0, limit: 2, remaining: 2 },
    appServerCapacity: { used: 50, limit: 50, remaining: 0 },
  });
  const full = renderToHtml(createElement(sheet.AppSlotsSheet, {}));
  assert.match(full, /data-quota-state="server-full"/);
  assert.match(full, /Server is full/);
  assert.doesNotMatch(full, /Request more/);

  // The card renders only while it is asked for: the store starts closed.
  const STORE = fs.readFileSync(
    path.join(ROOT, 'frontend/src/features/profile/profile-store.js'), 'utf8');
  assert.match(STORE, /appSlotsOpen: false/);
});

test('#profile?slots opens the App allowance card after load, and takes the ask off the address', (t) => {
  t.after(() => { delete globalThis.location; delete globalThis.history; });
  const replaced = [];
  globalThis.location = { hash: '#profile?slots', pathname: '/', search: '' };
  globalThis.history = { state: null, replaceState(_s, _t, url) { replaced.push(url); } };
  const { Profile, profileStore } = loadTsx('frontend/src/features/profile/mount.ts');
  assert.equal(Profile._takeSheetAsk('slots'), true, '#profile?slots asks for the card');
  assert.deepEqual(replaced, ['/#profile'], 'the ask comes off the address');
  globalThis.location.hash = '#profile';
  assert.equal(Profile._takeSheetAsk('slots'), false, 'a reload does not reopen it');

  // The card opens over the viewer's own profile only, once it has loaded.
  Profile._open = true;
  Profile._appSlotsRequested = true;
  Profile._data = null;
  Profile._maybeOpenAppSlots();
  assert.equal(profileStore.get().appSlotsOpen, false, 'still loading: the load opens it');
  assert.equal(Profile._appSlotsRequested, true);
  Profile._data = { error: true };
  Profile._maybeOpenAppSlots();
  assert.equal(profileStore.get().appSlotsOpen, false, 'never over an error');
  assert.equal(Profile._appSlotsRequested, false, 'and the ask is spent');
  Profile._appSlotsRequested = true;
  Profile._data = { ranking: {} };
  Profile._maybeOpenAppSlots();
  assert.equal(profileStore.get().appSlotsOpen, true);
  Profile._appSlotsRequested = true;
  Profile.close();
  assert.equal(profileStore.get().appSlotsOpen, false);
  assert.equal(Profile._appSlotsRequested, false, 'a pending ask does not outlive the screen');
});

test('the rows that moved to Settings are not on Me any more', () => {
  for (const gone of ['<NodePillRow', '<WalletRow', '<StakingRow', 'Log out']) {
    assert.ok(!CODE.includes(gone), `${gone} lives in Settings now`);
  }
  // Admin & moderation went to Settings and came back (#5281): a place an
  // admin goes, not one of their settings. Only for admins; the whole
  // contract is pinned in tests/admin-console-entry-row.test.js.
  // It is a button at the head of Me now, not a row at its foot.
  assert.match(CODE, /id="profile-admin-btn"/);
});

test('it renders the data\'s lines, and quiet fallbacks without them', () => {
  const mod = loadTsx('frontend/src/features/profile/account-panel.tsx');
  const rewards = renderToHtml(createElement(mod.RewardsPanel, {
    rows: { challenges: 'Season 3 · rank #3 · 2 of 7 done', kudos: '3 received' },
  }));
  assert.match(rewards, /id="profile-rewards"/);
  assert.match(rewards, /Challenges &amp; standings/);
  assert.match(rewards, /Season 3 · rank #3 · 2 of 7 done/);
  // #5249: while kudos is parked Rewards is Challenges & standings alone.
  assert.doesNotMatch(rewards, /id="profile-row-kudos"|Kudos on your changes/, 'no Kudos row while kudos is parked');
  const quietRewards = renderToHtml(createElement(mod.RewardsPanel, { rows: { challenges: null, kudos: null } }));
  assert.match(quietRewards, /This season’s challenges and standings/, 'no data, no invented rank');

  const account = renderToHtml(createElement(mod.AccountPanel, {
    rows: { challenges: null, kudos: null, friends: '1 request waiting' },
  }));
  assert.match(account, /1 request waiting/);
  const quietAccount = renderToHtml(createElement(mod.AccountPanel, { rows: {} }));
  assert.match(quietAccount, /Only you can see your friends/, 'and no count of friends, ever');
  assert.match(quietAccount, /How many apps you can create/, 'no allowance yet, no invented count');

  const work = renderToHtml(createElement(mod.WorkPanel, {
    rows: { changes: '9 merged · 2 in progress', requests: '2 open · 1 done', feedback: '3 sent · 1 counted', votes: 'Latest: Timer sounds' },
  }));
  assert.match(work, /id="profile-work"/);
  assert.match(work, /Your work<\/h2>/);
  for (const line of ['Your changes', '9 merged · 2 in progress', 'Your requests', '2 open · 1 done', 'Your feedback', '3 sent · 1 counted', 'Your votes', 'Latest: Timer sounds']) {
    assert.ok(work.includes(line), line);
  }
  const quiet = renderToHtml(createElement(mod.WorkPanel, { rows: {} }));
  for (const line of ['Everything you have started', 'What you asked for, and where it stands', 'What you sent, and whether it counted', 'The changes and decisions you voted on']) {
    assert.ok(quiet.includes(line), line);
  }
});

test('Settings\' line names the console only for the capability', () => {
  // Read from the same published flag App.renderAdminButton writes — the
  // Admin row itself is in Settings now, and this line only describes it.
  assert.match(PANEL, /useVisibility\('switcher-row-admin', false\)/);
  const mod = loadTsx('frontend/src/features/profile/account-panel.tsx');
  const html = renderToHtml(createElement(mod.SettingsPanel, {}));
  assert.match(html, /id="profile-settings"/);
  assert.match(html, /Name, photo and bio/, 'the Profile row says what it opens');
  assert.match(html, /Account, alerts, keys</, 'nothing published: no admin, no wallet');
  assert.doesNotMatch(html, /alerts, keys, (wallet, )?admin/);
});