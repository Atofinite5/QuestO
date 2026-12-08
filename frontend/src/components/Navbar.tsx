import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Cpu,
  HelpCircle,
  Layers,
  Menu,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { QuestoLogo } from './ui/Logo';

export interface NavbarProps {
  onScrollToSection?: (id: string) => void;
  onOpenCommandPalette?: () => void;
  onOpenSettings?: () => void;
}

interface DropdownItem {
  label: string;
  description: string;
  target: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRODUCT_ITEMS: DropdownItem[] = [
  {
    label: 'questo agent',
    description: 'Autonomous planning and blocker resolution in one command.',
    target: 'features',
    icon: Sparkles,
  },
  {
    label: 'Team memory',
    description: 'Persistent context across engineering docs, PRs, and threads.',
    target: 'features',
    icon: Cpu,
  },
  {
    label: 'Connected workflows',
    description: 'Sync Slack, GitHub, Jira, and calendar without manual handoffs.',
    target: 'how-it-works',
    icon: Workflow,
  },
];

const RESOURCE_ITEMS: DropdownItem[] = [
  {
    label: 'Brand & design system',
    description: 'Explore the Unblocked Grid mark and kinetic system showcase.',
    target: 'logo-showcase',
    icon: Layers,
  },
  {
    label: 'Customer stories',
    description: 'See how modern product and eng teams unblock delivery.',
    target: 'testimonials',
    icon: BookOpen,
  },
  {
    label: 'FAQ & support',
    description: 'Answers on security, rollout, pricing, and workspace invites.',
    target: 'faq',
    icon: HelpCircle,
  },
];

export const Navbar: React.FC<NavbarProps> = ({ onScrollToSection }) => {
  const [scrolled, setScrolled] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'product' | 'resources' | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  const navigateTo = (id: string) => {
    setOpenDropdown(null);
    setMobileOpen(false);
    if (onScrollToSection) {
      onScrollToSection(id);
      return;
    }
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <header
        ref={navRef}
        className={`fixed inset-x-0 z-50 transition-all duration-300 ${
          scrolled ? 'top-3 px-4 sm:px-6' : 'top-0 px-4 sm:px-8'
        }`}
      >
        <nav
          aria-label="Primary"
          className={`mx-auto flex items-center justify-between transition-all duration-300 ${
            scrolled
              ? 'max-w-[1180px] h-16 px-5 sm:px-6 rounded-full bg-white/90 backdrop-blur-xl border border-[#E7E7EF] shadow-[0_14px_40px_rgba(15,23,42,0.08)]'
              : 'max-w-[1240px] h-[84px] px-1 rounded-none bg-transparent border border-transparent'
          }`}
        >
          {/* Left: medium logo */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-label="questo home"
            className="flex items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5]"
          >
            <QuestoLogo size="md" variant={scrolled ? 'light' : 'dark'} />
          </a>

          {/* Center links (medium sizing) */}
          <div className="hidden lg:flex items-center gap-1.5 relative">
            {/* Product dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openDropdown === 'product'}
                aria-haspopup="menu"
                onClick={() =>
                  setOpenDropdown((prev) => (prev === 'product' ? null : 'product'))
                }
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                  scrolled
                    ? 'text-[#5B5B6B] hover:text-[#141414] hover:bg-[#141414]/[0.04]'
                    : 'text-white/85 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <span>Product</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    openDropdown === 'product' ? 'rotate-180' : 'opacity-65'
                  }`}
                />
              </button>

              <AnimatePresence>
                {openDropdown === 'product' && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    role="menu"
                    className="absolute left-0 top-full mt-3 w-[min(330px,calc(100vw-2rem))] p-2 rounded-[20px] bg-white/95 backdrop-blur-xl border border-[#E7E7EF] shadow-[0_24px_60px_rgba(15,23,42,0.14)]"
                  >
                    {PRODUCT_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => navigateTo(item.target)}
                          className="w-full flex items-start gap-3 p-3 rounded-xl text-left hover:bg-[#F7F7FB] transition-colors group"
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#EEF0FF] border border-[#5046E5]/15 flex items-center justify-center shrink-0 text-[#5046E5] group-hover:bg-[#5046E5] group-hover:text-white transition-colors">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-[#141414] font-manrope">
                              {item.label}
                            </div>
                            <p className="text-xs text-[#5B5B6B] leading-relaxed mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('features')}
              className={`px-4 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'text-[#5B5B6B] hover:text-[#141414] hover:bg-[#141414]/[0.04]'
                  : 'text-white/85 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              Features
            </button>

            <button
              type="button"
              onClick={() => navigateTo('how-it-works')}
              className={`px-4 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'text-[#5B5B6B] hover:text-[#141414] hover:bg-[#141414]/[0.04]'
                  : 'text-white/85 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              Solutions
            </button>

            {/* Resources dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openDropdown === 'resources'}
                aria-haspopup="menu"
                onClick={() =>
                  setOpenDropdown((prev) => (prev === 'resources' ? null : 'resources'))
                }
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                  scrolled
                    ? 'text-[#5B5B6B] hover:text-[#141414] hover:bg-[#141414]/[0.04]'
                    : 'text-white/85 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <span>Resources</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    openDropdown === 'resources' ? 'rotate-180' : 'opacity-65'
                  }`}
                />
              </button>

              <AnimatePresence>
                {openDropdown === 'resources' && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    role="menu"
                    className="absolute left-0 top-full mt-3 w-[min(330px,calc(100vw-2rem))] p-2 rounded-[20px] bg-white/95 backdrop-blur-xl border border-[#E7E7EF] shadow-[0_24px_60px_rgba(15,23,42,0.14)]"
                  >
                    {RESOURCE_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => navigateTo(item.target)}
                          className="w-full flex items-start gap-3 p-3 rounded-xl text-left hover:bg-[#F7F7FB] transition-colors group"
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#EEF0FF] border border-[#5046E5]/15 flex items-center justify-center shrink-0 text-[#5046E5] group-hover:bg-[#5046E5] group-hover:text-white transition-colors">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-[#141414] font-manrope">
                              {item.label}
                            </div>
                            <p className="text-xs text-[#5B5B6B] leading-relaxed mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('pricing')}
              className={`px-4 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'text-[#5B5B6B] hover:text-[#141414] hover:bg-[#141414]/[0.04]'
                  : 'text-white/85 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              Pricing
            </button>
          </div>

          {/* Right CTAs matching reference pill hierarchy */}
          <div className="hidden lg:flex items-center gap-3">
            <Link
              to="/login"
              className={`px-3.5 py-2 rounded-full text-[15px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'text-[#5B5B6B] hover:text-[#141414]'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              Log in
            </Link>
            <button
              type="button"
              onClick={() => navigateTo('cta')}
              className={`px-5 py-2.5 rounded-full text-[14px] font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'bg-[#F7F7FB] hover:bg-[#EEF0FF] text-[#141414] border border-[#E7E7EF]'
                  : 'bg-[#07112B]/65 hover:bg-[#07112B]/85 text-white border border-white/15 backdrop-blur-md'
              }`}
            >
              Get in touch
            </button>
            <Link
              to="/login?mode=signup"
              className={`px-5 py-2.5 rounded-full text-[14px] font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
                scrolled
                  ? 'bg-[#5046E5] hover:bg-[#4338CA] text-white shadow-[0_6px_20px_rgba(80,70,229,0.3)]'
                  : 'bg-white hover:bg-white/90 text-[#07112B] shadow-[0_8px_24px_rgba(0,0,0,0.18)]'
              }`}
            >
              Book a demo
            </Link>
          </div>

          {/* Mobile hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className={`lg:hidden w-11 h-11 rounded-full flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5] ${
              scrolled
                ? 'bg-white border border-[#E7E7EF] text-[#141414] hover:bg-[#F7F7FB]'
                : 'bg-white/15 border border-white/25 text-white backdrop-blur-md hover:bg-white/25'
            }`}
          >
            <Menu className="w-5 h-5" />
          </button>
        </nav>
      </header>

      {/* Fullscreen light mobile menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="fixed inset-0 z-[60] bg-[#FFFFFF] text-[#141414] flex flex-col justify-between p-6 overflow-y-auto lg:hidden"
          >
            <div>
              <div className="flex items-center justify-between h-12">
                <QuestoLogo size="md" variant="light" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-10 h-10 rounded-full flex items-center justify-center bg-[#F7F7FB] border border-[#E7E7EF] text-[#141414]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-10 flex flex-col gap-2">
                {[
                  { label: 'Product', id: 'features' },
                  { label: 'Features', id: 'features' },
                  { label: 'Solutions', id: 'how-it-works' },
                  { label: 'Resources', id: 'logo-showcase' },
                  { label: 'Pricing', id: 'pricing' },
                  { label: 'FAQ', id: 'faq' },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className="flex items-center justify-between py-3.5 border-b border-[#E7E7EF] text-left text-2xl font-manrope font-bold tracking-[-0.02em] text-[#141414] hover:text-[#5046E5] transition-colors"
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="w-5 h-5 text-[#8A8A99]" />
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-8 flex flex-col gap-3">
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="w-full py-3.5 text-center rounded-full text-sm font-medium text-[#5B5B6B] hover:text-[#141414] border border-[#E7E7EF] bg-[#F7F7FB]"
              >
                Log in
              </Link>
              <button
                type="button"
                onClick={() => navigateTo('cta')}
                className="w-full py-3.5 rounded-full text-sm font-semibold bg-white text-[#141414] border border-[#E7E7EF]"
              >
                Get in touch
              </button>
              <Link
                to="/login?mode=signup"
                onClick={() => setMobileOpen(false)}
                className="w-full py-3.5 text-center rounded-full text-sm font-semibold bg-[#5046E5] hover:bg-[#4338CA] text-white shadow-[0_8px_24px_rgba(80,70,229,0.32)]"
              >
                Book a demo
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
