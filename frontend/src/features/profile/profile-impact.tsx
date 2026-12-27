/**
 * The "Your impact" card on the viewer's own profile (#7370): four lifetime
 * figures, a bar for each of the last twelve weeks, and three milestones for
 * changes gone live. The view is shaped by ./profile-store.js `impactView`;
 * this file only draws it.
 *
 * It is a card for reading, so it has no primary action. Every class is a
 * complete literal (Tailwind's extractor is a regex over source text); the
 * editorial block of public/css/app.css draws the parts, as it does for the
 * rest of the page.
 */
import { type ReactNode } from 'react';

import { PLANE_CARD } from '@/components/ui/grouped-list';
import { CheckIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { useMessages } from '../../lib/i18n/react';

interface ImpactFigure {
  key: string;
  value: string;
  label: string;
  zero: boolean;
}

interface ImpactWeek {
  key: string;
  label: string;
  spoken: string;
  heightPct: number;
  zero: boolean;
  thisWeek: boolean;
}

interface ImpactMilestone {
  key: string;
  label: string;
  reached: boolean;
  next: boolean;
  toGo: string | null;
}

export interface ImpactView {
  empty: boolean;
  figures: ImpactFigure[];
  weeks: ImpactWeek[];
  milestones: ImpactMilestone[];
}

/**
 * The card while it is read (./profile-view.tsx): its name, and at the
 * height it has with figures in it a bar for each figure and each milestone.
 */
export function ImpactPlaceholder(): ReactNode {
  const t = useMessages('profile');
  return (
    <section id="profile-impact" className={`${PLANE_CARD} h-[26.3125rem] p-4 mb-2`}>
      <h2>{t('profile:impact.title')}</h2>
      <div className="mt-3 flex h-[4.875rem] items-center justify-around border-y border-[color:var(--ed-rule)]" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-5 w-8" />)}
      </div>
      <div className="mt-[8.875rem] flex flex-col gap-[2.125rem] border-t border-[color:var(--ed-rule)] pt-4" aria-hidden="true">
        {[0, 1, 2].map((i) => <Skeleton key={i} shape="muted" className="w-32" />)}
      </div>
    </section>
  );
}

export function ImpactCard({ impact }: { impact: ImpactView | null }): ReactNode {
  const t = useMessages('profile');
  if (!impact) return null;
  return (
    <section id="profile-impact" className={`${PLANE_CARD} p-4 mb-2`}>
      <h2>{t('profile:impact.title')}</h2>
      {impact.empty ? (
        <p className="profile-impact-empty">{t('profile:impact.empty')}</p>
      ) : (
        <>
          <div className="profile-impact-figures">
            {impact.figures.map((figure) => (
              <div
                key={figure.key}
                data-impact-figure={figure.key}
                className={figure.zero ? 'hidden' : undefined}
              >
                <div className="profile-impact-value">{figure.value}</div>
                <div className="profile-impact-label">{figure.label}</div>
              </div>
            ))}
          </div>
          <div className="profile-impact-chart">
            <div className="profile-impact-chart-title">{t('profile:impact.chartTitle')}</div>
            <ul aria-label={t('profile:impact.chartLabel')} className="profile-impact-bars">
              {impact.weeks.map((week) => (
                <li
                  key={week.key}
                  title={week.spoken}
                  data-impact-week={week.key}
                  className="profile-impact-bar"
                >
                  <span className="sr-only">{week.spoken}</span>
                  <span aria-hidden="true" className="profile-impact-bar-track">
                    {week.zero ? (
                      <span className="profile-impact-bar-zero" />
                    ) : (
                      <span
                        className="profile-impact-bar-fill"
                        style={{ height: `${week.heightPct}%` }}
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={week.thisWeek
                      ? 'profile-impact-bar-label profile-impact-bar-label-current'
                      : 'profile-impact-bar-label'}
                  >
                    {week.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <ul className="profile-impact-milestones">
        {impact.milestones.map((milestone) => (
          <li
            key={milestone.key}
            data-impact-milestone={milestone.key}
            className={milestone.reached
              ? 'profile-impact-milestone'
              : 'profile-impact-milestone profile-impact-milestone-pending'}
          >
            <span className="profile-impact-milestone-name">
              {milestone.reached
                ? <CheckIcon aria-hidden="true" strokeWidth="2.5" />
                : null}
              {milestone.label}
            </span>
            {milestone.reached ? (
              <span className="profile-impact-milestone-state">{t('profile:impact.reached')}</span>
            ) : milestone.toGo ? (
              <span className="profile-impact-milestone-state">{milestone.toGo}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
