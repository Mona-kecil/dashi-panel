import { describe, expect, test } from 'bun:test';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import {
  HOUR_MS,
  WEEK_MS,
  buildPoolView,
  poolValueAt,
  projectPool,
  providerPools,
  weeklyStates,
} from '../src/features/pool/poolModel';
import type {
  AccountId,
  PoolAccount,
  PoolView,
  ProviderPool,
  QuotaHistory,
  QuotaSample,
  WeeklyState,
} from '../src/features/pool/types';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const NOW = FIXTURE_NOW_MS;
const at = (iso: string) => Date.parse(iso);

const fixture = () => parseQuotaHistory(buildPoolFixture());
const viewOf = (history: QuotaHistory, provider: 'claude' | 'codex'): PoolView => {
  const pool = providerPools(history).find((p) => p.provider === provider);
  if (!pool) throw new Error(`no ${provider} pool`);
  return buildPoolView(pool, history.nowMs);
};

// Small hand-made pools for cases the fixture does not isolate.
const account = (id: string, label = id): PoolAccount => ({
  id: id as AccountId,
  provider: 'claude',
  label,
  disabled: false,
  lastError: null,
});
const weekly = (id: string, hoursAgo: number, used: number, resetsInHours: number | null) =>
  ({
    atMs: NOW - hoursAgo * HOUR_MS,
    account: id as AccountId,
    window: 'weekly',
    usedPercent: used,
    resetsAtMs: resetsInHours === null ? null : NOW + resetsInHours * HOUR_MS,
    windowSeconds: 604800,
  }) satisfies QuotaSample;
const poolOf = (accounts: PoolAccount[], samples: QuotaSample[]): ProviderPool => ({
  provider: 'claude',
  accounts,
  samples,
});
const state = (id: string, remaining: number, resetsInHours: number | null): WeeklyState => ({
  account: id as AccountId,
  label: id,
  remaining,
  resetsAtMs: resetsInHours === null ? null : NOW + resetsInHours * HOUR_MS,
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

describe('pooled remaining', () => {
  test('Claude holds 98% of 200% (one account empty, one at 97.6%)', () => {
    const claude = viewOf(fixture(), 'claude');
    expect(Math.round(claude.remaining)).toBe(98);
    expect(claude.capacity).toBe(200);
    expect(claude.accountCount).toBe(2);
  });

  test('Codex holds 88% of 100%', () => {
    const codex = viewOf(fixture(), 'codex');
    expect(Math.round(codex.remaining)).toBe(88);
    expect(codex.capacity).toBe(100);
  });

  test('cards come Claude first, then Codex', () => {
    expect(providerPools(fixture()).map((p) => p.provider)).toEqual(['claude', 'codex']);
  });

  test('disabled accounts leave the pool, and a provider with none left has no card', () => {
    const history = fixture();
    const disabled = (ids: string[]): QuotaHistory => ({
      ...history,
      accounts: history.accounts.map((a) => (ids.includes(a.id) ? { ...a, disabled: true } : a)),
    });

    const claude = viewOf(disabled(['a2']), 'claude');
    expect(claude.accountCount).toBe(1);
    expect(claude.capacity).toBe(100);
    expect(claude.remaining).toBe(0);

    expect(providerPools(disabled(['a3'])).map((p) => p.provider)).toEqual(['claude']);
  });

  test('a weekly window that ended since the last sample counts as full again', () => {
    const pool = poolOf(
      [account('a')],
      [weekly('a', 1, 80, -2)] // reset two hours ago, sample is older than that
    );
    const [state] = weeklyStates(pool, NOW);
    expect(state.remaining).toBe(100);
    expect(state.resetsAtMs).toBe(NOW - 2 * HOUR_MS + WEEK_MS);
  });
});

describe('recorded series', () => {
  test('has one point per recorder pass, summing weekly remaining across accounts', () => {
    const history = fixture();
    const claude = viewOf(history, 'claude');
    const passes = new Set(
      history.samples
        .filter((s) => s.window === 'weekly' && ['a1', 'a2'].includes(s.account))
        .map((s) => s.atMs)
    );
    const inWindow = claude.recorded.filter((p) => p.atMs >= claude.domain.startMs);
    expect(inWindow.length).toBeGreaterThan(400);
    expect(inWindow.length).toBeLessThanOrEqual(passes.size);
    expect(claude.recorded[claude.recorded.length - 1]).toEqual({ atMs: NOW, remaining: 97.6 });
  });

  test('shows the pool regaining quota when an account reset between passes', () => {
    const claude = viewOf(fixture(), 'claude');
    const before = claude.recorded.find((p) => p.atMs === at('2026-12-05T22:50:00Z'));
    const after = claude.recorded.find((p) => p.atMs === at('2026-12-05T23:10:00Z'));
    expect(after!.remaining - before!.remaining).toBeGreaterThan(80);
  });
});

describe('burn rate, last 3h', () => {
  test('is the pooled weekly percentage points consumed per hour', () => {
    // 10 -> 13 -> 15 -> 16.5 over exactly three hours.
    const pool = poolOf(
      [account('a')],
      [
        weekly('a', 3, 10, 100),
        weekly('a', 2, 13, 100),
        weekly('a', 1, 15, 100),
        weekly('a', 0, 16.5, 100),
      ]
    );
    expect(buildPoolView(pool, NOW).burnPerHour).toBeCloseTo(6.5 / 3, 6);
  });

  test('adds up accounts, and counts what was used after a mid-window reset', () => {
    const pool = poolOf(
      [account('a'), account('b')],
      [
        weekly('a', 3, 80, 100),
        weekly('a', 2, 90, 100),
        weekly('a', 1, 4, 100), // reset happened: 4 used since
        weekly('a', 0, 10, 100),
        weekly('b', 3, 50, 100),
        weekly('b', 0, 53, 100),
      ]
    );
    // a: 10 + 4 + 6 = 20 over 3h, b: 3 over 3h
    expect(buildPoolView(pool, NOW).burnPerHour).toBeCloseTo(23 / 3, 6);
  });

  test('is unknown until the history reaches back 3h', () => {
    const pool = poolOf(
      [account('a')],
      [weekly('a', 2, 10, 100), weekly('a', 1, 12, 100), weekly('a', 0, 14, 100)]
    );
    expect(buildPoolView(pool, NOW).burnPerHour).toBeNull();
  });

  test('uses the fixture history: only secretz.main moves, 0.5 points in 3h', () => {
    expect(viewOf(fixture(), 'claude').burnPerHour).toBeCloseTo(0.5 / 3, 4);
  });

  test('the fixture has no burn rate once only the last two hours are kept', () => {
    const history = fixture();
    const recent = {
      ...history,
      samples: history.samples.filter((s) => s.atMs > NOW - 2 * HOUR_MS),
    };
    expect(viewOf(recent, 'claude').burnPerHour).toBeNull();
  });
});

describe('projection', () => {
  const END = NOW + 168 * HOUR_MS;
  const hours = (n: number) => NOW + n * HOUR_MS;

  test('is flat between resets while the burn rate is unknown', () => {
    const { points, jumps } = projectPool(
      [state('a', 40, 48), state('b', 60, null)],
      NOW,
      null,
      END
    );
    expect(points.slice(0, 2).map((p) => p.remaining)).toEqual([100, 100]);
    expect(jumps.map((j) => [j.atMs, j.gained])).toEqual([[hours(48), 60]]);
  });

  test('drains at the burn rate, never takes an account below 0, and jumps to 100% at each reset', () => {
    // 2 points/hour split over the accounts that still have quota.
    const states = [state('a', 10, 48), state('b', 50, 96)];
    const projection = projectPool(states, NOW, 2, END);

    expect(Math.min(...projection.points.map((p) => p.remaining))).toBeGreaterThanOrEqual(0);

    // a runs dry first (10h at 1 point/hour each), then b, 40 points at 2/hour later.
    expect(projection.empties.slice(0, 2).map((e) => [e.account, e.atMs])).toEqual([
      ['a', hours(10)],
      ['b', hours(30)],
    ]);

    // Both are empty when a resets at 48h: the pool regains 100 in a vertical jump.
    expect(projection.jumps[0]).toMatchObject({ atMs: hours(48), gained: 100, accounts: ['a'] });
    const jumpPoints = projection.points.filter((p) => p.atMs === hours(48));
    expect(jumpPoints.map((p) => p.remaining)).toEqual([0, 100]);

    // a drained alone at 2/hour for 48h before b resets at 96h.
    expect(projection.jumps[1]).toMatchObject({ atMs: hours(96), gained: 100, accounts: ['b'] });
    const second = projection.points.filter((p) => p.atMs === hours(96));
    expect(second[0].remaining).toBeCloseTo(4, 6);
    expect(second[1].remaining).toBeCloseTo(104, 6);
  });

  test('keeps projecting weekly resets (reset + 7 days) until the axis ends', () => {
    const week = projectPool([state('a', 50, 24)], NOW, 1, NOW + 7 * 24 * HOUR_MS);
    expect(week.jumps.map((j) => j.atMs)).toEqual([hours(24)]);

    const longer = projectPool([state('a', 50, 12)], NOW, 1, NOW + 16 * 24 * HOUR_MS);
    expect(longer.jumps.map((j) => [j.atMs, Math.round(j.gained)])).toEqual([
      [hours(12), 62],
      [hours(12) + WEEK_MS, 100],
      [hours(12) + 2 * WEEK_MS, 100],
    ]);
  });

  test('ends at the axis end and starts at now with the current pool', () => {
    const { points } = projectPool([state('a', 40, null), state('b', 25, null)], NOW, 1, END);
    expect(points[0]).toEqual({ atMs: NOW, remaining: 65 });
    expect(points[points.length - 1].atMs).toBe(END);
  });

  test('merges accounts that reset at the same instant into one jump', () => {
    const { jumps } = projectPool([state('a', 20, 24), state('b', 70, 24)], NOW, null, END);
    expect(jumps).toHaveLength(1);
    expect(jumps[0].gained).toBe(110);
  });
});

describe('first empty', () => {
  test('names an account that is already empty and when it is back', () => {
    const claude = viewOf(fixture(), 'claude');
    expect(claude.firstEmpty).toEqual({
      kind: 'empty-now',
      label: 'flowyourminds',
      backAtMs: at('2026-12-08T23:00:00Z'),
      others: 0,
    });
  });

  test('counts the other empty accounts and names the one back soonest', () => {
    const pool = poolOf(
      [account('a'), account('b'), account('c')],
      [weekly('a', 0, 100, 50), weekly('b', 0, 100, 20), weekly('c', 0, 100, 80)]
    );
    expect(buildPoolView(pool, NOW).firstEmpty).toMatchObject({
      kind: 'empty-now',
      label: 'b',
      others: 2,
    });
  });

  test('otherwise names the account the projection runs dry first, and when', () => {
    // a has 6 points left and the pool burns 3/hour split over two live accounts.
    const pool = poolOf(
      [account('a'), account('b')],
      [
        weekly('a', 3, 90, 100),
        weekly('a', 0, 94, 100),
        weekly('b', 3, 10, 100),
        weekly('b', 0, 20, 100),
      ]
    );
    const view = buildPoolView(pool, NOW);
    expect(view.burnPerHour).toBeCloseTo(14 / 3, 6);
    expect(view.firstEmpty).toMatchObject({ kind: 'projected', label: 'a' });
    // 6 points left, 14/3 per hour split two ways.
    const expectedMs = NOW + (6 / (14 / 3 / 2)) * HOUR_MS;
    expect(view.firstEmpty.kind === 'projected' && view.firstEmpty.atMs).toBeCloseTo(
      expectedMs,
      -2
    );
  });

  test('is none when nothing runs dry before the axis ends', () => {
    expect(viewOf(fixture(), 'codex').firstEmpty).toEqual({ kind: 'none' });
  });
});

describe('next reset', () => {
  test('is the amount the pool regains at the soonest weekly reset', () => {
    const claude = viewOf(fixture(), 'claude');
    expect(claude.nextReset).toEqual({ atMs: at('2026-12-08T23:00:00Z'), gained: 100 });
  });

  test('is less than 100 when the account that resets still has quota, and counts what the burn drains first', () => {
    const codex = viewOf(fixture(), 'codex');
    const resetMs = at('2026-12-10T17:36:08Z');
    expect(codex.nextReset!.atMs).toBe(resetMs);
    const drained = codex.burnPerHour! * ((resetMs - NOW) / HOUR_MS);
    expect(codex.nextReset!.gained).toBeCloseTo(12 + drained, 4);
    expect(codex.nextReset!.gained).toBeLessThan(100);
  });
});

describe('reset call-outs', () => {
  test('a reset that regains under 1% is drawn but not labeled or reported', () => {
    const end = NOW + 7 * 24 * HOUR_MS;
    const { points, jumps } = projectPool([state('a', 99.9, 10), state('b', 50, 50)], NOW, 0, end);
    expect(jumps.map((j) => j.gained)).toEqual([50]);
    const afterA = points.filter((p) => p.atMs === NOW + 10 * HOUR_MS).at(-1);
    expect(afterA?.remaining).toBeCloseTo(150, 4);
  });
});

describe('5-hour state', () => {
  test('reports the live account, not the one whose weekly quota is gone', () => {
    expect(viewOf(fixture(), 'claude').fiveHour).toEqual({
      label: 'secretz.main',
      remaining: 82,
      resetsAtMs: at('2026-12-06T20:00:00Z'),
    });
  });

  test('is absent when the provider has no session window', () => {
    expect(viewOf(fixture(), 'codex').fiveHour).toBeNull();
  });
});

describe('chart cursor', () => {
  const claude = viewOf(fixture(), 'claude');

  test('reads the recorded pool in the past', () => {
    const value = poolValueAt(claude, at('2026-12-06T15:10:00Z') - HOUR_MS);
    expect(value?.projected).toBe(false);
    expect(value!.remaining).toBeCloseTo(97.6 + 0.1, 0);
  });

  test('marks values after now as projected, and shows the reset jump', () => {
    const before = poolValueAt(claude, at('2026-12-08T22:59:00Z'));
    const after = poolValueAt(claude, at('2026-12-08T23:00:00Z'));
    expect(before?.projected).toBe(true);
    expect(after!.remaining - before!.remaining).toBeGreaterThan(90);
  });

  test('has no value before the history starts', () => {
    expect(poolValueAt(claude, claude.domain.startMs - 10 * 24 * HOUR_MS)).toBeNull();
  });
});
