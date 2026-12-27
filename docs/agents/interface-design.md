# Interface design rules

The visual rules of the platform's two surfaces, the shell and the admin
console, and each page's own look. Read this before you change anything
people see. The always-on rules in `AGENTS.md` (generated files,
translatable text, the shell's CSS) apply too.

Two things come before any rule below:

- **The brand.** `docs/agents/brand.md` holds the palette, type, logo use,
  voice and the four design references. Start a new design from those
  references, not from memory.
- **Change only what was named.** Apply feedback to the element, the
  screen and the look it names, and leave the rest as it is: layout, menus,
  features, other looks. If it is unclear which element or which look is
  meant, ask before editing. Suggest anything else in your reply instead of
  doing it.

## One language, two surfaces — keep the boundary

This repo ships **one** visual vocabulary in **two tunings**, and the split
between them is about the SURFACE each is drawn for, not about styling.

- **The platform shell** — `frontend/@/components/ui/**`. shadcn primitives,
  hand-rolled, `cssVariables: false`, in the platform's `zinc`/`violet`
  palette. List that directory before drawing a control: a primitive nobody
  knows exists gets hand-written instead.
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

The console draws from the shell's `zinc`/`violet` scales, never the topochain
admin's old `gray`/`indigo`; its controls, cards and headings are option A's
(below), not the shell's. `gray-*` and `indigo-*` appear NOWHERE in the
product, and `tests/admin-ui-registry.test.js` enforces that as one rule over
`frontend/@/components/ui/**`, `frontend/src/**` and `public/js/**` rather than
as a split. It is worth knowing WHY that rule is absolute: `zinc` and `violet`
are overridden in `tailwind.config.js` — `violet-*` is the BLUE accent now, not
a violet — so a stray `bg-gray-100` or `bg-indigo-500` renders an untuned stock
hue beside the platform's, which is a difference no reviewer spots in a diff of
class strings.

**Do not cross the surfaces.** What separates the two surfaces is a density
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
  **All workshop threads' rows are the one exception** (1 Dec 2026, one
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
  On a page, a top-level card also takes a short lift under its hairline:
  `--one-card-edge` (`--one-hair` and `--one-lift`, in `app.css`'s ONE LOOK ·
  SHARED PARTS; the kit's cards read the same lift as `--wip-card-shadow`).
  A box inside a card (a post, a field, a nav group in a sheet) takes the
  hairline alone, never a second lift.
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
- **A phone's running app has no bar: the bell and the H float, in
  Experimental mode.** Under 768px, while Settings › Experimental ›
  Advanced mode is on (`html[data-interface-mode="advanced"]`), over a
  project's running app the bar leaves the flow and only the bell and the
  Homeroom mark remain, in one tinted pill at the top-trailing corner, over
  the app, with the ✕ gone (app.css, "ON A PHONE, A RUNNING APP'S BAR IS
  THE BELL AND THE H"). The way out is the H menu's **Quit app** row, the
  same close the ✕ performed. On Basic the bar keeps its ✕ and the menu has
  no Quit row. From 768px, and on every phone page that is not a running
  app, the bar and its ✕ are unchanged in both modes.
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

- **The signed-out Home wears version H; the page about private
  communities wears the website's look (8 Dec 2026).** The signed-out Home
  (`#landing`, `#apps`; `features/guest/guest-discover.tsx` and
  `guest-home.tsx`) is the Round 2 signed-out designs' version H, drawn as
  the signed-in Home's version H is: the blue top bar (the landing's own
  `#landing-header`, with the search that filters Open apps, and from 960px
  a field, under it a magnifier that opens one; How it works, Sign in and
  Sign up), from 860px a see-through menu held in place under the bar
  (Browse: four kinds and More, which starts open where the menu has room
  for every kind until the visitor presses More or Less; Most active this
  week: three; How it works
  and Private communities; and at its foot the sign-in corner, the month's
  figures over Sign in and Sign up, which give way on a shorter window as
  `app.css` says), the hero "Apps the internet builds together" on the soft sky
  with a turning wheel of the apps' cards beside its words from 860px
  (under them where the hero wraps; still under reduced motion), Open apps
  (`features/home/open-apps.tsx`, the kind choice shared with the menu; on
  a phone "Show more apps" in place of the pager, and the people box under
  it), "The app library anyone can edit", How it works as a demo
  (`guest-demo.tsx`: a drawn window of the app, its caption and four parts;
  four cards on a phone), and the footer (`home-footer.tsx`) with Come build
  with us and the Changelog link. Each moving piece (the wheel, the demo,
  the cards) has a Pause / Play button, holds under keyboard focus, runs
  only on screen in a shown tab, and stops moving on once a part is picked
  (WCAG 2.2.2). `data-guest-h` on `#auth-landing-screen`, which the H bar's
  rules key on, is set only after the landing is revealed and only while
  this page is drawn: never prerender it, or hydration leaves it on
  /communities, /changelog and an invite. Build a new app's dashed "+" tile is the
  signed-in Home's too, and takes the sun only under the pointer. One block of
  `public/css/app.css` ("THE SIGNED-OUT HOME, VERSION H") draws it from
  `--gh-*` tokens and the `--home-h-*` ones, in light and dark. Inside the
  Homeroom app the landing is still the whole story (`story.tsx`). The page
  about private communities (`/communities`,
  `features/guest/guest-communities.tsx`) is a visitor's next click after
  onhomeroom.com, so it is drawn as that site is: clouds with a white window
  in them, serif headlines (Source Serif 4, `--site-display`), sun pills on
  an ink outline, outlined cards, and bands of colour down the page; the
  pictures are in `public/brand/`, whose README says where each came from.
  `public/css/app.css` ("THE WEBSITE'S LOOK ON THE SIGNED-OUT PAGES")
  declares that look's variables on `#auth-landing-screen` and moves them for
  the dark shell in one rule; the components drawn only there spell every
  colour as one of those variables and name no `dark:` class. The one
  exception is the walk through a community in that page's hero (the B3
  design, 23 Nov 2026): it is a picture of the app, so it keeps one palette
  of its own in both modes, declared on `.hr-demo` in the same block.
  Everything a member sees once signed in keeps the rules above.
  `tests/guest-discover.test.js` and `tests/guest-communities.test.js` hold
  it. **A public project's page wears version H too (9 Dec 2026).** Signed
  out, `#app/<slug>…` stands in Home's frame (`features/guest/
  guest-project-page.tsx`): the same blue bar with its search, the Browse
  menu from 860px and Home's footer, `data-guest-h` on the screen set as
  Home's is (`guestHPage` in `landing.tsx`). The page has no Open apps or
  How it works of its own, so the bar's search (from the first letter
  typed), the menu's kinds and How it works go to Home carrying what was
  asked (`toHome`); the landing holds Home's kind for that. The page itself
  (`guest-project.tsx`) carries `data-guest-h-project` and the project's
  colour as `--ghp-color`, and one block of `public/css/app.css` ("THE
  SIGNED-OUT PROJECT PAGE, VERSION H") draws it from `--ghp-*` tokens in
  light and dark: under the banner (next rule) a "How this app works" strip
  of three points, the second and third the project's own (`guest-data.ts`
  `howPoints`: who can change it follows who may take part, and what makes
  a change live follows its approval rule, named by the directory's
  `approval_rule`; a new rule or setting gets its pair there), every
  section a white card under a serif heading, the
  join card's button the sun pill, a tally in words ("11 voted yes", and
  "2 voted no" only when somebody did), then "Want one for your own
  group?" in a dashed box and "More open apps on Homeroom". "See what
  visitors see" (`visitor-view.tsx`) draws the same page, on the same
  ground, under its own bar. `tests/guest-project-h.test.js` holds it.

- **One banner heads a project's page, whoever is looking (Round 2, 15 Dec
  2026).** `features/guest/project-card.tsx` draws it for the signed-out
  project page and for the hub (`workshop/community-card.tsx`), and one
  block of `public/css/app.css` ("THE APP PAGE'S BANNER", `.apb`, `--apb-*`
  tokens in light and dark) styles both: the brand's sky, the project's
  picture with "Open full screen" on it, then the tile and the name in the
  serif, one line about who is around, and one row of buttons that ends in
  a round ⋯. The row holds ONE sun pill, the thing this viewer most likely
  wants (Join for somebody not in it, "Open <name>" for a member, Invite
  where there is no app to open), at most one white pill beside it, and
  everything else is a row of the ⋯: Share and Use as template signed out;
  Invite people and Share on the hub, ahead of the menu's own rows
  (`HubMenuActs`, `actions-row.tsx`). The hub's ⋯ is one short list of
  one-line rows; what a project is set to is never a row of it but a card
  of its Settings, on the hub under the banner (`workshop/hub-settings.tsx`). A member reads "You're a member"
  over the name; joining changes the row and nothing else. With no app to
  open (Homeroom's own community, a first version still being built) the
  banner has no picture (`data-app-banner-bare`). Do not add a third pill to
  the row or a second header for one kind of viewer: add a row to the ⋯.
  `tests/community-hub-details.test.js` and `tests/guest-discover.test.js`
  hold it.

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

- **The signed-in Home wears version H (7 Dec 2026).** The Round 2 home
  designs' version H, signed in: the cream page with a colour wash and a
  dot grain, its section labels as Source Serif headings in sentence case
  (Home is the other exception to "a label over a card is small caps"),
  white cards on the cream, the sun pill for New project, and at its foot
  **Open apps** (`features/home/open-apps.tsx`): the kind chips, Featured as
  rows of picture cards on the page (9 Dec 2026: every featured app in view,
  rows of larger cards, three on a laptop, over the card grid; no row is ever
  part empty, signed in or out, whatever the count: `featuredGrids` in
  `features/communities/card.tsx`; a sideways row on a phone alone. One
  component draws it, `features/home/featured-rows.tsx` `FeaturedRows`, on
  the Communities page too, 25 Dec 2026, with every featured community on
  both and no limit of a page's own), More apps as a grid of the same card (four across
  where four fit, two on a phone) eight to a page, with "1–8 of N" and the
  sort on its own head and page numbers under it, and on the signed-out Home
  from 1024px Most active this week and the month's figures beside it (the
  directory's own `month`), then the footer (`home-footer.tsx`). A card's
  foot says its use in words ("985 plays", "6 active this week") and, on a
  line under it, who built it, up to three small drawn faces and "39
  collaborators", in place of what went live (Featured 14 Dec 2026, More
  apps 15 Dec 2026; `CommunityWeek` in `features/communities/card.tsx`). A
  card with no picture is the same shape as one with a picture (option G,
  15 Dec 2026): the icon on the band's corner beside the name, and the
  band's wash with the icon drawn again large and faint across its end
  edge (`CommunityCardContent` `mark`, `.cm-band-mark`). These cards keep
  Home's soft edge on Featured and More apps alike, signed in and signed
  out (one hairline and a short lift, radius 20, `--one-card-edge`; an ink
  outline with a 2px foot from #7528 until 9 Dec 2026). Do not bring the
  sideways row back, or draw a featured app with a card of its own. One
  block of `public/css/app.css` ("THE
  SIGNED-IN HOME, VERSION H") draws it from `--home-h-*` tokens, in light
  and dark. More apps is one list wherever a page draws it
  (`features/home/more-list.tsx` `MoreList`, 15 Dec 2026): the Communities
  page's More communities is the same component, and the list carries the
  tokens it reads and its sort pill on its own scope (`[data-more-list]`),
  never a page's id, so change its head, sorts, paging, states or cards'
  look there, once. The Communities page keeps the rest of Communities to
  join (its heading and kinds) until their own turn; the signed-out Home wears version H too (above). From 768px the top bar is version H's full-width
  sky band (`--wip-nav-bg: #3090e1`) on every signed-in screen: the logotype,
  then the bell and the menu, and no search or New project (8 Dec 2026):
  search stays on Home and on the Communities page. Home opens on its
  **welcome hero** (18 Dec 2026, `features/home/hero.tsx`; app.css "THE
  SIGNED-IN HOME'S HERO"): the signed-out hero's sky, serif and pills
  (`gh-*`), with "Good afternoon, Jo", Home's search, and "🗳️ N votes waiting
  on you" before New project. One of the two is the sun pill (25 Dec 2026):
  the votes while any wait, else New project, which is white beside them.
  Beside the words is Get started (a serif heading with Hide, two white
  cards), else the newest change that went live in the viewer's apps, with
  how many did this week at its foot, else nothing and one column. The two
  columns start and end level, and the sky's own width sets them, not the
  window's (`@container home-sky`: the side menu takes 180px more open than
  folded): under 760px of it all this goes under the words and the newest
  change is one line. The greeting is one line on a computer (without the
  name when it would not fit), the Get started cards are 60px and never
  stretch, and the search shows a "Ctrl K" chip on a computer. The sky runs on behind Pinned apps, which
  are app icons with their names under them and no card: 104px columns,
  as many as fit, counted again when Home's width changes, two rows folded,
  from 768px (the stored layout keeps its four columns and is drawn in
  reading order, `HomeLayout.repack`), four
  columns and three rows on a phone; the side menu under it is see-through
  cream with the same rows, on H's ground (cream, its five washes and
  grain; #131318 and a night-blue bar in the dark), which every signed-in
  screen paints through `--home-washes` (app.css "THE TOP BAR AND THE MENU, VERSION H").
  On a project's page, every place of it and the running app too, the bar
  wears the project's colour (`data-project-color`, from
  `features/header/community-tint.ts`), darkened in the dark, and its
  logotype starts where the menu's words do.
  The phone keeps its two blue bars.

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

### The shell's dialogs

**The shell's dialogs present themselves through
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

### A loading placeholder stands still

What stands for content that is still loading does not move, on any screen:
no pulse and no shimmer. Draw it with `Skeleton` and `SkeletonGroup`
(`frontend/@/components/ui/skeleton.tsx`, whose header says why), or give a
hand-drawn one the class `loading-shape`. Motion is for something that is
running: the bot's dots, a step being built, a status dot.
`tests/screen-skeletons.test.js` holds the list.

### The loading placeholder of a page a link opens

- **A link shows the shape of its page from the first paint, and nothing else
  until that page is in.** `window.PagePlaceholder` (`frontend/src/head.html`)
  reads the address and names the page on `<html data-page-placeholder>`;
  `app.css` ("THE LOADING PLACEHOLDER OF THE PAGE A LINK OPENS") draws it from
  `features/page-placeholder/`: a thread, a topic's channel, the Workshop,
  the Hub, a running app, Settings and each of its pages, Messages,
  Communities, You, Challenges and Standings, a project's charter, and Needs
  you, every project's and one's own. The page takes it off as it draws
  itself, its own loading parts included, and App.js when the address turns
  out to lead somewhere else. A thread opened
  inside Homeroom gets the same shape from its host
  (`features/thread-host/thread-host.tsx`), with the title its row had.
- **Change one of these pages' layout and change its shape with it.** Compare
  the first paint with the loaded page at 390, 767, 768, 900 and 1280px, light
  and dark.
- **No shape where it would be a guess.** A project's Plan has none (its
  address is the Hub's where there is no plan), nor has History, somebody
  else's profile or a challenge's page. The address then draws what it drew.
- **Pages that are cards on their own ground share three elements**
  (`.page-ph-cards`): app.css says per page what each is. Add a page there
  before adding elements.
- **One element for a block, one picture for the lines in it.** Loading
  restyles every element about a hundred times, so a shape made of ordinary
  boxes makes the page arrive later. Measure before and after when you add
  to one.
- **Communities' cards are in the document already**, twelve to a group and
  hidden, one element each as plain markup, so that React does not walk
  through them on every page. The head script says how many this session last
  had (`lib/first-paint-reserve.ts` `saveCommunities`; two of each on a first
  visit), and the page then draws its own placeholders in their place, box for
  box (`features/communities/index.tsx`).
- **It says only what is known before anything has loaded:** the project's
  name, icon and colour, its description, whether its first version is still
  being made and the apps beside it, as this device keeps them for the person
  signed in (`features/workshop/community-scope.ts` `keptInfo`); a topic's
  handle, and the room its figures took here last (`lib/kept-room.ts`). The
  same goes for the first part of You, Challenges and Standings, which
  everything under it hangs from, and for whether Needs you had a vote
  (`features/workshop/needs-shape.ts`). The
  Hub's picture has the project's colour only where that list has the
  project. Somebody signed out never sees one.

### A part that stopped because of an error

**A part of the shell that throws says so where it was**
(`frontend/src/lib/island-boundary.tsx` catches it,
`frontend/src/lib/stopped-part.tsx` draws it). A page: "This page stopped
because of an error.", what Reload does, and Reload, in a root with the
page's own id. A region drawn through a portal: the same in one line, where
it has the room. A part that is not a page and that a person would miss: one
line at the foot of the screen (`features/shell/stopped-notice.tsx`). The
rest stay silent. A new island in `Shell.tsx` goes into one of the three
lists in `stopped-part.tsx`. The text says what happened and what the button
does; it reads no data and has its English beside it. Nothing reloads or
tries again by itself: a reload drops typed text and a running app.
`tests/island-boundary.test.js` holds it.

### The console is React — add a section the same way

**Every admin section renders from React.** `admin-console.js` is a chassis
(routing, the nav, `canWrite`/`_alert`/`_confirm`, the money helpers) and
`admin-topochain.js` is a router for the programme screens under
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

