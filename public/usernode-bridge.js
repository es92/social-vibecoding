/**
 * usernode-bridge.js
 *
 * Included by dapps to access Usernode-provided APIs when running inside the
 * mobile app WebView. When running in a normal browser, it provides stubbed
 * implementations so local development still works.
 *
 * Three operating modes:
 *   1. Native mode — inside the Flutter WebView (Usernode.postMessage).
 *   2. Mock mode   — server runs --local-dev, /__mock/enabled returns 200.
 *   3. QR mode     — desktop browser, no native bridge, no mock.
 *                    sendTransaction shows a QR code for the user to scan
 *                    with the mobile app, then polls for on-chain inclusion.
 *
 * Mock-mode detection: when the server runs with --local-dev, it exposes
 * /__mock/enabled. If that endpoint responds 200, ALL transaction calls go
 * through mock endpoints — even inside the Flutter WebView. This lets
 * developers test dapps on-device without hitting the real chain.
 */

(function () {
  window.usernode = window.usernode || {};

  /* __USERNODE_OFFLINE_CACHE_BEGIN__ */
  // ── Offline apps from the browser's own cache ──────────────────────────
  //
  // The shell frames an offline app at ONE address whatever the token, so
  // the page the browser kept is the page asked for, online or not: the
  // platform's parameters go after `#` (`un-token`, `un-theme`, sometimes
  // `un-refresh`; public/js/app-view.js buildAppIframeSrc), and the app gate
  // keeps the app's pages and files fresh (src/services/offline-cache.js).
  //
  // FIRST IN THIS FILE, before the app's own code and before anything here
  // reads the address:
  //   1. The token and theme move into the query, where apps have always
  //      read them (history.replaceState: no reload).
  //   2. The app's files are remembered (in its own storage) as it loads
  //      them, so a refresh knows what to fetch again.
  //   3. `un-refresh`: the app's build changed since this device last kept
  //      it. The page is hidden, every remembered file and the page are
  //      fetched again past the cache, and the frame reloads onto them. A
  //      plain reload is not enough: Chrome re-checks only the page.
  //   4. It tells the shell it opened: `{ __usernode_offline_cache: 'open',
  //      fresh }`, fresh being whether this copy is of the live build. The
  //      shell frames the app the old way if it never hears this.
  //   5. Online, once the app has loaded, the files it ran on are checked
  //      against the app (checkFiles below), and the frame reloads once
  //      onto any that changed. Step 3 alone could leave a device on a new
  //      page with an old file for 30 days: it fetches only the files it
  //      remembered, and what it fetches while a new build is replacing the
  //      old one may be the old build's. Seen on 25 Nov 2026: a new page
  //      drew a new control with no styling over the screens.css it kept,
  //      and no reload replaced it.
  //
  // Anywhere else an app loads this bridge, step 5 alone runs: a frame the
  // shell opened the old way, with the token in its address (a view-private
  // project, or one whose cacheable address is off), or the app on its own
  // domain. Until 25 Nov 2026 the gate kept those apps' files 30 days too,
  // with no refresh at all, so a private project showed its new page over
  // its old files after every change; a browser still holding such a copy
  // heals on its next open. Only the apps' copy (/usernode-bridge/v1/) does
  // this: Homeroom's own pages load /usernode-bridge.js and are never checked.
  (function () {
    var framed;
    try { framed = !!(window.parent && window.parent !== window); } catch (_) { framed = true; }
    var hash;
    try { hash = String(location.hash || ""); } catch (_) { return; }
    var cacheable = framed && hash.indexOf("#un-") === 0;
    var appsCopy = false;
    try { appsCopy = /\/usernode-bridge\/v1\/bridge\.js(?:[?#]|$)/.test(String(document.currentScript.src || "")); } catch (_) { /* unknown: not checked */ }
    if (!cacheable && !appsCopy) return;
    var own = null;
    if (cacheable) {
      try { own = new URLSearchParams(hash.slice(1)); } catch (_) { return; }
    }
    var origin;
    try { origin = location.origin; } catch (_) { return; }
    // The address a check is recorded under. At the cacheable address, the
    // page as the shell opened it (its build in the query). Anywhere else,
    // without what changes on every open of the same page: the token
    // (renewed every 45 minutes), the gate's retry marker and the theme.
    var page = cacheable ? String(location.href).split("#")[0] : pageKey();
    var refresh = cacheable && own.get("un-refresh") === "1";
    var FILES_KEY = "usernode:offline-files";
    var MAX_FILES = 200;

    function pageKey() {
      try {
        var u = new URL(String(location.href));
        u.hash = "";
        ["token", "__ua", "un-theme"].forEach(function (k) { u.searchParams.delete(k); });
        return u.toString();
      } catch (_) { return null; }
    }

    if (cacheable) {
      try {
        var query = new URLSearchParams(location.search);
        var token = own.get("un-token");
        if (token) query.set("token", token);
        var theme = own.get("un-theme");
        if (theme) query.set("un-theme", theme);
        var qs = query.toString();
        history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : ""));
      } catch (_) { /* refused: the app reads no token, as on an offline load */ }
    }

    // A file of this app's own, as the browser keeps it: no data reads, no
    // platform paths, never an address that carries the token.
    function keepable(raw) {
      var u;
      try { u = new URL(String(raw), origin); } catch (_) { return null; }
      if (u.origin !== origin) return null;
      if (u.pathname.indexOf("/api/") === 0 || u.pathname.indexOf("/__") === 0) return null;
      if (/(^|&)token=/.test(u.search.slice(1))) return null;
      u.hash = "";
      return u.toString();
    }
    function readFiles() {
      try {
        var list = JSON.parse(localStorage.getItem(FILES_KEY));
        return Array.isArray(list) ? list.filter(function (u) { return typeof u === "string"; }) : [];
      } catch (_) { return []; }
    }
    function remember(names) {
      var add = [];
      for (var i = 0; i < names.length; i++) {
        var k = keepable(names[i]);
        if (k && add.indexOf(k) === -1) add.push(k);
      }
      if (!add.length) return;
      var list = add.concat(readFiles().filter(function (u) { return add.indexOf(u) === -1; }));
      try { localStorage.setItem(FILES_KEY, JSON.stringify(list.slice(0, MAX_FILES))); } catch (_) { /* full: kept as far as it goes */ }
    }
    try {
      if (cacheable && typeof PerformanceObserver === "function") {
        new PerformanceObserver(function (entries) {
          remember(entries.getEntries().map(function (e) { return e.name; }));
        }).observe({ type: "resource", buffered: true });
      }
    } catch (_) { /* no observer: a refresh fetches the page alone */ }

    function say(fresh) {
      try { window.parent.postMessage({ __usernode_offline_cache: "open", fresh: !!fresh }, "*"); } catch (_) { /* parent gone */ }
    }

    // ── 5. The files this load ran on, checked against the app ──────────
    //
    // Each file is read from the cache as the page got it, then asked for
    // again with that copy's validator (`cache: "no-cache"`: a conditional
    // request, answered 304 with no body when nothing changed, and the gate
    // keeps a 304's 30-day lifetime). A validator that moved means the app
    // now serves another copy, which that answer has just put in the cache:
    // the frame reloads once onto it, marked `un-checked` so the reload
    // itself checks nothing. At most once per address in CHECK_EVERY_MS
    // (each build's page has its own address, so a new build is checked at
    // once), never offline, and a file with no validator, or a check that
    // fails, counts as unchanged.
    var CHECKED_KEY = "usernode:offline-checked";
    var CHECK_EVERY_MS = 10 * 60 * 1000;
    var CHECK_AFTER_LOAD_MS = 2000;
    var MAX_CHECKED = 60;
    // Data an app reads with fetch or XHR is not a file it runs on.
    var NOT_FILES = { fetch: 1, xmlhttprequest: 1, beacon: 1 };
    // The platform's shared files (this one among them) are kept
    // stale-while-revalidate, so they bring themselves up to date behind
    // every load; a platform release must not reload every open app.
    var SHARED_RE = /^\/usernode-(?:bridge|native|tailwind)\//;

    function ranOn() {
      var names = [];
      try {
        var entries = performance.getEntriesByType("resource");
        for (var i = 0; i < entries.length; i++) {
          if (!NOT_FILES[entries[i].initiatorType]) names.push(entries[i].name);
        }
      } catch (_) { names = readFiles(); }
      var out = [];
      for (var j = 0; j < names.length && out.length < MAX_CHECKED; j++) {
        var k = keepable(names[j]);
        if (!k || out.indexOf(k) !== -1) continue;
        try { if (SHARED_RE.test(new URL(k).pathname)) continue; } catch (_) { continue; }
        out.push(k);
      }
      return out;
    }
    function validatorOf(res) {
      try {
        if (!res || !res.ok || !res.headers) return null;
        return res.headers.get("etag") || res.headers.get("last-modified") || null;
      } catch (_) { return null; }
    }
    function moved(u) {
      return fetch(u, { cache: "force-cache", credentials: "same-origin" }).then(function (kept) {
        var before = validatorOf(kept);
        if (!before) return false;
        return fetch(u, { cache: "no-cache", credentials: "same-origin" }).then(function (now) {
          var after = validatorOf(now);
          return !!after && after !== before;
        });
      }).catch(function () { return false; });
    }
    function checkedRecently() {
      try {
        var last = JSON.parse(localStorage.getItem(CHECKED_KEY));
        return !!last && last.page === page && typeof last.at === "number"
          && Date.now() - last.at < CHECK_EVERY_MS;
      } catch (_) { return false; }
    }
    function checkFiles() {
      try { if (navigator.onLine === false) return; } catch (_) { /* no navigator: try */ }
      if (checkedRecently()) return;
      var recorded = false;
      try {
        localStorage.setItem(CHECKED_KEY, JSON.stringify({ page: page, at: Date.now() }));
        recorded = true;
      } catch (_) { /* unbounded: at the cacheable address the flag below still stops a second reload */ }
      // Anywhere else nothing marks the reload but that record, so with no
      // storage it is not checked at all rather than risk reloading again.
      if (!cacheable && !recorded) return;
      var files = ranOn();
      if (!files.length) return;
      Promise.all(files.map(moved)).then(function (changed) {
        if (!changed.some(Boolean)) return;
        try { document.documentElement.style.visibility = "hidden"; } catch (_) { /* gone */ }
        if (!cacheable) {
          // The same address again; the record above keeps the reload from
          // checking a second time.
          location.reload();
          return;
        }
        own.delete("un-refresh");
        own.set("un-checked", "1");
        location.replace(page + "#" + own.toString());
      });
    }
    function checkAfterLoad() {
      if (!page || (own && own.get("un-checked") === "1")) return;
      try {
        window.addEventListener("load", function () { setTimeout(checkFiles, CHECK_AFTER_LOAD_MS); }, { once: true });
      } catch (_) { /* no events: unchecked, as before */ }
    }

    if (!cacheable) { checkAfterLoad(); return; }
    if (!refresh) { say(true); checkAfterLoad(); return; }
    say(false);
    try { document.documentElement.style.visibility = "hidden"; } catch (_) { /* no document yet */ }
    var files = readFiles();
    var pageFetch = fetch(page, { cache: "reload", credentials: "same-origin" })
      .then(function (res) { return !!(res && res.ok); }, function () { return false; });
    Promise.all([pageFetch].concat(files.map(function (u) {
      return fetch(u, { cache: "reload", credentials: "same-origin" }).catch(function () { return null; });
    }))).then(function (done) {
      if (!done[0]) {
        // The page could not be fetched again: run on the copy there is, and
        // the shell asks again on the next open.
        try { document.documentElement.style.visibility = ""; } catch (_) { /* gone */ }
        return;
      }
      own.delete("un-refresh");
      location.replace(page + "#" + own.toString());
    });
  })();
  /* __USERNODE_OFFLINE_CACHE_END__ */

  // ── Native + iframe-relay detection ───────────────────────────────────
  //
  // "dapp mode" (top frame inside the Flutter WebView) exposes a JS channel
  // object named `Usernode` with a `postMessage` function.
  //
  // When a dapp is embedded inside another page (e.g. the social-vibecoding
  // platform loads dapps in cross-origin iframes), Flutter's WebView only
  // injects `window.Usernode` into the top frame — child frames see
  // `window.Usernode === undefined`. To keep dapps working transparently
  // inside iframes, we relay native calls through the parent window via
  // `postMessage`. The parent's copy of this bridge installs a listener
  // (further down) that forwards relayed requests to `Usernode.postMessage`
  // and routes responses back to the originating iframe.
  //
  // Detection:
  //   * If we have direct access to `window.Usernode` → use it (top frame).
  //   * Else if we're inside an iframe → ask the parent via a `discover`
  //     postMessage whether it has a native channel. The parent only ACKs
  //     when it actually does, at which point we flip into relay mode.
  //     Without an ACK we stay in regular non-native mode, so a dapp
  //     embedded in a plain desktop browser still falls through to the
  //     existing QR-code flow.
  var _hasNativeChannel =
    !!window.Usernode && typeof window.Usernode.postMessage === "function";
  var _inIframe = false;
  try { _inIframe = window !== window.parent; } catch (_) { _inIframe = false; }

  // ── "This needs Homeroom" (#7883) ─────────────────────────────────────
  //
  // AI access, file storage, the user directory, app permissions and
  // reporting a post are answered by the platform shell around the app:
  // consent and a person's files stay in a Homeroom window. An app opened
  // at its own address has no shell, so those calls are refused at once.
  // The refusal carries ONE code, `needs_homeroom`, so an app can tell "not
  // inside Homeroom" from any other failure (reportContent keeps its
  // `unavailable_here`). That holds wherever the page is the top window
  // (the app's own address, a custom domain, a developer's machine): the
  // message is the one these calls always rejected with, the code is new. Where the Homeroom button is drawn, the block that
  // draws it also registers a notice: when the call was made during a tap,
  // the person is shown where it works (see that block). Everywhere else
  // the refusal is all there is.
  //
  // Only a call that ASKS for something is announced (`what`): asking for
  // AI access or a permission, uploading a file, looking a person up,
  // reporting a post. A call that only reads where things stand
  // (getLlmAccess, getLlmUsage, getPermission(s), getStorageUsage,
  // deleteFile) is refused quietly: apps make those while drawing a screen,
  // and a tap stays "active" for seconds after it, so opening a page would
  // otherwise raise the notice by itself.
  var _homeroomNotice = null;
  function _registerHomeroomNotice(fn) {
    _homeroomNotice = typeof fn === "function" ? fn : null;
  }
  function _noteNeedsHomeroom(what) {
    if (!what) return;
    try { if (_homeroomNotice) _homeroomNotice(what); } catch (_) { /* the refusal stands by itself */ }
  }
  function _needsHomeroom(message, what) {
    var err = new Error(message);
    err.code = "needs_homeroom";
    _noteNeedsHomeroom(what);
    return err;
  }

  // Frame-tagged log prefix: see usernode-echo-dapp's bridge for the
  // full rationale. Lets us tell parent-frame and iframe-frame logs
  // apart in the merged Flutter console output.
  var _BRIDGE_TAG = "[bridge " + (_inIframe ? "iframe" : "top") + " " +
    (typeof location !== "undefined" ? location.host : "?") + "]";
  console.log(_BRIDGE_TAG, "loaded; inIframe=" + _inIframe +
    " hasNativeChannel=" + _hasNativeChannel +
    " hasUsernode=" + (typeof window.Usernode));

  // Android WebView injects `window.Usernode` into ALL frames, including
  // cross-origin iframes. Outgoing `Usernode.postMessage` from an iframe
  // works, but Flutter resolves promises via `runJavaScript`, which only
  // evaluates in the top frame — so iframe-issued promises never resolve.
  // Force iframes through the parent relay so request AND response both
  // route through the top frame (which IS the parent).
  if (_inIframe && _hasNativeChannel) {
    console.log(_BRIDGE_TAG,
      "ignoring iframe-injected Usernode (Flutter resolves only in top frame);" +
      " routing through parent relay");
    _hasNativeChannel = false;
  }

  // Optimistic: only true once the parent has positively confirmed it has a
  // native channel for us to relay through.
  var _useIframeRelay = false;
  window.usernode.isNative = _hasNativeChannel;

  // Privileged chrome methods use a native-issued, per-realm capability. The
  // token is kept in this top-frame closure: child frames cannot read it, and
  // the relay below refuses both the bootstrap method and privileged calls.
  //
  // Native session authority is a separate, narrower claim. This document
  // starts native-closed; only one successful protocol-2 establishment may
  // install the opaque claim, and every session-bound call carries it
  // automatically. There is no legacy lifecycle fallback.
  var _PRIVILEGED_CAPABILITY_METHOD = "getPrivilegedBridgeCapability";
  var _PRIVILEGED_NATIVE_METHODS = {
    addHomeScreenShortcut: true,
    getHomeScreenShortcuts: true,
    removeHomeScreenShortcut: true,
    reorderHomeScreenShortcuts: true,
    openNativeScreen: true,
    setBackNavigationEnabled: true,
    captureScreenshot: true,
    saveImage: true,
    getSettingsState: true,
    setNodeSleepEnabled: true,
    setDebugMode: true,
    setFacematchStrict: true,
    resetZkChallenge: true,
    requestPermissions: true,
    openBatterySettings: true,
    requestNotificationPermission: true,
    requestAlarmPermissions: true,
    openNotificationSettings: true,
    prepareForLogin: true,
    prepareProvingParameters: true,
    restoreWebSession: true,
    logout: true,
    establishNativeSession: true,
    markPrivilegedBridgeReady: true,
    getSocialPushState: true,
    setSocialPushEnabled: true,
    claimPendingSocialNotification: true,
    ackPendingSocialNotification: true,
    setSocialBadgeCount: true,
    manageStaking: true,
    signInWithProvider: true,
    setBuildActivity: true,
  };
  var _REALM_SESSION_METHODS = {
    getNodeAddress: true,
    submitTransaction: true,
    signMessage: true,
    getWalletState: true,
    getNodeStatus: true,
    manageStaking: true,
    getSettingsState: true,
    setNodeSleepEnabled: true,
    resetZkChallenge: true,
    getSocialPushState: true,
    setSocialPushEnabled: true,
    claimPendingSocialNotification: true,
    ackPendingSocialNotification: true,
    setSocialBadgeCount: true,
  };
  var _privilegedCapability = null;
  var _privilegedCapabilityPromise = null;
  var _privilegedCapabilitySupported = null;
  var _realmSession = null;
  var _realmSessionGeneration = 0;
  var _realmEstablishLease = null;
  var _realmPreparations = new Set();
  var _REALM_CLOSE_EVENT = "sv:native-realm-close";

  // ── Privileged-handshake outcome record ───────────────────────────────
  //
  // A refused handshake used to exist only as an English sentence on one
  // rejected Promise, so a device stuck in that state left no diagnosable
  // trace — every dependent screen just said "could not load". Keep one
  // classified record of the last handshake outcome beside the capability.
  //
  // `state` is one of:
  //   "unknown"       nothing has been attempted in this realm yet
  //   "ready"         a capability token was issued to this realm
  //   "blocked-frame" the app refused THIS frame/realm
  //   "unsupported"   the installed build predates the handshake
  //   "inconclusive"  getBridgeInfo came back degraded — "don't know"
  //   "unattached"    the app never answered the bootstrap call
  //
  // It carries no capability token and no user data: a state name, the
  // app's machine-readable code when it sends one, the bridge kind, the
  // app's own sentence, a timestamp and an attempt count.
  var _privilegedState = {
    state: "unknown",
    code: null,
    kind: null,
    message: null,
    at: null,
    attempts: 0,
  };

  // Machine-readable refusal codes (NATIVE-BRIDGE.md, "Privileged refusal
  // codes"). CODE FIRST, PROSE SECOND: a stable code from the app decides
  // the state, and the English sentence is only consulted when no code
  // arrived. Builds that predate the code send prose alone, which is why
  // the fallback stays.
  var _PRIVILEGED_REFUSAL_STATES = {
    privileged_frame_unauthorized: "blocked-frame",
    privileged_unsupported_version: "unsupported",
    privileged_bootstrap_timeout: "unattached",
  };
  var _PRIVILEGED_FRAME_PROSE = /main frame|realm|not authori[sz]ed|origin/i;

  // → a state name when this rejection is a privileged refusal, else null.
  // An ordinary method error ("terms provider unavailable") is the app
  // answering us and must NOT be mistaken for the handshake being down.
  function classifyPrivilegedFailure(err) {
    if (!err) return null;
    var code = (typeof err.usernodeCode === "string") ? err.usernodeCode : "";
    if (code && _PRIVILEGED_REFUSAL_STATES[code]) {
      return _PRIVILEGED_REFUSAL_STATES[code];
    }
    var kind = err.usernodeKind;
    if (kind === "probe-inconclusive") return "inconclusive";
    if (kind === "no-transport") return _inIframe ? "blocked-frame" : "unattached";
    if (kind === "timeout") return "unattached";
    // A navigation cancelled the call; the handshake itself is unjudged.
    if (kind === "page-changed") return null;
    if (_PRIVILEGED_FRAME_PROSE.test(String(err.message || ""))) {
      return "blocked-frame";
    }
    // A code we don't recognise still arrived on the refusal channel, so a
    // newer app can name a new reason without this build going silent.
    return code ? "blocked-frame" : null;
  }

  function recordPrivilegedState(state, err) {
    _privilegedState = {
      state: state,
      code: (err && typeof err.usernodeCode === "string" && err.usernodeCode)
        ? err.usernodeCode : null,
      kind: (err && typeof err.usernodeKind === "string")
        ? err.usernodeKind : null,
      message: (err && err.message) ? String(err.message) : null,
      at: Date.now(),
      attempts: (state === "ready") ? 0 : (_privilegedState.attempts + 1),
    };
    return _privilegedState;
  }

  // Tags a rejection that came out of the privileged handshake so callers
  // can tell it from a method that ran and failed. `usernodePrivileged` is
  // non-enumerable: it must not widen anything that serialises the error.
  function privilegedFailure(err) {
    var e = (err && typeof err.message === "string")
      ? err : new Error(String(err));
    if (typeof e.usernodeKind !== "string") {
      e.usernodeKind = "privileged-unavailable";
    }
    try {
      Object.defineProperty(e, "usernodePrivileged", {
        value: true, enumerable: false, configurable: true, writable: true,
      });
    } catch (_) { e.usernodePrivileged = true; }
    return e;
  }

  // One place where a bootstrap rejection is classified, recorded and
  // tagged. "unattached" is the fallback: the handshake did not complete
  // and we cannot say why, which is exactly the state the diagnostics
  // panel tells the user to clear by force-closing and reopening the app.
  function recordPrivilegedFailure(err) {
    var state = classifyPrivilegedFailure(err) || "unattached";
    // Tag BEFORE recording so the record carries the same kind the caller
    // will see on the thrown error, not the untagged original.
    var tagged = privilegedFailure(err);
    recordPrivilegedState(state, tagged);
    return tagged;
  }

  function isPrivilegedNativeMethod(method) {
    return _PRIVILEGED_NATIVE_METHODS[method] === true;
  }

  function isRealmSessionMethod(method) {
    return _REALM_SESSION_METHODS[method] === true;
  }

  function closeNativeSessionRealm(reason) {
    if (_inIframe) return;
    _realmSession = null;
    _realmEstablishLease = null;
    _realmSessionGeneration++;
    _realmPreparations.forEach(function (cancel) { cancel(reason); });
    _realmPreparations.clear();
    _socialReceiptObservers = {};

    var pending = window.__usernodeBridge && window.__usernodeBridge.pending;
    if (!pending) return;
    Object.keys(pending).forEach(function (id) {
      var entry = pending[id];
      if (!entry || (entry.sessionBound !== true &&
          entry.establishment !== true && entry.preparation !== true)) return;
      delete pending[id];
      entry.reject(taggedNativeError(
        reason || "Native session request stopped because the session changed",
        "session-changed"
      ));
    });
  }

  // Identity publication dispatches this event synchronously before mutating
  // App.user. The closure is the sole writer of the opaque realm claim; no
  // public setter can reopen it.
  window.addEventListener(_REALM_CLOSE_EVENT, function () {
    closeNativeSessionRealm(
      "Native session request stopped because the session changed"
    );
  });

  // ── Configuration for QR/desktop mode ─────────────────────────────────
  // Apps call window.usernode.configure({ address: "ut1..." }) to set the
  // user's public key for getNodeAddress() in non-native environments.
  var _configuredAddress = null;

  window.usernode.configure = function configure(opts) {
    if (opts && typeof opts.address === "string" && opts.address.trim()) {
      _configuredAddress = opts.address.trim();
    }
  };

  // ── Auto-configure from iframe URL token ──────────────────────────────
  //
  // When a dapp is embedded inside a host that appends `?token=<JWT>` to
  // the iframe URL (e.g. Usernode Social Vibecoding's per-app iframes —
  // see social-vibecoding/server.js `/api/iframe-token`), the JWT carries
  // the signed-in user's linked `usernode_pubkey` as a claim. Decode it
  // here and seed `_configuredAddress` so `getNodeAddress()` returns the
  // linked address instead of the random `mockpk_*` fallback.
  //
  // No signature verification — the bridge doesn't have the host's
  // signing key, and we only use the claim to populate a display-level
  // identity (the "from" address for reads). Real wallet ops still go
  // through the native channel, iframe relay, or QR fallback, all of
  // which sign with material the bridge never sees. Treating an
  // unverified pubkey as authoritative for reads is safe; treating it
  // as authoritative for sends would not be — and we don't.
  (function autoConfigureFromIframeToken() {
    try {
      if (typeof location === "undefined" || !location.search) return;
      var params = new URLSearchParams(location.search);
      var token = params.get("token");
      if (!token) return;
      var parts = token.split(".");
      if (parts.length < 2) return;
      var payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (payload.length % 4) payload += "=";
      var decoded = JSON.parse(atob(payload));
      var pk = decoded && decoded.usernode_pubkey;
      if (typeof pk === "string" && pk.trim()) {
        _configuredAddress = pk.trim();
        console.log(_BRIDGE_TAG,
          "auto-configured address from iframe JWT (linked pubkey)");
      }
    } catch (_) { /* silently ignore parse errors — fall through to mock */ }
  })();

  // Shared promise bridge for native calls (Flutter resolves via
  // `window.__usernodeResolve(id, value, error[, errorInfo])`).
  //
  // `error` is, and stays, a plain STRING: every installed app build calls
  // this with three arguments and renders that message itself, so an object
  // there would surface as "[object Object]" on those builds. A build that
  // wants to say something machine-readable passes a FOURTH argument
  // `{ code: "privileged_frame_unauthorized" }` alongside the same English
  // sentence — older builds never pass it and JavaScript drops arguments a
  // function does not declare, so the channel is compatible both ways. The
  // code surfaces as `err.usernodeCode`; the vocabulary is the "Privileged
  // refusal codes" section of NATIVE-BRIDGE.md.
  window.__usernodeBridge = window.__usernodeBridge || { pending: {} };
  window.__usernodeResolve = function (id, value, error, errorInfo) {
    var entry = window.__usernodeBridge.pending[id];
    if (!entry) return;
    delete window.__usernodeBridge.pending[id];
    if (entry.sessionBound === true &&
        entry.realmSessionGeneration !== _realmSessionGeneration) {
      entry.reject(taggedNativeError(
        "Native session request stopped because the session changed",
        "session-changed"
      ));
      return;
    }
    if (error) {
      var err = new Error(error);
      var code = (errorInfo && typeof errorInfo.code === "string")
        ? errorInfo.code.trim() : "";
      if (code) err.usernodeCode = code;
      entry.reject(err);
    } else entry.resolve(value);
  };

  // Errors raised BY the bridge (as opposed to relayed from native) carry
  // a machine-readable `usernodeKind` so the chrome-read failure record
  // below can tell "the page cannot reach the app" from "the app said no"
  // without matching on message text. Native's own rejections carry no
  // tag and classify as "rejected".
  function taggedNativeError(message, kind) {
    var err = new Error(message);
    err.usernodeKind = kind;
    return err;
  }

  // A BFCache entry preserves this JavaScript realm and its pending Promises.
  // Native deliberately drops privileged realm-bound replies after the top
  // frame changes, so reject those calls as the page leaves instead of
  // restoring a Promise that can never receive its old response. Ordinary
  // embedded-dapp calls retain their existing lifecycle contract.
  window.addEventListener("pagehide", function () {
    closeNativeSessionRealm(
      "Usernode request was cancelled because the page changed"
    );
    _privilegedCapability = null;
    var pending = window.__usernodeBridge.pending;
    Object.keys(pending).forEach(function (id) {
      var entry = pending[id];
      if (!entry || entry.privileged !== true) return;
      delete pending[id];
      entry.reject(taggedNativeError(
        "Usernode request was cancelled because the page changed",
        "page-changed"
      ));
    });
  });

  // 15 s is well above the Flutter confirm-screen turnaround (single
  // digits of ms in the relay leg + however long the user takes to
  // approve), so a timeout firing means the parent never picked up the
  // request — surface it as an actual error instead of an infinite hang.
  var _RELAY_TIMEOUT_MS = 15000;

  function postNative(
    method, args, privilegedCapability, realmSessionClaim,
    realmSessionGeneration
  ) {
    if (realmSessionClaim &&
        (!_realmSession ||
         _realmSession.claim !== realmSessionClaim ||
         _realmSessionGeneration !== realmSessionGeneration)) {
      return Promise.reject(taggedNativeError(
        "Native session request stopped because the session changed",
        "session-changed"
      ));
    }
    var id = String(Date.now()) + "-" + Math.random().toString(16).slice(2);
    return new Promise(function (resolve, reject) {
      window.__usernodeBridge.pending[id] = {
        resolve: resolve,
        reject: reject,
        privileged: method === _PRIVILEGED_CAPABILITY_METHOD ||
          !!privilegedCapability,
        sessionBound: !!realmSessionClaim,
        establishment: method === "establishNativeSession",
        preparation: method === "prepareProvingParameters",
        realmSessionGeneration: realmSessionGeneration,
      };
      var payload = { method: method, id: id, args: args || {} };
      if (privilegedCapability) {
        payload.privilegedCapability = privilegedCapability;
      }
      if (realmSessionClaim) {
        payload.realmSessionClaim = realmSessionClaim;
      }
      console.log(_BRIDGE_TAG, "callNative", method, "id", id,
        "useIframeRelay=" + _useIframeRelay,
        "hasNativeChannel=" + _hasNativeChannel);
      if (_useIframeRelay) {
        var timer = setTimeout(function () {
          var entry = window.__usernodeBridge.pending[id];
          if (!entry) return;
          delete window.__usernodeBridge.pending[id];
          console.warn("[usernode-bridge] relay timeout for", method, "id", id);
          reject(taggedNativeError(
            "Usernode relay timed out (parent page never responded). " +
            "Reload the host page so it picks up the latest bridge.",
            "timeout"
          ));
        }, _RELAY_TIMEOUT_MS);
        // Wrap resolve/reject so the timeout is cleared on completion.
        var origEntry = window.__usernodeBridge.pending[id];
        window.__usernodeBridge.pending[id] = {
          resolve: function (v) { clearTimeout(timer); origEntry.resolve(v); },
          reject: function (e) { clearTimeout(timer); origEntry.reject(e); },
          privileged: origEntry.privileged,
          sessionBound: origEntry.sessionBound,
          establishment: origEntry.establishment,
          preparation: origEntry.preparation,
          realmSessionGeneration: origEntry.realmSessionGeneration,
        };
        try {
          console.log(_BRIDGE_TAG, "relay → parent:", method, "id", id);
          window.parent.postMessage(
            { __usernode_relay: "request", id: id, method: method, args: args || {} },
            "*"
          );
        } catch (err) {
          clearTimeout(timer);
          delete window.__usernodeBridge.pending[id];
          reject(err);
        }
        return;
      }
      if (_hasNativeChannel) {
        try {
          console.log(_BRIDGE_TAG, "→ Usernode.postMessage", method, "id", id);
          window.Usernode.postMessage(JSON.stringify(payload));
        } catch (err) {
          console.warn(_BRIDGE_TAG, "Usernode.postMessage threw:", err && err.message);
          delete window.__usernodeBridge.pending[id];
          reject(err);
        }
        return;
      }
      console.warn(_BRIDGE_TAG, "no transport for", method,
        "(useIframeRelay=false, hasNativeChannel=false) — rejecting");
      delete window.__usernodeBridge.pending[id];
      reject(taggedNativeError(
        "Usernode native bridge not available", "no-transport"
      ));
    });
  }

  function ensurePrivilegedCapability() {
    if (_inIframe) {
      return Promise.reject(recordPrivilegedFailure(taggedNativeError(
        "Privileged Usernode methods are only available to the top-level page",
        "no-transport"
      )));
    }
    if (_privilegedCapability) {
      return Promise.resolve(_privilegedCapability);
    }
    if (_privilegedCapabilitySupported === false) {
      return Promise.resolve(null);
    }
    if (_privilegedCapabilityPromise) return _privilegedCapabilityPromise;

    var attempt = window.usernode.getBridgeInfo().then(function (info) {
      var capabilities = info && info.capabilities;
      // A DEGRADED probe (timeout / native error inside the app) is "don't
      // know", not "this build predates the privileged handshake" — the two
      // used to be the same `{ version: 0, capabilities: [] }` value, so one
      // unlucky 4s probe during a cold start latched `supported = false` and
      // every privileged call for the rest of the document went unsigned,
      // which a hardened build refuses (issue #978). Fail THIS attempt
      // closed and leave the latch unset so the next call re-probes — the
      // same discipline NativeChrome.prepareWebLogout() already applies to
      // its cached probe.
      if (info && info.degraded === true) {
        throw taggedNativeError(
          "Native bridge probe was inconclusive", "probe-inconclusive"
        );
      }
      var supported = Array.isArray(capabilities) &&
        capabilities.indexOf("privilegedBridgeCapability") !== -1;
      _privilegedCapabilitySupported = supported;
      if (!supported) {
        recordPrivilegedState("unsupported", null);
        return null;
      }
      return postNative(_PRIVILEGED_CAPABILITY_METHOD, {}).then(function (token) {
        if (typeof token !== "string" || !token) {
          throw new Error("Native bridge returned an invalid privileged capability");
        }
        _privilegedCapability = token;
        recordPrivilegedState("ready", null);
        return token;
      });
    });

    _privilegedCapabilityPromise = attempt.then(
      function (token) {
        _privilegedCapabilityPromise = null;
        return token;
      },
      function (err) {
        _privilegedCapabilityPromise = null;
        throw recordPrivilegedFailure(err);
      }
    );
    return _privilegedCapabilityPromise;
  }

  function callNative(method, args) {
    var generation = _realmSessionGeneration;
    var needsRealmSession = isRealmSessionMethod(method);
    var needsRootCapability = isPrivilegedNativeMethod(method) ||
      (!_inIframe && needsRealmSession);
    var realmSession = (!_inIframe && needsRealmSession)
      ? _realmSession : null;
    if (!_inIframe && needsRealmSession && !realmSession) {
      return Promise.reject(taggedNativeError(
        "Native session is not established for this page",
        "native-session-closed"
      ));
    }
    if (!needsRootCapability) {
      return postNative(
        method, args, null,
        realmSession && realmSession.claim,
        realmSession && realmSession.generation
      );
    }
    return ensurePrivilegedCapability().then(function (capability) {
      if (method === "prepareProvingParameters" &&
          generation !== _realmSessionGeneration) {
        throw taggedNativeError(
          "Native session changed during preparation", "session-changed"
        );
      }
      return postNative(
        method, args, capability,
        realmSession && realmSession.claim,
        realmSession && realmSession.generation
      ).catch(function (err) {
        // A full navigation replaces this JS realm. This path covers a
        // blocked/revoked navigation that leaves the old document alive:
        // discard its stale token so a later action can bootstrap again.
        if (capability && _privilegedCapability === capability) {
          _privilegedCapability = null;
        }
        // Only a REFUSAL re-classifies the handshake. A method that ran
        // and failed is the app answering us, and stays "rejected".
        var state = classifyPrivilegedFailure(err);
        if (!state) throw err;
        var tagged = privilegedFailure(err);
        recordPrivilegedState(state, tagged);
        throw tagged;
      });
    });
  }

  // ── Iframe-relay client: discover parent + receive responses ──────────
  //
  // When loaded inside a cross-origin iframe, kick off a `discover`
  // handshake with the parent. The parent's bridge replies with
  // `discover-ack` only if it has access to `window.Usernode`. On ack we
  // flip `_useIframeRelay = true` and update `window.usernode.isNative`
  // so subsequent dispatchers (`sendTransaction`, `signMessage`, etc.)
  // route through the relay. With no ack we leave native off and the
  // dapp falls through to its regular QR / mock paths.
  //
  // The same listener also funnels relayed responses
  //   { __usernode_relay: "response", id, value, error }
  // into the existing `__usernodeResolve` plumbing so the rest of the
  // bridge does not need to know about the relay path.
  if (_inIframe && !_hasNativeChannel) {
    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data) return;
      if (data.__usernode_relay === "discover-ack") {
        if (!_useIframeRelay) {
          console.log(_BRIDGE_TAG, "iframe relay activated (parent ack received)");
          _useIframeRelay = true;
          window.usernode.isNative = true;
        }
        return;
      }
      if (data.__usernode_relay === "response") {
        console.log(_BRIDGE_TAG, "relay ← parent response id", data.id);
        window.__usernodeResolve(data.id, data.value, data.error);
      }
    });
    try {
      console.log(_BRIDGE_TAG, "sending discover ping to parent");
      window.parent.postMessage({ __usernode_relay: "discover" }, "*");
    } catch (_) { /* parent unreachable, stay non-native */ }
  }

  // ── Iframe-relay server: forward child-iframe requests to native ──────
  //
  // When this bridge runs in the top frame and the native channel is
  // available, respond to `discover` pings with a `discover-ack`, and
  // forward `request` payloads straight through to the Flutter JS
  // channel. This deliberately bypasses the parent page's own dispatch
  // wrappers (mock detection, QR fallback) — the iframe already runs
  // its own copy of this bridge and is responsible for those decisions
  // in its own origin. The parent only relays raw Usernode.postMessage
  // payloads, which keeps cross-origin behaviour predictable.
  //
  // WHO may use it. A relayed call runs with THIS frame's native session,
  // so the phone treats it as the platform asking. Only the production app
  // frames the platform shell owns qualify. A staging preview (code nobody
  // has voted in), the landing viewer, and any page an app nests inside its
  // own frame do not. This bridge cannot see the shell's frames, so the
  // shell publishes a lookup, `window.__usernodeAppFrameFor(source)`
  // (frontend/src/features/app-frame/mount.ts), that answers
  // `{ slug, name, origin, mounted }` for one of its production app frames
  // and null for anything else. A top frame without that lookup (any page
  // that is not the platform shell) relays nothing at all.
  //
  //   * `discover` is acked only for such a frame, and the app it belongs
  //     to is recorded against that frame (`_relayBoundApps`).
  //   * `request` is forwarded only from a frame bound that way, only while
  //     the app is the mounted one (a hidden, kept-alive app cannot raise
  //     the wallet over another screen, the same rule every other shell
  //     relay applies), and it carries `relayApp: { slug, name }` so native
  //     can say which app is asking.
  //   * A frame the shell does not own gets NO reply, to `discover` or to
  //     `request`. Any reply, an error included, would tell an arbitrary
  //     page that it is running inside the phone app with a wallet behind
  //     it. A real bridge never sends `request` without an ack, so the only
  //     thing dropped silently is a hand-made request; the frame sees what
  //     it would see in a desktop browser.
  //
  // The origin is part of the match. An app frame that has been navigated
  // to another site keeps its window object but not its origin, and that
  // other site is not the app.
  var _RELAY_APP_LOOKUP = "__usernodeAppFrameFor";
  var _relayBoundApps = typeof WeakMap === "function" ? new WeakMap() : null;
  var _RELAY_SIGN_REFUSED = "Signing from inside apps isn't available yet";
  var _RELAY_APP_HIDDEN = "This app is in the background. Open it to continue.";
  var _RELAY_APP_UNBOUND = "Reload this app to continue.";

  function relayAppFor(source, origin) {
    var lookup = window[_RELAY_APP_LOOKUP];
    if (typeof lookup !== "function" || !source) return null;
    var app = null;
    try { app = lookup(source); } catch (_) { return null; }
    if (!app || typeof app !== "object") return null;
    if (typeof app.slug !== "string" || !app.slug) return null;
    if (typeof app.origin !== "string" || !app.origin ||
        typeof origin !== "string" || app.origin !== origin) {
      return null;
    }
    return {
      slug: app.slug,
      name: (typeof app.name === "string" && app.name.trim())
        ? app.name.trim() : app.slug,
      mounted: app.mounted === true,
    };
  }

  if (_hasNativeChannel) {
    console.log(_BRIDGE_TAG, "native channel available, relay listener installed");
    window.addEventListener("message", function (e) {
      var data = e.data;
      if (!data || !e.source) return;
      var kind = data.__usernode_relay;
      if (kind !== "discover" && kind !== "request") return;
      var origin = e.origin;
      var source = e.source;
      var relayApp = relayAppFor(source, origin);
      if (!relayApp) {
        console.warn(_BRIDGE_TAG, "ignoring relay", kind,
          "from a frame that is not an app the shell owns", origin);
        return;
      }
      if (kind === "discover") {
        if (_relayBoundApps) _relayBoundApps.set(source, relayApp.slug);
        console.log(_BRIDGE_TAG, "← discover from", relayApp.slug, origin,
          "→ acking");
        try {
          source.postMessage({ __usernode_relay: "discover-ack" }, origin);
        } catch (_) { /* iframe gone, ignore */ }
        return;
      }
      var origId = data.id;
      function reply(value, error) {
        try {
          source.postMessage(
            { __usernode_relay: "response", id: origId, value: value, error: error },
            origin
          );
        } catch (_) { /* iframe gone, ignore */ }
      }
      // The frame is the app's own, so an error here tells it nothing new.
      if (_relayBoundApps && _relayBoundApps.get(source) !== relayApp.slug) {
        console.warn(_BRIDGE_TAG, "refusing relay from an app frame",
          "that never connected", relayApp.slug, data.method);
        reply(null, _RELAY_APP_UNBOUND);
        return;
      }
      if (!relayApp.mounted) {
        console.warn(_BRIDGE_TAG, "refusing relay from a hidden app",
          relayApp.slug, data.method);
        reply(null, _RELAY_APP_HIDDEN);
        return;
      }
      // The native capability is delivered only into this top-frame JS
      // realm. Never let a child bootstrap it or ask the parent to exercise
      // a privileged method on its behalf; non-privileged dapp methods keep
      // using the relay below.
      if (data.method === _PRIVILEGED_CAPABILITY_METHOD ||
          isPrivilegedNativeMethod(data.method)) {
        console.warn(_BRIDGE_TAG, "refusing privileged relay", data.method,
          "from child iframe", origin);
        reply(null,
          "Privileged Usernode methods are only available to the top-level page");
        return;
      }
      // The phone's signing sheet names the platform, not the app, so a
      // signature an app asks for would be one the person thinks they are
      // giving Homeroom. Refused here until native can name the app; the
      // message is written for the app to show as it is.
      if (data.method === "signMessage") {
        console.warn(_BRIDGE_TAG, "refusing relayed signMessage from",
          relayApp.slug);
        reply(null, _RELAY_SIGN_REFUSED);
        return;
      }
      if (isRealmSessionMethod(data.method) && !_realmSession) {
        console.warn(_BRIDGE_TAG, "refusing session relay while closed",
          data.method, "from child iframe", origin);
        reply(null, "Native session is not established for this page");
        return;
      }
      var nativeArgs = data.args || {};
      if (data.method === "submitTransaction") {
        try {
          nativeArgs = requireExactTransactionSubmissionRequest(nativeArgs);
        } catch (err) {
          reply(null, (err && err.message) || String(err));
          return;
        }
      }
      var relayReceiptClaim = data.method === "submitTransaction"
        ? claimSocialReceiptAdmission() : null;
      if (data.method === "submitTransaction" && !relayReceiptClaim) {
        reply(null, "Native session is not established for this page");
        return;
      }
      var relayRealmSession = isRealmSessionMethod(data.method)
        ? _realmSession : null;
      if (relayRealmSession && !_privilegedCapability) {
        reply(null, "Native root authority is not available for this session");
        return;
      }
      var relayRealmGeneration = relayRealmSession
        ? relayRealmSession.generation : null;
      var nativeId = "relay-" + String(Date.now()) + "-" +
        Math.random().toString(16).slice(2);
      console.log(_BRIDGE_TAG, "← relay request", data.method,
        "from", relayApp.slug, "id", origId, "→ native id", nativeId);
      window.__usernodeBridge.pending[nativeId] = {
        resolve: function (v) {
          console.log(_BRIDGE_TAG, "native resolve →", nativeId);
          if (data.method !== "submitTransaction") {
            reply(v, null);
            return;
          }
          var accepted;
          try {
            accepted = requireExactTransactionSubmissionResult(v);
          } catch (err) {
            reply(null, (err && err.message) || String(err));
            return;
          }
          try {
            requireSocialReceiptAdmission(relayReceiptClaim);
            var receipt = recordSocialTransactionReceipt(
              nativeArgs, accepted, null, relayReceiptClaim
            );
            if (relayReceiptClaim.storageOwner) {
              observeSocialTransactionReceipt(
                receipt, null, relayReceiptClaim
              ).catch(function () {
                // One bounded observer owns this attempt. An outage leaves
                // the authenticated Social receipt pending.
              });
            }
            reply(accepted, null);
          } catch (err) {
            reply(null, (err && err.message) || String(err));
          }
        },
        reject: function (err) {
          console.log(_BRIDGE_TAG, "native reject →", nativeId, err);
          reply(null, (err && err.message) || String(err));
        },
        sessionBound: !!relayRealmSession,
        realmSessionGeneration: relayRealmGeneration,
      };
      try {
        // `relayApp` rides beside `args`, never inside it: native checks
        // `args` field by field, and a confirm sheet that can name the app
        // ("<App> wants to send") reads it from here.
        var relayPayload = {
          method: data.method,
          id: nativeId,
          args: nativeArgs,
          relayApp: { slug: relayApp.slug, name: relayApp.name },
        };
        if (relayRealmSession) {
          relayPayload.privilegedCapability = _privilegedCapability;
          relayPayload.realmSessionClaim = relayRealmSession.claim;
        }
        window.Usernode.postMessage(JSON.stringify(relayPayload));
      } catch (err) {
        delete window.__usernodeBridge.pending[nativeId];
        reply(null, (err && err.message) || String(err));
      }
    });
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function normalizeTransactionsResponse(resp) {
    if (Array.isArray(resp)) return resp;
    if (!resp || typeof resp !== "object") return [];
    if (Array.isArray(resp.items)) return resp.items;
    if (Array.isArray(resp.transactions)) return resp.transactions;
    if (resp.data && Array.isArray(resp.data.items)) return resp.data.items;
    return [];
  }

  function attachMatchedTx(sendResult, matchedTx) {
    if (!matchedTx) return sendResult;
    if (sendResult == null) return { queued: true, tx: matchedTx };
    if (typeof sendResult !== "object") return sendResult;
    if (sendResult.tx) return sendResult;
    sendResult.tx = matchedTx;
    return sendResult;
  }

  function extractTxId(sendResult) {
    if (!sendResult) return null;
    var candidates = [];
    if (typeof sendResult === "string") candidates.push(sendResult);
    if (typeof sendResult === "object") {
      candidates.push(
        sendResult.tx_id,
        sendResult.txid,
        sendResult.txId,
        sendResult.hash,
        sendResult.tx_hash,
        sendResult.txHash,
        sendResult.id
      );
      if (sendResult.tx && typeof sendResult.tx === "object") {
        candidates.push(
          sendResult.tx.tx_id,
          sendResult.tx.id,
          sendResult.tx.txid,
          sendResult.tx.txId,
          sendResult.tx.hash,
          sendResult.tx.tx_hash,
          sendResult.tx.txHash
        );
      }
    }
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    return null;
  }

  function extractTxTimestampMs(tx) {
    if (!tx || typeof tx !== "object") return null;
    var candidates = [
      tx.timestamp_ms,
      tx.created_at,
      tx.createdAt,
      tx.timestamp,
      tx.time,
      tx.seen_at,
      tx.seenAt,
    ];
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (typeof v === "number" && Number.isFinite(v)) {
        return v < 10000000000 ? v * 1000 : v;
      }
      if (typeof v === "string" && v.trim()) {
        var t = Date.parse(v);
        if (!Number.isNaN(t)) return t;
      }
    }
    return null;
  }

  function pickFirst(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      if (obj[keys[i]] != null) return obj[keys[i]];
    }
    return null;
  }

  // ── Social-owned transaction receipts ─────────────────────────────────
  //
  // Native owns one operation only: submit an admitted transaction and return
  // its authoritative id. Social owns everything after that boundary — the
  // session-keyed receipt, explorer observation, persistence and presentation.
  // No acknowledgement or receipt state is written back into Flutter.
  var _SOCIAL_RECEIPT_STORAGE_PREFIX = "usernode:social-receipts:v1:";
  var _SOCIAL_RECEIPT_LIMIT = 50;
  var _SOCIAL_RECEIPT_OBSERVATION_TIMEOUT_MS = 180000;
  var _SOCIAL_RECEIPT_MAX_POLL_INTERVAL_MS = 30000;
  var _socialReceiptObservers = {};
  var _socialExplorerChainPromise = null;

  function requirePlainObject(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(label + " must be an object");
    }
    return value;
  }

  function requireExactTransactionSubmissionRequest(value) {
    var request = requirePlainObject(value, "submitTransaction request");
    var keys = Object.keys(request).sort();
    var allowed = ["amount", "confirmation", "destinationPubkey", "memo"];
    for (var i = 0; i < keys.length; i++) {
      if (allowed.indexOf(keys[i]) === -1) {
        throw new Error("submitTransaction request has unknown field " + keys[i]);
      }
    }
    if (typeof request.destinationPubkey !== "string" ||
        !request.destinationPubkey.trim()) {
      throw new Error("submitTransaction destinationPubkey must be a non-empty string");
    }
    if (!Number.isSafeInteger(request.amount) || request.amount <= 0) {
      throw new Error("submitTransaction amount must be a positive safe integer");
    }
    if (typeof request.memo !== "string") {
      throw new Error("submitTransaction memo must be a string");
    }
    var exact = {
      destinationPubkey: request.destinationPubkey.trim(),
      amount: request.amount,
      memo: request.memo,
    };
    if (request.confirmation != null) {
      var confirmation = requirePlainObject(
        request.confirmation, "submitTransaction confirmation"
      );
      var confirmationKeys = Object.keys(confirmation).sort();
      for (var j = 0; j < confirmationKeys.length; j++) {
        if (["subtitle", "title"].indexOf(confirmationKeys[j]) === -1) {
          throw new Error(
            "submitTransaction confirmation has unknown field " +
            confirmationKeys[j]
          );
        }
      }
      var exactConfirmation = {};
      if (confirmation.title != null) {
        if (typeof confirmation.title !== "string") {
          throw new Error("submitTransaction confirmation.title must be a string");
        }
        exactConfirmation.title = confirmation.title;
      }
      if (confirmation.subtitle != null) {
        if (typeof confirmation.subtitle !== "string") {
          throw new Error("submitTransaction confirmation.subtitle must be a string");
        }
        exactConfirmation.subtitle = confirmation.subtitle;
      }
      exact.confirmation = exactConfirmation;
    }
    return exact;
  }

  function transactionSubmissionRequest(destinationPubkey, amount, memo, opts) {
    var request = {
      destinationPubkey: destinationPubkey,
      amount: amount,
      memo: memo == null ? "" : String(memo),
    };
    if (opts && (opts.confirmTitle != null || opts.confirmSubtitle != null)) {
      request.confirmation = {};
      if (opts.confirmTitle != null) request.confirmation.title = opts.confirmTitle;
      if (opts.confirmSubtitle != null) {
        request.confirmation.subtitle = opts.confirmSubtitle;
      }
    }
    return requireExactTransactionSubmissionRequest(request);
  }

  function requireExactTransactionSubmissionResult(value) {
    var result = requirePlainObject(value, "submitTransaction result");
    var keys = Object.keys(result);
    if (keys.length !== 1 || keys[0] !== "txId") {
      throw new Error("submitTransaction result must contain only txId");
    }
    if (typeof result.txId !== "string" || !result.txId ||
        result.txId !== result.txId.trim()) {
      throw new Error(
        "submitTransaction result txId must be a canonical non-empty string"
      );
    }
    return { txId: result.txId };
  }

  function requireNativeTransactionSubmissionCapability() {
    if (!_inIframe && !_realmSession) {
      return Promise.reject(new Error(
        "Native session is not established for this page"
      ));
    }
    return window.usernode.getBridgeInfo().then(function (info) {
      if (!info || info.degraded === true) {
        throw new Error("Could not verify native transaction submission support");
      }
      var capabilities = Array.isArray(info.capabilities)
        ? info.capabilities : [];
      if (capabilities.indexOf("submitTransaction") === -1) {
        throw new Error("submitTransaction is not supported by this app build");
      }
    });
  }

  // App.user.id scopes product storage only. Admission comes from the private
  // top-frame gate generation below; a localStorage key is never authority.
  function socialReceiptStorageOwner() {
    var app = window.App;
    var user = app && app.user;
    if (!user || user.id == null) return null;
    var id = String(user.id).trim();
    return id ? "user:" + id : null;
  }

  function claimSocialReceiptAdmission() {
    if (_inIframe || !_realmSession) return null;
    return {
      generation: _realmSessionGeneration,
      storageOwner: socialReceiptStorageOwner(),
    };
  }

  function socialReceiptClaimAdmitted(claim) {
    return !!claim && !_inIframe && !!_realmSession &&
      claim.generation === _realmSessionGeneration &&
      claim.storageOwner === socialReceiptStorageOwner();
  }

  function requireSocialReceiptAdmission(claim) {
    if (!socialReceiptClaimAdmitted(claim)) {
      throw new Error(
        "Transaction operation stopped because the session changed"
      );
    }
    return claim;
  }

  function socialReceiptStorageKey(owner) {
    return _SOCIAL_RECEIPT_STORAGE_PREFIX + encodeURIComponent(owner);
  }

  function readSocialTransactionReceipts(owner) {
    if (!owner) return [];
    try {
      var raw = window.localStorage.getItem(socialReceiptStorageKey(owner));
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (receipt) {
        return receipt && typeof receipt === "object" &&
          typeof receipt.txId === "string" && receipt.txId.trim() &&
          typeof receipt.destinationPubkey === "string" &&
          Number.isSafeInteger(receipt.amount) && receipt.amount > 0 &&
          typeof receipt.memo === "string" &&
          typeof receipt.submittedAt === "number";
      }).slice(0, _SOCIAL_RECEIPT_LIMIT);
    } catch (_) {
      return [];
    }
  }

  function publishSocialTransactionReceipts(claim, receipts) {
    if (!socialReceiptClaimAdmitted(claim) || !claim.storageOwner) return;
    try {
      window.dispatchEvent(new CustomEvent(
        "usernode:transaction-receipts-changed",
        { detail: { items: receipts.map(function (item) {
          return Object.assign({}, item);
        }) } }
      ));
    } catch (_) { /* a non-browser bridge host has no CustomEvent */ }
  }

  function writeSocialTransactionReceipts(claim, receipts) {
    if (!socialReceiptClaimAdmitted(claim) || !claim.storageOwner) return false;
    var bounded = receipts.slice(0, _SOCIAL_RECEIPT_LIMIT);
    try {
      window.localStorage.setItem(
        socialReceiptStorageKey(claim.storageOwner), JSON.stringify(bounded)
      );
    } catch (_) {
      return false;
    }
    publishSocialTransactionReceipts(claim, bounded);
    return true;
  }

  function socialExplorerChainId() {
    if (_socialExplorerChainPromise) return _socialExplorerChainPromise;
    _socialExplorerChainPromise = fetch("/explorer-api/active_chain", {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    }).then(function (response) {
      if (!response.ok) {
        throw new Error("Explorer chain lookup failed (" + response.status + ")");
      }
      return response.json();
    }).then(function (body) {
      var id = body && typeof body.chain_id === "string"
        ? body.chain_id.trim() : "";
      if (!id) throw new Error("Explorer returned no chain_id");
      return id;
    }).catch(function (err) {
      _socialExplorerChainPromise = null;
      throw err;
    });
    return _socialExplorerChainPromise;
  }

  function fetchSocialTransactionPage(query, claim) {
    try {
      requireSocialReceiptAdmission(claim);
    } catch (err) {
      return Promise.reject(err);
    }
    return socialExplorerChainId().then(function (chainId) {
      requireSocialReceiptAdmission(claim);
      return fetch(
        "/explorer-api/" + encodeURIComponent(chainId) + "/transactions",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify(query || {}),
        }
      );
    }).then(function (response) {
      requireSocialReceiptAdmission(claim);
      if (!response.ok) {
        throw new Error("Explorer transaction lookup failed (" + response.status + ")");
      }
      return response.json();
    }).then(function (body) {
      requireSocialReceiptAdmission(claim);
      return body;
    }).catch(function (err) {
      if (!socialReceiptClaimAdmitted(claim)) {
        throw new Error(
          "Transaction observation stopped because the session changed"
        );
      }
      // Explorer outages are not transaction failures. Return an empty page so
      // the existing bounded inclusion waiter retries until its timeout.
      return { items: [] };
    });
  }

  function confirmSocialTransactionReceipt(claim, receipt, transaction) {
    requireSocialReceiptAdmission(claim);
    if (!claim.storageOwner) return;
    var receipts = readSocialTransactionReceipts(claim.storageOwner);
    for (var i = 0; i < receipts.length; i++) {
      if (receipts[i].txId !== receipt.txId) continue;
      var height = transaction && transaction.block_height;
      var timestamp = transaction &&
        (transaction.timestamp_ms != null
          ? transaction.timestamp_ms : transaction.block_timestamp_ms);
      receipts[i] = Object.assign({}, receipts[i], {
        status: "confirmed",
        confirmedAt: Date.now(),
        blockHeight: typeof height === "number" ? height : null,
        blockTimestampMs: typeof timestamp === "number" ? timestamp : null,
      });
      writeSocialTransactionReceipts(claim, receipts);
      return;
    }
  }

  function observeSocialTransactionReceipt(receipt, opts, claim) {
    try {
      requireSocialReceiptAdmission(claim);
    } catch (err) {
      return Promise.reject(err);
    }
    var key = String(claim.generation) + ":" +
      (claim.storageOwner || "anonymous") + ":" + receipt.txId;
    if (_socialReceiptObservers[key]) return _socialReceiptObservers[key];
    var requestedTimeout = opts && Number.isFinite(opts.timeoutMs) &&
      opts.timeoutMs > 0 ? opts.timeoutMs : _SOCIAL_RECEIPT_OBSERVATION_TIMEOUT_MS;
    var requestedPollInterval = opts && Number.isFinite(opts.pollIntervalMs) &&
      opts.pollIntervalMs > 0 ? opts.pollIntervalMs : 3000;
    var observerOpts = Object.assign({}, opts || {}, {
      forcePolling: true,
      timeoutMs: Math.min(
        requestedTimeout, _SOCIAL_RECEIPT_OBSERVATION_TIMEOUT_MS
      ),
      pollIntervalMs: Math.min(
        requestedPollInterval, _SOCIAL_RECEIPT_MAX_POLL_INTERVAL_MS
      ),
      limit: 1,
      socialExplorer: true,
      socialReceiptClaim: claim,
      filterOptions: {
        tx_id: receipt.txId,
      },
    });
    delete observerOpts.serverCacheUrl;
    var run = waitForTransactionVisible({
      txId: receipt.txId,
      requireExactTxId: true,
    }, observerOpts).then(
      function (matched) {
        delete _socialReceiptObservers[key];
        requireSocialReceiptAdmission(claim);
        confirmSocialTransactionReceipt(claim, receipt, matched);
        return matched;
      },
      function (err) {
        delete _socialReceiptObservers[key];
        throw err;
      }
    );
    _socialReceiptObservers[key] = run;
    return run;
  }

  function recordSocialTransactionReceipt(request, result, fromPubkey, claim) {
    requireSocialReceiptAdmission(claim);
    var exactRequest = requireExactTransactionSubmissionRequest(request);
    var exactResult = requireExactTransactionSubmissionResult(result);
    var receipt = {
      txId: exactResult.txId,
      destinationPubkey: exactRequest.destinationPubkey,
      fromPubkey: typeof fromPubkey === "string" && fromPubkey.trim()
        ? fromPubkey.trim() : null,
      amount: exactRequest.amount,
      memo: exactRequest.memo,
      submittedAt: Date.now(),
      status: "submitted",
      confirmedAt: null,
      blockHeight: null,
      blockTimestampMs: null,
    };
    if (claim.storageOwner) {
      var receipts = readSocialTransactionReceipts(
        claim.storageOwner
      ).filter(function (item) {
        return item.txId !== receipt.txId;
      });
      receipts.unshift(receipt);
      writeSocialTransactionReceipts(claim, receipts);
    }
    return receipt;
  }

  window.usernode.getTransactionReceipts = function (options) {
    var claim = claimSocialReceiptAdmission();
    var receipts = claim && claim.storageOwner
      ? readSocialTransactionReceipts(claim.storageOwner) : [];
    if (options && options.observePending === true && claim) {
      receipts.forEach(function (receipt) {
        if (receipt.status === "confirmed") return;
        observeSocialTransactionReceipt(receipt, null, claim).catch(
          function () {
            // Explicit product entry points may start one new bounded attempt.
          }
        );
      });
    }
    return Promise.resolve({ items: receipts.map(function (item) {
      return Object.assign({}, item);
    }) });
  };

  function txMatches(tx, expected) {
    if (!tx || typeof tx !== "object") return false;
    if (!expected || typeof expected !== "object") return false;

    if (expected.txId) {
      var txIdCandidates = [
        tx.id, tx.txid, tx.txId, tx.tx_id, tx.hash, tx.tx_hash, tx.txHash,
      ]
        .filter(function (v) { return typeof v === "string"; })
        .map(function (v) {
          return expected.requireExactTxId === true ? v : v.trim();
        })
        .filter(Boolean);
      if (txIdCandidates.indexOf(expected.txId) >= 0) return true;
      if (expected.requireExactTxId === true) return false;
    }

    if (typeof expected.minCreatedAtMs === "number") {
      var txTime = extractTxTimestampMs(tx);
      if (typeof txTime === "number") {
        var SKEW_MS = 5000;
        if (txTime < expected.minCreatedAtMs - SKEW_MS) return false;
      }
    }

    if (expected.memo != null) {
      var memo = tx.memo == null ? null : String(tx.memo);
      if (memo !== expected.memo) return false;
    }
    if (expected.destination_pubkey != null) {
      var raw = pickFirst(tx, ["destination_pubkey", "destination", "to"]);
      var dest = raw == null ? null : String(raw);
      if (dest !== expected.destination_pubkey) return false;
    }
    if (expected.from_pubkey != null) {
      var raw2 = pickFirst(tx, ["from_pubkey", "source", "from"]);
      var from = raw2 == null ? null : String(raw2);
      if (from !== expected.from_pubkey) return false;
    }
    return true;
  }

  // ── Inclusion transports ──────────────────────────────────────────────
  //
  // Dapps can set window.usernode.serverCacheUrl to their server-side
  // createAppStateCache mount. The bridge then confirms sends against that
  // sidecar-fed cache instead of each client polling the explorer directly.
  function _serverCacheUrl(opts) {
    if (opts && typeof opts.serverCacheUrl === "string" && opts.serverCacheUrl) {
      return opts.serverCacheUrl;
    }
    var u = window.usernode && window.usernode.serverCacheUrl;
    return typeof u === "string" && u ? u : null;
  }

  function _fetchInclusionPage(query, opts) {
    if (opts && opts.socialExplorer === true) {
      return fetchSocialTransactionPage(query, opts.socialReceiptClaim);
    }
    var base = _serverCacheUrl(opts);
    if (!base) return window.getTransactions(query);
    return fetch(base + "/getTransactions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(query || {}),
      credentials: "same-origin",
    }).then(function (resp) {
      if (!resp.ok) {
        return resp.text().then(function (text) {
          throw new Error(
            "server-cache getTransactions failed (" + resp.status + "): " + text
          );
        });
      }
      return resp.json();
    });
  }

  function _ensureClientId() {
    if (window.usernode && window.usernode._clientId) {
      return window.usernode._clientId;
    }
    var id = randomHex(8);
    window.usernode = window.usernode || {};
    window.usernode._clientId = id;
    return id;
  }

  function waitForTransactionVisible(expected, opts) {
    var timeoutMs =
      opts && typeof opts.timeoutMs === "number" ? opts.timeoutMs : 180000;

    var sseAvailable =
      _serverCacheUrl(opts) &&
      typeof window.EventSource !== "undefined" &&
      !(opts && opts.forcePolling);

    if (!sseAvailable) {
      return _waitViaPolling(expected, opts);
    }

    return _waitViaSse(expected, timeoutMs, opts).then(
      function (matched) {
        return matched;
      },
      function (err) {
        if (err && err._fallbackToPolling) {
          console.log(
            "[usernode-bridge] SSE waitForTx failed (" + err.reason +
            "), falling back to polling"
          );
          return _waitViaPolling(expected, opts);
        }
        return Promise.reject(err);
      }
    );
  }

  function _waitViaSse(expected, timeoutMs, opts) {
    return new Promise(function (resolve, reject) {
      var clientId = _ensureClientId();
      var params = new URLSearchParams();
      if (expected.from_pubkey) params.set("sender", expected.from_pubkey);
      if (expected.destination_pubkey)
        params.set("recipient", expected.destination_pubkey);
      if (expected.memo != null) params.set("memo", expected.memo);
      if (expected.txId) params.set("txId", expected.txId);
      if (typeof expected.minCreatedAtMs === "number")
        params.set("minCreatedAtMs", String(expected.minCreatedAtMs));
      params.set("timeoutMs", String(timeoutMs));
      params.set("clientId", clientId);

      var url = _serverCacheUrl(opts) + "/waitForTx?" + params.toString();
      var startedAt = Date.now();
      var es;
      try {
        es = new EventSource(url, { withCredentials: false });
      } catch (e) {
        var initErr = new Error("EventSource constructor failed: " + e.message);
        initErr._fallbackToPolling = true;
        initErr.reason = "constructor-failed";
        return reject(initErr);
      }

      var receivedMessage = false;
      var settled = false;

      function settle(fn) {
        if (settled) return;
        settled = true;
        try { es.close(); } catch (_) {}
        fn();
      }

      es.addEventListener("matched", function (e) {
        receivedMessage = true;
        var tx = null;
        try { tx = JSON.parse(e.data); } catch (_) {}
        settle(function () {
          console.log(
            "[usernode-bridge] tx matched via SSE in " +
            (Date.now() - startedAt) + "ms"
          );
          resolve(tx);
        });
      });

      es.addEventListener("timeout", function () {
        receivedMessage = true;
        settle(function () {
          var details = [
            expected.txId ? "txId=" + expected.txId : null,
            expected.memo != null ? "memo=" + expected.memo : null,
          ].filter(Boolean).join(", ");
          var err = new Error(
            "Timed out waiting for transaction to appear (" + timeoutMs +
            "ms via server-cache SSE" + (details ? ", " + details : "") + ")"
          );
          reject(err);
        });
      });

      es.onerror = function () {
        if (settled) return;
        if (receivedMessage) return;
        settle(function () {
          var err = new Error("SSE connection error");
          err._fallbackToPolling = true;
          err.reason = "connection-error";
          reject(err);
        });
      };
    });
  }

  function _openPassiveSseTelemetry(expected, opts) {
    if (opts && opts.forcePolling) return;
    if (!_serverCacheUrl(opts)) return;
    if (typeof window.EventSource === "undefined") return;

    var hasNarrowing = !!(
      (expected.txId) ||
      (expected.from_pubkey) ||
      (expected.destination_pubkey) ||
      (expected.memo != null)
    );
    if (!hasNarrowing) return;

    var timeoutMs =
      opts && typeof opts.timeoutMs === "number" ? opts.timeoutMs : 180000;
    var clientId = _ensureClientId();

    var params = new URLSearchParams();
    if (expected.from_pubkey) params.set("sender", expected.from_pubkey);
    if (expected.destination_pubkey)
      params.set("recipient", expected.destination_pubkey);
    if (expected.memo != null) params.set("memo", expected.memo);
    if (expected.txId) params.set("txId", expected.txId);
    if (typeof expected.minCreatedAtMs === "number")
      params.set("minCreatedAtMs", String(expected.minCreatedAtMs));
    params.set("timeoutMs", String(timeoutMs));
    params.set("clientId", clientId);

    var url = _serverCacheUrl(opts) + "/waitForTx?" + params.toString();
    var es;
    try { es = new EventSource(url, { withCredentials: false }); }
    catch (_) { return; }

    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      try { es.close(); } catch (_) {}
    }
    es.addEventListener("matched", close);
    es.addEventListener("timeout", close);
    es.onerror = close;
  }

  function _waitViaPolling(expected, opts) {
    var timeoutMs =
      opts && typeof opts.timeoutMs === "number" ? opts.timeoutMs : 180000;
    var pollIntervalMs =
      opts && typeof opts.pollIntervalMs === "number" ? opts.pollIntervalMs : 750;
    var limit = opts && typeof opts.limit === "number" ? opts.limit : 50;
    var filterOptions =
      (opts && opts.filterOptions && typeof opts.filterOptions === "object"
        ? opts.filterOptions
        : null) || {};

    var query = Object.assign({ limit: limit }, filterOptions);
    if (expected.from_pubkey && !query.sender && !query.account) {
      query.sender = expected.from_pubkey;
    }

    var transportLabel = _serverCacheUrl(opts) ? "server-cache" : "getTransactions";
    var startedAt = Date.now();
    var attempt = 0;

    function poll() {
      attempt++;
      return _fetchInclusionPage(query, opts).then(function (resp) {
        var items = normalizeTransactionsResponse(resp);
        var found = null;
        for (var i = 0; i < items.length; i++) {
          if (txMatches(items[i], expected)) { found = items[i]; break; }
        }
        if (found) {
          console.log("[usernode-bridge] tx found after", attempt, "polls,", Date.now() - startedAt, "ms (via " + transportLabel + ")");
          return found;
        }

        if (attempt <= 3 || attempt % 10 === 0) {
          console.log("[usernode-bridge] waitForTx poll #" + attempt + ", " + items.length + " items, no match yet (via " + transportLabel + ")");
        }

        if (Date.now() - startedAt >= timeoutMs) {
          var details = [
            expected.txId ? "txId=" + expected.txId : null,
            expected.memo != null ? "memo=" + expected.memo : null,
          ]
            .filter(Boolean)
            .join(", ");
          console.warn("[usernode-bridge] waitForTx timed out (via " + transportLabel + "). expected:", JSON.stringify(expected));
          if (items.length > 0) {
            console.warn("[usernode-bridge] last poll sample (first item):", JSON.stringify(items[0]));
          }
          throw new Error(
            "Timed out waiting for transaction to appear (" + timeoutMs + "ms, " + attempt + " polls via " + transportLabel + (details ? ", " + details : "") + ")"
          );
        }
        return sleep(pollIntervalMs).then(poll);
      });
    }
    return poll();
  }

  function randomHex(bytes) {
    var a = new Uint8Array(bytes);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(a);
    } else {
      for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(a, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }

  function getOrCreateMockPubkey() {
    var key = "usernode:mockPubkey";
    var v = window.localStorage.getItem(key);
    if (!v) {
      v = "mockpk_" + randomHex(16);
      window.localStorage.setItem(key, v);
    }
    return v;
  }

  // ── Mock-mode detection ────────────────────────────────────────────────
  var _mockEnabledResult = null;

  function isMockEnabled() {
    if (_mockEnabledResult !== null) return Promise.resolve(_mockEnabledResult);
    return fetch("/__mock/enabled", { method: "GET" }).then(function (resp) {
      _mockEnabledResult = resp.ok;
      if (_mockEnabledResult) {
        console.log("[usernode-bridge] mock API detected — using local-dev endpoints");
      }
      return _mockEnabledResult;
    }).catch(function () {
      _mockEnabledResult = false;
      return false;
    });
  }

  window.usernode.isMockEnabled = isMockEnabled;

  // ── QR mode detection ──────────────────────────────────────────────────
  // Returns true when we're in a regular desktop browser (not native, not mock).
  function isQrMode() {
    if (window.usernode.isNative) return Promise.resolve(false);
    return isMockEnabled().then(function (mock) { return !mock; });
  }

  // =====================================================================
  //  QR Code encoder
  //
  //  Vendored from qrcode-generator v2.0.4 by Kazuhiko Arase (MIT).
  //    https://github.com/kazuhikoarase/qrcode-generator
  //
  //  Replaces a hand-rolled encoder that violated the QR spec at versions
  //  7+ (missing alignment patterns and version-info bits), producing
  //  outputs unscannable by MLKit/Vision-based decoders such as the
  //  flutter mobile_scanner package used by the Usernode mobile app.
  //
  //  The shim at the bottom preserves the prior QR.encode / QR.toCanvas
  //  interface used by showQrModal.
  // =====================================================================
  var QR = (function () {

    //---------------------------------------------------------------------
    //
    // QR Code Generator for JavaScript
    //
    // Copyright (c) 2009 Kazuhiko Arase
    //
    // URL: http://www.d-project.com/
    //
    // Licensed under the MIT license:
    //  http://www.opensource.org/licenses/mit-license.php
    //
    // The word 'QR Code' is registered trademark of
    // DENSO WAVE INCORPORATED
    //  http://www.denso-wave.com/qrcode/faqpatent-e.html
    //
    //---------------------------------------------------------------------

    var qrcode = function() {

      //---------------------------------------------------------------------
      // qrcode
      //---------------------------------------------------------------------

      /**
       * qrcode
       * @param typeNumber 1 to 40
       * @param errorCorrectionLevel 'L','M','Q','H'
       */
      var qrcode = function(typeNumber, errorCorrectionLevel) {

        var PAD0 = 0xEC;
        var PAD1 = 0x11;

        var _typeNumber = typeNumber;
        var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
        var _modules = null;
        var _moduleCount = 0;
        var _dataCache = null;
        var _dataList = [];

        var _this = {};

        var makeImpl = function(test, maskPattern) {

          _moduleCount = _typeNumber * 4 + 17;
          _modules = function(moduleCount) {
            var modules = new Array(moduleCount);
            for (var row = 0; row < moduleCount; row += 1) {
              modules[row] = new Array(moduleCount);
              for (var col = 0; col < moduleCount; col += 1) {
                modules[row][col] = null;
              }
            }
            return modules;
          }(_moduleCount);

          setupPositionProbePattern(0, 0);
          setupPositionProbePattern(_moduleCount - 7, 0);
          setupPositionProbePattern(0, _moduleCount - 7);
          setupPositionAdjustPattern();
          setupTimingPattern();
          setupTypeInfo(test, maskPattern);

          if (_typeNumber >= 7) {
            setupTypeNumber(test);
          }

          if (_dataCache == null) {
            _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
          }

          mapData(_dataCache, maskPattern);
        };

        var setupPositionProbePattern = function(row, col) {

          for (var r = -1; r <= 7; r += 1) {

            if (row + r <= -1 || _moduleCount <= row + r) continue;

            for (var c = -1; c <= 7; c += 1) {

              if (col + c <= -1 || _moduleCount <= col + c) continue;

              if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
                  || (0 <= c && c <= 6 && (r == 0 || r == 6) )
                  || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        };

        var getBestMaskPattern = function() {

          var minLostPoint = 0;
          var pattern = 0;

          for (var i = 0; i < 8; i += 1) {

            makeImpl(true, i);

            var lostPoint = QRUtil.getLostPoint(_this);

            if (i == 0 || minLostPoint > lostPoint) {
              minLostPoint = lostPoint;
              pattern = i;
            }
          }

          return pattern;
        };

        var setupTimingPattern = function() {

          for (var r = 8; r < _moduleCount - 8; r += 1) {
            if (_modules[r][6] != null) {
              continue;
            }
            _modules[r][6] = (r % 2 == 0);
          }

          for (var c = 8; c < _moduleCount - 8; c += 1) {
            if (_modules[6][c] != null) {
              continue;
            }
            _modules[6][c] = (c % 2 == 0);
          }
        };

        var setupPositionAdjustPattern = function() {

          var pos = QRUtil.getPatternPosition(_typeNumber);

          for (var i = 0; i < pos.length; i += 1) {

            for (var j = 0; j < pos.length; j += 1) {

              var row = pos[i];
              var col = pos[j];

              if (_modules[row][col] != null) {
                continue;
              }

              for (var r = -2; r <= 2; r += 1) {

                for (var c = -2; c <= 2; c += 1) {

                  if (r == -2 || r == 2 || c == -2 || c == 2
                      || (r == 0 && c == 0) ) {
                    _modules[row + r][col + c] = true;
                  } else {
                    _modules[row + r][col + c] = false;
                  }
                }
              }
            }
          }
        };

        var setupTypeNumber = function(test) {

          var bits = QRUtil.getBCHTypeNumber(_typeNumber);

          for (var i = 0; i < 18; i += 1) {
            var mod = (!test && ( (bits >> i) & 1) == 1);
            _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
          }

          for (var i = 0; i < 18; i += 1) {
            var mod = (!test && ( (bits >> i) & 1) == 1);
            _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
          }
        };

        var setupTypeInfo = function(test, maskPattern) {

          var data = (_errorCorrectionLevel << 3) | maskPattern;
          var bits = QRUtil.getBCHTypeInfo(data);

          // vertical
          for (var i = 0; i < 15; i += 1) {

            var mod = (!test && ( (bits >> i) & 1) == 1);

            if (i < 6) {
              _modules[i][8] = mod;
            } else if (i < 8) {
              _modules[i + 1][8] = mod;
            } else {
              _modules[_moduleCount - 15 + i][8] = mod;
            }
          }

          // horizontal
          for (var i = 0; i < 15; i += 1) {

            var mod = (!test && ( (bits >> i) & 1) == 1);

            if (i < 8) {
              _modules[8][_moduleCount - i - 1] = mod;
            } else if (i < 9) {
              _modules[8][15 - i - 1 + 1] = mod;
            } else {
              _modules[8][15 - i - 1] = mod;
            }
          }

          // fixed module
          _modules[_moduleCount - 8][8] = (!test);
        };

        var mapData = function(data, maskPattern) {

          var inc = -1;
          var row = _moduleCount - 1;
          var bitIndex = 7;
          var byteIndex = 0;
          var maskFunc = QRUtil.getMaskFunction(maskPattern);

          for (var col = _moduleCount - 1; col > 0; col -= 2) {

            if (col == 6) col -= 1;

            while (true) {

              for (var c = 0; c < 2; c += 1) {

                if (_modules[row][col - c] == null) {

                  var dark = false;

                  if (byteIndex < data.length) {
                    dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
                  }

                  var mask = maskFunc(row, col - c);

                  if (mask) {
                    dark = !dark;
                  }

                  _modules[row][col - c] = dark;
                  bitIndex -= 1;

                  if (bitIndex == -1) {
                    byteIndex += 1;
                    bitIndex = 7;
                  }
                }
              }

              row += inc;

              if (row < 0 || _moduleCount <= row) {
                row -= inc;
                inc = -inc;
                break;
              }
            }
          }
        };

        var createBytes = function(buffer, rsBlocks) {

          var offset = 0;

          var maxDcCount = 0;
          var maxEcCount = 0;

          var dcdata = new Array(rsBlocks.length);
          var ecdata = new Array(rsBlocks.length);

          for (var r = 0; r < rsBlocks.length; r += 1) {

            var dcCount = rsBlocks[r].dataCount;
            var ecCount = rsBlocks[r].totalCount - dcCount;

            maxDcCount = Math.max(maxDcCount, dcCount);
            maxEcCount = Math.max(maxEcCount, ecCount);

            dcdata[r] = new Array(dcCount);

            for (var i = 0; i < dcdata[r].length; i += 1) {
              dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
            }
            offset += dcCount;

            var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
            var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

            var modPoly = rawPoly.mod(rsPoly);
            ecdata[r] = new Array(rsPoly.getLength() - 1);
            for (var i = 0; i < ecdata[r].length; i += 1) {
              var modIndex = i + modPoly.getLength() - ecdata[r].length;
              ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
            }
          }

          var totalCodeCount = 0;
          for (var i = 0; i < rsBlocks.length; i += 1) {
            totalCodeCount += rsBlocks[i].totalCount;
          }

          var data = new Array(totalCodeCount);
          var index = 0;

          for (var i = 0; i < maxDcCount; i += 1) {
            for (var r = 0; r < rsBlocks.length; r += 1) {
              if (i < dcdata[r].length) {
                data[index] = dcdata[r][i];
                index += 1;
              }
            }
          }

          for (var i = 0; i < maxEcCount; i += 1) {
            for (var r = 0; r < rsBlocks.length; r += 1) {
              if (i < ecdata[r].length) {
                data[index] = ecdata[r][i];
                index += 1;
              }
            }
          }

          return data;
        };

        var createData = function(typeNumber, errorCorrectionLevel, dataList) {

          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

          var buffer = qrBitBuffer();

          for (var i = 0; i < dataList.length; i += 1) {
            var data = dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          // calc num max data.
          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i += 1) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() > totalDataCount * 8) {
            throw 'code length overflow. ('
              + buffer.getLengthInBits()
              + '>'
              + totalDataCount * 8
              + ')';
          }

          // end code
          if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
            buffer.put(0, 4);
          }

          // padding
          while (buffer.getLengthInBits() % 8 != 0) {
            buffer.putBit(false);
          }

          // padding
          while (true) {

            if (buffer.getLengthInBits() >= totalDataCount * 8) {
              break;
            }
            buffer.put(PAD0, 8);

            if (buffer.getLengthInBits() >= totalDataCount * 8) {
              break;
            }
            buffer.put(PAD1, 8);
          }

          return createBytes(buffer, rsBlocks);
        };

        _this.addData = function(data, mode) {

          mode = mode || 'Byte';

          var newData = null;

          switch(mode) {
          case 'Numeric' :
            newData = qrNumber(data);
            break;
          case 'Alphanumeric' :
            newData = qrAlphaNum(data);
            break;
          case 'Byte' :
            newData = qr8BitByte(data);
            break;
          case 'Kanji' :
            newData = qrKanji(data);
            break;
          default :
            throw 'mode:' + mode;
          }

          _dataList.push(newData);
          _dataCache = null;
        };

        _this.isDark = function(row, col) {
          if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
            throw row + ',' + col;
          }
          return _modules[row][col];
        };

        _this.getModuleCount = function() {
          return _moduleCount;
        };

        _this.make = function() {
          if (_typeNumber < 1) {
            var typeNumber = 1;

            for (; typeNumber < 40; typeNumber++) {
              var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
              var buffer = qrBitBuffer();

              for (var i = 0; i < _dataList.length; i++) {
                var data = _dataList[i];
                buffer.put(data.getMode(), 4);
                buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
                data.write(buffer);
              }

              var totalDataCount = 0;
              for (var i = 0; i < rsBlocks.length; i++) {
                totalDataCount += rsBlocks[i].dataCount;
              }

              if (buffer.getLengthInBits() <= totalDataCount * 8) {
                break;
              }
            }

            _typeNumber = typeNumber;
          }

          makeImpl(false, getBestMaskPattern() );
        };

        _this.createTableTag = function(cellSize, margin) {

          cellSize = cellSize || 2;
          margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

          var qrHtml = '';

          qrHtml += '<table style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
          qrHtml += '">';
          qrHtml += '<tbody>';

          for (var r = 0; r < _this.getModuleCount(); r += 1) {

            qrHtml += '<tr>';

            for (var c = 0; c < _this.getModuleCount(); c += 1) {
              qrHtml += '<td style="';
              qrHtml += ' border-width: 0px; border-style: none;';
              qrHtml += ' border-collapse: collapse;';
              qrHtml += ' padding: 0px; margin: 0px;';
              qrHtml += ' width: ' + cellSize + 'px;';
              qrHtml += ' height: ' + cellSize + 'px;';
              qrHtml += ' background-color: ';
              qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
              qrHtml += ';';
              qrHtml += '"/>';
            }

            qrHtml += '</tr>';
          }

          qrHtml += '</tbody>';
          qrHtml += '</table>';

          return qrHtml;
        };

        _this.createSvgTag = function(cellSize, margin, alt, title) {

          var opts = {};
          if (typeof arguments[0] == 'object') {
            // Called by options.
            opts = arguments[0];
            // overwrite cellSize and margin.
            cellSize = opts.cellSize;
            margin = opts.margin;
            alt = opts.alt;
            title = opts.title;
          }

          cellSize = cellSize || 2;
          margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

          // Compose alt property surrogate
          alt = (typeof alt === 'string') ? {text: alt} : alt || {};
          alt.text = alt.text || null;
          alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

          // Compose title property surrogate
          title = (typeof title === 'string') ? {text: title} : title || {};
          title.text = title.text || null;
          title.id = (title.text) ? title.id || 'qrcode-title' : null;

          var size = _this.getModuleCount() * cellSize + margin * 2;
          var c, mc, r, mr, qrSvg='', rect;

          rect = 'l' + cellSize + ',0 0,' + cellSize +
            ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

          qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
          qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
          qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
          qrSvg += ' preserveAspectRatio="xMinYMin meet"';
          qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
              escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
          qrSvg += '>';
          qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
              escapeXml(title.text) + '</title>' : '';
          qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
              escapeXml(alt.text) + '</description>' : '';
          qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
          qrSvg += '<path d="';

          for (r = 0; r < _this.getModuleCount(); r += 1) {
            mr = r * cellSize + margin;
            for (c = 0; c < _this.getModuleCount(); c += 1) {
              if (_this.isDark(r, c) ) {
                mc = c*cellSize+margin;
                qrSvg += 'M' + mc + ',' + mr + rect;
              }
            }
          }

          qrSvg += '" stroke="transparent" fill="black"/>';
          qrSvg += '</svg>';

          return qrSvg;
        };

        _this.createDataURL = function(cellSize, margin) {

          cellSize = cellSize || 2;
          margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

          var size = _this.getModuleCount() * cellSize + margin * 2;
          var min = margin;
          var max = size - margin;

          return createDataURL(size, size, function(x, y) {
            if (min <= x && x < max && min <= y && y < max) {
              var c = Math.floor( (x - min) / cellSize);
              var r = Math.floor( (y - min) / cellSize);
              return _this.isDark(r, c)? 0 : 1;
            } else {
              return 1;
            }
          } );
        };

        _this.createImgTag = function(cellSize, margin, alt) {

          cellSize = cellSize || 2;
          margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

          var size = _this.getModuleCount() * cellSize + margin * 2;

          var img = '';
          img += '<img';
          img += '\u0020src="';
          img += _this.createDataURL(cellSize, margin);
          img += '"';
          img += '\u0020width="';
          img += size;
          img += '"';
          img += '\u0020height="';
          img += size;
          img += '"';
          if (alt) {
            img += '\u0020alt="';
            img += escapeXml(alt);
            img += '"';
          }
          img += '/>';

          return img;
        };

        var escapeXml = function(s) {
          var escaped = '';
          for (var i = 0; i < s.length; i += 1) {
            var c = s.charAt(i);
            switch(c) {
            case '<': escaped += '&lt;'; break;
            case '>': escaped += '&gt;'; break;
            case '&': escaped += '&amp;'; break;
            case '"': escaped += '&quot;'; break;
            default : escaped += c; break;
            }
          }
          return escaped;
        };

        var _createHalfASCII = function(margin) {
          var cellSize = 1;
          margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

          var size = _this.getModuleCount() * cellSize + margin * 2;
          var min = margin;
          var max = size - margin;

          var y, x, r1, r2, p;

          var blocks = {
            '██': '█',
            '█ ': '▀',
            ' █': '▄',
            '  ': ' '
          };

          var blocksLastLineNoMargin = {
            '██': '▀',
            '█ ': '▀',
            ' █': ' ',
            '  ': ' '
          };

          var ascii = '';
          for (y = 0; y < size; y += 2) {
            r1 = Math.floor((y - min) / cellSize);
            r2 = Math.floor((y + 1 - min) / cellSize);
            for (x = 0; x < size; x += 1) {
              p = '█';

              if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
                p = ' ';
              }

              if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
                p += ' ';
              }
              else {
                p += '█';
              }

              // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
              ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
            }

            ascii += '\n';
          }

          if (size % 2 && margin > 0) {
            return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
          }

          return ascii.substring(0, ascii.length-1);
        };

        _this.createASCII = function(cellSize, margin) {
          cellSize = cellSize || 1;

          if (cellSize < 2) {
            return _createHalfASCII(margin);
          }

          cellSize -= 1;
          margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

          var size = _this.getModuleCount() * cellSize + margin * 2;
          var min = margin;
          var max = size - margin;

          var y, x, r, p;

          var white = Array(cellSize+1).join('██');
          var black = Array(cellSize+1).join('  ');

          var ascii = '';
          var line = '';
          for (y = 0; y < size; y += 1) {
            r = Math.floor( (y - min) / cellSize);
            line = '';
            for (x = 0; x < size; x += 1) {
              p = 1;

              if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
                p = 0;
              }

              // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
              line += p ? white : black;
            }

            for (r = 0; r < cellSize; r += 1) {
              ascii += line + '\n';
            }
          }

          return ascii.substring(0, ascii.length-1);
        };

        _this.renderTo2dContext = function(context, cellSize) {
          cellSize = cellSize || 2;
          var length = _this.getModuleCount();
          for (var row = 0; row < length; row++) {
            for (var col = 0; col < length; col++) {
              context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
              context.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
            }
          }
        }

        return _this;
      };

      //---------------------------------------------------------------------
      // qrcode.stringToBytes
      //---------------------------------------------------------------------

      qrcode.stringToBytesFuncs = {
        'default' : function(s) {
          var bytes = [];
          for (var i = 0; i < s.length; i += 1) {
            var c = s.charCodeAt(i);
            bytes.push(c & 0xff);
          }
          return bytes;
        }
      };

      qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

      //---------------------------------------------------------------------
      // qrcode.createStringToBytes
      //---------------------------------------------------------------------

      /**
       * @param unicodeData base64 string of byte array.
       * [16bit Unicode],[16bit Bytes], ...
       * @param numChars
       */
      qrcode.createStringToBytes = function(unicodeData, numChars) {

        // create conversion map.

        var unicodeMap = function() {

          var bin = base64DecodeInputStream(unicodeData);
          var read = function() {
            var b = bin.read();
            if (b == -1) throw 'eof';
            return b;
          };

          var count = 0;
          var unicodeMap = {};
          while (true) {
            var b0 = bin.read();
            if (b0 == -1) break;
            var b1 = read();
            var b2 = read();
            var b3 = read();
            var k = String.fromCharCode( (b0 << 8) | b1);
            var v = (b2 << 8) | b3;
            unicodeMap[k] = v;
            count += 1;
          }
          if (count != numChars) {
            throw count + ' != ' + numChars;
          }

          return unicodeMap;
        }();

        var unknownChar = '?'.charCodeAt(0);

        return function(s) {
          var bytes = [];
          for (var i = 0; i < s.length; i += 1) {
            var c = s.charCodeAt(i);
            if (c < 128) {
              bytes.push(c);
            } else {
              var b = unicodeMap[s.charAt(i)];
              if (typeof b == 'number') {
                if ( (b & 0xff) == b) {
                  // 1byte
                  bytes.push(b);
                } else {
                  // 2bytes
                  bytes.push(b >>> 8);
                  bytes.push(b & 0xff);
                }
              } else {
                bytes.push(unknownChar);
              }
            }
          }
          return bytes;
        };
      };

      //---------------------------------------------------------------------
      // QRMode
      //---------------------------------------------------------------------

      var QRMode = {
        MODE_NUMBER :    1 << 0,
        MODE_ALPHA_NUM : 1 << 1,
        MODE_8BIT_BYTE : 1 << 2,
        MODE_KANJI :     1 << 3
      };

      //---------------------------------------------------------------------
      // QRErrorCorrectionLevel
      //---------------------------------------------------------------------

      var QRErrorCorrectionLevel = {
        L : 1,
        M : 0,
        Q : 3,
        H : 2
      };

      //---------------------------------------------------------------------
      // QRMaskPattern
      //---------------------------------------------------------------------

      var QRMaskPattern = {
        PATTERN000 : 0,
        PATTERN001 : 1,
        PATTERN010 : 2,
        PATTERN011 : 3,
        PATTERN100 : 4,
        PATTERN101 : 5,
        PATTERN110 : 6,
        PATTERN111 : 7
      };

      //---------------------------------------------------------------------
      // QRUtil
      //---------------------------------------------------------------------

      var QRUtil = function() {

        var PATTERN_POSITION_TABLE = [
          [],
          [6, 18],
          [6, 22],
          [6, 26],
          [6, 30],
          [6, 34],
          [6, 22, 38],
          [6, 24, 42],
          [6, 26, 46],
          [6, 28, 50],
          [6, 30, 54],
          [6, 32, 58],
          [6, 34, 62],
          [6, 26, 46, 66],
          [6, 26, 48, 70],
          [6, 26, 50, 74],
          [6, 30, 54, 78],
          [6, 30, 56, 82],
          [6, 30, 58, 86],
          [6, 34, 62, 90],
          [6, 28, 50, 72, 94],
          [6, 26, 50, 74, 98],
          [6, 30, 54, 78, 102],
          [6, 28, 54, 80, 106],
          [6, 32, 58, 84, 110],
          [6, 30, 58, 86, 114],
          [6, 34, 62, 90, 118],
          [6, 26, 50, 74, 98, 122],
          [6, 30, 54, 78, 102, 126],
          [6, 26, 52, 78, 104, 130],
          [6, 30, 56, 82, 108, 134],
          [6, 34, 60, 86, 112, 138],
          [6, 30, 58, 86, 114, 142],
          [6, 34, 62, 90, 118, 146],
          [6, 30, 54, 78, 102, 126, 150],
          [6, 24, 50, 76, 102, 128, 154],
          [6, 28, 54, 80, 106, 132, 158],
          [6, 32, 58, 84, 110, 136, 162],
          [6, 26, 54, 82, 110, 138, 166],
          [6, 30, 58, 86, 114, 142, 170]
        ];
        var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
        var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
        var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

        var _this = {};

        var getBCHDigit = function(data) {
          var digit = 0;
          while (data != 0) {
            digit += 1;
            data >>>= 1;
          }
          return digit;
        };

        _this.getBCHTypeInfo = function(data) {
          var d = data << 10;
          while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
            d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
          }
          return ( (data << 10) | d) ^ G15_MASK;
        };

        _this.getBCHTypeNumber = function(data) {
          var d = data << 12;
          while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
            d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
          }
          return (data << 12) | d;
        };

        _this.getPatternPosition = function(typeNumber) {
          return PATTERN_POSITION_TABLE[typeNumber - 1];
        };

        _this.getMaskFunction = function(maskPattern) {

          switch (maskPattern) {

          case QRMaskPattern.PATTERN000 :
            return function(i, j) { return (i + j) % 2 == 0; };
          case QRMaskPattern.PATTERN001 :
            return function(i, j) { return i % 2 == 0; };
          case QRMaskPattern.PATTERN010 :
            return function(i, j) { return j % 3 == 0; };
          case QRMaskPattern.PATTERN011 :
            return function(i, j) { return (i + j) % 3 == 0; };
          case QRMaskPattern.PATTERN100 :
            return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
          case QRMaskPattern.PATTERN101 :
            return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
          case QRMaskPattern.PATTERN110 :
            return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
          case QRMaskPattern.PATTERN111 :
            return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

          default :
            throw 'bad maskPattern:' + maskPattern;
          }
        };

        _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
          var a = qrPolynomial([1], 0);
          for (var i = 0; i < errorCorrectLength; i += 1) {
            a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
          }
          return a;
        };

        _this.getLengthInBits = function(mode, type) {

          if (1 <= type && type < 10) {

            // 1 - 9

            switch(mode) {
            case QRMode.MODE_NUMBER    : return 10;
            case QRMode.MODE_ALPHA_NUM : return 9;
            case QRMode.MODE_8BIT_BYTE : return 8;
            case QRMode.MODE_KANJI     : return 8;
            default :
              throw 'mode:' + mode;
            }

          } else if (type < 27) {

            // 10 - 26

            switch(mode) {
            case QRMode.MODE_NUMBER    : return 12;
            case QRMode.MODE_ALPHA_NUM : return 11;
            case QRMode.MODE_8BIT_BYTE : return 16;
            case QRMode.MODE_KANJI     : return 10;
            default :
              throw 'mode:' + mode;
            }

          } else if (type < 41) {

            // 27 - 40

            switch(mode) {
            case QRMode.MODE_NUMBER    : return 14;
            case QRMode.MODE_ALPHA_NUM : return 13;
            case QRMode.MODE_8BIT_BYTE : return 16;
            case QRMode.MODE_KANJI     : return 12;
            default :
              throw 'mode:' + mode;
            }

          } else {
            throw 'type:' + type;
          }
        };

        _this.getLostPoint = function(qrcode) {

          var moduleCount = qrcode.getModuleCount();

          var lostPoint = 0;

          // LEVEL1

          for (var row = 0; row < moduleCount; row += 1) {
            for (var col = 0; col < moduleCount; col += 1) {

              var sameCount = 0;
              var dark = qrcode.isDark(row, col);

              for (var r = -1; r <= 1; r += 1) {

                if (row + r < 0 || moduleCount <= row + r) {
                  continue;
                }

                for (var c = -1; c <= 1; c += 1) {

                  if (col + c < 0 || moduleCount <= col + c) {
                    continue;
                  }

                  if (r == 0 && c == 0) {
                    continue;
                  }

                  if (dark == qrcode.isDark(row + r, col + c) ) {
                    sameCount += 1;
                  }
                }
              }

              if (sameCount > 5) {
                lostPoint += (3 + sameCount - 5);
              }
            }
          };

          // LEVEL2

          for (var row = 0; row < moduleCount - 1; row += 1) {
            for (var col = 0; col < moduleCount - 1; col += 1) {
              var count = 0;
              if (qrcode.isDark(row, col) ) count += 1;
              if (qrcode.isDark(row + 1, col) ) count += 1;
              if (qrcode.isDark(row, col + 1) ) count += 1;
              if (qrcode.isDark(row + 1, col + 1) ) count += 1;
              if (count == 0 || count == 4) {
                lostPoint += 3;
              }
            }
          }

          // LEVEL3

          for (var row = 0; row < moduleCount; row += 1) {
            for (var col = 0; col < moduleCount - 6; col += 1) {
              if (qrcode.isDark(row, col)
                  && !qrcode.isDark(row, col + 1)
                  &&  qrcode.isDark(row, col + 2)
                  &&  qrcode.isDark(row, col + 3)
                  &&  qrcode.isDark(row, col + 4)
                  && !qrcode.isDark(row, col + 5)
                  &&  qrcode.isDark(row, col + 6) ) {
                lostPoint += 40;
              }
            }
          }

          for (var col = 0; col < moduleCount; col += 1) {
            for (var row = 0; row < moduleCount - 6; row += 1) {
              if (qrcode.isDark(row, col)
                  && !qrcode.isDark(row + 1, col)
                  &&  qrcode.isDark(row + 2, col)
                  &&  qrcode.isDark(row + 3, col)
                  &&  qrcode.isDark(row + 4, col)
                  && !qrcode.isDark(row + 5, col)
                  &&  qrcode.isDark(row + 6, col) ) {
                lostPoint += 40;
              }
            }
          }

          // LEVEL4

          var darkCount = 0;

          for (var col = 0; col < moduleCount; col += 1) {
            for (var row = 0; row < moduleCount; row += 1) {
              if (qrcode.isDark(row, col) ) {
                darkCount += 1;
              }
            }
          }

          var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
          lostPoint += ratio * 10;

          return lostPoint;
        };

        return _this;
      }();

      //---------------------------------------------------------------------
      // QRMath
      //---------------------------------------------------------------------

      var QRMath = function() {

        var EXP_TABLE = new Array(256);
        var LOG_TABLE = new Array(256);

        // initialize tables
        for (var i = 0; i < 8; i += 1) {
          EXP_TABLE[i] = 1 << i;
        }
        for (var i = 8; i < 256; i += 1) {
          EXP_TABLE[i] = EXP_TABLE[i - 4]
            ^ EXP_TABLE[i - 5]
            ^ EXP_TABLE[i - 6]
            ^ EXP_TABLE[i - 8];
        }
        for (var i = 0; i < 255; i += 1) {
          LOG_TABLE[EXP_TABLE[i] ] = i;
        }

        var _this = {};

        _this.glog = function(n) {

          if (n < 1) {
            throw 'glog(' + n + ')';
          }

          return LOG_TABLE[n];
        };

        _this.gexp = function(n) {

          while (n < 0) {
            n += 255;
          }

          while (n >= 256) {
            n -= 255;
          }

          return EXP_TABLE[n];
        };

        return _this;
      }();

      //---------------------------------------------------------------------
      // qrPolynomial
      //---------------------------------------------------------------------

      function qrPolynomial(num, shift) {

        if (typeof num.length == 'undefined') {
          throw num.length + '/' + shift;
        }

        var _num = function() {
          var offset = 0;
          while (offset < num.length && num[offset] == 0) {
            offset += 1;
          }
          var _num = new Array(num.length - offset + shift);
          for (var i = 0; i < num.length - offset; i += 1) {
            _num[i] = num[i + offset];
          }
          return _num;
        }();

        var _this = {};

        _this.getAt = function(index) {
          return _num[index];
        };

        _this.getLength = function() {
          return _num.length;
        };

        _this.multiply = function(e) {

          var num = new Array(_this.getLength() + e.getLength() - 1);

          for (var i = 0; i < _this.getLength(); i += 1) {
            for (var j = 0; j < e.getLength(); j += 1) {
              num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
            }
          }

          return qrPolynomial(num, 0);
        };

        _this.mod = function(e) {

          if (_this.getLength() - e.getLength() < 0) {
            return _this;
          }

          var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

          var num = new Array(_this.getLength() );
          for (var i = 0; i < _this.getLength(); i += 1) {
            num[i] = _this.getAt(i);
          }

          for (var i = 0; i < e.getLength(); i += 1) {
            num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
          }

          // recursive call
          return qrPolynomial(num, 0).mod(e);
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // QRRSBlock
      //---------------------------------------------------------------------

      var QRRSBlock = function() {

        var RS_BLOCK_TABLE = [

          // L
          // M
          // Q
          // H

          // 1
          [1, 26, 19],
          [1, 26, 16],
          [1, 26, 13],
          [1, 26, 9],

          // 2
          [1, 44, 34],
          [1, 44, 28],
          [1, 44, 22],
          [1, 44, 16],

          // 3
          [1, 70, 55],
          [1, 70, 44],
          [2, 35, 17],
          [2, 35, 13],

          // 4
          [1, 100, 80],
          [2, 50, 32],
          [2, 50, 24],
          [4, 25, 9],

          // 5
          [1, 134, 108],
          [2, 67, 43],
          [2, 33, 15, 2, 34, 16],
          [2, 33, 11, 2, 34, 12],

          // 6
          [2, 86, 68],
          [4, 43, 27],
          [4, 43, 19],
          [4, 43, 15],

          // 7
          [2, 98, 78],
          [4, 49, 31],
          [2, 32, 14, 4, 33, 15],
          [4, 39, 13, 1, 40, 14],

          // 8
          [2, 121, 97],
          [2, 60, 38, 2, 61, 39],
          [4, 40, 18, 2, 41, 19],
          [4, 40, 14, 2, 41, 15],

          // 9
          [2, 146, 116],
          [3, 58, 36, 2, 59, 37],
          [4, 36, 16, 4, 37, 17],
          [4, 36, 12, 4, 37, 13],

          // 10
          [2, 86, 68, 2, 87, 69],
          [4, 69, 43, 1, 70, 44],
          [6, 43, 19, 2, 44, 20],
          [6, 43, 15, 2, 44, 16],

          // 11
          [4, 101, 81],
          [1, 80, 50, 4, 81, 51],
          [4, 50, 22, 4, 51, 23],
          [3, 36, 12, 8, 37, 13],

          // 12
          [2, 116, 92, 2, 117, 93],
          [6, 58, 36, 2, 59, 37],
          [4, 46, 20, 6, 47, 21],
          [7, 42, 14, 4, 43, 15],

          // 13
          [4, 133, 107],
          [8, 59, 37, 1, 60, 38],
          [8, 44, 20, 4, 45, 21],
          [12, 33, 11, 4, 34, 12],

          // 14
          [3, 145, 115, 1, 146, 116],
          [4, 64, 40, 5, 65, 41],
          [11, 36, 16, 5, 37, 17],
          [11, 36, 12, 5, 37, 13],

          // 15
          [5, 109, 87, 1, 110, 88],
          [5, 65, 41, 5, 66, 42],
          [5, 54, 24, 7, 55, 25],
          [11, 36, 12, 7, 37, 13],

          // 16
          [5, 122, 98, 1, 123, 99],
          [7, 73, 45, 3, 74, 46],
          [15, 43, 19, 2, 44, 20],
          [3, 45, 15, 13, 46, 16],

          // 17
          [1, 135, 107, 5, 136, 108],
          [10, 74, 46, 1, 75, 47],
          [1, 50, 22, 15, 51, 23],
          [2, 42, 14, 17, 43, 15],

          // 18
          [5, 150, 120, 1, 151, 121],
          [9, 69, 43, 4, 70, 44],
          [17, 50, 22, 1, 51, 23],
          [2, 42, 14, 19, 43, 15],

          // 19
          [3, 141, 113, 4, 142, 114],
          [3, 70, 44, 11, 71, 45],
          [17, 47, 21, 4, 48, 22],
          [9, 39, 13, 16, 40, 14],

          // 20
          [3, 135, 107, 5, 136, 108],
          [3, 67, 41, 13, 68, 42],
          [15, 54, 24, 5, 55, 25],
          [15, 43, 15, 10, 44, 16],

          // 21
          [4, 144, 116, 4, 145, 117],
          [17, 68, 42],
          [17, 50, 22, 6, 51, 23],
          [19, 46, 16, 6, 47, 17],

          // 22
          [2, 139, 111, 7, 140, 112],
          [17, 74, 46],
          [7, 54, 24, 16, 55, 25],
          [34, 37, 13],

          // 23
          [4, 151, 121, 5, 152, 122],
          [4, 75, 47, 14, 76, 48],
          [11, 54, 24, 14, 55, 25],
          [16, 45, 15, 14, 46, 16],

          // 24
          [6, 147, 117, 4, 148, 118],
          [6, 73, 45, 14, 74, 46],
          [11, 54, 24, 16, 55, 25],
          [30, 46, 16, 2, 47, 17],

          // 25
          [8, 132, 106, 4, 133, 107],
          [8, 75, 47, 13, 76, 48],
          [7, 54, 24, 22, 55, 25],
          [22, 45, 15, 13, 46, 16],

          // 26
          [10, 142, 114, 2, 143, 115],
          [19, 74, 46, 4, 75, 47],
          [28, 50, 22, 6, 51, 23],
          [33, 46, 16, 4, 47, 17],

          // 27
          [8, 152, 122, 4, 153, 123],
          [22, 73, 45, 3, 74, 46],
          [8, 53, 23, 26, 54, 24],
          [12, 45, 15, 28, 46, 16],

          // 28
          [3, 147, 117, 10, 148, 118],
          [3, 73, 45, 23, 74, 46],
          [4, 54, 24, 31, 55, 25],
          [11, 45, 15, 31, 46, 16],

          // 29
          [7, 146, 116, 7, 147, 117],
          [21, 73, 45, 7, 74, 46],
          [1, 53, 23, 37, 54, 24],
          [19, 45, 15, 26, 46, 16],

          // 30
          [5, 145, 115, 10, 146, 116],
          [19, 75, 47, 10, 76, 48],
          [15, 54, 24, 25, 55, 25],
          [23, 45, 15, 25, 46, 16],

          // 31
          [13, 145, 115, 3, 146, 116],
          [2, 74, 46, 29, 75, 47],
          [42, 54, 24, 1, 55, 25],
          [23, 45, 15, 28, 46, 16],

          // 32
          [17, 145, 115],
          [10, 74, 46, 23, 75, 47],
          [10, 54, 24, 35, 55, 25],
          [19, 45, 15, 35, 46, 16],

          // 33
          [17, 145, 115, 1, 146, 116],
          [14, 74, 46, 21, 75, 47],
          [29, 54, 24, 19, 55, 25],
          [11, 45, 15, 46, 46, 16],

          // 34
          [13, 145, 115, 6, 146, 116],
          [14, 74, 46, 23, 75, 47],
          [44, 54, 24, 7, 55, 25],
          [59, 46, 16, 1, 47, 17],

          // 35
          [12, 151, 121, 7, 152, 122],
          [12, 75, 47, 26, 76, 48],
          [39, 54, 24, 14, 55, 25],
          [22, 45, 15, 41, 46, 16],

          // 36
          [6, 151, 121, 14, 152, 122],
          [6, 75, 47, 34, 76, 48],
          [46, 54, 24, 10, 55, 25],
          [2, 45, 15, 64, 46, 16],

          // 37
          [17, 152, 122, 4, 153, 123],
          [29, 74, 46, 14, 75, 47],
          [49, 54, 24, 10, 55, 25],
          [24, 45, 15, 46, 46, 16],

          // 38
          [4, 152, 122, 18, 153, 123],
          [13, 74, 46, 32, 75, 47],
          [48, 54, 24, 14, 55, 25],
          [42, 45, 15, 32, 46, 16],

          // 39
          [20, 147, 117, 4, 148, 118],
          [40, 75, 47, 7, 76, 48],
          [43, 54, 24, 22, 55, 25],
          [10, 45, 15, 67, 46, 16],

          // 40
          [19, 148, 118, 6, 149, 119],
          [18, 75, 47, 31, 76, 48],
          [34, 54, 24, 34, 55, 25],
          [20, 45, 15, 61, 46, 16]
        ];

        var qrRSBlock = function(totalCount, dataCount) {
          var _this = {};
          _this.totalCount = totalCount;
          _this.dataCount = dataCount;
          return _this;
        };

        var _this = {};

        var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

          switch(errorCorrectionLevel) {
          case QRErrorCorrectionLevel.L :
            return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
          case QRErrorCorrectionLevel.M :
            return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
          case QRErrorCorrectionLevel.Q :
            return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
          case QRErrorCorrectionLevel.H :
            return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
          default :
            return undefined;
          }
        };

        _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

          var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

          if (typeof rsBlock == 'undefined') {
            throw 'bad rs block @ typeNumber:' + typeNumber +
                '/errorCorrectionLevel:' + errorCorrectionLevel;
          }

          var length = rsBlock.length / 3;

          var list = [];

          for (var i = 0; i < length; i += 1) {

            var count = rsBlock[i * 3 + 0];
            var totalCount = rsBlock[i * 3 + 1];
            var dataCount = rsBlock[i * 3 + 2];

            for (var j = 0; j < count; j += 1) {
              list.push(qrRSBlock(totalCount, dataCount) );
            }
          }

          return list;
        };

        return _this;
      }();

      //---------------------------------------------------------------------
      // qrBitBuffer
      //---------------------------------------------------------------------

      var qrBitBuffer = function() {

        var _buffer = [];
        var _length = 0;

        var _this = {};

        _this.getBuffer = function() {
          return _buffer;
        };

        _this.getAt = function(index) {
          var bufIndex = Math.floor(index / 8);
          return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
        };

        _this.put = function(num, length) {
          for (var i = 0; i < length; i += 1) {
            _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
          }
        };

        _this.getLengthInBits = function() {
          return _length;
        };

        _this.putBit = function(bit) {

          var bufIndex = Math.floor(_length / 8);
          if (_buffer.length <= bufIndex) {
            _buffer.push(0);
          }

          if (bit) {
            _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
          }

          _length += 1;
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // qrNumber
      //---------------------------------------------------------------------

      var qrNumber = function(data) {

        var _mode = QRMode.MODE_NUMBER;
        var _data = data;

        var _this = {};

        _this.getMode = function() {
          return _mode;
        };

        _this.getLength = function(buffer) {
          return _data.length;
        };

        _this.write = function(buffer) {

          var data = _data;

          var i = 0;

          while (i + 2 < data.length) {
            buffer.put(strToNum(data.substring(i, i + 3) ), 10);
            i += 3;
          }

          if (i < data.length) {
            if (data.length - i == 1) {
              buffer.put(strToNum(data.substring(i, i + 1) ), 4);
            } else if (data.length - i == 2) {
              buffer.put(strToNum(data.substring(i, i + 2) ), 7);
            }
          }
        };

        var strToNum = function(s) {
          var num = 0;
          for (var i = 0; i < s.length; i += 1) {
            num = num * 10 + chatToNum(s.charAt(i) );
          }
          return num;
        };

        var chatToNum = function(c) {
          if ('0' <= c && c <= '9') {
            return c.charCodeAt(0) - '0'.charCodeAt(0);
          }
          throw 'illegal char :' + c;
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // qrAlphaNum
      //---------------------------------------------------------------------

      var qrAlphaNum = function(data) {

        var _mode = QRMode.MODE_ALPHA_NUM;
        var _data = data;

        var _this = {};

        _this.getMode = function() {
          return _mode;
        };

        _this.getLength = function(buffer) {
          return _data.length;
        };

        _this.write = function(buffer) {

          var s = _data;

          var i = 0;

          while (i + 1 < s.length) {
            buffer.put(
              getCode(s.charAt(i) ) * 45 +
              getCode(s.charAt(i + 1) ), 11);
            i += 2;
          }

          if (i < s.length) {
            buffer.put(getCode(s.charAt(i) ), 6);
          }
        };

        var getCode = function(c) {

          if ('0' <= c && c <= '9') {
            return c.charCodeAt(0) - '0'.charCodeAt(0);
          } else if ('A' <= c && c <= 'Z') {
            return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
          } else {
            switch (c) {
            case ' ' : return 36;
            case '$' : return 37;
            case '%' : return 38;
            case '*' : return 39;
            case '+' : return 40;
            case '-' : return 41;
            case '.' : return 42;
            case '/' : return 43;
            case ':' : return 44;
            default :
              throw 'illegal char :' + c;
            }
          }
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // qr8BitByte
      //---------------------------------------------------------------------

      var qr8BitByte = function(data) {

        var _mode = QRMode.MODE_8BIT_BYTE;
        var _data = data;
        var _bytes = qrcode.stringToBytes(data);

        var _this = {};

        _this.getMode = function() {
          return _mode;
        };

        _this.getLength = function(buffer) {
          return _bytes.length;
        };

        _this.write = function(buffer) {
          for (var i = 0; i < _bytes.length; i += 1) {
            buffer.put(_bytes[i], 8);
          }
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // qrKanji
      //---------------------------------------------------------------------

      var qrKanji = function(data) {

        var _mode = QRMode.MODE_KANJI;
        var _data = data;

        var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
        if (!stringToBytes) {
          throw 'sjis not supported.';
        }
        !function(c, code) {
          // self test for sjis support.
          var test = stringToBytes(c);
          if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
            throw 'sjis not supported.';
          }
        }('\u53cb', 0x9746);

        var _bytes = stringToBytes(data);

        var _this = {};

        _this.getMode = function() {
          return _mode;
        };

        _this.getLength = function(buffer) {
          return ~~(_bytes.length / 2);
        };

        _this.write = function(buffer) {

          var data = _bytes;

          var i = 0;

          while (i + 1 < data.length) {

            var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

            if (0x8140 <= c && c <= 0x9FFC) {
              c -= 0x8140;
            } else if (0xE040 <= c && c <= 0xEBBF) {
              c -= 0xC140;
            } else {
              throw 'illegal char at ' + (i + 1) + '/' + c;
            }

            c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

            buffer.put(c, 13);

            i += 2;
          }

          if (i < data.length) {
            throw 'illegal char at ' + (i + 1);
          }
        };

        return _this;
      };

      //=====================================================================
      // GIF Support etc.
      //

      //---------------------------------------------------------------------
      // byteArrayOutputStream
      //---------------------------------------------------------------------

      var byteArrayOutputStream = function() {

        var _bytes = [];

        var _this = {};

        _this.writeByte = function(b) {
          _bytes.push(b & 0xff);
        };

        _this.writeShort = function(i) {
          _this.writeByte(i);
          _this.writeByte(i >>> 8);
        };

        _this.writeBytes = function(b, off, len) {
          off = off || 0;
          len = len || b.length;
          for (var i = 0; i < len; i += 1) {
            _this.writeByte(b[i + off]);
          }
        };

        _this.writeString = function(s) {
          for (var i = 0; i < s.length; i += 1) {
            _this.writeByte(s.charCodeAt(i) );
          }
        };

        _this.toByteArray = function() {
          return _bytes;
        };

        _this.toString = function() {
          var s = '';
          s += '[';
          for (var i = 0; i < _bytes.length; i += 1) {
            if (i > 0) {
              s += ',';
            }
            s += _bytes[i];
          }
          s += ']';
          return s;
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // base64EncodeOutputStream
      //---------------------------------------------------------------------

      var base64EncodeOutputStream = function() {

        var _buffer = 0;
        var _buflen = 0;
        var _length = 0;
        var _base64 = '';

        var _this = {};

        var writeEncoded = function(b) {
          _base64 += String.fromCharCode(encode(b & 0x3f) );
        };

        var encode = function(n) {
          if (n < 0) {
            // error.
          } else if (n < 26) {
            return 0x41 + n;
          } else if (n < 52) {
            return 0x61 + (n - 26);
          } else if (n < 62) {
            return 0x30 + (n - 52);
          } else if (n == 62) {
            return 0x2b;
          } else if (n == 63) {
            return 0x2f;
          }
          throw 'n:' + n;
        };

        _this.writeByte = function(n) {

          _buffer = (_buffer << 8) | (n & 0xff);
          _buflen += 8;
          _length += 1;

          while (_buflen >= 6) {
            writeEncoded(_buffer >>> (_buflen - 6) );
            _buflen -= 6;
          }
        };

        _this.flush = function() {

          if (_buflen > 0) {
            writeEncoded(_buffer << (6 - _buflen) );
            _buffer = 0;
            _buflen = 0;
          }

          if (_length % 3 != 0) {
            // padding
            var padlen = 3 - _length % 3;
            for (var i = 0; i < padlen; i += 1) {
              _base64 += '=';
            }
          }
        };

        _this.toString = function() {
          return _base64;
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // base64DecodeInputStream
      //---------------------------------------------------------------------

      var base64DecodeInputStream = function(str) {

        var _str = str;
        var _pos = 0;
        var _buffer = 0;
        var _buflen = 0;

        var _this = {};

        _this.read = function() {

          while (_buflen < 8) {

            if (_pos >= _str.length) {
              if (_buflen == 0) {
                return -1;
              }
              throw 'unexpected end of file./' + _buflen;
            }

            var c = _str.charAt(_pos);
            _pos += 1;

            if (c == '=') {
              _buflen = 0;
              return -1;
            } else if (c.match(/^\s$/) ) {
              // ignore if whitespace.
              continue;
            }

            _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
            _buflen += 6;
          }

          var n = (_buffer >>> (_buflen - 8) ) & 0xff;
          _buflen -= 8;
          return n;
        };

        var decode = function(c) {
          if (0x41 <= c && c <= 0x5a) {
            return c - 0x41;
          } else if (0x61 <= c && c <= 0x7a) {
            return c - 0x61 + 26;
          } else if (0x30 <= c && c <= 0x39) {
            return c - 0x30 + 52;
          } else if (c == 0x2b) {
            return 62;
          } else if (c == 0x2f) {
            return 63;
          } else {
            throw 'c:' + c;
          }
        };

        return _this;
      };

      //---------------------------------------------------------------------
      // gifImage (B/W)
      //---------------------------------------------------------------------

      var gifImage = function(width, height) {

        var _width = width;
        var _height = height;
        var _data = new Array(width * height);

        var _this = {};

        _this.setPixel = function(x, y, pixel) {
          _data[y * _width + x] = pixel;
        };

        _this.write = function(out) {

          //---------------------------------
          // GIF Signature

          out.writeString('GIF87a');

          //---------------------------------
          // Screen Descriptor

          out.writeShort(_width);
          out.writeShort(_height);

          out.writeByte(0x80); // 2bit
          out.writeByte(0);
          out.writeByte(0);

          //---------------------------------
          // Global Color Map

          // black
          out.writeByte(0x00);
          out.writeByte(0x00);
          out.writeByte(0x00);

          // white
          out.writeByte(0xff);
          out.writeByte(0xff);
          out.writeByte(0xff);

          //---------------------------------
          // Image Descriptor

          out.writeString(',');
          out.writeShort(0);
          out.writeShort(0);
          out.writeShort(_width);
          out.writeShort(_height);
          out.writeByte(0);

          //---------------------------------
          // Local Color Map

          //---------------------------------
          // Raster Data

          var lzwMinCodeSize = 2;
          var raster = getLZWRaster(lzwMinCodeSize);

          out.writeByte(lzwMinCodeSize);

          var offset = 0;

          while (raster.length - offset > 255) {
            out.writeByte(255);
            out.writeBytes(raster, offset, 255);
            offset += 255;
          }

          out.writeByte(raster.length - offset);
          out.writeBytes(raster, offset, raster.length - offset);
          out.writeByte(0x00);

          //---------------------------------
          // GIF Terminator
          out.writeString(';');
        };

        var bitOutputStream = function(out) {

          var _out = out;
          var _bitLength = 0;
          var _bitBuffer = 0;

          var _this = {};

          _this.write = function(data, length) {

            if ( (data >>> length) != 0) {
              throw 'length over';
            }

            while (_bitLength + length >= 8) {
              _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
              length -= (8 - _bitLength);
              data >>>= (8 - _bitLength);
              _bitBuffer = 0;
              _bitLength = 0;
            }

            _bitBuffer = (data << _bitLength) | _bitBuffer;
            _bitLength = _bitLength + length;
          };

          _this.flush = function() {
            if (_bitLength > 0) {
              _out.writeByte(_bitBuffer);
            }
          };

          return _this;
        };

        var getLZWRaster = function(lzwMinCodeSize) {

          var clearCode = 1 << lzwMinCodeSize;
          var endCode = (1 << lzwMinCodeSize) + 1;
          var bitLength = lzwMinCodeSize + 1;

          // Setup LZWTable
          var table = lzwTable();

          for (var i = 0; i < clearCode; i += 1) {
            table.add(String.fromCharCode(i) );
          }
          table.add(String.fromCharCode(clearCode) );
          table.add(String.fromCharCode(endCode) );

          var byteOut = byteArrayOutputStream();
          var bitOut = bitOutputStream(byteOut);

          // clear code
          bitOut.write(clearCode, bitLength);

          var dataIndex = 0;

          var s = String.fromCharCode(_data[dataIndex]);
          dataIndex += 1;

          while (dataIndex < _data.length) {

            var c = String.fromCharCode(_data[dataIndex]);
            dataIndex += 1;

            if (table.contains(s + c) ) {

              s = s + c;

            } else {

              bitOut.write(table.indexOf(s), bitLength);

              if (table.size() < 0xfff) {

                if (table.size() == (1 << bitLength) ) {
                  bitLength += 1;
                }

                table.add(s + c);
              }

              s = c;
            }
          }

          bitOut.write(table.indexOf(s), bitLength);

          // end code
          bitOut.write(endCode, bitLength);

          bitOut.flush();

          return byteOut.toByteArray();
        };

        var lzwTable = function() {

          var _map = {};
          var _size = 0;

          var _this = {};

          _this.add = function(key) {
            if (_this.contains(key) ) {
              throw 'dup key:' + key;
            }
            _map[key] = _size;
            _size += 1;
          };

          _this.size = function() {
            return _size;
          };

          _this.indexOf = function(key) {
            return _map[key];
          };

          _this.contains = function(key) {
            return typeof _map[key] != 'undefined';
          };

          return _this;
        };

        return _this;
      };

      var createDataURL = function(width, height, getPixel) {
        var gif = gifImage(width, height);
        for (var y = 0; y < height; y += 1) {
          for (var x = 0; x < width; x += 1) {
            gif.setPixel(x, y, getPixel(x, y) );
          }
        }

        var b = byteArrayOutputStream();
        gif.write(b);

        var base64 = base64EncodeOutputStream();
        var bytes = b.toByteArray();
        for (var i = 0; i < bytes.length; i += 1) {
          base64.writeByte(bytes[i]);
        }
        base64.flush();

        return 'data:image/gif;base64,' + base64;
      };

      //---------------------------------------------------------------------
      // returns qrcode function.

      return qrcode;
    }();

    // multibyte support
    !function() {

      qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
        // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
        function toUTF8Array(str) {
          var utf8 = [];
          for (var i=0; i < str.length; i++) {
            var charcode = str.charCodeAt(i);
            if (charcode < 0x80) utf8.push(charcode);
            else if (charcode < 0x800) {
              utf8.push(0xc0 | (charcode >> 6),
                  0x80 | (charcode & 0x3f));
            }
            else if (charcode < 0xd800 || charcode >= 0xe000) {
              utf8.push(0xe0 | (charcode >> 12),
                  0x80 | ((charcode>>6) & 0x3f),
                  0x80 | (charcode & 0x3f));
            }
            // surrogate pair
            else {
              i++;
              // UTF-16 encodes 0x10000-0x10FFFF by
              // subtracting 0x10000 and splitting the
              // 20 bits of 0x0-0xFFFFF into two halves
              charcode = 0x10000 + (((charcode & 0x3ff)<<10)
                | (str.charCodeAt(i) & 0x3ff));
              utf8.push(0xf0 | (charcode >>18),
                  0x80 | ((charcode>>12) & 0x3f),
                  0x80 | ((charcode>>6) & 0x3f),
                  0x80 | (charcode & 0x3f));
            }
          }
          return utf8;
        }
        return toUTF8Array(s);
      };

      // Wire UTF-8 in as the default byte encoder. Without this,
      // qrcode.stringToBytes stays bound to the 'default' encoder a
      // few hundred lines up, which truncates each char to its low
      // byte (`c & 0xff`). For ASCII payloads that round-trips fine
      // (which is why the wallet-link QR worked), but any non-ASCII
      // char silently corrupts: e.g. an em-dash U+2014 becomes byte
      // 0x14 — the resulting bytes are not valid UTF-8, the mobile
      // app's jsonDecode throws, and the user sees "invalid QR code".
      // Every dapp confirmSubtitle in the fleet contains an em-dash,
      // so this hit lastwin / falling-sands / echo / opinion-market
      // 100% of the time.
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

    }();

    return {
      encode: function (text) {
        var qr = qrcode(0, 'L');
        qr.addData(text);
        qr.make();
        var size = qr.getModuleCount();
        var grid = [];
        for (var r = 0; r < size; r++) {
          grid[r] = new Uint8Array(size);
          for (var c = 0; c < size; c++) {
            grid[r][c] = qr.isDark(r, c) ? 1 : 0;
          }
        }
        return { grid: grid, size: size };
      },
      toCanvas: function (qrData, pixelSize) {
        pixelSize = pixelSize || 4;
        var quiet = 4;
        var totalSize = (qrData.size + quiet * 2) * pixelSize;
        var canvas = document.createElement("canvas");
        canvas.width = totalSize;
        canvas.height = totalSize;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, totalSize, totalSize);
        ctx.fillStyle = "#000000";
        for (var r = 0; r < qrData.size; r++) {
          for (var c = 0; c < qrData.size; c++) {
            if (qrData.grid[r][c]) {
              ctx.fillRect((c + quiet) * pixelSize, (r + quiet) * pixelSize, pixelSize, pixelSize);
            }
          }
        }
        return canvas;
      },
    };
  })();

  // =====================================================================
  //  QR Transaction Modal
  // =====================================================================
  /* __USERNODE_QR_MODAL_BEGIN__ */
  var _qrOverlay = null;
  var _qrCancelReject = null;
  var _qrThemeWired = false;

  // The card's light/dark look is the viewer's PLATFORM theme
  // (`usernode.theme`, set by the theme block further down), not the OS:
  // inside the platform frame `prefers-color-scheme` follows the OS, so a
  // viewer who picked Dark on a light-mode OS got a white card over a dark
  // app. The OS decides only while no platform theme is known (standalone,
  // or a frame the shell has not answered yet), and then exactly as the
  // card always did: dark unless the OS asks for light.
  function qrTheme() {
    var theme = window.usernode && window.usernode.theme;
    if (theme === "dark" || theme === "light") return theme;
    try {
      return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    } catch (_) {
      return "dark";
    }
  }

  function applyQrTheme() {
    if (_qrOverlay) _qrOverlay.setAttribute("data-un-theme", qrTheme());
  }

  // Live while the card is open: the shell's change (the bridge's
  // `usernode:theme-changed`) and, for the fallback only, an OS flip.
  // Wired on first show, so an app that never pays by QR adds no listener.
  function wireQrTheme() {
    if (_qrThemeWired) return;
    _qrThemeWired = true;
    window.addEventListener("usernode:theme-changed", applyQrTheme);
    try {
      var mq = window.matchMedia("(prefers-color-scheme: light)");
      if (mq.addEventListener) mq.addEventListener("change", applyQrTheme);
      else if (mq.addListener) mq.addListener(applyQrTheme);
    } catch (_) {}
  }

  function createQrOverlayStyles() {
    if (document.getElementById("__usernode-qr-styles")) return;
    var style = document.createElement("style");
    style.id = "__usernode-qr-styles";
    style.textContent = [
      ".__un-qr-overlay{position:fixed;inset:0;z-index:999999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.65);font-family:-apple-system,system-ui,sans-serif}",
      ".__un-qr-card{background:#1a1f2e;color:#e7edf7;border-radius:16px;padding:28px 24px;max-width:340px;width:90%;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,0.4)}",
      // Keyed off the overlay's data-un-theme (qrTheme above), never a
      // media query: that would follow the OS over the platform theme.
      ".__un-qr-overlay[data-un-theme=light] .__un-qr-card{background:#fff;color:#0b1220;box-shadow:0 8px 32px rgba(0,0,0,0.15)}",
      ".__un-qr-title{font-size:17px;font-weight:600;margin:0 0 4px}",
      ".__un-qr-subtitle{font-size:13px;opacity:0.7;margin:0 0 20px}",
      ".__un-qr-canvas{border-radius:12px;margin:0 auto 16px}",
      ".__un-qr-status{font-size:12px;opacity:0.6;margin:0 0 16px;min-height:16px}",
      ".__un-qr-cancel{background:none;border:1px solid rgba(255,255,255,0.2);color:inherit;border-radius:8px;padding:8px 24px;font-size:14px;cursor:pointer;opacity:0.8}",
      ".__un-qr-cancel:hover{opacity:1}",
      ".__un-qr-overlay[data-un-theme=light] .__un-qr-cancel{border-color:rgba(0,0,0,0.15)}",
    ].join("\n");
    document.head.appendChild(style);
  }

  function showQrModal(payload, opts) {
    createQrOverlayStyles();
    wireQrTheme();

    var title = (opts && opts.confirmTitle) || "Confirm Transaction";
    var subtitle = (opts && opts.confirmSubtitle) || "Scan this QR code with the Usernode mobile app.";
    var json = JSON.stringify(payload);
    var qrData = QR.encode(json);
    var canvas = QR.toCanvas(qrData, 5);
    canvas.className = "__un-qr-canvas";
    canvas.style.display = "block";

    var overlay = document.createElement("div");
    overlay.className = "__un-qr-overlay";
    overlay.setAttribute("data-un-theme", qrTheme());

    var card = document.createElement("div");
    card.className = "__un-qr-card";

    var h = document.createElement("div");
    h.className = "__un-qr-title";
    h.textContent = title;

    var sub = document.createElement("div");
    sub.className = "__un-qr-subtitle";
    sub.textContent = subtitle;

    var status = document.createElement("div");
    status.className = "__un-qr-status";
    status.textContent = "Waiting for transaction...";
    status.id = "__un-qr-status";

    var btn = document.createElement("button");
    btn.className = "__un-qr-cancel";
    btn.textContent = "Cancel";
    btn.onclick = function () {
      hideQrModal();
      if (_qrCancelReject) {
        _qrCancelReject(new Error("User cancelled QR transaction"));
        _qrCancelReject = null;
      }
    };

    card.appendChild(h);
    card.appendChild(sub);
    card.appendChild(canvas);
    card.appendChild(status);
    card.appendChild(btn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    _qrOverlay = overlay;
  }

  function updateQrStatus(text) {
    var el = document.getElementById("__un-qr-status");
    if (el) el.textContent = text;
  }

  function hideQrModal() {
    if (_qrOverlay && _qrOverlay.parentNode) {
      _qrOverlay.parentNode.removeChild(_qrOverlay);
    }
    _qrOverlay = null;
  }
  /* __USERNODE_QR_MODAL_END__ */

  // ── QR sendTransaction ─────────────────────────────────────────────────
  function qrSendTransaction(destination_pubkey, amount, memo, opts) {
    var timeoutMs = (opts && typeof opts.timeoutMs === "number") ? opts.timeoutMs : 90000;
    var pollIntervalMs = (opts && typeof opts.pollIntervalMs === "number") ? opts.pollIntervalMs : 2000;

    var payload = {
      type: "tx",
      to: destination_pubkey,
      amount: typeof amount === "number" ? amount : parseInt(amount, 10),
      memo: memo || "",
    };
    if (opts && opts.confirmTitle) payload.confirmTitle = opts.confirmTitle;
    if (opts && opts.confirmSubtitle) payload.confirmSubtitle = opts.confirmSubtitle;

    return new Promise(function (resolve, reject) {
      _qrCancelReject = reject;

      showQrModal(payload, opts);

      var startedAt = Date.now();
      var attempt = 0;
      var stopped = false;

      function pollForTx() {
        if (stopped) return;
        attempt++;

        var query = { limit: 50, account: destination_pubkey };

        window.getTransactions(query).then(function (resp) {
          if (stopped) return;
          var items = normalizeTransactionsResponse(resp);

          for (var i = 0; i < items.length; i++) {
            var tx = items[i];
            var txTime = extractTxTimestampMs(tx);
            if (txTime && txTime < startedAt - 10000) continue;

            var txMemo = tx.memo == null ? null : String(tx.memo);
            var txDest = pickFirst(tx, ["destination_pubkey", "destination", "to"]);
            if (txDest && String(txDest) === destination_pubkey && txMemo === (memo || "")) {
              stopped = true;
              hideQrModal();
              _qrCancelReject = null;
              console.log("[usernode-bridge] QR tx confirmed after", attempt, "polls");
              resolve({ queued: true, tx: tx });
              return;
            }
          }

          if (attempt <= 3 || attempt % 10 === 0) {
            updateQrStatus("Waiting for transaction... (" + Math.round((Date.now() - startedAt) / 1000) + "s)");
          }

          if (Date.now() - startedAt >= timeoutMs) {
            stopped = true;
            hideQrModal();
            _qrCancelReject = null;
            resolve({ queued: true, tx: null });
            return;
          }

          setTimeout(pollForTx, pollIntervalMs);
        }).catch(function (err) {
          if (stopped) return;
          console.warn("[usernode-bridge] QR poll error:", err.message);
          if (Date.now() - startedAt >= timeoutMs) {
            stopped = true;
            hideQrModal();
            _qrCancelReject = null;
            resolve({ queued: true, tx: null });
            return;
          }
          setTimeout(pollForTx, pollIntervalMs);
        });
      }

      setTimeout(pollForTx, 1000);
    });
  }

  // =====================================================================
  //  Public API: getNodeAddress
  // =====================================================================
  if (typeof window.getNodeAddress !== "function") {
    if (window.usernode.isNative) {
      window.getNodeAddress = function getNodeAddress() {
        return callNative("getNodeAddress");
      };
    } else {
      window.getNodeAddress = function getNodeAddress() {
        if (_configuredAddress) return Promise.resolve(_configuredAddress);
        return Promise.resolve(
          window.localStorage.getItem("usernode:mockAddress") ||
          getOrCreateMockPubkey()
        );
      };
    }
  }

  // =====================================================================
  //  Public API: sendTransaction
  // =====================================================================
  if (typeof window.sendTransaction !== "function") {
    function mockSendTransaction(destination_pubkey, amount, memo, opts) {
      var startedAt = Date.now();
      return fetch("/__mock/sendTransaction", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from_pubkey: null, // filled below
          destination_pubkey: destination_pubkey,
          amount: amount,
          memo: memo,
        }),
      }).then(function () {
        return window.getNodeAddress();
      }).then(function (addr) {
        return fetch("/__mock/sendTransaction", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            from_pubkey: addr,
            destination_pubkey: destination_pubkey,
            amount: amount,
            memo: memo,
          }),
        });
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.text().then(function (text) {
            if (resp.status === 404) {
              throw new Error("Mock API not enabled. Start server with `node server.js --local-dev`.");
            }
            throw new Error("Mock sendTransaction failed (" + resp.status + "): " + text);
          });
        }
        return resp.json();
      }).then(function (sendResult) {
        var sendFailed = sendResult && (sendResult.error || sendResult.queued === false);
        var shouldWait =
          !sendFailed && (!opts || opts.waitForInclusion == null ? true : !!opts.waitForInclusion);
        if (!shouldWait) {
          if (!sendFailed) {
            window.getNodeAddress().then(function (from) {
              _openPassiveSseTelemetry({
                txId: extractTxId(sendResult),
                minCreatedAtMs: startedAt,
                memo: memo == null ? null : String(memo),
                destination_pubkey: destination_pubkey == null ? null : String(destination_pubkey),
                from_pubkey: from ? String(from).trim() : null,
                amount: amount,
              }, opts);
            }).catch(function () {});
          }
          return sendResult;
        }
        return window.getNodeAddress().then(function (from) {
          var txId = extractTxId(sendResult);
          return waitForTransactionVisible({
            txId: txId,
            minCreatedAtMs: startedAt,
            memo: memo == null ? null : String(memo),
            destination_pubkey: destination_pubkey == null ? null : String(destination_pubkey),
            from_pubkey: from ? String(from).trim() : null,
            amount: amount,
          }, opts).then(function (matchedTx) {
            return attachMatchedTx(sendResult, matchedTx);
          });
        });
      });
    }

    // Rewrite mockSendTransaction to actually work (the above double-fetch was wrong)
    mockSendTransaction = function mockSendTransaction(destination_pubkey, amount, memo, opts) {
      var startedAt = Date.now();
      return window.getNodeAddress().then(function (addr) {
        return fetch("/__mock/sendTransaction", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            from_pubkey: addr,
            destination_pubkey: destination_pubkey,
            amount: amount,
            memo: memo,
          }),
        });
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.text().then(function (text) {
            if (resp.status === 404) {
              throw new Error("Mock API not enabled. Start server with `node server.js --local-dev`.");
            }
            throw new Error("Mock sendTransaction failed (" + resp.status + "): " + text);
          });
        }
        return resp.json();
      }).then(function (sendResult) {
        var sendFailed = sendResult && (sendResult.error || sendResult.queued === false);
        // Mock backend resolved; surface this to callers so they can reset
        // send-phase timers, matching native/QR semantics.
        if (!sendFailed && opts && typeof opts.onSubmitted === "function") {
          try { opts.onSubmitted(sendResult); } catch (e) {
            console.warn("[usernode-bridge] onSubmitted threw:", e);
          }
        }
        var shouldWait =
          !sendFailed && (!opts || opts.waitForInclusion == null ? true : !!opts.waitForInclusion);
        if (!shouldWait) {
          if (!sendFailed) {
            window.getNodeAddress().then(function (from) {
              _openPassiveSseTelemetry({
                txId: extractTxId(sendResult),
                minCreatedAtMs: startedAt,
                memo: memo == null ? null : String(memo),
                destination_pubkey: destination_pubkey == null ? null : String(destination_pubkey),
                from_pubkey: from ? String(from).trim() : null,
                amount: amount,
              }, opts);
            }).catch(function () {});
          }
          return sendResult;
        }
        return window.getNodeAddress().then(function (from) {
          var txId = extractTxId(sendResult);
          return waitForTransactionVisible({
            txId: txId,
            minCreatedAtMs: startedAt,
            memo: memo == null ? null : String(memo),
            destination_pubkey: destination_pubkey == null ? null : String(destination_pubkey),
            from_pubkey: from ? String(from).trim() : null,
            amount: amount,
          }, opts).then(function (matchedTx) {
            return attachMatchedTx(sendResult, matchedTx);
          });
        });
      });
    };

    function nativeSendTransaction(
      destination_pubkey, amount, memo, opts, admittedReceiptClaim
    ) {
      var request = transactionSubmissionRequest(
        destination_pubkey, amount, memo, opts
      );
      var receiptClaim = _inIframe ? null : admittedReceiptClaim;
      if (!_inIframe && !receiptClaim) {
        return Promise.reject(new Error(
          "Native session is not established for this page"
        ));
      }
      var from_pubkey;
      return requireNativeTransactionSubmissionCapability().then(function () {
        if (!_inIframe) requireSocialReceiptAdmission(receiptClaim);
        return window.getNodeAddress();
      }).then(function (v) {
        if (!_inIframe) requireSocialReceiptAdmission(receiptClaim);
        from_pubkey = v == null ? null : String(v).trim();
        return callNative("submitTransaction", request);
      }).then(function (sendResult) {
        var exactResult = requireExactTransactionSubmissionResult(sendResult);
        // An iframe owns no Social receipt state. Its exact native call was
        // relayed through the trusted top frame, which recorded and started
        // the one Social-owned observer before returning this result.
        if (_inIframe) {
          if (opts && typeof opts.onSubmitted === "function") {
            try { opts.onSubmitted(exactResult); } catch (e) {
              console.warn("[usernode-bridge] onSubmitted threw:", e);
            }
          }
          return exactResult;
        }
        requireSocialReceiptAdmission(receiptClaim);
        var receipt = recordSocialTransactionReceipt(
          request, exactResult, from_pubkey, receiptClaim
        );
        // Native channel resolved: the user has accepted the wallet dialog and
        // returned the authoritative transaction id. Fire onSubmitted so callers
        // can reset send-phase timers (parity with the QR-mode "scanned" moment).
        if (opts && typeof opts.onSubmitted === "function") {
          try { opts.onSubmitted(exactResult); } catch (e) {
            console.warn("[usernode-bridge] onSubmitted threw:", e);
          }
        }
        var shouldWait =
          !opts || opts.waitForInclusion == null ? true : !!opts.waitForInclusion;
        var observation =
          receiptClaim.storageOwner || shouldWait
            ? observeSocialTransactionReceipt(receipt, opts, receiptClaim)
            : null;
        if (!shouldWait) {
          if (observation) observation.catch(function () {
            // One bounded attempt owns observation. The receipt remains
            // pending after timeout; only an explicit product resume retries.
          });
          return exactResult;
        }
        return observation.then(function (tx) {
          return { txId: exactResult.txId, tx: tx };
        });
      });
    }

    window.sendTransaction = function sendTransaction(destination_pubkey, amount, memo, opts) {
      // Capture top-frame receipt admission at the public API call, before the
      // asynchronous mock probe. A close/reopen during that probe cannot move
      // the operation into the successor session.
      var admittedReceiptClaim =
        window.usernode.isNative && !_inIframe
          ? claimSocialReceiptAdmission() : null;
      return isMockEnabled().then(function (useMock) {
        var branch = useMock ? "mock" :
          (window.usernode.isNative ? "native" : "qr");
        console.log(_BRIDGE_TAG, "sendTransaction → branch=" + branch,
          "isNative=" + !!window.usernode.isNative,
          "useMock=" + useMock);
        if (useMock) return mockSendTransaction(destination_pubkey, amount, memo, opts);
        if (window.usernode.isNative) {
          return nativeSendTransaction(
            destination_pubkey, amount, memo, opts, admittedReceiptClaim
          );
        }
        return qrSendTransaction(destination_pubkey, amount, memo, opts);
      });
    };
  }

  // =====================================================================
  //  Public API: getTransactions
  // =====================================================================
  if (typeof window.getTransactions !== "function") {
    function mockGetTransactions(filterOptions) {
      return window.getNodeAddress().then(function (addr) {
        var ownerPubkey = (filterOptions && filterOptions.account) ? filterOptions.account : addr;
        return fetch("/__mock/getTransactions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            owner_pubkey: ownerPubkey,
            filterOptions: filterOptions || {},
          }),
        });
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.text().then(function (text) {
            if (resp.status === 404) {
              throw new Error("Mock API not enabled. Start server with `node server.js --local-dev`.");
            }
            throw new Error("Mock getTransactions failed (" + resp.status + "): " + text);
          });
        }
        return resp.json();
      });
    }

    function nativeGetTransactions(filterOptions) {
      var base = window.usernode.transactionsBaseUrl;
      if (!base) {
        return Promise.reject(new Error(
          "transactionsBaseUrl not configured (set window.usernode.transactionsBaseUrl)"
        ));
      }
      return fetch(base + "/transactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(filterOptions || {}),
      }).then(function (resp) {
        if (!resp.ok) {
          return resp.text().then(function (text) {
            throw new Error("getTransactions failed (" + resp.status + "): " + text);
          });
        }
        return resp.json();
      });
    }

    window.getTransactions = function getTransactions(filterOptions) {
      return isMockEnabled().then(function (useMock) {
        if (useMock) return mockGetTransactions(filterOptions);
        if (window.usernode.isNative) return nativeGetTransactions(filterOptions);
        if (window.usernode.transactionsBaseUrl) return nativeGetTransactions(filterOptions);
        return mockGetTransactions(filterOptions);
      });
    };
  }

  // =====================================================================
  //  Public API: signMessage
  // =====================================================================
  if (typeof window.signMessage !== "function") {
    window.signMessage = function signMessage(message) {
      if (window.usernode.isNative) {
        return callNative("signMessage", { message: message });
      }
      return isMockEnabled().then(function (useMock) {
        if (useMock) {
          return window.getNodeAddress().then(function (pubkey) {
            return {
              pubkey: pubkey,
              signature: "mock_signature_" + btoa(message).replace(/=+$/, ""),
            };
          });
        }
        return Promise.reject(new Error(
          "signMessage is not available in QR mode. Use the Usernode mobile app directly."
        ));
      });
    };
  }

  // =====================================================================
  //  Public API: homescreen shortcuts
  //  (usernode.getHomeScreenShortcutSupport / addHomeScreenShortcut)
  // =====================================================================
  //
  // Native-only feature (Flutter WebView JS channel). Support probe
  // resolves one of:
  //   { mechanism: "pinned-shortcut" }                 — Android launcher pin
  //   { mechanism: "widget", widgetInstalled: bool }   — iOS WidgetKit grid
  //   { mechanism: "unsupported" }                     — everywhere else
  //
  // Older app builds silently drop unknown JS-channel methods (the
  // promise would hang forever), so the probe is raced against a short
  // timeout that resolves as unsupported instead of rejecting. Callers
  // can therefore always `await` this and branch on `mechanism`.
  var _SHORTCUT_PROBE_TIMEOUT_MS = 4000;

  window.usernode.getHomeScreenShortcutSupport = function () {
    if (!window.usernode.isNative) {
      return Promise.resolve({ mechanism: "unsupported" });
    }
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        console.log(_BRIDGE_TAG, "getHomeScreenShortcutSupport probe timed" +
          " out (app build predates the feature?) — reporting unsupported");
        resolve({ mechanism: "unsupported" });
      }, _SHORTCUT_PROBE_TIMEOUT_MS);
      callNative("getHomeScreenShortcutSupport", {}).then(
        function (support) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(support && support.mechanism
            ? support
            : { mechanism: "unsupported" });
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          console.warn(_BRIDGE_TAG, "getHomeScreenShortcutSupport failed:",
            err && err.message);
          resolve({ mechanism: "unsupported" });
        }
      );
    });
  };

  // addHomeScreenShortcut({ name, url, icon_url, icon_url_dark }) asks
  // the app to add a homescreen entry that reopens `url` inside the
  // Usernode app. The app shows its own native confirmation UI. Resolves
  // the app's result object ({ added: bool, mechanism, ... }); rejects
  // when the user declines or the environment has no native channel.
  //
  // icon_url_dark is OPTIONAL and appearance-paired: when both are
  // given, icon_url is the LIGHT-appearance asset and icon_url_dark the
  // dark one, and the iOS widget picks between them per system
  // appearance — which is the only way a pinned tile can follow a
  // light/dark flip, since the page isn't running to repaint it (#948).
  // Either field may be an https URL or a `data:image/png;base64,...`
  // URI. Only shells advertising the `homeScreenShortcutDarkIcon`
  // capability store the second asset; older builds ignore the extra
  // arg, and a re-add without it clears the dark slot.
  window.usernode.addHomeScreenShortcut = function (opts) {
    opts = opts || {};
    if (!opts.name || !opts.url) {
      return Promise.reject(new Error(
        "addHomeScreenShortcut requires { name, url }"
      ));
    }
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "Homescreen shortcuts are only available inside the Usernode mobile app."
      ));
    }
    return callNative("addHomeScreenShortcut", {
      name: opts.name,
      url: opts.url,
      icon_url: opts.icon_url || null,
      // Dark-appearance companion asset (see the note above). Null on
      // every caller that doesn't supply one, which is what old shells
      // have always seen.
      icon_url_dark: opts.icon_url_dark || null,
      // Background refresh (e.g. re-sending a missing widget icon): the
      // app skips user-facing follow-ups like the add-the-widget
      // walkthrough.
      silent: opts.silent === true,
    });
  };

  // Shortcut-registry management (widget grid on iOS). Same old-build
  // hazard as the support probe: app builds that predate a method silently
  // drop it, so each call races a timeout instead of hanging forever.
  // Privileged calls first spend up to one probe budget discovering whether
  // capability envelopes are supported, so leave a second budget for the
  // legacy management request itself.
  var _SHORTCUT_MGMT_TIMEOUT_MS = _SHORTCUT_PROBE_TIMEOUT_MS * 2;
  //
  //   getHomeScreenShortcuts()        → { mechanism, items: [{id, name,
  //                                       url, pinnedAtMs}] } or null when
  //                                       the app can't answer (old build /
  //                                       no native channel) — callers
  //                                       should hide management UI on null.
  //   removeHomeScreenShortcut(id)    → { removed: true }; rejects on
  //                                       timeout/error.
  //   reorderHomeScreenShortcuts(ids) → { order: [ids...] }; unknown ids
  //                                       ignored, missing ids appended.
  function callNativeShortcutMgmt(method, args, onTimeout) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        console.warn(_BRIDGE_TAG, method, "timed out (old app build?)");
        onTimeout(resolve, reject);
      }, _SHORTCUT_MGMT_TIMEOUT_MS);
      callNative(method, args).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          // An inconclusive capability probe is a "can't answer", not a
          // native refusal — take the same policy this method already
          // declares for a dropped request (reads resolve their fallback,
          // mutations reject) instead of turning a read into a rejection.
          if (err && err.usernodeKind === "probe-inconclusive") {
            console.warn(_BRIDGE_TAG, method, "probe inconclusive");
            onTimeout(resolve, reject);
            return;
          }
          reject(err);
        }
      );
    });
  }

  window.usernode.getHomeScreenShortcuts = function () {
    if (!window.usernode.isNative) return Promise.resolve(null);
    return callNativeShortcutMgmt("getHomeScreenShortcuts", {}, function (resolve) {
      resolve(null);
    });
  };

  window.usernode.removeHomeScreenShortcut = function (id) {
    if (!id) {
      return Promise.reject(new Error("removeHomeScreenShortcut requires an id"));
    }
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "Homescreen shortcuts are only available inside the Usernode mobile app."
      ));
    }
    return callNativeShortcutMgmt(
      "removeHomeScreenShortcut", { id: id },
      function (_resolve, reject) {
        reject(new Error("removeHomeScreenShortcut is not supported by this app build"));
      }
    );
  };

  window.usernode.reorderHomeScreenShortcuts = function (ids) {
    if (!Array.isArray(ids)) {
      return Promise.reject(new Error("reorderHomeScreenShortcuts requires an array of ids"));
    }
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "Homescreen shortcuts are only available inside the Usernode mobile app."
      ));
    }
    return callNativeShortcutMgmt(
      "reorderHomeScreenShortcuts", { ids: ids },
      function (_resolve, reject) {
        reject(new Error("reorderHomeScreenShortcuts is not supported by this app build"));
      }
    );
  };

  // =====================================================================
  //  Public API: native chrome data (bridge v2)
  //  (usernode.getBridgeInfo / getNodeStatus / getWalletState /
  //   openNativeScreen)
  // =====================================================================
  //
  // Data feeds for SV's web chrome (header node pill and wallet sheet)
  // when running inside the Usernode app — the app-as-SV-chrome
  // migration. Versioned contract: NATIVE-BRIDGE.md in the
  // social-vibecoding repo. Same old-build hazard as the shortcut
  // methods (unknown methods are silently dropped), so every read
  // resolves a safe fallback on timeout instead of hanging or rejecting
  // — callers can always `await` and render "unavailable".

  var _CHROME_PROBE_TIMEOUT_MS = 4000;
  // Readiness includes realm authorization, same-realm revalidation, and one
  // guarded state replay. A cold WebView can legitimately consume several
  // probe windows, so do not let the web wrapper time out and enqueue a second
  // replay while the first native request is still completing.
  var _BRIDGE_READINESS_TIMEOUT_MS = 20000;
  // getWalletState may legitimately take ~10s on a fresh app start (the
  // native wallet provider waits for the node); don't cut it off early.
  var _WALLET_STATE_TIMEOUT_MS = 12000;

  // ── Out-of-band failure record for the chrome reads ───────────────────
  //
  // The reads above must keep RESOLVING a fallback rather than rejecting —
  // every caller `await`s them and renders "unavailable". The cost is that
  // "timed out", "the app reported X" and "the privileged handshake is
  // unavailable" all arrive as the same `null`, which is what made issue
  // #978 undiagnosable from the device. So keep the resolving contract and
  // record the reason beside it.
  //
  // A record is { method, kind, message, at }, with `kind` one of
  // "timeout" | "rejected" | "no-transport" | "not-native" |
  // "probe-inconclusive". It holds a method name plus the app's own error
  // string ONLY: the privileged capability lives in this closure and never
  // reaches an error message, and each frame keeps its own map, so a child
  // frame can only ever read failures of calls it made itself.
  var _lastNativeReadErrors = {};

  // Last CONCLUSIVE getBridgeInfo answer, kept so getBridgeDiagnostics()
  // below can report the installed build synchronously. A degraded probe
  // deliberately does not overwrite it — "don't know" must not erase what
  // we did know.
  var _lastBridgeInfo = null;

  function nativeReadErrorKind(err) {
    return (err && typeof err.usernodeKind === "string")
      ? err.usernodeKind
      : "rejected";
  }

  function recordNativeReadError(method, kind, message) {
    _lastNativeReadErrors[method] = {
      method: method,
      kind: kind,
      message: message || null,
      at: Date.now(),
    };
  }

  // getLastNativeReadError(method) → { method, kind, message, at } for the
  // most recent FAILED chrome read of that method, or null when its last
  // read succeeded (or it was never called). Copied on the way out so a
  // caller cannot mutate the record.
  window.usernode.getLastNativeReadError = function (method) {
    var rec = _lastNativeReadErrors[method];
    if (!rec) return null;
    return {
      method: rec.method,
      kind: rec.kind,
      message: rec.message,
      at: rec.at,
    };
  };

  // getBridgeDiagnostics() → a SYNCHRONOUS, copied snapshot of everything
  // this frame knows about its own bridge: transport, the installed build
  // as last probed, the privileged-handshake outcome and the per-method
  // failure records. Settings renders it and offers it as copyable text,
  // which is what turns "it just says could not load" into a report
  // somebody can act on.
  //
  // It deliberately carries NO capability token and no user data — the
  // token lives in this closure and never reaches a message — and each
  // frame reads only its own map, so an embedded dapp learns nothing about
  // the top frame.
  window.usernode.getBridgeDiagnostics = function () {
    var info = _lastBridgeInfo;
    var privileged = {
      state: _privilegedState.state,
      code: _privilegedState.code,
      kind: _privilegedState.kind,
      message: _privilegedState.message,
      at: _privilegedState.at,
      attempts: _privilegedState.attempts,
    };
    if (_inIframe) {
      // A child frame can never hold the capability, so report the answer
      // that is true for it regardless of what it last attempted.
      privileged.state = "blocked-frame";
      privileged.kind = "no-transport";
      privileged.message =
        "Privileged Usernode methods are only available to the top-level page";
    }
    var lastErrors = {};
    Object.keys(_lastNativeReadErrors).forEach(function (method) {
      var rec = _lastNativeReadErrors[method];
      if (!rec) return;
      lastErrors[method] = {
        method: rec.method,
        kind: rec.kind,
        message: rec.message,
        at: rec.at,
      };
    });
    return {
      isNative: window.usernode.isNative === true,
      isTopFrame: !_inIframe,
      inIframe: _inIframe,
      usesIframeRelay: _useIframeRelay === true,
      hasNativeChannel: _hasNativeChannel === true,
      origin: (typeof location !== "undefined" && location.origin)
        ? location.origin : null,
      bridgeVersion: (info && typeof info.version === "number")
        ? info.version : 0,
      sessionLifecycleProtocol:
        (info && info.sessionLifecycleProtocol === 2) ? 2 : null,
      capabilities: (info && Array.isArray(info.capabilities))
        ? info.capabilities.slice() : [],
      appVersion: (info && info.appVersion) ? String(info.appVersion) : null,
      buildNumber: (info && info.buildNumber) ? String(info.buildNumber) : null,
      privileged: privileged,
      lastErrors: lastErrors,
      collectedAt: Date.now(),
    };
  };

  function callNativeChromeRead(method, args, timeoutMs, fallbackValue) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        console.log(_BRIDGE_TAG, method, "timed out (old app build?)");
        recordNativeReadError(method, "timeout",
          method + " did not respond within " + timeoutMs + "ms");
        resolve(fallbackValue);
      }, timeoutMs);
      callNative(method, args).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          delete _lastNativeReadErrors[method];
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          console.warn(_BRIDGE_TAG, method, "failed:", err && err.message);
          recordNativeReadError(
            method, nativeReadErrorKind(err), err && err.message
          );
          resolve(fallbackValue);
        }
      );
    });
  }

  // getBridgeInfo() → { version, capabilities: [...],
  //   sessionLifecycleProtocol?, appVersion?, buildNumber? }. The optional
  // semantic protocol is deliberately separate from generic bridge version.
  // The optional release identifiers describe the installed
  // Flutter binary and remain on this public probe so SV staging can render
  // them without privileged settings access. Resolves
  // { version: 0, capabilities: [] } outside the app and on old builds,
  // so chrome can always `await` it and gate UI on capabilities
  // (`capabilities.includes('getNodeStatus')` etc), never on version.
  //
  // A probe that FAILS inside the app additionally carries
  // `degraded: true`. The empty shape alone cannot distinguish "this build
  // has no capabilities" from "the one probe timed out", and treating the
  // second as the first is how a cold-start hiccup used to disable
  // privileged calls for the whole document (issue #978). Callers that
  // latch or cache a negative MUST check `degraded` and re-probe;
  // callers that only read `capabilities` need no change.
  window.usernode.getBridgeInfo = function () {
    var empty = { version: 0, capabilities: [] };
    if (!window.usernode.isNative) return Promise.resolve(empty);
    return callNativeChromeRead(
      "getBridgeInfo", {}, _CHROME_PROBE_TIMEOUT_MS, null
    ).then(function (info) {
      if (info && Array.isArray(info.capabilities)) {
        _lastBridgeInfo = info;
        return info;
      }
      return { version: 0, capabilities: [], degraded: true };
    });
  };

  // getNodeStatus() → { status: "synced"|"syncing"|"connecting"|"offline",
  //   localBestHeight, networkBestHeight, connectedPeers, totalPeers }
  // or null. The app also pushes the same snapshot as a
  // `usernode:node-status` CustomEvent on window (once after the explicit
  // listener-readiness handshake and on pill-state transitions) — prefer the
  // event stream over polling.
  window.usernode.getNodeStatus = function () {
    if (!window.usernode.isNative) return Promise.resolve(null);
    return callNativeChromeRead(
      "getNodeStatus", {}, _CHROME_PROBE_TIMEOUT_MS, null
    );
  };

  // getWalletState() → { address, balance (base units, string),
  //   tokenAmount, tokenSymbol, lastUpdatedMs } or null.
  window.usernode.getWalletState = function () {
    if (!window.usernode.isNative) return Promise.resolve(null);
    return callNativeChromeRead(
      "getWalletState", {}, _WALLET_STATE_TIMEOUT_MS, null
    );
  };

  // manageStaking() -> { delegate, delegated_since }. Opens the native
  // delegation screen and resolves after it closes. The native app owns the
  // fixed target, confirmation, persistence, backend sync and node changes;
  // this top-frame wrapper deliberately accepts and sends no staking input.
  window.usernode.manageStaking = function () {
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "manageStaking is only available inside the Usernode mobile app."
      ));
    }
    return callNative("manageStaking", {});
  };

  // openNativeScreen(screen) → true. Pushes an allowlisted native route
  // ("settings" | "profile"). Unlike the reads above this REJECTS on old
  // builds / non-native — a silent no-op would strand the user's tap.
  // The app additionally refuses callers that aren't the SV top frame.
  window.usernode.openNativeScreen = function (screen) {
    if (!screen) {
      return Promise.reject(new Error("openNativeScreen requires a screen"));
    }
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "openNativeScreen is only available inside the Usernode mobile app."
      ));
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error(
          "openNativeScreen is not supported by this app build"
        ));
      }, _CHROME_PROBE_TIMEOUT_MS);
      callNative("openNativeScreen", { screen: screen }).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  };

  // openExternal(url) → true. Hands an http/https URL to the system
  // browser. This is the ONE road out of the app's webview: iOS binds it
  // to the platform's own domains (App-Bound Domains, NATIVE-BRIDGE.md),
  // so an in-page navigation to github.com — a target="_blank" anchor and
  // a window.open alike — is refused by the engine itself, silently. The
  // native handler is pre-existing v1 (wallet era); this wrapper was
  // simply never exposed, which left every external link in the app dead
  // (#1312). Same no-op-proof contract as openNativeScreen: REJECTS on
  // non-native and on old builds, so a caller can fall back to the plain
  // anchor behaviour that is correct everywhere else.
  window.usernode.openExternal = function (url) {
    var parsed = String(url == null ? "" : url);
    if (!/^https?:\/\//i.test(parsed)) {
      return Promise.reject(new Error("openExternal requires an http(s) URL"));
    }
    if (!window.usernode.isNative) {
      return Promise.reject(new Error(
        "openExternal is only available inside the Usernode mobile app."
      ));
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error(
          "openExternal is not supported by this app build"
        ));
      }, _CHROME_PROBE_TIMEOUT_MS);
      callNative("openExternal", { url: parsed }).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  };

  // =====================================================================
  //  Public API: native settings (bridge v3)
  //  (usernode.getSettingsState / setNodeSleepEnabled /
  //   setDebugMode / setFacematchStrict / resetZkChallenge /
  //   requestPermissions / openBatterySettings / logout)
  // =====================================================================
  //
  // Backs the "Usernode app" sections of the Settings modal. Contract:
  // NATIVE-BRIDGE.md. Reads resolve null on old builds / outside the app
  // so callers can capability-gate UI; mutations REJECT on old builds —
  // a silent no-op would leave a toggle lying about its state. The app
  // additionally refuses callers that aren't the SV top frame.

  // getSettingsState assembles platform-permission probes plus native
  // provider reads (the terms lookup alone can take ~5s on a cold
  // start), and every setter resolves the same refreshed snapshot — so
  // they all share this budget rather than the short probe timeout.
  var _SETTINGS_STATE_TIMEOUT_MS = 12000;
  // requestPermissions blocks on an OS permission dialog the user may
  // ponder for a while; the ceiling here is purely defensive.
  var _PERMISSION_REQUEST_TIMEOUT_MS = 120000;

  // Actions REJECT (a silent no-op would leave a toggle lying about its
  // state), but they now record the reason exactly like the reads above.
  // Until this existed a refused privileged ACTION — sign-out, every
  // toggle — left no trace at all: only reads were diagnosable, so a
  // device whose handshake was refused could not be told apart from one
  // that was merely offline.
  function callNativeChromeAction(method, args, timeoutMs) {
    if (!window.usernode.isNative) {
      var offMessage =
        method + " is only available inside the Usernode mobile app.";
      recordNativeReadError(method, "not-native", offMessage);
      return Promise.reject(new Error(offMessage));
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        var message = method + " is not supported by this app build";
        recordNativeReadError(method, "timeout", message);
        reject(new Error(message));
      }, timeoutMs);
      callNative(method, args).then(
        function (v) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          delete _lastNativeReadErrors[method];
          resolve(v);
        },
        function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          recordNativeReadError(
            method, nativeReadErrorKind(err), err && err.message
          );
          reject(err);
        }
      );
    });
  }

  // iOS WebKit's native history gesture. Feature-detect this capability;
  // embedded apps cannot change the trusted shell's navigation policy.
  window.usernode.setBackNavigationEnabled = function (state) {
    if (!state || typeof state.enabled !== 'boolean') {
      return Promise.reject(new Error('enabled must be a boolean'));
    }
    return callNativeChromeAction('setBackNavigationEnabled', {
      enabled: state.enabled,
    }, 3000);
  };

  // captureScreenshot() → { contentType: "image/jpeg", base64 }. Captures
  // the currently visible native app window after the feedback dialog hides.
  // The app enforces the same 4 MB ceiling as the feedback upload endpoint.
  // This is a privileged top-frame action: embedded dapps cannot photograph
  // the surrounding app chrome.
  window.usernode.captureScreenshot = function () {
    return callNativeChromeAction("captureScreenshot", {}, 15000);
  };

  // saveImage({ base64, contentType, filename }) → true. Saves a picture the
  // page already holds (a chat attachment it fetched with the session) to
  // the phone: the photo library on iOS (add-only permission), Pictures on
  // Android. Privileged and top-frame only, like captureScreenshot: an
  // embedded dapp cannot write into somebody's photos. Feature-detect the
  // `saveImage` capability; an old build times out and rejects.
  window.usernode.saveImage = function (args) {
    if (!args || typeof args.base64 !== "string" || !args.base64
        || typeof args.contentType !== "string"
        || args.contentType.indexOf("image/") !== 0) {
      return Promise.reject(new Error("saveImage needs base64 image data"));
    }
    return callNativeChromeAction("saveImage", {
      base64: args.base64,
      contentType: args.contentType,
      filename: typeof args.filename === "string" ? args.filename : "image",
    }, 30000);
  };

  // getSettingsState() → { buildInfo: { appVersion, buildNumber,
  //   nodeVersion, commitHash, branch }, nodeSleepEnabled, debugMode,
  //   facematchStrict, authStatus,
  //   permissions: { platform, exactAlarmGranted, batteryOptDisabled,
  //   deviceManufacturer } } or null. (v4 dropped `termsAccepted` — terms
  //   moved to the session-authed /challenges-api routes — and
  //   `iosKeepAliveActive` with the iOS keep-alive service.)
  //
  // On null, the reason is available out of band from
  // usernode.getLastNativeReadError("getSettingsState"); SV's Settings
  // screen renders it rather than a bare "could not load".
  window.usernode.getSettingsState = function () {
    if (!window.usernode.isNative) {
      recordNativeReadError("getSettingsState", "not-native",
        "getSettingsState is only available inside the Usernode mobile app.");
      return Promise.resolve(null);
    }
    return callNativeChromeRead(
      "getSettingsState", {}, _SETTINGS_STATE_TIMEOUT_MS, null
    );
  };

  // Toggle setters. Each resolves the refreshed settings state (same
  // shape as getSettingsState) so callers re-render from one source of
  // truth instead of assuming the write landed.
  window.usernode.setNodeSleepEnabled = function (enabled) {
    return callNativeChromeAction(
      "setNodeSleepEnabled", { enabled: !!enabled },
      _SETTINGS_STATE_TIMEOUT_MS
    );
  };

  window.usernode.setDebugMode = function (enabled) {
    return callNativeChromeAction(
      "setDebugMode", { enabled: !!enabled }, _SETTINGS_STATE_TIMEOUT_MS
    );
  };

  window.usernode.setFacematchStrict = function (enabled) {
    return callNativeChromeAction(
      "setFacematchStrict", { enabled: !!enabled },
      _SETTINGS_STATE_TIMEOUT_MS
    );
  };

  // resetZkChallenge() → true. Destructive: confirmation is the
  // caller's job (web-side confirm, native commit).
  window.usernode.resetZkChallenge = function () {
    return callNativeChromeAction(
      "resetZkChallenge", {}, _SETTINGS_STATE_TIMEOUT_MS
    );
  };

  // requestPermissions() → refreshed settings state plus { granted }.
  // May pend on an OS permission dialog.
  window.usernode.requestPermissions = function () {
    return callNativeChromeAction(
      "requestPermissions", {}, _PERMISSION_REQUEST_TIMEOUT_MS
    );
  };

  // requestNotificationPermission() → refreshed settings state plus
  // { granted }. The notification permission alone: on Android the
  // POST_NOTIFICATIONS dialog, where requestPermissions() is the
  // block-production chain (exact alarms, battery). The app has served it
  // since the granular permission surface; SV asks it at its own moments
  // (NativeChrome.notifyWhenReady, frontend/src/features/notify-ask/).
  // May pend on the OS dialog.
  window.usernode.requestNotificationPermission = function () {
    return callNativeChromeAction(
      "requestNotificationPermission", {}, _PERMISSION_REQUEST_TIMEOUT_MS
    );
  };

  // signInWithProvider({ provider, nonce }) → { idToken }. The app's own
  // Sign in with Apple or Google sheet, for the sign-in sheet's buttons
  // inside the app, whose web view the providers' own pages refuse.
  // `nonce` is the server's (POST /api/auth/oauth/:provider/native/start);
  // Apple's sheet carries its SHA-256. Rejects with usernodeCode
  // "cancelled" when the person closes the sheet. Feature-detect the
  // capability signInWithApple / signInWithGoogle, never the version.
  // May pend on the provider's sheet, like a permission dialog.
  window.usernode.signInWithProvider = function (options) {
    var provider = options && options.provider;
    var nonce = options && options.nonce;
    if ((provider !== "apple" && provider !== "google") ||
        typeof nonce !== "string" || !nonce) {
      return Promise.reject(new Error("provider (apple or google) and nonce are required"));
    }
    return callNativeChromeAction(
      "signInWithProvider", { provider: provider, nonce: nonce },
      _PERMISSION_REQUEST_TIMEOUT_MS
    );
  };

  // openBatterySettings() → true. Android: opens the system battery
  // optimization settings for the app.
  window.usernode.openBatterySettings = function () {
    return callNativeChromeAction(
      "openBatterySettings", {}, _CHROME_PROBE_TIMEOUT_MS
    );
  };

  // openNotificationSettings() → true. Opens the OS notification settings
  // page for the app.
  //
  // This is the ONLY way back from a determined-denied iOS notification
  // permission: once the user has said no, requestPermissions() resolves
  // immediately and presents no dialog at all, so a screen offering only
  // "request" is a tap that does nothing forever. Settings → Usernode app
  // routes there through NativeChrome.decideNotificationTap.
  //
  // Capability-gated and fails FAST — a build that positively advertises
  // a capability list without this method rejects with usernodeKind
  // "unsupported" rather than pending on the probe ceiling, so the caller
  // can render manual instructions instead of a spinner nobody can clear.
  // An inconclusive probe (degraded, or a build with no list) still calls
  // through: "don't know" must not disable the only way out.
  window.usernode.openNotificationSettings = function () {
    if (!window.usernode.isNative) {
      var offMessage =
        "openNotificationSettings is only available inside the Usernode mobile app.";
      recordNativeReadError("openNotificationSettings", "not-native", offMessage);
      return Promise.reject(new Error(offMessage));
    }
    return window.usernode.getBridgeInfo().then(function (info) {
      var caps = info && info.capabilities;
      if (info && info.degraded !== true && Array.isArray(caps) &&
          caps.length > 0 && caps.indexOf("openNotificationSettings") === -1) {
        var message =
          "openNotificationSettings is not supported by this app build";
        var err = new Error(message);
        err.usernodeKind = "unsupported";
        recordNativeReadError("openNotificationSettings", "unsupported", message);
        return Promise.reject(err);
      }
      return callNativeChromeAction(
        "openNotificationSettings", {}, _CHROME_PROBE_TIMEOUT_MS
      );
    });
  };

  // prepareForLogin() -> true. Root-owned terminal preflight used only by an
  // anonymous native shell before it asks Social to mint a web session. It is
  // privileged but deliberately carries no realm-session claim: a recovered
  // native A may predate this JavaScript document.
  window.usernode.prepareForLogin = function () {
    return callNativeChromeAction(
      "prepareForLogin", {}, _PERMISSION_REQUEST_TIMEOUT_MS
    );
  };

  // Public-data preparation precedes the short-lived authentication handoff.
  // Native owns download progress/retry. Do not impose an action timeout on
  // this wait; realm closure/pagehide rejects its pending request instead.
  window.usernode.prepareProvingParameters = function () {
    if (!window.usernode.isNative) {
      return Promise.reject(new Error("Proof tools require the native app"));
    }
    var generation = _realmSessionGeneration;
    var cancel;
    var cancelled = new Promise(function (_, reject) {
      cancel = function (reason) {
        reject(taggedNativeError(reason ||
          "Native session changed during preparation", "session-changed"));
      };
    });
    // Register before capability bootstrap: it may still be awaiting native
    // permission when identity publication or navigation closes this realm.
    _realmPreparations.add(cancel);
    var preparing = callNative("prepareProvingParameters", {}).then(function (ready) {
      if (_realmSessionGeneration !== generation) {
        throw taggedNativeError("Native session changed during preparation",
          "session-changed");
      }
      if (ready !== true) throw new Error("Native proof tools are not ready");
      return true;
    });
    return Promise.race([preparing, cancelled]).finally(function () {
      _realmPreparations.delete(cancel);
    });
  };

  // Root-owned, trusted top frame only. Native installs the HttpOnly cookie;
  // the result contains public identity/attempt metadata, never credentials.
  window.usernode.restoreWebSession = function () {
    return callNativeChromeAction('restoreWebSession', {}, 45000);
  };

  // logout() → true. Social clears its web session and caches first, then
  // invokes this terminal action. Native owns the hard stop/drain and
  // identity/credential cleanup before replacing the old document.
  window.usernode.logout = function () {
    return callNativeChromeAction("logout", {}, _SETTINGS_STATE_TIMEOUT_MS);
  };

  // =====================================================================
  //  Public API: atomic native-session establishment (protocol 2)
  // =====================================================================
  // The opaque realm claim never leaves this closure. Callers receive only
  // the committed receipt's non-secret public status; subsequent session-
  // bound calls carry the claim automatically.
  var _NATIVE_ESTABLISH_TIMEOUT_MS = 120000;
  var _OPAQUE_ATTEMPT_RE = /^nsa_[A-Za-z0-9_-]{43}$/;
  var _CANONICAL_U64_RE = /^(0|[1-9][0-9]*)$/;
  var _MAX_U64 = "18446744073709551615";
  var _VALIDATED_CODE_RE = /^[a-z0-9_]{1,64}$/;

  function requireExactObject(value, keys, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(label + " must be an object");
    }
    var actual = Object.keys(value).sort();
    var expected = keys.slice().sort();
    if (actual.length !== expected.length) {
      throw new Error(label + " has unexpected fields");
    }
    for (var i = 0; i < expected.length; i++) {
      if (actual[i] !== expected[i]) {
        throw new Error(label + " has unexpected fields");
      }
    }
    return value;
  }

  function requireCanonicalString(value, label) {
    if (typeof value !== "string" || !value || value !== value.trim()) {
      throw new Error(label + " must be a non-empty canonical string");
    }
    return value;
  }

  function requireNativeIdentity(value) {
    requireExactObject(value, ["participantId", "accountId", "address"],
      "native identity");
    if (typeof value.participantId !== "string" ||
        !/^[1-9][0-9]*$/.test(value.participantId)) {
      throw new Error("native identity participantId is invalid");
    }
    var walletless = value.accountId === null && value.address === null;
    if (!walletless && (value.accountId === null || value.address === null)) {
      throw new Error("native identity wallet fields must be present together");
    }
    return Object.freeze({
      participantId: value.participantId,
      accountId: walletless ? null : requireCanonicalString(value.accountId,
        "native identity accountId"),
      address: walletless ? null : requireCanonicalString(value.address,
        "native identity address"),
    });
  }

  function requireRuntimeStatus(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("runtimeStatus is invalid");
    }
    if (value.state === "running" || value.state === "notStarted") {
      requireExactObject(value, ["state"], "runtimeStatus");
      return Object.freeze({ state: value.state });
    }
    requireExactObject(value, ["state", "validatedCode"], "runtimeStatus");
    if (value.state !== "startFailed" ||
        typeof value.validatedCode !== "string" ||
        !_VALIDATED_CODE_RE.test(value.validatedCode)) {
      throw new Error("runtimeStatus is invalid");
    }
    return Object.freeze({
      state: "startFailed",
      validatedCode: value.validatedCode,
    });
  }

  function requireCanonicalU64(value) {
    if (typeof value !== "string" || !_CANONICAL_U64_RE.test(value) ||
        value.length > _MAX_U64.length ||
        (value.length === _MAX_U64.length && value > _MAX_U64)) {
      throw new Error("nativeRevision is not a canonical u64 string");
    }
    return value;
  }

  function requireNativeEstablishResult(value, attemptId) {
    requireExactObject(value, [
      "protocol", "attemptId", "nativeRevision", "identity",
      "runtimeStatus", "receiptStatus", "realmSessionClaim",
    ], "native establishment result");
    if (value.protocol !== 2 || value.attemptId !== attemptId ||
        value.receiptStatus !== "committedReady") {
      throw new Error("native establishment result does not match the request");
    }
    var identity = requireNativeIdentity(value.identity);
    var runtimeStatus = requireRuntimeStatus(value.runtimeStatus);
    if ((identity.accountId === null) !==
        (runtimeStatus.state === "notStarted")) {
      throw new Error("native identity and runtimeStatus are inconsistent");
    }
    var publicStatus = Object.freeze({
      protocol: 2,
      attemptId: attemptId,
      nativeRevision: requireCanonicalU64(value.nativeRevision),
      identity: identity,
      runtimeStatus: runtimeStatus,
      receiptStatus: "committedReady",
    });
    return {
      claim: requireCanonicalString(value.realmSessionClaim,
        "realmSessionClaim"),
      publicStatus: publicStatus,
    };
  }

  window.usernode.establishNativeSession = function (payload) {
    try {
      requireExactObject(payload, [
        "attemptId", "desiredRuntime",
      ], "native establishment request");
    } catch (err) {
      return Promise.reject(err);
    }
    if (payload.desiredRuntime !== "running" ||
        !_OPAQUE_ATTEMPT_RE.test(payload.attemptId)) {
      return Promise.reject(new Error("native establishment request is invalid"));
    }
    var request = Object.freeze({
      attemptId: payload.attemptId,
      desiredRuntime: "running",
    });
    var requestKey = JSON.stringify(request);
    var generation = _realmSessionGeneration;

    if (_realmSession) {
      if (_realmSession.attemptId === request.attemptId &&
          _realmSession.requestKey === requestKey) {
        return Promise.resolve(_realmSession.publicStatus);
      }
      return Promise.reject(taggedNativeError(
        "A different native session is already established for this page",
        "native-session-conflict"
      ));
    }
    if (_realmEstablishLease) {
      if (_realmEstablishLease.generation === generation &&
          _realmEstablishLease.requestKey === requestKey) {
        return _realmEstablishLease.promise;
      }
      return Promise.reject(taggedNativeError(
        "A different native session establishment is already in progress",
        "native-session-conflict"
      ));
    }

    var lease = {
      generation: generation,
      attemptId: request.attemptId,
      requestKey: requestKey,
      promise: null,
    };
    _realmEstablishLease = lease;
    lease.promise = callNativeChromeAction(
      "establishNativeSession", request, _NATIVE_ESTABLISH_TIMEOUT_MS
    ).then(function (raw) {
      if (_realmEstablishLease !== lease ||
          _realmSessionGeneration !== generation) {
        throw taggedNativeError(
          "Native session establishment was superseded",
          "session-changed"
        );
      }
      var accepted = requireNativeEstablishResult(raw, request.attemptId);
      _realmSession = {
        claim: accepted.claim,
        generation: generation,
        attemptId: request.attemptId,
        requestKey: requestKey,
        publicStatus: accepted.publicStatus,
      };
      _realmEstablishLease = null;
      return accepted.publicStatus;
    }).then(null, function (err) {
      if (_realmEstablishLease === lease) _realmEstablishLease = null;
      throw err;
    });
    return lease.promise;
  };

  // markPrivilegedBridgeReady() → { ready: true }. Social calls this only
  // after every native-event listener is installed. Native binds readiness to
  // this exact JavaScript realm and replays current native event state; it
  // deliberately does not infer listener readiness from WebView callbacks.
  window.usernode.markPrivilegedBridgeReady = function () {
    if (!window.usernode.isNative) return Promise.resolve({ ready: false });
    return window.usernode.getBridgeInfo().then(function (info) {
      if (info && info.degraded === true) {
        throw taggedNativeError(
          "Native bridge probe was inconclusive", "probe-inconclusive"
        );
      }
      var capabilities = info && info.capabilities;
      if (!Array.isArray(capabilities) ||
          capabilities.indexOf("privilegedBridgeReady") === -1) {
        return { ready: false };
      }
      return callNativeChromeAction(
        "markPrivilegedBridgeReady", {}, _BRIDGE_READINESS_TIMEOUT_MS
      );
    });
  };

  // =====================================================================
  //  Public API: Social activity notifications
  // =====================================================================
  // These methods are available only to the trusted top-level Social shell
  // and use the same per-realm capability as the other native settings
  // actions. Push content and credentials never cross this bridge; a tap
  // exposes one opaque notification id after the normal v4 session admission.

  var _SOCIAL_PUSH_TIMEOUT_MS = 12000;
  var _SOCIAL_PUSH_PERMISSION_TIMEOUT_MS = 120000;
  // Shorter than the push timeouts because nothing waits on it: the
  // appearance publish is fire-and-forget presentation state whose only
  // consumer is the NEXT cold launch, and on a build that does not know the
  // method the timeout IS the answer. Long enough to clear a cold-start
  // stall, short enough that a boot-time probe never holds a handle open.
  var _APPEARANCE_TIMEOUT_MS = 4000;

  window.usernode.getSocialPushState = function () {
    if (!window.usernode.isNative) return Promise.resolve(null);
    return callNativeChromeRead(
      "getSocialPushState", {}, _SOCIAL_PUSH_TIMEOUT_MS, null
    );
  };

  window.usernode.setSocialPushEnabled = function (enabled) {
    return callNativeChromeAction(
      "setSocialPushEnabled", { enabled: !!enabled },
      _SOCIAL_PUSH_PERMISSION_TIMEOUT_MS
    );
  };

  window.usernode.claimPendingSocialNotification = function () {
    return callNativeChromeAction(
      "claimPendingSocialNotification", {}, _SOCIAL_PUSH_TIMEOUT_MS
    );
  };

  window.usernode.ackPendingSocialNotification = function (notificationId) {
    return callNativeChromeAction(
      "ackPendingSocialNotification", { notificationId: notificationId },
      _SOCIAL_PUSH_TIMEOUT_MS
    );
  };

  // setSocialBadgeCount(count) → sets the OS homescreen icon badge to the
  // given unread total (0 clears it). Additive capability (#1445):
  // feature-detect via getBridgeInfo().capabilities before calling — the
  // Flutter shell only advertises 'setSocialBadgeCount' on builds where
  // the call has a visible effect, and older builds never see it. The
  // value is authoritative and idempotent (last write wins); producer
  // requirements live in NATIVE-BRIDGE.md.
  window.usernode.setSocialBadgeCount = function (count) {
    return callNativeChromeAction(
      "setSocialBadgeCount", { count: count }, _SOCIAL_PUSH_TIMEOUT_MS
    );
  };

  // setBuildActivity(activity) → { supported, started?, pushToken? }. The
  // iOS Live Activity for a project's first version being built: its name,
  // the stage and the time left on the Lock Screen and in the Dynamic
  // Island, ending with "<name> is live". The caller is the maker's App tab
  // and made screen (frontend/src/features/app-frame/build-activity.ts);
  // the contract is NATIVE-BRIDGE.md, "Build Live Activity".
  //
  // Privileged and top-frame only: it puts the page's words on the Lock
  // Screen, which no hosted app may do. It touches no native session, so it
  // carries no realm claim.
  //
  // Additive capability, and fail-safe rather than fail-closed: nothing
  // waits on it, so every way of not showing anything resolves
  // `{ supported: false }`. Outside the app, on a build that does not
  // advertise `setBuildActivity` (iOS before 16.1, Android, an older
  // build), or when the call is dropped and the timeout passes. A native
  // answer that refuses the call (`errorInfo.code` `invalid_args` or
  // `failed`) rejects with that code as `err.usernodeCode`, for the caller
  // to log. Only the contract's keys cross, in both directions.
  var _BUILD_ACTIVITY_TIMEOUT_MS = 10000;
  var _BUILD_ACTIVITY_KEYS = [
    "activityId", "state", "title", "stage", "detail",
    "startedAt", "etaAt", "deepLink", "endedTitle",
  ];

  function buildActivityReply(value) {
    if (!value || value.supported !== true) return { supported: false };
    var reply = { supported: true, started: value.started === true };
    if (typeof value.pushToken === "string" && value.pushToken) {
      reply.pushToken = value.pushToken;
    }
    return reply;
  }

  window.usernode.setBuildActivity = function (activity) {
    if (!window.usernode.isNative || _inIframe) {
      return Promise.resolve({ supported: false });
    }
    var args = {};
    for (var i = 0; i < _BUILD_ACTIVITY_KEYS.length; i++) {
      var key = _BUILD_ACTIVITY_KEYS[i];
      if (activity && activity[key] !== undefined) args[key] = activity[key];
    }
    var known = _lastBridgeInfo
      ? Promise.resolve(_lastBridgeInfo)
      : window.usernode.getBridgeInfo();
    return known.then(function (info) {
      var capabilities = info && info.capabilities;
      if (!Array.isArray(capabilities) ||
          capabilities.indexOf("setBuildActivity") === -1) {
        return { supported: false };
      }
      return new Promise(function (resolve, reject) {
        var done = false;
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          recordNativeReadError(
            "setBuildActivity", "timeout",
            "setBuildActivity is not supported by this app build"
          );
          resolve({ supported: false });
        }, _BUILD_ACTIVITY_TIMEOUT_MS);
        callNative("setBuildActivity", args).then(
          function (value) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            delete _lastNativeReadErrors.setBuildActivity;
            resolve(buildActivityReply(value));
          },
          function (err) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            recordNativeReadError(
              "setBuildActivity", nativeReadErrorKind(err), err && err.message
            );
            reject(err);
          }
        );
      });
    });
  };

  // setAppearance({ scheme, background }) → tells the native shell which
  // appearance the page settled on, so the NEXT cold launch can paint that
  // colour before this document exists.
  //
  // WHY THIS IS A BRIDGE METHOD AND NOT A STYLESHEET. The shell's theme
  // lives in this WebView's localStorage; the app's lives in its own
  // SharedPreferences (`app:theme_mode`). Nothing carried a value between
  // them, so the app could only guess from the OS — and guessed wrong for
  // everyone who picked Dark on a light-mode phone, painting a white launch
  // screen ahead of a near-black shell. The colour a launch screen needs is
  // needed BEFORE any web code runs, so the only way to have it is to have
  // been told last time.
  //
  //   scheme      "dark" | "light" — the RESOLVED appearance, never the
  //               tri-state stored mode: the shell has already folded
  //               `system` against the OS preference by the time this is
  //               called, and the app must not re-resolve it.
  //   background  the page ground as `#rrggbb`, so a shell build can match
  //               the exact colour rather than approximating with black.
  //
  // UNPRIVILEGED ON PURPOSE. It carries no account state and reveals
  // nothing, and the launch it is fixing is the one before sign-in — a
  // privileged envelope would make it unavailable in exactly the case it
  // exists for.
  //
  // Additive capability: feature-detect `setAppearance` via
  // getBridgeInfo().capabilities before calling. Older builds drop the
  // unknown method silently and lose only the improvement; producer
  // requirements live in NATIVE-BRIDGE.md.
  window.usernode.setAppearance = function (appearance) {
    var scheme = appearance && appearance.scheme === "dark" ? "dark" : "light";
    var background = appearance && appearance.background;
    var args = { scheme: scheme };
    if (typeof background === "string" && /^#[0-9a-fA-F]{6}$/.test(background)) {
      args.background = background.toLowerCase();
    }
    return callNativeChromeAction(
      "setAppearance", args, _APPEARANCE_TIMEOUT_MS
    );
  };

  // setStatusBarTone({ tone }) → tells the native shell the tone of the
  // page ground UNDER the status bar right now, so it can draw the clock and
  // battery glyphs that read on it (#26). The app's own theme picks them
  // otherwise, and that theme is the shell's appearance, which is wrong
  // over a surface with a tone of its own: the always-dark fullscreen
  // staging preview, or a running app's page colour.
  //
  //   tone  "dark" (light glyphs) | "light" (dark glyphs) | null, which
  //         clears the override and hands the bar back to the app's theme.
  //         Anything else is sent as null.
  //
  // UNPRIVILEGED and NOT PERSISTED, like setAppearance: presentation state
  // with no account in it, true only for as long as this document says so.
  // Same short timeout, for the same reason: nothing waits on it, and on a
  // build that does not know the method the timeout is the answer.
  //
  // Additive capability: feature-detect `setStatusBarTone` via
  // getBridgeInfo().capabilities before calling (NativeChrome does). Older
  // builds drop the unknown method, the call rejects after the timeout,
  // and they lose only the improvement; producer requirements live in
  // NATIVE-BRIDGE.md.
  window.usernode.setStatusBarTone = function (state) {
    var tone = state && (state.tone === "dark" || state.tone === "light")
      ? state.tone : null;
    return callNativeChromeAction(
      "setStatusBarTone", { tone: tone }, _APPEARANCE_TIMEOUT_MS
    );
  };

  // shellPainted() → tells the native shell that this document's first
  // screen is drawn, so it can fade out the cover it keeps over the web view
  // on a cold launch. It takes no arguments and is sent at most once per
  // document (NativeChrome._initShellPainted decides when).
  //
  // UNPRIVILEGED, like setStatusBarTone: presentation state with no account
  // in it, and the launch it is for is often the one before sign-in. Same
  // short timeout: nothing waits on the answer.
  //
  // Additive capability: feature-detect `shellPainted` via
  // getBridgeInfo().capabilities before calling (NativeChrome does). Older
  // builds drop the unknown method, the call rejects after the timeout, and
  // they keep the launch they had; producer requirements live in
  // NATIVE-BRIDGE.md.
  window.usernode.shellPainted = function () {
    return callNativeChromeAction("shellPainted", {}, _APPEARANCE_TIMEOUT_MS);
  };

  // =====================================================================
  //  Public API: LLM access (usernode.requestLlmAccess / getLlmAccess /
  //  getLlmUsage)
  // =====================================================================
  //
  // Consent flow for the platform's app-LLM proxy (issue #34). These do
  // NOT ride the native relay above — they target the Usernode Social
  // Vibecoding shell (the parent page owning the app iframe), which
  // listens for the distinct `__usernode_llm` message family and opens
  // a platform-owned consent dialog. An app cannot approve itself.
  //
  //   usernode.getLlmAccess()      → { granted, dailyCapCents?, allowByok? }
  //       read-only: the current user's grant state for this app.
  //   usernode.requestLlmAccess()  → same shape (plus declined: true
  //       when the user picked "Not now"); opens the consent dialog
  //       when no active grant exists.
  //   usernode.getLlmUsage()       → { granted: true, spentCentsToday,
  //       dailyCapCents } or { granted: false } (issue #655) —
  //       read-only usage meter: today's per-app spend vs the cap.
  //       spentCentsToday may be fractional cents and is
  //       approximately real-time. Never opens the consent dialog.
  //
  // All reject on a short ack-timeout when there is no parent shell
  // (standalone page, non-SV host, or an old shell that predates the
  // feature). After the shell acks, requestLlmAccess waits much longer
  // — the user is reading a dialog.
  //
  // Recommended app pattern: the app SERVER calls the proxy
  // (USERNODE_LLM_PROXY_URL) and surfaces its 403 grant_required to the
  // frontend, which calls usernode.requestLlmAccess() and retries.
  (function () {
    var _LLM_ACK_TIMEOUT_MS = 15000;
    var _LLM_DECISION_TIMEOUT_MS = 5 * 60 * 1000;
    var _llmPending = {};

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_llm || !data.id) return;
      var entry = _llmPending[data.id];
      if (!entry) return;
      if (data.__usernode_llm === "ack") {
        // Shell received the request; the user may take a while now.
        if (entry.ackTimer) { clearTimeout(entry.ackTimer); entry.ackTimer = null; }
        return;
      }
      if (data.__usernode_llm === "response") {
        delete _llmPending[data.id];
        if (entry.ackTimer) clearTimeout(entry.ackTimer);
        if (entry.timer) clearTimeout(entry.timer);
        if (data.error) entry.reject(new Error(data.error));
        else entry.resolve(data.value);
      }
    });

    function llmCall(type, extra) {
      return new Promise(function (resolve, reject) {
        if (window === window.parent) {
          reject(_needsHomeroom(
            "LLM access requires the Usernode platform shell (not available standalone).",
            type === "request-access" ? "ai" : null
          ));
          return;
        }
        var id = "llm-" + String(Date.now()) + "-" +
          Math.random().toString(16).slice(2);
        var entry = { resolve: resolve, reject: reject, ackTimer: null, timer: null };
        _llmPending[id] = entry;
        entry.ackTimer = setTimeout(function () {
          if (!_llmPending[id]) return;
          delete _llmPending[id];
          if (entry.timer) clearTimeout(entry.timer);
          reject(new Error(
            "Usernode shell did not respond — not running inside the platform, " +
            "or the host page predates LLM access."
          ));
        }, _LLM_ACK_TIMEOUT_MS);
        entry.timer = setTimeout(function () {
          if (!_llmPending[id]) return;
          delete _llmPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          reject(new Error("LLM access request timed out."));
        }, _LLM_DECISION_TIMEOUT_MS);
        try {
          console.log(_BRIDGE_TAG, "llm → parent:", type, "id", id);
          var message = { __usernode_llm: type, id: id };
          if (extra) {
            for (var key in extra) {
              if (Object.prototype.hasOwnProperty.call(extra, key)) message[key] = extra[key];
            }
          }
          window.parent.postMessage(message, "*");
        } catch (err) {
          delete _llmPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          if (entry.timer) clearTimeout(entry.timer);
          reject(err);
        }
      });
    }

    if (typeof window.usernode.requestLlmAccess !== "function") {
      window.usernode.requestLlmAccess = function requestLlmAccess(opts) {
        // Pictures are a separate consent from text AI access. An app that
        // asks for pictures says so, so a grant made before they existed is
        // widened only after the person sees the dialog again.
        return llmCall("request-access", opts && opts.pictures ? { pictures: true } : null);
      };
    }
    if (typeof window.usernode.getLlmAccess !== "function") {
      window.usernode.getLlmAccess = function getLlmAccess() {
        return llmCall("get-access");
      };
    }
    if (typeof window.usernode.getLlmUsage !== "function") {
      window.usernode.getLlmUsage = function getLlmUsage() {
        return llmCall("get-usage");
      };
    }
  })();

  // Gated browser capabilities (#2219) — additive within v1.
  //
  // The powerful capabilities reach an app by Permissions Policy
  // DELEGATION: the shell's `allow` attribute on this frame, and nothing
  // else. Nine of them are gated on a per-user, per-app grant that the
  // platform asks for in its own dialog:
  //
  //   geolocation  microphone  camera  display-capture
  //   usb  serial  hid  bluetooth  midi
  //
  // (`clipboard-write` and `pointer-lock` are delegated to every app and
  // need none of this.)
  //
  // WHY THE PLATFORM ASKS AND NOT JUST THE BROWSER. Under permission
  // delegation a cross-origin child's request is attributed to the
  // TOP-LEVEL origin, so the browser's own prompt names the platform
  // rather than your app, and its answer is remembered for the platform
  // origin — which would mean every app inheriting it silently. The
  // platform's prompt is the one that can name the app that is actually
  // asking.
  //
  // DECLARE FIRST. A capability your app has not declared in `dapp.json`
  // is refused before any dialog is shown:
  //
  //   "permissions": [
  //     { "capability": "microphone", "reason": "Records your voice notes" }
  //   ]
  //
  // USE IT WHEN YOU NEED IT, not at startup. Call requestPermission() on
  // the tap that needs the capability, then use the ordinary web API:
  //
  //   btn.onclick = function () {
  //     usernode.requestPermission("microphone").then(function (r) {
  //       if (r.state !== "granted") return showWhyWeNeedIt();
  //       if (!r.active) return;  // the shell is reloading us; see below
  //       return navigator.mediaDevices.getUserMedia({ audio: true });
  //     });
  //   };
  //
  // `active` is the one field worth reading twice. A container policy is
  // computed when the frame NAVIGATES, so a capability granted just now
  // cannot apply to the document that asked for it. On that first grant
  // the platform tells the user the app will reopen, and reloads this
  // frame — so `active: false` means "granted, and you are about to be
  // reloaded": stop, do not call the web API, and let the reload land.
  // Every later launch delegates it up front and resolves `active: true`
  // with no dialog and no reload at all.
  //
  // ONCE OR ALWAYS. The dialog offers "Allow this time" beside "Always
  // allow". `scope` says which: "always" is saved (Settings lists it), and
  // "once" lasts only while the app stays open, so the next launch asks
  // again. Either way, a fresh grant reloads the frame.
  //
  // KEEP YOUR PLACE across that reload. Pass where the person is as
  // `place` (anything JSON, up to 16 KB), and read it back once the app
  // has reloaded. The platform keeps it for you, for a few minutes, once:
  //
  //   btn.onclick = function () {
  //     usernode.requestPermission("camera", { place: { screen: "photo" } })
  //       .then(function (r) { if (r.state === "granted" && r.active) openCamera(); });
  //   };
  //   usernode.takeSavedPlace().then(function (place) {
  //     if (place && place.screen === "photo") showPhotoScreen();
  //   }).catch(function () {});  // standalone: no platform, no place
  //
  // Standalone (no shell), every call rejects — the same stance as
  // requestLlmAccess. hasCapability() is the exception: it reads this
  // document's own policy, so it answers anywhere.
  (function () {
    var _PERM_ACK_TIMEOUT_MS = 15000;
    var _PERM_DECISION_TIMEOUT_MS = 5 * 60 * 1000;
    var _permPending = {};

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_permission || !data.id) return;
      var entry = _permPending[data.id];
      if (!entry) return;
      if (data.__usernode_permission === "ack") {
        // The shell has the request; the user may sit on the dialog now.
        if (entry.ackTimer) { clearTimeout(entry.ackTimer); entry.ackTimer = null; }
        return;
      }
      if (data.__usernode_permission === "response") {
        delete _permPending[data.id];
        if (entry.ackTimer) clearTimeout(entry.ackTimer);
        if (entry.timer) clearTimeout(entry.timer);
        if (data.error) entry.reject(new Error(data.error));
        else entry.resolve(data.value);
      }
    });

    function permissionCall(type, capability, extra) {
      return new Promise(function (resolve, reject) {
        if (window === window.parent) {
          reject(_needsHomeroom(
            "App permissions require the Usernode platform shell (not available standalone).",
            type === "request" ? "permission" : null
          ));
          return;
        }
        var id = "perm-" + String(Date.now()) + "-" +
          Math.random().toString(16).slice(2);
        var entry = { resolve: resolve, reject: reject, ackTimer: null, timer: null };
        _permPending[id] = entry;
        entry.ackTimer = setTimeout(function () {
          if (!_permPending[id]) return;
          delete _permPending[id];
          if (entry.timer) clearTimeout(entry.timer);
          reject(new Error(
            "Usernode shell did not respond — not running inside the platform, " +
            "or the host page predates app permissions."
          ));
        }, _PERM_ACK_TIMEOUT_MS);
        entry.timer = setTimeout(function () {
          if (!_permPending[id]) return;
          delete _permPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          reject(new Error("Permission request timed out."));
        }, _PERM_DECISION_TIMEOUT_MS);
        try {
          console.log(_BRIDGE_TAG, "permission → parent:", type, capability || "", "id", id);
          var message = {
            __usernode_permission: type,
            id: id,
            capability: capability || null,
          };
          if (extra && extra.place !== undefined) message.place = extra.place;
          window.parent.postMessage(message, "*");
        } catch (err) {
          delete _permPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          if (entry.timer) clearTimeout(entry.timer);
          reject(err);
        }
      });
    }

    // Does THIS document hold the delegation right now? Synchronous, and
    // the only call here that works standalone, because it reads the
    // document's own Permissions Policy rather than asking the shell.
    // `true` where the browser exposes no way to ask, so treat it as
    // "try it and see" rather than a guarantee.
    if (typeof window.usernode.hasCapability !== "function") {
      window.usernode.hasCapability = function hasCapability(capability) {
        if (!capability) return false;
        try {
          var policy = document.permissionsPolicy || document.featurePolicy;
          if (!policy || typeof policy.allowsFeature !== "function") return true;
          return !!policy.allowsFeature(capability);
        } catch (err) {
          return true;
        }
      };
    }

    // Ask for one capability, prompting the user if this app does not
    // already hold it. Resolves { capability, state, active, reason, scope }.
    // `options.place` is kept by the platform across the reload a grant
    // causes; read it back with takeSavedPlace().
    // `state` is "granted" or "denied"; on a denial `reason` is
    // "declined" (the user said no), "not_declared" (missing from
    // dapp.json) or "unknown_capability". Asking about one of the two
    // UNGATED capabilities resolves granted and active with reason
    // "ungated", so a caller can ask about any capability uniformly
    // rather than having to know which ones the platform gates.
    if (typeof window.usernode.requestPermission !== "function") {
      window.usernode.requestPermission = function requestPermission(capability, options) {
        var place = options && typeof options === "object" ? options.place : undefined;
        return permissionCall("request", capability, { place: place });
      };
    }

    // The place this app passed requestPermission({ place }) before a grant
    // reloaded it, or null. Read once: a second call answers null.
    if (typeof window.usernode.takeSavedPlace !== "function") {
      window.usernode.takeSavedPlace = function takeSavedPlace() {
        return permissionCall("take-place", null).then(function (r) {
          return r && r.place !== undefined ? r.place : null;
        });
      };
    }

    // Read the current state without ever prompting. Same shape as
    // requestPermission's answer, so a UI can render an "enable" button
    // from it before the user commits to anything.
    if (typeof window.usernode.getPermission !== "function") {
      window.usernode.getPermission = function getPermission(capability) {
        return permissionCall("get", capability);
      };
    }

    // The whole picture for this app: what it declared, what this user
    // granted, and what is live in this document. Never prompts.
    if (typeof window.usernode.getPermissions !== "function") {
      window.usernode.getPermissions = function getPermissions() {
        return permissionCall("get-all", null);
      };
    }
  })();

  // App file storage (#752) — additive within v1.
  //
  // usernode.uploadFile(file, { visibility }) stores a user-picked image
  // platform-side and resolves { id, url, ... } — the app persists `url`
  // (and `id`, for deletion) in its own DB. usernode.deleteFile(id)
  // removes one of the CURRENT USER's own uploads (app-wide takedowns go
  // through the server-side /api/app-storage API instead).
  // usernode.getStorageUsage() is the read-only quota meter.
  //
  // Same shell-relay mechanics as the LLM consent flow above: the iframe
  // posts a `__usernode_storage` message to window.parent and the
  // platform shell (public/js/app-view.js) performs the authenticated
  // upload with its own session — the bridge never holds a credential.
  // All three reject when there's no platform shell (standalone/dev);
  // feature-detect by calling and handling rejection, same stance as
  // requestLlmAccess.
  /* __USERNODE_STORAGE_BEGIN__ */
  (function () {
    var _ST_ACK_TIMEOUT_MS = 15000;
    // The largest per-kind cap (a video clip); the server enforces each
    // kind's own limit. Generous, but bounded so a dropped relay can't
    // hang the app.
    var _ST_RESULT_TIMEOUT_MS = 600000;
    var _ST_MAX_FILE_BYTES = 100 * 1024 * 1024; // mirror of the largest server cap
    var _stPending = {};

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_storage || !data.id) return;
      var entry = _stPending[data.id];
      if (!entry) return;
      if (data.__usernode_storage === "ack") {
        if (entry.ackTimer) { clearTimeout(entry.ackTimer); entry.ackTimer = null; }
        return;
      }
      if (data.__usernode_storage === "response") {
        delete _stPending[data.id];
        if (entry.ackTimer) clearTimeout(entry.ackTimer);
        if (entry.timer) clearTimeout(entry.timer);
        if (data.error) {
          // The platform's structured code rides along as err.code
          // (file_too_large, app_quota_exceeded, storage_unavailable, …),
          // so an app can tell a full quota from an outage (#5028).
          var err = new Error(data.error);
          if (typeof data.code === "string" && data.code) err.code = data.code;
          entry.reject(err);
        } else entry.resolve(data.value);
      }
    });

    function storageCall(type, payload, transfer) {
      return new Promise(function (resolve, reject) {
        if (window === window.parent) {
          reject(_needsHomeroom(
            "File storage requires the Usernode platform shell (not available standalone).",
            type === "upload" ? "files" : null
          ));
          return;
        }
        var id = "storage-" + String(Date.now()) + "-" +
          Math.random().toString(16).slice(2);
        var entry = { resolve: resolve, reject: reject, ackTimer: null, timer: null };
        _stPending[id] = entry;
        entry.ackTimer = setTimeout(function () {
          if (!_stPending[id]) return;
          delete _stPending[id];
          if (entry.timer) clearTimeout(entry.timer);
          reject(new Error(
            "Usernode shell did not respond — not running inside the platform, " +
            "or the host page predates file storage."
          ));
        }, _ST_ACK_TIMEOUT_MS);
        entry.timer = setTimeout(function () {
          if (!_stPending[id]) return;
          delete _stPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          reject(new Error("File storage request timed out."));
        }, _ST_RESULT_TIMEOUT_MS);
        try {
          var msg = { __usernode_storage: type, id: id };
          if (payload) {
            for (var k in payload) {
              if (Object.prototype.hasOwnProperty.call(payload, k)) msg[k] = payload[k];
            }
          }
          console.log(_BRIDGE_TAG, "storage → parent:", type, "id", id);
          window.parent.postMessage(msg, "*", transfer || []);
        } catch (err) {
          delete _stPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          if (entry.timer) clearTimeout(entry.timer);
          reject(err);
        }
      });
    }

    if (typeof window.usernode.uploadFile !== "function") {
      window.usernode.uploadFile = function uploadFile(file, opts) {
        opts = opts || {};
        if (!file || typeof file.arrayBuffer !== "function") {
          return Promise.reject(new Error(
            "uploadFile expects a File or Blob (e.g. from an <input type=\"file\">)."
          ));
        }
        if (file.size > _ST_MAX_FILE_BYTES) {
          var tooLarge = new Error(
            "File too large (max " + Math.round(_ST_MAX_FILE_BYTES / 1024 / 1024) + " MB)."
          );
          tooLarge.code = "file_too_large";
          return Promise.reject(tooLarge);
        }
        var filename = String(opts.filename || file.name || "upload").slice(0, 256);
        var visibility = opts.visibility === "private" ? "private" : "public";
        // Outside Homeroom there is nowhere to send it: refuse now, while the
        // tap that chose the file still counts as one (#7883), instead of
        // reading the whole file first.
        if (window === window.parent) {
          return Promise.reject(_needsHomeroom(
            "File storage requires the Usernode platform shell (not available standalone).", "files"
          ));
        }
        return file.arrayBuffer().then(function (buf) {
          return storageCall("upload", {
            filename: filename,
            visibility: visibility,
            bytes: buf,
          }, [buf]);
        });
      };
    }
    if (typeof window.usernode.deleteFile !== "function") {
      window.usernode.deleteFile = function deleteFile(fileId) {
        return storageCall("delete", { fileId: String(fileId || "") });
      };
    }
    if (typeof window.usernode.getStorageUsage !== "function") {
      window.usernode.getStorageUsage = function getStorageUsage() {
        return storageCall("get-usage", null);
      };
    }
  })();
  /* __USERNODE_STORAGE_END__ */

  // Reporting a post (#7788) — additive within v1.
  //
  // usernode.reportContent({ id, text, author }) opens Homeroom's own report
  // form over the app, for one post somebody made inside it. `id` is the
  // app's own id for the post and is required; `text` is the post's words
  // and `author` the name the app shows on it. The person picks a reason
  // there and Homeroom's moderators get the report.
  //
  // Resolves { opened: true } once the form is up. It never says whether a
  // report was sent, or by whom: an app must not be able to tell the person
  // it is about. Rejects with err.code: `invalid_content` (no id),
  // `sign_in_required`, `busy` (a form is already open) or
  // `unavailable_here` (a preview, or no Homeroom around the app). An app
  // served outside Homeroom hides its Report button.
  /* __USERNODE_REPORT_BEGIN__ */
  (function () {
    var _REP_TIMEOUT_MS = 15000;
    var _repPending = {};

    function reportError(message, code) {
      var err = new Error(message);
      err.code = code;
      return err;
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_report !== "response" || !data.id) return;
      var entry = _repPending[data.id];
      if (!entry) return;
      delete _repPending[data.id];
      clearTimeout(entry.timer);
      if (data.error) entry.reject(reportError(data.error, data.code || "unavailable_here"));
      else entry.resolve({ opened: true });
    });

    if (typeof window.usernode.reportContent !== "function") {
      window.usernode.reportContent = function reportContent(content) {
        content = content || {};
        var postId = String(content.id == null ? "" : content.id).trim();
        if (!postId || postId.length > 200) {
          return Promise.reject(reportError(
            "reportContent expects the post's id (at most 200 characters).", "invalid_content"));
        }
        if (window === window.parent) {
          _noteNeedsHomeroom("report");
          return Promise.reject(reportError(
            "Reporting a post needs Homeroom around the app.", "unavailable_here"));
        }
        return new Promise(function (resolve, reject) {
          var id = "report-" + String(Date.now()) + "-" +
            Math.random().toString(16).slice(2);
          _repPending[id] = {
            resolve: resolve,
            reject: reject,
            timer: setTimeout(function () {
              delete _repPending[id];
              reject(reportError("Homeroom did not answer.", "unavailable_here"));
            }, _REP_TIMEOUT_MS),
          };
          window.parent.postMessage({
            __usernode_report: "open",
            id: id,
            postId: postId,
            text: String(content.text == null ? "" : content.text).slice(0, 4000),
            author: String(content.author == null ? "" : content.author).slice(0, 100),
          }, "*");
        });
      };
    }
  })();
  /* __USERNODE_REPORT_END__ */

  // User directory (#1195) — additive within v1.
  //
  // usernode.lookupUser(handle) answers "does this Usernode handle
  // exist?" and usernode.searchUsers(prefix) drives an invite/@-mention
  // typeahead over the REAL platform roster — so an app never has to
  // approximate a directory from the users it happens to have seen.
  //
  // Both resolve `{ id, username }` shapes and NOTHING else. Existence of
  // a handle is already public (every username is a route key at
  // /u/<username>); no profile data, email, locale or app-membership
  // signal is reachable through either call.
  //
  // Same shell-relay mechanics as file storage above: the iframe posts a
  // `__usernode_directory` message to window.parent and the platform
  // shell (public/js/app-view.js) performs the authenticated lookup with
  // its own session — the bridge never holds a credential. This works in
  // STAGING as well as production, because the relay is the signed-in
  // user's browser session rather than the per-app token that staging
  // containers are never given.
  //
  // Both REJECT when there's no platform shell (standalone/dev). That is
  // deliberate and differs from usernode.getUserLocale, which resolves a
  // fallback: guessing a default is right for a preference and wrong for
  // an existence check, where a silent "nobody exists" would read as a
  // real answer. Feature-detect by calling and handling rejection, then
  // degrade OPEN — accept the handle the user typed rather than blocking
  // on an answer the app could not obtain.
  /* __USERNODE_DIRECTORY_BEGIN__ */
  (function () {
    var _DIR_ACK_TIMEOUT_MS = 15000;
    // A directory read is one indexed query — far shorter than the
    // upload budget above, so a stalled relay surfaces quickly to a
    // typeahead instead of hanging it.
    var _DIR_RESULT_TIMEOUT_MS = 20000;
    var _DIR_MAX_LIMIT = 25; // mirror of the server clamp
    var _dirPending = {};

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_directory || !data.id) return;
      var entry = _dirPending[data.id];
      if (!entry) return;
      if (data.__usernode_directory === "ack") {
        if (entry.ackTimer) { clearTimeout(entry.ackTimer); entry.ackTimer = null; }
        return;
      }
      if (data.__usernode_directory === "response") {
        delete _dirPending[data.id];
        if (entry.ackTimer) clearTimeout(entry.ackTimer);
        if (entry.timer) clearTimeout(entry.timer);
        if (data.error) entry.reject(new Error(data.error));
        else entry.resolve(data.value);
      }
    });

    function directoryCall(type, payload) {
      return new Promise(function (resolve, reject) {
        if (window === window.parent) {
          reject(_needsHomeroom(
            "User directory requires the Usernode platform shell (not available standalone).", "people"
          ));
          return;
        }
        var id = "directory-" + String(Date.now()) + "-" +
          Math.random().toString(16).slice(2);
        var entry = { resolve: resolve, reject: reject, ackTimer: null, timer: null };
        _dirPending[id] = entry;
        entry.ackTimer = setTimeout(function () {
          if (!_dirPending[id]) return;
          delete _dirPending[id];
          if (entry.timer) clearTimeout(entry.timer);
          reject(new Error(
            "Usernode shell did not respond — not running inside the platform, " +
            "or the host page predates the user directory."
          ));
        }, _DIR_ACK_TIMEOUT_MS);
        entry.timer = setTimeout(function () {
          if (!_dirPending[id]) return;
          delete _dirPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          reject(new Error("User directory request timed out."));
        }, _DIR_RESULT_TIMEOUT_MS);
        try {
          var msg = { __usernode_directory: type, id: id };
          if (payload) {
            for (var k in payload) {
              if (Object.prototype.hasOwnProperty.call(payload, k)) msg[k] = payload[k];
            }
          }
          console.log(_BRIDGE_TAG, "directory → parent:", type, "id", id);
          window.parent.postMessage(msg, "*");
        } catch (err) {
          delete _dirPending[id];
          if (entry.ackTimer) clearTimeout(entry.ackTimer);
          if (entry.timer) clearTimeout(entry.timer);
          reject(err);
        }
      });
    }

    // Resolves { found: boolean, user: { id, username } | null } and,
    // when a case-collided pair matched with no exact-case winner,
    // ambiguous: true — ask the user which one they meant rather than
    // silently picking. `user.username` is always the canonical stored
    // casing, so persist THAT, not what was typed.
    if (typeof window.usernode.lookupUser !== "function") {
      window.usernode.lookupUser = function lookupUser(username) {
        var handle = String(username == null ? "" : username).trim();
        if (!handle) {
          return Promise.reject(new Error("lookupUser expects a username."));
        }
        return directoryCall("lookup", { username: handle });
      };
    }
    // Resolves { users: [{ id, username }], has_more: boolean }.
    // Case-insensitive PREFIX match — 'ali' finds 'alice', not 'natalie'.
    if (typeof window.usernode.searchUsers !== "function") {
      window.usernode.searchUsers = function searchUsers(prefix, opts) {
        opts = opts || {};
        var q = String(prefix == null ? "" : prefix).trim();
        if (!q) return Promise.resolve({ users: [], has_more: false });
        var limit = parseInt(opts.limit, 10);
        if (!isFinite(limit) || limit < 1) limit = 10;
        if (limit > _DIR_MAX_LIMIT) limit = _DIR_MAX_LIMIT;
        return directoryCall("search", { q: q, limit: limit });
      };
    }
  })();
  /* __USERNODE_DIRECTORY_END__ */

  // =====================================================================
  //  Public API: user locale (usernode.getUserLocale) — additive within v1
  // =====================================================================
  //
  // Platform-level user language preference (SV issue #757). The user
  // picks a language once in the platform's Settings; apps read it as
  // their DEFAULT locale instead of guessing from navigator.language.
  //
  //   usernode.getUserLocale() → { locale: "id" } or { locale: null }
  //       when the user has no platform preference set. NEVER rejects —
  //       a null answer is meaningful ("auto — use device language").
  //
  // Like the LLM family above, this targets the SV shell (the parent
  // page owning the app iframe) via a distinct `__usernode_locale`
  // message family — the shell answers instantly from its cached user,
  // so there is no ack stage, just a short timeout. Fallbacks, in order:
  // the `locale` claim of the iframe's `?token=` JWT (captured at script
  // load — SPA routers rewrite location.search later), then null. No
  // signature verification on the fallback — same display-level-reads
  // rationale as autoConfigureFromIframeToken above.
  //
  // The shell also PUSHES changes: when the user switches language in
  // the platform Settings while an app is open, the shell posts
  // { __usernode_locale: "changed", locale } and the bridge re-dispatches
  // it as a `usernode:locale-changed` CustomEvent on window with
  // detail { locale } (same convention as `usernode:node-status`).
  // Apps following the platform default should listen and re-render.
  (function () {
    var _LOCALE_TIMEOUT_MS = 3000;
    var _localePending = {};

    // Capture the JWT `locale` claim once at load (mirrors
    // autoConfigureFromIframeToken — kept separate so that path stays
    // untouched).
    var _tokenLocale = null;
    try {
      if (typeof location !== "undefined" && location.search) {
        var _lp = new URLSearchParams(location.search);
        var _ltok = _lp.get("token");
        if (_ltok) {
          var _lparts = _ltok.split(".");
          if (_lparts.length >= 2) {
            var _lpayload = _lparts[1].replace(/-/g, "+").replace(/_/g, "/");
            while (_lpayload.length % 4) _lpayload += "=";
            var _ldecoded = JSON.parse(atob(_lpayload));
            if (_ldecoded && typeof _ldecoded.locale === "string" && _ldecoded.locale.trim()) {
              _tokenLocale = _ldecoded.locale.trim();
            }
          }
        }
      }
    } catch (_) { /* ignore parse errors — fall through to null */ }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_locale) return;
      if (data.__usernode_locale === "changed") {
        try {
          window.dispatchEvent(new CustomEvent("usernode:locale-changed", {
            detail: { locale: typeof data.locale === "string" ? data.locale : null },
          }));
        } catch (_) {}
        return;
      }
      if (data.__usernode_locale === "response" && data.id) {
        var entry = _localePending[data.id];
        if (!entry) return;
        delete _localePending[data.id];
        if (entry.timer) clearTimeout(entry.timer);
        var value = data.value && typeof data.value.locale === "string"
          ? { locale: data.value.locale }
          : { locale: null };
        entry.resolve(value);
      }
    });

    if (typeof window.usernode.getUserLocale !== "function") {
      window.usernode.getUserLocale = function getUserLocale() {
        return new Promise(function (resolve) {
          var fallback = { locale: _tokenLocale };
          if (window === window.parent) {
            // Standalone (no shell): the JWT claim is the best we have.
            resolve(fallback);
            return;
          }
          var id = "locale-" + String(Date.now()) + "-" +
            Math.random().toString(16).slice(2);
          var entry = { resolve: resolve, timer: null };
          _localePending[id] = entry;
          entry.timer = setTimeout(function () {
            if (!_localePending[id]) return;
            delete _localePending[id];
            // No shell answer (non-SV host, or a shell predating the
            // feature) — fall back to the JWT claim, then null.
            resolve(fallback);
          }, _LOCALE_TIMEOUT_MS);
          try {
            window.parent.postMessage({ __usernode_locale: "get", id: id }, "*");
          } catch (err) {
            delete _localePending[id];
            if (entry.timer) clearTimeout(entry.timer);
            resolve(fallback);
          }
        });
      };
    }
  })();

  // =====================================================================
  //  Public API: safe-area insets (usernode.safeAreaInsets) — additive v1
  // =====================================================================
  //
  // Screen safe areas inside the app frame (SV issue #970).
  //
  // `env(safe-area-inset-*)` resolves to 0px inside a cross-origin iframe
  // in every engine, so an app embedded in the platform shell cannot see
  // the notch or the home indicator — every safe-area rule it writes is
  // silently inert. The shell used to compensate by reserving the bottom
  // strip itself, which is what left apps visibly cut off short of a
  // phone's rounded bottom edge. Now the frame runs edge-to-edge and the
  // shell FORWARDS the insets that apply to this frame's rect over a
  // `__usernode_safe_area` message family. This block turns them into:
  //
  //   1. CSS custom properties on <html> — `--un-safe-inset-top` /
  //      `-right` / `-bottom` / `-left`, in px. The usernode-native kit's
  //      CSS reads them as `var(--un-safe-inset-bottom,
  //      env(safe-area-inset-bottom, 0px))`, so kit bars, sheets, toasts
  //      and nav bars inset themselves with no app change at all. Apps
  //      with custom fixed chrome should use the same `var(..., env(...))`
  //      form — it works both inside the shell and standalone.
  //   2. `usernode.safeAreaInsets` — { top, right, bottom, left } in px,
  //      all zeros until the first answer arrives.
  //   3. A `usernode:safe-area-changed` CustomEvent on window with the
  //      same object as `detail` (same convention as
  //      `usernode:locale-changed`), for apps that lay out in JS.
  //
  //   4. `--un-kb-inset` and the `un-kb` class on <html>, from the same
  //      message's `keyboard` field. This USED to say the app's own
  //      visualViewport already reported the keyboard correctly inside the
  //      frame. It does not, and that assumption is why every app's
  //      bottom-anchored UI was dead to the keyboard: an iframe's
  //      visualViewport describes the FRAME, the keyboard does not resize the
  //      frame, so the kit's tracker — innerHeight minus visualViewport.height
  //      — computes 0 in here, forever. Measured with a docked keyboard and a
  //      field in the frame focused: the shell read 810/450/360 while the
  //      frame read 709/709/0 at the same moment. The shell can see it, so the
  //      shell forwards it, and the kit's existing CSS (.un-kb-avoid,
  //      .un-sheet, .un-panel-body, .un-action-sheet, .un-modal) plus any app
  //      consuming the var start receiving a real number with no change of
  //      their own. The kit's in-frame tracker does not fight this: computing
  //      0 every time, it never writes the property at all.
  //
  // Standalone (no parent frame, or a host that never answers) the
  // properties are deliberately left UNSET rather than zeroed, so the
  // `env()` fallback in that `var()` form wins — which is the correct
  // value outside an iframe. There is nothing to time out on.
  //
  // One exception. At an app's own address, somebody who is not signed in
  // sees Homeroom's sign-up bar over the bottom of the page (the guest block
  // below). While it shows, `--un-safe-inset-bottom` is set to the device's
  // own bottom inset plus the space the bar takes, so whatever an app keeps
  // off the bottom of the screen keeps off the bar too. When the bar closes
  // the property is unset again. `usernode.safeAreaInsets` and the event say
  // the same: from the time the bar is drawn they carry the device's own
  // insets, with the bar added to `bottom` for as long as it shows. The other
  // three properties stay unset throughout.
  /* __USERNODE_SAFE_AREA_BEGIN__ */
  // (bottom, insets): what --un-safe-inset-bottom is, or null to unset it,
  // and the four numbers in px, or null to leave them as they are. Called by
  // the guest block alone, which never draws the bar inside a frame.
  var _insetForSignUpBar = null;
  (function () {
    var EDGES = ["top", "right", "bottom", "left"];
    var _insets = { top: 0, right: 0, bottom: 0, left: 0 };

    window.usernode.safeAreaInsets = _insets;

    function normalize(value) {
      if (!value || typeof value !== "object") return null;
      var out = {};
      for (var i = 0; i < EDGES.length; i++) {
        var n = Number(value[EDGES[i]]);
        out[EDGES[i]] = isFinite(n) && n > 0 ? n : 0;
      }
      return out;
    }

    // The keyboard travels in the same message but memoizes separately: it
    // moves while the four edges sit still, so folding it into `apply`'s
    // `changed` check below would swallow every keyboard event.
    var _keyboard = 0;

    function applyKeyboard(value) {
      if (!value || typeof value !== "object") return;
      var n = Number(value.keyboard);
      var next = isFinite(n) && n > 0 ? Math.round(n) : 0;
      if (next === _keyboard) return;
      _keyboard = next;
      try {
        document.documentElement.style.setProperty("--un-kb-inset", next + "px");
        document.documentElement.classList.toggle("un-kb", next > 0);
      } catch (_) {}
      try {
        window.dispatchEvent(new CustomEvent("usernode:keyboard-changed", {
          detail: { inset: next },
        }));
      } catch (_) {}
    }

    function applyAll(value) {
      applyKeyboard(value);
      apply(value);
    }

    function apply(value, cssIsSet) {
      var next = normalize(value);
      if (!next) return;
      var changed = false;
      for (var i = 0; i < EDGES.length; i++) {
        if (_insets[EDGES[i]] !== next[EDGES[i]]) changed = true;
      }
      if (!changed) return;
      for (var j = 0; j < EDGES.length; j++) {
        _insets[EDGES[j]] = next[EDGES[j]];
        if (cssIsSet) continue;
        try {
          document.documentElement.style.setProperty(
            "--un-safe-inset-" + EDGES[j],
            next[EDGES[j]] + "px"
          );
        } catch (_) {}
      }
      try {
        window.dispatchEvent(new CustomEvent("usernode:safe-area-changed", {
          detail: {
            top: _insets.top,
            right: _insets.right,
            bottom: _insets.bottom,
            left: _insets.left,
          },
        }));
      } catch (_) {}
    }

    var _barHasRoom = false;
    _insetForSignUpBar = function (bottom, insets) {
      try {
        var style = document.documentElement.style;
        if (bottom) style.setProperty("--un-safe-inset-bottom", bottom);
        else if (_barHasRoom) style.removeProperty("--un-safe-inset-bottom");
        _barHasRoom = !!bottom;
      } catch (_) {}
      if (insets) apply(insets, true);
    };

    // Standalone: no shell to ask, and env() already works here. Leave the
    // custom properties unset so CSS falls through to it.
    if (window === window.parent) return;

    var _getId = "safe-area-" + String(Date.now()) + "-" +
      Math.random().toString(16).slice(2);

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_safe_area) return;
      // The shell PUSHES `changed` on rotation, keyboard/toolbar moves and
      // whenever the frame's rect shifts; `response` answers our startup
      // request. Both carry the same value shape.
      if (data.__usernode_safe_area === "changed") {
        applyAll(data.value);
        return;
      }
      if (data.__usernode_safe_area === "response" && data.id === _getId) {
        applyAll(data.value);
      }
    });

    // Ask once at load so an app never has to wait for a resize to learn
    // its insets — and so a `changed` posted before this listener existed
    // can't be missed. A host that doesn't answer simply leaves the
    // properties unset (see above).
    try {
      window.parent.postMessage(
        { __usernode_safe_area: "get", id: _getId },
        "*"
      );
    } catch (_) {}
  })();
  /* __USERNODE_SAFE_AREA_END__ */

  // =====================================================================
  //  Public API: platform theme (usernode.theme) — additive within v1
  // =====================================================================
  //
  // The viewer's resolved platform theme, "light" or "dark" (issue #3257).
  //
  // An app in the platform frame cannot see the viewer's Light/Dark choice
  // on its own: `prefers-color-scheme` inside a cross-origin frame follows
  // the OS, not the shell around it, so a viewer who picked Dark on a
  // light-mode OS saw every app light. The shell forwards the RESOLVED
  // theme (never "system") two ways, and this block turns both into:
  //
  //   1. `usernode.theme` — "light" | "dark", or null standalone or before
  //      the shell has said. Seeded synchronously from `?un-theme=` on
  //      the frame URL, so a bootstrap that runs after this <script> can
  //      read it before first paint.
  //   2. A `usernode:theme-changed` CustomEvent on window, `detail`
  //      `{ theme }`, whenever it changes (the shell pushes one on every
  //      theme change; nothing reloads the app).
  //
  // It reports only. The app decides what dark means for it, so nothing
  // here writes a class, an attribute or a style. (The bridge's own QR
  // transaction card reads it too: see qrTheme.)
  /* __USERNODE_THEME_BEGIN__ */
  (function () {
    function normalize(value) {
      return value === "dark" || value === "light" ? value : null;
    }

    var seeded = null;
    try {
      seeded = normalize(new URLSearchParams(window.location.search).get("un-theme"));
    } catch (_) {}
    window.usernode.theme = seeded;

    // Standalone: no shell, and prefers-color-scheme is the right signal.
    if (window === window.parent) return;

    function apply(value) {
      var next = normalize(value && value.theme);
      if (!next || next === window.usernode.theme) return;
      window.usernode.theme = next;
      try {
        window.dispatchEvent(new CustomEvent("usernode:theme-changed", {
          detail: { theme: next },
        }));
      } catch (_) {}
    }

    var _getId = "theme-" + String(Date.now()) + "-" +
      Math.random().toString(16).slice(2);

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || !data.__usernode_theme) return;
      if (data.__usernode_theme === "changed") {
        apply(data.value);
        return;
      }
      if (data.__usernode_theme === "response" && data.id === _getId) {
        apply(data.value);
      }
    });

    // Ask once at load: the URL value is only as fresh as the frame's last
    // navigation, and a `changed` posted before this listener existed
    // must not be missed.
    try {
      window.parent.postMessage({ __usernode_theme: "get", id: _getId }, "*");
    } catch (_) {}
  })();
  /* __USERNODE_THEME_END__ */

  // =====================================================================
  //  Public API: preview clock (usernode.now) - additive within v1
  // =====================================================================
  //
  // A staging preview can be shown as of a chosen moment, so a change that
  // only shows at certain times (an evening-before reminder, a weekly rota,
  // a deadline) can be seen before anyone votes on it. When a change
  // declares a moment, the platform opens its preview with `?un-now=<ISO
  // instant>` on the frame URL (src/services/preview-clock.js). This block
  // turns that into:
  //
  //   1. `usernode.now()`: a Date. The real time, or on a preview opened at
  //      a moment, that moment plus the time since the page loaded, so
  //      clocks on the page still tick.
  //   2. `usernode.previewNow`: the moment the page was opened at, as an ISO
  //      string, or null. When it is set, the page sends `usernode.now()`
  //      to its own server as the `x-usernode-now` header, and the server
  //      reads it into `req.now` only when USERNODE_ENV is "staging".
  //
  // PRODUCTION IGNORES IT. A production app is served over https at one
  // clean label under the apps domain (`<slug>.<apps domain>`), the same
  // test the platform link below uses, and on such a page `un-now` is never
  // read. A preview (`<slug>--s<id>`), the before & after copies and a
  // local run (plain http) honour it. The platform only ever adds it to a
  // preview's address. Only a full ISO instant with a zone (Z or +hh:mm) is
  // taken.
  /* __USERNODE_CLOCK_BEGIN__ */
  (function () {
    var INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

    function productionHost() {
      try {
        if (window.location.protocol !== "https:") return false;
        var host = String(window.location.hostname || "").toLowerCase();
        var dot = host.indexOf(".");
        if (dot <= 0) return false;
        if (host.slice(0, dot).indexOf("--") !== -1) return false;
        // `<slug>.localhost` and other single-label parents are dev hosts.
        return host.slice(dot + 1).indexOf(".") !== -1;
      } catch (_) {
        return true;
      }
    }

    var offset = 0;
    var seeded = null;
    try {
      var raw = new URLSearchParams(window.location.search).get("un-now");
      var at = raw && INSTANT.test(raw) ? Date.parse(raw) : NaN;
      if (isFinite(at) && !productionHost()) {
        seeded = new Date(at).toISOString();
        offset = at - Date.now();
      }
    } catch (_) {}

    window.usernode.previewNow = seeded;
    window.usernode.now = function () {
      return new Date(Date.now() + offset);
    };
  })();
  /* __USERNODE_CLOCK_END__ */

  // #1581: iOS paints the embedding iframe's background behind a rubber-band
  // scroll, not the child document's html background. Publish the document's
  // solid ground so the host can paint that surface too. This is automatic:
  // existing apps get the fix when they next load the shared bridge.
  /* __USERNODE_BACKGROUND_BEGIN__ */
  (function () {
    if (window === window.parent) return;
    var lastColor;
    var queued = false;

    // Computed sRGB colors become a small, unambiguous wire value. Transparent
    // roots fall through to body; images/gradients retain their solid ground.
    function opaqueHex(value) {
      if (typeof value !== "string") return null;
      if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
      var match = /^rgba?\(([^)]+)\)$/i.exec(value);
      if (!match) return null;
      var channels = match[1].trim().split(/[\s,\/]+/).map(Number);
      if (channels.length !== 3 && channels.length !== 4) return null;
      if (channels.length === 4 && channels[3] !== 1) return null;
      var hex = "#";
      for (var i = 0; i < 3; i++) {
        var n = channels[i];
        if (!isFinite(n) || n < 0 || n > 255) return null;
        hex += Math.round(n).toString(16).padStart(2, "0");
      }
      return hex;
    }

    function publish() {
      queued = false;
      if (!document.body) return;
      try {
        var color = opaqueHex(window.getComputedStyle(document.documentElement).backgroundColor)
          || opaqueHex(window.getComputedStyle(document.body).backgroundColor);
        if (color === lastColor) return;
        lastColor = color;
        window.parent.postMessage({ __usernode_background: "changed", color: color }, "*");
      } catch (_) {}
    }

    function schedule() {
      if (queued) return;
      queued = true;
      // Coalesce theme/style changes, including in a parked (hidden) app.
      setTimeout(publish, 0);
    }

    function hasStyles(node) {
      if (!node || node.nodeType !== 1) return false;
      if (node.tagName === "STYLE" || node.tagName === "LINK") return true;
      return !!(node.querySelector && node.querySelector('style, link[rel~="stylesheet"]'));
    }

    function start() {
      if (typeof MutationObserver === "function") {
        // Watch theme attributes on the document roots, not every game cell.
        var roots = new MutationObserver(schedule);
        roots.observe(document.documentElement, { attributes: true });
        if (document.body) roots.observe(document.body, { attributes: true });
        // React apps can insert their stylesheet after DOMContentLoaded. Only
        // stylesheet changes schedule a read; routine game DOM updates do not.
        var styles = new MutationObserver(function (records) {
          for (var i = 0; i < records.length; i++) {
            var r = records[i];
            var target = r.target.nodeType === 3 ? r.target.parentElement : r.target;
            if (target && target.tagName === "STYLE") { schedule(); return; }
            var nodes = Array.from(r.addedNodes || []).concat(Array.from(r.removedNodes || []));
            if (nodes.some(hasStyles)) { schedule(); return; }
          }
        });
        styles.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      }
      publish();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
    window.addEventListener("load", schedule);
    window.addEventListener("pageshow", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("load", function (e) {
      if (e.target && e.target.tagName === "LINK") schedule();
    }, true);
    try {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", schedule);
      else if (mq.addListener) mq.addListener(schedule);
    } catch (_) {}
  })();
  /* __USERNODE_BACKGROUND_END__ */

  // The app's first screen, drawn. Homeroom opens an app behind a cover that
  // shows its icon and name, and lifts the cover once the frame's document
  // has loaded, which is usually before the app's own data has arrived: the
  // viewer then watches the page assemble itself, a skeleton and then the
  // real screen. `usernode.ready()` lets an app keep the cover up until its
  // first real screen is drawn, so it opens in one step:
  //
  //   usernode.ready(load());  // a promise that settles after the first render
  //   usernode.ready();        // or "drawn now", called once after rendering
  //
  // With a promise, the cover waits for it to settle, fulfilled or rejected
  // (an error screen is a first screen too). Homeroom lifts the cover after a
  // few seconds regardless (AppView.LAUNCH_READY_CAP_MS), so an app whose
  // promise never settles is never hidden for long. Only the first call
  // counts, and outside a Homeroom frame it does nothing.
  /* __USERNODE_READY_BEGIN__ */
  (function () {
    var called = false;
    function post(state) {
      if (window === window.parent) return;
      try { window.parent.postMessage({ __usernode_ready: state }, "*"); } catch (_) {}
    }
    window.usernode.ready = function (firstRender) {
      if (called) return;
      called = true;
      if (firstRender && typeof firstRender.then === "function") {
        // Said at once, while the page is still loading, so the shell knows
        // to wait past the frame's load event for the "drawn" that follows.
        post("waiting");
        var drawn = function () { post("drawn"); };
        firstRender.then(drawn, drawn);
        return;
      }
      post("drawn");
    };
  })();
  /* __USERNODE_READY_END__ */

  // Templates. An app that offers itself as a template (dapp.json's
  // `template` block) can be tried first: its demo lets a visitor switch
  // parts on and off and choose a look. `usernode.template.setPicks(picks)`
  // tells Homeroom what they chose, so "Use as template" starts their own
  // version from it:
  //
  //   usernode.template.setPicks({ tools: ["polls", "rides"], look: "porch" });
  //
  // `picks` is a plain object: an option group's id to one choice id (a
  // group that picks one) or to an array of choice ids (a group that picks
  // many). Call it again whenever the picks change; the last call wins.
  // Homeroom keeps it for this app in the visitor's browser, checks it
  // against the template when they make their own, and sends no reply.
  // Outside a Homeroom frame it does nothing.
  /* __USERNODE_TEMPLATE_BEGIN__ */
  (function () {
    window.usernode.template = window.usernode.template || {};
    window.usernode.template.setPicks = function (picks) {
      if (window === window.parent) return;
      if (!picks || typeof picks !== "object" || Array.isArray(picks)) return;
      try {
        window.parent.postMessage({ __usernode_template: true, type: "picks", picks: picks }, "*");
      } catch (_) {}
    };
  })();
  /* __USERNODE_TEMPLATE_END__ */


  // Engaged-use readiness and input lease.  A parent frame load alone cannot
  // distinguish an app document from a browser/proxy error document, so the
  // shell probes this installed bridge after each navigation.  Only this
  // generation may answer, and only browser-trusted input refreshes activity.
  /* __USERNODE_ENGAGEMENT_BEGIN__ */
  (function () {
    if (window === window.parent) return;
    var generation = null;
    var parentOrigin = null;
    var lastActivityAt = 0;

    function post(kind) {
      if (!generation || !parentOrigin) return;
      try {
        window.parent.postMessage({
          __usernode_engagement: kind,
          generation: generation,
        }, parentOrigin);
      } catch (_) { /* parent unreachable */ }
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_engagement !== "probe") return;
      if (typeof data.generation !== "string" || !data.generation || data.generation.length > 160) return;
      generation = data.generation;
      parentOrigin = e.origin;
      post("ready");
    });

    function activity(e) {
      if (!e.isTrusted || !generation) return;
      var now = Date.now();
      if (now - lastActivityAt < 1000) return;
      lastActivityAt = now;
      post("activity");
    }

    window.addEventListener("pointerdown", activity, true);
    window.addEventListener("keydown", activity, true);
    window.addEventListener("touchstart", activity, { capture: true, passive: true });
    window.addEventListener("wheel", activity, { capture: true, passive: true });
  })();
  /* __USERNODE_ENGAGEMENT_END__ */

  // ── Guests: "Make an account to continue" (P15) ──────────────────────
  //
  // Every public app is open at its own address to people with no Homeroom
  // account, read-only. Every
  // write they try is answered with 401 and JSON `{ error:
  // "account_required" }`: by the platform's app-host gate for a browser
  // write, or by the app itself (services/edge-gate.js; the conventions). This
  // block turns that answer into a bottom sheet that asks them to make one:
  //
  //   "Make an account to continue" (or "Make an account to <action>" when
  //   the answer, or the app, names what they were doing), "It takes a
  //   minute, and you'll come straight back to <App>.", and three buttons:
  //   "Continue with email", "I have an account", "Keep looking around".
  //
  // Both account buttons go to /__usernode_access?account=signup|signin on
  // the app's own host, which the gate turns into the platform's sign-up or
  // sign-in, coming back to this same page signed in. And while the gate's
  // guest hint is set, a slim strip says "You're looking around. Make an
  // account to join in." with "Sign up".
  //
  // THE STRIP'S ROOM. It lies over the bottom of the app's page, so while it
  // shows, the space it takes is part of --un-safe-inset-bottom (the
  // safe-area block above), at every screen width: an app that keeps its
  // bottom bar off the home indicator keeps it off the strip as well. The
  // room is first set from the strip's own measures as this script runs,
  // before the page is first painted, so an app's bar does not move when the
  // strip is drawn; from then on it is the strip's real size, measured, and
  // measured again when the window, the text size or the device's insets
  // change. Closing the strip gives it back.
  //
  // NARROW BY DESIGN. Only a top-level page on the app's own address (never
  // inside the platform's frame, the native WebView or the platform itself).
  // fetch and XMLHttpRequest are wrapped only to READ the status of the
  // app's own same-origin requests: nothing is changed, delayed or retried,
  // and every other response passes through untouched. An app can also ask
  // for the sheet itself with `usernode.askForAccount({ action })`.
  //
  // A private app opened with its public link has visitors too (the hint's
  // value is "link"): signing up would not let them in, so there the sheet
  // says who can, and offers sign-in alone. A member looking at their app as
  // a visitor ("look") is told so, with Done.
  //
  // One frame is a guest's too: Homeroom's embed page, where a public app
  // shows inside a post on X (src/services/project-embed.js), marks its frame
  // with `un-embed=1`. Nobody can sign in inside a post, so there the page
  // draws the sheet and opens Homeroom in a tab of its own: this hands it the
  // prompt, `{ __usernode_embed: "account", action }`, and draws nothing.
  //
  // Drawn in a closed shadow root, like the Homeroom button.
  /* __USERNODE_GUEST_START__ */
  (function () {
    var embedded = _inIframe && !_hasNativeChannel && embedMarked();
    if ((_inIframe && !embedded) || _hasNativeChannel) return;
    if (window.__usernodePlatformShell || window.__usernodeGuestSheet) return;
    window.__usernodeGuestSheet = true;

    var HOST_ID = "__un-guest";
    var ACCOUNT_PATH = "/__usernode_access";

    // The embed page marks only the frame's first address, so the mark is
    // kept for the frame's later pages too (an app's own links, a reload).
    // Called on the block's first line, before any `var` here is assigned.
    function embedMarked() {
      var EMBED_KEY = "__un_embed";
      var store = null;
      try { store = window.sessionStorage || null; } catch (_) { store = null; }
      var marked = false;
      try { marked = /(?:^|[?&])un-embed=1(?:&|$)/.test(String(location.search || "")); } catch (_) { marked = false; }
      if (marked) {
        try { if (store) store.setItem(EMBED_KEY, "1"); } catch (_) {}
        return true;
      }
      try { return !!store && store.getItem(EMBED_KEY) === "1"; } catch (_) { return false; }
    }

    // The embed page's own sheet asks instead.
    function askEmbed(action) {
      try {
        window.parent.postMessage({ __usernode_embed: "account", action: cleanAction(action) }, "*");
        return true;
      } catch (_) { return false; }
    }

    function sameOrigin(url) {
      try {
        return new URL(String(url || ""), location.href).origin === location.origin;
      } catch (_) { return false; }
    }

    // What the person was doing, from the app: plain text, short, or null.
    function cleanAction(raw) {
      if (typeof raw !== "string") return null;
      var text = raw.replace(/\s+/g, " ").trim();
      if (!text || text.length > 60) return null;
      return text;
    }

    // What the page calls itself. An app that titles each page ("Explore ·
    // ViaTales") is named by the part of the title that reads as its
    // address (viatales-1a2b3c.<apps domain>, www.class-jump.com), never by
    // the page in front of it.
    function appName() {
      var title = "";
      try { title = String(document.title || ""); } catch (_) { title = ""; }
      title = title.replace(/\s+/g, " ").trim();
      var parts = title.split(/\s+[-\u2012-\u2015|·•]\s+|\s*[|·•]\s*|:\s+/);
      var labels = String(location.hostname || "").toLowerCase().split(".");
      for (var i = 0; parts.length > 1 && i < parts.length; i += 1) {
        var letters = parts[i].toLowerCase().replace(/[^a-z0-9]+/g, "");
        for (var j = 0; letters && j < labels.length; j += 1) {
          if (labels[j].replace(/-[0-9a-f]{6}$/, "").replace(/[^a-z0-9]+/g, "") === letters) {
            title = parts[i].trim();
            parts = [];
          }
        }
      }
      if (title.length > 60) title = title.slice(0, 59).trim() + "…";
      return title || "this app";
    }

    function accountHref(kind) {
      var next = location.pathname + location.search;
      return ACCOUNT_PATH + "?account=" + kind + "&next=" + encodeURIComponent(next);
    }

    // Whose visit this is: "1" a guest of a public app, "link" a visitor of a
    // private one, "look" a member seeing it as a visitor, or null.
    function guestKind() {
      try {
        var hint = /(?:^|;\s*)(?:__Host-usernode_guest|__usernode_guest)=(1|link|look)(?:;|$)/.exec(document.cookie || "");
        return hint ? hint[1] : null;
      } catch (_) { return null; }
    }

    // The strip's measures, in px: how far it floats above the device's
    // bottom inset, and its height. Larger text can make it taller.
    var STRIP_GAP = 12;
    var STRIP_HEIGHT = 41;

    var CSS = [
      ":host{all:initial}",
      "*{box-sizing:border-box}",
      "[hidden]{display:none!important}",
      // Nothing to see: its padding is what env() says on each edge, which a
      // script can only read off an element.
      ".edges{position:fixed;left:0;bottom:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}",
      ".scrim{position:fixed;inset:0;z-index:999998;background:rgba(0,0,0,0.32)}",
      ".sheet{position:fixed;left:0;right:0;bottom:0;z-index:999998;margin:0 auto;max-width:480px;padding:20px calc(20px + env(safe-area-inset-right,0px)) calc(16px + env(safe-area-inset-bottom,0px)) calc(20px + env(safe-area-inset-left,0px));border-radius:20px 20px 0 0;background:#fff;color:#18181b;box-shadow:0 -10px 30px rgba(0,0,0,0.2);font:15px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}",
      ".title{margin:0 0 6px;font-size:19px;font-weight:700}",
      ".text{margin:0 0 16px;color:#52525b}",
      ".btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;margin:0 0 8px;padding:0 16px;border:0;border-radius:999px;font:inherit;font-weight:650;text-decoration:none;cursor:pointer}",
      ".primary{background:#7C3AED;color:#fff}",
      ".secondary{background:#f4f4f5;color:#18181b}",
      ".quiet{background:transparent;color:#52525b;margin-bottom:0}",
      ".strip{position:fixed;left:calc(12px + env(safe-area-inset-left,0px));bottom:calc(" + STRIP_GAP + "px + env(safe-area-inset-bottom,0px));min-height:" + STRIP_HEIGHT + "px;z-index:999997;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 76px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px));padding:6px 6px 6px 14px;border-radius:999px;background:#18181b;color:#f4f4f5;box-shadow:0 2px 10px rgba(0,0,0,0.3);font:13px/1.3 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}",
      ".strip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".strip a{flex:none;padding:6px 12px;border-radius:999px;background:#7C3AED;color:#fff;font-weight:650;text-decoration:none}",
      ".strip button{flex:none;width:28px;height:28px;padding:0;border:0;border-radius:999px;background:transparent;color:#a1a1aa;font:18px/1 system-ui,sans-serif;cursor:pointer}",
      "@media (prefers-color-scheme: dark){.sheet{background:#18181b;color:#f4f4f5}.text,.quiet{color:#a1a1aa}.secondary{background:#27272a;color:#f4f4f5}}",
    ].join("\n");

    var ui = null;
    function el(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      return node;
    }

    function build() {
      if (ui) return ui;
      if (!document.body) return null;
      var host = el("div");
      host.id = HOST_ID;
      if (typeof host.attachShadow !== "function") return null;
      var root;
      try { root = host.attachShadow({ mode: "closed" }); } catch (_) { return null; }
      var style = el("style");
      style.textContent = CSS;
      root.appendChild(style);

      var scrim = el("div", "scrim");
      scrim.hidden = true;
      var sheet = el("div", "sheet");
      sheet.hidden = true;
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute("aria-labelledby", "un-guest-title");
      var title = el("h2", "title");
      title.id = "un-guest-title";
      var text = el("p", "text");
      var email = el("a", "btn primary", "Continue with email");
      email.href = accountHref("signup");
      var signin = el("a", "btn secondary", "I have an account");
      signin.href = accountHref("signin");
      var dismiss = el("button", "btn quiet", "Keep looking around");
      dismiss.type = "button";
      sheet.appendChild(title);
      sheet.appendChild(text);
      sheet.appendChild(email);
      sheet.appendChild(signin);
      sheet.appendChild(dismiss);

      var strip = el("div", "strip");
      strip.hidden = true;
      var stripText = el("span", null, "You're looking around. Make an account to join in.");
      var stripLink = el("a", null, "Sign up");
      stripLink.href = accountHref("signup");
      var stripClose = el("button", null, "×");
      stripClose.type = "button";
      stripClose.setAttribute("aria-label", "Hide");
      strip.appendChild(stripText);
      strip.appendChild(stripLink);
      strip.appendChild(stripClose);
      var edges = el("div", "edges");

      root.appendChild(edges);
      root.appendChild(strip);
      root.appendChild(scrim);
      root.appendChild(sheet);

      function close() {
        sheet.hidden = true;
        scrim.hidden = true;
      }
      dismiss.addEventListener("click", close);
      scrim.addEventListener("click", close);
      stripClose.addEventListener("click", function () { strip.hidden = true; stripRoom(); });
      document.addEventListener("keydown", function (e) {
        if (e && e.key === "Escape" && !sheet.hidden) close();
      });

      document.body.appendChild(host);
      ui = { host: host, sheet: sheet, scrim: scrim, title: title, text: text,
        email: email, signin: signin, dismiss: dismiss, strip: strip, stripText: stripText, stripLink: stripLink, stripClose: stripClose, edges: edges };
      return ui;
    }

    // The room the strip takes, handed to the safe-area block (the header
    // comment). Read off the strip and off the device's own insets, so it is
    // right whatever its words, the text size or the phone.
    function stripRoom() {
      if (typeof _insetForSignUpBar !== "function") return;
      if (!ui) { _insetForSignUpBar(null, null); return; }
      if (typeof window.getComputedStyle !== "function") return;
      var pad = window.getComputedStyle(ui.edges);
      var insets = {
        top: parseFloat(pad.paddingTop) || 0,
        right: parseFloat(pad.paddingRight) || 0,
        bottom: parseFloat(pad.paddingBottom) || 0,
        left: parseFloat(pad.paddingLeft) || 0,
      };
      // Closed, or taken off the page by the app: no height, so no room.
      var height = ui.strip.hidden ? 0 : ui.strip.getBoundingClientRect().height;
      if (height > 0) {
        // `bottom` is its distance from the foot of the screen, the device's
        // inset included.
        var below = parseFloat(window.getComputedStyle(ui.strip).bottom) || 0;
        insets.bottom = Math.ceil(below + height);
      }
      _insetForSignUpBar(height > 0 ? insets.bottom + "px" : null, insets);
    }

    // Before the strip can be drawn (it needs the page's body): the same
    // room, from the measures its own CSS is made of.
    function stripRoomAhead() {
      if (typeof _insetForSignUpBar !== "function") return;
      _insetForSignUpBar("calc(" + (STRIP_GAP + STRIP_HEIGHT) + "px + env(safe-area-inset-bottom, 0px))", null);
    }

    function followStrip() {
      if (typeof window.addEventListener === "function") {
        window.addEventListener("resize", stripRoom);
        window.addEventListener("orientationchange", stripRoom);
      }
      if (typeof window.ResizeObserver !== "function") return;
      // Larger text, or a browser's own bar sliding away, with no resize.
      // Answered in the next frame: moving the page from inside the
      // observer would make an app's own observers report a loop.
      try {
        var watch = new window.ResizeObserver(function () { window.requestAnimationFrame(stripRoom); });
        watch.observe(ui.strip, { box: "border-box" });
        watch.observe(ui.edges, { box: "border-box" });
      } catch (_) { /* the window's own events are left */ }
    }

    function show(action) {
      if (embedded) return askEmbed(action);
      var u = build();
      if (!u) return false;
      var named = cleanAction(action);
      var kind = guestKind();
      if (kind === "look") {
        u.title.textContent = "Visitors can't do this";
        u.text.textContent = "Someone with the public link is told that members can.";
      } else if (kind === "link") {
        u.title.textContent = named ? "Only members can " + named : "Only members can do this";
        u.text.textContent = "Someone in the community can invite you. If you're a member already, sign in.";
      } else {
        u.title.textContent = named ? "Make an account to " + named : "Make an account to continue";
        u.text.textContent = "It takes a minute, and you'll come straight back to " + appName() + ".";
      }
      u.email.hidden = kind === "link" || kind === "look";
      u.signin.hidden = kind === "look";
      // Links carry the page the person is on NOW, so they come back to it.
      u.email.href = accountHref("signup");
      u.signin.href = accountHref("signin");
      u.scrim.hidden = false;
      u.sheet.hidden = false;
      try { (u.email.hidden ? u.dismiss : u.email).focus(); } catch (_) {}
      return true;
    }

    // Read an answer's body without consuming the app's copy.
    function inspect(status, contentType, readJson, action) {
      if (status !== 401) return;
      if (!/json/i.test(String(contentType || ""))) return;
      Promise.resolve().then(readJson).then(function (body) {
        if (body && body.error === "account_required") show(body.action || action);
      }).catch(function () {});
    }

    if (typeof window.fetch === "function") {
      var origFetch = window.fetch;
      window.fetch = function (input, init) {
        var result = origFetch.apply(this, arguments);
        try {
          var url = input && typeof input === "object" && "url" in input ? input.url : input;
          if (sameOrigin(url) && result && typeof result.then === "function") {
            result.then(function (res) {
              if (!res || res.status !== 401) return;
              inspect(res.status, res.headers && res.headers.get && res.headers.get("content-type"),
                function () { return res.clone().json(); });
            }, function () {});
          }
        } catch (_) {}
        return result;
      };
    }

    if (typeof window.XMLHttpRequest === "function" && window.XMLHttpRequest.prototype) {
      var proto = window.XMLHttpRequest.prototype;
      var origOpen = proto.open;
      proto.open = function (method, url) {
        try {
          if (sameOrigin(url) && !this.__unGuestWatch) {
            this.__unGuestWatch = true;
            var xhr = this;
            xhr.addEventListener("loadend", function () {
              if (xhr.status !== 401) return;
              inspect(xhr.status, xhr.getResponseHeader && xhr.getResponseHeader("content-type"), function () {
                var type = xhr.responseType;
                if (type === "json") return xhr.response;
                if (type && type !== "text") return null;
                return JSON.parse(xhr.responseText);
              });
            });
          }
        } catch (_) {}
        return origOpen.apply(this, arguments);
      };
    }

    // The app's own way in: `usernode.askForAccount({ action: "post a photo" })`.
    if (window.usernode && typeof window.usernode === "object") {
      window.usernode.askForAccount = function (opts) {
        return show(opts && opts.action);
      };
    }

    function showStrip() {
      var kind = embedded ? null : guestKind();
      if (!kind) return;
      var u = build();
      // Nowhere to draw it: no strip, so no room for one either.
      if (!u) { stripRoom(); return; }
      if (kind === "link") {
        u.stripText.textContent = "You're looking around. A member can invite you to take part.";
        u.stripLink.textContent = "Sign in";
        u.stripLink.href = accountHref("signin");
      } else if (kind === "look") {
        u.stripText.textContent = "This is what a visitor sees.";
        u.stripLink.textContent = "Done";
        u.stripLink.href = ACCOUNT_PATH + "?look=off&next=" + encodeURIComponent(location.pathname + location.search);
      }
      u.strip.hidden = false;
      stripRoom();
      followStrip();
    }
    if (document.readyState === "loading") {
      if (!embedded && guestKind()) stripRoomAhead();
      document.addEventListener("DOMContentLoaded", showStrip);
    } else {
      showStrip();
    }
  })();
  /* __USERNODE_GUEST_END__ */

  // ── Apps made on the new framework: the API version and the SDK ───────
  //
  // Framework v2, step 2 (app-reviews/STEP2-FRONTEND-DESIGN.md A4,
  // STEP2-BACKEND-DESIGN.md B9). Only on a page whose build stamped
  // <meta name="usernode-api-version" content="N">: on any other page this
  // block reads that one tag and stops, so nothing here runs for an older app.
  //
  //   1. Every request the page makes to its own API (same origin, under
  //      /_homeroom/), by fetch or XMLHttpRequest, whatever form its headers
  //      take, carries X-Usernode-Api-Version: N, unless it names one itself.
  //      Always on: in Homeroom's frame, in the phone app and at the app's
  //      own address alike (the guests' wrapper above only reads answers,
  //      and only at the top).
  //   2. A 426 to one of them means the release no longer serves this page's
  //      API (the app gate answers it). The page reloads ONCE: the page is
  //      fetched again past the cache first (`cache: "reload"`), so a copy
  //      kept for offline use is not what comes back, and a reload of the
  //      same page within a minute is not made again, so a page that is
  //      still too old after it stays put rather than loop. With no session
  //      storage to record that in, it does not reload at all.
  //   3. `window.homeroom`, the SDK: a table's list, get, count, create,
  //      update, remove and live; a named function's call; who is asking
  //      (`me`). Each write is named once (X-Homeroom-Op) and sent again
  //      with that name when the network loses it (three times over about
  //      30 s); a 503 with Retry-After is waited out; every refusal is
  //      thrown as a HomeroomError with its status, code and field. The
  //      frame's token rides on every call, the live stream's too. One live
  //      stream per page: each kept list is read again after a change (at
  //      most once per change, a few changes making one read) and every time
  //      the stream opens, after a random wait of up to 3 s.
  //
  // account_required is the guests' sheet's, as for any request the page
  // makes; join_required is thrown, and announced on the window as
  // `homeroom:join-required` for the page (or a later Join sheet) to answer.
  /* __USERNODE_HOMEROOM_SDK_BEGIN__ */
  (function () {
    var VERSION_HEADER = "X-Usernode-Api-Version";
    var apiVersion = null;
    try {
      var meta = document.querySelector('meta[name="usernode-api-version"]');
      var stamped = meta ? String(meta.getAttribute("content") || "").trim() : "";
      if (/^[1-9][0-9]{0,9}$/.test(stamped) && Number(stamped) <= 2147483647) apiVersion = stamped;
    } catch (_) { apiVersion = null; }
    if (!apiVersion) return;
    if (window.__usernodeHomeroomSdk) return;
    window.__usernodeHomeroomSdk = true;

    var API_PREFIX = "/_homeroom/";
    var V1 = "/_homeroom/v1";
    var origin;
    try { origin = location.origin; } catch (_) { return; }
    // The frame's token, as the page was opened with it (the offline block
    // above has already moved an `un-token` into the query).
    var token = null;
    try { token = new URLSearchParams(location.search).get("token") || null; } catch (_) { token = null; }

    function ownApi(raw) {
      try {
        var u = new URL(String(raw), location.href);
        return u.origin === origin && u.pathname.indexOf(API_PREFIX) === 0;
      } catch (_) { return false; }
    }

    // ── 2. One guarded reload ──────────────────────────────────────────
    var RELOAD_KEY = "usernode:api-reload";
    var RELOAD_GUARD_MS = 60 * 1000;
    var reloading = false;
    var plainFetch = typeof window.fetch === "function" ? window.fetch : null;
    function reloadOnce() {
      if (reloading) return false;
      var store = null;
      try { store = window.sessionStorage || null; } catch (_) { store = null; }
      if (!store) return false;
      var page = String(location.href).split("#")[0];
      try {
        var last = JSON.parse(store.getItem(RELOAD_KEY));
        if (last && last.page === page && typeof last.at === "number" && Date.now() - last.at < RELOAD_GUARD_MS) return false;
        store.setItem(RELOAD_KEY, JSON.stringify({ page: page, at: Date.now() }));
      } catch (_) { return false; }
      reloading = true;
      var go = function () { try { location.reload(); } catch (_) { /* gone */ } };
      try {
        if (!plainFetch) { go(); return true; }
        Promise.resolve(plainFetch.call(window, page, { cache: "reload", credentials: "same-origin" })).then(go, go);
      } catch (_) { go(); }
      return true;
    }

    // ── 1. The API version on every API request ────────────────────────
    if (plainFetch) {
      window.fetch = function (input, init) {
        var args = arguments;
        var api = false;
        try {
          var url = input && typeof input === "object" && "url" in input ? input.url : input;
          if (ownApi(url) && typeof Headers === "function") {
            var given = init && init.headers != null ? init.headers
              : (input && typeof input === "object" && input.headers) || undefined;
            var headers = new Headers(given);
            if (!headers.has(VERSION_HEADER)) headers.set(VERSION_HEADER, apiVersion);
            var next = {};
            if (init) for (var k in init) next[k] = init[k];
            next.headers = headers;
            args = [input, next];
            api = true;
          }
        } catch (_) { args = arguments; api = false; }
        var result = plainFetch.apply(this, args);
        if (!api || !result || typeof result.then !== "function") return result;
        return result.then(function (res) {
          if (res && res.status === 426) reloadOnce();
          return res;
        });
      };
    }
    if (typeof window.XMLHttpRequest === "function" && window.XMLHttpRequest.prototype) {
      var xproto = window.XMLHttpRequest.prototype;
      var xopen = xproto.open;
      var xset = xproto.setRequestHeader;
      var xsend = xproto.send;
      xproto.open = function (method, url) {
        try {
          this.__unApi = ownApi(url);
          this.__unVersioned = false;
        } catch (_) { this.__unApi = false; }
        return xopen.apply(this, arguments);
      };
      xproto.setRequestHeader = function (name) {
        try {
          if (this.__unApi && String(name).toLowerCase() === VERSION_HEADER.toLowerCase()) this.__unVersioned = true;
        } catch (_) { /* untouched */ }
        return xset.apply(this, arguments);
      };
      xproto.send = function () {
        try {
          if (this.__unApi) {
            if (!this.__unVersioned) {
              xset.call(this, VERSION_HEADER, apiVersion);
              this.__unVersioned = true;
            }
            if (!this.__unReloadWatch) {
              this.__unReloadWatch = true;
              var xhr = this;
              xhr.addEventListener("loadend", function () { if (xhr.status === 426) reloadOnce(); });
            }
          }
        } catch (_) { /* untouched */ }
        return xsend.apply(this, arguments);
      };
    }

    // ── 3. The SDK ─────────────────────────────────────────────────────
    function HomeroomError(message, status, code, field, columns) {
      this.name = "HomeroomError";
      this.message = String(message || code || "Request failed");
      this.status = status;
      this.code = code || null;
      this.field = field || null;
      // A unique rule's columns, on a 409 conflict.
      this.columns = Array.isArray(columns) ? columns.slice() : null;
      try { this.stack = new Error(this.message).stack; } catch (_) { /* no stack */ }
    }
    HomeroomError.prototype = Object.create(Error.prototype);
    HomeroomError.prototype.constructor = HomeroomError;

    // A request the network lost is sent again after these waits, with its
    // name if it writes: the service answers a repeat with the first answer.
    var RETRY_WAITS_MS = [2000, 8000, 20000];
    var RETRY_AFTER_MAX_MS = 30000;

    function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

    function newOp() {
      try { if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID(); } catch (_) { /* below */ }
      var b = new Uint8Array(16);
      try { window.crypto.getRandomValues(b); } catch (_) { for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      var h = Array.prototype.map.call(b, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("");
      return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
    }

    function announceJoin(err) {
      try { window.dispatchEvent(new CustomEvent("homeroom:join-required", { detail: { status: err.status, code: err.code } })); } catch (_) { /* no events */ }
    }

    function errorOf(status, body) {
      var e = body && body.error;
      // The gate's own refusals say `{ error: "account_required" }`.
      if (typeof e === "string") return new HomeroomError((body && body.message) || e, status, e, null);
      if (e && typeof e === "object") return new HomeroomError(e.message || e.code, status, e.code || null, e.field || null, e.columns);
      return new HomeroomError("Request failed (" + status + ")", status, "http_" + status, null);
    }

    function retryAfterMs(res) {
      var raw = null;
      try { raw = res.headers && res.headers.get && res.headers.get("retry-after"); } catch (_) { raw = null; }
      var s = Number(raw);
      if (!raw || !isFinite(s) || s < 0) return null;
      return Math.min(s * 1000, RETRY_AFTER_MAX_MS);
    }

    // Only an observed preview receives a port from its embedding shell.
    // Match the release stamped by the gate on this document, including
    // when a session URL has moved to a newer revision during navigation.
    var observation = null;
    if (window.parent && window.parent !== window && /[?&]un-observe=1(?:&|$)/.test(location.search)) {
      window.addEventListener("message", function (event) {
        if (event.source !== window.parent || !event.data || !event.data.__homeroomVisit || !event.ports[0]) return;
        try {
          var nav = performance.getEntriesByType("navigation")[0];
          if (!nav || !nav.serverTiming.some(function (entry) {
            return entry.name === "hr-release" && entry.description === String(event.data.release);
          })) return;
          var visit = event.data.__homeroomVisit;
          if (typeof visit !== "string" || !/^[a-f0-9-]{36}\.\d{13}\.[\w-]{43}$/.test(visit)) return;
          observation = { port: event.ports[0], visit: visit };
          function painted() {
            var paint = performance.getEntriesByName("first-contentful-paint", "paint")[0];
            if (document.visibilityState !== "visible" || !paint) return;
            observation.port.postMessage({ kind: "preview_painted", at: performance.timeOrigin + paint.startTime });
            document.removeEventListener("visibilitychange", painted);
            if (paints) paints.disconnect();
          }
          var paints = new PerformanceObserver(painted);
          paints.observe({ type: "paint", buffered: true });
          document.addEventListener("visibilitychange", painted);
          painted();
        } catch (_) { /* Missing browser evidence stays unknown. */ }
      });
      window.parent.postMessage({ __homeroomVisitReady: true }, "*");
    }

    // One call of the API: `path` under /_homeroom/v1, a body for a write.
    function request(method, path, body) {
      var op = method !== "GET" ? newOp() : null;
      var payload = body === undefined ? undefined : JSON.stringify(body);
      var tries = 0;
      function once() {
        var headers = { accept: "application/json" };
        if (token) headers["x-usernode-token"] = token;
        if (op) headers["x-homeroom-op"] = op;
        var observed = op && observation;
        if (observed) headers["x-homeroom-visit"] = observed.visit;
        var init = { method: method, headers: headers, credentials: "same-origin", cache: "no-store" };
        if (payload !== undefined) {
          headers["content-type"] = "application/json";
          init.body = payload;
        }
        return window.fetch(V1 + path, init).then(function (res) {
          var after = res.status === 503 ? retryAfterMs(res) : null;
          if (after != null && tries < RETRY_WAITS_MS.length) {
            tries++;
            return wait(after).then(once);
          }
          if (observed) {
            try {
              var proof = res.headers.get("x-homeroom-write-proof");
              if (proof) observed.port.postMessage({ kind: res.ok ? "table_write_ok" : "table_write_failed", proof: proof });
            } catch (_) { /* The application always receives its original result. */ }
          }
          if (res.ok) return res.status === 204 ? null : res.json();
          return Promise.resolve().then(function () { return res.json(); }).catch(function () { return null; }).then(function (parsed) {
            var err = errorOf(res.status, parsed);
            // Not for the list of members: a screen reads it for names as it
            // opens, and one that anyone may see needs nobody to join.
            if (err.code === "join_required" && !/^\/people(\?|$)/.test(path)) announceJoin(err);
            throw err;
          });
        }, function (failure) {
          // Lost on the way (no answer at all): the same request again, under
          // the same name, so a write the service did receive is not made twice.
          if (tries < RETRY_WAITS_MS.length) {
            var ms = RETRY_WAITS_MS[tries];
            tries++;
            return wait(ms).then(once);
          }
          throw new HomeroomError((failure && failure.message) || "Network error", 0, "network", null);
        });
      }
      return once();
    }

    function filterText(v) {
      if (v instanceof Date) return v.toISOString();
      if (typeof v === "boolean") return v ? "true" : "false";
      return String(v);
    }
    var OPS = { eq: 1, ne: 1, lt: 1, lte: 1, gt: 1, gte: 1, "in": 1, "null": 1 };
    // `{ where, order, limit, cursor, select, mine }` as B4's query: each
    // condition `col.op.value`, an `in` list as JSON, a null as `col.null.true`.
    function listQuery(opts) {
      var q = new URLSearchParams();
      opts = opts || {};
      var where = opts.where || {};
      Object.keys(where).forEach(function (col) {
        var v = where[col];
        if (v === null) { q.append("where", col + ".null.true"); return; }
        if (Array.isArray(v)) { q.append("where", col + ".in." + JSON.stringify(v)); return; }
        if (v && typeof v === "object" && !(v instanceof Date)) {
          Object.keys(v).forEach(function (op) {
            if (!OPS[op]) throw new HomeroomError("Unknown filter " + op + " on " + col, 400, "bad_request", col);
            if (op === "in") q.append("where", col + ".in." + JSON.stringify(v[op]));
            else if (op === "null") q.append("where", col + ".null." + (v[op] ? "true" : "false"));
            else q.append("where", col + "." + op + "." + filterText(v[op]));
          });
          return;
        }
        q.append("where", col + ".eq." + filterText(v));
      });
      if (opts.order) q.set("order", Array.isArray(opts.order) ? opts.order.join(",") : String(opts.order));
      if (opts.limit != null) q.set("limit", String(opts.limit));
      // The page after another: the `next` a list answered.
      if (opts.cursor) q.set("cursor", String(opts.cursor));
      if (opts.select) q.set("select", Array.isArray(opts.select) ? opts.select.join(",") : String(opts.select));
      if (opts.mine) q.set("mine", "1");
      var s = q.toString();
      return s ? "?" + s : "";
    }

    // ── Live lists: one stream per page ──
    var LIVE_DEBOUNCE_MS = 100;
    var OPEN_JITTER_MS = 3000;
    var lives = [];
    var stream = null;
    var reconnect = null;
    var failures = 0;

    function schedule(entry, ms) {
      if (entry.stopped || entry.timer) return;
      entry.timer = setTimeout(function () { entry.timer = null; runLive(entry); }, ms);
    }
    function runLive(entry) {
      if (entry.stopped) return;
      if (entry.running) { entry.again = true; return; }
      entry.running = true;
      entry.table.list(entry.opts).then(function (page) {
        if (!entry.stopped) entry.cb(page.rows, page);
      }, function (err) {
        if (!entry.stopped && typeof entry.onError === "function") entry.onError(err);
      }).then(function () {
        entry.running = false;
        if (entry.again) { entry.again = false; schedule(entry, LIVE_DEBOUNCE_MS); }
      });
    }
    function openStream() {
      if (stream || !lives.length) return;
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      var s = { ctrl: ctrl, closed: false, retry: 3000, reader: null };
      stream = s;
      var headers = { accept: "text/event-stream" };
      if (token) headers["x-usernode-token"] = token;
      var init = { method: "GET", headers: headers, credentials: "same-origin", cache: "no-store" };
      if (ctrl) init.signal = ctrl.signal;
      function ended() {
        if (s.closed) return;
        if (stream === s) stream = null;
        if (!lives.length) return;
        var ms = Math.min(s.retry * Math.pow(2, Math.min(failures, 4)), 30000);
        failures++;
        reconnect = setTimeout(function () { reconnect = null; openStream(); }, ms);
      }
      window.fetch(V1 + "/live", init).then(function (res) {
        // Without AbortController, stop may have run before a reader existed.
        if (s.closed) return !ctrl && res.body ? res.body.cancel() : null;
        if (!res.ok || !res.body || typeof res.body.getReader !== "function") throw new Error("live " + res.status);
        failures = 0;
        // Opened: whatever changed while it was not, each list reads again,
        // after a random wait so a platform release does not bring every
        // page's reads at once.
        lives.forEach(function (entry) { schedule(entry, Math.floor(Math.random() * OPEN_JITTER_MS)); });
        var reader = res.body.getReader();
        s.reader = reader;
        var decoder = new TextDecoder();
        var buffer = "";
        function pump() {
          return reader.read().then(function (r) {
            if (r.done || s.closed) return null;
            buffer += decoder.decode(r.value, { stream: true });
            var blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop();
            blocks.forEach(function (block) {
              var event = "message";
              block.split(/\r?\n/).forEach(function (line) {
                if (line.indexOf("event:") === 0) event = line.slice(6).trim();
                else if (line.indexOf("retry:") === 0) {
                  var n = Number(line.slice(6).trim());
                  if (isFinite(n) && n >= 1000 && n <= 60000) s.retry = n;
                }
              });
              if (event === "change") lives.forEach(function (entry) { schedule(entry, LIVE_DEBOUNCE_MS); });
            });
            return pump();
          });
        }
        return pump();
      }).then(ended, ended);
    }
    function closeStream() {
      if (reconnect) { clearTimeout(reconnect); reconnect = null; }
      if (!stream) return;
      var s = stream;
      stream = null;
      s.closed = true;
      // Aborting fetch also errors its body. A second cancel on that reader
      // would reject with the abort reason after the subscriber has left.
      if (s.ctrl) s.ctrl.abort();
      else if (s.reader) s.reader.cancel().catch(function () { /* already closed */ });
    }

    function table(name) {
      if (typeof name !== "string" || !name) throw new HomeroomError("A table is named", 400, "bad_request", null);
      var base = "/t/" + encodeURIComponent(name);
      var t = {
        list: function (opts) {
          return request("GET", base + listQuery(opts)).then(function (body) {
            return { rows: (body && body.rows) || [], next: (body && body.next) || null };
          });
        },
        get: function (id) {
          return request("GET", base + "/" + encodeURIComponent(id)).catch(function (err) {
            if (err && err.status === 404) return null;
            throw err;
          });
        },
        // `{ count, more }`: counted up to 10,000, `more` past it.
        count: function (opts) {
          return request("GET", base + "/count" + listQuery(opts)).then(function (body) {
            return { count: (body && body.count) || 0, more: !!(body && body.more) };
          });
        },
        create: function (rowOrRows) {
          return request("POST", base, rowOrRows).then(function (body) {
            if (body && Array.isArray(body.rows)) return Array.isArray(rowOrRows) ? body.rows : body.rows[0];
            return body;
          });
        },
        update: function (id, changes) {
          return request("PATCH", base + "/" + encodeURIComponent(id), changes);
        },
        remove: function (id) {
          return request("DELETE", base + "/" + encodeURIComponent(id));
        },
        // Draws `cb(rows)` now and after every change; `stop()` ends it.
        live: function (opts, cb, onError) {
          if (typeof opts === "function") { onError = cb; cb = opts; opts = {}; }
          if (typeof cb !== "function") throw new HomeroomError("live needs a function to draw with", 400, "bad_request", null);
          var entry = { table: t, opts: opts || {}, cb: cb, onError: onError, timer: null, running: false, again: false, stopped: false };
          lives.push(entry);
          schedule(entry, 0);
          openStream();
          return function stop() {
            entry.stopped = true;
            if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
            var i = lives.indexOf(entry);
            if (i !== -1) lives.splice(i, 1);
            if (!lives.length) closeStream();
          };
        },
      };
      return t;
    }

    var mePromise = null;
    window.homeroom = {
      apiVersion: Number(apiVersion),
      HomeroomError: HomeroomError,
      table: table,
      // Runs a server function: what it returns, or its refusal as a
      // HomeroomError. The build writes these calls in place of an import
      // from a .server.ts file.
      call: function (name, input) {
        return request("POST", "/f/" + encodeURIComponent(name), input === undefined ? {} : input);
      },
      // Who is asking, read once a page: { id, username, role } or null.
      me: function () {
        if (!mePromise) {
          mePromise = request("GET", "/me").then(function (body) {
            return body && typeof body === "object" && body.id != null ? body : null;
          });
          mePromise.catch(function () { mePromise = null; });
        }
        return mePromise;
      },
      // The project's members: { people: [{ id, username }], more }. `ids`
      // keeps those people (names for stored ids), `search` the names that
      // start with it. `more` is true when `limit` (100, at most 200) cut it.
      people: function (opts) {
        opts = opts || {};
        var q = new URLSearchParams();
        if (opts.ids) {
          if (!opts.ids.length) return Promise.resolve({ people: [], more: false });
          q.set("ids", opts.ids.join(","));
        }
        if (opts.search) q.set("search", String(opts.search));
        if (opts.limit != null) q.set("limit", String(opts.limit));
        var s = q.toString();
        return request("GET", "/people" + (s ? "?" + s : ""));
      },
    };
  })();
  /* __USERNODE_HOMEROOM_SDK_END__ */

  // #2902: the shell keeps the last few apps loaded in hidden frames so that
  // coming back to one shows it exactly as it was left. A hidden app must not
  // keep playing into the room, so on `hidden` this pauses every <audio> and
  // <video> that is playing and, on `visible`, resumes exactly those — the
  // ones the viewer had playing, not ones they had paused themselves. Anything
  // else an app wants to stop (Web Audio, animation loops, polling) hangs off
  // the `usernode:visibility-changed` event, whose `detail` is `{ hidden }`.
  /* __USERNODE_VISIBILITY_BEGIN__ */
  (function () {
    if (window === window.parent) return;
    var hidden = false;
    var paused = [];

    function pauseMedia() {
      var media = document.querySelectorAll("audio, video");
      for (var i = 0; i < media.length; i++) {
        var m = media[i];
        try {
          if (!m.paused && !m.ended) {
            m.pause();
            paused.push(m);
          }
        } catch (_) {}
      }
    }

    function resumeMedia() {
      var list = paused;
      paused = [];
      for (var i = 0; i < list.length; i++) {
        try {
          if (!list[i].isConnected) continue;
          var played = list[i].play();
          if (played && typeof played.catch === "function") played.catch(function () {});
        } catch (_) {}
      }
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data) return;
      var state = data.__usernode_visibility;
      if (state !== "hidden" && state !== "visible") return;
      var next = state === "hidden";
      if (next === hidden) return;
      hidden = next;
      if (hidden) pauseMedia(); else resumeMedia();
      try {
        window.dispatchEvent(new CustomEvent("usernode:visibility-changed", {
          detail: { hidden: hidden },
        }));
      } catch (_) {}
    });
  })();
  /* __USERNODE_VISIBILITY_END__ */

  // #7733: the shell does not reload an app someone is using when a new
  // version of it goes live. It tells the document instead, so an app that
  // can choose a safe moment (the end of a game round, the end of a save)
  // may load the new version with `location.reload()`. Additive within v1:
  // an app that ignores this simply sees the new version on its next open.
  /* __USERNODE_UPDATE_READY_BEGIN__ */
  (function () {
    if (window === window.parent) return;
    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_update_ready !== true) return;
      try {
        window.dispatchEvent(new CustomEvent("usernode:update-ready", {
          detail: { build: data.build || "" },
        }));
      } catch (_) {}
    });
  })();
  /* __USERNODE_UPDATE_READY_END__ */

  // #7753: a new sign-in token, handed to the running document. The shell
  // mints a fresh token for the app every 45 minutes (they last an hour).
  // It used to hand it over by navigating the frame to an address with the
  // new `?token=`, which is a full reload: a game in progress went back to
  // its first screen. Now the shell posts the token here, and the document
  // is left alone:
  //   1. Only from the shell (`window.parent`), only to a document that was
  //      opened WITH a token (`?token=` in its address), and only a token
  //      for the same person and the same app (`id` and `aud` claims, read
  //      without verifying: the app's server still verifies every request,
  //      so this can only replace a token with one the shell minted for the
  //      same identity). Anything else is ignored, and the shell, hearing
  //      no answer, reloads the frame as it always did.
  //   2. The address's `?token=` is replaced (history.replaceState: no
  //      reload), where apps read it.
  //   3. An app that read the token once at start keeps sending the old
  //      one. So a request to the app's own origin (fetch, XMLHttpRequest,
  //      WebSocket) that carries a token this document was given before, in
  //      the `x-usernode-token` header or a `token` query parameter, carries
  //      the newest one instead. Nothing else about a request is touched,
  //      and no other origin ever sees it.
  //   4. `usernode:token-changed` fires on the window, for an app that
  //      keeps the token somewhere else.
  //   5. The shell is told it was taken (`{ __usernode_token: "renewed" }`,
  //      with no token in it).
  /* __USERNODE_TOKEN_RENEW_BEGIN__ */
  (function () {
    if (window === window.parent) return;
    var TOKEN_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
    var MAX_TOKEN = 8192;
    var MAX_OLD = 8;
    var HEADER = "x-usernode-token";
    var current = "";
    var old = [];

    function inAddress() {
      try { return new URLSearchParams(location.search).get("token") || ""; } catch (_) { return ""; }
    }
    function claims(token) {
      try {
        var payload = String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        while (payload.length % 4) payload += "=";
        var c = JSON.parse(atob(payload));
        return c && typeof c === "object" ? c : null;
      } catch (_) { return null; }
    }
    function samePerson(a, b) {
      var x = claims(a);
      var y = claims(b);
      if (!x || !y || x.id == null || !x.aud) return false;
      return String(x.id) === String(y.id) && JSON.stringify(x.aud) === JSON.stringify(y.aud);
    }
    function stale(token) {
      return !!token && !!current && token !== current && old.indexOf(token) !== -1;
    }
    // A url on this document's own origin (http(s), or ws(s) on the same
    // host), with a stale `token` parameter swapped. Anything else as given.
    function fixUrl(raw) {
      if (!old.length || raw == null) return raw;
      try {
        var u = new URL(String(raw), location.href);
        var own = u.origin === location.origin
          || ((u.protocol === "ws:" || u.protocol === "wss:") && u.host === location.host);
        if (!own || !stale(u.searchParams.get("token"))) return raw;
        u.searchParams.set("token", current);
        return u.toString();
      } catch (_) { return raw; }
    }
    function ownOrigin(raw) {
      try { return new URL(String(raw), location.href).origin === location.origin; } catch (_) { return false; }
    }

    if (typeof window.fetch === "function") {
      var plainFetch = window.fetch;
      window.fetch = function (input, init) {
        if (!old.length) return plainFetch.apply(this, arguments);
        var args = arguments;
        try {
          var isRequest = input && typeof input === "object" && "url" in input;
          var url = isRequest ? input.url : input;
          if (ownOrigin(url)) {
            var next = {};
            var changed = false;
            if (init) for (var k in init) next[k] = init[k];
            var given = init && init.headers != null ? init.headers
              : (isRequest && input.headers) || undefined;
            if (typeof Headers === "function" && given != null) {
              var headers = new Headers(given);
              if (stale(headers.get(HEADER))) {
                headers.set(HEADER, current);
                next.headers = headers;
                changed = true;
              }
            }
            var fixed = fixUrl(url);
            var target = input;
            if (fixed !== url) {
              target = isRequest && typeof Request === "function" ? new Request(fixed, input) : fixed;
              changed = true;
            }
            if (changed) args = [target, next];
          }
        } catch (_) { args = arguments; }
        return plainFetch.apply(this, args);
      };
    }
    if (typeof window.XMLHttpRequest === "function" && window.XMLHttpRequest.prototype) {
      var xproto = window.XMLHttpRequest.prototype;
      var xopen = xproto.open;
      var xset = xproto.setRequestHeader;
      xproto.open = function (method, url) {
        var args = arguments;
        try {
          this.__unOwnOrigin = ownOrigin(url);
          if (old.length && this.__unOwnOrigin) {
            var fixed = fixUrl(url);
            if (fixed !== url) {
              args = Array.prototype.slice.call(arguments);
              args[1] = fixed;
            }
          }
        } catch (_) { args = arguments; }
        return xopen.apply(this, args);
      };
      xproto.setRequestHeader = function (name, value) {
        try {
          if (this.__unOwnOrigin && String(name).toLowerCase() === HEADER && stale(String(value))) {
            return xset.call(this, name, current);
          }
        } catch (_) { /* untouched */ }
        return xset.apply(this, arguments);
      };
    }
    if (typeof window.WebSocket === "function") {
      var PlainSocket = window.WebSocket;
      var Socket = function WebSocket(url, protocols) {
        var target = fixUrl(url);
        return arguments.length > 1 ? new PlainSocket(target, protocols) : new PlainSocket(target);
      };
      Socket.prototype = PlainSocket.prototype;
      ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k) {
        try { Object.defineProperty(Socket, k, { value: PlainSocket[k] }); } catch (_) { /* read-only */ }
      });
      try { window.WebSocket = Socket; } catch (_) { /* not replaceable: sockets keep the old token */ }
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_token !== "renew") return;
      var token = typeof data.token === "string" ? data.token : "";
      if (!token || token.length > MAX_TOKEN || !TOKEN_RE.test(token)) return;
      var held = inAddress();
      if (!held) return;
      if (token !== held) {
        if (!samePerson(held, token)) return;
        try {
          var u = new URL(String(location.href));
          u.searchParams.set("token", token);
          history.replaceState(history.state, "", u.pathname + u.search + u.hash);
        } catch (_) { return; }
        if (inAddress() !== token) return;
        if (old.indexOf(held) === -1) old.unshift(held);
        if (current && current !== held && old.indexOf(current) === -1) old.unshift(current);
        old = old.filter(function (t) { return t !== token; }).slice(0, MAX_OLD);
        current = token;
        try { window.dispatchEvent(new CustomEvent("usernode:token-changed")); } catch (_) {}
      }
      try { window.parent.postMessage({ __usernode_token: "renewed" }, "*"); } catch (_) { /* parent gone */ }
    });
  })();
  /* __USERNODE_TOKEN_RENEW_END__ */

  // Rendering invariants (issue #360) — additive within v1.
  //
  // Opt-in, no-op-by-default self-checks an app registers to catch
  // structural rendering bugs (e.g. "the canvas should exactly fill the
  // window") in the live preview. A check is a function returning a
  // truthy value when the invariant holds, or `false` / a string reason
  // when it's violated. Violations are reported through the EXISTING
  // dev-console postMessage pipe (the `__usernodeDevConsole` sentinel the
  // platform shell's public/js/dev-console.js already listens for), so
  // they surface in the in-app developer console — no new channel, no
  // change to the vendored forwarder or the receiver.
  //
  // Nothing runs until at least one invariant is registered: an app that
  // registers none behaves exactly as before, at zero cost.
  /* __USERNODE_INVARIANTS_BEGIN__ */
  (function () {
    var DC_SENTINEL = "__usernodeDevConsole";
    var _invariants = []; // each: { name, fn, failing }
    var _wired = false;
    var _rafPending = false;

    function reportInvariant(level, name, reason) {
      try {
        if (!(window.parent && window.parent !== window)) return;
        window.parent.postMessage({
          sentinel: DC_SENTINEL,
          level: level,
          kind: "invariant",
          args: [name + ": " + reason],
          ts: Date.now(),
          url: location.href,
        }, "*");
      } catch (_) {}
    }

    function evaluateAll() {
      for (var i = 0; i < _invariants.length; i++) {
        var inv = _invariants[i];
        var ok = true;
        var reason = "";
        try {
          var r = inv.fn();
          // truthy non-string = pass; false = fail; string = fail w/ reason.
          if (r === true || (r && typeof r !== "string")) {
            ok = true;
          } else {
            ok = false;
            reason = typeof r === "string" ? r : "invariant failed";
          }
        } catch (err) {
          ok = false;
          reason = (err && (err.stack || err.message)) || ("threw " + String(err));
        }
        // Debounce: report only on the transition INTO failure (level
        // error → badges the dev console), and once again on recovery
        // (level info → no red badge), instead of every tick. A
        // persistently-broken invariant therefore logs once, not a flood.
        if (!ok && !inv.failing) {
          inv.failing = true;
          reportInvariant("error", inv.name, reason);
        } else if (ok && inv.failing) {
          inv.failing = false;
          reportInvariant("info", inv.name, "recovered");
        }
      }
    }

    function scheduleEval() {
      if (_rafPending) return;
      _rafPending = true;
      var raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
      raf(function () {
        _rafPending = false;
        evaluateAll();
      });
    }

    function wireOnce() {
      if (_wired) return;
      _wired = true;
      // A "canvas fills the window" style check fires exactly when the
      // window geometry changes; the rAF coalesces bursts of resizes.
      window.addEventListener("resize", scheduleEval);
      window.addEventListener("orientationchange", scheduleEval);
    }

    if (!window.usernode.invariants) {
      window.usernode.invariants = {
        register: function register(name, fn) {
          if (typeof fn !== "function") {
            throw new Error("usernode.invariants.register(name, fn): fn must be a function");
          }
          _invariants.push({ name: String(name || "invariant"), fn: fn, failing: false });
          wireOnce();
          // Evaluate now so an invariant already violated at registration
          // time (the common case for a layout/canvas bug) reports without
          // waiting for the first resize.
          scheduleEval();
        },
      };
    }
  })();
  /* __USERNODE_INVARIANTS_END__ */

  // Issue-state snapshots (issue #685) — additive within v1.
  //
  // Opt-in API for sharing a debug snapshot of the app's internal state
  // with the platform's issue-submission flow. Like the `__usernode_llm`
  // family above, this targets the Usernode Social Vibecoding shell (the
  // parent page owning the app iframe), NOT the native relay: on
  // register the bridge announces availability to the parent, and the
  // shell asks for the snapshot at issue-filing time with a `collect`
  // request. Registering is the app's explicit opt-in — the app is
  // responsible for excluding sensitive data (snapshots land in PUBLIC
  // GitHub issue bodies).
  //
  //   usernode.issueState.register(fn)  — fn: zero-arg function
  //       returning a JSON-serializable object (or a Promise of one).
  //       Repeat calls replace the provider (last write wins).
  //   usernode.issueState.unregister() — clears the provider.
  //
  // Fully no-op by default: an app that registers nothing behaves
  // exactly as before, and standalone/top-frame pages register
  // harmlessly (there is no shell to ever ask).
  /* __USERNODE_ISSUE_STATE_BEGIN__ */
  (function () {
    // The shell waits 5 s overall; 3 s bounds the provider itself so a
    // hung provider still yields a distinguishable error, not silence.
    var _PROVIDER_TIMEOUT_MS = 3000;
    // Serialized-snapshot cap. Oversized dumps are sliced (which may
    // leave invalid JSON — acceptable: this is debugging context, not
    // machine-consumed data) and flagged `truncated`.
    var _MAX_STATE_CHARS = 32768;
    var _provider = null;

    function announce(kind) {
      try {
        if (!(window.parent && window.parent !== window)) return;
        window.parent.postMessage({ __usernode_issue_state: kind }, "*");
      } catch (_) { /* parent unreachable — nothing to announce to */ }
    }

    function respond(id, value, error) {
      try {
        if (!(window.parent && window.parent !== window)) return;
        window.parent.postMessage(
          {
            __usernode_issue_state: "response",
            id: id,
            value: value || null,
            error: error || null,
          },
          "*"
        );
      } catch (_) { /* parent gone, ignore */ }
    }

    function handleCollect(id) {
      if (typeof _provider !== "function") {
        respond(id, null, "no provider registered");
        return;
      }
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        respond(id, null, "provider timed out");
      }, _PROVIDER_TIMEOUT_MS);
      function finish(value, error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        respond(id, value, error);
      }
      var result;
      try {
        result = _provider();
      } catch (err) {
        finish(null, (err && err.message) || String(err));
        return;
      }
      Promise.resolve(result).then(
        function (state) {
          var json;
          try {
            json = JSON.stringify(state);
          } catch (_) {
            // Circular refs, BigInt, throwing toJSON — all land here.
            finish(null, "state not serializable");
            return;
          }
          if (typeof json !== "string") {
            // JSON.stringify(undefined) → undefined.
            finish(null, "state not serializable");
            return;
          }
          var truncated = json.length > _MAX_STATE_CHARS;
          if (truncated) json = json.slice(0, _MAX_STATE_CHARS);
          finish({ json: json, truncated: truncated }, null);
        },
        function (err) {
          finish(null, (err && err.message) || String(err));
        }
      );
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_issue_state !== "collect" || !data.id) return;
      handleCollect(data.id);
    });

    if (!window.usernode.issueState) {
      window.usernode.issueState = {
        register: function register(fn) {
          if (typeof fn !== "function") {
            throw new Error("usernode.issueState.register(fn): fn must be a function");
          }
          _provider = fn;
          announce("available");
        },
        unregister: function unregister() {
          _provider = null;
          announce("unavailable");
        },
      };
    }
  })();
  /* __USERNODE_ISSUE_STATE_END__ */

  /* __USERNODE_OFFLINE_READY_BEGIN__ */
  // ── Offline-capability announcement (#487 follow-up) ────────────────
  //
  // The shell cannot see inside this origin. An app's service worker is
  // registered on the app's OWN subdomain, and the platform's worker and
  // storage live on the platform origin, so while offline the shell used
  // to refuse to mount any app frame at all: an app that had precached
  // its own shell was told "This app needs a connection — reconnect to
  // open it." alongside one that had never heard of a service worker.
  //
  // This announces the single fact the shell needs and cannot obtain for
  // itself — a service worker is CONTROLLING this document right now, so
  // reloading it with no network will be served from that worker's cache.
  // The shell remembers it per app slug and, while offline, mounts the
  // frame for those apps instead of the placeholder.
  //
  // OBSERVED, NEVER DECLARED. `navigator.serviceWorker.controller` is the
  // browser's own statement that this document was served under a worker;
  // an app cannot claim a capability it does not have. Both directions are
  // sent, so an app that unregisters its worker — or one whose
  // registration the WebView refuses — stops being opened offline on its
  // next load rather than getting a frame that cannot paint.
  //
  // A THIRD ANSWER, "registered" (2 Nov 2026): no worker controls this load,
  // but this document's registration has an active one. That is a load the
  // browser sent past a worker the app still has: WebKit did it on the first
  // load of every new app frame until the shell primed them (app-frame-
  // bridge.js `prime`), and a hard reload does it everywhere. It is neither
  // a claim nor a withdrawal, so the shell keeps what it knew. Only a
  // document with no active worker at all says "not-ready".
  (function () {
    function post(kind) {
      try {
        window.parent.postMessage({ __usernode_offline_ready: kind }, "*");
      } catch (_) { /* parent unreachable — nothing to announce to */ }
    }

    function announce() {
      try {
        var sw = navigator.serviceWorker;
        if (sw.controller) { post("ready"); return; }
        if (typeof sw.getRegistration !== "function") { post("not-ready"); return; }
        sw.getRegistration().then(function (reg) {
          // Claimed while we asked: controllerchange has said "ready".
          if (sw.controller) return;
          post(reg && reg.active ? "registered" : "not-ready");
        }, function () { post("not-ready"); });
      } catch (_) { /* serviceWorker access threw — say nothing */ }
    }

    try {
      // Top-level pages (the shell itself, a bare app subdomain, a
      // standalone dev server) have no parent to announce to.
      if (!(window.parent && window.parent !== window)) return;
      if (!navigator.serviceWorker) return;
      // A worker registered during THIS load only takes control once it has
      // activated and claimed, which is strictly after this script runs. So
      // a first-ever load announces "not-ready" and corrects itself on
      // controllerchange; every later load announces "ready" immediately.
      navigator.serviceWorker.addEventListener("controllerchange", announce);
      announce();
    } catch (_) { /* serviceWorker unavailable in this context */ }
  })();
  /* __USERNODE_OFFLINE_READY_END__ */

  /* __USERNODE_OFFLINE_DATA_BEGIN__ */
  // ── An app's last reads, kept for offline ─────────────────────────────
  //
  // An app that opens with no connection (its own service worker, or the
  // browser's cache: "Offline" in the platform conventions) has its code but
  // not its data: every `/api/*` read fails. `usernode.offline` keeps the
  // last answer of each read an app wraps, and gives it back when the read
  // cannot be answered, with the time it was kept, so the app can say how
  // old it is (docs/plans/project-apps-offline-data.md):
  //
  //   usernode.offline.read(name, readFn) -> { value, fromCopy, savedAt }
  //   usernode.offline.get(name)          -> { value, savedAt } or null
  //   usernode.offline.put(name, value)   -> true when kept
  //   usernode.offline.remove(name)
  //   usernode.offline.available()        -> whether anything can be kept
  //
  // (each a promise). `readFn` returns a promise of the data itself, which
  // must survive JSON.
  //
  // WHOSE THEY ARE. A copy is kept in this app's own localStorage, sealed
  // (AES-GCM) with a key the shell holds for the signed-in person and gives
  // to this app's frame alone, derived for this origin
  // (AppView.handleAppDataKeyMessage in public/js/app-view.js). The shell
  // drops the key when the person signs out, so from then on no copy of
  // theirs can be opened, in any app, without any app being visited; a copy
  // under another key (another person, or one signed out since) is deleted
  // the first time this block sees it. The answer is believed only from the
  // platform's origin (platform.json beside this file, remembered for loads
  // that cannot fetch it). With no shell to ask (the app at its own address,
  // a staging preview, a shell from before this block) nothing is kept, and
  // a read is just the read.
  //
  // WHEN THE COPY IS USED. When the read fails without a "no" from the
  // server: no answer (a network error, a timeout, an error with no
  // `status`), a 5xx, a 408 or 429, or a 401 on a load that carried no
  // token (an offline mount; the next load has one). A 403, 404 or 410 says
  // the data is not there for this person any more: the copy is deleted and
  // the error stands. Any other 4xx stands too.
  //
  // CAPS. A copy is at most MAX_COPY_CHARS of JSON, and all of this app's
  // copies at most MAX_TOTAL_CHARS of storage: room is made by deleting the
  // copies kept longest ago. A copy that cannot be kept takes its older copy
  // with it, and one older than MAX_AGE_MS is not given back.
  (function () {
    if (window.usernode.offline) return;

    var PREFIX = "usernode:kept:";
    var ORIGIN_KEY = "usernode:platform-origin";
    var CONFIG_SRC = "/usernode-bridge/v1/platform.json";
    var MAX_COPY_CHARS = 250000;
    var MAX_TOTAL_CHARS = 1000000;
    var MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
    var KEY_TIMEOUT_MS = 3000;

    var framed = false;
    try { framed = !!(window.parent && window.parent !== window); } catch (_) { framed = false; }
    // Read after the cache block at the top of this file has moved an
    // offline app's token into the query.
    var hadToken = false;
    try { hadToken = !!new URLSearchParams(location.search).get("token"); } catch (_) { hadToken = false; }

    var _store;
    function storage() {
      if (_store !== undefined) return _store;
      _store = null;
      try {
        var s = window.localStorage;
        s.setItem(PREFIX + "probe", "1");
        s.removeItem(PREFIX + "probe");
        _store = s;
      } catch (_) { /* refused storage: nothing is kept */ }
      return _store;
    }

    function subtle() {
      try { return window.crypto && window.crypto.subtle ? window.crypto.subtle : null; } catch (_) { return null; }
    }

    function toB64(bytes) {
      var s = "";
      for (var i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(s);
    }
    function fromB64(text) {
      var s = atob(text);
      var out = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }

    // ── The key ──────────────────────────────────────────────────────────

    // Is `from` the platform's origin? The one remembered from an earlier
    // load answers at once (offline, platform.json may not load); anything
    // else waits for platform.json, which then becomes the one remembered.
    function fromPlatform(s, from) {
      var remembered = null;
      try { remembered = s.getItem(ORIGIN_KEY); } catch (_) { remembered = null; }
      if (remembered && from === remembered) return Promise.resolve(true);
      return Promise.resolve().then(function () {
        return window.fetch(CONFIG_SRC, { credentials: "omit" });
      }).then(function (res) {
        return res && res.ok ? res.json() : null;
      }).then(function (config) {
        var u;
        try { u = new URL(String((config && config.platform_origin) || "")); } catch (_) { return false; }
        if (u.protocol !== "https:" || u.username || u.password) return false;
        var origin = u.protocol + "//" + u.host;
        try { s.setItem(ORIGIN_KEY, origin); } catch (_) { /* asked again next load */ }
        return from === origin;
      }, function () { return false; });
    }

    // Copies under any key but this one, or past their age, go.
    function sweep(s, keyId) {
      var names = [];
      try {
        for (var i = 0; i < s.length; i++) {
          var k = s.key(i);
          if (k && k.indexOf(PREFIX) === 0 && k !== PREFIX + "probe") names.push(k);
        }
      } catch (_) { return; }
      var now = Date.now();
      names.forEach(function (k) {
        var entry = null;
        try { entry = JSON.parse(s.getItem(k)); } catch (_) { entry = null; }
        if (!entry || entry.k !== keyId || typeof entry.t !== "number" || now - entry.t > MAX_AGE_MS) {
          try { s.removeItem(k); } catch (_) { /* gone anyway */ }
        }
      });
    }

    // The shell's key for this person in this app, once per load:
    // { key: CryptoKey, id } or null.
    var _key = null;
    function sealKey() {
      if (_key) return _key;
      _key = new Promise(function (resolve) {
        var s = storage();
        var crypto = subtle();
        if (!framed || !s || !crypto) { resolve(null); return; }
        var id = "kept-" + String(Date.now()) + "-" + Math.random().toString(16).slice(2);
        var settled = false;
        var timer = null;
        function finish(k) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          window.removeEventListener("message", onMessage);
          resolve(k);
        }
        function onMessage(e) {
          if (e.source !== window.parent) return;
          var data = e.data;
          if (!data || data.__usernode_kept !== "key" || data.id !== id) return;
          var raw = typeof data.key === "string" ? data.key : null;
          // No key for this frame (a preview, nobody signed in): nothing to check.
          if (!raw) { finish(null); return; }
          fromPlatform(s, e.origin).then(function (ok) {
            if (!ok) return null;
            var bytes = fromB64(raw);
            if (bytes.length !== 32) return null;
            return Promise.all([
              crypto.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]),
              crypto.digest("SHA-256", bytes),
            ]).then(function (both) {
              var digest = new Uint8Array(both[1]);
              var keyId = "";
              for (var i = 0; i < 8; i++) keyId += (digest[i] < 16 ? "0" : "") + digest[i].toString(16);
              sweep(s, keyId);
              return { key: both[0], id: keyId };
            });
          }).then(finish, function () { finish(null); });
        }
        timer = setTimeout(function () { finish(null); }, KEY_TIMEOUT_MS);
        window.addEventListener("message", onMessage);
        try { window.parent.postMessage({ __usernode_kept: "key", id: id }, "*"); } catch (_) { finish(null); }
      });
      return _key;
    }

    // ── The copies ───────────────────────────────────────────────────────

    // The name and the time are sealed in with the data, so a copy cannot
    // be passed off under another name or another time.
    function bound(name, t) { return new TextEncoder().encode(name + "\n" + t); }

    function drop(s, slot) { try { s.removeItem(slot); } catch (_) { /* gone anyway */ } }

    // Room for `need` more characters under `slot`, deleting the copies kept
    // longest ago (never `slot`'s own, which is about to be replaced).
    function makeRoom(s, slot, need) {
      if (need > MAX_TOTAL_CHARS) return false;
      var others = [];
      var total = 0;
      try {
        for (var i = 0; i < s.length; i++) {
          var k = s.key(i);
          if (!k || k.indexOf(PREFIX) !== 0 || k === slot) continue;
          var raw = s.getItem(k) || "";
          var t = 0;
          try { t = Number(JSON.parse(raw).t) || 0; } catch (_) { t = 0; }
          others.push({ k: k, size: k.length + raw.length, t: t });
          total += k.length + raw.length;
        }
      } catch (_) { return false; }
      others.sort(function (a, b) { return a.t - b.t; });
      while (total + need > MAX_TOTAL_CHARS && others.length) {
        var gone = others.shift();
        drop(s, gone.k);
        total -= gone.size;
      }
      return total + need <= MAX_TOTAL_CHARS;
    }

    // The newest keep of each name wins, whichever finishes first; a remove
    // outranks every keep already on its way.
    var turns = {};
    function turn(name) { turns[name] = (turns[name] || 0) + 1; return turns[name]; }

    function keep(name, value) {
      var json;
      try { json = JSON.stringify(value); } catch (_) { json = undefined; }
      if (typeof json !== "string") return Promise.resolve(false);
      var mine = turn(name);
      return sealKey().then(function (k) {
        if (!k) return false;
        var s = storage();
        var slot = PREFIX + name;
        if (json.length > MAX_COPY_CHARS) { drop(s, slot); return false; }
        var t = Date.now();
        var iv = window.crypto.getRandomValues(new Uint8Array(12));
        return subtle().encrypt(
          { name: "AES-GCM", iv: iv, additionalData: bound(name, t) },
          k.key,
          new TextEncoder().encode(json)
        ).then(function (sealed) {
          if (turns[name] !== mine) return false;
          var raw = JSON.stringify({ k: k.id, t: t, iv: toB64(iv), c: toB64(new Uint8Array(sealed)) });
          if (!makeRoom(s, slot, slot.length + raw.length)) { drop(s, slot); return false; }
          try { s.setItem(slot, raw); return true; } catch (_) { drop(s, slot); return false; }
        });
      }).catch(function () { return false; });
    }

    function load(name) {
      return sealKey().then(function (k) {
        if (!k) return null;
        var s = storage();
        var slot = PREFIX + name;
        var entry = null;
        try { entry = JSON.parse(s.getItem(slot)); } catch (_) { entry = null; }
        if (!entry) return null;
        if (entry.k !== k.id || typeof entry.t !== "number" || Date.now() - entry.t > MAX_AGE_MS
            || typeof entry.iv !== "string" || typeof entry.c !== "string") {
          drop(s, slot);
          return null;
        }
        return subtle().decrypt(
          { name: "AES-GCM", iv: fromB64(entry.iv), additionalData: bound(name, entry.t) },
          k.key,
          fromB64(entry.c)
        ).then(function (plain) {
          return { value: JSON.parse(new TextDecoder().decode(plain)), savedAt: entry.t };
        }, function () {
          drop(s, slot);
          return null;
        });
      }).catch(function () { return null; });
    }

    function forget(name) {
      turn(name);
      var s = storage();
      if (s) drop(s, PREFIX + name);
      return Promise.resolve();
    }

    function checked(name) {
      if (typeof name !== "string" || !name || name.length > 100) {
        throw new TypeError("usernode.offline: a name is a string of 1 to 100 characters");
      }
      return name;
    }

    function statusOf(err) {
      var n = err && err.status != null ? Number(err.status) : NaN;
      return n > 0 ? n : 0;
    }
    function usesCopy(err) {
      var status = statusOf(err);
      if (!status) return true;
      if (status >= 500 || status === 408 || status === 429) return true;
      return status === 401 && !hadToken;
    }
    function isGone(err) {
      var status = statusOf(err);
      return status === 403 || status === 404 || status === 410;
    }

    window.usernode.offline = {
      read: function (name, readFn) {
        return Promise.resolve().then(function () {
          checked(name);
          if (typeof readFn !== "function") throw new TypeError("usernode.offline.read: readFn must be a function");
          return Promise.resolve().then(readFn).then(function (value) {
            keep(name, value);
            return { value: value, fromCopy: false, savedAt: Date.now() };
          }, function (err) {
            if (isGone(err)) return forget(name).then(function () { throw err; });
            if (!usesCopy(err)) throw err;
            return load(name).then(function (copy) {
              if (!copy) throw err;
              return { value: copy.value, fromCopy: true, savedAt: copy.savedAt, error: err };
            });
          });
        });
      },
      get: function (name) {
        return Promise.resolve().then(function () { return load(checked(name)); });
      },
      put: function (name, value) {
        return Promise.resolve().then(function () { return keep(checked(name), value); });
      },
      remove: function (name) {
        return Promise.resolve().then(function () { return forget(checked(name)); });
      },
      available: function () {
        return sealKey().then(function (k) { return !!k; });
      },
    };
  })();
  /* __USERNODE_OFFLINE_DATA_END__ */

  /* __USERNODE_SHORTCUTS_BEGIN__ */
  // ── The platform's C shortcut, from inside an app (#4289) ─────────────
  //
  // While a person works in an app, this document has the keyboard: a key
  // pressed here never reaches the shell around it. The shell's experimental
  // C shortcut (Suggest an improvement, Settings > Experimental;
  // frontend/src/features/improve/suggest-shortcut.ts) would then only work
  // after a click on the shell's own chrome. So the bridge tells the shell
  // about a C the app left alone, and the shell decides what to do with it.
  //
  // WATCH ONLY. The listener never calls preventDefault or stopPropagation
  // and wraps nothing: the app's handling of every key is exactly what it
  // was. Nothing is sent while the person is typing (an input, a textarea, a
  // select, an editable element, read off the event's real target so a
  // shadow root counts), has text selected, holds Ctrl, Cmd or Alt, holds the
  // key down, is composing with an input method, or has the pointer locked
  // (a game).
  //
  // AN APP KEEPS A KEY BY CALLING preventDefault, the standard way a page
  // says it handled one. The check waits a task after the key, so every
  // handler the app has registered (after this script, which loads in
  // <head>) has run by then.
  //
  // Sent whatever the switch says: the shell owns the switch and every other
  // condition (a computer, a signed-in viewer, its app frame holding focus),
  // and one short message per unused C costs nothing.
  //
  // WHERE THE POINTER IS goes with it (x, y in this document's viewport), so
  // the comment the shell opens is pinned where the person was pointing:
  // while the pointer is over this frame, the shell around it sees no
  // pointer events at all. Watched passively, like the key.
  (function () {
    try {
      if (!(window.parent && window.parent !== window)) return;
    } catch (_) { return; }

    var pointer = null;
    function notePointer(e) {
      if (e && typeof e.clientX === "number" && typeof e.clientY === "number") {
        pointer = { x: e.clientX, y: e.clientY };
      }
    }
    window.addEventListener("pointermove", notePointer, { passive: true });
    window.addEventListener("pointerdown", notePointer, { passive: true });

    var TEXT_ROLES = '[role="textbox"], [role="searchbox"], [role="combobox"]';

    function typingIn(node) {
      if (!node || typeof node.tagName !== "string") return false;
      var tag = node.tagName.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (node.isContentEditable) return true;
      try {
        return typeof node.closest === "function" && !!node.closest(TEXT_ROLES);
      } catch (_) { return false; }
    }

    function textSelected() {
      try {
        var sel = window.getSelection ? window.getSelection() : null;
        return !!sel && !sel.isCollapsed && String(sel) !== "";
      } catch (_) { return false; }
    }

    window.addEventListener("keydown", function (e) {
      if (!e || (e.key !== "c" && e.key !== "C")) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
      // The platform's own document, framed as the side panel: its shell
      // handles its own keys. Read here, not above: the shell sets the flag
      // in the script after this one.
      if (window.__usernodePlatformShell) return;
      var target = e.target;
      try {
        var path = typeof e.composedPath === "function" ? e.composedPath() : [];
        if (path && path.length) target = path[0];
      } catch (_) { /* keep the retargeted target */ }
      if (typingIn(target) || typingIn(document.activeElement)) return;
      if (textSelected()) return;
      if (document.pointerLockElement) return;
      var at = pointer;
      setTimeout(function () {
        if (e.defaultPrevented) return;
        var message = { __usernode_shortcut: "suggest" };
        if (at) { message.x = at.x; message.y = at.y; }
        try {
          window.parent.postMessage(message, "*");
        } catch (_) { /* parent unreachable */ }
      }, 0);
    });
  })();
  /* __USERNODE_SHORTCUTS_END__ */

  /* __USERNODE_SNAPSHOT_BEGIN__ */
  // ── This app's picture, for a comment pinned on it (#4289 follow-up) ──
  //
  // The shell's experimental C comment attaches a screenshot of the page
  // with the pin drawn on it, taken without the browser's screen-share
  // prompt: the shell draws its own page into an image. It cannot draw this
  // frame, which is another origin, so it asks, and the bridge draws THIS
  // document (what is on screen now, at its scroll position) and hands the
  // picture back. Nothing else ever asks; nothing here runs until it does.
  //
  // ONLY HOMEROOM MAY ASK. The picture is whatever this person sees in the
  // app, so a page that frames the app and asks gets nothing back, not even
  // a refusal. The asking frame must be this window's parent and its origin
  // must be the platform's, as the platform's own platform.json (served on
  // this origin, beside this file) names it. The reply is posted to that
  // origin alone.
  //
  // THE DRAWING LIBRARY (SnapDOM, /usernode-bridge/v1/snapdom.js, pinned and
  // recorded in public/vendor/README.md) is loaded on the first request, from
  // this origin, and the app's own `window.snapdom`, if it has one, is put
  // back as it was.
  //
  //   parent → { __usernode_snapshot: "render", id, scale, x?, y? }
  //   frame  → { __usernode_snapshot: "picture", id, blob, width, height,
  //              at, path }   or   { ..., id, error, at, path }
  //
  // `at` names the element under (x, y), for the request's text; `path` is
  // location.pathname, never the query (the platform's token rides there).
  (function () {
    try {
      if (!(window.parent && window.parent !== window)) return;
    } catch (_) { return; }

    var LIB_SRC = "/usernode-bridge/v1/snapdom.js";
    var CONFIG_SRC = "/usernode-bridge/v1/platform.json";
    var _origin = null;
    var _lib = null;

    // The platform's origin, or null. A failed read is retried next time.
    function platformOrigin() {
      if (_origin) return _origin;
      var p = Promise.resolve().then(function () {
        return window.fetch(CONFIG_SRC, { credentials: "omit", cache: "no-cache" });
      }).then(function (res) {
        return res && res.ok ? res.json() : null;
      }).then(function (config) {
        var u;
        try { u = new URL(String((config && config.platform_origin) || "")); } catch (_) { return null; }
        if (u.protocol !== "https:" || u.username || u.password) return null;
        return u.protocol + "//" + u.host;
      }, function () { return null; });
      _origin = p;
      p.then(function (o) { if (!o && _origin === p) _origin = null; });
      return p;
    }

    function library() {
      if (_lib) return _lib;
      var p = new Promise(function (resolve, reject) {
        var had = Object.prototype.hasOwnProperty.call(window, "snapdom");
        var before = window.snapdom;
        var s = document.createElement("script");
        s.src = LIB_SRC;
        s.async = true;
        function done() { if (s.parentNode) s.parentNode.removeChild(s); }
        s.onload = function () {
          var lib = window.snapdom;
          if (had) window.snapdom = before;
          else { try { delete window.snapdom; } catch (_) { window.snapdom = undefined; } }
          done();
          if (typeof lib === "function") resolve(lib);
          else reject(new Error("the drawing library did not load"));
        };
        s.onerror = function () { done(); reject(new Error("the drawing library did not load")); };
        (document.head || document.documentElement).appendChild(s);
      });
      _lib = p;
      p.catch(function () { if (_lib === p) _lib = null; });
      return p;
    }

    // The element under a point, in a few words: tag, id, and its label or
    // text, clamped. Null for the page itself.
    function describe(x, y) {
      if (typeof x !== "number" || typeof y !== "number" || !isFinite(x) || !isFinite(y)) return null;
      var el = null;
      try { el = document.elementFromPoint(x, y); } catch (_) { el = null; }
      if (!el || el === document.documentElement || el === document.body) return null;
      var label = "";
      try {
        label = el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt")
          || el.innerText || el.textContent || "";
      } catch (_) { label = ""; }
      label = String(label).replace(/\s+/g, " ").trim();
      if (label.length > 60) label = label.slice(0, 59).trim() + "…";
      return {
        tag: String(el.tagName || "").toLowerCase().slice(0, 40),
        id: el.id ? String(el.id).slice(0, 80) : "",
        text: label,
      };
    }

    // The page's own ground, so a transparent document is not drawn on
    // nothing.
    function ground() {
      var picks = [document.documentElement, document.body];
      for (var i = 0; i < picks.length; i++) {
        try {
          var c = picks[i] && window.getComputedStyle(picks[i]).backgroundColor;
          if (c && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c)) return c;
        } catch (_) { /* keep looking */ }
      }
      return "#ffffff";
    }

    // SnapDOM writes each element's computed width onto its copy and keeps
    // `white-space: normal`. A shrink-to-fit label (a button, a tag) then has
    // no slack, so text that measures slightly wider in the drawn SVG — an
    // emoji in another colour face, say — wraps onto a second line and spills
    // out of its box, while the page showed it on one line (#7947). Pin a
    // one-line label's copy with `nowrap`, and keep a label that fits from
    // gaining an ellipsis. Only the copy is touched, never the page.
    function keepOneLine(ctx) {
      var map = ctx && ctx.nodeMap;
      if (!map || typeof map.forEach !== "function") return;
      var writes = [];
      map.forEach(function (a, b) {
        try {
          // Whichever side of the pair is in the page is the original.
          var live = a && a.nodeType === 1 && a.isConnected ? a
            : b && b.nodeType === 1 && b.isConnected ? b : null;
          var copy = live === b ? a : b;
          if (!live || !copy || copy.nodeType !== 1 || copy.isConnected || !copy.style) return;
          if (typeof live.tagName !== "string") return;
          if (live.namespaceURI && live.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
          var tag = live.tagName.toUpperCase();
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
          var hasText = false;
          var kids = live.childNodes || [];
          for (var i = 0; i < kids.length; i++) {
            if (kids[i] && kids[i].nodeType === 3) { hasText = true; break; }
          }
          if (!hasText) return;
          var doc = live.ownerDocument || document;
          var range = doc.createRange();
          range.selectNodeContents(live);
          var rects = range.getClientRects();
          var top = -Infinity, bottom = Infinity, any = false;
          for (var j = 0; j < rects.length; j++) {
            var r = rects[j];
            if (!r || (!r.width && !r.height)) continue;
            any = true;
            if (r.top > top) top = r.top;
            if (r.bottom < bottom) bottom = r.bottom;
          }
          if (!any || !(top < bottom)) return;
          var cs = window.getComputedStyle(live);
          var pin = !!cs && cs.whiteSpace === "normal";
          var to = cs && cs.textOverflow;
          var clip = !to || to !== "clip";
          if (clip && !(live.scrollWidth <= live.clientWidth)) clip = false;
          if (!pin && !clip) return;
          writes.push({ copy: copy, pin: pin, clip: clip });
        } catch (_) { /* one odd element must not lose the picture */ }
      });
      for (var k = 0; k < writes.length; k++) {
        try {
          if (writes[k].pin) writes[k].copy.style.setProperty("white-space", "nowrap", "important");
          if (writes[k].clip) writes[k].copy.style.setProperty("text-overflow", "clip", "important");
        } catch (_) { /* same */ }
      }
    }

    function draw(snapdom, scale) {
      var w = window.innerWidth;
      var h = window.innerHeight;
      // What is on screen: the visible rectangle in page coordinates, which
      // keeps sticky and fixed chrome where the person sees it.
      // `dpr: 1`: the shell's `scale` already is the screen's pixel ratio,
      // which SnapDOM would otherwise multiply in again.
      return snapdom(document.body, {
        scale: scale,
        dpr: 1,
        clip: { x: window.scrollX, y: window.scrollY, width: w, height: h },
        backgroundColor: ground(),
        exclude: ["#__un-platform-link", "#__un-homeroom-foot"],
        plugins: [{ name: "homeroom-one-line", afterClone: keepOneLine }],
      }).then(function (result) {
        return result.toCanvas();
      }).then(function (canvas) {
        return new Promise(function (resolve, reject) {
          canvas.toBlob(function (blob) {
            if (blob) resolve({ blob: blob, width: w, height: h });
            else reject(new Error("the picture could not be encoded"));
          }, "image/png");
        });
      });
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_snapshot !== "render") return;
      var id = data.id;
      if (typeof id !== "string" || !id || id.length > 100) return;
      var from = e.origin;
      platformOrigin().then(function (allowed) {
        if (!allowed || from !== allowed) return;
        var scale = Math.min(2, Math.max(0.5, Number(data.scale) || 1));
        var at = describe(data.x, data.y);
        var path = String(location.pathname || "/").slice(0, 200);
        function reply(fields) {
          fields.__usernode_snapshot = "picture";
          fields.id = id;
          fields.at = at;
          fields.path = path;
          try { window.parent.postMessage(fields, allowed); } catch (_) { /* parent gone */ }
        }
        library().then(function (snapdom) {
          return draw(snapdom, scale);
        }).then(function (picture) {
          reply(picture);
        }, function (err) {
          reply({ error: String((err && err.message) || err || "failed").slice(0, 200) });
        });
      });
    });
  })();
  /* __USERNODE_SNAPSHOT_END__ */

  /* __USERNODE_CAPTURE_BEGIN__ */
  // ── This app's page as HTML, for a design thread (#6071) ──────────────
  //
  // A person can capture the screen they are looking at into a private
  // design thread in their chat with Homeroom bot, where the bot edits it
  // with them. The shell cannot read this frame, which is another origin, so
  // it asks, and the bridge copies THIS document: a detached clone, never the
  // live page, with what the person typed into its fields written in, the
  // CSS this page can read written into one <style>, and its scripts, frames
  // and hidden parts left out. Nothing else ever asks; nothing here runs
  // until it does.
  //
  // ONLY HOMEROOM MAY ASK, exactly as for the picture above: the asking
  // frame must be this window's parent, its origin the platform's as
  // platform.json names it, and the reply goes to that origin alone. The
  // page's address is sent without its query (the platform's token rides
  // there), and a password field's value never leaves.
  //
  //   parent → { __usernode_capture: "take", id }
  //   frame  → { __usernode_capture: "page", id, html, width, height, title, path }
  //            or { ..., id, error }
  (function () {
    try {
      if (!(window.parent && window.parent !== window)) return;
    } catch (_) { return; }

    var CONFIG_SRC = "/usernode-bridge/v1/platform.json";
    var MAX_BYTES = 900 * 1024;
    var _origin = null;

    function platformOrigin() {
      if (_origin) return _origin;
      var p = Promise.resolve().then(function () {
        return window.fetch(CONFIG_SRC, { credentials: "omit", cache: "no-cache" });
      }).then(function (res) {
        return res && res.ok ? res.json() : null;
      }).then(function (config) {
        var u;
        try { u = new URL(String((config && config.platform_origin) || "")); } catch (_) { return null; }
        if (u.protocol !== "https:" || u.username || u.password) return null;
        return u.protocol + "//" + u.host;
      }, function () { return null; });
      _origin = p;
      p.then(function (o) { if (!o && _origin === p) _origin = null; });
      return p;
    }

    // The CSS this page can read (its own sheets and inline styles; another
    // origin's sheet throws and is left out), as one block of text.
    function readableCss() {
      var out = [];
      var sheets = document.styleSheets || [];
      for (var i = 0; i < sheets.length; i++) {
        var rules = null;
        try { rules = sheets[i].cssRules; } catch (_) { rules = null; }
        if (!rules) continue;
        for (var j = 0; j < rules.length; j++) {
          try { out.push(rules[j].cssText); } catch (_) { /* skip the rule */ }
        }
      }
      return out.join("\n");
    }

    function same(list, other, fn) {
      for (var i = 0; i < list.length && i < other.length; i++) fn(list[i], other[i]);
    }

    function serialize() {
      var live = document.documentElement;
      var clone = live.cloneNode(true);
      // What the person typed, so the copy shows it (never a password).
      same(live.querySelectorAll("input, textarea, select"), clone.querySelectorAll("input, textarea, select"), function (field, copy) {
        if (copy.tagName !== field.tagName) return;
        var type = String(field.type || "").toLowerCase();
        if (field.tagName === "INPUT") {
          if (type === "password" || type === "hidden" || type === "file") { copy.removeAttribute("value"); return; }
          if (type === "checkbox" || type === "radio") {
            if (field.checked) copy.setAttribute("checked", ""); else copy.removeAttribute("checked");
          } else {
            copy.setAttribute("value", field.value);
          }
        } else if (field.tagName === "TEXTAREA") {
          copy.textContent = field.value;
        } else {
          var options = copy.querySelectorAll("option");
          for (var n = 0; n < options.length; n++) {
            if (field.options[n] && field.options[n].selected) options[n].setAttribute("selected", "");
            else options[n].removeAttribute("selected");
          }
        }
      });
      // A frame is a page of its own: a plain box of its size in its place.
      same(live.querySelectorAll("iframe"), clone.querySelectorAll("iframe"), function (frame, copy) {
        var r = frame.getBoundingClientRect();
        var box = document.createElement("div");
        box.className = copy.className;
        box.setAttribute("style", (copy.getAttribute("style") || "") + ";width:" + Math.round(r.width) + "px;height:" + Math.round(r.height) + "px;background:#e4e4e7");
        copy.parentNode.replaceChild(box, copy);
      });
      // An image this page drew is kept by its full address.
      same(live.querySelectorAll("img"), clone.querySelectorAll("img"), function (img, copy) {
        if (img.currentSrc || img.src) copy.setAttribute("src", img.currentSrc || img.src);
        copy.removeAttribute("srcset");
      });
      var drop = clone.querySelectorAll("script, noscript, template, object, embed, base, link, meta[http-equiv], [hidden], #__un-platform-link, #__un-homeroom-foot");
      for (var d = 0; d < drop.length; d++) if (drop[d].parentNode) drop[d].parentNode.removeChild(drop[d]);
      var styled = clone.querySelectorAll("style");
      for (var k = 0; k < styled.length; k++) if (styled[k].parentNode) styled[k].parentNode.removeChild(styled[k]);
      var all = clone.querySelectorAll("*");
      for (var a = 0; a < all.length; a++) {
        var attrs = all[a].attributes;
        for (var b = attrs.length - 1; b >= 0; b--) if (/^on/i.test(attrs[b].name)) all[a].removeAttribute(attrs[b].name);
      }
      var head = clone.querySelector("head");
      if (!head) { head = document.createElement("head"); clone.insertBefore(head, clone.firstChild); }
      var style = document.createElement("style");
      style.setAttribute("data-captured", "");
      style.textContent = readableCss();
      head.insertBefore(style, head.firstChild);
      return "<!doctype html>\n" + clone.outerHTML;
    }

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var data = e.data;
      if (!data || data.__usernode_capture !== "take") return;
      var id = data.id;
      if (typeof id !== "string" || !id || id.length > 100) return;
      var from = e.origin;
      platformOrigin().then(function (allowed) {
        if (!allowed || from !== allowed) return;
        var fields = { __usernode_capture: "page", id: id };
        try {
          var html = serialize();
          var size = typeof TextEncoder === "function" ? new TextEncoder().encode(html).length : html.length;
          if (size > MAX_BYTES) fields.error = "too_big";
          else {
            fields.html = html;
            fields.width = window.innerWidth;
            fields.height = window.innerHeight;
            fields.title = String(document.title || "").slice(0, 120);
            fields.path = String(location.pathname || "/").slice(0, 200);
          }
        } catch (err) {
          fields.error = String((err && err.message) || err || "failed").slice(0, 200);
        }
        try { window.parent.postMessage(fields, allowed); } catch (_) { /* parent gone */ }
      });
    });
  })();
  /* __USERNODE_CAPTURE_END__ */

  /* __USERNODE_PLATFORM_LINK_START__ */
  // ── The Homeroom button (an app opened at its own address) ────────────
  //
  // An app opened at its own address (<slug>.<apps domain>, a link from
  // Share) renders with no platform chrome at all: nothing on the page says
  // it IS a Homeroom app, and there is no way back to it inside Homeroom.
  // The bridge is the one piece of platform code every app loads, so it
  // draws a small Homeroom button in the bottom-right corner (#3657). Tapping
  // it opens a small panel: the app's name, one line about Homeroom, its
  // rows, and a footer line, "Built on Homeroom · Privacy · Report" (#5116):
  // the site's front door, Homeroom's privacy notice, and the platform's
  // report dialog for this app, so a person using the app at its own address
  // or on a custom domain can find the notice and report it. Inside the
  // platform the app menu carries the same Privacy and Report links.
  //
  // THE MENU IS THE APP MENU'S SHEET (#7898). Inside the platform the H over
  // a running app opens "Feedback & info"
  // (frontend/src/features/app-context/app-context-sheet.tsx), and somebody
  // who knows the app from there met a second, plainer menu here. This is
  // that sheet, drawn by hand in the closed root with its measures: under
  // 640px it rises from the foot of the screen over a dimmed page, from
  // 640px it hangs from the button; the title, the app's name in small caps
  // and a close button; the filled "Suggest an improvement" (#7887: the page
  // the person is on, inside the platform with the app's menu up, where
  // suggesting is the next tap; the link carries the page's path, nothing is
  // written or captured here); one card, "Open in Homeroom" (the app inside
  // the platform, in this tab) over the line that says what a Homeroom app
  // is; then rows with a glyph and a chevron, each a link that opens in a
  // NEW TAB so the app stays open behind it: "Continue this page in
  // Homeroom" (#7880: this page running inside the platform, where AI,
  // storage and permission prompts work), "Go to community" (the project's
  // hub, which holds its Workshop, its discussion and Join, so one row
  // stands where "Requests and votes", "Discussion" and "Project page"
  // stood, as the sheet inside the platform did before it) and
  // "Notifications" (#7896: the platform's list showing this project only;
  // a link, never a count or a dot here, because an unread figure drawn on
  // this page could be read by the app's code); last, "Show the Homeroom
  // header" (a slim bar with the wordmark and the app's name). Under them,
  // in small text: Built on Homeroom, Privacy, Report app.
  //   Three rows of that sheet are not here, because this page cannot know
  // who is looking and has nothing around the app to leave: Start editor,
  // Developer terminal and Quit app.
  // Everything Homeroom offers around an app already has an address on the
  // platform, so the button links there instead of rebuilding any of it on
  // the app's page. Two rules keep that safe on an address the app's own
  // code shares, and that a custom domain's owner controls:
  //   * LINKS ONLY. No vote, join, post or grant is ever made from this
  //     page; each happens in a Homeroom window, signed in there. One
  //     exception, the footer's suggestion (below): words a visitor types
  //     there themselves and sends with no account. It carries no session
  //     and acts as nobody.
  //   * NOTHING PERSONAL IS DRAWN HERE. No count, no badge, no name: a
  //     number on the button would be readable by the app's code.
  //
  // "THIS NEEDS HOMEROOM" (#7883). AI access, file storage, the user
  // directory, app permissions and reporting a post are refused at an app's
  // own address (they are answered by the shell around the app). When the
  // app makes such a call WHILE THE PERSON IS TAPPING, a small notice opens
  // from the same closed root: what was asked for, in fixed words, and one
  // link, "Continue in Homeroom", to this page inside the platform, where
  // the person repeats what they were doing and it works. A link and
  // nothing else: no popup, no message between windows, no state carried.
  // Nothing the app supplies is drawn in it. Without a tap (an app checking
  // its access while it loads) nothing is shown, one notice shows at a
  // time, and "Not now" is kept for that kind of request until the page is
  // loaded again (a search box asks on every key). In memory only: nothing
  // is stored.
  //   It never takes focus: a tap "counts" for seconds and typing counts
  // too, so the app decides when it appears, and a notice that focused its
  // link would turn the person's next Enter into a new tab. It is announced
  // (a status region) and left for the person to reach.
  //   The closed root keeps the app's styles and honest code out. It is not
  // a wall against the page's own script, which can reach into anything on
  // its page; that is why the notice, like the menu, carries nothing
  // personal and nothing but a link.
  //
  // The page also ENDS with a Homeroom footer (17 Dec 2026), after the
  // app's own content, in the page's flow. It says what the app is and what
  // Homeroom is, in the words Homeroom uses for itself (18 Dec 2026): the
  // app's name, its one-line description when there is one, "<App> is built
  // on Homeroom, a platform for people to build shared apps together.", two
  // links, "Open in Homeroom" (the project's page) and "Suggest an
  // improvement", and the same Privacy and Report links. The button is easy to miss; the footer
  // says what the app is to whoever scrolls to the end. Same conditions,
  // same closed shadow root, its own colours (an app's background is
  // unknown), and room on both sides so the button never covers it, plus
  // room under it for a bar the app pins to the bottom.
  //   The name and the description are the project's own, as Homeroom holds
  // them: a custom domain's lookup carries both, and an app on the apps
  // domain asks for them once it has drawn (GET <platform>/api/public/apps/
  // <slug>/about, anonymous, no cookie, no referrer: a question about the
  // project, never the person). A project not everyone may view is answered
  // with neither; then, and until the answer arrives, the name is taken
  // from the page's title and the description is the page's own
  // <meta name="description">, when it has one. An app that titles each
  // page ("Explore · ViaTales") is named by the part that reads as its
  // slug, never by the page in front of it (18 Dec 2026).
  //   SUGGEST AN IMPROVEMENT (18 Dec 2026) opens a text box in the footer
  // itself, for a visitor with no account. What they write is posted to the
  // platform (POST <platform>/api/public/apps/<slug>/suggestions, anonymous,
  // no cookie, no referrer) and filed as a request on the project that
  // Homeroom bot leaves alone until one of its members says so
  // (src/services/visitor-suggestions.js). After it the footer offers one
  // link, "Sign in to follow it", to the request's page. Before the box can
  // send, the platform is asked whether this project takes suggestions this
  // way (GET the same address): a private project, an older platform or a
  // request the page's own rules block leaves one link instead, to the app
  // in Homeroom with its menu up (the menu's "Suggest a change"), which is
  // also the link's own address for a new-tab click. Every sentence here is
  // fixed: nothing the platform answers is drawn but that link, and it is
  // checked to be this project's own request.
  //
  // Shown ONLY when ALL of these hold:
  //   * top frame         : inside the platform an app renders in an
  //                         iframe and the shell draws its own chrome, so a
  //                         button here would be a SECOND one on screen;
  //   * no native channel : the Flutter WebView has its own navigation,
  //                         a web link to the platform origin is wrong
  //                         there;
  //   * not the platform's own document : the shell loads this same
  //                         bridge in the TOP frame and says so with
  //                         window.__usernodePlatformShell
  //                         (frontend/src/head.html);
  //   * the host is ONE clean label (no "--", so never a staging preview)
  //     directly under the deployment's apps domain, as the platform's own
  //     config file says it is (below).
  //
  // On a CUSTOM DOMAIN (#4405) the platform's answer also carries the
  // domain's two switches (#7876): show_companion false skips the button and
  // its panel, show_footer false skips the page footer. Both stay on unless
  // an admin turns one off, and an address under the apps domain ignores the
  // switches and draws both.
  //
  // WHERE THE PLATFORM IS. The hostname alone cannot say: a single-domain
  // deployment serves the platform at <domain> and apps at <slug>.<domain>,
  // and the hosted one serves the platform at app.<domain> beside apps at
  // <slug>.<domain>. So the bridge reads /usernode-bridge/v1/platform.json
  // from its OWN origin: a path under the centrally hosted prefix, which the
  // platform's edge answers on every app host (Caddy's @platform_assets,
  // services/kubernetes.js's asset routes) from the deployment's own
  // settings. Nothing the app supplies is read: not window.usernode, not the
  // page's markup. The values must also agree with this page's own host, so
  // a page that is not an app host (a foreign site that embeds the bridge,
  // or one whose own server answers the path) draws nothing.
  //
  // NOT SPOOFABLE FROM INSIDE THE APP, in the sense that can be promised:
  // the button lives in a CLOSED shadow root, so the app's stylesheets cannot
  // restyle it and its scripts cannot reach in and rewrite a row or a link;
  // and nothing the app sets can make the bridge draw it inside the
  // platform's frame. (A page can always paint pixels of its own; this is
  // about the button the platform draws.) Without shadow DOM there is no
  // button at all rather than an unprotected one.
  //
  // NOT DISMISSIBLE, and small. Apps own their corners, so an affordance
  // that stays has to stay out of the way: it starts at the top of the
  // right edge (17 Dec 2026; it was bottom-right, where apps keep their tab
  // bars and sign-up prompts) and moves down below whatever header the app
  // pins there.
  //   ONE TAB ON THE EDGE (18 Dec 2026). It was two things floating in from
  // the corner, a pill of six dots and the H tile beside it, which read as
  // two buttons. It is one black tab now, the tile's own black, flush
  // against the edge of the screen and rounded on its inner side only: a
  // short grab line, then the H. With a pointer over it, focus inside it or
  // its menu open, it slides a few pixels out and the line brightens.
  // Dragging the line or the H moves it anywhere, and on release it snaps to
  // the nearer edge, where it mirrors. The panel opens toward the middle of
  // the screen. The panel and the header only appear when asked for, and
  // nothing is remembered between loads: every load starts top-right.
  (function () {
    // document.currentScript is only valid during synchronous script
    // evaluation, which is exactly when this capture runs.
    var _script = document.currentScript;

    // Served under the centrally hosted prefix, on the app's own origin.
    // The H the platform's own header draws (public/brand/homeroom-mark.png).
    var MARK_SRC = "/usernode-bridge/v1/homeroom-mark.png";
    var CONFIG_SRC = "/usernode-bridge/v1/platform.json";
    var HOST_ID = "__un-platform-link";
    var FOOT_ID = "__un-homeroom-foot";

    // What Homeroom is, said about this app: "<App> is built on Homeroom, a
    // platform for people to build shared apps together." The panel says it
    // as one line; in the page footer "Homeroom" is its link, to the site.
    var BUILT_BEFORE = " is built on ";
    var FOOT_BRAND = "Homeroom";
    var BUILT_AFTER = ", a platform for people to build shared apps together.";
    var BUILT_ON = "Built on Homeroom";
    var OPEN = "Open in Homeroom";
    var IMPROVE = "Suggest an improvement";
    // The suggestion box in the footer, and what it says after.
    var ASK_BEFORE = "What would make ";
    var ASK_AFTER = " better?";
    var ASK_FINE = "Sent without an account. The people who build it decide what happens next.";
    var SEND = "Send";
    var SENDING = "Sending";
    var CANCEL = "Cancel";
    var THANKS = "Thanks. Your suggestion is with the people who build it.";
    var FOLLOW = "Sign in to follow it and hear when it is built";
    var IN_HOMEROOM = "Suggestions for this app are made in Homeroom.";
    var NOT_SENT = "That couldn't be sent from here.";
    var SUGGEST_THERE = "Suggest it in Homeroom";
    var SUGGEST_MIN = 10;
    var SUGGEST_MAX = 2000;
    // Why one was not taken, by the platform's code for it.
    var REFUSED = {
      too_short: "Say a little more, so it can be understood.",
      too_long: "Keep it under 2,000 characters.",
      links: "Links can't be sent from here. Describe it in words.",
      full: "This project has enough suggestions waiting for now. Try again another day.",
      busy: "Too many suggestions from here for now. Try again later.",
      unavailable: "That couldn't be sent just now. Try again in a moment.",
    };
    var PRIVACY = "Privacy";
    var REPORT = "Report";
    // Where the privacy notice lives on the site when platform.json does not
    // name it (src/services/marketing-links.js PRIVACY_NOTICE_PATH).
    var PRIVACY_PATH = "/legal/privacy-notice";
    // The menu's words are the app menu's own, where it has them
    // (frontend/locales/en/agent.json, appContext.title, row.community,
    // reportApp; menu.suggestImprovement).
    var MENU_TITLE = "Feedback & info";
    var CLOSE_MENU = "Close";
    var OPEN = "Open in Homeroom";
    var CONTINUE = "Continue this page in Homeroom";
    var SUGGEST = "Suggest an improvement";
    var COMMUNITY = "Go to community";
    var NOTIFICATIONS = "Notifications";
    var REPORT_APP = "Report app";
    var SHOW_HEADER = "Show the Homeroom header";
    var MOVE = "Move the Homeroom button";
    var HIDE_HEADER = "Hide the Homeroom header";
    var NEEDS_TITLE = "This needs Homeroom";
    // What was asked for. Fixed words: the app chooses which line, never
    // what it says.
    var NEEDS_WHAT = {
      ai: "This app is asking to use AI.",
      files: "This app is asking to keep or open your files.",
      people: "This app is asking to look people up on Homeroom.",
      permission: "This app is asking for a permission.",
      report: "Reporting a post happens on Homeroom.",
    };
    var NEEDS_HOW = "That works inside Homeroom. Continue this page there, then try again.";
    var NEEDS_GO = "Continue in Homeroom";
    var NEEDS_LATER = "Not now";

    // The rows' glyphs: the outlines the app menu draws, 24 by 24, one path
    // each (frontend/@/components/ui/icons.tsx: ArrowTopRightOnSquareIcon,
    // UserGroupIcon, BellIcon, AppWindowIcon, ChevronRightIcon, XIcon,
    // FlagIcon).
    var GLYPH = {
      out: "M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25",
      people: "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zm8-1a3 3 0 010 6m4 5v-2a4 4 0 00-3-3.9",
      bell: "M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9",
      header: "M4 6a1 1 0 011-1h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V6zM4 9.5h16",
      chevron: "M9 5l7 7-7 7",
      close: "M6 18L18 6M6 6l12 12",
      flag: "M3 3v1.5M3 21v-6m0 0 2.77-.693a9 9 0 0 1 6.208.682l.108.054a9 9 0 0 0 6.086.71l3.114-.732a48.524 48.524 0 0 1-.005-10.499l-3.11.732a9 9 0 0 1-6.085-.711l-.108-.054a9 9 0 0 0-6.208-.682L3 4.5M3 15V4.5",
    };

    // The host a tag NAMES, or null when the tag is relative (the
    // conventional form) and so names nothing at all.
    function taggedHost() {
      if (!_script || !_script.src) return null;
      var host;
      try {
        host = new URL(_script.src, location.href).hostname.toLowerCase();
      } catch (_) { return null; }
      return host && host !== String(location.hostname).toLowerCase() ? host : null;
    }

    // Could this page be an app at its own address at all? Inside the
    // platform's frame, the native shell or the platform's own document,
    // never.
    function pageEligible() {
      if (_inIframe || _hasNativeChannel || window.Usernode) return false;
      if (window.__usernodePlatformShell) return false;
      return true;
    }

    // Gate 1, synchronous: could this page be an app at its own address?
    // Returns the single label (the app's slug) or null.
    function candidateSlug() {
      if (!pageEligible()) return null;
      var host = String(location.hostname || "").toLowerCase();
      var dot = host.indexOf(".");
      if (dot <= 0) return null;
      var label = host.slice(0, dot);
      // A single clean label only: staging previews (<slug>--s<id>) and
      // odd hostnames don't get the button.
      if (!/^[a-z0-9-]+$/.test(label)) return null;
      if (label.indexOf("--") !== -1) return null;
      // `<slug>.localhost` and other single-label parents are dev hosts.
      if (host.slice(dot + 1).indexOf(".") === -1) return null;
      return label;
    }

    function isDomain(value) {
      return typeof value === "string"
        && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value);
    }

    function under(host, domain) {
      return host === domain
        || host.slice(-(domain.length + 1)) === "." + domain;
    }

    // An https URL, parsed, or null. Credentials in the URL are refused.
    function httpsUrl(value) {
      if (typeof value !== "string" || !value) return null;
      var u;
      try { u = new URL(value); } catch (_) { return null; }
      if (u.protocol !== "https:" || u.username || u.password) return null;
      return u;
    }

    // The page the person is on, as the platform's chromeless route takes it
    // (`path=`; public/js/app.js App._validateInnerPath, whose rules these
    // are): the pathname alone, one leading slash, at most 512 characters,
    // none of the characters that route refuses. The query and the fragment
    // stay behind on purpose: that is where an address carries a token or a
    // code. The pathname goes to the platform and nowhere else, and the
    // platform's own edge already serves this page at this path. Null on
    // the app's front page and for anything the route would refuse, which
    // opens the app's root.
    function innerPath() {
      var p;
      try { p = String(location.pathname || ""); } catch (_) { return null; }
      if (!p || p === "/" || p.length > 512) return null;
      if (p.charAt(0) !== "/" || p.charAt(1) === "/") return null;
      if (/[\s\\`'"<>]/.test(p)) return null;
      // eslint-disable-next-line no-control-regex
      if (/[\x00-\x1f\x7f]/.test(p)) return null;
      return p;
    }

    // Every address the button links to, from the platform's own document.
    // The privacy notice is platform.json's privacy_url when it is a clean
    // https URL, else the site's own notice path. Report opens this app in
    // the platform with ?report=app, which the shell turns into its report
    // dialog for the app (public/js/app-view.js); reporting needs an account,
    // and the platform is where that is. The project's places are the
    // shell's own addresses (public/js/app.js App._placeAddress): its hub
    // (`/dev/hub`, the page "Go to community" opens inside the platform too)
    // and its notifications (`#notifications?app=`,
    // App._notificationsProject, #7884: the list for this one project; the
    // slug is all the address carries). The row that carries the
    // page the person is on is a function, read each time the panel opens,
    // because an app moves between its pages without a load: the same page
    // inside the platform (`/full?path=`). So is the suggest row: the
    // shell's one-shot link (`?do=suggest`, App._holdDoLink, #7881), which
    // opens the app under the platform's header on that page and then the
    // app's menu.
    function linksFor(config, platform, slug) {
      var site = httpsUrl(config.site_url);
      var origin = platform.protocol + "//" + platform.host;
      var privacy = httpsUrl(config.privacy_url);
      var privacyHref = privacy ? privacy.href
        : (site ? site.protocol + "//" + site.host + site.pathname.replace(/\/+$/, "") + PRIVACY_PATH : null);
      var app = origin + "/app/" + slug;
      return {
        slug: slug,
        openHref: origin + "/#app/" + slug,
        continueHref: function () {
          var p = innerPath();
          return app + "/full" + (p ? "?path=" + encodeURIComponent(p) : "");
        },
        suggestHref: function () {
          var p = innerPath();
          return origin + "/?do=suggest" + (p ? "&path=" + encodeURIComponent(p) : "") + "#app/" + slug;
        },
        // Where a visitor's suggestion is sent and asked about, and where a
        // request's page is (the platform answers its path).
        suggestApi: origin + "/api/public/apps/" + slug + "/suggestions",
        // What Homeroom calls the project and its one line, for an app on
        // the apps domain (a custom domain's lookup already carries both).
        aboutApi: origin + "/api/public/apps/" + slug + "/about",
        requestHref: function (path) {
          return typeof path === "string" && path.indexOf("/#app/" + slug + "/dev/issues/") === 0
            && /^\d{1,9}$/.test(path.slice(("/#app/" + slug + "/dev/issues/").length)) ? origin + path : null;
        },
        communityHref: app + "/dev/hub",
        projectHref: app + "/dev/hub",
        notificationsHref: origin + "/#notifications?app=" + slug,
        siteHref: site ? site.href : origin + "/",
        privacyHref: privacyHref,
        reportHref: origin + "/?report=app#app/" + slug,
      };
    }

    // Gate 2: the platform's own answer, checked against this page's host.
    // Returns the targets, or null for "draw nothing".
    function targetsFrom(config, slug) {
      if (!config || typeof config !== "object") return null;
      var apps = typeof config.apps_domain === "string"
        ? config.apps_domain.toLowerCase() : "";
      if (!isDomain(apps)) return null;
      // This page must be <slug>.<apps domain> exactly.
      if (String(location.hostname).toLowerCase() !== slug + "." + apps) return null;
      var platform = httpsUrl(config.platform_origin);
      if (!platform) return null;
      var platformHost = platform.hostname.toLowerCase();
      // The two domains need not be related: apps can live on a site of
      // their own (onhomeroom.app beside app.onhomeroom.com). What says they
      // are one deployment is the document itself, which the platform's edge
      // answers on every app host, and the exact host match above.
      // Never this app's own host, and never another single-label app.
      if (platformHost === String(location.hostname).toLowerCase()) return null;
      // A tag that names a host must name this deployment's platform.
      var tagged = taggedHost();
      if (tagged && tagged !== platformHost) return null;
      return linksFor(config, platform, slug);
    }

    // A CUSTOM DOMAIN (#4405): an app served at an address its manager owns,
    // say app.example.com, which is under neither the apps domain nor the
    // platform's. The hostname says nothing about which app it is, so the
    // platform is asked: GET <platform_origin>/api/public/app-host?host=<this
    // host>, anonymous and CORS-open, answers the slug for a LIVE custom
    // domain and 404 for anything else. Only a host that could be one is
    // asked about (two or more dots, not under this deployment's domains),
    // and the same tagged-host rule applies.
    function customCandidateHost(config) {
      if (!pageEligible()) return null;
      if (!config || typeof config !== "object") return null;
      var apps = typeof config.apps_domain === "string" ? config.apps_domain.toLowerCase() : "";
      if (!isDomain(apps)) return null;
      var platform = httpsUrl(config.platform_origin);
      if (!platform) return null;
      var host = String(location.hostname || "").toLowerCase();
      if (!isDomain(host) || host.split(".").length < 3) return null;
      if (under(host, apps) || under(host, platform.hostname.toLowerCase())) return null;
      // A staging preview (<slug>--s<id>, or the legacy <slug>--s<id>--<tag>)
      // lives on the previews domain, which is neither of the two above. It
      // is never a custom domain, and asking would log a 404 on every
      // preview load, which a proposal's checks count as a console error.
      if (/--s\d+(--[0-9a-z]+)?$/.test(host.slice(0, host.indexOf(".")))) return null;
      var tagged = taggedHost();
      if (tagged && tagged !== platform.hostname.toLowerCase()) return null;
      return host;
    }

    function customTargetsFrom(config, answer) {
      var slug = answer.slug;
      if (typeof slug !== "string" || !/^[a-z0-9-]+$/.test(slug)) return null;
      var platform = httpsUrl(config.platform_origin);
      if (!platform) return null;
      var t = linksFor(config, platform, slug);
      t.name = oneLine(answer.name, 60);
      t.description = oneLine(answer.description, 200);
      return t;
    }

    // The app's name, when Homeroom has not said it: what its page calls
    // itself, trimmed and clamped, or a readable form of the slug (without
    // the 6-character suffix new apps carry). An app that titles each page
    // ("Explore · ViaTales", "Class Jump | Home") is named by the part of
    // the title that is its own name, the one that reads as its slug, and
    // never by the page in front of it; when no part does, by the slug.
    // Always set as TEXT, never markup. (\u2012-\u2015 are the dashes.)
    var TITLE_PARTS = /\s+[-\u2012-\u2015|·•]\s+|\s*[|·•]\s*|:\s+/;
    function lettersOf(text) {
      return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    }
    function appName(slug) {
      var title = "";
      try { title = String(document.title || ""); } catch (_) { title = ""; }
      title = title.replace(/\s+/g, " ").trim();
      var words = slug.replace(/-[0-9a-f]{6}$/, "").replace(/-/g, " ");
      var parts = title.split(TITLE_PARTS).map(function (part) { return part.trim(); })
        .filter(function (part) { return part; });
      if (parts.length > 1) {
        var own = lettersOf(words);
        var named = null;
        for (var i = 0; own && i < parts.length && !named; i += 1) {
          if (lettersOf(parts[i]) === own) named = parts[i];
        }
        title = named || words.replace(/(^| )[a-z]/g, function (first) { return first.toUpperCase(); });
      }
      if (title.length > 60) title = title.slice(0, 59).trim() + "…";
      return title || words;
    }

    // One line of text, clamped: never markup.
    function oneLine(value, max) {
      if (typeof value !== "string") return "";
      var text = value.replace(/\s+/g, " ").trim();
      return text.length > max ? text.slice(0, max - 1).trim() + "…" : text;
    }
    // The project's name as Homeroom holds it (a custom domain's lookup
    // carries it, the apps domain asks: askAbout), else what the page calls
    // itself.
    function nameOf(t) {
      return t.name || appName(t.slug);
    }
    // Its one-line description: Homeroom's, else the page's own.
    function descriptionOf(t) {
      if (t.description) return t.description;
      var meta = null;
      try {
        meta = typeof document.querySelector === "function"
          ? document.querySelector('meta[name="description"]') : null;
      } catch (_) { meta = null; }
      return oneLine(meta && typeof meta.getAttribute === "function" ? meta.getAttribute("content") : "", 200);
    }
    function aboutLine(t) {
      return nameOf(t) + BUILT_BEFORE + FOOT_BRAND + BUILT_AFTER;
    }

    var CSS = [
      ":host{all:initial}",
      "*{box-sizing:border-box}",
      "[hidden]{display:none!important}",
      // z-index one below the QR overlay (999999) so a transaction prompt
      // still covers the button. Safe-area insets keep it clear of the
      // home indicator and rounded corners.
      // The dock is the tab: the grab line (`grip`), then the H. Against the
      // right edge, at the top, until it is dragged (then `moved`: its top is
      // set inline, its edge by `left`, where it mirrors), moved down by
      // --un-drop below a header the app pins there, and below Homeroom's
      // own header while that is shown (`under-bar`). The hairline around it
      // keeps it apart from a dark page. Its order is its own, whatever
      // direction the app's page reads in (`all:initial` leaves that alone):
      // the H is always at the edge.
      ".dock{position:fixed;top:calc(12px + env(safe-area-inset-top,0px) + var(--un-drop,0px));right:0;z-index:999998;box-sizing:border-box;direction:ltr;display:flex;flex-direction:row;align-items:center;gap:2px;height:48px;padding:0 0 0 3px;border-radius:14px 0 0 14px;background:#171717;box-shadow:0 0 0 1px rgba(255,254,244,0.22),0 2px 10px rgba(0,0,0,0.25);touch-action:none}",
      ".dock.under-bar{top:calc(52px + env(safe-area-inset-top,0px) + var(--un-drop,0px))}",
      ".dock.moved{top:var(--un-y,12px)}",
      ".dock.left{right:auto;left:0;flex-direction:row-reverse;padding:0 3px 0 0;border-radius:0 14px 14px 0}",
      // The grab line: a button the tab's whole height, 3px of it drawn.
      ".grip{position:relative;flex:none;width:16px;height:48px;padding:0;margin:0;border:0;border-radius:8px;background:transparent;cursor:grab;-webkit-tap-highlight-color:transparent}",
      ".grip::before{content:'';position:absolute;left:50%;top:50%;width:3px;height:18px;margin:-9px 0 0 -1.5px;border-radius:2px;background:#FFFEF4;opacity:0.45;transition:opacity 150ms ease}",
      ".dock:hover .grip::before,.dock:focus-within .grip::before,.dock.open .grip::before,.dock.dragging .grip::before{opacity:0.9}",
      ".grip:focus-visible{outline:2px solid #FFFEF4;outline-offset:-4px}",
      // The H. The room between it and the screen's edge is the button's
      // own, corners included (it has no rounding of its own to cut them
      // off), so a press anywhere at the edge is a press on the H, and the
      // tab's black runs under a phone's notch on that side. A pointer over
      // the tab, focus inside it or its menu open: 5px further out.
      ".fab{position:relative;flex:none;box-sizing:content-box;display:flex;align-items:center;justify-content:center;width:36px;height:48px;padding:0 calc(6px + env(safe-area-inset-right,0px)) 0 0;margin:0;border:0;background:transparent;line-height:0;cursor:pointer;transition:padding 150ms ease;-webkit-tap-highlight-color:transparent}",
      ".dock.left .fab{padding:0 0 0 calc(6px + env(safe-area-inset-left,0px))}",
      ".dock:hover .fab,.dock:focus-within .fab,.dock.open .fab{padding-right:calc(11px + env(safe-area-inset-right,0px))}",
      ".dock.left:hover .fab,.dock.left:focus-within .fab,.dock.left.open .fab{padding-right:0;padding-left:calc(11px + env(safe-area-inset-left,0px))}",
      // Its focus ring goes round the H itself.
      ".fab:focus-visible{outline:none}",
      ".fab img{display:block;width:34px;height:34px;border-radius:9px}",
      ".fab:focus-visible img{outline:2px solid #FFFEF4;outline-offset:2px}",
      // Off its edge while a finger carries it: a whole pill, lifted, and
      // nothing slides.
      ".dock.dragging,.dock.left.dragging{padding:0 3px;border-radius:14px;box-shadow:0 0 0 1px rgba(255,254,244,0.22),0 6px 20px rgba(0,0,0,0.35)}",
      ".dock.dragging .fab,.dock.left.dragging .fab{padding:0;transition:none}",
      ".dock.dragging .fab,.dock.dragging .grip{cursor:grabbing}",
      // The menu (#7898), in the app menu's own measures
      // (#apps-switcher-sheet in public/css/app.css and its classes): white,
      // 15/650 title over the name in small caps, a 36px close button, the
      // filled button, one 20px card with an inset hairline, 44px rows with a
      // 20px glyph and a 16px chevron, 13px links at the foot.
      ".panel{position:fixed;z-index:999998;display:flex;flex-direction:column;margin:0;padding:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;background:#fff;color:#1c1c1e;font:14px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:start}",
      // Under 640px it is a sheet from the foot of the screen, over a dimmed
      // page; nothing about where the button sits moves it. The dim covers
      // the button and Homeroom's own header too (the root holds them before
      // it, at the same level), so a button dragged down the screen never
      // lies over the sheet's close button or its rows.
      ".scrim{position:fixed;top:0;right:0;bottom:0;left:0;z-index:999998;margin:0;padding:0;border:0;background:rgba(0,0,0,0.4);-webkit-tap-highlight-color:transparent}",
      ".head{display:flex;flex:none;align-items:center;gap:12px;padding:16px 20px 4px}",
      ".head-text{flex:1;min-width:0}",
      ".heading{display:block;margin:0;font-size:15px;line-height:20px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".name{display:block;margin:0;font-size:11.2px;line-height:17px;font-weight:600;letter-spacing:0.28px;text-transform:uppercase;color:#68686c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".x{display:inline-flex;flex:none;align-items:center;justify-content:center;width:36px;height:36px;margin:0 -8px 0 0;padding:0;border:0;border-radius:999px;background:transparent;color:#68686c;cursor:pointer;-webkit-tap-highlight-color:transparent}",
      ".x svg{display:block;width:24px;height:24px}",
      ".acts{display:flex;flex:none;padding:4px 16px 8px}",
      ".cta{display:inline-flex;flex:1;min-width:0;align-items:center;justify-content:center;height:40px;padding:0 12px;border:1px solid #121a0e;border-radius:999px;background:#ffee6f;color:#121a0e;box-shadow:2px 2px 0 #121a0e;font:inherit;font-size:16px;font-weight:600;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".cta:hover{background:#ffe74a}",
      ".list{flex:1 1 auto;min-height:88px;overflow-y:auto;overscroll-behavior:contain;padding:0 0 12px}",
      ".card{display:flex;align-items:center;gap:12px;margin:4px 16px 8px;padding:12px 14px;border-radius:20px;background:#fff;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.1);color:inherit;text-decoration:none}",
      ".tile{display:block;flex:none;width:40px;height:40px;border-radius:11px;overflow:hidden;line-height:0}",
      ".tile img{display:block;width:40px;height:40px}",
      ".card-text{flex:1;min-width:0}",
      ".card-title{display:block;font-size:15px;font-weight:650;color:#1c1c1e}",
      ".card-sub{display:block;font-size:13px;color:#68686c}",
      ".row{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:0 20px;margin:0;border:0;border-radius:0;background:transparent;color:#3a3a3c;font:inherit;text-align:start;text-decoration:none;cursor:pointer}",
      ".row-text{flex:1;min-width:0;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".ico{display:block;flex:none;width:20px;height:20px;color:#68686c}",
      ".chev{display:block;flex:none;width:16px;height:16px;color:#c7c7cc}",
      ".row:hover,.card:hover,.x:hover{background:#f4f4f5}",
      // The keyboard's ring, drawn inside the control as the app menu's is.
      ".x:focus-visible,.cta:focus-visible,.card:focus-visible,.row:focus-visible,.foot a:focus-visible{outline:2px solid #7C3AED;outline-offset:-2px}",
      ".cta:focus-visible{outline-offset:2px}",
      // The foot: 13px links, each a 44px-tall target with its own side
      // padding, which is the gap between them.
      ".foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0 4px;margin:0;padding:8px 20px 0;font-size:13px;color:#48484a}",
      ".foot a{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border-radius:8px;color:inherit;text-decoration:none}",
      ".foot a:hover{color:#18181b;text-decoration:underline}",
      ".foot svg{display:block;flex:none;width:14px;height:14px}",
      // The two layouts, after the parts they adjust so that they win.
      "@keyframes un-rise{from{transform:translateY(100%)}to{transform:none}}",
      "@keyframes un-dim{from{opacity:0}to{opacity:1}}",
      "@media (max-width:639.98px){.panel{left:0;right:0;bottom:0;top:auto;max-height:min(80vh,calc(100vh - env(safe-area-inset-top,0px) - 48px));max-height:min(80dvh,calc(100dvh - env(safe-area-inset-top,0px) - 48px));border-top:1px solid rgba(0,0,0,0.1);border-radius:28px 28px 0 0;box-shadow:0 -6px 12px -6px rgba(24,39,75,0.12),0 -8px 24px -4px rgba(24,39,75,0.08);animation:un-rise 200ms ease-out}.scrim{animation:un-dim 200ms ease-out}.list{padding-bottom:calc(20px + env(safe-area-inset-bottom,0px))}}",
      // From 640px it hangs from the button, undimmed, on the button's side;
      // under Homeroom's own header the button sits 40px lower, and so does
      // the menu that opens from it.
      "@media (min-width:640px){.scrim{display:none}.panel{right:calc(12px + env(safe-area-inset-right,0px));top:calc(68px + env(safe-area-inset-top,0px) + var(--un-drop,0px));width:min(384px,calc(100vw - 24px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)));max-height:calc(100vh - 80px - env(safe-area-inset-top,0px) - var(--un-drop,0px));border:1px solid rgba(0,0,0,0.1);border-radius:12px;box-shadow:0 6px 12px -6px rgba(24,39,75,0.12),0 8px 24px -4px rgba(24,39,75,0.08)}.panel.left{right:auto;left:calc(12px + env(safe-area-inset-left,0px))}.panel.under-bar{top:calc(108px + env(safe-area-inset-top,0px) + var(--un-drop,0px));max-height:calc(100vh - 120px - env(safe-area-inset-top,0px) - var(--un-drop,0px))}}",
      "@media (prefers-reduced-motion:reduce){.panel,.scrim{animation:none}.fab,.grip::before{transition:none}}",
      // The notice: a small card at the foot of the screen, over the app,
      // which stays usable behind it.
      ".need{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px) + var(--un-lift,0px));transform:translateX(-50%);z-index:999999;box-sizing:border-box;width:min(360px,calc(100vw - 24px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)));max-height:calc(100vh - 32px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - var(--un-lift,0px));overflow-y:auto;overscroll-behavior:contain;padding:14px 16px 12px;border-radius:16px;background:#fff;color:#18181b;box-shadow:0 10px 30px rgba(0,0,0,0.22),0 0 0 1px rgba(0,0,0,0.06);font:14px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:start}",
      ".need-title{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:15px;font-weight:650}",
      ".need-title img{display:block;width:22px;height:22px;border-radius:6px}",
      ".need-what{margin:0 0 2px}",
      ".need-how{margin:0 0 12px;color:#52525b}",
      ".need-acts{display:flex;flex-wrap:wrap;gap:8px}",
      ".need-go,.need-later{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;margin:0;border:0;border-radius:10px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}",
      ".need-go{flex:1;background:#18181b;color:#fff}",
      ".need-later{background:transparent;color:#52525b}",
      ".need-go:hover,.need-go:focus-visible{background:#27272a;outline:none}",
      ".need-later:hover,.need-later:focus-visible{background:#f4f4f5;outline:none}",
      ".need-go:focus-visible,.need-later:focus-visible{outline:2px solid #7C3AED;outline-offset:2px}",
      ".bar{position:fixed;left:0;right:0;top:0;z-index:999998;display:flex;align-items:center;gap:8px;min-height:calc(40px + env(safe-area-inset-top,0px));padding:env(safe-area-inset-top,0px) calc(8px + env(safe-area-inset-right,0px)) 0 calc(12px + env(safe-area-inset-left,0px));background:#fff;color:#18181b;box-shadow:0 1px 0 rgba(0,0,0,0.08);font:14px/1.2 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}",
      ".bar img{display:block;width:22px;height:22px}",
      ".brand{font-weight:700}",
      ".sep{color:#a1a1aa}",
      ".title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#52525b}",
      ".close{width:32px;height:32px;padding:0;margin:0;border:0;border-radius:8px;background:transparent;color:#52525b;font:20px/1 system-ui,sans-serif;cursor:pointer}",
      ".close:hover,.close:focus-visible{background:#f4f4f5;outline:none}",
      "@media (prefers-color-scheme: dark){.bar,.need{background:#18181b;color:#f4f4f5;box-shadow:0 10px 30px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.08)}.title,.close,.need-how,.need-later{color:#a1a1aa}.need-go{background:#f4f4f5;color:#18181b}.need-go:hover,.need-go:focus-visible{background:#e4e4e7}.need-later:hover,.need-later:focus-visible{background:#27272a}.close:hover,.close:focus-visible{background:#27272a}.panel{background:#18181b;color:#f4f4f5;border-color:rgba(255,255,255,0.1)}.scrim{background:rgba(0,0,0,0.6)}.name,.x,.ico,.card-sub{color:#a1a1aa}.chev{color:#52525b}.card{background:#18181b;box-shadow:inset 0 0 0 1px rgba(255,255,255,0.1)}.card-title{color:#f4f4f5}.row{color:#e4e4e7}.row:hover,.card:hover,.x:hover{background:#27272a}.foot{color:#d4d4d8}.foot a:hover{color:#f4f4f5}}",
    ].join("\n");

    function el(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      return node;
    }

    function mark(size) {
      var img = el("img");
      img.src = MARK_SRC;
      // The control around it carries the accessible name.
      img.alt = "";
      img.width = size;
      img.height = size;
      return img;
    }

    // An outline glyph, or null where the document cannot make one (the
    // words stand without it). Built node by node: nothing is parsed.
    var SVG_NS = "http://www.w3.org/2000/svg";
    function glyph(cls, d) {
      if (typeof document.createElementNS !== "function") return null;
      try {
        var svg = document.createElementNS(SVG_NS, "svg");
        if (cls) svg.setAttribute("class", cls);
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");
        var path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        path.setAttribute("d", d);
        svg.appendChild(path);
        return svg;
      } catch (_) { return null; }
    }

    function draw(t) {
      if (!document.body || document.getElementById(HOST_ID)) return null;
      var host = el("div");
      host.id = HOST_ID;
      if (typeof host.attachShadow !== "function") return null;
      var root;
      try { root = host.attachShadow({ mode: "closed" }); } catch (_) { return null; }

      var style = el("style");
      style.textContent = CSS;
      root.appendChild(style);

      // The slim header: the wordmark and the app's name.
      var bar = el("div", "bar");
      bar.hidden = true;
      bar.setAttribute("role", "banner");
      var brand = el("span", "brand", "Homeroom");
      var sep = el("span", "sep", "/");
      sep.setAttribute("aria-hidden", "true");
      var title = el("span", "title");
      var close = el("button", "close", "×");
      close.type = "button";
      close.setAttribute("aria-label", HIDE_HEADER);
      bar.appendChild(mark(22));
      bar.appendChild(brand);
      bar.appendChild(sep);
      bar.appendChild(title);
      bar.appendChild(close);

      // The menu (#7898): the app menu's sheet.
      var panel = el("div", "panel");
      panel.id = "un-homeroom-panel";
      panel.hidden = true;
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", MENU_TITLE);
      // The dim behind the sheet on a narrow screen. A tap on it closes.
      var scrim = el("div", "scrim");
      scrim.hidden = true;
      scrim.setAttribute("aria-hidden", "true");
      function put(parent, child) {
        if (child) parent.appendChild(child);
        return child;
      }
      // What the sheet is, the app it is about, and the way out of it.
      var head = el("div", "head");
      var headText = el("div", "head-text");
      var heading = el("p", "heading", MENU_TITLE);
      var name = el("p", "name");
      headText.appendChild(heading);
      headText.appendChild(name);
      var shut = el("button", "x");
      shut.type = "button";
      shut.setAttribute("aria-label", CLOSE_MENU);
      put(shut, glyph(null, GLYPH.close));
      head.appendChild(headText);
      head.appendChild(shut);
      // A link that opens in a new tab, so the app stays where it was. No
      // referrer: the address the person is on, with whatever its query
      // carries, is not sent along.
      function newTab(a, href) {
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return a;
      }
      // The one filled button.
      var acts = el("div", "acts");
      var suggest = newTab(el("a", "cta", SUGGEST), t.suggestHref());
      acts.appendChild(suggest);
      // The one card: the app inside the platform, in this tab, over the
      // line that says what a Homeroom app is.
      var open = el("a", "card");
      open.href = t.openHref;
      var tile = el("span", "tile");
      tile.setAttribute("aria-hidden", "true");
      var tileMark = mark(40);
      // A missing picture leaves the words, never a torn-image box.
      tileMark.onerror = function () { if (tile.parentNode) tile.parentNode.removeChild(tile); };
      tile.appendChild(tileMark);
      var openText = el("span", "card-text");
      openText.appendChild(el("span", "card-title", OPEN));
      var aboutSub = el("span", "card-sub", aboutLine(t));
      openText.appendChild(aboutSub);
      open.appendChild(tile);
      open.appendChild(openText);
      put(open, glyph("chev", GLYPH.chevron));
      // A row: its glyph, its words, and a chevron on the ones that go
      // somewhere. `said` is the node that holds the words.
      function menuRow(tag, d, text, goes) {
        var row = el(tag, "row");
        put(row, glyph("ico", d));
        row.said = el("span", "row-text", text);
        row.appendChild(row.said);
        if (goes) put(row, glyph("chev", GLYPH.chevron));
        return row;
      }
      // The project's places on Homeroom.
      function tabRow(d, text, href) {
        return newTab(menuRow("a", d, text, true), href);
      }
      var cont = tabRow(GLYPH.out, CONTINUE, t.continueHref());
      var community = tabRow(GLYPH.people, COMMUNITY, t.communityHref);
      var notifications = tabRow(GLYPH.bell, NOTIFICATIONS, t.notificationsHref);
      var toggle = menuRow("button", GLYPH.header, SHOW_HEADER, false);
      toggle.type = "button";
      toggle.setAttribute("aria-pressed", "false");
      // Built on Homeroom, Privacy, Report app. Each opens in a new tab, so
      // the app stays where it was; the first two leave for the site, and
      // carry the mark the app menu's Terms and Privacy carry.
      var foot = el("div", "foot");
      foot.setAttribute("role", "navigation");
      foot.setAttribute("aria-label", BUILT_ON);
      function footLink(text, href, before, after) {
        if (!href) return null;
        var a = el("a");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener";
        if (before) put(a, glyph(null, before));
        a.appendChild(el("span", null, text));
        if (after) put(a, glyph(null, after));
        foot.appendChild(a);
        return a;
      }
      var what = footLink(BUILT_ON, t.siteHref, null, GLYPH.out);
      var privacy = footLink(PRIVACY, t.privacyHref, null, GLYPH.out);
      var report = footLink(REPORT_APP, t.reportHref, GLYPH.flag, null);
      // The only part that scrolls: the head and the button stay put.
      var list = el("div", "list");
      list.appendChild(open);
      list.appendChild(cont);
      list.appendChild(community);
      list.appendChild(notifications);
      list.appendChild(toggle);
      list.appendChild(foot);
      panel.appendChild(head);
      panel.appendChild(acts);
      panel.appendChild(list);

      // The button.
      var fab = el("button", "fab");
      fab.type = "button";
      fab.title = "Homeroom";
      fab.setAttribute("aria-label", "Homeroom");
      fab.setAttribute("aria-haspopup", "dialog");
      fab.setAttribute("aria-expanded", "false");
      fab.setAttribute("aria-controls", "un-homeroom-panel");
      var fabMark = mark(34);
      // A broken image is worse than no button: an origin that does not
      // route the platform asset prefixes would otherwise leave a torn-image
      // box in somebody's corner. Attached BEFORE src starts the load.
      fabMark.onerror = function () {
        if (host.parentNode) host.parentNode.removeChild(host);
      };
      fab.appendChild(fabMark);

      // The grab line: drag it (or the H) to move the tab; arrow keys move
      // it too, up and down, or to the other edge.
      var grip = el("button", "grip");
      grip.type = "button";
      grip.title = MOVE;
      grip.setAttribute("aria-label", MOVE);
      var dock = el("div", "dock");
      dock.appendChild(grip);
      dock.appendChild(fab);

      // The notice (#7883), closed until an app's call asks for it.
      var need = el("div", "need");
      need.hidden = true;
      need.setAttribute("role", "status");
      need.setAttribute("aria-label", NEEDS_TITLE);
      var needTitle = el("p", "need-title");
      needTitle.appendChild(mark(22));
      needTitle.appendChild(el("span", null, NEEDS_TITLE));
      var needWhat = el("p", "need-what");
      var needHow = el("p", "need-how", NEEDS_HOW);
      var needGo = el("a", "need-go", NEEDS_GO);
      needGo.href = t.continueHref();
      needGo.target = "_blank";
      needGo.rel = "noopener noreferrer";
      var needLater = el("button", "need-later", NEEDS_LATER);
      needLater.type = "button";
      var needActs = el("div", "need-acts");
      needActs.appendChild(needGo);
      needActs.appendChild(needLater);
      need.appendChild(needTitle);
      need.appendChild(needWhat);
      need.appendChild(needHow);
      need.appendChild(needActs);

      // The order is the stacking order: the dim over the header and the
      // button, the menu over the dim. It is the reading order too: Tab
      // goes from the H into the menu it opened.
      root.appendChild(bar);
      root.appendChild(dock);
      root.appendChild(scrim);
      root.appendChild(panel);
      root.appendChild(need);

      // Where the dock is: null until it is dragged (the top of the right
      // edge, from CSS), then { left, y } for this load only.
      var spot = null;
      var EDGE = 12;
      // The tab's own measures, for a document that cannot be asked.
      var TAB_W = 63;
      var TAB_H = 48;
      function viewport() {
        return { w: window.innerWidth || 0, h: window.innerHeight || 0 };
      }
      function dockBox() {
        return typeof dock.getBoundingClientRect === "function" ? dock.getBoundingClientRect() : null;
      }
      function clampY(y, height) {
        var v = viewport();
        return Math.max(EDGE, Math.min(y, Math.max(EDGE, v.h - (height || TAB_H) - EDGE)));
      }
      function setClass(node, name, on) {
        var list = String(node.className || "").split(" ").filter(function (c) { return c && c !== name; });
        if (on) list.push(name);
        node.className = list.join(" ");
      }
      function placeDock() {
        setClass(dock, "moved", !!spot);
        setClass(dock, "left", !!(spot && spot.left));
        if (spot && dock.style) dock.style.setProperty("--un-y", Math.round(spot.y) + "px");
      }
      // Under 640px the menu is the sheet at the foot of the screen, wherever
      // the button is (the stylesheet's own breakpoint, read the same way).
      function asSheet() {
        var w = viewport().w;
        return w > 0 && w < 640;
      }
      // From 640px the menu opens toward the middle of the screen: under the
      // button when it is in the top half, over it in the bottom half, on its
      // side, and never taller than the room on that side (its rows scroll).
      function placePanel() {
        setClass(panel, "left", !!(spot && spot.left));
        if (asSheet()) {
          // Whatever a drag on a wider screen left inline would pin the
          // sheet to the button.
          if (panel.style) { panel.style.top = ""; panel.style.bottom = ""; panel.style.maxHeight = ""; }
          return;
        }
        var box = dockBox();
        if (!spot || !box || !box.height || !panel.style) return;
        var v = viewport();
        var room;
        if ((box.top + box.bottom) / 2 < v.h / 2) {
          panel.style.top = Math.round(box.bottom + 8) + "px";
          panel.style.bottom = "auto";
          room = v.h - box.bottom - 8;
        } else {
          panel.style.top = "auto";
          panel.style.bottom = Math.round(v.h - box.top + 8) + "px";
          room = box.top - 8;
        }
        panel.style.maxHeight = Math.max(0, Math.round(room - EDGE)) + "px";
      }
      function moveTo(left, y) {
        var box = dockBox();
        spot = { left: !!left, y: clampY(y, box && box.height) };
        placeDock();
        if (!panel.hidden) placePanel();
      }

      // While the sheet is up, the dim lies over the H and its grip: a tap
      // cannot reach them, so Tab does not either, or focus would go where
      // nobody can see it. They come back when the sheet closes, or becomes
      // the popover on a wider window.
      function shelveDock() {
        var away = !panel.hidden && asSheet();
        [grip, fab].forEach(function (node) {
          if (away) node.setAttribute("tabindex", "-1");
          else if (typeof node.removeAttribute === "function") node.removeAttribute("tabindex");
        });
      }
      function setPanel(open) {
        if (open) name.textContent = nameOf(t);
        if (open) aboutSub.textContent = aboutLine(t);
        // The page the person is on now, not the one the app loaded on.
        if (open) cont.href = t.continueHref();
        if (open) suggest.href = t.suggestHref();
        if (open) placePanel();
        // One thing open at a time: the menu replaces the notice (#7883).
        if (open) need.hidden = true;
        panel.hidden = !open;
        scrim.hidden = !open;
        // The tab stays out while its menu is open.
        setClass(dock, "open", !!open);
        shelveDock();
        fab.setAttribute("aria-expanded", open ? "true" : "false");
        // Focus moves into the menu, onto its first action: Tab then walks
        // the rest.
        if (open) focusOn(suggest);
      }
      function focusOn(node) {
        try { if (node && typeof node.focus === "function") node.focus(); } catch (_) { /* stays put */ }
      }
      function setHeader(show) {
        if (show) title.textContent = nameOf(t);
        bar.hidden = !show;
        setClass(dock, "under-bar", show);
        setClass(panel, "under-bar", show);
        toggle.said.textContent = show ? HIDE_HEADER : SHOW_HEADER;
        toggle.setAttribute("aria-pressed", show ? "true" : "false");
      }

      // Dragging. A press that moves more than a few pixels is a drag, on
      // the grip or the H; a press that does not is the H's tap. The click
      // a drag ends with is swallowed so it does not open the panel.
      var press = null;
      var dragged = false;
      function onDown(e) {
        if (!e || (e.button !== undefined && e.button !== 0)) return;
        var box = dockBox();
        if (!box) return;
        press = { x: e.clientX, y: e.clientY, dx: e.clientX - box.left, dy: e.clientY - box.top, moving: false, id: e.pointerId };
        dragged = false;
        // Held from the press: a quick first move already leaves the grip.
        try { if (e.target && e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId); } catch (_) { /* fine without */ }
      }
      function onMove(e) {
        if (!press || (press.id !== undefined && e.pointerId !== press.id)) return;
        if (!press.moving) {
          if (Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) < 6) return;
          press.moving = true;
          setPanel(false);
          setClass(dock, "dragging", true);
        }
        if (e.preventDefault) e.preventDefault();
        var v = viewport();
        var x = e.clientX - press.dx;
        // While dragging it follows the finger on both axes, off its edge;
        // the edge it goes back to is only decided on release. Its width is
        // read now: carried, it is not as wide as it was at rest.
        var box = dockBox();
        var w = (box && box.right - box.left) || TAB_W;
        moveTo(x + w / 2 < v.w / 2, e.clientY - press.dy);
        if (dock.style) {
          dock.style.left = Math.round(Math.max(0, Math.min(x, v.w - w))) + "px";
          dock.style.right = "auto";
        }
      }
      function onUp(e) {
        if (!press) return;
        var moving = press.moving;
        press = null;
        if (!moving) return;
        dragged = true;
        // Read while it is still carried: back on an edge it is wider, and
        // its middle would be somewhere else.
        var box = dockBox();
        setClass(dock, "dragging", false);
        var v = viewport();
        if (dock.style) { dock.style.left = ""; dock.style.right = ""; }
        var mid = box ? (box.left + box.right) / 2 : v.w;
        moveTo(mid < v.w / 2, box ? box.top : (spot ? spot.y : EDGE));
        if (e && e.preventDefault) e.preventDefault();
      }
      [grip, fab].forEach(function (node) {
        node.addEventListener("pointerdown", onDown);
        node.addEventListener("pointermove", onMove);
        node.addEventListener("pointerup", onUp);
        node.addEventListener("pointercancel", onUp);
      });
      grip.addEventListener("keydown", function (e) {
        var box = dockBox();
        var y = spot ? spot.y : (box ? box.top : EDGE);
        var left = !!(spot && spot.left);
        if (e.key === "ArrowUp") moveTo(left, y - 24);
        else if (e.key === "ArrowDown") moveTo(left, y + 24);
        else if (e.key === "ArrowLeft") moveTo(true, y);
        else if (e.key === "ArrowRight") moveTo(false, y);
        else return;
        if (e.preventDefault) e.preventDefault();
      });
      window.addEventListener && window.addEventListener("resize", function () {
        // A turned phone, or a window dragged across 640px, changes which
        // of the two the open menu is: placing it again lets the sheet go
        // of a dragged button, and hangs the popover from it.
        if (spot) moveTo(spot.left, spot.y);
        shelveDock();
      });

      fab.addEventListener("click", function () {
        if (dragged) { dragged = false; return; }
        setPanel(panel.hidden);
      });
      toggle.addEventListener("click", function () {
        setHeader(bar.hidden);
        setPanel(false);
      });
      // The sheet's own ways out: its close button, which hands focus back
      // to the H, and a tap on the dimmed page.
      shut.addEventListener("click", function () { setPanel(false); focusOn(fab); });
      scrim.addEventListener("click", function () { setPanel(false); });
      close.addEventListener("click", function () { setHeader(false); });
      // The notice. `declined` is "Not now", per kind of request, for this
      // page load. Is the person tapping? Only the browser can say
      // (transient user activation); where it cannot, nothing is shown.
      var declined = {};
      var asked = null;
      var cameFrom = null;
      // A bar the app pins along the bottom (its tab bar): the notice sits
      // above it, not on it.
      function liftNeed() {
        var lift = 0;
        try {
          if (typeof document.elementsFromPoint === "function"
            && typeof window.getComputedStyle === "function") {
            var bar = pinnedAt(window.innerWidth / 2, window.innerHeight - 2, host);
            if (bar && bar.top > window.innerHeight / 2) lift = Math.round(window.innerHeight - bar.top);
          }
        } catch (_) { lift = 0; }
        try { need.style.setProperty("--un-lift", lift + "px"); } catch (_) { /* stays at the foot */ }
      }
      function tapping() {
        try {
          return typeof navigator !== "undefined" && !!navigator.userActivation
            && navigator.userActivation.isActive === true;
        } catch (_) { return false; }
      }
      function setNeed(show) {
        need.hidden = !show;
      }
      function showNeed(what) {
        if (typeof what !== "string" || !Object.prototype.hasOwnProperty.call(NEEDS_WHAT, what)) return;
        if (!need.hidden || declined[what] === true || !tapping()) return;
        asked = what;
        needWhat.textContent = NEEDS_WHAT[what];
        // The page the person is on now.
        needGo.href = t.continueHref();
        // Where the person was (a search box, say), to hand focus back if
        // they answer "Not now" with a tap on it.
        try { cameFrom = document.activeElement || null; } catch (_) { cameFrom = null; }
        setPanel(false);
        liftNeed();
        setNeed(true);
      }
      needGo.addEventListener("click", function () { setNeed(false); });
      function declineNeed() {
        if (asked) declined[asked] = true;
        // Focus sits in the notice only if the person put it there. Read it
        // before the notice hides, and from this root: to the page, focus on
        // the menu's button looks the same.
        var inside = false;
        try {
          var at = root.activeElement;
          inside = !!at && (at === needGo || at === needLater);
        } catch (_) { inside = false; }
        setNeed(false);
        var back = cameFrom;
        cameFrom = null;
        if (inside && back && back !== host && back !== document.body) focusOn(back);
      }
      needLater.addEventListener("click", declineNeed);
      // A row that opened a tab leaves the panel closed behind it.
      [suggest, cont, community, notifications].forEach(function (row) {
        row.addEventListener("click", function () { setPanel(false); });
      });
      // Escape, or a tap anywhere outside the button and panel, closes the
      // panel. composedPath() is how a listener outside a closed root tells
      // whether the event came from inside it.
      document.addEventListener("keydown", function (e) {
        if (e && e.key === "Escape" && !need.hidden) { declineNeed(); return; }
        if (e && e.key === "Escape" && !panel.hidden) { setPanel(false); focusOn(fab); }
      });
      document.addEventListener("click", function (e) {
        if (panel.hidden) return;
        var path = e && typeof e.composedPath === "function" ? e.composedPath() : [];
        for (var i = 0; i < path.length; i += 1) if (path[i] === host) return;
        setPanel(false);
      }, true);

      document.body.appendChild(host);
      return {
        host: host, root: root, dock: dock, grip: grip, fab: fab, panel: panel, bar: bar, toggle: toggle, close: close,
        name: name, title: title, open: open, what: what, privacy: privacy, report: report,
        cont: cont, suggest: suggest, community: community, notifications: notifications,
        scrim: scrim, shut: shut,
        need: need, showNeed: showNeed,
        moveTo: moveTo, moved: function () { return !!spot; },
      };
    }

    // The page footer. A faint band on the app's own ground, light or dark
    // as the app's background is (read off the page, never the system
    // setting: an app may be light on a dark phone). --un-lift is the height
    // of a bar the app pins to the bottom of the screen, so the footer's
    // words end above it.
    var FOOT_CSS = [
      ":host{all:initial;display:block}",
      "*{box-sizing:border-box}",
      ".pf{display:flex;flex-direction:column;align-items:center;gap:4px;margin:0;padding:20px calc(16px + env(safe-area-inset-right,0px)) calc(20px + env(safe-area-inset-bottom,0px) + var(--un-lift,0px)) calc(16px + env(safe-area-inset-left,0px));background:rgba(0,0,0,0.035);color:#52525b;border-top:1px solid rgba(0,0,0,0.08);font:13px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center}",
      ".pf.dark{background:rgba(255,255,255,0.05);color:#a1a1aa;border-top-color:rgba(255,255,255,0.1)}",
      ".pf p{margin:0;max-width:min(100%,560px);overflow-wrap:anywhere}",
      ".pf .name{color:#18181b;font-size:15px;font-weight:650;line-height:1.35}",
      ".pf.dark .name{color:#f4f4f5}",
      ".pf .desc{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}",
      ".line{display:block;margin-top:6px}",
      ".line img{display:inline-block;width:20px;height:20px;margin:0 6px 0 0;border-radius:5px;vertical-align:-5px}",
      ".pf a{color:inherit;text-decoration:none}",
      ".pf a.brand,.acts a{color:#18181b;font-weight:650}",
      ".pf.dark a.brand,.pf.dark .acts a{color:#f4f4f5}",
      ".pf a:hover,.pf a:focus-visible{text-decoration:underline;outline:none}",
      ".pf a:focus-visible{outline:2px solid #7C3AED;outline-offset:2px;border-radius:4px}",
      ".acts,.links{display:inline-flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:0 8px;max-width:100%}",
      ".acts{gap:0 20px;margin-top:2px}",
      ".acts a,.links a{display:inline-flex;align-items:center;min-height:32px}",
      ".links{font-size:12px}",
      ".sg{display:flex;flex-direction:column;align-items:stretch;gap:8px;width:min(100%,440px);margin:8px 0 4px;text-align:left}",
      ".sg[hidden],.said[hidden],.sg .err[hidden]{display:none}",
      ".sg label{color:#18181b;font-weight:650}",
      ".pf.dark .sg label{color:#f4f4f5}",
      ".sg textarea{display:block;width:100%;min-height:88px;margin:0;padding:8px 10px;border:1px solid rgba(0,0,0,0.25);border-radius:8px;background:#fff;color:#18181b;font:inherit;font-size:16px;line-height:1.4;resize:vertical}",
      ".pf.dark .sg textarea{border-color:rgba(255,255,255,0.3);background:#18181b;color:#f4f4f5}",
      ".sg textarea:focus-visible,.sg button:focus-visible{outline:2px solid #7C3AED;outline-offset:2px}",
      ".sg .hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}",
      ".sg .fine{font-size:12px}",
      ".sg .err{color:#b91c1c;font-weight:650}",
      ".pf.dark .sg .err{color:#fca5a5}",
      ".sg .btns{display:flex;flex-wrap:wrap;gap:8px}",
      ".sg button{min-height:36px;margin:0;padding:0 16px;border:1px solid rgba(0,0,0,0.25);border-radius:8px;background:transparent;color:#18181b;font:inherit;font-weight:650;cursor:pointer}",
      ".pf.dark .sg button{border-color:rgba(255,255,255,0.3);color:#f4f4f5}",
      ".sg button.go{border-color:#18181b;background:#18181b;color:#fff}",
      ".pf.dark .sg button.go{border-color:#f4f4f5;background:#f4f4f5;color:#18181b}",
      ".sg button:disabled{opacity:0.5;cursor:default}",
      ".said{margin-top:6px}",
      ".said a{color:#18181b;font-weight:650;text-decoration:underline}",
      ".pf.dark .said a{color:#f4f4f5}",
    ].join("\n");

    // Is the app's ground dark? Its body's background, else the root's;
    // none at all is the browser's white.
    function groundIsDark() {
      if (typeof window.getComputedStyle !== "function") return false;
      var nodes = [document.body, document.documentElement];
      for (var i = 0; i < nodes.length; i += 1) {
        if (!nodes[i]) continue;
        var bg;
        try { bg = String(window.getComputedStyle(nodes[i]).backgroundColor || ""); } catch (_) { continue; }
        var m = bg.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/);
        if (!m) continue;
        var alpha = m[4] === undefined ? 1 : parseFloat(m[4]) / (m[4].slice(-1) === "%" ? 100 : 1);
        if (!(alpha > 0.5)) continue;
        var lum = 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3];
        return lum < 128;
      }
      return false;
    }
    function setGround(page) {
      if (page) page.box.className = groundIsDark() ? "pf dark" : "pf";
    }

    // "Suggest an improvement": a text box under the footer's links, for a
    // visitor with no account (the header comment says what is sent, where,
    // and what is drawn back). `improve` is the link that opens it; its own
    // address stays the app in Homeroom with its menu up, for a new-tab
    // click and wherever the box cannot be used. Returns what the footer
    // keeps of it: its nodes, and `rename` for a page that changes its name.
    function suggestBox(t, box, improve) {
      var form = el("form", "sg");
      form.hidden = true;
      form.setAttribute("novalidate", "");
      var label = el("label", null, ASK_BEFORE + nameOf(t) + ASK_AFTER);
      label.setAttribute("for", "un-sg-text");
      var text = el("textarea");
      text.id = "un-sg-text";
      text.setAttribute("rows", "3");
      text.setAttribute("maxlength", String(SUGGEST_MAX));
      // A field no person sees or reaches: one that arrives filled in was a
      // script's (the platform answers it as taken and files nothing).
      var trap = el("input", "hp");
      trap.type = "text";
      trap.name = "website";
      trap.tabIndex = -1;
      trap.setAttribute("autocomplete", "off");
      trap.setAttribute("aria-hidden", "true");
      var fine = el("p", "fine", ASK_FINE);
      var err = el("p", "err");
      err.hidden = true;
      err.setAttribute("role", "alert");
      var btns = el("span", "btns");
      var send = el("button", "go", SEND);
      send.type = "submit";
      send.disabled = true;
      var cancel = el("button", null, CANCEL);
      cancel.type = "button";
      btns.appendChild(send);
      btns.appendChild(cancel);
      form.appendChild(label);
      form.appendChild(text);
      form.appendChild(trap);
      form.appendChild(fine);
      form.appendChild(err);
      form.appendChild(btns);
      box.appendChild(form);
      // What it says once it is sent, or cannot be sent from here: one
      // sentence and one link.
      var said = el("p", "said");
      said.hidden = true;
      said.setAttribute("role", "status");
      var saidWords = el("span");
      var saidLink = el("a");
      saidLink.target = "_blank";
      said.appendChild(saidWords);
      said.appendChild(saidLink);
      box.appendChild(said);

      // null: not asked yet. "asking", then true or false, once.
      var takes = null;
      var sending = false;
      function fail(words) {
        err.textContent = words || "";
        err.hidden = !words;
      }
      function ready() {
        send.disabled = sending || takes !== true;
        send.textContent = sending ? SENDING : SEND;
        // While it is on its way the box stays: its answer is said in it.
        cancel.disabled = sending;
      }
      function close() {
        form.hidden = true;
        improve.setAttribute("aria-expanded", "false");
      }
      // One sentence and its link in place of the box.
      function say(words, linkText, href, rel) {
        close();
        saidWords.textContent = words + " ";
        saidLink.textContent = linkText;
        saidLink.href = href;
        saidLink.rel = rel;
        said.hidden = false;
      }
      // Not from this page: the same thing in Homeroom, one tap away.
      function elsewhere(words) {
        takes = false;
        say(words, SUGGEST_THERE, t.suggestHref(), "noopener noreferrer");
      }
      function ask() {
        takes = "asking";
        var asked;
        try {
          asked = window.fetch(t.suggestApi, { method: "GET", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
        } catch (_) { elsewhere(IN_HOMEROOM); return; }
        asked.then(function (res) { return res && res.ok ? res.json() : null; })
          .then(function (answer) {
            if (!answer || answer.open !== true) { elsewhere(IN_HOMEROOM); return; }
            takes = true;
            ready();
          })
          .catch(function () { elsewhere(IN_HOMEROOM); });
      }
      function open() {
        said.hidden = true;
        form.hidden = false;
        improve.setAttribute("aria-expanded", "true");
        fail("");
        ready();
        if (takes === null) ask();
        try { text.focus(); } catch (_) {}
      }
      function sent(answer) {
        var href = t.requestHref(answer && answer.path);
        text.value = "";
        say(THANKS, FOLLOW, href || t.projectHref, "noopener");
      }
      function submit() {
        if (sending || takes !== true) return;
        var words = String(text.value || "").trim();
        if (words.length < SUGGEST_MIN) { fail(REFUSED.too_short); return; }
        if (words.length > SUGGEST_MAX) { fail(REFUSED.too_long); return; }
        sending = true;
        fail("");
        ready();
        var done = function () { sending = false; ready(); };
        var posted;
        try {
          posted = window.fetch(t.suggestApi, {
            method: "POST", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: words, website: String(trap.value || "") }),
          });
        } catch (_) { done(); fail(REFUSED.unavailable); return; }
        posted.then(function (res) {
          var status = res ? res.status : 0;
          return res.json().catch(function () { return null; }).then(function (answer) {
            done();
            if (status === 201 || status === 202) { sent(answer); return; }
            var code = answer && typeof answer.code === "string" ? answer.code : (status === 429 ? "busy" : "");
            // Their words stay in the box for what they can put right, and
            // for what may work a moment later (the network, the platform).
            if (Object.prototype.hasOwnProperty.call(REFUSED, code)) { fail(REFUSED[code]); return; }
            // The project takes none from this page (any more).
            if (status === 403 || status === 404) { elsewhere(NOT_SENT); return; }
            fail(REFUSED.unavailable);
          });
        }).catch(function () { done(); fail(REFUSED.unavailable); });
      }

      improve.setAttribute("aria-expanded", "false");
      improve.addEventListener("click", function (event) {
        // The page the person is on now, not the one the app loaded on.
        improve.href = t.suggestHref();
        // A new-tab click, an older browser, or a project already known to
        // take none this way: the link itself.
        if (!event || takes === false || typeof window.fetch !== "function") return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (event.button && event.button !== 0)) return;
        if (typeof event.preventDefault === "function") event.preventDefault();
        if (form.hidden) open(); else if (!sending) close();
      });
      cancel.addEventListener("click", function () {
        if (sending) return;
        close();
        try { improve.focus(); } catch (_) {}
      });
      form.addEventListener("submit", function (event) {
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        submit();
      });
      form.addEventListener("keydown", function (event) {
        if (!event || event.key !== "Escape" || sending) return;
        close();
        try { improve.focus(); } catch (_) {}
      });
      return {
        form: form, text: text, trap: trap, send: send, cancel: cancel, err: err, said: said, link: saidLink,
        rename: function (now) {
          var asks = ASK_BEFORE + now + ASK_AFTER;
          if (label.textContent !== asks) label.textContent = asks;
        },
      };
    }

    function drawFoot(t) {
      if (!document.body || document.getElementById(FOOT_ID)) return null;
      var host = el("div");
      host.id = FOOT_ID;
      if (typeof host.attachShadow !== "function") return null;
      var root;
      try { root = host.attachShadow({ mode: "closed" }); } catch (_) { return null; }
      var style = el("style");
      style.textContent = FOOT_CSS;
      root.appendChild(style);

      var box = el("footer", "pf");
      box.setAttribute("aria-label", BUILT_ON);
      // What the app is: its name, and its one line when it has one.
      var name = el("p", "name", nameOf(t));
      box.appendChild(name);
      var desc = descriptionOf(t) ? el("p", "desc", descriptionOf(t)) : null;
      if (desc) box.appendChild(desc);
      // What Homeroom is. "Homeroom" is the link, to the site.
      var icon = mark(20);
      // A missing picture leaves the words, never a torn-image box.
      icon.onerror = function () { if (icon.parentNode) icon.parentNode.removeChild(icon); };
      var line = el("p", "line");
      line.appendChild(icon);
      var before = el("span", null, nameOf(t) + BUILT_BEFORE);
      line.appendChild(before);
      var brand = el("a", "brand", FOOT_BRAND);
      brand.href = t.siteHref;
      brand.target = "_blank";
      brand.rel = "noopener";
      line.appendChild(brand);
      line.appendChild(el("span", null, BUILT_AFTER));
      box.appendChild(line);

      // Each link opens in a new tab, so the app stays where it was.
      function linkIn(row, text, href, rel) {
        if (!href) return null;
        // A dot between the small links; the two larger ones are spaced, so
        // nothing is left hanging when they wrap onto two lines.
        if (row === links && row.children && row.children.length) {
          var dot = el("span", null, "·");
          dot.setAttribute("aria-hidden", "true");
          row.appendChild(dot);
        }
        var a = el("a", null, text);
        a.href = href;
        a.target = "_blank";
        a.rel = rel || "noopener";
        row.appendChild(a);
        return a;
      }
      // The project's page, and the app in Homeroom with its menu up, where
      // suggesting is the next tap. No referrer on the second: it carries
      // the page's path, and the address itself is not sent along.
      var acts = el("span", "acts");
      var links = el("span", "links");
      var open = linkIn(acts, OPEN, t.projectHref);
      var improve = linkIn(acts, IMPROVE, t.suggestHref(), "noopener noreferrer");
      box.appendChild(acts);
      var suggest = suggestBox(t, box, improve);
      var privacy = linkIn(links, PRIVACY, t.privacyHref);
      var report = linkIn(links, REPORT, t.reportHref);
      box.appendChild(links);
      root.appendChild(box);

      document.body.appendChild(host);
      var page = {
        host: host, root: root, box: box, brand: brand, open: open, improve: improve,
        privacy: privacy, report: report, suggest: suggest,
        // An app names its page after its data loads and changes it as
        // people move around: the name follows it.
        rename: function () {
          var now = nameOf(t);
          if (name.textContent !== now) name.textContent = now;
          if (before.textContent !== now + BUILT_BEFORE) before.textContent = now + BUILT_BEFORE;
          // Homeroom's one line can arrive after the first paint.
          var words = descriptionOf(t);
          if (words && !desc && typeof box.insertBefore === "function") {
            desc = el("p", "desc", words);
            box.insertBefore(desc, line);
          } else if (words && desc && desc.textContent !== words) {
            desc.textContent = words;
          }
          improve.href = t.suggestHref();
          suggest.rename(now);
        },
      };
      setGround(page);
      return page;
    }

    // The button, then the footer, both kept clear of the app's bars.
    // Returns a function that says the project's name again, or nothing
    // when nothing was drawn.
    // `shown` is { companion, footer }: omitted on the apps-domain path,
    // where both are on. The custom-domain path passes the domain's switches.
    function drawAll(t, shown) {
      var companion = !shown || shown.companion !== false;
      var footer = !shown || shown.footer !== false;
      if (companion) {
        var ui = draw(t);
        if (!ui) return;
        // The notice lives where the button does, and only there: a domain
        // whose companion an admin turned off shows neither.
        if (typeof _registerHomeroomNotice === "function") _registerHomeroomNotice(ui.showNeed);
        ui.page = footer ? drawFoot(t) : null;
        keepClear(ui);
        return renamer(ui.page);
      }
      if (!footer) return;
      var page = drawFoot(t);
      if (page) keepClear({ host: page.host, page: page });
      return page ? renamer(page) : undefined;
    }
    // What drawAll hands back: says the project's name again where it is
    // on screen (the footer; the menu reads it each time it opens).
    function renamer(page) {
      return function () {
        try { if (page) page.rename(); } catch (_) { /* it keeps its words */ }
      };
    }

    // Keeps the button off what the app pins to the top-right corner: a
    // header, its menu button. Reads where the button would sit, finds the
    // app's fixed or sticky element there, and moves the button (and its
    // panel) just below it. Repeated, so a bar pinned under a header is
    // cleared too. A tall element is the app's page or a backdrop, not a
    // bar, and is left alone; so is a stack that would carry the button past
    // the middle of the screen. Once somebody has dragged the button, where
    // they put it wins.
    var BAR_MAX = 220;
    var GAP = 8;
    function pinnedAt(x, y, host) {
      var found = document.elementsFromPoint(x, y);
      for (var i = 0; i < found.length; i += 1) {
        var node = found[i];
        if (node === host || node.id === "__un-guest") continue;
        for (; node && node !== document.body && node.nodeType === 1; node = node.parentElement) {
          var position = window.getComputedStyle(node).position;
          if (position !== "fixed" && position !== "sticky") continue;
          var box = node.getBoundingClientRect();
          if (box.height > 0 && box.height <= BAR_MAX) return box;
        }
      }
      return null;
    }
    // What the app pins anywhere under the tab. The tab is wider than it is
    // tall and reaches the screen's edge, where an app's own corner button
    // does not, so it is looked for across the whole tab: four places along
    // it, at its top, middle and bottom.
    function pinnedUnder(left, right, top, bottom, host) {
      var xs = [right - 1, right - 14, (left + right) / 2, left + 1];
      var ys = [top + 1, (top + bottom) / 2, bottom - 1];
      for (var i = 0; i < ys.length; i += 1) {
        for (var j = 0; j < xs.length; j += 1) {
          var bar = pinnedAt(xs[j], ys[i], host);
          if (bar) return bar;
        }
      }
      return null;
    }
    function clearOfBars(ui) {
      if (typeof document.elementsFromPoint !== "function"
        || typeof window.getComputedStyle !== "function") return;
      footClear(ui);
      if (!ui.dock) return;
      if (ui.moved && ui.moved()) return;
      var drop = parseFloat(ui.dock.style.getPropertyValue("--un-drop")) || 0;
      var box = ui.dock.getBoundingClientRect();
      if (!box.height) return;
      var home = box.top - drop;
      var next = 0;
      for (var pass = 0; pass < 4; pass += 1) {
        var top = home + next;
        var bottom = top + box.height;
        var bar = pinnedUnder(box.left, box.right, top, bottom, ui.host);
        if (!bar) break;
        var wanted = bar.bottom + GAP - home;
        if (wanted <= next || wanted > window.innerHeight / 2) break;
        next = wanted;
      }
      next = Math.round(next);
      if (next === Math.round(drop)) return;
      ui.dock.style.setProperty("--un-drop", next + "px");
      ui.panel.style.setProperty("--un-drop", next + "px");
    }
    // The footer's room for a bar the app pins along the bottom of the
    // screen: the bar's height, read in the middle of the bottom edge.
    function footClear(ui) {
      if (!ui.page || !ui.page.box.style) return;
      var h = window.innerHeight;
      var bar = pinnedAt((window.innerWidth || 0) / 2, h - 1, ui.host);
      var lift = bar && bar.bottom >= h - 1 ? Math.round(h - bar.top) : 0;
      if (lift > h / 2) lift = 0;
      ui.page.box.style.setProperty("--un-lift", lift + "px");
    }
    // An app draws its bar after its data, and changes it as people move
    // around: looked at a few times after the first paint, then whenever
    // the page is tapped or its size changes. Never on a running clock.
    function keepClear(ui) {
      if (!ui || typeof window.addEventListener !== "function") return;
      function look() {
        try { clearOfBars(ui); } catch (_) { /* it stays where it is */ }
        try { setGround(ui.page); } catch (_) { /* it keeps its colours */ }
        try { if (ui.page) ui.page.rename(); } catch (_) { /* it keeps its words */ }
      }
      function soon() { setTimeout(look, 350); }
      look();
      [300, 1000, 2500, 5000].forEach(function (ms) { setTimeout(look, ms); });
      window.addEventListener("resize", soon);
      window.addEventListener("popstate", soon);
      document.addEventListener("click", soon, true);
    }

    // On the apps domain the hostname says which project this is, not what
    // it is called, and the page's title names the page as often as the app.
    // So Homeroom is asked, once, after the button and footer are drawn:
    // GET <platform_origin>/api/public/apps/<slug>/about, anonymous and
    // CORS-open, answers { name, description } for a project anyone may
    // view and nulls for any other, which keeps what the page says. `redraw`
    // puts the answer on screen; with no answer nothing changes.
    function askAbout(t, redraw) {
      var asked;
      try {
        asked = window.fetch(t.aboutApi, { method: "GET", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
      } catch (_) { return; }
      Promise.resolve(asked).then(function (res) {
        if (!res || !res.ok) return null;
        return res.json();
      }).then(function (about) {
        if (!about || typeof about !== "object") return;
        var name = oneLine(about.name, 60);
        var description = oneLine(about.description, 200);
        if (!name && !description) return;
        if (name) t.name = name;
        if (description) t.description = description;
        if (typeof redraw === "function") redraw();
      }).catch(function () { /* the page's own words stay */ });
    }

    function start() {
      if (!pageEligible()) return;
      if (typeof window.fetch !== "function") return;
      var slug = candidateSlug();
      var request;
      try {
        request = window.fetch(CONFIG_SRC, { credentials: "omit", cache: "no-cache" });
      } catch (_) { return; }
      Promise.resolve(request).then(function (res) {
        if (!res || !res.ok) return null;
        return res.json();
      }).then(function (config) {
        var t = slug ? targetsFrom(config, slug) : null;
        if (t) {
          var redraw = drawAll(t);
          if (redraw) askAbout(t, redraw);
          return null;
        }
        // Not <slug>.<apps domain>: a custom domain, if the platform says so.
        var host = customCandidateHost(config);
        if (!host) return null;
        var platform = httpsUrl(config.platform_origin);
        var url = platform.protocol + "//" + platform.host + "/api/public/app-host?host=" + encodeURIComponent(host);
        return Promise.resolve(window.fetch(url, { credentials: "omit", cache: "no-cache" })).then(function (res) {
          if (!res || !res.ok) return null;
          return res.json();
        }).then(function (answer) {
          var ct = answer && typeof answer === "object" ? customTargetsFrom(config, answer) : null;
          if (ct) {
            drawAll(ct, {
              companion: answer.show_companion !== false,
              footer: answer.show_footer !== false,
            });
          }
          return null;
        });
      }).catch(function () { /* no config, no button */ });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start);
    } else {
      start();
    }
  })();
  /* __USERNODE_PLATFORM_LINK_END__ */
})();
