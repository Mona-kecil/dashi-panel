import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DashiMark } from '@/components/ui/DashiMark';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { PoolCard } from './PoolCard';
import { buildPoolView, providerPools } from './poolModel';
import { usePoolHistory } from './usePoolHistory';
import styles from './PoolPage.module.scss';

export function PoolPage() {
  const { t } = useTranslation();
  const { history, problem, loading, refresh } = usePoolHistory();
  useHeaderRefresh(refresh);

  const views = useMemo(
    () => (history ? providerPools(history).map((pool) => buildPoolView(pool, history.nowMs)) : []),
    [history]
  );

  return (
    <div className={styles.page}>
      <h1 className={styles.brand}>
        <DashiMark className={styles.brandMark} />
        Dashi
      </h1>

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

      {views.map((view) => (
        <PoolCard key={view.provider} view={view} />
      ))}
    </div>
  );
}
