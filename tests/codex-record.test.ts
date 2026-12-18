import { describe, expect, it } from 'vitest';
import { projectCodexRecord } from '../packages/server/src/adapters/codex-record.js';

const timestamp = '2026-12-17T08:15:43.123456Z';

function rollout(type: string, payload: unknown) {
  return { timestamp, type, payload };
}

describe('projectCodexRecord', () => {
  it.each([
    ['task_started', 'task.assigned'],
    ['turn_started', 'task.assigned'],
    ['task_complete', 'task.completed'],
    ['turn_complete', 'task.completed'],
    ['turn_completed', 'task.completed'],
    ['turn_aborted', 'agent.cancelled'],
  ])('projects %s without its private content', (type, eventType) => {
    expect(projectCodexRecord(rollout('event_msg', { type, last_agent_message: 'private' })))
      .toEqual({ timestamp, type: eventType });
  });

  it.each([
    ['task_complete', 'private error detail'],
    ['turn_complete', { message: 'private error detail', token: 'private' }],
    ['turn_completed', ['private error detail']],
  ])('projects a failed %s without disclosing the error', (type, error) => {
    expect(projectCodexRecord(rollout('event_msg', { type, error }))).toEqual({
      timestamp, type: 'task.failed',
    });
  });

  it.each([null, '', ' ', {}, []].map((error) => [error]))('accepts a completion with an empty error (%j)', (error) => {
    expect(projectCodexRecord(rollout('event_msg', { type: 'task_complete', error }))).toEqual({
      timestamp, type: 'task.completed',
    });
  });

  it('takes cumulative token counts and preserves recorded zero', () => {
    expect(projectCodexRecord(rollout('event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 6, total_tokens: 16 },
        last_token_usage: { input_tokens: 2, output_tokens: 1 },
      },
    }))).toEqual({
      timestamp,
      type: 'usage.updated',
      tokenUsage: { available: true, inputTokens: 10, cacheReadTokens: 0, outputTokens: 6, totalTokens: 16 },
    });

    expect(projectCodexRecord(rollout('token_usage_record', {
      model: 'gpt-6.2-sol',
      thread_token_usage: { input_tokens: 12, cached_input_tokens: -1, output_tokens: '4', total_tokens: 16 },
    }))).toEqual({
      timestamp,
      type: 'usage.updated',
      modelRaw: 'gpt-6.2-sol',
      tokenUsage: { available: true, inputTokens: 12, cacheReadTokens: null, outputTokens: null, totalTokens: 16 },
    });

    expect(projectCodexRecord(rollout('event_msg', { type: 'token_count', info: null }))).toBeNull();
  });

  it('projects the Codex model and explicit reasoning effort', () => {
    expect(projectCodexRecord(rollout('turn_context', { effort: 'ultra' })))
      .toEqual({ timestamp, type: 'usage.updated', reasoningTier: 'Ultra' });
    expect(projectCodexRecord(rollout('turn_context', {
      model: 'gpt-6.2-sol', effort: 'xhigh', instructions: 'private', reasoning: 'private',
    }))).toEqual({ timestamp, type: 'usage.updated', modelRaw: 'gpt-6.2-sol', reasoningTier: 'Extra High' });

    expect(projectCodexRecord(rollout('turn_context', {
      model: 'sk-012345678901234567890', effort: 'unrecognized',
    }))).toBeNull();
  });

  it('labels exec_command test invocations without keeping arguments', () => {
    expect(projectCodexRecord(rollout('response_item', {
      type: 'function_call', name: 'exec_command', call_id: 'call_one',
      arguments: JSON.stringify({ cmd: 'npm test -- private-path', secret: 'private' }),
    }))).toEqual({
      timestamp, type: 'tool.started', toolName: 'exec_command', toolCallId: 'call_one', toolArgsSummary: '运行测试',
    });

    expect(projectCodexRecord(rollout('response_item', {
      type: 'function_call', name: 'exec_command', call_id: 'call_two',
      arguments: JSON.stringify({ cmd: 'echo npm test' }),
    }))?.toolArgsSummary).toBe('执行命令');
  });

  it('uses neutral labels for wrappers and unrecognized function names', () => {
    expect(projectCodexRecord(rollout('response_item', {
      type: 'custom_tool_call', name: 'exec', call_id: 'call_one', input: 'await tools.private("npm test")',
    }))).toEqual({
      timestamp, type: 'tool.started', toolName: 'exec', toolCallId: 'call_one', toolArgsSummary: '调用工具',
    });

    expect(projectCodexRecord(rollout('response_item', {
      type: 'function_call', name: 'private_tool', call_id: 'call_two', arguments: 'private',
    }))).toEqual({
      timestamp, type: 'tool.started', toolName: 'tool', toolCallId: 'call_two', toolArgsSummary: '调用工具',
    });
  });

  it.each(['function_call_output', 'custom_tool_call_output'])('keeps only the call ID for %s', (type) => {
    expect(projectCodexRecord(rollout('response_item', {
      type, call_id: 'call_one', output: 'Authorization: Bearer private',
    }))).toEqual({ timestamp, type: 'tool.completed', toolCallId: 'call_one' });
  });

  it('drops unsupported records, invalid envelopes, and tool records without a valid call ID', () => {
    expect(projectCodexRecord(null)).toBeNull();
    expect(projectCodexRecord({ ...rollout('event_msg', { type: 'task_started' }), timestamp: 'private' })).toBeNull();
    expect(projectCodexRecord(rollout('event_msg', { type: 'user_message', message: 'private' }))).toBeNull();
    expect(projectCodexRecord(rollout('response_item', { type: 'message', content: 'private' }))).toBeNull();
    expect(projectCodexRecord(rollout('response_item', { type: 'reasoning', summary: ['private'] }))).toBeNull();
    expect(projectCodexRecord(rollout('response_item', { type: 'custom_tool_call_output', call_id: 'private value' })))
      .toBeNull();
  });
});
