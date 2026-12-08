import { useTranslation } from 'react-i18next';
import iconClaude from '@/assets/icons/claude.svg';
import iconCodex from '@/assets/icons/codex.svg';
import { DAY_MS } from './poolModel';
import { clockTime, minutesUntil, resetFormat, type ClockFormat } from './timeFormat';
import type { AccountView, EpochMs, Meter, PoolProvider } from './types';
import styles from './PoolPage.module.scss';

const PROVIDERS: Record<PoolProvider, { name: string; icon: string }> = {
  claude: { name: 'Claude', icon: iconClaude },
  codex: { name: 'Codex', icon: iconCodex },
};

/** Below this much left, the bar turns amber. */
const LOW_LEFT = 20;

type TimeKind = 'resets' | 'runs_out';

/** "Resets in 4h 10m" under a day away, "Resets Wed 9, 06:00 (in 2d 5h)" beyond. Same shape for "Runs out". */
function TimeLine({
  atMs,
  nowMs,
  kind,
  className,
  clockFormat,
}: {
  atMs: EpochMs;
  nowMs: EpochMs;
  kind: TimeKind;
  className: string;
  clockFormat: ClockFormat;
}) {
  const { t } = useTranslation();
  let text: string;
  if (atMs - nowMs < DAY_MS) {
    const total = minutesUntil(atMs, nowMs);
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    const duration =
      hours === 0 ? t('pool.duration_m', { minutes }) : t('pool.duration_hm', { hours, minutes });
    text =
      kind === 'resets'
        ? t('pool.resets_in', { time: duration })
        : t('pool.runs_out_in', { time: duration });
  } else {
    const total = minutesUntil(atMs, nowMs);
    const days = Math.floor(total / (24 * 60));
    const hours = Math.floor((total % (24 * 60)) / 60);
    const when = `${clockTime.clock(atMs, resetFormat(clockFormat))} (${t('pool.in_time', {
      time: t('pool.duration_dh', { days, hours }),
    })})`;
    text =
      kind === 'resets'
        ? t('pool.resets_at', { time: when })
        : t('pool.runs_out_at', { time: when });
  }
  return (
    <time
      className={className}
      dateTime={new Date(atMs).toISOString()}
      title={clockTime.full(atMs)}
    >
      {text}
    </time>
  );
}

function MeterCell({
  label,
  meter,
  nowMs,
  clockFormat,
  runsOutAtMs = null,
  dim = false,
}: {
  label: string;
  meter: Meter;
  nowMs: EpochMs;
  clockFormat: ClockFormat;
  runsOutAtMs?: EpochMs | null;
  dim?: boolean;
}) {
  const { t } = useTranslation();
  const usedUp = meter.left <= 0;
  const state = usedUp ? 'used-up' : meter.left <= LOW_LEFT ? 'low' : 'ok';
  return (
    <div className={styles.cell} data-state={state} data-dimmed={dim || undefined}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>
        {usedUp ? (
          <span className={styles.usedUp}>{t('pool.used_up')}</span>
        ) : (
          <>
            <span className={styles.number}>{meter.left}%</span>{' '}
            <span className={styles.unit}>{t('pool.left')}</span>
          </>
        )}
      </span>
      <span className={styles.bar} aria-hidden="true">
        <span className={styles.fill} style={{ width: `${meter.left}%` }} />
      </span>
      {meter.resetsAtMs !== null ? (
        <TimeLine
          atMs={meter.resetsAtMs}
          nowMs={nowMs}
          kind="resets"
          className={styles.reset}
          clockFormat={clockFormat}
        />
      ) : null}
      {runsOutAtMs !== null ? (
        <TimeLine
          atMs={runsOutAtMs}
          nowMs={nowMs}
          kind="runs_out"
          className={styles.forecast}
          clockFormat={clockFormat}
        />
      ) : null}
    </div>
  );
}

function AccountRow({
  view,
  nowMs,
  streamerMode,
  clockFormat,
}: {
  view: AccountView;
  nowMs: EpochMs;
  streamerMode: boolean;
  clockFormat: ClockFormat;
}) {
  const { t } = useTranslation();
  const { name, icon } = PROVIDERS[view.provider];
  const weekUsedUp = view.week !== null && view.week.left <= 0;
  return (
    <li
      className={styles.row}
      aria-label={`${name}, ${view.label}`}
      data-streamer={streamerMode || undefined}
    >
      <div className={styles.account}>
        <img className={styles.icon} src={icon} alt={name} />
        <span className={styles.name}>{view.label}</span>
      </div>
      {view.error !== null ? (
        <p className={styles.rowError} role="alert">
          {t('pool.account_error', { account: view.label, message: view.error })}
        </p>
      ) : (
        <>
          {view.fiveHour ? (
            <MeterCell
              label={t('pool.five_hours')}
              meter={view.fiveHour}
              nowMs={nowMs}
              clockFormat={clockFormat}
              dim={weekUsedUp}
            />
          ) : (
            <div className={styles.cellEmpty}>
              <span className={styles.srOnly}>{t('pool.no_five_hour')}</span>
            </div>
          )}
          {view.week ? (
            <MeterCell
              label={t('pool.week')}
              meter={view.week}
              nowMs={nowMs}
              clockFormat={clockFormat}
              runsOutAtMs={view.runsOutAtMs}
            />
          ) : (
            <div className={styles.cellEmpty} />
          )}
        </>
      )}
    </li>
  );
}

export function PoolRows({
  views,
  nowMs,
  streamerMode,
  clockFormat,
}: {
  views: AccountView[];
  nowMs: EpochMs;
  streamerMode: boolean;
  clockFormat: ClockFormat;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.rows}>
      <div className={styles.head} aria-hidden="true">
        <span />
        <span>{t('pool.five_hours')}</span>
        <span>{t('pool.week')}</span>
      </div>
      <ul className={styles.list}>
        {views.map((view) => (
          <AccountRow
            key={view.id}
            view={view}
            nowMs={nowMs}
            streamerMode={streamerMode}
            clockFormat={clockFormat}
          />
        ))}
      </ul>
    </div>
  );
}
