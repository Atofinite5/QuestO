import React from 'react';

export interface UnblockedGridMarkProps {
  /** Pixel height/width of the square mark */
  size?: number;
  className?: string;
  /** 'auto' adapts to Tailwind dark mode; 'light' = #141414/#5046E5; 'dark' = #FAFAFA/#5046E5 */
  variant?: 'auto' | 'light' | 'dark' | 'muted' | 'app-icon' | 'inverted';
  /** Animate the freed bottom-right Q-tail tile sliding out (loop, respects reduced-motion) */
  animated?: boolean;
  /** Render the 25% and 50% motion ghost tiles along the breakout path */
  showGhosts?: boolean;
}

const FIXED_TILE_PATHS = [
  'M19 6 H26 Q30 6 30 10 V26 Q30 30 26 30 H10 Q6 30 6 26 V19 Q6 6 19 6 Z',
  'M40 6 H56 Q60 6 60 10 V26 Q60 30 56 30 H40 Q36 30 36 26 V10 Q36 6 40 6 Z',
  'M70 6 H77 Q90 6 90 19 V26 Q90 30 86 30 H70 Q66 30 66 26 V10 Q66 6 70 6 Z',
  'M10 36 H26 Q30 36 30 40 V56 Q30 60 26 60 H10 Q6 60 6 56 V40 Q6 36 10 36 Z',
  'M70 36 H86 Q90 36 90 40 V56 Q90 60 86 60 H70 Q66 60 66 56 V40 Q66 36 70 36 Z',
  'M10 66 H26 Q30 66 30 70 V86 Q30 90 26 90 H19 Q6 90 6 77 V70 Q6 66 10 66 Z',
  'M40 66 H56 Q60 66 60 70 V86 Q60 90 56 90 H40 Q36 90 36 86 V70 Q36 66 40 66 Z',
];

const FREED_TILE_PATH = 'M4 0 H20 Q24 0 24 4 V11 Q24 24 11 24 H4 Q0 24 0 20 V4 Q0 0 4 0 Z';

export const UnblockedGridMark: React.FC<UnblockedGridMarkProps> = ({
  size = 24,
  className = '',
  variant = 'auto',
  animated = false,
  showGhosts = true,
}) => {
  const frameClass =
    variant === 'light'
      ? 'fill-[#141414]'
      : variant === 'dark'
        ? 'fill-[#FAFAFA]'
        : variant === 'muted'
          ? 'fill-[#E4E4E7] dark:fill-[#27272A]'
        : variant === 'app-icon'
          ? 'fill-white'
          : variant === 'inverted'
            ? 'fill-current'
            : 'fill-[#18181B] dark:fill-[#FAFAFA]';

  const tailClass =
    variant === 'light'
      ? 'fill-[#5046E5]'
      : variant === 'dark'
        ? 'fill-[#5046E5]'
        : variant === 'muted'
          ? 'fill-[#D4D4D8] dark:fill-[#3F3F46]'
          : variant === 'app-icon'
            ? 'fill-[#FBBF24]'
            : variant === 'inverted'
              ? 'fill-current opacity-85'
              : 'fill-[#4F46E5] dark:fill-[#818CF8]';

  const renderTiles = () => (
    <>
      <g className={frameClass}>
        {FIXED_TILE_PATHS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g className={tailClass}>
        {showGhosts && (
          <>
            <path
              className={animated ? 'qGhostA' : undefined}
              d={FREED_TILE_PATH}
              transform="translate(66 66)"
              fillOpacity={animated ? 1 : 0.25}
            />
            <path
              className={animated ? 'qGhostB' : undefined}
              d={FREED_TILE_PATH}
              transform="translate(71 71) rotate(5 12 12)"
              fillOpacity={animated ? 1 : 0.5}
            />
          </>
        )}
        <g transform="translate(77 77) rotate(10 12 12)">
          <path className={animated ? 'qPop' : undefined} d={FREED_TILE_PATH} />
        </g>
      </g>
    </>
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 104 104"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="questo logo mark"
    >
      {variant === 'app-icon' ? (
        <>
          <rect width="104" height="104" rx="22.88" fill="#5046E5" />
          <g transform="translate(15 15) scale(0.7)">{renderTiles()}</g>
        </>
      ) : (
        renderTiles()
      )}
    </svg>
  );
};

export interface QuestoLogoProps {
  /** 'sm'|'md'|'lg' preset or numeric mark pixel size */
  size?: number | 'sm' | 'md' | 'lg';
  className?: string;
  showWordmark?: boolean;
  animated?: boolean;
  variant?: 'auto' | 'light' | 'dark';
}

const LOCKUP_METRICS = {
  sm: { mark: 20, gapPx: 6, fontPx: 20 },
  md: { mark: 24, gapPx: 7, fontPx: 24 },
  lg: { mark: 32, gapPx: 9, fontPx: 32 },
};

export const QuestoLogo: React.FC<QuestoLogoProps> = ({
  size = 'md',
  className = '',
  showWordmark = true,
  animated = false,
  variant = 'auto',
}) => {
  const m =
    typeof size === 'number'
      ? { mark: size, gapPx: Math.round(size * 0.25), fontPx: Math.round(size * 0.95) }
      : LOCKUP_METRICS[size];

  const wordmarkColor =
    variant === 'light'
      ? 'text-[#141414]'
      : variant === 'dark'
        ? 'text-[#FAFAFA]'
        : 'text-[#18181B] dark:text-[#FAFAFA]';

  return (
    <span
      className={`inline-flex items-center select-none shrink-0 ${className}`}
      style={{ gap: `${m.gapPx}px` }}
    >
      <UnblockedGridMark size={m.mark} variant={variant} animated={animated} />
      {showWordmark && (
        <span
          className={`font-manrope font-bold lowercase leading-none tracking-[-0.03em] ${wordmarkColor}`}
          style={{ fontSize: `${m.fontPx}px`, transform: 'translateY(-0.04em)' }}
        >
          questo
        </span>
      )}
    </span>
  );
};

/** Backwards-compatible default mark export */
export const Logo: React.FC<{ className?: string; size?: number; animated?: boolean }> = ({
  className = '',
  size = 28,
  animated = false,
}) => <UnblockedGridMark size={Math.max(20, size)} className={className} animated={animated} />;
