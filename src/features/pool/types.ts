/** Epoch milliseconds. The API's RFC 3339 strings are parsed to this once, at the boundary. */
export type EpochMs = number;

export type AccountId = string & { readonly __brand: 'AccountId' };

export type PoolProvider = 'claude' | 'codex';
export type QuotaWindowKind = 'session' | 'weekly';

export interface PoolAccount {
  id: AccountId;
  provider: PoolProvider;
  label: string;
  disabled: boolean;
  lastError: string | null;
}

export interface QuotaSample {
  atMs: EpochMs;
  account: AccountId;
  window: QuotaWindowKind;
  /** 0..100 */
  usedPercent: number;
  resetsAtMs: EpochMs | null;
  windowSeconds: number;
}

/** Body of GET /quota/history and POST /quota/history/refresh. Samples ascend by `atMs`. */
export interface QuotaHistory {
  nowMs: EpochMs;
  intervalSeconds: number;
  accounts: PoolAccount[];
  samples: QuotaSample[];
}

/** One provider's enabled accounts and their recorded samples. */
export interface ProviderPool {
  provider: PoolProvider;
  accounts: PoolAccount[];
  samples: QuotaSample[];
}

/** An account's weekly quota as of `now`: stale windows already rolled over. */
export interface WeeklyState {
  account: AccountId;
  label: string;
  /** 0..100 */
  remaining: number;
  /** Next weekly reset after now, or null when the hub does not know it. */
  resetsAtMs: EpochMs | null;
}

/** An account's 5-hour window as of `now`. */
export interface SessionState {
  account: AccountId;
  label: string;
  /** 0..100 */
  remaining: number;
  /** Null when the window is idle (already reset, no new one started). */
  resetsAtMs: EpochMs | null;
}
