import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from '../../lib/cn';
import { FieldLabel } from './Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  containerClassName?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, helperText, required, className, containerClassName, id, children, ...props }, ref) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
    return (
      <div className={cn('w-full', containerClassName)}>
        {label && (
          <FieldLabel htmlFor={selectId} requiredMark={required}>
            {label}
          </FieldLabel>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            required={required}
            className={cn(
              'w-full h-9 pl-3 pr-8 rounded-xl bg-card border border-line text-[13px] text-ink-primary appearance-none cursor-pointer',
              'transition-colors duration-150 focus:outline-none focus:border-[#4355DB] focus:ring-2 focus:ring-[#4355DB]/15',
              'disabled:opacity-50 disabled:bg-muted',
              error && 'border-[#DC6262]',
              className
            )}
            {...props}
          >
            {children}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-ink-tertiary absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
Select.displayName = 'Select';

export interface DropdownOption {
  id: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface DropdownProps {
  trigger: React.ReactNode;
  items: DropdownOption[];
  align?: 'left' | 'right';
  widthClass?: string;
  header?: React.ReactNode;
  activeId?: string;
}

export const Dropdown: React.FC<DropdownProps> = ({
  trigger,
  items,
  align = 'right',
  widthClass = 'w-56',
  header,
  activeId,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <div onClick={() => setOpen((prev) => !prev)}>{trigger}</div>
      {open && (
        <div
          className={cn(
            'absolute z-50 mt-2 rounded-xl bg-card border border-line shadow-swiss-lg py-1.5 overflow-hidden',
            align === 'right' ? 'right-0' : 'left-0',
            widthClass
          )}
        >
          {header && <div className="px-3 py-2 border-b border-line">{header}</div>}
          <div className="p-1 space-y-0.5 max-h-72 overflow-y-auto">
            {items.map((item) => {
              const isSelected = activeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onSelect();
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer disabled:opacity-40',
                    item.danger
                      ? 'text-[#DC6262] hover:bg-[#DC6262]/10'
                      : isSelected
                      ? 'bg-cobalt-soft text-cobalt-ink font-semibold'
                      : 'text-ink-primary hover:bg-muted'
                  )}
                >
                  {item.icon && <span className="shrink-0 text-ink-secondary">{item.icon}</span>}
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium">{item.label}</div>
                    {item.description && (
                      <div className="text-[11px] text-ink-secondary truncate">{item.description}</div>
                    )}
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#4355DB] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
