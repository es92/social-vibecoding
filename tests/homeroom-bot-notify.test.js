'use strict';

// B4: when the Homeroom bot rings, and what its notifications say.
//
// A message from the bot notifies only at four moments in a request's life
// (needs your answer, ready to try, stopped, live) and when it answers what
// the person just wrote to it. Everything else is stored, counts as unread,
// and rings nothing. What does ring says what happened, from "Homeroom bot",
// in the push and in the bell alike. Since 5 Nov 2026 (docs/plans/bot-one-
// model.md, step 4) an ordinary request's moments ring from its stage
// (services/work-state.js bellPushes), with no message; a first version's
// still ring from the bot's messages in its maker's chat.
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/homeroom-bot-notify.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { englishPlatformI18n, message } = require('./lib/platform-i18n');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { Pool } = require('pg');
const { loadTsx } = require('./lib/render-tsx');

const policy = require('../src/services/mobile-push-policy');
const dm = require('../src/services/homeroom-bot-dm');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

let bell = null;
function loadBell() {
  if (bell) return bell;
  if (!globalThis.window) globalThis.window = globalThis;
  globalThis.PlatformI18n = englishPlatformI18n();
  loadTsx('frontend/src/features/notifications/notifications.js');
  bell = globalThis.window.Notifications;
  return bell;
}

const AT = new Date(Date.now() - 60 * 1000).toISOString();
const notifyCopy = require('../src/services/homeroom-bot-notify-copy');
// "One story" (section 2.2): what each moment says, from the metadata the
// bot's message carries: [metadata, push title, push body, bell label, bell
// subject]. The full table of variants is tests/homeroom-bot-notify-copy.test.js.
const D = (metadata) => notifyCopy.botNotificationDetail({ appName: 'Plant Pal', requestTitle: 'Dark mode', ...metadata });
const MOMENT_WORDS = [
  // 16 Oct 2026: a needs-you is headed by what it asks for.
  [D({ moment: 'needs_you', said: 'question' }), 'Dark mode · Plant Pal', 'I have a question before I build it.', 'Question for you', 'Dark mode'],
  [D({ moment: 'needs_you', said: 'plan' }), 'Dark mode · Plant Pal', 'My plan is ready. Tap Build it if it looks right.', 'Plan to approve', 'Dark mode'],
  [D({ moment: 'ready', said: 'ready' }), 'Dark mode · Plant Pal', 'Ready to try. Try it, and approve it if you\'re happy.', 'Ready to try', 'Dark mode'],
  [D({ moment: 'ready', said: 'ready_group', appName: 'Supper Club', waiting: 'you and @ada' }), 'Dark mode · Supper Club',
    'Ready to try. It goes live once you and @ada say yes.', 'Ready to try', 'Dark mode'],
  // Built, but its before & after shots show part of it failing: never just "ready to try".
  [D({ moment: 'ready', said: 'ready_broken', appName: 'Flat 4B Chores', ready: { broken: ['Rota'] } }), 'Dark mode · Flat 4B Chores',
    'Built, but one thing isn\'t working yet. Try it to see.', 'Ready to try', 'Dark mode'],
  // A stop says which one, and what is next; never "A person can pick it up".
  // T2.9 (19 Nov 2026): a request's stop names what its page offers.
  [D({ moment: 'stopped', said: 'build_other' }), 'Dark mode · Plant Pal', 'Stopped: something went wrong while I was building. Ask me to build it again on its page.', 'Stopped', 'Dark mode'],
  [D({ moment: 'stopped', said: 'needs_look' }), 'Dark mode · Plant Pal', 'Stopped: it\'s built, but a person needs to look at it before you can try it.', 'Stopped', 'Dark mode'],
  [D({ moment: 'on_hold', said: 'allowance', count: 2 }), '2 requests on hold', 'On hold until Monday: your building time for this week is used up.', 'On hold', '2 requests on hold'],
  [D({ moment: 'live', said: 'live' }), 'Dark mode · Plant Pal', 'It\'s live. Open Plant Pal to see it.', 'Live', 'Dark mode'],
  [D({ moment: 'live', said: 'live_first', firstVersion: true }), 'Plant Pal', 'Your first version is live. Open Plant Pal to try it.', 'Live', 'Plant Pal first version'],
  // A message that said it before the change was live keeps its words.
  [D({ moment: 'live', said: 'live_soon' }), 'Dark mode · Plant Pal', 'It\'s going live now. Open Plant Pal in a few minutes to see it.', 'Live', 'Dark mode'],
  // A row written before "one story" keeps reading, as the moment it is.
  ['hrbot:question:Plant Pal', 'Plant Pal', 'I have a question before I build it.', 'Needs you', 'Plant Pal'],
  ['hrbot:stopped_build:Plant Pal', 'Plant Pal', 'Stopped: something went wrong while I was building. Ask me to build it again on its page.', 'Stopped', 'Plant Pal'],
  ['hrbot:held:', 'Homeroom bot', 'On hold until Monday: I\'ve used my budget for this week.', 'On hold', 'Homeroom bot'],
  ['hrbot:live_first:Plant Pal', 'Plant Pal', 'Your first version is live. Open Plant Pal to try it.', 'Live', 'Plant Pal first version'],
];

test('B4: each moment\'s push names the request and its project and says what happened, in plain words', () => {
  for (const [detail, title, body] of MOMENT_WORDS) {
    for (const kind of ['conversation_message', 'conversation_reply', 'build_ready', 'build_stopped']) {
      const copy = policy.buildNotificationCopy(kind, {
        sourceUsername: 'homeroom_bot', sourceIsSynthetic: true, detail,
        messageContent: '**Plant Pal** · request #4: Sort by date\n\nIt\'s built.',
      });
      assert.deepEqual(copy, { title, body }, `${kind} ${detail}`);
    }
  }
  // Its answer to what somebody wrote is its words, without their markdown.
  const reply = policy.buildNotificationCopy('conversation_reply', {
    sourceUsername: 'homeroom_bot', sourceIsSynthetic: true, detail: 'hrbot:reply:',
    messageContent: 'Yes, **Pin notes** is up. See [the change](#app/notes/dev/proposals/4) or `run it`.',
  });
  assert.deepEqual(reply, { title: 'Homeroom bot', body: 'Yes, Pin notes is up. See the change or run it.' });
  for (const [detail] of MOMENT_WORDS) {
    const copy = policy.buildNotificationCopy('conversation_message', { sourceIsSynthetic: true, sourceUsername: 'homeroom_bot', detail });
    assert.ok(!/[*`]|@homeroom_bot/.test(`${copy.title} ${copy.body}`), detail);
  }
  // A build moment with no detail at all still says which moment it is.
  assert.deepEqual(policy.buildNotificationCopy('build_live', {}), { title: 'Homeroom bot', body: 'It\'s live.' });
});

test('B4: only the platform\'s own account words a message by its moment; a person\'s message is theirs', () => {
  const copy = policy.buildNotificationCopy('conversation_message', {
    sourceUsername: 'mallory', sourceIsSynthetic: false, detail: 'hrbot:live:Plant Pal', messageContent: 'hi **there**',
  });
  assert.deepEqual(copy, { title: '@mallory sent you a message', body: 'hi there' }, 'and a person\'s markdown is read as words too');
  const unknown = policy.buildNotificationCopy('conversation_reply', {
    sourceUsername: 'homeroom_bot', sourceIsSynthetic: true, detail: 'hrbot:nonsense:X', messageContent: 'Hello',
  });
  assert.deepEqual(unknown, { title: '@homeroom_bot replied to you', body: 'Hello' }, 'a moment this build cannot read says what it said');
});

test('B4: the bell heads each moment as the push names it, under the project and the bot, and never folds them', () => {
  const N = loadBell();
  for (const [detail, , , label, subject] of MOMENT_WORDS) {
    for (const kind of ['conversation_reply', 'build_ready']) {
      const view = N._rowView({
        id: 1, createdAt: AT, readAt: null, kind, detail, conversationId: 7,
        conversationKind: 'direct', sourceUsername: 'homeroom_bot', messageContent: '**Plant Pal** · request #4',
      });
      assert.equal(view.label, label, detail);
      assert.deepEqual(view.segments.map((s) => s.v), [subject], detail);
      const app = notifyCopy.parseBotDetail(detail).appName;
      assert.equal(view.appLine, app ? `${app} · Homeroom bot` : 'Homeroom bot', `${detail}: the project, then who it is from`);
      assert.equal(view.by, null, 'no "by @homeroom_bot" under it');
      assert.equal(view.conversation, true, 'still a Messages row');
    }
  }
  const reply = N._rowView({
    id: 2, createdAt: AT, readAt: null, kind: 'conversation_reply', detail: 'hrbot:reply:', conversationId: 7,
    conversationKind: 'direct', sourceUsername: 'homeroom_bot', messageContent: 'Yes, **Pin notes** is up.',
  });
  assert.deepEqual([reply.label, reply.segments[0].v], ['Homeroom bot', 'Yes, Pin notes is up.']);
  // A build row without a detail is its moment, from Homeroom bot.
  const bare = N._rowView({ id: 4, createdAt: AT, readAt: null, kind: 'build_stopped', detail: null, conversationId: 7, conversationKind: 'direct' });
  assert.deepEqual([bare.label, bare.segments[0].v], ['Stopped', 'Homeroom bot']);
  const views = N._screenViews([
    { id: 3, createdAt: AT, kind: 'conversation_message', detail: D({ moment: 'live', said: 'live' }), conversationId: 7, conversationKind: 'direct' },
    { id: 2, createdAt: AT, kind: 'conversation_message', detail: 'hrbot:question:Plant Pal', conversationId: 7, conversationKind: 'direct' },
    { id: 1, createdAt: AT, kind: 'conversation_message', detail: null, conversationId: 7, conversationKind: 'direct', sourceUsername: 'ada', messageContent: 'a' },
    { id: 0, createdAt: AT, kind: 'conversation_message', detail: null, conversationId: 7, conversationKind: 'direct', sourceUsername: 'ada', messageContent: 'b' },
  ]);
  assert.deepEqual(views.map((v) => v.count || 1), [1, 1, 2], '"is live" does not hide "needs you"; a person\'s run still folds');
});

test('16 Oct 2026: a bot row names its request by title, else by number, with the number beside the project', () => {
  const N = loadBell();
  const view = (meta) => N._rowView({
    id: 1, createdAt: AT, readAt: null, kind: 'build_needs_you', detail: notifyCopy.botNotificationDetail({ appName: 'Homeroom', ...meta }),
    conversationId: 7, conversationKind: 'direct',
  });
  const titled = view({ moment: 'needs_you', said: 'question', requestTitle: 'Show slots by state', issueNumber: 5308 });
  assert.deepEqual([titled.label, titled.segments[0].v, titled.appLine],
    ['Question for you', 'Show slots by state', 'Homeroom · #5308 · Homeroom bot']);
  const untitled = view({ moment: 'needs_you', said: 'decide', issueNumber: 5308 });
  assert.deepEqual([untitled.label, untitled.segments[0].v, untitled.appLine], ['Your decision', 'Request #5308', 'Homeroom · Homeroom bot'],
    'never "Needs you / Homeroom / Homeroom · Homeroom bot"');
  const waiting = view({ moment: 'needs_you', said: 'decide_others', deciders: ['ada'], requestTitle: 'Dark mode', issueNumber: 4 });
  assert.equal(waiting.label, 'Waiting on @ada');
  // Each ask is the push module's word for it.
  for (const [said, words] of Object.entries(notifyCopy.NEEDS_YOU_ASKS)) {
    assert.equal(view({ moment: 'needs_you', said, requestTitle: 'Dark mode' }).label, words, said);
  }
});

test('one story: a bell row or push tap opens the request\'s thread in the chat with the bot', () => {
  const N = loadBell();
  const row = (extra) => ({ id: 1, createdAt: AT, conversationId: 9, conversationKind: 'direct', ...extra });
  // 1 Nov 2026: on the bot's tab, the chat's only place (features/ai/door.ts).
  // The thread its message is in.
  assert.equal(N._conversationHref(row({ kind: 'build_ready', conversationMessageId: 80, conversationThreadRootId: 77, detail: D({ moment: 'ready' }) })),
    '#workshop/thread/77');
  // Or the card the detail names.
  assert.equal(N._conversationHref(row({ kind: 'build_needs_you', conversationMessageId: 80, detail: D({ moment: 'needs_you', threadRootId: 76 }) })),
    '#workshop/thread/76');
  // Or the message itself. 14 Nov 2026: Main Chat is gone, and a message
  // that is not a reply is its own thread's first message, so it opens as
  // that thread; with no message at all, the Homeroom bot page.
  assert.equal(N._conversationHref(row({ kind: 'build_live', conversationMessageId: 80, detail: 'hrbot:live:Plant Pal' })), '#workshop/thread/80');
  assert.equal(N._conversationHref(row({ kind: 'build_live', detail: null })), '#workshop');
  assert.doesNotMatch(fs.readFileSync(require.resolve('../frontend/src/features/notifications/notifications.js'), 'utf8'),
    /#workshop\/main/, 'nothing opens Main Chat');
  // A moment that rang as a message (an older row) lands the same way; a
  // person's message still opens the chat (the Messages store and the router
  // take a Messages address of the bot's chat to its tab).
  assert.equal(N._conversationHref(row({ kind: 'conversation_message', conversationMessageId: 80, detail: 'hrbot:question:Plant Pal' })), '#workshop/thread/80');
  assert.equal(N._conversationHref(row({ kind: 'conversation_message', conversationMessageId: 80, detail: null })), '#messages/9');
});

// 14 Nov 2026: the weekly account notices and the bring-a-friend nudge were
// messages in Main Chat; Main Chat is gone, and they are bell rows with no
// chat message behind them (src/services/homeroom-bot-notices.js,
// src/services/invite-nudge.js). Each says what it said and opens somewhere
// useful: where building time is shown, the Homeroom bot page, or the
// project's hub, where Invite is.
test('the account notices and the invite nudge are bell rows: their words and where each opens', () => {
  const N = loadBell();
  const notices = require('../src/services/homeroom-bot-notices');
  const row = (extra) => ({ id: 1, createdAt: AT, kind: 'build_stopped', sourceUsername: 'homeroom_bot', ...extra });
  // Close to this week's building time: headed by what it is about, not "On hold".
  const low = row({ detail: notices.detailFor('allowance_low') });
  assert.equal(N._conversationHref(low), '#settings/usage');
  const lowView = N._rowView(low);
  assert.deepEqual([lowView.label, lowView.segments[0].v, lowView.tone || null],
    ['Building time', 'You\'re close to this week\'s building time.', null]);
  assert.equal(message('notifications:row.bot.subject.buildingTimeLow'), notifyCopy.botMomentCopy(low.detail).body);
  assert.equal(message('notifications:row.bot.label.buildingTime'), notifyCopy.botMomentCopy(low.detail).bellLabel);
  // On hold until Monday, their own time: several requests are counted.
  const held = row({ detail: notices.detailFor('allowance', { appName: 'Plant Pal', appSlug: 'plant-pal', count: 2 }), appSlug: 'plant-pal' });
  assert.equal(N._conversationHref(held), '#settings/usage');
  const heldView = N._rowView(held);
  assert.deepEqual([heldView.label, heldView.segments[0].v, heldView.note, heldView.tone],
    ['On hold', '2 requests on hold', 'Until Monday: this week\'s building time is used up.', 'hold']);
  // One held request is named, and opens that request.
  const one = row({
    detail: notices.detailFor('allowance', { appName: 'Plant Pal', appSlug: 'plant-pal', count: 1, issueNumber: 4, requestTitle: 'Dark mode' }),
    appSlug: 'plant-pal',
  });
  assert.equal(N._conversationHref(one), '#workshop/request/plant-pal/4');
  assert.equal(N._rowView(one).segments[0].v, 'Dark mode');
  // On hold until Monday, the bot's own budget: the Homeroom bot page.
  const paused = row({ detail: notices.detailFor('paused') });
  assert.equal(N._conversationHref(paused), '#workshop');
  assert.deepEqual([N._rowView(paused).label, N._rowView(paused).note],
    ['On hold', 'Until Monday: Homeroom bot\'s budget for this week is used up.']);
  // The words the phone's push says are the same ones.
  for (const [kind, body] of [
    ['allowance_low', 'You\'re close to this week\'s building time.'],
    ['allowance', 'On hold until Monday: your building time for this week is used up.'],
    ['paused', 'On hold until Monday: I\'ve used my budget for this week.'],
  ]) {
    assert.equal(notifyCopy.botMomentCopy(notices.detailFor(kind)).body, body, kind);
  }

  // The bring-a-friend nudge: by the first thing they did, and it opens the hub.
  const nudge = (detail, appName = 'Run Club') => N._rowView({
    id: 2, createdAt: AT, kind: 'invite_nudge', detail, appName, appSlug: 'run-club', sourceUsername: 'homeroom_bot',
  });
  const ask = 'It\'s better with your people: invite one or two friends? They can use it straight away and help shape it.';
  for (const [act, words] of [
    ['vote', 'You voted in Run Club'], ['message', 'You posted in Run Club'], ['request', 'You asked for a change in Run Club'],
    ['change', 'You made a change in Run Club'], ['app', 'You used Run Club'], ['something-new', 'You\'re new in Run Club'],
  ]) {
    const view = nudge(act);
    assert.deepEqual([view.label, view.segments[0].v, view.by], [words, ask, null], act);
    assert.doesNotMatch(`${view.label} ${view.segments[0].v}`, /—|notifications:/);
  }
  assert.equal(nudge('vote', '').label, 'You voted in a project', 'a project whose name is not known');
  // What the row says is what the chat card said (homeroom-bot-dm.js inviteNudgeText).
  const said = dm.inviteNudgeText({ act: 'vote', appName: 'Run Club' });
  assert.ok(said.startsWith(`${nudge('vote').label}.`) && said.includes('invite one or two friends?')
    && said.endsWith('They can use it straight away and help shape it.'));
  const src = fs.readFileSync(require.resolve('../frontend/src/features/notifications/notifications.js'), 'utf8');
  assert.match(src, /if \(item\.kind === 'invite_nudge' && item\.appSlug\) \{\n\s+Notifications\._dismissSheetForNav\(\);\n\s+try \{ window\.AppView\?\._landOnHub\?\.\(item\.appSlug\); \} catch \{[^\n]*\n\s+window\.location\.hash = `#app\/\$\{encodeURIComponent\(item\.appSlug\)\}\/workshop`;/);
});

test('4 Nov 2026 (#6290): a moment about a request opens that request\'s own thread, not Main Chat', () => {
  const N = loadBell();
  const row = (extra) => ({ id: 1, createdAt: AT, conversationId: 9, conversationKind: 'direct', ...extra });
  // #6207: a request's news is in its own thread, so the bell opens it there
  // (#workshop/request/<slug>/<n>, features/ai/door.ts botItemAddress).
  assert.equal(N._conversationHref(row({
    kind: 'build_stopped', conversationMessageId: 80, appSlug: 'homeroom', storyIssueNumber: 6256,
    detail: D({ moment: 'stopped', said: 'build_other', issueNumber: 6256 }),
  })), '#workshop/request/homeroom/6256', 'the row\'s own project');
  // The project the moment's detail carries is the fallback.
  assert.equal(N._conversationHref(row({
    kind: 'build_needs_you', conversationMessageId: 80,
    detail: D({ moment: 'needs_you', said: 'plan', issueNumber: 6256, appSlug: 'homeroom' }),
  })), '#workshop/request/homeroom/6256', 'the detail\'s project');
  // A thread root still opens its thread first.
  assert.equal(N._conversationHref(row({
    kind: 'build_ready', conversationMessageId: 80, conversationThreadRootId: 77, appSlug: 'homeroom', storyIssueNumber: 6256,
    detail: D({ moment: 'ready', said: 'ready', issueNumber: 6256, appSlug: 'homeroom', threadRootId: 77 }),
  })), '#workshop/thread/77');
  // A request number with no project anywhere keeps the message's own place.
  assert.equal(N._conversationHref(row({
    kind: 'build_stopped', conversationMessageId: 80, storyIssueNumber: 6256,
    detail: D({ moment: 'stopped', said: 'build_other', issueNumber: 6256 }),
  })), '#workshop/thread/80');
  // The bot's reply on a request's thread names it by the row's story.
  assert.equal(N._conversationHref(row({
    kind: 'conversation_reply', conversationMessageId: 80, sourceUsername: 'homeroom_bot',
    appSlug: 'homeroom', storyIssueNumber: 6256, detail: 'hrbot:reply:',
  })), '#workshop/request/homeroom/6256');
});

test('B4: the push and the bell keep one copy of the words', () => {
  const N = loadBell();
  // The bell's moment labels are catalog entries (notifications:row.bot.label.*):
  // each says exactly what the push module's label says.
  const ids = { needs_you: 'needsYou', ready: 'ready', stopped: 'stopped', on_hold: 'onHold', live: 'live', done_elsewhere: 'doneElsewhere' };
  for (const [moment, label] of Object.entries(notifyCopy.BELL_LABELS)) {
    assert.equal(message(`notifications:row.bot.label.${ids[moment]}`), label, moment);
  }
  assert.equal(message('notifications:row.bot.subject.firstVersion', { project: 'Plant Pal' }), 'Plant Pal first version');
  assert.equal(message('notifications:row.bot.meta', { project: 'Plant Pal' }), 'Plant Pal · Homeroom bot');
  // And every variant's row is headed and titled as the push module heads it.
  for (const [moment, saids] of Object.entries(notifyCopy.SAID_BY_MOMENT)) {
    for (const said of saids) {
      const first = /first/.test(said);
      const detail = D({ moment, said, firstVersion: first, count: moment === 'on_hold' ? 3 : undefined });
      const server = notifyCopy.botMomentCopy(detail);
      const view = N._rowView({ id: 1, createdAt: AT, kind: 'build_ready', detail, conversationId: 7, conversationKind: 'direct' });
      assert.deepEqual([view.label, view.segments[0].v, view.appLine], [server.bellLabel, server.bellSubject, server.bellMeta], `${moment}/${said}`);
    }
  }
});

test('B4: which of the bot\'s messages ring, by kind', () => {
  const rings = ['question', 'followup_ask', 'plan', 'proposal', 'ready', 'build_failed', 'blocked', 'person', 'empty',
    'first_version_failed', 'preview_failed', 'allowance', 'paused', 'merged', 'chat', 'confirm'];
  const silent = ['activity', 'spec', 'followup_revise', 'followup_person', 'restarted', 'ack', 'filed', 'withdrawn',
    'first_version_started', 'held_proposals_per_app', 'held_proposals_total', undefined];
  for (const kind of rings) assert.ok(dm.momentOf({ kind }), `${kind} rings`);
  for (const kind of silent) assert.equal(dm.momentOf(kind ? { kind } : null), null, `${kind} is silent`);
});

test('B4: what one first version rings for its maker, against the full PostgreSQL schema', { timeout: 180000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check');
    return;
  }
  const name = `hrbot_notify_${crypto.randomBytes(6).toString('hex')}`;
  // The whole schema, copied from a template (tests/lib/schema-db.js).
  await require('./lib/schema-db').create(admin, name);
  const url = new URL(DSN); url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 4 });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  const user = async (username, synthetic = false) => (await pool.query(
    `INSERT INTO users (username, password, has_platform_access, is_synthetic) VALUES ($1, 'x', TRUE, $2) RETURNING id, username`,
    [username, synthetic],
  )).rows[0];
  const bot = await user('homeroom_bot', true);
  const maya = await user('maya');
  const ben = await user('ben');
  const project = async (slug, label, members) => {
    const { rows: [inserted] } = await pool.query(
      `INSERT INTO apps (name, slug, status, created_by) VALUES ($1, $2, 'running', $3) RETURNING id`,
      [label, slug, members[0].id],
    );
    // The community is made by a trigger after the insert.
    const { rows: [app] } = await pool.query('SELECT id, community_id FROM apps WHERE id = $1', [inserted.id]);
    for (const m of members) {
      await pool.query('INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [app.community_id, m.id]);
    }
    return { slug, name: label };
  };
  const plantPal = await project('plant-pal', 'Plant Pal', [maya]);
  const supper = await project('supper-club', 'Supper Club', [ben, maya]);

  // A first version, start to finish, as the bot tells it.
  const fv = { appSlug: plantPal.slug, appName: plantPal.name, issueNumber: 1, firstVersion: true };
  const said = [
    ['first_version_started', 'Thanks! I\'m setting up Plant Pal now.'],
    ['activity', 'I\'ll start on this by myself as soon as I have a free slot.'],
    ['question', 'I have a question before I build the first version.'],
    ['activity', 'I\'m working on the first version now.'],
    ['spec', 'I\'m building the first version now.'],
    ['proposal', 'It\'s built.'],
    ['merged', 'It\'s live now.'],
  ];
  let n = 0;
  for (const [kind, content] of said) {
    n += 1;
    await dm.sendDm(pool, { bot, userId: maya.id, content, idempotencyKey: `fv-${n}`, metadata: { kind, ...fv } });
  }
  const { rows: rang } = await pool.query(
    'SELECT kind, detail FROM notifications WHERE user_id = $1 ORDER BY id', [maya.id],
  );
  const moments = (rows) => rows.map((r) => {
    const d = notifyCopy.parseBotDetail(r.detail);
    return d ? `${d.moment}/${d.said}:${d.appName}` : r.detail;
  });
  assert.deepEqual(moments(rang), [
    'needs_you/question:Plant Pal', 'ready/ready_first:Plant Pal', 'live/live_first:Plant Pal',
  ], 'needs your answer, ready, live: nothing else');
  // WP-E: each as its build moment's own kind, in the "Your builds" category.
  assert.deepEqual(rang.map((r) => r.kind), ['build_needs_you', 'build_ready', 'build_live']);
  const { rows: [{ unread }] } = await pool.query(
    `SELECT COUNT(*)::int AS unread FROM conversation_messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
      WHERE m.sender_id = $2 AND m.id > COALESCE(cm.last_read_message_id, 0)`,
    [maya.id, bot.id],
  );
  assert.equal(unread, said.length, 'the quiet ones are still there, unread');

  // A change to a project with others in it is "your change to" it. 5 Nov
  // 2026 (docs/plans/bot-one-model.md, step 4): its news is not a message in
  // Ben's chat with the bot; his bell rings from its stage
  // (services/work-state.js bellPushes), in the same words.
  assert.equal(await dm.sendDm(pool, {
    bot, userId: ben.id, content: 'It\'s built.', idempotencyKey: 'sc-1',
    metadata: { kind: 'proposal', appSlug: supper.slug, appName: supper.name, issueNumber: 4 },
  }), null, 'not sent');
  const workState = require('../src/services/work-state');
  const { rows: [sc] } = await pool.query('SELECT id FROM apps WHERE slug = $1', [supper.slug]);
  await pool.query(
    `INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title) VALUES ($1, 4, $2, 'Dark mode')`, [sc.id, ben.id]);
  const { rows: [scChange] } = await pool.query(
    `INSERT INTO chat_sessions (app_id, user_id, status, linked_issues, promoted_at, check_state, checks_commit_sha, reviewed_head_sha)
     VALUES ($1, $2, 'promoted', '{4}', NOW(), 'passing', 'abc', 'abc') RETURNING id`, [sc.id, bot.id]);
  await pool.query(
    `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, build_ok, proposal_session_id)
     VALUES ($1, 4, 'live', 'ready', TRUE, $2)`, [sc.id, scChange.id]);
  const stage = async () => workState.pushesOf(pool, await workState.refresh(pool, [{ appId: sc.id, issueNumber: 4 }]));
  await stage();
  await pool.query(`UPDATE chat_sessions SET status = 'merged', merged_at = NOW(), live_at = NOW() WHERE id = $1`, [scChange.id]);
  await stage();
  const { rows: benRang } = await pool.query('SELECT detail FROM notifications WHERE user_id = $1 ORDER BY id', [ben.id]);
  assert.deepEqual(moments(benRang), ['ready/ready_group:Supper Club', 'live/live:Supper Club']);

  await t.test('"it\'s built" waits until the change is ready to try, and is said once per approval round', async () => {
    const rules = require('../src/workflow/rules/bot-readiness.ts');
    // A change Homeroom bot put up for request `issue` on `slug`, its checks still running.
    const upFor = async (slug, issue, title, { firstVersion = false } = {}) => {
      const { rows: [app] } = await pool.query('SELECT id, slug, name FROM apps WHERE slug = $1', [slug]);
      await pool.query(
        `INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id, issue_title, first_version) VALUES ($1, $2, $3, $4, $5)`,
        [app.id, issue, maya.id, title, firstVersion],
      );
      const { rows: [change] } = await pool.query(
        `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at, check_state)
         VALUES ($1, $2, $3, 'promoted', $4, NOW(), 'pending') RETURNING id`,
        [app.id, bot.id, `bot/${slug}-${issue}`, title],
      );
      const { rows: [run] } = await pool.query(
        `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id)
         VALUES ($1, $2, 'live', 'ready', $3) RETURNING id`,
        [app.id, issue, change.id],
      );
      return { app, change, run };
    };
    // Review A3: whether it is ready to try is its stored work state's
    // (services/work-state.js), refreshed here as the trigger's marks would
    // within seconds (with its pushes and bells, as the drain publishes
    // them); the bot's change machine and its card read that row.
    const readyNow = async (change) => {
      await workState.pushesOf(pool, await workState.refresh(pool, [{ sessionId: change.id }]));
      return rules.readyToTry((await workState.forChanges(pool, [change.id], { ensure: false })).get(change.id));
    };
    const count = async () => (await pool.query('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1', [maya.id])).rows[0].n;
    const rangSince = async (before) => moments((await pool.query(
      'SELECT detail FROM notifications WHERE user_id = $1 ORDER BY id OFFSET $2', [maya.id, before])).rows);

    // 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): an ordinary request's
    // "it's built" is no message in her chat with the bot. Its stage rings
    // her once, when it is up for a vote with its checks passed
    // (services/work-state.js bellPushes).
    {
      const { app, change, run } = await upFor(plantPal.slug, 9, 'Water reminders');
      const before = await count();
      const told = await dm.relayIssuePost({
        pool, app, issueNumber: 9, kind: 'proposal', runId: run.id, postId: 501, bot,
        dm: { link: 'https://x/#app/plant-pal/dev/proposals/1', sessionId: change.id },
      });
      assert.deepEqual([told.quiet, told.messageId, told.username], [true, null, maya.username], 'nothing in her chat');
      assert.equal(await dm.untaggedRequester(pool, { appId: app.id, issueNumber: 9, bot, told }), maya.username,
        'and the post on the request does not tag her instead');
      const stage = async () => workState.pushesOf(pool, await workState.refresh(pool, [{ appId: app.id, issueNumber: 9 }]));
      await stage();
      assert.deepEqual(await rangSince(before), [], 'the change went up with its checks still running: nothing yet');
      await pool.query(`UPDATE chat_sessions SET check_state = 'passing' WHERE id = $1`, [change.id]);
      assert.equal(await readyNow(change), true);
      const ready = await dm.tellReady(pool, change.id, { epoch: 0, deps: { bot, domain: 'x' } });
      assert.equal(ready?.messageId ?? null, null, 'no ready card in her chat');
      await stage();
      await stage();
      assert.deepEqual(await rangSince(before), ['ready/ready:Plant Pal'], 'one ring, when it was ready');
    }

    // A first version still hears it in its maker's chat (it has no request
    // page yet), and the card's rules are unchanged.
    await project('fern-log', 'Fern Log', [maya]);
    const { app, change, run } = await upFor('fern-log', 1, 'First version', { firstVersion: true });
    const before = await count();
    const told = await dm.relayIssuePost({
      pool, app, issueNumber: 1, kind: 'proposal', runId: run.id, postId: 502, bot,
      dm: { link: 'https://x/#app/fern-log/dev/proposals/1', sessionId: change.id },
    });
    assert.deepEqual([told.deferred, told.messageId, told.username], [true, null, maya.username],
      'the change went up with its checks still running: nothing yet');
    assert.equal(await dm.untaggedRequester(pool, { appId: app.id, issueNumber: 1, bot, told }), maya.username,
      'and the post on the request does not tag her instead');
    // Whether it is ready is its stored work state's (review A3), which the
    // bot's change machine reads (src/workflow/bot-change/); the card is
    // tellReady's to send once it has.
    assert.equal(await readyNow(change), false, 'still pending: not ready');

    await pool.query(`UPDATE chat_sessions SET check_state = 'passing' WHERE id = $1`, [change.id]);
    assert.equal(await readyNow(change), true, 'a first version going live without a vote is ready to try');
    const ready = await dm.tellReady(pool, change.id, { epoch: 0, deps: { bot, domain: 'x' } });
    assert.ok(ready?.messageId, 'checks passed: ready to try');
    const { rows: [msg] } = await pool.query('SELECT idempotency_key, metadata FROM conversation_messages WHERE id = $1', [ready.messageId]);
    assert.equal(msg.idempotency_key, `hrbot-ready-${change.id}-0`);
    assert.equal(msg.metadata.homeroomBot.kind, 'proposal');
    const again = await dm.tellReady(pool, change.id, { epoch: 0, deps: { bot, domain: 'x' } });
    assert.equal(again.duplicate, true, 'a second verdict on the same round says nothing new');
    // trace-bot-notes bug 1: the DM went out and its process ended before
    // it was recorded. The retry finds it sent and records it now (the
    // activity card reads the record), saying nothing new.
    const recorded = () => pool.query(`SELECT 1 FROM homeroom_bot_dm_messages WHERE message_id = $1 AND kind = 'proposal'`, [ready.messageId]);
    assert.equal((await recorded()).rowCount, 1);
    await pool.query('DELETE FROM homeroom_bot_dm_messages WHERE message_id = $1', [ready.messageId]);
    const retried = await dm.tellReady(pool, change.id, { epoch: 0, deps: { bot, domain: 'x' } });
    assert.deepEqual([retried.duplicate, retried.messageId], [true, ready.messageId]);
    assert.equal((await recorded()).rowCount, 1, 'recorded by the retry');
    assert.deepEqual(await rangSince(before), ['ready/ready_first:Fern Log'], 'one ring, when it was ready');

    // Approvals were cleared (it changed): ready again is news again.
    await pool.query('UPDATE chat_sessions SET approval_epoch = approval_epoch + 1 WHERE id = $1', [change.id]);
    assert.deepEqual(await dm.tellReady(pool, change.id, { epoch: 0, deps: { bot, domain: 'x' } }), { stale: true, notUp: true },
      'the epoch it was decided for moved on: nothing sent, and the machine decides again');
    const next = await dm.tellReady(pool, change.id, { epoch: 1, deps: { bot, domain: 'x' } });
    assert.ok(next?.messageId && !next.duplicate && next.messageId !== ready.messageId);
    // A retry (or an admin's) after it merged or closed says nothing: no
    // ready card, no Approve, the chip not moved back from Live.
    await pool.query(`UPDATE chat_sessions SET status = 'merged', live_at = COALESCE(merged_at, NOW()) WHERE id = $1`, [change.id]);
    assert.deepEqual(await dm.tellReady(pool, change.id, { epoch: 1, deps: { bot, domain: 'x' } }), { stale: true, notUp: true },
      'merged: not ready, whatever its row said a moment ago');
    assert.equal(await readyNow(change), false);
    assert.deepEqual(await dm.tellReady(pool, change.id, { epoch: 1, deps: { bot, domain: 'x' } }), { stale: true, notUp: true });
    await pool.query(`UPDATE chat_sessions SET status = 'promoted' WHERE id = $1`, [change.id]);

    // Its preview will not start: while it is tried again that is quiet (one
    // story: no bell, no push), and never "ready".
    await pool.query(`UPDATE chat_sessions SET check_state = 'error' WHERE id = $1`, [change.id]);
    assert.equal(await readyNow(change), false);
    const stuck = await dm.noteChangeStopped(pool, change.id, { deps: { bot } });
    const { rows: [stuckMsg] } = await pool.query('SELECT content FROM conversation_messages WHERE id = $1', [stuck.messageId]);
    assert.match(stuckMsg.content, /its preview didn't start, so it isn't ready to try yet/);
    const { rows: quiet } = await pool.query('SELECT 1 FROM notifications WHERE conversation_message_id = $1', [stuck.messageId]);
    assert.equal(quiet.length, 0, 'a retry is quiet: only a give-up rings');
  });

  await t.test('#5582: a plan names its request, from the requester row or Homeroom\'s copy', async () => {
    const { rows: [app] } = await pool.query('SELECT id, slug, name FROM apps WHERE slug = $1', [plantPal.slug]);
    const N = loadBell();
    const rowView = (detail) => N._rowView({
      id: 1, createdAt: AT, readAt: null, kind: 'build_needs_you', detail,
      conversationId: 7, conversationKind: 'direct', sourceUsername: 'homeroom_bot',
    });
    // 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): a complicated plan on
    // an existing project is said on its request's page, not in her chat
    // with the bot. Its stage rings her bell (services/work-state.js
    // bellPushes), which names the request as the message did.
    const planWaits = async (issue) => {
      const { rows: [run] } = await pool.query(
        `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, awaiting_go_at)
         VALUES ($1, $2, 'live', 'ready', NOW()) RETURNING id`,
        [app.id, issue],
      );
      const changed = await workState.refresh(pool, [{ appId: app.id, issueNumber: issue }]);
      assert.deepEqual([changed[0].state.stage, changed[0].state.why, changed[0].bell], ['waiting_for_you', 'plan', 'needs_you']);
      await workState.pushesOf(pool, changed);
      const { rows: [ring] } = await pool.query(
        `SELECT detail, conversation_message_id FROM notifications WHERE user_id = $1 AND kind = 'build_needs_you'
          ORDER BY id DESC LIMIT 1`, [maya.id],
      );
      assert.equal(ring.conversation_message_id, null, 'no message behind it');
      return { run, ring };
    };

    // No title anywhere, not even on GitHub (no repo): the row still reads
    // "Request #N".
    await pool.query('INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id) VALUES ($1, 12, $2)', [app.id, maya.id]);
    const { ring: bareRing } = await planWaits(12);
    assert.equal(notifyCopy.parseBotDetail(bareRing.detail).requestTitle, '');
    const bareView = rowView(bareRing.detail);
    assert.deepEqual([bareView.segments[0].v, bareView.appLine], ['Request #12', 'Plant Pal · Homeroom bot'],
      'untitled, as the number said');

    // A requester row that kept no title, and Homeroom's own copy of the
    // request it falls back to.
    await pool.query('INSERT INTO homeroom_bot_requesters (app_id, issue_number, user_id) VALUES ($1, 11, $2)', [app.id, maya.id]);
    await pool.query(
      `INSERT INTO issues (app_id, github_issue_number, title, created_by) VALUES ($1, 11, 'Show who was active this week on the hub', $2)`,
      [app.id, maya.id],
    );
    const { rows: [run] } = await pool.query(
      `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict) VALUES ($1, 11, 'live', 'ready') RETURNING id`,
      [app.id],
    );
    assert.deepEqual(await dm.sendPlanCard(pool, {
      app: { id: app.id, slug: app.slug, name: app.name }, issueNumber: 11, runId: run.id, bot,
      plan: { bullets: ['Add a who-was-active panel to the hub', 'Keep it to members'], complicated: true },
    }), { messageId: null, stop: 'on_request' }, 'the plan is not sent to her chat: it waits on its request');
    const { ring } = await planWaits(11);
    const detail = notifyCopy.parseBotDetail(ring.detail);
    assert.deepEqual([detail.moment, detail.said, detail.requestTitle],
      ['needs_you', 'plan', 'Show who was active this week on the hub'],
      'the title Homeroom stores reaches the bell');
    const view = rowView(ring.detail);
    assert.deepEqual([view.label, view.segments[0].v, view.appLine],
      ['Plan to approve', 'Show who was active this week on the hub', 'Plant Pal · #11 · Homeroom bot'],
      'the bell names the request, with the number beside the project under it');
  });
});

test('WP-F: a merged change is "live" when the machine says it is, and a stop says which one', async () => {
  const pool = { async query() { return { rows: [] }; } };
  const said = async (moment, metadata) => {
    const d = notifyCopy.parseBotDetail(await dm.notificationDetail(pool, moment, { appName: 'Plant Pal', ...metadata }));
    return `${d.moment}/${d.said}`;
  };
  assert.equal(await said('live', { live: true }), 'live/live');
  assert.equal(await said('live', { live: false }), 'live/live_soon');
  assert.equal(await said('live', { live: true, firstVersion: true }), 'live/live_first');
  assert.equal(await said('live', { live: false, firstVersion: true }), 'live/live_first_soon');
  assert.equal(await said('live', {}), 'live/live', 'a message from before the field keeps its words');
  for (const [kind, moment] of [['build_failed', 'stopped/build_other'], ['blocked', 'needs_you/blocked'], ['person', 'needs_you/decide'],
    ['empty', 'needs_you/empty'], ['first_version_failed', 'stopped/first_failed'], ['preview_failed', 'stopped/needs_look'],
    ['needs_look', 'stopped/needs_look']]) {
    assert.equal(dm.momentOf({ kind }), 'stopped', kind);
    assert.equal(await said('stopped', { kind }), moment, kind);
  }
  // A sender that names the variant is taken at its word.
  assert.equal(await said('stopped', { kind: 'build_failed', said: 'build_time' }), 'stopped/build_time');
  // Every moment rings as its kind, by its new name or its old one.
  assert.deepEqual(['needs_you', 'question', 'ready', 'stopped', 'on_hold', 'held', 'live'].map((m) => dm.BUILD_KINDS[m]),
    ['build_needs_you', 'build_needs_you', 'build_ready', 'build_stopped', 'build_stopped', 'build_stopped', 'build_live']);
  // The chat chip moves to Live when the change is live, not on the merge:
  // the merge-followups machine tells the bot's change machine only once it
  // is live (machine.ts toLive's write), whose work asks for the DM, so the
  // DM says live and marks the chat live at once.
  const src = fs.readFileSync(require.resolve('../src/services/homeroom-bot-dm.js'), 'utf8');
  const merged = src.slice(src.indexOf('async function noteProposalMerged('), src.indexOf('// ── A person writing to the bot'));
  assert.match(merged, /const live = true;\n {2}\/\/ B9: [^\n]*\n {2}await noteChatLive\(pool, run, deps\);/);
  const machine = fs.readFileSync(require.resolve('../src/workflow/merge-followups/machine.ts'), 'utf8');
  const toLive = machine.slice(machine.indexOf('function toLive('), machine.indexOf('function lineInput('));
  assert.match(toLive, /writes\.push\(toBotChange\(d\.sessionId, 'Live'\)\);/);
  const services = fs.readFileSync(require.resolve('../src/workflow/bot-change/services.ts'), 'utf8');
  assert.match(services, /\[WORK\.liveDm\]: \{[\s\S]*?legacy\('services\/homeroom-bot-dm'\)\.noteProposalMerged\(pool, \{ id: Number\(input\.sessionId\) \}/);
});
