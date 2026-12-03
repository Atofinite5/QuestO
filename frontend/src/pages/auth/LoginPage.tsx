import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Sparkles, ShieldCheck, Zap, Lock,
  ArrowRight, Sun, Moon, AlertCircle, CheckCircle2,
  Building2, Users, Cpu, ShieldAlert, KeyRound, Check
} from 'lucide-react';
import { useAuth, DevAccount, DEV_ACCOUNTS } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { login, loginAsDevUser, devAccounts } = useAuth();
  const { darkMode, toggleTheme } = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState<'All' | 'Platform Admin' | 'Tenant Leadership' | 'Engineering' | 'External Tenant'>('All');
  const [loggingInEmail, setLoggingInEmail] = useState<string | null>(null);

  const categories = [
    { id: 'All', label: 'All Accounts', count: devAccounts.length },
    { id: 'Platform Admin', label: 'Platform Admin', count: devAccounts.filter(a => a.category === 'Platform Admin').length },
    { id: 'Tenant Leadership', label: 'Tenant Leadership', count: devAccounts.filter(a => a.category === 'Tenant Leadership').length },
    { id: 'Engineering', label: 'Engineering Team', count: devAccounts.filter(a => a.category === 'Engineering').length },
    { id: 'External Tenant', label: 'External Tenant B', count: devAccounts.filter(a => a.category === 'External Tenant').length },
  ].filter(c => c.id === 'All' || c.count > 0);

  const filteredAccounts = activeCategory === 'All'
    ? devAccounts
    : devAccounts.filter(a => a.category === activeCategory);

  const handleDevClick = async (account: DevAccount) => {
    setErrorMessage('');
    setLoggingInEmail(account.email);
    setIsLoading(true);

    try {
      const res = await loginAsDevUser(account);
      if (res.success) {
        navigate('/app');
      } else {
        setErrorMessage(res.message);
      }
    } catch {
      setErrorMessage('Could not log in as test account.');
    } finally {
      setIsLoading(false);
      setLoggingInEmail(null);
    }
  };

  const handleManualLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    const res = await login(email, password);
    setIsLoading(false);

    if (res.success) {
      navigate('/app');
    } else {
      setErrorMessage(res.message);
    }
  };

  const getRoleBadgeStyle = (role: string) => {
    switch (role) {
      case 'SUPER_ADMIN':
        return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
      case 'CEO':
        return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
      case 'CTO':
        return 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20';
      case 'TEAM_LEAD':
        return 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20';
      case 'ENGINEER':
        return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
      case 'INTERN':
        return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
      case 'TRIAL_CANDIDATE':
        return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
      default:
        return 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20';
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col justify-between">
      
      {/* Top Bar with Back Link, Environment Pill & Theme Toggle */}
      <header className="h-16 px-6 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-950/70 backdrop-blur-md sticky top-0 z-30">
        <Link
          to="/"
          className="flex items-center gap-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Landing Page</span>
        </Link>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-mono font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>Dev Testing Mode Active</span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto py-8 px-4 sm:px-6 lg:px-8">
        
        {/* Banner */}
        <div className="mb-8 p-4 rounded-2xl bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-amber-500/10 border border-indigo-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-xl bg-indigo-600 text-white shrink-0">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                Development & Testing Authentication Portal
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Every administrator and tenant account is pre-provisioned below. Click any card to instantly log into their dashboard interface.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 font-mono font-semibold shrink-0">
            <span>{devAccounts.length} {devAccounts.length === 1 ? 'Profile' : 'Profiles'} Ready</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Left Column: Pre-Provisioned Accounts (8 cols) */}
          <section className="lg:col-span-7 xl:col-span-8 space-y-4">
            
            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 ${
                    activeCategory === cat.id
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                      : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono ${
                    activeCategory === cat.id
                      ? 'bg-zinc-800 text-zinc-300 dark:bg-zinc-200 dark:text-zinc-800'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                  }`}>
                    {cat.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Accounts List / Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredAccounts.map((account) => {
                const isLoggingIn = loggingInEmail === account.email;

                return (
                  <div
                    key={account.id}
                    onClick={() => !isLoading && handleDevClick(account)}
                    className="group relative p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-500/50 dark:hover:border-indigo-500/50 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-3 text-left overflow-hidden"
                  >
                    {/* Top Accent line */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${account.avatarColor} flex items-center justify-center text-white text-xs font-bold shadow-xs shrink-0`}>
                          {account.name.split(' ').map(p => p[0]).join('').slice(0, 2)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-zinc-950 dark:text-white truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {account.name}
                          </h3>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
                            {account.email}
                          </p>
                        </div>
                      </div>

                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase tracking-wider border shrink-0 ${getRoleBadgeStyle(account.role)}`}>
                        {account.role.replace('_', ' ')}
                      </span>
                    </div>

                    {/* Description */}
                    <div>
                      <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200 mb-1">
                        {account.roleTitle}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed line-clamp-2">
                        {account.description}
                      </p>
                    </div>

                    {/* Bottom Metadata & Action */}
                    <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{account.companyName}</span>
                      </div>

                      <button
                        type="button"
                        disabled={isLoading}
                        className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 dark:hover:text-white text-zinc-700 dark:text-zinc-300 text-[11px] font-semibold flex items-center gap-1 transition-colors shrink-0 group-hover:bg-indigo-600 group-hover:text-white"
                      >
                        {isLoggingIn ? (
                          <>
                            <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                            <span>Entering...</span>
                          </>
                        ) : (
                          <>
                            <span>Login</span>
                            <ArrowRight className="w-3 h-3" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

          </section>

          {/* Right Column: Standard Auth / Custom Credentials (4 cols) */}
          <aside className="lg:col-span-5 xl:col-span-4 space-y-6">
            
            {/* Branding Card */}
            <div className="p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xl space-y-5">
              
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="inline-block font-sans font-black text-xl leading-none tracking-[-0.03em] px-2.5 py-1 rounded-xl bg-gradient-to-r from-indigo-50 via-violet-50 to-cyan-50 dark:from-indigo-500/15 dark:via-violet-500/15 dark:to-cyan-500/15 ring-1 ring-indigo-200/70 dark:ring-indigo-500/30 text-zinc-950 dark:text-white">
                    Quest<span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 bg-clip-text text-transparent">O</span>
                  </span>
                  <span className="block mt-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                    Workspace Authorization
                  </span>
                </div>
              </div>

              <div className="border-t border-zinc-100 dark:border-zinc-800 pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
                  Manual Sign In
                </h3>

                <form onSubmit={handleManualLogin} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. cto@questo.app"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Password
                      </label>
                      <span className="text-[10px] text-zinc-400">Use emailed temporary or personal password</span>
                    </div>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow"
                    />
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
                    className="w-full py-2.5 px-4 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-medium text-xs hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-xs disabled:opacity-50"
                  >
                    {isLoading && !loggingInEmail ? (
                      <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Enter Workspace</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>

              {/* Security Details */}
              <div className="space-y-2.5 pt-3 border-t border-zinc-100 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>Company-scoped RLS policies</span>
                </div>
                <div className="flex items-center gap-2">
                  <Cpu className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span>Questo Sentinel Agent connected</span>
                </div>
                <div className="flex items-center gap-2">
                  <Building2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>Multi-tenant isolation active</span>
                </div>
              </div>

            </div>

          </aside>

        </div>

      </main>

      {/* Footer */}
      <footer className="py-4 text-center text-xs text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">
        Questo Enterprise 2.0 • Development Workspace • Authorized Personnel Only
      </footer>

    </div>
  );
};
