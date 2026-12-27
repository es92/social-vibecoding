/**
 * The project page's head: what this is, who it is for, and what you can do,
 * at the top of the project's own Workshop page, above where the app is.
 * It is the app page's banner (../../guest/project-card.tsx BannerFrame;
 * Round 2 of the app and community pages, 15 Dec 2026), the one the
 * signed-out project page wears, for a member and for somebody still
 * deciding alike. "Hero" below is that banner: the class names kept the word.
 *
 * ── Why it leads the page ──────────────────────────────────────────────
 *
 * Every project belongs to one community (src/services/communities.js), and
 * while the two are one-to-one the community is drawn AS its project: there
 * is no separate community page, so the facts that are the community's
 * rather than the code's live on the page the Workshop tab's row opens. The
 * page used to open on its dashboard, four numbers about the code, with the
 * community in a card under it; a person arriving from Discover or a shared
 * link met "18 open items" before they met the thing's name. So the page
 * leads with identity, the way a profile does, and the dashboard follows:
 *
 *   WHAT IT IS. The app's tile and name, the page's one large heading (the
 *   header chip's, from the page's own store), over who it is for, and
 *   dapp.json's one-line description when it has one (HeroIdentity).
 *
 *   WHO IT IS FOR. The audience, in the words people see (Public community,
 *   Private community, Just you), with how many are in it, "Public community
 *   · 266 members", under the name; and for a public or a private community
 *   WHO IS AROUND: this week's faces, "40 active this week" and their names
 *   (HeroActive). That is all the hub says about activity: it is who is
 *   here, not a dashboard of how they performed. The fortnight's small
 *   chart that sat beside the faces (#3268) is gone, and the hub draws no
 *   charts.
 *
 *   ONE ROW OF WHAT YOU CAN DO. One main button, the thing this viewer
 *   most likely wants: Join for somebody not in it, which asks in a popup
 *   under itself (below); "Open <name>" for a member, who reads "You're a
 *   member" over the name; Invite where there is no app to open. At most
 *   one white button beside it ("Open app" beside Join; "Make it public"
 *   on a project that is just yours). Then the ⋯ (`menu`, the page's
 *   DevPlusMenu), which leads with what did not earn a button (Invite
 *   people, Share: HubMenuActs) and holds Suggest an
 *   improvement, Leave and the project's settings. This head lists; it
 *   does not manage.
 *
 *   MAKE IT PUBLIC. Who a project is for can grow after it exists: Invite
 *   makes a Just-you project a private community, and "Make it public" (it
 *   was "Open it up") makes it a public one. Taking a public community back
 *   is the Who can see & change it sheet's (#4666,
 *   ../../dialogs/who-decides.tsx, from the ⋯ and the rule line's Rules):
 *   narrowing who a project is for is a setting, not an invitation, and the
 *   hero's row is for asking people in. That is a visibility change, POST
 *   /api/apps/:slug/visibility-pr here and /who-decides-pr in the sheet,
 *   offered to the same people the routes let open it (`can_manage`). It is a PROPOSAL, not a switch: dapp.json
 *   says who a project is for, so the change is voted in like any other
 *   line of it and applies once it merges. While one is up, the hero says
 *   so and links to it instead of offering a second.
 *
 *   HOW A CHANGE GETS IN is not on the hero any more. The approval rule is
 *   the last line of the Workshop's Overview card (ApprovalLine, below),
 *   beside the work it governs: on the hero it was a line about process
 *   between who is here and the channel.
 *
 *   WHERE THEY TALK is no longer a row here. The channel has a card of its
 *   own on the hub (./hub-cards.tsx), with its last messages, because it
 *   lives on the hub now rather than in Messages.
 *
 * Joining is what lets you take part here. The button asks the question every
 * join_required refusal asks, through lib/join-required.ts's offerJoin, and
 * while it shows it registers itself as that app's anchor, so a refusal from
 * anywhere on this page asks in the same popup.
 *
 * ── The island rules it keeps ──────────────────────────────────────────
 *
 * The hero's community half waits for its read: the fetch runs in an
 * effect, the first render is the identity alone (or nothing, without a
 * name), and a failed read leaves just that, rather than drawing an error
 * where nothing was asked for.
 */

import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode, type Ref } from 'react';

import { cn } from '@/lib/utils';

import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/feed';
import { CheckIcon, ChevronRightIcon, LockIcon, PlayIcon, PlusIcon, ShieldCheckIcon, UserGroupIcon, UserIcon, UserPlusIcon, XIcon } from '@/components/ui/icons';
import { InlineError } from '../../apps/load-error';
import { onAppFace } from '../../../lib/app-face';
import { plainErrorText } from '../../../lib/error-text';
import { focusInOrLost } from '../../../lib/modal-focus';
import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { listText, t as translate } from '../../../lib/i18n/runtime';
import { offerJoin, registerJoinAnchor } from '../../../lib/join-required';
import { AppIconContent, appIconKind } from '../../apps/app-card-view';
import { primeAsks } from '../../notify-ask/ask-state';
import { askToVerifyForPublic, identityNeededHere } from '../../auth/verify-identity';
import { invitedByLine, joinByInvite, useInviteOffer, type InviteJoin, type InviteOffer } from './invite-offer';
import { hubShot, hubShotPayload } from './hub-shot';
import { changeHref } from '../../../lib/change-href';
import { HubShelf, PartOf } from '../../shelf/hub-shelf';
import { hasShelf, homeOfAdded } from '../../shelf/model';
import { openAddApp } from '../../shelf/open';
import type { ApprovalPayload } from '../../who-decides/model';
import { BannerFrame, CARD_MAIN_BTN, CARD_SECOND_BTN, ProjectPreview, type ProjectCover } from '../../guest/project-card';
import type { GuestApp } from '../../guest/guest-data';
import { isTemplateBlock } from '../../templates/open-record.js';
import { canMakeHere, startFromTemplate } from '../../templates/start';
import { TemplateTag } from '../../templates/template-ui';

type Audience = 'open' | 'invited' | 'solo';

/**
 * The first version Homeroom bot is building from the project's
 * description, while it builds it (routes/apps.js hubFirstVersion): the
 * App tab's state, cut to what the hub says. Null once it is live, or when
 * the bot is not building one.
 */
export type HubFirstVersion = {
  preview_session?: number;
  preview?: { sessionId: number; sha: string; release: number };
  step: number | null;
  of: number | null;
  /** #4053: its build line for this viewer (homeroom-bot-progress.js
      buildLineOf), the App tab's and the made screen's; the words are
      ../../first-session/build-line.tsx's, never written here. */
  line: string | null;
  /** Run five: its stage while it is built (homeroom-bot-progress.js
      firstVersionPhase), named as the App tab names it. */
  phase?: unknown;
  /** Run six: how long it still has to go (services/first-version-eta.js). */
  estimate?: unknown;
  /** Built and up for approval: ready to try. */
  ready: boolean;
  /** The description is the viewer's. */
  mine: boolean;
  creator: string | null;
  /** What it waits on from its maker, for them alone. */
  waits_on: 'plan' | 'question' | null;
  /** The maker's DM with the bot, for them alone. */
  conversation_id: number | null;
  /** For its maker alone: where its plan waits, when that is a private
      thread of theirs rather than Main (routes/apps.js hubFirstVersion). */
  plan_at?: { conversationId: number | null; threadRootId: number; messageId: number | null } | null;
  /** The change, once it is ready to try. */
  session_id: number | null;
  /** #4074: the plan waiting for its maker's Build it, read only, for a
      member who did not start it (routes/apps.js sharedPlan); #4396: the
      plan its maker chose, while it is built and tested; else null. */
  plan?: {
    bullets: string[];
    questions: Array<{ question: string; suggested: string | null }>;
  } | null;
  /** 14 Oct 2026: its build stopped, nothing live yet (line 'stopped'). */
  stopped?: boolean;
  /** For its maker alone: where Homeroom bot said it stopped, with Try
      again under it (routes/apps.js stoppedThread). */
  thread?: { conversationId: number | null; threadRootId: number | null; messageId: number | null } | null;
};

/** One channel of a project (#4417): #general, or one of its topics. */
export interface PlaceChannel {
  /** The topic's registry row (its channel's thread ref); null for #general. */
  id: number | null;
  kind: 'general' | 'topic';
  /** The topic's category key (dapp.json `id`); null for #general. */
  key: string | null;
  handle: string;
  /** Handles it had before a rename, which still find it. */
  aliases: string[];
  name: string;
  about: string;
  icon: string;
  state: 'live' | 'archived' | 'merged';
  /** A merged topic: the key of the topic it joined, and when. */
  merged_into: string | null;
  merged_at: string | null;
  /** Open requests filed under it; null for #general and retired topics. */
  requests: number | null;
  unread: number;
  /** #5303: the viewer muted this channel (services/channel-mutes.js); its
      `unread` is then 0. Absent when the server did not say. */
  muted?: boolean;
  /** The figures its channel shows above the room (topic-figures.tsx);
      empty for #general and for a topic that names none. */
  figures?: string[];
}

/** The invite links out for a project, summed (community-invites.js summarizeLinks). */
export interface InviteSummary {
  /** How many links are live. */
  links: number;
  /** People who joined through them. */
  joined: number;
  /** People one of them queued, not let in yet. */
  waiting: number;
  /** When the soonest of them ends; null when none of them has an end. */
  expires_at: string | null;
}

export interface PlacesPayload {
  /** Votes waiting on the viewer here, or null when not counted. */
  owed: number | null;
  channels: PlaceChannel[];
  /** Topic proposals waiting for a vote (the Topics dialog lists them). */
  proposals?: Array<{ session_id: number; pr_number: number | null; pr_url: string | null; title: string | null }>;
}

/** One row of the hub's Top contributors card: a person and how many contributions. */
export interface HubContributor {
  id: number;
  username: string;
  display_name?: string | null;
  /** #7230: their picture (uploaded or generated), null with no account. */
  avatarUrl?: string | null;
  n: number;
}

export type CommunityPayload = {
  slug: string;
  name?: string;
  /** dapp.json's one-line description, or the first sentence of the
      description it was made from when dapp.json has none yet. */
  description?: string | null;
  /** The project's charter: dapp.json's statement of what it is trying to
      do, whether this viewer may propose a new one, and the change already
      waiting for a vote (routes/apps.js). Null when not read. */
  charter?: {
    text: string | null;
    can_propose: boolean;
    change: { session_id: number; pr_number: number | null; pr_url: string | null } | null;
  } | null;
  /** The picture its group voted in for its card, and its preview loop
      (routes/apps.js): the banner's picture, where there is an app to
      open. Null without one. */
  cover?: ProjectCover | null;
  /** #4045: the viewer has a live invite link for a project that is still
      just theirs. Only ever true for a member, on a Just you project. The
      hub says "Just you so far" whatever it says (15 Oct 2026): a link out
      is not a private community until somebody joins. */
  invite_link?: boolean;
  /** The invite links out, summed (services/community-invites.js
      inviteSummary): the viewer's own, or every one to someone who manages
      the project. No screen draws it since the Share it card went (26 Nov
      2026); it stays in the payload. Null when not read. */
  invite_summary?: InviteSummary | null;
  /** Since when the app itself has been live (routes/apps.js: when it
      first ran), for Recently live's card of the app while none of its
      changes has gone live yet. Null when it has never run. */
  live_since?: string | null;
  creator_draft?: import('./creator-draft').DraftRef;
  first_version?: HubFirstVersion | null;
  /** The app's template block (dapp.json `template`, normalized) when it
      offers itself as something to start from; null or absent when it is
      not a template. The App tab's Use as template bar reads it
      (../../templates/app-frame-bar.tsx). */
  template?: import('../../guest/guest-data').TemplateBlock | null;
  /** A template's own suggestions, for somebody not in it (../../shelf/goes-well.tsx). */
  goes_well_with?: unknown;
  /** How many communities run a version made from this template. */
  template_communities?: number;
  member_count: number;
  is_member: boolean;
  is_creator: boolean;
  audience: Audience;
  audience_label: string;
  members: Array<{ id: number; username: string; display_name?: string | null; avatarUrl?: string | null; source?: string }>;
  channel: {
    last_message: string | null;
    last_at: string | null;
    last_by: string | null;
    unread_count: number;
    /** The newest few messages, oldest first, for the hub's preview. */
    recent?: Array<{ id: number; content: string; created_at: string; by: string | null }>;
    /** Where Open goes: the app's channel, or #general for Homeroom's. */
    href?: string;
    /** `general` on Homeroom's own hub, whose channel #general is. */
    handle?: string | null;
    /** Where the hub's composer sends: the room's own write route. */
    post_url?: string | null;
    /** #5303: the viewer muted #general; `unread_count` is then 0. */
    muted?: boolean;
  } | null;
  /** Who has been around lately (communities.js activitySummary): the
      hub's people row reads the week's count and up to five of its people
      by name, most recent first. `daily` is the last fourteen days, oldest
      first, as people per day; the hub draws no chart of it. */
  activity?: {
    active_week: number;
    shipped_month: number;
    daily?: Array<{ day: string; n: number }>;
    active_people?: Array<{ id: number; username: string; display_name?: string | null; avatarUrl?: string | null }>;
  } | null;
  /** Who took part most (communities.js contributorsSummary, request 6837):
      up to five people this calendar month and up to five over all time,
      the most first, each with one number: their changes that went live,
      their votes on changes and the requests they filed, one each. The
      hub's Top contributors card (./hub-cards.tsx ContributorsCard). */
  contributors?: { month: HubContributor[]; all_time: HubContributor[] } | null;
  /** Hearts and plays (src/services/app-popularity.js): how many times the
      app was played or opened, one per person per day, how many accounts
      gave it a heart and whether the reader has. `played`: the app is a
      game. The hub's card (./hub-cards.tsx PopularityCard). Null on the
      platform's own project, which has no app, and when not read. */
  popularity?: { plays: number; hearts: number; hearted: boolean; played: boolean } | null;
  /** Whether this viewer may propose who the project is for (the creator,
      an app admin or a platform admin; never the platform's own app). */
  can_manage?: boolean;
  /** An audience change already up for a vote, if one is. */
  audience_change?: { session_id: number; pr_number: number | null; title: string | null } | null;
  /**
   * #4417: THE PLACES — what the project's list says beside each of its
   * places: the votes owed here, and every channel, #general first, then
   * each topic in dapp.json's order, retired ones included and marked so
   * (the list draws the live ones). Null when it could not be read.
   */
  places?: PlacesPayload | null;
  approval: ApprovalPayload;
  /** #4666: who can see and build it, as the two columns say. */
  visibility?: { build: 'public' | 'private'; view: 'public' | 'private' } | null;
  repo_visibility_follows_project?: boolean;
  /** #4666: a change to who can see and change it already up for a vote. */
  who_decides_change?: { session_id: number; pr_number: number | null; title: string | null } | null;
  /**
   * VERSIONS (docs/plans/versions.md). On a version, the original it was
   * made from and whether it gets that original's updates; null on
   * everything else. Absent from a server that predates versions.
   */
  made_from?: { slug: string; name: string | null; following: boolean } | null;
  /** The community's apps (../../shelf/model.ts): one for a project on its own. Null on Homeroom's own hub, and when it could not be read. */
  shelf?: import('../../shelf/model').Shelf | null;
  /** On an original, how many versions were made of it and how many get its updates; null otherwise. */
  versions?: { count: number; following: number } | null;
};

/**
 * The rule's sentences for one kind of voter, as message ids. Each is the
 * whole sentence, because who has to say yes is worded by how many that is
 * out of how many: "2 of the 12 active members", "both active members", "the
 * only approver". A count dapp.json set can name more people than there are
 * (`short`), and then says how many there are. The `Quiet` ones add the
 * path that needs one Yes and no objection.
 */
type RuleIds = {
  some: string; someQuiet: string;
  short: string; shortQuiet: string;
  only: string;
  both: string; bothQuiet: string;
  all: string; allQuiet: string;
};

const APPROVER_RULE: RuleIds = {
  some: 'project:communityCard.rule.approvers.some',
  someQuiet: 'project:communityCard.rule.approvers.someQuiet',
  short: 'project:communityCard.rule.approvers.short',
  shortQuiet: 'project:communityCard.rule.approvers.shortQuiet',
  only: 'project:communityCard.rule.approvers.only',
  both: 'project:communityCard.rule.approvers.both',
  bothQuiet: 'project:communityCard.rule.approvers.bothQuiet',
  all: 'project:communityCard.rule.approvers.all',
  allQuiet: 'project:communityCard.rule.approvers.allQuiet',
};

const MEMBER_RULE: RuleIds = {
  some: 'project:communityCard.rule.members.some',
  someQuiet: 'project:communityCard.rule.members.someQuiet',
  short: 'project:communityCard.rule.members.short',
  shortQuiet: 'project:communityCard.rule.members.shortQuiet',
  only: 'project:communityCard.rule.members.only',
  both: 'project:communityCard.rule.members.both',
  bothQuiet: 'project:communityCard.rule.members.bothQuiet',
  all: 'project:communityCard.rule.members.all',
  allQuiet: 'project:communityCard.rule.members.allQuiet',
};

function ruleLine(ids: RuleIds, required: number, of: number, quiet: boolean): string {
  if (required < of) return translate(quiet ? ids.someQuiet : ids.some, { count: required, total: of });
  // Counted by how many there are: that is the number English words differently.
  if (required > of) return translate(quiet ? ids.shortQuiet : ids.short, { count: of, required });
  if (of === 1) return translate(ids.only);
  if (of === 2) return translate(quiet ? ids.bothQuiet : ids.both);
  return translate(quiet ? ids.allQuiet : ids.all, { count: of });
}

/**
 * The approval rule as one sentence, in the words the rest of the page
 * uses: a change "goes live", people "approve" it. Exported and pure so the
 * wording is tested against the three regimes governance.js knows:
 *
 *   - members vote (the default): the eased threshold over the active
 *     members, or the quiet path, which needs one Yes and no objection
 *     (active-users.js lazyWindowMs) and so cannot apply when one Yes is
 *     already the threshold;
 *   - invited approvers: the same math over the approvers alone;
 *   - at least N (dapp.json's approvals_required, either policy): N
 *     approvals and no clock at all.
 *
 * First-session run-through, 5 Oct 2026: "Members vote: a change merges at
 * 2 yes votes (2 active members), or unopposed after a wait" was the
 * sentence a newcomer met here.
 */
export function approvalLine(
  approval: CommunityPayload['approval'] | null | undefined,
  viewer?: Pick<CommunityPayload, 'audience' | 'is_member'> & { is_creator?: boolean } | null,
): string {
  if (!approval) return '';
  // #4666: a preset's line, as plain text (its face and bold are the card's).
  const preset = presetSentence(approval, viewer ? { ...viewer, is_creator: !!viewer.is_creator } : viewer);
  if (preset) return translate(preset.long, preset.values).replace(/<\/?\d+>/g, '');
  const required = Math.max(1, Number(approval.required) || 1);
  const electorate = Math.max(1, Number(approval.electorate) || 1);
  // A Just you project's one approver is the person reading it (#4246).
  if (viewer?.audience === 'solo' && viewer.is_member
    && Number(approval.electorate) === 1 && Number(approval.required) === 1) {
    return translate('project:communityCard.rule.you');
  }
  const fixed = approval.approvals_required != null;
  const quiet = !fixed && required > 1;
  if (approval.policy === 'invited') {
    return ruleLine(APPROVER_RULE, required, electorate, quiet);
  }
  if (fixed) {
    return translate('project:communityCard.rule.fixed', { count: required });
  }
  return ruleLine(MEMBER_RULE, required, electorate, quiet);
}

/** "Public community · 12 members"; "Just you" alone, because there is one. */
export function audienceLine(p: Pick<CommunityPayload, 'audience' | 'audience_label' | 'member_count'>): string {
  if (p.audience === 'solo') return p.audience_label || translate('project:communityCard.audience.justYou');
  return translate('project:communityCard.audience.withMembers', { audience: p.audience_label, count: Number(p.member_count) || 0 });
}

/**
 * #4896: "Just you so far", the hero's words for a project nobody else has
 * joined, said to the one person in it, with Invite beside it. A newcomer
 * met "Just you" on the page right after the made screen said "Your new
 * community" (onboarding run, 12 Oct 2026); "so far" says it is where the
 * project starts, not what it is. Null for anyone else, and everywhere else
 * the audience is named (lists, the Who can see & change it sheet) it keeps
 * its name, audienceLine's.
 */
export function justYouSoFar(p: Pick<CommunityPayload, 'audience'>, member: boolean): string | null {
  return p.audience === 'solo' && member ? translate('project:communityCard.audience.justYouSoFar') : null;
}

/**
 * The pending audience change in the hero's words. The PR's title is the
 * settings dialog's ("Make this app public"); the hero says what it means
 * for who the project is for.
 */
export function audienceChangeLine(title: string | null | undefined): string {
  const t = String(title || '');
  if (/ public$/.test(t)) return translate('project:communityCard.audienceChange.toPublic');
  if (/private \(collaborators only\)$/.test(t)) return translate('project:communityCard.audienceChange.toPrivate');
  return translate('project:communityCard.audienceChange.other');
}

function AudienceGlyph({ audience }: { audience: Audience }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  if (audience === 'solo') return <UserIcon className={cls} aria-hidden="true" />;
  if (audience === 'invited') return <LockIcon className={cls} aria-hidden="true" />;
  return <UserGroupIcon className={cls} aria-hidden="true" />;
}

async function readCommunity(slug: string, inspect: boolean): Promise<CommunityPayload | null> {
  // `?shot=hub-first-week` (./hub-shot.ts): a made-up first week, drawn for
  // the before/after shots in place of the server's answer.
  const shot = hubShot();
  if (shot) return hubShotPayload(slug, shot);
  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/community`, inspect
      ? { headers: { 'X-Hub-Preview': '1' }, cache: 'no-store' } : undefined);
    if (!res.ok) return null;
    return (await res.json()) as CommunityPayload;
  } catch {
    return null;
  }
}

/*
 * ONE READ FOR THE WHOLE HUB. The hero, the channel card and Members &
 * activity all draw from GET /api/apps/:slug/community, so they share this
 * cache rather than asking three times. Each consumer's mount asks for a
 * fresh copy unless one is already on its way, and a failed read keeps the
 * last good answer rather than blanking the page.
 */
const communities = new Map<string, CommunityPayload>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
/**
 * When each slug's record was last answered, ms since the epoch (#6826).
 * The Workshop's parts mount one after another as the board's skeleton
 * gives way (the page, its rows, the hero, the channel card, and the
 * sidebar's row), and each mount used to send its own read — three of the
 * same GET per open. A mount within this window of an answered read shares
 * that answer instead. An explicit `reloadCommunity` (after a write, the
 * first-version poll, a channel read) always reads.
 */
const answeredAt = new Map<string, number>();
const COMMUNITY_FRESH_MS = 5000;

/**
 * Invite people with a link (#3362): the Homeroom menu's invite pane, a link
 * to this project anyone can use to join it (../../app-context/invite-pane.tsx).
 * The menu's own "Invite to community" row is gone, so the hub's Invite is
 * the way in, beside the people it adds. Collaborators and approvals are
 * still the ⋯'s "Members & approvals".
 *
 * ONE CALL, which opens the menu ON the invite pane. It was `open()` then
 * `showInvite()`, and the sheet went up twice: short, on the pane's loading
 * line, then tall when the link came, with the dim fading in again between
 * (AppContext.openInvite says why).
 */
export function openInviteLinks(): void {
  const ctx = (window as any).AppContext;
  if (!ctx) return;
  void ctx.openInvite?.();
}

// The community was given another name (../../../lib/app-face.ts): its page and
// its apps' pages say so without being opened again.
onAppFace((patch, source) => {
  if (source !== 'push' || patch.communityName === undefined) return;
  for (const [slug, held] of communities) if (held.shelf?.home === patch.slug) void reloadCommunity(slug);
});

export function reloadCommunity(slug: string, inspect = false): Promise<void> {
  if (!slug) return Promise.resolve();
  const pending = readCommunity(slug, inspect).then((next) => {
    // A late discovery must never replace a newer run, release or live card.
    if (inflight.get(slug) !== pending && (inspect || next?.creator_draft || next?.first_version?.preview_session)) return;
    if (!next && inspect) {
      const previous = communities.get(slug);
      if (previous?.first_version?.preview) {
        next = { ...previous, first_version: { ...previous.first_version, preview: undefined } };
      }
    }
    inflight.delete(slug);
    answeredAt.set(slug, Date.now());
    if (next && next.slug === slug) {
      communities.set(slug, next);
      for (const listener of [...listeners]) listener();
    } else if (!communities.has(slug)) {
      // No record, but a hub that held its skeleton for one draws now.
      for (const listener of [...listeners]) listener();
    }
  });
  inflight.set(slug, pending);
  return pending;
}

/**
 * Ask for `slug`'s record as its page is opened (public/js/app.js
 * navigateToApp), not once the page has mounted: the Hub and the Workshop
 * hold their placeholder for it (communityPending), and asked for last it
 * waited behind the board's ten reads. The page's own mount shares it.
 */
export function prefetchCommunity(slug: string | null): void {
  if (slug && !communities.has(slug) && !inflight.has(slug)) void reloadCommunity(slug);
}

/**
 * The record already read for `slug`, or null, without asking for one: for a
 * caller outside React (the chat's `#name` links, ./place-store.ts).
 */
export function cachedCommunity(slug: string): CommunityPayload | null {
  return (slug && communities.get(slug)) || null;
}

/** Whether a read of `slug`'s record is on its way. */
export function communityInflight(slug: string): boolean {
  return !!slug && inflight.has(slug);
}

/** Whether `slug`'s record was asked for and could not be read, with none known from before. */
export function communityFailed(slug: string): boolean {
  return !!slug && answeredAt.has(slug) && !communities.has(slug) && !inflight.has(slug);
}

/**
 * ONE DRAW, NOT TWO (onboarding run two, 12 Oct 2026, iPhone 17 Safari): the
 * hub drew once with the board's data, "For you · Nothing more to vote on ·
 * Your work" and Open app alone at the top, then again 0.22s later when this
 * record came, as "Just you so far · Open app · Invite" with "Share it". Its
 * skeleton now holds while the record is on its way and none is known yet:
 * asked for before the first paint (useCommunity's layout effect), so the
 * draft never paints, and let go when it is answered, or refused.
 */
export function communityPending(slug: string): boolean {
  return !!slug && !communities.has(slug) && inflight.has(slug);
}

/**
 * The record for `slug` as the cache holds it, read only when nothing is
 * there or on its way: for a view beside the page (the phone's drawer,
 * ../../nav-drawer/nav-drawer.tsx) that should not ask again for what the
 * page has just asked for.
 */
export function useCachedCommunity(slug: string): CommunityPayload | null {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  useEffect(() => {
    if (!slug || communities.has(slug) || inflight.has(slug)) return;
    void reloadCommunity(slug);
  }, [slug]);
  return slug ? communities.get(slug) || null : null;
}

export function useCommunity(slug: string): CommunityPayload | null {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  // Just ahead of the record the hub is drawn with: what decides whether the
  // hub has its notification card, so both are known when it is drawn
  // (../../notify-ask/community-ask.tsx).
  useLayoutEffect(() => { if (slug) void primeAsks(); }, [slug]);
  // Before the first paint, so a hub with no record yet draws its skeleton
  // rather than a draft of itself (ONE DRAW, NOT TWO, communityPending).
  useLayoutEffect(() => {
    if (!slug || inflight.has(slug)) return;
    // #6826: the page's later-mounted parts (its rows, the hero, the
    // channel card, the sidebar's row) share the open's own read rather
    // than each sending the same one again.
    const at = answeredAt.get(slug) || 0;
    if (communities.has(slug) && Date.now() - at < COMMUNITY_FRESH_MS) return;
    void reloadCommunity(slug);
    if (!communities.has(slug)) bump();
  }, [slug]);
  return slug ? communities.get(slug) || null : null;
}

/** How many faces the hero shows before the count says the rest. */
export const HERO_FACES = 5;

/** Up to HERO_FACES faces, overlapping; nothing for nobody. */
function HeroFaces({ members }: { members: CommunityPayload['members'] | null | undefined }) {
  const faces = (members || []).slice(0, HERO_FACES);
  if (!faces.length) return null;
  return (
    <span className="dev-ws-hero-faces" aria-hidden="true">
      {faces.map((m) => <PersonAvatar key={m.id} name={m.username} src={m.avatarUrl} size={null} className="dev-ws-hero-face" title={`@${m.username}`} />)}
    </span>
  );
}

/**
 * The hub's people line (#3268): up to HERO_FACES faces, then who the
 * community is for and how many are in it, "Public community · 23 members".
 * The label used to be a chip of its own under the name, and the name is the
 * coloured header's now, so the audience rides the count instead of spending
 * a row of the page on itself. Just you is the label alone.
 */
export function HeroPeople({ members, count, audience, audienceLabel, children }: {
  members: CommunityPayload['members'] | null | undefined;
  count: number;
  audience?: Audience;
  audienceLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="dev-ws-hero-people" data-ws-members="">
      <HeroFaces members={members} />
      <HeroCount count={count} audience={audience} audienceLabel={audienceLabel} />
      {children}
    </div>
  );
}

/** "Public community · 23 members", the audience's glyph leading it. */
function HeroCount({ count, audience, audienceLabel }: { count: number; audience?: Audience; audienceLabel?: string }) {
  const t = useMessages('project');
  const solo = audience === 'solo';
  return (
    <span className="dev-ws-hero-count" data-ws-members-cell="members">
      {!audienceLabel ? (solo ? null : t('project:communityCard.people.members', { count }))
        : solo ? <AudienceLabel audience={audience}>{audienceLabel}</AudienceLabel>
          : (
            // One message: the audience, drawn with its glyph, then the count.
            <RichMessage
              id="project:communityCard.people.audienceMembers"
              values={{ audience: audienceLabel, count }}
              components={[<AudienceLabel audience={audience} />]}
            />
          )}
    </span>
  );
}

/** The audience's words in bold, its glyph leading them. */
function AudienceLabel({ audience, children }: { audience?: Audience; children?: ReactNode }) {
  return (
    <span className="dev-ws-hero-audience" data-ws-community-audience="">
      {audience ? <AudienceGlyph audience={audience} /> : null}
      <b>{children}</b>
    </span>
  );
}

/**
 * WHO IS AROUND, BY NAME (the hub's people row): up to HERO_FACES faces of
 * the people active this week (GET .../community `activity.active_people`,
 * most recently active first), "+N" for the rest of them, then "40 active
 * this week" over their names, "evan, talha, zura, scraido2, kempis and 35
 * more". The count is the week's (`active_week`), so the names are some of
 * the people it counts. On a phone the names give way first.
 *
 * That is all the hub says about activity: it is who is here, not a
 * dashboard of how they performed, so it draws no chart. A zero says
 * nothing: with nobody around this week there is no row.
 */
export function HeroActive({ activity }: { activity: CommunityPayload['activity'] | null | undefined }) {
  const t = useMessages('project');
  const count = Number(activity?.active_week) || 0;
  if (!count) return null;
  const people = (activity?.active_people || []).filter((p) => p && p.username).slice(0, HERO_FACES);
  const rest = Math.max(0, count - people.length);
  const names = listText(people.map((p) => p.username));
  return (
    <div className="dev-ws-hero-active" data-ws-members="" data-ws-active-people={String(count)}>
      {people.length ? (
        <span className="dev-ws-hero-faces" aria-hidden="true">
          {people.map((p) => <PersonAvatar key={p.id} name={p.username} src={p.avatarUrl} size={null} className="dev-ws-hero-face" title={`@${p.username}`} />)}
          {rest ? <span className="dev-ws-hero-face dev-ws-hero-face-more">{t('project:hub.people.moreFaces', { count: rest })}</span> : null}
        </span>
      ) : null}
      <span className="dev-ws-hero-active-words">
        <span className="dev-ws-hero-active-n" data-ws-members-cell="active">{t('project:hub.people.active', { count })}</span>
        {people.length ? (
          <span className="dev-ws-hero-active-names" data-ws-active-names="">
            {rest ? t('project:hub.people.namesAndMore', { names, count: rest }) : names}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/**
 * WHAT IT IS, AND WHO IT IS FOR (the hub's head): the project's tile and
 * name, the page's one large heading, over "Public community · 266 members"
 * (Just you alone, for a project that is just yours: "Just you so far" to
 * the one person in it, justYouSoFar). The tile and name are the page's own
 * record of the app (improveStore, the header chip's), else the community
 * record's name and a letter.
 */
/**
 * WHERE IT CAME FROM, OR WHAT CAME OF IT (docs/plans/versions.md): one line
 * under who it is for. On a version, "Made from Tier list · Gets its updates"
 * (or "Doesn't get its updates"), the original's name opening its page; on
 * an original, "214 versions · 160 get its updates". A note about the
 * project, not a status, so it is text in the line above's muted ink, as
 * Discover's line is. Nothing on a project that is neither, nothing for a
 * zero ("0 versions"), and nothing from a server that sends neither field.
 * Pure: it reads the community record the hero already has.
 */
export function HeroLineage({ data }: { data: CommunityPayload }): ReactNode {
  const t = useMessages('project');
  const from = data.made_from;
  if (from && typeof from === 'object' && from.slug) {
    return (
      <span className="dev-ws-hero-lineage" data-ws-made-from={from.slug}>
        <RichMessage
          id={from.following ? 'project:communityCard.lineage.madeFrom.gets' : 'project:communityCard.lineage.madeFrom.doesNotGet'}
          values={{ project: from.name || from.slug }}
          components={[<a className="dev-ws-hero-lineage-link" href={`#app/${encodeURIComponent(from.slug)}`} />]}
        />
      </span>
    );
  }
  const v = data.versions;
  const count = v ? Math.max(0, Math.floor(Number(v.count) || 0)) : 0;
  if (!v || !count) return null;
  const following = Math.min(count, Math.max(0, Math.floor(Number(v.following) || 0)));
  return (
    <span className="dev-ws-hero-lineage" data-ws-versions={String(count)}>
      {!following ? t('project:communityCard.lineage.versions.count', { count })
        : count === 1 ? t('project:communityCard.lineage.versions.oneGetsUpdates')
          : t('project:communityCard.lineage.versions.manyGetUpdates', { count: following, versions: count })}
    </span>
  );
}

function HeroIdentity({ slug, name, iconUrl, iconEmoji, data, member }: {
  slug: string;
  name: string;
  iconUrl?: string | null;
  iconEmoji?: string | null;
  data: CommunityPayload;
  member: boolean;
}) {
  const app = { slug, name, icon_url: iconUrl || null, icon_emoji: iconEmoji || null };
  const solo = data.audience === 'solo';
  const count = Number(data.member_count) || 0;
  const t = useMessages('project');
  // Who it is for and who is in it are two things on the line, each with
  // its own mark, in place of one run of words.
  return (
    <div className="dev-ws-hero-id" data-ws-community-id="">
      <span className="app-icon-tile dev-ws-hero-tile" data-icon={appIconKind(app)} aria-hidden="true">
        <AppIconContent app={app} />
      </span>
      <span className="dev-ws-hero-id-text">
        <h1 className="dev-ws-hero-name" data-ws-community-name="">{name}</h1>
        <span className="dev-ws-hero-id-sub" data-ws-members-cell="members">
          {/* One line: what kind of community, and who is in it. Invite is
              the action row's (CommunityCard). */}
          <span className="wip-hub-meta">
            <span className="wip-hub-meta-kind" data-audience={data.audience}>
              <AudienceGlyph audience={data.audience} />
              <span className="dev-ws-hero-audience" data-ws-community-audience="">
                {solo || !data.audience_label ? (justYouSoFar(data, member) || audienceLine(data)) : data.audience_label}
              </span>
            </span>
            {!solo && data.audience_label && count > 0 ? (
              // Phone review #52 (23 Nov 2026): the faces and the count
              // looked like a way to see who is in it and did nothing; the
              // roster was three levels down the ⋯ menu. They open it.
              // Zero says nothing: a project nobody is in yet (somebody
              // still deciding sees this banner too) names its audience alone.
              <button
                type="button"
                className="wip-hub-meta-people"
                data-ws-members-open=""
                title={t('project:communityCard.people.open')}
                onClick={() => { (window as any).AppView?.openMembersModal?.(); }}
              >
                <HeroFaces members={data.members} />
                {t('project:communityCard.people.members', { count })}
              </button>
            ) : null}
          </span>
        </span>
        <HeroLineage data={data} />
      </span>
    </div>
  );
}

/**
 * Open the visibility proposal (POST /api/apps/:slug/visibility-pr) that
 * makes a project public or private. A public community is public to use and
 * to build; a private community is private to both, as the create dialog
 * maps them. A 409 is one already up, which the hero shows either way, so it
 * is not an error. Throws with words a person can read.
 *
 * #4378: making it public needs a verified owner. The route answers
 * `identity_required` for one who is not; then the verify sheet asks, and
 * once a phone is linked the proposal is sent again. Resolves false when
 * they said Not now (the project stays private), true once it is up.
 */
export async function proposeAudience(slug: string, to: 'public' | 'private'): Promise<boolean> {
  const send = () => fetch(`/api/apps/${encodeURIComponent(slug)}/visibility-pr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(to === 'private'
      ? { collabVisibility: 'private', viewVisibility: 'private' }
      : { collabVisibility: 'public', viewVisibility: 'public' }),
  });
  let res = await send();
  if (!res.ok && res.status !== 409) {
    let body = await res.json().catch(() => ({}));
    if (body && body.code === 'identity_required') {
      if (!(await askToVerifyForPublic())) return false;
      res = await send();
      if (res.ok || res.status === 409) return true;
      body = await res.json().catch(() => ({}));
    }
    throw new Error((body && body.error) || translate('project:communityCard.audienceChange.failed'));
  }
  return true;
}

/**
 * Before "Make it public" asks its question: an owner the verified-identity
 * rule still holds is asked to verify first ("Verify to make it public").
 * True to go on as before; false for Not now, which leaves it private.
 */
export async function verifiedToGoPublic(): Promise<boolean> {
  if (!identityNeededHere()) return true;
  return askToVerifyForPublic();
}

/** What making it public means, said before it is proposed (the Make it public popup): a message id. */
export const MAKE_PUBLIC_LINE = 'project:communityCard.makePublic.explain';

/**
 * Leave, from the hub's ⋯ (#4045): it was the hero's Joined pill. Whether
 * the ⋯ offers it: a member who did not start the project (they cannot
 * leave what they started).
 */
export function canLeave(data: Pick<CommunityPayload, 'is_member' | 'is_creator'> | null | undefined): boolean {
  return !!data && !!data.is_member && !data.is_creator;
}

/** Leave the community: Home.setMembership asks first, then the hub re-reads. */
export async function leaveCommunity(slug: string): Promise<void> {
  const home = (window as any).Home;
  if (!slug || !home?.setMembership) return;
  try {
    await home.setMembership(slug, false);
  } finally {
    await reloadCommunity(slug);
  }
}

/**
 * "Make it public" on a project that is just yours (ShareItCard): the
 * audience change as a question under its button, the Join popup's shape. The answer opens the visibility
 * PR; the hero then re-reads and shows it as up for a vote. Only this way
 * round: who can see a project is the Who can see & change it sheet's
 * (../../dialogs/who-decides.tsx), from the ⋯ and the rule line's Rules.
 */
function MakePublic({ slug, name, onOpened }: {
  slug: string;
  name: string;
  onOpened: () => void;
}) {
  const t = useMessages('project');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    // #6510: Escape from inside the question gives focus back to the button
    // that asked it, not to the top of the page.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const back = focusInOrLost(popRef.current);
      setOpen(false);
      if (back) btnRef.current?.focus({ preventScroll: true });
    };
    const onDown = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (popRef.current?.contains(t) || btnRef.current?.contains(t))) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const propose = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const proposed = await proposeAudience(slug, 'public');
      setOpen(false);
      if (proposed) onOpened();
    } catch (err) {
      setError(plainErrorText(err, t('project:communityCard.audienceChange.failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="dev-ws-join-anchor">
      <Button
        ref={btnRef}
        type="button"
        variant="unstyled"
        size="none"
        ink="none"
        className="apb-btn apb-btn-white"
        data-ws-community-audience-change="open"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setError('');
          if (open) { setOpen(false); return; }
          // #4378: an owner still to verify is asked first; Not now leaves it private.
          void verifiedToGoPublic().then((go) => { if (go) setOpen(true); });
        }}
      >
        {t('project:communityCard.share.makePublic')}
      </Button>
      {open ? (
        <div
          ref={popRef}
          className="dev-ws-join-pop"
          role="dialog"
          aria-label={t('project:communityCard.makePublic.question', { project: name })}
          data-ws-audience-pop=""
        >
          <p className="dev-ws-ask-q">{t('project:communityCard.makePublic.question', { project: name })}</p>
          <p className="dev-ws-vote-sub">{t(MAKE_PUBLIC_LINE)}</p>
          {error ? <InlineError className="dev-ws-audience-error" rootAttrs={{ 'data-ws-audience-error': '' }} message={error} /> : null}
          <div className="dev-ws-answer-row">
            <button
              type="button"
              className="dev-ws-answer-btn dev-ws-answer-join"
              data-ws-audience-answer="propose"
              autoFocus
              disabled={busy}
              onClick={() => { void propose(); }}
            >
              {t('project:communityCard.makePublic.propose')}
            </button>
          </div>
          <button
            type="button"
            className="dev-ws-vote-later"
            data-ws-audience-answer="later"
            onClick={() => { setOpen(false); btnRef.current?.focus({ preventScroll: true }); }}
          >
            {t('project:communityCard.makePublic.notNow')}
          </button>
        </div>
      ) : null}
    </span>
  );
}

/**
 * WHO INVITED THEM, AND JOIN (#3700): "@maya invited you", their note, one
 * "Join <name>" as the screen's primary button, standing alone. The
 * confirm's words (./invite-offer.ts), on a page. First in the
 * hero of a page an invite link opened, and the body of a private
 * community's invite preview (../../invite-preview). `children` hang under
 * the button: the hero's Join question.
 */
/**
 * "Make it public" in the hero, beside Open app, for a just-yours project
 * its viewer manages, with no such change already up (#4045, #4666). This
 * is its one place on the hub.
 */
function WipHeroPublic({ slug, name, data }: { slug: string; name: string; data: CommunityPayload }): ReactNode {
  if (data.audience !== 'solo' || !data.can_manage || data.audience_change) return null;
  return <MakePublic slug={slug} name={name} onOpened={() => { void reloadCommunity(slug); }} />;
}

export function InviteCard({ offer, name, unnamed = false, busy, onJoin, joinRef, children }: {
  offer: Pick<InviteOffer, 'inviter' | 'inviterName' | 'inviterMadeIt' | 'building' | 'note'>;
  name: string;
  /** `name` is a stand-in for a community whose name did not come with the link. */
  unnamed?: boolean;
  busy: boolean;
  onJoin: () => void;
  joinRef?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}) {
  // Subscribed: who invited them is read by invitedByLine.
  const t = useMessages('project');
  return (
    <div className="dev-ws-invite" data-ws-invite="">
      <p className="dev-ws-invite-from" data-ws-invite-from="">{invitedByLine(offer)}</p>
      {offer.note ? <p className="dev-ws-invite-note" data-ws-invite-note="">{t('project:communityCard.inviteCard.note', { note: offer.note })}</p> : null}
      <div className="dev-ws-join-anchor">
        <Button
          ref={joinRef}
          type="button"
          layout="full"
          variant="pillAccent"
          disabledStyle="dim"
          size="pillLg"
          ink="solid"
          data-ws-invite-join=""
          disabled={busy}
          onClick={onJoin}
        >
          {unnamed ? t('project:communityCard.inviteCard.joinUnnamed') : t('project:communityCard.inviteCard.join', { project: name })}
        </Button>
        {children}
      </div>
    </div>
  );
}

/**
 * Whether the project's app is there to open: no first version on the way,
 * or that first version is live. The hero's Open app is drawn then, and the
 * First version card is not (./hub-cards.tsx FirstVersionCard). Pure.
 */
export function hubAppLive(data: Pick<CommunityPayload, 'first_version'> | null | undefined): boolean {
  const fv = data ? data.first_version : null;
  return !fv || fv.line === 'live';
}

/**
 * Share, from the banner's ⋯: the project's clean address, `/app/<slug>`,
 * which opens its page for somebody signed out and the app for a member (the
 * signed-out page's own Share, ../../auth/landing.tsx). The system's share
 * sheet where there is one, else the link copied.
 */
export async function shareProject(slug: string, name: string): Promise<void> {
  const url = `${location.origin}/app/${encodeURIComponent(slug)}`;
  const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
  if (typeof nav.share === 'function') {
    try { await nav.share({ title: name, url }); } catch { /* dismissed */ }
    return;
  }
  const ui = (window as unknown as { PlatformUI?: { toast?: (text: string) => void } }).PlatformUI;
  try {
    await navigator.clipboard.writeText(url);
    ui?.toast?.(translate('project:communityCard.share.copied'));
  } catch {
    ui?.toast?.(url);
  }
}

/**
 * What the banner hands its ⋯ to lead with (../actions-row.tsx DevPlusMenu):
 * the acts that were buttons in the old hero's row. Each is null where it is
 * not offered.
 */
export interface HubMenuActs {
  /** Invite people: a member's, where Invite is not the banner's own main button. */
  invite: (() => void) | null;
  /** Share the project's page: a public project's, never Homeroom's own. */
  share: (() => void) | null;
  /** Join: a template's, for somebody not in it, where Use as template is the main button. */
  join: (() => void) | null;
  /** Add an app to the community: a member's, while it has one app (its shelf has the tile from then on). */
  addApp: (() => void) | null;
}
const NO_ACTS: HubMenuActs = { invite: null, share: null, join: null, addApp: null };

export function CommunityCard({ slug, name, communityName = null, iconUrl = null, iconEmoji = null, menu, canOpenApp = false, onJoinedByInvite, platform = false }: {
  slug: string;
  /** Homeroom's own community: it has no app, so its banner has no picture and Invite is its main button. */
  platform?: boolean;
  /** The app's identity as the page already knows it (improveStore), so the
      hero draws the same tile and name as the header's chip. */
  name?: string;
  /** What the community set itself as its name, over its first app's (../../../lib/app-face.ts). */
  communityName?: string | null;
  iconUrl?: string | null;
  iconEmoji?: string | null;
  /** The ⋯ and its menu (../actions-row.tsx DevPlusMenu), last in the
      banner's row. The page renders it so its props stay the page's; as a
      function it is handed what the banner wants the menu to lead with
      (HubMenuActs: Invite people, Share). */
  menu?: ReactNode | ((acts: HubMenuActs) => ReactNode);
  /** Whether "Open app" leads the actions (#3367): every project but the
      platform's own, which is the page you are on. */
  canOpenApp?: boolean;
  /** Where Join through the invite link this page was opened from lands
      (./invite-offer.ts): the page's own choice, Needs you or the hub. */
  onJoinedByInvite?: () => void;
}) {
  const t = useMessages('project');
  const data = useCommunity(slug);
  // The invite link this page was opened from, if it was (#3700).
  const offer = useInviteOffer(slug);
  const [busy, setBusy] = useState(false);
  // The open Join question, if one is: its answer goes back to whoever asked
  // (lib/join-required.ts's offerJoin), which does the joining, unless the
  // answer is 'joined': the invite link has done it already.
  const [asking, setAsking] = useState<null | { answer: (ok: boolean | 'joined') => void }>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const joinRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const load = () => reloadCommunity(slug);
  const menuFor = (acts: HubMenuActs): ReactNode => (typeof menu === 'function' ? menu(acts) : menu);

  // THE ANCHOR. While this card shows a Join button, the question for this
  // app is asked here. `visible` is what stops a card on a screen that is
  // mounted but hidden from swallowing a question asked in Messages. On the
  // way out, a question still open is answered No, so nothing waits forever.
  const canJoin = !!data && !data.is_member;
  useEffect(() => {
    if (!canJoin) return undefined;
    let open: ((ok: boolean | 'joined') => void) | null = null;
    const off = registerJoinAnchor(slug, {
      visible: () => !!joinRef.current && joinRef.current.getClientRects().length > 0,
      ask: () => new Promise<boolean | 'joined'>((resolve) => {
        open = resolve;
        setAsking({
          answer: (ok) => {
            open = null;
            setAsking(null);
            resolve(ok);
          },
        });
        cardRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }),
    });
    return () => {
      off();
      if (open) open(false);
    };
  }, [slug, canJoin]);

  // Closing it: Escape, or a press anywhere outside the popup. A listener
  // rather than a scrim: the question hangs under its button, inside the
  // banner, and the page behind it stays as it is.
  useEffect(() => {
    if (!asking) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') asking.answer(false); };
    const onDown = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (popRef.current?.contains(t) || joinRef.current?.contains(t))) return;
      asking.answer(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [asking]);

  // BEFORE THE READ: the actions that depend on nothing the read says (Open
  // app and the ⋯), so a read that fails cannot take the project's settings
  // off the page. The banner comes with the read.
  const openTheApp = () => { (window as any).App?.openAppTab?.(slug, 'app'); };
  if (!data) {
    return (canOpenApp || menu) ? (
      <section className="dev-ws-hero" data-ws-community-pending="">
        <div className="dev-ws-hero-row">
          <div className="dev-ws-hero-actions">
            {canOpenApp ? (
              <Button
                type="button"
                // ONE LOOK (25 Nov 2026): the page's one main action, the sun sticker.
                variant="sun"
                size="none"
                ink="none"
                className="dev-ws-open-app"
                data-ws-community-open-app=""
                onClick={openTheApp}
              >
                <PlayIcon className="w-3 h-3" aria-hidden="true" />
                {t('project:communityCard.openApp')}
              </Button>
            ) : null}
            {menuFor(NO_ACTS)}
          </div>
        </div>
      </section>
    ) : null;
  }

  // The button asks the same question every other refusal asks, through the
  // same function, which finds this card as its anchor.
  const join = async () => {
    if (busy) return;
    if (asking) { asking.answer(false); return; }
    setBusy(true);
    try {
      await offerJoin({ code: 'join_required', app: { slug, name: communityName || name || data.name || slug } });
    } finally {
      setBusy(false);
      void load();
    }
  };

  // JOIN THROUGH THE LINK this page was opened from (./invite-offer.ts),
  // which spends a use of it and tells its maker, as the confirm's Join did.
  // From the button it lands where the page says (`onJoinedByInvite`); as
  // the answer to a question a refusal asked under it, it lands nowhere, so
  // the press that met the refusal is simply sent again (offerJoin).
  const joinThroughLink = async (land: boolean): Promise<boolean> => {
    if (!offer || busy) return false;
    setBusy(true);
    let outcome: InviteJoin['outcome'] = 'failed';
    try {
      ({ outcome } = await joinByInvite(offer));
    } finally {
      setBusy(false);
      void load();
    }
    if (outcome === 'joined' && land) onJoinedByInvite?.();
    return outcome === 'joined' || outcome === 'welcomed';
  };
  const answerThroughLink = (answer: (ok: boolean | 'joined') => void) => {
    void joinThroughLink(false).then((ok) => answer(ok ? 'joined' : false));
  };

  // Invite is a MEMBER's (#3362): an invite link can be made by anyone in
  // the community (services/community-invites.js), and the pane says so when
  // the viewer cannot make one yet. Collaborators and approvals stay behind
  // the ⋯'s own gate.
  const appName = name || data.name || slug;
  const displayName = communityName || appName;
  const solo = data.audience === 'solo';
  // OPENED FROM AN INVITE LINK and not in it yet (#3700): who invited them
  // and one prominent Join lead the hero, and that Join is the only one on
  // it. `?shot=invite-join` draws the same for whoever is looking, so the
  // hero is drawn as for an outsider then (`member`).
  const invited = !!offer && (!!offer.preview || !data.is_member);
  const member = data.is_member && !offer?.preview;
  // The question a refusal asks, under whichever Join is showing.
  const popup = asking ? (
    <div
      ref={popRef}
      className="dev-ws-join-pop"
      role="dialog"
      aria-label={t('project:communityCard.join.question', { project: displayName })}
      data-ws-join-pop=""
    >
      <p className="dev-ws-ask-q">{t('project:communityCard.join.question', { project: displayName })}</p>
      <p className="dev-ws-vote-sub">{t('project:communityCard.join.explain')}</p>
      <div className="dev-ws-answer-row">
        <button
          type="button"
          className="dev-ws-answer-btn dev-ws-answer-join"
          data-ws-join-answer="join"
          autoFocus
          // Busy is the row's Join waiting on this very answer; only the
          // link's join, once pressed, is something to wait out here.
          disabled={invited && busy}
          onClick={() => { if (invited) answerThroughLink(asking.answer); else asking.answer(true); }}
        >
          {t('project:communityCard.join.answer')}
        </button>
      </div>
      <button type="button" className="dev-ws-vote-later" data-ws-join-answer="later" onClick={() => asking.answer(false)}>
        {t('project:communityCard.join.notNow')}
      </button>
    </div>
  ) : null;
  // WHO INVITED THEM (asked 23 Nov 2026). The banner leads the way every
  // hub's does, with what it is and who is here; under those words one line
  // says who invited them, with their note, and "Join <name>" is the row's
  // main button. The invite preview keeps its own card (InviteCard): there
  // it is the whole page.
  const inviteLine = invited && offer ? (
    <div className="dev-ws-invite-line" data-ws-invite="">
      <p className="dev-ws-invite-from" data-ws-invite-from="">{invitedByLine(offer)}</p>
      {offer.note ? <p className="dev-ws-invite-note" data-ws-invite-note="">{t('project:communityCard.inviteCard.note', { note: offer.note })}</p> : null}
    </div>
  ) : null;
  // ONE HUB FROM THE FIRST DAY (15 Oct 2026), AND ONE BANNER FOR EVERYBODY
  // (Round 2, 15 Dec 2026). Every hub leads the same way: the project's
  // picture, the tile and the name over who it is for, the description, who
  // is around when anybody else is, then what you can do. Somebody still
  // deciding had the project card and a member a hero of their own, a white
  // card with Open app, Open editor and Invite in a row; joining swapped one
  // for the other. Now it is one banner (../../guest/project-card.tsx), the
  // signed-out page's too, and what differs is the row:
  //
  //   not in it      Join (the main button), Open app, the ⋯
  //   a template,    Use as template, Try it, the ⋯ with Join in it: the
  //   not in it      same buttons its signed-out page has
  //                  (../../guest/guest-project.tsx), and the same tag
  //   invited        Join <name>, Open app, the ⋯
  //   a member       Open <name>, the ⋯; "You're a member" leads the words
  //   with no app    Invite is the member's main button (Homeroom's own
  //                  community; a first version still being built)
  //
  // Invite and Share are the ⋯'s first rows (HubMenuActs). The live editor
  // is New chat's Live preview, in the Workshop (16 Dec 2026).
  //
  // WHO IS AROUND is for a project with other people in it: never one that
  // is just yours, and not one nobody else has joined yet.
  const others = !solo && (Number(data.member_count) || 0) > 1;
  // While its first version is on the way there is no app to open yet: the
  // First version card says where its build stands (phone review #53).
  const appLive = hubAppLive(data);
  const offersApp = !!canOpenApp && appLive;
  // A TEMPLATE, to somebody who is not in it and may make a project: its
  // page is for making your own. An invite link still leads with its Join.
  // FROM ITS SECOND APP the banner carries the shelf (../../shelf/hub-shelf.tsx):
  // every app is a card there, so no one app is the banner's picture or its
  // main button. An added app's own page says whose it is instead.
  const partOf = homeOfAdded(data.shelf, slug);
  const useAsTemplate = !invited && !data.is_member && offersApp && isTemplateBlock(data.template) && canMakeHere();
  // JOIN, the row's main button for somebody not in it. Through the invite
  // link this page was opened from, or the question every refusal asks; its
  // popup hangs under it either way.
  const joinButton = invited && offer ? (
    <span className="dev-ws-join-anchor">
      <Button
        ref={joinRef}
        type="button"
        variant="unstyled"
        size="none"
        ink="none"
        className={CARD_MAIN_BTN}
        data-ws-invite-join=""
        disabled={busy}
        onClick={() => {
          if (asking) { answerThroughLink(asking.answer); return; }
          void joinThroughLink(true);
        }}
      >
        <span className="truncate">{t('project:communityCard.inviteCard.join', { project: displayName })}</span>
      </Button>
      {popup}
    </span>
  ) : useAsTemplate ? (
    <Button
      type="button"
      variant="unstyled"
      size="none"
      ink="none"
      className={CARD_MAIN_BTN}
      data-ws-template-use=""
      onClick={() => { startFromTemplate({ slug, name: appName }); }}
    >
      <span className="truncate">{t('project:communityCard.useAsTemplate')}</span>
    </Button>
  ) : !data.is_member ? (
    <span className="dev-ws-join-anchor">
      <Button
        ref={joinRef}
        type="button"
        variant="unstyled"
        size="none"
        ink="none"
        className={CARD_MAIN_BTN}
        data-ws-community-join=""
        aria-haspopup="dialog"
        aria-expanded={!!asking}
        disabled={busy && !asking}
        onClick={() => { void join(); }}
      >
        <PlusIcon className="h-4 w-4" strokeWidth="2.4" aria-hidden="true" />
        {t('project:communityCard.join.button')}
      </Button>
      {popup}
    </span>
  ) : null;
  // OPEN: the main button for a member ("Open <name>"), the white second
  // beside Join for anybody else ("Open app").
  const onShelf = hasShelf(data.shelf) && !partOf && !useAsTemplate;
  const appButton = offersApp && !onShelf ? (
    <Button
      type="button"
      variant="unstyled"
      size="none"
      ink="none"
      className={cn(joinButton ? CARD_SECOND_BTN : CARD_MAIN_BTN, 'dev-ws-open-app')}
      data-ws-community-open-app=""
      onClick={openTheApp}
    >
      <span className="truncate">
        {useAsTemplate ? t('project:communityCard.tryIt')
          : joinButton ? t('project:communityCard.openApp') : t('project:communityCard.openNamed', { project: appName })}
      </span>
    </Button>
  ) : null;
  // INVITE is a MEMBER's (#3362): an invite link can be made by anyone in
  // the community (services/community-invites.js). With an app to open it
  // is a row of the ⋯; with none, it is the banner's main button.
  const inviteButton = member && (!offersApp || onShelf) ? (
    <Button
      type="button"
      variant="unstyled"
      size="none"
      ink="none"
      className={CARD_MAIN_BTN}
      data-ws-community-invite=""
      title={t('project:communityCard.invite.title')}
      onClick={openInviteLinks}
    >
      <UserPlusIcon className="h-[18px] w-[18px]" aria-hidden="true" />
      {t('project:communityCard.invite.button')}
    </Button>
  ) : null;
  // WHAT THE ⋯ LEADS WITH.
  const acts: HubMenuActs = {
    invite: member && offersApp && !onShelf ? openInviteLinks : null,
    share: !platform && data.audience === 'open' ? () => { void shareProject(slug, displayName); } : null,
    join: useAsTemplate ? () => { void join(); } : null,
    addApp: data.shelf?.canAdd && !partOf && !hasShelf(data.shelf) ? () => openAddApp(slug) : null,
  };
  // THE PICTURE: the project's preview loop, its featured illustration or
  // its icon on its colour, pressed to open the app. None where there is no
  // app to show.
  const cardApp: GuestApp = { slug, name: displayName, icon_url: iconUrl, icon_emoji: iconEmoji };
  const picture = offersApp && !onShelf
    ? (
      <ProjectPreview
        app={cardApp}
        cover={data.cover}
        onOpen={openTheApp}
        openLabel={useAsTemplate ? t('project:communityCard.openDemo') : undefined}
        tag={useAsTemplate ? <TemplateTag className="" /> : null}
      />
    )
    : null;

  return (
    <BannerFrame
      place="hub"
      cardRef={cardRef}
      picture={picture}
      shelf={<HubShelf slug={slug} shelf={data.shelf} />}
      color="var(--community-tint, #2a2e34)"
      // THE HUB'S HEAD keeps the hero's names: the page's grid, the ⋯'s
      // wiring and the declared checks look them up.
      className="dev-ws-hero dev-ws-hero-summary"
      data-ws-community=""
      data-audience={data.audience}
    >
      {/* A LINE ABOUT THE VIEWER, for a member of a community with other
          people in it or open to them. A project that is just yours says
          "Just you so far" under its name instead. */}
      {partOf ? <PartOf home={partOf} /> : member && !solo ? (
        <span className="apb-chip" data-ws-member-chip="">
          <CheckIcon strokeWidth="2.4" aria-hidden="true" />
          {t('project:communityCard.member')}
        </span>
      ) : null}
      {/* WHAT IT IS AND WHO IT IS FOR: the tile and the name, the page's one
          large heading, over "Public community · 266 members", or "Just you
          so far" to the one person in a project that is just theirs. */}
      <HeroIdentity slug={slug} name={displayName} iconUrl={iconUrl} iconEmoji={iconEmoji} data={data} member={member} />
      {data.description ? (
        <p className="dev-ws-hero-desc" data-ws-community-description="">{data.description}</p>
      ) : null}
      {/* WHO IS AROUND: this week's faces and how many. Only with other
          people in it: a project that is just yours, or one nobody else has
          joined, has nobody else to name. */}
      {others ? <HeroActive activity={data.activity} /> : null}
      {inviteLine}
      {/* WHAT YOU CAN DO HERE, one row: the main button growing to fill it,
          a white second where there is one ("Open app" beside Join; "Make
          it public" on a project that is just yours, WipHeroPublic), and the
          ⋯ LAST. Leave, and making it private, are rows of the ⋯ (#4045). */}
      <div className="dev-ws-hero-row">
        <div className="dev-ws-hero-actions">
          {joinButton}
          {appButton}
          {inviteButton}
          <WipHeroPublic slug={slug} name={displayName} data={data} />
          {menuFor(acts)}
        </div>
      </div>
      {data.audience_change ? (
        <a
          className="dev-ws-hero-line dev-ws-hero-pending"
          href={changeHref(slug, data.audience_change.session_id, data.audience_change.pr_number)}
          data-ws-community-audience-pending={String(data.audience_change.session_id)}
        >
          {audienceChangeLine(data.audience_change.title)}
          <ChevronRightIcon className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      ) : null}
    </BannerFrame>
  );
}

/**
 * The ✕ that closes a card on the hub for good (./hub-dismissed.ts): "What
 * do you want to change?"'s (./workshop.tsx StartHereBanner). At the end of the card's head, quiet until pressed.
 */
export function HubCardClose({ onClose, card }: { onClose: () => void; card: string }) {
  const t = useMessages('project');
  return (
    <button
      type="button"
      className="dev-ws-card-close un-touch-target"
      data-ws-card-close={card}
      aria-label={t('project:hub.card.close')}
      title={t('project:hub.card.close')}
      onClick={onClose}
    >
      <XIcon aria-hidden="true" />
    </button>
  );
}


/**
 * The approvers' names on an invited-approvers project, for the drawing
 * below: GET /api/apps/:slug/approvers, read once per page load and shared.
 * Null until it answers, and for a viewer it refuses (it is collaborator-
 * read), who then sees the faces of the project's members instead.
 */
const approverNames = new Map<string, string[] | null>();
const approverReads = new Map<string, Promise<void>>();
function useApprovers(slug: string, wanted: boolean): string[] | null {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!wanted || !slug || approverNames.has(slug)) return;
    let read = approverReads.get(slug);
    if (!read) {
      read = fetch(`/api/apps/${encodeURIComponent(slug)}/approvers`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { approvers?: Array<{ username?: string; status?: string }> } | null) => {
          const list = body && Array.isArray(body.approvers)
            ? body.approvers.filter((a) => a && a.status === 'member' && a.username).map((a) => String(a.username))
            : null;
          approverNames.set(slug, list);
        })
        .catch(() => { approverNames.set(slug, null); });
      approverReads.set(slug, read);
    }
    let live = true;
    void read.then(() => { if (live) bump(); });
    return () => { live = false; };
  }, [slug, wanted]);
  return approverNames.get(slug) || null;
}

/**
 * "evan or snait", "evan, snait or maya", "evan and snait"; past three, the
 * first three and "+N". At most three names are ever written out, so each
 * shape is a whole message with the names as its parameters.
 */
function nameList(names: string[], joiner: 'or' | 'and'): string {
  if (!names.length) return '';
  const [first, second, third] = names;
  if (names.length > 3) {
    return translate('project:communityCard.step.names.more', { first, second, third, count: names.length - 3 });
  }
  if (names.length === 1) return first;
  if (names.length === 2) {
    return translate(joiner === 'or' ? 'project:communityCard.step.names.eitherOfTwo' : 'project:communityCard.step.names.bothOfTwo', { first, second });
  }
  return translate(joiner === 'or' ? 'project:communityCard.step.names.anyOfThree' : 'project:communityCard.step.names.allOfThree', { first, second, third });
}

/** How many faces the middle step shows before "+N" says the rest. */
export const RULE_FACES = 3;

/**
 * The middle step in words: who has to say yes, the names under it, and the
 * wait rule's line where there is one. Pure, for the tests; the three
 * regimes are approvalLine's.
 */
export function approvalStep(
  approval: CommunityPayload['approval'],
  viewer: Pick<CommunityPayload, 'audience' | 'is_member'> | null | undefined,
  approvers: string[] | null,
): { who: string; names: string; wait: string; solo: boolean } {
  const required = Math.max(1, Number(approval.required) || 1);
  const electorate = Math.max(1, Number(approval.electorate) || 1);
  if (viewer?.audience === 'solo' && viewer.is_member
    && Number(approval.electorate) === 1 && Number(approval.required) === 1) {
    return {
      who: translate('project:communityCard.step.you'),
      names: translate('project:communityCard.step.justYou'),
      wait: '',
      solo: true,
    };
  }
  const fixed = approval.approvals_required != null;
  const quiet = !fixed && required > 1;
  if (approval.policy === 'invited') {
    // The order is the sentence's: one approver says it whatever was asked for.
    const who = required < electorate
      ? translate('project:communityCard.step.approvers.some', { count: required, total: electorate })
      : electorate === 1 ? translate('project:communityCard.step.approvers.only')
        : electorate === 2 && required === 2 ? translate('project:communityCard.step.approvers.both')
          : required === electorate ? translate('project:communityCard.step.approvers.all', { count: electorate })
            : translate('project:communityCard.step.approvers.short', { count: electorate, required });
    return {
      who,
      names: approvers ? nameList(approvers, required === 1 ? 'or' : 'and') : '',
      wait: quiet ? translate('project:communityCard.step.approvers.wait') : '',
      solo: false,
    };
  }
  if (fixed) {
    return { who: translate('project:communityCard.step.fixed', { count: required }), names: '', wait: '', solo: false };
  }
  const who = required < electorate
    ? translate('project:communityCard.step.members.some', { count: required, total: electorate })
    // Counted by how many there are: that is the number English words differently.
    : required > electorate ? translate('project:communityCard.step.members.short', { count: electorate, required })
      : electorate === 1 ? translate('project:communityCard.step.members.only')
        : electorate === 2 ? translate('project:communityCard.step.members.both')
          : translate('project:communityCard.step.members.all', { count: electorate });
  return {
    who,
    names: '',
    wait: quiet ? translate('project:communityCard.step.members.wait') : '',
    solo: false,
  };
}

/** One regime's sentence on the Workshop's Overview, in its two wordings. */
type LineIds = { long: string; short: string };

/**
 * The approval rule as the Overview card's last line says it, wide and
 * narrow: "A change goes live when its checks pass and …" on a wide card,
 * "Goes live when …" on a phone. A table of ids, read when the line renders.
 */
const RULE_LINE: Record<string, LineIds> = {
  you: { long: 'project:communityCard.line.you', short: 'project:communityCard.lineShort.you' },
  anyOf: { long: 'project:communityCard.line.anyOf', short: 'project:communityCard.lineShort.anyOf' },
  allOf: { long: 'project:communityCard.line.allOf', short: 'project:communityCard.lineShort.allOf' },
  approversSome: { long: 'project:communityCard.line.approvers.some', short: 'project:communityCard.lineShort.approvers.some' },
  approversOnly: { long: 'project:communityCard.line.approvers.only', short: 'project:communityCard.lineShort.approvers.only' },
  approversBoth: { long: 'project:communityCard.line.approvers.both', short: 'project:communityCard.lineShort.approvers.both' },
  approversAll: { long: 'project:communityCard.line.approvers.all', short: 'project:communityCard.lineShort.approvers.all' },
  approversShort: { long: 'project:communityCard.line.approvers.short', short: 'project:communityCard.lineShort.approvers.short' },
  fixed: { long: 'project:communityCard.line.fixed', short: 'project:communityCard.lineShort.fixed' },
  membersSome: { long: 'project:communityCard.line.members.some', short: 'project:communityCard.lineShort.members.some' },
  membersShort: { long: 'project:communityCard.line.members.short', short: 'project:communityCard.lineShort.members.short' },
  membersOnly: { long: 'project:communityCard.line.members.only', short: 'project:communityCard.lineShort.members.only' },
  membersBoth: { long: 'project:communityCard.line.members.both', short: 'project:communityCard.lineShort.members.both' },
  membersAll: { long: 'project:communityCard.line.members.all', short: 'project:communityCard.lineShort.members.all' },
  // #4666: the presets, said from the reader's side. You or the group reads
  // "you say yes" to its creator and names the creator, face first, to
  // everyone else; its group half is the members' count, as above.
  youSome: { long: 'project:communityCard.line.youOrGroup.you.some', short: 'project:communityCard.lineShort.youOrGroup.you.some' },
  youShort: { long: 'project:communityCard.line.youOrGroup.you.short', short: 'project:communityCard.lineShort.youOrGroup.you.short' },
  youOnly: { long: 'project:communityCard.line.youOrGroup.you.only', short: 'project:communityCard.lineShort.youOrGroup.you.only' },
  youBoth: { long: 'project:communityCard.line.youOrGroup.you.both', short: 'project:communityCard.lineShort.youOrGroup.you.both' },
  youAll: { long: 'project:communityCard.line.youOrGroup.you.all', short: 'project:communityCard.lineShort.youOrGroup.you.all' },
  creatorSome: { long: 'project:communityCard.line.youOrGroup.creator.some', short: 'project:communityCard.lineShort.youOrGroup.creator.some' },
  creatorShort: { long: 'project:communityCard.line.youOrGroup.creator.short', short: 'project:communityCard.lineShort.youOrGroup.creator.short' },
  creatorOnly: { long: 'project:communityCard.line.youOrGroup.creator.only', short: 'project:communityCard.lineShort.youOrGroup.creator.only' },
  creatorBoth: { long: 'project:communityCard.line.youOrGroup.creator.both', short: 'project:communityCard.lineShort.youOrGroup.creator.both' },
  creatorAll: { long: 'project:communityCard.line.youOrGroup.creator.all', short: 'project:communityCard.lineShort.youOrGroup.creator.all' },
  twoYeses: { long: 'project:communityCard.line.twoYeses', short: 'project:communityCard.lineShort.twoYeses' },
  openFloor: { long: 'project:communityCard.line.openFloor', short: 'project:communityCard.lineShort.openFloor' },
  own: { long: 'project:communityCard.line.own', short: 'project:communityCard.lineShort.own' },
};

/**
 * #4666: the line for a project on a preset or rules of its own, or null for
 * one on the old two settings (and for Group vote, whose words are the
 * members' own). Pure, for the tests.
 */
export function presetSentence(
  approval: CommunityPayload['approval'],
  viewer: Pick<CommunityPayload, 'audience' | 'is_member' | 'is_creator'> | null | undefined,
): RuleSentence | null {
  if (!approval || approval.mode !== 'rules') return null;
  const preset = approval.preset || null;
  if (preset === 'group_vote') return null;
  const say = (ids: LineIds, values: Record<string, string | number> = {}, names: string[] | null = null): RuleSentence => (
    { ...ids, values, names }
  );
  const solo = viewer?.audience === 'solo' && viewer.is_member;
  if (!preset) return say(RULE_LINE.own);
  if (preset === 'two_yeses') return solo ? say(RULE_LINE.you) : say(RULE_LINE.twoYeses);
  if (preset === 'open_floor') return solo ? say(RULE_LINE.you) : say(RULE_LINE.openFloor);
  // You or the group.
  if (solo) return say(RULE_LINE.you);
  const required = Math.max(1, Number(approval.required) || 1);
  const electorate = Math.max(1, Number(approval.electorate) || 1);
  const creator = approval.creator?.username || null;
  const mine = !!viewer?.is_creator || !creator;
  const pick = (you: LineIds, them: LineIds) => (mine ? you : them);
  const names = mine ? null : [creator as string];
  const values = (extra: Record<string, string | number> = {}) => (mine ? extra : { ...extra, creator: creator as string });
  if (required < electorate) return say(pick(RULE_LINE.youSome, RULE_LINE.creatorSome), values({ count: required, total: electorate }), names);
  // Counted by how many there are: that is the number English words differently.
  if (required > electorate) return say(pick(RULE_LINE.youShort, RULE_LINE.creatorShort), values({ count: electorate, required }), names);
  if (electorate === 1) return say(pick(RULE_LINE.youOnly, RULE_LINE.creatorOnly), values(), names);
  if (electorate === 2) return say(pick(RULE_LINE.youBoth, RULE_LINE.creatorBoth), values(), names);
  return say(pick(RULE_LINE.youAll, RULE_LINE.creatorAll), values({ count: electorate }), names);
}

/** Whether the rule has the quiet path a wait clause describes (approvalStep's `wait`). */
export function ruleHasWait(approval: CommunityPayload['approval'] | null | undefined): boolean {
  if (!approval) return false;
  if (approval.mode !== 'rules') return true;
  return approval.preset === 'group_vote' || approval.preset === 'you_or_the_group';
}

export interface RuleSentence extends LineIds {
  values: Record<string, string | number>;
  /** The approvers the sentence names, whose faces lead their names. */
  names: string[] | null;
}

/**
 * Which sentence the Overview's rule line is, and what goes in it. Pure, for
 * the tests; the branches are approvalStep's, so the line and the three
 * steps it replaced cannot disagree about a regime. An invited-approvers
 * project NAMES its approvers ("evan or snait says yes") when the names
 * are in hand, there are at most RULE_FACES of them, they are the whole
 * electorate, and either one of them or all of them is what it takes; any
 * other count is said as a count.
 */
export function ruleSentence(
  approval: CommunityPayload['approval'],
  viewer: Pick<CommunityPayload, 'audience' | 'is_member'> & { is_creator?: boolean } | null | undefined,
  approvers: string[] | null,
): RuleSentence {
  const preset = presetSentence(approval, viewer ? { ...viewer, is_creator: !!viewer.is_creator } : viewer);
  if (preset) return preset;
  const required = Math.max(1, Number(approval.required) || 1);
  const electorate = Math.max(1, Number(approval.electorate) || 1);
  const say = (ids: LineIds, values: Record<string, string | number> = {}, names: string[] | null = null): RuleSentence => (
    { ...ids, values, names }
  );
  if (viewer?.audience === 'solo' && viewer.is_member
    && Number(approval.electorate) === 1 && Number(approval.required) === 1) {
    return say(RULE_LINE.you);
  }
  if (approval.policy === 'invited') {
    const named = !!approvers && approvers.length > 0 && approvers.length <= RULE_FACES && approvers.length === electorate;
    if (named && required === 1) return say(RULE_LINE.anyOf, { names: nameList(approvers!, 'or') }, approvers);
    if (named && required === electorate) return say(RULE_LINE.allOf, { names: nameList(approvers!, 'and') }, approvers);
    if (required < electorate) return say(RULE_LINE.approversSome, { count: required, total: electorate });
    if (electorate === 1) return say(RULE_LINE.approversOnly);
    if (electorate === 2 && required === 2) return say(RULE_LINE.approversBoth);
    if (required === electorate) return say(RULE_LINE.approversAll, { count: electorate });
    return say(RULE_LINE.approversShort, { count: electorate, required });
  }
  if (approval.approvals_required != null) return say(RULE_LINE.fixed, { count: required });
  if (required < electorate) return say(RULE_LINE.membersSome, { count: required, total: electorate });
  // Counted by how many there are: that is the number English words differently.
  if (required > electorate) return say(RULE_LINE.membersShort, { count: electorate, required });
  if (electorate === 1) return say(RULE_LINE.membersOnly);
  if (electorate === 2) return say(RULE_LINE.membersBoth);
  return say(RULE_LINE.membersAll, { count: electorate });
}

/**
 * The rule's sentence in both its wordings, the wide card's and the narrow
 * card's (app.css shows one): the named approvers' faces, then their names
 * in bold, where the sentence names them.
 */
/**
 * The approvers' names in bold, their faces before them, and the faces held
 * on the line of the first name (phone review #64): drawn apart, a narrow
 * card broke the line between them, "…checks pass and (E)(S)" over "evan or
 * snait says yes". The first name is a username, one word, so the faces and
 * it are one unbreakable run and the rest of the list wraps as words do.
 */
function NamesWithFaces({ names, children }: { names: string[] | null; children?: ReactNode }) {
  const faces = names && names.length ? (
    <span className="dev-ws-ov-faces" aria-hidden="true">
      {names.map((name) => <PersonAvatar key={name} name={name || '?'} size={null} className="dev-ws-ov-face" />)}
    </span>
  ) : null;
  const text = typeof children === 'string' ? children
    : Array.isArray(children) && children.every((c) => typeof c === 'string') ? children.join('') : null;
  const first = names && names.length ? names[0] : '';
  if (faces && text !== null && first && text.startsWith(first)) {
    return <b className="dev-ws-ov-names"><span className="dev-ws-ov-glued">{faces}{first}</span>{text.slice(first.length)}</b>;
  }
  return <b className="dev-ws-ov-names">{faces}{children}</b>;
}

export function RuleWords({ line }: { line: RuleSentence }) {
  useMessages('project');
  // <0></0> is where the faces were drawn; they ride with the names now.
  const parts = [<span />, <NamesWithFaces names={line.names} />];
  return (
    <>
      <span className="dev-ws-ov-wide"><RichMessage id={line.long} values={line.values} components={parts} /></span>
      <span className="dev-ws-ov-narrow"><RichMessage id={line.short} values={line.values} components={parts} /></span>
    </>
  );
}

/**
 * HOW A CHANGE GETS IN, as the last line of the Workshop's Overview card
 * (After-Workshop-B, Oct 2026): "A change goes live when its checks pass
 * and [faces] evan or snait says yes", and "Goes live when …" where the
 * card is narrow (app.css `.dev-ws-ov-wide` / `.dev-ws-ov-narrow`, a
 * container query on the card). It folds the three-step Approval rules card
 * (#4457) into the sentence those steps spelled out, read from the server
 * (GET /api/apps/:slug/community, `approval`). The wait rule, where there
 * is one, follows it in a muted clause (approvalStep's `wait`), and the
 * whole rule in one sentence is its tooltip (approvalLine).
 *
 * WHO CAN CHANGE THE RULE reaches in from here (#4527): "Rules", for
 * exactly whom the card's data says can manage (`can_manage`), opens the
 * Members & approvals dialog on its Proposal approvals section, where the
 * change is proposed and voted on. Everyone else gets the line alone.
 */
export function ApprovalLine({ slug }: { slug: string }) {
  const t = useMessages('project');
  const data = useCommunity(slug);
  const invited = !!(data && data.approval && data.approval.policy === 'invited');
  // The record carries the names (polish board #13), so the line is drawn
  // once, as it stays: a reader the roster is closed to gets null there and
  // the count. Only an older server's record, without the field, asks.
  const given = data && data.approval ? data.approval.approvers : undefined;
  const asked = useApprovers(slug, invited && given === undefined);
  const approvers = given !== undefined ? given : asked;
  if (!data || !data.approval) return null;
  const { wait } = ruleHasWait(data.approval) ? approvalStep(data.approval, data, approvers) : { wait: '' };
  return (
    <p className="dev-ws-ov-rule" data-ws-approval-rules="" title={approvalLine(data.approval, data)}>
      <ShieldCheckIcon className="dev-ws-ov-rule-icon" aria-hidden="true" />
      <span className="dev-ws-ov-rule-text" data-ws-community-rule="">
        <RuleWords line={ruleSentence(data.approval, data, approvers)} />
        {wait ? <span className="dev-ws-ov-rule-wait">{wait}</span> : null}
      </span>
      {data.can_manage ? (
        <button
          type="button"
          className="dev-ws-hub-open dev-ws-ov-rule-edit un-touch-target"
          data-ws-rules-edit=""
          aria-label={t('project:communityCard.rule.editName')}
          onClick={() => window.UsernodeReact?.dialogs?.whoDecides?.open({ slug })}
        >
          {t('project:communityCard.rule.rules')}
        </button>
      ) : null}
    </p>
  );
}
