// The notification ask (21 Oct 2026): asked at the moment it means
// something, on every platform.
//
//   1. decideNotifyAsk (frontend/src/features/notify-ask/decide.ts), the
//      pure rule: once per moment per surface, two Not nows stop a surface,
//      an OS answer is never asked again, and the web offers the app only
//      when there is one to get and no phone of theirs takes the push.
//   2. The account's record: services/notification-asks.js and its routes.
//   3. /get-app, where the computer's code to scan sends a phone.
//   4. The card renders nothing until its effect has read the answers, so
//      nothing of it is in the prerendered shell.
//      On a hub it is drawn with the page or left out of it (4b).
//   5. Members are told when a project they joined while it was made opens
//      (services/project-opened.js), and the email that stands in for a
//      push: project_opened. The vote digest is not emailed (#5794).
//
// Run with: node --test tests/notify-ask.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { hookRunner } = require('./lib/hook-runner');

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const { decideNotifyAsk, EMAILED_MOMENTS, NOT_NOW_LIMIT } = loadTsx('frontend/src/features/notify-ask/decide.ts');

const STATE = (asks = [], extra = {}) => ({ asks, phone: false, email: true, ...extra });

// ── 1. The rule ────────────────────────────────────────────────────────

test('in the app: asked while the permission is undecided and the build can ask', () => {
  const app = (over = {}) => decideNotifyAsk({
    moment: 'invite_sent', state: STATE(), native: true, permission: 'undetermined', canRequest: true, ...over,
  }).show;
  assert.equal(app(), 'app');
  assert.equal(app({ permission: 'undetermined' }), 'app', 'never decided: ask');
  assert.equal(app({ permission: null }), null, 'an unreadable permission is unknown: no ask');
  assert.equal(app({ permission: 'granted' }), null, 'nothing to ask');
  assert.equal(app({ permission: 'denied' }), null, 'the OS shows no prompt: never asked again');
  assert.equal(app({ canRequest: false }), null, 'a build that cannot ask');
  assert.equal(app({ state: null }), null, 'answers unread: nothing is asked');
});

test('each moment once per surface, and two Not nows stop the surface', () => {
  const ask = (asks, moment = 'reply', native = true) => decideNotifyAsk({
    moment, state: STATE(asks), native, permission: 'undetermined', canRequest: true, appToGet: true,
  }).show;
  assert.equal(ask([{ surface: 'app', moment: 'reply', answer: 'not_now' }]), null, 'asked at this moment already');
  assert.equal(ask([{ surface: 'web', moment: 'reply', answer: 'not_now' }]), 'app',
    'a web answer does not use up the app\'s: once they have the app it asks in context');
  const twice = [
    { surface: 'app', moment: 'invite_sent', answer: 'not_now' },
    { surface: 'app', moment: 'suggestion', answer: 'not_now' },
  ];
  assert.equal(NOT_NOW_LIMIT, 2);
  assert.equal(ask(twice), null, 'two Not nows: the app stops asking');
  assert.equal(ask(twice.slice(0, 1)), 'app', 'one is not enough to stop');
});

test('on the web: get the app, only when there is one and no phone takes the push', () => {
  const web = (over = {}) => decideNotifyAsk({
    moment: 'invite_sent', state: STATE(), native: false, appToGet: true, ...over,
  });
  assert.deepEqual(web(), { show: 'web', email: true });
  assert.equal(web({ state: STATE([], { phone: true }) }).show, null, 'their phone takes the push already');
  assert.equal(web({ appToGet: false }).show, null, 'no store link: nothing to offer');
  assert.equal(web({ state: STATE([{ surface: 'web', moment: 'community', answer: 'yes' }]) }).show, null,
    'they were given the app already');
  assert.deepEqual(web({ state: STATE([], { email: false }) }), { show: 'web', email: false },
    'no confirmed address (or emails off): no "we\'ll email you"');
  assert.deepEqual(web({ moment: 'reply' }), { show: 'web', email: false },
    'a reply is not emailed, so the web ask does not say it is');
  assert.deepEqual(web({ moment: 'community' }), { show: 'web', email: false },
    'the vote reminder is not emailed any more (#5794)');
  assert.deepEqual(web({ moment: 'invite_sent' }), { show: 'web', email: true },
    'invite news still is');
});

test('"we\'ll email you" only where activity-mail really sends', () => {
  assert.deepEqual([...EMAILED_MOMENTS].sort(),
    ['app_building', 'invite_sent', 'project_opens', 'suggestion']);
  const mail = require('../src/services/activity-mail');
  // app_building and suggestion are build_ready, invite_sent invite_activity,
  // project_opens the opening. The votes owed (community) are not emailed
  // any more (#5794). An app slot grant has no ask moment: it is sent
  // whatever the phone can take (#7043).
  assert.deepEqual([...mail.KINDS].sort(),
    ['app_slots_granted', 'build_ready', 'invite_activity', 'project_opened']);
});

// ── 2. The account's record ────────────────────────────────────────────

test('validateAsk takes a known surface, moment and answer, and nothing else', () => {
  const asks = require('../src/services/notification-asks');
  assert.deepEqual(asks.validateAsk({ surface: 'app', moment: 'invite_sent', answer: 'yes', extra: 1 }).value,
    { surface: 'app', moment: 'invite_sent', answer: 'yes' });
  const bad = asks.validateAsk({ surface: 'tv', moment: 'whenever', answer: 'maybe' });
  assert.equal(bad.value, null);
  assert.deepEqual(Object.keys(bad.details).sort(), ['answer', 'moment', 'surface']);
  assert.equal(asks.validateAsk(null).value, null);
  assert.equal(asks.validateAsk([]).value, null);
});

test('the moments are one list: service, schema and client', () => {
  const asks = require('../src/services/notification-asks');
  const schema = read('src', 'db', 'schema.sql');
  const block = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS notification_asks'));
  for (const moment of asks.MOMENTS) {
    assert.match(block, new RegExp(`'${moment}'`), `${moment} is in the table's check`);
  }
  assert.match(block, /COMMENT ON TABLE notification_asks IS 'staging:private'/);
  const decide = read('frontend', 'src', 'features', 'notify-ask', 'decide.ts');
  for (const moment of asks.MOMENTS) assert.match(decide, new RegExp(`'${moment}'`), `${moment} is a NotifyMoment`);
});

test('readAsks: the answers, whether a phone takes the push, and whether email stands in', async () => {
  const asks = require('../src/services/notification-asks');
  const seen = [];
  const pool = {
    async query(sql, params) {
      seen.push(sql);
      if (/FROM notification_asks/.test(sql)) {
        return { rows: [{ surface: 'web', moment: 'reply', answer: 'not_now' }] };
      }
      if (/FROM mobile_push_registrations/.test(sql)) return { rows: [] };
      if (/FROM users/.test(sql)) return { rows: [{ email: true }] };
      throw new Error('unexpected ' + sql + params);
    },
  };
  assert.deepEqual(await asks.readAsks(pool, 7), {
    asks: [{ surface: 'web', moment: 'reply', answer: 'not_now' }], phone: false, email: true,
  });
  const recorded = [];
  pool.query = async (sql, params) => {
    if (/INSERT INTO notification_asks/.test(sql)) { recorded.push(params); return { rows: [] }; }
    if (/FROM notification_asks/.test(sql)) return { rows: [] };
    if (/FROM mobile_push_registrations/.test(sql)) return { rows: [{ '?column?': 1 }] };
    return { rows: [{ email: false }] };
  };
  const after = await asks.recordAsk(pool, 7, { surface: 'app', moment: 'community', answer: 'yes' });
  assert.deepEqual(recorded, [[7, 'app', 'community', 'yes']]);
  assert.equal(after.phone, true);
});

test('the routes are signed-in only and validate before they write', () => {
  const src = read('src', 'routes', 'notifications.js');
  assert.match(src, /router\.get\('\/api\/me\/notification-asks'/);
  assert.match(src, /router\.post\('\/api\/me\/notification-asks'/);
  const post = src.slice(src.indexOf("router.post('/api/me/notification-asks'"));
  assert.ok(post.indexOf("status(401)") < post.indexOf('validateAsk'), 'signed in first');
  assert.ok(post.indexOf('sameOriginBrowserOnly') < post.indexOf('validateAsk'), 'a same-site browser write');
  assert.ok(post.indexOf('validateAsk') < post.indexOf('recordAsk'), 'validated before it writes');
});

// ── 3. /get-app ────────────────────────────────────────────────────────

test('/get-app sends a phone to its own store, and never to a script', () => {
  const { getAppTarget } = require('../src/routes/public-api');
  const urls = { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' };
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const pixel = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
  assert.equal(getAppTarget(urls, iphone), urls.ios);
  assert.equal(getAppTarget(urls, pixel), urls.android);
  assert.equal(getAppTarget(urls, 'Mozilla/5.0 (Macintosh)'), '/', 'two stores and no phone named: home');
  assert.equal(getAppTarget({ ios: urls.ios, android: null }, 'Mozilla/5.0 (Macintosh)'), urls.ios,
    'an iPad asking as a Mac: the only store');
  assert.equal(getAppTarget({ ios: null, android: null }, pixel), '/');
  assert.equal(getAppTarget({ ios: 'javascript:alert(1)', android: null }, iphone), '/',
    'an admin\'s free text is never a script');
  const sw = read('public', 'sw.js');
  assert.match(sw, /'\/get-app',/, 'the worker never answers it with the cached shell');
});

// ── 4. The card ─────────────────────────────────────────────────────────

test('the card renders nothing until its effect has read the answers', () => {
  const { NotifyAsk } = loadTsx('frontend/src/features/notify-ask/notify-ask.tsx');
  for (const moment of ['app_building', 'invite_sent', 'suggestion', 'reply', 'community', 'project_opens']) {
    assert.equal(renderToHtml(createElement(NotifyAsk, { moment, project: 'Run Club' })), '', moment);
  }
  const { SuggestionAsk } = loadTsx('frontend/src/features/notify-ask/suggestion-ask.tsx');
  assert.equal(renderToHtml(createElement(SuggestionAsk, {})), '', 'closed until the controller opens it');
});

test('each moment has its words, in the app and on the web', () => {
  const { appCopy } = loadTsx('frontend/src/features/notify-ask/notify-ask.tsx');
  const catalog = JSON.parse(read('frontend', 'locales', 'en', 'notifications.json'));
  const has = (id) => assert.ok(catalog[id.replace(/^notifications:/, '')], `${id} is in the catalog`);
  for (const moment of ['invite_sent', 'suggestion', 'reply', 'project_opens']) {
    const copy = appCopy(moment, false);
    has(copy.title); has(copy.body);
  }
  has(appCopy('community', true).body);
  has(appCopy('community', false).body);
  assert.notEqual(appCopy('community', true).body, appCopy('community', false).body,
    'a small group is promised its messages; a bigger one is not');
  assert.equal(appCopy('app_building', false), null, 'the made screen\'s modal asks that one in the app');
  const src = read('frontend', 'src', 'features', 'notify-ask', 'notify-ask.tsx');
  for (const moment of ['app_building', 'invite_sent', 'suggestion', 'reply', 'community', 'project_opens']) {
    has(`notifications:ask.web.title.${moment}`);
    assert.match(src, new RegExp(`'notifications:ask\\.web\\.title\\.${moment}'`), `${moment}: a literal id`);
  }
  for (const text of Object.values(catalog).map((e) => e.text)) {
    assert.doesNotMatch(text, /—/, 'no em dash in the copy');
  }
  assert.ok(catalog['ask.unsure'] && catalog['ask.unsure'].description,
    'the line for an answer that could not be read is cataloged, with a description');
});

// A tap's answer is read, not guessed: only a real refusal may say off.
async function askOsOf(chrome, limitMs) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prior = globalThis.window;
  globalThis.window = { NativeChrome: chrome };
  try {
    const { askOs } = loadTsx('frontend/src/features/notify-ask/ask-state.ts');
    return await askOs(limitMs);
  } finally {
    if (had) globalThis.window = prior; else delete globalThis.window;
  }
}

test('askOs keeps the app\'s outcome: granted, denied, no-app, unknown', async () => {
  const says = (answer) => ({ notifyWhenReady: async () => answer });
  assert.deepEqual(await askOsOf(says({ outcome: 'granted' })), { outcome: 'granted', settings: false });
  assert.deepEqual(await askOsOf(says({ outcome: 'unknown' })), { outcome: 'unknown', settings: false });
  assert.deepEqual(await askOsOf(says({ outcome: 'no-app' })), { outcome: 'no-app', settings: false });
  assert.deepEqual(await askOsOf(says({ outcome: 'something-else' })), { outcome: 'unknown', settings: false },
    'an unrecognised outcome is not a refusal');
  assert.equal((await askOsOf({ notifyWhenReady: async () => { throw new Error('down'); } })).outcome, 'unknown',
    'a throw is never off');
  assert.equal((await askOsOf(undefined)).outcome, 'no-app', 'no bridge is not the app, not a refusal');
});

test('a reported refusal is read once more before it is trusted', async () => {
  const refused = (permission, settings = true) => ({
    notifyWhenReady: async () => ({ outcome: 'denied', settings }),
    notifyAskPermission: async () => ({ permission }),
  });
  assert.deepEqual(await askOsOf(refused('denied')), { outcome: 'denied', settings: true },
    'a second refusal keeps the way to the settings page');
  assert.deepEqual(await askOsOf(refused('granted')), { outcome: 'granted', settings: false },
    'a grant that landed after the watch is allowed');
  assert.deepEqual(await askOsOf(refused(null)), { outcome: 'unknown', settings: false },
    'an unreadable re-read is unknown, never off');
  assert.deepEqual(await askOsOf({
    notifyWhenReady: async () => ({ outcome: 'denied', settings: true }),
    notifyAskPermission: async () => { throw new Error('down'); },
  }), { outcome: 'unknown', settings: false }, 'a throwing re-read is unknown, never off');
});

test('an unknown answer is read once more: an already-allowed phone settles on', async () => {
  const read = (reading) => ({
    notifyWhenReady: async () => ({ outcome: 'unknown' }),
    notifyAskPermission: async () => reading,
  });
  assert.deepEqual(await askOsOf(read({ permission: 'granted' })), { outcome: 'granted', settings: false },
    'the phone allows notifications after all: the card can say so');
  assert.deepEqual(await askOsOf(read({ permission: 'denied', canOpenSettings: true })),
    { outcome: 'denied', settings: true }, 'a refusal read again is the off line');
  assert.deepEqual(await askOsOf(read({ permission: null, canOpenSettings: true })),
    { outcome: 'unknown', settings: true }, 'still unreadable: the unsure line, with the way to settings');
  assert.deepEqual(await askOsOf(read({ permission: null, canOpenSettings: false })),
    { outcome: 'unknown', settings: false }, 'nowhere to send them: no button');
});

test('a bridge that never answers still settles', async () => {
  const { ASK_OS_LIMIT_MS } = loadTsx('frontend/src/features/notify-ask/ask-state.ts');
  assert.equal(ASK_OS_LIMIT_MS, 60_000, 'a minute at most, and exported for this test');
  const hung = (reading) => ({
    notifyWhenReady: () => new Promise(() => {}),
    notifyAskPermission: async () => reading,
  });
  assert.deepEqual(await askOsOf(hung({ permission: 'granted' }), 20),
    { outcome: 'granted', settings: false }, 'the bound passes and the re-read answers');
  assert.deepEqual(await askOsOf(hung({ permission: null, canOpenSettings: true }), 20),
    { outcome: 'unknown', settings: true }, 'still unreadable: the card settles rather than waiting forever');
});

test('an unreadable phone leaves planAsk with no ask, not an undetermined one', async () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const priorWindow = globalThis.window;
  const priorFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async json() { return { asks: [], phone: false, email: false }; },
  });
  globalThis.window = {
    usernode: { isNative: true },
    NativeChrome: {
      async notifyAskPermission() { throw new Error('bridge timed out'); },
    },
  };
  try {
    const { planAsk } = loadTsx('frontend/src/features/notify-ask/ask-state.ts');
    const context = await planAsk('invite_sent');
    assert.equal(context.native.permission, null, 'a rejected read is explicitly unknown');
    assert.equal(context.native.canRequest, false);
    assert.equal(context.plan.show, null, 'an unknown answer never draws the card');
  } finally {
    globalThis.fetch = priorFetch;
    if (had) globalThis.window = priorWindow; else delete globalThis.window;
  }
});

test('only a real refusal draws the off line, and every tap settles', () => {
  const src = read('frontend', 'src', 'features', 'notify-ask', 'notify-ask.tsx');
  const ask = src.slice(src.indexOf('const notifyMe ='), src.indexOf('const gotApp'));

  assert.equal((src.match(/setPhase\('off'\)/g) || []).length, 1, 'one off line, in one place');
  assert.match(ask, /answer\.outcome === 'denied'[\s\S]*?setPhase\('off'\)/, 'denied: the off line');
  assert.match(ask, /else \{\s*telemetry\.done\('failure', \{ errorCode: 'unknown' \}\);\s*setSettings\(answer\.settings\);\s*setPhase\('unsure'\);/,
    'unknown: the unsure line, with the settings it can open');
  assert.doesNotMatch(ask, /setPhase\('off'\)[\s\S]*answer\.outcome === 'denied'/,
    'nothing before a real denial says off');
  assert.match(ask, /if \(phase !== 'app'\) return;/, 'a settled card never asks again');
  assert.match(ask, /answer\.outcome !== 'no-app'/, 'every settled tap is recorded, so the moment is done');

  assert.match(src, /'notifications:ask\.unsure'/, 'a literal id');
  assert.match(src, /data-notify-ask-unsure=""/, 'the line has its own node');
  assert.match(src, /aria-busy=\{phase === 'asking'/, 'the card says it is checking');

  const unsure = src.slice(src.indexOf("phase === 'off' || phase === 'unsure'"), src.indexOf('<div className="mt-3'));
  assert.match(unsure, /data-notify-ask-unsure/, 'the unsure ending draws its line');
  assert.match(unsure, /openNotificationSettings/, 'and the way to the phone settings');
  assert.doesNotMatch(unsure, /data-notify-ask-yes/, 'but no Notify me again');

  assert.ok(ask.indexOf('await askOs()') < ask.indexOf("recordAsk('app', moment, 'yes')"),
    'the answer is read before it is recorded');
});

// ── 4b. A card drawn with the page around it ────────────────────────────
//
// On a project's hub the card stands between the banner and everything else.
// It was asked for once the hub was drawn and pushed the rest down half a
// second later (166px on a phone). What decides it is read beside the
// project's record now, and an answer that is late leaves the card out.

const ASK_STATE = 'frontend/src/features/notify-ask/ask-state.ts';
const NO_ANSWERS = { asks: [], phone: false, email: true };
const STORES = { ios: 'https://apps.apple.com/app/id1', android: null };
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

/** ask-state.ts over a made-up window and network. `answer(url, init)` returns a body, or null for a failure. */
async function withAskPage({ answer, win = {} }, run) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prior = {
    window: globalThis.window, fetch: globalThis.fetch, warn: console.warn,
    raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame,
  };
  const calls = [];
  // A frame comes when the test says so (paint): what waits for it then runs.
  let waiting = new Map();
  let frames = 0;
  globalThis.requestAnimationFrame = (fn) => { frames += 1; waiting.set(frames, fn); return frames; };
  globalThis.cancelAnimationFrame = (id) => { waiting.delete(id); };
  const paint = () => { const due = waiting; waiting = new Map(); for (const fn of due.values()) fn(); };
  globalThis.window = { App: { user: { id: 7 } }, ...win };
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', priority: init.priority });
    const body = await answer(url, init);
    return { ok: body !== null, async json() { return body; } };
  };
  console.warn = () => {};
  try {
    await run(loadTsx(ASK_STATE), calls, paint);
  } finally {
    globalThis.fetch = prior.fetch;
    globalThis.requestAnimationFrame = prior.raf;
    globalThis.cancelAnimationFrame = prior.caf;
    console.warn = prior.warn;
    if (had) globalThis.window = prior.window; else delete globalThis.window;
  }
}

const answers = (url) => (url === '/api/public/mobile-app' ? STORES : NO_ANSWERS);

test('what decides the hub\'s card is read ahead: once, at a low priority, and for nobody signed out', async () => {
  await withAskPage({ answer: answers }, async (state, calls) => {
    assert.equal(state.planAskNow('community'), null, 'nothing read yet: nothing to draw from');
    state.primeAsks();
    assert.equal(state.planAskNow('community'), null, 'on their way is not read');
    await settle();
    assert.deepEqual(calls.map((c) => [c.url, c.priority]).sort(),
      [['/api/me/notification-asks', 'low'], ['/api/public/mobile-app', 'low']],
      'two reads, behind the page\'s own when a browser has to choose');
    assert.deepEqual(state.planAskNow('community').plan, { show: 'web', email: false }, 'read: the plan is there at once');
    state.primeAsks();
    await settle();
    assert.equal(calls.length, 2, 'read once per page');
    globalThis.window.App.user = { id: 8 };
    assert.equal(state.planAskNow('community'), null, 'another account is not drawn from the first one\'s answers');
  });
  await withAskPage({ answer: answers, win: { App: { user: null } } }, async (state, calls) => {
    state.primeAsks();
    await settle();
    assert.deepEqual(calls, [], 'signed out there is nothing to read');
  });
});

test('a read that failed draws no card, and is made again next time', async () => {
  let down = true;
  await withAskPage({ answer: (url) => (down ? null : answers(url)) }, async (state) => {
    state.primeAsks();
    await settle();
    assert.equal(state.planAskNow('community'), null);
    down = false;
    state.primeAsks();
    await settle();
    assert.equal(state.planAskNow('community').plan.show, 'web', 'neither failure was kept');
  });
});

test('a Not now holds on this page from the tap, whatever becomes of its request', async () => {
  await withAskPage({ answer: (url, init) => (init.method === 'POST' ? null : answers(url)) }, async (state) => {
    state.primeAsks();
    await settle();
    const said = state.recordAsk('web', 'community', 'not_now');
    assert.equal(state.planAskNow('community').plan.show, null, 'before the server has answered');
    await said;
    assert.equal(state.planAskNow('community').plan.show, null, 'and when it never recorded it');
    assert.equal((await state.planAsk('community')).plan.show, null);
  });
});

test('in the app the phone\'s permission is read ahead, and an old reading is not used', async () => {
  let permission = 'undetermined';
  const win = {
    usernode: { isNative: true },
    NativeChrome: { notifyAskPermission: async () => ({ isNative: true, permission, canRequest: true }) },
  };
  const now = Date.now;
  try {
    await withAskPage({ answer: answers, win }, async (state, calls) => {
      state.primeAsks();
      await settle();
      assert.equal(state.planAskNow('community').plan.show, 'app');
      assert.deepEqual(calls.map((c) => c.url), ['/api/me/notification-asks'], 'no store links in the app');
      const at = now();
      Date.now = () => at + state.PHONE_FRESH_MS + 1000;
      assert.equal(state.planAskNow('community'), null, 'it can have been changed since');
      permission = 'granted';
      state.primeAsks();
      await settle();
      assert.equal(state.planAskNow('community').plan.show, null, 'read again, and allowed: nothing to ask');
    });
  } finally {
    Date.now = now;
  }
});

/** NotifyAsk's own renders and effects, over a given ask-state. */
function askCard(state, props) {
  const runner = hookRunner();
  const { NotifyAsk } = loadTsx('frontend/src/features/notify-ask/notify-ask.tsx', {
    stubs: {
      react: { ...runner.React, useLayoutEffect: runner.React.useEffect },
      './ask-state': state,
      '../../lib/i18n/react': { useMessages: () => (id) => id },
    },
  });
  runner.render(NotifyAsk, props);
  return { drawn: () => !!runner.result, unmount: () => runner.unmount() };
}

test('withPage: in the page\'s first frame, or not in that page at all', async () => {
  let land;
  const held = new Promise((resolve) => { land = resolve; });
  await withAskPage({ answer: async (url) => { await held; return answers(url); } }, async (state, calls, paint) => {
    state.primeAsks();
    const late = askCard(state, { moment: 'community', withPage: true });
    assert.equal(late.drawn(), false, 'the answers are not in: the page is drawn without it');
    paint();
    land();
    await settle();
    assert.equal(late.drawn(), false, 'and it does not come into the page afterwards');
    late.unmount();
    const next = askCard(state, { moment: 'community', withPage: true });
    assert.equal(next.drawn(), true, 'the next draw has it from the start');
    next.unmount();
  });
});

test('withPage: an answer that comes before the first frame is on screen is in that frame', async () => {
  let land;
  const held = new Promise((resolve) => { land = resolve; });
  await withAskPage({ answer: async (url) => { await held; return answers(url); } }, async (state, calls, paint) => {
    state.primeAsks();
    const card = askCard(state, { moment: 'community', withPage: true });
    assert.equal(card.drawn(), false);
    land();
    await settle();
    assert.equal(card.drawn(), true, 'nothing of the page has been seen yet');
    paint();
    assert.equal(card.drawn(), true, 'and the frame itself takes nothing away');
    assert.equal(calls.length, 2, 'each answer read once');
    card.unmount();
  });
  // Left before its first frame: nothing is drawn, and the moment is free for the next page.
  await withAskPage({ answer: answers }, async (state) => {
    const gone = askCard(state, { moment: 'community', withPage: true });
    gone.unmount();
    await settle();
    assert.equal(gone.drawn(), false);
    const next = askCard(state, { moment: 'community', withPage: true });
    assert.equal(next.drawn(), true);
    next.unmount();
  });
});

test('without withPage a card still comes when its answers do, and at once when they are in hand', async () => {
  await withAskPage({ answer: answers }, async (state) => {
    const first = askCard(state, { moment: 'reply' });
    assert.equal(first.drawn(), false);
    await settle();
    assert.equal(first.drawn(), true, 'after a message sent: it comes when it is known');
    first.unmount();
    const second = askCard(state, { moment: 'invite_sent' });
    assert.equal(second.drawn(), true, 'a later moment on the same page needs no read');
    second.unmount();
  });
});

test('what decides the hub\'s card is read just ahead of the hub\'s record, and the card taken only with the page', () => {
  assert.match(read('frontend', 'src', 'features', 'notify-ask', 'community-ask.tsx'), /<NotifyAsk moment="community"[^>]* withPage \/>/);
  const card = read('frontend', 'src', 'features', 'dev-board', 'workshop', 'community-card.tsx');
  const hook = card.slice(card.indexOf('export function useCommunity('), card.indexOf('export const HERO_FACES'));
  const record = hook.indexOf('void reloadCommunity(slug);');
  const ask = hook.indexOf('useLayoutEffect(() => { if (slug) void primeAsks(); }, [slug]);');
  assert.ok(ask > 0 && record > ask, 'sent after it, they came back just after the hub was drawn');
  // And a step earlier, once the board's reads are in: on a phone the record
  // is asked for as the page is drawn from them, and the hub when it lands.
  const view = read('public', 'js', 'app-view.js');
  const load = view.slice(view.indexOf('async _fetchDevData('));
  const reads = load.indexOf("want('categories') ? AppView._loadAppCategories(pager) : KEEP,");
  const prime = load.indexOf('if (phased) window.UsernodeReact?.notifyAsk?.prime?.();');
  const drawn = load.indexOf('const [ghRes, issuesRes, promotedRes, orderRes] = results.map(');
  assert.ok(reads > 0 && prime > reads && drawn > prime, 'after those reads, before the page is drawn from them');
  const { primeAsks } = loadTsx(ASK_STATE);
  assert.equal(typeof primeAsks, 'function');
  assert.match(read('frontend', 'src', 'features', 'notify-ask', 'suggestion-ask.tsx'), /notifyAsk = \{[^}]*prime: primeAsks \}/);
});

test('a small group is 2 to 8 people in a private project', () => {
  const { ringsEveryone, SMALL_GROUP_PEOPLE } = loadTsx('frontend/src/features/notify-ask/community-ask.tsx');
  const notify = read('src', 'services', 'group-channel-notify.js');
  assert.match(notify, new RegExp(`const MAX_GROUP_PEOPLE = ${SMALL_GROUP_PEOPLE};`), 'the same size the chat rings at');
  assert.equal(ringsEveryone({ audience: 'invited', member_count: 3 }), true);
  assert.equal(ringsEveryone({ audience: 'invited', member_count: 9 }), false);
  assert.equal(ringsEveryone({ audience: 'invited', member_count: 1 }), false);
  assert.equal(ringsEveryone({ audience: 'open', member_count: 3 }), false);
});

test('the store links: only http(s), the device\'s own on a phone, every one on a computer', () => {
  const { appLinks } = loadTsx('frontend/src/features/notify-ask/ask-state.ts');
  const urls = { ios: 'https://testflight.apple.com/join/abc', android: 'javascript:alert(1)' };
  assert.deepEqual(appLinks(urls, 'ios').map((l) => [l.os, l.label]),
    [['ios', 'agent:install.banner.getOnTestFlight']], 'TestFlight is named as itself');
  assert.deepEqual(appLinks(urls, 'android'), [], 'a script is never an href');
  assert.deepEqual(appLinks({ ios: 'https://apps.apple.com/x', android: 'https://play.google.com/y' }, null)
    .map((l) => l.os), ['ios', 'android']);
  assert.deepEqual(appLinks(null, null), []);
});

test('one card per moment, and no moment holds another back', () => {
  // The shell keeps every screen mounted while hidden: a hub's card left on
  // a hidden screen must not silence the reply ask in Messages.
  const { claimAsk, resetAskStateForTests } = loadTsx('frontend/src/features/notify-ask/ask-state.ts');
  resetAskStateForTests();
  const hub = claimAsk('community');
  assert.ok(hub, 'the hub\'s card claims its moment');
  const reply = claimAsk('reply');
  assert.ok(reply, 'another moment is never held back');
  assert.equal(claimAsk('reply'), null, 'the same moment twice asks once');
  reply();
  reply();
  assert.ok(claimAsk('reply'), 'released (once, however often called), it can be claimed again');
  hub();
  resetAskStateForTests();
});

test('every moment is placed where it means something', () => {
  const at = (file, pattern, why) => assert.match(read(...file.split('/')), pattern, why);
  at('frontend/src/features/first-session/made.tsx', /<NotifyAsk moment="invite_sent"/, 'the invite sheet, once the link is out');
  at('frontend/src/features/first-session/made.tsx', /<NotifyAsk moment="app_building"/, 'the made screen, in a browser');
  at('frontend/src/features/app-context/invite-pane.tsx', /<NotifyAsk moment="invite_sent"/, 'the hub\'s invite pane');
  at('frontend/src/features/dialogs/feedback.tsx', /<SuggestionAsk \/>/, 'a suggestion Homeroom bot builds');
  at('frontend/src/features/dialogs/feedback-controller.js', /if \(building\) ask\?\.showSuggestion\?\.\(\);/, 'only when the bot builds it');
  at('frontend/src/features/messages/composer.tsx', /<NotifyAsk moment="reply"/, 'a message to somebody');
  at('frontend/src/features/dev-board/workshop/workshop.tsx', /<CommunityAsk data=\{community\}/, 'the project\'s hub');
  at('frontend/src/features/app-frame/app-status.tsx', /<NotifyAsk moment="project_opens"/, 'a project still being made');
  at('public/js/app-view.js', /ask: 'project_opens'/, 'for a member who is not its maker');
});

// ── 5. Members told, and the emails ─────────────────────────────────────

test('tellMembers: one project_opened per member, never its maker, its email owed with it, then the bell', async () => {
  const projectOpened = require('../src/services/project-opened');
  assert.match(projectOpened.MEMBERS_SQL, /cm\.user_id IS DISTINCT FROM a\.created_by/, 'never its maker');
  assert.match(projectOpened.MEMBERS_SQL, /u\.is_synthetic = FALSE/, 'never the bot');
  assert.match(projectOpened.MEMBERS_SQL, /user_app_blocks/, 'nor somebody who blocked it');
  const inserted = [];
  const pool = {
    async query(sql, params) {
      if (/FROM apps WHERE slug/.test(sql)) return { rows: [{ id: 3, slug: 'run-club', name: 'Run Club' }] };
      if (sql === projectOpened.MEMBERS_SQL) return { rows: [{ user_id: 11 }, { user_id: 12 }] };
      if (/INSERT INTO notifications/.test(sql)) {
        assert.match(sql, /NOT EXISTS/, 'once per person and project');
        assert.match(sql, /kind, mailed_at\)\s+SELECT u, \$2, NULL, 'project_opened', NULL/, 'its email owed by the notice (the notice-mail clock)');
        inserted.push(params);
        return { rows: params[0].map((u, i) => ({ id: 100 + i, user_id: u, app_id: 3, kind: 'project_opened' })) };
      }
      // hydrateAndPush and the email read more; neither may fail the call.
      return { rows: [] };
    },
  };
  const rows = await projectOpened.tellMembers(pool, { appSlug: 'run-club', makerId: 10 });
  assert.equal(rows.length, 2);
  assert.deepEqual(inserted, [[[11, 12], 3]]);
  assert.deepEqual(await projectOpened.tellMembers({ query() { throw new Error('down'); } }, { appSlug: 'x' }), [],
    'never throws');
});

test('the first version going live tells its members in its message\'s own transaction, whatever its maker chose', () => {
  const dm = read('src', 'services', 'homeroom-bot-dm.js');
  const guard = dm.slice(dm.indexOf('const opens = '), dm.indexOf(';', dm.indexOf('const opens = ')));
  assert.match(guard, /story === 'live' && !!metadata\?\.firstVersion && !!metadata\?\.appSlug/);
  assert.doesNotMatch(guard, /muted/, 'the maker\'s own switch is theirs');
  assert.match(dm, /if \(opens\) toldOpen = await require\('\.\/project-opened'\)\.oweTold\(db, \{ appSlug: metadata\.appSlug, makerId: userId \}\);/,
    'owed by the message\'s insert (afterInsert), not a call after its commit');
  assert.match(dm, /if \(toldOpen\.length\) await require\('\.\/project-opened'\)\.pushTold\(pool, toldOpen\);/, 'then the bells');
});

test('project_opened is a Change alert, in the push policy, the seed and the bell', () => {
  const prefs = require('../src/services/mobile-push-preferences');
  assert.equal(prefs.KIND_TO_CATEGORY.get('project_opened'), 'proposal_alerts');
  const schema = read('src', 'db', 'schema.sql');
  assert.match(schema, /\('project_opened', 'proposal_alerts', TRUE\)/);
  const keep = schema.slice(schema.indexOf('DELETE FROM mobile_push_kind_categories'));
  assert.match(keep.slice(0, keep.indexOf(');')), /'project_opened'/, 'and not deleted again on the next boot');
  const policy = read('src', 'services', 'mobile-push-policy.js');
  assert.match(policy, /case 'project_opened':/);
  const bell = read('frontend', 'src', 'features', 'notifications', 'notifications.js');
  assert.match(bell, /n\.kind === 'project_opened'/, 'the bell draws it');
  assert.match(bell, /item\.kind === 'project_opened' && item\.appSlug/, 'and opens the app');
});

test('the new email is activity mail: framed, throttled, and says why it came', () => {
  const templates = require('../src/services/mail/templates');
  const rateLimit = require('../src/services/mail/rate-limit');
  const opened = templates.buildMessage('project_opened', { appName: 'Run Club', url: 'https://x/app/run-club', unsubscribeUrl: 'https://x/u' });
  assert.equal(opened.subject, 'Run Club is open');
  assert.match(opened.html, /no phone to send it to/);
  assert.equal(rateLimit.RULES.project_opened !== undefined, true, 'project_opened is throttled');
  assert.equal(rateLimit.ACTIVITY_KINDS.has('project_opened'), true, 'project_opened spends activity mail\'s own budget');
  assert.equal(rateLimit.RULES.votes_owed, undefined, 'the votes owed have no rule left (#5794)');
});

test('the vote digest is not emailed: it owes nothing, and nothing sends one', async () => {
  const src = read('src', 'services', 'vote-digest.js');
  assert.match(src, /kind, detail, mailed_at\)\s+SELECT \$1, \$3, \$4, NULL, 'vote_digest', \$2, NOW\(\)/,
    'mailed_at is written with the notice, so it owes no email');
  assert.doesNotMatch(src, /emailIfNoPush|emailDigest/, 'no send after the commit');
  const templates = require('../src/services/mail/templates');
  assert.throws(() => templates.buildMessage('votes_owed', { count: 4 }), /unknown mail kind/);
  // What the notice-mail clock does with a vote digest row (#5794).
  const activityMail = require('../src/services/activity-mail');
  const sent = [];
  const real = activityMail.emailIfNoPush;
  activityMail.emailIfNoPush = async (_pool, args) => { sent.push(args); return 'sent'; };
  try {
    const steps = { once: async (_k, fn) => fn() };
    for (const row of [
      { id: 1, user_id: 7, kind: 'vote_digest', detail: '4', mailed_at: null, recent: true, app_slug: null, app_name: null },
      { id: 2, user_id: 8, kind: 'project_opened', detail: null, mailed_at: null, recent: true, app_slug: 'run-club', app_name: 'Run Club' },
    ]) {
      const pool = { query: async (sql) => (/FROM notifications n/.test(sql) ? { rows: [row] } : { rows: [], rowCount: 1 }) };
      assert.deepEqual(await activityMail.mailNotice(pool, row.id, steps),
        { said: row.kind === 'vote_digest' ? 'settled' : 'sent' });
    }
  } finally { activityMail.emailIfNoPush = real; }
  assert.deepEqual(sent, [
    { userId: 8, kind: 'project_opened', appName: 'Run Club', appSlug: 'run-club' },
  ], 'only the project opening is sent; the digest owes no email');
});

// ── The Android bridge call ────────────────────────────────────────────

test('the web bridge serves requestNotificationPermission, and the first-run sheet no longer asks for it', () => {
  const bridge = read('public', 'usernode-bridge.js');
  assert.match(bridge, /window\.usernode\.requestNotificationPermission = function \(\) \{\s*return callNativeChromeAction\(\s*"requestNotificationPermission", \{\}, _PERMISSION_REQUEST_TIMEOUT_MS/);
  const chrome = read('public', 'js', 'native-chrome.js');
  const sheet = chrome.slice(chrome.indexOf('async _maybeShowFirstRunPermissions'), chrome.indexOf('presentPermissionsSheet(options)'));
  assert.doesNotMatch(sheet, /requestNotificationPermission/, 'the first-run trigger asks nothing about notifications');
});
