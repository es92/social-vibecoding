'use strict';

// HOW A PAGE ASKS WHICH CHAT IS THE BOT'S (11 Dec 2026;
// frontend/src/features/dev-board/list/beside-chat.tsx askBotChat).
//
// The chat column beside a Workshop's list (a project's, and All workshop
// threads) is drawn at once now, while the page asks the server which chat
// is the person's with Homeroom bot (POST /api/conversations/homeroom-bot).
// What the ask can come to: the server's chat; when the server fails, or
// says nothing within BOT_CHAT_PATIENCE_MS, the chat this device already
// knows; and when nothing can say, `onFailed`, which the column shows as
// Messages' "Couldn't load this conversation." with Try again. An answer that
// comes after the patience ran out still lands.
// tests/ai-cold-entry-browser.test.js holds the request back in a browser.

const test = require('node:test');
const assert = require('node:assert/strict');

const { loadTsx } = require('./lib/render-tsx');

const ENTRY = 'frontend/src/features/dev-board/list/beside-chat.tsx';

// The module with its two neighbours stubbed: the server's answer, and what
// this device knows.
function load({ answer, known = null, kept = null }) {
  const asked = [];
  const mod = loadTsx(ENTRY, {
    cache: false,
    stubs: {
      '../../messages/api': {
        openBotConversation: () => { asked.push(1); return answer(); },
        keptConversations: () => kept,
      },
      '../../ai/door': {
        knownBotConversation: () => known,
        noteBotConversation: () => {},
      },
    },
  });
  return { mod, asked };
}

function listen(mod) {
  const heard = [];
  const stop = mod.askBotChat((id) => heard.push(['chat', id]), () => heard.push(['failed']));
  return { heard, stop };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the server\'s chat, when it answers', async () => {
  const { mod, asked } = load({ answer: () => Promise.resolve(42) });
  const { heard } = listen(mod);
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(heard, [['chat', 42]]);
});

test('refused: the chat this device knows, else said to have failed', async () => {
  const refused = () => Promise.reject(new Error('Internal server error'));
  const known = listen(load({ answer: refused, known: 7 }).mod);
  await settle();
  assert.deepEqual(known.heard, [['chat', 7]], 'the one the shell noted');
  const kept = listen(load({ answer: refused, kept: [{ id: 3, homeroomBot: false, kind: 'direct' }, { id: 9, homeroomBot: true, kind: 'direct' }] }).mod);
  await settle();
  assert.deepEqual(kept.heard, [['chat', 9]], 'else Messages\' list as this device kept it');
  const none = listen(load({ answer: refused }).mod);
  await settle();
  assert.deepEqual(none.heard, [['failed']], 'else nothing can say');
  const empty = listen(load({ answer: () => Promise.resolve(null) }).mod);
  await settle();
  assert.deepEqual(empty.heard, [['failed']], 'an answer with no chat in it is no answer');
});

test('no answer in time: said to have failed, and a late answer still lands', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer;
  const { mod } = load({ answer: () => new Promise((resolve) => { answer = resolve; }) });
  assert.equal(mod.BOT_CHAT_PATIENCE_MS, 15000);
  const { heard } = listen(mod);
  t.mock.timers.tick(14999);
  await settle();
  assert.deepEqual(heard, [], 'the column waits quietly meanwhile');
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(heard, [['failed']], 'then says so, with Try again');
  answer(42);
  await settle();
  assert.deepEqual(heard, [['failed'], ['chat', 42]], 'the answer that comes later is still the chat');
});

test('a page that stops listening hears nothing more', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer;
  const { mod } = load({ answer: () => new Promise((resolve) => { answer = resolve; }) });
  const { heard, stop } = listen(mod);
  stop();
  t.mock.timers.tick(20000);
  answer(42);
  await settle();
  assert.deepEqual(heard, []);
});
