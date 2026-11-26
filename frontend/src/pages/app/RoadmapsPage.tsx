/**
 * Questo Enterprise 2.0 — Strategic Roadmaps & Milestone Engine
 * Design: Linear Initiatives × Jira Product Discovery × Aha! Roadmap
 * Active engineering roadmap, interactive milestone deliverables, live completion telemetry,
 * and autonomous vision decomposition into automated task provisioning.
 */
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import confetti from 'canvas-confetti';
import {
  Sparkles, Map, Check, RotateCcw, X, Layers,
  ArrowRight, Award, Calendar, CheckCircle2, Circle,
  Clock, TrendingUp, ChevronRight, User, Plus, Filter,
  FileText, ExternalLink, Flag, Target, Zap, ShieldCheck
} from 'lucide-react';
import { ApiService, RoadmapMilestone } from '../../services/api';
import { TaskItem } from '../../types';
import { RoadmapsSkeleton, AppleSpinner } from '../../components/ui/Loading';

interface ActiveInitiative {
  id: string;
  title: string;
  objective: string;
  status: 'In Progress' | 'Completed' | 'Planning';
  totalXp: number;
  lead: string;
  targetQuarter: string;
  milestones: RoadmapMilestone[];
}

const DEFAULT_INITIATIVES: ActiveInitiative[] = [
  {
    id: 'init-eval-framework',
    title: 'Multi-Agent Evaluation Framework & Sentinel Engine',
    objective: 'Build end-to-end evaluation harness, real-time CTO risk triage sentinel, and production deployment on Cloud Run.',
    status: 'In Progress',
    totalXp: 950,
    lead: 'Rohan Sharma',
    targetQuarter: 'Q3 Sprint 4',
    milestones: [
      {
        week: 1,
        title: 'Local Test Harness & Schema Sanitization',
        deliverables: [
          'Wire local benchmark test harness with mock inputs',
          'Implement structured JSON schema validation & parsing',
          'Benchmark prompt execution token latency across 100 test cases'
        ],
        xpBounty: 200,
        tasks: [
          { id: 'T-101', title: 'Author schema validation unit tests', description: 'Validate strict type contracts', xp: 60 },
          { id: 'T-102', title: 'Local mock server harness', description: 'Simulate inbound webhooks offline', xp: 70 },
          { id: 'T-103', title: 'Sanitize prompt injection edge-cases', description: 'CWE-1236 compliance tests', xp: 70 },
        ]
      },
      {
        week: 2,
        title: 'High-Concurrency Caching & Idempotency Router',
        deliverables: [
          'Author Redis/Memory cache with 5-minute TTL',
          'Implement idempotency keys for all incoming webhooks',
          'Mitigate API gateway quota exhaustion through local caching'
        ],
        xpBounty: 250,
        tasks: [
          { id: 'T-201', title: 'Sentinel Agent connector schema', description: 'Wire temperature 0.2 JSON schema endpoint', xp: 60 },
          { id: 'T-202', title: 'Inbound POST router & idempotency cache', description: 'Prevent duplicate webhook execution', xp: 90 },
          { id: 'T-203', title: 'Real-time telemetry event logging', description: 'Log latency to operations sheet', xp: 100 },
        ]
      },
      {
        week: 3,
        title: 'Real-Time CTO Alert Sentinel & Automation Workflows',
        deliverables: [
          'Connect n8n incident dispatcher for P0 blocker escalation',
          'Auto-generate Google Meet 1-on-1 triage calendar invites',
          'Synthesize daily sentiment radar with streak protection'
        ],
        xpBounty: 250,
        tasks: [
          { id: 'T-301', title: 'n8n Incident webhook dispatcher', description: 'Send high-urgency notifications directly to CTO', xp: 90 },
          { id: 'T-302', title: 'Automated Google Meet scheduler', description: 'Generate calendar invites on blocker triage', xp: 80 },
          { id: 'T-303', title: 'Sentiment radar analytics visualizer', description: '7-day rolling velocity charts', xp: 80 },
        ]
      },
      {
        week: 4,
        title: 'Production Multi-Tenant Deployment & RLS Verification',
        deliverables: [
          'Deploy containerized backend to GCP Cloud Run',
          'Verify Supabase Row-Level Security across company tenant boundaries',
          'Final milestone demo with executive leadership'
        ],
        xpBounty: 250,
        tasks: [
          { id: 'T-401', title: 'Cloud Run production container build', description: 'Multi-stage Dockerfile with non-root user', xp: 90 },
          { id: 'T-402', title: 'PostgreSQL RLS tenant isolation test suite', description: 'Verify cross-tenant data leakage prevention', xp: 90 },
          { id: 'T-403', title: 'Executive demonstration & handoff', description: 'Present telemetry KPIs to CTO & CEO', xp: 70 },
        ]
      }
    ]
  },
  {
    id: 'init-tenant-rls',
    title: 'Zero-Trust Multi-Tenant Isolation & Supabase PostgreSQL RLS',
    objective: 'Implement cryptographic tenant boundaries, company-scoped JWT tokens, and automated audit trails.',
    status: 'In Progress',
    totalXp: 1200,
    lead: 'Ananya Verma',
    targetQuarter: 'Q4 Sprint 1',
    milestones: [
      {
        week: 1,
        title: 'Database Schema Partitioning & RLS Policies',
        deliverables: [
          'Add company_id foreign key constraint across all tables',
          'Write strict Row-Level Security SELECT/INSERT/UPDATE policies',
          'Penetration testing verifying zero cross-tenant leakage'
        ],
        xpBounty: 300,
        tasks: [
          { id: 'T-RLS-01', title: 'Company foreign key migration script', description: 'Run PostgreSQL migration', xp: 100 },
          { id: 'T-RLS-02', title: 'Define RLS security policies', description: 'Lock access by auth.jwt() -> company_id', xp: 100 },
          { id: 'T-RLS-03', title: 'Execute cross-tenant attack harness', description: 'Verify HTTP 403 on cross queries', xp: 100 },
        ]
      },
      {
        week: 2,
        title: 'Fast Context Switcher & Audit Log Stream',
        deliverables: [
          'Wire Fast Role & Tenant Switcher modal in frontend',
          'Log every privilege escalation event to immutable audit table',
          'Connect Super Admin Control Plane views'
        ],
        xpBounty: 300,
        tasks: [
          { id: 'T-RLS-04', title: 'Build fast tenant switcher component', description: 'One-click role impersonation for testing', xp: 100 },
          { id: 'T-RLS-05', title: 'Audit event streaming trigger', description: 'Store user, role, and action in audit ledger', xp: 100 },
          { id: 'T-RLS-06', title: 'Super Admin Control Plane UI', description: 'Tenant management dashboard', xp: 100 },
        ]
      }
    ]
  },
  {
    id: 'init-realtime-radar',
    title: 'Executive Real-Time Radar & Push Triage',
    objective: 'Live WebSocket feed of team velocity, automated blocker escalations, and 1-click Slack digests.',
    status: 'Planning',
    totalXp: 800,
    lead: 'Devansh Kulkarni',
    targetQuarter: 'Q4 Sprint 2',
    milestones: [
      {
        week: 1,
        title: 'Real-Time Telemetry Pipeline & WebSocket Hub',
        deliverables: [
          'Set up SSE/WebSocket event hub for live activity updates',
          'Design Bloomberg-grade latency and velocity graphs',
          'Connect Slack and Google Meet calendar webhooks'
        ],
        xpBounty: 400,
        tasks: [
          { id: 'T-RADAR-01', title: 'SSE event hub implementation', description: 'Live event streaming to dashboard', xp: 150 },
          { id: 'T-RADAR-02', title: 'Telemetry graph components', description: 'Sparklines and variance pills', xp: 150 },
          { id: 'T-RADAR-03', title: 'Slack bot digest notification node', description: 'Webhook integration node', xp: 100 },
        ]
      }
    ]
  }
];

export const RoadmapsPage: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'initiatives' | 'deconstructor'>('initiatives');
  const [initiatives, setInitiatives] = useState<ActiveInitiative[]>(DEFAULT_INITIATIVES);
  const [selectedInitiative, setSelectedInitiative] = useState<ActiveInitiative>(DEFAULT_INITIATIVES[0]);
  const [isLoading, setIsLoading] = useState(false);

  // Checked deliverables interactive state (persisted in localStorage)
  const [checkedDeliverables, setCheckedDeliverables] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('questo_roadmap_deliverables');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {
      'init-eval-framework-0-0': true,
      'init-eval-framework-0-1': true,
      'init-eval-framework-0-2': true,
      'init-eval-framework-1-0': true,
      'init-eval-framework-1-1': true,
      'init-eval-framework-1-2': false,
      'init-eval-framework-2-0': false,
      'init-eval-framework-2-1': false,
      'init-eval-framework-2-2': false,
      'init-eval-framework-3-0': false,
      'init-eval-framework-3-1': false,
      'init-eval-framework-3-2': false,
    };
  });

  useEffect(() => {
    try { localStorage.setItem('questo_roadmap_deliverables', JSON.stringify(checkedDeliverables)); } catch { /* ignore */ }
  }, [checkedDeliverables]);

  // Deconstructor Form State
  const [visionText, setVisionText] = useState(
    'Build a real-time Redis caching and idempotency router for Google Apps Script to mitigate API quota limits. Include CWE-1236 mitigation and automated P0 incident alerts to the CTO.'
  );
  const [internName, setInternName] = useState('Rohan Sharma');
  const [internEmail, setInternEmail] = useState('rohan.intern@company.com');
  const [weeksCount, setWeeksCount] = useState(4);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionedCount, setProvisionedCount] = useState(0);
  const [generatedRoadmap, setGeneratedRoadmap] = useState<RoadmapMilestone[] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleToggleDeliverable = (mIdx: number, dIdx: number) => {
    const key = `${selectedInitiative.id}-${mIdx}-${dIdx}`;
    const nextState = !checkedDeliverables[key];

    setCheckedDeliverables(prev => ({ ...prev, [key]: nextState }));

    // Check if this action completes the milestone
    const currentMilestone = selectedInitiative.milestones[mIdx];
    const allOthersDone = currentMilestone.deliverables.every((_, idx) => {
      if (idx === dIdx) return nextState;
      return checkedDeliverables[`${selectedInitiative.id}-${mIdx}-${idx}`];
    });

    if (allOthersDone && nextState) {
      confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
    }
  };

  // Calculate initiative progress dynamically
  const getInitiativeProgress = (init: ActiveInitiative) => {
    let totalDeliverables = 0;
    let completedDeliverables = 0;

    init.milestones.forEach((m, mIdx) => {
      m.deliverables.forEach((_, dIdx) => {
        totalDeliverables++;
        if (checkedDeliverables[`${init.id}-${mIdx}-${dIdx}`]) {
          completedDeliverables++;
        }
      });
    });

    return totalDeliverables > 0 ? Math.round((completedDeliverables / totalDeliverables) * 100) : 0;
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visionText) return;
    setIsGenerating(true);
    setStatusMessage(null);
    setProvisionedCount(0);

    try {
      const result = await ApiService.generateRoadmap(visionText, internName, weeksCount);
      setGeneratedRoadmap(result);
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAcceptAndProvision = async () => {
    if (!generatedRoadmap) return;
    setIsProvisioning(true);

    const baseDate = new Date();
    const batchStamp = String(Date.now()).slice(-4);
    const provisionedTasks: TaskItem[] = [];

    generatedRoadmap.forEach((milestone) => {
      const deadlineDate = new Date(baseDate);
      deadlineDate.setDate(deadlineDate.getDate() + milestone.week * 7);
      const deadlineStr = `${deadlineDate.toISOString().substring(0, 10)} 18:00:00`;

      (Array.isArray(milestone.tasks) ? milestone.tasks : []).forEach((task, tIdx) => {
        const taskId = `QST-${batchStamp}-W${milestone.week}-${tIdx + 1}`;
        const priority: TaskItem['priority'] =
          milestone.week === 1 ? 'P1 - High' : milestone.week === 2 ? 'P2 - Medium' : 'P3 - Low';

        provisionedTasks.push({
          taskId,
          title: task.title,
          description: task.description,
          assignee: internName,
          assigneeEmail: internEmail,
          priority,
          status: 'Open',
          xpBounty: Math.max(10, Number(task.xp) || 50),
          createdAt: new Date().toISOString().substring(0, 19).replace('T', ' '),
          deadline: deadlineStr,
          tags: ['roadmap', `week-${milestone.week}`]
        });
      });
    });

    await ApiService.saveTasksBatch(provisionedTasks);
    setIsProvisioning(false);
    setProvisionedCount(provisionedTasks.length);

    confetti({ particleCount: 80, spread: 80, origin: { y: 0.6 } });
    setStatusMessage(
      `🎉 Accepted! Provisioned ${provisionedTasks.length} milestone quests directly into the Task Queue for ${internName}.`
    );
  };

  if (isLoading) {
    return <RoadmapsSkeleton />;
  }

  const currentProgress = getInitiativeProgress(selectedInitiative);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
            Strategic Planning › Engineering Roadmaps
          </p>
          <h1 className="text-xl font-bold text-zinc-950 dark:text-white mt-0.5">
            Quarterly Milestones & Initiative Engine
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Track multi-week sprint milestones, interactive deliverables, and deconstruct founder goals into automated task tickets.
          </p>
        </div>

        {/* View Tabs */}
        <div className="flex items-center gap-1.5 bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('initiatives')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              activeTab === 'initiatives'
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Active Roadmaps</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('deconstructor')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              activeTab === 'deconstructor'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Milestone Deconstructor</span>
          </button>
        </div>
      </div>

      {/* ── TAB 1: ACTIVE INITIATIVES & GANTT ROADMAP ── */}
      {activeTab === 'initiatives' && (
        <div className="space-y-6">
          
          {/* Initiative Selector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {initiatives.map(init => {
              const prog = getInitiativeProgress(init);
              const isSelected = selectedInitiative.id === init.id;

              return (
                <div
                  key={init.id}
                  onClick={() => setSelectedInitiative(init)}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                    isSelected
                      ? 'bg-white dark:bg-zinc-900 border-indigo-500 ring-2 ring-indigo-500/20 shadow-md'
                      : 'bg-white/60 dark:bg-zinc-900/60 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20">
                      {init.targetQuarter}
                    </span>
                    <span className="font-mono text-xs font-bold text-amber-500">
                      +{init.totalXp} XP Pool
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-zinc-950 dark:text-white leading-snug">
                      {init.title}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
                      {init.objective}
                    </p>
                  </div>

                  {/* Progress bar */}
                  <div>
                    <div className="flex justify-between text-[11px] mb-1 font-medium">
                      <span className="text-zinc-400">Progress</span>
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{prog}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full transition-all duration-300"
                        style={{ width: `${prog}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="flex items-center gap-1 font-medium text-zinc-600 dark:text-zinc-300">
                      <User className="w-3 h-3" />
                      <span>{init.lead}</span>
                    </span>
                    <span>{init.milestones.length} Milestones</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Initiative Detail Strip */}
          <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20">
                    Active Initiative
                  </span>
                  <span className="text-xs text-zinc-400">• Lead: {selectedInitiative.lead}</span>
                </div>
                <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
                  {selectedInitiative.title}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-3xl leading-relaxed">
                  {selectedInitiative.objective}
                </p>
              </div>

              <div className="flex items-center gap-4 bg-zinc-50 dark:bg-zinc-800/50 p-4 rounded-2xl border border-zinc-100 dark:border-zinc-800 shrink-0">
                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-zinc-400 block">Overall Completion</span>
                  <span className="text-2xl font-bold font-mono text-zinc-950 dark:text-white">{currentProgress}%</span>
                </div>
                <div className="w-12 h-12 rounded-full border-4 border-zinc-200 dark:border-zinc-700 flex items-center justify-center font-bold text-xs text-indigo-600">
                  {selectedInitiative.milestones.length}W
                </div>
              </div>
            </div>
          </div>

          {/* ── EXPANDED MILESTONE SPRINT GANTT FLOW ── */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Weekly Milestone Progression & Interactive Deliverables Checklist
              </h3>
              <span className="text-xs text-zinc-400">
                Click any deliverable to check off and earn XP bounties
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {selectedInitiative.milestones.map((milestone, mIdx) => {
                const totalMDelivs = milestone.deliverables.length;
                const completedMDelivs = milestone.deliverables.filter((_, dIdx) => 
                  checkedDeliverables[`${selectedInitiative.id}-${mIdx}-${dIdx}`]
                ).length;
                const isMilestoneComplete = totalMDelivs > 0 && completedMDelivs === totalMDelivs;

                return (
                  <div
                    key={milestone.week}
                    className={`p-5 rounded-2xl bg-white dark:bg-zinc-900 border transition-all shadow-xs space-y-4 ${
                      isMilestoneComplete
                        ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/10'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 rounded-md">
                            Week 0{milestone.week}
                          </span>
                          {isMilestoneComplete && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-white flex items-center gap-1">
                              <Check className="w-3 h-3" /> Completed
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-zinc-950 dark:text-white mt-1.5">
                          {milestone.title}
                        </h4>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-mono text-xs font-bold text-amber-500 flex items-center gap-1">
                          <Award className="w-3.5 h-3.5" />
                          +{milestone.xpBounty} XP
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {completedMDelivs}/{totalMDelivs} Delivered
                        </span>
                      </div>
                    </div>

                    {/* Interactive Deliverables Checkbox List */}
                    <div className="space-y-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                        Deliverables:
                      </span>
                      {milestone.deliverables.map((deliv, dIdx) => {
                        const isDone = !!checkedDeliverables[`${selectedInitiative.id}-${mIdx}-${dIdx}`];

                        return (
                          <div
                            key={dIdx}
                            onClick={() => handleToggleDeliverable(mIdx, dIdx)}
                            className={`flex items-start gap-2.5 p-2 rounded-xl border transition-colors cursor-pointer select-none ${
                              isDone
                                ? 'bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20'
                                : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-100 dark:border-zinc-800 hover:border-zinc-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isDone}
                              onChange={() => {}}
                              className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className={`text-xs ${isDone ? 'line-through text-zinc-400' : 'text-zinc-800 dark:text-zinc-200 font-medium'}`}>
                              {deliv}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Associated Task Tickets */}
                    {milestone.tasks && milestone.tasks.length > 0 && (
                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                          Linked Sprint Tasks:
                        </span>
                        <div className="grid grid-cols-1 gap-1.5">
                          {milestone.tasks.map(task => (
                            <div key={task.id} className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/30 flex items-center justify-between text-xs">
                              <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate">{task.title}</span>
                              <span className="font-mono text-[10px] font-bold text-amber-500 shrink-0 ml-2">+{task.xp} XP</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      )}

      {/* ── TAB 2: AUTONOMOUS VISION DECONSTRUCTOR ── */}
      {activeTab === 'deconstructor' && (
        <div className="space-y-6">
          <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                  Autonomous Vision Deconstructor & Task Provisioner
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Input raw executive vision. Our Leadership Agent will decompose it into structured multi-week sprint milestones, deliverables, and provision tickets directly into the Task Queue.
                </p>
              </div>
            </div>

            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                  Raw Strategic Goal / Vision Statement
                </label>
                <textarea
                  rows={3}
                  value={visionText}
                  onChange={e => setVisionText(e.target.value)}
                  placeholder="e.g. Build an end-to-end evaluation harness for our LLM crawler with automated Google Meet 1-on-1 scheduling on P0 blocker alerts..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-sans"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Assignee Engineer
                  </label>
                  <input
                    type="text"
                    value={internName}
                    onChange={e => setInternName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Engineer Email
                  </label>
                  <input
                    type="email"
                    value={internEmail}
                    onChange={e => setInternEmail(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Sprint Horizon
                  </label>
                  <select
                    value={weeksCount}
                    onChange={e => setWeeksCount(Number(e.target.value))}
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={2}>2 Weeks Sprint</option>
                    <option value={4}>4 Weeks Milestone</option>
                    <option value={6}>6 Weeks Initiative</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-between">
                {/* Presets */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-zinc-400">Presets:</span>
                  {[
                    { label: 'Redis Idempotency', text: 'Build a high-performance Redis cache with 5m TTL and idempotency router for webhooks.' },
                    { label: 'Supabase RLS', text: 'Migrate all backend tables to PostgreSQL Row-Level Security with zero cross-tenant leakage.' },
                  ].map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setVisionText(p.text)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 text-[11px] font-medium hover:bg-zinc-200"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={isGenerating}
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-xs disabled:opacity-50"
                >
                  {isGenerating ? (
                    <>
                      <AppleSpinner size="sm" tone="white" />
                      <span>Deconstructing Vision...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Deconstruct into Milestones</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Generated Roadmap Review & Provisioning */}
          {generatedRoadmap && (
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Generated Milestone Plan ({generatedRoadmap.length} Weeks)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Review deliverables and provision tasks directly into the active Task Queue.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAcceptAndProvision}
                  disabled={isProvisioning}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-xs disabled:opacity-50"
                >
                  {isProvisioning ? (
                    <>
                      <AppleSpinner size="sm" tone="white" />
                      <span>Provisioning Tickets...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Accept & Provision All Quests</span>
                    </>
                  )}
                </button>
              </div>

              {statusMessage && (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/app/tasks')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <span>View in Tasks & Quests</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {generatedRoadmap.map((milestone) => (
                  <div key={milestone.week} className="p-5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="flex items-start justify-between">
                      <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 rounded">
                        Week 0{milestone.week}
                      </span>
                      <span className="font-mono text-xs font-bold text-amber-500">
                        +{milestone.xpBounty} XP
                      </span>
                    </div>

                    <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                      {milestone.title}
                    </h4>

                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold uppercase text-zinc-400">Deliverables:</span>
                      <ul className="list-disc pl-4 text-xs text-zinc-600 dark:text-zinc-300 space-y-1">
                        {milestone.deliverables.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  );
};
