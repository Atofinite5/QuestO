import React from 'react';
import { cn } from '../../lib/cn';

/* ─── Linear Progress Bar ─────────────────────────────────── */
export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  color?: 'cobalt' | 'orange' | 'success' | 'warning' | 'error';
  heightClass?: string;
  showLabel?: boolean;
  className?: string;
}> = ({
  value,
  max = 100,
  color = 'cobalt',
  heightClass = 'h-1.5',
  showLabel = false,
  className,
}) => {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  const barColor = {
    cobalt: 'bg-[#4355DB]',
    orange: 'bg-[#E99A58]',
    success: 'bg-[#269B68]',
    warning: 'bg-[#E5A13D]',
    error: 'bg-[#DC6262]',
  }[color];

  return (
    <div className={cn('flex items-center gap-2.5 w-full', className)}>
      <div className={cn('flex-1 bg-muted rounded-full overflow-hidden', heightClass)}>
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-[11px] font-medium text-ink-secondary tabular-nums shrink-0 w-9 text-right">
          {pct}%
        </span>
      )}
    </div>
  );
};

/* ─── Multi-Segment Horizontal Distribution Bar ───────────── */
export interface SegmentItem {
  key: string;
  label: string;
  value: number;
  color: string; // hex color
}

export const SegmentedBar: React.FC<{
  segments: SegmentItem[];
  heightClass?: string;
  className?: string;
}> = ({ segments, heightClass = 'h-2.5', className }) => {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  return (
    <div className={cn('w-full bg-muted rounded-full overflow-hidden flex', heightClass, className)}>
      {total > 0 &&
        segments.map((seg) => {
          const widthPct = (Math.max(0, seg.value) / total) * 100;
          if (widthPct <= 0) return null;
          return (
            <div
              key={seg.key}
              title={`${seg.label}: ${seg.value}`}
              style={{ width: `${widthPct}%`, backgroundColor: seg.color }}
              className="h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full"
            />
          );
        })}
    </div>
  );
};

/* ─── Minimal SVG Sparkline ───────────────────────────────── */
export const Sparkline: React.FC<{
  data: number[];
  color?: string;
  width?: number;
  height?: number;
}> = ({ data, color = '#4355DB', width = 96, height = 32 }) => {
  if (!data || data.length === 0) return null;
  if (data.length === 1) {
    return (
      <svg width={width} height={height} className="overflow-visible">
        <line
          x1={0}
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke={color}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * width},${height - ((v - min) / range) * (height - 4) - 2}`)
    .join(' ');

  return (
    <svg width={width} height={height} className="overflow-visible">
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
};

/* ─── Swiss SVG Donut Chart ───────────────────────────────── */
export const DonutChart: React.FC<{
  segments: SegmentItem[];
  size?: number;
  strokeWidth?: number;
  centerLabel?: string;
  centerValue?: string | number;
}> = ({ segments, size = 132, strokeWidth = 14, centerLabel, centerValue }) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  let cumulative = 0;

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--q-bg-muted)"
          strokeWidth={strokeWidth}
        />
        {total > 0 &&
          segments.map((seg) => {
            const val = Math.max(0, seg.value);
            if (val === 0) return null;
            const dash = (val / total) * circumference;
            const dashOffset = -cumulative;
            cumulative += dash;
            return (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
              />
            );
          })}
      </svg>
      {(centerValue !== undefined || centerLabel) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          {centerValue !== undefined && (
            <span className="text-lg font-semibold tracking-tight text-ink-primary tabular-nums leading-none">
              {centerValue}
            </span>
          )}
          {centerLabel && (
            <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-ink-secondary mt-1">
              {centerLabel}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
