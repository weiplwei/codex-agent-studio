import { describe, expect, it } from 'vitest';
import { inferDepartmentFromContext, mapToolToWorkState, parseModelInfo } from '@studio/shared';

describe('state-machine & model parser', () => {
  it('maps real Antigravity tools accurately and falls back to processing on unknown tools', () => {
    expect(mapToolToWorkState('read_file')).toBe('reading');
    expect(mapToolToWorkState('edit_file')).toBe('coding');
    expect(mapToolToWorkState('mcp_ink-q--agy-fast_fast_apply_edits')).toBe('coding');
    expect(mapToolToWorkState('search_web')).toBe('researching');
    expect(mapToolToWorkState('webview_browser')).toBe('researching');
    expect(mapToolToWorkState('run_command', 'npm test')).toBe('testing');
    expect(mapToolToWorkState('run_command', 'npx vitest run')).toBe('testing');
    expect(mapToolToWorkState('run_command', 'dir C:\\temp')).toBe('running_command');
    expect(mapToolToWorkState('ask_question')).toBe('awaiting_approval');
    expect(mapToolToWorkState('update_steps')).toBe('planning');
    expect(mapToolToWorkState('completely_unknown_future_tool')).toBe('processing');
  });

  it('parses Antigravity model strings and reasoning tiers cleanly', () => {
    expect(parseModelInfo('gemini-4-neon-high')).toEqual({
      modelDisplay: 'Gemini 4 Neon',
      reasoningTier: 'High',
    });
    expect(parseModelInfo('gemini-4-hydrogen-tiered-xhigh')).toEqual({
      modelDisplay: 'Gemini 4 Hydrogen',
      reasoningTier: 'Extra High',
    });
    expect(parseModelInfo(null)).toEqual({
      modelDisplay: '未知模型',
      reasoningTier: '未知',
    });
  });

  it('infers department from subagent Role/TypeName hints', () => {
    expect(inferDepartmentFromContext({ roleHint: 'Security Reviewer', typeNameHint: 'research' }).department).toBe('security_review');
    expect(inferDepartmentFromContext({ roleHint: 'ChatGPT Share Reader', typeNameHint: 'browser' }).department).toBe('research');
    expect(inferDepartmentFromContext({ isRoot: true }).department).toBe('hq');
  });

  it('maps Codex tools and preserves explicit roles ahead of specialties', () => {
    expect(mapToolToWorkState('exec_command', '运行测试')).toBe('testing');
    expect(mapToolToWorkState('exec_command', '执行命令')).toBe('running_command');
    expect(mapToolToWorkState('apply_patch')).toBe('coding');
    expect(mapToolToWorkState('web_search')).toBe('researching');
    expect(mapToolToWorkState('spawn_agent')).toBe('planning');
    expect(mapToolToWorkState('update_plan')).toBe('planning');
    expect(mapToolToWorkState('wait_agent')).toBe('waiting');
    expect(mapToolToWorkState('request_user_input')).toBe('waiting');

    const infer = (roleHint: string, typeNameHint?: string, isRoot = false) =>
      inferDepartmentFromContext({ roleHint, typeNameHint, isRoot, isCodex: true }).department;
    expect(infer('architect', 'design', true)).toBe('hq');
    expect(infer('architect', 'design')).toBe('architecture');
    expect(infer('explorer', 'docs')).toBe('research');
    expect(infer('reviewer', 'test')).toBe('security_review');
    expect(infer('tester')).toBe('qa');
    expect(infer('developer', 'design')).toBe('design');
    expect(infer('quick-worker', 'docs')).toBe('docs');
    expect(infer('default', 'devops')).toBe('devops');
    expect(infer('worker')).toBe('engineering');
  });
});
