/**
 * `#dev-kanban-filterbar` — the kanban board's filter strip — as the only
 * React writer below that host.
 *
 * Streamlined Concept: the strip is search + a `Filters (n)` chip that opens
 * the Filters dialog (features/dialogs/board-filters.tsx) + one dismissable
 * chip per active filter. The selects and the needs-vote toggle that used to
 * stand here live in that dialog now.
 *
 * ── One pill, every time ──────────────────────────────────────────────
 *
 * Every control here is the SAME Material filter chip: 32px tall, fully
 * rounded, hairline outline, compact label, in the two states it actually has
 * — unselected is an outlined transparent pill, selected is a filled tonal one
 * that KEEPS the outline so the row's rhythm does not shift by a pixel when
 * you toggle it. The `Filters (n)` chip wears the selected state while any
 * dialog-owned filter is set; an active-filter chip always wears it.
 *
 * The search field is the one control that is not a chip: it takes typing, so
 * it keeps a real field's affordance. It wears the chip's height and radius so
 * the row still reads as one strip.
 *
 * ── The search box is uncontrolled, on purpose ────────────────────────
 *
 * An ordinary board repaint must not disturb what someone is typing or where
 * their caret sits — that is why the bar's node used to be left untouched
 * while `#dev-kanban-board` was rewritten around it. `defaultValue` plus a
 * `key` the module bumps when the Search chip is dismissed preserves exactly
 * that: every repaint reconciles the same node, and only the dismissal
 * replaces it. See ./kanban-filters-store.ts.
 *
 * ── What stays in app-view.js ─────────────────────────────────────────
 *
 * The filters themselves (`_kanbanFilters`, persisted per app in
 * localStorage), the 150ms debounce on typing, which cards each filter
 * keeps, the chip-row data and the `Filters (n)` count, the dialog's open()
 * payload (vocabularies included), and the repaint every control triggers.
 */

import { useLayoutEffect, useRef, useState, type ComponentType } from 'react';

import { useRailFade } from '@/components/ui/chip';
import { AdjustmentsIcon, SearchIcon, UserCheckIcon, UserIcon, type IconProps } from '@/components/ui/icons';

import {
  kanbanFiltersStore,
  type KanbanFiltersState,
} from './kanban-filters-store';
import { useMessages } from '../../lib/i18n/react';
import { useStoreState } from '../../lib/use-store-state';
import { useNewWorkshop } from '../../lib/new-workshop';
import { useMediaMatch } from '../../lib/use-narrow';
import { BOT_SEARCH_SHORTCUT_KEYS, installBotSearchShortcut } from '../ai/search-shortcut';

function controller(): any {
  return (typeof window !== 'undefined' ? (window as any).AppView : null) || null;
}

/**
 * The chip's three class runs, as literals.
 *
 * Deliberately NOT imported from app-view.js — that file is a classic script
 * this bundle cannot import, and Tailwind's extractor is a regex over source
 * text, so a class name that only exists over there would compile to nothing
 * from here. That is also why the app-view.js copies were deleted rather than
 * left in place as the source of truth: two ends to keep identical, only one
 * of which Tailwind can see.
 */
const CHIP_BASE = 'h-8 rounded-full border border-transparent text-xs transition-colors shrink-0 '
  + 'inline-flex items-center gap-1';
const CHIP_IDLE = 'bg-white dark:bg-zinc-900 '
  + 'text-zinc-900 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800';
const CHIP_ON = 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900';

const chipCls = (active: boolean) => `${CHIP_BASE} px-3 ${active ? CHIP_ON : CHIP_IDLE}`;

/**
 * #4916: Filters and the two quick toggles are ICON chips: a 16px glyph at
 * the shell's 2px stroke, a 32px circle on the board (All items' head sizes
 * every chip in its row as a 28px pill, app.css `.dev-ws-allbar`). Their
 * words stay on each one two ways: `title` for the pointer's tooltip and
 * `aria-label` for a screen reader, plus a copy that is `sr-only` on a phone
 * and a visible label from 700px up (#5820). The copy keeps the text in the
 * page's innerText at every width, where the declared checks' `expectText`
 * reads it (`relative` keeps it inside the chip, and so inside the strip's
 * scroller on a phone). Filters with filters on adds its count after the
 * glyph, so it grows to a pill; from 700px up the count is part of the word
 * instead, and `.dev-chip-count` hides the separate number.
 */
const ICON_CHIP_PAD = 'relative justify-center min-w-8 px-2';
const iconChipCls = (active: boolean) => `${CHIP_BASE} ${ICON_CHIP_PAD} ${active ? CHIP_ON : CHIP_IDLE}`;
const CHIP_ICON = 'w-4 h-4 shrink-0';

const SEARCH_CLS = 'h-8 rounded-full border border-zinc-300 dark:border-zinc-700 '
  + 'bg-white dark:bg-zinc-800 px-3 text-xs text-zinc-900 dark:text-zinc-100 '
  + 'flex-1 min-w-[10rem]';

/**
 * #1935: the two one-tap filters for the viewer's own board. They are the
 * same chip as everything else in the strip, as TOGGLES — selected while on,
 * with aria-pressed saying so — rather than options buried in the dialog,
 * because "what is mine" is the filter people reach for most.
 */
// `label` is a message id (frontend/locales/en/project.json), read when the strip renders.
const QUICK_FILTERS: Array<{
  key: 'assignedToMe' | 'yours';
  label: string;
  Icon: ComponentType<IconProps>;
}> = [
  { key: 'assignedToMe', label: 'project:filters.quick.assignedToYou', Icon: UserCheckIcon },
  { key: 'yours', label: 'project:filters.quick.yours', Icon: UserIcon },
];

/**
 * `gap-2` and `min-w-[10rem]`, as numbers.
 *
 * The measurement below has to reason about the row's one-line requirement,
 * and the search field's contribution to that is its MINIMUM rather than the
 * width it happens to have: it is `flex-1`, so it swallows whatever slack is
 * going and its current width says nothing about whether the row fits. Both
 * are the literals in the class strings above; a mismatch here would move the
 * two chips a few pixels early or late, which is why they sit next to each
 * other rather than being read back out of the computed style on every frame.
 */
const ROW_GAP_PX = 8;
/** Where the strip's chips are glyphs alone (app.css: their words show from 700px). */
const PHONE_FILTERS_QUERY = '(max-width: 699.98px)';
const SEARCH_MIN_PX = 160;

/**
 * Do the two quick filters fit on the strip's one line?
 *
 * ── Why this is measured and not a media query ────────────────────────
 *
 * The row holds a search field, a `Filters (n)` chip, these two, and one
 * dismissable chip per active filter. Whether they fit is therefore a
 * question about its CONTENTS at a width, not about the width: three active
 * filters at 1000px overflow where none does at 700. A breakpoint would hide
 * the pair on a wide window with a clean row and keep them on a narrow one
 * with four chips, which is the wrong answer in both directions.
 *
 * ── Why it cannot oscillate ───────────────────────────────────────────
 *
 * The naive test — "did the row wrap?" — feeds back into itself: hiding the
 * chips un-wraps the row, which says they fit, which shows them again. So
 * this measures the FULL one-line requirement every time, including the two
 * chips whether or not they are currently rendered. Their widths are cached
 * the first time they are (their labels are constants, so one measurement is
 * the truth), and the comparison is against a number that does not move when
 * the answer changes.
 *
 * The strip starts by rendering them, so the first pass always populates that
 * cache. It runs in a LAYOUT effect, so the correction lands before the
 * browser paints rather than as a visible flicker on a narrow window.
 */
function useQuickFiltersFit(
  rowRef: React.RefObject<HTMLDivElement | null>,
  quickShown: boolean,
): boolean {
  const [fits, setFits] = useState(true);
  // The pair's own width plus the gap each one needs. Null until they have
  // been on screen once.
  const pairRef = useRef<number | null>(null);
  // Read inside `measure`, which is created once, so the current answer
  // reaches it without making the observer depend on it.
  const shownRef = useRef(quickShown);
  shownRef.current = quickShown;
  const measureRef = useRef<(() => void) | null>(null);

  // ONE OBSERVER for the component's life, not one per render. The board
  // republishes this strip on every repaint, and tearing a ResizeObserver
  // down and building another each time is work for nothing — the row's own
  // size changes are what it is watching, and those it sees either way.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;

    const measure = () => {
      const quickShownNow = shownRef.current;
      // The laid-out boxes, which are NOT `row.children`:
      // `#dev-kanban-active-chips` is `display: contents`, so its chips are
      // the row's own flex items and the span itself has no box.
      // #4486: nor is `#dev-filter-chips`, the chips' own group (All items'
      // one-row head lays it out as one wrapping item), which holds the
      // active chips' span in turn.
      const boxes: HTMLElement[] = [];
      const collect = (parent: Element) => {
        for (const child of Array.from(parent.children) as HTMLElement[]) {
          if (child.id === 'dev-kanban-active-chips' || child.id === 'dev-filter-chips') collect(child);
          else boxes.push(child);
        }
      };
      collect(row);
      if (!boxes.length) return;

      let needed = 0;
      let pair = 0;
      for (const box of boxes) {
        const own = box.id === 'dev-kanban-search' || box.dataset.kanbanSearchBox !== undefined ? SEARCH_MIN_PX : box.offsetWidth;
        needed += own;
        if (box.dataset.quickFilter) pair += own + ROW_GAP_PX;
      }
      needed += ROW_GAP_PX * (boxes.length - 1);

      if (quickShownNow && pair) pairRef.current = pair;
      // Not on screen: add back what they would cost, so the number being
      // compared is the same one either way. With no cache yet there is
      // nothing to move, so the row is reported as fitting.
      if (!quickShownNow) needed += pairRef.current ?? 0;

      const avail = row.clientWidth;
      if (avail > 0) setFits(needed <= avail);
    };

    measureRef.current = measure;
    measure();
    if (typeof ResizeObserver === 'undefined') return () => { measureRef.current = null; };
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    return () => { ro.disconnect(); measureRef.current = null; };
  }, [rowRef]);

  // The row's CONTENTS change without its size changing — a filter chip
  // arrives, the search text is cleared — and the observer above sees none of
  // that. Re-measuring on every render is cheap (a handful of `offsetWidth`
  // reads inside a layout effect that has already forced layout) and is the
  // only thing that keeps the answer current when the row grows by a chip.
  useLayoutEffect(() => { measureRef.current?.(); });

  return fits;
}

export function KanbanFiltersView({
  mounted, q, count, chips, seq, quick,
}: KanbanFiltersState) {
  const t = useMessages('project');
  const rowRef = useRef<HTMLDivElement | null>(null);
  // Request 7029: under 640px All items' head lays the chips out as one row
  // that scrolls sideways (app.css `.dev-ws-allbar #dev-filter-chips`), and
  // with a few filters on it ran off the edge with nothing to say so. The
  // chip rail's own fade says it. Anywhere else this span is `display:
  // contents`, measures nothing, and gets no fade.
  const chipsRef = useRef<HTMLSpanElement | null>(null);
  const chipsFade = useRailFade(chipsRef).style;
  const measuredFits = useQuickFiltersFit(rowRef, !!quick);
  // S12 (phone review, 23 Nov 2026): on a phone All items' head has one
  // Filters button, in words, and the two quick toggles are in its sheet,
  // with their names beside their switches. Three bare glyphs said nothing of
  // what the two people did or which was on.
  // Below 700px, where the chips' words are hidden (app.css #5820); from
  // there up each says its own.
  const phone = useMediaMatch(PHONE_FILTERS_QUERY);
  // 30 Nov 2026: with the new Workshop on (../../lib/new-workshop.ts), Yours
  // is the one quick toggle and the page's way to your own work on either
  // view, so on a phone it stays on the strip, its word beside Filters.
  const oneYours = useNewWorkshop();
  const fits = measuredFits && (oneYours || !phone);
  // 1 Dec 2026 (one task list, rule 9): with the new Workshop on, Ctrl+K
  // (⌘K) puts the cursor in this search while it is on screen, as it does in
  // the Homeroom bot tab's (../ai/search-shortcut.ts, the same listener).
  // A listener, not a decision about what is drawn: installed from a layout
  // effect only because this file keeps to those (no passive effect here).
  useLayoutEffect(() => (oneYours && mounted
    ? installBotSearchShortcut(() => document.getElementById('dev-kanban-search') as HTMLInputElement | null)
    : undefined), [oneYours, mounted]);
  // The decision is the board's, not this component's: the dialog's payload,
  // the `Filters (n)` count and the chip row all turn on it, and all three are
  // built in app-view.js. Reported from a layout effect so the publish it
  // triggers lands in the same frame.
  useLayoutEffect(() => {
    if (!mounted) return;
    controller()?._setQuickFiltersInDialog?.(!fits);
  }, [fits, mounted]);
  if (!mounted) return null;
  const filtersLabel = count > 0 ? t('project:filters.button.active', { count }) : t('project:filters.button.none');
  const search = (
    <input
      key={`q${seq}`}
      id="dev-kanban-search"
      type="search"
      placeholder={t('project:filters.search.placeholder')}
      defaultValue={q}
      aria-label={t('project:filters.search.label')}
      aria-keyshortcuts={oneYours ? BOT_SEARCH_SHORTCUT_KEYS : undefined}
      className={oneYours ? 'dev-ws-search-input' : SEARCH_CLS}
      onChange={() => controller()?._onKanbanSearchInput?.()}
    />
  );
  return (
    <div id="dev-filter-row" ref={rowRef} className="flex flex-wrap items-center gap-2">
      {/* 30 Nov 2026: with the new Workshop on, the search is the app's own
          field, the Homeroom bot tab's: its glyph inside a hairline box
          that takes the accent while it has the cursor (app.css, THE NEW
          WORKSHOP'S HEAD). The field keeps its id, which AppView reads. */}
      {oneYours ? (
        <label className="dev-ws-search" data-kanban-search-box="">
          <SearchIcon className="dev-ws-search-glyph" aria-hidden="true" />
          {search}
        </label>
      ) : search}
      {/* #4486: the chips, one group: `display: contents` here, so they are
          the row's own items as they always were, and one wrapping item in
          All items' one-row head (app.css `.dev-ws-allbar`). */}
      <span id="dev-filter-chips" ref={chipsRef} className="contents" style={chipsFade}>
        <button
          id="dev-kanban-filters-btn"
          type="button"
          aria-haspopup="dialog"
          aria-label={filtersLabel}
          className={iconChipCls(count > 0)}
          title={filtersLabel}
          onClick={() => controller()?._openKanbanFiltersDialog?.()}
        >
          <AdjustmentsIcon className={CHIP_ICON} aria-hidden="true" />
          {count > 0 ? <span className="dev-chip-count" aria-hidden="true">{count}</span> : null}
          <span className="sr-only dev-chip-word">{filtersLabel}</span>
        </button>
        {/* The toggles the board publishes: Yours alone with the new Workshop on. */}
        {quick ? QUICK_FILTERS.filter(({ key }) => key in quick).map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            data-quick-filter={key}
            aria-pressed={quick[key] ? 'true' : 'false'}
            aria-label={t(label)}
            className={iconChipCls(!!quick[key])}
            title={t(label)}
            onClick={() => controller()?._toggleKanbanQuickFilter?.(key)}
          >
            <Icon className={CHIP_ICON} aria-hidden="true" />
            <span className="sr-only dev-chip-word">{t(label)}</span>
          </button>
        )) : null}
        <span id="dev-kanban-active-chips" className="contents">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              data-filter-chip={chip.key}
              className={chipCls(true)}
              aria-label={t('project:filters.chip.remove', { filter: chip.label })}
              onClick={() => controller()?._dismissKanbanFilter?.(chip.key)}
            >
              {chip.label}
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </span>
      </span>
    </div>
  );
}

export function KanbanFilters() {
  return <KanbanFiltersView {...useStoreState<KanbanFiltersState>(kanbanFiltersStore)} />;
}
