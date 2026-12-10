/** The projects the viewer has a live change in, one card each: two full rows
 *  of them, and the rest behind Show more. */
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMessages } from '../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';

type Project = { sessionId: number; title: string; appSlug: string; appName: string; appIconEmoji?: string | null; appIconUrl?: string | null; mergedAt?: string | null };

/** Rows of cards shown before Show more: two, so the folded grid always ends
 *  on a full row ("projects you helped build should have a 'show more' after
 *  a few"). */
export const FOLDED_ROWS = 2;

/** Columns assumed until the grid has been measured, and in a prerender: a
 *  phone's two (app.css, under 640px), so a phone never flashes more. */
const FIRST_COLUMNS = 2;

/**
 * How many cards a row of the grid holds. The CSS decides it (as many 11rem
 * columns as fit, two on a phone), so it is read off the grid itself, its
 * computed track list, and read again whenever the grid's width changes;
 * communities/card.tsx's useLeadCount reads its grid the same way. The tracks
 * an `auto-fill` grid leaves empty still count, so a folded grid measures the
 * same as an open one.
 */
function useGridColumns(grid: HTMLElement | null): number {
  const [columns, setColumns] = useState(FIRST_COLUMNS);
  useIsomorphicLayoutEffect(() => {
    if (!grid || typeof window === 'undefined') return undefined;
    const measure = () => {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter((track) => /^[\d.]+px$/.test(track)).length;
      if (tracks) setColumns(tracks);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(grid);
    return () => watch.disconnect();
  }, [grid]);
  return columns;
}

/**
 * After Show less: bring the section's heading back into view when it has
 * gone up under the header (or past it), so the reader is not left below a
 * section that just shrank. On a phone the page itself scrolls beneath a
 * fixed header (with the install strip above it), on a wide screen the
 * screen does, so neither scrollIntoView nor a CSS margin knows where the
 * header ends: its own bottom is read, as the tour does
 * (first-session/index.tsx), and the heading lands 16px under it.
 */
function returnToHeading(section: HTMLElement) {
  const header = document.getElementById('platform-header')?.getBoundingClientRect();
  const below = (header && header.height ? Math.max(0, header.bottom) : 0) + 16;
  const lift = below - section.getBoundingClientRect().top;
  if (lift <= 0) return;
  let scroller: Element | null = section.parentElement;
  while (scroller && scroller !== document.body) {
    const y = getComputedStyle(scroller).overflowY;
    if ((y === 'auto' || y === 'scroll') && scroller.scrollHeight > scroller.clientHeight) break;
    scroller = scroller.parentElement;
  }
  if (!scroller || scroller === document.body) scroller = document.scrollingElement;
  if (scroller) scroller.scrollTop -= lift;
}

/** The card's square: the project's own logo (#7153), else its emoji, else its
 *  first letter. A picture that fails to load falls back the same way, so the
 *  card never shows a broken image. Decorative — the name is in the heading. */
function ProjectIcon({ project }: { project: Project }) {
  const [failed, setFailed] = useState<string | null>(null);
  const picture = project.appIconUrl && failed !== project.appIconUrl ? project.appIconUrl : null;
  return (
    <span className="profile-project-icon" aria-hidden="true">
      {picture
        ? <img src={picture} alt="" loading="lazy" onError={() => setFailed(picture)} />
        : project.appIconEmoji || project.appName.slice(0, 1)}
    </span>
  );
}

/**
 * The cards, in the order given (newest live change first). Past two full
 * rows the rest wait behind one quiet Show more under the grid, which shows
 * them all in place; it then reads Show less, and folding takes the reader
 * back up to the section's heading when the rows they were reading are gone.
 * With two rows or fewer there is no button. Everything is shown at once
 * rather than a step at a time: the read caps the list at 100 projects
 * (SUMMARY_PROJECTS_LIMIT in src/routes/profile.js), each card is a link and a
 * lazy picture, and one press back to two rows keeps Show less honest.
 */
export function ProfileLiveProjects({ projects }: { projects: Project[] }) {
  const t = useMessages('profile');
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const section = useRef<HTMLElement | null>(null);
  const folding = useRef(false);
  const fits = useGridColumns(grid) * FOLDED_ROWS;
  const more = projects.length > fits;
  const shown = more && !open ? projects.slice(0, fits) : projects;

  // After a fold has drawn, back to the heading (returnToHeading). Focus
  // stays on the button, which is still under the grid, two rows down.
  useIsomorphicLayoutEffect(() => {
    if (open || !folding.current) return;
    folding.current = false;
    if (section.current) returnToHeading(section.current);
  }, [open]);

  return (
    <section id="profile-live-projects" ref={section}>
      <h2>{t('profile:projects.title')}</h2>
      <p>{t('profile:projects.intro')}</p>
      {projects.length ? <div className="profile-project-grid" id="profile-project-grid" ref={setGrid}>
        {shown.map((project) => (
          <a key={project.appSlug} href={`#app/${encodeURIComponent(project.appSlug)}`} className="profile-project-card">
            <ProjectIcon project={project} />
            <h3>{project.appName}</h3>
            <p>{t('profile:projects.latest', { title: project.title })}</p>
          </a>
        ))}
      </div> : <p className="profile-project-empty">{t('profile:projects.empty')}</p>}
      {more ? (
        <Button
          type="button"
          variant="pillNeutral"
          ink="neutral"
          size="sm"
          // `profile-project-more` styles nothing: it is the hook a test or a
          // check selects on.
          className="profile-project-more mt-3"
          aria-expanded={open}
          aria-controls="profile-project-grid"
          onClick={() => {
            if (open) folding.current = true;
            setOpen(!open);
          }}
        >
          {open ? t('profile:projects.showLess') : t('profile:projects.showMore')}
        </Button>
      ) : null}
    </section>
  );
}
