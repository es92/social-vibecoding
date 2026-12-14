'use strict';

// Specs posted on a request by a person (the connector's post_spec).
//
// Until this, only Homeroom's own agents wrote specs. Somebody working
// through the MCP connector could plan a request in their own chat but had nowhere to put
// the plan where the group reviews it, so the before/after screens of an HTML
// spec (#3699) never reached the request it was for.
//
// A spec belongs to a session in every reader the platform has: the spec
// card opens GET /api/sessions/:id/specs/:version, the change page reads
// chat_sessions.spec_md and spec_html, and the build prompt reads the same. So a posted spec lives on a PLANNING RECORD: a session owned by its
// author, linked to the request, with no branch and status 'paused'. Paused
// is the state that holds no worker container and counts against neither
// session cap (schema.sql, chat_sessions.status), which is what keeps
// planning several requests from using up anybody's slots. Resuming it in
// the browser makes it an ordinary dev session that starts from the spec.
// Like any paused session linked to a request, it shows its author on the
// request as at work on it for a week after the last post: posting a plan
// is taking the request on.
//
// Each post is one numbered version on the author's record for that request,
// so a review round is version 2 rather than a second record. The version is
// shared with the group at once (a spec posted for review is a spec to be
// read), the spec card goes in the request's own thread exactly as the
// Homeroom bot posts its spec there, and a comment on the request links to
// it (#6020: a link, not a second copy of the plan, unless the card failed).
//
// Lengths are checked, never fixed: an HTML document over the viewer's cap
// is refused with the numbers rather than stored as its projection alone.

const crypto = require('crypto');
const log = require('./logger');
const specHtml = require('./spec-html');

const SPEC_SOURCE = 'request_spec';

// A posted plan's record: a session with the spec source and no branch.
// No agent runs in it; once a build gives it a branch it is real work.
// One definition of "is a plan record", so every list that reads sessions
// can share it (#6410).
function planRecordSql(alias = 'cs') {
  const p = alias ? `${alias}.` : '';
  return `(${p}source IS NOT DISTINCT FROM '${SPEC_SOURCE}' AND ${p}branch_name IS NULL)`;
}

// A markdown spec has no viewer cap of its own; this keeps it within what
// a GitHub comment could carry whole.
const MAX_SPEC_MARKDOWN_CHARS = 60000;
const MAX_SPEC_HTML_CHARS = specHtml.MAX_SPEC_HTML_CHARS;
// The comment carries the plan only when its line in the thread failed
// (specCommentText); a plan longer than this is clipped there, and says so.
const MAX_COMMENT_SPEC_CHARS = 60000;
const MAX_LISTED_SPECS = 50;

class SpecError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** The first `# Title` line of a markdown spec, or null. */
function specTitle(markdown) {
  for (const line of String(markdown || '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    return t.startsWith('# ') ? t.slice(2).trim().slice(0, 200) || null : null;
  }
  return null;
}

/** The card's preview: the body after the title, as the share route cuts it. */
function specSnippet(markdown, title) {
  const lines = String(markdown || '').split('\n');
  let start = 0;
  if (title) {
    while (start < lines.length && !lines[start].trim()) start += 1;
    if (start < lines.length && lines[start].trim().startsWith('# ')) start += 1;
  }
  while (start < lines.length && !lines[start].trim()) start += 1;
  return lines.slice(start).join('\n').slice(0, 280);
}

/**
 * Pure. What a posted spec stores: { ok, markdown, html, format } or
 * { ok: false, status, code, message, ... }. An HTML spec is an
 * <article data-spec> document (spec-html.js); anything else is markdown.
 */
function prepareSpec(text) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) return { ok: false, status: 400, code: 'invalid_request', message: 'spec is required.' };
  const doc = specHtml.extractHtmlSpec(raw);
  if (doc !== null) {
    if (doc.length > MAX_SPEC_HTML_CHARS) {
      return {
        ok: false, status: 400, code: 'spec_too_long',
        message: `The HTML plan is ${doc.length} characters, over the ${MAX_SPEC_HTML_CHARS}-character limit `
          + 'the plan viewer takes. Nothing was posted. Draw fewer or smaller screens, then post it again.',
        limitChars: MAX_SPEC_HTML_CHARS, actualChars: doc.length,
      };
    }
    const { markdown, html } = specHtml.normalizeSpecOutput(doc);
    if (!String(markdown || '').trim()) {
      return { ok: false, status: 400, code: 'invalid_request', message: 'The HTML plan has no readable text.' };
    }
    return { ok: true, markdown: markdown.trim(), html, format: 'html' };
  }
  if (raw.length > MAX_SPEC_MARKDOWN_CHARS) {
    return {
      ok: false, status: 400, code: 'spec_too_long',
      message: `The plan is ${raw.length} characters, over the ${MAX_SPEC_MARKDOWN_CHARS}-character limit. `
        + 'Nothing was posted. Shorten it, then post it again.',
      limitChars: MAX_SPEC_MARKDOWN_CHARS, actualChars: raw.length,
    };
  }
  return { ok: true, markdown: raw, html: null, format: 'markdown' };
}

/** The spec card for the request's thread: the same card the bot posts. */
function specCard({ sessionId, version, markdown, user }) {
  const title = specTitle(markdown);
  return {
    content: `📋 ${user.username || 'Someone'} posted a plan for this request`
      + `${title ? `: "${title}"` : ''} (version ${version}).`,
    msgType: 'spec_share',
    metadata: {
      specShare: {
        sessionId: Number(sessionId),
        version: Number(version),
        builtAt: null,
        commitSha: null,
        prNumber: null,
        title,
        snippet: specSnippet(markdown, title),
        totalChars: String(markdown || '').length,
        sharedBy: { id: Number(user.id), username: user.username },
      },
    },
  };
}

/**
 * The comment on the request: who posted which version, and where to read it.
 * #6020: it used to carry the whole plan under a `<details>` fold every time,
 * which the request page drew again under the plan's own line in the thread.
 * When that line went out (`announced`), the comment is one line and a link
 * to the request, where the line and its card open the plan. When it did
 * not, nothing on the page opens this version, so the comment carries the
 * plan under its fold, and the page draws it as the plan's card
 * (AppView._botSpecOf). The address is a markdown link, so no sentence
 * punctuation runs on into it.
 */
function specCommentText({ username, version, markdown, webPath, announced = true }) {
  const title = specTitle(markdown);
  const lead = `**${username || 'Someone'}** posted a plan for this request (version ${version})`
    + `${title ? `: "${title}"` : ''}.`;
  if (announced) {
    return webPath ? `${lead} [Read the plan on Homeroom](${webPath})` : `${lead} It is in the plan card on Homeroom.`;
  }
  const text = String(markdown || '');
  const clipped = text.length > MAX_COMMENT_SPEC_CHARS;
  return [
    lead,
    '',
    '<details><summary>The plan</summary>',
    '',
    clipped ? text.slice(0, MAX_COMMENT_SPEC_CHARS) : text,
    ...(clipped ? ['', `[The first ${MAX_COMMENT_SPEC_CHARS} of ${text.length} characters.]`] : []),
    '',
    '</details>',
  ].join('\n');
}

/**
 * Pure (artifacts, stage 0): the design a plan was made from, as it is
 * stored on the plan's version: { threadId, version }, both positive
 * integers, or null when either is missing or wrong.
 *
 * 20 Nov 2026 (live-draft review, K): and `artifactId`, which of the
 * thread's artifacts, only for a later one: none means the first, as on
 * every plan from before.
 */
function designSource(design) {
  const threadId = Number(design?.threadId);
  const version = Number(design?.version);
  if (!Number.isSafeInteger(threadId) || threadId <= 0) return null;
  if (!Number.isSafeInteger(version) || version <= 0 || version > 2147483647) return null;
  const artifactId = Number(design?.artifactId);
  const later = Number.isSafeInteger(artifactId) && artifactId > 1 && artifactId <= 2147483647;
  return { threadId, version, ...(later ? { artifactId } : {}) };
}

/**
 * Post a spec on a request. `app` carries id, slug, self_hosted and the
 * owner/repo already parsed; the caller has checked membership, access and
 * that the request is open. Resolves { sessionId, version, createdRecord,
 * format, title, markdownChars, htmlChars, commentPosted }.
 */
async function postRequestSpec(pool, { app, repo, issueNumber, issueTitle = null, user, text, webPath = null, design = null, firstDesign = false }, deps = {}) {
  const ws = deps.ws || require('./ws');
  const github = deps.github || require('./github');
  const prepared = prepareSpec(text);
  if (!prepared.ok) {
    const { status, code, message, ...extra } = prepared;
    throw new SpecError(status, code, message, extra);
  }
  // The first design is posted just before the first issue number is
  // recorded. Every other post must match the exact assigned issue.
  const creation = require('../framework2-creation/eligibility');
  const context = design
    ? await creation.resolveStored(pool, app.id, issueNumber, firstDesign)
    : await creation.resolve(pool, app, issueNumber);
  if (context?.version === creation.VERSION) {
    const contract = require('../framework2-creation/spec-contract');
    const composed = contract.sharedSpec('saved', { ok: true, specMd: prepared.markdown, specHtml: prepared.html });
    if (!composed.ok || (!composed.specHtml && composed.specMd.length > MAX_SPEC_MARKDOWN_CHARS)) {
      throw new SpecError(422, contract.SHAPE_ERROR, 'Homeroom couldn’t add the sharing notice. Check the plan format and try again.');
    }
    if (composed.advisory) log.info('request-specs', 'Shared access review advisory', { appId: app.id, issueNumber, advisory: composed.advisory });
    prepared.markdown = composed.specMd;
    prepared.html = composed.specHtml || null;
  }
  const html = prepared.html
    ? specHtml.stampSpecStyles(prepared.html, specHtml.specStylesFor(app))
    : null;

  const client = await pool.connect();
  let sessionId;
  let version;
  let createdRecord = false;
  try {
    await client.query('BEGIN');
    // One planning record per author per request, even under two posts at
    // once: the lock serialises the find-or-create for this triple only.
    const lockKey = crypto.createHash('sha256')
      .update(`request-spec:${app.id}:${issueNumber}:${user.id}`).digest().readInt32BE(0);
    await client.query('SELECT pg_advisory_xact_lock($1)', [lockKey]);
    const { rows: existing } = await client.query(
      `SELECT id FROM chat_sessions
        WHERE app_id = $1 AND user_id = $2 AND source = $3
          AND created_from_issue_number = $4 AND status <> 'archived'
        ORDER BY id DESC LIMIT 1`,
      [app.id, user.id, SPEC_SOURCE, issueNumber]
    );
    if (existing.length) {
      sessionId = existing[0].id;
    } else {
      const title = String(issueTitle || '').trim();
      const { rows } = await client.query(
        `INSERT INTO chat_sessions
           (app_id, user_id, branch_name, status, source, created_from_issue_number,
            linked_issues, issue_link_seeded, session_title, is_headless)
         VALUES ($1, $2, NULL, 'paused', $3, $4, ARRAY[$4::int], TRUE, $5, FALSE)
         RETURNING id`,
        [app.id, user.id, SPEC_SOURCE, issueNumber,
          `Plan for #${issueNumber}${title ? ` ${title}` : ''}`.slice(0, 200)]
      );
      sessionId = rows[0].id;
      createdRecord = true;
    }
    // last_activity_at records the revision, the way a paused session's turn
    // does. It is NOT "at work on the request": in-progress readers
    // (routes/issues.js, issue-progress.js) leave a planning record with no
    // branch out (#6385).
    await client.query(
      'UPDATE chat_sessions SET spec_md = $2, spec_html = $3, last_activity_at = NOW() WHERE id = $1',
      [sessionId, prepared.markdown, html]
    );
    // Artifacts, stage 0: a plan made from a design names it (the design's
    // thread and the version shown as its after side), so nothing reads it
    // back out of the plan's words. Null for every other plan. K (20 Nov
    // 2026): and a later artifact of its thread by number (null: the first).
    const source = designSource(design);
    const { rows: versionRows } = await client.query(
      `INSERT INTO chat_session_specs (session_id, version, content, content_html, shared_to_group_at, design_thread_id, design_version,
                                       design_artifact_id)
       VALUES ($1, COALESCE((SELECT MAX(version) FROM chat_session_specs WHERE session_id = $1), 0) + 1, $2, $3, NOW(), $4, $5, $6)
       RETURNING version`,
      [sessionId, prepared.markdown, html, source ? source.threadId : null, source ? source.version : null,
        source?.artifactId || null]
    );
    version = versionRows[0].version;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  // The plan's own pictures: screenshots its author uploaded (prepare_upload,
  // kind "screenshot") that its text shows. An upload no request links is
  // swept after 24 hours, so they are stamped with this request the way a
  // request's own screenshots are. Only the author's, and only ones not yet
  // linked; best effort, like the request route's own stamping.
  if (html && repo) {
    const ids = specHtml.planImageIds(html);
    if (ids.length) {
      try {
        await pool.query(
          `UPDATE issue_screenshots
              SET issue_owner = $2, issue_repo = $3, issue_number = $4
            WHERE id = ANY($1::varchar[]) AND user_id = $5 AND issue_number IS NULL`,
          [ids, repo.owner, repo.repo, Number(issueNumber), user.id]
        );
      } catch (err) {
        log.warn('request-specs', 'Plan screenshots not linked', { appId: app.id, issueNumber, err: err.message });
      }
    }
  }

  // The card and the GitHub copy are announcements of a spec that is already
  // stored and readable, so neither can take the post back with it.
  const card = specCard({ sessionId, version, markdown: prepared.markdown, user });
  let announced = false;
  try {
    announced = !!await ws.sendBotMessage(pool, app.id, {
      user, content: card.content, metadata: card.metadata,
      thread: { type: 'issue', ref: Number(issueNumber) }, msgType: card.msgType,
    });
  } catch (err) {
    log.warn('request-specs', 'Spec card not posted', { appId: app.id, issueNumber, sessionId, err: err.message });
  }
  let commentPosted = false;
  if (repo && github.isEnabled && github.isEnabled()) {
    try {
      await github.createIssueComment(repo.owner, repo.repo, Number(issueNumber), specCommentText({
        username: user.username, version, markdown: prepared.markdown, webPath, announced,
      }));
      commentPosted = true;
    } catch (err) {
      log.warn('request-specs', 'Spec comment not posted', { appId: app.id, issueNumber, err: err.message });
    }
  }

  log.info('request-specs', 'Spec posted on request', {
    appId: app.id, issueNumber, sessionId, version, format: prepared.format, by: user.username,
  });
  // 1 Nov 2026: a plan on the request is what Homeroom bot waits for while
  // its requester works on it in a private thread (private-threads.js):
  // posted, the bot may build it.
  try {
    await (deps.privateThreads || require('./private-threads')).liftHold(pool, { appId: app.id, issueNumber, by: 'plan' });
  } catch (err) {
    log.warn('request-specs', 'Could not lift the bot\'s wait for a plan', { appId: app.id, issueNumber, err: err.message });
  }
  // #6406: a newer version must reach the bot while it builds, or after the
  // change is up, not only when somebody asks. The post never fails on it.
  try {
    await (deps.planUpdates || require('./homeroom-bot-plan-updates')).noticeNewerPlan(pool, {
      app, issueNumber, posted: { sessionId, version, user },
    }, deps);
  } catch (err) {
    log.warn('request-specs', 'Could not tell the bot about a newer plan', {
      appId: app.id, issueNumber, sessionId, version, err: err.message,
    });
  }
  return {
    sessionId: Number(sessionId),
    version: Number(version),
    createdRecord,
    format: prepared.format,
    title: specTitle(prepared.markdown),
    markdownChars: prepared.markdown.length,
    htmlChars: html ? html.length : 0,
    commentPosted,
  };
}

/**
 * Whether request `issueNumber` of `app` (with its repo_url) is open now,
 * the positive confirmation a post needs: a degraded read changes nothing.
 * Resolves { ok, repo, issue } or a refusal { ok: false, status, error }.
 * 1 Nov 2026: the post route's own check, shared with a design posted as a
 * plan from a private thread (design-threads.js postDesignPlan). A request
 * past the board's list (requests.js LIST_MAX) is read on its own.
 */
async function openRequest(app, issueNumber, deps = {}) {
  const github = deps.github || require('./github');
  const repo = require('./repo-ref').ownerRepo(app?.repo_url);
  if (!github.isEnabled() || !repo) {
    return { ok: false, status: 422, error: 'Cannot verify the request right now: GitHub is unavailable for this app.' };
  }
  const open = await github.fetchPublicIssues(repo.owner, repo.repo);
  if (open.note) {
    return { ok: false, status: 422, error: "Couldn't confirm this request is open right now. Try again in a moment." };
  }
  let issue = (open.issues || []).find((i) => i.number === issueNumber) || null;
  if (!issue && open.truncatedList && typeof github.fetchPublicIssue === 'function') {
    const one = await github.fetchPublicIssue(repo.owner, repo.repo, issueNumber);
    issue = one?.issue && (!one.issue.state || one.issue.state === 'open') ? one.issue : null;
  }
  if (!issue) return { ok: false, status: 404, error: `Request #${issueNumber} isn't open on this app.` };
  return { ok: true, repo, issue };
}

// 1 Nov 2026 (threads, one loop: C2.3): what a person's plan needs before
// Homeroom bot builds from it without writing its own: at least one screen
// in its HTML, and this much of its words.
const MIN_PERSON_PLAN_CHARS = 160;

/**
 * The plan a person posted on request `issueNumber` of `appId` that the
 * bot would build from: the newest version shared with the group on any
 * person's planning record for it (SPEC_SOURCE), as { sessionId, version,
 * markdown, html, author, authorId, screens, enough }, or null. `enough`
 * when it has a screen and is reasonably long (MIN_PERSON_PLAN_CHARS).
 */
async function personPlanOf(pool, { appId, issueNumber }) {
  const n = Number(issueNumber);
  if (!appId || !Number.isSafeInteger(n) || n <= 0) return null;
  const { rows: [row] } = await pool.query(
    `SELECT s.session_id, s.version, s.content, s.content_html, s.design_thread_id, s.design_version, s.design_artifact_id,
            cs.user_id, u.username
       FROM chat_session_specs s
       JOIN chat_sessions cs ON cs.id = s.session_id
       LEFT JOIN users u ON u.id = cs.user_id
      WHERE cs.app_id = $1 AND cs.source = $3 AND cs.status <> 'archived'
        AND (cs.created_from_issue_number = $2 OR $2 = ANY(cs.linked_issues))
        AND s.shared_to_group_at IS NOT NULL
      ORDER BY s.shared_to_group_at DESC, s.id DESC
      LIMIT 1`,
    [Number(appId), n, SPEC_SOURCE]
  );
  if (!row) return null;
  const markdown = String(row.content || '');
  const html = row.content_html || null;
  const screens = html ? specHtml.screenStats(html).length : 0;
  return {
    sessionId: Number(row.session_id),
    version: Number(row.version),
    markdown,
    html,
    author: row.username || null,
    authorId: row.user_id == null ? null : Number(row.user_id),
    screens,
    enough: screens > 0 && markdown.trim().length >= MIN_PERSON_PLAN_CHARS,
    // Artifacts, stage 0: the design this plan was made from, as stored.
    design: designSource({ threadId: row.design_thread_id, version: row.design_version, artifactId: row.design_artifact_id }),
  };
}

/**
 * The specs on a request that this viewer may read, newest first: every
 * session linked to it (a person's posted spec, the Homeroom bot's, a dev
 * chat's), versions shared with the group plus the viewer's own. Metadata
 * only; the text is GET /api/sessions/:id/specs/:version.
 */
async function listRequestSpecs(pool, { appId, issueNumber, viewerId }) {
  const { rows } = await pool.query(
    `SELECT s.session_id, s.version, s.created_at, s.shared_to_group_at,
            (s.content_html IS NOT NULL) AS is_html,
            LENGTH(s.content) AS markdown_chars, COALESCE(LENGTH(s.content_html), 0) AS html_chars,
            LEFT(s.content, 400) AS head,
            cs.user_id, cs.source, cs.status, u.username
       FROM chat_session_specs s
       JOIN chat_sessions cs ON cs.id = s.session_id
       LEFT JOIN users u ON u.id = cs.user_id
      WHERE cs.app_id = $1
        AND (cs.created_from_issue_number = $2 OR $2 = ANY(cs.linked_issues))
        AND (s.shared_to_group_at IS NOT NULL OR cs.user_id = $3)
      ORDER BY s.created_at DESC, s.version DESC
      LIMIT $4`,
    [appId, issueNumber, viewerId, MAX_LISTED_SPECS]
  );
  return rows.map((r) => ({
    sessionId: Number(r.session_id),
    version: Number(r.version),
    author: r.username || null,
    authorId: r.user_id == null ? null : Number(r.user_id),
    kind: r.source === SPEC_SOURCE ? 'posted' : 'session',
    format: r.is_html ? 'html' : 'markdown',
    title: specTitle(r.head),
    markdownChars: Number(r.markdown_chars) || 0,
    htmlChars: Number(r.html_chars) || 0,
    shared: !!r.shared_to_group_at,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  }));
}

module.exports = {
  SPEC_SOURCE,
  planRecordSql,
  MAX_SPEC_MARKDOWN_CHARS,
  MAX_SPEC_HTML_CHARS,
  MAX_COMMENT_SPEC_CHARS,
  MAX_LISTED_SPECS,
  SpecError,
  specTitle,
  specSnippet,
  prepareSpec,
  specCard,
  specCommentText,
  postRequestSpec,
  listRequestSpecs,
  openRequest,
  MIN_PERSON_PLAN_CHARS,
  personPlanOf,
  designSource,
};
