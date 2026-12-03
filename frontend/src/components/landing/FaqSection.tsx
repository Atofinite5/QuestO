import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, ArrowUpRight } from 'lucide-react';

const FAQS = [
  {
    q: 'How does questo organize multi-tenant company workspaces?',
    a: 'Executives (CEO, CTO, CMO, CBO, or HR) create an isolated workspace with their domain and share an invite code or direct join link. Functional members join cleanly into Developer, Marketer, or Other tracks with strict role isolation.',
  },
  {
    q: 'Can our entities connect Slack or GitHub without API tokens?',
    a: 'Yes. Members click Sign in with Slack or Continue with GitHub directly from Settings to authorize their workspace, automatically syncing channels, repositories, and pull-request checks.',
  },
  {
    q: 'Does questo send team meeting invites from our email domain?',
    a: 'Yes. questo dispatches team-by-team meeting invitations and .ics calendar invites via verified Hostinger Mail or SMTP alongside instant video rooms or Microsoft Teams meetings.',
  },
  {
    q: 'How does the questo agent verify sprint tasks?',
    a: 'The verification engine inspects linked GitHub pull requests, CI checks, review state, and diff size against the assigned quest before awarding XP or marking deliverables complete.',
  },
  {
    q: 'Can individual contributors switch between tracks?',
    a: 'Functional contributors can switch between Developer, Marketer, and Other views whenever needed while upward leadership controls remain locked to executive roles.',
  },
  {
    q: 'Can we start free before upgrading?',
    a: 'Yes. Your team can start on the Free plan with zero credit card required and upgrade to Pro or Enterprise whenever you expand across departments.',
  },
];

export const FaqSection: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      className="bg-[#F7F7FB] py-[72px] lg:py-[120px] px-4 sm:px-6 lg:px-8 border-t border-[#E7E7EF] text-[#141414]"
    >
      <div className="max-w-[1200px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12">
        {/* Left Header */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6 }}
          className="lg:col-span-5 space-y-4"
        >
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
            FAQ
          </p>
          <h2 className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08]">
            Questions?{' '}
            <span className="italic font-semibold text-[#5046E5]">We’ve got answers.</span>
          </h2>
          <p className="font-inter text-base text-[#5B5B6B] max-w-sm leading-[1.6]">
            Everything you need to know about launching your workspace and connecting your stack.
          </p>
          <a
            href="mailto:team@questo.sbs"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5046E5] hover:text-[#4338CA] transition-colors pt-1"
          >
            <span>Contact support</span>
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </motion.div>

        {/* Right Accordions */}
        <div className="lg:col-span-7 space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={item.q}
                className="rounded-[24px] bg-white border border-[#E7E7EF] overflow-hidden transition-colors hover:border-[#5046E5]/35"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full px-6 py-5 flex items-center justify-between gap-4 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5046E5]"
                >
                  <span className="font-manrope font-bold text-base text-[#141414]">
                    {item.q}
                  </span>
                  <motion.span
                    animate={{ rotate: isOpen ? 45 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="w-8 h-8 rounded-full bg-[#EEF0FF] text-[#5046E5] flex items-center justify-center shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: 'easeOut' }}
                      className="overflow-hidden"
                    >
                      <div className="px-6 pb-5 font-inter text-sm text-[#5B5B6B] leading-[1.6]">
                        {item.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
