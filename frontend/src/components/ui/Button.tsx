import React from 'react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'editorial' | 'ghost' | 'danger' | 'soft';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#4355DB] hover:bg-[#3546C7] text-white border border-transparent shadow-swiss-xs',
  editorial:
    'bg-[#171717] hover:bg-[#2B2B2B] dark:bg-[#F4F3EF] dark:hover:bg-white text-white dark:text-[#171717] border border-transparent shadow-swiss-xs',
  secondary:
    'bg-card hover:bg-muted text-ink-primary border border-line hover:border-line-strong shadow-swiss-xs',
  soft:
    'bg-cobalt-soft hover:bg-[#E2E6FA] dark:hover:bg-[#4355DB]/25 text-cobalt-ink border border-[#4355DB]/15',
  ghost:
    'bg-transparent hover:bg-muted text-ink-secondary hover:text-ink-primary border border-transparent',
  danger:
    'bg-[#DC6262] hover:bg-[#C75050] text-white border border-transparent shadow-swiss-xs',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-[11px] rounded-lg gap-1.5',
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-4 text-[13px] rounded-xl gap-2',
  lg: 'h-10 px-5 text-sm rounded-xl gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      className,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center font-medium tracking-[-0.01em] transition-all duration-150 select-none cursor-pointer',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4355DB]/35 focus-visible:ring-offset-1 focus-visible:ring-offset-canvas',
          'disabled:opacity-50 disabled:pointer-events-none active:scale-[0.99]',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className
        )}
        {...props}
      >
        {loading ? (
          <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0" />
        ) : (
          leftIcon && <span className="shrink-0 flex items-center">{leftIcon}</span>
        )}
        {children && <span className="truncate">{children}</span>}
        {!loading && rightIcon && (
          <span className="shrink-0 flex items-center">{rightIcon}</span>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
