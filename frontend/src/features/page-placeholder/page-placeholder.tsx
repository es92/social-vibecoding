/**
 * THE LOADING PLACEHOLDER OF THE PAGE A LINK OPENS.
 *
 * The prerendered document shows Home, so a link opened while Homeroom was
 * not running drew Home's placeholder whatever page it named, and then a
 * blank page until that page's first reads were in. `window.PagePlaceholder`
 * (../../head.html) reads the address before the first paint and names the
 * page on <html> (`data-page-placeholder`), and app.css draws that page's
 * shape here, over the page, until the page draws itself and takes it off.
 * App.js asks for the same shapes when a project's page or a thread is
 * opened from another screen.
 *
 * ── One element for a block, one picture for what is in it ────────────
 *
 * Loading a page restyles every element on it about a hundred times. Shapes
 * made of ordinary boxes, ninety to a page, made the page arrive 0.2 to
 * 0.4 s later, and a second later on a slow phone. So a card, a list or a
 * reply box is one element here, and the lines and buttons in it are one SVG
 * picture (a mask in app.css), which costs almost nothing to restyle. Only words
 * known before anything has loaded are text: the project's name (from what
 * this device keeps for the sidebar), the page's, and New chat.
 *
 * It is decoration: hidden from assistive technology and never pressed. The
 * page under it still says that it is loading.
 */
import type { ReactNode, Ref } from 'react';

import { PlusIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';

/**
 * A request's, a change's or a decision's page: its head card with the start
 * of its description under it, the reply box, and from 1536px How it got
 * here beside them. The thread host draws it too, with the title the tapped
 * row had (../thread-host/thread-host.tsx). `steps`: a decision has none.
 */
export function ThreadPlaceholder({ title = null, steps = true }: { title?: string | null; steps?: boolean }): ReactNode {
  return (
    <div className="page-ph-thread" data-thread-placeholder="" data-steps={steps ? '' : undefined}>
      <div className="page-ph-thread-card">
        <i className="page-ph-thread-head" />
        <b className="page-ph-thread-title">{title}</b>
        <i className="page-ph-thread-steps" />
        <i className="page-ph-thread-text" />
      </div>
      <div className="page-ph-reply"><i /></div>
      <i className="page-ph-thread-aside" />
    </div>
  );
}

/** The same while a thread is being opened beside, or over, a list: a panel's body is this until the page is drawn. */
export function ThreadLoading({ title, steps, rootRef }: { title?: string | null; steps?: boolean; rootRef?: Ref<HTMLDivElement> }): ReactNode {
  const t = useMessages('agent');
  return (
    <div ref={rootRef} className="thread-host-loading">
      <div className="sr-only" role="status">{t('agent:sidePanel.thread.loading')}</div>
      <div aria-hidden="true"><ThreadPlaceholder title={title} steps={steps} /></div>
    </div>
  );
}

/** Settings' groups, drawn inside its own page under its real heading (../settings/index.tsx). */
export function SettingsPlaceholder(): ReactNode {
  return <div className="page-ph-settings" aria-hidden="true"><i /><i /></div>;
}

export function PagePlaceholder(): ReactNode {
  const t = useMessages('project');
  const tMessages = useMessages('messages');
  const tShell = useMessages('shell');
  const tChanges = useMessages('changes');
  return (
    <div id="page-placeholder" aria-hidden="true">
      {/* The header's start: Back on a phone, the project's icon from 768px, and what the page is called. */}
      <div className="page-ph-bar">
        <i className="page-ph-back" />
        <i className="page-ph-icon" />
        <b className="page-ph-name" />
        <small data-ph-for="topic" />
        <small data-ph-for="workshop">{t('project:places.bar.workshop')}</small>
        <small data-ph-for="hub">{t('project:places.bar.hub')}</small>
        <small data-ph-for="needs">{t('project:places.bar.needsYou')}</small>
        <small data-ph-for="app">{t('project:places.bar.app')}</small>
        <b data-ph-for="messages">{tShell('shell:title.messages')}</b>
        <b data-ph-for="settings">{tShell('shell:title.settings')}</b>
        <b data-ph-for="communities">{tShell('shell:title.communities')}</b>
        <b data-ph-for="profile">{tShell('shell:title.profile')}</b>
        <b data-ph-for="needs">{tShell('shell:title.needs')}</b>
        <b data-ph-for="challenges">{tShell('shell:title.leaderboard.challenges')}</b>
        <b data-ph-for="standings">{tShell('shell:title.leaderboard.standings')}</b>
      </div>
      {/* The Workshop's list, beside a thread or New chat from 784px and alone on a phone. */}
      <div className="page-ph-list">
        <i className="page-ph-list-head" />
        <span className="page-ph-cta"><PlusIcon aria-hidden="true" />{tMessages('messages:newThread.start')}</span>
        <i className="page-ph-list-rows" />
        <i className="page-ph-list-foot" />
      </div>
      <div className="page-ph-main">
        <ThreadPlaceholder />
        <div className="page-ph-ask"><i /></div>
      </div>
      {/* A topic's channel, as it draws itself before the project's record is
          read (../dev-board/workshop/project-discussion.tsx): its line, the
          room its figures took here last, and the sheet of messages. */}
      <div className="page-ph-topic">
        <i className="page-ph-topic-line" />
        <i className="page-ph-topic-figs" />
        <i className="page-ph-topic-sheet dc-lift dc-lift-session" />
      </div>
      {/* The pages that are cards and words on their own ground: You, Challenges
          and Standings, Needs you, and a project's charter. app.css says what
          each of the three blocks is on each, and where it stands at each
          width. */}
      <div className="page-ph-cards"><i /><i /><i /></div>
      {/* The Hub, its banner in the banner's own classes (../guest/project-card.tsx). */}
      <div className="page-ph-hub">
        <i className="page-ph-hub-back" />
        <div className="apb">
          <div className="apb-pic"><i /></div>
          <div className="apb-words">
            <i className="page-ph-hub-chip" />
            <div className="page-ph-hub-id">
              <i className="page-ph-icon" />
              <span><b className="page-ph-name" /><i className="page-ph-hub-line" /></span>
            </div>
            <i className="page-ph-hub-line page-ph-hub-about" />
            <i className="page-ph-hub-people" />
            <i className="page-ph-hub-actions" />
          </div>
          {/* A community's apps (../shelf/hub-shelf.tsx): up to eight, then Add an app. */}
          <div className="shelf-row">
            <i /><i /><i /><i /><i /><i /><i /><i /><i />
          </div>
        </div>
        <div className="page-ph-hub-below"><i /><i /></div>
      </div>
      {/* A running app: the cover it opens with from Home (../app-frame/app-frame.tsx). */}
      <div className="page-ph-app app-launch-cover">
        <i className="page-ph-icon app-launch-cover-icon" />
        <b className="page-ph-name app-launch-cover-name" />
        <span className="app-launch-cover-note">{tChanges('changes:launch.cover.opening')}</span>
      </div>
    </div>
  );
}
