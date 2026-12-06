import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useMotionTemplate, useScroll, useSpring, useTransform } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { QuestoLogo } from './ui/Logo';
import { GithubIcon } from './GithubIcon';

interface FooterColumn {
  title: string;
  links: { label: string; target?: string; href?: string; badge?: string }[];
}

const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: 'PRODUCT',
    links: [
      { label: 'questo agent', target: 'features' },
      { label: 'Team memory', target: 'features' },
      { label: 'Connected workflows', target: 'how-it-works' },
      { label: 'Pricing', target: 'pricing' },
    ],
  },
  {
    title: 'SOLUTIONS',
    links: [
      { label: 'Engineering teams', target: 'stats' },
      { label: 'Product launches', target: 'how-it-works' },
      { label: 'Founder & CTO ops', target: 'features' },
      { label: 'Enterprise security', target: 'faq' },
    ],
  },
  {
    title: 'RESOURCES',
    links: [
      { label: 'Logo showcase', target: 'logo-showcase' },
      { label: 'Customer stories', target: 'testimonials' },
      { label: 'FAQ', target: 'faq' },
      { label: 'Workspace login', href: '/login' },
    ],
  },
  {
    title: 'COMPANY',
    links: [
      { label: 'About questo', target: 'stats' },
      { label: 'Careers', href: 'mailto:tech@questo.sbs', badge: "We're hiring" },
      { label: 'Contact support', href: 'mailto:tech@questo.sbs' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
    ],
  },
];

export const Footer: React.FC = () => {
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [openColumn, setOpenColumn] = useState<string | null>('PRODUCT');

  const wordmarkRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: wordmarkRef,
    offset: ['start end', 'end end'],
  });
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 24,
    restDelta: 0.001,
  });
  const revealEdge = useTransform(smoothProgress, [0.05, 0.92], [0, 128]);
  const revealTail = useTransform(revealEdge, (v) => Math.max(0, v - 28));
  const revealMid = useTransform(revealEdge, (v) => Math.max(0, v - 12));
  const revealMask = useMotionTemplate`linear-gradient(90deg, rgba(0,0,0,1) ${revealTail}%, rgba(0,0,0,0.45) ${revealMid}%, rgba(0,0,0,0) ${revealEdge}%)`;
  const wordmarkOpacity = useTransform(smoothProgress, [0.02, 0.78], [0.06, 0.3]);

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubscribed(true);
    setEmail('');
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <footer className="relative bg-[#F7F7FB] text-[#141414] overflow-hidden">
      {/* Downside Aurora Fade Covering: light icy-white top fading into airy sky-blue & electric-cobalt aurora mist */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(247,247,251,1) 0%, rgba(239,246,255,0.88) 48%, rgba(219,234,254,0.92) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-1/4 w-[620px] h-[420px] rounded-full blur-[110px] opacity-75"
        style={{
          background:
            'radial-gradient(circle, rgba(37,99,235,0.22) 0%, rgba(96,165,250,0.18) 55%, transparent 80%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-1/5 w-[520px] h-[380px] rounded-full blur-[110px] opacity-65"
        style={{
          background:
            'radial-gradient(circle, rgba(80,70,229,0.16) 0%, rgba(59,130,246,0.14) 55%, transparent 80%)',
        }}
      />

      {/* Top 1px subtle divider */}
      <div
        aria-hidden="true"
        className="relative z-10 h-px w-full bg-gradient-to-r from-transparent via-[#5046E5]/30 to-transparent"
      />

      <div className="relative z-10 max-w-[1200px] mx-auto px-5 sm:px-6 pt-16 pb-8">
        {/* Top split: left brand + newsletter + social, right 4 columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 pb-14 border-b border-[#E7E7EF]">
          {/* Left column */}
          <div className="lg:col-span-4 flex flex-col justify-between gap-8">
            <div>
              <QuestoLogo size="md" variant="light" />
              <p className="mt-4 text-sm text-[#5B5B6B] leading-relaxed max-w-[320px]">
                An AI agent workspace that helps engineering and product teams plan, run and ship
                work faster.
              </p>

              {/* Newsletter frosted glass pill form */}
              <form onSubmit={handleSubscribe} className="mt-6 max-w-[340px]">
                <label htmlFor="footer-newsletter" className="sr-only">
                  Subscribe to product updates
                </label>
                <div className="flex items-center p-1 rounded-full bg-white/85 border border-[#E7E7EF] backdrop-blur-xl shadow-[0_6px_20px_rgba(20,20,20,0.04)] focus-within:border-[#5046E5]">
                  <input
                    id="footer-newsletter"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (subscribed) setSubscribed(false);
                    }}
                    placeholder={subscribed ? "You're on the list" : 'you@company.com'}
                    disabled={subscribed}
                    className="flex-1 min-w-0 bg-transparent px-4 py-2 text-sm text-[#141414] placeholder:text-[#8A8A99] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className={`px-4 py-2 rounded-full text-xs font-semibold transition-all shrink-0 inline-flex items-center gap-1.5 ${
                      subscribed
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-[#5046E5] hover:bg-[#4338CA] text-white shadow-[0_4px_12px_rgba(80,70,229,0.28)]'
                    }`}
                  >
                    {subscribed ? (
                      <>
                        <span>You&apos;re in</span>
                        <Check className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <span>Subscribe</span>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* 5 social glass circle buttons */}
            <div className="flex items-center gap-2.5">
              <a
                href="https://x.com"
                target="_blank"
                rel="noreferrer"
                aria-label="questo on X"
                className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-[#E7E7EF] hover:border-[#5046E5]/40 flex items-center justify-center text-[#5B5B6B] hover:text-[#5046E5] shadow-sm transition-all"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>
              <a
                href="https://linkedin.com"
                target="_blank"
                rel="noreferrer"
                aria-label="questo on LinkedIn"
                className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-[#E7E7EF] hover:border-[#5046E5]/40 flex items-center justify-center text-[#5B5B6B] hover:text-[#5046E5] shadow-sm transition-all"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M4.98 3.5a2.5 2.5 0 11-.02 5.001 2.5 2.5 0 01.02-5zM3 9h4v12H3zm7 0h3.8v1.7h.05c.53-1 1.82-2.05 3.75-2.05C21.6 8.65 22 11.2 22 14.5V21h-4v-5.7c0-1.36-.02-3.1-1.9-3.1-1.9 0-2.18 1.48-2.18 3V21H10z" />
                </svg>
              </a>
              <a
                href="https://github.com"
                target="_blank"
                rel="noreferrer"
                aria-label="questo on GitHub"
                className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-[#E7E7EF] hover:border-[#5046E5]/40 flex items-center justify-center text-[#5B5B6B] hover:text-[#5046E5] shadow-sm transition-all"
              >
                <GithubIcon className="w-4 h-4" />
              </a>
              <a
                href="https://youtube.com"
                target="_blank"
                rel="noreferrer"
                aria-label="questo on YouTube"
                className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-[#E7E7EF] hover:border-[#5046E5]/40 flex items-center justify-center text-[#5B5B6B] hover:text-[#5046E5] shadow-sm transition-all"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M23.5 6.2a3 3 0 00-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 00.5 6.2 31.3 31.3 0 000 12a31.3 31.3 0 00.5 5.8 3 3 0 002.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 002.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z" />
                </svg>
              </a>
              <a
                href="https://discord.com"
                target="_blank"
                rel="noreferrer"
                aria-label="questo on Discord"
                className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-[#E7E7EF] hover:border-[#5046E5]/40 flex items-center justify-center text-[#5B5B6B] hover:text-[#5046E5] shadow-sm transition-all"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M20.3 4.4A18.5 18.5 0 0015.7 3c-.2.4-.4.9-.6 1.3a17 17 0 00-6.2 0A12 12 0 008.3 3 18.5 18.5 0 003.7 4.4C.8 8.8 0 13.1.4 17.3a18.8 18.8 0 005.7 2.9c.5-.6.9-1.3 1.2-2a12 12 0 01-1.9-.9l.5-.4c3.6 1.7 7.6 1.7 11.2 0l.5.4c-.6.3-1.2.7-1.9.9.3.7.7 1.4 1.2 2a18.7 18.7 0 005.7-2.9c.5-4.9-.8-9.1-3.3-12.9zM8.7 14.8c-1.1 0-2-1-2-2.2s.9-2.2 2-2.2 2 1 2 2.2-.9 2.2-2 2.2zm6.6 0c-1.1 0-2-1-2-2.2s.9-2.2 2-2.2 2 1 2 2.2-.9 2.2-2 2.2z" />
                </svg>
              </a>
            </div>
          </div>

          {/* Right 4 columns (desktop grid, mobile accordion) */}
          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-4 gap-4 md:gap-8">
            {FOOTER_COLUMNS.map((col) => {
              const isOpen = openColumn === col.title;
              return (
                <div key={col.title} className="border-b border-[#E7E7EF] md:border-b-0 pb-3 md:pb-0">
                  <button
                    type="button"
                    onClick={() => setOpenColumn((prev) => (prev === col.title ? null : col.title))}
                    aria-expanded={isOpen}
                    className="md:hidden w-full flex items-center justify-between py-2 text-left text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8A8A99]"
                  >
                    <span>{col.title}</span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  <div className="hidden md:block text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8A8A99] mb-4">
                    {col.title}
                  </div>
                  <ul
                    className={`space-y-3 mt-2 md:mt-0 ${
                      isOpen ? 'block' : 'hidden md:block'
                    }`}
                  >
                    {col.links.map((item) => (
                      <li key={item.label}>
                        {item.target ? (
                          <button
                            type="button"
                            onClick={() => scrollToSection(item.target!)}
                            className="text-sm text-[#5B5B6B] hover:text-[#141414] transition-colors"
                          >
                            {item.label}
                          </button>
                        ) : item.href?.startsWith('/') ? (
                          <Link
                            to={item.href}
                            className="text-sm text-[#5B5B6B] hover:text-[#141414] transition-colors"
                          >
                            {item.label}
                          </Link>
                        ) : (
                          <a
                            href={item.href}
                            className="inline-flex items-center gap-2 text-sm text-[#5B5B6B] hover:text-[#141414] transition-colors"
                          >
                            <span>{item.label}</span>
                            {item.badge && (
                              <span className="px-2 py-0.5 rounded-full bg-[#EEF0FF] border border-[#5046E5]/25 text-[10px] font-semibold text-[#5046E5]">
                                {item.badge}
                              </span>
                            )}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>

        {/* Full-height pixel-feathered editorial wordmark synced cleanly to scroll */}
        <div
          ref={wordmarkRef}
          aria-hidden="true"
          className="relative py-6 sm:py-8 select-none overflow-hidden"
          style={{
            WebkitMaskImage:
              'linear-gradient(180deg, rgba(0,0,0,0.95) 45%, rgba(0,0,0,0.45) 88%, rgba(0,0,0,0.16) 100%)',
            maskImage:
              'linear-gradient(180deg, rgba(0,0,0,0.95) 45%, rgba(0,0,0,0.45) 88%, rgba(0,0,0,0.16) 100%)',
          }}
        >
          {/* Faint base anchor — pixel-identical centering */}
          <div className="font-manrope font-bold tracking-[-0.04em] leading-[1.06] text-[20vw] sm:text-[138px] lg:text-[184px] text-[#0F172A]/[0.05] text-center">
            QuestO
          </div>

          {/* Progressive pixel-feathered fade-in layer aligned 1:1 with inset-0 */}
          <motion.div
            style={{
              WebkitMaskImage: revealMask,
              maskImage: revealMask,
              opacity: wordmarkOpacity,
            }}
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            <span className="font-manrope font-bold tracking-[-0.04em] leading-[1.06] text-[20vw] sm:text-[138px] lg:text-[184px] bg-gradient-to-r from-[#2563EB] via-[#5046E5] to-[#3B82F6] bg-clip-text text-transparent text-center select-none">
              QuestO
            </span>
          </motion.div>
        </div>
      </div>
    </footer>
  );
};
