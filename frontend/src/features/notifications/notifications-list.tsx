/**
 * The pinned Saved + Invites sections of the Notifications screen — what is
 * left of the bell drawer's contents (#1191 slice 6, conversion 2) after the
 * Streamlined Concept moved the notification list to its own screen. The
 * history below is kept because the descriptor seam it explains still holds.
 *
 * ── What changed, and what deliberately did not ────────────────────────
 *
 * ./notifications.js used to build all three by `innerHTML` and then wire the
 * handlers back on with four `querySelectorAll` sweeps. It now computes a
 * descriptor tree (`rowView` / `savedView` / `inviteView`) and pushes it into
 * ./notifications-store.js; this file is the only writer of the DOM below
 * #notifications-saved and #notifications-invites. (The rows themselves are
 * ./notifications-screen.tsx's — see the header note above.)
 *
 * The markup is like-for-like: same class strings, same `data-notif-id` /
 * `data-invite-app` attributes. They stay because they are how the rows were
 * addressed.
 *
 * ── The list is flat (#1385) ───────────────────────────────────────────
 *
 * `Group` and its `data-group-toggle` / `data-group-markread` /
 * `data-group-showmore` chrome are gone, and so is the heavier between-apps
 * divider that separated one app's entry from the next: with rows interleaved
 * in arrival order there are no app runs left for it to sit between, and every
 * row already carries its own `border-b`. `list` is now a flat array of row
 * descriptors — see ./notifications-store.js.
 *
 * What replaced the per-group "Show more" is one pager at the FOOT of the list.
 * It is not the same control moved: the group one revealed already-fetched
 * leaves that the collapsed header was hiding, and only reached the network
 * once it ran out. Nothing is hidden in a flat list, so this one is purely the
 * network call.
 *
 * The `Row` component this file used to export as `NotificationRow` went to
 * the screen with the list it drew; what is left here is the two PINNED
 * sections, which have their own row shapes.
 *
 * ── Each pinned row sits in a React-owned slot ────────────────────────
 *
 * On touch each row hands its inner row node (never the slot — the node
 * React places among its siblings in #notifications-saved /
 * #notifications-invites) to PlatformUI.swipeActions from an effect, and the
 * effect DETACHES. The kit wraps the node it is handed in a `.un-swipe`
 * container it inserts in its place, so a row that React owned directly
 * would leave React removing it from a parent it is no longer in: Unsave
 * would throw NotFoundError, the island boundary would escalate, and the
 * whole tree would drop while the sheet stayed painted — a sheet where
 * nothing answers a tap (#5309). ScreenRow in ./notifications-sheet.tsx
 * describes the same failure at length; the slot and the detach cleanup
 * here are its pattern. The hairline between consecutive rows follows the
 * slot's place in the list rather than the row's (app.css).
 *
 * ── stopPropagation, everywhere ────────────────────────────────────────
 *
 * Every handler here stops the click. That is not defensive habit: each of
 * these actions re-renders its section, React unmounts the clicked node
 * before the event finishes bubbling, and any document-level outside-click
 * handler would then see a target outside the surface and dismiss it under
 * the user. This is the same reason the imperative version passed
 * `e.stopPropagation()` to all four sweeps.
 *
 * ── Initial render ─────────────────────────────────────────────────────
 *
 * `saved: null` / `invites: null` render nothing, which is exactly the markup
 * the hand-written shell shipped. The SSG pass in
 * frontend/scripts/build-shell.mjs prerenders this island in Node, so anything
 * else here would be a hydration mismatch — and a console error on any route
 * fails proposal checks.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { PersonAvatar } from '@/components/ui/feed';
import { BookmarkSolidIcon } from '@/components/ui/icons';


import { RichMessage, useMessages } from '../../lib/i18n/react';
import { useKeepRoom } from '../../lib/kept-room';
import { useStoreState } from '../../lib/use-store-state';
import { notificationsStore } from './notifications-store.js';

type Segment = { t: 'who' | 'strong' | 'text'; v: string };

export type NotificationRowView = {
  id: number;
  unread: boolean;
  unreadCls: string;
  time: string;
  mb: boolean;
  metaFlex: boolean;
  wrap: boolean;
  icon: string | null;
  /** The kind line: "New proposal", "Session finished", a conversation. */
  label: string;
  /** The subject line. EMPTY when the label is the whole of the row's copy. */
  segments: Segment[];
  /**
   * #3227: a short line that explains the kind itself, under the subject.
   * Only the kudos row carries one; it wraps rather than truncates.
   */
  note?: string;
  /**
   * #1688: a row's own button, beside the tap that opens the thing — "Still
   * yes" on a re-confirm ask. Absent on every other row.
   */
  actions?: { key: string; label: string; primary?: boolean }[];
};

/**
 * #4769: the pinned section holds two kinds of save now, so SavedView is a
 * union on `type`. The message half is what it always was; the notification
 * half is the feed row's own data (`rowView`'s glyph, kind line and
 * subject), plus the save time — the section shows when the user pinned it,
 * not when it arrived.
 */
type SavedMessageView = {
  type: 'message';
  messageId: number;
  /** The app the message was posted in — '' for a conversation save. */
  slug: string;
  /**
   * The conversation it was posted in — 0 for an app-chat save. Exactly one
   * of this and `slug` is set, and which one is what the controller routes
   * and unsaves on; the row itself renders both kinds identically.
   */
  conversationId: number;
  who: string;
  /** The author's username, bare; '' for a message the platform wrote. */
  author: string;
  /** Where it was said: the app's name, or the conversation's. '' when
   *  unknown: `line` then says "a conversation" or "an app" itself. */
  appName: string;
  /** The first line's message id (`notifications:saved.line.*`). */
  line: string;
  time: string;
  timeTitle?: string;
  text: string;
};

type SavedNotificationView = {
  type: 'notification';
  /** The notification's id — the tap's routing and the unsave key on it. */
  id: number;
  /** The feed row's glyph, for the tile; null falls back to the bookmark. */
  icon: string | null;
  /** The kind line, as the feed row prints it (rowView's `label`). */
  label: string;
  /** The subject, as the feed row drew it (rowView's `segments`). */
  segments: Segment[];
  time: string;
  timeTitle?: string;
};

type SavedView = SavedMessageView | SavedNotificationView;

type InviteView = {
  appId: number;
  slug: string;
  kind: string;
  icon: string;
  who: string;
  /** The inviter's username, bare; '' when unknown. */
  inviter: string;
  /** The sentence's message id (`notifications:invite.line.*`). */
  line: string;
  /** The project's name; '' when unknown. */
  appName: string;
  /** The inviter's own words, sent with the invite ('' for none). */
  note?: string;
  /** "2 people are in it", or '' (an approver invite, or nobody counted). */
  members?: string;
  time: string;
  timeTitle?: string;
};

// The controller is a classic-script-shaped global; this island reads it the
// same way app.js does rather than importing it, because ./notifications.js
// must stay import-free (see ./notifications-store.js).
function controller(): any {
  return (typeof window !== 'undefined' ? (window as any).Notifications : null) || null;
}

function kit(): any {
  return (typeof window !== 'undefined' ? (window as any).PlatformUI : null) || null;
}


/**
 * One saved message (#1280). Clicking the body opens the message where it
 * lives; the Unsave button — and, on touch, a swipe action carrying the same
 * thing — is the "or there" half of "until unsaved in the message / there".
 *
 * Unsave is a plain button rather than a second bookmark glyph on purpose:
 * the row is already in a section titled "Saved", so an icon whose meaning
 * depends on remembering which state it represents would be the least
 * readable option available.
 */
function Saved({ view, touch }: { view: SavedMessageView; touch: boolean }): ReactNode {
  const t = useMessages('notifications');
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const ui = kit();
    if (!touch || !el || !ui?.swipeActions) return undefined;
    const swipe = ui.swipeActions(el, {
      actions: [{
        label: t('notifications:saved.unsave'),
        handler: () => controller()?._unsave(view.messageId),
      }],
    });
    return () => swipe.detach();
  }, [touch, view.messageId, t]);

  return (
    <div className="notifications-row-slot">
      <div
        ref={ref}
        data-saved-message={view.messageId}
        className="notifications-row flex items-center gap-3 px-4 py-3"
      >
        <PersonAvatar name={view.who || '?'} size={36} aria-hidden="true" />
        <button
          className="flex-1 min-w-0 text-start"
          onClick={(e) => {
            e.stopPropagation();
            controller()?._onSavedClick(view.messageId);
          }}
        >
          {/*
              The spaces ride inside the neighbouring strings rather than as
              whitespace-only children — see the note on <Meta> for why.
          */}
          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            {/* The same mark the message's own save button carries — solid
                here, because everything in this section is saved by
                definition — so the two ends of the gesture read as one
                feature. */}
            <BookmarkSolidIcon aria-hidden="true" className="inline-block w-3.5 h-3.5 align-[-2px] me-1 text-violet-700 dark:text-violet-400" />
            <RichMessage
              id={view.line}
              values={{ username: view.author, place: view.appName, when: view.time }}
              components={[
                <span className="font-bold text-zinc-900 dark:text-zinc-100" />,
                <span />,
                <time title={view.timeTitle} />,
              ]}
            />
          </div>
          <div className="text-sm leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2">{view.text}</div>
        </button>
        <Button
          data-saved-unsave={view.messageId}
          layout="shrink"
          variant="pillNeutral"
          size="none"
          ink="neutral"
          className="h-8 px-3 text-xs font-semibold"
          onClick={(e) => {
            e.stopPropagation();
            controller()?._unsave(view.messageId);
          }}
        >
          {t('notifications:saved.unsave')}
        </Button>
      </div>
    </div>
  );
}

/**
 * One saved notification (#4769), in the same pinned section as the saved
 * messages above. Same shape and classes as `Saved`: a tile, two lines, an
 * Unsave pill, and on touch the same Unsave swipe. It differs in what the
 * tap does — it opens the notification's own destination, exactly as the
 * feed row's tap does, by routing on the notification's id — and in the
 * first line, which names the KIND and when it was saved, because "where it
 * lives" is different for every kind and the subject below already says
 * which one this is.
 */
function SavedNotification({ view, touch }: { view: SavedNotificationView; touch: boolean }): ReactNode {
  const t = useMessages('notifications');
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const ui = kit();
    if (!touch || !el || !ui?.swipeActions) return undefined;
    const swipe = ui.swipeActions(el, {
      actions: [{
        label: t('notifications:saved.unsave'),
        handler: () => controller()?._unsaveNotification(view.id),
      }],
    });
    return () => swipe.detach();
  }, [touch, view.id, t]);

  // The second line, as the feed row drew it: the segments joined back into
  // one sentence, or the kind's own label when the row has no subject.
  const subject = view.segments.length
    ? view.segments.map((segment) => (segment.t === 'who' ? `@${segment.v}` : segment.v)).join(' ')
    : view.label;

  return (
    <div className="notifications-row-slot">
      <div
        ref={ref}
        data-saved-notification={view.id}
        className="notifications-row flex items-center gap-3 px-4 py-3"
      >
        <span
          aria-hidden="true"
          className="w-9 h-9 shrink-0 rounded-lg bg-zinc-100 text-zinc-500 flex items-center justify-center dark:bg-zinc-800 dark:text-zinc-400"
        >
          {view.icon
            ? <span className="text-base leading-none">{view.icon}</span>
            : <BookmarkSolidIcon className="h-4 w-4" />}
        </span>
        <button
          className="flex-1 min-w-0 text-start"
          onClick={(e) => {
            e.stopPropagation();
            controller()?._onItemClick(view.id);
          }}
        >
          {/* First line: the KIND and the SAVE time, with the same mark the
              saved messages carry, so the section reads as one feature. */}
          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
            <BookmarkSolidIcon aria-hidden="true" className="inline-block w-3.5 h-3.5 align-[-2px] me-1 text-violet-700 dark:text-violet-400" />
            <RichMessage
              id="notifications:saved.notificationLine"
              values={{ kind: view.label, when: view.time }}
              components={[
                <span className="font-bold text-zinc-900 dark:text-zinc-100" />,
                <time title={view.timeTitle} />,
              ]}
            />
          </div>
          <div className="text-sm leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2">{subject}</div>
        </button>
        <Button
          data-saved-notification-unsave={view.id}
          layout="shrink"
          variant="pillNeutral"
          size="none"
          ink="neutral"
          className="h-8 px-3 text-xs font-semibold"
          onClick={(e) => {
            e.stopPropagation();
            controller()?._unsaveNotification(view.id);
          }}
        >
          {t('notifications:saved.unsave')}
        </Button>
      </div>
    </div>
  );
}

/**
 * One pinned invite. On touch the whole row is also a swipe target, with the
 * same two actions the buttons carry — the buttons stay for desktop and as the
 * tap path everywhere.
 */
function Invite({ view, touch }: { view: InviteView; touch: boolean }): ReactNode {
  const t = useMessages('notifications');
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const ui = kit();
    if (!touch || !el || !ui?.swipeActions) return undefined;
    const swipe = ui.swipeActions(el, {
      actions: [
        {
          label: t('notifications:invite.accept'),
          handler: () => controller()?._acceptInvite(view.appId, view.slug, view.kind),
        },
        {
          label: t('notifications:invite.decline'),
          destructive: true,
          handler: () => controller()?._declineInvite(view.appId, view.kind),
        },
      ],
    });
    return () => swipe.detach();
  }, [touch, view.appId, view.slug, view.kind, t]);

  return (
    <div className="notifications-row-slot">
      <div
        ref={ref}
        className="notifications-row flex items-start gap-3 px-4 py-3"
        data-invite-app={view.appId}
      >
        <PersonAvatar name={view.who || '?'} size={36} aria-hidden="true" />
        <div className="min-w-0 flex-1">
        {/*
            The spaces ride inside the neighbouring strings rather than as
            whitespace-only children — see the note on <Meta> for why.
        */}
        <div className="text-sm leading-snug text-zinc-900 dark:text-zinc-100">
          <RichMessage
            id={view.line}
            values={{ username: view.inviter, project: view.appName }}
            components={[<span className="font-bold" />, <span className="font-bold" />]}
          />
        </div>
        {/* The inviter's note, as an invite link's page shows it. */}
        {view.note ? (
          <p data-invite-note="" className="mt-0.5 text-sm leading-snug text-zinc-700 dark:text-zinc-200 line-clamp-3">
            {t('notifications:invite.note', { note: view.note })}
          </p>
        ) : null}
        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          <span aria-hidden="true">{`${view.icon} `}</span>
          {view.members ? (
            <RichMessage
              id="notifications:invite.meta.membersWhen"
              values={{ members: view.members, when: view.time }}
              components={[<span data-invite-members="" />, <time title={view.timeTitle} />]}
            />
          ) : <time title={view.timeTitle}>{view.time}</time>}
        </div>
        <div className="flex gap-2 mt-2">
          <Button
            data-invite-accept={view.appId}
            data-invite-slug={view.slug}
            data-invite-kind={view.kind}
            variant="pillAccent"
            size="pill"
            onClick={(e) => {
              e.stopPropagation();
              controller()?._acceptInvite(view.appId, view.slug, view.kind);
            }}
          >
            {t('notifications:invite.accept')}
          </Button>
          <Button
            data-invite-decline={view.appId}
            data-invite-kind={view.kind}
            variant="pillNeutral"
            size="pillText"
            ink="neutral"
            onClick={(e) => {
              e.stopPropagation();
              controller()?._declineInvite(view.appId, view.kind);
            }}
          >
            {t('notifications:invite.decline')}
          </Button>
        </div>
        </div>
      </div>
    </div>
  );
}

/**
 * How many invites the section shows before folding the rest (QA 2026-09-24
 * Q30f). The section used to be its own 192px scroller inside the sheet's
 * scroller, which cut the second invite in half. It flows in the sheet's
 * scroll now, so the cap moved here: past INVITES_FOLD_AFTER invites the
 * first INVITES_SHOWN stay and a "Show N more" row opens the rest. Folding
 * never hides a single invite behind a button, which would take the same
 * room as showing it.
 */
export const INVITES_SHOWN = 2;
export const INVITES_FOLD_AFTER = 3;

export function visibleInvites<T>(invites: T[], expanded: boolean): { shown: T[]; hidden: number } {
  if (expanded || invites.length <= INVITES_FOLD_AFTER) return { shown: invites, hidden: 0 };
  return { shown: invites.slice(0, INVITES_SHOWN), hidden: invites.length - INVITES_SHOWN };
}

/**
 * The pinned Saved + Invites sections (Streamlined Concept).
 *
 * They rendered at the top of the drawer's notifications block while the
 * list lived there; the list is the full-screen Notifications view now
 * (./notifications-screen.tsx renders its own rows), and these two sections
 * moved WITH the surface — same ids, same markup, new parent. The plain
 * notification rows that used to follow them (`Row`, its meta/body
 * renderers and the drawer's pager/caught-up/empty chrome) were deleted in
 * the same change: the screen renders richer rows of its own from the same
 * descriptors, and a second renderer with no consumer is exactly the
 * duplication #1191 slice 6 existed to end.
 */
/** How many invitations this device last drew, and how tall (lib/kept-room.ts). */
export const INVITES_ROOM = 'notifications-invites';

export function NotificationsPinnedSections(): ReactNode {
  const state = useStoreState(notificationsStore) as {
    loaded?: boolean;
    saved: SavedView[] | null;
    invites: InviteView[] | null;
    touch: boolean;
  };
  const saved = state.saved || [];
  const invites = state.invites || [];
  const [invitesOpen, setInvitesOpen] = useState(false);
  const t = useMessages('notifications');
  const { shown: shownInvites, hidden: hiddenInvites } = visibleInvites(invites, invitesOpen);
  const invitesRef = useRef<HTMLDivElement | null>(null);
  useKeepRoom(invitesRef, state.loaded ? INVITES_ROOM : null, String(shownInvites.length));

  return (
    <>
      {/*
          #1280: the pinned saved-messages section, above everything else —
          "a top section of notifications". Its own scroller with a cap, for
          the same reason the invites section below has one: a long list of
          saves must not push the notifications themselves off the screen.
      */}
      <div id="notifications-saved" className="shrink-0 overflow-y-auto max-h-64">
        {saved.length ? (
          <div className="px-4 pt-4 pb-1 text-xs font-medium text-zinc-500 dark:text-zinc-500">
            {t('notifications:saved.heading')}
          </div>
        ) : null}
        {saved.map((s) => (s.type === 'notification' ? (
          <SavedNotification key={`n:${s.id}`} view={s} touch={state.touch} />
        ) : (
          <Saved key={`m:${s.messageId}`} view={s} touch={state.touch} />
        )))}
      </div>
      {/*
          Pinned collaborator-invites section: rendered above the notification
          rows, driven by the authoritative pendingInvites payload (see
          ./notifications.js _renderInvites). No scroller of its own any more
          (QA 2026-09-24 Q30f): it scrolls with the sheet, and a long run of
          invites folds behind "Show N more" instead (visibleInvites above).
      */}
      <div ref={invitesRef} id="notifications-invites" className="shrink-0">
        {invites.length ? (
          <div className="px-4 pt-4 pb-1 text-xs font-medium text-zinc-500 dark:text-zinc-500">
            {t('notifications:invite.heading')}
          </div>
        ) : null}
        {shownInvites.map((inv) => (
          <Invite key={`${inv.kind}:${inv.appId}`} view={inv} touch={state.touch} />
        ))}
        {hiddenInvites ? (
          <div className="px-4 py-2">
            <button
              type="button"
              data-invites-more
              className="w-full text-center text-sm font-semibold text-violet-700 dark:text-violet-400 hover:underline"
              onClick={(event) => {
                event.stopPropagation();
                setInvitesOpen(true);
              }}
            >
              {t('notifications:invite.showMore', { count: hiddenInvites })}
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
