import React from 'react';
import { cn } from '../../lib/cn';

export type BadgeColor =
  | 'neutral'
  | 'cobalt'
  | 'orange'
  | 'success'
  | 'warning'
  | 'error'
  | 'purple'
  // Legacy aliases preserved for existing pages
  | 'zinc'
  | 'rose'
  | 'yellow'
  | 'emerald'
  | 'blue'
  | 'indigo';

interface BadgeProps {
  children: React.ReactNode;
  color?: BadgeColor;
  dot?: boolean;
  className?: string;
}

const COLOR_MAP: Record<BadgeColor, { pill: string; dot: string }> = {
  neutral: {
    pill: 'bg-muted text-ink-secondary border-line',
    dot: 'bg-ink-tertiary',
  },
  cobalt: {
    pill: 'bg-cobalt-soft text-cobalt-ink border-[#4355DB]/20',
    dot: 'bg-[#4355DB]',
  },
  orange: {
    pill: 'bg-apricot-soft text-[#B46322] dark:text-[#E99A58] border-[#E99A58]/30',
    dot: 'bg-[#E99A58]',
  },
  success: {
    pill: 'bg-[#269B68]/10 text-[#1E7E54] dark:text-[#4BC48F] border-[#269B68]/25',
    dot: 'bg-[#269B68]',
  },
  warning: {
    pill: 'bg-[#E5A13D]/12 text-[#9E6A18] dark:text-[#E5A13D] border-[#E5A13D]/30',
    dot: 'bg-[#E5A13D]',
  },
  error: {
    pill: 'bg-[#DC6262]/10 text-[#B84343] dark:text-[#EC8787] border-[#DC6262]/25',
    dot: 'bg-[#DC6262]',
  },
  purple: {
    pill: 'bg-[#7C5CDB]/10 text-[#6142BC] dark:text-[#A992EB] border-[#7C5CDB]/25',
    dot: 'bg-[#7C5CDB]',
  },
  // Legacy aliases mapped cleanly to Swiss Editorial tokens
  zinc: {
    pill: 'bg-muted text-ink-secondary border-line',
    dot: 'bg-ink-tertiary',
  },
  indigo: {
    pill: 'bg-cobalt-soft text-cobalt-ink border-[#4355DB]/20',
    dot: 'bg-[#4355DB]',
  },
  blue: {
    pill: 'bg-cobalt-soft text-cobalt-ink border-[#4355DB]/20',
    dot: 'bg-[#4355DB]',
  },
  emerald: {
    pill: 'bg-[#269B68]/10 text-[#1E7E54] dark:text-[#4BC48F] border-[#269B68]/25',
    dot: 'bg-[#269B68]',
  },
  yellow: {
    pill: 'bg-[#E5A13D]/12 text-[#9E6A18] dark:text-[#E5A13D] border-[#E5A13D]/30',
    dot: 'bg-[#E5A13D]',
  },
  rose: {
    pill: 'bg-[#DC6262]/10 text-[#B84343] dark:text-[#EC8787] border-[#DC6262]/25',
    dot: 'bg-[#DC6262]',
  },
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  color = 'neutral',
  dot = false,
  className = '',
}) => {
  const styles = COLOR_MAP[color] || COLOR_MAP.neutral;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border leading-tight whitespace-nowrap',
        styles.pill,
        className
      )}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', styles.dot)} />}
      {children}
    </span>
  );
};
