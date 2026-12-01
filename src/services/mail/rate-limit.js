// Outbound-mail throttling, as a pure decision function.
//
// The two limits this exists for are different in kind:
//
//  - PER RECIPIENT. POST /api/auth/otp/request is always-200 and
//    unauthenticated. Its express rate limiter is keyed by IP, so a
//    distributed caller can still aim an unbounded stream of mail at ONE
//    address — a mail-bomb with the platform as the amplifier. Capping per
//    recipient closes that regardless of where the requests come from.
//  - GLOBALLY. Every provider bills, and most suspend a sender that
//    spikes. A single global ceiling means the worst case for a runaway
//    loop or an abusive burst is a bounded bill and a bounded reputation
//    hit, not an unbounded one.
//
// Kept pure — no clock, no database — so the windows are testable without
// a Postgres or a timer. index.js reads the history and passes it in.
'use strict';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Per-kind recipient rules. `minGapMs` collapses a double-tap; `perHour`
// bounds a determined one.
const RULES = {
  account_email: { minGapMs: 60 * 1000, perWindow: 5, windowMs: HOUR_MS },
  // #5281: the username-change code, which only ever goes to the account's
  // own confirmed address. The same bounds as the address proof above.
  username_change: { minGapMs: 60 * 1000, perWindow: 5, windowMs: HOUR_MS },
  // A user may legitimately re-request a code (typo'd address, mail
  // delayed), so the gap is short and the hourly ceiling is what actually
  // bounds abuse.
  otp: { minGapMs: 60 * 1000, perWindow: 5, windowMs: HOUR_MS },
  // Joining is idempotent by email: a second confirmation the same day
  // carries no new information, and the mail is the same words.
  waitlist_joined: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  // A code the recipient ASKED for again, from the resend endpoint or an
  // unconfirmed re-join. It cannot share waitlist_joined's rule — one per
  // address per day is exactly the thing being worked around, and the
  // second send of the day would be recorded suppressed_rate_limit and
  // silently dropped. The minute gap collapses a double-tap and is what
  // the endpoint's advertised cooldown corresponds to.
  //
  // Ten a day, not five (#2201). Five was picked as "generous for
  // somebody chasing a code through a spam folder", and thirty days of
  // production said otherwise: one address was refused repeatedly with
  // "5 waitlist_code mails already sent to this address in the window",
  // i.e. a person who wanted in and could not get another code until the
  // next day. The gap is what actually stops a mail bomb — a sustained
  // flood needs a send a minute for hours, and the minute gap plus the
  // per-IP express limiter bound that long before the daily ceiling
  // does. Ten still cannot make the platform the amplifier in one.
  waitlist_code: { minGapMs: 60 * 1000, perWindow: 10, windowMs: DAY_MS },
  // Released once per signup by construction (newly_released), so this is
  // a backstop against a stuck admin button, not a normal path.
  waitlist_released: { minGapMs: 60 * 1000, perWindow: 3, windowMs: DAY_MS },
  // Admin-initiated test sends. An operator debugging a provider will
  // legitimately retry after changing a credential, so the gap is short —
  // but this is the one kind an authenticated admin can aim at any
  // address they like, so the hourly ceiling is what keeps a console
  // button from becoming a mail cannon. The express limiter in front of
  // the route bounds it per-IP; this bounds it per-recipient regardless
  // of which admin or which IP asked.
  admin_test: { minGapMs: 30 * 1000, perWindow: 10, windowMs: HOUR_MS },
  // A project invite is typed by somebody else, so the recipient did not ask
  // for it: a few a day, spaced out, whoever sends them. The creator's own
  // bound is the create limiter and twenty people a project.
  project_invite: { minGapMs: 10 * 60 * 1000, perWindow: 3, windowMs: DAY_MS },
  // WP-E: activity mail (services/activity-mail.js), the stand-in for a push.
  // A few builds a day can be ready; more than six emails about them in a day
  // is a reason to set up the phone, not a seventh email.
  build_ready: { minGapMs: 5 * 60 * 1000, perWindow: 6, windowMs: DAY_MS },
  // The first of each kind of invite news a day per project already folds the
  // rest (services/invite-activity.js); this bounds it across projects.
  invite_activity: { minGapMs: 60 * 1000, perWindow: 4, windowMs: DAY_MS },
  // #4396: a project opens once; a few a day across projects is plenty.
  project_opened: { minGapMs: 60 * 1000, perWindow: 4, windowMs: DAY_MS },
  // #7043: an admin raising a person's app slots. A grant is rare; the
  // minute gap collapses a double tap and four a day is a backstop.
  app_slots_granted: { minGapMs: 60 * 1000, perWindow: 4, windowMs: DAY_MS },
  // Reminders to an admitted person who has not signed in
  // (services/waitlist-reminders.js): each goes to an address once, ever, by
  // a stamp on its waitlist row. These are the backstop behind that stamp,
  // and behind an admin's "Send a reminder now": one of each a day.
  waitlist_reminder: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  waitlist_reminder_last: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  // The drip's welcome (services/drip-mail.js): once an account, ever, by a
  // stamp of its own. This is the backstop behind the stamp.
  drip_welcome: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  // The drip's change emails: each once a person, ever, by its own stamp.
  drip_change_vote: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  drip_change_failed: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
  drip_change_live: { minGapMs: DAY_MS, perWindow: 1, windowMs: DAY_MS },
};

const DEFAULT_MAX_PER_HOUR = 300;

// WP-E: activity mail spends its OWN hourly budget, counted apart from every
// other kind. The global cap above is shared with sign-in codes, and a busy
// hour of "it's ready" mail must never be what stops somebody signing in.
const ACTIVITY_KINDS = new Set(['build_ready', 'invite_activity', 'project_opened', 'app_slots_granted']);
const ACTIVITY_MAX_PER_HOUR = 100;

// The waitlist reminders spend a budget of their own too, for the same
// reason: a clock sends them to everybody owed one, old admits included, and
// that must never be what stops a sign-in code. Their clock sends fewer an
// hour than this (services/waitlist-reminders.js PER_RUN), and a reminder the
// cap refuses is owed again, not lost.
const REMINDER_KINDS = new Set(['waitlist_reminder', 'waitlist_reminder_last']);
const REMINDER_MAX_PER_HOUR = 60;

// The drip's emails (services/drip-mail.js) spend a budget of their own too:
// a clock sends them to everybody owed one, and that must never be what stops
// a sign-in code. Its clock sends fewer an hour than this (drip-mail.js
// PER_RUN), and one the cap refuses is owed again, not lost.
const DRIP_KINDS = new Set(['drip_welcome', 'drip_change_vote', 'drip_change_failed', 'drip_change_live']);
const DRIP_MAX_PER_HOUR = 100;

// Every kind with a budget of its own; the rest share the global cap.
const OWN_BUDGET_KINDS = Object.freeze([...ACTIVITY_KINDS, ...REMINDER_KINDS, ...DRIP_KINDS]);

// The budget `kind` spends: `{ kinds, maxPerHour }` for one of its own (the
// kinds counted with it), or null for the global one every other kind shares.
function budgetOf(kind) {
  if (ACTIVITY_KINDS.has(kind)) return { kinds: [...ACTIVITY_KINDS], maxPerHour: ACTIVITY_MAX_PER_HOUR };
  if (REMINDER_KINDS.has(kind)) return { kinds: [...REMINDER_KINDS], maxPerHour: REMINDER_MAX_PER_HOUR };
  if (DRIP_KINDS.has(kind)) return { kinds: [...DRIP_KINDS], maxPerHour: DRIP_MAX_PER_HOUR };
  return null;
}

// Only these statuses count toward a window. A `failed`,
// `suppressed_rate_limit` or `no_transport` row consumed no provider quota
// and delivered nothing, so counting it would let one broken send lock a
// recipient out of a working one. `skipped_staging` DOES count, so a
// staging preview exercises the identical throttle it will meet in
// production.
const COUNTED_STATUSES = new Set(['sent', 'skipped_staging']);

function counts(history) {
  return (Array.isArray(history) ? history : [])
    .filter((row) => row && COUNTED_STATUSES.has(row.status));
}

// decide({ kind, now, recipientHistory, globalCount, maxPerHour })
//   recipientHistory: rows for THIS recipient and kind, newest first, each
//     { status, created_at }
//   globalCount: counted sends across all recipients in the last hour
// Returns { allowed, reason, retryAfterMs }.
function decide({
  kind,
  now = 0,
  recipientHistory = [],
  globalCount = 0,
  maxPerHour = DEFAULT_MAX_PER_HOUR,
} = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || 0;
  const cap = Number(maxPerHour) > 0 ? Number(maxPerHour) : DEFAULT_MAX_PER_HOUR;

  if (globalCount >= cap) {
    return {
      allowed: false,
      reason: `global cap of ${cap} mails/hour reached`,
      retryAfterMs: HOUR_MS,
    };
  }

  const rule = RULES[kind];
  // An unknown kind has no per-recipient rule yet; the global cap still
  // applies. Better to deliver a new kind of mail than to silently drop it
  // because nobody added a row here.
  if (!rule) return { allowed: true, reason: null, retryAfterMs: 0 };

  const relevant = counts(recipientHistory)
    .map((row) => ({
      ...row,
      at: row.created_at instanceof Date
        ? row.created_at.getTime()
        : new Date(row.created_at).getTime(),
    }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => b.at - a.at);

  const last = relevant[0];
  if (last && nowMs - last.at < rule.minGapMs) {
    return {
      allowed: false,
      reason: `another ${kind} mail went to this address ${
        Math.round((nowMs - last.at) / 1000)}s ago`,
      retryAfterMs: rule.minGapMs - (nowMs - last.at),
    };
  }

  const inWindow = relevant.filter((row) => nowMs - row.at < rule.windowMs);
  if (inWindow.length >= rule.perWindow) {
    const oldest = inWindow[inWindow.length - 1];
    return {
      allowed: false,
      reason: `${inWindow.length} ${kind} mails already sent to this address in the window`,
      retryAfterMs: Math.max(0, rule.windowMs - (nowMs - oldest.at)),
    };
  }

  return { allowed: true, reason: null, retryAfterMs: 0 };
}

module.exports = {
  decide, RULES, DEFAULT_MAX_PER_HOUR, COUNTED_STATUSES, HOUR_MS, DAY_MS,
  ACTIVITY_KINDS, ACTIVITY_MAX_PER_HOUR, REMINDER_KINDS, REMINDER_MAX_PER_HOUR, DRIP_KINDS, DRIP_MAX_PER_HOUR, OWN_BUDGET_KINDS, budgetOf,
};
