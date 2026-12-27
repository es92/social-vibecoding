import { openReport } from '../dialogs/report';
/**
 * The opt-in public profile card (#582) and its report form, as React
 * (#1191 slice 6, conversion 1).
 *
 * Two callers, and the difference between them is the whole reason this takes
 * an `allowReport` prop: `#profile/<username>` renders someone else's page and
 * offers the report affordance, while the owner's own "Preview" button renders
 * the identical card inside `#public-profile-preview` with the affordance off —
 * reporting yourself is not a thing.
 *
 * `allowMessage` is the same split for the prototype's person-page "Message"
 * button (./message-button.tsx): on for someone else's page and a viewer who
 * can use Messages, off in the owner's preview and on your own page.
 *
 * `friendship` (#2386) is the signed-in viewer's own relationship with this
 * person, straight off the profile payload; when present the friend control
 * (features/friends/friend-button.tsx) gets its own row under the name, so
 * the name keeps the width Message already shares with it.
 *
 * The avatar keeps its layout trick: the initial sits in the box and the photo
 * is absolutely positioned over it, so a failed load drops the image and
 * reveals the fallback without shifting anything. The legacy code did that by
 * removing the <img> from an error listener; here the listener sets state and
 * React stops rendering it, which is the same result through the owner React
 * has to be for the island rule to hold.
 */

import { useState, type ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';

import { bannerKey } from './banners';
import { publicAvatarUrl, verifiedSocialLinksView } from './profile-store.js';
import { MessageButton } from './message-button';
import { FriendButton } from '../friends/friend-button';
import type { FriendState } from '../friends/api';
import { PersonAvatar } from '@/components/ui/feed';
import { PLANE_FILL } from '@/components/ui/grouped-list';
import { CheckIcon } from '@/components/ui/icons';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';

function ReportForm({ username }: { username: string }): ReactNode {
  const t = useMessages('profile');
  return <div id="public-profile-report" className="mt-4 text-sm"><button type="button" className="min-h-[44px] text-red-700 dark:text-red-400" onClick={() => openReport({ targetType: 'user', target: username, label: `@${username}` })}>{t('profile:public.report')}</button></div>;
}

/**
 * The card while the person is read, in the card's own boxes (app.css dresses
 * it by its id): the band, the 80px picture, the name over the @handle, and
 * two lines of bio. `other` draws Message and the friend button, which only
 * somebody signed in and looking at another person is offered.
 */
export function PublicProfilePlaceholder({ other }: { other: boolean }): ReactNode {
  return (
    <div id="public-profile-card" className={`rounded-2xl ${PLANE_FILL} p-5`}>
      <div className="profile-banner-band !bg-zinc-200/70 dark:!bg-zinc-800/70" />
      <div className="flex items-start gap-4">
        <Skeleton shape="circle" className="h-20 w-20" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-bold"><SkeletonText className="h-4 w-24" /></h2>
              <div className="text-sm"><SkeletonText shape="muted" className="w-20" /></div>
            </div>
            {other ? <Skeleton shape="block" className="h-[2.125rem] w-20 rounded-full" /> : null}
          </div>
          {other ? <Skeleton shape="block" className="mt-3 h-[2.125rem] w-24 rounded-full" /> : null}
          <div className="mt-3 text-sm">
            <SkeletonText shape="muted" className="w-full" />
            <SkeletonText shape="muted" className="w-2/3" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function PublicProfileCard({
  profile,
  allowReport,
  allowMessage = false,
  friendship = null,
}: {
  profile: any;
  allowReport: boolean;
  allowMessage?: boolean;
  friendship?: { userId: number; state: FriendState } | null;
}): ReactNode {
  // Subscribed: the social chips' labels are read by the view helper.
  useMessages('profile');
  const socialLinks = verifiedSocialLinksView(profile);
  return (
    <>
      <article
        id="public-profile-card"
        className={`rounded-2xl ${PLANE_FILL} p-5`}
      >
        {/* #7367: the band this person picked for their profile, the sky
            when they picked none. Drawn by app.css from its key. */}
        <div className="profile-banner-band" data-profile-banner={bannerKey(profile.banner)} aria-hidden="true" />
        <div className="flex items-start gap-4">
          <PersonAvatar name={profile.username} src={publicAvatarUrl(profile)} size={80} aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {/*
                The name row carries Message at its right end, as the
                prototype's person card does, so the bio below keeps the
                column's whole width.
            */}
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold break-words">
                  {profile.displayName || profile.username}
                </h2>
                <div className="text-sm text-zinc-500 dark:text-zinc-400 break-all">
                  {`@${profile.username}`}
                </div>
              </div>
              {allowMessage ? <MessageButton username={profile.username} /> : null}
            </div>
            {friendship ? (
              <div id="public-profile-friend" className="mt-3">
                <FriendButton
                  userId={friendship.userId}
                  username={profile.username}
                  initialState={friendship.state}
                />
              </div>
            ) : null}
            {profile.bio ? (
              <p className="mt-3 text-sm whitespace-pre-wrap break-words">{profile.bio}</p>
            ) : null}
            {socialLinks.length ? (
              <div className="flex flex-wrap items-center gap-2 mt-3">
                {socialLinks.map((link) => (
                  <a
                    key={link.key}
                    className={link.className}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <CheckIcon className="h-3.5 w-3.5 shrink-0" strokeWidth="2.5" aria-hidden="true" />
                    <span className="min-w-0 break-all">{link.label}</span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </article>
      {allowReport ? <ReportForm username={profile.username} /> : null}
    </>
  );
}
