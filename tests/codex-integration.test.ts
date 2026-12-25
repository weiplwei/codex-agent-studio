import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { StudioSnapshot } from '@studio/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bootStudioServer } from '../packages/server/src/index.js';

let fixtureRoot: string;
let studio: Awaited<ReturnType<typeof bootStudioServer>> | undefined;

beforeEach(async () => {
  fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-codex-'));
});

afterEach(async () => {
  try {
    await studio?.shutdown();
  } finally {
    studio = undefined;
    await fs.rm(fixtureRoot, { recursive: true, force: true });
  }
});

async function startStudio() {
  const booted = await bootStudioServer({
    codexSessionsDir: path.join(fixtureRoot, 'sessions'),
    dataDir: path.join(fixtureRoot, 'data'),
    webDistDir: path.join(fixtureRoot, 'web'),
    port: 0,
    pollIntervalMs: 60_000,
    processEnv: {},
  });
  studio = booted;
  const baseUrl = `http://127.0.0.1:${booted.serverHandle.port}`;
  const request = (route: string, options?: RequestInit) => fetch(`${baseUrl}${route}`, options);
  const snapshot = async (query = ''): Promise<StudioSnapshot> => {
    const response = await request(`/api/state${query}`);
    expect(response.status).toBe(200);
    return response.json();
  };
  return { baseUrl, request, snapshot, scan: () => booted.transcriptAdapter.scan(), shutdown: booted.shutdown };
}

function record(timestamp: string, type: string, payload: Record<string, unknown>) {
  return JSON.stringify({ timestamp, type, payload }) + '\n';
}

async function writeRollout(name: string, contents: string, modified: Date) {
  const dateParts = new Date().toISOString().slice(0, 10).split('-');
  const dir = path.join(fixtureRoot, 'sessions', ...dateParts);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `rollout-${name}.jsonl`);
  await fs.writeFile(file, contents);
  await fs.utimes(file, modified, modified);
  return file;
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

describe('Codex Studio integration', () => {
  it('labels demo token counts separately from live accounting', async () => {
    const app = await startStudio();
    await app.request('/api/mode', postJson({ mode: 'demo' }));
    const demo = await app.snapshot();
    expect(demo.metrics.totalInputTokens).toBeGreaterThan(0);
    expect(demo.metrics.tokenAccountingNote).toContain('演示');
    expect(demo.metrics.tokenAccountingNote).not.toContain('真实会话日志');

    await app.request('/api/mode', postJson({ mode: 'live' }));
    const live = await app.snapshot();
    expect(live.metrics.totalInputTokens).toBeNull();
    expect(live.metrics.tokenAccountingNote).not.toContain('演示');
  });

  it('retains clothing on the right employee after switching modes and restarting', async () => {
    const live = await startStudio();
    const change = await live.request('/api/roster/emp-gm', postJson({ appearance: { crosspetId: 'gpt-astra' } }));
    expect(change.status).toBe(200);
    const demo = await live.request('/api/mode', postJson({ mode: 'demo' }));
    expect(demo.status).toBe(200);
    expect((await live.snapshot()).roster[0].appearance.crosspetId).toBe('gpt-astra');
    await live.shutdown();
    studio = undefined;
    const afterRestart = await startStudio();
    const snapshot = await afterRestart.snapshot();
    expect(snapshot.isDemo).toBe(false);
    expect(snapshot.roster[0]).toMatchObject({ name: 'GPT', appearance: { crosspetId: 'gpt-astra' }, boundAgentId: null });
    expect(snapshot.roster[1]).toMatchObject({ name: 'Gemini', appearance: { crosspetId: 'gemini' } });
  });

  it('finds the active turn behind a large attachment and reads later records once', async () => {
    const past = new Date(Date.now() - 20_000).toISOString();
    const file = await writeRollout('large',
      record(past, 'session_meta', { id: 'long-thread', cwd: fixtureRoot }) +
      record(past, 'event_msg', { type: 'task_started' }) +
      record(past, 'turn_context', { model: 'gpt-test', effort: 'high' }) +
      record(past, 'response_item', { type: 'message', content: 'attachment'.repeat(255_000) }),
      new Date(),
    );
    const live = await startStudio();
    const opened = await live.snapshot();
    expect(opened.agents[0]).toMatchObject({
      modelRaw: 'gpt-test', reasoningTier: 'High', isLive: true, rosterEmployeeId: 'emp-gm',
    });
    expect(opened.timeline).toHaveLength(0);
    await fs.appendFile(file, record(new Date().toISOString(), 'event_msg', { type: 'task_complete' }));
    await live.scan();
    await live.scan();
    const finished = await live.snapshot();
    expect(finished.agents[0]).toMatchObject({ isLive: false, workState: 'completed' });
    expect(finished.roster.find(p => p.id === 'emp-gm')?.boundAgentId).toBeNull();
    expect(finished.timeline.map(entry => entry.type)).toEqual(['task.completed']);
  });

  it('projects a child-first rollout, ingests complete lines once, and restores history after restart', async () => {
    const beforeBoot = new Date(Date.now() - 60_000).toISOString();
    const privateText = ['fixture-instructions', 'fixture-prompt', 'fixture-reasoning',
      'fixture-arguments', 'fixture-output', 'fixture-deliverable', 'fixture-agent-nickname'];
    const parent = await writeRollout('parent',
      record(beforeBoot, 'session_meta', {
        id: 'main-thread', session_id: 'irrelevant-session', cwd: fixtureRoot,
        instructions: privateText[0],
      }) + record(beforeBoot, 'event_msg', { type: 'task_started' }) +
      record(beforeBoot, 'turn_context', { model: 'gpt-6.2-sol', effort: 'high' }) +
      record(beforeBoot, 'event_msg', { type: 'user_message', message: privateText[1] }) +
      record(beforeBoot, 'response_item', { type: 'reasoning', summary: [privateText[2]] }),
      new Date(Date.now() - 2_000),
    );
    await writeRollout('child',
      record(beforeBoot, 'session_meta', {
        id: 'tester-thread', cwd: fixtureRoot,
        source: { subagent: { thread_spawn: {
          parent_thread_id: 'main-thread', agent_role: 'tester', agent_nickname: privateText[6],
        } } },
      }) + record(beforeBoot, 'event_msg', { type: 'task_started' }),
      new Date(),
    );

    const live = await startStudio();
    const afterBoot = new Date().toISOString();
    const initial = await live.snapshot();
    expect(initial.agents).toHaveLength(2);
    expect(initial.agents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        conversationId: 'main-thread', parentId: null, childIds: ['tester-thread'],
        department: 'hq', rosterEmployeeId: 'emp-gm', modelRaw: 'gpt-6.2-sol', reasoningTier: 'High',
        tokenUsage: expect.objectContaining({ available: false }),
      }),
      expect.objectContaining({
        conversationId: 'tester-thread', parentId: 'main-thread', rootConversationId: 'main-thread',
        department: 'qa', roleTitle: 'tester',
      }),
    ]));
    expect(initial.timeline).toEqual([]);

    const toolCall = record(afterBoot, 'response_item', {
      type: 'function_call', name: 'exec_command', call_id: 'call_test',
      arguments: JSON.stringify({ cmd: `npm test -- ${privateText[3]}` }),
    });
    const split = Math.floor(toolCall.length / 2);
    await fs.appendFile(parent, toolCall.slice(0, split));
    await live.scan();
    expect((await live.snapshot()).timeline).toEqual([]);

    const demoResponse = await live.request('/api/mode', postJson({ mode: 'demo' }));
    expect(demoResponse.status).toBe(200);
    await demoResponse.json();
    await fs.appendFile(parent, toolCall.slice(split) +
      record(afterBoot, 'response_item', {
        type: 'function_call_output', call_id: 'call_test', output: privateText[4],
      }) + record(afterBoot, 'event_msg', {
        type: 'token_count', info: {
          total_token_usage: { input_tokens: 15, cached_input_tokens: 0, output_tokens: 5, total_tokens: 20 },
          last_token_usage: { input_tokens: 2, output_tokens: 1 },
        },
      }) + record(afterBoot, 'event_msg', { type: 'task_complete', last_agent_message: privateText[5] }));
    await live.scan();
    await live.scan();

    const demo = await live.snapshot();
    expect(demo.isDemo).toBe(true);
    expect(demo.agents.some(agent => agent.conversationId === 'main-thread')).toBe(false);
    expect(demo.timeline.some(entry => !entry.isDemo)).toBe(false);

    const switchResponse = await live.request('/api/mode', postJson({ mode: 'live' }));
    expect(switchResponse.status).toBe(200);
    await switchResponse.json();
    const completed = await live.snapshot();
    expect(completed.isDemo).toBe(false);
    expect(completed.agents.find(agent => agent.conversationId === 'main-thread')).toMatchObject({
      workState: 'completed', isLive: false,
      tokenUsage: { available: true, inputTokens: 15, cacheReadTokens: 0, outputTokens: 5, totalTokens: 20 },
    });
    expect(completed.timeline.map(entry => entry.type)).toEqual(['task.completed', 'tool.started']);
    expect(completed.timeline.every(entry => !entry.isDemo)).toBe(true);
    expect(completed.celebrationTrigger).toBe(1);

    const exported = await live.request('/api/export');
    expect(exported.status).toBe(200);
    const exportText = await exported.text();
    const historyFile = path.join(fixtureRoot, 'data', 'history.jsonl');
    const history = await fs.readFile(historyFile, 'utf8');
    for (const text of privateText) {
      expect(JSON.stringify(completed)).not.toContain(text);
      expect(exportText).not.toContain(text);
      expect(history).not.toContain(text);
    }

    await live.shutdown();
    studio = undefined;
    const restarted = await startStudio();
    const restored = await restarted.snapshot();
    expect(restored.timeline).toEqual(completed.timeline);
    expect(restored.celebrationTrigger).toBe(0);
    expect(restored.agents.find(agent => agent.conversationId === 'main-thread')).toMatchObject({
      workState: 'completed', tokenUsage: { available: true, totalTokens: 20 },
    });
    expect(await fs.readFile(historyFile, 'utf8')).toEqual(history);
  });

  it('recovers when the sessions directory appears and rejects cross-origin and legacy hook requests', async () => {
    const { baseUrl, request, snapshot, scan } = await startStudio();
    expect((await snapshot()).capabilities).toMatchObject({
      transcriptWatcher: { available: false }, hookIngest: { available: false },
      taskDispatch: { available: false }, conversationApi: { available: false },
    });
    const timestamp = new Date().toISOString();
    await writeRollout('appeared',
      record(timestamp, 'session_meta', { id: 'found-thread' }) +
      record(timestamp, 'event_msg', { type: 'task_started' }), new Date());
    await scan();
    const recovered = await snapshot();
    expect(recovered.capabilities.transcriptWatcher.available).toBe(true);
    expect(recovered.agents.map(agent => agent.conversationId)).toEqual(['found-thread']);

    const preflight = await request('/api/mode', {
      method: 'OPTIONS',
      headers: { Origin: 'https://other.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers.has('access-control-allow-origin')).toBe(false);
    await preflight.json();
    const mutation = postJson({ mode: 'demo' });
    const crossOrigin = await request('/api/mode', {
      ...mutation, headers: { ...mutation.headers, Origin: 'https://other.example' },
    });
    expect(crossOrigin.status).toBe(403);
    await crossOrigin.json();
    const sameOrigin = await request('/api/state', { headers: { Origin: baseUrl } });
    expect(sameOrigin.status).toBe(200);
    expect(await sameOrigin.json()).toMatchObject({ mode: 'live' });

    const rejectedHook = await request('/api/hooks/event', postJson({
      conversationId: 'injected-thread', hookEventName: 'PreToolUse', stepIdx: 1,
      toolCall: { id: 'tc-injected', name: 'edit_file', args: { Path: 'fake.ts' } },
    }));
    expect(rejectedHook.status).toBe(404);
    await rejectedHook.json();
    const afterRejection = await snapshot();
    expect(afterRejection.agents).toEqual(recovered.agents);
    expect(afterRejection.timeline).toEqual(recovered.timeline);
  });
});
