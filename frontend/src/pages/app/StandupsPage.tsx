/**
 * Questo Enterprise 2.0 — Engineering Daily Standup & Sentinel Command Center
 * Design: Apple × Airbnb × Linear Asynchronous Standup Workspace
 */
import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import confetti from 'canvas-confetti';
import {
  Send, CheckCircle2, Clock, Search,
  ChevronDown, ChevronUp, Flame,
  FileText, Sparkles, Copy, Check,
  AlertTriangle, ShieldCheck, Zap, RefreshCw,
  TrendingUp, BellRing, Mic, Square, Upload, X,
  Activity, RotateCcw, GitPullRequest, ExternalLink, Plus
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { isHierarchyAccount, PERMISSIONS } from '../../lib/permissions';
import { useNotifications } from '../../contexts/NotificationContext';
import { ApiService, GitHubDeveloperStatus, GitHubPrItem, InternEodItem, WorkVerificationReport } from '../../services/api';
import { VerificationAuditCard, VerificationPill } from '../../components/WorkVerificationBadge';
import { TaskItem, TeamMember } from '../../types';
import { StandupsSkeleton, QuestoLoader } from '../../components/ui/Loading';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { StandupAgentPanel } from '../../components/StandupAgentPanel';

const AVATAR_TONES = [
  'bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/25',
  'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25',
  'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/25',
  'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25',
  'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/25',
];

const getAvatarTone = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
};

/* ─── Health score badge ───────────────────────────────────── */
const HealthBadge: React.FC<{ score: string }> = ({ score }) => {
  const s = score.toLowerCase();
  if (s.includes('great') || s.includes('excellent') || s.includes('high')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 rounded-full text-[10px] font-semibold">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        High Velocity
      </span>
    );
  }
  if (s.includes('critical') || s.includes('bottleneck') || s.includes('block')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 rounded-full text-[10px] font-semibold">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        Blocked
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-full text-[10px] font-medium">
      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
      In Progress
    </span>
  );
};

/* ─── Expandable Standup Card ──────────────────────────────── */
const StandupRow: React.FC<{
  eod: InternEodItem;
  isExpanded: boolean;
  onToggle: () => void;
  feedbackValue: string;
  onFeedbackChange: (v: string) => void;
  onAcknowledge: () => void;
  isAcknowledging: boolean;
  isExec: boolean;
  verification?: WorkVerificationReport;
  isVerifying: boolean;
  onVerify: () => void;
}> = ({
  eod,
  isExpanded,
  onToggle,
  feedbackValue,
  onFeedbackChange,
  onAcknowledge,
  isAcknowledging,
  isExec,
  verification,
  isVerifying,
  onVerify,
}) => {
  const timeStr = new Date(eod.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(eod.timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const isAcked =
    eod.reviewStatus?.includes('Acknowledged') ||
    eod.reviewStatus?.includes('Cleared') ||
    eod.reviewStatus?.includes('Checked In');
  const initials = eod.internName.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();
  const avatarTone = getAvatarTone(eod.internEmail || eod.internName);

  return (
    <div
      className={`rounded-2xl border bg-white dark:bg-zinc-900 transition-all duration-200 ${
        eod.hasBlocker && !isAcked
          ? 'border-rose-300/90 dark:border-rose-500/35 shadow-[0_4px_20px_-8px_rgba(244,63,94,0.12)]'
          : 'border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 dark:hover:border-zinc-700'
      }`}
    >
      {/* Row Header */}
      <button
        type="button"
        onClick={onToggle}
        className="w-full p-4 sm:px-5 flex items-center justify-between gap-4 text-left cursor-pointer select-none"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-full ring-1 flex items-center justify-center text-xs font-semibold shrink-0 ${avatarTone}`}
          >
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                {eod.internName}
              </span>
              <HealthBadge score={eod.sentimentHealth} />
              {eod.hasBlocker && !isAcked && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-600 text-white shrink-0">
                  P0 Blocker
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-zinc-400 mt-0.5 tabular-nums">
              <span>{dateStr} · {timeStr}</span>
              <span>·</span>
              <span className="font-mono text-zinc-500 dark:text-zinc-400 font-medium">
                +{eod.xpAwarded} XP
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {verification && <VerificationPill report={verification} compact />}
          {eod.hasBlocker && !isAcked ? (
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/15 px-2.5 py-0.5 rounded-full">
              CTO Review
            </span>
          ) : isAcked ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" />
              <span>Cleared</span>
            </span>
          ) : null}
          <span className="p-1 rounded-full text-zinc-400">
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </div>
      </button>

      {/* Expanded Details */}
      {isExpanded && (
        <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-zinc-100 dark:border-zinc-800/80 space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-3.5 sm:pl-[50px]">
            {/* Completed Today */}
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block mb-1.5">
                Shipped Today
              </span>
              <p className="text-[12.5px] text-zinc-700 dark:text-zinc-300 whitespace-pre-line leading-relaxed border-l-2 border-zinc-200 dark:border-zinc-700 pl-3">
                {eod.doneYesterday}
              </p>
            </div>

            {/* Planned Tomorrow */}
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block mb-1.5">
                Next Priorities
              </span>
              <p className="text-[12.5px] text-zinc-700 dark:text-zinc-300 whitespace-pre-line leading-relaxed border-l-2 border-zinc-200 dark:border-zinc-700 pl-3">
                {eod.plannedToday}
              </p>
            </div>

            {/* Blocker alert if present */}
            {eod.hasBlocker && (
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/20 text-rose-900 dark:text-rose-200 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-xs text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Active Blocker Dependency</span>
                </div>
                <p className="text-[12px] leading-relaxed">{eod.blockers}</p>
              </div>
            )}

            {/* Independent Proof-of-Work & Code Quality Audit */}
            <VerificationAuditCard
              title="Independent Proof-of-Work & Code Quality Audit"
              report={verification}
              isVerifying={isVerifying}
              onVerify={onVerify}
            />

            {/* CTO Feedback thread */}
            {eod.ctoFeedback && (
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-700/70 space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Leadership Directive
                </span>
                <p className="text-[12px] text-zinc-800 dark:text-zinc-200 leading-relaxed font-medium">
                  &ldquo;{eod.ctoFeedback}&rdquo;
                </p>
              </div>
            )}

            {/* CTO Resolution Trigger */}
            {isExec && eod.hasBlocker && !isAcked && (
              <div className="p-3.5 rounded-xl bg-zinc-50/90 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block">
                    Leadership Directive &amp; Unblock Action
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      const triage = await ApiService.draftStandupDirective({
                        internName: eod.internName,
                        blockers: eod.blockers,
                        doneYesterday: eod.doneYesterday,
                        plannedToday: eod.plannedToday,
                      });
                      onFeedbackChange(triage.draftedDirective);
                    }}
                    className="px-2.5 py-1 rounded-full bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 text-[10px] font-medium flex items-center gap-1 hover:border-zinc-400 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-indigo-500" />
                    <span>Draft Directive</span>
                  </button>
                </div>
                <textarea
                  value={feedbackValue}
                  onChange={e => onFeedbackChange(e.target.value)}
                  placeholder="e.g. Granted temporary staging credentials; caching fallback harness committed to main branch."
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-white placeholder-zinc-400 outline-none focus:ring-2 focus:ring-zinc-950/10 focus:border-zinc-400 resize-none"
                />
                <button
                  type="button"
                  onClick={onAcknowledge}
                  disabled={isAcknowledging}
                  className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isAcknowledging ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Resolving Blocker...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                      <span>Post Directive &amp; Resolve</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ─── Main Standups Component ───────────────────────────────── */
export const StandupsPage: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const isExec = PERMISSIONS.canResolveBlockers(user) || PERMISSIONS.isExecutiveHierarchy(user);

  const [eodList, setEodList] = useState<InternEodItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'blockers' | 'mine'>('all');
  const [selectedMemberFilter, setSelectedMemberFilter] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, string>>({});
  const [ackLoading, setAckLoading] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<any>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isAutoFilled, setIsAutoFilled] = useState(false);
  const [agentPrompt, setAgentPrompt] = useState('');
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [trackedPrs, setTrackedPrs] = useState<GitHubPrItem[]>([]);
  const [preAutoFill, setPreAutoFill] = useState<{
    tasks: string;
    tomorrow: string;
    blockers: string;
    isHardBlocker: boolean;
    sentiment: string;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        try {
          rec.stop();
        } catch {}
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Nudge states
  const [nudgedMembers, setNudgedMembers] = useState<Record<string, boolean>>({});
  const [nudgeNotice, setNudgeNotice] = useState<{ name: string; email: string; message: string } | null>(null);
  const [verificationMap, setVerificationMap] = useState<Record<string, WorkVerificationReport>>({});
  const [verifyingStandupId, setVerifyingStandupId] = useState<string | null>(null);
  const [githubStatus, setGithubStatus] = useState<GitHubDeveloperStatus | null>(null);

  // Form State
  const [form, setForm] = useState({
    name: user?.name || '',
    email: user?.email || '',
    tasks: '',
    challenges: '',
    blockers: '',
    tomorrow: '',
    sentiment: 'High Velocity',
    isHardBlocker: false,
  });

  useEffect(() => {
    if (user) {
      setForm(f => ({ ...f, name: user.name, email: user.email }));
    }
    loadData();
  }, [user?.email, user?.name]);

  const loadData = async () => {
    setIsLoading(true);
    const [eods, t, tm, verifications, ghStatus, ghMetrics] = await Promise.all([
      ApiService.getRecentEods(),
      ApiService.getTasks(),
      ApiService.getTeam(),
      ApiService.getWorkVerifications(),
      ApiService.getGitHubDeveloperStatus(user?.email),
      ApiService.getGitHubMetrics().catch(() => null),
    ]);
    setGithubStatus(ghStatus);
    setTrackedPrs(Array.isArray(ghMetrics?.pullRequests) ? ghMetrics.pullRequests : []);
    const standupVerifications: Record<string, WorkVerificationReport> = {};
    for (const [k, v] of Object.entries(verifications || {})) {
      if (k.startsWith('standup:')) {
        standupVerifications[k.slice(8).toUpperCase()] = v;
      }
    }
    setEodList(eods);
    setTasks(t);
    setTeam(tm);
    setVerificationMap(standupVerifications);
    setIsLoading(false);
  };

  const handleVerifyStandup = async (updateId: string) => {
    setVerifyingStandupId(updateId);
    try {
      const res = await ApiService.verifyStandupWork(updateId);
      if (res?.verification) {
        setVerificationMap((prev) => ({
          ...prev,
          [updateId.toUpperCase()]: res.verification!,
        }));
      }
    } finally {
      setVerifyingStandupId(null);
    }
  };

  const runAgentSynthesis = async (noteOverride?: string) => {
    setAudioError(null);
    setComposerError(null);
    setIsSynthesizing(true);
    try {
      const ghAutofill = await ApiService.getGitHubStandupAutofill(user?.name || user?.email).catch(() => ({
        status: 'offline',
        count: 0,
        tasksCompletedDraft: '',
        pullRequests: [],
      }));

      const rawNote = noteOverride !== undefined ? noteOverride : agentPrompt;
      const result = await ApiService.synthesizeStandupDraft({
        noteText: rawNote,
        githubSummary: ghAutofill.tasksCompletedDraft,
        authorName: user?.name || form.name,
        authorEmail: user?.email || form.email,
      });

      setPreAutoFill({
        tasks: form.tasks,
        tomorrow: form.tomorrow,
        blockers: form.blockers,
        isHardBlocker: form.isHardBlocker,
        sentiment: form.sentiment,
      });

      setForm((f) => ({
        ...f,
        tasks: result.tasksCompleted || f.tasks,
        tomorrow: result.tomorrowPlan || f.tomorrow,
        blockers: result.blockers ?? '',
        isHardBlocker: Boolean(result.isHardBlocker),
        sentiment: result.sentiment || (result.isHardBlocker ? 'Blocked' : 'High Velocity'),
      }));
      setIsAutoFilled(true);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Unable to synthesize standup draft.');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const transcribeBlob = async (blob: Blob, fileName: string) => {
    setIsTranscribingAudio(true);
    setAudioError(null);
    setComposerError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read audio file'));
        reader.readAsDataURL(blob);
      });
      const result = await ApiService.transcribeAudio({
        audioBase64: base64,
        mimeType: blob.type || 'audio/webm',
        fileName,
        prompt: 'Engineering daily standup update describing shipped work, tasks, and blockers.',
      });
      if (result.text) {
        const combinedNote = agentPrompt ? `${agentPrompt}\n${result.text}` : result.text;
        setAgentPrompt(combinedNote);
        await runAgentSynthesis(combinedNote);
      }
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Audio transcription failed');
    } finally {
      setIsTranscribingAudio(false);
    }
  };

  const handleToggleVoiceRecord = async () => {
    setAudioError(null);
    if (isRecordingAudio) {
      mediaRecorderRef.current?.stop();
      setIsRecordingAudio(false);
      return;
    }

    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setAudioError('Microphone recording not supported in this browser; upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        void transcribeBlob(audioBlob, 'standup-voice.webm');
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
    } catch {
      setAudioError('Microphone permission denied or unavailable.');
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await transcribeBlob(file, file.name);
  };

  // 1-Click Agent Auto-Fill Toggle from Real GitHub PRs + Assigned Quests
  const handleAutoFillFromTasks = async () => {
    setAudioError(null);
    setComposerError(null);

    if (isAutoFilled) {
      setForm(f => ({
        ...f,
        tasks: preAutoFill?.tasks ?? '',
        tomorrow: preAutoFill?.tomorrow ?? '',
        blockers: preAutoFill?.blockers ?? '',
        isHardBlocker: preAutoFill?.isHardBlocker ?? false,
        sentiment: preAutoFill?.sentiment ?? 'High Velocity',
      }));
      setPreAutoFill(null);
      setIsAutoFilled(false);
      return;
    }

    await runAgentSynthesis();
  };

  const applyTrackedSuggestion = (line: string, target: 'tasks' | 'tomorrow') => {
    setComposerError(null);
    setForm((f) => {
      const existing = f[target].trim();
      if (existing.includes(line.trim())) return f;
      return {
        ...f,
        [target]: existing ? `${existing}\n${line}` : line,
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposerError(null);
    if (!form.tasks.trim()) {
      setComposerError('Add a quick line above and click "Draft with Agent", or write what you shipped today.');
      return;
    }
    setIsSubmitting(true);

    try {
      const res = await ApiService.submitEod({
        internName: form.name,
        internEmail: form.email,
        tasksCompleted: form.tasks,
        challengesOvercome: form.challenges,
        blockers: form.blockers,
        tomorrowPlan: form.tomorrow,
        sentiment: form.sentiment,
        isHardBlocker: form.isHardBlocker,
      });

      setLastResult(res);
      if (res.verification) {
        setVerificationMap((prev) => ({
          ...prev,
          [res.updateId.toUpperCase()]: res.verification!,
        }));
      }
      addNotification({
        title: `Standup Submitted by ${form.name}`,
        message: `Daily EOD report logged (+20 XP). ${res.hasBlocker ? 'P0 blocker escalated to CTO.' : 'Sentinel verified delivery velocity.'}`,
        type: res.hasBlocker ? 'blocker' : 'standup',
        actionUrl: '/app/standups',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: [form.email],
        targetNames: [form.name],
      });

      confetti({ particleCount: 75, spread: 70, origin: { y: 0.6 } });
      await loadData();

      // Reset form
      setForm(f => ({
        ...f,
        tasks: '',
        challenges: '',
        blockers: '',
        tomorrow: '',
        isHardBlocker: false,
      }));
      setAgentPrompt('');
      setComposerError(null);
      setIsAutoFilled(false);
      setPreAutoFill(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAck = async (updateId: string) => {
    const feedback = feedbackMap[updateId] || 'Reviewed and cleared by leadership.';
    const targetEod = eodList.find((e) => e.updateId === updateId);
    setAckLoading(updateId);
    await ApiService.acknowledgeEod(updateId, feedback);

    addNotification({
      title: 'Blocker Resolved by Leadership',
      message: `CTO posted directive: "${feedback.slice(0, 80)}..."`,
      type: 'directive',
      actionUrl: '/app/standups',
      targetRoles: ['CTO', 'CEO', 'TEAM_LEAD'],
      targetEmails: targetEod ? [targetEod.internEmail] : undefined,
      targetNames: targetEod ? [targetEod.internName] : undefined,
    });

    await loadData();
    setAckLoading(null);
    confetti({ particleCount: 50, spread: 60, origin: { y: 0.5 } });
  };

  const handleCopyDigest = () => {
    const digest = eodList.slice(0, 5).map(e => (
      `**${e.internName}** (${new Date(e.timestamp).toLocaleDateString()}):\n` +
      `• Done: ${e.doneYesterday.replace(/\n/g, ' ')}\n` +
      `• Planned: ${e.plannedToday.replace(/\n/g, ' ')}\n` +
      (e.hasBlocker ? `• BLOCKER: ${e.blockers}\n` : '')
    )).join('\n---\n');

    navigator.clipboard.writeText(digest);
    setCopiedDigest(true);
    setTimeout(() => setCopiedDigest(false), 3000);
  };

  const handleNudgeMember = async (member: { name: string; email: string; role?: string }) => {
    addNotification({
      title: `Standup Reminder for ${member.name}`,
      message: `Leadership nudged ${member.name} (${member.email}) to submit today's EOD standup.`,
      type: 'nudge',
      actionUrl: '/app/standups',
      targetEmails: [member.email],
      targetNames: [member.name],
    });

    setNudgedMembers(prev => ({ ...prev, [member.email.toLowerCase()]: true }));
    const channelHint = `#${member.name.toLowerCase().split(' ')[0]}-standup`;
    const remote = await ApiService.dispatchSlackNudge({ name: member.name, email: member.email });
    const slackMessage = remote?.slack?.sent
      ? `Slack reminder delivered to ${channelHint} via ${remote.slack.via || 'webhook'} ✓`
      : `In-app nudge sent. Slack skipped: ${remote?.slack?.reason || 'Configure SLACK_WEBHOOK_URL in backend/.env'}`;

    setNudgeNotice({
      name: member.name,
      email: member.email,
      message: slackMessage,
    });
    confetti({ particleCount: 35, spread: 50, origin: { y: 0.2 } });
  };

  const handleSimulateCheckin = async (member: { name: string; email: string }) => {
    await ApiService.simulateStandup(member.email, member.name);
    addNotification({
      title: `Standup Submitted by ${member.name}`,
      message: `${member.name} submitted their daily EOD standup (+20 XP). Evaluated by Sentinel.`,
      type: 'standup',
      actionUrl: '/app/standups',
      targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
      targetEmails: [member.email],
      targetNames: [member.name],
    });

    confetti({ particleCount: 75, spread: 70, origin: { y: 0.5 } });
    setNudgeNotice(null);
    await loadData();
  };

  // Derived Metrics
  const activeBlockers = eodList.filter(e => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged'));
  const submittedUsers = new Set(eodList.map(e => e.internEmail.toLowerCase()));
  const adherenceRate = team.length > 0 ? Math.min(100, Math.round((submittedUsers.size / team.length) * 100)) : 0;
  const topStreak = team.length > 0 ? Math.max(...team.map(m => m.streakDays || 0)) : 0;
  const highVelocityCount = eodList.filter(
    e => !e.hasBlocker && /8\/10|9\/10|10\/10|high|exceptional|excellent/i.test(e.sentimentHealth || '')
  ).length;

  const filtered = eodList.filter(e => {
    if (filter === 'blockers' && (!e.hasBlocker || e.reviewStatus?.includes('Acknowledged'))) return false;
    if (filter === 'mine' && e.internEmail.toLowerCase() !== (user?.email || '').toLowerCase()) return false;
    if (selectedMemberFilter && e.internEmail.toLowerCase() !== selectedMemberFilter.toLowerCase()) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        e.internName.toLowerCase().includes(q) ||
        e.doneYesterday.toLowerCase().includes(q) ||
        e.blockers.toLowerCase().includes(q) ||
        e.plannedToday.toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (isLoading) {
    return <StandupsSkeleton />;
  }

  return (
    <div className="flex-1 flex flex-col min-h-full bg-[#FAFAFB] dark:bg-zinc-950">
      {/* ── Architectural Header & Unified Apple Telemetry Strip ── */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 px-6 sm:px-8 pt-7 pb-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Execution</span>
                <span className="text-zinc-300 dark:text-zinc-700 text-xs">/</span>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                  Daily Standups
                </span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-zinc-950 dark:text-white leading-tight">
                Engineering Standup &amp; Blocker Desk
              </h1>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
                Asynchronous daily check-ins, velocity sentiment tracking, and leadership blocker resolution directives.
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyDigest}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-all cursor-pointer shrink-0 self-start sm:self-auto shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
            >
              {copiedDigest ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-zinc-500" />}
              <span>{copiedDigest ? 'Digest Copied' : 'Copy Daily Digest'}</span>
            </button>
          </div>

          {/* 4-Cell Apple Hairline Metric Strip */}
          <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Check-In Adherence
                </span>
                <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {submittedUsers.size}/{team.length} submitted
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {adherenceRate}%
                </span>
                <span className="text-[11px] text-zinc-400">window closes 11:30 IST</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Active Blockers
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    activeBlockers.length > 0
                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeBlockers.length > 0 ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                  />
                  {activeBlockers.length > 0 ? 'CTO Review' : 'Clear'}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {activeBlockers.length}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {activeBlockers.length === 1 ? 'escalation active' : 'escalations active'}
                </span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  High Velocity Pulse
                </span>
                <Activity className="w-3.5 h-3.5 text-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {highVelocityCount}
                </span>
                <span className="text-[11px] text-zinc-400">updates on track</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Longest Streak
                </span>
                <Flame className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {topStreak}d
                </span>
                <span className="text-[11px] text-zinc-400">consecutive check-ins</span>
              </div>
            </div>
          </div>

          {/* Clean Member Check-In Pill Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
            <button
              type="button"
              onClick={() => setSelectedMemberFilter(null)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer shrink-0 ${
                selectedMemberFilter === null
                  ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 '
                  : 'bg-zinc-100 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              All ({eodList.length})
            </button>

            {team.map((member) => {
              const hasCheckedIn = submittedUsers.has(member.email.toLowerCase());
              const isSelected = selectedMemberFilter?.toLowerCase() === member.email.toLowerCase();
              const isNudged = !!nudgedMembers[member.email.toLowerCase()];
              const initials = member.name.split(' ').map(n => n[0]).join('').slice(0, 2);
              const isReviewer = member.role === 'CTO' || member.role === 'CEO' || member.email.includes('cto@');

              return (
                <div
                  key={member.email}
                  className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border text-xs whitespace-nowrap transition-all shrink-0 ${
                    isSelected
                      ? 'bg-zinc-950/5 dark:bg-white/10 border-zinc-900 dark:border-white text-zinc-950 dark:text-white'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedMemberFilter(isSelected ? null : member.email)}
                    className="inline-flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-100 cursor-pointer"
                    title={`Filter to ${member.name}'s standups`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold ${
                        hasCheckedIn
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {initials}
                    </span>
                    <span>{member.name.split(' ')[0]}</span>
                  </button>

                  {hasCheckedIn ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : isNudged ? (
                    <span className="text-[10px] font-medium text-zinc-400 px-1">Nudged</span>
                  ) : isReviewer ? (
                    <span className="text-[10px] text-zinc-400 font-medium px-1">CTO</span>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNudgeMember(member);
                      }}
                      title={`Send automated Slack standup reminder to ${member.name}`}
                      className="px-2 py-0.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-[10px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <BellRing className="w-2.5 h-2.5" />
                      <span>Nudge</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Main Content Canvas ── */}
      <div className="flex-1 px-6 sm:px-8 py-7">
        <div className="max-w-7xl mx-auto space-y-5">
          {/* Slack standup agent: schedule and today's status (same gate as the backend route) */}
          {(isHierarchyAccount(user) || PERMISSIONS.canManageSettings(user)) && <StandupAgentPanel />}

          {/* Nudge confirmation banner */}
          {nudgeNotice && (
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700  text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-semibold text-zinc-950 dark:text-white">
                    Slack Nudge Dispatched to {nudgeNotice.name}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    {nudgeNotice.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const member =
                      team.find(m => m.email.toLowerCase() === nudgeNotice.email.toLowerCase()) || {
                        name: nudgeNotice.name,
                        email: nudgeNotice.email,
                      };
                    handleSimulateCheckin(member as any);
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400 dark:text-amber-600" />
                  <span>Simulate {nudgeNotice.name.split(' ')[0]}&apos;s Check-in (+20 XP)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNudgeNotice(null)}
                  className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  aria-label="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Columns: Standup Feed Stream (No Heavy Double-Box Wrapper) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="inline-flex p-1 rounded-full bg-zinc-200/65 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 self-start">
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      filter === 'all'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                        : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    All Reports ({eodList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter('blockers')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                      filter === 'blockers'
                        ? 'bg-rose-600 text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                        : 'text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>Blockers ({activeBlockers.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilter('mine')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      filter === 'mine'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                        : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    My Updates
                  </button>
                </div>

                <div className="relative w-full sm:w-56">
                  <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search standups..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="w-full h-9 pl-9 pr-8 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-zinc-950/10 dark:focus:ring-white/10 focus:border-zinc-400"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Feed Cards */}
              <div className="space-y-3">
                {filtered.length === 0 ? (
                  selectedMemberFilter ? (
                    <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 py-12 px-6 text-center text-xs space-y-4">
                      <div className="w-11 h-11 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 flex items-center justify-center mx-auto">
                        <Clock className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                          {(team.find(m => m.email.toLowerCase() === selectedMemberFilter.toLowerCase())?.name || 'This team member')} hasn&apos;t checked in yet
                        </h3>
                        <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                          Standups are due by 11:30 AM IST. Dispatch a Slack reminder or simulate a test check-in.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const m = team.find(x => x.email.toLowerCase() === selectedMemberFilter.toLowerCase()) || { name: 'Engineer', email: selectedMemberFilter };
                            handleNudgeMember(m as any);
                          }}
                          className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>Dispatch Slack Nudge</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const m = team.find(x => x.email.toLowerCase() === selectedMemberFilter.toLowerCase()) || { name: 'Engineer', email: selectedMemberFilter };
                            handleSimulateCheckin(m as any);
                          }}
                          className="px-4 py-2 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          <span>Simulate Check-in (+20 XP)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedMemberFilter(null)}
                          className="px-3.5 py-2 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 text-xs font-medium cursor-pointer"
                        >
                          Show All
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-dashed border-zinc-200 dark:border-zinc-800 py-14 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                      <FileText className="w-7 h-7 text-zinc-300 dark:text-zinc-700" />
                      <p className="font-semibold text-zinc-700 dark:text-zinc-300">
                        No standup reports match this filter
                      </p>
                      <p>Try switching filter tabs or clearing your search query.</p>
                    </div>
                  )
                ) : (
                  filtered.map(eod => (
                    <StandupRow
                      key={eod.updateId}
                      eod={eod}
                      isExpanded={expandedId === eod.updateId}
                      onToggle={() => setExpandedId(expandedId === eod.updateId ? null : eod.updateId)}
                      feedbackValue={feedbackMap[eod.updateId] || ''}
                      onFeedbackChange={v => setFeedbackMap(m => ({ ...m, [eod.updateId]: v }))}
                      onAcknowledge={() => handleAck(eod.updateId)}
                      isAcknowledging={ackLoading === eod.updateId}
                      isExec={isExec}
                      verification={verificationMap[eod.updateId.toUpperCase()]}
                      isVerifying={verifyingStandupId === eod.updateId}
                      onVerify={() => void handleVerifyStandup(eod.updateId)}
                    />
                  ))
                )}
              </div>
            </div>

            {/* Right 5 Columns: Daily EOD Standup & GitHub PR Work Tracker */}
            <div className="lg:col-span-5 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.03)] space-y-4 lg:sticky lg:top-6">
              {/* Header & Live Tracker Sources */}
              <div className="pb-3.5 border-b border-zinc-100 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                    Daily EOD Standup
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                      isSynthesizing || isTranscribingAudio
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSynthesizing || isTranscribingAudio
                          ? 'bg-indigo-500 animate-ping'
                          : 'bg-emerald-500'
                      }`}
                    />
                    {isTranscribingAudio ? 'Listening' : isSynthesizing ? 'Drafting' : 'PR Tracker Live'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Trace GitHub PRs, branch commits &amp; sprint quests straight into your daily EOD update.
                </p>
              </div>

              {/* Connected Telemetry Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {githubStatus?.connected ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                    <GitPullRequest className="w-3 h-3" />
                    <span>GitHub @{githubStatus.githubLogin}</span>
                  </span>
                ) : githubStatus?.oauthReady ? (
                  <a
                    href={ApiService.getGitHubOAuthUrl(user?.email, '/app/standups')}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold transition-colors"
                  >
                    <span>Connect GitHub PR Sync &rarr;</span>
                  </a>
                ) : (
                  <Link
                    to="/app/settings"
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold transition-colors"
                  >
                    <span>Connect GitHub PR Sync &rarr;</span>
                  </Link>
                )}

                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[10px] font-medium">
                  <GitPullRequest className="w-2.5 h-2.5 text-indigo-500" />
                  <span>{trackedPrs.length} Tracked PRs</span>
                </span>

                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[10px] font-medium">
                  <Zap className="w-2.5 h-2.5 text-amber-500" />
                  <span>{tasks.length} Quests</span>
                </span>
              </div>

              {/* Quick Input & Voice / PR Auto-Draft Bar */}
              <div className="rounded-2xl bg-zinc-50/90 dark:bg-zinc-950/75 border border-zinc-200/80 dark:border-zinc-800 p-3 space-y-2.5">
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioFileUpload}
                  className="hidden"
                />
                <textarea
                  rows={2}
                  value={agentPrompt}
                  onChange={(e) => setAgentPrompt(e.target.value)}
                  placeholder="Optional: drop a quick note or record voice, or auto-draft from tracked PRs & tasks..."
                  className="w-full bg-transparent text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none resize-none leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-200/70 dark:border-zinc-800/80">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleToggleVoiceRecord}
                      disabled={isTranscribingAudio || isSynthesizing}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 ${
                        isRecordingAudio
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:border-zinc-300'
                      }`}
                      title="Record voice note — auto-transcribes & drafts standup"
                    >
                      {isRecordingAudio ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3 h-3 text-rose-500" />}
                      <span>{isRecordingAudio ? 'Stop & Draft' : isTranscribingAudio ? 'Transcribing...' : 'Voice'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      disabled={isTranscribingAudio || isRecordingAudio || isSynthesizing}
                      className="p-1.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 text-zinc-500 dark:text-zinc-300 hover:text-zinc-800 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      title="Upload audio clip"
                    >
                      <Upload className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1.5">
                    {isAutoFilled && (
                      <button
                        type="button"
                        onClick={handleAutoFillFromTasks}
                        disabled={isSynthesizing}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                        title="Revert drafted fields"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isSynthesizing || isTranscribingAudio}
                      onClick={() => void runAgentSynthesis()}
                      className="px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer disabled:opacity-60"
                    >
                      {isSynthesizing ? (
                        <QuestoLoader size="xs" tone="white" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>{isSynthesizing ? 'Syncing...' : isAutoFilled ? 'Re-Sync PRs & Tasks' : 'Auto-Draft from Tracker'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Live GitHub PR & Work Tracker Suggestions */}
              {(() => {
                const loginLower = (githubStatus?.githubLogin || '').toLowerCase();
                const userEmailLower = (user?.email || '').toLowerCase();
                const userFirst = (user?.name || '').split(' ')[0]?.toLowerCase() || '';

                const myTasks = tasks.filter(
                  (t) =>
                    (userEmailLower && (t.assigneeEmail || '').toLowerCase() === userEmailLower) ||
                    (userFirst && (t.assignee || '').toLowerCase().includes(userFirst))
                );
                const scopedTasks = (myTasks.length > 0 ? myTasks : tasks).slice(0, 4);

                const matchedPrs = trackedPrs.filter(
                  (pr) =>
                    (loginLower && pr.authorLogin.toLowerCase() === loginLower) ||
                    (userFirst && pr.authorLogin.toLowerCase().includes(userFirst)) ||
                    scopedTasks.some((t) => pr.linkedTaskId && t.taskId === pr.linkedTaskId)
                );
                const visiblePrs = (matchedPrs.length > 0 ? matchedPrs : trackedPrs).slice(0, 4);

                if (visiblePrs.length === 0 && scopedTasks.length === 0) return null;

                return (
                  <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                        <GitPullRequest className="w-3 h-3 text-indigo-500" />
                        <span>Tracked PR &amp; Work Suggestions</span>
                      </span>
                      <span className="text-[10px] text-zinc-400">
                        Click to add
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                      {visiblePrs.map((pr) => {
                        const prLine = `• ${pr.state === 'merged' ? 'Merged' : `[${pr.state}]`} PR #${pr.prNumber}: ${pr.title}${pr.linkedTaskId ? ` (${pr.linkedTaskId})` : ''}`;
                        const targetBucket: 'tasks' | 'tomorrow' =
                          pr.state === 'merged' || pr.state === 'approved' ? 'tasks' : 'tasks';
                        return (
                          <div
                            key={pr.id}
                            className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/75 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${
                                    pr.state === 'merged'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : pr.state === 'in_review' || pr.state === 'approved'
                                      ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                      : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                  }`}
                                >
                                  PR #{pr.prNumber} · {pr.state}
                                </span>
                                {pr.linkedTaskId && (
                                  <span className="font-mono text-[9.5px] text-zinc-400">{pr.linkedTaskId}</span>
                                )}
                              </div>
                              <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate mt-0.5">
                                {pr.title}
                              </p>
                              <p className="text-[10px] font-mono text-zinc-400 truncate">
                                {pr.repo} · {pr.branch}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {pr.url && (
                                <a
                                  href={pr.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open PR on GitHub"
                                  className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => applyTrackedSuggestion(prLine, targetBucket)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/20 text-zinc-700 hover:text-indigo-700 dark:text-zinc-200 text-[10px] font-semibold cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>Shipped</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {scopedTasks.map((task) => {
                        const linkedPr = trackedPrs.find(
                          (p) =>
                            (p.linkedTaskId && p.linkedTaskId === task.taskId) ||
                            (task.repo && p.repo.toLowerCase() === task.repo.toLowerCase())
                        );
                        const prTag = linkedPr ? ` [PR #${linkedPr.prNumber}]` : task.repo ? ` [${task.repo}]` : '';
                        const line = `• ${task.title} (${task.taskId})${prTag}`;
                        const isDone = task.status === 'Done' || task.status === 'In Review';
                        const externalHref =
                          linkedPr?.url || (task.repo && /^[\w.-]+\/[\w.-]+$/.test(task.repo) ? `https://github.com/${task.repo}` : '');
                        return (
                          <div
                            key={task.taskId}
                            className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/75 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[9.5px] font-semibold text-indigo-600 dark:text-indigo-400">
                                  {task.taskId}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                    task.status === 'Done'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : task.status === 'In Review'
                                      ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                  }`}
                                >
                                  {task.status}
                                </span>
                                {linkedPr && (
                                  <span className="font-mono text-[9.5px] text-zinc-400">
                                    PR #{linkedPr.prNumber} ({linkedPr.state})
                                  </span>
                                )}
                              </div>
                              <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate mt-0.5">
                                {task.title}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {externalHref && (
                                <a
                                  href={externalHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={linkedPr ? 'Open linked PR on GitHub' : 'Open task repository on GitHub'}
                                  className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => applyTrackedSuggestion(line, isDone ? 'tasks' : 'tomorrow')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/20 text-zinc-700 hover:text-indigo-700 dark:text-zinc-200 text-[10px] font-semibold cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>{isDone ? 'Shipped' : 'Focus'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {(audioError || composerError) && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                  <span>{composerError || audioError}</span>
                  <button
                    type="button"
                    onClick={() => { setAudioError(null); setComposerError(null); }}
                    className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Structured Editable Standup Cards */}
              <form noValidate onSubmit={handleSubmit} className="space-y-3">
                <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-3 space-y-1.5 focus-within:border-indigo-400 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      01 · Shipped Today
                    </label>
                    <div className="flex items-center gap-1.5">
                      {isAutoFilled && form.tasks && (
                        <span className="text-[9.5px] font-medium px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                          Tracked Draft
                        </span>
                      )}
                      <VoiceMicButton
                        promptHint="Engineering tasks and PRs shipped today."
                        onTranscript={(t) => {
                          if (composerError) setComposerError(null);
                          setForm((f) => ({ ...f, tasks: f.tasks.trim() ? `${f.tasks.trim()}\n${t}` : t }));
                        }}
                      />
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={form.tasks}
                    onChange={e => {
                      if (composerError) setComposerError(null);
                      setForm(f => ({ ...f, tasks: e.target.value }));
                    }}
                    placeholder="Merged PRs, branches & closed quests appear here..."
                    className="w-full bg-transparent text-xs text-zinc-900 dark:text-zinc-100 leading-relaxed outline-none placeholder:text-zinc-400 resize-none"
                  />
                </div>

                <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-3 space-y-1.5 focus-within:border-indigo-400 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      02 · Next Execution Focus
                    </label>
                    <div className="flex items-center gap-1.5">
                      {isAutoFilled && form.tomorrow && (
                        <span className="text-[9.5px] font-medium px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                          Queue Synced
                        </span>
                      )}
                      <VoiceMicButton
                        promptHint="Engineering priorities planned for tomorrow."
                        onTranscript={(t) =>
                          setForm((f) => ({ ...f, tomorrow: f.tomorrow.trim() ? `${f.tomorrow.trim()}\n${t}` : t }))
                        }
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={form.tomorrow}
                    onChange={e => setForm(f => ({ ...f, tomorrow: e.target.value }))}
                    placeholder="Top priorities & upcoming PRs..."
                    className="w-full bg-transparent text-xs text-zinc-900 dark:text-zinc-100 leading-relaxed outline-none placeholder:text-zinc-400 resize-none"
                  />
                </div>

                <div
                  className={`rounded-xl border p-3 space-y-1.5 transition-colors ${
                    form.isHardBlocker
                      ? 'bg-rose-50/40 dark:bg-rose-500/10 border-rose-300 dark:border-rose-500/40'
                      : 'bg-white dark:bg-zinc-950/60 border-zinc-200/80 dark:border-zinc-800 focus-within:border-indigo-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      03 · Blocker &amp; Risk Radar
                    </label>
                    <div className="flex items-center gap-1.5">
                      <VoiceMicButton
                        promptHint="Engineering blockers or dependencies requiring CTO unblocking."
                        onTranscript={(t) =>
                          setForm((f) => ({ ...f, blockers: f.blockers.trim() ? `${f.blockers.trim()}\n${t}` : t }))
                        }
                      />
                      <button
                        type="button"
                        onClick={() => setForm(f => ({ ...f, isHardBlocker: !f.isHardBlocker }))}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                        form.isHardBlocker
                          ? 'bg-rose-600 text-white'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400'
                      }`}
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      <span>{form.isHardBlocker ? 'P0 Escalation Active' : 'Flag P0 Blocker'}</span>
                    </button>
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={form.blockers}
                    onChange={e => setForm(f => ({ ...f, blockers: e.target.value }))}
                    placeholder="None — or describe dependencies for automatic CTO escalation..."
                    className="w-full bg-transparent text-xs text-zinc-900 dark:text-zinc-100 leading-relaxed outline-none placeholder:text-zinc-400 resize-none"
                  />
                </div>

                {/* Auto-Inferred Velocity Pulse */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Velocity Signal
                    </label>
                    {isAutoFilled && (
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium">
                        Auto-inferred
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    {[
                      { id: 'High Velocity', label: 'High Velocity', icon: TrendingUp, tone: 'text-emerald-500' },
                      { id: 'On Track', label: 'Solid Progress', icon: CheckCircle2, tone: 'text-indigo-500' },
                      { id: 'Blocked', label: 'Blocked / Stalled', icon: AlertTriangle, tone: 'text-rose-500' },
                      { id: 'Overloaded', label: 'High Friction', icon: Flame, tone: 'text-amber-500' },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = form.sentiment === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setForm(f => ({ ...f, sentiment: opt.id }))}
                          className={`py-2 px-3 rounded-xl text-left text-[11px] font-medium border flex items-center gap-2 transition-all cursor-pointer ${
                            active
                              ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white '
                              : 'bg-zinc-50/75 dark:bg-zinc-950 border-zinc-200/80 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-current' : opt.tone}`} />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || isSynthesizing}
                  className="w-full py-2.5 px-4 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold text-xs transition-all flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Dispatching to Sentinel...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Approve &amp; Dispatch Standup</span>
                      <span className="px-2 py-0.5 rounded-full bg-white/15 dark:bg-zinc-900/15 text-[10px] font-mono">
                        +20 XP
                      </span>
                    </>
                  )}
                </button>
              </form>

              {lastResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Standup Verified &amp; Logged (+20 XP)</span>
                    <p className="text-[11px] mt-0.5 opacity-90">
                      {lastResult.message || 'Sentinel evaluated report and updated delivery radar.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
