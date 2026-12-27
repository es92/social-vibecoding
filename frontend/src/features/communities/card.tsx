/**
 * A COMMUNITY'S CARD ("New, lighter", approved 20 Nov 2026), wherever a
 * community is drawn as a card: Featured and Communities to join on Home,
 * the Communities page and the visitor's landing
 * (../guest/guest-discover.tsx `Card`). The Communities page's own Pinned
 * and Joined are drawn from its parts, their own way (THE COMMUNITIES
 * PAGE'S OWN CARDS, below).
 *
 *   picture   first, edge to edge, 16:9, cover, not shaded: the picture its
 *             group chose (its dark twin in the dark theme).
 *   icon      the community's own icon (its image, else its emoji or initial
 *             on a white tile), standing mostly below the picture with its
 *             top over the picture's lower edge, on a thin light outline.
 *   beside it the name over how many members, in words.
 *   then      what it says it is, two lines at most, and this week, in
 *             words at every width (phone review S3, 23 Nov 2026): "33
 *             active · 5 changes live this week", "6 active this week", or
 *             nothing when both are zero. A line too long for its card wraps
 *             between the two parts. It stands at the card's foot, so every
 *             card of a row has it on the same line.
 *   Template  a template's card (an app a group starts its own from; the
 *             directory's `template: true`) wears "Template" over its
 *             picture, in New's place, and says "38 communities" where
 *             another card says its members; its use is counted across
 *             those communities (CardCommunity `template`).
 *   Discover  the directory's cards (../guest/guest-discover.tsx `Card`:
 *             Featured and More apps on both Homes, and the Communities
 *             page's lists) say who built it in place of what went live
 *             (Featured 14 Dec 2026, More apps 15 Dec 2026): under its use,
 *             up to three small drawn faces and "39 collaborators"
 *             (CommunityWeek `collaborators`).
 *
 * THE CARD WITH NO PICTURE (decided 23 Nov 2026, phone review #39, #66,
 * #134, S10) draws its ICON AS THE PICTURE: the band shows the icon large
 * and centred (64px, 16px corners, a soft shadow; an emoji or initial on a
 * white tile) on a soft wash of the icon's main colour, or of one of the
 * brand's tints, chosen from the slug, where the icon has little colour or
 * is an emoji or a letter (lib/community-color.ts `useIconMainColor`,
 * `bandWash`). Nothing is beside the name then: it starts at the card's
 * left edge, the members under it, and the rest as above. A picture that
 * does not load falls back to this card. No stock background is drawn on
 * any card.
 *
 * ONE SHAPE, PICTURE OR NOT (option G, 15 Dec 2026; CommunityCardContent
 * `mark`): the directory's cards on both Homes, Featured and More apps, draw
 * a card with no picture as one with a picture. The band keeps its wash and
 * draws the icon a second time as its mark, large and faint, turned a
 * little and bleeding off the band's end edge, for the eye alone; the icon
 * stands on the band's lower corner beside the name, as it does on a
 * picture; and the name, the members, what it says it is and the foot sit
 * where a picture card's do. A picture that does not load falls back to
 * this shape there. The Communities page's own cards and its Featured keep
 * the card with no picture above.
 *
 * THE COMPACT CARD is the same card with its picture taken off: the icon
 * smaller beside the name, and under the name its week in two plain lines
 * (the Communities page's Joined; approved 23 Nov 2026, "F, without the
 * little people icons"): "34 members, 6 active this week" in grey, then
 * "6 changes live this week" after a tick in the link's blue. A quiet
 * community is "16 members" alone, and the second line is drawn only when
 * something went live. No faces, no description. A narrow card wraps the
 * first line between its two facts, never inside one.
 *
 * THE COMMUNITIES PAGE'S OWN CARDS (option A, approved 15 Dec 2026), its
 * Pinned and Joined (CommunityPageCard); Featured, Communities to join and
 * the visitor's landing keep the card above.
 *
 *   a pin     a COVER (CommunityCoverContent): its picture first, edge to
 *             edge and 16:9, and its icon always on the band's lower-left
 *             corner, inside it, on a white outline (the card's ground in
 *             the dark). With no picture, or one that does not load, the
 *             band is the wash above and the icon is drawn a second time
 *             as its mark: large, faint, turned a little, bleeding off the
 *             band's right edge, for the eye alone. Under the band every
 *             line starts on one left edge: the name (the votes waiting on
 *             you a tag at its row's end, the row as tall with or without
 *             one), then one line of facts, "293 members, 11 active this
 *             week" (the members alone for a quiet week, and on a phone),
 *             then what it says it is on one line, when it says anything.
 *             What went live is not drawn on it.
 *   a joined  the same head with the picture taken off: from 768px the icon
 *             beside the same name row and facts (which a narrow row
 *             wraps between its two facts, never inside one), no chevron,
 *             nothing about what went live; on a phone a row of one list
 *             card, its icon, its name over its week and a chevron (the
 *             compact card, above).
 *
 * Everything here is markup with fixed class names; the sizes, inks, edges
 * and corners are app.css's (`.cm-card`, "A COMMUNITY'S CARD"), read from
 * `--cm-*` tokens each look sets, so a look draws the same card in its own
 * colours. The root (a link, or an article with a stretched link) is the
 * caller's, so each place keeps its own ids, `data-*` and behaviour.
 */
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';

import { CheckIcon, HeartIcon, PlusIcon } from '@/components/ui/icons';
import { StateTag } from '@/components/ui/state-tag';

import { communityNameOf } from '../../lib/app-face';
import { bandWash, useIconMainColor } from '../../lib/community-color';
import { RichMessage, useMessages } from '../../lib/i18n/react';
import { useIsomorphicLayoutEffect } from '../../lib/legacy-dom';
import { useMinWidth } from '../../lib/use-min-width';
import { capCount } from '../../lib/count-cap';
import { sizedPicture } from '../apps/app-card.js';
import { shownCardHearts, shownPlays } from '../popularity/popularity';
import { AppIconContent, appIconKind } from '../apps/app-card-view';
import {
  CORNER, CORNER_PIN, CORNER_UNPIN, MinusGlyph, VOTES, WIGGLE, openHub,
} from '../home/pinned-communities';
import { WIDTH } from '../../lib/layout';

/** What a card draws of a community. A number left out says nothing. */
export interface CardCommunity {
  slug: string;
  name: string;
  iconUrl?: string | null;
  iconEmoji?: string | null;
  /** The colour dapp.json sets beside the icon, if any: the band's wash when there is no picture. */
  iconColor?: string | null;
  /** The picture its group chose for its card, and that picture's dark twin. */
  pictureUrl?: string | null;
  pictureDarkUrl?: string | null;
  members?: number | null;
  /** What it says it is (dapp.json's description). */
  description?: string | null;
  /** People who took part in the last seven days, and changes that went live in them. */
  activeWeek?: number | null;
  liveWeek?: number | null;
  /**
   * How many times its app was played or opened, one per person per day, and
   * how many accounts gave it a heart (../popularity/popularity.ts). `played`:
   * the app is a game, so the count is plays; anything else is opened.
   */
  plays?: number | null;
  hearts?: number | null;
  played?: boolean;
  /**
   * How many people built it: the public directory's contributors, counted
   * (src/services/contributors.js: its creator, accepted builders and the
   * authors of merged changes). The directory's cards say it.
   */
  collaborators?: number | null;
  /**
   * A TEMPLATE: an app that presents itself as something a group starts its
   * own from (the directory's `template: true`). Its card says how many
   * communities made their own from it (`communities`) where another card
   * says how many members it has, and its use is counted across all of them
   * (communityFromDirectory). The "Template" tag over its picture is the
   * caller's (../templates/template-ui.tsx). Zero communities says nothing:
   * the card reads as any other, under its tag.
   */
  template?: boolean;
  communities?: number | null;
}

const count = (n: number | null | undefined) => Math.max(0, Math.floor(Number(n) || 0));

/**
 * The width a card's picture is asked for (request #7165, point 5): a phone's
 * card is at most about 170px wide, so 512 is sharp at 3x; a wide screen's
 * first row can be several hundred, so it takes the next size up. Read when
 * the card draws: cards come from data loaded after the first render.
 */
function cardPictureWidth(): number {
  return typeof window !== 'undefined' && window.innerWidth >= WIDTH.desktop ? 1024 : 512;
}

/** What goes over a picture: drawn as it is, or asked whether the picture itself is shown (a preview loop plays only over one). */
export type PictureOverlay = ReactNode | ((picture: boolean) => ReactNode);

/**
 * The card's picture, or, where it has none or it does not load, its wash
 * with the icon on it: in its middle, as the picture (the card with no
 * picture, in the header), or, with `mark`, again as the band's faint mark,
 * for a card whose icon stands on the band's corner either way (ONE SHAPE,
 * PICTURE OR NOT, in the header).
 * `attrs` and `children` are the caller's: the hooks a card-to-page morph
 * finds, a "New" pill, a preview loop that plays over the picture. `face`
 * is drawn on the band's icon (a count, the edit discs) and `faceClass`
 * moves it, as they are on the small icon of a card with a picture;
 * `onPicture` hears whether the picture is the one shown. `mark`: the
 * Communities page's cover, whose icon stands on the band's corner either
 * way (the caller's `children`), so a band with no picture draws the icon
 * again as its faint mark instead of in its middle.
 */
export function CommunityPicture({ community, eager = false, attrs, children, face, faceClass, onPicture, mark = false }: {
  community: CardCommunity;
  eager?: boolean;
  attrs?: Record<string, string | undefined>;
  children?: PictureOverlay;
  face?: ReactNode;
  faceClass?: string;
  onPicture?: (picture: boolean) => void;
  mark?: boolean;
}) {
  // Asked for at the card's size, not the whole stored file (up to 1 MB).
  const width = cardPictureWidth();
  const url = sizedPicture(community.pictureUrl, width) as string | null | undefined;
  const dark = sizedPicture(community.pictureDarkUrl, width) as string | null | undefined;
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url, dark]);
  const picture = !!url && !failed;
  useEffect(() => { onPicture?.(picture); }, [picture]); // eslint-disable-line react-hooks/exhaustive-deps
  // The icon's colour is read only where it is drawn: a card with a picture asks for nothing.
  const main = useIconMainColor(picture ? null : { color: community.iconColor, iconUrl: community.iconUrl, iconEmoji: community.iconEmoji, key: community.slug });
  const wash = picture ? null : bandWash(community.slug, main);
  return (
    <span className="cm-card-pic" {...wash?.attrs} style={wash?.style as CSSProperties | undefined} {...attrs}>
      {picture ? (
        <>
          <img
            src={url!}
            alt=""
            loading={eager ? 'eager' : 'lazy'}
            decoding={eager ? undefined : 'async'}
            draggable={false}
            onError={() => setFailed(true)}
            className={dark ? 'cm-card-img dark:hidden' : 'cm-card-img'}
          />
          {dark ? (
            <img src={dark} alt="" loading={eager ? 'eager' : 'lazy'} decoding={eager ? undefined : 'async'} draggable={false} onError={() => setFailed(true)} className="cm-card-img hidden dark:block" />
          ) : null}
        </>
      ) : mark ? (
        <CommunityIcon community={community} eager={eager} mark />
      ) : (
        <span className={faceClass ? `cm-band-face ${faceClass}` : 'cm-band-face'}>
          <CommunityIcon community={community} eager={eager} band />
          {face}
        </span>
      )}
      {typeof children === 'function' ? children(picture) : children}
    </span>
  );
}

/**
 * The community's own icon: its image, else its emoji or its initial on a
 * white tile. `band`: the large one a card with no picture draws as its
 * picture. `mark`: the faint one a band or cover with no picture draws across
 * its end edge, for the eye alone (the header's ONE SHAPE, PICTURE OR NOT, and
 * THE COMMUNITIES PAGE'S OWN CARDS).
 */
export function CommunityIcon({ community, eager = false, band = false, mark = false }: { community: CardCommunity; eager?: boolean; band?: boolean; mark?: boolean }) {
  const app = { slug: community.slug, name: community.name, icon_url: community.iconUrl || null, icon_emoji: community.iconEmoji || null };
  return (
    <span className={mark ? 'cm-band-mark' : band ? 'cm-band-icon' : 'cm-card-icon'} data-icon={appIconKind(app)} aria-hidden="true">
      <AppIconContent app={app} eager={eager} />
    </span>
  );
}

/**
 * The drawn faces on Featured's collaborators line: the illustrated
 * portraits Homeroom already ships (public/brand/groups, flat colour on a
 * blue ground, the ones ../home/open-apps.tsx PeopleBox draws). Pictures,
 * not the people who built it, so they say nothing a screen reader needs:
 * the words beside them carry the count.
 */
export const CREW_FACES = ['f1', 'm3', 'f3', 'm4', 'f4'] as const;

/**
 * The faces a card's collaborators line draws: one for each collaborator, three
 * at most, taken in turn from a place its slug picks, so the cards of a row do
 * not all wear the same three.
 */
export function crewFaces(key: string, collaborators: number): string[] {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const shown = Math.min(3, count(collaborators));
  return Array.from({ length: shown }, (_, i) => CREW_FACES[(hash + i) % CREW_FACES.length]);
}

/**
 * The line at the card's foot, in words at every width (phone review S3, 23
 * Nov 2026: a glyph and a bare number needed a legend). This week: "33
 * active", a dot, "5 changes live this week" in the link's blue; "6 active
 * this week" alone when nothing went live; nothing at all for a quiet week.
 *
 * HEARTS AND PLAYS lead it where a card has them (../popularity/): a red
 * heart and how many accounts gave one (the one glyph on the line: a heart
 * beside a number needs no legend, and a screen reader is given the words),
 * then "6,930 plays", or "opens" for an app that is not a game. The plays
 * stand where "33 active" stood, so a card says one thing about use, not
 * two: "58 · 6,930 plays · 5 changes live this week". Any play is shown
 * (shownPlays, 17 Dec 2026), so cards side by side say the same thing about
 * use; only an app with no plays yet keeps its active count. Hearts start at
 * ten (shownCardHearts).
 *
 * THE DIRECTORY'S CARDS SAY WHO BUILT IT (Featured's 14 Dec 2026, More
 * apps' 15 Dec 2026): `collaborators` takes the place of what went live. The
 * line keeps what it says about use ("985 plays", or "6 active this week"),
 * and a line of its own under it draws up to three small overlapping faces
 * (CREW_FACES) and the count in the card's ink: "39 collaborators", or "1
 * collaborator so far". Zero says nothing.
 *
 * A line too long for its card wraps between its parts, and the dot is
 * drawn before each part where a wrapped line's first one is cut off
 * (app.css), so no line starts with it.
 */
export function CommunityWeek({ active, live, plays, hearts, played = true, collaborators, faceKey = '' }: {
  active?: number | null;
  live?: number | null;
  plays?: number | null;
  hearts?: number | null;
  played?: boolean;
  /**
   * How many people built it, on the directory's cards (Featured and More
   * apps), in place of what went live. Left out on the Communities page's
   * own cards, which say what went live as before.
   */
  collaborators?: number | null;
  /** What picks the collaborators line's faces: the community's slug. */
  faceKey?: string;
}) {
  const t = useMessages('home');
  const crew = collaborators === undefined ? null : count(collaborators);
  const p = shownPlays(plays);
  const h = shownCardHearts(hearts);
  const a = p ? 0 : count(active);
  const l = crew === null ? count(live) : 0;
  if (!a && !l && !p && !h && !crew) return null;
  const people = a ? t(l ? 'home:communities.activeShort' : 'home:communities.activeWeek', { count: a, formatted: a.toLocaleString() }) : null;
  const uses = p
    ? played
      ? t('home:communities.plays', { count: p, formatted: p.toLocaleString() })
      : t('home:communities.opens', { count: p, formatted: p.toLocaleString() })
    : null;
  const changes = l ? t('home:communities.liveThisWeek', { count: l, formatted: l.toLocaleString() }) : null;
  return (
    <span className="cm-card-week" data-cm-week="">
      {a || l || p || h ? (
        <span className="cm-week-in">
          {h ? (
            <span className="inline-flex items-center gap-1" data-cm-hearts={String(h)}>
              <HeartIcon className="h-[13px] w-[13px] shrink-0 fill-current text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <b className="font-semibold text-[color:var(--cm-ink)]" aria-hidden="true">{h.toLocaleString()}</b>
              <span className="sr-only">{t('home:communities.hearts', { count: h, formatted: h.toLocaleString() })}</span>
            </span>
          ) : null}
          {uses ? <span data-cm-plays={String(p)}>{uses}</span> : null}
          {people ? <span>{people}</span> : null}
          {changes ? <span className="cm-week-live">{changes}</span> : null}
        </span>
      ) : null}
      {crew ? <CommunityCrew collaborators={crew} faceKey={faceKey} /> : null}
    </span>
  );
}

/**
 * The collaborators line on its own: up to three small drawn faces
 * (crewFaces) and "39 collaborators", or "1 collaborator so far". The
 * directory's cards draw it under their week (CommunityWeek), and the
 * signed-out Home's Discover more shared apps cards at their foot
 * (../guest/shared-apps.tsx). Zero draws nothing.
 */
export function CommunityCrew({ collaborators, faceKey = '' }: { collaborators: number | null | undefined; faceKey?: string }) {
  const t = useMessages('home');
  const crew = count(collaborators);
  if (!crew) return null;
  return (
    <span className="cm-card-crew" data-cm-crew={String(crew)}>
      <span className="cm-crew-faces" aria-hidden="true">
        {crewFaces(faceKey, crew).map((f) => (
          <img key={f} className="cm-crew-face" src={`/brand/groups/avatar-${f}.webp`} alt="" width={20} height={20} decoding="async" draggable={false} />
        ))}
      </span>
      <span className="cm-crew-count">{t('home:communities.collaborators', { count: crew, formatted: crew.toLocaleString() })}</span>
    </span>
  );
}

/**
 * The name over how many members, beside the icon (or alone, on a card with
 * no picture). `name` replaces the plain name (a card whose name is its
 * link). `active`: the members line says who was active this week too (the
 * compact card's and the cover's); `live`: a second line says what went
 * live (the compact card's on a phone). See the header. A zero says nothing.
 */
function CardId({ community, name, active: sayActive = false, live: sayLive = false }: { community: CardCommunity; name?: ReactNode; active?: boolean; live?: boolean }) {
  const t = useMessages('home');
  const members = count(community.members);
  const active = sayActive ? count(community.activeWeek) : 0;
  const live = sayLive ? count(community.liveWeek) : 0;
  const membersText = t('home:communities.members', { count: members, formatted: members.toLocaleString() });
  // A template says how many communities use it, where a card says its members.
  const communities = community.template ? count(community.communities) : 0;
  return (
    <span className="cm-card-id">
      {name ?? <span className="cm-card-name">{community.name}</span>}
      {communities ? (
        <span className="cm-card-members" data-cm-members="" data-cm-communities={String(communities)}>
          {t('home:communities.templateCommunities', { count: communities, formatted: communities.toLocaleString() })}
        </span>
      ) : members ? (
        <span className="cm-card-members" data-cm-members="">
          {active ? (
            <RichMessage
              id="home:communities.compactMembersActive"
              values={{ count: active, formatted: active.toLocaleString(), members: membersText }}
              components={[<span className="cm-card-fact" />, <span className="cm-card-fact" />]}
            />
          ) : membersText}
        </span>
      ) : null}
      {live ? (
        <span className="cm-card-live" data-cm-live="">
          <CheckIcon className="cm-card-live-tick" aria-hidden="true" />
          <span className="cm-card-fact">{t('home:communities.compactLive', { count: live, formatted: live.toLocaleString() })}</span>
        </span>
      ) : null}
    </span>
  );
}

/**
 * The big card's insides, inside the caller's root (`.cm-card`). `face` is
 * drawn on the icon (a count, the edit discs) and `faceClass` moves it (the
 * edit wiggle): the small icon under a picture, or the band's icon on a
 * card with no picture, which has nothing beside its name. `picture` goes
 * over the picture.
 *
 * `mark` (the directory's cards, option G of 15 Dec 2026; the header's ONE
 * SHAPE, PICTURE OR NOT): a card with no picture is drawn as one with a
 * picture, the small icon beside the name and `face` on it, and its band
 * draws the icon again as its mark. The band carries `data-cm-mark` for
 * app.css, which sizes the mark to the band.
 */
export function CommunityCardContent({ community, eager = false, name, face, faceClass, picture, pictureAttrs, aboutAttrs, collaborators = false, mark = false }: {
  community: CardCommunity;
  eager?: boolean;
  name?: ReactNode;
  face?: ReactNode;
  faceClass?: string;
  picture?: PictureOverlay;
  pictureAttrs?: Record<string, string | undefined>;
  /** Hooks on the sentence (a card on Discover keeps its `data-guest-card-about`). */
  aboutAttrs?: Record<string, string | undefined>;
  /** The directory's cards: who built it in place of what went live (CommunityWeek `collaborators`). */
  collaborators?: boolean;
  /** One shape, picture or not: the icon beside the name either way, and the band's mark where there is no picture. */
  mark?: boolean;
}) {
  const about = (community.description || '').trim();
  // Whether the picture is shown: it can stop being, when it does not load.
  const [shown, setShown] = useState(!!community.pictureUrl);
  // The small icon stands beside the name over a picture, and over a mark.
  const beside = shown || mark;
  return (
    <>
      <CommunityPicture
        community={community}
        eager={eager}
        attrs={mark ? { ...pictureAttrs, 'data-cm-mark': '' } : pictureAttrs}
        face={beside ? undefined : face}
        faceClass={faceClass}
        onPicture={setShown}
        mark={mark}
      >
        {picture}
      </CommunityPicture>
      <span className="cm-card-body" data-cm-bare={beside ? undefined : ''}>
        <span className="cm-card-head">
          {beside ? (
            <span className={faceClass ? `cm-card-face ${faceClass}` : 'cm-card-face'}>
              <CommunityIcon community={community} eager={eager} />
              {face}
            </span>
          ) : null}
          <CardId community={community} name={name} />
        </span>
        {about ? <span className="cm-card-desc" data-cm-desc="" {...aboutAttrs}>{about}</span> : null}
        <CommunityWeek
          active={community.activeWeek}
          live={community.liveWeek}
          plays={community.plays}
          hearts={community.hearts}
          played={community.played}
          collaborators={collaborators ? community.collaborators ?? 0 : undefined}
          faceKey={community.slug}
        />
      </span>
    </>
  );
}

/**
 * The compact card's insides: the icon beside the name and its week (the
 * members, who was active, what went live), no picture. `live: false`
 * leaves out what went live: the Communities page's Joined from 768px,
 * whose rows say the members and who was active alone (the header).
 */
export function CommunityCardCompactContent({ community, name, face, faceClass, live = true }: {
  community: CardCommunity;
  /** Replaces the plain name (the name with the votes waiting as a tag beside it). */
  name?: ReactNode;
  face?: ReactNode;
  faceClass?: string;
  live?: boolean;
}) {
  return (
    <span className="cm-card-head">
      <span className={faceClass ? `cm-card-face ${faceClass}` : 'cm-card-face'}>
        <CommunityIcon community={community} />
        {face}
      </span>
      <CardId community={community} name={name} active live={live} />
    </span>
  );
}

/**
 * A pin's COVER on the Communities page (the header's THE COMMUNITIES
 * PAGE'S OWN CARDS): the picture, or its wash and the icon's faint mark,
 * with the icon (and `face`: the edit discs, moved by `faceClass`) on the
 * band's lower-left corner either way; then, on one left edge, the name
 * row, one line of facts and what it says it is. `active`: the facts say
 * who was active this week after the members (from 768px; a phone's cover
 * has room for the members alone).
 */
export function CommunityCoverContent({ community, name, face, faceClass, active = true }: {
  community: CardCommunity;
  /** Replaces the plain name (the name with the votes waiting as a tag beside it). */
  name?: ReactNode;
  face?: ReactNode;
  faceClass?: string;
  active?: boolean;
}) {
  const about = (community.description || '').trim();
  return (
    <>
      <CommunityPicture community={community} mark>
        <span className={faceClass ? `cm-card-face ${faceClass}` : 'cm-card-face'}>
          <CommunityIcon community={community} />
          {face}
        </span>
      </CommunityPicture>
      <span className="cm-card-body">
        <CardId community={community} name={name} active={active} />
        {about ? <span className="cm-card-desc" data-cm-desc="">{about}</span> : null}
      </span>
    </>
  );
}

/**
 * A community on the Communities page as a card (../communities/index.tsx):
 * the cover for one you pinned, the compact card for one you joined (the
 * header's THE COMMUNITIES PAGE'S OWN CARDS). It is the tile it replaces in
 * all it does: one link to the community's hub (the door rule), its
 * `data-home-community` hooks, the votes waiting on the icon's corner with
 * their words for a screen reader, and, while the page is edited, the −
 * that unpins it (the icon wiggles) or the + that pins it.
 *
 * `voteTag` (the standard look, ONE LOOK of 25 Nov 2026): the votes waiting
 * are a tag beside the name, in words ("2 to vote"), not a count on the
 * icon's corner, and the words a screen reader had are the tag's own.
 */
export function CommunityPageCard({ community, votes, editing, compact = false, voteTag = false, onUnpin, onPin }: {
  community: CardCommunity;
  votes: number;
  editing: boolean;
  compact?: boolean;
  voteTag?: boolean;
  onUnpin?: () => void;
  onPin?: () => void;
}) {
  const t = useMessages('home');
  const tc = useMessages('communities');
  // From 768px a cover's facts say who was active too, and a joined row says no more than its cover would.
  const wide = useMinWidth(WIDTH.desktop);
  const { slug, name } = community;
  const tagged = voteTag && votes > 0 && !editing;
  const named = tagged ? (
    <span className="cm-card-name-row">
      <span className="cm-card-name">{name}</span>
      <StateTag state="needs" className="cm-card-votes" data-home-community-votes={String(votes)}>{tc('communities:row.toVote', { count: votes })}</StateTag>
    </span>
  ) : undefined;
  const face = (
    <>
      {votes > 0 && !editing && !voteTag ? <span className={VOTES} data-home-community-votes={String(votes)} aria-hidden="true">{capCount(votes)}</span> : null}
      {editing && onUnpin ? (
        <button
          type="button"
          className={`${CORNER} -start-1.5 ${CORNER_UNPIN}`}
          aria-label={t('home:communities.unpinNamed', { community: name })}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onUnpin(); }}
        >
          <MinusGlyph />
        </button>
      ) : null}
      {onPin ? (
        <button
          type="button"
          className={`${CORNER} -end-1.5 ${CORNER_PIN}`}
          aria-label={t('home:communities.pinNamed', { community: name })}
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onPin(); }}
        >
          <PlusIcon className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
  const faceClass = editing ? WIGGLE : undefined;
  return (
    <a
      href={`/app/${encodeURIComponent(slug)}/workshop`}
      className="cm-card"
      data-cm-size={compact ? 'compact' : undefined}
      data-home-community={slug}
      data-home-community-pinned=""
      onClick={(event) => { if (editing) { event.preventDefault(); return; } openHub(event, slug); }}
    >
      {compact
        ? <CommunityCardCompactContent community={community} name={named} face={face} faceClass={faceClass} live={!wide} />
        : <CommunityCoverContent community={community} name={named} face={face} faceClass={faceClass} active={wide} />}
      {votes > 0 && !tagged ? <span className="sr-only">{tc('communities:row.toVote', { count: votes })}</span> : null}
    </a>
  );
}

/**
 * A card held in place while what it shows is read: the card's own ground,
 * its picture's shape and about as tall as its words, so the page does not
 * move when the cards land. `lead` holds the larger card's place, and
 * `compact` the compact card's: no picture, an icon's square beside two
 * lines (the Communities page's Joined). The Communities page's cover is
 * held by the plain one, its band and its words' height set by app.css.
 */
export function CommunityCardSkeleton({ lead = false, compact = false }: { lead?: boolean; compact?: boolean }) {
  if (compact) {
    return (
      <span className="cm-card cm-card-skel" data-cm-size="compact" aria-hidden="true">
        <span className="cm-card-skel-icon" />
        <span className="cm-card-skel-lines"><i /><i /></span>
      </span>
    );
  }
  return (
    <span className="cm-card cm-card-skel" data-cm-size={lead ? 'lead' : undefined} aria-hidden="true">
      <span className="cm-card-pic" />
      <span className="cm-card-skel-body" />
    </span>
  );
}

/**
 * The Communities page's placeholders in the shipped document, `count` of
 * them. The same cards to look at, one element each (app.css
 * `.cm-card-held`): a link to the page has them on screen while Homeroom
 * starts, which restyles every element about a hundred times. As plain
 * markup, because every page's document has them and React would walk through
 * each as it starts.
 */
export function heldCardsHtml(count: number): string {
  return '<span class="cm-card cm-card-held" aria-hidden="true"></span>'.repeat(count);
}

/** The most featured communities a larger row holds. */
export const LEAD_MAX = 3;

/**
 * HOW MANY FEATURED COMMUNITIES A LARGER ROW HOLDS (asked 20 Nov 2026: "first
 * row of featured larger everywhere"), over a grid of `cols` of the rest: one
 * fewer, so each is wider than the cards under it, three at most and two at
 * least; one under 640px.
 */
export function leadCountFor(cols: number, wide: boolean): number {
  return wide ? Math.max(2, Math.min(LEAD_MAX, cols - 1)) : 1;
}

/**
 * How many cards a row of the card grid holds, read off `probe`, an empty
 * grid of that kind (`data-cm-grid="join"`, handed over from a ref callback,
 * so a probe drawn anew is measured anew): the columns the CSS decides, read
 * again whenever its width changes. Before it is measured (and in a
 * prerender) the answer is four.
 */
export function useGridColumns(probe: HTMLElement | null): number {
  const [cols, setCols] = useState(LEAD_MAX + 1);
  useIsomorphicLayoutEffect(() => {
    const el = probe;
    if (!el || typeof window === 'undefined') return undefined;
    const measure = () => {
      const tracks = getComputedStyle(el).gridTemplateColumns.split(' ').filter((track) => /^[\d.]+px$/.test(track)).length;
      if (tracks) setCols(tracks);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [probe]);
  return cols;
}

/** Rows of Featured drawn alike: `cards` of them, `per` to a row, `large` at the first row's larger size. */
export interface FeaturedGrid { cards: number; per: number; large: boolean }

/**
 * FEATURED FILLS ITS ROWS (H12 of the Round 2 home designs, 17 Dec 2026, on
 * the signed-out Home; wherever Featured is drawn since 25 Dec 2026): the
 * grids its `n` cards are drawn in, in order, so that no row is left part
 * empty. Rows of `lead` larger cards come first and rows of `cols` under
 * them; how many larger rows is the first of these that comes out even: one,
 * two, three, every card large, none large. With three large and four in a
 * row: 3, 6, 9 and 12 are all large; 7, 11 and 15 one large row; 10 and 14
 * two; 13 three; 4, 8 and 16 none.
 *
 * Where none of them does (2 and 5 there, every odd count two across), the
 * first row holds one fewer and so wider cards, and the rest are laid out by
 * the same rule: 5 is two, then three; 3 on two columns is one across the
 * whole row, then two. Every count fills, and the cards keep their order.
 */
export function featuredGrids(n: number, lead: number, cols: number): FeaturedGrid[] {
  const total = Math.max(0, Math.floor(n));
  if (!total || lead < 1 || cols < 1) return [];
  for (const rows of [1, 2, 3, Math.ceil(total / lead), 0]) {
    const large = rows * lead;
    const rest = total - large;
    if (rest < 0 || rest % cols) continue;
    return [
      { cards: large, per: lead, large: true },
      { cards: rest, per: cols, large: false },
    ].filter((grid) => grid.cards > 0);
  }
  const wide = Math.min(total, Math.max(1, lead - 1));
  return [{ cards: wide, per: wide, large: true }, ...featuredGrids(total - wide, lead, cols)];
}

/** A row of the public directory (GET /api/public/apps) as the card draws it. */
export function communityFromDirectory(app: {
  slug: string; name: string; community_name?: string | null; icon_url?: string | null; icon_emoji?: string | null; icon_color?: string | null;
  illustration_url?: string | null; illustration_dark_url?: string | null; member_count?: number;
  description?: string | null; active_users?: number; merged_week?: number;
  plays?: number; hearts?: number; category?: string | null; contributors?: unknown[] | null;
  template?: boolean; communities?: number; template_plays?: number;
}): CardCommunity {
  // Only the server's `true` makes a template; a row without the fields is as it always was.
  const template = app.template === true;
  return {
    slug: app.slug,
    name: communityNameOf(app),
    iconUrl: app.icon_url,
    iconEmoji: app.icon_emoji,
    iconColor: app.icon_color,
    pictureUrl: app.illustration_url,
    pictureDarkUrl: app.illustration_dark_url,
    members: app.member_count,
    description: app.description,
    activeWeek: app.active_users,
    liveWeek: app.merged_week,
    // A template's use is its own and every community's that started from it.
    plays: template && Number(app.template_plays) > 0 ? app.template_plays : app.plays,
    hearts: app.hearts,
    played: app.category === 'games',
    collaborators: Array.isArray(app.contributors) ? app.contributors.length : null,
    template,
    communities: template ? app.communities ?? 0 : null,
  };
}
