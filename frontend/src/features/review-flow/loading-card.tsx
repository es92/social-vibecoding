/**
 * What stands where the run (./review-flow.tsx) opens while its votes are
 * read: a vote's card, drawn with the card's own classes, so the vote lands
 * where its placeholder stood.
 *
 * It holds what is already known. The way back works from the first frame,
 * so the bar's own arrow steps aside at once and not when the vote arrives
 * (app.css, "The card carries the page's way back"), and a project's own
 * Needs you says which project. Everything else is grey. The words are one
 * element with their bars as one picture (app.css `.rf-load-words`), so the
 * whole card is under twenty elements at any width.
 */

import type { ReactNode, RefObject } from 'react';

import { ChevronLeftIcon } from '@/components/ui/icons';

import { AppIconContent, appIconKind } from '../apps/app-card-view';

/** The project the card says it is in, when it can only be one. */
export interface LoadingFace {
  slug: string;
  name: string;
  /** Its icon, or neither while only its name is known: the tile is grey then. */
  icon_url?: string | null;
  icon_emoji?: string | null;
}

/** The round arrow that leads a card's top row and leaves the page, the same on the vote's card and here. */
export function CardBack({ label, onBack }: { label: string; onBack: () => void }): ReactNode {
  return (
    <button type="button" className="rf-round rf-back" data-rf-back="" aria-label={label} onClick={onBack}>
      <ChevronLeftIcon aria-hidden="true" width={18} height={18} strokeWidth="2.4" />
    </button>
  );
}

export function LoadingCard({ pageRef, safeRef, beside, underList, app, backName, onBack }: {
  /** The card and its probe, measured as the vote's card is (review-flow.tsx `measure`). */
  pageRef: RefObject<HTMLDivElement | null>;
  safeRef: RefObject<HTMLDivElement | null>;
  /** From 1280px what a change does is a card of its own beside it. */
  beside: boolean;
  /** Under a list, where the way back is the bar's. */
  underList: boolean;
  app?: LoadingFace | null;
  backName: string;
  onBack: () => void;
}): ReactNode {
  return (
    <div className="rf-page-wrap" data-rf-loading-card="" data-rf-beside={beside ? '' : undefined} data-rf-under-list={underList ? '' : undefined}>
      <div ref={pageRef} className="rf-page">
        <div ref={safeRef} className="rf-safe-probe" aria-hidden="true" />
        <div className="rf-top">
          <CardBack label={backName} onBack={onBack} />
          <p className="rf-top-where">
            {app ? (
              <>
                {app.icon_url === undefined ? <span className="rf-top-tile rf-load-bar" aria-hidden="true" /> : (
                  <span className="app-icon-tile rf-top-tile" data-icon={appIconKind(app as never)} aria-hidden="true">
                    <AppIconContent app={app as never} />
                  </span>
                )}
                {/* Name text, not interface text: the project as its people named it. */}
                <span className="rf-top-name">{app.name}</span>
              </>
            ) : <span className="rf-load-bar w-32" aria-hidden="true" />}
          </p>
          <span className="rf-round rf-bar-toggle" aria-hidden="true" />
        </div>
        {beside ? <div className="rf-desc-wrap rf-load-side" aria-hidden="true"><div className="rf-load-words" /></div> : null}
        <div className="rf-load-words" aria-hidden="true" />
        <div className="rf-picture rf-load-bar" aria-hidden="true" />
        <div className="rf-vrow" aria-hidden="true">
          <span className="rf-round rf-prev" />
          <span className="rf-choice"><i className="rf-load-bar" /><i className="rf-load-bar" /></span>
          <span className="rf-morph" />
        </div>
      </div>
    </div>
  );
}
