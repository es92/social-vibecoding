/**
 * The contents of `#profile-root` (#1191 slice 6, conversion 1).
 *
 * Thin by construction: every branch below reads a field off the view
 * ./profile-store.js derives, and holds no opinion of its own about what the
 * screen should say. That split is what keeps the root `node --test` suite able
 * to assert on this screen's behaviour — it has no JSX transform, so a decision
 * expressed in this file would be a decision no test could reach.
 *
 * Me is the navigation prototype's Me (`scrMe`), regrouped by the navigation
 * review: the profile card and three stat cards, then the row lists of
 * ./account-panel.tsx — "Your work", "Rewards" (Challenges & standings,
 * Kudos) and "Account" (Friends, App slots), with a Settings card at the foot
 * on a phone. On a wide window (lg and up) the own profile is two columns:
 * who you are and your Account group on the left, Your work and Rewards on
 * the right — see ./profile-store.js's header for where each part of the
 * older, longer Profile went.
 *
 * The initial store state is `open: false`, whose view is `kind: 'empty'` and
 * renders nothing at all. That is the empty `#profile-root` the hand-written
 * shell shipped, so the prerender pass emits it and hydration matches. Data
 * arrives only from ./profile.js's effects, never from a render.
 */

import { type ReactNode, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/feed';
import { PLANE_CARD } from '@/components/ui/grouped-list';
import { CheckIcon, PencilSquareIcon, SignOutIcon } from '@/components/ui/icons';
import { SkeletonGroup, SkeletonText } from '@/components/ui/skeleton';
import { useMessages } from '../../lib/i18n/react';
import { useKeepRoom } from '../../lib/kept-room';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { useStoreState } from '../../lib/use-store-state';
import { LARGE_QUERY } from '../../lib/layout';
import { AppsLoadError } from '../apps/load-error';
import {
  buildProfileView,
  identityView,
  profileStore,
} from './profile-store.js';
import { Profile } from './profile.js';
import { ensureSettings } from '../settings/facade.js';
import { KUDOS_PARKED } from '../leaderboard/kudos-parked';
import { PreferencesPlaceholder, ProfilePreferences, ProfileSectionLinks } from './profile-preferences';
import { ProfileHistoryList } from './profile-history-list';
import { ProfileRecentActivity } from './profile-recent-activity';
import { ProfileLiveProjects } from './profile-live-projects';
import { ImpactCard, ImpactPlaceholder } from './profile-impact';
import { ProfileCompletion } from './profile-completion';
import { InlineBioEdit, InlineNameEdit } from './identity-inline-edit';
import { AccountPanel, AdminConsoleLink, RewardsPanel, SettingsPanel, WorkPanel } from './account-panel';
import { AppSlotsSheet } from './app-slots-sheet';
import { FeedbackSheet } from './feedback-sheet';
import { FriendsSheet } from './friends-sheet';
import { bannerKey, DEFAULT_PROFILE_BANNER } from './banners';
import { ProfileEditSheet } from './profile-edit-sheet';
import { PublicProfileCard, PublicProfilePlaceholder } from './public-profile-card';
import { WeekShareSheet } from './week-share-sheet';
import { keptShape, type YouShape } from './you-shape';

/** Sign out, on Me (26 Nov 2026). The one sign-out is Settings' own
 *  (settings.js `logout`, reached through its facade, which loads the chunk):
 *  this presses it from the head of the page. Since #7412 it is a named
 *  button beside Admin on a desktop, its words visible next to the glyph, and
 *  a round icon button on a phone, where the words stay its accessible name
 *  and hover title. While it runs the button is disabled and says so
 *  (#3915); a sign-out that failed gives it back, and Settings has already
 *  shown why. */
function SignOutButton(): ReactNode {
  const t = useMessages('profile');
  const [busy, setBusy] = useState(false);
  const label = busy ? t('profile:identity.signingOut') : t('profile:identity.signOut');
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      const settings = await ensureSettings();
      if (!settings || await settings.logout() === false) setBusy(false);
    } catch {
      setBusy(false);
    }
  }
  return (
    <button
      id="profile-signout-btn"
      type="button"
      className="one-btn one-btn-2"
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={signOut}
    >
      <SignOutIcon aria-hidden="true" />
      <span className="profile-signout-label">{label}</span>
    </button>
  );
}

/** Identity card (#982) — who this profile belongs to, and the way in to
 *  editing it. The prototype's compact card: the name, one muted line of
 *  facts ("@handle · Building since March 2026 · 3 apps"), then the bio.
 *  The `profile-id-*` classes are hooks for the page's header (#7072,
 *  app.css "SETTINGS AND PROFILE, THE EDITORIAL PAGES"): the card spans the
 *  page, with a larger picture and the name in the serif. */
function IdentityCard({ identity, user, under, pending = null }: {
  identity: any;
  user?: any;
  /** What stands under it, for the next visit's loading placeholder. */
  under: string;
  /** The page's reads are out: everything here is the account's, except how many apps. */
  pending?: YouShape | null;
}): ReactNode {
  const t = useMessages('profile');
  // #7156: which of the two fields is open, if either. One at a time, so a
  // save never sends a half-edited second field; opening one closes the other.
  const [editing, setEditing] = useState<'name' | 'bio' | null>(null);
  // Its height, which is your name's and your bio's, and what stands under
  // it: what window.PagePlaceholder (../../head.html) draws the page with
  // before anything of it has loaded.
  const card = useRef<HTMLDivElement | null>(null);
  useKeepRoom(card, pending || editing ? null : 'you', under);
  return (
    <div
      ref={card}
      id="profile-identity-card"
      className={`${PLANE_CARD} p-4 mb-3`}
      // #7367: the band you picked, which app.css draws behind the page's
      // head in the sky's place. Absent for the sky itself.
      data-profile-banner={bannerKey(user?.banner) === DEFAULT_PROFILE_BANNER ? undefined : bannerKey(user?.banner)}
    >
      {/*
          QA 2026-09-24 Q30e: on a phone "Edit profile" took the right half of
          the row, cutting the name to "[Staging de…" and wrapping the facts
          line to four lines. Below `sm` the button drops under the text,
          lined up with it (avatar 56px + gap 12px), and the name and facts
          get the card's whole width. From `sm` up it is the one row it was.
      */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 min-w-0 items-center gap-3">
          {/* The round picture. A person with no uploaded photo has a
              generated one, so `avatarUrl` is present for every known
              account; it is absent only where no account is known, and then
              the empty neutral circle holds the frame (#7135: no letter, and
              no two-person drawing, stands in). Its sizes are the editorial
              block's (app.css .profile-id-avatar). */}
          <PersonAvatar name={null} src={identity.avatarUrl} size={56} aria-hidden="true" className="profile-id-avatar" />
          <div className="flex-1 min-w-0">
            {/* Two lines at most, then an ellipsis: a long display name wraps
                rather than losing its end at the first line. A pencil sits
                beside it and opens the name for editing in place (#7156). */}
            <div className="flex items-center gap-2">
              {editing === 'name' ? null : (
                <div className="profile-id-name text-[1.0625rem] font-bold break-words line-clamp-2">{identity.name}</div>
              )}
              <InlineNameEdit
                user={user}
                open={editing === 'name'}
                disabled={!!pending}
                onOpen={() => setEditing('name')}
                onClose={() => setEditing(null)}
              />
            </div>
            {identity.username && identity.username !== identity.name ? <div className="profile-id-handle">{identity.username}</div> : null}
            {/*
                The verified accounts are facts about the person, so they sit
                with the other facts, in the text column: a check and a line
                of text each, not a pill under the avatar at the card's edge
                (phone review #99). Edit profile, below, starts on the same
                edge.
            */}
      {/*
          The bio is deliberately plain text, not markdown: React renders it as
          a text child, which is the whole safety story — no HTML string is ever
          built for it, here or anywhere.
      */}
      <InlineBioEdit
        user={user}
        open={editing === 'bio'}
        disabled={!!pending}
        onOpen={() => setEditing('bio')}
        onClose={() => setEditing(null)}
      />
            {identity.about ? (
              <p className="profile-id-about">
                {pending?.apps ? `${identity.about} ` : identity.about}
                {pending?.apps ? <SkeletonText shape="muted" className="w-36" aria-hidden="true" /> : null}
              </p>
            ) : null}
            {identity.chips.length ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                {identity.chips.map((chip: any) => (
                  <a
                    key={chip.key}
                    className={chip.className}
                    href={chip.href}
                    data-verified-account={chip.key}
                    {...(chip.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  >
                    <CheckIcon className="h-3.5 w-3.5 shrink-0" strokeWidth="2.5" aria-hidden="true" />
                    <span className="min-w-0 break-all">{chip.label}</span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        {/* The page's three actions, together at the head (26 Nov 2026): Edit
            profile, the way in to the console for an admin, and Sign out,
            which had been at the foot of Settings alone. They wrap on a
            phone, under the text and lined up with it. */}
        <div id="profile-id-actions" className="flex flex-wrap items-center gap-2 self-start ms-[68px] sm:self-auto sm:ms-0">
          <Button
            id="profile-edit-btn"
            layout="shrink"
            variant="neutral"
            size="sm"
            ink="neutral"
            onClick={() => Profile.showEditSheet()}
          >
            <PencilSquareIcon aria-hidden="true" />
            {t('profile:identity.edit')}
          </Button>
          <AdminConsoleLink />
          <SignOutButton />
        </div>
      </div>

    </div>
  );
}

// #5249: two stat cards while kudos is parked (merged, challenges), so the
// grid has two columns then. Complete literals, for Tailwind's extractor.
const STAT_GRID = KUDOS_PARKED ? 'grid grid-cols-2 gap-2 mb-2' : 'grid grid-cols-3 gap-2 mb-2';
// Y03: as many columns as cards still shown once the zeros are hidden.
const SHOWN_GRID = ['hidden', 'grid grid-cols-1 gap-2 mb-2', 'grid grid-cols-2 gap-2 mb-2', 'grid grid-cols-3 gap-2 mb-2'];

/** The three stat cards (the prototype's `.stat`): merged, kudos, challenges.
 *  Numbers the Me screen never had until GET /api/me/summary added them up.
 *  Y03: a zero card is hidden, kept in the DOM for the declared check that
 *  selects on it, and the row goes when every card is a zero. */
function StatCards({ stats }: { stats: Array<{ key: string; value: ReactNode; label: ReactNode; zero?: boolean }> }): ReactNode {
  const shown = stats.filter((stat) => !stat.zero).length;
  return (
    <div id="profile-stats" className={shown === stats.length ? STAT_GRID : SHOWN_GRID[Math.min(shown, 3)]}>
      {stats.map((stat) => (
        <div
          key={stat.key}
          data-profile-stat={stat.key}
          className={`${PLANE_CARD} px-2 py-3 text-center${stat.zero ? ' hidden' : ''}`}
        >
          <div className="text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{stat.value}</div>
          <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{stat.label}</div>
        </div>
      ))}
    </div>
  );
}

interface ActivityDay {
  key: string;
  label: ReactNode;
  spoken: string;
  heightPct: number;
  zero: boolean;
  today: boolean;
  peakLabel: string | null;
}

interface ActivityCardView {
  empty: boolean;
  /** Bars in place of the figures, while they are read. */
  pending?: boolean;
  canShare?: boolean;
  time?: string | null;
  apps?: ReactNode;
  appsLabel?: ReactNode;
  merged?: ReactNode;
  mergedLabel?: ReactNode;
  challenges?: string | null;
  challengesLabel?: string | null;
  days?: ActivityDay[];
}

// The plot's height for the busiest day, in px, under which a day's share is
// drawn. A data bar in --lit-ink, as a moving progress bar is: the card asks
// for nothing, so it does not wear the action accent.
const ACTIVITY_PLOT_PX = 64;

/** "This week" (#5626): your own time in apps, day by day. One series, so the
 *  title names it and there is no legend. Each day's words are in its `title`
 *  and for a screen reader; the busiest day's figure gives the bars a scale.
 *  #6464 adds the week's live changes and completed challenges, and the Share
 *  action that opens ./week-share-sheet.tsx. */
function ActivityCard({ activity }: { activity: ActivityCardView | null }): ReactNode {
  const t = useMessages('profile');
  if (!activity) return null;
  // While it is read, a sentence whose words are known is covered by its own
  // bar, so it wraps where the real one will.
  const words = (text: string): ReactNode => (activity.pending
    ? <span className="rounded box-decoration-clone bg-zinc-200/70 text-transparent dark:bg-zinc-800/70" aria-hidden="true">{text}</span>
    : text);
  const title = (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-[650] text-zinc-900 dark:text-zinc-100">{t('profile:activity.title')}</h2>
      {activity.canShare ? (
        <Button
          id="profile-activity-share"
          variant="neutral"
          size="sm"
          ink="neutral"
          onClick={() => Profile.showWeekShare()}
        >
          {t('profile:activity.share')}
        </Button>
      ) : null}
    </div>
  );
  if (activity.empty) {
    return (
      <section id="profile-activity" className={`${PLANE_CARD} p-4 mb-2`}>
        {title}
        <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">{words(t('profile:activity.empty'))}</p>
      </section>
    );
  }
  const days = activity.days || [];
  return (
    <section id="profile-activity" className={`${PLANE_CARD} p-4 mb-2`}>
      {title}
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
        {activity.time ? (
          <div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{activity.time}</div>
            <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{t('profile:activity.timeLabel')}</div>
          </div>
        ) : null}
        {activity.apps ? (
          <div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{activity.apps}</div>
            <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{activity.appsLabel}</div>
          </div>
        ) : null}
        {activity.merged ? (
          <div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{activity.merged}</div>
            <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{activity.mergedLabel}</div>
          </div>
        ) : null}
        {activity.challenges ? (
          <div>
            <div className="text-xl font-bold text-zinc-900 dark:text-zinc-100">{activity.challenges}</div>
            <div className="text-[0.8125rem] text-zinc-500 dark:text-zinc-400">{activity.challengesLabel}</div>
          </div>
        ) : null}
      </div>
      {days.length ? (
        <ul aria-label={t('profile:activity.chartLabel')} className="mt-3 flex gap-1.5 list-none p-0">
          {days.map((day) => (
            <li key={day.key} title={day.spoken} data-activity-day={day.key} className="flex-1 min-w-0 flex flex-col items-center">
              <span className="sr-only">{day.spoken}</span>
              <span aria-hidden="true" className="w-full h-[84px] flex flex-col items-center justify-end">
                {day.peakLabel ? (
                  <span className="mb-1 text-[11px] leading-none whitespace-nowrap text-zinc-500 dark:text-zinc-400">{day.peakLabel}</span>
                ) : null}
                {day.zero ? (
                  <span className="block w-full max-w-6 h-0.5 rounded-full bg-zinc-200 dark:bg-zinc-700" />
                ) : (
                  <span
                    className="block w-full max-w-6 rounded-t bg-[color:var(--lit-ink)]"
                    style={{ height: `${Math.round((day.heightPct * ACTIVITY_PLOT_PX) / 100)}px` }}
                  />
                )}
              </span>
              <span
                aria-hidden="true"
                className={day.today
                  ? 'mt-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100'
                  : 'mt-1.5 text-xs text-zinc-500 dark:text-zinc-400'}
              >
                {day.label}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">{words(t('profile:activity.note'))}</p>
    </section>
  );
}

/*
 * YOUR PAGE WHILE ITS READS ARE OUT.
 *
 * Your picture, name, bio and what is missing from your profile are the
 * account's, known before the page opens, so they are drawn at once with the
 * page's own parts. What the reads bring is drawn by those same parts with
 * grey bars for words and figures, so each stands where it will be. Only what
 * the first window shows: in one column the strip of figures and This week,
 * from lg the figures, Your impact and Preferences. Everything under them comes with
 * the reads. Every element here is one the browser styles again at each step
 * of the page's arrival, so what is out of sight is left out. A screen reader
 * hears one line that says the page is loading (ProfileRoot).
 *
 * The bars stand still. A pulse is drawn again with every frame while the page
 * is being built, and the words beside the bars are real.
 *
 * Until 26 Dec 2026 this was a page of small cards, drawn for an earlier Me:
 * the picture went from 56 to 84px wide (192px on a wide window) as it landed.
 */
const FIGURE = <SkeletonText className="h-5 w-8" aria-hidden="true" />;
const LABEL = <SkeletonText shape="muted" className="w-14" aria-hidden="true" />;

const PENDING_DAYS: ActivityDay[] = Array.from({ length: 7 }, (_, i) => ({
  key: String(i),
  label: <SkeletonText shape="muted" className="w-6" />,
  spoken: '',
  heightPct: 0,
  zero: true,
  today: false,
  peakLabel: null,
}));

/** The parts of your page the reads fill, as bars in the shape it had last time. */
function pendingParts(stats: Array<{ key: string }>, { figures, week }: YouShape, twoColumns: boolean) {
  // From lg this week's card stands under your projects, far below the window.
  const activity: ActivityCardView | null = twoColumns || week === 'none' ? null : {
    empty: week === 'empty',
    pending: true,
    apps: FIGURE,
    appsLabel: LABEL,
    merged: FIGURE,
    mergedLabel: LABEL,
    days: week === 'days' ? PENDING_DAYS : [],
  };
  return {
    stats: stats.map((stat, i) => ({ key: stat.key, value: FIGURE, label: LABEL, zero: i >= figures })),
    activity,
  };
}

const HISTORY_KIND = { changes: 'change', requests: 'request', votes: 'vote' } as const;

export function ProfileRoot(): ReactNode {
  const state = useStoreState(profileStore);
  // Subscribed before the view is built: its lines are read as it is.
  const t = useMessages('profile');
  const built: any = buildProfileView(state);
  // Set while your page's reads are out: which placeholders to draw, and how many.
  const pending = built.pending ? keptShape(state.user?.id) : null;
  const twoColumns = !!pending && typeof window !== 'undefined' && !!window.matchMedia?.(LARGE_QUERY).matches;
  const view = pending ? { ...built, ...pendingParts(built.stats, pending, twoColumns) } : built;
  // Under the first window in one column, so there it comes with the reads.
  const lower = !pending || twoColumns;
  // #7134: the page's section row is real tabs, and the tab that is up
  // decides the right column (./profile.js _readTab / showTab).
  const tab = state.tab || 'overview';
  const contributions = state.data?.summary?.contributions || [];
  const onHistoryTab = tab === 'changes' || tab === 'requests' || tab === 'votes';
  // The first child of both pages that can have it open, so it is one editor
  // whichever of them is drawn around it.
  const editor = (identity: any, publicControls: any): ReactNode => (state.sheetOpen ? (
    <ProfileEditSheet
      avatarUrl={identity.avatarUrl}
      username={identity.username}
      publicControls={publicControls}
      publicStatus={state.publicStatus}
      publishing={state.publishing}
      previewOpen={state.previewOpen}
      cropSource={state.cropSource}
      pendingPhoto={state.pendingAvatarUrl ? 'new' : state.pendingRemove ? 'removed' : null}
    />
  ) : null);

  // The placeholder a link was opened on (window.PagePlaceholder,
  // ../../head.html) goes as the page draws itself, its own loading parts or
  // what went wrong included.
  const drawn = view.kind !== 'empty';
  useIsomorphicLayoutEffect(() => {
    if (drawn) (window as any).PagePlaceholder?.drop?.('profile');
  }, [drawn]);

  if (view.kind === 'empty') return null;
  if (view.kind === 'loading') {
    // Another person's page is one card, in the one column it lands in.
    return (
      <SkeletonGroup label={t('profile:screen.loading')} className="animate-none lg:max-w-2xl lg:mx-auto">
        <PublicProfilePlaceholder other={view.other} />
      </SkeletonGroup>
    );
  }
  // signedOut is checked BEFORE error — see buildProfileView. A lapsed session
  // is a normal state, and the connection-error copy blames the network for it.
  if (view.kind === 'signedOut') {
    return (
      <div className="py-12 text-center lg:max-w-2xl lg:mx-auto">
        <div className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">
          {t('profile:signedOut.text')}
        </div>
        <a
          className={
            'inline-flex items-center justify-center px-4 min-h-[44px] rounded-lg '
            + 'bg-violet-600 hover:bg-violet-700 text-white text-sm font-medium'
          }
          href="#login"
        >
          {t('profile:signedOut.signIn')}
        </a>
      </div>
    );
  }
  if (view.kind === 'error') {
    // #7284: a profile that could not be read draws the same block every
    // failed load draws (Home's app list, Communities to join): the warning
    // mark, what happened, that trying again is safe, then Try again. It
    // covers the viewer's own profile and someone else's page; retry reads
    // whichever the address names. An editor opened while the page was being
    // read stays open over it, with what was typed in it.
    return (
      <>
        {editor(identityView(state), null)}
        <div className="lg:max-w-2xl lg:mx-auto">
          <AppsLoadError
            title={t('profile:screen.loadFailedTitle')}
            detail={t('profile:screen.loadFailedDetail')}
            rootAttrs={{ 'data-profile-load-error': '' }}
            onRetry={() => Profile.retry()}
          />
        </div>
      </>
    );
  }
  if (view.kind === 'publicNotFound') {
    return (
      <div className="text-sm text-zinc-500 py-12 text-center dark:text-zinc-400 lg:max-w-2xl lg:mx-auto">{t('profile:public.unavailable')}</div>
    );
  }
  if (view.kind === 'public') {
    // Another person's profile keeps the one column, at today's width.
    return (
      <div className="lg:max-w-2xl lg:mx-auto">
        <PublicProfileCard
          profile={view.profile}
          allowReport={view.allowReport}
          allowMessage={view.allowMessage}
          friendship={view.friendship}
        />
      </div>
    );
  }

  return (
    <>
      {editor(view.identity, view.publicControls)}
      {/* #3186: "Your feedback", the list `#profile?feedback` opens. */}
      {state.feedbackOpen ? <FeedbackSheet view={view.feedback} /> : null}
      {/* #2386: private to you, the Friends row's card (UI overhaul). */}
      {state.friendsOpen ? (
        <FriendsSheet
          view={view.friends ?? { loaded: false, incoming: [], friends: [], outgoing: [] }}
          pendingId={state.friendsPending ?? null}
          status={state.friendsStatus || ''}
        />
      ) : null}
      {/* #6446: the App allowance card, opened by the App slots row when no
          slot is free. */}
      {state.appSlotsOpen ? <AppSlotsSheet /> : null}
      {/* #6464: "Share your week", opened by the This week card's Share. */}
      {state.weekShareOpen ? (
        <WeekShareSheet items={view.weekShare.items} link={view.weekShare.link} />
      ) : null}
      {/*
          Two columns from lg (the navigation review): who you are on the
          left, with your Account group under it; Your work and Rewards on
          the right, spanning both rows. Below lg the three blocks stack in
          this same DOM order: card, stats, Your work, Rewards, Account,
          Settings. "Your work" (UI overhaul): Your changes, Your requests
          and Your votes, each a view of the Your work screen. "Rewards":
          Challenges & standings and Kudos. "Account": Friends and App
          slots. Admin & moderation and Sign out are buttons in the identity
          card, beside Edit profile. The native node / wallet / staking rows
          are in Settings (features/settings/account-rows.tsx);
          the Settings card under this ends the screen at every width (#5557).
          Your contributions, which closed the screen, is gone: Your changes
          lists every merged one.
      */}
      <div className="lg:grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:items-start">
        <div className="lg:col-start-1 lg:row-start-1">
          <IdentityCard
            key={`${state.user?.displayName || ''}:${state.user?.bio || ''}`}
            identity={view.identity}
            pending={pending}
            under={[view.stats.some((s: any) => !s.zero) && 'figs', view.completion && 'card', view.activity && 'week'].filter(Boolean).join(' ')}
            user={state.user}
          />
          <StatCards stats={view.stats} />
          {/* After the stat cards, never between them and the identity
              card: a declared check selects the two as adjacent siblings. */}
          <ProfileCompletion completion={view.completion ?? null} place="phone" />
          <ActivityCard activity={view.activity} />
        </div>
        <div id="profile-main" className="lg:col-start-2 lg:row-start-1 lg:row-span-2">
          {lower ? <ProfileSectionLinks tab={tab} /> : null}
          {onHistoryTab && lower ? <ProfileHistoryList kind={HISTORY_KIND[tab as keyof typeof HISTORY_KIND]} /> : null}
          {tab === 'activity' && !pending ? <ProfileRecentActivity changes={contributions} limit={5} empty /> : null}
          {!onHistoryTab && tab !== 'activity' && pending && lower ? <ImpactPlaceholder /> : null}
          {!onHistoryTab && tab !== 'activity' && !pending ? (
            <>
              <ImpactCard impact={view.impact ?? null} />
              <ProfileLiveProjects projects={state.data?.summary?.projects || []} />
              <ProfileRecentActivity changes={contributions} />
              <WorkPanel rows={view.rows} />
              <RewardsPanel rows={view.rows} />
            </>
          ) : null}
        </div>
        <div className="lg:col-start-1 lg:row-start-2">
          <ProfileCompletion completion={view.completion ?? null} place="wide" />
          {!pending ? <ProfilePreferences /> : lower ? <PreferencesPlaceholder /> : null}
          {pending ? null : <AccountPanel rows={view.rows} />}
          {pending ? null : <SettingsPanel />}
        </div>
      </div>
      {pending ? <div className="sr-only" role="status">{t('profile:screen.loading')}</div> : null}
    </>
  );
}

