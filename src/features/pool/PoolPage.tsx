import { useState } from 'react';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useInterval } from '@/hooks/useInterval';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { MINUTE_MS } from './poolModel';
import { PoolScreen } from './PoolScreen';
import { parseClockFormat, type ClockFormat } from './timeFormat';
import { usePoolHistory } from './usePoolHistory';

export function PoolPage() {
  const { history, receivedAtMs, problem, loading, refresh } = usePoolHistory();
  useHeaderRefresh(refresh);

  // Countdowns move on the hub's clock, so a wrong browser clock cannot skew them.
  const [clockMs, setClockMs] = useState(() => Date.now());
  useInterval(() => setClockMs(Date.now()), MINUTE_MS);
  const nowMs = history ? history.nowMs + Math.max(0, clockMs - receivedAtMs) : clockMs;

  const [streamerMode, setStreamerMode] = useLocalStorage('pool.streamerMode', false);

  const [storedClockFormat, setClockFormat] = useLocalStorage<ClockFormat>(
    'pool.clockFormat',
    'short24'
  );

  return (
    <PoolScreen
      history={history}
      problem={problem}
      loading={loading}
      nowMs={nowMs}
      streamerMode={streamerMode}
      onStreamerModeChange={setStreamerMode}
      clockFormat={parseClockFormat(storedClockFormat)}
      onClockFormatChange={setClockFormat}
    />
  );
}
