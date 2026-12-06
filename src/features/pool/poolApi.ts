import { apiClient } from '@/services/api/client';
import { parseQuotaHistory } from './parseHistory';
import type { EpochMs, QuotaHistory } from './types';

/** Where quota history comes from. The panel's own is `poolApi`; tests pass a fake. */
export interface PoolSource {
  history(sinceMs: EpochMs): Promise<QuotaHistory>;
  /** Runs a recorder pass now and returns the same body as `history`. */
  refresh(): Promise<QuotaHistory>;
}

export const poolApi: PoolSource = {
  history: async (sinceMs) =>
    parseQuotaHistory(
      await apiClient.get('/quota/history', { params: { since: new Date(sinceMs).toISOString() } })
    ),
  refresh: async () => parseQuotaHistory(await apiClient.post('/quota/history/refresh')),
};
