import React from 'react';
import { cn } from '../../lib/cn';

export const TableWrapper: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn('w-full overflow-x-auto', className)} {...props}>
    <table className="w-full text-left border-collapse">{children}</table>
  </div>
);

export const TableHead: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...props
}) => (
  <thead
    className={cn(
      'border-b border-line bg-muted/45 text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-secondary',
      className
    )}
    {...props}
  >
    {children}
  </thead>
);

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...props
}) => (
  <tbody className={cn('divide-y divide-line text-[13px] text-ink-primary', className)} {...props}>
    {children}
  </tbody>
);

export const TableRow: React.FC<
  React.HTMLAttributes<HTMLTableRowElement> & { clickable?: boolean }
> = ({ clickable = false, className, children, ...props }) => (
  <tr
    className={cn(
      'transition-colors',
      clickable && 'hover:bg-muted/45 cursor-pointer',
      className
    )}
    {...props}
  >
    {children}
  </tr>
);

export const TableHeaderCell: React.FC<React.ThHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...props
}) => (
  <th className={cn('px-4 py-2.5 font-semibold whitespace-nowrap', className)} {...props}>
    {children}
  </th>
);

export const TableCell: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({
  className,
  children,
  ...props
}) => (
  <td className={cn('px-4 py-3 align-middle', className)} {...props}>
    {children}
  </td>
);
