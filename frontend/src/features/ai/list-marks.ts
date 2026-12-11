/**
 * THE MARKS ALL WORKSHOP THREADS IS DRAWN BY, AND WHO DRAWS THEM WHEN
 * (11 Dec 2026).
 *
 * app.css draws this page by three marks on its root (`#ai-screen >
 * .dev-ws`, ./index.tsx): `data-ws-view="list"`, the List, which every rule
 * of the quiet list hangs off, and `data-ws-list-split` /
 * `data-ws-list-compact`, the room beside the rail for the chat
 * (../dev-board/workshop/side-room.ts), which from 768px decides how wide
 * the page's card is. Once the page is mounted it draws them itself, from
 * its visibility and its room.
 *
 * Before that they are the document's. The prerender draws none (it has no
 * route and no window), and on a cold load that reveals this page before
 * the bundle arrives, app.js's boot step draws them for the window
 * (App._drawBootList), so the first paint is already the List. Hydration
 * then renders exactly what the document carries: a first render that
 * disagreed would be a mismatch React never repairs (it keeps the attribute
 * the document has, and writes it again only when the prop changes), which
 * is how the page once stayed bare until a reload
 * (../../lib/visibility-store.ts useVisibility).
 */

export interface ListMarks {
  /** `data-ws-view="list"`. */
  view: boolean;
  /** `data-ws-list-split`: the chat stands beside the List. */
  split: boolean;
  /** `data-ws-list-compact`: beside it in a card under 1180px. */
  compact: boolean;
}

export const NO_LIST_MARKS: ListMarks = Object.freeze({ view: false, split: false, compact: false });

/** The page's root as the document draws it now: the prerender's none, or the boot step's List. */
export function drawnListMarks(): ListMarks {
  if (typeof document === 'undefined') return NO_LIST_MARKS;
  const root = document.querySelector('#ai-screen > .dev-ws');
  if (!root) return NO_LIST_MARKS;
  return {
    view: root.getAttribute('data-ws-view') === 'list',
    split: root.hasAttribute('data-ws-list-split'),
    compact: root.hasAttribute('data-ws-list-compact'),
  };
}
