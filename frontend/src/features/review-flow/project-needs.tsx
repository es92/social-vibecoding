/**
 * A project's own Needs you, around its run (./review-flow.tsx): what stands
 * in the page when nothing waits, and the ways on into the project under
 * whatever does.
 *
 * The run itself is the same everywhere it is drawn, so whether this is a
 * project's page is read here, in the two pieces drawn beside it. Anywhere
 * else ProjectNeedsEmpty draws the line it is handed and ProjectWaysIn draws
 * nothing.
 */

import { useLayoutEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
  ChatIcon, CheckIcon, ChevronRightIcon, HomeIcon, HomeroomBotIcon, PlayIcon, SparklesIcon, UserGroupIcon,
} from '@/components/ui/icons';
import { useMessages } from '../../lib/i18n/react';
import { BOT_TAB } from '../ai/door';
import { openCommunitiesPage } from '../workshop/community-scope';
import { WIDE_QUERY } from '../../lib/layout';

/** Whether this is a project's page, which draws these. */
function useDrawn(slug?: string, project?: string): boolean {
  return !!slug && !!project;
}

/** From this width a project's Needs you shows what a change does beside it (app.css `[data-rf-beside]`). */
const DESC_BESIDE = WIDE_QUERY;

/**
 * Whether what a change does is shown beside it, not under the arrow in its
 * bar: on a large screen. A project's own Needs you always draws it; Needs
 * you's own page (#needs, every project's) asks for it too (`everywhere`,
 * asked 2 Dec 2026), so the two pages read the same. Read after mount, so the
 * first render knows no width, and before the paint, so the card is never
 * drawn alone first.
 */
export function useDescBeside(slug?: string, project?: string, everywhere = false): boolean {
  const drawn = useDrawn(slug, project) || everywhere;
  const [large, setLarge] = useState(false);
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(DESC_BESIDE);
    const read = () => setLarge(mq.matches);
    read();
    mq.addEventListener('change', read);
    return () => mq.removeEventListener('change', read);
  }, []);
  return drawn && large;
}

/** One door under the caught-up card: a mark, a glyph, its title and its line. */
function caughtDoor(mark: string, glyph: ReactNode, title: string, text: string, onClick: () => void): ReactNode {
  return (
    <button key={mark} type="button" className="wip-caught-door" data-mark={mark} onClick={onClick}>
      <span className="wip-caught-door-tile" aria-hidden="true">{glyph}</span>
      <span className="wip-caught-door-text">
        <span className="wip-caught-door-title">{title}</span>
        <span className="wip-caught-door-sub">{text}</span>
      </span>
      <ChevronRightIcon className="wip-caught-door-go" aria-hidden="true" />
    </button>
  );
}

/**
 * The ways on into a project: its Workshop, its discussion and its hub, as
 * three doors of the hub's own shape under one label.
 */
export function ProjectWaysIn({ slug, project }: { slug?: string; project?: string }): ReactNode {
  const t = useMessages('communities');
  const drawn = useDrawn(slug, project);
  if (!drawn || !slug || !project) return null;
  const go = (place: string) => {
    const win = window as any;
    // The Discussion is the hub's card now (6 Dec 2026): its door opens the
    // Hub brought to that card (App.openDiscussionInHub).
    if (place === 'discussion' && win.App?.openDiscussionInHub) win.App.openDiscussionInHub(slug);
    else {
      try { win.AppView?._landOnTab?.(slug, place); } catch { /* the page opens on what it remembers */ }
    }
    win.App?.navigateToApp?.(slug, 'dev');
  };
  const door = (mark: string, place: string, glyph: ReactNode, title: string, text: string) =>
    caughtDoor(mark, glyph, title, text, () => go(place));
  return (
    <section className="wip-ways" data-needs-ways="">
      <h3 className="wip-ways-label"><span className="wip-head-words">{t('communities:reel.caughtUp.next')}</span></h3>
      <div className="wip-caught-doors">
        {door('1', 'workshop', <SparklesIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.workshop.title'), t('communities:reel.caughtUp.workshop.text'))}
        {door('3', 'discussion', <ChatIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.discussion.title'), t('communities:reel.caughtUp.discussion.text'))}
        {door('2', 'status', <PlayIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.hub.title', { project }), t('communities:reel.caughtUp.hub.text'))}
      </div>
    </section>
  );
}

/**
 * Where to go instead, on Needs you's own page (#needs, every project's) when
 * nothing waits anywhere: your communities, all workshop threads, and Home.
 * The same doors a project's page offers, under the same label.
 */
export function NeedsWaysOn(): ReactNode {
  const t = useMessages('communities');
  const home = () => {
    const app = (window as { App?: { navigateHome?: () => void } }).App;
    if (app?.navigateHome) app.navigateHome();
    else window.location.hash = '';
  };
  return (
    <section className="wip-ways" data-needs-ways="">
      <h3 className="wip-ways-label"><span className="wip-head-words">{t('communities:reel.caughtUp.next')}</span></h3>
      <div className="wip-caught-doors">
        {caughtDoor('1', <UserGroupIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.all.communities.title'), t('communities:reel.caughtUp.all.communities.text'), openCommunitiesPage)}
        {caughtDoor('2', <HomeroomBotIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.all.threads.title'), t('communities:reel.caughtUp.all.threads.text'), () => { window.location.hash = BOT_TAB; })}
        {caughtDoor('3', <HomeIcon className="wip-caught-door-glyph" />, t('communities:reel.caughtUp.all.home.title'), t('communities:reel.caughtUp.all.home.text'), home)}
      </div>
    </section>
  );
}

/**
 * Nothing waits: good news, said as a heading on a card, with the ways on
 * under it. `children` is the plain line drawn anywhere else. With no
 * project it is Needs you's own page (#needs, every project's), which draws
 * the same card with no project to name and its own ways on.
 *
 * `loading` is the same page before its read has answered, for a page whose
 * count says nothing waits: the ways on, which are known, under the card with
 * grey where its words go. Only a read that found nothing says so.
 */
export function ProjectNeedsEmpty({ slug, project, anchorRef, loading = false, children }: {
  slug?: string;
  project?: string;
  anchorRef: RefObject<HTMLDivElement | null>;
  loading?: boolean;
  children?: ReactNode;
}): ReactNode {
  const t = useMessages('communities');
  // Needs you's own page names no project: it draws this card too (3 Dec 2026).
  const drawn = useDrawn(slug, project) || (!slug && !project);
  if (loading) {
    return (
      <div className="wip-needs" data-needs-loading-empty={project ? 'project' : 'all'}>
        <div className="wip-caught" aria-hidden="true">
          <span className="wip-caught-mark" />
          <span className="wip-caught-title"><span className="rf-load-bar w-52" /></span>
          <span className="wip-caught-text"><span className="rf-load-bar w-64" /></span>
        </div>
        {project ? <ProjectWaysIn slug={slug} project={project} /> : <NeedsWaysOn />}
      </div>
    );
  }
  if (!drawn) return children;
  return (
    <div ref={anchorRef} className="wip-needs" data-needs-empty="" data-review-flow="">
      <div className="wip-caught">
        <span className="wip-caught-mark" aria-hidden="true"><CheckIcon className="wip-caught-glyph" /></span>
        <h3 className="wip-caught-title">{t('communities:reel.caughtUp.title')}</h3>
        <p className="wip-caught-text">{project ? t('communities:reel.emptyProject', { project }) : t('communities:reel.empty')}</p>
      </div>
      {project ? <ProjectWaysIn slug={slug} project={project} /> : <NeedsWaysOn />}
    </div>
  );
}
