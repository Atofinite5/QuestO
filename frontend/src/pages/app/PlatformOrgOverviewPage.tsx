import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Users,
  Clock,
  Activity,
  Search,
  RefreshCw,
  Eye,
  KeyRound,
  CreditCard,
  Layers,
  AlertTriangle,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  LogIn,
  Monitor,
  Smartphone,
  Tablet,
  MapPin,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiService, TenantOrgItem } from '../../services/api';
import { LoadingCard } from '../../components/ui/Loading';
import type { UserRole } from '../../types';

type OverviewData = Awaited<ReturnType<typeof ApiService.getOrganizationOverview>>;
type OrgMemberRow = NonNullable<OverviewData['members']>[number];

const PLAN_OPTIONS: TenantOrgItem['plan'][] = ['Starter', 'Growth Scale', 'Enterprise 2.0'];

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
  const [updatingOrg, setUpdatingOrg] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'ALL' | 'Active' | 'Invited' | 'Suspended'>('ALL');
  const [expandedDevicesEmail, setExpandedDevicesEmail] = useState<string | null>(null);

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
  const usage = data?.usage;
  const members = data?.members || [];
  const ws = data?.workspaceDetails;
  const recommendations = data?.recommendations || [];
  const recentUsageEvents = data?.recentUsageEvents || [];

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

  const handleGovernancePatch = async (
    patch: Partial<Pick<TenantOrgItem, 'plan' | 'status'>>,
    label: string
  ) => {
    if (!org || updatingOrg) return;
    setUpdatingOrg(true);
    setErrorMsg('');
    try {
      const updated = await ApiService.updateOrganization(org.id, patch);
      if (updated) {
        setToastMsg(label);
        setTimeout(() => setToastMsg((p) => (p === label ? '' : p)), 2500);
        await loadOverview();
      } else {
        setErrorMsg('Could not update organization settings. Verify your session and try again.');
      }
    } finally {
      setUpdatingOrg(false);
    }
  };

  const handleImpersonate = (member: OrgMemberRow) => {
    if (!org || org.status === 'SUSPENDED') return;
    setImpersonateVisitAll(false);
    enterTenantOrg(org);
    impersonateMember(
      {
        email: member.email,
        name: member.name,
        role: member.role as UserRole,
        position: member.position,
        permissions: member.permissions,
        isCreator: member.isCreator,
      },
      org
    );
    navigate('/app');
  };

  if (loading && !data) {
    return (
      <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950 p-8 flex items-center justify-center">
        <LoadingCard message="Loading organization telemetry..." height="min-h-[420px] max-w-md" />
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

  const roleEntries = Object.entries(usage?.roleBreakdown || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950 pb-12">
      {/* Header & Governance Bar */}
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
              {toastMsg && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{toastMsg}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void loadOverview()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Org Title & Governance Controls */}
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
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                  <span>ID: {org?.id}</span>
                  <span>•</span>
                  <span>Slug: {org?.slug}</span>
                  <span>•</span>
                  <span>Region: {org?.region}</span>
                  <span>•</span>
                  <span>Provisioned: {org?.createdAt || '—'}</span>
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

            {/* Inline Governance Actions (Plan & Suspension) */}
            {org && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Organization plan tier"
                  disabled={updatingOrg}
                  value={org.plan}
                  onChange={(e) =>
                    void handleGovernancePatch(
                      { plan: e.target.value as TenantOrgItem['plan'] },
                      `Updated ${org.name} tier to ${e.target.value}`
                    )
                  }
                  className="h-8 px-3 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  {PLAN_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      Plan: {p}
                    </option>
                  ))}
                </select>
                {org.status === 'SUSPENDED' ? (
                  <button
                    type="button"
                    disabled={updatingOrg}
                    onClick={() => void handleGovernancePatch({ status: 'ACTIVE' }, `Reactivated ${org.name}`)}
                    className="inline-flex items-center gap-1 px-3.5 h-8 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold cursor-pointer"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Reactivate Org</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updatingOrg}
                    onClick={() => void handleGovernancePatch({ status: 'SUSPENDED' }, `Suspended ${org.name}`)}
                    className="inline-flex items-center gap-1 px-3.5 h-8 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                    <span>Suspend Org</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4-Card Platform Usage & Adoption KPI Strip */}
          {usage && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Seats &amp; Roles Provisioned</span>
                  <Users className="w-3.5 h-3.5 text-indigo-500" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                    {usage.totalMembers}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-400">
                    / {usage.seatLimit} ({usage.seatUtilizationPct}%)
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {usage.activeMembers} active · {usage.invitedMembers} invited · {usage.suspendedMembers} suspended
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Active Input Hours</span>
                  <Clock className="w-3.5 h-3.5 text-emerald-500" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                    {usage.totalHoursLogged} hrs
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                    <span>{usage.onlineMembersCount ?? 0} online</span>
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {usage.totalActiveDevices ?? 0} active / {usage.totalTrackedDevices ?? 0} devices · {usage.idleCutoffMinutes ?? 15}m idle cutoff
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Platform Events &amp; Compute</span>
                  <Activity className="w-3.5 h-3.5 text-sky-500" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                    {usage.totalAppEvents}
                  </span>
                  <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                    {usage.aiTokensUsed} AI tokens
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  {usage.pendingPasswordRotations} pending temporary passwords
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/75 dark:border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Subscription &amp; Governance</span>
                  <CreditCard className="w-3.5 h-3.5 text-amber-500" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-zinc-950 dark:text-white">
                    ${usage.monthlyPriceUsd}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-400">/mo</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Tier: {org?.plan} · {recommendations.length} admin notice{recommendations.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Governance & Telemetry Body */}
      <div className="max-w-7xl mx-auto px-6 sm:px-8 pt-6 space-y-6">
        {/* Recommendations / Changes Needed */}
        {recommendations.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Platform Admin Action &amp; Onboarding Signals
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                    rec.severity === 'warn'
                      ? 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/50 text-rose-900 dark:text-rose-200'
                      : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/40 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <p className="font-semibold">{rec.title}</p>
                  <p className="opacity-85 text-[11px]">{rec.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Role Distribution & Module Adoption (Counts Only — Privacy-Respecting) */}
        {usage && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">Role Composition</h2>
                <span className="text-[11px] font-mono text-zinc-400">
                  {usage.hierarchyCount} Hierarchy · {usage.contributorCount} Contributors
                </span>
              </div>
              {roleEntries.length === 0 ? (
                <p className="text-xs text-zinc-400">No members attributed yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {roleEntries.map(([r, count]) => (
                    <div
                      key={r}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                        ROLE_BADGE[r] || ROLE_BADGE.OTHER
                      }`}
                    >
                      <span className="font-mono">{r}</span>
                      <span className="px-1.5 py-0.2 rounded-full bg-white/70 dark:bg-black/25 tabular-nums text-[11px]">
                        {count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-500" />
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Platform Feature Adoption (Volume Only)
                  </h2>
                </div>
                {ws && (
                  <span className="text-[11px] font-mono text-zinc-400">
                    {ws.teamsCount} teams · {ws.pendingInvitesCount} invites
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                {[
                  { label: 'Quests Created', count: usage.moduleAdoption.questsCreated },
                  { label: 'Standups Logged', count: usage.moduleAdoption.standupsSubmitted },
                  { label: 'Meetings Scheduled', count: usage.moduleAdoption.meetingsHosted },
                  { label: 'Leaves Submitted', count: usage.moduleAdoption.leavesRequested },
                  { label: 'Talent Items', count: usage.moduleAdoption.candidatesTracked },
                  { label: 'Audit Events', count: usage.moduleAdoption.auditEventsRecorded },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/60 dark:border-zinc-800"
                  >
                    <p className="text-[10px] text-zinc-500">{item.label}</p>
                    <p className="text-lg font-bold tabular-nums text-zinc-950 dark:text-white mt-0.5">
                      {item.count}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Members Usage, Hours Logged & Impersonation Directory */}
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 overflow-hidden">
          <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Members, Roles, App Hours &amp; Impersonation ({filteredMembers.length})
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Track each user&apos;s role clearance, logins, hours in app, and click <strong>Impersonate View</strong> to inspect their experience.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Filter name, email, role..."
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
              No member telemetry recorded yet for this organization.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 text-zinc-400 font-semibold">
                    <th className="text-left px-5 py-3">Member</th>
                    <th className="text-left px-3 py-3">Role &amp; Access</th>
                    <th className="text-left px-3 py-3">Account Status</th>
                    <th className="text-left px-3 py-3">Devices &amp; Location</th>
                    <th className="text-left px-3 py-3">Active Hours</th>
                    <th className="text-right px-5 py-3">Impersonate View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {filteredMembers.map((m) => {
                    const devices = m.devices || [];
                    const primaryDevice = devices.find((d) => d.status === 'active') || devices[0];
                    const isExpanded = expandedDevicesEmail === m.email;
                    return (
                      <React.Fragment key={m.email}>
                        <tr className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/30">
                          <td className="px-5 py-3.5">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  title={
                                    m.isOnline
                                      ? `Online now (${m.activeDeviceCount || 1} active device)`
                                      : 'Offline (no active input within idle threshold)'
                                  }
                                  className="relative inline-flex items-center justify-center w-2.5 h-2.5 shrink-0"
                                >
                                  {m.isOnline ? (
                                    <>
                                      <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 ring-2 ring-emerald-500/20" />
                                    </>
                                  ) : (
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-300 dark:bg-zinc-600" />
                                  )}
                                </span>
                                <span className="font-semibold text-zinc-950 dark:text-white">{m.name}</span>
                                {m.isOnline && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-semibold">
                                    Live
                                  </span>
                                )}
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
                            <p className="text-[10px] text-zinc-400">{m.permissionsCount}/10 capabilities</p>
                          </td>
                          <td className="px-3 py-3.5 space-y-1">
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
                            {m.mustChangePassword && (
                              <p className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                <KeyRound className="w-2.5 h-2.5" />
                                <span>Temp password</span>
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 space-y-1">
                            <div className="flex items-center gap-1.5 font-mono text-zinc-900 dark:text-white">
                              <LogIn className="w-3 h-3 text-indigo-500 shrink-0" />
                              <span>
                                {m.loginCount} logins · {m.totalDeviceCount ?? 0} device{(m.totalDeviceCount ?? 0) === 1 ? '' : 's'}
                              </span>
                              {devices.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedDevicesEmail(isExpanded ? null : m.email)}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                                >
                                  <span>{m.activeDeviceCount ?? 0} on / {m.offlineDeviceCount ?? 0} off</span>
                                  {isExpanded ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
                                </button>
                              )}
                            </div>
                            {primaryDevice ? (
                              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1 truncate max-w-[200px] sm:max-w-[260px]">
                                <MapPin className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                                <span className="truncate">
                                  {primaryDevice.deviceName} · {primaryDevice.location || primaryDevice.ipAddress || 'Unknown'}
                                </span>
                              </p>
                            ) : (
                              <p className="text-[10px] font-mono text-zinc-400">
                                {m.lastActiveAt ? `Last: ${m.lastActiveAt.slice(0, 16)}` : m.joinedAt ? `Joined: ${m.joinedAt}` : 'Not yet active'}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <p className="font-semibold text-zinc-950 dark:text-white">{m.hoursLogged} hrs</p>
                            <p className="text-[10px] text-zinc-400">
                              {m.lastInputAt ? `Input: ${m.lastInputAt.slice(0, 16).replace('T', ' ')}` : `${m.eventsCount} session events`}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              type="button"
                              disabled={!org || org.status === 'SUSPENDED'}
                              onClick={() => handleImpersonate(m)}
                              title={`Impersonate ${m.name}'s view across the organization`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Impersonate</span>
                            </button>
                          </td>
                        </tr>
                        {isExpanded && devices.length > 0 && (
                          <tr className="bg-zinc-50/70 dark:bg-zinc-950/60">
                            <td colSpan={6} className="px-5 py-3">
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                {devices.map((dev) => {
                                  const DevIcon =
                                    dev.deviceType === 'mobile'
                                      ? Smartphone
                                      : dev.deviceType === 'tablet'
                                      ? Tablet
                                      : Monitor;
                                  return (
                                    <div
                                      key={dev.id}
                                      className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-1.5 text-[11px]"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 font-semibold text-zinc-900 dark:text-white min-w-0">
                                          <DevIcon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                          <span className="truncate">{dev.deviceName}</span>
                                        </div>
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                            dev.status === 'active'
                                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                              : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                                          }`}
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                              dev.status === 'active' ? 'bg-emerald-500' : 'bg-zinc-400'
                                            }`}
                                          />
                                          <span>{dev.status === 'active' ? 'Online' : 'Offline'}</span>
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 space-y-0.5 font-mono">
                                        <p>OS/Browser: {dev.os} · {dev.browser}</p>
                                        <p>IP &amp; Location: {dev.ipAddress || '—'} · {dev.location}</p>
                                        <p>Signed in: {dev.signedInAt.slice(0, 16).replace('T', ' ')}</p>
                                        <p>Last input: {dev.lastActiveAt.slice(0, 16).replace('T', ' ')} · {dev.activeHours} hrs</p>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Auth & Platform Telemetry Log */}
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Access &amp; Platform Governance Events ({recentUsageEvents.length})
            </h2>
            <Activity className="w-4 h-4 text-zinc-400" />
          </div>
          {recentUsageEvents.length === 0 ? (
            <p className="text-xs text-zinc-400">No session or governance events logged yet for this organization.</p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 text-xs">
              {recentUsageEvents.map((ev) => (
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
    </div>
  );
};
