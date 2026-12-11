/**
 * Profile's lists of rows (UI overhaul, regrouped by the navigation review):
 * "Your work", then "Rewards" and "Account" side by side with it on a wide
 * window, and a Settings card of its own at the foot.
 *
 * ── Your work ──────────────────────────────────────────────────────────
 *
 * Your record of what you did here, one row each, every one a door to the
 * Homeroom bot tab's History on that kind of work (5 Nov 2026: it was the
 * Your work screen, which listed the same things by authorship alone):
 *
 *   Your changes    "12 merged · 2 in progress". It was "Your proposals"
 *                   (#5310), and it took the Communities tab's "What you are
 *                   working on".
 *   Your requests   "2 open · 1 done": what you asked for, from the Ask for a
 *                   change dialog or a board. It was "Your feedback" (#3186),
 *                   a card over this screen that listed only the dialog's.
 *   Your feedback   "6 sent · 4 counted": the sheet the feedback challenge's
 *                   "See your feedback" link opens, reachable from here at any
 *                   time (#6452).
 *   Your votes      "Latest: …": what you voted on. It was a filter of Kudos ›
 *                   My history.
 *
 * ── Rewards ────────────────────────────────────────────────────────────
 *
 * Challenges & standings and Kudos, the two rows about how you are doing,
 * each with a line that says what is behind it. They were the head of the
 * old "More" list, mixed in with app slots, friends and settings; the
 * navigation review split them out under their own heading.
 *
 * ── Account ────────────────────────────────────────────────────────────
 *
 * Friends and App slots, the rows about the account itself. App slots (#3250)
 * is the one place the allowance shows outside the create dialog, so a "your
 * app quota changed" notice has somewhere to point: "1 app slot free of 2",
 * from the session's allowance store (#6466). A plain click always opens the
 * App allowance card (./app-slots-sheet.tsx), at its own address,
 * `#profile?slots`, so the row says how much room is left and offers
 * "Request more"; a modified click keeps that address (#6446). Projects are
 * made from Home. Friends
 * was a section of its own under these rows (#2386); it is a row now, with
 * the one number it is allowed ("1 request waiting": friends themselves are
 * never counted), and it opens the same section as a card over this screen
 * (./friends-sheet.tsx), at its own address, `#profile?friends`. "Your contributions", the newest
 * merged changes under everything, is gone: Your changes lists them all.
 *
 * ── Settings ───────────────────────────────────────────────────────────
 *
 * The card at the foot gets you from your own page to the settings about
 * you, at every width (#5557): Profile opens the Edit profile sheet right
 * here (the same sheet the card at the top opens, by `#profile?edit`), and
 * Settings opens Settings at its top. Notifications is not repeated here
 * (#7226): the Preferences card at the top of the screen is its row, and
 * opens Settings' Notifications page. Wherever the sidebar shows its
 * gear (from 768px, features/nav/tab-bar.tsx with app.css's media query),
 * both entrances sit side by side; on a phone the card is the only one.
 * Its own card at the foot, because GroupedList's separators are
 * `:not(:last-child)` and a row hidden inside the Account card would leave
 * a stray hairline behind. The native node / wallet / staking rows and Log
 * out are in Settings (features/settings/account-rows.tsx).
 *
 * ── Admin (admins only) ────────────────────────────────────────────────
 *
 * Admin & moderation came back here from Settings in #5281: the console is
 * a place an admin goes, not one of their settings. It is AdminConsoleLink,
 * a button at the head of Me beside Edit profile.
 *
 * ── How the rows got here ──────────────────────────────────────────────
 *
 * #1431 put Settings and Admin & moderation on Profile, because the drawer it
 * retired was their only entrance and Profile was the nearest screen that is
 * about the VIEWER rather than about an app. #1443 moved them into the app
 * chip's menu, on the rule that the menu lists every destination with its own
 * page. #2718 took that rule apart — the tab bar carries the platform's
 * places now — and put Challenges, Settings and the Admin console back here as
 * rows, with the native node, wallet and staking readouts and Log out under
 * them. The navigation prototype's Me then moved everything else the account
 * group held inside Settings (features/settings/account-rows.tsx).
 *
 * The row ids are the ones they have always had, because dapp.json's checks
 * and the home tour select on them: #profile-row-challenges still leads to
 * #leaderboard/challenges, #profile-row-settings to #settings, and the Your
 * work rows keep the ids of the rows they grew from (#profile-row-proposals,
 * #profile-row-feedback).
 *
 * Real anchors, not buttons: cmd/ctrl-click, middle-click, "open in new tab",
 * the context menu and drag-to-bookmark are the browser's to give, and only an
 * anchor with an href gets them. Friends, Your feedback and the Edit profile
 * row have a handler: a plain click opens their card in place, and every
 * modified click keeps the browser's behaviour on its address.
 *
 * Nothing here is in the prerendered shell: ProfileRoot returns null until its
 * store has data, so the admin flag read below cannot disagree with a first
 * render.
 */

import { type ReactNode } from 'react';

import { GroupedList, ListRow, SectionHeader } from '@/components/ui/grouped-list';
import { IconTile } from '@/components/ui/icon-tile';
import { Skeleton } from '@/components/ui/skeleton';
import { AppWindowIcon, BallotIcon, ChatIcon, CogIcon, HandRaisedIcon, LightBulbIcon, ShieldCheckIcon, ThumbsUpIcon, TrophyIcon, UserGroupIcon, UserPenIcon } from '@/components/ui/icons';
import { useMessages } from '../../lib/i18n/react';
import { useStoreState } from '../../lib/use-store-state';
import { useVisibility } from '../../lib/visibility-store';
import { walletSheetStore } from '../header/wallet-sheet-store';
import { appSlotsLine, useAppAllowance } from '../dialogs/app-allowance';
import { Profile } from './profile.js';
import { KUDOS_PARKED } from '../leaderboard/kudos-parked';

/** The rows' two lines are the primitive's, a size down, as the prototype sets them. */
const TITLE = 'text-base font-semibold';
const SUBTITLE = 'text-[0.8125rem]';

type ProfileRows = {
  challenges: string | null;
  kudos: string | null;
  changes?: string | null;
  requests?: string | null;
  requestsPending?: boolean;
  feedback?: string | null;
  votes?: string | null;
  friends?: string | null;
};

/**
 * A row's second line whose words are still on their way: a muted bar at
 * the line's own height (ListRow's subtitle is 1.1875rem leading on a phone,
 * 1.125rem from 768px), so the row
 * is already the height it will be and nothing under it moves when they
 * land. Your requests' counts come after the rest of Profile (profile.js
 * _load).
 */
function PendingLine({ label }: { label: string }): ReactNode {
  return (
    <div className="flex h-[1.1875rem] md:h-[1.125rem] items-center">
      <span className="sr-only">{label}</span>
      <Skeleton shape="muted" className="w-32 animate-pulse" aria-hidden="true" />
    </div>
  );
}

/** A plain click that the row takes for itself; anything modified is the browser's. */
function plainClick(event: { defaultPrevented: boolean; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return !(event.defaultPrevented || event.button !== 0
    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

export function WorkPanel({ rows }: { rows: ProfileRows }): ReactNode {
  const t = useMessages('profile');
  return (
    <section id="profile-work" className="mt-2">
      {/* The right column's first label: `lg:pt-0` lines it up with the top
          of the profile card beside it. */}
      <SectionHeader className="lg:pt-0">{t('profile:work.heading')}</SectionHeader>
      <GroupedList className="mx-0" tone="plane">
        <ListRow
          as="a"
          id="profile-row-proposals"
          href="#workshop/history?kind=change"
          leading={<IconTile size="sm"><BallotIcon /></IconTile>}
          title={t('profile:work.changes.title')}
          titleClassName={TITLE}
          subtitle={rows.changes || t('profile:work.changes.hint')}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          id="profile-row-feedback"
          href="#workshop/history?kind=request"
          leading={<IconTile size="sm"><ChatIcon /></IconTile>}
          title={t('profile:work.requests.title')}
          titleClassName={TITLE}
          subtitle={rows.requests
            || (rows.requestsPending
              ? <PendingLine label={t('profile:work.requests.counting')} />
              : t('profile:work.requests.hint'))}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          id="profile-row-feedback-history"
          href="#profile?feedback"
          onClick={(event) => {
            if (!plainClick(event)) return;
            event.preventDefault();
            Profile.showFeedback();
          }}
          leading={<IconTile size="sm"><LightBulbIcon /></IconTile>}
          title={t('profile:work.feedback.title')}
          titleClassName={TITLE}
          subtitle={rows.feedback || t('profile:work.feedback.hint')}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          id="profile-row-votes"
          href="#workshop/history?kind=vote"
          leading={<IconTile size="sm"><HandRaisedIcon /></IconTile>}
          title={t('profile:work.votes.title')}
          titleClassName={TITLE}
          subtitle={rows.votes || t('profile:work.votes.hint')}
          subtitleClassName={SUBTITLE}
        />
      </GroupedList>
    </section>
  );
}

export function RewardsPanel({ rows }: {
  rows: ProfileRows;
}): ReactNode {
  const t = useMessages('profile');
  return (
    <section id="profile-rewards" className="mt-2">
      <SectionHeader>{t('profile:rewards.heading')}</SectionHeader>
      <GroupedList className="mx-0" tone="plane">
        <ListRow
          as="a"
          id="profile-row-challenges"
          href="#leaderboard/challenges"
          leading={<IconTile size="sm"><TrophyIcon /></IconTile>}
          title={t('profile:more.challenges.title')}
          titleClassName={TITLE}
          subtitle={rows.challenges || t('profile:more.challenges.hint')}
          subtitleClassName={SUBTITLE}
        />
        {/* #5249: no Kudos row while kudos is parked (../leaderboard/kudos-parked.ts). */}
        {KUDOS_PARKED ? null : (
          <ListRow
            as="a"
            id="profile-row-kudos"
            href="#leaderboard/kudos"
            leading={<IconTile size="sm"><ThumbsUpIcon /></IconTile>}
            title={t('profile:more.kudos.title')}
            titleClassName={TITLE}
            // The number is the stat card's at the top of the screen; the row
            // says what is behind it.
            subtitle={t('profile:more.kudos.hint')}
            subtitleClassName={SUBTITLE}
          />
        )}
      </GroupedList>
    </section>
  );
}

export function AccountPanel({ rows }: {
  rows: ProfileRows;
}): ReactNode {
  const allowance = useAppAllowance();
  const slotsLine = appSlotsLine(allowance.quota, allowance.requestedAt as string | null);
  const unlimited = !!allowance.quota && allowance.quota.limit === null;
  const t = useMessages('profile');
  return (
    <section id="profile-account" className="mt-2">
      <SectionHeader>{t('profile:account.heading')}</SectionHeader>
      <GroupedList className="mx-0" tone="plane">
        <ListRow
          as="a"
          id="profile-row-friends"
          href="#profile?friends"
          onClick={(event) => {
            if (!plainClick(event)) return;
            event.preventDefault();
            Profile.showFriends();
          }}
          leading={<IconTile size="sm"><UserGroupIcon /></IconTile>}
          title={t('profile:more.friends.title')}
          titleClassName={TITLE}
          subtitle={rows.friends || t('profile:more.friends.hint')}
          subtitleClassName={SUBTITLE}
        />
        {!unlimited ? (<ListRow
          as="a"
          id="profile-row-app-slots"
          href="#profile?slots"
          onClick={(event) => {
            if (!plainClick(event)) return;
            event.preventDefault();
            // #6466: the row says how much room there is and opens the
            // allowance card, which offers "Request more". Projects are made
            // from Home, never from here.
            Profile.showAppSlots();
          }}
          leading={<IconTile size="sm"><AppWindowIcon /></IconTile>}
          title={t('profile:more.appSlots.title')}
          titleClassName={TITLE}
          subtitle={slotsLine || t('profile:more.appSlots.hint')}
          subtitleClassName={SUBTITLE}
        />) : (
          // Phone review #125 (23 Nov 2026): with no limit there is nothing
          // to request, and the card only said the row's own line again under
          // a second name. The row says it and opens nothing.
          <ListRow
            id="profile-row-app-slots"
            leading={<IconTile size="sm"><AppWindowIcon /></IconTile>}
            title={t('profile:more.appSlots.title')}
            titleClassName={TITLE}
            subtitle={slotsLine}
            subtitleClassName={SUBTITLE}
            chevron={false}
          />
        )}
      </GroupedList>
    </section>
  );
}

export function SettingsPanel(): ReactNode {
  // The wallet is a Settings row only in the native app (its store reveals
  // it with the bridge's capability), so the line names it only there. The
  // admin console is not in Settings any more (#5281); it is AdminConsoleLink below.
  const wallet = (useStoreState(walletSheetStore) as { visible: boolean }).visible;
  const t = useMessages('profile');
  const settingsLine = wallet ? t('profile:more.settings.hintWallet') : t('profile:more.settings.hint');
  return (
    // Shown at every width (#5557): the sidebar's gear is a second entrance
    // from 768px (tab-bar.tsx with app.css's media query), not a reason to
    // hide the rows that say what is in there.
    <section id="profile-settings" className="mt-2">
      <SectionHeader>{t('profile:settings.heading')}</SectionHeader>
      <GroupedList className="mx-0" tone="plane">
        <ListRow
          as="a"
          id="profile-row-profile"
          href="#profile?edit"
          onClick={(event) => {
            if (!plainClick(event)) return;
            event.preventDefault();
            Profile.showEditSheet();
          }}
          leading={<IconTile size="sm"><UserPenIcon /></IconTile>}
          title={t('profile:settings.profile.title')}
          titleClassName={TITLE}
          subtitle={t('profile:settings.profile.hint')}
          subtitleClassName={SUBTITLE}
        />
        <ListRow
          as="a"
          id="profile-row-settings"
          href="#settings"
          leading={<IconTile size="sm"><CogIcon /></IconTile>}
          title={t('profile:more.settings.title')}
          titleClassName={TITLE}
          subtitle={settingsLine}
          subtitleClassName={SUBTITLE}
        />
      </GroupedList>
    </section>
  );
}

/**
 * Admin & moderation, for admins only (#5281). It was a row at the foot of
 * Settings' menu, where it sat among a person's own preferences and made the
 * phone's list one row longer; the console is a PLACE, so it is a way in on
 * Me, the screen about you, on both layouts (the sidebar's gear is
 * Settings', and nothing else in the sidebar is a destination for one role).
 * It was a card of its own at the foot of Me until 26 Nov 2026; it is a
 * button at the head now, beside Edit profile (profile-view.tsx,
 * `#profile-id-actions`), where an admin finds it without scrolling.
 *
 * A CAPABILITY, published rather than fetched: App.renderAdminButton in
 * public/js/app.js writes it after the session resolves. View-only admins
 * carry it too, which is right: moderation is most of what they do there.
 * Not rendered at all without it, rather than rendered hidden, so its words
 * never reach a find-in-page; ProfileRoot renders nothing until its store has
 * data, so the flag cannot disagree with a first render.
 */
export function AdminConsoleLink(): ReactNode {
  const isAdmin = useVisibility('switcher-row-admin', false);
  const t = useMessages('profile');
  if (!isAdmin) return null;
  return (
    <a id="profile-admin-btn" href="#admin" className="one-btn one-btn-2">
      <ShieldCheckIcon aria-hidden="true" />
      {t('profile:admin.console.title')}
    </a>
  );
}
