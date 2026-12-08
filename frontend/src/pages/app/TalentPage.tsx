/**
 * Questo — Talent Acquisition Pipeline
 * Design: Apple × Airbnb × Greenhouse ATS Pipeline
 * 5-stage recruiting funnel, calendar date filtering, relevant sorting, & dossier scoring
 */
import React, { useState, useEffect, useRef, useMemo } from 'react';
import confetti from 'canvas-confetti';
import {
  UserPlus, Search, Mail, Phone, Briefcase, Award,
  Clock, CheckCircle2, XCircle, ChevronRight,
  Users, Target, ArrowUpRight, LayoutGrid, List, ExternalLink,
  Filter, Star, AlertCircle, AlertTriangle, Sparkles,
  Upload, FileText, X, ChevronDown, MapPin,
  Copy, Check, RotateCcw, ShieldCheck, ArrowUpDown, Calendar, ArrowRight,
  Pencil, GripVertical, GitPullRequest, Play, Globe, Plus
} from 'lucide-react';
import { QuestoLoader } from '../../components/ui/Loading';
import { ApiService, ApplicantItem, ApplicantStage, CandidateLink, CandidateScreeningResult, ParsedResumeResult, TrialScorecardResponse } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { PERMISSIONS } from '../../lib/permissions';
import { sanitizeHttpUrl } from '../../lib/url';
import { DateRangePicker } from '../../components/ui/DatePicker';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';

/* ─── 5-Stage ATS Pipeline Model ──────────────────────────── */
type ViewMode = 'pipeline' | 'table';
type SortOption = 'newest' | 'oldest' | 'stage' | 'skills' | 'name';

const PIPELINE_STAGES: ReadonlyArray<{
  id: ApplicantStage;
  label: string;
  shortLabel: string;
  dotColor: string;
  pillClass: string;
  emptyLabel: string;
}> = [
  {
    id: 'Application Received',
    label: 'Application Received',
    shortLabel: 'Received',
    dotColor: 'bg-sky-500',
    pillClass: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    emptyLabel: 'No newly received applications',
  },
  {
    id: 'Application Reviewed',
    label: 'Application Reviewed',
    shortLabel: 'Reviewed',
    dotColor: 'bg-indigo-500',
    pillClass: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
    emptyLabel: 'No screened applications yet',
  },
  {
    id: 'Under Review',
    label: 'Under Review',
    shortLabel: 'Under Review',
    dotColor: 'bg-amber-400',
    pillClass: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    emptyLabel: 'No candidates in interview loop',
  },
  {
    id: 'Offer Extended',
    label: 'Offer Extended',
    shortLabel: 'Offer Extended',
    dotColor: 'bg-emerald-500',
    pillClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    emptyLabel: 'No offers extended yet',
  },
  {
    id: 'Rejected',
    label: 'Rejected',
    shortLabel: 'Rejected',
    dotColor: 'bg-rose-500',
    pillClass: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
    emptyLabel: 'No rejected candidates',
  },
  {
    id: 'Archived',
    label: 'Archived',
    shortLabel: 'Archived',
    dotColor: 'bg-zinc-400',
    pillClass: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
    emptyLabel: 'No archived candidates',
  },
];

const STAGE_INDEX_MAP: Record<ApplicantStage, number> = {
  'Application Received': 0,
  'Application Reviewed': 1,
  'Under Review': 2,
  'Offer Extended': 3,
  'Rejected': 4,
  'Archived': 5,
};

const normalizeApplicantStage = (decision?: string): ApplicantStage => {
  if (decision === 'Application Received') return 'Application Received';
  if (decision === 'Application Reviewed') return 'Application Reviewed';
  if (decision === 'Under Review' || decision === 'Pending') return 'Under Review';
  if (decision === 'Offer Extended' || decision === 'Selected') return 'Offer Extended';
  if (decision === 'Rejected') return 'Rejected';
  if (decision === 'Archived') return 'Archived';
  return 'Application Received';
};

const getNextStage = (stage: ApplicantStage): ApplicantStage | null => {
  if (stage === 'Application Received') return 'Application Reviewed';
  if (stage === 'Application Reviewed') return 'Under Review';
  if (stage === 'Under Review') return 'Offer Extended';
  return null;
};

const getStageMeta = (stage: ApplicantStage) =>
  PIPELINE_STAGES.find((s) => s.id === stage) || PIPELINE_STAGES[0];

const getIsoDateOnly = (timestamp?: string): string => {
  if (!timestamp) return '';
  const match = String(timestamp).match(/\d{4}-\d{2}-\d{2}/);
  if (match) return match[0];
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const formatAppliedDate = (timestamp?: string): string => {
  if (!timestamp) return '—';
  const d = new Date(timestamp.includes(' ') ? timestamp.replace(' ', 'T') : timestamp);
  if (Number.isNaN(d.getTime())) return getIsoDateOnly(timestamp) || '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/* ─── Subtle deterministic human avatar tones ────────────── */
const AVATAR_TONES = [
  'bg-indigo-50 text-indigo-700 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/25',
  'bg-rose-50 text-rose-700 ring-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/25',
  'bg-amber-50 text-amber-800 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25',
  'bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25',
  'bg-sky-50 text-sky-700 ring-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/25',
];

const getAvatarTone = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
};

/* ─── Stage column header ─────────────────────────────────── */
const StageHeader: React.FC<{
  label: string;
  count: number;
  meta?: string;
  dotColor: string;
}> = ({ label, count, meta, dotColor }) => (
  <div className="px-1.5 pt-1 pb-3 flex items-center justify-between gap-2">
    <div className="flex items-center gap-2 min-w-0">
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
      <h2 className="text-[12.5px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 truncate">
        {label}
      </h2>
      <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-[10.5px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300 shadow-[0_1px_1px_rgba(0,0,0,0.02)] shrink-0">
        {count}
      </span>
    </div>
    {meta && (
      <span className="text-[10.5px] font-medium text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0">
        {meta}
      </span>
    )}
  </div>
);

/* ─── Candidate card (Apple × Airbnb Tactile Card) ────────── */
const CandidateCard: React.FC<{
  applicant: ApplicantItem;
  canDecide: boolean;
  isDragging?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onClick: () => void;
  onAdvanceStage?: (nextStage: ApplicantStage) => void;
  onSaveNote: (note: string) => Promise<void> | void;
}> = ({ applicant, canDecide, isDragging = false, onDragStart, onDragEnd, onClick, onAdvanceStage, onSaveNote }) => {
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(applicant.feedback || '');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    if (!editingNote) setNoteDraft(applicant.feedback || '');
  }, [applicant.feedback, editingNote]);

  const submitInlineNote = async (e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    const cleaned = noteDraft.trim();
    setSavingNote(true);
    try {
      await onSaveNote(cleaned);
      setEditingNote(false);
    } finally {
      setSavingNote(false);
    }
  };

  const initials = applicant.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const parsedTime = new Date(applicant.timestamp).getTime();
  const daysAgo = Number.isNaN(parsedTime) ? 0 : Math.max(0, Math.floor((Date.now() - parsedTime) / 86400000));
  const skillTags = (applicant.skills || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const avatarTone = getAvatarTone(applicant.email || applicant.name);
  const stage = normalizeApplicantStage(applicant.decision);
  const stageMeta = getStageMeta(stage);
  const nextStage = getNextStage(stage);
  const appliedShort = formatAppliedDate(applicant.timestamp);

  return (
    <div
      draggable={canDecide && !editingNote}
      onDragStart={(e) => {
        if (!canDecide || editingNote) return;
        e.dataTransfer.setData('text/plain', applicant.appId);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart?.(e);
      }}
      onDragEnd={() => onDragEnd?.()}
      onClick={onClick}
      className={`bg-white dark:bg-zinc-900 rounded-2xl border transition-all duration-200 group p-4 space-y-3 ${
        canDecide && !editingNote ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      } ${
        isDragging
          ? 'opacity-45 scale-[0.98] border-indigo-400 ring-2 ring-indigo-500/25 shadow-lg'
          : 'border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-[0_12px_28px_-14px_rgba(0,0,0,0.14)] hover:-translate-y-[1px]'
      }`}
    >
      {/* Identity Header */}
      <div className="flex items-start gap-3">
        <div className={`w-9 h-9 rounded-full ring-1 flex items-center justify-center text-[11px] font-semibold tracking-tight shrink-0 ${avatarTone}`}>
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-zinc-950 dark:text-white leading-snug truncate">
              {applicant.name}
            </p>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] font-mono text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity">
                {applicant.appId}
              </span>
              {canDecide && (
                <GripVertical className="w-3.5 h-3.5 text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 transition-colors" />
              )}
            </div>
          </div>
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
            {applicant.email}
          </p>
        </div>
      </div>

      {/* Role + Applied Date Chip + Trial Badge */}
      <div className="flex items-center justify-between gap-2 text-[11.5px]">
        <div className="flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300 min-w-0">
          <Briefcase className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="truncate">{applicant.role}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {applicant.feedback?.includes('[Trial Active') && (
            <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
              Trial Active
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700/70 text-[10px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
            {appliedShort}
          </span>
        </div>
      </div>

      {/* Skills */}
      {skillTags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {skillTags.slice(0, 3).map(s => (
            <span
              key={s}
              className="px-2 py-0.5 bg-zinc-100/85 dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300 rounded-full text-[10.5px] font-medium"
            >
              {s}
            </span>
          ))}
          {skillTags.length > 3 && (
            <span className="px-2 py-0.5 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-400 rounded-full text-[10.5px] font-medium tabular-nums">
              +{skillTags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* Inline Notes Field (View / Add / Edit right inside the card) */}
      <div onClick={(e) => e.stopPropagation()} className="cursor-default">
        {editingNote ? (
          <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-700 p-2 space-y-2">
            <textarea
              autoFocus
              rows={2}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setNoteDraft(applicant.feedback || '');
                  setEditingNote(false);
                } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void submitInlineNote(e);
                }
              }}
              placeholder="Add recruiter or screening notes..."
              className="w-full bg-transparent text-[11px] leading-relaxed text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 outline-none resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-400">⌘+Enter to save</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setNoteDraft(applicant.feedback || '');
                    setEditingNote(false);
                  }}
                  className="px-2 py-0.5 rounded-full text-[10.5px] font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={(e) => void submitInlineNote(e)}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white text-[10.5px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-2.5 h-2.5" />
                  <span>{savingNote ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : applicant.feedback ? (
          <div className="group/note flex items-start justify-between gap-2 border-l-2 border-zinc-200 dark:border-zinc-700 pl-2.5">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed flex-1">
              {applicant.feedback}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setNoteDraft(applicant.feedback || '');
                setEditingNote(true);
              }}
              title="Edit candidate note"
              className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 opacity-0 group-hover:opacity-100 group-hover/note:opacity-100 transition-opacity cursor-pointer shrink-0"
              aria-label="Edit note"
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNoteDraft('');
              setEditingNote(true);
            }}
            className="w-full py-1.5 px-2.5 rounded-xl border border-dashed border-zinc-200/90 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-950/40 text-left text-[11px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Pencil className="w-3 h-3 shrink-0 opacity-75" />
            <span>Add note...</span>
          </button>
        )}
      </div>

      {/* Interactive Footer */}
      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-zinc-100/90 dark:border-zinc-800/80">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-400 tabular-nums shrink-0">
            <span className={`w-1.5 h-1.5 rounded-full ${stageMeta.dotColor}`} />
            <span>{daysAgo === 0 ? 'Today' : `${daysAgo}d`}</span>
          </span>
          {sanitizeHttpUrl(applicant.resumeUrl) && (
            <a
              href={sanitizeHttpUrl(applicant.resumeUrl)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={e => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors"
            >
              <ExternalLink className="w-2.5 h-2.5" />
              <span>Resume</span>
            </a>
          )}
          {sanitizeHttpUrl(applicant.githubUrl) && (
            <a
              href={sanitizeHttpUrl(applicant.githubUrl)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={e => e.stopPropagation()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium text-zinc-600 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors"
            >
              <GitPullRequest className="w-2.5 h-2.5" />
              <span>GitHub</span>
            </a>
          )}
        </div>

        {canDecide && nextStage && onAdvanceStage ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdvanceStage(nextStage);
            }}
            title={`Move to ${nextStage}`}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-[10px] font-semibold transition-all cursor-pointer shrink-0 opacity-90 group-hover:opacity-100"
          >
            <span>{getStageMeta(nextStage).shortLabel}</span>
            <ArrowRight className="w-2.5 h-2.5" />
          </button>
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-zinc-300 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 transition-colors shrink-0" />
        )}
      </div>
    </div>
  );
};

const PRESET_ROLES = [
  'AI Systems Engineering Intern',
  'Full-Stack Engineering Intern',
  'Data & Infrastructure Intern',
  'Product Design Intern',
  'Software Engineer',
  'Senior Backend Engineer',
];

/* ─── Main Component ─────────────────────────────────────── */
export const TalentPage: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const canDecide = PERMISSIONS.canMakeHiringDecisions(user);

  const [applicants, setApplicants] = useState<ApplicantItem[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('pipeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedApplicant, setSelectedApplicant] = useState<ApplicantItem | null>(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [roleFilter, setRoleFilter] = useState('All');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [screeningResult, setScreeningResult] = useState<CandidateScreeningResult | null>(null);
  const [screeningCache, setScreeningCache] = useState<Record<string, CandidateScreeningResult>>({});
  const [screeningLoading, setScreeningLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [draggedAppId, setDraggedAppId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<ApplicantStage | null>(null);
  const [trialGithubHandle, setTrialGithubHandle] = useState('');
  const [trialLoading, setTrialLoading] = useState(false);
  const [trialScorecard, setTrialScorecard] = useState<TrialScorecardResponse['scorecard'] | null>(null);
  const [isAddingCandidate, setIsAddingCandidate] = useState(false);

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS context; ignore cleanly
    }
  };

  useEffect(() => {
    if (!selectedApplicant) {
      setScreeningResult(null);
      setTrialScorecard(null);
      setTrialGithubHandle('');
      return;
    }
    let cancelled = false;
    setScreeningResult(screeningCache[selectedApplicant.appId] || null);
    const match = selectedApplicant.feedback?.match(/GitHub:\s*@([A-Za-z0-9-]+)/i);
    const extractedHandle = match?.[1] || '';
    setTrialGithubHandle(extractedHandle);
    ApiService.getTrialScorecard({
      email: selectedApplicant.email,
      name: selectedApplicant.name,
      githubLogin: extractedHandle,
    }).then((res) => {
      if (!cancelled) setTrialScorecard(res.scorecard);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedApplicant?.appId]);

  const handleStartTrial = async () => {
    if (!selectedApplicant) return;
    setTrialLoading(true);
    try {
      const res = await ApiService.startCandidateTrial(selectedApplicant.appId, trialGithubHandle);
      if (res.success) {
        if (res.updatedFeedback) {
          setSelectedApplicant((prev) => (prev ? { ...prev, feedback: res.updatedFeedback } : null));
        }
        const refreshed = await ApiService.getTrialScorecard({
          email: selectedApplicant.email,
          name: selectedApplicant.name,
          githubLogin: trialGithubHandle,
        });
        setTrialScorecard(refreshed.scorecard);
        addNotification({
          title: `🧪 3-Day Trial Started: ${selectedApplicant.name}`,
          message: `Provisioned 2 Work-Sample Trial Quests in Tasks Board (${trialGithubHandle ? `@${trialGithubHandle.replace(/^@/, '')}` : selectedApplicant.email}).`,
          type: 'directive',
          actionUrl: '/app/tasks',
          targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        });
        await load();
      }
    } finally {
      setTrialLoading(false);
    }
  };

  const handleScreenCandidate = async () => {
    if (!selectedApplicant) return;
    setScreeningLoading(true);
    try {
      const res = await ApiService.screenCandidate({
        name: selectedApplicant.name,
        role: selectedApplicant.role,
        skills: selectedApplicant.skills,
        feedback: selectedApplicant.feedback,
      });
      setScreeningResult(res);
      setScreeningCache((prev) => ({ ...prev, [selectedApplicant.appId]: res }));
    } finally {
      setScreeningLoading(false);
    }
  };

  const [form, setForm] = useState({
    name: '',
    email: '',
    role: 'Full-Stack Engineering Intern',
    resumeUrl: '',
    githubUrl: '',
    notes: '',
  });
  const [otherLinks, setOtherLinks] = useState<CandidateLink[]>([]);
  const [skillTags, setSkillTags] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [isCustomRole, setIsCustomRole] = useState(false);

  // Resume Parser State
  const resumeInputRef = useRef<HTMLInputElement | null>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [parsingResume, setParsingResume] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedMeta, setParsedMeta] = useState<{ fileName: string; info: ParsedResumeResult } | null>(null);
  const [showPasteResume, setShowPasteResume] = useState(false);
  const [rawResumeText, setRawResumeText] = useState('');

  useEffect(() => { load(); }, []);

  // Gracefully auto-expand Candidate Highlights textarea as text grows or resume fills it
  useEffect(() => {
    const el = notesTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 68), 240);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 240 ? 'auto' : 'hidden';
  }, [form.notes, showAddModal, parsedMeta]);

  const normalizeProfileUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  };

  const load = async () => {
    setApplicants(await ApiService.getApplicants());
  };

  const resetAddForm = () => {
    setForm({
      name: '',
      email: '',
      role: 'Full-Stack Engineering Intern',
      resumeUrl: '',
      githubUrl: '',
      notes: '',
    });
    setOtherLinks([]);
    setSkillTags([]);
    setSkillInput('');
    setIsCustomRole(false);
    setParseError(null);
    setParsedMeta(null);
    setShowPasteResume(false);
    setRawResumeText('');
  };

  const applyParsedResume = (parsed: ParsedResumeResult, fileName: string) => {
    const matchedPreset = PRESET_ROLES.find(
      (r) => r.toLowerCase() === (parsed.role || '').toLowerCase()
    );
    setIsCustomRole(Boolean(parsed.role && !matchedPreset));
    setForm((f) => ({
      name: parsed.name || f.name,
      email: parsed.email || f.email,
      role: matchedPreset || parsed.role || f.role,
      resumeUrl: parsed.resumeUrl ? normalizeProfileUrl(parsed.resumeUrl) : f.resumeUrl,
      githubUrl: parsed.githubUrl ? normalizeProfileUrl(parsed.githubUrl) : f.githubUrl,
      notes: parsed.summary || f.notes,
    }));
    if (Array.isArray(parsed.otherLinks)) {
      setOtherLinks(
        parsed.otherLinks
          .filter((l) => l && l.url)
          .map((l) => ({
            url: normalizeProfileUrl(l.url),
            label: l.label || 'External Link',
            description: l.description || 'Additional link referenced in resume',
          }))
      );
    }
    if (Array.isArray(parsed.skills) && parsed.skills.length > 0) {
      setSkillTags(parsed.skills);
    }
    setParsedMeta({ fileName, info: parsed });
    setShowPasteResume(false);
  };

  const handleResumeFile = async (file: File) => {
    setParsingResume(true);
    setParseError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file'));
        reader.readAsDataURL(file);
      });
      const parsed = await ApiService.parseResume({
        fileBase64: base64,
        fileName: file.name,
        mimeType: file.type,
      });
      applyParsedResume(parsed, file.name);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to parse resume file.');
    } finally {
      setParsingResume(false);
    }
  };

  const handleParseRawText = async () => {
    if (!rawResumeText.trim()) return;
    setParsingResume(true);
    setParseError(null);
    try {
      const parsed = await ApiService.parseResume({ rawText: rawResumeText });
      applyParsedResume(parsed, 'Pasted Resume');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to parse resume text.');
    } finally {
      setParsingResume(false);
    }
  };

  const commitSkillInput = () => {
    const parts = skillInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !skillTags.some((t) => t.toLowerCase() === s.toLowerCase()));
    if (parts.length > 0) {
      setSkillTags((prev) => [...prev, ...parts].slice(0, 24));
    }
    setSkillInput('');
  };

  const handleDecision = async (decision: ApplicantStage, targetApp?: ApplicantItem, noteOverride?: string) => {
    const target = targetApp || selectedApplicant;
    if (!target) return;
    setDecisionLoading(true);
    const nextNote = noteOverride !== undefined ? noteOverride : (feedbackNote || target.feedback || '');
    setApplicants((prev) =>
      prev.map((a) =>
        a.appId === target.appId ? { ...a, decision, feedback: nextNote } : a
      )
    );
    await ApiService.decideApplicant(target.appId, decision, nextNote);
    if (decision === 'Offer Extended') confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    if (!targetApp) {
      setSelectedApplicant(null);
      setFeedbackNote('');
    }
    await load();
    setDecisionLoading(false);
  };

  const handleSaveCardNote = async (target: ApplicantItem, note: string) => {
    const currentStage = normalizeApplicantStage(target.decision);
    setApplicants((prev) =>
      prev.map((a) => (a.appId === target.appId ? { ...a, feedback: note } : a))
    );
    await ApiService.decideApplicant(target.appId, currentStage, note);
    await load();
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || isAddingCandidate) return;
    setIsAddingCandidate(true);
    try {
      const finalSkills = [
        ...skillTags,
        ...skillInput.split(',').map((s) => s.trim()).filter(Boolean),
      ];
      const uniqueSkills = Array.from(new Set(finalSkills)).join(', ');

      const cleanedOtherLinks = otherLinks
        .filter((l) => l.url.trim())
        .map((l) => ({
          url: normalizeProfileUrl(l.url),
          label: l.label.trim() || 'External Link',
          description: l.description.trim() || 'Additional candidate profile or project link',
        }));

      await ApiService.submitApplication({
        name: form.name.trim(),
        email: form.email.trim(),
        role: form.role.trim() || 'Full-Stack Engineering Intern',
        skills: uniqueSkills,
        resumeUrl: normalizeProfileUrl(form.resumeUrl),
        githubUrl: normalizeProfileUrl(form.githubUrl),
        otherLinks: cleanedOtherLinks,
        decision: 'Application Received',
        feedback: form.notes.trim(),
      });
      addNotification({
        title: `👤 Candidate Added: ${form.name.trim()}`,
        message: `${form.role.trim()} entered Application Received stage${parsedMeta ? ' (parsed via Resume AI)' : ''}.`,
        type: 'directive',
        actionUrl: '/app/talent',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
      });
      setShowAddModal(false);
      resetAddForm();
      await load();
    } finally {
      setIsAddingCandidate(false);
    }
  };

  const roles = ['All', ...Array.from(new Set(applicants.map(a => a.role)))];

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = applicants.filter((a) => {
      const matchSearch =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        (a.skills || '').toLowerCase().includes(q) ||
        a.appId.toLowerCase().includes(q);
      const matchRole = roleFilter === 'All' || a.role === roleFilter;
      const appDate = getIsoDateOnly(a.timestamp);
      const matchFrom = !dateFrom || (appDate && appDate >= dateFrom);
      const matchTo = !dateTo || (appDate && appDate <= dateTo);
      return matchSearch && matchRole && matchFrom && matchTo;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      }
      if (sortBy === 'stage') {
        const diff =
          STAGE_INDEX_MAP[normalizeApplicantStage(a.decision)] -
          STAGE_INDEX_MAP[normalizeApplicantStage(b.decision)];
        return diff !== 0
          ? diff
          : new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
      }
      if (sortBy === 'skills') {
        const countSkills = (s?: string) => (s || '').split(',').map((x) => x.trim()).filter(Boolean).length;
        return countSkills(b.skills) - countSkills(a.skills);
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      // default 'newest'
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }, [applicants, searchQuery, roleFilter, dateFrom, dateTo, sortBy]);

  const stageBuckets = useMemo(() => {
    const buckets: Record<ApplicantStage, ApplicantItem[]> = {
      'Application Received': [],
      'Application Reviewed': [],
      'Under Review': [],
      'Offer Extended': [],
      'Rejected': [],
      'Archived': [],
    };
    filtered.forEach((a) => {
      buckets[normalizeApplicantStage(a.decision)].push(a);
    });
    return buckets;
  }, [filtered]);

  const total = applicants.length;
  const offersTotal = applicants.filter((a) => normalizeApplicantStage(a.decision) === 'Offer Extended').length;
  const activeReviewTotal = applicants.filter((a) =>
    ['Application Received', 'Application Reviewed', 'Under Review'].includes(normalizeApplicantStage(a.decision))
  ).length;
  const intakeCount = stageBuckets['Application Received'].length + stageBuckets['Application Reviewed'].length;
  const conversion = total ? Math.round((offersTotal / total) * 100) : 0;
  const avgDaysInPipeline = total
    ? Math.max(
        1,
        Math.round(
          applicants.reduce((sum, a) => {
            const ts = new Date(a.timestamp).getTime();
            return sum + (Number.isNaN(ts) ? 1 : Math.max(1, (Date.now() - ts) / 86400000));
          }, 0) / total
        )
      )
    : 0;
  const hasActiveFilters = Boolean(searchQuery.trim() || roleFilter !== 'All' || dateFrom || dateTo || sortBy !== 'newest');

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#FAFAFB] dark:bg-zinc-950">

      {/* ── Architectural Header & Unified Apple Telemetry Strip ── */}
      <div className="px-6 sm:px-8 pt-7 pb-6 bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 space-y-5">
        <div className="max-w-7xl mx-auto space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">People</span>
                <span className="text-zinc-300 dark:text-zinc-700 text-xs">/</span>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">Talent Acquisition</span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-zinc-950 dark:text-white leading-tight">
                Candidate Pipeline
              </h1>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Apple Segmented View Switcher */}
              <div className="inline-flex p-1 rounded-full bg-zinc-100/90 dark:bg-zinc-800/90 border border-zinc-200/70 dark:border-zinc-700/60">
                <button
                  type="button"
                  onClick={() => setViewMode('pipeline')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all duration-150 cursor-pointer ${
                    viewMode === 'pipeline'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Pipeline</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all duration-150 cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Table</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-full text-xs font-semibold tracking-tight  transition-all cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Candidate</span>
              </button>
            </div>
          </div>

          {/* 5-Cell Sculpted Apple Hairline Telemetry Strip */}
          <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden">
            <div className="px-4 py-3.5 flex flex-col justify-between gap-1.5 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Total Candidates</span>
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{total}</span>
                <span className="text-[11px] text-zinc-400">in ATS</span>
              </div>
            </div>

            <div className="px-4 py-3.5 flex flex-col justify-between gap-1.5 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Received &amp; Reviewed</span>
                <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{intakeCount}</span>
                <span className="text-[11px] text-zinc-400">early stage</span>
              </div>
            </div>

            <div className="px-4 py-3.5 flex flex-col justify-between gap-1.5 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Active Pipeline</span>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{activeReviewTotal}</span>
                <span className="text-[11px] text-zinc-400">in evaluation</span>
              </div>
            </div>

            <div className="px-4 py-3.5 flex flex-col justify-between gap-1.5 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Offer Extended</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{offersTotal}</span>
                <span className="text-[11px] text-zinc-400">{conversion}% conversion</span>
              </div>
            </div>

            <div className="px-4 py-3.5 flex flex-col justify-between gap-1.5 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Avg. Time in Stage</span>
                <Clock className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{avgDaysInPipeline}d</span>
                <span className="text-[11px] text-zinc-400">velocity</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Airy Search, Role, Relevant Sort & Calendar Date Filter Bar ── */}
      <div className="px-6 sm:px-8 pt-5 pb-1">
        <div className="max-w-7xl mx-auto flex flex-col xl:flex-row xl:items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search name, skill, role, or ID…"
              className="w-full h-9 pl-9 pr-9 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-full text-xs placeholder:text-zinc-400 shadow-[0_1px_2px_rgba(0,0,0,0.02)] focus:outline-none focus:ring-2 focus:ring-zinc-950/10 focus:border-zinc-400 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Role Filter */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value)}
                className="appearance-none h-9 pl-8 pr-8 text-xs font-medium bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.02)] focus:outline-none focus:border-zinc-400 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="Filter by role"
              >
                {roles.map(r => (
                  <option key={r} value={r}>
                    {r === 'All' ? 'All Roles' : r}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
            </div>

            {/* Relevant Sort Selector */}
            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as SortOption)}
                className="appearance-none h-9 pl-8 pr-8 text-xs font-medium bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.02)] focus:outline-none focus:border-zinc-400 text-zinc-700 dark:text-zinc-200 cursor-pointer"
                aria-label="Sort candidates"
              >
                <option value="newest">Sort: Newest Applied</option>
                <option value="oldest">Sort: Waiting Longest</option>
                <option value="stage">Sort: Pipeline Stage</option>
                <option value="skills">Sort: Skill Breadth</option>
                <option value="name">Sort: Name (A → Z)</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
            </div>

            {/* Single Apple/Airbnb Calendar Date / Range Filter */}
            <DateRangePicker
              from={dateFrom}
              to={dateTo}
              onChange={(nextFrom, nextTo) => {
                setDateFrom(nextFrom);
                setDateTo(nextTo);
              }}
              placeholder="Applied Date"
              align="right"
            />

            <span className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/60 dark:border-zinc-800 text-[11px] font-medium text-zinc-500 tabular-nums">
              {filtered.length} {filtered.length === 1 ? 'candidate' : 'candidates'}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setRoleFilter('All');
                    setSortBy('newest');
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="ml-1 text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                >
                  Reset
                </button>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* ── 5-Stage Pipeline Board / Table Surface ── */}
      <div className="flex-1 overflow-auto px-6 sm:px-8 py-5">
        <div className="max-w-7xl mx-auto h-full">
        {viewMode === 'pipeline' ? (
          <div className="flex gap-5 overflow-x-auto pb-4 min-h-full items-stretch snap-x snap-mandatory sm:snap-none">
            {PIPELINE_STAGES.map((stage) => {
              const items = stageBuckets[stage.id];
              const stageMetaText =
                stage.id === 'Offer Extended'
                  ? `${conversion}% conv.`
                  : stage.id === 'Under Review' && items.length > 0
                    ? `≈ ${avgDaysInPipeline}d`
                    : undefined;

              const isDropTarget = dragOverStage === stage.id;

              return (
                <div
                  key={stage.id}
                  onDragOver={(e) => {
                    if (!canDecide) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverStage !== stage.id) setDragOverStage(stage.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverStage((prev) => (prev === stage.id ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverStage(null);
                    if (!canDecide) return;
                    const droppedId = draggedAppId || e.dataTransfer.getData('text/plain');
                    setDraggedAppId(null);
                    if (!droppedId) return;
                    const candidate = applicants.find((c) => c.appId === droppedId);
                    if (!candidate) return;
                    if (normalizeApplicantStage(candidate.decision) === stage.id) return;
                    void handleDecision(stage.id, candidate, candidate.feedback || '');
                  }}
                  className={`w-[min(85vw,330px)] sm:w-[360px] shrink-0 snap-start flex flex-col rounded-xl border p-4 overflow-hidden transition-all duration-150 ${
                    isDropTarget
                      ? 'bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-400/80 dark:border-indigo-500/60 ring-2 ring-indigo-500/20'
                      : 'bg-zinc-100/75 dark:bg-zinc-900/50 border-zinc-200/65 dark:border-zinc-800/80'
                  }`}
                >
                  <StageHeader
                    label={stage.label}
                    count={items.length}
                    meta={stageMetaText}
                    dotColor={stage.dotColor}
                  />
                  <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
                    {items.map((a) => (
                      <CandidateCard
                        key={a.appId}
                        applicant={a}
                        canDecide={canDecide}
                        isDragging={draggedAppId === a.appId}
                        onDragStart={() => setDraggedAppId(a.appId)}
                        onDragEnd={() => {
                          setDraggedAppId(null);
                          setDragOverStage(null);
                        }}
                        onClick={() => setSelectedApplicant(a)}
                        onAdvanceStage={(nextStage) => void handleDecision(nextStage, a)}
                        onSaveNote={(note) => handleSaveCardNote(a, note)}
                      />
                    ))}
                    {items.length === 0 && (
                      <div
                        className={`h-44 rounded-2xl border border-dashed flex flex-col items-center justify-center gap-2 text-center px-4 transition-colors ${
                          isDropTarget
                            ? 'border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/20'
                            : 'border-zinc-200/90 dark:border-zinc-800'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-center text-zinc-300 dark:text-zinc-600">
                          <Users className="w-4 h-4" />
                        </div>
                        <p className="text-[11px] font-medium text-zinc-400">
                          {isDropTarget ? `Drop here to move to ${stage.label}` : stage.emptyLabel}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ── Apple / Airbnb Crisp Table View ── */
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900">
                  {['Candidate', 'Role', 'Skills', 'Applied Date', 'Stage', 'Actions'].map(h => (
                    <th key={h} className="text-left px-5 py-3.5 text-[11px] font-semibold text-zinc-400">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {filtered.map(a => {
                  const skills = (a.skills || '').split(',').map(s => s.trim()).filter(Boolean);
                  const avatarTone = getAvatarTone(a.email || a.name);
                  const stage = normalizeApplicantStage(a.decision);
                  const stageMeta = getStageMeta(stage);
                  return (
                    <tr
                      key={a.appId}
                      className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                      onClick={() => setSelectedApplicant(a)}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-full ring-1 flex items-center justify-center text-xs font-semibold shrink-0 ${avatarTone}`}>
                            {a.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <p className="font-semibold text-[13px] text-zinc-950 dark:text-white">{a.name}</p>
                            <p className="text-[11px] text-zinc-400">{a.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 max-w-[200px]">
                        <span className="truncate block">{a.role}</span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {skills.slice(0, 3).map(s => (
                            <span key={s} className="px-2 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 rounded-full text-[11px] font-medium">
                              {s}
                            </span>
                          ))}
                          {skills.length > 3 && (
                            <span className="text-[11px] text-zinc-400 font-medium pl-0.5">
                              +{skills.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                        {formatAppliedDate(a.timestamp)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap ${stageMeta.pillClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${stageMeta.dotColor}`} />
                          {stage}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 group-hover:text-zinc-950 dark:group-hover:text-white transition-colors whitespace-nowrap">
                          <span>Open Dossier</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-xs text-zinc-400">
                      No candidates match your current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        </div>
      </div>

      {/* ── Fortune 500 Executive Candidate Dossier & Hiring Committee Modal ── */}
      {selectedApplicant && (() => {
        const appliedDate = selectedApplicant.timestamp
          ? new Date(selectedApplicant.timestamp)
          : null;
        const daysInPipeline = appliedDate && !Number.isNaN(appliedDate.getTime())
          ? Math.max(0, Math.floor((Date.now() - appliedDate.getTime()) / 86400000))
          : null;
        const skillItems = (selectedApplicant.skills || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const structuredQuestions =
          screeningResult?.structuredQuestions && screeningResult.structuredQuestions.length > 0
            ? screeningResult.structuredQuestions
            : (screeningResult?.interviewQuestions || []).map((q, idx) => ({
                focusArea: skillItems[idx] || 'Technical Depth',
                question: q,
                signalToVerify: 'Look for concrete trade-offs, production metrics, and edge-case reasoning.',
              }));
        const hireBarStyles: Record<string, string> = {
          'Strong Hire': 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30',
          'Hire': 'bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30',
          'Lean Hire': 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
          'Hold / Probe Deeper': 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
        };
        const closeDossier = () => {
          setSelectedApplicant(null);
          setFeedbackNote('');
          setScreeningResult(null);
        };
        const scorecardExportText = screeningResult
          ? [
              `CANDIDATE SCORECARD — ${selectedApplicant.name} (${selectedApplicant.role})`,
              `Fit Score: ${screeningResult.fitScore}/100 (${screeningResult.hireBar || 'Evaluated'})`,
              `Verdict: ${screeningResult.recommendation}`,
              `Summary: ${screeningResult.summary}`,
              ...(screeningResult.keyPoints?.length
                ? ['', 'KEY TAKEAWAYS:', ...screeningResult.keyPoints.map((p) => `• ${p}`)]
                : []),
              ...(screeningResult.critique?.length
                ? ['', 'CRITICAL ASSESSMENT:', ...screeningResult.critique.map((c) => `! ${c}`)]
                : []),
              ...(screeningResult.conclusion
                ? ['', `CONCLUSION: ${screeningResult.conclusion}`]
                : []),
              ...(screeningResult.competencies?.length
                ? ['', 'COMPETENCY RUBRIC:', ...screeningResult.competencies.map((c) => `- ${c.dimension}: ${c.score}/100 — ${c.rationale}`)]
                : []),
              ...(screeningResult.strengths?.length
                ? ['', 'STRENGTHS:', ...screeningResult.strengths.map((s) => `+ ${s}`)]
                : []),
              ...(screeningResult.risks?.length
                ? ['', 'PROBE AREAS / RISKS:', ...screeningResult.risks.map((r) => `! ${r}`)]
                : []),
              ...(structuredQuestions.length
                ? [
                    '',
                    'INTERVIEW KIT:',
                    ...structuredQuestions.map(
                      (q, i) => `${i + 1}. [${q.focusArea}] ${q.question}\n   Strong Signal: ${q.signalToVerify}`
                    ),
                  ]
                : []),
            ].join('\n')
          : '';

        const slaBadge =
          daysInPipeline === null
            ? null
            : daysInPipeline <= 3
            ? { label: 'Fresh Applicant', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' }
            : daysInPipeline <= 10
            ? { label: 'In SLA Window', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-400' }
            : { label: 'Needs Follow-Up', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' };
        const avatarTone = getAvatarTone(selectedApplicant.email || selectedApplicant.name);
        const currentStage = normalizeApplicantStage(selectedApplicant.decision);
        const currentStageMeta = getStageMeta(currentStage);
        const currentStageIdx = STAGE_INDEX_MAP[currentStage];
        const isTerminalStage =
          currentStage === 'Offer Extended' || currentStage === 'Rejected' || currentStage === 'Archived';

        return (
          <div
            className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3 sm:p-6"
            onClick={closeDossier}
          >
            <div
              className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/90 dark:border-zinc-800 shadow-[0_8px_24px_rgba(0,0,0,0.08)] w-full max-w-4xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* ── Recruiting ATS Candidate Header ── */}
              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className={`w-12 h-12 rounded-full ring-1 flex items-center justify-center text-sm font-semibold tracking-tight shrink-0 ${avatarTone}`}>
                      {selectedApplicant.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                          {selectedApplicant.name}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${currentStageMeta.pillClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${currentStageMeta.dotColor}`} />
                          {currentStage}
                        </span>
                        {slaBadge && !isTerminalStage && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${slaBadge.cls}`}>
                            {slaBadge.label}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                          <Briefcase className="w-3.5 h-3.5 text-zinc-400" />
                          {selectedApplicant.role}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyText('email', selectedApplicant.email)}
                          className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
                          title="Copy email address"
                        >
                          <Mail className="w-3 h-3" />
                          <span>{selectedApplicant.email}</span>
                          {copiedId === 'email' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-2.5 h-2.5 opacity-60" />
                          )}
                        </button>
                        {daysInPipeline !== null && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 tabular-nums">
                            <Clock className="w-3 h-3" />
                            {daysInPipeline === 0 ? 'Applied today' : `${daysInPipeline}d in stage`}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {sanitizeHttpUrl(selectedApplicant.resumeUrl) && (
                      <a
                        href={sanitizeHttpUrl(selectedApplicant.resumeUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100/80 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>View Resume</span>
                      </a>
                    )}
                    {sanitizeHttpUrl(selectedApplicant.githubUrl) && (
                      <a
                        href={sanitizeHttpUrl(selectedApplicant.githubUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100/80 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
                      >
                        <GitPullRequest className="w-3.5 h-3.5" />
                        <span>GitHub</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={closeDossier}
                      className="p-2 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      aria-label="Close dossier"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Interactive 6-Stage ATS Pipeline Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 pt-0.5">
                  {PIPELINE_STAGES.map((stage, idx) => {
                    const isCurrent = currentStage === stage.id;
                    const isPassed =
                      idx < currentStageIdx && currentStage !== 'Archived' && currentStage !== 'Rejected';
                    const isArchivedCurrent = isCurrent && stage.id === 'Archived';
                    const isRejectedCurrent = isCurrent && stage.id === 'Rejected';

                    return (
                      <button
                        key={stage.id}
                        type="button"
                        disabled={!canDecide || decisionLoading || isCurrent}
                        onClick={() => void handleDecision(stage.id)}
                        title={canDecide ? `Move candidate to ${stage.label}` : stage.label}
                        className={`px-2.5 py-2 rounded-xl border text-[10.5px] flex items-center justify-between gap-1.5 transition-all text-left ${
                          isRejectedCurrent
                            ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-500/35 text-rose-800 dark:text-rose-200 font-semibold'
                            : isArchivedCurrent
                            ? 'bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold'
                            : isCurrent
                            ? 'bg-zinc-950 dark:bg-white border-zinc-950 dark:border-white text-white dark:text-zinc-950 font-semibold '
                            : isPassed
                            ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/70 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-300 hover:border-emerald-300 cursor-pointer'
                            : 'bg-zinc-50 dark:bg-zinc-950/40 border-zinc-200/70 dark:border-zinc-800 text-zinc-500 hover:border-zinc-300 dark:hover:border-zinc-700 disabled:hover:border-zinc-200/70 cursor-pointer disabled:cursor-default'
                        }`}
                      >
                        <span className="truncate flex items-center gap-1.5">
                          <span className="font-mono text-[9.5px] opacity-65">0{idx + 1}</span>
                          <span className="truncate">{stage.shortLabel}</span>
                        </span>
                        {isPassed ? (
                          <Check className="w-3 h-3 shrink-0" />
                        ) : isCurrent ? (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              stage.id === 'Rejected'
                                ? 'bg-rose-500'
                                : stage.id === 'Archived'
                                ? 'bg-zinc-500'
                                : 'bg-emerald-400'
                            }`}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* ── Two-Column Scrollable Recruiting Committee Workspace ── */}
              <div className="flex-1 overflow-y-auto p-6 bg-[#FAFAFB] dark:bg-zinc-950/60 grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Column: Candidate Profile, Sourcing Brief & Decision Scorecard */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Verified Skills Matrix */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        Verified Stack & Competencies
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 tabular-nums">{skillItems.length} skills</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {skillItems.length > 0 ? (
                        skillItems.map((s) => (
                          <span
                            key={s}
                            className="px-2.5 py-0.5 bg-zinc-100/90 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-full text-[11px] font-medium"
                          >
                            {s}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-zinc-400 italic">No skills recorded</span>
                      )}
                    </div>
                  </div>

                  {/* Candidate Summary / Sourcing Note */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-2 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-zinc-400" />
                      Recruiter Summary & Highlights
                    </span>
                    {selectedApplicant.feedback ? (
                      <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                        {selectedApplicant.feedback}
                      </p>
                    ) : (
                      <p className="text-xs text-zinc-400 italic">
                        No recruiting highlights added yet.
                      </p>
                    )}
                  </div>

                  {/* Additional Links & Profiles */}
                  {Array.isArray(selectedApplicant.otherLinks) && selectedApplicant.otherLinks.length > 0 && (
                    <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-zinc-400" />
                        Other Extracted Links &amp; Profiles
                      </span>
                      <div className="space-y-2">
                        {selectedApplicant.otherLinks.map((lnk, idx) => {
                          const safeHref = sanitizeHttpUrl(lnk.url);
                          if (!safeHref) return null;
                          return (
                            <a
                              key={`${safeHref}-${idx}`}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/70 border border-zinc-200/70 dark:border-zinc-800 transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                                    {lnk.label}
                                  </span>
                                  <span className="text-[11px] font-mono text-zinc-500 truncate">{lnk.url}</span>
                                </div>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                                  {lnk.description}
                                </p>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3-Day Work-Sample Trial & Proof-of-Work Scorecard */}
                  <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/40 dark:bg-indigo-500/5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                        <GitPullRequest className="w-3.5 h-3.5" />
                        3-Day Work-Sample Trial
                      </span>
                      {trialScorecard && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300">
                          {trialScorecard.recommendation} · {trialScorecard.readinessScore}/100
                        </span>
                      )}
                    </div>

                    {trialScorecard?.trialActive ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { label: 'Quests Done', value: `${trialScorecard.trialTasksDone}/${trialScorecard.trialTasksTotal}` },
                          { label: 'PRs Merged', value: `${trialScorecard.prsMerged}/${trialScorecard.prsTracked}` },
                          { label: 'Cycle Time', value: `${trialScorecard.avgCycleTimeHours}h` },
                          { label: 'Standups', value: `${trialScorecard.standupsCount}` },
                        ].map((m) => (
                          <div key={m.label} className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 p-2 text-center">
                            <p className="text-[10px] text-zinc-400">{m.label}</p>
                            <p className="text-xs font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">{m.value}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        Assign 2 scoped work-sample quests (Bugfix + AI PR Audit) and auto-score real GitHub PR delivery before extending an offer.
                      </p>
                    )}

                    {!isTerminalStage && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={trialGithubHandle}
                          onChange={(e) => setTrialGithubHandle(e.target.value)}
                          placeholder="@github-username (optional)"
                          className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={handleStartTrial}
                          disabled={trialLoading}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {trialLoading ? <QuestoLoader size="xs" tone="white" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{trialScorecard?.trialActive ? 'Refresh Trial' : 'Launch 3-Day Trial'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Standardized 4-Point Hiring Decision Scorecard */}
                  <div className="p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                        Hiring Committee Scorecard
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                        {canDecide ? 'Hiring Lead' : 'Reviewer'}
                      </span>
                    </div>

                    {!isTerminalStage ? (
                      <div className="space-y-3">
                        {/* Industry 1–4 Hiring Recommendation Rating */}
                        <div>
                          <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                            Committee Recommendation (1–4 Scale)
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {[
                              { score: '4', label: 'Strong Yes', tone: 'hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                              { score: '3', label: 'Yes', tone: 'hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300', activeCls: 'bg-indigo-600 text-white border-indigo-600' },
                              { score: '2', label: 'Mixed', tone: 'hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300', activeCls: 'bg-amber-500 text-white border-amber-500' },
                              { score: '1', label: 'No', tone: 'hover:border-rose-400 hover:text-rose-700 dark:hover:text-rose-300', activeCls: 'bg-rose-600 text-white border-rose-600' },
                            ].map((stance) => {
                              const prefix = `[${stance.score}/4 · ${stance.label}] `;
                              const active = feedbackNote.startsWith(prefix);
                              return (
                                <button
                                  key={stance.label}
                                  type="button"
                                  onClick={() => {
                                    const stripped = feedbackNote.replace(/^\[(?:\d\/4 · )?(Strong Yes|Yes|Mixed|No)\]\s*/, '');
                                    setFeedbackNote(active ? stripped : `${prefix}${stripped}`);
                                  }}
                                  className={`py-2 px-1 rounded-xl text-[10px] font-semibold border transition-all cursor-pointer flex flex-col items-center gap-0.5 ${
                                    active
                                      ? stance.activeCls
                                      : `bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 ${stance.tone}`
                                  }`}
                                >
                                  <span className="text-[11px] font-bold">{stance.score}</span>
                                  <span>{stance.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                            Written Evaluation &amp; Calibration Notes
                          </label>
                          <textarea
                            value={feedbackNote}
                            onChange={(e) => setFeedbackNote(e.target.value)}
                            placeholder="Document problem-solving signal, architecture depth, leveling, and compensation/next-step notes..."
                            rows={3}
                            className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs leading-relaxed placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-950/15 focus:border-zinc-400 resize-y"
                          />
                        </div>

                        {canDecide ? (
                          <div className="space-y-2 pt-1">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={() => void handleDecision('Offer Extended')}
                                disabled={decisionLoading}
                                className="flex items-center justify-center gap-1.5 py-2.5 bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold rounded-full transition-colors disabled:opacity-50 cursor-pointer "
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                                <span>Offer</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDecision('Rejected')}
                                disabled={decisionLoading}
                                className="flex items-center justify-center gap-1.5 py-2.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-full transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDecision('Archived')}
                                disabled={decisionLoading}
                                className="flex items-center justify-center gap-1.5 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-semibold rounded-full transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                <span>Archive</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2.5 pt-1">
                            <div className="p-2.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl text-[11px] text-amber-700 dark:text-amber-300">
                              Stage decisions require CEO / CTO authorization.
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDecision(currentStage)}
                              disabled={decisionLoading}
                              className="w-full py-2.5 bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white text-xs font-semibold rounded-full transition-colors cursor-pointer"
                            >
                              Submit Evaluation Note
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div
                          className={`p-3.5 rounded-xl border ${
                            currentStage === 'Offer Extended'
                              ? 'bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/25'
                              : currentStage === 'Rejected'
                              ? 'bg-rose-50/80 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/25'
                              : 'bg-zinc-100/80 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {currentStage === 'Offer Extended' ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : currentStage === 'Rejected' ? (
                                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                              ) : (
                                <XCircle className="w-4 h-4 text-zinc-500 shrink-0" />
                              )}
                              <span
                                className={`text-xs font-semibold ${
                                  currentStage === 'Offer Extended'
                                    ? 'text-emerald-800 dark:text-emerald-300'
                                    : currentStage === 'Rejected'
                                    ? 'text-rose-800 dark:text-rose-300'
                                    : 'text-zinc-700 dark:text-zinc-300'
                                }`}
                              >
                                {currentStage}
                              </span>
                            </div>
                            {appliedDate && !Number.isNaN(appliedDate.getTime()) && (
                              <span className="text-[10px] font-mono text-zinc-400">
                                {appliedDate.toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                            {currentStage === 'Offer Extended'
                              ? 'Approved for offer dispatch. Compensation packet & onboarding handoff queued.'
                              : currentStage === 'Rejected'
                              ? 'Marked rejected after committee evaluation and retained for hiring auditability.'
                              : 'Moved out of active loop and retained in searchable talent archive.'}
                          </p>
                        </div>

                        {canDecide && (
                          <button
                            type="button"
                            onClick={() => void handleDecision('Under Review')}
                            disabled={decisionLoading}
                            className="w-full py-2 px-3 rounded-full border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reopen to Under Review</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Bar-Raiser Fit Engine & Structured Interview Loop Kit */}
                <div className="lg:col-span-7 flex flex-col space-y-4">
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div>
                      <h4 className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                        AI Rubric Scorecard & Structured Interview Guide
                      </h4>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        4-axis role alignment rubric, gap probes & interviewer look-for criteria.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {screeningResult && (
                        <button
                          type="button"
                          onClick={() => void handleCopyText('scorecard', scorecardExportText)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
                        >
                          {copiedId === 'scorecard' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedId === 'scorecard' ? 'Copied Kit' : 'Copy Scorecard'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleScreenCandidate}
                        disabled={screeningLoading}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 "
                      >
                        {screeningLoading ? (
                          <QuestoLoader size="xs" tone="white" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {screeningLoading
                            ? 'Evaluating Fit...'
                            : screeningResult
                            ? 'Refresh Rubric'
                            : 'Generate Interview Kit'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {!screeningResult ? (
                    <div className="flex-1 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 flex flex-col justify-between space-y-5 min-h-[300px] shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                            <Target className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                              Pre-Interview Calibration Brief
                            </p>
                            <p className="text-xs text-zinc-400">
                              Run AI evaluation to generate a role-calibrated hiring rubric for {selectedApplicant.name}.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                          {[
                            { title: '4-Axis Role Rubric', desc: 'Technical depth, scale, role alignment & ownership signals.' },
                            { title: 'Risk & Gap Probes', desc: 'Highlights unverified areas for interviewers to pressure-test.' },
                            { title: 'Tailored Loop Prompts', desc: 'Questions anchored to candidate’s actual stack & experience.' },
                            { title: 'Strong-Signal Benchmarks', desc: 'Clear “what good looks like” criteria per question.' },
                          ].map((feature) => (
                            <div
                              key={feature.title}
                              className="p-3 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/50 border border-zinc-200/60 dark:border-zinc-800/80 space-y-1"
                            >
                              <p className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                                {feature.title}
                              </p>
                              <p className="text-[11px] text-zinc-400 leading-snug">
                                {feature.desc}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-400">
                        <span>Application ID #{selectedApplicant.appId}</span>
                        <span>Ready for panel calibration</span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Calibration Verdict Header Card */}
                      <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {screeningResult.hireBar && (
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ring-1 ${
                                  hireBarStyles[screeningResult.hireBar] || hireBarStyles['Hire']
                                }`}
                              >
                                {screeningResult.hireBar}
                              </span>
                            )}
                            <span className="text-xs font-bold text-zinc-950 dark:text-white">
                              {screeningResult.recommendation}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {screeningResult.provider && (
                              <span className="text-[10px] font-mono text-zinc-400">
                                {screeningResult.provider}
                              </span>
                            )}
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-mono font-bold text-xs tabular-nums ${
                                screeningResult.fitScore >= 85
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : screeningResult.fitScore >= 72
                                  ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {screeningResult.fitScore}/100 Fit
                            </span>
                          </div>
                        </div>

                        {/* Fit Progress Bar */}
                        <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              screeningResult.fitScore >= 85
                                ? 'bg-emerald-500'
                                : screeningResult.fitScore >= 72
                                ? 'bg-indigo-500'
                                : 'bg-amber-500'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, screeningResult.fitScore))}%` }}
                          />
                        </div>

                        <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                          {screeningResult.summary}
                        </p>

                        {/* Structured Takeaways & Critical Assessment */}
                        {((screeningResult.keyPoints && screeningResult.keyPoints.length > 0) ||
                          (screeningResult.critique && screeningResult.critique.length > 0)) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {screeningResult.keyPoints && screeningResult.keyPoints.length > 0 && (
                              <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                                  Key Takeaways
                                </span>
                                <ul className="space-y-1.5">
                                  {screeningResult.keyPoints.map((point, idx) => (
                                    <li key={idx} className="text-[11px] text-zinc-700 dark:text-zinc-300 leading-snug flex gap-1.5">
                                      <span className="text-indigo-500 font-bold shrink-0">•</span>
                                      <span>{point}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {screeningResult.critique && screeningResult.critique.length > 0 && (
                              <div className="p-3 rounded-xl bg-rose-50/50 dark:bg-rose-500/5 border border-rose-200/70 dark:border-rose-500/20 space-y-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3" />
                                  Committee Critique
                                </span>
                                <ul className="space-y-1.5">
                                  {screeningResult.critique.map((item, idx) => (
                                    <li key={idx} className="text-[11px] text-zinc-700 dark:text-zinc-300 leading-snug flex gap-1.5">
                                      <span className="text-rose-500 font-bold shrink-0">–</span>
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Final Committee Conclusion */}
                        {screeningResult.conclusion && (
                          <div className="p-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-zinc-100 dark:text-zinc-900 text-[11px] leading-relaxed flex items-start gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-white/15 dark:bg-zinc-900/10 text-[9px] font-bold uppercase tracking-wider shrink-0 mt-0.5">
                              Conclusion
                            </span>
                            <span>{screeningResult.conclusion}</span>
                          </div>
                        )}
                      </div>

                      {/* 4-Axis Competency Rubric */}
                      {screeningResult.competencies && screeningResult.competencies.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {screeningResult.competencies.map((comp) => (
                            <div
                              key={comp.dimension}
                              className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                  {comp.dimension}
                                </span>
                                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                  {comp.score}%
                                </span>
                              </div>
                              <div className="h-1 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-indigo-500"
                                  style={{ width: `${Math.min(100, Math.max(0, comp.score))}%` }}
                                />
                              </div>
                              <p className="text-[10px] text-zinc-400 leading-snug">{comp.rationale}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Strengths vs Risks / Probe Areas */}
                      {(screeningResult.strengths?.length > 0 || (screeningResult.risks && screeningResult.risks.length > 0)) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {screeningResult.strengths?.length > 0 && (
                            <div className="p-3.5 rounded-2xl bg-emerald-50/50 dark:bg-emerald-500/5 border border-emerald-200/70 dark:border-emerald-500/20 space-y-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                                <CheckCircle2 className="w-3 h-3" />
                                Key Evidence Signals
                              </span>
                              <ul className="space-y-1.5">
                                {screeningResult.strengths.map((s, idx) => (
                                  <li key={idx} className="text-[11px] text-zinc-700 dark:text-zinc-300 leading-snug flex gap-1.5">
                                    <span className="text-emerald-500 font-bold">•</span>
                                    <span>{s}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {screeningResult.risks && screeningResult.risks.length > 0 && (
                            <div className="p-3.5 rounded-2xl bg-amber-50/50 dark:bg-amber-500/5 border border-amber-200/70 dark:border-amber-500/20 space-y-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                                <AlertTriangle className="w-3 h-3" />
                                Risks & Areas to Probe
                              </span>
                              <ul className="space-y-1.5">
                                {screeningResult.risks.map((r, idx) => (
                                  <li key={idx} className="text-[11px] text-zinc-700 dark:text-zinc-300 leading-snug flex gap-1.5">
                                    <span className="text-amber-500 font-bold">•</span>
                                    <span>{r}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Structured Interview Loop Kit */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                            Structured Interview Loop Questions ({structuredQuestions.length})
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {structuredQuestions.map((item, idx) => (
                            <div
                              key={idx}
                              className="p-3.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-mono text-[10px] font-bold flex items-center justify-center">
                                    Q{idx + 1}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                                    {item.focusArea}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      `q-${idx}`,
                                      `${item.question}\nLook for: ${item.signalToVerify}`
                                    )
                                  }
                                  className="text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                  title="Copy question & rubric signal"
                                >
                                  {copiedId === `q-${idx}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                              <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 leading-relaxed">
                                {item.question}
                              </p>
                              <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800/80 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-start gap-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                                  Look for:
                                </span>
                                <span className="leading-snug">{item.signalToVerify}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Add Candidate Modal (ATS + AI Resume Parser) ── */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => { setShowAddModal(false); resetAddForm(); }}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-[0_8px_24px_rgba(0,0,0,0.08)] w-full max-w-xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Add Candidate to Pipeline
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Upload a resume to auto-extract ATS profile fields, or enter details manually.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setShowAddModal(false); resetAddForm(); }}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="add-candidate-form" onSubmit={handleAdd} className="flex flex-col flex-1 min-h-0 text-xs">
              <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {/* Industry ATS Resume Parser Dropzone */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3 text-indigo-500" />
                    AI Resume Parser
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPasteResume((v) => !v)}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {showPasteResume ? 'Upload file instead' : 'Paste resume text'}
                  </button>
                </div>

                <input
                  ref={resumeInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleResumeFile(f);
                  }}
                  className="hidden"
                />

                {showPasteResume ? (
                  <div className="space-y-2 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                    <textarea
                      rows={4}
                      value={rawResumeText}
                      onChange={(e) => setRawResumeText(e.target.value)}
                      placeholder="Paste raw text from candidate PDF, LinkedIn profile, or CV..."
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleParseRawText}
                        disabled={parsingResume || rawResumeText.trim().length < 20}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {parsingResume ? <QuestoLoader size="xs" tone="white" /> : <Sparkles className="w-3 h-3" />}
                        <span>{parsingResume ? 'Extracting Fields...' : 'Extract & Auto-Fill'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onDragOver={(e) => { e.preventDefault(); setIsDraggingFile(true); }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) void handleResumeFile(f);
                    }}
                    onClick={() => !parsingResume && resumeInputRef.current?.click()}
                    className={`rounded-2xl border-2 border-dashed p-4 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      isDraggingFile
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 hover:border-indigo-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0 text-indigo-600 dark:text-indigo-400 ">
                        {parsingResume ? (
                          <QuestoLoader size="xs" />
                        ) : parsedMeta ? (
                          <FileText className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <Upload className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-900 dark:text-white truncate">
                          {parsingResume
                            ? 'Parsing resume & extracting candidate profile...'
                            : parsedMeta
                            ? `Parsed: ${parsedMeta.fileName}`
                            : 'Drop PDF, DOCX, or TXT resume here'}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {parsedMeta
                            ? `${parsedMeta.info.skills.length} skills extracted • ${parsedMeta.info.experienceYears || 'Auto-filled'} (${parsedMeta.info.provider})`
                            : 'Auto-populates name, email, target role, skills & highlights'}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 shrink-0">
                      {parsedMeta ? 'Replace' : 'Browse'}
                    </span>
                  </div>
                )}

                {parsedMeta && (parsedMeta.info.phone || parsedMeta.info.location || parsedMeta.info.experienceYears) && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-medium text-zinc-500">
                    {parsedMeta.info.experienceYears && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                        {parsedMeta.info.experienceYears}
                      </span>
                    )}
                    {parsedMeta.info.phone && (
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <Phone className="w-2.5 h-2.5" /> {parsedMeta.info.phone}
                      </span>
                    )}
                    {parsedMeta.info.location && (
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <MapPin className="w-2.5 h-2.5" /> {parsedMeta.info.location}
                      </span>
                    )}
                  </div>
                )}

                {parseError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300">
                    {parseError}
                  </div>
                )}
              </div>

              {/* Core Identity Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Priya Sharma"
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Email Address <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="candidate@domain.com"
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Role & Portfolio/Resume Link */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Role Applied For
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomRole((v) => {
                          const next = !v;
                          if (!next && !PRESET_ROLES.includes(form.role)) {
                            setForm((f) => ({ ...f, role: PRESET_ROLES[0] }));
                          }
                          return next;
                        });
                      }}
                      className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {isCustomRole ? 'Use presets' : 'Custom title'}
                    </button>
                  </div>
                  {isCustomRole ? (
                    <input
                      type="text"
                      value={form.role}
                      onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                      placeholder="e.g. ML Platform Engineer"
                      className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <div className="relative">
                      <select
                        value={PRESET_ROLES.includes(form.role) ? form.role : PRESET_ROLES[0]}
                        onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                        className="w-full appearance-none px-3 pr-9 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        {PRESET_ROLES.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Resume / LinkedIn URL
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      inputMode="url"
                      value={form.resumeUrl}
                      onChange={(e) => setForm((f) => ({ ...f, resumeUrl: e.target.value }))}
                      onBlur={() => {
                        if (form.resumeUrl.trim()) {
                          setForm((f) => ({ ...f, resumeUrl: normalizeProfileUrl(f.resumeUrl) }));
                        }
                      }}
                      placeholder="https://linkedin.com/in/..."
                      className="flex-1 min-w-0 px-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {sanitizeHttpUrl(form.resumeUrl) && (
                      <a
                        href={sanitizeHttpUrl(form.resumeUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open LinkedIn / Resume URL"
                        className="p-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300 transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Dedicated GitHub Profile Link */}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                  GitHub URL
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <GitPullRequest className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="url"
                      value={form.githubUrl}
                      onChange={(e) => setForm((f) => ({ ...f, githubUrl: e.target.value }))}
                      onBlur={() => {
                        if (form.githubUrl.trim()) {
                          setForm((f) => ({ ...f, githubUrl: normalizeProfileUrl(f.githubUrl) }));
                        }
                      }}
                      placeholder="https://github.com/username"
                      className="w-full pl-8 pr-3 py-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  {sanitizeHttpUrl(form.githubUrl) && (
                    <a
                      href={sanitizeHttpUrl(form.githubUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open GitHub Profile"
                      className="p-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300 transition-colors shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Interactive Skills Chip Builder */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Skills & Stack Tags
                  </label>
                  {skillTags.length > 0 && (
                    <span className="text-[10px] font-medium text-zinc-400 tabular-nums">
                      {skillTags.length} added
                    </span>
                  )}
                </div>
                <div className="min-h-[42px] p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 focus-within:ring-2 focus-within:ring-indigo-50 flex flex-wrap items-center gap-1.5 transition-all duration-150">
                  {skillTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 max-w-full break-words"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => setSkillTags((prev) => prev.filter((t) => t !== tag))}
                        className="text-zinc-400 hover:text-rose-500 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    value={skillInput}
                    onChange={(e) => setSkillInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        commitSkillInput();
                      } else if (e.key === 'Backspace' && !skillInput && skillTags.length > 0) {
                        setSkillTags((prev) => prev.slice(0, -1));
                      }
                    }}
                    onBlur={commitSkillInput}
                    placeholder={skillTags.length === 0 ? 'Type skill & press Enter (e.g. TypeScript, PyTorch)...' : 'Add skill...'}
                    className="flex-1 min-w-[120px] bg-transparent px-1 py-0.5 text-xs outline-none placeholder:text-zinc-400"
                  />
                </div>
              </div>

              {/* Parsed Summary / Recruiter Note */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Candidate Highlights / Recruiter Note
                  </label>
                  <div className="flex items-center gap-2">
                    <VoiceMicButton
                      label="Dictate"
                      promptHint="Recruiter interview notes and candidate highlights."
                      onTranscript={(t) =>
                        setForm((f) => ({ ...f, notes: f.notes.trim() ? `${f.notes.trim()} ${t}` : t }))
                      }
                    />
                    {form.notes.trim().length > 0 && (
                      <span className="text-[10px] font-medium text-zinc-400 tabular-nums">
                        {form.notes.trim().length} chars
                      </span>
                    )}
                  </div>
                </div>
                <textarea
                  ref={notesTextareaRef}
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Optional ATS highlight summary or sourcing context..."
                  className="w-full min-h-[68px] px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs leading-relaxed placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500 resize-none transition-[height] duration-150 ease-out"
                />
              </div>

              {/* Other Detected Links & Descriptions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Globe className="w-3 h-3 text-indigo-500" />
                    Other Links &amp; Where They Belong
                    {otherLinks.length > 0 && (
                      <span className="text-[10px] font-normal normal-case text-zinc-400 tabular-nums">
                        ({otherLinks.length} detected)
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setOtherLinks((prev) => [
                        ...prev,
                        { url: '', label: 'Portfolio', description: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add link</span>
                  </button>
                </div>

                {otherLinks.length === 0 ? (
                  <p className="px-3 py-2.5 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-dashed border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-400">
                    Additional resume links (Portfolio, LeetCode, Live Projects, Blogs, Socials) and their context will appear here automatically.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {otherLinks.map((lnk, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={lnk.label}
                            onChange={(e) =>
                              setOtherLinks((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                              )
                            }
                            placeholder="Platform / Type (e.g. LeetCode)"
                            className="w-32 shrink-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            inputMode="url"
                            value={lnk.url}
                            onChange={(e) =>
                              setOtherLinks((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item))
                              )
                            }
                            onBlur={() =>
                              setOtherLinks((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.url.trim() ? { ...item, url: normalizeProfileUrl(item.url) } : item
                                )
                              )
                            }
                            placeholder="https://..."
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          {sanitizeHttpUrl(lnk.url) && (
                            <a
                              href={sanitizeHttpUrl(lnk.url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open link"
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-600 hover:bg-white dark:hover:bg-zinc-900"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setOtherLinks((prev) => prev.filter((_, i) => i !== idx))}
                            title="Remove link"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={lnk.description}
                          onChange={(e) =>
                            setOtherLinks((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                            )
                          }
                          placeholder="Where this link belongs (e.g. Personal portfolio site, LeetCode DSA profile, Live app demo)"
                          className="w-full px-2.5 py-1 rounded-lg bg-white/70 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800/80 text-[11px] text-zinc-600 dark:text-zinc-300 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
              </div>

              {/* Footer */}
              <div className="px-6 py-4 flex items-center justify-between border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0">
                <span className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  Stage: Application Received
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setShowAddModal(false); resetAddForm(); }}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors  cursor-pointer"
                  >
                    Add to Pipeline
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
