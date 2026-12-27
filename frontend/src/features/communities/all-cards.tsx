/**
 * ALL COMMUNITIES (1 Dec 2026): the top of the Communities page, above
 * Pinned. Two cards that sum up every community you are in, side by side
 * from 768px and stacked on a phone (app.css `#communities-all-cards`).
 *
 * 10 Dec 2026 (option B, "twins with a breakdown bar on both"): the two are
 * one card drawn twice (./summary-card.tsx SummaryCard), the same skeleton
 * at the same height, so they read as a pair:
 *
 *   ┌──────────────────────────────┐ ┌──────────────────────────────┐
 *   │ 19   Needs you               │ │ 157  All workshop threads    │
 *   │      19 votes             ›  │ │      19 need you · 8 runn… › │
 *   │      ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬     │ │      ▬▬ ▬ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬     │
 *   └──────────────────────────────┘ └──────────────────────────────┘
 *
 *   Needs you             opens `#needs` (../workshop/index.tsx), and counts
 *                         the one shared Needs you list (../ai/tally.ts
 *                         needsBand, needsTally): votes, answers and what is
 *                         left to act on, N votes · N answers · N to act on.
 *                         In the accent: it asks for you. Its number is the
 *                         same as All workshop threads' Needs you band.
 *   All workshop threads  opens `#workshop` (../ai/), and says what its
 *                         cards hold, from the same two reads and rules
 *                         (../ai/tally.ts threadsTally): N need you · N
 *                         waiting on someone · N in progress · N done this
 *                         week, in ink, each part its own grey on the bar.
 *                         Short forms when the whole line does not fit.
 *
 * A zero part is left out of the line and the bar. A card with nothing in it
 * says so plainly ("Nothing needs you"), as the List's own cards do, and a
 * read that failed says the card's page will read it again.
 *
 * The two numbers agree by construction: one read (readThreads) feeds both
 * tallies, and needsTally counts the same Needs you band threadsTally does.
 *
 * THE ISLAND RULES. The first render is the shipped markup: the section is
 * hidden until the page has read who you are (`ready`, after mount), and
 * both cards' numbers are still to come. They are read in effects, each time
 * the page is shown and again when the shell says who is signed in.
 */

import { useEffect, useState, type ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { keepCopy, keptCopy, keptLoaded } from '../../lib/kept-copies';
import { FRESH } from '../../lib/live-reads';
import { SectionHeading } from '../home/panels/ui';
import { BOT_TAB } from '../ai/door';
import type { AiWork, NeedItem } from '../ai/model';
import { needsTally, threadListPaths, threadsTally, type NeedsTally, type ThreadsTally } from '../ai/tally';
import { joinFacts } from '../dev-board/list/task-cards';
import { SummaryCard, type SummaryPart } from './summary-card';

/** The Needs you page (`#needs`): Home's Needs you, which this card opens. */
export const NEEDS_PAGE = '#needs';

type Read<T> = T | 'failed' | null;

/** One part of a card's line, in its words, and its short form where it has one. */
type Said = SummaryPart & { text: string; short?: string };

function demoOn(): boolean {
  if (typeof window === 'undefined') return false;
  try { return new URLSearchParams(window.location.search).get('demo') === '1'; } catch { return false; }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path, { ...FRESH, credentials: 'same-origin' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** All workshop threads' two lists, as its page reads them, else the copies it kept on this device. */
async function readThreads(): Promise<{ work: AiWork; needs: NeedItem[] } | null> {
  const paths = threadListPaths(demoOn());
  const [work, needs] = await Promise.all([
    readJson<AiWork>(paths.work),
    readJson<{ items?: NeedItem[] }>(paths.needs),
  ]);
  if (work) keepCopy('ai:work', work);
  const items = needs ? (Array.isArray(needs.items) ? needs.items : []) : null;
  if (items) keepCopy('ai:needs', items);
  const w = work || keptCopy<AiWork>('ai:work');
  const n = items || keptCopy<NeedItem[]>('ai:needs');
  return w && Array.isArray(n) ? { work: w, needs: n } : null;
}

export function AllCommunitiesCards({ shown, ready }: { shown: boolean; ready: boolean }): ReactNode {
  const t = useMessages('communities');
  const tp = useMessages('project');
  const [needs, setNeeds] = useState<Read<NeedsTally>>(null);
  const [threads, setThreads] = useState<Read<ThreadsTally>>(null);
  // `sv:session` (app.js): the shell says who is signed in, so a read made
  // before it knew is made again.
  const [session, setSession] = useState(0);
  useEffect(() => {
    const again = () => setSession((n) => n + 1);
    document.addEventListener('sv:session', again);
    return () => document.removeEventListener('sv:session', again);
  }, []);
  useEffect(() => {
    if (!shown || !ready || typeof window === 'undefined' || !(window as any).App?.user) return undefined;
    let live = true;
    // Once this device's copies are readable: a read that fails draws them.
    // That is also after the page's own lists are asked for, which these two
    // long ones would hold up.
    void keptLoaded().then(readThreads).then((read) => {
      if (!live) return;
      if (!read) {
        setNeeds('failed');
        setThreads('failed');
        return;
      }
      setNeeds(needsTally(read.needs, read.work));
      setThreads(threadsTally(read.work, read.needs));
    });
    return () => { live = false; };
  }, [shown, ready, session]);

  const needParts: Said[] = needs && needs !== 'failed'
    ? [
      { key: 'votes', n: needs.votes, text: t('communities:page.all.needs.votes', { count: needs.votes }) },
      { key: 'answers', n: needs.answers, text: t('communities:page.all.needs.answers', { count: needs.answers }) },
      { key: 'act', n: needs.act, text: t('communities:page.all.needs.act', { count: needs.act }) },
    ].filter((part) => part.n > 0)
    : [];
  const threadParts: Said[] = threads && threads !== 'failed'
    ? [
      { key: 'needs', shade: 0, n: threads.needs, text: t('communities:page.all.threads.needs', { count: threads.needs }) },
      {
        key: 'others',
        shade: 1,
        n: threads.others,
        text: t('communities:page.all.threads.others', { count: threads.others }),
        short: t('communities:page.all.threads.othersShort', { count: threads.others }),
      },
      { key: 'progress', shade: 2, n: threads.progress, text: t('communities:page.all.threads.progress', { count: threads.progress }) },
      {
        key: 'done',
        shade: 3,
        n: threads.done,
        text: t('communities:page.all.threads.done', { count: threads.done }),
        short: t('communities:page.all.threads.doneShort', { count: threads.done }),
      },
    ].filter((part) => part.n > 0)
    : [];
  const needCount = needs && needs !== 'failed' ? needs.count : null;
  const threadCount = threads && threads !== 'failed' ? threads.total : null;

  /** A card's line, its short form, and its accessible name. */
  const said = (name: string, read: unknown, count: number | null, parts: readonly Said[], none: string) => {
    const line = read === 'failed'
      ? t('communities:page.all.unreachable')
      : count ? joinFacts(parts.map((part) => part.text), tp) : count === 0 ? none : '';
    const shortLine = count && parts.some((part) => part.short)
      ? joinFacts(parts.map((part) => part.short || part.text), tp)
      : undefined;
    const label = read === 'failed'
      ? t('communities:page.all.labelUnread', { name })
      : count == null ? undefined : t('communities:page.all.label', { name, total: count, line });
    return { line, shortLine, label };
  };
  const needsName = t('communities:page.all.needs.name');
  const threadsName = t('communities:page.all.threads.name');

  return (
    <section id="communities-overview-section" className="px-3" hidden={!ready} data-communities-overview="">
      <SectionHeading>{t('communities:page.all.title')}</SectionHeading>
      <div id="communities-all-cards">
        <SummaryCard
          sheet="needs"
          href={NEEDS_PAGE}
          name={needsName}
          count={needCount}
          unread={needs === 'failed'}
          parts={needParts}
          tone="accent"
          {...said(needsName, needs, needCount, needParts, t('communities:page.all.needs.none'))}
        />
        <SummaryCard
          sheet="threads"
          href={BOT_TAB}
          name={threadsName}
          count={threadCount}
          unread={threads === 'failed'}
          parts={threadParts}
          tone="ink"
          {...said(threadsName, threads, threadCount, threadParts, t('communities:page.all.threads.none'))}
        />
      </div>
    </section>
  );
}
