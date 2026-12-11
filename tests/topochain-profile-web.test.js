// Profile belongs to the authenticated Social session: the drawer row works
// without a native bridge and a signed-out visitor gets a sign-in prompt
// instead of a generic failure.
//
// Second half: those routes require a session (requireSessionUser), so an
// anonymous visitor got an opaque `HTTP 401` funnelled into "Could not
// load your profile — check your connection", which blames the network for
// what is really "you aren't signed in".
//
// Run with: node --test tests/topochain-profile-web.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { message } = require('./lib/platform-i18n');
const { loadTsx } = require('./lib/render-tsx');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const indexHtml = read('public/index.html');
// The shell's markup SOURCE. public/index.html is a generated artifact now
// (the React + shadcn chassis swap), and JSX comments never reach it — so
// assertions about the explanatory comments around a screen have to read the
// source they actually live in.
const shellSource = read('frontend/src/Shell.tsx');
// #1079 chunk B moved the drawer (#header-menu-panel) out of Shell.tsx into its
// own island — same markup, same comments, new file.
// The entrance to #profile. It was a row at the foot of Home; Home dropped
// that area once the chip's menu carried the same door (#1443), so the live
// one is a row of the menu.
const switcherSheet = read('frontend/src/features/app-context/app-context-sheet.tsx');
const nativeChrome = read('public/js/native-chrome.js');
const profileJs = read('frontend/src/features/profile/profile.js');
// navigateToProfile, which decides WHEN the load starts relative to the
// screen transition (#2777).
const appJs = read('public/js/app.js');
// #1083 chunk F did the same for the screen itself: <main id="profile-screen">
// and its host div moved out of Shell.tsx into this island, which is also where
// the renderer now lives (./profile.js beside it). Shell.tsx keeps the comment
// describing where the screen's data comes from, above the <ProfileScreen /> it
// renders in the region's place — so the comment assertions below read both.
const profileIsland = read('frontend/src/features/profile/index.tsx');
// #1191 slice 6 finished the conversion: #profile-root is React-owned end to
// end now, so this module's DOM builders are gone. What it decides — which of
// the six load states the screen is in, how a completed row reads, what goes in
// the fallback circle — moved into profile-store.js, which is plain JS on
// purpose so this suite can still read it. The markup moved into three .tsx
// files. Assertions follow the code.
const profileStoreJs = read('frontend/src/features/profile/profile-store.js');
const profileViewTsx = read('frontend/src/features/profile/profile-view.tsx');
const profileSheetTsx = read('frontend/src/features/profile/profile-edit-sheet.tsx');
const profilePublicTsx = read('frontend/src/features/profile/public-profile-card.tsx');

// ─── The entrance ships visible, in the chip's menu ─────────────────────
//
// The row was in the hamburger drawer until the Streamlined Concept retired
// it, then at the foot of Home for a while, and it is a row of the chip's
// menu now — which is what keeps Profile reachable at all, and with it
// Settings and Admin. dapp.json pins its POSITION among the destinations;
// this pins that it ships visible and navigates by hash.

test('the shell ships the profile entrance, with no `hidden` class', () => {
  // It was `#switcher-row-profile` in the app chip's menu; #2718 made it the
  // Me TAB. What this test is about is unchanged and is the reason it is in
  // this file: the entrance must be in the shipped document and visible, not
  // behind a native capability probe.
  const at = indexHtml.indexOf('id="platform-tab-me"');
  assert.ok(at > -1, 'the profile entrance must exist in the shipped shell');
  const anchor = indexHtml.slice(indexHtml.lastIndexOf('<a ', at), indexHtml.indexOf('</a>', at));
  const classAttr = (anchor.match(/class="([^"]*)"/) || [])[1] || '';
  assert.ok(!/\bhidden\b/.test(classAttr),
    'the tab must ship visible — a `hidden` class puts it back behind the bridge');
  assert.match(anchor, /href="#profile"/, 'and hash navigation drives the screen');
});

test('nothing gates the profile entrance on getProfileInfo any more', () => {
  // The capability probe was the only thing keeping #profile off the web.
  // /challenges-api/me/* scopes to the platform session server-side since the
  // topochain merge, so the screen works in any browser.
  assert.doesNotMatch(switcherSheet, /getProfileInfo/);
  const chromeCode = nativeChrome
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/_initDrawerRows/.test(chromeCode),
    'the drawer-row wiring went with the drawer (the note explaining that stays)');
  assert.doesNotMatch(
    nativeChrome.slice(0, nativeChrome.indexOf('const NativeChrome')),
    /shown\s*\n?\/\/\s*when the bridge reports getProfileInfo/,
    'the module header must not still claim the row is capability-gated');
});

test('the screen-host comments no longer describe an external leaderboard', () => {
  // The screen reads from this platform's own database now; the external
  // deployment it used to proxy is retired. Anchored on #profile-screen
  // alone since the leaderboard merge: the sibling #challenges-screen
  // <main> this used to start from is gone, folded into the Leaderboard
  // screen's Challenges tab.
  //
  // Two files since chunk F: the comment sits in Shell.tsx above
  // <ProfileScreen />, the host markup it describes sits in the island. Both
  // are checked, so moving the prose to either side keeps this honest.
  const shellAt = shellSource.indexOf('<ProfileScreen />');
  assert.ok(shellAt > 0, 'the shell must still render the profile screen');
  const islandAt = profileIsland.indexOf('id="profile-screen"');
  assert.ok(islandAt > 0, 'the island must still host #profile-screen');
  const hosts = shellSource.slice(Math.max(0, shellAt - 1200), shellAt)
    + profileIsland.slice(0, islandAt + 400);
  assert.doesNotMatch(hosts, /public leaderboard service/);
  assert.match(hosts, /in-process/,
    'the comments should say where the data actually comes from');
});

// ─── Signed-out state ───────────────────────────────────────────────────

test('_fetchJson carries the HTTP status onto the thrown Error', () => {
  // Without this, _load() cannot tell 401 (not signed in) from 500.
  const fn = profileJs.slice(
    profileJs.indexOf('async _fetchJson('),
    profileJs.indexOf('async _load(')
  );
  assert.match(fn, /err\.status\s*=\s*res\.status/);
});

test('_load renders the signed-out state for an anonymous visitor', () => {
  const fn = profileJs.slice(
    profileJs.indexOf('async _load('),
    profileJs.indexOf('// ── rendering')
  );
  // Cheap pre-check: the SPA boots anonymously, so skip the round-trip.
  assert.match(fn, /App\.user/, 'checks for a session before fetching');
  assert.match(fn, /signedOut:\s*true/);
  // And the 401 branch, for a session that lapsed while the screen was open.
  assert.match(fn, /err\.status === 401/);
});

test('a 401 replaces stale data rather than leaving the last user on screen', () => {
  const fn = profileJs.slice(
    profileJs.indexOf('async _load('),
    profileJs.indexOf('// ── rendering')
  );
  const branch = fn.slice(fn.indexOf('if (signedOut) {'));
  // `_data = { signedOut: true }` unconditionally — NOT `if (!_data)`,
  // which would keep showing the previous user's rank after logout.
  assert.match(branch.slice(0, 300), /Profile\._data = \{ signedOut: true \}/);
  // …and the copy kept for the next visit goes too (#2777), whether or not
  // this load is still the current one.
  const catchBlock = fn.slice(fn.indexOf('} catch (err) {'));
  assert.match(
    catchBlock.slice(0, catchBlock.indexOf('if (token !== Profile._loadToken) return;')),
    /if \(signedOut\) Profile\._ownCache = null/,
  );
});

// #4808: a 401 from the ranking read while the shell still holds a signed-in
// user showed "Sign in to see your profile." to someone the bell and tab bar
// knew. App.user is display state, so the shell's own session read
// (App._fetchSession, classified by App._answeredSignedOut) decides.
// Executed, not grepped: the load runs against a stubbed fetch, starting the
// way open() starts it, from the cached own profile.
function loadProfileModule() {
  return loadTsx('frontend/src/features/profile/profile.js', {
    stubs: {
      '../friends/api': {
        act: async () => null,
        announceFriendsChanged: () => {},
        errorMessage: () => '',
        FRIENDS_CHANGED_EVENT: 'friends-changed',
        listFriends: async () => null,
      },
    },
  }).Profile;
}

const RANKING = { scope: 'season', season_id: 3, season_name: 'Season 3', rank: 3 };
const CACHED = { username: 'webuser', data: { summary: { merged: 1 } } };

// `ranking` lists the ranking read's answers in order (the last repeats).
// `session` is what the shell's session read does: a status, 'throw', or
// 'absent' for a shell without one.
async function loadWith({ user, cache = null, ranking = [401], session = 200, signOutMidFlight = false }) {
  const saved = { window: globalThis.window, App: globalThis.App, fetch: globalThis.fetch };
  const calls = { ranking: 0, session: 0 };
  const App = {
    user,
    // The shell's real classifier (public/js/app.js).
    _answeredSignedOut(res) { return !!res && (res.status === 401 || res.status === 403); },
    async _fetchSession() {
      calls.session += 1;
      if (session === 'throw') throw new Error('timed out');
      return { ok: session >= 200 && session < 300, status: session };
    },
  };
  if (session === 'absent') { delete App._fetchSession; delete App._answeredSignedOut; }
  // The module reads `window.App` and the bare `App` global (a classic
  // script's), and subscribes to window events when it loads.
  globalThis.window = { App, addEventListener() {}, removeEventListener() {} };
  globalThis.App = App;
  globalThis.fetch = async (url) => {
    if (!String(url).startsWith('/challenges-api/me/ranking')) {
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const status = ranking[Math.min(calls.ranking, ranking.length - 1)];
    calls.ranking += 1;
    if (signOutMidFlight) App.user = null;
    return status === 200
      ? { ok: true, status, json: async () => ({ success: true, data: RANKING }) }
      : { ok: false, status, json: async () => ({ success: false }) };
  };
  const realWarn = console.warn;
  console.warn = () => {};
  try {
    const Profile = loadProfileModule();
    Profile._targetUsername = null;
    Profile._ownCache = cache;
    // What open() does before it loads.
    Profile._data = Profile._cachedOwnData();
    Profile._open = true;
    await Profile._load();
    return { Profile, data: Profile._data, cache: Profile._ownCache, calls };
  } finally {
    console.warn = realWarn;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  }
}

const SIGNED_IN = { id: 7, username: 'webuser' };

test('#4808: a 401 the shell\'s session read confirms is the signed-out state', async () => {
  const { data, cache, calls } = await loadWith({ user: SIGNED_IN, cache: CACHED, session: 401 });
  assert.equal(calls.session, 1, 'the shell\'s own session read is asked');
  assert.deepEqual(data, { signedOut: true });
  assert.equal(cache, null, 'and the copy kept for the next visit goes');
});

test('#4808: a live session gets the load once more, and its answer is drawn', async () => {
  const { Profile, data, cache, calls } = await loadWith({ user: SIGNED_IN, cache: CACHED, ranking: [401, 200] });
  assert.equal(calls.ranking, 2, 'one retry');
  assert.equal(data.ranking.rank, 3);
  assert.deepEqual(data.season, { season_id: 3, name: 'Season 3' });
  assert.equal(cache.data, data, 'filed for the next visit');
  assert.equal(Profile._loading, false);
});

test('#4808: a retry that 401s again is a load failure, with no second round', async () => {
  const { data, cache, calls } = await loadWith({ user: SIGNED_IN, cache: CACHED, ranking: [401] });
  assert.equal(calls.ranking, 2);
  assert.equal(calls.session, 1, 'one session read, never a loop');
  assert.equal(data, CACHED.data, 'the cached profile open() painted stays');
  assert.equal(cache, CACHED);
});

test('#4808: a session read that fails or answers 5xx is a load failure, not signed out', async () => {
  for (const session of [500, 'throw']) {
    const withCache = await loadWith({ user: SIGNED_IN, cache: CACHED, session });
    assert.equal(withCache.data, CACHED.data, `${session}: the cached profile stays`);
    assert.equal(withCache.cache, CACHED, `${session}: and is kept`);
    assert.equal(withCache.calls.ranking, 1, `${session}: no retry`);
    const bare = await loadWith({ user: SIGNED_IN, session });
    assert.deepEqual(bare.data, { error: true }, `${session}: an empty screen says it could not load`);
  }
});

test('#4808: a shell without its session read keeps the old reading of a 401', async () => {
  const { data, cache } = await loadWith({ user: SIGNED_IN, cache: CACHED, session: 'absent' });
  assert.deepEqual(data, { signedOut: true });
  assert.equal(cache, null);
});

test('a 401 once the shell has no user either is still the signed-out state', async () => {
  // The pre-check answers before any request when App.user is empty, so the
  // 401 branch is reached by someone signed out while the read was out:
  // the stubbed ranking read clears App.user before it answers.
  const { data, cache, calls } = await loadWith({ user: SIGNED_IN, cache: CACHED, signOutMidFlight: true });
  assert.deepEqual(data, { signedOut: true });
  assert.equal(cache, null, 'the copy kept for the next visit goes');
  assert.equal(calls.session, 0, 'no session read needed');
});

test('no App.user at all is signed out before any request', async () => {
  const { data, calls } = await loadWith({ user: null, cache: CACHED });
  assert.deepEqual(data, { signedOut: true });
  assert.equal(calls.ranking, 0);
});

// ─── Instant return visits (#2777) ───────────────────────────────────────

test('re-opening the own profile paints the cached copy, never another user\'s', () => {
  const open = profileJs.slice(profileJs.indexOf('async open('), profileJs.indexOf('close() {'));
  // The cache is consulted instead of wiping `_data` on every visit…
  assert.doesNotMatch(open, /Profile\._data = null;/);
  assert.match(open, /Profile\._targetUsername \? null : Profile\._cachedOwnData\(\)/,
    'a public #profile/<name> page never starts from the own-profile cache');
  // …and only when it was filed under whoever is signed in now.
  const cached = open.slice(open.indexOf('_cachedOwnData() {'));
  assert.match(cached, /cache\.username !== username\) return null/);
});

test('a second route run for the same profile does not start a second load', () => {
  // popstate + hashchange both reach navigateToProfile; the second lands in
  // _routeMountedProfile -> Profile.open. It must join the load in flight,
  // not double every request of the screen.
  const open = profileJs.slice(profileJs.indexOf('async open('), profileJs.indexOf('_cachedOwnData() {'));
  const guard = open.indexOf('if (Profile._open && Profile._loading');
  assert.ok(guard > 0, 'open() returns early while the same target is loading');
  assert.match(open.slice(guard, guard + 200), /=== Profile\._targetUsername\)/,
    'only for the SAME target — own -> public (or back) still reloads');
  assert.ok(guard < open.indexOf('Profile._open = true;'), 'checked before any state is touched');
});

test('a finished load files its data under the username it was started for', () => {
  const fn = profileJs.slice(profileJs.indexOf('async _load('), profileJs.indexOf('// ── rendering'));
  const captured = fn.indexOf('const username = Profile._user().username');
  const firstAwait = fn.indexOf('await Promise.all');
  assert.ok(captured > 0 && captured < firstAwait, 'captured before the requests go out');
  assert.match(fn, /Profile\._ownCache = \{ username, data \}/);
  // The signed-out pre-check drops it as well.
  const pre = fn.slice(fn.indexOf('if (window.App && !App.user)'));
  assert.match(pre.slice(0, 200), /Profile\._ownCache = null/);
});

test('the profile starts loading before its screen transition', () => {
  const nav = appJs.slice(appJs.indexOf('  navigateToProfile(username = null) {'),
    appJs.indexOf('  _routeMountedProfile(username) {'));
  const openAt = nav.indexOf('Profile.open(username)');
  assert.ok(openAt > 0, 'navigateToProfile opens the Profile module');
  assert.ok(openAt < nav.indexOf('PlatformUI.transition('),
    'the requests are in flight (or the cache painted) before the transition captures');
  assert.ok(nav.indexOf('App._inProfile = true') < nav.indexOf('PlatformUI.transition('),
    'set before the transition, so a same-tick second route run hits the mounted guard');
});

test('the signed-out render offers a sign-in link, not the connection error', () => {
  const branch = profileViewTsx.slice(
    profileViewTsx.indexOf("view.kind === 'signedOut'"),
    profileViewTsx.indexOf("view.kind === 'error'")
  );
  assert.match(branch, /\{t\('profile:signedOut\.text'\)\}/);
  assert.match(message('profile:signedOut.text'), /Sign in to see your profile/);
  assert.match(branch, /#login/, 'links to the in-SPA login route');
  // A REAL failure draws the shared error block (#7284), whose title says
  // what could not load.
  assert.match(profileViewTsx, /<AppsLoadError[\s\S]*?title=\{t\('profile:screen\.loadFailedTitle'\)\}/);
  assert.match(message('profile:screen.loadFailedTitle'), /Couldn't load your profile/);
});

test('the signed-out branch is checked before the generic error branch', () => {
  // Twice over: in buildProfileView, which decides the kind, and in the
  // component, which renders it. Either order flipping puts the
  // connection-error copy in front of a visitor who is merely logged out.
  const build = profileStoreJs.slice(profileStoreJs.indexOf('export function buildProfileView'));
  assert.ok(build.indexOf('d.signedOut') < build.indexOf('d.error'),
    'otherwise a signed-out visitor still sees the connection-error copy');
  assert.ok(profileViewTsx.indexOf("view.kind === 'signedOut'")
    < profileViewTsx.indexOf("view.kind === 'error'"));
});

// ─── The editable profile (issue #982) ──────────────────────────────────
//
// The screen grew an identity card and an edit sheet, and its completed
// list stopped being the organiser's flag. These pin the parts a later
// refactor could quietly undo.

test('the identity card renders picture, name and the way in to editing', () => {
  const fn = profileViewTsx.slice(
    profileViewTsx.indexOf('function IdentityCard('),
    profileViewTsx.indexOf('function StatCards(')
  );
  assert.ok(fn.length, 'IdentityCard must exist');
  assert.match(fn, /<PersonAvatar name=\{null\} src=\{identity\.avatarUrl\}/, 'the picture: the one round person picture');
  assert.match(fn, /profile-edit-btn/);
  assert.match(fn, /Profile\.showEditSheet\(\)/);
  assert.match(fn, /identity\.username && identity\.username !== identity\.name \? <div className="profile-id-handle">/, 'the handle under the name, when it is not the name');
  // #7135: the two-person drawing is no longer a stand-in picture. A person
  // with no photo has a generated picture of their own, sent as avatarUrl;
  // for an unknown account the picture is given no name (`name={null}`), so
  // PersonAvatar draws its empty neutral circle and no first letter.
  assert.doesNotMatch(fn, /\/brand\/groups\/avatar-/, 'the brand pair is retired as the fallback');
  assert.doesNotMatch(fn, /IdentityAvatar/, 'the card\'s own picture component is gone');
  assert.match(fn, /<PersonAvatar name=\{null\}[^>]*className="profile-id-avatar"/,
    'an unknown account still holds the round frame, empty');
  // The builder-profile chip left the card: the viewer's proposed PRs are
  // Your changes now (UI overhaul; they were "See all" over Your
  // contributions, which went with it).
  const identity = profileStoreJs.slice(profileStoreJs.indexOf('export function identityView'),
    profileStoreJs.indexOf('export function statsView'));
  assert.doesNotMatch(identity, /Your builder profile/);
  assert.doesNotMatch(profileStoreJs, /export function contributionsView/);
});

test('the bio is a text node, never innerHTML', () => {
  // It is deliberately plain text, not markdown — nothing renders it
  // through marked/DOMPurify, so it must never reach innerHTML.
  // dangerouslySetInnerHTML is the React spelling of the same mistake.
  for (const [name, src] of [
    ['profile.js', profileJs],
    ['profile-store.js', profileStoreJs],
    ['profile-view.tsx', profileViewTsx],
    ['profile-edit-sheet.tsx', profileSheetTsx],
    ['public-profile-card.tsx', profilePublicTsx],
  ]) {
    const code = src.replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /innerHTML/, `${name} must render text as text`);
  }
  const inlineEdit = read('frontend/src/features/profile/identity-inline-edit.tsx');
  assert.doesNotMatch(inlineEdit.replace(/^\s*\/\/.*$/gm, ''), /innerHTML/, 'identity-inline-edit.tsx must render text as text');
  assert.match(inlineEdit, /<p className="profile-id-bio [^"]*whitespace-pre-line[^"]*">/, 'newlines in a bio still render');
});

test('outbound handle links are scheme-guarded and rel-protected', () => {
  const fn = profileStoreJs.slice(
    profileStoreJs.indexOf('export function verifiedSocialLinksView'),
    profileStoreJs.indexOf('export function identityView')
  );
  assert.match(fn, /safeHref\(href\)/,
    'escaping alone would not stop a javascript: href');
  assert.match(fn, /encodeURIComponent\(links\.github\)/);
  assert.match(profileStoreJs, /\^https\?:\\\/\\\//, 'safeHref pins http(s) only');
  // Only proof-backed provider chips are external; the in-app builder link is
  // not, which is why the flag rides on the chip.
  assert.match(fn, /external: true/);
  assert.match(profileViewTsx, /rel: 'noopener noreferrer'/);
  assert.match(profilePublicTsx, /target="_blank"/);
  assert.match(profilePublicTsx, /rel="noopener noreferrer"/);
  assert.match(fn, /t\('profile:social\.github', \{ handle: links\.github \}\)/);
  assert.match(fn, /t\('profile:social\.x', \{ handle: links\.x \}\)/);
  assert.equal(message('profile:social.github', { handle: 'evan' }), 'Verified GitHub · evan');
  assert.equal(message('profile:social.x', { handle: 'evan' }), 'Verified X · @evan');
});

test('social accounts in Edit profile are proof status, not free-text claims', () => {
  assert.match(profileSheetTsx, /<Group title=\{t\('profile:edit\.social\.group'\)\}>/);
  assert.equal(message('profile:edit.social.group'), 'Verified social accounts');
  assert.match(profileSheetTsx, /id="profile-edit-github"/);
  assert.match(profileSheetTsx, /id="profile-edit-x"/);
  assert.match(profileSheetTsx, /#settings\/linked-accounts/);
  assert.doesNotMatch(profileSheetTsx, /setGithub|setX/);
  const save = profileJs.slice(profileJs.indexOf('async _save('));
  assert.doesNotMatch(save.slice(0, 2500), /github|\bx\b/,
    'the profile PATCH cannot write a social-account claim');
});

test('the username is shown read-only, with somewhere to go', () => {
  assert.match(profileSheetTsx, /id="profile-edit-username"/);
  assert.match(profileSheetTsx, /\breadOnly\b/);
  assert.match(profileSheetTsx, /\bdisabled\b/);
  // The field is still read-only HERE, and still explains itself — a
  // greyed-out field with no explanation reads as a bug. What changed with
  // username changes is that the explanation is a ROUTE rather than a refusal: the
  // rename exists, it just needs the current password, so it lives in
  // Settings next to Change password.
  assert.match(profileSheetTsx, /#settings\/username/,
    'the footnote must point at the screen that can actually do it');
  assert.doesNotMatch(profileSheetTsx, /can’t be changed/,
    'the handle CAN be changed since username changes — this copy would be a lie');
  // Nothing may ever PATCH it: the rename is its own credential-gated
  // endpoint (POST /api/me/username), never a profile field write.
  const save = profileJs.slice(profileJs.indexOf('async _save('));
  assert.doesNotMatch(save.slice(0, 2500), /username:/);
});

// This file's header comments discuss the retired `kind: 'sheet'` and the kit's
// class vocabulary on purpose — that is where the reasoning lives — so the
// #1285 assertions below read the CODE, with both comment forms stripped.
const sheetCode = profileSheetTsx
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');
// The Sheet that presents it (the lift, its home, the flagged root).
const SHEET_LIB = fs.readFileSync(path.join(__dirname, '..', 'frontend/src/lib/sheet.ts'), 'utf8');

test('the edit card degrades when the native modal kit is absent', () => {
  // The lift goes through the Sheet (lib/sheet.ts, over lib/kit-surface.ts),
  // which presents nothing when the kit is missing or refuses — the same
  // `|| null` shape Settings.showTermsSheet handles. The editor must still be
  // reachable, so the card simply stays where React rendered it: inside
  // #profile-root.
  assert.match(sheetCode, /useSheet\(\{/);
  // `kind: 'sheet'` until #1285, and the swap is the fix, not a preference.
  // `.platform-sheet-adopted` pins `max-height: 70vh` and `.un-sheet` sets
  // `touch-action: none` with no scroller detection, so a form this tall was
  // clipped and the drag that tried to scroll it dismissed it instead.
  // `.un-modal` is a real keyboard-aware scroller. Same move as #915's
  // sheet→panel for the hamburger drawer.
  assert.match(sheetCode, /kind: 'modal'/);
  assert.doesNotMatch(sheetCode, /kind: 'sheet'/);
  // The kit takes the CARD and the flag goes on the ROOT — the dialogs' split,
  // and here it is forced: `.platform-modal-adopted` is `display: none
  // !important`, so it cannot land on the node the kit is showing.
  assert.match(sheetCode, /id="profile-edit-root" ref=\{rootRef\}/);
  assert.match(SHEET_LIB, /adoptedOn: rootRef\.current \|\| undefined/);
  assert.match(SHEET_LIB, /home: 'placeholder'/,
    'its home is #profile-root — that IS the no-kit presentation');
  assert.match(profileViewTsx, /<ProfileEditSheet/,
    'rendered inside #profile-root, above the identity card');
});

test('both kit-written nodes render a CONSTANT className (#1285)', () => {
  // `adoptKitSurface` writes `platform-modal-adopted` to the root and
  // `platform-modal-card` to the card, through classList. React writes the
  // whole attribute whenever the prop changes, so a computed string on either
  // node drops the kit's class mid-presentation. That is also why the five
  // `useClassToggle(panelRef, …)` calls that used to draw the no-kit chrome are
  // gone: the chrome is now a constant on the root, which the kit hides for
  // free while it owns the card.
  assert.match(sheetCode, /const ROOT_CLASS = '[^']*'/);
  assert.match(sheetCode, /const CARD_CLASS = '[^']*'/);
  assert.match(sheetCode, /id="profile-edit-root" ref=\{rootRef\} className=\{ROOT_CLASS\}/);
  assert.match(sheetCode, /id="profile-edit-sheet" ref=\{panelRef\} className=\{CARD_CLASS\}/);
  assert.doesNotMatch(sheetCode, /useClassToggle/,
    'the no-kit chrome is a constant on the root now, not a runtime toggle');
});

test('the edit card is a column, and says so in its own class string (#1285)', () => {
  // THE bug in #1285. `app.css`'s `.platform-sheet-adopted` wrote
  // `display: flex !important` with no `flex-direction`, so this card — whose
  // whole class string was `px-4 pb-5` — laid its dozen children out in a ROW:
  // heading, photo group, every field and both buttons side by side, with
  // Cancel off-screen. The other adopted surfaces survived because each spells
  // `flex flex-col` itself (ANCHORED_PANEL_CLASS does), which the `!important`
  // on `display` alone cannot undo. This card now spells it too, so its layout
  // no longer depends on what an adopted class happens to set.
  const card = sheetCode.match(/const CARD_CLASS = '([^']*)'/);
  assert.ok(card, 'CARD_CLASS is a single-quoted literal');
  const tokens = card[1].split(/\s+/);
  assert.ok(tokens.includes('flex'), 'the card declares flex');
  assert.ok(tokens.includes('flex-col'), 'and the direction — that is the fix');
});

test('the form body is the kit inset-grouped list, by the kit rules (#1285)', () => {
  // `.un-group` / `.un-group-header` / `.un-group-row` come from native.css,
  // the same vocabulary features/settings/sections/alerts.tsx reaches into. The
  // heading-and-card pair is emitted once, by the local <Group>, so the section
  // count is its call sites.
  const group = sheetCode.slice(sheetCode.indexOf('function Group('));
  assert.match(group, /className="un-group-header"/);
  assert.match(group, /className="un-group"/);
  const sections = sheetCode.match(/<Group title=\{t\('profile:edit\.[a-z]+\.group'\)\}>/g) || [];
  assert.ok(sections.length >= 4,
    `four labelled sections at least, saw ${sections.length}`);

  // Every class string that names a row also names px-4: the hairline
  // pseudo-element is drawn at `left: 16px` and `.un-group-header`'s own
  // padding is `0 16px 7px`, so a row without it puts its content off that
  // line.
  const rows = sheetCode.match(/'[^']*un-group-row[^']*'/g) || [];
  assert.ok(rows.length >= 3, `saw ${rows.length} row class strings`);
  for (const decl of rows) {
    assert.match(decl, /\bpx-4\b/, `a row must line up with the hairline: ${decl}`);
  }

  // No Tailwind fill on a `.un-group` element. `tailwind.css` loads AFTER
  // `native.css`, so a `bg-*` utility beats `var(--un-group-bg)` — the token
  // that makes the card read as raised against the modal's `--un-sheet-bg`,
  // and the only one that tracks the platform's dark mode. Tokenised, so a
  // row's own `focus-within:bg-*` (token `un-group-row`) is not caught.
  for (const decl of sheetCode.match(/'[^']*'|"[^"]*"/g) || []) {
    const tokens = decl.slice(1, -1).split(/\s+/);
    if (!tokens.includes('un-group')) continue;
    for (const t of tokens) {
      assert.doesNotMatch(t, /^(dark:)?bg-/,
        `--un-group-bg draws the card, not ${t}`);
    }
  }
});

test('the group rows get their field box from the primitive (#1285)', () => {
  // The row IS the box, so the field contributes no fill, no border and no
  // horizontal padding — routed through inputVariants rather than hand-written,
  // per tests/shell-primitive-adoption.test.js.
  const input = read('frontend/@/components/ui/input.tsx');
  assert.match(input, /groupRow:\n\s*'[^']*'/,
    'a complete literal — Tailwind extracts class names with a regex');
  const box = input.match(/groupRow:\s*\n?\s*'([^']*)'/);
  const tokens = box[1].split(/\s+/);
  for (const required of ['bg-transparent', 'border-0', 'px-0']) {
    assert.ok(tokens.includes(required), `groupRow must clear ${required}`);
  }
  assert.match(sheetCode, /box="groupRow"/);
  // `.un-group` is `overflow: hidden`, which clips an outward focus ring, so
  // every row field drops it and the row tints instead.
  const rings = sheetCode.match(/box="groupRow"\s*\n\s*ring=\{false\}/g) || [];
  const boxes = sheetCode.match(/box="groupRow"/g) || [];
  assert.equal(rings.length, boxes.length,
    'a clipped ring is no focus cue — focus-within tints the row');
  assert.match(sheetCode, /focus-within:bg-violet-50/);
});

test('the hidden file input sits OUTSIDE the group (#1285)', () => {
  // `.un-group-row + .un-group-row::after` is an ADJACENT-sibling selector, so
  // a non-row child between two rows silently drops the hairline between them.
  // #profile-edit-file is a real child wherever it sits.
  const group = sheetCode.slice(
    sheetCode.indexOf('id="profile-edit-file"'),
    sheetCode.indexOf('id="profile-edit-choose"'),
  );
  assert.equal(message('profile:edit.photo.group'), 'Photo');
  assert.match(group, /<Group title=\{t\('profile:edit\.photo\.group'\)\}>/,
    'the file input is declared before the group it feeds, not inside it');
});

test('the photo is downscaled client-side before upload', () => {
  const fn = profileJs.slice(
    profileJs.indexOf('async _prepareAvatar('),
    profileJs.indexOf('async _decodeImage(')
  );
  assert.ok(fn.length, '_prepareAvatar must exist');
  // The server ships no image decoder, so this is load-bearing, not polish.
  assert.match(fn, /toBlob/);
  assert.match(fn, /AVATAR_MAX_PX/);
  assert.match(fn, /AVATAR_MAX_BYTES/);
  assert.match(fn, /while \(blob && blob\.size > Profile\.AVATAR_MAX_BYTES/,
    'one re-encode is not enough — shrink until it fits');
  // A square, so a portrait photo is not squashed into the circle. Since
  // #3525 it is the square the viewer positioned, re-fitted to the bitmap
  // decoded here (`sourceRect`) rather than trusted; without one it is still
  // the centred square every photo used to get, which is also where the
  // positioning step opens. tests/avatar-crop.test.js executes both.
  assert.match(fn, /async _prepareAvatar\(file, crop = null\)/);
  assert.match(fn, /sourceRect\(crop, bitmap\.width, bitmap\.height\)/);
  assert.match(fn, /bitmap\.width - side/);
  assert.match(fn, /bitmap\.height - side/);
  assert.match(fn, /ctx\.drawImage\(bitmap, rect\.x, rect\.y, rect\.size, rect\.size, 0, 0, target, target\)/);
});

test('object URLs for a staged photo are revoked', () => {
  assert.match(profileJs, /URL\.revokeObjectURL/);
  const fn = profileJs.slice(profileJs.indexOf('_clearPendingAvatar() {'));
  assert.match(fn.slice(0, 400), /revokeObjectURL\(Profile\._pendingAvatarUrl\)/);
});

test('nothing is written until Save, and the avatar goes first', () => {
  const fn = profileJs.slice(
    profileJs.indexOf('async _save('),
    profileJs.indexOf('async _errText(')
  );
  const avatarAt = fn.indexOf("'/api/me/avatar'");
  const patchAt = fn.indexOf("'/api/me/profile'");
  assert.ok(avatarAt > 0 && patchAt > avatarAt,
    'the byte upload is the one that can fail — do it before the text write');
  assert.match(fn, /method: 'PATCH'/);
  assert.match(fn, /application\/octet-stream/);
  // And the post-write truth is re-read, not guessed at locally.
  assert.match(fn, /Profile\._refreshUser\(\)/);
});

test('field-level server errors keep the sheet open', () => {
  const fn = profileJs.slice(profileJs.indexOf('async _save('));
  assert.match(fn, /body\.details/);
  assert.match(fn, /if \(pinned\) return \{ fieldErrors \};/,
    'losing the user’s other edits to one bad handle would be its own bug');
  // The sheet pins them per field and stays mounted — _dismissSheet is only
  // reached on the success path.
  assert.match(profileSheetTsx, /setFieldErrors\(result\.fieldErrors\)/);
  assert.match(profileSheetTsx, /if \(result\.ok\) return;/);
});

test('Me counts the viewer’s OWN completions, and its changes link out', () => {
  assert.doesNotMatch(profileJs, /challenges\.filter\(\(c\) => c\.completed\)/,
    'c.completed is an ORGANISER flag — that filter showed 28 of production’s '
    + '34 live challenges to every signed-in person as their own completions');
  // The prototype's Me counts completions on a stat card (from
  // GET /api/me/summary, the same per-user done rule) instead of listing
  // them; the list is the Challenges tab, where each one is a card.
  assert.match(profileJs, /\/api\/me\/summary/);
  const stats = profileStoreJs.slice(profileStoreJs.indexOf('export function statsView'),
    profileStoreJs.indexOf('export function moreRowsView'));
  assert.match(stats, /summary\.challenges && summary\.challenges\.done/);
  // Your changes (UI overhaul; the merged ones were "Your contributions" on
  // Me) is the Homeroom bot tab's History now (5 Nov 2026), whose every row
  // opens its page; Me's row opens it on changes.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'frontend/src/features/profile/account-panel.tsx'), 'utf8'),
    /id="profile-row-proposals"\s+href="#workshop\/history\?kind=change"/);
});

test('the stale "organiser flag" comments are gone', () => {
  // A comment describing behaviour the code no longer has is worse than no
  // comment: the next reader trusts it.
  const header = profileJs.slice(0, profileJs.indexOf('const Profile = {'));
  assert.match(header, /ORGANISER flag/,
    'the header must explain what the list means now, and what it used to mean');
  assert.doesNotMatch(header, /completed challenges from the in-process/,
    'the old header described the /challenges-api grid read that is gone');
});

test('?shot=profile-edit opens the sheet for the screenshot capture', () => {
  const fn = profileJs.slice(
    profileJs.indexOf('_maybeOpenShot() {'),
    profileJs.indexOf('async _prepareAvatar(')
  );
  assert.match(fn, /shot !== 'profile-edit'/);
  assert.match(fn, /Profile\._shotFired = true/, 'one-shot, so a refresh does not reopen it');
  // Pure UI state with no writes — an env gate would starve the "before"
  // side of the capture forever.
  assert.doesNotMatch(fn, /staging/i);
  // Declared checks used to be a CAPPED resource — the reader kept only the
  // first MAX_TESTS entries, so an entry's POSITION decided whether it ever
  // ran and each new one evicted an older. #1019 removed that cap: every
  // declared check runs, and the only bound left is MAX_DECLARED_TESTS.
  //
  // The surviving invariant is that the reader actually KEEPS these entries
  // (it still drops malformed ones) and that the manifest hasn't grown past
  // the ceiling and started shedding its tail again.
  const appManifest = require('../src/services/app-manifest');
  const meta = appManifest.readTestsWithMeta(
    JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dapp.json'), 'utf8'))
  );
  assert.equal(meta.ceilingDropped, 0,
    `dapp.json declares more than ${appManifest.MAX_DECLARED_TESTS} valid checks — `
    + 'checks past the ceiling never run');
  const live = meta.tests;
  assert.ok(live.some((t) => String(t.path).includes('shot=profile-edit')),
    'a state link that stops rendering must fail checks, not regress silently');
  const mine = live.filter((t) => t.name.includes('#982'));
  assert.equal(mine.length, 2, 'two slots, deliberately — see above');
  const verifiedSocials = mine.find((t) => t.name.includes('#1939'));
  assert.ok(verifiedSocials, 'the edit-profile check must cover proof-backed social accounts');
  assert.match(verifiedSocials.expectSelector, /#profile-edit-github:not\(:has\(input\)\)/);
  assert.match(verifiedSocials.expectSelector, /#profile-edit-x:not\(:has\(input\)\)/);
  assert.match(verifiedSocials.expectSelector, /a\[href='#settings\/linked-accounts'\]/);
  assert.equal(verifiedSocials.expectText, 'Connect or change social accounts');
});

test('the profile checks assert on the changed screen, not on "/"', () => {
  const appManifest = require('../src/services/app-manifest');
  const live = appManifest.read(path.join(__dirname, '..')).tests;
  const mine = live.filter((t) => t.name.includes('#982'));
  for (const t of mine) {
    assert.match(t.path, /#profile$/,
      'the self-app is hash-routed — a bare pathname boots the home feed');
    assert.ok(t.expectSelector, `${t.name} must assert on a real element`);
  }
  // The screen check proves the card and what now follows it in one slot:
  // the identity card with its Edit button, then the prototype's three stat
  // cards (the selector), and the card's own words (the text, which only the
  // card renders). It rides ?demo=1 so a staging clone's empty
  // chat_sessions still draws the lower half of the screen.
  const screen = mine.find((t) => t.path === '/?demo=1#profile');
  assert.ok(screen, 'the Me screen check is one of the two');
  assert.match(screen.expectSelector, /#profile-identity-card:has\(#profile-edit-btn\) \+ #profile-stats/);
  assert.equal(screen.expectText, 'Edit profile');
});

test('spending profile slots did not evict a still-needed check', () => {
  // The home-panels widget suite requires its own zero-state entry to stay
  // inside the cap. Prepending here is what could push it out, so assert it
  // from this side too rather than only discovering it in that file.
  const appManifest = require('../src/services/app-manifest');
  const live = appManifest.read(path.join(__dirname, '..')).tests;
  assert.ok(live.some((t) => t.path === '/?demo=1&challenges=none'),
    'the #947 challenges-widget zero-state check must still run');
});

test('the fallback circle picks a letter, not whatever character is first', () => {
  // A display name is free text: "[Staging demo] admin" or "…hello" would
  // otherwise put a bracket or an ellipsis in the circle.
  const fn = profileStoreJs.slice(
    profileStoreJs.indexOf('export function initialOf('),
    profileStoreJs.indexOf('export function avatarUrlOf(')
  );
  assert.match(fn, /\[\\p\{L\}\\p\{N\}\]/u,
    'match the first letter-or-digit');
  assert.match(fn, /u\.displayName, u\.username/, 'display name first, then the handle');
  assert.match(fn, /return '\?'/, 'and a last resort that is never blank');
});

test('the profile no longer fetches the season challenge list via the old route', () => {
  // #981: this screen stops paying for the season-wide grid it used to
  // filter client-side. /challenges-api/me/* and /challenges-api/seasons
  // must survive; the retired /challenges-api/challenges read must not.
  const body = profileJs.slice(profileJs.indexOf('const Profile'));
  assert.doesNotMatch(body, /\/challenges-api\/challenges/,
    'the old season-grid fetch must not come back');
  // #2777: nor does it fetch /challenges-api/seasons any more. That was a
  // whole first round — every season's events and challenges — spent to read
  // one id; the /me/* reads now name the season as `active` and the server
  // resolves it.
  assert.doesNotMatch(body, /fetchJson\('\/challenges-api\/seasons/,
    'no seasons round before the real requests');
  assert.match(profileJs, /\/challenges-api\/me\/ranking\?season_id=active/);
  // The breakdown left with the points it breaks down, and since the Semi
  // design (2026-10-16) nothing draws points by event at all: the Challenges
  // tab's standing card (features/leaderboard/my-standing.js) reads only the
  // ranking.
  assert.doesNotMatch(body, /\/challenges-api\/me\/breakdown/, 'Me draws no breakdown any more');
  const standing = fs.readFileSync(
    path.join(__dirname, '..', 'frontend/src/features/leaderboard/my-standing.js'), 'utf8');
  assert.doesNotMatch(standing, /\/challenges-api\/me\/breakdown/, 'nor does the standing card');
  assert.match(standing, /\/challenges-api\/me\/ranking\?season_id=active/);
});


test('inline profile save leaves a staged photo and its sheet alone', async () => {
  const saved = { window: globalThis.window, App: globalThis.App, fetch: globalThis.fetch };
  const calls = [];
  const app = { user: { username: 'webuser', displayName: 'Before' } };
  globalThis.window = { App: app, addEventListener() {}, removeEventListener() {} };
  globalThis.App = app;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ user: { username: 'webuser', displayName: 'After' } }) };
  };
  try {
    const Profile = loadProfileModule();
    Profile._pendingAvatar = 'remove';
    let dismissed = false;
    Profile._dismissSheet = () => { dismissed = true; };
    Profile._render = () => {};
    const result = await Profile._save({ displayName: 'After', bio: 'Building together', detailsOnly: true });
    assert.equal(result.ok, true);
    assert.deepEqual(calls.map((call) => call.url), ['/api/me/profile', '/api/auth/me']);
    assert.deepEqual(JSON.parse(calls[0].options.body), { displayName: 'After', bio: 'Building together' });
    assert.equal(app.user.displayName, 'After');
    assert.equal(Profile._pendingAvatar, 'remove');
    assert.equal(dismissed, false);
  } finally {
    globalThis.window = saved.window;
    globalThis.App = saved.App;
    globalThis.fetch = saved.fetch;
  }
});
