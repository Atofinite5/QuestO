import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { FunctionalRole, PermissionKey, User, UserRole, WorkspaceSummary } from '../types';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG } from '../lib/permissions';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { ApiService, TenantOrgItem } from '../services/api';

export interface ImpersonatedUserPersona {
  email: string;
  name: string;
  role: UserRole;
  position?: string;
  permissions: PermissionKey[];
  isCreator?: boolean;
  isSimulatedRole?: boolean;
}

export const GOVERNING_ORG_ID = 'questo-global-platform';
const ACTIVE_TENANT_STORAGE_KEY = 'questo_active_tenant_org';

export interface DevAccount {
  id: string;
  email: string;
  password: string;
  name: string;
  role: UserRole;
  roleTitle: string;
  category: 'Platform Admin' | 'Tenant Leadership' | 'Engineering' | 'External Tenant';
  companyId: string;
  companyName: string;
  description: string;
  avatarColor: string;
}

export const DEV_ACCOUNTS: DevAccount[] = [
  {
    id: 'dev-superadmin',
    email: 'admin@questo.app',
    password: 'demo',
    name: 'Vikram Singhania',
    role: 'SUPER_ADMIN',
    roleTitle: 'Governing Organization Root Admin',
    category: 'Platform Admin',
    companyId: GOVERNING_ORG_ID,
    companyName: 'Questo Global HQ',
    description: 'Governing Organization control plane: provision tenant orgs, enforce plans/limits & assume tenant workspaces',
    avatarColor: 'from-rose-500 to-amber-600',
  },
];

interface AuthContextType {
  user: User | null;
  workspace: WorkspaceSummary | null;
  baseUser: User | null;
  activeTenantOrg: TenantOrgItem | null;
  isGoverningMode: boolean;
  assumedRole: UserRole | null;
  setAssumedRole: (role: UserRole | null) => void;
  impersonatedUser: ImpersonatedUserPersona | null;
  impersonateVisitAll: boolean;
  setImpersonateVisitAll: (enabled: boolean) => void;
  impersonateMember: (persona: Omit<ImpersonatedUserPersona, 'isSimulatedRole'>, orgOverride?: TenantOrgItem) => void;
  impersonateRole: (role: UserRole) => void;
  clearImpersonation: () => void;
  enterTenantOrg: (org: TenantOrgItem) => void;
  exitToGoverningOrg: () => void;
  completePasswordRotation: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; message?: string }>;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; message: string }>;
  createWorkspace: (params: {
    name: string;
    email: string;
    password: string;
    workspaceName: string;
    role: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
  }) => Promise<{ success: boolean; message: string }>;
  joinWorkspace: (params: {
    inviteCode?: string;
    name?: string;
    email: string;
    password: string;
    role?: FunctionalRole;
  }) => Promise<{ success: boolean; message: string }>;
  switchFunctionalRole: (role: FunctionalRole) => Promise<{ success: boolean; message: string }>;
  completeSlackJoin: (code: string) => Promise<{ success: boolean; message: string }>;
  completeGoogleCode: (code: string) => Promise<{ success: boolean; message: string }>;
  createWorkspaceWithGoogle: (params: {
    onboardingToken: string;
    workspaceName: string;
    role: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
  }) => Promise<{ success: boolean; message: string }>;
  joinWorkspaceWithGoogle: (params: {
    onboardingToken: string;
    inviteCode: string;
    role?: FunctionalRole;
  }) => Promise<{ success: boolean; message: string }>;
  refreshWorkspace: () => Promise<void>;
  loginAsDevUser: (account: DevAccount) => Promise<{ success: boolean; message: string }>;
  logout: () => Promise<void>;
  demoAccounts: DevAccount[];
  devAccounts: DevAccount[];
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ROLE_STYLE: Record<UserRole, string> = {
  SUPER_ADMIN: 'from-rose-500 to-amber-600',
  CEO: 'from-amber-500 to-orange-600',
  CTO: 'from-indigo-500 to-violet-600',
  CMO: 'from-fuchsia-500 to-pink-600',
  CBO: 'from-emerald-500 to-teal-600',
  HR: 'from-sky-500 to-blue-600',
  DEVELOPER: 'from-indigo-500 to-cyan-600',
  MARKETER: 'from-pink-500 to-rose-600',
  OTHER: 'from-zinc-500 to-slate-600',
  TEAM_LEAD: 'from-cyan-500 to-blue-600',
  ENGINEER: 'from-purple-500 to-pink-600',
  INTERN: 'from-blue-500 to-indigo-600',
  TRIAL_CANDIDATE: 'from-amber-500 to-orange-600',
};

function makeUserFromDevAccount(account: DevAccount): User {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    role: account.role,
    companyId: account.companyId,
    companyName: account.companyName,
    avatarColor: account.avatarColor || ROLE_STYLE[account.role],
    initials: account.name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase(),
  };
}

// ---------------------------------------------------------------------------
// Supabase user loader (only called when Supabase IS configured)
// ---------------------------------------------------------------------------
async function loadCompanyUser(session: Session): Promise<User> {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, display_name, avatar_url')
    .eq('id', session.user.id)
    .single();

  if (!profileError && profile) {
    const { data: memberships, error: membershipError } = await supabase
      .from('company_memberships')
      .select('company_id, role, companies!inner(name)')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: true })
      .limit(1);
    const membership = memberships?.[0];
    if (!membershipError && membership) {
      const role = membership.role as UserRole;
      const name = profile.display_name || profile.email;
      return {
        id: profile.id,
        email: profile.email,
        name,
        role,
        companyId: membership.company_id,
        companyName: (membership.companies as unknown as { name: string }).name,
        avatarColor: ROLE_STYLE[role] || ROLE_STYLE.ENGINEER,
        initials: name.split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
      };
    }
  }

  // Fallback to current tenant schema: team_members + organizations + user_metadata
  const cleanEmail = (session.user.email || '').trim().toLowerCase();
  const meta = (session.user.user_metadata || {}) as Record<string, any>;
  const { data: teamRow } = cleanEmail
    ? await supabase
        .from('team_members')
        .select('email, name, role, org_id')
        .ilike('email', cleanEmail)
        .limit(1)
        .maybeSingle()
    : { data: null };

  const rawRole = String(teamRow?.role || meta.role || '').trim().toUpperCase();
  const orgId = String(teamRow?.org_id || meta.orgId || '').trim();
  if (!rawRole) {
    throw new Error('Your account is not provisioned for a workspace yet. Ask your company administrator for access.');
  }

  let companyName = 'QuestO Workspace';
  if (orgId) {
    const { data: orgRow } = await supabase
      .from('organizations')
      .select('name')
      .eq('id', orgId)
      .maybeSingle();
    if (orgRow?.name) companyName = orgRow.name;
  }

  const role = rawRole as UserRole;
  const name = String(teamRow?.name || meta.name || cleanEmail.split('@')[0] || 'QuestO User');
  return {
    id: session.user.id,
    email: cleanEmail,
    name,
    role,
    companyId: orgId || GOVERNING_ORG_ID,
    companyName,
    avatarColor: ROLE_STYLE[role] || ROLE_STYLE.ENGINEER,
    initials: name.split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
  };
}

const DEMO_USER_STORAGE_KEY = 'questo_demo_user';
const AUTH_TOKEN_STORAGE_KEY = 'questo_auth_token';
const ASSUMED_ROLE_STORAGE_KEY = 'questo_assumed_role';
const IMPERSONATED_USER_STORAGE_KEY = 'questo_impersonated_user';
const IMPERSONATE_VISIT_ALL_KEY = 'questo_impersonate_visit_all';
const WORKSPACE_STORAGE_KEY = 'questo_workspace';
const AUTH_EPOCH_STORAGE_KEY = 'questo_auth_epoch';
const CURRENT_AUTH_EPOCH = '2';
let epochWasStaleOnBoot =
  typeof window !== 'undefined' && localStorage.getItem(AUTH_EPOCH_STORAGE_KEY) !== CURRENT_AUTH_EPOCH;

function clearQuestOClientStorage(includeDataCaches = true): void {
  if (typeof window === 'undefined') return;
  try {
    const fixedKeys = [
      ACTIVE_TENANT_STORAGE_KEY,
      ASSUMED_ROLE_STORAGE_KEY,
      IMPERSONATED_USER_STORAGE_KEY,
      IMPERSONATE_VISIT_ALL_KEY,
      AUTH_TOKEN_STORAGE_KEY,
      DEMO_USER_STORAGE_KEY,
      WORKSPACE_STORAGE_KEY,
    ];
    if (includeDataCaches) fixedKeys.push('questo_notifications_v3');
    fixedKeys.forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
    });

    if (includeDataCaches) {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('questo_eods') ||
            k.startsWith('questo_applicants') ||
            k.startsWith('questo_tasks') ||
            k.startsWith('questo_leaves') ||
            k.startsWith('questo_meetings') ||
            k.startsWith('questo_team') ||
            k.startsWith('questo_orgs'))
        ) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => {
        try { localStorage.removeItem(k); } catch {}
      });

      const sessKeys: string[] = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('questo_session_logged_')) sessKeys.push(k);
      }
      sessKeys.forEach((k) => {
        try { sessionStorage.removeItem(k); } catch {}
      });
    }
  } catch {}
}

function readValidStoredDemoUser(): User | null {
  if (typeof window === 'undefined') return null;
  if (epochWasStaleOnBoot || localStorage.getItem(AUTH_EPOCH_STORAGE_KEY) !== CURRENT_AUTH_EPOCH) {
    epochWasStaleOnBoot = true;
    clearQuestOClientStorage(true);
    try { localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH); } catch {}
    return null;
  }
  const saved = localStorage.getItem(DEMO_USER_STORAGE_KEY);
  if (!saved) return null;
  try {
    const parsed = JSON.parse(saved) as User;
    if (parsed?.id?.startsWith('dev-') && !DEV_ACCOUNTS.some((a) => a.id === parsed.id)) {
      clearQuestOClientStorage(false);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(DEMO_USER_STORAGE_KEY);
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const parsed = readValidStoredDemoUser();
    const savedToken = typeof window !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) : null;
    if (savedToken) ApiService.setAuthContext({ token: savedToken });
    if (parsed) {
      ApiService.setAuthContext({ role: parsed.role, email: parsed.email });
      if (parsed.role !== 'SUPER_ADMIN') {
        ApiService.setActiveOrgId(parsed.companyId);
      }
    }
    return parsed;
  });
  const [activeTenantOrg, setActiveTenantOrg] = useState<TenantOrgItem | null>(() => {
    if (typeof window !== 'undefined') {
      const savedOrg = localStorage.getItem(ACTIVE_TENANT_STORAGE_KEY);
      if (savedOrg) {
        try {
          const parsedOrg = JSON.parse(savedOrg) as TenantOrgItem;
          if (parsedOrg?.id && parsedOrg.id !== GOVERNING_ORG_ID) {
            ApiService.setActiveOrgId(parsedOrg.id);
            return parsedOrg;
          }
        } catch {
          localStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
        }
      }
    }
    return null;
  });
  const [assumedRole, setAssumedRoleState] = useState<UserRole | null>(() => {
    if (typeof window !== 'undefined') {
      const savedRole = localStorage.getItem(ASSUMED_ROLE_STORAGE_KEY) as UserRole | null;
      return savedRole || null;
    }
    return null;
  });
  const [impersonatedUser, setImpersonatedUserState] = useState<ImpersonatedUserPersona | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(IMPERSONATED_USER_STORAGE_KEY);
        if (raw) return JSON.parse(raw) as ImpersonatedUserPersona;
      } catch {
        localStorage.removeItem(IMPERSONATED_USER_STORAGE_KEY);
      }
    }
    return null;
  });
  const [impersonateVisitAll, setImpersonateVisitAllState] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(IMPERSONATE_VISIT_ALL_KEY);
      if (raw === 'true') return true;
    }
    return false;
  });
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(() => {
    if (typeof window === 'undefined') return null;
    const saved = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!saved) return null;
    try {
      return JSON.parse(saved) as WorkspaceSummary;
    } catch {
      localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const syncSession = async (session: Session | null) => {
      if (!active) return;

      // First check if a valid session exists in localStorage
      const parsed = readValidStoredDemoUser();
      if (parsed) {
        const isRootDevAccount = DEV_ACCOUNTS.some((a) => a.email.toLowerCase() === parsed.email.toLowerCase());
        const savedToken = typeof window !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || '' : '';
        let tokenInvalid = isRootDevAccount ? false : !savedToken;
        if (savedToken) {
          try {
            const checkRes = await fetch(`${ApiService.API_BASE_URL}/api/auth/session`, {
              headers: { Authorization: `Bearer ${savedToken}` },
              signal: AbortSignal.timeout(5000),
            });
            if (checkRes.status === 401) tokenInvalid = true;
          } catch {
            /* Keep session if backend is temporarily unreachable */
          }
        }
        if (tokenInvalid) {
            clearQuestOClientStorage(true);
            ApiService.setActiveOrgId('');
            ApiService.setAuthContext({ token: '', role: '', email: '' });
            if (isSupabaseConfigured) {
              void supabase.auth.signOut().catch(() => {});
            }
            if (active) {
              setActiveTenantOrg(null);
              setAssumedRoleState(null);
              setImpersonatedUserState(null);
              setUser(null);
              setWorkspace(null);
              setIsLoading(false);
            }
            return;
        }
        if (active) {
          setUser(parsed);
          setIsLoading(false);
        }
        return;
      }

      if (!session) {
        if (epochWasStaleOnBoot) {
          epochWasStaleOnBoot = false;
          try { localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH); } catch {}
        }
        if (active) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }
      // Do not auto-resume an old Supabase session from prior epoch without fresh login.
      if (epochWasStaleOnBoot || (typeof window !== 'undefined' && localStorage.getItem(AUTH_EPOCH_STORAGE_KEY) !== CURRENT_AUTH_EPOCH)) {
        epochWasStaleOnBoot = false;
        try { localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH); } catch {}
        await supabase.auth.signOut().catch(() => {});
        if (active) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const companyUser = await loadCompanyUser(session);
        if (active) {
          if (companyUser.role !== 'SUPER_ADMIN') {
            ApiService.setActiveOrgId(companyUser.companyId);
            setActiveTenantOrg(null);
          }
          setUser(companyUser);
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    if (!isSupabaseConfigured) {
      void syncSession(null);
      return () => { active = false; };
    }

    supabase.auth.getSession().then(({ data }) => syncSession(data.session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      // If valid dev user is saved, keep dev user active unless explicit sign out
      if (readValidStoredDemoUser()) {
        setIsLoading(false);
        return;
      }
      setTimeout(() => { void syncSession(session); }, 0);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const recordAuthAudit = (u: User, action: string, method: string, previousEmail?: string) => {
    void ApiService.recordSecurityEvent({
      category: 'AUTH',
      action,
      severity: 'INFO',
      actorEmail: u.email,
      actorName: u.name,
      actorRole: u.role,
      companyId: u.companyId,
      method,
      metadata: previousEmail ? { switchedFrom: previousEmail } : { companyName: u.companyName },
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onExpired = () => {
      clearQuestOClientStorage(true);
      ApiService.setActiveOrgId('');
      ApiService.setAuthContext({ token: '', role: '', email: '' });
      setActiveTenantOrg(null);
      setAssumedRoleState(null);
      setImpersonatedUserState(null);
      setUser(null);
      setWorkspace(null);
      if (isSupabaseConfigured) {
        void supabase.auth.signOut().catch(() => {});
      }
      if (!window.location.pathname.startsWith('/login')) {
        window.location.replace('/login?session_expired=1');
      }
    };
    window.addEventListener('questo:session-expired', onExpired);
    return () => window.removeEventListener('questo:session-expired', onExpired);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (typeof window === 'undefined') return;
    const sessionKey = `questo_session_logged_${user.email}_${user.role}`;
    if (!sessionStorage.getItem(sessionKey)) {
      sessionStorage.setItem(sessionKey, '1');
      recordAuthAudit(user, 'SESSION_ACTIVE', 'session-restore');
    }
    // Ensure Super Admin session always holds a signed backend JWT for cross-org inspection
    let cancelled = false;
    if (user.role === 'SUPER_ADMIN' && !localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)) {
      const match = DEV_ACCOUNTS.find((a) => a.email.toLowerCase() === user.email.toLowerCase());
      if (match) {
        void ApiService.loginWithWorkspaceCredentials(match.email, match.password).then((res) => {
          if (cancelled || !res.ok || !res.token) return;
          localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, res.token);
          ApiService.setAuthContext({ token: res.token });
        });
      }
    }
    return () => {
      cancelled = true;
    };
  }, [user?.email, user?.role]);

  /**
   * Single place that establishes an authenticated session for credential, workspace
   * (create / join / role-switch) and IAM logins so storage and API context never diverge.
   * `token === undefined` keeps the stored bearer token (used for role switches).
   */
  const applySession = useCallback((nextUser: User, nextWs: WorkspaceSummary | null, token?: string) => {
    epochWasStaleOnBoot = false;
    setActiveTenantOrg(null);
    setAssumedRoleState(null);
    setImpersonatedUserState(null);
    if (token !== undefined) {
      clearQuestOClientStorage(true);
      if (isSupabaseConfigured) {
        void supabase.auth.signOut().catch(() => {});
      }
    }
    ApiService.setActiveOrgId(nextUser.role === 'SUPER_ADMIN' ? '' : nextUser.companyId);
    const nextToken =
      token === undefined
        ? (typeof window !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || '' : '')
        : token;
    ApiService.setAuthContext({ token: nextToken, role: nextUser.role, email: nextUser.email });
    setUser(nextUser);
    setWorkspace(nextWs);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH);
        localStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
        localStorage.removeItem(ASSUMED_ROLE_STORAGE_KEY);
        localStorage.removeItem(IMPERSONATED_USER_STORAGE_KEY);
        localStorage.removeItem(IMPERSONATE_VISIT_ALL_KEY);
        localStorage.setItem(DEMO_USER_STORAGE_KEY, JSON.stringify(nextUser));
        if (nextToken) localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, nextToken);
        else localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
        if (nextWs) localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(nextWs));
        else localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        sessionStorage.setItem(`questo_session_logged_${nextUser.email}_${nextUser.role}`, '1');
      } catch {}
    }
  }, []);

  const loginAsDevUser = useCallback(async (account: DevAccount) => {
    const prevUser = user;
    const remote = await ApiService.loginWithWorkspaceCredentials(account.email, account.password).catch(() => ({
      ok: false,
      status: 0,
      message: undefined,
      user: undefined,
      token: undefined,
    }));
    if (!remote.ok && (remote.status === 401 || remote.status === 403)) {
      return { success: false, message: remote.message || 'Invalid root credentials.' };
    }
    const devUser = remote.ok && remote.user ? remote.user : makeUserFromDevAccount(account);
    applySession(devUser, null, remote.ok && remote.token ? remote.token : '');
    recordAuthAudit(
      devUser,
      prevUser ? 'ROLE_SWITCH' : 'USER_LOGIN',
      prevUser ? 'role-switcher' : 'dev-persona',
      prevUser?.email
    );
    return { success: true, message: `Signed in as ${account.name} (${account.roleTitle}).` };
  }, [user, applySession]);

  const enterTenantOrg = useCallback((org: TenantOrgItem) => {
    if (!user || user.role !== 'SUPER_ADMIN' || !org?.id) return;
    ApiService.setActiveOrgId(org.id);
    setActiveTenantOrg(org);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, JSON.stringify(org));
      } catch {}
    }
    void ApiService.getCurrentWorkspace(org.id, user.email).then((ws) => {
      if (ws) setWorkspace(ws);
    });
    void ApiService.recordSecurityEvent({
      category: 'AUTH',
      action: 'TENANT_WORKSPACE_ENTERED',
      severity: 'INFO',
      actorEmail: user.email,
      actorName: user.name,
      actorRole: user.role,
      companyId: org.id,
      method: 'org-switch',
      metadata: { orgName: org.name, orgSlug: org.slug, plan: org.plan },
    });
  }, [user]);

  const setImpersonateVisitAll = useCallback((enabled: boolean) => {
    setImpersonateVisitAllState(enabled);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(IMPERSONATE_VISIT_ALL_KEY, enabled ? 'true' : 'false');
      } catch {}
    }
  }, []);

  const clearImpersonation = useCallback(() => {
    setAssumedRoleState(null);
    setImpersonatedUserState(null);
    if (user) {
      ApiService.setAuthContext({ role: user.role, email: user.email });
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(ASSUMED_ROLE_STORAGE_KEY);
        localStorage.removeItem(IMPERSONATED_USER_STORAGE_KEY);
      } catch {}
    }
  }, [user]);

  const impersonateMember = useCallback(
    (persona: Omit<ImpersonatedUserPersona, 'isSimulatedRole'>, orgOverride?: TenantOrgItem) => {
      if (!user || user.role !== 'SUPER_ADMIN') return;
      const targetOrg = orgOverride || activeTenantOrg;
      const fullPersona: ImpersonatedUserPersona = { ...persona, isSimulatedRole: false };
      ApiService.setAuthContext({ role: persona.role, email: persona.email });
      setImpersonatedUserState(fullPersona);
      setAssumedRoleState(persona.role);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(IMPERSONATED_USER_STORAGE_KEY, JSON.stringify(fullPersona));
          localStorage.setItem(ASSUMED_ROLE_STORAGE_KEY, persona.role);
        } catch {}
      }
      void ApiService.recordSecurityEvent({
        category: 'AUTH',
        action: 'SUPER_ADMIN_IMPERSONATION',
        severity: 'INFO',
        actorEmail: user.email,
        actorName: user.name,
        actorRole: 'SUPER_ADMIN',
        companyId: targetOrg?.id || GOVERNING_ORG_ID,
        method: 'impersonate-member',
        metadata: { targetEmail: persona.email, targetRole: persona.role, orgName: targetOrg?.name },
      });
    },
    [user, activeTenantOrg]
  );

  const impersonateRole = useCallback(
    (nextRole: UserRole) => {
      if (!user || user.role !== 'SUPER_ADMIN') return;
      if (nextRole === 'SUPER_ADMIN') {
        clearImpersonation();
        return;
      }
      const simulated: ImpersonatedUserPersona = {
        email: user.email,
        name: `${user.name} (${nextRole.replace('_', ' ')})`,
        role: nextRole,
        position: `${nextRole.replace('_', ' ')} Preview`,
        permissions: [...(DEFAULT_ROLE_PERMISSIONS[nextRole] || [])],
        isCreator: false,
        isSimulatedRole: true,
      };
      setAssumedRoleState(nextRole);
      setImpersonatedUserState(simulated);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(ASSUMED_ROLE_STORAGE_KEY, nextRole);
          localStorage.setItem(IMPERSONATED_USER_STORAGE_KEY, JSON.stringify(simulated));
        } catch {}
      }
    },
    [user, clearImpersonation]
  );

  const setAssumedRole = useCallback(
    (nextRole: UserRole | null) => {
      if (!nextRole || nextRole === 'SUPER_ADMIN') {
        clearImpersonation();
        return;
      }
      impersonateRole(nextRole);
    },
    [clearImpersonation, impersonateRole]
  );

  const exitToGoverningOrg = useCallback(() => {
    const prevOrg = activeTenantOrg;
    ApiService.setActiveOrgId('');
    if (user) {
      ApiService.setAuthContext({ role: user.role, email: user.email });
    }
    setActiveTenantOrg(null);
    setAssumedRoleState(null);
    setImpersonatedUserState(null);
    setWorkspace(null);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
        localStorage.removeItem(ASSUMED_ROLE_STORAGE_KEY);
        localStorage.removeItem(IMPERSONATED_USER_STORAGE_KEY);
        localStorage.removeItem(IMPERSONATE_VISIT_ALL_KEY);
      } catch {}
    }
    if (user && prevOrg) {
      void ApiService.recordSecurityEvent({
        category: 'AUTH',
        action: 'RETURNED_TO_GOVERNING_ORG',
        severity: 'INFO',
        actorEmail: user.email,
        actorName: user.name,
        actorRole: user.role,
        companyId: GOVERNING_ORG_ID,
        method: 'org-switch',
        metadata: { exitedOrgId: prevOrg.id, exitedOrgName: prevOrg.name },
      });
    }
  }, [user, activeTenantOrg]);

  const refreshWorkspace = useCallback(async () => {
    if (!user?.companyId || !user?.email) return;
    const latest = await ApiService.getCurrentWorkspace(user.companyId, user.email);
    if (latest) {
      setWorkspace(latest);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(latest));
        } catch {}
      }
    }
  }, [user?.companyId, user?.email]);

  const createWorkspace = useCallback(async (params: {
    name: string;
    email: string;
    password: string;
    workspaceName: string;
    role: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
  }) => {
    try {
      const { user: nextUser, workspace: nextWs, token: nextToken } = await ApiService.createWorkspace(params);
      applySession(nextUser, nextWs, nextToken || '');
      recordAuthAudit(nextUser, 'WORKSPACE_CREATED', 'workspace-signup');
      return { success: true, message: `Created workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to create workspace.' };
    }
  }, [applySession]);

  const joinWorkspace = useCallback(async (params: {
    inviteCode?: string;
    name?: string;
    email: string;
    password: string;
    role?: FunctionalRole;
  }) => {
    try {
      const { user: nextUser, workspace: nextWs, token: nextToken } = await ApiService.joinWorkspace(params);
      applySession(nextUser, nextWs, nextToken || '');
      recordAuthAudit(nextUser, 'WORKSPACE_JOINED', 'invite-code');
      return { success: true, message: `Joined workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to join workspace.' };
    }
  }, [applySession]);

  const switchFunctionalRole = useCallback(async (role: FunctionalRole) => {
    if (!user?.companyId || !user?.email) {
      return { success: false, message: 'No active workspace session found.' };
    }
    try {
      const { user: nextUser, workspace: nextWs } = await ApiService.switchFunctionalRole(
        user.companyId,
        user.email,
        role
      );
      applySession(nextUser, nextWs);
      recordAuthAudit(nextUser, 'FUNCTIONAL_ROLE_SWITCHED', 'member-track-switch');
      return { success: true, message: `Switched workspace specialization to ${role}.` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to switch role.' };
    }
  }, [user, applySession]);

  const completeSlackJoin = useCallback(async (code: string) => {
    const res = await ApiService.exchangeSlackJoinCode(code);
    if (!res.ok || !res.user) {
      return { success: false, message: res.message || 'Slack sign-in failed.' };
    }
    applySession(res.user, res.workspace ?? null, res.token || '');
    return {
      success: true,
      message: `Joined ${res.user.companyName || 'organization'} via Slack.`,
    };
  }, [applySession]);

  const completeGoogleCode = useCallback(async (code: string) => {
    const res = await ApiService.exchangeGoogleLoginCode(code);
    if (!res.ok || !res.user) {
      return { success: false, message: res.message || 'Google sign-in failed.' };
    }
    applySession(res.user, res.workspace ?? null, res.token || '');
    recordAuthAudit(res.user, 'GOOGLE_OAUTH_LOGIN', 'google-oauth');
    return {
      success: true,
      message: `Signed in to ${res.user.companyName || 'workspace'} with Google.`,
    };
  }, [applySession]);

  const createWorkspaceWithGoogle = useCallback(async (params: {
    onboardingToken: string;
    workspaceName: string;
    role: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
  }) => {
    try {
      const { user: nextUser, workspace: nextWs, token: nextToken } = await ApiService.createWorkspaceViaGoogle(params);
      applySession(nextUser, nextWs, nextToken || '');
      recordAuthAudit(nextUser, 'WORKSPACE_CREATED_GOOGLE', 'google-oauth');
      return { success: true, message: `Created workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to create workspace with Google.' };
    }
  }, [applySession]);

  const joinWorkspaceWithGoogle = useCallback(async (params: {
    onboardingToken: string;
    inviteCode: string;
    role?: FunctionalRole;
  }) => {
    try {
      const { user: nextUser, workspace: nextWs, token: nextToken } = await ApiService.joinWorkspaceViaGoogle(params);
      applySession(nextUser, nextWs, nextToken || '');
      recordAuthAudit(nextUser, 'WORKSPACE_JOINED_GOOGLE', 'google-oauth');
      return { success: true, message: `Joined workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to join workspace with Google.' };
    }
  }, [applySession]);

  const login = useCallback(async (email: string, password: string) => {
    const trimmedEmail = email.trim().toLowerCase();

    // ── GOVERNING ROOT SUPER ADMIN LOGIN ────────────────────────────────────
    const match = DEV_ACCOUNTS.find(
      (a) => a.email.toLowerCase() === trimmedEmail
    );
    if (match && password === match.password) {
      return loginAsDevUser(match);
    }

    // ── ENTERPRISE WORKSPACE CREDENTIAL LOGIN (/api/auth/login) ─────────────
    const workspaceLogin = await ApiService.loginWithWorkspaceCredentials(trimmedEmail, password);
    if (workspaceLogin.ok && workspaceLogin.user) {
      const loggedUser = workspaceLogin.user;
      applySession(loggedUser, workspaceLogin.workspace || null, workspaceLogin.token || '');
      return { success: true, message: 'Signed in successfully.' };
    }

    // Explicitly surface account suspension or invalid password for provisioned IAM users
    if (workspaceLogin.status === 403 || workspaceLogin.status === 401) {
      if (!isSupabaseConfigured || workspaceLogin.status === 403) {
        return { success: false, message: workspaceLogin.message || 'Invalid workspace credentials.' };
      }
    }

    // ── DEMO MODE (Supabase not configured) ─────────────────────────────────
    if (!isSupabaseConfigured) {
      return { success: false, message: workspaceLogin.message || 'Invalid credentials.' };
    }

    // ── SUPABASE AUTH MODE ──────────────────────────────────────────────────
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error || !data.session) {
        const msg =
          (workspaceLogin.status !== 0 ? workspaceLogin.message : '') ||
          error?.message ||
          workspaceLogin.message ||
          'Invalid email or password.';
        return { success: false, message: msg };
      }

      try {
        const loaded = await loadCompanyUser(data.session);
        epochWasStaleOnBoot = false;
        clearQuestOClientStorage(true);
        setActiveTenantOrg(null);
        setAssumedRoleState(null);
        setImpersonatedUserState(null);
        if (loaded.role === 'SUPER_ADMIN') {
          ApiService.setActiveOrgId('');
        } else {
          ApiService.setActiveOrgId(loaded.companyId);
        }
        ApiService.setAuthContext({ role: loaded.role, email: loaded.email, token: '' });
        setUser(loaded);
        setWorkspace(null);
        if (typeof window !== 'undefined') {
          localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH);
          sessionStorage.setItem(`questo_session_logged_${loaded.email}_${loaded.role}`, '1');
        }
        recordAuthAudit(loaded, 'USER_LOGIN', 'supabase-password');
        return { success: true, message: 'Signed in successfully.' };
      } catch (provisioningError) {
        await supabase.auth.signOut();
        return {
          success: false,
          message: provisioningError instanceof Error ? provisioningError.message : 'Your account is not provisioned for a company.',
        };
      }
    } catch {
      return {
        success: false,
        message: 'Could not reach the authentication service. Check your connection or credentials.',
      };
    }
  }, [loginAsDevUser, applySession]);

  const completePasswordRotation = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!user?.email) return { ok: false, message: 'No active user session.' };
      const res = await ApiService.changeWorkspacePassword({
        email: user.email,
        currentPassword,
        newPassword,
      });
      if (!res.ok) return { ok: false, message: res.message || 'Unable to update password.' };
      const updatedUser: User = { ...user, mustChangePassword: false };
      setUser(updatedUser);
      if (typeof window !== 'undefined') {
        try {
          const saved = localStorage.getItem(DEMO_USER_STORAGE_KEY);
          if (saved) {
            localStorage.setItem(DEMO_USER_STORAGE_KEY, JSON.stringify(updatedUser));
          }
        } catch {}
      }
      return { ok: true };
    },
    [user]
  );

  const logout = useCallback(async () => {
    const currentUser = user;
    ApiService.sendActivityOfflineBeacon();
    if (currentUser) {
      recordAuthAudit(currentUser, 'USER_LOGOUT', 'manual-signout');
    }
    ApiService.setActiveOrgId('');
    ApiService.setAuthContext({ token: '', role: '', email: '' });
    setUser(null);
    setActiveTenantOrg(null);
    setAssumedRoleState(null);
    setImpersonatedUserState(null);
    setWorkspace(null);
    clearQuestOClientStorage(true);
    try { localStorage.setItem(AUTH_EPOCH_STORAGE_KEY, CURRENT_AUTH_EPOCH); } catch {}
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch {}
    }
  }, [user]);

  const effectiveUser = useMemo<User | null>(() => {
    if (!user) return null;
    if (user.role === 'SUPER_ADMIN' && activeTenantOrg) {
      const targetRole = impersonatedUser?.role || assumedRole || 'SUPER_ADMIN';
      const targetName = impersonatedUser?.name || user.name;
      const targetEmail = impersonatedUser?.email || user.email;
      const targetPerms: PermissionKey[] = impersonateVisitAll
        ? PERMISSION_CATALOG.map((p) => p.key)
        : impersonatedUser
        ? impersonatedUser.permissions
        : assumedRole
        ? DEFAULT_ROLE_PERMISSIONS[assumedRole] || []
        : PERMISSION_CATALOG.map((p) => p.key);
      return {
        ...user,
        id: impersonatedUser && !impersonatedUser.isSimulatedRole ? `imp-${impersonatedUser.email}` : user.id,
        email: targetEmail,
        name: targetName,
        role: targetRole,
        position: impersonatedUser?.position || user.position,
        isCreator: impersonateVisitAll ? true : Boolean(impersonatedUser?.isCreator),
        permissions: targetPerms,
        avatarColor: ROLE_STYLE[targetRole] || user.avatarColor,
        initials:
          targetName
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase() || user.initials,
        companyId: activeTenantOrg.id,
        companyName: activeTenantOrg.name,
      };
    }
    return user;
  }, [user, activeTenantOrg, assumedRole, impersonatedUser, impersonateVisitAll]);

  useEffect(() => {
    if (!user) {
      ApiService.setAuthContext({ role: '', email: '' });
      return;
    }
    if (user.role === 'SUPER_ADMIN' && activeTenantOrg) {
      ApiService.setActiveOrgId(activeTenantOrg.id);
      ApiService.setAuthContext({
        role: !impersonatedUser ? user.role : effectiveUser?.role || user.role,
        email: effectiveUser?.email || user.email,
      });
      return;
    }
    ApiService.setActiveOrgId(user.role === 'SUPER_ADMIN' ? '' : user.companyId);
    ApiService.setAuthContext({ role: user.role, email: user.email });
  }, [user, activeTenantOrg, impersonatedUser, effectiveUser]);

  useEffect(() => {
    ApiService.setAuthContext({
      role: user?.role === 'SUPER_ADMIN' && !impersonatedUser ? user.role : effectiveUser?.role || '',
      email: effectiveUser?.email || '',
    });
  }, [user?.role, impersonatedUser, effectiveUser?.role, effectiveUser?.email]);

  const isGoverningMode = Boolean(user?.role === 'SUPER_ADMIN' && !activeTenantOrg);

  const contextValue = useMemo(
    () => ({
      user: effectiveUser,
      workspace,
      baseUser: user,
      activeTenantOrg: user?.role === 'SUPER_ADMIN' ? activeTenantOrg : null,
      isGoverningMode,
      assumedRole: user?.role === 'SUPER_ADMIN' ? assumedRole : null,
      setAssumedRole,
      impersonatedUser: user?.role === 'SUPER_ADMIN' ? impersonatedUser : null,
      impersonateVisitAll: user?.role === 'SUPER_ADMIN' ? impersonateVisitAll : false,
      setImpersonateVisitAll,
      impersonateMember,
      impersonateRole,
      clearImpersonation,
      enterTenantOrg,
      exitToGoverningOrg,
      completePasswordRotation,
      createWorkspace,
      joinWorkspace,
      switchFunctionalRole,
      completeSlackJoin,
      completeGoogleCode,
      createWorkspaceWithGoogle,
      joinWorkspaceWithGoogle,
      refreshWorkspace,
      isAuthenticated: !!user,
      isLoading,
      login,
      loginAsDevUser,
      logout,
      demoAccounts: DEV_ACCOUNTS,
      devAccounts: DEV_ACCOUNTS,
    }),
    [effectiveUser, user, workspace, activeTenantOrg, isGoverningMode, assumedRole, setAssumedRole, impersonatedUser, impersonateVisitAll, setImpersonateVisitAll, impersonateMember, impersonateRole, clearImpersonation, enterTenantOrg, exitToGoverningOrg, completePasswordRotation, createWorkspace, joinWorkspace, switchFunctionalRole, completeSlackJoin, completeGoogleCode, createWorkspaceWithGoogle, joinWorkspaceWithGoogle, refreshWorkspace, isLoading, login, loginAsDevUser, logout]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
