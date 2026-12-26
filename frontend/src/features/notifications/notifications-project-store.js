/**
 * What the Notifications sheet draws while it shows ONE project (#7884).
 *
 * A store of its own, beside ./notifications-store.js and never instead of
 * it: the feed's rows, cursors and the bell's number stay where they are
 * while the sheet is filtered, so "Show all" and the next ordinary opening
 * find them as they were left. It carries the same fields the sheet reads
 * off the feed's store (./notifications-sheet.tsx picks one of the two), and
 * the project's name beside them.
 *
 * Written only by ./notifications-project.js, through the `_store` that
 * ./mount.ts plants on it, for the reason the feed's store is planted too.
 */

import { createStore } from '../../lib/plain-store.js';

export const notificationsProjectStore = createStore({
  /** The project's name, once the server has resolved the address's slug. */
  name: null,
  /** The first page has been answered: an empty list is then really empty. */
  loaded: false,
  /** The first page could not be read: the sheet says so, with Try again. */
  failed: false,
  /** The project's rows, read and unread, newest first; null until then. */
  screenList: null,
  screenCanLoadMore: false,
  loadingMore: false,
  /** The project's unread, less its plain messages: the Unread tab's count. */
  badgeTotal: 0,
  /** Never any: invites are pinned on the ordinary sheet. */
  invites: [],
  unreadCanLoadMore: false,
  loadingUnread: false,
  refreshTick: 0,
  touch: false,
});
