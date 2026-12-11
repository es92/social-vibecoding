'use strict';
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const demoStates = require('../src/services/shots-demo-states');
const readyStates = require('../src/services/shots-ready-states');
const friends = require('../src/services/friends');
const { loadOnboarding } = require('../src/services/topochain/challenge-onboarding');
const { loadCadence } = require('../src/services/topochain/challenge-scorer');
const { TEMPLATE_JOIN_COLUMNS_SQL, buildChallengeListItem } = require('../src/routes/topochain/challenge-view');
const { attachForkLineage, accessFlags } = require('../src/routes/apps');
const suggestBack = require('../src/services/suggest-back');
const appAllowance = require('../src/services/app-allowance');
const { listPublicApps } = require('../src/services/public-app-directory');
const conversations = require('../src/services/conversations');
const botActivity = require('../src/services/homeroom-bot-activity');
const mayor = require('../src/services/homeroom-bot-mayor');
const { currentVotePredicateSql } = require('../src/services/pr-vote-revision');
const { composeInProgress } = require('../src/routes/issues');
const { resolveIssueProposalRefs } = require('../src/services/issue-proposal-ref');
const notificationsSvc = require('../src/services/notifications');
const { botRequestedBySql } = require('../src/services/bot-requested-by');
const limits = require('../src/services/limits');
const { tapsNow } = require('./lib/bot-replies');
const { pairOfCopies, cleanupPair, loadAppView, serveStandings, SLUG } = require('./lib/shots-demo-pair');

// Each demo state reads back through the platform's own code the way its
// screen needs it. Split from one 740-line case into four, one per group of
// states, so a failure or a hang names its group and the file stays inside
// the Node test-runner's limit. The states are installed once and read by
// every group: nothing here writes before a later group's read except where
// the original case did (a second install, a tap on an offer), so the pair is
// not reset between them.

after(cleanupPair);

let installOnce = null;
// Install every state once for this file, as the original single case did,
// and assert the ready-state personas match the brief. Memoized including its
// failure, so a later group fails at once with the same error.
function installedOnce(copies) {
  if (!installOnce) {
    installOnce = (async () => {
      const result = await demoStates.installDemoStates(
        { base: copies.base.input, head: copies.head.input }, demoStates.STATE_IDS);
      assert.deepEqual(result.skipped, []);
      // An author declaring a change is told the same people each is for
      // (shots-ready-states.js) as the brief tells the shots agent.
      const ready = new Map(readyStates.READY_STATES.map((state) => [state.id, state]));
      for (const state of result.installed) {
        assert.deepEqual([...ready.get(state.id).personas], [state.persona, ...(state.alsoFor || [])], state.id);
      }
      const pool = copies.base.pool;
      const ids = Object.fromEntries((await pool.query(
        `SELECT username, id FROM users WHERE username IN
           ('usernode-capture', 'usernode-capture-admin', 'usernode-shots-full-admin', 'staging-demo-general-lin',
            'staging-demo-general-ada')`))
        .rows.map((row) => [row.username, Number(row.id)]));
      return { result, pool, ids, member: ids['usernode-capture'] };
    })();
  }
  return installOnce;
}

test('proposals, challenges, remix and project room read back', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { pool, ids, member } = await installedOnce(copies);

  // A proposal whose only vote is the member's, on an earlier version.
  const { rows: [votes] } = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE ${currentVotePredicateSql('pv', 'cs')})::int AS counted,
            COUNT(*)::int AS cast, MIN(cs.active_users_at_promote) AS at_promote,
            MIN(cs.votes_required) AS required, MIN(cs.status) AS status
       FROM pr_votes pv JOIN chat_sessions cs ON cs.id = pv.session_id
      WHERE cs.id = $1 AND pv.user_id = $2`,
    [demoStates.IDS.proposal, member]
  );
  assert.deepEqual(votes, { counted: 0, cast: 1, at_promote: 1, required: null, status: 'promoted' });
  const { rows: tail } = await pool.query(
    `SELECT msg_type FROM chat_messages WHERE thread_type = 'session' AND thread_ref = $1`, [demoStates.IDS.proposal]);
  assert.deepEqual(tail.map((row) => row.msg_type), ['vote']);

  // A proposal of the member's to make the app private, flagged as the
  // platform flags one, whose only Yes is its author's.
  const { rows: [visibility] } = await pool.query(
    `SELECT cs.user_id, cs.status, cs.branch_name, cs.requires_explicit_approval, cs.explicit_approval_reason,
            COUNT(pv.*) FILTER (WHERE ${currentVotePredicateSql('pv', 'cs')})::int AS counted
       FROM chat_sessions cs LEFT JOIN pr_votes pv ON pv.session_id = cs.id
      WHERE cs.id = $1
      GROUP BY cs.id`,
    [demoStates.IDS.visibilityProposal]
  );
  assert.deepEqual(visibility, {
    user_id: member, status: 'promoted', branch_name: 'visibility/shots-fixture-990858',
    requires_explicit_approval: true, explicit_approval_reason: 'visibility', counted: 1,
  });

  // A live Ready verdict with its build, on the self app.
  const { rows: [verdict] } = await pool.query(
    `SELECT mode, verdict, build_ok, proposal_session_id FROM homeroom_bot_runs WHERE build_branch IS NOT NULL`);
  assert.deepEqual(verdict, { mode: 'live', verdict: 'ready', build_ok: true, proposal_session_id: demoStates.IDS.proposal });

  // First challenges, finished by every persona, so the group sits at the
  // end; an Always open challenge counted just now.
  for (const persona of ['usernode-capture', 'usernode-capture-admin', 'usernode-shots-full-admin']) {
    const onboarding = await loadOnboarding(pool, ids[persona], { eventId: 900501 });
    assert.deepEqual(onboarding.ids, [...demoStates.IDS.onboardingChallenges], persona);
    assert.deepEqual(onboarding.ids.map((id) => onboarding.progress.get(id).done), [true, true, true], persona);
  }
  const { rows: [rule] } = await pool.query(
    `SELECT r.interval_minutes, r.last_scored_at > NOW() - INTERVAL '1 minute' AS fresh, t.category
       FROM challenge_scoring_rules r JOIN challenges c ON c.id = r.challenge_id
       JOIN challenge_templates t ON t.id = c.challenge_template_id
      WHERE r.measure = 'TRY_APPS'`);
  assert.deepEqual(rule, { interval_minutes: 60, fresh: true, category: 'PERSISTENT' });

  // The fixture season is the newest active one, so "your standing" asks
  // for it; and the member finished the event's open challenge.
  const { rows: [active] } = await pool.query(
    `SELECT id FROM seasons WHERE internal = FALSE AND is_active = TRUE ORDER BY starts_at DESC, id DESC LIMIT 1`);
  assert.equal(Number(active.id), 900500);
  const { rows: [credit] } = await pool.query(
    `SELECT points FROM user_activities
      WHERE user_id = $1 AND challenge_id = 900507 AND metadata->>'kind' = 'challenge_completion'`,
    [member]);
  assert.equal(Number(credit.points), 50);

  // #7491: two more credits on that open challenge, written the way the
  // challenge scorer writes them, read the way the challenges route's
  // activityView reads them (`activityTimePrecision` and `credited_at`).
  const { activityTimePrecision } = require('../src/services/topochain/activity-time');
  const { rows: scorerCredits } = await pool.query(
    `SELECT points, description, activity_at, created_at, metadata
       FROM user_activities
      WHERE user_id = $1 AND challenge_id = 900507 AND source = 'challenge_scorer'
      ORDER BY activity_at DESC`,
    [member]
  );
  assert.equal(scorerCredits.length, 2);
  assert.deepEqual(scorerCredits.map((row) => activityTimePrecision(row)), ['instant', 'day']);
  const [precise, dayOnly] = scorerCredits;
  assert.equal(Number(precise.points), 10);
  assert.equal(Number(dayOnly.points), 15);
  for (const row of scorerCredits) {
    assert.match(row.description, /^\[shots fixture\] /);
    assert.ok(new Date(row.created_at).getTime() > new Date(row.activity_at).getTime(), row.description);
  }
  // A date with no time of day is pinned at noon UTC, where activity-time.js
  // puts one, so the list can draw the day alone.
  const noon = new Date(dayOnly.activity_at);
  assert.deepEqual([noon.getUTCHours(), noon.getUTCMinutes(), noon.getUTCSeconds()], [12, 0, 0]);
  // Installing again on the same copy sees its own rows and skips.
  const scorerState = demoStates.STATES.find((state) => state.id === 'shots-demo-member-scorer-credits-v1');
  assert.equal(await scorerState.free(pool, { member: { id: member } }), false);

  // A friend request to the member, on the profile and not in the bell,
  // whose badge would be on every screen.
  const list = await friends.listFor(pool, member);
  assert.deepEqual(list.incoming.map((person) => person.username), ['staging-demo-general-lin']);

  // This week, read as the Challenges tab reads its event (routes/topochain/
  // public.js): the two weekly challenges and the one scored on sending a
  // proposal, grouped by their cards' label, each open for three more days.
  // Only the proposal one and the Always open one are counted: hourly, and
  // just now, so their cards say when they are next counted.
  const { rows: listed } = await pool.query(
    `SELECT c.id, c.season_event_id, c.challenge_template_id, c.enabled, c.completed,
            c.goal, c.task, c.reward, c.description, c.requirements,
            c.schedule_start, c.schedule_end, c.reward_logic, c.cta_button, c.cta_label, c.cta_link,
            c.metric_type, c.metric_target, c.metric_label,
            ${TEMPLATE_JOIN_COLUMNS_SQL}
       FROM challenges c JOIN challenge_templates ct ON ct.id = c.challenge_template_id
      WHERE c.season_event_id = 900501 AND c.enabled = TRUE
      ORDER BY c.display_order ASC, c.id ASC`);
  const thisWeek = listed.map(buildChallengeListItem).filter((item) => item.card_preview.label === 'WEEKLY');
  assert.deepEqual(thisWeek.map((item) => item.id), [...demoStates.IDS.weeklyChallenges, demoStates.IDS.proposalChallenge]);
  for (const item of thisWeek) {
    const left = new Date(item.effective.schedule_end).getTime() - Date.now();
    assert.ok(new Date(item.effective.schedule_start).getTime() < Date.now(), item.id);
    assert.ok(left > 2 * 86400000 && left <= 3 * 86400000, `${item.id} has three days left`);
    assert.ok(!item.completed && item.enabled, item.id);
  }
  const cadence = await loadCadence(pool, 900501, listed, { defaultMinutes: 10 });
  assert.deepEqual([...cadence.keys()].sort(), [demoStates.IDS.alwaysOpenChallenge, demoStates.IDS.proposalChallenge]);
  const counted = cadence.get(demoStates.IDS.proposalChallenge);
  assert.equal(counted.intervalMinutes, 60);
  assert.ok(Date.now() - counted.lastScoredAt < 60000);
  const { rows: [proposalRule] } = await pool.query(
    `SELECT measure, enabled FROM challenge_scoring_rules WHERE challenge_id = $1`, [demoStates.IDS.proposalChallenge]);
  assert.deepEqual(proposalRule, { measure: 'PROPOSAL_SENT', enabled: true });

  // A remix of the member's: its ⋯ offers them "Suggest this back", read
  // through the app payload's lineage and the dialog's own condition, and
  // the dialog's preview says why a copy cannot send it.
  const { rows: [remix] } = await pool.query('SELECT * FROM apps WHERE slug = $1', ['shots-demo-member-remix']);
  assert.equal(Number(remix.id), demoStates.IDS.memberRemix);
  assert.deepEqual([remix.collab_visibility, remix.view_visibility, remix.self_hosted], ['private', 'private', false]);
  const { rows: [owner] } = await pool.query(
    `SELECT cm.source FROM community_members cm WHERE cm.community_id = $1 AND cm.user_id = $2`,
    [remix.community_id, member]);
  assert.equal(owner.source, 'creator');
  const payload = { ...remix };
  await attachForkLineage(pool, payload);
  const { loadTsx } = require('./lib/render-tsx');
  const { suggestBackTarget } = loadTsx('frontend/src/features/dev-board/suggest-back-dialog.tsx');
  assert.deepEqual(suggestBackTarget(payload, member), { slug: 'staging-demo-forkable', name: 'Staging demo forkable app' });
  assert.equal(suggestBackTarget(payload, ids['usernode-capture-admin']), null, 'only its owner is offered it');
  const suggested = await suggestBack.preview({ pool, user: { id: member, username: 'usernode-capture' }, fork: remix });
  assert.equal(suggested.reason.code, 'lineage_missing');
  assert.equal(suggested.original.slug, 'staging-demo-forkable');

  // A project of the member's with a GitHub repository: App settings' Access
  // section is live on it (can_manage plus a repo_url), where the member's
  // other fixture apps have no repository and show the read-only line. The
  // repository address is well formed but fake, as the visibility-pr route's
  // parse expects one to be.
  const { rows: [accessApp] } = await pool.query('SELECT * FROM apps WHERE slug = $1',
    ['shots-demo-member-walking-club']);
  assert.equal(Number(accessApp.id), demoStates.IDS.accessApp);
  assert.equal(Number(accessApp.created_by), member);
  assert.deepEqual([accessApp.collab_visibility, accessApp.view_visibility, accessApp.self_hosted],
    ['private', 'private', false]);
  assert.match(accessApp.repo_url, /github\.com\/([^/]+)\/([^/]+)/);
  assert.equal(accessFlags(accessApp, { id: member }, true).can_manage, true,
    'its maker can manage it, so App settings opens with the Access section live');
  assert.equal(accessFlags(accessApp, { id: ids['usernode-capture-admin'] }, true).can_manage, false,
    'the read-only admin, with no admin flags, does not manage it');
  const { rows: [collab] } = await pool.query(
    `SELECT status FROM app_collaborators WHERE app_id = $1 AND user_id = $2`,
    [accessApp.id, member]);
  assert.equal(collab.status, 'member');

  // #7137: a public project whose app answers a guest, read through the
  // directory the signed-out project page reads: in the reserved block,
  // public to see, and guest-ready while still asking a visitor with no
  // credential at all to sign in (so its page shows Open).
  const { rows: [guestProject] } = await pool.query(
    'SELECT id, slug, name, view_visibility FROM apps WHERE id = $1', [demoStates.IDS.guestProjectApp]);
  assert.ok(guestProject, 'the guest-ready project is written');
  assert.equal(guestProject.name, '[shots fixture] Puzzle club');
  assert.equal(guestProject.view_visibility, 'public');
  const [reservedLow, reservedHigh] = demoStates.RESERVED_RANGE;
  assert.ok(Number(guestProject.id) >= reservedLow && Number(guestProject.id) <= reservedHigh,
    'its id is in the reserved block');
  const [directoryProject] = await listPublicApps(pool, { slug: guestProject.slug });
  assert.equal(directoryProject.slug, guestProject.slug);
  assert.equal(directoryProject.guest_ready, true, 'a guest can open it');
  assert.equal(directoryProject.requires_login, true,
    'a visitor with no credential at all is still asked to sign in');

  // Room to make projects (PR 4777): the member owns the four projects the
  // states above made, and both the member and the read-only admin have
  // five slots free beside what they own, read through the allowance the
  // make screen and POST /api/apps read. Five free hides the allowance card
  // (app-allowance.tsx allowanceWorthShowing) as for anybody with room.
  const memberRoom = await appAllowance.read(pool, { id: member });
  assert.deepEqual(memberRoom.quota, { used: 4, limit: 9, remaining: 5 });
  assert.equal(memberRoom.canCreateApps, true);
  const adminRoom = await appAllowance.read(pool, { id: ids['usernode-capture-admin'] });
  assert.deepEqual(adminRoom.quota, { used: 0, limit: 5, remaining: 5 });
  assert.equal(adminRoom.canCreateApps, true);
  // A project whose setup stopped (as every one made on a copy does) holds
  // no slot, so making one never uses the room up.
  await pool.query(`UPDATE apps SET status = 'error' WHERE id = $1`, [demoStates.IDS.firstVersionApp]);
  assert.equal((await appAllowance.read(pool, { id: member })).quota.remaining, 6);
  await pool.query(`UPDATE apps SET status = 'running' WHERE id = $1`, [demoStates.IDS.firstVersionApp]);
});

test("the member's chat with Homeroom bot and its threads read back", { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { pool, member } = await installedOnce(copies);
  const { loadTsx } = require('./lib/render-tsx');

  // The member's chat with the Homeroom bot, read as the member: its cards
  // through the cards' own reader. Nothing went to the bell.
  const viewer = { id: member, username: 'usernode-capture' };
  const { cards: allCards } = await botActivity.cardsFor(pool, { user: viewer });
  const chats = await conversations.listConversations(pool, viewer);
  const chat = chats.find((conversation) => conversation.id === demoStates.IDS.botConversation);
  assert.equal(chat.homeroomBot, true);
  assert.equal(chat.unreadCount, 0);
  // The rows in the bell are the voted-live state's and the bot's three
  // rings. The voted-live row is stored unread, as merge time writes it;
  // #5487: the bell's list hides it now. The bot's three rings are read.
  const { rows: bellRows } = await pool.query('SELECT kind, read_at FROM notifications ORDER BY id');
  assert.deepEqual(bellRows.map((row) => [row.kind, !!row.read_at]),
    [['voted_change_merged', false], ['build_needs_you', true], ['build_needs_you', true], ['build_needs_you', true]]);

  // In the same chat, the plan for the member's new project,
  // answered with Build it, and the bot's thanks under it: the card Build
  // it moved under the plan, read through the chat's own layout and the
  // cards' reader. Its build waits its turn, so its line is Building it,
  // and the plan carries its state. Under it: the close offer's pair, the
  // drafted request's pair (#4605) and, newest of all, the laid-out answer
  // (#6975).
  // 14 Nov 2026: Main Chat is gone, and what these states say is in threads
  // (the first version's own, and each ask's with its offer under it). Read
  // flat here, every message in the order it was written, so the states'
  // order is still what is pinned; the threads are checked after.
  const whole = async () => {
    const { rows } = await pool.query(
      'SELECT id FROM conversation_messages WHERE conversation_id = $1 AND deleted_at IS NULL ORDER BY id',
      [demoStates.IDS.botConversation]);
    const out = [];
    for (const row of rows) out.push(await conversations.getMessage(pool, viewer, demoStates.IDS.botConversation, row.id));
    return out;
  };
  const messages = await whole();
  const { planLayout, isPlanMessage, planState } = loadTsx('frontend/src/features/messages/bot-plan.tsx');
  const { isThanksMessage, thanksLine } = loadTsx('frontend/src/features/messages/bot-thanks-card.tsx');
  const plan = messages.find(isPlanMessage);
  const thanks = messages.find(isThanksMessage);
  assert.equal(planState(plan.metadata.homeroomBot), 'built');
  assert.equal(plan.metadata.homeroomBot.firstVersion, true);
  assert.equal(thanks.content, botActivity.thanksText('[shots fixture] Book club'));
  assert.equal(thanks.id, messages.at(-11).id, 'under it the close offer\'s pair, the drafted request\'s pair, the laid-out answer and the live draft\'s thread');
  assert.ok(plan.id < thanks.id, 'the plan, then the thanks under it');
  // The plan and its thanks card are replies in the first version's thread
  // now, in that order. Read as the thread shows them (its replies, with no
  // thread above them), the card Build it moved sits under the plan.
  const inThread = messages.filter((m) => m.threadRootId === plan.threadRootId).map((m) => ({ ...m, threadRootId: null }));
  const layout = planLayout(inThread);
  assert.equal(layout.cardOf.get(plan.id), thanks.id);
  assert.ok(!layout.hidden.has(thanks.id));
  const thanksCard = allCards.find((card) => card.messageId === thanks.id);
  assert.equal(thanksCard.links.request, '#app/shots-demo-member-book-club/dev/issues/1');
  assert.deepEqual([thanksCard.state, thanksCard.stage], ['working', 'build_queued']);
  assert.deepEqual(thanksLine(thanksCard), { line: 'building', note: 'usually 10 to 25 min', words: null });
  // The project is the member's, Just you, and has no first-version
  // record, so no Home tile turns a build line for it.
  const { rows: [project] } = await pool.query(
    `SELECT a.created_by, a.view_visibility,
            (SELECT COUNT(*)::int FROM homeroom_bot_first_versions f WHERE f.app_id = a.id) AS first_versions
       FROM apps a WHERE a.id = $1`, [demoStates.IDS.firstVersionApp]);
  assert.deepEqual(project, { created_by: member, view_visibility: 'private', first_versions: 0 });

  // Third to last in the same chat, the bot's offer to open a vote on
  // closing request #900001, quoting the member's message that says it is
  // done, with the words, buttons and open action a live offer has
  // (homeroom-bot-mayor.js offer). The drafted request's pair follows it,
  // then the laid-out answer's, then the live draft's thread.
  const [ask, offered] = messages.slice(-10, -8);
  assert.equal(ask.sender.id, member);
  assert.equal(offered.threadRootId, ask.id, 'the offer is under the ask, in the ask\'s thread');
  const { rows: [action] } = await pool.query(
    'SELECT * FROM bot_cards WHERE message_id = $1', [offered.id]);
  assert.deepEqual([action.kind, action.status, action.source_issue_number, action.user_id],
    ['close_request', 'open', 900001, member]);
  const why = 'You said dark mode now stays on after a refresh, so this request looks done.';
  assert.equal(action.details, why);
  assert.equal(offered.content, mayor.closeOfferText({
    name: 'Homeroom', issueNumber: 900001, title: '[Mock] Dark mode toggle resets after refresh', why }));
  assert.deepEqual(offered.metadata.homeroomBot,
    mayor.closeOfferMeta({ app: { slug: SLUG }, name: 'Homeroom', actionId: action.id, issueNumber: 900001 }));
  assert.deepEqual(offered.metadata.homeroomBot.actions.map((a) => a.label), ['Propose to close', 'Keep it open']);
  // A tap reads the request from GitHub again, which a copy cannot, and
  // says so rather than opening a vote.
  const tapped = await mayor.decideOfferTap(pool, {}, {
    user: viewer, actionId: action.id, choice: 'yes', deps: { replies: tapsNow(pool, {}, { github: { isEnabled: () => false } }) },
  });
  assert.equal(tapped.ok, true);
  // 18 Nov 2026: one card per action. The offer's card says it, in place
  // (mayor.settleOnCard), and no message under it says it again.
  const after = await whole();
  assert.equal(after.length, messages.length, 'no message under the card');
  const settled = after.find((m) => m.id === offered.id).metadata.homeroomBot.outcome;
  assert.deepEqual([settled.state, settled.text], ['failed', 'I couldn\'t propose closing it just now. Try again in a minute.']);
  // The copies hold the two states' own open close votes and no other: the
  // one a change closes (#6989) and the one Needs you lists (#7390), so the
  // failed tap above added none.
  assert.equal((await pool.query(
    'SELECT COUNT(*)::int AS n FROM issues WHERE kind = \'close_issue\' AND id <> ALL($1::bigint[])',
    [[demoStates.IDS.closeVote, demoStates.IDS.closeVoteNeeds]])).rows[0].n, 0);

  // Second to last of the older pairs in the same chat, the bot's drafted
  // request (#4605): quoting the member's message that asked for one, with
  // the words, buttons and open action a live offer has
  // (homeroom-bot-mayor.js offer). The laid-out answer's pair follows it,
  // then the live draft's thread.
  const [fileAsk, fileOffer] = messages.slice(-8, -6);
  assert.equal(fileAsk.sender.id, member);
  assert.equal(fileOffer.threadRootId, fileAsk.id, 'the draft is under the ask, in the ask\'s thread');
  // Before the live draft's thread, the bot's laid-out answer (#6975): the
  // member's question about a weekly book club and, under it, a chat reply
  // with the same words drawn as a heading, a list and a table. Nothing is
  // recorded for it as news about a request.
  const [layoutAsk, layoutReply] = messages.slice(-6, -4);
  assert.equal(layoutAsk.sender.id, member);
  assert.equal(layoutReply.threadRootId, layoutAsk.id, 'the answer is under the question, in its thread');
  assert.equal(layoutReply.metadata.homeroomBot.kind, 'chat');
  assert.ok(layoutReply.metadata.homeroomBot.html.trim());
  assert.equal((await pool.query(
    'SELECT COUNT(*)::int AS n FROM homeroom_bot_dm_messages WHERE message_id = $1', [layoutReply.id])).rows[0].n, 0);
  // Last in the same chat (#7145), the live draft's thread: the member's ask,
  // the bot's reply, the member's second ask and the bot's reply saying the
  // change is saved on the draft. The chat's newest message is read.
  const [liveAsk, liveDone, liveAgain, liveSaved] = messages.slice(-4);
  assert.equal(liveAsk.sender.id, member);
  for (const reply of [liveDone, liveSaved]) {
    assert.equal(reply.threadRootId, liveAsk.id, 'the bot\'s replies are in the ask\'s thread');
    assert.deepEqual(reply.metadata.homeroomBot, { kind: 'chat' });
  }
  assert.equal(liveAgain.sender.id, member);
  assert.equal(liveAgain.threadRootId, liveAsk.id);
  assert.equal(chat.latestMessage.id, liveSaved.id);
  // The threads the Homeroom bot page lists for them: the first version's
  // (opened by the line that says it is being set up, holding its plan and
  // the thanks), each ask's with its reply, and the live draft's own thread.
  // Each is read, so the chat's count, the sum of its threads', is zero
  // (above).
  const platformApp = Number((await pool.query('SELECT id FROM apps WHERE slug = $1', [SLUG])).rows[0].id);
  const { rows: listedThreads } = await pool.query(
    `SELECT p.kind, p.root_message_id, p.app_id, p.last_read_message_id FROM private_threads p
      WHERE p.user_id = $1 AND p.conversation_id = $2 ORDER BY p.root_message_id`,
    [member, demoStates.IDS.botConversation]);
  assert.deepEqual(listedThreads.map((t) => [t.kind, t.root_message_id, t.app_id, t.last_read_message_id]), [
    ['first_version', plan.threadRootId, demoStates.IDS.firstVersionApp, thanks.id],
    ['idea', ask.id, null, offered.id],
    ['idea', fileAsk.id, null, fileOffer.id],
    ['idea', layoutAsk.id, null, layoutReply.id],
    ['ask', liveAsk.id, platformApp, liveSaved.id],
  ]);
  assert.equal(thanks.threadRootId, plan.threadRootId, 'the plan and the thanks are in one thread');
  const firstOpener = messages.find((m) => m.id === plan.threadRootId);
  assert.equal(firstOpener.metadata.homeroomBot.kind, 'first_version_started');
  assert.match(firstOpener.content, /I'm setting up \[shots fixture\] Book club now\./);
  const page = await require('../src/services/ai-work').privateFor(pool, { user: viewer });
  assert.equal(page.find((t) => t.rootId === plan.threadRootId).title, '[shots fixture] Book club, first version');
  const { rows: [fileAction] } = await pool.query(
    'SELECT * FROM bot_cards WHERE message_id = $1', [fileOffer.id]);
  assert.deepEqual([fileAction.kind, fileAction.status, fileAction.user_id],
    ['file_request', 'open', member]);
  assert.equal(fileAction.details, 'Show insights week by week, not only as a total.');
  assert.equal(fileOffer.content, [
    'Here is the request I\'d file on Homeroom.',
    '',
    '**Homeroom** · new request: Week by week tracking in insights',
    '',
    'Show insights week by week, not only as a total.',
    '',
    '**Where:** the insights page',
    '',
    '**Related:**',
    '- #6230 One detail column for plans and designs: build together, it is the same column',
    '',
    '**Still undecided:**',
    '- Whether a week starts on Monday or on Sunday',
    '',
    // #7136: the file the seeded draft carries.
    '**Files it carries:** demo-site.zip (4 KB). Anyone who can see the request sees their names, and its build can open them.',
    '',
    '**Done when:**',
    '- Insights show week by week, not only as a total',
    '- The same weeks are counted however the list is sorted',
  ].join('\n'));
  const { draftExtras, ...cardMeta } = fileOffer.metadata.homeroomBot;
  assert.deepEqual(cardMeta, mayor.confirmMeta('file_request', {
    app: { slug: SLUG }, name: 'Homeroom', actionId: fileAction.id, question: 'File this as a request on Homeroom?',
  }));
  // #6251: the picture the draft names is on the draft's own message.
  const { rows: draftPictures } = await pool.query(
    "SELECT filename FROM conversation_message_attachments WHERE message_id = $1 AND kind = 'image'", [fileOffer.id]);
  assert.deepEqual(draftPictures.map((r) => r.filename), ['insights.png']);
  // And on the person's own message, as the attachment offer_request names.
  const { rows: askPictures } = await pool.query(
    "SELECT filename, user_id FROM conversation_message_attachments WHERE message_id = $1 AND kind = 'image'",
    [fileAsk.id]);
  assert.deepEqual(askPictures, [{ filename: 'insights.png', user_id: member }]);
  // #7136: and the file they attached, which the draft carries as a list
  // rather than a second copy (a 20 MB zip is not stored twice).
  const { rows: askFiles } = await pool.query(
    "SELECT filename FROM conversation_message_attachments WHERE message_id = $1 AND kind <> 'image'", [fileAsk.id]);
  assert.deepEqual(askFiles.map((r) => r.filename), ['demo-site.zip']);
  assert.deepEqual(draftExtras, {
    attachmentIds: (await pool.query("SELECT id FROM conversation_message_attachments WHERE message_id = $1 AND kind = 'image'", [fileAsk.id]))
      .rows.map((r) => r.id),
    // #7136: the zip the same seeded message carries, listed by name and size.
    fileIds: (await pool.query("SELECT id FROM conversation_message_attachments WHERE message_id = $1 AND kind <> 'image'", [fileAsk.id]))
      .rows.map((r) => r.id),
    files: (await pool.query("SELECT id, filename, size_bytes FROM conversation_message_attachments WHERE message_id = $1 AND kind <> 'image'", [fileAsk.id]))
      .rows.map((r) => ({ id: r.id, name: r.filename, size: r.size_bytes })),
    related: [{ number: 6230, title: 'One detail column for plans and designs', relation: 'build_together', why: 'it is the same column' }],
    context: { saw: 'the insights page' },
    undecided: ['Whether a week starts on Monday or on Sunday'],
    doneWhen: ['Insights show week by week, not only as a total', 'The same weeks are counted however the list is sorted'],
    chatHref: '#workshop',
  });
  assert.deepEqual(fileOffer.metadata.homeroomBot.actions.map((a) => a.label), ['File it', 'Not now']);
});

test('requests, standings and the bell read back', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { pool, ids, member } = await installedOnce(copies);

  // A request whose change waits for approval, as the Requests board reads
  // it (routes/issues.js GET /github-issues): the change in progress on it,
  // the change that addresses it, and no session the viewer started from it.
  // To the member it reads "Waiting for approval · you", to an admin by the
  // member's name, and neither is offered Build it now.
  const request = 900017;
  const { rows: linked } = await pool.query(
    `SELECT UNNEST(cs.linked_issues) AS n, cs.id, cs.user_id, cs.status, cs.shared_at,
            cs.last_activity_at, cs.created_at, u.username
       FROM chat_sessions cs LEFT JOIN users u ON u.id = cs.user_id
      WHERE cs.app_id = (SELECT id FROM apps WHERE slug = $1) AND cs.is_headless = FALSE
        AND cardinality(cs.linked_issues) > 0 AND u.is_synthetic IS NOT TRUE
        AND cs.status IN ('active', 'promoted', 'merging')`,
    [SLUG]
  );
  const onRequest = linked.filter((row) => Number(row.n) === request);
  assert.deepEqual(onRequest.map((row) => Number(row.id)), [demoStates.IDS.awaitingProposal]);
  const { rows: startedFrom } = await pool.query(
    'SELECT 1 FROM chat_sessions WHERE created_from_issue_number = $1', [request]);
  assert.equal(startedFrom.length, 0);
  const appId = (await pool.query('SELECT id FROM apps WHERE slug = $1', [SLUG])).rows[0].id;
  for (const [viewerId, username, label] of [
    [member, 'usernode-capture', 'Waiting for approval · you'],
    [ids['usernode-capture-admin'], 'usernode-capture-admin', 'Waiting for approval · usernode-capture'],
  ]) {
    const issue = {
      number: request, title: '[Mock] Issue with an open proposal against it', body: '', htmlUrl: '',
      bounty_count: 0, my_bounty: false, created_by_username: 'staging-tester', headless: null, bot: null,
      in_progress: composeInProgress(onRequest, [], viewerId),
      myPrSessionId: null,
      addressed_by: (await resolveIssueProposalRefs(pool, appId, [request], viewerId)).get(request) || null,
      chatCount: 0, lastMessageAt: null, title_fallback: false, priority: null, assignee: null, category: null,
    };
    const AppView = loadAppView({ id: viewerId, username });
    assert.equal(issue.addressed_by.state, 'review');
    assert.equal(AppView._inProgressChipSpec(issue).label, label);
    assert.equal(AppView._issueAwaitingApproval(issue), true);
    assert.equal(AppView._issuePrimaryActionSpec(issue), null, 'no Build it now');
  }

  // Standings rows that open onto recorded activities, read through the
  // Leaderboard's own routes: the season's board names three players by a
  // handle, and the drill-down the pane asks for with that handle lists
  // their two activities each, with when each happened. Players the state
  // does not name keep no handle.
  const origin = await serveStandings(t, pool, copies);
  const board = await (await fetch(`${origin}/api/v4/leaderboard`)).json();
  assert.equal(board.data.event.id, 900501);
  const named = board.data.leaderboard.filter((row) => row.discord);
  assert.deepEqual(named.map((row) => row.display_name).sort(),
    ['shots_fixture_ada', 'shots_fixture_bo', 'shots_fixture_cy']);
  assert.ok(board.data.leaderboard.some((row) => !row.discord && row.display_name), 'participant 3 is left alone');
  // #5807: a player the state gave no handle still carries a row_ref, and
  // the drill-down the pane asks for with it opens (nothing recorded for
  // them, so the list is empty — not the "No identifier" line).
  for (const row of board.data.leaderboard.filter((r) => !r.discord)) {
    assert.match(row.row_ref, /^[A-Za-z0-9_-]{22}$/, row.display_name);
    const drill = await (await fetch(`${origin}/api/v4/leaderboard/user-activities?season_event_id=900501`
      + `&participant_ref=${encodeURIComponent(row.row_ref)}`)).json();
    assert.equal(drill.success, true, row.display_name);
    assert.deepEqual(drill.data, []);
  }
  for (const row of named) {
    const drill = await (await fetch(`${origin}/api/v4/leaderboard/user-activities?season_event_id=900501`
      + `&participant_identifier=${encodeURIComponent(row.bech32m || row.discord)}`)).json();
    assert.equal(drill.success, true, row.discord);
    assert.equal(drill.data.length, 2, row.discord);
    assert.deepEqual(drill.data.map((a) => a.activity_type).sort(), ['bug', 'onchain']);
    for (const activity of drill.data) {
      assert.match(activity.description, /^\[shots fixture\] /);
      assert.ok(Date.parse(activity.activity_at) < Date.now(), 'it says when it happened');
    }
  }

  // The graded fixture row (#3200): ada's "Reported a reproducible bug."
  // carries the grader's reason in the drill-down's own response, so the
  // activity row can show why it earned its points. Her other row and the
  // other players' rows stay ungraded.
  const ada = named.find((row) => row.display_name === 'shots_fixture_ada');
  const adaDrill = await (await fetch(`${origin}/api/v4/leaderboard/user-activities?season_event_id=900501`
    + `&participant_identifier=${encodeURIComponent(ada.bech32m || ada.discord)}`)).json();
  const adaBug = adaDrill.data.find((a) => a.activity_type === 'bug');
  assert.equal(adaBug.metadata.grade.reason,
    'Says what broke, where, and what was expected. Easy to act on.');
  assert.equal(adaDrill.data.find((a) => a.activity_type === 'onchain').metadata.grade, undefined,
    'her ungraded row carries no grade');
  for (const row of named.filter((r) => r !== ada)) {
    const drill = await (await fetch(`${origin}/api/v4/leaderboard/user-activities?season_event_id=900501`
      + `&participant_identifier=${encodeURIComponent(row.bech32m || row.discord)}`)).json();
    assert.ok(drill.data.every((a) => !(a.metadata || {}).grade), row.display_name);
  }
  // A second install re-writes the same grade onto the same row: nothing
  // new appears, and the row count stays at two per player.
  const again = await demoStates.installDemoStates({ base: copies.base.input, head: copies.head.input },
    ['shots-demo-standings-graded-v1']);
  assert.deepEqual(again.skipped, []);
  assert.deepEqual(again.installed.map((s) => s.id), ['shots-demo-standings-graded-v1']);
  const { rows: [activities] } = await copies.base.pool.query(
    `SELECT COUNT(*)::int AS n, COUNT(DISTINCT user_id)::int AS players FROM user_activities
      WHERE metadata->>'fixture' = $1 AND challenge_id = ANY($2::bigint[])`,
    ['shots-demo', [900505, 900506]]);
  assert.deepEqual(activities, { n: 6, players: 3 });
  const { rows: [graded] } = await copies.base.pool.query(
    `SELECT COUNT(*)::int AS n FROM user_activities
      WHERE metadata->>'fixture' = $1 AND metadata ? 'grade'`, ['shots-demo']);
  assert.equal(graded.n, 1, 'exactly one graded fixture row, still');

  // A change the member voted on that went live, and its row, read through
  // the bell's own reader (#4787). #5487: the bell no longer lists a
  // went-live row about a merged change (MERGED_HIDDEN_KINDS), so listForUser
  // returns none of them and the count does not include it; the row itself
  // is stored all the same (the raw bellRows above) and the exact lookup
  // still resolves it, live rather than going live.
  const bell = await notificationsSvc.listForUser(pool, member);
  const votedLive = bell.filter((row) => row.kind === 'voted_change_merged');
  assert.equal(votedLive.length, 0, 'the went-live news about a merged change is off the list');
  assert.equal(await notificationsSvc.countUnread(pool, member), 0);
  const stored = await notificationsSvc.getForUser(pool, member, (await pool.query(
    `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'voted_change_merged' AND session_id = $2`,
    [member, demoStates.IDS.votedLiveProposal])).rows[0].id);
  assert.equal(Number(stored.session_id), demoStates.IDS.votedLiveProposal);
  assert.equal(stored.session_status, 'merged', 'live, not going live');
  assert.equal(stored.pr_title, '[shots fixture] Bigger buttons on the request list');
  assert.equal(stored.app_slug, SLUG);
  assert.equal(stored.read_at, null);
  // Homeroom bot's three rings, through the same reader: in the member's
  // chat with the bot, so the bell lists them, newest first, worded from
  // their detail as the push and the bell word it (16 Oct 2026).
  const notifyCopy = require('../src/services/homeroom-bot-notify-copy');
  const rings = bell.filter((row) => row.kind === 'build_needs_you');
  assert.equal(rings.length, 3);
  assert.ok(rings.every((row) => Number(row.conversation_id) === demoStates.IDS.botConversation && row.read_at));
  const said = rings.map((row) => notifyCopy.parseBotDetail(row.detail));
  assert.deepEqual(said.map((d) => [d.moment, d.said, d.issueNumber]), [
    ['needs_you', 'question', demoStates.IDS.botRingRequests[0]],
    ['needs_you', 'decide', demoStates.IDS.botRingRequests[1]],
    ['needs_you', 'blocked', demoStates.IDS.botRingRequests[2]],
  ]);
  assert.deepEqual(said.map((d) => d.requestTitle), ['[shots fixture] A weekly dinner rota', '', '[shots fixture] Add a search box'],
    'the middle one\'s title was never kept');
  const { rows: [votedOn] } = await pool.query(
    `SELECT pv.vote, cs.user_id, cs.status FROM pr_votes pv JOIN chat_sessions cs ON cs.id = pv.session_id
      WHERE pv.session_id = $1 AND pv.user_id = $2`, [demoStates.IDS.votedLiveProposal, member]);
  assert.deepEqual([votedOn.vote, votedOn.user_id, votedOn.status], ['yes', ids['usernode-capture-admin'], 'merged']);
});

test('Your work and change progress read back', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { result, pool, ids, member } = await installedOnce(copies);

  // A change Homeroom bot built from the member's request, up for a vote:
  // the bot's account made it, from the request it links, and the shared
  // fragment the Workshop's payloads carry (requested_by_me) reads it as
  // the member's and nobody else's, so it is their Your work, by the bot.
  const { rows: [botBuilt] } = await pool.query(
    `SELECT cs.status, cs.check_state, cs.linked_issues, u.username, u.is_synthetic,
            ${botRequestedBySql('cs', '$2')} AS mine, ${botRequestedBySql('cs', '$3')} AS admins
       FROM chat_sessions cs JOIN users u ON u.id = cs.user_id WHERE cs.id = $1`,
    [demoStates.IDS.botBuiltProposal, member, ids['usernode-capture-admin']]);
  assert.deepEqual(botBuilt, {
    status: 'promoted', check_state: 'pending', linked_issues: [demoStates.IDS.botBuiltRequest],
    username: 'homeroom_bot', is_synthetic: true, mine: true, admins: false,
  });
  const memberView = loadAppView({ id: member, username: 'usernode-capture' });
  assert.equal(memberView._botBuilt(botBuilt), true);

  // A change of the member's whose checks are part-way through, read the
  // way the Testing card and the Workshop row's Checks chip read it: the
  // slower half is the declared checks', three quarters done (#4727).
  const { rows: [partWay] } = await pool.query(
    `SELECT id, status, user_id, staging_url, check_state, check_phase, checks_progress
       FROM chat_sessions WHERE id = $1`, [demoStates.IDS.checksProposal]);
  assert.deepEqual([partWay.status, partWay.user_id, partWay.check_state, partWay.check_phase],
    ['promoted', member, 'pending', 'testing']);
  const testingCard = JSON.parse(JSON.stringify(memberView._changeTestingView(partWay)));
  assert.deepEqual(testingCard.segments.map((s) => [s.pct, s.state]), [[100, 'done'], [74, 'moving']]);
  assert.match(testingCard.note[0], /three quarters done/);
  const chip = JSON.parse(JSON.stringify(memberView._checksChipProgress(
    memberView._checksProgressView(partWay), true, partWay.checks_progress)));
  assert.deepEqual(chip, { done: 620, total: 840, pct: 74, text: '620 of 840 checks done' });
  assert.equal(partWay.checks_progress.unit.done, true, 'the unit suite finished');

  // Homeroom bot's tab, read through its own reader (ai-work.js workFor),
  // as the member: under Waiting & in progress, their request whose build
  // waits its turn, their request nobody picked up (which the tab folds
  // under Not moving), and their change on a project of somebody else's
  // whose one vote is in while its checks still run (18 Nov 2026).
  const tab = await require('../src/services/ai-work').workFor(pool, {
    user: { id: member, username: 'usernode-capture' }, showSelfHosted: true,
  });
  const queuedRow = tab.waiting.find((row) => row.app?.slug === SLUG && row.number === demoStates.IDS.queuedRequest);
  assert.ok(queuedRow, 'the request waiting its turn is listed under Waiting');
  assert.equal(queuedRow.title, '[shots fixture] Show who is online on the members page');
  assert.deepEqual([queuedRow.work.stage, queuedRow.work.line?.code], ['building', 'queued']);
  const stillRow = tab.waiting.find((row) => row.app?.slug === SLUG && row.number === 900013);
  assert.ok(stillRow, 'the request nobody picked up is listed under Waiting');
  assert.deepEqual([stillRow.work.stage, stillRow.work.line?.code], ['reading', 'waiting'], 'the rows Not moving folds');
  assert.equal(stillRow.href, `#app/${SLUG}/dev/issues/900013`);
  const approvedRow = tab.waiting.find((row) => row.app?.slug === 'shots-demo-choir');
  assert.ok(approvedRow, 'the approved change is listed under Waiting');
  assert.deepEqual([approvedRow.kind, approvedRow.work.stage, approvedRow.work.line?.code],
    ['change', 'checking', 'approved_checking']);
  const { rows: [choir] } = await pool.query(
    `SELECT a.created_by, a.approvals_required, cs.user_id, cs.check_state,
            (SELECT COUNT(*)::int FROM pr_votes pv WHERE pv.session_id = cs.id AND ${currentVotePredicateSql('pv', 'cs')}) AS counted
       FROM apps a JOIN chat_sessions cs ON cs.app_id = a.id WHERE cs.id = $1`, [demoStates.IDS.approvedProposal]);
  assert.deepEqual([Number(choir.created_by), choir.approvals_required, Number(choir.user_id), choir.check_state, choir.counted],
    [ids['staging-demo-general-lin'], 1, member, 'pending', 1]);

  // The full admin's weekly allowance nearly spent: under 15% left, so the
  // credits pill is red, whichever credit policy the copy runs; the
  // member's is untouched.
  const fullAdmin = ids['usernode-shots-full-admin'];
  const policy = process.env.IDENTITY_CREDIT_POLICY;
  try {
    for (const each of [undefined, 'tiered']) {
      if (each) process.env.IDENTITY_CREDIT_POLICY = each;
      else delete process.env.IDENTITY_CREDIT_POLICY;
      const budget = await limits.getBudgetSnapshot(pool, fullAdmin);
      assert.deepEqual([budget.limitCents, budget.spentCents, budget.remainingCents, budget.capWindow],
        [5000, 4600, 400, 'weekly'], each || 'legacy');
      assert.ok(budget.remainingCents / budget.limitCents < 0.15, 'red');
    }
  } finally {
    if (policy === undefined) delete process.env.IDENTITY_CREDIT_POLICY;
    else process.env.IDENTITY_CREDIT_POLICY = policy;
  }
  assert.equal((await limits.getBudgetSnapshot(pool, member)).spentCents, 0, 'the member\'s allowance is untouched');

  // 18 Nov 2026 (#6822): the work-status family, read through the platform's
  // own code. A change the member owes a vote on while Homeroom bot updates
  // it: the turn marker makes updateComingSql read 'running', so Needs you's
  // VOTE_OPEN_SQL leaves it out, and the derived row says it is being
  // updated. An approved change catching up with main reads as syncing. And
  // the one whose update landed is open for votes again, so it is Needs
  // you's Vote.
  const progress = require('../src/services/homeroom-bot-progress');
  const workState = require('../src/services/work-state');
  const voteReady = require('../src/services/vote-ready');
  const factsOf = async (id) => (await pool.query(
    `SELECT cs.status, cs.check_state, cs.check_phase, cs.integration_merges_clean,
            cs.integration_block_reasons, ${progress.updateComingSql('cs')} AS update_coming
       FROM chat_sessions cs WHERE cs.id = $1`, [id])).rows[0];
  const updating = await factsOf(demoStates.IDS.updateRunningProposal);
  assert.equal(updating.update_coming, 'running', 'a turn is in flight on it');
  assert.equal(voteReady.syncStand(updating), null);
  const syncing = await factsOf(demoStates.IDS.approvedSyncingProposal);
  assert.equal(syncing.update_coming, null);
  assert.equal(voteReady.syncStand(syncing), 'syncing', 'its yes is in and it catches up with main');
  assert.equal(voteReady.syncStand(await factsOf(demoStates.IDS.voteAfterUpdateProposal)), null);
  await workState.refresh(pool, [
    { sessionId: demoStates.IDS.updateRunningProposal }, { sessionId: demoStates.IDS.approvedSyncingProposal },
    { sessionId: demoStates.IDS.voteAfterUpdateProposal },
  ]);
  const stateOf = async (id) => {
    const row = (await pool.query(
      `SELECT stage, line, vote_open FROM work_states WHERE item_kind = 'change' AND item_ref = $1`, [id])).rows[0];
    return [row.stage, row.line ? row.line.code || null : null, row.vote_open];
  };
  assert.deepEqual(await stateOf(demoStates.IDS.updateRunningProposal), ['building', 'revising', false],
    'the bot\'s tab says Updating, and no vote is asked for while it runs');
  assert.deepEqual(await stateOf(demoStates.IDS.approvedSyncingProposal), ['checking', 'syncing', false]);
  assert.deepEqual(await stateOf(demoStates.IDS.voteAfterUpdateProposal), ['up_for_vote', null, true],
    'its update landed: the vote is open again');

  // 22 Nov 2026 (#6989): a request with an open vote to close it, on the
  // staging mock request the close offer also names. lin proposed it and
  // voted yes, ada voted no, and the member has not voted, so the page shows
  // a tally and still owes them a vote. The table's trigger joined the
  // request's thread, and the two system lines are the create route's own.
  const { rows: [closeVote] } = await pool.query(
    `SELECT i.kind, i.status, i.payload, i.created_by, i.thread_id,
            i.thread_id = (SELECT t.id FROM threads t WHERE t.app_id = i.app_id AND t.number = $3) AS on_request,
            (SELECT COUNT(*)::int FROM issue_votes v WHERE v.issue_id = i.id AND v.vote = 'up') AS yes,
            (SELECT COUNT(*)::int FROM issue_votes v WHERE v.issue_id = i.id AND v.vote = 'down') AS no,
            (SELECT COUNT(*)::int FROM issue_votes v WHERE v.issue_id = i.id AND v.user_id = $2) AS mine
       FROM issues i WHERE i.id = $1`,
    [demoStates.IDS.closeVote, member, 900001]
  );
  assert.deepEqual([closeVote.kind, closeVote.status, closeVote.payload, Number(closeVote.created_by)],
    ['close_issue', 'open', {
      issueNumber: 900001,
      issueTitle: '[Mock] Dark mode toggle resets after refresh',
      reason: 'Dark mode stays on after a refresh now, so this looks done.',
    }, ids['staging-demo-general-lin']]);
  assert.ok(closeVote.thread_id, 'the trigger joined the request\'s thread');
  assert.equal(closeVote.on_request, true);
  assert.deepEqual([closeVote.yes, closeVote.no, closeVote.mine], [1, 1, 0]);
  const { rows: closeLines } = await pool.query(
    `SELECT thread_type, thread_ref, msg_type, content FROM chat_messages
      WHERE (thread_type = 'governance' AND thread_ref = $1)
         OR (thread_type = 'issue' AND thread_ref = $2 AND content LIKE 'staging-demo-general-lin proposed closing issue%')
      ORDER BY thread_type`,
    [demoStates.IDS.closeVote, 900001]
  );
  assert.deepEqual(closeLines.map((row) => [row.thread_type, Number(row.thread_ref), row.msg_type]), [
    ['governance', demoStates.IDS.closeVote, 'system'],
    ['issue', 900001, 'system'],
  ]);
  assert.ok(closeLines.every((row) => row.content
    === 'staging-demo-general-lin proposed closing issue #900001: "[Mock] Dark mode toggle resets after refresh"'));

  // 2 Dec 2026 (#7380): a request Homeroom bot filed and handed back to a
  // person to decide, on a project of somebody else's the member is in. Its
  // author is the bot (so the list names it), its look found a person's
  // decision owed, and its note is the last word in its discussion.
  assert.ok(result.installed.some((state) => state.id === 'shots-demo-member-bot-request-waiting-v1'));
  const { rows: [botWaiting] } = await pool.query(
    `SELECT r.created_by, u.username, u.is_synthetic, r.author_login, a.name AS app_name
       FROM requests r JOIN users u ON u.id = r.created_by JOIN apps a ON a.id = r.app_id
      WHERE r.app_id = $1 AND r.number = $2`,
    [demoStates.IDS.botWaitingApp, demoStates.IDS.botWaitingRequest]
  );
  assert.deepEqual([botWaiting.username, botWaiting.is_synthetic, botWaiting.author_login, botWaiting.app_name],
    ['homeroom_bot', true, 'homeroom_bot', '[shots fixture] Reading circle']);
  const { rows: [look] } = await pool.query(
    `SELECT mode, verdict, determined FROM homeroom_bot_runs
      WHERE app_id = $1 AND issue_number = $2 ORDER BY id DESC LIMIT 1`,
    [demoStates.IDS.botWaitingApp, demoStates.IDS.botWaitingRequest]
  );
  assert.deepEqual([look.mode, look.verdict, look.determined], ['live', 'person', true]);
  const { rows: [noteRow] } = await pool.query(
    `SELECT p.kind, m.user_id, m.thread_type, m.thread_ref, m.content,
            (SELECT COUNT(*)::int FROM chat_messages later
              WHERE later.app_id = m.app_id AND later.thread_type = 'issue' AND later.thread_ref = m.thread_ref
                AND later.id > m.id) AS later
       FROM homeroom_bot_posts p JOIN chat_messages m ON m.id = p.thread_message_id
      WHERE p.app_id = $1 AND p.issue_number = $2 ORDER BY p.id DESC LIMIT 1`,
    [demoStates.IDS.botWaitingApp, demoStates.IDS.botWaitingRequest]
  );
  assert.deepEqual([noteRow.kind, Number(noteRow.user_id), noteRow.thread_type, Number(noteRow.thread_ref),
    noteRow.later], ['person', Number(botWaiting.created_by), 'issue', demoStates.IDS.botWaitingRequest, 0]);
  assert.match(noteRow.content, /A person needs to decide this one/);
  await workState.ensure(pool, [{ appId: demoStates.IDS.botWaitingApp, issueNumber: demoStates.IDS.botWaitingRequest }]);
  const waiting = (await workState.forRequests(pool, demoStates.IDS.botWaitingApp,
    [demoStates.IDS.botWaitingRequest])).get(Number(demoStates.IDS.botWaitingRequest));
  assert.deepEqual([waiting.stage, waiting.why], ['waiting_for_you', 'decide'],
    'its look handed it back to a person to decide');

  // 10 Dec 2026 (#7642): a request a teammate filed that Homeroom bot handed
  // back to them, on a project of somebody else's the member is in. Its
  // author is that teammate (so the row names them), its look found their
  // decision owed, and its note is the last word in its discussion.
  assert.ok(result.installed.some((state) => state.id === 'shots-demo-member-person-request-waiting-v1'));
  const ada = ids['staging-demo-general-ada'];
  const { rows: [personWaiting] } = await pool.query(
    `SELECT r.created_by, u.username, r.author_login, a.name AS app_name,
            a.created_by AS app_owner,
            (SELECT COUNT(*)::int FROM app_collaborators c
              WHERE c.app_id = a.id AND c.user_id = $3) AS member_in
       FROM requests r JOIN users u ON u.id = r.created_by JOIN apps a ON a.id = r.app_id
      WHERE r.app_id = $1 AND r.number = $2`,
    [demoStates.IDS.personWaitingApp, demoStates.IDS.personWaitingRequest, member]
  );
  assert.deepEqual([personWaiting.username, personWaiting.author_login,
    personWaiting.app_name, Number(personWaiting.app_owner), personWaiting.member_in],
  ['staging-demo-general-ada', 'staging-demo-general-ada', '[shots fixture] Garden swap',
    ids['staging-demo-general-lin'], 1], 'the teammate filed it, and the row names her');
  assert.equal(Number(personWaiting.created_by), ada);
  const { rows: [personRequester] } = await pool.query(
    `SELECT user_id FROM homeroom_bot_requesters WHERE app_id = $1 AND issue_number = $2`,
    [demoStates.IDS.personWaitingApp, demoStates.IDS.personWaitingRequest]
  );
  assert.equal(Number(personRequester.user_id), ada, 'the requester is the teammate, not the bot');
  const { rows: [personLook] } = await pool.query(
    `SELECT mode, verdict, determined FROM homeroom_bot_runs
      WHERE app_id = $1 AND issue_number = $2 ORDER BY id DESC LIMIT 1`,
    [demoStates.IDS.personWaitingApp, demoStates.IDS.personWaitingRequest]
  );
  assert.deepEqual([personLook.mode, personLook.verdict, personLook.determined], ['live', 'person', true]);
  const { rows: [personNote] } = await pool.query(
    `SELECT p.kind, m.user_id, m.thread_type, m.thread_ref, m.content,
            (SELECT COUNT(*)::int FROM chat_messages later
              WHERE later.app_id = m.app_id AND later.thread_type = 'issue' AND later.thread_ref = m.thread_ref
                AND later.id > m.id) AS later
       FROM homeroom_bot_posts p JOIN chat_messages m ON m.id = p.thread_message_id
      WHERE p.app_id = $1 AND p.issue_number = $2 ORDER BY p.id DESC LIMIT 1`,
    [demoStates.IDS.personWaitingApp, demoStates.IDS.personWaitingRequest]
  );
  assert.deepEqual([personNote.kind, personNote.thread_type, Number(personNote.thread_ref), personNote.later],
    ['person', 'issue', demoStates.IDS.personWaitingRequest, 0]);
  assert.notEqual(Number(personNote.user_id), ada, 'the note is the bot\'s, not a reply by the teammate');
  await workState.ensure(pool, [{ appId: demoStates.IDS.personWaitingApp,
    issueNumber: demoStates.IDS.personWaitingRequest }]);
  const personOwed = (await workState.forRequests(pool, demoStates.IDS.personWaitingApp,
    [demoStates.IDS.personWaitingRequest])).get(Number(demoStates.IDS.personWaitingRequest));
  assert.deepEqual([personOwed.stage, personOwed.why], ['waiting_for_you', 'decide'],
    'its look handed it back to a person to decide');
});

// 6 Dec 2026 (#7441): a live change whose shots hold a light-look close-up
// of its after screen beside the light and dark stills, so a change to how
// close-ups are drawn over a dark page can be shown. The media is the boot
// seed's row-pictures fixture, which both copies hold.
test('a live change with a light-look close-up reads back', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { pool, member } = await installedOnce(copies);
  const id = 'shots-demo-member-light-closeup-shots-v1';
  const sessionId = demoStates.IDS.closeupShotsProposal;

  const { rows: [session] } = await pool.query(
    `SELECT cs.id, cs.app_id, cs.status, cs.reviewed_head_sha, cs.shots_run_id, cs.shots_detail,
            a.slug AS app_slug
       FROM chat_sessions cs JOIN apps a ON a.id = cs.app_id WHERE cs.id = $1`, [sessionId]);
  assert.deepEqual([session.id, session.app_slug, session.status], [sessionId, SLUG, 'merged']);
  const { rows: [run] } = await pool.query(
    `SELECT COUNT(*)::int AS files FROM shot_artifacts WHERE run_id = $1`, [session.shots_run_id]);
  assert.equal(run.files, 5, 'the four stills and the close-up');
  const { rows: [fixture] } = await pool.query(
    `SELECT a.dense_object_key FROM shot_artifacts a
      WHERE a.run_id = (SELECT id FROM shot_runs WHERE session_id = 999999950)
        AND a.story_id = 'edit-pencil' AND a.side = 'head' AND a.theme = 'light' AND a.variant = 'context'`);
  const { rows: [closeup] } = await pool.query(
    `SELECT side, variant, theme, part, scale, object_key, width, height, focus_rect
       FROM shot_artifacts WHERE run_id = $1 AND variant = 'closeup'`, [session.shots_run_id]);
  assert.deepEqual([closeup.side, closeup.theme, Number(closeup.part), Number(closeup.scale)],
    ['head', 'light', 1, 3]);
  assert.equal(closeup.object_key, fixture.dense_object_key, 'the light after still, at device density');

  const view = await require('../src/services/shots-view')
    .getForSession(pool, session, SLUG, { viewer: { id: member } });
  const closeups = view.artifacts.filter((artifact) => artifact.variant === 'closeup');
  assert.equal(closeups.length, 1);
  assert.equal(closeups[0].theme, 'light');
  assert.deepEqual(closeups[0].rect, { x: 0, y: 0, w: 1280, h: 800 });
  assert.ok(view.artifacts.some((artifact) => artifact.side === 'head' && artifact.variant === 'context'
    && artifact.theme === 'dark'), 'the dark after still is beside it');

  assert.ok(!(await demoStates.inspectDemoStates(copies.base.input)).includes(id),
    'a second look finds it already there');
});

// 7 Dec 2026 (#7489): a live merge on Homeroom's own project beside a change
// there that still waits on the member's vote, so the Workshop's board can
// show Waiting on you keeping the one vote it owes and dropping the merged
// row.
test('a live merge beside a change waiting on your vote reads back', { timeout: 180000 }, async (t) => {
  const copies = await pairOfCopies(t, { reset: false });
  if (!copies) return;
  const { pool, member } = await installedOnce(copies);
  const id = 'shots-demo-member-live-merge-vote-waiting-v1';
  const liveId = demoStates.IDS.liveMergeProposal;
  const waitingId = demoStates.IDS.voteWaitingProposal;

  const { rows: [live] } = await pool.query(
    `SELECT cs.status, cs.live_at, a.slug AS app_slug
       FROM chat_sessions cs JOIN apps a ON a.id = cs.app_id WHERE cs.id = $1`, [liveId]);
  assert.deepEqual([live.status, live.app_slug], ['merged', SLUG], 'the live change is merged on the platform app');
  assert.ok(live.live_at, 'and it has gone live');

  const { rows: [waiting] } = await pool.query(
    `SELECT cs.status, cs.check_state,
            (SELECT COUNT(*)::int FROM pr_votes pv WHERE pv.session_id = cs.id AND pv.user_id = $2) AS mine
       FROM chat_sessions cs WHERE cs.id = $1`, [waitingId, member]);
  assert.deepEqual([waiting.status, waiting.check_state, waiting.mine], ['promoted', 'passing', 0],
    'the change is up for a vote, its checks have passed and the member has not voted');

  // Needs you's own rule keeps the change the member owes and drops the
  // merged one.
  const { OWED_PROPOSALS_WHERE } = require('../src/routes/workshop-overview');
  const { rows: owed } = await pool.query(
    `SELECT cs.id FROM chat_sessions cs
      WHERE cs.id = ANY($2::int[]) AND ${OWED_PROPOSALS_WHERE}`, [member, [liveId, waitingId]]);
  assert.deepEqual(owed.map((row) => Number(row.id)), [waitingId]);

  assert.ok(!(await demoStates.inspectDemoStates(copies.base.input)).includes(id),
    'a second look finds it already there');
});
