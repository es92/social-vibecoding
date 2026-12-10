/**
 * THE SIDEBAR'S MIDDLE SCROLLS, ITS ENDS DO NOT (10 Dec 2026).
 *
 * The owner, on an iPhone Duo held sideways (about 890 x 630, the sidebar
 * folded to its strip) with an app open: "The recents list is too long, so I
 * can't see my profile / settings? And, I should be able to scroll recents?"
 * Home, Communities and Messages, the pinned communities, the five recent
 * ones and the app just opened were 720px of a 582px column. The whole
 * sidebar was the scroller (layout audit, 1 Nov 2026), so You and Settings
 * were under the window's edge until it was scrolled, and scrolling it took
 * Home, Communities and Messages away with the rest.
 *
 * Now the column is three parts. The top (Home, Communities, Messages) and
 * the foot (the rule, Settings, You) keep their own height, and the middle,
 * this element, holds the pinned communities and the recent ones
 * (./rail-pinned.tsx, ./rail-communities.tsx) and gives up height when the
 * column is too short: it scrolls, so the foot is always at the window's
 * foot and the top always at its top. The column still scrolls as a whole
 * only when even two rows of the middle do not fit (app.css).
 *
 * ── It says when there is more ───────────────────────────────────────
 *
 * The edge with rows beyond it fades (`data-more-above`, `data-more-below`,
 * app.css), as the Workshop's stage strip does (dev-board/card/
 * dev-kanban.tsx, `data-more-start`/`-end`), so a cut row reads as "keeps
 * going". The open sidebar shows a thin scrollbar too; the folded strip
 * has no width to spare for one and is centred on its glyphs, so there the
 * fade alone says it.
 *
 * ── What is lit, and what has focus, is in view ─────────────────────
 *
 * When the lit row changes to one in here (a community opened from Home, a
 * place under it), the middle scrolls the least it can to show it, clear
 * of the fade. A row reached with the Tab key is brought out of the fade
 * the same way, and so is the "Pin here" slot while a My apps tile is
 * dragged to the sidebar (./rail-pinned.tsx); Home's drop test counts only
 * the part of Pinned that is on show (../home/home.js _stripPinAt). The middle is scrolled itself, never with scrollIntoView,
 * which would move the page's own scroller too.
 *
 * ── The markup ───────────────────────────────────────────────────────
 *
 * A child of #platform-tabs between Messages and You, so the bar's reading
 * and Tab order (TAB_DRAWN_ORDER, by the ids inside it) is unchanged. The
 * phone's bar never draws it (app.css shows it from 768px only). The first
 * render carries no `data-more-*`, which is what the prerendered document
 * shipped; the measurement lands in an effect.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** The class the bar's marker (./tab-bar.tsx railBoxFor) and app.css know the middle by. */
export const RAIL_SCROLL_CLASS = 'platform-rail-scroll';

/** How deep the fade at a cut edge is, in CSS pixels. app.css says the same. */
export const RAIL_SCROLL_FADE_PX = 20;

interface Edges { above: boolean; below: boolean }

/** Which edges have rows beyond them. Pure. */
export function railScrollEdges(scrollTop: number, scrollHeight: number, clientHeight: number): Edges {
  const max = scrollHeight - clientHeight;
  return { above: max > 1 && scrollTop > 1, below: max > 1 && scrollTop < max - 1 };
}

/**
 * The scrollTop that shows a row from `top` to `bottom` (offsets in the
 * middle's own content) clear of the fade at either end, moving the least:
 * null when it is already in view. A row taller than the view shows its top.
 * Pure.
 */
export function railScrollTo(
  row: { top: number; bottom: number },
  view: { scrollTop: number; clientHeight: number; scrollHeight: number },
  fade = RAIL_SCROLL_FADE_PX,
): number | null {
  const max = Math.max(0, view.scrollHeight - view.clientHeight);
  // The fade is only drawn at an edge with more beyond it, so the first and
  // last rows need no room from it.
  const topRoom = row.top <= 0 ? 0 : fade;
  const bottomRoom = row.bottom >= view.scrollHeight ? 0 : fade;
  let next = view.scrollTop;
  if (row.top - topRoom < view.scrollTop) next = row.top - topRoom;
  else if (row.bottom + bottomRoom > view.scrollTop + view.clientHeight) {
    next = Math.min(row.top - topRoom, row.bottom + bottomRoom - view.clientHeight);
  }
  next = Math.max(0, Math.min(max, Math.round(next)));
  return Math.abs(next - view.scrollTop) < 1 ? null : next;
}

/** A row's box in the middle's own scrolled content. */
function rowBox(row: HTMLElement, el: HTMLElement): { top: number; bottom: number } {
  const r = row.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  const top = r.top - box.top - el.clientTop + el.scrollTop;
  return { top, bottom: top + r.height };
}

/** The rows the middle keeps in view: a community's row, its App row, a place under it. */
const ROW = '.platform-rail-community, .platform-rail-sub, .dev-ws-place';

export function RailScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState<Edges>({ above: false, below: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const next = railScrollEdges(el.scrollTop, el.scrollHeight, el.clientHeight);
      setEdges((prev) => (prev.above === next.above && prev.below === next.below ? prev : next));
    };
    const show = (row: HTMLElement | null) => {
      if (!row || !el.contains(row) || row.getClientRects().length === 0) return;
      const to = railScrollTo(rowBox(row, el), el);
      if (to != null) el.scrollTop = to;
    };
    // The lit row, when it changes to one in here. A re-render of the same
    // one leaves the scroll where the reader put it.
    let lit: HTMLElement | null = null;
    let drop: HTMLElement | null = null;
    let queued = 0;
    const followLit = () => {
      queued = 0;
      measure();
      // The deepest lit row is the one drawn lit (a place under its
      // community's row); one in a part that is shutting is leaving.
      const all = Array.from(el.querySelectorAll<HTMLElement>(`:is(${ROW})[aria-current="page"]`))
        .filter((row) => !row.closest('.platform-rail-nest[data-nest="closing"]'));
      const deepest = all.length ? all[all.length - 1] : null;
      // THE "PIN HERE" SLOT (./rail-pinned.tsx), while a My apps tile is
      // in the air: the drop is aimed at it, so it is brought into view
      // when it comes, wherever the middle had been scrolled.
      const slot = el.querySelector<HTMLElement>('[data-rail-pin-drop]');
      if (slot && slot !== drop) show(slot);
      drop = slot;
      if (deepest === lit) return;
      lit = deepest;
      show(deepest);
    };
    const queue = () => {
      if (queued) return;
      queued = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(followLit) : 0;
      if (!queued) followLit();
    };
    followLit();
    const onFocus = (event: FocusEvent) => {
      const row = (event.target as HTMLElement | null)?.closest?.<HTMLElement>(`${ROW}, .platform-rail-pin, .platform-rail-live-stop`);
      // Only a focus the keyboard moved: a press focuses what it pressed,
      // which is already under the pointer.
      if (row && row.matches(':focus-visible')) show(row.closest<HTMLElement>('.platform-rail-row, .platform-rail-app-row, .dev-ws-place') || row);
    };
    el.addEventListener('scroll', measure, { passive: true });
    el.addEventListener('focusin', onFocus);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(queue) : null;
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(queue) : null;
    mo?.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'class', 'data-nest'] });
    return () => {
      el.removeEventListener('scroll', measure);
      el.removeEventListener('focusin', onFocus);
      ro?.disconnect();
      mo?.disconnect();
      if (queued && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(queued);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={RAIL_SCROLL_CLASS}
      {...(edges.above ? { 'data-more-above': '' } : null)}
      {...(edges.below ? { 'data-more-below': '' } : null)}
    >
      {children}
    </div>
  );
}
