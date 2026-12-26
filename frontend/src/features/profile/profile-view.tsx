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

import { type ReactNode, useState } from 'react';

import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/feed';
import { PLANE_CARD } from '@/components/ui/grouped-list';
import { CheckIcon, PencilSquareIcon, SignOutIcon } from '@/components/ui/icons';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useMessages } from '../../lib/i18n/react';
import { PageShape } from '../page-outline/outlines';
import { useStoreState } from '../../lib/use-store-state';
import { AppsLoadError } from '../apps/load-error';
import {
  buildProfileView,
  profileStore,
} from './profile-store.js';
import { Profile } from './profile.js';
import { ensureSettings } from '../settings/facade.js';
import { KUDOS_PARKED } from '../leaderboard/kudos-parked';
import { ProfilePreferences, ProfileSectionLinks } from './profile-preferences';
import { ProfileHistoryList } from './profile-history-list';
import { ProfileRecentActivity } from './profile-recent-activity';
import { ProfileLiveProjects } from './profile-live-projects';
import { ImpactCard } from './profile-impact';
import { ProfileCompletion } from './profile-completion';
import { InlineBioEdit, InlineNameEdit } from './identity-inline-edit';
import { AccountPanel, AdminConsoleLink, RewardsPanel, SettingsPanel, WorkPanel } from './account-panel';
import { AppSlotsSheet } from './app-slots-sheet';
import { FeedbackSheet } from './feedback-sheet';
import { FriendsSheet } from './friends-sheet';
import { bannerKey, DEFAULT_PROFILE_BANNER } from './banners';
import { ProfileEditSheet } from './profile-edit-sheet';
import { PublicProfileCard } from './public-profile-card';
import { WeekShareSheet } from './week-share-sheet';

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
function IdentityCard({ identity, user }: { identity: any; user?: any }): ReactNode {
  const t = useMessages('profile');
  // #7156: which of the two fields is open, if either. One at a time, so a
  // save never sends a half-edited second field; opening one closes the other.
  const [editing, setEditing] = useState<'name' | 'bio' | null>(null);
  return (
    <div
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
        onOpen={() => setEditing('bio')}
        onClose={() => setEditing(null)}
      />
            {identity.about ? <p className="profile-id-about">{identity.about}</p> : null}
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
const STAT_COUNT = KUDOS_PARKED ? 2 : 3;
// Y03: as many columns as cards still shown once the zeros are hidden.
const SHOWN_GRID = ['hidden', 'grid grid-cols-1 gap-2 mb-2', 'grid grid-cols-2 gap-2 mb-2', 'grid grid-cols-3 gap-2 mb-2'];

/** The three stat cards (the prototype's `.stat`): merged, kudos, challenges.
 *  Numbers the Me screen never had until GET /api/me/summary added them up.
 *  Y03: a zero card is hidden, kept in the DOM for the declared check that
 *  selects on it, and the row goes when every card is a zero. */
function StatCards({ stats }: { stats: Array<{ key: string; value: string; label: string; zero?: boolean }> }): ReactNode {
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
  label: string;
  spoken: string;
  heightPct: number;
  zero: boolean;
  today: boolean;
  peakLabel: string | null;
}

interface ActivityCardView {
  empty: boolean;
  canShare?: boolean;
  time?: string | null;
  apps?: string | null;
  appsLabel?: string;
  merged?: string | null;
  mergedLabel?: string | null;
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
        <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">{t('profile:activity.empty')}</p>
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
      <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">{t('profile:activity.note')}</p>
    </section>
  );
}

/**
 * The profile's loading state, at the SCREEN's own shape.
 *
 * It was the words "Loading profile…" centred in an otherwise empty screen.
 * What arrives now is the regrouped Me: the profile card, three stat cards,
 * the three "Your work" rows and the row groups after them, and this stands
 * in for each at its own geometry — the card's `rounded-2xl p-4` face with
 * the 56px avatar, a name and a facts line, and the Edit button's shape at
 * its right end (leaving it out would let the name line run to an edge the
 * real card never reaches); three short cards in a row; and lists of rows
 * with a leading tile and two lines of text. The skeleton takes the two-
 * column grid the loaded page uses (below lg it is the same single column),
 * so the page does not jump when the data arrives.
 */
const PB = 'inline-block max-w-full rounded bg-zinc-200 align-top dark:bg-zinc-800';
const PS = 'inline-block max-w-full rounded bg-zinc-200/70 align-top dark:bg-zinc-800/70';
const nb = '\u00a0';
/** PROTOTYPE: your page's head as it lands: a face beside the name and bio, the two buttons, the figures, then cards. */
function OwnProfileOutline(): ReactNode {
  const t = useMessages('profile');
  return (
    <SkeletonGroup label={t('profile:screen.loading')}>
      <PageShape page="you" />
      <div data-own-profile-outline="" className="relative po-phone" style={{ minHeight: 700 }}>
        <span className="absolute start-0 top-1 h-[84px] w-[84px] rounded-full bg-zinc-200 dark:bg-zinc-800" />
        <div style={{ paddingInlineStart: 103, paddingTop: 2 }}>
          <div className="text-[23px] leading-7"><span className={`${PB} w-48`}>{nb}</span></div>
          <div className="mt-1 text-[14px] leading-5"><span className={`${PS} w-28`}>{nb}</span></div>
          <div className="mt-2 text-[15px] leading-[22px]"><span className={`${PS} w-full`}>{nb}</span><br /><span className={`${PS} w-4/5`}>{nb}</span></div>
          <div className="mt-6 text-[13px] leading-5"><span className={`${PS} w-3/4`}>{nb}</span><br /><span className={`${PS} w-1/2`}>{nb}</span></div>
        </div>
        <div className="mt-6 flex gap-2"><span className="h-11 w-[147px] rounded-full bg-zinc-200 dark:bg-zinc-800" /><span className="h-11 w-11 rounded-full bg-zinc-200 dark:bg-zinc-800" /></div>
        <div className="mt-6 grid grid-cols-2">
          {[0, 1].map((i) => <div key={i} className="flex flex-col items-center py-3"><span className={`${PB} w-8 text-[22px] leading-7`}>{nb}</span><span className={`${PS} mt-1 w-14 text-xs leading-4`}>{nb}</span></div>)}
        </div>
        {[136, 162, 220].map((h, i) => <div key={i} className={`${PLANE_CARD} mt-6 p-5`} style={{ height: h }}><span className={`${PB} w-28 text-[17px] leading-6`}>{nb}</span><br /><span className={`${PS} mt-4 w-3/4 text-sm leading-5`}>{nb}</span></div>)}
      </div>
    </SkeletonGroup>
  );
}

/** PROTOTYPE: another person's page is one card: a cover, a face, a name and two buttons. */
function PersonOutline(): ReactNode {
  const t = useMessages('profile');
  return (
    <SkeletonGroup label={t('profile:screen.loading')}>
      <PageShape page="person" />
      <div className={`${PLANE_CARD} overflow-hidden po-phone`} data-person-outline="">
        <div className="h-[86px] bg-zinc-200/70 dark:bg-zinc-800/70" />
        <div className="flex gap-4 p-5">
          <span className="h-20 w-20 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />
          <div className="min-w-0 flex-1">
            <div className="text-[21px] leading-7"><span className={`${PB} w-5/6`}>{nb}</span></div>
            <div className="mt-1 text-[13px] leading-5"><span className={`${PS} w-2/3`}>{nb}</span></div>
            <span className="mt-4 block h-8 w-24 rounded-full bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <span className="h-9 w-20 shrink-0 rounded-full bg-zinc-200 dark:bg-zinc-800" />
        </div>
      </div>
    </SkeletonGroup>
  );
}

export function ProfileSkeleton(): ReactNode {
  const t = useMessages('profile');
  return (
    <SkeletonGroup label={t('profile:screen.loading')}>
      <div className="lg:grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:items-start">
        <div className="lg:col-start-1 lg:row-start-1">
          <div className={`${PLANE_CARD} p-4 mb-3`}>
            <div className="flex items-center gap-3">
              <Skeleton shape="circle" className="w-14 h-14" />
              <div className="flex-1 min-w-0">
                <Skeleton className="w-40 h-4" />
                <Skeleton shape="muted" className="mt-2 w-48" />
              </div>
              <Skeleton shape="block" className="w-24 h-8 rounded-full" />
            </div>
          </div>
          {/* The three stat cards: a figure over its label. */}
          <div className={STAT_GRID}>
            {Array.from({ length: STAT_COUNT }, (_, i) => (
              <div key={i} className={`${PLANE_CARD} px-2 py-3 flex flex-col items-center`}>
                <Skeleton shape="block" className="w-8 h-6" />
                <Skeleton shape="muted" className="mt-1.5 w-14" />
              </div>
            ))}
          </div>
          {/* This week: its title, two figures and the plot. */}
          <div className={`${PLANE_CARD} p-4 mb-2`}>
            <Skeleton className="w-20 h-4" />
            <div className="mt-3 flex gap-6">
              <Skeleton shape="block" className="w-16 h-6" />
              <Skeleton shape="block" className="w-12 h-6" />
            </div>
            <Skeleton shape="block" className="mt-3 w-full h-24" />
          </div>
        </div>
        {/* Your work, then Rewards: the right column's rows. */}
        <div className="lg:col-start-2 lg:row-start-1 lg:row-span-2">
          {[3, KUDOS_PARKED ? 1 : 2].map((count, group) => (
            <div key={group} className={`mt-8 ${PLANE_CARD}`}>
              {Array.from({ length: count }, (_, i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-3.5">
                  <Skeleton shape="block" className="w-11 h-11 rounded-xl" />
                  <div className="flex-1 min-w-0">
                    <Skeleton className={i % 2 ? 'w-28' : 'w-40'} />
                    <Skeleton shape="muted" className="mt-2 w-48" />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        {/* Account: the two rows under the stats on the left. */}
        <div className="lg:col-start-1 lg:row-start-2">
          <div className={`mt-8 ${PLANE_CARD}`}>
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3.5">
                <Skeleton shape="block" className="w-11 h-11 rounded-xl" />
                <div className="flex-1 min-w-0">
                  <Skeleton className={i % 2 ? 'w-28' : 'w-40'} />
                  <Skeleton shape="muted" className="mt-2 w-48" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonGroup>
  );
}

const HISTORY_KIND = { changes: 'change', requests: 'request', votes: 'vote' } as const;

export function ProfileRoot(): ReactNode {
  const state = useStoreState(profileStore);
  // Subscribed before the view is built: its lines are read as it is.
  const t = useMessages('profile');
  const view = buildProfileView(state);
  // #7134: the page's section row is real tabs, and the tab that is up
  // decides the right column (./profile.js _readTab / showTab).
  const tab = state.tab || 'overview';
  const contributions = state.data?.summary?.contributions || [];
  const onHistoryTab = tab === 'changes' || tab === 'requests' || tab === 'votes';

  if (view.kind === 'empty') return null;
  if (view.kind === 'loading') return /^#profile\/./.test(window.location.hash) ? <PersonOutline /> : <OwnProfileOutline />;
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
    // whichever the address names.
    return (
      <div className="lg:max-w-2xl lg:mx-auto">
        <AppsLoadError
          title={t('profile:screen.loadFailedTitle')}
          detail={t('profile:screen.loadFailedDetail')}
          rootAttrs={{ 'data-profile-load-error': '' }}
          onRetry={() => Profile.retry()}
        />
      </div>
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
      {state.sheetOpen ? (
        <ProfileEditSheet
          avatarUrl={view.identity.avatarUrl}
          username={view.identity.username}
          publicControls={view.publicControls}
          publicStatus={state.publicStatus}
          publishing={state.publishing}
          previewOpen={state.previewOpen}
          cropSource={state.cropSource}
          pendingPhoto={state.pendingAvatarUrl ? 'new' : state.pendingRemove ? 'removed' : null}
        />
      ) : null}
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
            user={state.user}
          />
          <StatCards stats={view.stats} />
          {/* After the stat cards, never between them and the identity
              card: a declared check selects the two as adjacent siblings. */}
          <ProfileCompletion completion={view.completion ?? null} place="phone" />
          <ActivityCard activity={view.activity} />
        </div>
        <div id="profile-main" className="lg:col-start-2 lg:row-start-1 lg:row-span-2">
          <ProfileSectionLinks tab={tab} />
          {onHistoryTab ? <ProfileHistoryList kind={HISTORY_KIND[tab as keyof typeof HISTORY_KIND]} /> : null}
          {tab === 'activity' ? <ProfileRecentActivity changes={contributions} limit={5} empty /> : null}
          {!onHistoryTab && tab !== 'activity' ? (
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
          <ProfilePreferences />
          <AccountPanel rows={view.rows} />
          <SettingsPanel />
        </div>
      </div>
    </>
  );
}

