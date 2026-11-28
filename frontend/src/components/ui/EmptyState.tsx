import React from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '../../lib/cn';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'py-12 px-6 text-center rounded-xl border border-dashed border-line-strong bg-muted/35 flex flex-col items-center justify-center',
        className
      )}
    >
      <div className="w-11 h-11 rounded-xl bg-card border border-line text-ink-secondary flex items-center justify-center mb-3 shadow-swiss-xs">
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <h3 className="text-[14px] font-semibold text-ink-primary mb-1">{title}</h3>
      <p className="text-xs text-ink-secondary max-w-sm leading-relaxed mb-4">{description}</p>
      {action && <div>{action}</div>}
    </div>
  );
};
