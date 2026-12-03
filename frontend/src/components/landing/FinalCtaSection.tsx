import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { QuestoLogo } from '../ui/Logo';

export const FinalCtaSection: React.FC = () => {
  const navigate = useNavigate();

  const goStart = () => navigate('/login?mode=signup');
  const goDemo = () => navigate('/login');

  return (
    <section
      id="cta"
      className="relative bg-[#F7F7FB] pt-12 pb-20 lg:pt-20 lg:pb-24 px-4 sm:px-6 lg:px-8 overflow-hidden"
    >
      {/* Subtle bottom-side sky-blue aurora wash matching the upper aurora horizon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-56"
        style={{
          background:
            'radial-gradient(70% 100% at 50% 100%, rgba(37,99,235,0.16) 0%, rgba(147,197,253,0.18) 52%, rgba(247,247,251,0) 100%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="relative z-10 max-w-[1200px] mx-auto rounded-[32px] bg-white/90 backdrop-blur-xl border border-[#E7E7EF] shadow-[0_24px_80px_rgba(80,70,229,0.10)] px-6 sm:px-12 py-16 sm:py-24 overflow-hidden text-center text-[#141414]"
      >
        {/* Soft pastel aurora wash inside lower CTA card */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(70% 60% at 50% 100%, rgba(80,70,229,0.10) 0%, rgba(165,180,252,0.12) 45%, rgba(255,255,255,0) 80%)',
          }}
        />

        <div className="relative z-10 max-w-2xl mx-auto flex flex-col items-center space-y-6">
          <QuestoLogo size={42} variant="light" showWordmark={false} animated />

          <h2 className="font-manrope text-[32px] sm:text-[48px] font-bold tracking-[-0.02em] leading-[1.08] text-[#141414]">
            Ready to{' '}
            <span className="italic font-semibold text-[#5046E5] pr-1.5">unblock</span> your team?
          </h2>

          <p className="font-inter text-base sm:text-[17px] text-[#5B5B6B] max-w-lg leading-[1.6]">
            Launch an isolated workspace in seconds, invite your team via code or link, and ship together with clarity.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={goStart}
              className="h-11 px-7 rounded-full bg-[#5046E5] hover:bg-[#4338CA] text-white text-sm font-semibold shadow-[0_10px_28px_rgba(80,70,229,0.32)] hover:-translate-y-0.5 transition-all duration-200 inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Start for free</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goDemo}
              className="h-11 px-7 rounded-full bg-white hover:bg-[#F7F7FB] text-[#141414] border border-[#E7E7EF] text-sm font-semibold hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
            >
              Book a demo
            </button>
          </div>

          <p className="text-xs text-[#8A8A99] pt-1">
            No credit card required · Free plan forever · Cancel anytime
          </p>
        </div>
      </motion.div>
    </section>
  );
};
