import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Users, Flame, Crown, Search, X, ShieldCheck,
  Award, CheckCircle2, ArrowUpDown, UserPlus, Mail, AlertCircle, Trash2,
  SlidersHorizontal, Check, RotateCcw, ArrowRight, ArrowUp, ArrowDown, AlertTriangle,
  KeyRound, Copy, Link2, Info, Lock
} from 'lucide-react';
import { QuestoLoader } from '../../components/ui/Loading';
import { FunctionalRole, PermissionKey, TaskItem, TeamMember, UserRole } from '../../types';
import { ApiService, InternEodItem, WorkspaceUserItem } from '../../services/api';
import {
  ACTIVITY_WINDOW_DAYS,
  ActivitySparkline,
  LastActiveBadge,
  TeamActivityCard,
  buildTeamActivity,
} from '../../components/TeamActivity';
import { ConnectedWorkspacesCard } from '../../components/ConnectedWorkspaces';
import { useAuth } from '../../contexts/AuthContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  EXECUTIVE_HIERARCHY_ROLES,
  isHierarchyAccount,
  PERMISSION_CATALOG,
  PERMISSIONS,
  ROLE_CATALOG,
  TENANT_ROLE_OPTIONS,
} from '../../lib/permissions';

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

const getRoleGroup = (role: string): 'Leadership' | 'Developers' | 'Marketing' | 'Other' => {
  const upper = role.toUpperCase();
  if (['CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD', 'SUPER_ADMIN'].includes(upper)) {
    return 'Leadership';
  }
  if (upper === 'MARKETER') return 'Marketing';
  if (upper === 'DEVELOPER' || upper === 'ENGINEER' || upper === 'INTERN') return 'Developers';
  return 'Other';
};

const ROLE_TIER_ORDER: UserRole[] = [
  'TRIAL_CANDIDATE',
  'INTERN',
  'OTHER',
  'MARKETER',
  'DEVELOPER',
  'ENGINEER',
  'TEAM_LEAD',
  'HR',
  'CBO',
  'CMO',
  'CTO',
  'CEO',
  'SUPER_ADMIN',
];

const ROLE_UI_GROUPS: Array<{ label: string; roles: UserRole[] }> = [
  { label: 'Executive & Governing', roles: ['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO'] },
  { label: 'Management & Ops', roles: ['HR', 'TEAM_LEAD'] },
  { label: 'Contributors', roles: ['DEVELOPER', 'ENGINEER', 'MARKETER', 'OTHER'] },
  { label: 'Onboarding', roles: ['INTERN', 'TRIAL_CANDIDATE'] },
];

const ROLE_BADGE_TONE: Record<string, string> = {
  SUPER_ADMIN: 'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
  CEO: 'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  CTO: 'bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30',
  CMO: 'bg-pink-50 text-pink-700 ring-pink-200/80 dark:bg-pink-500/15 dark:text-pink-300 dark:ring-pink-500/30',
  CBO: 'bg-teal-50 text-teal-700 ring-teal-200/80 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30',
  HR: 'bg-cyan-50 text-cyan-700 ring-cyan-200/80 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-500/30',
  TEAM_LEAD: 'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30',
  DEVELOPER: 'bg-violet-50 text-violet-700 ring-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30',
  ENGINEER: 'bg-purple-50 text-purple-700 ring-purple-200/80 dark:bg-purple-500/15 dark:text-purple-300 dark:ring-purple-500/30',
  MARKETER: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200/80 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-500/30',
  OTHER: 'bg-zinc-100 text-zinc-700 ring-zinc-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700',
  INTERN: 'bg-blue-50 text-blue-700 ring-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30',
  TRIAL_CANDIDATE: 'bg-orange-50 text-orange-700 ring-orange-200/80 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30',
};

const ACCESS_CATEGORIES: Array<'Administration' | 'Leadership & People' | 'Execution'> = [
  'Administration',
  'Leadership & People',
  'Execution',
];

function computeRolePermissionDiff(role: UserRole, desired: Set<PermissionKey>) {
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

export const TeamPage: React.FC = () => {
  const { user, baseUser, workspace, switchFunctionalRole, refreshWorkspace } = useAuth();
  const canManageTeam = PERMISSIONS.canManageTeamMembers(user);
  const canManageAccess = PERMISSIONS.canManageUsers(user);
  const canInvite = PERMISSIONS.canManageWorkspaceInvites(user);
  // Permission grants and Hierarchy roles (CEO/CTO/CMO/CBO/HR) are the Workspace Creator's call alone.
  const canDelegate = PERMISSIONS.canDelegateAccess(user);
  // CEO/CTO with User Management: may switch only the invite permission, only for non-leadership members.
  const canGrantInvite = !canDelegate && PERMISSIONS.canGrantInvitePermission(user);
  const isRootAdmin = baseUser?.role === 'SUPER_ADMIN' || user?.role === 'SUPER_ADMIN';
  // Connected workspaces: Hierarchy sees them, only the Creator links/unlinks. "network" shows partners' people too.
  const showConnections = isHierarchyAccount(user);
  const [activeConnections, setActiveConnections] = useState(0);
  const [scope, setScope] = useState<'workspace' | 'network'>('workspace');
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [eods, setEods] = useState<InternEodItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [iamUsersByEmail, setIamUsersByEmail] = useState<Record<string, WorkspaceUserItem>>({});
  const [roleFilter, setRoleFilter] = useState<'All' | 'Leadership' | 'Developers' | 'Marketing' | 'Other'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'xp' | 'reliability' | 'streak'>('xp');

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('DEVELOPER');
  const [inviteDept, setInviteDept] = useState('Engineering');
  const [inviteNote, setInviteNote] = useState('');
  const [sendEmailInvite, setSendEmailInvite] = useState(true);
  const [inviting, setInviting] = useState(false);
  const [updatingEmail, setUpdatingEmail] = useState<string | null>(null);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [copiedToken, setCopiedToken] = useState<'code' | 'link' | null>(null);
  const [inviteBanner, setInviteBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [showRbacModal, setShowRbacModal] = useState(false);
  const [rbacScopeFilter, setRbacScopeFilter] = useState<'ALL' | 'TENANT_ADMIN' | 'TENANT_MEMBER'>('ALL');

  // Interactive Role & Access Modal State
  const [managingMember, setManagingMember] = useState<TeamMember | null>(null);
  const [draftRole, setDraftRole] = useState<UserRole>('ENGINEER');
  const [draftPerms, setDraftPerms] = useState<Set<PermissionKey>>(new Set());
  const [confirmingRoleChange, setConfirmingRoleChange] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const loadTeam = async () => {
    const [members, iamRes, recentEods, allTasks] = await Promise.all([
      ApiService.getTeam(scope),
      canManageAccess ? ApiService.getWorkspaceUsers() : Promise.resolve(null),
      ApiService.getRecentEods(scope).catch(() => [] as InternEodItem[]),
      ApiService.getTasks(scope).catch(() => [] as TaskItem[]),
    ]);
    setTeam(members);
    setEods(recentEods);
    setTasks(allTasks);
    if (iamRes?.ok) {
      const map: Record<string, WorkspaceUserItem> = {};
      for (const u of iamRes.users) {
        map[u.email.toLowerCase()] = u;
      }
      setIamUsersByEmail(map);
    }
  };

  useEffect(() => {
    setTeam([]);
    void loadTeam();
  }, [canManageAccess, scope, user?.companyId, user?.email]);

  useEffect(() => {
    if (activeConnections === 0 && scope === 'network') setScope('workspace');
  }, [activeConnections, scope]);

  useEffect(() => {
    if (!showRbacModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRbacModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showRbacModal]);

  useEffect(() => {
    if (!managingMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingAccess) {
        setManagingMember(null);
        setConfirmingRoleChange(false);
        setAccessError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [managingMember, savingAccess]);

  const roleOptions = useMemo(
    () =>
      isRootAdmin
        ? ROLE_CATALOG
        : canDelegate
        ? TENANT_ROLE_OPTIONS
        : TENANT_ROLE_OPTIONS.filter((opt) => opt.scope !== 'TENANT_ADMIN'),
    [isRootAdmin, canDelegate]
  );

  const openRoleAccessModal = (member: TeamMember) => {
    const iamRecord = iamUsersByEmail[member.email.toLowerCase()];
    const initialRole = (iamRecord?.role || member.role) as UserRole;
    const initialPerms = iamRecord?.effectivePermissions
      ? iamRecord.effectivePermissions
      : DEFAULT_ROLE_PERMISSIONS[initialRole] || [];
    setManagingMember(member);
    setDraftRole(initialRole);
    setDraftPerms(new Set(initialPerms));
    setConfirmingRoleChange(false);
    setAccessError(null);
  };

  const closeRoleAccessModal = () => {
    if (savingAccess) return;
    setManagingMember(null);
    setConfirmingRoleChange(false);
    setAccessError(null);
  };

  const selectModalRole = (nextRole: UserRole) => {
    setDraftRole(nextRole);
    // Delegated admins may switch roles but must leave the Creator's permission grants untouched.
    if (canDelegate) setDraftPerms(new Set(DEFAULT_ROLE_PERMISSIONS[nextRole] || []));
    setConfirmingRoleChange(false);
    setAccessError(null);
  };

  const stepModalRoleTier = (delta: 1 | -1) => {
    const allowedRoles = ROLE_TIER_ORDER.filter((r) => roleOptions.some((o) => o.role === r));
    const idx = allowedRoles.indexOf(draftRole);
    if (idx < 0) return;
    const next = allowedRoles[idx + delta];
    if (next) selectModalRole(next);
  };

  const toggleDraftPerm = (key: PermissionKey) => {
    if (draftRole === 'SUPER_ADMIN') return;
    const inviteOnly = canGrantInvite && key === 'manage_users' && !EXECUTIVE_HIERARCHY_ROLES.has(draftRole);
    if (!canDelegate && !inviteOnly) return;
    setDraftPerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyRoleAndAccessChanges = async () => {
    if (!managingMember || savingAccess) return;
    setSavingAccess(true);
    setInviteBanner(null);
    setAccessError(null);

    const iamRecord = iamUsersByEmail[managingMember.email.toLowerCase()];
    const currentRole = (iamRecord?.role || managingMember.role) as UserRole;
    const isRoleChanged = draftRole !== currentRole;
    const overrides = computeRolePermissionDiff(draftRole, draftPerms);

    try {
      if (canManageAccess) {
        const res = await ApiService.updateWorkspaceUserPermissions(managingMember.email, {
          role: draftRole,
          ...overrides,
        });
        if (res.ok) {
          await loadTeam();
          setManagingMember(null);
          setConfirmingRoleChange(false);
          setAccessError(null);
          setInviteBanner({
            ok: true,
            text: isRoleChanged
              ? `Updated ${managingMember.name}'s role to ${draftRole.replace('_', ' ')} (${draftPerms.size}/${PERMISSION_CATALOG.length} capabilities).`
              : `Updated ${managingMember.name}'s access level (${draftPerms.size}/${PERMISSION_CATALOG.length} capabilities).`,
          });
          return;
        }
        setAccessError(res.message || `Could not update access for ${managingMember.name}.`);
        return;
      }

      if (isRoleChanged) {
        const res = await ApiService.updateTeamMemberRole(managingMember.email, draftRole, {
          actorRole: user?.role,
          actorEmail: user?.email,
        });
        if (res.success) {
          await loadTeam();
          setManagingMember(null);
          setConfirmingRoleChange(false);
          setAccessError(null);
          setInviteBanner({ ok: true, text: `Updated ${managingMember.name}'s role to ${draftRole.replace('_', ' ')}.` });
        } else {
          setAccessError(res.message || `Could not update role for ${managingMember.name}.`);
        }
      }
    } finally {
      setSavingAccess(false);
    }
  };

  const handleCopyToken = async (kind: 'code' | 'link', value?: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(kind);
      setTimeout(() => setCopiedToken(null), 1800);
    } catch {
      setCopiedToken(null);
    }
  };

  const handleRotateCode = async () => {
    if (!user?.companyId || !user?.email || !canManageTeam) return;
    setRotatingCode(true);
    try {
      await ApiService.rotateWorkspaceInviteCode(user.companyId, user.email);
      await refreshWorkspace();
      setInviteBanner({ ok: true, text: 'Generated a fresh workspace invite code & link.' });
    } catch (err) {
      setInviteBanner({ ok: false, text: err instanceof Error ? err.message : 'Unable to rotate invite code.' });
    } finally {
      setRotatingCode(false);
    }
  };

  const handleTrackSwitch = async (nextRole: FunctionalRole) => {
    setSwitchingRole(true);
    const res = await switchFunctionalRole(nextRole);
    setSwitchingRole(false);
    setInviteBanner({ ok: res.success, text: res.message });
    if (res.success) await loadTeam();
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    // Every role goes through the workspace invite when this org has a workspace: it creates a real login,
    // puts the person on the roster (so the Team list shows them) and emails credentials + join link.
    const isCodeInvite = Boolean(workspace?.workspaceId && workspace.workspaceId === user?.companyId);
    if (!inviteEmail.trim()) return;
    if (!canInvite) return;
    setInviting(true);
    setInviteBanner(null);

    const addedName = inviteName.trim() || inviteEmail.trim().split('@')[0];
    try {
      if (isCodeInvite && user?.companyId && user?.email) {
        // Functional roles join through a workspace invite code / join link.
        const res = await ApiService.inviteWorkspaceMember(user.companyId, {
          actorEmail: user.email,
          email: inviteEmail.trim(),
          name: addedName,
          role: inviteRole,
          customNote: inviteNote.trim(),
          sendEmail: sendEmailInvite,
        });
        await loadTeam();
        setShowInviteModal(false);
        setInviteName('');
        setInviteEmail('');
        setInviteNote('');
        setInviteBanner(
          res.emailSent
            ? { ok: true, text: `Added ${addedName} (${inviteRole.replace('_', ' ')}) and emailed their login + join link via ${res.from || 'mail'}.` }
            : { ok: true, text: `Added ${addedName} (${inviteRole.replace('_', ' ')}). Share the join link with them (${res.emailError || 'mail skipped'}).` }
        );
      } else {
        // Leadership / managed roles are provisioned with emailed credentials (IAM).
        const res = await ApiService.sendInvite({
          name: addedName,
          email: inviteEmail.trim(),
          role: inviteRole,
          department: inviteDept.trim() || 'Engineering',
          customNote: inviteNote.trim(),
          sendEmail: sendEmailInvite,
          actorRole: user?.role,
          actorEmail: user?.email,
        });
        await loadTeam();
        setShowInviteModal(false);
        setInviteName('');
        setInviteEmail('');
        setInviteNote('');
        setInviteBanner(
          res.status === 'error'
            ? { ok: false, text: `Failed to add ${addedName}: ${res.emailError || 'Backend error'}` }
            : !sendEmailInvite
            ? { ok: true, text: `Added ${addedName} (${inviteRole.replace('_', ' ')}) to this organization.` }
            : res.emailSent
            ? { ok: true, text: `Added ${addedName} (${inviteRole.replace('_', ' ')}) and sent welcome email from ${res.from || 'QuestO Mail'}.` }
            : { ok: false, text: `Added ${addedName} to directory, but email failed: ${res.emailError || 'Check Mail API config'}` }
        );
      }
    } catch (err) {
      setInviteBanner({ ok: false, text: err instanceof Error ? err.message : 'Unable to send invite.' });
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (member: TeamMember) => {
    if (!canManageTeam) return;
    const iamTarget = iamUsersByEmail[member.email.toLowerCase()];
    if (iamTarget?.isCreator) {
      setInviteBanner({ ok: false, text: 'The Workspace Creator cannot be removed from the organization.' });
      return;
    }
    if (user?.email && member.email.toLowerCase() === user.email.toLowerCase()) {
      setInviteBanner({ ok: false, text: 'You cannot remove your own currently signed-in account.' });
      return;
    }
    if (typeof window !== 'undefined' && !window.confirm(`Remove ${member.name} (${member.email}) from this organization?`)) {
      return;
    }
    setUpdatingEmail(member.email);
    const res = await ApiService.removeTeamMember(member.email, {
      actorRole: user?.role,
      actorEmail: user?.email,
    });
    if (res.success) {
      await loadTeam();
      setInviteBanner({ ok: true, text: `Removed ${member.name} (${member.email}) from this organization.` });
    } else {
      setInviteBanner({ ok: false, text: res.message || `Could not remove ${member.name}.` });
    }
    setUpdatingEmail(null);
  };

  const rankedByXp = useMemo(
    () => [...team].sort((a, b) => b.totalXp - a.totalXp),
    [team]
  );

  const top3 = rankedByXp.slice(0, 3);
  const totalOrgXp = team.reduce((sum, m) => sum + (Number(m.totalXp) || 0), 0);
  const totalQuestsDone = team.reduce((sum, m) => sum + (Number(m.tasksCompleted) || 0), 0);
  const avgReliability =
    team.length > 0
      ? Math.round(team.reduce((sum, m) => sum + (Number(m.deliveryReliability) || 0), 0) / team.length)
      : 0;
  const topStreakMember = [...team].sort((a, b) => b.streakDays - a.streakDays)[0];

  const activityIndex = useMemo(() => buildTeamActivity(team, eods, tasks), [team, eods, tasks]);

  const rankLookup = useMemo(() => {
    const map = new Map<string, number>();
    rankedByXp.forEach((m, idx) => map.set(m.email, idx + 1));
    return map;
  }, [rankedByXp]);

  const filteredTeam = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...team]
      .filter((member) => {
        const matchRole = roleFilter === 'All' || getRoleGroup(member.role) === roleFilter;
        const matchSearch =
          !q ||
          member.name.toLowerCase().includes(q) ||
          member.email.toLowerCase().includes(q) ||
          member.title.toLowerCase().includes(q) ||
          member.role.toLowerCase().includes(q);
        return matchRole && matchSearch;
      })
      .sort((a, b) => {
        if (sortBy === 'reliability') return b.deliveryReliability - a.deliveryReliability;
        if (sortBy === 'streak') return b.streakDays - a.streakDays;
        return b.totalXp - a.totalXp;
      });
  }, [team, roleFilter, searchQuery, sortBy]);

  const roleCounts = useMemo(() => ({
    All: team.length,
    Leadership: team.filter((m) => getRoleGroup(m.role) === 'Leadership').length,
    Developers: team.filter((m) => getRoleGroup(m.role) === 'Developers').length,
    Marketing: team.filter((m) => getRoleGroup(m.role) === 'Marketing').length,
    Other: team.filter((m) => getRoleGroup(m.role) === 'Other').length,
  }), [team]);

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
                  Team &amp; Org Hierarchy
                </span>
              </div>
              <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-zinc-950 dark:text-white leading-tight">
                Team &amp; Performance Directory
              </h1>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 max-w-2xl">
                Track engineering velocity, active check-in streaks, XP progression, and delivery reliability across your organization.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-auto">
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-zinc-100/80 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200">
                <Users className="w-3.5 h-3.5 text-zinc-500" />
                <span className="tabular-nums font-semibold">{team.length}</span>
                <span className="text-zinc-400">active members</span>
              </div>
              <button
                type="button"
                onClick={() => setShowRbacModal(true)}
                title="Tenant Role-Based Access Control (RBAC) Guide"
                aria-label="View Tenant RBAC Roles and Permissions"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-zinc-100/90 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                <Info className="w-4 h-4" />
              </button>
              {(canInvite || canManageTeam) && (
                <>
                  {canManageTeam && (
                    <Link
                      to="/app/users"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Manage Users &amp; Permissions</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite Member</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {inviteBanner && (
            <div
              className={`p-3 rounded-2xl text-xs font-medium flex items-center justify-between gap-2 border ${
                inviteBanner.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25'
                  : 'bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/25'
              }`}
            >
              <div className="flex items-center gap-2">
                {inviteBanner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{inviteBanner.text}</span>
              </div>
              <button type="button" onClick={() => setInviteBanner(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Hierarchy Invite Code Panel OR Functional Member Role Switcher */}
          {canInvite && workspace?.inviteCode ? (
            <div className="p-4 sm:p-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-500/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-950 dark:text-indigo-200">
                  <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{workspace.name} — Leadership Workspace Access</span>
                </div>
                <p className="text-xs text-indigo-800/80 dark:text-indigo-300/80">
                  Share this Invite Code or Join Link with Developers, Marketers, or Other team members. Only people with invite permission (given by the Creator, or a CEO/CTO) can see it.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-indigo-200 dark:border-indigo-500/30 font-mono text-xs font-bold tracking-wider text-indigo-700 dark:text-indigo-300">
                  {workspace.inviteCode}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyToken('code', workspace.inviteCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  {copiedToken === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedToken === 'code' ? 'Code Copied' : 'Copy Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyToken('link', workspace.inviteLink)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {copiedToken === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copiedToken === 'link' ? 'Link Copied' : 'Copy Invite Link'}</span>
                </button>
                {canManageTeam && (
                <button
                  type="button"
                  disabled={rotatingCode}
                  onClick={handleRotateCode}
                  title="Generate new invite code"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 cursor-pointer"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${rotatingCode ? 'animate-spin' : ''}`} />
                </button>
                )}
              </div>
            </div>
          ) : !canInvite && PERMISSIONS.isFunctionalMember(user?.role) ? (
            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-zinc-900 dark:text-white">
                  Your Functional Workspace Role Track
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Switch your functional focus between Developer, Marketer, or Other. Inviting members needs permission from your Workspace Creator.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shrink-0">
                {(['DEVELOPER', 'MARKETER', 'OTHER'] as FunctionalRole[]).map((track) => (
                  <button
                    key={track}
                    type="button"
                    disabled={switchingRole || user?.role === track}
                    onClick={() => handleTrackSwitch(track)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      user?.role === track
                        ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {track === 'DEVELOPER' ? 'Developer' : track === 'MARKETER' ? 'Marketer' : 'Other'}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* 4-Cell Apple Hairline Metric Strip */}
          <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Total Sprint XP
                </span>
                <Award className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {totalOrgXp.toLocaleString()}
                </span>
                <span className="text-[11px] text-zinc-400">org points</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Avg. Delivery Reliability
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {avgReliability}%
                </span>
                <span className="text-[11px] text-zinc-400">on-time execution</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Quests Shipped
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {totalQuestsDone}
                </span>
                <span className="text-[11px] text-zinc-400">completed tasks</span>
              </div>
            </div>

            <div className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Longest Active Streak
                </span>
                <Flame className="w-3.5 h-3.5 text-amber-500" />
              </div>
              <div className="flex items-baseline gap-2 truncate">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {topStreakMember ? `${topStreakMember.streakDays}d` : '0d'}
                </span>
                <span className="text-[11px] text-zinc-400 truncate">
                  {topStreakMember ? topStreakMember.name.split(' ')[0] : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Main Content ── */}
      <div className="flex-1 px-6 sm:px-8 py-7">
        <div className="max-w-7xl mx-auto space-y-6">
          {team.length === 0 ? (
            <div className="p-12 rounded-2xl bg-white dark:bg-zinc-900 border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-3">
              <Users className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mx-auto" />
              <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                No team members in {user?.companyName || 'this organization'} yet
              </p>
              <p className="text-xs text-zinc-400 max-w-md mx-auto">
                {canInvite
                  ? 'Invite your team. Members you add appear here with their activity, XP and streaks.'
                  : 'Your Workspace Creator or leadership adds members to this workspace.'}
              </p>
              {canInvite && (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add First Member</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <TeamActivityCard team={team} index={activityIndex} />

              {/* Top 3 Contributors Podium (Refined Apple / Airbnb Cards) */}
              {top3.length >= 3 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Top Sprint Contributors
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      Ranked by verified XP earned
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                    {[
                      { member: top3[1], rank: 2, orderClass: 'order-2 md:order-1' },
                      { member: top3[0], rank: 1, orderClass: 'order-1 md:order-2' },
                      { member: top3[2], rank: 3, orderClass: 'order-3' },
                    ].map(({ member, rank, orderClass }) => {
                      const isFirst = rank === 1;
                      const tone = getAvatarTone(member.email || member.name);
                      return (
                        <div
                          key={member.email}
                          className={`rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 ${orderClass} ${
                            isFirst
                              ? 'bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.12)]'
                              : 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 dark:hover:border-zinc-700'
                          }`}
                        >
                          <div className="space-y-4">
                            <div className="flex items-center justify-between">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                                  isFirst
                                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                                }`}
                              >
                                {isFirst && <Crown className="w-3 h-3 text-amber-400 dark:text-amber-500" />}
                                <span>#{rank}</span>
                                <span className="font-normal opacity-75">
                                  {isFirst ? 'Lead' : 'Rank'}
                                </span>
                              </span>

                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {member.deliveryReliability}% reliable
                              </span>
                            </div>

                            <div className="flex items-center gap-3.5">
                              <div
                                className={`w-12 h-12 rounded-full ring-1 flex items-center justify-center font-semibold text-sm shrink-0 ${tone}`}
                              >
                                {member.initials}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-[15px] font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                                  {member.name}
                                </h4>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {member.title}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="mt-5 pt-3.5 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-3 gap-2">
                            <div>
                              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                                Total XP
                              </span>
                              <span className="text-sm font-semibold tabular-nums text-zinc-950 dark:text-white">
                                {member.totalXp.toLocaleString()}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                                Level
                              </span>
                              <span className="text-sm font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                                Lvl {member.level}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 block">
                                Streak
                              </span>
                              <span className="inline-flex items-center gap-1 text-sm font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                                <Flame className="w-3.5 h-3.5 text-amber-500" />
                                {member.streakDays}d
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {showConnections && workspace?.workspaceId && (
                <ConnectedWorkspacesCard workspaceId={workspace.workspaceId} canManage={canDelegate} onChange={setActiveConnections} />
              )}

              {/* Roster Controls + Directory Table */}
              <div className="space-y-3.5">
                {activeConnections > 0 && (
                  <div className="inline-flex p-1 rounded-full bg-zinc-200/65 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
                    {([
                      ['workspace', 'My workspace'],
                      ['network', `+ Connected (${activeConnections})`],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setScope(key)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                          scope === key
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                            : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="inline-flex p-1 rounded-full bg-zinc-200/65 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 self-start overflow-x-auto max-w-full">
                    {(['All', 'Leadership', 'Developers', 'Marketing', 'Other'] as const).map((group) => {
                      const active = roleFilter === group;
                      return (
                        <button
                          key={group}
                          type="button"
                          onClick={() => setRoleFilter(group)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                              : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          <span>{group}</span>
                          <span
                            className={`text-[10px] font-semibold tabular-nums px-1.5 rounded-full ${
                              active
                                ? 'bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200'
                                : 'text-zinc-400'
                            }`}
                          >
                            {roleCounts[group]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1 px-3 h-9 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300">
                      <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as 'xp' | 'reliability' | 'streak')}
                        className="bg-transparent text-xs font-medium outline-none cursor-pointer pr-1"
                        aria-label="Sort roster"
                      >
                        <option value="xp">Sort: Highest XP</option>
                        <option value="reliability">Sort: Reliability</option>
                        <option value="streak">Sort: Longest Streak</option>
                      </select>
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search member or title..."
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
                </div>

                {/* Hairline Enterprise Roster Card */}
                <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[14px] font-semibold tracking-tight text-zinc-950 dark:text-white">
                        Engineering Roster &amp; Progression
                      </h3>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Level scales with verified sprint XP · {filteredTeam.length} shown
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-400">
                      Lvl = ⌊√(XP / 50)⌋ + 1
                    </span>
                  </div>

                  {filteredTeam.length === 0 ? (
                    <div className="p-10 text-center text-xs text-zinc-400">
                      No team members match your filter or search query.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-zinc-50/80 dark:bg-zinc-950/50 text-zinc-400 uppercase text-[10px] font-semibold tracking-wider border-b border-zinc-100 dark:border-zinc-800">
                          <tr>
                            <th className="px-6 py-3">Rank</th>
                            <th className="px-6 py-3">Member</th>
                            <th className="px-6 py-3">Title &amp; Role</th>
                            <th className="px-6 py-3">Level</th>
                            <th className="px-6 py-3">Total XP</th>
                            <th className="px-6 py-3">Streak</th>
                            <th className="px-6 py-3">Quests</th>
                            <th className="px-6 py-3">Reliability</th>
                            <th className="px-6 py-3 whitespace-nowrap">Activity · {ACTIVITY_WINDOW_DAYS}d</th>
                            {canManageTeam && <th className="px-6 py-3 text-right">Access Control</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800 text-zinc-700 dark:text-zinc-300">
                          {filteredTeam.map((member) => {
                            const rank = rankLookup.get(member.email) || 1;
                            const tone = getAvatarTone(member.email || member.name);
                            const isActive = member.status === 'Active';
                            const isSelf = Boolean(user?.email && member.email.toLowerCase() === user.email.toLowerCase());
                            const isBusy = updatingEmail === member.email;

                            return (
                              <tr
                                key={member.email}
                                className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/35 transition-colors"
                              >
                                <td className="px-6 py-3.5 font-mono text-[11px] font-semibold text-zinc-400 tabular-nums">
                                  #{String(rank).padStart(2, '0')}
                                </td>
                                <td className="px-6 py-3.5">
                                  <div className="flex items-center gap-3 min-w-[180px]">
                                    <div
                                      className={`w-8 h-8 rounded-full ring-1 flex items-center justify-center font-semibold text-[11px] shrink-0 ${tone}`}
                                    >
                                      {member.initials}
                                    </div>
                                    <div className="min-w-0">
                                      <span className="font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5 truncate">
                                        <span className="truncate">{member.name}</span>
                                        {!isActive && (
                                          <span className="shrink-0 px-1.5 py-px rounded-full bg-zinc-100 dark:bg-zinc-800 text-[9px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                                            {member.status}
                                          </span>
                                        )}
                                      </span>
                                      <span className="text-[11px] text-zinc-400 block truncate">
                                        {member.email}
                                      </span>
                                      {member.external && (
                                        <span className="mt-0.5 inline-flex px-1.5 py-px rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                                          via {member.workspaceName}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-3.5">
                                  {(() => {
                                    const iamRecord = iamUsersByEmail[member.email.toLowerCase()];
                                    const activePerms = iamRecord?.effectivePermissions || DEFAULT_ROLE_PERMISSIONS[member.role] || [];
                                    const basePerms = DEFAULT_ROLE_PERMISSIONS[member.role] || [];
                                    const accessDelta = activePerms.length - basePerms.length;
                                    const roleBadgeCls =
                                      'bg-zinc-100 text-zinc-700 ring-zinc-200/80 dark:bg-zinc-800/80 dark:text-zinc-200 dark:ring-zinc-700';

                                    return (
                                      <div className="flex flex-col gap-1.5">
                                        <span className="font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                          {member.title}
                                        </span>
                                        {(canManageTeam || canManageAccess) && !member.external ? (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => openRoleAccessModal(member)}
                                            title="View or adjust role & access permissions"
                                            className="group/role inline-flex items-center gap-1.5 w-fit cursor-pointer disabled:opacity-50"
                                          >
                                            <span
                                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap ring-1 ring-inset transition-all group-hover/role:bg-zinc-200/70 dark:group-hover/role:bg-zinc-700/80 ${roleBadgeCls}`}
                                            >
                                              <span>{member.role.replace(/_/g, ' ')}</span>
                                              <span className="text-zinc-400 dark:text-zinc-400 font-mono normal-case whitespace-nowrap">
                                                · {activePerms.length}/{PERMISSION_CATALOG.length}
                                              </span>
                                              {accessDelta !== 0 && (
                                                <span
                                                  className={`px-1 rounded text-[9px] font-bold ${
                                                    accessDelta > 0
                                                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                                      : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                                  }`}
                                                >
                                                  {accessDelta > 0 ? `+${accessDelta}` : accessDelta}
                                                </span>
                                              )}
                                              <SlidersHorizontal className="w-2.5 h-2.5 text-zinc-400 group-hover/role:text-zinc-700 dark:group-hover/role:text-zinc-200 shrink-0" />
                                            </span>
                                          </button>
                                        ) : (
                                          <span
                                            className={`inline-flex items-center w-fit px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap ring-1 ring-inset ${roleBadgeCls}`}
                                          >
                                            {member.role.replace(/_/g, ' ')}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="px-6 py-3.5 whitespace-nowrap">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums whitespace-nowrap">
                                    Lvl {member.level}
                                  </span>
                                </td>
                                <td className="px-6 py-3.5 font-mono font-semibold text-zinc-950 dark:text-white tabular-nums">
                                  {member.totalXp.toLocaleString()}
                                </td>
                                <td className="px-6 py-3.5">
                                  <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                                    {member.streakDays}d
                                  </span>
                                </td>
                                <td className="px-6 py-3.5 font-medium tabular-nums">
                                  {member.tasksCompleted}
                                </td>
                                <td className="px-6 py-3.5">
                                  <div className="flex items-center gap-2.5 min-w-[96px]">
                                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums w-8">
                                      {member.deliveryReliability}%
                                    </span>
                                    <div className="flex-1 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          member.deliveryReliability >= 90
                                            ? 'bg-emerald-500'
                                            : member.deliveryReliability >= 80
                                              ? 'bg-indigo-500'
                                              : 'bg-amber-500'
                                        }`}
                                        style={{ width: `${member.deliveryReliability}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-3.5">
                                  {(() => {
                                    const act = activityIndex.byEmail.get(member.email.toLowerCase());
                                    if (!act) return null;
                                    return (
                                      <div className="flex flex-col gap-1 min-w-[112px]">
                                        <ActivitySparkline activity={act} peak={activityIndex.memberPeak} />
                                        <span className="text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                                          {act.activeDays}/{ACTIVITY_WINDOW_DAYS} days active
                                        </span>
                                        <LastActiveBadge at={act.lastActiveAt} />
                                      </div>
                                    );
                                  })()}
                                </td>
                                {canManageTeam && (
                                  <td className="px-6 py-3.5 text-right">
                                    {!member.external && <button
                                      type="button"
                                      disabled={isBusy || isSelf || Boolean(iamUsersByEmail[member.email.toLowerCase()]?.isCreator)}
                                      onClick={() => void handleRemoveMember(member)}
                                      title={
                                        iamUsersByEmail[member.email.toLowerCase()]?.isCreator
                                          ? 'Workspace Creator cannot be removed'
                                          : isSelf
                                          ? 'Cannot remove currently active account'
                                          : `Remove ${member.name}`
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-rose-50 text-zinc-600 hover:text-rose-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Remove</span>
                                    </button>}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Role & Access Control Modal (with Explicit Role-Change Confirmation) ── */}
      {managingMember && (() => {
        const iamRecord = iamUsersByEmail[managingMember.email.toLowerCase()];
        const currentRole = (iamRecord?.role || managingMember.role) as UserRole;
        const currentPerms = new Set<PermissionKey>(
          iamRecord?.effectivePermissions || DEFAULT_ROLE_PERMISSIONS[currentRole] || []
        );
        const roleDefaults = new Set<PermissionKey>(DEFAULT_ROLE_PERMISSIONS[draftRole] || []);
        const isRoleChanged = draftRole !== currentRole;
        const allowedRoles = ROLE_TIER_ORDER.filter((r) => roleOptions.some((o) => o.role === r));
        const currentTierIdx = allowedRoles.indexOf(draftRole);
        const canStepDown = currentTierIdx > 0;
        const canStepUp = currentTierIdx >= 0 && currentTierIdx < allowedRoles.length - 1;
        const prevStepRole = canStepDown ? allowedRoles[currentTierIdx - 1] : null;
        const nextStepRole = canStepUp ? allowedRoles[currentTierIdx + 1] : null;
        const currentOrigTier = allowedRoles.indexOf(currentRole);
        const isPromotion = currentTierIdx > currentOrigTier;
        const draftRoleSpec = roleOptions.find((o) => o.role === draftRole);

        const gainedPerms = PERMISSION_CATALOG.filter((p) => !currentPerms.has(p.key) && draftPerms.has(p.key));
        const removedPerms = PERMISSION_CATALOG.filter((p) => currentPerms.has(p.key) && !draftPerms.has(p.key));
        const hasPermissionChanges = gainedPerms.length > 0 || removedPerms.length > 0;
        const overrideDelta = computeRolePermissionDiff(draftRole, draftPerms);
        const isDefaultPreset = overrideDelta.permissionGrants.length === 0 && overrideDelta.permissionRevokes.length === 0;
        const isMinimalPreset = draftPerms.size === 0;
        const isFullPreset = draftPerms.size === PERMISSION_CATALOG.length;
        const accessStatusLabel =
          draftPerms.size > roleDefaults.size
            ? `Elevated (+${draftPerms.size - roleDefaults.size} above ${draftRole.replace(/_/g, ' ')})`
            : draftPerms.size < roleDefaults.size
            ? `Restricted (-${roleDefaults.size - draftPerms.size} below ${draftRole.replace(/_/g, ' ')})`
            : isDefaultPreset
            ? `Standard ${draftRole.replace(/_/g, ' ')} Access`
            : 'Custom Access Profile';

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
            onClick={closeRoleAccessModal}
          >
            <div
              className="w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-start justify-between gap-3 shrink-0 bg-zinc-50/40 dark:bg-zinc-950/30">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-full ring-1 flex items-center justify-center font-semibold text-xs shrink-0 ${getAvatarTone(
                      managingMember.email || managingMember.name
                    )}`}
                  >
                    {managingMember.initials}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-zinc-950 dark:text-white truncate">
                      {managingMember.name} · Role &amp; Access Control
                    </h3>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {managingMember.email} · {managingMember.title}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeRoleAccessModal}
                  aria-label="Close modal"
                  className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {accessError && (
                <div className="mx-6 mt-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 shrink-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{accessError}</span>
                </div>
              )}

              {!confirmingRoleChange ? (
                <>
                  <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1">
                    {/* Role Selection & Tier Stepper */}
                    <div className="rounded-2xl bg-zinc-50/80 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 p-4 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                              Assigned Workspace Role
                            </span>
                            {currentTierIdx >= 0 && (
                              <span className="text-[10px] font-medium text-zinc-400 tabular-nums">
                                Tier {currentTierIdx + 1} / {allowedRoles.length}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ring-1 ring-inset ${
                                ROLE_BADGE_TONE[draftRole] || 'bg-zinc-100 text-zinc-700 ring-zinc-200'
                              }`}
                            >
                              {draftRole.replace(/_/g, ' ')}
                            </span>
                            {isRoleChanged && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                                Pending change from {currentRole.replace(/_/g, ' ')}
                              </span>
                            )}
                          </div>
                          {draftRoleSpec?.summary && (
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed pt-0.5">
                              {draftRoleSpec.summary}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!canStepDown}
                            onClick={() => stepModalRoleTier(-1)}
                            title={prevStepRole ? `Decrease to ${prevStepRole.replace(/_/g, ' ')}` : 'Lowest tier'}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="w-3 h-3 text-rose-500" />
                            <span>Decrease</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canStepUp}
                            onClick={() => stepModalRoleTier(1)}
                            title={nextStepRole ? `Increase to ${nextStepRole.replace(/_/g, ' ')}` : 'Highest tier'}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="w-3 h-3 text-emerald-500" />
                            <span>Increase</span>
                          </button>
                        </div>
                      </div>

                      {/* Visual Clearance Tier Meter */}
                      {currentTierIdx >= 0 && (
                        <div className="flex items-center gap-1" aria-hidden="true">
                          {allowedRoles.map((r, i) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => selectModalRole(r)}
                              title={r.replace(/_/g, ' ')}
                              className={`h-1.5 flex-1 rounded-full transition-all cursor-pointer ${
                                i <= currentTierIdx
                                  ? 'bg-indigo-600 dark:bg-indigo-400'
                                  : 'bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                              }`}
                            />
                          ))}
                        </div>
                      )}

                      {/* Grouped Role Selector */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {ROLE_UI_GROUPS.map((grp) => {
                          const grpRoles = grp.roles.filter((r) => roleOptions.some((o) => o.role === r));
                          if (grpRoles.length === 0) return null;
                          return (
                            <div key={grp.label} className="space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                                {grp.label}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {grpRoles.map((roleKey) => {
                                  const selected = roleKey === draftRole;
                                  return (
                                    <button
                                      key={roleKey}
                                      type="button"
                                      onClick={() => selectModalRole(roleKey)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all cursor-pointer ${
                                        selected
                                          ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 border-zinc-950 dark:border-white font-semibold shadow-2xs'
                                          : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500'
                                      }`}
                                    >
                                      {roleKey.replace(/_/g, ' ')}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Access Level Controls */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-zinc-950 dark:text-white">
                              Access Level &amp; Capabilities
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold tabular-nums">
                              {draftPerms.size}/{PERMISSION_CATALOG.length} active
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5">{accessStatusLabel}</p>
                        </div>

                        {canManageAccess && canDelegate && draftRole !== 'SUPER_ADMIN' && (
                          <div className="inline-flex p-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80">
                            <button
                              type="button"
                              onClick={() => setDraftPerms(new Set())}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                                isMinimalPreset
                                  ? 'bg-white dark:bg-zinc-900 text-rose-600 dark:text-rose-400 font-semibold shadow-2xs'
                                  : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                              }`}
                            >
                              Minimal
                            </button>
                            <button
                              type="button"
                              onClick={() => setDraftPerms(new Set(DEFAULT_ROLE_PERMISSIONS[draftRole] || []))}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                                isDefaultPreset
                                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white font-semibold shadow-2xs'
                                  : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                              }`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Default</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDraftPerms(new Set(PERMISSION_CATALOG.map((p) => p.key)))}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                                isFullPreset
                                  ? 'bg-indigo-600 text-white font-semibold shadow-2xs'
                                  : 'text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200'
                              }`}
                            >
                              Full Access
                            </button>
                          </div>
                        )}
                      </div>

                      {canGrantInvite && !EXECUTIVE_HIERARCHY_ROLES.has(draftRole) ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftPerms.has('manage_users')}
                          onClick={() => toggleDraftPerm('manage_users')}
                          className="w-full flex items-center justify-between gap-4 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-900 text-left cursor-pointer transition-colors"
                        >
                          <span className="space-y-0.5">
                            <span className="block text-xs font-semibold text-zinc-950 dark:text-white">Can invite members</span>
                            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                              Lets {managingMember.name.split(' ')[0]} invite Developers, Marketers &amp; Other members. Every other permission stays with the Workspace Creator.
                            </span>
                          </span>
                          <span
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                              draftPerms.has('manage_users') ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                draftPerms.has('manage_users') ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                        </button>
                      ) : !canManageAccess || !canDelegate ? (
                        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300">
                          Only the Workspace Creator can grant or revoke permissions. You can still switch a non-leadership member&apos;s role above.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {ACCESS_CATEGORIES.map((cat) => {
                            const catPerms = PERMISSION_CATALOG.filter((p) => p.category === cat);
                            const catActiveCount = catPerms.filter((p) => draftPerms.has(p.key)).length;
                            return (
                              <div key={cat} className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                    {cat}
                                  </span>
                                  <span className="text-[10px] font-medium text-zinc-400 tabular-nums">
                                    {catActiveCount}/{catPerms.length}
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {catPerms.map((spec) => {
                                    const enabled = draftPerms.has(spec.key);
                                    const isDefault = roleDefaults.has(spec.key);
                                    const isCustomGrant = enabled && !isDefault;
                                    const isRevoked = !enabled && isDefault;
                                    return (
                                      <button
                                        key={spec.key}
                                        type="button"
                                        disabled={draftRole === 'SUPER_ADMIN'}
                                        onClick={() => toggleDraftPerm(spec.key)}
                                        className={`w-full flex items-start justify-between gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${
                                          enabled
                                            ? 'bg-white dark:bg-zinc-900 border-indigo-200/80 dark:border-indigo-500/30 shadow-2xs'
                                            : 'bg-zinc-50/70 dark:bg-zinc-950/60 border-zinc-200/70 dark:border-zinc-800 opacity-75 hover:opacity-100'
                                        }`}
                                      >
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-xs font-semibold text-zinc-950 dark:text-white leading-snug">
                                              {spec.label}
                                            </span>
                                            {isCustomGrant && (
                                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-semibold uppercase">
                                                + Elevated
                                              </span>
                                            )}
                                            {isRevoked && (
                                              <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[9px] font-semibold uppercase">
                                                - Restricted
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">{spec.description}</p>
                                        </div>
                                        <span
                                          className={`mt-0.5 w-8 h-4.5 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                                            enabled
                                              ? 'bg-indigo-600 justify-end'
                                              : 'bg-zinc-200 dark:bg-zinc-700 justify-start'
                                          }`}
                                        >
                                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow-2xs" />
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Step 1 Footer */}
                  <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-zinc-50/50 dark:bg-zinc-950/40">
                    <span className="text-[11px] text-zinc-400">
                      {isRoleChanged
                        ? 'Full role change requires confirmation on next step.'
                        : hasPermissionChanges
                        ? `${gainedPerms.length > 0 ? `+${gainedPerms.length} granted` : ''}${gainedPerms.length > 0 && removedPerms.length > 0 ? ', ' : ''}${removedPerms.length > 0 ? `-${removedPerms.length} revoked` : ''}`
                        : 'No unsaved changes yet.'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={closeRoleAccessModal}
                        className="px-4 py-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      {isRoleChanged ? (
                        <button
                          type="button"
                          onClick={() => setConfirmingRoleChange(true)}
                          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                        >
                          <span>Review Role Change</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={savingAccess || !canManageAccess || !hasPermissionChanges}
                          onClick={() => void applyRoleAndAccessChanges()}
                          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {savingAccess && <QuestoLoader size="xs" tone="white" />}
                          <span>Save Access Changes</span>
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Step 2: Explicit Full Role-Change Confirmation */}
                  <div className="px-6 py-6 space-y-5 overflow-y-auto flex-1">
                    <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                          Confirm Full Role Change for {managingMember.name}
                        </h4>
                        <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-1">
                          You are about to {isPromotion ? 'elevate' : 'reassign'} this user&apos;s workspace role. This immediately updates their RBAC clearance across routes and sidebar navigation.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-3 p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-center">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-1">
                          Current Role
                        </span>
                        <span
                          className={`inline-flex px-3 py-1 rounded-full text-xs font-bold uppercase ring-1 ring-inset ${
                            ROLE_BADGE_TONE[currentRole] || 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          {currentRole.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="flex justify-center">
                        <div className="w-8 h-8 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center">
                          <ArrowRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-zinc-400 block mb-1">
                          New Role
                        </span>
                        <span
                          className={`inline-flex px-3 py-1 rounded-full text-xs font-bold uppercase ring-1 ring-inset ${
                            ROLE_BADGE_TONE[draftRole] || 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          {draftRole.replace(/_/g, ' ')}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-2xl border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-500/5 space-y-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                          Capabilities Gained ({gainedPerms.length})
                        </span>
                        {gainedPerms.length === 0 ? (
                          <p className="text-[11px] text-zinc-400 italic">No additional permissions added</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {gainedPerms.map((p) => (
                              <span
                                key={p.key}
                                className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-[10.5px] font-medium"
                              >
                                + {p.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-2xl border border-rose-200/80 dark:border-rose-500/25 bg-rose-50/40 dark:bg-rose-500/5 space-y-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                          Capabilities Removed ({removedPerms.length})
                        </span>
                        {removedPerms.length === 0 ? (
                          <p className="text-[11px] text-zinc-400 italic">No existing permissions removed</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {removedPerms.map((p) => (
                              <span
                                key={p.key}
                                className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 text-[10.5px] font-medium"
                              >
                                - {p.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Step 2 Confirmation Footer */}
                  <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0 bg-zinc-50/50 dark:bg-zinc-950/40">
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => setConfirmingRoleChange(false)}
                      className="px-4 py-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer disabled:opacity-50"
                    >
                      &larr; Go Back
                    </button>
                    <button
                      type="button"
                      disabled={savingAccess}
                      onClick={() => void applyRoleAndAccessChanges()}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {savingAccess && <QuestoLoader size="xs" tone="white" />}
                      <span>Confirm &amp; Change Role</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Add / Invite Member Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-[#18181B] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] shadow-[0_8px_24px_rgba(0,0,0,0.08)] p-5 sm:p-6 space-y-5 max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/30 flex items-center justify-center">
                  <Mail className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white">Add Member to Organization</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Enroll in <strong className="text-zinc-800 dark:text-zinc-200">{user?.companyName || 'this tenant'}</strong>: functional roles get an invite code &amp; join link, leadership roles get emailed credentials
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowInviteModal(false);
                  setInviteName('');
                  setInviteEmail('');
                  setInviteNote('');
                }}
                className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendInvite} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Aarav Patel"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Recipient Email</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="intern@company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {(canDelegate
                      ? TENANT_ROLE_OPTIONS
                      : TENANT_ROLE_OPTIONS.filter((opt) => opt.scope !== 'TENANT_ADMIN')
                    ).map((opt) => (
                      <option key={opt.role} value={opt.role}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Department</label>
                  <input
                    type="text"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Engineering"
                    className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sendEmailInvite}
                  onChange={(e) => setSendEmailInvite(e.target.checked)}
                  className="rounded border-zinc-300 dark:border-zinc-700 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Also dispatch welcome invite email via QuestO Mail</span>
              </label>

              {sendEmailInvite && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Personal Note (Optional)</label>
                  <textarea
                    rows={2}
                    value={inviteNote}
                    onChange={(e) => setInviteNote(e.target.value)}
                    placeholder="Welcome to the team! Check your first sprint quests on login."
                    className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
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
                  {inviting && <QuestoLoader size="xs" tone="white" />}
                  <span>{inviting ? 'Adding...' : sendEmailInvite ? 'Add & Send Invite' : 'Add Member'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Detailed Tenant RBAC Roles & Permissions Info Modal ── */}
      {showRbacModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowRbacModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Tenant Role-Based Access Control (RBAC)
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Detailed breakdown of workspace roles, default capabilities, and permission delegation rules.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRbacModal(false)}
                aria-label="Close RBAC guide"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Authority & Delegation Rules */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                    <Crown className="w-3.5 h-3.5" />
                    <span>Workspace Creator</span>
                  </div>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80 leading-relaxed">
                    Immutable owner with all {PERMISSION_CATALOG.length} permissions. Only the Creator can change executive Hierarchy roles or grant/revoke non-invite permissions.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200/70 dark:border-indigo-500/20 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Executive &amp; Invite Delegation</span>
                  </div>
                  <p className="text-[11px] text-indigo-800/80 dark:text-indigo-200/80 leading-relaxed">
                    Executive roles (CEO, CTO, CMO, CBO, HR) hold admin scopes. A CEO/CTO holding <span className="font-mono font-semibold">manage_users</span> can toggle invite access for functional members.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-200">
                    <Lock className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Least-Privilege Overrides</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Functional tracks (Developer, Marketer, Other, Engineer, Intern, Trial) start with 0 admin permissions and receive only explicit per-user grants.
                  </p>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-xs font-semibold text-zinc-900 dark:text-white uppercase tracking-wider">
                  Workspace Roles ({TENANT_ROLE_OPTIONS.filter((r) => rbacScopeFilter === 'ALL' || r.scope === rbacScopeFilter).length})
                </h4>
                <div className="inline-flex p-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700 text-[11px] font-medium">
                  {([
                    { id: 'ALL', label: 'All Roles' },
                    { id: 'TENANT_ADMIN', label: 'Admin / Hierarchy' },
                    { id: 'TENANT_MEMBER', label: 'Members & Onboarding' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRbacScopeFilter(opt.id)}
                      className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
                        rbacScopeFilter === opt.id
                          ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs font-semibold'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Detailed Role Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {TENANT_ROLE_OPTIONS.filter(
                  (spec) => rbacScopeFilter === 'ALL' || spec.scope === rbacScopeFilter
                ).map((spec) => {
                  const defaultPerms = DEFAULT_ROLE_PERMISSIONS[spec.role] || [];
                  const permMetaList = defaultPerms
                    .map((key) => PERMISSION_CATALOG.find((p) => p.key === key))
                    .filter((p): p is NonNullable<typeof p> => Boolean(p));
                  const canInviteByDefault = defaultPerms.includes('manage_users');
                  return (
                    <div
                      key={spec.role}
                      className="p-4 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ring-1 ${
                                ROLE_BADGE_TONE[spec.role] || ROLE_BADGE_TONE.OTHER
                              }`}
                            >
                              {spec.role}
                            </span>
                            <span className="text-xs font-semibold text-zinc-950 dark:text-white">
                              {spec.label}
                            </span>
                          </div>
                          <span
                            className={`text-[9px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
                              spec.scope === 'TENANT_ADMIN'
                                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20'
                                : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {spec.scope === 'TENANT_ADMIN' ? 'ADMIN' : 'MEMBER'}
                          </span>
                        </div>

                        <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                          {spec.summary}
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-zinc-200/60 dark:border-zinc-800/80">
                        <div className="flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
                          <span className="font-semibold uppercase tracking-wider">
                            Default Permissions ({permMetaList.length}/{PERMISSION_CATALOG.length})
                          </span>
                          <span>
                            {canInviteByDefault
                              ? 'Can invite by default'
                              : spec.scope === 'TENANT_ADMIN'
                              ? 'Invite when Creator grants manage_users'
                              : 'Invite only when granted'}
                          </span>
                        </div>
                        {permMetaList.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {permMetaList.map((perm) => (
                              <span
                                key={perm.key}
                                title={perm.description}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-[10px] font-medium text-zinc-700 dark:text-zinc-300"
                              >
                                <Check className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                                <span>{perm.label}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[10px] italic text-zinc-400">
                            Standard workspace execution (quests, daily EOD standups, leave requests, meetings). Admin capabilities require explicit grants.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Full Permission Catalog Reference */}
              <div className="space-y-3 pt-2 border-t border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-zinc-900 dark:text-white uppercase tracking-wider">
                    Fine-Grained Permission Catalog ({PERMISSION_CATALOG.length})
                  </h4>
                  <span className="text-[11px] text-zinc-400">
                    Can be granted or revoked per member
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {ACCESS_CATEGORIES.map((category) => (
                    <div
                      key={category}
                      className="p-3.5 rounded-xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5"
                    >
                      <div className="text-[11px] font-bold text-zinc-900 dark:text-white">
                        {category}
                      </div>
                      <div className="space-y-2">
                        {PERMISSION_CATALOG.filter((p) => p.category === category).map((perm) => (
                          <div key={perm.key} className="space-y-0.5">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                                {perm.label}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                              {perm.key}
                            </div>
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug">
                              {perm.description}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {canManageTeam ? 'Manage individual member roles and permission overrides in Users & Permissions.' : 'Contact your Workspace Creator for role or permission updates.'}
              </span>
              <div className="flex items-center gap-2">
                {canManageTeam && (
                  <Link
                    to="/app/users"
                    onClick={() => setShowRbacModal(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition-colors"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Open Users &amp; Permissions</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setShowRbacModal(false)}
                  className="px-4 py-1.5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

