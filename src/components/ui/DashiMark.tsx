import { DASHI_MARK_PATH, DASHI_MARK_STROKE_WIDTH, DASHI_MARK_VIEWBOX } from '@/assets/dashiMark';

interface DashiMarkProps {
  className?: string;
  /** Accessible name. Omit when the product name is already written next to the mark. */
  label?: string;
}

/** Draws in the surrounding text colour, so it follows the light and dark themes. */
export function DashiMark({ className, label }: DashiMarkProps) {
  return (
    <svg
      className={className}
      viewBox={DASHI_MARK_VIEWBOX}
      fill="none"
      stroke="currentColor"
      strokeWidth={DASHI_MARK_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={DASHI_MARK_PATH} />
    </svg>
  );
}
