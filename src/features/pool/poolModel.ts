/** Pure quota math. No React, no I/O, no clock: every function takes `nowMs` explicitly. */
import type {
  AccountId,
  EpochMs,
  PoolProvider,
  ProviderPool,
  QuotaHistory,
  QuotaSample,
  QuotaWindowKind,
  SessionState,
  WeeklyState,
} from './types';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;
/** How far back the page reads history: a day of weekly samples for the forecast, plus slack. */
export const HISTORY_LOOKBACK_MS = DAY_MS + HOUR_MS;

const FULL = 100;
const PROVIDER_ORDER: readonly PoolProvider[] = ['claude', 'codex'];

/** One pool per provider that has an enabled account, Claude first. Disabled accounts are out. */
export const providerPools = (history: QuotaHistory): ProviderPool[] =>
  PROVIDER_ORDER.flatMap((provider) => {
    const accounts = history.accounts.filter(
      (account) => account.provider === provider && !account.disabled
    );
    if (accounts.length === 0) return [];
    const ids = new Set<AccountId>(accounts.map((account) => account.id));
    return [{ provider, accounts, samples: history.samples.filter((s) => ids.has(s.account)) }];
  });

const last = <T>(items: T[]): T | undefined => items[items.length - 1];

const samplesOf = (
  pool: ProviderPool,
  account: AccountId,
  window: QuotaWindowKind,
  nowMs: EpochMs
): QuotaSample[] =>
  pool.samples.filter((s) => s.account === account && s.window === window && s.atMs <= nowMs);

/** A weekly window that ended since the sample was recorded has started again at full quota. */
const rollWeekly = (sample: QuotaSample, nowMs: EpochMs) => {
  const { resetsAtMs } = sample;
  if (resetsAtMs === null || resetsAtMs > nowMs) {
    return { remaining: FULL - sample.usedPercent, resetsAtMs };
  }
  const periods = Math.floor((nowMs - resetsAtMs) / WEEK_MS) + 1;
  return { remaining: FULL, resetsAtMs: resetsAtMs + periods * WEEK_MS };
};

export const weeklyStates = (pool: ProviderPool, nowMs: EpochMs): WeeklyState[] =>
  pool.accounts.flatMap((account) => {
    const sample = last(samplesOf(pool, account.id, 'weekly', nowMs));
    return sample
      ? [{ account: account.id, label: account.label, ...rollWeekly(sample, nowMs) }]
      : [];
  });

export const sessionStates = (pool: ProviderPool, nowMs: EpochMs): SessionState[] =>
  pool.accounts.flatMap((account) => {
    const sample = last(samplesOf(pool, account.id, 'session', nowMs));
    if (!sample) return [];
    const base = { account: account.id, label: account.label };
    if (sample.resetsAtMs !== null && sample.resetsAtMs <= nowMs) {
      return [{ ...base, remaining: FULL, resetsAtMs: null }];
    }
    return [{ ...base, remaining: FULL - sample.usedPercent, resetsAtMs: sample.resetsAtMs }];
  });
