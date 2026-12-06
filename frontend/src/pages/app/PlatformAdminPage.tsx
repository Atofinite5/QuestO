import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ApiService, TenantOrgItem, PlatformAuditEvent } from '../../services/api';
import {
  Building2, Plus, Search, ShieldCheck,
  Layers, Activity, Check, ChevronDown,
  Download, RefreshCw, X, AlertTriangle,
  CheckCircle2, PauseCircle, PlayCircle, ArrowUpRight,
  Server
} from 'lucide-react';

interface PlanSpec {
  plan: TenantOrgItem['plan'];
  priceMonthly: number;
  priceLabel: string;
  quotaLabel: string;
  tokenLimitNum: number;
  seatLimitNum: number;
  seatsLabel: string;
  rlsLabel: string;
  audioLimit: string;
  accent: string;
}

const PLAN_SPECS: PlanSpec[] = [
  {
    plan: 'Starter',
    priceMonthly: 29,
    priceLabel: '$29/mo',
    quotaLabel: '500K Tokens / mo',
    tokenLimitNum: 500_000,
    seatLimitNum: 5,
    seatsLabel: 'Up to 5 Seats',
    rlsLabel: 'Shared DB · Row-Level Security',
    audioLimit: '60 min Whisper STT',
    accent: 'text-zinc-600 dark:text-zinc-300',
  },
  {
    plan: 'Growth Scale',
    priceMonthly: 199,
    priceLabel: '$199/mo',
    quotaLabel: '5M Tokens / mo',
    tokenLimitNum: 5_000_000,
    seatLimitNum: 25,
    seatsLabel: 'Up to 25 Seats',
    rlsLabel: 'Dedicated Schema Partition',
    audioLimit: '500 min Whisper STT',
    accent: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    plan: 'Enterprise 2.0',
    priceMonthly: 999,
    priceLabel: '$999/mo',
    quotaLabel: 'Unlimited Agent Compute',
    tokenLimitNum: 50_000_000,
    seatLimitNum: 250,
    seatsLabel: 'Custom / 250+ Seats',
    rlsLabel: 'Isolated DB · SOC-2 Audit Stream',
    audioLimit: 'Unlimited Whisper STT',
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
];

const parseTokenCount = (raw: string): number => {
  const clean = String(raw || '0').trim().toUpperCase();
  const num = parseFloat(clean.replace(/[^0-9.]/g, '')) || 0;
  if (clean.includes('M')) return num * 1_000_000;
  if (clean.includes('K')) return num * 1_000;
  return num;
};

export const PlatformAdminPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeTenantOrg, enterTenantOrg } = useAuth();
  const [activeTab, setActiveTab] = useState<'organizations' | 'limits' | 'audit'>('organizations');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TenantOrgItem['status']>('ALL');
  const [orgs, setOrgs] = useState<TenantOrgItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<PlatformAuditEvent[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCategory, setAuditCategory] = useState<'ALL' | PlatformAuditEvent['category']>('ALL');
  const [auditSeverity, setAuditSeverity] = useState<'ALL' | PlatformAuditEvent['severity']>('ALL');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [updatingOrgId, setUpdatingOrgId] = useState<string | null>(null);
  const [tierAssignTarget, setTierAssignTarget] = useState<Record<string, string>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Provision Modal State
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgAdminEmail, setNewOrgAdminEmail] = useState('');
  const [newOrgPlan, setNewOrgPlan] = useState<TenantOrgItem['plan']>('Enterprise 2.0');
  const [newOrgRegion, setNewOrgRegion] = useState('us-east-1');
  const [isProvisioning, setIsProvisioning] = useState(false);

  const notifyAction = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3000);
  };

  const loadAll = async (retryOnEmpty = false) => {
    setAuditLoading(true);
    try {
      const [orgList, logs] = await Promise.all([
        ApiService.getOrganizations(),
        ApiService.getPlatformAuditLogs(),
      ]);
      if (retryOnEmpty && orgList.length === 0 && logs.length === 0) {
        await new Promise((r) => setTimeout(r, 1200));
        const [retryOrgs, retryLogs] = await Promise.all([
          ApiService.getOrganizations(),
          ApiService.getPlatformAuditLogs(),
        ]);
        setOrgs(retryOrgs);
        setAuditLogs(retryLogs);
      } else {
        setOrgs(orgList);
        setAuditLogs(logs);
      }
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(true);
  }, []);

  const filteredOrgs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orgs.filter((o) => {
      const matchSearch = !q || o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q) || o.region.toLowerCase().includes(q);
      const matchStatus = statusFilter === 'ALL' || o.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [orgs, searchQuery, statusFilter]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((ev) => {
      const matchCat = auditCategory === 'ALL' || ev.category === auditCategory;
      const matchSev = auditSeverity === 'ALL' || ev.severity === auditSeverity;
      const matchSearch =
        !q ||
        ev.action.toLowerCase().includes(q) ||
        ev.actor.toLowerCase().includes(q) ||
        ev.target.toLowerCase().includes(q) ||
        ev.id.toLowerCase().includes(q);
      return matchCat && matchSev && matchSearch;
    });
  }, [auditLogs, auditSearch, auditCategory, auditSeverity]);

  const totalSeats = useMemo(
    () => orgs.reduce((sum, o) => sum + (Number(o.memberCount) || 0), 0),
    [orgs]
  );

  const estimatedMrr = useMemo(() => {
    return orgs
      .filter((o) => o.status !== 'SUSPENDED')
      .reduce((sum, o) => {
        const spec = PLAN_SPECS.find((p) => p.plan === o.plan);
        return sum + (spec ? spec.priceMonthly : 0);
      }, 0);
  }, [orgs]);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim() || isProvisioning) return;
    setIsProvisioning(true);
    try {
      const created = await ApiService.createOrganization(
        newOrgName.trim(),
        newOrgPlan,
        newOrgRegion,
        newOrgAdminEmail.trim() || undefined
      );
      setOrgs((prev) => [created, ...prev]);
      setNewOrgName('');
      setNewOrgAdminEmail('');
      setShowProvisionModal(false);
      notifyAction(`Provisioned ${created.name} (${created.plan} · ${created.region})`);
      const updatedAudit = await ApiService.getPlatformAuditLogs();
      setAuditLogs(updatedAudit);
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleOpenTenantWorkspace = (org: TenantOrgItem, targetPath = '/app') => {
    if (org.status === 'SUSPENDED') return;
    enterTenantOrg(org);
    navigate(targetPath);
  };

  const handleUpdateOrg = async (
    orgId: string,
    patch: Partial<Pick<TenantOrgItem, 'plan' | 'status' | 'memberCount'>>,
    label: string
  ) => {
    setUpdatingOrgId(orgId);
    try {
      const updated = await ApiService.updateOrganization(orgId, patch);
      if (updated) {
        setOrgs((prev) => prev.map((o) => (o.id === orgId ? updated : o)));
        notifyAction(label);
        const updatedAudit = await ApiService.getPlatformAuditLogs();
        setAuditLogs(updatedAudit);
      }
    } finally {
      setUpdatingOrgId(null);
    }
  };

  const handleExportAuditCsv = () => {
    const header = ['Event ID', 'Timestamp', 'Category', 'Severity', 'Action', 'Actor', 'Target', 'Region', 'Outcome'];
    const escapeCell = (val: unknown) => {
      const str = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = filteredAudit.map((ev) =>
      [ev.id, ev.timestamp, ev.category, ev.severity, ev.action, ev.actor, ev.target, ev.region, ev.outcome]
        .map(escapeCell)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `questo-platform-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full bg-[#F7F7F8] dark:bg-zinc-950">
      {/* ── Architectural Header & KPI Bento ── */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 px-6 sm:px-8 pt-7 pb-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/10 border border-rose-200/80 dark:border-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-semibold mb-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Governing Organization • Questo Global HQ</span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">
                Organizations &amp; Limits
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Root governing control plane: provision Tenant Organizations under Questo Global HQ, set quotas, and open any isolated Tenant QuestO workspace.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
              {toastMsg && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{toastMsg}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void loadAll(false)}
                disabled={auditLoading}
                className="px-3.5 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <span>{auditLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowProvisionModal(true)}
                className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1.5  transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Provision Tenant Org</span>
              </button>
            </div>
          </div>

          {/* Control-Plane KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-zinc-500">Registered Tenants</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {orgs.length}
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {orgs.filter((o) => o.status === 'ACTIVE').length} active
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-zinc-500">Provisioned Seats</span>
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {totalSeats}
                </span>
                <span className="text-[11px] text-zinc-400">across orgs</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-zinc-500">Active Platform MRR</span>
                <span className="w-2 h-2 rounded-full bg-sky-500" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  ${estimatedMrr.toLocaleString()}
                </span>
                <span className="text-[11px] text-zinc-400">monthly run-rate</span>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-zinc-500">Audit Events Indexed</span>
                <span className={`w-2 h-2 rounded-full ${auditLogs.some((e) => e.severity === 'CRITICAL') ? 'bg-rose-500' : 'bg-amber-400'}`} />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {auditLogs.length}
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {auditLogs.filter((e) => e.severity === 'CRITICAL').length} critical
                </span>
              </div>
            </div>
          </div>

          {/* Segmented Tab Bar */}
          <div className="inline-flex p-1 rounded-full bg-zinc-100/90 dark:bg-zinc-800/80 border border-zinc-200/60 dark:border-zinc-700/60">
            {[
              { id: 'organizations', label: 'Organizations & Tenants', icon: <Building2 className="w-3.5 h-3.5" /> },
              { id: 'limits', label: 'Plans & System Limits', icon: <Layers className="w-3.5 h-3.5" /> },
              { id: 'audit', label: 'Platform Audit Log', icon: <Activity className="w-3.5 h-3.5" /> },
            ].map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`px-4 py-1.5 rounded-full text-xs font-medium flex items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Main Control Plane Content ── */}
      <div className="max-w-7xl mx-auto p-6 sm:px-8 space-y-6">
        {/* ═══ TAB 1: ORGANIZATIONS & TENANTS ═══ */}
        {activeTab === 'organizations' && (
          <div className="space-y-4">
            {/* AWS-Style Governing -> Tenant Org Hierarchy Callout */}
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-amber-600 text-white flex items-center justify-center shrink-0">
                  <Server className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-zinc-950 dark:text-white">Questo Global HQ</span>
                    <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono text-[10px] font-semibold">
                      ROOT GOVERNING ORG
                    </span>
                    <span className="text-[11px] text-zinc-400">→ {orgs.length} {orgs.length === 1 ? 'Tenant Organization' : 'Tenant Organizations'}</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                    Select &ldquo;Open Workspace&rdquo; on any active Tenant Organization to launch its isolated QuestO environment.
                  </p>
                </div>
              </div>
              {activeTenantOrg && (
                <button
                  type="button"
                  onClick={() => navigate('/app')}
                  className="px-3.5 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span>Resume {activeTenantOrg.name}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tenant name, slug, or region..."
                  className="w-full h-9 pl-9 pr-4 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                />
              </div>

              <div className="flex items-center gap-1.5">
                {(['ALL', 'ACTIVE', 'PROVISIONING', 'SUSPENDED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      statusFilter === st
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    {st === 'ALL' ? 'All Status' : st}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 overflow-x-auto shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 text-zinc-400 font-semibold">
                    <th className="text-left px-5 py-3.5">Organization</th>
                    <th className="text-left px-4 py-3.5">Status</th>
                    <th className="text-left px-4 py-3.5">Assigned Tier</th>
                    <th className="text-left px-4 py-3.5">Seats</th>
                    <th className="text-left px-4 py-3.5">Compute Used</th>
                    <th className="text-left px-4 py-3.5">Region</th>
                    <th className="text-right px-5 py-3.5">Governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {filteredOrgs.map((org) => {
                    const isBusy = updatingOrgId === org.id;
                    return (
                      <tr
                        key={org.id}
                        onClick={() => navigate(`/app/platform/orgs/${encodeURIComponent(org.id)}`)}
                        className="hover:bg-indigo-50/40 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-semibold shrink-0">
                              {org.name[0]}
                            </div>
                            <div>
                              <p className="font-semibold text-zinc-950 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                {org.name}
                              </p>
                              <p className="font-mono text-[10px] text-zinc-400">{org.slug}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                              org.status === 'ACTIVE'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : org.status === 'SUSPENDED'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                org.status === 'ACTIVE'
                                  ? 'bg-emerald-500'
                                  : org.status === 'SUSPENDED'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-400'
                              }`}
                            />
                            {org.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                          <div className="relative inline-block">
                            <select
                              disabled={isBusy}
                              value={org.plan}
                              onChange={(e) =>
                                void handleUpdateOrg(
                                  org.id,
                                  { plan: e.target.value as TenantOrgItem['plan'] },
                                  `Updated ${org.name} to ${e.target.value}`
                                )
                              }
                              className="appearance-none pl-3 pr-8 py-1.5 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 outline-none focus:border-indigo-400 cursor-pointer disabled:opacity-50"
                            >
                              {PLAN_SPECS.map((spec) => (
                                <option key={spec.plan} value={spec.plan}>
                                  {spec.plan}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-3 h-3 text-zinc-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                          {org.memberCount} seats
                        </td>
                        <td className="px-4 py-3.5 font-mono text-indigo-600 dark:text-indigo-400">
                          {org.aiTokensUsed}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-zinc-500">{org.region}</td>
                        <td className="px-5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={org.status === 'SUSPENDED'}
                              onClick={() => {
                                handleOpenTenantWorkspace(org, '/app');
                                window.setTimeout(() => {
                                  window.dispatchEvent(new CustomEvent('questo:open-impersonation'));
                                }, 80);
                              }}
                              title={org.status === 'SUSPENDED' ? 'Reactivate org first' : `Impersonate any member or role inside ${org.name}`}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <span>Impersonate</span>
                            </button>
                            <button
                              type="button"
                              disabled={org.status === 'SUSPENDED'}
                              onClick={() => handleOpenTenantWorkspace(org, '/app/users')}
                              title={org.status === 'SUSPENDED' ? 'Reactivate org first' : `Manage users & permissions for ${org.name}`}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <span>Users</span>
                            </button>
                            <button
                              type="button"
                              disabled={org.status === 'SUSPENDED'}
                              onClick={() => handleOpenTenantWorkspace(org, '/app')}
                              title={org.status === 'SUSPENDED' ? 'Reactivate org before opening workspace' : `Enter ${org.name} QuestO workspace`}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <span>Open Workspace</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                            {org.status === 'SUSPENDED' ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateOrg(org.id, { status: 'ACTIVE' }, `Activated ${org.name}`)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                              >
                                <PlayCircle className="w-3 h-3" />
                                <span>Reactivate</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleUpdateOrg(org.id, { status: 'SUSPENDED' }, `Suspended ${org.name}`)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-zinc-100 hover:bg-rose-50 text-zinc-600 hover:text-rose-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <PauseCircle className="w-3 h-3" />
                                <span>Suspend</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredOrgs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-xs text-zinc-400">
                        No tenant organizations match the active filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ═══ TAB 2: PLANS & SYSTEM LIMITS (Interactive Tier Assignment & Quota Utilization) ═══ */}
        {activeTab === 'limits' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {PLAN_SPECS.map((spec) => {
                const orgsOnPlan = orgs.filter((o) => o.plan === spec.plan);
                const seatsOnPlan = orgsOnPlan.reduce((s, o) => s + (o.memberCount || 0), 0);
                const tierMrr = orgsOnPlan.filter((o) => o.status !== 'SUSPENDED').length * spec.priceMonthly;
                const assignableOrgs = orgs.filter((o) => o.plan !== spec.plan);
                const selectedTargetId = tierAssignTarget[spec.plan] || assignableOrgs[0]?.id || '';

                return (
                  <div
                    key={spec.plan}
                    className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_3px_rgba(0,0,0,0.02)] flex flex-col justify-between space-y-5"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className={`text-[10px] font-mono uppercase font-bold ${spec.accent}`}>
                            Tier Policy
                          </span>
                          <h3 className="text-base font-bold text-zinc-950 dark:text-white mt-0.5">
                            {spec.plan}
                          </h3>
                          <p className="text-2xl font-bold text-zinc-950 dark:text-white mt-1 tabular-nums">
                            {spec.priceLabel}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                          {orgsOnPlan.length} {orgsOnPlan.length === 1 ? 'org' : 'orgs'} · ${tierMrr}/mo
                        </span>
                      </div>

                      <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800 pt-3">
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{spec.quotaLabel}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{spec.seatsLabel} ({seatsOnPlan} provisioned)</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{spec.rlsLabel}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>{spec.audioLimit}</span>
                        </li>
                      </ul>
                    </div>

                    {/* Interactive Org Assignment */}
                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        Migrate Tenant to {spec.plan}
                      </span>
                      {assignableOrgs.length === 0 ? (
                        <p className="text-[11px] text-zinc-400 italic">
                          All tenants are already on this tier.
                        </p>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1 min-w-0">
                            <select
                              value={selectedTargetId}
                              onChange={(e) =>
                                setTierAssignTarget((prev) => ({ ...prev, [spec.plan]: e.target.value }))
                              }
                              className="w-full appearance-none pl-3 pr-8 py-1.5 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-800 dark:text-zinc-200 outline-none truncate cursor-pointer"
                            >
                              {assignableOrgs.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.name} ({o.plan})
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-3 h-3 text-zinc-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                          </div>
                          <button
                            type="button"
                            disabled={!selectedTargetId || updatingOrgId === selectedTargetId}
                            onClick={() => {
                              const orgObj = orgs.find((o) => o.id === selectedTargetId);
                              if (!orgObj) return;
                              void handleUpdateOrg(
                                selectedTargetId,
                                { plan: spec.plan },
                                `Migrated ${orgObj.name} to ${spec.plan}`
                              );
                            }}
                            className="px-3.5 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Apply
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live Tenant System Quota Utilization Matrix */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Live Quota Utilization by Tenant
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Seat allocation and AI compute consumption measured against each organization&apos;s assigned tier limit.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {orgs.map((org) => {
                  const spec = PLAN_SPECS.find((p) => p.plan === org.plan) || PLAN_SPECS[2];
                  const usedTokens = parseTokenCount(org.aiTokensUsed);
                  const tokenPct = Math.min(100, Math.round((usedTokens / spec.tokenLimitNum) * 100));
                  const seatPct = Math.min(100, Math.round(((org.memberCount || 0) / spec.seatLimitNum) * 100));

                  return (
                    <div
                      key={org.id}
                      className="p-3.5 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/50 border border-zinc-200/60 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-12 gap-4 items-center"
                    >
                      <div className="md:col-span-4 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                            {org.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
                            {org.plan}
                          </span>
                        </div>
                        <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                          {org.region} · {org.status}
                        </p>
                      </div>

                      <div className="md:col-span-4 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-500">Seats</span>
                          <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                            {org.memberCount} / {spec.seatLimitNum} ({seatPct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${seatPct >= 85 ? 'bg-amber-500' : 'bg-indigo-500'}`}
                            style={{ width: `${Math.max(4, seatPct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="md:col-span-4 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-500">AI Compute</span>
                          <span className="font-mono font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                            {org.aiTokensUsed} / {spec.plan === 'Enterprise 2.0' ? 'Unlimited' : spec.quotaLabel}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${tokenPct >= 85 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                            style={{ width: `${Math.max(4, tokenPct)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ═══ TAB 3: PLATFORM AUDIT LOG (Live Searchable, Filterable & Exportable Stream) ═══ */}
        {activeTab === 'audit' && (() => {
          const authEventsCount = auditLogs.filter((e) => e.category === 'AUTH').length;
          const captureAlertsCount = auditLogs.filter(
            (e) =>
              e.action.includes('SCREENSHOT') ||
              e.action.includes('SCREEN_CAPTURE') ||
              e.action.includes('PRINT')
          ).length;
          const distinctSignedInUsers = new Set(
            auditLogs.filter((e) => e.category === 'AUTH').map((e) => e.actor)
          ).size;

          return (
          <div className="space-y-4">
            {/* Security Telemetry Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-medium text-zinc-500">Login & Session Records</span>
                  <p className="text-xl font-semibold text-zinc-950 dark:text-white tabular-nums mt-0.5">
                    {authEventsCount}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                  {distinctSignedInUsers} {distinctSignedInUsers === 1 ? 'identity' : 'identities'}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-medium text-zinc-500">Screen Capture / Print Alerts</span>
                  <p className={`text-xl font-semibold tabular-nums mt-0.5 ${captureAlertsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-950 dark:text-white'}`}>
                    {captureAlertsCount}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${captureAlertsCount > 0 ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>
                  {captureAlertsCount > 0 ? 'Flagged' : 'Clean'}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-medium text-zinc-500">Browser Capture Telemetry</span>
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 mt-1">
                    Active across all routes
                  </p>
                </div>
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
              </div>
            </div>

            {/* Controls Bar */}
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter action, actor, or target..."
                    className="w-full h-8 pl-8 pr-3 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-400"
                  />
                </div>

                {(['ALL', 'AUTH', 'SECURITY', 'TENANT', 'STANDUP', 'LEAVE', 'HIRING', 'TASK'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setAuditCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                      auditCategory === cat
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative">
                  <select
                    value={auditSeverity}
                    onChange={(e) => setAuditSeverity(e.target.value as any)}
                    className="appearance-none h-8 pl-3 pr-7 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 outline-none cursor-pointer"
                  >
                    <option value="ALL">All Severity</option>
                    <option value="INFO">INFO</option>
                    <option value="WARN">WARN</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                  <ChevronDown className="w-3 h-3 text-zinc-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>

                <button
                  type="button"
                  onClick={() => void loadAll()}
                  disabled={auditLoading}
                  className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${auditLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="h-8 px-3.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Event Stream */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Security & Operational Audit Stream
                </h3>
                <span className="text-[11px] font-mono text-zinc-400">
                  {filteredAudit.length} events shown · Click row to inspect payload
                </span>
              </div>

              {filteredAudit.length === 0 ? (
                <p className="text-xs text-zinc-400 py-10 text-center">
                  No audit events match your current filters.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredAudit.map((ev) => {
                    const expanded = expandedAuditId === ev.id;
                    return (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedAuditId(expanded ? null : ev.id)}
                          className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0 font-mono text-[11px]">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                ev.severity === 'CRITICAL'
                                  ? 'bg-rose-500'
                                  : ev.severity === 'WARN'
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                              }`}
                            />
                            <span className="text-zinc-400 shrink-0">[{ev.timestamp}]</span>
                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                              {ev.category}
                            </span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {ev.action}:
                            </span>
                            <span className="text-zinc-600 dark:text-zinc-300 truncate max-w-md">
                              {ev.target}
                            </span>
                          </div>

                          <div className="flex items-center gap-2.5 font-mono text-[10px] shrink-0">
                            <span className="text-zinc-400 hidden sm:inline">{ev.actor}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full font-semibold ${
                                ev.severity === 'CRITICAL'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                  : ev.severity === 'WARN'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {ev.outcome}
                            </span>
                            <ArrowUpRight className={`w-3 h-3 text-zinc-400 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                          </div>
                        </button>

                        {expanded && (
                          <div className="px-4 py-3 border-t border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[11px] font-mono text-zinc-600 dark:text-zinc-300 space-y-1">
                            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-zinc-400">
                              <span>Event ID: {ev.id}</span>
                              <span>Region: {ev.region}</span>
                              <span>Actor: {ev.actor}</span>
                              <span>Severity: {ev.severity}</span>
                            </div>
                            {ev.metadata && (
                              <pre className="pt-1 text-[11px] text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap break-all">
                                {JSON.stringify(ev.metadata, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          );
        })()}
      </div>

      {/* Provision Tenant Modal */}
      {showProvisionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
          onClick={() => setShowProvisionModal(false)}
        >
          <div
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl max-w-md w-full p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                Provision New Tenant Organization
              </h3>
              <button
                type="button"
                onClick={() => setShowProvisionModal(false)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleProvision} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                  Company / Tenant Name
                </label>
                <input
                  type="text"
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="e.g. Apex Dynamics Ltd"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                  Tenant Root Admin Email (Optional)
                </label>
                <input
                  type="email"
                  value={newOrgAdminEmail}
                  onChange={(e) => setNewOrgAdminEmail(e.target.value)}
                  placeholder="e.g. founder@apexdynamics.io"
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Tier Plan
                  </label>
                  <div className="relative">
                    <select
                      value={newOrgPlan}
                      onChange={(e) => setNewOrgPlan(e.target.value as any)}
                      className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      <option value="Enterprise 2.0">Enterprise 2.0</option>
                      <option value="Growth Scale">Growth Scale</option>
                      <option value="Starter">Starter</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Cloud Region
                  </label>
                  <div className="relative">
                    <select
                      value={newOrgRegion}
                      onChange={(e) => setNewOrgRegion(e.target.value)}
                      className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      <option value="us-east-1">us-east-1</option>
                      <option value="eu-central-1">eu-central-1</option>
                      <option value="ap-south-1">ap-south-1</option>
                      <option value="ap-southeast-1">ap-southeast-1</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowProvisionModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-medium text-zinc-500 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                >
                  Provision Org
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
