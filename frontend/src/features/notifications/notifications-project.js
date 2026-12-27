// The Notifications sheet showing ONE project (#7884): `#notifications?app=<slug>`.
//
// A SECOND LIST, NEVER THE FEED NARROWED. ./notifications.js holds the
// account's feed: its rows, its two cursors and the count the bell paints.
// This module holds the same things for one project, read from the server
// with `?app=<slug>` (the filter is in the query, so paging stays inside the
// project) and published to a store of its own
// (./notifications-project-store.js). Opening it, paging it and leaving it
// touch none of the feed's rows or cursors, so "Show all" and the next
// ordinary opening find the sheet as it was. The bell's number is the
// account's throughout: this module adopts the server's account figure
// after a clear and never writes its own count there.
//
// ONE ROW, ONE OBJECT. A notification that is in both lists is the same
// object in both (`_shared`, `_adopt`), so a row opened, cleared or saved here
// is read, cleared or saved in the feed too, with nothing to copy across. The
// row actions stay ./notifications.js's (the click router, the clear, the
// save); it finds a row that only this list holds through `find` / `rows` /
// `has`, which answer only while a project is showing.
//
// NEVER AN OLDER ANSWER OVER A NEWER ONE. Three things can overtake a first
// page this list has in flight, and each makes its answer the older one:
//   - a local read (the feed's own rule, request 7294): set aside, asked
//     again once the read has met the server;
//   - a live row (`handleIncoming`): set aside, asked again at once;
//   - the feed reading the server: set aside, asked again at once.
// The two pagers follow the same rule for a local read (`_readsSettled`): a
// page is asked for only once no read is pending, and one a read began
// across is set aside and asked for again after it. And a page only ever
// ADDS rows (`_append`): a row either list already holds is at least as new
// as the page, so the page changes nothing of it.
// "Mark all read" is reconciled against what was on screen when it was
// pressed (the project and its unread rows), never against whatever is
// showing when the answer arrives. Its counts are adopted only when nothing
// else moved them meanwhile: after a live row they are walked by what was
// cleared, and beside another local read (two answers nothing puts in
// order) they are read from the server again once both have settled.
//
// A classic script like ./notifications.js, for the same reason: no import
// and no export, so a test can evaluate the shipped source in a vm. It
// reaches the feed through `window.Notifications`, and ./mount.ts plants
// `_store`; without one (the vm harnesses, the prerender) nothing is drawn.

const ProjectNotifications = {
  _store: null,
  // The slug the sheet was asked to show; null while it is the ordinary sheet.
  slug: null,
  // { id, slug, name } once the server has resolved the slug. It stays null
  // for a slug that names nothing this person may see: the list is then
  // empty, and no live row is ever taken in.
  app: null,
  loaded: false,
  // The newest first page failed, and none was ever answered.
  failed: false,
  items: [],
  // The PROJECT's two figures (the route's `unread` / `messageUnread` under
  // `?app=`), never the account's.
  unread: 0,
  messageUnread: 0,
  nextBefore: null,
  hasMore: false,
  loading: false,
  unreadNextBefore: null,
  unreadHasMore: false,
  unreadLoading: false,
  refreshTick: 0,
  // Only the newest first-page read may fill the list.
  _generation: 0,
  _fetching: false,
  // One visit to one project. Opening another project, or leaving, starts a
  // new one, and whatever the last one still had in flight fills nothing.
  _scope: 0,
  // A first page to ask for again: something overtook its answer (above).
  _again: false,
  // Live rows seen, whichever project they were for: a count the server
  // took before one of them is older than the count on screen.
  _incoming: 0,
  _marking: false,
  // Pagers waiting for the local reads in flight to meet the server.
  _settling: [],
  // The feed's refresh this list last followed (`sync`).
  _feedTick: null,
  _feedGeneration: null,
  // The unread rows in hand at the last settle, so `sync` can walk the
  // counts by what a row action changed since.
  _tally: { unread: 0, messages: 0 },

  _feed() {
    return (typeof window !== 'undefined' && window.Notifications) || null;
  },

  // The server's rule for a plain message (PLAIN_MESSAGE_SQL), which the
  // Unread tab neither lists nor counts.
  _plain(n) {
    return !!n && ((n.kind === 'conversation_message' && n.appId == null) || n.kind === 'channel_message');
  },

  _count() {
    const P = ProjectNotifications;
    let unread = 0;
    let messages = 0;
    for (const n of P.items) {
      if (!n || n.readAt) continue;
      unread += 1;
      if (P._plain(n)) messages += 1;
    }
    return { unread, messages };
  },

  _feedRows() {
    const feed = ProjectNotifications._feed();
    const mine = new Map();
    for (const n of (feed && Array.isArray(feed.items) ? feed.items : [])) if (n) mine.set(n.id, n);
    return mine;
  },

  // The feed's own object for a notification it holds, else the row itself.
  _shared(rows) {
    const mine = ProjectNotifications._feedRows();
    return rows.map((n) => (n && mine.get(n.id)) || n);
  },

  // The same, for rows the server has just answered with: the feed's object
  // is kept and takes the newer answer's fields, so the two lists still hold
  // one row and neither shows what the other knows to be out of date. The
  // feed's rows are not added to, removed or reordered, and its counts are
  // the server's account figures, which this never writes.
  _adopt(rows) {
    const P = ProjectNotifications;
    const mine = P._feedRows();
    let touched = false;
    const out = rows.map((n) => {
      const held = n && mine.get(n.id);
      if (!held || held === n) return n;
      Object.assign(held, n);
      touched = true;
      return held;
    });
    if (touched) P._feedTouched = true;
    return out;
  },
  _feedTouched: false,

  // Draw: through the feed's own render when this list changed a row the
  // feed holds too (it then calls `sync`, which draws this list).
  _draw() {
    const P = ProjectNotifications;
    const feed = P._feed();
    if (P._feedTouched && feed && typeof feed._renderList === 'function') {
      P._feedTouched = false;
      feed._renderList();
      return;
    }
    P._feedTouched = false;
    P._render();
  },

  _clear(slug) {
    const P = ProjectNotifications;
    P._generation += 1;
    P._scope += 1;
    P.slug = slug;
    P.app = null;
    P.loaded = false;
    P.failed = false;
    P.items = [];
    P.unread = 0;
    P.messageUnread = 0;
    P.nextBefore = null;
    P.hasMore = false;
    P.loading = false;
    P.unreadNextBefore = null;
    P.unreadHasMore = false;
    P.unreadLoading = false;
    P._fetching = false;
    P._again = false;
    P._tally = { unread: 0, messages: 0 };
  },

  // Show `slug`'s notifications. Opening the project already showing only
  // reads it again.
  open(slug) {
    const P = ProjectNotifications;
    if (typeof slug !== 'string' || !slug) return Promise.resolve(false);
    if (P.slug !== slug) {
      P._clear(slug);
      P._render();
    }
    const feed = P._feed();
    P._feedTick = feed ? feed.refreshTick : null;
    return P.refresh();
  },

  // Back to the ordinary sheet: this list is dropped, the feed is untouched.
  close() {
    const P = ProjectNotifications;
    if (P.slug == null) return;
    P._clear(null);
    P._render();
  },

  // The three questions ./notifications.js asks about a row it is acting on.
  find(id) {
    const P = ProjectNotifications;
    return P.slug != null ? P.items.find((n) => n && n.id === id) : undefined;
  },
  rows() {
    return ProjectNotifications.slug != null ? ProjectNotifications.items : null;
  },
  has(n) {
    return ProjectNotifications.slug != null && ProjectNotifications.items.includes(n);
  },

  _query(extra) {
    const params = new URLSearchParams({ limit: '100', app: String(ProjectNotifications.slug), ...extra });
    return `/api/notifications?${params.toString()}`;
  },

  _shown(rows) {
    const feed = ProjectNotifications._feed();
    const list = Array.isArray(rows) ? rows : [];
    return feed && typeof feed._shown === 'function' ? list.filter(feed._shown) : list;
  },

  async refresh() {
    const P = ProjectNotifications;
    if (P.slug == null) return false;
    const generation = ++P._generation;
    const feed = P._feed();
    // #7294's rule, for this list: a read that begins while this is in
    // flight makes its answer older than the clear.
    const readSeq = feed ? feed._localReadSeq : 0;
    const readPending = !!feed && feed._readsInFlight > 0;
    const feedTick = feed ? feed.refreshTick : null;
    P._feedGeneration = feed ? feed._refreshGeneration : null;
    P._fetching = true;
    P._again = false;
    // Tried again: back to waiting.
    if (P.failed) { P.failed = false; P._render(); }
    let read = false;
    try {
      // `no-cache`: the network's answer, as every read of the feed asks.
      const res = await fetch(P._query({}), { cache: 'no-cache' });
      if (generation !== P._generation) return false;
      if (!res.ok) return false;
      const data = await res.json();
      if (generation !== P._generation) return false;
      // Overtaken while it was in flight (the header's three cases): the
      // whole answer is set aside, rows, cursors and counts untouched.
      const readSince = !!feed && (feed._localReadSeq !== readSeq || readPending);
      const feedSince = !!feed && feed.refreshTick !== feedTick;
      if (readSince || feedSince || P._again) {
        P._again = true;
        if (!(feed && feed._readsInFlight > 0)) return P.refresh();
        return false;
      }
      const app = data && data.project;
      P.app = app && app.id != null ? { id: app.id, slug: app.slug, name: app.name || '' } : null;
      P.items = P._adopt(P._shown(data.notifications));
      P.unread = Number(data.unread) || 0;
      P.messageUnread = Number(data.messageUnread) || 0;
      P.hasMore = !!data.hasMore;
      P.nextBefore = data.nextBefore || null;
      // Seeded from the first page, as the feed's Unread cursor is (#5527).
      P.unreadHasMore = !!data.hasMore;
      P.unreadNextBefore = data.nextBefore || null;
      P.loaded = true;
      P.refreshTick += 1;
      P._tally = P._count();
      read = true;
      return true;
    } catch (err) {
      console.warn('[notifications] project refresh failed', err);
      return false;
    } finally {
      if (generation === P._generation) {
        P._fetching = false;
        // A first page that could not be read ends the wait too: the list
        // says so, with a way to try again. One set aside for a local read
        // is asked for again (readSettled), so the wait goes on.
        if (!read && !P._again && !P.loaded) P.failed = true;
        P._draw();
      }
    }
  },

  // ./notifications.js `_endLocalRead`: the last local read has met the
  // server, so a first page that was set aside for it is asked for again,
  // and a pager that waited for it goes on.
  readSettled() {
    const P = ProjectNotifications;
    if (P.slug != null && P._again && !P._fetching) void P.refresh();
    for (const go of P._settling.splice(0)) go();
  },

  // Resolves once no local read is in flight. A page answered while one is
  // may predate it: the server could still say "unread" of a row the read
  // has cleared, and the row would land unread under a count that no longer
  // counts it.
  _readsSettled() {
    const P = ProjectNotifications;
    const feed = P._feed();
    if (!feed || !(feed._readsInFlight > 0)) return Promise.resolve();
    return new Promise((resolve) => { P._settling.push(resolve); });
  },

  // A PAGE ADDS ROWS AND CHANGES NONE. A row this list already holds came
  // from the first page, a newer page or a live update, and a page asked
  // for earlier is no newer than any of them: it is skipped before anything
  // is written. A row only the feed holds enters as the feed's own object,
  // untouched (`_shared`), for the same reason. Only a first page, which is
  // set aside whenever something overtook it, writes onto a row (`_adopt`).
  _append(rows) {
    const P = ProjectNotifications;
    const seen = new Set(P.items.map((n) => n && n.id));
    const fresh = P._shown(rows).filter((n) => n && !seen.has(n.id));
    for (const n of P._shared(fresh)) {
      if (seen.has(n.id)) continue;
      P.items.push(n);
      seen.add(n.id);
    }
  },

  // The foot pager: the next page of this project's older notifications.
  //
  // A page is for the cursor it was asked with. A first-page read that lands
  // while it is in flight replaces the rows and re-seeds the cursor, so the
  // page is dropped whole (the feed's rule for its unread pager). Its flag is
  // put down all the same: only another visit (`_scope`) leaves it alone,
  // because `_clear` has already put it down and a pager of the new visit
  // may be holding it.
  //
  // Never across a local read (`_readsSettled`): the page waits for one that
  // is pending, and a page a read began across is asked for again, from the
  // same cursor, once the read has met the server.
  async loadOlder() {
    const P = ProjectNotifications;
    if (P.slug == null || P.loading || !P.hasMore || !P.nextBefore) return;
    const feed = P._feed();
    const scope = P._scope;
    const tick = P.refreshTick;
    P.loading = true;
    P._render();
    try {
      for (;;) {
        if (feed && feed._readsInFlight > 0) await P._readsSettled();
        if (scope !== P._scope || tick !== P.refreshTick || !P.nextBefore) return;
        const readSeq = feed ? feed._localReadSeq : 0;
        const res = await fetch(P._query({
          before: String(P.nextBefore.createdAt), before_id: String(P.nextBefore.id),
        }));
        if (!res.ok) return;
        const data = await res.json();
        if (scope !== P._scope || tick !== P.refreshTick) return;
        if (feed && feed._localReadSeq !== readSeq) continue;
        P._append(data.notifications);
        P.hasMore = !!data.hasMore;
        P.nextBefore = data.nextBefore || null;
        P._tally = P._count();
        return;
      }
    } catch (err) {
      console.warn('[notifications] project loadOlder failed', err);
    } finally {
      if (scope === P._scope) {
        P.loading = false;
        P._draw();
      }
    }
  },

  // The feed's rule (#5527), on this project's figures: the tab counts more
  // unread than the list holds.
  _unreadShort() {
    const P = ProjectNotifications;
    const tally = P._count();
    return tally.unread - tally.messages < P.unread - P.messageUnread;
  },

  // Fill the Unread tab up to its count, over `?unread=1` inside the project.
  //
  // Never across a local read, as loadOlder: a page of unread rows answered
  // before "Mark all read" met the server would list rows the server has
  // since cleared, under a count of 0. Whether there is anything left to
  // fill is asked again after the read (`_unreadShort`), on its counts.
  async loadMoreUnread(options) {
    const P = ProjectNotifications;
    const pages = (options && options.pages) || 5;
    if (P.slug == null || P.unreadLoading) return;
    const feed = P._feed();
    const scope = P._scope;
    P.unreadLoading = true;
    P._render();
    try {
      for (let page = 0; page < pages;) {
        if (feed && feed._readsInFlight > 0) {
          await P._readsSettled();
          if (scope !== P._scope) return;
          continue;
        }
        if (!P.unreadHasMore || !P._unreadShort()) break;
        const tick = P.refreshTick;
        const readSeq = feed ? feed._localReadSeq : 0;
        const cursor = P.unreadNextBefore
          ? { before: String(P.unreadNextBefore.createdAt), before_id: String(P.unreadNextBefore.id) }
          : {};
        const res = await fetch(P._query({ unread: '1', ...cursor }));
        if (!res.ok) break;
        const data = await res.json();
        // Another visit, or a first-page read re-seeded the cursor: this
        // page is from before that (loadOlder's rule).
        if (scope !== P._scope || tick !== P.refreshTick) return;
        // A read began while it was in flight: asked again, not counted.
        if (feed && feed._localReadSeq !== readSeq) continue;
        page += 1;
        P._append(data.notifications);
        // An unread-only page reaches further back than the shared cursor,
        // so the rows are put back in the server's order.
        P.items.sort((a, b) => (
          (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
          || (Number(b.id) - Number(a.id))));
        P.unreadHasMore = !!data.hasMore;
        P.unreadNextBefore = data.nextBefore || null;
        P._tally = P._count();
        P._draw();
      }
    } catch (err) {
      console.warn('[notifications] project loadMoreUnread failed', err);
    } finally {
      if (scope === P._scope) {
        P.unreadLoading = false;
        P._draw();
      }
    }
  },

  // The rows "Mark all read" is for, in either list: this project's unread
  // rows that the Unread tab lists and its number counts. A plain message of
  // the project's channel is not one (`_plain`), so it stays unread, as the
  // server leaves it (markReadForProject).
  _clearable(appId) {
    const P = ProjectNotifications;
    const feed = P._feed();
    const ids = new Set();
    const mine = (n) => !!n && !n.readAt && n.appId === appId && !P._plain(n);
    for (const n of P.items) if (mine(n)) ids.add(n.id);
    for (const n of (feed && Array.isArray(feed.items) ? feed.items : [])) if (mine(n)) ids.add(n.id);
    return ids;
  },

  // "Mark all read" while one project is showing: the rows that project's
  // Unread tab lists and counts, and nothing else (the route's `{ app }`,
  // markReadForProject). The feed's rule: nothing flips until the server
  // answers, and a failure says so.
  //
  // RECONCILED AGAINST THE MOMENT IT WAS PRESSED. The project and the unread
  // rows on screen are taken down before the request goes, and the answer is
  // applied to those rows wherever they are by then: the person may have
  // pressed "Show all" or opened another project, and a row that arrived
  // meanwhile was not on screen to be cleared, so it is not flipped here.
  // The answer's counts are the server's at one moment. With nothing else
  // moving them from press to answer they are the newest there is and are
  // adopted (`unread` is the account's, which the bell paints; `project` is
  // this project's). After a live row they are the older figures, so each
  // count on screen is walked down by what was cleared instead, and the
  // first page is read again for anything the two disagree on.
  //
  // BESIDE ANOTHER LOCAL READ NEITHER ANSWER IS THE NEWER ONE. A row opened
  // or cleared while this is pending (or still pending when it was pressed)
  // sends a request of its own, and nothing says which of the two the server
  // counted last: adopting this answer could put the bell back up over the
  // other's. So the counts are only ever walked DOWN here, by the rows this
  // answer read on screen, and the server is asked for both figures again
  // once every read has settled: the feed's own queued read
  // (`_refreshAfterRead`) for the account's, the first page for the
  // project's. One case needs no walking: when every other read has
  // ALREADY answered and no row arrived, the bell is showing a figure the
  // server gave inside this window, and so is this answer. With nothing
  // arriving a count only goes down, so the lower of the two is the later
  // one; walking the other's figure down again would hide an unread row
  // until the next read. A read in the feed's sense (#7294) from press to
  // answer, so a page in flight across it is set aside.
  async markAllRead() {
    const P = ProjectNotifications;
    const slug = P.slug;
    if (slug == null || !P.app || P._marking || P.unread - P.messageUnread <= 0) return false;
    const feed = P._feed();
    const scope = P._scope;
    const ids = P._clearable(P.app.id);
    const incoming = P._incoming;
    const failed = () => window.PlatformUI?.toast?.(PlatformI18n.t('notifications:toast.markAllFailed'));
    P._marking = true;
    const readPending = !!feed && feed._readsInFlight > 0;
    feed?._beginLocalRead?.();
    const readSeq = feed ? feed._localReadSeq : 0;
    try {
      const res = await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: slug }),
      });
      if (!res.ok) { failed(); return false; }
      const data = await res.json();
      const now = new Date().toISOString();
      const cleared = Number(data.cleared) || 0;
      // No other local read from press to answer, begun or still pending.
      const alone = !feed || (feed._localReadSeq === readSeq && !readPending);
      const newest = alone && P._incoming === incoming;
      // Every other read from the window has answered (this one is the only
      // one still counted) and no row arrived: two server figures to compare.
      const answered = !alone && !!feed && feed._readsInFlight <= 1 && P._incoming === incoming;
      const showing = P._scope === scope;
      const read = new Set();
      const flip = (rows) => {
        for (const n of (Array.isArray(rows) ? rows : [])) {
          if (!n || !ids.has(n.id) || n.readAt) continue;
          n.readAt = now;
          read.add(n.id);
        }
      };
      flip(P.items);
      if (feed) flip(feed.items);
      // What a count that cannot be adopted is walked down by.
      const down = alone ? cleared : read.size;
      if (showing) {
        if (newest) {
          P.unread = Number(data.project && data.project.unread) || 0;
          P.messageUnread = Number(data.project && data.project.messageUnread) || 0;
        } else {
          P.unread = Math.max(0, P.unread - down);
          // readSettled, below, reads the first page again.
          P._again = true;
        }
      }
      // After the flips, so `sync` does not walk the count down a second time.
      P._tally = P._count();
      if (feed) {
        if (newest) {
          feed.unread = Number(data.unread) || 0;
          feed.messageUnread = Number(data.messageUnread) || 0;
        } else {
          feed.unread = answered
            ? Math.min(Number(feed.unread) || 0, Number(data.unread) || 0)
            : Math.max(0, (Number(feed.unread) || 0) - down);
          // The account's figure, from the server, once the reads settle.
          if (!alone) feed._refreshAfterRead = true;
        }
        feed._renderBadge?.();
        feed._renderList?.();
      }
      P._render();
      window.GroupChat?.reconcileDotsFromNotifications?.();
      return true;
    } catch (err) {
      console.warn('[notifications] project markAllRead failed', err);
      failed();
      return false;
    } finally {
      P._marking = false;
      // Runs `readSettled` once no read is in flight.
      feed?._endLocalRead?.();
    }
  },

  // A live row (`notification_new`), handed over by the feed's
  // handleIncoming BEFORE it takes the row in. Only this project's rows
  // enter, by the `appId` the server serialized, which is the predicate the
  // list was read with; every other project's row is left to the feed.
  handleIncoming(notif) {
    const P = ProjectNotifications;
    // Counted whichever project it is for, and with no project showing: a
    // "Mark all read" still waiting for its answer reads this.
    P._incoming += 1;
    if (P.slug == null || !notif) return;
    if (!P.app) {
      // No project to tell it by: a first page in flight may predate it.
      if (P._fetching) P._again = true;
      return;
    }
    if (notif.appId !== P.app.id) return;
    // A first page in flight was answered before this row existed, and
    // would put the list back to what it was without it.
    if (P._fetching) P._again = true;
    const at = P.items.findIndex((n) => n && n.id === notif.id);
    const wasUnread = at >= 0 && !P.items[at].readAt;
    if (at >= 0) {
      const before = Date.parse(P.items[at].createdAt) || 0;
      const after = Date.parse(notif.createdAt) || 0;
      if (after > before) {
        P.items.splice(at, 1);
        P.items.unshift(notif);
      } else {
        P.items[at] = notif;
      }
    } else {
      P.items.unshift(notif);
    }
    if (!notif.readAt && !wasUnread) {
      P.unread += 1;
      if (P._plain(notif)) P.messageUnread += 1;
    }
    P._tally = P._count();
  },

  // Called by the feed's _renderList, which runs after everything that
  // changes a row: a read, a clear, a save, a live row, a refresh landing.
  sync() {
    const P = ProjectNotifications;
    if (P.slug == null) return;
    const feed = P._feed();
    // A refresh gave the feed new objects: hold the feed's again.
    P.items = P._shared(P.items);
    // What a row action read or put back since the last settle.
    const tally = P._count();
    P.unread = Math.max(0, P.unread + tally.unread - P._tally.unread);
    P.messageUnread = Math.max(0, P.messageUnread + tally.messages - P._tally.messages);
    P._tally = tally;
    // The feed read the server again (`notifications_changed`, a reconnect):
    // so does this list, unless its own read began after that one did.
    if (feed && feed.refreshTick !== P._feedTick) {
      P._feedTick = feed.refreshTick;
      const sheetOpen = !!(typeof window !== 'undefined' && window.NotificationsSheet?.isOpen?.());
      if (sheetOpen && !P._fetching && feed._refreshGeneration !== P._feedGeneration) void P.refresh();
    }
    P._render();
  },

  _render() {
    const P = ProjectNotifications;
    const store = P._store;
    if (!store) return;
    const feed = P._feed();
    const views = P.slug != null && feed && typeof feed._screenViews === 'function'
      ? feed._screenViews(P.items) : [];
    store.set({
      name: P.app ? P.app.name : null,
      loaded: P.loaded,
      failed: P.failed,
      screenList: P.slug != null ? views : null,
      screenCanLoadMore: P.hasMore,
      loadingMore: P.loading,
      badgeTotal: Math.max(0, P.unread - P.messageUnread),
      unreadCanLoadMore: P.unreadHasMore && P._unreadShort(),
      loadingUnread: P.unreadLoading,
      refreshTick: P.refreshTick,
      touch: typeof PlatformUI !== 'undefined' && !!PlatformUI.isTouch && PlatformUI.isTouch(),
    });
  },
};

if (typeof window !== 'undefined' && window.Notifications) {
  window.Notifications._project = ProjectNotifications;
}
