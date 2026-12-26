/**
 * The Homeroom bot tab's list as three bands (24 Nov 2026, Evan's review of
 * the thread list, option D of the board drawn that day). Every thread is in
 * one of three places, and the list makes two things obvious: what is in
 * Needs you, and that an empty Needs you means you are finished.
 *
 *   [mark] Needs you: 23 · In progress: 5            ( + New chat )   ← the head card:
 *   ( 🔍 Search threads…              ⌘K ) ( ⫶ All projects ⌄ )        its line, then its tools
 *
 *   👤 Needs you  23                          ← a card a band, its strip first
 *   [ic] Homeroom   Rework challenges to match current goals   (Review plan)  ⋯
 *        #6277     Waiting for you to OK the plan · Sunday
 *               Show 17 more
 *
 *   🕒 In progress  5                         ← quiet grey state pills
 *   ✓ Done  80 this week                      ← a tick for what went live, else
 *                                               History's word; Show more runs
 *                                               on into History, 20 at a time
 *
 * FOUR CARDS, STACKED: the head, then one card a state, as this list has
 * always been drawn and as a thread is beside it. All three bands are always
 * open and none folds. Inside a band there are no project heads and no day
 * lines: its rows are newest first (./lines.ts newestFirst), and the band as
 * a whole shows its first few (BAND_FIRST) before its own Show more.
 *
 * DONE IS THE WHOLE PAST: this week's rows (Live this week, until today a
 * card of its own) and then History's (a card of its own too, by month),
 * each thread once. Show more adds twenty at a time and reads History's next
 * page when it runs out; its kind chips sit under the strip once it has been
 * pressed (or a kind was picked by an address). No month headings: each
 * row's second line says when.
 *
 * THE ROW, left to right: the project's tile; its name over the thread's
 * number (#6277, PR 7077; Only you for a private thread); the title over its
 * reason and time ("Waiting for you to OK the plan · Sunday"); and one thing
 * at its end (./lines.ts LineEnd): a verb pill in the accent in Needs you, a
 * grey state pill in In progress, a green tick for what went live, else
 * History's grey word. A private thread keeps its ⋯ with Mark done. The whole
 * row is one button; its pill is the same action, drawn as one.
 *
 * NARROW, UNDER 520PX OF LIST (app.css, the list's own container query, not
 * the window's): the default 352px beside a thread, and a phone. The project
 * column, the second line and the ⋯ go; the title takes up to two lines and
 * one small line under it keeps the project and the number ("Homeroom ·
 * #6277"). Mark done is then the thread's own ⋯, in its head.
 *
 * The open thread's row (`lit`, ./column.ts rowKey) is drawn where you are:
 * the lit tint behind it and its title in the lit ink, the accent's own.
 *
 * Rows here are 14px over 12, not the shell's 15 over 13 (AGENTS.md, "Type
 * and colour"): this page's exception, recorded there.
 */
import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Chip, FadeRail as KindRail } from '@/components/ui/chip';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import {
  ChatIcon, CheckIcon, ChevronDownIcon, ClockIcon, LockIcon, SearchIcon, UserGroupIcon, UserIcon, XIcon,
} from '@/components/ui/icons';
import { StateTag } from '@/components/ui/state-tag';

import { RichMessage, useMessages } from '../../lib/i18n/react';
import { groupRows, mergeHeld, openRows, type AiApp, type AiThread, type WorkRow } from './model';
import { ThreadDoneMenu } from '../messages/private-thread-done';
import { reload as reloadTab } from '../../lib/tab-build';
import { Marked, followFound } from './found';
import { BAND_FIRST, DONE_STEP, namesProject, newestFirst, useAiLines, type AiLines, type FoundLine, type Line } from './lines';
import { lineBefore, newCount, type LastVisit } from './visit';
import { usePhone } from './phone';
import { ProjectPicker } from './project-picker';
import { SettingsPencil } from '../dev-board/settings-pencil';
import { ListPane } from '../dev-board/list/list-pane';
import { foldsOlder } from '../dev-board/list/task-model';
import { AllProjectsHero, AllProjectsSwitch, type PickerFace } from './all-projects-head';
import { SmallTile } from './small-tile';
import { GlyphTile } from './glyph-tile';
import { HISTORY_KINDS, type HistoryKind } from './filter-address';
import type { HistoryRow, HistoryState } from './history';
import type { Found } from './search';
import { FiltersButton, KIND_WORDS, WHO_WORDS } from './filters-menu';
import { botTabCards, type CardKey } from '../dev-board/list/open-cards';
import { ALL_THREADS } from '../dev-board/list/needs-rows';
import { SearchEmpty, TaskCards, withTag } from '../dev-board/list/task-cards';
import { cardOf, doneWords, noneWordsOf, pictureFor, type RowPicture } from '../dev-board/list/task-model';
import { usePageDark } from '../../lib/page-theme';
import { dayStartUtc, DoneWeeks, weekStartUtc } from '../dev-board/list/done-weeks';
import type { SinceWeek } from '../dev-board/workshop/workshop';

// The plane a list stands on, as GroupedList draws one: the sheet's solid
// fill, 20px, one inset hairline, 16px in from the column's sides (app.css
// `--list-edge-gap`, which the Workshop's List reads for its own edge).
// Complete literals for Tailwind.
const SHEET = 'rounded-[20px] bg-[color:var(--dc-sheet-solid)] shadow-[inset_0_0_0_1px_var(--app-sheet-line)]';
const PLANE = `mx-[var(--list-edge-gap,16px)] ${SHEET}`;
// A band's card: the plane, with the strip and the rows 6px inside it.
const BAND = `${PLANE} p-1.5`;
// The same two flush with the column, for a page whose column has its own
// margin (a project's All items, AiBands `flush`).
/** The cards' plane flush with their column: the Workshop's List draws its own with it too (../dev-board/list/board-list.tsx). */
export const PLANE_FLUSH = SHEET;
const BAND_FLUSH = `${SHEET} p-1.5`;
// A chip on a sheet: the sheet's own hairline round it, so a white chip does not melt into it.
const CHIP_EDGE = 'shadow-[inset_0_0_0_1px_var(--app-sheet-line)]';
// Keyboard focus on anything pressable here: the accent's ring, inside the
// card so a card's edge never clips it.
const FOCUS = 'outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]';

// ── The row ──────────────────────────────────────────────────────────────

/**
 * The row's own button. Its hover and press are the row's fill; its pill
 * (`group`) answers both, so the pill reads as the button it is. Complete
 * literals: Tailwind's extractor reads source text.
 *
 * 10 Dec 2026 (request #7628): STRIPE_ROW below, every second row in a band
 * on a very soft tint, so the eye can follow one row across to its pill or
 * status. It is the same literal as ROW plus that wash.
 */
const ROW = `group relative flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-start hover:bg-zinc-900/[0.035] active:bg-zinc-900/[0.06] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] ${FOCUS}`;
const STRIPE_ROW = `group relative flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-start bg-zinc-900/[0.02] dark:bg-white/[0.03] hover:bg-zinc-900/[0.035] active:bg-zinc-900/[0.06] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] ${FOCUS}`;
// Where you are: the row whose thread is in the column, on the lit tint.
const LIT_ROW = `group relative flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-start bg-[color:var(--lit-tint)] text-[color:var(--lit-ink)] ${FOCUS}`;
// A row with its ⋯: lit whole, the ⋯ inside the tint (phone review #140).
const LIT_ROW_WHOLE = 'flex min-w-0 items-center rounded-xl bg-[color:var(--lit-tint)]';
const LIT_INK_ROW = `group relative flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-start text-[color:var(--lit-ink)] ${FOCUS}`;
// 2 Dec 2026 (request #7388): a vote to close a request wears the amber
// "needs a look" tint the app already has, so it stands out from a vote on a
// change. A lit row keeps its lit tint, so the open row stays obvious.
const CLOSE_ROW = `group relative flex min-h-[44px] w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-start hover:bg-zinc-900/[0.035] active:bg-zinc-900/[0.06] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] bg-[color:var(--state-attention-bg)] ${FOCUS}`;

/**
 * #6262: the dot in the row's leading padding, so rows with and without one
 * stay lined up. The accent the pills use. Mobile polish 05 (24 Nov 2026):
 * 7px, on every row new since your last visit as well as one with unread
 * messages.
 */
const DOT = 'absolute start-1 top-1/2 h-[7px] w-[7px] -translate-y-1/2 rounded-full bg-violet-600 dark:bg-violet-300';

// The one thing at a row's end (./lines.ts LineEnd). A tag never wraps: the
// title truncates instead, so the tags keep one right edge down a band.
function RowEnd({ line }: { line: Line }): ReactNode {
  const end = line.end;
  if (!end || !end.text) return null;
  // The row is what you tap, so its word is the one tag (@/components/ui/
  // state-tag): what asks for you ("Vote", "Read", "Review plan") in its
  // needs-you state, where a thing stands ("Up for a vote") plain. Only a
  // decision is filled in the dark: any other ask is the `ask` tint there.
  if (end.kind === 'act') return <StateTag state="needs" ask={!end.decision} data-ai-row-end="act">{end.text}</StateTag>;
  if (end.kind === 'state') return <StateTag data-ai-row-end="state">{end.text}</StateTag>;
  // 1 Dec 2026: something under way ("Merging in a few minutes"), its spinner beside its words.
  if (end.kind === 'work') return <StateTag state="working" data-ai-row-end="work">{end.text}</StateTag>;
  if (end.kind === 'tick') {
    // A finished thing gets no fill: the tick alone, its word for a screen reader.
    return (
      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-[color:var(--state-ok)]" data-ai-row-end="tick">
        <CheckIcon className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth="2.25" />
        <span className="sr-only">{end.text}</span>
      </span>
    );
  }
  return <span className="shrink-0 whitespace-nowrap text-xs text-zinc-500 dark:text-zinc-400" data-ai-row-end="word">{end.text}</span>;
}

/** A row's tile: its project's, or a lock for a private thread in no project. */
function RowTile({ app, pic, glyph }: { app: AiApp | null; pic?: RowPicture | null; glyph: Line['glyph'] }): ReactNode {
  // 30 Nov 2026: a picture row (the new Workshop's list, ./lines.ts `pic`):
  // the change's after still, or what the row is (its glyph, ./glyph-tile.tsx)
  // framed where a picture would be. app.css gives the frame its picture's shape.
  // 1 Dec 2026: the still in the page's mode, following a switch live
  // (task-model.ts pictureFor; both lists hand it the light and dark pair).
  const dark = usePageDark();
  if (pic !== undefined) {
    const src = pictureFor(pic, dark);
    return (
      <span className="ai-row-pic shrink-0 overflow-hidden" aria-hidden="true" data-ai-row-pic={src ? 'shot' : 'glyph'}>
        {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <GlyphTile glyph={glyph} />}
      </span>
    );
  }
  if (app) return <SmallTile app={app} size="band" />;
  return (
    <span className="ai-row-tile flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-zinc-900/[0.06] text-zinc-500 dark:bg-white/[0.1] dark:text-zinc-400" aria-hidden="true">
      <LockIcon className="h-3.5 w-3.5" />
    </span>
  );
}

function RowButton({ line, inLitRow = false, striped = false }: { line: Line; inLitRow?: boolean; striped?: boolean }): ReactNode {
  const t = useMessages('messages');
  // #6421: a thread that holds several requests says how many after its title.
  const many = Number(line.requests) > 1;
  const requestsWord = many ? t('messages:ai.row.requests', { count: line.requests }) : '';
  const tooltip = many ? `${line.tooltip} · ${requestsWord}` : line.tooltip;
  const project = line.project || '';
  const ref = line.ref || '';
  // #7781: a narrow row that names its project says it on its own line above
  // the title, in the wide row's project column's type, since the small grey
  // line was too faint to read on a phone. A private thread in no project is
  // only its "Only you" there, so it keeps that on its small line.
  const named = namesProject(line);
  // The narrow row's one small line: its number (only its number on a list
  // of one project's, which names no project, and with the project now on
  // the line above). 7 Dec 2026: then how long ago, where the row says it
  // (`when`), since the narrow row hides the second line that says it.
  const place = named ? ref : (project || ref);
  const where = place && line.when ? t('messages:ai.row.whereWhen', { where: place, when: line.when }) : place;
  return (
    <button
      type="button"
      className={line.lit ? (inLitRow ? LIT_INK_ROW : LIT_ROW) : line.closes ? CLOSE_ROW : striped ? STRIPE_ROW : ROW}
      data-ai-striped={!line.lit && !line.closes && striped ? '' : undefined}
      onClick={line.open}
      title={tooltip}
      data-ai-line={line.kind}
      data-ai-closes={line.closes ? String(line.closes) : undefined}
      data-ai-lit={line.lit ? '' : undefined}
      data-ai-fresh={line.fresh ? '' : undefined}
      data-ai-new={line.isNew ? '' : undefined}
      aria-current={line.lit ? 'true' : undefined}
      aria-expanded={line.expanded}
    >
      {line.fresh || line.isNew ? <span className={DOT} aria-hidden="true" data-ai-dot="" /> : null}
      <RowTile app={line.app} pic={line.pic} glyph={line.glyph} />
      {/* The wide row's project column (app.css hides it under 520px of list). */}
      <span className="ai-row-project min-w-0 shrink-0" data-ai-row-project="">
        {project ? <span className="block truncate text-[13px] font-semibold leading-[18px] text-zinc-900 dark:text-zinc-100">{project}</span> : null}
        <span className="block truncate text-xs leading-4 tabular-nums text-zinc-500 dark:text-zinc-400" data-ai-line-number="">{ref}</span>
      </span>
      <span className="min-w-0 flex-1">
        {/* #7781: the project's name on a narrow row, where the project
            column is hidden (app.css shows it only under 520px of list). */}
        {named ? (
          <span className="ai-row-project-line block truncate text-[13px] font-semibold leading-[18px] text-zinc-900 dark:text-zinc-100" data-ai-line-project="">{project}</span>
        ) : null}
        <span
          className={`ai-row-title block truncate text-sm leading-[19px] ${line.lit
            ? 'font-semibold'
            : line.fresh
              // #6262: what is new is bold.
              ? 'font-bold text-zinc-900 dark:text-zinc-100'
              : 'font-semibold text-zinc-900 dark:text-zinc-100'}`}
          data-ai-line-title=""
        >
          {line.title}
          {many ? (
            <span className="ms-1 text-xs font-normal text-zinc-500 dark:text-zinc-400" data-ai-line-requests={line.requests}>
              {requestsWord}
            </span>
          ) : null}
        </span>
        {line.sub ? (
          <span className="ai-row-sub block truncate text-xs leading-4 text-zinc-500 dark:text-zinc-400" data-ai-line-why="">{line.sub}</span>
        ) : null}
        {where ? (
          <span className="ai-row-where truncate text-xs leading-4 text-zinc-500 dark:text-zinc-400" data-ai-line-where="">{where}</span>
        ) : null}
      </span>
      <RowEnd line={line} />
      {/* Mobile polish 05: the dot, said. */}
      {line.isNew ? <span className="sr-only" data-ai-new-spoken="">{t('messages:ai.row.newSpoken')}</span> : null}
      <span className="sr-only">{tooltip}</span>
    </button>
  );
}

/**
 * 24 Nov 2026 (mobile 04): Dismiss, beside Reply on a thread somebody named
 * you in: the one Needs you row that asks a courtesy rather than a
 * decision, so the one that can be waved off. Quiet, as Mark done is in a
 * private thread's ⋯: grey words, no fill, its own target at the row's end,
 * on a phone as well (it is outside `ai-row-menu`, which a narrow row drops).
 */
const DISMISS = `inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-xl px-2.5 text-[13px] font-semibold text-zinc-500 hover:bg-zinc-900/[0.035] hover:text-zinc-700 active:bg-zinc-900/[0.06] dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-zinc-200 dark:active:bg-white/[0.08] ${FOCUS}`;

/**
 * 2 Dec 2026 (#7377): a row's one action (./lines.ts `action`), Unarchive on
 * an archived Done row. Dismiss's quiet grey words and target, with a
 * hairline border so it reads as a button apart from the row it sits on, and
 * no fill: it is never the accent pill. Disabled, it dims while the press
 * runs (its words stay as they are).
 */
const ROW_ACTION = `inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-xl border border-zinc-300/80 px-2.5 text-[13px] font-semibold text-zinc-500 hover:bg-zinc-900/[0.035] hover:text-zinc-700 active:bg-zinc-900/[0.06] disabled:opacity-60 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-zinc-200 dark:active:bg-white/[0.08] ${FOCUS}`;

/**
 * 17 Dec 2026: what closes the thread open beside the list, given by the
 * task lists' tray (../dev-board/list/task-cards.tsx, THE CLOSE CHIP) to the
 * rows inside it: the lit row there, In progress's or Done's, ends in a close
 * chip. Null everywhere else, and where the list cannot close what is open.
 */
export const TrayClose = createContext<(() => void) | null>(null);

/**
 * 17 Dec 2026: the close chip (`TrayClose`), the open thread's row in the
 * tray, under its shut bar: × in a small quiet disc, as Dismiss is a
 * quiet tag, with its own 44px target (36px from 768px) at the row's end.
 * It closes the thread beside the list, as the thread's own × does. Its
 * ink is the lit row's; its disc is app.css's (THE CLOSE CHIP), where the tray
 * folds it away.
 */
const ROW_CLOSE = `ai-row-close inline-flex min-h-[44px] w-11 md:min-h-[36px] md:w-10 shrink-0 items-center justify-center rounded-xl text-[color:var(--lit-ink)] ${FOCUS}`;

/**
 * A row, and its ⋯ where it has one (#6159: a private thread's, with Mark
 * done). Every wide row keeps the ⋯'s room (`ai-row-menu`), so the pills
 * line up down the band whichever rows have one; app.css takes it away on a
 * narrow row, where Mark done is the thread's own ⋯ in its head. A thread
 * somebody named you in has Dismiss after its Reply (mobile 04), and a row
 * with its own `action` (an archived Done row's Unarchive, #7377) has that
 * button there instead, outside the ⋯'s room so a phone keeps it. The open
 * thread's row in the tray has its close chip there too (17 Dec 2026,
 * `TrayClose`).
 */
export function Row({ line, striped = false }: { line: Line; striped?: boolean }): ReactNode {
  const t = useMessages('messages');
  const done = line.done;
  const dismiss = line.dismiss;
  const action = line.action;
  const trayClose = useContext(TrayClose);
  const close = line.lit ? trayClose : null;
  // The action's own press: busy until it settles, so it cannot be pressed
  // twice; its words stay (no "..." here, which belonged to the button the
  // row itself used to be).
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const pressAction = async () => {
    if (!action || busy) return;
    setBusy(true);
    try {
      await action.press();
    } catch {
      // The press reports its own failure; the button is usable again below.
    } finally {
      if (live.current) setBusy(false);
    }
  };
  // Lit whole, its ⋯, its Dismiss, its action or its close chip inside the tint (phone review #140).
  const whole = !!line.lit && (!!done || !!dismiss || !!action || !!close);
  return (
    <div className={whole ? LIT_ROW_WHOLE : 'flex min-w-0 items-center'} data-ai-row="" data-ai-line-done={done ? '' : undefined} data-ai-row-whole={whole ? '' : undefined}>
      <div className="min-w-0 flex-1"><RowButton line={line} inLitRow={whole} striped={striped} /></div>
      {dismiss ? (
        <button
          type="button"
          className={DISMISS}
          onClick={dismiss}
          aria-label={t('messages:ai.named.dismissLabel', { title: line.title })}
          title={t('messages:ai.named.dismissTitle')}
          data-ai-dismiss=""
        >
          {t('messages:ai.named.dismiss')}
        </button>
      ) : null}
      {action ? (
        <button
          type="button"
          className={ROW_ACTION}
          onClick={pressAction}
          title={action.title}
          disabled={busy}
          data-ai-row-action=""
        >
          {action.text}
        </button>
      ) : null}
      {close ? (
        // Its room, which the open tray folds away (app.css THE CLOSE CHIP).
        <span className="ai-row-close-room flex shrink-0" data-ai-row-close-room="">
          <Button
            type="button"
            variant="unstyled"
            size="none"
            ink="none"
            className={ROW_CLOSE}
            onClick={close}
            aria-label={t('messages:ai.row.closeLabel', { title: line.title })}
            title={t('core:common.close')}
            data-ai-row-close=""
          >
            <span className="ai-row-close-disc" aria-hidden="true"><XIcon strokeWidth="2.25" /></span>
          </Button>
        </span>
      ) : null}
      <span className="ai-row-menu flex w-8 shrink-0 items-center justify-center">
        {done ? (
          <ThreadDoneMenu rootId={done.rootId} done={false} name={line.title} onChanged={(state) => { if (state === 'done') done.mark(); }} className="shrink-0" />
        ) : null}
      </span>
    </div>
  );
}

// ── A band ───────────────────────────────────────────────────────────────

const STRIP = 'flex min-h-[40px] items-center gap-2 rounded-[14px] px-3 py-2';
const STRIP_OWE = `${STRIP} bg-[color:var(--accent-tint)] text-[color:var(--accent-tint-ink)]`;
const STRIP_QUIET = `${STRIP} bg-zinc-900/[0.04] text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-100`;
const COUNT = 'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-xs font-bold tabular-nums dark:bg-zinc-900';
/**
 * Mobile polish 05 (24 Nov 2026): what is new since your last visit, at the
 * heading's end ("2 new"): a small pill filled with the accent, for what
 * Show more hides. Beside the band's own count, never added to it.
 */
const NEW_COUNT = 'ms-auto inline-flex h-5 shrink-0 items-center rounded-full bg-[color:var(--accent)] px-2 text-[11px] font-bold leading-5 tabular-nums text-[color:var(--accent-ink)]';

/**
 * A band's header strip: its icon, its name and its count (or what stands
 * for one), as a heading whose spoken name carries the count.
 */
export function BandHead({ owe = false, icon, name, count, aside, spoken, news = 0, extra = null }: {
  owe?: boolean;
  icon: ReactNode;
  name: string;
  /** Beside the name, in a pill: the band's count. */
  count?: number | null;
  /** After it, in the lighter weight: what stands for a count ("all done", "80 this week"). */
  aside?: string | null;
  /** The heading's whole name for a screen reader: its name and its count. */
  spoken: string;
  /** Mobile polish 05: how many of its rows are new since your last visit; zero says nothing. */
  news?: number;
  extra?: ReactNode;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <div className={owe ? STRIP_OWE : STRIP_QUIET} data-ai-band="">
      <h3 className="m-0 flex min-w-0 items-center gap-2 text-[15px] font-semibold leading-5">
        <span className="flex shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px]" aria-hidden="true">{icon}</span>
        <span className="truncate" aria-hidden="true">{name}</span>
        {count ? <span className={`${COUNT} ${owe ? 'text-[color:var(--accent-tint-ink)]' : 'text-zinc-500 dark:text-zinc-400'}`} aria-hidden="true" data-ai-band-count="">{count}</span> : null}
        {aside ? (
          <span className={`truncate text-[13px] font-medium ${owe ? '' : 'text-zinc-500 dark:text-zinc-400'}`} aria-hidden="true" data-ai-band-aside="">{aside}</span>
        ) : null}
        <span className="sr-only">{news > 0 ? t('messages:ai.band.withNew', { heading: spoken, count: news }) : spoken}</span>
      </h3>
      {news > 0 ? <span className={NEW_COUNT} aria-hidden="true" data-ai-band-new="">{t('messages:ai.band.newCount', { count: news })}</span> : null}
      {extra}
    </div>
  );
}

/**
 * #6312 (4 Nov 2026): the box the fold clips while it opens and shuts; its
 * rows keep their own padding, so a row with something new shows its dot
 * folded and open alike.
 */
const FOLD_CLIP = 'min-h-0 overflow-hidden';

/**
 * 19 Nov 2026: how a band's Show more opens and shuts. Its height eases on
 * one curve both ways. Opening, its rows fade in as the room opens. Shutting,
 * they stay drawn while the clip takes them from the bottom up, and turn
 * transparent only once the room is gone.
 */
const FOLD_OPEN = 'grid-rows-[1fr] opacity-100 [transition:grid-template-rows_300ms_cubic-bezier(0.4,0,0.2,1),opacity_200ms_ease-out]';
const FOLD_SHUT = 'grid-rows-[0fr] opacity-0 [transition:grid-template-rows_300ms_cubic-bezier(0.4,0,0.2,1),opacity_0s_linear_300ms]';

export const MORE = `flex w-full min-h-[44px] md:min-h-[36px] items-center justify-center gap-1 rounded-xl py-2 text-[13px] font-semibold text-violet-700 hover:bg-zinc-900/[0.035] hover:text-violet-800 active:bg-zinc-900/[0.06] disabled:opacity-60 dark:text-violet-300 dark:hover:bg-white/[0.05] dark:hover:text-violet-200 ${FOCUS}`;

// Waiting on you's way back, at the end of its accent-tinted strip.
const WAITING_BACK = `ms-auto inline-flex min-h-[32px] shrink-0 items-center rounded-lg px-2 text-[13px] font-semibold hover:bg-white/50 active:bg-white/70 dark:hover:bg-white/[0.1] dark:active:bg-white/[0.16] ${FOCUS}`;

/**
 * Mobile polish 05 (24 Nov 2026): the line under a band's last new row.
 * Everything above it is new since your last visit, everything below it you
 * have seen. A 1.5px rule in the accent across the band, inset as the rows
 * are, with the time of the last visit at its end ("New since 9:40"). A real
 * element, so a screen reader hears it. The rule is a filled bar, not a
 * border: Chrome draws a 1.5px border 1px wide (it snaps border widths to
 * whole pixels) and leaves a bar's height alone.
 */
function NewLine({ since }: { since: string }): ReactNode {
  const t = useMessages('messages');
  const words = t('messages:ai.band.newSince', { time: since });
  return (
    <div role="separator" aria-label={words} className="flex items-center gap-2 px-3 py-1.5" data-ai-new-line="">
      <span className="h-[1.5px] min-w-0 flex-1 rounded-full bg-[color:var(--accent)]" aria-hidden="true" />
      <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold leading-[18px] text-[color:var(--accent)]" aria-hidden="true">{words}</span>
    </div>
  );
}

/** Rows, with the band's line before `before` (./visit.ts lineBefore) when it is one of them. */
function RowsWithLine({ lines, before, since, from = 0 }: { lines: Line[]; before: string | null; since: string; from?: number }): ReactNode {
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={line.key}>
          {before && since && line.key === before ? <NewLine since={since} /> : null}
          <Row line={line} striped={(from + i) % 2 === 1} />
        </Fragment>
      ))}
    </>
  );
}

/**
 * A band's rows: its first few, then the rest folded under its own Show
 * more, which opens them in place (Show less shuts them). The row you are on
 * is never folded away; nor, in Needs you, is one with something new (#6262)
 * or one that moved while the page was up (PR 6792): past the first few they
 * join them, in their order (./model.ts groupRows). In progress passes
 * `lift` `'moved'` (#7138): a row that is only new since the last visit stays
 * behind Show more, so the band keeps its default length.
 * Opened, the rows that were in sight stay where they were (openRows).
 */
export function BandRows({ lines, first, since = '', lift = true, more = null, older = false }: {
  lines: Line[];
  first: number;
  since?: string;
  lift?: boolean | 'moved';
  /**
   * 11 Dec 2026: the band folds at its settled rows (../dev-board/list/
   * task-model.ts foldAt), so while every row it folds is settled its Show
   * more says "Show 4 older" (foldsOlder). Needs you and Waiting on someone
   * pass it; elsewhere a folded row is only further down, not older.
   */
  older?: boolean;
  /**
   * 1 Dec 2026 (one task list, rule 14): what reads further once every row
   * here is shown (the Workshop's board pager). Its press is the band's one
   * Show more: while rows are folded, Show more opens them; once they are
   * all in sight, Show more is this, and there is no Show less beside it.
   */
  more?: BandMore | null;
}): ReactNode {
  const t = useMessages('messages');
  // The rows in sight when Show more was pressed, by key, and every row the
  // group had then (an arrival since goes to its place: openRows): open while kept.
  const [kept, setKept] = useState<{ top: string[]; known: string[] } | null>(null);
  const open = !!kept;
  const { items, shown, hidden } = kept ? openRows(lines, kept.top, kept.known) : groupRows(lines, first, false, lift);
  const visible = hidden ? items.slice(0, shown) : items;
  const folded = hidden ? items.slice(shown) : [];
  // Mobile polish 05: the line goes before the first seen row after the last
  // new one, in whichever part it is: under Show more, it opens with it.
  const before = lineBefore(items);
  // Every row in sight (none folded, or the fold open): the next Show more reads further.
  const further = !!more && (!hidden || open);
  // What the fold's Show more says while shut: older, when all it hides is settled.
  const olderFold = older && foldsOlder(folded);
  return (
    <>
      <RowsWithLine lines={visible} before={before} since={since} from={0} />
      {further ? (
        <>
          {hidden ? <RowsWithLine lines={folded} before={before} since={since} from={visible.length} /> : null}
          <button
            type="button"
            className={MORE}
            disabled={more!.busy}
            onClick={more!.onPress}
            data-ai-group-more=""
            data-board-list-more=""
          >
            {more!.label || t('messages:ai.band.showMore')}
            <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </>
      ) : null}
      {!further && hidden ? (
        <div
          className={`grid motion-reduce:transition-none ${open ? FOLD_OPEN : FOLD_SHUT}`}
          aria-hidden={open ? undefined : true}
          inert={!open}
          data-ai-group-rest=""
        >
          <div className={FOLD_CLIP}>
            <RowsWithLine lines={folded} before={before} since={since} from={visible.length} />
          </div>
        </div>
      ) : null}
      {!further && hidden ? (
        <button
          type="button"
          className={MORE}
          onClick={() => setKept(open ? null : { top: items.slice(0, shown).map((line) => line.key), known: items.map((line) => line.key) })}
          aria-expanded={open}
          data-ai-group-more=""
        >
          {open ? t('messages:ai.work.showLess')
            : olderFold ? t('messages:ai.work.showOlder', { count: hidden })
              : t('messages:ai.work.showMore', { count: hidden })}
          <ChevronDownIcon className={`h-4 w-4 transition-transform motion-reduce:transition-none${open ? ' rotate-180' : ''}`} aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
}

/** A band's one Show more past its own rows (BandRows `more`): its words, its press, and whether it is reading. */
export interface BandMore {
  label?: string;
  onPress: () => void;
  busy?: boolean;
}

/**
 * #6245: while the pointer is over a card or a row in it has keyboard
 * focus, keep the order it was drawn in, so a live refresh cannot slide a row
 * out from under the one being pressed. Anything that left drops out at once.
 * On release the card settles into the incoming order.
 *
 * 11 Dec 2026: a row that arrived meanwhile (new, or moved in from another
 * section) is drawn where the card's own order puts it (./model.ts
 * mergeHeld): a new thread in Needs you is at the top, not under the rows
 * drawn before it. The drawn rows keep their order among themselves and
 * shift down by it, and once it is drawn it is held with them.
 *
 * 7 Dec 2026 (Evan): and while a row in it is open (`lit`, the row the panel
 * beside the list shows). Opening a row takes its dot off at once, and a
 * row's dot and its place come from one flag (what is new goes first,
 * ../dev-board/list/task-model.ts orderOf), so the row you pressed dropped
 * down its card under the pointer as its panel opened. Now it keeps its
 * place, without its dot, until no row in the card is open and the pointer
 * and focus have left it: closing the panel, or opening a row in another
 * card, lets the card settle. The order kept is the one last on screen
 * (`onScreen`), not the one the press brings, because on touch the pointer
 * leaves before the click that opens the row.
 */
export function useHeld(lines: Line[]) {
  const ref = useRef<HTMLElement | null>(null);
  // The order last drawn, by key, as each render commits.
  const onScreen = useRef<string[] | null>(null);
  const [using, setUsing] = useState(false);
  const [drawn, setDrawn] = useState<string[] | null>(null);
  const holding = using || lines.some((line) => line.lit);
  // Set while rendering, so the first frame of a hold already keeps the order.
  if (holding && !drawn) setDrawn(onScreen.current || lines.map((line) => line.key));
  if (!holding && drawn) setDrawn(null);
  const hold = holding && drawn ? mergeHeld(lines, drawn) : null;
  const held = hold ? hold.rows : lines;
  // 11 Dec 2026: a row that arrived is drawn at its place in the list's
  // order, and from then on it is one of the drawn rows: a later refresh
  // moves it no more than them.
  if (hold && hold.drawn.length !== drawn!.length) setDrawn(hold.drawn);
  useEffect(() => {
    onScreen.current = held.map((line) => line.key);
  });
  const start = () => setUsing(true);
  const end = () => setUsing(false);
  const within = (node: EventTarget | null) => !!ref.current && node instanceof Node && ref.current.contains(node);
  const handlers = {
    onPointerEnter: start,
    onPointerLeave: end,
    onFocus: (e: React.FocusEvent) => { if (!within(e.relatedTarget)) start(); },
    onBlur: (e: React.FocusEvent) => { if (!within(e.relatedTarget)) end(); },
  };
  return { ref, held, handlers };
}

/**
 * Offline test, 2 Nov 2026: the lists could not be read and this device kept
 * no copy of them, so Needs you says why it shows nothing, in words, with a
 * way to read them again. Plain, not red: being offline is a state.
 */
export function ListsFailed({ failed, onRetry }: { failed: 'unreachable' | 'failed'; onRetry: () => void }): ReactNode {
  const t = useMessages('messages');
  return (
    <div className="px-3 py-3" data-ai-failed={failed} role="status">
      <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">
        {failed === 'unreachable' ? t('messages:ai.work.unreachable') : t('messages:ai.work.failed')}
      </p>
      <button
        type="button"
        className={`mt-1 inline-flex min-h-[44px] md:min-h-0 items-center rounded-md py-1 text-[13px] font-semibold text-violet-700 hover:text-violet-800 dark:text-violet-300 dark:hover:text-violet-200 ${FOCUS}`}
        onClick={onRetry}
        data-ai-retry=""
      >
        {t('core:common.tryAgain')}
      </button>
    </div>
  );
}

/** Two rows' lines while a band's rows are on their way: two bars, no more. */
export function LoadingLines({ label, ...props }: { label: string } & React.HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <SkeletonGroup label={label} className="flex flex-col gap-8 px-3 py-4" {...props}>
      <Skeleton className="w-1/2" />
      <Skeleton className="w-2/5" />
    </SkeletonGroup>
  );
}

/**
 * ONE BAND (30 Nov 2026): the card every band of the list is drawn in, here
 * and on a project's All items list (../dev-board/list/board-list.tsx),
 * Yours on or not: the plane, its strip (`head`, a BandHead),
 * anything that rides under the strip (`top`: Done's kind chips), then its
 * body, 4px under them (rows, a note, a foot). `flush`: no 16px side margin,
 * for a page whose column has its own. app.css draws what is inside under
 * `:is(#ai-screen, #dev-board-list) .ai-lists`, so the caller puts its bands
 * in a `.ai-lists` column.
 */
export function Band({ sheet, list, head, top = null, children = null, flush = false, className = '', sheetRef, sectionRef, sectionProps }: {
  /** `data-ai-sheet`: which card this is. */
  sheet: string;
  /** `data-ai-list`: which list it holds; "work" and "waiting" get Needs you's tinted strip. */
  list: string;
  head: ReactNode;
  top?: ReactNode;
  children?: ReactNode;
  flush?: boolean;
  className?: string;
  sheetRef?: React.Ref<HTMLDivElement>;
  sectionRef?: React.Ref<HTMLElement>;
  /** More for the section: the held order's handlers, a page's own data attributes. */
  sectionProps?: React.HTMLAttributes<HTMLElement> & Record<string, unknown>;
}): ReactNode {
  const card = flush ? BAND_FLUSH : BAND;
  return (
    <div ref={sheetRef} className={className ? `${card} ${className}` : card} data-ai-sheet={sheet}>
      <section ref={sectionRef} data-ai-list={list} {...sectionProps}>
        {head}
        {top}
        <div className="pt-1">{children}</div>
      </section>
    </div>
  );
}

/**
 * NOTHING NEEDS YOU (exported 30 Nov 2026): Needs you's line when it is
 * empty, with a check: you are finished, and the platform is doing the rest,
 * which it counts. This tab's band and a project's All items list say it the
 * same way.
 */
export function NothingNeedsYou({ progressCount }: { progressCount: number }): ReactNode {
  return (
    <p className="m-0 flex items-start gap-2.5 px-3 py-3 text-[13px] leading-5 text-zinc-500 dark:text-zinc-400" data-ai-empty="">
      <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--state-ok)]" aria-hidden="true" strokeWidth="2.25" />
      <span>
        <RichMessage
          id={progressCount ? 'messages:ai.band.clear' : 'messages:ai.band.clearAlone'}
          values={{ count: progressCount }}
          components={[<strong className="font-semibold text-zinc-900 dark:text-zinc-100" />]}
        />
      </span>
    </p>
  );
}

/** A band's one line in place of its rows: nothing in it, or nothing that matched. */
export function BandNote({ children, ...props }: { children: ReactNode } & React.HTMLAttributes<HTMLParagraphElement>): ReactNode {
  return <p className="m-0 px-3 py-3 text-[13px] text-zinc-500 dark:text-zinc-400" {...props}>{children}</p>;
}

/**
 * WAITING ON YOU (24 Nov 2026): the list the head's Needs you count opens
 * (#7103). One card, one row for every thing that needs the person, each
 * with the action pill it has in Needs you and opening the request or change
 * it is about. Nothing folds and there is no Show more: the count the head
 * gave and the rows here are one number. Its way back is All threads.
 */
function WaitingCard({ lines, count, ready, failed, onRetry, onClose, searching, noneWords, flush = false }: {
  lines: Line[];
  count: number;
  ready: boolean;
  failed: 'unreachable' | 'failed' | null;
  onRetry?: () => void;
  onClose?: () => void;
  searching: boolean;
  noneWords: string;
  /** Flush with the column (AiBands `flush`). */
  flush?: boolean;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <Band
      sheet="waiting"
      list="waiting"
      flush={flush}
      head={(
        <BandHead
          owe
          icon={<UserIcon />}
          name={t('messages:ai.waiting.title')}
          count={count || null}
          spoken={t('messages:ai.waiting.titleCount', { count })}
          extra={onClose ? (
            <button type="button" className={WAITING_BACK} onClick={onClose} data-ai-waiting-close="">
              <span aria-hidden="true">‹ </span>{t('messages:ai.waiting.all')}
            </button>
          ) : null}
        />
      )}
    >
      {failed ? <ListsFailed failed={failed} onRetry={() => onRetry?.()} /> : null}
      {lines.length ? (
        <BandRows lines={lines} first={Infinity} />
      ) : !ready ? (
        failed ? null : <LoadingLines label={t('messages:ai.waiting.loading')} data-ai-loading="" />
      ) : searching ? (
        <BandNote data-ai-empty="waiting">{noneWords}</BandNote>
      ) : (
        <p className="m-0 flex items-start gap-2.5 px-3 py-3 text-[13px] leading-5 text-zinc-500 dark:text-zinc-400" data-ai-empty="waiting">
          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--state-ok)]" aria-hidden="true" strokeWidth="2.25" />
          <span>{t('messages:ai.waiting.empty')}</span>
        </p>
      )}
    </Band>
  );
}

/**
 * IN PROGRESS (25 Nov 2026, #7157): the list the head's In progress count
 * opens, Waiting on you's sibling. One card, one row for every thread being
 * built, checked or waiting on somebody else, each as its band draws it.
 * Nothing folds and there is no Show more, so the count the head gave and
 * the rows here are one number. Its way back is All threads.
 */
function ProgressCard({ lines, ready, failed, onRetry, onClose, searching, noneWords, flush = false }: {
  lines: Line[];
  ready: boolean;
  failed: 'unreachable' | 'failed' | null;
  onRetry?: () => void;
  onClose?: () => void;
  searching: boolean;
  noneWords: string;
  /** Flush with the column (AiBands `flush`). */
  flush?: boolean;
}): ReactNode {
  const t = useMessages('messages');
  const count = lines.length;
  return (
    <Band
      sheet="progress"
      list="progress"
      flush={flush}
      head={(
        <BandHead
          icon={<ClockIcon />}
          name={t('messages:ai.band.progress')}
          count={count || null}
          spoken={count ? t('messages:ai.band.progressCount', { count }) : t('messages:ai.band.progress')}
          extra={onClose ? (
            <button type="button" className={WAITING_BACK} onClick={onClose} data-ai-progress-close="">
              <span aria-hidden="true">‹ </span>{t('messages:ai.waiting.all')}
            </button>
          ) : null}
        />
      )}
    >
      {failed ? <ListsFailed failed={failed} onRetry={() => onRetry?.()} /> : null}
      {lines.length ? (
        <BandRows lines={lines} first={Infinity} />
      ) : !ready ? (
        failed ? null : <LoadingLines label={t('messages:ai.progress.loading')} data-ai-loading="" />
      ) : searching ? (
        <BandNote data-ai-empty="progress">{noneWords}</BandNote>
      ) : (
        <BandNote data-ai-empty="progress">{t('messages:ai.band.progressEmpty')}</BandNote>
      )}
    </Band>
  );
}

// ── Search's messages ────────────────────────────────────────────────────

/**
 * 13 Nov 2026: the words the search found, in a message's snippet. The
 * accent's own tint behind them (a token, so it follows the theme) and the
 * title's ink and weight, so they stand out of the quiet line round them.
 */
const FOUND_MARK = 'rounded-[3px] bg-[color:var(--accent-tint)] font-semibold text-zinc-900 dark:text-zinc-100';
const FOUND_ROW = `flex w-full min-h-[44px] md:min-h-[36px] items-center gap-3 rounded-xl px-3 py-1.5 text-start hover:bg-zinc-900/[0.035] active:bg-zinc-900/[0.06] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] ${FOCUS}`;

/**
 * 13 Nov 2026 (./search.ts): a message the search found, as one of the
 * list's quiet rows, and a link to it: its snippet with the found words
 * marked, where it is (its thread's name, or the chat itself) and its day.
 * Where the list is narrow, where it is goes on a second line (app.css). The
 * link's name says all of it, and who wrote it.
 */
function FoundRow({ line }: { line: FoundLine }): ReactNode {
  return (
    <a
      href={line.href}
      className={FOUND_ROW}
      title={line.name}
      aria-label={line.name}
      onClick={(e) => {
        // 1 Dec 2026: a project's own message opens where its list opens a row.
        if (line.go) {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          line.go();
          return;
        }
        followFound(e, line.href, { messageId: line.messageId, q: line.q });
      }}
      data-ai-found={line.thread ? 'thread' : 'chat'}
    >
      <span className="flex shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden="true"><ChatIcon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-5 text-zinc-600 dark:text-zinc-400" data-ai-found-words="">
          <Marked parts={line.parts} className={FOUND_MARK} />
        </span>
        <span className="ai-found-place-under block truncate text-xs leading-4 text-zinc-500 dark:text-zinc-400">{line.place}</span>
      </span>
      <span className="ai-found-place max-w-[40%] shrink truncate text-[13px] text-zinc-500 dark:text-zinc-400" data-ai-found-place="">{line.place}</span>
      <span className="shrink-0 whitespace-nowrap text-[13px] text-zinc-500 dark:text-zinc-400">{line.date}</span>
    </a>
  );
}

// ── The list ─────────────────────────────────────────────────────────────

export function AiLists({
  newChat = null, search = null, query = '', onQueryClear, found, onFoundRetry, lit = null, ready, failed = null, onRetry, rows, owed, progress, waiting, live,
  openRow, openThread, onDone, onDismiss, picked: pickedIn = [], onPick, appFor, history = null, historyKind = null, onHistoryKind, openHistory, historyRef, doneOpen = 0,
  visit = null, waitingOpen = false, onOpenWaiting, onCloseWaiting, progressOpen = false, onOpenProgress, onCloseProgress, openCards,
  weeks = null, onWeek, onEarlierWeeks, week = null, page, onCloseLit = null,
}: {
  /** The head's New chat (./new-chat-button.tsx), at the end of its line. */
  newChat?: ReactNode;
  /** The head's search field (./index.tsx), first on its tools line. */
  search?: ReactNode;
  /**
   * Empty the search box (phone review, 23 Nov 2026, #3): what the chip on
   * Done's strip does, so a search that is narrowing it can be seen and
   * ended there, with the box itself a long scroll above.
   */
  onQueryClear?: () => void;
  /**
   * #6398: what the page's search box says. The bands keep only the threads
   * whose title, number or project name contains it, upper and lower case
   * alike; a band with no match is not drawn. '' filters nothing.
   */
  query?: string;
  /**
   * 13 Nov 2026: the messages in the person's threads with the bot that
   * match what the box says (./search.ts useBotSearch), listed under the
   * bands; null while the first answer is on its way.
   */
  found?: Found | null;
  /** Search the messages again: the Try again of the note that says they could not be. */
  onFoundRetry?: () => void;
  /**
   * What the column shows (./column.ts columnKey): `private:<root>` or
   * `page:<route>`. The row that opens it is lit.
   */
  lit?: string | null;
  /** The lists have been read: until then Needs you says nothing, not "nothing needs you". */
  ready: boolean;
  /** A list could not be read and none was kept: Needs you says so (index.tsx ListsFailure). */
  failed?: 'unreachable' | 'failed' | null;
  /** Read the lists again: the note's Try again. */
  onRetry?: () => void;
  rows: WorkRow[];
  owed: number;
  progress: AiThread[];
  waiting: AiThread[];
  live: AiThread[];
  openRow: (row: WorkRow) => void;
  openThread: (t: AiThread) => void;
  /** #6159: a private thread's row was marked done from its ⋯: it leaves the lists at once. */
  onDone?: (rootId: number) => void;
  /** Mobile 04: Dismiss on a thread somebody named you in: it leaves Needs you at once. */
  onDismiss?: (row: WorkRow) => void;
  /**
   * The projects the filter narrows every band to (none: All). The page
   * keeps them in its address (./filter-address.ts), so a link can open the
   * tab narrowed to a project: a project's Workshop and Hub do.
   */
  picked?: readonly string[];
  onPick?: (slugs: string[]) => void;
  /** A project the lists do not name (one picked by a link), for the filter's name. */
  appFor?: (slug: string) => AiApp | null;
  /** History's rows (./history.ts useHistory), which Done runs on into; none, this week's alone. */
  history?: HistoryState | null;
  historyKind?: HistoryKind | null;
  onHistoryKind?: (kind: HistoryKind | null) => void;
  openHistory?: (row: HistoryRow) => void;
  /** Done's card, which #homeroom-bot/history scrolls to. */
  historyRef?: React.Ref<HTMLDivElement>;
  /** Bumped by #homeroom-bot/history: Done opens past its first rows, its kind chips shown. */
  doneOpen?: number;
  /**
   * Mobile polish 05 (24 Nov 2026): your last visit (./use-visit.ts), which
   * each band marks what is new since: a dot on each new row, the new rows
   * first with a line under them, and a count in its heading. Null on a
   * first visit, and until it is read: no marks.
   */
  visit?: LastVisit | null;
  /**
   * 24 Nov 2026 (#7103): Waiting on you, drawn in place of the three bands.
   * The head, its search and its project filter stay above it.
   */
  waitingOpen?: boolean;
  /** The head's Needs you count pressed: open Waiting on you. */
  onOpenWaiting?: () => void;
  /** Waiting on you's All threads: back to the head and the three bands. */
  onCloseWaiting?: () => void;
  /**
   * 25 Nov 2026 (#7157): In progress, drawn in place of the three bands from
   * the head's other count, as Waiting on you is. Only one of the two is open.
   */
  progressOpen?: boolean;
  /** The head's In progress count pressed: open In progress. */
  onOpenProgress?: () => void;
  /** In progress's All threads: back to the head and the three bands. */
  onCloseProgress?: () => void;
  /** 1 Dec 2026: cards asked open over what this browser kept (AiCards). */
  openCards?: Partial<Record<CardKey, boolean>>;
  /**
   * 1 Dec 2026 (one task list): Done's earlier weeks (./history.ts
   * useHistoryWeeks), each a row of Done that opens its page (onWeek), and
   * All earlier weeks the list of them (onEarlierWeeks). Null: not read yet.
   */
  weeks?: readonly SinceWeek[] | null;
  onWeek?: (week: SinceWeek) => void;
  onEarlierWeeks?: () => void;
  /** The rows of the week whose page is open (./history.ts useHistoryWeek), for `page`. */
  week?: readonly HistoryRow[] | null;
  /**
   * A page in place of the cards, under the same head: a week's, or every
   * earlier week (./week-page.tsx, drawn by the caller with the lines the
   * page's rows are made from).
   */
  page?: ((lines: AiLines) => ReactNode) | null;
  /**
   * 17 Dec 2026: close what the column shows (`lit`), as the × in its own
   * header does: the tray's close chip, on the open thread's row under the
   * shut bar (../dev-board/list/task-cards.tsx, THE CLOSE CHIP).
   */
  onCloseLit?: (() => void) | null;
}): ReactNode {
  const t = useMessages('messages');
  // 1 Dec 2026 (one task list): picture rows, as the Workshop's list draws them.
  const lines = useAiLines({ query, lit, ready, rows, owed, progress, waiting, live, openRow, openThread, onDone, onDismiss, picked: pickedIn, onPick, appFor, history, openHistory, historyKind, found, visit, pictures: true, week });
  const { ranked, picked, setOnly, toggle } = lines;
  // The project picker, open under its button.
  const [more, setMore] = useState<DOMRect | null>(null);
  const phone = usePhone();

  // The picker at rest says what it shows: All projects, the one picked, or how many.
  const onlyPicked = picked.length === 1 ? ranked.find((p) => p.app.slug === picked[0])?.app || null : null;
  const filterWords = !picked.length
    ? t('messages:ai.filter.allProjects')
    : onlyPicked ? onlyPicked.name || onlyPicked.slug : t('messages:ai.filter.someProjects', { count: picked.length });
  const face: PickerFace = {
    words: filterWords,
    only: onlyPicked,
    picked,
    disabled: !ranked.length,
    open: !!more,
    onPress: (rect) => setMore(more ? null : rect),
  };
  // 1 Dec 2026 (one task list): what Filters picks narrows every card.
  const pickKind = (kind: HistoryKind | null) => { onHistoryKind?.(kind); };
  const [assignee, setAssignee] = useState<Assignee | null>(null);
  return (
    <>
      {/* The page is named once on screen, under the picker (and by the bar
          above on a phone): the heading stays for a screen reader, by role
          (request #7166). */}
      <div role="heading" aria-level={1} className="sr-only">{t('messages:ai.hero.name')}</div>
      {/* ONE WORKSHOP SHELL (10 Dec 2026): the head is the Workshop's pane
          (../dev-board/list/list-pane.tsx). Its title line is the project
          picker where the Workshop names its project; under it New chat
          across the pane, the search, and Filters (with this project's
          Settings where one is picked), in the Workshop's order.
          Under 768px the title line is not drawn and the picker is a pill
          on the controls' line, as the Workshop's switch is. */}
      <ListPane
        data-ai-sheet="head"
        hero={<AllProjectsHero face={face} />}
        bar={(
          <>
            <AllProjectsSwitch face={face} />
            {newChat}
            <div className="dev-ws-tools" data-ai-tools="">
              {search}
              <FiltersButton kind={historyKind} onKind={pickKind} who={assignee} onWho={setAssignee} />
            </div>
            {/* 1 Dec 2026: with one project picked, the way to its
                settings (../dev-board/settings-pencil.tsx). 15 Dec 2026: this is
                now the pencil's only home (request 7809). */}
            {onlyPicked ? <SettingsPencil slug={onlyPicked.slug} name={onlyPicked.name || onlyPicked.slug} /> : null}
          </>
        )}
      >
        <div className="dev-ws-board" data-ws-stage="">
          {/* The list itself, as the Workshop's is drawn (#dev-board-list's
              rules, app.css): its id is its own, the Workshop's being
              mounted too while its page is hidden. */}
          <div id="ai-board-list" className="board-list" data-board-list="all" data-board-list-look="cards">
            <div className="ai-lists flex min-w-0 flex-col gap-3" data-ai-lists="" data-ai-look="cards">
              {page ? page(lines) : (
                <AiCards
                  lines={lines}
                  ready={ready}
                  failed={failed}
                  onRetry={onRetry}
                  query={query}
                  onQueryClear={onQueryClear}
                  onFoundRetry={onFoundRetry}
                  history={history}
                  historyKind={historyKind}
                  onHistoryKind={pickKind}
                  historyRef={historyRef}
                  doneOpen={doneOpen}
                  waitingOpen={waitingOpen}
                  onCloseWaiting={onCloseWaiting}
                  progressOpen={progressOpen}
                  onCloseProgress={onCloseProgress}
                  openCards={openCards}
                  assignee={assignee}
                  onAssignee={setAssignee}
                  weeks={weeks}
                  onWeek={onWeek}
                  onEarlierWeeks={onEarlierWeeks}
                  onCloseLit={lit ? onCloseLit : null}
                  flush
                />
              )}
            </div>
          </div>
        </div>
      </ListPane>
      {more ? (
        <ProjectPicker
          sheet={phone}
          anchor={more}
          ranked={ranked}
          picked={picked}
          onToggle={toggle}
          onClear={() => setOnly([])}
          onClose={() => setMore(null)}
        />
      ) : null}
    </>
  );
}

// ── The bands ────────────────────────────────────────────────────────────

/**
 * THE BANDS (30 Nov 2026): everything under the head card as one part, so a
 * project's All items with Yours on
 * (../dev-board/list/board-list.tsx) draws the very same Needs you, In
 * progress and Done as this tab does: the same rows and ⋯, the same Show
 * more, Done's run into History with its kind chips, the same notes for a
 * search, an empty band and a read that failed. Waiting on you or In
 * progress takes their place when the head opens one (only this tab's head
 * does).
 *
 * The cards come back as siblings, for the caller's `.ai-lists` column:
 * app.css draws them under `:is(#ai-screen, #dev-board-list) .ai-lists`, so
 * the two pages share the look as well as the markup. `flush` drops the
 * plane's 16px side margin, for a page whose column has its own.
 */
export interface AiBandsProps {
  /** The rows and what is said around them (./lines.ts useAiLines), already read by the caller. */
  lines: AiLines;
  /** The lists have been read: until then Needs you says nothing, not "nothing needs you". */
  ready: boolean;
  /** A list could not be read and none was kept: Needs you says so. */
  failed?: 'unreachable' | 'failed' | null;
  /** Read the lists again: the note's Try again. */
  onRetry?: () => void;
  /** What the search box says, for Done's strip while it narrows it. */
  query?: string;
  /** Empty the search box: Done's strip's chip. */
  onQueryClear?: () => void;
  /** Search the messages again (this tab's search only). */
  onFoundRetry?: () => void;
  /** History's rows, which Done runs on into; none, this week's alone. */
  history?: HistoryState | null;
  historyKind?: HistoryKind | null;
  onHistoryKind?: (kind: HistoryKind | null) => void;
  /** Done's card, which #homeroom-bot/history scrolls to. */
  historyRef?: React.Ref<HTMLDivElement>;
  /** Bumped by #homeroom-bot/history: Done opens past its first rows, its kind chips shown. */
  doneOpen?: number;
  waitingOpen?: boolean;
  onCloseWaiting?: () => void;
  progressOpen?: boolean;
  onCloseProgress?: () => void;
  /** The cards flush with the column, with no 16px side margin of their own. */
  flush?: boolean;
  /**
   * AiCards (1 Dec 2026): cards a caller asks to be open whatever this
   * browser kept, over what it kept. A render that runs no effects (the
   * page's tests) opens a card this way, as `?cards=` does in a browser.
   */
  openCards?: Partial<Record<CardKey, boolean>>;
  /** 1 Dec 2026 (one task list, rule 10): who the rows are assigned to, picked under the head's Filters (AiCards). */
  assignee?: Assignee | null;
  onAssignee?: (who: Assignee | null) => void;
  /** 1 Dec 2026 (one task list): Done's earlier weeks, each opening its page (AiCards). */
  weeks?: readonly SinceWeek[] | null;
  onWeek?: (week: SinceWeek) => void;
  onEarlierWeeks?: () => void;
  /** 17 Dec 2026: what closes the thread open beside the list: the tray's close chip (AiCards, ../dev-board/list/task-cards.tsx). */
  onCloseLit?: (() => void) | null;
}

export function AiBands({
  lines, ready, failed = null, onRetry, query = '', onQueryClear, onFoundRetry, history = null, historyKind = null, onHistoryKind,
  historyRef, doneOpen = 0, waitingOpen = false, onCloseWaiting, progressOpen = false, onCloseProgress, flush = false,
}: AiBandsProps): ReactNode {
  const t = useMessages('messages');
  const tp = useMessages('project');
  const {
    searching, needLines: listedNeeds, progressLines: listedProgress, doneLines, liveBehind, onlyApp, nothingHere,
    noMatches, noneWords, foundLines, foundMore, foundFailed, progressCount, weekCount,
    needNew, progressNew, doneNew, newSince,
  } = lines;
  // 4 Dec 2026: a private thread whose head is under way (./model.ts
  // privateTask) is In progress's here too, tagged as the cards tag it.
  const asksYou = (line: Line) => !line.task || cardOf(line.task) === 'needs';
  const needLines = listedNeeds.filter(asksYou);
  const progressLines = [
    ...listedProgress,
    ...listedNeeds.filter((line) => !asksYou(line)).map((line) => withTag(line, (w) => tp(w.id, w.values))),
  ];
  const plane = flush ? PLANE_FLUSH : PLANE;
  // Needs you, newest first, its order held while it is being used (#6245).
  // 11 Dec 2026: a new mark is a dot and reorders nothing (Mobile polish 05
  // put what is new first; ../dev-board/list/task-model.ts orderOf).
  const needs = useHeld(newestFirst(needLines));

  const { doneDrawn, doneLoading, doneCan, showDoneMore, doneMore } = useDonePaging({ history, doneLines, searching, doneOpen });
  const kindsShown = doneMore || !!historyKind;

  const progressSpoken = progressLines.length
    ? t('messages:ai.band.progressCount', { count: progressLines.length })
    : t('messages:ai.band.progress');

  // #7103: WAITING ON YOU replaces the three cards below the head: one
  // list of everything that needs the person, nothing else.
  if (waitingOpen) {
    return (
      <WaitingCard
        lines={needs.held}
        count={needLines.length}
        ready={ready}
        failed={failed}
        onRetry={onRetry}
        onClose={onCloseWaiting}
        searching={searching}
        noneWords={noneWords}
        flush={flush}
      />
    );
  }
  // #7157: IN PROGRESS replaces the three cards, as Waiting on you does.
  if (progressOpen) {
    return (
      <ProgressCard
        lines={progressLines}
        ready={ready}
        failed={failed}
        onRetry={onRetry}
        onClose={onCloseProgress}
        searching={searching}
        noneWords={noneWords}
        flush={flush}
      />
    );
  }
  return (
    <>
      {/* #6398: one short note says when nothing on the page matched: no
          thread, and (13 Nov 2026) no message either. */}
      {noMatches ? (
        <div className={`${plane} px-4 py-3`} data-ai-search-empty="">
          <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{noneWords}</p>
        </div>
      ) : null}

      {/* NEEDS YOU. Its strip is the accent's tint, the one band that is
          your job. While searching it is drawn only with a match, so its
          empty line is never the search's answer. */}
      {!searching || !ready || needLines.length || failed ? (
        <Band
          sheet="open"
          list="work"
          flush={flush}
          sectionRef={needs.ref}
          sectionProps={needs.handlers}
          head={(
            <BandHead
              owe
              icon={<UserIcon />}
              name={t('messages:ai.work.title')}
              count={needLines.length || null}
              aside={ready && !failed && !needLines.length ? t('messages:ai.band.allDone') : null}
              spoken={needLines.length
                ? t('messages:ai.work.titleCount', { count: needLines.length })
                : ready && !failed ? t('messages:ai.band.allDoneSpoken') : t('messages:ai.work.title')}
              news={needNew}
            />
          )}
        >
          {failed ? <ListsFailed failed={failed} onRetry={() => onRetry?.()} /> : null}
          {needLines.length ? (
            // Rows that arrived are drawn, under the note when the other
            // list could not be read.
            <BandRows lines={needs.held} first={searching ? Infinity : BAND_FIRST.needs} since={newSince} />
          ) : !ready ? (
            // L06 (overnight audit, 2 Nov 2026): until the lists are read
            // the band shows its rows' shape: two bars and no more, as the
            // screen is in the prerendered document. A read that failed
            // says so in its note instead: no rows are coming.
            failed ? null : <LoadingLines label={t('messages:ai.work.loading')} data-ai-loading="" />
          ) : nothingHere && !doneLines.length && onlyApp ? (
            <p className="m-0 px-3 py-3 text-sm text-zinc-500 dark:text-zinc-400" data-ai-empty="project">
              {t('messages:ai.filter.emptyProject', { project: onlyApp.name || onlyApp.slug })}
            </p>
          ) : failed ? null : (
            // NOTHING NEEDS YOU: you are finished; the platform is doing
            // the rest, and says how much of it.
            <NothingNeedsYou progressCount={progressCount} />
          )}
        </Band>
      ) : null}

      {/* IN PROGRESS: everything being built, checked or waiting on somebody
          else, the threads nobody is moving among them (Not moving). It and
          Done follow Needs you once the lists are read (or rows of theirs
          arrived): the prerender is the head and Needs you's two bars, as
          it was with the cards they replace (tests/mount-on-reveal.test.js
          bounds the document). */}
      {(ready || progressLines.length) && (!searching || progressLines.length) ? (
        <Band
          sheet="busy"
          list="busy"
          flush={flush}
          head={(
            <BandHead
              icon={<ClockIcon />}
              name={t('messages:ai.band.progress')}
              count={progressLines.length || null}
              spoken={progressSpoken}
              news={progressNew}
            />
          )}
        >
          {ready && !progressLines.length ? (
            <BandNote data-ai-empty="">{t('messages:ai.band.progressEmpty')}</BandNote>
          ) : (
            <BandRows lines={progressLines} first={searching ? Infinity : BAND_FIRST.busy} since={newSince} lift="moved" />
          )}
        </Band>
      ) : null}

      {/* DONE: the whole past, newest first. */}
      {(ready || doneLines.length) && (!searching || doneLines.length) ? (
        <Band
          sheet="live"
          list="live"
          flush={flush}
          sheetRef={historyRef}
          className="scroll-mt-4"
          head={(
            <BandHead
              icon={<CheckIcon strokeWidth="2.25" />}
              name={t('messages:ai.band.done')}
              aside={weekCount ? t('messages:ai.band.thisWeek', { count: weekCount }) : null}
              spoken={weekCount ? t('messages:ai.band.doneCount', { count: weekCount }) : t('messages:ai.band.done')}
              news={doneNew}
              extra={searching && onQueryClear ? (
                // #3 (phone review, 23 Nov 2026): Done is searched like every
                // band, and the search box is far above it. So while a search
                // narrows it, its strip says so, with the way to end it: the
                // chip idiom's selection, but a press clears it.
                <Chip
                  size="bar"
                  selected
                  aria-pressed={undefined}
                  className="-my-1 ms-auto h-8 min-w-0 max-w-[60%] gap-1.5 ps-2.5 pe-2 text-[13px] [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
                  aria-label={t('messages:ai.history.searching.clear', { query: query.trim() })}
                  title={t('messages:ai.history.searching.clear', { query: query.trim() })}
                  onClick={onQueryClear}
                  data-ai-history-search=""
                >
                  <SearchIcon aria-hidden="true" />
                  <span className="min-w-0 truncate">{t('messages:ai.history.searching.chip', { query: query.trim() })}</span>
                  <XIcon aria-hidden="true" strokeWidth="2.25" />
                </Chip>
              ) : null}
            />
          )}
          // History's kind chips, once Show more has been pressed (or an
          // address picked a kind): a kind narrows the whole of Done.
          top={kindsShown ? (
            <KindRail role="group" aria-label={t('messages:ai.history.kind.label')} className="gap-1.5 px-1.5 pt-2 pb-1" data-ai-history-kinds="">
              <Chip size="bar" className={`h-8 px-3 text-[13px] whitespace-nowrap ${CHIP_EDGE}`} selected={!historyKind} onClick={() => onHistoryKind?.(null)} data-ai-history-kind="all">
                {t('messages:ai.history.kind.all')}
              </Chip>
              {HISTORY_KINDS.map((kind) => (
                <Chip key={kind} size="bar" className={`h-8 px-3 text-[13px] whitespace-nowrap ${CHIP_EDGE}`} selected={historyKind === kind} onClick={() => onHistoryKind?.(kind)} data-ai-history-kind={kind}>
                  {kind === 'change' ? t('messages:ai.history.kind.change')
                    : kind === 'request' ? t('messages:ai.history.kind.request')
                      : kind === 'vote' ? t('messages:ai.history.kind.vote')
                        : t('messages:ai.history.kind.solo')}
                </Chip>
              ))}
            </KindRail>
          ) : null}
        >
          <DoneBody
            lines={doneDrawn}
            ready={ready}
            empty={!doneLines.length}
            history={history}
            loading={doneLoading}
            can={doneCan}
            onMore={showDoneMore}
            liveBehind={liveBehind}
            since={newSince}
            kind={historyKind}
          />
        </Band>
      ) : null}

      <FoundCards lines={lines} flush={flush} onFoundRetry={onFoundRetry} />
    </>
  );
}

// ── Done's rows, shared by the bands and the cards ───────────────────────

/**
 * DONE'S PAGING (1 Dec 2026, taken out of AiBands so the cards page Done the
 * same way): five rows at rest, twenty more a press, reading History's next
 * page when what is read runs out. A door that asks for History opens it
 * past its first rows.
 */
export function useDonePaging({ history, doneLines, searching, doneOpen = 0 }: {
  history: HistoryState | null;
  doneLines: Line[];
  searching: boolean;
  doneOpen?: number;
}) {
  // DONE'S PAGING. How many of its rows are drawn: five at rest, twenty more
  // a press. A door that asks for History opens it past its first rows.
  const [doneShown, setDoneShown] = useState<number>(() => (doneOpen ? BAND_FIRST.done + DONE_STEP : BAND_FIRST.done));
  useEffect(() => { if (doneOpen) setDoneShown((n) => Math.max(n, BAND_FIRST.done + DONE_STEP)); }, [doneOpen]);
  const doneMore = doneShown > BAND_FIRST.done;
  // Show more reads History's next page when what is read runs out, and
  // keeps reading until the press's twenty are there or nothing is older. A
  // search lists what has loaded, as History did; its Show more reads on.
  const wantMore = !!history && history.ready && !history.loading && !history.failed && !!history.next && !searching
    && doneMore && doneLines.length < doneShown;
  const readMore = history?.more;
  useEffect(() => { if (wantMore && readMore) readMore(); }, [wantMore, readMore]);
  const done = searching
    ? { items: doneLines, shown: doneLines.length, hidden: 0 }
    : groupRows(doneLines, doneShown, false, false);
  const doneDrawn = done.items.slice(0, done.shown);
  const doneLoading = !!history && (!history.ready || history.loading) && !history.failed
    && (searching ? false : doneDrawn.length < doneShown);
  // More to show: rows already read past what is drawn, or an older page.
  const historyCan = !!history && history.ready && !history.loading && !!history.next;
  const doneCan = searching ? historyCan : (done.hidden > 0 || historyCan);
  const showDoneMore = useCallback(() => {
    if (searching) { history?.more(); return; }
    setDoneShown((n) => n + DONE_STEP);
  }, [searching, history]);
  return { doneDrawn, doneLoading, doneCan, showDoneMore, doneMore };
}

/**
 * Done's rows and what is said under them (1 Dec 2026, taken out of
 * AiBands): its rows with the new-since line, two bars while a page loads,
 * a read that failed, the empty line, the one Reload for rows this tab is
 * older than, and Show more into History.
 */
export function DoneBody({ lines, ready, empty, history, loading, can, onMore, liveBehind, since, kind = null }: {
  lines: Line[];
  ready: boolean;
  /** Done has no rows at all. */
  empty: boolean;
  /** #7784: the kind Done is narrowed to, for its empty line's words. */
  kind?: HistoryKind | null;
  history: HistoryState | null;
  loading: boolean;
  can: boolean;
  onMore: () => void;
  liveBehind: boolean;
  since: string;
}): ReactNode {
  const t = useMessages('messages');
  return (
    <>
      {/* Mobile polish 05: its line only where the rows drawn hold
          both new and seen ones; past Show more the count says how
          many more are new. */}
      <RowsWithLine lines={lines} before={lineBefore(lines)} since={since} />
      {/* While a page loads, two bars sit where its rows will be; if
          it fails, one line with Try again. Neither moves the rows
          above. */}
      {loading ? <LoadingLines label={t('messages:ai.history.loading')} data-ai-history-loading="" /> : null}
      {history && history.ready && history.failed ? (
        <div className="px-3 py-3" role="status" data-ai-history-failed="">
          <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{t('messages:ai.history.failed')}</p>
          <button
            type="button"
            className={`mt-1 inline-flex min-h-[44px] md:min-h-0 items-center rounded-md py-1 text-[13px] font-semibold text-violet-700 hover:text-violet-800 dark:text-violet-300 dark:hover:text-violet-200 ${FOCUS}`}
            onClick={history.rows.length ? history.more : history.retry}
          >
            {t('core:common.tryAgain')}
          </button>
        </div>
      ) : null}
      {ready && empty && (!history || (history.ready && !history.failed && !history.next)) ? (
        <p className="m-0 px-3 py-3 text-[13px] text-zinc-500 dark:text-zinc-400" data-ai-history-empty="">{kind === 'vote' ? t('messages:ai.history.emptyVotes') : t('messages:ai.history.empty')}</p>
      ) : null}
      {/* #6233: one Reload under Done's rows, for every row this tab
          is older than. */}
      {liveBehind ? (
        <div className="mx-3 mt-1 flex items-center gap-2 border-t border-zinc-900/[0.07] pt-2 pb-1 dark:border-white/[0.08]" data-ai-older-tab="">
          <span className="min-w-0 flex-1 text-[13px] text-zinc-500 dark:text-zinc-400">{t('messages:ai.live.olderTab')}</span>
          <button
            type="button"
            className={`shrink-0 rounded-md text-[13px] font-semibold text-violet-700 hover:underline dark:text-violet-300 ${FOCUS}`}
            onClick={() => reloadTab()}
            data-ai-older-tab-reload=""
          >
            {t('messages:ai.short.reload')}
          </button>
        </div>
      ) : null}
      {/* Show more: twenty more, into older work. No count: the
          archive's size is not known. Gone once nothing is older. */}
      {can ? (
        <button type="button" className={MORE} onClick={onMore} data-ai-history-more="">
          {t('messages:ai.band.showMore')}
          <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
}

/** The messages a search found (13 Nov 2026), under the lists: their card, and the note when they could not be searched. */
export function FoundCards({ lines, flush = false, onFoundRetry, project = false }: {
  lines: Pick<AiLines, 'foundLines' | 'foundMore' | 'foundFailed'>;
  flush?: boolean;
  onFoundRetry?: () => void;
  /** 1 Dec 2026 (one task list): the messages are a project's own (the Workshop's List), and are named so. */
  project?: boolean;
}): ReactNode {
  const t = useMessages('messages');
  const tp = useMessages('project');
  const { foundLines, foundMore, foundFailed } = lines;
  const plane = flush ? PLANE_FLUSH : PLANE;
  return (
    <>
      {/* 13 Nov 2026: the messages that match, under the bands: a card of
          its own, its rows links to each message. Drawn only while a search
          is on and has found some (nothing in the prerender). */}
      {foundLines.length ? (
        <Band
          sheet="found"
          list="found"
          flush={flush}
          head={(
            <BandHead
              icon={<ChatIcon />}
              name={project ? tp('project:boardList.search.title') : t('messages:ai.search.messagesTitle')}
              count={foundLines.length}
              spoken={project ? tp('project:boardList.search.count', { count: foundLines.length }) : t('messages:ai.search.messages', { count: foundLines.length })}
            />
          )}
        >
          {foundLines.map((line) => <FoundRow key={line.key} line={line} />)}
          {foundMore ? (
            <p className="m-0 px-3 py-2 text-[13px] text-zinc-500 dark:text-zinc-400" data-ai-found-more="">{t('messages:ai.search.more')}</p>
          ) : null}
        </Band>
      ) : null}
      {/* The messages could not be searched: said plainly, with a way to ask
          again, as a list that could not be read says it (ListsFailed). */}
      {foundFailed ? (
        <div className={`${plane} px-4 py-3`} data-ai-search-failed="" role="status">
          <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{project ? tp('project:boardList.search.failed') : t('messages:ai.search.failed')}</p>
          <button
            type="button"
            className={`mt-1 inline-flex min-h-[44px] md:min-h-0 items-center rounded-md py-1 text-[13px] font-semibold text-violet-700 hover:text-violet-800 dark:text-violet-300 dark:hover:text-violet-200 ${FOCUS}`}
            onClick={() => onFoundRetry?.()}
            data-ai-search-retry=""
          >
            {t('core:common.tryAgain')}
          </button>
        </div>
      ) : null}
    </>
  );
}

// ── The cards ────────────────────────────────────────────────────────────

/** Who a row is assigned to, as the head's Filters narrows every card to it (./filters-menu.tsx). */
export type Assignee = 'you' | 'bot';

/**
 * Pure (1 Dec 2026, one task list, rule 10): whether a row passes the head's
 * Filters, a kind and who it is assigned to, on every card alike. A row's
 * kind is History's (`past`); its assignee who is making it (`by`). A row
 * that says neither does not pass a filter that asks for one.
 */
export function passesFilters(line: Pick<Line, 'past' | 'by'>, kind: HistoryKind | null, who: Assignee | null): boolean {
  if (kind && line.past !== kind) return false;
  if (who && line.by !== who) return false;
  return true;
}

/**
 * ONE TASK LIST (1 Dec 2026): this tab, for everyone, is the list the new
 * Workshop draws (../dev-board/list/board-list.tsx), scoped to all of your
 * threads, and both are drawn by one component with one set of rules
 * (../dev-board/list/task-cards.tsx TaskCards, ./task-model.ts): which card
 * a row is in, its card's facts, its tag and the order are decided there,
 * off the facts each row carries (`Line.task`: ./model.ts threadTask for a
 * thread, the feed's own ask for a row of Needs you). This is the tab's
 * adapter: its rows, its Done and its notes.
 *
 *   ⌄ NEEDS YOU 4
 *     [pic] Homeroom  Rework challenges      Review plan
 *           #6277     @jo · Sunday
 *   › WAITING ON SOMEONE 3
 *   › IN PROGRESS 2
 *   › DONE 5  2 today
 *
 * NEEDS YOU starts open, the others shut; what the viewer opens and shuts
 * is kept in this browser under the tab's own key (botTabCards,
 * `aiTabCardsOpen`), and `?cards=` opens cards for one visit, as on the
 * Workshop. DONE is this week, then Show more runs on into
 * History, as the bands' Done did; with nothing live this week it says
 * "None this week · N before". The head's Filters (./filters-menu.tsx), a
 * kind and who it is assigned to, narrow every card (passesFilters); a kind
 * picked is said on Done's open card too, with a way to clear it.
 *
 * Rows are picture rows (./lines.ts `pictures`): the change's after still,
 * the request's screenshot, else what the row is (its glyph; a private
 * thread its lock), with the project's name over the number ("Only you" for
 * a private thread) and who made it and when under the title. Under 520px of
 * list the row is this tab's narrow row, a small picture in the tile's place
 * (app.css). The cards keep the bands' sheet names (open, others, busy,
 * live), which the page's checks find them by. While a search or a filter
 * narrows the list, every card with a match is open (`held`). Waiting on you
 * and In progress (#homeroom-bot/waiting, /progress) still draw their own
 * card (AiBands).
 */
export function AiCards(props: AiBandsProps): ReactNode {
  const {
    lines, ready, failed = null, onRetry, query = '', onQueryClear, onFoundRetry, history = null, historyKind = null,
    onHistoryKind, historyRef, doneOpen = 0, waitingOpen = false, progressOpen = false, flush = false, openCards,
    assignee = null, onAssignee, weeks = null, onWeek, onEarlierWeeks, onCloseLit = null,
  } = props;
  const t = useMessages('messages');
  const tp = useMessages('project');
  const {
    searching, needLines, progressLines, doneLines, liveBehind, onlyApp, nothingHere,
    noMatches, noneWords, weekCount, newSince,
  } = lines;
  const plane = flush ? PLANE_FLUSH : PLANE;
  const kept = botTabCards.useOpenCards();
  const opened = openCards ? { ...kept, ...openCards } : kept;
  // #homeroom-bot/history opens Done, past its first rows: drawn open from
  // the first render, and kept open (botTabCards) until it is shut.
  const [doneAsked, setDoneAsked] = useState(doneOpen);
  useEffect(() => {
    if (!doneOpen) return;
    setDoneAsked(doneOpen);
    botTabCards.openCard('done');
  }, [doneOpen]);
  // Done narrowed by who it is assigned to as well (its kind is narrowed already, ./lines.ts).
  const doneShown = assignee ? doneLines.filter((line) => passesFilters(line, null, assignee)) : doneLines;
  const paging = useDonePaging({ history, doneLines: doneShown, searching, doneOpen });

  if (waitingOpen || progressOpen) return <AiBands {...props} />;

  // Counts once the lists are read (or a read failed and what arrived is drawn).
  const settled = ready || !!failed;
  const narrowed = searching || !!historyKind || !!assignee;
  // Every open row, Needs you's and every thread under way or waiting, for
  // the one set of rules to place, narrowed by the head's Filters.
  const rows = [...needLines, ...progressLines].filter((line) => passesFilters(line, historyKind, assignee));
  // An empty card's words: the List's own (../dev-board/list/task-model.ts noneWordsOf).
  const none = (key: 'needs' | 'progress') => tp(noneWordsOf(key, { narrowed }));

  // DONE: what went live this week and today, from the rows read.
  const nowMs = Date.now();
  const doneItems = doneShown.map((line) => ({ line, at: Date.parse(String(line.at || '')) || 0 }));
  const weekStart = weekStartUtc(nowMs);
  const today = doneItems.filter((item) => item.line.end?.kind === 'tick' && item.at >= dayStartUtc(nowMs)).length;
  const week = assignee ? doneItems.filter((item) => item.line.end?.kind === 'tick' && item.at >= weekStart).length : weekCount;
  const before = doneItems.filter((item) => item.at < weekStart).length;
  const doneWordsNow = doneWords({ week: narrowed && !week ? null : week, before: narrowed && !week ? doneShown.length : before, more: !!history?.next });
  // #7784: an empty Done narrowed to Votes says so, rather than the History
  // card's general empty line. A search keeps its own words.
  const doneLine = searching
    ? (doneShown.length ? tp('project:boardList.card.done.live', { count: doneShown.length }) : tp('project:boardList.card.filtered'))
    : doneWordsNow.id === 'messages:ai.history.empty' && historyKind === 'vote'
      ? t('messages:ai.history.emptyVotes')
      : tp(doneWordsNow.id, doneWordsNow.values);
  // Something to open beyond its rows: History still being read, more of it, or a read that failed (its Try again).
  const doneMoreThere = !!history && (!history.ready || !!history.next || history.failed);
  // 1 Dec 2026 (one task list, Proposal 2): DONE IS THE WORKSHOP'S DONE
  // (../dev-board/list/done-weeks.tsx): what went live this week, one Show
  // more, then every week before it as one row, each opening that week's
  // page across every project (./week-page.tsx), and All earlier weeks the
  // list of them. While a search or a filter narrows the list, or an address
  // asks for History (#homeroom-bot/history), Done is History's run as it
  // was: every match, newest first, reading on as you go.
  const byWeek = !narrowed && !doneAsked && !!weeks;
  const pastWeeks = byWeek ? weeks! : [];

  return (
    <TaskCards
      rows={rows}
      ready={{ needs: settled, others: settled, progress: settled }}
      reading={() => t('messages:ai.work.loading')}
      names={{
        needs: t('messages:ai.work.title'),
        others: tp('project:boardList.group.others'),
        progress: t('messages:ai.band.progress'),
        done: t('messages:ai.band.done'),
      }}
      sheets={{ needs: 'open', others: 'others', progress: 'busy', done: 'live' }}
      lists={{ needs: 'work', others: 'others', progress: 'busy', done: 'live' }}
      opened={opened}
      onToggle={(key, next) => botTabCards.setCardOpen(key, next)}
      narrowed={narrowed}
      // The rows drawn while Needs you is read: this list's, and each choice of projects its own.
      waits={{ list: [ALL_THREADS, ...lines.picked].join(' '), prerendered: true }}
      none={none}
      since={newSince}
      failed={failed}
      onRetry={onRetry}
      plane={plane}
      closeLit={onCloseLit}
      // #6398: nothing on the page matched the search: one short note in place of the cards.
      noMatches={noMatches ? <SearchEmpty plane={plane} text={noneWords} /> : null}
      top={ready && nothingHere && !doneLines.length && onlyApp ? (
        <div className={`${plane} px-4 py-3`} data-ai-empty="project">
          <p className="m-0 text-sm text-zinc-500 dark:text-zinc-400">{t('messages:ai.filter.emptyProject', { project: onlyApp.name || onlyApp.slug })}</p>
        </div>
      ) : null}
      found={<FoundCards lines={lines} flush={flush} onFoundRetry={onFoundRetry} />}
      done={{
        cardRef: historyRef,
        count: settled ? week : null,
        line: settled ? doneLine : t('messages:ai.history.loading'),
        badge: settled && today && !searching ? { text: tp('project:boardList.card.today', { count: today }), state: 'plain' } : null,
        open: opened.done || doneAsked > 0,
        lit: doneShown.find((line) => line.lit) || null,
        some: doneShown.length > 0 || doneMoreThere || pastWeeks.length > 0,
        onToggle: (next) => { setDoneAsked(0); botTabCards.setCardOpen('done', next); },
        children: (
          <>
            {/* What narrows Done, said where it is narrowed, each with a way to
                end it: a kind and who it is assigned to, picked under Filters,
                and a search. */}
            {historyKind || assignee || (searching && onQueryClear) ? (
              <div className="flex flex-wrap items-center gap-1.5 px-1.5 pb-1 pt-1" data-ai-done-narrowed="">
                {historyKind ? (
                  <Chip
                    size="bar"
                    selected
                    aria-pressed={undefined}
                    className="h-8 min-w-0 gap-1.5 ps-3 pe-2 text-[13px] [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
                    aria-label={t('messages:ai.filters.clearKind', { kind: t(KIND_WORDS[historyKind]) })}
                    onClick={() => onHistoryKind?.(null)}
                    data-ai-done-kind={historyKind}
                  >
                    <span className="min-w-0 truncate">{t(KIND_WORDS[historyKind])}</span>
                    <XIcon aria-hidden="true" strokeWidth="2.25" />
                  </Chip>
                ) : null}
                {assignee ? (
                  <Chip
                    size="bar"
                    selected
                    aria-pressed={undefined}
                    className="h-8 min-w-0 gap-1.5 ps-3 pe-2 text-[13px] [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
                    aria-label={t('messages:ai.filters.clearWho', { who: t(WHO_WORDS[assignee]) })}
                    onClick={() => onAssignee?.(null)}
                    data-ai-done-who={assignee}
                  >
                    <span className="min-w-0 truncate">{t(WHO_WORDS[assignee])}</span>
                    <XIcon aria-hidden="true" strokeWidth="2.25" />
                  </Chip>
                ) : null}
                {searching && onQueryClear ? (
                  <Chip
                    size="bar"
                    selected
                    aria-pressed={undefined}
                    className="h-8 min-w-0 max-w-[60%] gap-1.5 ps-2.5 pe-2 text-[13px] [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
                    aria-label={t('messages:ai.history.searching.clear', { query: query.trim() })}
                    title={t('messages:ai.history.searching.clear', { query: query.trim() })}
                    onClick={onQueryClear}
                    data-ai-history-search=""
                  >
                    <SearchIcon aria-hidden="true" />
                    <span className="min-w-0 truncate">{t('messages:ai.history.searching.chip', { query: query.trim() })}</span>
                    <XIcon aria-hidden="true" strokeWidth="2.25" />
                  </Chip>
                ) : null}
              </div>
            ) : null}
            {byWeek ? (
              <div data-ai-done-weeks="">
                <DoneWeeks
                  items={doneItems}
                  narrowed={false}
                  footer={null}
                  weeks={pastWeeks}
                  onWeek={onWeek}
                  onEarlier={onEarlierWeeks}
                  since={newSince}
                />
              </div>
            ) : (
              <DoneBody
                lines={paging.doneDrawn}
                ready={ready}
                empty={!doneShown.length}
                history={history}
                loading={paging.doneLoading}
                can={paging.doneCan}
                onMore={paging.showDoneMore}
                liveBehind={liveBehind}
                since={newSince}
                kind={historyKind}
              />
            )}
          </>
        ),
      }}
    />
  );
}
