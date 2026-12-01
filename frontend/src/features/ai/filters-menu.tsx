/**
 * THE HOMEROOM BOT TAB'S FILTERS (1 Dec 2026, one task list, ./lists.tsx
 * AiHead). History's kinds (All, Changes, Requests, Votes and Private
 * threads) and who it is assigned to (Anyone, You, Homeroom bot): the same
 * two the Workshop's Filters offers, beside its project's own (category,
 * priority, its switches). A pick narrows EVERY card (./lists.tsx
 * passesFilters), not Done alone; Done's open card says what narrows it,
 * with a way to clear each. The button names the pick, so a narrowed list
 * is never a surprise.
 *
 *   ( 🔍 Search requests, changes…  ⌘K ) ( ⫶ Filters ⌄ )
 *                              ┌──────────────────┐
 *                              │ KIND             │
 *                              │ ● All            │
 *                              │ ○ Changes  …     │
 *                              │ ASSIGNED TO      │
 *                              │ ● Anyone         │
 *                              │ ○ You  …         │
 *                              └──────────────────┘
 *
 * A menu hung under the button (right edges together, ./picker-box.ts),
 * closing on a press outside, Escape, Back or the page moving (lib/menu.ts).
 * Rendered only while open, into document.body: nothing here is in the
 * prerendered shell.
 */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { SectionHeader } from '@/components/ui/grouped-list';
import { AdjustmentsIcon, CheckIcon, ChevronDownIcon } from '@/components/ui/icons';

import { useMessages } from '../../lib/i18n/react';
import { useMenu } from '../../lib/menu';
import { HISTORY_KINDS, type HistoryKind } from './filter-address';
import type { Assignee } from './lists';
import { pickerMenuBox } from './picker-box';

const FOCUS = 'outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]';

/** The catalog's word for a kind, as Done's chips said it. */
export const KIND_WORDS: Readonly<Record<HistoryKind, string>> = {
  change: 'messages:ai.history.kind.change',
  request: 'messages:ai.history.kind.request',
  vote: 'messages:ai.history.kind.vote',
  solo: 'messages:ai.history.kind.solo',
};

/** The catalog's word for who a row is assigned to. */
export const WHO_WORDS: Readonly<Record<Assignee, string>> = {
  you: 'messages:ai.filters.who.you',
  bot: 'messages:ai.filters.who.bot',
};

const WHO: readonly Assignee[] = ['you', 'bot'];

const OPTION = `flex min-h-[44px] md:min-h-[38px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-start text-[15px] font-medium hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.06] ${FOCUS}`;

function KindMenu({ anchor, kind, onKind, who, onWho, onClose }: {
  anchor: DOMRect;
  kind: HistoryKind | null;
  onKind: (kind: HistoryKind | null) => void;
  who: Assignee | null;
  onWho: (who: Assignee | null) => void;
  onClose: () => void;
}): ReactNode {
  const t = useMessages('messages');
  const panel = useRef<HTMLDivElement | null>(null);
  const { panelProps } = useMenu(true, {
    panel,
    onClose,
    move: true,
    inside: (target) => !!target.closest('[data-ai-filters]'),
  });
  // A route change closes it: the page it was about has gone.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onRoute = () => close.current();
    window.addEventListener('hashchange', onRoute);
    return () => window.removeEventListener('hashchange', onRoute);
  }, []);
  const box = pickerMenuBox(anchor, window.innerWidth);
  const options: (HistoryKind | null)[] = [null, ...HISTORY_KINDS];
  return (
    <div
      ref={panel}
      className="fixed z-[60] flex w-[240px] max-w-[calc(100vw_-_16px)] flex-col rounded-2xl bg-[color:var(--dc-sheet)] p-1.5 text-zinc-900 shadow-[0_0_0_1px_var(--app-sheet-line),0_14px_40px_rgba(0,0,0,0.18)] dark:text-zinc-100"
      role="menu"
      aria-label={t('messages:ai.filters.label')}
      style={{ top: `${box.top}px`, left: `${Math.max(8, box.left + box.width - 240)}px` }}
      data-ai-filters-menu=""
      {...panelProps}
    >
      <SectionHeader className="px-2.5 pb-1 pt-2">{t('messages:ai.filters.kindHeading')}</SectionHeader>
      {options.map((option) => {
        const on = option === kind;
        return (
          <button
            key={option || 'all'}
            type="button"
            role="menuitemradio"
            aria-checked={on}
            className={OPTION}
            onClick={() => { onKind(option); onClose(); }}
            data-ai-history-kind={option || 'all'}
            data-picked={on ? '' : undefined}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
              {on ? <CheckIcon className="h-4 w-4" strokeWidth="2.25" /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{option ? t(KIND_WORDS[option]) : t('messages:ai.history.kind.all')}</span>
          </button>
        );
      })}
      <SectionHeader className="px-2.5 pb-1 pt-3">{t('messages:ai.filters.whoHeading')}</SectionHeader>
      {([null, ...WHO] as (Assignee | null)[]).map((option) => {
        const on = option === who;
        return (
          <button
            key={option || 'anyone'}
            type="button"
            role="menuitemradio"
            aria-checked={on}
            className={OPTION}
            onClick={() => { onWho(option); onClose(); }}
            data-ai-filter-who={option || 'anyone'}
            data-picked={on ? '' : undefined}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
              {on ? <CheckIcon className="h-4 w-4" strokeWidth="2.25" /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">{option ? t(WHO_WORDS[option]) : t('messages:ai.filters.who.anyone')}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The Filters button on the head's second line, and its menu while open.
 * `kind`: the kind Done is narrowed to, which the button names.
 */
export function FiltersButton({ kind, onKind, who = null, onWho }: {
  kind: HistoryKind | null;
  onKind: (kind: HistoryKind | null) => void;
  /** Who the rows are assigned to (rule 10), which the button names too. */
  who?: Assignee | null;
  onWho?: (who: Assignee | null) => void;
}): ReactNode {
  const t = useMessages('messages');
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // The pick in words: one is named, two are counted.
  const one = kind && !who ? t(KIND_WORDS[kind]) : who && !kind ? t(WHO_WORDS[who]) : null;
  const words = kind && who ? t('messages:ai.filters.pickedTwo')
    : one ? t('messages:ai.filters.picked', { kind: one }) : t('messages:ai.filters.button');
  const label = kind && who ? t('messages:ai.filters.buttonPickedTwo', { kind: t(KIND_WORDS[kind]), who: t(WHO_WORDS[who]) })
    : one ? t('messages:ai.filters.buttonPicked', { kind: one }) : t('messages:ai.filters.button');
  return (
    <>
      <button
        type="button"
        className={`inline-flex h-9 min-w-0 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold text-zinc-900 shadow-[inset_0_0_0_1px_var(--app-sheet-line)] hover:bg-zinc-900/[0.04] active:bg-zinc-900/[0.07] dark:text-zinc-100 dark:hover:bg-white/[0.06] dark:active:bg-white/[0.1] ${FOCUS} one-chip`}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-label={label}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
        data-ai-filters=""
        data-ai-filter-kind={kind || undefined}
        data-ai-filter-assignee={who || undefined}
      >
        <AdjustmentsIcon className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
        <span className="min-w-0 truncate">{words}</span>
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
      </button>
      {anchor && typeof document !== 'undefined'
        ? createPortal(<KindMenu anchor={anchor} kind={kind} onKind={onKind} who={who} onWho={(next) => onWho?.(next)} onClose={() => setAnchor(null)} />, document.body)
        : null}
    </>
  );
}
