import { describe, expect, test } from 'bun:test';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import {
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  accountViews,
  staleMinutes,
} from '../src/features/pool/poolModel';
import type { QuotaHistory } from '../src/features/pool/types';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const NOW = FIXTURE_NOW_MS;
const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();

const fixture = () => parseQuotaHistory(buildPoolFixture());

type RawAccount = ReturnType<typeof buildPoolFixture>['accounts'][number];
type RawSample = Record<string, unknown>;

/** A history with only the given raw accounts and samples, parsed through the real boundary. */
const historyOf = (accounts: Partial<RawAccount>[], samples: RawSample[]): QuotaHistory =>
  parseQuotaHistory({
    now: iso(NOW),
    interval_seconds: 600,
    accounts: accounts.map((a, i) => ({
      id: `x${i}`,
      provider: 'claude',
      label: `acct${i}`,
      disabled: false,
      last_error: null,
      ...a,
    })),
    samples,
  });

const weeklySample = (account: string, hoursAgo: number, used: number, resetsAtMs: number) => ({
  at: iso(NOW - hoursAgo * HOUR_MS),
  account,
  window: 'weekly',
  used_percent: used,
  resets_at: iso(resetsAtMs),
  window_seconds: 604800,
});

describe('quota history boundary', () => {
  test('parses the hub body into typed, time-ordered samples', () => {
    const history = fixture();
    expect(history.nowMs).toBe(NOW);
    expect(history.accounts.map((a) => a.label)).toEqual([
      'flowyourminds',
      'secretz.main',
      'flowyourminds',
    ]);
    const times = history.samples.map((s) => s.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  test('drops accounts of other providers and samples it cannot read', () => {
    const body = buildPoolFixture();
    const raw = {
      ...body,
      accounts: [
        ...body.accounts,
        { id: 'x1', provider: 'gemini', label: 'other', disabled: false, last_error: null },
      ],
      samples: [...body.samples, { at: 'not a time', account: 'a1', window: 'weekly' }],
    };
    const history = parseQuotaHistory(raw);
    expect(history.accounts).toHaveLength(3);
    expect(history.samples).toHaveLength(body.samples.length);
  });

  test('rejects a body that is not quota history', () => {
    expect(() => parseQuotaHistory({ error: 'nope' })).toThrow();
    expect(() => parseQuotaHistory(null)).toThrow();
  });
});

describe('account rows', () => {
  const views = () => accountViews(fixture(), NOW);

  test('lists Claude accounts by label, then Codex, with the quota left in each window', () => {
    expect(views()).toEqual([
      {
        id: 'a1',
        provider: 'claude',
        label: 'flowyourminds',
        fiveHour: { left: 78, resetsAtMs: at('2026-12-06T20:40:00Z') },
        week: { left: 97, resetsAtMs: at('2026-12-08T23:00:00Z') },
        runsOutAtMs: null,
        error: null,
      },
      {
        id: 'a2',
        provider: 'claude',
        label: 'secretz.main',
        fiveHour: { left: 12, resetsAtMs: at('2026-12-06T20:00:00Z') },
        week: { left: 88, resetsAtMs: at('2026-12-12T23:00:00Z') },
        runsOutAtMs: null,
        error: null,
      },
      {
        id: 'a3',
        provider: 'codex',
        label: 'flowyourminds',
        fiveHour: null,
        week: { left: 88, resetsAtMs: at('2026-12-10T17:36:08Z') },
        runsOutAtMs: null,
        error: null,
      },
    ]);
  });

  test('rounds the quota left to a whole percent (88.3% used is 12% left)', () => {
    expect(views()[1].fiveHour?.left).toBe(12);
  });

  test('keeps the fixed order whatever the hub lists first or however full the accounts are', () => {
    const history = historyOf(
      [
        { id: 'c', provider: 'codex', label: 'b' },
        { id: 'z', provider: 'claude', label: 'zed' },
        { id: 'c2', provider: 'codex', label: 'a' },
        { id: 'a', provider: 'claude', label: 'alpha' },
      ],
      []
    );
    expect(accountViews(history, NOW).map((v) => [v.provider, v.label])).toEqual([
      ['claude', 'alpha'],
      ['claude', 'zed'],
      ['codex', 'a'],
      ['codex', 'b'],
    ]);
  });

  test('leaves disabled accounts out', () => {
    const history = fixture();
    const disabled: QuotaHistory = {
      ...history,
      accounts: history.accounts.map((a) => (a.id === 'a2' ? { ...a, disabled: true } : a)),
    };
    expect(accountViews(disabled, NOW).map((v) => v.id)).toEqual(['a1', 'a3']);
  });

  test('a window that ended since its sample counts as full, with no reset until the next sample', () => {
    const history = historyOf(
      [{ id: 'a' }],
      [
        weeklySample('a', 2, 80, NOW - HOUR_MS),
        {
          at: iso(NOW - 2 * HOUR_MS),
          account: 'a',
          window: 'session',
          used_percent: 99,
          resets_at: iso(NOW - 30 * MINUTE_MS),
          window_seconds: 18000,
        },
      ]
    );
    expect(accountViews(history, NOW)[0]).toMatchObject({
      fiveHour: { left: 100, resetsAtMs: null },
      week: { left: 100, resetsAtMs: null },
      runsOutAtMs: null,
    });
  });

  test('uses the latest sample of each window', () => {
    const history = historyOf(
      [{ id: 'a' }],
      [
        weeklySample('a', 3, 10, NOW + DAY_MS),
        weeklySample('a', 2, 20, NOW + DAY_MS),
        weeklySample('a', 1, 30, NOW + DAY_MS),
      ]
    );
    expect(accountViews(history, NOW)[0].week?.left).toBe(70);
  });

  test('carries the account error', () => {
    const history = fixture();
    const failing: QuotaHistory = {
      ...history,
      accounts: history.accounts.map((a) =>
        a.id === 'a1' ? { ...a, lastError: 'token expired' } : a
      ),
    };
    expect(accountViews(failing, NOW)[0].error).toBe('token expired');
  });
});

describe('weekly forecast', () => {
  const RESET = NOW + 2 * DAY_MS;
  /** Used percent samples for one account, hourly, from `fromHoursAgo` back to now. */
  const hourly = (fromHoursAgo: number, usedAt: (hoursAgo: number) => number, resetsAtMs = RESET) =>
    Array.from({ length: fromHoursAgo + 1 }, (_, i) => fromHoursAgo - i).map((hoursAgo) =>
      weeklySample('a', hoursAgo, usedAt(hoursAgo), resetsAtMs)
    );
  const forecast = (samples: RawSample[]) =>
    accountViews(historyOf([{ id: 'a' }], samples), NOW)[0].runsOutAtMs;

  test('is unknown until the window has a day of history', () => {
    expect(forecast(hourly(23, (h) => 70 - h * 2))).toBeNull();
  });

  test('is when the pace of the last day uses up the week, if that is before the reset', () => {
    // 40% -> 70% over 24h is 1.25 points an hour, and 30 points are left.
    const used = (h: number) => 70 - (h * 30) / 24;
    expect(forecast(hourly(24, used))).toBe(NOW + 24 * HOUR_MS);
  });

  test('is unknown when the pace would not use the week up before the reset', () => {
    expect(forecast(hourly(24, (h) => 20 - (h * 10) / 24))).toBeNull();
  });

  test('is unknown when nothing was used', () => {
    expect(forecast(hourly(24, () => 30))).toBeNull();
  });

  test('is unknown once the week is used up', () => {
    expect(forecast(hourly(24, (h) => 100 - (h * 30) / 24))).toBeNull();
  });

  // The old window ran from 10% to 95% in the 25 hours up to a reset 6h ago. The new one has
  // used 60% in 5h. Measured against the old window's samples that is a fast, early run-out.
  const oldWindow = (resetsAtMs: number) =>
    Array.from({ length: 20 }, (_, i) => weeklySample('a', 30 - i, 10 + (i * 85) / 19, resetsAtMs));
  const newWindow = (resetsAtMs: number) => hourly(5, (h) => 60 - h * 12, resetsAtMs);

  test('ignores samples from before a reset (resets_at changed)', () => {
    expect(forecast([...oldWindow(NOW - 6 * HOUR_MS), ...newWindow(RESET)])).toBeNull();
  });

  test('ignores samples from before a drop in used, even with the same resets_at', () => {
    expect(forecast([...oldWindow(RESET), ...newWindow(RESET)])).toBeNull();
  });

  test('forecasts from the new window once it is a day old', () => {
    const before = Array.from({ length: 6 }, (_, i) =>
      weeklySample('a', 30 - i, 80 + i, NOW - 26 * HOUR_MS)
    );
    // 30% -> 60% over 24h is 1.25 points an hour, and 40 points are left.
    const window = hourly(24, (h) => 60 - (h * 30) / 24);
    expect(forecast([...before, ...window])).toBe(NOW + 32 * HOUR_MS);
  });

  test('does not mistake a reset_at that jitters by seconds for a new window', () => {
    const used = (h: number) => 70 - (h * 30) / 24;
    const samples = hourly(24, used).map((s, i) => ({
      ...s,
      resets_at: iso(RESET + (i % 3) * 1000),
    }));
    expect(forecast(samples)).toBe(NOW + 24 * HOUR_MS);
  });

  test('uses the samples of each account alone', () => {
    const fast = hourly(24, (h) => 70 - (h * 30) / 24);
    const slow = hourly(24, (h) => 10 - (h * 1) / 24).map((s) => ({ ...s, account: 'b' }));
    const history = historyOf([{ id: 'a' }, { id: 'b' }], [...fast, ...slow]);
    const [a, b] = accountViews(history, NOW);
    expect(a.runsOutAtMs).toBe(NOW + 24 * HOUR_MS);
    expect(b.runsOutAtMs).toBeNull();
  });
});

describe('stale data', () => {
  const stale = (minutes: number) => {
    const history = fixture();
    return staleMinutes(history, history.samples.at(-1)!.atMs + minutes * MINUTE_MS);
  };

  test('is quiet while the newest sample is at most 30 minutes old', () => {
    expect(stale(6)).toBeNull();
    expect(stale(30)).toBeNull();
  });

  test('reports whole minutes past 30', () => {
    expect(stale(31)).toBe(31);
    expect(stale(95)).toBe(95);
  });

  test('is quiet with no samples at all', () => {
    expect(staleMinutes({ ...fixture(), samples: [] }, NOW)).toBeNull();
  });
});
