import React from 'react';
import { CheckCircle2, AlertTriangle, ShieldAlert, Search, ExternalLink, RefreshCw, GitPullRequest } from 'lucide-react';
import type { WorkVerificationReport } from '../services/api';
import { sanitizeHttpUrl } from '../lib/url';

export const VERIFICATION_META: Record<
  WorkVerificationReport['verdict'],
  { label: string; shortLabel: string; pillClass: string; icon: React.ReactNode }
> = {
  VERIFIED_DONE: {
    label: 'Verified Done',
    shortLabel: 'Verified',
    pillClass: 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-500/30',
    icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  },
  PARTIAL_NEEDS_REVIEW: {
    label: 'Partial / Needs Review',
    shortLabel: 'Needs Review',
    pillClass: 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-500/30',
    icon: <AlertTriangle className="w-3 h-3 shrink-0" />,
  },
  FAILED_QUALITY: {
    label: 'Quality / CI Failed',
    shortLabel: 'Quality Fail',
    pillClass: 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-500/30',
    icon: <ShieldAlert className="w-3 h-3 shrink-0" />,
  },
  UNVERIFIED: {
    label: 'Unverified (No PR Proof)',
    shortLabel: 'Unverified',
    pillClass: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200/90 dark:border-zinc-700',
    icon: <Search className="w-3 h-3 shrink-0" />,
  },
};

export const VerificationPill: React.FC<{
  report?: WorkVerificationReport;
  compact?: boolean;
}> = ({ report, compact = false }) => {
  if (!report) return null;
  const meta = VERIFICATION_META[report.verdict];
  return (
    <span
      title={report.findings?.[0] || meta.label}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.pillClass}`}
    >
      {meta.icon}
      <span>{compact ? meta.shortLabel : meta.label}</span>
      {report.codeQualityScore > 0 && (
        <span className="font-mono opacity-80">· {report.codeQualityScore}/100</span>
      )}
    </span>
  );
};

export const VerificationAuditCard: React.FC<{
  title?: string;
  report?: WorkVerificationReport;
  isVerifying?: boolean;
  onVerify: (prUrl?: string) => void;
  allowPrInput?: boolean;
}> = ({ title = 'Independent Work & Code Quality Check', report, isVerifying = false, onVerify, allowPrInput = false }) => {
  const [prInput, setPrInput] = React.useState('');
  const meta = report ? VERIFICATION_META[report.verdict] : null;

  const checkChips: Array<{ label: string; ok: boolean; warn?: boolean }> = report
    ? [
        { label: 'PR Linked', ok: report.checks.prLinked },
        { label: 'Merged', ok: report.checks.prMerged },
        { label: `CI: ${report.checks.ciPassed}`, ok: report.checks.ciPassed === 'pass', warn: report.checks.ciPassed === 'pending' },
        { label: 'Peer Approved', ok: report.checks.peerApproved },
        { label: 'Tests', ok: report.checks.testsIncluded },
        { label: 'Clean Diff', ok: report.checks.cleanDiff },
      ]
    : [];

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            {title}
          </span>
          {report && meta && <VerificationPill report={report} />}
        </div>

        <button
          type="button"
          onClick={() => onVerify(prInput.trim() || undefined)}
          disabled={isVerifying}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-[10.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isVerifying ? 'animate-spin' : ''}`} />
          <span>{isVerifying ? 'Verifying...' : report ? 'Re-Verify PR & Quality' : 'Verify Work'}</span>
        </button>
      </div>

      {allowPrInput && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <GitPullRequest className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={prInput}
              onChange={(e) => setPrInput(e.target.value)}
              placeholder="Optional: paste PR URL or #number (e.g. #14 or https://github.com/.../pull/14)"
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-[11px] outline-none focus:border-indigo-400"
            />
          </div>
        </div>
      )}

      {report ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <div className="flex items-center gap-3 tabular-nums">
              <span>
                Delivery Proof: <strong className="text-zinc-900 dark:text-white">{report.score}%</strong>
              </span>
              <span>
                Code Quality: <strong className="text-zinc-900 dark:text-white">{report.codeQualityScore}/100</strong>
              </span>
              {typeof report.requirementMatchPct === 'number' && (
                <span>
                  Scope Match: <strong className="text-zinc-900 dark:text-white">{report.requirementMatchPct}%</strong>
                </span>
              )}
            </div>
            {sanitizeHttpUrl(report.prUrl) && (
              <a
                href={sanitizeHttpUrl(report.prUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
              >
                <span>{report.linkedPrId || 'View PR'}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {checkChips.map((chip) => (
              <span
                key={chip.label}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                  chip.ok
                    ? 'bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-500/20'
                    : chip.warn
                    ? 'bg-amber-50/70 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-500/20'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200/70 dark:border-zinc-700'
                }`}
              >
                {chip.ok ? '✓' : chip.warn ? '◔' : '✕'} {chip.label}
              </span>
            ))}
          </div>

          {report.aiSummary && (
            <p className="text-[11.5px] text-zinc-700 dark:text-zinc-200 bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800 rounded-xl px-3 py-2 leading-relaxed">
              {report.aiSummary}
            </p>
          )}

          {report.findings.length > 0 && (
            <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-300 list-disc pl-4">
              {report.findings.map((f, idx) => (
                <li key={idx}>{f}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-[11px] text-zinc-400">
          Not independently verified yet. Click <strong>Verify Work</strong> to inspect GitHub PR checks, reviews, diff hygiene, and AI quality score.
        </p>
      )}
    </div>
  );
};
