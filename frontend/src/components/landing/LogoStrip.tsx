import React from 'react';
import {
  GitBranch, MessageSquare, Calendar, Mail,
  Workflow, FileText, Layers, Cloud
} from 'lucide-react';

const INTEGRATIONS = [
  { name: 'Repos', icon: GitBranch },
  { name: 'Channels', icon: MessageSquare },
  { name: 'Calendar', icon: Calendar },
  { name: 'Workspace Mail', icon: Mail },
  { name: 'Automations', icon: Workflow },
  { name: 'Docs & Notes', icon: FileText },
  { name: 'Sprints', icon: Layers },
  { name: 'Cloud Storage', icon: Cloud },
];

export const LogoStrip: React.FC = () => {
  const loop = [...INTEGRATIONS, ...INTEGRATIONS];

  return (
    <section
      aria-label="Integrations"
      className="bg-[#F7F7FB] py-14 sm:py-16 border-b border-[#E7E7EF] overflow-hidden"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 text-center mb-8">
        <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8A8A99]">
          WORKS WITH THE TOOLS YOU ALREADY USE
        </p>
      </div>

      <div className="relative marquee-container">
        {/* Left & Right Soft Fade Masks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-24 sm:w-40 bg-gradient-to-r from-[#F7F7FB] to-transparent z-10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-24 sm:w-40 bg-gradient-to-l from-[#F7F7FB] to-transparent z-10"
        />

        <div className="flex w-max animate-marquee items-center gap-8 sm:gap-14 px-4">
          {loop.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={`${item.name}-${idx}`}
                className="group inline-flex items-center gap-2.5 text-[#8A8A99]/60 hover:text-[#141414] transition-colors duration-200 select-none shrink-0"
              >
                <span className="w-9 h-9 rounded-xl border border-[#E7E7EF] bg-white group-hover:border-[#5046E5]/40 group-hover:text-[#5046E5] flex items-center justify-center transition-colors">
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
                </span>
                <span className="font-manrope font-semibold text-sm tracking-tight">
                  {item.name}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
