import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../src/features/pool/poolModel';
import { PoolScreen } from '../src/features/pool/PoolScreen';
import {
  CLOCK_FORMATS,
  createTimeFormat,
  nextClockFormat,
  parseClockFormat,
  type ClockFormat,
} from '../src/features/pool/timeFormat';
import type { PoolProblem } from '../src/features/pool/usePoolHistory';
import type { QuotaHistory } from '../src/features/pool/types';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const NOW = FIXTURE_NOW_MS;
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

const fixture = () => parseQuotaHistory(buildPoolFixture());

const render = (
  history: QuotaHistory | null,
  options: { nowMs?: number; problem?: PoolProblem | null; loading?: boolean } = {}
) =>
  renderToStaticMarkup(
    createElement(PoolScreen, {
      history,
      problem: options.problem ?? null,
      loading: options.loading ?? false,
      nowMs: options.nowMs ?? NOW,
    })
  );

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const rowOf = (markup: string, name: string) => {
  const row = markup.split('<li ').find((part) => part.startsWith(`aria-label="${name}"`));
  if (!row) throw new Error(`no row named ${name}`);
  return row.split('</li>')[0].slice(row.indexOf('>') + 1);
};
interface Cell {
  state: string;
  dimmed: boolean;
  html: string;
  copy: string;
}
/** The meter cells of a row, in order. */
const cellsOf = (row: string): Cell[] =>
  row
    .split(/<div[^>]*data-state=/)
    .slice(1)
    .map((part) => {
      const html = part.slice(part.indexOf('>') + 1);
      return {
        state: part.slice(1, part.indexOf('"', 1)),
        dimmed: part.slice(0, part.indexOf('>')).includes('data-dimmed'),
        html,
        copy: text(html),
      };
    });
const labelsOf = (markup: string) =>
  [...markup.matchAll(/<li aria-label="([^"]*)"/g)].map((match) => match[1]);

let zone: string | undefined;
beforeAll(async () => {
  zone = process.env.TZ;
  process.env.TZ = 'UTC';
  await i18n.changeLanguage('en');
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

describe('the rows', () => {
  test('say only what the quota is: names, windows, percent left, resets', () => {
    expect(text(render(fixture()))).toBe(
      [
        'Dashi Sun 6, 15.56 5 hours Week',
        'flowyourminds 5 hours 78% left Resets in 4h 44m Week 97% left Resets Tue 8, 23.00 (in 2d 7h)',
        'secretz.main 5 hours 12% left Resets in 4h 4m Week 88% left Resets Sat 12, 23.00 (in 6d 7h)',
        'flowyourminds No 5-hour limit Week 88% left Resets Thu 10, 17.36 (in 4d 1h)',
      ].join(' ')
    );
  });

  test('name each row by provider and account, and the icon by provider', () => {
    const markup = render(fixture());
    expect(labelsOf(markup)).toEqual([
      'Claude, flowyourminds',
      'Claude, secretz.main',
      'Codex, flowyourminds',
    ]);
    expect(markup).toContain('alt="Claude"');
    expect(markup).toContain('alt="Codex"');
  });

  test('use a 24h clock', () => {
    expect(text(render(fixture()))).not.toMatch(/\b(AM|PM)\b/i);
  });

  test('keep the order Claude by label, then Codex by label, whatever the hub lists first', () => {
    const history = fixture();
    const shuffled: QuotaHistory = { ...history, accounts: [...history.accounts].reverse() };
    expect(labelsOf(render(shuffled))).toEqual(labelsOf(render(history)));
  });

  test('leave out disabled accounts', () => {
    const history = fixture();
    const disabled: QuotaHistory = {
      ...history,
      accounts: history.accounts.map((a) => (a.id === 'a2' ? { ...a, disabled: true } : a)),
    };
    expect(labelsOf(render(disabled))).toEqual(['Claude, flowyourminds', 'Codex, flowyourminds']);
  });
});

describe('a meter', () => {
  const secretz = () => cellsOf(rowOf(render(fixture()), 'Claude, secretz.main'));

  test('rounds to whole percent left, and 12% left is amber', () => {
    const [fiveHour, week] = secretz();
    expect(fiveHour.copy).toContain('12% left');
    expect(fiveHour.state).toBe('low');
    expect(week.state).toBe('ok');
    expect(cellsOf(rowOf(render(fixture()), 'Claude, flowyourminds'))[0].state).toBe('ok');
  });

  test('fills the bar to the amount left', () => {
    expect(secretz()[0].html).toContain('style="width:12%"');
  });

  test('counts a window whose reset has passed as full, with no reset line', () => {
    const markup = render(fixture(), { nowMs: at('2026-12-06T20:05:00Z') });
    const [fiveHour, week] = cellsOf(rowOf(markup, 'Claude, secretz.main'));
    expect(fiveHour.copy).toBe('5 hours 100% left');
    expect(fiveHour.html).not.toContain('<time');
    expect(week.copy).toContain('Resets Sat 12, 23.00 (in');
  });

  test('Codex has no 5-hour meter, only text for a screen reader', () => {
    const row = rowOf(render(fixture()), 'Codex, flowyourminds');
    expect(cellsOf(row)).toHaveLength(1);
    expect(row).toContain('No 5-hour limit');
  });
});

describe('the reset line', () => {
  test('counts down in hours and minutes inside a day', () => {
    const [fiveHour] = cellsOf(rowOf(render(fixture()), 'Claude, flowyourminds'));
    expect(fiveHour.copy).toContain('Resets in 4h 44m');
  });

  test('counts down in minutes inside an hour', () => {
    const markup = render(fixture(), { nowMs: at('2026-12-06T19:16:00Z') });
    const [fiveHour] = cellsOf(rowOf(markup, 'Claude, secretz.main'));
    expect(fiveHour.copy).toContain('Resets in 44m');
  });

  test('names the weekday, day and 24h time from a day away, with the full time on hover', () => {
    const [, week] = cellsOf(rowOf(render(fixture()), 'Claude, flowyourminds'));
    expect(week.copy).toContain('Resets Tue 8, 23.00 (in 2d 7h)');
    expect(week.html).toContain('dateTime="2026-12-08T23:00:00.000Z"');
    expect(week.html).toContain('title="Tuesday, 8 December 2026 at 23.00.00"');
  });

  test('uses the date from exactly a day away and the countdown just inside it', () => {
    const weekReset = at('2026-12-08T23:00:00Z');
    const weekAt = (nowMs: number) =>
      cellsOf(rowOf(render(fixture(), { nowMs }), 'Claude, flowyourminds'))[1].copy;
    expect(weekAt(weekReset - DAY_MS)).toContain('Resets Tue 8, 23.00 (in 1d 0h)');
    expect(weekAt(weekReset - DAY_MS + MINUTE_MS)).toContain('Resets in 23h 59m');
  });
});

describe('a used-up week', () => {
  const usedUp = (): QuotaHistory => {
    const history = fixture();
    return {
      ...history,
      samples: history.samples.map((s) =>
        s.account === 'a1' && s.window === 'weekly' ? { ...s, usedPercent: 100 } : s
      ),
    };
  };

  test('says "Used up" in place of the percent, with an empty bar', () => {
    const [, week] = cellsOf(rowOf(render(usedUp()), 'Claude, flowyourminds'));
    expect(week.state).toBe('used-up');
    expect(week.copy).toContain('Used up');
    expect(week.copy).not.toContain('left');
    expect(week.html).toContain('style="width:0%"');
  });

  test("dims that row's 5-hour cell and no other cell", () => {
    const markup = render(usedUp());
    const [fiveHour, week] = cellsOf(rowOf(markup, 'Claude, flowyourminds'));
    expect(fiveHour.dimmed).toBe(true);
    expect(week.dimmed).toBe(false);
    expect(markup.match(/data-dimmed/g)).toHaveLength(1);
  });
});

describe('reset lines follow the header clock format', () => {
  const weekCopy = (clockFormat: ClockFormat) =>
    cellsOf(
      rowOf(
        renderToStaticMarkup(
          createElement(PoolScreen, {
            history: fixture(),
            problem: null,
            loading: false,
            nowMs: NOW,
            clockFormat,
          })
        ),
        'Claude, flowyourminds'
      )
    )[1].copy;

  test('uses the chosen format for a reset that is days away', () => {
    expect(weekCopy('short12')).toContain('Resets Tue 8, 11.00 pm (in 2d 7h)');
    expect(weekCopy('long')).toContain('Resets Tue, 8 Dec, 23.00 (in 2d 7h)');
    expect(weekCopy('iso')).toContain('Resets 2026-12-08 23:00 (in 2d 7h)');
  });

  test('keeps the day when the format is the time alone', () => {
    expect(weekCopy('time')).toContain('Resets Tue 8, 23.00 (in 2d 7h)');
  });

  test('leaves a countdown inside a day alone', () => {
    const copy = text(
      renderToStaticMarkup(
        createElement(PoolScreen, {
          history: fixture(),
          problem: null,
          loading: false,
          nowMs: NOW,
          clockFormat: 'iso',
        })
      )
    );
    expect(copy).toContain('Resets in 4h 44m');
  });
});

describe('the run-out forecast', () => {
  const RESET = NOW + 3 * DAY_MS;
  const sample = (window: string, hoursAgo: number, used: number, resetsAtMs: number) => ({
    at: iso(NOW - hoursAgo * HOUR_MS),
    account: 'a1',
    window,
    used_percent: used,
    resets_at: iso(resetsAtMs),
    window_seconds: window === 'weekly' ? 604800 : 18000,
  });
  /** One account that had used `from`% of its week a day ago and `to`% now. */
  const pace = (from: number, to: number) =>
    parseQuotaHistory({
      now: iso(NOW),
      interval_seconds: 600,
      accounts: [
        { id: 'a1', provider: 'claude', label: 'pace', disabled: false, last_error: null },
      ],
      samples: [
        sample('weekly', 24, from, RESET),
        sample('weekly', 0, to, RESET),
        sample('session', 0, 50, NOW + 2 * HOUR_MS),
      ],
    });
  const cells = (history: QuotaHistory) => cellsOf(rowOf(render(history), 'Claude, pace'));

  test('shows nothing at all while there is no forecast', () => {
    const copy = text(render(fixture()));
    expect(copy).not.toContain('Runs out');
    expect(copy).not.toMatch(/collect/i);
  });

  test('counts down when the week runs out within a day', () => {
    // 10% -> 70% in a day is 2.5 points an hour, and 30 are left.
    const [, week] = cells(pace(10, 70));
    expect(week.copy).toContain('Runs out in 12h 0m');
    expect(week.copy.indexOf('Resets')).toBeLessThan(week.copy.indexOf('Runs out'));
  });

  test('names the day and time when it is a day or more away', () => {
    const [, week] = cells(pace(40, 70));
    expect(week.copy).toContain('Runs out Mon 7, 15.56 (in 1d 0h)');
  });

  test('is not on the 5-hour cell', () => {
    const [fiveHour] = cells(pace(10, 70));
    expect(fiveHour.copy).toContain('50% left');
    expect(fiveHour.copy).not.toContain('Runs out');
  });

  test('is absent when the pace does not use the week up before the reset', () => {
    expect(text(render(pace(10, 20)))).not.toContain('Runs out');
  });
});

describe('an account with an error', () => {
  test('shows the error in place of its meters', () => {
    const history = fixture();
    const failing: QuotaHistory = {
      ...history,
      accounts: history.accounts.map((a) =>
        a.id === 'a2' ? { ...a, lastError: 'token expired' } : a
      ),
    };
    const markup = render(failing);
    const row = rowOf(markup, 'Claude, secretz.main');
    expect(row).toContain('role="alert"');
    expect(text(row)).toBe('secretz.main secretz.main: token expired');
    expect(cellsOf(row)).toHaveLength(0);
    expect(cellsOf(rowOf(markup, 'Claude, flowyourminds'))).toHaveLength(2);
  });
});

describe('the header', () => {
  const clockAt = (format: ClockFormat, locale = 'en') =>
    createTimeFormat(locale).clock(NOW, format);

  test('shows the header clock with English names and Indonesian conventions', () => {
    const markup = render(fixture());
    expect(text(markup)).toContain('Dashi Sun 6, 15.56 5 hours');
    expect(markup).toContain('title="Sunday, 6 December 2026 at 15.56.10"');
  });

  test('offers five formats of the same instant', () => {
    expect(clockAt('short24')).toBe('Sun 6, 15:56');
    expect(clockAt('short12')).toBe('Sun 6, 3:56 PM');
    expect(clockAt('long')).toBe('Sun, Dec 6, 15:56');
    expect(clockAt('iso')).toBe('2026-12-06 15:56');
    expect(clockAt('time')).toBe('15:56 UTC');
  });

  test('names weekdays and months in the interface language', () => {
    expect(clockAt('long', 'ru')).toMatch(/дек/);
    expect(clockAt('long', 'ru')).not.toBe(clockAt('long'));
    expect(clockAt('short24', 'ru')).not.toBe(clockAt('short24'));
  });

  test('cycles through every format and back', () => {
    let format: ClockFormat = CLOCK_FORMATS[0];
    const seen = CLOCK_FORMATS.map(() => (format = nextClockFormat(format)));
    expect(new Set(seen).size).toBe(CLOCK_FORMATS.length);
    expect(format).toBe(CLOCK_FORMATS[0]);
  });

  test('falls back to the default for a stored value it does not know', () => {
    expect(parseClockFormat('bogus')).toBe('short24');
    expect(parseClockFormat('iso')).toBe('iso');
  });

  test('renders the chosen format, and a button only when it can change', () => {
    const withFormat = (clockFormat: ClockFormat, onClockFormatChange?: () => void) =>
      renderToStaticMarkup(
        createElement(PoolScreen, {
          history: fixture(),
          problem: null,
          loading: false,
          nowMs: NOW,
          clockFormat,
          onClockFormatChange,
        })
      );
    expect(text(withFormat('iso'))).toContain('2026-12-06 15:56');
    expect(withFormat('iso')).not.toContain('aria-label="Clock format"');
    expect(withFormat('iso', () => {})).toContain('aria-label="Clock format"');
  });

  test('shows the local date and time', () => {
    const markup = render(fixture());
    expect(text(markup)).toContain('Dashi Sun 6, 15.56');
    expect(markup).toContain('dateTime="2026-12-06T15:56:10.000Z"');
  });
});

describe('streamer mode', () => {
  const renderWith = (streamerMode: boolean) =>
    renderToStaticMarkup(
      createElement(PoolScreen, {
        history: fixture(),
        problem: null,
        loading: false,
        nowMs: NOW,
        streamerMode,
        onStreamerModeChange: () => {},
      })
    );

  test('marks every row, and no row when off', () => {
    expect(renderWith(true).match(/data-streamer/g)).toHaveLength(3);
    expect(renderWith(false)).not.toContain('data-streamer');
  });

  test('the toggle reports its state', () => {
    expect(renderWith(true)).toContain('aria-pressed="true"');
    expect(renderWith(false)).toContain('aria-pressed="false"');
    expect(renderWith(false)).toContain('aria-label="Streamer mode"');
  });

  test('hides the toggle when nothing can change it', () => {
    expect(render(fixture())).not.toContain('aria-pressed');
  });
});

describe('stale data', () => {
  const newest = (history: QuotaHistory) => history.samples[history.samples.length - 1].atMs;

  test('says how long ago when the newest sample is over 30 minutes old', () => {
    const history = fixture();
    expect(text(render(history, { nowMs: newest(history) + 31 * MINUTE_MS }))).toContain(
      'Updated 31 min ago'
    );
  });

  test('says nothing at 30 minutes or less', () => {
    const history = fixture();
    expect(text(render(history, { nowMs: newest(history) + 30 * MINUTE_MS }))).not.toContain(
      'Updated'
    );
    expect(text(render(history))).not.toContain('Updated');
  });
});

describe('page states', () => {
  test('a hub without the endpoint gets an actionable error line and no rows', () => {
    const markup = render(null, { problem: { kind: 'unsupported' } });
    expect(markup).toContain('role="alert"');
    expect(text(markup)).toContain(
      'This hub cannot report quota history. Update the hub, then refresh.'
    );
    expect(markup).not.toContain('<li');
  });

  test('a failed load shows its message and keeps the last good rows', () => {
    const markup = render(fixture(), { problem: { kind: 'failed', message: 'bad gateway' } });
    expect(text(markup)).toContain('Could not load quota history: bad gateway');
    expect(labelsOf(markup)).toHaveLength(3);
  });

  test('no enabled accounts says so', () => {
    const history = { ...fixture(), accounts: [], samples: [] };
    expect(text(render(history))).toContain('No Claude or Codex accounts yet.');
  });
});
