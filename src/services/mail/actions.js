'use strict';

// The registry of email actions: one entry per kind of mail the platform
// sends. It is configuration, not email content. For each kind it says what a
// template may use (`placeholders`), what a template must use so the mail
// still does its one job (`required`, per form), whether the mail stays in
// English, a `sample` payload for previews and test sends, and `values()`,
// which turns a send's payload into the named values a template renders with.
//
// `values()` returns everything a template may print or branch on, named as the
// mails' own words name them ({{code}}, {{url}}, {{app}}, {{inviter}},
// {{project}}). A placeholder
// marked `fromCode` holds wording that is built in code from the payload (an
// activity mail's line, the bot's subject), not words an admin edits.
//
// Every URL goes through the same check the click tracker uses, so a link that
// is not plain http(s) becomes '' and is never rendered as an address.
//
// `htmlValues()`, on the actions that have it, gives the html form of the words
// built in code, already escaped. The template language would escape every
// apostrophe in such a value, and those words are partly catalog wording, whose
// apostrophes have always gone out bare. So what came from a sender keeps the
// template language's escaping and the catalog's words keep their bytes.
//
// `headers()`, where present, gives the extra mail headers a send carries, and
// `replyTo()` the address a reply goes to (a transport passes it on as its
// provider takes one: transports/).
//
// `codeWords` marks the actions whose `values()` build words from the email
// catalog. A send asks for the reader's translator only for these, and only when
// their template is translated, so a login code never waits on that read.

const { PRODUCTION_ORIGIN } = require('../cli-auth-constants');
const { destination } = require('./tracking');
const { englishFrom, englishTexts } = require('../push-text');

// The email catalog's English, for the wording a value builds in code. Read when
// asked, so a catalog edit is seen on the next send.
const english = (id, values) => englishFrom(englishTexts(undefined, 'email'))(id, values);

const url = (value) => destination(value) || '';
const str = (value) => (value == null ? '' : String(value));
const clip = (value, max) => str(value).slice(0, max);

const text = (description, extra) => ({ description, kind: 'text', ...extra });
const link = (description) => ({ description, kind: 'url' });
// A value that is a one-time secret by itself (a sign-in or verification
// code): template-validation.js keeps it, as it keeps every link, from being
// joined to an address a reader's mail app could follow.
const SECRET = { secret: true };
// `presenceOf` names the value a flag is the presence of: true exactly when
// that value prints something, so `{{#if hasCode}}{{code}}{{/if}}` still always
// prints the code whenever there is one (template-validation.js).
const flag = (description, presenceOf) => ({ description, kind: 'flag', ...(presenceOf ? { presenceOf } : {}) });

// A sender's apostrophes are held as this private-use character (one character
// for one, so a clip to a length cuts in the same place) while their sentence is
// built, then become &#39; once the whole of it has been escaped.
const SENDER_APOSTROPHE = '\uE001';
const asIs = (value) => value;
const markSender = (value) => (typeof value === 'string' ? value.replace(/'/g, SENDER_APOSTROPHE) : value);
const wordsToHtml = (words) => String(words)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .split(SENDER_APOSTROPHE).join('&#39;');

const BOTH = (...names) => ({ html: [...names], text: [...names] });
const NONE = { html: [], text: [] };

const REPORT_TYPE_LABELS = {
  app: 'App',
  user: 'User',
  app_message: 'App message',
  conversation_message: 'Private message',
};

// The activity mails share one tail: the link that opens the thing, and the
// one-click unsubscribe every one of them carries.
const ACTIVITY_PLACEHOLDERS = {
  url: link('Where the button goes'),
  unsubscribeUrl: link('One-click link that stops these emails'),
  hasUnsubscribeUrl: flag('True when the unsubscribe link is present', 'unsubscribeUrl'),
};
function activityValues(payload) {
  const unsubscribeUrl = url(payload.unsubscribeUrl);
  return {
    url: url(payload.url) || PRODUCTION_ORIGIN,
    unsubscribeUrl,
    hasUnsubscribeUrl: !!unsubscribeUrl,
  };
}
// RFC 8058: `List-Unsubscribe` with `List-Unsubscribe-Post`.
function activityHeaders(payload) {
  const unsubscribeUrl = url(payload.unsubscribeUrl);
  return unsubscribeUrl ? {
    'List-Unsubscribe': `<${unsubscribeUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  } : null;
}

function buildReadyWords(payload, t, sender = asIs) {
  const app = payload.appName ? sender(clip(payload.appName, 80)) : clip(t('email:buildReady.unnamedProject'), 80);
  const lead = typeof payload.lead === 'string' && payload.lead.trim()
    ? sender(payload.lead.trim().slice(0, 300))
    : (payload.notWorking ? t('email:buildReady.lead.notWorking') : t('email:buildReady.lead.ready'));
  const subject = typeof payload.subject === 'string' && payload.subject.trim()
    ? payload.subject.trim().slice(0, 200)
    : (payload.notWorking ? t('email:buildReady.subject.notWorking', { app }) : t('email:buildReady.subject.ready', { app }));
  return { app, lead, subject };
}

const INVITE_NOTICES = {
  first_message: 'email:inviteActivity.firstMessage',
  first_message_request: 'email:inviteActivity.firstMessageRequest',
  first_message_change: 'email:inviteActivity.firstMessageChange',
  first_message_decision: 'email:inviteActivity.firstMessageDecision',
  member_joined: 'email:inviteActivity.joined',
  member_joined_someone: 'email:inviteActivity.joinedSomeone',
};
function inviteLine(payload, t, sender = asIs) {
  const app = payload.appName ? clip(payload.appName, 80) : '';
  // The notice it stands for names its own message; `line` is its English.
  const noticeId = Object.hasOwn(INVITE_NOTICES, payload.notice?.id) ? INVITE_NOTICES[payload.notice.id] : null;
  const noticeValues = Object.fromEntries(Object.entries(payload.notice?.values || {}).map(([name, value]) => [name, sender(value)]));
  const fallback = app ? t('email:inviteActivity.joinedSomeone', { app: sender(app) }) : t('email:inviteActivity.joinedUnnamed');
  return String((noticeId ? t(noticeId, noticeValues) : '') || sender(payload.line) || fallback).slice(0, 200);
}

// ── Dates in words ─────────────────────────────────────────────────────
//
// A date a mail says is worded here, from the moment the sender passes, in
// UTC and in English: a short day and month ("13 Nov"), or a weekday
// ("Friday"). Most people these go to have no account, and so no language.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 24 * 60 * 60 * 1000;
// Within this long, a day is named by its weekday; before it, by its date.
const WEEKDAY_WITHIN_MS = 6 * DAY_MS;

function dateOf(value) {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** "13 Nov": a moment's day and month, in UTC. '' for no moment. */
function dayMonth(value) {
  const date = dateOf(value);
  return date ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}` : '';
}

/**
 * The day somebody was let in, as a reminder says it: its weekday ("Friday")
 * when that was within the last six days of `now`, else its date ("6 Nov").
 */
function admittedDay(value, now = Date.now()) {
  const date = dateOf(value);
  if (!date) return '';
  const at = dateOf(now) || new Date();
  return at.getTime() - date.getTime() < WEEKDAY_WITHIN_MS ? WEEKDAYS[date.getUTCDay()] : dayMonth(date);
}

// When the mail's one-time sign-in link stops working, for a mail that
// carries one: the line above the button says it ("It works until 13 Nov").
function linkUntilOf(payload) {
  return payload.signInLink && !payload.hasAccount ? dayMonth(payload.signInExpiresAt) : '';
}

// An address a reply may go to: one plain address, nothing a header could be
// split with.
function replyAddress(value) {
  const address = typeof value === 'string' ? value.trim() : '';
  return /^[^\s<>@,;"]+@[^\s<>@,;"]+\.[^\s<>@,;"]+$/.test(address) && address.length <= 254 ? address : null;
}

// ── The waitlist reminders (services/waitlist-reminders.js) ────────────
//
// Two, then stop: `waitlist_reminder` a couple of days after the admit, and
// `waitlist_reminder_last` after that. The button is the admit mail's, with a
// one-time sign-in link of its own for a new account. Each carries the row's
// "Stop these reminders" link as its List-Unsubscribe header too.
const REMINDER_PLACEHOLDERS = {
  url: link('The button: signs the person in or starts their account'),
  hasAccount: flag('True when the person already has an account'),
  admittedDay: text('The day they were let in: its weekday within the last six days ("Friday"), else its date ("6 Nov")', { fromCode: true }),
  linkUntil: text('When the one-time sign-in link stops working, as a day and month ("13 Nov"); empty without one', { fromCode: true }),
  hasLinkUntil: flag('True when the mail carries a one-time sign-in link', 'linkUntil'),
  unsubscribeUrl: link('One-click link that stops these reminders'),
  hasUnsubscribeUrl: flag('True when the stop link is present', 'unsubscribeUrl'),
};
function reminderValues(payload) {
  const unsubscribeUrl = url(payload.unsubscribeUrl);
  const linkUntil = linkUntilOf(payload);
  return {
    url: url(payload.url),
    hasAccount: !!payload.hasAccount,
    admittedDay: admittedDay(payload.releasedAt, payload.now == null ? Date.now() : payload.now),
    linkUntil,
    hasLinkUntil: !!linkUntil,
    unsubscribeUrl,
    hasUnsubscribeUrl: !!unsubscribeUrl,
  };
}

// ── The drip (staged as drafts) ────────────────────────────────────────
//
// The emails of the new drip: a welcome, nudges through a person's first
// project and change, and a monthly note. Each is an action so its template
// can be written, previewed and test-sent in Admin > Email templates, but
// nothing sends any of them yet: `drip` marks them, they start as drafts
// (db/email-template-seeds.js), the store refuses to put one live
// (template-store.js saveTemplate), and the sender does not wait for a live
// template for them (isComplete). `drip` also says, for the admin's page,
// who it is from, what sends it, when, and what stops it, so the change that
// builds the sending can follow it.
//
// One set of values serves every one: the reader's display name (never their
// username), the project it is about, the button's link, the two counts of
// "Here's what you missed", and the unsubscribe link every one carries.
const DRIP_PLACEHOLDERS = {
  first_name: text('Their display name from their profile, never their username; empty when they have none'),
  app: text('The project\'s name, at most 80 characters'),
  app_slug: text('The project\'s address name, as in #app/run-club'),
  url: link('Where the button goes'),
  changes_shipped: text('How many changes went live in the project in the last 7 days'),
  changes_waiting: text('How many changes in the project are waiting on votes'),
  ...ACTIVITY_PLACEHOLDERS,
};
const count = (value) => String(Math.max(0, Math.trunc(Number(value) || 0)));
function dripValues(payload) {
  return {
    first_name: clip(str(payload.firstName).trim(), 60),
    app: clip(payload.appName, 80),
    app_slug: clip(payload.appSlug, 80),
    changes_shipped: count(payload.changesShipped),
    changes_waiting: count(payload.changesWaiting),
    ...activityValues(payload),
  };
}
const EVAN = 'Evan from Homeroom <evan@onhomeroom.com>, replies to that inbox';
const TEAM = 'The Homeroom team, the sender Homeroom uses today';

const codeAction = (label, expiry) => ({
  label,
  placeholders: { code: text(`The six-digit code, valid ${expiry}`, SECRET) },
  required: BOTH('code'),
  englishOnly: false,
  sample: { code: '123456' },
  values: (payload) => ({ code: str(payload.code) }),
});

const ACTIONS = {
  otp: codeAction('Sign-in code (OTP)', 'for 10 minutes'),

  account_email: codeAction('Account email verification', 'for 10 minutes'),

  username_change: codeAction('Username change confirmation', 'for 10 minutes'),

  waitlist_joined: {
    label: 'Waitlist welcome',
    placeholders: {
      code: text('Six-digit verification code, valid for 15 minutes', SECRET),
      hasCode: flag('True when the mail carries a verification code', 'code'),
      confirmUrl: link('One-click link that confirms the address'),
      hasConfirmUrl: flag('True when the confirmation link is present', 'confirmUrl'),
    },
    required: BOTH('code'),
    englishOnly: false,
    sample: { code: '123456', confirmUrl: 'https://app.onhomeroom.com/api/public/waitlist/confirm/sample' },
    values: (payload) => ({
      code: str(payload.code),
      hasCode: !!payload.code,
      confirmUrl: url(payload.confirmUrl),
      hasConfirmUrl: !!url(payload.confirmUrl),
    }),
  },

  waitlist_code: {
    label: 'Waitlist confirmation or status code',
    placeholders: {
      code: text('Six-digit code, valid for 15 minutes', SECRET),
      hasCode: flag('False when no code could be made and the mail only points to the status page', 'code'),
      isConfirmed: flag('True when the address is already confirmed, so the code is a status code'),
      confirmUrl: link('One-click link that confirms the address'),
      hasConfirmUrl: flag('True when the confirmation link is present', 'confirmUrl'),
      statusUrl: link('Where the waitlist status is checked'),
      hasStatusUrl: flag('True when the status link is present', 'statusUrl'),
    },
    required: BOTH('code'),
    englishOnly: false,
    sample: { code: '123456', confirmed: false, confirmUrl: 'https://app.onhomeroom.com/api/public/waitlist/confirm/sample', statusUrl: 'https://app.onhomeroom.com/#waitlist-status' },
    values: (payload) => ({
      code: str(payload.code),
      hasCode: !!payload.code,
      isConfirmed: !!payload.confirmed,
      confirmUrl: url(payload.confirmUrl),
      hasConfirmUrl: !!url(payload.confirmUrl),
      statusUrl: url(payload.statusUrl),
      hasStatusUrl: !!url(payload.statusUrl),
    }),
  },

  waitlist_released: {
    label: 'Waitlist release',
    placeholders: {
      url: link('The button: signs the person in or starts their account'),
      hasAccount: flag('True when the person already has an account'),
      hasSignInLink: flag('True when the link signs them in at once'),
      linkUntil: text('When the one-time sign-in link stops working, as a day and month ("13 Nov"); empty without one', { fromCode: true }),
      hasLinkUntil: flag('True when the mail carries a one-time sign-in link and says until when it works', 'linkUntil'),
      needsCodeNote: flag('True when opening the link sends a sign-in code, so the mail says to expect it'),
      hasIos: flag('True when the iOS app has a published listing', 'iosLink'),
      iosLink: link('The iOS app listing'),
      hasAndroid: flag('True when the Android app has a published listing', 'androidLink'),
      androidLink: link('The Android app listing'),
      hasMobile: flag('True when at least one app listing is published'),
    },
    required: BOTH('url'),
    englishOnly: false,
    // The usual admit mail: a new account's one-time sign-in link, so every
    // preview (Admin > Email templates, the bot's show_change) draws what
    // nearly everyone gets, not the code-note fallback for a link that could
    // not be made. The url stays harmless for "Send a test".
    sample: { url: 'https://app.onhomeroom.com/#release', hasAccount: false, signInLink: true, signInExpiresAt: '2026-11-13T09:00:00Z', mobile: { ios: 'https://apps.apple.com/app/sample', android: 'https://play.google.com/store/apps/sample' } },
    values: (payload) => {
      const mobile = payload.mobile || {};
      const iosLink = url(mobile.ios);
      const androidLink = url(mobile.android);
      const hasAccount = !!payload.hasAccount;
      const linkUntil = linkUntilOf(payload);
      return {
        url: url(payload.url),
        hasAccount,
        hasSignInLink: !!payload.signInLink,
        linkUntil,
        hasLinkUntil: !!linkUntil,
        needsCodeNote: !hasAccount && !payload.signInLink,
        hasIos: !!iosLink,
        iosLink,
        hasAndroid: !!androidLink,
        androidLink,
        hasMobile: !!(iosLink || androidLink),
      };
    },
  },

  waitlist_reminder: {
    label: 'Waitlist reminder',
    placeholders: REMINDER_PLACEHOLDERS,
    required: BOTH('url', 'unsubscribeUrl'),
    englishOnly: false,
    // Plain literals, not a shared constant: services/mail/seed-reader.js reads
    // a change's samples as text and follows no references (#6533).
    sample: {
      url: 'https://app.onhomeroom.com/?signup=1', hasAccount: false, signInLink: true,
      signInExpiresAt: '2026-11-13T10:00:00.000Z', releasedAt: '2026-11-06T09:00:00.000Z', now: '2026-11-09T09:00:00.000Z',
      unsubscribeUrl: 'https://app.onhomeroom.com/mail/reminders/stop?w=1&t=sample',
    },
    values: reminderValues,
    headers: activityHeaders,
  },

  waitlist_reminder_last: {
    label: 'Waitlist last reminder',
    placeholders: REMINDER_PLACEHOLDERS,
    required: BOTH('url'),
    englishOnly: false,
    sample: {
      url: 'https://app.onhomeroom.com/?signup=1', hasAccount: false, signInLink: true,
      signInExpiresAt: '2026-11-13T10:00:00.000Z', releasedAt: '2026-11-01T09:00:00.000Z', now: '2026-11-09T09:00:00.000Z',
      unsubscribeUrl: 'https://app.onhomeroom.com/mail/reminders/stop?w=1&t=sample', replyTo: 'support@usernodelabs.org',
    },
    values: reminderValues,
    headers: activityHeaders,
    // A reply to the last one reaches a person (config.js mailReplyTo).
    replyTo: (payload) => replyAddress(payload.replyTo),
  },

  password_reset: {
    label: 'Password reset',
    placeholders: { url: link('The reset link, valid for 30 minutes') },
    required: BOTH('url'),
    englishOnly: false,
    // The address sendPasswordResetMail builds, so the preview shows the real one.
    sample: { url: 'https://app.onhomeroom.com/#reset-password/sample' },
    values: (payload) => ({ url: url(payload.url) }),
  },

  admin_test: {
    label: 'Admin test email',
    placeholders: {
      provider: text('The mail provider that sent it'),
      from: text('The sender address'),
      sentAt: text('When it was sent'),
      reference: text('The short reference shown in the console activity table'),
    },
    required: NONE,
    englishOnly: true,
    sample: { provider: 'brevo', from: 'Homeroom <hello@my.onhomeroom.com>', sentAt: '2026-11-05T09:00:00.000Z', reference: 'a1b2c3' },
    values: (payload) => ({
      provider: payload.provider || 'unknown',
      from: payload.from || '(unset)',
      sentAt: payload.sentAt || '',
      reference: payload.reference || '(none)',
    }),
  },

  content_report: {
    label: 'Content report',
    placeholders: {
      subject: text('The subject line: the reason and what was reported, at most 200 characters', { fromCode: true }),
      reason: text('The report reason, in words'),
      typeLabel: text('What kind of thing was reported'),
      targetLabel: text('Name of the reported thing, at most 120 characters'),
      reporter: text('The reporter, as @username'),
      caseId: text('The moderation case number'),
      reportId: text('The report number'),
      detail: text('What the reporter wrote, or "None given"'),
      url: link('Opens the case in the admin console'),
    },
    required: BOTH('url'),
    englishOnly: true,
    sample: { reason: 'spam', targetType: 'app', targetLabel: 'Sample project', reporter: 'sample', caseId: 12, reportId: 34, detail: 'Looks like advertising.', url: 'https://app.onhomeroom.com/#admin/moderation' },
    values: (payload) => {
      const reason = String(payload.reason || 'unknown').replace(/_/g, ' ');
      const targetLabel = clip(payload.targetLabel || 'Unknown target', 120);
      return {
        subject: `New report: ${reason} · ${targetLabel}`.slice(0, 200),
        reason,
        typeLabel: REPORT_TYPE_LABELS[payload.targetType] || 'Unknown',
        targetLabel,
        reporter: payload.reporter ? `@${payload.reporter}` : 'Unknown',
        caseId: payload.caseId != null ? String(payload.caseId) : '?',
        reportId: payload.reportId != null ? String(payload.reportId) : '?',
        detail: String(payload.detail || '').trim() || 'None given',
        url: url(payload.url) || PRODUCTION_ORIGIN,
      };
    },
  },

  // #6643: a change held for an admin's approval, to each full admin
  // (services/release-holds.js). The reasons are that module's own English
  // sentences, one per rule the change tripped. The same mail, with `held`
  // false, tells them about a change that is not held: one the rules could
  // not read in full (`unread`), or one that keeps data about people or adds
  // a private key.
  release_hold: {
    label: 'Change held for approval',
    placeholders: {
      app: text('The project\'s name, at most 80 characters, when known'),
      hasApp: flag('True when the project is named'),
      title: text('The change\'s name, at most 160 characters'),
      author: text('Who made the change, as @username, when known'),
      hasAuthor: flag('True when the author is known'),
      reasons: text('Why it is held, or why the admins are told: one sentence per reason, joined by spaces', { fromCode: true }),
      held: flag('True when the change waits for an admin\'s yes; false when the admins are only told about it'),
      asks: flag('True when the change asks for a device capability, such as the camera, and the admins are only told'),
      unread: flag('True when the change was too large for the risk rules to read in full'),
      url: link('Opens the change, where an admin votes'),
    },
    required: BOTH('url'),
    englishOnly: true,
    sample: { appName: 'Recipe Box', title: 'Add a tip jar to the recipe page', author: 'maya', reasons: ['It lets the app send tokens'], url: 'https://app.onhomeroom.com/#app/recipe-box/dev/proposals/12' },
    values: (payload) => {
      const app = payload.appName ? clip(payload.appName, 80) : '';
      const author = payload.author ? `@${clip(payload.author, 60)}` : '';
      const reasons = (Array.isArray(payload.reasons) ? payload.reasons : [])
        .map((r) => str(r).trim()).filter(Boolean).slice(0, 8)
        .map((r) => (/[.!?]$/.test(r) ? r : `${r}.`)).join(' ');
      return {
        app,
        hasApp: !!app,
        title: clip(payload.title || 'A change', 160),
        author,
        hasAuthor: !!author,
        reasons: reasons || 'It tripped a rule that needs an admin.',
        // Held unless the sender says otherwise (services/release-holds.js
        // sends false for a change the admins are only told about).
        held: payload.held !== false,
        // Why a change that is not held is told about: it asks for a device
        // capability, or it could not be read in full, or (20 Nov 2026) it
        // keeps data about people or adds a private key, which its reasons
        // say. A sender that names none (one from before `asks`) meant the
        // second.
        asks: payload.asks === true,
        unread: payload.unread === true || (payload.held === false && payload.asks !== true && payload.unread !== false),
        url: url(payload.url) || PRODUCTION_ORIGIN,
      };
    },
  },

  project_invite: {
    label: 'Project invite',
    placeholders: {
      inviter: text('Who invited them, when known'),
      hasInviter: flag('True when the inviter is known'),
      project: text('The project they were invited to, when known'),
      hasProject: flag('True when the project is known'),
      url: link('Joins the waitlist with this address'),
      hasUrl: flag('True when the link is present', 'url'),
    },
    required: BOTH('url'),
    englishOnly: false,
    sample: { inviter: 'Sam', project: 'Run Club', url: 'https://app.onhomeroom.com/#waitlist' },
    values: (payload) => ({
      inviter: str(payload.inviter),
      hasInviter: !!payload.inviter,
      project: str(payload.project),
      hasProject: !!payload.project,
      url: url(payload.url),
      hasUrl: !!url(payload.url),
    }),
  },

  build_ready: {
    label: 'Homeroom bot: ready to try',
    placeholders: {
      // With no name, the catalog's word for an unnamed project.
      app: text('The project\'s name, at most 80 characters', { fromCode: true }),
      subject: text('The subject line, as the bot\'s push words it', { fromCode: true }),
      lead: text('The headline: what is ready', { fromCode: true }),
      ...ACTIVITY_PLACEHOLDERS,
    },
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    codeWords: true,
    sample: { appName: 'Plant Pal', subject: 'Dark mode · Plant Pal: Ready to try', lead: 'Dark mode is ready to try.', url: 'https://app.onhomeroom.com/#app/plant-pal', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: (payload, t = english) => ({ ...buildReadyWords(payload, t), ...activityValues(payload) }),
    htmlValues: (payload, t = english) => {
      const { app, lead } = buildReadyWords(payload, t, markSender);
      return { app: wordsToHtml(app), lead: wordsToHtml(lead) };
    },
    headers: activityHeaders,
  },

  invite_activity: {
    label: 'Invite activity',
    placeholders: {
      app: text('The project\'s name, at most 80 characters, when known'),
      hasApp: flag('True when the project is named'),
      line: text('The sentence saying what happened, such as "@sam joined Run Club through your invite."', { fromCode: true }),
      subject: text('The same sentence without its final full stop', { fromCode: true }),
      ...ACTIVITY_PLACEHOLDERS,
    },
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    codeWords: true,
    sample: { appName: 'Run Club', line: '@sam joined Run Club through your invite.', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: (payload, t = english) => {
      const app = payload.appName ? clip(payload.appName, 80) : '';
      const line = inviteLine(payload, t);
      return { app, hasApp: !!app, line, subject: line.replace(/\.$/, ''), ...activityValues(payload) };
    },
    htmlValues: (payload, t = english) => ({ line: wordsToHtml(inviteLine(payload, t, markSender)) }),
    headers: activityHeaders,
  },

  project_opened: {
    label: 'Project opened',
    placeholders: {
      app: text('The project\'s name, at most 80 characters, when known'),
      hasApp: flag('True when the project is named'),
      ...ACTIVITY_PLACEHOLDERS,
    },
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { appName: 'Run Club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: (payload) => {
      const app = payload.appName ? clip(payload.appName, 80) : '';
      return { app, hasApp: !!app, ...activityValues(payload) };
    },
    headers: activityHeaders,
  },
  app_slots_granted: {
    label: 'App slots granted',
    placeholders: {
      username: text('The person\'s username, at most 60 characters, when known'),
      hasUsername: flag('True when the person is named'),
      added: text('How many app slots an admin added'),
      total: text('How many app slots the person has now'),
      oneAdded: flag('True when exactly one slot was added'),
      oneTotal: flag('True when the person has exactly one slot now'),
      ...ACTIVITY_PLACEHOLDERS,
    },
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { username: 'maya', added: '2', total: '4', url: 'https://app.onhomeroom.com/', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: (payload) => {
      const username = payload.username ? clip(payload.username, 60) : '';
      const added = Math.max(0, Math.trunc(Number(payload.added) || 0));
      const total = Math.max(0, Math.trunc(Number(payload.total) || 0));
      return {
        username,
        hasUsername: !!username,
        added: String(added),
        total: String(total),
        oneAdded: added === 1,
        oneTotal: total === 1,
        ...activityValues(payload),
      };
    },
    headers: activityHeaders,
  },

  // ── The drip: drafts only until the sending is built ──────────────────

  drip_welcome: {
    label: 'Drip 1: Welcome (Evan)',
    drip: {
      from: EVAN,
      trigger: 'First sign-in to a new account.',
      timing: '1 hour after the first sign-in. Does not wait for any waitlist email.',
      skip: 'Never skipped. Not sent more than 48 hours after the first sign-in, so turning it on welcomes nobody from before.',
      nudge: false,
      // services/drip-mail.js sends it, once its template is put live.
      sending: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', url: 'https://app.onhomeroom.com/', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1', replyTo: 'evan@onhomeroom.com' },
    values: dripValues,
    headers: activityHeaders,
    // Evan's: a reply goes to his inbox (config.mailEvanReplyTo).
    replyTo: (payload) => replyAddress(payload.replyTo),
  },

  drip_no_project: {
    label: 'Drip 2: No project yet',
    drip: {
      from: TEAM,
      trigger: 'Signed in, but has not joined or made a project.',
      timing: 'Day 2 after the first sign-in, at 11 AM in their time zone.',
      skip: 'They have joined or made a project.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', url: 'https://app.onhomeroom.com/#communities', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_suggest_change: {
    label: 'Drip 3: How to suggest a change',
    drip: {
      from: TEAM,
      trigger: 'Joined a project but has not suggested a change, voted or made a request.',
      timing: 'Day 1 after joining, at 11 AM in their time zone. Once per person, about the joined project with the most recent activity.',
      skip: 'They have suggested a change, voted or made a request.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_change_vote: {
    label: 'Drip 4: Your change is up for a vote',
    drip: {
      from: TEAM,
      trigger: 'Their first change is waiting on votes.',
      timing: '1 day after they suggest it, at 11 AM in their time zone. About the project the change was suggested in.',
      skip: 'It already shipped, or its vote closed without passing. Not sent once the change is a week old.',
      nudge: true,
      // services/drip-mail.js sends it, once its template is put live.
      sending: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_change_failed: {
    label: 'Drip 5: Didn\'t make it this time',
    drip: {
      from: TEAM,
      trigger: 'The vote on their first change closes without it passing, under that group\'s own voting rules. A single no vote does not trigger it.',
      timing: 'The next morning, at 11 AM in their time zone.',
      skip: 'They have already suggested another change. Not sent more than 3 days after the vote closed.',
      nudge: true,
      // services/drip-mail.js sends it, once its template is put live.
      sending: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_change_live: {
    label: 'Drip 6: Your idea is live (Evan)',
    drip: {
      from: EVAN,
      trigger: 'A change of theirs goes live more than 3 days after they signed up.',
      timing: 'Right away.',
      skip: 'Any of their changes shipped in their first 3 days, or it is a project\'s first version. Once per person. Not sent more than 3 days after it went live.',
      nudge: true,
      // services/drip-mail.js sends it, once its template is put live.
      sending: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1', replyTo: 'evan@onhomeroom.com' },
    values: dripValues,
    headers: activityHeaders,
    // Evan's: a reply goes to his inbox (config.mailEvanReplyTo).
    replyTo: (payload) => replyAddress(payload.replyTo),
  },

  drip_alone: {
    label: 'Drip 7: Not alone in here',
    drip: {
      from: TEAM,
      trigger: 'They made a project that still has no other members.',
      timing: 'Day 3 after making it, at 11 AM in their time zone. About the newest such project.',
      skip: 'Someone else has joined.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_invite_waiting: {
    label: 'Drip 8: Invite still waiting',
    drip: {
      from: TEAM,
      trigger: 'They shared an invite (by text, email, AirDrop or link) and nobody has joined through it.',
      timing: 'Day 4 after the invite, at 11 AM in their time zone. About the most recent project they shared an invite for.',
      skip: 'Someone joined through it, or they already got this email for that project.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_missed: {
    label: 'Drip 9: Here\'s what you missed',
    drip: {
      from: TEAM,
      trigger: 'They were active, then have not visited for 7 days.',
      timing: 'Day 7 of quiet, at 11 AM in their time zone. About their own project if others joined it, else the one they were most active in; counts over the last 7 days.',
      skip: 'Both counts are 0.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', appName: 'Run Club', appSlug: 'run-club', url: 'https://app.onhomeroom.com/#app/run-club', changesShipped: 3, changesWaiting: 2, unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_honest_question: {
    label: 'Drip 10: Honest question (Evan)',
    drip: {
      from: EVAN,
      trigger: 'No visits for 21 days.',
      timing: 'Day 21 of quiet, at 11 AM in their time zone.',
      skip: 'They came back. Once per quiet spell.',
      nudge: true,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', url: 'https://app.onhomeroom.com/', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },

  drip_monthly: {
    label: 'Monthly: How it\'s going (Evan)',
    drip: {
      from: EVAN,
      trigger: 'Once a month, to everyone who has not unsubscribed. Written by hand each month: the parts in {curly braces} are filled in before it goes.',
      timing: 'Never more than once a month, only after someone writes that month\'s version.',
      skip: 'They unsubscribed.',
      nudge: false,
    },
    placeholders: DRIP_PLACEHOLDERS,
    required: BOTH('unsubscribeUrl'),
    englishOnly: false,
    sample: { firstName: 'Maya', url: 'https://app.onhomeroom.com/', unsubscribeUrl: 'https://app.onhomeroom.com/mail/unsubscribe?sample=1' },
    values: dripValues,
    headers: activityHeaders,
  },
};

/** True for an email of the drip (actions above with `drip`). */
function isDrip(kind) {
  return Object.hasOwn(ACTIONS, kind) && !!ACTIONS[kind].drip;
}

/**
 * True for a drip email nothing sends yet: its template stays a draft. One
 * whose sending is built (`drip.sending`) may go live, and going live is
 * what switches it on.
 */
function isUnsent(kind) {
  return isDrip(kind) && !ACTIONS[kind].drip.sending;
}

// Own properties only, so a kind named "constructor" is not an action.
function actionFor(kind) {
  return Object.hasOwn(ACTIONS, kind) ? ACTIONS[kind] : null;
}

module.exports = { ACTIONS, actionFor, isDrip, isUnsent, dayMonth, admittedDay, replyAddress };
