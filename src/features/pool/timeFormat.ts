import { MINUTE_MS } from './poolModel';
import type { EpochMs } from './types';

/** Local time zone, 24h clock, weekday names in the interface language. */
export interface PoolTimeFormat {
  /** "Wed 9, 06:00" */
  weekdayDayTime(ms: EpochMs): string;
  /** The full local date and time, for a tooltip. */
  full(ms: EpochMs): string;
}

export const createTimeFormat = (locale: string): PoolTimeFormat => {
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const clock = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const full = new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
    timeStyle: 'medium',
    hourCycle: 'h23',
  });
  return {
    weekdayDayTime: (ms) => `${weekday.format(ms)} ${new Date(ms).getDate()}, ${clock.format(ms)}`,
    full: (ms) => full.format(ms),
  };
};

/** Whole minutes from now to `ms`, rounded up so a countdown never shows 0m before it is due. */
export const minutesUntil = (ms: EpochMs, nowMs: EpochMs): number =>
  Math.ceil((ms - nowMs) / MINUTE_MS);
