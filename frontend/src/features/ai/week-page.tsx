/**
 * DONE'S WEEKS ON THE HOMEROOM BOT TAB (1 Dec 2026, one task list). The
 * tab's Done lists what went live this week, then every week before it as
 * one row (../dev-board/list/done-weeks.tsx, as the new Workshop's Done
 * does for one project). A week's row opens that week's page, and All
 * earlier weeks the list of them, both in place of the tab's cards, each
 * with its own address and its way back to the tab:
 *
 *   #workshop/week/2026-11-23    that week, across every project
 *   #workshop/weeks              every week before this one
 *
 * They are the Workshop's own pages (../dev-board/workshop/week-pages.tsx):
 * the week's top (its name, its dates, how many went live) and its week
 * rows. A week across every project has no one project's groups, so its
 * rows are History's (./lines.ts weekLines), newest first, each opening as
 * a row of History does.
 */

import type { ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { EarlierWeeks, WeekTop } from '../dev-board/workshop/week-pages';
import type { SinceWeek } from '../dev-board/workshop/workshop';
import { weekYmd } from './history';
import type { Line } from './lines';
import { BandRows } from './lists';

/** Pure: the week an address names (`#workshop/week/<Monday>`; an old head too), as that Monday's ms, else null. */
export function weekAsked(hash: string | null | undefined): number | null {
  const path = String(hash || '').split('?')[0];
  const m = /^#?(?:workshop|homeroom-bot|ai)\/week\/(\d{4})-(\d{2})-(\d{2})\/?$/.exec(path);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(ms)) return null;
  // Only a Monday names a week.
  return new Date(ms).getUTCDay() === 1 ? ms : null;
}

/** Pure: whether the address asks for every earlier week (`#workshop/weeks`). */
export function weeksAsked(hash: string | null | undefined): boolean {
  return /^#?(?:workshop|homeroom-bot|ai)\/weeks\/?$/.test(String(hash || '').split('?')[0]);
}

/** Pure: a week's page's address. */
export function weekAddress(startMs: number): string {
  return `#workshop/week/${weekYmd(startMs)}`;
}

export const WEEKS_ADDRESS = '#workshop/weeks';

/**
 * Pure: the week a page shows: the one the weeks list has for it, else one
 * made from its Monday alone (a link to a week the list has not read, or one
 * with nothing in it), its count unknown.
 */
export function weekFor(weeks: readonly SinceWeek[], startMs: number): SinceWeek {
  return weeks.find((week) => week.startMs === startMs) || {
    key: `week:${weekYmd(startMs)}`,
    title: '',
    startMs,
    endMs: startMs + 7 * 86400000,
    live: false,
    line: '',
    counts: null,
    fresh: [],
    seen: [],
  };
}

/** One week's page, across every project: its top, then what finished in it. */
export function TabWeekPage({ week, lines, loading, failed, partial, onBack }: {
  week: SinceWeek;
  /** Its rows, as History draws them (./lines.ts weekLines). */
  lines: readonly Line[];
  loading: boolean;
  failed: boolean;
  /** It held more than the page read. */
  partial: boolean;
  onBack: () => void;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <div className="dev-ws-weekpage ai-week-page" data-ai-week-page={weekYmd(week.startMs)}>
      <WeekTop week={week} back={t('messages:ai.weeks.back')} onBack={onBack} loading={loading} failed={failed} empty={!lines.length} />
      {lines.length ? (
        <section className="dev-ws-strip ai-week-rows" data-ai-week-rows="" aria-label={t('messages:ai.weeks.rows')}>
          <div data-ai-list="week">
            <BandRows lines={[...lines]} first={Infinity} lift={false} />
          </div>
          {partial ? <p className="dev-ws-week-note" data-ai-week-partial="">{t('messages:ai.weeks.partial', { count: lines.length })}</p> : null}
        </section>
      ) : null}
    </div>
  );
}

/** Every week before this one, a few at a time, each opening its page. */
export function TabEarlierWeeks({ weeks, onWeek, onBack }: {
  weeks: readonly SinceWeek[];
  onWeek: (week: SinceWeek) => void;
  onBack: () => void;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <div className="ai-week-page" data-ai-weeks-page="">
      <EarlierWeeks weeks={[...weeks]} firstWeek={null} onWeek={onWeek} onBack={onBack} back={t('messages:ai.weeks.back')} />
    </div>
  );
}
