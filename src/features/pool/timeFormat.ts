import type { EpochMs } from './types';

/** Local time zone, 24h clock, weekday names in the interface language. */
export interface PoolTimeFormat {
  /** "Wed 06:00" */
  weekdayTime(ms: EpochMs): string;
  /** "Wed 9" */
  dayLabel(ms: EpochMs): string;
}

export const createTimeFormat = (locale: string): PoolTimeFormat => {
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const clock = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return {
    weekdayTime: (ms) => `${weekday.format(ms)} ${clock.format(ms)}`,
    dayLabel: (ms) => `${weekday.format(ms)} ${new Date(ms).getDate()}`,
  };
};

export const formatPercent = (value: number): string => `${Math.round(value)}%`;

/** Burn rate, one decimal: "0.2%/h". */
export const formatBurn = (perHour: number | null): string =>
  perHour === null ? '-' : `${perHour.toFixed(1)}%/h`;
