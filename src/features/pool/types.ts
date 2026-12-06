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

/** One quota window as of now. */
export interface Meter {
  /** Whole percent left, 0..100. */
  left: number;
  /** Null when the window has already reset and no new one has started yet. */
  resetsAtMs: EpochMs | null;
}

/** One row of the page: an enabled account and its two windows. */
export interface AccountView {
  id: AccountId;
  provider: PoolProvider;
  label: string;
  /** Null when the account has no 5-hour window (Codex Plus). */
  fiveHour: Meter | null;
  week: Meter | null;
  /** When the weekly quota runs out at the last day's pace, if that is before the reset. */
  runsOutAtMs: EpochMs | null;
  error: string | null;
}
