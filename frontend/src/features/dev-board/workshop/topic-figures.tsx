/**
 * A TOPIC'S FIGURES, between its line and its room.
 *
 * A topic whose dapp.json entry names figures (services/topic-figures.js)
 * shows them here, to everyone who can read the channel: a label over the
 * card saying what window they cover, and the card, one cell per figure.
 * A split figure shows Homeroom over the other projects, each with its own
 * number, and the target once under them:
 *
 *   LAST 7 DAYS
 *   ┌────────────────────────┬──────────────────────┬──────────────────────┐
 *   │ Merge → live         ⓘ │ Deploys that failed ⓘ│ App opens that     │
 *   │ Homeroom      ⚠ 19 min │ 4%                   │ worked             ⓘ│
 *   │ Other projects   3 min │ 3 of 74 project      │ 99.2%                │
 *   │ median · target 15 min │ merges · target      │ 1,204 of 1,213       │
 *   │                        │ under 5%             │ opens · target 99%   │
 *   ├────────────────────────┼──────────────────────┼──────────────────────┤
 *   │ Limits that filled up ⓘ│ …                    │                      │
 *   │ ⚠ 2 times              │                      │                      │
 *   │ across the platform ·  │                      │                      │
 *   │ none expected          │                      │                      │
 *   └────────────────────────┴──────────────────────┴──────────────────────┘
 *
 * The tiles wrap (#6273): the card is a grid of as many tiles at least
 * 170px wide as fit its row, so a topic with twelve figures is three rows
 * of readable tiles on a desktop and two columns on a phone, never one row
 * of slivers whose values broke mid-word. A value keeps its words whole:
 * "7 times" wraps at its space or not at all (app.css, .dev-ws-fig-value).
 *
 * The Homeroom bot's figures are a grid instead: a row each for Answers
 * and Builds, a column each for Quality, Cost and Speed. A group with more
 * than one figure in a column runs on into rows under its first.
 *
 * The server words every figure (its label, value, line and what it means)
 * and does the rounding that protects people, so this draws what it is
 * sent. Colour only for a figure off its target: its value in the attention
 * ink with the warning glyph before it, as a split figure's side that is
 * off is drawn, and its line in the same ink; one on target stays grey.
 * Each figure's ⓘ opens what it means, on hover or focus, and on a tap
 * where there is no hover. The explanation is drawn on the page body, so
 * the card's rounded edge does not cut it off.
 *
 * ON A PHONE THEY ARE ONE LINE, closed when the page opens, and a tap opens
 * them. Eleven figures are taller than a phone, and the channel under them
 * was left 20px for its messages. Closed, the line says how many figures
 * there are, over how many days, and how many miss their target:
 *
 *   ╭──────────────────────────────────────────────────╮
 *   │ 11 figures · 2 miss their target · last 7 days  ⌄ │
 *   ╰──────────────────────────────────────────────────╯
 *
 * With none off target it says nothing about targets; with some still
 * waiting for enough people it says how many. Both the line and the tiles
 * are in the document, and app.css shows one or the other by the window's
 * size: under 768px, and on a phone held sideways, the line. Whether it is
 * open is not kept: people come here for the messages, and a line that opens
 * itself would take their room again.
 *
 * AT EVERY SIZE THE CHANNEL KEEPS ITS ROOM (app.css, "THE CHANNEL KEEPS ITS
 * ROOM"): figures taller than what is left scroll in their own card.
 *
 * While they are read, the strip's room is held (TopicFiguresLoading), so the
 * channel under it does not move when they arrive: on a phone the line's,
 * which is as tall whatever it says; else the height this device last drew
 * them at (lib/kept-room.ts), or as many empty tiles as the topic names
 * figures. Figures already read once are drawn at once and read again
 * behind it. After a read that fails, the line on a phone says so and a tap
 * tries again; a wider page draws no strip, and the channel reads the same
 * without it. A topic with no figures draws nothing at all.
 */

import { useCallback, useEffect, useId, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/grouped-list';
import { ChevronDownIcon, InfoCircleIcon, WarningTriangleIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';

import { RichMessage, useMessages } from '../../../lib/i18n/react';
import { getLanguage, t as translate } from '../../../lib/i18n/runtime';
import { keepRoom, keptRoom, useKeepRoom } from '../../../lib/kept-room';
import type { PlaceChannel } from './community-card';

export type FigureState = 'ok' | 'warn' | 'calm' | 'empty' | 'missing' | 'error';

/** One side of a split figure: Homeroom, or the other projects. */
export interface FigureSide {
  key: string;
  name: string;
  state: FigureState;
  value: string;
  /** A rate's count ("3 of 140 runs"), or nothing. */
  detail: string;
}

export interface TopicFigure {
  id: string;
  label: string;
  /** What the figure means, in plain words: the ⓘ's text. */
  tip: string;
  group: string | null;
  column: string | null;
  state: FigureState;
  value: string;
  sub: string;
  /** #5683: this figure is still waiting for enough people to say anything. */
  few?: boolean;
  /** A split figure's sides, Homeroom first; drawn in place of `value`. */
  sides?: FigureSide[];
}

export interface TopicFiguresPayload {
  topic: string;
  figures: TopicFigure[];
  layout?: 'tiles' | 'grid';
  groups?: Array<{ key: string; name: string; about: string }>;
  columns?: Array<{ key: string; name: string }>;
  days?: number;
  note?: string | null;
  /** #5683: how many people a people figure waits for (services/topic-figures.js). */
  peopleMin?: number;
  demo?: boolean;
}

function demoAsked(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

/** Where a topic's figures are read from. Pure. */
export function figuresUrl(slug: string, key: string, demo = false): string {
  const path = `/api/apps/${encodeURIComponent(slug)}/topics/${encodeURIComponent(key)}/figures`;
  return demo ? `${path}?demo=1` : path;
}

/** Whether a topic shows figures at all, from its record. Pure. */
export function topicHasFigures(topic: Pick<PlaceChannel, 'state'> & { figures?: string[] | null }): boolean {
  return topic.state === 'live' && Array.isArray(topic.figures) && topic.figures.length > 0;
}

const TIP_WIDTH = 280;
const TIP_MARGIN = 8;

/**
 * One figure's ⓘ, and what it means: on hover or focus, and on a tap where
 * there is no hover. The explanation is drawn on the page body, so a card's
 * rounded edge does not cut it off. Shared by a figure's cell and the quiet
 * line most figures fold into (#5683).
 */
function InfoTip({ id, tip, open, onOpen, onClose, label }: {
  id: string;
  tip: string;
  open: boolean;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  /** The ⓘ's accessible name. */
  label: string;
}): ReactNode {
  const tipId = useId();
  const infoRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);

  // Place the explanation under the ⓘ, inside the window.
  useEffect(() => {
    if (!open) { setPlace(null); return undefined; }
    const measure = () => {
      const el = infoRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(TIP_WIDTH, window.innerWidth - TIP_MARGIN * 2);
      const left = Math.max(TIP_MARGIN, Math.min(rect.left - 16, window.innerWidth - width - TIP_MARGIN));
      setPlace({ top: rect.bottom + 8, left, width });
    };
    measure();
    // It follows nothing: a scroll or a resize closes it.
    const close = () => onClose(id);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open, id, onClose]);

  return (
    <>
      <Button
        ref={infoRef}
        type="button"
        variant="unstyled"
        size="none"
        ink="none"
        className="dev-ws-fig-info"
        aria-label={label}
        aria-describedby={tipId}
        onFocus={() => onOpen(id)}
        onBlur={() => onClose(id)}
        // A tap focuses it too: it opens, and a tap anywhere else closes it.
        onClick={(e) => { e.preventDefault(); onOpen(id); }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(id); }}
      >
        <InfoCircleIcon aria-hidden="true" />
      </Button>
      {/* Always in the document, so the ⓘ's description is there to read;
          drawn on the body while open. */}
      {open && place && typeof document !== 'undefined'
        ? createPortal(
          <span
            id={tipId}
            role="tooltip"
            className="dev-ws-fig-tip"
            data-topic-figure-tip={id}
            style={{ top: place.top, left: place.left, width: place.width }}
          >
            {tip}
          </span>,
          document.body,
        )
        : <span id={tipId} hidden>{tip}</span>}
    </>
  );
}

/** One figure's cell, with its ⓘ and what it means. */
function FigureCell({ figure, open, onOpen, onClose, label }: {
  figure: TopicFigure;
  open: boolean;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  /** The ⓘ's accessible name. */
  label: string;
}): ReactNode {
  const quiet = (state: FigureState) => state === 'missing' || state === 'empty' || state === 'error';
  const muted = quiet(figure.state);
  const sides = Array.isArray(figure.sides) && figure.sides.length ? figure.sides : null;
  // The ⓘ keeps to the label's last word, so it never wraps onto a line alone.
  const cut = figure.label.lastIndexOf(' ');
  const head = cut > 0 ? figure.label.slice(0, cut + 1) : '';
  const tail = cut > 0 ? figure.label.slice(cut + 1) : figure.label;
  return (
    <div
      className="dev-ws-fig"
      data-topic-figure={figure.id}
      data-fig-state={figure.state}
      data-fig-column={figure.column || undefined}
      onMouseEnter={() => onOpen(figure.id)}
      onMouseLeave={() => onClose(figure.id)}
    >
      <span className="dev-ws-fig-label">
        {head}
        <span className="dev-ws-fig-label-end">
          {tail}
          <InfoTip id={figure.id} tip={figure.tip} open={open} onOpen={onOpen} onClose={onClose} label={label} />
        </span>
      </span>
      {sides ? (
        <span className="dev-ws-fig-sides">
          {sides.map((side) => (
            <span key={side.key} className="dev-ws-fig-side" data-fig-side={side.key} data-fig-state={side.state}>
              <span className="dev-ws-fig-side-name">{side.name}</span>
              <span
                className={quiet(side.state)
                  ? 'dev-ws-fig-side-value dev-ws-fig-side-value-muted'
                  : (side.state === 'warn' ? 'dev-ws-fig-side-value dev-ws-fig-side-value-warn' : 'dev-ws-fig-side-value')}
              >
                {side.state === 'warn' ? <WarningTriangleIcon className="dev-ws-fig-warn" aria-hidden="true" /> : null}
                {side.value}
              </span>
              {side.detail ? <span className="dev-ws-fig-side-detail">{side.detail}</span> : null}
            </span>
          ))}
        </span>
      ) : (
        // #6273: a figure off its target is read at a glance: the value in
        // the attention ink with the glyph before it, as a split side is.
        <span
          className={muted
            ? 'dev-ws-fig-value dev-ws-fig-value-muted'
            : (figure.state === 'warn' ? 'dev-ws-fig-value dev-ws-fig-value-warn' : 'dev-ws-fig-value')}
        >
          {figure.state === 'warn' ? <WarningTriangleIcon className="dev-ws-fig-warn" aria-hidden="true" /> : null}
          {figure.value}
        </span>
      )}
      {figure.sub ? (
        // A split figure marks the side that is off target; its line is the
        // target alone. A plain figure's line keeps the ink its value has.
        <span className={figure.state === 'warn' && !sides ? 'dev-ws-fig-sub dev-ws-fig-sub-warn' : 'dev-ws-fig-sub'}>
          {figure.sub}
        </span>
      ) : null}
    </div>
  );
}

/**
 * #5683: the figures a strip folds into one quiet line, or null to keep the
 * tiles. Pure. A tile that says "Not enough data" in the largest type on the
 * page says nothing; while the figures still waiting outnumber those with
 * data, the one line names what there is to say and when the rest arrives.
 * `waiting` counts the folded figures.
 */
export function foldFigures(data: TopicFiguresPayload): { shown: TopicFigure[]; waiting: number } | null {
  if (data.layout === 'grid' || !data.peopleMin) return null;
  const few = data.figures.filter((f) => f.few);
  if (!few.length || few.length <= data.figures.length - few.length) return null;
  return { shown: data.figures.filter((f) => !f.few), waiting: few.length };
}

/**
 * What the phone's line says about the figures: how many miss their target,
 * else how many still wait for enough people, else nothing. Pure.
 */
export function lineNote(figures: readonly TopicFigure[]): { says: 'miss' | 'few'; count: number } | null {
  const miss = figures.filter((f) => f.state === 'warn').length;
  if (miss) return { says: 'miss', count: miss };
  const few = figures.filter((f) => f.few).length;
  return few ? { says: 'few', count: few } : null;
}

/** The phone's line: the button that opens and closes the figures. */
function FiguresLine({ data, days, open, panel, onToggle }: {
  data: TopicFiguresPayload;
  days: number;
  open: boolean;
  /** The id of what it opens. */
  panel: string;
  onToggle: () => void;
}): ReactNode {
  const t = useMessages('project');
  const note = lineNote(data.figures);
  const figures = t('project:places.topicFigures.count', { count: data.figures.length });
  const period = t('project:places.topicFigures.period', { count: days });
  return (
    <Button
      type="button"
      variant="unstyled"
      size="none"
      ink="none"
      className="dev-ws-figs-line"
      aria-expanded={open}
      aria-controls={panel}
      onClick={onToggle}
      data-topic-figures-toggle=""
    >
      <span className="dev-ws-figs-line-text">
        {note ? (
          <RichMessage
            id="project:places.topicFigures.lineNoted"
            values={{
              figures,
              period,
              note: note.says === 'miss'
                ? t('project:places.topicFigures.miss', { count: note.count })
                : t('project:places.topicFigures.few', { count: note.count }),
            }}
            components={[<span className={note.says === 'miss' ? 'dev-ws-figs-line-miss' : undefined} />]}
          />
        ) : t('project:places.topicFigures.line', { figures, period })}
      </span>
      <ChevronDownIcon aria-hidden="true" />
    </Button>
  );
}

/** The page's language, for the list's own joining. */
function listJoin(parts: string[]): string {
  if (parts.length < 2) return parts.join('');
  try {
    return new Intl.ListFormat(getLanguage(), { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    return translate('core:list.pair', { first: parts[0], second: parts.slice(1).join(', ') });
  }
}

/**
 * The strip itself, from a payload as GET /api/apps/:slug/topics/:key/figures
 * answers it: the section header, the card, and the lines under it. Pure
 * apart from which explanation is open.
 */
export function TopicFiguresView({ handle, data, room = null }: {
  handle: string;
  data: TopicFiguresPayload;
  /** Keep the strip's height under this name (figuresRoom), for the next wait. */
  room?: string | null;
}): ReactNode {
  const t = useMessages('project');
  const strip = useRef<HTMLElement | null>(null);
  const drawnAs = foldFigures(data) ? 'folded' : data.layout === 'grid' ? 'grid' : 'tiles';
  useKeepRoom(strip, data.figures.length ? room : null, `${drawnAs}:${data.figures.length}`);
  const [openId, setOpenId] = useState<string | null>(null);
  const onOpen = useCallback((id: string) => setOpenId(id), []);
  const onClose = useCallback((id: string) => setOpenId((cur) => (cur === id ? null : cur)), []);
  // The phone's line: closed each time the channel opens (see the top).
  const [unfolded, setUnfolded] = useState(false);
  const panel = useId();

  if (!data.figures.length) return null;
  const days = Number(data.days) || 7;
  // #5683: while most figures wait for enough people, one quiet line says
  // what there is to say instead of a row of "Not enough data" tiles.
  const fold = foldFigures(data);
  const folded = fold && data.peopleMin ? (
    <p className="dev-ws-figs-folded" data-topic-figures-layout="folded">
      {fold.shown.length
        ? t('project:places.topicFigures.folded', {
          figures: listJoin(fold.shown.map((f) => t('project:places.topicFigures.foldedItem', { label: f.label, reading: f.value, sub: f.sub }))),
          count: fold.waiting,
          min: data.peopleMin,
        })
        : t('project:places.topicFigures.foldedNone', { count: fold.waiting, min: data.peopleMin })}
      <InfoTip
        id={`folded-${handle}`}
        tip={data.note || ''}
        open={openId === `folded-${handle}`}
        onOpen={onOpen}
        onClose={onClose}
        label={t('project:places.topicFigures.foldedInfo')}
      />
    </p>
  ) : null;
  const cell = (figure: TopicFigure) => (
    <FigureCell
      key={figure.id}
      figure={figure}
      open={openId === figure.id}
      onOpen={onOpen}
      onClose={onClose}
      label={t('project:places.topicFigures.whatItMeans', { label: figure.label })}
    />
  );

  let card: ReactNode;
  if (data.layout === 'grid' && data.groups?.length && data.columns?.length) {
    const columns = data.columns;
    card = (
      <div className="dev-ws-figs-card dev-ws-figs-grid" data-topic-figures-layout="grid">
        <div className="dev-ws-figs-corner" aria-hidden="true" />
        {columns.map((c) => <div key={c.key} className="dev-ws-figs-colhead">{c.name}</div>)}
        {data.groups.flatMap((g) => {
          // A column with more than one of the group's figures runs on into
          // a row under the first, in the order the topic names them.
          const inColumn = columns.map((c) => data.figures.filter((f) => f.group === g.key && f.column === c.key));
          const rows = Math.max(1, ...inColumn.map((list) => list.length));
          return Array.from({ length: rows }, (_, i) => (
            <div key={`${g.key}-${i}`} className="dev-ws-figs-row" data-fig-group={g.key}>
              {i === 0 ? (
                <div className="dev-ws-figs-rowhead">
                  <span className="dev-ws-figs-rowname">{g.name}</span>
                  <span className="dev-ws-figs-rowabout">{g.about}</span>
                </div>
              ) : <div className="dev-ws-figs-rowhead dev-ws-figs-rowhead-more" aria-hidden="true" />}
              {columns.map((c, at) => {
                const figure = inColumn[at][i];
                return figure ? cell(figure) : <div key={c.key} className="dev-ws-fig" aria-hidden="true" />;
              })}
            </div>
          ));
        })}
      </div>
    );
  } else {
    card = (
      <div className="dev-ws-figs-card dev-ws-figs-tiles" data-topic-figures-layout="tiles" data-fig-count={data.figures.length}>
        {data.figures.map(cell)}
      </div>
    );
  }

  return (
    <section
      ref={strip}
      className="dev-ws-figs"
      data-topic-figures={handle}
      aria-label={t('project:places.topicFigures.label')}
      data-figs-as={drawnAs}
      data-figs-open={unfolded ? '' : undefined}
    >
      <FiguresLine data={data} days={days} open={unfolded} panel={panel} onToggle={() => setUnfolded((cur) => !cur)} />
      <div className="dev-ws-figs-head">
        <SectionHeader className="p-0">{t('project:places.topicFigures.window', { count: days })}</SectionHeader>
      </div>
      <div id={panel} className="dev-ws-figs-panel">
        {fold ? folded : card}
        {!fold && data.note ? <p className="dev-ws-figs-note">{data.note}</p> : null}
        {data.demo ? <p className="dev-ws-figs-note" data-topic-figures-demo="">{t('project:places.topicFigures.demo')}</p> : null}
      </div>
    </section>
  );
}

/** The phone's line after a read that failed: a tap reads again. */
function FiguresFailed({ onRetry }: { onRetry: () => void }): ReactNode {
  const t = useMessages('project');
  return (
    <section className="dev-ws-figs dev-ws-figs-line-only" aria-label={t('project:places.topicFigures.label')} data-topic-figures-failed="">
      <Button type="button" variant="unstyled" size="none" ink="none" className="dev-ws-figs-line" onClick={onRetry}>
        <span className="dev-ws-figs-line-text">
          <RichMessage id="project:places.topicFigures.failed" components={[<span className="dev-ws-figs-line-act" />]} />
        </span>
      </Button>
    </section>
  );
}

/** What is kept for a topic that has no figures. */
const NONE = 'none';

/** What a topic's strip is kept under in lib/kept-room.ts. Pure. */
export function figuresRoom(slug: string, handle: string): string {
  return `topic-figures:${slug}/${handle}`;
}

/**
 * Whether a topic's figures are drawn as the bot's grid, whose rows are
 * taller than tiles (services/topic-figures.js layoutFor: every figure has a
 * group and a column, which only the bot's do). Pure.
 */
export function figuresAsGrid(ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every((id) => id.startsWith('bot.'));
}

/**
 * Whether `slug` is Homeroom's own project, whose topics name the figures:
 * all of them are the platform's. Known from the project's own record, which
 * is read before its page is drawn.
 */
function platformProject(slug: string): boolean {
  if (typeof window === 'undefined') return false;
  const app = (window as unknown as { AppView?: { appData?: { slug?: string; self_hosted?: boolean } | null } }).AppView?.appData;
  return !!app && app.slug === slug && !!app.self_hosted;
}

/**
 * The strip's room while its figures are read, or nothing when there is
 * nothing to hold: `ids` are the figures the topic names, null while the
 * community's record is not read yet. Then a device that has drawn this topic
 * knows what it had, and one that has not takes a topic of Homeroom's own
 * project to have figures: on a phone that is the line, whatever they are.
 * On a phone the room is always the line's (app.css), and the kept height is
 * not used.
 */
export function TopicFiguresLoading({ slug, handle, ids }: {
  slug: string;
  handle: string;
  ids: readonly string[] | null;
}): ReactNode {
  const kept = keptRoom(figuresRoom(slug, handle));
  const [as, count] = (kept?.as || '').split(':');
  const cells = ids ? ids.length : Number(count) || 0;
  const line = <div className="dev-ws-figs-line"><Skeleton shape="muted" className="w-1/2 animate-pulse" /></div>;
  if (!ids && !kept && platformProject(slug)) {
    return (
      <section className="dev-ws-figs dev-ws-figs-loading dev-ws-figs-line-only" aria-hidden="true" data-topic-figures-loading="line">
        {line}
      </section>
    );
  }
  if (!cells) return null;
  const layout = as && as !== NONE ? as : (figuresAsGrid(ids || []) ? 'grid' : 'tiles');
  return (
    <section
      className="dev-ws-figs dev-ws-figs-loading"
      style={kept?.height ? { '--figs-kept': `${kept.height}px` } as CSSProperties : undefined}
      aria-hidden="true"
      data-topic-figures-loading={layout}
      data-figs-as={layout}
    >
      {line}
      <div className="dev-ws-figs-head animate-pulse"><Skeleton shape="muted" className="w-24" /></div>
      <div className="dev-ws-figs-panel">
        {layout === 'folded' ? (
          <div className="dev-ws-figs-folded animate-pulse">
            <Skeleton shape="muted" className="my-1 w-full max-w-md" />
          </div>
        ) : (
          // The card is still; what is drawn on it breathes.
          <div className="dev-ws-figs-card">
            <div className="dev-ws-figs-tiles animate-pulse">
              {Array.from({ length: cells }, (_, i) => <div key={i} className="dev-ws-fig" />)}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Each strip's last answer, for a channel opened again. */
const answers = new Map<string, TopicFiguresPayload>();

export function TopicFigures({ slug, topic }: {
  slug: string;
  topic: PlaceChannel & { figures?: string[] | null };
}): ReactNode {
  const shows = topicHasFigures(topic);
  const key = topic.key || '';
  const figureList = (topic.figures || []).join(',');
  const url = slug && key && shows ? figuresUrl(slug, key, demoAsked()) : null;
  // The address whose read failed with nothing to draw in its place. The
  // answers are kept beside it, so another topic starts from its own.
  const [failed, setFailed] = useState<string | null>(null);
  const [, answered] = useReducer((n: number) => n + 1, 0);
  const [tries, again] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!url) return undefined;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    fetch(url, ctl ? { signal: ctl.signal } : undefined)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!body || !Array.isArray(body.figures)) throw new Error('no figures');
        answers.set(url, body as TopicFiguresPayload);
        setFailed(null);
        answered();
      })
      .catch(() => { if (!ctl?.signal.aborted) setFailed(url); });
    return () => { ctl?.abort(); };
  }, [url, figureList, tries]);

  // A topic with none is kept as that, so the next cold load of its address
  // holds no line for it (TopicFiguresLoading).
  useEffect(() => {
    if (slug && !url && platformProject(slug)) keepRoom(figuresRoom(slug, topic.handle), 0, `${NONE}:0`);
  }, [slug, url, topic.handle]);

  if (!url) return null;
  const data = answers.get(url);
  if (data) return <TopicFiguresView handle={topic.handle} data={data} room={figuresRoom(slug, topic.handle)} />;
  if (failed === url) return <FiguresFailed onRetry={() => { setFailed(null); again(); }} />;
  return <TopicFiguresLoading slug={slug} handle={topic.handle} ids={topic.figures || []} />;
}
