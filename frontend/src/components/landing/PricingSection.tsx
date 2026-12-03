import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

export const PricingSection: React.FC = () => {
  const [yearly, setYearly] = useState(true);
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const goStart = () => navigate(isAuthenticated ? '/app' : '/login');

  const plans = [
    {
      name: 'Free',
      monthly: '$0',
      yearly: '$0',
      desc: 'For small squads testing unblocked standups and async quests.',
      highlighted: false,
      cta: 'Start for free',
      features: [
        'Up to 5 workspace members',
        'Developer, Marketer & Other tracks',
        'Daily standup triage & streaks',
        'Instant video meeting rooms',
      ],
    },
    {
      name: 'Pro',
      monthly: '$24',
      yearly: '$19',
      desc: 'Everything scaling product & engineering teams need to ship faster.',
      highlighted: true,
      cta: 'Start Pro trial',
      features: [
        'Unlimited members & custom teams',
        'One-click Slack & GitHub OAuth sync',
        'Automated PR quality verification',
        'Team-by-team Hostinger / SMTP invites',
        'Unlimited questo agent workflows',
      ],
    },
    {
      name: 'Team / Enterprise',
      monthly: 'Custom',
      yearly: 'Custom',
      desc: 'Dedicated multi-tenant isolation, Teams Graph sync & SLA support.',
      highlighted: false,
      cta: 'Book a demo',
      features: [
        'Microsoft Teams online meeting sync',
        'Domain-wide workspace controls',
        'Custom n8n orchestration pipelines',
        'Dedicated onboarding & security review',
      ],
    },
  ];

  return (
    <section
      id="pricing"
      className="bg-[#F7F7FB] py-[72px] lg:py-[120px] px-4 sm:px-6 lg:px-8 border-t border-[#E7E7EF] text-[#141414]"
    >
      <div className="max-w-[1200px] mx-auto space-y-12">
        {/* Heading & Toggle */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6 }}
          className="text-center space-y-5"
        >
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
            PRICING
          </p>
          <h2 className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08]">
            Simple pricing that{' '}
            <span className="italic font-semibold text-[#5046E5]">scales cleanly</span>
          </h2>

          {/* Monthly / Yearly Toggle */}
          <div className="inline-flex items-center p-1.5 rounded-full bg-white border border-[#E7E7EF] shadow-xs">
            <button
              type="button"
              onClick={() => setYearly(false)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                !yearly ? 'bg-[#141414] text-white' : 'text-[#5B5B6B] hover:text-[#141414]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setYearly(true)}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                yearly ? 'bg-[#141414] text-white' : 'text-[#5B5B6B] hover:text-[#141414]'
              }`}
            >
              <span>Yearly</span>
              <span className="px-2 py-0.5 rounded-full bg-[#FBBF24] text-[#141414] text-[10px] font-bold">
                Save 20%
              </span>
            </button>
          </div>
        </motion.div>

        {/* 3 Plan Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {plans.map((plan, idx) => {
            const price = yearly ? plan.yearly : plan.monthly;
            const featured = plan.highlighted;
            return (
              <motion.div
                key={plan.name}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: idx * 0.08 }}
                className={`rounded-[24px] p-8 flex flex-col justify-between gap-8 transition-all duration-300 hover:-translate-y-1 ${
                  featured
                    ? 'bg-gradient-to-b from-[#EEF0FF]/70 via-white to-white text-[#141414] border-2 border-[#5046E5] shadow-[0_24px_64px_rgba(80,70,229,0.14)]'
                    : 'bg-white text-[#141414] border border-[#E7E7EF] shadow-[0_8px_24px_rgba(20,20,20,0.03)]'
                }`}
              >
                <div className="space-y-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-manrope text-lg font-bold">{plan.name}</h3>
                    {featured && (
                      <span className="px-3 py-1 rounded-full bg-[#5046E5] text-white text-[10px] font-semibold uppercase tracking-wider">
                        Most popular
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="font-manrope font-bold text-4xl sm:text-5xl tracking-[-0.03em] tabular-nums">
                      {price}
                      {price.startsWith('$') && (
                        <span className="text-sm font-inter font-medium ml-1 text-[#8A8A99]">
                          / seat / mo
                        </span>
                      )}
                    </div>
                    <p className="font-inter text-sm mt-2 leading-relaxed text-[#5B5B6B]">
                      {plan.desc}
                    </p>
                  </div>

                  <ul className="space-y-3 pt-2 border-t border-[#E7E7EF]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-sm">
                        <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 bg-[#EEF0FF] text-[#5046E5]">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                        <span className="text-[#5B5B6B]">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={goStart}
                  className={`w-full h-11 rounded-full text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                    featured
                      ? 'bg-[#5046E5] hover:bg-[#4338CA] text-white shadow-[0_8px_24px_rgba(80,70,229,0.35)]'
                      : 'bg-[#141414] hover:bg-[#27272A] text-white'
                  }`}
                >
                  {plan.cta}
                </button>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
