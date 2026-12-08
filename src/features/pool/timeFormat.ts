import { MINUTE_MS } from './poolModel';
import type { EpochMs } from './types';

/** The header clock's formats, in the order the switcher cycles them. */
export const CLOCK_FORMATS = ['short24', 'short12', 'long', 'iso', 'time'] as const;
export type ClockFormat = (typeof CLOCK_FORMATS)[number];

/** The header clock keeps English names but follows Indonesian conventions: day before month, dotted 24h time. */
export const CLOCK_LOCALE = 'en-ID';

export const parseClockFormat = (value: unknown): ClockFormat =>
  CLOCK_FORMATS.find((format) => format === value) ?? CLOCK_FORMATS[0];

/** A reset can be days away, so the zone-only "time" format would drop the day. */
export const resetFormat = (format: ClockFormat): ClockFormat =>
  format === 'time' ? 'short24' : format;

export const nextClockFormat = (format: ClockFormat): ClockFormat =>
  CLOCK_FORMATS[(CLOCK_FORMATS.indexOf(format) + 1) % CLOCK_FORMATS.length];

/** Local time zone; weekday, month and AM/PM names in the locale given to `createTimeFormat`. */
export interface PoolTimeFormat {
  /** The header clock: "Wed 9, 06:00", "Wed 9, 6:00 AM", "Wed, Dec 9, 06:00", "2026-12-09 06:00", "06:00 GMT+7". */
  clock(ms: EpochMs, format: ClockFormat): string;
  /** The full local date and time, for a tooltip. */
  full(ms: EpochMs): string;
}

const pad = (n: number) => String(n).padStart(2, '0');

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
  const clock12 = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const long = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const zoned = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  const weekdayDayTime = (ms: EpochMs) =>
    `${weekday.format(ms)} ${new Date(ms).getDate()}, ${clock.format(ms)}`;
  const isoLocal = (ms: EpochMs) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  return {
    clock: (ms, format) => {
      switch (format) {
        case 'short24':
          return weekdayDayTime(ms);
        case 'short12':
          return `${weekday.format(ms)} ${new Date(ms).getDate()}, ${clock12.format(ms)}`;
        case 'long':
          return long.format(ms);
        case 'iso':
          return isoLocal(ms);
        case 'time':
          return zoned.format(ms);
      }
    },
    full: (ms) => full.format(ms),
  };
};

/** Whole minutes from now to `ms`, rounded up so a countdown never shows 0m before it is due. */
export const minutesUntil = (ms: EpochMs, nowMs: EpochMs): number =>
  Math.ceil((ms - nowMs) / MINUTE_MS);

/** Every date and time on the page: English names, Indonesian conventions. */
export const clockTime = createTimeFormat(CLOCK_LOCALE);
