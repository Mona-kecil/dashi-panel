import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DashiMark } from '@/components/ui/DashiMark';
import { PoolRows } from './PoolRows';
import { accountViews, staleMinutes } from './poolModel';
import type { PoolProblem } from './usePoolHistory';
import type { EpochMs, QuotaHistory } from './types';
import styles from './PoolPage.module.scss';

interface PoolScreenProps {
  history: QuotaHistory | null;
  problem: PoolProblem | null;
  loading: boolean;
  nowMs: EpochMs;
}

/** What the quota page shows for one load state and one instant. No hooks beyond i18n. */
export function PoolScreen({ history, problem, loading, nowMs }: PoolScreenProps) {
  const { t } = useTranslation();
  const views = useMemo(() => (history ? accountViews(history, nowMs) : []), [history, nowMs]);
  const stale = history ? staleMinutes(history, nowMs) : null;

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <h1 className={styles.brand}>
          <DashiMark className={styles.brandMark} />
          Dashi
        </h1>
        {stale !== null ? (
          <span className={styles.stale}>{t('pool.updated_ago', { minutes: stale })}</span>
        ) : null}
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

      {views.length > 0 ? <PoolRows views={views} nowMs={nowMs} /> : null}
    </div>
  );
}
