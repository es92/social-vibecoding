/**
 * WHOSE LIST A THREAD'S HEAD BRINGS BACK (1 Dec 2026). A private thread's
 * head (../messages/new-thread.tsx, ../messages/index.tsx) offers a button
 * that brings back the list beside it while that list is put away. The
 * Workshop's chat column (../dev-board/list/beside-chat.tsx) says whose list
 * that is with this context: the Workshop's, which keeps its own choice
 * (../dev-board/workshop/list-closed.ts), on a project's page and on All
 * workshop threads alike.
 *
 * 10 Dec 2026 (one Workshop shell): All workshop threads is the Workshop's
 * page with every project in it, so the list it could put away with a
 * divider of its own (#6963), and the store that remembered it, went with
 * its own shell. A thread drawn anywhere else has no list beside it to bring
 * back, so the default scope shows no button.
 */

import { createContext, useContext, useSyncExternalStore } from 'react';

export interface ListScope {
  subscribe(listener: () => void): () => void;
  /** Is the list hidden beside this column right now? */
  shows(): boolean;
  /** Bring it back. */
  restore(): void;
}

const NO_LIST: ListScope = { subscribe: () => () => {}, shows: () => false, restore: () => {} };

export const ListScopeContext = createContext<ListScope>(NO_LIST);

/** A head's way back to the list: shown while the list beside it is hidden. */
export function useListButton(): { show: boolean; restore: () => void } {
  const scope = useContext(ListScopeContext);
  const show = useSyncExternalStore(scope.subscribe, scope.shows, () => false);
  return { show, restore: scope.restore };
}
