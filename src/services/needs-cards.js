'use strict';

// NEEDS YOU AS ONE RUN OF CARDS (26 Dec 2026). Everything that waits on one
// person, across their projects or on one of them, in the order they are
// shown it: GET /api/workshop/needs-feed?cards=1, which both Needs you pages
// draw (frontend/src/features/review-flow/).
//
// Until then a page drew the votes as cards and left the rest to other
// screens, so "2 of 5" counted votes alone and "You're all caught up" could
// stand while a plan or a hand-back waited.
//
// WHAT IS IN IT. A thing is in the run when something stops until this person
// acts. Nothing here decides that anew; each part has its one owner:
//
//   the feed   votes on changes and group decisions, competing changes to
//              pick from, Homeroom bot's questions about a request, and their
//              own approved change that waits on a fix
//              (routes/workshop-overview.js needsFeedFor)
//   threads    a plan to answer, a request the bot handed back or stopped on,
//              their own change that waits on a fix (ai-work.js
//              needsThreadsFor: standing()'s `needs`)
//   mentions   a thread somebody named them in with @ (thread-mentions.js)
//   plans      a plan the bot wrote in one of their private threads, not
//              answered yet (OPEN_PLANS_SQL): theirs alone, so it is read by
//              their own id and never by anybody else's
//
// Not in it: a request of theirs nobody has started, a change of theirs they
// left, and any other private thread. Nothing waits on them there.
//
// One card a thing: a thread the feed already lists has no second card, and a
// mention gives way to any other card its thread has.
//
// THE ORDER is the feed's (decidingFirst): newest first, and a vote that
// decides nothing after everything else.
//
// WHAT A CARD SHOWS (`box`) is read here, once, with the run, so opening the
// page is one read and "2 of 5" never becomes "2 of 7". Only stored facts: a
// plan's own lines, the checks that failed and why, the message that names
// them. With nothing stored there is no box.

const aiWork = require('./ai-work');
const log = require('./logger');

// The most of each a card carries; its page has the rest.
const PLAN_LINES_MAX = 6;
const CHECKS_MAX = 4;
const LINE_MAX = 220;
const MESSAGE_MAX = 700;

const clip = (value, max) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
const iso = (at) => (at ? new Date(at).toISOString() : null);

// $1 viewer. The newest unanswered plan card of each of their private threads
// with Homeroom bot: the card "Here is what I would build", still open
// (bot_cards: a newer plan retires it, an answer decides it, and it lapses at
// `expires_at`). A thread they marked done or put away has none.
const OPEN_PLANS_SQL = `
SELECT DISTINCT ON (COALESCE(m.thread_root_id, m.id))
       c.id, c.title, c.created_at AS at, c.message_id, COALESCE(m.thread_root_id, m.id) AS root_id,
       COALESCE(m.metadata->'homeroomBot'->'planOffer'->'steps', m.metadata->'homeroomBot'->'draftExtras'->'plan') AS steps,
       a.slug, a.name, a.icon_image_id, a.icon_emoji, a.repo_url
  FROM bot_cards c
  JOIN conversation_messages m ON m.id = c.message_id AND m.deleted_at IS NULL
  JOIN private_threads p ON p.root_message_id = COALESCE(m.thread_root_id, m.id) AND p.user_id = $1
  JOIN apps a ON a.id = c.app_id AND a.moderation_suspended_at IS NULL
 WHERE c.user_id = $1 AND c.place = 'dm' AND c.kind = 'file_request'
   AND c.status = 'open' AND c.expires_at > NOW()
   AND p.state NOT IN ('done', 'dropped')
 ORDER BY COALESCE(m.thread_root_id, m.id), c.id DESC`;

// $1/$2 the requests' app ids and numbers. The plan each waits on: its newest
// look's, as the request's own page reads it (homeroom-bot-public-plan.js).
const REQUEST_PLANS_SQL = `
SELECT w.app_id, w.number, run.plan
  FROM UNNEST($1::int[], $2::int[]) AS w(app_id, number)
  JOIN LATERAL (
    SELECT r.plan FROM homeroom_bot_runs r
     WHERE r.app_id = w.app_id AND r.issue_number = w.number AND r.mode = 'live'
     ORDER BY r.id DESC LIMIT 1
  ) run ON run.plan IS NOT NULL`;

// $1 the changes' ids. What each waits on its author to fix: how many of the
// checks that count failed, the first few by name with the reason stored, and
// whether its preview did not build (and the reason stored) or it conflicts
// (ai-work.js THREADS_SQL `needs_fix`, taken apart).
const FIX_FACTS_SQL = `
SELECT cs.id, cs.check_state,
       (cs.staging_url IS NULL AND cs.check_state = 'error' AND cs.check_error_detail IS NOT NULL) AS preview_failed,
       (cs.merge_conflict_state = 'failed'
        OR COALESCE(cs.integration_block_reasons ?| array['unresolvable','fork_head'], FALSE)
        OR cs.mergeability = 'conflict') AS conflict,
       LEFT(cs.check_error_detail, 1200) AS why, results.total, results.failed, results.failing
  FROM chat_sessions cs
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS total,
           (COUNT(*) FILTER (WHERE e.v->>'status' = 'fail'))::int AS failed,
           (jsonb_agg(jsonb_build_object('name', LEFT(e.v->>'name', 400), 'why', LEFT(e.v->>'failureReason', 600)) ORDER BY e.n)
             FILTER (WHERE e.v->>'status' = 'fail')) AS failing
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(cs.test_results) = 'array' THEN cs.test_results ELSE '[]'::jsonb END)
             WITH ORDINALITY AS e(v, n)
     WHERE (e.v->>'advisory') IS DISTINCT FROM 'true'
  ) results ON TRUE
 WHERE cs.id = ANY($1::int[])`;

// $1/$2 each mention's thread and the message that names them. That message
// and the one before it, oldest first, as the thread shows them: nothing
// deleted, nothing a moderator hid.
const MENTIONS_SQL = `
SELECT w.thread_id, msg.id, msg.content, msg.created_at AS at, msg.user_id, u.username
  FROM UNNEST($1::bigint[], $2::int[]) AS w(thread_id, message_id)
  JOIN LATERAL (
    SELECT m.id, m.content, m.created_at, m.user_id FROM chat_messages m
     WHERE m.thread_id = w.thread_id AND m.id <= w.message_id
       AND m.msg_type = 'message' AND m.deleted_at IS NULL AND m.moderation_hidden_at IS NULL
     ORDER BY m.id DESC LIMIT 2
  ) msg ON TRUE
  LEFT JOIN users u ON u.id = msg.user_id
 ORDER BY w.thread_id, msg.id`;

/** One read of a card's facts: a failure leaves the cards without that box, never the page without its cards. */
async function facts(what, read) {
  try {
    return await read();
  } catch (err) {
    log.warn('needs-cards', `Could not read ${what}`, { message: err.message });
    return new Map();
  }
}

/**
 * Pure: a plan's lines (`[{ n, text }]`) as a card lists them, with how many
 * it leaves to the plan's page; null for none. `n` is the number that page
 * gives the line, null for a note, which has none: "change 3" has to mean
 * the same line on both.
 */
function planBox(lines) {
  const all = (Array.isArray(lines) ? lines : [])
    .map((line) => ({ n: Number(line?.n) > 0 ? Number(line.n) : null, text: clip(line?.text, LINE_MAX) }))
    .filter((line) => line.text);
  if (!all.length) return null;
  return { kind: 'plan', lines: all.slice(0, PLAN_LINES_MAX), more: Math.max(0, all.length - PLAN_LINES_MAX) };
}

/** Pure: a request's plan, as its card lists it: its choices when only they are left (`choices`), else its lines. */
function requestPlanBox(plan, { choices = false } = {}) {
  const { cardOf, choicesOf } = require('./homeroom-bot-public-plan');
  if (choices) {
    const asked = choicesOf(plan).map((c) => clip(c.question, LINE_MAX));
    if (asked.length) return { kind: 'choices', lines: asked, more: 0 };
  }
  return planBox(cardOf(plan).lines);
}

/** Pure: a private thread's plan, whose card there numbers every step in turn (messages/bot-plan-offer.tsx). */
function stepsBox(steps) {
  return planBox((Array.isArray(steps) ? steps : []).map((text, i) => ({ n: i + 1, text })));
}

/** Pure: what a change waits on, from its row (FIX_FACTS_SQL): `{ checks?, preview?, conflict? }`, and its failed checks. */
function fixOf(row) {
  const failed = Number(row?.failed) || 0;
  const failing = (Array.isArray(row?.failing) ? row.failing : []).slice(0, CHECKS_MAX)
    .map((c) => ({ name: clip(c?.name, LINE_MAX), why: clip(String(c?.why || '').split(' | ')[0], LINE_MAX) || null }))
    .filter((c) => c.name);
  return {
    ...(row?.check_state === 'failing' ? { checks: { failed, total: Number(row.total) || 0 } } : {}),
    ...(row?.preview_failed === true ? { preview: true } : {}),
    ...(row?.conflict === true ? { conflict: true } : {}),
    ...(failing.length && row?.check_state === 'failing'
      ? { box: { kind: 'checks', failing, more: Math.max(0, failed - failing.length) } }
      : row?.preview_failed === true && clip(row.why, LINE_MAX) ? { box: { kind: 'wrong', text: clip(row.why, MESSAGE_MAX) } } : {}),
  };
}

const at = (item) => (item.at ? new Date(item.at).getTime() || 0 : 0);

/**
 * Pure: the run, in order, from its parts. `feed` is in the feed's own order;
 * the rest go in by when each began to wait. A vote that decides nothing
 * (`advisory`, `uncounted`) stays after everything else.
 */
function inOrder(feed, rest) {
  const last = (item) => (item.advisory || item.uncounted ? 1 : 0);
  return [...feed, ...rest]
    .map((item, i) => ({ item, i }))
    .sort((a, b) => last(a.item) - last(b.item) || at(b.item) - at(a.item) || a.i - b.i)
    .map(({ item }) => item);
}

/** Pure: the threads and mentions that get a card of their own beside the feed's. */
function besideFeed(feed, threads, named) {
  const { isOwed } = aiWork.owedBy(feed);
  const own = threads.filter(({ thread }) => !isOwed(thread));
  const taken = new Set([
    ...feed.map((item) => Number(item.threadId)).filter((n) => n > 0),
    ...own.map(({ thread }) => Number(thread.threadId)),
  ]);
  return { own, mentions: named.filter((n) => !taken.has(Number(n.threadId)) && !isOwed(n)) };
}

/**
 * The run for `user`, first card first: the feed's items, each as the feed
 * shapes it, and among them
 *
 *   { kind: 'thread',  id, title, at, app, href, thread, box?, fix? }
 *   { kind: 'mention', id, title, at, app, href, named, box? }
 *   { kind: 'plan',    id, title, at, app, plan: { rootId, messageId }, box? }
 *
 * `thread` and `named` are the rows GET /api/ai/work carries, so a card says
 * and opens what its row on All workshop threads does. `capped` says the
 * feed stopped at its bound.
 */
async function needsCardsFor(pool, { user, showSelfHosted = false, shotsPresent = false, deps = {} }) {
  const overview = deps.overview || require('../routes/workshop-overview');
  const mentions = deps.threadMentions || require('./thread-mentions');
  const dm = deps.dm || require('./homeroom-bot-dm');
  // Side by side, so the page waits for the longest of them, which is the
  // feed; only the two that name Homeroom bot wait for its account.
  const asking = Promise.resolve(deps.bot !== undefined ? deps.bot : dm.botAccount(pool)).then((account) => account || null);
  const [bot, feed, threads, named, { rows: plans }] = await Promise.all([
    asking,
    overview.needsFeedFor(pool, { user, showSelfHosted, shotsPresent }),
    asking.then((account) => aiWork.needsThreadsFor(pool, { user, showSelfHosted, bot: account, deps })),
    asking.then((account) => mentions.namedFor(pool, { user, showSelfHosted, bot: account })),
    pool.query(OPEN_PLANS_SQL, [user.id]),
  ]);
  const { own, mentions: beside } = besideFeed(feed, threads, named);

  const planned = own.filter(({ thread, row }) => thread.work.stage === 'waiting_for_you' && thread.work.why === 'plan' && row.number != null);
  const fixing = [
    ...own.filter(({ thread }) => thread.change && (thread.fixYours || thread.botFixFailed || thread.work.reason === 'fix_stopped')).map(({ thread }) => Number(thread.change.id)),
    ...feed.filter((item) => item.waitingOn?.length).map((item) => Number(item.id)),
  ];
  const said = beside.filter((n) => n.messageId);
  const [requestPlans, fixes, messages] = await Promise.all([
    planned.length ? facts('the plans', async () => {
      const { rows } = await pool.query(REQUEST_PLANS_SQL, [planned.map(({ row }) => Number(row.app_id)), planned.map(({ row }) => Number(row.number))]);
      return new Map(rows.map((r) => [`${r.app_id}#${r.number}`, r.plan]));
    }) : new Map(),
    fixing.length ? facts('what the changes wait on', async () => {
      const { rows } = await pool.query(FIX_FACTS_SQL, [fixing]);
      return new Map(rows.map((r) => [Number(r.id), fixOf(r)]));
    }) : new Map(),
    said.length ? facts('the messages that name them', async () => {
      const { rows } = await pool.query(MENTIONS_SQL, [said.map((n) => n.threadId), said.map((n) => n.messageId)]);
      const by = new Map();
      for (const r of rows) {
        const list = by.get(Number(r.thread_id)) || [];
        list.push({
          id: Number(r.id),
          ...(bot && Number(r.user_id) === Number(bot.id) ? { bot: true } : { by: r.username || null }),
          at: iso(r.at),
          text: clip(r.content, MESSAGE_MAX),
        });
        by.set(Number(r.thread_id), list);
      }
      return by;
    }) : new Map(),
  ]);

  const shared = (t) => ({
    id: Number(t.threadId), title: t.title || '', at: t.at || null, app: t.app, href: t.href,
    number: t.number ?? null, threadId: Number(t.threadId), ...(t.voteTitle ? { voteTitle: t.voteTitle } : {}),
  });
  const items = inOrder(
    feed.map((item) => {
      const fix = item.waitingOn?.length ? fixes.get(Number(item.id)) : null;
      return fix ? { ...item, fix: { ...fix, box: undefined }, ...(fix.box ? { box: fix.box } : {}) } : item;
    }),
    [
      ...own.map(({ thread, row }) => {
        const { box: failed, ...fix } = (thread.change && fixes.get(Number(thread.change.id))) || {};
        const line = thread.work.line;
        const box = failed
          || (thread.work.why === 'plan' && requestPlans.has(`${row.app_id}#${row.number}`)
            ? requestPlanBox(requestPlans.get(`${row.app_id}#${row.number}`), { choices: thread.work.words?.stage?.id === 'core:work.why.question' })
            : null)
          || (line && line.code === 'reason' && line.text ? { kind: 'said', text: clip(line.text, MESSAGE_MAX) } : null);
        return { kind: 'thread', ...shared(thread), thread, ...(Object.keys(fix).length ? { fix } : {}), ...(box ? { box } : {}) };
      }),
      ...beside.map((n) => {
        const list = messages.get(Number(n.threadId));
        return { kind: 'mention', ...shared(n), named: n, ...(list?.length ? { box: { kind: 'messages', messages: list } } : {}) };
      }),
      ...plans.map((p) => {
        const box = stepsBox(p.steps);
        return {
          kind: 'plan', id: Number(p.id), title: p.title || '', at: iso(p.at), app: aiWork.appOf(p), href: null, number: null, threadId: null,
          plan: { rootId: Number(p.root_id), messageId: Number(p.message_id) }, ...(box ? { box } : {}),
        };
      }),
    ],
  );
  return { items, capped: feed.length >= overview.NEEDS_FEED_MAX };
}

module.exports = {
  OPEN_PLANS_SQL, REQUEST_PLANS_SQL, FIX_FACTS_SQL, MENTIONS_SQL,
  planBox, requestPlanBox, stepsBox, fixOf, inOrder, besideFeed, needsCardsFor,
};
