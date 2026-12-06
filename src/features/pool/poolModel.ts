/** Pure quota math. No React, no I/O, no clock: every function takes `nowMs` explicitly. */
import type {
  AccountId,
  AccountView,
  EpochMs,
  Meter,
  PoolAccount,
  PoolProvider,
  QuotaHistory,
  QuotaSample,
  QuotaWindowKind,
} from './types';

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** How far back the page reads history: a day of weekly samples for the forecast, plus slack. */
export const HISTORY_LOOKBACK_MS = DAY_MS + HOUR_MS;
/** The newest sample is older than this when the recorder has stopped. */
export const STALE_AFTER_MS = 30 * MINUTE_MS;

const PROVIDER_ORDER: readonly PoolProvider[] = ['claude', 'codex'];
/** `resets_at` jitters by seconds between samples of one window; a real reset moves it by days. */
const SAME_RESET_TOLERANCE_MS = MINUTE_MS;

const last = <T>(items: T[]): T | undefined => items[items.length - 1];

/** A window that ended since its sample was recorded has started again at full quota. */
const meterOf = (sample: QuotaSample | undefined, nowMs: EpochMs): Meter | null => {
  if (!sample) return null;
  if (sample.resetsAtMs !== null && sample.resetsAtMs <= nowMs) {
    return { left: 100, resetsAtMs: null };
  }
  return { left: Math.round(100 - sample.usedPercent), resetsAtMs: sample.resetsAtMs };
};

const sameResets = (a: EpochMs | null, b: EpochMs | null): boolean =>
  a === null || b === null ? a === b : Math.abs(a - b) <= SAME_RESET_TOLERANCE_MS;

/**
 * The newest samples that belong to one weekly window. Walking back, a changed `resets_at` or a
 * drop in `used` means the window reset in between, so everything before it is another window.
 */
const currentWindow = (samples: QuotaSample[]): QuotaSample[] => {
  let start = samples.length - 1;
  while (
    start > 0 &&
    samples[start - 1].usedPercent <= samples[start].usedPercent &&
    sameResets(samples[start - 1].resetsAtMs, samples[start].resetsAtMs)
  ) {
    start -= 1;
  }
  return samples.slice(start);
};

/**
 * When the week runs out at the pace of the last day, or null. Needs a sample of this window at
 * least a day old, and the run-out has to land before the window resets.
 */
const runsOutAt = (weekly: QuotaSample[], nowMs: EpochMs): EpochMs | null => {
  const window = currentWindow(weekly);
  const latest = last(window);
  if (!latest || latest.resetsAtMs === null) return null;
  const baseline = last(window.filter((s) => s.atMs <= nowMs - DAY_MS));
  if (!baseline) return null;
  const rate = (latest.usedPercent - baseline.usedPercent) / (latest.atMs - baseline.atMs);
  if (rate <= 0) return null;
  const runsOutAtMs = nowMs + (100 - latest.usedPercent) / rate;
  return runsOutAtMs < latest.resetsAtMs ? runsOutAtMs : null;
};

const byProviderThenLabel = (a: PoolAccount, b: PoolAccount): number =>
  PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider) ||
  a.label.localeCompare(b.label);

/** One row per enabled account: Claude by label, then Codex by label. */
export const accountViews = (history: QuotaHistory, nowMs: EpochMs): AccountView[] => {
  const samples = new Map<string, QuotaSample[]>();
  for (const sample of history.samples) {
    if (sample.atMs > nowMs) continue;
    const key = `${sample.account}|${sample.window}`;
    const group = samples.get(key);
    if (group) group.push(sample);
    else samples.set(key, [sample]);
  }
  const of = (id: AccountId, window: QuotaWindowKind) => samples.get(`${id}|${window}`) ?? [];

  return history.accounts
    .filter((account) => !account.disabled)
    .sort(byProviderThenLabel)
    .map((account) => {
      const weekly = of(account.id, 'weekly');
      const week = meterOf(last(weekly), nowMs);
      return {
        id: account.id,
        provider: account.provider,
        label: account.label,
        fiveHour: meterOf(last(of(account.id, 'session')), nowMs),
        week,
        runsOutAtMs: week && week.left > 0 ? runsOutAt(weekly, nowMs) : null,
        error: account.lastError,
      };
    });
};

/** Whole minutes since the newest sample when that is over 30 minutes, else null. */
export const staleMinutes = (history: QuotaHistory, nowMs: EpochMs): number | null => {
  const newest = last(history.samples);
  if (!newest || nowMs - newest.atMs <= STALE_AFTER_MS) return null;
  return Math.floor((nowMs - newest.atMs) / MINUTE_MS);
};
