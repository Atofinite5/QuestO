import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ShieldCheck, UserPlus, Search, X, Check, Copy, KeyRound, Mail,
  RefreshCw, PauseCircle, PlayCircle, Trash2, SlidersHorizontal,
  AlertCircle, CheckCircle2, Lock, Users, Activity, Loader2, Eye, EyeOff, RotateCcw, ChevronDown, Download
} from 'lucide-react';
import {
  ApiService,
  PlatformAuditEvent,
  WorkspaceInviteResult,
  WorkspaceUserItem,
} from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  ROLE_CATALOG,
  TENANT_ROLE_OPTIONS,
} from '../../lib/permissions';
import { PermissionKey, UserRole } from '../../types';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { QuestoLoader } from '../../components/ui/Loading';

const ROLE_BADGE_CLASS: Record<string, string> = {
  SUPER_ADMIN: 'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
  CEO: 'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  CTO: 'bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30',
  TEAM_LEAD: 'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30',
  ENGINEER: 'bg-purple-50 text-purple-700 ring-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-500/30',
  INTERN: 'bg-blue-50 text-blue-700 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30',
  TRIAL_CANDIDATE: 'bg-orange-50 text-orange-700 ring-orange-200/80 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30',
};

const CATEGORIES: Array<'Administration' | 'Leadership & People' | 'Execution'> = [
  'Administration',
  'Leadership & People',
  'Execution',
];

const AUDIT_ACTION_BADGE: Record<string, string> = {
  USER_INVITED: 'bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30',
  USER_LOGIN: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30',
  PASSWORD_ROTATED: 'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30',
  PERMISSIONS_UPDATED: 'bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30',
  CREDENTIALS_RESET: 'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  USER_SUSPENDED: 'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  USER_REACTIVATED: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30',
  USER_REMOVED: 'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
};

function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function computeOverridesFromEffective(
  role: UserRole,
  desired: Set<PermissionKey>
): { permissionGrants: PermissionKey[]; permissionRevokes: PermissionKey[] } {
  const defaults = new Set<PermissionKey>(DEFAULT_ROLE_PERMISSIONS[role] || []);
  const permissionGrants: PermissionKey[] = [];
  const permissionRevokes: PermissionKey[] = [];

  for (const spec of PERMISSION_CATALOG) {
    const inDefault = defaults.has(spec.key);
    const inDesired = desired.has(spec.key);
    if (!inDefault && inDesired) permissionGrants.push(spec.key);
    if (inDefault && !inDesired) permissionRevokes.push(spec.key);
  }
  return { permissionGrants, permissionRevokes };
}

export const UserManagementPage: React.FC = () => {
  const { user, baseUser } = useAuth();
  const location = useLocation();
  const isRootAdmin = baseUser?.role === 'SUPER_ADMIN' || user?.role === 'SUPER_ADMIN';

  const [activeTab, setActiveTab] = useState<'users' | 'matrix' | 'audit'>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'audit' || t === 'matrix' || t === 'users') return t;
    }
    return 'users';
  });

  useEffect(() => {
    const t = new URLSearchParams(location.search).get('tab');
    if (t === 'audit' || t === 'matrix' || t === 'users') {
      setActiveTab(t);
    }
  }, [location.search]);
  const [users, setUsers] = useState<WorkspaceUserItem[]>([]);
  const [auditEvents, setAuditEvents] = useState<PlatformAuditEvent[]>([]);
  const [auditQuery, setAuditQuery] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');
  const [auditSeverityFilter, setAuditSeverityFilter] = useState<'ALL' | 'INFO' | 'WARN' | 'CRITICAL'>('ALL');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Invited' | 'Suspended'>('ALL');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // One-time credential handoff state (shown only after invite / reset)
  const [credentialHandoff, setCredentialHandoff] = useState<WorkspaceInviteResult | null>(null);
  const [showSecretPw, setShowSecretPw] = useState(false);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Invite User Modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePosition, setInvitePosition] = useState('');
  const [inviteDept, setInviteDept] = useState('Engineering');
  const [inviteRole, setInviteRole] = useState<UserRole>('ENGINEER');
  const [invitePerms, setInvitePerms] = useState<Set<PermissionKey>>(
    new Set(DEFAULT_ROLE_PERMISSIONS.ENGINEER)
  );
  const [customizeInvitePerms, setCustomizeInvitePerms] = useState(false);
  const [inviteNote, setInviteNote] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState('');

  // Edit Permissions Slide-Over Drawer
  const [editingUser, setEditingUser] = useState<WorkspaceUserItem | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('ENGINEER');
  const [editPosition, setEditPosition] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editPerms, setEditPerms] = useState<Set<PermissionKey>>(new Set());
  const [savingPerms, setSavingPerms] = useState(false);
  const [permError, setPermError] = useState('');

  // Confirm Remove Modal
  const [removingUser, setRemovingUser] = useState<WorkspaceUserItem | null>(null);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);

  const loadDirectory = async () => {
    setLoading(true);
    try {
      const res = await ApiService.getWorkspaceUsers();
      if (res.ok) {
        setUsers(res.users);
        setAuditEvents(res.auditEvents);
      } else if (res.message) {
        setBanner({ ok: false, text: res.message });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.position.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q);
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      const matchStatus = statusFilter === 'ALL' || u.status === statusFilter;
      return matchSearch && matchRole && matchStatus;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const kpis = useMemo(() => {
    const active = users.filter((u) => u.status === 'Active').length;
    const invited = users.filter((u) => u.status === 'Invited' || u.mustChangePassword).length;
    const admins = users.filter((u) => u.effectivePermissions.includes('manage_users')).length;
    return { total: users.length, active, invited, admins };
  }, [users]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of users) counts[u.role] = (counts[u.role] || 0) + 1;
    return counts;
  }, [users]);

  const auditActions = useMemo(() => {
    const set = new Set<string>();
    for (const ev of auditEvents) {
      if (ev.action) set.add(ev.action);
    }
    return Array.from(set);
  }, [auditEvents]);

  const filteredAuditEvents = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return auditEvents.filter((ev) => {
      const matchAction = auditActionFilter === 'ALL' || ev.action === auditActionFilter;
      const matchSeverity = auditSeverityFilter === 'ALL' || ev.severity === auditSeverityFilter;
      const matchQuery =
        !q ||
        ev.id.toLowerCase().includes(q) ||
        ev.action.toLowerCase().includes(q) ||
        (ev.actor || '').toLowerCase().includes(q) ||
        (ev.target || '').toLowerCase().includes(q) ||
        JSON.stringify(ev.metadata || {}).toLowerCase().includes(q);
      return matchAction && matchSeverity && matchQuery;
    });
  }, [auditEvents, auditQuery, auditActionFilter, auditSeverityFilter]);

  const handleExportAuditCsv = () => {
    const headers = ['ID', 'Timestamp', 'Severity', 'Category', 'Action', 'Target', 'Actor', 'Outcome', 'Origin', 'Metadata'];
    const rows = filteredAuditEvents.map((ev) =>
      [
        ev.id,
        ev.timestamp,
        ev.severity,
        ev.category,
        ev.action,
        ev.target,
        ev.actor,
        ev.outcome,
        ev.region,
        JSON.stringify(ev.metadata || {}),
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const csv = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `questo-iam-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectInviteRole = (nextRole: UserRole) => {
    setInviteRole(nextRole);
    setInvitePerms(new Set(DEFAULT_ROLE_PERMISSIONS[nextRole] || []));
    const hierarchy = new Set<UserRole>(['CEO', 'CTO', 'CMO', 'CBO', 'HR']);
    setCustomizeInvitePerms(hierarchy.has(nextRole));
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim() || inviting) return;
    setInviting(true);
    setBanner(null);
    setInviteError('');

    try {
      const overrides = computeOverridesFromEffective(inviteRole, invitePerms);
      const res = await ApiService.inviteWorkspaceUser({
        name: inviteName.trim(),
        email: inviteEmail.trim().toLowerCase(),
        role: inviteRole,
        position: invitePosition.trim() || inviteRole.replace('_', ' '),
        department: inviteDept.trim() || 'Engineering',
        ...overrides,
        customNote: inviteNote.trim() || undefined,
      });

      if (!res.ok) {
        const msg = res.message || 'Could not provision user.';
        setInviteError(msg);
        setBanner({ ok: false, text: msg });
        return;
      }

      setCredentialHandoff(res);
      setShowSecretPw(false);
      setCopiedCreds(false);
      setShowInviteModal(false);
      setInviteName('');
      setInviteEmail('');
      setInvitePosition('');
      setInviteNote('');
      setCustomizeInvitePerms(false);
      setBanner({
        ok: res.emailSent,
        text: res.emailSent
          ? `Provisioned ${res.user?.name} (${res.user?.position}) and emailed login credentials to ${res.user?.email}.`
          : `Provisioned ${res.user?.name}, but email delivery failed (${res.emailError || 'configure SMTP in Settings'}). Copy temporary credentials below.`,
      });
      await loadDirectory();
    } finally {
      setInviting(false);
    }
  };

  const openPermissionDrawer = (target: WorkspaceUserItem) => {
    setPermError('');
    setEditingUser(target);
    setEditRole(target.role);
    setEditPosition(target.position || target.role.replace('_', ' '));
    setEditDept(target.department || 'Engineering');
    setEditPerms(new Set(target.effectivePermissions));
  };

  const handleDrawerRoleChange = (nextRole: UserRole) => {
    setEditRole(nextRole);
    setEditPerms(new Set(DEFAULT_ROLE_PERMISSIONS[nextRole] || []));
  };

  const handleSavePermissions = async () => {
    if (!editingUser || savingPerms) return;
    setSavingPerms(true);
    setBanner(null);
    setPermError('');
    try {
      const { permissionGrants, permissionRevokes } = computeOverridesFromEffective(editRole, editPerms);
      const res = await ApiService.updateWorkspaceUserPermissions(editingUser.email, {
        role: editRole,
        position: editPosition.trim() || editRole.replace('_', ' '),
        department: editDept.trim() || 'Engineering',
        permissionGrants,
        permissionRevokes,
      });
      if (!res.ok) {
        const msg = res.message || 'Could not update access policy.';
        setPermError(msg);
        setBanner({ ok: false, text: msg });
        return;
      }
      setBanner({
        ok: true,
        text: `Updated access policy for ${editingUser.name} (${editRole.replace('_', ' ')} · ${editPerms.size} permissions).`,
      });
      setEditingUser(null);
      await loadDirectory();
    } finally {
      setSavingPerms(false);
    }
  };

  const handleToggleStatus = async (target: WorkspaceUserItem) => {
    const nextStatus = target.status === 'Suspended' ? 'Active' : 'Suspended';
    setBusyEmail(target.email);
    setBanner(null);
    try {
      const res = await ApiService.updateWorkspaceUserStatus(target.email, nextStatus);
      if (!res.ok) {
        setBanner({ ok: false, text: res.message || 'Status update failed.' });
        return;
      }
      setBanner({
        ok: true,
        text:
          nextStatus === 'Suspended'
            ? `Suspended ${target.name} (${target.email}). Active access has been revoked.`
            : `Reactivated ${target.name} (${target.email}).`,
      });
      await loadDirectory();
    } finally {
      setBusyEmail(null);
    }
  };

  const handleResetCredentials = async (target: WorkspaceUserItem) => {
    setBusyEmail(target.email);
    setBanner(null);
    try {
      const res = await ApiService.resetWorkspaceUserCredentials(target.email);
      if (!res.ok) {
        setBanner({ ok: false, text: res.message || 'Could not reset credentials.' });
        return;
      }
      setCredentialHandoff(res);
      setShowSecretPw(false);
      setCopiedCreds(false);
      setBanner({
        ok: res.emailSent,
        text: res.emailSent
          ? `Reset password and emailed fresh credentials to ${target.email}.`
          : `Password reset, but email failed (${res.emailError || 'SMTP not configured'}). Copy temporary password below.`,
      });
      await loadDirectory();
    } finally {
      setBusyEmail(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removingUser) return;
    setBusyEmail(removingUser.email);
    setBanner(null);
    try {
      const res = await ApiService.removeWorkspaceUser(removingUser.email);
      if (!res.ok) {
        setBanner({ ok: false, text: res.message || 'Could not remove user.' });
        setRemovingUser(null);
        return;
      }
      setBanner({
        ok: true,
        text: `Removed ${removingUser.name} (${removingUser.email}) from ${user?.companyName || 'this organization'}.`,
      });
      setRemovingUser(null);
      await loadDirectory();
    } finally {
      setBusyEmail(null);
    }
  };

  const copyHandoffCredentials = async () => {
    if (!credentialHandoff?.user || !credentialHandoff.temporaryPassword) return;
    const text = [
      `Organization: ${user?.companyName || 'QuestO'}`,
      `Name: ${credentialHandoff.user.name}`,
      `Position: ${credentialHandoff.user.position}`,
      `Role: ${credentialHandoff.user.role}`,
      `Login URL: ${credentialHandoff.inviteLink || `${window.location.origin}/login`}`,
      credentialHandoff.inviteCode ? `Workspace Code: ${credentialHandoff.inviteCode}` : null,
      `Email: ${credentialHandoff.user.email}`,
      `Temporary Password: ${credentialHandoff.temporaryPassword}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      setBanner({ ok: false, text: 'Clipboard access blocked — copy credentials manually above.' });
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-full bg-[#FAFAFB] dark:bg-zinc-950">
      {/* ── Architectural Header & KPI Telemetry ── */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 px-6 sm:px-8 pt-7 pb-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-zinc-400">Administration</span>
                <span className="text-zinc-300 dark:text-zinc-700 text-xs">/</span>
                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                  Identity &amp; Access Control (IAM)
                </span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-zinc-950 dark:text-white leading-tight">
                User Management &amp; Permissions
              </h1>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
                Provision accounts under <span className="font-medium text-zinc-700 dark:text-zinc-200">{user?.companyName || 'QuestO'}</span>, dispatch encrypted onboarding credentials by email, and govern role &amp; capability access.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => void loadDirectory()}
                disabled={loading}
                className="h-9 px-3.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInviteRole('ENGINEER');
                  setInvitePerms(new Set(DEFAULT_ROLE_PERMISSIONS.ENGINEER));
                  setShowInviteModal(true);
                }}
                className="h-9 px-4 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Invite User</span>
              </button>
            </div>
          </div>

          {/* 4-Cell Metric Strip */}
          <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500">Provisioned Identities</span>
                <Users className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {kpis.total}
                </span>
                <span className="text-[11px] text-zinc-400">workspace accounts</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500">Active Accounts</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {kpis.active}
                </span>
                <span className="text-[11px] text-zinc-400">verified logins</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500">Pending First Login</span>
                <KeyRound className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {kpis.invited}
                </span>
                <span className="text-[11px] text-zinc-400">temp credential active</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500">Privileged Admins</span>
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {kpis.admins}
                </span>
                <span className="text-[11px] text-zinc-400">can manage users</span>
              </div>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="inline-flex flex-wrap p-1 rounded-full bg-zinc-100/90 dark:bg-zinc-800/80 border border-zinc-200/60 dark:border-zinc-700/60">
            {[
              { id: 'users', label: 'Users & Access', icon: <Users className="w-3.5 h-3.5" />, badge: users.length },
              { id: 'matrix', label: 'RBAC Permission Matrix', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
              { id: 'audit', label: 'Audit Logs', icon: <Activity className="w-3.5 h-3.5" />, badge: auditEvents.length },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as 'users' | 'matrix' | 'audit')}
                className={`px-4 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-2 transition-all cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {typeof t.badge === 'number' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                      activeTab === t.id
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                        : 'bg-zinc-200/70 dark:bg-zinc-700/70 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Main Content ── */}
      <div className="flex-1 px-6 sm:px-8 py-6">
        <div className="max-w-7xl mx-auto space-y-5">
          {banner && (
            <div
              className={`p-3.5 rounded-2xl text-xs font-medium flex items-center justify-between gap-2 border ${
                banner.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25'
                  : 'bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/25'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{banner.text}</span>
              </div>
              <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* One-Time Credentials Handoff Banner */}
          {credentialHandoff?.user && credentialHandoff.temporaryPassword && (
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-500/30 p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                      One-Time Onboarding Credentials · {credentialHandoff.user.name}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {credentialHandoff.emailSent
                        ? `Automatically emailed to ${credentialHandoff.user.email} (${credentialHandoff.user.position} · ${credentialHandoff.user.role.replace('_', ' ')}).`
                        : 'Shown once for manual handoff (email provider did not send). User must rotate password on first login.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCredentialHandoff(null)}
                  className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label="Dismiss credentials banner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/75 dark:border-zinc-800 text-xs">
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Login Email</span>
                  <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{credentialHandoff.user.email}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Position &amp; Role</span>
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {credentialHandoff.user.position} · {credentialHandoff.user.role.replace('_', ' ')}
                  </span>
                  {credentialHandoff.inviteCode && (
                    <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 block mt-0.5">
                      Code: {credentialHandoff.inviteCode}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">Temporary Password</span>
                    <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {showSecretPw ? credentialHandoff.temporaryPassword : '••••••••••••••••'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSecretPw((v) => !v)}
                      className="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                      title={showSecretPw ? 'Hide password' : 'Reveal password'}
                    >
                      {showSecretPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyHandoffCredentials()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer"
                    >
                      {copiedCreds ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCreds ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <>
              {/* Filter Bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-72">
                    <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, email, title, department..."
                      className="w-full h-9 pl-9 pr-4 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div className="relative">
                    <select
                      value={roleFilter}
                      onChange={(e) => setRoleFilter(e.target.value)}
                      aria-label="Filter by role"
                      className="h-9 pl-3.5 pr-9 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 outline-none appearance-none cursor-pointer"
                    >
                      <option value="ALL">All Roles</option>
                      {ROLE_CATALOG.map((r) => (
                        <option key={r.role} value={r.role}>
                          {r.role.replace('_', ' ')} ({roleCounts[r.role] || 0})
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="inline-flex p-1 rounded-full bg-zinc-100/90 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 self-start">
                  {(['ALL', 'Active', 'Invited', 'Suspended'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                        statusFilter === st
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                          : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                      }`}
                    >
                      {st === 'ALL' ? 'All Status' : st === 'Invited' ? 'Pending Setup' : st}
                    </button>
                  ))}
                </div>
              </div>

              {/* Directory Table */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50/80 dark:bg-zinc-950/50 text-zinc-400 uppercase text-[10px] font-semibold tracking-wider border-b border-zinc-100 dark:border-zinc-800">
                    <tr>
                      <th className="px-5 py-3.5">Identity</th>
                      <th className="px-4 py-3.5">Position &amp; Dept</th>
                      <th className="px-4 py-3.5">Role</th>
                      <th className="px-4 py-3.5">Access &amp; Permissions</th>
                      <th className="px-4 py-3.5">Lifecycle Status</th>
                      <th className="px-5 py-3.5 text-right">Governance Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
                    {loading && users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center text-zinc-400">
                          <div className="flex flex-col items-center gap-2.5">
                            <QuestoLoader size="lg" />
                            <span>Loading organization users...</span>
                          </div>
                        </td>
                      </tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center space-y-2">
                          <Users className="w-7 h-7 text-zinc-300 dark:text-zinc-700 mx-auto" />
                          <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                            No users provisioned yet
                          </p>
                          <p className="text-xs text-zinc-400 max-w-md mx-auto">
                            Invite your first user to generate secure temporary login credentials and dispatch an onboarding email automatically.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setInviteName('');
                              setInviteEmail('');
                              setInvitePosition('');
                              setInviteDept('Engineering');
                              setInviteRole('ENGINEER');
                              setInvitePerms(new Set(DEFAULT_ROLE_PERMISSIONS.ENGINEER));
                              setInviteNote('');
                              setInviteError('');
                              setCustomizeInvitePerms(false);
                              setShowInviteModal(true);
                            }}
                            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Invite First User</span>
                          </button>
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((item) => {
                        const initials =
                          item.name
                            .split(/\s+/)
                            .map((p) => p[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase() || 'QU';
                        const hasCustomOverrides =
                          item.permissionGrants.length > 0 || item.permissionRevokes.length > 0;
                        const isSelf = Boolean(user?.email && item.email.toLowerCase() === user.email.toLowerCase());
                        const isBusy = busyEmail === item.email;

                        return (
                          <tr
                            key={item.email}
                            className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/35 transition-colors"
                          >
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3 min-w-[200px]">
                                <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-200/70 dark:ring-indigo-500/30 flex items-center justify-center font-semibold text-[11px] shrink-0">
                                  {initials}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-zinc-950 dark:text-white truncate">
                                      {item.name}
                                    </span>
                                    {item.isCreator && (
                                      <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                                        Creator
                                      </span>
                                    )}
                                    {isSelf && (
                                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                                        YOU
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] font-mono text-zinc-400 block truncate">
                                    {item.email}
                                  </span>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-3.5">
                              <p className="font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                                {item.position}
                              </p>
                              <p className="text-[11px] text-zinc-400">{item.department}</p>
                            </td>

                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold ring-1 ${
                                  ROLE_BADGE_CLASS[item.role] || ROLE_BADGE_CLASS.ENGINEER
                                }`}
                              >
                                {item.role.replace('_', ' ')}
                              </span>
                            </td>

                            <td className="px-4 py-3.5">
                              <button
                                type="button"
                                onClick={() => openPermissionDrawer(item)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-zinc-700 dark:text-zinc-200 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                <span className="tabular-nums">
                                  {item.effectivePermissions.length}/{PERMISSION_CATALOG.length} grants
                                </span>
                                {hasCustomOverrides && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="Custom permission overrides active" />
                                )}
                              </button>
                            </td>

                            <td className="px-4 py-3.5">
                              <div className="flex flex-col gap-0.5">
                                <span
                                  className={`inline-flex w-fit items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                                    item.status === 'Active'
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                      : item.status === 'Suspended'
                                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                      : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      item.status === 'Active'
                                        ? 'bg-emerald-500'
                                        : item.status === 'Suspended'
                                        ? 'bg-rose-500'
                                        : 'bg-amber-500'
                                    }`}
                                  />
                                  {item.status === 'Invited' ? 'Pending Setup' : item.status}
                                </span>
                                <span className="text-[10px] text-zinc-400 font-mono">
                                  {item.lastLoginAt
                                    ? `Last login ${item.lastLoginAt.split(' ')[0]}`
                                    : item.invitedAt
                                    ? `Invited ${item.invitedAt.split(' ')[0]}`
                                    : 'Active'}
                                </span>
                              </div>
                            </td>

                            <td className="px-5 py-3.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy || (Boolean(item.isCreator) && !user?.isCreator && !isRootAdmin)}
                                  onClick={() => openPermissionDrawer(item)}
                                  title={
                                    item.isCreator && !user?.isCreator && !isRootAdmin
                                      ? 'Only the Workspace Creator can modify Creator access policy'
                                      : 'Edit role & permissions'
                                  }
                                  className="px-2.5 py-1 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  Permissions
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || isSelf || (Boolean(item.isCreator) && !user?.isCreator)}
                                  onClick={() => void handleResetCredentials(item)}
                                  title={
                                    item.isCreator && !user?.isCreator
                                      ? 'Only the Workspace Creator can reset Creator credentials'
                                      : isSelf
                                      ? 'Use Settings to change your own password'
                                      : 'Reset temporary password & resend onboarding email'
                                  }
                                  className="p-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || isSelf || Boolean(item.isCreator)}
                                  onClick={() => void handleToggleStatus(item)}
                                  title={
                                    item.isCreator
                                      ? 'Workspace Creator account cannot be suspended'
                                      : isSelf
                                      ? 'Cannot suspend yourself'
                                      : item.status === 'Suspended'
                                      ? 'Reactivate account'
                                      : 'Suspend account'
                                  }
                                  className="p-1.5 rounded-full bg-zinc-100 hover:bg-amber-50 dark:bg-zinc-800 dark:hover:bg-amber-500/15 text-zinc-600 hover:text-amber-700 dark:text-zinc-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  {item.status === 'Suspended' ? (
                                    <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <PauseCircle className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || isSelf || Boolean(item.isCreator)}
                                  onClick={() => setRemovingUser(item)}
                                  title={
                                    item.isCreator
                                      ? 'Workspace Creator cannot be removed'
                                      : isSelf
                                      ? 'Cannot remove your own account'
                                      : 'Remove user'
                                  }
                                  className="p-1.5 rounded-full bg-zinc-100 hover:bg-rose-50 dark:bg-zinc-800 dark:hover:bg-rose-500/15 text-zinc-600 hover:text-rose-700 dark:text-zinc-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {activeTab === 'matrix' && (
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-x-auto">
              <div className="p-5 border-b border-zinc-100 dark:border-zinc-800">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Enterprise RBAC Role &amp; Capability Matrix
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Baseline capabilities inherited by each role. Organizational Heads can customize individual grants or revokes per user.
                </p>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50/80 dark:bg-zinc-950/50 text-zinc-500 text-[10px] font-semibold uppercase tracking-wider border-b border-zinc-100 dark:border-zinc-800">
                  <tr>
                    <th className="px-5 py-3">Permission Capability</th>
                    {ROLE_CATALOG.map((r) => (
                      <th key={r.role} className="px-3 py-3 text-center whitespace-nowrap">
                        <div>{r.role.replace('_', ' ')}</div>
                        <div className="text-[9px] font-normal text-zinc-400">{roleCounts[r.role] || 0} users</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {PERMISSION_CATALOG.map((perm) => (
                    <tr key={perm.key} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">{perm.label}</p>
                        <p className="text-[11px] text-zinc-400">{perm.description}</p>
                      </td>
                      {ROLE_CATALOG.map((r) => {
                        const enabled = (DEFAULT_ROLE_PERMISSIONS[r.role] || []).includes(perm.key);
                        return (
                          <td key={r.role} className="px-3 py-3 text-center">
                            {enabled ? (
                              <span className="inline-flex w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 items-center justify-center">
                                <Check className="w-3 h-3" />
                              </span>
                            ) : (
                              <span className="inline-block w-1.5 h-0.5 rounded bg-zinc-300 dark:bg-zinc-700" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="space-y-4">
              {/* Audit Filter Toolbar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-72 sm:w-80">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={auditQuery}
                      onChange={(e) => setAuditQuery(e.target.value)}
                      placeholder="Search actor, target email, action, ID..."
                      className="w-full h-9 pl-9 pr-4 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>

                  <div className="relative">
                    <select
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      aria-label="Filter by audit action"
                      className="h-9 pl-3.5 pr-9 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 outline-none appearance-none cursor-pointer"
                    >
                      <option value="ALL">All Events ({auditEvents.length})</option>
                      {auditActions.map((act) => (
                        <option key={act} value={act}>
                          {act.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex p-1 rounded-full bg-zinc-100/90 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
                    {(['ALL', 'INFO', 'WARN', 'CRITICAL'] as const).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => setAuditSeverityFilter(sev)}
                        className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          auditSeverityFilter === sev
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                            : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                        }`}
                      >
                        {sev === 'ALL' ? 'All Severities' : sev}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={filteredAuditEvents.length === 0}
                    onClick={handleExportAuditCsv}
                    className="h-9 px-3.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {/* Enterprise IAM Audit Table */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-x-auto">
                <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <Activity className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                        Identity &amp; Access Audit Trail
                      </h3>
                      <p className="text-[11px] text-zinc-400">
                        Immutable compliance stream of user provisioning, role &amp; permission changes, password rotations, and suspensions.
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                    Showing {filteredAuditEvents.length} of {auditEvents.length} events
                  </span>
                </div>

                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50/80 dark:bg-zinc-950/50 text-zinc-500 text-[10px] font-semibold uppercase tracking-wider border-b border-zinc-100 dark:border-zinc-800">
                    <tr>
                      <th className="px-5 py-3">Timestamp (UTC)</th>
                      <th className="px-4 py-3">Event &amp; Severity</th>
                      <th className="px-4 py-3">Target Identity</th>
                      <th className="px-4 py-3">Performed By</th>
                      <th className="px-4 py-3">Outcome</th>
                      <th className="px-5 py-3 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {loading && auditEvents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center text-zinc-400">
                          <div className="flex flex-col items-center gap-2.5">
                            <QuestoLoader size="lg" />
                            <span>Loading audit trail...</span>
                          </div>
                        </td>
                      </tr>
                    ) : filteredAuditEvents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center text-zinc-400">
                          {auditEvents.length === 0
                            ? 'No IAM audit events recorded yet. Invites, logins, password rotations, and permission edits will appear here.'
                            : 'No audit events match your current filters.'}
                        </td>
                      </tr>
                    ) : (
                      filteredAuditEvents.map((ev) => {
                        const isExpanded = expandedAuditId === ev.id;
                        const meta = (ev.metadata || {}) as Record<string, unknown>;
                        const metaRole = typeof meta.role === 'string' ? meta.role : typeof meta.nextRole === 'string' ? meta.nextRole : '';
                        const metaPos = typeof meta.position === 'string' ? meta.position : '';
                        const emailSentFlag = typeof meta.emailSent === 'boolean' ? meta.emailSent : null;

                        return (
                          <React.Fragment key={ev.id}>
                            <tr className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 transition-colors">
                              <td className="px-5 py-3.5 whitespace-nowrap">
                                <p className="font-mono text-[11px] font-medium text-zinc-900 dark:text-zinc-100">
                                  {ev.timestamp || '—'}
                                </p>
                                <p className="font-mono text-[10px] text-zinc-400 truncate max-w-[160px]">{ev.id}</p>
                              </td>

                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ring-1 ring-inset ${
                                      AUDIT_ACTION_BADGE[ev.action] ||
                                      'bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700'
                                    }`}
                                  >
                                    {ev.action.replace(/_/g, ' ')}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold ${
                                      ev.severity === 'CRITICAL'
                                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                        : ev.severity === 'WARN'
                                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                                    }`}
                                  >
                                    {ev.severity}
                                  </span>
                                </div>
                              </td>

                              <td className="px-4 py-3.5">
                                <p className="font-mono text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                                  {ev.target || '—'}
                                </p>
                                {(metaRole || metaPos || emailSentFlag !== null) && (
                                  <p className="text-[10px] text-zinc-400 mt-0.5">
                                    {[
                                      metaRole ? metaRole.replace('_', ' ') : '',
                                      metaPos,
                                      emailSentFlag === true
                                        ? 'Credentials Emailed'
                                        : emailSentFlag === false
                                        ? 'Email Not Sent'
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <p className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200">
                                  {ev.actor || 'system@questo.app'}
                                </p>
                                {typeof meta.actorRole === 'string' && meta.actorRole && (
                                  <p className="text-[10px] text-zinc-400">{meta.actorRole.replace('_', ' ')}</p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium ${
                                    ev.outcome === 'BLOCKED'
                                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                      : ev.outcome === 'FLAGGED'
                                      ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      ev.outcome === 'BLOCKED'
                                        ? 'bg-rose-500'
                                        : ev.outcome === 'FLAGGED'
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                    }`}
                                  />
                                  {ev.outcome || 'SUCCESS'}
                                </span>
                              </td>

                              <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setExpandedAuditId(isExpanded ? null : ev.id)}
                                  className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 text-[11px] font-medium cursor-pointer"
                                >
                                  {isExpanded ? 'Hide' : 'Inspect'}
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-zinc-50/80 dark:bg-zinc-950/60">
                                <td colSpan={6} className="px-5 py-3.5">
                                  <div className="rounded-xl bg-zinc-950 text-zinc-100 p-3.5 font-mono text-[11px] overflow-x-auto border border-zinc-800">
                                    <pre className="whitespace-pre-wrap break-all">
                                      {JSON.stringify(
                                        {
                                          id: ev.id,
                                          timestamp: ev.timestamp,
                                          category: ev.category,
                                          severity: ev.severity,
                                          action: ev.action,
                                          actor: ev.actor,
                                          target: ev.target,
                                          origin: ev.region,
                                          metadata: ev.metadata || {},
                                        },
                                        null,
                                        2
                                      )}
                                    </pre>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Invite User Modal ── */}
      {showInviteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => setShowInviteModal(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/30 flex items-center justify-center">
                  <Mail className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white">Invite User with Credentials</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Generates temporary password and emails login credentials + company position automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="e.g. Aanya Sharma"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="aanya@company.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Position / Title at Company
                  </label>
                  <input
                    type="text"
                    required
                    value={invitePosition}
                    onChange={(e) => setInvitePosition(e.target.value)}
                    placeholder="e.g. Staff Backend Engineer"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Department</label>
                  <input
                    type="text"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Engineering"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Assigned RBAC Role</label>
                <div className="relative">
                  <select
                    value={inviteRole}
                    onChange={(e) => handleSelectInviteRole(e.target.value as UserRole)}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none cursor-pointer"
                  >
                    {(isRootAdmin ? ROLE_CATALOG : TENANT_ROLE_OPTIONS).map((opt) => (
                      <option key={opt.role} value={opt.role}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 block">
                      Explicit Permissions ({invitePerms.size}/{PERMISSION_CATALOG.length} active)
                    </span>
                    <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                      New invitees start with 0 permissions until you grant capabilities below.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomizeInvitePerms((v) => !v)}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                  >
                    {customizeInvitePerms ? 'Hide list' : 'Grant permissions'}
                  </button>
                </div>

                {customizeInvitePerms && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {PERMISSION_CATALOG.map((perm) => {
                      const checked = invitePerms.has(perm.key);
                      return (
                        <label
                          key={perm.key}
                          className="flex items-start gap-2 p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 text-[11px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(invitePerms);
                              if (checked) next.delete(perm.key);
                              else next.add(perm.key);
                              setInvitePerms(next);
                            }}
                            className="mt-0.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="font-medium text-zinc-800 dark:text-zinc-200 leading-tight">{perm.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Onboarding Note (Optional)
                  </label>
                  <VoiceMicButton
                    label="Dictate"
                    promptHint="Welcome onboarding note for a new workspace user."
                    onTranscript={(t) =>
                      setInviteNote((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
                    }
                  />
                </div>
                <textarea
                  rows={2}
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  placeholder="Welcome aboard! Please change your temporary password on first sign-in."
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300">
                <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  A 16-character cryptographic temporary password will be emailed automatically and hashed with scrypt. The user must set a personal password upon first sign-in.
                </span>
              </div>

              {inviteError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{inviteError}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {inviting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{inviting ? 'Provisioning & Sending...' : 'Provision & Email Credentials'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Permissions & Role Drawer ── */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
          onClick={() => setEditingUser(null)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-zinc-900 h-full border-l border-zinc-200 dark:border-zinc-800 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  Access Policy · {editingUser.name}
                </h3>
                <p className="text-xs font-mono text-zinc-400">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Position / Title
                  </label>
                  <input
                    type="text"
                    value={editPosition}
                    onChange={(e) => setEditPosition(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={editDept}
                    onChange={(e) => setEditDept(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">Base RBAC Role</label>
                  <button
                    type="button"
                    onClick={() => setEditPerms(new Set(DEFAULT_ROLE_PERMISSIONS[editRole] || []))}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to role defaults</span>
                  </button>
                </div>
                <div className="relative">
                  <select
                    value={editRole}
                    onChange={(e) => handleDrawerRoleChange(e.target.value as UserRole)}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 appearance-none cursor-pointer"
                  >
                    {(isRootAdmin ? ROLE_CATALOG : TENANT_ROLE_OPTIONS).map((r) => (
                      <option key={r.role} value={r.role}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="space-y-4">
                {CATEGORIES.map((cat) => {
                  const catPerms = PERMISSION_CATALOG.filter((p) => p.category === cat);
                  const defaults = new Set<PermissionKey>(DEFAULT_ROLE_PERMISSIONS[editRole] || []);
                  return (
                    <div key={cat} className="space-y-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        {cat}
                      </span>
                      <div className="space-y-2">
                        {catPerms.map((perm) => {
                          const enabled = editPerms.has(perm.key);
                          const inDefault = defaults.has(perm.key);
                          const tag =
                            enabled && !inDefault
                              ? 'CUSTOM GRANT'
                              : !enabled && inDefault
                              ? 'REVOKED'
                              : inDefault
                              ? 'ROLE DEFAULT'
                              : '';

                          return (
                            <label
                              key={perm.key}
                              className={`flex items-start justify-between gap-3 p-3 rounded-2xl border transition-colors cursor-pointer ${
                                enabled
                                  ? 'bg-indigo-50/40 dark:bg-indigo-500/10 border-indigo-200/80 dark:border-indigo-500/30'
                                  : 'bg-zinc-50/70 dark:bg-zinc-950/60 border-zinc-200/70 dark:border-zinc-800'
                              }`}
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                    {perm.label}
                                  </span>
                                  {tag && (
                                    <span
                                      className={`text-[9px] font-mono px-1.5 py-0.2 rounded-full ${
                                        tag === 'CUSTOM GRANT'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : tag === 'REVOKED'
                                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                          : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500'
                                      }`}
                                    >
                                      {tag}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{perm.description}</p>
                              </div>
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => {
                                  const next = new Set(editPerms);
                                  if (enabled) next.delete(perm.key);
                                  else next.add(perm.key);
                                  setEditPerms(next);
                                }}
                                className="mt-1 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {permError && (
              <div className="mx-6 mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{permError}</span>
              </div>
            )}

            <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 bg-zinc-50/60 dark:bg-zinc-950/60">
              <span className="text-[11px] text-zinc-400 tabular-nums">
                {editPerms.size} of {PERMISSION_CATALOG.length} capabilities granted
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingPerms}
                  onClick={() => void handleSavePermissions()}
                  className="px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {savingPerms ? 'Saving...' : 'Save Access Policy'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirm Removal Modal ── */}
      {removingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => setRemovingUser(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Remove {removingUser.name}?
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  This permanently removes <span className="font-mono text-zinc-700 dark:text-zinc-200">{removingUser.email}</span> ({removingUser.role.replace('_', ' ')}) from this organization&apos;s user directory and revokes all login credentials and RBAC permissions.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRemovingUser(null)}
                className="px-4 py-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyEmail === removingUser.email}
                onClick={() => void handleConfirmRemove()}
                className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyEmail === removingUser.email ? 'Removing...' : 'Remove User'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
