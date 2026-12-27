/**
 * What your own page drew last time on this device, for its loading
 * placeholders (./profile-view.tsx).
 *
 * Your name, picture and bio are the account's, known before the page opens.
 * How many figures the strip under them has, whether the line of facts says
 * how many apps your changes are live in, and what This week holds are in
 * GET /api/me/summary alone, and somebody with nothing live yet has none of
 * them. This keeps those three between visits, so the placeholders take the
 * room the page will. Three small facts for one account, read for nothing
 * else; without them (a first visit, another account) the placeholders are a
 * full page's.
 */
import { activityView, statsView } from './profile-store.js';

export interface YouShape {
  /** Figures in the strip. */
  figures: number;
  /** The line of facts says "Changes live in N apps". */
  apps: boolean;
  /** This week: with its seven days, with figures alone, saying it is empty, or not drawn. */
  week: 'days' | 'figures' | 'empty' | 'none';
}

export const YOU_SHAPE_KEY = 'homeroom:you-shape';
export const FULL_SHAPE: YouShape = { figures: statsView(null).length, apps: true, week: 'figures' };
const WEEKS = ['days', 'figures', 'empty', 'none'];

/** The shape a summary is drawn in. */
export function shapeOf(summary: any): YouShape {
  const week = activityView(summary);
  return {
    figures: statsView(summary).filter((stat) => !stat.zero).length,
    apps: Number(summary?.apps) > 0,
    week: !week ? 'none' : week.empty ? 'empty' : week.days?.length ? 'days' : 'figures',
  };
}

/** Never throws: storage can be off or full, and then the next visit's placeholders are a full page's. */
export function keepShape(userId: unknown, summary: unknown): void {
  if (!userId || !summary) return;
  try {
    localStorage.setItem(YOU_SHAPE_KEY, JSON.stringify({ user: userId, ...shapeOf(summary) }));
  } catch { /* nothing kept */ }
}

export function keptShape(userId: unknown): YouShape {
  try {
    const kept = JSON.parse(localStorage.getItem(YOU_SHAPE_KEY) || 'null');
    if (userId && kept?.user === userId && Number.isInteger(kept.figures) && WEEKS.includes(kept.week)) {
      return { figures: kept.figures, apps: kept.apps === true, week: kept.week };
    }
  } catch { /* nothing kept */ }
  return FULL_SHAPE;
}
