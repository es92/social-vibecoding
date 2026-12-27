/**
 * A STRIP ABOVE A TOPIC'S ROOM: the topic's figures (topic-figures.tsx) and
 * its open problems (topic-signals.tsx). Both are a label over a card, and
 * both share one screen with the messages, so the frame is one component and
 * the rules on who gives way to whom are one block (app.css, "THE CHANNEL
 * KEEPS ITS ROOM").
 *
 * ON A PHONE A STRIP IS ONE LINE, closed when the page opens, and a tap opens
 * what is under it. Eleven figures or six problems are taller than a phone,
 * and the channel under them was left 20px for its messages:
 *
 *   ╭──────────────────────────────────────────────────╮
 *   │ 11 figures · 2 miss their target · last 7 days  ⌄ │
 *   ╰──────────────────────────────────────────────────╯
 *   ╭──────────────────────────────────────────────────╮
 *   │ 6 open problems · 2 waiting for a person        ⌄ │
 *   ╰──────────────────────────────────────────────────╯
 *
 * Both the line and the card are in the document, and app.css shows one or
 * the other by the window's size: under 768px, and on a phone held sideways,
 * the line. Whether it is open is not kept: people come here for the
 * messages, and a line that opens itself would take their room again. ONE
 * STRIP IS OPEN AT A TIME, because two leave a small phone no messages: the
 * channel holds which (project-discussion.tsx), and opening one closes the
 * other. A wider page draws both cards, whatever is open.
 *
 * AT EVERY SIZE THE CHANNEL KEEPS ITS ROOM: a card taller than what is left
 * scrolls in its place. `gives` says a strip can be cut short that way; one
 * that is a line or a row tall has nothing to give.
 */

import { useId, useRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/grouped-list';
import { ChevronDownIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { useKeepRoom } from '../../../lib/kept-room';

/** Which strip is open on a phone, as the channel holds it. */
export interface StripOpen {
  open?: boolean;
  onToggle?: () => void;
}

/** How much of a strip's card is scrolled out of sight. */
function cardCut(strip: HTMLElement): number {
  const card = strip.querySelector('.dev-ws-topic-strip-card');
  return card ? card.scrollHeight - card.clientHeight : 0;
}

/** `data-*` attributes for the strip's parts. */
type Marks = Record<`data-${string}`, string | number | undefined>;

export function TopicStrip({ className, label, heading, line, toggle, open = false, onToggle, gives, room = null, as = '', marks, children }: StripOpen & {
  className?: string;
  /** The strip's accessible name. */
  label: string;
  /** What stands over the card on a wider page. */
  heading: ReactNode;
  /** What the phone's line says. */
  line: ReactNode;
  /** The attribute that names the line's button. */
  toggle: Marks;
  /** It can be cut short, and scrolls. */
  gives: boolean;
  /** Keep the strip's height under this name (lib/kept-room.ts), as `as`. */
  room?: string | null;
  as?: string;
  marks?: Marks;
  children: ReactNode;
}): ReactNode {
  const strip = useRef<HTMLElement | null>(null);
  // An open line is not kept: the next visit starts closed.
  useKeepRoom(strip, open ? null : room, as, cardCut);
  const panel = useId();
  return (
    <section
      ref={strip}
      className={cn('dev-ws-topic-strip', className)}
      aria-label={label}
      {...marks}
      data-strip-gives={gives ? '' : undefined}
      data-strip-open={open ? '' : undefined}
    >
      <Button
        type="button"
        variant="unstyled"
        size="none"
        ink="none"
        className="dev-ws-topic-strip-line"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
        {...toggle}
      >
        <span className="dev-ws-topic-strip-text">{line}</span>
        <ChevronDownIcon aria-hidden="true" />
      </Button>
      <div className="dev-ws-topic-strip-head">
        <SectionHeader className="p-0">{heading}</SectionHeader>
      </div>
      <div id={panel} className="dev-ws-topic-strip-panel">{children}</div>
    </section>
  );
}

/**
 * The strip's room while it is read: on a phone the line's, which is as tall
 * whatever it says; on a wider page `children`, at `height` when this device
 * kept one. With no `children` it is the phone's line alone.
 */
export function TopicStripLoading({ className, height, gives = false, children, ...marks }: HTMLAttributes<HTMLElement> & Marks & {
  height?: number | null;
  gives?: boolean;
}): ReactNode {
  return (
    <section
      className={cn('dev-ws-topic-strip dev-ws-topic-strip-loading', !children && 'dev-ws-topic-strip-line-only', className)}
      style={height ? { '--strip-kept': `${height}px` } as CSSProperties : undefined}
      aria-hidden="true"
      {...marks}
      data-strip-gives={gives ? '' : undefined}
    >
      <div className="dev-ws-topic-strip-line"><Skeleton shape="muted" className="loading-shape w-1/2" /></div>
      {children ? (
        <>
          <div className="dev-ws-topic-strip-head loading-shape"><Skeleton shape="muted" className="w-24" /></div>
          <div className="dev-ws-topic-strip-panel">{children}</div>
        </>
      ) : null}
    </section>
  );
}
