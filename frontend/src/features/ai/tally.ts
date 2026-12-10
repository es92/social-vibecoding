/**
 * ALL WORKSHOP THREADS, COUNTED (1 Dec 2026). The Communities page's card of
 * that name (../communities/all-cards.tsx) says how many threads the page
 * lists and what they are made of, so its numbers have to be the page's own.
 * Both read the same two lists (GET /api/ai/work and GET
 * /api/workshop/needs-feed?in=threads, ./index.tsx), split them with the
 * same model (./model.ts needsYou, inProgress, upNext, liveThisWeek), and
 * place every open row by the one set of rules
 * (../dev-board/list/task-model.ts cardOf, runningOf) off the facts the
 * page's own rows carry (./lines.ts needTask, ./model.ts threadTask). So a
 * row the page puts in Needs you is counted as needing you here, and one it
 * calls running is running here.
 *
 *   total    every open row (Needs you, Waiting on someone, In progress)
 *            and Done's this week: what the page's cards hold, as numbers
 *   needs    Needs you's number
 *   running  In progress's running rows (runningOf)
 *   waiting  Waiting on someone's rows and In progress's waiting ones: in
 *            the pipeline, with nothing running on them now
 *   done     Done's this week (the page's Done card's number)
 *
 * The four parts add up to the total, so the card's bar is the whole of it.
 * What the page holds only for a visit (a row dismissed or marked done a
 * moment ago) is read again from the server here.
 *
 * 10 Dec 2026 (the twin cards): the cards draw no deck any more, so neither
 * count keeps its rows' pictures.
 *
 * Pure; no React, no catalog.
 */

import {
  inProgress, liveThisWeek, needsYou, threadTask, upNext,
  type AiWork, type NeedItem,
} from './model';
import { needTask, type Glyph } from './lines';
import { cardOf, runningOf, type RowPicture, type TaskFacts } from '../dev-board/list/task-model';

/** What a shut card's deck needs of a row (../dev-board/list/list-card.tsx Peek). */
export interface PeekFace {
  key: string;
  pic?: RowPicture | null;
  glyph: Glyph;
}

export interface ThreadsTally {
  total: number;
  needs: number;
  running: number;
  waiting: number;
  done: number;
}

/** Pure: the page's lists, counted as its cards count them (above). */
export function threadsTally(work: AiWork | null, needs: NeedItem[] | null, now: number = Date.now()): ThreadsTally {
  // A merged change whose release failed is Done's (./lines.ts failedShown), not open.
  const open = [...inProgress(needs, work), ...upNext(needs, work)].filter((th) => th.releaseFailed !== true);
  const tasks: TaskFacts[] = [...needsYou(needs, work).map((row) => needTask(row)), ...open.map((th) => threadTask(th))];
  let needCount = 0;
  let running = 0;
  let waiting = 0;
  for (const task of tasks) {
    const card = cardOf(task);
    if (card === 'done') continue;
    if (card === 'needs') needCount += 1;
    else if (card === 'progress' && runningOf(task)) running += 1;
    else waiting += 1;
  }
  const done = liveThisWeek(work, now).length;
  return { total: needCount + running + waiting + done, needs: needCount, running, waiting, done };
}

/**
 * The two reads the page's lists are made of (./index.tsx), by one spelling
 * of their addresses, so the card and the page cannot read different lists.
 * `demo` is a staging demo's `?demo=1`.
 */
export function threadListPaths(demo: boolean): { work: string; needs: string } {
  return {
    work: `/api/ai/work${demo ? '?demo=1' : ''}`,
    needs: `/api/workshop/needs-feed?in=threads${demo ? '&demo=1' : ''}`,
  };
}


/**
 * The Needs you card's number and what it is made of, by the kinds the feed
 * tells apart (10 Dec 2026, the twin cards):
 *
 *   votes    a vote on a change (an approval and your own change's fix
 *            among them), a pick between versions, a group decision: what
 *            the one set of rules calls a vote (task-model.ts askOfKey)
 *   answers  Homeroom bot's questions, waiting on your answer
 *   other    anything else the feed may carry, so the parts add up
 *
 * The parts add up to `count`, so the card's bar is the whole of it.
 */
export interface NeedsTally {
  count: number;
  votes: number;
  answers: number;
  other: number;
}

/**
 * Pure: the Needs you page's feed (GET /api/workshop/needs-feed, the page
 * `#needs`, ../workshop/index.tsx), counted as this page counts a row of
 * that feed: by the row it makes of it (./model.ts needsYou) and what that
 * row asks for (./lines.ts needTask), so a vote is a vote in both places.
 */
export function needsTally(feed: NeedItem[] | null): NeedsTally {
  const tasks = needsYou(feed, null).map((row) => needTask(row));
  const votes = tasks.filter((f) => f.asks === 'vote').length;
  const answers = tasks.filter((f) => f.asks !== 'vote' && f.waitsFor === 'question').length;
  return { count: tasks.length, votes, answers, other: tasks.length - votes - answers };
}
