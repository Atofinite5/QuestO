import React, { useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  CalendarOff, Plus, Check, X, ShieldCheck,
  Clock, Calendar, User, ArrowRight, AlertCircle, Sparkles,
  ChevronDown, Upload, FileText, Paperclip, ExternalLink, Link2
} from 'lucide-react';
import { LeaveRequest } from '../../types';
import { ApiService, LeaveImpactResult } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { PageHeader } from '../../components/ui/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { DatePicker } from '../../components/ui/DatePicker';
import { PERMISSIONS } from '../../lib/permissions';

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
  if (role === 'INTERN') return 'intern';
  if (role === 'CEO' || role === 'CTO' || role === 'SUPER_ADMIN') return 'executive';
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
    shieldNote: 'Upon approval, your standup streak is frozen and active quest deadlines are adjusted automatically.',
    submitLabel: 'Submit Request',
  },
  intern: {
    pageSubtitle: 'Submit student exam leave or PTO with streak-freezing protection and automated task rescheduling.',
    ctaLabel: 'Submit Leave / Exam PTO',
    modalTitle: 'Submit Leave / Exam PTO',
    modalSubtitle: 'Attach optional exam timetable or supporting proof and handover details for fast approval.',
    allowedCategories: ['Exam / Study', 'Sick', 'Vacation', 'Personal', 'Conference', 'Emergency', 'Other'],
    defaultCategory: 'Exam / Study',
    shieldNote: 'Upon approval, your standup streak is automatically frozen and active task deadlines will be pushed forward.',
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
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [impactMap, setImpactMap] = useState<Record<string, LeaveImpactResult>>({});
  const [impactLoading, setImpactLoading] = useState<string | null>(null);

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
  const [startDate, setStartDate] = useState('2026-09-28');
  const [endDate, setEndDate] = useState('2026-09-30');
  const [reason, setReason] = useState('');
  const [docMode, setDocMode] = useState<'upload' | 'link'>('upload');
  const [documentName, setDocumentName] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [docError, setDocError] = useState<string | null>(null);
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
    setLeaveType(roleMeta.defaultCategory);
    setCustomCategoryLabel('');
    setReason('');
    setDocMode('upload');
    setDocumentName('');
    setDocumentUrl('');
    setDocError(null);
  };

  const handleApprove = async (leaveId: string) => {
    const targetLeave = leaves.find(l => l.leaveId === leaveId);
    confetti({ particleCount: 50, spread: 60, origin: { y: 0.6 } });
    await ApiService.updateLeaveStatus(leaveId, 'Approved', user?.email || 'cto@questo.app');
    if (targetLeave) {
      addNotification({
        title: `🌴 Leave Approved (${targetLeave.leaveId})`,
        message: `Your ${targetLeave.leaveType} leave (${targetLeave.startDate} – ${targetLeave.endDate}) was approved with streak protection.`,
        type: 'leave',
        actionUrl: '/app/leaves',
        targetEmails: [targetLeave.employeeEmail],
        targetNames: [targetLeave.employeeName],
      });
    }
    await loadLeaves();
  };

  const handleReject = async (leaveId: string) => {
    const targetLeave = leaves.find(l => l.leaveId === leaveId);
    await ApiService.updateLeaveStatus(leaveId, 'Rejected', user?.email || 'cto@questo.app');
    if (targetLeave) {
      addNotification({
        title: `📋 Leave Update (${targetLeave.leaveId})`,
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
    if (!reason.trim()) return;

    const resolvedCategory =
      leaveType === 'Other' && customCategoryLabel.trim()
        ? `Other: ${customCategoryLabel.trim()}`
        : leaveType;
    const trimmedDocUrl = documentUrl.trim();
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
      title: `🌴 Leave Request Submitted by ${newLeave.employeeName}`,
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
  };

  const pendingCount = leaves.filter(l => l.status === 'Pending').length;
  const approvedCount = leaves.filter(l => l.status === 'Approved').length;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Leave & PTO Management"
        subtitle={roleMeta.pageSubtitle}
        action={
          <button
            onClick={() => setShowRequestModal(true)}
            className="px-4 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{roleMeta.ctaLabel}</span>
          </button>
        }
      />

      {/* KPI Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <span className="text-[11px] font-semibold uppercase text-zinc-400">Pending Requests</span>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">{pendingCount}</p>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <span className="text-[11px] font-semibold uppercase text-zinc-400">Approved Leaves</span>
          <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{approvedCount}</p>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-sm">
          <span className="text-[11px] font-semibold uppercase text-zinc-400">Streak Freeze Protocol</span>
          <p className="text-sm font-medium text-indigo-600 dark:text-indigo-400 mt-2 flex items-center gap-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Streaks guaranteed against reset</span>
          </p>
        </div>
      </div>

      {/* Leave Requests Cards List */}
      <div className="space-y-4">
        {leaves.map((item) => (
          <div
            key={item.leaveId}
            className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 shadow-sm space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-cyan-500 to-blue-600 text-white flex items-center justify-center font-bold text-xs">
                  {item.employeeName.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                    {item.employeeName}
                  </h4>
                  <span className="text-[10px] text-zinc-400">
                    {item.employeeEmail} • ID: {item.leaveId}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge color={item.leaveType === 'Exam / Study' ? 'purple' : 'blue'}>
                  {item.leaveType}
                </Badge>
                <Badge color={item.status === 'Approved' ? 'emerald' : item.status === 'Rejected' ? 'rose' : 'yellow'}>
                  {item.status}
                </Badge>
              </div>
            </div>

            <div className="text-xs text-zinc-700 dark:text-zinc-300 space-y-2">
              <div className="flex items-center gap-4 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                <span>📅 {item.startDate} to {item.endDate} ({item.daysCount} {item.daysCount === 1 ? 'day' : 'days'})</span>
                <span>Submitted: {item.submittedAt.substring(0, 10)}</span>
              </div>
              <p className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800/80 text-zinc-700 dark:text-zinc-300">
                "{item.reason}"
              </p>
              {item.documentUrl && (
                <div className="flex items-center">
                  <a
                    href={item.documentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={item.documentUrl.startsWith('data:') ? item.documentName || 'supporting-document' : undefined}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-zinc-700 hover:text-indigo-700 dark:text-zinc-300 dark:hover:text-indigo-300 text-[11px] font-medium transition-colors"
                  >
                    <Paperclip className="w-3 h-3" />
                    <span>{item.documentName || 'View Supporting Document'}</span>
                    <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                  </a>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                {item.streakProtected ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Streak Frozen & Protected
                  </span>
                ) : (
                  <span>Pending streak freeze confirmation</span>
                )}
                {item.tasksRescheduled > 0 && (
                  <span className="text-indigo-600 dark:text-indigo-400">
                    • {item.tasksRescheduled} task deadlines auto-extended
                  </span>
                )}
              </div>

              {item.status === 'Pending' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCheckImpact(item)}
                    disabled={impactLoading === item.leaveId}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/20 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{impactLoading === item.leaveId ? 'Checking...' : 'Check Task Impact'}</span>
                  </button>
                  {!PERMISSIONS.canApproveLeaves(user?.role) ? (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-500/20">
                      Pending review by Manager & Leadership
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApprove(item.leaveId)}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve (Freeze Streak)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReject(item.leaveId)}
                        className="px-3 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {impactMap[item.leaveId] && (
              <div className="mt-2 p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-500/20 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    Capacity & Task Impact Analysis
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    impactMap[item.leaveId].riskLevel === 'High' ? 'bg-rose-500/15 text-rose-600' :
                    impactMap[item.leaveId].riskLevel === 'Medium' ? 'bg-amber-500/15 text-amber-600' :
                    'bg-emerald-500/15 text-emerald-600'
                  }`}>
                    {impactMap[item.leaveId].riskLevel} Risk
                  </span>
                </div>
                <p className="text-[11px] text-zinc-700 dark:text-zinc-300">{impactMap[item.leaveId].recommendation}</p>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Submit Leave Modal */}
      {showRequestModal && (() => {
        const getCategoryMeta = (key: LeaveCategoryKey): LeaveCategoryConfigItem =>
          roleTier === 'executive' && key === 'Conference'
            ? EXECUTIVE_CONFERENCE_OVERRIDE
            : LEAVE_CATEGORY_CONFIG[key];
        const categoryMeta = getCategoryMeta(leaveType);
        const totalDays = computeInclusiveDays(startDate, endDate);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
            onClick={() => { setShowRequestModal(false); resetLeaveForm(); }}
          >
            <div
              className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 max-w-lg w-full flex flex-col max-h-[90vh] overflow-hidden shadow-2xl"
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

