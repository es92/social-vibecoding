// The React shell's browser entry point.
//
// Emitted (unhashed, single chunk) as /shell/assets/shell.js and referenced
// from the LAST line of <head> in the image-generated public/index.html.
//
// ── Why the entry is a <head> module, and why hydration is flushSync'd ──
//
// The load order this file has to preserve, exactly as it was before the
// React chassis existed:
//
//   1. the head's blocking classic scripts  (theme.js, usernode-bridge.js,
//      the .in-native-webview inline script, the three vendored libs, the
//      native kit) — they must still run before anything paints;
//   2. the 47 classic <script src="/js/…"> tags at the end of <body>, in
//      order, each defining its global — app.js LAST, so App.init()
//      registers its DOMContentLoaded handler after every other module's;
//   3. DOMContentLoaded — every module's init() runs and starts writing
//      into the DOM (innerHTML, class toggling, appendChild).
//
// A `type="module"` script is deferred, so placing this at the end of <head>
// puts it after (2) and before (3): the legacy globals all exist and the
// document is fully parsed when hydration begins, and hydration is finished
// before the first init() touches anything. That is the same window the old
// shell had between "last script tag ran" and "DOMContentLoaded fired", i.e.
// no timing change at all.
//
// flushSync is what makes that guarantee hold. hydrateRoot on its own
// hydrates in a concurrent lane that can yield to the scheduler and resume
// in a LATER task — potentially after DOMContentLoaded, i.e. while
// App.init() and friends are rewriting the very subtrees React is still
// adopting. Every such collision is a hydration mismatch, every mismatch is
// a console.error, and a console.error on any route fails the platform's
// proposal checks (see the cascade probe in the head for the same
// reasoning). Wrapping the initial hydration in flushSync forces it to
// complete synchronously inside this task, so that interleaving cannot
// happen.
//
// The second guard is in Shell.tsx: the tree is static except for explicitly
// converted ISLANDS, and a region only becomes an island once its entire
// subtree is React-owned — so React still never reconciles over DOM another
// module writes into. Both guards are load-bearing. Read the header comment
// there before making any further part of the shell tree stateful.
//
// ── What runs here BEFORE hydration, and why ───────────────────────────
//
// Two things that /js/offline.js used to do at classic-script time, and that
// moved into this bundle when #1078 retired that module:
//
//   * service-worker registration — nothing on this load depends on it;
//   * the connectivity engine, which installs `window.Offline`.
//
// The second is ordered deliberately: it runs at module scope, before
// hydration, because App.init() calls `Offline.forceOffline()` for the
// `?shot=offline` deep links and home.js / auth-screens.js read
// `Offline.isOffline()` while painting their first frame. All of that happens
// on DOMContentLoaded — after this module executes — so the API is in place
// in time, exactly as it was when a <body> script defined it.

import { flushSync } from 'react-dom';
import { hydrateRoot } from 'react-dom/client';

// Publishes window.PlatformI18n and follows the session's language. First,
// so the adapter exists before any legacy module's init() can ask for it.
import './lib/i18n/runtime';
import { Shell } from './Shell';
// Publishes window.PlatformErrorText for the classic scripts (#7399), before
// any legacy module's init() can show a failure. It reads its words through
// PlatformI18n, so it follows the runtime.
import './lib/error-text';
// The layout widths, published as window.PlatformLayout for the classic scripts.
import './lib/layout';
import './lib/overlay-scrim-bridge';
import { bootStep } from './lib/boot-guard';
import { initOffline } from './lib/offline';
import { installActionOutbox } from './lib/action-outbox';
import { installWarmSaved } from './features/shell/warm-saved';
import { registerServiceWorker } from './lib/service-worker';
import { applyNavSnapshot, applyShellSnapshot } from './lib/shell-snapshot-apply';
import { installFirstPaintReserve } from './lib/first-paint-reserve';
import { installPageOutline } from './features/page-outline/store';
import { installBootRecovery } from './lib/boot-recovery';
import { installJoinRequired } from './lib/join-required';
import { installBotVerifyRequired } from './lib/bot-verify-required';
import { installAdultGate } from './features/auth/adult-gate';
import { installSessionRenewalRetry } from './lib/session-renewal-retry';
import { installApiCacheIdentity } from './lib/api-cache-identity';
import { installReadTimeout } from './lib/read-timeout';
import { installMetaAdPixel } from './lib/meta-ad-pixel';
// #6233: publishes window.UsernodeReact.tabBuild at module scope. app.js's
// /api/version poll writes the build this tab loaded and its merge boundary
// here, and screens read it to say "Live · reload to get it".
import './lib/tab-build';
// Publishes window.UsernodeReact.mentions at module scope: the one grammar of
// an @mention, which public/js/group-chat.js draws a project's chat by.
import './lib/mentions';
// Publishes window.UsernodeReact.devBoard at module scope. Imported for the
// side effect, and imported HERE (rather than reached from a Shell island)
// because the Dev surfaces are runtime-injected into an empty #app-content and
// so have no island to hang off — see that file's header and
// ./lib/legacy-portals.tsx. app-view.js can reach the API from the moment
// DOMContentLoaded fires, which is the earliest App.switchTab() can run.
import './features/dev-board/mount';

// The group chat transcript's mount (#1191). Same shape and same reason as the
// Dev board's above: public/js/group-chat.js is a classic script that cannot
// import from this bundle, and #gc-messages is created at runtime by
// AppView.renderGroupChatTab — so the API has to exist before anything can reach
// the chat tab, which means at module-evaluation time rather than from an
// island's effect.
import './features/group-chat/mount';
// #1085 chunk H: publishes window.UsernodeReact.staging and .visualCompare at
// module scope, for the same reason — app-view.js is a classic script that
// cannot import from this bundle, and it opens the staging overlay from a user
// gesture that reads the resulting DOM on its next statement. Imported here so
// the bridge exists before hydration rather than at first render of the island.
import './features/staging/mount';
// #1085 chunk H, step 2: publishes window.UsernodeReact.appFrame. This one is
// the most timing-sensitive of the three — AppView.beginLaunch runs inside
// PlatformUI.transition's reveal callback (so the frame exists before the zoom's
// first frame paints) and reads back the frame element on its next line to
// assign `src`. A bridge that only appeared at first render of the island would
// miss that window and the eager launch would silently fall back.
import './features/app-frame/mount';
// Streamlined Concept groundwork: publishes window.UsernodeReact.headerTitle.
// App.setHeaderTitle() forwards every title set through this bridge, so it
// must exist before DOMContentLoaded (the earliest App.init() can navigate) —
// module scope here, not first render of the header island.
import './features/header/mount';
// Publishes window.UsernodeReact.verifyIdentity: the sheet a public vote the
// verified-identity rule refused opens (public/js/app-view.js castVote).
import './features/auth/verify-identity';
// Publishes window.UsernodeReact.illustrationEditor: the picture editor a
// waiting card-picture vote's ⋯ menu opens (#6601).
import './features/apps/illustration-editor-bridge';
// The platform tab bar's bridge: publishes window.UsernodeReact.nav. Same
// window as the header's — App._syncPlatformTabs() runs inside
// PlatformUI.transition's reveal callback on every screen swap, the earliest
// of which is App.init()'s first restoreFromHash on DOMContentLoaded.
import './features/nav/mount';
// The side panel beside a running app (desktop): publishes
// window.UsernodeReact.sidePanel, which App._syncPlatformTabs reports to from
// inside the same transition callbacks as the bar's bridge above, and which
// App.openAppTab consults on App.init's first navigation. In the panel's OWN
// document (`?panel=1`) it installs that document's runtime instead —
// window.UsernodeReact.sidePanelEmbed, which App.restoreFromHash asks before
// it routes — so it has to be in place before DOMContentLoaded too.
import './features/side-panel/mount';

// The wallpaper's star follows the visible screen's scroll offset (the
// washes stay put). A side effect on a custom property, not an island:
// every wallpaper root is a scroller the legacy router and the React
// screens share, so it hangs off the document and the visibility store.
import './lib/browser-scroll';
import './lib/wallpaper-scroll';
// …and where the on-screen keyboard has panned the screen to, so a centred
// dialog stays inside what is visible above the keys (#2765).
import './lib/visual-viewport';
// …and whether the screen has a column of system chrome down one side
// (iPhone Duo): the tab bar and the back button move into it (app.css).
import './lib/side-strip';
// …and, folded, a tap at the very top of that cover is finished by the page:
// iOS turns no touch in its top band into a tap there.
import './lib/top-band-taps';
// …and whether the keyboard is open on a phone at all, including in the
// Homeroom app, whose web view is resized for it so the kit never sees it
// covered: the tab bar and the Resume strip step aside (app.css).
import './lib/keyboard-open';
// …and a conversation keeps its newest line while those keys come up: the
// group chat, a classic script, reaches the hold as a global (Messages
// imports it).
import './lib/keyboard-hold';
import './lib/use-auto-grow';
// …and Enter sends in their message boxes by the one rule every box keeps.
import './lib/enter-sends';
// …and a sheet, dialog or menu opened over a dark app takes the app's tone
// rather than the viewer's light mode (#2803).
import './lib/surface-tone';
// …and the same wallpaper is copied under a screen's view transition, so the
// pinned, translucent header and rail keep their ground mid-fade (#2758).
import './lib/transition-ground';
// Publishes window.ResetTime: allowance resets worded in the viewer's own
// clock, for the classic scripts that cannot import it (#3230).
import './lib/reset-time';
// Publishes window.ReleaseEta: when a merged change of the platform's own
// app goes live, in the one sentence every surface says it in, for the board
// and the change page's classic script (public/js/app-view.js).
import './lib/release-eta';
// Publishes window.RepoLink: whether a repository, change, request or commit
// link is GitHub's, a Homeroom page or the git host's code, for the classic
// scripts that label those links (public/js/app-view.js, group-chat.js).
import './lib/repo-link.js';
// #4177: the one place that re-reads what is on screen after a gap
// (window.UsernodeReact.liveReads). Before DOMContentLoaded, because the
// group chat registers with it the first time a channel connects.
import './lib/live-reads';
// #4065: the drop-zone tracker for the classic chat scripts
// (window.UsernodeReact.fileDrag), and the floor under every drop zone: a
// file dropped where nothing takes it no longer opens in place of the app.
import './features/attachments/file-drag';
import './lib/file-drop-guard';
// #4289: the C key comments on the page (a pin where the pointer is).
// Listeners on the document (the shell's own keys and pointer, and the
// bridge's message from inside an app); the comment itself
// (features/comment-pin/) loads on the first C.
import './features/improve/suggest-shortcut';
// The Markdown renderer and the model list every screen shares. Side-effect
// modules: they publish window.PlatformMarkdown and window.PlatformModels,
// which classic scripts read at call time.
import './lib/platform-markdown.js';
import './lib/platform-models.js';
// #6354: publishes window.UsernodeReact.designCapture, the serializer
// Homeroom's own capture job runs in the page to copy one of its pages for a
// design. Imported for the side effect, at module scope, so the bridge is in
// place before the job's short wait ends.
import './features/design/capture';

// #2563: the first-run "Choose your username" gate. Imported at the BROWSER
// entry rather than from a Shell island for two reasons — it renders nothing
// into the prerendered document (it lifts a kit modal, like the terms gate
// it is sequenced with), and it must be listening for `sv:authed` on every
// route, not only on one screen's first reveal. Its listener is guarded, so
// an anonymous document costs it nothing.
import './features/auth/username-first-run.js';
// Communities, stage 5: "What communities do you want to join?", the step
// after the username and the terms, imported here for the same two reasons.
import './features/auth/communities-first-run.js';
// Templates: what a demo said was picked, and Use as template after a sign-in.
import './features/templates/mount';

// ── Every step below is wrapped, and hydration is the one that matters ──
//
// A throw anywhere in this file used to abort the entry module, and an entry
// module that aborts before `hydrateRoot` leaves React never having adopted
// the document: every island stays the empty markup the prerender shipped,
// and the screen the boot reveals is blank. That is exactly how the iOS
// native app's blank screen worked (#1670) — one TypeError inside a precache
// nicety took the whole application down.
//
// ./lib/boot-guard.ts records the failure and lets the boot continue, so a
// step that fails costs its own feature and nothing else. Read its header for
// why it records rather than console.error-ing.
//
// Request 7872: a visit from one of Homeroom's own Meta ads sends its
// landing view, and its join if an account is then made
// (./lib/meta-ad-pixel.ts, which says exactly what goes and for whom).
// First, so it reads the address the ad opened before the router rewrites
// it, and so the `sv:session` listener is in place before App.init() can
// dispatch one.
bootStep('installMetaAdPixel', () => installMetaAdPixel());
bootStep('registerServiceWorker', registerServiceWorker);
bootStep('initOffline', initOffline);
// Innermost fetch owner: retries must obtain a new identity/cache context.
bootStep('installApiCacheIdentity', () => installApiCacheIdentity());
// Before hydration, so no island's first write can slip past it: a write
// refused with `join_required` becomes a Join prompt and a retry
// (./lib/join-required.ts), for every caller in both bundles.
bootStep('installJoinRequired', () => installJoinRequired());
// #6632: and a press Homeroom bot refused for an unverified account is
// offered the verify sheet, then sent again (./lib/bot-verify-required.ts).
bootStep('installBotVerifyRequired', () => installBotVerifyRequired());
// Same seam for the 18+ check (#5095): a wallet, staking, node or passport
// write refused `adult_attestation_required` asks "Are you 18 or older?"
// and is sent again on a yes (./features/auth/adult-gate.tsx).
bootStep('installAdultGate', () => installAdultGate());
// Before app.js's init (DOMContentLoaded) sends the boot's first reads: in the
// mobile app a request refused 401 while the native bridge renewed the web
// session is sent again once it lands (./lib/session-renewal-retry.ts, #5049).
bootStep('installSessionRenewalRetry', () => installSessionRenewalRetry());
// Outermost: a page read that has no answer in 15s is given up as a network
// failure and nudges the connectivity probe (./lib/read-timeout.ts). Last, so
// its limit covers everything the wrappers above make a read wait on (the
// identity confirmation, a native renewal and its one retry), and its signal
// reaches the request that goes out.
bootStep('installReadTimeout', () => installReadTimeout());
// Votes and reactions with no answer wait on the device for the connection
// (./lib/action-outbox.ts), and go once the shell says it is back.
bootStep('installActionOutbox', () => installActionOutbox());

// On a good connection in the phone app, read the first screens ahead so
// they are on the phone when the signal goes (./features/shell/warm-saved.ts).
bootStep('installWarmSaved', () => installWarmSaved());

// document.body is the hydration container, not a wrapper <div>, because the
// body element itself is the flex column the layout depends on
// (`class="… flex flex-col" style="height:100dvh"` with `flex-1` <main>
// children). Interposing a wrapper would break every screen's height.
// Wrapped like the rest, though a throw HERE is the one failure this file
// cannot paper over — there is no shell without it. It is guarded anyway so
// the reason lands in the boot record for the head's watchdog to print,
// rather than being an uncaught error nobody on a phone can read.
bootStep('hydrate', () => {
  flushSync(() => {
    hydrateRoot(document.body, <Shell />);
  });
});
bootStep('page outline', () => { installPageOutline(); });

// ── The bar catches up here, and not one line earlier ──────────────────
//
// The document that just hydrated is almost always the CACHED prerender
// (public/sw.js races every navigation against it on a 200ms deadline), and
// the prerender is state-free: every island rendered from its store's INITIAL
// in Node. So the chip says "dApps" and the Improve button is missing, and
// both stay that way until App.init() has run, /api/auth/me has answered and
// the route has resolved — a network round trip after a paint that came from
// cache in milliseconds.
//
// Applying the last-known values AFTER hydrateRoot returns is what closes
// that without breaking the thing the prerender exists for. Before hydration
// — as a store INITIAL, or from an inline <head> script — the first client
// render would disagree with the prerendered markup, and that mismatch is a
// console.error, and a console error on any route fails proposal checks. Here,
// hydration has already matched byte for byte and this is an ordinary update
// in the same task.
//
// Everything real still overwrites it moments later; this only decides what is
// on screen in between. See ./lib/shell-snapshot.ts for the storage contract
// and why it is display-only.
bootStep('applyShellSnapshot', applyShellSnapshot);
// …and the tab bar's: the viewer's name from the session snapshot, and the
// list of their communities the desktop sidebar draws its rows from. Same
// reasoning, same moment. flushSync commits it before this task ends, so the
// first frame after hydration already has both. (A frame painted BEFORE
// hydration still shows the prerender; in the app the launch cover hides
// those, and lifts on what is drawn here: public/js/native-chrome.js,
// `shellPainted`.)
bootStep('applyNavSnapshot', () => {
  flushSync(applyNavSnapshot);
});
// What this device draws Home's areas and the sidebar's community rows at,
// kept for the next cold load, whose head script holds their skeletons at
// those heights (./lib/first-paint-reserve.ts).
bootStep('installFirstPaintReserve', installFirstPaintReserve);
// #6564: a shell that opened blank asks the server for one copy the service
// worker cannot answer from its cache. Installed after hydration, so a throw
// in hydration cannot stop the recovery from being armed (each step swallows
// its own throw). See ./lib/boot-recovery.ts for the two loop guards.
bootStep('installBootRecovery', () => installBootRecovery());
