import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Send, Search, PenLine, FileText, Sparkles,
  CheckCircle2, Download, Wand2, Layers, Shield
} from 'lucide-react';
import { UnblockedGridMark } from '../ui/Logo';

const PALETTE_ACTIONS = [
  { name: 'Write', sub: 'Draft release spec from sprint notes', kbd: '⌘W', icon: PenLine },
  { name: 'Summarize', sub: 'Digest weekly EOD & PR activity', kbd: '⌘S', icon: FileText },
  { name: 'Plan', sub: 'Decompose goals into team quests', kbd: '⌘P', badge: 'NEW', icon: Sparkles },
  { name: 'Brief', sub: 'Generate leadership triage memo', kbd: '⌘B', icon: Layers },
  { name: 'Approval', sub: 'Verify pull request & grant XP', kbd: '⌘↵', icon: CheckCircle2 },
  { name: 'Export', sub: 'Sync ledger & n8n execution logs', kbd: '⌘E', icon: Download },
];

export const FeaturesSection: React.FC = () => {
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState(2);

  useEffect(() => {
    const id = window.setInterval(() => {
      setHighlightedIdx((prev) => (prev + 1) % PALETTE_ACTIONS.length);
    }, 1700);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section
      id="features"
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onMouseLeave={() => setMousePos(null)}
      className="relative bg-[#F7F7FB] text-[#141414] py-[72px] lg:py-[120px] px-4 sm:px-6 lg:px-8 overflow-hidden"
    >
      {/* Subtle Light Architectural Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-65"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(20,20,20,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,20,20,0.03) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      {/* Soft Cursor Follow Lavender Tint */}
      {mousePos && (
        <div
          aria-hidden="true"
          className="hidden lg:block pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] rounded-full blur-[90px] transition-opacity duration-300"
          style={{
            left: mousePos.x,
            top: mousePos.y,
            background: 'radial-gradient(circle, rgba(80,70,229,0.08) 0%, transparent 70%)',
          }}
        />
      )}

      {/* Subtle "+" Grid Intersections */}
      <div aria-hidden="true" className="pointer-events-none absolute top-24 left-12 text-[#5046E5]/30 font-mono text-sm">+</div>
      <div aria-hidden="true" className="pointer-events-none absolute top-64 right-14 text-[#5046E5]/30 font-mono text-sm">+</div>
      <div aria-hidden="true" className="pointer-events-none absolute bottom-24 left-1/3 text-[#5046E5]/25 font-mono text-sm">+</div>

      <div className="relative z-10 max-w-[1200px] mx-auto space-y-14">
        {/* Header Row */}
        <motion.div
          initial={{ opacity: 0, y: 20, filter: 'blur(4px)' }}
          whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="flex flex-col md:flex-row md:items-end justify-between gap-6"
        >
          <div className="space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#5046E5]">
              WORKSPACE CAPABILITIES
            </p>
            <h2 className="font-manrope text-[32px] sm:text-[44px] lg:text-[48px] font-bold tracking-[-0.02em] leading-[1.08] text-[#141414]">
              <span className="italic font-semibold text-[#5046E5] pr-1.5">Move faster</span> without
              <br />
              losing control
            </h2>
          </div>
          <p className="font-inter text-base text-[#5B5B6B] max-w-sm leading-[1.6]">
            Every agent workflow stays verifiable, permissioned, and fast enough to keep your whole engineering and GTM team moving in lockstep.
          </p>
        </motion.div>

        {/* 2x2 Bento Feature Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card A: Team memory */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="group rounded-[24px] bg-white border border-[#E7E7EF] hover:border-[#5046E5]/45 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_12px_36px_rgba(20,20,20,0.04)] hover:shadow-[0_20px_56px_rgba(80,70,229,0.1)]"
          >
            <div className="relative h-64 rounded-2xl bg-[#F7F7FB] border border-[#E7E7EF] p-5 overflow-hidden flex items-center justify-center mb-6 group-hover:scale-[1.01] transition-transform duration-300">
              <div className="w-64 rounded-2xl bg-white border border-[#E7E7EF] p-4 space-y-3 shadow-[0_10px_28px_rgba(20,20,20,0.05)] group-hover:-translate-y-1 transition-transform duration-300">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-[#141414]">
                    <Shield className="w-3.5 h-3.5 text-[#5046E5]" />
                    Team Memory
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#EEF0FF] text-[#5046E5] font-mono text-[10px]">
                    SYNCED
                  </span>
                </div>
                {[
                  { label: 'Hierarchy Invite Control', on: true },
                  { label: 'Auto-Tag Blocker Context', on: true },
                  { label: 'Domain Workspace Scopes', on: true },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F7F7FB] border border-[#E7E7EF] text-[11px]"
                  >
                    <span className="text-[#141414] font-medium">{row.label}</span>
                    <span className="w-7 h-4 rounded-full bg-[#5046E5] flex items-center justify-end p-0.5">
                      <span className="w-3 h-3 rounded-full bg-white" />
                    </span>
                  </div>
                ))}
              </div>

              {/* Animated Collaborator Cursor */}
              <motion.div
                aria-hidden="true"
                animate={{ x: [0, 18, -8, 0], y: [0, -14, 6, 0] }}
                transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute right-8 bottom-7 flex items-center gap-1"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#FBBF24] ring-4 ring-[#FBBF24]/25" />
                <span className="px-2.5 py-0.5 rounded-full bg-[#5046E5] text-white text-[10px] font-medium shadow">
                  Elena V.
                </span>
              </motion.div>
            </div>

            <div>
              <h3 className="font-manrope text-xl font-bold text-[#141414]">Team memory</h3>
              <p className="font-inter text-sm text-[#5B5B6B] mt-1.5 leading-relaxed">
                Keep decisions, hierarchy boundaries, and team context attached to every project so nobody asks twice.
              </p>
            </div>
          </motion.div>

          {/* Card B: Preview & refine */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, delay: 0.08, ease: 'easeOut' }}
            className="group rounded-[24px] bg-white border border-[#E7E7EF] hover:border-[#5046E5]/45 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_12px_36px_rgba(20,20,20,0.04)] hover:shadow-[0_20px_56px_rgba(80,70,229,0.1)]"
          >
            <div className="relative h-64 rounded-2xl bg-[#F7F7FB] border border-[#E7E7EF] p-4 overflow-hidden flex flex-col justify-between mb-6 group-hover:scale-[1.01] transition-transform duration-300">
              <div className="self-center inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#E7E7EF] text-[11px] shadow-sm">
                <span className="px-2.5 py-0.5 rounded-full bg-[#5046E5] text-white font-semibold">Auto</span>
                <span className="px-2 py-0.5 text-[#5B5B6B] font-medium">Tools</span>
                <Wand2 className="w-3.5 h-3.5 text-[#5046E5] ml-1" />
              </div>

              <div className="rounded-xl bg-white border border-[#E7E7EF] p-3.5 space-y-1.5 shadow-sm group-hover:-translate-y-1 transition-transform duration-300">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#5046E5] font-semibold">QST-408 · RELEASE CHECK</span>
                  <span className="text-emerald-600 font-semibold">VERIFIED</span>
                </div>
                <p className="text-xs font-medium text-[#141414]">
                  OAuth callback &amp; webhook queue checks passed across Backend Core.
                </p>
              </div>

              <div className="flex items-center gap-2 rounded-full bg-white border border-[#E7E7EF] px-3.5 py-1.5 shadow-sm">
                <span className="text-xs text-[#5B5B6B] flex-1 truncate">
                  Tighten summary and notify Engineering team...
                </span>
                <span className="w-7 h-7 rounded-full bg-[#5046E5] text-white flex items-center justify-center shrink-0">
                  <Send className="w-3 h-3" />
                </span>
              </div>
            </div>

            <div>
              <h3 className="font-manrope text-xl font-bold text-[#141414]">Preview &amp; refine</h3>
              <p className="font-inter text-sm text-[#5B5B6B] mt-1.5 leading-relaxed">
                Inspect AI drafts, review pull-request verification details, and iterate in-place before sending updates.
              </p>
            </div>
          </motion.div>

          {/* Card C: Connected workflows */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, delay: 0.14, ease: 'easeOut' }}
            className="group rounded-[24px] bg-white border border-[#E7E7EF] hover:border-[#5046E5]/45 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_12px_36px_rgba(20,20,20,0.04)] hover:shadow-[0_20px_56px_rgba(80,70,229,0.1)]"
          >
            <div className="relative h-64 rounded-2xl bg-[#F7F7FB] border border-[#E7E7EF] p-4 overflow-hidden flex items-center justify-center mb-6 group-hover:scale-[1.01] transition-transform duration-300">
              <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none">
                <motion.line
                  x1="50%" y1="50%" x2="22%" y2="25%"
                  stroke="#5046E5" strokeWidth="1.5" strokeDasharray="4 4" strokeOpacity="0.4"
                />
                <motion.line
                  x1="50%" y1="50%" x2="78%" y2="27%"
                  stroke="#5046E5" strokeWidth="1.5" strokeDasharray="4 4" strokeOpacity="0.4"
                />
                <motion.line
                  x1="50%" y1="50%" x2="74%" y2="78%"
                  stroke="#5046E5" strokeWidth="1.5" strokeDasharray="4 4" strokeOpacity="0.4"
                />
              </svg>

              {/* Center node */}
              <div className="relative z-10 w-16 h-16 rounded-full bg-white border border-[#5046E5]/35 shadow-[0_10px_28px_rgba(80,70,229,0.18)] flex items-center justify-center group-hover:scale-105 transition-transform">
                <UnblockedGridMark size={28} variant="light" />
              </div>

              <div className="absolute left-5 top-5 px-3 py-1.5 rounded-xl bg-white border border-[#E7E7EF] shadow-sm text-[11px]">
                <span className="font-semibold text-[#141414] block">Task created</span>
                <span className="text-[#5046E5] font-medium text-[10px]">Sprint Q2</span>
              </div>
              <div className="absolute right-5 top-6 px-3 py-1.5 rounded-xl bg-white border border-[#E7E7EF] shadow-sm text-[11px]">
                <span className="font-semibold text-[#141414] block">Updated 5m ago</span>
                <span className="text-[#8A8A99] text-[10px]">Slack + Teams</span>
              </div>
              <div className="absolute right-6 bottom-5 px-3 py-1.5 rounded-xl bg-white border border-[#E7E7EF] shadow-sm text-[11px]">
                <span className="font-semibold text-emerald-600 block">Approved ✓</span>
                <span className="text-[#8A8A99] text-[10px]">Team Mail dispatched</span>
              </div>
            </div>

            <div>
              <h3 className="font-manrope text-xl font-bold text-[#141414]">Connected workflows</h3>
              <p className="font-inter text-sm text-[#5B5B6B] mt-1.5 leading-relaxed">
                Route standup triggers, Slack alerts, Microsoft Teams meetings, and email invites through one unified graph.
              </p>
            </div>
          </motion.div>

          {/* Card D: Quick actions */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, delay: 0.2, ease: 'easeOut' }}
            className="group rounded-[24px] bg-white border border-[#E7E7EF] hover:border-[#5046E5]/45 p-6 sm:p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_12px_36px_rgba(20,20,20,0.04)] hover:shadow-[0_20px_56px_rgba(80,70,229,0.1)]"
          >
            <div className="relative h-64 rounded-2xl bg-[#F7F7FB] border border-[#E7E7EF] p-3.5 overflow-hidden flex flex-col mb-6 group-hover:scale-[1.01] transition-transform duration-300">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#E7E7EF] text-xs text-[#5B5B6B] mb-2 shrink-0">
                <Search className="w-3.5 h-3.5 text-[#5046E5]" />
                <span>Search actions and tools</span>
              </div>

              <div className="space-y-1 overflow-hidden">
                {PALETTE_ACTIONS.map((act, idx) => {
                  const Icon = act.icon;
                  const active = idx === highlightedIdx;
                  return (
                    <div
                      key={act.name}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] transition-colors duration-200 ${
                        active ? 'bg-[#EEF0FF] border border-[#5046E5]/30' : 'border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${active ? 'bg-[#5046E5] text-white' : 'bg-white border border-[#E7E7EF] text-[#5046E5]'}`}>
                          <Icon className="w-3 h-3" />
                        </span>
                        <div className="truncate">
                          <span className="font-semibold text-[#141414]">{act.name}</span>
                          {act.badge && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-[#5046E5] text-[9px] font-bold text-white">
                              {act.badge}
                            </span>
                          )}
                          <span className="ml-2 text-[#8A8A99] text-[10px] hidden sm:inline">{act.sub}</span>
                        </div>
                      </div>
                      <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#E7E7EF] font-mono text-[10px] text-[#5B5B6B] shrink-0">
                        {act.kbd}
                      </kbd>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="font-manrope text-xl font-bold text-[#141414]">Quick actions</h3>
              <p className="font-inter text-sm text-[#5B5B6B] mt-1.5 leading-relaxed">
                Jump straight to Write, Summarize, Plan, Brief, Approval, or Export from anywhere with keyboard-first shortcuts.
              </p>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
