import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DashiMark } from '@/components/ui/DashiMark';
import { IconEye, IconEyeOff } from '@/components/ui/icons';
import { PoolRows } from './PoolRows';
import { accountViews, staleMinutes } from './poolModel';
import { createTimeFormat, nextClockFormat, type ClockFormat } from './timeFormat';
import type { PoolProblem } from './usePoolHistory';
import type { EpochMs, QuotaHistory } from './types';
import styles from './PoolPage.module.scss';

interface PoolScreenProps {
  history: QuotaHistory | null;
  problem: PoolProblem | null;
  loading: boolean;
  nowMs: EpochMs;
  streamerMode?: boolean;
  onStreamerModeChange?: (on: boolean) => void;
  clockFormat?: ClockFormat;
  onClockFormatChange?: (format: ClockFormat) => void;
}

/** What the quota page shows for one load state and one instant. No hooks beyond i18n. */
export function PoolScreen({
  history,
  problem,
  loading,
  nowMs,
  streamerMode = false,
  onStreamerModeChange,
  clockFormat = 'short24',
  onClockFormatChange,
}: PoolScreenProps) {
  const { t, i18n } = useTranslation();
  const time = useMemo(() => createTimeFormat(i18n.language), [i18n.language]);
  const clock = (
    <time dateTime={new Date(nowMs).toISOString()} title={time.full(nowMs)}>
      {time.clock(nowMs, clockFormat)}
    </time>
  );
  const views = useMemo(() => (history ? accountViews(history, nowMs) : []), [history, nowMs]);
  const stale = history ? staleMinutes(history, nowMs) : null;

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <h1 className={styles.brand}>
          <DashiMark className={styles.brandMark} />
          Dashi
        </h1>
        <div className={styles.meta}>
          {stale !== null ? (
            <span className={styles.stale}>{t('pool.updated_ago', { minutes: stale })}</span>
          ) : null}
          {onClockFormatChange ? (
            <button
              type="button"
              className={styles.clock}
              aria-label={t('pool.clock_format')}
              onClick={() => onClockFormatChange(nextClockFormat(clockFormat))}
            >
              {clock}
            </button>
          ) : (
            <span className={styles.clock}>{clock}</span>
          )}
          {onStreamerModeChange ? (
            <button
              type="button"
              className={styles.streamerToggle}
              aria-pressed={streamerMode}
              aria-label={t('pool.streamer_mode')}
              title={t('pool.streamer_mode')}
              onClick={() => onStreamerModeChange(!streamerMode)}
            >
              {streamerMode ? <IconEyeOff size={16} /> : <IconEye size={16} />}
            </button>
          ) : null}
        </div>
      </div>

      {problem ? (
        <p className={styles.error} role="alert">
          {problem.kind === 'unsupported'
            ? t('pool.error_unsupported')
            : t('pool.error_failed', { message: problem.message })}
        </p>
      ) : null}

      {loading ? <p className={styles.muted}>{t('common.loading')}</p> : null}
      {history && views.length === 0 && !problem ? (
        <p className={styles.muted}>{t('pool.no_accounts')}</p>
      ) : null}

      {views.length > 0 ? (
        <PoolRows views={views} nowMs={nowMs} streamerMode={streamerMode} />
      ) : null}
    </div>
  );
}
