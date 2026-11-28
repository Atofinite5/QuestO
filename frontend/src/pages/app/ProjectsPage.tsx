import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderKanban, Plus, ArrowUpRight, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import { ApiService, RoadmapMilestone } from '../../services/api';
import { TaskItem } from '../../types';
import {
  PageHeader,
  Button,
  Card,
  CardContent,
  Badge,
  EmptyState,
  ProgressBar,
} from '../../components/ui';

interface StoredInitiative {
  id: string;
  title: string;
  objective: string;
  status: 'In Progress' | 'Completed' | 'Planning';
  totalXp: number;
  lead: string;
  targetQuarter: string;
  milestones: RoadmapMilestone[];
}

export const ProjectsPage: React.FC = () => {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [initiatives, setInitiatives] = useState<StoredInitiative[]>([]);

  useEffect(() => {
    ApiService.getTasks().then(setTasks);
    try {
      const saved = localStorage.getItem('questo_initiatives');
      if (saved) setInitiatives(JSON.parse(saved));
    } catch {
      setInitiatives([]);
    }
  }, []);

  const derivedProjects = useMemo(() => {
    if (initiatives.length > 0) {
      return initiatives.map((init) => {
        const initTasks = tasks.filter(
          (t) => t.tags?.some((tag) => tag.includes('roadmap')) || t.assignee === init.lead
        );
        const done = initTasks.filter((t) => t.status === 'Done').length;
        const blocked = initTasks.filter((t) => Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker').length;
        const pct = initTasks.length > 0 ? Math.round((done / initTasks.length) * 100) : 0;
        return {
          id: init.id,
          title: init.title,
          description: init.objective,
          lead: init.lead,
          deadline: init.targetQuarter,
          taskCount: initTasks.length,
          completedCount: done,
          progress: pct,
          health: blocked > 0 ? ('At Risk' as const) : init.status === 'Completed' ? ('Completed' as const) : ('On Track' as const),
        };
      });
    }

    // Group tasks by primary tag if no roadmap initiatives are provisioned yet
    const groups = new Map<string, TaskItem[]>();
    tasks.forEach((task) => {
      const key = task.tags?.[0] || 'Core Execution';
      const arr = groups.get(key) || [];
      arr.push(task);
      groups.set(key, arr);
    });

    return Array.from(groups.entries()).map(([tag, list]) => {
      const done = list.filter((t) => t.status === 'Done').length;
      const blocked = list.filter((t) => Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker').length;
      return {
        id: tag,
        title: tag.charAt(0).toUpperCase() + tag.slice(1) + ' Stream',
        description: `${list.length} active operational task(s) grouped under ${tag}.`,
        lead: list[0]?.assignee || 'Engineering Team',
        deadline: list[0]?.deadline?.split(' ')[0] || 'Current Sprint',
        taskCount: list.length,
        completedCount: done,
        progress: list.length > 0 ? Math.round((done / list.length) * 100) : 0,
        health: blocked > 0 ? ('At Risk' as const) : done === list.length ? ('Completed' as const) : ('On Track' as const),
      };
    });
  }, [initiatives, tasks]);

  return (
    <div className="p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        eyebrow="Workspace / Projects"
        title="Projects"
        subtitle="Unified delivery overview aggregated from roadmap initiatives and active task streams."
        action={
          <Button
            variant="primary"
            size="md"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => navigate('/app/roadmaps')}
          >
            New Initiative
          </Button>
        }
      />

      {derivedProjects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-5 h-5" />}
          title="No projects or active streams yet"
          description="Deconstruct a roadmap initiative or create sprint tasks to track project delivery status here."
          action={
            <Button variant="primary" size="sm" onClick={() => navigate('/app/roadmaps')}>
              Open Roadmaps
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {derivedProjects.map((project) => (
            <Card key={project.id} hoverable padding="none" className="flex flex-col justify-between">
              <CardContent className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-ink-primary truncate">
                      {project.title}
                    </h3>
                    <p className="text-xs text-ink-secondary mt-1 line-clamp-2 leading-relaxed">
                      {project.description}
                    </p>
                  </div>
                  <Badge
                    dot
                    color={
                      project.health === 'Completed'
                        ? 'success'
                        : project.health === 'At Risk'
                        ? 'warning'
                        : 'cobalt'
                    }
                  >
                    {project.health}
                  </Badge>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-secondary font-medium">Completion</span>
                    <span className="text-ink-primary font-semibold tabular-nums">
                      {project.completedCount}/{project.taskCount} tasks
                    </span>
                  </div>
                  <ProgressBar
                    value={project.progress}
                    color={project.health === 'At Risk' ? 'warning' : 'cobalt'}
                    showLabel
                  />
                </div>

                <div className="pt-3 border-t border-line flex items-center justify-between text-xs text-ink-secondary">
                  <span className="truncate">Lead: {project.lead}</span>
                  <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                    {project.health === 'Completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#269B68]" />
                    ) : project.health === 'At Risk' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#E5A13D]" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-ink-tertiary" />
                    )}
                    {project.deadline}
                  </span>
                </div>
              </CardContent>

              <div className="px-5 py-3 border-t border-line bg-muted/35 rounded-b-xl flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => navigate('/app/tasks')}
                  className="text-xs font-medium text-[#4355DB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>View Tasks</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/app/roadmaps')}
                  className="text-xs font-medium text-ink-secondary hover:text-ink-primary cursor-pointer"
                >
                  Roadmap
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
