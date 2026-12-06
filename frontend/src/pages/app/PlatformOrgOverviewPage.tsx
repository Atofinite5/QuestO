import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Users,
  CheckCircle2,
  ClipboardList,
  Activity,
  Award,
  AlertTriangle,
  CalendarOff,
  Video,
  UserPlus,
  ShieldCheck,
  Search,
  RefreshCw,
  Eye,
  Lock,
  Unlock,
  KeyRound,
  Building2,
  Flame,
  Layers,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiService, TenantOrgItem } from '../../services/api';
import type { UserRole } from '../../types';

type OverviewData = Awaited<ReturnType<typeof ApiService.getOrganizationOverview>>;
type OrgMemberRow = NonNullable<OverviewData['members']>[number];

const ROLE_BADGE: Record<string, string> = {
  SUPER_ADMIN: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  CEO: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  CTO: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  CMO: 'bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-500/15 dark:text-pink-300 dark:border-pink-500/30',
  CBO: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30',
  HR: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30',
  TEAM_LEAD: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  DEVELOPER: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30',
  ENGINEER: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
  MARKETER: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:border-fuchsia-500/30',
  OTHER: 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  INTERN: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
  TRIAL_CANDIDATE: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30',
};

export const PlatformOrgOverviewPage: React.FC = () => {
  const { orgId } = useParams<{ orgId: string }>();
  const navigate = useNavigate();
  const { enterTenantOrg, impersonateMember, setImpersonateVisitAll } = useAuth();

  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'ALL' | 'Active' | 'Invited' | 'Suspended'>('ALL');
  const [activeTab, setActiveTab] = useState<'overview' | 'tasks' | 'standups' | 'people' | 'audit'>('overview');

  const loadOverview = async () => {
    if (!orgId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await ApiService.getOrganizationOverview(orgId);
      if (!res.ok) {
        setErrorMsg(res.message || 'Unable to load organization details.');
      } else {
        setData(res);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [orgId]);

  const org: TenantOrgItem | undefined = data?.organization;
  const stats = data?.stats;
  const members = data?.members || [];
  const ws = data?.workspaceDetails;

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const matchSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        m.position.toLowerCase().includes(q);
      const matchStatus = memberStatusFilter === 'ALL' || m.status === memberStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [members, memberSearch, memberStatusFilter]);

  const handleImpersonate = (member: OrgMemberRow, visitAll: boolean) => {
    if (!org || org.status === 'SUSPENDED') return;
    setImpersonateVisitAll(visitAll);
    enterTenantOrg(org);
    impersonateMember({
      email: member.email,
      name: member.name,
      role: member.role as UserRole,
      position: member.position,
      permissions: member.permissions,
      isCreator: member.isCreator,
    });
    navigate('/app');
  };

  const handleOpenAsSuperAdmin = (path = '/app') => {
    if (!org || org.status === 'SUSPENDED') return;
    setImpersonateVisitAll(true);
    enterTenantOrg(org);
    navigate(path);
  };

  if (loading && !data) {
    return (
      <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950 p-8">
        <div className="max-w-7xl mx-auto space-y-4">
          <div className="h-8 w-56 rounded-lg bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 animate-pulse" />
            ))}
          </div>
          <div className="h-80 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (errorMsg && !org) {
    return (
      <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950 p-8">
        <div className="max-w-2xl mx-auto rounded-2xl bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-900 p-6 space-y-4">
          <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/app/platform')}
              className="px-4 py-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
            >
              ← Back to Organizations
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="px-4 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950 pb-12">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/80 dark:border-zinc-800 px-6 sm:px-8 pt-6 pb-5">
        <div className="max-w-7xl mx-auto space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate('/app/platform')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Organizations &amp; Limits</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOverview()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={!org || org.status === 'SUSPENDED'}
                onClick={() => handleOpenAsSuperAdmin('/app/users')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
                <span>Manage Users</span>
              </button>
              <button
                type="button"
                disabled={!org || org.status === 'SUSPENDED'}
                onClick={() => handleOpenAsSuperAdmin('/app')}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                <span>Open Full Workspace</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Org Title & Meta */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-lg font-bold shrink-0">
                {(org?.name?.[0] || 'O').toUpperCase()}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                    {org?.name}
                  </h1>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                      org?.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                    }`}
                  >
                    {org?.status}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold font-mono">
                    {org?.plan}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                  <span>ID: {org?.id}</span>
                  <span>•</span>
                  <span>Slug: {org?.slug}</span>
                  <span>•</span>
                  <span>Region: {org?.region}</span>
                  <span>•</span>
                  <span>Created: {org?.createdAt || '—'}</span>
                  {org?.rootAdminEmail && (
                    <>
                      <span>•</span>
                      <span>Creator: {org.rootAdminEmail}</span>
                    </>
                  )}
                  {ws?.inviteCode && (
                    <>
                      <span>•</span>
                      <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                        Code: {ws.inviteCode}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 6-Card Operational Telemetry Strip */}
          {stats && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Members</span>
                  <Users className="w-3.5 h-3.5 text-indigo-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.totalMembers}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {stats.hierarchyCount} leadership · {stats.contributorCount} contributors
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Quests Done</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.tasksDone}/{stats.tasksTotal}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {stats.completionRate}% complete · {stats.tasksBlocked} blocked
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Daily Standups</span>
                  <ClipboardList className="w-3.5 h-3.5 text-sky-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.eodsTotal}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {stats.eodsUnresolvedBlockers} open blocker{stats.eodsUnresolvedBlockers === 1 ? '' : 's'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Velocity &amp; Trust</span>
                  <Award className="w-3.5 h-3.5 text-amber-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.totalXp.toLocaleString()} XP
                </p>
                <p className="text-[10px] text-zinc-400">{stats.avgReliability}% avg reliability</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Hiring &amp; PTO</span>
                  <UserPlus className="w-3.5 h-3.5 text-violet-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.applicantsTotal} / {stats.leavesTotal}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {stats.applicantsPending} cand. · {stats.leavesPending} pending PTO
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Calls &amp; Audit</span>
                  <Activity className="w-3.5 h-3.5 text-rose-500" />
                </div>
                <p className="text-xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                  {stats.meetingsTotal} / {stats.securityEventsCount}
                </p>
                <p className="text-[10px] text-zinc-400">
                  {stats.meetingsScheduled} scheduled · {stats.securityEventsCount} logs
                </p>
              </div>
            </div>
          )}

          {/* View Tabs */}
          <div className="inline-flex flex-wrap p-1 rounded-full bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700">
            {[
              { id: 'overview', label: `Members & Complete Overview (${members.length})` },
              { id: 'tasks', label: `Quests & Execution (${data?.recentTasks?.length || 0})` },
              { id: 'standups', label: `Standups & Blockers (${data?.recentStandups?.length || 0})` },
              { id: 'people', label: `Talent, Leaves & Meetings` },
              { id: 'audit', label: `Workspace Config & Audit (${data?.recentAudit?.length || 0})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as any)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-6 sm:px-8 pt-6 space-y-6">
        {(activeTab === 'overview' || activeTab === 'tasks') && stats && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-500" />
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Workflow &amp; Quest Pipeline Usage
                </h2>
              </div>
              <span className="text-xs font-mono text-zinc-500">
                Compute Used: {org?.aiTokensUsed || '0'} · {stats.completionRate}% overall completion
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
              {[
                { label: 'Backlog', count: stats.tasksBacklog, cls: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200' },
                { label: 'Ready', count: stats.tasksReady, cls: 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300' },
                { label: 'In Progress', count: stats.tasksInProgress, cls: 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
                { label: 'In Review', count: stats.tasksInReview, cls: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300' },
                { label: 'Done', count: stats.tasksDone, cls: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
                { label: 'Blocked', count: stats.tasksBlocked, cls: 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300' },
              ].map((s) => (
                <div key={s.label} className={`p-3 rounded-xl ${s.cls}`}>
                  <p className="text-[11px] font-medium opacity-80">{s.label}</p>
                  <p className="text-lg font-bold tabular-nums mt-0.5">{s.count}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Members & Impersonation Directory */}
        {activeTab === 'overview' && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 overflow-hidden">
            <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Organization Members &amp; Work Activity ({filteredMembers.length})
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Click <strong>Impersonate (All Pages)</strong> to test every org page as that user, or <strong>Strict View</strong> to see their exact permission-scoped view.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Filter member or role..."
                    className="h-8 pl-8 pr-3 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-400"
                  />
                </div>
                {(['ALL', 'Active', 'Invited', 'Suspended'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setMemberStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      memberStatusFilter === st
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-400">
                No members match your filter in this organization.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 text-zinc-400 font-semibold">
                      <th className="text-left px-5 py-3">Member</th>
                      <th className="text-left px-3 py-3">Role &amp; Access</th>
                      <th className="text-left px-3 py-3">Status &amp; Login</th>
                      <th className="text-left px-3 py-3">XP / Streak / Trust</th>
                      <th className="text-left px-3 py-3">Quests Work</th>
                      <th className="text-left px-3 py-3">Standups &amp; Blockers</th>
                      <th className="text-right px-5 py-3">Impersonate View</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {filteredMembers.map((m) => (
                      <tr key={m.email} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/30">
                        <td className="px-5 py-3.5">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-zinc-950 dark:text-white">{m.name}</span>
                              {m.isCreator && (
                                <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-bold uppercase">
                                  Creator
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-[10px] text-zinc-400">{m.email}</p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {m.position} · {m.department}
                            </p>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 space-y-1">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-semibold font-mono ${
                              ROLE_BADGE[m.role] || ROLE_BADGE.OTHER
                            }`}
                          >
                            {m.role}
                          </span>
                          <p className="text-[10px] text-zinc-400">{m.permissions.length}/10 permissions</p>
                        </td>
                        <td className="px-3 py-3.5 space-y-0.5">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              m.status === 'Active'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : m.status === 'Invited'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                            }`}
                          >
                            {m.status}
                          </span>
                          <p className="text-[10px] text-zinc-400 font-mono">
                            {m.lastLoginAt ? `Last: ${m.lastLoginAt.slice(0, 16)}` : m.joinedAt ? `Joined: ${m.joinedAt}` : 'Never logged in'}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="space-y-0.5 font-mono">
                            <p className="text-zinc-900 dark:text-white font-semibold">
                              Lv {m.level} · {m.totalXp.toLocaleString()} XP
                            </p>
                            <p className="text-[10px] text-zinc-500 flex items-center gap-1">
                              <Flame className="w-3 h-3 text-amber-500" />
                              <span>{m.streakDays}d streak · {m.deliveryReliability}% trust</span>
                            </p>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-mono">
                          <p className="text-zinc-900 dark:text-white">
                            {m.tasksDone}/{m.tasksTotal} Done
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {m.tasksInProgress} active{m.tasksBlocked > 0 ? ` · ${m.tasksBlocked} blocked` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <p className="font-mono text-zinc-800 dark:text-zinc-200">
                            {m.standupsCount} check-ins
                          </p>
                          {m.hasActiveBlocker ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Active Blocker</span>
                            </span>
                          ) : m.latestMood ? (
                            <p className="text-[10px] text-zinc-400">{m.latestMood}</p>
                          ) : (
                            <p className="text-[10px] text-zinc-400">No standups yet</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={!org || org.status === 'SUSPENDED'}
                              onClick={() => handleImpersonate(m, true)}
                              title={`Impersonate ${m.name} with all org pages unlocked (Dev mode)`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Impersonate</span>
                              <Unlock className="w-2.5 h-2.5 opacity-70" />
                            </button>
                            <button
                              type="button"
                              disabled={!org || org.status === 'SUSPENDED'}
                              onClick={() => handleImpersonate(m, false)}
                              title={`Preview strictly what ${m.name}'s permissions allow`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              <span>Strict</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Recent Standups Feed (shown in overview bottom & standups tab) */}
        {(activeTab === 'overview' || activeTab === 'standups') && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Recent Daily Standups &amp; Blockers ({data?.recentStandups?.length || 0})
            </h2>
            {!data?.recentStandups?.length ? (
              <p className="text-xs text-zinc-400">No daily standups logged yet in this organization.</p>
            ) : (
              <div className="space-y-2.5">
                {data.recentStandups.map((e) => (
                  <div
                    key={e.updateId}
                    className="p-3.5 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/50 border border-zinc-200/70 dark:border-zinc-800 space-y-1.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-950 dark:text-white">{e.internName}</span>
                        <span className="font-mono text-[10px] text-zinc-400">{e.internEmail}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        {e.hasBlocker && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300 font-semibold">
                            Blocker
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 font-mono">
                          {e.reviewStatus || e.sentimentHealth}
                        </span>
                        <span className="font-mono text-zinc-400">{e.timestamp}</span>
                      </div>
                    </div>
                    <p className="text-zinc-700 dark:text-zinc-300">
                      <strong>Done:</strong> {e.doneYesterday}
                    </p>
                    <p className="text-zinc-600 dark:text-zinc-400">
                      <strong>Next:</strong> {e.plannedToday}
                    </p>
                    {e.hasBlocker && e.blockers && (
                      <p className="text-rose-600 dark:text-rose-400">
                        <strong>Blocker:</strong> {e.blockers}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Recent Tasks */}
        {(activeTab === 'overview' || activeTab === 'tasks') && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Active &amp; Recent Quests ({data?.recentTasks?.length || 0})
            </h2>
            {!data?.recentTasks?.length ? (
              <p className="text-xs text-zinc-400">No tasks or quests created yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-400 font-semibold">
                      <th className="text-left py-2 pr-3">ID</th>
                      <th className="text-left py-2 pr-3">Quest</th>
                      <th className="text-left py-2 pr-3">Assignee</th>
                      <th className="text-left py-2 pr-3">Stage</th>
                      <th className="text-left py-2 pr-3">Priority</th>
                      <th className="text-right py-2">XP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                    {data.recentTasks.map((t) => (
                      <tr key={t.taskId}>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-500">{t.taskId}</td>
                        <td className="py-2.5 pr-3 font-medium text-zinc-900 dark:text-white">{t.title}</td>
                        <td className="py-2.5 pr-3 text-zinc-600 dark:text-zinc-300">{t.assignee || t.assigneeEmail || 'Unassigned'}</td>
                        <td className="py-2.5 pr-3">
                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 font-mono text-[10px]">
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-500">{t.priority}</td>
                        <td className="py-2.5 text-right font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                          +{t.xpBounty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Talent, Leaves & Meetings */}
        {(activeTab === 'overview' || activeTab === 'people') && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Leaves &amp; PTO</h3>
                <CalendarOff className="w-4 h-4 text-amber-500" />
              </div>
              {!data?.recentLeaves?.length ? (
                <p className="text-xs text-zinc-400">No leave requests recorded.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.recentLeaves.slice(0, 6).map((l) => (
                    <div key={l.leaveId} className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold truncate text-zinc-900 dark:text-white">{l.employeeName}</p>
                        <p className="text-[10px] text-zinc-400 font-mono">
                          {l.startDate} → {l.endDate} ({l.daysRequested}d)
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-[10px] font-semibold shrink-0">
                        {l.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Talent Pipeline</h3>
                <UserPlus className="w-4 h-4 text-indigo-500" />
              </div>
              {!data?.recentApplicants?.length ? (
                <p className="text-xs text-zinc-400">No candidates in pipeline.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.recentApplicants.slice(0, 6).map((a) => (
                    <div key={a.appId} className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold truncate text-zinc-900 dark:text-white">{a.name}</p>
                        <p className="text-[10px] text-zinc-400 truncate">{a.role} · {a.email}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[10px] font-semibold shrink-0">
                        {a.decision}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Meetings</h3>
                <Video className="w-4 h-4 text-emerald-500" />
              </div>
              {!data?.recentMeetings?.length ? (
                <p className="text-xs text-zinc-400">No meetings scheduled.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {data.recentMeetings.slice(0, 6).map((m) => (
                    <div key={m.meetingId} className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold truncate text-zinc-900 dark:text-white">{m.title}</p>
                        <p className="text-[10px] text-zinc-400 font-mono truncate">{m.scheduledAt}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                        {m.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Workspace Config & Audit Log */}
        {(activeTab === 'overview' || activeTab === 'audit') && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Workspace Infrastructure</h3>
                <Building2 className="w-4 h-4 text-indigo-500" />
              </div>
              {ws ? (
                <div className="space-y-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Owner</span>
                    <span className="font-mono text-zinc-900 dark:text-white truncate">{ws.ownerEmail} ({ws.ownerRole})</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Invite Code</span>
                    <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                      <KeyRound className="w-3 h-3" />
                      {ws.inviteCode}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Domain</span>
                    <span className="font-mono text-zinc-900 dark:text-white">{ws.domain || '—'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Teams Configured</span>
                    <span className="font-mono text-zinc-900 dark:text-white">{ws.teams.length}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Pending Invites</span>
                    <span className="font-mono text-zinc-900 dark:text-white">{ws.pendingInvites.length}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Partner Connections</span>
                    <span className="font-mono text-zinc-900 dark:text-white">{ws.connections.length}</span>
                  </div>
                </div>
              ) : (
                <p className="text-zinc-400">Workspace shell hydrates automatically on member sign-in.</p>
              )}
            </div>

            <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Recent Organization Audit &amp; Usage Events ({data?.recentAudit?.length || 0})
                </h3>
                <Activity className="w-4 h-4 text-rose-500" />
              </div>
              {!data?.recentAudit?.length ? (
                <p className="text-xs text-zinc-400">No audit events recorded for this organization yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1 text-xs">
                  {data.recentAudit.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/50 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-zinc-900 dark:text-white">{ev.action}</span>
                        <span className="mx-1.5 text-zinc-400">·</span>
                        <span className="text-zinc-600 dark:text-zinc-300">{ev.actorEmail}</span>
                        <span className="ml-1.5 text-[10px] font-mono text-zinc-400">({ev.actorRole})</span>
                      </div>
                      <span className="font-mono text-[10px] text-zinc-400">{ev.createdAt}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
