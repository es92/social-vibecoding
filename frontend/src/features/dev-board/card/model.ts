/**
 * The Dev board card, as a plain view model.
 *
 * ── Why a model and not props per card type ───────────────────────────
 *
 * Six card renderers (issue, proposal, governance, own session, shared
 * session, merged) plus the settled close-issue row all assemble the SAME
 * four bands through one shared builder, and they have five consumers (the
 * feed, the kanban board, the In-progress strip, the Completed list and the
 * topic head). A card cannot convert before its consumers and a consumer
 * cannot convert before the cards it draws — so what converts is the shape
 * they share, and each renderer becomes a builder for it.
 *
 * ── The rule about where vocabulary lives ─────────────────────────────
 *
 * Everything here is RESOLVED data. `DEV_CARD_ICONS`, `ASSIGNEE_AVATAR_TINTS`,
 * `CATEGORY_CUSTOM_TINTS`, `_WORK_TONE_CLS`, `_priorityMeta`, `_categoryMeta`,
 * `statusPillState`, `blockReasons` — every table and every derivation stays
 * in app-view.js, and the builder puts the ANSWER in the model: the icon
 * arrives as its tint classes and its SVG path, a chip as its label and its
 * tint. Nothing in this feature re-derives a class name.
 *
 * That is not tidiness. app-view.js is a classic script this bundle cannot
 * import, and Tailwind's extractor is a regex over source text (AGENTS.md) —
 * so a palette copied over here would exist in two places, with only one of
 * them able to change colour. Resolved-data-in, markup-out keeps the tables
 * on the side that owns them and still compiles every class, because the
 * literals stay where they always were.
 *
 * ── What is deliberately still a string ───────────────────────────────
 *
 * `KudosSlot`. `Kudos.renderButton` builds the markup and `Kudos.attach`
 * binds it, `Kudos._refreshButton` writes the count into it afterwards and
 * `Kudos._renderPopover` fills the hover card — four writers in another
 * module. That is the controller-host seam AGENTS.md documents: React
 * renders the host once, empty, with a constant className and never looks
 * inside it. Nothing else on a card needs one.
 */

import type { BotTrack } from '../../messages/types';

/** A resolved type-chip: the tint classes and the SVG path, from DEV_CARD_ICONS. */
export interface CardIconSpec {
  tint: string;
  path: string;
  title?: string;
  small?: boolean;
}

/**
 * One segment of the meta line, joined with ' · '.
 *
 * Structured rather than pre-joined HTML because three of the four kinds
 * carry an interactive or tinted element (the PR/issue number link, the ★
 * bounty count, a merged card's revert link) and a card that concatenated
 * them would have to trust a caller's escaping.
 */
export type MetaPart =
  | { t: 'text'; s: string }
  | { t: 'link'; href: string; s: string; cls: string; title?: string }
  | { t: 'span'; s: string; cls: string; title?: string };

/** The composite status pill's derived state — AppView.statusPillState verbatim. */
export interface StatusPillState {
  tier: number;
  key: string;
  label: string;
  /** The label is the plain vote wait ("Vote · 1/2"), which some lines leave out because they say it themselves. */
  plainVote?: boolean;
  tone: string;
  fill?: boolean | 'full-yes' | 'full-no';
  yes: number;
  no: number;
  majority: number;
  advisory: number;
  lock: boolean;
  /** Why the lock is there, in the reason's own words (AppView._lockTitle). */
  lockTitle?: string;
  /** The lock applies and no member but the author has said Yes yet (#3826). */
  awaitsOtherYes?: boolean;
  dot?: boolean;
  spinner?: boolean;
  countdown?: number;
  suffix?: string;
  reject?: boolean;
  title?: string;
  reasons?: { key: string; label: string; detail: string; soft?: boolean }[];
}

/**
 * The pill a card, a row or a facts line draws: the change's stored row's
 * words while that row is not up for a vote, else the live vote's own pill.
 * The one rule (lib/work-state.ts): the stored row gives the word and the
 * tone; the live vote's counts (`yes`, `majority`, which the row's pill
 * carries too) are the detail. What reads the vote itself (who may vote,
 * how many more it needs) keeps `pill.state`.
 */
export function shownPill(card: { pill?: { state: StatusPillState; row?: StatusPillState | null } | null } | null | undefined): StatusPillState | null {
  const pill = card && card.pill;
  return pill ? pill.row || pill.state || null : null;
}

/**
 * The side one vote spec shows as already cast, from the `gc-vote-active`
 * class AppView puts on the side the viewer chose. The pair's answer is
 * `votedSide(yes) ?? votedSide(no)`.
 */
export function votedSide(spec: ActionSpec | null | undefined): 'yes' | 'no' | null {
  if (!spec || !/\bgc-vote-active\b/.test(spec.cls || '')) return null;
  if (/\bgc-vote-btn-yes\b/.test(spec.cls || '')) return 'yes';
  if (/\bgc-vote-btn-no\b/.test(spec.cls || '')) return 'no';
  return null;
}

/**
 * WHAT CAN BE VOTED ON, as the screens name it (25 Dec 2026): a change
 * (`castVote`) or a group decision (`castIssueVote`: closing a request, a
 * rename, a key, …). A Yes and a No name the AppView method that casts them,
 * and everything drawn round a vote reads the rest from this one table, so no
 * control asks which of the two it is on. AppView keeps its half beside the
 * vote itself (public/js/app-view.js `_VOTE_ON`), where one path casts and
 * takes back both. tests/one-vote-path.test.js holds the two together.
 */
export interface VoteCall {
  /** What is voted on, as AppView names it. */
  on: 'change' | 'decision';
  /** How many arguments the cast takes before its options bag. */
  arity: number;
  /** Which argument is the version the vote belongs to; null where there is none. */
  epoch: number | null;
  /** The AppView method that takes the vote back, with the cast's id and epoch. */
  takeBack: string;
  /** What approving it does, on a project that is just the viewer's. */
  approveTitle: string;
  /** The picker's line for a vote that is recorded and does not decide. */
  advisory: string;
}

export const VOTE_CALLS: Readonly<Record<string, VoteCall>> = Object.freeze({
  castVote: Object.freeze({
    on: 'change', arity: 3, epoch: 2, takeBack: 'retractVote',
    approveTitle: 'project:card.vote.title.approve', advisory: 'project:card.vote.picker.advisory',
  }),
  castIssueVote: Object.freeze({
    on: 'decision', arity: 2, epoch: null, takeBack: 'retractIssueVote',
    approveTitle: 'project:card.vote.title.approveDecision', advisory: 'project:card.vote.picker.advisoryDecision',
  }),
} as const);

/** The table's row for a Yes or a No, or null when it is not a vote. */
export function voteCallOf(spec: ActionSpec | null | undefined): VoteCall | null {
  const fn = spec?.act?.fn;
  return fn && Object.prototype.hasOwnProperty.call(VOTE_CALLS, fn) ? VOTE_CALLS[fn] : null;
}

/** A vote on its way, by what it is on: cards-store.ts voteSendingStore's key. */
export function sendingKeyOf(spec: ActionSpec | null | undefined): string {
  return `${spec?.act?.fn}:${String(spec?.act?.args?.[0] ?? '')}`;
}

/** Take the vote a Yes or a No would cast back: the call that does it, or null. */
export function takeBackOf(spec: ActionSpec | null | undefined): ActionRef | null {
  const call = voteCallOf(spec);
  if (!call || !spec?.act) return null;
  const args = spec.act.args || [];
  return { fn: call.takeBack, args: call.epoch == null ? [args[0]] : [args[0], args[call.epoch] ?? null] };
}

/**
 * A saved vote's key in cards-store.ts voteSavedStore: a change's session id
 * alone, and `governance:<id>` for a decision, whose ids can be the same
 * numbers.
 */
export function savedVoteKey(id: number | string, on: VoteCall['on'] = 'change'): string {
  return on === 'decision' ? `governance:${id}` : String(id);
}

/**
 * The side a saved vote (#5463, cards-store.ts voteSavedStore) gives these
 * vote specs, or null when none of them is that vote. The match is
 * `savedVoteFor`'s (workshop/workshop.tsx): the id in the cast's first
 * argument, at the epoch the cast carries. A saved vote at an epoch the row
 * has moved past never matches: the row asks again. Nor does one on a
 * decision, which has no epoch: a waiting picture can be replaced and its
 * votes cleared (#6601), and only the server's row says so. Its row carries
 * the vote on its way meanwhile (AppView._overlayPendingVote).
 */
export function savedSideFor(
  yes: ActionSpec | null | undefined,
  saved: Record<string, { vote: 'yes' | 'no'; epoch: number | null }> | null | undefined,
): 'yes' | 'no' | null {
  const call = voteCallOf(yes);
  if (!call || call.epoch == null || !saved) return null;
  const args = Array.isArray(yes!.act!.args) ? yes!.act!.args : [];
  const id = args[0];
  if (id == null) return null;
  const entry = saved[savedVoteKey(id as number | string, call.on)];
  if (!entry || (entry.vote !== 'yes' && entry.vote !== 'no')) return null;
  const at = args[call.epoch];
  const rowEpoch = typeof at === 'number' ? at : null;
  const savedEpoch = entry.epoch == null ? null : Number(entry.epoch);
  if (rowEpoch != null && savedEpoch != null && rowEpoch !== savedEpoch) return null;
  return entry.vote;
}

/**
 * The approvals pill with a just-saved vote counted in, so a board row whose
 * data is still the pre-vote copy reads where the vote stands the moment the
 * server takes it (#7101). Only the at-least-N approvals pill is corrected —
 * the case the request reported — and only when the side differs from the
 * one the row already shows; every other pill comes back as it was, and a
 * pill with nothing to change is the SAME object (the stores' no-op rule).
 * Uncounted and advisory voters do not move the count: a caller passes
 * `savedSide` null for them, while the vote button still shows their side.
 */
export function pillWithSavedVote(
  s: StatusPillState | null | undefined,
  specMine: 'yes' | 'no' | null,
  savedSide: 'yes' | 'no' | null,
  t: (id: string, values?: Record<string, string | number>) => string,
): StatusPillState | null {
  if (!s || s.key !== 'approvals' || !savedSide || savedSide === specMine) return s || null;
  const yes = Math.max(0, (s.yes || 0) + (savedSide === 'yes' ? 1 : 0) - (specMine === 'yes' ? 1 : 0));
  const no = Math.max(0, (s.no || 0) + (savedSide === 'no' ? 1 : 0) - (specMine === 'no' ? 1 : 0));
  return {
    ...s,
    yes,
    no,
    label: t('project:card.pill.approvals', { yes, count: s.majority }),
    tone: yes >= s.majority && !s.awaitsOtherYes ? 'ok' : 'progress',
  };
}

/**
 * A named call back into AppView, with its arguments.
 *
 * The cards used to carry `onclick="AppView.castVote(12, 'yes', '<sha>')"` in
 * their markup, which is what an innerHTML card had instead of a closure. A
 * React card could hold the closure — but the model has to survive being
 * published through a plain store (lib/plain-store.js), so it stays
 * serialisable and the component dispatches by name. `AppView` is the only
 * receiver, and an unknown name is a no-op rather than a throw.
 */
export interface ActionRef {
  fn: string;
  args?: (string | number | boolean | null | VoteOptions)[];
}

/**
 * #1688: `castVote`'s fourth argument. `reason` is the line to send with the
 * vote; null sends none without asking (a re-confirmed Yes carries its
 * earlier line server-side). The model never holds one — the vote button
 * appends it at the click.
 */
export interface VoteOptions {
  reason: string | null;
}

/** The icon Preview affordance, in its three states. */
export type PreviewSpec =
  | { state: 'live'; sessionId: number; observationSha?: string; url: string; title: string; iconOnly: boolean }
  | { state: 'building'; title: string; iconOnly: boolean }
  | { state: 'error'; title: string; iconOnly: boolean };

/** A text pill in the action band, or a disabled one that explains itself. */
export interface ActionSpec {
  key: string;
  label: string;
  /**
   * A vote button's count ("2", "1✓ +2"), beside the label that also says
   * it ("Yes (2)"). What draws the count reads this; a label is words in
   * the language on screen and is never parsed.
   */
  tally?: string;
  /** Rendered as text, so a label with an entity in it arrives decoded. */
  title?: string;
  cls?: string;
  disabled?: boolean;
  /**
   * The action is in flight: its press was received and the work is under
   * way, so the button draws the spinner arc beside its label and says
   * `aria-busy`. It does NOT disable the button on its own — `disabled`
   * still does that, and the two are usually set together.
   */
  busy?: boolean;
  act?: ActionRef;
  /**
   * Append the clicked button itself to the call — the model can't hold a
   * node, and `promoteImportedSession(id, this)` disables its button for
   * the duration of the POST.
   */
  passNode?: boolean;
  /** The kudos button — a controller host, see the header. */
  kudos?: number;
  /**
   * The LABELLED Preview affordance, for the topic head's action list. The
   * card's own eye rides in `actionPreview` / the rail instead; this is the
   * same component with `iconOnly: false`, and it covers the two states
   * that are a badge rather than a button (building, unavailable).
   */
  preview?: PreviewSpec;
  /**
   * #313/#827: "Ask Homeroom bot" about a proposal: the change's id, with its
   * title and its pull request's number where the row has them
   * (AppView.askBotForChanges opens the viewer's thread about the change by
   * that number, and a new chat with the change attached without one).
   */
  explore?: number;
  exploreTitle?: string | null;
  exploreNumber?: number | null;
  /**
   * #1688: on the Yes spec, the viewer's vote on an EARLIER version of the
   * proposal — still on their row, no longer counted. The vote button then
   * asks "Still yes?" and a Yes carries their earlier line onto this version
   * without asking for it again.
   */
  prior?: 'yes' | 'no';
  /**
   * On the Yes spec: the project is just the viewer's (`audience === 'solo'`),
   * so the vote picker's optional line is a note rather than "a line for the
   * group".
   */
  solo?: boolean;
  /**
   * B7: on the Yes spec of a change, the project is just the viewer's and
   * their Yes is the one it needs: there is nobody to vote with, so the
   * button reads "Approve" and its picker's sides "Approve" / "Don't
   * approve". It opens the same picker a group's vote does (#3977; it was
   * one tap, with "Don't approve" only in ⋯).
   */
  approve?: boolean;
  /**
   * On the Yes spec: the viewer is a test account and a real person made this
   * app, so their vote is recorded and shown but not counted. The picker says
   * so in one line.
   */
  uncounted?: boolean;
  /**
   * #4747, on the Yes spec: the viewer is outside the people who decide this
   * change (not an approver on an approver project, or outside every group
   * the project's rules name), so their vote is recorded and advisory. The
   * picker says so in one line. Never set together with `uncounted` — the
   * test-account line wins.
   */
  advisory?: boolean;
}

/** Everything that can appear in the status band, as a tagged union. */
export type BadgeSpec =
  /** A plain tinted chip: work state, imported, paused, checks, console errors.
   *  `meta` rides the META LINE with the priority/assignee/category tags
   *  instead of the facts row — see metaLineNodes. The status tags set it, so
   *  the status row is left to the vote and its button alone. */
  | { t: 'chip'; key: string; cls: string; label: string; title?: string; spinner?: boolean; meta?: boolean; progress?: ChecksProgress; data?: Record<string, string> }
  /** The same chip with a click — the work-state chip that opens its target. */
  | { t: 'chipBtn'; key: string; cls: string; hover: string; label: string; title?: string; spinner?: boolean; data?: Record<string, string>; act: ActionRef }
  /** 💬 N. Always rendered, hidden at 0, so a live bump has a target. */
  | { t: 'chat'; key: string; count: number }
  /** A metadata chip (priority / assignee / category). */
  | { t: 'attr'; key: string; field: 'priority' | 'assignee' | 'category'; targetType: string; targetRef: string | number; cls: string; hover: string; title: string; count: number; readonly: boolean; label: AttrLabel }
  /** Closes #N — a button that opens the request's topic, or an anchor to the request's page. */
  | { t: 'issueChip'; key: string; n: number; label: string; cls: string; title: string }
  | { t: 'issueLink'; key: string; n: number; href: string; label: string; cls: string; title: string }
  /** MergeStatus.badgeHtml's descriptor, as data. */
  | { t: 'ms'; key: string; tone: string; label: string; title?: string; spinner?: boolean; glyph?: string; votes?: { yes: number; majority: number; reached: boolean } }
  /** BuildVenues.chipHtml — where this session's turns run. */
  | { t: 'venue'; key: string; label: string; title: string };

/** The three shapes an attribute chip's label takes. */
export type AttrLabel =
  | { kind: 'glyph'; glyph: string; text: string }
  | { kind: 'dot'; cls: string; text: string }
  | { kind: 'avatar'; tint: string; initial: string; text: string }
  | { kind: 'avatarEmpty'; text: string };

/** The existing issue editor and #2327's open-proposal editor share one band. */
export type TitleEditTarget = { issue: number } | { session: number };

/** The title band: the text, plus the two things that ride beside it. */
export interface TitleSpec {
  text: string;
  /** A tinted run BEFORE the title — "↩ Revert of". */
  lead?: { s: string; cls: string };
  /** A muted run AFTER it — the close-issue row's author. */
  trail?: { s: string; cls: string };
  /** Author-only inline edit pencil, topic head only. */
  edit?: TitleEditTarget;
  /**
   * #665 — the inline title editor, replacing `beginIssueTitleEdit`'s
   * innerHTML write into the title div. While set the band renders an
   * uncontrolled input seeded with `initial`; save/cancel stay module
   * methods that read the target-specific input by id, exactly as before,
   * and the matching error line stays a module-written node.
   */
  editing?: TitleEditTarget & { initial: string };
  /** The full text, for the clamp's own tooltip. */
  title: string;
}

/** The warning on a change held for an admin (services/release-holds.js). */
export interface HoldSpec {
  /** The author is an admin, so another admin has to approve. */
  other: boolean;
  pill: string;
  title: string;
  /** What the change does that needs an admin, one sentence each. */
  reasons: string[];
  /** Whether the admins have been told yet. */
  asked: string;
}

/** One step of "what this still needs before it merges" (#2061). */
export interface RequirementSpec {
  key: string;
  label: string;
  /** 'auto' | 'author' | 'admin' | 'group' — who can clear it. */
  actor: string;
  /** 'done' | 'active' | 'waiting' | 'blocked' | 'pending'. */
  state: string;
  /** The one-line "why", when the gate recorded one. */
  note?: string | null;
  /** Done because an admin's force merge skips it, not because it was cleared. */
  skipped?: boolean;
  /**
   * The one control a gate can carry, for the viewer who can clear it. Today
   * only `main_healthy` has one: an admin's "Resume merges" while main's
   * unit suite is red. Absent for everyone else.
   */
  action?: { label: string; title?: string; act: ActionRef } | null;
}

/** An extra row under the four bands (the work note, the admin claim list). */
/** One side of a featured-illustration card's preview (#2086). */
export interface IllustrationPreviewSpec {
  url: string;
  darkUrl: string | null;
  tint: string | number | null;
  /** The card's animated preview loop, when it has one. */
  previewUrl?: string | null;
}

export type ExtraSpec =
  | { t: 'note'; key: string; text: string; workState: string }
  | {
    /**
     * The proposed illustration beside the current one, on a
     * `featured_illustration` governance card. Either side null means "no
     * illustration" (the app icon shows instead); `remove` is the proposal
     * to take the current one down.
     */
    t: 'illustration';
    key: string;
    proposed: IllustrationPreviewSpec | null;
    current: IllustrationPreviewSpec | null;
    remove: boolean;
  }
  | { t: 'claims'; key: string; claims: { username: string; userId: number; issue: number }[] }
  | {
    t: 'requirements';
    key: string;
    /** The collapsed line — the whole answer for most people. */
    headline: string;
    detail?: string | null;
    done: number;
    total: number;
    /**
     * Whether to open on first paint. The card opens itself only when the
     * step it is stuck on is one THIS viewer can clear; an admin-approval
     * row put in front of a non-admin is a chore they cannot do.
     */
    open: boolean;
    /**
     * #6643: the change is held for an admin's approval. Drawn as a warning
     * above the steps, always in view, because the collapsed line only says
     * whose turn it is.
     */
    hold?: HoldSpec;
    gates: RequirementSpec[];
  };

/** The card's right-edge rail: ⋯ at the top, the eye at the bottom. */
export interface RailSpec {
  /** The registry key `_cardMenuTriggerHtml` registered the descriptors under. */
  menuKey?: string;
  chevron: boolean;
  preview?: PreviewSpec | null;
}

export interface DevCardModel {
  /** Stable across repaints — the React key and the store's identity. */
  key: string;
  /** The outer element's full class attribute. */
  cls: string;
  /** data-* and title on the outer element, exactly as the string card wrote them. */
  attrs: Record<string, string>;
  icon: CardIconSpec | null;
  title: TitleSpec;
  meta: MetaPart[];
  /**
   * The composite pill. `inline` is the detail head's capsule variant.
   * `state` is the live vote's reading (AppView.statusPillState). `row` is
   * the change's stored row's words while that row is not up for a vote
   * (AppView._workPill): what is DRAWN in `state`'s place (`shownPill`).
   */
  pill?: { state: StatusPillState; inline: boolean; row?: StatusPillState | null } | null;
  /** Closes-#N pills — their own opt because they lead the band, outside the cap. */
  linked: BadgeSpec[];
  badges: BadgeSpec[];
  chatCount: number | null;
  actions: ActionSpec[];
  /** The eye, when it rides in the action band rather than the rail. */
  actionPreview?: PreviewSpec | null;
  rail: RailSpec;
  extra: ExtraSpec[];
  /** Board cards reserve every band; the detail head collapses empty ones. */
  dense: boolean;
  /** The detail head, which shows every chip rather than the first four. */
  uncapped: boolean;
}

// ── The two list surfaces, as view models ─────────────────────────────

/** A collapsed archived-sessions row (the toggle's list). */
export interface ArchivedRow {
  id: number;
  label: string;
  /** The muted card shell's full class attribute, from the module's constants. */
  cls: string;
  icon: CardIconSpec;
  /** 1 Dec 2026 (one task list): when it was archived (epoch ms; 0 when unknown), for its week of Done. */
  at?: number;
}

/** A section divider (the In-progress groups' captions). */
export interface DividerSpec {
  label: string;
  title: string;
}

/**
 * One row of a card column — the feed's pinned-sessions block and the
 * kanban In-progress column share the shape.
 */
/** One small tag on a Workshop row: what is happening on the item. */
/**
 * How far a check run is (#4499): drawn as a thin bar inside the checks
 * chip. `text` is the count in words ("619 of 732 checks done"), the bar's
 * accessible name. Present for the whole run (#4628): counted once the run
 * knows its total, indeterminate before that — the bar pulses instead of
 * filling.
 */
export interface ChecksProgress {
  done: number;
  total: number;
  /** True until the run knows its total: a pulsing bar, not a filling one. */
  indeterminate?: boolean;
  /** The run's real checks position in percent (the slower of its two halves, #4727): the fill follows it when present, the aria counts stay `done`/`total`. */
  pct?: number;
  text: string;
}

export interface RowTag {
  label: string;
  /** `bot` is Homeroom bot's own work-state, always spinning (#7182). */
  tone: 'plain' | 'run' | 'ok' | 'warn' | 'bad' | 'bot';
  /** `lock`: only the viewer can see it ("Only you", "Spec draft · only you", #4486).
   *  `bot`: Homeroom bot built it from the viewer's request (#4728). */
  glyph?: 'eye' | 'lock' | 'bot';
  /** #4485: the fewer words the row draws ("Taking shots"); `label` stays
   *  the chip's tooltip and what a screen reader says. */
  short?: string;
  title?: string;
  progress?: ChecksProgress;
  /**
   * #7421: the change whose failing checks this tag stands for. The tag is a
   * control then (work-row.tsx): pressing it opens the change's checks in the
   * dialog the ⋯ menu's View checks opens. The session id is the change's own.
   */
  checks?: { sessionId: number };
  preview?: Extract<PreviewSpec, { state: 'live' }>;
}

/**
 * The Workshop tab's row, resolved (#4457): the facts its one line of words
 * is made of, its tags, and on a change up for a vote, the vote. The card
 * stays the source of the item's hooks and its Yes/No specs.
 */
export interface RowBrief {
  twin?: { number: number; title: string } | null;
  /** The neutral tile's glyph. */
  kind: 'request' | 'change' | 'live' | 'vote';
  /** Which word names it ("Change #4456", "Request"): a key, the row reads the message. */
  noun: 'change' | 'request' | 'vote';
  n: number | null;
  /** Who made it ('' when nobody is named). */
  by: string;
  /** 9 Dec 2026: Homeroom bot made it (`by` is then its name in the language on screen). */
  byBot?: boolean;
  /** The viewer made it. */
  mine: boolean;
  /** #7683: a version of the viewer's own change an update landed without
   * building. The task list puts it in Needs you, tagged "Not built yet". */
  unbuilt?: boolean;
  /** Homeroom bot built it from a request made for the viewer (#4538). */
  requested: boolean;
  category: string;
  replies: number;
  /** The requests a change addresses ("for #4455"). */
  linked: number[];
  /** The requests a live change closed. */
  closed: number[];
  /** Where it is, for a week's groups. */
  stage: 'request' | 'worked' | 'vote' | 'live';
  /** A request nobody has taken (AppView._issueUnclaimed). */
  unclaimed?: boolean;
  /**
   * 1 Dec 2026 (one task list): on a request, whether work on it is live now
   * (AppView._issueLiveWork): an open change, a session that is not quiet, a
   * claim younger than 7 days, or Homeroom bot on it. Claimed is not being
   * made. Absent from an older shell, which reads `unclaimed` instead.
   */
  live?: boolean;
  /**
   * 7 Dec 2026: on a request, its change has merged and the release carrying
   * it is not live yet (its standing's stage `going_live`,
   * AppView._issueStanding): In progress, "Going live", never not started
   * (../list/model.ts entryTask).
   */
  goingLive?: boolean;
  /** 1 Dec 2026: a change up for a vote whose checks, preview build or shots are still running (AppView._proposalChecking). */
  checking?: boolean;
  /**
   * 1 Dec 2026: nothing runs on it now although it is in the pipeline: a
   * request Homeroom bot has queued or holds ready to build, a change stuck
   * going live (AppView._idleWork). In progress counts it as waiting.
   */
  idle?: boolean;
  /**
   * 1 Dec 2026 (release stalls): a merged change of Homeroom itself that the
   * running build does not carry yet (`going`: "Going live"), or whose
   * release failed past its one retry, or stuck (`failed`: "Release failed"),
   * off its row's deployment_state and release_failed (routes/votes.js).
   */
  release?: 'going' | 'failed';
  /** 1 Dec 2026: a session with no activity for 7 days or more (AppView._quietFor): Not moving. */
  quiet?: boolean;
  /** 1 Dec 2026: while it is checked, its stored row's more specific word ("Syncing with main"; AppView._checkingWord). */
  checkingWord?: { id: string; values?: Record<string, string | number> } | null;
  /** 1 Dec 2026: up for review with its tests failing: it waits on its author's fix. */
  failing?: boolean;
  /**
   * 1 Dec 2026: a turn is running on the change right now (Homeroom bot's
   * fix, its owner's agent; AppView._sessionBusy): it is running, whatever
   * its checks say (./../list/model.ts entryTask).
   */
  turning?: boolean;
  /**
   * A request Homeroom bot has handed to a person, or stopped on: nothing
   * moves until somebody answers (its standing, AppView._issueStanding).
   * `why` is what it waits for ('plan', 'question', 'decide', 'needs_detail',
   * 'already_works', or 'stopped'); `who` is who asked for it. The All items
   * list (../list/model.ts) reads it; the columns do not.
   */
  waits?: { why: string | null; who: string } | null;
  /** 1 Dec 2026 (one task list): a request the viewer has claimed or is making (AppView._issueWorkState's `who`). */
  claimedYou?: boolean;
  /**
   * 1 Dec 2026 (rule 15): an approved change held while its project's main
   * has its tests run again after a first failure (AppView._mainPauseOf
   * `confirming`): "Merging in a few minutes".
   */
  mergeHeld?: boolean;
  /** When it was made (epoch ms; 0 when unknown). */
  at: number;
  /**
   * 11 Dec 2026: the moment `ago` says (epoch ms; 0 or absent when unknown).
   * A change says when it was made while `at` is when it went up for a vote;
   * the List's Needs you sorts on this one, so its order reads off the rows
   * (../list/board-list.tsx shownAt).
   */
  agoAt?: number;
  /**
   * 11 Dec 2026: when anything last happened on it (epoch ms; 0 or absent
   * when unknown), AppView._workshopActiveAt: the List's Show more folds
   * early at a row seen and quiet for a week (../list/task-model.ts settledRow).
   */
  active?: number;
  /**
   * 30 Nov 2026: the change's after still, for its row's picture on the
   * Workshop's list (AppView._briefPicture): a same-origin shots URL, or
   * null for a request, a decision or a change with no verified shots.
   * 1 Dec 2026: a change's still as its light and dark pair (dark null where
   * the run took none), drawn in the page's mode; a request's screenshot as
   * one address (../list/task-model.ts RowPicture, pictureFor).
   */
  pic?: string | { light: string; dark?: string | null } | null;
  /**
   * The card's own age, as its meta line says it ("11h ago"), for the row's
   * line in words (#4486). '' when the card names no time.
   */
  ago: string;
  tags: RowTag[];
  /** One part per Yes it needs; `ask` when this viewer's vote is wanted. */
  vote: { yes: number; need: number; ask: boolean } | null;
  /**
   * T2.5: the pill the row's vote line draws in place of the card's own,
   * from the change's stored row while that row is not up for a vote
   * ("Taking screenshots", "Syncing with main": AppView._workPill). Absent
   * while it is, or with no row: the card's own pill.
   */
  pill?: StatusPillState | null;
  /**
   * #5385: on a request Homeroom bot has in hand for the viewer, its track
   * (the Activity drawer's), whose step the What's happening row ends with.
   * What's happening's own rows only: the board's brief has none.
   */
  botTrack?: BotTrack;
}

export type ListRow =
  | {
    t: 'card';
    key: string;
    card: DevCardModel;
    /** Arrived since the viewer's last Workshop visit — the "new" marker. */
    fresh?: boolean;
    /**
     * When the row last moved (epoch ms), on the since list's rows only: the
     * Workshop page files each one under the week it moved in.
     */
    at?: number;
    /**
     * The voter-facing plain-language summary (`pr_summary_md`), on vote rows
     * only. Null when the proposal has none — a legacy one, or a summary pass
     * that failed — and the deck says so rather than leaving a gap.
     */
    summary?: string | null;
    /** The server has themes but has not placed this card into one yet. */
    placing?: boolean;
    /** What the Workshop tab's row says about it, in words (#4457, AppView._workshopBrief). */
    brief?: RowBrief;
    /**
     * #4772: on the viewer's own work (`mine`), the What's happening section
     * it is filed in: Waiting on you, Your work, Yours up for a vote, or
     * Going live. Absent reads as Your work.
     */
    group?: 'waiting' | 'work' | 'vote' | 'live';
    /**
     * Which item the Needs-you deck's ask box is asking about — an ADDRESS,
     * never content. The server resolves the kind/ref pair against this
     * app's own rows (services/workshop-ask.js), so nothing the client says
     * about the card can reach the model. Null on a row with no resolvable
     * reference, and the box is then not drawn.
     */
    askAbout?: { kind: 'proposal' | 'gov' | 'issue'; ref: number } | null;
  }
  | { t: 'divider'; key: string; d: DividerSpec }
  | { t: 'note'; key: string; text: string }
  | { t: 'archived'; key: string; rows: ArchivedRow[] };

/** A kanban column's trailing affordance. */
export type FooterSpec =
  /** The Done column's age cut: "Show all N" lifts it for the session. */
  | { kind: 'showAll'; n: number }
  | { kind: 'loadMerged'; loading: boolean; n?: number | null }
  | { kind: 'github'; href: string }
  | { kind: 'moreCompleted'; n: number };

/** One lane of a Workshop theme: the theme's items at one lifecycle stage. */
export interface WorkshopLane {
  key: 'review' | 'underway' | 'open' | 'shipped';
  title: string;
  rows: ListRow[];
  /** Items past the lane's cap, reachable on the Board with the theme filter. */
  more: number;
}

/**
 * One theme on the Workshop: what a slice of the board is ABOUT, with its
 * items grouped by stage underneath. `people` is the distinct set of
 * members involved — filed, building, proposing, shipped — most involved
 * first; it is the ranking unit, as it is in Talk to the City.
 */
export interface WorkshopTheme {
  id: string;
  name: string;
  description: string;
  /** "What people are asking for" — the model's line, absent on the category grouping. */
  saying: string | null;
  /**
   * One emoji for the theme, chosen by the model (fixed per category on the
   * fallback grouping). `''` when there is none — a row written before icons
   * existed, or an answer the sanitiser rejected — and the head then draws
   * the theme's initial instead of a stand-in glyph that would mean nothing.
   */
  icon: string;
  people: string[];
  /** Epoch ms of the newest activity on any item in the theme. */
  lastActive: number;
  counts: { open: number; underway: number; review: number; shipped: number; fresh: number };
  lanes: WorkshopLane[];
  /** The trailing pseudo-theme: "Being placed" / "Not yet grouped". */
  ungrouped?: boolean;
  /** On the pseudo-theme: how many of its cards are being placed now. */
  placing?: number;
  /**
   * #4417: one of the project's TOPICS (dapp.json `topics`): its category
   * key and its channel's handle. By category draws topics first, under
   * their own heading, each with a way into its channel.
   */
  topic?: { key: string; handle: string };
}

export interface DevWorkshopView {
  /**
   * True until there is a board to draw — read this visit, or held from an
   * earlier one (#6826) — the skeleton stays up only for the first.
   */
  loading?: boolean;
  /**
   * #6826: the Done list has not answered yet this visit (or this is a
   * remembered board drawn while it reloads). Only what is counted from
   * finished work waits for it: the live this week figure, What happened,
   * Recently live, the Done column and the start-here banner.
   */
  mergedPending?: boolean;
  /** The open app, which the inline composer posts to. */
  slug?: string;
  /** Whether the viewer may post into a row's thread (collab-gated server-side). */
  canPost?: boolean;
  /** Who is reading, so a dismissal is per account on a shared device. */
  viewerId?: number | null;
  /**
   * The no-items note, with its load-failure prefix. About the whole board,
   * so `filtered` is false since #2915: a search narrows All items alone,
   * which says "Nothing here matches" from `meta.filtered` itself.
   */
  emptyNote: { loadFailed: boolean; filtered?: boolean } | null;
  /**
   * Which place a `?ws=` deep link asked for; null for the viewer's own
   * choice. A topic's channel is `c:<handle>` (#4417).
   */
  tab: 'status' | 'discussion' | 'workshop' | 'needs' | 'all' | 'bot' | `c:${string}` | null;
  /**
   * The models the ask box may talk to: the shared list
   * (`PlatformModels.MODELS`), not a second one. Empty until it has loaded,
   * and the picker is then not drawn at all.
   */
  models: { list: { id: string; label: string; note: string }[]; selected: string | null };
  /**
   * The Needs-you tab's queue, in order: the changes and group decisions
   * owed this viewer's vote, and nothing else (the requests nobody has
   * picked up are `dashboard.unclaimed` and `nextUp`). The row carries the
   * question and what Yes and No DO, so the deck renders buttons rather than
   * deciding policy.
   */
  queue: (ListRow & {
    kind: 'vote';
    ask: string;
    /**
     * `approve` (#3977): a change on a project that is just yours whose Yes
     * is the one it needs (ActionSpec.approve, B7): the item reads Approve
     * and Don't approve instead of a vote. `advisory`/`uncounted` (#4747,
     * #5365): the viewer's vote does not decide the change, as on the card's
     * own ActionSpec — the item is labelled and the vote sheet's picker
     * carries the same line, and the feed puts the rows whose vote decides
     * first.
     */
    yes: { label: string; tally?: string; act: { fn: string; args: unknown[] } | null; approve?: boolean; advisory?: boolean; uncounted?: boolean } | null;
    no: { label: string; tally?: string; act: { fn: string; args: unknown[] } | null } | null;
    /** The caption's facts, lifted off the card's meta line. */
    who?: string | null;
    ago?: string;
    number?: number | null;
    /**
     * Exactly one more Yes meets the change's rule, and the viewer's counts
     * (AppView._yesPutsItLive): the facts line says "your yes puts it live",
     * and the end card "Your yes put it over the line" once it is cast.
     */
    lastYes?: boolean;
    /**
     * The change's code did not come across when Homeroom moved off GitHub
     * (src/services/code-missing.js): the facts line says "Code missing",
     * with the sentence as its tooltip. A vote is still recorded.
     */
    codeMissing?: boolean;
    /**
     * The project the row belongs to, on the Communities screen's Needs you
     * (#3488), which mixes every project's. Unset inside a project, whose
     * page says which one it is.
     */
    app?: { slug: string; name: string; icon_url: string | null; icon_emoji: string | null } | null;
    /**
     * Where the vote stands when no status pill was worked out: the
     * Communities feed has the counts but not each project's threshold.
     */
    tally?: { yes: number; no: number } | null;
    /**
     * The expanded caption's body: a proposal's summary, rendered and
     * sanitised where it was built (app-view.js). Empty when there is none.
     */
    descriptionHtml?: string;
    /**
     * #4490: the picture a change shows when it has no before & after shots,
     * in this order: its author's diagram (services/diagram.js, drawn by
     * lib/diagram), a group decision's own facts drawn the same way, then
     * "What it touches" (services/proposal-touches.js). Each is untyped
     * here and read defensively where it is drawn.
     */
    diagram?: unknown;
    /** Who supplied `diagram`: its author. */
    diagramSource?: string | null;
    /** A group decision's facts its diagram is drawn from (lib/diagram/decision.ts). */
    decision?: unknown;
    touches?: unknown;
    /** The author declared that nothing on screen changes (visible changes impact "none"). */
    nothingVisible?: boolean;
    /**
     * The item's picture: the first before/after capture pair the checks
     * shot, one still per side. Null when there is none, and the feed then
     * leaves the space under the summary empty rather than faking one.
     */
    visuals?: {
      path: string;
      mobile: boolean;
      before: string | null;
      after: string | null;
      beforeWebm: string | null;
      afterWebm: string | null;
      /** Authenticated shots URLs rather than legacy public artifact ids. */
      protected?: boolean;
      claim?: string;
      /**
       * A before & after run's own screens, when it worked them out
       * (services/shots-diff.js): each side's shot and the areas that
       * differ, in the shot's pixels, numbered by declared change (0 is a
       * difference no change accounts for). The feed draws one, outlined.
       */
      screens?: {
        viewport: string;
        width: number;
        before: { url: string; height: number };
        after: { url: string; height: number };
        regions: {
          n: number;
          b: number[] | null;
          a: number[] | null;
          bMark: number[] | null;
          aMark: number[] | null;
        }[];
        /**
         * What each declared change on the screen is about: the element its
         * shots agent shot, on each side, numbered as the regions are. The
         * picture is cropped to these when there are any; never outlined.
         */
        frames?: { n: number; b: number[] | null; a: number[] | null }[];
        /** The changes this screen shows, by number. */
        changes: number[];
      }[];
      /** Every declared change, numbered as its outlines are. */
      changes?: { n: number; text: string }[];
    } | null;
  })[];
  /** Proposals awaiting THIS viewer's vote — pinned above the themes. */
  votes: {
    /** Still owed by this viewer. */
    count: number;
    /** Everything they COULD vote on, answered or not: the ring's denominator. */
    total: number;
    /** How many of `rows` the lander draws before "N more waiting on you". */
    shown: number;
    /** ALL of them: the rest are revealed in place, not on another screen. */
    rows: ListRow[];
  };

  /**
   * The viewer, as their own work here needs them (5 Nov 2026). Their work
   * itself is the Homeroom bot tab's, which the Workshop's and the Hub's Your
   * work row count and open (../workshop/your-work.tsx); the board no longer
   * lists it a second time.
   */
  mine: {
    /** A signed-in viewer, who can have work (a guest has none to have none of). */
    viewer?: boolean;
    /**
     * Homeroom bot builds requests here for this viewer (AppView._botDoor),
     * so the start-here banner points at asking for a change.
     */
    bot?: boolean;
  };
  /**
   * What happened since the viewer last opened this app's Workshop, or null
   * on a first visit (the welcome takes its place). `baseline` is epoch ms.
   */
  since: {
    baseline: number;
    /** Newest activity stamp among `rows`, for Clear; 0 when nothing is new. */
    through: number;
    /**
     * Everything that moved, uncapped — what the head counts. `rows` below
     * is the same population capped for drawing, so this is the number and
     * that is the page of it.
     */
    total: number;
    /**
     * The three biggest kinds within `total`, for the summary sentence.
     * They count the SAME population `rows` is drawn from (activity since
     * the baseline), not items created since it — the two disagreed, and
     * the sentence was describing a different set from the list under it.
     */
    shipped: number;
    opened: number;
    proposed: number;
    rows: ListRow[];
    /**
     * The rest of the same list — what moved BEFORE the baseline, newest
     * first, which the reader has already seen. A week's `Show N more`
     * walks into it and Clear moves the new rows here (#2183). `rows` is
     * capped; `total` is the whole rest.
     */
    seen: { total: number; rows: ListRow[] };
  } | null;
  /**
   * The week whose page is open on the Workshop tab, filled from the board's
   * own data — everything in the week's range over ALL loaded entries,
   * uncapped, split on the same baseline `since` uses — or null while no
   * week page is open. `loading` and `failed` are the fetch's
   * (AppView.openWorkshopWeek): the page says "Loading this week…" while it
   * runs and names a part-load when it fails, and the empty line shows only
   * once loading finished with no rows.
   */
  week: {
    startMs: number;
    endMs: number;
    loading: boolean;
    failed: boolean;
    /** In the week and moved since the viewer's last visit, newest first. */
    fresh: ListRow[];
    /** In the week, from before it — which they have seen. */
    seen: ListRow[];
  } | null;
  /** First-visit orientation: the board's shape in numbers. */
  /**
   * The app's state in numbers, every visit rather than only the first —
   * this was `welcome`, which asked a newcomer's question a returning member
   * has too. Everything here is derived from data the board already loaded;
   * nothing is written by a model.
   */
  dashboard: {
    open: number;
    themes: number;
    votesWaiting: number;
    /**
     * #4745: the waiting items' own addresses, in the same order the count
     * reads them. The "waiting on a vote" figure opens the single one's page,
     * or All items when several wait. Optional so older view objects still
     * type-check.
     */
    votesWaitingRefs?: { kind: 'proposal' | 'gov'; id: number }[];
    /**
     * Merges in this calendar week (from Monday 00:00 UTC) and in the whole
     * week before it — the two the walk states per window.
     */
    shippedWeek: number;
    shippedPrevWeek: number;
    /**
     * Merges last week up to the same point: last Monday 00:00 UTC to seven
     * days before now. The rate the tiles show compares `shippedWeek` against
     * THIS, so a Monday morning does not read as a fall against a whole week.
     * Older servers send only `shippedPrevWeek`, which is then the fallback.
     */
    shippedPrevWeekToDate: number;
    /** Distinct people active on the app (the merge context's own count). */
    people: number;
    /** Open issues with no claim, no session and nobody assigned. */
    unclaimed: number;
    /** The theme with the most recent activity, by name. */
    busiest: string | null;
    /** The merged history is paged; true means the week counts are floors. */
    partial: boolean;
    /**
     * #2573: whether anything has EVER landed on this app, over its whole
     * history rather than `shippedWeek`'s window — the server's Done-column
     * total, so it is exact however little of that column is loaded. False
     * plus `open: 0` is an app nobody has started on, which is the one
     * state the status tab offers to start.
     */
    everShipped: boolean;
    /**
     * The model's three windowed lines, drawn as cards under the tiles. A
     * field is '' when that window held nothing, and its card is then not
     * drawn at all — which is why these are strings rather than optional.
     */
    cards: {
      lastWeek: string;
      thisWeek: string;
      open: string;
      /**
       * Weeks before last week, newest first: one Monday-anchored window
       * each, derived by the server from what landed in it (#3293), back to
       * the project's first week. `closed` is how many changes landed, over
       * the whole history; null where the server sent no count.
       */
      older: { start: number; line: string; closed: number | null }[];
      /**
       * Monday of the week the project began, sent only beside a complete
       * `older`, so a walk that reaches the end with it set has reached the
       * project's start.
       */
      firstWeek: number | null;
    } | null;
    /**
     * The same lines as a WALK BACKWARDS through the app's weeks, oldest
     * first — which is the order they are drawn, top to bottom. The pane
     * shows the live window and reveals the rest one step at a time. Empty
     * when no line has ever been written.
     *
     * WEEKS ONLY. `open` used to lead this list, which made the reveal
     * button's first press land on This week; it is `openLine` below now.
     *
     * `startMs`/`endMs` bound the window a line was written from, so the
     * pane can name an older week by its dates. `title` is empty on every
     * window but the live one — a dated window IS its range.
     */
    weeks: {
      key: string;
      title: string;
      line: string;
      startMs: number;
      endMs: number;
      /**
       * What the server can stand behind for this window. Null where it has
       * written nothing — an older window from a cache that predates #3293,
       * or a board with no server counts — and the pane then draws the line
       * alone rather than a zero.
       * `partial` marks a page-counted floor, as the tiles' own does.
       */
      counts: { closed: number; partial: boolean } | null;
    }[];
    /**
     * What the app's open, unfinished work is about: the pane's lead
     * paragraph, under the figures. Empty string when no line has been
     * written, and `summary` then supplies the fallback.
     */
    openLine: string;
    /** Monday of the week the project began, when the server says (`cards.firstWeek`). */
    firstWeek: number | null;
    /**
     * The same answer flattened to one paragraph. It is what a row last
     * written under the previous digest prompt holds, so it keeps such a
     * board saying something until its next pass re-asks for the fields.
     * Null with no model, before the first draft, or when that call failed —
     * the counts above then build the sentence instead.
     */
    summary: string | null;
  } | null;
  /**
   * The hub's Recently live (AppView._workshopRecentLive): the newest few
   * changes that merged, newest first. `picture` is the after still of its
   * before & after shots, when the checks took one. `at` is when it went
   * live; null, with `going`, while production has not run it yet.
   */
  recentLive?: {
    key: string;
    sessionId: number;
    prNumber: number | null;
    title: string;
    who: string | null;
    at: string | null;
    going: boolean;
    /** The run's element shot, drawn whole; null without one. */
    picture: string | null;
    /** The after screen framed on what its claim is about (#41): its URL, size and the element's box, in CSS px. */
    frame?: { url: string; width: number; height: number; box: number[] } | null;
  }[];
  /**
   * One unclaimed open issue to suggest, as a row. Null when there is none;
   * All items' search and filters do not reach it (#2915).
   */
  nextUp: ListRow | null;
  /**
   * #1934: the next unclaimed issues after `nextUp`, capped at
   * WORKSHOP_LANE_MAX — shown under it behind "Show N more". Empty when
   * there is nothing past the first.
   */
  nextMore: ListRow[];
  /** The app's general discussion, as a row — see AppView._discussionCardModel. */
  discussion: ListRow | null;
  themes: WorkshopTheme[];
  meta: {
    /**
     * 'ai' from the model, 'category' from the voted category, 'demo' for
     * staging's obviously-fake grouping, null while unknown.
     */
    source: 'ai' | 'category' | 'demo' | null;
    generatedAt: string | null;
    /** When the theme definitions were last drafted; placements move between drafts. */
    discoveredAt: string | null;
    /** The grouping predates the board's current state; a refresh is behind it. */
    stale: boolean;
    /** A reconcile is running now. */
    pending: boolean;
    /** Which stage: the definitions ('discovery') or new cards into them ('placement'). */
    pendingStage: 'discovery' | 'placement' | null;
    /** Why the last stage failed, so the footnote can say so. */
    lastError: string | null;
    /** Why the model's summary paragraph is missing, when the last attempt failed. */
    digestError: string | null;
    /** How much of the board the themes hold, as the server counts it. */
    coverage: { total: number; placed: number; unplaced: number; pending: number } | null;
    /** Cards on screen the server has themes for but has not placed yet. */
    placing: number;
    /**
     * The shared filter bar is narrowing what the themes hold. It narrows
     * All items alone (#2915): nothing on Current status or Needs you reads
     * it, and the tab strip draws its dot on All items from it.
     */
    filtered: boolean;
  };
  /**
   * A row to open on paint (the ?shot= deep links): the row's scope — a
   * theme id, or `mine` for "What you are working on" — and its key.
   */
  autoExpand: { theme: string; key: string } | null;
}

export interface KanbanColView {
  key: string;
  title: string;
  count: number;
  hint?: string | null;
  /** In review only; sorting never filters cards or changes other columns. */
  reviewSort?: 'newest' | 'priority';
  /** A visible app-level fact under the heading (the Done deployment boundary). */
  status?: {
    text: string;
    tone: 'neutral' | 'progress' | 'blocked' | 'ok';
    title?: string;
  } | null;
  rows: ListRow[];
  /** The no-cards note ('Nothing here yet' / 'No matching cards'), or null. */
  empty?: string | null;
  footer: FooterSpec | null;
  /**
   * #6826: this column's own read has not answered yet, while the others
   * draw — the Done column while the Done list is on its way. Its count and
   * its cards are placeholders until it lands.
   */
  pending?: boolean;
}

export interface DevKanbanView {
  activeTab: string;
  cols: KanbanColView[];
  /** The app, for each row's link to its item's page. */
  slug?: string;
  /**
   * True until the board's first fetch lands. Every column draws placeholder
   * cards, and its count draws as a bar rather than `· 0` — an empty board
   * and an unloaded one look identical otherwise, which is the bug.
   */
  loading?: boolean;
}
