// Fix it in the thread: a change's failed checks are fixed by a message to
// Homeroom bot that its author sends from the page's own reply box
// (frontend/src/features/dev-board/topic/failed-checks.ts).
//
// - On a request's page that carries the change, that one message goes to
//   the change's own thread (frontend/src/features/group-chat/send-target.ts),
//   where the bot may update a change its author made in their own coding
//   tool (services/homeroom-bot-voice.js, place 'session'). The request's
//   page reads that thread as part of its discussion.
// - The Homeroom bot tab's Fix it opens the change's page with `?fix=<id>`
//   (frontend/src/lib/fix-flag.ts), which the page reads once.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsx } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('a message that still names Homeroom bot goes to the target once; any other goes to the page\'s thread', () => {
  const { setSendTarget, takeSendTarget, namesBot } = loadTsx('frontend/src/features/group-chat/send-target.ts');
  assert.equal(namesBot('@homeroom_bot please fix it'), true);
  assert.equal(namesBot('Hi\n@Homeroom_bot fix'), true);
  assert.equal(namesBot('email me@homeroom_bot.com'), false);
  assert.equal(namesBot('please fix it'), false);

  const scope = 'app:x:issue:12';
  setSendTarget(scope, { type: 'session', ref: 4090 });
  assert.deepEqual(takeSendTarget(scope, '@homeroom_bot please fix what failed'), { type: 'session', ref: 4090 });
  assert.equal(takeSendTarget(scope, '@homeroom_bot again'), null, 'used once');

  setSendTarget(scope, { type: 'session', ref: 4090 });
  assert.equal(takeSendTarget(scope, 'never mind, a different question'), null, 'the bot is no longer named');
  assert.equal(takeSendTarget(scope, '@homeroom_bot later'), null, 'and the target is dropped');

  setSendTarget(scope, { type: 'session', ref: 4090 });
  setSendTarget(scope, null);
  assert.equal(takeSendTarget(scope, '@homeroom_bot'), null, 'cleared');
  assert.equal(takeSendTarget('app:x:issue:13', '@homeroom_bot'), null, 'kept per box');
});

test('the thread box sends through the target, and only its thread box', () => {
  const src = read('frontend/src/features/group-chat/composer.tsx');
  assert.match(src, /const target = scope === 'thread' \? takeSendTarget\(draftScope, input\.content\) : null;\s*controller\(\)\?\.send\?\.\(input\.content, target \|\| posts, input\.attachmentIds\);/);
});

test('the bot tab\'s Fix it flag rides after the route and leaves the rest of it as it was', () => {
  const { readFixFlag, withFixFlag } = loadTsx('frontend/src/lib/fix-flag.ts');
  assert.equal(withFixFlag('#app/x/dev/issues/12', 4090), '#app/x/dev/issues/12?fix=4090');
  assert.equal(withFixFlag('#app/x/dev/issues/12?a=1', 4090), '#app/x/dev/issues/12?a=1&fix=4090');
  assert.equal(withFixFlag('#app/x/dev/issues/12', null), '#app/x/dev/issues/12');
  assert.equal(withFixFlag('#app/x/dev/issues/12', -3), '#app/x/dev/issues/12');
  assert.deepEqual(readFixFlag('#app/x/dev/issues/12?fix=4090'), { changeId: 4090, rest: '#app/x/dev/issues/12' });
  assert.deepEqual(readFixFlag('#app/x/dev/changes/9?a=1&fix=7'), { changeId: 7, rest: '#app/x/dev/changes/9?a=1' });
  assert.equal(readFixFlag('#app/x/dev/issues/12'), null);
  assert.equal(readFixFlag('#app/x/dev/issues/12?fix=abc'), null);
  assert.equal(readFixFlag('#app/x/full?path=/a?fix=1'), null, 'an inner path is not a flag');
});

test('a flagged route is still the same page to the side panel and to the bot tab', () => {
  const { panelPage, isPanelRoute } = loadTsx('frontend/src/features/side-panel/routes.ts');
  assert.deepEqual(panelPage('app/x/dev/issues/12?fix=4090'), panelPage('app/x/dev/issues/12'));
  assert.equal(isPanelRoute('app/x/dev/issues/12?fix=4090'), true);
  const { isTopicHref } = loadTsx('frontend/src/features/ai/model.ts');
  assert.equal(isTopicHref('#app/x/dev/issues/12?fix=4090'), true);
  assert.equal(isTopicHref('#app/x/dev/issues/12'), true);
  assert.equal(isTopicHref('#app/x/workshop?fix=1'), false);
});

test('the bot tab\'s Fix it row opens its change\'s page with the flag', () => {
  const model = read('frontend/src/features/ai/model.ts');
  assert.match(model, /\.\.\.\(kind === 'fix_yours' && Number\(t\.change\?\.id\) > 0 \? \{ fixChange: Number\(t\.change!\.id\) \} : \{\}\),/);
  const tab = read('frontend/src/features/ai/index.tsx');
  assert.match(tab, /const href = row\.fixChange && row\.href \? withFixFlag\(row\.href, row\.fixChange\) : row\.href;\s*if \(openPage\(href, row\.app, row\.title, aboutRow\(row\)\)/);
  // The page's Fix it reads it once: the card's and the foot's.
  const head = read('frontend/src/features/dev-board/topic/change-head.tsx');
  assert.match(head, /useFixFromAddress\(g\.fix\);/);
  assert.match(head, /useFixFromAddress\(failed \? v\.testing\.fix : null\);/);
  const checks = read('frontend/src/features/dev-board/topic/failed-checks.ts');
  assert.match(checks, /if \(!fix \|\| !want \|\| want !== flagged \|\| want\.changeId !== fix\.changeId\) return undefined;\s*flagged = null;/);
});

test('Fix it in the thread: the change\'s own box as it is, a request\'s box sending to the change', () => {
  const src = read('frontend/src/features/dev-board/topic/failed-checks.ts');
  assert.match(src, /if \(key === `app:\$\{slug\}:session:\$\{fix\.changeId\}`\) setSendTarget\(key, null\);\s*else if \(key\.startsWith\(`app:\$\{slug\}:issue:`\)\) setSendTarget\(key, \{ type: 'session', ref: fix\.changeId \}\);\s*else return false;/);
  // Nothing is sent: the words go in the box, and the box is scrolled to.
  assert.match(src, /putInComposer\(scope, withFixMessage\(input\.value, fixMessage\(fix\)\)\)/);
  assert.doesNotMatch(src, /GroupChat\?\.send|\.send\?\.\(/);
});

test('where Fix it writes in the thread, the quiet button under the change is the private way instead', () => {
  const button = read('frontend/src/features/dev-board/topic/work-with-bot.tsx');
  assert.match(button, /: instead \? t\('project:topic\.change\.gate\.fixPrivately'\)\s*: voting \? t\('project:topic\.workWithBot\.suggest'\) : t\('project:topic\.workWithBot\.ask'\)\}/);
  assert.match(read('frontend/src/features/dev-board/topic/change-head.tsx'), /instead=\{!!v\.testing\.fix\?\.inThread\}/);
  assert.match(read('frontend/src/features/dev-board/topic/thread-changes.tsx'), /instead=\{!!view\?\.v\.testing\?\.fix\?\.inThread\}/);
});

test('the router holds the flag for the page before it rewrites the route without it', () => {
  const app = read('public/js/app.js');
  assert.match(app, /const fixFlag = fragQuery\.split\('&path='\)\[0\]\.match\(\/\(\?:\^\|&\)fix=\(\\d\+\)\(\?:&\|\$\)\/\);/);
  assert.match(app, /window\.__usernodeFixFlag = \{ changeId: Number\(fixFlag\[1\]\), at: Date\.now\(\) \};/);
  assert.match(read('frontend/src/features/dev-board/topic/failed-checks.ts'), /window\.addEventListener\('usernode:fix-flag', takeFlag\);/);
});
