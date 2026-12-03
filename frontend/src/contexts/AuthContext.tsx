import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { User, UserRole } from '../types';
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

export const DEV_ACCOUNTS: DevAccount[] = [
  {
    id: 'dev-superadmin',
    email: 'admin@questo.app',
    password: 'demo',
    name: 'Vikram Singhania',
    role: 'SUPER_ADMIN',
    roleTitle: 'Platform Super Administrator',
    category: 'Platform Admin',
    companyId: 'questo-global-platform',
    companyName: 'Questo Global HQ',
    description: 'Control plane, multi-tenant governance, system limits & global telemetry',
    avatarColor: 'from-rose-500 to-amber-600',
  },
  {
    id: 'dev-ceo',
    email: 'ceo@questo.app',
    password: 'demo',
    name: 'Arjun Mehta',
    role: 'CEO',
    roleTitle: 'Chief Executive Officer & Founder',
    category: 'Tenant Leadership',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'P&L analytics, talent hiring pipeline decisions, strategic roadmaps',
    avatarColor: 'from-amber-500 to-orange-600',
  },
  {
    id: 'dev-cto',
    email: 'cto@questo.app',
    password: 'demo',
    name: 'Priya Nair',
    role: 'CTO',
    roleTitle: 'Chief Technology Officer & Sentinel Lead',
    category: 'Tenant Leadership',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'P0 blocker triage desk, architecture scoring & autonomous sentinel unblocking',
    avatarColor: 'from-indigo-500 to-violet-600',
  },
  {
    id: 'dev-lead',
    email: 'lead@questo.app',
    password: 'demo',
    name: 'Rahul Sharma',
    role: 'TEAM_LEAD',
    roleTitle: 'Staff Engineer & Tech Lead',
    category: 'Engineering',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'Sprint planning, task portfolio management, daily standup review & XP awards',
    avatarColor: 'from-cyan-500 to-blue-600',
  },
  {
    id: 'dev-engineer',
    email: 'engineer@questo.app',
    password: 'demo',
    name: 'Ananya Verma',
    role: 'ENGINEER',
    roleTitle: 'Senior Full-Stack Engineer',
    category: 'Engineering',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'Sprint tasks, daily EOD standup submission, meeting calendar & streak tracking',
    avatarColor: 'from-purple-500 to-pink-600',
  },
  {
    id: 'dev-intern',
    email: 'intern@questo.app',
    password: 'demo',
    name: 'Rohan Kulkarni',
    role: 'INTERN',
    roleTitle: 'AI Systems Engineering Intern',
    category: 'Engineering',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'Junior quest log, daily EOD blocker escalation, streak & XP level progress',
    avatarColor: 'from-blue-500 to-indigo-600',
  },
  {
    id: 'dev-trial',
    email: 'maya.sen@cmu.edu',
    password: 'demo',
    name: 'Maya Sen',
    role: 'TRIAL_CANDIDATE',
    roleTitle: '3-Day Work-Sample Trial Candidate',
    category: 'Engineering',
    companyId: 'questo-technologies',
    companyName: 'Questo Technologies (Primary Tenant)',
    description: 'Scoped 3-day paid trial quests, GitHub PR delivery & daily standup evaluation',
    avatarColor: 'from-amber-500 to-orange-600',
  },
  {
    id: 'dev-tenant-acme',
    email: 'sarah.chen@acme-systems.com',
    password: 'demo',
    name: 'Sarah Chen',
    role: 'CEO',
    roleTitle: 'Tenant Administrator (Acme Systems)',
    category: 'External Tenant',
    companyId: 'acme-systems-corp',
    companyName: 'Acme Systems Corp (Tenant B)',
    description: 'Multi-tenant isolation testing, separate org boundary & isolated workspace',
    avatarColor: 'from-emerald-500 to-teal-600',
  },
];

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; message: string }>;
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
  if (profileError || !profile) throw new Error('Your profile is not provisioned. Ask your company administrator for access.');

  const { data: memberships, error: membershipError } = await supabase
    .from('company_memberships')
    .select('company_id, role, companies!inner(name)')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: true })
    .limit(1);
  const membership = memberships?.[0];
  if (membershipError || !membership) throw new Error('Your account is not assigned to a company yet. Ask your company administrator for access.');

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

const DEMO_USER_STORAGE_KEY = 'questo_demo_user';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(DEMO_USER_STORAGE_KEY);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          localStorage.removeItem(DEMO_USER_STORAGE_KEY);
        }
      }
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const syncSession = async (session: Session | null) => {
      if (!active) return;

      // First check if a dev session exists in localStorage
      const savedDevUser = typeof window !== 'undefined' ? localStorage.getItem(DEMO_USER_STORAGE_KEY) : null;
      if (savedDevUser) {
        try {
          const parsed = JSON.parse(savedDevUser);
          if (active) {
            setUser(parsed);
            setIsLoading(false);
          }
          return;
        } catch {
          localStorage.removeItem(DEMO_USER_STORAGE_KEY);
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
      // Demo mode only
      const savedDevUser = typeof window !== 'undefined' ? localStorage.getItem(DEMO_USER_STORAGE_KEY) : null;
      if (savedDevUser) {
        try {
          setUser(JSON.parse(savedDevUser));
        } catch {}
      }
      setIsLoading(false);
      return () => { active = false; };
    }

    supabase.auth.getSession().then(({ data }) => syncSession(data.session));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      // If dev user is saved, keep dev user active unless explicit sign out
      const savedDevUser = typeof window !== 'undefined' ? localStorage.getItem(DEMO_USER_STORAGE_KEY) : null;
      if (savedDevUser) {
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
    const prevUser = user;
    const devUser = makeUserFromDevAccount(account);
    setUser(devUser);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(DEMO_USER_STORAGE_KEY, JSON.stringify(devUser));
        sessionStorage.setItem(`questo_session_logged_${devUser.email}_${devUser.role}`, '1');
      } catch {}
    }
    recordAuthAudit(
      devUser,
      prevUser ? 'ROLE_SWITCH' : 'USER_LOGIN',
      prevUser ? 'role-switcher' : 'dev-persona',
      prevUser?.email
    );
    return { success: true, message: `Signed in as ${account.name} (${account.roleTitle}).` };
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    const trimmedEmail = email.trim().toLowerCase();

    // ── DEV FAST-LOGIN CHECK ────────────────────────────────────────────────
    // Only allow dev account password login when Supabase isn't configured or in DEV with matching dev password.
    const match = DEV_ACCOUNTS.find(
      (a) => a.email.toLowerCase() === trimmedEmail
    );
    if (match && (import.meta.env.DEV || !isSupabaseConfigured) && password === match.password) {
      return loginAsDevUser(match);
    }

    // ── DEMO MODE (Supabase not configured) ─────────────────────────────────
    if (!isSupabaseConfigured) {
      return { success: false, message: 'Invalid credentials. Use password "demo" or select a dev profile.' };
    }

    // ── SUPABASE AUTH MODE ──────────────────────────────────────────────────
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error || !data.session) return { success: false, message: error?.message || 'Invalid email or password.' };

      try {
        const loaded = await loadCompanyUser(data.session);
        setUser(loaded);
        if (typeof window !== 'undefined') {
          localStorage.removeItem(DEMO_USER_STORAGE_KEY);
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
        message: 'Could not reach the authentication service. Check your connection or use a dev account.',
      };
    }
  }, [loginAsDevUser]);

  const logout = useCallback(async () => {
    if (user) {
      recordAuthAudit(user, 'USER_LOGOUT', 'manual-signout');
    }
    if (typeof window !== 'undefined') {
      const keysToClear = [
        DEMO_USER_STORAGE_KEY,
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
  }, [user]);

  const contextValue = useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading,
      login,
      loginAsDevUser,
      logout,
      demoAccounts: DEV_ACCOUNTS,
      devAccounts: DEV_ACCOUNTS,
    }),
    [user, isLoading, login, loginAsDevUser, logout]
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
