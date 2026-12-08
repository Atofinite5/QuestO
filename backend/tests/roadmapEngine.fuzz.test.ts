/**
 * Property test for the roadmap engine: thousands of random roadmaps (seeded, so failures reproduce) checked against
 * the rules that must hold whatever the data looks like. Added after an independent review found three rule breaks
 * that hand-written examples had missed.
 */
import { describe, expect, test } from 'bun:test';
import type { LeaveRecord, TaskRecord } from '../src/store/memoryStore.js';
import type { Roadmap } from '../src/services/roadmapStore.js';
import { reviewRoadmap } from '../src/services/roadmapEngine.js';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const PRIORITIES = ['P0 - Blocker', 'P1 - High', 'P2 - Medium', 'P3 - Low'] as const;
const STATUSES = ['Backlog', 'Backlog', 'Backlog', 'In Progress', 'Ready', 'In Review', 'Done', 'Done'] as const;

function randomCase(seed: number) {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const start = Date.parse('2026-11-02T00:00:00Z') + Math.floor(r() * 60) * 86_400_000;
  const weeks = 1 + Math.floor(r() * 6);
  const todayMs = start + Math.floor(r() * (weeks * 9 + 3)) * 86_400_000;
  const tasks: TaskRecord[] = [];
  const milestones = Array.from({ length: weeks }, (_, w) => {
    const due = iso(start + (w + 1) * 7 * 86_400_000);
    const count = 1 + Math.floor(r() * 6);
    return {
      week: w + 1, title: `W${w + 1}`, deliverables: [], xpBounty: 0, dueDate: due, originalDueDate: due,
      tasks: Array.from({ length: count }, (_, i) => {
        const taskId = `F${seed}-${w}-${i}`;
        const status = pick(STATUSES);
        const done = status === 'Done';
        const hasDeadline = r() > 0.15;
        tasks.push({
          taskId, title: taskId, description: '', assignee: 'Ann', assigneeEmail: r() > 0.2 ? 'ann@t.io' : 'bo@t.io', priority: r() > 0.9 ? 'P0 - Blocker' : pick(PRIORITIES), status,
          xpBounty: r() > 0.05 ? 10 + Math.floor(r() * 200) : Math.floor(r() * 5), createdAt: '', tags: [],
          deadline: hasDeadline ? `${r() > 0.1 ? due : iso(start + Math.floor(r() * 90) * 86_400_000)} 18:00:00` : '',
          ...(r() > 0.93 ? { blockerDetails: 'blocked' } : {}),
          ...(done ? { completedAt: `${iso(start + Math.floor(r() * (todayMs - start + 86_400_000)))} 12:00:00` } : {}),
        });
        return { id: `T${w}${i}`, title: taskId, description: '', xp: 50, taskId, ...(r() > 0.94 ? { deferred: true } : {}) };
      }),
    };
  });
  if (r() > 0.9) tasks.splice(Math.floor(r() * tasks.length), Math.floor(r() * 3)); // some quests deleted
  const roadmap: Roadmap = {
    id: `RM-${seed}`, orgId: 'o', title: 't', objective: 'o', assigneeEmail: 'ann@t.io', assigneeName: 'Ann', createdBy: 'lead@t.io',
    createdAt: iso(start), startDate: iso(start), weeks, status: 'active', milestones,
  };
  const leaves: LeaveRecord[] = r() > 0.6 ? [{
    leaveId: 'L', employeeEmail: 'ann@t.io', employeeName: 'Ann', leaveType: 'PTO', startDate: iso(todayMs + Math.floor(r() * 10) * 86_400_000), endDate: iso(todayMs + (10 + Math.floor(r() * 60)) * 86_400_000),
    daysCount: 1, reason: '', status: r() > 0.3 ? 'Approved' : 'Pending', streakProtected: false, tasksRescheduled: 0, submittedAt: '',
  }] : [];
  const workdays = r() > 0.85 ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5];
  return { roadmap, tasks, leaves, workdays, today: iso(todayMs) };
}

describe('engine invariants over random roadmaps', () => {
  test('5000 random roadmaps: nothing crashes, nothing is non-finite, and every proposal obeys the rules', () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 5000; seed += 1) {
      const c = randomCase(seed);
      const byId = new Map(c.tasks.map((t) => [t.taskId, t]));
      let out;
      try {
        out = reviewRoadmap(c);
      } catch (err) {
        problems.push(`#${seed} threw ${(err as Error).message}`);
        continue;
      }
      const json = JSON.stringify(out);
      if (/NaN|Infinity|Invalid Date|null,"status"/.test(json) || json.includes('"percentDone":null')) problems.push(`#${seed} has a non-finite or invalid value`);
      const totalXp = out.health.milestones.reduce((s, m) => s + m.xpTotal, 0);
      const recommended = out.proposals.filter((p) => p.recommended);
      if (recommended.length > 1) problems.push(`#${seed} recommends ${recommended.length}`);
      const unrealistic = out.notes.some((n) => /times as long as planned|any realistic horizon/.test(n)) || out.proposals.some((p) => /longer than the whole original plan/.test(p.summary));
      if (unrealistic && recommended.length) problems.push(`#${seed} recommends something on an unrealistic plan`);
      const stalled = out.notes.some((n) => /stalled/.test(n));
      if (stalled && recommended.length) problems.push(`#${seed} recommends while stalled`);
      for (const p of out.proposals) {
        if (p.kind === 'slip') {
          const to = p.dueChanges.map((d) => d.to);
          if (to.join() !== [...to].sort().join()) problems.push(`#${seed} slip dates out of order`);
          for (const d of p.dueChanges) if (d.to <= d.from) problems.push(`#${seed} slip moves a milestone earlier`);
          for (const ch of p.changes) {
            const t = byId.get(ch.taskId)!;
            if (t.status === 'Done') problems.push(`#${seed} slip touches a Done quest`);
            if (ch.to.slice(0, 10) <= ch.from.slice(0, 10)) problems.push(`#${seed} slip moves a quest deadline earlier or sideways (${ch.from} -> ${ch.to})`);
          }
        } else {
          let cutXp = 0;
          for (const ch of p.changes) {
            const t = byId.get(ch.taskId)!;
            if (t.status !== 'Backlog') problems.push(`#${seed} cut includes a ${t.status} quest`);
            if (t.priority === 'P0 - Blocker') problems.push(`#${seed} cut includes a P0`);
            if (t.blockerDetails) problems.push(`#${seed} cut includes a blocked quest`);
            cutXp += Math.min(10_000, t.xpBounty || 50);
          }
          if (cutXp > Math.floor(totalXp * 0.4) + 1) problems.push(`#${seed} cut is ${cutXp} of ${totalXp} XP, over 40%`);
        }
      }
      if (out.noData && out.proposals.length) problems.push(`#${seed} proposes with no data`);
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });
});
