import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  trend?: string;
  trendPositive?: boolean;
  icon?: React.ReactNode;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  trend,
  trendPositive = true,
  icon,
}) => {
  return (
    <div className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] flex flex-col justify-between transition-ui">
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#52525B] dark:text-[#A1A1AA]">
          {label}
        </span>
        {icon && (
          <span className="text-[#71717A] dark:text-[#A1A1AA] flex items-center justify-center">
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[28px] leading-none font-bold font-mono tabular-nums tracking-tight text-[#18181B] dark:text-[#FAFAFA]">
          {value}
        </div>
        {trend && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium font-mono tabular-nums ${
              trendPositive
                ? 'text-[#16A34A] bg-[#16A34A]/10'
                : 'text-[#DC2626] bg-[#DC2626]/10'
            }`}
          >
            <span aria-hidden="true">{trendPositive ? '▲' : '▼'}</span>
            {trend}
          </span>
        )}
      </div>
    </div>
  );
};
