import React from 'react';
import { cn } from '../../lib/cn';

export interface FieldLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  requiredMark?: boolean;
}

export const FieldLabel: React.FC<FieldLabelProps> = ({
  requiredMark,
  className,
  children,
  ...props
}) => (
  <label
    className={cn(
      'block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-secondary mb-1.5',
      className
    )}
    {...props}
  >
    {children}
    {requiredMark && <span className="text-[#DC6262] ml-0.5">*</span>}
  </label>
);

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  containerClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      error,
      leftIcon,
      rightSlot,
      required,
      className,
      containerClassName,
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
    return (
      <div className={cn('w-full', containerClassName)}>
        {label && (
          <FieldLabel htmlFor={inputId} requiredMark={required}>
            {label}
          </FieldLabel>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="absolute left-3 text-ink-tertiary pointer-events-none flex items-center">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            required={required}
            className={cn(
              'w-full h-9 rounded-xl bg-card border border-line text-[13px] text-ink-primary placeholder:text-ink-tertiary',
              'transition-colors duration-150 focus:outline-none focus:border-[#4355DB] focus:ring-2 focus:ring-[#4355DB]/15',
              'disabled:opacity-50 disabled:bg-muted',
              leftIcon ? 'pl-9' : 'pl-3',
              rightSlot ? 'pr-9' : 'pr-3',
              error && 'border-[#DC6262] focus:border-[#DC6262] focus:ring-[#DC6262]/15',
              className
            )}
            {...props}
          />
          {rightSlot && (
            <span className="absolute right-2.5 flex items-center">{rightSlot}</span>
          )}
        </div>
        {error ? (
          <p className="mt-1 text-[11px] text-[#DC6262] font-medium">{error}</p>
        ) : helperText ? (
          <p className="mt-1 text-[11px] text-ink-secondary">{helperText}</p>
        ) : null}
      </div>
    );
  }
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  containerClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, helperText, error, required, className, containerClassName, id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
    return (
      <div className={cn('w-full', containerClassName)}>
        {label && (
          <FieldLabel htmlFor={inputId} requiredMark={required}>
            {label}
          </FieldLabel>
        )}
        <textarea
          ref={ref}
          id={inputId}
          required={required}
          className={cn(
            'w-full px-3 py-2.5 rounded-xl bg-card border border-line text-[13px] text-ink-primary placeholder:text-ink-tertiary leading-relaxed',
            'transition-colors duration-150 focus:outline-none focus:border-[#4355DB] focus:ring-2 focus:ring-[#4355DB]/15 resize-none',
            'disabled:opacity-50 disabled:bg-muted',
            error && 'border-[#DC6262] focus:border-[#DC6262] focus:ring-[#DC6262]/15',
            className
          )}
          {...props}
        />
        {error ? (
          <p className="mt-1 text-[11px] text-[#DC6262] font-medium">{error}</p>
        ) : helperText ? (
          <p className="mt-1 text-[11px] text-ink-secondary">{helperText}</p>
        ) : null}
      </div>
    );
  }
);
Textarea.displayName = 'Textarea';
