import React from 'react';
import { UnblockedGridMark } from './Logo';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
}) => {
  return (
    <div className="py-12 px-6 text-center rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] flex flex-col items-center justify-center">
      <div className="mb-3 flex items-center justify-center">
        {icon || <UnblockedGridMark size={36} variant="muted" />}
      </div>
      <h3 className="text-sm font-bold text-[#18181B] dark:text-[#FAFAFA] mb-1">
        {title}
      </h3>
      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] max-w-sm mb-4">
        {description}
      </p>
      {action && <div className="flex items-center justify-center">{action}</div>}
    </div>
  );
};
