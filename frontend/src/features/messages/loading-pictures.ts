import type { CSSProperties } from 'react';

/*
 * The shapes of messages that ./messages-loading.tsx shows while Messages
 * reads: circles and rounded rectangles in one picture, which masks one
 * element. The numbers are where message-row-view.tsx and app.css put a
 * loaded message's parts.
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

/** Shapes of messages, and how tall they are. */
export interface Picture { height: number; style: CSSProperties }

/**
 * The shapes as a mask, and how tall they are. The picture has no size of
 * its own, so its percentages (%25) are the element's width; a part on your
 * own side is placed from the end and moved back by a number of px.
 */
function picture(shapes: readonly Shape[], look: Look): Picture {
  let parts = '';
  let top = 0;
  /** Where a part is: `start` px in, or on your own side `back` px before `end` percent. */
  const at = (name: string, mine: boolean, start: number, end: number, back: number) => (
    mine ? `${name}='${end}%25' transform='translate(-${back})'` : `${name}='${start}'`);
  for (const { mine, two, width } of shapes) {
    const r = look.face / 2;
    if (look.bothFaces || !mine) {
      parts += `%3Ccircle ${at('cx', mine, FACE_START + r, 100, FACE_START + r)} cy='${top + look.faceTop + r}' r='${r}'/%3E`;
    }
    // A name, or for your own message in a conversation the time alone.
    const line = mine && !look.bothFaces ? 40 : 112;
    parts += `%3Crect ${at('x', mine, look.name, 100, line + look.end + look.name - look.words)} y='${top + look.nameTop}' width='${line}' height='10' rx='4' opacity='.7'/%3E`;
    parts += `%3Crect ${at('x', mine, look.words, 100 - width, look.end)} y='${top + look.wordsTop}' width='${width}%25' height='${two ? 60 : 38}' rx='16' opacity='.7'/%3E`;
    top += two ? look.two : look.one;
  }
  const mask = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E${parts}%3C/svg%3E") left bottom / 100% ${top}px no-repeat`;
  return { height: top, style: { WebkitMask: mask, mask } };
}

const WIDE = 63;

/** A conversation's, oldest first; it is cut off at the top, so it ends the same at every height. */
export const TALK = picture([
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 37 },
  { mine: false, two: false, width: 41 }, { mine: false, two: true, width: WIDE },
  { mine: true, two: true, width: 46 }, { mine: false, two: false, width: 41 },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 37 },
  { mine: false, two: true, width: WIDE }, { mine: true, two: false, width: 46 },
  { mine: false, two: false, width: 41 },
], CHAT);

/** A thread's replies under the message it hangs off: one, two, three and four of them. */
export const REPLIES = [1, 2, 3, 4].map((count) => picture(([
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: 41 },
  { mine: false, two: true, width: WIDE }, { mine: false, two: false, width: 33 },
] as const).slice(0, count), CHAT));

/** A private thread with Homeroom bot: the person's words, and its answer. */
export const PRIVATE = picture([
  { mine: true, two: false, width: 40 }, { mine: false, two: true, width: 62 },
  { mine: true, two: false, width: 32 }, { mine: false, two: true, width: 62 },
], WITH_BOT);
