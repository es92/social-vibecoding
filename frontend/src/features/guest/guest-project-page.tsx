/**
 * A PUBLIC PROJECT'S PAGE IN VERSION H, SIGNED OUT (9 Dec 2026; docs/
 * superpowers/specs/2026-12-09-signed-out-project-page-h-design.md). The
 * signed-out Home's frame around ./guest-project.tsx GuestProject: the Browse
 * menu down the left from 860px (./guest-home.tsx GuestMenu), the page in
 * Home's column, and Home's footer. The bar is the landing's own, H's blue
 * band (../auth/landing.tsx). The menu's kinds and How it works are Home's,
 * so they go there (`onKind`, `onHow`); the page itself has neither.
 *
 * "See what visitors see" (./visitor-view.tsx) draws GuestProject without
 * this frame: the member's way back is its own bar.
 */

import { useMessages } from '../../lib/i18n/react';
import type { MonthActivity } from '../auth/landing';
import { CHANGELOG_PATH } from '../auth/story';
import { HomeFooter } from '../home/home-footer';
import type { GuestApp } from './guest-data';
import { GuestFooterActions, GuestMenu, type MenuAccount } from './guest-home';
import { GuestProject, type GuestProjectProps } from './guest-project';

export function GuestProjectPage({ apps, month, onKind, onHow, onStart, account = null, ...project }: GuestProjectProps & {
  /** The public directory, for the menu's kinds and Most active; null while it loads. */
  apps: GuestApp[] | null;
  /** The month's figures, for the menu's people box. */
  month: MonthActivity | null;
  /** A kind picked in the menu: Home, showing that kind. */
  onKind: (kind: string | null) => void;
  /** The menu's How it works: Home's. */
  onHow: () => void;
  /** Make an account: the footer's Come build with us. */
  onStart: () => void;
  /** Sign in and Sign up at the menu's foot, as on Home. None for a waiting account. */
  account?: MenuAccount | null;
}) {
  const t = useMessages('auth');
  return (
    <div data-guest-h="" data-guest-project-page="" className="gh-page">
      <div className="gh-lay">
        <GuestMenu apps={apps || []} kind={undefined} onKind={onKind} month={month} onHow={onHow} account={project.signedIn ? null : account} />
        <div className="gh-main">
          <div className="gh-col">
            <GuestProject {...project} others={apps} />
          </div>
        </div>
      </div>
      <HomeFooter
        id="guest-project-footer"
        actions={project.signedIn ? undefined : <GuestFooterActions onStart={onStart} />}
        small={<a href={CHANGELOG_PATH} data-landing-story-changelog="">{t('auth:guest.h.changelog')}</a>}
      />
    </div>
  );
}
