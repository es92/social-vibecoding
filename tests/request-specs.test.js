'use strict';

// Specs posted on a request (services/request-specs.js, routes/request-specs.js).
//
// What these pin:
//   1. a spec is checked before anything is stored, and an oversized one is
//      refused with the numbers rather than kept as its projection alone;
//   2. a post lives on ONE planning record per author per request: a paused,
//      branchless session linked to the request, so it uses no container and
//      counts against no session cap, and a repost is its next version;
//   3. every version is shared with the group on the way in, and announced
//      with the bot's own spec card in the request's thread and a markdown
//      copy on the GitHub issue, neither of which can take the post back;
//   4. the list reads every session linked to the request, shared versions
//      and the viewer's own only;
//   5. the route asks for membership, collaborator access and an open
//      request, and refuses a bad spec before reading GitHub.
//
// Run with: node --test tests/request-specs.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const specs = require('../src/services/request-specs');
const specHtml = require('../src/services/spec-html');

const HTML = [
  '<article data-spec>',
  '  <h1>Spinner on the being-made screen</h1>',
  '  <p>Show progress apart from the thumbnail.</p>',
  '  <section data-spec-tab="user">',
  '    <figure data-screens><ol data-changes><li data-change="1">A spinner replaces Step N of 7</li></ol>',
  '      <template data-screen data-size="phone"><div data-side="before">Step 1 of 7</div><div data-side="after" data-change="1">Spinning up your app</div></template>',
  '    </figure>',
  '    <h3>Questions</h3><p>None.</p>',
  '  </section>',
  '  <section data-spec-tab="tech"><table><tr><th>File</th></tr><tr><td>made.tsx</td></tr></table></section>',
  '</article>',
].join('\n');

const MARKDOWN = '# Pre-fill the make screen\n\n## User-facing changes\n\nIt says what you told us.\n\n## Technical implementation\n\nRead the waitlist answer.';

// ── 1. Checked before anything is stored ───────────────────────────────

test('prepareSpec takes an HTML document or markdown, and refuses nothing silently', () => {
  const html = specs.prepareSpec(HTML);
  assert.equal(html.ok, true);
  assert.equal(html.format, 'html');
  assert.ok(html.html.startsWith('<article data-spec>'));
  assert.match(html.markdown, /^# Spinner on the being-made screen/, 'the markdown copy leads with the title');

  const fenced = specs.prepareSpec('```html\n' + HTML + '\n```');
  assert.equal(fenced.format, 'html', 'a fenced document is unwrapped like the scout output is');

  const md = specs.prepareSpec(MARKDOWN);
  assert.deepEqual([md.ok, md.format, md.html], [true, 'markdown', null]);

  for (const bad of ['', '   ', null, 42]) {
    const out = specs.prepareSpec(bad);
    assert.equal(out.ok, false);
    assert.equal(out.code, 'invalid_request');
  }
});

test('an oversized spec is refused with the numbers, never kept as its projection', () => {
  const pad = '<p>' + 'x'.repeat(specs.MAX_SPEC_HTML_CHARS) + '</p>';
  const huge = HTML.replace('</article>', pad + '</article>');
  const out = specs.prepareSpec(huge);
  assert.equal(out.ok, false);
  assert.equal(out.code, 'spec_too_long');
  assert.equal(out.limitChars, specHtml.MAX_SPEC_HTML_CHARS);
  assert.equal(out.actualChars, huge.length);
  assert.match(out.message, /Nothing was posted/);

  const longMd = specs.prepareSpec('# T\n\n' + 'y'.repeat(specs.MAX_SPEC_MARKDOWN_CHARS));
  assert.equal(longMd.code, 'spec_too_long');
  assert.equal(longMd.limitChars, specs.MAX_SPEC_MARKDOWN_CHARS);
});

test('#6020: the comment on the request links to the plan and never carries it', () => {
  const text = specs.specCommentText({
    username: 'ada', version: 2, markdown: MARKDOWN, webPath: 'https://h.example/#app/a/dev/issues/9',
  });
  assert.equal(text,
    '**ada** posted a plan for this request (version 2): "Pre-fill the make screen". '
    + '[Read the plan on Homeroom](https://h.example/#app/a/dev/issues/9)');
  assert.doesNotMatch(text, /<details>|<summary>/, 'no fold for the request page to draw as raw markers');
  assert.doesNotMatch(text, /User-facing changes|waitlist answer/, 'none of the plan itself');
  assert.doesNotMatch(text, /@ada/, 'no @mention of the poster');

  // Through the renderer the thread uses: the link's address is exactly the
  // plan's, with no sentence punctuation run on into it.
  const { marked } = require('marked');
  const html = marked.parse(text, { gfm: true });
  assert.match(html, /<a href="https:\/\/h\.example\/#app\/a\/dev\/issues\/9">Read the plan on Homeroom<\/a>/);

  const noLink = specs.specCommentText({ username: '', version: 1, markdown: 'no title here' });
  assert.equal(noLink, '**Someone** posted a plan for this request (version 1). It is in the plan card on Homeroom.');

  // Even a plan far longer than a comment is only the one line.
  const long = specs.specCommentText({ username: 'ada', version: 1, markdown: `# T\n\n${'z'.repeat(100000)}`, webPath: 'https://h.example/x' });
  assert.ok(long.length < 200);
});

test('#6020: when the plan\'s line never reached the thread, the comment carries the plan itself', () => {
  // Nothing on the request page opens this version then (the link would land
  // on a page with no card for it), so the plan travels in the comment, and
  // the page draws it as the plan's card (AppView._botSpecOf).
  const text = specs.specCommentText({
    username: 'ada', version: 2, markdown: MARKDOWN, webPath: 'https://h.example/#app/a/dev/issues/9', announced: false,
  });
  assert.match(text, /^\*\*ada\*\* posted a plan for this request \(version 2\): "Pre-fill the make screen"\.\n/);
  assert.match(text, /<details><summary>The plan<\/summary>/);
  assert.ok(text.includes(MARKDOWN), 'the whole plan, readable where the comment is');
  assert.doesNotMatch(text, /h\.example/, 'no link to a page that cannot open it');

  const huge = 'z'.repeat(specs.MAX_COMMENT_SPEC_CHARS + 10);
  const clipped = specs.specCommentText({ username: 'ada', version: 1, markdown: huge, announced: false });
  assert.match(clipped, new RegExp(`The first ${specs.MAX_COMMENT_SPEC_CHARS} of ${huge.length} characters`));
});

test('the thread card is the spec card the bot and the share route post', () => {
  const card = specs.specCard({ sessionId: 41, version: 3, markdown: MARKDOWN, user: { id: 7, username: 'ada' } });
  assert.equal(card.msgType, 'spec_share');
  assert.equal(card.content, '📋 ada posted a plan for this request: "Pre-fill the make screen" (version 3).');
  assert.deepEqual(Object.keys(card.metadata.specShare).sort(),
    ['builtAt', 'commitSha', 'prNumber', 'sessionId', 'sharedBy', 'snippet', 'title', 'totalChars', 'version']);
  assert.equal(card.metadata.specShare.sessionId, 41);
  assert.equal(card.metadata.specShare.version, 3);
  assert.deepEqual(card.metadata.specShare.sharedBy, { id: 7, username: 'ada' });
});

// ── 2/3. One planning record, versions, and the announcements ──────────

// A pool whose client records every statement and answers the few this
// module reads. `existing` is the author's record for the request, if any.
function fakePool({ existing = null, failOn = null } = {}) {
  const calls = [];
  let nextVersion = 1;
  const query = async (sql, params) => {
    const text = String(sql);
    calls.push({ sql: text, params });
    if (failOn && failOn.test(text)) throw new Error('boom');
    if (/FROM chat_sessions\s+WHERE app_id = \$1 AND user_id = \$2 AND source = \$3/.test(text)) {
      return { rows: existing ? [{ id: existing }] : [] };
    }
    if (/INSERT INTO chat_sessions/.test(text)) return { rows: [{ id: 501 }] };
    if (/INSERT INTO chat_session_specs/.test(text)) return { rows: [{ version: nextVersion++ }] };
    return { rows: [] };
  };
  return {
    calls,
    query,
    async connect() { return { query, release() {} }; },
  };
}

function fakeDeps({ cardThrows = false, commentThrows = false, planUpdates = null } = {}) {
  const sent = { cards: [], comments: [], newerPlans: [] };
  return {
    sent,
    // #6406: the bot is told about a newer plan after the post is stored.
    planUpdates: planUpdates || {
      async noticeNewerPlan(pool, args) { sent.newerPlans.push(args); return null; },
    },
    ws: {
      async sendBotMessage(pool, appId, msg) {
        if (cardThrows) throw new Error('ws down');
        sent.cards.push({ appId, ...msg });
        return { id: 1 };
      },
    },
    github: {
      isEnabled: () => true,
      async createIssueComment(owner, repo, number, body) {
        if (commentThrows) throw new Error('github down');
        sent.comments.push({ owner, repo, number, body });
        return { id: 2 };
      },
    },
  };
}

const APP = { id: 9, slug: 'cool-app', self_hosted: false };
const REPO = { owner: 'acme', repo: 'cool-app' };
const ADA = { id: 7, username: 'ada' };

test('the first post opens a paused, branchless record linked to the request, and shares version 1', async () => {
  const pool = fakePool();
  const deps = fakeDeps();
  const out = await specs.postRequestSpec(pool, {
    app: APP, repo: REPO, issueNumber: 4041, issueTitle: 'Being made screen', user: ADA, text: HTML,
    webPath: 'https://h.example/#app/cool-app/dev/issues/4041',
  }, deps);
  assert.deepEqual(
    { sessionId: out.sessionId, version: out.version, createdRecord: out.createdRecord, format: out.format },
    { sessionId: 501, version: 1, createdRecord: true, format: 'html' }
  );
  assert.equal(out.title, 'Spinner on the being-made screen');
  assert.equal(out.commentPosted, true);

  const sqls = pool.calls.map((c) => c.sql);
  assert.match(sqls[0], /^BEGIN$/);
  assert.match(sqls[1], /pg_advisory_xact_lock/, 'one record per author per request, even under two posts at once');
  const insert = pool.calls.find((c) => /INSERT INTO chat_sessions/.test(c.sql));
  assert.match(insert.sql, /VALUES \(\$1, \$2, NULL, 'paused', \$3, \$4, ARRAY\[\$4::int\], TRUE, \$5, FALSE\)/,
    'no branch, paused: no container, and no session cap');
  assert.deepEqual(insert.params.slice(0, 4), [9, 7, specs.SPEC_SOURCE, 4041]);
  assert.equal(insert.params[4], 'Plan for #4041 Being made screen');

  const stored = pool.calls.find((c) => /UPDATE chat_sessions SET spec_md/.test(c.sql));
  assert.match(stored.params[2], /^<article data-spec-styles="kit" data-spec>/,
    'another app\'s screens draw with the native kit, as the scout\'s do');
  const version = pool.calls.find((c) => /INSERT INTO chat_session_specs/.test(c.sql));
  assert.match(version.sql, /shared_to_group_at, design_thread_id, design_version,\s*design_artifact_id\)[\s\S]*NOW\(\)/, 'shared with the group on the way in');
  // Artifacts, stage 0: a plan a person wrote names no design.
  assert.deepEqual(version.params.slice(-3), [null, null, null]);
  // The transaction ends the record's writes; after it, a plan on the
  // request is what Homeroom bot waits for while its requester works on it
  // in a private thread, so the wait lifts (private-threads.js liftHold).
  const committed = sqls.lastIndexOf('COMMIT');
  assert.ok(committed > 0);
  // 4 Dec 2026: and so does the hold of a request posted without asking for
  // it to be built (bot_request_holds, liftPostedHold).
  assert.ok(sqls.slice(committed + 1).every((sql) => /^UPDATE (?:private_threads|bot_request_holds)\b/.test(sql)), 'nothing else after the commit');
  const posted = pool.calls.find((c) => /^UPDATE bot_request_holds\b/.test(c.sql));
  assert.match(posted.sql, /SET lifted_at = NOW\(\), lifted_by = \$3\s+WHERE app_id = \$1 AND issue_number = \$2 AND lifted_at IS NULL/);
  assert.deepEqual(posted.params, [9, 4041, 'plan', null]);
  const lift = pool.calls.find((c) => /^UPDATE private_threads\b/.test(c.sql));
  assert.match(lift.sql, /SET hold_lifted_at = NOW\(\), hold_lifted_by = \$3/);
  assert.deepEqual(lift.params, [9, 4041, 'plan', null]);

  assert.equal(deps.sent.cards.length, 1);
  assert.deepEqual(deps.sent.cards[0].thread, { type: 'issue', ref: 4041 });
  assert.equal(deps.sent.cards[0].msgType, 'spec_share');
  assert.deepEqual(deps.sent.cards[0].user, ADA, 'posted as the person, not the bot');
  assert.equal(deps.sent.comments.length, 1);
  assert.deepEqual([deps.sent.comments[0].owner, deps.sent.comments[0].repo, deps.sent.comments[0].number],
    ['acme', 'cool-app', 4041]);
  assert.equal(deps.sent.comments[0].body,
    '**ada** posted a plan for this request (version 1): "Spinner on the being-made screen". '
    + '[Read the plan on Homeroom](https://h.example/#app/cool-app/dev/issues/4041)');
});

test('a repost is the next version on the same record', async () => {
  const pool = fakePool({ existing: 333 });
  const out = await specs.postRequestSpec(pool, {
    app: APP, repo: REPO, issueNumber: 4041, user: ADA, text: MARKDOWN,
  }, fakeDeps());
  assert.equal(out.sessionId, 333);
  assert.equal(out.createdRecord, false);
  assert.equal(out.format, 'markdown');
  assert.ok(!pool.calls.some((c) => /INSERT INTO chat_sessions/.test(c.sql)), 'no second record');
  const stored = pool.calls.find((c) => /UPDATE chat_sessions SET spec_md/.test(c.sql));
  assert.equal(stored.params[2], null, 'a markdown spec clears any earlier HTML document');
});

test('the platform\'s own app draws its screens with the shell\'s stylesheet', async () => {
  const pool = fakePool();
  await specs.postRequestSpec(pool, {
    app: { id: 1, slug: 'usernode-2d5619', self_hosted: false }, repo: REPO, issueNumber: 1, user: ADA, text: HTML,
  }, fakeDeps());
  const stored = pool.calls.find((c) => /UPDATE chat_sessions SET spec_md/.test(c.sql));
  assert.match(stored.params[2], /data-spec-styles="platform"/);
});

test('a failed write stores nothing, and a failed card or comment never takes the post back', async () => {
  const failing = fakePool({ failOn: /INSERT INTO chat_session_specs/ });
  await assert.rejects(() => specs.postRequestSpec(failing, {
    app: APP, repo: REPO, issueNumber: 1, user: ADA, text: HTML,
  }, fakeDeps()), /boom/);
  assert.ok(failing.calls.some((c) => c.sql === 'ROLLBACK'));

  const pool = fakePool();
  const out = await specs.postRequestSpec(pool, {
    app: APP, repo: REPO, issueNumber: 1, user: ADA, text: HTML,
  }, fakeDeps({ cardThrows: true, commentThrows: true }));
  assert.equal(out.version, 1, 'stored and readable');
  assert.equal(out.commentPosted, false);

  // #6020: a failed card makes the comment carry the plan, not a bare link.
  const deps = fakeDeps({ cardThrows: true });
  await specs.postRequestSpec(fakePool(), {
    app: APP, repo: REPO, issueNumber: 1, user: ADA, text: HTML, webPath: 'https://h.example/#app/cool-app/dev/issues/1',
  }, deps);
  assert.equal(deps.sent.comments.length, 1);
  assert.match(deps.sent.comments[0].body, /<details><summary>The plan<\/summary>[\s\S]*Spinner on the being-made screen/);
});

test('#6406: a post tells the bot about the version, and never fails on it', async () => {
  const pool = fakePool();
  const d = fakeDeps();
  const out = await specs.postRequestSpec(pool, {
    app: APP, repo: REPO, issueNumber: 4041, user: ADA, text: HTML,
  }, d);
  assert.equal(d.sent.newerPlans.length, 1);
  assert.equal(d.sent.newerPlans[0].posted.sessionId, out.sessionId);
  assert.equal(d.sent.newerPlans[0].posted.version, out.version);
  assert.equal(d.sent.newerPlans[0].posted.user.username, 'ada');

  const throwing = fakeDeps({ planUpdates: { async noticeNewerPlan() { throw new Error('bot down'); } } });
  const ok = await specs.postRequestSpec(fakePool(), {
    app: APP, repo: REPO, issueNumber: 4041, user: ADA, text: HTML,
  }, throwing);
  assert.equal(ok.version, 1, 'the plan was stored and shared anyway');
});

test('a refused spec reaches no database', async () => {  const pool = fakePool();
  await assert.rejects(() => specs.postRequestSpec(pool, {
    app: APP, repo: REPO, issueNumber: 1, user: ADA, text: '',
  }, fakeDeps()), (err) => err instanceof specs.SpecError && err.code === 'invalid_request');
  assert.equal(pool.calls.length, 0);
});

// ── 4. The list ────────────────────────────────────────────────────────

test('the list reads every session on the request, shared versions and the viewer\'s own', async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      return {
        rows: [
          { session_id: 501, version: 2, created_at: '2026-10-06T12:00:00Z', shared_to_group_at: '2026-10-06T12:00:00Z',
            is_html: true, markdown_chars: 900, html_chars: 4000, head: '# Spinner\n\nBody', user_id: 7, source: 'request_spec', status: 'paused', username: 'ada' },
          { session_id: 88, version: 1, created_at: '2026-10-05T12:00:00Z', shared_to_group_at: '2026-10-05T12:00:00Z',
            is_html: false, markdown_chars: 300, html_chars: 0, head: 'No title here', user_id: 3, source: null, status: 'active', username: 'homeroom-bot' },
        ],
      };
    },
  };
  const out = await specs.listRequestSpecs(pool, { appId: 9, issueNumber: 4041, viewerId: 7 });
  assert.match(calls[0].sql, /cs\.created_from_issue_number = \$2 OR \$2 = ANY\(cs\.linked_issues\)/);
  assert.match(calls[0].sql, /s\.shared_to_group_at IS NOT NULL OR cs\.user_id = \$3/);
  assert.deepEqual(calls[0].params, [9, 4041, 7, specs.MAX_LISTED_SPECS]);
  assert.deepEqual(out[0], {
    sessionId: 501, version: 2, author: 'ada', authorId: 7, kind: 'posted', format: 'html',
    title: 'Spinner', markdownChars: 900, htmlChars: 4000, shared: true, createdAt: '2026-10-06T12:00:00.000Z',
  });
  assert.equal(out[1].kind, 'session');
  assert.equal(out[1].title, null);
});

// ── 5. The routes ──────────────────────────────────────────────────────

function loadRoutes({ app = { id: 9, slug: 'cool-app', self_hosted: false, repo_url: 'https://github.com/acme/cool-app' }, openIssues = [{ number: 4041, title: 'Being made' }], note = null, enabled = true, posted = null } = {}) {
  const ids = {
    pool: require.resolve('../src/db/pool'),
    github: require.resolve('../src/services/github'),
    appAccess: require.resolve('../src/services/app-access'),
    communities: require.resolve('../src/services/communities'),
    service: require.resolve('../src/services/request-specs'),
    subject: require.resolve('../src/routes/request-specs'),
  };
  const orig = {};
  for (const [k, id] of Object.entries(ids)) orig[k] = require.cache[id];
  const seen = { fetches: 0, posts: [], accessLevels: [] };
  const stub = (id, exports) => { require.cache[id] = { id, filename: id, loaded: true, exports, paths: [] }; };
  stub(ids.pool, { getPool: () => ({}) });
  stub(ids.github, {
    isEnabled: () => enabled,
    fetchPublicIssues: async () => { seen.fetches += 1; return { issues: openIssues, note }; },
  });
  stub(ids.appAccess, {
    ACCESS_COLUMNS: 'id, slug',
    getAppForUser: async (pool, slug, user, level) => { seen.accessLevels.push(level); return app; },
  });
  stub(ids.communities, { requireAppMembership: () => (req, res, next) => next() });
  stub(ids.service, {
    ...specs,
    postRequestSpec: async (pool, args) => {
      seen.posts.push(args);
      return posted || { sessionId: 501, version: 1, createdRecord: true, format: 'html', title: 'T', markdownChars: 10, htmlChars: 20, commentPosted: true };
    },
    listRequestSpecs: async () => [{ sessionId: 501, version: 1 }],
  });
  delete require.cache[ids.subject];
  const { requestSpecRoutes } = require('../src/routes/request-specs');
  const router = requestSpecRoutes({});
  const restore = () => {
    for (const [k, id] of Object.entries(ids)) {
      if (orig[k]) require.cache[id] = orig[k]; else delete require.cache[id];
    }
  };
  const handler = (method, routePath) => {
    for (const layer of router.stack) {
      if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
        return { all: layer.route.stack.map((l) => l.handle), last: layer.route.stack[layer.route.stack.length - 1].handle };
      }
    }
    throw new Error(`${method} ${routePath} not found`);
  };
  return { router, seen, restore, handler };
}

function mockRes() {
  return {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const POST = '/api/apps/:slug/issues/:number/spec';
const LIST = '/api/apps/:slug/issues/:number/specs';

test('posting takes part: limited, membership-gated, collaborator access, open request only', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/routes/request-specs.js'), 'utf8');
  assert.match(src, /router\.post\('\/api\/apps\/:slug\/issues\/:number\/spec', requestSpecLimiter, communities\.requireAppMembership\(pool\)/);

  const r = loadRoutes();
  try {
    const res = mockRes();
    await r.handler('post', POST).last({
      params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: HTML },
    }, res);
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    assert.equal(res.body.version, 1);
    assert.deepEqual(r.seen.accessLevels, ['collab']);
    assert.equal(r.seen.posts.length, 1);
    assert.equal(r.seen.posts[0].issueNumber, 4041);
    assert.equal(r.seen.posts[0].issueTitle, 'Being made');
    assert.deepEqual(r.seen.posts[0].repo, { owner: 'acme', repo: 'cool-app' });
    assert.match(r.seen.posts[0].webPath, /\/#app\/cool-app\/dev\/issues\/4041$/);
  } finally { r.restore(); }
});

test('a bad spec is refused before GitHub is read; a closed or unreadable request files nothing', async () => {
  let r = loadRoutes();
  try {
    const res = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: '' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'invalid_request');
    assert.equal(r.seen.fetches, 0);
    const notString = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: 5 } }, notString);
    assert.equal(notString.statusCode, 400);
    const badNumber = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: 'x' }, user: ADA, body: { spec: HTML } }, badNumber);
    assert.equal(badNumber.statusCode, 400);
  } finally { r.restore(); }

  r = loadRoutes({ openIssues: [{ number: 1 }] });
  try {
    const res = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: HTML } }, res);
    assert.equal(res.statusCode, 404);
    assert.match(res.body.error, /isn't open/);
    assert.equal(r.seen.posts.length, 0);
  } finally { r.restore(); }

  r = loadRoutes({ note: 'rate limited' });
  try {
    const res = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: HTML } }, res);
    assert.equal(res.statusCode, 422);
    assert.equal(r.seen.posts.length, 0);
  } finally { r.restore(); }

  r = loadRoutes({ app: null });
  try {
    const res = mockRes();
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: HTML } }, res);
    assert.equal(res.statusCode, 404);
  } finally { r.restore(); }
});

test('an oversized spec answers with the numbers', async () => {
  const r = loadRoutes();
  try {
    const res = mockRes();
    const huge = HTML.replace('</article>', '<p>' + 'x'.repeat(specs.MAX_SPEC_HTML_CHARS) + '</p></article>');
    await r.handler('post', POST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA, body: { spec: huge } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'spec_too_long');
    assert.equal(res.body.limitChars, specs.MAX_SPEC_HTML_CHARS);
    assert.equal(res.body.actualChars, huge.length);
  } finally { r.restore(); }
});

test('listing needs only view access', async () => {
  const r = loadRoutes();
  try {
    const res = mockRes();
    await r.handler('get', LIST).last({ params: { slug: 'cool-app', number: '4041' }, user: ADA }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(r.seen.accessLevels, ['view']);
    assert.deepEqual(res.body.specs, [{ sessionId: 501, version: 1 }]);
    assert.equal(res.body.listLimit, specs.MAX_LISTED_SPECS);
  } finally { r.restore(); }
});

test('the post route gets its own body limit, scoped to that one path', () => {
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const scoped = server.indexOf("/^\\/api\\/apps\\/[^/]+\\/issues\\/[^/]+\\/spec$/.test(req.path)");
  assert.ok(scoped > 0, 'the spec path has its own test');
  assert.match(server.slice(scoped, scoped + 120), /return express\.json\(\{ limit: '1mb' \}\)/);
  assert.match(server, /app\.use\(requestSpecRoutes\(config\)\);/);
});

test('posting a plan keeps the screenshots its text shows, by linking the author\'s own to the request', async () => {
  const a = 'a1'.repeat(16);
  const b = 'b2'.repeat(16);
  const plan = `<article data-spec><h1>Threads</h1><p>Every discussion becomes a thread.</p><section data-spec-tab="user">`
    + `<div class="spec-strip"><figure><img src="/issue-images/${a}" alt="Step 1"><figcaption>In Main.</figcaption></figure>`
    + `<figure><img src="/issue-images/${b}" alt="Step 2"><figcaption>The draft.</figcaption></figure></div>`
    + '</section><section data-spec-tab="tech"><p>How.</p></section></article>';
  const pool = fakePool();
  await specs.postRequestSpec(pool, { app: APP, repo: REPO, issueNumber: 6019, user: ADA, text: plan }, fakeDeps());
  const link = pool.calls.find((c) => /UPDATE issue_screenshots/.test(c.sql));
  assert.ok(link, 'the pictures are stamped with the request');
  assert.deepEqual(link.params, [[a, b], 'acme', 'cool-app', 6019, 7]);
  assert.match(link.sql, /WHERE id = ANY\(\$1::varchar\[\]\) AND user_id = \$5 AND issue_number IS NULL/,
    'only the author\'s own, and only ones no request has yet');
  const commit = pool.calls.findIndex((c) => /^COMMIT$/.test(c.sql));
  assert.ok(pool.calls.indexOf(link) > commit, 'after the plan is stored, never inside its transaction');

  // A plan with no pictures, or a markdown one, links nothing.
  const plain = fakePool();
  await specs.postRequestSpec(plain, { app: APP, repo: REPO, issueNumber: 6019, user: ADA, text: HTML }, fakeDeps());
  assert.ok(!plain.calls.some((c) => /issue_screenshots/.test(c.sql)));

  // A failed link never takes the post back.
  const failing = fakePool({ failOn: /UPDATE issue_screenshots/ });
  const out = await specs.postRequestSpec(failing, { app: APP, repo: REPO, issueNumber: 6019, user: ADA, text: plan }, fakeDeps());
  assert.equal(out.version, 1);
});

test('members-only person and first design posts store one disclosure in both formats, scoped to the assigned request', async () => {
  const { paragraph, sharedSpec } = require('../src/framework2-creation/spec-contract');
  const app = { ...APP, framework: 2, tables_starter: 'react-vite' };
  const screen = require('../src/services/design-threads').planHtml({
    design: { width: 390, height: 844, title: 'Books' }, title: 'Books', notes: 'Show returned books.',
    after: '<main>Books</main>', version: 1,
  });
  for (const [text, firstDesign, issueNumber] of [['# Books\nKeep existing tables (including entries), columns, types and permissions.', false, 1],
    [HTML, false, 1], ['<article data-spec><h1>Books</h1><p>List books.</p></article>', false, 1],
    [screen, true, 1], [HTML, false, 2]]) {
    const pool = fakePool();
    const query = pool.query;
    pool.query = async (sql, params) => {
      if (!sql.includes('FROM homeroom_bot_first_versions')) return query(sql, params);
      assert.equal(params[2], issueNumber);
      assert.equal(params[3], firstDesign);
      return { rows: issueNumber === 1 ? [{ ...app, creation_contract_version: 2, user_id: ADA.id }] : [] };
    };
    await specs.postRequestSpec(pool, {
      app: firstDesign ? APP : app, repo: REPO, issueNumber, user: ADA, text, firstDesign,
      design: firstDesign ? { threadId: 10, version: 1 } : null,
    }, fakeDeps());
    const [, specMd, specHtml] = pool.calls.find(c => /UPDATE chat_sessions SET spec_md/.test(c.sql)).params;
    for (const doc of [specMd, specHtml].filter(Boolean)) assert.equal(doc.split(paragraph).length, issueNumber === 1 ? 2 : 1);
    if (issueNumber === 1) {
      const again = sharedSpec('revision', { ok: true, specMd, specHtml });
      assert.equal(again.specMd, specMd);
      assert.equal(again.specHtml, specHtml);
    }
  }
});
