/**
 * "Made for you": the landing screen of a visitor who opened an invite link
 * (/invite/<token>, src/services/community-invites.js) while signed out.
 *
 * It is three pieces, top to bottom (#4203):
 *
 *   hero     one card: the project's tile and name, and under them the
 *            invitation, "Evan invited you to Supply Line · 26 people are in
 *            it" (inviteLine), then its one-line description (#3700). It
 *            leads with who invited you, not who made it, and the icon shows
 *            once;
 *   picture  the project itself, when there is more to show than the tile:
 *            the after-shot of its latest change, else the Discover card's
 *            image (preview().project.picture), under the hero. While it is
 *            built the picture is the featured card of the idea its maker
 *            was shown (../first-session/sketch-card.tsx, drawn here from
 *            its words), and that card IS the hero (#4394): the project's
 *            own icon on its colour, its name, its line and the invitation
 *            under them, "Evan invited you · 26 people are in it"
 *            (invitedYouLine), so the project shows once. The sender's note
 *            follows when they left one. The cards and the note are one
 *            group, centred between the header and the Join bar the way the
 *            made screen centres its body (../first-session/made.tsx), and
 *            at the foot of the scroller is the one line that says what
 *            Homeroom is (HOMEROOM_LINE, #4049);
 *   join     "Join Supply Line", pinned to the bottom of the screen where a
 *            phone page keeps its main action (InviteJoinBar). The landing
 *            draws it OUTSIDE its scroller, below it, so it stays in reach
 *            however long the page is and can never cover its last line, and
 *            it clears the home-indicator strip itself. It does not say who
 *            will see the join (Evan, 7 October).
 *
 * Everything comes from GET /api/public/invites/:token, which discloses
 * nothing more than the invite offers to share. Joining needs an account:
 * Join opens the sign-in sheet over this screen (./sign-in-sheet.tsx), whose
 * email code makes one or signs into one, and the server follows the link as
 * the account that comes out of it — the page left the token in an HttpOnly
 * cookie (routes/community-invites.js), so nothing here has to carry it.
 * Somebody new lands in the waiting room with the project queued unless the
 * invite tree lets them past.
 *
 * Until the preview is back an invite link shows a quiet placeholder where
 * the cards will be (InvitePending), and nothing at all renders on any other
 * path: the landing is every signed-out visitor's first screen, and only an
 * invite link has anything to say here. While a live link's card is up, or
 * still on its way, the landing hides its own pitch (landing.tsx). A dead
 * link has a page of its own in the pitch's place (DeadInvite, #5263): a
 * welcome, what happened to the link, what to do about it and one way on
 * into Homeroom. A mistyped link (/invite/<anything that is not a token>)
 * is a dead one too, told so without asking the server, which would only
 * say `unknown`. A preview that could not be read keeps the pitch.
 */

import { useEffect, useState } from 'react';

import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { t as translate } from '../../lib/i18n/runtime';

import { FeaturedCard, sketchCardOf } from '../first-session/sketch-card';
import { SMALL_CAPS } from './story';

export type InvitePicture =
  | { kind: 'shot' | 'illustration'; url: string; darkUrl: string | null }
  | { kind: 'sketch'; url?: null; darkUrl?: null; card: unknown };

export type InvitePreview = {
  live: boolean;
  reason: string | null;
  project?: {
    name: string;
    iconEmoji: string | null;
    iconUrl: string | null;
    description?: string | null;
    picture?: InvitePicture | null;
    /** A public community: its Join asks for a username, not a name. */
    public?: boolean;
  };
  inviter?: string | null;
  inviterName?: string | null;
  inviterMadeIt?: boolean;
  /** Its first version is still on its way: "Maya is making Run Tracker". */
  building?: boolean;
  /**
   * The community's own name, when it has one apart from its project's.
   * Communities and projects are one-to-one today and a community carries
   * no name of its own (the "Communities" block of src/db/schema.sql), so
   * the server sends none and the card names the project.
   */
  communityName?: string | null;
  note?: string | null;
  memberCount?: number;
};

// Message ids, read when the page renders: what happened to the link, and
// what to do about it.
const DEAD: Record<string, { title: string; next: string }> = {
  expired: { title: 'auth:invite.dead.expired', next: 'auth:invite.dead.askForNew' },
  revoked: { title: 'auth:invite.dead.revoked', next: 'auth:invite.dead.askForNew' },
  used_up: { title: 'auth:invite.dead.usedUp', next: 'auth:invite.dead.askForNew' },
  // The leaked-link guard paused it (services/community-invites.js GUARD).
  paused: { title: 'auth:invite.dead.paused', next: 'auth:invite.dead.pausedNext' },
  unknown: { title: 'auth:invite.dead.unknown', next: 'auth:invite.dead.checkLink' },
};

// The pieces share the landing's card: white on the wallpaper, the sheet
// line as its edge, the 20px radius the sign-in screen's groups use.
const CARD = 'mx-4 rounded-[20px] bg-white dark:bg-zinc-900 p-4 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]';

/** The token of an invite path, or null. Same shape as the server's. */
export function inviteTokenFrom(pathname: string): string | null {
  const m = /^\/invite\/([A-Za-z0-9_-]{22})$/.exec(pathname || '');
  return m ? m[1] : null;
}

/**
 * Whether this is an invite link's path at all, a token or not (#5263):
 * /invite/ and one segment, the shape the server lets a signed-out visitor
 * open (isSpaDocumentPath, src/middleware/auth.js). A link cut short or
 * mistyped is one, so it says it does not work rather than showing the
 * plain landing.
 */
export function onInviteLink(pathname: string): boolean {
  return /^\/invite\/[^/]+$/.test(pathname || '');
}

/** "@ada invited you to join Game Corner." */
export function invitedLine(preview: InvitePreview): string {
  const name = preview.project?.name;
  if (preview.inviter) {
    return name
      ? translate('auth:invite.joinInvitedBy', { username: preview.inviter, project: name })
      : translate('auth:invite.joinInvitedByUnnamed', { username: preview.inviter });
  }
  return name ? translate('auth:invite.joinInvited', { project: name }) : translate('auth:invite.joinInvitedUnnamed');
}

/**
 * Who sent the link, as the page names them: their display name where they
 * have one, else their handle with its @. The preview's `inviterName` is the
 * display name, or the handle when there is none (services/community-
 * invites.js preview()), so a name equal to the handle is the handle.
 */
export function inviterLabel(preview: Pick<InvitePreview, 'inviter' | 'inviterName'>): string {
  const name = (preview.inviterName || '').trim();
  const handle = (preview.inviter || '').trim();
  if (name && name !== handle) return name;
  return handle ? `@${handle}` : name;
}

/** "26 people are in it", "1 person is in it", or '' for none. */
export function membersPhrase(count: number | undefined): string {
  if (!count || count < 1) return '';
  return translate('auth:invite.members', { count });
}

/**
 * The hero's line under the project's name (#4203): the invitation first,
 * then how many are in it. "Evan invited you to Supply Line · 26 people are
 * in it"; "You're invited to Supply Line" when the sender is not known; a
 * zero count says nothing.
 */
export function inviteLine(preview: InvitePreview): string {
  const name = preview.project?.name;
  const who = inviterLabel(preview);
  let invited: string;
  if (who) {
    invited = name
      ? translate('auth:invite.invitedBy', { inviter: who, project: name })
      : translate('auth:invite.invitedByUnnamed', { inviter: who });
  } else {
    invited = name ? translate('auth:invite.invited', { project: name }) : translate('auth:invite.invitedUnnamed');
  }
  const members = membersPhrase(preview.memberCount);
  return members ? translate('auth:invite.facts', { first: invited, second: members }) : invited;
}

/**
 * The invitation inside the project's own card (#4394), whose name is just
 * above it: "Evan invited you · 26 people are in it"; "You're invited" when
 * the sender is not known; a zero count says nothing.
 */
export function invitedYouLine(preview: InvitePreview): string {
  const who = inviterLabel(preview);
  const invited = who ? translate('auth:invite.invitedYouBy', { inviter: who }) : translate('auth:invite.invitedYou');
  const members = membersPhrase(preview.memberCount);
  return members ? translate('auth:invite.facts', { first: invited, second: members }) : invited;
}

/** The one line that names Homeroom, at the foot of the invite page (#4049). */
// A message id: MadeForYou reads it when it renders.
export const HOMEROOM_LINE = 'auth:invite.homeroomLine';

/** "12 people are in it." or '' for none. */
export function membersLine(count: number | undefined): string {
  if (!count || count < 1) return '';
  return translate('auth:invite.membersSentence', { count });
}

// How long the landing waits on a preview before it shows its own pitch
// instead. A preview that arrives later still replaces it.
export const INVITE_PREVIEW_WAIT_MS = 8000;

/**
 * Where an invite page first settled (#6002): the card, the dead-link page,
 * or the pitch because the read failed or took too long. The first call of
 * a page wins (UI telemetry keeps it to one per page load), so a card that
 * arrives after the wait stays `timeout`. Best effort; it changes nothing on
 * screen.
 */
export type InviteSettled = 'card' | 'dead' | 'failed' | 'timeout';
function reportInviteSettled(settled: InviteSettled): void {
  try { (window as any).UITelemetry?.inviteSettled?.(settled); } catch { /* best effort */ }
}

/**
 * The preview of the invite link this page was opened on, and whether it is
 * still on its way.
 *
 * `preview` is null before it is back, on any other path, or when it could
 * not be read. It is read in an EFFECT, never the first render: the landing's
 * interior hydrates over the prerendered document, which has no invite.
 *
 * `pending` is true from the first render on an invite path until the
 * preview is back, could not be read, or has taken INVITE_PREVIEW_WAIT_MS.
 * Its first value reads the path the way the landing's `onInvitePath` does:
 * it only shapes the interior, which mounts on reveal (lib/mount-on-reveal.ts),
 * and the prerender pass has no location, so there is no markup to mismatch.
 */
export function useInvitePreview(): { preview: InvitePreview | null; pending: boolean } {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [pending, setPending] = useState(
    () => typeof location !== 'undefined' && onInviteLink(location.pathname),
  );
  useEffect(() => {
    if (!onInviteLink(location.pathname)) { setPending(false); return undefined; }
    let settled = false;
    const settleInvite = (kind: InviteSettled) => {
      if (settled) return;
      settled = true;
      reportInviteSettled(kind);
    };
    const token = inviteTokenFrom(location.pathname);
    // #5263: no token can look like this, so it is the server's `unknown`
    // without the trip.
    if (!token) {
      settleInvite('dead');
      setPreview({ live: false, reason: 'unknown' }); setPending(false); return undefined;
    }
    let live = true;
    const giveUp = setTimeout(() => {
      if (!live) return;
      settleInvite('timeout');
      setPending(false);
    }, INVITE_PREVIEW_WAIT_MS);
    const read = (again: boolean): Promise<void> => fetch(`/api/public/invites/${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((body: InvitePreview) => {
        if (!live) return;
        if (body && typeof body.live === 'boolean') {
          settleInvite(body.live ? 'card' : 'dead');
          setPreview(body);
        } else {
          settleInvite('failed');
        }
        setPending(false);
      })
      .catch((err) => {
        // A session boundary while the read was on its way fences its reply
        // (lib/api-cache-identity.ts). The preview is the same for anyone,
        // so the boundary cannot have changed it: read it once more.
        if (live && again && err?.name === 'AbortError') return read(false);
        if (live) {
          settleInvite('failed');
          setPending(false); /* the landing still works without the card */
        }
        return undefined;
      });
    read(true).finally(() => clearTimeout(giveUp));
    return () => { live = false; clearTimeout(giveUp); };
  }, []);
  return { preview, pending };
}

function Tile({ project }: { project: NonNullable<InvitePreview['project']> }) {
  return (
    <span className={`app-icon-tile w-20 h-20 rounded-[22px] text-5xl shrink-0 overflow-hidden flex items-center justify-center`} aria-hidden="true">
      {project.iconUrl ? <img src={project.iconUrl} alt="" className="w-full h-full object-cover" /> : (project.iconEmoji || project.name.slice(0, 1))}
    </span>
  );
}

/** The sketch's card, when the project's picture is one that can be drawn. */
function sketchOf(project: NonNullable<InvitePreview['project']>) {
  const picture = project.picture;
  return picture && picture.kind === 'sketch' ? sketchCardOf(picture) : null;
}

/**
 * Whether the hero is all the picture there is: no picture, or a sketch
 * without a card to draw. The hero then carries `data-landing-invite-picture
 * ="tile"` and Picture draws nothing.
 */
export function pictureIsTile(project: Pick<NonNullable<InvitePreview['project']>, 'picture'>): boolean {
  const picture = project.picture;
  if (!picture) return true;
  return picture.kind === 'sketch' ? !sketchCardOf(picture) : false;
}

/**
 * The project as a picture, under the hero. A shot is phone-shaped, so it shows its top:
 * the part of a screen that says what the project is. An illustration has
 * a dark version when its group made one, and each theme shows its own. A
 * sketch is not drawn here: its card is the hero (MadeForYou).
 */
function Picture({ project }: { project: NonNullable<InvitePreview['project']>; building?: boolean }) {
  const picture = project.picture;
  if (picture && picture.kind !== 'sketch') {
    const img = 'block w-full h-[340px] object-cover object-top';
    return (
      <div data-landing-invite-picture={picture.kind} className="mx-4 mt-3 overflow-hidden rounded-[20px] bg-white dark:bg-zinc-900 shadow-[inset_0_0_0_1px_var(--app-sheet-line)]">
        <img src={picture.url} alt={`${project.name}`} className={picture.darkUrl ? `${img} dark:hidden` : img} />
        {picture.darkUrl ? <img src={picture.darkUrl} alt={`${project.name}`} className={`${img} hidden dark:block`} /> : null}
      </div>
    );
  }
  // The tile is the hero's own (MadeForYou): the icon shows once.
  return null;
}

/**
 * Where the cards will be while the preview is on its way: the first card's
 * tile and two lines, and the picture's frame. It
 * stands in for the landing's pitch, which an invited visitor should not see
 * first.
 */
export function InvitePending() {
  const t = useMessages('auth');
  return (
    <SkeletonGroup label={t('auth:invite.opening')} data-landing-invite="pending">
      <div className={`${CARD} mt-4 flex items-center gap-3`}>
        <Skeleton shape="block" className="h-12 w-12 rounded-xl" />
        <div className="min-w-0 flex-1">
          <Skeleton className="w-3/4" />
          <Skeleton shape="muted" className="mt-2 w-1/2" />
        </div>
      </div>
      <div className={`${CARD} mt-3 h-[340px]`} />
    </SkeletonGroup>
  );
}

/**
 * A dead link's page, in place of the landing's pitch (#5263): the
 * landing's own picture and "Welcome to Homeroom", then what happened to the
 * link as the heading ("This invite link has expired"), what to do about it,
 * and one way on, Continue to Homeroom, which opens the signed-out front
 * page at / (the story, with its Continue). Centred in the column the way
 * the story centres its group.
 */
export function DeadInvite({ preview, primaryClass }: { preview: InvitePreview; primaryClass: string }) {
  const t = useMessages('auth');
  const dead = DEAD[preview.reason || 'unknown'] || DEAD.unknown;
  return (
    <section data-landing-invite="dead" className="px-4 flex grow flex-col items-center justify-center py-6 text-center">
      {/* Decorative: the words under it say everything. */}
      <img
        src="/brand/people.png"
        alt=""
        width={576}
        height={432}
        draggable={false}
        className="mx-auto block h-auto w-[240px] xl:w-[280px] max-w-full"
      />
      <div className={`mt-4 ${SMALL_CAPS}`}>{t('auth:story.welcome')}</div>
      <h1 data-landing-invite-dead-title="" className="mt-2 text-[26px] leading-[30px] font-extrabold text-balance">
        {t(dead.title)}
      </h1>
      <p data-landing-invite-dead-next="" className="mt-2.5 text-[16px] leading-[22px] text-zinc-500 dark:text-zinc-400 text-pretty">
        {t(dead.next)}
      </p>
      <div className="mt-8 w-full max-w-sm md:max-w-md mx-auto">
        <a href="/" data-landing-invite-dead-continue="" className={primaryClass}>
          {t('auth:invite.dead.continue')}
        </a>
      </div>
    </section>
  );
}

/**
 * The scrolling part of a live link's page: the hero, the picture, the note
 * and the foot line. Join is not in it: it is InviteJoinBar, pinned below the
 * scroller.
 */
export function MadeForYou({ preview }: { preview: InvitePreview }) {
  const t = useMessages('auth');
  const project = preview.project!;
  const sketch = sketchOf(project);
  const tile = pictureIsTile(project);
  return (
    <>
      {/* #4394: the cards and the note, one group, centred in the room
          between the header and the Join bar, as the made screen centres
          its body. The landing's column is a flex column at least the
          scroller's height, so `grow` takes the room there is and nothing
          when the page is taller than the screen. */}
      <div data-landing-invite-body="" className="flex grow flex-col justify-center py-4">
        {sketch ? (
          // WP-D: while it is built, the thumbnail of the idea its maker was
          // shown, and #4394: it is the hero, not a second copy of it. The
          // tile is the project's own icon, and the invitation closes the
          // card. #4053: without its build line, which needs the step, and
          // the invite knows only that its first version is on its way.
          <section data-landing-invite="live" data-landing-invite-picture="sketch" className="mx-4">
            <FeaturedCard
              name={project.name}
              colorKey={project.name}
              emoji={project.iconEmoji || (project.iconUrl ? null : sketch.emoji)}
              iconUrl={project.iconUrl}
              card={sketch}
              description={project.description}
              large
            >
              <p data-landing-invite-line="" className="mt-1 text-[15px] leading-snug text-zinc-700 dark:text-zinc-200 text-pretty">
                {invitedYouLine(preview)}
              </p>
            </FeaturedCard>
          </section>
        ) : (
          <>
            {/* #4203: one hero, the tile and name with the invitation under
                them, instead of a "who made it" card above a second copy of
                the icon. */}
            <section
              data-landing-invite="live"
              data-landing-invite-picture={tile ? 'tile' : undefined}
              className={`${CARD} flex flex-col items-center px-6 py-8 text-center`}
            >
              <Tile project={project} />
              <p className="mt-3 text-[20px] font-bold leading-tight text-zinc-900 dark:text-zinc-100">{project.name}</p>
              <p data-landing-invite-line="" className="mt-1.5 text-[15px] leading-snug text-zinc-500 dark:text-zinc-400 text-pretty">
                {inviteLine(preview)}
              </p>
              {/* #3700: what it is, in its own line: the same proof the
                  project's page gives somebody signed in. */}
              {project.description ? (
                <p data-landing-invite-description="" className="mt-3 text-[15px] leading-snug text-zinc-700 dark:text-zinc-200 text-pretty">
                  {project.description}
                </p>
              ) : null}
            </section>
            <Picture project={project} building={!!preview.building} />
          </>
        )}
        {preview.note ? (
          <section className={`${CARD} mt-3`}>
            <p data-landing-invite-note="" className="rounded-2xl bg-violet-500/10 px-4 py-3 text-[15px] leading-snug text-zinc-700 dark:text-zinc-200">
              <RichMessage
                id={inviterLabel(preview) ? 'auth:invite.note' : 'auth:invite.noteUnnamed'}
                values={{ inviter: inviterLabel(preview), note: preview.note }}
                components={[<span className="font-medium" />]}
              />
            </p>
          </section>
        ) : null}
      </div>
      <p data-landing-invite-homeroom="" className="mx-4 pt-1 text-center text-[14px] leading-5 text-zinc-500 dark:text-zinc-400 text-pretty">
        {t(HOMEROOM_LINE)}
      </p>
    </>
  );
}

/**
 * "Join Supply Line", pinned to the bottom of the screen (#4203). The
 * landing renders it as the column's last child, BELOW its scroller rather
 * than over it, so however long the page grows (a description, a note, a
 * shot) the action stays in reach and the scroller simply ends above it:
 * nothing it draws can be covered. Its own bottom padding clears the
 * home-indicator strip (--platform-safe-bottom, which is
 * env(safe-area-inset-bottom) unless the native kit reports its own), and
 * the fixed column it sits in ends where Safari's toolbar begins.
 */
export function InviteJoinBar({ preview, primaryClass, onJoin }: {
  preview: InvitePreview;
  primaryClass: string;
  /** Opens the sign-in sheet over this screen (./sign-in-sheet.tsx). */
  onJoin: () => void;
}) {
  const t = useMessages('auth');
  const project = preview.project!;
  return (
    <div
      data-landing-invite-join=""
      className="shrink-0 border-t border-[color:var(--app-sheet-line)] bg-white dark:bg-zinc-950 px-4 pt-3"
      style={{ paddingBottom: 'calc(0.75rem + var(--platform-safe-bottom, env(safe-area-inset-bottom, 0px)))' }}
    >
      <div className="max-w-sm md:max-w-lg xl:max-w-2xl mx-auto">
        {/* An anchor to the email-code screen, so it still works before the
            script that opens the sheet has; the sheet takes the tap once it has. */}
        <a
          href="#signup"
          data-landing-invite-signup=""
          className={primaryClass}
          onClick={(e) => { e.preventDefault(); onJoin(); }}
        >
          {t('auth:invite.join', { project: project.name })}
        </a>
      </div>
    </div>
  );
}
