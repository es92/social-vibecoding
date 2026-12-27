# Where things are on screen

This is the map of the platform's screens for coding agents: the bars and
the sidebar, All workshop threads, Home, the Communities page, Needs you, a
project's places and its Workshop, a request's page, making a project and
invite links, each with the file that draws it. Read it before you change
any of them. The rules about communities, channels, membership and audience
are in `AGENTS.md` ("Communities own projects"), which every session loads.

- **A project's running app on a phone is its own screen, with only the
  bell and the H floating over it, in Experimental mode.** Under 768px with
  Settings › Experimental › Advanced mode on
  (`html[data-interface-mode="advanced"]`), the bar steps out of the flow
  and those two controls shrink into one tinted pill at the top-trailing
  corner, and the app runs from under the status bar to the tab bar
  (`#app-view[data-app-surface="app"]`; app.css, "ON A PHONE, A RUNNING
  APP'S BAR IS THE BELL AND THE H"; the frame drawn without its raised top
  edge by `features/app-frame/app-frame.tsx`). The way out is the H menu's
  **Quit app** row (`frontend/src/features/app-context/app-context-sheet.tsx`),
  which does what the bar's ✕ does. On Basic the bar steps nowhere and keeps
  its ✕, with no Quit row. From 768px, and on every phone page that is not a
  running app, the bar and its ✕ stay in both modes.

- **The phone's bar is Home · Communities · Messages · You, and the
  desktop sidebar draws the same order, then Recents and You** (one order on
  every layout since the phone review of 23 Nov 2026; One Home, #6361; the
  Communities tab came back on 18 Nov 2026). **The Homeroom bot tab left
  both bars on 1 Dec 2026** (it had one since #6019; `#platform-tab-ai` is
  retired): the bot's chat is not a row of Messages and is never drawn on
  the Messages screen, and its page, **All workshop threads**
  (`#workshop`, `#ai-screen`, `frontend/src/features/ai/`, its head and
  the header named so; the clean path `/workshop` too), is a page under
  Communities: the Communities tab is
  lit on it (`#ai-screen` maps to it in `nav/nav-store.js`), its header's arrow and
  the lit tab go up to `#communities`, and the bot conversation's unread
  count rides Communities' grey count (`#platform-tabs-badge-communities`).
  It is reached from the Communities page's All workshop threads card and
  the Workshop switcher's All projects; every door (`#workshop…`,
  `/thread/<id>`, `/new`, `/request/…`, a bell row, Ask Homeroom bot)
  lands there (`features/ai/door.ts`). **Its address was `#homeroom-bot`
  until 11 Dec 2026** (`#ai` before that): every address under either keeps
  its shape under `#workshop` and is rewritten to it in place, before
  anything reads it (`App._workshopAddressFor`, `_healWorkshopAddress`), so
  links already sent still land and Back never bounces; everything the
  product writes says `#workshop`. Internal names keep `homeroom-bot` and
  `ai` (`#ai-screen`, `/api/conversations/homeroom-bot`, message ids).
  New chat stays in its
  head and in each project's Workshop. It is the new Workshop's list for
  everyone, scoped to all your threads (`lists.tsx` `AiCards`): one head
  card, pinned from 768px on a strip of the page's ground and scrolling away
  on a phone (the project picker, then **New chat** at the end of its line;
  the search, which finds messages too and takes ⌘K, and **Filters**: a kind
  and who it is assigned to, `filters-menu.tsx`, narrowing every card; no
  counts), then the Workshop's four cards, what is open kept under the page's
  own key (`open-cards.ts` `botTabCards`). The cards keep the bands' sheet
  names (`open`, `others`, `busy`, `live`), which checks select on.
  **Both lists are drawn by one component with one set of rules**
  (the rule is in `AGENTS.md`, "Communities own projects").
  Needs you is what asks you (a vote you can still cast, a plan, a reply, a
  fix) and what is yours (filed or claimed) that nobody started or that
  stalled with the move yours ("Take a look"), new since your visit first,
  then newest, held still under the pointer. While it is read it draws rows
  as a loading placeholder, as many as this device last had for this account
  and list (26 Dec 2026, `dev-board/list/needs-rows.ts`, `needs-wait.tsx`);
  every other section, and any with nothing in it or folded, is its head
  alone. Waiting on someone is what
  waits on another person ("N waiting on @jo", "N not started", "N not
  moving"). In progress is being made, waiting for approval (a vote you cast
  or that is not yours to cast, "Up for a vote · 2/3") and almost live
  ("Merging in a few minutes" while main is re-run), a row that moved since
  your visit on top. Done with nothing live this week says "None this week ·
  N before". On the tab Done is the Workshop's Done (1 Dec 2026,
  `dev-board/list/done-weeks.tsx` `DoneWeeks`): this week's rows, one Show
  more, then a row a week before it (`GET /api/ai/history/weeks`, filed by
  Monday UTC), each opening that week's page across every project
  (`#workshop/week/<Monday>`, `features/ai/week-page.tsx` on
  `week-pages.tsx` `WeekTop`), and All earlier weeks the list of them
  (`#workshop/weeks`). A search, a filter or `#workshop/history`
  keeps History's run.
  Then from 768px a column beside them
  holding one private thread or a new chat, alone under its own head; on a
  phone the two are one drawer, Messages' own strip (`phone-drawer.tsx`):
  the list the whole screen, under the page's plain header, and a thread or a
  new chat slid in from its right, never an empty level.
  **Every conversation with the bot is a thread (14 Nov 2026): there is no
  Main Chat**, the one mixed stream the chat used to open on, and nothing is
  sent outside a thread. The chat is mounted threads only
  (`EmbeddedConversation threadsOnly`, `store.ts` `loadThreadsOnly`): the
  conversation's own stream is never read, drawn or marked read; a thread
  marks itself read when it is drawn, its row carries its own new mark, and
  the Communities tab's count carries the conversation's `unreadCount`,
  which the server counts across threads. Every way into the chat (an address, a bell row, a
  door that asks Homeroom bot) lands there through `features/ai/door.ts`,
  and opens the thread it is about (`lib/thread-about.ts` for a change), a
  project's first-version thread, or a new chat set to its project, with
  the item it carried attached in the new chat's box
  (`messages/new-chat-carry.ts`); `#messages/<the bot's chat>` is swapped
  for `/thread/<id>`, or for the old `#workshop/main`. That address and
  `#workshop/main/m/<id>` still land: `features/ai/where.ts` asks
  `GET /api/ai/where` which thread, and rewrites the address in place to
  the person's "Earlier chat" (their old Main Chat messages, one private
  thread), the thread a message is in, or a new chat. A request, a change
  or a decision opens in the column through the side panel, beside the list
  where there is room and over it where there is not, a phone included
  (`ai/index.tsx` `pageOver`), never in the drawer, at its own address there
  (`#workshop/request|change|proposal|shared|decision/<slug>/<n>`). **Two
  views of threads, one list (11 Dec 2026):** this page (yours, across every
  project) and a project's own Workshop. Picking one project in this page's
  picker goes to that project's Workshop on Yours only, and
  `#workshop?project=<slug>` is rewritten there (`App._projectWorkshopFor`);
  more than one project still narrows in place. **An item has no page of
  its own:** its address (`app/<slug>/dev/issues/<n>`,
  `dev/changes/<N>[/<id>]`, `dev/proposals/<id>`, `dev/shared/<id>`,
  `dev/governance/<id>`, a bell row, an email) opens its project's Workshop
  with the item in the panel beside that project's list, over the list where
  there is no room (`workshop.tsx` ITEM OVER THE LIST), × or Back giving the
  list back: the router leaves the row for the Workshop
  (`App._leaveTopicForWorkshop`, `AppView._leaveRowForWorkshop`, the reload
  path) and the panel writes the item's address back in place. Every door
  that asked the dev tab for the item (`AppView.openTopic`, a card, a chip)
  goes to that address (`App._openTopicInProject`). A request, a change and
  a decision lead with the same head card and cards under it in either view
  (`topic/thread-head.tsx`; a decision's is `topic/governance-head.tsx`,
  15 Dec 2026), and a decision's ⋯ is its list card's rows under Copy link
  (`AppView._govMenuRows`). **One way to vote (25 Dec 2026):** a change, a
  vote to close a request (on the request's page) and any other decision are
  voted on in the same three places, the status card over the reply box, the
  head and the description card (`topic/status-parts.tsx` `voteButtons`,
  `topic/decision-vote.ts`), and cast and taken back by one path
  (`AppView._castOn`, `_takeBackOn`). What differs is a row of `_VOTE_ON` and
  of `card/model.ts` `VOTE_CALLS`; `tests/one-vote-path.test.js` fails when
  either grows a path of its own. No votes end a vote to close by the rule
  that sets a change aside, with the same countdown; the request stays open
  and its page says why (Kept open). Needs you asks for a vote to close in its
  run, after the changes; every other decision opens its page. In either view a thread
  in a panel is one column, the panel's width up to 880px, centred
  (`app.css`, ONE COLUMN, CENTRED). A thread that cannot be opened says so
  in its place in either view (`features/thread-host/thread-failed.tsx`):
  gone when Homeroom says it is not there, and Try again when Homeroom did
  not answer, which also asks again by itself, 3 s and then every 20 s,
  until it opens (`thread-host/read-failure.ts`). Only the side panel's
  own document (`?panel=1`) still draws the item's page by itself: it is the
  page this page's column frames, and the declared checks of that page load
  it. What the column shows is one state
  (`features/ai/column.ts`: a private thread, a new chat, or a page), which
  the lit row and the address (`#workshop/request/<slug>/<n>` and the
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
  **A change going in a private thread says where it stands in one place,
  its bar (10 Dec 2026, "pinned bar, plain card";
  `messages/thread-change-cards.tsx`):** a card where the change's part of
  the thread begins (its title, whose turn it is, and Ask · Plan · Build ·
  Vote · Live by name, then its project and Open public thread), whose top
  is held under the thread's head while that part is read; with another
  held under it, a row folds to one line, and a tap goes back to the card.
  The bot's cards in the thread draw no step bar of their own, and its
  earlier cards about one request fold into the newest
  (`messages/earlier-cards.tsx`), so at the vote the ready card, carrying
  the plan's before and after and its links, is the one card
  (`messages/thread-cards.ts`). Do not draw the steps a second time there.
  The bot's news that a change went live is one card too
  (`messages/bot-merged-card.tsx`): its sentence, Open <app> inside it,
  Open public thread and Mark done, which, like the withdrawn or closed
  ready card's, is the ⋯'s own (`messages/private-thread-done.tsx`
  `ThreadDoneAction`). A link out of a thread open in a project's Workshop
  leaves the thread's entry behind, and Back reopens it where it was read
  (`lib/back-stack.ts`, `messages/thread-return.ts`).
  A new chat has no address of its own (it is the bare tab's), and a link
  runs the router twice, on popstate and then hashchange: `door.ts`
  `askBotClose` drops the second pass of a link to `#workshop/new…`
  (`isNewChatEcho`), which would otherwise close what the first opened.
  New chat opens "What do you want to do?" (`messages/new-thread.tsx`) with
  its project already set: the one chip picked on the page, else the
  project page the person last left (`workshop/community-scope.ts`), else
  Any project; nothing is saved until the first message, which makes the
  thread. It also has an address, `#workshop/new`, which may name the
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
  #6361).** It opens on the **welcome hero** (`features/home/hero.tsx`):
  a greeting, Home's search, the votes waiting on you (the Communities tab's
  own count, the sun pill while there are any) and New project, and with
  them Get started, else the newest change that went live in your apps and
  how many did this week (`src/services/home-week.js`, carried as `week` by
  GET /api/home-panels): beside them where the sky has the room, under them
  on a phone, where the change is one line. Its sections are
  **Pinned apps** (`app_favorites`: a tile opens
  the app; hidden until the first pin), **Get started** for a member who
  has not finished their first steps (two cards of equal standing, Explore &
  contribute and Build & collaborate, in the hero; a card opens its group's
  checklist, Hide closes it until another step is done, and with both groups
  done it is not drawn:
  `features/home/panels/get-started.tsx`, `get-started-sheet.tsx`,
  `HomePanels.startedView`, read from `src/services/get-started.js`), then
  (with no Challenges row: point challenges are paused,
  `features/leaderboard/challenges-paused.ts` and its server twin
  `src/services/challenges-paused.js`, so nothing is scored, and the
  Challenges tab that Me's "Challenges & standings" row opens,
  `features/leaderboard/challenges-pane.tsx`, says so above History and
  Standings, which still show what was earned)
  **Open apps** (the public directory, version H: **Featured**, what an
  admin featured, as rows on the page, then More apps a page at a time,
  `features/home/open-apps.tsx`, which the signed-out Home draws too; the
  Communities page draws its own section, Communities to join,
  `features/home/communities-to-join.tsx`, whose list, More communities, is
  More apps' list itself: `features/home/more-list.tsx` `MoreList`, its
  head, sort, cards, pages and states made once for both, and whose Featured
  is Home's rows: `features/home/featured-rows.tsx` `FeaturedRows`). Home's leaves out
  only what is in Pinned apps above it: an app you joined and did not pin is
  listed, Featured included, and found by its search, its card marked
  "Joined" (`features/home/home-join.tsx`). The Communities page's leaves out
  every community you are in. `#home-communities-section`
  (`HomeCommunityMatches` in `features/home/pinned-communities.tsx`) stays
  mounted to read your pins and is not displayed.
  **Your communities are the Communities tab's page** (`#communities`,
  `#communities-screen`, `features/communities/index.tsx`,
  `App.navigateToCommunities`; the tab's key is still `workshop`): **Pinned**
  (`home_community_pins`, `services/home-pins.js`, `/api/me/home-pins`: a
  tile opens the hub), then **Joined** (the ones you are in and have not
  pinned; Edit lets each be pinned), New community, which starts a project,
  and Communities to join. Above Pinned, **All communities** is two links
  drawn as one card twice (`features/communities/all-cards.tsx`,
  `summary-card.tsx` `SummaryCard`, 10 Dec 2026; side by side from 768px,
  stacked on a phone): its number, its name over one grey line of what the
  number is made of, a bar of those parts, a chevron. **Needs you**, in the
  accent, opens `#needs` and counts the decisions on that page (its feed,
  `readNeedsFeed`: votes, answers to Homeroom bot's questions) and, beside
  them, work to act on, and **All workshop threads**, in ink, opens
  `#workshop` and counts what its cards hold, by the page's own reads
  and rules (`features/ai/tally.ts` `threadsTally`: need you, running,
  waiting, done this week). The two pins are separate acts
  and neither joins: you may pin what you have not joined. Joining pins the
  community (`communities.join`); leaving unpins it and keeps the app's
  pin. Signed out, the landing is the guest's Home, its pins kept on the
  device (`features/guest/device-pins.ts`) and moved to the account at
  sign-in (`POST /api/me/home-pins/import`). Who hears about a project's
  votes and merges is `app_stakes` (members who pinned its app or its
  community), not every favorite. Discover's screen is gone: its addresses
  are rewritten in place by the router, `#apps` to Home and `#apps/<slug>`
  to that project's hub, and `#communities?ws=needs` to `#needs`. The
  Communities page is `#communities` only: `#workshop`, its older address,
  is All workshop threads' since 11 Dec 2026, whatever its query says. A Home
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
  it: everything that stops until you act, across your projects, as one run
  of cards, newest first (`GET /api/workshop/needs-feed?cards=1`,
  `services/needs-cards.js`), drawn by the review flow. A vote's card has Yes
  and No; a plan, a request handed back, a change of yours that needs a fix, a
  mention, and a plan in one of your private threads each have one button that
  opens the page it waits on (`features/review-flow/task.ts`). A request
  nobody started, a change you left and any other private thread are not in
  it. A project's own Needs you is the same run with that project's cards.
  Opening a card's page and coming back finds the run where it was
  (`run-place.ts`). A card has the way back and the header's arrow steps
  aside. While it is read it
  draws the shape this device saw last (`needs-shape.ts`), and it says nothing
  waits only after a read that found nothing. The vote digest opens it.
  Under 768px the header's name and ⌄ open **Your communities**
  (`features/workshop/community-switcher.tsx`, scope in
  `community-scope.ts`). From 768px the rail is a 212px sidebar of rows
  (`features/nav/sidebar-rows.ts`) under one **Recents** heading: the
  communities pinned to its top (`rail-pinned.tsx`), then your five most
  recent, each kept where it first arrived (`rail-communities.tsx`; until
  they are in, as many empty rows as this device keeps for the account);
  each row's pin, before its count, keeps it at the top, and the header's name
  is only a name. **A sidebar pin is the account's**
  (`community_pins`, `services/community-pins.js`,
  `/api/me/community-pins`), apart from Home's: a member's only, ten at
  most, gone when they leave, made from a community's row (its pin, or
  right-click), the hub's ⋯ or a Pinned apps tile dropped on the sidebar
  (`features/nav/pin-actions.ts`), and never one of the five. A project's page wears its community's colour
  (`lib/community-color.ts`: dapp.json's `icon.color`, else read off the
  icon) and is navigated by one list of **places**
  (`features/dev-board/workshop/project-places.tsx`): **Hub** (the banner
  the signed-out project page wears too, `features/guest/project-card.tsx`:
  the project's picture, who it is for and who was active this week, one
  main button and the ⋯; then hearts and plays
  (`features/popularity/`: how many times the app was played, one per
  person per day, and how many accounts gave it a heart, with the heart to
  give one; in a community with several apps the banner holds its **shelf**
  instead of one picture: a tile per app, what is up for a vote, and Add an
  app, `features/shelf/`, `docs/plans/community-apps.md` "The screens"),
  For you: votes owed, your work and the chat's last line, then
  Recently live; no charts; the ⋯'s **Settings** opens on this same page,
  `workshop/hub-settings.tsx`, `?ws=settings`: the banner stays and the
  cards under it become General, People, Activity, Access and approvals,
  Copies, Technical and Danger zone, with a ✕ or Back to the hub),
  **Needs you** and **Workshop**, a line, then **Channels** (**#general**)
  under its heading; a topic's channel is reached from the Hub's Topics card
  and its own address. Place keys are
  `status`, `needs`, `workshop`, `discussion` (#general) and `c:<handle>`
  (`places.ts`); a channel has its own address, `#app/<slug>/dev/c/<handle>`.
  Above Hub, the list's first row is **App**, the project's own app
  (Homeroom's community has none: the platform is its app); a community with
  several apps lists them under an **Apps** heading after the places
  instead, with Add an app. On a phone the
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
  goes (`features/app-frame/live-apps.tsx`). **The Workshop** is its
  list, everyone's since 1 Dec 2026 (an experiment behind a Settings ›
  Experimental switch from 30 Nov). The old Workshop, its front page,
  All items as a page under it and its `?newWorkshop=0` escape hatch were
  removed on 9 Dec 2026, with their code (`lib/new-workshop.ts`,
  `AppView._newWorkshop`, `workshop/front-page.tsx`) and the declared checks
  that pinned them: nothing reads `newWorkshop` any more. The Workshop place
  draws All items
  (`AppView._canonicalPlace` sends `workshop` to `all`) with no way back and
  as its List by default, each section a card with a peek
  (`features/dev-board/list/list-card.tsx`, `open-cards.ts`; its line's
  facts drawn as a bar of matching parts, Done's as this week's days; its
  pictures a deck of up to eight, a solitaire cascade), every row a
  picture row (`AppView._briefPicture`; its glyph where it has no picture,
  `features/ai/glyph-tile.tsx`), Done this week's rows with one Show more
  and then the earlier weeks, each opening its week's page (`done-weeks.tsx`),
  and the filters' Yours as the one switch for your own work, which narrows
  the cards and leaves them as they were. Its cards are All workshop threads' own
  (`TaskCards`, the same rules): its search also lists what was said in the
  project's threads (`list/project-search.ts`,
  `GET /api/apps/:slug/message-search`), its Filters add that page's kinds, a
  search with no match anywhere is one note, a failed read that page's card
  with Try again, and an archived session is a picture row. It reads two
  ways, the viewer's choice and kept in their browser: **List**, the cards,
  or **Board**, the four columns (`features/dev-board/card/dev-kanban.tsx`), which a
  board link (`#app/<slug>/board`, `?view=kanban`, `?ws=all`) opens for
  that visit. The list marks what is
  new since your last visit to THAT project's list (1 Dec 2026) as the tab
  marks its own, with that page's code: a dot on each new row, the new rows
  first under the accent line ("New since 9:40"), "2 new" on a card's tag.
  A visit is kept per person per place on the server
  (`services/ai-visits.js` `scopeOf`: `'tab'`, or `'workshop:<app id>'`),
  read and told by that page's own hook (`features/ai/use-visit.ts`, `app`);
  what counts as new is `features/dev-board/list/visit-marks.ts`, and the
  tab's own visits are untouched. The list's switch, at the far end of
  its filters' line (`features/dev-board/list/list-switch.tsx`), opens Your
  communities in its list mode: a pick opens that community's list, and All
  projects is All workshop threads. A **topic** is a
  channel and a category at once: an entry of dapp.json's `topics`,
  reconciled into `app_category_registry` (origin `'topic'`) when a change
  merges, its channel a `'category'` thread; a new topic, a rename, a merge
  or an archive is a proposal (the hub's Settings › Topics). A project's
  channel lives on its page (what Homeroom may write there: `AGENTS.md`,
  "Communities own projects"). No screen draws the app notices since the
  Workshop's "Lately in this project" panel was removed, and
  `migrate.clearAutomatedChannelLines` cleared the channel lines written
  before. A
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
- **Messages is drawn as the Workshop is (10 Dec 2026, option A;
  `features/messages/index.tsx`, app.css "MESSAGES IS THE WORKSHOP'S
  CARD").** From 768px the screen is one card placed as the Workshop's:
  the list is a flat panel of it on `--ws-panel` (380px until its line is
  dragged, `list-divider.tsx`, Messages' own remembered width), headed by
  "Messages" and the count of unread conversations ("3 new", in
  `--ws-ask-ink`), the New message line (the Workshop's New chat control,
  `ai/new-chat-button.tsx` `NewLineButton`) and the search (the Workshop's
  `.dev-ws-search`); its rows, flat (`ListRow inset="none"`), stand under
  Unread · n, then Earlier. The chat is the rest of the card on white: its
  head over one line, the messages, the reply box at the foot. With nothing
  open that side is **New message** (`messages/new-message.tsx`): who to
  talk to, one To field (one person is a direct message, several a group,
  through the create dialog's own calls, `store.ts` `startConversation`),
  suggested people from the conversations listed, and the reply box. Where
  the chat stands is the Workshop's rule (`workshop/side-room.ts`, measured
  on `#messages-screen > .dev-ws-room`, written as `data-messages-room`):
  beside the list (`wide`, `compact`) or over it as the whole card with
  Back (`over`). New message open over the list is a store
  (`new-message-store.ts`), not an address. A phone has no card: the list
  is the screen on the panel's tint, and a conversation or New message is
  the drawer's second level, on white. The create dialog is reached only
  for Blocked people now.
- **One page per thread (1 Nov 2026): a change built for a request lives on
  the request's page.** When a request leads a change's thread
  (`threads.lead = 'request'`), the change has no page of its own: its
  addresses (`dev/changes/<N>`, `dev/proposals/<id>`, `dev/shared/<id>`)
  land on the request's page, scrolled to its section with its Votes card in
  view (`AppView.openTopicInPanel` asks
  `GET /api/apps/:slug/threads/change/:id`, `services/threads.js`
  `requestHome`). The change's section carries what its page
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
- **A project grows by two levers** (its audience is derived, never stored:
  `AGENTS.md`, "Communities own projects"): Invite makes Just you a Private
  community, and "Make it public" (the hero's, on a just-you project) or
  "Access and approvals" (the hub's Settings, `workshop/hub-settings.tsx`;
  the rule line's Rules opens the same choices as
  `features/dialogs/who-decides.tsx`) opens the PR
  (`POST /api/apps/:slug/visibility-pr`, or `/who-decides-pr`, which also
  carries the approval rule), which applies once it merges.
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
