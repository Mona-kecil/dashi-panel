import type { ChartDomain, EpochMs, PoolPoint } from './types';

/** Local midnights inside the domain. Stepping by calendar day keeps them right across DST. */
export const dayTicks = ({ startMs, endMs }: Pick<ChartDomain, 'startMs' | 'endMs'>): EpochMs[] => {
  const ticks: EpochMs[] = [];
  const day = new Date(startMs);
  day.setHours(0, 0, 0, 0);
  if (day.getTime() < startMs) day.setDate(day.getDate() + 1);
  while (day.getTime() <= endMs) {
    ticks.push(day.getTime());
    day.setDate(day.getDate() + 1);
  }
  return ticks;
};

export interface PlotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Scales {
  x(atMs: EpochMs): number;
  y(remaining: number): number;
  /** Inverse of x, for the cursor. */
  timeAt(x: number): EpochMs;
}

export const createScales = (domain: ChartDomain, capacity: number, box: PlotBox): Scales => {
  const span = domain.endMs - domain.startMs;
  return {
    x: (atMs) => box.left + ((atMs - domain.startMs) / span) * box.width,
    y: (remaining) => box.top + box.height - (remaining / capacity) * box.height,
    timeAt: (x) => domain.startMs + ((x - box.left) / box.width) * span,
  };
};

export const linePath = (points: PoolPoint[], scales: Scales): string =>
  points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${scales.x(p.atMs).toFixed(1)},${scales.y(p.remaining).toFixed(1)}`
    )
    .join(' ');

/** The line closed down to the x axis, for the soft fill. */
export const areaPath = (points: PoolPoint[], scales: Scales, box: PlotBox): string => {
  if (points.length === 0) return '';
  const floor = box.top + box.height;
  const first = scales.x(points[0].atMs).toFixed(1);
  const last = scales.x(points[points.length - 1].atMs).toFixed(1);
  return `${linePath(points, scales)} L${last},${floor} L${first},${floor} Z`;
};
