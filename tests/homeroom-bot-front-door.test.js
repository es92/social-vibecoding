'use strict';

// B8: one front door. A request asked for on the platform (Suggest an improvement)
// goes to Homeroom bot as one filed in its chat does: recorded as the
// asker's, in their words, first in its queue, followed from its stored work
// state (no card in their DM since 5 Nov 2026, docs/plans/bot-one-model.md
// step 4), and the confirmation says how long it usually takes. Only members
// file one.
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/homeroom-bot-front-door.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
  || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('B8: Suggest an improvement is gated on membership and hands its request to the bot', () => {
  const route = read('src/routes/feedback.js');
  assert.match(route, /const join = await communities\.appNeedsJoin\(pool, appSlug, req\.user\);\s*if \(join\) return res\.status\(403\)\.json\(join\);/);
  assert.ok(route.indexOf('appNeedsJoin') < route.indexOf('github.createIssue(issueOwner'), 'before anything is filed');
  assert.match(route, /noteRequestFiled\(pool, \{\s*app: appContext, user: req\.user, issueNumber: issue\.number, title, askedText: description\.trim\(\),/);
  assert.match(route, /\.\.\.\(homeroomBot \? \{ homeroomBot \} : \{\}\),/);
  const convs = read('src/routes/conversations.js');
  assert.match(convs, /router\.post\('\/api\/conversations\/homeroom-bot', botChatOpenLimiter, sameOriginBrowserOnly,/);
});

// #5757: a request sent to Homeroom itself went to nobody: the platform
// branch of the route filed it and answered, but never handed it to the bot,
// so no card arrived in the person's chat. It now takes the same hand-off the
// app branch does, against the platform's own app row.
test('#5757: a request to Homeroom itself is handed to Homeroom bot, with its confirmation', () => {
  const route = read('src/routes/feedback.js');
  const platform = route.slice(route.indexOf('platformApp = (await findAppByRepo(pool, issueOwner, issueRepo))'));
  assert.ok(platform.length > 0, 'the platform branch resolves the platform app row by repo');
  assert.match(platform, /noteRequestFiled\(pool, \{\s*app: \{ id: platformApp\.id, slug: platformApp\.slug, name: 'Homeroom' \},\s*user: req\.user, issueNumber: issue\.number, title, askedText: description\.trim\(\),/);
  assert.match(platform, /Object\.assign\(homeroomBot, \{ canFix, appSlug: platformApp\.slug, issueNumber: issue\.number \}\);/);
  // Both confirmations carry the bot's answer: the app branch's and the platform branch's.
  assert.equal(route.match(/\.\.\.\(homeroomBot \? \{ homeroomBot \} : \{\}\),/g).length, 2);
  // The lookup is best effort: a repo that is not an app row here (not
  // self-hosted), or a lookup that throws, leaves the confirmation as it was
  // rather than failing a request that is already filed.
  assert.match(platform, /platformApp = \(await findAppByRepo\(pool, issueOwner, issueRepo\)\) \|\| null;\s*\} catch \(err\) \{\s*log\.warn\('feedback', 'Platform request destination unavailable', \{ message: err\.message \}\);\s*\}/);
});

test('B8: the doors that open the chat with Homeroom bot, and what they are called', () => {
  // The mark menu's Build it now row left with its Agent chats section
  // (#4729); building it is the hub's ⋯ Build it now, which opens a new chat
  // with Homeroom bot about the project.
  assert.doesNotMatch(read('frontend/src/features/app-context/app-context-sheet.tsx'), /improve-row-new-session|app-menu-sessions/);
  const row = read('frontend/src/features/dev-board/actions-row.tsx');
  assert.ok(row.indexOf('data-plus="issue"') < row.indexOf('data-plus="new-change"'), 'Suggest an improvement leads the hub\'s ⋯');
  assert.match(row, /title=\{t\('project:menu\.build\.title'\)\}\s+sub=\{t\('project:menu\.build\.sub'\)\}/);
  assert.deepEqual(['title', 'sub'].map((part) => require('./lib/platform-i18n').message(`project:menu.build.${part}`)),
    ['Build it now', 'With a coding agent, then ask for approval']);
  assert.match(row, /data-plus="new-change"[\s\S]{0,300}?onClick=\{\(\) => \{ callAppView\('_closePlusMenu'\); void Improve\.startSession\(\); \}\}/);
  assert.match(read('frontend/src/features/improve/improve-controller.js'),
    /startSession\(\) \{[\s\S]{0,200}?`#workshop\/new\?project=\$\{encodeURIComponent\(slug\)\}`\s*: '#workshop\/new';/);
  // The tour no longer sends a newcomer to the menu's Build it now
  // (first-session run-through, 5 Oct 2026). The hub's ⋯ still offers it,
  // above.
  assert.match(read('frontend/src/features/home/tour/tour-steps.ts'), /body: 'onboarding:tour\.step\.menuActions\.body',/);
  assert.equal(require('./lib/platform-i18n').message('onboarding:tour.step.menuActions.body'),
    'Change something in any of your apps or in Homeroom itself. Start building it or share a request for someone in the community to pick up.');
  assert.doesNotMatch(read('frontend/src/features/home/tour/tour-steps.ts'), /tap Build it now/);
  assert.doesNotMatch(JSON.stringify(JSON.parse(read('frontend/locales/en/onboarding.json'))), /tap Build it now/);
  // The made screen's plan card is the door after a new project (the
  // retired create dialog's "Open chat" was before it).
  assert.match(read('frontend/src/features/first-session/made.tsx'), /data-first-session-plan-chat=""[^>]*>\s*\{t\('onboarding:firstSession\.made\.goToChat'\)\}/);
  assert.equal(require('./lib/platform-i18n').message('onboarding:firstSession.made.goToChat'), 'Go to chat');
  const store = read('frontend/src/features/messages/store.ts');
  assert.match(store, /openBot: \(reference\?: BotDoorReference \| null\) => \{ void openBot\(reference\); \},/);
  // B8, 14 Nov 2026: Ask for changes opens the thread about the change, or
  // a new chat carrying it (tests/ask-for-changes-attach.test.js): the door
  // never opens Main Chat, which is gone, nor the Share item dialog.
  const door = store.slice(store.indexOf('export async function openBot('), store.indexOf('export async function openBotRequest('));
  assert.match(door, /goBotAddress\(botNewAddress\(\{ project: slug \}\)\);/);
  assert.doesNotMatch(door, /pendingShare|openBotTab\(null\)/);
  // (The four starters' pages said the same; they were deleted with the
  // create dialog, tests/app-templates.test.js.)
});

test('B8: filing, against the full PostgreSQL schema', { timeout: 180000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check');
    return;
  }
  const name = `hrbot_door_${crypto.randomBytes(6).toString('hex')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(DSN); url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: String(url), max: 4 });
  // A request handed to the bot is owed a look by its bot-request instance:
  // the workflow runtime runs here, on this database, its pipeline only (no
  // timers, no work).
  const platform = require('../src/workflow/platform.ts');
  require('../src/db/pool').getPool = () => pool;
  t.after(async () => {
    await platform.stopWorkflow();
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  await pool.query(read('src/db/schema.sql'));
  await platform.startWorkflow({ databaseUrl: String(url), dataEncryptionKey: 'synthetic-key', wfPoolMax: 4, wfSlots: 2 }, { loops: false });
  const until = async (check, what) => {
    for (let i = 0; i < 200; i += 1) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`timed out waiting: ${what}`);
  };
  const dm = require('../src/services/homeroom-bot-dm');
  const communities = require('../src/services/communities');
  const user = async (username, extra = {}) => (await pool.query(
    `INSERT INTO users (username, password, has_platform_access, is_synthetic, is_admin) VALUES ($1, 'x', $4, $2, $3)
     RETURNING id, username, is_synthetic AS "isSynthetic", is_admin AS "isAdmin", has_platform_access AS "hasPlatformAccess"`,
    [username, !!extra.synthetic, !!extra.admin, extra.access !== false],
  )).rows[0];
  await user('homeroom_bot', { synthetic: true });
  const maya = await user('maya');
  // Homeroom has not let Sam in yet, so the bot does not work for him.
  const sam = await user('sam', { access: false });
  const boss = await user('boss', { admin: true });
  const project = async (slug, label) => {
    const { rows: [inserted] } = await pool.query(
      `INSERT INTO apps (name, slug, status, created_by, view_visibility, collab_visibility)
       VALUES ($1, $2, 'running', $3, 'public', 'public') RETURNING id`,
      [label, slug, maya.id],
    );
    const app = (await pool.query('SELECT id, slug, name, community_id FROM apps WHERE id = $1', [inserted.id])).rows[0];
    await pool.query('INSERT INTO community_members (community_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [app.community_id, maya.id]);
    return app;
  };
  const plantPal = await project('plant-pal', 'Plant Pal');
  const quiet = await project('quiet-notes', 'Quiet notes');
  const set = (key, value) => pool.query(
    `INSERT INTO platform_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value],
  );
  // The bot builds on every project but a paused one: Quiet notes is paused.
  await set('homeroom_bot_mode', 'live');
  await set('homeroom_bot_paused_apps', JSON.stringify(['quiet-notes']));
  // One read per project, as this story was written for (the default is
  // three): #20 waits behind #12's read.
  await set('homeroom_bot_reads_per_app', '1');

  await t.test('only a member files a request; an admin always may', async () => {
    const refused = await communities.appNeedsJoin(pool, 'plant-pal', sam);
    assert.equal(refused.code, 'join_required');
    assert.deepEqual(refused.app, { slug: 'plant-pal', name: 'Plant Pal' });
    assert.equal(await communities.appNeedsJoin(pool, 'plant-pal', maya), null);
    assert.equal(await communities.appNeedsJoin(pool, 'plant-pal', boss), null);
    assert.equal(await communities.appNeedsJoin(pool, 'nowhere', sam), null, 'a missing app is the route\'s own 404');
  });

  await t.test('on a project the bot builds on, it goes to the bot first, in her words, followed in her tray', async () => {
    const out = await dm.noteRequestFiled(pool, {
      app: plantPal, user: maya, issueNumber: 12, title: 'Weekly reminder', askedText: 'Remind me to water on Sundays',
    });
    assert.deepEqual(out, { botWillBuild: true, typicalMinutes: dm.TYPICAL_BUILD_MINUTES });
    const { rows: [mine] } = await pool.query(
      'SELECT user_id, issue_title, asked_text FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 12', [plantPal.id],
    );
    assert.deepEqual(mine, { user_id: maya.id, issue_title: 'Weekly reminder', asked_text: 'Remind me to water on Sundays' });
    const { rows: [queued] } = await pool.query(
      'SELECT priority, reason, payer_user_id FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 12', [plantPal.id],
    );
    assert.deepEqual(queued, { priority: 0, reason: 'asked', payer_user_id: maya.id });
    const { rows: cards } = await pool.query(
      `SELECT m.content, m.metadata FROM homeroom_bot_dm_messages d JOIN conversation_messages m ON m.id = d.message_id
        WHERE d.user_id = $1 AND d.app_id = $2 AND d.issue_number = 12 AND d.kind = 'activity'`,
      [maya.id, plantPal.id],
    );
    // 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): a request's news is
    // no longer sent to her DM with the bot, so filing through the form
    // leaves no activity card there. She follows it from its stored work
    // state (the Messages list's bot row and the Homeroom bot tab).
    assert.equal(cards.length, 0, 'no card in her chat with the bot');
    // Nothing else runs on Plant Pal: the lane grants it the project's read
    // at once (its row started), and the bot is reading it.
    await until(async () => (await pool.query(
      'SELECT started_at FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 12', [plantPal.id],
    )).rows[0]?.started_at != null, 'its read granted');
    // Followed in her tray: the request's stored work state is hers, and reads
    // it; its page's `bot` is read off the same row (work-state.js botWorkOf).
    const ws = require('../src/services/work-state');
    await ws.refresh(pool, [{ appId: plantPal.id, issueNumber: 12 }]);
    const [row12] = await ws.forItems(pool, [{ appId: plantPal.id, issueNumber: 12 }]);
    assert.equal(ws.botWorkOf(row12).what, 'reading', 'the bot has it, and reads it');
    const tracked = (await ws.forRequester(pool, maya.id)).find((s) => s.kind === 'request' && s.ref === 12);
    assert.ok(tracked, 'her request has a stored work state');
    assert.deepEqual([tracked.appId, tracked.stage], [plantPal.id, 'reading']);
  });

  await t.test('elsewhere it goes to the group; and nothing for somebody the bot does not talk to', async () => {
    assert.deepEqual(await dm.noteRequestFiled(pool, { app: quiet, user: maya, issueNumber: 3, title: 'Tags', askedText: 'Tags please' }),
      { botWillBuild: false });
    const { rows: [mine] } = await pool.query('SELECT asked_text FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 3', [quiet.id]);
    assert.equal(mine.asked_text, 'Tags please', 'still recorded as hers, for when it does');
    assert.equal(await dm.noteRequestFiled(pool, { app: plantPal, user: sam, issueNumber: 13, title: 'x', askedText: 'y' }), null);
  });

  await t.test('B8: a request\'s page asks the bot to build it: once, first in line, paid by whoever asked', async () => {
    const live = { id: plantPal.id, slug: plantPal.slug, name: plantPal.name };
    assert.deepEqual(await dm.botDoorFor(pool, live, maya), { typicalMinutes: dm.TYPICAL_BUILD_MINUTES });
    assert.equal(await dm.botDoorFor(pool, quiet, maya), null, 'not where it does not build');
    assert.equal(await dm.botDoorFor(pool, live, sam), null, 'nor for somebody it does not talk to');

    const asked = await dm.askBotToBuild(pool, { app: live, user: maya, issueNumber: 20 });
    assert.deepEqual(asked, { ok: true, typicalMinutes: dm.TYPICAL_BUILD_MINUTES, mine: true });
    const { rows: [q] } = await pool.query(
      'SELECT priority, reason, requested_by, payer_user_id FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 20', [plantPal.id],
    );
    assert.deepEqual(q, { priority: 0, reason: 'asked', requested_by: maya.id, payer_user_id: maya.id });
    const { rows: [mine] } = await pool.query('SELECT user_id FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = 20', [plantPal.id]);
    assert.equal(mine.user_id, maya.id, 'nobody was recorded for it, so it is hers now');
    // Plant Pal's one read is #12's: #20 waits its turn.
    const ws = require('../src/services/work-state');
    await ws.refresh(pool, [{ appId: plantPal.id, issueNumber: 20 }]);
    const [row20] = await ws.forItems(pool, [{ appId: plantPal.id, issueNumber: 20 }]);
    assert.equal(ws.botWorkOf(row20).what, 'queued', 'waiting for a builder, it is the bot\'s already');
    const again = await dm.askBotToBuild(pool, { app: live, user: maya, issueNumber: 20 });
    assert.deepEqual([again.ok, again.status, again.code], [false, 409, 'already_building']);
    assert.deepEqual([...(await dm.askersOf(pool, plantPal.id, [20, 21]))], [[20, { username: 'maya', userId: maya.id }]]);

    assert.equal((await dm.askBotToBuild(pool, { app: quiet, user: maya, issueNumber: 4 })).code, 'not_building');
    assert.equal((await dm.askBotToBuild(pool, { app: live, user: sam, issueNumber: 21 })).status, 403);
  });

  await t.test('#4530: not while the bot waits on an answer there; once somebody answers, or edits the request, it goes', async () => {
    const live = { id: plantPal.id, slug: plantPal.slug, name: plantPal.name, repo_url: 'https://github.com/usernode-bot/plant-pal' };
    const { rows: [homeroomBot] } = await pool.query("SELECT id FROM users WHERE username = 'homeroom_bot'");
    // The bot asked on the request at 9:02, as live.post leaves it: its row,
    // its GitHub comment's id and its line in the discussion.
    const askedOn = async (n) => {
      const { rows: [line] } = await pool.query(
        `INSERT INTO chat_messages (app_id, user_id, content, msg_type, thread_type, thread_ref, created_at)
         VALUES ($1, $2, 'Which days should it remind you on?', 'message', 'issue', $3, '2026-10-09T09:02:00Z') RETURNING id`,
        [plantPal.id, homeroomBot.id, n],
      );
      await pool.query(
        `INSERT INTO homeroom_bot_posts (app_id, issue_number, kind, created_at, github_comment_id, thread_message_id)
         VALUES ($1, $2, 'question', '2026-10-09T09:02:00Z', $3, $4)`,
        [plantPal.id, n, 9000 + n, line.id],
      );
      return line.id;
    };
    const own = (n) => ({ id: 9000 + n, author: 'usernode-bot[bot]', body: 'Which days?', createdAt: '2026-10-09T09:02:01Z' });
    const github = (comments, updatedAt = '2026-10-09T09:02:02Z') => ({
      isEnabled: () => true,
      parseGithubUrl: require('../src/services/github').parseGithubUrl,
      async fetchPublicIssue(_o, _r, n) { return { issue: { number: n, state: 'open', updatedAt } }; },
      async fetchIssueComments() { return { comments, truncated: false }; },
      async getBotUsername() { return 'usernode-bot'; },
    });
    const ask = (n, gh) => dm.askBotToBuild(pool, { app: live, user: maya, issueNumber: n, deps: { github: gh } });
    const queued = async (n) => (await pool.query(
      'SELECT reason FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = $2', [plantPal.id, n],
    )).rows.map((r) => r.reason);

    const line = await askedOn(30);
    const refused = await ask(30, github([own(30)]));
    assert.deepEqual([refused.ok, refused.status, refused.code], [false, 409, 'awaiting_reply']);
    assert.equal(refused.error, dm.WAITING_TEXT.question);
    assert.match(refused.error, /waiting for an answer/);
    assert.deepEqual(await queued(30), [], 'nothing is queued, so the question is not asked again');
    // The request list knows it too, for the card.
    const waits = await dm.botWaitingByIssue(pool, plantPal.id, [{ number: 30, updatedAt: '2026-10-09T09:02:02Z' }, { number: 20 }]);
    assert.deepEqual([...waits], [[30, { kind: 'question', messageId: line }]]);

    // Answered on the GitHub issue only.
    const there = await ask(30, github([own(30), { id: 9100, author: 'maya-gh', body: 'Sundays', createdAt: '2026-10-09T09:10:00Z' }]));
    assert.equal(there.ok, true);
    assert.deepEqual(await queued(30), ['asked']);

    // Answered in the discussion: GitHub is not even read.
    await askedOn(31);
    await pool.query(
      `INSERT INTO chat_messages (app_id, user_id, content, msg_type, thread_type, thread_ref, created_at)
       VALUES ($1, $2, 'Sundays', 'message', 'issue', 31, '2026-10-09T09:10:00Z')`,
      [plantPal.id, maya.id],
    );
    const unread = { isEnabled: () => true, parseGithubUrl: require('../src/services/github').parseGithubUrl,
      async fetchPublicIssue() { throw new Error('not read'); }, async fetchIssueComments() { throw new Error('not read'); } };
    assert.equal((await ask(31, unread)).ok, true);

    // The request edited since the question (its updated_at, past every comment).
    await askedOn(32);
    assert.equal((await ask(32, github([own(32)], '2026-10-09T09:40:00Z'))).ok, true);
  });

  await t.test('how long it usually takes is the median of its own record, once there is enough of it', async () => {
    assert.equal(await dm.typicalMinutes(pool), dm.TYPICAL_BUILD_MINUTES, 'too little record');
    for (const minutes of [4, 5, 6, 12, 30]) {
      const { rows: [s] } = await pool.query(
        `INSERT INTO chat_sessions (app_id, user_id, branch_name, status, session_title, promoted_at)
         VALUES ($1, $2, $3, 'promoted', 'x', NOW()) RETURNING id`,
        [plantPal.id, maya.id, `b-${minutes}`],
      );
      await pool.query(
        `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, proposal_session_id, created_at, duration_ms)
         VALUES ($1, $2, 'live', 'ready', $3, NOW() - make_interval(mins => $4), 0)`,
        [plantPal.id, 100 + minutes, s.id, minutes],
      );
    }
    assert.equal(await dm.typicalMinutes(pool), 6);
  });

  // #6399: #6351's hand-back reason named a limit Homeroom lifted on 6 Nov
  // 2026 (it could not read a plan a person posted). Its card offers a read
  // again, which queues one read paid by that person; any other reason is
  // refused, because the page that offered it was out of date.
  await t.test('#6399: a hand-back reason a release lifted offers one read again, and only that reason does', async () => {
    const live = { id: plantPal.id, slug: plantPal.slug, name: plantPal.name };
    const stale = 'A design decision: the new look exists only in evan\'s version 3 plan, which cannot be read here.';
    const filed = async (n, at) => {
      await pool.query(
        `INSERT INTO issues (app_id, github_issue_number, title, status, created_at)
         VALUES ($1, $2, 'Design: the bot page', 'open', '2026-11-05T10:00:00Z')`,
        [plantPal.id, n],
      );
      await pool.query(
        `INSERT INTO homeroom_bot_runs (app_id, issue_number, mode, verdict, reason, created_at)
         VALUES ($1, $2, 'live', 'person', $3, $4)`,
        [plantPal.id, n, stale, at],
      );
    };
    await filed(40, '2026-11-05T11:19:00Z');
    const again = await dm.askBotToBuild(pool, { app: live, user: maya, issueNumber: 40, readAgain: true });
    assert.equal(again.ok, true);
    const { rows } = await pool.query(
      'SELECT reason, requested_by, payer_user_id FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 40', [plantPal.id],
    );
    assert.deepEqual(rows, [{ reason: 'read_again', requested_by: maya.id, payer_user_id: maya.id }],
      'one read, first in line, paid by the person who asked');

    // The same words given after the fix: the reason is current, not out of date.
    await filed(41, '2026-11-06T14:00:00Z');
    const refused = await dm.askBotToBuild(pool, { app: live, user: maya, issueNumber: 41, readAgain: true });
    assert.deepEqual([refused.ok, refused.status, refused.code], [false, 409, 'not_outdated']);
    const { rows: nothing } = await pool.query(
      'SELECT 1 FROM homeroom_bot_queue WHERE app_id = $1 AND issue_number = 41', [plantPal.id],
    );
    assert.equal(nothing.length, 0, 'nothing is queued for a reason that is not out of date');
  });
});
