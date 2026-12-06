import { isRecord } from '@/utils/helpers';
import type {
  AccountId,
  EpochMs,
  PoolAccount,
  PoolProvider,
  QuotaHistory,
  QuotaSample,
  QuotaWindowKind,
} from './types';

/** The hub answered, but not with the documented shape. */
export class PoolResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PoolResponseError';
  }
}

const PROVIDERS: readonly PoolProvider[] = ['claude', 'codex'];
const WINDOWS: readonly QuotaWindowKind[] = ['session', 'weekly'];

const readTime = (value: unknown): EpochMs | null => {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const parseAccount = (raw: unknown): PoolAccount | null => {
  if (!isRecord(raw)) return null;
  const { id, provider, label, disabled, last_error: lastError } = raw;
  if (typeof id !== 'string' || !id) return null;
  if (!PROVIDERS.includes(provider as PoolProvider)) return null;
  return {
    id: id as AccountId,
    provider: provider as PoolProvider,
    label: typeof label === 'string' && label ? label : id,
    disabled: disabled === true,
    lastError: typeof lastError === 'string' && lastError ? lastError : null,
  };
};

const parseSample = (raw: unknown, known: ReadonlySet<string>): QuotaSample | null => {
  if (!isRecord(raw)) return null;
  const atMs = readTime(raw.at);
  const used = readNumber(raw.used_percent);
  const windowSeconds = readNumber(raw.window_seconds);
  if (atMs === null || used === null || windowSeconds === null) return null;
  if (typeof raw.account !== 'string' || !known.has(raw.account)) return null;
  if (!WINDOWS.includes(raw.window as QuotaWindowKind)) return null;
  return {
    atMs,
    account: raw.account as AccountId,
    window: raw.window as QuotaWindowKind,
    usedPercent: Math.min(100, Math.max(0, used)),
    resetsAtMs: readTime(raw.resets_at),
    windowSeconds,
  };
};

/**
 * Parse a quota history body. Entries the panel cannot use (unknown provider, malformed sample)
 * are dropped; a body without `now` or the account and sample lists is rejected.
 */
export const parseQuotaHistory = (raw: unknown): QuotaHistory => {
  if (!isRecord(raw)) throw new PoolResponseError('Quota history is not an object');
  const nowMs = readTime(raw.now);
  if (nowMs === null) throw new PoolResponseError('Quota history has no valid "now"');
  if (!Array.isArray(raw.accounts) || !Array.isArray(raw.samples)) {
    throw new PoolResponseError('Quota history has no accounts or samples list');
  }
  const accounts = raw.accounts.flatMap((entry) => parseAccount(entry) ?? []);
  const known = new Set<string>(accounts.map((account) => account.id));
  const samples = raw.samples
    .flatMap((entry) => parseSample(entry, known) ?? [])
    .sort((a, b) => a.atMs - b.atMs);
  const interval = readNumber(raw.interval_seconds);
  return {
    nowMs,
    intervalSeconds: interval !== null && interval > 0 ? interval : 600,
    accounts,
    samples,
  };
};
