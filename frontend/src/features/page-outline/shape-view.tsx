/**
 * A PAGE'S SHAPE, DRAWN (prototype, loading placeholder survey).
 *
 * One element per region (./shapes.ts), and a region's bars as one picture:
 * an SVG used as the mask of the region's `::before`, filled with one colour,
 * so light and dark share it. The number of elements matters: while a page
 * loads the browser styles everything that is drawn again and again, and the
 * first form of these outlines (a box per bar, about 90) held the page back.
 *
 * The SVG has no viewBox, so its px are the page's px and its percentages
 * follow the region: a bar can be 62% wide and still 12px high.
 */
import type { CSSProperties, ReactNode } from 'react';

import { useMessages } from '../../lib/i18n/react';
import { PlusIcon } from '@/components/ui/icons';
import type { Bar, Bars, Region } from './shapes';

const alpha = (t: Bar['t']): string => (t === 'line' ? '.6' : String(t ?? 1));

function rect(b: Bar, dy = 0): string {
  const pct = typeof b.w === 'string' ? parseFloat(b.w) : null;
  const w = pct == null ? Number(b.w) : 0;
  let left = '0'; let x: number | string = 0;
  if (b.r != null) { left = `${pct == null ? 100 : 100 - pct}%`; x = -(b.r + w); }
  else if (b.c != null) { left = '50%'; x = b.c - w / 2; }
  else x = b.x ?? 0;
  const top = b.b != null ? '100%' : '0';
  const y = (b.b != null ? -(b.b + b.h) : b.y || 0) + dy;
  const rad = b.rad ?? Math.round(b.h / 2);
  const r = `<rect x='${x}' y='${y}' width='${b.w}' height='${b.h}'${rad ? ` rx='${rad}'` : ''}${alpha(b.t) === '1' ? '' : ` opacity='${alpha(b.t)}'`}/>`;
  return left === '0' && top === '0' ? r : `<svg x='${left}' y='${top}' overflow='visible'>${r}</svg>`;
}

/** The bars as an SVG image, for a mask. */
export function barsImage(bars: Bars[]): string {
  const body = bars.map((b) => ('of' in b
    ? Array.from({ length: b.times }, (_, i) => b.of.map((one) => rect(one, i * b.dy)).join('')).join('')
    : rect(b))).join('');
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg'>${body}</svg>`).replace(/%20/g, ' ').replace(/%3D/g, '=').replace(/%3A/g, ':').replace(/%2F/g, '/').replace(/%2C/g, ',')}")`;
}

function boxStyle(region: Region): CSSProperties {
  const style: Record<string, string> = {};
  for (const part of region.box.split(';')) {
    const at = part.indexOf(':');
    if (at > 0) style[part.slice(0, at).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = part.slice(at + 1);
  }
  if (region.radius) style.borderRadius = region.radius;
  if (region.bars?.length) style['--po-bars'] = barsImage(region.bars);
  return style as CSSProperties;
}

function Words({ text, title }: { text: Region['text']; title?: string | null }): ReactNode {
  const t = useMessages('messages');
  if (text === 'newChat') return <><PlusIcon />{t('messages:newThread.start')}</>;
  if (text === 'newMessage') return <><PlusIcon />{t('messages:inbox.new.button')}</>;
  if (text === 'title') return <>{title}</>;
  if (text === 'opening') return <><span className="app-outline-tile" /><b className="app-outline-name" /><small className="app-outline-says" /></>;
  return null;
}

export function ShapeView({ regions, title = null }: { regions: Region[]; title?: string | null }): ReactNode {
  const inside = (parent: string | undefined): ReactNode => regions.filter((r) => r.in === parent).map((r) => (
    <div
      key={r.id}
      data-po={r.id}
      className={['po-r', r.ground && `po-g-${r.ground}`, r.line && 'po-line', r.lift && 'po-lift', r.text && `po-t-${r.text}`, r.when && `po-w-${r.when}`].filter(Boolean).join(' ')}
      style={boxStyle(r)}
    >
      {inside(r.id)}
      {r.text ? <Words text={r.text} title={title} /> : null}
    </div>
  ));
  return <>{inside(undefined)}</>;
}
