import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import iconClaude from '@/assets/icons/claude.svg';
import iconCodex from '@/assets/icons/codex.svg';
import { PoolChart } from './PoolChart';
import { createTimeFormat, formatBurn, formatPercent, type PoolTimeFormat } from './timeFormat';
import type { PoolProvider, PoolView } from './types';
import styles from './PoolPage.module.scss';

const PROVIDER_ICONS: Record<PoolProvider, { name: string; icon: string }> = {
  claude: { name: 'Claude', icon: iconClaude },
  codex: { name: 'Codex', icon: iconCodex },
};

type Translate = ReturnType<typeof useTranslation>['t'];

const firstEmptyText = (view: PoolView, t: Translate, time: PoolTimeFormat): string => {
  const { firstEmpty } = view;
  switch (firstEmpty.kind) {
    case 'empty-now': {
      const others = firstEmpty.others > 0 ? ` +${firstEmpty.others}` : '';
      const text =
        firstEmpty.backAtMs === null
          ? t('pool.empty_now', { account: firstEmpty.label })
          : t('pool.empty_now_back', {
              account: firstEmpty.label,
              time: time.weekdayTime(firstEmpty.backAtMs),
            });
      return text + others;
    }
    case 'projected':
      return t('pool.empty_at', {
        account: firstEmpty.label,
        time: time.weekdayTime(firstEmpty.atMs),
      });
    case 'none':
      return t('pool.none_in_week');
  }
};

const fiveHourText = (view: PoolView, t: Translate, time: PoolTimeFormat): string | null => {
  const { fiveHour } = view;
  if (!fiveHour) return null;
  const values = { account: fiveHour.label, percent: Math.round(fiveHour.remaining) };
  return fiveHour.resetsAtMs === null
    ? t('pool.five_hour_idle', values)
    : t('pool.five_hour', { ...values, time: time.weekdayTime(fiveHour.resetsAtMs) });
};

export function PoolCard({ view }: { view: PoolView }) {
  const { t, i18n } = useTranslation();
  const time = useMemo(() => createTimeFormat(i18n.language), [i18n.language]);
  const { name, icon } = PROVIDER_ICONS[view.provider];
  const hasData = view.capacity > 0;
  const fiveHour = fiveHourText(view, t, time);

  return (
    <section className={`${styles.card} ${styles[view.provider]}`} aria-label={name}>
      <header className={styles.cardHeader}>
        <img className={styles.icon} src={icon} alt="" />
        <h2 className={styles.provider}>{name}</h2>
        <span className={styles.muted}>{t('pool.accounts', { count: view.accountCount })}</span>
      </header>

      <div className={styles.summary}>
        <p className={styles.headline}>
          <span className={styles.figure}>{hasData ? formatPercent(view.remaining) : '-'}</span>
          {hasData ? (
            <span className={styles.muted}>
              {t('pool.of', { total: formatPercent(view.capacity) })}
            </span>
          ) : null}
        </p>

        {hasData ? (
          <dl className={styles.stats}>
            <div className={styles.stat}>
              <dt>{t('pool.first_empty')}</dt>
              <dd>
                <span>{firstEmptyText(view, t, time)}</span>
                {fiveHour ? <span className={styles.detail}>{fiveHour}</span> : null}
              </dd>
            </div>
            <div className={styles.stat}>
              <dt>{t('pool.next_reset')}</dt>
              <dd>
                {view.nextReset
                  ? `+${Math.round(view.nextReset.gained)}% ${time.weekdayTime(view.nextReset.atMs)}`
                  : '-'}
              </dd>
            </div>
            <div className={styles.stat}>
              <dt>{t('pool.burn')}</dt>
              <dd>{formatBurn(view.burnPerHour)}</dd>
            </div>
          </dl>
        ) : null}
      </div>

      {hasData ? (
        <>
          <PoolChart
            view={view}
            label={t('pool.chart_label', {
              provider: name,
              remaining: formatPercent(view.remaining),
              total: formatPercent(view.capacity),
            })}
          />
          <ul className={styles.legend}>
            <li>
              <span className={styles.swatch} aria-hidden="true" />
              {t('pool.recorded')}
            </li>
            <li>
              <span className={`${styles.swatch} ${styles.swatchProjected}`} aria-hidden="true" />
              {t('pool.projected')}
            </li>
          </ul>
        </>
      ) : null}

      {view.problems.map((problem) => (
        <p key={problem.label} className={styles.problem} role="alert">
          {t('pool.account_error', { account: problem.label, message: problem.message })}
        </p>
      ))}
    </section>
  );
}
