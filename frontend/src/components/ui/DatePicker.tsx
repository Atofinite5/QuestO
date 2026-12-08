import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  placeholder?: string;
  align?: 'left' | 'right';
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseIsoDate(iso?: string): Date {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  return new Date();
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatHumanDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const d = parseIsoDate(iso);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  placeholder = 'Select date',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState<Date>(() => parseIsoDate(value));
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (value) setViewDate(parseIsoDate(value));
  }, [value]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = Math.min(308, Math.max(240, window.innerWidth - 16));
    const popHeight = 356;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight && rect.top > popHeight;

    let left = align === 'right' ? rect.right - popWidth : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - popWidth - 8));
    const top = openUp ? Math.max(12, rect.top - popHeight - 8) : rect.bottom + 8;
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    let rafId = 0;
    const schedulePosition = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updatePosition();
      });
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', schedulePosition);
    window.addEventListener('scroll', schedulePosition, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', schedulePosition, true);
    };
  }, [open, align]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const todayIso = toIsoDate(new Date());
  const selectedIso = value || '';

  const cells: Array<{ date: Date; iso: string; inMonth: boolean }> = [];
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = new Date(year, month - 1, daysInPrevMonth - i);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, month, day);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: true });
  }
  const remaining = 42 - cells.length;
  for (let day = 1; day <= remaining; day++) {
    const d = new Date(year, month + 1, day);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: false });
  }

  const selectDate = (iso: string) => {
    onChange(iso);
    setViewDate(parseIsoDate(iso));
    setOpen(false);
  };

  const applyOffsetDays = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    selectDate(toIsoDate(d));
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border text-xs flex items-center justify-between gap-2 transition-all cursor-pointer text-left ${
          open
            ? 'border-indigo-500 ring-2 ring-indigo-500/20'
            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
        }`}
      >
        <span className={value ? 'font-medium text-zinc-900 dark:text-zinc-100 tabular-nums' : 'text-zinc-400'}>
          {value ? formatHumanDate(value) : placeholder}
        </span>
        <CalendarIcon className={`w-3.5 h-3.5 shrink-0 transition-colors ${open ? 'text-indigo-500' : 'text-zinc-400'}`} />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[100] w-[min(308px,calc(100vw-1rem))] rounded-3xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-2xl border border-zinc-200/80 dark:border-white/10 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.24)] p-4 select-none animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Header: Month & Navigation */}
            <div className="flex items-center justify-between mb-3">
              <div className="px-1">
                <span className="text-[14px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                  {MONTHS[month]}
                </span>{' '}
                <span className="text-[14px] font-medium text-zinc-400 tabular-nums">
                  {year}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month - 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month + 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick Sprint Presets */}
            <div className="flex items-center gap-1.5 mb-3 pb-3 border-b border-zinc-100 dark:border-zinc-800/80">
              {[
                { label: 'Today', offset: 0 },
                { label: '+3 days', offset: 3 },
                { label: '+1 week', offset: 7 },
                { label: '+2 weeks', offset: 14 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyOffsetDays(preset.offset)}
                  className="px-2.5 py-1 rounded-full bg-zinc-100/90 dark:bg-zinc-800/80 hover:bg-zinc-950 hover:text-white dark:hover:bg-white dark:hover:text-zinc-950 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 mb-1">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[10px] font-semibold uppercase tracking-wider text-zinc-400 py-1"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map(({ date, iso, inMonth }) => {
                const isSelected = iso === selectedIso;
                const isToday = iso === todayIso;

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => selectDate(iso)}
                    className={`relative h-9 w-9 mx-auto rounded-full text-xs tabular-nums flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                      isSelected
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold shadow-sm'
                        : inMonth
                        ? 'text-zinc-800 dark:text-zinc-200 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        : 'text-zinc-300 dark:text-zinc-600 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <span>{date.getDate()}</span>
                    {isToday && !isSelected && (
                      <span className="absolute bottom-1 w-1 h-1 rounded-full bg-indigo-500" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400 font-medium">
                {value ? formatHumanDate(value) : 'No date selected'}
              </span>
              <button
                type="button"
                onClick={() => selectDate(todayIso)}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Jump to Today
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

interface DateRangePickerProps {
  from: string; // YYYY-MM-DD or ''
  to: string;   // YYYY-MM-DD or ''
  onChange: (from: string, to: string) => void;
  placeholder?: string;
  align?: 'left' | 'right';
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  from,
  to,
  onChange,
  placeholder = 'Applied Date',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState<Date>(() => parseIsoDate(from || undefined));
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (from) setViewDate(parseIsoDate(from));
  }, [from]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = Math.min(312, Math.max(240, window.innerWidth - 16));
    const popHeight = 368;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight && rect.top > popHeight;

    let left = align === 'right' ? rect.right - popWidth : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - popWidth - 8));
    const top = openUp ? Math.max(12, rect.top - popHeight - 8) : rect.bottom + 8;
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    let rafId = 0;
    const schedulePosition = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updatePosition();
      });
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', schedulePosition);
    window.addEventListener('scroll', schedulePosition, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', schedulePosition, true);
    };
  }, [open, align]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const todayIso = toIsoDate(new Date());

  const cells: Array<{ date: Date; iso: string; inMonth: boolean }> = [];
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const d = new Date(year, month - 1, daysInPrevMonth - i);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, month, day);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: true });
  }
  const remaining = 42 - cells.length;
  for (let day = 1; day <= remaining; day++) {
    const d = new Date(year, month + 1, day);
    cells.push({ date: d, iso: toIsoDate(d), inMonth: false });
  }

  const handleDayClick = (iso: string) => {
    // Clicking the same single day clears it; clicking a second day forms a range; 3rd click starts fresh
    if (from && to && from === to) {
      if (iso === from) {
        onChange('', '');
      } else if (iso < from) {
        onChange(iso, from);
      } else {
        onChange(from, iso);
      }
      return;
    }
    onChange(iso, iso);
  };

  const applyPastPreset = (daysBack: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - daysBack);
    const startIso = toIsoDate(start);
    const endIso = toIsoDate(end);
    onChange(startIso, endIso);
    setViewDate(end);
  };

  const hasValue = Boolean(from || to);
  const triggerLabel = !hasValue
    ? placeholder
    : from && to && from !== to
      ? `${parseIsoDate(from).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${parseIsoDate(to).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
      : formatHumanDate(from || to);

  return (
    <>
      <div className="inline-flex items-center h-9 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 dark:hover:border-zinc-700 transition-all">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`h-full pl-3.5 ${hasValue ? 'pr-1.5' : 'pr-3.5'} flex items-center gap-2 text-xs font-medium cursor-pointer rounded-full`}
        >
          <CalendarIcon className={`w-3.5 h-3.5 shrink-0 ${hasValue || open ? 'text-zinc-950 dark:text-white' : 'text-zinc-400'}`} />
          <span className={hasValue ? 'text-zinc-900 dark:text-zinc-100 tabular-nums' : 'text-zinc-600 dark:text-zinc-300'}>
            {triggerLabel}
          </span>
        </button>
        {hasValue && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('', '');
            }}
            className="mr-1.5 p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            title="Clear date filter"
            aria-label="Clear date filter"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[100] w-[min(312px,calc(100vw-1rem))] rounded-3xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-2xl border border-zinc-200/80 dark:border-white/10 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.24)] p-4 select-none animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-3">
              <div className="px-1">
                <span className="text-[14px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                  {MONTHS[month]}
                </span>{' '}
                <span className="text-[14px] font-medium text-zinc-400 tabular-nums">
                  {year}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month - 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewDate(new Date(year, month + 1, 1))}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all cursor-pointer"
                  aria-label="Next month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick Past Filters */}
            <div className="flex items-center gap-1.5 mb-3 pb-3 border-b border-zinc-100 dark:border-zinc-800/80">
              {[
                { label: 'Today', days: 0 },
                { label: 'Last 7d', days: 6 },
                { label: 'Last 30d', days: 29 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPastPreset(preset.days)}
                  className="px-2.5 py-1 rounded-full bg-zinc-100/90 dark:bg-zinc-800/80 hover:bg-zinc-950 hover:text-white dark:hover:bg-white dark:hover:text-zinc-950 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
              {hasValue && (
                <button
                  type="button"
                  onClick={() => onChange('', '')}
                  className="ml-auto px-2 py-1 rounded-full text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 mb-1">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="text-center text-[10px] font-semibold uppercase tracking-wider text-zinc-400 py-1">
                  {wd}
                </div>
              ))}
            </div>

            {/* Days Grid with Range Highlight */}
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map(({ date, iso, inMonth }) => {
                const isStart = Boolean(from && iso === from);
                const isEnd = Boolean(to && iso === to);
                const isEdge = isStart || isEnd;
                const isInRange = Boolean(from && to && iso > from && iso < to);
                const isToday = iso === todayIso;

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => handleDayClick(iso)}
                    className={`relative h-9 w-full text-xs tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                      isEdge
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 rounded-full font-semibold shadow-sm'
                        : isInRange
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium'
                          : inMonth
                            ? 'text-zinc-800 dark:text-zinc-200 font-medium rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800'
                            : 'text-zinc-300 dark:text-zinc-600 rounded-full hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <span>{date.getDate()}</span>
                    {isToday && !isEdge && (
                      <span className="absolute bottom-1 w-1 h-1 rounded-full bg-indigo-500" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">
                {!hasValue
                  ? 'Click day, or 2 days for range'
                  : from === to
                    ? 'Click another day to set range'
                    : `${formatHumanDate(from)} → ${formatHumanDate(to)}`}
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="font-semibold text-zinc-950 dark:text-white hover:opacity-75 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
