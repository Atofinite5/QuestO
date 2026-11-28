import React from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '../../lib/cn';

interface StatCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  trend?: string;
  trendPositive?: boolean;
  icon?: React.ReactNode;
  accent?: 'cobalt' | 'orange' | 'success' | 'warning' | 'error' | 'neutral';
  onClick?: () => void;
  className?: string;
}

const ACCENT_BG: Record<NonNullable<StatCardProps['accent']>, string> = {
  cobalt: 'bg-cobalt-soft text-[#4355DB]',
  orange: 'bg-apricot-soft text-[#D47D36]',
  success: 'bg-[#269B68]/10 text-[#269B68]',
  warning: 'bg-[#E5A13D]/12 text-[#B87B1B]',
  error: 'bg-[#DC6262]/10 text-[#DC6262]',
  neutral: 'bg-muted text-ink-secondary',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtitle,
  trend,
  trendPositive = true,
  icon,
  accent = 'neutral',
  onClick,
  className,
}) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'w-full text-left p-5 rounded-xl bg-card border border-line shadow-swiss-xs flex flex-col justify-between gap-4',
        onClick && 'transition-all duration-150 hover:border-line-strong hover:shadow-swiss-sm cursor-pointer',
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-secondary">
          {label}
        </span>
        {icon && (
          <span
            className={cn(
              'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
              ACCENT_BG[accent]
            )}
          >
            {icon}
          </span>
        )}
      </div>

      <div>
        <div className="text-2xl sm:text-[28px] leading-none font-semibold tracking-[-0.025em] text-ink-primary tabular-nums">
          {value}
        </div>
        {subtitle && (
          <p className="text-xs text-ink-secondary mt-1.5 leading-snug">{subtitle}</p>
        )}
        {trend && (
          <div className="flex items-center gap-1.5 mt-2.5 text-xs font-medium">
            {trendPositive ? (
              <TrendingUp className="w-3.5 h-3.5 text-[#269B68] shrink-0" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-[#DC6262] shrink-0" />
            )}
            <span className={trendPositive ? 'text-[#269B68]' : 'text-[#DC6262]'}>{trend}</span>
          </div>
        )}
      </div>
    </Tag>
  );
};
