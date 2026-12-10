/**
 * A CARD UNDER ALL COMMUNITIES (10 Dec 2026, option B, "twins with a
 * breakdown bar on both"). The Communities page's Needs you and All workshop
 * threads (./all-cards.tsx) are this one card, drawn the same way, so the
 * two read as a pair (app.css, THE COMMUNITIES PAGE'S ALL COMMUNITIES):
 *
 *   ┌──────────────────────────────────────────────┐
 *   │  19   Needs you                              │
 *   │       12 votes · 4 answers · 3 more…      ›  │
 *   │       ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ ▬▬▬▬▬▬ ▬▬▬▬           │
 *   └──────────────────────────────────────────────┘
 *
 * Its number, at a fixed width so the two names line up; its name over one
 * grey line of what the number is made of (each part that is not zero,
 * joined with " · "); a bar with one segment for each part, in the same
 * order and as long as its share; and the chevron, all centred down the
 * card. `tone` "accent" (it asks for you: Needs you) draws the number and
 * the name in the accent and the bar in its shades, darkest first; "ink"
 * draws them in ink and gives each part its own grey (`shade`), so a part
 * keeps its grey when another is left out. With nothing in it, the number is
 * a grey 0, the line says why and there is no bar: a settled state gets no
 * colour. While it is read, the number is a quiet block and the line empty;
 * a read that failed (`unread`) leaves the number's place empty and the line
 * says so.
 *
 * The whole card is one link to the page it sums up. Its accessible name
 * carries the words (`label`); the number, name, line and bar are drawn for
 * the eye, and the bar is hidden from a screen reader.
 *
 * ONE LINE. The line never wraps. When the card is too narrow for it and the
 * line has a short form (`shortLine`: "130 done" for "130 done this week"),
 * the short form is shown instead; what still does not fit ends in an
 * ellipsis. Which one fits is measured, not guessed from the window, so it
 * holds in every language: both forms are laid out in the same place and
 * only the one that fits is visible.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { ChevronRightIcon } from '@/components/ui/icons';

/** One part of the card's number: a segment of its bar. */
export interface SummaryPart {
  key: string;
  n: number;
  /** Its grey on an ink card, 0 (ink) to 3 (lightest). An accent card shades its parts by their order. */
  shade?: number;
}

export interface SummaryCardProps {
  /** `data-ai-sheet`: the declared checks find each card by it. */
  sheet: 'needs' | 'threads';
  /** The page it opens. */
  href: string;
  name: string;
  /** The card's number; null while it is read, or when it could not be. */
  count: number | null;
  /** Its numbers could not be read. */
  unread?: boolean;
  /** The grey line: its parts joined, why it is 0, or that it could not be read. */
  line: string;
  /** The line with its parts' short forms, for a card too narrow for `line`. */
  shortLine?: string;
  /** The parts that are not zero, in the line's order. */
  parts: readonly SummaryPart[];
  tone: 'accent' | 'ink';
  /** The link's accessible name; while it is read, its words are its name. */
  label?: string;
}

const SHADES = 4;

/** Whether the whole line fits on its one line, measured each time the card's width changes. */
function useLineFits(line: string, shortLine: string | undefined) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  const swaps = !!shortLine && shortLine !== line;
  useEffect(() => {
    const el = ref.current;
    if (!swaps || !el) {
      setFits(true);
      return undefined;
    }
    const check = () => setFits(el.scrollWidth <= el.clientWidth + 1);
    check();
    let live = true;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    observer?.observe(el);
    // A web font that lands later changes the line's width, not the card's.
    void document.fonts?.ready?.then(() => { if (live) check(); });
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [line, shortLine, swaps]);
  return { ref, swaps, fits: !swaps || fits };
}

export function SummaryCard({ sheet, href, name, count, unread = false, line, shortLine, parts, tone, label }: SummaryCardProps): ReactNode {
  const { ref, swaps, fits } = useLineFits(line, shortLine);
  const bar = !!count && parts.length > 0;
  return (
    <div
      className="all-card"
      data-ai-sheet={sheet}
      data-all-card-tone={tone}
      data-owe={tone === 'accent' && count ? '' : undefined}
      data-empty={count === 0 ? '' : undefined}
      data-unread={unread ? '' : undefined}
    >
      <h3 className="m-0">
        <a href={href} className="all-card-head" aria-label={label} data-board-card-door="">
          <span className="all-card-n" aria-hidden="true" data-board-card-n="">{count == null ? '' : count}</span>
          <span className="all-card-text">
            <span className="all-card-name">{name}</span>
            <span className="all-card-line" data-all-card-line="">
              <span ref={ref} data-all-card-line-long="" data-hidden={fits ? undefined : ''}>{line}</span>
              {swaps ? <span data-all-card-line-short="" data-hidden={fits ? '' : undefined}>{shortLine}</span> : null}
            </span>
            {bar ? (
              <span className="all-card-bar" aria-hidden="true" data-all-card-bar="">
                {parts.map((part, i) => (
                  <i
                    key={part.key}
                    data-part={part.key}
                    data-shade={tone === 'accent' ? Math.min(i, SHADES - 1) : Math.min(part.shade ?? i, SHADES - 1)}
                    style={{ flexGrow: part.n }}
                  />
                ))}
              </span>
            ) : null}
          </span>
          <ChevronRightIcon className="all-card-chev" aria-hidden="true" />
        </a>
      </h3>
    </div>
  );
}
