import type { CSSProperties, ReactNode } from 'react';

import { ChatComposerBar } from '@/components/ui/chat';
import { Skeleton } from '@/components/ui/skeleton';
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
 * ONE ELEMENT FOR ALL OF THEM. An opening recalculates the page's styles
 * several times, and a message's classes carry many rules: eleven shapes
 * drawn as rows (66 elements) made the messages come 70 to 100 ms later on a
 * phone slowed four times. So the shapes are one picture, the mask of one
 * element in the shared placeholder's grey (@/components/ui/skeleton): the
 * same picture in light and dark, and nothing that looks a message up can
 * take a shape for one. The numbers below are where message-row-view.tsx and
 * app.css put a loaded message's parts.
 */

/** One message: whose side it is on, whether its words take one line or two, and their width in percent. */
interface Shape { mine: boolean; two: boolean; width: number }

/** Where a message's parts stand in its row, in px. */
interface Look {
  face: number; faceTop: number;
  /** Your own message has its face too, on its own side. */
  bothFaces: boolean;
  nameTop: number; wordsTop: number;
  /** From the row's start to the name, and to the words. */
  name: number; words: number;
  /** From your own message's words to the row's end. */
  end: number;
  /** A row's height with one line of words, and with two. */
  one: number; two: number;
}

const FACE_START = 16;
const CHAT: Look = { face: 32, faceTop: 7, bothFaces: false, nameTop: 12, wordsTop: 30, name: 62, words: 58, end: 16, one: 75, two: 97 };
const WITH_BOT: Look = { face: 36, faceTop: 8, bothFaces: true, nameTop: 15, wordsTop: 36, name: 64, words: 64, end: 64, one: 82, two: 104 };

/**
 * The shapes as a mask, and how tall they are. The picture has no size of
 * its own, so its percentages are the element's width; a part on your own
 * side is placed from the end and moved back by a number of px.
 */
function picture(shapes: readonly Shape[], look: Look): { height: number; style: CSSProperties } {
  const parts: string[] = [];
  let top = 0;
  for (const { mine, two, width } of shapes) {
    const r = look.face / 2;
    if (look.bothFaces || !mine) {
      const at = mine ? `cx="100%" transform="translate(-${FACE_START + r})"` : `cx="${FACE_START + r}"`;
      parts.push(`<circle ${at} cy="${top + look.faceTop + r}" r="${r}"/>`);
    }
    // A name, or for your own message in a conversation the time alone.
    const line = mine && !look.bothFaces ? 40 : 112;
    const lineAt = mine ? `x="100%" transform="translate(-${line + look.end + look.name - look.words})"` : `x="${look.name}"`;
    parts.push(`<rect ${lineAt} y="${top + look.nameTop}" width="${line}" height="10" rx="4" opacity=".7"/>`);
    const wordsAt = mine ? `x="${100 - width}%" transform="translate(-${look.end})"` : `x="${look.words}"`;
    parts.push(`<rect ${wordsAt} y="${top + look.wordsTop}" width="${width}%" height="${two ? 60 : 38}" rx="16" opacity=".7"/>`);
    top += two ? look.two : look.one;
  }
  const mask = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`)}") left bottom / 100% ${top}px no-repeat`;
  return { height: top, style: { WebkitMask: mask, mask } };
}

const WIDE = 63;

/** A conversation's, oldest first; it is cut off at the top, so it ends the same at every height. */
const TALK = picture([
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 37 },
  { mine: false, two: false, width: 41 }, { mine: false, two: true, width: WIDE },
  { mine: true, two: true, width: 46 }, { mine: false, two: false, width: 41 },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 37 },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 46 },
  { mine: false, two: false, width: 41 },
], CHAT);

/** A thread's replies under the message it hangs off: one, two, three and four of them. */
const REPLIES = [1, 2, 3, 4].map((count) => picture(([
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: 41 },
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: 33 },
] as const).slice(0, count), CHAT));

/** A private thread with Homeroom bot: the person's words, and its answer. */
const PRIVATE = picture([
  { mine: true, two: false, width: 40 }, { mine: false, two: true, width: 62 },
  { mine: true, two: false, width: 32 }, { mine: false, two: true, width: 62 },
], WITH_BOT);

/** How many replies a thread shows while nobody has said how many it has. */
const REPLIES_UNKNOWN = 3;

/** One picture of shapes, as tall as they are. */
function Shapes({ kind, of }: { kind: string; of: { height: number; style: CSSProperties } }): ReactNode {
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
