import React, { useRef } from 'react';
import { motion, useInView } from 'framer-motion';
import { MessageSquarePlus, Cpu, Rocket } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Describe it',
    desc: 'Tell questo what your team needs — a sprint plan, a blocker resolution, or an async standup check-in.',
    icon: MessageSquarePlus,
  },
  {
    num: '02',
    title: 'questo plans & runs it',
    desc: 'The agent breaks work into track-scoped quests, checks connected tools, and surfaces what needs attention.',
    icon: Cpu,
  },
  {
    num: '03',
    title: 'Review & ship',
    desc: 'Approve pull requests, schedule team calls, and dispatch updates in one click with a clean audit trail.',
    icon: Rocket,
  },
];

export const HowItWorks: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.3 });

  return (
    <section
      id="how-it-works"
      ref={ref}
      className="bg-[#F7F7FB] py-[72px] lg:py-[120px] px-4 sm:px-6 lg:px-8 text-[#141414]"
    >
      <div className="max-w-[1200px] mx-auto space-y-14">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="text-center max-w-2xl mx-auto space-y-3"
        >
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
            HOW IT WORKS
          </p>
          <h2 className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08]">
            From idea to done in{' '}
            <span className="italic font-semibold text-[#5046E5]">three steps</span>
          </h2>
        </motion.div>

        <div className="relative">
          {/* Desktop Animated Dashed Connector Line */}
          <svg
            aria-hidden="true"
            className="hidden lg:block absolute top-14 left-[16%] right-[16%] w-[68%] h-8 pointer-events-none"
            viewBox="0 0 800 32"
            fill="none"
            preserveAspectRatio="none"
          >
            <motion.path
              d="M 0 16 L 800 16"
              stroke="#5046E5"
              strokeOpacity="0.45"
              strokeWidth="2"
              strokeDasharray="6 6"
              initial={{ pathLength: 0 }}
              animate={inView ? { pathLength: 1 } : { pathLength: 0 }}
              transition={{ duration: 1.1, ease: 'easeOut' }}
            />
          </svg>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 relative z-10">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <motion.div
                  key={step.num}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.5, delay: idx * 0.12, ease: 'easeOut' }}
                  className="bg-white rounded-[24px] border border-[#E7E7EF] hover:border-[#5046E5]/40 p-7 flex flex-col justify-between gap-6 transition-all duration-300 hover:-translate-y-1 shadow-[0_10px_30px_rgba(20,20,20,0.04)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-11 h-11 rounded-2xl bg-[#EEF0FF] border border-[#5046E5]/20 text-[#5046E5] flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="font-mono text-xs font-bold text-[#8A8A99]">
                      STEP {step.num}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-manrope text-xl font-bold text-[#141414]">
                      {step.title}
                    </h3>
                    <p className="font-inter text-sm text-[#5B5B6B] mt-2 leading-relaxed">
                      {step.desc}
                    </p>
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
