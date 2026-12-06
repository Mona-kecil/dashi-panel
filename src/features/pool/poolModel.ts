/**
 * Pure quota-pool math. No React, no I/O, no clock: every function takes `nowMs` explicitly.
 * Percentages are percentage points of one account's quota, so a pool of two accounts spans 0..200.
 */
import type {
  AccountId,
  ChartDomain,
  EmptyEvent,
  EpochMs,
  FirstEmpty,
  FiveHourState,
  NextReset,
  PoolAccount,
  PoolPoint,
  PoolProvider,
  PoolView,
  Projection,
  ProviderPool,
  QuotaHistory,
  QuotaSample,
  QuotaWindowKind,
  ResetJump,
  SessionState,
  WeeklyState,
} from './types';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;
export const BURN_WINDOW_MS = 3 * HOUR_MS;
export const CHART_PAST_MS = 3 * DAY_MS;
export const CHART_FUTURE_MS = 7 * DAY_MS;

const FULL = 100;
const EPSILON = 1e-6;
/** Smallest reset gain, in pool percent, worth labeling or reporting as the next reset. */
const MIN_LABELED_GAIN = 1;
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

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const last = <T>(items: T[]): T | undefined => items[items.length - 1];

const lastIndexWhere = <T>(items: T[], test: (item: T) => boolean): number => {
  for (let i = items.length - 1; i >= 0; i -= 1) if (test(items[i])) return i;
  return -1;
};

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

export const poolTotals = (states: WeeklyState[]): { remaining: number; capacity: number } => ({
  remaining: sum(states.map((state) => state.remaining)),
  capacity: states.length * FULL,
});

/**
 * Pooled weekly remaining at every recorder pass. An account counts from its first sample on and
 * keeps its latest value until its next one, so passes that land a few milliseconds apart still
 * produce one step each.
 */
export const recordedSeries = (pool: ProviderPool, nowMs: EpochMs): PoolPoint[] => {
  const weekly = pool.samples.filter((s) => s.window === 'weekly' && s.atMs <= nowMs);
  const latest = new Map<AccountId, number>();
  const points: PoolPoint[] = [];
  weekly.forEach((sample, index) => {
    latest.set(sample.account, FULL - sample.usedPercent);
    if (weekly[index + 1]?.atMs === sample.atMs) return;
    points.push({ atMs: sample.atMs, remaining: sum([...latest.values()]) });
  });
  return points;
};

/** What an account used between two samples. A drop means the window reset in between. */
const consumed = (before: QuotaSample, after: QuotaSample): number =>
  after.usedPercent >= before.usedPercent
    ? after.usedPercent - before.usedPercent
    : after.usedPercent;

/**
 * Pooled weekly percentage points consumed per hour over the last 3h, or null while the history
 * does not reach back 3h. Every account that reported in the window needs a sample from before it.
 */
export const burnPerHour = (pool: ProviderPool, nowMs: EpochMs): number | null => {
  const startMs = nowMs - BURN_WINDOW_MS;
  let rate = 0;
  let reporting = 0;
  for (const account of pool.accounts) {
    const samples = samplesOf(pool, account.id, 'weekly', nowMs);
    const inWindow = samples.filter((s) => s.atMs > startMs);
    if (inWindow.length === 0) continue;
    const baseline = samples[lastIndexWhere(samples, (s) => s.atMs <= startMs)];
    if (!baseline) return null;
    const run = [baseline, ...inWindow];
    const hours = (run[run.length - 1].atMs - baseline.atMs) / HOUR_MS;
    rate += sum(run.slice(1).map((s, i) => consumed(run[i], s))) / hours;
    reporting += 1;
  }
  return reporting > 0 ? rate : null;
};

/**
 * Project the pool from `nowMs` to `endMs`. The burn rate is split evenly across accounts that
 * still have quota, no account goes below 0, and each account returns to 100% at its weekly reset
 * and every 7 days after. A null or zero burn rate keeps the pool flat between resets.
 */
export const projectPool = (
  states: WeeklyState[],
  nowMs: EpochMs,
  burn: number | null,
  endMs: EpochMs
): Projection => {
  const remaining = new Map(states.map((s) => [s.account, s.remaining]));
  const resetsAt = new Map(states.map((s) => [s.account, s.resetsAtMs]));
  const total = () => sum([...remaining.values()]);
  const rate = burn !== null && burn > 0 ? burn : 0;
  const points: PoolPoint[] = [{ atMs: nowMs, remaining: total() }];
  const jumps: ResetJump[] = [];
  const empties: EmptyEvent[] = [];

  let t = nowMs;
  while (t < endMs) {
    const active = states.filter((s) => (remaining.get(s.account) ?? 0) > 0);
    const share = active.length > 0 ? rate / active.length : 0;
    const nextReset = Math.min(Infinity, ...states.flatMap((s) => resetsAt.get(s.account) ?? []));
    const lowest = Math.min(Infinity, ...active.map((s) => remaining.get(s.account) ?? 0));
    const nextEmpty = share > 0 ? t + (lowest / share) * HOUR_MS : Infinity;
    const stepTo = Math.min(nextReset, nextEmpty, endMs);

    const hours = (stepTo - t) / HOUR_MS;
    for (const s of active) {
      remaining.set(s.account, Math.max(0, (remaining.get(s.account) ?? 0) - share * hours));
    }
    t = stepTo;

    const resetting = states.filter((s) => {
      const at = resetsAt.get(s.account);
      return at !== null && at !== undefined && at <= t;
    });
    for (const s of active) {
      const isResetting = resetting.includes(s);
      if (!isResetting && (remaining.get(s.account) ?? 0) <= EPSILON) {
        remaining.set(s.account, 0);
        empties.push({ atMs: t, account: s.account, label: s.label });
      }
    }
    points.push({ atMs: t, remaining: total() });

    if (resetting.length > 0) {
      const gained = sum(resetting.map((s) => FULL - (remaining.get(s.account) ?? 0)));
      for (const s of resetting) {
        remaining.set(s.account, FULL);
        resetsAt.set(s.account, (resetsAt.get(s.account) ?? t) + WEEK_MS);
      }
      if (gained > EPSILON) {
        points.push({ atMs: t, remaining: total() });
      }
      // A reset that regains under 1% is drawn but not called out.
      if (gained >= MIN_LABELED_GAIN) {
        jumps.push({ atMs: t, gained, accounts: resetting.map((s) => s.account) });
      }
    }
  }
  return { points, jumps, empties };
};

/** An account that is empty now wins; otherwise the first account the projection runs dry. */
export const firstEmpty = (states: WeeklyState[], projection: Projection): FirstEmpty => {
  const dry = states
    .filter((s) => s.remaining <= 0)
    .sort(
      (a, b) =>
        (a.resetsAtMs ?? Infinity) - (b.resetsAtMs ?? Infinity) || a.label.localeCompare(b.label)
    );
  if (dry.length > 0) {
    return {
      kind: 'empty-now',
      label: dry[0].label,
      backAtMs: dry[0].resetsAtMs,
      others: dry.length - 1,
    };
  }
  const first = projection.empties[0];
  return first ? { kind: 'projected', label: first.label, atMs: first.atMs } : { kind: 'none' };
};

/** The first weekly reset after now and how much the pool regains at it. */
export const nextReset = (projection: Projection): NextReset | null => {
  const jump = projection.jumps[0];
  return jump ? { atMs: jump.atMs, gained: jump.gained } : null;
};

/** The tightest 5-hour window among accounts that still have weekly quota. */
export const fiveHourState = (
  weekly: WeeklyState[],
  sessions: SessionState[]
): FiveHourState | null => {
  const open = new Set(weekly.filter((s) => s.remaining > 0).map((s) => s.account));
  const tightest = sessions
    .filter((s) => open.has(s.account))
    .sort((a, b) => a.remaining - b.remaining)[0];
  return tightest
    ? { label: tightest.label, remaining: tightest.remaining, resetsAtMs: tightest.resetsAtMs }
    : null;
};

export const chartDomain = (nowMs: EpochMs): ChartDomain => ({
  startMs: nowMs - CHART_PAST_MS,
  nowMs,
  endMs: nowMs + CHART_FUTURE_MS,
});

const problemsOf = (accounts: PoolAccount[]) =>
  accounts.flatMap((a) => (a.lastError ? [{ label: a.label, message: a.lastError }] : []));

export const buildPoolView = (pool: ProviderPool, nowMs: EpochMs): PoolView => {
  const weekly = weeklyStates(pool, nowMs);
  const burn = burnPerHour(pool, nowMs);
  const domain = chartDomain(nowMs);
  const projection = projectPool(weekly, nowMs, burn, domain.endMs);
  const recorded = recordedSeries(pool, nowMs);
  // Keep the last point before the window so the line enters from the left edge.
  const firstInside = recorded.findIndex((p) => p.atMs >= domain.startMs);
  const visibleFrom = firstInside === -1 ? recorded.length : Math.max(0, firstInside - 1);
  return {
    provider: pool.provider,
    accountCount: pool.accounts.length,
    ...poolTotals(weekly),
    burnPerHour: burn,
    firstEmpty: firstEmpty(weekly, projection),
    fiveHour: fiveHourState(weekly, sessionStates(pool, nowMs)),
    nextReset: nextReset(projection),
    recorded: recorded.slice(visibleFrom),
    projection,
    domain,
    problems: problemsOf(pool.accounts),
  };
};

const interpolate = (points: PoolPoint[], atMs: EpochMs): number | null => {
  const index = lastIndexWhere(points, (p) => p.atMs <= atMs);
  if (index === -1) return null;
  const from = points[index];
  const to = points[index + 1];
  if (!to) return from.remaining;
  const progress = (atMs - from.atMs) / (to.atMs - from.atMs);
  return from.remaining + (to.remaining - from.remaining) * progress;
};

/** The pool value under the chart cursor, labelled projected when it lies after now. */
export const poolValueAt = (
  view: PoolView,
  atMs: EpochMs
): { remaining: number; projected: boolean } | null => {
  const projected = atMs >= view.domain.nowMs;
  const remaining = interpolate(projected ? view.projection.points : view.recorded, atMs);
  return remaining === null ? null : { remaining, projected };
};
