import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { FunctionalRole, User, UserRole, WorkspaceSummary } from '../types';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { ApiService } from '../services/api';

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

// All pre-seeded demo CTO / member accounts removed so real users onboard via Workspaces & Invite Codes.
export const DEV_ACCOUNTS: DevAccount[] = [];

interface AuthContextType {
  user: User | null;
  workspace: WorkspaceSummary | null;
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
    inviteCode: string;
    name: string;
    email: string;
    password: string;
    role: FunctionalRole;
  }) => Promise<{ success: boolean; message: string }>;
  switchFunctionalRole: (role: FunctionalRole) => Promise<{ success: boolean; message: string }>;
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

async function loadCompanyUser(session: Session): Promise<User> {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, display_name, avatar_url')
    .eq('id', session.user.id)
    .single();
  if (profileError || !profile) throw new Error('Your profile is not provisioned. Ask your workspace administrator for an invite.');

  const { data: memberships, error: membershipError } = await supabase
    .from('company_memberships')
    .select('company_id, role, companies!inner(name)')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: true })
    .limit(1);
  const membership = memberships?.[0];
  if (membershipError || !membership) throw new Error('Your account is not assigned to a workspace yet.');

  const role = membership.role as UserRole;
  const name = profile.display_name || profile.email;
  return {
    id: profile.id,
    email: profile.email,
    name,
    role,
    companyId: membership.company_id,
    companyName: (membership.companies as unknown as { name: string }).name,
    avatarColor: ROLE_STYLE[role] || ROLE_STYLE.DEVELOPER,
    initials: name.split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
  };
}

const SESSION_USER_KEY = 'questo_session_user';
const SESSION_WORKSPACE_KEY = 'questo_workspace';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(SESSION_USER_KEY);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          localStorage.removeItem(SESSION_USER_KEY);
        }
      }
      localStorage.removeItem('questo_demo_user');
    }
    return null;
  });

  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(SESSION_WORKSPACE_KEY);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          localStorage.removeItem(SESSION_WORKSPACE_KEY);
        }
      }
    }
    return null;
  });

  const [isLoading, setIsLoading] = useState(true);

  const persistSession = useCallback((nextUser: User, nextWs: WorkspaceSummary | null) => {
    setUser(nextUser);
    setWorkspace(nextWs);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(SESSION_USER_KEY, JSON.stringify(nextUser));
        if (nextWs) localStorage.setItem(SESSION_WORKSPACE_KEY, JSON.stringify(nextWs));
        else localStorage.removeItem(SESSION_WORKSPACE_KEY);
        sessionStorage.setItem(`questo_session_logged_${nextUser.email}_${nextUser.role}`, '1');
      } catch {}
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!user?.companyId || !user?.email) return;
    const latest = await ApiService.getCurrentWorkspace(user.companyId, user.email);
    if (latest) {
      setWorkspace(latest);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SESSION_WORKSPACE_KEY, JSON.stringify(latest));
        } catch {}
      }
    }
  }, [user?.companyId, user?.email]);

  useEffect(() => {
    let active = true;

    const syncSession = async (session: Session | null) => {
      if (!active) return;

      const savedUser = typeof window !== 'undefined' ? localStorage.getItem(SESSION_USER_KEY) : null;
      if (savedUser) {
        try {
          const parsed = JSON.parse(savedUser) as User;
          if (active) {
            setUser(parsed);
            setIsLoading(false);
          }
          return;
        } catch {
          localStorage.removeItem(SESSION_USER_KEY);
        }
      }

      if (!session) {
        if (active) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const companyUser = await loadCompanyUser(session);
        if (active) setUser(companyUser);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return () => {
        active = false;
      };
    }

    supabase.auth.getSession().then(({ data }) => syncSession(data.session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const savedUser = typeof window !== 'undefined' ? localStorage.getItem(SESSION_USER_KEY) : null;
      if (savedUser) {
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
    if (!user) return;
    if (typeof window === 'undefined') return;
    const sessionKey = `questo_session_logged_${user.email}_${user.role}`;
    if (!sessionStorage.getItem(sessionKey)) {
      sessionStorage.setItem(sessionKey, '1');
      recordAuthAudit(user, 'SESSION_ACTIVE', 'session-restore');
    }
  }, [user?.email, user?.role]);

  const loginAsDevUser = useCallback(async (account: DevAccount) => {
    const devUser = makeUserFromDevAccount(account);
    persistSession(devUser, null);
    return { success: true, message: `Signed in as ${account.name}.` };
  }, [persistSession]);

  const createWorkspace = useCallback(async (params: {
    name: string;
    email: string;
    password: string;
    workspaceName: string;
    role: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
  }) => {
    try {
      const { user: nextUser, workspace: nextWs } = await ApiService.createWorkspace(params);
      persistSession(nextUser, nextWs);
      recordAuthAudit(nextUser, 'WORKSPACE_CREATED', 'workspace-signup');
      return { success: true, message: `Created workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to create workspace.' };
    }
  }, [persistSession]);

  const joinWorkspace = useCallback(async (params: {
    inviteCode: string;
    name: string;
    email: string;
    password: string;
    role: FunctionalRole;
  }) => {
    try {
      const { user: nextUser, workspace: nextWs } = await ApiService.joinWorkspace(params);
      persistSession(nextUser, nextWs);
      recordAuthAudit(nextUser, 'WORKSPACE_JOINED', 'invite-code');
      return { success: true, message: `Joined workspace "${nextWs.name}".` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to join workspace.' };
    }
  }, [persistSession]);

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
      persistSession(nextUser, nextWs);
      recordAuthAudit(nextUser, 'FUNCTIONAL_ROLE_SWITCHED', 'member-track-switch');
      return { success: true, message: `Switched workspace specialization to ${role}.` };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Unable to switch role.' };
    }
  }, [user, persistSession]);

  const login = useCallback(async (email: string, password: string) => {
    const trimmedEmail = email.trim().toLowerCase();

    try {
      const { user: loggedUser, workspace: ws } = await ApiService.loginWorkspaceAccount({
        email: trimmedEmail,
        password,
      });
      persistSession(loggedUser, ws);
      recordAuthAudit(loggedUser, 'USER_LOGIN', 'workspace-password');
      return { success: true, message: 'Signed in successfully.' };
    } catch (workspaceErr) {
      if (!isSupabaseConfigured) {
        return {
          success: false,
          message: workspaceErr instanceof Error ? workspaceErr.message : 'Invalid email or password.',
        };
      }
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error || !data.session) return { success: false, message: error?.message || 'Invalid email or password.' };

      try {
        const loaded = await loadCompanyUser(data.session);
        persistSession(loaded, null);
        recordAuthAudit(loaded, 'USER_LOGIN', 'supabase-password');
        return { success: true, message: 'Signed in successfully.' };
      } catch (provisioningError) {
        await supabase.auth.signOut();
        return {
          success: false,
          message: provisioningError instanceof Error ? provisioningError.message : 'Your account is not assigned to a workspace.',
        };
      }
    } catch {
      return {
        success: false,
        message: 'Could not reach the authentication service.',
      };
    }
  }, [persistSession]);

  const logout = useCallback(async () => {
    if (user) {
      recordAuthAudit(user, 'USER_LOGOUT', 'manual-signout');
    }
    if (typeof window !== 'undefined') {
      const keysToClear = [
        SESSION_USER_KEY,
        SESSION_WORKSPACE_KEY,
        'questo_demo_user',
        'questo_eods',
        'questo_applicants',
        'questo_tasks',
        'questo_leaves',
        'questo_meetings',
        'questo_team',
        'questo_orgs',
        'questo_notifications_v3',
      ];
      keysToClear.forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {}
      });
    }
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch {}
    }
    setUser(null);
    setWorkspace(null);
  }, [user]);

  const contextValue = useMemo(
    () => ({
      user,
      workspace,
      isAuthenticated: !!user,
      isLoading,
      login,
      createWorkspace,
      joinWorkspace,
      switchFunctionalRole,
      refreshWorkspace,
      loginAsDevUser,
      logout,
      demoAccounts: DEV_ACCOUNTS,
      devAccounts: DEV_ACCOUNTS,
    }),
    [user, workspace, isLoading, login, createWorkspace, joinWorkspace, switchFunctionalRole, refreshWorkspace, loginAsDevUser, logout]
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
