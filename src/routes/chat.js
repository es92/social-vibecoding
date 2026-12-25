const express = require('express');
const crypto = require('crypto');
const { Router } = require('express');
const { getPool } = require('../db/pool');
const log = require('../services/logger');
const models = require('../services/models');
const github = require('../services/github');
const { listActiveUserIds } = require('../services/active-users');
const appAccess = require('../services/app-access');
const communities = require('../services/communities');
const attachmentsSvc = require('../services/attachments');
const messageBookmarks = require('../services/message-bookmarks');
const appChat = require('../services/app-chat');
const { parkedSystemLineSql } = require('../services/kudos-parked');
const threadsService = require('../services/threads');
const groupChannelNotify = require('../services/group-channel-notify');
const conversationsSvc = require('../services/conversations');
const { sameOriginBrowserOnly } = require('../middleware/same-site-browser');
const { isDemoNeedsProposal } = require('./workshop-overview');
const {
  appChatReadLimiter,
  appChatLoadLimiter,
  attachmentUploadLimiter,
  groupChatWriteLimiter,
  messageBookmarkLimiter,
  userDirectoryLimiter,
} = require('../middleware/rate-limits');

// #194's topic threads, plus #2387's reply threads ('message', ref = the
// root chat_messages.id). services/ws.js validateThread is the write-side
// twin of this set and checks each ref against the database.
// #4417: 'category' is a topic's channel (services/app-chat.js).
const THREAD_TYPES = new Set(['issue', 'session', 'governance', appChat.MESSAGE_THREAD, appChat.CATEGORY_THREAD]);
const MAX_THREAD_REF = 2147483647; // PostgreSQL INTEGER
// #6497: a request's discussion opens whole. Its first page reads up to this
// many rows, so a thread of a few dozen replies arrives in one read; past it
// "Load earlier" still pages 50 at a time.
const REQUEST_THREAD_CEILING = 500;
const IS_STAGING = process.env.USERNODE_ENV === 'staging';

// #2236: how a message reached the thread, as the row will carry it.
//
// 'agent' means a coding agent posted it on the signed-in person's behalf
// through the Homeroom MCP connector: that path authenticates with a
// connector bearer (routes/cli-auth.js connectorApiBearerChain), which is
// the one place `req.connectorClientId` is ever set. The marker is derived
// from that credential and from nothing the client sends — a body field
// could be forged in either direction, and the whole point of the chip is
// that a reader can trust it. A plain CLI access token (`req.cliAuthenticated`
// without a connector client) is a person driving a tool by hand, and a
// browser session is a person typing; both stay NULL, as does every row
// written before the column existed.
function postedViaFor(req) {
  return req && req.connectorClientId ? 'agent' : null;
}

// Content-Disposition's legacy filename parameter is a header, so it may
// contain ASCII only (macOS screenshot names carry a narrow no-break space
// before AM/PM). The shared helper keeps a readable ASCII fallback and
// carries the exact UTF-8 name in the RFC 5987 parameter; see
// services/attachments.js.
const { attachmentDisposition } = attachmentsSvc;

// #1808: staging demo rows for a chat transcript, injected at request time
// (?demo=1) only when the real read came back EMPTY, so a genuine transcript
// always wins — except on the mock topics in PINNED_DEMO_THREADS below, whose
// transcript is fixture content the declared checks read. Never persisted,
// and a strict no-op outside staging.
//
// Why the group chat needs one at all: `chat_messages` IS cloned into a
// staging preview, so a prod-cloned container has a transcript. A declared
// check does not run against one — it renders against a fresh, empty staging
// database — so the transcript this change is most visibly about was the one
// surface no check could see. These rows also put all three of the stamp's
// branches on screen at once: an earlier year, earlier this year, and today.
// A live seed cannot hold that, because "today" moves.
//
// `thread` is the issue/session/governance thread the reader asked for, or
// null for the general stream. The same four rows serve both: a topic's
// Discussion sheet and an unfolded card's FeedThread read this endpoint with
// a thread filter, and on a clean staging database they came back empty too.
// The ids differ per surface so a page showing both does not draw one id
// twice.
//
// #2387 adds two things to the GENERAL stream only (a topic's mock is
// unchanged): a deleted message's placeholder, first and oldest (id
// 9902000, before the 2024 opener, so id order and time order agree), and a
// reply thread under this morning's row (DEMO_THREAD_ROOT_ID) whose three
// replies `thread_type=message&thread_ref=9902003&demo=1` serves — see
// stagingMockReplyThread below. Every row now carries the `deleted` and
// `thread` fields a real row does.
const DEMO_THREAD_ROOT_ID = 9902003;
// Mock repliers get ids from the mock range, not 0, so a thread summary's
// participants are distinct by id as real ones are (a client keys faces by
// id). Obviously fake: no staging account reaches 9.9 million.
const DEMO_REPLIERS = Object.freeze({
  'staging-tester': 9902101,
  'staging-demo-user': 9902102,
});

function stagingMockReplies(appId) {
  const now = Date.now();
  const reply = (id, minutesBack, username, content) => ({
    id, user_id: DEMO_REPLIERS[username], username, content,
    msg_type: 'message', metadata: {},
    thread_type: appChat.MESSAGE_THREAD, thread_ref: DEMO_THREAD_ROOT_ID,
    created_at: new Date(now - minutesBack * 60 * 1000).toISOString(),
    edited_at: null, reactions: [], bookmarked: false,
    has_unread_notification: false, app_id: appId, posted_via: null,
    deleted: false, thread: null,
  });
  return [
    reply(9902021, 60, 'staging-tester',
      '[Mock] A reply in the thread: the morning build looks right to me.'),
    reply(9902022, 45, 'staging-demo-user',
      '[Mock] Thanks. I will fold that into the next change.'),
    reply(9902023, 20, 'staging-tester',
      '[Mock] Replies stay in here; the main chat only shows how many there are.'),
  ];
}

function stagingMockThreadSummary(appId) {
  const replies = stagingMockReplies(appId);
  const seen = new Set();
  const participants = [];
  for (const r of [...replies].reverse()) {
    if (seen.has(r.user_id)) continue;
    seen.add(r.user_id);
    participants.push({ id: r.user_id, username: r.username });
  }
  const last = replies[replies.length - 1];
  return {
    reply_count: replies.length,
    last_reply_at: last.created_at,
    participants: participants.slice(0, appChat.MAX_PARTICIPANTS),
    last_reply: {
      id: last.id, user_id: last.user_id, username: last.username,
      content: appChat.snippet(last.content), created_at: last.created_at,
    },
  };
}

function stagingMockGroupChat(appId, thread) {
  const iso = (ms) => new Date(ms).toISOString();
  const now = Date.now();
  const base = thread ? 9902011 : 9902001;
  const row = (offset, minutesBack, username, content, createdAt) => ({
    id: base + offset, user_id: 0, username, content,
    msg_type: 'message', metadata: {},
    thread_type: thread ? thread.type : null,
    thread_ref: thread ? thread.ref : null,
    created_at: createdAt || iso(now - minutesBack * 60 * 1000),
    edited_at: null, reactions: [], bookmarked: false,
    has_unread_notification: false, app_id: appId, posted_via: null,
    deleted: false, thread: null,
  });
  const general = !thread;
  return [
    // #2387: what a deleted message leaves behind — its author, its time,
    // no text. General stream only.
    ...(general ? [{
      ...row(-1, 0, 'staging-tester', '', '2024-02-19T16:00:00Z'),
      deleted: true,
    }] : []),
    row(0, 0, 'staging-demo-user',
      '[Mock] Opening line, posted in an earlier year. Its stamp carries the year.',
      '2024-02-19T16:05:00Z'),
    row(1, 0, 'staging-tester',
      '[Mock] A reply from earlier this year: the day, then the time.',
      iso(now - 40 * 24 * 60 * 60 * 1000)),
    {
      ...row(2, 95, 'staging-demo-user',
        '[Mock] And one from this morning, which needs no date at all.'),
      // #2387: the general stream's reply thread hangs off this row.
      thread: general ? stagingMockThreadSummary(appId) : null,
    },
    row(3, 4, 'staging-tester',
      '[Mock] Same again a few minutes ago, so a run of today\'s rows stays easy to scan.'),
    ...[4, 5, 6].map((offset) => ({
      ...row(offset, 7 - offset, null,
        '[Mock] PR #9000001 is now synced with main and conflict-free. It needs 1/2 yes votes needed to merge.'),
      user_id: null, msg_type: 'conflict',
    })),
    // #2236: a note a coding agent posted through the connector on the
    // demo user's behalf. The newest human row, so the Activity feed's
    // two-line preview shows it as well as the topic's Discussion sheet.
    // Obviously fake (a username no real account can hold, in the mock
    // stream only) and never persisted; the declared check for the chip
    // reads it on the demo issue's discussion.
    {
      ...row(7, 2, 'staging-demo-agent',
        '[Mock] Posted by a coding agent on the demo user\'s behalf: I have reproduced the report and am drafting a fix.'),
      posted_via: 'agent',
    },
  ];
}

// #2387 follow-up: the general stream draws a reply thread's replies too, as
// a line each where they landed. The mock's three came after this morning's
// root and before the rows of the last few minutes, so they go straight after
// it — one run of consecutive replies, which the transcript merges into one
// card. Their ids sit above the rest of the mock's; order is the array's.
function stagingMockGeneralStream(appId) {
  const rows = stagingMockGroupChat(appId, null);
  const at = rows.findIndex((m) => m.id === DEMO_THREAD_ROOT_ID);
  const root = rows[at];
  const threadRoot = {
    id: DEMO_THREAD_ROOT_ID, username: root.username, content: appChat.snippet(root.content), deleted: false,
  };
  const replies = stagingMockReplies(appId).map((m) => ({ ...m, thread_root: threadRoot }));
  return [...rows.slice(0, at + 1), ...replies, ...rows.slice(at + 1)];
}

// #4238: Homeroom bot's "I've made the first version" line, as a new
// project's channel has it (ws.sendFirstVersionMessage), at the end of the
// general mock, for the app it is read on, so a preview shows the line and
// its Open button. The newest row (id order is time order), and only in the
// first page the route answers: the Messages list's preview and a mock
// permalink read the mock without it.
const DEMO_FIRST_VERSION_ID = 9902009;
function stagingMockFirstVersion(appId, app) {
  if (!app || !app.slug) return null;
  const dm = require('../services/homeroom-bot-dm');
  const appName = app.name || app.slug;
  const open = dm.openAppAction({ slug: app.slug, appName });
  return {
    id: DEMO_FIRST_VERSION_ID, user_id: 0, username: dm.BOT_USERNAME,
    content: `[Mock] ${dm.firstVersionText({ appName, live: true })}`,
    msg_type: 'message',
    metadata: { kind: 'first_version', appSlug: app.slug, ...(open ? { actions: [open] } : {}) },
    thread_type: null, thread_ref: null,
    created_at: new Date(Date.now() - 30 * 1000).toISOString(),
    edited_at: null, reactions: [], bookmarked: false,
    has_unread_notification: false, app_id: appId, posted_via: null,
    deleted: false, thread: null,
  };
}

// The demo topics whose mock transcript IS the fixture: the declared checks
// read these rows (#1926's folded conflict notices, #2236's via-agent chip on
// issue 900008's Discussion), so they must not depend on nobody having typed
// there. The empty-transcript rule above assumed a check sees an untouched
// database, but a preview is a live, shared stack: a reviewer trying the
// composer on the demo issue, or a shots run doing the same, leaves one
// real row, and from then on every load of that preview answered with that row
// alone and the chip check failed on proposals that never touched it. A thread
// listed here keeps its mock rows on every first page in demo mode and shows
// whatever was posted there AFTER them, so a preview still echoes what a
// tester sends. Only mock topics belong here: none exists outside a preview,
// so no genuine transcript is ever padded with fixture rows.
const PINNED_DEMO_THREADS = new Set(['issue:900008']);

function isPinnedDemoThread(thread) {
  return !!thread && PINNED_DEMO_THREADS.has(`${thread.type}:${thread.ref}`);
}

// #4417: an empty topic channel on a `?demo=1` preview: three people
// talking about the topic, so the channel, its head line and its composer
// are reviewable before anybody has said a word there. Its own ids, above
// the rest of the mock's, and the topic's own thread on every row.
// The ids stagingMockTopicChannel gives its rows: a `?demo=1` read cursor
// moved onto one is the demo's, and answers without touching the database.
const TOPIC_MOCK_FIRST_ID = 9902031;
const TOPIC_MOCK_ROWS = 3;
function isTopicMockId(id) {
  return id >= TOPIC_MOCK_FIRST_ID && id < TOPIC_MOCK_FIRST_ID + TOPIC_MOCK_ROWS;
}

function stagingMockTopicChannel(appId, thread) {
  const now = Date.now();
  const row = (offset, minutesBack, username, content) => ({
    id: TOPIC_MOCK_FIRST_ID + offset, user_id: 0, username, content,
    msg_type: 'message', metadata: {},
    thread_type: thread.type, thread_ref: thread.ref,
    created_at: new Date(now - minutesBack * 60 * 1000).toISOString(),
    edited_at: null, reactions: [], bookmarked: false,
    has_unread_notification: false, app_id: appId, posted_via: null,
    deleted: false, thread: null,
  });
  return [
    row(0, 95, 'staging-demo-user', '[Mock] A topic is a lasting conversation about one part of the project. This is where it happens.'),
    row(1, 40, 'staging-tester', '[Mock] And a request made from a message here is filed under this topic.'),
    row(2, 5, 'staging-demo-user', '[Mock] So the requests about this part, and the talk about them, are in one place.'),
  ];
}

// What a staging `?demo=1` first page answers with, or null to serve the real
// rows unchanged. `realRows` is the page the SELECT returned, oldest first.
function stagingDemoTranscript(appId, thread, realRows, app = null) {
  // A real message's reply thread is never padded: the one mock reply
  // thread is answered by stagingMockReplyThread before the database is
  // read, and fixture replies under somebody's real message would be a lie.
  if (thread && thread.type === appChat.MESSAGE_THREAD) return null;
  if (isPinnedDemoThread(thread)) {
    const mock = stagingMockGroupChat(appId, thread);
    const mockIds = new Set(mock.map((m) => m.id));
    // A real id equal to a mock one would collapse into it on the client
    // (history is merged by id); keep the fixture row, which the checks read.
    return [...mock, ...realRows.filter((m) => !mockIds.has(m.id))];
  }
  if (realRows.length) return null;
  if (thread && thread.type === appChat.CATEGORY_THREAD) return stagingMockTopicChannel(appId, thread);
  if (thread) return stagingMockGroupChat(appId, thread);
  const firstVersion = stagingMockFirstVersion(appId, app);
  return [...stagingMockGeneralStream(appId), ...(firstVersion ? [firstVersion] : [])];
}

// #2387: the mock reply thread, as `thread_type=message&thread_ref=<root>`
// answers it on a staging `?demo=1` read — or null for any other root.
function stagingMockReplyThread(appId, rootId) {
  if (Number(rootId) !== DEMO_THREAD_ROOT_ID) return null;
  const root = stagingMockGroupChat(appId, null).find((m) => m.id === DEMO_THREAD_ROOT_ID);
  return {
    messages: stagingMockReplies(appId),
    root,
    has_more_before: false,
    has_more_after: false,
  };
}

// #2387: a permalink or catch-up read of the mock general stream. `around`
// on a mock row (or a mock reply, which opens on its root) answers the whole
// mock transcript with its focus; `after` answers what follows. Null when
// the id is not a mock one, so the real read runs.
function stagingMockStreamPage(appId, { around = null, after = null, app = null } = {}) {
  // #4238: with the first-version line the first page ends with.
  const firstVersion = stagingMockFirstVersion(appId, app);
  const rows = [...stagingMockGeneralStream(appId), ...(firstVersion ? [firstVersion] : [])];
  const ids = new Set(rows.filter((m) => !m.thread_type).map((m) => m.id));
  if (around != null) {
    if (ids.has(around)) {
      return {
        messages: rows, has_more_before: false, has_more_after: false,
        focus: { message_id: around, thread_ref: null },
      };
    }
    if (stagingMockReplies(appId).some((m) => m.id === around)) {
      return {
        messages: rows, has_more_before: false, has_more_after: false,
        focus: { message_id: around, thread_ref: DEMO_THREAD_ROOT_ID },
      };
    }
    return null;
  }
  if (after != null && ids.has(after)) {
    return {
      messages: rows.filter((m) => m.id > after),
      has_more_before: true,
      has_more_after: false,
    };
  }
  return null;
}

// #2387: what the read cursor answers for a mock message id under
// `?demo=1`, where there is no row to move a real cursor to. A read leaves
// nothing unread; an unread leaves the mock rows from other people at and
// after the message — the same definition of "unread" as the real one.
function stagingMockUnreadCount(appId, messageId, move) {
  // #4238: the first-version line ends the stream the route answers with,
  // so the cursor reaches it; which app it names does not change the count.
  const rows = [...stagingMockGroupChat(appId, null), stagingMockFirstVersion(appId, { slug: 'demo' })];
  if (!rows.some((m) => m.id === messageId)) return null;
  if (move === 'read') return 0;
  return rows.filter((m) => m.id >= messageId && m.msg_type === 'message'
    && !m.deleted && m.user_id != null).length;
}

// #2387: the paging cursors. Absent (or empty) → null; present → a positive
// PostgreSQL INTEGER, or undefined for a malformed value the route refuses.
function cursorParam(value) {
  if (value == null || value === '') return null;
  const n = parseThreadRef(value);
  return n == null ? undefined : n;
}

function pageLimit(value) {
  const n = parseInt(value || '50', 10);
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(n, 100);
}

const PIVOT_OPS = new Set(['<', '<=', '>', '>=']);

// A message's reactions as the viewer sees them: each with `reacted`, whether
// one of its people is the viewer (the aggregate names people by username).
function viewerReactions(list, username) {
  const me = String(username || '');
  return (Array.isArray(list) ? list : []).map((r) => ({
    emoji: r.emoji,
    count: Number(r.count) || 0,
    users: Array.isArray(r.users) ? r.users : [],
    reacted: !!me && Array.isArray(r.users) && r.users.includes(me),
  }));
}

function parseThreadRef(value) {
  const ref = typeof value === 'number'
    ? value
    : (typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : NaN);
  return Number.isSafeInteger(ref) && ref > 0 && ref <= MAX_THREAD_REF ? ref : null;
}

function chatRoutes(config) {
  const router = Router();
  const pool = getPool(config);

  // Models the UI may offer in its dropdown. Backed by the same
  // allowlist src/routes/sessions.js validates inbound `model`
  // against, so the dropdown and server enforcement can never drift.
  //
  // #800: each entry also carries `changeSize` — the picker's editorial
  // "what kind of work is this model for" copy, which rides along inside
  // models.list() with no work needed here. Deliberately NO measured
  // figures in this payload: nothing readable exists yet (see the
  // agent_cost_cents ledger in routes/anthropic-proxy.js), so the
  // handler stays synchronous and touches no tables. The legacy
  // `outputCostPerMTok` field stays in the payload — it no longer
  // appears in any picker, but removing it would be a needless
  // breaking change for anything else reading this endpoint.
  router.get('/api/models', (_req, res) => {
    res.json({ models: models.list(), default: models.DEFAULT_MODEL });
  });

  // ── Reading a transcript (#194, #2387) ───────────────────────────
  //
  //   GET /api/apps/:slug/messages
  //     ?limit=1..100 (default 50; a request's first page: up to 500)
  //     &thread_type=&thread_ref=   one thread; absent = the general stream
  //     &before=<id>                older page, ids < before
  //     &after=<id>                 newer page, ids > after (catch-up)
  //     &around=<id>                a permalink window centred on one message
  //   → { messages /* oldest first */, has_more_before, has_more_after,
  //       focus?: { message_id, thread_ref },   // around only
  //       root?: Message,                       // thread_type=message only
  //       request_comments?: { comments, truncated, note? }, // a request's first page
  //       read?: { last_read_message_id, unread_count } }
  //                                             // the general stream's first page
  //
  // #6497: a request's thread (thread_type=issue) is read whole on its first
  // page, up to REQUEST_THREAD_CEILING rows, and carries its GitHub comments
  // as `request_comments` (up to github.ISSUE_COMMENTS_MAX), read in parallel
  // with the rows. Every other read, and an older page, keeps pageLimit.
  //
  // At most one of before / after / around. `around` on a reply-thread
  // message while reading the general stream centres the window on the
  // thread's ROOT and says so in focus.thread_ref, so a permalink to a reply
  // opens the chat where the thread is and the thread on the reply.
  //
  // Every row carries `deleted` (a placeholder: no text, no attachments, no
  // quote) and `thread` (a general-stream row's reply summary, or null).
  router.get('/api/apps/:slug/messages', async (req, res) => {
    // #194: optional thread scoping. Absent → the general chat: its own
    // messages (thread_type IS NULL), which keeps topic threads out of it,
    // plus — since the #2387 follow-up — the live replies of its reply
    // threads, which the transcript draws as a line each (selectStream). Both params must
    // be present and valid to select a thread; a malformed pair is a 400
    // rather than silently falling back to general chat.
    const threadType = req.query.thread_type || null;
    // #4313: a ?demo=1 Needs-you card's thread (a negative id, staging only)
    // holds nobody's words; answer an empty page rather than refuse the ref.
    if (threadType === 'session' && isDemoNeedsProposal(req.query.thread_ref)) {
      return res.json({ messages: [], has_more_before: false, has_more_after: false });
    }
    const threadRef = req.query.thread_ref != null ? parseThreadRef(req.query.thread_ref) : null;
    if (threadType || req.query.thread_ref != null) {
      if (!THREAD_TYPES.has(threadType) || threadRef == null) {
        return res.status(400).json({ error: 'Invalid thread_type/thread_ref' });
      }
    }
    const before = cursorParam(req.query.before);
    const after = cursorParam(req.query.after);
    const around = cursorParam(req.query.around);
    if (before === undefined || after === undefined || around === undefined
        || [before, after, around].filter((v) => v != null).length > 1) {
      return res.status(400).json({ error: 'Invalid before/after/around' });
    }

    try {
      // Reading chat history only needs view access (#621): anyone who
      // can see the app gets a read-only look at the dev surface.
      // Posting stays collab-gated at the WS layer (404 on deny so
      // private apps aren't enumerable). #6497: repo_url is what a
      // request's first page reads its GitHub comments with.
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', `${appAccess.ACCESS_COLUMNS}, repo_url`
      );
      if (!app) {
        return res.status(404).json({ error: 'App not found' });
      }

      // #6497: a request's first page is its whole discussion, up to the
      // ceiling; an older page (before), a catch-up (after) and a permalink
      // window (around) keep the page limit, as every other stream does.
      const requestFirstPage = threadType === 'issue'
        && before == null && after == null && around == null;
      const limit = requestFirstPage
        ? Math.min(parseInt(req.query.limit, 10) || REQUEST_THREAD_CEILING, REQUEST_THREAD_CEILING)
        : pageLimit(req.query.limit);

      const appId = app.id;
      const viewerId = req.user.id;
      const thread = threadType ? { type: threadType, ref: threadRef } : null;
      const demo = IS_STAGING && req.query.demo === '1';

      // #2387 staging fixtures that no database row stands behind: the mock
      // reply thread, and a permalink or catch-up read on a mock id.
      if (demo && thread && thread.type === appChat.MESSAGE_THREAD) {
        const mock = stagingMockReplyThread(appId, thread.ref);
        if (mock) return res.json(mock);
      }
      if (demo && !thread && (around != null || after != null)) {
        const mock = stagingMockStreamPage(appId, { around, after, app });
        if (mock) return res.json(mock);
      }

      // A reply thread is readable exactly when its root is: a general-
      // stream message a person wrote in this app, by nobody this viewer
      // blocked.
      let rootRow = null;
      if (thread && thread.type === appChat.MESSAGE_THREAD) {
        rootRow = await appChat.findThreadRoot(pool, appId, thread.ref, viewerId);
        if (!rootRow) return res.status(404).json({ error: 'Message not found' });
      }
      // #4417: a topic's channel is readable whatever its state (a retired
      // one is history, read-only), and only a topic of THIS app is one.
      let topicChannel = null;
      if (thread && thread.type === appChat.CATEGORY_THREAD) {
        topicChannel = await require('../services/places').findTopic(pool, appId, thread.ref);
        if (!topicChannel) return res.status(404).json({ error: 'Channel not found' });
      }

      const stream = { appId, thread, viewerId };
      let rows;
      let hasMoreBefore = false;
      let hasMoreAfter = false;
      let focus = null;
      // #6497: the request's first-page comments, when this read asked for
      // them (null on every other read).
      let requestComments = null;
      if (around != null) {
        const target = await locateAround(appId, thread, around, viewerId);
        if (!target) return res.status(404).json({ error: 'Message not found' });
        // The anchor and up to half the page before it, the rest after;
        // one extra row each way answers "is there more".
        const olderCount = Math.floor((limit - 1) / 2) + 1;
        const newerCount = limit - olderCount;
        const older = await selectStream(pool, {
          ...stream, op: '<=', pivot: target.anchorId, order: 'DESC', limit: olderCount + 1,
        });
        const newer = await selectStream(pool, {
          ...stream, op: '>', pivot: target.anchorId, order: 'ASC', limit: newerCount + 1,
        });
        hasMoreBefore = older.length > olderCount;
        hasMoreAfter = newer.length > newerCount;
        rows = [...older.slice(0, olderCount).reverse(), ...newer.slice(0, newerCount)];
        focus = { message_id: target.messageId, thread_ref: target.threadRef };
      } else if (after != null) {
        const newer = await selectStream(pool, {
          ...stream, op: '>', pivot: after, order: 'ASC', limit: limit + 1,
        });
        hasMoreAfter = newer.length > limit;
        rows = newer.slice(0, limit);
        hasMoreBefore = (await selectStream(pool, {
          ...stream, op: '<=', pivot: after, order: 'DESC', limit: 1,
        })).length > 0;
      } else {
        // #6497: a request's first page reads its GitHub comments beside
        // its own rows, so the page waits for the slower of the two rather
        // than for both one after the other. Every other read passes null.
        const olderRead = selectStream(pool, before != null
          ? { ...stream, op: '<', pivot: before, order: 'DESC', limit: limit + 1 }
          : { ...stream, order: 'DESC', limit: limit + 1 });
        const commentsRead = requestFirstPage
          ? require('./issues').readRequestComments(pool, app, threadRef, {
            demo, max: github.ISSUE_COMMENTS_MAX,
          })
          : null;
        const [older, comments] = await Promise.all([olderRead, commentsRead]);
        requestComments = comments || null;
        hasMoreBefore = older.length > limit;
        rows = older.slice(0, limit).reverse();
        if (before != null) {
          hasMoreAfter = (await selectStream(pool, {
            ...stream, op: '>=', pivot: before, order: 'ASC', limit: 1,
          })).length > 0;
        }
      }

      const messages = await hydrateRows(rows, { appId, viewerId, general: !thread || !!topicChannel });
      const root = rootRow
        ? (await hydrateRows([rootRow], { appId, viewerId, general: true }))[0]
        : null;

      // The empty-transcript fallback described at stagingMockGroupChat, and
      // the pinned demo topics described at PINNED_DEMO_THREADS. Only a first
      // page: a `before` cursor is the client paging PAST what it already
      // has, and answering that with the same rows again would loop the
      // transcript.
      if (demo && before == null && after == null && around == null) {
        const mock = stagingDemoTranscript(appId, thread, messages, app);
        if (mock) {
          return res.json({
            messages: mock,
            has_more_before: false,
            has_more_after: false,
            ...(requestComments ? { request_comments: requestComments } : {}),
          });
        }
      }

      const body = { messages, has_more_before: hasMoreBefore, has_more_after: hasMoreAfter };
      if (requestComments) body.request_comments = requestComments;
      // #6391: in a request's or a change's thread, the bot's reply carries a
      // second button set for members it did not answer. Whether this reader
      // is one is said once here, so the thread can draw it; posting needs
      // membership anyway, so anyone else sees no buttons.
      if (threadType === 'issue' || threadType === 'session') {
        body.viewer_member = viewerId
          ? await communities.isMember(pool, appId, viewerId).catch(() => false)
          : false;
      }
      if (focus) body.focus = focus;
      if (root) body.root = root;
      // The general stream's first page says where this reader's reading
      // stood: read here, before the open marks it read, so the channel can
      // open at its first unread message (public/js/group-chat.js
      // _takeUnreadMark). Absent for a reader with no cursor.
      if (!thread && before == null && after == null && around == null) {
        const read = await appChat.readPosition(pool, appId, viewerId);
        if (read) body.read = { last_read_message_id: read.lastReadMessageId, unread_count: read.unreadCount };
      }
      // #4417: a topic channel's first page says the same about its own
      // cursor, and whether it still takes posts.
      if (topicChannel) {
        body.channel = { state: topicChannel.topic_state || 'live' };
        if (before == null && after == null && around == null) {
          const read = await appChat.categoryReadPosition(pool, appId, thread.ref, viewerId);
          if (read) body.read = { last_read_message_id: read.lastReadMessageId, unread_count: read.unreadCount };
        }
      }
      res.json(body);
    } catch (err) {
      log.error('chat', 'Failed to load messages', { message: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // One page of one stream, newest-first or oldest-first around a pivot id.
  // `op` and `order` come from the fixed sets below, never from a request.
  async function selectStream(db, { appId, thread, viewerId, op = null, pivot = null, order, limit }) {
    if (op && !PIVOT_OPS.has(op)) throw new Error(`bad pivot op: ${op}`);
    const direction = order === 'ASC' ? 'ASC' : 'DESC';
    const params = [appId];
    let where = 'm.app_id = $1';
    const topic = !!thread && thread.type === appChat.CATEGORY_THREAD;
    let topicIndex = null;
    if (topic) {
      params.push(thread.ref);
      topicIndex = params.length;
    } else if (thread) {
      params.push(thread.type, thread.ref);
      // #6019: a request's page reads its whole thread: what was said on
      // every request in it (a thread holds more than one once two were
      // merged), oldest first. 1 Nov 2026 (one page per thread): and what
      // was said and done on its changes, which have no page of their own
      // now, for every change this viewer may read (threads.js
      // visibleChangeSql). 25 Dec 2026: and the votes cast on a vote to
      // close it, as a change's are: a reason given with one was drawn
      // nowhere. A decision's own replies stay folded under its row on the
      // page, so they are not read here.
      if (thread.type === 'issue') {
        params.push(viewerId);
        const reader = params.length;
        const own = '(SELECT r.thread_id FROM requests r WHERE r.app_id = $1 AND r.number = $3)';
        where += ` AND ((m.thread_type = $2 AND (m.thread_ref = $3 OR (m.thread_id IS NOT NULL AND m.thread_id = ${own})))
            OR (m.thread_type = 'session' AND m.thread_id IS NOT NULL AND m.thread_id = ${own}
              AND EXISTS (SELECT 1 FROM chat_sessions s
                           WHERE s.id = m.thread_ref AND s.app_id = $1 AND s.thread_id = m.thread_id
                             AND s.is_headless = FALSE
                             AND ${threadsService.visibleChangeSql('s', `$${reader}`)}))
            OR (m.thread_type = 'governance' AND m.msg_type = 'vote' AND m.thread_id IS NOT NULL AND m.thread_id = ${own}
              AND EXISTS (SELECT 1 FROM issues gi
                           WHERE gi.id = m.thread_ref AND gi.app_id = $1 AND gi.kind = 'close_issue')))`;
        // #6229: a bot note written both on the request and on the change's
        // own thread is one note. The change's page IS this page now (1 Nov
        // 2026), so its copy is the twin of the request's and is not drawn:
        // the issue copy is kept. Three shapes are folded, each only for a
        // session row with an issue twin in the same thread: a bot post
        // (the same post mark, or the same bot's same words within 10 s,
        // the request's copy possibly leading with @handles), a plan card
        // for the same version, and the workflow's promote line beside the
        // bot's own "I built this" note for the same change. The bot is
        // known by the mark post() writes on its issue copy, so this reads
        // chat_messages alone (no users join). A person's rows are never
        // folded.
        where += ` AND NOT (m.thread_type = 'session' AND EXISTS (
          SELECT 1 FROM chat_messages twin
           WHERE twin.app_id = $1 AND twin.thread_type = 'issue'
             AND twin.thread_id = m.thread_id
             AND (
               (m.metadata->>'hrbotPost' IS NOT NULL
                AND twin.metadata->>'hrbotPost' = m.metadata->>'hrbotPost')
               OR (twin.metadata->>'hrbotPost' IS NOT NULL
                   AND twin.user_id IS NOT NULL AND twin.user_id = m.user_id
                   AND ABS(EXTRACT(EPOCH FROM (twin.created_at - m.created_at))) <= 10
                   AND (twin.content = m.content
                        OR right(twin.content, length(m.content) + 1) = ' ' || m.content))
               OR (m.msg_type = 'spec_share' AND twin.msg_type = 'spec_share'
                   AND m.metadata->'specShare'->>'sessionId' IS NOT NULL
                   AND twin.metadata->'specShare'->>'sessionId' = m.metadata->'specShare'->>'sessionId'
                   AND twin.metadata->'specShare'->>'version' = m.metadata->'specShare'->>'version')
               OR (m.msg_type = 'vote' AND m.user_id IS NULL
                   AND twin.user_id IS NOT NULL
                   AND twin.metadata->>'hrbotPost' IS NOT NULL
                   AND twin.metadata->'vote'->>'sessionId' IS NOT NULL
                   AND twin.metadata->'vote'->>'sessionId' = m.metadata->'vote'->>'sessionId')
             )
        ))`;
      } else {
        where += ' AND m.thread_type = $2 AND m.thread_ref = $3';
      }
      // #5249: a request's or a proposal's thread does not draw the system
      // lines a kudos bounty wrote there ("… placed a bounty (kudos) on
      // issue #n", "Bounty on issue #n (k kudos) awarded to …") while kudos
      // is parked. The rows stay; services/kudos-parked.js holds the shapes.
      if (thread.type === 'issue' || thread.type === 'session') {
        where += ` AND ${parkedSystemLineSql('m')}`;
      }
    }
    if (op) {
      params.push(pivot);
      where += ` AND m.id ${op} $${params.length}`;
    }
    params.push(viewerId);
    const viewerIndex = params.length;
    // The general stream (#2387 follow-up): its own messages, and the live
    // replies of its reply threads, which the transcript draws as a line each
    // where they landed. A deleted reply leaves no line; neither does a reply
    // under a root by somebody the viewer blocked. #4417: only the replies
    // whose root is IN the general stream: a reply thread can start in a
    // topic's channel now, and its replies are drawn there.
    if (!thread) {
      where += ` AND (m.thread_type IS NULL OR (
        m.thread_type = 'message' AND m.deleted_at IS NULL
        AND EXISTS (
          SELECT 1 FROM chat_messages general_root
           WHERE general_root.id = m.thread_ref AND general_root.thread_type IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM chat_messages hidden_root
            JOIN user_blocks hb ON hb.blocked_user_id = hidden_root.user_id
           WHERE hidden_root.id = m.thread_ref AND hb.blocker_id = $${viewerIndex}
        )))`;
    }
    // #4417: a topic's channel is the general stream's shape one level down:
    // its own messages, and the live replies of reply threads that start in
    // it, under the same blocking rule.
    if (topic) {
      where += ` AND ((m.thread_type = 'category' AND m.thread_ref = $${topicIndex}) OR (
        m.thread_type = 'message' AND m.deleted_at IS NULL
        AND EXISTS (
          SELECT 1 FROM chat_messages topic_root
           WHERE topic_root.id = m.thread_ref AND topic_root.app_id = m.app_id
             AND topic_root.thread_type = 'category' AND topic_root.thread_ref = $${topicIndex}
        )
        AND NOT EXISTS (
          SELECT 1 FROM chat_messages hidden_root
            JOIN user_blocks hb ON hb.blocked_user_id = hidden_root.user_id
           WHERE hidden_root.id = m.thread_ref AND hb.blocker_id = $${viewerIndex}
        )))`;
    }
    params.push(limit);
    const { rows } = await db.query(
      `SELECT m.id, m.user_id, u.username, m.content, m.msg_type, m.metadata,
              m.thread_type, m.thread_ref, m.created_at, m.edited_at, m.posted_via,
              m.deleted_at, m.moderation_hidden_at, av.id AS avatar_id
         FROM chat_messages m
         LEFT JOIN users u ON m.user_id = u.id
         LEFT JOIN user_avatars av ON av.user_id = u.id
        WHERE ${where}
          AND NOT EXISTS (
            SELECT 1 FROM user_blocks blocked
             WHERE blocked.blocker_id = $${viewerIndex}
               AND blocked.blocked_user_id = m.user_id
          )
        ORDER BY m.id ${direction}
        LIMIT $${params.length}`,
      params
    );
    return rows;
  }

  // Where an `around` window centres. The message must be visible (in this
  // app, by nobody the viewer blocked) and in the stream being read — or,
  // when reading the general stream, a reply whose visible root is in it,
  // in which case the window centres on the root.
  async function locateAround(appId, thread, messageId, viewerId) {
    const { rows } = await pool.query(
      `SELECT target.id, target.thread_type, target.thread_ref
         FROM chat_messages target
        WHERE target.id = $1 AND target.app_id = $2
          AND NOT EXISTS (
            SELECT 1 FROM user_blocks blocked
             WHERE blocked.blocker_id = $3 AND blocked.blocked_user_id = target.user_id
          )`,
      [messageId, appId, viewerId]
    );
    const target = rows[0];
    if (!target) return null;
    const replyRoot = target.thread_type === appChat.MESSAGE_THREAD ? Number(target.thread_ref) : null;
    const inStream = thread
      ? target.thread_type === thread.type && Number(target.thread_ref) === thread.ref
      : target.thread_type == null;
    if (inStream) return { anchorId: target.id, messageId: target.id, threadRef: replyRoot };
    // A reply, read from the stream its root is in: the general one, or
    // (#4417) a topic's channel.
    const topic = !!thread && thread.type === appChat.CATEGORY_THREAD;
    if ((!thread || topic) && replyRoot) {
      const root = await appChat.findThreadRoot(pool, appId, replyRoot, viewerId);
      if (!root) return null;
      const rootHere = topic
        ? root.thread_type === appChat.CATEGORY_THREAD && Number(root.thread_ref) === thread.ref
        : root.thread_type == null;
      if (!rootHere) return null;
      return { anchorId: root.id, messageId: target.id, threadRef: root.id };
    }
    return null;
  }

  // Everything a transcript row carries beyond its columns. The quote check
  // is part of the read (a blocked author's words must not leak through a
  // reply); the rest is decoration, and a failure in any of it renders the
  // row without that decoration rather than failing the read.
  async function hydrateRows(rows, { appId, viewerId, general }) {
    const messages = rows.map(appChat.shapeRow);
    const live = messages.filter((m) => !m.deleted);
    const liveIds = live.map((m) => m.id);

    // A reply can quote a blocked author's text even when its own sender
    // remains visible: hide that quote for this viewer. #2387: a quote of a
    // message deleted since keeps who said it and loses what.
    const quotedIds = live.map((m) => Number(m.metadata?.quote?.refMsgId))
      .filter((id) => Number.isInteger(id) && id > 0);
    if (quotedIds.length) {
      const { rows: quoted } = await pool.query(
        `SELECT quoted.id, (quoted.deleted_at IS NOT NULL) AS deleted,
                (quoted.moderation_hidden_at IS NOT NULL OR EXISTS (
                  SELECT 1 FROM user_blocks blocked
                   WHERE blocked.blocker_id = $1 AND blocked.blocked_user_id = quoted.user_id
                )) AS hidden
           FROM chat_messages quoted
          WHERE quoted.id = ANY($2::int[])`,
        [viewerId, quotedIds]
      );
      const byId = new Map(quoted.map((row) => [Number(row.id), row]));
      for (const m of live) {
        const q = byId.get(Number(m.metadata?.quote?.refMsgId));
        if (!q) continue;
        if (q.hidden) {
          m.metadata = { ...m.metadata, quote: null };
        } else if (q.deleted) {
          m.metadata = { ...m.metadata, quote: { ...m.metadata.quote, snippet: '', deleted: true } };
        }
      }
    }

    // A deleted row lost its reactions, bookmarks and notifications with
    // its text, so it answers the decorations without asking.
    for (const m of messages) {
      if (!m.deleted) continue;
      m.reactions = [];
      m.bookmarked = false;
      m.has_unread_notification = false;
    }

    // #25: attach emoji reactions so the chat renders them on load (live
    // updates arrive separately over the per-app WS 'reaction' event).
    try {
      const { getReactionsForMessages } = require('../services/ws');
      const byId = await getReactionsForMessages(pool, liveIds, viewerId);
      for (const m of live) m.reactions = byId[m.id] || [];
    } catch (err) {
      log.warn('chat', 'reaction hydrate failed', { message: err.message });
    }

    // #1280: per-message saved flag, so a loaded page renders its
    // bookmark buttons already filled in. Same non-fatal contract as the
    // reaction and unread-dot hydrates around it — a failure here must
    // never break loading the chat, it just renders every button empty.
    try {
      const savedIds = await messageBookmarks.savedMessageIdsFor(pool, viewerId, liveIds);
      for (const m of live) m.bookmarked = savedIds.has(m.id);
    } catch (err) {
      log.warn('chat', 'bookmark hydrate failed', { message: err.message });
    }

    // Per-message unread dot: flag any message this user has an unread
    // mention/reply/reaction/thread-reply notification for, so the chat
    // renders a dot next to it. Live messages (over the WS) can't yet carry
    // this flag, so the dot is driven by this loaded-history flag plus
    // client-side reconciliation on notifications_changed. Non-fatal: a
    // failure here must never break loading the chat.
    try {
      const notifications = require('../services/notifications');
      const unreadIds = await notifications.unreadMessageIdsForUser(pool, viewerId, liveIds);
      for (const m of live) m.has_unread_notification = unreadIds.has(m.id);
    } catch (err) {
      log.warn('chat', 'unread-dot hydrate failed', { message: err.message });
    }

    // #2387 follow-up: a reply drawn in the general stream names the message
    // its thread hangs off — the start of it, as the line reads it out.
    const rootIds = [...new Set(messages
      .filter((m) => m.thread_type === appChat.MESSAGE_THREAD).map((m) => Number(m.thread_ref)))];
    if (general && rootIds.length) {
      try {
        const { rows: roots } = await pool.query(
          `SELECT r.id, r.content, r.deleted_at, u.username
             FROM chat_messages r
             LEFT JOIN users u ON u.id = r.user_id
            WHERE r.id = ANY($1::int[]) AND r.app_id = $2`,
          [rootIds, appId]
        );
        const byId = new Map(roots.map((r) => [Number(r.id), {
          id: Number(r.id), username: r.username || null,
          content: r.deleted_at ? '' : appChat.snippet(r.content), deleted: !!r.deleted_at,
        }]));
        for (const m of messages) {
          if (m.thread_type === appChat.MESSAGE_THREAD) m.thread_root = byId.get(Number(m.thread_ref)) || null;
        }
      } catch (err) {
        log.warn('chat', 'thread root hydrate failed', { message: err.message });
      }
    }

    // #2387: a general-stream row with visible replies says how many, when
    // the last one came, and who is in it. A deleted root keeps its thread.
    for (const m of messages) m.thread = null;
    if (general && messages.length) {
      try {
        const summaries = await appChat.threadSummaries(
          pool, appId,
          messages.filter((m) => m.thread_type == null || m.thread_type === appChat.CATEGORY_THREAD).map((m) => m.id),
          viewerId
        );
        for (const m of messages) m.thread = summaries.get(Number(m.id)) || null;
      } catch (err) {
        log.warn('chat', 'thread summary hydrate failed', { message: err.message });
      }
    }
    return messages;
  }

  // Bearer-compatible group-chat write path. The browser normally sends
  // these over /ws/chat/:slug, but CLI/MCP clients authenticate with an API
  // bearer rather than a browser session cookie. Route the JSON request
  // through the same handler so persistence, thread validation, broadcasts,
  // events, mentions, replies, and unread-state updates cannot drift.
  router.post('/api/apps/:slug/messages', groupChatWriteLimiter, communities.requireAppMembership(pool), async (req, res) => {
    try {
      // Posting is collab-gated and returns the same 404 for a missing app
      // and denied access, so private app slugs cannot be enumerated.
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });

      // Validate only after the existence-hiding gate. A denied caller gets
      // the same 404 regardless of whether its payload happens to be valid.
      const body = req.body;
      if (!body || Array.isArray(body) || typeof body !== 'object') {
        return res.status(400).json({ error: 'A non-empty content string is required' });
      }
      const attIds = attachmentsSvc.sanitizeAttachmentIds(body.attachment_ids);
      if (attIds === null) {
        return res.status(400).json({ error: 'attachment_ids must be at most four attachment ids.' });
      }
      const content = typeof body.content === 'string' ? body.content : '';
      if (!content.trim() && !attIds.length) {
        return res.status(400).json({ error: 'A non-empty content string is required, unless files are attached.' });
      }

      const hasThreadType = Object.prototype.hasOwnProperty.call(body, 'thread_type');
      const hasThreadRef = Object.prototype.hasOwnProperty.call(body, 'thread_ref');
      let thread = null;
      if (hasThreadType || hasThreadRef) {
        const ref = parseThreadRef(body.thread_ref);
        if (!hasThreadType || !hasThreadRef
            || !THREAD_TYPES.has(body.thread_type) || ref == null) {
          return res.status(400).json({ error: 'Invalid thread_type/thread_ref' });
        }
        thread = { type: body.thread_type, ref };
      }

      const { handleMessage } = require('../services/ws');
      // #6730: a client key is the composer's own per-press mark, so a
      // retry after a slow answer returns the row the first attempt stored.
      const clientKey = typeof body.client_key === 'string' && body.client_key ? body.client_key : null;
      const result = await handleMessage(
        pool,
        // `postedVia` rides on the CLIENT, beside the identity it qualifies,
        // rather than in the message: it describes who is holding the pen,
        // and the body is the one thing a caller gets to write.
        { user: req.user, appId: app.id, appSlug: app.slug, postedVia: postedViaFor(req) },
        { type: 'chat', content, ...(clientKey ? { clientKey } : {}), ...(attIds.length ? { attachmentIds: attIds } : {}), ...(thread ? { thread } : {}) }
      );
      if (!result?.ok) {
        if (result?.code === 'not_collaborator') {
          return res.status(404).json({ error: 'App not found' });
        }
        if (result?.code === 'write_access_failed') {
          return res.status(503).json({ error: 'temporarily_unavailable' });
        }
        if (result?.code === 'invalid_thread') {
          return res.status(400).json({ error: 'Invalid thread_type/thread_ref' });
        }
        if (result?.code === 'invalid_attachment_ids') {
          return res.status(400).json({ error: 'attachment_ids must be at most four attachment ids.' });
        }
        if (result?.code === 'attachment_not_owned') {
          return res.status(400).json({ error: 'Those files are not yours to attach, or were already sent.' });
        }
        if (result?.code === 'empty_message') {
          return res.status(400).json({ error: 'A non-empty content string is required, unless files are attached.' });
        }
        if (result?.code === 'channel_moved') {
          return res.status(409).json({ error: communities.CHANNEL_MOVED, code: 'channel_moved' });
        }
        if (result?.code === 'topic_closed') {
          return res.status(409).json({ error: require('../services/ws').TOPIC_CLOSED_MESSAGE, code: 'topic_closed' });
        }
        log.error('chat', 'Canonical chat write returned no result', {
          slug: req.params.slug, code: result?.code,
        });
        return res.status(500).json({ error: 'Internal server error' });
      }

      const message = result.message;
      // #6730: the same client key sent again answers with the row the first
      // send stored, and says so with 200 rather than a fresh 201.
      return res.status(result.duplicate ? 200 : 201).json({
        message: {
          id: message.id,
          user_id: message.userId,
          username: message.username,
          content: message.content,
          msg_type: message.msgType,
          metadata: message.metadata || {},
          thread_type: message.thread?.type || null,
          thread_ref: message.thread?.ref || null,
          created_at: message.createdAt,
          edited_at: null,
          reactions: [],
          posted_via: message.postedVia || null,
        },
      });
    } catch (err) {
      log.error('chat', 'Failed to post message', {
        slug: req.params.slug, message: err.message,
      });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ── #2387: deleting your own message ─────────────────────────────
  //
  //   DELETE /api/apps/:slug/messages/:id
  //   → 200 { ok: true, id, thread_type, thread_ref, deleted: true }
  //     404 { error: 'Message not found' } | 403 { error: 'not_author' }
  //
  // The REST twin of the socket's `{ type: 'delete', id }`: both run the one
  // canonical handler (ws.handleMessage → services/app-chat.js), which
  // clears the row, removes its attachments, reactions, bookmarks and
  // notifications, and broadcasts `chat_delete` (plus `thread_summary` for a
  // reply) to the app's room. Idempotent: deleting an already-deleted
  // message of yours answers 200 again. View-gated, not collab-gated, like
  // the socket: someone who has since lost collaborator access can still
  // take back what they wrote, and authorship is the real gate.
  router.delete('/api/apps/:slug/messages/:id', groupChatWriteLimiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const messageId = parseThreadRef(req.params.id);
    if (messageId == null) return res.status(404).json({ error: 'Message not found' });
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const { handleMessage } = require('../services/ws');
      const result = await handleMessage(
        pool,
        { user: req.user, appId: app.id, appSlug: app.slug },
        { type: 'delete', id: messageId }
      );
      if (!result?.ok) {
        if (result?.code === 'not_author') return res.status(403).json({ error: 'not_author' });
        return res.status(404).json({ error: 'Message not found' });
      }
      return res.json({
        ok: true,
        id: result.message.id,
        thread_type: result.message.thread_type,
        thread_ref: result.message.thread_ref,
        deleted: true,
      });
    } catch (err) {
      log.error('chat', 'Failed to delete message', {
        slug: req.params.slug, message: err.message,
      });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ── Editing your own message, over REST (the Discussion, 26 Nov 2026) ──
  //
  //   PATCH /api/apps/:slug/messages/:id  { content }
  //   → 200 { ok: true, id, content, edited_at }
  //     400 { error: 'empty' } | 403 { error: 'not_author' }
  //     404 { error: 'Message not found' } | 409 { error: 'message_deleted' }
  //
  // The REST twin of the socket's `{ type: 'edit', messageId, content }`,
  // run by the same handler (ws.handleMessage), which checks the author,
  // trims and caps the words, and broadcasts `chat_edit` to the room. The
  // project's Discussion edits a post or a reply through it; the socket is
  // the chat's. Collab-gated by the handler, as every write is.
  router.patch('/api/apps/:slug/messages/:id', groupChatWriteLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const messageId = parseThreadRef(req.params.id);
    if (messageId == null) return res.status(404).json({ error: 'Message not found' });
    const content = req.body && typeof req.body.content === 'string' ? req.body.content : '';
    if (!content.trim()) return res.status(400).json({ error: 'empty' });
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const { handleMessage } = require('../services/ws');
      const result = await handleMessage(
        pool,
        { user: req.user, appId: app.id, appSlug: app.slug },
        { type: 'edit', messageId, content }
      );
      if (!result?.ok) {
        if (result?.code === 'not_author') return res.status(403).json({ error: 'not_author' });
        if (result?.code === 'message_deleted') return res.status(409).json({ error: 'message_deleted' });
        if (result?.code === 'empty') return res.status(400).json({ error: 'empty' });
        if (result?.code === 'write_access_failed') return res.status(503).json({ error: 'Try again' });
        return res.status(404).json({ error: 'Message not found' });
      }
      return res.json({ ok: true, id: messageId, content: result.content, edited_at: result.editedAt });
    } catch (err) {
      log.error('chat', 'Failed to edit message', { slug: req.params.slug, message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ── A reaction, over REST (the hub's Discussion, 26 Nov 2026) ─────
  //
  //   POST /api/apps/:slug/messages/:id/reactions  { emoji, on? }
  //   → 200 { reactions: [{ emoji, count, users, reacted }] }
  //     404 { error: 'Message not found' }
  //
  // The REST twin of the socket's `{ type: 'react' }`, for the hub's
  // Discussion card, which draws #general without holding the app's chat
  // socket (frontend/src/features/dev-board/workshop/hub-discussion.tsx).
  // Both run the one canonical handler (ws.handleMessage), which toggles the
  // emoji, broadcasts the new aggregate to the room and tells the author, so
  // a reaction here reaches an open chat exactly as one made there does.
  // Collab-gated by that handler, as the socket's is; like the socket it
  // asks nobody to join. `on` (optional) is the state the reaction should
  // end in: a tap repeated after a slow answer changes nothing twice.
  router.post('/api/apps/:slug/messages/:id/reactions', groupChatWriteLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const messageId = parseThreadRef(req.params.id);
    if (messageId == null) return res.status(404).json({ error: 'Message not found' });
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
      if (!emoji || emoji.length > 16 || /\s/.test(emoji)) {
        return res.status(400).json({ error: 'One emoji is required' });
      }
      const ws = require('../services/ws');
      const want = typeof req.body?.on === 'boolean' ? req.body.on : null;
      if (want !== null) {
        // #7225: this path answers before the handler runs, so it makes the
        // handler's own check first: the message is a live one of THIS
        // project, by somebody the caller has not blocked. Without it, any
        // project's collaborator could read who reacted to any message id.
        const { rows: found } = await pool.query(
          `SELECT 1 FROM chat_messages m
            WHERE m.id = $1 AND m.app_id = $2
              AND m.deleted_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM user_blocks blocked
                 WHERE blocked.blocker_id = $3 AND blocked.blocked_user_id = m.user_id
              )`,
          [messageId, app.id, req.user.id]
        );
        if (!found.length) return res.status(404).json({ error: 'Message not found' });
        const { rows } = await pool.query(
          `SELECT 1 FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
          [messageId, req.user.id, emoji]
        );
        if (rows.length > 0 === want) {
          const byId = await ws.getReactionsForMessages(pool, [messageId], req.user.id);
          return res.json({ reactions: viewerReactions(byId[messageId], req.user.username) });
        }
      }
      const result = await ws.handleMessage(
        pool,
        { user: req.user, appId: app.id, appSlug: app.slug },
        { type: 'react', messageId, emoji }
      );
      if (result && result.ok === false) {
        if (result.code === 'not_collaborator') return res.status(404).json({ error: 'App not found' });
        if (result.code === 'write_access_failed') return res.status(503).json({ error: 'temporarily_unavailable' });
        return res.status(404).json({ error: 'Message not found' });
      }
      const byId = await ws.getReactionsForMessages(pool, [messageId], req.user.id);
      return res.json({ reactions: viewerReactions(byId[messageId], req.user.username) });
    } catch (err) {
      log.error('chat', 'Failed to react', { slug: req.params.slug, message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ── #2387: the read cursor ───────────────────────────────────────
  //
  //   POST /api/apps/:slug/messages/read    { message_id } → { unread_count }
  //   POST /api/apps/:slug/messages/unread  { message_id } → { unread_count }
  //
  // `read` moves this viewer's position in the app's general stream forward
  // to the message (never back); `unread` moves it back to just before the
  // message, so it and everything after it is unread again (never forward).
  // The message must be a general-stream message of this app: 404
  // otherwise. `unread_count` is the same number the Messages list shows
  // for the app (general stream, from other people, not deleted, not from
  // anybody the viewer blocked).
  //
  // Nothing advances the cursor on a READ of the transcript: opening a chat
  // through an agent's connector is not the person reading
  // it, and a "mark unread" would not survive the next reload if loading
  // the page marked it read again. The client says so explicitly; posting
  // in the general stream is the one implicit move (services/ws.js).
  async function moveReadCursor(req, res, move) {
    res.set('Cache-Control', 'private, no-store');
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      // Validated after the existence-hiding gate, as the write route is.
      const messageId = parseThreadRef(req.body && req.body.message_id);
      if (messageId == null) {
        return res.status(400).json({ error: 'A positive integer message_id is required' });
      }
      // #4417: `thread_type: 'category'` and its `thread_ref` move a topic
      // channel's own cursor instead (app_category_chat_reads). The bell's
      // small-group row is about the general stream, so it is left alone.
      const body = req.body || {};
      if (body.thread_type != null || body.thread_ref != null) {
        const ref = parseThreadRef(body.thread_ref);
        if (body.thread_type !== appChat.CATEGORY_THREAD || ref == null) {
          return res.status(400).json({ error: 'Invalid thread_type/thread_ref' });
        }
        // A staging `?demo=1` topic channel's rows are mock ones.
        if (IS_STAGING && req.query.demo === '1' && isTopicMockId(messageId)) {
          return res.json({ unread_count: 0 });
        }
        const moved = await appChat.moveCategoryCursor(pool, {
          appId: app.id, categoryId: ref, userId: req.user.id, messageId, unread: move === 'unread',
        });
        if (!moved.ok) return res.status(404).json({ error: 'Message not found' });
        return res.json({ unread_count: moved.unread_count });
      }
      if (IS_STAGING && req.query.demo === '1') {
        const mock = stagingMockUnreadCount(app.id, messageId, move);
        if (mock != null) return res.json({ unread_count: mock });
      }
      const result = move === 'read'
        ? await appChat.markRead(pool, { appId: app.id, userId: req.user.id, messageId })
        : await appChat.markUnread(pool, { appId: app.id, userId: req.user.id, messageId });
      if (!result.ok) return res.status(404).json({ error: 'Message not found' });
      // Read in the discussion is read in the bell: a small group's row
      // about messages up to here is done with, so the next message rings
      // again (services/group-channel-notify.js). "Mark unread" leaves the
      // bell alone. Non-fatal: the cursor already moved.
      if (move === 'read') {
        try {
          const cleared = await groupChannelNotify.markChannelRead(pool, req.user.id, app.id, messageId);
          if (cleared > 0) {
            require('../services/ws').pushNotificationToUser(req.user.id, { type: 'notifications_changed' });
          }
        } catch (err) {
          log.warn('chat', 'Could not clear discussion notifications', { slug: req.params.slug, message: err.message });
        }
      }
      return res.json({ unread_count: result.unread_count });
    } catch (err) {
      log.error('chat', `Failed to mark ${move}`, { slug: req.params.slug, message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  }

  router.post('/api/apps/:slug/messages/read', appChatReadLimiter, sameOriginBrowserOnly,
    (req, res) => moveReadCursor(req, res, 'read'));
  router.post('/api/apps/:slug/messages/unread', appChatReadLimiter, sameOriginBrowserOnly,
    (req, res) => moveReadCursor(req, res, 'unread'));

  // ── #1280: saving (bookmarking) a group-chat message ─────────────
  //
  // PUT saves, DELETE unsaves, and both are idempotent — the button is a
  // toggle and two tabs (or a double-tap) must not be able to disagree
  // about the result. The saved list is read back through the
  // notifications payload (`savedMessages`), which is what renders the
  // drawer's pinned "Saved" section.
  //
  // Gated on 'view', not 'collab' (#621): a read-only viewer may save what
  // they can read. The message must belong to the named app, so the slug's
  // access check is the real gate rather than decoration — otherwise any
  // public app's slug would unlock every message id on the platform.
  async function resolveBookmarkTarget(req, res) {
    // parseThreadRef is named for its first caller, but what it enforces is
    // "a positive PostgreSQL INTEGER" — the same bound a message id has, so
    // reusing it keeps one definition of that rule rather than two.
    const messageId = parseThreadRef(req.params.id);
    if (messageId == null) {
      res.status(404).json({ error: 'Message not found' });
      return null;
    }
    const app = await appAccess.getAppForUser(
      pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
    );
    if (!app) {
      res.status(404).json({ error: 'App not found' });
      return null;
    }
    const { rows } = await pool.query(
      `SELECT id, deleted_at FROM chat_messages WHERE id = $1 AND app_id = $2`,
      [messageId, app.id]
    );
    if (!rows.length) {
      res.status(404).json({ error: 'Message not found' });
      return null;
    }
    // #2387: a deleted message has nothing left to save. Unsaving stays
    // allowed (and is a no-op: the delete removed every bookmark of it).
    if (rows[0].deleted_at && req.method === 'PUT') {
      res.status(409).json({ error: 'message_deleted' });
      return null;
    }
    return messageId;
  }

  router.put('/api/apps/:slug/messages/:id/bookmark', messageBookmarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const messageId = await resolveBookmarkTarget(req, res);
      if (messageId == null) return undefined;
      await messageBookmarks.save(pool, req.user.id, messageId);
      return res.json({ bookmarked: true });
    } catch (err) {
      log.error('chat', 'Failed to save message', {
        slug: req.params.slug, message: err.message,
      });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.delete('/api/apps/:slug/messages/:id/bookmark', messageBookmarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const messageId = await resolveBookmarkTarget(req, res);
      if (messageId == null) return undefined;
      const removed = await messageBookmarks.remove(pool, req.user.id, messageId);
      return res.json({ bookmarked: false, removed });
    } catch (err) {
      log.error('chat', 'Failed to unsave message', {
        slug: req.params.slug, message: err.message,
      });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // ── B9: asking Homeroom bot from the chat ───────────────────────────
  //
  // A message that mentions Homeroom bot is handed to it by the room itself
  // (services/ws.js, homeroom-bot-chat.js). These two are the rest:
  //
  //   GET  /api/apps/:slug/my-bot-requests
  //     → { bot, builds, cards }: the cards under the viewer's OWN messages
  //       that asked the bot for something, for the chat to draw again after
  //       a reload. Read from chat_bot_requests by requester, never from
  //       chat_messages, so nobody else's card can come back.
  //   POST /api/apps/:slug/messages/:id/request  { dismiss? }
  //     → "Make this a request" on a message of the viewer's own (or File it
  //       under the card that asked first): the same as a mention, without
  //       the read. `dismiss` is Not now. Members only, from the person's own
  //       browser, and capped per person by the service.
  router.get('/api/apps/:slug/my-bot-requests', appChatLoadLimiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const app = await appAccess.getAppForUser(pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS);
      if (!app) return res.status(404).json({ error: 'App not found' });
      const out = await require('../services/homeroom-bot-chat').myRequests(pool, { app, user: req.user });
      return res.json(out);
    } catch (err) {
      log.error('chat', 'Failed to read the viewer\'s chat requests', { slug: req.params.slug, message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/api/apps/:slug/messages/:id/request', groupChatWriteLimiter, sameOriginBrowserOnly,
    communities.requireAppMembership(pool), async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
      try {
        const app = await appAccess.getAppForUser(pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS);
        if (!app) return res.status(404).json({ error: 'App not found' });
        const botChat = require('../services/homeroom-bot-chat');
        const [project, person] = await Promise.all([botChat.appRow(pool, app.id), botChat.personRow(pool, req.user.id)]);
        if (!project || !person) return res.status(404).json({ error: 'App not found' });
        const out = await botChat.requestFromMessage(pool, config, {
          app: project, user: person, messageId: req.params.id, dismiss: req.body?.dismiss === true,
        });
        if (!out.ok) return res.status(out.status || 400).json({ error: out.error, code: out.code || null, card: out.card || null });
        return res.json(out);
      } catch (err) {
        log.error('chat', 'Failed to make a message a request', { slug: req.params.slug, message: err.message });
        return res.status(500).json({ error: 'Internal server error' });
      }
    });

  //   POST /api/apps/:slug/messages/:id/bot-offer  { choice: 'yes' | 'no' | 'first', offerId? }
  //     → a tap under one of Homeroom bot's offers in a thread
  //       (homeroom-bot-voice.js decideOffer): File it, Withdraw it or
  //       Propose to close, or Not now / Keep it. Only the person it was
  //       offered to (or any member, for an "already works" note's Propose
  //       to close, #6321), once, and every gate the offer met is read again.
  //       Members only, from the person's own browser. `offerId` is the card
  //       the buttons are for (their message's metadata.homeroomBot.offer.id);
  //       a refusal answers { error, code, reason? }, its `code` what the
  //       buttons' line says (expired, retired, gone, already_decided, ...).
  router.post('/api/apps/:slug/messages/:id/bot-offer', groupChatWriteLimiter, sameOriginBrowserOnly,
    communities.requireAppMembership(pool), async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
      const choice = req.body?.choice;
      // #6211: an overlap note's third choice (build this one first) too.
      if (choice !== 'yes' && choice !== 'no' && choice !== 'first') {
        return res.status(400).json({ error: 'Choose yes or no.', code: 'no_such_choice' });
      }
      const offerId = Number.isSafeInteger(Number(req.body?.offerId)) && Number(req.body.offerId) > 0 ? Number(req.body.offerId) : null;
      // #6305: a many-project card's File on all says which rows are ticked.
      const rows = Array.isArray(req.body?.rows)
        ? req.body.rows.filter((r) => typeof r === 'string').slice(0, 12)
        : null;
      if (rows && choice === 'yes' && !rows.length) return res.status(400).json({ error: 'Tick at least one project.', code: 'no_rows' });
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Message not found' });
      try {
        const app = await appAccess.getAppForUser(pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS);
        if (!app) return res.status(404).json({ error: 'App not found' });
        const out = await require('../services/homeroom-bot-voice').decideOffer(pool, config, {
          app, user: req.user, messageId: id, offerId, choice, rows,
        });
        // Every tap as answered (events BOT_OFFER_TAP): rollout health counts the 404s and 410s.
        void require('../services/events').recordBotOfferTap(pool, {
          surface: 'thread', status: out.ok ? 200 : out.status || 400, userId: req.user.id, appId: app.id,
        });
        if (!out.ok) {
          return res.status(out.status || 400).json({
            error: out.error || 'That didn\'t work.', code: out.code || null,
            ...(out.reason ? { reason: out.reason } : {}), said: out.said || null,
          });
        }
        return res.json({ ok: true, decision: out.decision || null, said: out.said || null });
      } catch (err) {
        log.error('chat', 'Failed to decide a Homeroom bot offer', { slug: req.params.slug, message: err.message });
        return res.status(500).json({ error: 'Internal server error' });
      }
    });

  // ── Group-chat file attachments (#694) ───────────────────────────
  //
  // Upload happens BEFORE send (#450): the client POSTs raw bytes here per file,
  // gets back an attachment id, and passes the ids on the WS 'chat'
  // message, whose handler links them to the message row. The body is
  // always application/octet-stream (real type derived server-side from
  // extension + magic-byte sniff), deliberately sidestepping the global
  // express.json() parser.
  router.post(
    '/api/apps/:slug/chat-attachments',
    attachmentUploadLimiter,
    // Uploading is posting, so it takes joining too (403 join_required),
    // as POST /messages does: the storage cap below is per app, and a
    // non-member could otherwise fill it. Before the body parser, so a
    // refusal reads no bytes.
    communities.requireAppMembership(pool),
    // Limit must exceed the largest single-file cap (10 MB binaries).
    express.raw({ type: 'application/octet-stream', limit: '11mb' }),
    async (req, res) => {
      try {
        // Uploading is posting: same collab gate as the WS write path
        // (404 on deny so private apps aren't enumerable).
        const app = await appAccess.getAppForUser(
          pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS
        );
        if (!app) return res.status(404).json({ error: 'App not found' });

        const filename = String(req.query.filename || '').trim();
        const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const verdict = attachmentsSvc.validateChatUpload({ filename, data });
        if (!verdict.ok) return res.status(400).json({ error: verdict.error });

        // Per-app storage cap — the retention bound for linked rows
        // (orphans are GC'd by the server.js sweeper after 24h).
        const { rows: sumRows } = await pool.query(
          `SELECT COALESCE(SUM(size_bytes), 0)::bigint AS total
             FROM chat_message_attachments WHERE app_id = $1`,
          [app.id]
        );
        if (Number(sumRows[0].total) + data.length > attachmentsSvc.MAX_APP_CHAT_BYTES) {
          return res.status(400).json({
            error: `This app's chat attachment storage is full (${Math.round(attachmentsSvc.MAX_APP_CHAT_BYTES / 1024 / 1024)} MB max)`,
          });
        }

        const id = crypto.randomBytes(16).toString('hex');
        await pool.query(
          `INSERT INTO chat_message_attachments
             (id, app_id, user_id, kind, filename, content_type, size_bytes, meta, data)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [id, app.id, req.user.id, verdict.kind, filename, verdict.contentType, data.length,
           verdict.meta ? JSON.stringify(verdict.meta) : null, data]
        );
        return res.json({
          id, kind: verdict.kind, filename,
          contentType: verdict.contentType, sizeBytes: data.length,
          meta: verdict.meta || null,
        });
      } catch (err) {
        // express.raw over-limit bodies raise PayloadTooLargeError before
        // the handler runs; anything landing here is a genuine failure.
        log.error('chat', 'Chat attachment upload failed', { slug: req.params.slug, err: err.message });
        return res.status(500).json({ error: 'Upload failed' });
      }
    }
  );

  // Serve attachment bytes. View-gated like message history (#621 —
  // read-only viewers can download what they can read). Unlinked rows
  // (message_id NULL, upload not yet sent) are only readable by their
  // uploader. Rows are immutable and ids unguessable, so a long private
  // immutable cache is safe. Disposition/type rules: images render
  // inline with their stored type; markdown/html/text serve as
  // text/plain + attachment (stored text/html is NEVER sent inline from
  // this route — HTML only executes on the sandboxed /view route below);
  // binary serves as application/octet-stream + attachment.
  router.get('/api/apps/:slug/chat-attachments/:attId', async (req, res) => {
    const attId = String(req.params.attId || '');
    if (!/^[a-f0-9]{32}$/.test(attId)) return res.status(404).end();
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).end();
      const { rows } = await pool.query(
        `SELECT kind, filename, content_type, data, message_id, user_id
           FROM chat_message_attachments
          WHERE id = $1 AND app_id = $2
            AND NOT EXISTS (SELECT 1 FROM chat_messages hidden WHERE hidden.id = chat_message_attachments.message_id AND hidden.moderation_hidden_at IS NOT NULL)`,
        [attId, app.id]
      );
      if (!rows.length) return res.status(404).end();
      const att = rows[0];
      if (att.message_id == null && att.user_id !== req.user?.id) {
        return res.status(404).end();
      }
      if (att.message_id != null && (await pool.query(
        `SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_user_id = $2`,
        [req.user.id, att.user_id]
      )).rows.length) return res.status(404).end();
      const inline = att.kind === 'image';
      const contentType = att.kind === 'image'
        ? (att.content_type || 'application/octet-stream')
        : (att.kind === 'binary' ? 'application/octet-stream' : 'text/plain; charset=utf-8');
      res.set('Content-Type', contentType);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Disposition', attachmentDisposition(
        inline ? 'inline' : 'attachment', att.filename
      ));
      res.set('Cache-Control', 'private, no-store');
      return res.send(att.data);
    } catch (err) {
      log.error('chat', 'Chat attachment serve failed', { attId, err: err.message });
      return res.status(500).end();
    }
  });

  // Sandboxed HTML preview (#694): serves an 'html' attachment as a real
  // text/html document under `Content-Security-Policy: sandbox
  // allow-scripts`. The document gets an OPAQUE origin — its scripts can
  // run, but cannot read platform cookies/localStorage or make
  // credentialed same-origin API calls (the SameSite=Lax session cookie
  // rides the top-level navigation that authenticates this GET, never
  // subresource/fetch requests from the opaque-origin document). Never
  // add allow-same-origin here.
  router.get('/api/apps/:slug/chat-attachments/:attId/view', async (req, res) => {
    const attId = String(req.params.attId || '');
    if (!/^[a-f0-9]{32}$/.test(attId)) return res.status(404).end();
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).end();
      const { rows } = await pool.query(
        `SELECT kind, filename, data, message_id, user_id
           FROM chat_message_attachments
          WHERE id = $1 AND app_id = $2
            AND NOT EXISTS (SELECT 1 FROM chat_messages hidden WHERE hidden.id = chat_message_attachments.message_id AND hidden.moderation_hidden_at IS NOT NULL)`,
        [attId, app.id]
      );
      if (!rows.length || rows[0].kind !== 'html') return res.status(404).end();
      const att = rows[0];
      if (att.message_id == null && att.user_id !== req.user?.id) {
        return res.status(404).end();
      }
      if (att.message_id != null && (await pool.query(
        `SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_user_id = $2`,
        [req.user.id, att.user_id]
      )).rows.length) return res.status(404).end();
      res.set('Content-Type', 'text/html; charset=utf-8');
      res.set('Content-Security-Policy', require('../services/artifact-policy').ATTACHMENT_VIEW_CSP);
      res.set('Referrer-Policy', 'no-referrer');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Disposition', attachmentDisposition('inline', att.filename || 'file.html'));
      res.set('Cache-Control', 'private, no-store');
      return res.send(att.data);
    } catch (err) {
      log.error('chat', 'Chat attachment view failed', { attId, err: err.message });
      return res.status(500).end();
    }
  });

  // @mention autocomplete candidate set for one app's group chat (#87).
  // Returns the union of:
  //   1. distinct authors of this app's chat messages,
  //   2. the app's active users (same definition that gates voting,
  //      so suggestions match who can actually act on a mention),
  //   3. the app creator,
  //   4. the members of the app's community (#3361), after the three above.
  // De-duplicated, alphabetical, capped. The chat composer caches this once
  // per app mount and filters by prefix locally. #3361: `?q=` narrows it on
  // the server instead (the hub's channel composer), with the conversation
  // list's prefix rules (conversations.mentionPrefixQuery) and a cap of 25,
  // so in a community past the 500-row cap a new member is still found by
  // name; usernames are returned in
  // canonical casing so the inserted @mention renders correctly. Auth is
  // enforced by the global JWT gate (this is a GET under /api/). A
  // per-keystroke search over people, so it shares the user-directory
  // searches' per-user bucket, as /mention-candidates does.
  router.get('/api/apps/:slug/mention-suggestions', userDirectoryLimiter, async (req, res) => {
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'collab', appAccess.ACCESS_COLUMNS
      );
      if (!app) {
        return res.status(404).json({ error: 'App not found' });
      }
      const appId = app.id;
      const createdBy = app.created_by;
      // Only after the access check: a refused viewer learns nothing from q.
      const prefixed = req.query.q !== undefined;
      const query = prefixed ? conversationsSvc.mentionPrefixQuery(req.query.q) : null;
      if (prefixed && query === null) return res.json({ users: [] });

      // Active-user ids, via the shared definition. Non-fatal: if this
      // lookup fails we still return chat authors + creator.
      let activeIds = [];
      try {
        activeIds = await listActiveUserIds(pool, appId);
      } catch (err) {
        log.warn('chat', 'active-user lookup failed for mentions', { message: err.message });
      }

      const ids = [...new Set([
        ...activeIds,
        ...(createdBy != null ? [createdBy] : []),
      ])];

      // Sort case-insensitively (by lowercased username) so uppercase
      // names don't all sort before lowercase ones; the returned value
      // keeps the canonical/original casing. LOWER(u.username) must be in
      // the SELECT list because SELECT DISTINCT requires ORDER BY
      // expressions to appear there.
      // #2386: the viewer's friends lead, flagged `friend: true`. Every
      // caller filters this list by prefix in the order it arrives, so the
      // order is the whole benefit.
      // #3361: and the project's community members, who are the people
      // this channel is FOR — somebody who joined but has not spoken yet
      // was not offered at all. Members come after the people above (who
      // have spoken, are active or made it), so a large public community
      // cannot push those people out of the cap. Not on the platform's own project, whose
      // community is every account: its channel is #general now, which
      // answers from GET /api/conversations/:id/mention-candidates by prefix
      // instead of listing everybody here.
      // #5104: a member who has not spoken, is not active and keeps their
      // profile out of searches (users.profile_discoverable) is offered only
      // to people connected to them (schema.sql users_connected). Sharing a
      // public community does not connect two people, so a public project's
      // quiet members are not listed to anybody who merely joined it too.
      const { rows } = await pool.query(
        `WITH engaged AS (
           SELECT unnest($2::int[]) AS user_id
           UNION
           SELECT m.user_id FROM chat_messages m
            WHERE m.app_id = $1 AND m.user_id IS NOT NULL
         ), members AS (
           SELECT cm.user_id FROM community_members cm
             JOIN apps a ON a.community_id = cm.community_id
            WHERE a.id = $1 AND NOT $4::boolean
         )
         SELECT u.username, LOWER(u.username) AS sort_name,
                EXISTS (SELECT 1 FROM friendships f
                         WHERE f.status = 'accepted'
                           AND f.user_low_id = LEAST(u.id, $3::int)
                           AND f.user_high_id = GREATEST(u.id, $3::int)) AS friend,
                u.id IN (SELECT user_id FROM engaged) AS engaged
           FROM users u
          WHERE NOT EXISTS (
                  SELECT 1 FROM user_blocks blocked
                   WHERE blocked.blocker_id = $3 AND blocked.blocked_user_id = u.id
                )
            AND (u.id IN (SELECT user_id FROM engaged)
             OR (u.id IN (SELECT user_id FROM members) AND user_discoverable_by(u.id, $3)))
            AND ($5::text IS NULL OR LOWER(u.username) LIKE LOWER($5::text) || '%' ESCAPE '\\')
          ORDER BY friend DESC, engaged DESC, sort_name
          LIMIT $6`,
        [
          appId, ids, req.user.id, !!app.self_hosted,
          prefixed ? conversationsSvc.escapeMentionLike(query) : null,
          prefixed ? conversationsSvc.MENTION_CANDIDATES_MAX : 500,
        ]
      );

      // B9: Homeroom bot, offered first when it answers this viewer here.
      const botChat = require('../services/homeroom-bot-chat');
      const here = await botChat.botFor(pool, { app, user: await botChat.personRow(pool, req.user.id) });
      res.json({
        users: rows.map((r) => (r.friend
          ? { username: r.username, friend: true }
          : { username: r.username })),
        ...(here ? { bot: { username: 'homeroom_bot', displayName: 'Homeroom bot', builds: here.builds } } : {}),
      });
    } catch (err) {
      log.error('chat', 'Failed to load mention suggestions', { message: err.message });
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

module.exports = {
  chatRoutes,
  postedViaFor,
  stagingMockGroupChat,
  stagingMockGeneralStream,
  stagingDemoTranscript,
  stagingMockReplyThread,
  stagingMockStreamPage,
  stagingMockUnreadCount,
  DEMO_THREAD_ROOT_ID,
  THREAD_TYPES,
};
