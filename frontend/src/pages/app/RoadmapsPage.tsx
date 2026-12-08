/**
 * Questo Enterprise 2.0 — Strategic Roadmaps & Milestone Engine
 * Design: Linear Initiatives × Jira Product Discovery × Aha! Roadmap
 * Active engineering roadmap, interactive milestone deliverables, live completion telemetry,
 * and autonomous vision decomposition into automated task provisioning.
 */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import confetti from 'canvas-confetti';
import {
  Sparkles, Map, Check, RotateCcw, X, Layers,
  ArrowRight, Award, Calendar, CheckCircle2, Circle,
  Clock, TrendingUp, ChevronRight, ChevronDown, User, Plus, Filter,
  FileText, ExternalLink, Flag, Target, Zap, ShieldCheck, AlertCircle
} from 'lucide-react';
import { ApiService, RoadmapMilestone, TrackedRoadmap } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { isHierarchyAccount, PERMISSIONS } from '../../lib/permissions';
import { RoadmapReviewPanel } from '../../components/RoadmapReviewPanel';
import { RoadmapsSkeleton, AppleSpinner } from '../../components/ui/Loading';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';

interface ActiveInitiative {
  id: string;
  title: string;
  objective: string;
  status: 'In Progress' | 'Completed' | 'Planning';
  totalXp: number;
  lead: string;
  targetQuarter: string;
  milestones: RoadmapMilestone[];
  /** Set for roadmaps tracked on the server (they get weekly reviews). Older browser-only initiatives do not have it. */
  trackedId?: string;
}

const STORAGE_INITIATIVES_KEY = 'questo_initiatives';

const toInitiative = (r: TrackedRoadmap): ActiveInitiative => ({
  id: r.id,
  trackedId: r.id,
  title: r.title,
  objective: r.objective,
  status: r.status === 'completed' ? 'Completed' : 'In Progress',
  totalXp: r.milestones.reduce((sum, m) => sum + (Number(m.xpBounty) || 0), 0),
  lead: r.assigneeName,
  targetQuarter: `${r.weeks}W Sprint`,
  milestones: r.milestones.map((m) => ({
    week: m.week,
    title: m.title,
    deliverables: m.deliverables,
    xpBounty: m.xpBounty,
    tasks: m.tasks.map((t) => ({ id: t.id, title: t.title, description: t.description, xp: t.xp })),
  })),
});

export const RoadmapsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'initiatives' | 'deconstructor'>('initiatives');
  const [initiatives, setInitiatives] = useState<ActiveInitiative[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_INITIATIVES_KEY);
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return [];
  });
  const [tracked, setTracked] = useState<ActiveInitiative[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [canManageRoadmaps, setCanManageRoadmaps] = useState(false);
  const [reviewSummaries, setReviewSummaries] = useState<Record<string, { health: string; openProposals: number; percentDone: number }>>({});
  // Tracked roadmaps (server, with weekly reviews) first, then older browser-only initiatives.
  const allInitiatives = useMemo(() => [...tracked, ...initiatives], [tracked, initiatives]);
  const selectedInitiative = allInitiatives.find((i) => i.id === selectedId) || allInitiatives[0] || null;
  const setSelectedInitiative = (init: ActiveInitiative | null) => setSelectedId(init ? init.id : null);

  const loadTracked = useCallback(async () => {
    const res = await ApiService.listRoadmaps();
    if (!res.ok || !res.data) return;
    setCanManageRoadmaps(res.data.canManage);
    const summaries: Record<string, { health: string; openProposals: number; percentDone: number }> = {};
    for (const r of res.data.roadmaps) summaries[r.id] = { health: r.health, openProposals: r.openProposals, percentDone: r.percentDone };
    setReviewSummaries(summaries);
    const details = await Promise.all(res.data.roadmaps.map((r) => ApiService.getRoadmapDetail(r.id)));
    setTracked(details.filter((d) => d.ok && d.data).map((d) => toInitiative(d.data!.roadmap)));
  }, []);

  useEffect(() => {
    void loadTracked();
  }, [loadTracked]);
  const [isLoading] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_INITIATIVES_KEY, JSON.stringify(initiatives)); } catch { /* ignore */ }
  }, [initiatives]);

  // Checked deliverables interactive state (persisted in localStorage)
  const [checkedDeliverables, setCheckedDeliverables] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('questo_roadmap_deliverables');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {};
  });

  useEffect(() => {
    try { localStorage.setItem('questo_roadmap_deliverables', JSON.stringify(checkedDeliverables)); } catch { /* ignore */ }
  }, [checkedDeliverables]);

  // Deconstructor Form State
  const [visionText, setVisionText] = useState('');
  const [internName, setInternName] = useState('');
  const [internEmail, setInternEmail] = useState('');
  const [teamMembers, setTeamMembers] = useState<Array<{ name: string; email: string; role: string }>>([]);
  const [weeksCount, setWeeksCount] = useState(4);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionedCount, setProvisionedCount] = useState(0);
  const [generatedRoadmap, setGeneratedRoadmap] = useState<RoadmapMilestone[] | null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<string[]>([]);
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<number, string>>({});
  const [clarificationPrompt, setClarificationPrompt] = useState<string | null>(null);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const rankMap: Record<string, number> = {
      SUPER_ADMIN: 100, CEO: 90, CTO: 80, CMO: 75, CBO: 75, HR: 70,
      TEAM_LEAD: 60, ENGINEER: 40, DEVELOPER: 40, MARKETER: 40, OTHER: 35, INTERN: 20, TRIAL_CANDIDATE: 10,
    };
    const executionRoles = new Set(['DEVELOPER', 'ENGINEER', 'TEAM_LEAD', 'INTERN', 'TRIAL_CANDIDATE', 'OTHER']);
    const myRank = rankMap[String(user?.role || '').toUpperCase()] ?? 40;
    void ApiService.getTeam().then((tm) => {
      const eligible = tm
        .filter((m) => {
          const r = String(m.role || '').toUpperCase();
          return executionRoles.has(r) && (rankMap[r] ?? 40) < myRank;
        })
        .map((m) => ({ name: m.name, email: m.email, role: m.role }));
      setTeamMembers(eligible);
      if (eligible[0]) {
        setInternName(eligible[0].name);
        setInternEmail(eligible[0].email);
      } else {
        setInternName('');
        setInternEmail('');
      }
    });
  }, [user?.role]);

  const handleToggleDeliverable = (mIdx: number, dIdx: number) => {
    if (!selectedInitiative) return;
    const key = `${selectedInitiative.id}-${mIdx}-${dIdx}`;
    const nextState = !checkedDeliverables[key];

    setCheckedDeliverables(prev => ({ ...prev, [key]: nextState }));

    // Check if this action completes the milestone
    const currentMilestone = selectedInitiative.milestones[mIdx];
    const allOthersDone = (currentMilestone?.deliverables || []).every((_, idx) => {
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

    (init.milestones || []).forEach((m, mIdx) => {
      (m.deliverables || []).forEach((_, dIdx) => {
        totalDeliverables++;
        if (checkedDeliverables[`${init.id}-${mIdx}-${dIdx}`]) {
          completedDeliverables++;
        }
      });
    });

    return totalDeliverables > 0 ? Math.round((completedDeliverables / totalDeliverables) * 100) : 0;
  };

  const handleGenerate = async (e: React.FormEvent, withClarifications = false) => {
    e.preventDefault();
    const cleaned = visionText.trim();
    const words = cleaned.match(/[a-zA-Z]{2,}/g) || [];
    const looksGibberish =
      cleaned.length < 12 ||
      words.length < 3 ||
      words.some((w) => /[bcdfghjklmnpqrstvwxyz]{6,}/i.test(w) || (w.length >= 10 && ((w.match(/[aeiouy]/gi) || []).length / w.length) < 0.2));

    if (looksGibberish) {
      setGoalError('Please enter a clearer strategic goal (at least 12 characters and 3 meaningful words without random characters).');
      setFollowUpQuestions([]);
      setClarificationPrompt(null);
      setGeneratedRoadmap(null);
      return;
    }

    const clarificationsPayload = withClarifications
      ? followUpQuestions
          .map((q, idx) => ({ question: q, answer: (clarificationAnswers[idx] || '').trim() }))
          .filter((item) => item.answer.length > 0)
      : undefined;

    if (withClarifications && (!clarificationsPayload || clarificationsPayload.length === 0)) {
      setGoalError('Please answer at least one follow-up question so we can generate concrete, unambiguous deliverables.');
      return;
    }

    setIsGenerating(true);
    setGoalError(null);
    setStatusMessage(null);
    setProvisionedCount(0);

    try {
      const result = await ApiService.deconstructRoadmapVision(
        cleaned,
        internName,
        weeksCount,
        clarificationsPayload
      );
      if (result.needsClarification && result.followUpQuestions?.length) {
        setFollowUpQuestions(result.followUpQuestions);
        setClarificationAnswers({});
        setClarificationPrompt(result.message || 'Please answer these follow-up questions before generating tasks.');
        setGeneratedRoadmap(null);
      } else if (!result.ok) {
        setGoalError(result.message || 'Unable to deconstruct goal. Please provide a clearer objective.');
        setGeneratedRoadmap(null);
      } else {
        setFollowUpQuestions([]);
        setClarificationPrompt(null);
        setGeneratedRoadmap(result.milestones);
      }
    } catch (err) {
      console.error(err);
      setGoalError('Failed to reach roadmap agent.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAcceptAndProvision = async () => {
    if (!generatedRoadmap || !PERMISSIONS.canCreateRoadmaps(user) || isProvisioning) return;
    if (!internEmail) {
      setGoalError('Choose who the quests are assigned to first.');
      return;
    }
    setIsProvisioning(true);
    setGoalError(null);
    // The server creates the quests and the roadmap together, so the weekly review has something real to compare against.
    const res = await ApiService.provisionRoadmap({
      title: visionText.split(/[.!?]/)[0].slice(0, 72) || 'Provisioned Roadmap Initiative',
      objective: visionText,
      assigneeEmail: internEmail,
      milestones: generatedRoadmap,
    });
    setIsProvisioning(false);
    if (!res.ok || !res.data) {
      setGoalError(res.message || 'Could not create the roadmap. Nothing was saved.');
      return;
    }
    await loadTracked();
    setSelectedId(res.data.roadmap.id);
    setActiveTab('initiatives');
    setProvisionedCount(res.data.questsCreated);
    confetti({ particleCount: 80, spread: 80, origin: { y: 0.6 } });
    setStatusMessage(
      `Created ${res.data.questsCreated} quests for ${internName || 'the team'}. QuestO will compare progress against this plan every week and propose slips or cuts if it falls behind.`
    );
  };

  if (isLoading) {
    return <RoadmapsSkeleton />;
  }

  const currentProgress = selectedInitiative
    ? (selectedInitiative.trackedId && reviewSummaries[selectedInitiative.trackedId]?.percentDone) ?? getInitiativeProgress(selectedInitiative)
    : 0;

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
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white '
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
                ? 'bg-indigo-600 text-white '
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
        allInitiatives.length === 0 || !selectedInitiative ? (
          <div className="p-12 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-center space-y-3">
            <Layers className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mx-auto" />
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">No active roadmap initiatives yet</h3>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Use the Milestone Deconstructor to break down a goal with AI and provision real initiatives & tasks.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('deconstructor')}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Open Milestone Deconstructor</span>
            </button>
          </div>
        ) : (
        <div className="space-y-6">
          
          {/* Initiative Selector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {allInitiatives.map(init => {
              const real = init.trackedId ? reviewSummaries[init.trackedId] : undefined;
              // Tracked roadmaps show the real figure (finished quests); older ones only have their manual checklist.
              const prog = real ? real.percentDone : getInitiativeProgress(init);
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
                        className="h-full bg-[#4F46E5] dark:bg-[#818CF8] rounded-full transition-ui"
                        style={{ width: `${prog}%` }}
                      />
                    </div>
                  </div>

                  {real && (
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className={`px-2 py-0.5 rounded-full ${real.health === 'behind' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : real.health === 'at risk' ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' : real.health === 'complete' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'}`}>
                        {real.health}
                      </span>
                      {real.openProposals > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                          {real.openProposals} proposal{real.openProposals === 1 ? '' : 's'} to decide
                        </span>
                      )}
                    </div>
                  )}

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
          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800  space-y-4">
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

          {statusMessage && (
            <p role="status" className="px-4 py-3 rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300 text-xs">
              {statusMessage}
            </p>
          )}

          {selectedInitiative.trackedId ? (
            <RoadmapReviewPanel
              roadmapId={selectedInitiative.trackedId}
              canManage={canManageRoadmaps}
              canSchedule={isHierarchyAccount(user) || PERMISSIONS.canManageSettings(user)}
              onChanged={() => void loadTracked()}
            />
          ) : (
            <p className="px-4 py-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 text-xs text-zinc-500 dark:text-zinc-400">
              This initiative was created before weekly reviews existed, so its progress is the checklist below only. Generate it again in the Milestone Deconstructor to get weekly comparisons and proposals.
            </p>
          )}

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
              {(selectedInitiative.milestones || []).map((milestone, mIdx) => {
                const deliverables = milestone.deliverables || [];
                const totalMDelivs = deliverables.length;
                const completedMDelivs = deliverables.filter((_, dIdx) => 
                  checkedDeliverables[`${selectedInitiative.id}-${mIdx}-${dIdx}`]
                ).length;
                const isMilestoneComplete = totalMDelivs > 0 && completedMDelivs === totalMDelivs;

                return (
                  <div
                    key={milestone.week}
                    className={`p-5 rounded-2xl bg-white dark:bg-zinc-900 border transition-all  space-y-4 ${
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
                      {deliverables.map((deliv, dIdx) => {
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
        )
      )}

      {/* ── TAB 2: AUTONOMOUS VISION DECONSTRUCTOR ── */}
      {activeTab === 'deconstructor' && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800  space-y-5">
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
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold uppercase text-zinc-400">
                    Raw Strategic Goal / Vision Statement
                  </label>
                  <VoiceMicButton
                    label="Dictate"
                    promptHint="Engineering strategic goal or product roadmap objective."
                    onTranscript={(t) => {
                      setVisionText((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t));
                      if (goalError) setGoalError(null);
                    }}
                  />
                </div>
                <textarea
                  rows={3}
                  value={visionText}
                  onChange={e => {
                    setVisionText(e.target.value);
                    if (goalError) setGoalError(null);
                  }}
                  placeholder="e.g. Build an end-to-end evaluation harness for our LLM crawler with automated Google Meet 1-on-1 scheduling on P0 blocker alerts..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-sans"
                />
                {goalError && (
                  <div className="mt-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{goalError}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Assignee Engineer
                  </label>
                  {teamMembers.length > 0 ? (
                    <div className="relative">
                      <select
                        value={internName}
                        onChange={(e) => {
                          const picked = teamMembers.find((m) => m.name === e.target.value);
                          setInternName(e.target.value);
                          if (picked) setInternEmail(picked.email);
                        }}
                        className="w-full appearance-none px-3.5 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        {teamMembers.map((m) => (
                          <option key={m.email} value={m.name}>
                            {m.name} ({m.role.replace(/_/g, ' ')})
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  ) : (
                    <input
                      type="text"
                      value={internName}
                      placeholder="Lower-stature assignee name"
                      onChange={e => setInternName(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Engineer Email
                  </label>
                  {teamMembers.length > 0 ? (
                    <div className="relative">
                      <select
                        value={internEmail}
                        onChange={(e) => {
                          const picked = teamMembers.find((m) => m.email === e.target.value);
                          setInternEmail(e.target.value);
                          if (picked) setInternName(picked.name);
                        }}
                        className="w-full appearance-none px-3.5 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="">Select engineer email…</option>
                        {teamMembers.map((m) => (
                          <option key={m.email} value={m.email}>
                            {m.name} — {m.email}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  ) : (
                    <input
                      type="email"
                      value={internEmail}
                      placeholder="engineer@company.com"
                      onChange={e => setInternEmail(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-400 mb-1">
                    Sprint Horizon
                  </label>
                  <div className="relative">
                    <select
                      value={weeksCount}
                      onChange={e => setWeeksCount(Number(e.target.value))}
                      className="w-full appearance-none px-3.5 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value={2}>2 Weeks Sprint</option>
                      <option value={4}>4 Weeks Milestone</option>
                      <option value={6}>6 Weeks Initiative</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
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
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors flex items-center gap-2  disabled:opacity-50"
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

            {followUpQuestions.length > 0 && (
              <form
                onSubmit={(e) => void handleGenerate(e, true)}
                className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                      Follow-up Clarification Needed
                    </h3>
                    <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 mt-0.5">
                      {clarificationPrompt}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFollowUpQuestions([]);
                      setClarificationPrompt(null);
                    }}
                    className="p-1 text-indigo-500 hover:text-indigo-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  {followUpQuestions.map((q, idx) => (
                    <div key={idx}>
                      <label className="block text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 mb-1">
                        {idx + 1}. {q}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={clarificationAnswers[idx] || ''}
                          onChange={(e) =>
                            setClarificationAnswers((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          placeholder="Add specific scope, service, or acceptance requirement..."
                          className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-indigo-200/80 dark:border-zinc-700 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <VoiceMicButton
                          promptHint={q}
                          onTranscript={(t) =>
                            setClarificationAnswers((prev) => ({
                              ...prev,
                              [idx]: prev[idx]?.trim() ? `${prev[idx].trim()} ${t}` : t,
                            }))
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={isGenerating}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {isGenerating ? (
                      <>
                        <AppleSpinner size="sm" tone="white" />
                        <span>Generating Detailed Plan...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Generate Detailed Plan with Answers</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Generated Roadmap Review & Provisioning */}
          {generatedRoadmap && (
            <div className="p-6 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800  space-y-5">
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
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors flex items-center gap-2  disabled:opacity-50"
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

                    <div className="space-y-2">
                      <span className="text-[10px] font-semibold uppercase text-zinc-400">Deliverables &amp; Implementation Specs:</span>
                      <div className="space-y-2">
                        {milestone.deliverables.map((d, i) => {
                          const detail =
                            milestone.deliverableDetails?.[i]?.detail ||
                            milestone.tasks?.[i]?.description ||
                            '';
                          const taskXp = milestone.tasks?.[i]?.xp;
                          return (
                            <div
                              key={i}
                              className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 space-y-1"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 leading-snug">
                                  • {d}
                                </span>
                                {taskXp && (
                                  <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                                    +{taskXp} XP
                                  </span>
                                )}
                              </div>
                              {detail && (
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed pl-3">
                                  {detail}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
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
