'use strict';

// POST /api/apps with the create screen's choices (communities, stage 3),
// against the REAL schema in a throwaway PostgreSQL database: who the
// project is for, the invites a Group is created with, and the approval rule
// a Group or Community creator picks. Its making (src/workflow/app-creation/,
// started by the row's insert) does not run here; what is pinned is the
// rows the route writes in its one transaction, which the making reads,
// and the community they make. Skipped when no server is reachable, required when
// TEST_DATABASE_URL is set, like tests/communities-postgres.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { Pool } = require('pg');
const express = require('express');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

test('creating a project for someone, against the full schema', { timeout: 180000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check'); return;
  }
  const name = 'create_audience_' + crypto.randomBytes(6).toString('hex');
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(DSN); url.pathname = '/' + name;
  const pool = new Pool({ connectionString: String(url), max: 6 });
  const schema = fs.readFileSync(require.resolve('../src/db/schema.sql'), 'utf8');
  await pool.query(schema);
  // #5104: accounts start out reachable only by people they share a project
  // with, and out of searches. This file's people are strangers who write
  // to, invite and find each other, which is what it pins, so here they
  // start out open; tests/contact-privacy-postgres.test.js pins the defaults.
  await pool.query(`ALTER TABLE users ALTER COLUMN contact_policy SET DEFAULT 'anyone',
                                      ALTER COLUMN profile_discoverable SET DEFAULT TRUE`);

  // The route and the services it calls read the pool through getPool; the
  // live pushes and analytics are stubbed before the route loads.
  require('../src/db/pool').getPool = () => pool;
  // What the making is handed: the row as the route's transaction left it,
  // and a Started event for it.
  const made = async (id) => {
    const { rows: [started] } = await pool.query(
      `SELECT 1 FROM wf_events WHERE machine = 'app-creation' AND key = 'app:' || $1::text AND type = 'Started'`, [id]);
    assert.ok(started, 'its insert started its making');
    return (await pool.query('SELECT * FROM apps WHERE id = $1', [id])).rows[0];
  };
  require('../src/services/ws').pushNotificationToUser = () => {};
  require('../src/services/events').record = async () => {};
  const mailed = [];
  require('../src/services/mail').sendProjectInviteMail = async (_config, email, payload) => { mailed.push({ email, ...payload }); };
  const { appRoutes } = require('../src/routes/apps');

  const { rows: people } = await pool.query(
    `INSERT INTO users (username, password, has_platform_access, app_quota) VALUES
       ('maker', 'x', TRUE, 10), ('Ada', 'x', TRUE, 2), ('grace', 'x', TRUE, 2), ('other', 'x', TRUE, 10),
       ('writer', 'x', TRUE, 10), ('mailer', 'x', TRUE, 10), ('starter', 'x', TRUE, 10)
     RETURNING id, username`
  );
  const [maker, ada, grace, other, writer, mailer, starter] = people;
  // Ada has an address confirmed on her account; nobody has sam@.
  await pool.query(`UPDATE users SET email = 'ada@example.com', email_confirmed = TRUE WHERE id = $1`, [ada.id]);
  // Mutable: the create limiter allows five an hour per user, so the last
  // two subtests create as other people.
  let viewer = { id: maker.id, username: maker.username, isAdmin: false, canAdminWrite: false };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = viewer; next(); });
  const config = { maxApps: 0 };
  app.use(appRoutes(config));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const create = async (body) => {
    const res = await fetch(`${base}/api/apps`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  const audienceOf = async (appId) => (await pool.query(
    `SELECT ${require('../src/services/communities').audienceSql('a',
      '(SELECT COUNT(*) FROM community_members m WHERE m.community_id = a.community_id)')} AS audience
       FROM apps a WHERE a.id = $1`,
    [appId]
  )).rows[0]?.audience;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });

  await t.test('Just me is private, one member, and reads as Just you', async () => {
    const res = await create({ name: 'Diary', audience: 'solo' });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const row = res.data.app;
    assert.deepEqual([row.collab_visibility, row.view_visibility], ['private', 'private']);
    assert.equal(await audienceOf(row.id), 'solo');
    assert.equal(row.approver_policy, 'anyone');
    assert.equal(res.data.invited, 0);
  });

  await t.test('A public community is open to see and build, and reads as a Public community', async () => {
    const res = await create({ name: 'Town square', audience: 'open' });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.deepEqual([res.data.app.collab_visibility, res.data.app.view_visibility], ['public', 'public']);
    assert.equal(await audienceOf(res.data.app.id), 'open');
  });

  await t.test('A private community sends its invites at creation, and reads as a Private community straight away', async () => {
    const res = await create({ name: 'Book club', audience: 'invited', invitees: ['@ada', 'Grace', 'maker'] });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const appId = res.data.app.id;
    assert.equal(res.data.invited, 2, 'the creator is not invited into their own project');
    const { rows } = await pool.query(
      `SELECT user_id, status, invited_by FROM app_collaborators WHERE app_id = $1 ORDER BY user_id`, [appId]);
    assert.deepEqual(rows.map((r) => [r.user_id, r.status]), [
      [maker.id, 'member'], [ada.id, 'invited'], [grace.id, 'invited'],
    ]);
    assert.ok(rows.filter((r) => r.status === 'invited').every((r) => r.invited_by === maker.id));
    assert.equal(await audienceOf(appId), 'invited', 'a pending invite already makes it a Private community');
    const notes = await pool.query(
      `SELECT user_id FROM notifications WHERE app_id = $1 AND kind = 'collab_invite' ORDER BY user_id`, [appId]);
    assert.deepEqual(notes.rows.map((r) => r.user_id), [ada.id, grace.id],
      'each invitee gets the same notification Members & approvals sends');
  });

  await t.test('an unknown username refuses the whole create, naming it', async () => {
    const before = Number((await pool.query('SELECT COUNT(*) AS n FROM apps')).rows[0].n);
    const res = await create({ name: 'Typo group', audience: 'invited', invitees: ['ada', 'nobody_here'] });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /@nobody_here/);
    const after = Number((await pool.query('SELECT COUNT(*) AS n FROM apps')).rows[0].n);
    assert.equal(after, before, 'nothing was created');
  });

  await t.test('"People I pick" writes the rule, seeds the creator as approver, and reaches the template', async () => {
    const res = await create({
      name: 'Council', audience: 'open',
      governance: { approvers: 'invited', approvals: { atLeast: 2 } },
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const appId = res.data.app.id;
    assert.equal(res.data.app.approver_policy, 'invited');
    assert.equal(res.data.app.approvals_required, 2);
    const approvers = await pool.query(`SELECT user_id, status FROM app_approvers WHERE app_id = $1`, [appId]);
    assert.deepEqual(approvers.rows.map((r) => [r.user_id, r.status]), [[maker.id, 'member']]);
    const handed = await made(appId);
    assert.equal(handed.approver_policy, 'invited', 'the build receives the governed row, for dapp.json');
    const governance = require('../src/services/governance');
    governance.invalidateGovernance?.(appId);
    const read = await governance.getGovernance(pool, appId);
    assert.equal(read.approverPolicy, 'invited');
    assert.equal(read.approvalsRequired, 2);
  });

  await t.test('"What is it?" seeds the manifest snapshot and reaches the template', async () => {
    viewer = { id: writer.id, username: writer.username, isAdmin: false, canAdminWrite: false };
    const res = await create({ name: 'Seed swap', audience: 'open', description: '  Swap seeds and\n plan the plots.  ' });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const { rows } = await pool.query(`SELECT manifest_snapshot FROM apps WHERE id = $1`, [res.data.app.id]);
    assert.deepEqual(rows[0].manifest_snapshot, { description: 'Swap seeds and plan the plots.', secrets: [] });
    const handed = await made(res.data.app.id);
    assert.equal(handed.manifest_snapshot.description, 'Swap seeds and plan the plots.',
      'the build receives the described row, for dapp.json');
    const plain = await create({ name: 'Undescribed', audience: 'open' });
    const bare = await pool.query(`SELECT manifest_snapshot FROM apps WHERE id = $1`, [plain.data.app.id]);
    assert.equal(bare.rows[0].manifest_snapshot, null, 'no line, no seeded snapshot');
    // #3572: 90 is the limit now (two lines of the hub hero on a phone), so
    // 91 is the first length refused, with the sentence that says so.
    const long = await create({ name: 'Too long', audience: 'open', description: 'x'.repeat(91) });
    assert.equal(long.status, 400);
    assert.match(long.data.error, /90 characters or fewer/);
  });

  await t.test('a group invited by address: an account is invited as itself, anyone else is stored and mailed', async () => {
    viewer = { id: mailer.id, username: mailer.username, isAdmin: false, canAdminWrite: false };
    const res = await create({
      name: 'Mail club', audience: 'invited', inviteEmails: ['Ada@Example.com', 'sam@example.com'],
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const appId = res.data.app.id;
    assert.equal(res.data.invited, 2, 'the count says nothing about who has an account');
    const collab = await pool.query(`SELECT user_id, status FROM app_collaborators WHERE app_id = $1 AND user_id = $2`, [appId, ada.id]);
    assert.deepEqual(collab.rows, [{ user_id: ada.id, status: 'invited' }], 'the confirmed address invites that account');
    const stored = await pool.query(`SELECT email, invited_by, claimed_at FROM app_email_invites WHERE app_id = $1`, [appId]);
    assert.deepEqual(stored.rows, [{ email: 'sam@example.com', invited_by: mailer.id, claimed_at: null }],
      'only the address with no account is stored');
    assert.deepEqual(mailed, [{ email: 'sam@example.com', inviter: 'mailer', project: 'Mail club' }]);
    const wrong = await create({ name: 'Mail club two', audience: 'open', inviteEmails: ['sam@example.com'] });
    assert.equal(wrong.status, 400, 'only a group is created with invites');
  });

  await t.test('Empty is stored as nothing, a ready-made app as itself, and a deleted starter is refused before anything exists (#3521)', async () => {
    viewer = { id: starter.id, username: starter.username, isAdmin: false, canAdminWrite: false };
    const plain = await create({ name: 'Plain', audience: 'solo' });
    assert.equal(plain.status, 201, JSON.stringify(plain.data));
    assert.equal(plain.data.app.template, null, 'no template is the empty starter, stored as nothing');
    assert.equal(plain.data.exampleScreen, undefined, 'only a ready-made app has an example picture');
    const readApp = async (slug) => (await (await fetch(`${base}/api/apps/${slug}?status_recheck=1&manifest=summary`)).json()).app;
    assert.equal((await readApp(plain.data.app.slug)).exampleChange, null, 'nor an example change for the walk');
    assert.equal((await made(plain.data.app.id)).framework, 1);
    await pool.query('UPDATE users SET can_create_tables_projects = TRUE WHERE id = $1', [starter.id]);
    const named = await create({ name: 'Named empty', audience: 'solo', template: 'empty', framework: 2 });
    assert.equal(named.status, 201, JSON.stringify(named.data));
    assert.equal(named.data.app.template, null, 'naming the empty starter stores nothing either');
    const emptyProject = await made(named.data.app.id);
    assert.equal(emptyProject.template, null);
    assert.equal(emptyProject.framework, 2);
    const files = require('../src/services/app-creator').starterFiles(emptyProject);
    const manifest = JSON.parse(files.find(f => f.path === 'dapp.json').content);
    assert.equal(manifest.frontend.starter, 'react-vite');
    assert.ok(manifest.tables.entries);
    assert.ok(files.some(f => f.path === 'src/routes/index.tsx'));
    assert.ok(!files.some(f => f.path === 'server.js'));
    // A ready-made app (services/app-templates.js) is stored, built from, and
    // has nothing for Homeroom bot to build or sketch, even with a description.
    // (Made by mailer: the create limiter allows five an hour each.)
    viewer = { id: mailer.id, username: mailer.username, isAdmin: false, canAdminWrite: false };
    const groceries = await create({
      name: 'Groceries', audience: 'invited', template: 'grocery-list', description: 'A grocery list',
      brief: 'An app to organize our groceries: one shared list.', from: 'first-session',
    });
    assert.equal(groceries.status, 201, JSON.stringify(groceries.data));
    assert.equal(groceries.data.app.template, 'grocery-list');
    assert.equal((await made(groceries.data.app.id)).framework, 1);
    assert.equal((await made(groceries.data.app.id)).template, 'grocery-list', 'the making makes the ready-made app');
    assert.equal(groceries.data.homeroomBot, undefined, 'no first version is started');
    // Its example picture, for the made screen's card to show at once.
    assert.equal(groceries.data.exampleScreen, '/illustrations/starters/grocery-list.png');
    // And the first-session walk's example change, read with the app.
    assert.equal((await readApp(groceries.data.app.slug)).exampleChange, 'add a price to each item');
    const { rows: firsts } = await pool.query('SELECT 1 FROM homeroom_bot_first_versions WHERE app_id = $1', [groceries.data.app.id]);
    assert.deepEqual(firsts, [], 'nor recorded for anyone to build');
    const { rows: sketches } = await pool.query('SELECT 1 FROM app_sketches WHERE app_id = $1', [groceries.data.app.id]);
    assert.deepEqual(sketches, [], 'and nothing is sketched: it has its own icon');
    viewer = { id: starter.id, username: starter.username, isAdmin: false, canAdminWrite: false };
    // The four general starters went with the create dialog.
    const game = await create({ name: 'Star catch', audience: 'solo', template: 'game-2d' });
    assert.equal(game.status, 400);
    assert.match(game.data.error, /^template must be one of: empty, tier-list-restaurants, /);
    const unknown = await create({ name: 'Mystery', audience: 'solo', template: 'chess' });
    assert.equal(unknown.status, 400);
    const imported = await create({ name: 'Imported', audience: 'solo', template: 'game-3d', repoUrl: 'https://github.com/o/r' });
    assert.equal(imported.status, 400);
    const { rows } = await pool.query(`SELECT name FROM apps WHERE name IN ('Star catch', 'Mystery', 'Imported')`);
    assert.deepEqual(rows, [], 'a refused template creates nothing');
  });

  await t.test('the tables grant is per creator and selection is per project', async () => {
    const { rows: [user] } = await pool.query(
      "INSERT INTO users (username, password, is_admin, app_quota) VALUES ('pilot', 'x', TRUE, 10) RETURNING id, username");
    viewer = { ...user, isAdmin: true, canAdminWrite: true };
    const choose = (name, extra) => create({ name, audience: 'solo', framework: 2, ...extra });
    assert.equal((await choose('No grant')).status, 403);
    await pool.query('UPDATE users SET can_create_tables_projects = TRUE WHERE id = $1', [user.id]);
    const brief = 'Track loans and returns';
    const variant = async id => (await pool.query(
      'SELECT creation_variant FROM homeroom_bot_first_versions WHERE app_id = $1', [id])).rows[0]?.creation_variant;
    const ordinary = await create({ name: 'Ordinary', audience: 'solo', brief });
    assert.equal(await variant(ordinary.data.app.id), null);
    assert.equal((await made(ordinary.data.app.id)).framework, 1);
    assert.equal((await choose('Ready made', { template: 'grocery-list' })).status, 400);
    const submittedAt = new Date().toISOString();
    const selected = await choose('Selected', { brief, submittedAt });
    assert.equal(selected.status, 201, JSON.stringify(selected.data));
    const { VARIANT, resolve } = require('../src/framework2-creation/eligibility');
    const project = await made(selected.data.app.id);
    assert.equal(await variant(project.id), VARIANT, 'the pilot grant and selection are sufficient');
    assert.equal((await resolve(pool, project)).version, 2);
    await pool.query('UPDATE homeroom_bot_first_versions SET creation_variant = NULL WHERE app_id = $1', [project.id]);
    const report = require('../src/services/run-report');
    assert.equal((await report.build(pool, { appId: ordinary.data.app.id })).journey, undefined);
    const { journey } = await report.build(pool, { appId: project.id });
    assert.equal(journey.events.find(e => e.kind === 'request_received').clientAt, submittedAt);
    assert.equal(journey.issueNumber, null);
    assert.ok(!JSON.stringify(journey).includes(brief));
    await pool.query('UPDATE users SET can_create_tables_projects = FALSE WHERE id = $1', [user.id]);
    assert.equal((await choose('Revoked grant')).status, 403);
    assert.equal((await resolve(pool, project)).variant, VARIANT, 'revocation preserves in-flight assignment');
    const dm = require('../src/services/homeroom-bot-dm');
    const args = { app: project, user: viewer, brief };
    // An older project can already have an unassigned first version.
    await pool.query('UPDATE homeroom_bot_first_versions SET creation_variant = NULL, creation_contract_version = NULL WHERE app_id = $1', [project.id]);
    assert.equal(await dm.recordFirstVersion(pool, pool, config, args), false);
    await dm.startFirstVersion(pool, config, args);
    assert.equal(await variant(project.id), null, 'neither creation path backfills an older project');
    assert.equal(await resolve(pool, project), null);
    assert.equal((await made(selected.data.app.id)).framework, 2);
    const refused = await pool.query("SELECT 1 FROM apps WHERE name IN ('No grant', 'Ready made', 'Revoked grant')");
    assert.equal(refused.rowCount, 0);
  });

  await t.test('v2 timing is automatic for pilot creators and a privacy objection leaves the access plan unchanged', async () => {
    const { rows: [user] } = await pool.query(
      `INSERT INTO users (username, password, has_platform_access, can_create_tables_projects, app_quota)
       VALUES ('excludedpilot', 'x', TRUE, TRUE, 2) RETURNING id, username`);
    viewer = { ...user, hasPlatformAccess: true, isAdmin: false, canAdminWrite: false };
    const control = await create({ name: 'Control', audience: 'solo', framework: 2, brief: 'Track loans' });
    assert.equal(control.status, 201, JSON.stringify(control.data));
    const { resolve, VARIANT } = require('../src/framework2-creation/eligibility');
    const report = require('../src/services/run-report');
    assert.equal((await resolve(pool, await made(control.data.app.id))).variant, VARIANT);
    const { journey } = await report.build(pool, { appId: control.data.app.id });
    assert.equal(journey.events.find(e => e.kind === 'request_received').clientAt, null, 'server timing needs no client timestamp');
    await require('../src/services/journey-left-out').add(pool, { userId: user.id, reason: 'objected' });
    const reply = await create({ name: 'Opted out', audience: 'solo', framework: 2, brief: 'Track loans' });
    assert.equal(reply.status, 201, JSON.stringify(reply.data));
    const project = await made(reply.data.app.id);
    assert.equal((await report.build(pool, { appId: control.data.app.id })).journey, undefined, 'objection also erases earlier timing');
    assert.equal((await resolve(pool, project)).variant, VARIANT);
    assert.equal((await report.build(pool, { appId: project.id })).journey, undefined);
  });

  await t.test('a pilot project still gets the access plan when the transaction could not record its brief', async (t) => {
    const { rows: [user] } = await pool.query(
      `INSERT INTO users (username, password, has_platform_access, can_create_tables_projects, app_quota)
       VALUES ('pilotfallback', 'x', TRUE, TRUE, 2) RETURNING id, username`);
    viewer = { ...user, hasPlatformAccess: true, isAdmin: false, canAdminWrite: false };
    const dm = require('../src/services/homeroom-bot-dm');
    const record = t.mock.method(dm, 'recordFirstVersion', async () => { throw new Error('simulate savepoint failure'); });
    const reply = await create({ name: 'Fallback shelf', audience: 'solo', framework: 2, brief: 'Track book loans' });
    assert.equal(reply.status, 201, JSON.stringify(reply.data));
    assert.equal(record.mock.callCount(), 1);
    const project = await made(reply.data.app.id);
    const { resolve, VARIANT } = require('../src/framework2-creation/eligibility');
    assert.equal((await resolve(pool, project)).variant, VARIANT);
    assert.ok((await require('../src/services/run-report').build(pool, { appId: project.id })).journey);
  });

  await t.test('an older client\'s body still works, and a bad choice is a 400 before anything exists', async () => {
    viewer = { id: other.id, username: other.username, isAdmin: false, canAdminWrite: false };
    const legacy = await create({ name: 'Old client', collabVisibility: 'private', viewVisibility: 'public' });
    assert.equal(legacy.status, 201, JSON.stringify(legacy.data));
    assert.deepEqual([legacy.data.app.collab_visibility, legacy.data.app.view_visibility], ['private', 'public']);
    const bad = await create({ name: 'Bad', audience: 'solo', invitees: ['ada'] });
    assert.equal(bad.status, 400);
    const badRule = await create({ name: 'Bad rule', audience: 'open', governance: { approvers: 'everyone' } });
    assert.equal(badRule.status, 400);
  });
});
