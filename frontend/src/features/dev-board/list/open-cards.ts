/**
 * WHICH OF THE WORKSHOP LIST'S CARDS ARE OPEN (30 Nov 2026,
 * ./board-list.tsx). Each section of the list (Needs you, Waiting on
 * someone, In progress, Done) rests as a card with one number and opens
 * into its rows. Needs you starts open, because its rows are the actions;
 * the others start shut. What the viewer opens and shuts is theirs and kept
 * in this browser, as the view is (./prefs.ts), each card on its own.
 *
 * `?cards=progress,done` in the address opens those cards (and only those)
 * for one visit, as `?board=list` names the view: a declared check, which
 * runs with nothing stored, can ask for a card's rows. Never written back.
 * A door may open one too (`openCard`): the hub's "All in Workshop" opens
 * Done.
 *
 * Nothing is read in the first render: the cards start as DEFAULT_OPEN and
 * `useOpenCards` reads what is stored after it mounts.
 *
 * THE TRAY STARTS SHUT (11 Dec 2026, ./list-tray.tsx). In progress and Done
 * are the tray now, open while either is. Before it they were cards of the
 * list, and anyone who had left Done or In progress open got the tray open
 * over their list on every visit. So what is stored is marked as written
 * since the tray (`TRAY_SAVE`), and In progress and Done are read back only
 * from a save that carries the mark: an older save keeps its Needs you and
 * Waiting on someone, and the tray is shut. Every save from here on carries
 * it, so what a person does to the tray is kept as before.
 */

import { useEffect, useSyncExternalStore } from 'react';

export type CardKey = 'needs' | 'others' | 'progress' | 'done';

export const CARD_KEYS: readonly CardKey[] = ['needs', 'others', 'progress', 'done'];

export type OpenCards = Readonly<Record<CardKey, boolean>>;

export const DEFAULT_OPEN: OpenCards = { needs: true, others: false, progress: false, done: false };

const KEY = 'devBoardCardsOpen';

const isKey = (key: unknown): key is CardKey => typeof key === 'string' && (CARD_KEYS as readonly string[]).includes(key);

/** The mark on a save written since the tray (`{ …, "tray": 1 }`): only such a save opens it. */
export const TRAY_SAVE = 1;

/** The tray's two sections (./list-tray.tsx): read back only from a save made since it. */
const IN_TRAY: readonly CardKey[] = ['progress', 'done'];

/** Pure: what was stored, read as the cards' state; anything unreadable is the default. */
export function storedOpen(raw: string | null): OpenCards {
  if (!raw) return DEFAULT_OPEN;
  let parsed: unknown = null;
  try { parsed = JSON.parse(raw); } catch { return DEFAULT_OPEN; }
  if (!parsed || typeof parsed !== 'object') return DEFAULT_OPEN;
  const saved = parsed as Record<string, unknown>;
  const sinceTray = saved.tray === TRAY_SAVE;
  const out = { ...DEFAULT_OPEN };
  for (const key of CARD_KEYS) {
    if (!sinceTray && IN_TRAY.includes(key)) continue;
    const value = saved[key];
    if (typeof value === 'boolean') out[key] = value;
  }
  return out;
}

/** Pure: the cards' state as it is saved, with the mark that it was saved since the tray. */
export function savedOpen(open: OpenCards): string {
  return JSON.stringify({ ...open, tray: TRAY_SAVE });
}

/** Pure: the cards an address opens (`?cards=progress,done`), or null when it names none. */
export function cardsAsked(search: string | null | undefined): OpenCards | null {
  let named: string | null = null;
  try { named = new URLSearchParams(String(search || '')).get('cards'); } catch { named = null; }
  if (named == null) return null;
  const keys = named.split(',').map((part) => part.trim()).filter(isKey);
  return { needs: keys.includes('needs'), others: keys.includes('others'), progress: keys.includes('progress'), done: keys.includes('done') };
}

/**
 * 1 Dec 2026 (one task list): the Homeroom bot tab draws the same four
 * cards (../../ai/lists.tsx AiCards), and keeps what its viewer opens and
 * shuts under a key of its own, so opening Done on the tab leaves the
 * Workshop's Done as it was. One store a key, each the same rules.
 */
export const BOT_TAB_KEY = 'aiTabCardsOpen';

export interface CardsStore {
  /** The cards' state: the defaults in the first render, the viewer's once mounted. */
  useOpenCards: () => OpenCards;
  /** Open or shut one card, and keep it so. */
  setCardOpen: (key: CardKey, value: boolean) => void;
  /** A door's ask: the card is open when the list is next drawn. */
  openCard: (key: CardKey) => void;
  /** For a test: forget what was read. */
  reset: () => void;
}

/** One store of which cards are open, kept in this browser under `key`. */
export function cardsStore(key: string): CardsStore {
  let open: OpenCards = DEFAULT_OPEN;
  let loaded = false;
  /** Opened by a door before the list had read what is stored: applied over it. */
  let asked: Partial<Record<CardKey, boolean>> = {};
  const listeners = new Set<() => void>();

  function load(): void {
    if (loaded || typeof window === 'undefined') return;
    loaded = true;
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(key); } catch { raw = null; }
    open = { ...(cardsAsked(window.location.search) || storedOpen(raw)), ...asked };
    asked = {};
    listeners.forEach((fn) => fn());
  }

  function setCardOpen(card: CardKey, value: boolean): void {
    load();
    open = { ...open, [card]: value };
    try { window.localStorage.setItem(key, savedOpen(open)); } catch { /* a private window keeps it for this visit only */ }
    listeners.forEach((fn) => fn());
  }

  function openCard(card: CardKey): void {
    if (!isKey(card)) return;
    if (!loaded) { asked = { ...asked, [card]: true }; return; }
    setCardOpen(card, true);
  }

  function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  function useOpenCards(): OpenCards {
    const value = useSyncExternalStore(subscribe, () => open, () => DEFAULT_OPEN);
    useEffect(() => { load(); }, []);
    return value;
  }

  function reset(): void {
    open = DEFAULT_OPEN;
    loaded = false;
    asked = {};
  }

  return { useOpenCards, setCardOpen, openCard, reset };
}

/** The Workshop's cards (./board-list.tsx). */
const workshop = cardsStore(KEY);

/** The Homeroom bot tab's cards (../../ai/lists.tsx AiCards). */
export const botTabCards = cardsStore(BOT_TAB_KEY);

/** Open or shut one of the Workshop's cards, and keep it so. */
export const setCardOpen = workshop.setCardOpen;

/** A door's ask: the card is open when the list is next drawn (the hub's "All in Workshop" opens Done). */
export const openCard = workshop.openCard;

/** The Workshop cards' state: the defaults in the first render, the viewer's once mounted. */
export const useOpenCards = workshop.useOpenCards;

/** For a test: forget what was read. */
export function resetOpenCardsForTest(): void {
  workshop.reset();
  botTabCards.reset();
}
