/**
 * The community the Communities tab is on, and the switcher that changes it.
 *
 * ── What the tab is ────────────────────────────────────────────────────
 *
 * The fourth tab is the community you are in: its tile in a square ring and
 * how many votes it is waiting on you for, under the word Communities, which
 * it keeps wherever it is (#3709). With none chosen it is All communities, a
 * dark tile in the same ring, and its page is the list of every community you
 * are in.
 *
 * WHICH ONE is the router's answer, not a second memory: the tab already
 * reopens the project page you left (App._noteWorkshopView keeps it in
 * localStorage, App._forgetWorkshopView drops it when the list is shown), so
 * the scope is that same slug. app.js tells this store when either happens
 * (`setScope`), and on a cold load `hydrate()` reads the same key.
 *
 * WHAT IT LOOKS LIKE is described by whoever knows: a project page publishes
 * its own name, icon, colour and votes owed (`describe`), and the switcher's
 * read of every community fills in the rest. The chosen community's
 * description is kept beside the key, so the tab draws its tile on a cold
 * load without waiting for a read.
 *
 * THE VOTES OWED ARE THE ONES YOU HAVE NOT PASSED OVER (#3526). Both
 * describers hand in every vote owed (`owedCount`) and which ones (`owed`),
 * and `needs`, the number the tab's badge and the switcher draw, is worked
 * out here from those and ./needs-seen.ts: again whenever a vote is swiped
 * past anywhere on the page, so the badge drops as you go. A vote the server
 * SAVED anywhere (../dev-board/card/cards-store.ts voteSavedStore) leaves
 * them too, the moment it lands (#5468): the feed's card says "Voted yes"
 * at once, so the tab, the switcher and the sidebar's counts agree with it
 * instead of waiting for the next read, which is throttled to thirty seconds
 * and can be served from the service worker's cache.
 *
 * AND ONLY A COMMUNITY THAT IS YOURS PUTS THEM ON THE TAB (5 Oct 2026). One
 * you are in only because every account is, Homeroom, and have not taken
 * part in yet is UNCHOSEN (`unchosen`, from GET /api/workshop/counts): its
 * votes stay in `needs` and the switcher, and `badgeNeeds`, the tab's
 * number, leaves them out: the platform's own community, which every
 * account is put in, asked a brand-new account for five or eight votes on
 * the screen that asks what it wants to make. They are still owed, and
 * still in Needs you and the switcher: they just do not summon anybody
 * until the community is theirs.
 *
 * ── A community with several apps (docs/plans/community-apps.md) ──────
 *
 * The list, the tab and the scope are COMMUNITIES, each named by its first
 * app's slug. An app added to one has its own entry in `info` (its name, its
 * face, the votes owed on it), which says whose it is (`home`), and the
 * community's entry lists them (`apps`) and counts their votes in its own
 * `needs`. So on an added app's page, or in its app, the scope is its
 * community (`homeOf`), and no screen shows it as a community of its own.
 *
 * ── The switcher ───────────────────────────────────────────────────────
 *
 * "Your communities": a search over every community you are in, then the
 * ones you use (Recent), then All communities, then "Join a community" and
 * "Start a community" (#5290). It opens from the community's name and ⌄
 * in the coloured header, from the header's "Communities ⌄" on the
 * Communities list and from ⌘K anywhere (./community-shortcut.ts) (the tab pressed while it is lit goes up a level instead,
 * ./tab-ladder.ts; held, it opens nothing since 18 Oct 2026).
 * `openSwitcher(from)` says where, so a wide window can hang the menu off
 * whatever opened it.
 *
 * ── Island rules ───────────────────────────────────────────────────────
 *
 * The store starts empty, which is what the prerendered tab bar draws (the
 * plain Communities tab), so hydration matches. What this device kept (the
 * community the tab is on, and the list of the viewer's communities) is
 * applied in the same task as hydration, before the first paint
 * (`hydrateCommunityScope`: from the tab bar's effect, which is flushed with
 * the hydration, and from lib/shell-snapshot-apply.ts once the viewer is
 * named); the rest arrives from effects and from app.js.
 */

import { onAppFace, patchFace, readCommunityNames } from '../../lib/app-face';
import { createStore } from '../../lib/plain-store.js';
import { BOT_TAB, goBotAddress } from '../ai/door';
import { sharedJson } from '../../lib/shared-read';
import { voteMoved } from '../../lib/work-state';
import { voteSavedStore } from '../dev-board/card/cards-store';
import { landKeepingPlace } from '../dev-board/workshop/place-store';
import { navStore } from '../nav/nav-store.js';
import { hydrateNeedsSeen, needsSeenStore, unseenNeeds } from './needs-seen';
import { orderRows } from './sections';

export interface CommunityInfo {
  slug: string;
  /** The app's own name. What the community is called is `communityNameOf` (../../lib/app-face.ts). */
  name: string;
  /** On a community's first app: the name the community set for itself, if it has one. */
  communityName?: string | null;
  iconUrl: string | null;
  iconEmoji: string | null;
  /** What dapp.json set (`icon.color`), if anything. */
  iconColor: string | null;
  audience?: 'open' | 'invited' | 'solo' | string;
  memberCount?: number;
  /**
   * Votes owed by the viewer here that they have not already passed over
   * (#3526): `owedCount` less the seen ones among `owed`. Worked out by
   * `derive`, never handed in.
   */
  needs?: number;
  /** Every vote owed here, seen or not. */
  owedCount?: number;
  /** Which ones, as ./needs-seen.ts keys them, when the describer knows. */
  owed?: string[];
  /**
   * Its votes do not put a number on the tab (5 Oct 2026): you are in it
   * only because every account is (Homeroom) and have not taken part there
   * yet. GET /api/workshop/counts says so (src/services/communities.js,
   * UNCHOSEN_COMMUNITIES_SQL). `needs` still counts them, for the switcher.
   */
  unchosen?: boolean;
  selfHosted?: boolean;
  lastActiveAt?: string | null;
  /**
   * The app's own status (`apps.status`): `creating` while it is being set
   * up, then `running`, `awaiting_secrets` or `error`. The sidebar lifts an
   * app the viewer just created and marks it while it is still being made.
   */
  status?: string;
  /** Who created the app (`apps.created_by`). */
  createdBy?: number | null;
  /** When it was created (`apps.created_at`), so a new one leads for a day. */
  createdAt?: string | null;
  /** Where its first version stands while Homeroom bot makes it (GET /api/apps `first_version_line`); none after. */
  firstVersion?: string;
  /** What it is, in its dapp.json's words, as its Hub's banner shows them (`bannerWords`). */
  about?: string;
  /** On an app added to a community: that community, by its first app's slug. */
  home?: string;
  /** On a community's first app: the apps added beside it, in order. */
  apps?: string[];
}

/**
 * Where the switcher was opened from: the header (the phone's held tab no
 * longer opens it), ⌘K (./community-shortcut.ts, #5290), which opens it
 * with its search focused, or a project's All items list (30 Nov 2026,
 * `list`), where a pick opens that community's list and All communities is
 * All projects, the Homeroom bot tab (`goToCommunityList`).
 */
export type SwitcherFrom = 'header' | 'shortcut' | 'list';

export interface CommunityScopeState {
  /** The community the tab is on, or null for All communities. */
  slug: string | null;
  /** What is known about each community, by slug. */
  info: Record<string, CommunityInfo>;
  /** Every community you are in, in the switcher's order, once read. */
  list: string[] | null;
  /** Votes owed across all of them, once counted. */
  totalNeeds: number | null;
  /**
   * The ones of those that ask for you: every community's but the unchosen
   * ones'. The Communities tab's badge, and the Needs you tile's.
   */
  badgeNeeds: number | null;
  /**
   * Whether the tab may draw its quiet count of unread channels. The votes
   * take that count's place, so it waits for them: until they are counted,
   * or their read has failed. It waits for nothing when none waited the last
   * time this device counted them (`saveList`).
   */
  votesSettled: boolean;
  /** Where the open switcher was opened from; null when it is shut. */
  switcher: SwitcherFrom | null;
  /** The opener's box, for a menu that hangs off it on a wide window. */
  anchor: { top: number; left: number; right: number; bottom: number } | null;
}

const INITIAL: CommunityScopeState = {
  slug: null, info: {}, list: null, totalNeeds: null, badgeNeeds: null, votesSettled: false, switcher: null, anchor: null,
};

export const communityScopeStore = createStore(INITIAL);

/**
 * The two sums over every community you are in: every vote owed, which the
 * switcher's All communities line says, and the votes that ask for you,
 * which leave the unchosen communities out and are the tab's badge.
 */
function sums(list: string[], info: Record<string, CommunityInfo>): { totalNeeds: number; badgeNeeds: number } {
  let totalNeeds = 0;
  let badgeNeeds = 0;
  for (const s of list) {
    totalNeeds += Number(info[s]?.needs) || 0;
    badgeNeeds += votesWaiting(info[s]);
  }
  return { totalNeeds, badgeNeeds };
}

/**
 * Whether the sums mean every community. The list comes back from this device
 * before any votes are read, and a project's page then tells its own: added
 * up at that moment, the tab said that one project's votes as if they were
 * all of them, and changed when the rest were counted.
 */
function counted(state: CommunityScopeState): boolean {
  return state.votesSettled || state.totalNeeds != null;
}

/**
 * THE ONE COUNT OF VOTES WAITING ON YOU (#5296), for one community: the
 * votes it owes you that you have not passed over or already cast (`needs`),
 * and none at all while it is UNCHOSEN (see the header). The tab's badge
 * (their sum, `badgeNeeds`), and All communities' own "N votes waiting on you"
 * and each row's "N to vote" (./index.tsx `unseenRow`) all read it, so the
 * tab and the page can no longer say 13 and 14 for the same votes.
 */
export function votesWaiting(entry: { needs?: number; unchosen?: boolean } | null | undefined): number {
  return entry && !entry.unchosen ? Number(entry.needs) || 0 : 0;
}

type Counts = Record<string, { needs?: number; owed?: unknown; unchosen?: boolean; added?: Record<string, { needs?: number; owed?: unknown }> } | undefined>;

/**
 * Each app's OWN votes out of GET /api/workshop/counts. The answer counts an
 * added app's twice, under its own slug and in its community's total, and a
 * vote passed over is remembered under the app it is on (./needs-seen.ts),
 * so a community's own are the total less its added apps'.
 */
export function ownCounts(counts: Counts): (slug: string) => Pick<CommunityInfo, 'owedCount' | 'owed' | 'unchosen'> {
  return (slug) => {
    const c = counts[slug];
    const theirs = Object.values(c?.added || {});
    const elsewhere = new Set(theirs.flatMap((a) => (Array.isArray(a?.owed) ? a.owed.map(String) : [])));
    return {
      owedCount: Math.max(0, theirs.reduce((n, a) => n - (Number(a?.needs) || 0), Number(c?.needs) || 0)),
      // #3526: which votes, so the ones passed over can be left out.
      owed: Array.isArray(c?.owed) ? c.owed.map(String).filter((key) => !elsewhere.has(key)) : undefined,
      // Read fresh on every load: the first vote cast there ends it.
      unchosen: c?.unchosen === true,
    };
  };
}

/** The community an app is in, by its first app's slug: itself for every app but an added one. */
export function homeOf(slug: string, info: Record<string, CommunityInfo> = communityScopeStore.get().info): string {
  return info[slug]?.home || slug;
}

readCommunityNames((slug) => communityScopeStore.get().info[slug]?.communityName);

/**
 * GET /api/workshop/counts, read by All communities (./index.tsx), handed in
 * here too (#5296): the page and the tab then count from the same answer, so
 * a vote that lands while the page is open moves both at once rather than
 * the tab trailing by up to thirty seconds. Only the communities already
 * listed are touched; until the list is read there is nothing to sum.
 */
export function takeCounts(counts: Counts): void {
  const cur = communityScopeStore.get();
  if (!cur.list || !counts || typeof counts !== 'object') return;
  const info = { ...cur.info };
  const own = ownCounts(counts);
  for (const slug of cur.list.flatMap((s) => [...(info[s]?.apps || []), s])) {
    const prev = info[slug];
    if (!prev) continue;
    info[slug] = derive({ ...prev, ...own(slug) }, info);
  }
  communityScopeStore.set({ info, votesSettled: true, ...sums(cur.list, info) });
  if (cur.slug && info[cur.slug]) saveInfo(info[cur.slug]);
}

/** app.js's own key for the project page the tab reopens. */
const VIEW_KEY = 'usernode_workshop_view_v1';
/** The chosen community's description, kept for a cold paint. */
const INFO_KEY = 'communityScopeInfo:v1';

function readViewSlug(): string | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(VIEW_KEY) || 'null');
    return v && typeof v.slug === 'string' && v.slug ? v.slug : null;
  } catch {
    return null;
  }
}

// Its description is left out: nothing reads it from here, and this copy does
// not say whose it is, as the list below does.
function saveInfo(info: CommunityInfo | null): void {
  try {
    if (info) window.localStorage.setItem(INFO_KEY, JSON.stringify({ ...info, about: undefined }));
    else window.localStorage.removeItem(INFO_KEY);
  } catch { /* a cold paint without the tile is the old behaviour */ }
}

/**
 * THE LIST OF YOUR COMMUNITIES as this device last read it, for whom, so a
 * cold paint can draw the desktop sidebar's rows (../nav/rail-communities.tsx)
 * and its "All 31 communities" count at once instead of 185px of rows
 * arriving under the page after GET /api/apps. Names and tiles only: the
 * votes owed are not kept, so a number is never shown before it is read. The
 * one thing said of them is whether any waited (`votes`), which no screen
 * shows: it says whether the tab's unread count has votes to wait for.
 * Written for one viewer, read back for that viewer alone, and removed when
 * they sign out (App._dropCachedSession).
 */
const LIST_KEY = 'communityScopeList:v1';

/** The most a banner can show of a description: its two lines at their widest hold about 290 characters. */
const ABOUT_MAX = 300;

/** A description as the banner's two lines show it: on one line, and no longer than they hold. */
function bannerWords(text: unknown): string | undefined {
  if (typeof text !== 'string') return undefined;
  return Array.from(text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, ABOUT_MAX).join('') || undefined;
}

/** What a kept entry carries: what the row draws, nothing counted. */
function keptInfo(info: CommunityInfo): CommunityInfo {
  return {
    slug: info.slug,
    name: info.name,
    ...(info.communityName ? { communityName: info.communityName } : null),
    iconUrl: info.iconUrl ?? null,
    iconEmoji: info.iconEmoji ?? null,
    iconColor: info.iconColor ?? null,
    audience: info.audience,
    memberCount: info.memberCount,
    selfHosted: info.selfHosted,
    lastActiveAt: info.lastActiveAt ?? null,
    // Carried so the first paint already lifts a just-created app and, while
    // it is still being made, says so (../nav/rail-communities.tsx).
    status: info.status,
    createdBy: info.createdBy ?? null,
    createdAt: info.createdAt ?? null,
    // The Hub's loading placeholder reads these two and `apps`: whether its
    // banner has a picture, and its words (window.PagePlaceholder, head.html).
    ...(info.firstVersion ? { firstVersion: info.firstVersion } : null),
    ...(info.about ? { about: info.about } : null),
    ...(info.home ? { home: info.home } : null),
    ...(info.apps?.length ? { apps: info.apps } : null),
  };
}

function saveList(viewer: string | null, list: string[], info: Record<string, CommunityInfo>): void {
  if (!viewer) return;
  try {
    const kept: Record<string, CommunityInfo> = {};
    for (const s of list.flatMap((x) => [x, ...(info[x]?.apps || [])])) if (info[s]) kept[s] = keptInfo(info[s]);
    // Not said until they are counted: a face changing writes the list too.
    const votes = communityScopeStore.get().votesSettled ? sums(list, info).badgeNeeds > 0 : undefined;
    window.localStorage.setItem(LIST_KEY, JSON.stringify({ viewer, list, info: kept, votes }));
  } catch { /* the rows arrive with the read, as they used to */ }
}

function readList(viewer: string | null): { list: string[]; info: Record<string, CommunityInfo>; votes?: boolean } | null {
  if (!viewer) return null;
  try {
    const raw = JSON.parse(window.localStorage.getItem(LIST_KEY) || 'null');
    if (!raw || raw.viewer !== viewer || !Array.isArray(raw.list) || !raw.info || typeof raw.info !== 'object') return null;
    const list = raw.list.filter((s: unknown): s is string => typeof s === 'string' && !!raw.info[s]
      && typeof raw.info[s].slug === 'string');
    const info: Record<string, CommunityInfo> = {};
    for (const s of list) {
      info[s] = keptInfo(raw.info[s] as CommunityInfo);
      for (const a of info[s].apps || []) if (raw.info[a]?.slug === a) info[a] = keptInfo(raw.info[a] as CommunityInfo);
    }
    return { list, info, votes: raw.votes };
  } catch {
    return null;
  }
}

let hydrated = false;
let listHydratedFor: string | null = null;
/**
 * Read what the last visit left: once, the community the tab is on and its
 * description; and once per viewer named, the list of their communities.
 * Both run in the same task as hydration and before the first paint: the tab
 * bar's own effect is flushed with the hydration itself, which names nobody
 * yet, and lib/shell-snapshot-apply.ts applyNavSnapshot calls again with the
 * session snapshot's viewer right after.
 */
export function hydrateCommunityScope(viewer: string | null = null): void {
  if (typeof window === 'undefined') return;
  const cur = communityScopeStore.get();
  let slug = cur.slug;
  let info = cur.info;
  if (!hydrated) {
    hydrated = true;
    const viewSlug = readViewSlug();
    let described: CommunityInfo | null = null;
    try {
      const raw = JSON.parse(window.localStorage.getItem(INFO_KEY) || 'null');
      if (raw && typeof raw.slug === 'string') described = raw as CommunityInfo;
    } catch { /* nothing kept */ }
    slug = cur.slug || viewSlug;
    // The description kept is the community's, also when the page the tab
    // reopens is one of the apps added to it.
    if (described && viewSlug && (described.slug === viewSlug || (described.apps || []).includes(viewSlug)) && !cur.info[described.slug]) {
      info = { ...info, [described.slug]: described };
      if (slug === viewSlug) slug = described.slug;
    }
  }
  let list: string[] | null = null;
  let noVotes = false;
  if (viewer && listHydratedFor !== viewer && !cur.list) {
    listHydratedFor = viewer;
    const kept = readList(viewer);
    // What anybody has said since wins over the kept copy: a describer, or
    // the chosen community's own description, votes and all.
    if (kept) { info = { ...kept.info, ...info }; list = kept.list; noVotes = kept.votes === false; }
  }
  if (slug) slug = homeOf(slug, info);
  communityScopeStore.set({ slug, info, ...(list ? { list } : {}), ...(noVotes ? { votesSettled: true } : {}) });
}

/** The router's word: the tab is now on `slug`'s community, or on All communities. */
export function setScope(at: string | null): void {
  const cur = communityScopeStore.get();
  const slug = at ? homeOf(at, cur.info) : at;
  if (cur.slug === slug) return;
  communityScopeStore.set({ slug });
  saveInfo(slug ? cur.info[slug] || null : null);
}

/**
 * The keys of `owed` a vote the server SAVED (cards-store.ts voteSavedStore)
 * has already answered (#5468), matched the way `savedVoteFor` matches a
 * card: a `proposal:<id>` or `proposal:<id>@<epoch>` key is answered when a
 * saved vote names its session id, and where either side has no epoch the id
 * alone decides — a different epoch is the change moved under the vote,
 * asking again. A `governance:<id>` key is a group decision (#6990), which the
 * store keeps under that very key: it has no epoch, so the id alone decides.
 * That is what keeps the tab's badge and the Needs you list in step when a
 * vote to close, or a decision's own card, is voted on.
 */
export function owedLessSaved(
  owed: readonly string[],
  saved: Record<string, { epoch: number | null }>,
): string[] {
  return owed.filter((key) => {
    if (key.startsWith('governance:')) return !saved[key];
    if (!key.startsWith('proposal:')) return true;
    const at = key.indexOf('@');
    const id = key.slice('proposal:'.length, at < 0 ? key.length : at);
    const entry = saved[id];
    if (!entry) return true;
    const raw = at < 0 ? '' : key.slice(at + 1);
    const keyEpoch = raw === '' ? null : Number(raw);
    const savedEpoch = entry.epoch == null ? null : Number(entry.epoch);
    return !(keyEpoch == null || savedEpoch == null || keyEpoch === savedEpoch);
  });
}

/**
 * `needs` from what was handed in: every vote owed, less the ones passed
 * over (#3526) and the ones a saved vote has answered (#5468). An entry
 * nobody has counted keeps whatever it had, and one with a count but no list
 * of which votes keeps its number too: a count this cannot check is never
 * lowered on a guess, as in `unseenNeeds` and `stripAnsweredCounts`. The
 * stored `owedCount` / `owed` stay what the describer handed in, so
 * re-deriving after either store moves lands on the same number.
 *
 * A community's `needs` counts the votes on the apps added to it as well,
 * each read from its own entry in `all`, so derive those first.
 */
function derive(info: CommunityInfo, all: Record<string, CommunityInfo> = communityScopeStore.get().info): CommunityInfo {
  const own = ownNeeds(info);
  if (own == null) return info;
  const needs = (info.apps || []).reduce((n, slug) => n + (all[slug] ? ownNeeds(all[slug]) || 0 : 0), own);
  return needs === info.needs ? info : { ...info, needs };
}

/** The votes owed on this one app alone, or null while nobody has counted them. */
function ownNeeds(info: CommunityInfo): number | null {
  if (info.owedCount == null) return null;
  let count = info.owedCount;
  let owed = info.owed;
  if (Array.isArray(owed) && owed.length) {
    const left = owedLessSaved(owed, voteSavedStore.get());
    const answered = owed.length - left.length;
    if (answered > 0) count = Math.max(0, count - answered);
    owed = left;
  }
  return unseenNeeds(info.slug, count, owed);
}

/** The list of votes compares by what is in it, not by which array it is. */
const same = (a: unknown, b: unknown): boolean => a === b
  || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, k) => x === b[k]));

/** What someone knows about a community: merged into what is known. */
export function describe(slug: string, patch: Partial<CommunityInfo>): void {
  if (!slug) return;
  const cur = communityScopeStore.get();
  const prev = cur.info[slug];
  const base: CommunityInfo = prev || { slug, name: slug, iconUrl: null, iconEmoji: null, iconColor: null };
  const next: CommunityInfo = derive({
    ...base,
    ...(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<CommunityInfo>),
    slug,
  });
  if (prev && Object.keys(next).every((k) => same((next as any)[k], (prev as any)[k]))) return;
  const info = { ...cur.info, [slug]: next };
  // An added app's votes are its community's too.
  const home = next.home && info[next.home] ? next.home : null;
  if (home) info[home] = derive(info[home], info);
  // The page up is an app just found to belong to a community: the scope is that.
  const scope = cur.slug === slug && next.home ? next.home : cur.slug;
  communityScopeStore.set({ slug: scope, info, ...(cur.list && counted(cur) ? sums(cur.list, info) : {}) });
  if (scope && (scope === slug || scope === home)) saveInfo(info[scope] || null);
}

/**
 * The apps of the community whose page is up, as its shelf tells them, first
 * app first. Somebody visiting is in no list of theirs, so the sidebar has
 * them from here; for a member it is what the list already said.
 */
export function describeApps(home: string, apps: ReadonlyArray<{
  slug: string; name: string; status?: string; icon_url?: string | null; icon_emoji?: string | null; icon_color?: string | null;
}>): void {
  const added = apps.filter((a) => a.slug !== home);
  for (const a of added) {
    describe(a.slug, {
      name: a.name, iconUrl: a.icon_url || null, iconEmoji: a.icon_emoji || null, iconColor: a.icon_color || null, status: a.status, home,
    });
  }
  describe(home, { apps: added.map((a) => a.slug) });
}

/**
 * A community's face changed (../../lib/app-face.ts): its row in the sidebar,
 * the switcher, the phone's drawer and every other reader of `info` draws the
 * new one, and the copies kept for the next cold paint (the chosen one's
 * description and the list) say so too. A community this device does not
 * know yet is not described from a face alone: the next read brings it.
 */
onAppFace((patch) => {
  const cur = communityScopeStore.get();
  const prev = cur.info[patch.slug];
  if (!prev) return;
  const next = patchFace(prev, patch);
  const renamed = patch.communityName !== undefined && patch.communityName !== (prev.communityName ?? null);
  if (next === prev && !renamed) return;
  describe(patch.slug, {
    name: next.name, iconUrl: next.iconUrl, iconEmoji: next.iconEmoji, iconColor: next.iconColor,
    ...(renamed ? { communityName: patch.communityName } : null),
  });
  const now = communityScopeStore.get();
  if (now.list && now.list.includes(patch.slug)) saveList(navStore.get().viewer, now.list, now.info);
});

export function openSwitcher(from: SwitcherFrom, anchorEl?: Element | null): void {
  let anchor: CommunityScopeState['anchor'] = null;
  try {
    const r = anchorEl?.getBoundingClientRect();
    if (r) anchor = { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
  } catch { /* no box: the sheet needs none */ }
  communityScopeStore.set({ switcher: from, anchor });
  void loadCommunities();
}

export function closeSwitcher(): void {
  communityScopeStore.set({ switcher: null, anchor: null });
}

export function toggleSwitcher(from: SwitcherFrom, anchorEl?: Element | null): void {
  if (communityScopeStore.get().switcher) closeSwitcher();
  else openSwitcher(from, anchorEl);
}

function demoQuery(): string {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1' ? '?demo=1' : '';
  } catch {
    return '';
  }
}

type AppRow = {
  slug: string;
  name?: string;
  community_name?: string | null;
  icon_url?: string | null;
  icon_emoji?: string | null;
  icon_color?: string | null;
  audience?: string;
  member_count?: number;
  last_active_at?: string | null;
  self_hosted?: boolean;
  demo?: boolean;
  is_member?: boolean;
  status?: string;
  created_by?: number | null;
  created_at?: string | null;
  first_version_line?: string | null;
  manifest_snapshot?: { description?: string } | null;
  /** On a community with several apps: the ones added beside this first one. */
  added_apps?: Array<Pick<AppRow, 'slug' | 'name' | 'status' | 'icon_url' | 'icon_emoji' | 'icon_color'>>;
};

let loading: Promise<void> | null = null;
let loadedAt = 0;

/**
 * Every community you are in, with what each is waiting on you for: GET
 * /api/apps (the rows the Communities list reads, joined the way it joins
 * them) and GET /api/workshop/counts (votes owed, `needs`). At most every
 * thirty seconds; the switcher asks on each open.
 */
export function loadCommunities(force = false): Promise<void> {
  if (loading) return loading;
  if (!force && Date.now() - loadedAt < 30_000 && communityScopeStore.get().list) return Promise.resolve();
  const q = demoQuery();
  loading = (async () => {
    try {
      // Both are Home's pins' reads too (home-pins-store.ts), a moment apart
      // on every page load: a request already on its way for the same
      // address is shared, never a kept answer (lib/shared-read.ts, #6591).
      const [body, countsBody] = await Promise.all([
        // Joined rows only (#5023), the ones kept below.
        sharedJson<any>(`/api/apps?scope=joined${q.replace('?', '&')}`),
        // A refresh asks for the current numbers, never the copy the service
        // worker saved (request 6500); an unforced read keeps its own cache.
        sharedJson<any>(`/api/workshop/counts${q}`, { fresh: force }).catch(() => null),
      ]);
      const rows: AppRow[] = Array.isArray(body) ? body : (body && Array.isArray(body.apps) ? body.apps : []);
      const home = (window as any).Home;
      const joined = rows.filter((r) => r && r.slug && (
        typeof home?.isJoined === 'function' ? home.isJoined(r) : !!r.is_member
      ));
      const own = ownCounts(((countsBody && countsBody.counts) || {}) as Counts);
      // Newest first, the order the Communities list and its sections use.
      const ordered = orderRows(joined as any) as unknown as AppRow[];
      hydrateNeedsSeen();
      const cur = communityScopeStore.get();
      const info = { ...cur.info };
      for (const r of ordered) {
        const beside = r.added_apps || [];
        for (const a of beside) {
          info[a.slug] = derive({
            ...(info[a.slug] || {}),
            slug: a.slug,
            name: a.name || a.slug,
            iconUrl: a.icon_url || null,
            iconEmoji: a.icon_emoji || null,
            iconColor: a.icon_color || null,
            status: a.status,
            home: r.slug,
            ...own(a.slug),
          }, info);
        }
        info[r.slug] = derive({
          ...(info[r.slug] || {}),
          slug: r.slug,
          name: r.name || r.slug,
          communityName: r.community_name || null,
          iconUrl: r.icon_url || null,
          iconEmoji: r.icon_emoji || null,
          iconColor: r.icon_color || null,
          audience: r.audience,
          memberCount: Number(r.member_count) || 0,
          ...own(r.slug),
          apps: beside.map((a) => a.slug),
          home: undefined,
          selfHosted: !!r.self_hosted,
          lastActiveAt: r.last_active_at || null,
          status: r.status,
          createdBy: r.created_by ?? null,
          createdAt: r.created_at ?? null,
          firstVersion: r.first_version_line || undefined,
          about: bannerWords(r.manifest_snapshot?.description),
        }, info);
      }
      const list = ordered.map((r) => r.slug);
      const slug = cur.slug ? homeOf(cur.slug, info) : cur.slug;
      communityScopeStore.set({ slug, info, list, votesSettled: true, ...sums(list, info) });
      if (slug && info[slug]) saveInfo(info[slug]);
      saveList(navStore.get().viewer, list, info);
      loadedAt = Date.now();
    } catch {
      // The switcher says it could not load; the tab keeps what it had, and
      // its unread count has nothing more to wait for.
      communityScopeStore.set({ votesSettled: true });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/**
 * T2.12 (19 Nov 2026): Home's Needs you count, the tab's badge and the
 * sidebar re-read what waits on you when a `work_state` push says a change
 * opened or closed for votes (lib/work-state.ts voteMoved), rather than at
 * the next visit to Home or a pull. The counts are read fresh (request
 * 6500), Home's tiles with them (home-pins-store.ts refreshHomePins, which
 * reads the scope too); a burst of pushes reads once. True when the push was
 * vote news. Signed out it reads nothing.
 */
export const VOTE_NEWS_COUNTS_MS = 800;
let voteNewsTimer: ReturnType<typeof setTimeout> | null = null;
// Whether each change's vote was open, as the pushes heard said: a push that
// only moves a line ("About 3 min left") reads nothing.
const votesHeard = new Map<number, boolean>();
export function onVoteNews(detail: unknown): boolean {
  if (!voteMoved(detail, votesHeard)) return false;
  if (voteNewsTimer !== null) return true;
  voteNewsTimer = setTimeout(() => {
    voteNewsTimer = null;
    const w = window as any;
    if (!w.App?.user) return;
    const pins = w.UsernodeReact?.homePins;
    if (pins && typeof pins.refresh === 'function') void pins.refresh({ force: true });
    else void loadCommunities(true);
  }, VOTE_NEWS_COUNTS_MS);
  return true;
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // app.js dispatches every work_state push as this event (its `detail`).
  window.addEventListener('homeroom-bot-work-changed', (event) => { onVoteNews((event as CustomEvent).detail); });
}

/**
 * An app's status changed (`app_status`, forwarded by
 * ../dialogs/creation-progress-store.js). When it differs from what the list
 * knows, re-read the list: a just-created app shows up so the sidebar can
 * lift it, and a `creating` one that starts running (or fails, or waits for
 * secrets) loses its marker. Repeated `creating` phase frames for an app
 * already known as creating change nothing, so the read is not repeated.
 */
export function noteAppStatus(data: { slug?: string; status?: string } | null | undefined): void {
  const slug = data?.slug;
  if (!slug) return;
  const prev = communityScopeStore.get().info[slug]?.status;
  if (prev === data.status) return;
  void loadCommunities(true);
}

/**
 * Read every community a moment after sign-in, so the tab's badge can say
 * what is waiting before anybody opens the switcher. Returns a cancel.
 */
export function warmCommunities(delayMs = 1500): () => void {
  const timer = window.setTimeout(() => { void loadCommunities(); }, delayMs);
  return () => window.clearTimeout(timer);
}

/**
 * The Communities tab's page, at `#communities` (../communities/): the
 * destination that always lands (#5730). An ordinary address, so the
 * hashchange routes through `restoreFromHash` to `navigateToCommunities`,
 * which reveals the page and lights the tab. The remembered Workshop view is
 * forgotten first, as choosing All communities always did; that also clears
 * `currentApp`, which is what makes a `navigateToApp` still waiting drop
 * itself.
 */
export function openCommunitiesPage(): void {
  try { (window as unknown as { App?: { _forgetWorkshopView?: () => void } }).App?._forgetWorkshopView?.(); }
  catch { /* nothing stored to forget */ }
  if (window.location.hash !== '#communities') window.location.hash = '#communities';
}

/**
 * Go to a community from the switcher: All communities is the Communities
 * tab's page (and forgets the page the tab reopened); a community opens on
 * the place you were on when it has it, else its hub (landKeepingPlace).
 *
 * ALL COMMUNITIES IS THE COMMUNITIES PAGE (`#communities`): every community
 * you are in, pinned or not. It was Home's Pinned communities with its All
 * communities open (One Home, #6361) while Home listed them. The Hub's grid
 * button and the lit tab's last step both come here.
 */
export function goToCommunity(slug: string | null): void {
  closeSwitcher();
  const app = (window as any).App;
  if (!slug) {
    setScope(null);
    openCommunitiesPage();
    return;
  }
  setScope(slug);
  // Already on its page (the lander, not a card or a session under it): it
  // stays on the place it shows, and there is nowhere to go.
  const onPage = app?.currentApp === slug
    && !!document.querySelector('#app-view:not(.hidden) #dev-workshop > .dev-ws');
  if (onPage) return;
  landKeepingPlace(slug);
  void app?.navigateToApp?.(slug, 'dev');
}

/**
 * Go somewhere from the All items list's switcher (30 Nov 2026,
 * ../dev-board/workshop/workshop.tsx `data-ws-list-switch`): a community
 * opens on its own All items, where the List view and Only your work are
 * the viewer's own settings (../dev-board/list/prefs.ts) and so carry over;
 * none, the switcher's All projects, is the Homeroom bot tab with every
 * project's work, which is the same list across them all.
 */
export function goToCommunityList(slug: string | null): void {
  closeSwitcher();
  if (!slug) {
    goBotAddress(BOT_TAB);
    return;
  }
  setScope(slug);
  const app = (window as any).App;
  const view = (window as any).AppView;
  // Already on its list: there is nowhere to go.
  const onList = app?.currentApp === slug
    && !!document.querySelector('#app-view:not(.hidden) #dev-workshop > .dev-ws[data-ws-tab="all"]');
  if (onList) return;
  try { view?._landOnTab?.(slug, 'all'); } catch { /* the page opens where it opens */ }
  void app?.navigateToApp?.(slug, 'dev');
}

/**
 * Re-derive every entry and publish the result when any number moved: the
 * tab's badge and the switcher's and sidebar's lines drop here and now, not
 * at the next read. Both subscriptions below share this body.
 */
function rederiveAll(): void {
  const cur = communityScopeStore.get();
  let changed = false;
  const info: Record<string, CommunityInfo> = {};
  for (const [slug, entry] of Object.entries(cur.info)) {
    info[slug] = derive(entry, cur.info);
    if (info[slug] !== entry) changed = true;
  }
  if (!changed) return;
  communityScopeStore.set({ info, ...(cur.list && counted(cur) ? sums(cur.list, info) : {}) });
  if (cur.slug && info[cur.slug]) saveInfo(info[cur.slug]);
}

/**
 * A vote passed over anywhere on the page (./needs-seen.ts) lowers every
 * count it was in, here and now: the tab's badge and the switcher's lines
 * drop as the feed is swiped through, not at the next read.
 */
needsSeenStore.subscribe(rederiveAll);

/**
 * A vote the server SAVED anywhere (#5468, cards-store.ts voteSavedStore —
 * the change's page, a notification's "Still yes", a chat's proposal card, a
 * Needs you feed) lowers every count it was in the moment it lands, the same
 * way: the card says "Voted yes" at once, so the tab, the switcher and the
 * sidebar agree with it instead of waiting for the next read.
 */
voteSavedStore.subscribe(rederiveAll);

if (typeof window !== 'undefined') {
  const host = window as unknown as { UsernodeReact?: Record<string, unknown> };
  const bridge = (host.UsernodeReact ||= {});
  bridge.communityScope = { setScope, describe, openSwitcher, closeSwitcher, loadCommunities };
}
