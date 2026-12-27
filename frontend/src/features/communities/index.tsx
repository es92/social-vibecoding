/**
 * `#communities-screen` — the Communities tab's page (`#communities`).
 *
 * The communities you are in, in two groups: the ones you PINNED, in your
 * order, and the others you have JOINED. Each is a card that opens its hub.
 * Then Communities to join, the public communities you are not in.
 *
 * One Home (#6361) had retired the Communities screen and listed your
 * communities on Home, as Pinned communities with an All communities tile.
 * The tab came back on 18 Nov 2026, and they are its page's
 * again: Home keeps Pinned apps, Challenges and Communities to join.
 *
 * The page has no heading of its own: the header names it, as it names
 * every tab's page but Home (App.navigateToCommunities).
 *
 * ── What is on it ──────────────────────────────────────────────────────
 *
 *   Search (from 768px)  filters both groups by name. A phone has no field:
 *                        the two groups fit a screen or two.
 *   All communities      two cards above the groups (./all-cards.tsx, 1 Dec
 *                        2026): Needs you, which opens `#needs`, and All
 *                        workshop threads, which opens `#workshop` (the
 *                        Homeroom bot tab's page until the tab left the bars).
 *   Pinned               `home_community_pins` (services/home-pins.js), the
 *                        account's list. Edit lets each be unpinned, which
 *                        moves it to Joined when you are a member; a pin made
 *                        without joining simply goes.
 *   Joined               every community you are a member of that is not
 *                        pinned. While editing, each takes a + that pins it.
 *   New community        the create flow: the filled button beside the
 *                        search field, as New project is on Home.
 *   Communities to join  the public directory (../home/communities-to-join).
 *
 * THE COMMUNITY CARDS (./card.tsx, option A of 15 Dec 2026). A community
 * you pinned is a cover: its 16:9 picture (or its colour's wash) with its
 * icon on the band's lower-left corner, then its name, one line of facts
 * (its members and, from 768px, who was active this week) and, from
 * 768px, what it says it is (the pins' own picture, GET /api/me/home-pins;
 * the rest from GET /api/me/home-pins/activity). One you joined is the
 * compact card: from 768px the cover's head with the picture taken off,
 * its icon beside the same name and facts, as many across as the shared
 * card grid fits (up to four), like Communities to join; on a phone a row
 * of one list card, its name over its members and who was active, then
 * what went live (the members are the joined list's own count, the week
 * the same activity read's).
 *
 * ── The island rules it keeps ──────────────────────────────────────────
 *
 * Nothing in `public/js/**` writes inside this root, so the region may hold
 * state. Its FIRST render is the shipped document: `hidden`, with both
 * groups hidden and holding placeholders alone, since the pins and the joined
 * list are read after mount (../home/home-pins-store.ts). Screen visibility is the
 * shell's store (`#communities-screen` is in App.REACT_SCREEN_IDS) and the
 * root's `className` is a constant, so the class has exactly one owner.
 *
 * WHILE THAT FIRST READ IS ON ITS WAY (11 Dec 2026) the page drew its search
 * row alone, and then All communities, Pinned, Joined and Communities to
 * join arrived at once under it. Each now holds its place: Pinned and Joined
 * as many placeholders of their cards' own size as this device last saw
 * (home-pins-store.ts `holdHomePins`, counted after mount), All communities
 * its two cards, and Communities to join its own placeholders. A person in no
 * community is held nothing: no placeholder comes and goes for them. A device
 * that has not seen the page holds a few of each. The placeholders are still
 * (no shimmer), so there is nothing to stop for a person who asks for less
 * motion.
 *
 * A LINK TO THE PAGE SHOWS THEM FROM THE FIRST PAINT (27 Dec 2026), where it
 * drew Home's placeholder and then an empty page. The shipped document has
 * both groups at their full number of placeholders, hidden; the head script
 * (window.PagePlaceholder, ../../head.html) says how many this device last
 * saw, and app.css shows that many, with the headings and All communities'
 * two cards. This component then holds the same ones until the answer.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { SearchIcon } from '@/components/ui/icons';

import { communityNameOf } from '../../lib/app-face';
import { useMessages } from '../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { useMinWidth } from '../../lib/use-min-width';
import { useStoreState } from '../../lib/use-store-state';
import { useVisibility, useVisibilityHiddenClass } from '../../lib/visibility-store';
import {
  holdHomePins, homePinsActivityStore, homePinsHeldStore, homePinsStore, loadHomePinsActivity, refreshHomePins, setHomePin,
  type HomePin,
} from '../home/home-pins-store';
import { CommunitiesToJoin, readDirectory } from '../home/communities-to-join';
import type { GuestApp } from '../guest/guest-data';
import { SectionHeading } from '../home/panels/ui';
import { ActionTile, HEAD_ACTION, NeedsTile, PinTile } from '../home/pinned-communities';
import { matchesQuery, rankCommunities } from '../home/use-home-query';
import { WipCard, WipCta, WipHeadMore } from '../home/wip-kit';
import { CommunityCardSkeleton, CommunityPageCard, heldCardsHtml, type CardCommunity } from './card';
import { AllCommunitiesCards } from './all-cards';

/** A group drawn as community cards (./card.tsx): app.css `.cm-grid` lays them out. */
const CARDS = 'cm-grid';

/**
 * How many communities a group shows folded: three rows
 * of four, as Home's Pinned projects holds three rows. The group's label
 * unfolds the rest and folds them back (the kit's WipHeadMore).
 */
const FOLD_AT = 12;

/** What the shipped document holds in each group. */
const SHIPPED = { __html: heldCardsHtml(FOLD_AT) };
function ShippedCards({ group }: { group: 'pinned' | 'joined' }) {
  return <div className={CARDS} data-cm-grid={group} dangerouslySetInnerHTML={SHIPPED} />;
}

// The router's door (App.navigateToCommunities): each visit reads the pins,
// the joined list and the votes waiting again, so a community joined or a
// vote cast elsewhere is on the page without a reload. Signed out it reads
// nothing.
if (typeof window !== 'undefined') {
  const host = window as unknown as { UsernodeReact?: Record<string, unknown> };
  (host.UsernodeReact ||= {}).communities = {
    open() { void refreshHomePins(); },
  };
}

export function CommunitiesScreen() {
  const t = useMessages('communities');
  const th = useMessages('home');
  const screenRef = useRef<HTMLElement | null>(null);
  useVisibilityHiddenClass(screenRef, 'communities-screen', false);
  const shown = useVisibility('communities-screen', false);
  const state = useStoreState(homePinsStore);
  // The places held while the first read is on its way (see the header):
  // counted after mount, so the first render is the shipped one.
  const held = useStoreState(homePinsHeldStore);
  useEffect(() => { if (shown && !state.ready) void holdHomePins(); }, [shown, state.ready]);
  const holding = !state.ready && held.known && held.pinned + held.joined > 0;
  const heldPinned = holding ? Math.min(held.pinned, FOLD_AT) : 0;
  const heldJoined = holding ? Math.min(held.joined, FOLD_AT) : 0;
  // Before that, the shipped document: all the page ever holds (SHIPPED), in
  // groups that are hidden, for app.css to show some of (see the header).
  const shipped = !state.ready && !held.known;
  useIsomorphicLayoutEffect(() => {
    if (!shipped) (window as any).PagePlaceholder?.drop?.('communities');
  }, [shipped]);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  // Standard (WIP): which groups are unfolded past their first rows.
  const [open, setOpen] = useState<{ pinned: boolean; joined: boolean }>({ pinned: false, joined: false });
  // Under 480px the field beside New community has about 180px, and its
  // words were cut mid-word ("Search your commur"): a phone says "Search"
  // (phone review, 23 Nov 2026). The prerender is the narrow one.
  const roomySearch = useMinWidth(480);
  // What a card says beyond its name (a pin's, and a joined community's
  // week), read only where a card is drawn. Until it lands a joined card
  // says what the joined list knows, its members, and its week's lines
  // then appear under them.
  const activity = useStoreState(homePinsActivityStore);
  const pinKey = state.pins.map((p) => p.slug).join(',');
  const joinedKey = state.joined.map((c) => c.slug).join(',');
  useEffect(() => {
    if (shown && state.ready && (pinKey || joinedKey)) void loadHomePinsActivity();
  }, [shown, state.ready, pinKey, joinedKey]);
  // The joined list's member counts: the compact card's second line, and a
  // pinned card's while its activity is on its way.
  const joinedMembers = useMemo(() => new Map(state.joined.map((c) => [c.slug, c.member_count])), [state.joined]);
  const pinCard = (pin: HomePin): CardCommunity => {
    const week = activity.bySlug[pin.slug];
    return {
      slug: pin.slug,
      name: pin.name,
      iconUrl: pin.iconUrl,
      iconEmoji: pin.iconEmoji,
      iconColor: pin.iconColor,
      pictureUrl: pin.illustrationUrl,
      pictureDarkUrl: pin.illustrationDarkUrl,
      members: week ? week.members : joinedMembers.get(pin.slug),
      description: week?.description,
      activeWeek: week?.activeWeek,
      liveWeek: week?.liveWeek,
    };
  };
  // Leaving the page ends an edit and a search: it opens as it was first seen.
  useEffect(() => { if (!shown) { setEditing(false); setQuery(''); setOpen({ pinned: false, joined: false }); } }, [shown]);
  const q = query.trim();
  // Every community there is to join is listed here too, under
  // Joined, as Home lists them (the same section, ../home/communities-to-join).
  // Read when the page is first shown; `readDirectory` answers a later visit
  // from the read already made.
  const [directoryRead, setDirectory] = useState<GuestApp[] | null>(null);
  // Not listed until the pins' read says who is already in which community:
  // held before it, the section draws its own placeholders.
  const directory = state.ready ? directoryRead : null;
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  useEffect(() => {
    if (!shown) return undefined;
    let live = true;
    setDirectoryFailed(false);
    void readDirectory(directoryAttempt > 0).then((list) => {
      if (!live) return;
      if (list) setDirectory(list);
      else { setDirectory(null); setDirectoryFailed(true); }
    });
    return () => { live = false; };
  }, [shown, directoryAttempt]);
  const mine = useMemo(() => new Set([...state.joined.map((c) => c.slug), ...state.pins.map((p) => p.slug)]), [state.joined, state.pins]);
  useEffect(() => { if (q) setEditing(false); }, [q]);
  // The directory answered and none of the communities to join match the words.
  const noneToJoin = !!directory && !directory.some((a) => !mine.has(a.slug) && matchesQuery(q, a.name, a.community_name, a.slug, a.description));

  // Each group is ranked on its own: a community named what was typed leads
  // its group (#7021), the way Home's search ranks yours.
  const pinned = useMemo(() => rankCommunities(state.pins, q), [state.pins, q]);
  const joined = useMemo(() => {
    const on = new Set(state.pins.map((p) => p.slug));
    const rows = state.joined
      .filter((c) => !on.has(c.slug))
      .map((c) => ({
        slug: c.slug, name: communityNameOf(c), iconUrl: c.icon_url || null, iconEmoji: c.icon_emoji || null, iconColor: c.icon_color || null,
        members: c.member_count,
      }));
    return rankCommunities(rows, q);
  }, [state.joined, state.pins, q]);
  /** A joined community as its compact card draws it: its week, once the activity read has it. */
  const joinedCard = (c: (typeof joined)[number]): CardCommunity => {
    const week = activity.bySlug[c.slug];
    return week ? { ...c, activeWeek: week.activeWeek, liveWeek: week.liveWeek } : c;
  };
  /** A joined community as the pin a + makes of it. */
  const pinOf = ({ members: _members, ...c }: (typeof joined)[number]) => ({ ...c, member: true } as HomePin);
  const say = (name: string) => ({
    pinned: th('home:communities.pinned', { community: name }),
    unpinned: th('home:communities.unpinned', { community: name }),
    failed: (reason: string) => th('home:communities.failed', { reason }),
  });
  // Read after mount only (state.ready), so the prerender and the first
  // client render agree: both draw the groups hidden.
  const win = typeof window !== 'undefined' ? (window as any) : null;
  const offerCreate = state.ready && !win?.App?.user?.privateMember;
  const createOn = offerCreate && !!win?.Home?.canCreate?.();
  const locked = th('home:communities.newLocked', { hint: th('home:create.disabledHint') });
  const create = () => { (window as any).App?.showCreateModal?.(); };
  // Folded, a group shows its first rows; a search or an edit shows all of it.
  const folds = !q && !editing;
  const pinnedShown = folds && !open.pinned ? pinned.slice(0, FOLD_AT) : pinned;
  const joinedShown = folds && !open.joined ? joined.slice(0, FOLD_AT) : joined;
  /** A group's label: the way to all of it while some are held back, and back again once they are out. */
  const groupLabel = (key: 'pinned' | 'joined', words: string, count: number) => {
    if (!folds || count <= FOLD_AT) return words;
    return open[key] ? (
      <WipHeadMore id={`communities-${key}-less`} direction="up" expanded label={t('communities:page.showLess')} pill={t('communities:page.showLess')} onClick={() => setOpen((o) => ({ ...o, [key]: false }))}>
        {words}
      </WipHeadMore>
    ) : (
      <WipHeadMore id={`communities-${key}-all`} direction="down" expanded={false} label={t('communities:page.showAll', { count })} pill={t('communities:page.showAll', { count })} onClick={() => setOpen((o) => ({ ...o, [key]: true }))}>
        {words}
      </WipHeadMore>
    );
  };
  const total = state.pins.length + state.joined.filter((c) => !state.pins.some((p) => p.slug === c.slug)).length;
  const showPinned = state.ready && pinned.length > 0;
  const showJoined = state.ready && joined.length > 0;
  // One Edit, on the first group there is: with nothing pinned yet it rides
  // Joined, so the first pin can be made from here.
  const canEdit = state.ready && total > 0 && !q;
  const editOn: 'pinned' | 'joined' | null = !canEdit ? null : state.pins.length ? 'pinned' : 'joined';
  const edit = (
    <button
      type="button"
      id="communities-edit"
      className={HEAD_ACTION}
      aria-label={editing ? th('home:edit.done') : t('communities:page.editLabel')}
      aria-pressed={editing}
      onClick={() => setEditing((on) => !on)}
    >
      <span className="whitespace-nowrap">{editing ? th('home:edit.done') : th('home:edit.start')}</span>
    </button>
  );

  // The first held group's heading is as tall as it will be with Edit in it.
  const heldEdit = (
    <span className={`${HEAD_ACTION} invisible`} aria-hidden="true" data-communities-held-edit="">
      <span className="whitespace-nowrap">{th('home:edit.start')}</span>
    </span>
  );
  // (The shipped document's: app.css.)
  const heldEditOn: 'pinned' | 'joined' | null = !holding ? null : heldPinned ? 'pinned' : 'joined';
  return (
    <main ref={screenRef} id="communities-screen" className="hidden flex-1 overflow-y-auto platform-safe-scroll" data-page-bounce="">
      {/* `platform-safe-scroll` (phone review S15, 23 Nov 2026): the page's
          foot clears the tab bar and the Resume strip above it, as every
          other page's does; without it the last rows ran under both. */}
      <div id="communities-body" className="home-column communities-page" data-editing={editing ? '' : undefined}>
        {/* The search row: the field, and New community as the page's one
            filled action at the row's end, as New project is on Home. */}
        <div className="communities-top" data-held-new={shipped || holding ? th('home:communities.new') : undefined}>
          <div className="relative communities-search">
            <SearchIcon
              className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none dark:text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="communities-search-input"
              type="search"
              autoComplete="off"
              value={query}
              placeholder={roomySearch ? t('communities:page.search.placeholder') : t('communities:page.search.placeholderShort')}
              aria-label={t('communities:page.search.label')}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 ps-9 pe-9 py-2 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:border-violet-400 dark:focus:border-violet-600"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Escape' && query) { event.preventDefault(); setQuery(''); } }}
            />
            {/* Home's search row, here too (phone review, 23 Nov 2026): a ×
                empties the field, and while there are words in it New
                community gives the field its place (app.css). */}
            <button
              type="button"
              id="communities-search-clear"
              className={`${query ? 'flex' : 'hidden'} absolute end-2 top-1/2 -translate-y-1/2 w-5 h-5 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-500/10 text-base leading-none dark:text-zinc-400 un-touch-target`}
              title={t('communities:page.search.clear')}
              aria-label={t('communities:page.search.clear')}
              onClick={(event) => { setQuery(''); (event.currentTarget.previousElementSibling as HTMLInputElement | null)?.focus(); }}
            >
              &times;
            </button>
          </div>
          {offerCreate ? (
            <WipCta
              id="communities-new-top"
              data-create-enabled={String(createOn)}
              title={createOn ? th('home:communities.newTip') : locked}
              aria-label={createOn ? undefined : locked}
              onClick={create}
            >
              {th('home:communities.new')}
            </WipCta>
          ) : null}
        </div>

        {/* ALL COMMUNITIES (1 Dec 2026, ./all-cards.tsx): Needs you and All
            workshop threads, every community at once, above Pinned. */}
        <AllCommunitiesCards shown={shown} ready={state.ready || holding} />
        {holding ? <p className="sr-only" role="status" data-communities-holding="">{t('communities:page.loading')}</p> : null}

        <section id="communities-pinned-section" className="px-3" hidden={shipped || (!showPinned && !heldPinned)}>
          <SectionHeading action={editOn === 'pinned' ? edit : heldEditOn === 'pinned' ? heldEdit : null}>
            {groupLabel('pinned', t('communities:page.pinned'), pinned.length)}
          </SectionHeading>
          <WipCard>
            {shipped ? <ShippedCards group="pinned" /> : null}
            {shipped ? null : <div className={CARDS} data-cm-grid="pinned">
              {pinnedShown.map((pin) => (
                <CommunityPageCard
                  key={pin.slug}
                  community={pinCard(pin)}
                  votes={state.owed[pin.slug] || 0}
                  editing={editing}
                  voteTag
                  onUnpin={() => { void setHomePin(pin, false, say(pin.name)); }}
                />
              ))}
              {Array.from({ length: heldPinned }, (_, i) => <CommunityCardSkeleton key={i} />)}
            </div>}
          </WipCard>
        </section>

        <section id="communities-joined-section" className="px-3" hidden={shipped || (!showJoined && !heldJoined)}>
          <SectionHeading action={editOn === 'joined' ? edit : heldEditOn === 'joined' ? heldEdit : null}>
            {groupLabel('joined', t('communities:page.joined'), joined.length)}
          </SectionHeading>
          {/* Compact cards stand on the page, as the pinned ones do: no group card round them. */}
          <WipCard on={false}>
            {shipped ? <ShippedCards group="joined" /> : null}
            {shipped ? null : <div className={CARDS} data-cm-grid="joined">
              {joinedShown.map((c) => (
                <CommunityPageCard
                  key={c.slug}
                  community={joinedCard(c)}
                  votes={state.owed[c.slug] || 0}
                  editing={false}
                  compact
                  voteTag
                  onPin={editing ? () => { void setHomePin(pinOf(c), true, say(c.name)); } : undefined}
                />
              ))}
              {Array.from({ length: heldJoined }, (_, i) => <CommunityCardSkeleton key={i} compact />)}
            </div>}
          </WipCard>
        </section>

        {state.ready && q && !pinned.length && !joined.length ? (
          <p id="communities-no-match" className="communities-note" role="status">{t('communities:page.noMatch', { query: q })}</p>
        ) : null}
        {/* A search with nothing on the page is not a bare line (phone
            review, 23 Nov 2026): Home's search looks through the public
            communities to join as well, so the words can go there. This page
            lists those communities too, so it is offered only once they have
            answered with no match either. */}
        {state.ready && q && !pinned.length && !joined.length && noneToJoin ? (
          <div className="flex justify-center px-3 pt-2 pb-6" data-communities-search-to-join="">
            <Button
              type="button"
              layout="iconRow"
              variant="pill"
              size="sm"
              className="min-h-11 px-5 py-0 un-touch-target"
              onClick={() => { (window as any).Home?.searchFor?.(q); }}
            >
              <SearchIcon className="w-4 h-4" aria-hidden="true" />
              {t('communities:page.search.toJoin')}
            </Button>
          </div>
        ) : null}
        {/* "Not in a community yet" only from an answer that says so: a read
            with no answer and nothing saved on this phone says what will
            happen instead (the native-offline proposal, 18 Nov 2026). */}
        {state.ready && !q && total === 0 && !state.failed ? (
          <p id="communities-empty" className="communities-note">{t('communities:page.empty')}</p>
        ) : null}
        {state.ready && !q && total === 0 && state.failed ? (
          <p id="communities-not-saved" className="communities-note" role="status">{t('communities:page.notSaved')}</p>
        ) : null}

        {/* Held too while the pins are read: its own placeholders. */}
        {state.ready || holding ? (
          <CommunitiesToJoin
            apps={directory}
            failed={state.ready && directoryFailed}
            exclude={mine}
            signedIn
            query={q}
            ids={{ section: 'communities-all-section', featured: 'communities-all-featured-label' }}
            onRetry={() => { setDirectory(null); setDirectoryAttempt((n) => n + 1); }}
          />
        ) : null}
      </div>
    </main>
  );
}
