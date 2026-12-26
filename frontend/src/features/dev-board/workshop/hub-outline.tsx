/**
 * THE HUB WHILE IT LOADS, IN THE BANNER'S OWN BOXES (prototype, loading
 * placeholder survey).
 *
 * The placeholder it replaces (./hub-cards.tsx HubSkeleton) stood for the
 * hero before 15 Dec 2026: a 60px tile over two rows of small pills, no
 * picture, three rows under For you. The banner that lands has the
 * project's picture, a 52px tile beside a serif name and one row of 50px
 * buttons, and is about twice as tall. This draws the banner's classes, so
 * its boxes are the banner's. The name, the tile and who it is for are real
 * when this device already knows the community (its card was tapped).
 */
import type { ReactNode } from 'react';

import { AppIconContent, appIconKind } from '../../apps/app-card-view';
import type { CommunityInfo } from '../../workshop/community-scope';

const BAR = 'inline-block max-w-full rounded bg-zinc-200 align-top dark:bg-zinc-800';
const SOFT = 'inline-block max-w-full rounded bg-zinc-200/70 align-top dark:bg-zinc-800/70';
const ON_SKY = 'inline-block max-w-full rounded bg-white/50 align-top dark:bg-white/15';
const nb = '\u00a0';

function Row({ wide }: { wide: string }): ReactNode {
  return (
    <div className="dev-ws-foryou-row flex items-center">
      <span className="h-8 w-8 shrink-0 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-5"><span className={`${BAR} ${wide}`}>{nb}</span></span>
        <span className="mt-0.5 block text-[0.8125rem] leading-[1.125rem]"><span className={`${SOFT} w-2/3`}>{nb}</span></span>
      </span>
    </div>
  );
}

export function HubOutline({ info = null, picture = true, others = true, counts = true, member = true }: {
  /** The viewer is signed in, so the banner may say they are a member. */
  member?: boolean;
  /** Opens and hearts under the banner. */
  counts?: boolean;
  /** What is already known about the community: its card's own name and icon. */
  info?: CommunityInfo | null;
  /** The banner has a picture: every project with an app of its own. */
  picture?: boolean;
  /** Other people are in it, so the banner says who is around. */
  others?: boolean;
}): ReactNode {
  const name = info ? info.communityName || info.name : null;
  const tile: any = info ? { slug: info.slug, name, icon_url: info.iconUrl, icon_emoji: info.iconEmoji } : null;
  return (
    <div data-hub-outline="">
      <section className="apb dev-ws-hero dev-ws-hero-summary" aria-hidden="true">
        {picture ? <div className="apb-pic"><div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-black/10 dark:bg-white/10" /></div> : null}
        <div className="apb-words">
          {member ? <span className="apb-chip"><span className={`${ON_SKY} w-28`}>{nb}</span></span> : null}
          <div className="dev-ws-hero-id">
            {info ? <span className="app-icon-tile dev-ws-hero-tile" data-icon={appIconKind(tile)}><AppIconContent app={tile} /></span> : <span className="app-icon-tile dev-ws-hero-tile" />}
            <span className="dev-ws-hero-id-text">
              <span className="dev-ws-hero-name block">{name || <span className={`${ON_SKY} w-44`}>{nb}</span>}</span>
              <span className="dev-ws-hero-id-sub"><span className={`${ON_SKY} w-36`}>{nb}</span></span>
            </span>
          </div>
          {others ? <div className="dev-ws-hero-active"><span className="h-[30px] w-[118px] shrink-0 rounded-full bg-white/50 dark:bg-white/15" /><span className="dev-ws-hero-active-words"><span className={`${ON_SKY} w-28`}>{nb}</span></span></div> : null}
          <div className="dev-ws-hero-row">
            <div className="dev-ws-hero-actions">
              <span className="h-[50px] min-w-0 flex-1 rounded-full bg-white/60 dark:bg-white/15" />
              <span className="h-[50px] w-[50px] shrink-0 rounded-full bg-white/60 dark:bg-white/15" />
            </div>
          </div>
        </div>
      </section>
      {picture && counts ? <section className="dev-ws-outline-counts" aria-hidden="true"><span><span className={`${SOFT} w-12`}>{nb}</span><b className={`${BAR} w-8`}>{nb}</b></span><span><span className={`${SOFT} w-12`}>{nb}</span><b className={`${BAR} w-20`}>{nb}</b></span></section> : null}
      <section className="dev-ws-hub-section" aria-hidden="true">
        <div className="px-1 pb-2 text-xs font-bold uppercase leading-4"><span className={`${SOFT} w-16`}>{nb}</span></div>
        <div className="dev-ws-strip dev-ws-foryou">
          <Row wide="w-24" />
          <Row wide="w-20" />
        </div>
      </section>
    </div>
  );
}
