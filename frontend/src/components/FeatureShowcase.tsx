import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Zap, Clock, ShieldCheck, TrendingUp, CornerDownRight,
  Sparkles, Search, Command, GitPullRequest,
  FileText, Send, CheckCircle2, Layers, Users, ArrowRight,
  Wand2, Download, Terminal
} from 'lucide-react';
import { UnblockedGridMark } from './ui/Logo';
import { useAuth } from '../contexts/AuthContext';

const PARTNERS = [
  { name: 'GitHub', icon: <GitPullRequest className="w-4 h-4" /> },
  { name: 'Slack', icon: <Layers className="w-4 h-4" /> },
  { name: 'Microsoft Teams', icon: <Users className="w-4 h-4" /> },
  { name: 'Google Workspace', icon: <Sparkles className="w-4 h-4" /> },
  { name: 'n8n Cloud', icon: <Zap className="w-4 h-4" /> },
  { name: 'Hostinger Mail', icon: <Terminal className="w-4 h-4" /> },
];

const STATS = [
  { value: '10x', label: 'Faster blocker triage', icon: <Zap className="w-3.5 h-3.5" /> },
  { value: '65%', label: 'Less time on standups', icon: <Clock className="w-3.5 h-3.5" /> },
  { value: '100%', label: 'Questo PR compliance', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  { value: '2.5x', label: 'Higher team velocity', icon: <TrendingUp className="w-3.5 h-3.5" /> },
];

const QUICK_ACTIONS = [
  { title: 'Standup', sub: 'Summarize daily EOD updates', kbd: '⌘S', icon: <FileText className="w-3.5 h-3.5" /> },
  { title: 'Quest', sub: 'Provision milestone sprint task', kbd: '⌘Q', icon: <Layers className="w-3.5 h-3.5" /> },
  { title: 'Triage', sub: 'Resolve P0 blocker with Sentinel', kbd: '⌘T', badge: 'NEW', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { title: 'Brief', sub: 'Generate CTO sprint report', kbd: '⌘B', icon: <Command className="w-3.5 h-3.5" /> },
  { title: 'Approval', sub: 'Verify GitHub PR & award XP', kbd: '⌘↵', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  { title: 'Export', sub: 'Sync Google Sheets & n8n logs', kbd: '⌘E', icon: <Download className="w-3.5 h-3.5" /> },
];

export const FeatureShowcase: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const goStart = () => navigate(isAuthenticated ? '/app' : '/login');

  return (
    <>
      {/* ── 3. PARTNER LOGO STRIP (icy white background) ── */}
      <section className="bg-[#F2F6FF] py-10 px-4 sm:px-6 lg:px-8 border-b border-[#DCE6FA]">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6 items-center justify-items-center">
            {PARTNERS.map((p) => (
              <div
                key={p.name}
                className="inline-flex items-center gap-2 text-[#475569]/60 hover:text-[#1E3A8A] transition-colors select-none text-xs font-semibold tracking-tight"
              >
                {p.icon}
                <span>{p.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 4. STATS SECTION (light background) ── */}
      <section id="stats" className="bg-[#F2F6FF] py-20 sm:py-24 px-4 sm:px-6 lg:px-8 text-[#050B1F]">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Copy */}
          <div className="lg:col-span-5 space-y-6">
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08] text-[#050B1F]">
              The AI workspace
              <br />
              <span className="italic font-semibold text-[#1F6BFF]">built for velocity</span>
              <br />
              for modern teams
            </h2>
            <p className="text-sm text-[#475569] max-w-sm leading-relaxed">
              Replace scattered status checks with unified workspace governance, invite links, Slack &amp; Teams syncing, and automated PR auditing.
            </p>
            <button
              type="button"
              onClick={goStart}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-full border border-[#CBD5E1] bg-white hover:border-[#1F6BFF] hover:text-[#1F6BFF] text-xs font-semibold text-[#050B1F] transition-all cursor-pointer shadow-xs"
            >
              <CornerDownRight className="w-3.5 h-3.5 text-[#1F6BFF]" />
              <span>Discover our platform</span>
            </button>
          </div>

          {/* Right 2x2 Stats Grid with Center Sparkle */}
          <div className="lg:col-span-7 relative">
            <div
              aria-hidden="true"
              className="hidden sm:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#F2F6FF] border border-[#93C5FD] items-center justify-center text-[#1F6BFF] shadow-[0_0_24px_rgba(31,107,255,0.45)]"
            >
              <span className="text-sm font-bold leading-none">+</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 border border-[#CBD5E1]/70 rounded-2xl bg-white/70 backdrop-blur-sm overflow-hidden">
              {STATS.map((stat, idx) => (
                <div
                  key={stat.label}
                  className={`p-7 sm:p-8 flex flex-col justify-between gap-4 border-[#CBD5E1]/70 ${
                    idx % 2 === 0 ? 'sm:border-r' : ''
                  } ${idx < 2 ? 'border-b' : idx === 2 ? 'border-b sm:border-b-0' : ''}`}
                >
                  <span className="w-8 h-8 rounded-full bg-[#EEF4FF] text-[#1F6BFF] flex items-center justify-center border border-[#BFDBFE]">
                    {stat.icon}
                  </span>
                  <div>
                    <div className="text-4xl sm:text-[42px] font-bold font-mono tabular-nums tracking-[-0.03em] text-[#050B1F]">
                      {stat.value}
                    </div>
                    <p className="text-xs font-medium text-[#64748B] mt-1">{stat.label}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── 5. FEATURES SECTION (deep navy background + blueprint grid) ── */}
      <section
        id="features"
        className="relative bg-[#050B1F] bg-blueprint-grid text-white py-24 px-4 sm:px-6 lg:px-8 overflow-hidden"
      >
        <div aria-hidden="true" className="pointer-events-none absolute top-16 left-12 text-[#3B82F6]/45 text-lg font-mono">+</div>
        <div aria-hidden="true" className="pointer-events-none absolute top-40 right-16 text-[#3B82F6]/45 text-lg font-mono">+</div>
        <div aria-hidden="true" className="pointer-events-none absolute bottom-24 left-1/3 text-[#3B82F6]/40 text-lg font-mono">+</div>

        <div className="relative z-10 max-w-6xl mx-auto space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08]">
              <span className="italic font-semibold text-[#60A5FA]">Move fast</span> without
              <br />
              the engineering noise
            </h2>
            <p className="text-sm text-white/65 max-w-sm leading-relaxed">
              Every sprint, standup, pull request, and cross-functional team in one calm system built to isolate blockers early.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Card A: Workspace Governance */}
            <div className="group rounded-2xl bg-[#0B1430]/90 border border-white/10 hover:border-[#3B82F6]/40 p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.4)]">
              <div className="relative h-60 rounded-xl bg-[#070E26] border border-white/10 p-5 overflow-hidden flex items-center justify-center mb-6">
                <div className="w-60 rounded-xl bg-[#101C42] border border-white/15 p-3.5 space-y-3 shadow-[0_12px_36px_rgba(31,107,255,0.2)]">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-white/90">
                    <span>Hierarchy Control</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#1F6BFF]/25 text-[#93C5FD] font-mono text-[10px]">
                      RBAC
                    </span>
                  </div>
                  <div className="space-y-2 text-[11px]">
                    <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-white/80">CTO / Founder Invites</span>
                      <span className="w-7 h-4 rounded-full bg-[#1F6BFF] flex items-center justify-end p-0.5">
                        <span className="w-3 h-3 rounded-full bg-white" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-white/80">Developer Track Sync</span>
                      <span className="w-7 h-4 rounded-full bg-[#1F6BFF] flex items-center justify-end p-0.5">
                        <span className="w-3 h-3 rounded-full bg-white" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-white/60">Auto-Route PR Checks</span>
                      <span className="w-7 h-4 rounded-full bg-white/15 flex items-center justify-start p-0.5">
                        <span className="w-3 h-3 rounded-full bg-white/70" />
                      </span>
                    </div>
                  </div>
                </div>
                <div className="hidden sm:flex items-center gap-1 absolute right-8 bottom-7 animate-cursor-a">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#60A5FA] ring-4 ring-[#60A5FA]/20" />
                  <span className="px-2 py-0.5 rounded-full bg-[#1F6BFF] text-[10px] font-medium text-white">
                    Maya R.
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold tracking-tight text-white">
                  Role &amp; Workspace Governance
                </h3>
                <p className="text-xs text-white/65 mt-1.5 leading-relaxed">
                  Give leadership full workspace invite control while Developers, Marketers, and domain teams ship independently inside strict boundaries.
                </p>
              </div>
            </div>

            {/* Card B: Preview & refine */}
            <div className="group rounded-2xl bg-[#0B1430]/90 border border-white/10 hover:border-[#3B82F6]/40 p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.4)]">
              <div className="relative h-60 rounded-xl bg-[#070E26] border border-white/10 p-4 overflow-hidden flex flex-col justify-between mb-6">
                <div className="self-center inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#101C42] border border-white/15 text-[11px] text-white/80">
                  <span className="px-2 py-0.5 rounded-full bg-[#1F6BFF] text-white font-semibold">Auto</span>
                  <span className="px-2 py-0.5 rounded-full hover:bg-white/10">Tools</span>
                  <Wand2 className="w-3.5 h-3.5 text-[#60A5FA] ml-1" />
                </div>

                <div className="rounded-xl bg-[#0E1838] border border-white/10 p-3 text-left space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#93C5FD]">
                    <span>QST-408 · PR #142</span>
                    <span className="text-emerald-400">CI PASSED</span>
                  </div>
                  <p className="text-xs font-medium text-white/90">
                    Redis connection pool fix verified across Backend Core.
                  </p>
                </div>

                <div className="flex items-center gap-2 rounded-full bg-[#101C42] border border-white/15 px-3 py-1.5">
                  <span className="text-[11px] text-white/75 flex-1 truncate">
                    Approve &amp; dispatch summary to #eng-alerts...
                  </span>
                  <span className="w-6 h-6 rounded-full bg-[#1F6BFF] text-white flex items-center justify-center shrink-0">
                    <Send className="w-3 h-3" />
                  </span>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold tracking-tight text-white">
                  Preview &amp; refine
                </h3>
                <p className="text-xs text-white/65 mt-1.5 leading-relaxed">
                  Review standup health, verify pull requests line-by-line, and dispatch clear leadership directives in one calm view.
                </p>
              </div>
            </div>

            {/* Card C: Orchestrated workflows */}
            <div className="group rounded-2xl bg-[#0B1430]/90 border border-white/10 hover:border-[#3B82F6]/40 p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.4)]">
              <div className="relative h-60 rounded-xl bg-[#070E26] border border-white/10 p-4 overflow-hidden flex items-center justify-center mb-6">
                <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none">
                  <line x1="50%" y1="50%" x2="22%" y2="26%" stroke="rgba(59,130,246,0.45)" strokeWidth="1.5" strokeDasharray="3 3" />
                  <line x1="50%" y1="50%" x2="78%" y2="28%" stroke="rgba(59,130,246,0.45)" strokeWidth="1.5" strokeDasharray="3 3" />
                  <line x1="50%" y1="50%" x2="76%" y2="76%" stroke="rgba(59,130,246,0.45)" strokeWidth="1.5" strokeDasharray="3 3" />
                </svg>

                <div className="relative z-10 w-14 h-14 rounded-2xl bg-[#101C42] border border-[#3B82F6]/60 shadow-[0_0_32px_rgba(31,107,255,0.5)] flex items-center justify-center">
                  <UnblockedGridMark size={28} variant="dark" />
                </div>

                <div className="absolute left-5 top-5 px-2.5 py-1.5 rounded-xl bg-[#101C42] border border-white/15 text-[10px]">
                  <p className="font-semibold text-white">Slack OAuth Sync</p>
                  <p className="text-[#93C5FD]">Channels active</p>
                </div>
                <div className="absolute right-5 top-6 px-2.5 py-1.5 rounded-xl bg-[#101C42] border border-white/15 text-[10px]">
                  <p className="font-semibold text-white">Teams Meeting</p>
                  <p className="text-white/55">Updated 2m ago</p>
                </div>
                <div className="absolute right-6 bottom-5 px-2.5 py-1.5 rounded-xl bg-[#101C42] border border-white/15 text-[10px]">
                  <p className="font-semibold text-white">n8n Blocker Hook</p>
                  <p className="text-emerald-400">200 OK · Live</p>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold tracking-tight text-white">
                  Orchestrated workflows
                </h3>
                <p className="text-xs text-white/65 mt-1.5 leading-relaxed">
                  Connect Slack, Microsoft Teams, GitHub webhooks, n8n automations, and team mail without managing brittle scripts.
                </p>
              </div>
            </div>

            {/* Card D: Quick actions */}
            <div className="group rounded-2xl bg-[#0B1430]/90 border border-white/10 hover:border-[#3B82F6]/40 p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.4)]">
              <div className="relative h-60 rounded-xl bg-[#070E26] border border-white/10 p-3.5 overflow-hidden flex flex-col mb-6">
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#101C42] border border-white/10 text-[11px] text-white/60 mb-2.5 shrink-0">
                  <Search className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>Search actions and tools</span>
                </div>

                <div className="space-y-1 overflow-hidden">
                  {QUICK_ACTIONS.slice(0, 4).map((act, idx) => (
                    <div
                      key={act.title}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] ${
                        idx === 2 ? 'bg-[#1F6BFF]/20 border border-[#3B82F6]/35' : 'bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-white/10 text-[#93C5FD] flex items-center justify-center shrink-0">
                          {act.icon}
                        </span>
                        <div className="truncate">
                          <span className="font-semibold text-white">{act.title}</span>
                          {act.badge && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded bg-[#1F6BFF] text-[9px] font-bold text-white">
                              {act.badge}
                            </span>
                          )}
                          <span className="ml-2 text-white/50 text-[10px] hidden sm:inline">{act.sub}</span>
                        </div>
                      </div>
                      <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-white/70 shrink-0">
                        {act.kbd}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold tracking-tight text-white">
                  Quick actions
                </h3>
                <p className="text-xs text-white/65 mt-1.5 leading-relaxed">
                  Trigger standups, provision milestone quests, start Microsoft Teams rooms, or triage escalations cleanly with <code className="font-mono text-[#93C5FD]">⌘K</code>.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── PRICING STRIP (#pricing) ── */}
      <section id="pricing" className="bg-[#050B1F] border-t border-white/10 py-16 px-4 sm:px-6 lg:px-8 text-white">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              tier: 'Starter',
              price: '$0',
              desc: 'Up to 10 members, Developer/Marketer tracks & instant video standups.',
              featured: false,
            },
            {
              tier: 'Team Growth',
              price: '$19',
              desc: 'Unlimited workspace teams, Slack OAuth sync, PR verification & domain invites.',
              featured: true,
            },
            {
              tier: 'Enterprise',
              price: 'Custom',
              desc: 'Dedicated Supabase isolation, Microsoft Teams Graph sync & n8n SLAs.',
              featured: false,
            },
          ].map((plan) => (
            <div
              key={plan.tier}
              className={`p-6 rounded-2xl border flex flex-col justify-between space-y-5 ${
                plan.featured
                  ? 'bg-[#0B1430] border-[#3B82F6]/50 shadow-[0_0_40px_rgba(31,107,255,0.18)]'
                  : 'bg-[#08102B]/70 border-white/10'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#93C5FD]">{plan.tier}</span>
                  {plan.featured && (
                    <span className="px-2 py-0.5 rounded-full bg-[#1F6BFF] text-white text-[10px] font-bold">
                      POPULAR
                    </span>
                  )}
                </div>
                <div className="mt-3 text-3xl font-bold font-mono tabular-nums">
                  {plan.price}
                  {plan.price.startsWith('$') && <span className="text-xs font-sans font-normal text-white/50"> / seat</span>}
                </div>
                <p className="text-xs text-white/65 mt-2 leading-relaxed">{plan.desc}</p>
              </div>
              <button
                type="button"
                onClick={goStart}
                className={`w-full h-9 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  plan.featured
                    ? 'bg-[#1F6BFF] hover:bg-[#1557E5] text-white'
                    : 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                }`}
              >
                {plan.tier === 'Enterprise' ? 'Book a demo' : 'Start free'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};

export const FooterCta: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const goStart = () => navigate(isAuthenticated ? '/app' : '/login');

  return (
    <section
      id="footer-cta"
      className="relative overflow-hidden bg-[#050B1F] text-white py-24 px-4 sm:px-6 lg:px-8 border-t border-white/10"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[720px] h-[340px] rounded-full blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, rgba(31,107,255,0.42) 0%, rgba(59,130,246,0.18) 50%, transparent 75%)',
        }}
      />
      <div className="relative z-10 max-w-3xl mx-auto text-center space-y-6">
        <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08]">
          Unblock every release,
          <br />
          <span className="italic font-semibold text-[#60A5FA]">starting today</span>
        </h2>
        <p className="text-sm text-white/70 max-w-md mx-auto">
          Create your multi-tenant workspace in seconds, invite your domain teams, and connect Slack, GitHub, and Teams in one click.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={goStart}
            className="h-10 px-6 rounded-full bg-white hover:bg-[#F2F6FF] text-[#050B1F] text-xs font-semibold shadow-[0_6px_24px_rgba(255,255,255,0.22)] transition-all cursor-pointer"
          >
            Book a demo
          </button>
          <button
            type="button"
            onClick={goStart}
            className="h-10 px-6 rounded-full bg-[#1F6BFF] hover:bg-[#1557E5] text-white text-xs font-semibold shadow-[0_6px_24px_rgba(31,107,255,0.4)] inline-flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <span>Start free</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
