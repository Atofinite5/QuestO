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
 * QuestO Repetitive Grid Motion Loader (1.7s seamless loop, respects prefers-reduced-motion)
 */
export const AppleSpinner: React.FC<AppleSpinnerProps> = ({
  size = 'md',
  tone = 'auto',
  className = '',
}) => {
  const variant = tone === 'white' ? 'inverted' : 'auto';
  return (
    <span role="status" aria-label="Loading" className={`inline-flex items-center justify-center ${className}`}>
      <UnblockedGridMark size={sizeMap[size]} variant={variant} animated />
    </span>
  );
};

export const LoadingSpinner = AppleSpinner;
export const QuestoLoader = AppleSpinner;

/**
 * Calm Engineering-Tool Loading Card featuring the repetitive QuestO grid mark
 */
export const LoadingCard: React.FC<{ message?: string; height?: string }> = ({
  message = 'Loading workspace...',
  height = 'h-64',
}) => {
  return (
    <div
      role="status"
      aria-label={message}
      className={`w-full ${height} rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex flex-col items-center justify-center p-6`}
    >
      <div className="flex flex-col items-center gap-3.5 text-center">
        <UnblockedGridMark size={44} animated />
        <span className="text-xs font-medium tracking-tight text-[#52525B] dark:text-[#A1A1AA]">
          {message}
        </span>
      </div>
    </div>
  );
};

/**
 * Full-screen Loading State using the repetitive QuestO Grid motion mark
 */
export const LoadingScreen: React.FC<{ message?: string; subtext?: string }> = ({
  message = 'Verifying workspace clearance...',
  subtext = 'Validating company boundary and role authorization',
}) => {
  return (
    <div role="status" aria-label={message} className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#FAFAFA] dark:bg-[#09090B] text-[#18181B] dark:text-[#FAFAFA]">
      <div className="flex flex-col items-center max-w-sm text-center px-8 py-8 rounded-2xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] shadow-sm">
        <div className="mb-5">
          <UnblockedGridMark size={52} animated />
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

export const DashboardSkeleton: React.FC = () => (
  <div className="flex-1 p-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 flex items-center justify-center">
    <LoadingCard message="Loading command center..." height="min-h-[420px] max-w-md" />
  </div>
);

export const StandupsSkeleton: React.FC = () => (
  <div className="flex-1 p-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 flex items-center justify-center">
    <LoadingCard message="Loading standup logs..." height="min-h-[420px] max-w-md" />
  </div>
);

export const TasksSkeleton: React.FC = () => (
  <div className="flex-1 p-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 flex items-center justify-center">
    <LoadingCard message="Loading tasks board..." height="min-h-[420px] max-w-md" />
  </div>
);

export const RoadmapsSkeleton: React.FC = () => (
  <div className="flex-1 p-6 bg-[#FAFAFA] dark:bg-[#09090B] min-h-0 flex items-center justify-center">
    <LoadingCard message="Loading engineering roadmaps..." height="min-h-[420px] max-w-md" />
  </div>
);
