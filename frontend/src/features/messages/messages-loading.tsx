import type { ReactNode } from 'react';

import { ChatComposerBar } from '@/components/ui/chat';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { ThreadHeader as HeadRow } from '../dev-board/topic/thread-head';

/*
 * What stands in a conversation or a reply thread while it is read (survey
 * of loading placeholders, 26 Dec 2026, rows 9, 12 and 19).
 *
 * A conversation showed a small spinner near the top of a white page, though
 * it opens at its newest message, at the bottom; a thread showed a list's
 * rows. These are messages: a face, the line with the name and the time, and
 * the words' bubble, on both sides, where messages will be.
 *
 * The rows are drawn with the real row's own classes (`messages-message` and
 * the rest, ./message-row-view.tsx), which own the padding, the gap, the
 * side and the line's height in app.css, so they move with the real ones.
 * The greys, the pulse and the one line a screen reader hears are the shared
 * placeholder's (@/components/ui/skeleton). They carry no message id: nothing
 * that looks a message up finds one.
 */

/** One message: whose side it is on, and whether its words take one line or two. */
interface Shape { mine: boolean; two: boolean; width: string }

// Of the words' column; the widest is a bubble's own limit (app.css).
const WIDE = 'w-[78%]';
const MIDDLE = 'w-1/2';
const NARROW = 'w-2/5';
/** Gives an empty line its height, and takes no width. */
const LINE = '\u200b';

/** A conversation's, oldest first; it is cut off at the top, so it ends the same at every height. */
const TALK: readonly Shape[] = [
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: NARROW },
  { mine: false, two: false, width: MIDDLE }, { mine: false, two: true, width: WIDE },
  { mine: true, two: true, width: MIDDLE }, { mine: false, two: false, width: MIDDLE },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: NARROW },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: MIDDLE },
  { mine: false, two: false, width: MIDDLE },
];

/** A thread's replies under the message it hangs off. */
const REPLIES: readonly Shape[] = [
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: MIDDLE },
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: NARROW },
];

/** A private thread with Homeroom bot: the person's words, and its answer. */
const WITH_BOT: readonly Shape[] = [
  { mine: true, two: false, width: MIDDLE }, { mine: false, two: true, width: WIDE },
  { mine: true, two: false, width: NARROW }, { mine: false, two: true, width: WIDE },
];

/** How many replies a thread shows while nobody has said how many it has. */
const REPLIES_UNKNOWN = 3;

function MessageShape({ mine, two, width, faces }: Shape & { faces: boolean }): ReactNode {
  // In a conversation your own message has no face and theirs has a 32px one;
  // in a private thread with the bot both sides have a 36px one (app.css).
  const row = faces
    ? `messages-message${mine ? ' messages-message-self messages-message-end' : ''}`
    : `messages-message messages-message-bubble${mine ? ' messages-message-self' : ''}`;
  return (
    <div className={`${row} shrink-0`}>
      {faces || !mine ? <Skeleton shape="circle" className={faces ? 'h-9 w-9' : 'h-8 w-8'} /> : null}
      <div className={faces ? 'min-w-0 flex-1' : 'min-w-0 flex-1 messages-bubble-wrap'}>
        <div className="messages-message-head">
          <span className="inline-flex items-center">{LINE}
            <Skeleton shape="muted" className={mine && !faces ? 'w-10' : 'w-28'} />
          </span>
        </div>
        <Skeleton shape="muted" className={`${faces ? 'mt-1 ' : ''}rounded-2xl ${two ? 'h-[60px]' : 'h-[38px]'} ${width}`} />
      </div>
    </div>
  );
}

/**
 * A conversation's messages on their way: from the bottom up, as the newest
 * are, and as tall as the transcript, so there is nothing to scroll.
 */
export function MessagesLoading({ label }: { label: string }): ReactNode {
  return (
    <SkeletonGroup label={label} className="flex h-full flex-col justify-end overflow-hidden" data-messages-loading="conversation">
      {TALK.map((shape, i) => <MessageShape key={i} {...shape} faces={false} />)}
    </SkeletonGroup>
  );
}

/**
 * A private thread's messages on their way, from the top. The line over them
 * says so, to a screen reader too, so the shapes carry no label of their own;
 * a reply thread's (RepliesLoading) the same.
 */
export function PrivateThreadLoading(): ReactNode {
  return (
    <div className="animate-pulse" aria-hidden="true" data-messages-loading="private">
      {WITH_BOT.map((shape, i) => <MessageShape key={i} {...shape} faces />)}
    </div>
  );
}

/** The message a reply thread hangs off, on its way. */
export function ThreadRootLoading(): ReactNode {
  return (
    <div className="animate-pulse" aria-hidden="true" data-messages-loading="root">
      <MessageShape mine={false} two width={WIDE} faces={false} />
    </div>
  );
}

/**
 * A reply thread's replies on their way. `known` is how many the message
 * says it has (null when it has not been read): as many are drawn, four at
 * most, and none for a message nobody has replied to.
 */
export function RepliesLoading({ known = null }: { known?: number | null }): ReactNode {
  const shown = REPLIES.slice(0, known ?? REPLIES_UNKNOWN);
  if (!shown.length) return null;
  return (
    <div className="animate-pulse" aria-hidden="true" data-messages-loading="replies">
      {shown.map((shape, i) => <MessageShape key={i} {...shape} faces={false} />)}
    </div>
  );
}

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
