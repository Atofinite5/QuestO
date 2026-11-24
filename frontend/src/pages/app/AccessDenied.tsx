import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, Lock, Users, ArrowRight, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface AccessDeniedProps {
  featureTitle?: string;
  requiredRoles?: string[];
  reason?: string;
}

export const AccessDenied: React.FC<AccessDeniedProps> = ({
  featureTitle = 'Restricted Workspace Area',
  requiredRoles = ['CEO', 'CTO', 'TEAM_LEAD'],
  reason = 'This resource contains sensitive organization data or executive approval actions.',
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();

  return (
    <div className="min-h-[75vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-8 shadow-2xl text-center space-y-6 relative overflow-hidden">
        {/* Glow backdrop */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-24 bg-rose-500/10 blur-2xl pointer-events-none rounded-full" />

        <div className="relative">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400 shadow-sm">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 border border-rose-300 dark:border-rose-800 text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300">
            HTTP 403
          </span>
        </div>

        <div>
          <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
            Clearance Insufficient
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
            Your current role <span className="font-mono font-bold text-zinc-900 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">[{user?.role || 'ANONYMOUS'}]</span> does not possess clearance to access <strong className="text-zinc-900 dark:text-zinc-100">{featureTitle}</strong>.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/60 text-left space-y-2 text-xs">
          <div className="flex items-center gap-1.5 text-zinc-500">
            <Lock className="w-3.5 h-3.5 text-zinc-400" />
            <span className="font-semibold text-[11px] uppercase tracking-wider">Required Clearance Level:</span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {requiredRoles.map((role) => (
              <span
                key={role}
                className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 font-mono text-[10px] font-semibold border border-indigo-200 dark:border-indigo-500/20"
              >
                {role}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-zinc-400 pt-1 leading-relaxed">
            {reason}
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/app')}
            className="w-full py-2.5 px-4 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Dashboard</span>
          </button>
        </div>

      </div>
    </div>
  );
};
