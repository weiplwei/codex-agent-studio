import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_ROUTING_POLICY, type StudioCapabilities, type StudioEvent, type StudioSettings } from '@studio/shared';
import { JsonStore } from '../packages/server/src/storage/json-store.js';
import { StudioEventBus } from '../packages/server/src/core/event-bus.js';
import { StudioEngine } from '../packages/server/src/core/studio-engine.js';
import { normalizeHookPayload } from '../packages/server/src/adapters/hook-adapter.js';

const tempDirs: string[] = [];
afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('Codex StudioEngine', () => {
  function openStudio(dataDir: string) {
    return new StudioEngine({
      store: new JsonStore(dataDir),
      defaultSettings: DEFAULT_SETTINGS,
      defaultRouting: DEFAULT_MODEL_ROUTING_POLICY,
      capabilities: DUMMY_CAPS,
      host: 'codex',
    });
  }

  function tempStudioDir() {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-codex-'));
    tempDirs.push(dataDir);
    return dataDir;
  }

  function publishTo(engine: StudioEngine) {
    let sequence = 0;
    return (type: StudioEvent['type'], conversationId: string, fields: Partial<StudioEvent> = {}) => {
      const id = `ev-${++sequence}`;
      engine.applyEvent({
        id,
        dedupeKey: id,
        type,
        conversationId,
        source: 'codex',
        timestamp: new Date().toISOString(),
        isDemo: false,
        ...fields,
      });
    };
  }

  it('matches real roles and promotes a concurrent specialist without borrowing other seats', () => {
    const engine = openStudio(tempStudioDir());
    const publish = publishTo(engine);
    const root = 'root-thread';
    const child = { parentConversationId: root };
    publish('agent.spawned', 'architect-1', { ...child, roleHint: 'architect' });
    publish('agent.spawned', 'architect-2', { ...child, roleHint: 'architect' });
    publish('agent.spawned', 'quick-1', { ...child, roleHint: 'quick-worker', typeNameHint: 'design' });
    publish('agent.spawned', 'developer-1', { ...child, roleHint: 'developer', typeNameHint: 'backend' });
    publish('task.assigned', root, { roleHint: 'architect', workspacePath: path.join(os.tmpdir(), 'workspace-a') });
    publish('task.assigned', 'another-root', { workspacePath: path.join(os.tmpdir(), 'workspace-b') });

    const getAgent = (id: string) => engine.getSnapshot().agents.find((agent) => agent.id === id);
    const getEmployee = (id: string) => engine.getSnapshot().roster.find((employee) => employee.id === id);
    expect(engine.getSnapshot().activeProjectId).toBeNull();
    expect(getEmployee('emp-gm')?.appearance.crosspetId).toBe('gpt');
    expect(getEmployee('emp-arch')?.appearance.crosspetId).toBe('gemini');
    expect(getAgent(root)).toMatchObject({ displayName: 'GPT', department: 'hq' });
    expect(getAgent(root)?.childIds).toEqual(['architect-1', 'architect-2', 'quick-1', 'developer-1']);
    expect(getAgent('architect-1')).toMatchObject({
      displayName: 'Gemini',
      roleTitle: 'architect',
      rootConversationId: root,
      projectId: getAgent(root)?.projectId,
    });
    expect(getAgent('architect-2')).toMatchObject({ department: 'architecture', rosterEmployeeId: null });
    expect(getAgent('architect-2')?.displayName).toBe('Gemini · ct-2');
    expect(getAgent('another-root')).toMatchObject({ department: 'hq', rosterEmployeeId: null });
    expect(getAgent('quick-1')).toMatchObject({ displayName: '豆包', roleTitle: 'quick-worker' });
    expect(getAgent('developer-1')).toMatchObject({ displayName: 'DeepSeek', roleTitle: 'developer' });

    publish('task.completed', 'architect-1');
    publish('task.completed', 'architect-1');
    publish('agent.cancelled', root);
    expect(getEmployee('emp-arch')).toMatchObject({ boundAgentId: 'architect-2', completedTasksCount: 1, xp: 35 });
    expect(getEmployee('emp-gm')).toMatchObject({ boundAgentId: 'another-root', completedTasksCount: 0 });
    expect(getAgent(root)?.rosterEmployeeId).toBeNull();
    expect(engine.getSnapshot().celebrationTrigger).toBe(1);

    engine.switchProject(getAgent(root)?.projectId ?? null);
    expect(getAgent('another-root')).toBeUndefined();
    expect(getEmployee('emp-gm')).toMatchObject({ boundAgentId: null, bindingHidden: true });
    expect(getEmployee('emp-arch')).toMatchObject({ boundAgentId: 'architect-2' });
    expect(getEmployee('emp-arch')).not.toHaveProperty('bindingHidden');
    engine.switchProject(null);
    expect(getEmployee('emp-gm')).toMatchObject({ boundAgentId: 'another-root' });
    expect(getEmployee('emp-gm')).not.toHaveProperty('bindingHidden');
    engine.sweepStaleAgents(-1);
    expect(getEmployee('emp-arch')?.boundAgentId).toBeNull();
    publish('state.unknown', 'architect-2', { isRunning: true });
    expect(getAgent('architect-2')).toMatchObject({ displayName: 'Gemini', workState: 'processing' });
  });

  it('shows child-first activity in the inherited workspace while respecting explicit project IDs', () => {
    const engine = openStudio(tempStudioDir());
    const publish = publishTo(engine);
    const main = engine.createProject({ name: 'Studio' });
    const other = engine.createProject({ name: 'Docs' });
    publish('task.assigned', 'child', { parentConversationId: 'parent' });
    publish('task.assigned', 'other-child', { parentConversationId: 'parent', projectId: other.id });
    publish('task.assigned', 'parent', { projectId: main.id });
    engine.switchProject(main.id);
    expect(engine.getSnapshot().timeline.map(entry => entry.agentId)).toEqual(['parent', 'child']);
    engine.switchProject(other.id);
    expect(engine.getSnapshot().timeline.map(entry => entry.agentId)).toEqual(['other-child']);
    engine.switchProject('proj-default');
    expect(engine.getSnapshot().timeline).toHaveLength(0);
  });

  it('keeps a live child and its main session visible ahead of newer history in both monitor views', () => {
    const engine = openStudio(tempStudioDir());
    const publish = publishTo(engine);
    const project = engine.createProject({ name: 'Studio' });
    const older = { projectId: project.id, replay: true, timestamp: new Date(Date.now() - 60_000).toISOString() };
    publish('task.completed', 'main-thread', older);
    publish('task.assigned', 'busy-child', { ...older, parentConversationId: 'main-thread', roleHint: 'tester' });
    for (let i = 0; i < 55; i++) {
      publish('task.completed', `recent-${i}`, { projectId: project.id, replay: true });
    }

    for (const scope of [project.id, null]) {
      engine.switchProject(scope);
      const snapshot = engine.getSnapshot();
      expect(snapshot.agents).toHaveLength(50);
      expect(snapshot.metrics.activeAgentsCount).toBe(1);
      expect(snapshot.agents.map(a => a.id)).toEqual(expect.arrayContaining(['main-thread', 'busy-child']));
      expect(snapshot.roster.find(r => r.role === 'qa_engineer')?.boundAgentId).toBe('busy-child');
    }
  });

  it.each(['task.failed', 'task.completed', 'agent.cancelled'] as const)(
    'recovers a timed-out command after replay, then ignores output after %s',
    (endType) => {
      const engine = openStudio(tempStudioDir());
      const publish = publishTo(engine);
      const getRoot = () => engine.getSnapshot().agents[0];
      publish('task.assigned', 'root', { replay: true });
      publish('tool.started', 'root', { toolName: 'exec_command', toolCallId: 'long-call', replay: true });
      engine.sweepStaleAgents(-1);
      expect(getRoot()).toMatchObject({ isLive: false, workState: 'unknown', rosterEmployeeId: null });
      expect(engine.getSnapshot().roster[0].boundAgentId).toBeNull();
      publish('tool.completed', 'root', { toolCallId: 'unmatched' });
      expect(getRoot().isLive).toBe(false);
      publish('tool.completed', 'root', { toolCallId: 'long-call' });
      expect(getRoot()).toMatchObject({ isLive: true, workState: 'processing', rosterEmployeeId: 'emp-gm' });

      publish('tool.started', 'root', { toolName: 'exec_command', toolCallId: 'ending-call' });
      publish(endType, 'root');
      const endState = getRoot().workState;
      publish('tool.completed', 'root', { toolCallId: 'ending-call' });
      expect(getRoot()).toMatchObject({ isLive: false, workState: endState, rosterEmployeeId: null, displayName: 'GPT' });
      expect(engine.getSnapshot().timeline.find((entry) => entry.type === endType)?.agentName).toBe('GPT');
      expect(engine.getSnapshot().roster[0].completedTasksCount).toBe(endType === 'task.completed' ? 1 : 0);

      publish('task.assigned', 'root');
      engine.sweepStaleAgents(-1);
      publish('tool.completed', 'root', { toolCallId: 'ending-call' });
      expect(getRoot()).toMatchObject({ isLive: false, workState: 'unknown' });
      publish('tool.started', 'root', { toolName: 'exec_command', toolCallId: 'next-call' });
      publish('task.completed', 'root');
      expect(getRoot()).toMatchObject({ isLive: false, workState: 'completed', rosterEmployeeId: null });
      expect(engine.getSnapshot().roster[0].completedTasksCount).toBe(endType === 'task.completed' ? 2 : 1);
    },
  );

  it('replays the latest turn without recording history or granting completion credit again', () => {
    const dataDir = tempStudioDir();
    const initial = openStudio(dataDir);
    const initialPublish = publishTo(initial);
    initialPublish('task.assigned', 'root');
    initialPublish('task.completed', 'root');
    const historyBefore = fs.readFileSync(path.join(dataDir, 'history.jsonl'), 'utf8');

    const restored = openStudio(dataDir);
    const publish = publishTo(restored);
    publish('task.assigned', 'root', { replay: true });
    publish('tool.started', 'root', { toolName: 'exec_command', toolCallId: 'old-call', replay: true });
    publish('task.completed', 'root', { replay: true });
    publish('tool.completed', 'root', { toolCallId: 'old-call' });
    expect(restored.getSnapshot().agents[0]).toMatchObject({ isLive: false, workState: 'completed' });
    expect(restored.getSnapshot().celebrationTrigger).toBe(0);
    expect(restored.getSnapshot().roster[0]).toMatchObject({ boundAgentId: null, completedTasksCount: 1, xp: 35 });
    expect(fs.readFileSync(path.join(dataDir, 'history.jsonl'), 'utf8')).toBe(historyBefore);

    publish('task.assigned', 'root');
    publish('usage.updated', 'root', {
      modelRaw: 'gpt-test',
      reasoningTier: 'High',
      tokenUsage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
    });
    publish('usage.updated', 'root', {
      modelRaw: 'gpt-test',
      tokenUsage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 },
    });
    publish('tool.started', 'root', { toolName: 'exec_command', toolArgsSummary: '运行测试', toolCallId: 'exec' });
    expect(restored.getSnapshot().agents[0]).toMatchObject({
      workState: 'testing',
      reasoningTier: 'High',
      tokenUsage: { inputTokens: 20, outputTokens: 5, totalTokens: 25 },
    });
    publish('tool.completed', 'root', { toolName: 'exec_command', toolCallId: 'exec' });
    expect(restored.getSnapshot().agents[0]).toMatchObject({ workState: 'processing', isLive: true });
    publish('task.completed', 'root');
    expect(restored.getSnapshot().roster[0]).toMatchObject({ boundAgentId: null, completedTasksCount: 2, xp: 70 });
  });
});

const DEFAULT_SETTINGS: StudioSettings = {
  maxConcurrency: 4,
  maxVisibleAgents: 18,
  avatarStyle: 'crosspet',
  officeTheme: 'warm_oak',
  dayNightMode: 'auto',
  weather: 'clear',
  lowPerformanceMode: false,
  reducedMotion: false,
  muted: true,
  showDecorProps: true,
  showPet: true,
};

const DUMMY_CAPS: StudioCapabilities = {
  transcriptWatcher: { available: true, reason: 'ok' },
  hookIngest: { available: true, reason: 'ok' },
  conversationApi: { available: false, reason: 'standalone' },
  taskDispatch: { available: false, reason: 'standalone' },
  taskCancel: { available: false, reason: 'unsupported' },
  approvalAction: { available: false, reason: 'never bypass' },
  gitInspection: { available: true, reason: 'ok' },
  mcpApp: { available: true, reason: 'ok' },
};

describe('StudioEngine & HookAdapter', () => {
  it('deduplicates hook events, tracks approval alerts, persists live data across restarts, and isolates Demo mode', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-data-'));
    tempDirs.push(dataDir);

    const store = new JsonStore(dataDir);
    const bus = new StudioEventBus();
    const engine = new StudioEngine({
      store,
      defaultSettings: DEFAULT_SETTINGS,
      defaultRouting: DEFAULT_MODEL_ROUTING_POLICY,
      capabilities: DUMMY_CAPS,
    });
    bus.on('studio_event', (e) => engine.applyEvent(e));

    // Create a real project and task
    const proj = engine.createProject({ name: '真实项目 A', workspacePath: dataDir, description: 'test' });
    const t1 = engine.createTask({ projectId: proj.id, title: '第一步', prompt: 'design' });
    const t2 = engine.createTask({ projectId: proj.id, title: '第二步', prompt: 'build', dependencies: [t1.id] });
    expect(t2.status).toBe('blocked');
    engine.updateTask(t1.id, { status: 'completed' });
    expect(engine.getSnapshot('live').tasks.find((t) => t.id === t2.id)?.status).toBe('queued');

    // Ingest hook events + duplicate check
    const startEv = normalizeHookPayload({
      conversationId: 'conv-real-1',
      hookEventName: 'SessionStart',
      workspacePaths: [dataDir],
      modelName: 'gemini-4-neon-high',
      lastUserInput: 'Fix auth bug',
    });
    expect(startEv).not.toBeNull();
    expect(bus.publish(startEv!)).toBe(true);
    expect(bus.publish(startEv!)).toBe(false); // duplicate dropped

    const askEv = normalizeHookPayload({
      conversationId: 'conv-real-1',
      hookEventName: 'PreToolUse',
      stepIdx: 3,
      toolCall: { id: 'tc-ask', name: 'ask_question', args: { question: '是否允许写入配置文件？' } },
    });
    bus.publish(askEv!);

    let liveSnap = engine.getSnapshot('live');
    expect(liveSnap.approvals.filter((a) => !a.resolved)).toHaveLength(1);
    expect(liveSnap.agents[0].workState).toBe('awaiting_approval');

    // Switch to Demo mode and fire demo event — must NOT pollute live state or disk
    engine.setMode('demo');
    engine.applyEvent({
      id: 'demo-1',
      dedupeKey: 'demo-1',
      type: 'task.completed',
      timestamp: new Date().toISOString(),
      source: 'demo',
      isDemo: true,
      conversationId: 'demo-agent-1',
      deliverableSummary: 'DEMO ONLY DELIVERABLE',
      isRunning: false,
    });

    const demoSnap = engine.getSnapshot('demo');
    expect(demoSnap.isDemo).toBe(true);
    expect(demoSnap.agents.some((a) => a.conversationId === 'demo-agent-1')).toBe(true);

    liveSnap = engine.getSnapshot('live');
    expect(liveSnap.isDemo).toBe(false);
    expect(liveSnap.agents.some((a) => a.conversationId === 'demo-agent-1')).toBe(false);

    // Restart engine from disk and confirm projects, tasks, and history survived while demo data did not
    const store2 = new JsonStore(dataDir);
    const engine2 = new StudioEngine({
      store: store2,
      defaultSettings: DEFAULT_SETTINGS,
      defaultRouting: DEFAULT_MODEL_ROUTING_POLICY,
      capabilities: DUMMY_CAPS,
    });
    const restored = engine2.getSnapshot('live');
    expect(restored.projects.some((p) => p.name === '真实项目 A')).toBe(true);
    expect(restored.tasks.some((t) => t.id === t2.id)).toBe(true);
    expect(restored.timeline.some((entry) => entry.summary.includes('DEMO'))).toBe(false);
    expect(restored.roster.find((r) => r.id === 'emp-gm')?.appearance.crosspetId).toBe('gemini');
    expect(restored.roster.find((r) => r.id === 'emp-arch')?.name).toBe('GPT');
    expect(restored.roster.find((r) => r.id === 'emp-dev-1')?.name).toBe('Claude');
    expect(restored.roster.find((r) => r.id === 'emp-dev-2')?.name).toBe('DeepSeek');

    // Legacy roster.json missing capabilityBasis / with old names should migrate cleanly
    const legacyRoster = structuredClone(restored.roster);
    legacyRoster[0].name = '小岚 (Lan)';
    delete legacyRoster[0].capabilityBasis;
    delete legacyRoster[0].appearance.crosspetId;
    legacyRoster[1].name = '墨白 (Mobai)';
    delete legacyRoster[1].capabilityBasis;
    store.saveRoster(legacyRoster);
    const store3 = new JsonStore(dataDir);
    const loaded3 = store3.loadAll(DEFAULT_SETTINGS, DEFAULT_MODEL_ROUTING_POLICY);
    expect(loaded3.roster[0].name).toBe('Gemini');
    expect(loaded3.roster[0].appearance.crosspetId).toBe('gemini');
    expect(loaded3.roster[0].rankBadge).toBe('👑 最高上级');
    expect(loaded3.roster[0].reportsTo).toBe('老板 (你)');
    expect(loaded3.roster[1].name).toBe('GPT');
    expect(loaded3.roster[1].appearance.crosspetId).toBe('gpt');
    expect(loaded3.roster[1].reportsTo).toBe('Gemini (反重力总指挥)');
  });

  it('compacts oversized history.jsonl above 2 MB while preserving the latest entries', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-hist-'));
    tempDirs.push(dataDir);

    const historyFile = path.join(dataDir, 'history.jsonl');
    const pad = 'x'.repeat(2500);
    const lines: string[] = [];
    for (let i = 1; i <= 1100; i += 1) {
      lines.push(
        JSON.stringify({
          id: `tl-${i}`,
          timestamp: new Date().toISOString(),
          type: 'tool.started',
          projectId: 'proj-default',
          agentName: 'Gemini',
          department: 'hq',
          summary: `entry-${i}-${pad}`,
          severity: 'info',
          isDemo: false,
        }),
      );
    }
    fs.writeFileSync(historyFile, `${lines.join('\n')}\n`, 'utf8');
    expect(fs.statSync(historyFile).size).toBeGreaterThan(2 * 1024 * 1024);

    const store = new JsonStore(dataDir);
    store.loadAll(DEFAULT_SETTINGS, DEFAULT_MODEL_ROUTING_POLICY);

    const compactedLines = fs.readFileSync(historyFile, 'utf8').trim().split('\n');
    expect(compactedLines.length).toBe(800);
    expect(JSON.parse(compactedLines[compactedLines.length - 1]).id).toBe('tl-1100');
  });

  it('re-binds the permanent roster employee across multi-turn idle/resume cycles without creating overflow clones', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-rebind-'));
    tempDirs.push(dataDir);

    const store = new JsonStore(dataDir);
    const engine = new StudioEngine({
      store,
      defaultSettings: DEFAULT_SETTINGS,
      defaultRouting: DEFAULT_MODEL_ROUTING_POLICY,
      capabilities: DUMMY_CAPS,
    });

    const convId = 'conv-multiturn-gm';
    engine.applyEvent({
      id: 'ev-start',
      dedupeKey: 'ev-start',
      type: 'session.created',
      timestamp: new Date().toISOString(),
      source: 'transcript',
      isDemo: false,
      conversationId: convId,
      modelRaw: 'gemini-4-neon-high',
      isRunning: true,
    });

    let snap = engine.getSnapshot('live');
    expect(snap.roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBe(convId);

    // Finish turn -> employee unbinds and goes to rest
    engine.syncAgentLiveness(convId, { isRunning: false });
    snap = engine.getSnapshot('live');
    expect(snap.roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBeNull();

    // New user turn arrives -> syncAgentLiveness(true) must re-bind emp-gm immediately
    engine.syncAgentLiveness(convId, { isRunning: true });
    snap = engine.getSnapshot('live');
    expect(snap.roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBe(convId);
    expect(snap.agents.filter((a) => a.isLive && !a.rosterEmployeeId)).toHaveLength(0);

    // Stale sweep unbinds, then follow-up tool.started must re-bind emp-gm too
    engine.sweepStaleAgents(-1);
    snap = engine.getSnapshot('live');
    expect(snap.roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBeNull();

    engine.applyEvent({
      id: 'ev-tool-next',
      dedupeKey: 'ev-tool-next',
      type: 'tool.started',
      timestamp: new Date().toISOString(),
      source: 'hook',
      isDemo: false,
      conversationId: convId,
      toolName: 'edit_file',
      isRunning: true,
    });
    snap = engine.getSnapshot('live');
    expect(snap.roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBe(convId);
    expect(snap.agents.filter((a) => a.isLive && !a.rosterEmployeeId)).toHaveLength(0);
  });

  it('unbinds historical completed transcripts on boot and releases recently completed staff after staleWindowMs', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-hist-complete-'));
    tempDirs.push(dataDir);

    const store = new JsonStore(dataDir);
    const engine = new StudioEngine({
      store,
      defaultSettings: DEFAULT_SETTINGS,
      defaultRouting: DEFAULT_MODEL_ROUTING_POLICY,
      capabilities: DUMMY_CAPS,
    });

    const oldTs = new Date(Date.now() - 120_000).toISOString();
    engine.applyEvent({
      id: 'ev-old-start',
      dedupeKey: 'ev-old-start',
      type: 'session.created',
      timestamp: oldTs,
      source: 'transcript',
      isDemo: false,
      conversationId: 'conv-old',
      isRunning: false,
    });
    engine.applyEvent({
      id: 'ev-old-done',
      dedupeKey: 'ev-old-done',
      type: 'task.completed',
      timestamp: oldTs,
      source: 'transcript',
      isDemo: false,
      conversationId: 'conv-old',
      isRunning: false,
    });
    expect(engine.getSnapshot('live').roster.every((r) => r.boundAgentId === null)).toBe(true);

    const liveId = 'conv-live-done';
    engine.applyEvent({
      id: 'ev-live-start',
      dedupeKey: 'ev-live-start',
      type: 'session.created',
      timestamp: new Date().toISOString(),
      source: 'hook',
      isDemo: false,
      conversationId: liveId,
      isRunning: true,
    });
    engine.applyEvent({
      id: 'ev-live-done',
      dedupeKey: 'ev-live-done',
      type: 'task.completed',
      timestamp: new Date().toISOString(),
      source: 'hook',
      isDemo: false,
      conversationId: liveId,
      isRunning: false,
    });
    // Freshly completed keeps celebratory seat briefly
    expect(engine.getSnapshot('live').roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBe(liveId);
    // Once staleWindowMs elapses, sweep releases the seat back to the lounge
    engine.sweepStaleAgents(-1);
    expect(engine.getSnapshot('live').roster.find((r) => r.id === 'emp-gm')?.boundAgentId).toBeNull();
  });
});
