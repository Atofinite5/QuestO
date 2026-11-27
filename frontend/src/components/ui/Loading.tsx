import React from 'react';

interface AppleSpinnerProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  label?: string;
  tone?: 'default' | 'indigo' | 'white';
}

const SPINNER_SIZES = {
  xs: { box: 14, stroke: 1.5, length: 3.5, dist: 3 },
  sm: { box: 18, stroke: 1.8, length: 4.5, dist: 4 },
  md: { box: 24, stroke: 2.2, length: 6, dist: 5 },
  lg: { box: 36, stroke: 3, length: 9, dist: 8 },
  xl: { box: 48, stroke: 4, length: 12, dist: 11 },
};

/**
 * Apple iOS / macOS Radiating Spoke Spinner
 * 12 precision-tapered capsule spokes with stepped opacity animation
 */
export const AppleSpinner: React.FC<AppleSpinnerProps> = ({
  size = 'md',
  className = '',
  label,
  tone = 'default',
}) => {
  const config = SPINNER_SIZES[size];
  const center = config.box / 2;

  const toneColor = {
    default: 'text-zinc-400 dark:text-zinc-500',
    indigo: 'text-indigo-500 dark:text-indigo-400',
    white: 'text-white/80',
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
        <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400 tracking-tight font-sans">
          {label}
        </span>
      )}
    </div>
  );
};

export const LoadingSpinner = AppleSpinner;

/**
 * Airbnb × Apple Frosted Glass Loading Pill / Card
 */
export const LoadingCard: React.FC<{ message?: string; height?: string }> = ({
  message = 'Curating workspace telemetry...',
  height = 'h-64',
}) => {
  return (
    <div className={`w-full ${height} rounded-3xl border border-zinc-200/60 dark:border-zinc-800/60 bg-gradient-to-b from-white/90 to-zinc-50/70 dark:from-zinc-900/80 dark:to-zinc-950/60 backdrop-blur-2xl flex flex-col items-center justify-center p-6 relative overflow-hidden shadow-xs`}>
      {/* Ambient breathing halo */}
      <div className="absolute w-64 h-64 rounded-full bg-gradient-to-tr from-indigo-500/10 via-purple-500/10 to-transparent blur-3xl pointer-events-none animate-pulse" />

      {/* Frosted floating capsule */}
      <div className="relative px-6 py-3.5 rounded-full bg-white/90 dark:bg-zinc-800/90 border border-zinc-200/80 dark:border-zinc-700/80 shadow-xl flex items-center gap-3 backdrop-blur-md">
        <AppleSpinner size="md" tone="indigo" />
        <span className="text-xs font-semibold tracking-tight text-zinc-800 dark:text-zinc-200 font-sans">
          {message}
        </span>
      </div>
    </div>
  );
};

/**
 * Full-screen frosted clearance overlay (Apple & Airbnb Grade)
 */
export const LoadingScreen: React.FC<{ message?: string; subtext?: string }> = ({
  message = 'Verifying workspace clearance...',
  subtext = 'Validating cryptographic company boundary & role authorization',
}) => {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-zinc-50/80 dark:bg-zinc-950/80 backdrop-blur-2xl text-zinc-900 dark:text-zinc-100 transition-all">
      <div className="relative flex flex-col items-center max-w-sm text-center px-8 py-9 rounded-3xl bg-white/90 dark:bg-zinc-900/90 border border-zinc-200/80 dark:border-zinc-800/80 shadow-2xl backdrop-blur-xl">
        {/* Ambient glow */}
        <div className="absolute inset-0 rounded-3xl bg-gradient-to-tr from-indigo-500/15 via-purple-500/10 to-transparent blur-2xl pointer-events-none" />

        <div className="relative mb-5">
          <AppleSpinner size="xl" tone="indigo" />
        </div>

        <h3 className="text-sm font-bold tracking-tight text-zinc-950 dark:text-white">
          {message}
        </h3>
        {subtext && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-2 leading-relaxed">
            {subtext}
          </p>
        )}

        {/* Micro progress line */}
        <div className="w-36 h-1 bg-zinc-100 dark:bg-zinc-800 rounded-full mt-5 overflow-hidden relative">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-cyan-400 rounded-full"
            style={{
              animation: 'loading-bar 1.8s cubic-bezier(0.65, 0, 0.35, 1) infinite',
            }}
          />
        </div>
      </div>
    </div>
  );
};

/* ─── Airbnb-Grade Skeleton Box Component ─────────────────────── */
export const SkeletonItem: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`airbnb-skeleton rounded-lg ${className}`} />
);

/**
 * High-Fidelity Apple/Airbnb Shimmer Skeletons
 * Mimics real layouts so screens never look blank or broken
 */
export const DashboardSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-zinc-50/50 dark:bg-zinc-950 min-h-0 overflow-hidden">
      {/* Top Header skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonItem className="h-3 w-36 rounded-full" />
          <SkeletonItem className="h-7 w-60 rounded-xl" />
          <SkeletonItem className="h-3 w-48 rounded-full" />
        </div>
        <SkeletonItem className="h-9 w-32 rounded-xl" />
      </div>

      {/* KPI Cards skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-3 shadow-xs">
            <div className="flex justify-between items-center">
              <SkeletonItem className="h-2.5 w-24 rounded-full" />
              <SkeletonItem className="h-5 w-5 rounded-md" />
            </div>
            <SkeletonItem className="h-8 w-20 rounded-lg" />
            <SkeletonItem className="h-2 w-32 rounded-full" />
          </div>
        ))}
      </div>

      {/* Grid 2 Column skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-4 shadow-xs">
          <SkeletonItem className="h-4 w-44 rounded-md" />
          <div className="space-y-3 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <SkeletonItem key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        </div>
        <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-4 shadow-xs">
          <SkeletonItem className="h-4 w-32 rounded-md" />
          <SkeletonItem className="h-44 rounded-2xl" />
        </div>
      </div>
    </div>
  );
};

/**
 * Daily Standups Skeleton
 */
export const StandupsSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-zinc-50/50 dark:bg-zinc-950 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48 rounded-xl" />
          <SkeletonItem className="h-3.5 w-80 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-28 rounded-xl" />
          <SkeletonItem className="h-9 w-36 rounded-xl" />
        </div>
      </div>

      {/* Adherence Strip */}
      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xs flex flex-wrap items-center justify-between gap-4">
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

      {/* Feed Cards */}
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xs space-y-3">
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

/**
 * Tasks & Quests Skeleton
 */
export const TasksSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-zinc-50/50 dark:bg-zinc-950 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-40 rounded-xl" />
          <SkeletonItem className="h-3.5 w-72 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-24 rounded-xl" />
          <SkeletonItem className="h-9 w-32 rounded-xl" />
        </div>
      </div>

      {/* Quest Bounty Strip */}
      <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xs flex items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-3.5 w-44 rounded-full" />
          <SkeletonItem className="h-2.5 w-64 rounded-full" />
        </div>
        <SkeletonItem className="h-8 w-28 rounded-full" />
      </div>

      {/* 4 Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((col) => (
          <div key={col} className="p-3.5 rounded-2xl bg-zinc-100/60 dark:bg-zinc-900/60 border border-zinc-200/60 dark:border-zinc-800/60 space-y-3">
            <div className="flex items-center justify-between pb-2">
              <SkeletonItem className="h-3.5 w-20 rounded-full" />
              <SkeletonItem className="h-4 w-6 rounded-md" />
            </div>
            {[1, 2].map((card) => (
              <div key={card} className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-2 shadow-xs">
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

/**
 * Roadmaps Skeleton
 */
export const RoadmapsSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-zinc-50/50 dark:bg-zinc-950 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48 rounded-xl" />
          <SkeletonItem className="h-3.5 w-80 rounded-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-32 rounded-xl" />
          <SkeletonItem className="h-9 w-40 rounded-xl" />
        </div>
      </div>

      {/* Active Initiative Banner */}
      <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <SkeletonItem className="h-4 w-32 rounded-full" />
          <SkeletonItem className="h-6 w-24 rounded-full" />
        </div>
        <SkeletonItem className="h-6 w-3/4 rounded-xl" />
        <SkeletonItem className="h-3.5 w-full rounded-full" />
        <SkeletonItem className="h-2 w-full rounded-full" />
      </div>

      {/* 4 Milestones Timeline */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xs space-y-3">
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
