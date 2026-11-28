import React from 'react';

interface AppleSpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  label?: string;
  tone?: 'default' | 'indigo' | 'cobalt' | 'white';
}

const SPINNER_SIZES = {
  xs: { box: 14, stroke: 1.5, length: 3.5, dist: 3 },
  sm: { box: 18, stroke: 1.8, length: 4.5, dist: 4 },
  md: { box: 24, stroke: 2.2, length: 6, dist: 5 },
  lg: { box: 36, stroke: 3, length: 9, dist: 8 },
  xl: { box: 48, stroke: 4, length: 12, dist: 11 },
};

export const AppleSpinner: React.FC<AppleSpinnerProps> = ({
  size = 'md',
  className = '',
  label,
  tone = 'default',
}) => {
  const config = SPINNER_SIZES[size];
  const center = config.box / 2;

  const toneColor = {
    default: 'text-ink-tertiary',
    indigo: 'text-[#4355DB]',
    cobalt: 'text-[#4355DB]',
    white: 'text-white/85',
  }[tone];

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width={config.box}
        height={config.box}
        viewBox={`0 0 ${config.box} ${config.box}`}
        fill="none"
        className="shrink-0"
      >
        {Array.from({ length: 12 }).map((_, i) => {
          const angle = (i * 30 * Math.PI) / 180;
          const x1 = center + config.dist * Math.sin(angle);
          const y1 = center - config.dist * Math.cos(angle);
          const x2 = center + (config.dist + config.length) * Math.sin(angle);
          const y2 = center - (config.dist + config.length) * Math.cos(angle);

          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="currentColor"
              strokeWidth={config.stroke}
              strokeLinecap="round"
              className={toneColor}
              style={{
                animation: 'apple-spoke-fade 1s linear infinite',
                animationDelay: `${(i * (1 / 12) - 1).toFixed(3)}s`,
              }}
            />
          );
        })}
      </svg>

      {label && (
        <span className="text-xs font-medium text-ink-secondary tracking-tight font-sans">
          {label}
        </span>
      )}
    </div>
  );
};

export const LoadingSpinner = AppleSpinner;

export const LoadingCard: React.FC<{ message?: string; height?: string }> = ({
  message = 'Loading workspace data...',
  height = 'h-64',
}) => {
  return (
    <div
      className={`w-full ${height} rounded-xl border border-line bg-card flex flex-col items-center justify-center p-6 shadow-swiss-xs`}
    >
      <div className="px-5 py-3 rounded-full bg-canvas border border-line shadow-swiss-xs flex items-center gap-3">
        <AppleSpinner size="sm" tone="cobalt" />
        <span className="text-xs font-medium tracking-tight text-ink-primary">
          {message}
        </span>
      </div>
    </div>
  );
};

export const LoadingScreen: React.FC<{ message?: string; subtext?: string }> = ({
  message = 'Verifying workspace session...',
  subtext = 'Checking account profile and company clearance',
}) => {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-canvas text-ink-primary transition-all">
      <div className="flex flex-col items-center max-w-sm text-center px-8 py-9 rounded-2xl bg-card border border-line shadow-swiss-md">
        <div className="mb-5">
          <AppleSpinner size="lg" tone="cobalt" />
        </div>

        <h3 className="text-sm font-semibold tracking-tight text-ink-primary">
          {message}
        </h3>
        {subtext && (
          <p className="text-xs text-ink-secondary mt-1.5 leading-relaxed">
            {subtext}
          </p>
        )}

        <div className="w-36 h-1 bg-muted rounded-full mt-5 overflow-hidden relative">
          <div
            className="h-full bg-[#4355DB] rounded-full"
            style={{
              animation: 'loading-bar 1.8s cubic-bezier(0.65, 0, 0.35, 1) infinite',
            }}
          />
        </div>
      </div>
    </div>
  );
};

export const SkeletonItem: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`airbnb-skeleton rounded-lg ${className}`} />
);

export const DashboardSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto w-full space-y-6 bg-canvas min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-line">
        <div className="space-y-2">
          <SkeletonItem className="h-3 w-36 rounded-full" />
          <SkeletonItem className="h-7 w-64 rounded-lg" />
          <SkeletonItem className="h-3 w-48 rounded-full" />
        </div>
        <SkeletonItem className="h-9 w-36 rounded-xl" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-xl bg-card border border-line space-y-3 shadow-swiss-xs">
            <div className="flex justify-between items-center">
              <SkeletonItem className="h-2.5 w-24 rounded-full" />
              <SkeletonItem className="h-7 w-7 rounded-lg" />
            </div>
            <SkeletonItem className="h-8 w-20 rounded-lg" />
            <SkeletonItem className="h-2.5 w-32 rounded-full" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-6 rounded-xl bg-card border border-line space-y-4 shadow-swiss-xs">
          <SkeletonItem className="h-4 w-44 rounded-md" />
          <div className="space-y-3 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <SkeletonItem key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        </div>
        <div className="p-6 rounded-xl bg-card border border-line space-y-4 shadow-swiss-xs">
          <SkeletonItem className="h-4 w-32 rounded-md" />
          <SkeletonItem className="h-44 rounded-xl" />
        </div>
      </div>
    </div>
  );
};

export const StandupsSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto w-full space-y-6 bg-canvas min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48 rounded-lg" />
          <SkeletonItem className="h-3.5 w-80 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-28 rounded-xl" />
          <SkeletonItem className="h-9 w-36 rounded-xl" />
        </div>
      </div>

      <div className="p-4 rounded-xl bg-card border border-line shadow-swiss-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <SkeletonItem className="w-10 h-10 rounded-full" />
          <div className="space-y-1.5">
            <SkeletonItem className="h-3.5 w-32 rounded-full" />
            <SkeletonItem className="h-2.5 w-24 rounded-full" />
          </div>
        </div>
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <SkeletonItem key={i} className="h-7 w-20 rounded-full" />
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="p-4 rounded-xl bg-card border border-line shadow-swiss-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <SkeletonItem className="w-8 h-8 rounded-full" />
                <div className="space-y-1.5">
                  <SkeletonItem className="h-3 w-28 rounded-full" />
                  <SkeletonItem className="h-2 w-20 rounded-full" />
                </div>
              </div>
              <SkeletonItem className="h-5 w-16 rounded-full" />
            </div>
            <SkeletonItem className="h-10 rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const TasksSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto w-full space-y-6 bg-canvas min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-40 rounded-lg" />
          <SkeletonItem className="h-3.5 w-72 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-24 rounded-xl" />
          <SkeletonItem className="h-9 w-32 rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((col) => (
          <div key={col} className="p-3.5 rounded-xl bg-muted/50 border border-line space-y-3">
            <div className="flex items-center justify-between pb-2">
              <SkeletonItem className="h-3.5 w-20 rounded-full" />
              <SkeletonItem className="h-4 w-6 rounded-md" />
            </div>
            {[1, 2].map((card) => (
              <div key={card} className="p-3.5 rounded-xl bg-card border border-line space-y-2 shadow-swiss-xs">
                <SkeletonItem className="h-3 w-full rounded-md" />
                <SkeletonItem className="h-2.5 w-3/4 rounded-md" />
                <div className="flex justify-between items-center pt-2">
                  <SkeletonItem className="h-5 w-14 rounded-full" />
                  <SkeletonItem className="h-5 w-5 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

export const RoadmapsSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto w-full space-y-6 bg-canvas min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48 rounded-lg" />
          <SkeletonItem className="h-3.5 w-80 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-32 rounded-xl" />
          <SkeletonItem className="h-9 w-40 rounded-xl" />
        </div>
      </div>

      <div className="p-6 rounded-xl bg-card border border-line shadow-swiss-xs space-y-4">
        <div className="flex items-center justify-between">
          <SkeletonItem className="h-4 w-32 rounded-full" />
          <SkeletonItem className="h-6 w-24 rounded-full" />
        </div>
        <SkeletonItem className="h-6 w-3/4 rounded-lg" />
        <SkeletonItem className="h-3.5 w-full rounded-full" />
        <SkeletonItem className="h-2 w-full rounded-full" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-xl bg-card border border-line shadow-swiss-xs space-y-3">
            <div className="flex justify-between items-center">
              <SkeletonItem className="h-3 w-16 rounded-full" />
              <SkeletonItem className="h-5 w-20 rounded-full" />
            </div>
            <SkeletonItem className="h-4 w-48 rounded-md" />
            <div className="space-y-2 pt-2">
              <SkeletonItem className="h-3 w-full rounded-md" />
              <SkeletonItem className="h-3 w-5/6 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
