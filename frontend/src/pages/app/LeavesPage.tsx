import React, { useState, useEffect, useRef, useMemo } from 'react';
import confetti from 'canvas-confetti';
import {
  Plus, Check, X, ShieldCheck,
  Clock, Calendar, Sparkles, Search,
  ChevronDown, Upload, FileText, Paperclip, ExternalLink, Link2,
  CalendarDays, CheckCircle2
} from 'lucide-react';
import { LeaveRequest } from '../../types';
import { ApiService, LeaveImpactResult } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { LeaveHandoverModal } from '../../components/LeaveHandoverModal';
import { PERMISSIONS } from '../../lib/permissions';
import { sanitizeAttachmentUrl } from '../../lib/url';

const getDefaultLeaveDates = () => {
  const start = new Date();
  const end = new Date(start.getTime() + 2 * 86_400_000);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
};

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

const formatHumanDate = (iso: string): string => {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const getMiniDateParts = (iso: string): { month: string; day: string } => {
  if (!iso) return { month: '—', day: '—' };
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { month: '—', day: '—' };
  return {
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d.getDate()),
  };
};

const hasDateOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string): boolean => {
  const s1 = aStart.slice(0, 10);
  const e1 = (aEnd || aStart).slice(0, 10);
  const s2 = bStart.slice(0, 10);
  const e2 = (bEnd || bStart).slice(0, 10);
  return s1 <= e2 && s2 <= e1;
};

type LeaveCategoryKey =
  | 'Exam / Study'
  | 'Sick'
  | 'Vacation'
  | 'Personal'
  | 'Conference'
  | 'Emergency'
  | 'Other';

type RoleTier = 'executive' | 'staff' | 'intern';

const getRoleTier = (role?: string): RoleTier => {
  if (role === 'INTERN' || role === 'TRIAL_CANDIDATE') return 'intern';
  if (['CEO', 'CTO', 'CMO', 'CBO', 'HR', 'SUPER_ADMIN'].includes(role || '')) return 'executive';
  return 'staff';
};

const ROLE_LEAVE_META: Record<
  RoleTier,
  {
    pageSubtitle: string;
    ctaLabel: string;
    modalTitle: string;
    modalSubtitle: string;
    allowedCategories: LeaveCategoryKey[];
    defaultCategory: LeaveCategoryKey;
    shieldNote: string;
    submitLabel: string;
  }
> = {
  executive: {
    pageSubtitle: 'Approve team PTO requests, track sprint capacity impact, and log leadership Out-of-Office schedules.',
    ctaLabel: 'Log Out-of-Office',
    modalTitle: 'Register Out-of-Office / Executive PTO',
    modalSubtitle: 'Log executive availability and delegation details for leadership & team visibility.',
    allowedCategories: ['Vacation', 'Conference', 'Sick', 'Personal', 'Emergency', 'Other'],
    defaultCategory: 'Vacation',
    shieldNote: 'Leadership Out-of-Office entries broadcast availability windows to the org and highlight sprint escalation delegates.',
    submitLabel: 'Publish Out-of-Office',
  },
  staff: {
    pageSubtitle: 'Submit planned PTO, medical leave, or conference travel with streak protection and automatic sprint handover.',
    ctaLabel: 'Submit Leave Request',
    modalTitle: 'Submit Leave / PTO Request',
    modalSubtitle: 'Share dates, handover owner, and optional supporting documentation for manager approval.',
    allowedCategories: ['Vacation', 'Sick', 'Personal', 'Conference', 'Emergency', 'Other'],
    defaultCategory: 'Vacation',
    shieldNote: 'Upon approval, your standup streak is frozen, your dates are blocked on your calendar and your open quests are handed to teammates.',
    submitLabel: 'Submit Request',
  },
  intern: {
    pageSubtitle: 'Submit student exam leave or PTO with streak-freezing protection and automated task rescheduling.',
    ctaLabel: 'Submit Leave / Exam PTO',
    modalTitle: 'Submit Leave / Exam PTO',
    modalSubtitle: 'Attach optional exam timetable or supporting proof and handover details for fast approval.',
    allowedCategories: ['Exam / Study', 'Sick', 'Vacation', 'Personal', 'Conference', 'Emergency', 'Other'],
    defaultCategory: 'Exam / Study',
    shieldNote: 'Upon approval, your standup streak is frozen, your dates are blocked on your calendar and your open tasks are handed to teammates.',
    submitLabel: 'Submit Request',
  },
};

const EXECUTIVE_CONFERENCE_OVERRIDE: LeaveCategoryConfigItem = {
  label: 'Board Summit, Client Offsite & Travel',
  placeholder: 'Note executive summit, investor meeting, client location, and interim point-of-contact...',
  docHint: 'Event invite, travel brief, or delegation memo',
  presets: ['Board & Investor Offsite', 'Enterprise Customer Summit', 'Keynote / Industry Conference'],
};

interface LeaveCategoryConfigItem {
  label: string;
  placeholder: string;
  docHint: string;
  presets: string[];
}

const LEAVE_CATEGORY_CONFIG: Record<LeaveCategoryKey, LeaveCategoryConfigItem> = {
  'Exam / Study': {
    label: 'Exam / Study Leave (Streak Protected)',
    placeholder: 'Specify course/subject exams, dates, and study prep schedule (e.g. End-semester Computer Networks & OS)...',
    docHint: 'Admit card, hall ticket, or exam timetable PDF/image',
    presets: ['End-Semester University Exams', 'Mid-Term Lab Practical & Viva', 'Thesis / Capstone Defense'],
  },
  Sick: {
    label: 'Medical & Sick Recovery',
    placeholder: 'Briefly note recovery window and handover coverage if applicable...',
    docHint: 'Prescription, diagnostic note, or doctor certificate',
    presets: ['Fever / Viral Rest & Recovery', 'Scheduled Medical Procedure & Checkup', 'Dental / Outpatient Consultation'],
  },
  Vacation: {
    label: 'Planned Vacation / PTO',
    placeholder: 'Share travel dates, backup owner for open tasks, and return date...',
    docHint: 'Travel itinerary or coverage handover brief',
    presets: ['Planned Family Travel', 'Scheduled Annual Recharge Break', 'Pre-Booked Out-of-Town Trip'],
  },
  Personal: {
    label: 'Personal & Family Commitment',
    placeholder: 'Provide brief context and whether you will be reachable for urgent escalations...',
    docHint: 'Supporting travel or official notice',
    presets: ['Family Ceremony / Celebration', 'Home Relocation & Setup', 'Personal Bank / Legal Appointment'],
  },
  Conference: {
    label: 'Conference, Hackathon & Travel',
    placeholder: 'Mention event name, city, and any demo/talk schedule...',
    docHint: 'Event pass, invitation, or confirmation',
    presets: ['Developer Conference & Workshops', 'Technical Talk / Industry Summit', 'Hackathon & Sprint Travel'],
  },
  Emergency: {
    label: 'Urgent / Emergency Leave',
    placeholder: 'Share immediate absence details; team leads will reassign P0 blockers...',
    docHint: 'Any urgent reference note',
    presets: ['Urgent Family Medical Situation', 'Unexpected Travel / Weather Disruption', 'Critical Household Emergency'],
  },
  Other: {
    label: 'Other (Specify Custom Reason)',
    placeholder: 'Describe your leave reason, coverage plan, and expected return date...',
    docHint: 'Any relevant letter, notice, or PDF',
    presets: ['Government / Passport Verification', 'Visa / Legal Documentation', 'Community / Volunteer Commitment'],
  },
};

const computeInclusiveDays = (start: string, end: string): number => {
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
  const diff = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
  return Math.max(1, diff);
};

export const LeavesPage: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Approved' | 'Rejected'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [impactMap, setImpactMap] = useState<Record<string, LeaveImpactResult>>({});
  const [impactLoading, setImpactLoading] = useState<string | null>(null);
  const [handoverLeave, setHandoverLeave] = useState<LeaveRequest | null>(null);
  const [flash, setFlash] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const handleCheckImpact = async (item: LeaveRequest) => {
    setImpactLoading(item.leaveId);
    const res = await ApiService.analyzeLeaveImpact({
      employeeEmail: item.employeeEmail,
      employeeName: item.employeeName,
      daysCount: item.daysCount,
    });
    setImpactMap(prev => ({ ...prev, [item.leaveId]: res }));
    setImpactLoading(null);
  };

  const roleTier = getRoleTier(user?.role);
  const roleMeta = ROLE_LEAVE_META[roleTier];

  useEffect(() => { loadLeaves(); }, []);
  const loadLeaves = async () => setLeaves(await ApiService.getLeaves());

  // Form state
  const [leaveType, setLeaveType] = useState<LeaveCategoryKey>(roleMeta.defaultCategory);

  useEffect(() => {
    setLeaveType((prev) =>
      roleMeta.allowedCategories.includes(prev) ? prev : roleMeta.defaultCategory
    );
  }, [roleTier]);
  const [customCategoryLabel, setCustomCategoryLabel] = useState('');
  const [startDate, setStartDate] = useState(() => getDefaultLeaveDates().start);
  const [endDate, setEndDate] = useState(() => getDefaultLeaveDates().end);
  const [reason, setReason] = useState('');
  const [docMode, setDocMode] = useState<'upload' | 'link'>('upload');
  const [documentName, setDocumentName] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [docError, setDocError] = useState<string | null>(null);
  const [isSubmittingLeave, setIsSubmittingLeave] = useState(false);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  const handleDocumentFile = (file: File) => {
    setDocError(null);
    if (file.size > 2 * 1024 * 1024) {
      setDocError('File exceeds 2 MB limit. Please upload a smaller PDF/image or attach a Drive link.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocumentName(file.name);
      setDocumentUrl(String(reader.result || ''));
    };
    reader.onerror = () => setDocError('Failed to read selected document.');
    reader.readAsDataURL(file);
  };

  const resetLeaveForm = () => {
    const defaults = getDefaultLeaveDates();
    setLeaveType(roleMeta.defaultCategory);
    setCustomCategoryLabel('');
    setStartDate(defaults.start);
    setEndDate(defaults.end);
    setReason('');
    setDocMode('upload');
    setDocumentName('');
    setDocumentUrl('');
    setDocError(null);
  };

  // Approving opens the handover dialog: who takes over the open quests is decided there, together with the approval.
  const handleApprove = (leaveId: string) => {
    const targetLeave = leaves.find((l) => l.leaveId === leaveId);
    if (targetLeave) setHandoverLeave(targetLeave);
  };

  const handleHandoverDone = async (message: string) => {
    const target = handoverLeave;
    setHandoverLeave(null);
    setFlash({ tone: 'ok', text: message });
    if (target && target.status === 'Pending') {
      confetti({ particleCount: 50, spread: 60, origin: { y: 0.6 } });
      addNotification({
        title: `Leave Approved (${target.leaveId})`,
        message: `Your ${target.leaveType} leave (${target.startDate} – ${target.endDate}) was approved. Your streak is frozen and the dates are blocked on your calendar.`,
        type: 'leave',
        actionUrl: '/app/leaves',
        targetEmails: [target.employeeEmail],
        targetNames: [target.employeeName],
      });
    }
    await loadLeaves();
  };

  const handleReject = async (leaveId: string) => {
    const targetLeave = leaves.find((l) => l.leaveId === leaveId);
    const res = await ApiService.decideLeave(leaveId, 'Rejected');
    if (!res.ok) {
      setFlash({ tone: 'error', text: res.message || 'Could not decline the leave.' });
      return;
    }
    if (targetLeave) {
      addNotification({
        title: `Leave Update (${targetLeave.leaveId})`,
        message: `Your ${targetLeave.leaveType} leave (${targetLeave.startDate} – ${targetLeave.endDate}) was declined.`,
        type: 'leave',
        actionUrl: '/app/leaves',
        targetEmails: [targetLeave.employeeEmail],
        targetNames: [targetLeave.employeeName],
      });
    }
    await loadLeaves();
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || isSubmittingLeave) return;
    setIsSubmittingLeave(true);
    try {
      const resolvedCategory =
        leaveType === 'Other' && customCategoryLabel.trim()
          ? `Other: ${customCategoryLabel.trim()}`
          : leaveType;
      const trimmedDocUrl = sanitizeAttachmentUrl(documentUrl) || '';
      const resolvedDocName =
        documentName.trim() ||
        (trimmedDocUrl ? 'Supporting Document' : undefined);

      const newLeave: LeaveRequest = {
        leaveId: 'LVE-' + Math.floor(1004 + Math.random() * 8000),
        employeeEmail: user?.email || '',
        employeeName: user?.name || 'Team Member',
        leaveType: resolvedCategory,
        startDate: startDate,
        endDate: endDate,
        daysCount: computeInclusiveDays(startDate, endDate),
        reason: reason.trim(),
        ...(trimmedDocUrl ? { documentUrl: trimmedDocUrl, documentName: resolvedDocName } : {}),
        status: 'Pending',
        streakProtected: false,
        tasksRescheduled: 0,
        submittedAt: new Date().toISOString().substring(0, 19).replace('T', ' ')
      };

      await ApiService.submitLeave(newLeave);
      addNotification({
        title: `Leave Request Submitted by ${newLeave.employeeName}`,
        message: `${newLeave.leaveType} leave (${newLeave.startDate} to ${newLeave.endDate}) awaiting leadership approval.`,
        type: 'leave',
        actionUrl: '/app/leaves',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: newLeave.employeeEmail ? [newLeave.employeeEmail] : undefined,
        targetNames: [newLeave.employeeName],
      });
      await loadLeaves();
      setShowRequestModal(false);
      resetLeaveForm();
    } finally {
      setIsSubmittingLeave(false);
    }
  };

  const {
    pendingCount,
    approvedCount,
    rejectedCount,
    totalCoveredDays,
    scheduledLeaves,
    uniqueMembersOff,
    overlapPairs,
    categoryBreakdown,
    maxCategoryDays,
  } = useMemo(() => {
    const pending = leaves.filter((l) => l.status === 'Pending').length;
    const approved = leaves.filter((l) => l.status === 'Approved').length;
    const rejected = leaves.filter((l) => l.status === 'Rejected').length;
    const coveredDays = leaves
      .filter((l) => l.status === 'Approved')
      .reduce((sum, l) => sum + (Number(l.daysCount) || 0), 0);
    const scheduled = [...leaves]
      .filter((l) => l.status !== 'Rejected')
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
    const membersOff = new Set(
      leaves.filter((l) => l.status === 'Approved').map((l) => l.employeeEmail || l.employeeName)
    ).size;

    const overlaps: Array<{ first: string; second: string; window: string }> = [];
    for (let i = 0; i < scheduled.length; i += 1) {
      for (let j = i + 1; j < scheduled.length; j += 1) {
        const a = scheduled[i];
        const b = scheduled[j];
        if (
          (a.employeeEmail || a.employeeName) !== (b.employeeEmail || b.employeeName) &&
          hasDateOverlap(a.startDate, a.endDate, b.startDate, b.endDate)
        ) {
          overlaps.push({
            first: (a.employeeName || 'Member').split(' ')[0],
            second: (b.employeeName || 'Member').split(' ')[0],
            window: `${formatHumanDate(a.startDate)}`,
          });
        }
      }
    }

    const breakdown = Object.entries(
      leaves.reduce<Record<string, number>>((acc, item) => {
        const key = item.leaveType || 'Other';
        acc[key] = (acc[key] || 0) + (Number(item.daysCount) || 1);
        return acc;
      }, {})
    )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    return {
      pendingCount: pending,
      approvedCount: approved,
      rejectedCount: rejected,
      totalCoveredDays: coveredDays,
      scheduledLeaves: scheduled,
      uniqueMembersOff: membersOff,
      overlapPairs: overlaps,
      categoryBreakdown: breakdown,
      maxCategoryDays: Math.max(1, ...breakdown.map(([, d]) => d)),
    };
  }, [leaves]);

  const filteredLeaves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaves.filter((item) => {
      const matchStatus = statusFilter === 'All' || item.status === statusFilter;
      const matchSearch =
        !q ||
        (item.employeeName || '').toLowerCase().includes(q) ||
        (item.employeeEmail || '').toLowerCase().includes(q) ||
        (item.leaveType || '').toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q) ||
        (item.leaveId || '').toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [leaves, statusFilter, searchQuery]);

  return (
    <div className="flex-1 flex flex-col min-h-full bg-[#FAFAFB] dark:bg-zinc-950">
      {/* ── Architectural Header & Unified Apple Telemetry Strip ── */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 px-6 sm:px-8 pt-7 pb-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">People</span>
                <span className="text-zinc-300 dark:text-zinc-700 text-xs">/</span>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                  Time Off & Coverage
                </span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-zinc-950 dark:text-white leading-tight">
                Leave & PTO Management
              </h1>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
                {roleMeta.pageSubtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowRequestModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold tracking-tight shadow-[0_2px_10px_rgba(0,0,0,0.08)] transition-all cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{roleMeta.ctaLabel}</span>
            </button>
          </div>

          {/* Sculpted 4-Cell Apple Hairline Metric Strip */}
          <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Pending Review
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    pendingCount > 0
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      pendingCount > 0 ? 'bg-amber-500' : 'bg-zinc-400'
                    }`}
                  />
                  {pendingCount > 0 ? 'Action needed' : 'Clear'}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {pendingCount}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {pendingCount === 1 ? 'request awaiting review' : 'requests awaiting review'}
                </span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Approved Leaves
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {approvedCount}
                </span>
                <span className="text-[11px] text-zinc-400">
                  across {uniqueMembersOff} {uniqueMembersOff === 1 ? 'member' : 'members'}
                </span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Scheduled PTO Days
                </span>
                <CalendarDays className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {totalCoveredDays}d
                </span>
                <span className="text-[11px] text-zinc-400">sprint capacity covered</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Streak Protocol
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-950 dark:text-white">
                  Auto-Protected
                </span>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                  Active
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Main Two-Column Executive Workspace ── */}
      <div className="flex-1 px-6 sm:px-8 py-7">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 Columns: Filter Bar + Request Queue */}
          <div className="lg:col-span-8 space-y-4">
            {flash && (
              <p
                role="status"
                className={`px-4 py-2.5 rounded-xl text-xs flex items-start justify-between gap-3 ${flash.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300'}`}
              >
                <span>{flash.text}</span>
                <button type="button" onClick={() => setFlash(null)} className="underline cursor-pointer shrink-0">
                  Dismiss
                </button>
              </p>
            )}
            {/* Segmented Filter Tabs + Compact Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-full bg-zinc-200/65 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 self-start overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'All', label: 'All', count: leaves.length },
                    { id: 'Pending', label: 'Pending', count: pendingCount },
                    { id: 'Approved', label: 'Approved', count: approvedCount },
                    { id: 'Rejected', label: 'Declined', count: rejectedCount },
                  ] as const
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                          : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[10px] font-semibold tabular-nums px-1.5 rounded-full ${
                          active
                            ? 'bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200'
                            : 'text-zinc-400'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search requests..."
                  className="w-full h-9 pl-9 pr-8 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-zinc-950/10 dark:focus:ring-white/10 focus:border-zinc-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Leave Requests Stream */}
            <div className="space-y-3">
              {filteredLeaves.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-dashed border-zinc-200 dark:border-zinc-800 p-12 text-center space-y-2">
                  <Calendar className="w-7 h-7 text-zinc-300 dark:text-zinc-700 mx-auto" />
                  <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                    No leave requests match this view
                  </p>
                  <p className="text-xs text-zinc-400">
                    Switch filter tabs or clear your search query to see all requests.
                  </p>
                </div>
              ) : (
                filteredLeaves.map((item) => {
                  const avatarTone = getAvatarTone(item.employeeEmail || item.employeeName);
                  const initials = item.employeeName
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();
                  const isPending = item.status === 'Pending';
                  const isApproved = item.status === 'Approved';
                  const isExam = item.leaveType.toLowerCase().includes('exam');

                  return (
                    <div
                      key={item.leaveId}
                      className={`bg-white dark:bg-zinc-900 rounded-2xl border p-5 transition-all duration-200 space-y-3.5 ${
                        isPending
                          ? 'border-zinc-300/90 dark:border-zinc-700 shadow-[0_4px_20px_-8px_rgba(0,0,0,0.08)]'
                          : 'border-zinc-200/75 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      {/* Top Bar: Identity + Schedule & Status */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-full ring-1 flex items-center justify-center font-semibold text-xs shrink-0 ${avatarTone}`}
                          >
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-[14px] font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                                {item.employeeName}
                              </h4>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                  isExam
                                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                                }`}
                              >
                                {item.leaveType}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {item.employeeEmail} · <span className="font-mono">{item.leaveId}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-start">
                          <span className="px-2.5 py-1 rounded-full bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200/75 dark:border-zinc-700/75 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                            {item.daysCount} {item.daysCount === 1 ? 'day' : 'days'}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                              isApproved
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : item.status === 'Rejected'
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                  : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isApproved
                                  ? 'bg-emerald-500'
                                  : item.status === 'Rejected'
                                    ? 'bg-rose-500'
                                    : 'bg-amber-500'
                              }`}
                            />
                            {item.status}
                          </span>
                        </div>
                      </div>

                      {/* Date Itinerary & Editorial Note */}
                      <div className="pl-0 sm:pl-[52px] space-y-2.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600 dark:text-zinc-300">
                          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                            <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                            <span>
                              {formatHumanDate(item.startDate)}
                              {item.endDate && item.endDate !== item.startDate
                                ? ` → ${formatHumanDate(item.endDate)}`
                                : ''}
                            </span>
                          </span>
                          <span className="text-zinc-300 dark:text-zinc-700">·</span>
                          <span className="text-[11px] text-zinc-400">
                            Submitted {formatHumanDate(item.submittedAt)}
                          </span>
                        </div>

                        <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300 border-l-2 border-zinc-200 dark:border-zinc-700 pl-3">
                          {item.reason}
                        </p>

                        {sanitizeAttachmentUrl(item.documentUrl) && (
                          <div className="pt-0.5">
                            <a
                              href={sanitizeAttachmentUrl(item.documentUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={
                                item.documentUrl?.startsWith('data:')
                                  ? item.documentName || 'supporting-document'
                                  : undefined
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100/80 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-zinc-700 hover:text-indigo-700 dark:text-zinc-300 dark:hover:text-indigo-300 text-[11px] font-medium transition-colors"
                            >
                              <Paperclip className="w-3 h-3" />
                              <span>{item.documentName || 'View Supporting Document'}</span>
                              <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                            </a>
                          </div>
                        )}
                      </div>

                      {/* Clean Action / Status Footer */}
                      <div className="pl-0 sm:pl-[52px] pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                          {item.streakProtected ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium inline-flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Streak Protected</span>
                            </span>
                          ) : (
                            <span className="text-zinc-400 inline-flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                {isPending
                                  ? 'Awaiting approval & streak lock'
                                  : 'No streak adjustment applied'}
                              </span>
                            </span>
                          )}
                          {item.tasksRescheduled > 0 && (
                            <span className="text-zinc-500 dark:text-zinc-400">
                              · {item.tasksRescheduled}{' '}
                              {item.tasksRescheduled === 1 ? 'quest' : 'quests'} handed over or extended
                            </span>
                          )}
                          {item.rebalance && item.rebalance.waiting > 0 && item.status === 'Approved' && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-medium">
                              {item.rebalance.waiting} {item.rebalance.waiting === 1 ? 'quest needs' : 'quests need'} a new owner
                            </span>
                          )}
                          {item.rebalance && item.rebalance.conflicts > 0 && item.status === 'Approved' && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 font-medium">
                              {item.rebalance.conflicts} meeting {item.rebalance.conflicts === 1 ? 'conflict' : 'conflicts'}
                            </span>
                          )}
                          {item.rebalance && Object.values(item.rebalance.steps).includes('failed') && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 font-medium">
                              Some notices failed, retrying
                            </span>
                          )}
                          {item.status !== 'Approved' && item.rebalance && item.rebalance.tasksLeftWithCovers > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-medium">
                              {item.rebalance.tasksLeftWithCovers} {item.rebalance.tasksLeftWithCovers === 1 ? 'quest is' : 'quests are'} still with covers
                            </span>
                          )}
                        </div>

                        {!isPending && (
                          <div className="flex flex-wrap items-center gap-2">
                            {item.status === 'Approved' && (item.employeeEmail || '').toLowerCase() === (user?.email || '').toLowerCase() && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await ApiService.downloadLeaveIcs(item.leaveId);
                                  if (!ok) setFlash({ tone: 'error', text: 'Could not download the calendar invite.' });
                                }}
                                className="px-3 py-1.5 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                              >
                                Calendar invite
                              </button>
                            )}
                            {PERMISSIONS.canApproveLeaves(user) && item.rebalance && (item.status === 'Approved' || item.rebalance.tasksLeftWithCovers > 0) && (
                              <button
                                type="button"
                                onClick={() => setHandoverLeave(item)}
                                className="px-3 py-1.5 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium cursor-pointer"
                              >
                                {item.rebalance.waiting > 0 ? 'Review handover' : item.status === 'Approved' ? 'View handover' : 'Return quests'}
                              </button>
                            )}
                          </div>
                        )}

                        {isPending && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCheckImpact(item)}
                              disabled={impactLoading === item.leaveId}
                              className="px-3 py-1.5 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Sparkles className="w-3 h-3 text-indigo-500" />
                              <span>
                                {impactLoading === item.leaveId ? 'Analyzing...' : 'Task Impact'}
                              </span>
                            </button>

                            {!PERMISSIONS.canApproveLeaves(user) ? (
                              <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 rounded-full">
                                Awaiting manager review
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleReject(item.leaveId)}
                                  className="px-3.5 py-1.5 rounded-full text-zinc-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 text-xs font-medium transition-colors cursor-pointer"
                                >
                                  Decline
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApprove(item.leaveId)}
                                  className="px-4 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer "
                                >
                                  <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                                  <span>Approve</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Capacity & Task Impact Analysis */}
                      {impactMap[item.leaveId] && (
                        <div className="sm:ml-[52px] p-4 rounded-xl bg-zinc-50/90 dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 text-xs space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                              Capacity & Task Impact Analysis
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                                impactMap[item.leaveId].riskLevel === 'High'
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : impactMap[item.leaveId].riskLevel === 'Medium'
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {impactMap[item.leaveId].riskLevel} Risk
                            </span>
                          </div>
                          <p className="text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                            {impactMap[item.leaveId].recommendation}
                          </p>
                          {impactMap[item.leaveId].impactedTasks?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {impactMap[item.leaveId].impactedTasks.map((t) => (
                                <span
                                  key={t.taskId}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700/80 text-[10px] font-medium text-zinc-700 dark:text-zinc-300"
                                >
                                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                                    {t.taskId}
                                  </span>
                                  <span className="truncate max-w-[200px]">{t.title}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right 4 Columns: OOO Schedule & Org Coverage Rail */}
          <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
            {/* Upcoming Out-of-Office Calendar Card */}
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[13px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                    Out-of-Office Schedule
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Chronological team availability timeline
                  </p>
                </div>
                <span className="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  {scheduledLeaves.length}
                </span>
              </div>

              {scheduledLeaves.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-400">
                  No scheduled absences right now.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                  {scheduledLeaves.map((entry) => {
                    const { month, day } = getMiniDateParts(entry.startDate);
                    const isEntryApproved = entry.status === 'Approved';
                    return (
                      <div
                        key={`ooo-${entry.leaveId}`}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/60 dark:border-zinc-800/80"
                      >
                        <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700/80 flex flex-col items-center justify-center shrink-0">
                          <span className="text-[8px] font-bold tracking-wider text-rose-500 leading-none">
                            {month}
                          </span>
                          <span className="text-sm font-bold text-zinc-900 dark:text-white leading-tight tabular-nums">
                            {day}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {entry.employeeName}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {entry.leaveType} · {entry.daysCount}d
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                            isEntryApproved
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isEntryApproved ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {entry.status}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Overlap & Category Mix Card */}
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                  Coverage Health
                </h3>
                {overlapPairs.length === 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                    0 Overlaps
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                    {overlapPairs.length} Overlap{overlapPairs.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {overlapPairs.length === 0 ? (
                <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  All scheduled leaves occur on non-overlapping dates — sprint handoff coverage remains clean.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {overlapPairs.slice(0, 3).map((pair, idx) => (
                    <div
                      key={idx}
                      className="px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-200"
                    >
                      {pair.first} &amp; {pair.second} overlap around {pair.window}
                    </div>
                  ))}
                </div>
              )}

              {categoryBreakdown.length > 0 && (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                    Days by Category
                  </span>
                  {categoryBreakdown.map(([cat, days]) => {
                    const pct = Math.round((days / maxCategoryDays) * 100);
                    return (
                      <div key={cat} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate">
                            {cat}
                          </span>
                          <span className="font-mono text-zinc-400 tabular-nums">{days}d</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-zinc-900 dark:bg-zinc-200 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Streak Protection Card */}
            <div className="rounded-2xl bg-zinc-950 dark:bg-zinc-900 border border-zinc-800 p-5 text-white space-y-2.5 ">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-semibold tracking-tight">Streak Freeze Policy</span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                {roleMeta.shieldNote}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Submit Leave Modal */}
      {handoverLeave && (
        <LeaveHandoverModal
          leave={handoverLeave}
          onClose={() => setHandoverLeave(null)}
          onDone={(message) => void handleHandoverDone(message)}
        />
      )}

      {showRequestModal && (() => {
        const getCategoryMeta = (key: LeaveCategoryKey): LeaveCategoryConfigItem =>
          roleTier === 'executive' && key === 'Conference'
            ? EXECUTIVE_CONFERENCE_OVERRIDE
            : LEAVE_CATEGORY_CONFIG[key];
        const categoryMeta = getCategoryMeta(leaveType);
        const totalDays = computeInclusiveDays(startDate, endDate);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
            onClick={() => { setShowRequestModal(false); resetLeaveForm(); }}
          >
            <div
              className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 max-w-lg w-full flex flex-col max-h-[90vh] overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                <div>
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white">{roleMeta.modalTitle}</h3>
                  <p className="text-[11px] text-zinc-400">{roleMeta.modalSubtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => { setShowRequestModal(false); resetLeaveForm(); }}
                  className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitRequest} className="p-6 space-y-4 overflow-y-auto flex-1">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Leave Category
                  </label>
                  <div className="relative">
                    <select
                      value={leaveType}
                      onChange={(e) => setLeaveType(e.target.value as LeaveCategoryKey)}
                      className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 cursor-pointer"
                    >
                      {roleMeta.allowedCategories.map((key) => (
                        <option key={key} value={key}>
                          {getCategoryMeta(key).label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                {leaveType === 'Other' && (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Specify Category / Type <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customCategoryLabel}
                      onChange={(e) => setCustomCategoryLabel(e.target.value)}
                      placeholder="e.g. Visa Biometrics, Jury Duty, Home Relocation..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Leave Window
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 tabular-nums">
                      {totalDays} {totalDays === 1 ? 'day' : 'days'} total
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400 mb-1">Start Date</label>
                      <DatePicker
                        value={startDate}
                        onChange={(next) => {
                          setStartDate(next);
                          if (next > endDate) setEndDate(next);
                        }}
                        align="left"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400 mb-1">End Date</label>
                      <DatePicker
                        value={endDate}
                        onChange={(next) => setEndDate(next < startDate ? startDate : next)}
                        align="right"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Reason & Handover Details <span className="text-rose-500">*</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {categoryMeta.presets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setReason((prev) =>
                            prev.trim() ? (prev.includes(preset) ? prev : `${prev.trim()} — ${preset}`) : preset
                          )
                        }
                        className="px-2.5 py-1 rounded-full bg-zinc-100/80 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-[11px] font-medium text-zinc-600 hover:text-indigo-700 dark:text-zinc-300 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-end">
                    <VoiceMicButton
                      label="Dictate Reason"
                      promptHint="Employee leave or PTO request reason and handoff notes."
                      onTranscript={(t) =>
                        setReason((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
                      }
                    />
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={categoryMeta.placeholder}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs leading-relaxed placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 resize-y"
                  />
                </div>

                {/* Optional Supporting Document */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                      <Paperclip className="w-3 h-3" />
                      <span>Supporting Document</span>
                      <span className="font-normal lowercase text-zinc-400">(optional)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setDocMode((m) => (m === 'upload' ? 'link' : 'upload'));
                        setDocumentName('');
                        setDocumentUrl('');
                        setDocError(null);
                      }}
                      className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {docMode === 'upload' ? 'Paste URL instead' : 'Upload file instead'}
                    </button>
                  </div>

                  <input
                    ref={docInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,application/pdf,image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleDocumentFile(f);
                    }}
                    className="hidden"
                  />

                  {docMode === 'upload' ? (
                    documentUrl ? (
                      <div className="px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">
                            {documentName}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setDocumentName(''); setDocumentUrl(''); }}
                          className="p-1 rounded-full text-zinc-400 hover:text-rose-500 cursor-pointer"
                          aria-label="Remove document"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        className="w-full rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 hover:border-indigo-400 px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">
                              Attach {categoryMeta.docHint}
                            </p>
                            <p className="text-[10px] text-zinc-400 truncate">
                              PDF, PNG, JPG, or DOCX up to 2 MB
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 shrink-0">
                          Browse
                        </span>
                      </button>
                    )
                  ) : (
                    <div className="relative">
                      <Link2 className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={documentUrl}
                        onChange={(e) => {
                          setDocumentUrl(e.target.value);
                          setDocumentName('External Supporting Link');
                        }}
                        placeholder={`https://drive.google.com/... (${categoryMeta.docHint})`}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                      />
                    </div>
                  )}

                  {docError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">{docError}</p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-500/10 text-indigo-800 dark:text-indigo-300 text-[11px] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{roleMeta.shieldNote}</span>
                </div>

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-zinc-100 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => { setShowRequestModal(false); resetLeaveForm(); }}
                    className="px-4 py-2 rounded-full text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    {roleMeta.submitLabel}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

