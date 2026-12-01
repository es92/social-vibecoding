'use strict';

const { Router } = require('express');
const { getPool } = require('../db/pool');
const appAccess = require('../services/app-access');
const threadReads = require('../services/thread-reads');
const aiWork = require('../services/ai-work');
const aiHistory = require('../services/ai-history');
const aiSearch = require('../services/ai-search');
const threadMentions = require('../services/thread-mentions');
const aiVisits = require('../services/ai-visits');
const log = require('../services/logger');
const { sameOriginBrowserOnly } = require('../middleware/same-site-browser');
const { appChatReadLimiter, appChatLoadLimiter, appOpenMarkLimiter, userDirectoryLimiter } = require('../middleware/rate-limits');

const IS_STAGING = process.env.USERNODE_ENV === 'staging';

// GET /api/ai/work (#6019 follow-up): what the AI tab's main view lists
// beside the Needs you feed, for the signed-in person (services/ai-work.js).
//   → { private: PrivateRow[], needs: Row[], next: Row[], waiting: Row[], live: Row[], named: NamedRow[] }
//
// `?demo=1` on staging adds a few obviously fake rows of each kind, so the
// view's declared checks and its before & after shots have something to
// draw on a copy where the fixture account is in no thread. They are on the
// projects the Needs you feed's demo cards are on (routes/workshop-overview.js
// DEMO_NEEDS_FEED), so the page tells one story: two projects, grouped, and
// every kind of row, Decide, Try again and a claim among them. Four more
// demo projects have a row waiting or gone live, so the filter has more
// projects than chips and shows its More (30 Oct 2026). Like those cards'
// slugs, these are in no database. Each says where it stands as a stored
// work state does (services/work-state.js, 5 Nov 2026).
function demoWork() {
  const app = { slug: 'staging-demo-your-app', name: 'Staging demo app', icon_url: null, icon_emoji: null };
  const game = { slug: 'staging-demo-emoji-icon', name: 'Staging demo emoji icon', icon_url: null, icon_emoji: '🎮' };
  const album = { slug: 'staging-demo-long-name', name: 'Staging demo photo album and journal', icon_url: null, icon_emoji: '📔' };
  const picture = { slug: 'staging-demo-image-icon', name: 'Staging demo image icon', icon_url: null, icon_emoji: null };
  const dice = { slug: 'staging-demo-featured-2', name: 'Staging demo featured 2', icon_url: null, icon_emoji: '🎲' };
  const puzzle = { slug: 'staging-demo-featured-3', name: 'Staging demo featured 3', icon_url: null, icon_emoji: '🧩' };
  const now = Date.now();
  const at = (hours) => new Date(now - hours * 3600000).toISOString();
  // #6401 splits each project's card by the reader's day, and #6160's check
  // reads the main demo project's rows in order, in one container. Rows aged
  // by the hour cross midnight depending on when the page loads, so these
  // share one anchor instead: the most recent 12:00 UTC, always at least an
  // hour in the past. 11:10-11:50 UTC is one day from UTC-11 to UTC+11.
  const noon = new Date(now);
  const todayNoon = Date.UTC(noon.getUTCFullYear(), noon.getUTCMonth(), noon.getUTCDate(), 12);
  const anchor = now >= todayNoon + 3600000 ? todayNoon : todayNoon - 86400000;
  const day = (minutes) => new Date(anchor - minutes * 60000).toISOString();
  const issue = (a, n) => `#app/${a.slug}/dev/issues/${n}`;
  // 1 Dec 2026 (one task list): the rows' pictures, the starters' own
  // example screens (public/illustrations/starters/), standing in for a
  // change's after still or a request's screenshot; and who made each.
  const pic = (name) => `/illustrations/starters/${name}.png`;
  // Homeroom itself, so the new Workshop's list on its project has a private
  // thread of the viewer's to mark Only you (one open, one done this week).
  const homeroom = { slug: 'usernode-2d5619', name: 'Homeroom', icon_url: null, icon_emoji: null };
  return withWords({
    private: [
      { rootId: -9106, title: 'Staging demo: a private idea about Homeroom', kind: 'ask', app: homeroom, at: at(1) },
      { rootId: -9107, title: 'Staging demo: a private thread about Homeroom, marked done', kind: 'idea', app: homeroom, at: at(3), state: 'done', doneAt: at(3) },
      { rootId: -9101, title: 'Staging demo idea: a calendar for the garden', kind: 'idea', app: null, at: at(2) },
      { rootId: -9102, title: 'Staging demo draft: sort by date', kind: 'draft_request', app, at: at(5) },
      // #6250: a private thread filed as a request keeps its row and says
      // where it went ("Only you · Staging demo app · Filed as #404"). #404 is
      // obviously fake and names no request the demo lists.
      { rootId: -9103, title: 'Staging demo: keep my private threads in the list', kind: 'ask', app, at: at(3), state: 'filed', resultRef: 404 },
      // #6271: a private thread marked done this week, which Live this week lists.
      { rootId: -9104, title: 'Staging demo: a private thread marked done this week', kind: 'idea', app, at: at(6), state: 'done', doneAt: at(6) },
    ],
    needs: [
      { threadId: -9210, number: 9210, kind: 'work', title: 'Staging demo: a reminder email', app, change: null, href: issue(app, 9210), group: 'needs', work: { stage: 'waiting_for_you', why: 'plan' }, at: at(4), unread: 1, pic: pic('signup-rsvp'), whoYou: true },
      { threadId: -9214, number: 9214, kind: 'work', title: 'Staging demo: a points table for the season', app, change: null, href: issue(app, 9214), group: 'needs', work: { stage: 'waiting_for_you', why: 'decide' }, at: at(7), whoYou: true },
      { threadId: -9215, number: 9215, kind: 'work', title: 'Staging demo: a high score board', app: game, change: null, href: issue(game, 9215), group: 'needs', work: { stage: 'stopped', reason: 'build_failed' }, at: at(9) },
      // #6284: the bot stopped at its own limit on a change's failing checks.
      // The row's own words and Try again pill are what its shots show.
      { threadId: -9219, number: 9219, kind: 'work', title: 'Staging demo: a change the bot stopped fixing', app, change: { id: -9219, number: 9219 }, href: issue(app, 9219), group: 'needs', work: { stage: 'stopped', reason: 'fix_stopped' }, at: at(10) },
      // A change of the person's own whose checks failed: Fix it.
      { threadId: -9227, number: 9227, kind: 'work', title: 'Staging demo: your change whose checks failed', app, change: { id: -9227, number: 9228 }, href: issue(app, 9227), group: 'needs', work: { stage: 'checking', line: { code: 'checks_failing' } }, fixYours: true, at: at(12), pic: pic('grocery-list'), whoYou: true },
    ],
    next: [
      { threadId: -9201, number: 9201, kind: 'work', title: 'Staging demo: dark mode', app, change: { id: -9201, number: 9202 }, href: issue(app, 9201), group: 'next', work: { stage: 'going_live' }, at: day(10), unread: 1, pic: pic('poll-dinner'), whoBot: true },
      { threadId: -9208, number: 9208, kind: 'work', title: 'Staging demo: tag filter', app, change: { id: -9208, number: 9209 }, href: issue(app, 9208), group: 'next', work: { stage: 'building' }, at: day(20), by: 'bot', whoYou: true },
      { threadId: -9216, number: 9216, kind: 'work', title: 'Staging demo: a sound toggle', app: game, change: null, href: issue(game, 9216), group: 'next', work: { stage: 'building', line: { code: 'claimed', by: 'staging-demo-partner' } }, at: at(5), by: 'someone' },
      // 1 Dec 2026 (one task list): a change of the person's own, started and
      // left alone for twelve days: Not moving, in Needs you (Take a look).
      { threadId: -9230, number: 9230, kind: 'work', title: 'Staging demo: a change you started and left', app: game, change: { id: -9230, number: 9231 }, href: issue(game, 9230), group: 'next', work: { stage: 'building' }, at: at(300), by: 'you', whoYou: true, quietDays: 12 },
    ],
    waiting: [
      { threadId: -9203, number: 9203, kind: 'work', title: 'Staging demo: search the board', app, change: { id: -9203, number: 9204 }, href: issue(app, 9203), group: 'waiting', work: { stage: 'up_for_vote' }, at: day(30), myVote: 'yes', pic: pic('tier-list-games'), who: 'staging-demo-partner' },
      { threadId: -9212, number: null, kind: 'decision', title: 'Staging demo: a new card picture', app, change: null, href: `#app/${app.slug}/dev/governance/9212`, group: 'waiting', work: { stage: 'up_for_vote' }, at: day(40), myVote: null },
      { threadId: -9211, number: 9211, kind: 'work', title: 'Staging demo: export to a spreadsheet', app, change: null, href: issue(app, 9211), group: 'waiting', work: { stage: 'building', line: { code: 'held_waiting' } }, at: day(50) },
      { threadId: -9217, number: 9217, kind: 'work', title: 'Staging demo: two-player mode', app: game, change: null, href: issue(game, 9217), group: 'waiting', work: { stage: 'building', line: { code: 'queued' } }, at: at(2) },
      { threadId: -9205, number: 9205, kind: 'work', title: 'Staging demo: print view', app, change: null, href: issue(app, 9205), group: 'waiting', work: { stage: 'reading', line: { code: 'waiting' } }, at: at(240), quietDays: 10 },
      { threadId: -9220, number: 9220, kind: 'work', title: 'Staging demo: a page for each month', app: album, change: null, href: issue(album, 9220), group: 'waiting', work: { stage: 'building', line: { code: 'queued' } }, at: at(4) },
      // 1 Dec 2026 (one task list): the person's own change just submitted,
      // its checks still running: Checking, being made, not up for a vote.
      { threadId: -9232, number: 9232, kind: 'work', title: 'Staging demo: your change being checked', app: game, change: { id: -9232, number: 9233 }, href: issue(game, 9232), group: 'waiting', work: { stage: 'checking' }, at: at(1), by: 'you', whoYou: true },
      // And a request of theirs whose claim lapsed twelve days ago: not
      // started, so Needs you, Take a look.
      { threadId: -9234, number: 9234, kind: 'work', title: 'Staging demo: your request, claimed and left', app: game, change: null, href: issue(game, 9234), group: 'waiting', work: { stage: 'reading', line: { code: 'waiting' } }, at: at(290), whoYou: true, quietDays: 12 },
    ],
    live: [
      { threadId: -9206, number: 9206, kind: 'work', title: 'Staging demo: weekly digest', app, change: { id: -9206, number: 9207 }, href: issue(app, 9206), group: 'live', work: { stage: 'live' }, at: at(30), unread: 1, pic: pic('chore-list'), whoBot: true },
      { threadId: -9218, number: 9218, kind: 'work', title: 'Staging demo: a pause button', app: game, change: { id: -9218, number: 9219 }, href: issue(game, 9218), group: 'live', work: { stage: 'live' }, at: at(50), pic: pic('challenge-steps'), whoYou: true },
      { threadId: -9221, number: 9221, kind: 'work', title: 'Staging demo: a bigger cover picture', app: picture, change: { id: -9221, number: 9222 }, href: issue(picture, 9221), group: 'live', work: { stage: 'live' }, at: at(26), pic: pic('tier-list-cities'), who: 'staging-demo-partner' },
      { threadId: -9223, number: 9223, kind: 'work', title: 'Staging demo: roll two dice', app: dice, change: { id: -9223, number: 9224 }, href: issue(dice, 9223), group: 'live', work: { stage: 'live' }, at: at(60) },
      { threadId: -9225, number: 9225, kind: 'work', title: 'Staging demo: a hint button', app: puzzle, change: { id: -9225, number: 9226 }, href: issue(puzzle, 9225), group: 'live', work: { stage: 'live' }, at: at(80) },
    ],
  });
}

// The demo rows' words, as every real row carries them (services/work-state.js
// phrasesOf), so the tab draws them the same way.
function withWords(lists) {
  const { phrasesOf } = require('../services/work-state');
  const out = { ...lists };
  for (const key of ['needs', 'next', 'waiting', 'live']) {
    out[key] = (lists[key] || []).map((row) => (row.work ? { ...row, work: { ...row.work, words: phrasesOf(row.work) } } : row));
  }
  return out;
}

// `?demo=1` on staging: the History card's rows (services/ai-history.js),
// obviously fake, on the same demo projects as demoWork, two months of them
// and a community the person left, so its months, its projects, its kinds
// and Earlier months all have something to show. Its second page is the
// `before` the first one names.
function demoFinished({ project = null, kind = null } = {}, now = Date.now()) {
  const app = { slug: 'staging-demo-your-app', name: 'Staging demo app', icon_url: null, icon_emoji: null };
  const game = { slug: 'staging-demo-emoji-icon', name: 'Staging demo emoji icon', icon_url: null, icon_emoji: '🎮' };
  const left = { slug: 'staging-demo-left', name: 'Staging demo community you left', icon_url: null, icon_emoji: '📚' };
  const day = (days) => new Date(now - days * 86400000).toISOString();
  const issue = (a, n) => `#app/${a.slug}/dev/issues/${n}`;
  const all = [
    { key: 'thread:-9301', threadId: -9301, number: 9301, title: 'Staging demo: a calendar sync, closed', app, href: issue(app, 9301), at: day(9), kind: 'change', outcome: 'closed', by: 'you' },
    { key: 'thread:-9302', threadId: -9302, number: null, title: 'Staging demo: a rename the group passed', app, href: `#app/${app.slug}/dev/governance/9302`, at: day(10), kind: 'vote', outcome: 'passed', decision: true, myVote: 'yes' },
    { key: 'thread:-9303', threadId: -9303, number: 9303, title: 'Staging demo: a change you voted no on', app: game, href: issue(game, 9303), at: day(11), kind: 'vote', outcome: 'merged', myVote: 'no' },
    { key: 'private:-9304', rootId: -9304, number: null, title: 'Staging demo: an idea you marked done', app: null, href: null, at: day(12), kind: 'solo', outcome: 'done' },
    { key: 'thread:-9305', threadId: -9305, number: 9305, title: 'Staging demo: watering reminders', app, href: issue(app, 9305), at: day(14), kind: 'change', outcome: 'live', by: 'bot' },
    { key: 'thread:-9306', threadId: -9306, number: 9306, title: 'Staging demo: a plot map', app, href: issue(app, 9306), at: day(18), kind: 'change', outcome: 'live', by: 'you' },
    { key: 'thread:-9307', threadId: -9307, number: 9307, title: 'Staging demo: export to a spreadsheet', app, href: issue(app, 9307), at: day(20), kind: 'request', outcome: 'shipped' },
    { key: 'thread:-9308', threadId: -9308, number: 9308, title: 'Staging demo: sign in with a code, closed', app, href: issue(app, 9308), at: day(22), kind: 'change', outcome: 'closed', by: 'you' },
    { key: 'private:-9309', rootId: -9309, number: null, title: 'Staging demo: a private thread filed as a request', app: game, href: null, at: day(24), kind: 'solo', outcome: 'filed_shipped', resultRef: 9310 },
    { key: 'thread:-9311', threadId: -9311, number: 9311, title: 'Staging demo: swap requests', app: left, href: issue(left, 9311), at: day(28), kind: 'change', outcome: 'live', by: 'you', left: true },
    { key: 'thread:-9312', threadId: -9312, number: 9312, title: 'Staging demo: a wish list, closed', app: left, href: issue(left, 9312), at: day(30), kind: 'request', outcome: 'closed', left: true },
    { key: 'thread:-9313', threadId: -9313, number: 9313, title: 'Staging demo: a route map', app: game, href: issue(game, 9313), at: day(45), kind: 'change', outcome: 'live', by: 'you' },
    { key: 'thread:-9314', threadId: -9314, number: null, title: 'Staging demo: club colours, passed', app: game, href: `#app/${game.slug}/dev/governance/9314`, at: day(50), kind: 'vote', outcome: 'passed', decision: true, myVote: 'yes' },
    { key: 'thread:-9315', threadId: -9315, number: 9315, title: 'Staging demo: a first version', app, href: issue(app, 9315), at: day(60), kind: 'change', outcome: 'live', by: 'bot' },
  ];
  return all.filter((r) => (!project || (r.app && r.app.slug === project)) && (!kind || r.kind === kind));
}

function demoHistory({ before = null, project = null, kind = null } = {}, now = Date.now()) {
  const day = (days) => new Date(now - days * 86400000).toISOString();
  const cut = aiHistory.parseBefore(before);
  const rows = demoFinished({ project, kind }, now).filter((r) => !cut || r.at < cut);
  // Two pages: what finished in the last five weeks, then the rest.
  const page = cut ? rows : rows.filter((r) => r.at >= day(35));
  const rest = rows.length > page.length;
  return { rows: page, next: rest && page.length ? page[page.length - 1].at : null };
}

// `?demo=1` on staging: the threads of the demo's own chat with Homeroom bot
// (services/staging-messages.js ensureBotDmFixture, made first if it is not
// there yet), as the tab lists a person's private threads. Never throws: a
// fixture that could not be made lists nothing of its own.
async function demoPrivate(pool, user) {
  try {
    await require('../services/staging-messages').ensureBotDmFixture(pool, user);
    return await aiWork.privateFor(pool, { user });
  } catch (err) {
    log.warn('ai-work', 'Could not read the staging demo\'s threads', { message: err.message });
    return [];
  }
}

function aiWorkRoutes(config = {}) {
  const router = Router();
  const pool = getPool();

  router.get('/api/ai/work', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      if (IS_STAGING && req.query.demo === '1') {
        // 14 Nov 2026: Main Chat is gone, so the demo's own chat with
        // Homeroom bot is reached from this list: its threads (a hello, a
        // first version, Earlier chat and the private ones, services/
        // staging-messages.js) lead the obviously fake rows, each with its
        // real id, so it opens, and its own unread.
        const demo = demoWork();
        const mine = await demoPrivate(pool, req.user);
        return res.json({ ...demo, private: [...mine, ...demo.private] });
      }
      const showSelfHosted = !!req.user.isAdmin || !!config.selfAppPublicVoting;
      return res.json(await aiWork.workFor(pool, { user: req.user, showSelfHosted }));
    } catch (err) {
      log.error('ai-work', 'Failed to read the AI tab\'s work', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/ai/where (14 Nov 2026): where something is in the signed-in
  // person's OWN chat with Homeroom bot, now that every message there is in
  // a thread (services/private-threads.js whereFor). It takes no
  // conversation and no user: whose chat is read is who is signed in.
  //   ?message=<id>                   the thread that message is in
  //   ?project=<slug>&firstVersion=1  that project's first-version thread
  //   ?agentChat=<id>, ?devChat=<id>  the thread a retired agent chat or dev
  //                                   chat of theirs was moved under
  //                                   (services/old-chat-move.js)
  //   → { rootId: number | null, earlierRootId: number | null }
  // `rootId` is the thread's first message (the message's own id when it is
  // one), or null: a message that is not in their chat with the bot
  // (somebody else's among them), or a project with no such thread.
  // `earlierRootId` is their Earlier chat thread, always answered, or null.
  // A browser's read, not a connector's: it is on no list
  // (services/cli-api-policy.js is fail-closed). Never cached.
  //
  // `?demo=1` on staging reads the demo's own chat, made first if it is not
  // there yet, as the tab's other reads of it do.
  router.get('/api/ai/where', appChatLoadLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      if (IS_STAGING && req.query.demo === '1') {
        await require('../services/staging-messages').ensureBotDmFixture(pool, req.user).catch((err) => {
          log.warn('ai-work', 'Staging bot DM fixture failed', { message: err.message });
        });
      }
      const idOf = (name) => {
        const raw = typeof req.query[name] === 'string' ? req.query[name] : null;
        if (raw == null) return { id: null, bad: false };
        const id = /^[1-9][0-9]{0,9}$/.test(raw) ? Number(raw) : null;
        return { id, bad: id == null };
      };
      const message = idOf('message');
      if (message.bad) return res.status(400).json({ error: 'Invalid message' });
      const agentChat = idOf('agentChat');
      const devChat = idOf('devChat');
      if (agentChat.bad || devChat.bad) return res.status(400).json({ error: 'Invalid conversation' });
      const project = typeof req.query.project === 'string' && req.query.project ? req.query.project.slice(0, 255) : null;
      return res.json(await require('../services/private-threads').whereFor(pool, {
        user: req.user, message: message.id, agentChat: agentChat.id, devChat: devChat.id,
        project, firstVersion: req.query.firstVersion === '1',
      }));
    } catch (err) {
      log.error('ai-work', 'Failed to read where something is in the chat with Homeroom bot', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/ai/history: the Homeroom bot tab's History card, the person's
  // work once it has left the lists above (services/ai-history.js).
  //   ?before=<ISO time>  the page after the one whose `next` named it
  //   ?project=<slug>     one project's
  //   ?kind=change|request|vote|solo
  //   → { rows: Row[], next: ISO time | null }
  router.get('/api/ai/history', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const before = aiHistory.parseBefore(req.query.before);
      if (req.query.before && !before) return res.status(400).json({ error: 'Invalid before' });
      const project = typeof req.query.project === 'string' && req.query.project ? req.query.project : null;
      const kind = aiHistory.KINDS.has(req.query.kind) ? req.query.kind : null;
      if (IS_STAGING && req.query.demo === '1') return res.json(demoHistory({ before, project, kind }));
      const showSelfHosted = !!req.user.isAdmin || !!config.selfAppPublicVoting;
      return res.json(await aiHistory.historyFor(pool, { user: req.user, showSelfHosted, before, project, kind }));
    } catch (err) {
      log.error('ai-work', 'Failed to read the AI tab\'s history', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/ai/history/weeks (1 Dec 2026, one task list): Done's earlier
  // weeks on the Homeroom bot tab, across every project: each week before
  // this one in which something of theirs finished, with how many went live
  // (services/ai-history.js weeksFor). The same filters as History.
  //   ?project=<slug>  ?kind=change|request|vote|solo
  //   → { weeks: [{ start: ISO Monday, live, done, partial? }] }
  router.get('/api/ai/history/weeks', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const project = typeof req.query.project === 'string' && req.query.project ? req.query.project : null;
      const kind = aiHistory.KINDS.has(req.query.kind) ? req.query.kind : null;
      if (IS_STAGING && req.query.demo === '1') {
        const monday = new Date(aiHistory.mondayUtc(Date.now())).toISOString();
        return res.json({ weeks: aiHistory.weekBuckets(demoFinished({ project, kind }).filter((r) => r.at < monday)) });
      }
      const showSelfHosted = !!req.user.isAdmin || !!config.selfAppPublicVoting;
      return res.json(await aiHistory.weeksFor(pool, { user: req.user, showSelfHosted, project, kind }));
    } catch (err) {
      log.error('ai-work', 'Failed to read the AI tab\'s weeks', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/ai/history/week?start=<YYYY-MM-DD> (1 Dec 2026): one of those
  // weeks' own page, what finished in it across every project, newest
  // first (services/ai-history.js weekFor). `start` is the week's Monday.
  //   → { start, rows: Row[], partial }
  router.get('/api/ai/history/week', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const start = aiHistory.parseWeek(req.query.start);
      if (start == null) return res.status(400).json({ error: 'Invalid week' });
      const project = typeof req.query.project === 'string' && req.query.project ? req.query.project : null;
      const kind = aiHistory.KINDS.has(req.query.kind) ? req.query.kind : null;
      if (IS_STAGING && req.query.demo === '1') {
        const from = new Date(start).toISOString();
        const to = new Date(start + 7 * 86400000).toISOString();
        return res.json({ start: from, rows: demoFinished({ project, kind }).filter((r) => r.at >= from && r.at < to), partial: false });
      }
      const showSelfHosted = !!req.user.isAdmin || !!config.selfAppPublicVoting;
      return res.json(await aiHistory.weekFor(pool, { user: req.user, showSelfHosted, start, project, kind }));
    } catch (err) {
      log.error('ai-work', 'Failed to read a week of the AI tab\'s history', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/ai/search?q=<words> (13 Nov 2026): the Homeroom bot tab's
  // search, in what was said: the signed-in person's own chat with Homeroom
  // bot and its threads (services/ai-search.js), the newest matches first.
  // It takes no conversation, message or user: whose chat is read is who is
  // signed in. A query under two characters is answered with no rows.
  //   → { q, rows: [{ messageId, rootId | null, threadTitle | null, mine,
  //                   snippet, ranges: [start, end][], at }], more }
  // A browser's read, not a connector's: it is on no list
  // (services/cli-api-policy.js is fail-closed). Limited by account with
  // the other lookups made while somebody types (userDirectoryLimiter).
  //
  // `?demo=1` on staging searches the demo's own chat, made first if it is
  // not there yet, as the tab's other reads of it do
  // (routes/conversations.js POST /api/conversations/homeroom-bot).
  router.get('/api/ai/search', userDirectoryLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const q = aiSearch.cleanQuery(req.query.q);
      if (q.length < aiSearch.MIN_CHARS) return res.json({ q, rows: [], more: false });
      if (IS_STAGING && req.query.demo === '1') {
        await require('../services/staging-messages').ensureBotDmFixture(pool, req.user).catch((err) => {
          log.warn('ai-work', 'Staging bot DM fixture failed', { message: err.message });
        });
      }
      return res.json(await aiSearch.searchFor(pool, { user: req.user, q }));
    } catch (err) {
      log.error('ai-work', 'Failed to search the chat with Homeroom bot', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/apps/:slug/message-search?q= (1 Dec 2026, one task list): the
  // messages in this project's threads that say q, for the new Workshop's
  // List, which lists them under its cards as the Homeroom bot tab lists
  // what was said in your chat with the bot (services/ai-search.js
  // searchProject).
  //   → { q, rows: [{ messageId, kind, ref, prNumber, threadTitle, who, mine,
  //                   snippet, ranges: [start, end][], at }], more }
  // Who may see the project is the app-access check's; reading is not taking
  // part, so there is no join gate. A browser's read, limited as the tab's
  // search is.
  router.get('/api/apps/:slug/message-search', userDirectoryLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const q = aiSearch.cleanQuery(req.query.q);
      if (q.length < aiSearch.MIN_CHARS) return res.json({ q, rows: [], more: false });
      return res.json(await aiSearch.searchProject(pool, { appId: app.id, userId: req.user?.id ?? null, q }));
    } catch (err) {
      log.error('ai-work', 'Failed to search a project\'s threads', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/apps/:slug/threads/yours (5 Nov 2026): which of this project's
  // threads the viewer is in, by the Homeroom bot tab's own rule, for All
  // items' Yours filter (public/js/app-view.js _devCardIsYours).
  //   → { requests: number[], sessions: number[], decisions: number[] }
  // Reading is not taking part, so there is no join gate; who may see the
  // project at all is the app-access check's. ?demo=1 on staging: none (the
  // demo's mock rows are the viewer's by their author, which the filter
  // reads first).
  router.get('/api/apps/:slug/threads/yours', appChatLoadLimiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      if (IS_STAGING && req.query.demo === '1') return res.json({ requests: [], sessions: [], decisions: [] });
      return res.json(await aiWork.yoursOn(pool, { user: req.user, appId: app.id }));
    } catch (err) {
      log.error('ai-work', 'Failed to read the viewer\'s threads on a project', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 5 Nov 2026: the viewer's own requests, one track each: where each stands
  // (its stored work state) with what its card draws (services/ai-work.js
  // tracksFor). A request's thread, a private thread's bar and the chat with
  // the bot read it, again when a `work_state` push says a stage moved.
  router.get('/api/ai/tracks', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      if (IS_STAGING && req.query.demo === '1') return res.json({ tracks: [] });
      // 18 Nov 2026: ?also=slug:number,… the live cards in their chat follow (aiWork.parseAlso).
      return res.json(await aiWork.tracksFor(pool, { user: req.user, also: typeof req.query.also === 'string' ? req.query.also : '' }));
    } catch (err) {
      log.error('ai-work', 'Failed to read the viewer\'s tracks', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Homeroom mobile polish, item 05 (24 Nov 2026): the list's visits, which
  // say what is new since the last one (services/ai-visits.js). A browser's
  // writes, not a connector's: on no list (services/cli-api-policy.js is
  // fail-closed), same-origin only, never cached.
  //
  // POST /api/ai/visit { visit?, app?, seen? } — the tab is showing the list. `visit` is
  // the token this browser tab had before a reload, if any.
  //   → { visit, since: ISO | null, seen: { needs, busy, done } | null }
  // POST /api/ai/visit/seen { visit, seen, left?, app? } — what the list has in
  // view now, while it is up or (`left`) as it leaves. → { ok: true }; 400
  // when `seen` is not one.
  // POST /api/ai/visit/opened { visit, band, identity, standing, app? } — a row
  // was opened, so the last visit's record learns it was seen and its dot
  // goes for the rest of the visit (24 Nov 2026, #7121). → { ok: true }; 400
  // when the token, band, identity or standing is not one.
  //
  // `?demo=1` on staging answers a last visit 70 minutes ago that saw every
  // demo row but three (ai-visits.js demoVisit), whatever the fixture account
  // did before, and records nothing, so every shot of the page shows the marks.
  //
  // 1 Dec 2026: each body may name a project, `app: <slug>`, for a visit to
  // that project's Workshop list rather than to the tab (ai-visits.js
  // scopeOf): its own visits, by the same rules, for a project the person
  // can see (404 otherwise). On a demo address the Workshop's open carries
  // what its list holds (`seen`), and the answer is that less a few rows
  // (ai-visits.js demoWorkshopVisit), so the shots show its marks too.
  // The place a visit body names: the tab (no `app`), or a project's
  // Workshop list the person can see. Null when it names one they cannot.
  const visitPlace = async (req) => {
    const named = (req.body || {}).app;
    if (named == null) return { appId: null };
    if (typeof named !== 'string' || !named || named.length > 255) return null;
    const app = await appAccess.getAppForUser(pool, named, req.user, 'view', appAccess.ACCESS_COLUMNS);
    return app ? { appId: app.id } : null;
  };

  router.post('/api/ai/visit', appOpenMarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const place = await visitPlace(req);
      if (!place) return res.status(404).json({ error: 'App not found' });
      if (IS_STAGING && req.query.demo === '1' && place.appId) {
        return res.json(aiVisits.demoWorkshopVisit((req.body || {}).seen));
      }
      if (IS_STAGING && req.query.demo === '1') {
        const { DEMO_NEEDS_FEED } = require('./workshop-overview');
        const mine = await demoPrivate(pool, req.user);
        return res.json(aiVisits.demoVisit({
          feed: DEMO_NEEDS_FEED,
          work: demoWork(),
          privateRoots: mine.map((p) => p.rootId),
        }));
      }
      const body = req.body || {};
      return res.json(await aiVisits.openVisit(pool, { userId: req.user.id, appId: place.appId, token: body.visit ?? null }));
    } catch (err) {
      log.error('ai-work', 'Failed to open a visit to the Homeroom bot list', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/api/ai/visit/seen', appOpenMarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      if (IS_STAGING && req.query.demo === '1') return res.json({ ok: true });
      const place = await visitPlace(req);
      if (!place) return res.status(404).json({ error: 'App not found' });
      const body = req.body || {};
      const noted = await aiVisits.noteVisit(pool, {
        userId: req.user.id, appId: place.appId, token: body.visit, seen: body.seen, left: body.left === true,
      });
      if (!noted) return res.status(400).json({ error: 'A visit token and what the list holds are required' });
      return res.json(noted);
    } catch (err) {
      log.error('ai-work', 'Failed to note a visit to the Homeroom bot list', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/api/ai/visit/opened', appOpenMarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      if (IS_STAGING && req.query.demo === '1') return res.json({ ok: true });
      const place = await visitPlace(req);
      if (!place) return res.status(404).json({ error: 'App not found' });
      const body = req.body || {};
      const noted = await aiVisits.noteOpened(pool, {
        userId: req.user.id, appId: place.appId, token: body.visit, band: body.band, identity: body.identity, standing: body.standing,
      });
      if (!noted) return res.status(400).json({ error: 'A visit token, band, identity and standing are required' });
      return res.json(noted);
    } catch (err) {
      log.error('ai-work', 'Failed to note a row opened in the Homeroom bot list', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // #6262: opening a request's, a change's or a decision's thread marks it
  // read, from its page (public/js/group-chat.js mountThread) or from the
  // Homeroom bot page's list. Body: { thread_id } or { thread_type,
  // thread_ref }, where the type is 'issue' (a request's number), 'session'
  // (a chat_sessions id) or 'governance' (an issues id). Reading is not
  // taking part, so there is no join gate; the thread must be this app's.
  router.post('/api/apps/:slug/threads/read', appOpenMarkLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const body = req.body || {};
      const raw = body.thread_id == null ? NaN : Number(body.thread_id);
      // ?demo=1 on staging names mock rows with negative ids, which open no
      // real thread; the page's dot still clears without an error.
      if (IS_STAGING && req.query.demo === '1' && Number.isInteger(raw) && raw < 0) {
        return res.json({ ok: true, unread: 0 });
      }
      let threadId = Number.isInteger(raw) && raw > 0 ? raw : null;
      if (!threadId && body.thread_type != null && body.thread_ref != null) {
        threadId = await threadReads.threadOf(pool, app.id, String(body.thread_type), Number(body.thread_ref));
      }
      if (!threadId) {
        // A page asks about its own number on every open, and some have no
        // thread: a staging mock request, a row the backfill has not reached,
        // ?demo=1's fake threads. That is an answer, not an error — a 4xx
        // here is a console error on a page that is otherwise fine (the same
        // reason GET threads/:number answers `thread: null`).
        return res.json({ ok: true, unread: 0 });
      }
      const { rows } = await pool.query('SELECT id FROM threads WHERE id = $1 AND app_id = $2', [threadId, app.id]);
      if (!rows.length) {
        // A number whose thread moved away is still an answer; a thread_id
        // the caller named is a mistake, and 404s (and another app's thread
        // is not this app's).
        if (body.thread_id == null) return res.json({ ok: true, unread: 0 });
        return res.status(404).json({ error: 'Thread not found' });
      }
      const moved = await threadReads.markRead(pool, { userId: req.user.id, threadId });
      if (!moved) return res.status(404).json({ error: 'Thread not found' });
      return res.json({ ok: true, unread: moved.unread });
    } catch (err) {
      log.error('ai-work', 'Failed to mark a thread read', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // 24 Nov 2026 (mobile 04): Dismiss on a Needs you row for a thread somebody
  // named the viewer in with @ (services/thread-mentions.js). It waves off
  // every @ of them in that thread so far; a newer one brings the row back.
  // Body: { thread_id }. Per person and per thread, and neither the bell's
  // read mark nor the thread's read cursor. Waving something off is not
  // taking part, so there is no join gate; the thread must be this app's.
  router.post('/api/apps/:slug/threads/mentions/dismiss', appChatReadLimiter, sameOriginBrowserOnly, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!req.user?.id) return res.status(401).json({ error: 'Not authenticated' });
      const raw = req.body && req.body.thread_id != null ? Number(req.body.thread_id) : NaN;
      // ?demo=1 on staging names mock rows with negative ids: nothing to keep.
      if (IS_STAGING && req.query.demo === '1' && Number.isInteger(raw) && raw < 0) return res.json({ ok: true });
      if (!Number.isInteger(raw) || raw <= 0) return res.status(400).json({ error: 'Invalid thread' });
      const app = await appAccess.getAppForUser(
        pool, req.params.slug, req.user, 'view', appAccess.ACCESS_COLUMNS
      );
      if (!app) return res.status(404).json({ error: 'App not found' });
      const { rows } = await pool.query('SELECT id FROM threads WHERE id = $1 AND app_id = $2', [raw, app.id]);
      if (!rows.length) return res.status(404).json({ error: 'Thread not found' });
      await threadMentions.dismiss(pool, { userId: req.user.id, threadId: raw });
      return res.json({ ok: true });
    } catch (err) {
      log.error('ai-work', 'Failed to dismiss a thread\'s @', { message: err.message });
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

module.exports = { aiWorkRoutes, demoWork, demoHistory, demoFinished };
