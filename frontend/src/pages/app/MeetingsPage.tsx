import React, { useState, useEffect, useMemo } from 'react';
import {
  Video, Calendar, Users, Copy, Check, Sparkles, Lock, ShieldCheck, Mail, UserPlus, AlertCircle, ChevronDown, GitPullRequest, AlertTriangle, Zap, Search, Globe, Plus, Pencil, X
} from 'lucide-react';
import { MeetingItem, TaskItem } from '../../types';
import { ApiService, GitHubPrItem, InternEodItem, MeetingNotesCapabilities, WorkspaceTeamGroup } from '../../services/api';
import { MeetingNotesPanel } from '../../components/MeetingNotesPanel';
import { useAuth } from '../../contexts/AuthContext';
import { PERMISSIONS } from '../../lib/permissions';
import { sanitizeHttpUrl } from '../../lib/url';
import { PageHeader } from '../../components/ui/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { DatePicker } from '../../components/ui/DatePicker';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { QuestoLoader } from '../../components/ui/Loading';

function buildGoogleCalendarUrl(m: MeetingItem): string {
  const safeCalUrl = sanitizeHttpUrl(m.calendarEventUrl);
  if (safeCalUrl) return safeCalUrl;
  const normalized = (m.scheduledAt || '').includes('T') ? m.scheduledAt : (m.scheduledAt || '').replace(' ', 'T');
  const start = new Date(normalized);
  const safeStart = Number.isNaN(start.getTime()) ? new Date(Date.now() + 3600_000) : start;
  const safeEnd = new Date(safeStart.getTime() + (m.duration || 30) * 60_000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const safeLink = sanitizeHttpUrl(m.meetLink) || '';
  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', m.title);
  url.searchParams.set('dates', `${fmt(safeStart)}/${fmt(safeEnd)}`);
  url.searchParams.set('location', safeLink);
  url.searchParams.set('details', `${(m.agenda || []).join('\n')}\n\nJoin Video Call: ${safeLink}`);
  return url.toString();
}

export const MeetingsPage: React.FC = () => {
  const { user } = useAuth();
  const isExecutive = PERMISSIONS.isExecutiveHierarchy(user);

  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [directory, setDirectory] = useState<Array<{ name: string; email: string; role: string }>>([]);
  const [trackedPrs, setTrackedPrs] = useState<GitHubPrItem[]>([]);
  const [trackedTasks, setTrackedTasks] = useState<TaskItem[]>([]);
  const [recentEods, setRecentEods] = useState<InternEodItem[]>([]);
  const [noteCaps, setNoteCaps] = useState<MeetingNotesCapabilities | null>(null);
  const [buildingAgenda, setBuildingAgenda] = useState(false);
  const [agendaNotice, setAgendaNotice] = useState<string | null>(null);
  const [allowMemberMeetings, setAllowMemberMeetings] = useState(false);
  const [isUpdatingPolicy, setIsUpdatingPolicy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [workspaceDomain, setWorkspaceDomain] = useState('questo.sbs');
  const [workspaceTeams, setWorkspaceTeams] = useState<WorkspaceTeamGroup[]>([]);
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [activeTeamId, setActiveTeamId] = useState<string>('ALL');
  const [inviteMode, setInviteMode] = useState<'team' | 'guest'>('team');
  const [guestEmails, setGuestEmails] = useState<string[]>([]);
  const [guestInput, setGuestInput] = useState('');
  const [addToOrganizerCalendar, setAddToOrganizerCalendar] = useState(false);
  const [preferredProvider, setPreferredProvider] = useState<'questo' | 'msteams' | 'google-meet'>('questo');
  const [customMeetLink, setCustomMeetLink] = useState('');
  const [showNewTeamForm, setShowNewTeamForm] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);

  // Inline topic rename state
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Per-card direct email invite state (internal member or external guest)
  const [inviteTargetByMeeting, setInviteTargetByMeeting] = useState<Record<string, string>>({});
  const [cardGuestMode, setCardGuestMode] = useState<Record<string, boolean>>({});
  const [cardGuestEmail, setCardGuestEmail] = useState<Record<string, string>>({});
  const [sendingCardInvite, setSendingCardInvite] = useState<string | null>(null);
  const [cardInviteNotice, setCardInviteNotice] = useState<Record<string, string>>({});

  // Form state
  const [title, setTitle] = useState('1-on-1 Sync & Blocker Resolution');
  const [agendaNotes, setAgendaNotes] = useState('');
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [debouncedMemberSearch, setDebouncedMemberSearch] = useState('');
  const [meetingType, setMeetingType] = useState<MeetingItem['type']>('1-on-1 Mentorship');
  const [meetingDate, setMeetingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [meetingTime, setMeetingTime] = useState('14:30');
  const [duration, setDuration] = useState(30);
  const [isScheduling, setIsScheduling] = useState(false);
  const [lastScheduled, setLastScheduled] = useState<
    (MeetingItem & { emailInvites?: { sent: boolean; from?: string; to?: string[]; error?: string }; guestEmails?: string[] }) | null
  >(null);

  const loadAll = async () => {
    const [mtgs, policyData, tsks, eods, ghMetrics, teamData] = await Promise.all([
      ApiService.getMeetings(),
      ApiService.getMeetingPolicy(),
      ApiService.getTasks(),
      ApiService.getRecentEods(),
      ApiService.getGitHubMetrics().catch(() => null),
      ApiService.getWorkspaceTeams(user?.companyId).catch(() => ({ domain: 'questo.sbs', teams: [] })),
    ]);
    setMeetings(mtgs);
    setAllowMemberMeetings(policyData.policy.allowMemberMeetings);
    setDirectory(policyData.directory);
    setTrackedTasks(tsks);
    setRecentEods(eods);
    setTrackedPrs(Array.isArray(ghMetrics?.pullRequests) ? ghMetrics.pullRequests : []);
    setWorkspaceTeams(teamData.teams);
    if (teamData.domain) setWorkspaceDomain(teamData.domain);
    const caps = await ApiService.getMeetingNotesCapabilities();
    setNoteCaps(caps.ok && caps.data?.canManage ? caps.data : null);
  };

  /** Fills the agenda from what is open right now: blockers, carried-over quests, overdue work, who is away. */
  const buildAgendaFromOpenWork = async () => {
    setBuildingAgenda(true);
    setAgendaNotice(null);
    const res = await ApiService.getMeetingAgenda({ attendees: selectedEmails, durationMinutes: duration, date: meetingDate });
    setBuildingAgenda(false);
    if (!res.ok || !res.data) {
      setAgendaNotice(res.message || 'Could not build the agenda.');
      return;
    }
    if (res.data.agenda.items.length === 0) {
      setAgendaNotice('Nothing is open: no blockers, overdue quests or carried-over actions.');
      return;
    }
    setAgendaNotes(res.data.agenda.lines.join('\n'));
  };

  useEffect(() => {
    loadAll();
  }, [user?.companyId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedMemberSearch(memberSearch);
    }, 500);
    return () => clearTimeout(timer);
  }, [memberSearch]);

  const isSearchingMembers = memberSearch.trim() !== debouncedMemberSearch.trim();

  // Only platform members matching hierarchy rule can be invited:
  // Executives can invite anyone; functional members can NEVER invite Leadership.
  const eligibleInvitees = useMemo(() => {
    const myEmail = (user?.email || '').toLowerCase();
    return directory.filter((member) => {
      if (member.email.toLowerCase() === myEmail) return false;
      if (!isExecutive && PERMISSIONS.isExecutiveHierarchy(member.role as any)) return false;
      return true;
    });
  }, [directory, isExecutive, user?.email]);

  const activeTeamMembers = useMemo(() => {
    if (activeTeamId === 'ALL') return eligibleInvitees;
    const team = workspaceTeams.find((t) => t.teamId === activeTeamId);
    if (!team) return eligibleInvitees;
    const teamEmailSet = new Set(team.memberEmails.map((e) => e.toLowerCase()));
    return eligibleInvitees.filter((m) => teamEmailSet.has(m.email.toLowerCase()));
  }, [activeTeamId, workspaceTeams, eligibleInvitees]);

  const filteredInvitees = useMemo(() => {
    const q = debouncedMemberSearch.trim().toLowerCase();
    if (!q) return activeTeamMembers;
    return activeTeamMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [activeTeamMembers, debouncedMemberSearch]);

  const toggleRecipient = (email: string) => {
    setSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  };

  const addGuestEmail = () => {
    const clean = guestInput.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setErrorBanner('Enter a valid email address for the guest invite.');
      return;
    }
    if (user?.email && clean === user.email.toLowerCase()) {
      setErrorBanner('You are already the meeting organizer.');
      return;
    }
    setErrorBanner(null);
    setGuestEmails((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setGuestInput('');
  };

  const handleSelectTeam = (team: WorkspaceTeamGroup) => {
    setActiveTeamId(team.teamId);
    const myEmail = (user?.email || '').toLowerCase();
    const eligibleSet = new Set(eligibleInvitees.map((m) => m.email.toLowerCase()));
    const teamEmails = team.memberEmails.filter((e) => {
      const low = e.toLowerCase();
      return low !== myEmail && eligibleSet.has(low);
    });
    const isSelected = selectedTeamIds.includes(team.teamId);
    if (isSelected) {
      setSelectedTeamIds((prev) => prev.filter((id) => id !== team.teamId));
      setSelectedEmails((prev) => prev.filter((e) => !teamEmails.includes(e.toLowerCase())));
    } else {
      setSelectedTeamIds((prev) => [...prev, team.teamId]);
      setSelectedEmails((prev) => Array.from(new Set([...prev, ...teamEmails])));
    }
  };

  const handleCreateCustomTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.companyId || !user?.email || !newTeamName.trim()) return;
    setSavingTeam(true);
    setErrorBanner(null);
    try {
      const targetMembers = selectedEmails.length > 0 ? [...selectedEmails, user.email] : [user.email];
      await ApiService.saveWorkspaceTeam(user.companyId, {
        actorEmail: user.email,
        name: newTeamName.trim(),
        domain: workspaceDomain,
        memberEmails: targetMembers,
      });
      setNewTeamName('');
      setShowNewTeamForm(false);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to create team.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleTogglePolicy = async () => {
    if (!isExecutive || !user?.email) return;
    setIsUpdatingPolicy(true);
    setErrorBanner(null);
    try {
      const updated = await ApiService.updateMeetingPolicy(!allowMemberMeetings, user.email, user.companyId);
      setAllowMemberMeetings(updated.allowMemberMeetings);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update meeting policy.');
    } finally {
      setIsUpdatingPolicy(false);
    }
  };

  const handleCopy = async (id: string, link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const trackerSyncSuggestions = useMemo(() => {
    const suggestions: Array<{
      id: string;
      kind: 'PR' | 'TASK' | 'BLOCKER';
      badge: string;
      label: string;
      proposedTitle: string;
      proposedType: MeetingItem['type'];
      proposedAgenda: string;
      targetEmail?: string;
    }> = [];

    for (const pr of trackedPrs.filter((p) => p.state !== 'merged' && p.state !== 'closed').slice(0, 3)) {
      const matchedMember = eligibleInvitees.find(
        (m) =>
          m.name.toLowerCase().includes(pr.authorLogin.toLowerCase()) ||
          m.email.toLowerCase().includes(pr.authorLogin.toLowerCase())
      );
      suggestions.push({
        id: `pr-${pr.id}`,
        kind: 'PR',
        badge: `PR #${pr.prNumber} · ${pr.state}`,
        label: pr.title,
        proposedTitle: `PR #${pr.prNumber} Review: ${pr.title}`,
        proposedType: pr.state === 'changes_requested' ? 'Incident Triage' : 'Demo / Review',
        proposedAgenda: `1. Review PR #${pr.prNumber} (${pr.repo} · ${pr.branch})\n2. Verify checks & resolve review comments${pr.linkedTaskId ? `\n3. Validate quest ${pr.linkedTaskId} acceptance criteria` : ''}`,
        targetEmail: matchedMember?.email,
      });
    }

    for (const t of trackedTasks
      .filter((x) => x.status !== 'Done' && (x.priority === 'P0 - Blocker' || Boolean(x.blockerDetails) || x.status === 'In Review'))
      .slice(0, 3)) {
      const matchedMember = eligibleInvitees.find(
        (m) =>
          (t.assigneeEmail && m.email.toLowerCase() === t.assigneeEmail.toLowerCase()) ||
          (t.assignee && m.name.toLowerCase() === t.assignee.toLowerCase())
      );
      suggestions.push({
        id: `task-${t.taskId}`,
        kind: 'TASK',
        badge: t.blockerDetails || t.priority === 'P0 - Blocker' ? `${t.taskId} · Blocker` : `${t.taskId} · ${t.status}`,
        label: t.title,
        proposedTitle: t.blockerDetails ? `Unblock ${t.taskId}: ${t.title}` : `Review ${t.taskId}: ${t.title}`,
        proposedType: t.blockerDetails || t.priority === 'P0 - Blocker' ? 'Incident Triage' : '1-on-1 Mentorship',
        proposedAgenda: `1. Diagnose status of ${t.taskId} (${t.title})\n2. ${t.blockerDetails || 'Clear open dependencies & align next deliverables'}${t.repo ? `\n3. Repo context: ${t.repo}` : ''}`,
        targetEmail: matchedMember?.email,
      });
    }

    for (const eod of recentEods.filter((e) => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged')).slice(0, 2)) {
      const matchedMember = eligibleInvitees.find((m) => m.email.toLowerCase() === eod.internEmail.toLowerCase());
      suggestions.push({
        id: `eod-${eod.updateId}`,
        kind: 'BLOCKER',
        badge: `EOD Blocker · ${eod.internName.split(' ')[0]}`,
        label: eod.blockers || 'Needs CTO escalation',
        proposedTitle: `Blocker Triage with ${eod.internName}`,
        proposedType: 'Incident Triage',
        proposedAgenda: `1. Unblock reported standup escalation: ${eod.blockers}\n2. Align immediate unblocking plan & timeline`,
        targetEmail: matchedMember?.email,
      });
    }

    return suggestions.slice(0, 4);
  }, [trackedPrs, trackedTasks, recentEods, eligibleInvitees]);

  const applyTrackerSyncSuggestion = (s: (typeof trackerSyncSuggestions)[number]) => {
    setTitle(s.proposedTitle);
    setMeetingType(s.proposedType);
    setAgendaNotes(s.proposedAgenda);
    if (s.targetEmail && !selectedEmails.includes(s.targetEmail)) {
      setSelectedEmails((prev) => [...prev, s.targetEmail!]);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    if (!title.trim() || (selectedEmails.length === 0 && selectedTeamIds.length === 0 && guestEmails.length === 0)) {
      setErrorBanner('Enter a meeting topic and select at least one team member or guest email.');
      return;
    }
    setIsScheduling(true);

    try {
      const parsedAgenda = agendaNotes
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const combinedSummary = [...selectedEmails, ...guestEmails];
      const draftMeeting: MeetingItem = {
        meetingId: 'MTG-' + Math.floor(1003 + Math.random() * 8000),
        title: title.trim(),
        attendees: selectedEmails,
        guests: guestEmails,
        meetLink: '',
        scheduledAt: `${meetingDate} ${meetingTime}:00`,
        duration: Number(duration),
        type: meetingType,
        agenda:
          parsedAgenda.length > 0
            ? parsedAgenda
            : [
                `1. Sync & dependency check with ${combinedSummary.join(', ')}`,
                '2. Review active PRs, quests & blockers',
                '3. Align next milestone deliverables',
              ],
        createdBy: user?.email || 'cto@questo.app',
        status: 'Scheduled',
      };

      const saved = await ApiService.saveMeeting({
        ...draftMeeting,
        workspaceId: user?.companyId,
        targetTeams: selectedTeamIds,
        guestEmails,
        addToOrganizerCalendar,
        preferredProvider,
        customMeetLink: customMeetLink.trim() || undefined,
      });
      await loadAll();
      setLastScheduled(saved);
      setSelectedEmails([]);
      setSelectedTeamIds([]);
      setGuestEmails([]);
      setAgendaNotes('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not schedule meeting.');
    } finally {
      setIsScheduling(false);
    }
  };

  const handleRenameSubmit = async (meetingId: string) => {
    if (!editingTitle.trim() || !user?.email || savingRename) return;
    setSavingRename(true);
    setErrorBanner(null);
    try {
      await ApiService.updateMeeting(meetingId, {
        title: editingTitle.trim(),
        actorEmail: user.email,
        workspaceId: user.companyId,
      });
      setEditingMeetingId(null);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not rename topic.');
    } finally {
      setSavingRename(false);
    }
  };

  const handleDirectCardInvite = async (meetingId: string) => {
    const isGuestTarget = Boolean(cardGuestMode[meetingId]);
    const recipientEmail = isGuestTarget
      ? (cardGuestEmail[meetingId] || '').trim().toLowerCase()
      : inviteTargetByMeeting[meetingId] || eligibleInvitees[0]?.email;
    if (!recipientEmail || !user?.email) return;
    setSendingCardInvite(meetingId);
    setErrorBanner(null);
    try {
      const result = await ApiService.sendMeetingInvite(meetingId, recipientEmail, user.email, user.companyId);
      if (isGuestTarget) {
        setCardGuestEmail((prev) => ({ ...prev, [meetingId]: '' }));
      }
      await loadAll();
      setCardInviteNotice((prev) => ({
        ...prev,
        [meetingId]: result.emailInvites?.sent
          ? `${result.isGuest ? 'Guest invite' : 'Invite'} + calendar attached sent to ${recipientEmail} (from ${result.emailInvites.from || 'team@questo.sbs'})`
          : result.emailInvites?.error || 'Added to meeting; email could not dispatch.',
      }));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to send invite.');
    } finally {
      setSendingCardInvite(null);
    }
  };

  const canCreateMeeting = isExecutive || allowMemberMeetings;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <PageHeader
          title="Meetings & Calendar"
          subtitle="Hierarchy-governed video scheduling and verified workspace email invites."
        />

        {isExecutive && (
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800  shrink-0">
            <ShieldCheck className="w-4 h-4 text-indigo-500" />
            <div className="text-left">
              <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                Allow Member-to-Member Meetings
              </p>
              <p className="text-[11px] text-zinc-400">
                {allowMemberMeetings ? 'Peer invites unlocked (upward CTO invites remain blocked)' : 'CTO / Leadership only'}
              </p>
            </div>
            <button
              type="button"
              disabled={isUpdatingPolicy}
              onClick={handleTogglePolicy}
              aria-pressed={allowMemberMeetings}
              className={`ml-2 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                allowMemberMeetings
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700'
              }`}
            >
              {isUpdatingPolicy ? 'Saving...' : allowMemberMeetings ? 'Allowed' : 'Locked'}
            </button>
          </div>
        )}
      </div>

      {errorBanner && (
        <div className="p-3.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/20 text-xs text-[#DC2626] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Workspace Domain & Teams Directory Bar */}
      <div className="p-4 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF2FF] dark:bg-[rgba(129,140,248,0.12)] text-[#4F46E5] dark:text-[#818CF8] font-mono font-medium">
            <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
            @{workspaceDomain}
          </span>
          <span className="text-[#52525B] dark:text-[#A1A1AA]">
            {workspaceTeams.length} workspace team(s) ready for 1-click meeting invites
          </span>
        </div>

        {isExecutive && (
          <div className="flex items-center gap-2">
            {showNewTeamForm ? (
              <form onSubmit={handleCreateCustomTeam} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="Team name (e.g. Backend Core)"
                  className="h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
                <button
                  type="submit"
                  disabled={savingTeam || !newTeamName.trim()}
                  className="h-9 px-3 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingTeam ? 'Saving...' : 'Save Team'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewTeamForm(false)}
                  className="h-9 px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] text-xs text-[#52525B] cursor-pointer"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowNewTeamForm(true)}
                className="h-9 px-3 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] text-xs font-semibold text-[#18181B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 transition-ui cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Create Team</span>
              </button>
            )}
          </div>
        )}
      </div>

      {noteCaps && (
        <MeetingNotesPanel
          caps={noteCaps}
          meetings={meetings}
          directory={directory}
          onQuestsCreated={() => void ApiService.getTasks().then(setTrackedTasks)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Scheduled Meetings Feed (7 Cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">Upcoming & Recent Calls</h3>
              <p className="text-xs text-zinc-400">Use Copy Link for manual sharing or direct email invite to workspace members</p>
            </div>
            <span className="text-xs font-bold text-indigo-500">
              {meetings.length} Total Sessions
            </span>
          </div>

          <div className="space-y-4">
            {meetings.map((m) => (
              <div
                key={m.meetingId}
                className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5  space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {editingMeetingId === m.meetingId ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-indigo-400 text-xs font-semibold text-zinc-950 dark:text-white flex-1 outline-none"
                          placeholder="Enter meeting topic..."
                        />
                        <button
                          type="button"
                          disabled={savingRename || !editingTitle.trim()}
                          onClick={() => void handleRenameSubmit(m.meetingId)}
                          className="h-8 px-2.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {savingRename ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMeetingId(null)}
                          className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] text-zinc-500 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-zinc-950 dark:text-white truncate">{m.title}</h4>
                        {(isExecutive || m.createdBy.toLowerCase() === (user?.email || '').toLowerCase()) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMeetingId(m.meetingId);
                              setEditingTitle(m.title);
                            }}
                            title="Rename meeting topic"
                            className="p-1 rounded-md text-zinc-400 hover:text-indigo-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                    <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      {m.scheduledAt} · {m.duration} mins · Host: {m.createdBy}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge color="blue">{m.type}</Badge>
                    <Badge color={m.status === 'Scheduled' ? 'emerald' : 'zinc'}>
                      {m.status}
                    </Badge>
                  </div>
                </div>

                {/* Pre-meeting AI Agenda */}
                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Sentinel Pre-Meeting Blocker Agenda:</span>
                  </div>
                  <ul className="text-xs text-zinc-600 dark:text-zinc-400 space-y-1 pl-1">
                    {(m.agenda || []).map((ag, i) => (
                      <li key={i}>{ag}</li>
                    ))}
                  </ul>
                </div>

                {/* Direct member OR external guest email invite row */}
                {canCreateMeeting && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isExecutive && (
                      <button
                        type="button"
                        onClick={() =>
                          setCardGuestMode((prev) => ({ ...prev, [m.meetingId]: !prev[m.meetingId] }))
                        }
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                          cardGuestMode[m.meetingId]
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-500/15 dark:border-indigo-500/40 dark:text-indigo-300'
                            : 'bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {cardGuestMode[m.meetingId] ? 'Guest Email' : 'Team User'}
                      </button>
                    )}

                    {cardGuestMode[m.meetingId] && isExecutive ? (
                      <input
                        type="email"
                        value={cardGuestEmail[m.meetingId] || ''}
                        onChange={(e) =>
                          setCardGuestEmail((prev) => ({ ...prev, [m.meetingId]: e.target.value }))
                        }
                        placeholder="Enter guest email (e.g. client@gmail.com)"
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none"
                      />
                    ) : eligibleInvitees.length > 0 ? (
                      <select
                        value={inviteTargetByMeeting[m.meetingId] || eligibleInvitees[0]?.email || ''}
                        onChange={(e) =>
                          setInviteTargetByMeeting((prev) => ({ ...prev, [m.meetingId]: e.target.value }))
                        }
                        className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none"
                      >
                        {eligibleInvitees.map((emp) => (
                          <option key={emp.email} value={emp.email}>
                            {emp.name} ({emp.role}) — {emp.email}
                          </option>
                        ))}
                      </select>
                    ) : null}

                    {(cardGuestMode[m.meetingId] || eligibleInvitees.length > 0) && (
                      <button
                        type="button"
                        disabled={sendingCardInvite === m.meetingId}
                        onClick={() => handleDirectCardInvite(m.meetingId)}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>{sendingCardInvite === m.meetingId ? 'Sending...' : 'Send Invite Mail'}</span>
                      </button>
                    )}
                  </div>
                )}

                {cardInviteNotice[m.meetingId] && (
                  <p className="text-[11px] font-medium text-[#16A34A]">
                    {cardInviteNotice[m.meetingId]}
                  </p>
                )}

                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-zinc-500 min-w-0">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{(m.attendees || []).join(', ')}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildGoogleCalendarUrl(m)}
                      target="_blank"
                      rel="noreferrer"
                      title="Add this call to your Google Calendar"
                      className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1"
                    >
                      <Calendar className="w-3 h-3 text-cyan-500" />
                      <span>Add to Calendar</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => handleCopy(m.meetingId, m.meetLink)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === m.meetingId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === m.meetingId ? 'Link Copied' : 'Copy Invite Link'}</span>
                    </button>

                    {sanitizeHttpUrl(m.meetLink) && (
                      <a
                        href={sanitizeHttpUrl(m.meetLink)}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium flex items-center gap-1.5 transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Join Call</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Meeting Scheduler Form (5 Cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6  space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-indigo-500" />
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Schedule Meeting & Invite
              </h3>
            </div>
            <Badge color={isExecutive ? 'purple' : 'zinc'}>
              {user?.role || 'MEMBER'}
            </Badge>
          </div>

          {!canCreateMeeting ? (
            <div className="p-5 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-center space-y-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-white">
                CTO Hierarchy Lock Active
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                By default, only CTO / Executive leadership can create and host meetings.
                Once your CTO enables <span className="font-semibold">Allow Member-to-Member Meetings</span>, you will be able to schedule peer sessions with fellow members and interns.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSchedule} className="space-y-3.5">
              {/* Tracked PR & Work Suggestions */}
              {trackerSyncSuggestions.length > 0 && (
                <div className="p-3 rounded-2xl bg-zinc-50/80 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                      <GitPullRequest className="w-3 h-3 text-indigo-500" />
                      <span>Suggested from PR &amp; Work Tracker</span>
                    </span>
                    <span className="text-[10px] text-zinc-400">1-click fill</span>
                  </div>
                  <div className="space-y-1.5">
                    {trackerSyncSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyTrackerSyncSuggestion(s)}
                        className="w-full text-left p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/75 dark:border-zinc-800 hover:border-indigo-300 dark:hover:border-indigo-500/40 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${
                              s.kind === 'PR'
                                ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                : s.kind === 'BLOCKER'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {s.kind === 'BLOCKER' ? <AlertTriangle className="w-2.5 h-2.5" /> : <Zap className="w-2.5 h-2.5" />}
                            <span>{s.badge}</span>
                          </span>
                          <p className="text-[11px] font-medium text-zinc-900 dark:text-zinc-100 truncate mt-0.5">
                            {s.label}
                          </p>
                        </div>
                        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                          Use &rarr;
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">
                  Meeting Topic / Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. 1-on-1 Sprint Sync, Architecture Review"
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium uppercase tracking-[0.08em] text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  Video Call Provider (Open-Source Ready)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {[
                    { id: 'questo' as const, label: 'Open Video Call' },
                    { id: 'msteams' as const, label: 'MS Teams' },
                    { id: 'google-meet' as const, label: 'Google Meet' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPreferredProvider(opt.id)}
                      className={`h-9 px-2 rounded-lg border text-xs font-semibold transition-ui cursor-pointer ${
                        preferredProvider === opt.id
                          ? 'bg-[#EEF2FF] dark:bg-[rgba(129,140,248,0.12)] border-[#4F46E5] dark:border-[#818CF8] text-[#4F46E5] dark:text-[#818CF8]'
                          : 'bg-[#FAFAFA] dark:bg-[#09090B] border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {preferredProvider === 'msteams' && (
                  <input
                    type="url"
                    value={customMeetLink}
                    onChange={(e) => setCustomMeetLink(e.target.value)}
                    placeholder="Optional Teams link (leave blank if Teams OAuth connected)"
                    className="mt-2 w-full h-9 px-3 rounded-lg bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] text-xs outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                )}
              </div>

              {/* 2-Option Invitee Selector: Option 1 (Team + Team Members) | Option 2 (Guest / Another User) */}
              <div className="space-y-2.5 p-3 rounded-2xl bg-zinc-50/70 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Invitees ({selectedEmails.length} team · {guestEmails.length} guest)
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setInviteMode('team')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        inviteMode === 'team'
                          ? 'bg-indigo-600 text-white'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      Team Members ({selectedEmails.length})
                    </button>
                    {isExecutive && (
                      <button
                        type="button"
                        onClick={() => setInviteMode('guest')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          inviteMode === 'guest'
                            ? 'bg-indigo-600 text-white'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        Guest / Email ({guestEmails.length})
                      </button>
                    )}
                  </div>
                </div>

                {inviteMode === 'team' ? (
                  <div className="space-y-2">
                    {workspaceTeams.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveTeamId('ALL')}
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                            activeTeamId === 'ALL'
                              ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-zinc-900 dark:border-white'
                              : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          All Workspace ({eligibleInvitees.length})
                        </button>
                        {workspaceTeams.map((team) => {
                          const isViewing = activeTeamId === team.teamId;
                          const isCheckedTeam = selectedTeamIds.includes(team.teamId);
                          return (
                            <button
                              key={team.teamId}
                              type="button"
                              onClick={() => handleSelectTeam(team)}
                              className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                                isViewing || isCheckedTeam
                                  ? 'bg-[#4F46E5] dark:bg-[#818CF8] border-[#4F46E5] dark:border-[#818CF8] text-white dark:text-[#09090B]'
                                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-[#4F46E5]'
                              }`}
                            >
                              {team.name} ({team.memberEmails.length})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="Search member name or email..."
                        className="w-full pl-8 pr-8 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                      {isSearchingMembers && (
                        <QuestoLoader size="xs" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>

                    {!isSearchingMembers && (
                      <div className="max-h-40 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800 bg-white dark:bg-zinc-900">
                        {filteredInvitees.length === 0 ? (
                          <p className="p-3 text-xs text-zinc-400">
                            No members in this team yet. Switch to &quot;Guest / Email&quot; to invite anyone by email.
                          </p>
                        ) : (
                          filteredInvitees.map((member) => {
                            const checked = selectedEmails.includes(member.email);
                            return (
                              <label
                                key={member.email}
                                className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleRecipient(member.email)}
                                    className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <div className="truncate">
                                    <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{member.name}</p>
                                    <p className="text-[11px] text-zinc-400 truncate">{member.email}</p>
                                  </div>
                                </div>
                                <span className="ml-2 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 shrink-0">
                                  {member.role}
                                </span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    )}
                    {!isExecutive && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        Executive hierarchy accounts are restricted for contributor calls.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={guestInput}
                        onChange={(e) => setGuestInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addGuestEmail();
                          }
                        }}
                        placeholder="Enter user or external guest email (e.g. name@gmail.com)"
                        className="flex-1 h-9 px-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                      <button
                        type="button"
                        onClick={addGuestEmail}
                        className="h-9 px-3 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add Guest</span>
                      </button>
                    </div>
                    {guestEmails.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {guestEmails.map((ge) => (
                          <span
                            key={ge}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-[11px] font-mono text-indigo-700 dark:text-indigo-300"
                          >
                            <span>{ge}</span>
                            <button
                              type="button"
                              onClick={() => setGuestEmails((prev) => prev.filter((x) => x !== ge))}
                              className="hover:text-rose-600 cursor-pointer"
                              aria-label={`Remove guest ${ge}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-zinc-400">
                        External guests receive the call link + calendar invite (.ics) from <span className="font-mono">team@questo.sbs</span> so they can join with 1 click.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">Session Type</label>
                <div className="relative">
                  <select
                    value={meetingType}
                    onChange={(e) => setMeetingType(e.target.value as any)}
                    className="w-full appearance-none pl-3 pr-10 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none cursor-pointer focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value="1-on-1 Mentorship">1-on-1 Mentorship & Blocker Triage</option>
                    <option value="Incident Triage">Incident Triage (P0 Alert)</option>
                    <option value="Sprint Planning">Sprint Planning</option>
                    <option value="Demo / Review">Milestone Demo & Review</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">Date</label>
                  <DatePicker
                    value={meetingDate}
                    onChange={setMeetingDate}
                    align="left"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">Duration</label>
                <div className="relative">
                  <select
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="w-full appearance-none pl-3 pr-10 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none cursor-pointer focus:ring-2 focus:ring-indigo-500/20"
                  >
                    <option value={15}>15 Minutes Quick Sync</option>
                    <option value={30}>30 Minutes Standard 1-on-1</option>
                    <option value={45}>45 Minutes Architecture Review</option>
                    <option value={60}>60 Minutes Deep Dive</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold uppercase text-zinc-500">
                    Agenda &amp; Linked PR / Quest Notes (Optional)
                  </label>
                  <div className="flex items-center gap-2">
                    {noteCaps && (
                      <button
                        type="button"
                        disabled={buildingAgenda}
                        onClick={() => void buildAgendaFromOpenWork()}
                        className="h-7 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {buildingAgenda && <QuestoLoader size="sm" />}
                        Build from open blockers
                      </button>
                    )}
                    <VoiceMicButton
                      label="Dictate"
                      promptHint="Meeting agenda and PR or quest discussion notes."
                      onTranscript={(t) =>
                        setAgendaNotes((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
                      }
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={agendaNotes}
                  onChange={(e) => setAgendaNotes(e.target.value)}
                  placeholder="Optional agenda items or PR/Quest context included in email invites..."
                  className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none resize-none focus:ring-2 focus:ring-indigo-500/20"
                />
                {agendaNotice && <p role="status" className="mt-1 text-[11px] text-zinc-500">{agendaNotice}</p>}
              </div>

              {isExecutive && (
                <label className="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addToOrganizerCalendar}
                    onChange={(e) => setAddToOrganizerCalendar(e.target.checked)}
                    className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Also mark on my Google Calendar (recipients always get email + calendar invite from team@questo.sbs)</span>
                </label>
              )}

              <button
                type="submit"
                disabled={isScheduling || (selectedEmails.length === 0 && selectedTeamIds.length === 0 && guestEmails.length === 0)}
                className="w-full h-9 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] font-semibold text-xs disabled:opacity-50 transition-ui flex items-center justify-center gap-2 cursor-pointer"
              >
                <Video className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{isScheduling ? 'Provisioning & Sending via team@questo.sbs...' : 'Create Call & Mail Calendar Invite'}</span>
              </button>
            </form>
          )}

          {lastScheduled && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#16A34A]">
                  Meeting Ready — {lastScheduled.title}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                  {lastScheduled.provider || 'jitsi'}
                </span>
              </div>

              {lastScheduled.emailInvites && (
                <p className={`text-[11px] font-medium ${lastScheduled.emailInvites.sent ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                  {lastScheduled.emailInvites.sent
                    ? `Emailed join link & invite.ics calendar file to ${lastScheduled.emailInvites.to?.join(', ')} from ${lastScheduled.emailInvites.from || 'team@questo.sbs'}`
                    : `Email notice: ${lastScheduled.emailInvites.error || 'Could not dispatch'}`}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopy(lastScheduled.meetingId + '-banner', lastScheduled.meetLink)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === lastScheduled.meetingId + '-banner' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedId === lastScheduled.meetingId + '-banner' ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
                </button>
                {sanitizeHttpUrl(lastScheduled.meetLink) && (
                  <a
                    href={sanitizeHttpUrl(lastScheduled.meetLink)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold"
                  >
                    Join Call
                  </a>
                )}
                <a
                  href={buildGoogleCalendarUrl(lastScheduled)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1"
                >
                  <Calendar className="w-3 h-3 text-cyan-500" />
                  <span>Add to Calendar</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
