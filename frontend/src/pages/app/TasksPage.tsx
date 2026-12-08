import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import confetti from 'canvas-confetti';
import {
  Plus, Search, AlertOctagon, Clock, Award, Tag,
  X, Sparkles, ChevronDown, TrendingUp, CheckCircle2,
  Circle, Loader2, ShieldAlert, Filter, ArrowUpDown,
  LayoutGrid, List, CheckSquare, User, ArrowRight,
  ExternalLink, Calendar, AlertTriangle, MessageSquare, Send,
  Flame, Zap, Check, Shield, GripVertical, GitPullRequest
} from 'lucide-react';
import { TaskItem } from '../../types';
import { ApiService, GitHubDeveloperStatus, GitHubPrItem, WorkVerificationReport } from '../../services/api';
import { VerificationAuditCard, VerificationPill } from '../../components/WorkVerificationBadge';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { PERMISSIONS } from '../../lib/permissions';
import { TasksSkeleton, AppleSpinner, QuestoLoader } from '../../components/ui/Loading';
import { DatePicker } from '../../components/ui/DatePicker';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';

const PRIORITY_META: Record<string, { label: string; color: string; dot: string }> = {
  'P0 - Blocker': {
    label: 'P0 — Blocker',
    color: 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 ring-rose-200 dark:ring-rose-500/30',
    dot: 'bg-rose-500',
  },
  'P1 - High': {
    label: 'P1 — High',
    color: 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-400 ring-orange-200 dark:ring-orange-500/30',
    dot: 'bg-orange-500',
  },
  'P2 - Medium': {
    label: 'P2 — Medium',
    color: 'bg-yellow-100 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 ring-yellow-200 dark:ring-yellow-500/30',
    dot: 'bg-yellow-500',
  },
  'P3 - Low': {
    label: 'P3 — Low',
    color: 'bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-400 ring-zinc-200 dark:ring-zinc-600',
    dot: 'bg-zinc-400',
  },
};

const STATUS_META: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  Backlog: {
    label: 'Backlog',
    color: 'bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 ring-zinc-200 dark:ring-zinc-600',
    icon: <Circle className="w-3 h-3" />,
  },
  'In Progress': {
    label: 'In Progress',
    color: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 ring-blue-200 dark:ring-blue-500/30',
    icon: <Loader2 className="w-3 h-3 animate-spin" />,
  },
  Ready: {
    label: 'Ready',
    color: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 ring-amber-200 dark:ring-amber-500/30',
    icon: <Zap className="w-3 h-3" />,
  },
  'In Review': {
    label: 'In Review',
    color: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400 ring-purple-200 dark:ring-purple-500/30',
    icon: <Sparkles className="w-3 h-3" />,
  },
  Done: {
    label: 'Done',
    color: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-emerald-200 dark:ring-emerald-500/30',
    icon: <CheckCircle2 className="w-3 h-3" />,
  },
};

const STATUSES: TaskItem['status'][] = ['Backlog', 'Ready', 'In Progress', 'In Review', 'Done'];
const PRIORITIES: TaskItem['priority'][] = ['P0 - Blocker', 'P1 - High', 'P2 - Medium', 'P3 - Low'];

const ROLE_STATURE: Record<string, number> = {
  SUPER_ADMIN: 100,
  CEO: 90,
  CTO: 80,
  CMO: 75,
  CBO: 75,
  HR: 70,
  TEAM_LEAD: 60,
  ENGINEER: 40,
  DEVELOPER: 40,
  MARKETER: 40,
  OTHER: 35,
  INTERN: 20,
  TRIAL_CANDIDATE: 10,
};

function getRoleStature(role?: string): number {
  return ROLE_STATURE[String(role || 'ENGINEER').toUpperCase()] ?? 40;
}

interface AssigneeCandidate {
  name: string;
  email: string;
  role: string;
  department: string;
  title: string;
  deliveryReliability: number;
}

interface AssignmentDraftItem {
  taskId: string;
  taskTitle: string;
  assignee: string;
  assigneeEmail: string;
  role: string;
  activeCount: number;
  reason: string;
}

function scoreRoleRelevance(taskText: string, member: AssigneeCandidate): { score: number; matchedDomain: string } {
  const txt = taskText.toLowerCase();
  const role = member.role.toUpperCase();
  const dept = (member.department || '').toLowerCase();
  const title = (member.title || '').toLowerCase();

  const isEngTask = /\b(api|backend|frontend|bug|fix|deploy|db|database|sql|pr|code|auth|react|node|ts|typescript|infra|cache|redis|test|ci|build|quest|sdk|webhook)\b/.test(txt);
  const isMktTask = /\b(marketing|campaign|seo|content|social|brand|growth|copy|blog|launch|newsletter|ads)\b/.test(txt);
  const isHrTask = /\b(hiring|recruit|interview|candidate|hr|onboarding|leave|pto|policy|people)\b/.test(txt);
  const isOpsTask = /\b(sales|ops|support|partner|client|revenue|crm|billing|deal|business)\b/.test(txt);

  let score = 0;
  let matchedDomain = 'General fit';

  if (isEngTask && (['DEVELOPER', 'ENGINEER', 'INTERN', 'TEAM_LEAD', 'TRIAL_CANDIDATE'].includes(role) || dept.includes('eng'))) {
    score += 30;
    matchedDomain = 'Engineering role match';
  } else if (isMktTask && (role === 'MARKETER' || dept.includes('market'))) {
    score += 30;
    matchedDomain = 'Marketing role match';
  } else if (isHrTask && (role === 'HR' || dept.includes('people') || dept.includes('hr'))) {
    score += 30;
    matchedDomain = 'HR / People role match';
  } else if (isOpsTask && (role === 'OTHER' || dept.includes('ops') || dept.includes('sales') || dept.includes('bus'))) {
    score += 30;
    matchedDomain = 'Ops / Business role match';
  }

  for (const token of `${title} ${dept}`.split(/\s+/)) {
    if (token.length >= 4 && txt.includes(token)) {
      score += 10;
      break;
    }
  }

  return { score, matchedDomain };
}

function pickBestAssigneeForTask(
  task: { title: string; description?: string; tags?: string[] },
  eligibleMembers: AssigneeCandidate[],
  workloadMap: Record<string, number>
): { member: AssigneeCandidate; activeCount: number; reason: string } | null {
  if (eligibleMembers.length === 0) return null;
  const taskText = `${task.title} ${task.description || ''} ${(task.tags || []).join(' ')}`;

  const ranked = eligibleMembers
    .map((member) => {
      const { score, matchedDomain } = scoreRoleRelevance(taskText, member);
      const activeCount = workloadMap[member.email.toLowerCase()] || 0;
      return { member, score, matchedDomain, activeCount };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.activeCount !== b.activeCount) return a.activeCount - b.activeCount;
      return (b.member.deliveryReliability || 0) - (a.member.deliveryReliability || 0);
    });

  const best = ranked[0];
  return {
    member: best.member,
    activeCount: best.activeCount,
    reason: `${best.matchedDomain} · ${best.activeCount} active task${best.activeCount === 1 ? '' : 's'} (freest)`,
  };
}

export const TasksPage: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const canAssignTasks = PERMISSIONS.canAssignTasks(user);
  const canApproveDone = PERMISSIONS.canAwardBonusXP(user);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [teamAssignees, setTeamAssignees] = useState<AssigneeCandidate[]>([]);
  const [assignmentDrafts, setAssignmentDrafts] = useState<AssignmentDraftItem[] | null>(null);
  const [isApplyingDrafts, setIsApplyingDrafts] = useState(false);
  const [drawerAssigneeDraft, setDrawerAssigneeDraft] = useState<{
    name: string;
    email: string;
    role: string;
    activeCount: number;
    reason: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [priorityFilter, setPriorityFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [awardNotification, setAwardNotification] = useState<{ message: string; xp: number } | null>(null);
  const [openStatusDropdown, setOpenStatusDropdown] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskItem['status'] | null>(null);
  const [drawerTagInput, setDrawerTagInput] = useState('');
  const [drawerBlockerDraft, setDrawerBlockerDraft] = useState('');
  const [showBlockerEditor, setShowBlockerEditor] = useState(false);
  const [drawerSavedAt, setDrawerSavedAt] = useState<string | null>(null);

  // Subtasks & Comments state for drawer (persisted in localStorage)
  const DEFAULT_SUBTASKS: { id: string; text: string; done: boolean }[] = [];

  const [subtasks, setSubtasks] = useState<Record<string, { id: string; text: string; done: boolean }[]>>(() => {
    try {
      const saved = localStorage.getItem('questo_task_subtasks');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {};
  });
  const [newSubtaskText, setNewSubtaskText] = useState('');

  const [comments, setComments] = useState<Record<string, { user: string; text: string; time: string }[]>>(() => {
    try {
      const saved = localStorage.getItem('questo_task_comments');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {};
  });
  const [newCommentText, setNewCommentText] = useState('');

  useEffect(() => {
    try { localStorage.setItem('questo_task_subtasks', JSON.stringify(subtasks)); } catch { /* ignore */ }
  }, [subtasks]);

  useEffect(() => {
    try { localStorage.setItem('questo_task_comments', JSON.stringify(comments)); } catch { /* ignore */ }
  }, [comments]);

  useEffect(() => {
    setNewSubtaskText('');
    setNewCommentText('');
    setDrawerTagInput('');
    setShowBlockerEditor(false);
    setDrawerAssigneeDraft(null);
  }, [selectedTask?.taskId]);

  // Create form state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState(user?.name || '');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskItem['priority']>('P1 - High');
  const [newTaskStatus, setNewTaskStatus] = useState<TaskItem['status']>('Backlog');
  const [newTaskDeadline, setNewTaskDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().substring(0, 10);
  });
  const [linkedPrMap, setLinkedPrMap] = useState<Record<string, GitHubPrItem>>({});
  const [verificationMap, setVerificationMap] = useState<Record<string, WorkVerificationReport>>({});
  const [verifyingTaskId, setVerifyingTaskId] = useState<string | null>(null);
  const [newTaskRepo, setNewTaskRepo] = useState('Atofinite5/QuestO');
  const [githubStatus, setGithubStatus] = useState<GitHubDeveloperStatus | null>(null);

  useEffect(() => {
    loadTasks();
    ApiService.getGitHubDeveloperStatus(user?.email).then((gh) => {
      setGithubStatus(gh);
      if (gh.defaultRepo) setNewTaskRepo(gh.defaultRepo);
    });
    ApiService.getTeam().then((tm) => {
      const members: AssigneeCandidate[] = tm.map((m) => ({
        name: m.name,
        email: m.email,
        role: m.role || 'ENGINEER',
        department: m.department || 'Engineering',
        title: m.title || m.role || 'Engineer',
        deliveryReliability: m.deliveryReliability ?? 100,
      }));
      setTeamAssignees(members);
      const actorRank = getRoleStature(user?.role);
      const lower = members.filter((m) => getRoleStature(m.role) < actorRank);
      if (!newTaskAssignee && lower[0]) setNewTaskAssignee(lower[0].name);
    });
  }, []);

  const loadTasks = async () => {
    setIsLoading(true);
    const [loaded, gh, verifications] = await Promise.all([
      ApiService.getTasks(),
      ApiService.getGitHubMetrics(),
      ApiService.getWorkVerifications(),
    ]);
    const prMap: Record<string, GitHubPrItem> = {};
    for (const pr of gh.pullRequests || []) {
      if (pr.linkedTaskId) prMap[pr.linkedTaskId.toUpperCase()] = pr;
    }
    const taskVerifications: Record<string, WorkVerificationReport> = {};
    for (const [k, v] of Object.entries(verifications || {})) {
      if (k.startsWith('task:')) {
        taskVerifications[k.slice(5).toUpperCase()] = v;
      }
    }
    setLinkedPrMap(prMap);
    setVerificationMap(taskVerifications);
    setTasks(loaded);
    setIsLoading(false);
  };

  const handleVerifyTask = async (taskId: string, prUrl?: string, repo?: string) => {
    setVerifyingTaskId(taskId);
    try {
      const targetTask = tasks.find((t) => t.taskId === taskId);
      const effectiveRepo = repo ?? targetTask?.repo;
      const res = await ApiService.verifyTaskWork(taskId, {
        ...(prUrl ? { prUrl } : {}),
        ...(effectiveRepo ? { repo: effectiveRepo } : {}),
      });
      if (res?.verification) {
        setVerificationMap((prev) => ({
          ...prev,
          [taskId.toUpperCase()]: res.verification!,
        }));
      }
      if (res?.pullRequest) {
        setLinkedPrMap((prev) => ({
          ...prev,
          [taskId.toUpperCase()]: res.pullRequest!,
        }));
      }
    } finally {
      setVerifyingTaskId(null);
    }
  };

  const handleStatusChange = async (taskId: string, newStatus: TaskItem['status']) => {
    setOpenStatusDropdown(null);
    if (newStatus === 'Done' && !canApproveDone) {
      return;
    }
    // Optimistically move card immediately so drag-and-drop and quick buttons feel instant
    setTasks(prev => prev.map(t => t.taskId === taskId ? { ...t, status: newStatus } : t));
    if (selectedTask && selectedTask.taskId === taskId) {
      setSelectedTask(prev => prev ? { ...prev, status: newStatus } : null);
    }

    const targetTask = tasks.find(t => t.taskId === taskId);
    const res = await ApiService.updateTaskStatus(taskId, newStatus);
    if (res.verification) {
      setVerificationMap((prev) => ({
        ...prev,
        [taskId.toUpperCase()]: res.verification!,
      }));
    }
    if (res.xpAwarded) {
      confetti({ particleCount: 80, spread: 75, origin: { y: 0.6 } });
      setAwardNotification({
        message: `+${res.xpAwarded} XP awarded to ${res.assigneeName || 'assignee'} · Quest Completed!`,
        xp: res.xpAwarded,
      });
      setTimeout(() => setAwardNotification(null), 4500);
      addNotification({
        title: `⚡ Quest Completed: ${targetTask?.title || taskId}`,
        message: `+${res.xpAwarded} XP awarded to ${res.assigneeName || targetTask?.assignee || 'engineer'}.`,
        type: 'quest',
        actionUrl: '/app/tasks',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: targetTask?.assigneeEmail ? [targetTask.assigneeEmail] : undefined,
        targetNames: targetTask?.assignee ? [targetTask.assignee] : undefined,
      });
    }
    const loaded = await ApiService.getTasks();
    setTasks(loaded);
    if (selectedTask?.taskId === taskId) {
      const refreshed = loaded.find((t) => t.taskId === taskId);
      if (refreshed) setSelectedTask(refreshed);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle || isCreatingTask) return;
    setIsCreatingTask(true);
    try {
      const assigneeName = newTaskAssignee || user?.name || 'Unassigned';
      const matchedAssignee = teamAssignees.find(m => m.name === assigneeName);
      const newTask: TaskItem = {
        taskId: 'QST-' + Math.floor(1008 + Math.random() * 8000),
        title: newTaskTitle,
        description: newTaskDesc,
        assignee: assigneeName,
        assigneeEmail: matchedAssignee?.email || user?.email || '',
        priority: newTaskPriority,
        status: newTaskStatus === 'Done' && !canApproveDone ? 'In Review' : newTaskStatus,
        xpBounty: newTaskPriority === 'P0 - Blocker' ? 100 : newTaskPriority === 'P1 - High' ? 60 : newTaskPriority === 'P2 - Medium' ? 30 : 15,
        createdAt: new Date().toISOString().substring(0, 19).replace('T', ' '),
        deadline: newTaskDeadline + ' 18:00:00',
        repo: newTaskRepo.trim() || undefined,
        tags: ['sprint', 'feature'],
      };
      await ApiService.saveTask(newTask);
      setTasks((prev) => [newTask, ...prev.filter((t) => t.taskId !== newTask.taskId)]);
      addNotification({
        title: `📌 New Quest Assigned: ${newTask.title}`,
        message: `${newTask.taskId} (${newTask.priority}, +${newTask.xpBounty} XP) assigned to ${newTask.assignee}.`,
        type: 'quest',
        actionUrl: '/app/tasks',
        targetEmails: newTask.assigneeEmail ? [newTask.assigneeEmail] : undefined,
        targetNames: [newTask.assignee],
      });
      setShowCreateModal(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      confetti({ particleCount: 50, spread: 60, origin: { y: 0.5 } });
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleToggleSubtask = (taskId: string, subId: string) => {
    setSubtasks(prev => {
      const list = prev[taskId] || DEFAULT_SUBTASKS;
      const updated = list.map(item => item.id === subId ? { ...item, done: !item.done } : item);
      return { ...prev, [taskId]: updated };
    });
  };

  const handleAddSubtask = (taskId: string) => {
    if (!newSubtaskText.trim()) return;
    setSubtasks(prev => {
      const list = prev[taskId] || DEFAULT_SUBTASKS;
      return {
        ...prev,
        [taskId]: [...list, { id: Date.now().toString(), text: newSubtaskText.trim(), done: false }],
      };
    });
    setNewSubtaskText('');
  };

  const handleAddComment = (taskId: string) => {
    if (!newCommentText.trim()) return;
    setComments(prev => {
      const list = prev[taskId] || [];
      return {
        ...prev,
        [taskId]: [
          ...list,
          {
            user: user?.name || 'Engineer',
            text: newCommentText.trim(),
            time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          },
        ],
      };
    });
    setNewCommentText('');
  };

  const handleUpdateTaskField = async (taskId: string, patch: Partial<TaskItem>) => {
    let nextUpdated: TaskItem | null = null;
    setTasks((prev) =>
      prev.map((t) => {
        if (t.taskId !== taskId) return t;
        nextUpdated = { ...t, ...patch };
        return nextUpdated;
      })
    );
    const updated: TaskItem | null = nextUpdated || (selectedTask?.taskId === taskId ? { ...selectedTask, ...patch } : null);
    if (!updated) return;
    if (selectedTask?.taskId === taskId) {
      setSelectedTask(updated);
    }
    await ApiService.saveTask(updated);
    setDrawerSavedAt(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
  };

  const handleRemoveSubtask = (taskId: string, subId: string) => {
    setSubtasks((prev) => ({
      ...prev,
      [taskId]: (prev[taskId] || DEFAULT_SUBTASKS).filter((item) => item.id !== subId),
    }));
  };

  const handleSeedDefaultChecklist = (taskId: string) => {
    setSubtasks((prev) => ({
      ...prev,
      [taskId]: [
        { id: `${Date.now()}-1`, text: 'Core implementation verified cleanly in local & staging', done: false },
        { id: `${Date.now()}-2`, text: 'Edge cases, error handling & type checks passing', done: false },
        { id: `${Date.now()}-3`, text: 'PR reviewed & merged by Engineering Lead / CTO', done: false },
      ],
    }));
  };

  const counts = useMemo(
    () => ({
      total: tasks.length,
      backlog: tasks.filter(t => t.status === 'Backlog').length,
      inProgress: tasks.filter(t => t.status === 'In Progress').length,
      ready: tasks.filter(t => t.status === 'Ready').length,
      inReview: tasks.filter(t => t.status === 'In Review').length,
      done: tasks.filter(t => t.status === 'Done').length,
    }),
    [tasks]
  );

  const completionRate = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
  const totalBountyPool = useMemo(
    () => tasks.reduce((sum, t) => sum + (t.xpBounty || 50), 0),
    [tasks]
  );

  const actorStature = getRoleStature(user?.role);
  const lowerStatureAssignees = useMemo(
    () => teamAssignees.filter((m) => getRoleStature(m.role) < actorStature),
    [teamAssignees, actorStature]
  );

  const activeWorkloadMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tasks) {
      if (t.status === 'Done') continue;
      const emailKey = (t.assigneeEmail || '').trim().toLowerCase();
      if (emailKey) {
        map[emailKey] = (map[emailKey] || 0) + 1;
        continue;
      }
      const matched = teamAssignees.find(
        (m) => m.name.toLowerCase() === (t.assignee || '').trim().toLowerCase()
      );
      if (matched) {
        const k = matched.email.toLowerCase();
        map[k] = (map[k] || 0) + 1;
      }
    }
    return map;
  }, [tasks, teamAssignees]);

  const handleSmartAssignAllButton = async () => {
    if (!canAssignTasks || isApplyingDrafts) return;

    // Second click: apply all drafted assignments
    if (assignmentDrafts && assignmentDrafts.length > 0) {
      setIsApplyingDrafts(true);
      try {
        await Promise.all(
          assignmentDrafts.map((d) =>
            handleUpdateTaskField(d.taskId, {
              assignee: d.assignee,
              assigneeEmail: d.assigneeEmail,
            })
          )
        );
        addNotification({
          type: 'quest',
          title: `Assigned ${assignmentDrafts.length} Quest${assignmentDrafts.length === 1 ? '' : 's'}`,
          message: assignmentDrafts.map((d) => `${d.taskId} → ${d.assignee}`).slice(0, 3).join(', '),
        });
        setAwardNotification({
          message: `Assigned ${assignmentDrafts.length} task${assignmentDrafts.length === 1 ? '' : 's'} to freest relevant members`,
          xp: 0,
        });
        setTimeout(() => setAwardNotification(null), 4000);
        setAssignmentDrafts(null);
      } finally {
        setIsApplyingDrafts(false);
      }
      return;
    }

    // First click: find freest relevant lower-stature person for each open task & create draft
    if (lowerStatureAssignees.length === 0) {
      setAwardNotification({
        message: 'No team members lower in stature are available to assign.',
        xp: 0,
      });
      setTimeout(() => setAwardNotification(null), 3500);
      return;
    }

    const simulatedWorkload: Record<string, number> = { ...activeWorkloadMap };
    const candidateTasks = tasks.filter(
      (t) =>
        t.status !== 'Done' &&
        (t.status === 'Backlog' || !t.assignee || t.assignee.toLowerCase() === 'unassigned')
    );
    const targetTasks =
      candidateTasks.length > 0 ? candidateTasks : tasks.filter((t) => t.status !== 'Done');

    const drafts: AssignmentDraftItem[] = [];
    for (const task of targetTasks) {
      const pick = pickBestAssigneeForTask(task, lowerStatureAssignees, simulatedWorkload);
      if (!pick) continue;
      const emailLow = pick.member.email.toLowerCase();
      simulatedWorkload[emailLow] = (simulatedWorkload[emailLow] || 0) + 1;
      drafts.push({
        taskId: task.taskId,
        taskTitle: task.title,
        assignee: pick.member.name,
        assigneeEmail: pick.member.email,
        role: pick.member.role,
        activeCount: pick.activeCount,
        reason: pick.reason,
      });
    }

    if (drafts.length === 0) {
      setAwardNotification({ message: 'No open tasks available to draft assignments.', xp: 0 });
      setTimeout(() => setAwardNotification(null), 3000);
      return;
    }
    setAssignmentDrafts(drafts);
  };

  const handleDrawerSmartAssignButton = async () => {
    if (!selectedTask || !canAssignTasks) return;

    // Second click: assign the drafted person to this task
    if (drawerAssigneeDraft) {
      await handleUpdateTaskField(selectedTask.taskId, {
        assignee: drawerAssigneeDraft.name,
        assigneeEmail: drawerAssigneeDraft.email,
      });
      setDrawerAssigneeDraft(null);
      return;
    }

    // First click: pick relevant, freest lower-stature member & preview draft
    const pick = pickBestAssigneeForTask(selectedTask, lowerStatureAssignees, activeWorkloadMap);
    if (!pick) {
      setAwardNotification({
        message: 'No members lower in stature available for assignment.',
        xp: 0,
      });
      setTimeout(() => setAwardNotification(null), 3500);
      return;
    }
    setDrawerAssigneeDraft({
      name: pick.member.name,
      email: pick.member.email,
      role: pick.member.role,
      activeCount: pick.activeCount,
      reason: pick.reason,
    });
  };

  const filteredTasks = useMemo(() => tasks.filter(t => {
    if (statusFilter === 'My Tasks') {
      return (
        (user?.email && (t.assigneeEmail || '').toLowerCase() === user.email.toLowerCase()) ||
        (user?.name && (t.assignee || '').toLowerCase().includes(user.name.toLowerCase()))
      );
    }
    if (statusFilter !== 'All' && t.status !== statusFilter) return false;
    if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.assignee || '').toLowerCase().includes(q) ||
        (t.taskId || '').toLowerCase().includes(q) ||
        (t.tags || []).some(tag => tag.toLowerCase().includes(q))
      );
    }
    return true;
  }), [tasks, statusFilter, priorityFilter, searchQuery, user?.email, user?.name]);

  if (isLoading) {
    return <TasksSkeleton />;
  }

  return (
    <div className="min-h-screen bg-zinc-50/50 dark:bg-zinc-950 pb-12">

      {/* Top Header */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
              Work & Delivery › Tasks & Quests
            </p>
            <h1 className="text-lg font-bold text-zinc-950 dark:text-white mt-0.5">
              Engineering Work Queue & XP Bounty Board
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {/* View Mode Toggle */}
            <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-md text-xs font-medium transition-colors ${viewMode === 'table' ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white ' : 'text-zinc-400 hover:text-zinc-700'
                  }`}
                title="Table List View"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`p-1.5 rounded-md text-xs font-medium transition-colors ${viewMode === 'board' ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white ' : 'text-zinc-400 hover:text-zinc-700'
                  }`}
                title="Kanban Board View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

            {canAssignTasks && (
              <button
                type="button"
                disabled={isApplyingDrafts}
                onClick={() => void handleSmartAssignAllButton()}
                title={
                  assignmentDrafts
                    ? 'Click again to assign all drafted tasks'
                    : 'Find freest lower-stature members with relevant roles and draft assignments'
                }
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  assignmentDrafts
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90'
                }`}
              >
                {isApplyingDrafts ? (
                  <QuestoLoader size="xs" tone="white" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {assignmentDrafts
                    ? `Confirm & Assign (${assignmentDrafts.length})`
                    : 'Auto-Assign Draft'}
                </span>
              </button>
            )}

            <button
              onClick={() => {
                setNewTaskStatus('Backlog');
                setShowCreateModal(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors "
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Quest</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6 space-y-5">

        {/* Sprint Quest Strip (calm engineering surface, XP amber badge only) */}
        <div className="p-5 rounded-xl bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-md bg-[#EEF2FF] dark:bg-[rgba(129,140,248,0.12)] text-[#4F46E5] dark:text-[#818CF8]">
                <Zap className="w-3.5 h-3.5" strokeWidth={1.5} />
              </span>
              <h2 className="text-sm font-bold text-[#18181B] dark:text-[#FAFAFA]">
                Sprint Quest Delivery Tracker
              </h2>
              <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-[#B45309] dark:bg-[#F59E0B]/15 dark:text-[#FBBF24] border border-amber-200/80 dark:border-[#F59E0B]/30">
                +{totalBountyPool} XP Pool
              </span>
            </div>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Complete assigned quests to ship sprint deliverables and earn engineering XP.
            </p>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <div className="text-xs font-bold text-[#18181B] dark:text-[#FAFAFA]">
                {user?.name || 'Workspace Queue'} ({user?.role?.replace('_', ' ') || 'Member'})
              </div>
              <div className="text-[11px] text-[#71717A] font-mono tabular-nums">
                {counts.done} / {counts.total} Quests Completed ({completionRate}%)
              </div>
            </div>
            <div className="w-28 h-2 bg-[#F4F4F5] dark:bg-[#27272A] rounded-full overflow-hidden">
              <div className="h-full bg-[#4F46E5] dark:bg-[#818CF8] rounded-full transition-ui" style={{ width: `${completionRate}%` }} />
            </div>
          </div>
        </div>

        {assignmentDrafts && assignmentDrafts.length > 0 && (
          <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <h3 className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                    Assignment Draft Ready ({assignmentDrafts.length} task{assignmentDrafts.length === 1 ? '' : 's'})
                  </h3>
                  <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                    Matched by relevant role &amp; lowest active workload (strictly lower stature than {user?.role?.replace(/_/g, ' ')}). Click <strong>Confirm &amp; Assign</strong> to apply.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssignmentDrafts(null)}
                  className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-500/30 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-white/60 dark:hover:bg-zinc-900/40 cursor-pointer"
                >
                  Discard Draft
                </button>
                <button
                  type="button"
                  disabled={isApplyingDrafts}
                  onClick={() => void handleSmartAssignAllButton()}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isApplyingDrafts ? 'Assigning...' : `Confirm & Assign (${assignmentDrafts.length})`}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {assignmentDrafts.map((d) => (
                <div
                  key={d.taskId}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-indigo-100 dark:border-zinc-800 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[10px] text-zinc-400 mr-1.5">{d.taskId}</span>
                    <span className="font-semibold text-zinc-900 dark:text-white truncate">{d.taskTitle}</span>
                    <p className="text-[10px] text-zinc-400 truncate mt-0.5">{d.reason}</p>
                  </div>
                  <span className="shrink-0 px-2 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold whitespace-nowrap">
                    → {d.assignee} ({d.role.replace(/_/g, ' ')})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sculpted 6-Cell Apple Hairline KPI Strip */}
        <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          {[
            {
              filterKey: 'All',
              label: 'Total Items',
              value: counts.total,
              dot: 'bg-zinc-400',
              meta: `${counts.total - counts.done} open`,
            },
            {
              filterKey: 'Backlog',
              label: 'Backlog',
              value: counts.backlog,
              dot: 'bg-zinc-400',
              meta: `${counts.total > 0 ? Math.round((counts.backlog / counts.total) * 100) : 0}%`,
            },
            {
              filterKey: 'Ready',
              label: 'Ready',
              value: counts.ready,
              dot: 'bg-amber-400',
              meta: `${counts.total > 0 ? Math.round((counts.ready / counts.total) * 100) : 0}%`,
            },
            {
              filterKey: 'In Progress',
              label: 'In Progress',
              value: counts.inProgress,
              dot: 'bg-blue-500',
              meta: `${counts.total > 0 ? Math.round((counts.inProgress / counts.total) * 100) : 0}%`,
            },
            {
              filterKey: 'In Review',
              label: 'In Review',
              value: counts.inReview,
              dot: 'bg-purple-500',
              meta: `${counts.total > 0 ? Math.round((counts.inReview / counts.total) * 100) : 0}%`,
            },
            {
              filterKey: 'Done',
              label: 'Done',
              value: counts.done,
              dot: 'bg-emerald-500',
              meta: `${completionRate}%`,
            },
          ].map((kpi) => {
            const isSelected = statusFilter === kpi.filterKey;
            return (
              <button
                key={kpi.label}
                type="button"
                onClick={() => setStatusFilter(isSelected && kpi.filterKey !== 'All' ? 'All' : kpi.filterKey)}
                className={`px-4 py-3.5 text-left flex flex-col justify-between gap-2 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-white dark:bg-zinc-900'
                    : 'bg-white/75 hover:bg-white dark:bg-zinc-900/70 dark:hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
                    {kpi.label}
                  </span>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${kpi.dot}`} />
                </div>
                <div className="flex items-baseline justify-between gap-2 w-full">
                  <span className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white leading-none">
                    {kpi.value}
                  </span>
                  <span className="text-[11px] font-medium tabular-nums text-zinc-400 dark:text-zinc-500">
                    {kpi.meta}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Filter bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Quick status tabs */}
          <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-xl p-0.5 gap-0.5 overflow-x-auto">
            {['All', 'My Tasks', 'Backlog', 'Ready', 'In Progress', 'In Review', 'Done'].map(s => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap ${statusFilter === s
                  ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white '
                  : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                  }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search title, ID, tag..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* ── View 1: KANBAN BOARD VIEW ── */}
        {viewMode === 'board' && (
          <div className="flex gap-4 overflow-x-auto pb-4 items-stretch xl:grid xl:grid-cols-5 xl:overflow-visible xl:pb-0 xl:items-start">
            {STATUSES.map(statusCol => {
              const colTasks = filteredTasks.filter(t => t.status === statusCol);
              const sm = STATUS_META[statusCol];
              const draggedTask = draggedTaskId ? tasks.find(t => t.taskId === draggedTaskId) : undefined;
              const isDropTarget = dragOverColumn === statusCol && draggedTask?.status !== statusCol;

              return (
                <div
                  key={statusCol}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverColumn !== statusCol) setDragOverColumn(statusCol);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverColumn(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const droppedId = e.dataTransfer.getData('text/plain') || draggedTaskId;
                    setDraggedTaskId(null);
                    setDragOverColumn(null);
                    if (!droppedId) return;
                    const existing = tasks.find(t => t.taskId === droppedId);
                    if (existing && existing.status !== statusCol) {
                      handleStatusChange(droppedId, statusCol);
                    }
                  }}
                  className={`w-[min(82vw,280px)] shrink-0 xl:w-auto xl:shrink rounded-2xl p-3 space-y-2.5 min-h-[420px] flex flex-col border transition-all ${isDropTarget
                    ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-500 ring-2 ring-indigo-500/25'
                    : 'bg-zinc-100/70 dark:bg-zinc-900/40 border-zinc-200/80 dark:border-zinc-800/80'
                    }`}
                >
                  <div className="flex-1 flex flex-col">
                    {/* Column Header */}
                    <div className="flex items-center justify-between px-1 pb-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`p-1 rounded-md ${sm.color}`}>{sm.icon}</span>
                        <h3 className="text-xs font-bold text-zinc-900 dark:text-white">{statusCol}</h3>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-medium tabular-nums text-zinc-500 bg-white dark:bg-zinc-800 px-1.5 py-0.5 rounded-md border border-zinc-200/60 dark:border-zinc-700/60">
                          {colTasks.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewTaskStatus(statusCol);
                            setShowCreateModal(true);
                          }}
                          title={`Add quest to ${statusCol}`}
                          className="w-6 h-6 rounded-lg hover:bg-white dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isDropTarget && (
                      <div className="mb-2.5 py-2.5 px-3 rounded-xl border-2 border-dashed border-indigo-400 dark:border-indigo-500 bg-white/70 dark:bg-zinc-900/70 text-center text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        Drop card to move to {statusCol}
                      </div>
                    )}

                    {/* Tasks in column */}
                    <div className="space-y-2.5 flex-1">
                      {colTasks.map(task => {
                        const priorityMeta = PRIORITY_META[task.priority] || PRIORITY_META['P3 - Low'];
                        const isDragging = draggedTaskId === task.taskId;
                        const isBlocked = task.status !== 'Done' && (Boolean(task.blockerDetails) || task.priority === 'P0 - Blocker');
                        const isTrial = task.tags?.includes('trial-quest') || task.taskId.startsWith('QST-TRL-');
                        const linkedPr = linkedPrMap[task.taskId.toUpperCase()];
                        const taskVerification = verificationMap[task.taskId.toUpperCase()];
                        const initials = (task.assignee || 'U')
                          .split(/\s+/)
                          .map((p) => p[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase();

                        return (
                          <div
                            key={task.taskId}
                            draggable
                            onDragStart={(e) => {
                              setDraggedTaskId(task.taskId);
                              e.dataTransfer.setData('text/plain', task.taskId);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggedTaskId(null);
                              setDragOverColumn(null);
                            }}
                            onClick={() => setSelectedTask(task)}
                            className={`p-3.5 rounded-xl bg-white dark:bg-zinc-900 border  hover:border-indigo-400 dark:hover:border-indigo-500 hover: cursor-grab active:cursor-grabbing transition-all space-y-2.5 group select-none ${
                              isBlocked
                                ? 'border-rose-300/90 dark:border-rose-500/40 ring-1 ring-rose-200/60 dark:ring-rose-500/20'
                                : 'border-zinc-200/80 dark:border-zinc-800'
                            } ${isDragging ? 'opacity-45 scale-[0.98] ring-2 ring-indigo-500/40' : ''}`}
                          >
                            {/* Top Meta Row */}
                            <div className="flex items-center justify-between gap-1.5 text-[10px]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <GripVertical className="w-3 h-3 text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 shrink-0" />
                                <span className="font-semibold text-zinc-400 tabular-nums truncate">{task.taskId}</span>
                                {isTrial && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-semibold shrink-0">
                                    Trial
                                  </span>
                                )}
                              </div>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${priorityMeta.color}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${priorityMeta.dot}`} />
                                {task.priority.split(' - ')[0]}
                              </span>
                            </div>

                            {/* Title */}
                            <h4 className="text-[13px] font-semibold text-zinc-950 dark:text-white leading-snug line-clamp-2">
                              {task.title.replace(/^\[Trial\]\s*/i, '')}
                            </h4>

                            {/* Linked GitHub Repo, PR & Verification Pills */}
                            {(task.repo || linkedPr || taskVerification) && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {task.repo && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200/80 dark:border-zinc-700">
                                    {task.repo}
                                  </span>
                                )}
                                {linkedPr && (
                                  <a
                                    href={linkedPr.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                                      linkedPr.state === 'merged'
                                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-500/25'
                                        : 'bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200/80 dark:border-purple-500/25'
                                    }`}
                                  >
                                    <GitPullRequest className="w-2.5 h-2.5" />
                                    <span>PR #{linkedPr.prNumber} · {linkedPr.state.replace('_', ' ')}</span>
                                  </a>
                                )}
                                {taskVerification && <VerificationPill report={taskVerification} compact />}
                              </div>
                            )}

                            {/* Clean Single-Line Footer: Avatar + Name | XP + Compact Quick Transition */}
                            <div
                              className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 text-[10px]"
                              onClick={e => e.stopPropagation()}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-[9px] font-bold text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0">
                                  {initials}
                                </span>
                                <span className="text-zinc-600 dark:text-zinc-300 font-medium truncate">
                                  {task.assignee.split(' ')[0]}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-amber-600 dark:text-amber-400 font-bold tabular-nums">
                                  +{task.xpBounty} XP
                                </span>

                                {task.status === 'Backlog' && (
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(task.taskId, 'Ready')}
                                    className="px-2 py-0.5 rounded-md font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 transition-colors cursor-pointer"
                                  >
                                    Ready →
                                  </button>
                                )}
                                {task.status === 'Ready' && (
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(task.taskId, 'In Progress')}
                                    className="px-2 py-0.5 rounded-md font-semibold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition-colors cursor-pointer"
                                  >
                                    Start →
                                  </button>
                                )}
                                {task.status === 'In Progress' && (
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(task.taskId, 'In Review')}
                                    className="px-2 py-0.5 rounded-md font-semibold text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-500/15 hover:bg-purple-100 dark:hover:bg-purple-500/25 transition-colors cursor-pointer"
                                  >
                                    Review →
                                  </button>
                                )}
                                {task.status === 'In Review' && (
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(task.taskId, 'Done')}
                                    className="px-2 py-0.5 rounded-md font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors cursor-pointer"
                                  >
                                    Approve ✓
                                  </button>
                                )}
                                {task.status === 'Done' && (
                                  <span
                                    title="XP Awarded"
                                    className="w-5 h-5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center"
                                  >
                                    <Check className="w-3 h-3" />
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {colTasks.length === 0 && (
                        <div className="h-44 rounded-xl border border-dashed border-zinc-200/90 dark:border-zinc-800 flex flex-col items-center justify-center gap-2 text-center px-3">
                          <p className="text-[11px] font-medium text-zinc-400">
                            No quests in {statusCol}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setNewTaskStatus(statusCol);
                              setShowCreateModal(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:border-indigo-400 hover:text-indigo-600 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add quest</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── View 2: TABLE LIST VIEW ── */}
        {viewMode === 'table' && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden ">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40">
                    <th className="text-left px-5 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-28">ID</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Title & Objective</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-36">Assignee</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-32">Priority</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-32">Status</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-24">Bounty</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-28">Deadline</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-20">Tags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-16 text-zinc-400">
                        <div className="flex flex-col items-center gap-2">
                          <CheckCircle2 className="w-8 h-8 text-zinc-300 dark:text-zinc-700" />
                          <p className="font-semibold text-zinc-700 dark:text-zinc-300">No tasks match your filters</p>
                          <p className="text-xs">Try clearing search or create a new quest</p>
                        </div>
                      </td>
                    </tr>
                  ) : filteredTasks.map(task => {
                    const priorityMeta = PRIORITY_META[task.priority] || PRIORITY_META['P3 - Low'];
                    const statusMeta = STATUS_META[task.status] || STATUS_META['Backlog'];
                    const isBlocked = task.status !== 'Done' && (Boolean(task.blockerDetails) || task.priority === 'P0 - Blocker');

                    return (
                      <tr
                        key={task.taskId}
                        onClick={() => setSelectedTask(task)}
                        className={`h-11 hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] transition-ui cursor-pointer group ${isBlocked ? 'border-l-2 border-l-[#DC2626]' : ''
                          }`}
                      >
                        {/* Task ID */}
                        <td className="px-5 py-3.5">
                          <span className="font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                            {task.taskId}
                          </span>
                        </td>

                        {/* Title */}
                        <td className="px-4 py-3.5 max-w-sm">
                          <p className="font-semibold text-zinc-900 dark:text-white truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {task.title}
                          </p>
                          {task.description && (
                            <p className="text-zinc-400 text-[11px] mt-0.5 truncate">{task.description}</p>
                          )}
                        </td>

                        {/* Assignee */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-[#4F46E5] dark:bg-[#818CF8] flex items-center justify-center text-white dark:text-[#09090B] font-bold text-[9px] shrink-0">
                              {(task.assignee || 'Unassigned').split(' ').map(n => n[0]).join('').slice(0, 2)}
                            </div>
                            <span className="text-zinc-700 dark:text-zinc-300 truncate">{(task.assignee || 'Unassigned').split(' ')[0]}</span>
                          </div>
                        </td>

                        {/* Priority */}
                        <td className="px-4 py-3.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 flex items-center gap-1 w-fit ${priorityMeta.color}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${priorityMeta.dot}`} />
                            {task.priority.split(' - ')[0]}
                          </span>
                        </td>

                        {/* Status dropdown */}
                        <td className="px-4 py-3.5 relative" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setOpenStatusDropdown(openStatusDropdown === task.taskId ? null : task.taskId)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 flex items-center gap-1.5 w-fit cursor-pointer hover:opacity-80 transition-opacity ${statusMeta.color}`}
                          >
                            {statusMeta.icon}
                            {task.status}
                            <ChevronDown className="w-2.5 h-2.5 ml-0.5" />
                          </button>
                          {openStatusDropdown === task.taskId && (
                            <div className="absolute z-30 top-full left-0 mt-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.08)] overflow-hidden min-w-36">
                              {STATUSES.map(s => {
                                const sm = STATUS_META[s];
                                return (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() => handleStatusChange(task.taskId, s)}
                                    className={`w-full text-left px-3 py-2 text-xs font-medium flex items-center gap-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors ${s === task.status ? 'opacity-50 cursor-default' : ''
                                      }`}
                                  >
                                    <span className="inline-flex items-center">{sm.icon}</span>
                                    <span className="text-zinc-700 dark:text-zinc-300">{s}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </td>

                        {/* XP Bounty */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1">
                            <Award className="w-3.5 h-3.5 text-amber-500" />
                            <span className="font-mono font-bold text-amber-600 dark:text-amber-400">+{task.xpBounty} XP</span>
                          </div>
                        </td>

                        {/* Deadline */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400 font-mono text-[11px]">
                            <Clock className="w-3 h-3" />
                            <span>{task.deadline?.split(' ')[0] ?? '—'}</span>
                          </div>
                        </td>

                        {/* Tags */}
                        <td className="px-4 py-3.5">
                          <div className="flex gap-1 flex-wrap">
                            {(task.tags || []).slice(0, 1).map(tag => (
                              <span key={tag} className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[10px] font-mono">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {/* ── TASK DETAIL SLIDE-OVER DRAWER (Linear × Apple Executive Issue Drawer) ── */}
      {selectedTask && (() => {
        const taskCriteria = subtasks[selectedTask.taskId] || DEFAULT_SUBTASKS;
        const verifiedCount = taskCriteria.filter((s) => s.done).length;
        const taskComments = comments[selectedTask.taskId] || [];
        const taskDeadlineIso = (selectedTask.deadline || '').split(' ')[0] || '';
        const hasBlocker =
          selectedTask.status !== 'Done' &&
          (Boolean(selectedTask.blockerDetails) || selectedTask.priority === 'P0 - Blocker');

        return (
          <div className="fixed inset-0 z-50 overflow-hidden">
            <div
              className="absolute inset-0 bg-black/40 transition-ui"
              onClick={() => {
                setSelectedTask(null);
                setShowBlockerEditor(false);
              }}
            />
            <div className="fixed inset-y-0 right-0 max-w-full w-full sm:w-auto flex pl-4 sm:pl-10">
              <div className="w-full sm:w-screen max-w-xl bg-[#FFFFFF] dark:bg-[#18181B] border-l border-[#E4E4E7] dark:border-[#27272A] shadow-[0_8px_24px_rgba(0,0,0,0.08)] flex flex-col justify-between">
                {/* Drawer Header + Interactive 5-Stage Pipeline Bar */}
                <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5 shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 rounded-full">
                          {selectedTask.taskId}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ring-1 ${PRIORITY_META[selectedTask.priority]?.color}`}>
                          {selectedTask.priority}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold font-mono">
                          <Award className="w-3 h-3" />
                          +{selectedTask.xpBounty} XP
                        </span>
                      </div>

                      <input
                        type="text"
                        value={selectedTask.title}
                        onChange={(e) =>
                          setSelectedTask((prev) => (prev ? { ...prev, title: e.target.value } : null))
                        }
                        onBlur={(e) => {
                          const clean = e.target.value.trim();
                          if (clean) void handleUpdateTaskField(selectedTask.taskId, { title: clean });
                        }}
                        className="w-full text-base font-bold tracking-tight text-zinc-950 dark:text-white bg-transparent outline-none rounded-lg px-1 -mx-1 py-0.5 focus:bg-zinc-50 dark:focus:bg-zinc-800/60"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTask(null);
                        setShowBlockerEditor(false);
                      }}
                      className="p-2 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                      aria-label="Close drawer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Read-Only Apple / Airbnb Minimalist Segmented Progress Bar */}
                  {(() => {
                    const stageIndex = Math.max(0, STATUSES.indexOf(selectedTask.status));
                    const isDone = selectedTask.status === 'Done';
                    const progressPct = Math.round(((stageIndex + 1) / STATUSES.length) * 100);
                    const fillClass = isDone ? 'bg-emerald-500' : 'bg-zinc-900 dark:bg-white';

                    return (
                      <div
                        className="pt-1 select-none pointer-events-none"
                        aria-label={`Quest progress: ${selectedTask.status} (${progressPct}%)`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                              {selectedTask.status}
                            </span>
                            <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                              · Step {stageIndex + 1} of {STATUSES.length}
                            </span>
                            {hasBlocker && (
                              <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[10px] font-medium">
                                <span className="w-1 h-1 rounded-full bg-rose-500" />
                                Blocked
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium tabular-nums ${
                              isDone
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {progressPct}%
                          </span>
                        </div>

                        <div className="grid grid-cols-5 gap-1.5">
                          {STATUSES.map((st, idx) => {
                            const completed = idx < stageIndex || (isDone && idx === stageIndex);
                            const active = idx === stageIndex && !isDone;
                            const fillWidth = completed ? '100%' : active ? '68%' : '0%';

                            return (
                              <div key={st} className="flex flex-col gap-1.5">
                                <div className="h-[5px] w-full rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ease-out ${fillClass}`}
                                    style={{ width: fillWidth }}
                                  />
                                </div>
                                <span
                                  className={`text-[10.5px] leading-none tracking-[-0.01em] text-center truncate ${
                                    isDone && idx === stageIndex
                                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                      : active
                                        ? 'font-semibold text-zinc-950 dark:text-white'
                                        : completed
                                          ? 'font-medium text-zinc-500 dark:text-zinc-400'
                                          : 'font-normal text-zinc-400/75 dark:text-zinc-600'
                                  }`}
                                >
                                  {st}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Drawer Body Scroll */}
                <div className="flex-1 p-6 space-y-5 overflow-y-auto bg-[#FAFAFB] dark:bg-zinc-950/60 text-xs">
                  {/* Task Metadata Properties Grid (Assignee, Priority, Deadline, Status) */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block">
                      Quest Properties & Ownership
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="text-[10px] font-medium text-zinc-400">
                            Assignee (lower stature)
                          </label>
                          {canAssignTasks && (
                            <button
                              type="button"
                              onClick={() => void handleDrawerSmartAssignButton()}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors cursor-pointer ${
                                drawerAssigneeDraft
                                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  : 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
                              }`}
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>{drawerAssigneeDraft ? 'Assign Draft' : 'Auto-Pick'}</span>
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <select
                            value={selectedTask.assignee}
                            disabled={!canAssignTasks}
                            onChange={(e) => {
                              if (!canAssignTasks) return;
                              const nextName = e.target.value;
                              const match = lowerStatureAssignees.find((m) => m.name === nextName);
                              setDrawerAssigneeDraft(null);
                              void handleUpdateTaskField(selectedTask.taskId, {
                                assignee: nextName,
                                assigneeEmail: match?.email || selectedTask.assigneeEmail,
                              });
                            }}
                            className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          >
                            {!lowerStatureAssignees.some((m) => m.name === selectedTask.assignee) && (
                              <option value={selectedTask.assignee}>{selectedTask.assignee}</option>
                            )}
                            {lowerStatureAssignees.map((m) => (
                              <option key={m.email} value={m.name}>
                                {m.name} ({m.role.replace(/_/g, ' ')})
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>
                        {drawerAssigneeDraft && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-[10px] text-emerald-800 dark:text-emerald-300">
                            <span className="truncate">
                              Draft: <strong>{drawerAssigneeDraft.name}</strong> ({drawerAssigneeDraft.reason})
                            </span>
                            <button
                              type="button"
                              onClick={() => setDrawerAssigneeDraft(null)}
                              className="text-emerald-700/70 hover:text-emerald-900 shrink-0 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-zinc-400 block mb-1">
                          Priority Level
                        </label>
                        <div className="relative">
                          <select
                            value={selectedTask.priority}
                            disabled={!canAssignTasks}
                            onChange={(e) => {
                              if (!canAssignTasks) return;
                              const nextPriority = e.target.value as TaskItem['priority'];
                              const nextXp =
                                nextPriority === 'P0 - Blocker'
                                  ? 100
                                  : nextPriority === 'P1 - High'
                                  ? 60
                                  : nextPriority === 'P2 - Medium'
                                  ? 30
                                  : 15;
                              void handleUpdateTaskField(selectedTask.taskId, {
                                priority: nextPriority,
                                xpBounty: nextXp,
                              });
                            }}
                            className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          >
                            {PRIORITIES.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-zinc-400 block mb-1">
                          Target Deadline
                        </label>
                        <DatePicker
                          value={taskDeadlineIso}
                          onChange={(iso) =>
                            void handleUpdateTaskField(selectedTask.taskId, {
                              deadline: iso ? `${iso} 18:00:00` : '',
                            })
                          }
                          align="left"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-medium text-zinc-400 block mb-1">
                          Status Column
                        </label>
                        <div className="relative">
                          <select
                            value={selectedTask.status}
                            onChange={(e) =>
                              void handleStatusChange(selectedTask.taskId, e.target.value as TaskItem['status'])
                            }
                            className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400 cursor-pointer"
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] font-medium text-zinc-400">
                            GitHub Repository (owner/repo)
                          </label>
                          {githubStatus?.connected ? (
                            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                              OAuth: @{githubStatus.githubLogin} ✓
                            </span>
                          ) : githubStatus?.oauthReady ? (
                            <a
                              href={ApiService.getGitHubOAuthUrl(user?.email, '/app/tasks')}
                              className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              Connect GitHub OAuth →
                            </a>
                          ) : (
                            <Link
                              to="/app/settings"
                              className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              Connect GitHub OAuth →
                            </Link>
                          )}
                        </div>
                        <input
                          type="text"
                          list="questo-github-repos"
                          value={selectedTask.repo || ''}
                          onChange={(e) =>
                            setSelectedTask((prev) => (prev ? { ...prev, repo: e.target.value } : null))
                          }
                          onBlur={(e) =>
                            void handleUpdateTaskField(selectedTask.taskId, {
                              repo: e.target.value.trim(),
                            })
                          }
                          placeholder="owner/repo (e.g. Atofinite5/QuestO)"
                          className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400"
                        />
                        <datalist id="questo-github-repos">
                          {(githubStatus?.repos || ['Atofinite5/QuestO']).map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                      </div>
                    </div>

                    {/* Tags */}
                    <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center gap-1.5">
                      <Tag className="w-3 h-3 text-zinc-400 mr-0.5" />
                      {(selectedTask.tags || []).map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateTaskField(selectedTask.taskId, {
                                tags: (selectedTask.tags || []).filter((t) => t !== tag),
                              })
                            }
                            className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={drawerTagInput}
                        onChange={(e) => setDrawerTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = drawerTagInput.trim().toLowerCase();
                            if (clean && !(selectedTask.tags || []).includes(clean)) {
                              void handleUpdateTaskField(selectedTask.taskId, {
                                tags: [...(selectedTask.tags || []), clean],
                              });
                            }
                            setDrawerTagInput('');
                          }
                        }}
                        placeholder="+ Add tag"
                        className="w-24 bg-transparent px-1.5 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 placeholder:text-zinc-400 outline-none"
                      />
                    </div>
                  </div>

                  {/* Editable Objective & Technical Scope */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        Objective & Technical Scope
                      </span>
                      <div className="flex items-center gap-2">
                        <VoiceMicButton
                          label="Dictate"
                          promptHint="Engineering task objective and technical scope."
                          onTranscript={(t) => {
                            const nextDesc = selectedTask.description?.trim()
                              ? `${selectedTask.description.trim()} ${t}`
                              : t;
                            setSelectedTask((prev) =>
                              prev ? { ...prev, description: nextDesc } : null
                            );
                            void handleUpdateTaskField(selectedTask.taskId, { description: nextDesc });
                          }}
                        />
                        <span className="text-[10px] text-zinc-400">Auto-saves on blur</span>
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      value={selectedTask.description || ''}
                      onChange={(e) =>
                        setSelectedTask((prev) =>
                          prev ? { ...prev, description: e.target.value } : null
                        )
                      }
                      onBlur={(e) =>
                        void handleUpdateTaskField(selectedTask.taskId, {
                          description: e.target.value.trim(),
                        })
                      }
                      placeholder="Document architecture specs, acceptance scope, or API contracts..."
                      className="w-full px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 outline-none focus:border-indigo-400 resize-y"
                    />
                  </div>

                  {/* Blocker Flag & Unblocking Card */}
                  {hasBlocker ? (
                    <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-800 dark:text-rose-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-xs">
                          <ShieldAlert className="w-4 h-4 text-rose-600" />
                          <span>Active Blocker / Risk</span>
                        </div>
                        {selectedTask.blockerDetails && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateTaskField(selectedTask.taskId, { blockerDetails: '' })
                            }
                            className="px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-zinc-900 text-[10px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-white cursor-pointer"
                          >
                            Clear Blocker
                          </button>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed">
                        {selectedTask.blockerDetails || 'Flagged as P0 Blocker — requires immediate engineering unblock.'}
                      </p>
                    </div>
                  ) : showBlockerEditor ? (
                    <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-500/30 space-y-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-600 block">
                        Flag Dependency Blocker
                      </span>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={drawerBlockerDraft}
                          onChange={(e) => setDrawerBlockerDraft(e.target.value)}
                          placeholder="Describe external dependency or blocked resource..."
                          className="flex-1 px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-rose-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (drawerBlockerDraft.trim()) {
                              void handleUpdateTaskField(selectedTask.taskId, {
                                blockerDetails: drawerBlockerDraft.trim(),
                              });
                            }
                            setDrawerBlockerDraft('');
                            setShowBlockerEditor(false);
                          }}
                          className="px-3.5 py-1.5 rounded-full bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Flag
                        </button>
                      </div>
                    </div>
                  ) : (
                    selectedTask.status !== 'Done' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowBlockerEditor(true)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>Flag Blocker on this Quest</span>
                        </button>
                      </div>
                    )
                  )}

                  {/* Independent Work, PR & Code Quality Check */}
                  <VerificationAuditCard
                    title="Independent Work, PR & Code Quality Check"
                    report={verificationMap[selectedTask.taskId.toUpperCase()]}
                    isVerifying={verifyingTaskId === selectedTask.taskId}
                    allowPrInput
                    onVerify={(prUrl) => void handleVerifyTask(selectedTask.taskId, prUrl, selectedTask.repo)}
                  />

                  {/* Acceptance Criteria Checklist */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5 text-indigo-500" />
                        Acceptance Criteria Checklist
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] text-zinc-600 dark:text-zinc-300 font-mono font-semibold">
                        {verifiedCount} / {taskCriteria.length} Verified
                      </span>
                    </div>

                    {taskCriteria.length === 0 ? (
                      <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-dashed border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-zinc-400">
                          No criteria defined yet for this quest.
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSeedDefaultChecklist(selectedTask.taskId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Add Standard DoD Checks</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {taskCriteria.map((sub) => (
                          <div
                            key={sub.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 group"
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleSubtask(selectedTask.taskId, sub.id)}
                              className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                            >
                              <span
                                className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                  sub.done
                                    ? 'bg-emerald-500 border-emerald-500 text-white'
                                    : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                                }`}
                              >
                                {sub.done && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span
                                className={`text-xs truncate ${
                                  sub.done
                                    ? 'line-through text-zinc-400'
                                    : 'text-zinc-800 dark:text-zinc-200 font-medium'
                                }`}
                              >
                                {sub.text}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveSubtask(selectedTask.taskId, sub.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-rose-500 cursor-pointer"
                              aria-label="Remove criterion"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-0.5">
                      <input
                        type="text"
                        placeholder="Add acceptance criterion..."
                        value={newSubtaskText}
                        onChange={(e) => setNewSubtaskText(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddSubtask(selectedTask.taskId)}
                        className="flex-1 px-3 py-2 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddSubtask(selectedTask.taskId)}
                        className="px-4 py-2 bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 rounded-full text-xs font-semibold cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  {/* Engineering Audit & Discussion */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
                        Engineering Notes & Review Log
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono">
                        {taskComments.length} {taskComments.length === 1 ? 'note' : 'notes'}
                      </span>
                    </div>

                    {taskComments.length === 0 ? (
                      <p className="text-[11px] text-zinc-400 py-1">
                        Log PR links, architecture trade-offs, or review notes below.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-40 overflow-y-auto">
                        {taskComments.map((c, i) => (
                          <div
                            key={i}
                            className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800 space-y-1"
                          >
                            <div className="flex items-center justify-between text-[10px] text-zinc-400">
                              <span className="font-semibold text-zinc-800 dark:text-zinc-200">{c.user}</span>
                              <span>{c.time}</span>
                            </div>
                            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">{c.text}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Post engineering note or PR link..."
                        value={newCommentText}
                        onChange={(e) => setNewCommentText(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddComment(selectedTask.taskId)}
                        className="flex-1 px-3 py-2 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(selectedTask.taskId)}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>Post</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Drawer Footer */}
                <div className="px-6 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                    <span>Created {selectedTask.createdAt?.split(' ')[0] || '—'}</span>
                    {drawerSavedAt && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        • Synced {drawerSavedAt}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTask(null);
                      setShowBlockerEditor(false);
                    }}
                    className="px-5 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-semibold  cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── CREATE QUEST MODAL ── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 overflow-y-auto">
          <div className="bg-[#FFFFFF] dark:bg-[#18181B] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] max-w-md w-full p-5 sm:p-6 shadow-[0_8px_24px_rgba(0,0,0,0.08)] space-y-4 max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Create Engineering Quest
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Add new task ticket and configure XP bounty.
                  </p>
                </div>
              </div>
              <button onClick={() => setShowCreateModal(false)} className="text-zinc-400 hover:text-zinc-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-semibold uppercase text-zinc-400 mb-1">
                  Title & Objective <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Implement resilient Redis caching layer"
                  value={newTaskTitle}
                  onChange={e => setNewTaskTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold uppercase text-zinc-400">
                    Technical Description
                  </label>
                  <VoiceMicButton
                    label="Dictate"
                    promptHint="Engineering task technical description and acceptance criteria."
                    onTranscript={(t) =>
                      setNewTaskDesc((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
                    }
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Include architecture specs, acceptance criteria, dependencies..."
                  value={newTaskDesc}
                  onChange={e => setNewTaskDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-semibold uppercase text-zinc-400">
                      Assignee
                    </label>
                    {lowerStatureAssignees.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const pick = pickBestAssigneeForTask(
                            { title: newTaskTitle, description: newTaskDesc },
                            lowerStatureAssignees,
                            activeWorkloadMap
                          );
                          if (pick) setNewTaskAssignee(pick.member.name);
                        }}
                        className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Pick Freest
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <select
                      value={newTaskAssignee}
                      onChange={e => setNewTaskAssignee(e.target.value)}
                      className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {lowerStatureAssignees.length > 0 ? (
                        lowerStatureAssignees.map((m) => (
                          <option key={m.email} value={m.name}>
                            {m.name} ({m.role.replace(/_/g, ' ')})
                          </option>
                        ))
                      ) : (
                        <option value={user?.name || 'Unassigned'}>{user?.name || 'Unassigned'}</option>
                      )}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase text-zinc-400 mb-1">
                    Priority
                  </label>
                  <div className="relative">
                    <select
                      value={newTaskPriority}
                      onChange={e => setNewTaskPriority(e.target.value as any)}
                      className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {PRIORITIES.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-zinc-400 mb-1">
                    Initial Column Status
                  </label>
                  <div className="relative">
                    <select
                      value={newTaskStatus}
                      onChange={e => setNewTaskStatus(e.target.value as any)}
                      className="w-full appearance-none px-3 pr-9 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {STATUSES.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase text-zinc-400 mb-1">
                    Target Deadline
                  </label>
                  <DatePicker
                    value={newTaskDeadline}
                    onChange={setNewTaskDeadline}
                    align="right"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold uppercase text-zinc-400">
                    GitHub Repository (owner/repo)
                  </label>
                  {githubStatus?.connected && (
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                      @{githubStatus.githubLogin}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  list="questo-github-repos"
                  placeholder="e.g. Atofinite5/QuestO"
                  value={newTaskRepo}
                  onChange={e => setNewTaskRepo(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:text-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors "
                >
                  Create Quest
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Award notification toast */}
      {awardNotification && (
        <div className="fixed bottom-6 right-6 z-50 p-4 rounded-2xl bg-zinc-950 text-white border border-amber-500/30 shadow-[0_8px_24px_rgba(0,0,0,0.08)] flex items-center gap-3 animate-bounce">
          <Award className="w-5 h-5 text-amber-400 shrink-0" />
          <span className="text-xs font-bold font-mono text-amber-300">
            {awardNotification.message}
          </span>
        </div>
      )}

    </div>
  );
};
