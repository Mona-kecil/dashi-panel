import { getErrorMessage } from '@/utils/helpers';
import { CHART_PAST_MS, HOUR_MS } from './poolModel';
import type { PoolSource } from './poolApi';
import type { EpochMs, QuotaHistory } from './types';

export type PoolLoad =
  | { kind: 'ready'; history: QuotaHistory }
  /** The hub has no quota history endpoint: it is older than this panel. */
  | { kind: 'unsupported' }
  | { kind: 'failed'; message: string };

/**
 * open: first load, runs a recorder pass when the newest sample is older than the interval.
 * poll: read only. refresh: run a recorder pass now.
 */
export type PoolLoadMode = 'open' | 'poll' | 'refresh';

const newestSampleAt = (history: QuotaHistory): EpochMs | null =>
  history.samples.length > 0 ? history.samples[history.samples.length - 1].atMs : null;

export const isStale = (history: QuotaHistory): boolean => {
  const newest = newestSampleAt(history);
  return newest === null || history.nowMs - newest > history.intervalSeconds * 1000;
};

const classify = (error: unknown): PoolLoad =>
  (error as { status?: number } | null)?.status === 404
    ? { kind: 'unsupported' }
    : { kind: 'failed', message: getErrorMessage(error, 'Request failed') };

export const loadPool = async (
  source: PoolSource,
  mode: PoolLoadMode,
  nowMs: EpochMs
): Promise<PoolLoad> => {
  try {
    if (mode === 'refresh') return { kind: 'ready', history: await source.refresh() };
    const history = await source.history(nowMs - CHART_PAST_MS - HOUR_MS);
    if (mode === 'open' && isStale(history)) {
      // A failed pass leaves the recorded history usable, so it is not an error.
      const refreshed = await source.refresh().catch(() => null);
      if (refreshed) return { kind: 'ready', history: refreshed };
    }
    return { kind: 'ready', history };
  } catch (error) {
    return classify(error);
  }
};
