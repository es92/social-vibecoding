'use strict';

// The community card on a project's Workshop page
// (frontend/src/features/dev-board/workshop/community-card.tsx): who the
// project is for, who is in it, the approval rule, the channel, and Join.
// The server half — GET /api/apps/:slug/community and POST .../membership —
// is pinned against a real database in tests/communities-postgres.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createElement, loadTsx, renderToHtml } = require('./lib/render-tsx');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CARD = 'frontend/src/features/dev-board/workshop/community-card.tsx';

test('the approval rule is one sentence per regime, read from the server', () => {
  // In the page's words (first-session run-through, 5 Oct 2026): a change
  // "goes live", people "approve" it. It was "Members vote: a change merges
  // at 2 yes votes (2 active members), or unopposed after a wait."
  const { approvalLine } = loadTsx(CARD);
  const line = (a) => approvalLine({ policy: 'anyone', approvals_required: null, ...a });
  assert.equal(line({ electorate: 12, required: 5 }),
    'A change goes live when 5 of the 12 active members approve it, or after a wait if one approves and nobody objects.');
  assert.equal(line({ electorate: 2, required: 2 }),
    'A change goes live when both active members approve it, or after a wait if one approves and nobody objects.',
    'a two-person group: both of them');
  assert.equal(line({ electorate: 1, required: 1 }),
    'A change goes live when the only active member approves it.',
    'no wait to mention: the quiet path needs a Yes short of the threshold, and one Yes is the threshold');
  const solo = { policy: 'anyone', approvals_required: null, electorate: 1, required: 1 };
  assert.equal(approvalLine(solo, { audience: 'solo', is_member: true }),
    'A change goes live when you approve it.', 'Just you: the one approver is the reader (#4246)');
  assert.equal(approvalLine(solo, { audience: 'solo', is_member: false }),
    'A change goes live when the only active member approves it.', 'a visitor is not the approver');
  assert.equal(approvalLine(solo, { audience: 'invited', is_member: true }),
    'A change goes live when the only active member approves it.', 'a private community keeps the generic line');
  assert.equal(approvalLine({ ...solo, electorate: 2, required: 1 }, { audience: 'solo', is_member: true }),
    'A change goes live when 1 of the 2 active members approves it.', 'only when the reader is the whole electorate');
  assert.equal(line({ electorate: 3, required: 3 }), 'A change goes live when all 3 active members approve it, or after a wait if one approves and nobody objects.');
  assert.equal(line({ electorate: 3, required: 1 }), 'A change goes live when 1 of the 3 active members approves it.');
  assert.equal(approvalLine({ policy: 'anyone', approvals_required: 2, electorate: 30, required: 2 }),
    'A change goes live once 2 members approve it.',
    'a fixed count from dapp.json says the count, not the electorate, and has no wait');
  assert.equal(approvalLine({ policy: 'anyone', approvals_required: 1, electorate: 30, required: 1 }),
    'A change goes live once 1 member approves it.');
  assert.equal(approvalLine({ policy: 'invited', approvals_required: null, electorate: 3, required: 2 }),
    'A change goes live when 2 of the 3 approvers say yes, or after a wait if one says yes and nobody says no.',
    'invited approvers: the same math over the approvers, quiet path included');
  assert.equal(approvalLine({ policy: 'invited', approvals_required: null, electorate: 1, required: 1 }),
    'A change goes live when the only approver says yes.');
  assert.equal(approvalLine({ policy: 'invited', approvals_required: 2, electorate: 3, required: 2 }),
    'A change goes live when 2 of the 3 approvers say yes.', 'at least N approvers: no clock');
  assert.equal(approvalLine({ policy: 'invited', approvals_required: 3, electorate: 2, required: 3 }),
    'A change goes live when 3 approvers (there are 2) say yes.', 'a count larger than the roster says so');
  assert.equal(approvalLine(null), '');
  for (const a of [{ electorate: 12, required: 5 }, { electorate: 2, required: 2 }]) {
    assert.doesNotMatch(line(a), /merge|unopposed|yes vote/, 'no developer words');
  }
  // The card is the rule alone. The note under it, that changing the rules
  // is a change too and goes live only once approved, went (5 Oct 2026).
  assert.doesNotMatch(read(CARD), /Changing these rules|dev-ws-rules-sub/);
  assert.doesNotMatch(read('public/css/app.css'), /\.dev-ws-rules-sub/, 'and its style with it');
});

test('#4527, After-Workshop-B: the rule is one line, worded shorter where the card is narrow', () => {
  const CSS = read('public/css/app.css');
  // The three steps went, and their stacking with them: the rule is the
  // last line of the Overview card.
  assert.doesNotMatch(CSS, /\.dev-ws-rule-step|\.dev-ws-rule-join|\.dev-ws-strip\[data-ws-approval-rules\]/);
  // The shorter wording ("Goes live when …") fires when its container is
  // narrow, not only when the window is. (The Overview card that was its own
  // container was the brand look's, removed 26 Nov 2026.)
  assert.match(CSS, /\.dev-ws-ov-narrow \{ display: none; \}\n@container \(max-width: 520px\) \{\n\s*\.dev-ws-ov-wide \{ display: none; \}\n\s*\.dev-ws-ov-narrow \{ display: inline; \}\n\}/);
  // A rule over it, the shield, the words, then Rules at its far end.
  assert.match(CSS, /\.dev-ws-ov-rule \{\s*margin: 0; padding-top: 10px; border-top: 1px solid var\(--app-sheet-line\);\s*display: flex; align-items: flex-start; gap: 8px;/);
  assert.match(CSS, /\.dev-ws-ov-rule-text \{ flex: 1 1 auto; min-width: 0; \}/);
});

test('the audience line uses the words on screen, and "Just you" counts nobody', () => {
  const { audienceLine } = loadTsx(CARD);
  assert.equal(audienceLine({ audience: 'open', audience_label: 'Public community', member_count: 12 }), 'Public community · 12 members');
  assert.equal(audienceLine({ audience: 'invited', audience_label: 'Private community', member_count: 1 }), 'Private community · 1 member');
  assert.equal(audienceLine({ audience: 'solo', audience_label: 'Just you', member_count: 1 }), 'Just you');
});

test('#4896: the hero says "Just you so far" to the one person in a project nobody else has joined', () => {
  const { justYouSoFar, audienceLine } = loadTsx(CARD);
  assert.equal(justYouSoFar({ audience: 'solo' }, true), 'Just you so far');
  assert.equal(justYouSoFar({ audience: 'solo' }, false), null, 'not to somebody outside it, who is not "you"');
  assert.equal(justYouSoFar({ audience: 'invited' }, true), null);
  assert.equal(justYouSoFar({ audience: 'open' }, true), null);
  // The audience keeps its name everywhere else it is said (the Who can see
  // & change it sheet's line reads audienceLine).
  assert.equal(audienceLine({ audience: 'solo', audience_label: 'Just you', member_count: 1 }), 'Just you');
  assert.match(read('frontend/src/features/dialogs/who-decides.tsx'), /audience: audienceLine\(community\)/);
  const src = read(CARD);
  assert.match(src, /data-ws-community-audience="">\s*\{solo \|\| !data\.audience_label \? \(justYouSoFar\(data, member\) \|\| audienceLine\(data\)\) : data\.audience_label\}\s*<\/span>/,
    'under the name, from the first day');
  // 15 Oct 2026: one hub from the first day, and a link out is still Just
  // you: no first week's people row, and no "Private community" said for a
  // project nobody has joined.
  assert.doesNotMatch(src, /audienceLabel=\{justYouSoFar|WeekPeople|week\.privateCommunity|data-ws-seats/);
});

test('before the read the hero draws only what needs none: Open app and the ⋯', () => {
  // No server render of it, so no hydration to mismatch. The tile and the
  // name come with the read (HeroIdentity), so before it the hero is the
  // actions that depend on nothing it says, or nothing at all; the fetch
  // runs in a (layout) effect.
  const { CommunityCard } = loadTsx(CARD);
  assert.equal(renderToHtml(createElement(CommunityCard, { slug: 'notes' })), '');
  const pending = renderToHtml(createElement(CommunityCard, { slug: 'notes', name: 'Notes', canOpenApp: true }));
  assert.match(pending, /class="dev-ws-hero" data-ws-community-pending=""/);
  // One look (25 Nov 2026): Open app wears the shared sticker part, the page's one main action,
  // drawn by the Button primitive's primary `sun` variant.
  assert.match(pending, /<button type="button" data-ws-community-open-app="" class="one-btn one-btn-1 dev-ws-open-app">/);
  // Open app wears the community's colour from the root, where the header
  // sets it (features/header/community-tint.ts), not from a prop.
  assert.match(read('public/css/app.css'), /\.dev-ws-open-app \{[^}]*background: var\(--community-tint, var\(--accent\)\)/);
  assert.doesNotMatch(pending, /dev-ws-hero-name|data-ws-community=""|Join|data-ws-community-rule/,
    'no name before the read says it, and nothing that depends on membership before it is known');
  const src = read(CARD);
  // ONE READ FOR THE HUB: the hero and the hub's cards share the community
  // record, and each mount asks for a fresh copy unless one is on its way:
  // before the first paint, so a hub with none yet holds its skeleton
  // (communityPending, onboarding run two).
  assert.match(src, /const data = useCommunity\(slug\);/);
  // #6826: and a mount within COMMUNITY_FRESH_MS of an answered read shares
  // it, so the page's later parts (its rows, the hero, the channel card, the
  // sidebar's row) mount onto one GET /community rather than three.
  assert.match(src, /useLayoutEffect\(\(\) => \{\s+if \(!slug \|\| inflight\.has\(slug\)\) return;[\s\S]{0,400}?void reloadCommunity\(slug\);/);
});

test('the channel is a hub card at its old address; Join asks under its button and joins through offerJoin', () => {
  const src = read(CARD);
  const hub = read('frontend/src/features/dev-board/workshop/hub-cards.tsx');
  assert.doesNotMatch(src, /#messages\/app\//, 'the hero no longer carries a channel row');
  // The hub's way to the room is For you's Discussion row, which opens the
  // page's own Discussion place (the room at its address lives there).
  assert.match(hub, /data-ws-channel="preview"\s+data-ws-channel-open=""\s+data-ws-channel-handle=\{channel\.handle \|\| undefined\}\s+onClick=\{onOpen\}/,
    'the hub\'s Discussion row is a door to the Discussion place');
  assert.doesNotMatch(hub, /#messages\/app\//, 'and links to no second copy of the room');
  assert.match(src, /await offerJoin\(\{ code: 'join_required', app: \{ slug, name: name \|\| data\.name \|\| slug \} \}\)/,
    'the button asks the question every refusal asks, through the same function');
  assert.match(src, /registerJoinAnchor\(slug, \{/,
    'and while it shows, the hero is where that question is asked');
  assert.match(src, /getClientRects\(\)\.length > 0/,
    'but only while it is actually on screen');
  assert.match(src, /className="dev-ws-join-pop"[\s\S]*className="dev-ws-ask-q"[\s\S]*className="dev-ws-vote-sub"[\s\S]*dev-ws-answer-btn dev-ws-answer-join[\s\S]*className="dev-ws-vote-later"/,
    'the popup wears the vote popover\'s question, line, answer and "later"');
  const css = read('public/css/app.css');
  assert.match(css, /\.dev-ws-join-pop \{\s*position: absolute; top: calc\(100% \+ 12px\)/,
    'it hangs from the button');
  // Round 2 (15 Dec 2026): Join leads the banner's row at every width, so
  // the popup hangs from its START edge and never leaves the page (#852 had
  // it at the row's end, #7060 lined a phone's up with the old card's row).
  assert.match(css, /\.dev-ws-hero-summary \.dev-ws-hero-actions \.dev-ws-join-pop \{\s*inset-inline: 0 auto;\s*width: min\(20rem, var\(--platform-float-w\)\);/,
    'from Join\'s start edge, never wider than the page lets a float be');
  assert.doesNotMatch(css, /\.dev-ws-hero-member|\.dev-ws-project-card/, 'the old hero\'s member slot and the old project card are gone');
  // #4045: Leave is a row of the hub's ⋯ (it was the Joined pill), through
  // the same call Discover makes, and never the creator's.
  assert.match(src, /home\.setMembership\(slug, false\)/, 'Leave goes through the same call Discover makes');
  assert.doesNotMatch(src, /data-ws-community-leave=""|>\s*Joined\s*</, 'no Joined pill on the hero');
  assert.match(src, /return !!data && !!data\.is_member && !data\.is_creator;/, 'the creator is never offered Leave');
  // #3362: Invite is invite LINKS, which any member can make
  // (services/community-invites.js); Members & approvals stays the ⋯'s, behind
  // its own gate.
  // `member` is is_member, except under `?shot=invite-join`, which draws the
  // hero as an invitee sees it (#3700).
  assert.match(src, /const member = data\.is_member && !offer\?\.preview;/);
  // #4896: on a project that is just yours too, beside "Just you so far":
  // it was left to the Share it card, and a newcomer met "Just you" alone.
  // Round 2 (15 Dec 2026): with an app to open, Open is the banner's main
  // button and Invite people leads the ⋯; with none, Invite is the main one.
  assert.match(src, /const inviteButton = member && !offersApp \? \(\s*<Button[\s\S]{0,200}data-ws-community-invite=""/,
    'Invite is the main button of a member\'s banner with no app to open, a project of one included');
  assert.match(src, /invite: member && offersApp \? openInviteLinks : null,/,
    'and a row of the ⋯ where Open is');
  assert.doesNotMatch(src, /_plusMenuShowsMembers/, 'not by the members dialog\'s gate');
});

test('the hero leads the hub, above what is for you and what went live; who is around is the hero\'s (#3268)', () => {
  const lander = read('frontend/src/features/dev-board/workshop/workshop.tsx');
  const tab = lander.indexOf("{tab === 'status' ? (");
  const hero = lander.indexOf('<CommunityCard\n          slug={slug}');
  const forYou = lander.indexOf('<ForYouCard');
  const recent = lander.indexOf('<RecentlyLive');
  assert.ok(tab > 0 && hero > tab && forYou > hero && recent > forYou,
    'first on the hub, then For you and Recently live');
  assert.doesNotMatch(lander, /<MembersCard|<NeedsCard|<ChannelCard|<GoingCard/,
    'no separate Members & activity, Needs you, channel or metrics card');
  // The hub's head: its tile and name are the page's own record of the app,
  // the header chip's (improveStore), once it is about this project.
  assert.match(lander, /<CommunityCard\s+slug=\{slug\}\s+name=\{app\.name \|\| undefined\}\s+iconUrl=\{own \? app\.iconUrl : null\}\s+iconEmoji=\{own \? app\.iconEmoji : null\}\s+canOpenApp=\{!actions\.selfHosted\}/,
    'its tile and name are the header chip\'s');
});

test('6 Dec 2026: Open editor opens the Workshop with a live start; Round 2: it is a row of the banner\'s ⋯', () => {
  const src = read(CARD);
  // The banner's row: Join, Open, Invite, Make it public, then the ⋯, which
  // is handed Open editor to lead with (it was an outlined pill in the row).
  const row = src.slice(src.indexOf('<div className="dev-ws-hero-actions">'), src.indexOf('</BannerFrame>'));
  const at = (s) => row.indexOf(s);
  assert.ok(at('{joinButton}') >= 0 && at('{joinButton}') < at('{appButton}') && at('{appButton}') < at('{inviteButton}')
    && at('{inviteButton}') < at('<WipHeroPublic') && at('<WipHeroPublic') < at('{menuFor(acts)}'),
    'Join, Open, Invite, Make it public, the ⋯ last');
  assert.doesNotMatch(src, /data-ws-community-open-editor|editorButton/, 'no Open editor button in the row');
  assert.match(src, /editor: offersHubEditor\(\{ member, appLive, canOpenApp: !!canOpenApp, platform: !!platform, isAdmin \}\)\s*\? \(\) => openEditor\(slug\)\s*: null,/,
    'the ⋯ is handed it, for whoever is offered it');
  const catalog = JSON.parse(read('frontend/locales/en/project.json'));
  assert.equal(catalog['communityCard.openEditor'].text, 'Open editor');

  // Who is offered it. A member of a live app may change it; nobody else;
  // and Homeroom's own hub offers it to an admin only, as the live start is.
  const { offersHubEditor, hubAppLive } = loadTsx(CARD);
  assert.equal(offersHubEditor({ member: false, appLive: true, canOpenApp: true, platform: false, isAdmin: true }), false, 'not an outsider');
  assert.equal(offersHubEditor({ member: true, appLive: false, canOpenApp: true, platform: false, isAdmin: false }), false, 'nothing to open until it is live');
  assert.equal(offersHubEditor({ member: true, appLive: true, canOpenApp: false, platform: false, isAdmin: true }), false, 'a self-hosted app is never offered');
  assert.equal(offersHubEditor({ member: true, appLive: true, canOpenApp: true, platform: false, isAdmin: false }), true);
  assert.equal(offersHubEditor({ member: true, appLive: true, canOpenApp: false, platform: true, isAdmin: true }), true, 'Homeroom itself, to an admin');
  assert.equal(offersHubEditor({ member: true, appLive: true, canOpenApp: false, platform: true, isAdmin: false }), false, 'not to anyone else there');
  assert.equal(hubAppLive({ first_version: { line: 'building' } }), false);

  // The pending hero draws only what needs no read: its ⋯ is handed no acts.
  let handed = 'never called';
  const pending = renderToHtml(createElement(loadTsx(CARD).CommunityCard, {
    slug: 'notes', name: 'Notes', canOpenApp: true, menu: (acts) => { handed = acts; return null; },
  }));
  assert.match(pending, /data-ws-community-open-app=""/);
  assert.deepEqual({ ...handed }, { invite: null, share: null, editor: null });
});

test('6 Dec 2026: openEditor carries a live start, then lands on the project\'s Workshop', () => {
  const calls = [];
  const { openEditor } = loadTsx(CARD, {
    stubs: { '../../messages/new-chat-carry': { carryLiveStartToNewChat: (project) => calls.push(`carry:${project}`) } },
  });
  const prev = globalThis.window;
  globalThis.window = {
    location: { hash: '' },
    AppView: { _landOnTab: (slug, place) => calls.push(`${slug}:${place}`) },
  };
  try {
    openEditor('garden');
    assert.deepEqual(calls, ['carry:garden', 'garden:workshop'], 'the request names the project, then the address opens the chat');
    assert.equal(globalThis.window.location.hash, '#app/garden/workshop', 'a door to the Workshop place');
  } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
});

test('6 Dec 2026: liveStartWaiting reports a held live start without taking it', () => {
  const carry = loadTsx('frontend/src/features/messages/new-chat-carry.ts');
  carry.carryLiveStartToNewChat('garden', 1000);
  assert.equal(carry.liveStartWaiting(1000 + carry.CARRY_MS - 1), true);
  assert.equal(carry.liveStartWaiting(1000 + carry.CARRY_MS), false, 'too old to hand over');
  const held = carry.takeCarried(2000);
  assert.equal(held.send, true, 'and it is still there to be taken');
  assert.equal(held.project, 'garden', 'naming the project Open editor was pressed on (#7439)');
  assert.equal(carry.liveStartWaiting(2000), false, 'taken once');
});
