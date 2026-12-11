'use strict';

// PRIVATE REQUESTS IN THE WORKSHOP'S LIST (11 Dec 2026,
// frontend/src/features/dev-board/list/private-card.tsx).
//
// A project's List gives platform admins one more section after Waiting on
// someone, in the list and not the tray: Private requests, its head a
// section's head with a lock and "admins only" beside the count, its rows the
// list's rows (a lock, the title, "R#12 · 1d ago · 2 comments", a quiet Open),
// opening the request in place with the Workshop page's own RequestDetail.
// The Board keeps its quiet row to the Private requests page.
//
// What this pins:
//   1. The section's head, rows and Show more, drawn as the others are, with
//      no accent and no dot.
//   2. The search finds them; a filter leaves none; Yours does not narrow them.
//   3. Only an admin's page asks for them, and the section needs rows to be
//      drawn at all (the route's 404 for anyone else is
//      tests/private-requests.test.js).
//   4. Where it stands: after Waiting on someone and before the tray, on a
//      project's List only (not All workshop threads); the Board's row stays.
// The clicks (a row opens its comments; a non-admin's page reads nothing)
// are tests/workshop-private-list-browser.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { loadTsx, renderToHtml, createElement } = require('./lib/render-tsx');
const { message } = require('./lib/platform-i18n');

const ROOT = path.join(__dirname, '..');
const CARD = 'frontend/src/features/dev-board/list/private-card.tsx';
const PRIVATE = 'frontend/src/features/dev-board/workshop/private-requests.tsx';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const DAY = 24 * 60 * 60 * 1000;
const request = (id, over = {}) => ({
  id,
  title: `Sample private request ${id}`,
  description: `Staging demo: confidential detail ${id}.`,
  status: 'open',
  createdBy: 'staging-demo-admin',
  createdAt: new Date(Date.now() - DAY - 60000).toISOString(),
  commentCount: 0,
  ...over,
});

const count = (html, re) => (html.match(re) || []).length;

test('the section is drawn as the list\'s others are: head, lock, "admins only", rows, Show more', () => {
  const { PrivateCard, PRIVATE_FIRST } = loadTsx(CARD);
  assert.equal(PRIVATE_FIRST, 5, 'Waiting on someone\'s number of rows before Show more');
  const requests = [request(12, { commentCount: 2, title: 'Token in a log line' }), ...[13, 14, 15, 16, 17, 18].map((id) => request(id))];
  const html = renderToHtml(createElement(PrivateCard, {
    slug: 'homeroom', requests, canWrite: true, narrowed: false, onClosed: () => {},
  }));
  // A section of the list: its own group, its name and its count.
  assert.match(html, /class="board-card" data-ai-sheet="private" data-board-card="open"/, 'open with nothing stored');
  assert.match(html, /data-ai-list="private" data-board-list-group="private"/);
  assert.ok(html.includes(`>${message('project:workshop.private.title')}<`), 'named Private requests');
  assert.match(html, /data-board-card-n="">7</, 'its count');
  // Beside the count: the lock and who it is for, in the muted ink app.css gives it.
  assert.match(html, /<span class="board-card-aside" data-board-card-aside=""><svg[^>]*class="board-card-aside-lock"[^>]*>.*?<\/svg><span class="board-card-aside-text">admins only<\/span><\/span>/);
  assert.equal(message('project:workshop.private.list.adminsOnly'), 'admins only');
  // No accent and no dot: nothing here asks for you or is unread.
  assert.doesNotMatch(html, /data-owe|data-ai-dot|data-board-card-badge/);
  // The first five rows, each a list row with the lock in the picture's place.
  assert.equal(count(html, /data-ai-line="private-request"/g), 5);
  assert.equal(count(html, /data-ai-row-pic="glyph"/g), 5);
  assert.match(html, /<div data-private-request="12"><div class="flex min-w-0 items-center" data-ai-row="">/);
  assert.ok(html.includes('>Token in a log line<'));
  // Its one small line: "R#12 · 1d ago · 2 comments".
  assert.match(html, /data-ai-line-where="">R#12 · 1d ago · 2 comments</);
  assert.match(html, /data-ai-line-where="">R#13 · 1d ago</, 'no comment count while there are none');
  // A quiet Open where the others carry their action, not the accent's ask.
  assert.equal(count(html, /data-ai-row-end="state">Open</g), 5);
  assert.doesNotMatch(html, /data-ai-row-end="act"/);
  assert.equal(count(html, /title="[^"]*" data-ai-line="private-request" aria-expanded="false">/g), 5, 'each row says it opens in place');
  // Show N more by count, as the others fold.
  assert.match(html, /data-ws-private-more="">Show 2 more/);
  // Nothing is opened until a row is pressed.
  assert.doesNotMatch(html, /data-private-request-detail/);
});

test('a search shows every match, open, with no Show more', () => {
  const { PrivateCard } = loadTsx(CARD);
  const requests = [11, 12, 13, 14, 15, 16, 17].map((id) => request(id));
  const html = renderToHtml(createElement(PrivateCard, {
    slug: 'homeroom', requests, canWrite: false, narrowed: true, onClosed: () => {},
  }));
  assert.equal(count(html, /data-ai-line="private-request"/g), 7);
  assert.doesNotMatch(html, /data-ws-private-more/);
  assert.match(html, /data-board-card="open"/);
});

test('the search finds them, a filter leaves none, and with no search every one is shown', () => {
  const { privateMatches, storedPrivateOpen } = loadTsx(CARD);
  const list = [
    request(12, { title: 'Token in a log line' }),
    request(31, { title: 'Partner plans', description: 'Launch date for the river project.' }),
    request(40, { title: 'Upgrade a dependency', createdBy: 'ada' }),
  ];
  const ids = (rows) => rows.map((r) => r.id);
  assert.deepEqual(ids(privateMatches(list, '', false)), [12, 31, 40]);
  assert.deepEqual(ids(privateMatches(list, '  ', false)), [12, 31, 40]);
  assert.deepEqual(ids(privateMatches(list, 'token', false)), [12], 'by its title');
  assert.deepEqual(ids(privateMatches(list, 'river', false)), [31], 'by what it says');
  assert.deepEqual(ids(privateMatches(list, 'ada', false)), [40], 'by who filed it');
  assert.deepEqual(ids(privateMatches(list, 'R#31', false)), [31], 'by its number');
  assert.deepEqual(ids(privateMatches(list, 'nothing like it', false)), []);
  assert.deepEqual(ids(privateMatches(list, '', true)), [], 'a filter is a fact they do not have');
  assert.deepEqual(ids(privateMatches(list, 'token', true)), []);
  // Open unless the viewer shut it.
  assert.equal(storedPrivateOpen(null), true);
  assert.equal(storedPrivateOpen('1'), true);
  assert.equal(storedPrivateOpen('0'), false);
});

test('only an admin\'s page asks for them, and no rows draw no section', () => {
  const src = read(PRIVATE);
  const hook = src.slice(src.indexOf('export function usePrivateRequestList'), src.indexOf('/** One private request opened'));
  assert.ok(hook.length > 200, 'usePrivateRequestList is defined before RequestDetail');
  // Admin is read in an effect: the first render is everyone's, and asks for nothing.
  assert.match(hook, /const \[admin, setAdmin\] = useState\(false\);/);
  assert.match(hook, /useEffect\(\(\) => \{ setAdmin\(viewerIsAdmin\(\)\); \}, \[\]\);/);
  assert.match(hook, /if \(!admin \|\| !slug\) return undefined;\n\s*let live = true;\n\s*fetch\(`\/api\/apps\/\$\{encodeURIComponent\(slug\)\}\/private-requests`\)/, 'the one read waits for admin');
  const card = read(CARD);
  assert.match(card, /return \{ \.\.\.list, shown: admin \? privateMatches\(requests, q, filtered\) : \[\] \};/);
  // The list draws the section only with rows in it.
  const list = read('frontend/src/features/dev-board/list/board-list.tsx');
  assert.match(list, /const priv = useListPrivateRequests\(slug, filters\.q \|\| '', filters\.count > 0\);/, 'the search narrows them; a filter leaves none; Yours is not read');
  assert.match(list, /after=\{priv\.shown\.length \? \(\n\s*<PrivateCard slug=\{slug\} requests=\{priv\.shown\} canWrite=\{priv\.canWrite\} narrowed=\{!!q\} onClosed=\{priv\.drop\} \/>\n\s*\) : null\}/);
  assert.match(list, /&& !found\.foundLines\.length && !priv\.shown\.length;/, 'a search that finds only a private request is not "no matches"');
  // A row opens the Workshop page's own RequestDetail in place: no page, no thread.
  assert.match(card, /\{openId === r\.id \? \(\n\s*<RequestDetail\n\s*slug=\{slug\}\n\s*request=\{r\}\n\s*canWrite=\{canWrite\}/);
  assert.match(card, /open: \(\) => setOpenId\(isOpen \? null : r\.id\),/);
  assert.doesNotMatch(card, /location\.hash|botTabAddress|openRef|\/dev\/issues/, 'never a page or a thread');
});

test('it stands after Waiting on someone and before the tray, on a project\'s List alone; the Board keeps its row', () => {
  const cards = read('frontend/src/features/dev-board/list/task-cards.tsx');
  const others = cards.indexOf("{cardShown('others'");
  const after = cards.indexOf('{after}\n      {found}\n      <ListTray');
  assert.ok(others > 0 && after > others, 'after Waiting on someone, before the messages found and the tray');
  assert.match(cards, /const onlyInTray = narrowed && !needs\.held\.length && !others\.held\.length && !afterSome && /, 'a match here keeps the tray shut');
  // All workshop threads passes none.
  assert.doesNotMatch(read('frontend/src/features/ai/lists.tsx'), /PrivateCard|after=\{/);
  // The Board's quiet row to the page stays; the List draws the section instead.
  const ws = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  assert.match(ws, /\{slug && !listView \? <PrivateRequestsDoor slug=\{slug\} onOpen=\{\(\) => openFrontPage\(PRIVATE_PAGE\)\} \/> : null\}/);
  assert.match(ws, /\{weekPages && frontPage === PRIVATE_PAGE && slug \? <PrivateRequestsPage slug=\{slug\} onBack=\{closeFrontPage\} \/> : null\}/);
});

test('a door that names one (the bell\'s row) is taken by the List only once its rows hold it', () => {
  const door = loadTsx('frontend/src/features/dev-board/workshop/private-request-door.ts');
  door.takePendingPrivateRequest('homeroom');
  assert.equal(door.pendingPrivateRequestId('homeroom'), null);
  const seen = [];
  globalThis.window = { dispatchEvent: (e) => seen.push(e.type) };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  try {
    door.openPrivateRequest('homeroom', 900501);
  } finally {
    delete globalThis.window;
    delete globalThis.CustomEvent;
  }
  assert.deepEqual(seen, [door.PRIVATE_REQUEST_OPEN]);
  assert.equal(door.pendingPrivateRequestId('homeroom'), 900501, 'looked at, not taken');
  assert.equal(door.pendingPrivateRequestId('notes'), null, 'another project\'s list leaves it waiting');
  assert.equal(door.peekPendingPrivateRequest('homeroom'), true, 'so the Board\'s row still finds it');
  assert.equal(door.takePendingPrivateRequest('homeroom'), 900501);
  assert.equal(door.pendingPrivateRequestId('homeroom'), null);
  // The section takes it only when a row is that request (the page can start
  // as the List for a frame before a stored Board view is read).
  const card = read(CARD);
  assert.match(card, /const at = requests\.findIndex\(\(r\) => r\.id === id\);\n\s*if \(at < 0\) return;\n\s*takePendingPrivateRequest\(slug\);/);
});

test('the words are in the catalog, in English', () => {
  assert.equal(message('project:workshop.private.list.open'), 'Open');
  assert.equal(message('project:workshop.private.list.hide'), 'Hide');
  assert.equal(message('project:workshop.private.list.number', { number: 7591 }), 'R#7591');
  const css = read('public/css/app.css');
  assert.match(css, /#dev-board-list \.board-card-head \.board-card-aside \{\n\s*order: 4;[^}]*color: var\(--one-ink-3\);\n\}/, 'muted, after the count and the tag');
});
