'use strict';

// WP-E: the email that stands in for a push somebody cannot get.
//
// Four moments only: something they asked Homeroom bot for is ready to try
// (`build_ready`; for a project's first version, its going live instead, the
// moment its maker was promised: homeroom-bot-dm.js sendDm), the first
// of a day's news about the people their invite link brought
// (`invite_activity`, services/invite-activity.js), a project they joined
// while it was made opening (`project_opened`, services/project-opened.js),
// and an admin raising their app slots (`app_slots_granted`, #7043, owed by
// the notice services/app-allowance.js writes).
//
// `app_slots_granted` is the one that goes out even when a phone could take
// the push: the person asked an admin for the slots, and the grant is the
// answer they are waiting for. The daily vote digest is NOT emailed (#5794):
// frequent mail is what gets a person to unsubscribe. Every other kind is
// sent only when ALL of these hold:
//   - they have no phone that could take the push (no live registration,
//     the same test schema.sql enqueue_mobile_push_deliveries makes). A
//     phone with the category switched off is a choice, not a gap: no mail.
//   - their email is confirmed;
//   - they have not turned these emails off (users.activity_email, which the
//     unsubscribe link in every one of them clears; routes/activity-mail.js).
// Activity mail has its own hourly budget (mail/rate-limit.js), so a busy
// hour of it can never use up the one sign-in codes need.
//
// Each one is owed by the transaction that decides it and sent as work: a
// build's by the bot-dm machine (`dm.mail`, appended with the message that
// rang), an invite's day and an app slot grant by a notice's own
// `mailed_at`. So it throws when it cannot decide, and its work tries again;
// sent after the commit instead, a restart in between lost it for good.

const crypto = require('crypto');
const { PRODUCTION_ORIGIN } = require('./cli-auth-constants');
const { englishFrom, englishTexts } = require('./push-text');

const KINDS = Object.freeze(['build_ready', 'invite_activity', 'project_opened', 'app_slots_granted']);

// Kinds sent whether or not a phone could take the push (#7043).
const EVEN_WITH_PUSH = new Set(['app_slots_granted']);

// The platform config, for the mail transport and the secret the
// unsubscribe links are signed with. server.js hands it over at boot; until
// then (and in a test that never does), nothing is sent.
let config = null;
function init(next) { config = next || null; }

function secret() {
  return (config && config.sessionSecret) || null;
}

/** The token in a person's unsubscribe link: theirs alone, and unguessable. */
function unsubscribeToken(userId, key = secret()) {
  if (!key || !Number.isInteger(Number(userId))) return null;
  return crypto.createHmac('sha256', key).update(`activity-mail:${Number(userId)}`).digest('base64url').slice(0, 32);
}

function tokenMatches(userId, token, key = secret()) {
  const want = unsubscribeToken(userId, key);
  if (!want || typeof token !== 'string' || token.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(token));
}

function origin() {
  return PRODUCTION_ORIGIN;
}

function unsubscribeUrl(userId, key = secret()) {
  const token = unsubscribeToken(userId, key);
  return token ? `${origin()}/mail/unsubscribe?u=${Number(userId)}&t=${token}` : null;
}

/** Whether a push could reach `userId` on some phone right now. */
async function canPush(pool, userId) {
  const { rows } = await pool.query(
    `SELECT 1
       FROM mobile_push_registrations r
       JOIN mobile_push_deployment_state s ON s.environment = r.environment
      WHERE r.user_id = $1
        AND r.session_expires_at > NOW()
        AND r.permission_status IN ('authorized', 'provisional')
        AND s.send_enabled AND s.send_not_before IS NOT NULL
      LIMIT 1`,
    [userId],
  );
  return rows.length > 0;
}

/**
 * Where the mail's button goes: for a build, the request's thread in the
 * bot's chat (its root), or the message it rang for, or the chat; else the
 * project.
 */
function openUrl({ appSlug, conversationId = null, threadRootId = null, messageId = null, issueNumber = null, topicPath = null }) {
  const valid = (v) => Number.isSafeInteger(Number(v)) && Number(v) > 0;
  // A request's own page, where its stage rang from (the bell's door,
  // frontend notifications.js).
  if (appSlug && valid(issueNumber) && !valid(conversationId)) {
    return `${origin()}/#workshop/request/${encodeURIComponent(appSlug)}/${Number(issueNumber)}`;
  }
  // #7272: a change's or a decision's own page in the project, where the
  // message that rang it is (the addresses the router already lands).
  if (appSlug && typeof topicPath === 'string' && /^dev\/(proposals|governance)\/\d+$/.test(topicPath)) {
    return `${origin()}/#app/${encodeURIComponent(appSlug)}/${topicPath}`;
  }
  if (valid(conversationId)) {
    if (valid(threadRootId)) return `${origin()}/#messages/${Number(conversationId)}/thread/${Number(threadRootId)}`;
    if (valid(messageId)) return `${origin()}/#messages/${Number(conversationId)}/m/${Number(messageId)}`;
    return `${origin()}/#messages/${Number(conversationId)}`;
  }
  return appSlug ? `${origin()}/app/${encodeURIComponent(appSlug)}` : origin();
}

// "One story": the notification a "ready to try" rang as, for the words and
// the thread: the one the message that rang made (`messageId`), else the
// newest build_ready row of theirs in the bot's chat. Null when there is
// none.
async function readyRow(pool, { userId, conversationId, messageId = null }) {
  if (!Number.isSafeInteger(Number(conversationId)) || Number(conversationId) <= 0) return null;
  const { rows } = await pool.query(
    `SELECT n.detail, n.conversation_message_id, m.thread_root_id
       FROM notifications n
       LEFT JOIN conversation_messages m ON m.id = n.conversation_message_id
      WHERE n.user_id = $1 AND n.conversation_id = $2 AND n.kind = 'build_ready'
      ORDER BY n.conversation_message_id IS NOT DISTINCT FROM $3::int DESC, n.id DESC LIMIT 1`,
    [userId, Number(conversationId), Number(messageId) > 0 ? Number(messageId) : null],
  );
  return rows[0] || null;
}

/**
 * Send `kind` to `userId` when a push cannot reach them (see the top of this
 * file; `app_slots_granted` goes out even when one could). Resolves 'sent'
 * (the mailer has it and keeps its own record), or why not; throws when it
 * cannot tell. A `build_ready` is worded as its push is
 * (homeroom-bot-notify-copy.js botEmailCopy), from `detail` when given, else
 * from the notification it rang as.
 */
async function emailIfNoPush(pool, {
  userId, kind, appName = null, appSlug = null, line = null, conversationId = null, notWorking = false,
  detail = null, threadRootId = null, messageId: rangFor = null, count = null, notice = null, issueNumber = null,
  topicPath = null, username = null, added = null, total = null,
}) {
  if (!config || !KINDS.includes(kind) || !userId) return 'off';
  const unsubscribe = unsubscribeUrl(userId);
  if (!unsubscribe) return 'off';
  const { rows } = await pool.query(
    `SELECT email, email_confirmed, activity_email, is_synthetic, locale, invalid_at FROM users WHERE id = $1`,
    [userId],
  );
  const user = rows[0];
  if (!user || user.is_synthetic || !user.email || !user.email_confirmed) return 'no_email';
  if (user.activity_email === false) return 'turned_off';
  // Marked invalid (Admin › Users, or a hard bounce): no mail until marked valid.
  if (user.invalid_at) return 'invalid';
  if (!EVEN_WITH_PUSH.has(kind) && await canPush(pool, userId)) return 'push';
  let words = null;
  let root = threadRootId;
  let messageId = null;
  if (kind === 'build_ready') {
    const row = await readyRow(pool, { userId, conversationId, messageId: rangFor });
    const copy = require('./homeroom-bot-notify-copy');
    const said = detail || row?.detail || null;
    words = said ? copy.botEmailCopy(said) : null;
    root = root || copy.parseBotDetail(said)?.threadRootId || row?.thread_root_id || null;
    // The message that rang, when the sender said which (a first
    // version's live is not the newest build_ready row's message).
    messageId = rangFor || row?.conversation_message_id || null;
  }
  const mail = require('./mail');
  await mail.send(config, {
    kind,
    to: user.email,
    ...(user.locale ? { locale: user.locale } : {}),
    appName: appName || 'Your project',
    line,
    ...(notice ? { notice } : {}),
    ...(count != null ? { count } : {}),
    ...(notWorking ? { notWorking: true } : {}),
    ...(username ? { username } : {}),
    ...(added != null ? { added } : {}),
    ...(total != null ? { total } : {}),
    ...(words ? { subject: words.subject, lead: words.lead } : {}),
    url: openUrl({ appSlug, conversationId, threadRootId: root, messageId, issueNumber, topicPath }),
    unsubscribeUrl: unsubscribe,
  });
  return 'sent';
}

// ── Emails owed by a notice ─────────────────────────────────────────────
//
// A notice that rang somebody (an invite moment's day's first, a project
// they joined opening) owes this email in its own insert:
// `notifications.mailed_at` NULL. The notice-mail clock
// (src/workflow/clock/services.ts) sends each as a target of its own
// (noticeMailTargets), whose item sends it once and marks it handled
// (mailNotice). Past a day it is not news any more, and is not sent. Each was
// a call after the notice's commit, which a restart lost.

// The vote digest is deliberately not here (#5794): it rings the bell and the
// phone, and owes no email. A row already queued for one is 'settled' below.
const NOTICE_MAIL_KINDS = new Set(['member_joined', 'first_message', 'project_opened', 'app_quota_changed']);
const NOTICE_MAIL_WITHIN_HOURS = 24;
// 5 Nov 2026 (docs/plans/bot-one-model.md, step 4): a request's change
// ready to try rings its requester from its stage (services/work-state.js
// bellPushes), with no message behind it, and owes the email that stands in
// for its push as a notice does. One that a message of the bot's rang (a
// first version's, or from before) owes its email through that message
// (homeroom-bot-dm.js sendDm, MailOwed), so it is never this.
const STAGE_MAIL_SQL = `(kind = 'build_ready' AND conversation_message_id IS NULL AND detail IS NOT NULL)`;

async function noticeMailTargets(pool, { limit = 200 } = {}) {
  const { rows } = await pool.query(
    `SELECT id FROM notifications
      WHERE mailed_at IS NULL AND (kind = ANY($1::text[]) OR ${STAGE_MAIL_SQL})
        AND created_at > NOW() - make_interval(hours => $2::int)
      ORDER BY id LIMIT $3`,
    [[...NOTICE_MAIL_KINDS], NOTICE_MAIL_WITHIN_HOURS, limit],
  );
  return { owed: rows.length, items: rows.map((r) => ({ target: `notification:${r.id}`, input: { notificationId: r.id } })) };
}

// The email a notice stands for, from the notice: its kind, words and link.
// Null when the notice owes none after all (an app allowance that did not
// go up: mailNotice settles it without sending).
function noticeEmail(row) {
  // #7043: an app slot grant's detail is `<before>:<after>`; only a rise
  // owes the email, and only one that is a rise is useful to word.
  if (row.kind === 'app_quota_changed') {
    const said = /^(\d{1,6}):(\d{1,6})$/.exec(row.detail || '');
    const before = said ? Number(said[1]) : 0;
    const total = said ? Number(said[2]) : 0;
    if (!said || total <= before) return null;
    return { kind: 'app_slots_granted', username: row.recipient_username || null, added: total - before, total };
  }
  const app = { appName: row.app_name || null, appSlug: row.app_slug || null };
  // `line` is the English; `notice` lets the mail word it in the recipient's language.
  const english = englishFrom(englishTexts(undefined, 'email'));
  const values = { actor: row.username, app: row.app_name };
  if (row.kind === 'first_message') {
    // #7272: their first message is counted anywhere in the project, so the
    // line says where they wrote, and the button opens that thread.
    const threadId = Number(row.thread_ref);
    const onThread = Number.isSafeInteger(threadId) && threadId > 0;
    if (onThread && row.thread_type === 'issue') {
      const withNumber = { ...values, number: threadId };
      return {
        kind: 'invite_activity', ...app,
        line: english('email:inviteActivity.firstMessageRequest', withNumber),
        notice: { id: 'first_message_request', values: withNumber },
        issueNumber: threadId,
      };
    }
    if (onThread && (row.thread_type === 'session' || row.thread_type === 'governance')) {
      const change = row.thread_type === 'session';
      return {
        kind: 'invite_activity', ...app,
        line: english(change ? 'email:inviteActivity.firstMessageChange' : 'email:inviteActivity.firstMessageDecision', values),
        notice: { id: change ? 'first_message_change' : 'first_message_decision', values },
        topicPath: `dev/${change ? 'proposals' : 'governance'}/${threadId}`,
      };
    }
    return { kind: 'invite_activity', ...app, line: english('email:inviteActivity.firstMessage', values), notice: { id: 'first_message', values } };
  }
  if (row.kind === 'member_joined') {
    return row.username
      ? { kind: 'invite_activity', ...app, line: english('email:inviteActivity.joined', values), notice: { id: 'member_joined', values } }
      : { kind: 'invite_activity', ...app, line: english('email:inviteActivity.joinedSomeone', values), notice: { id: 'member_joined_someone', values } };
  }
  if (row.kind === 'build_ready') {
    const said = require('./homeroom-bot-notify-copy').parseBotDetail(row.detail);
    return { kind: 'build_ready', ...app, detail: row.detail, issueNumber: said?.issueNumber || null };
  }
  return { kind: 'project_opened', ...app };
}

/**
 * Send notice `notificationId`'s email when no phone could take its push,
 * then mark it handled. `steps` (the item's, kernel/steps.ts) keeps the send
 * to once across tries; a send cut off before it was kept may be sent again.
 * Resolves what was said, or why nothing was sent.
 */
async function mailNotice(pool, notificationId, steps) {
  const { rows: [row] } = await pool.query(
    `SELECT n.id, n.user_id, n.kind, n.detail, n.mailed_at, n.created_at > NOW() - make_interval(hours => $2::int) AS recent,
            n.conversation_message_id,
            -- #7272: where the first message sits, for its words and its link.
            cm.thread_type, cm.thread_ref,
            a.slug AS app_slug, a.name AS app_name, u.username,
            ru.username AS recipient_username
       FROM notifications n
       LEFT JOIN apps a ON a.id = n.app_id
       LEFT JOIN users u ON u.id = n.source_user_id
       LEFT JOIN users ru ON ru.id = n.user_id
       LEFT JOIN chat_messages cm ON cm.id = n.chat_message_id
      WHERE n.id = $1`,
    [notificationId, NOTICE_MAIL_WITHIN_HOURS],
  );
  const stage = row?.kind === 'build_ready' && row.conversation_message_id == null && !!row.detail;
  if (!row || row.mailed_at || !(NOTICE_MAIL_KINDS.has(row.kind) || stage)) return { said: 'settled' };
  const email = noticeEmail(row);
  const said = !row.recent ? 'stale'
    : email ? await steps.once('sent', () => module.exports.emailIfNoPush(pool, { userId: row.user_id, ...email }))
      : 'settled';
  await pool.query('UPDATE notifications SET mailed_at = NOW() WHERE id = $1 AND mailed_at IS NULL', [row.id]);
  return { said };
}

/** The unsubscribe link: turns these emails off for good. */
async function turnOff(pool, { userId, token }) {
  if (!tokenMatches(userId, token)) return false;
  const { rowCount } = await pool.query(
    'UPDATE users SET activity_email = FALSE WHERE id = $1',
    [Number(userId)],
  );
  return rowCount > 0;
}

module.exports = {
  KINDS,
  init,
  unsubscribeToken,
  tokenMatches,
  unsubscribeUrl,
  canPush,
  openUrl,
  emailIfNoPush,
  NOTICE_MAIL_KINDS,
  noticeMailTargets,
  mailNotice,
  turnOff,
};
