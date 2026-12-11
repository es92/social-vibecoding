'use strict';

const sharedObjects = require('./shared-objects');
const messageBookmarks = require('./message-bookmarks');
const log = require('./logger');
const contactPrivacy = require('./contact-privacy');
const { avatarUrlFor } = require('./avatar-url');

const MAX_ID = 2147483647;
const MAX_MESSAGE_LENGTH = 8000;
const MAX_GROUP_MEMBERS = 100;
const MAX_OBJECTS = 6;
const GENERIC_NOT_FOUND = 'Conversation not found';

function strictId(value) {
  const raw = typeof value === 'number' ? String(value) : value;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= MAX_ID ? n : null;
}

function strictIds(value, { max = MAX_GROUP_MEMBERS } = {}) {
  if (!Array.isArray(value) || value.length > max) return null;
  const ids = [];
  for (const item of value) {
    const id = strictId(item);
    if (!id) return null;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function normalizeTitle(raw) {
  if (typeof raw !== 'string') return null;
  const title = raw.trim().replace(/\s+/g, ' ');
  return title && title.length <= 80 ? title : null;
}

// #3228: the short note an inviter writes when creating a group or adding
// people, shown on the invited person's invitation card. undefined, null or
// a blank string is no note at all (NULL on the row); any other string is
// trimmed with its whitespace — newlines included — collapsed to one space.
// A non-string, or a line longer than 140 characters after that, is invalid,
// told apart from "no note" by the `false` sentinel so the caller can refuse
// the invitation the way it refuses a bad title rather than silently
// dropping the note.
const MAX_INVITE_NOTE = 140;

function normalizeInviteNote(raw) {
  if (raw == null) return null;
  if (typeof raw !== 'string') return false;
  const note = raw.trim().replace(/\s+/g, ' ');
  if (!note) return null;
  return note.length <= MAX_INVITE_NOTE ? note : false;
}

function normalizeContent(raw, { allowEmpty = false } = {}) {
  if (typeof raw !== 'string') return null;
  const content = raw.trim();
  if ((!content && !allowEmpty) || content.length > MAX_MESSAGE_LENGTH) return null;
  return content;
}

function normalizeIdempotencyKey(raw) {
  if (raw == null) return null;
  return typeof raw === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,63}$/.test(raw)
    ? raw
    : null;
}

function normalizeEmoji(raw) {
  if (typeof raw !== 'string') return null;
  const emoji = raw.trim();
  return emoji && emoji.length <= 16 && !/[\s\u0000-\u001f]/u.test(emoji) ? emoji : null;
}

function normalizeAttachmentIds(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 4) return null;
  const ids = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !/^[a-f0-9]{32}$/.test(value)) return null;
    if (!ids.includes(value)) ids.push(value);
  }
  return ids;
}

async function transaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

function normalizePair(a, b) {
  return a < b ? [a, b] : [b, a];
}

async function lockPair(client, a, b) {
  const [low, high] = normalizePair(a, b);
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
    [`conversation-direct:${low}:${high}`]
  );
  return [low, high];
}

async function lockPairsFor(client, actorId, otherIds) {
  const pairs = [...new Set(otherIds || [])]
    .filter((id) => id && id !== actorId)
    .map((id) => normalizePair(actorId, id))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [low, high] of pairs) await lockPair(client, low, high);
}

async function blockedEitherWay(db, a, b) {
  if (!a || !b || a === b) return true;
  const { rows } = await db.query(
    `SELECT 1 FROM user_blocks
      WHERE (blocker_id = $1 AND blocked_user_id = $2)
         OR (blocker_id = $2 AND blocked_user_id = $1)
      LIMIT 1`,
    [a, b]
  );
  return rows.length > 0;
}

async function loadMembership(db, conversationId, userId, { forUpdate = false, allowInvited = false, allowDeletedPeer = false } = {}) {
  const { rows } = await db.query(
    `SELECT c.id, c.kind, c.title, c.status AS conversation_status,
            c.created_by, c.created_at, c.updated_at, c.deleted_peer,
            cm.role, cm.status AS membership_status, cm.invited_by,
            cm.joined_at, cm.last_read_message_id
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
      WHERE c.id = $1 AND cm.user_id = $2
        AND (c.status = 'active' OR (${allowDeletedPeer ? 'TRUE' : 'FALSE'} AND c.status = 'archived' AND c.deleted_peer))
        AND cm.status ${allowInvited ? "IN ('member', 'invited')" : "= 'member'"}
      ${forUpdate ? 'FOR UPDATE OF c, cm' : ''}`,
    [conversationId, userId]
  );
  return rows[0] || null;
}

async function loadDirectPeer(db, conversationId, userId, { forShare = false } = {}) {
  const { rows } = await db.query(
    `SELECT CASE WHEN user_low_id = $2 THEN user_high_id ELSE user_low_id END AS other_id
       FROM conversation_direct_pairs
      WHERE conversation_id = $1
        AND (user_low_id = $2 OR user_high_id = $2)
      ${forShare ? 'FOR SHARE' : ''}`,
    [conversationId, userId]
  );
  return rows[0]?.other_id || null;
}

async function canDirectInteract(db, membership, userId) {
  if (membership.kind !== 'direct') return true;
  const otherId = await loadDirectPeer(db, membership.id, userId, { forShare: true });
  return !!otherId && !(await blockedEitherWay(db, userId, otherId));
}

// The Homeroom bot's account (homeroom-bot-dm.js BOT_USERNAME).
const HOMEROOM_BOT_USERNAME = 'homeroom_bot';

/**
 * Whether a conversation is a person's direct chat with the Homeroom bot:
 * the one direct conversation with reply threads (its private threads: an
 * ask, a draft, an idea, a design, and older requests' card threads, which
 * take no new news). Other direct chats keep none. The client reads the same off a conversation's `homeroomBot` flag
 * (frontend/src/features/messages threadsAllowed).
 */
async function isHomeroomBotDirect(db, conversationId) {
  const { rows } = await db.query(
    `SELECT 1 FROM conversation_direct_pairs p
       JOIN users u ON u.id IN (p.user_low_id, p.user_high_id)
      WHERE p.conversation_id = $1 AND u.is_synthetic IS TRUE AND u.username = $2
      LIMIT 1`,
    [conversationId, HOMEROOM_BOT_USERNAME]
  );
  return rows.length > 0;
}

/** Whether a membership's conversation has reply threads (#2387): every room, and the bot's chat. */
async function threadsAllowed(db, membership) {
  if (!membership) return false;
  if (membership.kind !== 'direct') return true;
  return isHomeroomBotDirect(db, membership.id);
}

// Deleted-peer archives are only marked for accepted, unblocked members
// by account deletion. Writes keep canDirectInteract's live-peer gate.
async function canReadConversation(db, membership, userId) {
  if (membership.deleted_peer && membership.membership_status === 'member') return true;
  return canDirectInteract(db, membership, userId);
}

// Canonical ordering for every direct-conversation write:
// read-only preflight -> normalized pair advisory lock -> row locks -> block
// recheck. `setBlock` starts with the same advisory lock, so neither side can
// commit behind the other's consent check and no transaction inverts locks.
async function lockInteractionMembership(db, conversationId, userId, { allowInvited = false } = {}) {
  const preflight = await loadMembership(db, conversationId, userId, { allowInvited });
  if (!preflight) return null;
  const directPeer = preflight.kind === 'direct'
    ? await loadDirectPeer(db, conversationId, userId)
    : null;
  if (preflight.kind === 'direct') {
    if (!directPeer) return null;
    await lockPair(db, userId, directPeer);
  }
  const membership = await loadMembership(
    db, conversationId, userId, { forUpdate: true, allowInvited }
  );
  if (!membership) return null;
  if (membership.kind === 'direct') {
    const currentPeer = await loadDirectPeer(db, conversationId, userId);
    if (!currentPeer || currentPeer !== directPeer
        || await blockedEitherWay(db, userId, currentPeer)) return null;
  }
  return membership;
}

// Execute an ephemeral fanout while the same normalized direct-pair lock used
// by block mutations is held. The mutation that prompted the event has
// already committed; this second short transaction suppresses the event if a
// block won the race, or makes a concurrent block wait until enqueueing is
// complete. WebSocket delivery rechecks this audience and the actor's block
// rules in a fresh snapshot, because a queued send can outlive this lock.
async function withLockedAudience(pool, user, conversationId, callback) {
  return transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const memberIds = await visibleMemberIds(db, conversationId, user.id);
    await callback(memberIds, membership);
    return memberIds;
  });
}

async function activeMemberIds(db, conversationId) {
  const { rows } = await db.query(
    `SELECT user_id FROM conversation_members
      WHERE conversation_id = $1 AND status = 'member'
      ORDER BY user_id`,
    [conversationId]
  );
  return rows.map((row) => row.user_id);
}

async function visibleMemberIds(db, conversationId, senderId) {
  const { rows } = await db.query(
    `SELECT cm.user_id FROM conversation_members cm
      WHERE cm.conversation_id = $1 AND cm.status = 'member'
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = cm.user_id AND b.blocked_user_id = $2)
      ORDER BY cm.user_id`,
    [conversationId, senderId]
  );
  return rows.map((row) => row.user_id);
}

async function loadMembers(db, conversationId) {
  const { rows } = await db.query(
    `SELECT cm.user_id AS id, u.username, ua.id AS avatar_id,
            cm.role, cm.status, cm.joined_at, cm.invited_by
       FROM conversation_members cm
       JOIN users u ON u.id = cm.user_id
       LEFT JOIN user_avatars ua ON ua.user_id = u.id
      WHERE cm.conversation_id = $1
      ORDER BY (cm.role = 'owner') DESC, cm.created_at, cm.user_id`,
    [conversationId]
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    avatarUrl: avatarUrlFor(row.avatar_id, row.id),
    role: row.role,
    status: row.status,
    joinedAt: row.joined_at,
    invitedBy: row.invited_by,
  }));
}

function reactionGroups(rows, viewerId) {
  const map = new Map();
  for (const row of rows || []) {
    if (!map.has(row.message_id)) map.set(row.message_id, new Map());
    const byEmoji = map.get(row.message_id);
    if (!byEmoji.has(row.emoji)) {
      byEmoji.set(row.emoji, { emoji: row.emoji, count: 0, reacted: false, users: [] });
    }
    const item = byEmoji.get(row.emoji);
    item.count += 1;
    item.reacted ||= row.user_id === viewerId;
    if (row.username) item.users.push(row.username);
  }
  return new Map([...map].map(([id, byEmoji]) => [id, [...byEmoji.values()]]));
}

function attachmentGroups(rows, conversationId) {
  const map = new Map();
  for (const row of rows || []) {
    if (!map.has(row.message_id)) map.set(row.message_id, []);
    const base = `/api/conversations/${conversationId}/attachments/${row.id}`;
    map.get(row.message_id).push({
      id: row.id,
      name: row.filename,
      size: row.size_bytes,
      contentType: row.content_type,
      kind: row.kind,
      meta: row.meta || null,
      url: base,
      viewUrl: row.kind === 'html' ? `${base}/view` : null,
    });
  }
  return map;
}

// A line's worth of a message, for a thread's lines in the main stream and
// its card: whitespace collapsed, cut at 140 characters.
function snippet(text, max = 140) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// #2387: the thread line under a main-stream message — how many replies the
// viewer can see, when the last one landed, the (up to three) people who
// replied most recently, and (the follow-up's card) the newest reply itself.
// A reply the viewer cannot see (its sender is one they blocked) or one its
// author deleted is not counted, so a thread whose every visible reply is
// gone has no summary at all rather than "0 replies".
async function threadSummaries(db, user, rootIds) {
  if (!rootIds.length) return new Map();
  const { rows } = await db.query(
    `WITH replies AS (
       SELECT r.id, r.thread_root_id, r.sender_id, r.created_at, r.content
         FROM conversation_messages r
        WHERE r.thread_root_id = ANY($1::int[]) AND r.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM user_blocks b
                           WHERE b.blocker_id = $2 AND b.blocked_user_id = r.sender_id)
     ), summary AS (
       SELECT thread_root_id, COUNT(*)::int AS reply_count, MAX(created_at) AS last_reply_at
         FROM replies GROUP BY thread_root_id
     ), repliers AS (
       SELECT thread_root_id, sender_id,
              ROW_NUMBER() OVER (PARTITION BY thread_root_id ORDER BY MAX(id) DESC) AS rank
         FROM replies WHERE sender_id IS NOT NULL
        GROUP BY thread_root_id, sender_id
     ), people AS (
       SELECT p.thread_root_id,
              jsonb_agg(jsonb_build_object('id', u.id, 'username', u.username, 'avatarId', ua.id)
                        ORDER BY p.rank) AS participants
         FROM repliers p
         JOIN users u ON u.id = p.sender_id
         LEFT JOIN user_avatars ua ON ua.user_id = u.id
        WHERE p.rank <= 3
        GROUP BY p.thread_root_id
     ), newest AS (
       SELECT DISTINCT ON (thread_root_id) thread_root_id, id, sender_id, content, created_at
         FROM replies
        ORDER BY thread_root_id, id DESC
     )
     SELECT s.thread_root_id AS root_id, s.reply_count, s.last_reply_at,
            COALESCE(pp.participants, '[]'::jsonb) AS participants,
            n.id AS last_reply_id, n.content AS last_reply_content, n.created_at AS last_reply_created_at,
            n.sender_id AS last_reply_sender_id, lu.username AS last_reply_username,
            lua.id AS last_reply_avatar_id
       FROM summary s
       LEFT JOIN people pp ON pp.thread_root_id = s.thread_root_id
       LEFT JOIN newest n ON n.thread_root_id = s.thread_root_id
       LEFT JOIN users lu ON lu.id = n.sender_id
       LEFT JOIN user_avatars lua ON lua.user_id = lu.id`,
    [rootIds, user.id]
  );
  return new Map(rows.map((row) => [row.root_id, {
    replyCount: row.reply_count,
    lastReplyAt: row.last_reply_at,
    participants: (row.participants || []).map((person) => ({
      id: person.id,
      username: person.username,
      avatarUrl: avatarUrlFor(person.avatarId, person.id),
    })),
    lastReply: row.last_reply_id ? {
      id: row.last_reply_id,
      sender: {
        id: row.last_reply_sender_id || 0,
        username: row.last_reply_username || 'Deleted user',
        avatarUrl: avatarUrlFor(row.last_reply_avatar_id, row.last_reply_sender_id),
      },
      content: snippet(row.last_reply_content),
      createdAt: row.last_reply_created_at,
    } : null,
  }]));
}

/**
 * The chat with the Homeroom bot drew the bot's news about a request as one
 * short row, never the request's card under it; the card is drawn in the
 * request's story, whose read fills it. So its main stream sends those rows
 * without their cards: each one was a live GitHub read for a closed request,
 * one after another, before the page could answer. (A client from before 14
 * Nov 2026 still reads that stream. The current one draws it on no screen,
 * and its own copy of this test, which this mirrored, is gone.)
 */
const BOT_CONVERSATION_KINDS = new Set([
  'chat', 'ack', 'reply', 'confirm', 'hello', 'welcome', 'tour', 'joiner', 'maker', 'member', 'general',
  'hello_welcome', 'hello_tour', 'hello_joiner', 'hello_maker', 'filed', 'withdraw_proposal', 'close_request', 'move_request', 'unknown',
]);
function isBotNewsRow(row) {
  if (!row.sender_is_synthetic || row.msg_type === 'system' || row.deleted_at || row.moderation_hidden_at) return false;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata[BOT_METADATA_KEY] : null;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return false;
  if (meta.moment === 'reply' || BOT_CONVERSATION_KINDS.has(meta.kind)) return false;
  return Number(meta.issueNumber) > 0 || !!meta.firstVersion || meta.kind === 'activity';
}

/**
 * Pure (5 Nov 2026, docs/plans/bot-one-model.md step 4): whether a message
 * of the bot's, by its metadata, is a request's news (REQUEST_NEWS_KINDS
 * below), as a test of one message about to be sent. Such a message is no longer sent
 * at all (homeroom-bot-dm.js sendDm): a request's news is said on its own
 * page, and its requester's bell rings from its stage (services/work-state.js).
 * A first version's news is not one: it has no request page yet.
 */
// The kinds of the bot's messages that report how a request is going, as
// its senders stamp them: the posts relayed from its thread (homeroom-bot-
// live.js post kinds), its activity card and quiet step lines, its plan card
// for a complicated request, and the notes on its change (a preview that
// failed, a look owed, merged) and on the request (closed by somebody
// else's change, taken by a person). Anything else is the conversation: a
// reply to what the person said or tapped (`closing`, `ack`, …), a hello, a
// notice about their account (`allowance`, `paused`). Named, not inferred
// from an issue number: a reply about a request is still a reply.
const REQUEST_NEWS_KINDS = new Set([
  'activity', 'step', 'plan', 'plan_stopped', 'looking', 'question', 'spec', 'proposal', 'checks',
  'build_failed', 'followup_failed', 'followup_person', 'blocked', 'empty', 'person', 'live',
  'preview_failed', 'needs_look', 'merged', 'request_closed', 'request_taken',
]);

function isRequestNewsMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return false;
  if (meta.moment === 'reply' || meta.firstVersion === true) return false;
  return REQUEST_NEWS_KINDS.has(String(meta.kind || ''));
}

/** The cards a main-stream page of this conversation carries: all of them, but in the chat with the bot. */
async function mainStreamCards(db, membership) {
  return membership.kind === 'direct' && (await threadsAllowed(db, membership)) ? (row) => !isBotNewsRow(row) : null;
}

/**
 * #6250: whether a reply's thread root is a private thread started from the
 * bot's "+" (metadata kind `opened_thread` with no quoted message), which
 * Main Chat never lists. Read from the root's own columns in MESSAGE_SELECT;
 * the SQL test is PLUS_THREAD_REPLY.
 */
function plusThreadRoot(row) {
  const meta = row.thread_root_metadata && typeof row.thread_root_metadata === 'object'
    ? row.thread_root_metadata[BOT_METADATA_KEY] : null;
  return !!meta && typeof meta === 'object' && meta.kind === 'opened_thread' && row.thread_root_reply_to_id == null;
}

// `cards`, when given, says which rows get their cards filled; the others
// are sent with none (`mainStreamCards`).
async function hydrateMessages(db, user, rows, { cards = null } = {}) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const cardIds = cards ? rows.filter(cards).map((row) => row.id) : ids;
  const replyAuthors = [...new Set(rows.map((row) => row.reply_sender_id).filter(Boolean))];
  const rootIds = rows.filter((row) => row.thread_root_id == null).map((row) => row.id);
  const [reactionResult, attachmentResult, objects, savedIds, blockResult, threads] = await Promise.all([
    db.query(
      `SELECT r.message_id, r.user_id, r.emoji, u.username
         FROM conversation_message_reactions r
         LEFT JOIN users u ON u.id = r.user_id
        WHERE r.message_id = ANY($1::int[])
          AND NOT EXISTS (SELECT 1 FROM user_blocks b
                           WHERE b.blocker_id = $2 AND b.blocked_user_id = r.user_id)
        ORDER BY r.message_id, r.created_at, r.id`,
      [ids, user.id]
    ),
    db.query(
      `SELECT id, message_id, kind, filename, content_type, size_bytes, meta
         FROM conversation_message_attachments
        WHERE message_id = ANY($1::int[])
        ORDER BY created_at, id`,
      [ids]
    ),
    sharedObjects.hydrateForMessages(db, user, cardIds),
    // Which of these the viewer has saved, so the row's bookmark renders
    // already filled rather than flashing empty and correcting itself. It
    // rides this Promise.all for the same reason the other three do — one
    // round of latency for the whole page — and returns an empty Set for an
    // anonymous viewer, so no branch is needed below.
    messageBookmarks.savedConversationMessageIdsFor(db, user && user.id, ids),
    replyAuthors.length
      ? db.query(
        `SELECT blocked_user_id FROM user_blocks
          WHERE blocker_id = $1 AND blocked_user_id = ANY($2::int[])`,
        [user.id, replyAuthors]
      )
      : Promise.resolve({ rows: [] }),
    threadSummaries(db, user, rootIds),
  ]);
  const reactions = reactionGroups(reactionResult.rows, user.id);
  const attachments = attachmentGroups(attachmentResult.rows, rows[0].conversation_id);
  const blockedIds = new Set(blockResult.rows.map((row) => row.blocked_user_id));
  return rows.map((row) => {
    // #2387: a deleted message keeps its place, its sender and its thread,
    // and nothing it said. Its attachments, cards, reactions and saves were
    // removed when it was deleted; the empty values here are the contract
    // even for a report-retained attachment the moderation queue still holds.
    const deleted = !!row.deleted_at;
    const moderated = !!row.moderation_hidden_at;
    // A platform line has no sender: Homeroom said it. Homeroom writes none
    // into a channel any more (services/ws.js sendSystemMessage); a line an
    // earlier version wrote that somebody replied to is kept, deleted, as
    // the root of their thread (db/migrate.js clearAutomatedChannelLines).
    const system = row.msg_type === 'system';
    // #3624: the Homeroom bot's structured part (its question and suggested
    // answers), on the bot's own live messages only.
    // #6071: a person's message shows its design pin alone (a comment pinned
    // on a design's preview, routes/conversations.js), never anything else.
    const metadata = deleted || moderated || system ? null
      : row.sender_is_synthetic ? publicMetadata(row.metadata, user) : personMetadata(row.metadata);
    return {
      id: row.id,
      conversationId: row.conversation_id,
      sender: {
        id: row.sender_id || 0,
        username: system ? 'Homeroom' : (row.sender_username || 'Deleted user'),
        avatarUrl: avatarUrlFor(row.sender_avatar_id, row.sender_id),
        ...(row.sender_is_synthetic && !system ? { bot: true, ...botName(row.sender_display_name) } : {}),
      },
      ...(system ? { system: true } : {}),
      ...(metadata ? { metadata } : {}),
      content: deleted ? '' : row.content,
      moderated,
      createdAt: row.created_at,
      editedAt: deleted ? null : row.edited_at,
      reply: row.reply_id && !blockedIds.has(row.reply_sender_id) ? {
        id: row.reply_id,
        sender: {
          id: row.reply_sender_id || 0,
          username: row.reply_sender_username || 'Deleted user',
          avatarUrl: avatarUrlFor(row.reply_sender_avatar_id, row.reply_sender_id),
          ...(row.reply_sender_is_synthetic ? { bot: true, ...botName(row.reply_sender_display_name) } : {}),
        },
        content: row.reply_deleted_at ? '' : (row.reply_content || ''),
        deleted: !!row.reply_deleted_at,
      } : null,
      reactions: deleted || moderated ? [] : (reactions.get(row.id) || []),
      attachments: deleted || moderated ? [] : (attachments.get(row.id) || []),
      objects: deleted || moderated ? [] : (objects.get(row.id) || []),
      saved: deleted || moderated ? false : savedIds.has(row.id),
      deleted,
      threadRootId: row.thread_root_id ?? null,
      thread: row.thread_root_id == null ? (threads.get(row.id) || null) : null,
      // #2387 follow-up: what a reply's entry in the main stream names — the
      // start of the message its thread hangs off.
      threadRoot: row.thread_root_id == null ? null : {
        id: row.thread_root_id,
        senderUsername: row.thread_root_sender_username || 'Deleted user',
        content: row.thread_root_deleted_at ? '' : snippet(row.thread_root_content),
        deleted: !!row.thread_root_deleted_at,
        // #6250: a thread from the bot's "+" stays out of Main Chat, and the
        // client reads the same origin from its root (bot-shared.ts). The
        // server's test is PLUS_THREAD_REPLY.
        ...(plusThreadRoot(row) ? { plusThread: true } : {}),
      },
    };
  });
}

/**
 * B5: a platform account's name as people see it (the Homeroom bot's
 * "Homeroom bot"), sent beside its username for the client to show in its
 * place. A person's display name is not sent here: Messages names people by
 * their handle.
 */
function botName(displayName) {
  const name = typeof displayName === 'string' ? displayName.trim() : '';
  return name ? { displayName: name.slice(0, 80) } : {};
}

const MESSAGE_SELECT = `
  SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at, m.edited_at,
         m.deleted_at, m.moderation_hidden_at, m.thread_root_id, m.msg_type, m.metadata,
         su.username AS sender_username, sua.id AS sender_avatar_id, su.is_synthetic AS sender_is_synthetic,
         su.display_name AS sender_display_name,
         rm.id AS reply_id, rm.sender_id AS reply_sender_id, rm.content AS reply_content,
         rm.deleted_at AS reply_deleted_at,
         ru.username AS reply_sender_username, rua.id AS reply_sender_avatar_id,
         ru.is_synthetic AS reply_sender_is_synthetic, ru.display_name AS reply_sender_display_name,
         tr.content AS thread_root_content, tr.deleted_at AS thread_root_deleted_at,
         tr.reply_to_id AS thread_root_reply_to_id, tr.metadata AS thread_root_metadata,
         tru.username AS thread_root_sender_username
    FROM conversation_messages m
    LEFT JOIN users su ON su.id = m.sender_id
    LEFT JOIN user_avatars sua ON sua.user_id = su.id
    LEFT JOIN conversation_messages rm ON rm.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = rm.sender_id
    LEFT JOIN user_avatars rua ON rua.user_id = ru.id
    LEFT JOIN conversation_messages tr ON tr.id = m.thread_root_id
    LEFT JOIN users tru ON tru.id = tr.sender_id`;

async function getMessage(db, user, conversationId, messageId) {
  const { rows } = await db.query(
    `${MESSAGE_SELECT} WHERE m.id = $1 AND m.conversation_id = $2
       AND NOT EXISTS (SELECT 1 FROM user_blocks b
                        WHERE b.blocker_id = $3 AND b.blocked_user_id = m.sender_id)`,
    [messageId, conversationId, user.id]
  );
  const hydrated = await hydrateMessages(db, user, rows);
  return hydrated[0] || null;
}

function pageLimit(limit) {
  return Math.min(Math.max(Number(limit) || 50, 1), 100);
}

// The main stream (#2387): the conversation's own messages, and — since the
// follow-up — its threads' live replies too, each drawn there as a line
// saying who replied in which thread, so the transcript keeps the order
// things happened in. A deleted reply leaves no line, and neither does a
// reply in a thread whose first message the viewer cannot see. Each
// direction is its own fully static statement rather than one with an
// optional bound, so the SQL linter validates all three and each keeps its
// index-ordered plan.
//
// One story per request: in the chat with the Homeroom bot (the one direct
// conversation with threads, threadsAllowed) a request's thread holds its
// whole story, and the main stream shows only the replies the bot marks
// `alsoInChat` (the four moments that ring), drawn there whole, with their
// buttons. A person's own replies and the bot's quiet lines stay in the
// thread.
const ALSO_IN_CHAT = `(m.metadata->'homeroomBot'->>'alsoInChat') = 'true'`;
// #6207 (3 Nov 2026): a request's news from Homeroom bot is not Main
// Chat's. Main holds what the person said there and the bot's replies to it
// (`moment: 'reply'`, and the kinds that are conversation); a request's
// activity card, plan, questions and building / ready / live lines are on
// that request's page, which is where its row goes. Nothing is deleted: old
// news is only left out of the stream, its unread count and its preview. A
// first version's news stays, as it has no request page yet. isBotNewsRow
// above is its row form, less the first version's news. (The client kept a
// copy of this test for a message arriving live in that stream, until it
// stopped drawing the stream, 14 Nov 2026.)
const REQUEST_NEWS = `COALESCE(m.metadata->'homeroomBot' IS NOT NULL
          AND COALESCE(m.metadata->'homeroomBot'->>'moment', '') <> 'reply'
          AND COALESCE(m.metadata->'homeroomBot'->>'firstVersion', '') <> 'true'
          AND COALESCE(m.metadata->'homeroomBot'->>'kind', '') NOT IN (${[...BOT_CONVERSATION_KINDS].map((k) => `'${k}'`).join(', ')})
          AND (COALESCE(m.metadata->'homeroomBot'->>'issueNumber', '') ~ '^[1-9][0-9]{0,9}$'
               OR m.metadata->'homeroomBot'->>'kind' = 'activity'), FALSE)`;
// #6250 (4 Nov 2026): a private thread's ORIGIN decides whether Main Chat
// shows it (Evan, 4 Nov). One started from the bot's "+" (private-threads.js
// startThread) stays out of Main altogether: its opener line and its replies
// are the thread's own, and the Homeroom bot page's list is the only way in.
// One the bot opened from Main, answering what the person said there (a
// draft, a new project, a screen asked for: opened_draft, opened_thread with
// changeKind project or design) quotes that message, so `reply_to_id` is
// set; it stays in Main, as the way to its row in the list. A thread opened
// from a request's page or a captured screen carries its own kind
// (`opened_about`, `opened_design`) and stays too. Nothing is deleted, so a
// link still opens the thread. Kind, not LIKE: `_` would be a wildcard.
const PLUS_THREAD_OPENER = `COALESCE(m.metadata->'homeroomBot'->>'kind' = 'opened_thread'
          AND m.reply_to_id IS NULL, FALSE)`;
// A reply in a thread started from the bot's "+": its root is that opener.
// Main Chat leaves it out as well, so such a thread lives only in the list.
const PLUS_THREAD_REPLY = `EXISTS (SELECT 1 FROM conversation_messages plus_root
          WHERE plus_root.id = m.thread_root_id
            AND plus_root.metadata->'homeroomBot'->>'kind' = 'opened_thread'
            AND plus_root.reply_to_id IS NULL)`;
// 15 Nov 2026: a message copied from a retired agent chat or dev chat
// (services/old-chat-move.js). It is old, whatever its id says, so the list's
// latest message is never one of them.
const MOVED_CHAT = `(m.metadata ? 'movedChat')`;
const MAIN_STREAM_ROW = `(m.thread_root_id IS NULL OR (
          m.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM conversation_messages hidden_root
                            JOIN user_blocks hb ON hb.blocked_user_id = hidden_root.sender_id
                           WHERE hidden_root.id = m.thread_root_id AND hb.blocker_id = $2)
          AND ((${ALSO_IN_CHAT} AND NOT ${PLUS_THREAD_REPLY})
               OR NOT EXISTS (SELECT 1 FROM conversations dc
                               WHERE dc.id = m.conversation_id AND dc.kind = 'direct'))))
        AND NOT ${REQUEST_NEWS}
        AND NOT ${PLUS_THREAD_OPENER}`;
async function mainStreamBefore(db, user, conversationId, before, count) {
  if (before) {
    return (await db.query(
      `${MESSAGE_SELECT}
        WHERE m.conversation_id = $1 AND ${MAIN_STREAM_ROW} AND m.id < $3
          AND NOT EXISTS (SELECT 1 FROM user_blocks b
                           WHERE b.blocker_id = $2 AND b.blocked_user_id = m.sender_id)
        ORDER BY m.id DESC LIMIT $4`,
      [conversationId, user.id, before, count]
    )).rows;
  }
  return (await db.query(
    `${MESSAGE_SELECT}
      WHERE m.conversation_id = $1 AND ${MAIN_STREAM_ROW}
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $2 AND b.blocked_user_id = m.sender_id)
      ORDER BY m.id DESC LIMIT $3`,
    [conversationId, user.id, count]
  )).rows;
}

async function mainStreamAfter(db, user, conversationId, after, count) {
  return (await db.query(
    `${MESSAGE_SELECT}
      WHERE m.conversation_id = $1 AND ${MAIN_STREAM_ROW} AND m.id > $3
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $2 AND b.blocked_user_id = m.sender_id)
      ORDER BY m.id ASC LIMIT $4`,
    [conversationId, user.id, after, count]
  )).rows;
}

// One message of this conversation the viewer may see (its sender is not
// someone they blocked), with where it lives. Deleted messages are visible:
// they are placeholders, not absences.
async function visibleMessageRef(db, user, conversationId, messageId) {
  const { rows } = await db.query(
    `SELECT m.id, m.thread_root_id, m.sender_id, m.deleted_at
       FROM conversation_messages m
      WHERE m.id = $1 AND m.conversation_id = $2
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $3 AND b.blocked_user_id = m.sender_id)`,
    [messageId, conversationId, user.id]
  );
  return rows[0] || null;
}

// A permalink window (#2387): about half a page either side of the target.
// A thread reply is shown where its thread lives — the window centres on its
// root and `focus.threadRootId` tells the client to open that thread. A reply
// whose root the viewer cannot see is as invisible as the thread itself.
async function messagesAround(db, user, conversationId, targetId, limit, { cards = null } = {}) {
  const target = await visibleMessageRef(db, user, conversationId, targetId);
  if (!target) return null;
  const anchorId = target.thread_root_id || target.id;
  if (target.thread_root_id
      && !(await visibleMessageRef(db, user, conversationId, target.thread_root_id))) return null;
  const olderCount = Math.floor(limit / 2);
  const newerCount = Math.max(limit - olderCount - 1, 0);
  const [older, newer, anchor] = await Promise.all([
    mainStreamBefore(db, user, conversationId, anchorId, olderCount + 1),
    mainStreamAfter(db, user, conversationId, anchorId, newerCount + 1),
    db.query(
      `${MESSAGE_SELECT} WHERE m.id = $1 AND m.conversation_id = $2`,
      [anchorId, conversationId]
    ),
  ]);
  const olderPage = older.slice(0, olderCount).reverse();
  const newerPage = newer.slice(0, newerCount);
  const page = [...olderPage, ...anchor.rows, ...newerPage];
  const messages = await hydrateMessages(db, user, page, { cards });
  return {
    messages,
    nextBefore: older.length > olderCount && page.length ? page[0].id : null,
    nextAfter: newer.length > newerCount && page.length ? page[page.length - 1].id : null,
    focus: { messageId: target.id, threadRootId: target.thread_root_id || null },
  };
}

async function listMessages(pool, user, conversationId, {
  before = null, after = null, around = null, limit = 50,
} = {}) {
  const membership = await loadMembership(pool, conversationId, user.id, { allowDeletedPeer: true });
  if (!membership || !(await canReadConversation(pool, membership, user.id))) return null;
  const safeLimit = pageLimit(limit);
  const cards = await mainStreamCards(pool, membership);
  if (around) return messagesAround(pool, user, conversationId, around, safeLimit, { cards });
  if (after) {
    // Catching up from a permalink window: ascending, oldest first.
    const rows = await mainStreamAfter(pool, user, conversationId, after, safeLimit + 1);
    const page = rows.slice(0, safeLimit);
    return {
      messages: await hydrateMessages(pool, user, page, { cards }),
      nextAfter: rows.length > safeLimit && page.length ? page[page.length - 1].id : null,
    };
  }
  const rows = await mainStreamBefore(pool, user, conversationId, before, safeLimit + 1);
  const hasMore = rows.length > safeLimit;
  const page = rows.slice(0, safeLimit).reverse();
  const messages = await hydrateMessages(pool, user, page, { cards });
  return {
    messages,
    nextBefore: hasMore && page.length ? page[0].id : null,
  };
}

// #5219: the request's public discussion behind a bot card's thread. The
// same messages the request page shows (chat_messages, thread_type 'issue'),
// people only — the bot's notes and Homeroom's status lines are left out,
// because the thread already tells those — read only when the viewer can view
// that project. The person's own DM answers that were copied to the request
// ("… in a chat with Homeroom bot.") are left out too: their reply is shown
// in the thread itself. Never throws: a discussion that cannot be read is
// simply not shown.
const REQUEST_DISCUSSION_LIMIT = 50;

async function requestDiscussion(pool, user, root) {
  try {
    const meta = root?.sender?.bot ? root.metadata?.[BOT_METADATA_KEY] : null;
    const appSlug = typeof meta?.appSlug === 'string' && meta.appSlug ? meta.appSlug : null;
    const issueNumber = Number(meta?.issueNumber);
    if (!appSlug || !Number.isInteger(issueNumber) || issueNumber <= 0) return null;
    const access = require('./app-access');
    // ACCESS_COLUMNS, not a trimmed projection: checkAppAccess reads the
    // visibility column and throws without it — a throw this function's own
    // catch would swallow and turn into "no discussion".
    const app = await access.getAppForUser(pool, appSlug, user, 'view', access.ACCESS_COLUMNS);
    if (!app) return null;
    const fromChat = require('./homeroom-bot-dm').MIRRORED_FROM_DM;
    const { rows } = await pool.query(
      `SELECT m.id, m.user_id, m.content, m.created_at, m.edited_at,
              u.username, ua.id AS avatar_id
         FROM chat_messages m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN user_avatars ua ON ua.user_id = u.id
        WHERE m.app_id = $1 AND m.thread_type = 'issue' AND m.thread_ref = $2
          AND m.msg_type = 'message'
          AND m.deleted_at IS NULL AND m.moderation_hidden_at IS NULL
          AND u.is_synthetic IS NOT TRUE
          AND NOT EXISTS (SELECT 1 FROM user_blocks b
                           WHERE b.blocker_id = $3 AND b.blocked_user_id = m.user_id)
          AND NOT (m.user_id = $3 AND m.content LIKE '%' || $4)
        ORDER BY m.id DESC LIMIT $5`,
      [app.id, issueNumber, user.id, fromChat, REQUEST_DISCUSSION_LIMIT + 1]
    );
    const more = rows.length > REQUEST_DISCUSSION_LIMIT;
    const messages = rows.slice(0, REQUEST_DISCUSSION_LIMIT).reverse().map((row) => ({
      id: row.id,
      source: 'discussion',
      sender: {
        id: row.user_id,
        username: row.username || 'Deleted user',
        avatarUrl: avatarUrlFor(row.avatar_id, row.user_id),
      },
      content: row.content,
      createdAt: row.created_at,
      editedAt: row.edited_at,
    }));
    return { appSlug: app.slug || appSlug, issueNumber, more, messages };
  } catch (err) {
    log.warn('conversations', 'Could not read a request\'s discussion for its thread', { err: err.message });
    return null;
  }
}

// The bot's "… replied on the request's discussion: …" note in the DM
// (homeroom-bot-dm.js noteRequestReply) repeats a discussion message this
// response now shows in full: drop it. One keyed read over the page.
function dropMirroredReplies(pool, messages, pageIds, discussionIds) {
  if (!discussionIds.size || !messages.length) return messages;
  return pool.query(
    `SELECT id, idempotency_key FROM conversation_messages
      WHERE id = ANY($1::int[]) AND idempotency_key LIKE 'hrbot-replied-%'`,
    [pageIds]
  ).then(({ rows }) => {
    const drop = new Set(rows.flatMap((row) => {
      const m = /^hrbot-replied-(\d+)$/.exec(row.idempotency_key || '');
      return m && discussionIds.has(Number(m[1])) ? [row.id] : [];
    }));
    return drop.size ? messages.filter((message) => !drop.has(message.id)) : messages;
  });
}

// GET /api/conversations/:id/threads/:rootId (#2387). The root plus a page of
// its replies, oldest first, paged backwards with `before` exactly like the
// main stream. Direct conversations have no threads, apart from the chat
// with the Homeroom bot (threadsAllowed). On a thread rooted on one of the
// bot's request cards (#5219), the request's public discussion rides along
// (`discussion`); the client merges the two by time.
async function listThread(pool, user, conversationId, rootId, { before = null, limit = 50 } = {}) {
  const membership = await loadMembership(pool, conversationId, user.id, { allowDeletedPeer: true });
  if (!membership || !(await canReadConversation(pool, membership, user.id))) return null;
  if (!(await threadsAllowed(pool, membership))) return { error: 'threads_not_supported' };
  const root = await pool.query(
    `${MESSAGE_SELECT}
      WHERE m.id = $1 AND m.conversation_id = $2 AND m.thread_root_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $3 AND b.blocked_user_id = m.sender_id)`,
    [rootId, conversationId, user.id]
  );
  if (!root.rows.length) return null;
  const safeLimit = pageLimit(limit);
  const { rows } = await pool.query(
    `${MESSAGE_SELECT}
      WHERE m.thread_root_id = $1 AND m.conversation_id = $2
        AND ($3::int IS NULL OR m.id < $3)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $4 AND b.blocked_user_id = m.sender_id)
      ORDER BY m.id DESC LIMIT $5`,
    [rootId, conversationId, before, user.id, safeLimit + 1]
  );
  const page = rows.slice(0, safeLimit).reverse();
  const [hydratedRoot, messages] = await Promise.all([
    hydrateMessages(pool, user, root.rows),
    hydrateMessages(pool, user, page),
  ]);
  // B19 follow-up (audit, 2 Nov 2026): a thread opens at its first reply this
  // reader has not read. A thread has no read cursor of its own; its read
  // state is its alerts (#2387: reading a thread up to a reply clears them up
  // to it, markRead). Read here, on the first page, before the open reads it.
  // Null with nothing unread: the thread opens at its newest reply.
  let read = null;
  if (before == null) {
    const { rows: [unread] } = await pool.query(
      `SELECT MIN(m.id)::int AS first_unread_id, COUNT(*)::int AS unread_count
         FROM notifications n
         JOIN conversation_messages m ON m.id = n.conversation_message_id
        WHERE n.user_id = $1 AND n.conversation_id = $2 AND n.read_at IS NULL
          AND m.thread_root_id = $3 AND m.deleted_at IS NULL`,
      [user.id, conversationId, rootId]
    );
    if (unread?.first_unread_id) read = { firstUnreadId: unread.first_unread_id, unreadCount: unread.unread_count };
  }
  let discussion = null;
  // #5219: when the discussion came back, the page may still hold the bot's
  // quiet note about a reply it mirrored; the reply is shown in full here, so
  // the note goes. The page itself is never touched — a later page carries
  // no discussion and no keyed read.
  let shown = messages;
  if (before == null) {
    discussion = await requestDiscussion(pool, user, hydratedRoot[0]);
    if (discussion?.messages.length) {
      shown = await dropMirroredReplies(pool,
        messages,
        page.map((row) => row.id),
        new Set(discussion.messages.map((message) => message.id)),
      );
    }
  }
  return {
    root: hydratedRoot[0],
    messages: shown,
    nextBefore: rows.length > safeLimit && page.length ? page[0].id : null,
    discussion,
    ...(read ? { read } : {}),
  };
}

// GET /api/conversations/:id/mention-candidates (#3361). The composer's `@`
// list for a conversation whose roster is not loaded: a channel, which
// serializeConversation COUNTS because its roster is everybody.
//
// WHO MAY ASK is exactly who may read the messages: the same
// loadMembership + canReadConversation pair listMessages and listThread
// answer with, so a person who cannot open the room (not a member of a
// group, a DM they are not in, a direct chat across a block) gets the same
// null — a 404 — and learns nothing about who is in it.
//
// WHO IS OFFERED is the conversation's accepted members, which in a channel
// is everyone who can read it and is exactly who a channel @mention notifies
// (sendMessage). Never the viewer, never anybody blocked in either
// direction, never an invitee. Bounded: a prefix of at most
// MENTION_QUERY_MAX characters of username text, LIKE-escaped, and at most
// MENTION_CANDIDATES_MAX rows. Friends lead, then whoever spoke here most
// recently (read off the room's last MENTION_RECENT_WINDOW messages in the
// same statement, so there is no per-person lookup), then A to Z. The
// projection is the public identity every message row already carries: id,
// username and avatar.
//
// #5104: in a CHANNEL, whose members can be everybody (#general), a person
// who keeps their profile out of searches (users.profile_discoverable) is
// offered only to people connected to them, or once they have spoken in
// the room, where their name is on screen anyway. A direct or group chat's
// members already see each other, so nothing changes there.
const MENTION_QUERY_MAX = 64;
const MENTION_CANDIDATES_DEFAULT = 8;
const MENTION_CANDIDATES_MAX = 25;
const MENTION_RECENT_WINDOW = 1000;

// The typed prefix, or null when it cannot begin any username. Usernames
// are not only [A-Za-z0-9_]: legacy and imported accounts carry hyphens and
// other punctuation, and mentionsUsername below matches them exactly, so the
// prefix may be any text a composer's `@token` can hold (no whitespace, no
// second `@`), clipped to MENTION_QUERY_MAX. The query is parameterised and LIKE-escaped, so no
// character in it widens the match. Shared with the app channel's list
// (routes/chat.js mention-suggestions) so the two accept the same text.
function mentionPrefixQuery(raw) {
  if (raw == null) return '';
  if (typeof raw !== 'string') return null;
  const query = raw.trim().replace(/^@/, '');
  if (/[\s@]/u.test(query)) return null;
  // A longer prefix is clipped, never rejected: every answer to the clipped
  // one is still narrowed by the full text in the composer.
  return query.slice(0, MENTION_QUERY_MAX);
}

function escapeMentionLike(query) {
  return query.replace(/([\\%_])/g, '\\$1');
}

function mentionLimit(raw) {
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return MENTION_CANDIDATES_DEFAULT;
  return Math.min(n, MENTION_CANDIDATES_MAX);
}

async function mentionCandidates(pool, user, conversationId, { q = '', limit } = {}) {
  const membership = await loadMembership(pool, conversationId, user.id, { allowDeletedPeer: true });
  if (!membership || !(await canReadConversation(pool, membership, user.id))) return null;
  const query = mentionPrefixQuery(q);
  if (query === null) return [];
  const escaped = escapeMentionLike(query);
  const { rows } = await pool.query(
    `WITH recent AS (
       SELECT w.sender_id, MAX(w.id) AS last_id
         FROM (SELECT m.sender_id, m.id FROM conversation_messages m
                WHERE m.conversation_id = $1 AND m.sender_id IS NOT NULL
                  AND m.deleted_at IS NULL AND m.msg_type = 'message'
                ORDER BY m.id DESC LIMIT ${MENTION_RECENT_WINDOW}) w
        GROUP BY w.sender_id
     )
     SELECT u.id, u.username, ua.id AS avatar_id,
            EXISTS (SELECT 1 FROM friendships f
                     WHERE f.status = 'accepted'
                       AND f.user_low_id = LEAST(u.id, $2::int)
                       AND f.user_high_id = GREATEST(u.id, $2::int)) AS friend
       FROM conversation_members cm
       JOIN users u ON u.id = cm.user_id
       LEFT JOIN user_avatars ua ON ua.user_id = u.id
       LEFT JOIN recent r ON r.sender_id = u.id
      WHERE cm.conversation_id = $1 AND cm.status = 'member'
        AND u.id <> $2
        AND LOWER(u.username) LIKE LOWER($3) || '%' ESCAPE '\\'
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE (b.blocker_id = $2 AND b.blocked_user_id = u.id)
                            OR (b.blocker_id = u.id AND b.blocked_user_id = $2))
        AND (NOT $5::boolean OR r.sender_id IS NOT NULL OR user_discoverable_by(u.id, $2))
      ORDER BY friend DESC, r.last_id DESC NULLS LAST, LOWER(u.username), u.id
      LIMIT $4`,
    [conversationId, user.id, escaped, mentionLimit(limit), membership.kind === 'channel']
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    avatarUrl: avatarUrlFor(row.avatar_id, row.id),
    ...(row.friend ? { friend: true } : {}),
  }));
}

async function conversationRow(db, user, conversationId) {
  const { rows } = await db.query(
    `SELECT c.id, c.kind, c.title, c.status, c.created_by, c.created_at, c.updated_at, c.deleted_peer,
            c.channel_key,
            me.role AS my_role, me.status AS membership_status, me.invited_by,
            me.invite_note,
            me.last_read_message_id,
            me.last_visit_at,
            inviter.username AS requester_username,
            inviter_avatar.id AS requester_avatar_id,
            peer.user_id AS peer_id, peer.status AS peer_status, peer_user.username AS peer_username,
            peer_avatar.id AS peer_avatar_id,
            peer_user.is_synthetic AS peer_is_synthetic, peer_user.display_name AS peer_display_name,
            -- #3692: a direct conversation with the Homeroom bot's own
            -- account, which carries the bot's activity tray.
            (peer_user.is_synthetic IS TRUE AND peer_user.username = 'homeroom_bot') AS peer_is_homeroom_bot,
            latest.id AS latest_message_id,
            -- QA 2026-09-24 Q2: a pending direct request allows ONE opening
            -- message, deleted or not (sendMessage counts every row), so the
            -- requester's canSend needs to know whether it has been spent.
            EXISTS (SELECT 1 FROM conversation_messages any_message
                     WHERE any_message.conversation_id = c.id) AS has_messages
       FROM conversations c
       JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = $2
       LEFT JOIN users inviter ON inviter.id = me.invited_by
       LEFT JOIN user_avatars inviter_avatar ON inviter_avatar.user_id = inviter.id
       LEFT JOIN LATERAL (
         SELECT other.user_id, other.status FROM conversation_members other
          WHERE other.conversation_id = c.id AND other.user_id <> $2
          ORDER BY other.created_at LIMIT 1
       ) peer ON c.kind = 'direct'
       LEFT JOIN users peer_user ON peer_user.id = peer.user_id
       LEFT JOIN user_avatars peer_avatar ON peer_avatar.user_id = peer.user_id
       LEFT JOIN LATERAL (
         -- #2387: the list's latest message is the main stream's latest
         -- message anyone still has: thread replies and deletions skip,
         -- apart from a bot moment shown in the main chat too (never one in
         -- a thread from the bot's "+", #6250). 14 Nov 2026: the chat with
         -- Homeroom bot has no main stream; its latest is the newest message
         -- of any of its threads.
         SELECT id FROM conversation_messages m
          WHERE m.conversation_id = c.id
            AND ((peer_user.is_synthetic IS TRUE AND peer_user.username = 'homeroom_bot')
                 OR ((m.thread_root_id IS NULL OR (${ALSO_IN_CHAT} AND NOT ${PLUS_THREAD_REPLY}))
                     AND NOT ${PLUS_THREAD_OPENER}))
            AND m.deleted_at IS NULL AND NOT ${REQUEST_NEWS} AND NOT ${MOVED_CHAT}
            AND NOT EXISTS (SELECT 1 FROM user_blocks b
                             WHERE b.blocker_id = $2 AND b.blocked_user_id = m.sender_id)
          ORDER BY id DESC LIMIT 1
       ) latest ON TRUE
      WHERE c.id = $1 AND (c.status = 'active' OR (c.status = 'archived' AND c.deleted_peer))
        AND me.status IN ('member', 'invited')`,
    [conversationId, user.id]
  );
  return rows[0] || null;
}

// The unread count behind a cursor (#2387): main stream only, other people's
// messages only, and neither a deleted message nor one from someone the
// viewer blocked counts. Shared by the list and by markUnread's answer. A bot
// moment shown in the main chat as well as its thread (ALSO_IN_CHAT) counts
// once, here; the bot's quiet lines in a thread do not, and neither do the
// quiet lines it says in the main chat now that a request has no thread
// there (#6019, `quiet` in its metadata).
async function countUnread(db, conversationId, userId, cursor) {
  const result = await db.query(
    `SELECT COUNT(*)::int AS count FROM conversation_messages m
      WHERE m.conversation_id = $1 AND m.id > COALESCE($2, 0)
        AND (m.thread_root_id IS NULL OR (${ALSO_IN_CHAT} AND NOT ${PLUS_THREAD_REPLY})) AND m.deleted_at IS NULL AND NOT ${REQUEST_NEWS}
        AND NOT ${PLUS_THREAD_OPENER}
        AND (m.metadata->'homeroomBot'->>'quiet') IS DISTINCT FROM 'true'
        AND m.msg_type = 'message'
        AND m.sender_id IS DISTINCT FROM $3
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $3 AND b.blocked_user_id = m.sender_id)`,
    [conversationId, cursor, userId]
  );
  return result.rows[0]?.count || 0;
}

async function serializeConversation(db, user, row, { includeMembers = true } = {}) {
  const accepted = row.membership_status === 'member';
  const channel = row.kind === 'channel';
  // A channel's roster is every user on the platform, so it is COUNTED rather
  // than loaded: the list and the thread header need the number, and nothing
  // renders thousands of member rows.
  const members = accepted && includeMembers && !channel ? await loadMembers(db, row.id) : [];
  const channelMemberCount = accepted && channel
    ? (await db.query(
      `SELECT COUNT(*)::int AS count FROM conversation_members
        WHERE conversation_id = $1 AND status = 'member'`,
      [row.id]
    )).rows[0]?.count || 0
    : 0;
  // #3228: an invited person sees how many people have already accepted the
  // group — the count only, never the roster, which stays hidden until they
  // answer the invitation.
  const invitedGroupMemberCount = !accepted && row.kind === 'group'
    ? (await db.query(
      `SELECT COUNT(*)::int AS count FROM conversation_members
        WHERE conversation_id = $1 AND status = 'member'`,
      [row.id]
    )).rows[0]?.count || 0
    : 0;
  const latest = accepted && row.latest_message_id
    ? await getMessage(db, user, row.id, row.latest_message_id)
    : null;
  let unread = 0;
  // The viewer's read cursor, beside the count it is the cursor of: the
  // client opens a conversation at the first message after it and draws its
  // "New" line there (frontend/src/features/messages/unread-anchor.ts). 0 is
  // a member who has read nothing, which countUnread reads the same way; null
  // is "not yours to know", hidden until acceptance like the count itself.
  let lastReadMessageId = null;
  // #6426: when the viewer last looked at this conversation. (It fed Main
  // Chat's "Welcome back" card, retired with Main Chat on 14 Nov 2026; the
  // field is still served.) A member's own reading state, hidden like the
  // cursor until acceptance.
  let lastVisitAt = null;
  if (row.membership_status === 'member' && !row.deleted_peer) {
    // 14 Nov 2026: the chat with Homeroom bot has no main stream. Its unread
    // count, the tab's badge, is the sum over the person's threads there by
    // each thread's own cursor (private-threads.js unreadInChat), the same
    // counts the Homeroom bot page marks its rows with.
    unread = row.kind === 'direct' && row.peer_is_homeroom_bot
      ? await require('./private-threads').unreadInChat(db, { userId: user.id, conversationId: row.id })
      : await countUnread(db, row.id, user.id, row.last_read_message_id);
    lastReadMessageId = Number(row.last_read_message_id) || 0;
    lastVisitAt = row.last_visit_at ? new Date(row.last_visit_at).toISOString() : null;
  }
  // An invitation is a consent envelope, not conversation access. The
  // requester identity is shown so the recipient can decide; roster, peer,
  // retained messages/cards/attachments, and unread state stay hidden until
  // acceptance.
  const peer = accepted && row.peer_id ? {
    id: row.peer_id,
    username: row.peer_username,
    avatarUrl: avatarUrlFor(row.peer_avatar_id, row.peer_id),
    ...(row.peer_is_synthetic ? { bot: true, ...botName(row.peer_display_name) } : {}),
  } : null;
  const requester = row.invited_by ? {
    id: row.invited_by,
    username: row.requester_username,
    avatarUrl: avatarUrlFor(row.requester_avatar_id, row.invited_by),
  } : null;
  // B5: the bot's DM is titled by its name, not its handle.
  const title = row.kind === 'direct'
    ? ((peer?.bot && peer.displayName) || peer?.username || (row.deleted_peer ? 'Deleted user' : 'Direct message'))
    : row.title;
  // QA 2026-09-24 Q2: the requester's side of a direct request the other
  // person has not accepted yet. They may send the one opening message and
  // nothing more (sendMessage answers `awaiting_acceptance` after that), so
  // the client says so instead of drawing a composer whose sends all fail.
  const awaitingAcceptance = row.kind === 'direct' && accepted && row.status === 'active'
    && row.peer_status === 'invited';
  return {
    id: row.id,
    kind: row.kind,
    title,
    status: row.status,
    archived: row.status === 'archived',
    deletedPeer: !!row.deleted_peer,
    members,
    memberCount: channel
      ? channelMemberCount
      : (accepted ? members.filter((member) => member.status === 'member').length
        : (row.kind === 'group' ? invitedGroupMemberCount : 0)),
    channelKey: channel ? row.channel_key : null,
    membershipStatus: row.membership_status,
    myRole: row.my_role,
    // #3228: the inviter's note rides the invitation only. After it is
    // answered (or on any other membership) it is nobody's business.
    inviteNote: row.membership_status === 'invited' ? (row.invite_note || null) : null,
    requester,
    peer,
    latestMessage: latest,
    latestSummary: accepted ? (latest?.content || '') : '',
    // A blocked sender must not move a shared room up the inbox just by
    // posting. Invitations still use their own update timestamp.
    lastActivityAt: accepted ? (latest?.createdAt || row.created_at) : (row.updated_at || row.created_at),
    unreadCount: unread,
    lastReadMessageId,
    lastVisitAt,
    awaitingAcceptance,
    canSend: row.membership_status === 'member' && row.status === 'active'
      && !(awaitingAcceptance && row.has_messages),
    canInvite: row.kind === 'group' && row.membership_status === 'member' && row.status === 'active',
    canManage: row.kind === 'group' && row.my_role === 'owner' && row.membership_status === 'member',
    // #3692: named only on the conversation with the Homeroom bot, once it
    // is the viewer's (frontend/src/features/messages/bot-work.tsx).
    ...(accepted && row.kind === 'direct' && row.peer_is_homeroom_bot ? { homeroomBot: true } : {}),
  };
}

/**
 * Join the viewer to every channel they are not in yet (#2783).
 *
 * Channel membership is implicit — every user is in #general — but the
 * realtime audience, the read cursor and the unread count all hang off a
 * `conversation_members` row, so one is written the first time it matters:
 * when the viewer's list is read, or when they open a channel before it has
 * been. The cursor starts at the room's latest message, so a newcomer is not
 * greeted with its whole history as unread. Idempotent: an existing row, in
 * whatever state, is left alone.
 */
async function ensureChannelMemberships(db, user) {
  if (!user || !user.id) return;
  await db.query(
    `INSERT INTO conversation_members
       (conversation_id, user_id, role, status, responded_at, joined_at, last_read_message_id)
     SELECT c.id, $1, 'member', 'member', NOW(), NOW(),
            (SELECT MAX(m.id) FROM conversation_messages m WHERE m.conversation_id = c.id)
       FROM conversations c
      WHERE c.kind = 'channel' AND c.status = 'active'
     ON CONFLICT (conversation_id, user_id) DO NOTHING`,
    [user.id]
  );
}

async function getConversation(pool, user, conversationId) {
  let row = await conversationRow(pool, user, conversationId);
  if (!row) {
    // Opening #general by its address before the list has ever been read.
    const channel = await pool.query(
      `SELECT 1 FROM conversations WHERE id = $1 AND kind = 'channel' AND status = 'active'`,
      [conversationId]
    );
    if (channel.rows.length) {
      await ensureChannelMemberships(pool, user);
      row = await conversationRow(pool, user, conversationId);
    }
  }
  if (!row || !(await canReadConversation(pool, row, user.id))) return null;
  return serializeConversation(pool, user, row);
}

async function listConversations(pool, user) {
  await ensureChannelMemberships(pool, user);
  const { rows } = await pool.query(
    `SELECT c.id FROM conversations c
      JOIN conversation_members me ON me.conversation_id = c.id
      WHERE me.user_id = $1 AND (c.status = 'active' OR (c.status = 'archived' AND c.deleted_peer))
        AND me.status IN ('member', 'invited')
      ORDER BY c.updated_at DESC, c.id DESC
      LIMIT 200`,
    [user.id]
  );
  // Each conversation is several reads of its own, and they used to run one
  // conversation after another: about a hundred round trips in a row for a
  // list every page load asks for (#6796). A few at a time now, in the
  // list's order, and never more than LIST_READS_AT_ONCE: the web's pool is
  // small, and one list must not take it.
  const out = [];
  for (let at = 0; at < rows.length; at += LIST_READS_AT_ONCE) {
    const group = await Promise.all(
      rows.slice(at, at + LIST_READS_AT_ONCE).map((row) => getConversation(pool, user, row.id))
    );
    for (const conversation of group) if (conversation) out.push(conversation);
  }
  return out;
}
const LIST_READS_AT_ONCE = 4;

// `appId` is set only on the Homeroom bot's news about a project (#5580,
// sendMessage's `notificationAppId`): the bell files it under that project.
// Every other conversation row leaves it NULL.
async function insertNotification(db, { userId, conversationId, messageId = null, sourceUserId, kind, detail = null, appId = null }) {
  const { rows } = await db.query(
    `INSERT INTO notifications
       (user_id, conversation_id, conversation_message_id, source_user_id, kind, detail, app_id)
     SELECT $1, $2, $3, $4, $5, $6, $7
      WHERE NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE b.blocker_id = $1 AND b.blocked_user_id = $4)
     RETURNING id, user_id, conversation_id, conversation_message_id,
               source_user_id, kind, detail, app_id, created_at`,
    [userId, conversationId, messageId, sourceUserId || null, kind, detail, appId || null]
  );
  return rows[0] || null;
}

async function createDirect(pool, user, targetUserId) {
  if (!targetUserId || targetUserId === user.id) return null;
  const result = await transaction(pool, async (db) => {
    const [low, high] = await lockPair(db, user.id, targetUserId);
    const target = await db.query('SELECT id, is_synthetic FROM users WHERE id = $1 FOR UPDATE', [targetUserId]);
    if (!target.rows.length) return null;
    // #5104: starting a NEW conversation with someone who takes them only
    // from people they are connected to (users.contact_policy). A pair that
    // already exists keeps the rules below: an open chat stays open, and
    // answering their own request is consent. Asked before the block check,
    // so a person who restricts contact answers a stranger the same way
    // whether or not they also blocked them.
    const pair = await db.query(
      'SELECT 1 FROM conversation_direct_pairs WHERE user_low_id = $1 AND user_high_id = $2',
      [low, high]
    );
    if (!pair.rows.length && !(await contactPrivacy.mayContact(db, user.id, targetUserId))) {
      throw new contactPrivacy.ContactRestrictedError();
    }
    if (await blockedEitherWay(db, user.id, targetUserId)) return null;
    // #3624: a platform account (the Homeroom bot) cannot answer an
    // invitation, so a DM with one opens with both already in it, the same
    // conversation the platform opens when it writes first.
    if (target.rows[0].is_synthetic) {
      const opened = await openAdmittedDirect(db, targetUserId, user.id, { requester: user.id });
      return opened ? { conversationId: opened.conversationId, notifications: [], memberIds: opened.memberIds } : null;
    }
    // #2386: friendship is standing consent both ways, so a DM between
    // friends has no invitation step (services/friends.js). Lazy require:
    // friends.js builds on this module.
    const friendsService = require('./friends');
    const friends = await friendsService.areFriends(db, user.id, targetUserId);
    const existing = await db.query(
      `SELECT c.id, c.status, c.created_by,
              mine.status AS my_status, theirs.status AS their_status
         FROM conversation_direct_pairs p
         JOIN conversations c ON c.id = p.conversation_id
         JOIN conversation_members mine
           ON mine.conversation_id = c.id AND mine.user_id = $3
         JOIN conversation_members theirs
           ON theirs.conversation_id = c.id AND theirs.user_id = $4
        WHERE p.user_low_id = $1 AND p.user_high_id = $2
        FOR UPDATE OF c, mine, theirs`,
      [low, high, user.id, targetUserId]
    );
    if (existing.rows.length) {
      const row = existing.rows[0];
      if (friends && !(row.status === 'active' && row.my_status === 'member' && row.their_status === 'member')) {
        await friendsService.openDirectBetweenFriends(db, row.id);
        return { conversationId: row.id, notifications: [], memberIds: [user.id, targetUserId] };
      }
      // A reciprocal request is affirmative consent: accept the pending
      // invitation atomically instead of creating a second pair. Following a
      // decline, only the former recipient may reverse their decision; the
      // original requester cannot use retries to harass them.
      const reciprocalPending = row.my_status === 'invited' && row.their_status === 'member';
      const recipientReopens = row.created_by !== user.id
        && ['declined', 'left', 'removed'].includes(row.my_status)
        && row.their_status === 'member';
      if (reciprocalPending || recipientReopens) {
        await db.query(
          `UPDATE conversation_members
              SET status = 'member', responded_at = NOW(), joined_at = COALESCE(joined_at, NOW()),
                  left_at = NULL
            WHERE conversation_id = $1 AND user_id = $2`,
          [row.id, user.id]
        );
        await db.query(
          `UPDATE conversations SET status = 'active', updated_at = NOW() WHERE id = $1`,
          [row.id]
        );
        await db.query(
          `UPDATE notifications SET read_at = NOW()
            WHERE conversation_id = $1 AND user_id = $2
              AND kind = 'conversation_invite' AND read_at IS NULL`,
          [row.id, user.id]
        );
        return { conversationId: row.id, notifications: [], memberIds: [user.id, targetUserId] };
      }
      if (row.status === 'active' && row.my_status === 'member') {
        return { conversationId: row.id, notifications: [], memberIds: [user.id, targetUserId] };
      }
      return null;
    }
    const created = await db.query(
      `INSERT INTO conversations (kind, created_by) VALUES ('direct', $1) RETURNING id`,
      [user.id]
    );
    const conversationId = created.rows[0].id;
    await db.query(
      `INSERT INTO conversation_direct_pairs (conversation_id, user_low_id, user_high_id)
       VALUES ($1, $2, $3)`, [conversationId, low, high]
    );
    await db.query(
      `INSERT INTO conversation_members
         (conversation_id, user_id, role, status, invited_by, responded_at, joined_at)
       VALUES ($1, $2, 'member', 'member', $2, NOW(), NOW()),
              ($1, $3, 'member', 'invited', $2, NULL, NULL)`,
      [conversationId, user.id, targetUserId]
    );
    if (friends) {
      await friendsService.openDirectBetweenFriends(db, conversationId);
      return { conversationId, notifications: [], memberIds: [user.id, targetUserId] };
    }
    const notification = await insertNotification(db, {
      userId: targetUserId, conversationId, sourceUserId: user.id, kind: 'conversation_invite',
    });
    return { conversationId, notifications: [notification], memberIds: [user.id, targetUserId] };
  });
  if (!result) return null;
  return { ...result, conversation: await getConversation(pool, user, result.conversationId) };
}

async function ensureEligibleInvitees(db, inviterId, ids) {
  if (!ids.length) return true;
  const users = await db.query('SELECT id FROM users WHERE id = ANY($1::int[]) FOR SHARE', [ids]);
  if (users.rows.length !== ids.length) return false;
  for (const id of ids) {
    if (await blockedEitherWay(db, inviterId, id)) return false;
  }
  return true;
}

async function createGroup(pool, user, title, memberIds, inviteNote) {
  const safeTitle = normalizeTitle(title);
  const ids = strictIds(memberIds);
  const safeNote = normalizeInviteNote(inviteNote);
  if (!safeTitle || !ids || safeNote === false) return null;
  const invitees = ids.filter((id) => id !== user.id);
  if (invitees.length + 1 > MAX_GROUP_MEMBERS) return null;
  const result = await transaction(pool, async (db) => {
    // Pair advisory locks always precede user/conversation row locks. The
    // block mutation takes the same normalized locks, making consent checks
    // stable through commit without a row-lock/advisory-lock inversion.
    await lockPairsFor(db, user.id, invitees);
    // #5104: an invitation is something new started with each invitee.
    if ((await contactPrivacy.restrictedAmong(db, user.id, invitees)).length) {
      throw new contactPrivacy.ContactRestrictedError();
    }
    if (!(await ensureEligibleInvitees(db, user.id, invitees))) return null;
    const created = await db.query(
      `INSERT INTO conversations (kind, title, created_by)
       VALUES ('group', $1, $2) RETURNING id`,
      [safeTitle, user.id]
    );
    const conversationId = created.rows[0].id;
    await db.query(
      `INSERT INTO conversation_members
         (conversation_id, user_id, role, status, invited_by, responded_at, joined_at)
       VALUES ($1, $2, 'owner', 'member', $2, NOW(), NOW())`,
      [conversationId, user.id]
    );
    const notifications = [];
    for (const inviteeId of invitees) {
      await db.query(
        `INSERT INTO conversation_members
           (conversation_id, user_id, role, status, invited_by, invite_note)
         VALUES ($1, $2, 'member', 'invited', $3, $4)`,
        [conversationId, inviteeId, user.id, safeNote]
      );
      notifications.push(await insertNotification(db, {
        userId: inviteeId, conversationId, sourceUserId: user.id, kind: 'conversation_invite',
      }));
    }
    return { conversationId, notifications, memberIds: [user.id, ...invitees] };
  });
  if (!result) return null;
  return { ...result, conversation: await getConversation(pool, user, result.conversationId) };
}

// A group whose people are all in it from the start: nobody is asked to
// accept. Only the platform opens one (services/welcome-dm.js, which greets
// somebody just let in); a person putting others in a room without asking
// is what createGroup's invitations are for. Runs on the caller's
// transaction, so the caller can record the group in the same commit.
async function createAdmittedGroup(db, ownerId, title, memberIds) {
  const safeTitle = normalizeTitle(title);
  const ids = strictIds(memberIds);
  if (!safeTitle || !ids || !ids.includes(ownerId)) return null;
  const others = ids.filter((id) => id !== ownerId);
  if (!others.length) return null;
  await lockPairsFor(db, ownerId, others);
  if (!(await ensureEligibleInvitees(db, ownerId, others))) return null;
  const created = await db.query(
    `INSERT INTO conversations (kind, title, created_by)
     VALUES ('group', $1, $2) RETURNING id`,
    [safeTitle, ownerId]
  );
  const conversationId = created.rows[0].id;
  await db.query(
    `INSERT INTO conversation_members
       (conversation_id, user_id, role, status, invited_by, responded_at, joined_at)
     VALUES ($1, $2, 'owner', 'member', $2, NOW(), NOW())`,
    [conversationId, ownerId]
  );
  for (const memberId of others) {
    await db.query(
      `INSERT INTO conversation_members
         (conversation_id, user_id, role, status, invited_by, responded_at, joined_at)
       VALUES ($1, $2, 'member', 'member', $3, NOW(), NOW())`,
      [conversationId, memberId, ownerId]
    );
  }
  return { conversationId, memberIds: [ownerId, ...others] };
}

// #3624: the direct conversation between a platform account (the Homeroom
// bot) and a person, with both already in it. The platform writes first,
// so the person reads it without accepting anything. Runs under the pair
// lock its callers take. A person who blocked the account, or who left or
// declined this conversation, gets none: that is how the bot is turned off.
// `requester` is the person when they opened it themselves (createDirect),
// which reopens a conversation they had left.
async function openAdmittedDirect(db, systemUserId, userId, { requester = null } = {}) {
  const [low, high] = normalizePair(systemUserId, userId);
  const existing = await db.query(
    `SELECT p.conversation_id, theirs.status AS their_status
       FROM conversation_direct_pairs p
       JOIN conversation_members theirs
         ON theirs.conversation_id = p.conversation_id AND theirs.user_id = $3
      WHERE p.user_low_id = $1 AND p.user_high_id = $2
      FOR UPDATE OF theirs`,
    [low, high, userId]
  );
  if (existing.rows.length) {
    const row = existing.rows[0];
    const optedOut = ['declined', 'left', 'removed'].includes(row.their_status);
    if (optedOut && requester !== userId) return null;
    await db.query(
      `UPDATE conversation_members
          SET status = 'member', responded_at = COALESCE(responded_at, NOW()),
              joined_at = COALESCE(joined_at, NOW()), left_at = NULL
        WHERE conversation_id = $1 AND status <> 'member'`,
      [row.conversation_id]
    );
    await db.query(
      `UPDATE conversations SET status = 'active', updated_at = NOW() WHERE id = $1 AND status <> 'active'`,
      [row.conversation_id]
    );
    return { conversationId: row.conversation_id, created: false, memberIds: [systemUserId, userId] };
  }
  const created = await db.query(
    `INSERT INTO conversations (kind, created_by) VALUES ('direct', $1) RETURNING id`,
    [systemUserId]
  );
  const conversationId = created.rows[0].id;
  await db.query(
    `INSERT INTO conversation_direct_pairs (conversation_id, user_low_id, user_high_id)
     VALUES ($1, $2, $3)`, [conversationId, low, high]
  );
  await db.query(
    `INSERT INTO conversation_members
       (conversation_id, user_id, role, status, invited_by, responded_at, joined_at)
     VALUES ($1, $2, 'member', 'member', $2, NOW(), NOW()),
            ($1, $3, 'member', 'member', $2, NOW(), NOW())`,
    [conversationId, systemUserId, userId]
  );
  return { conversationId, created: true, memberIds: [systemUserId, userId] };
}

/**
 * The platform's side of openAdmittedDirect: the bot's DM with a person,
 * opened (or found) before it writes. Resolves { conversationId, created,
 * memberIds } or null when the person blocked the bot or left the chat.
 */
async function ensureAdmittedDirect(pool, systemUserId, userId) {
  if (!systemUserId || !userId || systemUserId === userId) return null;
  return transaction(pool, async (db) => {
    await lockPair(db, systemUserId, userId);
    if (await blockedEitherWay(db, systemUserId, userId)) return null;
    return openAdmittedDirect(db, systemUserId, userId);
  });
}

/**
 * 11 Dec 2026: the platform's DM with a person as it already stands, read
 * without a lock: found only where ensureAdmittedDirect would change
 * nothing (both are members, it is active, and no block stands either way),
 * and the same answer it gives there. Null anywhere else, for that call to
 * make or reopen it under the pair's lock.
 *
 * Every page that draws the chat with Homeroom bot asks for it as it opens
 * (POST /api/conversations/homeroom-bot), and the chat beside the list used
 * to wait for the answer. ensureAdmittedDirect takes a pooled client for a
 * transaction, the pair's advisory lock and a row lock on the person's
 * membership: the same lock every message sent in that chat holds while it
 * is written, and the Earlier chat move takes, so the page open queued
 * behind them. Once the chat exists, which is every open after the first,
 * none of that is needed to say which chat it is. A write in it still takes
 * the lock and checks blocks again.
 */
async function findAdmittedDirect(pool, systemUserId, userId) {
  if (!systemUserId || !userId || systemUserId === userId) return null;
  const [low, high] = normalizePair(systemUserId, userId);
  const { rows } = await pool.query(
    `SELECT p.conversation_id
       FROM conversation_direct_pairs p
       JOIN conversations c ON c.id = p.conversation_id AND c.status = 'active'
      WHERE p.user_low_id = $1 AND p.user_high_id = $2
        AND EXISTS (SELECT 1 FROM conversation_members theirs
                     WHERE theirs.conversation_id = p.conversation_id AND theirs.user_id = $3 AND theirs.status = 'member')
        AND NOT EXISTS (SELECT 1 FROM conversation_members m
                         WHERE m.conversation_id = p.conversation_id AND m.status <> 'member')
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE (b.blocker_id = $1 AND b.blocked_user_id = $2)
                            OR (b.blocker_id = $2 AND b.blocked_user_id = $1))
      LIMIT 1`,
    [low, high, userId]
  );
  if (!rows.length) return null;
  return { conversationId: rows[0].conversation_id, created: false, memberIds: [systemUserId, userId] };
}

// #3624: a bot message's structured part (the questions it asks with their
// suggested answers, and the request the message is about). Written by the
// platform only: sendMessage takes it as a separate argument, never from a
// request body, and the bot updates it when a question is answered.
const BOT_METADATA_KEY = 'homeroomBot';

async function setMessageMetadata(db, messageId, metadata) {
  await db.query(
    `UPDATE conversation_messages SET metadata = $2 WHERE id = $1 AND deleted_at IS NULL`,
    [messageId, JSON.stringify(metadata || {})]
  );
}

/** What of a message's metadata a reader is shown: the bot's part, or nothing. */
function publicMetadata(raw, viewer = null) {
  const value = raw && typeof raw === 'object' ? raw[BOT_METADATA_KEY] : null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // 3 Nov 2026: a set of suggested replies is offered to the people it names
  // (forUserIds). Anyone else is shown the message without its buttons, so a
  // "Go ahead" never appears to somebody the note did not offer it to.
  const suggest = value.suggest;
  if (suggest && typeof suggest === 'object' && Array.isArray(value.actions)) {
    const forIds = Array.isArray(suggest.forUserIds) ? suggest.forUserIds.map(Number) : [];
    const me = Number(viewer?.id);
    if (suggest.status === 'open' && forIds.length && (!Number.isSafeInteger(me) || !forIds.includes(me))) {
      return { [BOT_METADATA_KEY]: { ...value, actions: [] } };
    }
  }
  return { [BOT_METADATA_KEY]: value };
}

/**
 * #6071: what of a person's message's metadata a reader is shown: its design
 * pin, or nothing. 20 Nov 2026 (live-draft review, J, C): and a pin on a live
 * draft's preview (`previewPin`), and what the screen had open beside the
 * thread when it was sent (`showing`), which the bot's turn reads.
 */
function personMetadata(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const out = {
    ...(obj(raw.designPin) ? { designPin: raw.designPin } : {}),
    ...(obj(raw.previewPin) ? { previewPin: raw.previewPin } : {}),
    ...(obj(raw.showing) ? { showing: raw.showing } : {}),
  };
  return Object.keys(out).length ? out : null;
}

async function updateTitle(pool, user, conversationId, title) {
  const safeTitle = normalizeTitle(title);
  if (!safeTitle) return null;
  const result = await pool.query(
    `UPDATE conversations c SET title = $1, updated_at = NOW()
      FROM conversation_members cm
     WHERE c.id = $2 AND c.kind = 'group' AND c.status = 'active'
       AND cm.conversation_id = c.id AND cm.user_id = $3
       AND cm.status = 'member' AND cm.role = 'owner'
     RETURNING c.id`,
    [safeTitle, conversationId, user.id]
  );
  return result.rows.length ? getConversation(pool, user, conversationId) : null;
}

async function respond(pool, user, conversationId, action) {
  if (!['accept', 'decline'].includes(action)) return null;
  const result = await transaction(pool, async (db) => {
    const preflight = await loadMembership(db, conversationId, user.id, { allowInvited: true });
    if (!preflight || preflight.membership_status !== 'invited') return null;
    const directPeer = preflight.kind === 'direct'
      ? await loadDirectPeer(db, conversationId, user.id)
      : null;
    await lockPairsFor(db, user.id, [preflight.invited_by, directPeer].filter(Boolean));
    const membership = await loadMembership(db, conversationId, user.id, { forUpdate: true, allowInvited: true });
    if (!membership || membership.membership_status !== 'invited') return null;
    if (action === 'accept' && membership.invited_by) {
      if (await blockedEitherWay(db, user.id, membership.invited_by)) return null;
    }
    if (membership.kind === 'direct' && action === 'accept') {
      const pair = await db.query(
        `SELECT user_low_id, user_high_id FROM conversation_direct_pairs
          WHERE conversation_id = $1`, [conversationId]
      );
      const otherId = pair.rows[0]?.user_low_id === user.id
        ? pair.rows[0]?.user_high_id : pair.rows[0]?.user_low_id;
      if (!otherId || otherId !== directPeer || await blockedEitherWay(db, user.id, otherId)) return null;
    }
    const status = action === 'accept' ? 'member' : 'declined';
    await db.query(
      `UPDATE conversation_members
          SET status = $1::varchar, responded_at = NOW(),
              joined_at = CASE WHEN $1::varchar = 'member' THEN NOW() ELSE joined_at END
        WHERE conversation_id = $2 AND user_id = $3`,
      [status, conversationId, user.id]
    );
    await db.query(
      `UPDATE notifications SET read_at = NOW()
        WHERE conversation_id = $1 AND user_id = $2
          AND kind = 'conversation_invite' AND read_at IS NULL`,
      [conversationId, user.id]
    );
    const ids = await activeMemberIds(db, conversationId);
    if (action === 'decline' && membership.kind === 'direct') {
      await db.query(`UPDATE conversations SET status = 'archived', updated_at = NOW() WHERE id = $1`, [conversationId]);
    } else {
      await db.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1`, [conversationId]);
    }
    return { memberIds: ids };
  });
  if (!result) return null;
  return {
    ...result,
    conversation: action === 'accept' ? await getConversation(pool, user, conversationId) : null,
  };
}

async function addMembers(pool, user, conversationId, rawIds, inviteNote) {
  const ids = strictIds(rawIds);
  const safeNote = normalizeInviteNote(inviteNote);
  if (!ids?.length || safeNote === false) return null;
  const result = await transaction(pool, async (db) => {
    const preflight = await loadMembership(db, conversationId, user.id);
    if (!preflight || preflight.kind !== 'group') return null;
    const newIds = ids.filter((id) => id !== user.id);
    await lockPairsFor(db, user.id, newIds);
    const membership = await loadMembership(db, conversationId, user.id, { forUpdate: true });
    if (!membership || membership.kind !== 'group') return null;
    const existing = await db.query(
      `SELECT user_id, status FROM conversation_members
        WHERE conversation_id = $1 AND user_id = ANY($2::int[])
        FOR UPDATE`,
      [conversationId, newIds]
    );
    const statuses = new Map(existing.rows.map((row) => [row.user_id, row.status]));
    const inviteIds = newIds.filter((id) => !['member', 'invited'].includes(statuses.get(id)));
    const countResult = await db.query(
      `SELECT COUNT(*)::int AS count FROM conversation_members
        WHERE conversation_id = $1 AND status IN ('member', 'invited')`,
      [conversationId]
    );
    if (countResult.rows[0].count + inviteIds.length > MAX_GROUP_MEMBERS) return null;
    // #5104: the same rule as createGroup, for the people newly invited.
    if ((await contactPrivacy.restrictedAmong(db, user.id, inviteIds)).length) {
      throw new contactPrivacy.ContactRestrictedError();
    }
    if (!(await ensureEligibleInvitees(db, user.id, inviteIds))) return null;
    const notifications = [];
    for (const id of inviteIds) {
      if (statuses.has(id)) {
        // A re-invite replaces the old note, or clears it when the new
        // invite carries none (#3228).
        await db.query(
          `UPDATE conversation_members
              SET status = 'invited', role = 'member', invited_by = $3,
                  invite_note = $4,
                  responded_at = NULL, joined_at = NULL, left_at = NULL
            WHERE conversation_id = $1 AND user_id = $2`,
          [conversationId, id, user.id, safeNote]
        );
      } else {
        await db.query(
          `INSERT INTO conversation_members
             (conversation_id, user_id, role, status, invited_by, invite_note)
           VALUES ($1, $2, 'member', 'invited', $3, $4)`,
          [conversationId, id, user.id, safeNote]
        );
      }
      notifications.push(await insertNotification(db, {
        userId: id, conversationId, sourceUserId: user.id, kind: 'conversation_invite',
      }));
    }
    await db.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1`, [conversationId]);
    return { memberIds: [...await activeMemberIds(db, conversationId), ...inviteIds], notifications };
  });
  if (!result) return null;
  return { ...result, conversation: await getConversation(pool, user, conversationId) };
}

async function transferOrArchive(db, conversationId, leavingUserId) {
  const { rows } = await db.query(
    `SELECT user_id FROM conversation_members
      WHERE conversation_id = $1 AND status = 'member' AND user_id <> $2
      ORDER BY joined_at NULLS LAST, created_at, user_id
      FOR UPDATE`,
    [conversationId, leavingUserId]
  );
  if (!rows.length) {
    const pending = await db.query(
      `SELECT user_id FROM conversation_members
        WHERE conversation_id = $1 AND status = 'invited'
        ORDER BY user_id FOR UPDATE`,
      [conversationId]
    );
    await db.query(
      `UPDATE conversation_members SET status = 'declined', responded_at = NOW()
        WHERE conversation_id = $1 AND status = 'invited'`,
      [conversationId]
    );
    await db.query(
      `DELETE FROM notifications
        WHERE conversation_id = $1 AND kind = 'conversation_invite'`,
      [conversationId]
    );
    await db.query(`UPDATE conversations SET status = 'archived', updated_at = NOW() WHERE id = $1`, [conversationId]);
    return pending.rows.map((row) => row.user_id);
  }
  await db.query(
    `UPDATE conversation_members SET role = 'owner'
      WHERE conversation_id = $1 AND user_id = $2`,
    [conversationId, rows[0].user_id]
  );
  return rows.map((row) => row.user_id);
}

async function leave(pool, user, conversationId) {
  return transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    // A channel cannot be left (#2783): every user is in it, and the next
    // read of their list would only join them again.
    if (!membership || membership.kind === 'channel') return null;
    await db.query(
      `UPDATE conversation_members
          SET status = 'left', role = 'member', left_at = NOW(), responded_at = NOW()
        WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, user.id]
    );
    await db.query(`DELETE FROM notifications WHERE conversation_id = $1 AND user_id = $2`, [conversationId, user.id]);
    let memberIds = await activeMemberIds(db, conversationId);
    if (membership.kind === 'direct') {
      await db.query(`UPDATE conversations SET status = 'archived', updated_at = NOW() WHERE id = $1`, [conversationId]);
    } else if (membership.role === 'owner') {
      memberIds = await transferOrArchive(db, conversationId, user.id);
    } else {
      await db.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1`, [conversationId]);
    }
    return { memberIds: [...new Set([...memberIds, user.id])] };
  });
}

async function removeMember(pool, user, conversationId, targetId) {
  if (targetId === user.id) return leave(pool, user, conversationId);
  return transaction(pool, async (db) => {
    const membership = await loadMembership(db, conversationId, user.id, { forUpdate: true });
    if (!membership || membership.kind !== 'group' || membership.role !== 'owner') return null;
    const target = await db.query(
      `SELECT role, status FROM conversation_members
        WHERE conversation_id = $1 AND user_id = $2 FOR UPDATE`,
      [conversationId, targetId]
    );
    if (!target.rows.length || !['member', 'invited'].includes(target.rows[0].status)) return null;
    await db.query(
      `UPDATE conversation_members
          SET status = 'removed', role = 'member', left_at = NOW(), responded_at = NOW()
        WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, targetId]
    );
    await db.query(`DELETE FROM notifications WHERE conversation_id = $1 AND user_id = $2`, [conversationId, targetId]);
    await db.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1`, [conversationId]);
    return { memberIds: [...await activeMemberIds(db, conversationId), targetId] };
  });
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsUsername(content, username) {
  if (!content || !username) return false;
  // Usernames are stored up to 255 characters and legacy/imported accounts
  // may contain hyphens or other punctuation. Match the exact active-member
  // username instead of first tokenizing with a narrower assumed alphabet.
  // The leading boundary prevents an address like mail@host from notifying
  // `host`; the trailing boundary prevents @ann from matching @ann-marie.
  const pattern = new RegExp(
    `(^|[^\\p{L}\\p{N}_])@${escapeRegex(username)}(?=$|[^\\p{L}\\p{N}_-])`,
    'iu'
  );
  return pattern.test(content);
}

// B4: `notify: false` stores a message that counts as unread but rings no
// bell and sends no push (the Homeroom bot's progress, which is not news on
// its own). `notificationDetail` rides on each notification it does make, as
// notifications.detail, for the push and the bell to word it by.
// WP-E: `notificationKind` names the kind of every notification a DIRECT
// message makes, in place of the message kinds (the Homeroom bot's build
// moments, homeroom-bot-dm.js BUILD_KINDS); it must be one of
// notifications.CONVERSATION_NOTIFICATION_KINDS. A group or channel ignores it.
// #5580: `notificationAppId` is the project a DIRECT message's notifications
// are about (the Homeroom bot's news, homeroom-bot-dm.js sendDm), written on
// each row so the bell files it under that project. A group or channel
// ignores it too.
async function sendMessage(pool, user, conversationId, input, {
  metadata = null, notify = true, notificationDetail = null, notificationKind = null, notificationAppId = null,
  // Inside the message's own transaction, for what must commit with it or
  // not at all (the Homeroom bot's hello, homeroom-bot-dm.js sendDm; a DM to
  // the bot heard by its workflow machine, routes/conversations.js):
  // `prepare(db)` before the insert may answer { content, metadata } to send
  // instead, or { refuse: true } to send nothing; `afterInsert(db, { messageId,
  // membership, memberIds })` after it.
  prepare = null, afterInsert = null,
  // B09: the person a platform-written message's cards are for, whose view
  // of the project the cards are checked against (shared-objects.js
  // validateForShare `viewer`). Only the Homeroom bot's DM passes it.
  cardsViewer = null,
} = {}) {
  const attachmentIds = normalizeAttachmentIds(input.attachment_ids ?? input.attachmentIds);
  const refsRaw = input.objects ?? (input.object ? [input.object] : []);
  if (!Array.isArray(refsRaw) || refsRaw.length > MAX_OBJECTS || !attachmentIds) return null;
  const allowEmpty = attachmentIds.length > 0 || refsRaw.length > 0;
  const content = normalizeContent(input.content ?? '', { allowEmpty });
  const replyId = input.reply_to_id == null ? null : strictId(input.reply_to_id);
  // #2387: a reply filed under a main-stream message's thread.
  const rawThreadRoot = input.thread_root_id ?? input.threadRootId;
  const threadRootId = rawThreadRoot == null ? null : strictId(rawThreadRoot);
  const hasKey = Object.prototype.hasOwnProperty.call(input, 'idempotency_key');
  const key = normalizeIdempotencyKey(input.idempotency_key);
  if (content == null || (input.reply_to_id != null && !replyId) || (hasKey && !key)) return null;
  if (rawThreadRoot != null && !threadRootId) return null;

  const result = await transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    if (key) {
      const existing = await db.query(
        `SELECT id FROM conversation_messages
          WHERE conversation_id = $1 AND sender_id = $2 AND idempotency_key = $3`,
        [conversationId, user.id, key]
      );
      if (existing.rows.length) {
        return { messageId: existing.rows[0].id, memberIds: await activeMemberIds(db, conversationId), notifications: [], duplicate: true };
      }
    }
    // #2387: threads live in groups and channels (and the chat with the
    // Homeroom bot, threadsAllowed) only, and one level deep —
    // the root is a main-stream message of this conversation that the sender
    // can see. FOR SHARE holds it against a concurrent delete, so a first
    // reply and the root's deletion serialize: a deleted message cannot start
    // a new thread, but a thread that already has replies stays open.
    let threadRoot = null;
    if (threadRootId) {
      if (!(await threadsAllowed(db, membership))) return { error: 'threads_not_supported' };
      const root = await db.query(
        `SELECT m.id, m.sender_id, m.deleted_at,
                EXISTS (SELECT 1 FROM conversation_messages r
                         WHERE r.thread_root_id = m.id) AS has_replies
           FROM conversation_messages m
          WHERE m.id = $1 AND m.conversation_id = $2 AND m.thread_root_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM user_blocks b
                             WHERE b.blocker_id = $3 AND b.blocked_user_id = m.sender_id)
          FOR SHARE OF m`,
        [threadRootId, conversationId, user.id]
      );
      if (!root.rows.length) return null;
      if (root.rows[0].deleted_at && !root.rows[0].has_replies) return { error: 'message_deleted' };
      threadRoot = root.rows[0];
    }
    if (membership.kind === 'direct') {
      // Before acceptance only the requester is an active member, and may
      // send the opening message. The invited recipient remains read-only
      // until accepting; loadMembership above already excludes them.
      const accepted = await db.query(
        `SELECT COUNT(*)::int AS count FROM conversation_members
          WHERE conversation_id = $1 AND status = 'member'`, [conversationId]
      );
      if (accepted.rows[0].count < 2) {
        if (membership.created_by !== user.id) return null;
        const existingMessages = await db.query(
          `SELECT 1 FROM conversation_messages WHERE conversation_id = $1 LIMIT 1`,
          [conversationId]
        );
        // QA 2026-09-24 Q2: the opening message is spent. This is a refusal
        // the requester can do nothing about until the other person accepts,
        // not a missing conversation, so it gets its own answer (409) rather
        // than the 404 that drew a Retry which could never succeed.
        if (existingMessages.rows.length) return { error: 'awaiting_acceptance' };
      }
    }
    if (replyId) {
      const reply = await db.query(
        `SELECT id FROM conversation_messages WHERE id = $1 AND conversation_id = $2 FOR SHARE`,
        [replyId, conversationId]
      );
      if (!reply.rows.length) return null;
    }
    if (attachmentIds.length) {
      const attachmentRows = await db.query(
        `SELECT id FROM conversation_message_attachments
          WHERE id = ANY($1::varchar[]) AND conversation_id = $2
            AND user_id = $3 AND message_id IS NULL FOR UPDATE`,
        [attachmentIds, conversationId, user.id]
      );
      if (attachmentRows.rows.length !== attachmentIds.length) return null;
    }
    const objectRefs = [];
    for (const raw of refsRaw) {
      const validated = await sharedObjects.validateForShare(db, user, raw, { conversationId, viewer: cardsViewer });
      if (!validated) return null;
      objectRefs.push(validated);
    }
    // #3624: `metadata` is the platform's (the Homeroom bot's questions),
    // passed beside the input rather than in it, so no request body sets it.
    let sendContent = content;
    let sendMetadata = metadata;
    if (typeof prepare === 'function') {
      const instead = await prepare(db);
      if (instead?.refuse) return null;
      if (instead && typeof instead.content === 'string') sendContent = instead.content;
      if (instead && 'metadata' in instead) sendMetadata = instead.metadata;
    }
    const inserted = await db.query(
      `INSERT INTO conversation_messages
         (conversation_id, sender_id, content, reply_to_id, idempotency_key, thread_root_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [conversationId, user.id, sendContent, replyId, key, threadRootId, JSON.stringify(sendMetadata || {})]
    );
    const messageId = inserted.rows[0].id;
    if (attachmentIds.length) {
      await db.query(
        `UPDATE conversation_message_attachments SET message_id = $1
          WHERE id = ANY($2::varchar[])`,
        [messageId, attachmentIds]
      );
    }
    for (let position = 0; position < objectRefs.length; position++) {
      const ref = objectRefs[position];
      await db.query(
        `INSERT INTO conversation_message_objects
           (message_id, position, object_type, app_id, object_ref, object_version)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [messageId, position, ref.objectType, ref.appId, ref.objectRef, ref.objectVersion]
      );
      if (ref.specShare) {
        await db.query(
          `INSERT INTO chat_session_spec_conversation_shares
             (session_id, version, conversation_id, shared_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [ref.specShare.sessionId, ref.specShare.version, conversationId, user.id]
        );
      }
    }
    // Posting to the main stream means the sender is at its end; posting in
    // a thread says nothing about the main stream, whose cursor stays put.
    if (!threadRootId) {
      await db.query(
        `UPDATE conversation_members SET last_read_message_id = $1
          WHERE conversation_id = $2 AND user_id = $3`,
        [messageId, conversationId, user.id]
      );
    }
    await db.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1`, [conversationId]);

    const members = await db.query(
      `SELECT cm.user_id, LOWER(u.username) AS username
         FROM conversation_members cm JOIN users u ON u.id = cm.user_id
        WHERE cm.conversation_id = $1 AND cm.status = 'member' AND cm.user_id <> $2`,
      [conversationId, user.id]
    );
    const replyAuthor = replyId ? await db.query(
      `SELECT sender_id FROM conversation_messages WHERE id = $1`, [replyId]
    ) : { rows: [] };
    const replyAuthorId = replyAuthor.rows[0]?.sender_id;
    // #2387: a thread reply rings the thread's participants — its root's
    // author and everyone who replied before — rather than the room. A block
    // in either direction drops the thread alert (insertNotification covers
    // the recipient's block; the sender's own is checked here).
    const threadParticipants = new Set();
    if (threadRoot) {
      // Earlier repliers from their live replies only, as app chat does:
      // deleting your reply is the one way to step out of a thread.
      const participants = await db.query(
        `SELECT sender_id FROM conversation_messages
          WHERE sender_id IS NOT NULL
            AND (id = $1 OR (thread_root_id = $1 AND id < $2 AND deleted_at IS NULL))`,
        [threadRoot.id, messageId]
      );
      const senderBlocks = await db.query(
        `SELECT blocked_user_id FROM user_blocks WHERE blocker_id = $1`, [user.id]
      );
      const blockedBySender = new Set(senderBlocks.rows.map((row) => row.blocked_user_id));
      for (const row of participants.rows) {
        if (!blockedBySender.has(row.sender_id)) threadParticipants.add(row.sender_id);
      }
    }
    if (typeof afterInsert === 'function') {
      await afterInsert(db, { messageId, membership, memberIds: members.rows.map((row) => row.user_id) });
    }
    const notifications = [];
    for (const member of members.rows) {
      if (!notify) break;
      const mentioned = mentionsUsername(sendContent, member.username);
      let kind = 'conversation_message';
      if (membership.kind === 'direct' && notificationKind) kind = notificationKind;
      else if (membership.kind === 'channel') {
        // A channel is everybody (#2783): anything but an @mention there
        // rings bells nobody asked for (#3188). An ordinary message, a reply
        // to yours and a thread you are in stay silent; a reply or thread
        // reply that @mentions you is a mention.
        if (!mentioned) continue;
        kind = 'conversation_mention';
      } else if (member.user_id === replyAuthorId) kind = 'conversation_reply';
      else if (mentioned) kind = 'conversation_mention';
      else if (threadRoot && membership.kind !== 'direct') {
        // In the chat with the Homeroom bot (the one direct chat with
        // threads) a message that rings is for the one other person in it,
        // in a thread or not: it rings as a message, as the main chat's do.
        // One row per person: a quote or an @mention above outranks this.
        if (!threadParticipants.has(member.user_id)) continue;
        kind = 'conversation_thread_reply';
      }
      notifications.push(await insertNotification(db, {
        userId: member.user_id, conversationId, messageId,
        sourceUserId: user.id, kind, detail: notificationDetail,
        appId: membership.kind === 'direct' ? notificationAppId : null,
      }));
    }
    return { messageId, memberIds: [user.id, ...members.rows.map((row) => row.user_id)], notifications, duplicate: false };
  });
  if (!result || result.error) return result;
  return { ...result, message: await getMessage(pool, user, conversationId, result.messageId) };
}

async function editMessage(pool, user, conversationId, messageId, rawContent) {
  const content = normalizeContent(rawContent);
  if (content == null) return null;
  const result = await transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const { rows } = await db.query(
      `UPDATE conversation_messages SET content = $1, edited_at = NOW()
        WHERE id = $2 AND conversation_id = $3 AND sender_id = $4
          AND deleted_at IS NULL AND moderation_hidden_at IS NULL
        RETURNING id`,
      [content, messageId, conversationId, user.id]
    );
    if (!rows.length) {
      // #2387: your own deleted message answers 409, not 404, so a stale
      // editor can say what happened instead of that the message vanished.
      const deleted = await db.query(
        `SELECT 1 FROM conversation_messages
          WHERE id = $1 AND conversation_id = $2 AND sender_id = $3
            AND deleted_at IS NOT NULL`,
        [messageId, conversationId, user.id]
      );
      return deleted.rows.length ? { error: 'message_deleted' } : null;
    }
    return { memberIds: await activeMemberIds(db, conversationId) };
  });
  if (!result || result.error) return result;
  return {
    message: await getMessage(pool, user, conversationId, messageId),
    memberIds: result.memberIds,
  };
}

// DELETE /api/conversations/:id/messages/:messageId (#2387). Your own
// message only, and idempotent: deleting it again answers with the same
// placeholder and changes nothing. In one transaction the row keeps its place
// and loses its words, and everything hanging off it goes — cards, reactions,
// every member's save of it, and every notification that points at it (which
// also drops any push still queued for them). Attachments go too, EXCEPT
// where the message has been reported: the moderation queue's evidence is
// the one thing a delete must not be able to destroy, and members can no
// longer reach those bytes (routes/conversations.js refuses an attachment of
// a deleted message). A spec version shared into the room by this message
// stops being shared unless another live message still carries it.
//
// Thread replies under a deleted root, and quotes of it, stay: they render
// the placeholder.
async function deleteMessage(pool, user, conversationId, messageId) {
  const result = await transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const { rows } = await db.query(
      `SELECT id, deleted_at, thread_root_id FROM conversation_messages
        WHERE id = $1 AND conversation_id = $2 AND sender_id = $3
        FOR UPDATE`,
      [messageId, conversationId, user.id]
    );
    if (!rows.length) return null;
    const threadRootId = rows[0].thread_root_id || null;
    if (rows[0].deleted_at) {
      return { changed: false, threadRootId, memberIds: [], notifiedUserIds: [] };
    }
    await db.query(
      `DELETE FROM chat_session_spec_conversation_shares spec_share
        USING conversation_message_objects shared_object
        WHERE shared_object.message_id = $1 AND shared_object.object_type = 'spec'
          AND spec_share.conversation_id = $2
          AND spec_share.session_id = shared_object.object_ref
          AND spec_share.version = shared_object.object_version
          AND NOT EXISTS (
            SELECT 1 FROM conversation_message_objects other_object
              JOIN conversation_messages carrier ON carrier.id = other_object.message_id
             WHERE carrier.conversation_id = $2 AND carrier.id <> $1
               AND carrier.deleted_at IS NULL AND other_object.object_type = 'spec'
               AND other_object.object_ref = shared_object.object_ref
               AND other_object.object_version = shared_object.object_version
          )`,
      [messageId, conversationId]
    );
    await db.query(`DELETE FROM conversation_message_objects WHERE message_id = $1`, [messageId]);
    await db.query(`DELETE FROM conversation_message_reactions WHERE message_id = $1`, [messageId]);
    await db.query(`DELETE FROM conversation_message_bookmarks WHERE message_id = $1`, [messageId]);
    await db.query(
      `DELETE FROM conversation_message_attachments a
        WHERE a.message_id = $1
          AND NOT EXISTS (SELECT 1 FROM conversation_message_reports r
                           WHERE r.message_id = a.message_id)`,
      [messageId]
    );
    const removed = await db.query(
      `DELETE FROM notifications WHERE conversation_message_id = $1 RETURNING user_id`,
      [messageId]
    );
    await db.query(
      `UPDATE conversation_messages
          SET deleted_at = NOW(), content = '', edited_at = NULL, metadata = '{}'::jsonb
        WHERE id = $1`,
      [messageId]
    );
    return {
      changed: true,
      threadRootId,
      memberIds: await activeMemberIds(db, conversationId),
      notifiedUserIds: [...new Set(removed.rows.map((row) => row.user_id))],
    };
  });
  if (!result) return null;
  return { ...result, message: await getMessage(pool, user, conversationId, messageId) };
}

// `want` names the state the reaction should end in (true: on, false: off)
// rather than flipping it, so a request sent again is harmless: the device
// keeps a reaction made offline and sends it when the connection is back,
// and an answer lost on the way means it may be sent twice
// (frontend/src/lib/action-outbox.ts). Without it, a tap flips it.
async function toggleReaction(pool, user, conversationId, messageId, rawEmoji, want = null) {
  const emoji = normalizeEmoji(rawEmoji);
  if (!emoji) return null;
  const result = await transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const message = await db.query(
      `SELECT id, sender_id, deleted_at FROM conversation_messages
        WHERE id = $1 AND conversation_id = $2
          AND NOT EXISTS (SELECT 1 FROM user_blocks b
                           WHERE b.blocker_id = $3 AND b.blocked_user_id = sender_id)
        FOR UPDATE`,
      [messageId, conversationId, user.id]
    );
    if (!message.rows.length) return null;
    if (message.rows[0].deleted_at) return { error: 'message_deleted' };
    let added = false;
    let removed = false;
    if (want === true) {
      const inserted = await db.query(
        `INSERT INTO conversation_message_reactions (message_id, user_id, emoji)
         VALUES ($1, $2, $3)
         ON CONFLICT (message_id, user_id, emoji) DO NOTHING`, [messageId, user.id, emoji]
      );
      added = inserted.rowCount > 0;
    } else {
      const deleted = await db.query(
        `DELETE FROM conversation_message_reactions
          WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
        [messageId, user.id, emoji]
      );
      removed = deleted.rowCount > 0;
      if (!removed && want !== false) {
        await db.query(
          `INSERT INTO conversation_message_reactions (message_id, user_id, emoji)
           VALUES ($1, $2, $3)`, [messageId, user.id, emoji]
        );
        added = true;
      }
    }
    const notifications = [];
    let clearedUserIds = [];
    if (added) {
      const authorId = message.rows[0].sender_id;
      // #3188: a channel rings only for an @mention, and a reaction is not one.
      if (authorId && authorId !== user.id && membership.kind !== 'channel') {
        notifications.push(await insertNotification(db, {
          userId: authorId, conversationId, messageId,
          sourceUserId: user.id, kind: 'conversation_reaction', detail: emoji,
        }));
      }
    } else if (removed) {
      // #3050: name whose bell lost a row, so the route can refresh it and
      // re-badge their iPhone — un-reacting must lower the icon too.
      const cleared = await db.query(
        `DELETE FROM notifications
          WHERE user_id = $1 AND conversation_id = $2 AND conversation_message_id = $3
            AND source_user_id = $4 AND kind = 'conversation_reaction' AND detail = $5
          RETURNING user_id`,
        [message.rows[0].sender_id, conversationId, messageId, user.id, emoji]
      );
      clearedUserIds = [...new Set(cleared.rows.map((row) => row.user_id))];
    }
    return { notifications, clearedUserIds, memberIds: await activeMemberIds(db, conversationId) };
  });
  if (!result || result.error) return result;
  const message = await getMessage(pool, user, conversationId, messageId);
  return { ...result, reactions: message?.reactions || [] };
}

async function markRead(pool, user, conversationId, messageId) {
  return transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const message = await db.query(
      `SELECT m.id, m.thread_root_id, ${ALSO_IN_CHAT} AS also_in_chat
         FROM conversation_messages m WHERE m.id = $1 AND m.conversation_id = $2`,
      [messageId, conversationId]
    );
    if (!message.rows.length) return null;
    const current = membership.last_read_message_id || 0;
    // 14 Nov 2026: in the chat with Homeroom bot a thread carries its own
    // unread. Reading a message of one of the person's threads there (its
    // first message or a reply) moves that thread's cursor to it, and
    // clears the thread's alerts up to it; the chat's count is the sum of
    // its threads' (serializeConversation).
    const privateRoot = message.rows[0].thread_root_id || message.rows[0].id;
    if (await require('./private-threads').markThreadRead(db, { userId: user.id, rootId: privateRoot, messageId })) {
      await db.query(
        `UPDATE notifications n SET read_at = NOW()
           FROM conversation_messages m
          WHERE n.user_id = $1 AND n.conversation_id = $2 AND n.read_at IS NULL
            AND m.id = n.conversation_message_id
            AND (m.thread_root_id = $3 OR m.id = $3) AND m.id <= $4`,
        [user.id, conversationId, privateRoot, messageId]
      );
      return {
        messageId: membership.last_read_message_id || null,
        threadRootId: privateRoot,
        memberIds: await activeMemberIds(db, conversationId),
      };
    }
    // A bot moment shown in the main chat is read where it is shown: it is
    // a main-stream position, as its unread count says (countUnread).
    const threadRootId = message.rows[0].also_in_chat ? null : message.rows[0].thread_root_id;
    if (threadRootId) {
      // #2387: reading a THREAD up to a reply clears that thread's alerts up
      // to it. The main-stream cursor is not a thread position — ids of the
      // two interleave — so moving it here would silently mark unread
      // transcript messages read.
      await db.query(
        `UPDATE notifications n SET read_at = NOW()
           FROM conversation_messages m
          WHERE n.user_id = $1 AND n.conversation_id = $2 AND n.read_at IS NULL
            AND m.id = n.conversation_message_id
            AND m.thread_root_id = $3 AND m.id <= $4`,
        [user.id, conversationId, threadRootId, messageId]
      );
      return {
        messageId: membership.last_read_message_id || null,
        threadRootId,
        memberIds: await activeMemberIds(db, conversationId),
      };
    }
    const cursor = Math.max(current, messageId);
    // #6426: this is a VISIT to the main stream. `last_visit_at` moves on
    // every read, even when the cursor is already at the same message, so
    // a return after hours away can be told from a glance.
    await db.query(
      `UPDATE conversation_members SET last_read_message_id = $1, last_visit_at = NOW()
        WHERE conversation_id = $2 AND user_id = $3`,
      [cursor, conversationId, user.id]
    );
    // Main-stream reading clears main-stream alerts. An alert about a thread
    // reply waits for that thread to be read (above), or for its own row.
    await db.query(
      `UPDATE notifications n SET read_at = NOW()
        WHERE n.user_id = $1 AND n.conversation_id = $2 AND n.read_at IS NULL
          AND (n.conversation_message_id IS NULL
               OR (n.conversation_message_id <= $3
                   AND NOT EXISTS (SELECT 1 FROM conversation_messages m
                                    WHERE m.id = n.conversation_message_id
                                      AND m.thread_root_id IS NOT NULL
                                      AND ${ALSO_IN_CHAT} IS NOT TRUE)))`,
      [user.id, conversationId, cursor]
    );
    return { messageId: cursor, threadRootId: null, memberIds: await activeMemberIds(db, conversationId) };
  });
}

// POST /api/conversations/:id/unread (#2387): "mark unread from here". The
// cursor moves BACK to the message before this one, so it and everything
// after it count again — and only back: marking an already-unread message
// never reads the ones before it. The cursor is a foreign key, so it lands on
// the nearest earlier row of this conversation (any row: the count reads the
// main stream only), or NULL when there is none. A thread reply has no place
// in the main stream's cursor and is refused like a missing message.
async function markUnread(pool, user, conversationId, messageId) {
  return transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const target = await visibleMessageRef(db, user, conversationId, messageId);
    if (!target) return null;
    // 14 Nov 2026: in the chat with Homeroom bot, a thread of theirs is
    // marked unread from one of its messages: its own cursor moves back.
    const threads = require('./private-threads');
    const privateRoot = target.thread_root_id || target.id;
    if (await threads.markThreadUnread(db, { userId: user.id, rootId: privateRoot, messageId })) {
      return {
        messageId: membership.last_read_message_id || null,
        threadRootId: privateRoot,
        unreadCount: await threads.unreadInChat(db, { userId: user.id, conversationId }),
      };
    }
    if (target.thread_root_id) return null;
    const previous = await db.query(
      `SELECT MAX(id) AS id FROM conversation_messages
        WHERE conversation_id = $1 AND id < $2`,
      [conversationId, messageId]
    );
    const earlier = previous.rows[0]?.id || null;
    const current = membership.last_read_message_id || null;
    // Only ever backwards. A NULL cursor already reads as all-unread.
    const next = current == null || earlier == null ? null : Math.min(current, earlier);
    if (next !== current) {
      await db.query(
        `UPDATE conversation_members SET last_read_message_id = $1
          WHERE conversation_id = $2 AND user_id = $3`,
        [next, conversationId, user.id]
      );
    }
    return {
      messageId: next,
      unreadCount: await countUnread(db, conversationId, user.id, next),
    };
  });
}

async function reportMessage(pool, user, conversationId, messageId, rawReason, rawDetail) {
  const reasons = new Set(['harassment', 'spam', 'threats', 'hate', 'sexual_content', 'other']);
  const reason = reasons.has(rawReason) ? rawReason : null;
  const detail = typeof rawDetail === 'string' ? rawDetail.trim().slice(0, 500) : null;
  if (!reason) return null;
  return transaction(pool, async (db) => {
    const membership = await lockInteractionMembership(db, conversationId, user.id);
    if (!membership) return null;
    const message = await db.query(
      `SELECT m.id, m.sender_id, m.content, m.created_at, m.edited_at, m.deleted_at,
              COALESCE(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'userId', r.user_id))
                FILTER (WHERE r.id IS NOT NULL), '[]'::jsonb) AS reactions
         FROM conversation_messages m
         LEFT JOIN conversation_message_reactions r ON r.message_id = m.id
        WHERE m.id = $1 AND m.conversation_id = $2
        GROUP BY m.id`,
      [messageId, conversationId]
    );
    if (!message.rows.length || message.rows[0].sender_id === user.id) return null;
    // #2387: a deleted message has nothing left to report.
    if (message.rows[0].deleted_at) return { error: 'message_deleted' };
    const row = message.rows[0];
    const [objectResult, attachmentResult] = await Promise.all([
      db.query(
        `SELECT position, object_type, app_id, object_ref, object_version
           FROM conversation_message_objects
          WHERE message_id = $1 ORDER BY position, id`,
        [messageId]
      ),
      db.query(
        `SELECT id, kind, filename, content_type, size_bytes
           FROM conversation_message_attachments
          WHERE message_id = $1 ORDER BY created_at, id`,
        [messageId]
      ),
    ]);
    await db.query(
      `INSERT INTO conversation_message_reports
         (conversation_id, message_id, reporter_user_id, reported_user_id,
          reason, detail, content_snapshot, evidence_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (message_id, reporter_user_id) WHERE status = 'pending'
       DO NOTHING`,
      [conversationId, messageId, user.id, row.sender_id, reason, detail,
       row.content, JSON.stringify({
         createdAt: row.created_at,
         editedAt: row.edited_at,
         reactions: row.reactions,
         objects: objectResult.rows.map((object) => ({
           position: object.position,
           type: object.object_type,
           appId: object.app_id,
           ref: object.object_ref,
           version: object.object_version,
         })),
         attachments: attachmentResult.rows.map((attachment) => ({
           id: attachment.id,
           kind: attachment.kind,
           filename: attachment.filename,
           contentType: attachment.content_type,
           sizeBytes: attachment.size_bytes,
         })),
       })]
    );
    return { ok: true };
  });
}

async function setBlock(pool, userId, targetId, blocked) {
  if (!targetId || targetId === userId) return false;
  return transaction(pool, async (db) => {
    await lockPair(db, userId, targetId);
    const target = await db.query('SELECT id FROM users WHERE id = $1 FOR SHARE', [targetId]);
    if (!target.rows.length) return false;
    const affected = await db.query(
      `SELECT DISTINCT conversation_id FROM (
         SELECT p.conversation_id
           FROM conversation_direct_pairs p
          WHERE p.user_low_id = LEAST($1::int, $2::int)
            AND p.user_high_id = GREATEST($1::int, $2::int)
         UNION ALL
         SELECT cm.conversation_id
           FROM conversation_members cm
          WHERE cm.status = 'invited'
            AND ((cm.user_id = $1::int AND cm.invited_by = $2::int)
              OR (cm.user_id = $2::int AND cm.invited_by = $1::int))
       ) affected_pair`,
      [userId, targetId]
    );
    const outcome = {
      ok: true,
      conversationIds: affected.rows.map((row) => row.conversation_id),
      memberIds: [userId, targetId],
    };
    const shared = await db.query(
      `SELECT mine.conversation_id
         FROM conversation_members mine
         JOIN conversation_members peer
           ON peer.conversation_id = mine.conversation_id AND peer.user_id = $2
         JOIN conversations c ON c.id = mine.conversation_id
        WHERE mine.user_id = $1 AND mine.status = 'member'
          AND peer.status = 'member' AND c.status = 'active'
          AND c.kind IN ('group', 'channel')`,
      [userId, targetId]
    );
    outcome.privateRefreshConversationIds = shared.rows.map((row) => row.conversation_id);
    const audience = await db.query(
      `SELECT cm.conversation_id,
              ARRAY_AGG(DISTINCT cm.user_id ORDER BY cm.user_id) AS user_ids
         FROM conversation_members cm
        WHERE cm.conversation_id = ANY($1::int[])
          AND (cm.status IN ('member', 'invited') OR cm.user_id = ANY($2::int[]))
        GROUP BY cm.conversation_id`,
      [outcome.conversationIds, outcome.memberIds]
    );
    outcome.conversationAudiences = audience.rows.map((row) => ({
      conversationId: row.conversation_id,
      memberIds: row.user_ids,
    }));
    if (!blocked) {
      await db.query(
        `DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_user_id = $2`,
        [userId, targetId]
      );
      return outcome;
    }
    await db.query(
      `INSERT INTO user_blocks (blocker_id, blocked_user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`, [userId, targetId]
    );
    // #2386: a block ends any friendship or friend request between the pair,
    // under the pair lock taken above (services/friends.js).
    await require('./friends').removePairOnBlock(db, userId, targetId);

    // A block is a consent decision for every still-pending invitation
    // between the pair (direct or group). Accepted shared groups remain
    // untouched. Deleting the invite notification also cascades its queued
    // mobile-push outbox rows immediately.
    await db.query(
      `UPDATE conversation_members
          SET status = 'declined', responded_at = NOW()
        WHERE status = 'invited'
          AND ((user_id = $1 AND invited_by = $2)
            OR (user_id = $2 AND invited_by = $1))`,
      [userId, targetId]
    );
    // A pending direct request becomes terminal when either participant
    // blocks the other. This runs after the invitation status transition so
    // the predicate observes it. The original recipient may later reopen the
    // retained pair explicitly; the original requester may not retry it.
    await db.query(
      `UPDATE conversations c
          SET status = 'archived', updated_at = NOW()
         FROM conversation_direct_pairs p
        WHERE p.conversation_id = c.id
          AND p.user_low_id = LEAST($1::int, $2::int)
          AND p.user_high_id = GREATEST($1::int, $2::int)
          AND EXISTS (
            SELECT 1 FROM conversation_members cm
             WHERE cm.conversation_id = c.id
               AND cm.status = 'declined'
               AND ((cm.user_id = $1::int AND cm.invited_by = $2::int)
                 OR (cm.user_id = $2::int AND cm.invited_by = $1::int))
          )`,
      [userId, targetId]
    );
    await db.query(
      `DELETE FROM notifications n
        USING conversation_members cm
        WHERE n.conversation_id = cm.conversation_id
          AND n.user_id = cm.user_id
          AND n.kind = 'conversation_invite'
          AND cm.status = 'declined'
          AND ((cm.user_id = $1 AND cm.invited_by = $2)
            OR (cm.user_id = $2 AND cm.invited_by = $1))`,
      [userId, targetId]
    );
    // Existing direct conversations become completely inaccessible in either
    // direction while blocked. Remove their notification rows now so unread
    // badges/snippets and already-queued push deliveries disappear at commit;
    // messages themselves remain retained and reappear only after unblock.
    await db.query(
      `DELETE FROM notifications n
        USING conversation_direct_pairs p
        WHERE n.conversation_id = p.conversation_id
          AND p.user_low_id = LEAST($1::int, $2::int)
          AND p.user_high_id = GREATEST($1::int, $2::int)`,
      [userId, targetId]
    );
    // A shared group or channel stays available, but anything this person
    // sent stops appearing in the blocker's bell and queued mobile push.
    await db.query(
      `DELETE FROM notifications
        WHERE user_id = $1 AND source_user_id = $2
          AND (kind IN ('conversation_invite', 'conversation_message',
                        'conversation_mention', 'conversation_reply', 'conversation_reaction',
                        'conversation_thread_reply',
                        'build_ready', 'build_needs_you', 'build_stopped', 'build_live')
               OR chat_message_id IS NOT NULL)`,
      [userId, targetId]
    );
    return outcome;
  });
}

async function listBlocks(pool, userId) {
  const { rows } = await pool.query(
    `SELECT b.blocked_user_id AS id, u.username, ua.id AS avatar_id, b.created_at
       FROM user_blocks b JOIN users u ON u.id = b.blocked_user_id
       LEFT JOIN user_avatars ua ON ua.user_id = u.id
      WHERE b.blocker_id = $1 ORDER BY LOWER(u.username)`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id, username: row.username,
    avatarUrl: avatarUrlFor(row.avatar_id, row.id),
    createdAt: row.created_at,
  }));
}

module.exports = {
  MAX_ID,
  MAX_MESSAGE_LENGTH,
  MAX_GROUP_MEMBERS,
  GENERIC_NOT_FOUND,
  strictId,
  strictIds,
  normalizeTitle,
  normalizeContent,
  normalizeIdempotencyKey,
  normalizeEmoji,
  normalizeAttachmentIds,
  transaction,
  normalizePair,
  lockPair,
  lockPairsFor,
  blockedEitherWay,
  loadMembership,
  loadDirectPeer,
  canDirectInteract,
  canReadConversation,
  lockInteractionMembership,
  withLockedAudience,
  activeMemberIds,
  getConversation,
  listConversations,
  listMessages,
  listThread,
  threadSummaries,
  getMessage,
  createDirect,
  createGroup,
  createAdmittedGroup,
  ensureAdmittedDirect,
  findAdmittedDirect,
  openAdmittedDirect,
  setMessageMetadata,
  publicMetadata,
  isHomeroomBotDirect,
  threadsAllowed,
  isBotNewsRow,
  BOT_CONVERSATION_KINDS,
  isRequestNewsMeta,
  REQUEST_NEWS_KINDS,
  ALSO_IN_CHAT,
  REQUEST_NEWS,
  MOVED_CHAT,
  PLUS_THREAD_OPENER,
  PLUS_THREAD_REPLY,
  BOT_METADATA_KEY,
  updateTitle,
  respond,
  addMembers,
  leave,
  removeMember,
  mentionCandidates,
  mentionPrefixQuery,
  escapeMentionLike,
  MENTION_CANDIDATES_MAX,
  mentionsUsername,
  ensureChannelMemberships,
  sendMessage,
  editMessage,
  deleteMessage,
  toggleReaction,
  markRead,
  markUnread,
  reportMessage,
  setBlock,
  listBlocks,
};
