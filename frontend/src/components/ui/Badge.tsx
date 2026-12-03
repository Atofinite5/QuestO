import React from 'react';

export type BadgeColor =
  | 'zinc'
  | 'rose'
  | 'orange'
  | 'yellow'
  | 'emerald'
  | 'blue'
  | 'purple'
  | 'indigo'
  | 'xp'
  | 'blocked'
  | 'at_risk'
  | 'on_track'
  | 'pending';

interface BadgeProps {
  children: React.ReactNode;
  color?: BadgeColor;
  className?: string;
  dot?: boolean;
}

const colorMap: Record<BadgeColor, string> = {
  zinc: 'bg-[#F4F4F5] text-[#52525B] dark:bg-[#27272A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#27272A]',
  pending: 'bg-[#F4F4F5] text-[#52525B] dark:bg-[#27272A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#27272A]',
  rose: 'bg-[#DC2626]/10 text-[#DC2626] dark:text-[#F87171] border-[#DC2626]/20',
  blocked: 'bg-[#DC2626]/10 text-[#DC2626] dark:text-[#F87171] border-[#DC2626]/20',
  orange: 'bg-[#D97706]/10 text-[#D97706] dark:text-[#FBBF24] border-[#D97706]/20',
  at_risk: 'bg-[#D97706]/10 text-[#D97706] dark:text-[#FBBF24] border-[#D97706]/20',
  yellow: 'bg-amber-50 text-[#D97706] dark:bg-amber-500/10 dark:text-[#FBBF24] border-amber-200 dark:border-amber-500/20',
  xp: 'bg-amber-50 text-[#B45309] dark:bg-[#F59E0B]/15 dark:text-[#FBBF24] border-amber-200/80 dark:border-[#F59E0B]/30',
  emerald: 'bg-[#16A34A]/10 text-[#16A34A] dark:text-[#4ADE80] border-[#16A34A]/20',
  on_track: 'bg-[#16A34A]/10 text-[#16A34A] dark:text-[#4ADE80] border-[#16A34A]/20',
  blue: 'bg-[#EEF2FF] text-[#4F46E5] dark:bg-[rgba(129,140,248,0.12)] dark:text-[#818CF8] border-[#4F46E5]/20 dark:border-[#818CF8]/25',
  purple: 'bg-[#EEF2FF] text-[#4F46E5] dark:bg-[rgba(129,140,248,0.12)] dark:text-[#818CF8] border-[#4F46E5]/20 dark:border-[#818CF8]/25',
  indigo: 'bg-[#EEF2FF] text-[#4F46E5] dark:bg-[rgba(129,140,248,0.12)] dark:text-[#818CF8] border-[#4F46E5]/20 dark:border-[#818CF8]/25',
};

const dotColorMap: Record<BadgeColor, string> = {
  zinc: 'bg-[#71717A]',
  pending: 'bg-[#71717A]',
  rose: 'bg-[#DC2626]',
  blocked: 'bg-[#DC2626]',
  orange: 'bg-[#D97706]',
  at_risk: 'bg-[#D97706]',
  yellow: 'bg-[#F59E0B]',
  xp: 'bg-[#F59E0B]',
  emerald: 'bg-[#16A34A]',
  on_track: 'bg-[#16A34A]',
  blue: 'bg-[#4F46E5] dark:bg-[#818CF8]',
  purple: 'bg-[#4F46E5] dark:bg-[#818CF8]',
  indigo: 'bg-[#4F46E5] dark:bg-[#818CF8]',
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  color = 'zinc',
  className = '',
  dot = true,
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${colorMap[color]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColorMap[color]}`} />}
      {children}
    </span>
  );
};
