import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { areaPath, createScales, dayTicks, linePath, type PlotBox } from './chartGeometry';
import { poolValueAt } from './poolModel';
import { createTimeFormat, formatPercent } from './timeFormat';
import type { PoolView } from './types';
import styles from './PoolPage.module.scss';

const HEIGHT = 280;
const HEIGHT_NARROW = 210;
const NARROW_WIDTH = 480;
const GUTTER_LEFT = 44;
const GUTTER_RIGHT = 10;
const GUTTER_TOP = 24;
const GUTTER_BOTTOM = 26;
const MIN_LABEL_GAP = 40;
const MIN_JUMP_GAP = 40;

function useElementWidth<T extends HTMLElement>(initial: number) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(0, Math.floor(element.clientWidth)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

interface PoolChartProps {
  view: PoolView;
  label: string;
}

export function PoolChart({ view, label }: PoolChartProps) {
  const { t, i18n } = useTranslation();
  const gradientId = useId();
  const [containerRef, width] = useElementWidth<HTMLDivElement>(720);
  const [cursorX, setCursorX] = useState<number | null>(null);
  const time = useMemo(() => createTimeFormat(i18n.language), [i18n.language]);

  const height = width < NARROW_WIDTH ? HEIGHT_NARROW : HEIGHT;
  const box: PlotBox = {
    left: GUTTER_LEFT,
    top: GUTTER_TOP,
    width: Math.max(0, width - GUTTER_LEFT - GUTTER_RIGHT),
    height: height - GUTTER_TOP - GUTTER_BOTTOM,
  };
  const { domain, capacity } = view;
  const scales = createScales(domain, capacity, box);
  const bottom = box.top + box.height;
  const nowX = scales.x(domain.nowMs);

  const ticks = dayTicks(domain);
  const dayWidth = box.width / ((domain.endMs - domain.startMs) / 86_400_000);
  const labelEvery = Math.max(1, Math.ceil(MIN_LABEL_GAP / dayWidth));
  const dayLabels = [domain.startMs, ...ticks]
    .map((start, i, all) => ({ start, end: all[i + 1] ?? domain.endMs }))
    .filter((_, i) => i % labelEvery === 0)
    .filter(({ start, end }) => scales.x(end) - scales.x(start) >= 24);

  const nowPoint = view.projection.points[0];
  const jumpLabels = view.projection.jumps
    .map((jump) => {
      const top = view.projection.points.filter((p) => p.atMs === jump.atMs).pop();
      return {
        x: scales.x(jump.atMs),
        y: scales.y(top?.remaining ?? 0) - 6,
        text: `+${Math.round(jump.gained)}%`,
      };
    })
    .reduce<Array<{ x: number; y: number; text: string }>>(
      (kept, label) =>
        kept.length > 0 && label.x - kept[kept.length - 1].x < MIN_JUMP_GAP
          ? kept
          : [...kept, label],
      []
    );

  const hovered = cursorX === null ? null : poolValueAt(view, scales.timeAt(cursorX));
  const hoveredMs = cursorX === null ? 0 : scales.timeAt(cursorX);

  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCursorX(
      Math.min(box.left + box.width, Math.max(box.left, event.clientX - rect.left + box.left))
    );
  };

  const yTicks = [0, capacity / 2, capacity];
  const clipId = `${gradientId}-clip`;

  return (
    <div className={styles.chart} ref={containerRef}>
      <svg width={width} height={height} role="img" aria-label={label}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--pool-accent)', stopOpacity: 0.32 }} />
            <stop offset="100%" style={{ stopColor: 'var(--pool-accent)', stopOpacity: 0.02 }} />
          </linearGradient>
          <clipPath id={clipId}>
            <rect x={box.left} y={box.top - 2} width={box.width} height={box.height + 4} />
          </clipPath>
        </defs>

        {yTicks.map((value) => (
          <g key={value}>
            <line
              className={styles.grid}
              x1={box.left}
              x2={box.left + box.width}
              y1={scales.y(value)}
              y2={scales.y(value)}
            />
            <text
              className={styles.axis}
              x={box.left - 8}
              y={scales.y(value)}
              textAnchor="end"
              dominantBaseline="middle"
            >
              {formatPercent(value)}
            </text>
          </g>
        ))}
        {ticks.map((tick) => (
          <line
            key={tick}
            className={styles.grid}
            x1={scales.x(tick)}
            x2={scales.x(tick)}
            y1={box.top}
            y2={bottom}
          />
        ))}
        {dayLabels.map(({ start, end }) => (
          <text
            key={start}
            className={styles.axis}
            x={(scales.x(Math.max(start, domain.startMs)) + scales.x(end)) / 2}
            y={bottom + 17}
            textAnchor="middle"
          >
            {time.dayLabel(start)}
          </text>
        ))}

        <g clipPath={`url(#${clipId})`}>
          <path d={areaPath(view.recorded, scales, box)} fill={`url(#${gradientId})`} />
          <path
            className={styles.projectedArea}
            d={areaPath(view.projection.points, scales, box)}
          />
          <path className={styles.recorded} d={linePath(view.recorded, scales)} />
          <path className={styles.projected} d={linePath(view.projection.points, scales)} />
        </g>

        <line className={styles.nowLine} x1={nowX} x2={nowX} y1={box.top} y2={bottom} />
        <text className={styles.nowLabel} x={nowX} y={box.top - 8} textAnchor="middle">
          {t('pool.now')}
        </text>
        <circle className={styles.nowDot} cx={nowX} cy={scales.y(nowPoint.remaining)} r={3.5} />
        {jumpLabels.map((jump) => (
          <text key={jump.x} className={styles.jump} x={jump.x} y={jump.y} textAnchor="middle">
            {jump.text}
          </text>
        ))}

        {cursorX !== null && hovered ? (
          <g pointerEvents="none">
            <line className={styles.crosshair} x1={cursorX} x2={cursorX} y1={box.top} y2={bottom} />
            <circle
              className={styles.hoverDot}
              cx={cursorX}
              cy={scales.y(hovered.remaining)}
              r={4}
            />
          </g>
        ) : null}
        <rect
          x={box.left}
          y={box.top}
          width={box.width}
          height={box.height}
          fill="transparent"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setCursorX(null)}
        />
      </svg>
      {cursorX !== null && hovered ? (
        <div
          className={styles.tooltip}
          style={{
            left: Math.min(width - 90, Math.max(90, cursorX)),
            top: Math.max(0, scales.y(hovered.remaining) - 46),
          }}
        >
          {t(hovered.projected ? 'pool.tooltip_projected' : 'pool.tooltip', {
            time: time.weekdayTime(hoveredMs),
            value: Math.round(hovered.remaining),
          })}
        </div>
      ) : null}
    </div>
  );
}
