# Coding-agent project guidance

## Scope of this guidance

These instructions govern only files inside the
`Usernode-Labs/social-vibecoding` Git worktree. Every path below is relative
to this repository's root; a same-named path in a separate repository does
not inherit the rule. When a task opens or clones another repository, use
that repository's own agent instructions for its files instead of applying
this file to them.

Some coding agents retain the repository-instruction chain from where a task
started. If a task started in this repository and the work moves to an
unrelated repository, do not carry these instructions across that boundary.
Make sure the agent has loaded the other repository's own guidance; if it
cannot refresh repository context in place, start a fresh task rooted there
before editing it.

## Check that this checkout is current before you read or write code

- **The code in front of you may not be the code that runs.** Sessions are
  often started on a user's fork, and a fork's `main` can sit hundreds of
  merged pull requests behind `Usernode-Labs/social-vibecoding` main.
  `git fetch origin` cannot tell you: it compares the fork with itself. This
  applies before you *read* code to answer a question about how the platform
  behaves now, not only before an edit. An answer read from a stale checkout
  describes a version that may no longer exist.
- **Check against the canonical repository, not against `origin`:**

  ```sh
  git fetch https://github.com/Usernode-Labs/social-vibecoding main
  git merge-base --is-ancestor FETCH_HEAD HEAD && echo current || echo behind
  ```

  `behind` means HEAD does not contain the canonical main. To answer a
  question, read the canonical code instead: `git show FETCH_HEAD:<path>` or
  `git grep <pattern> FETCH_HEAD`. To change code, follow the next section:
  the base commit comes from the work order or `proposal_start`, never from
  merging `FETCH_HEAD` yourself. With the Homeroom connector,
  `get_checkout_status` answers the same question.
- **A session-start check runs this for you.**
  `.agents/hooks/upstream-drift.js` runs when a Claude Code session starts
  (`.claude/settings.json`), on the first prompt of a Codex session once its
  project config has been generated, and in OpenCode through
  `.opencode/plugins/`. When HEAD is behind, it puts a notice in your
  context; act on it. The notice covers instructions too: a behind
  checkout's own `AGENTS.md` and `.agents/skills/` are as old as its code,
  so read main's copy of a skill (`git show FETCH_HEAD:.agents/skills/<name>/SKILL.md`)
  before following it, and with the Homeroom web connector connected use
  `prepare_work` and `submit_work`, never the CLI or its login. It also has
  you tell the user, once, that syncing their fork (next bullet) fixes this
  for later sessions; never sync or pull for them unless they ask. It is advisory: offline, or in a Homeroom hosted worker
  (which sets `SOCIAL_VIBECODING_DRIFT_CHECK=off` because the harness fixes
  its base), it stays silent. Silence is therefore not proof the checkout is current: when
  the answer depends on current behavior and you have not seen a verdict,
  run the two commands above.
- **A fork gets the check only once it contains it.** A fork cut before the
  check existed has neither the hook nor this section. Syncing that fork's
  `main` with the canonical one once fixes it for every later session.

## Know your base commit and create its work branch before you write code

- **This checkout can be a fork whose `main` is far behind the platform
  repository, and nothing in it says so** (the section above shows how to
  check). A session dispatched onto a ready-made branch inherits whatever
  commit that branch was cut from. Once
  that was ~190 merged pull requests behind the commit the request itself
  described: the files it named had moved, `src/services/mcp-charter.js` did
  not exist yet, and the drift surfaced only because the request happened to
  quote a SHA. **Do not assume the branch you were handed is based
  correctly**, and do not reach for the fork's default branch as the base —
  that is the thing most likely to be stale.
- **Choose the proposal workflow before resolving the base.** For a native
  locally authored proposal, follow `usernode-proposal`: resolve the app and
  exact base through the authenticated Homeroom API, then use `proposal_start`
  and the platform-managed commit upload. This path needs no personal GitHub
  link and no `prepare_work`. That tool prepares an external fork contribution
  and requires GitHub identity for that different workflow; do not call it
  merely to discover a native proposal's base. When only the hosted Homeroom
  connector is connected, that connector path is the one to take: do not set
  up the CLI to reach `proposal_start` (see `usernode-api`, which keeps the
  connector first for every Homeroom call).
- **Establish the base commit before the first edit.** Use an already supplied
  work order or guided hand-off's `Base commit:` when present. For a new native
  proposal, use the exact canonical revision resolved through Homeroom as
  described in `usernode-proposal`; a verified API result is sufficient and
  does not require another user confirmation. Ask only when no trustworthy
  exact revision can be resolved or the user has requested an ambiguous base.
  Inspect the current checkout with
  `git status --short --branch`, `git rev-parse HEAD`, and
  `git rev-parse --abbrev-ref HEAD`; compare all forty characters of `HEAD`.
  This is the check step 2 of the `usernode-proposal` skill already makes,
  hoisted here on purpose: a skill body loads only when a task selects that
  skill, so a session that arrives on a branch somebody else cut never reads
  it.
- **Never implement or commit proposal work directly on `main`, `master`, or
  another default branch.** Unless the harness already supplied a dedicated
  non-default branch at the exact base, create and check out a uniquely named
  proposal branch at that SHA before editing:

  ```sh
  git switch -c <proposal-branch> <40-character-base-sha>
  git rev-parse HEAD
  git rev-parse --abbrev-ref HEAD
  ```

  Work and commit only on that branch. If the base object is missing locally,
  fetch that exact SHA and repeat the switch; never substitute a branch tip.
- **A mismatched `HEAD` is a reason to branch from the known base, not to merge
  or rebase the default branch.** Creating the proposal branch from the exact
  SHA leaves commits on the previous branch untouched. If switching in place
  would overwrite tracked changes, preserve them by using an isolated
  worktree or stop and ask before moving them. Which commit a proposal is
  diffed against decides what the group is voting on; a wrong base is caught
  only at submission, after the expensive work is already done.

## Shared task workflows

This repository keeps conditional procedures as portable Agent Skills instead
of loading them for every task. The canonical copies live in
`.agents/skills/`; `.claude/skills/` links to that directory for Claude
Code discovery. OpenCode discovers `.agents/skills/` directly, so it does not
need a duplicate skill tree; its project plugin entry points under
`.opencode/plugins/` link back to the canonical adapters in `.agents/hooks/`.
Use the matching skill whenever its description fits:

- `usernode-api` — inspect or change Homeroom app/platform state.
- `usernode-proposal` — run a locally authored native proposal through
  staging, checks, and optional promotion from an agent on the user's own
  machine. This skill does not apply inside a Homeroom hosted worker:
  that worker commits on its assigned branch, declares its visible changes
  with its supplied tool, and leaves push, PR, and staging to the harness.
- `react-shell-migration` — convert a legacy-owned shell region to React.
- `mobile-push-testing` — verify push delivery through a real phone.

`CLAUDE.md` imports this file for the always-on repository rules below.
Claude Code, Codex, and OpenCode load the full workflow bodies only when a task
selects a skill.

## Run the suites that pin what you changed; leave the whole suite to Homeroom

- **The platform runs everything on every submission.** `npm run lint:sql`,
  the full unit suite (`npm test`) and every declared `dapp.json` check run
  against the submitted commit in a clean container, and they gate the merge.
  A local run of all 19,000+ tests duplicates that, minutes at a time, and
  one hung test once held such a run open for an hour with no failure in it.
  The local run's job is narrower: to know, before you submit, whether the
  files you touched still satisfy the suites that read them.
- **`npm run test:changed -- --base <40-character-base-sha>` runs exactly
  those.** It diffs the working tree against the base commit (committed,
  staged, unstaged and untracked alike), maps each changed file to the suites
  that name it — tests here read their sources by path — plus the suites of
  the files that import a changed module under `frontend/` or `src/`, and
  runs them with the `test` script's own preload, flags and timeout.
  `--list` prints the mapping and the command without running; `--files a,b`
  names the changed files yourself. A changed file no suite names is printed
  as such: for a screen, that is the test that does not exist yet; for shared
  code, it is the cue below. It also runs, on every change, the few fast
  whole-tree guards that name no file (icons, inks, em dashes, the admin
  console's registry, …). A guard opts in with a
  `// test:changed: always (…)` line; mark a new one only if it is fast.
  A suite that reaches a file only through a chain of modules declares it
  with a `// test:changed: when <path> (…)` line, and a change to that file
  or anything under that directory selects it: the design-guidance suite
  declares `src/prompts/design-guidance.md`, because it reads that guidance
  through `services/prompts.js`.
  A new `tests/*.test.js` needs its entry in `tests/baselines/test-durations.json`
  (`npm run test:durations -- --add <file>`); test:changed reports one that is
  missing and the unit suite fails on it.
- **Run `npm test` only when shared code moved and the mapping cannot see
  who depends on it** — a `public/js/**` module other modules reach through
  a global (the mapping runs the suites that name the module, not those of
  its callers), `app.css`, a primitive many screens draw with. After a check
  fails on the platform, re-run the failing suites and the ones for your fix,
  not everything.
- **A hang is a failure, not a wait.** `npm test` runs with
  `--test-timeout=180000`, which bounds every test and every file as a whole
  (the slowest file takes about twelve seconds); a test that never settles
  fails after three minutes instead of holding the summary open.

## Schema changes need a tracked migration

`src/db/migrations/` is the SQL source of truth. Add a SQL file named for
what it does (no number: the manifest's order is the history's), then run
`node scripts/record-schema-migration.js <name>` to append its checksums.
When `manifest.json` conflicts with main's, never merge it by hand: run
`node scripts/record-schema-migration.js --onto origin/main` after the merge
or rebase. Never edit, reorder or delete applied files or the immutable
baseline. Reference inserts live once in `src/db/reference-data.js`.
`src/db/schema.sql` is generated and ignored: never edit or commit it.
`npm run build:schema` regenerates it; npm test/start/dev and image builds do
this automatically. See `docs/database/schema-migrations.md` for adoption,
transaction boundaries, preview compatibility and PostgreSQL checks.

## Declare visible changes for before/after shots

Every proposal that changes something people can see gets before/after shots.
A hosted worker declares its changes with its supplied tool. An
external agent sends the same version-1 object as `visibleChanges` on
`submit_work`. Homeroom's shots agent then follows each declared change on
the exact before and after builds and saves what it sees: a still for each
screen size and side, plus a short clip of each side for
`animation: "motion"`. People look at the shots to judge the change. There
is no replay plan to write and nothing to verify locally.
`docs/proposal-visuals/before-after-shots.md` describes the whole flow.

- Declare one to three changes, each as a person would say it, with the real
  `startPath` and `steps` that reach it and the persona and screen sizes
  it needs. Declare only a state you actually reached in the running app.
  Changes that show on the same screen are one declared change: name
  everything that differs there in its claim, and one screen of shots shows
  it, outlined where it differs.
- Add `intent.hints` when you learned something the shots agent would
  otherwise have to rediscover. `setup` names data to create through the UI
  first, `expectText` gives short text that shows the state was reached, and
  `focusTarget` locates the element to point at. Hints guide; they are never
  executed.
- If a fresh staging copy lacks the state a change shows, seed it in the same
  proposal (`src/db/migrate.js`, idempotent, obviously fake): it reaches both
  copies when main's schema can hold it. A seed that needs a table or column
  main lacks reaches the after copy only. Seed rows for the shots' fixture
  accounts (`usernode-capture` is the member) and fake people, never a signal
  the code reads to decide something, and a bot's reply as the stored message,
  never asked for. A change to a state that already existed can be seeded in
  its own proposal too.
- `impact: none` applies only when no user-visible state changes. Changed
  text, counts, loading, error, and status states need a `ui` change even if
  the code reuses existing markup and styles. If a required state can be
  neither reached nor seeded, report that blocker instead of declaring `none`.
- For an error state caused by a failed API request, declare
  `intent.controlledFailurePath` as one exact same-origin `GET /api/...`
  path, and make the first `intent.steps` entry exactly
  `Controlled test: deliberately block the declared API GET on both revisions.`
  The shots agent blocks that request on both builds, and people see the
  controlled-test label. Do not use this for a normal success state.
- A change the shots agent cannot reach is shown as skipped with its
  reason, and the other changes still publish. A change it could only show
  in part is published with its note ("Not in these shots: ..."). Either way,
  better steps or hints, then "Take the shots again", is the fix. Declare
  steps that reach the claimed state as written: a search with one match
  that opens the result directly, for example, never shows the result list.

## Communities own projects — name them the way the screen does

- **Internally the container is a `community`; on screen it is named by its
  audience.** Every app belongs to exactly one community (`apps.community_id`,
  the "Communities" block at the end of `src/db/schema.sql`,
  `src/services/communities.js`), and a community is what people join.
  People see it by its audience — **Just you** (`solo`), **Private
  community** (`invited`) or **Public community** (`open`) — and what it
  owns are **projects**. Use "project" in user-facing copy where the app is
  the thing being built; keep "app" where it is the thing being used (the
  App tab, Pinned apps).
- **The phone's bar is Home · Communities · AI · Messages · You, and the
  desktop sidebar draws the same order, then Recents and You** (one order on
  every layout since the phone review of 23 Nov 2026; #6019;
  One Home, #6361; the Communities tab came back on 18 Nov 2026). AI is the Homeroom bot's chat, which is not a row of Messages
  and is never drawn on the Messages screen: its page
  (`frontend/src/features/ai/`) is the lists, and from 1 Dec 2026 (one
  task list) the **Homeroom bot tab is the new Workshop's list** for
  everyone, scoped to all your threads (`lists.tsx` `AiCards`): one head
  card, pinned from 768px on a strip of the page's ground and scrolling away
  on a phone (the project picker, then **New chat** at the end of its line;
  the search, which finds messages too and takes ⌘K, and **Filters**: a kind
  and who it is assigned to, `filters-menu.tsx`, narrowing every card; no
  counts), then the Workshop's four cards, what is open kept under the tab's
  own key (`open-cards.ts` `botTabCards`). The cards keep the bands' sheet
  names (`open`, `others`, `busy`, `live`), which checks select on.
  **Both lists are drawn by one component with one set of rules**
  (`features/dev-board/list/task-cards.tsx` `TaskCards`,
  `task-model.ts`): which card a row is in, its card's facts, its tag and the
  cards' order are decided there, off the facts each row carries
  (`Line.task`: `ai/model.ts` `threadTask` for a thread, `list/model.ts`
  `entryTask` for a Workshop row). Change a rule there, never in an adapter.
  Needs you is what asks you (a vote you can still cast, a plan, a reply, a
  fix) and what is yours (filed or claimed) that nobody started or that
  stalled with the move yours ("Take a look"), new since your visit first,
  then newest, held still under the pointer. Waiting on someone is what
  waits on another person ("N waiting on @jo", "N not started", "N not
  moving"). In progress is being made, waiting for approval (a vote you cast
  or that is not yours to cast, "Up for a vote · 2/3") and almost live
  ("Merging in a few minutes" while main is re-run), a row that moved since
  your visit on top. Done with nothing live this week says "None this week ·
  N before". On the tab Done is the Workshop's Done (1 Dec 2026,
  `dev-board/list/done-weeks.tsx` `DoneWeeks`): this week's rows, one Show
  more, then a row a week before it (`GET /api/ai/history/weeks`, filed by
  Monday UTC), each opening that week's page across every project
  (`#homeroom-bot/week/<Monday>`, `features/ai/week-page.tsx` on
  `week-pages.tsx` `WeekTop`), and All earlier weeks the list of them
  (`#homeroom-bot/weeks`). A search, a filter or `#homeroom-bot/history`
  keeps History's run.
  Then from 768px a column beside them
  holding one private thread or a new chat, alone under its own head; on a
  phone the two are one drawer, Messages' own strip (`phone-drawer.tsx`):
  the list the whole screen, under the tab's plain header, and a thread or a
  new chat slid in from its right, never an empty level.
  **Every conversation with the bot is a thread (14 Nov 2026): there is no
  Main Chat**, the one mixed stream the chat used to open on, and nothing is
  sent outside a thread. The chat is mounted threads only
  (`EmbeddedConversation threadsOnly`, `store.ts` `loadThreadsOnly`): the
  conversation's own stream is never read, drawn or marked read; a thread
  marks itself read when it is drawn, its row carries its own new mark, and
  the tab's badge is the conversation's `unreadCount`, which the server
  counts across threads. Every way into the chat (an address, a bell row, a
  door that asks Homeroom bot) lands there through `features/ai/door.ts`,
  and opens the thread it is about (`lib/thread-about.ts` for a change), a
  project's first-version thread, or a new chat set to its project, with
  the item it carried attached in the new chat's box
  (`messages/new-chat-carry.ts`); `#messages/<the bot's chat>` is swapped
  for `/thread/<id>`, or for the old `#homeroom-bot/main`. That address and
  `#homeroom-bot/main/m/<id>` still land: `features/ai/where.ts` asks
  `GET /api/ai/where` which thread, and rewrites the address in place to
  the person's "Earlier chat" (their old Main Chat messages, one private
  thread), the thread a message is in, or a new chat. A request, a change
  or a decision opens in the column through the side panel, or on its own
  page, never in the drawer. What the column shows is one state
  (`features/ai/column.ts`: a private thread, a new chat, or a page), which
  the lit row and the address (`#homeroom-bot/request/<slug>/<n>` and the
  like) read; every row opens its own place, a ▷ plan row its request's
  page. A request's news is on the request's page, its thread, where
  Homeroom bot's plan is drawn for everyone and any member may press Build
  it, paid from their own week. A thread of the chat is only a private one,
  which the page lists, which says "Only you can see this thread", and
  which can be done (Mark done, or asking the bot) and reopened: one from
  New chat, one the bot opened (a hello, a project's first version, an
  answer), one about a request or a change, or a captured screen's.
  Earlier chat and a project's first version are named by what they are
  (`private-threads.js` `kindTitle`: "Earlier chat", "Plant Pal, first
  version"), on the row, in History and in the open thread's head
  (`private-thread-bar.tsx` `serverThreadName`), never by their first
  words. A first version's plan and activity cards are replies of its
  thread, which reads them as the stream they were (`planLayout`).
  A new chat has no address of its own (it is the bare tab's), and a link
  runs the router twice, on popstate and then hashchange: `door.ts`
  `askBotClose` drops the second pass of a link to `#homeroom-bot/new…`
  (`isNewChatEcho`), which would otherwise close what the first opened.
  New chat opens "What do you want to do?" (`messages/new-thread.tsx`) with
  its project already set: the one chip picked on the page, else the
  project page the person last left (`workshop/community-scope.ts`), else
  Any project; nothing is saved until the first message, which makes the
  thread. It also has an address, `#homeroom-bot/new`, which may name the
  project and who works on the thread (`?project=<slug>&with=claude-code` or
  `chatgpt`; `features/ai/door.ts` `botNewAddress`). Who works on it is a
  second chip beside the project's (`features/messages/thread-builder.tsx`):
  Homeroom bot, or the person's own Claude Code or ChatGPT, for which nothing
  is sent or made here. The send opens that product with the person's own
  words in the link, after the connector steps when it has no connection. A
  project's Workshop has the same door: the second row of its Your work
  card, "New chat about <project>" (`dev-board/workshop/your-work.tsx`), and
  for somebody who has made nothing there yet the three builders in Your
  work's place (`dev-board/workshop/first-change.tsx`).
  **Home is the page of apps and of the communities to join (One Home,
  #6361).** Its sections are **Pinned apps** (`app_favorites`: a tile opens
  the app; hidden until the first pin), Challenges as a sideways row, then
  **Communities to join** (the public directory: **Featured**, what an
  admin featured, as its first sideways row, then the rest, more as you
  scroll, `features/home/communities-to-join.tsx`). Home lists none of the
  communities you are in; its search still finds them
  (`#home-communities-section`, `HomeCommunityMatches` in
  `features/home/pinned-communities.tsx`, hidden until something is typed).
  **Your communities are the Communities tab's page** (`#communities`,
  `#communities-screen`, `features/communities/index.tsx`,
  `App.navigateToCommunities`; the tab's key is still `workshop`): **Pinned**
  (`home_community_pins`, `services/home-pins.js`, `/api/me/home-pins`: a
  tile opens the hub), then **Joined** (the ones you are in and have not
  pinned; Edit lets each be pinned), New community, which starts a project,
  and Communities to join. The two pins are separate acts
  and neither joins: you may pin what you have not joined. Joining pins the
  community (`communities.join`); leaving unpins it and keeps the app's
  pin. Signed out, the landing is the guest's Home, its pins kept on the
  device (`features/guest/device-pins.ts`) and moved to the account at
  sign-in (`POST /api/me/home-pins/import`). Who hears about a project's
  votes and merges is `app_stakes` (members who pinned its app or its
  community), not every favorite. Discover's screen is gone: its addresses
  are rewritten in place by the router, `#apps` to Home and `#apps/<slug>`
  to that project's hub; `#workshop` is rewritten to `#communities`, and
  `#communities?ws=needs` to `#needs`. A Home
  card's "Go to community" opens the hub (`Home.openHub`), and "All
  communities" anywhere (the switcher, the lit tab's last step) is the
  Communities page (`goToCommunity(null)`, `openCommunitiesPage` in
  `features/workshop/community-scope.ts`). The tab is a plain door to that
  page on both bars, lit there and on a community's own page. The markup
  keeps the old sidebar order (Home, AI, Messages, Communities) for the
  declared checks; app.css draws every layout in the one order with `order`,
  and `tab-bar.tsx` hands screen readers and the Tab key that order.
  **Needs you** (`#needs`, `features/workshop/index.tsx`, the
  `#workshop-screen` root) is a page under Home, its header's arrow up to
  it: every decision owed across your projects
  (`GET /api/workshop/needs-feed`), drawn by the review flow. The vote
  digest opens it.
  Under 768px the header's name and ⌄ open **Your communities**
  (`features/workshop/community-switcher.tsx`, scope in
  `community-scope.ts`). From 768px the rail is a 212px sidebar of rows
  (`features/nav/sidebar-rows.ts`) under one **Recents** heading: the
  communities pinned to its top (`rail-pinned.tsx`), then your five most
  recent, each kept where it first arrived (`rail-communities.tsx`); each
  row's pin, before its count, keeps it at the top, and the header's name
  is only a name. **A sidebar pin is the account's**
  (`community_pins`, `services/community-pins.js`,
  `/api/me/community-pins`), apart from Home's: a member's only, ten at
  most, gone when they leave, made from a community's row (its pin, or
  right-click), the hub's ⋯ or a Pinned apps tile dropped on the sidebar
  (`features/nav/pin-actions.ts`), and never one of the five. A project's page wears its community's colour
  (`lib/community-color.ts`: dapp.json's `icon.color`, else read off the
  icon) and is navigated by one list of **places**
  (`features/dev-board/workshop/project-places.tsx`): **Hub** (who it is
  for and who was active this week, the actions, hearts and plays
  (`features/popularity/`: how many times the app was played, one per
  person per day, and how many accounts gave it a heart, with the heart to
  give one), For you: votes owed, your work and the chat's last line, then
  Recently live; no charts),
  **Needs you** and **Workshop**, a line, then **Channels** (**#general**)
  under its heading; a topic's channel is reached from the Hub's Topics card
  and its own address. Place keys are
  `status`, `needs`, `workshop`, `discussion` (#general) and `c:<handle>`
  (`places.ts`); a channel has its own address, `#app/<slug>/dev/c/<handle>`.
  Above Hub, the list's first row is **App**, the project's own app
  (Homeroom's community has none: the platform is its app). On a phone the
  Hub's rows are the way to the places (For you's Needs you, Workshop and
  #general, then a Topics card, `hub-cards.tsx`): no drawer lists them beside
  the page since 3 Nov 2026. The header's left button goes back to Home from
  the Hub, and up to the Hub from any other place
  (`features/nav-drawer/header-drawer.tsx`); where that header is off, a
  tray behind the place bar names where you are (`place-bar.tsx`,
  `places-tray.tsx`); from 768px it nests under the community's row in the
  sidebar (`rail-communities.tsx`, `rail-nest.tsx`), and the page publishes
  where it is for it (`place-store.ts`). While an app runs in a
  kept frame its App row carries the green still-open dot, and that
  community keeps its row and its App row in the sidebar until the frame
  goes (`features/app-frame/live-apps.tsx`). **The new Workshop** is an
  experiment (30 Nov 2026), off by default: a device switch in Settings ›
  Experimental (`frontend/src/lib/new-workshop.ts`, `AppView._newWorkshop`;
  `?newWorkshop=1` for one visit). On, the Workshop place draws All items
  (`AppView._canonicalPlace` sends `workshop` to `all`) with no way back and
  as its List by default, each section a card with a peek
  (`features/dev-board/list/list-card.tsx`, `open-cards.ts`; its line's
  facts drawn as a bar of matching parts, Done's as this week's days; its
  pictures a deck of up to eight, a solitaire cascade), every row a
  picture row (`AppView._briefPicture`; its glyph where it has no picture,
  `features/ai/glyph-tile.tsx`), Done this week's rows with one Show more
  and then the earlier weeks, each opening its week's page (`done-weeks.tsx`),
  and the filters' Yours as the one switch for your own work, which narrows
  the cards and leaves them as they were. Its cards are the tab's own
  (`TaskCards`, the same rules): its search also lists what was said in the
  project's threads (`list/project-search.ts`,
  `GET /api/apps/:slug/message-search`), its Filters add the tab's kinds, a
  search with no match anywhere is one note, a failed read the tab's card
  with Try again, and an archived session is a picture row. Off, everything below holds. **All
  items** is a page under the Workshop (its "See all"), with a way back, and
  the Workshop stays lit in the list while it is up. It reads two ways,
  the viewer's choice and kept in their browser: **Board**, the four
  columns, or **List** (`features/dev-board/list/`), the same rows as Needs
  you, Waiting on someone (what nobody has started last, tagged Not
  started), In progress and Done, one row a
  thread, drawn by the Homeroom bot tab's own band and row
  (`features/ai/lists.tsx` `Band`, `Row`) whether or not **Only your work**
  is ticked; nothing there folds. Ticked, the list is that tab's own bands
  for the project (`AiBands`, from `features/ai/lines.ts`), so what is yours
  is decided, and drawn, in one place. Both Workshops' List marks what is
  new since your last visit to THAT project's list (1 Dec 2026) as the tab
  marks its own, with the tab's code: a dot on each new row, the new rows
  first under the accent line ("New since 9:40"), "2 new" on a card's tag
  or a band's heading. A visit is kept per person per place on the server
  (`services/ai-visits.js` `scopeOf`: `'tab'`, or `'workshop:<app id>'`),
  read and told by the tab's own hook (`features/ai/use-visit.ts`, `app`);
  what counts as new is `features/dev-board/list/visit-marks.ts`, and the
  tab's own visits are untouched. The list's switch, at the far end of
  its filters' line (`features/dev-board/list/list-switch.tsx`), opens Your
  communities in its list mode: a pick opens that community's list, and All
  projects is the Homeroom bot tab. A **topic** is a
  channel and a category at once: an entry of dapp.json's `topics`,
  reconciled into `app_category_registry` (origin `'topic'`) when a change
  merges, its channel a `'category'` thread; a new topic, a rename, a merge
  or an archive is a proposal (Settings & rules › Topics). A project's channel lives on its page,
  not in Messages, and #general is the Homeroom community's channel;
  Messages is people and agents. **A channel
  is what people said:** Homeroom writes no activity (a proposal put up for a
  vote, a merge, a check verdict, a setting changed) into a project's channel
  or #general. `ws.sendSystemMessage` writes nothing without a thread, so a
  new platform line names the proposal's, request's or decision's own thread
  (`{ type: 'session' | 'issue' | 'governance', ref }`) or is not written.
  Homeroom bot answering somebody who mentioned it there is conversation,
  not activity: it replies in a reply thread under their message
  (`services/homeroom-bot-voice.js`), never unprompted and never in the
  channel's own stream.
  App-wide state is shown where it lives: merges paused and a stalled release
  are banners on the project page. Settings changed lately and the Friday
  card are recorded in `events` and read back by `services/app-notices.js`
  (`GET /api/apps/:slug/notices`); record a new kind there, not a chat line.
  No screen draws them since the Workshop's "Lately in this project" panel
  was removed.
  `migrate.clearAutomatedChannelLines` clears the lines written before. A
  bare link to a project's page, `/app/<slug>/workshop` (a cold load, or
  `#app/<slug>/workshop` followed), opens its **Workshop**
  (`App._linkOpensWorkshop`); `?ws=<place>` names any other place. A door
  to a project's hub (a link that says so) calls `AppView._landOnHub(slug)`
  first, so it opens on the hub; every door or switch that names its place
  goes through `AppView._landOnTab`, and the router takes that decision
  over the link's (`_takePlaceDecision`). A switch is not a door: the
  header's ⌄ menu opens the other community on the place you were on when
  it has it, else its hub (`landKeepingPlace` in `place-store.ts`); the
  Communities page's tiles are doors to the hub, and the Communities tab is
  a door to that page, which resumes nothing.
  Back, Forward and a reload are not doors either: the page reopens on the
  place its history entry names, read fresh when it mounts. A request's
  "‹" chip names where its press goes: a step Back to the place the page
  was left on, else the Workshop its link opens.
- **One page per thread (1 Nov 2026): a change built for a request lives on
  the request's page.** When a request leads a change's thread
  (`threads.lead = 'request'`), the change has no page of its own: its
  addresses (`dev/changes/<N>`, `dev/proposals/<id>`, `dev/shared/<id>`)
  land on the request's page, scrolled to its section with its Votes card in
  view (`AppView._renderTopicSubView` and `openTopicInPanel` ask
  `GET /api/apps/:slug/threads/change/:id`, `services/threads.js`
  `requestHome`). Keep producing change addresses as they are
  (notifications, bot messages, pull request bodies, agents' `webPath`):
  the router is where they land. The change's section carries what its page
  had: its status pill and ⋯ on its line, its summary, a small before and
  after whose Expand opens its viewer, and the sheets its ⋯ opens
  (`features/dev-board/topic/thread-changes.tsx`, `ChangeSheets`).
  Competing changes fold under their ballot, which is the one way to vote
  on them; a change for several requests is on the first one's page and the
  others say where. The request's stream is the thread's one discussion:
  its changes' replies and what happened to them are read with it
  (`routes/chat.js` selectStream), each tagged with its change; a new reply
  there goes to the request. A change with no request keeps its own page.
  **How it got here** (15 Nov 2026) is the thread's big events down a line:
  asked, planned, built, tested, then where it stands, which is the standing
  the server worded (`features/dev-board/topic/rail-model.ts`, drawn by
  `thread-rail.tsx` into the shell's `#gc-thread-rail`). A wide page stands
  it beside the root post and the replies, each a card; a narrow page, a
  side panel, or a page with the reader open keeps one column, the rail
  between the post and the replies with its earlier steps folded into a
  pile. A step's link opens what the page already has (the reader, a
  change's details, its section).
- **Audience is derived, never stored.** `communities.audienceSql` reads it
  off the app's `view_visibility` and its member/invite count. A second
  stored copy is one the visibility reconcile would have to remember. So a
  project GROWS by the same two levers: Invite makes Just you a Private
  community, and "Make it public" (the hero's, on a just-you project) or
  "Who can see & change it" (the hero's ⋯, the rule line's Rules;
  `features/dialogs/who-decides.tsx`) opens the PR
  (`POST /api/apps/:slug/visibility-pr`, or `/who-decides-pr`, which also
  carries the approval rule), which applies once it merges.
- **Communities and apps are one-to-one today.** A community with a single
  project is drawn as that project — its name, icon and page — and nothing
  should render a separate "community" layer for it. The table is bare on
  purpose; a name and an audience move onto it when a community can own
  more than one project.
- **A project is created FOR someone, and on screen that is a private
  community.** Create opens "What do you want to make?"
  (`frontend/src/features/first-session/make.tsx`, the first session's own
  screen), which asks what it should do and what to call it, or imports a
  GitHub repo in place (`import-repo.tsx`), and makes a private community
  with nobody invited yet; inviting comes next, on its made screen. The
  create dialog that asked who it is for and who approves is retired: those
  are the project's own levers afterwards (Invite, and "Who can see & change
  it"). The approval rule is the one thing Make it says before it makes:
  one line under the two answers, "Who can change it: You or the group",
  whose Change offers the four presets (`who-decides/make-rule.tsx`); a
  pick goes out as the new project's `governance` block, and the invite
  sheet after it says nothing about the rule. `POST /api/apps` still takes `audience`, a private
  community's `invitees` and the approval rule as dapp.json's own
  `governance` block (`src/services/create-options.js`) for any other
  caller; the rule is written into the new repository's dapp.json by the
  template, so it is votable later like any other line there, and an
  import's own dapp.json decides instead. A new project starts on the You
  or the group preset (#4666, `src/services/governance-rules.js`: the
  creator's yes, or the group's time-&-majority vote); a change to who
  decides always goes by that rule, whatever preset a project picks. Every project uses an app slot
  whatever its audience: each one is a real container and database.
- **Membership gates taking part, not reading.** Starting a change,
  proposing, filing a request, voting (on proposals and requests) and posting
  in an app's chat answer 403 `join_required` to a non-member
  (`communities.requireAppMembership` / `requireSessionMembership` /
  `requireIssueMembership`, and `chatNeedsJoin` on the WebSocket, which
  answers with a `join_required` frame). Mount the matching gate on any new
  write route of that kind; the client's fetch wrapper
  (`frontend/src/lib/join-required.ts`) turns the 403 into a Join prompt and
  a retry, so no caller handles it by hand. A connector tool keeps the code
  (`mcp-tools.platformError` answers `join_required` with the app), and
  Homeroom bot, refused the same way, tells the person to join the project
  from its page. The collab guard in
  `app-access.js` still decides who may be there at all; admins pass.
  Collaborators and platform access join by trigger — write those rows,
  not `community_members`, unless the action is literally Join or Leave. A
  Home pin no longer joins (One Home dropped `app_favorites_join_community`). The vote threshold counts active MEMBERS
  (`services/active-users.js`, concept #3).
- **An invite link grants what its maker could grant.** `/invite/<token>`
  (`services/community-invites.js`, the "Communities, stage 6" block of
  `schema.sql`) is made by any member from the logo menu's "Invite to
  community" pane: no end date and no limit of people unless they choose
  one, and revocable. The leaked-link guard (`GUARD` in that service)
  counts joins through one link over a rolling 24 hours: at 20 its maker is
  told once, with Turn off; at 100 the link pauses (`paused_at`), new joins
  are refused and queued ones still apply, until its maker opens it again.
  On a project where building is by invitation it is the
  collaborator invite, accepted; anywhere else it is membership. One SQL
  function, `apply_community_invite()`, applies it, both on the spot and from
  the trigger that runs when an account is let in, so a person without
  platform access is QUEUED and joins on release, however that happens. The
  page carries the token in an HttpOnly cookie, so signing up or in from it
  follows the link server-side (`redeemCarried` in `routes/auth.js`). The
  invite tree (`users.admitted_by`, `invite_generation`; 10 skips for
  generation 0, none after it, so invites do not chain) is ON unless an admin
  switches it off in Admin → Waitlist (the `invite_tree_enabled` platform
  setting, read through a 10-second cache). Only a release by hand
  (`grantPlatformAccess(…, { manualRelease: true })` on an account without
  access) makes generation 0; existing accounts, activation codes, genesis
  wallets and an admin's link's invitees get no skips.

## `public/index.html` is a GENERATED artifact — edit `frontend/`, never commit outputs

- The shell's markup is React now. **Do not edit `public/index.html`** — it is
  built from `frontend/` and any hand edit is overwritten by the next build.
  The sources are:
  - `frontend/src/Shell.tsx` — the whole `<body>`: a static tree that composes
    the converted screens' island components (see the statefulness rule
    below). It holds no state itself.
  - `frontend/src/head.html` — the `<head>`, carried over tag for tag. Its
    comments stay in the source: the build takes them out of the served
    document (`frontend/scripts/slim-document.cjs`, checked by a parser), so
    explain as much as you need there. A comment the served page must keep
    is added to that call's `keep` list.
  - `frontend/@/components/ui/` — shadcn primitives, restyled to the
    platform's existing `zinc`/`violet` palette (`cssVariables: false`).
- **Never add or commit `public/index.html` or
  `public/shell/assets/shell.js`.** Both are gitignored and rebuilt from the
  lockfile-pinned frontend sources by every Docker image. For local browser
  work run `npm run ensure:shell` (or `npm run build:shell` after installing
  `frontend/`); `npm test`, `npm start`, and `npm run dev` ensure the ignored
  outputs they need automatically. `tests/shell-build.test.js` pins that
  lifecycle instead of comparing a committed fixture.
- `npm run ensure:shell` generates the shell and then its CSS in the required
  order. If invoking the low-level commands directly, **run `build:shell`
  FIRST, then `build:css`.**
  `public/index.html` is a Tailwind content source *and* a shell-build output,
  so compiling the stylesheet first scans the previous document. The Docker
  image build enforces the same ordering: its shell builder prerenders the
  current `index.html`, then the CSS builder scans that generated document.
  There is no loop — `tailwind.css` is not a shell input.
- **In `Dockerfile.kubernetes` the commit id comes after the bundle and the
  stylesheet, and nothing above it may read it.** A build arg above a `RUN`
  is part of that step's cache key. With `GIT_SHA` above the Vite step, every
  commit rebuilt the bundle and the stylesheet whatever it had changed (167
  of 167 preview builds in the logs that prompted the move). So the shell
  stage runs `build-shell.mjs --keep-prerender` and the Tailwind compile
  first, declares `ARG GIT_SHA`, and only then runs
  `build-shell.mjs --document`, the release file and the precompressed
  copies. `--document` runs no Vite: it renders again with the prerender
  bundle the first run kept and rewrites `public/index.html` alone. The id
  may reach the document and nothing else. Read it in either Vite pass, or
  move a step that needs it above the `ARG`, and the reuse is gone with no
  test of the output failing. Tailwind therefore scans a `dev` document;
  `tests/tailwind-build.test.js` holds that an id adds no class, and
  `tests/kubernetes-deployment-contract.test.js` pins the order. Run with no
  flag, as every local flow does, the script still does everything in one go.
- **`Shell.tsx` is now hand-maintained; resolve conflicts in it directly.** The
  one-time generators that derived it from the hand-written document
  (`html-to-jsx.cjs`, `apply-step1-edits.cjs`) and the pre-migration fixture
  they read are gone — step 2 changes the markup on purpose, so re-deriving it
  from main would throw the conversion away. Merge `Shell.tsx` like any other
  source file.
- Two constraints in `frontend/src/Shell.tsx` are load-bearing, and its header
  comment explains each: it **renders the legacy `<script>` tags** in their
  original order (`app.js` must stay last), and **converted markup is
  like-for-like** — same ids, class strings, `hidden` semantics and `data-*`
  attributes as the hand-written shell, because `public/js/**` looks those up
  by `getElementById` and `dapp.json`'s 750+ declared checks (its `tests`
  array; count it rather than trusting this line) select on deep chains of
  them. Their ceiling is `MAX_DECLARED_TESTS` in
  `src/services/app-manifest.js` (880; read it there too), and the manifest
  keeps 20 slots clear of it (`tests/lib/check-cap.js`). On 1 Nov 2026 it
  stood at 751 of 880: still fold a new check into an existing one first,
  as the guards' message in `check-cap.js` says. The structural baseline is
  `tests/baselines/shell-markup.json` (ids, `data-*` names, script order,
  stylesheet order), enforced by `tests/shell-id-inventory.test.js`,
  `tests/dapp-selectors-resolve.test.js` and
  `tests/shell-script-order.test.js`. **Never refresh the baseline to go
  green** — record each deliberate change in that chunk's commit in the
  `RETIRED_IDS`/`ADDED_IDS` and `RETIRED_SCRIPTS`/`ADDED_SCRIPTS` maps, with a
  reason. `scripts/derive-shell-baseline.js` exists for a reviewed wholesale
  refresh only.
- **A region may become stateful only when its entire subtree is React-owned**
  — no `public/js/**` module may write into any node inside it. The shell is a
  static tree containing stateful islands; React reconciling over DOM that a
  legacy module also mutates is the failure this rule prevents. Two corollaries:
  an island's *initial* render must emit exactly the empty/hidden markup the
  hand-written shell shipped (data loads in effects, never in initial render —
  otherwise hydration mismatches `console.error`, which fails proposal checks),
  and screen visibility must be published through
  `frontend/src/lib/visibility-store.ts` rather than by toggling `.hidden` from
  outside React.
- **The shell's dialogs present themselves through
  `frontend/src/lib/static-modal.ts` — nothing outside React lifts their
  cards.** That seam used to be `PlatformUI.adoptStaticModal`, which watched
  each root in `STATIC_MODAL_IDS` and, when `hidden` came off, lifted the card
  element out of the root — leaving a comment placeholder — into the native
  kit's `presentModal` shell. Two owners wrote to those nodes, so the dialogs
  had to stay markup-only. #1078 chunk I moved the lift inside React
  (`useStaticModal`, driven by `features/dialogs/use-dialog.ts`) and retired the
  `public/js/**` copy, which is what made them all stateful (the create
  dialog, the first of the nine, has since been retired). **Drive a dialog
  only through `useDialog`** — it owns `hidden`, the kit hand-off, the
  backdrop-dismiss rule and the ghost-click guard, and it publishes the
  controller on `window.UsernodeReact.dialogs.<name>` for the legacy callers.
  Two things it does not relax: the root's `className` is still rendered once,
  as a constant, because the kit writes `platform-modal-adopted` to that node;
  and anything a controller module fills by `innerHTML` (the members roster,
  the secrets rows, the feedback status line) stays that module's host. The
  same applies to any element the kit or `app.css` writes classes to at runtime
  — use the `useHiddenClass` / `useClassToggle` refs in
  `frontend/src/lib/legacy-dom.ts`, never a rendered `className`.
- Adding or removing a `public/js/**` script means updating `SHELL_ASSETS` in
  `public/sw.js` and the count in `tests/shell-script-order.test.js` too.

## One language, two surfaces — keep the boundary

This repo ships **one** visual vocabulary in **two tunings**, and the split
between them is about the SURFACE each is drawn for, not about styling.

- **The platform shell** — `frontend/@/components/ui/**`. shadcn primitives,
  hand-rolled, `cssVariables: false`, in the platform's `zinc`/`violet`
  palette. Twenty modules today: `alert`, `button`,
  `chat`, `chip`, `dialog`, `feed`, `field`, `grouped-list`, `icon-tile`,
  `icons`, `input`, `label`, `password-input`, `progress-ring`,
  `select`, `skeleton`, `switch`, `tabs`, `textarea`, `wordmark`.
  Count them in the directory rather than trusting this line — it has been
  stale before, and a primitive nobody knows exists gets hand-written instead.
  Variants are `cva` tables; every class in them is a complete literal, because
  Tailwind's extractor is a regex over source text and a computed class name is
  a class name that never gets compiled.
- **The admin console** — the `AdminUI` registry in
  `frontend/src/features/admin/admin-console.js`. A frozen object of class
  *recipes* (`AdminUI.card`, `AdminUI.btn.primary`, `AdminUI.cardTitle`, …). It
  is exported, and every module that draws with it imports it
  (`import { AdminUI } from './admin-console.js'`; `admin-analytics.tsx` and
  `admin-mail.tsx` among them). `admin-console.js` still publishes it on
  `window.AdminUI` too, a leftover from when the sections were classic
  scripts that read it as a bare identifier; nothing in `frontend/src` or
  `public/js` reads the global now, so a new module imports it.

The console used to be a genuinely separate design system — the topochain
admin's `gray`/`indigo`, deliberately not the shell's `zinc`/`violet`. The
widget-language reskin folded it in: same scales, same figure/ground, same
filled controls, same radii. `gray-*` and `indigo-*` now appear NOWHERE in the
product, and `tests/admin-ui-registry.test.js` enforces that as one rule over
`frontend/@/components/ui/**`, `frontend/src/**` and `public/js/**` rather than
as a split. It is worth knowing WHY that rule is absolute: `zinc` and `violet`
are overridden in `tailwind.config.js` — `violet-*` is the BLUE accent now, not
a violet — so a stray `bg-gray-100` or `bg-indigo-500` renders an untuned stock
hue beside the platform's, which is a difference no reviewer spots in a diff of
class strings.

**Do not cross the surfaces.** What is left after the reskin is a density
boundary, and it does not dissolve as sections convert to React: a 44px tap
target and a card with 1.5rem of padding are right on `#home` and wrong in a
table of 130 rows on a 27" display. A shell component handed `AdminUI.card`
and an admin section reaching for `<Button>` are the same mistake in the two
directions, and the same test catches both — no admin source imports from
`@/components/ui/`, and nothing outside `features/admin/` mentions `AdminUI`
in code (prose in comments is fine). It also holds the console to its own
registry: a section may not hand-write a class string a recipe of five or more
utilities already covers — interpolate the key, or the copy stops tracking the
recipe the first time it changes.

### Type and colour on the platform shell — one scale, one accent

The shell's screens read as one product because a few choices are made once.
Make new UI from them rather than choosing again; the primitives already
carry most of them.

- **Rows are 16 over 14 on a phone, 15 over 13 from 768px.** `ListRow`'s
  title is 16px at weight 600 over a 14px muted subtitle, stepping down to
  15 over 13 at a desktop's reading distance (the design review of 25 Nov
  2026). The standard look's `--one-row-title` / `--one-row-sub` (app.css,
  ONE LOOK · SHARED PARTS) carry the same pair for a row drawn outside the
  primitive. Messages' inbox is the primitive itself (its time over its
  unread count is `ListRowMeta`, the row's trailing pair). A 17px
  bold row title makes every row a heading. Write them in rem (1rem over
  0.875rem, then 0.9375rem over 0.8125rem), as the primitives do: Settings'
  Text size scales rem, and a size in px stays put when someone turns it up.
  **The Homeroom bot tab's rows are the one exception** (1 Dec 2026, one
  task list, `frontend/src/features/ai/lists.tsx` `Row`, which the new
  Workshop's list draws too): every thread you are in across projects, so a
  row is a picture row, its picture where the tile would be (the change's
  after still, the request's own screenshot, else what it is, its glyph; a
  private thread its lock; `features/ai/lines.ts` `pictures`), the
  project's name over the thread's number ("Only you" for a private
  thread), then the title over who made it and when ("@jo · Sunday"), and
  one tag at its end, in its needs-you state when it asks for you ("Vote",
  "Read"), plain when it only says where things stand. Under 520px of list
  (the list's own container query, not the window's) it is the narrow row:
  the title on up to two lines over one small "project · number" line, a
  small picture in the tile's place, no second line and no ⋯. Do not copy
  either row into a list without that reason.
- **Where something stands is one tag, in three states** (`StateTag`,
  `frontend/@/components/ui/state-tag.tsx`, drawn once as app.css's
  `.one-tag`): `plain` for where it stands, `working` with the turning mark
  while it is under way (checking, building, going live), `needs` for what
  asks for you ("3 to vote"). A change's state is `ChangeTag`
  (`card/dev-card.tsx`), its words the server's. Do not draw another tag,
  tone or count pill for a state; an area's rule may place the tag, never
  repaint it.
- **A label over a card is small caps; a title inside a card is a
  sentence.** `SectionHeader` is 12px bold uppercase, tracked `0.06em`, muted
  (Messages' `.messages-section-head` matches it). It is the only uppercase
  text in the shell. A heading inside a card (`.dev-ws-head-title`) stays
  sentence case. A page has at most one large heading, such as the project
  hero's name.
- **Cards are the plane colour, 20px, one hairline.** `GroupedList` draws
  them: `--dc-sheet-solid` (tone `plane`) or white, `rounded-[20px]`, and an
  inset `--app-sheet-line` hairline. A list drawn outside the primitive
  spells the same three values.
- **One accent, with three jobs kept apart.**
  - `violet-*` (the blue: `tailwind.config.js` overrides it) and `--accent`
    mark an action, or a number that asks for the viewer ("3 to vote").
  - `--lit-ink` / `--lit-tint` / `--lit-line` mark where you are: the lit
    tab on the phone bar, the rail row, and the Workshop strip's marker.
  - `--brand-*` periwinkle is the header's own ink (the app chip, the bell,
    the back disc) and nothing else.

  A state that is already done gets no fill. "Joined" is grey with a check;
  a filled green pill made the settled thing the loudest thing on screen.
  A finished progress bar may be green (`--state-ok`, with a green check and
  figure, as a change page's Votes and Testing cards are): there the end is
  the good news, while a bar still moving is drawn in `--lit-ink`.
- **In the dark, light ink stops near APCA Lc 90 and a large light fill
  under Lc 85** (THE DARK INK CEILING, `public/css/app.css`, Dec 2026). On
  a near-black page a light thing is a light source: `#fff`, `#f5f5f7`, the
  brand's `#fffeea` and the sun `#ffee6f` measured Lc 94 to 106 there and
  glared, and WCAG 2 has no upper limit to catch it. A dark rule names a
  `--dark-*` token (`--dark-ink`, `--dark-cream-ink`, `--dark-cream-fill`,
  `--dark-sun`, …) rather than a literal; `dark:text-zinc-100`, `-zinc-50`
  and `-white` are remapped to `--dark-ink` there, so read the hex, not the
  key. More contrast sets every token back to the value it replaced. In the
  dark only a decision (Vote, Approve, Choose a version) is a filled tag;
  any other ask is `StateTag`'s `ask` tint. Light mode is unchanged.
  `tests/dark-ink-ceiling.test.js` measures the tokens and fails on a
  bright literal in a dark rule.
- **Say it in words or a very obvious glyph, and let zero say nothing.** A
  count on a row is a phrase ("2 in progress · 3 to vote") or a number
  beside a glyph so obvious that nobody needs a legend to read it, like
  the people glyph before a community's member count on the join screen.
  Very obvious is the bar: if a person could not say what the number counts
  at first glance, use words. A glyph-and-number still gives a screen reader
  the words (an `sr-only` phrase such as "1,284 members"). A zero is hidden
  (`hidden`, kept in the DOM when a declared check selects on it). Show a
  status dot only when something is wrong, never a green dot on every
  running app.
- **At most one pill on a list row.** Use `AppPills limit={1}`. Pass the
  heading's own words to a row's label so the row does not repeat them.

- **The signed-out pages wear the website's look, not the shell's (13 Nov
  2026).** The guest Discover (its short story and its list) and the page
  about private communities are a visitor's next click after onhomeroom.com,
  so they are drawn as that site is: clouds with a white window in them,
  serif headlines (Young Serif, the stand-in the new look already ships;
  the two heroes' headline and buttons are Source Serif 4, `--site-display`,
  lighter and tighter), sun pills on an ink outline, outlined cards, and
  bands of colour down the page. The two heroes share one frame (17 Nov
  2026): a white window on the clouds with two pills under its words; the
  pictures are in `public/brand/`, whose README says where each came from.
  `public/css/app.css` ("THE WEBSITE'S LOOK ON THE SIGNED-OUT PAGES")
  declares that look's variables on `#auth-landing-screen` and moves them for
  the dark shell in one rule. The two components drawn only there
  (`features/auth/story.tsx`'s short story, `features/guest/guest-communities.tsx`)
  spell every colour as one of those variables and name no `dark:` class; the
  pieces shared with the signed-in app (the bar's button, the search, the
  chips, the cards) keep their classes and are repainted from that block by
  their own hooks. The one exception is the walk through a community in the
  private page's hero (the B3 design, 23 Nov 2026): it is a picture of the
  app, so it keeps one palette of its own in both modes, declared on
  `.hr-demo` in the same block. Everything a member sees once signed in
  keeps the rules above. `tests/guest-discover.test.js` and
  `tests/guest-communities.test.js` hold it.

- **Settings and Profile wear the brand's editorial voice (#7072, 24 Nov
  2026).** A sky band at the head of the page, headings
  in Source Serif 4 (the supplied brand pack’s variable face, at weight 460), paper cards
  with one thin outline, and a green row for the Settings page you are on.
  These pages also tune their surrounding navigation to quiet ivory, use
  the original sky and stars fading into the page, and share the labelled
  name/bio editor between Profile and Settings (with distinct form ids).
  It is one block of `public/css/app.css` ("SETTINGS AND PROFILE, THE
  EDITORIAL PAGES"), whose every value is an `--ed-*` token declared once in
  light and dark. The two pages are the exception to "a label over a card is
  small caps": a group's name on Profile and a part's heading in Settings are
  serif headings there. The other screens keep the rules above.
  `tests/editorial-settings-profile.test.js` holds it.

Tests pin the literals where they live (`tests/section-heading-primitives`,
`tests/nav-tab-bar`, `tests/workshop-screen`), so a change to one of these is
a change to the rule.
Make it here as well.

**The Admin dashboard and the console's menu are one block of
`public/css/app.css`** ("THE ADMIN DASHBOARD AND ITS MENU", #7181). Its
colours are `--adm-*` tokens declared on `#admin-screen`, for light and
again for dark; no rule after them names a colour or a typeface, and its
base rules sit outside any width query, so a phone and dark mode draw the
same page (the first version did neither). The dashboard
(`admin-overview.tsx`) reads six admin endpoints in one `load()`, which
Refresh runs again: a figure that has not arrived is a dash, a part that
did not load is named in `#admin-dashboard-error`, and no control is drawn
that changes nothing. Its icons are the menu's own (`AdminConsole.NAV_ICONS`),
never a text glyph. `tests/admin-console-polish.test.js` holds it.

**Every page of the console is drawn in option A, "Sticker" (#7181).** An
action is a pill with a thin dark outline and a hard edge under it (the
sun for the main one, white for the second, none for a quiet one, red for
one that cannot be undone); a card is white with the same outline and
edge; a field is white with the outline; a status is a solid pill; a
heading is in the serif. The recipes carry the hooks (`adm-card`,
`adm-title`, `adm-btn` with `adm-b1`, `adm-b2`, `adm-bd` and `adm-sm`,
`adm-b3`, `adm-linkbtn`, `adm-field`, `adm-badge`, `adm-th`) in `AdminUI`
and `topochain/tokens.ts`, and one block of `public/css/app.css` ("THE
CONSOLE IN OPTION A") draws them from `--stk-*` tokens, in light and dark.
A section that draws with the recipes is aligned for free; the block also
reads what a section wrote by hand, by the utility it used, so prefer a
recipe to a new hand-written button, card or badge.

**A console page is built from the kit's parts, not from parts of its own
(#7224).** `topochain/ui.tsx` holds them, and a console section may import
them too: `ScreenHeader` (a title and one line; only what acts on the whole
page in its actions), `Figures` (the dashboard's tiles, for counts the page
already has), `Tabs` / `TabPanel` (a page with more than one job: its list
first, its settings in a Settings tab; panels stay mounted), `Toolbar` (one
bar over a list: search, filters, then what acts on the list), `Segmented`
(a choice of two to four short words, in place of a select), `List` (the
table: a grey head, a row that answers the pointer, `details` behind an
arrow at the row's start for what is read now and then) or the `TABLE`
classes for a table `List` cannot draw, `Badge` (`sky` waiting, `mint`
done, `red` failed, `amber` needs a look, for a status repeated down a
list), `SettingsGroup` / `SettingRow` (a setting that saves when it is
changed: a switch that says Yes or No, then its name; a field of a form
with a Save button stays a checkbox), and `LoadMore` (a list that goes on
as its foot scrolls into view, where the server pages it and gives a
total). Each is drawn by one hook in the option A block of app.css
(`.adm-tabs`, `.adm-seg`, `.adm-switch`, `.adm-row`, `.adm-toolbar`). A
declared check's `expectText` reads what is visible, so words a check
needs stay in a page's first tab. The menu's head is the dashboard and six
tools (`NAV_HEAD_KEYS`); the rest are groups that start folded, in the
order `NAV_GROUPS` gives, and a section's `group` in `SECTIONS` says which
it is in.

### The console is React — add a section the same way

**Every admin section renders from React.** `admin-console.js` is a chassis
(routing, the nav, `canWrite`/`_alert`/`_confirm`, the money helpers) and
`admin-topochain.js` is a router for the eleven programme screens under
`frontend/src/features/admin/topochain/`. Neither builds markup. A NEW section
follows the same seam rather than reintroducing an `innerHTML` one.

`AdminConsole._renderSection` hands each section module its content host and
calls `mod.render(host)`, so a section module is:

```js
render(el) { host = el; mountLegacyPortal(el, <Section/>); },
destroy()  { unmountLegacyPortal(host); host = null; },
```

Five things that hold across all of them:

- **The host is genuinely single-owner.** Every path into
  `#admin-section-content` — `_renderSection`, `_renderMobileMenu` — runs
  `_teardownActiveSection()` first, so exactly one section occupies it at a
  time and each owns its whole subtree. That is the ownership rule satisfied at
  the section boundary, not at a node inside it. The programme screens nest the
  same arrangement one level down: `admin-topochain.js` owns
  `#admin-topo-content` and mounts exactly one screen into it, tearing the
  previous portal down BEFORE the `innerHTML` that discards the node.
- **`destroy()` is the state reset.** Dropping the portal entry gives the next
  `render()` a fresh `seq` and therefore a fresh component instance.
- **Use the surface, don't re-derive it.** A console section builds from the
  `AdminUI` recipe registry; a programme screen builds from
  `topochain/ui.tsx` (`Panel`, `ScreenHeader`, `List`, `Pager`, `Field`,
  `FormGrid`, `FormError`, `Skeleton`, `EmptyState`, `ErrorState`, `Badge`,
  `CloseButton`, `BackButton`, …) and `topochain/tokens.ts`. Fetching goes
  through `topochain/api.ts`. Re-implementing any of these is how two panels
  stop matching.
- **Ids are like-for-like on a conversion.** `dapp.json`'s declared checks
  select on them, so keep every id, `data-*` and class string unless the
  product change requires otherwise. `esc()` goes away — React escapes text
  children — but the rule it could not express does not: an admin- or
  API-supplied URL is NEVER rendered as a clickable anchor.
- **Scope the host in the ownership audit.** Add
  `{ sel: '#admin-section-content', when: '#admin/<key>' }` (or
  `{ sel: '#admin-topo-content', … }` for a programme screen) to `OWNED` in
  `scripts/audit-react-ownership.mjs`, and the route to `ROUTES`. The `when`
  clause is load-bearing: the host is shared, so an unscoped entry would report
  a sibling section's writes as a violation.

Two behaviours are easy to lose to React's defaults and are worth naming:

- **A search box that drives a paged server query commits on blur or Enter,
  not on every keystroke.** React's `onChange` is the DOM `input` event; these
  boxes listened for `change`. Keep them uncontrolled with a `defaultValue` and
  commit in `onBlur` / `onKeyDown`.
- **A cross-screen jump needs an explicit export.** Delegations' "View
  account" opens the dialog Onchain accounts owns; Seasons' "View events"
  hands Season events a pre-set filter. Publish a function from the target
  module and import it — a bare global read broke exactly this way once, and
  a dead button is silent.

## Translatable text is written once, in English — never translate by hand

- **The client's text lives in catalogs, in English, and Homeroom translates
  it.**
  `frontend/locales/README.md` describes the language runtime
  (`frontend/src/lib/i18n/`) and the rules for an entry. Everything the shell
  shows or announces, in `frontend/src/**` and `public/js/**`, is read from
  `frontend/locales/en/<namespace>.json`, one namespace per surface. New or
  changed interface text goes into the surface's catalog in the same change;
  do not write an English literal into a component or a classic script. What
  stays in code is listed in the README: the admin console, a server's own
  error sentences, text a person wrote, developer-only messages, and the
  standalone pages that load no shell bundle.
- **An email's words are not catalog text, and never code.** Every mail is a
  stored template, written and translated by admins in the admin console;
  `src/db/email-template-seeds.js` holds the first versions as plain English
  data, and `frontend/locales/en/email.json` only the few words an action
  builds in code. `frontend/locales/README.md` ("An email") has the rest, and
  `tests/mail-no-hardcoded.test.js` holds it.
- **A catalog entry is a whole message with a description.**
  `{ "text": "…", "description": "…" }`: no fragment joined to another, named
  parameters (`{{email}}`, never `{{value1}}`), a `_one`/`_other` pair for a
  count, one line saying where it appears, and numbered tags with
  `RichMessage` (or `PlatformI18n.htmlRich` in a classic script) for a link
  inside a sentence. The shell build and `tests/language-packs.test.js`
  reject an entry that breaks the format, because that is a mistake in the
  change itself.
- **A message id is one whole literal**, `'namespace:area.element'`, so
  `node scripts/language-inventory.js --ids` (run by
  `tests/language-extraction.test.js`) can check that every id the code asks
  for exists. `--literals` reports English still written in code, less
  `frontend/locales/literal-allowlist.json`; it is a report, not a gate.
- **A suite that pinned English in a source file pins the id and the catalog
  text instead** (`message(id)` from `tests/lib/platform-i18n.js`), and a
  sandboxed classic script gets `PlatformI18n: englishPlatformI18n()`.
- **Do not add, edit or hash another language's catalog.** Translations come
  from the translation step (`src/services/language-sync-runner.js`), which
  Homeroom runs in the background against the running build and keeps in the
  translation cache (`src/services/language-cache.js`), served at once
  through `GET /api/languages` with no proposal and no deploy. A build never
  waits on one: a missing or out-of-date translation shows English for that
  one message. Nothing in a build or a test may fail because a translation is
  absent, or because one is present: never pin which languages ship. A person
  correcting a translation commits its text with `"locked": true`, which wins
  over the cache.
- **Adding a language is one line in `frontend/locales/config.json`** (and its
  terms and style note in `glossary.json`). It is offered once its committed
  and cached translations together cover `minimumCoverage` of the English.
- `public/locales/` (its packs and `.source.json`, the catalogs the server's
  cache reads) and `frontend/src/lib/i18n/catalogs.generated.json` are
  generated by `scripts/language-packs.js` on every shell build. Never commit
  them.

## Shell CSS is generated by the image build — do not commit it

- **Cache releases are generated too.** `scripts/build-shell-release.js` runs
  after the shell and CSS builds and writes ignored `public/shell/release.json`
  and `public/shell/worker.js`. The fixed `/sw.js` URL serves this generated
  worker. Its asset hashes change automatically with the built interface,
  including lazy chunks; do not bump `SW_VERSION` for UI changes. Keep all
  image paths and `ensure:shell` in the same shell → CSS → release order.
  Hosted images must carry their exact `GIT_SHA` through build and runtime.
  Test updates with an existing cache as well as a fresh browser. The stable
  API cache and assets used by open tabs must survive a shell upgrade.

- The platform shell's Tailwind is **compiled**, not loaded from a CDN:
  `tailwind.config.js` + `styles/tailwind-input.css` build to
  `public/css/tailwind.css` via `npm run build:css`. The Dockerfile runs that
  command in a disposable builder stage on every production/staging image and
  copies only the result into the production-only runtime stage.
- `public/css/tailwind.css` is gitignored and excluded from the Docker build
  context. **Never add or commit it.** For local browser work, run
  `npm run build:css` (or `npm run watch:css`); the ignored output is only a
  convenience for that checkout.
- The compiler scans `public/index.html`, `public/js/**`, the usernode-native
  demo, and `frontend/**`. The frontend tree is scanned because shadcn variant
  tables hold classes that appear in no static markup.
- Tailwind stays pinned at **v3.4.17**. v4 changes utility semantics (default
  border colour, ring width, opacity utilities, the `space-*` selector) and
  would silently restyle the whole shell — it is a deliberate later decision
  with its own before/after evidence, not a free upgrade.
- `tests/tailwind-build.test.js` performs a fresh compile into a temporary
  directory, validates representative utilities and palette semantics, and
  pins the Docker builder/copy contract. Its `public/index.html` input is the
  ignored output materialized by the test preflight, never a committed
  artifact.
- The shell loads **no cross-origin assets**. marked, DOMPurify and qrcodejs
  are vendored under `public/vendor/` by `npm run vendor:assets` (provenance
  in `public/vendor/README.md`). Don't add a CDN `<script>`/`<link>` to
  `frontend/src/head.html` — vendor or compile it instead; three tests
  enforce this.
- The three stylesheet links must stay in the order `native.css` → `app.css`
  → `tailwind.css`, with the compiled utilities **last**. `app.css` was
  written against a cascade where Tailwind wins equal-specificity conflicts;
  inverting it silently restyled the whole dev screen once (#938). The head
  also probes this at runtime and `console.error`s when it breaks — which
  fails proposal checks, since a console error on any route does.
