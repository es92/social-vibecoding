/**
 * Get started: the first steps on Home, in two groups of equal standing.
 *
 * ── Why two groups, side by side ───────────────────────────────────────
 *
 * Home used to open on "First challenges" and, once those were done, "Next
 * challenges". One list and then the next told everybody that the second
 * (making an app, most often) is what comes after the first, and it is not:
 * somebody who only ever tries, votes and suggests is taking part in full,
 * and so is somebody who arrives with an idea and builds it first. So the
 * introduction is two cards, neither before the other:
 *
 *   Explore & contribute — try an app, join a community, vote on a change,
 *                          suggest an improvement.
 *   Build & collaborate  — start an app, make a first improvement, invite
 *                          someone.
 *
 * Nothing adds the seven together, and nothing is locked behind anything.
 * HomePanels.startedView decides every word here; what counts as a step
 * done is the server's (src/services/get-started.js).
 *
 * ── What is drawn ──────────────────────────────────────────────────────
 *
 * THE WELCOME HERO'S (18 Dec 2026, ../hero.tsx): the section stands in the
 * hero's right column from 768px, level with its words, and under the words
 * inside the sky on a phone. A heading in the page's serif with Hide at its
 * end, then a white card a group, both the same size in every state:
 *
 *   a tile (the group's glyph on its tone), the group's name over the step
 *   to do next, then a meter and "2 of 4" once something is done; a
 *   finished group has no line, and a green tick and "All 3 done" instead.
 *
 * Pressing a card opens the group's checklist (./get-started-sheet.tsx).
 * Hide is always offered: it closes the section, as the ✕ it replaced did
 * (HomePanels.closeStarted), and the section comes back when another step
 * is done. With both groups finished nothing is drawn (`done`): the one
 * line that used to say so is gone, and the hero shows the newest change
 * in its place.
 *
 * ── `hidden` and the prerender ─────────────────────────────────────────
 *
 * A member who closed it does not see this section, and the document cannot
 * know who that is. So it ships hidden, and stays that way until HomePanels'
 * first paint brings a view. What it holds until then is its own shape (the
 * heading's box and two empty cards, in the real ones' classes, so they are
 * the real ones' size), drawn only on a device whose last visit showed the
 * section (<html data-home-hold>, ../../../lib/first-paint-reserve.ts). The
 * prerender and the first client render are both that state, so they agree.
 */

import { CheckIcon, CompassIcon, PencilSparklesIcon } from '@/components/ui/icons';

import { useMessages } from '../../../lib/i18n/react';
import { useStoreState } from '../../../lib/use-store-state';
import {
  panelsStore, type HomePanelsState, type StartedGroupView,
} from '../panels-store';
import { openStartedChecklist } from './get-started-sheet';
import { SectionHeading, panels } from './ui';

/**
 * Hide: on the heading's line, plain words as Pinned apps' Edit is. It keeps
 * the ✕'s data attribute and class, which the checks and tests find it by.
 */
function HideStarted() {
  const t = useMessages('home');
  return (
    <button
      type="button"
      data-started-close=""
      className="home-started-close un-touch-target"
      aria-label={t('home:started.close')}
      onClick={() => panels()?.closeStarted?.()}
    >
      {t('home:started.hide')}
    </button>
  );
}

function GroupCard({ group }: { group: StartedGroupView }) {
  const explore = group.key === 'explore';
  const Glyph = explore ? CompassIcon : PencilSparklesIcon;
  const done = group.state === 'done';
  const pct = Math.round((group.doneCount / Math.max(group.total, 1)) * 100);
  return (
    <button
      type="button"
      className="home-started-card"
      data-started-group={group.key}
      data-state={group.state}
      aria-haspopup="dialog"
      onClick={() => openStartedChecklist(group.key)}
    >
      <span className={`home-started-tile ${explore ? 'home-started-tile-explore' : 'home-started-tile-build'}`} aria-hidden="true">
        <Glyph className="home-started-glyph" />
      </span>
      <span className="home-started-words">
        <b className="home-started-name">{group.title}</b>
        {done ? null : <span className="home-started-next">{group.stateLabel}</span>}
      </span>
      {done ? (
        <span className="home-started-done">
          <span className="home-started-done-mark" aria-hidden="true"><CheckIcon strokeWidth="3" /></span>
          {group.stateLabel}
        </span>
      ) : group.count ? (
        <span className="home-started-progress">
          <span className="home-started-meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
          <span className="home-started-count">{group.count}</span>
        </span>
      ) : null}
    </button>
  );
}

/** The section while the panels are read: the heading's box, and a card a group. */
function StartedWait() {
  const t = useMessages('home');
  return (
    <>
      <SectionHeading><span className="home-wait-words">{t('home:started.heading')}</span></SectionHeading>
      <div className="home-started-cards">
        {[0, 1].map((n) => (
          <div key={n} className="home-started-card">
            <span className="home-started-tile" />
            <span className="home-started-words" />
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * The section as a pure function of the store's state, split from the
 * store-connected component for the reason ./sections.tsx gives: a test
 * renders what `HomePanels.render()` pushed in a sandbox.
 */
export function StartedSectionView({ painted, started }: Pick<HomePanelsState, 'painted' | 'started'>) {
  const view = painted && started && started.mode === 'cards' ? started : null;
  return (
    <section
      id="home-started-section"
      data-panel-slot="started"
      // What the page answered, once it has: `cards`, `done` (both groups
      // finished, nothing drawn) or `none` (closed, or its read failed).
      // Absent in the prerender, which is still waiting for one.
      data-started-mode={painted ? (started ? started.mode : 'none') : undefined}
      className={view ? 'home-started' : painted ? 'hidden home-started' : 'hidden home-started home-beside-wait'}
      aria-hidden={painted ? undefined : true}
    >
      {painted ? null : <StartedWait />}
      {view ? (
        <>
          <SectionHeading action={<HideStarted />}>
            {view.heading}
          </SectionHeading>
          <div className="home-started-cards" data-started-cards="">
            {view.groups.map((group) => <GroupCard key={group.key} group={group} />)}
          </div>
        </>
      ) : null}
    </section>
  );
}

export function StartedSection() {
  return <StartedSectionView {...useStoreState(panelsStore)} />;
}
