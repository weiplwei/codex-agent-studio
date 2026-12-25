import crypto from 'node:crypto';
import path from 'node:path';
import type {
  AgentInstance,
  AgentWorkState,
  ApprovalAlert,
  DepartmentId,
  JobRole,
  ModelRoutingPolicy,
  ProjectMonitorMetrics,
  ProjectRecord,
  RosterEmployee,
  StudioCapabilities,
  StudioEvent,
  StudioSettings,
  StudioSnapshot,
  StudioTask,
  TimelineEntry,
} from '@studio/shared';
import {
  WORK_STATE_LABELS,
  ROLE_LABELS,
  calculateLevelFromXp,
  computeAchievements,
  createCodexRoster,
  inferDepartmentFromContext,
  mapToolToWorkState,
  parseModelInfo,
  recommendModelForTask,
  redactText,
} from '@studio/shared';
import type { JsonStore } from '../storage/json-store.js';

interface EngineStateContainer {
  activeProjectId: string | null;
  projects: ProjectRecord[];
  roster: RosterEmployee[];
  agents: Map<string, AgentInstance>;
  tasks: StudioTask[];
  approvals: ApprovalAlert[];
  timeline: TimelineEntry[];
  celebrationTrigger: number;
}

const ROLE_TO_PREF_DEPT: Record<JobRole, DepartmentId> = {
  general_manager: 'hq',
  architect: 'architecture',
  developer: 'engineering',
  researcher: 'research',
  qa_engineer: 'qa',
  reviewer: 'security_review',
  designer: 'design',
  writer: 'docs',
  devops: 'devops',
};

const SNAPSHOT_AGENT_LIMIT = 50;

// Input is already scoped to the selected workspace and sorted by recency.
// A busy employee must not disappear behind a burst of completed threads.
function visibleCodexAgents(agents: AgentInstance[]): AgentInstance[] {
  if (agents.length <= SNAPSHOT_AGENT_LIMIT) return agents;
  const live = agents.filter(agent => agent.isLive);
  const parents = new Set(live.flatMap(agent => [agent.parentId, agent.rootConversationId]));
  return [
    ...live.filter(agent => agent.rosterEmployeeId),
    ...live.filter(agent => !agent.rosterEmployeeId),
    ...agents.filter(agent => !agent.isLive && parents.has(agent.id)),
    ...agents.filter(agent => !agent.isLive && !parents.has(agent.id)),
  ].slice(0, SNAPSHOT_AGENT_LIMIT);
}

export class StudioEngine {
  private readonly store: JsonStore;
  private readonly historyLimit: number;
  private settings: StudioSettings;
  private modelRouting: ModelRoutingPolicy;
  private capabilities: StudioCapabilities;

  private readonly live: EngineStateContainer;
  private demo: EngineStateContainer;
  private mode: 'live' | 'demo' = 'live';
  private readonly listeners = new Set<(snapshot: StudioSnapshot) => void>();
  private notifyTimer: NodeJS.Timeout | null = null;
  private codexHost: boolean;
  private readonly codexHints = new WeakMap<AgentInstance, { roleHint?: string; typeNameHint?: string }>();
  private readonly codexEnded = new WeakSet<AgentInstance>();
  private readonly codexPendingTools = new WeakMap<AgentInstance, Set<string>>();
  private readonly codexEstablishedName = new WeakSet<AgentInstance>();

  constructor(opts: {
    store: JsonStore;
    defaultSettings: StudioSettings;
    defaultRouting: ModelRoutingPolicy;
    capabilities: StudioCapabilities;
    host?: 'codex';
    historyLimit?: number;
  }) {
    this.store = opts.store;
    this.historyLimit = opts.historyLimit ?? 400;
    this.capabilities = opts.capabilities;
    this.codexHost = opts.host === 'codex';

    const loaded = this.store.loadAll(opts.defaultSettings, opts.defaultRouting);
    this.settings = loaded.settings;
    this.modelRouting = loaded.modelRouting;

    this.live = {
      activeProjectId: this.codexHost && loaded.activeProjectId === 'proj-default' ? null : loaded.activeProjectId,
      projects: loaded.projects,
      roster: this.codexHost ? createCodexRoster(loaded.roster) : loaded.roster,
      agents: new Map(),
      tasks: loaded.tasks,
      approvals: [],
      timeline: loaded.timeline,
      celebrationTrigger: 0,
    };

    if (this.live.projects.length === 0) {
      const now = new Date().toISOString();
      const defaultProj: ProjectRecord = {
        id: 'proj-default',
        name: '默认工作室空间',
        workspacePath: null,
        description: '汇集未指定工作区目录的会话与任务',
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      this.live.projects.push(defaultProj);
      this.live.activeProjectId = this.codexHost ? null : defaultProj.id;
      this.store.saveProjects(this.live.projects, this.live.activeProjectId);
    }

    this.demo = this.createEmptyDemoContainer();
  }

  private createEmptyDemoContainer(): EngineStateContainer {
    const now = new Date().toISOString();
    return {
      activeProjectId: 'demo-proj-1',
      projects: [
        {
          id: 'demo-proj-1',
          name: '【演示项目】Cozy Weather Mini-App',
          workspacePath: 'D:\\Demo\\cozy-weather-app',
          description: '仅用于本地动画与布局预览的演示项目，与真实数据完全隔离',
          archived: false,
          createdAt: now,
          updatedAt: now,
          isDemo: true,
        },
      ],
      roster: this.live.roster.map((r) => ({
        ...r,
        appearance: { ...r.appearance },
        boundAgentId: null,
      })),
      agents: new Map(),
      tasks: [],
      approvals: [],
      timeline: [],
      celebrationTrigger: 0,
    };
  }

  subscribe(listener: (snapshot: StudioSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private scheduleNotify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      const snap = this.getSnapshot(this.mode);
      for (const fn of this.listeners) {
        try {
          fn(snap);
        } catch {
          // ignore subscriber errors
        }
      }
    }, 60);
  }

  flushNotifyNow(): void {
    if (this.notifyTimer) {
      clearTimeout(this.notifyTimer);
      this.notifyTimer = null;
    }
    const snap = this.getSnapshot(this.mode);
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignore
      }
    }
  }

  setMode(mode: 'live' | 'demo'): StudioSnapshot {
    this.mode = mode;
    if (mode === 'demo' && this.demo.timeline.length === 0) {
      this.demo = this.createEmptyDemoContainer();
    }
    this.flushNotifyNow();
    return this.getSnapshot(this.mode);
  }

  getMode(): 'live' | 'demo' {
    return this.mode;
  }

  resetDemo(): void {
    this.demo = this.createEmptyDemoContainer();
    if (this.mode === 'demo') this.scheduleNotify();
  }

  updateCapabilities(patch: Partial<StudioCapabilities>): void {
    this.capabilities = { ...this.capabilities, ...patch };
    this.scheduleNotify();
  }

  getCapabilities(): StudioCapabilities {
    return this.capabilities;
  }

  getSettings(): StudioSettings {
    return this.settings;
  }

  updateSettings(patch: Partial<StudioSettings>): StudioSettings {
    this.settings = {
      ...this.settings,
      ...patch,
      maxConcurrency: Math.max(1, Math.min(16, patch.maxConcurrency ?? this.settings.maxConcurrency)),
      maxVisibleAgents: Math.max(4, Math.min(40, patch.maxVisibleAgents ?? this.settings.maxVisibleAgents)),
    };
    this.store.saveSettings(this.settings);
    this.scheduleNotify();
    return this.settings;
  }

  getModelRouting(): ModelRoutingPolicy {
    return this.modelRouting;
  }

  updateModelRouting(policy: ModelRoutingPolicy): ModelRoutingPolicy {
    this.modelRouting = policy;
    this.store.saveModelRouting(policy);
    this.scheduleNotify();
    return this.modelRouting;
  }

  getProjectById(projectId: string, mode: 'live' | 'demo' = 'live'): ProjectRecord | undefined {
    const container = mode === 'demo' ? this.demo : this.live;
    return container.projects.find((p) => p.id === projectId);
  }

  ensureProjectForWorkspace(workspacePath: string | null | undefined, container: EngineStateContainer, replay = false): string {
    if (!workspacePath) {
      return container.activeProjectId ?? container.projects[0]?.id ?? 'proj-default';
    }
    const normalizeWorkspace = (value: string) => process.platform === 'win32'
      ? path.resolve(value).toLowerCase()
      : path.resolve(value);
    const normalized = normalizeWorkspace(workspacePath);
    const existing = container.projects.find(
      (p) => p.workspacePath && normalizeWorkspace(p.workspacePath) === normalized,
    );
    if (existing) return existing.id;

    const now = new Date().toISOString();
    const baseName = path.basename(workspacePath) || workspacePath;
    const newProj: ProjectRecord = {
      id: `proj-${crypto.createHash('sha1').update(normalized).digest('hex').slice(0, 8)}`,
      name: baseName,
      workspacePath,
      description: '从会话识别的工作区',
      archived: false,
      createdAt: now,
      updatedAt: now,
      isDemo: container === this.demo,
    };
    container.projects.push(newProj);
    if (container === this.live && !replay) {
      this.store.saveProjects(container.projects, container.activeProjectId);
    }
    return newProj.id;
  }

  createProject(input: { name: string; workspacePath?: string | null; description?: string }): ProjectRecord {
    const now = new Date().toISOString();
    const proj: ProjectRecord = {
      id: `proj-${crypto.randomUUID().slice(0, 8)}`,
      name: redactText(input.name, 80) || '未命名项目',
      workspacePath: input.workspacePath?.trim() || null,
      description: redactText(input.description ?? '', 200),
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    this.live.projects.push(proj);
    this.live.activeProjectId = proj.id;
    this.store.saveProjects(this.live.projects, this.live.activeProjectId);
    this.scheduleNotify();
    return proj;
  }

  switchProject(projectId: string | null): void {
    if (projectId === null || this.live.projects.some((p) => p.id === projectId)) {
      this.live.activeProjectId = projectId;
      this.store.saveProjects(this.live.projects, this.live.activeProjectId);
      this.scheduleNotify();
    }
  }

  archiveProject(projectId: string, archived = true): ProjectRecord | null {
    const proj = this.live.projects.find((p) => p.id === projectId);
    if (!proj) return null;
    proj.archived = archived;
    proj.updatedAt = new Date().toISOString();
    if (archived && this.live.activeProjectId === projectId) {
      const next = this.live.projects.find((p) => !p.archived);
      this.live.activeProjectId = next?.id ?? null;
    }
    this.store.saveProjects(this.live.projects, this.live.activeProjectId);
    this.scheduleNotify();
    return proj;
  }

  private patchRosterEmployee(
    emp: RosterEmployee,
    patch: Partial<Pick<RosterEmployee, 'name' | 'department' | 'roleTitle' | 'personalityTag' | 'responsibilities' | 'appearance'>>,
  ): void {
    if (patch.name !== undefined) emp.name = redactText(patch.name, 40) || emp.name;
    if (patch.department !== undefined) emp.department = patch.department;
    if (patch.roleTitle !== undefined) emp.roleTitle = redactText(patch.roleTitle, 40) || emp.roleTitle;
    if (patch.personalityTag !== undefined) emp.personalityTag = redactText(patch.personalityTag, 60);
    if (patch.responsibilities !== undefined) emp.responsibilities = redactText(patch.responsibilities, 140);
    if (patch.appearance !== undefined) {
      emp.appearance = { ...emp.appearance, ...patch.appearance };
    }
  }

  customizeRosterEmployee(
    id: string,
    patch: Partial<Pick<RosterEmployee, 'name' | 'department' | 'roleTitle' | 'personalityTag' | 'responsibilities' | 'appearance'>>,
  ): RosterEmployee | null {
    const emp = this.live.roster.find((r) => r.id === id);
    if (!emp) return null;
    this.patchRosterEmployee(emp, patch);
    // Sync bound agent display name if active
    if (emp.boundAgentId) {
      const agent = this.live.agents.get(emp.boundAgentId);
      if (agent) {
        agent.displayName = emp.name;
      }
    }
    // Mirror customization into in-memory demo roster so outfit switches apply immediately in Demo Mode too
    const demoEmp = this.demo.roster.find((r) => r.id === id);
    if (demoEmp) {
      this.patchRosterEmployee(demoEmp, patch);
      if (demoEmp.boundAgentId) {
        const demoAgent = this.demo.agents.get(demoEmp.boundAgentId);
        if (demoAgent) {
          demoAgent.displayName = demoEmp.name;
        }
      }
    }
    this.store.saveRoster(this.live.roster);
    this.scheduleNotify();
    return emp;
  }

  createTask(input: {
    projectId?: string;
    title: string;
    prompt: string;
    priority?: StudioTask['priority'];
    complexity?: StudioTask['complexity'];
    highRisk?: boolean;
    dependencies?: string[];
    assignedDepartment?: DepartmentId;
  }): StudioTask {
    const projectId = input.projectId ?? this.live.activeProjectId ?? this.live.projects[0]?.id ?? 'proj-default';
    const deps = (input.dependencies ?? []).filter((d) => this.live.tasks.some((t) => t.id === d));
    const dept = input.assignedDepartment ?? 'hq';
    const rec = recommendModelForTask(
      {
        complexity: input.complexity ?? 'medium',
        highRisk: Boolean(input.highRisk),
        assignedDepartment: dept,
        retryCount: 0,
        priority: input.priority ?? 'normal',
      },
      this.modelRouting,
    );

    const hasIncompleteDeps = deps.some((id) => {
      const dep = this.live.tasks.find((t) => t.id === id);
      return dep && dep.status !== 'completed';
    });

    const now = new Date().toISOString();
    const task: StudioTask = {
      id: `task-${crypto.randomUUID().slice(0, 8)}`,
      projectId,
      title: redactText(input.title, 100),
      prompt: redactText(input.prompt, 2000),
      priority: input.priority ?? 'normal',
      complexity: input.complexity ?? 'medium',
      highRisk: Boolean(input.highRisk),
      dependencies: deps,
      assignedDepartment: dept,
      assignedAgentId: null,
      conversationId: null,
      recommendedTier: rec.tier,
      recommendedModelAlias: rec.modelAlias,
      routingReason: rec.reason,
      retryCount: 0,
      escalated: rec.escalated,
      fileOwners: [],
      conflictWarnings: [],
      status: hasIncompleteDeps ? 'blocked' : 'queued',
      resultSummary: null,
      errorSummary: null,
      createdAt: now,
      updatedAt: now,
    };
    this.live.tasks.unshift(task);
    this.store.saveTasks(this.live.tasks);
    this.scheduleNotify();
    return task;
  }

  updateTask(id: string, patch: Partial<Pick<StudioTask, 'priority' | 'status' | 'conversationId' | 'assignedAgentId' | 'resultSummary' | 'errorSummary'>>): StudioTask | null {
    const task = this.live.tasks.find((t) => t.id === id);
    if (!task) return null;
    Object.assign(task, patch);
    task.updatedAt = new Date().toISOString();
    this.recomputeBlockedTasks(this.live);
    this.store.saveTasks(this.live.tasks);
    this.scheduleNotify();
    return task;
  }

  deleteTask(id: string): boolean {
    const idx = this.live.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.live.tasks.splice(idx, 1);
    for (const t of this.live.tasks) {
      t.dependencies = t.dependencies.filter((d) => d !== id);
    }
    this.recomputeBlockedTasks(this.live);
    this.store.saveTasks(this.live.tasks);
    this.scheduleNotify();
    return true;
  }

  private recomputeBlockedTasks(container: EngineStateContainer): void {
    for (const task of container.tasks) {
      if (task.status === 'blocked' || task.status === 'queued') {
        const blocked = task.dependencies.some((depId) => {
          const dep = container.tasks.find((d) => d.id === depId);
          return dep && dep.status !== 'completed';
        });
        task.status = blocked ? 'blocked' : 'queued';
      }
    }
  }

  /**
   * Central event reducer. Routes demo events strictly to `demo` container and live events to `live`.
   */
  applyEvent(event: StudioEvent): void {
    const isCodex = event.source === 'codex';
    if (isCodex && !event.isDemo && !this.codexHost) {
      this.codexHost = true;
      this.live.roster = createCodexRoster(this.live.roster);
      this.demo.roster = createCodexRoster(this.demo.roster);
      if (this.live.activeProjectId === 'proj-default') this.live.activeProjectId = null;
    }
    const container = event.isDemo ? this.demo : this.live;
    const isLiveContainer = container === this.live;

    const projectId =
      event.projectId ??
      (event.workspacePath ? this.ensureProjectForWorkspace(event.workspacePath, container, event.replay) : undefined) ??
      (isCodex
        ? container.agents.get(event.parentConversationId ?? '')?.projectId ?? null
        : container.activeProjectId);

    let agent = container.agents.get(event.conversationId);
    const isNewAgent = !agent;
    if (!agent) {
      agent = this.createAgentInstance(event, projectId, container);
      container.agents.set(event.conversationId, agent);
    }

    const previousProject = agent.projectId;
    const previousParent = agent.parentId;
    if (projectId && (!agent.projectId || (isCodex && (event.projectId || event.workspacePath)))) {
      agent.projectId = projectId;
    }

    // Link parent-child relationships cleanly
    if (event.parentConversationId && event.parentConversationId !== agent.conversationId) {
      agent.parentId = event.parentConversationId;
      const parent = container.agents.get(event.parentConversationId);
      if (parent && !parent.childIds.includes(agent.conversationId)) {
        parent.childIds.push(agent.conversationId);
      }
    }
    if (event.rootConversationId) agent.rootConversationId = event.rootConversationId;

    if (isCodex) {
      if (isNewAgent || previousProject !== agent.projectId || previousParent !== agent.parentId) {
        this.linkCodexChildren(agent, container);
      }
      this.updateCodexRole(agent, event, container);
    }

    // Update model info if provided
    if (event.modelRaw) {
      const changedModel = agent.modelRaw !== event.modelRaw;
      agent.modelRaw = event.modelRaw;
      const parsed = parseModelInfo(event.modelRaw);
      agent.modelDisplay = parsed.modelDisplay;
      if (!isCodex || changedModel) agent.reasoningTier = parsed.reasoningTier;
    }
    if (event.reasoningTier) agent.reasoningTier = event.reasoningTier;

    // Update real token accounting (never fake!)
    if (event.tokenUsage) {
      const inTok = event.tokenUsage.inputTokens ?? agent.tokenUsage.inputTokens;
      const cacheTok = event.tokenUsage.cacheReadTokens ?? agent.tokenUsage.cacheReadTokens;
      const outTok = event.tokenUsage.outputTokens ?? agent.tokenUsage.outputTokens;
      const total = isCodex
        ? event.tokenUsage.totalTokens ??
          (inTok !== null && outTok !== null ? inTok + outTok : agent.tokenUsage.totalTokens)
        : (inTok ?? 0) + (outTok ?? 0);
      if (inTok !== null || outTok !== null || cacheTok !== null || (isCodex && total !== null)) {
        agent.tokenUsage = {
          available: true,
          inputTokens: inTok ?? null,
          cacheReadTokens: cacheTok ?? null,
          outputTokens: outTok ?? null,
          totalTokens: total,
        };
      }
    }

    if (event.taskSummary && !agent.currentTaskSummary) {
      agent.currentTaskSummary = redactText(event.taskSummary, 160);
    }
    if (event.stepProgress) {
      agent.stepProgress = event.stepProgress;
    }

    if (!isCodex || Date.parse(event.timestamp) > Date.parse(agent.updatedAt)) agent.updatedAt = event.timestamp;
    agent.runtimeMs = Math.max(0, Date.parse(agent.updatedAt) - Date.parse(agent.startedAt));

    let timelineSeverity: TimelineEntry['severity'] = 'info';
    let timelineSummary = '';

    switch (event.type) {
      case 'session.created':
      case 'session.resumed':
      case 'agent.spawned':
      case 'agent.started': {
        if (isCodex && !isNewAgent && (event.type === 'agent.spawned' || event.type === 'session.created')) {
          break;
        }
        agent.isLive = event.isRunning ?? true;
        if (isCodex) {
          this.bindCodexAgent(agent, container);
        } else {
          if (event.roleHint?.trim()) {
            agent.roleTitle = event.roleHint.trim();
            if (!agent.rosterEmployeeId && agent.displayName.startsWith('总指挥-')) {
              agent.displayName = event.roleHint.trim();
            }
          }
          const inferred = inferDepartmentFromContext({
            roleHint: event.roleHint ?? agent.roleTitle,
            typeNameHint: event.typeNameHint,
            isRoot: !agent.parentId,
          });
          agent.department = inferred.department;
          this.bindRosterIfUnbound(agent, inferred.role, container);
        }
        agent.workState = isCodex
          ? agent.isLive ? 'processing' : 'idle'
          : event.taskSummary ? 'assigned' : 'planning';
        timelineSummary =
          event.type === 'agent.spawned'
            ? `启动子智能体 ${agent.displayName} (${agent.roleTitle})`
            : `${agent.displayName} ${event.type === 'session.resumed' ? '恢复工作会话' : '接收新会话任务'}`;
        break;
      }

      case 'task.assigned': {
        agent.isLive = event.isRunning ?? true;
        if (isCodex) {
          this.codexEnded.delete(agent);
          this.codexPendingTools.delete(agent);
          agent.startedAt = event.timestamp;
          agent.runtimeMs = 0;
          agent.currentTaskSummary = null;
          agent.stepProgress = event.stepProgress ?? null;
          agent.recentTools = [];
          agent.recentWorkLogs = [];
          agent.modifiedFiles = [];
          agent.lastDeliverableSummary = null;
          agent.waitingReason = null;
          this.resolveApprovalForAgent(agent.id, container);
          this.bindCodexAgent(agent, container);
        }
        agent.currentTaskSummary = event.taskSummary ? redactText(event.taskSummary, 160) : agent.currentTaskSummary;
        agent.workState = 'assigned';
        agent.lastError = null;
        timelineSummary = `${agent.displayName} 接到任务：${agent.currentTaskSummary ?? '新任务'}`;
        break;
      }

      case 'tool.started': {
        if (isCodex && this.codexEnded.has(agent)) break;
        agent.isLive = true;
        const mapped = mapToolToWorkState(event.toolName, event.toolArgsSummary);
        agent.workState = mapped;
        if (event.toolName === 'invoke_subagent' || event.toolName === 'swarm') {
          agent.waitingReason = '正在创建/调度子智能体';
        } else if (event.toolName === 'request_user_input') {
          agent.waitingReason = '等待用户在 Codex 回答';
        } else if (mapped === 'awaiting_approval') {
          agent.waitingReason = '等待老板在 Antigravity 确认提问/授权';
          this.upsertApprovalAlert(agent, event.toolArgsSummary ?? '需要老板确认', event.timestamp, container);
          timelineSeverity = 'warning';
        } else {
          agent.waitingReason = null;
        }

        if (isCodex) {
          this.bindCodexAgent(agent, container);
        } else {
          const inferred = inferDepartmentFromContext({
            roleHint: event.roleHint ?? agent.roleTitle,
            typeNameHint: event.typeNameHint,
            workState: mapped,
            toolName: event.toolName,
            filePath: event.modifiedFiles?.[0] ?? null,
            isRoot: !agent.parentId,
          });
          if (!agent.rosterEmployeeId) {
            this.bindRosterIfUnbound(agent, inferred.role, container);
          }
          // Keep permanent employee's home department unless actively visiting QA/Meeting/Research
          if (!agent.rosterEmployeeId || mapped === 'testing' || mapped === 'researching' || mapped === 'planning') {
            agent.department = mapped === 'planning' && agent.childIds.length > 0 ? 'meeting_room' : inferred.department;
          }
        }

        const tcId = event.toolCallId ?? `${event.stepIndex ?? Date.now()}-${event.toolName ?? 'tool'}`;
        if (isCodex && event.toolCallId) {
          const pending = this.codexPendingTools.get(agent) ?? new Set<string>();
          pending.add(event.toolCallId);
          this.codexPendingTools.set(agent, pending);
        }
        agent.recentTools = [
          {
            id: tcId,
            name: event.toolName ?? 'unknown_tool',
            summary: redactText(event.toolArgsSummary ?? '', 140),
            status: 'running' as const,
            startedAt: event.timestamp,
          },
          ...agent.recentTools.filter((t) => t.id !== tcId),
        ].slice(0, 12);

        this.pushWorkLog(agent, `调用 ${event.toolName ?? '工具'}: ${redactText(event.toolArgsSummary ?? '', 80)}`);
        timelineSummary = `${agent.displayName} ${WORK_STATE_LABELS[mapped]} (${event.toolName ?? '未知工具'})`;
        break;
      }

      case 'tool.completed': {
        if (isCodex && this.codexEnded.has(agent)) break;
        const matchedCodexTool = Boolean(isCodex && event.toolCallId &&
          this.codexPendingTools.get(agent)?.delete(event.toolCallId));
        if (matchedCodexTool && agent.workState === 'unknown') {
          agent.isLive = true;
        }
        const target = event.toolCallId && isCodex
          ? agent.recentTools.find((tool) => tool.id === event.toolCallId)
          : agent.recentTools.find((tool) => tool.id === event.toolCallId) ?? agent.recentTools[0];
        if (target) {
          target.status = event.toolError ? 'error' : 'done';
          target.completedAt = event.timestamp;
          if (event.toolError) target.error = redactText(event.toolError, 240);
        }
        if (isCodex && !agent.isLive) break;
        if (event.toolError) {
          agent.workState = 'error';
          agent.lastError = redactText(event.toolError, 300);
          timelineSeverity = 'error';
          timelineSummary = `${agent.displayName} 工具执行出错：${redactText(event.toolError, 80)}`;
        } else {
          this.resolveApprovalForAgent(agent.id, container);
          if (!isCodex && event.isRunning === false) {
            agent.workState = 'idle';
            agent.isLive = false;
          }
        }
        if (isCodex && agent.isLive) {
          const running = agent.recentTools.find((tool) => tool.status === 'running');
          agent.workState = running ? mapToolToWorkState(running.name, running.summary) : 'processing';
          if (agent.workState !== 'waiting') agent.waitingReason = null;
        }
        break;
      }

      case 'file.modified': {
        const files = event.modifiedFiles ?? [];
        for (const f of files) {
          const clean = redactText(f, 220);
          if (clean && !agent.modifiedFiles.includes(clean)) {
            agent.modifiedFiles = [clean, ...agent.modifiedFiles].slice(0, 30);
          }
        }
        if (!event.replay) this.detectFileConflicts(agent, files, container);
        if (files.length > 0) {
          this.pushWorkLog(agent, `修改文件: ${path.basename(files[0])}`);
          timelineSummary = `${agent.displayName} 修改了 ${files.map((f) => path.basename(f)).join(', ')}`;
        }
        break;
      }

      case 'agent.waiting': {
        if (isCodex && event.isRunning !== undefined) agent.isLive = event.isRunning;
        agent.workState = 'waiting';
        agent.waitingReason = redactText(event.waitingReason ?? '等待子任务或外部响应', 120);
        timelineSummary = `${agent.displayName} 等待中：${agent.waitingReason}`;
        break;
      }

      case 'approval.requested': {
        if (isCodex && event.isRunning !== undefined) agent.isLive = event.isRunning;
        agent.workState = 'awaiting_approval';
        agent.waitingReason = redactText(event.waitingReason ?? '等待老板授权', 120);
        this.upsertApprovalAlert(agent, agent.waitingReason, event.timestamp, container);
        timelineSeverity = 'warning';
        timelineSummary = `${agent.displayName} 请求老板授权/确认：${agent.waitingReason}`;
        break;
      }

      case 'approval.resolved': {
        this.resolveApprovalForAgent(agent.id, container);
        agent.waitingReason = null;
        agent.workState = 'processing';
        timelineSummary = `${agent.displayName} 已收到处理结果，继续执行`;
        break;
      }

      case 'task.failed': {
        agent.workState = 'error';
        agent.isLive = false;
        if (isCodex) this.resolveApprovalForAgent(agent.id, container);
        agent.lastError = redactText(event.toolError ?? '任务执行失败', 300);
        timelineSeverity = 'error';
        timelineSummary = `${agent.displayName} 任务失败：${redactText(agent.lastError, 90)}`;
        break;
      }

      case 'task.recovered': {
        this.codexEnded.delete(agent);
        agent.workState = 'processing';
        agent.lastError = null;
        agent.isLive = true;
        if (isCodex) this.bindCodexAgent(agent, container);
        timelineSummary = `${agent.displayName} 从异常中恢复并继续运行`;
        break;
      }

      case 'task.completed': {
        const wasAlreadyCompleted = agent.workState === 'completed';
        if (isCodex && this.codexEnded.has(agent)) break;
        agent.workState = 'completed';
        agent.isLive = false;
        agent.waitingReason = null;
        agent.lastDeliverableSummary = event.deliverableSummary
          ? redactText(event.deliverableSummary, 240)
          : agent.lastDeliverableSummary;
        this.resolveApprovalForAgent(agent.id, container);
        if (!wasAlreadyCompleted && !event.replay) {
          this.awardRealCompletion(agent, container);
          container.celebrationTrigger += 1;
        }
        // Historical completions replayed at boot (>30s old) immediately return staff to lounge
        if (!isCodex && agent.rosterEmployeeId && (event.replay || Date.now() - new Date(event.timestamp).getTime() > 30_000)) {
          const emp = container.roster.find((r) => r.id === agent.rosterEmployeeId);
          if (emp && emp.boundAgentId === agent.id) {
            emp.boundAgentId = null;
          }
          agent.rosterEmployeeId = null;
        }
        timelineSeverity = 'success';
        timelineSummary = `${agent.displayName} 完成任务交付`;
        break;
      }

      case 'agent.cancelled':
      case 'agent.exited': {
        agent.workState = 'offline';
        agent.isLive = false;
        agent.waitingReason = null;
        this.resolveApprovalForAgent(agent.id, container);
        // Unbind roster seat so permanent character returns to honest idle/unassigned
        if (!isCodex && agent.rosterEmployeeId) {
          const emp = container.roster.find((r) => r.id === agent.rosterEmployeeId);
          if (emp && emp.boundAgentId === agent.id) {
            emp.boundAgentId = null;
          }
        }
        timelineSummary = `${agent.displayName} ${event.type === 'agent.cancelled' ? '已取消任务' : '已退出会话'}`;
        break;
      }

      case 'usage.updated': {
        // Already merged tokenUsage above
        break;
      }

      case 'state.unknown': {
        agent.workState = event.isRunning ? 'processing' : 'unknown';
        if (isCodex && event.isRunning !== undefined) {
          agent.isLive = event.isRunning;
          agent.waitingReason = null;
        }
        break;
      }
    }

    if (isCodex) {
      if (agent.workState === 'completed' || agent.workState === 'offline' ||
          (agent.workState === 'error' && !agent.isLive)) {
        this.codexEnded.add(agent);
        this.codexPendingTools.delete(agent);
      }
      if (agent.isLive) this.bindCodexAgent(agent, container);
      else if (this.releaseRosterSeat(agent, container)) this.fillCodexSeats(container);
    } else if (agent.isLive && !agent.rosterEmployeeId) {
      const inferred = inferDepartmentFromContext({
        roleHint: event.roleHint ?? agent.roleTitle,
        typeNameHint: event.typeNameHint,
        workState: agent.workState,
        toolName: event.toolName,
        filePath: event.modifiedFiles?.[0] ?? null,
        isRoot: !agent.parentId,
      });
      this.bindRosterIfUnbound(agent, inferred.role, container);
    }

    agent.stateLabel = WORK_STATE_LABELS[agent.workState];

    if (timelineSummary && !event.replay) {
      const entry: TimelineEntry = {
        id: `tl-${event.id}`,
        timestamp: event.timestamp,
        type: event.type,
        projectId: agent.projectId,
        agentId: agent.id,
        agentName: agent.displayName,
        department: agent.department,
        summary: timelineSummary,
        severity: timelineSeverity,
        isDemo: event.isDemo,
      };
      container.timeline.push(entry);
      if (container.timeline.length > this.historyLimit) {
        container.timeline.splice(0, container.timeline.length - this.historyLimit);
      }
      if (isLiveContainer) {
        this.store.appendHistory(entry);
      }
    }

    this.scheduleNotify();
  }

  private createAgentInstance(
    event: StudioEvent,
    projectId: string | null,
    container: EngineStateContainer,
  ): AgentInstance {
    const inferred = inferDepartmentFromContext({
      roleHint: event.roleHint,
      typeNameHint: event.typeNameHint,
      isRoot: !event.parentConversationId,
    });
    const parsedModel = parseModelInfo(event.modelRaw);
    const displayName =
      event.roleHint?.trim() ||
      (event.parentConversationId ? `协作专家-${event.conversationId.slice(0, 4)}` : `总指挥-${event.conversationId.slice(0, 4)}`);

    const agent: AgentInstance = {
      id: event.conversationId,
      conversationId: event.conversationId,
      rootConversationId: event.rootConversationId ?? event.conversationId,
      parentId: event.parentConversationId ?? null,
      childIds: [],
      projectId,
      rosterEmployeeId: null,
      displayName,
      roleTitle: event.roleHint?.trim() || (event.parentConversationId ? 'Subagent 专员' : '主 Agent / 总指挥'),
      department: inferred.department,
      modelRaw: event.modelRaw ?? null,
      modelDisplay: parsedModel.modelDisplay,
      reasoningTier: parsedModel.reasoningTier,
      workState: event.isRunning ? 'processing' : 'idle',
      stateLabel: WORK_STATE_LABELS[event.isRunning ? 'processing' : 'idle'],
      waitingReason: null,
      currentTaskSummary: event.taskSummary ? redactText(event.taskSummary, 160) : null,
      stepProgress: null,
      tokenUsage: {
        available: false,
        inputTokens: null,
        cacheReadTokens: null,
        outputTokens: null,
        totalTokens: null,
      },
      recentTools: [],
      modifiedFiles: [],
      lastError: null,
      lastDeliverableSummary: null,
      recentWorkLogs: [],
      startedAt: event.timestamp,
      updatedAt: event.timestamp,
      runtimeMs: 0,
      isLive: Boolean(event.isRunning),
      isDemo: event.isDemo,
      source: event.source,
    };

    if (event.source !== 'codex') this.bindRosterIfUnbound(agent, inferred.role, container);
    return agent;
  }

  private linkCodexChildren(agent: AgentInstance, container: EngineStateContainer): void {
    const parent = agent.parentId ? container.agents.get(agent.parentId) : undefined;
    if (parent) agent.rootConversationId = parent.rootConversationId;
    for (const child of container.agents.values()) {
      if (child.parentId === agent.id && child !== agent && !agent.childIds.includes(child.id)) {
        agent.childIds.push(child.id);
      }
    }
    const pending = [...agent.childIds];
    const seen = new Set([agent.id]);
    for (const id of pending) {
      const child = container.agents.get(id);
      if (!child || seen.has(id)) continue;
      seen.add(id);
      child.projectId ??= agent.projectId;
      child.rootConversationId = agent.rootConversationId;
      pending.push(...child.childIds);
    }
  }

  private codexAssignment(agent: AgentInstance) {
    return inferDepartmentFromContext({
      ...this.codexHints.get(agent),
      isRoot: !agent.parentId && agent.rootConversationId === agent.conversationId,
      isCodex: true,
    });
  }

  private updateCodexRole(agent: AgentInstance, event: StudioEvent, container: EngineStateContainer): void {
    const hints = this.codexHints.get(agent) ?? {};
    if (event.roleHint?.trim()) hints.roleHint = redactText(event.roleHint.trim(), 80);
    if (event.typeNameHint?.trim()) hints.typeNameHint = redactText(event.typeNameHint.trim(), 80);
    this.codexHints.set(agent, hints);
    const assignment = this.codexAssignment(agent);
    const previousRole = agent.roleTitle;
    agent.roleTitle = assignment.role === 'general_manager'
      ? '总经理 / 总指挥'
      : hints.roleHint ?? ROLE_LABELS[assignment.role];
    if (agent.department !== assignment.department) {
      const released = this.releaseRosterSeat(agent, container);
      this.codexEstablishedName.delete(agent);
      agent.department = assignment.department;
      if (released) this.fillCodexSeats(container);
    }
    if (!agent.rosterEmployeeId && (!this.codexEstablishedName.has(agent) || previousRole !== agent.roleTitle)) {
      this.nameUnboundCodexAgent(agent, this.codexRosterChoices(agent, container)[0]);
    }
  }

  private codexRosterChoices(agent: AgentInstance, container: EngineStateContainer): RosterEmployee[] {
    const { role } = this.codexAssignment(agent);
    const matches = container.roster.filter((employee) => employee.role === role);
    if (role === 'developer' && /\b(?:backend|algorithm)\b/i.test(this.codexHints.get(agent)?.typeNameHint ?? '')) {
      const backend = matches.find((employee) => employee.id === 'emp-dev-2');
      if (backend) return [backend, ...matches.filter((employee) => employee !== backend)];
    }
    return matches;
  }

  private bindCodexAgent(agent: AgentInstance, container: EngineStateContainer): void {
    if (!agent.isLive || agent.rosterEmployeeId) return;
    const choices = this.codexRosterChoices(agent, container);
    const employee = choices.find((candidate) => !candidate.boundAgentId);
    if (!employee) {
      this.nameUnboundCodexAgent(agent, choices[0]);
      return;
    }
    employee.boundAgentId = agent.id;
    agent.rosterEmployeeId = employee.id;
    agent.displayName = employee.name;
    this.codexEstablishedName.add(agent);
  }

  private nameUnboundCodexAgent(agent: AgentInstance, employee?: RosterEmployee): void {
    agent.displayName = `${employee?.name ?? agent.roleTitle} · ${agent.id.slice(-4)}`;
  }

  private releaseRosterSeat(agent: AgentInstance, container: EngineStateContainer): boolean {
    if (!agent.rosterEmployeeId) return false;
    const employee = container.roster.find((candidate) => candidate.id === agent.rosterEmployeeId);
    if (employee?.boundAgentId === agent.id) employee.boundAgentId = null;
    agent.rosterEmployeeId = null;
    return true;
  }

  private fillCodexSeats(container: EngineStateContainer): void {
    for (const agent of container.agents.values()) {
      if (agent.source === 'codex') this.bindCodexAgent(agent, container);
    }
  }

  private bindRosterIfUnbound(agent: AgentInstance, preferredRole: JobRole, container: EngineStateContainer): void {
    if (agent.rosterEmployeeId) return;
    if (!agent.isLive && agent.workState !== 'assigned' && agent.workState !== 'planning') {
      // Do not occupy permanent roster seats with historical offline conversations
      return;
    }

    // Prefer unbound employee by exact existing displayName (e.g. multi-turn resume of "Gemini"), then role/dept, then any free seat
    const nameMatch = container.roster.find(
      (r) => !r.boundAgentId && r.name === agent.displayName,
    );
    const exactMatch =
      nameMatch ??
      container.roster.find(
        (r) => !r.boundAgentId && (r.role === preferredRole || r.department === ROLE_TO_PREF_DEPT[preferredRole]),
      );
    const anyFree = exactMatch ?? container.roster.find((r) => !r.boundAgentId);
    if (anyFree) {
      anyFree.boundAgentId = agent.id;
      agent.rosterEmployeeId = anyFree.id;
      if (!agent.parentId || agent.displayName.startsWith('总指挥-')) {
        agent.displayName = anyFree.name;
      }
      agent.department = anyFree.department;
    }
  }

  private pushWorkLog(agent: AgentInstance, line: string): void {
    agent.recentWorkLogs = [line, ...agent.recentWorkLogs].slice(0, 15);
  }

  private upsertApprovalAlert(
    agent: AgentInstance,
    questionSummary: string,
    createdAt: string,
    container: EngineStateContainer,
  ): void {
    const existing = container.approvals.find((a) => a.agentId === agent.id && !a.resolved);
    if (existing) {
      existing.questionSummary = redactText(questionSummary, 200);
      return;
    }
    container.approvals.unshift({
      id: `appr-${crypto.randomUUID().slice(0, 8)}`,
      agentId: agent.id,
      agentName: agent.displayName,
      conversationId: agent.conversationId,
      projectId: agent.projectId,
      questionSummary: redactText(questionSummary, 200),
      createdAt,
      resolved: false,
      note: agent.source === 'codex' ? '请在 Codex 中确认。' : '请在 Antigravity 原生授权弹窗中确认（工作室绝不绕过安全审批机制）。',
    });
    if (container.approvals.length > 50) container.approvals.length = 50;
  }

  private resolveApprovalForAgent(agentId: string, container: EngineStateContainer): void {
    for (const appr of container.approvals) {
      if (appr.agentId === agentId && !appr.resolved) {
        appr.resolved = true;
      }
    }
  }

  private detectFileConflicts(agent: AgentInstance, files: string[], container: EngineStateContainer): void {
    if (files.length === 0) return;
    for (const other of container.agents.values()) {
      if (other.id === agent.id || !other.isLive) continue;
      for (const f of files) {
        if (other.modifiedFiles.includes(f)) {
          const msg = `并发文件冲突风险：${agent.displayName} 与 ${other.displayName} 同时修改 ${path.basename(f)}`;
          for (const task of container.tasks) {
            if (task.status === 'running' && !task.conflictWarnings.includes(msg)) {
              task.conflictWarnings.push(msg);
            }
          }
        }
      }
    }
  }

  private awardRealCompletion(agent: AgentInstance, container: EngineStateContainer): void {
    if (!agent.rosterEmployeeId) return;
    const emp = container.roster.find((r) => r.id === agent.rosterEmployeeId);
    if (!emp) return;
    emp.completedTasksCount += 1;
    emp.xp += 35;
    emp.level = calculateLevelFromXp(emp.xp);
    if (container === this.live) {
      this.store.saveRoster(container.roster);
    }
  }

  /**
   * Authoritative status sync from ConversationService or transcript staleness sweep.
   */
  syncAgentLiveness(
    conversationId: string,
    opts: { isRunning: boolean; title?: string; summary?: string; updatedAt?: string },
  ): void {
    const agent = this.live.agents.get(conversationId);
    if (!agent) return;
    const prevBound = agent.rosterEmployeeId;
    const changed = agent.isLive !== opts.isRunning;
    agent.isLive = opts.isRunning;
    if (opts.title && !agent.currentTaskSummary) {
      agent.currentTaskSummary = redactText(opts.title, 120);
    } else if (opts.summary && !agent.currentTaskSummary) {
      agent.currentTaskSummary = redactText(opts.summary, 120);
    }
    if (opts.isRunning) {
      if (agent.source === 'codex') {
        this.bindCodexAgent(agent, this.live);
      } else if (!agent.rosterEmployeeId) {
        const inferred = inferDepartmentFromContext({
          roleHint: agent.roleTitle,
          isRoot: !agent.parentId,
        });
        this.bindRosterIfUnbound(agent, inferred.role, this.live);
      }
      if (agent.workState === 'idle' || agent.workState === 'completed' ||
          (agent.source === 'codex' && ['offline', 'error', 'unknown'].includes(agent.workState))) {
        agent.workState = 'processing';
        agent.stateLabel = WORK_STATE_LABELS.processing;
      }
    } else if (agent.workState !== 'completed' && agent.workState !== 'error') {
      agent.workState = 'idle';
      agent.stateLabel = WORK_STATE_LABELS.idle;
      agent.waitingReason = null;
      if (agent.rosterEmployeeId) {
        const emp = this.live.roster.find((r) => r.id === agent.rosterEmployeeId);
        if (emp && emp.boundAgentId === agent.id) {
          emp.boundAgentId = null;
        }
        agent.rosterEmployeeId = null;
      }
    }
    if (!opts.isRunning && agent.source === 'codex') {
      this.releaseRosterSeat(agent, this.live);
      this.fillCodexSeats(this.live);
    }
    if (changed || prevBound !== agent.rosterEmployeeId) this.scheduleNotify();
  }

  sweepStaleAgents(staleWindowMs: number): void {
    const now = Date.now();
    let changed = false;
    for (const agent of this.live.agents.values()) {
      const age = now - new Date(agent.updatedAt).getTime();
      if (agent.isLive) {
        if (age > staleWindowMs && (agent.source === 'codex' || agent.workState !== 'awaiting_approval')) {
          agent.isLive = false;
          if (agent.source === 'codex') {
            agent.workState = 'unknown';
            agent.stateLabel = WORK_STATE_LABELS.unknown;
            agent.waitingReason = null;
          } else if (agent.workState !== 'completed' && agent.workState !== 'error') {
            agent.workState = 'idle';
            agent.stateLabel = WORK_STATE_LABELS.idle;
          }
          this.releaseRosterSeat(agent, this.live);
          changed = true;
        }
      } else if (agent.rosterEmployeeId && age > staleWindowMs) {
        // After recent completion celebration (~staleWindowMs), unbind seat so employee walks back to Break Lounge
        changed = this.releaseRosterSeat(agent, this.live) || changed;
      }
    }
    if (changed) {
      if (this.codexHost) this.fillCodexSeats(this.live);
      this.scheduleNotify();
    }
  }

  getSnapshot(requestedMode?: 'live' | 'demo'): StudioSnapshot {
    const mode = requestedMode ?? this.mode;
    const container = mode === 'demo' ? this.demo : this.live;
    const allAgents = Array.from(container.agents.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    const activeProjectId = container.activeProjectId;
    const scopeCodexWorkspace = this.codexHost && mode === 'live' && activeProjectId !== null;
    const scopedToWorkspace = (item: { projectId: string | null }) =>
      !scopeCodexWorkspace || (item.projectId ?? 'proj-default') === activeProjectId;
    // Child events may have been persisted before the parent's workspace was known.
    const withWorkspace = <T extends TimelineEntry | ApprovalAlert>(entry: T): T => {
      if (!this.codexHost || mode !== 'live' || entry.projectId || !entry.agentId) return entry;
      const projectId = container.agents.get(entry.agentId)?.projectId;
      return projectId ? { ...entry, projectId } : entry;
    };
    const filteredAgents = scopeCodexWorkspace
      ? allAgents.filter(scopedToWorkspace)
      : activeProjectId
        ? allAgents.filter((agent) => !agent.projectId || agent.projectId === activeProjectId || agent.isLive)
        : allAgents;
    const tasks = container.tasks.filter(scopedToWorkspace);
    const approvals = container.approvals.map(withWorkspace).filter(scopedToWorkspace);
    const visibleAgents = this.codexHost && mode === 'live'
      ? visibleCodexAgents(filteredAgents)
      : filteredAgents.slice(0, SNAPSHOT_AGENT_LIMIT);
    const visibleAgentIds = new Set(visibleAgents.map((agent) => agent.id));
    const roster = scopeCodexWorkspace ? container.roster.map((employee) =>
      employee.boundAgentId && !visibleAgentIds.has(employee.boundAgentId)
        ? { ...employee, boundAgentId: null, bindingHidden: true }
        : employee,
    ) : container.roster;
    const metrics = this.computeMetrics(activeProjectId, filteredAgents, tasks, approvals, mode);

    return {
      mode,
      isDemo: mode === 'demo',
      generatedAt: new Date().toISOString(),
      activeProjectId,
      projects: container.projects,
      roster,
      agents: visibleAgents,
      tasks,
      approvals,
      timeline: container.timeline.map(withWorkspace).filter(scopedToWorkspace).slice(-120).reverse(),
      achievements: computeAchievements(container.roster, allAgents, container.projects.filter((p) => !p.archived).length),
      metrics,
      settings: this.settings,
      modelRouting: this.modelRouting,
      capabilities: this.capabilities,
      celebrationTrigger: container.celebrationTrigger,
    };
  }

  private computeMetrics(
    projectId: string | null,
    agents: AgentInstance[],
    tasks: StudioTask[],
    approvals: ApprovalAlert[],
    mode: StudioSnapshot['mode'],
  ): ProjectMonitorMetrics {
    const scopedTasks = projectId ? tasks.filter((t) => t.projectId === projectId) : tasks;
    const modelUsageCounts: Record<string, number> = {};
    let totalIn: number | null = null;
    let totalCache: number | null = null;
    let totalOut: number | null = null;

    for (const a of agents) {
      if (a.modelRaw) {
        const key = `${a.modelDisplay} (${a.reasoningTier})`;
        modelUsageCounts[key] = (modelUsageCounts[key] ?? 0) + 1;
      }
      if (a.tokenUsage.available) {
        if (a.tokenUsage.inputTokens !== null) totalIn = (totalIn ?? 0) + a.tokenUsage.inputTokens;
        if (a.tokenUsage.cacheReadTokens !== null) totalCache = (totalCache ?? 0) + a.tokenUsage.cacheReadTokens;
        if (a.tokenUsage.outputTokens !== null) totalOut = (totalOut ?? 0) + a.tokenUsage.outputTokens;
      }
    }

    const activeAgentsCount = agents.filter((a) => a.isLive).length;
    const runningTasksCount =
      scopedTasks.filter((t) => t.status === 'running').length || activeAgentsCount;
    const waitingTasksCount =
      scopedTasks.filter((t) => t.status === 'queued' || t.status === 'blocked').length +
      agents.filter((a) => a.workState === 'waiting').length;
    const completedTasksCount =
      scopedTasks.filter((t) => t.status === 'completed').length +
      agents.filter((a) => a.workState === 'completed').length;
    const failedTasksCount =
      scopedTasks.filter((t) => t.status === 'failed').length +
      agents.filter((a) => a.workState === 'error').length;
    const attentionRequiredCount = new Set([
      ...approvals.filter(a => !a.resolved).map(a => a.agentId),
      ...agents.filter(a => a.isLive && (a.workState === 'awaiting_approval' || a.workState === 'error')).map(a => a.id),
    ]).size;

    return {
      projectId,
      runningTasksCount,
      activeAgentsCount,
      waitingTasksCount,
      completedTasksCount,
      failedTasksCount,
      attentionRequiredCount,
      modelUsageCounts,
      totalInputTokens: totalIn,
      totalCacheReadTokens: totalCache,
      totalOutputTokens: totalOut,
      tokenAccountingNote: mode === 'demo'
        ? '演示用量为模拟数据，不计入实况统计。'
        : totalIn === null && totalOut === null && totalCache === null
          ? '当前会话未提供 Token 用量字段（未知/不可用）'
          : '统计自真实会话日志中可获取的 Token 字段',
    };
  }

  exportSanitizedData(): Record<string, unknown> {
    return {
      exportedAt: new Date().toISOString(),
      note: 'Sanitized export from AI Agent Studio (Live Mode only; private thinking stripped; secrets redacted).',
      projects: this.live.projects,
      roster: this.live.roster,
      tasks: this.live.tasks,
      agents: Array.from(this.live.agents.values()),
      timeline: this.live.timeline,
      settings: this.settings,
      modelRouting: this.modelRouting,
    };
  }
}
