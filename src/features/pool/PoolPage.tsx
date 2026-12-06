import { useTranslation } from 'react-i18next';
import { DashiMark } from '@/components/ui/DashiMark';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { usePoolHistory } from './usePoolHistory';
import styles from './PoolPage.module.scss';

export function PoolPage() {
  const { t } = useTranslation();
  const { history, problem, loading, refresh } = usePoolHistory();
  useHeaderRefresh(refresh);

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
      {history && history.accounts.length === 0 && !problem ? (
        <p className={styles.muted}>{t('pool.no_accounts')}</p>
      ) : null}

    </div>
  );
}
