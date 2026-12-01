/**
 * The weeks, on the Workshop tab (#4457, and #3947 before it; After-Workshop-B,
 * Oct 2026).
 *
 * The weeks used to unfold inside Since your last visit, and each week's
 * rows unfolded again inside the week ("Seen before", "Show 5 more · 25
 * left", "Show an earlier week"): two levels of the same gesture, nested,
 * and a quiet visit read "Nothing has changed since you were last here."
 * over thirty rows of history. The information hierarchy was right; the
 * nesting was not.
 *
 * Now the tab's What happened card leads with THIS WEEK (`ThisWeek`): its
 * name and dates, how many of its rows are new to you and how many changes
 * went live, then its rows newest first, one line each (`HappenedRow`: a
 * dot when it is new since your last visit, "You" on your own, "Going
 * live" on a merge still rolling out, and when), the new ones and a few
 * you have seen, then "All of this week". Every other week is ONE ROW
 * (`WeekRow`): its name and dates and how many went live. Either opens the
 * week as its own page inside the tab, with "‹ Workshop" to go back, and
 * the page groups the week: New since your last visit (when any), Waiting
 * for votes, Went live, New requests, Being worked on, under the week's
 * summary line. "Earlier weeks" adds rows to the same list. Nothing
 * unfolds inside anything; a long group shows its first few rows and "Show
 * all N" puts the rest under them.
 */

import { useState, type MouseEvent, type ReactNode } from 'react';

import { ChevronDownIcon, ChevronRightIcon, PencilSquareIcon } from '@/components/ui/icons';
import { StateTag } from '@/components/ui/state-tag';

import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { getDateLocale, t as translate } from '../../../lib/i18n/runtime';
import { agoStamp } from '../../../lib/timestamp';
import { openHref } from '../card/fold';
import { PageBack } from './page-back';
import { TILE, WorkList, topicRef, type CardRow, type TopicRef } from './work-row';
import type { SinceWeek } from './workshop';

/**
 * "Aug 25", with the year where it is not this one: #3293 walks back to the
 * project's start, which for a project over a year old passes a second Aug
 * 25, and a range is an absolute fact only while it names one week.
 * In the interface's own language, the one the sentence around it is in
 * (#4818): "25 août" in a French interface, never "Aug 25" inside a French
 * sentence, whatever language the device itself is set to. The day and month
 * order comes from the device's region (#6103), so an English interface on a
 * UK phone reads "25 Aug" where a US one reads "Aug 25".
 */
export function weekDate(ms: number): string {
  const d = new Date(ms);
  const other = d.getUTCFullYear() !== new Date().getUTCFullYear();
  return d.toLocaleDateString(getDateLocale(), {
    month: 'short', day: 'numeric', timeZone: 'UTC', ...(other ? { year: 'numeric' } : {}),
  });
}

/**
 * "Aug 25 – Aug 31" for a window whose `endMs` is the Monday after it
 * (EXCLUSIVE, so the caption names the Sunday before it), and "Sep 14 →
 * now" for the one that has not finished, whose end is the current instant.
 */
export function weekRange(startMs: number, endMs: number, live?: boolean): string {
  if (live) return translate('project:since.week.rangeLive', { start: weekDate(startMs) });
  return translate('project:since.week.range', { start: weekDate(startMs), end: weekDate(endMs - 86400000) });
}

/** A week's name: "This week", "Last week", or its dates. */
export function weekName(week: Pick<SinceWeek, 'title' | 'key' | 'startMs' | 'endMs'>): string {
  if (week.title) return week.title;
  if (week.key === 'lastWeek') return translate('project:weeks.lastWeek');
  return weekRange(week.startMs, week.endMs);
}

/**
 * What moved in a week since your last visit: the dots, and the week's "N
 * new". 5 Nov 2026: your own work too, in flight or live. It was left out
 * while the Workshop listed it under What's happening (catchUp, #4505,
 * #4538); your work is the Homeroom bot tab's now, and here it is the
 * project's news like anyone's, marked You.
 */
export function weekFresh(week: Pick<SinceWeek, 'fresh'>): CardRow[] {
  return week.fresh.filter((r) => !!r.brief);
}

/** What moved in a week before your last visit, which you have seen. */
export function weekSeen(week: Pick<SinceWeek, 'seen'>): CardRow[] {
  return week.seen.filter((r) => !!r.brief);
}

/** How many changes went live in the week, where the server can stand behind it. */
function weekLive(week: SinceWeek): { count: number; partial: boolean } | null {
  if (!week.counts || !week.counts.closed) return null;
  return { count: week.counts.closed, partial: !!week.counts.partial };
}

export interface WeekGroup {
  key: 'new' | 'votes' | 'live' | 'requests' | 'worked';
  title: string;
  rows: CardRow[];
}

/**
 * A week's page, grouped: what other people did since your last visit
 * first, then everything else by where it is. A request made in the week
 * is a new request, whoever has picked it up since; work on an older one
 * is the week's work. Empty groups are left out.
 */
export function weekGroups(week: SinceWeek): WeekGroup[] {
  const fresh = weekFresh(week);
  const freshKeys = new Set(fresh.map((r) => r.key));
  const groups: WeekGroup[] = [
    { key: 'new', title: translate('project:weekPage.group.new'), rows: fresh },
    { key: 'votes', title: translate('project:weekPage.group.votes'), rows: [] },
    { key: 'live', title: translate('project:weekPage.group.live'), rows: [] },
    { key: 'requests', title: translate('project:weekPage.group.requests'), rows: [] },
    { key: 'worked', title: translate('project:weekPage.group.worked'), rows: [] },
  ];
  const by = (k: WeekGroup['key']) => groups.find((g) => g.key === k)!;
  for (const r of [...week.fresh, ...week.seen]) {
    if (freshKeys.has(r.key) || !r.brief) continue;
    const b = r.brief;
    if (b.stage === 'vote' && b.kind !== 'request') by('votes').rows.push(r);
    else if (b.stage === 'live') by('live').rows.push(r);
    else if (b.kind === 'request' && b.at >= week.startMs && b.at < week.endMs + 1) by('requests').rows.push(r);
    else by('worked').rows.push(r);
  }
  return groups.filter((g) => g.rows.length);
}

/** How many rows a group shows before its "Show all N". */
export const WEEK_GROUP_FIRST = 5;

function Group({ group, slug, openKey, onOpen }: {
  group: WeekGroup;
  slug: string;
  openKey: string | null;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, ref: TopicRef) => void;
}): ReactNode {
  const t = useMessages('project');
  const [all, setAll] = useState(false);
  const extra = group.rows.length - WEEK_GROUP_FIRST;
  return (
    <section className="dev-ws-strip" data-ws-week-group={group.key}>
      <div className="dev-ws-head">
        <span className="dev-ws-head-title">{group.title}</span>
        <span className="dev-ws-head-n">{group.rows.length}</span>
      </div>
      <WorkList rows={all ? group.rows : group.rows.slice(0, WEEK_GROUP_FIRST)} slug={slug} openKey={openKey} onOpen={onOpen} />
      {extra > 0 && !all ? (
        <button type="button" className="dev-ws-reveal touch-target-32" data-ws-week-group-more="" onClick={() => setAll(true)}>
          <ChevronDownIcon className="dev-ws-reveal-chev" aria-hidden="true" />
          {t('project:weekPage.group.showAll', { count: group.rows.length })}
        </button>
      ) : null}
    </section>
  );
}

/**
 * The week's own rows, fetched when the page opened (AppView.openWorkshopWeek,
 * filed in _workshopView's `week`), or null where there is no AppView to ask.
 * The page groups these through the unchanged weekGroups() rather than the
 * capped since-list rows, so a week the board had already dropped still
 * reads whole; `loading` and `failed` are the fetch's own states.
 */
export interface FetchedWeek {
  loading: boolean;
  failed: boolean;
  fresh: CardRow[];
  seen: CardRow[];
}

/**
 * Mark all seen, where the week-by-week log is read (24 Nov 2026). The
 * Workshop's front page no longer draws the log in place (./front-page.tsx):
 * a week's page and Earlier weeks are where its unread rows are, so the
 * control that moves the line to now goes with them. Disabled with nothing
 * new, as it was over What happened.
 */
export interface MarkSeen {
  /** There is something new since the viewer's last visit. */
  any: boolean;
  onClear: () => void;
}

function MarkSeenButton({ seen }: { seen: MarkSeen }): ReactNode {
  const t = useMessages('project');
  return (
    <button
      type="button"
      className="dev-ws-since-clear un-touch-target"
      data-ws-since-clear=""
      disabled={!seen.any}
      onClick={seen.onClear}
    >
      {t('project:since.markAllSeen')}
    </button>
  );
}

/**
 * A week's page's top (1 Dec 2026): the way back with the week's name, its
 * dates and how many went live, its summary line, Mark all seen where it is
 * offered, and what the read says while it has not drawn rows (loading,
 * failed, nothing). The Workshop's week page (WeekPage, below) and the
 * Homeroom bot tab's (../../ai/week-page.tsx, a week across every project)
 * both open with it.
 */
export function WeekTop({ week, back, onBack, loading = false, failed = false, empty = false, seen = null }: {
  week: SinceWeek;
  /** The way back's words ("‹ Workshop", "‹ Homeroom bot"). */
  back: string;
  onBack: () => void;
  loading?: boolean;
  failed?: boolean;
  /** Read, and nothing in it. */
  empty?: boolean;
  seen?: MarkSeen | null;
}): ReactNode {
  const t = useMessages('project');
  const live = weekLive(week);
  const liveBold = [<b className="dev-ws-week-live" />];
  const start = weekDate(week.startMs);
  const end = weekDate(week.endMs - 86400000);
  return (
    <>
      <PageBack label={back} title={weekName(week)} onBack={onBack} />
      <section className="dev-ws-strip" data-ws-week-top="">
        <p className="dev-ws-week-meta">
          {!live ? weekRange(week.startMs, week.endMs, week.live) : week.live ? (
            <RichMessage
              id={live.partial ? 'project:weekPage.meta.nowLiveAtLeast' : 'project:weekPage.meta.nowLive'}
              values={{ start, count: live.count }}
              components={liveBold}
            />
          ) : (
            <RichMessage
              id={live.partial ? 'project:weekPage.meta.rangeLiveAtLeast' : 'project:weekPage.meta.rangeLive'}
              values={{ start, end, count: live.count }}
              components={liveBold}
            />
          )}
        </p>
        {seen ? <MarkSeenButton seen={seen} /> : null}
        {week.line ? <p className="dev-ws-week-lead" data-ws-week-line="">{week.line}</p> : null}
        {loading ? <p className="dev-ws-none" data-ws-week-loading="">{t('project:weekPage.loading')}</p> : null}
        {failed ? <p className="dev-ws-none" data-ws-week-failed="">{t('project:weekPage.failed')}</p> : null}
        {empty && !loading && !failed ? <p className="dev-ws-none">{t('project:weekPage.none')}</p> : null}
      </section>
    </>
  );
}

/** A week's own page inside the Workshop tab, with the way back. */
export function WeekPage({ week, fetched, slug, openKey, onOpen, onBack, seen = null }: {
  week: SinceWeek;
  /** The page's own fetched rows, when AppView supplied them. */
  fetched?: FetchedWeek | null;
  slug: string;
  openKey: string | null;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, ref: TopicRef) => void;
  onBack: () => void;
  /** Mark all seen, on a returning visit, where the front page opened this week (MarkSeen). */
  seen?: MarkSeen | null;
}): ReactNode {
  const t = useMessages('project');
  const full = fetched ? { ...week, fresh: fetched.fresh, seen: fetched.seen } : week;
  const groups = weekGroups(full);
  return (
    <div className="dev-ws-weekpage" data-ws-week-page={week.key}>
      <WeekTop
        week={week}
        back={t('project:weekPage.back')}
        onBack={onBack}
        loading={!!fetched && fetched.loading}
        failed={!!fetched && fetched.failed}
        empty={!groups.length}
        seen={seen}
      />
      {groups.map((g) => <Group key={g.key} group={g} slug={slug} openKey={openKey} onOpen={onOpen} />)}
    </div>
  );
}

/** One week, as one row of What happened: its name, its dates, what went live. */
export function WeekRow({ week, onOpen }: { week: SinceWeek; onOpen: () => void }): ReactNode {
  const t = useMessages('project');
  const live = weekLive(week);
  const fresh = weekFresh(week).length;
  const name = weekName(week);
  const dated = !week.title && week.key !== 'lastWeek';
  return (
    <button type="button" className="dev-ws-week" data-ws-week={week.key} onClick={onOpen}>
      <span className="dev-ws-week-main">
        <span className="dev-ws-week-head">
          <b>{name}</b>
          {dated ? null : <span>{weekRange(week.startMs, week.endMs, week.live)}</span>}
          {fresh ? <span className="dev-ws-week-fresh">{t('project:weeks.row.fresh', { count: fresh })}</span> : null}
        </span>
      </span>
      {live ? <WeekLive live={live} /> : null}
      <ChevronRightIcon className="dev-ws-wrow-chev" aria-hidden="true" />
    </button>
  );
}

/** "496 live", the figure in green; "496+ live" when it is a floor. */
function WeekLive({ live }: { live: { count: number; partial: boolean } }): ReactNode {
  return (
    <span className="dev-ws-week-n">
      <RichMessage
        id={live.partial ? 'project:weeks.row.liveAtLeast' : 'project:weeks.row.live'}
        values={{ count: live.count }}
        components={[<b />]}
      />
    </span>
  );
}

/** What a row of What happened is, in a word (its glyph's name). */
const KIND_WORD: Record<keyof typeof TILE, string> = {
  request: 'project:happened.kind.request',
  change: 'project:happened.kind.change',
  live: 'project:happened.kind.live',
  vote: 'project:happened.kind.vote',
};

/** A merge still rolling out to the people using the app (statusPillState's keys). */
const GOING_LIVE = new Set(['deploying', 'delivery_pending', 'merging']);

/**
 * One row of this week, on one line: a dot when it moved since your last
 * visit, what it is (a request, a change, live work, a vote), its title (a
 * link to its page, stretched over the row, and opened beside the list on a
 * wide window), "You" on your own, "Going live" on a merge still rolling
 * out (or the pill's own words when it is stuck), and when it moved. On a
 * phone the title wraps and the rest goes under it (app.css).
 *
 * 5 Nov 2026: a new request nobody has picked up ends with its one thing to
 * do (`act`, Build it), as New for you's rows did before it folded in here.
 * The row's `standing` form, which What's happening's own-work parts drew
 * (where each stood, Homeroom bot's step), went with those parts: your work
 * is the Homeroom bot tab's.
 */
export function HappenedRow({ row, fresh, slug, on = false, onOpen, act = null }: {
  row: CardRow;
  fresh: boolean;
  slug: string;
  on?: boolean;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>, ref: TopicRef) => void;
  /** The row's one thing to do, at its end, above the stretched link: Build it. */
  act?: ReactNode;
}): ReactNode {
  const t = useMessages('project');
  const b = row.brief;
  if (!b) return null;
  const card = row.card;
  const href = openHref(slug, card);
  const ref = topicRef(card);
  const s = card.pill?.state || null;
  const going = b.kind === 'live' && !!s && GOING_LIVE.has(s.key);
  const stuck = b.kind === 'live' && !!s && !going && s.tone === 'blocked';
  const Glyph = TILE[b.kind] || PencilSquareIcon;
  const at = Number(row.at) || 0;
  const when = at > 0 ? agoStamp(at) : null;
  return (
    <li
      className="dev-ws-hrow"
      data-ws-row={row.key}
      data-ws-kind={b.kind}
      data-ws-open={ref ? `${ref.kind}:${ref.id}` : undefined}
      data-new={fresh ? '' : undefined}
      data-on={on ? '1' : undefined}
    >
      {fresh
        ? <span className="dev-ws-hrow-dot" role="img" aria-label={t('project:happened.row.new')} />
        : <span className="dev-ws-hrow-dot" aria-hidden="true" />}
      {/* What the row is, in words, for a screen reader and the pointer: a
          request and the change built for it share a title, and the glyph
          alone told them apart (phone review #37). */}
      <span className="dev-ws-hrow-glyph" data-kind={b.kind} role="img" aria-label={t(KIND_WORD[b.kind])} title={t(KIND_WORD[b.kind])}>
        {going ? <span className="dc-status-spinner-arc" /> : <Glyph />}
      </span>
      <span className="dev-ws-hrow-main">
        {href ? (
          <a
            className="dev-ws-hrow-link"
            href={href}
            aria-current={on ? 'true' : undefined}
            onClick={ref && onOpen ? (e) => onOpen(e, ref) : undefined}
          >
            {card.title.text}
          </a>
        ) : <span className="dev-ws-hrow-link">{card.title.text}</span>}
        <span className="dev-ws-hrow-meta">
          {b.mine ? <span className="dev-ws-hrow-you">{t('project:happened.row.you')}</span> : null}
          {going ? <StateTag state="working" className="dev-ws-hrow-tag">{t('project:happened.row.goingLive')}</StateTag> : null}
          {stuck && s ? <StateTag className="dev-ws-hrow-tag">{s.label}</StateTag> : null}
          {when && when.text ? (
            <time className="dev-ws-hrow-ago" dateTime={new Date(at).toISOString()} title={when.title}>{when.text}</time>
          ) : null}
          {act ? <span className="dev-ws-arow-act" data-ws-row-act="">{act}</span> : null}
        </span>
      </span>
    </li>
  );
}

/** How many of this week's new rows What happened draws, and how many seen ones after them. */
export const THIS_WEEK_NEW_MAX = 10;
export const THIS_WEEK_SEEN = 3;

/** How many weeks before this one What happened lists, and how many each "Earlier weeks" adds. */
export const WEEKS_FIRST = 2;
export const WEEKS_STEP = 4;

/**
 * EARLIER WEEKS, a page under the Workshop (24 Nov 2026): what "Earlier
 * weeks" revealed under What happened before the front page drew the weeks
 * as three bars (./front-page.tsx). Every week before this one as one row
 * (WeekRow, its "N new" and what went live), a few at a time, "Earlier
 * weeks" adding more, back to the week the project began; each opens its
 * own page. Mark all seen is here too, on a returning visit.
 */
export function EarlierWeeks({ weeks, firstWeek, onWeek, onBack, seen = null, back }: {
  /** The weeks before this one, newest first. */
  weeks: SinceWeek[];
  /** Monday of the week the project began, when the server says. */
  firstWeek: number | null;
  onWeek: (week: SinceWeek) => void;
  onBack: () => void;
  seen?: MarkSeen | null;
  /** 1 Dec 2026: the way back's words, where it is not the Workshop (the Homeroom bot tab's). */
  back?: string;
}): ReactNode {
  const t = useMessages('project');
  const [shown, setShown] = useState(WEEKS_FIRST + WEEKS_STEP);
  return (
    <div className="dev-ws-weekpage" data-ws-weeks-page="">
      <PageBack label={back || t('project:weekPage.back')} title={t('project:happened.earlierWeeks')} onBack={onBack} />
      {seen ? <div className="dev-ws-weeks-seen"><MarkSeenButton seen={seen} /></div> : null}
      {weeks.length ? (
        <div className="dev-ws-wlist">
          {weeks.slice(0, shown).map((w) => <WeekRow key={w.key} week={w} onOpen={() => onWeek(w)} />)}
        </div>
      ) : <p className="dev-ws-none">{t('project:workshop.front.earlier.none')}</p>}
      {shown < weeks.length ? (
        <button
          type="button"
          className="dev-ws-reveal touch-target-32"
          data-ws-weeks-more=""
          onClick={() => setShown(shown + WEEKS_STEP)}
        >
          <ChevronDownIcon className="dev-ws-reveal-chev" aria-hidden="true" />
          {t('project:happened.earlierWeeks')}
        </button>
      ) : firstWeek && weeks.length ? (
        <p className="dev-ws-week-note" data-ws-week-start="">
          {t('project:since.projectStarted', { date: weekDate(firstWeek) })}
        </p>
      ) : null}
    </div>
  );
}
