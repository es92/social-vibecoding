import type { ReactNode } from 'react';

import { ChatComposerBar } from '@/components/ui/chat';
import { Skeleton } from '@/components/ui/skeleton';
import { ThreadHeader as HeadRow } from '../dev-board/topic/thread-head';
import { PRIVATE, REPLIES, TALK, type Picture } from './loading-pictures';

/*
 * What stands in a conversation or a reply thread while it is read (survey
 * of loading placeholders, 26 Dec 2026, rows 9, 12 and 19).
 *
 * A conversation showed a small spinner near the top of a white page, though
 * it opens at its newest message, at the bottom; a thread showed a list's
 * rows. These are messages: a face, the line with the name and the time, and
 * the words' bubble, on both sides, where messages will be.
 *
 * ONE ELEMENT FOR ALL OF THEM. An opening recalculates the page's styles
 * several times, and a message's classes carry many rules: eleven shapes
 * drawn as rows (73 elements) made the messages come some 70 ms later on a
 * phone slowed four times. So the shapes are one picture (./loading-pictures.ts),
 * the mask of one element in the shared placeholder's grey
 * (@/components/ui/skeleton): the same picture in light and dark, and nothing
 * that looks a message up can take a shape for one.
 */

/** How many replies a thread shows while nobody has said how many it has. */
const REPLIES_UNKNOWN = 3;

/** One picture of shapes, as tall as they are. */
function Shapes({ kind, of }: { kind: string; of: Picture }): ReactNode {
  return (
    <Skeleton shape="block" className="animate-pulse rtl:-scale-x-100" aria-hidden="true"
      style={{ height: of.height, ...of.style }} data-messages-loading={kind} />
  );
}

/**
 * A conversation's messages on their way: from the bottom up, as the newest
 * are, and as tall as the transcript, so there is nothing to scroll.
 */
export function MessagesLoading({ label }: { label: string }): ReactNode {
  return (
    <>
      <div className="sr-only" role="status">{label}</div>
      <Skeleton shape="block" className="h-full animate-pulse rtl:-scale-x-100" aria-hidden="true"
        style={TALK.style} data-messages-loading="conversation" />
    </>
  );
}

/**
 * A private thread's messages on their way, from the top. The line over them
 * says so, to a screen reader too, so the shapes carry no label of their own;
 * a reply thread's (RepliesLoading) the same.
 */
export function PrivateThreadLoading(): ReactNode {
  return <Shapes kind="private" of={PRIVATE} />;
}

/** The message a reply thread hangs off, on its way. */
export function ThreadRootLoading(): ReactNode {
  return <Shapes kind="root" of={REPLIES[0]} />;
}

/**
 * A reply thread's replies on their way. `known` is how many the message
 * says it has (null when it has not been read): as many are drawn, four at
 * most, and none for a message nobody has replied to.
 */
export function RepliesLoading({ known = null }: { known?: number | null }): ReactNode {
  const shown = Math.min(known ?? REPLIES_UNKNOWN, REPLIES.length);
  return shown > 0 ? <Shapes kind="replies" of={REPLIES[shown - 1]} /> : null;
}

/** Gives an empty line its height, and takes no width. */
const LINE = '\u200b';

/** Words on their way in a line of their own: the line keeps its height, with a bar in it. */
export function LineLoading({ className, muted = false }: { className: string; muted?: boolean }): ReactNode {
  return (
    <span className="flex animate-pulse items-center" aria-hidden="true" data-line-loading="">{LINE}
      <Skeleton shape={muted ? 'muted' : 'line'} className={`max-w-full shrink ${className}`} />
    </span>
  );
}

/**
 * A conversation's head on its way: a link opened before the list has said
 * who the conversation is with. It takes the head's room from the start, so
 * the messages do not move down when the head arrives.
 */
export function HeadLoading(): ReactNode {
  return (
    <HeadRow
      attrs={{ 'data-head-loading': '', 'aria-hidden': 'true' }}
      tile={<Skeleton shape="circle" className="h-10 w-10 animate-pulse" />}
      text={(
        <>
          <div className="messages-thread-name"><LineLoading className="w-40" /></div>
          <div className="messages-thread-sub mt-0.5"><LineLoading className="w-24" muted /></div>
        </>
      )}
    />
  );
}

/** The message box on its way: its card, with nothing in it to press yet. */
export function ComposerLoading({ thread = false }: { thread?: boolean }): ReactNode {
  return (
    <ChatComposerBar className={`messages-composer${thread ? ' messages-composer-thread' : ''}`} aria-hidden="true" data-composer-loading="">
      <div className="messages-composer-card">
        <div className="flex h-9 items-center px-2 md:h-10"><Skeleton shape="muted" className="w-32 animate-pulse" /></div>
      </div>
    </ChatComposerBar>
  );
}
