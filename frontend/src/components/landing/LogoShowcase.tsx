import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView } from 'framer-motion';

const STATIC_TILES = [
  'M19 6 H26 Q30 6 30 10 V26 Q30 30 26 30 H10 Q6 30 6 26 V19 Q6 6 19 6 Z',
  'M40 6 H56 Q60 6 60 10 V26 Q60 30 56 30 H40 Q36 30 36 26 V10 Q36 6 40 6 Z',
  'M70 6 H77 Q90 6 90 19 V26 Q90 30 86 30 H70 Q66 30 66 26 V10 Q66 6 70 6 Z',
  'M10 36 H26 Q30 36 30 40 V56 Q30 60 26 60 H10 Q6 60 6 56 V40 Q6 36 10 36 Z',
  'M70 36 H86 Q90 36 90 40 V56 Q90 60 86 60 H70 Q66 60 66 56 V40 Q66 36 70 36 Z',
  'M10 66 H26 Q30 66 30 70 V86 Q30 90 26 90 H19 Q6 90 6 77 V70 Q6 66 10 66 Z',
  'M40 66 H56 Q60 66 60 70 V86 Q60 90 56 90 H40 Q36 90 36 86 V70 Q36 66 40 66 Z',
];

const TILE_UNIT = 'M4 0 H20 Q24 0 24 4 V11 Q24 24 11 24 H4 Q0 24 0 20 V4 Q0 0 4 0 Z';

type TimelineStage = 'hidden' | 'grid-in' | 'settled' | 'freed' | 'wordmark';

export const LogoShowcase: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const isInView = useInView(containerRef, { once: true, amount: 0.45 });
  const [stage, setStage] = useState<TimelineStage>('hidden');
  const [replayCount, setReplayCount] = useState(0);

  useEffect(() => {
    if (!isInView && replayCount === 0) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setStage('wordmark');
      return;
    }

    setStage('grid-in');
    const t1 = window.setTimeout(() => setStage('settled'), 800);
    const t2 = window.setTimeout(() => setStage('freed'), 1000);
    const t3 = window.setTimeout(() => setStage('wordmark'), 1700);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [isInView, replayCount]);

  const handleInteractiveSnap = () => {
    if (stage === 'wordmark') {
      // Snap back into the grid briefly then pop back out cleanly
      setStage('settled');
      window.setTimeout(() => setStage('freed'), 260);
      window.setTimeout(() => setStage('wordmark'), 820);
    } else {
      setReplayCount((c) => c + 1);
    }
  };

  const isFreed = stage === 'freed' || stage === 'wordmark';

  return (
    <section
      id="logo-showcase"
      ref={containerRef}
      aria-label="questo brand identity showcase"
      className="relative min-h-[75vh] sm:min-h-[85vh] bg-white text-[#141414] border-y border-[#E7E7EF] flex flex-col items-center justify-center py-[72px] lg:py-[120px] px-4 sm:px-6 overflow-hidden"
    >
      {/* Subtle Light Blueprint Dots + Intersection Marks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage: 'radial-gradient(rgba(80,70,229,0.14) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute top-16 left-10 text-[#5046E5]/30 font-mono">+</div>
      <div aria-hidden="true" className="pointer-events-none absolute bottom-20 right-14 text-[#5046E5]/30 font-mono">+</div>

      {/* Breathing Soft Indigo Pastel Glow */}
      <motion.div
        aria-hidden="true"
        animate={{ scale: [1, 1.08, 1], opacity: [0.35, 0.55, 0.35] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[360px] sm:w-[560px] h-[360px] sm:h-[560px] rounded-full blur-[120px]"
        style={{
          background: 'radial-gradient(circle, rgba(80,70,229,0.14) 0%, rgba(238,240,255,0.65) 55%, transparent 80%)',
        }}
      />

      <div className="relative z-10 max-w-[1200px] mx-auto flex flex-col items-center text-center gap-10">
        <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8A8A99]">
          BUILT ON THE UNBLOCKED GRID
        </p>

        {/* Interactive Choreographed Logo Mark + Wordmark */}
        <button
          type="button"
          onClick={handleInteractiveSnap}
          onMouseEnter={() => {
            if (stage === 'wordmark') handleInteractiveSnap();
          }}
          aria-label="Replay questo unblocked grid logo animation"
          className="group flex flex-col md:flex-row items-center justify-center gap-6 sm:gap-10 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] rounded-[24px] p-4"
        >
          <svg
            viewBox="0 0 112 112"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-[140px] h-[140px] sm:w-[220px] sm:h-[220px] overflow-visible shrink-0"
          >
            {/* 7 Stationary Q Tiles popping in sequentially (60ms stagger) */}
            {STATIC_TILES.map((d, i) => (
              <motion.path
                key={i}
                d={d}
                fill="#141414"
                initial={{ opacity: 0, scale: 0.6 }}
                animate={
                  stage === 'hidden'
                    ? { opacity: 0, scale: 0.6 }
                    : { opacity: 1, scale: 1 }
                }
                transition={{
                  type: 'spring',
                  stiffness: 260,
                  damping: 20,
                  delay: stage === 'grid-in' ? i * 0.06 : 0,
                }}
                style={{ transformOrigin: 'center', transformBox: 'fill-box' }}
              />
            ))}

            {/* Ghost 1 (25% opacity trail) */}
            <motion.path
              d={TILE_UNIT}
              fill="#5046E5"
              initial={{ opacity: 0, x: 66, y: 66 }}
              animate={
                isFreed
                  ? { opacity: [0.2, 0.28, 0.2], x: 66, y: 66 }
                  : { opacity: 0, x: 66, y: 66 }
              }
              transition={
                isFreed
                  ? { duration: 3, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 0.2 }
              }
            />

            {/* Ghost 2 (50% opacity trail) */}
            <motion.path
              d={TILE_UNIT}
              fill="#5046E5"
              initial={{ opacity: 0, x: 66, y: 66, rotate: 0 }}
              animate={
                isFreed
                  ? { opacity: [0.42, 0.55, 0.42], x: 71, y: 71, rotate: 5 }
                  : { opacity: 0, x: 66, y: 66, rotate: 0 }
              }
              transition={
                isFreed
                  ? { duration: 3, repeat: Infinity, ease: 'easeInOut' }
                  : { duration: 0.2 }
              }
              style={{ transformOrigin: '12px 12px' }}
            />

            {/* The 8th Tile: starts white in grid (66,66), breaks free -> purple (77,77, 10deg), floats softly in idle */}
            <motion.path
              d={TILE_UNIT}
              initial={{ opacity: 0, scale: 0.6, x: 66, y: 66, rotate: 0, fill: '#141414' }}
              animate={
                stage === 'hidden'
                  ? { opacity: 0, scale: 0.6, x: 66, y: 66, rotate: 0, fill: '#141414' }
                  : stage === 'grid-in' || stage === 'settled'
                    ? { opacity: 1, scale: 1, x: 66, y: 66, rotate: 0, fill: '#141414' }
                    : stage === 'freed'
                      ? { opacity: 1, scale: 1, x: 77, y: 77, rotate: 10, fill: '#5046E5' }
                      : {
                          opacity: 1,
                          scale: 1,
                          x: [77, 80, 77],
                          y: [77, 74, 77],
                          rotate: [10, 12, 10],
                          fill: '#5046E5',
                        }
              }
              transition={
                stage === 'wordmark'
                  ? { duration: 3, repeat: Infinity, ease: 'easeInOut' }
                  : {
                      type: 'spring',
                      stiffness: 220,
                      damping: 18,
                      delay: stage === 'grid-in' ? 7 * 0.06 : 0,
                    }
              }
              style={{ transformOrigin: '12px 12px' }}
            />
          </svg>

          {/* Wordmark + Tagline reveal at 1.7s */}
          <motion.div
            initial={{ opacity: 0, x: -18 }}
            animate={stage === 'wordmark' ? { opacity: 1, x: 0 } : { opacity: 0, x: -18 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="text-center md:text-left"
          >
            <div className="font-manrope font-bold text-5xl sm:text-[72px] lowercase tracking-[-0.04em] leading-none text-[#141414]">
              questo
            </div>
            <p className="font-inter text-base sm:text-xl text-[#5B5B6B] mt-3 tracking-tight">
              Unblock <span className="italic text-[#5046E5]">everything.</span>
            </p>
          </motion.div>
        </button>

        {/* 3 Brand Value Glass Chips */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {['Unblocked by default', 'Built for teams', 'AI that ships'].map((chip) => (
            <span
              key={chip}
              className="px-4 py-2 rounded-full bg-[#F7F7FB] border border-[#E7E7EF] text-xs font-medium text-[#141414]"
            >
              {chip}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
};
