import React from 'react';
import { UnblockedGridMark } from './Logo';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type SpinnerTone = 'auto' | 'white' | 'indigo';

interface AppleSpinnerProps {
  size?: SpinnerSize;
  tone?: SpinnerTone;
  className?: string;
}

const sizeMap: Record<SpinnerSize, number> = {
  xs: 16,
  sm: 20,
  md: 24,
  lg: 32,
  xl: 44,
};

/**
 * Unblocked Grid motion loader (2.8s freed-tile loop, respects prefers-reduced-motion)
 */
export const AppleSpinner: React.FC<AppleSpinnerProps> = ({
  size = 'md',
  tone = 'auto',
  className = '',
}) => {
  const variant = tone === 'white' ? 'dark' : 'auto';
  return (
    <span role="status" aria-label="Loading" className={`inline-flex items-center justify-center ${className}`}>
      <UnblockedGridMark size={sizeMap[size]} variant={variant} animated />
    </span>
  );
};

export const LoadingSpinner = AppleSpinner;

/**
 * Calm Engineering-Tool Loading Card (no gradients, no glassmorphism)
 */
export const LoadingCard: React.FC<{ message?: string; height?: string }> = ({
  message = 'Loading workspace...',
  height = 'h-64',
}) => {
  return (
    <div
      className={`w-full ${height} rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex flex-col items-center justify-center p-6`}
    >
      <div className="flex flex-col items-center gap-3">
        <UnblockedGridMark size={32} animated />
        <span className="text-xs font-medium tracking-tight text-[#52525B] dark:text-[#A1A1AA]">
          {message}
        </span>
      </div>
    </div>
  );
};

/**
 * Full-screen Loading State using the Unblocked Grid 2.8s loop
 */
export const LoadingScreen: React.FC<{ message?: string; subtext?: string }> = ({
  message = 'Verifying workspace clearance...',
  subtext = 'Validating company boundary and role authorization',
}) => {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAFAFA] dark:bg-[#09090B] text-[#18181B] dark:text-[#FAFAFA]">
      <div className="flex flex-col items-center max-w-sm text-center px-8 py-8 rounded-2xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A]">
        <div className="mb-4">
          <UnblockedGridMark size={40} animated />
        </div>
        <h3 className="text-sm font-bold tracking-tight text-[#18181B] dark:text-[#FAFAFA]">
          {message}
        </h3>
        {subtext && (
          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1.5 leading-relaxed">
            {subtext}
          </p>
        )}
      </div>
    </div>
  );
};

export const SkeletonItem: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`airbnb-skeleton rounded-md ${className}`} />
);

export const DashboardSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <SkeletonItem className="h-3 w-36" />
          <SkeletonItem className="h-7 w-60" />
          <SkeletonItem className="h-3 w-48" />
        </div>
        <SkeletonItem className="h-9 w-32" />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-3">
            <SkeletonItem className="h-3 w-24" />
            <SkeletonItem className="h-7 w-20" />
            <SkeletonItem className="h-2.5 w-32" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-4">
          <SkeletonItem className="h-4 w-44" />
          <div className="space-y-3 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <SkeletonItem key={i} className="h-11" />
            ))}
          </div>
        </div>
        <div className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-4">
          <SkeletonItem className="h-4 w-32" />
          <SkeletonItem className="h-44" />
        </div>
      </div>
    </div>
  );
};

export const StandupsSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48" />
          <SkeletonItem className="h-3.5 w-80" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-28" />
          <SkeletonItem className="h-9 w-36" />
        </div>
      </div>
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-3">
            <div className="flex items-center justify-between">
              <SkeletonItem className="h-4 w-32" />
              <SkeletonItem className="h-5 w-16 rounded-full" />
            </div>
            <SkeletonItem className="h-10" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const TasksSkeleton: React.FC = () => {
  return (
    <div className="flex-1 p-6 space-y-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-40" />
          <SkeletonItem className="h-3.5 w-72" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-24" />
          <SkeletonItem className="h-9 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((col) => (
          <div key={col} className="p-3.5 rounded-xl bg-[#F4F4F5] dark:bg-[#27272A]/40 border border-[#E4E4E7] dark:border-[#27272A] space-y-3">
            <SkeletonItem className="h-4 w-24" />
            {[1, 2].map((card) => (
              <div key={card} className="p-3.5 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-2">
                <SkeletonItem className="h-3 w-full" />
                <SkeletonItem className="h-2.5 w-3/4" />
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
    <div className="flex-1 p-6 space-y-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonItem className="h-7 w-48" />
          <SkeletonItem className="h-3.5 w-80" />
        </div>
        <div className="flex gap-2">
          <SkeletonItem className="h-9 w-32" />
          <SkeletonItem className="h-9 w-40" />
        </div>
      </div>
      <div className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-4">
        <SkeletonItem className="h-6 w-3/4" />
        <SkeletonItem className="h-3.5 w-full" />
        <SkeletonItem className="h-2 w-full" />
      </div>
    </div>
  );
};
