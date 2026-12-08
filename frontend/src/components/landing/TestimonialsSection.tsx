import React from 'react';
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';

interface TestimonialItem {
  quote: string;
  initials: string;
  name: string;
  role: string;
  company: string;
}

const TESTIMONIALS: TestimonialItem[] = [
  {
    quote: 'Placeholder quote: Cutting daily status meetings in half while catching API blockers before standup saved our engineering sprint twice this quarter.',
    initials: 'MK',
    name: 'Maya Krishnan',
    role: 'VP of Engineering',
    company: 'Northstar Labs (Placeholder)',
  },
  {
    quote: 'Placeholder quote: Our CTO creates invites in seconds and every developer and marketer lands in the exact workspace track they need.',
    initials: 'DL',
    name: 'Daniel Lindholm',
    role: 'Co-Founder & CTO',
    company: 'Vektor Grid (Placeholder)',
  },
  {
    quote: 'Placeholder quote: Seeing PR verification alongside daily standups eliminated guesswork across distributed frontend and backend squads.',
    initials: 'SR',
    name: 'Sofia Reyes',
    role: 'Head of Product Ops',
    company: 'Cinder Cloud (Placeholder)',
  },
  {
    quote: 'Placeholder quote: Scheduling a domain-wide Teams sync and dispatching calendar mail in one flow took our coordination overhead to near zero.',
    initials: 'JT',
    name: 'Jordan Takahashi',
    role: 'Staff Systems Lead',
    company: 'Kestrel AI (Placeholder)',
  },
  {
    quote: 'Placeholder quote: The unblocked queue gives managers clarity without micromanaging anyone on Slack or Discord.',
    initials: 'AN',
    name: 'Amara Nwosu',
    role: 'Chief Business Officer',
    company: 'Halcyon Systems (Placeholder)',
  },
  {
    quote: 'Placeholder quote: Finally an AI workspace built around shipping actual code and deliverables rather than noisy chat threads.',
    initials: 'CP',
    name: 'Chris Patel',
    role: 'Engineering Manager',
    company: 'Cobalt Forge (Placeholder)',
  },
];

const TestimonialCard: React.FC<{ item: TestimonialItem }> = ({ item }) => (
  <article className="w-[min(85vw,330px)] sm:w-[360px] shrink-0 bg-white rounded-[24px] border border-[#E7E7EF] p-6 flex flex-col justify-between gap-5 shadow-[0_8px_24px_rgba(20,20,20,0.03)] hover:border-[#5046E5]/35 transition-colors">
    <div className="space-y-3">
      <div className="flex items-center gap-1 text-[#5046E5]" aria-label="5 out of 5 stars">
        {[1, 2, 3, 4, 5].map((s) => (
          <Star key={s} className="w-3.5 h-3.5 fill-[#5046E5] text-[#5046E5]" />
        ))}
      </div>
      <p className="font-inter text-sm text-[#141414] leading-[1.6]">
        “{item.quote}”
      </p>
    </div>

    <div className="flex items-center gap-3 pt-2 border-t border-[#E7E7EF]">
      <span className="w-9 h-9 rounded-full bg-[#EEF0FF] border border-[#5046E5]/20 text-[#5046E5] font-manrope font-bold text-xs flex items-center justify-center shrink-0">
        {item.initials}
      </span>
      <div className="min-w-0">
        <p className="font-manrope font-bold text-xs text-[#141414] truncate">{item.name}</p>
        <p className="font-inter text-[11px] text-[#8A8A99] truncate">
          {item.role} · {item.company}
        </p>
      </div>
    </div>
  </article>
);

export const TestimonialsSection: React.FC = () => {
  const rowA = [...TESTIMONIALS, ...TESTIMONIALS];
  const rowB = [...TESTIMONIALS.slice().reverse(), ...TESTIMONIALS.slice().reverse()];

  return (
    <section
      id="testimonials"
      className="bg-[#F7F7FB] py-[72px] lg:py-[120px] border-t border-[#E7E7EF] overflow-hidden text-[#141414]"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-3 mb-12">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EEF0FF] border border-[#5046E5]/20 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5046E5]">
          Sample Placeholder Testimonials
        </div>
        <motion.h2
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6 }}
          className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08]"
        >
          Loved by{' '}
          <span className="italic font-semibold text-[#5046E5]">fast-moving teams</span>
        </motion.h2>
        <p className="font-inter text-sm text-[#5B5B6B] max-w-md mx-auto">
          Illustrative placeholder feedback shown until customer case studies are published.
        </p>
      </div>

      <div className="relative space-y-6 marquee-container">
        {/* Fade Edges */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-32 bg-gradient-to-r from-[#F7F7FB] to-transparent z-10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-32 bg-gradient-to-l from-[#F7F7FB] to-transparent z-10"
        />

        <div className="flex w-max gap-6 animate-marquee">
          {rowA.map((item, idx) => (
            <TestimonialCard key={`a-${idx}`} item={item} />
          ))}
        </div>

        <div className="hidden sm:flex w-max gap-6 animate-marquee-reverse">
          {rowB.map((item, idx) => (
            <TestimonialCard key={`b-${idx}`} item={item} />
          ))}
        </div>
      </div>
    </section>
  );
};
