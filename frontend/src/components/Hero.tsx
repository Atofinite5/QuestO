import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Mic,
  Paperclip,
  Plus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { UnblockedGridMark } from './ui/Logo';

export interface HeroProps {
  onLaunchSandbox?: () => void;
  onSubmitEod?: () => void;
}

const PLACEHOLDER_PHRASES = [
  'Plan my product launch…',
  "Summarize this week's tickets…",
  'Draft a client proposal…',
];

const STARS = [
  { top: '11%', left: '14%', size: 1.5, delay: 0 },
  { top: '16%', left: '31%', size: 2, delay: 0.7 },
  { top: '9%', left: '54%', size: 1.5, delay: 1.3 },
  { top: '14%', left: '76%', size: 2, delay: 0.5 },
  { top: '21%', left: '89%', size: 1.5, delay: 1.1 },
  { top: '26%', left: '19%', size: 2, delay: 1.6 },
  { top: '24%', left: '66%', size: 1.5, delay: 0.8 },
  { top: '31%', left: '84%', size: 1.5, delay: 1.8 },
  { top: '29%', left: '8%', size: 1.5, delay: 0.3 },
];

const AVATARS = [
  { initials: 'AR', bg: '#2563EB' },
  { initials: 'MK', bg: '#0F172A' },
  { initials: 'SL', bg: '#5046E5' },
  { initials: 'JD', bg: '#3B82F6' },
  { initials: 'NP', bg: '#1E40AF' },
];

export const Hero: React.FC<HeroProps> = ({ onLaunchSandbox }) => {
  const [prompt, setPrompt] = useState('');
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [typedLength, setTypedLength] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [replyVisible, setReplyVisible] = useState(false);
  const [lastSubmitted, setLastSubmitted] = useState('');
  const [activeModel, setActiveModel] = useState<'questo agent' | 'questo fast'>('questo agent');

  useEffect(() => {
    if (prompt.length > 0) return;
    const current = PLACEHOLDER_PHRASES[phraseIndex];

    const timer = setTimeout(
      () => {
        if (!isDeleting) {
          if (typedLength < current.length) {
            setTypedLength((n) => n + 1);
          } else {
            setIsDeleting(true);
          }
        } else {
          if (typedLength > 0) {
            setTypedLength((n) => n - 1);
          } else {
            setIsDeleting(false);
            setPhraseIndex((idx) => (idx + 1) % PLACEHOLDER_PHRASES.length);
          }
        }
      },
      !isDeleting && typedLength === current.length
        ? 1400
        : isDeleting
        ? 28
        : 48
    );

    return () => clearTimeout(timer);
  }, [prompt, phraseIndex, typedLength, isDeleting]);

  const animatedPlaceholder =
    prompt.length > 0
      ? ''
      : PLACEHOLDER_PHRASES[phraseIndex].slice(0, typedLength) || 'Describe what your team is shipping…';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isThinking) return;
    const query = prompt.trim() || PLACEHOLDER_PHRASES[phraseIndex];
    setLastSubmitted(query);
    setReplyVisible(false);
    setIsThinking(true);

    setTimeout(() => {
      setIsThinking(false);
      setReplyVisible(true);
    }, 1850);
  };

  return (
    <section
      id="top"
      className="relative overflow-hidden bg-[#F7F7FB] pt-32 pb-20 sm:pt-40 sm:pb-24 lg:pt-44 lg:pb-28"
    >
      {/* Top Aurora Horizon matching reference: deep navy corners -> cobalt/electric-blue arc -> soft icy blue -> clean #F7F7FB white */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[86%]"
        style={{
          background:
            'radial-gradient(115% 75% at 50% 4%, #040B22 0%, #091B4C 26%, #1342A6 46%, #2F75F6 63%, #9CC7FF 80%, #EEF5FF 92%, #F7F7FB 100%)',
        }}
      />
      {/* Luminous center-left & right aurora sweeps */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[1100px] h-[520px] rounded-full blur-[90px] opacity-55"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(56,146,255,0.55) 0%, rgba(37,99,235,0.28) 48%, transparent 78%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            'linear-gradient(180deg, rgba(247,247,251,0) 0%, rgba(247,247,251,0.85) 60%, #F7F7FB 100%)',
        }}
      />

      {/* Subtle twinkling star dots in top sky */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {STARS.map((star, idx) => (
          <motion.span
            key={idx}
            initial={{ opacity: 0.25 }}
            animate={{ opacity: [0.2, 0.85, 0.2] }}
            transition={{
              duration: 3.4,
              repeat: Infinity,
              delay: star.delay,
              ease: 'easeInOut',
            }}
            style={{
              top: star.top,
              left: star.left,
              width: star.size,
              height: star.size,
            }}
            className="absolute rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
          />
        ))}
      </div>

      {/* Main content container */}
      <div className="relative z-10 max-w-[1200px] mx-auto px-5 sm:px-6 flex flex-col items-center text-center">
        {/* Headline + Multiplayer cursors positioned cleanly outside text */}
        <div className="relative w-full max-w-[960px] mt-2">
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0, y: [0, -7, 0] }}
            transition={{
              opacity: { duration: 0.5, delay: 0.3 },
              y: { duration: 4.5, repeat: Infinity, ease: 'easeInOut' },
            }}
            className="hidden lg:flex items-center gap-1.5 absolute lg:-left-10 xl:-left-16 top-4 select-none"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M2 1.5L13.5 7.2L8.1 8.8L5.7 14L2 1.5Z"
                fill="#FFFFFF"
                stroke="#1E40AF"
                strokeWidth="1.2"
              />
            </svg>
            <span className="px-2.5 py-1 rounded-full bg-[#1E3A8A]/70 backdrop-blur-md border border-white/25 text-white text-[11px] font-medium shadow-[0_8px_20px_rgba(0,0,0,0.2)]">
              Aarav_88
            </span>
          </motion.div>

          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0, y: [0, 8, 0] }}
            transition={{
              opacity: { duration: 0.5, delay: 0.45 },
              y: { duration: 5.2, repeat: Infinity, ease: 'easeInOut' },
            }}
            className="hidden lg:flex items-center gap-1.5 absolute lg:-right-2 xl:-right-8 bottom-3 select-none"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M2 1.5L13.5 7.2L8.1 8.8L5.7 14L2 1.5Z"
                fill="#FBBF24"
                stroke="#050B1F"
                strokeWidth="1.2"
              />
            </svg>
            <span className="px-2.5 py-1 rounded-full bg-[#1E3A8A]/70 backdrop-blur-md border border-white/25 text-white text-[11px] font-medium shadow-[0_8px_20px_rgba(0,0,0,0.2)]">
              Michael Brooks
            </span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="font-manrope font-bold text-[44px] sm:text-[62px] lg:text-[74px] leading-[1.04] tracking-[-0.03em] text-white drop-shadow-[0_2px_20px_rgba(5,11,31,0.22)]"
          >
            Unblock your team&apos;s work,
            <br />
            <span className="italic font-semibold text-[#E8F1FF]">powered by AI</span>
          </motion.h1>
        </div>

        {/* Subtext */}
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.16 }}
          className="mt-5 max-w-[520px] text-[16px] sm:text-[18px] leading-[1.6] text-white/90 font-inter drop-shadow-[0_1px_12px_rgba(5,11,31,0.2)]"
        >
          questo is an AI agent workspace that helps teams plan, run and ship work faster.
        </motion.p>

        {/* Frosted White Glass AI Prompt Box resting on the light aurora transition */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.24 }}
          className="mt-10 w-full max-w-[640px]"
        >
          <form
            onSubmit={handleSubmit}
            className="relative rounded-[24px] bg-white/90 backdrop-blur-xl border border-white shadow-[0_24px_70px_rgba(37,99,235,0.22),0_4px_20px_rgba(15,23,42,0.06)] p-4 text-left transition-shadow focus-within:ring-2 focus-within:ring-[#2563EB]"
          >
            <label htmlFor="hero-questo-prompt" className="sr-only">
              Ask questo agent
            </label>
            <textarea
              id="hero-questo-prompt"
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder={animatedPlaceholder}
              className="w-full resize-none bg-transparent text-[#141414] placeholder:text-[#64748B] text-base leading-relaxed font-inter focus:outline-none px-1.5 pt-1"
            />

            {/* Bottom toolbar */}
            <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPrompt("Summarize this week's blockers across engineering & design")}
                  aria-label="Insert quick prompt"
                  className="w-7 h-7 rounded-full bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] text-[#141414] flex items-center justify-center transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveModel((m) => (m === 'questo agent' ? 'questo fast' : 'questo agent'))
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#2563EB]/20 text-[12px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE] transition-colors"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{activeModel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrompt('Review Q2 launch checklist.md and highlight missing owners')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] text-[12px] font-medium text-[#475569] transition-colors"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>Files</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrompt('Connect Slack + GitHub PRs and unblock stalled reviews')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] text-[12px] font-medium text-[#475569] transition-colors"
                >
                  <Wrench className="w-3 h-3" />
                  <span>Tools</span>
                </button>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[12px] font-medium text-[#475569]">
                  Auto
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[12px] font-medium text-[#475569] px-2 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0]">
                  ⊕ 100
                </span>
                <button
                  type="button"
                  aria-label="Voice input"
                  onClick={() => setPrompt('Draft a crisp client proposal for our Q3 platform rollout')}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#475569] hover:text-[#141414] hover:bg-[#F8FAFC] transition-colors"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <button
                  type="submit"
                  aria-label="Send prompt to questo agent"
                  disabled={isThinking}
                  className="w-9 h-9 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(37,99,235,0.4)] transition-all disabled:cursor-wait"
                >
                  {isThinking ? (
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
                      className="flex items-center justify-center"
                    >
                      <UnblockedGridMark size={18} variant="dark" showGhosts={false} />
                    </motion.div>
                  ) : (
                    <ArrowUp className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </form>

          {/* Animated sample reply card */}
          <AnimatePresence>
            {replyVisible && (
              <motion.div
                initial={{ opacity: 0, y: -10, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -8, height: 0 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <div className="mt-3 rounded-[20px] bg-white border border-[#E7E7EF] shadow-[0_18px_48px_rgba(20,20,20,0.06)] p-4 sm:p-5 text-left">
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>questo agent plan ready</span>
                    </div>
                    <span className="text-[11px] font-medium text-[#8A8A99]">0.8s · Synced context</span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-[#141414]">
                    Task: <span className="text-[#5B5B6B] font-normal">&ldquo;{lastSubmitted}&rdquo;</span>
                  </p>
                  <div className="mt-3 grid sm:grid-cols-3 gap-2">
                    {[
                      '1. Gather PR & Slack blockers',
                      '2. Assign owners & timeline',
                      '3. Ship digest to workspace',
                    ].map((step) => (
                      <div
                        key={step}
                        className="px-3 py-2 rounded-xl bg-[#F7F7FB] border border-[#E7E7EF] text-xs font-medium text-[#141414]"
                      >
                        {step}
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setReplyVisible(false)}
                      className="text-xs font-medium text-[#8A8A99] hover:text-[#141414]"
                    >
                      Dismiss preview
                    </button>
                    <Link
                      to="/login?mode=signup"
                      onClick={onLaunchSandbox}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#5046E5] hover:bg-[#4338CA] text-white text-xs font-semibold transition-colors"
                    >
                      <span>Run this in your workspace</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Trusted by 2,000+ teams */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.34 }}
          className="mt-10 flex flex-col sm:flex-row items-center gap-3.5 px-4 py-2 rounded-full bg-white/85 backdrop-blur-md border border-[#E2E8F0] shadow-[0_4px_16px_rgba(15,23,42,0.05)]"
        >
          <div className="flex items-center -space-x-2.5">
            {AVATARS.map((av) => (
              <div
                key={av.initials}
                style={{ backgroundColor: av.bg }}
                className="w-8 h-8 rounded-full border-2 border-white flex items-center justify-center text-[10px] font-bold text-white shadow-[0_2px_8px_rgba(0,0,0,0.12)]"
              >
                {av.initials}
              </div>
            ))}
          </div>
          <p className="text-sm font-medium text-[#475569]">
            Trusted by <span className="font-semibold text-[#0F172A]">2,000+ teams</span> shipping every day
          </p>
        </motion.div>
      </div>
    </section>
  );
};
