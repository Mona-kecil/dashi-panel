import { useCallback, useEffect, useRef, useState } from 'react';
import { useInterval } from '@/hooks/useInterval';
import { apiClient } from '@/services/api/client';
import { poolApi } from './poolApi';
import { loadPool, type PoolLoad, type PoolLoadMode } from './poolLoad';
import type { EpochMs, QuotaHistory } from './types';

const POLL_MS = 60_000;

export type PoolProblem = Exclude<PoolLoad, { kind: 'ready' }>;

export interface PoolState {
  history: QuotaHistory | null;
  /** Browser clock when `history` arrived, to tell how long ago the hub's `nowMs` was. */
  receivedAtMs: EpochMs;
  problem: PoolProblem | null;
  loading: boolean;
}

export function usePoolHistory() {
  const [state, setState] = useState<PoolState>({
    history: null,
    receivedAtMs: 0,
    problem: null,
    loading: true,
  });
  const mounted = useRef(true);

  const load = useCallback(async (mode: PoolLoadMode) => {
    const revision = apiClient.getConnectionRevision();
    const result = await loadPool(poolApi, mode, Date.now());
    const receivedAtMs = Date.now();
    if (!mounted.current || revision !== apiClient.getConnectionRevision()) return;
    setState((previous) => {
      if (result.kind === 'ready') {
        return { history: result.history, receivedAtMs, problem: null, loading: false };
      }
      // A transient failure keeps the last good history on screen next to the error.
      const history = result.kind === 'unsupported' ? null : previous.history;
      return { ...previous, history, problem: result, loading: false };
    });
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load('open');
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useInterval(() => void load('poll'), POLL_MS);

  const refresh = useCallback(() => load('refresh'), [load]);
  return { ...state, refresh };
}
