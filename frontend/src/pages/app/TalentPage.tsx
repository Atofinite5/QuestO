/**
 * Questo — Talent Acquisition Pipeline
 * Design: Salesforce CRM Deal Board × Greenhouse ATS × Lever
 * Column-stage funnel, conversion metrics, time-in-stage, offer velocity
 */
import React, { useState, useEffect } from 'react';
import confetti from 'canvas-confetti';
import {
  UserPlus, Search, Mail, Phone, Briefcase, Award,
  TrendingUp, Clock, CheckCircle2, XCircle, ChevronRight,
  Users, Target, ArrowUpRight, LayoutGrid, List, ExternalLink,
  Filter, MoreHorizontal, Star, AlertCircle, Sparkles
} from 'lucide-react';
import { ApiService, ApplicantItem, CandidateScreeningResult } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { PERMISSIONS } from '../../lib/permissions';

/* ─── types ──────────────────────────────────────────────── */
type Stage = 'Pending' | 'Selected' | 'Rejected';
type ViewMode = 'pipeline' | 'table';

/* ─── Metric strip ────────────────────────────────────────── */
const MetricChip: React.FC<{ label: string; value: string | number; sub?: string; accent?: string }> = ({
  label, value, sub, accent = 'text-indigo-600 dark:text-indigo-400'
}) => (
  <div className="flex flex-col px-5 py-3.5 border-r border-zinc-200 dark:border-zinc-800 last:border-0">
    <span className="text-[10px] font-semibold uppercase tracking-widest text-zinc-400 mb-0.5">{label}</span>
    <span className={`text-2xl font-bold tabular-nums ${accent}`}>{value}</span>
    {sub && <span className="text-[11px] text-zinc-400 mt-0.5">{sub}</span>}
  </div>
);

/* ─── Stage column header ─────────────────────────────────── */
const StageHeader: React.FC<{
  label: string; count: number; conv?: string;
  accent: string; dotColor: string;
}> = ({ label, count, conv, accent, dotColor }) => (
  <div className={`px-4 py-3 border-b ${accent} flex items-center justify-between`}>
    <div className="flex items-center gap-2">
      <span className={`w-2 h-2 rounded-full ${dotColor}`} />
      <span className="text-xs font-bold uppercase tracking-widest text-zinc-600 dark:text-zinc-400">{label}</span>
    </div>
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-full">{count}</span>
      {conv && <span className="text-[10px] text-zinc-400">{conv}</span>}
    </div>
  </div>
);

/* ─── Candidate card ─────────────────────────────────────── */
const CandidateCard: React.FC<{
  applicant: ApplicantItem;
  onClick: () => void;
}> = ({ applicant, onClick }) => {
  const initials = applicant.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const daysAgo = Math.floor((Date.now() - new Date(applicant.timestamp).getTime()) / 86400000);

  return (
    <div
      onClick={onClick}
      className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:border-indigo-300 dark:hover:border-indigo-500/50 transition-all cursor-pointer hover:shadow-sm group p-4 space-y-3"
    >
      {/* Avatar + Name */}
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 leading-tight truncate">{applicant.name}</p>
          <p className="text-xs text-zinc-400 truncate">{applicant.email}</p>
        </div>
        <ChevronRight className="w-4 h-4 text-zinc-200 dark:text-zinc-700 group-hover:text-indigo-500 transition-colors mt-0.5" />
      </div>

      {/* Role */}
      <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
        <Briefcase className="w-3.5 h-3.5" />
        <span className="truncate">{applicant.role}</span>
      </div>

      {/* Skills */}
      <div className="flex flex-wrap gap-1">
        {applicant.skills.split(',').slice(0, 3).map(s => (
          <span key={s} className="px-2 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 rounded text-[10px] font-medium">
            {s.trim()}
          </span>
        ))}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between pt-1 border-t border-zinc-100 dark:border-zinc-800">
        <div className="flex items-center gap-1 text-[11px] text-zinc-400">
          <Clock className="w-3 h-3" />
          <span>{daysAgo === 0 ? 'Today' : `${daysAgo}d ago`}</span>
        </div>
        {applicant.resumeUrl && (
          <a
            href={applicant.resumeUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            className="flex items-center gap-1 text-[11px] text-indigo-500 hover:text-indigo-700"
          >
            <ExternalLink className="w-3 h-3" />
            Resume
          </a>
        )}
      </div>
    </div>
  );
};

/* ─── Main Component ─────────────────────────────────────── */
export const TalentPage: React.FC = () => {
  const { user } = useAuth();
  const canDecide = PERMISSIONS.canMakeHiringDecisions(user?.role);

  const [applicants, setApplicants] = useState<ApplicantItem[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('pipeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedApplicant, setSelectedApplicant] = useState<ApplicantItem | null>(null);
  const [feedbackNote, setFeedbackNote] = useState('');
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [roleFilter, setRoleFilter] = useState('All');
  const [screeningResult, setScreeningResult] = useState<CandidateScreeningResult | null>(null);
  const [screeningLoading, setScreeningLoading] = useState(false);

  const handleScreenCandidate = async () => {
    if (!selectedApplicant) return;
    setScreeningLoading(true);
    const res = await ApiService.screenCandidate({
      name: selectedApplicant.name,
      role: selectedApplicant.role,
      skills: selectedApplicant.skills,
    });
    setScreeningResult(res);
    setScreeningLoading(false);
  };

  const [form, setForm] = useState({
    name: '', email: '',
    role: 'AI Systems Engineering Intern',
    skills: 'PyTorch, LangChain, n8n',
    resumeUrl: ''
  });

  useEffect(() => { load(); }, []);

  const load = async () => {
    setApplicants(await ApiService.getApplicants());
  };

  const handleDecision = async (decision: 'Selected' | 'Rejected' | 'Pending') => {
    if (!selectedApplicant) return;
    setDecisionLoading(true);
    await ApiService.decideApplicant(selectedApplicant.appId, decision, feedbackNote);
    if (decision === 'Selected') confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    setSelectedApplicant(null); setFeedbackNote(''); await load();
    setDecisionLoading(false);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.email) return;
    await ApiService.submitApplication(form);
    setShowAddModal(false);
    setForm({ name: '', email: '', role: 'AI Systems Engineering Intern', skills: 'PyTorch, LangChain, n8n', resumeUrl: '' });
    await load();
  };

  const roles = ['All', ...Array.from(new Set(applicants.map(a => a.role)))];

  const filtered = applicants.filter(a => {
    const q = searchQuery.toLowerCase();
    const matchSearch = !q || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q) || a.role.toLowerCase().includes(q);
    const matchRole = roleFilter === 'All' || a.role === roleFilter;
    return matchSearch && matchRole;
  });

  const pipeline = {
    pending: filtered.filter(a => a.decision === 'Pending'),
    selected: filtered.filter(a => a.decision === 'Selected'),
    rejected: filtered.filter(a => a.decision === 'Rejected'),
  };

  const total = applicants.length;
  const conversion = total ? Math.round((pipeline.selected.length / total) * 100) : 0;
  const avgDaysInPipeline = 4; // simulated

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-zinc-50/50 dark:bg-zinc-950">

      {/* ── Page header ── */}
      <div className="px-6 pt-6 pb-4 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-xs font-semibold uppercase tracking-widest text-zinc-400">People</span>
              <span className="text-zinc-300 dark:text-zinc-700">›</span>
              <span className="text-xs font-semibold uppercase tracking-widest text-indigo-500">Talent Acquisition</span>
            </div>
            <h1 className="text-xl font-bold text-zinc-900 dark:text-white">Candidate Pipeline</h1>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex border border-zinc-200 dark:border-zinc-700 rounded-lg overflow-hidden">
              <button onClick={() => setViewMode('pipeline')} className={`px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors ${viewMode === 'pipeline' ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}>
                <LayoutGrid className="w-3.5 h-3.5" /> Pipeline
              </button>
              <button onClick={() => setViewMode('table')} className={`px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 transition-colors ${viewMode === 'table' ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900' : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'}`}>
                <List className="w-3.5 h-3.5" /> Table
              </button>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              Add Candidate
            </button>
          </div>
        </div>

        {/* Metric strip */}
        <div className="flex overflow-x-auto -mx-6 px-6 border border-zinc-200 dark:border-zinc-800 rounded-xl bg-zinc-50 dark:bg-zinc-800/30">
          <MetricChip label="Total Candidates" value={total} sub="in pipeline" />
          <MetricChip label="Active Review" value={pipeline.pending.length} sub="awaiting decision" accent="text-amber-600 dark:text-amber-400" />
          <MetricChip label="Hired" value={pipeline.selected.length} sub="offers extended" accent="text-emerald-600 dark:text-emerald-400" />
          <MetricChip label="Conversion Rate" value={`${conversion}%`} sub="pending → hired" accent="text-indigo-600 dark:text-indigo-400" />
          <MetricChip label="Avg. Time to Decision" value={`${avgDaysInPipeline}d`} sub="pipeline velocity" accent="text-violet-600 dark:text-violet-400" />
        </div>
      </div>

      {/* ── Toolbar ── */}
      <div className="px-6 py-3 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search candidates, skills, or roles…"
            className="w-full pl-9 pr-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-zinc-400" />
          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
            className="text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-zinc-700 dark:text-zinc-300"
          >
            {roles.map(r => <option key={r}>{r}</option>)}
          </select>
        </div>
      </div>

      {/* ── Pipeline Board ── */}
      <div className="flex-1 overflow-auto p-6">
        {viewMode === 'pipeline' ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 h-full">
            {/* Under Review */}
            <div className="flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white/50 dark:bg-zinc-900/50">
              <StageHeader
                label="Under Review"
                count={pipeline.pending.length}
                conv={`≈ ${avgDaysInPipeline}d avg`}
                accent="border-amber-200 dark:border-amber-500/20 bg-amber-50/50 dark:bg-amber-500/5"
                dotColor="bg-amber-400"
              />
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {pipeline.pending.map(a => (
                  <CandidateCard key={a.appId} applicant={a} onClick={() => setSelectedApplicant(a)} />
                ))}
                {pipeline.pending.length === 0 && (
                  <div className="py-10 text-center text-sm text-zinc-400 flex flex-col items-center gap-2">
                    <Users className="w-6 h-6 opacity-30" />
                    No candidates under review
                  </div>
                )}
              </div>
            </div>

            {/* Hired */}
            <div className="flex flex-col rounded-xl border border-emerald-200 dark:border-emerald-500/20 overflow-hidden bg-white/50 dark:bg-zinc-900/50">
              <StageHeader
                label="Offer Extended"
                count={pipeline.selected.length}
                conv={`${conversion}% conv.`}
                accent="border-emerald-200 dark:border-emerald-500/20 bg-emerald-50/50 dark:bg-emerald-500/5"
                dotColor="bg-emerald-400"
              />
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {pipeline.selected.map(a => (
                  <CandidateCard key={a.appId} applicant={a} onClick={() => setSelectedApplicant(a)} />
                ))}
                {pipeline.selected.length === 0 && (
                  <div className="py-10 text-center text-sm text-zinc-400 flex flex-col items-center gap-2">
                    <Award className="w-6 h-6 opacity-30" />
                    No offers extended yet
                  </div>
                )}
              </div>
            </div>

            {/* Rejected */}
            <div className="flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white/50 dark:bg-zinc-900/50">
              <StageHeader
                label="Not Progressed"
                count={pipeline.rejected.length}
                accent="border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/20"
                dotColor="bg-zinc-400"
              />
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {pipeline.rejected.map(a => (
                  <CandidateCard key={a.appId} applicant={a} onClick={() => setSelectedApplicant(a)} />
                ))}
                {pipeline.rejected.length === 0 && (
                  <div className="py-10 text-center text-sm text-zinc-400 flex flex-col items-center gap-2">
                    <CheckCircle2 className="w-6 h-6 opacity-30" />
                    No archived candidates
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ── Table view ── */
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40">
                  {['Candidate', 'Role', 'Skills', 'Applied', 'Status', 'Actions'].map(h => (
                    <th key={h} className="text-left px-5 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(a => {
                  const daysAgo = Math.floor((Date.now() - new Date(a.timestamp).getTime()) / 86400000);
                  return (
                    <tr key={a.appId} className="border-b border-zinc-50 dark:border-zinc-800/50 hover:bg-zinc-50 dark:hover:bg-zinc-800/30 cursor-pointer" onClick={() => setSelectedApplicant(a)}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-xs font-bold shrink-0">
                            {a.name.split(' ').map(n => n[0]).join('')}
                          </div>
                          <div>
                            <p className="font-semibold text-zinc-800 dark:text-zinc-200">{a.name}</p>
                            <p className="text-xs text-zinc-400">{a.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-sm text-zinc-600 dark:text-zinc-400 max-w-[160px]"><span className="truncate block">{a.role}</span></td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap gap-1">
                          {a.skills.split(',').slice(0, 2).map(s => (
                            <span key={s} className="px-1.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 rounded text-[10px]">{s.trim()}</span>
                          ))}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-400 tabular-nums">{daysAgo === 0 ? 'Today' : `${daysAgo}d ago`}</td>
                      <td className="px-5 py-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ${a.decision === 'Selected' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20' : a.decision === 'Rejected' ? 'bg-zinc-100 text-zinc-500 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700' : 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20'}`}>
                          {a.decision === 'Selected' ? 'Hired' : a.decision === 'Rejected' ? 'Archived' : 'In Review'}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <button type="button" className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
                          Review <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-zinc-400">No candidates match your search.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Candidate Detail & Decision Modal ── */}
      {selectedApplicant && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-700 shadow-2xl w-full max-w-lg">
            <div className="p-6 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-4 mb-3">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-xl font-bold">
                  {selectedApplicant.name.split(' ').map(n => n[0]).join('')}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-zinc-900 dark:text-white">{selectedApplicant.name}</h3>
                  <p className="text-sm text-zinc-500">{selectedApplicant.email}</p>
                  <p className="text-xs text-zinc-400 mt-0.5">{selectedApplicant.role}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {selectedApplicant.skills.split(',').map(s => (
                  <span key={s} className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-md text-xs font-medium ring-1 ring-indigo-100 dark:ring-indigo-500/20">
                    {s.trim()}
                  </span>
                ))}
              </div>

              {selectedApplicant.feedback && (
                <div className="mt-3 p-3 bg-zinc-50 dark:bg-zinc-800 rounded-lg text-xs text-zinc-500 italic">
                  "{selectedApplicant.feedback}"
                </div>
              )}

              {/* Candidate Rubric & Interview Generator */}
              <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                <button
                  type="button"
                  onClick={handleScreenCandidate}
                  disabled={screeningLoading}
                  className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/20 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{screeningLoading ? 'Evaluating Rubric...' : 'Evaluate Fit & Generate Interview Questions'}</span>
                </button>

                {screeningResult && (
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-zinc-900 dark:text-white">{screeningResult.recommendation}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono font-bold text-[11px]">
                        {screeningResult.fitScore}/100 Fit
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{screeningResult.summary}</p>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-zinc-400">Tailored Technical Questions:</span>
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-700 dark:text-zinc-300 mt-1">
                        {screeningResult.interviewQuestions.map((q, i) => (
                          <li key={i}>{q}</li>
                        ))}
                      </ol>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {selectedApplicant.decision === 'Pending' && (
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">Interview Notes / Decision Rationale</label>
                  <textarea
                    value={feedbackNote}
                    onChange={e => setFeedbackNote(e.target.value)}
                    placeholder="Strengths, areas of concern, fit assessment…"
                    rows={3}
                    className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>
                {canDecide ? (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => handleDecision('Selected')}
                      disabled={decisionLoading}
                      className="flex items-center justify-center gap-2 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Extend Offer
                    </button>
                    <button
                      onClick={() => handleDecision('Rejected')}
                      disabled={decisionLoading}
                      className="flex items-center justify-center gap-2 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      Archive
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl text-xs text-amber-700 dark:text-amber-400">
                      <span className="font-semibold block">Team Lead / Reviewer Mode</span>
                      <span>Hiring offer extensions and archive actions are gated to CEO and CTO clearance.</span>
                    </div>
                    <button
                      onClick={() => handleDecision('Pending')}
                      disabled={decisionLoading}
                      className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors"
                    >
                      Save Evaluation Notes
                    </button>
                  </div>
                )}
              </div>
            )}

            {selectedApplicant.decision !== 'Pending' && (
              <div className="p-6">
                <div className={`p-4 rounded-xl text-center ${selectedApplicant.decision === 'Selected' ? 'bg-emerald-50 dark:bg-emerald-500/10' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
                  {selectedApplicant.decision === 'Selected' ? (
                    <><CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-2" /><p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Offer Extended</p></>
                  ) : (
                    <><XCircle className="w-6 h-6 text-zinc-400 mx-auto mb-2" /><p className="text-sm font-semibold text-zinc-500">Not Progressed</p></>
                  )}
                </div>
              </div>
            )}

            <div className="px-6 pb-5">
              <button type="button" onClick={() => { setSelectedApplicant(null); setFeedbackNote(''); setScreeningResult(null); }} className="w-full text-sm text-zinc-400 hover:text-zinc-600 transition-colors">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add Candidate Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-700 shadow-2xl w-full max-w-md">
            <div className="p-6 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">Add New Candidate</h3>
              <p className="text-xs text-zinc-400 mt-0.5">Enter candidate details to open their pipeline record</p>
            </div>
            <form onSubmit={handleAdd} className="p-6 space-y-4">
              {[
                { label: 'Full Name', key: 'name', placeholder: 'Jane Smith', type: 'text' },
                { label: 'Email Address', key: 'email', placeholder: 'jane@email.com', type: 'email' },
                { label: 'Resume URL', key: 'resumeUrl', placeholder: 'https://drive.google.com/…', type: 'url' },
              ].map(({ label, key, placeholder, type }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">{label}</label>
                  <input
                    type={type}
                    value={(form as any)[key]}
                    onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              ))}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">Role Applied For</label>
                <select
                  value={form.role}
                  onChange={e => setForm(f => ({ ...f, role: e.target.value }))}
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {['AI Systems Engineering Intern', 'Full-Stack Engineering Intern', 'Data & Infrastructure Intern', 'Product Design Intern'].map(r => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">Key Skills</label>
                <input
                  value={form.skills}
                  onChange={e => setForm(f => ({ ...f, skills: e.target.value }))}
                  placeholder="PyTorch, React, n8n…"
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="submit" className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl transition-colors">
                  Add to Pipeline
                </button>
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 text-sm text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
