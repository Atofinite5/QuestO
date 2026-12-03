import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView } from 'framer-motion';
import { Zap, Clock, ShieldCheck, TrendingUp, CornerDownRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

interface StatConfig {
  end: number;
  decimals?: number;
  suffix: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STATS: StatConfig[] = [
  { end: 10, suffix: 'x', label: 'Faster blocker triage', icon: Zap },
  { end: 65, suffix: '%', label: 'Less time on status loops', icon: Clock },
  { end: 100, suffix: '%', label: 'Agent verification coverage', icon: ShieldCheck },
  { end: 2.5, decimals: 1, suffix: 'x', label: 'Higher team output', icon: TrendingUp },
];

const CountUpNumber: React.FC<{ end: number; decimals?: number; suffix: string; trigger: boolean }> = ({
  end,
  decimals = 0,
  suffix,
  trigger,
}) => {
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!trigger) return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setVal(end);
      return;
    }

    let rafId = 0;
    const duration = 900;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(end * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setVal(end);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [end, trigger]);

  return (
    <span className="font-manrope font-bold text-4xl sm:text-[44px] tracking-[-0.03em] text-[#141414] tabular-nums">
      {decimals > 0 ? val.toFixed(decimals) : Math.round(val)}
      {suffix}
    </span>
  );
};

export const StatsSection: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const gridRef = useRef<HTMLDivElement>(null);
  const inView = useInView(gridRef, { once: true, amount: 0.35 });

  return (
    <section
      id="stats"
      className="bg-[#F7F7FB] py-[72px] lg:py-[120px] px-4 sm:px-6 lg:px-8 text-[#141414]"
    >
      <div className="max-w-[1200px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
        {/* Left Headline Column */}
        <motion.div
          initial={{ opacity: 0, y: 20, filter: 'blur(4px)' }}
          whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="lg:col-span-5 space-y-6"
        >
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
            OUTCOMES AT SCALE
          </p>
          <h2 className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08] text-[#141414]">
            The AI{' '}
            <span className="italic font-semibold text-[#5046E5]">work platform</span>
            <br />
            for modern teams
          </h2>
          <p className="font-inter text-base sm:text-[17px] leading-[1.6] text-[#5B5B6B] max-w-md">
            questo gives engineering, marketing, and operations leaders one calm surface to assign clear quests, surface blockers early, and ship without status chaos.
          </p>
          <button
            type="button"
            onClick={() => navigate(isAuthenticated ? '/app' : '/login')}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-full border border-[#E7E7EF] bg-white hover:border-[#5046E5]/50 hover:bg-[#EEF0FF]/40 text-sm font-semibold text-[#141414] transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
          >
            <CornerDownRight className="w-4 h-4 text-[#5046E5]" />
            <span>Discover our platform</span>
          </button>
        </motion.div>

        {/* Right 2x2 Stats Grid */}
        <div ref={gridRef} className="lg:col-span-7 relative">
          {/* Glowing center + sparkle */}
          <div
            aria-hidden="true"
            className="hidden sm:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-[#EEF0FF] border border-[#5046E5]/40 items-center justify-center text-[#5046E5] shadow-[0_0_24px_rgba(80,70,229,0.45)]"
          >
            <span className="text-base font-bold leading-none">+</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 rounded-[24px] bg-white border border-[#E7E7EF] overflow-hidden shadow-[0_12px_40px_rgba(20,20,20,0.04)]">
            {STATS.map((stat, idx) => {
              const Icon = stat.icon;
              return (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.5, delay: idx * 0.08, ease: 'easeOut' }}
                  className={`p-8 sm:p-10 flex flex-col justify-between gap-6 border-[#E7E7EF] ${
                    idx % 2 === 0 ? 'sm:border-r' : ''
                  } ${idx < 2 ? 'border-b' : idx === 2 ? 'border-b sm:border-b-0' : ''}`}
                >
                  <span className="w-9 h-9 rounded-full bg-[#EEF0FF] text-[#5046E5] flex items-center justify-center border border-[#5046E5]/20">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div>
                    <CountUpNumber
                      end={stat.end}
                      decimals={stat.decimals}
                      suffix={stat.suffix}
                      trigger={inView}
                    />
                    <p className="font-inter text-sm text-[#5B5B6B] mt-1.5">{stat.label}</p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
