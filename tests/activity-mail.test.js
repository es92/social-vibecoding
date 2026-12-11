'use strict';

// WP-E: activity mail, the email that stands in for a push a person's phone
// cannot take (src/services/activity-mail.js), its two templates, its
// one-click unsubscribe, and its own hourly budget beside sign-in codes'.
//
// Run with: node --test tests/activity-mail.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const activityMail = require('../src/services/activity-mail');
const templates = require('../src/services/mail/templates');
const rateLimit = require('../src/services/mail/rate-limit');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// A pool that answers the reads emailIfNoPush makes.
function fakePool({ user = null, phones = 0 } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });
      if (/FROM users WHERE id/.test(sql)) return { rows: user ? [user] : [] };
      if (/FROM mobile_push_registrations/.test(sql)) return { rows: phones ? [{ '?column?': 1 }] : [] };
      if (/FROM notifications n/.test(sql)) return { rows: [] };
      if (/UPDATE users SET activity_email = FALSE/.test(sql)) return { rowCount: 1, rows: [] };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

const CONFIRMED = { email: 'maya@example.com', email_confirmed: true, activity_email: true, is_synthetic: false };

test('the unsubscribe token is the account\'s own, and a wrong one changes nothing', async () => {
  activityMail.init({ sessionSecret: 'k1' });
  const token = activityMail.unsubscribeToken(7);
  assert.match(token, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(activityMail.tokenMatches(7, token), true);
  assert.equal(activityMail.tokenMatches(8, token), false, 'another account');
  assert.equal(activityMail.tokenMatches(7, token.slice(0, 31)), false, 'cut short');
  assert.equal(activityMail.unsubscribeToken(7, 'k2') === token, false, 'another secret');
  assert.match(activityMail.unsubscribeUrl(7), /\/mail\/unsubscribe\?u=7&t=[A-Za-z0-9_-]{32}$/);

  const pool = fakePool();
  assert.equal(await activityMail.turnOff(pool, { userId: 7, token: 'x'.repeat(32) }), false);
  assert.equal(pool.queries.length, 0, 'a wrong token writes nothing');
  assert.equal(await activityMail.turnOff(pool, { userId: 7, token }), true);
  assert.match(pool.queries[0].sql, /SET activity_email = FALSE/);
});

test('sent only to a confirmed address with no phone, and never once turned off', async () => {
  activityMail.init({ sessionSecret: 'k1' });
  const args = { userId: 7, kind: 'build_ready', appName: 'Run Club', appSlug: 'run-club', conversationId: 12 };
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED, phones: 1 }), args), 'push');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, email_confirmed: false } }), args), 'no_email');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, activity_email: false } }), args), 'turned_off');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, is_synthetic: true } }), args), 'no_email');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, invalid_at: new Date() } }), args), 'invalid',
    'an account marked invalid gets no activity mail (10 Dec 2026)');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED }), { ...args, kind: 'otp' }), 'off', 'only its own kinds');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED }), { ...args, kind: 'votes_owed' }), 'off',
    'the vote digest is not emailed any more (#5794)');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED }), args), 'sent');
  activityMail.init(null);
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED }), args), 'off', 'nothing before boot hands it a config');
});

test('#7043: an app slot grant is emailed even when a phone could take the push', async () => {
  activityMail.init({ sessionSecret: 'k1' });
  const args = { userId: 7, kind: 'app_slots_granted', username: 'maya', added: 2, total: 4 };
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: CONFIRMED, phones: 1 }), args), 'sent',
    'the person asked for the slots, so the phone does not stand in for this');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, activity_email: false }, phones: 1 }), args), 'turned_off',
    'turning activity emails off still wins');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, is_synthetic: true } }), args), 'no_email');
  assert.equal(await activityMail.emailIfNoPush(fakePool({ user: { ...CONFIRMED, email_confirmed: false } }), args), 'no_email');
  activityMail.init(null);
});

test('#7043: a notice is emailed only when the quota went up, and says by how much', async () => {
  activityMail.init({ sessionSecret: 'k1' });
  const sent = [];
  const real = activityMail.emailIfNoPush;
  activityMail.emailIfNoPush = async (pool, args) => { sent.push(args); return 'sent'; };
  const notice = (detail) => ({
    id: 3, user_id: 7, kind: 'app_quota_changed', detail, mailed_at: null, recent: true,
    conversation_message_id: null, app_slug: null, app_name: null, username: null, recipient_username: 'maya',
  });
  const steps = { once: (key, fn) => fn() };
  const handled = [];
  const poolWith = (row) => ({
    async query(sql) {
      if (/FROM notifications n/.test(sql)) return { rows: [row] };
      if (/UPDATE notifications SET mailed_at/.test(sql)) { handled.push(sql); return { rows: [] }; }
      throw new Error(`unexpected query: ${sql}`);
    },
  });
  try {
    assert.deepEqual(await activityMail.mailNotice(poolWith(notice('2:4')), 3, steps), { said: 'sent' });
    assert.deepEqual(sent.at(-1), { userId: 7, kind: 'app_slots_granted', username: 'maya', added: 2, total: 4 });
    const count = sent.length;
    assert.deepEqual(await activityMail.mailNotice(poolWith(notice('4:2')), 3, steps), { said: 'settled' },
      'a drop never mails');
    assert.deepEqual(await activityMail.mailNotice(poolWith(notice('4:4')), 3, steps), { said: 'settled' });
    assert.deepEqual(await activityMail.mailNotice(poolWith(notice('nonsense')), 3, steps), { said: 'settled' });
    assert.equal(sent.length, count, 'only the rise was sent');
    assert.equal(handled.length, 4, 'each is marked handled');
  } finally {
    activityMail.emailIfNoPush = real;
    activityMail.init(null);
  }
});

test('the button opens the bot\'s chat for a build, the project otherwise', () => {
  assert.match(activityMail.openUrl({ appSlug: 'run-club', conversationId: 12 }), /\/#messages\/12$/);
  assert.match(activityMail.openUrl({ appSlug: 'run-club' }), /\/app\/run-club$/);
});

test('both templates carry a one-click unsubscribe and say why they came', () => {
  const unsubscribeUrl = 'https://app.onhomeroom.com/mail/unsubscribe?u=7&t=abc';
  const ready = templates.buildMessage('build_ready', { appName: 'Run Club', url: 'https://x/#messages/12', unsubscribeUrl });
  // "One story": the push's words when the sender hands none over
  // (tests/homeroom-bot-notify-copy.test.js pins the request-titled ones).
  assert.equal(ready.subject, 'Run Club: Ready to try');
  assert.match(ready.text, /^Ready to try\. Try it, and approve it if you're happy\./);
  assert.match(ready.text, /To stop these emails: https:\/\/app\.onhomeroom\.com\/mail\/unsubscribe/);
  assert.deepEqual(ready.headers, {
    'List-Unsubscribe': `<${unsubscribeUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  assert.match(ready.html, /no phone/);
  const joined = templates.buildMessage('invite_activity', {
    appName: 'Run Club', line: '@sam joined Run Club through your invite.', url: 'https://x/app/run-club', unsubscribeUrl,
  });
  assert.equal(joined.subject, '@sam joined Run Club through your invite');
  assert.ok(joined.headers['List-Unsubscribe']);
  // #5068: the welcome hero. The pill is the first anchor (tracking index 0
  // is the payload url), "Stop these emails" sits under it, and the
  // project's name is the eyebrow.
  const anchorsIn = (html) => Array.from(
    html.matchAll(/<a\s+href="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g),
    (m) => ({ href: m[1], attrs: m[2], text: m[3] }));
  const [cta, stop] = anchorsIn(ready.html);
  assert.equal(cta.href, 'https://x/#messages/12');
  assert.equal(cta.text, 'Open it');
  assert.match(cta.attrs, /border-radius:999px/, 'the pill, not the small square button');
  // The href is an attribute value, so its & is escaped in the markup.
  assert.equal(stop.href, unsubscribeUrl.replace(/&/g, '&amp;'));
  assert.equal(stop.text, 'Stop these emails');
  assert.match(ready.html, />Run Club</, 'the project name is the eyebrow');
  assert.match(ready.html, /letter-spacing:0\.8px[^>]*>Run Club</, 'uppercase eyebrow style');
  // Every other kind's message is unchanged: no headers key at all.
  assert.equal('headers' in templates.buildMessage('otp', { code: '123456' }), false);
});

test('both transports send a kind\'s headers', () => {
  const gmail = read('src/services/mail/transports/gmail.js');
  assert.match(gmail, /Object\.entries\(message\.headers \|\| \{\}\)/);
  assert.match(gmail, /headerSafe\(value\)/, 'a header value cannot carry a line break');
  const http = read('src/services/mail/transports/http-api.js');
  assert.match(http, /headers: \{ \.\.\.message\.headers \}/);
});

test('activity mail has its own hourly budget, apart from sign-in codes', () => {
  // #4396 added a project you joined opening; the vote digest is not emailed
  // any more (#5794).
  assert.deepEqual([...rateLimit.ACTIVITY_KINDS].sort(),
    ['app_slots_granted', 'build_ready', 'invite_activity', 'project_opened']);
  for (const kind of rateLimit.ACTIVITY_KINDS) assert.ok(rateLimit.RULES[kind], `${kind} is throttled`);
  // A full activity budget refuses activity mail…
  const full = rateLimit.decide({
    kind: 'build_ready', globalCount: rateLimit.ACTIVITY_MAX_PER_HOUR, maxPerHour: rateLimit.ACTIVITY_MAX_PER_HOUR,
  });
  assert.equal(full.allowed, false);
  // A vote digest notice is not one the notice-mail clock sends (#5794).
  assert.equal(activityMail.NOTICE_MAIL_KINDS.has('vote_digest'), false);
  assert.equal(activityMail.NOTICE_MAIL_KINDS.has('project_opened'), true, 'the one-off emails stay');
  assert.equal(activityMail.NOTICE_MAIL_KINDS.has('app_quota_changed'), true, 'a slot grant owes its email (#7043)');
  // …and the mailer counts each budget on its own, choosing the cap by kind
  // (the waitlist reminders have one of their own too).
  const index = read('src/services/mail/index.js');
  assert.match(index, /AND \(kind = ANY\(\$1::text\[\]\)\) = \$2/);
  assert.match(index, /\[budget \? budget\.kinds : \[\.\.\.rateLimit\.OWN_BUDGET_KINDS\], !!budget\]/);
  assert.match(index, /maxPerHour: budget \? budget\.maxPerHour : maxPerHour\(config\)/);
  for (const kind of rateLimit.ACTIVITY_KINDS) {
    assert.deepEqual(rateLimit.budgetOf(kind), { kinds: [...rateLimit.ACTIVITY_KINDS], maxPerHour: rateLimit.ACTIVITY_MAX_PER_HOUR });
  }
});

test('the unsubscribe route is mounted before sign-in, and the column defaults on', () => {
  const server = read('server.js');
  const at = server.indexOf("require('./src/routes/activity-mail').activityMailRoutes(config)");
  assert.ok(at > 0, 'mounted');
  assert.ok(at < server.indexOf('app.use(authMiddleware(config))'), 'before authMiddleware');
  // Initialised with the configuration every process running the workflow
  // machines sets up (src/workflow/setup.ts), which server.js runs at load.
  assert.match(server, /require\('\.\/src\/workflow\/setup\.ts'\)\.configureWorkflowProcess\(config\)/);
  assert.match(read('src/workflow/setup.ts'), /legacy\('services\/activity-mail'\)\.init\(config\)/);
  assert.match(read('src/db/schema.sql'), /ALTER TABLE users ADD COLUMN IF NOT EXISTS activity_email BOOLEAN NOT NULL DEFAULT TRUE;/);
  const route = read('src/routes/activity-mail.js');
  assert.match(route, /router\.get\('\/mail\/unsubscribe'/);
  assert.match(route, /router\.post\('\/mail\/unsubscribe'/);
});

// #7272: a first message on a request, a change or a decision says where it
// was written, and its button opens that thread; the channel is as it was.
test('#7272: a first message is mailed with the thread it was written on', async () => {
  activityMail.init({ sessionSecret: 'k1' });
  const seen = [];
  const real = activityMail.emailIfNoPush;
  activityMail.emailIfNoPush = async (_pool, args) => { seen.push(args); return 'sent'; };
  const notice = (over) => ({
    id: 4, user_id: 7, kind: 'first_message', mailed_at: null, recent: true,
    conversation_message_id: null, app_slug: 'run-club', app_name: 'Run Club', username: 'sam', recipient_username: 'maya',
    ...over,
  });
  const poolWith = (row) => ({
    async query(sql) {
      if (/FROM notifications n/.test(sql)) return { rows: [row] };
      if (/UPDATE notifications SET mailed_at/.test(sql)) return { rows: [] };
      throw new Error(`unexpected query: ${sql}`);
    },
  });
  const steps = { once: (_key, fn) => fn() };
  try {
    await activityMail.mailNotice(poolWith(notice({ thread_type: 'issue', thread_ref: '212' })), 4, steps);
    assert.deepEqual(seen.at(-1).notice,
      { id: 'first_message_request', values: { actor: 'sam', app: 'Run Club', number: 212 } });
    assert.equal(seen.at(-1).line, '@sam wrote on #212 in Run Club.');
    assert.equal(seen.at(-1).issueNumber, 212);
    assert.match(activityMail.openUrl({ appSlug: 'run-club', issueNumber: 212 }),
      /\/#workshop\/request\/run-club\/212$/, 'the request page, as the build emails open');

    await activityMail.mailNotice(poolWith(notice({ thread_type: 'session', thread_ref: '31' })), 4, steps);
    assert.deepEqual(seen.at(-1).notice, { id: 'first_message_change', values: { actor: 'sam', app: 'Run Club' } });
    assert.equal(seen.at(-1).line, '@sam commented on a change in Run Club.');
    assert.equal(seen.at(-1).topicPath, 'dev/proposals/31');
    assert.match(activityMail.openUrl({ appSlug: 'run-club', topicPath: 'dev/proposals/31' }),
      /\/#app\/run-club\/dev\/proposals\/31$/);

    await activityMail.mailNotice(poolWith(notice({ thread_type: 'governance', thread_ref: '7' })), 4, steps);
    assert.deepEqual(seen.at(-1).notice, { id: 'first_message_decision', values: { actor: 'sam', app: 'Run Club' } });
    assert.equal(seen.at(-1).line, '@sam commented on a decision in Run Club.');
    assert.match(activityMail.openUrl({ appSlug: 'run-club', topicPath: 'dev/governance/7' }),
      /\/#app\/run-club\/dev\/governance\/7$/);

    // The channel, an unusable ref and a deleted message are as they were.
    await activityMail.mailNotice(poolWith(notice({})), 4, steps);
    assert.deepEqual(seen.at(-1).notice, { id: 'first_message', values: { actor: 'sam', app: 'Run Club' } });
    assert.equal(seen.at(-1).line, '@sam said hi in Run Club.');
    await activityMail.mailNotice(poolWith(notice({ thread_type: 'issue', thread_ref: 'nope' })), 4, steps);
    assert.equal(seen.at(-1).notice.id, 'first_message');
    assert.match(activityMail.openUrl({ appSlug: 'run-club' }), /\/app\/run-club$/);
    // A topicPath that is not one of the router's own addresses is ignored.
    assert.match(activityMail.openUrl({ appSlug: 'run-club', topicPath: '../../etc' }), /\/app\/run-club$/);
  } finally {
    activityMail.emailIfNoPush = real;
    activityMail.init(null);
  }
});
