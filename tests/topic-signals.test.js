'use strict';

// A topic's open problems: what the platform found wrong on its own and
// filed as requests, listed under the topic's figures
// (routes/topic-figures.js GET /api/apps/:slug/topics/:key/signals,
// topic-signals.tsx). Pinned here:
//
//   * the route: the app's own view rule, 404 for an unknown app or topic,
//     none for a retired topic (without asking the service), the service's
//     list for a live one, private and never cached, and the admin
//     console's section only for a full admin (is_admin and not
//     admin_readonly), whatever the service sends;
//   * the section as it renders: nothing for an empty list or before the
//     list arrives, otherwise the label over a card of rows, each saying who
//     has it and since when, opening its request, and a full admin's
//     Details link to the console;
//   * on a phone it is one line, by the figures' own component: how many
//     are open and how many wait for a person; one of the two is open at a
//     time. How much room each part gets is measured in
//     tests/workshop-chat-foot-browser.test.js;
//   * its place is held while the list is read only where this device has
//     seen one for the topic;
//   * where it is mounted: after the figures, before the room, so the
//     channel's declared check still finds the figures beside the line;
//   * its words are catalog entries.
//
// The service is stubbed: services/platform-signals.js is pinned by its own
// suite, and the route is required here before any database exists.
//
// Run with: node --test tests/topic-signals.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const express = require('express');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// ── The route, against stubs ─────────────────────────────────────────────

// The registry row each topic key answers with; a key not here is unknown.
const TOPICS = {
  infra: { topic_state: 'live', topic_figures: [] },
  old: { topic_state: 'archived', topic_figures: [] },
  gone: { topic_state: 'merged', topic_figures: [] },
};
const APP = { id: 77, slug: 'usernode-2d5619' };

const queries = [];
const fakePool = {
  async query(sql, params) {
    queries.push({ sql: String(sql), params });
    if (/FROM app_category_registry/.test(sql)) {
      const row = params[0] === APP.id ? TOPICS[params[1]] : null;
      return { rows: row ? [row] : [] };
    }
    throw new Error(`unexpected query: ${sql}`);
  },
};

// The route destructures getPool when it loads, so the pool is swapped first.
require('../src/db/pool').getPool = () => fakePool;

const accessCalls = [];
const appAccess = require('../src/services/app-access');
appAccess.getAppForUser = async (_pool, slug, user, level) => {
  accessCalls.push({ slug, user, level });
  return slug === APP.slug ? { ...APP } : null;
};

// services/platform-signals.js, as the route requires it.
const serviceCalls = [];
let serviceAnswer = async () => ({ signals: [] });
const signalsStub = {
  openForTopic: async (pool, opts) => {
    serviceCalls.push({ pool, opts });
    return serviceAnswer(opts);
  },
};
const originalLoad = Module._load;
Module._load = function load(request, parent, ...rest) {
  if (request === '../services/platform-signals' && parent && /src[\\/]routes[\\/]topic-figures\.js$/.test(parent.filename)) {
    return signalsStub;
  }
  return originalLoad.call(this, request, parent, ...rest);
};

const { topicFiguresRoutes } = require('../src/routes/topic-figures');

const SIGNALS = [
  {
    id: 4,
    kind: 'release_stalled',
    title: 'Release stalled: the deploy workflow failed',
    whoText: 'Homeroom bot is on it',
    who: 'bot',
    state: 'open',
    since: '2026-10-19T08:00:00.000Z',
    lastSeen: '2026-10-19T10:00:00.000Z',
    occurrences: 4,
    issueNumber: 5512,
    adminSection: 'workflows',
  },
  {
    id: 9,
    kind: 'limits_filled',
    title: 'Project limits keep filling',
    whoText: 'Waiting on infra',
    who: 'infra',
    state: 'clearing',
    since: '2026-10-18T08:00:00.000Z',
    lastSeen: '2026-10-19T06:00:00.000Z',
    occurrences: 1,
    issueNumber: null,
    adminSection: 'limits',
  },
];

let server = null;
let viewer = null;

async function start() {
  if (server) return;
  const app = express();
  app.use((req, _res, next) => { req.user = viewer; next(); });
  app.use(topicFiguresRoutes({}));
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
}

async function get(p, user) {
  await start();
  viewer = user;
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/apps${p}`);
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() };
}

test.after(() => {
  Module._load = originalLoad;
  if (server) server.close();
});

const MEMBER = { id: 3, username: 'maya', isAdmin: false, adminReadonly: false, canAdminWrite: false };
const VIEW_ONLY_ADMIN = { id: 4, username: 'ora', isAdmin: true, adminReadonly: true, canAdminWrite: false };
const FULL_ADMIN = { id: 5, username: 'evan', isAdmin: true, adminReadonly: false, canAdminWrite: true };

test('an unknown app or topic is not found, and the app is read by its view rule', async () => {
  serviceCalls.length = 0;
  accessCalls.length = 0;
  const app = await get('/nowhere/topics/infra/signals', MEMBER);
  assert.equal(app.status, 404);
  assert.deepEqual(app.body, { error: 'App not found' });
  assert.deepEqual(accessCalls.map((c) => [c.slug, c.level, c.user.id]), [['nowhere', 'view', 3]]);
  const topic = await get(`/${APP.slug}/topics/nowhere/signals`, MEMBER);
  assert.equal(topic.status, 404);
  assert.deepEqual(topic.body, { error: 'Topic not found' });
  assert.deepEqual(queries.at(-1).params, [APP.id, 'nowhere'], 'the same registry read as the figures');
  assert.equal(serviceCalls.length, 0, 'the service is not asked about what does not exist');
});

test('a retired topic has no open problems, and the service is not asked', async () => {
  serviceCalls.length = 0;
  for (const key of ['old', 'gone']) {
    const res = await get(`/${APP.slug}/topics/${key}/signals`, FULL_ADMIN);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { topic: key, signals: [] });
    assert.equal(res.cache, 'private, no-store');
  }
  assert.equal(serviceCalls.length, 0);
});

test('a live topic answers the service\'s list, private and never cached', async () => {
  serviceCalls.length = 0;
  serviceAnswer = async () => ({ signals: SIGNALS });
  const res = await get(`/${APP.slug}/topics/infra/signals`, FULL_ADMIN);
  assert.equal(res.status, 200);
  assert.equal(res.cache, 'private, no-store');
  assert.deepEqual(res.body, { topic: 'infra', signals: SIGNALS });
  assert.equal(serviceCalls.length, 1);
  assert.equal(serviceCalls[0].pool, fakePool);
  assert.deepEqual(serviceCalls[0].opts, { appId: APP.id, topicKey: 'infra', fullAdmin: true });
});

test('only a full admin is a full admin: a member and a view-only admin are not, and get no console section', async () => {
  serviceAnswer = async () => ({ signals: SIGNALS });
  for (const user of [MEMBER, VIEW_ONLY_ADMIN]) {
    serviceCalls.length = 0;
    const res = await get(`/${APP.slug}/topics/infra/signals`, user);
    assert.equal(res.status, 200);
    assert.equal(serviceCalls[0].opts.fullAdmin, false, user.username);
    // Even when the service sends one, the route sends no door.
    assert.deepEqual(res.body.signals.map((s) => s.adminSection), [null, null], user.username);
    assert.deepEqual(res.body.signals.map((s) => s.title), SIGNALS.map((s) => s.title));
  }
  serviceCalls.length = 0;
  await get(`/${APP.slug}/topics/infra/signals`, undefined);
  assert.equal(serviceCalls[0].opts.fullAdmin, false, 'nobody signed in');
});

test('a service with nothing to say, or one that fails, costs the channel nothing more than the section', async () => {
  serviceAnswer = async () => ({});
  assert.deepEqual((await get(`/${APP.slug}/topics/infra/signals`, MEMBER)).body, { topic: 'infra', signals: [] });
  serviceAnswer = async () => { throw new Error('relation "platform_signals" does not exist'); };
  const failed = await get(`/${APP.slug}/topics/infra/signals`, MEMBER);
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { error: 'Failed to load the open problems' });
  serviceAnswer = async () => ({ signals: [] });
});

test('the service is required where it is used, so the figures answer without it', () => {
  const src = read('src/routes/topic-figures.js');
  assert.doesNotMatch(src.slice(0, src.indexOf('function topicFiguresRoutes')), /platform-signals'\)/);
  assert.match(src, /router\.get\('\/api\/apps\/:slug\/topics\/:key\/signals'[\s\S]*?const platformSignals = require\('\.\.\/services\/platform-signals'\);[\s\S]*?const fullAdmin = !!req\.user\?\.canAdminWrite;/);
});

// ── The section, rendered ────────────────────────────────────────────────

const SECTION = 'frontend/src/features/dev-board/workshop/topic-signals.tsx';
const HOURS = 60 * 60 * 1000;

function section(signals, slug = APP.slug, over = {}) {
  const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
  const { TopicSignalsView } = loadTsx(SECTION);
  return renderToHtml(createElement(TopicSignalsView, { slug, handle: 'infra', signals, ...over }));
}

function fresh() {
  const now = Date.now();
  return [
    { ...SIGNALS[0], since: new Date(now - 3 * HOURS).toISOString() },
    { ...SIGNALS[1], since: new Date(now - 30 * HOURS).toISOString() },
  ];
}

test('an empty list draws nothing, and nothing is drawn before the list arrives', () => {
  assert.equal(section([]), '');
  const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
  const { TopicSignals } = loadTsx(SECTION);
  const topic = { id: 1, kind: 'topic', key: 'infra', handle: 'infra', aliases: [], name: 'Infra', about: '', icon: '', state: 'live', merged_into: null, merged_at: null, requests: 0, unread: 0 };
  assert.equal(renderToHtml(createElement(TopicSignals, { slug: APP.slug, topic })), '', 'the first render is empty: the list is read in an effect');
  assert.equal(renderToHtml(createElement(TopicSignals, { slug: APP.slug, topic: { ...topic, state: 'archived' } })), '');
  const src = read(SECTION);
  assert.match(src, /if \(!live\) return null;/);
  assert.match(src, /if \(!signals\.length\) return null;/);
  assert.match(src, /\.catch\(\(\) => \{ if \(current\) setSignals\(\[\]\); \}\);/, 'a read that failed gives back a place held for the list');
});

test('the section: its label over a card, a row per problem saying who has it, since when and how often', () => {
  const html = section(fresh());
  assert.match(html, /^<section class="[^"]*" aria-label="Open problems" data-topic-signals="infra" data-strip-gives=""><button[\s\S]*?<\/button><div class="dev-ws-topic-strip-head"><h2 class="[^"]*">Open problems<\/h2>/);
  assert.deepEqual([...html.matchAll(/data-topic-signal="(\d+)" data-topic-signal-kind="([^"]+)" data-topic-signal-state="([^"]+)"/g)].map((m) => [m[1], m[2], m[3]]),
    [['4', 'release_stalled', 'open'], ['9', 'limits_filled', 'clearing']]);
  const [first, second] = html.split('data-topic-signal="').slice(1);
  // A row with a request opens it, by its title's link.
  assert.match(first, /<a href="#app\/usernode-2d5619\/dev\/issues\/5512" class="[^"]*after:absolute[^"]*" data-topic-signal-issue="5512">Release stalled: the deploy workflow failed<\/a>/);
  assert.match(first, />Homeroom bot is on it · <time dateTime="[^"]+" title="[^"]+">first seen 3h ago<\/time> · 4 times</);
  // Stopped and waiting says so in place of when; once is not said at all.
  assert.match(second, />Project limits keep filling</);
  assert.doesNotMatch(second, /dev\/issues/, 'no request yet: nothing to open');
  assert.match(second, />Waiting on infra · Stopped, waiting to be sure</);
  assert.doesNotMatch(second, /first seen|times/);
  // No status dot and no pill on any row.
  assert.doesNotMatch(html, /rounded-full/);
});

test('a full admin\'s rows link to the admin console\'s section; nobody else\'s do', () => {
  const html = section(fresh());
  assert.deepEqual([...html.matchAll(/<a href="([^"]+)" class="relative z-\[1\][^"]*" aria-label="([^"]+)" data-topic-signal-admin="([^"]+)">Details<\/a>/g)].map((m) => [m[1], m[2], m[3]]), [
    ['#admin/workflows', 'Details of Release stalled: the deploy workflow failed in the admin console', 'workflows'],
    ['#admin/limits', 'Details of Project limits keep filling in the admin console', 'limits'],
  ]);
  const plain = section(fresh().map((s) => ({ ...s, adminSection: null })));
  assert.doesNotMatch(plain, /data-topic-signal-admin|#admin\/|>Details</);
  // Without Details, a row that opens its request shows the chevron.
  assert.equal([...plain.slice(plain.indexOf('<h2')).matchAll(/<svg[^>]*aria-hidden="true"/g)].length, 1);
});

test('where the list is read from', () => {
  const { loadTsx } = require('./lib/render-tsx');
  const { signalsUrl, adminHref } = loadTsx(SECTION);
  assert.equal(signalsUrl('usernode-2d5619', 'infra'), '/api/apps/usernode-2d5619/topics/infra/signals');
  assert.equal(signalsUrl('a b', 'c/d'), '/api/apps/a%20b/topics/c%2Fd/signals');
  assert.equal(adminHref('homeroom-bot'), '#admin/homeroom-bot');
});

test('the channel mounts the section after the figures and before the room', () => {
  const src = read('frontend/src/features/dev-board/workshop/project-discussion.tsx');
  assert.match(src, /import \{ TopicSignals, TopicSignalsLoading \} from '\.\/topic-signals';/);
  const head = src.indexOf('<TopicHead');
  const figures = src.indexOf('<TopicFigures slug={slug} topic={topic} ');
  const signals = src.indexOf('<TopicSignals slug={slug} topic={topic} ');
  const host = src.indexOf('className="dev-ws-discussion-host dev-ws-topic-host"');
  assert.ok(head > 0 && head < figures && figures < signals && signals < host);
  // The channel's declared check finds the figures right after the line.
  const between = src.slice(src.indexOf('/>', head), figures);
  assert.doesNotMatch(between, /<[A-Z]/, 'nothing is drawn between the line and the figures');
});

test('the section steps aside while a reply thread is open, and gives way to the messages when it has more than a row', () => {
  const html = section(fresh());
  const cls = html.match(/^<section class="([^"]*)"/)[1].replace(/&gt;/g, '>').replace(/&amp;/g, '&').split(' ');
  assert.deepEqual(cls, ['dev-ws-topic-strip', '[.dev-ws-discussion-threaded>&]:hidden']);
  assert.match(html, /^<section [^>]*data-strip-gives=""/);
  assert.doesNotMatch(section(fresh().slice(0, 1)), /data-strip-gives/);
});

// ── On a phone the list is one line that a tap opens ─────────────────────

const lineOf = (html) => {
  const m = html.match(/<button type="button"([^>]*)>([\s\S]*?)<\/button>/);
  assert.ok(m, 'the line is a button');
  return { attrs: m[1], text: m[2].replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' '), html: m[2] };
};
const problems = (...who) => who.map((w, i) => ({ ...SIGNALS[0], id: i + 1, who: w }));

test('the line says how many are open, and how many wait for a person when any do', () => {
  assert.equal(lineOf(section(problems('bot', 'person', 'bot', 'infra', 'person', 'bot'))).text, '6 open problems · 2 waiting for a person');
  assert.equal(lineOf(section(problems('bot', 'person'))).text, '2 open problems · 1 waiting for a person');
  assert.equal(lineOf(section(problems('bot', 'infra', 'bot'))).text, '3 open problems', 'nothing is said of people when none is needed');
  assert.equal(lineOf(section(problems('bot'))).text, '1 open problem');
  // In the page's ink: the attention colour is for a figure off its target.
  assert.match(lineOf(section(problems('person'))).html, /<span class="dev-ws-topic-strip-strong">1 waiting for a person<\/span>/);
  assert.match(read('public/css/app.css'), /\.dev-ws-topic-strip-strong \{ font-weight: 600; color: var\(--text-primary\); \}/);
});

test('the line opens the list, and is closed when the page opens, with one problem too', () => {
  for (const list of [fresh(), fresh().slice(0, 1)]) {
    const html = section(list);
    const { attrs } = lineOf(html);
    assert.match(attrs, /class="[^"]*\bdev-ws-topic-strip-line"/, 'the figures\' line');
    assert.match(attrs, /aria-expanded="false"/);
    const at = html.indexOf(`<div id="${attrs.match(/aria-controls="([^"]+)"/)[1]}"`);
    assert.ok(at > 0 && html.indexOf('data-topic-signal="') > at, 'the rows are in the part it names');
    assert.doesNotMatch(html, /data-strip-open/);
    const open = section(list, APP.slug, { open: true });
    assert.match(lineOf(open).attrs, /aria-expanded="true"/);
    assert.match(open, /^<section [^>]*data-strip-open=""/);
  }
});

test('one of the two is open at a time: opening one closes the other', () => {
  const src = read('frontend/src/features/dev-board/workshop/project-discussion.tsx');
  assert.match(src, /const \[strip, setStrip\] = useState<'figures' \| 'problems' \| null>\(null\);/, 'both closed when the channel opens');
  assert.match(src, /setStrip\(\(cur\) => \(cur === which \? null : which\)\)/);
  assert.match(src, /<TopicFigures [^>]*open=\{strip === 'figures'\} onToggle=\{\(\) => toggle\('figures'\)\} \/>/);
  assert.match(src, /<TopicSignals [^>]*open=\{strip === 'problems'\} onToggle=\{\(\) => toggle\('problems'\)\} \/>/);
});

test('the list\'s place is held while it is read only where this device has seen one for the topic', () => {
  const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
  const waiting = (kept) => {
    const asked = [];
    const { TopicSignalsLoading } = loadTsx(SECTION, { stubs: { '../../../lib/kept-room': { keptRoom: (name) => { asked.push(name); return kept; } } } });
    return { asked, html: renderToHtml(createElement(TopicSignalsLoading, { slug: 'demo', handle: 'infra' })) };
  };
  assert.equal(waiting(null).html, '', 'no empty line for everybody');
  assert.equal(waiting({ height: 0, as: '0' }).html, '', 'nor where the last list was empty');
  const { asked, html } = waiting({ height: 0, as: '3' });
  assert.deepEqual([...new Set(asked)], ['topic-signals:demo/infra']);
  assert.match(html, /^<section class="dev-ws-topic-strip dev-ws-topic-strip-loading \[[^"]*\]:hidden" aria-hidden="true" data-topic-signals-loading="3" data-strip-gives="">/);
  assert.match(html, /<div class="dev-ws-topic-strip-line"><div class="[^"]*\bloading-shape\b/, 'the line on a phone');
  assert.equal((html.match(/ui-lrow-t /g) || []).length, 3, 'a row each on a wider page');
  assert.doesNotMatch(html, /animate-pulse/, 'it stands still');
  // Only a list that is drawn is written down, as how many it had, and an
  // empty one, or a topic that is retired, takes the place away again.
  const src = read(SECTION);
  assert.match(src, /room=\{room\}\s*as=\{String\(signals\.length\)\}/);
  assert.match(src, /const none = \(\) => \{ if \(keptRoom\(room\)\) keepRoom\(room, 0, '0'\); \};/);
  assert.match(src, /if \(!live\) \{ none\(\); return undefined; \}/);
  assert.match(src, /if \(!list\.length\) none\(\);/);
  assert.match(read('frontend/src/features/dev-board/workshop/topic-strip.tsx'), /useKeepRoom\(strip, open \? null : room, as, cardCut\);/, 'an open line\'s height is not kept: the next visit starts closed');
  const channel = read('frontend/src/features/dev-board/workshop/project-discussion.tsx');
  assert.match(channel, /<TopicFiguresLoading [^>]*\/>\s*<TopicSignalsLoading slug=\{slug\} handle=\{handle\} \/>/, 'before the project\'s record is read too');
});

test('the section\'s own words are catalog entries', () => {
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  for (const key of ['label', 'line', 'count_one', 'count_other', 'waiting_one', 'waiting_other', 'since', 'clearing', 'times_one', 'times_other', 'details', 'detailsLabel']) {
    const entry = catalog[`places.topicSignals.${key}`];
    assert.ok(entry && entry.text && entry.description, key);
  }
  assert.equal(catalog['places.topicSignals.since'].text, 'first seen {{when}}');
  assert.equal(catalog['places.topicSignals.times_other'].text, '{{count}} times');
});
