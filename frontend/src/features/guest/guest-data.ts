/**
 * The data behind the guest Discover and the guest project page: what a
 * visitor with no account reads (./guest-discover.tsx, ./guest-project.tsx).
 *
 * Both read the public API only. The directory is GET /api/public/apps,
 * which the landing already loads (features/auth/landing.tsx
 * loadLandingApps); a project's page adds GET /api/public/apps/:slug/overview
 * (src/services/public-project.js). Neither carries a person's name.
 *
 * Everything here is pure except the one fetch, so the sorting and filtering
 * Discover does are unit-tested (tests/guest-discover.test.js).
 */

import { isNative, type PublicApp } from '../auth/shared';
import { rankSearch } from '../../lib/search-rank.js';

/** A row of GET /api/public/apps, with the fields the guest pages read. */
export interface GuestApp extends PublicApp {
  slug: string;
  name: string;
  description?: string | null;
  category?: string | null;
  featured?: boolean;
  featured_order?: number | null;
  icon_color?: string | null;
  illustration_url?: string | null;
  illustration_dark_url?: string | null;
  /** The card's animated preview, a short silent loop over the picture (./card-preview.tsx). */
  preview_url?: string | null;
  active_users?: number;
  member_count?: number;
  open_votes?: number;
  /** How many of its changes the group voted in and are live. */
  merged_count?: number;
  /** The title of the last of them, or null (none, or one still called by its placeholder). */
  latest_change?: string | null;
  /** How many of them went live in the last seven days. */
  merged_week?: number;
  created_at?: string | null;
  last_deploy_at?: string | null;
  last_merged_at?: string | null;
  guest_ready?: boolean;
  contributors?: unknown[];
  /** How many times it was played or opened, one per person per day (src/services/app-popularity.js). */
  plays?: number;
  /** How many accounts gave it a heart. */
  hearts?: number;
  /**
   * Who may start a change and vote: anybody who joins ('public'), or only
   * people let in (anything else, as src/services/app-access.js
   * checkAppAccess reads the column).
   */
  collab_visibility?: string | null;
  /**
   * Who says yes to a change, by the rule's name (src/services/
   * public-app-directory.js approvalRuleOf): one of the four presets, or
   * 'custom' for a project with rules of its own. Absent from an older
   * server and from a directory read kept from before it carried one.
   */
  approval_rule?: ApprovalRule | null;
}

/** A project's approval rule, by name (GuestApp.approval_rule). */
export type ApprovalRule = 'you_or_the_group' | 'two_yeses' | 'open_floor' | 'group_vote' | 'custom';

/** One pair of the strip that says how a project works: a title over one line, as message ids. */
export interface HowPoint { title: string; sub: string }

const HOW_RUN: HowPoint = { title: 'auth:guest.project.how.run.title', sub: 'auth:guest.project.how.run.sub' };
/** Who can change it, by who may take part. */
const HOW_CHANGE: Record<'open' | 'invited', HowPoint> = {
  open: { title: 'auth:guest.project.how.change.title', sub: 'auth:guest.project.how.change.sub' },
  invited: { title: 'auth:guest.project.how.changeInvited.title', sub: 'auth:guest.project.how.changeInvited.sub' },
};
/** What makes a change live, by the project's rule. */
const HOW_RULE: Record<ApprovalRule, HowPoint> = {
  you_or_the_group: { title: 'auth:guest.project.how.creatorOrGroup.title', sub: 'auth:guest.project.how.creatorOrGroup.sub' },
  two_yeses: { title: 'auth:guest.project.how.twoYeses.title', sub: 'auth:guest.project.how.twoYeses.sub' },
  open_floor: { title: 'auth:guest.project.how.openFloor.title', sub: 'auth:guest.project.how.openFloor.sub' },
  group_vote: { title: 'auth:guest.project.how.groupVote.title', sub: 'auth:guest.project.how.groupVote.sub' },
  custom: { title: 'auth:guest.project.how.ownRules.title', sub: 'auth:guest.project.how.ownRules.sub' },
};
/** The rule's pair where the project's rule is not known: true of every rule, and says the least. */
const HOW_VOTES: HowPoint = { title: 'auth:guest.project.how.votes.title', sub: 'auth:guest.project.how.votes.sub' };

/**
 * HOW THIS APP WORKS, for this project (./guest-project.tsx): the strip's
 * three pairs, each true of the project it is on. Who runs it is the same
 * everywhere. Who can change it follows who may take part: anybody, or only
 * the people let in. What makes a change live follows the project's rule:
 * its creator's yes or the group's, two yeses, any one yes, the group's
 * vote, or approvers the project named. A rule this page was not told (an
 * older server) reads as the line that is true of every rule.
 */
export function howPoints(app: Pick<GuestApp, 'collab_visibility' | 'approval_rule'>): { run: HowPoint; change: HowPoint; votes: HowPoint } {
  const rule = app.approval_rule;
  return {
    run: HOW_RUN,
    change: app.collab_visibility && app.collab_visibility !== 'public' ? HOW_CHANGE.invited : HOW_CHANGE.open,
    votes: (rule && Object.prototype.hasOwnProperty.call(HOW_RULE, rule) ? HOW_RULE[rule] : null) || HOW_VOTES,
  };
}

export interface GuestVote {
  id: number;
  pr_number: number | null;
  title: string | null;
  summary: string | null;
  yes: number;
  no: number;
  /**
   * Its before and after, where anybody may see them (src/services/
   * shots-public.js): a phone still the shots agent said shows nobody's
   * private things. `before` is null for a new app's first change.
   */
  pictures?: { before: string | null; after: string } | null;
}

export interface GuestMerged {
  id: number;
  title: string | null;
  summary: string | null;
  merged_at: string | null;
  /** Its after picture, where anybody may see it (src/services/shots-public.js); else null. */
  picture?: string | null;
  /**
   * Who said yes to it, in words that name nobody (src/services/
   * public-project.js approvedBy): two or more people ('community'), the
   * creator alone ('creator'), one other person ('member'), or nobody
   * counted (a first version, null). Absent from an older server.
   */
  approved_by?: 'community' | 'creator' | 'member' | null;
}

/** One person on a public project's Top contributors: a username and one count. */
export interface GuestContributor {
  username: string;
  n: number;
}

/** GET /api/public/apps/:slug/top-contributors: this month's and all time's, up to five each, the most first. */
export interface GuestTopContributors {
  month: GuestContributor[];
  all_time: GuestContributor[];
}

/**
 * The fewest people over all time for whom the page lists Top contributors:
 * no list of one. The member hub's own rule (dev-board/workshop/hub-cards.tsx
 * HUB_CONTRIBUTORS_MIN), restated so the signed-out page does not load the
 * hub to read it; tests/guest-discover.test.js holds the two equal.
 */
export const CONTRIBUTORS_MIN = 2;

export interface GuestOverview {
  app: GuestApp & { builders: number };
  /**
   * How many took part this week and how many changes went live in the last
   * thirty days: numbers, never who. Null when they could not be read.
   */
  activity?: { active_week: number; merged_month: number } | null;
  votes: GuestVote[];
  merged: GuestMerged[];
  requests: { total: number; more: boolean; items: { number: number; title: string }[] } | null;
}

/**
 * New accounts start on the waitlist unless an admin switched it off (Admin ›
 * Waitlist, #6633): one made from these pages has no platform access until
 * it is let in (src/services/email-signup.js isWaitlisted). The guest pages
 * say so where somebody is about to make one: the hero's button ("Join the
 * waitlist") and the sheets for taking part on a project's page.
 *
 * This is what they say until the server has answered: the prerendered
 * document and the first paint carry the waitlist's words, so nothing
 * flickers for the usual case and hydration matches. `newAccountsWait` is
 * the one reader: the public options' `waitlist_enabled`, and this until
 * they arrive.
 */
export const NEW_ACCOUNTS_WAIT = true;

/** Whether a new account waits: only the options' `waitlist_enabled: false` says no. */
export function newAccountsWait(options: { waitlist_enabled?: boolean } | null | undefined): boolean {
  if (options && options.waitlist_enabled === false) return false;
  return NEW_ACCOUNTS_WAIT;
}

/** The sorts Discover offers, in the order its control shows them. */
export const SORTS = ['trending', 'new', 'built', 'popular', 'played', 'hearts', 'name'] as const;
export type GuestSort = (typeof SORTS)[number];

/**
 * The kinds of app, in app-manifest.js APP_CATEGORIES order (the same list
 * the kind chips use, features/home/communities-to-join.tsx; tests/
 * guest-discover.test.js pins the two together). Only the kinds some app in
 * the directory has get a chip (presentCategories).
 */
export const CATEGORIES = [
  'games', 'social', 'tools', 'learning', 'creative', 'money', 'health', 'food', 'other',
] as const;

/** A to Z reads names as words, so case and accents do not move a name along. */
const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base' });

/** How many people built it: the directory's contributors, counted. */
export function buildersOf(app: GuestApp): number {
  return Array.isArray(app.contributors) ? app.contributors.length : 0;
}

/** Newest first by when it was made; an app with no date sorts last. */
function createdAt(app: GuestApp): number {
  const t = app.created_at ? Date.parse(app.created_at) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/**
 * The directory in a sort's order, and only that: `'trending'` is the most
 * people active lately first, whether or not a visitor can try it, and
 * `'popular'` is the most members, `'played'` the most plays or opens and
 * `'hearts'` the most hearts. Putting the tryable first (21 Oct 2026)
 * led the list with test and diagnostic apps nobody uses, above a game 42
 * people play (Evan's review of the live page, 21 Oct 2026); what a visitor
 * can try is Featured's job, and its cards carry Try it wherever they sort.
 * `'name'` is A to Z, ignoring case and accents. Ties keep the directory's own
 * order.
 */
export function sortApps(apps: readonly GuestApp[], sort: GuestSort): GuestApp[] {
  const indexed = apps.map((app, i) => ({ app, i }));
  if (sort === 'name') {
    indexed.sort((a, b) => NAME_ORDER.compare(a.app.name || '', b.app.name || '') || a.i - b.i);
    return indexed.map((x) => x.app);
  }
  const key = (app: GuestApp): number => {
    if (sort === 'new') return createdAt(app);
    if (sort === 'built') return buildersOf(app);
    if (sort === 'popular') return app.member_count || 0;
    if (sort === 'played') return app.plays || 0;
    if (sort === 'hearts') return app.hearts || 0;
    return app.active_users || 0;
  };
  indexed.sort((a, b) => key(b.app) - key(a.app) || a.i - b.i);
  return indexed.map((x) => x.app);
}

/** The kinds of app the directory has, in CATEGORIES order. */
export function presentCategories(apps: readonly GuestApp[]): string[] {
  const have = new Set(apps.map((a) => a.category).filter(Boolean) as string[]);
  // A row of All and Other alone would sort nothing (the same rule as
  // Discover's own type chips).
  if (![...have].some((c) => c !== 'other')) return [];
  return CATEGORIES.filter((c) => have.has(c));
}

/**
 * What a search and a kind leave of the directory, in its order, except that
 * a project whose name IS what was typed leads (#5891): the
 * search reads descriptions too, so without it a popular project that only
 * mentions the name came first. The rule is lib/search-rank.js, every app
 * search's: any case, Latin accents set aside. Sort first, then filter, or
 * the sort undoes the lead (guest-discover.tsx).
 */
export function filterApps(apps: readonly GuestApp[], query: string, category: string | null): GuestApp[] {
  const kind = category ? apps.filter((a) => a.category === category) : apps;
  return rankSearch(
    kind,
    query,
    (a: GuestApp) => [a.name],
    (a: GuestApp) => [`${a.name} ${a.description || ''}`],
  ) as GuestApp[];
}

/**
 * The Featured row: what an admin featured (Admin › Featured apps) that a
 * visitor can try, in their order, and nothing else. A project a visitor
 * cannot open is never featured to them: Featured is where playing starts.
 * It is no longer filled up to three with the most active tryable projects:
 * on production those were a test app and a one-player demo (Evan, 21 Oct
 * 2026), so the row is curated by hand, and with nothing featured to try it
 * is not drawn.
 */
export function featuredApps(apps: readonly GuestApp[], tryable: (app: GuestApp) => boolean = () => true): GuestApp[] {
  return apps
    .filter((a) => a.featured && tryable(a))
    .slice()
    .sort((a, b) => (a.featured_order ?? Number.MAX_SAFE_INTEGER) - (b.featured_order ?? Number.MAX_SAFE_INTEGER));
}

/**
 * A count shows only when it is big enough to read as busy (a public app's
 * median is one person active, and "1 person active" reads as a project
 * nobody uses): the project page's band says how many built it and used it
 * from these (./guest-project.tsx).
 */
export const MIN_MEMBERS = 25;
export const MIN_ACTIVE = 10;

/** A project made in the last 30 days wears "New" on its card. */
const NEW_FOR_MS = 30 * 24 * 60 * 60 * 1000;
export function isNew(app: GuestApp, now = Date.now()): boolean {
  const t = app.created_at ? Date.parse(app.created_at) : NaN;
  return Number.isFinite(t) && now - t < NEW_FOR_MS;
}
/** "Updated …" reaches this far back; older says nothing. */
export const UPDATED_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether "Try it" can open the app for this visitor, here. An app that needs
 * no credential at all opens in the landing's own viewer, anywhere. One that
 * shows a guest its view only at its own address (`guest_ready` without
 * `requires_login === false`) opens there by leaving the page, which a phone
 * or desktop browser can come back from; inside the Homeroom app it cannot:
 * the web view has no back of its own, so leaving for the app's address
 * strands the visitor there (landing.tsx's viewer says the same of
 * target=_blank). In the app such a project says "Sign in to use it".
 */
export function canTryHere(app: GuestApp, inApp: boolean): boolean {
  if (app.requires_login === false) return true;
  return !!app.guest_ready && !inApp;
}

/** Inside the Homeroom app (its bridge is there); never during a server render. */
export function inHomeroomApp(): boolean {
  return typeof window !== 'undefined' && isNative();
}

/** Where a project's page is: its hub, the address a signed-in person lands on too. */
export function projectHash(slug: string): string {
  // Its Hub's own address (App._placeAddress): a bare /workshop opens the
  // Workshop for a signed-in person.
  return `#app/${encodeURIComponent(slug)}/dev/hub`;
}

/**
 * The same page's clean address, `/app/<slug>`: the one Share copies, the
 * server answers with the project's own title and preview
 * (src/routes/project-preview.js), the sitemap lists and the page names as
 * its canonical. Discover's cards link here so a search engine following
 * them finds one address per project; everything after a `#` is invisible
 * to it.
 */
export function projectPath(slug: string): string {
  return `/app/${encodeURIComponent(slug)}`;
}

/**
 * The same page at its changes up for a vote: the Workshop, the place a
 * signed-in person's `?ws=workshop` opens too (dev-board places.ts placeHref).
 */
export function projectVotesHash(slug: string): string {
  return `#app/${encodeURIComponent(slug)}/workshop?ws=workshop`;
}

/** A public project's Top contributors, or null when it is not public (404) or cannot be read. */
export async function fetchTopContributors(slug: string): Promise<GuestTopContributors | null> {
  try {
    const res = await fetch(`/api/public/apps/${encodeURIComponent(slug)}/top-contributors`);
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<GuestTopContributors>;
    return {
      month: Array.isArray(body.month) ? body.month : [],
      all_time: Array.isArray(body.all_time) ? body.all_time : [],
    };
  } catch {
    return null;
  }
}

/** A project's overview, or null when it is not public (404) or cannot be read. */
export async function fetchOverview(slug: string): Promise<GuestOverview | null> {
  try {
    const res = await fetch(`/api/public/apps/${encodeURIComponent(slug)}/overview`);
    if (!res.ok) return null;
    return (await res.json()) as GuestOverview;
  } catch {
    return null;
  }
}
