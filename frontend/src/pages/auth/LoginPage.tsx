import React, { useEffect, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ShieldCheck, ArrowRight, Sun, Moon, AlertCircle,
  Building2, Users, Cpu, KeyRound, UserPlus, Sparkles, Briefcase, Eye, EyeOff
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { QuestoLogo } from '../../components/ui/Logo';
import { QuestoLoader } from '../../components/ui/Loading';
import { ApiService } from '../../services/api';
import type { FunctionalRole } from '../../types';

type AuthTab = 'create' | 'join' | 'signin';

const HIERARCHY_OPTIONS: Array<{ value: 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR'; label: string; desc: string }> = [
  { value: 'CTO', label: 'CTO (Chief Technology Officer)', desc: 'Full workspace ownership, invite codes, dev & Ops control' },
  { value: 'CEO', label: 'CEO / Founder', desc: 'Company-wide workspace oversight, invites & strategy' },
  { value: 'CMO', label: 'CMO (Chief Marketing Officer)', desc: 'Marketing leadership, workspace invites & campaign ops' },
  { value: 'CBO', label: 'CBO (Chief Business Officer)', desc: 'Business & revenue workspace leadership' },
  { value: 'HR', label: 'HR / People Operations', desc: 'Team onboarding, talent pipeline, leaves & invites' },
];

const FUNCTIONAL_OPTIONS: Array<{ value: FunctionalRole; label: string; desc: string }> = [
  { value: 'DEVELOPER', label: 'Developer (Engineering)', desc: 'Unified engineering track: code quests, standups & PR flow' },
  { value: 'MARKETER', label: 'Marketer (Marketing)', desc: 'Marketing campaigns, content quests & growth execution' },
  { value: 'OTHER', label: 'Other (Sales / Ops / General)', desc: 'Sales, seller ops, support, or cross-functional contributor' },
];

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const inviteParam = (searchParams.get('invite') || '').trim().toUpperCase();
  const emailParam = (searchParams.get('email') || '').trim().toLowerCase();
  const slackCodeParam = (searchParams.get('slack_code') || '').trim();
  const googleCodeParam = (searchParams.get('google_code') || '').trim();
  const googleOnboardingParam = (searchParams.get('google_onboarding') || '').trim();
  const oauthErrorParam = (searchParams.get('oauth_error') || '').trim();
  const oauthSetupParam = (searchParams.get('oauth_setup') || '').trim();
  const sessionExpiredParam = searchParams.get('session_expired') === '1';

  const {
    login,
    createWorkspace,
    joinWorkspace,
    completeSlackJoin,
    completeGoogleCode,
    createWorkspaceWithGoogle,
    joinWorkspaceWithGoogle,
  } = useAuth();
  const { darkMode, toggleTheme } = useTheme();

  const [tab, setTab] = useState<AuthTab>(
    inviteParam ? (emailParam ? 'signin' : 'join') : 'create'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState(emailParam);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [leaderRole, setLeaderRole] = useState<'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR'>('CTO');
  const [inviteCode, setInviteCode] = useState(inviteParam);
  const [functionalRole, setFunctionalRole] = useState<FunctionalRole>('DEVELOPER');
  const [googleOnboardMode, setGoogleOnboardMode] = useState<'join' | 'create'>(
    inviteParam ? 'join' : 'create'
  );
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [hasEmailInvite, setHasEmailInvite] = useState(Boolean(inviteParam && emailParam));
  const [resolvedInvite, setResolvedInvite] = useState<{
    invited: boolean;
    name?: string;
    role?: string;
    position?: string;
    companyName?: string;
  } | null>(null);

  const googleProfile = React.useMemo(() => {
    if (!googleOnboardingParam) return null;
    try {
      const b64 = googleOnboardingParam.split('.')[0]?.replace(/-/g, '+').replace(/_/g, '/');
      if (!b64) return null;
      const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
      const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { email?: string; name?: string };
      if (!parsed?.email) return null;
      return { email: parsed.email, name: parsed.name || parsed.email.split('@')[0] };
    } catch {
      return null;
    }
  }, [googleOnboardingParam]);

  useEffect(() => {
    if (emailParam) setEmail(emailParam);
    if (inviteParam) {
      setInviteCode(inviteParam);
      setGoogleOnboardMode('join');
      setTab(emailParam ? 'signin' : 'join');
      if (emailParam) setHasEmailInvite(true);
    }
    if (emailParam && inviteParam) setHasEmailInvite(true);
    else if (!inviteParam) setHasEmailInvite(false);
  }, [inviteParam, emailParam]);

  useEffect(() => {
    const lookupEmail = (googleProfile?.email || email).trim().toLowerCase();
    const lookupCode = inviteCode.trim().toUpperCase();
    if (!lookupEmail.includes('@') || lookupCode.length < 6) {
      setResolvedInvite(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void ApiService.resolveWorkspaceInvite(lookupEmail, lookupCode).then((res) => {
        if (cancelled) return;
        if (res.invited) {
          setResolvedInvite(res);
          setHasEmailInvite(true);
          if (res.name && !name.trim()) setName(res.name);
        } else {
          setResolvedInvite(null);
          if (!emailParam || !inviteParam) setHasEmailInvite(false);
        }
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [email, inviteCode, googleProfile?.email]);

  useEffect(() => {
    if (sessionExpiredParam) {
      setTab('signin');
      setErrorMessage(
        'Your previous session expired or was reset after a server update. Sign in again with your email or click Continue with Google.'
      );
      return;
    }
    if (oauthErrorParam) {
      setTab('signin');
      setErrorMessage(oauthErrorParam);
      return;
    }
    if (oauthSetupParam === 'slack') {
      setTab('join');
      setErrorMessage(
        'Slack OAuth needs SLACK_CLIENT_ID and SLACK_CLIENT_SECRET in backend/.env. Use your Workspace Code or Email Sign-In meanwhile.'
      );
      return;
    }
    if (oauthSetupParam === 'google') {
      setTab('signin');
      setErrorMessage(
        'Google OAuth needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env. You can still sign in using your email and temporary password.'
      );
      return;
    }
    if (googleCodeParam) {
      let active = true;
      setIsLoading(true);
      setErrorMessage('');
      void completeGoogleCode(googleCodeParam).then((res) => {
        if (!active) return;
        setIsLoading(false);
        if (res.success) {
          navigate('/app');
        } else {
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            next.delete('google_code');
            return next;
          });
          setErrorMessage(res.message);
        }
      });
      return () => {
        active = false;
      };
    }
    if (!slackCodeParam) return;
    let active = true;
    setTab('join');
    setIsLoading(true);
    setErrorMessage('');
    void completeSlackJoin(slackCodeParam).then((res) => {
      if (!active) return;
      setIsLoading(false);
      if (res.success) {
        navigate('/app');
      } else {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('slack_code');
          return next;
        });
        setErrorMessage(res.message);
      }
    });
    return () => {
      active = false;
    };
  }, [slackCodeParam, googleCodeParam, oauthErrorParam, oauthSetupParam, sessionExpiredParam, completeSlackJoin, completeGoogleCode, navigate, setSearchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
      let res: { success: boolean; message: string };
      if (tab === 'create') {
        res = await createWorkspace({
          name: name.trim(),
          email: email.trim(),
          password,
          workspaceName: workspaceName.trim(),
          role: leaderRole,
        });
      } else if (tab === 'join') {
        const cleanCode = inviteCode.trim();
        if ((hasEmailInvite || resolvedInvite?.invited) && !cleanCode) {
          res = await login(email.trim(), password);
        } else {
          res = await joinWorkspace({
            inviteCode: cleanCode || undefined,
            name: resolvedInvite?.invited ? resolvedInvite.name : name.trim() || undefined,
            email: email.trim(),
            password,
            role: resolvedInvite?.invited || hasEmailInvite ? undefined : functionalRole,
          });
        }
      } else {
        res = await login(email.trim(), password);
      }

      if (res.success) {
        navigate('/app');
      } else {
        setErrorMessage(res.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090B] text-[#18181B] dark:text-[#FAFAFA] flex flex-col justify-between">
      <header className="h-14 px-6 flex items-center justify-between border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] sticky top-0 z-30">
        <Link
          to="/"
          className="flex items-center gap-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Landing Page</span>
        </Link>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Multi-Tenant Workspaces Active</span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto py-10 px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Product Onboarding Explanation */}
        <section className="lg:col-span-5 space-y-5 pt-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Real Workspace Onboarding</span>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-zinc-950 dark:text-white leading-tight">
            Launch or join your company workspace cleanly.
          </h1>

          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Every organization gets an isolated QuestO workspace with hierarchy governance, generated invite codes, direct join links, and track-tailored execution panels.
          </p>

          <div className="space-y-3 pt-2">
            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-zinc-900 dark:text-white">
                <Building2 className="w-4 h-4 text-indigo-500" />
                <span>1. Executive Leadership (CEO, CTO, CMO, CBO, HR)</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Create your workspace, unlock the full leadership control panel, and generate unique Invite Codes &amp; Invite Links for your team.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-zinc-900 dark:text-white">
                <KeyRound className="w-4 h-4 text-emerald-500" />
                <span>2. Invited Members (Developer, Marketer, Other)</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Enter your leadership invite code (or open an invite link), choose your track—Developer, Marketer, or Other—and switch your functional track anytime.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-zinc-900 dark:text-white">
                <ShieldCheck className="w-4 h-4 text-amber-500" />
                <span>3. Strict Hierarchy Isolation</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Only hierarchy leadership can create invite codes or send invitations. Functional members work inside their track without upward escalation.
              </p>
            </div>
          </div>
        </section>

        {/* Right: Create Workspace | Join via Invite Code | Sign In */}
        <section className="lg:col-span-7">
          <div className="p-6 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E4E4E7] dark:border-[#27272A]">
              <QuestoLogo size="md" />

              <div className="inline-flex p-1 rounded-lg bg-[#F4F4F5] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A]">
                {[
                  { id: 'create' as AuthTab, label: 'Create Workspace', icon: <Building2 className="w-3.5 h-3.5" /> },
                  { id: 'join' as AuthTab, label: 'Join with Code', icon: <UserPlus className="w-3.5 h-3.5" /> },
                  { id: 'signin' as AuthTab, label: 'Sign In', icon: <KeyRound className="w-3.5 h-3.5" /> },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setErrorMessage('');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      tab === item.id
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {googleOnboardingParam ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                      Verified Google Account: {googleProfile?.name || 'Google User'}
                    </p>
                    <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 truncate">
                      {googleProfile?.email || 'Authenticated via Google OAuth'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchParams((prev) => {
                        const next = new URLSearchParams(prev);
                        next.delete('google_onboarding');
                        return next;
                      });
                    }}
                    className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:underline shrink-0 cursor-pointer"
                  >
                    Switch account
                  </button>
                </div>

                <div className="inline-flex p-1 rounded-lg bg-[#F4F4F5] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A]">
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleOnboardMode('join');
                      setErrorMessage('');
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      googleOnboardMode === 'join'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    Join Workspace with Code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleOnboardMode('create');
                      setErrorMessage('');
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      googleOnboardMode === 'create'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    Create Workspace (First Creator)
                  </button>
                </div>

                {errorMessage && (
                  <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {googleOnboardMode === 'join' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setErrorMessage('');
                      if (!inviteCode.trim()) {
                        setErrorMessage('Enter the Workspace Code shared by your CEO or CTO.');
                        return;
                      }
                      setIsLoading(true);
                      const res = await joinWorkspaceWithGoogle({
                        onboardingToken: googleOnboardingParam,
                        inviteCode: inviteCode.trim().toUpperCase(),
                        role: resolvedInvite?.invited ? undefined : functionalRole,
                      });
                      setIsLoading(false);
                      if (res.success) navigate('/app');
                      else setErrorMessage(res.message);
                    }}
                    className="space-y-3.5"
                  >
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Workspace Code
                      </label>
                      <input
                        type="text"
                        required
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="e.g. QST-9A4B21"
                        className="w-full h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs font-mono tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                    </div>
                    {resolvedInvite?.invited ? (
                      <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-200">
                        Invited to <span className="font-bold">{resolvedInvite.companyName}</span> as{' '}
                        <span className="font-bold">{resolvedInvite.role}</span> ({resolvedInvite.name}). Your role is already set.
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Functional Track
                        </label>
                        <select
                          value={functionalRole}
                          onChange={(e) => setFunctionalRole(e.target.value as FunctionalRole)}
                          aria-label="Functional Track"
                          className="w-full h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                        >
                          {FUNCTIONAL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-zinc-400 mt-1">
                          You join with 0 admin permissions. Your Workspace Creator or CEO/CTO assigns hierarchy roles &amp; permissions later.
                        </p>
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <span>{isLoading ? 'Joining Workspace...' : 'Enter Workspace with Google'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setErrorMessage('');
                      if (!workspaceName.trim()) {
                        setErrorMessage('Enter your company or startup workspace name.');
                        return;
                      }
                      setIsLoading(true);
                      const res = await createWorkspaceWithGoogle({
                        onboardingToken: googleOnboardingParam,
                        workspaceName: workspaceName.trim(),
                        role: leaderRole,
                      });
                      setIsLoading(false);
                      if (res.success) navigate('/app');
                      else setErrorMessage(res.message);
                    }}
                    className="space-y-3.5"
                  >
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Company / Startup Workspace Name
                      </label>
                      <input
                        type="text"
                        required
                        value={workspaceName}
                        onChange={(e) => setWorkspaceName(e.target.value)}
                        placeholder="e.g. Acme Robotics"
                        className="w-full h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Creator Executive Role (Full Permissions)
                      </label>
                      <select
                        value={leaderRole}
                        onChange={(e) => setLeaderRole(e.target.value as 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR')}
                        aria-label="Creator Executive Role"
                        className="w-full h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      >
                        {HIERARCHY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-zinc-400 mt-1">
                        As First Creator, you hold all permissions and explicitly delegate CEO/CTO/team permissions in User Management.
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <span>{isLoading ? 'Creating Workspace...' : 'Launch Workspace as First Creator'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            ) : (
            <>
            <form onSubmit={handleSubmit} className="space-y-4">
              {tab === 'create' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Company / Workspace Name
                      </label>
                      <input
                        type="text"
                        required
                        value={workspaceName}
                        onChange={(e) => setWorkspaceName(e.target.value)}
                        placeholder="e.g. Acme Labs"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Your Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your Name"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Executive Hierarchy Role
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {HIERARCHY_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setLeaderRole(opt.value)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            leaderRole === opt.value
                              ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/10'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-zinc-900 dark:text-white">{opt.value}</span>
                            <Briefcase className="w-3.5 h-3.5 text-indigo-500" />
                          </div>
                          <p className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mt-0.5">{opt.label}</p>
                          <p className="text-[10px] text-zinc-400 mt-0.5">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {tab === 'signin' && resolvedInvite?.invited && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-200">
                  Invited to <span className="font-bold">{resolvedInvite.companyName}</span> as{' '}
                  <span className="font-bold">{resolvedInvite.name}</span> ({resolvedInvite.role}). Enter your email and temporary password to sign in.
                </div>
              )}

              {tab === 'join' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                      {resolvedInvite?.invited || hasEmailInvite
                        ? 'Email invite mode: your role & name are auto-recognized from your account.'
                        : 'Have a personal email invite? Switch to auto-recognize your role.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setHasEmailInvite((prev) => !prev)}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {hasEmailInvite ? 'Joining with open code instead' : 'I already got an email invite'}
                    </button>
                  </div>

                  {resolvedInvite?.invited && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-200">
                      Invite recognized: <span className="font-bold">{resolvedInvite.name}</span> ·{' '}
                      <span className="font-bold">{resolvedInvite.role}</span> at{' '}
                      <span className="font-bold">{resolvedInvite.companyName}</span>. No role selection required.
                    </div>
                  )}

                  <div className={`grid grid-cols-1 ${hasEmailInvite || resolvedInvite?.invited ? '' : 'sm:grid-cols-2'} gap-3.5`}>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        Workspace Invite Code {hasEmailInvite ? '(Optional)' : ''}
                      </label>
                      <input
                        type="text"
                        required={!hasEmailInvite}
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="QST-XXXX-XXXX"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    {!hasEmailInvite && !resolvedInvite?.invited && (
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Your Full Name
                        </label>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your Name (auto-filled if invited)"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    )}
                  </div>

                  {!hasEmailInvite && !resolvedInvite?.invited && (
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                        Select Your Functional Role Track
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {FUNCTIONAL_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setFunctionalRole(opt.value)}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              functionalRole === opt.value
                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10'
                                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 hover:border-zinc-300'
                            }`}
                          >
                            <span className="text-xs font-bold text-zinc-900 dark:text-white block">{opt.value}</span>
                            <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 block mt-0.5">{opt.label}</span>
                            <span className="text-[10px] text-zinc-400 block mt-0.5 leading-snug">{opt.desc}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={4}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 4 characters"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 flex items-start gap-2 text-rose-700 dark:text-rose-400 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] font-semibold text-xs transition-ui flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? (
                  <QuestoLoader size="sm" tone="white" />
                ) : (
                  <>
                    <span>
                      {tab === 'create'
                        ? `Create ${workspaceName.trim() || 'Workspace'} as ${leaderRole}`
                        : tab === 'join'
                        ? resolvedInvite?.invited
                          ? `Accept Invite & Sign In as ${resolvedInvite.role}`
                          : hasEmailInvite
                          ? 'Verify Invite & Enter Workspace'
                          : `Join Workspace as ${functionalRole}`
                        : 'Sign In to Workspace'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="space-y-2.5 pt-1">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800" />
                <span className="mx-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Or 1-click OAuth sign in
                </span>
                <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800" />
              </div>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setErrorMessage('');
                  window.location.href = ApiService.getGoogleAuthUrl(inviteCode || inviteParam || undefined);
                }}
                className="w-full h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-900 dark:text-white font-semibold text-xs transition-ui flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>Continue with Google (CEO, CTO &amp; Team)</span>
              </button>

              {tab !== 'create' && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setErrorMessage('');
                    window.location.href = ApiService.getSlackJoinOAuthUrl(
                      tab === 'join' ? functionalRole : undefined
                    );
                  }}
                  className="w-full h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-900 dark:text-white font-semibold text-xs transition-ui flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#E01E5A" d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zm1.271 0a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z" />
                    <path fill="#36C5F0" d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zm0 1.271a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z" />
                    <path fill="#2EB67D" d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zm-1.27 0a2.528 2.528 0 0 1-2.522 2.521 2.528 2.528 0 0 1-2.521-2.521V2.522A2.528 2.528 0 0 1 15.164 0a2.528 2.528 0 0 1 2.522 2.522v6.312z" />
                    <path fill="#ECB22E" d="M15.164 18.956a2.528 2.528 0 0 1 2.522 2.522A2.528 2.528 0 0 1 15.164 24a2.528 2.528 0 0 1-2.521-2.522v-2.522h2.521zm0-1.27a2.528 2.528 0 0 1-2.521-2.522 2.528 2.528 0 0 1 2.521-2.521h6.314A2.528 2.528 0 0 1 24 15.164a2.528 2.528 0 0 1-2.522 2.522h-6.314z" />
                  </svg>
                  <span>Connect / Join with Slack</span>
                </button>
              )}
              <p className="text-[11px] text-center text-zinc-400">
                Google Sign-In auto-activates invited emails, or lets new users enter a Workspace Code / create a new organization.
              </p>
            </div>
            </>
            )}

            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-500" />
                <span>Real user isolation enabled</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-emerald-500" />
                <span>Zero dummy CTO or member accounts</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="py-4 text-center text-xs text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">
        QuestO Enterprise 2.0 • Real Multi-Tenant Workspace Access
      </footer>
    </div>
  );
};
