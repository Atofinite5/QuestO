/**
 * Questo Enterprise 2.0 — Microservice API Client
 * File: src/services/api.ts
 *
 * Connects to the standalone Backend Microservice (`VITE_API_BASE_URL`)
 * with automatic localStorage cache synchronization when offline.
 */

export interface InternEodPayload {
  internName: string;
  internEmail: string;
  tasksCompleted: string;
  challengesOvercome: string;
  blockers: string;
  tomorrowPlan: string;
  sentiment?: string;
  isHardBlocker?: boolean;
}

export interface InternEodItem {
  updateId: string;
  timestamp: string;
  internEmail: string;
  internName: string;
  doneYesterday: string;
  plannedToday: string;
  blockers: string;
  hasBlocker: boolean;
  sentimentHealth: string;
  extractedRisks: string;
  xpAwarded: number | string;
  reviewStatus: string;
  ctoFeedback: string;
}

export interface ApplicantItem {
  appId: string;
  name: string;
  email: string;
  role: string;
  skills: string;
  resumeUrl: string;
  decision: 'Pending' | 'Selected' | 'Rejected';
  feedback?: string;
  timestamp: string;
}

export interface RoadmapMilestone {
  week: number;
  title: string;
  deliverables: string[];
  xpBounty: number;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    xp: number;
  }>;
}

export interface TenantOrgItem {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'PROVISIONING' | 'SUSPENDED';
  plan: 'Enterprise 2.0' | 'Growth Scale' | 'Starter';
  currency: 'USD' | 'INR' | 'EUR';
  memberCount: number;
  aiTokensUsed: string;
  createdAt: string;
  region: string;
}

export interface AgentResponse {
  provider?: string;
  title: string;
  summary: string;
  highlights: string[];
  recommendedRoute: string;
  recommendedLabel: string;
}

export interface AiStatus {
  provider: string;
  model: string;
  isLive: boolean;
  capabilities: {
    agentCopilot: boolean;
    standupTriage: boolean;
    roadmapDeconstructor: boolean;
    candidateScreening: boolean;
    leaveImpact: boolean;
  };
}

export interface StandupTriageResult {
  provider?: string;
  draftedDirective: string;
  severity: 'P0' | 'P1' | 'Low';
  suggestedAction: string;
}

export interface CandidateScreeningResult {
  provider?: string;
  fitScore: number;
  recommendation: string;
  summary: string;
  strengths: string[];
  interviewQuestions: string[];
}

export interface LeaveImpactResult {
  provider?: string;
  riskLevel: 'High' | 'Medium' | 'Low';
  recommendation: string;
  impactedTasks: Array<{ taskId: string; title: string; priority: string; status: string }>;
}

export interface BackendHealth {
  status: string;
  service: string;
  environment: string;
  port: number;
  uptimeSeconds: number;
  integrations: {
    supabaseConfigured: boolean;
    supabaseConnected?: boolean;
    supabaseNote?: string;
    gasConfigured: boolean;
    aiConfigured: boolean;
    aiProvider?: string;
    n8nConfigured: boolean;
  };
}

export interface BackendSettings {
  webAppUrl: string;
  n8nWebhookUrl: string;
  aiModel?: string;
  useLiveBackend: boolean;
}

const SETTINGS_KEY = 'questo_backend_settings';
const STORAGE_EOD_KEY = 'questo_eods';
const STORAGE_APPS_KEY = 'questo_applicants';
const STORAGE_TASKS_KEY = 'questo_tasks';
const STORAGE_LEAVES_KEY = 'questo_leaves';
const STORAGE_MEETINGS_KEY = 'questo_meetings';
const STORAGE_TEAM_KEY = 'questo_team';
const STORAGE_ORGS_KEY = 'questo_orgs';

const DEFAULT_EODS: InternEodItem[] = [
  {
    updateId: 'EOD-3042',
    timestamp: '2026-09-15 17:45:00',
    internEmail: 'rohan.intern@company.com',
    internName: 'Rohan Sharma',
    doneYesterday: '📋 TASKS COMPLETED:\n• Built Cloudflare tunnel caching fallback for image retrieval.\n• Integrated client preloader memory cache.\n\n⚡ CHALLENGES OVERCOME:\nEncountered SSL handshake latency; resolved via TCP keep-alive tuning.',
    plannedToday: '• Execute precision-recall benchmarks on image crawler.\n• Prepare milestone demo for CTO sync.',
    blockers: 'Dependencies on external quota limit for API gateway.',
    hasBlocker: true,
    sentimentHealth: '7/10 - Focused velocity, but external infrastructure bottleneck detected',
    extractedRisks: 'P0 Dependency: API gateway quota limit may stall week 2 eval milestone if not unblocked today.',
    xpAwarded: 20,
    reviewStatus: '🚨 Blocker Escalated',
    ctoFeedback: '',
  },
  {
    updateId: 'EOD-2991',
    timestamp: '2026-09-15 16:30:00',
    internEmail: 'ananya.dev@company.com',
    internName: 'Ananya Verma',
    doneYesterday: '📋 TASKS COMPLETED:\n• Implemented zero-formula-injection sanitization for CSV imports.\n• Authored 14 unit test assertions.',
    plannedToday: '• Integrate webhook dispatcher with n8n workflow engine.',
    blockers: 'None',
    hasBlocker: false,
    sentimentHealth: '9/10 - Exceptional momentum and robust code coverage',
    extractedRisks: 'None',
    xpAwarded: 20,
    reviewStatus: '✅ Acknowledged & Unblocked by CTO',
    ctoFeedback: 'Great work on the sanitization layer! Approved for staging merge.',
  },
  {
    updateId: 'EOD-2884',
    timestamp: '2026-09-14 18:00:00',
    internEmail: 'dev.intern@company.com',
    internName: 'Devansh Kulkarni',
    doneYesterday: '📋 TASKS COMPLETED:\n• Set up local Docker eval harness.\n• Benchmarked ScaNN vector search latency.',
    plannedToday: '• Add hybrid sparse/dense reranking.',
    blockers: 'None',
    hasBlocker: false,
    sentimentHealth: '8/10 - Solid progress on architecture foundation',
    extractedRisks: 'None',
    xpAwarded: 20,
    reviewStatus: '✅ Acknowledged & Unblocked by CTO',
    ctoFeedback: 'Well done. ScaNN benchmarks look very promising.',
  },
];

const DEFAULT_APPLICANTS: ApplicantItem[] = [
  {
    appId: 'APP-1001',
    name: 'Aarav Patel',
    email: 'aarav.patel@stanford.edu',
    role: 'AI Systems Engineering Intern',
    skills: 'PyTorch, Rust, LangChain, Distributed Eval, CUDA',
    resumeUrl: 'https://drive.google.com/sample_resume_aarav',
    decision: 'Selected',
    feedback: 'Outstanding open-source contribution to vector search benchmarks. Top candidate.',
    timestamp: '2026-09-12 14:20:00',
  },
  {
    appId: 'APP-1002',
    name: 'Maya Sen',
    email: 'maya.sen@cmu.edu',
    role: 'Full-Stack Operations Intern',
    skills: 'React 19, TypeScript, Tailwind, Google Apps Script, Node.js',
    resumeUrl: 'https://drive.google.com/sample_resume_maya',
    decision: 'Pending',
    feedback: '',
    timestamp: '2026-09-14 10:15:00',
  },
  {
    appId: 'APP-1003',
    name: 'Vikram Joshi',
    email: 'vikram.j@berkeley.edu',
    role: 'Infra & Reliability Engineering',
    skills: 'Docker, Kubernetes, GCP Cloud Run, Terraform',
    resumeUrl: 'https://drive.google.com/sample_resume_vikram',
    decision: 'Pending',
    feedback: '',
    timestamp: '2026-09-15 09:40:00',
  },
];

const DEFAULT_ORGS: TenantOrgItem[] = [
  { id: 'org-questo-primary', name: 'Questo Technologies', slug: 'questo-tech', status: 'ACTIVE', plan: 'Enterprise 2.0', currency: 'USD', memberCount: 24, aiTokensUsed: '1,420,500', createdAt: '2026-08-14', region: 'ap-south-1' },
  { id: 'org-acme-corp', name: 'Acme Systems Corp', slug: 'acme-systems', status: 'ACTIVE', plan: 'Growth Scale', currency: 'USD', memberCount: 8, aiTokensUsed: '342,100', createdAt: '2026-10-02', region: 'us-east-1' },
  { id: 'org-vertex-labs', name: 'Vertex Robotics Labs', slug: 'vertex-robotics', status: 'PROVISIONING', plan: 'Enterprise 2.0', currency: 'USD', memberCount: 15, aiTokensUsed: '84,000', createdAt: '2026-11-20', region: 'eu-central-1' },
];

export class ApiService {
  public static readonly API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
  public static readonly DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbzfKfERN-CkVpQkVjJ6lTi8tsZPFULo9MnCz4b2N4gebAgbxsoostzHZ1ahlpkzGcPaQg/exec';

  private static async requestBackend<T = any>(path: string, init?: RequestInit): Promise<T | null> {
    try {
      const res = await fetch(`${this.API_BASE_URL}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers || {}),
        },
        signal: init?.signal || AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }

  private static readLocal<T>(key: string, fallback: T[]): T[] {
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch { /* ignore */ }
    }
    localStorage.setItem(key, JSON.stringify(fallback));
    return fallback;
  }

  public static getSettings(): BackendSettings {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.geminiKey) {
          delete parsed.geminiKey;
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed));
        }
        if (!parsed.webAppUrl) parsed.webAppUrl = this.DEFAULT_GAS_URL;
        parsed.useLiveBackend = true;
        return parsed;
      } catch { /* ignore */ }
    }
    return {
      webAppUrl: this.DEFAULT_GAS_URL,
      n8nWebhookUrl: '',
      aiModel: 'openai/gpt-oss-120b',
      useLiveBackend: true,
    };
  }

  public static isLiveEnabled(): boolean {
    const s = this.getSettings();
    return Boolean(s.webAppUrl && s.webAppUrl.trim().length > 0);
  }

  public static saveSettings(settings: BackendSettings) {
    const { geminiKey: _legacySecret, ...safeSettings } = settings as BackendSettings & { geminiKey?: string };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(safeSettings));
  }

  public static async getBackendHealth(): Promise<BackendHealth | null> {
    return this.requestBackend<BackendHealth>('/health');
  }

  public static async testBackendConnection(_url?: string): Promise<{ success: boolean; message: string; version?: string }> {
    const health = await this.getBackendHealth();
    if (health && health.status === 'ok') {
      return {
        success: true,
        message: `Connected to ${health.service} on port ${health.port} ✓`,
        version: '2.0.0',
      };
    }
    return {
      success: false,
      message: `Cannot reach backend microservice at ${this.API_BASE_URL}. Start it with: cd backend && bun run dev`,
    };
  }

  // --- Intern Daily EOD Operations ---
  public static async getRecentEods(): Promise<InternEodItem[]> {
    const remote = await this.requestBackend<{ status: string; eods?: InternEodItem[] }>('/api/eods');
    if (remote?.status === 'success' && Array.isArray(remote.eods) && remote.eods.length > 0) {
      localStorage.setItem(STORAGE_EOD_KEY, JSON.stringify(remote.eods));
      return remote.eods;
    }
    return this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
  }

  public static submitEod = ApiService.submitInternEod;
  public static async submitInternEod(payload: InternEodPayload): Promise<{
    updateId: string;
    sentimentHealth: string;
    extractedRisks: string;
    hasBlocker: boolean;
    suggestedAdvice: string;
    riskLevel: string;
  }> {
    const remote = await this.requestBackend<{ status: string; result?: any }>('/api/eods', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (remote?.status === 'success' && remote.result) {
      const current = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
      localStorage.setItem(STORAGE_EOD_KEY, JSON.stringify([remote.result, ...current.filter(x => x.updateId !== remote.result.updateId)]));
      return remote.result;
    }

    const updateId = 'EOD-' + Math.floor(3000 + Math.random() * 7000);
    const nowFormatted = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const blockerText = (payload.blockers || '').trim();
    const hasBlocker =
      Boolean(payload.isHardBlocker) ||
      (blockerText.length > 0 && !['none', 'no', 'nil'].includes(blockerText.toLowerCase()));
    const resolvedBlockers = blockerText || (hasBlocker ? 'P0 Blocker flagged via check-in' : 'None');

    const riskLevel = hasBlocker ? '🔴 High Risk' : '🟢 Low';
    const sentimentMap: Record<string, string> = {
      'High Velocity': '9/10 - High velocity momentum and strong sprint delivery',
      'Steady Pace': '7/10 - Steady sprint progress on active deliverables',
      Struggling: '5/10 - Experiencing friction, needs async technical guidance',
      Blocked: '4/10 - Blocked on external dependency, requires CTO triage',
    };
    const sentimentHealth =
      (payload.sentiment && sentimentMap[payload.sentiment]) ||
      (hasBlocker
        ? '6/10 - Intern made solid progress on tasks but hit critical blocker'
        : '9/10 - Excellent momentum and high velocity completion');
    const extractedRisks = hasBlocker ? `Blocker Detected: ${resolvedBlockers}` : 'None detected';
    const suggestedAdvice = hasBlocker
      ? 'CTO intervention recommended: Unblock dependency or allocate infra quota.'
      : 'Maintain current velocity and milestone pacing.';

    let formattedDone = `📋 TASKS COMPLETED:\n${payload.tasksCompleted}`;
    if (payload.challengesOvercome && payload.challengesOvercome.toLowerCase() !== 'none') {
      formattedDone += `\n\n⚡ CHALLENGES OVERCOME:\n${payload.challengesOvercome}`;
    }

    const newItem: InternEodItem = {
      updateId,
      timestamp: nowFormatted,
      internEmail: payload.internEmail,
      internName: payload.internName || payload.internEmail.split('@')[0],
      doneYesterday: formattedDone,
      plannedToday: payload.tomorrowPlan,
      blockers: payload.blockers || 'None',
      hasBlocker,
      sentimentHealth,
      extractedRisks,
      xpAwarded: 20,
      reviewStatus: hasBlocker ? '🚨 Blocker Escalated' : 'Pending CTO Review',
      ctoFeedback: '',
    };

    const current = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    localStorage.setItem(STORAGE_EOD_KEY, JSON.stringify([newItem, ...current]));

    return { updateId, sentimentHealth, extractedRisks, hasBlocker, suggestedAdvice, riskLevel };
  }

  public static async acknowledgeEod(updateId: string, feedback: string): Promise<boolean> {
    await this.requestBackend(`/api/eods/${encodeURIComponent(updateId)}/acknowledge`, {
      method: 'PATCH',
      body: JSON.stringify({ feedback }),
    });

    const list = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    const item = list.find(x => x.updateId === updateId);
    if (item) {
      item.reviewStatus = '✅ Acknowledged & Unblocked by CTO';
      item.ctoFeedback = feedback || 'Reviewed and unblocked by CTO.';
      localStorage.setItem(STORAGE_EOD_KEY, JSON.stringify(list));
      return true;
    }
    return false;
  }

  public static async simulateStandup(email: string, name: string): Promise<InternEodItem> {
    const remote = await this.requestBackend<{ status: string; result?: InternEodItem }>('/api/eods', {
      method: 'POST',
      body: JSON.stringify({
        internEmail: email,
        internName: name,
        tasksCompleted: '• Shipped containerized microservice harness.\n• Benchmarked ScaNN vector search latency (<45ms).',
        challengesOvercome: '',
        blockers: 'None',
        tomorrowPlan: '• Integrate bidirectional event pipeline with n8n webhook nodes.\n• Sync milestone verification with leadership.',
        replaceExisting: true,
      }),
    });

    const newItem: InternEodItem = remote?.result || {
      updateId: 'EOD-' + Math.floor(3100 + Math.random() * 899),
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      internEmail: email,
      internName: name,
      doneYesterday: '📋 TASKS COMPLETED:\n• Shipped containerized microservice harness.\n• Benchmarked ScaNN vector search latency (<45ms).',
      plannedToday: '• Integrate bidirectional event pipeline with n8n webhook nodes.\n• Sync milestone verification with leadership.',
      blockers: 'None',
      hasBlocker: false,
      sentimentHealth: '9/10 - High velocity and strong sprint cadence',
      extractedRisks: 'None',
      xpAwarded: 20,
      reviewStatus: '✅ Checked In Today',
      ctoFeedback: '',
    };

    const list = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    const updated = [newItem, ...list.filter(x => x.internEmail.toLowerCase() !== email.toLowerCase())];
    localStorage.setItem(STORAGE_EOD_KEY, JSON.stringify(updated));
    return newItem;
  }

  // --- Applicant Pipeline Operations ---
  public static async getApplicants(): Promise<ApplicantItem[]> {
    const remote = await this.requestBackend<{ status: string; applicants?: ApplicantItem[] }>('/api/applicants');
    if (remote?.status === 'success' && Array.isArray(remote.applicants) && remote.applicants.length > 0) {
      localStorage.setItem(STORAGE_APPS_KEY, JSON.stringify(remote.applicants));
      return remote.applicants;
    }
    return this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
  }

  public static async decideApplicant(appId: string, decision: 'Selected' | 'Rejected' | 'Pending', feedback: string): Promise<boolean> {
    await this.requestBackend(`/api/applicants/${encodeURIComponent(appId)}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, feedback }),
    });
    const list = this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
    const target = list.find(a => a.appId === appId);
    if (target) {
      target.decision = decision;
      target.feedback = feedback;
      localStorage.setItem(STORAGE_APPS_KEY, JSON.stringify(list));
      return true;
    }
    return false;
  }

  public static async submitApplication(app: Partial<ApplicantItem>): Promise<ApplicantItem> {
    const remote = await this.requestBackend<{ status: string; applicant?: ApplicantItem }>('/api/applicants', {
      method: 'POST',
      body: JSON.stringify(app),
    });
    const list = this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
    const newApp: ApplicantItem = remote?.applicant || {
      appId: 'APP-' + Math.floor(1004 + Math.random() * 8000),
      name: app.name || 'Candidate',
      email: app.email || '',
      role: app.role || 'Software Engineering Intern',
      skills: app.skills || 'Python, TypeScript, React',
      resumeUrl: app.resumeUrl || 'https://drive.google.com/sample_resume',
      decision: 'Pending',
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
    };
    localStorage.setItem(STORAGE_APPS_KEY, JSON.stringify([newApp, ...list]));
    return newApp;
  }

  // --- Roadmap Generator ---
  public static async generateRoadmap(workDetails: string, internName: string, weeksCount = 4): Promise<RoadmapMilestone[]> {
    const remote = await this.requestBackend<{ status: string; milestones?: RoadmapMilestone[] }>('/api/ai/roadmap/deconstruct', {
      method: 'POST',
      body: JSON.stringify({ visionText: workDetails, internName, weeksCount }),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.status === 'success' && Array.isArray(remote.milestones) && remote.milestones.length > 0) {
      return remote.milestones;
    }

    return [
      {
        week: 1,
        title: 'Environment Harness & Baseline Architecture',
        deliverables: [
          'Set up local development container and testing harness',
          'Configure Google Cloud Platform credentials and secrets',
          'Implement core data schemas and sanitization layers',
        ],
        xpBounty: 150,
        tasks: [
          { id: 'T-101', title: 'Local repo bootstrap & Dockerfile', description: 'Create reproducible containerized environment', xp: 40 },
          { id: 'T-102', title: 'Input sanitization & security checks', description: 'Neutralize formula injection CWE-1236', xp: 50 },
          { id: 'T-103', title: 'Unit test suite with 90%+ branch coverage', description: 'Write mock test harnesses', xp: 60 },
        ],
      },
      {
        week: 2,
        title: 'Core Engine Implementation & Model Integration',
        deliverables: [
          'Integrate Sentinel Agent connector with prompt schema',
          'Implement structured JSON validation and clean parsing',
          'Benchmark token latency and error fallback channels',
        ],
        xpBounty: 200,
        tasks: [
          { id: 'T-201', title: 'Sentinel Agent integration', description: 'Wire temperature 0.2 JSON schema endpoint', xp: 60 },
          { id: 'T-202', title: 'Inbound POST router & idempotency cache', description: 'Prevent duplicate webhook execution', xp: 70 },
          { id: 'T-203', title: 'Real-time telemetry event logging', description: 'Log latency to operations sheet', xp: 70 },
        ],
      },
      {
        week: 3,
        title: 'Real-Time CTO Alert Sentinel & Automation Workflows',
        deliverables: [
          'Daily EOD reporting portal with 3-part structured fields',
          'Automated blocker detection and risk-escalation engine',
          'n8n multi-agent webhook event synchronization',
        ],
        xpBounty: 250,
        tasks: [
          { id: 'T-301', title: 'n8n Incident webhook dispatcher', description: 'Send high-urgency notifications directly to CTO', xp: 90 },
          { id: 'T-302', title: 'Automated Google Meet scheduler', description: 'Generate calendar invites on blocker triage', xp: 80 },
          { id: 'T-303', title: 'Sentiment radar analytics visualizer', description: '7-day rolling velocity charts', xp: 80 },
        ],
      },
      {
        week: 4,
        title: 'Production Deployment & End-to-End Verification',
        deliverables: [
          'Execute multi-user load stress benchmark (100+ req/s)',
          'Verify production zero-CORS frontend integration',
          'Final milestone presentation & evaluation signoff',
        ],
        xpBounty: 300,
        tasks: [
          { id: 'T-401', title: 'End-to-end integration test run', description: 'Verify zero console errors and strict data consistency', xp: 100 },
          { id: 'T-402', title: 'Production Apps Script deployment', description: 'Configure script properties and deploy web app', xp: 100 },
          { id: 'T-403', title: 'Final engineering review & demo', description: 'Present achieved KPIs to CTO and leadership', xp: 100 },
        ],
      },
    ];
  }

  // ── Tasks ─────────────────────────────────────────────────────────────────

  private static readonly DEFAULT_TASKS: import('../types').TaskItem[] = [
    { taskId: 'QST-1001', title: 'Build Cloudflare tunnel caching fallback', description: 'Implement resilient caching for image retrieval pipeline to handle latency spikes.', assignee: 'Rohan Sharma', assigneeEmail: 'rohan.intern@company.com', priority: 'P1 - High', status: 'In Progress', xpBounty: 60, createdAt: '2026-09-10 10:00:00', deadline: '2026-09-20 18:00:00', tags: ['infra', 'caching'] },
    { taskId: 'QST-1002', title: 'Zero-formula-injection sanitization for CSV imports', description: 'CWE-1236 mitigation on all data ingestion paths in Google Apps Script.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P0 - Blocker', status: 'Done', xpBounty: 100, createdAt: '2026-09-11 09:00:00', deadline: '2026-09-13 18:00:00', completedAt: '2026-09-12 16:30:00', tags: ['security', 'backend'] },
    { taskId: 'QST-1003', title: 'Integrate webhook dispatcher with n8n engine', description: 'Wire bidirectional event pipeline between GAS doPost(e) and n8n webhook nodes.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P1 - High', status: 'In Review', xpBounty: 60, createdAt: '2026-09-12 08:00:00', deadline: '2026-09-18 18:00:00', tags: ['n8n', 'integration'] },
    { taskId: 'QST-1004', title: 'Precision-recall benchmarks on image crawler', description: 'Evaluate vector retrieval accuracy across 500 test benchmark items.', assignee: 'Rohan Sharma', assigneeEmail: 'rohan.intern@company.com', priority: 'P0 - Blocker', status: 'Blocked', xpBounty: 100, createdAt: '2026-09-12 11:00:00', deadline: '2026-09-16 18:00:00', blockerDetails: 'External quota limit on API gateway — waiting for infra team quota grant.', tags: ['agent', 'evaluation'] },
    { taskId: 'QST-1005', title: 'Set up local Docker eval harness', description: 'Reproducible containerized test environment for regression runs.', assignee: 'Devansh Kulkarni', assigneeEmail: 'dev.intern@company.com', priority: 'P2 - Medium', status: 'Done', xpBounty: 30, createdAt: '2026-09-11 14:00:00', deadline: '2026-09-15 18:00:00', completedAt: '2026-09-14 18:00:00', tags: ['devops', 'docker'] },
    { taskId: 'QST-1006', title: 'Hybrid sparse/dense reranking module', description: 'Implement ScaNN vector search + BM25 reciprocal rank fusion.', assignee: 'Devansh Kulkarni', assigneeEmail: 'dev.intern@company.com', priority: 'P2 - Medium', status: 'Open', xpBounty: 30, createdAt: '2026-09-15 09:00:00', deadline: '2026-09-22 18:00:00', tags: ['search', 'AI'] },
    { taskId: 'QST-1007', title: 'Write 14 unit test assertions for sanitization layer', description: 'Full branch coverage ensuring malicious characters are escaped.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P2 - Medium', status: 'Done', xpBounty: 30, createdAt: '2026-09-11 10:00:00', deadline: '2026-09-13 18:00:00', completedAt: '2026-09-12 15:00:00', tags: ['testing'] },
  ];

  public static async getTasks(): Promise<import('../types').TaskItem[]> {
    const remote = await this.requestBackend<{ status: string; tasks?: import('../types').TaskItem[] }>('/api/tasks');
    if (remote?.status === 'success' && Array.isArray(remote.tasks) && remote.tasks.length > 0) {
      localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify(remote.tasks));
      return remote.tasks;
    }
    return this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
  }

  public static async saveTask(task: import('../types').TaskItem): Promise<void> {
    await this.requestBackend('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(task),
    });
    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    const idx = list.findIndex(t => t.taskId === task.taskId);
    if (idx >= 0) list[idx] = task;
    else list.unshift(task);
    localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify(list));
  }

  public static async saveTasksBatch(newTasks: import('../types').TaskItem[]): Promise<void> {
    await this.requestBackend('/api/tasks/batch', {
      method: 'POST',
      body: JSON.stringify({ tasks: newTasks }),
    });
    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    for (const task of newTasks) {
      const idx = list.findIndex(t => t.taskId === task.taskId);
      if (idx >= 0) list[idx] = task;
      else list.unshift(task);
    }
    localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify(list));
  }

  public static async updateTaskStatus(taskId: string, status: import('../types').TaskItem['status']): Promise<{
    task?: import('../types').TaskItem;
    xpAwarded?: number;
    assigneeName?: string;
  }> {
    const remote = await this.requestBackend<{
      status: string;
      task?: import('../types').TaskItem;
      xpAwarded?: number;
      assigneeName?: string;
    }>(`/api/tasks/${encodeURIComponent(taskId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });

    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    const task = list.find(t => t.taskId === taskId);
    if (!task) return remote || {};

    const prevStatus = task.status;
    task.status = status;
    if (status === 'Done' && prevStatus !== 'Done') {
      task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
    } else if (status !== 'Done') {
      task.completedAt = undefined;
    }
    localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify(list));

    let xpDiff = 0;
    if (status === 'Done' && prevStatus !== 'Done') xpDiff = task.xpBounty;
    else if (prevStatus === 'Done' && status !== 'Done') xpDiff = -task.xpBounty;

    if (xpDiff !== 0) {
      const team = this.readLocal(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
      const member = team.find(
        m => m.email.toLowerCase() === task.assigneeEmail.toLowerCase() || m.name.toLowerCase() === task.assignee.toLowerCase()
      );
      if (member) {
        member.totalXp = Math.max(0, (member.totalXp || 0) + xpDiff);
        if (xpDiff > 0) member.tasksCompleted = (member.tasksCompleted || 0) + 1;
        else member.tasksCompleted = Math.max(0, (member.tasksCompleted || 0) - 1);
        member.level = Math.floor(Math.sqrt(member.totalXp / 50)) + 1;
        localStorage.setItem(STORAGE_TEAM_KEY, JSON.stringify(team));
      }
    }

    return remote?.task
      ? { task: remote.task, xpAwarded: remote.xpAwarded, assigneeName: remote.assigneeName }
      : { task, xpAwarded: xpDiff > 0 ? task.xpBounty : undefined, assigneeName: task.assignee };
  }

  // ── Leaves ────────────────────────────────────────────────────────────────

  private static readonly DEFAULT_LEAVES: import('../types').LeaveRequest[] = [
    { leaveId: 'LVE-1001', employeeEmail: 'rohan.intern@company.com', employeeName: 'Rohan Sharma', leaveType: 'Exam / Study', startDate: '2026-09-20', endDate: '2026-09-23', daysCount: 4, reason: 'University semester exams — Computer Networks & Distributed Systems', status: 'Pending', streakProtected: false, tasksRescheduled: 0, submittedAt: '2026-09-15 10:00:00' },
    { leaveId: 'LVE-1002', employeeEmail: 'ananya.dev@company.com', employeeName: 'Ananya Verma', leaveType: 'Personal', startDate: '2026-09-25', endDate: '2026-09-25', daysCount: 1, reason: 'Family engagement event', status: 'Approved', approverEmail: 'lead@questo.app', streakProtected: true, tasksRescheduled: 1, submittedAt: '2026-09-14 14:00:00' },
    { leaveId: 'LVE-1003', employeeEmail: 'dev.intern@company.com', employeeName: 'Devansh Kulkarni', leaveType: 'Sick', startDate: '2026-09-16', endDate: '2026-09-16', daysCount: 1, reason: 'Viral fever recovery', status: 'Approved', approverEmail: 'lead@questo.app', streakProtected: true, tasksRescheduled: 0, submittedAt: '2026-09-16 09:00:00' },
  ];

  public static async getLeaves(): Promise<import('../types').LeaveRequest[]> {
    const remote = await this.requestBackend<{ status: string; leaves?: import('../types').LeaveRequest[] }>('/api/leaves');
    if (remote?.status === 'success' && Array.isArray(remote.leaves) && remote.leaves.length > 0) {
      localStorage.setItem(STORAGE_LEAVES_KEY, JSON.stringify(remote.leaves));
      return remote.leaves;
    }
    return this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
  }

  public static async submitLeave(leave: import('../types').LeaveRequest): Promise<void> {
    await this.requestBackend('/api/leaves', {
      method: 'POST',
      body: JSON.stringify(leave),
    });
    const list = this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
    list.unshift(leave);
    localStorage.setItem(STORAGE_LEAVES_KEY, JSON.stringify(list));
  }

  public static async updateLeaveStatus(leaveId: string, status: 'Approved' | 'Rejected', approverEmail: string): Promise<void> {
    await this.requestBackend(`/api/leaves/${encodeURIComponent(leaveId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, approverEmail }),
    });
    const list = this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
    const item = list.find(l => l.leaveId === leaveId);
    if (item) {
      item.status = status;
      if (status === 'Approved') {
        item.streakProtected = true;
        item.tasksRescheduled = 2;
        item.approverEmail = approverEmail;
      }
      localStorage.setItem(STORAGE_LEAVES_KEY, JSON.stringify(list));
    }
  }

  // ── Meetings ──────────────────────────────────────────────────────────────

  private static readonly DEFAULT_MEETINGS: import('../types').MeetingItem[] = [
    { meetingId: 'MTG-001', title: '1-on-1 CTO Blocker Resolution & Mentorship', attendees: ['cto@questo.app', 'rohan.intern@company.com'], meetLink: 'https://meet.google.com/kvr-nxpw-qtm', scheduledAt: '2026-09-16 15:00:00', duration: 30, type: '1-on-1 Mentorship', agenda: ['1. API gateway quota limit triage & local caching fallback review', '2. Cloudflare tunnel SSL handshake latency mitigation discussion', '3. Week 2 milestone re-scoping and mentor guidance'], createdBy: 'cto@questo.app', status: 'Scheduled' },
    { meetingId: 'MTG-002', title: 'Weekly Engineering Sprint & Retrospective', attendees: ['lead@questo.app', 'ananya.dev@company.com', 'dev.intern@company.com'], meetLink: 'https://meet.google.com/zbw-hfya-vbc', scheduledAt: '2026-09-15 10:00:00', duration: 45, type: 'Sprint Planning', agenda: ['1. Sprint 3 backlog review and quest allocations', '2. Exam leave window capacity adjustments', '3. Code hygiene and CWE-1236 sanitization signoff'], createdBy: 'lead@questo.app', status: 'Completed' },
  ];

  public static async getMeetings(): Promise<import('../types').MeetingItem[]> {
    const remote = await this.requestBackend<{ status: string; meetings?: import('../types').MeetingItem[] }>('/api/meetings');
    if (remote?.status === 'success' && Array.isArray(remote.meetings) && remote.meetings.length > 0) {
      localStorage.setItem(STORAGE_MEETINGS_KEY, JSON.stringify(remote.meetings));
      return remote.meetings;
    }
    return this.readLocal(STORAGE_MEETINGS_KEY, this.DEFAULT_MEETINGS);
  }

  public static async saveMeeting(meeting: import('../types').MeetingItem): Promise<void> {
    await this.requestBackend('/api/meetings', {
      method: 'POST',
      body: JSON.stringify(meeting),
    });
    const list = this.readLocal(STORAGE_MEETINGS_KEY, this.DEFAULT_MEETINGS);
    list.unshift(meeting);
    localStorage.setItem(STORAGE_MEETINGS_KEY, JSON.stringify(list));
  }

  // ── Team ──────────────────────────────────────────────────────────────────

  private static readonly DEFAULT_TEAM: import('../types').TeamMember[] = [
    { email: 'cto@questo.app', name: 'Aditya Kumar', role: 'CTO', title: 'Chief Technology Officer', department: 'Engineering', reportsTo: 'founder@questo.app', totalXp: 15200, level: 17, streakDays: 42, tasksCompleted: 183, deliveryReliability: 97, avatarColor: 'from-indigo-500 to-violet-600', initials: 'AK', joinedAt: '2026-01-01', status: 'Active' },
    { email: 'lead@questo.app', name: 'Priya Patel', role: 'TEAM_LEAD', title: 'Engineering Lead', department: 'Engineering', reportsTo: 'cto@questo.app', totalXp: 8600, level: 13, streakDays: 28, tasksCompleted: 94, deliveryReliability: 94, avatarColor: 'from-cyan-500 to-blue-600', initials: 'PP', joinedAt: '2026-02-15', status: 'Active' },
    { email: 'ananya.dev@company.com', name: 'Ananya Verma', role: 'ENGINEER', title: 'Software Engineer', department: 'Engineering', reportsTo: 'lead@questo.app', totalXp: 4200, level: 9, streakDays: 21, tasksCompleted: 47, deliveryReliability: 92, avatarColor: 'from-purple-500 to-pink-600', initials: 'AV', joinedAt: '2026-03-01', status: 'Active' },
    { email: 'rohan.intern@company.com', name: 'Rohan Sharma', role: 'INTERN', title: 'AI Systems Engineering Intern', department: 'AI Research', reportsTo: 'lead@questo.app', totalXp: 1420, level: 4, streakDays: 14, tasksCompleted: 12, deliveryReliability: 86, avatarColor: 'from-blue-500 to-indigo-600', initials: 'RS', joinedAt: '2026-09-01', status: 'Active' },
    { email: 'dev.intern@company.com', name: 'Devansh Kulkarni', role: 'INTERN', title: 'Infrastructure & Data Intern', department: 'Platform', reportsTo: 'lead@questo.app', totalXp: 980, level: 3, streakDays: 11, tasksCompleted: 8, deliveryReliability: 90, avatarColor: 'from-emerald-500 to-teal-600', initials: 'DK', joinedAt: '2026-09-01', status: 'Active' },
  ];

  public static async getTeam(): Promise<import('../types').TeamMember[]> {
    const remote = await this.requestBackend<{ status: string; team?: import('../types').TeamMember[] }>('/api/team');
    if (remote?.status === 'success' && Array.isArray(remote.team) && remote.team.length > 0) {
      localStorage.setItem(STORAGE_TEAM_KEY, JSON.stringify(remote.team));
      return remote.team;
    }
    return this.readLocal(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
  }

  // ── Platform Organizations ────────────────────────────────────────────────

  public static async getOrganizations(): Promise<TenantOrgItem[]> {
    const remote = await this.requestBackend<{ status: string; orgs?: TenantOrgItem[] }>('/api/orgs');
    if (remote?.status === 'success' && Array.isArray(remote.orgs) && remote.orgs.length > 0) {
      localStorage.setItem(STORAGE_ORGS_KEY, JSON.stringify(remote.orgs));
      return remote.orgs;
    }
    return this.readLocal(STORAGE_ORGS_KEY, DEFAULT_ORGS);
  }

  public static async createOrganization(name: string, plan: TenantOrgItem['plan']): Promise<TenantOrgItem> {
    const remote = await this.requestBackend<{ status: string; org?: TenantOrgItem }>('/api/orgs', {
      method: 'POST',
      body: JSON.stringify({ name, plan }),
    });
    const newOrg: TenantOrgItem = remote?.org || {
      id: `org-${Date.now()}`,
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      status: 'ACTIVE',
      plan,
      currency: 'USD',
      memberCount: 1,
      aiTokensUsed: '0',
      createdAt: new Date().toISOString().split('T')[0],
      region: 'us-east-1',
    };
    const list = this.readLocal(STORAGE_ORGS_KEY, DEFAULT_ORGS);
    localStorage.setItem(STORAGE_ORGS_KEY, JSON.stringify([newOrg, ...list]));
    return newOrg;
  }

  // ── Sentinel Agent & AI Provisions ────────────────────────────────────────

  public static async getAiStatus(): Promise<AiStatus | null> {
    return this.requestBackend<AiStatus>('/api/ai/status');
  }

  public static async runAgentPrompt(prompt: string, role?: string): Promise<AgentResponse> {
    const remote = await this.requestBackend<AgentResponse & { status: string }>('/api/ai/agent', {
      method: 'POST',
      body: JSON.stringify({ prompt, role }),
      signal: AbortSignal.timeout(35000),
    });
    if (remote && remote.summary) {
      return remote;
    }
    return {
      provider: 'local-fallback',
      title: 'Questo Sentinel Local Brief',
      summary: 'Backend microservice is offline; showing local summary. Start `backend` on port 4000 for live workspace aggregation.',
      highlights: ['Run `cd backend && bun run dev` to connect live telemetry.'],
      recommendedRoute: '/app/standups',
      recommendedLabel: 'Open Daily Standups',
    };
  }

  public static async draftStandupDirective(eod: {
    internName: string;
    blockers: string;
    doneYesterday: string;
    plannedToday: string;
  }): Promise<StandupTriageResult> {
    const remote = await this.requestBackend<StandupTriageResult & { status: string }>('/api/ai/standup/triage', {
      method: 'POST',
      body: JSON.stringify(eod),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.draftedDirective) return remote;
    return {
      provider: 'local-fallback',
      draftedDirective: `Escalation reviewed for ${eod.internName}. Unblocking dependency and allocating staging credentials.`,
      severity: eod.blockers && eod.blockers.toLowerCase() !== 'none' ? 'P0' : 'Low',
      suggestedAction: 'Post directive and notify engineer',
    };
  }

  public static async screenCandidate(applicant: {
    name: string;
    role: string;
    skills: string;
  }): Promise<CandidateScreeningResult> {
    const remote = await this.requestBackend<CandidateScreeningResult & { status: string }>('/api/ai/talent/screen', {
      method: 'POST',
      body: JSON.stringify(applicant),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.summary) return remote;
    return {
      provider: 'local-fallback',
      fitScore: 84,
      recommendation: 'Strong Technical Match — Proceed to Screening',
      summary: `${applicant.name} aligns well with ${applicant.role} requirements based on ${applicant.skills}.`,
      strengths: [applicant.skills, 'Startup engineering readiness'],
      interviewQuestions: [
        `Walk through a complex system you built using ${applicant.skills.split(',')[0] || 'your core stack'}.`,
        'How do you debug latency bottlenecks and quota limits in production?',
        'Describe a time you improved code safety or test coverage on a tight deadline.',
      ],
    };
  }

  public static async analyzeLeaveImpact(leave: {
    employeeEmail: string;
    employeeName: string;
    daysCount: number;
  }): Promise<LeaveImpactResult> {
    const remote = await this.requestBackend<LeaveImpactResult & { status: string }>('/api/ai/leaves/impact', {
      method: 'POST',
      body: JSON.stringify(leave),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.recommendation) return remote;
    return {
      provider: 'local-fallback',
      riskLevel: 'Low',
      recommendation: `Safe to approve and protect ${leave.employeeName}'s streak; check sprint queue for handoffs.`,
      impactedTasks: [],
    };
  }
}
