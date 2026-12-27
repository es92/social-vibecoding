'use strict';

// Communities to join on Home: a directory read that fails is tried again
// quietly before the failure is shown (request #7285).
//
// The public directory (GET /api/public/apps?include_wallets=0) used to be
// read once: any hiccup ended in "Couldn't load communities." even when the
// next try would have worked. readDirectory now makes up to three tries,
// DIRECTORY_RETRY_DELAY_MS apart (two seconds), shares one round between
// every caller, and clears the cache only after the last try fails, so a
// return to Home reads again. The failed block keeps its line and its Try
// again button and gains one line saying what to do next.
//
// Run with: node --test tests/home-join-retry.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const FILE = 'frontend/src/features/home/communities-to-join.tsx';
const HOME_JOIN = 'frontend/src/features/home/home-join.tsx';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const APPS = [
  { slug: 'pourover', name: 'Pourover Coffee', description: 'Rate the beans you brew' },
];
const failedResponse = () => ({ ok: false, json: async () => ({}) });
const answered = () => ({ ok: true, json: async () => ({ apps: APPS }) });

/** Let the module's promise chain settle (microtasks, then a macrotask). */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Step the mocked clock, then let the retry's continuation run. */
async function tick(t, ms) {
  t.mock.timers.tick(ms);
  await flush();
}

/** A fresh module and a stubbed fetch, restored after the test. */
function makeReader(t, respond) {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => { calls += 1; return respond(calls); };
  const mod = loadTsx(FILE, { cache: false });
  t.after(() => { globalThis.fetch = realFetch; });
  return { mod, calls: () => calls };
}

test('the retry count and delay are the spec\'s: two more tries, two seconds apart', () => {
  const { DIRECTORY_RETRIES, DIRECTORY_RETRY_DELAY_MS } = loadTsx(FILE);
  assert.equal(DIRECTORY_RETRIES, 2, 'the first try and two retries, three in all');
  assert.equal(DIRECTORY_RETRY_DELAY_MS, 2000);
});

test('a read that fails twice is tried a third time and answers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { mod, calls } = makeReader(t, (n) => (n < 3 ? Promise.reject(new TypeError('network')) : Promise.resolve(answered())));

  const listing = mod.readDirectory();
  await flush();
  assert.equal(calls(), 1, 'the first try failed');

  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  assert.equal(calls(), 2, 'a second try, after the delay');

  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  assert.deepEqual(await listing, APPS, 'the third try answers');
  assert.equal(calls(), 3);
});

test('three failures resolve null, and the next read fetches again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { mod, calls } = makeReader(t, () => Promise.reject(new TypeError('network')));

  const first = mod.readDirectory();
  await flush();
  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  assert.equal(await first, null, 'given up after three tries');
  assert.equal(calls(), 3, 'exactly three, never a fourth');

  // A failed round clears the cache, so this starts over rather than
  // answering the failure already made (the Try again and return-to-Home path).
  const second = mod.readDirectory();
  await flush();
  assert.equal(calls(), 4, 'a fresh round asks the server again');
  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  assert.equal(await second, null);
  assert.equal(calls(), 6);
});

test('callers share one round, and a success is cached', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { mod, calls } = makeReader(t, (n) => (n === 1 ? Promise.resolve(failedResponse()) : Promise.resolve(answered())));

  const a = mod.readDirectory();
  const b = mod.readDirectory();
  assert.equal(a, b, 'the second caller joins the round already running');

  await flush();
  assert.equal(calls(), 1, 'one request for both callers');
  await tick(t, mod.DIRECTORY_RETRY_DELAY_MS);
  assert.equal(calls(), 2, 'one retry, not one per caller');

  assert.deepEqual(await a, APPS);
  assert.deepEqual(await b, APPS);
  assert.equal(mod.readDirectory(), a, 'the answered round is kept');
  assert.equal(calls(), 2, 'a later caller makes no request at all');
});

test('the failed state is a card of Home\'s own, with the error text and Try again', () => {
  const { CommunitiesToJoin } = loadTsx(FILE);
  assert.equal(message('home:join.failed'), "Couldn't load communities.");
  assert.equal(message('home:join.failedDetail'),
    'Something went wrong reaching the list of communities. Check your connection and try again: nothing is lost by trying.');

  const html = renderToHtml(createElement(CommunitiesToJoin, {
    apps: null, failed: true, exclude: new Set(), signedIn: true, query: '', onRetry: () => {},
  }));
  // The card the rest of Home uses (WipCard: plane colour, card radius, one
  // inset hairline), and the app's shared error block inside it (#7284): the
  // warning glyph, what happened, that trying again is safe, then Try again.
  assert.match(html, /role="alert"/);
  assert.match(html, /class="wip-card[^"]*"/, 'the Home card surface, not a plain block');
  assert.match(html, /data-apps-load-error=""/, 'the one shared error block');
  assert.match(html, /data-home-join-failed=""/);
  assert.match(html, /<svg/, 'the warning glyph the shared error card draws');
  assert.match(html, /text-amber-600 dark:text-amber-400/, 'in the shared error card\'s amber');

  // The two lines run together, then the button.
  const lines = html.replace(/<[^>]+>/g, '\n').split('\n')
    .map((line) => line.trim().replace(/&#x27;/g, "'").replace(/&amp;/g, '&'))
    .filter(Boolean);
  const at = lines.indexOf(message('home:join.failed'));
  assert.ok(at >= 0, 'the existing line is still there');
  assert.equal(lines[at + 1], message('home:join.failedDetail'), 'the detail sits just under it');
  assert.ok(html.indexOf(message('home:join.failedDetail')) < html.indexOf('data-home-join-retry=""'),
    'the Try again button follows both lines');
  assert.match(html, /<button[^>]*data-home-join-retry=""[^>]*>\s*Try again\s*<\/button>/,
    'Try again stays, as the app\'s own button');
  assert.match(html, /<button[^>]*class="[^"]*rounded-full[^"]*bg-violet-600/,
    'drawn as the standard accent pill (Button variant="pillAccent")');
});

test('Home is shown again after a failure: the read runs again on its own', () => {
  const src = read(HOME_JOIN);
  // The effect returns while Home is not on show, and its dependencies keep
  // `shown`: when it turns true after a failed round (whose cache is clear),
  // readDirectory is called again without a press.
  assert.match(src, /useEffect\(\(\) => \{\s+if \(!shown\) return undefined;[\s\S]*?readDirectory\(attempt > 0\)[\s\S]*?\}, \[attempt, shown\]\);/);
});

// The signed-out page is shown once the sign-in check has answered, and asked
// for the list Home had asked for already: a project's link stood empty while
// it was read a second time (row 24 of the loading survey).
test('a try is there for the signed-out page while it is new, with its whole answer, from the network', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const realFetch = globalThis.fetch;
  const asked = [];
  let body = { apps: APPS, month: { changes: 3, contributors: 2 } };
  globalThis.fetch = async (url, init) => { asked.push([url, init]); return body ? { ok: true, json: async () => body } : failedResponse(); };
  t.after(() => { globalThis.fetch = realFetch; });
  const mod = loadTsx(FILE, { cache: false });
  assert.equal(mod.directoryJustAsked(), null, 'nothing asked yet');
  void mod.readDirectory();
  const joined = mod.directoryJustAsked();
  assert.ok(joined, 'on its way');
  assert.deepEqual(await joined, body);
  assert.equal(asked.length, 1, 'no request of its own');
  assert.equal(asked[0][1].cache, 'no-store', 'past the service worker\'s kept copy');
  t.mock.timers.tick(19_000);
  assert.equal(mod.directoryJustAsked(), joined);
  t.mock.timers.tick(2_000);
  assert.equal(mod.directoryJustAsked(), null, 'a list read a while ago is read again');

  body = null;
  void mod.readDirectory(true);
  assert.equal(await mod.directoryJustAsked(), null, 'one that failed says so');
});
