/**
 * THE APP PAGE'S BANNER (Round 2 of the app and community pages, 15 Dec
 * 2026): one header for a project's page, whoever is looking. It heads the
 * signed-out project page (./guest-project.tsx) and the project's hub for
 * somebody signed in (../dev-board/workshop/community-card.tsx): not joined,
 * opened from an invite link, or a member. The hub had a hero of its own for
 * members and this card only for people still deciding; a member now keeps
 * the same banner after joining, so nothing moves when they do.
 *
 *   - It stands on the brand's sky (public/brand/sky.webp), in light and
 *     dark, never on the project's colour: the colour stays behind the
 *     picture, and on the signed-in top bar.
 *   - Its picture leads (ProjectPreview): the project's preview loop where
 *     its group voted one in, playing on its own with a pause button and
 *     "Preview"; a still under reduced motion, Data Saver or
 *     "Play previews" off (lib/card-previews.ts previewsAllowed). Without a
 *     loop it is the featured illustration, and without that the icon on
 *     the project's colour, the same picture Discover's card shows
 *     (./guest-discover.tsx GuestCover). Where pressing it opens the app it
 *     says so, "Open full screen", at its foot.
 *   - Beside it, or under it on a narrow column: a line about the viewer
 *     ("You're a member"), the tile and the name, what the project says it
 *     is (two lines at most), who is around, then the buttons.
 *   - WITH NO PICTURE the words stand alone on the sky: Homeroom's own
 *     community has no app, and a project whose first version is still
 *     being built has none to show yet.
 *
 * `BannerFrame` is the sky and its two columns. `ProjectCard` fills the
 * words' column itself, for the pages that hand it buttons; the member's
 * hub fills it with its own hero (the roster's door, the invite line, the
 * audience change up for a vote), which is why the frame is exported.
 * One block of `public/css/app.css` ("THE APP PAGE'S BANNER") draws both
 * from `--apb-*` tokens.
 *
 * THE ISLAND RULES. The first render is the still and nothing else: the
 * video mounts after the island does, so the prerender and the first client
 * render agree, nothing is fetched until it may play, and a loop that fails
 * leaves the still with nothing on the console.
 */

import { type CSSProperties, type ReactNode, type Ref, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ArrowTopRightOnSquareIcon, EllipsisHorizontalIcon, PauseIcon, PlayIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

import { useMessages } from '../../lib/i18n/react';
import { markPreviewFailed, onPreviewsPref, previewFailed, previewsAllowed } from '../../lib/card-previews';
import { GuestIcon } from './guest-discover';
import type { GuestApp } from './guest-data';

/** The picture a project's card can show: what its group voted in. */
export interface ProjectCover {
  illustration_url?: string | null;
  illustration_dark_url?: string | null;
  preview_url?: string | null;
}

/** Which page the banner heads: the hub's column, or the wider signed-out page. */
export type ProjectCardPlace = 'hub' | 'guest';

/**
 * The banner's buttons, shared by both pages' callers. The page's one main
 * action is the sun pill and grows to fill the row; a second action beside
 * it is the white pill; the ⋯ is the white round one. Their size, colours
 * and press are the banner's own (app.css `.apb-btn`), the same in light
 * and dark, and one rule for both pages: the hub's older rules for its
 * hero's buttons weigh more than a utility class does.
 */
export const CARD_MAIN_BTN = 'apb-btn apb-btn-sun apb-btn-grow';
export const CARD_SECOND_BTN = 'apb-btn apb-btn-white apb-btn-grow';
export const CARD_ROUND_BTN = 'apb-btn apb-btn-white apb-btn-round';

/** A white card on the page, the GroupedList values: 20px, one hairline. */
export const PEOPLE_CARD = 'rounded-[20px] bg-white shadow-[inset_0_0_0_1px_var(--app-sheet-line)] dark:bg-zinc-900';

/**
 * The banner's picture, 16:10. A loop plays over the still once the island has
 * mounted and only where previews may play; the pause button stops it and
 * plays it again. Anything that goes wrong with the loop leaves the still.
 *
 * WITH `onOpen` THE PICTURE IS PRESSED TO OPEN THE APP (27 Nov 2026): it is
 * a picture of the running app, and people press it expecting the app. One
 * layer over the picture takes the press and hands the caller the picture's
 * own box, which the app then grows out of (features/auth/landing.tsx), and
 * it says what the press does, "Open full screen", in a pill at its foot.
 * It is for a pointer or a finger only: the banner's Open button beside it is
 * the same action with a name, so the layer is out of the tab order and
 * hidden from a screen reader, which would otherwise hear Open twice. The
 * pause button and its label are drawn after it and stay on top.
 */
export function ProjectPreview({ app, cover, hero = false, onOpen }: {
  app: GuestApp;
  cover: ProjectCover | null | undefined;
  /** The picture a Discover card grows into as the page opens (./card-morph.ts). */
  hero?: boolean;
  /** Press the picture to open the app; handed the picture's box to grow from. */
  onOpen?: (from: HTMLElement) => void;
}) {
  const t = useMessages('auth');
  const src = cover?.preview_url || null;
  const still = cover?.illustration_url || null;
  const dark = cover?.illustration_dark_url || null;
  const video = useRef<HTMLVideoElement>(null);
  // Mounted after the first render, so the prerender is the still alone.
  const [canPlay, setCanPlay] = useState(false);
  const [paused, setPaused] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const read = () => setCanPlay(!!src && previewsAllowed() && !previewFailed(src));
    read();
    return onPreviewsPref(read);
  }, [src]);
  useEffect(() => {
    const v = video.current;
    if (!canPlay || !v) return;
    v.muted = true;
    if (paused) { v.pause(); return; }
    try {
      const played = v.play();
      if (played && typeof played.catch === 'function') played.catch(() => setPaused(true));
    } catch { setPaused(true); }
  }, [canPlay, paused]);
  return (
    <div data-project-preview="" data-guest-hero={hero ? '' : undefined} className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-black/15">
      {still ? (
        <>
          <img src={still} alt="" draggable={false} className={cn('absolute inset-0 h-full w-full object-cover', dark ? 'dark:hidden' : '')} />
          {dark ? <img src={dark} alt="" draggable={false} className="absolute inset-0 hidden h-full w-full object-cover dark:block" /> : null}
        </>
      ) : (
        <span className="absolute inset-0 flex items-center justify-center bg-white/10">
          <GuestIcon app={app} size="xl" eager />
        </span>
      )}
      {canPlay && src ? (
        <video
          ref={video}
          src={src}
          poster={still || undefined}
          muted
          loop
          playsInline
          autoPlay
          preload="auto"
          tabIndex={-1}
          disablePictureInPicture
          aria-hidden="true"
          data-project-preview-video=""
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-200 motion-reduce:transition-none', shown ? 'opacity-100' : 'opacity-0')}
          onPlaying={() => setShown(true)}
          onError={() => { markPreviewFailed(src); setCanPlay(false); }}
        />
      ) : null}
      {onOpen ? (
        <Button
          type="button"
          variant="unstyled"
          size="none"
          ink="none"
          tabIndex={-1}
          aria-hidden="true"
          data-project-preview-open=""
          className="absolute inset-0 flex h-full w-full cursor-pointer items-end justify-end rounded-2xl p-2.5 hover:bg-white/10"
          onClick={(e) => onOpen(e.currentTarget.parentElement || e.currentTarget)}
        >
          <span data-project-preview-open-label="" className="apb-open-pill inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
            <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('auth:guest.project.card.openFullScreen')}
          </span>
        </Button>
      ) : null}
      {canPlay && src ? (
        <div className="absolute bottom-2.5 start-2.5 flex items-center gap-1.5">
          <button
            type="button"
            data-project-preview-pause=""
            aria-pressed={paused}
            aria-label={paused ? t('auth:guest.project.card.play') : t('auth:guest.project.card.pause')}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-950/75 text-white hover:bg-zinc-950/90"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <PlayIcon className="h-4 w-4" aria-hidden="true" /> : <PauseIcon className="h-4 w-4" strokeWidth="3" aria-hidden="true" />}
          </button>
          <span className="rounded-full bg-zinc-950/75 px-2.5 py-1 text-[12px] font-bold text-white">{t('auth:guest.project.card.previewLabel')}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The sky and its two columns: the picture, then the words. With no
 * `picture` the words have the banner to themselves. `color` is the
 * project's, kept behind the picture (`--apb-color`).
 */
export function BannerFrame({ place, picture = null, color, children, cardRef, className, ...data }: {
  place: ProjectCardPlace;
  picture?: ReactNode;
  /** The project's colour, or a CSS value that resolves to it. */
  color?: string;
  children: ReactNode;
  cardRef?: Ref<HTMLElement>;
  className?: string;
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <section
      ref={cardRef}
      data-app-banner={place}
      data-app-banner-bare={picture ? undefined : ''}
      {...data}
      className={cn('apb', className)}
      style={color ? ({ '--apb-color': color } as CSSProperties) : undefined}
    >
      {picture ? <div className="apb-pic" data-app-banner-pic="">{picture}</div> : null}
      <div className="apb-words" data-app-banner-words="">{children}</div>
    </section>
  );
}

/**
 * The banner, filled: the tile and the name, the description, who is around
 * and the buttons. `actions` is one row of buttons (the main one growing to
 * fill, a second beside it, the ⋯ last); `chip` leads the words with a line
 * about the viewer; `people` stands over the buttons; `note` hangs under
 * them. `cover: false` draws no picture at all.
 */
export function ProjectCard({ place, app, cover, color, description, actions, chip = null, people = null, note = null, headingLevel = 1, cardRef, onOpenPicture, ...data }: {
  place: ProjectCardPlace;
  /** The project's identity: its slug, name and icon. */
  app: GuestApp;
  /** What the picture shows; `false` for a banner with no picture. */
  cover: ProjectCover | null | undefined | false;
  /** The project's colour, or a CSS value that resolves to it. */
  color: string;
  description?: string | null;
  actions: ReactNode;
  chip?: ReactNode;
  people?: ReactNode;
  note?: ReactNode;
  /** The page's one large heading by default. */
  headingLevel?: 1 | 2;
  cardRef?: Ref<HTMLElement>;
  /** Pressing the picture opens the app (ProjectPreview `onOpen`). */
  onOpenPicture?: (from: HTMLElement) => void;
} & { [key: `data-${string}`]: string | undefined }) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <BannerFrame
      place={place}
      color={color}
      cardRef={cardRef}
      data-project-card={place}
      {...data}
      picture={cover === false ? null : <ProjectPreview app={app} cover={cover} hero={place === 'guest'} onOpen={onOpenPicture} />}
    >
      {chip}
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="apb-tile shrink-0 rounded-2xl"><GuestIcon app={app} size="lg" eager /></span>
        <Heading data-project-card-name="" className="apb-name min-w-0 [overflow-wrap:anywhere]">
          {app.name}
        </Heading>
      </div>
      {description ? (
        <p data-project-card-description="" className="apb-desc line-clamp-2">
          {description}
        </p>
      ) : null}
      {people}
      <div data-project-card-actions="" className="apb-actions">{actions}</div>
      {note}
    </BannerFrame>
  );
}

/**
 * Who is around, on one line over the buttons: up to four small faces, then
 * the line's words. The faces are decoration (the words carry the numbers),
 * so the caller hands them in already hidden from a screen reader.
 */
export function BannerPeople({ faces = null, children, ...data }: {
  faces?: ReactNode;
  children: ReactNode;
} & { [key: `data-${string}`]: string | undefined }) {
  return (
    <div {...data} className="apb-people">
      {faces}
      <span className="apb-people-words">{children}</span>
    </div>
  );
}

/** One row of the banner's ⋯ menu. */
export interface BannerMoreItem {
  key: string;
  icon: ReactNode;
  label: string;
  onSelect: () => void;
}

/**
 * The banner's ⋯ where the page has no menu of its own (the signed-out
 * page: Share and Use as template): the white round button, last in the row,
 * and a short menu hung under it from the row's end. Escape or a press
 * outside closes it; the arrows move between its rows. The hub's ⋯ is its
 * own (../dev-board/actions-row.tsx DevPlusMenu), restyled by the banner.
 */
export function BannerMore({ label, items }: { label: string; items: BannerMoreItem[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const rows = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    rows()[0]?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        button.current?.focus({ preventScroll: true });
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const all = rows();
      if (!all.length) return;
      e.preventDefault();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (at + 1) % all.length : (at - 1 + all.length) % all.length;
      all[next].focus({ preventScroll: true });
    };
    const onDown = (e: Event) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);
  return (
    <div ref={root} className="apb-more relative shrink-0" data-banner-more="">
      <button
        ref={button}
        type="button"
        data-banner-more-button=""
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={CARD_ROUND_BTN}
        onClick={() => setOpen((o) => !o)}
      >
        <EllipsisHorizontalIcon className="h-5 w-5" aria-hidden="true" />
      </button>
      {open ? (
        <div role="menu" aria-label={label} data-banner-more-menu="" className="apb-menu">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              data-banner-more-item={item.key}
              onClick={() => { setOpen(false); item.onSelect(); }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
