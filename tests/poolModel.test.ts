import { describe, expect, test } from 'bun:test';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import { HOUR_MS, WEEK_MS, providerPools, weeklyStates } from '../src/features/pool/poolModel';
import type {
  AccountId,
  PoolAccount,
  ProviderPool,
  QuotaHistory,
  QuotaSample,
} from '../src/features/pool/types';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const NOW = FIXTURE_NOW_MS;

const fixture = () => parseQuotaHistory(buildPoolFixture());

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

describe('providers and accounts', () => {
  test('providers come Claude first, then Codex', () => {
    expect(providerPools(fixture()).map((p) => p.provider)).toEqual(['claude', 'codex']);
  });

  test('disabled accounts leave their provider, and a provider with none left is gone', () => {
    const history = fixture();
    const disabled = (ids: string[]): QuotaHistory => ({
      ...history,
      accounts: history.accounts.map((a) => (ids.includes(a.id) ? { ...a, disabled: true } : a)),
    });
    expect(providerPools(disabled(['a2']))[0].accounts.map((a) => a.id)).toEqual(['a1']);
    expect(providerPools(disabled(['a3'])).map((p) => p.provider)).toEqual(['claude']);
  });

  test('a weekly window that ended since the last sample counts as full again', () => {
    const pool = poolOf([account('a')], [weekly('a', 1, 80, -2)]);
    const [state] = weeklyStates(pool, NOW);
    expect(state.remaining).toBe(100);
    expect(state.resetsAtMs).toBe(NOW - 2 * HOUR_MS + WEEK_MS);
  });
});
