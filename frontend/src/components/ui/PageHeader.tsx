import React from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, action }) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-[#E4E4E7] dark:border-[#27272A]">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18181B] dark:text-[#FAFAFA]">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-1">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
};
