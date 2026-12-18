import { redactText, type ReasoningTier, type StudioEvent, type TokenUsage } from '@studio/shared';

const TOOL_LABELS = new Map<string, string>([
  ['apply_patch', '应用补丁'],
  ['exec', '调用工具'],
  ['wait', '等待工具返回'],
  ['followup_task', '继续子任务'],
  ['list_agents', '查看团队状态'],
  ['interrupt_agent', '中断子任务'],
  ['request_user_input_async', '向用户提问'],
  ['send_message_to_user_async', '向用户更新进展'],
  ['exec_command', '执行命令'],
  ['write_stdin', '继续命令会话'],
  ['spawn_agent', '派发子任务'],
  ['web_search', '搜索网页'],
  ['wait_agent', '等待子代理'],
  ['send_message', '发送消息'],
  ['update_plan', '更新计划'],
  ['request_user_input', '等待用户输入'],
  ['list_mcp_resources', '列出资源'],
  ['list_mcp_resource_templates', '列出资源模板'],
  ['read_mcp_resource', '读取资源'],
]);

const REASONING_TIERS = new Map<unknown, ReasoningTier>([
  ['minimal', 'Low'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'Extra High'],
  ['ultra', 'Ultra'],
]);

const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const MODEL_PATTERN = /^[a-z0-9][a-z0-9._:/-]{0,127}$/i;
const CALL_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const TEST_COMMAND_PATTERN = /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|typecheck)\b|(?:npx|pnpm\s+exec|yarn\s+exec|bunx)(?:\.cmd)?\s+(?:vitest|jest|playwright|mocha|tsc)\b|(?:vitest|jest|pytest|mocha)\b|(?:cargo|go|dotnet|playwright)\s+test\b|python(?:3)?\s+-m\s+(?:unittest|pytest)\b|tsc\s+--noEmit\b)/i;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function hasError(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  const error = asRecord(value);
  return error ? Object.keys(error).length > 0 : Boolean(value);
}

function safeIdentifier(value: unknown, pattern: RegExp): string | undefined {
  if (typeof value === 'string' && pattern.test(value) && redactText(value) === value) return value;
  return undefined;
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function projectTokenUsage(value: unknown): TokenUsage | undefined {
  const usage = asRecord(value);
  if (!usage) return undefined;

  const inputTokens = tokenCount(usage.input_tokens);
  const cacheReadTokens = tokenCount(usage.cached_input_tokens);
  const outputTokens = tokenCount(usage.output_tokens);
  const totalTokens = tokenCount(usage.total_tokens);
  if ([inputTokens, cacheReadTokens, outputTokens, totalTokens].every((count) => count === null)) return undefined;

  return { available: true, inputTokens, cacheReadTokens, outputTokens, totalTokens };
}

function isTestCommand(args: unknown): boolean {
  if (typeof args !== 'string') return false;
  try {
    const command = asRecord(JSON.parse(args))?.cmd;
    return typeof command === 'string' && TEST_COMMAND_PATTERN.test(command.trimStart());
  } catch {
    return false;
  }
}

/** Projects approved rollout fields without returning any message, tool argument, or tool output. */
export function projectCodexRecord(record: unknown): Partial<StudioEvent> | null {
  const envelope = asRecord(record);
  if (!envelope) return null;

  const { timestamp, type } = envelope;
  if (typeof timestamp !== 'string' || !TIMESTAMP_PATTERN.test(timestamp) || !Number.isFinite(Date.parse(timestamp))) {
    return null;
  }

  const payload = asRecord(envelope.payload);
  if (!payload) return null;

  switch (type) {
    case 'event_msg': {
      switch (payload.type) {
        case 'task_started':
        case 'turn_started':
          return { type: 'task.assigned', timestamp };
        case 'task_complete':
        case 'turn_complete':
        case 'turn_completed':
          return { type: hasError(payload.error) ? 'task.failed' : 'task.completed', timestamp };
        case 'turn_aborted':
          return { type: 'agent.cancelled', timestamp };
        case 'token_count': {
          const tokenUsage = projectTokenUsage(asRecord(payload.info)?.total_token_usage);
          return tokenUsage ? { type: 'usage.updated', timestamp, tokenUsage } : null;
        }
        default:
          return null;
      }
    }
    case 'turn_context': {
      const modelRaw = safeIdentifier(payload.model, MODEL_PATTERN);
      const reasoningTier = REASONING_TIERS.get(payload.effort);
      if (!modelRaw && !reasoningTier) return null;
      return {
        type: 'usage.updated', timestamp,
        ...(modelRaw && { modelRaw }),
        ...(reasoningTier && { reasoningTier }),
      };
    }
    case 'token_usage_record': {
      const modelRaw = safeIdentifier(payload.model, MODEL_PATTERN);
      const tokenUsage = projectTokenUsage(payload.thread_token_usage);
      if (!modelRaw && !tokenUsage) return null;
      return {
        type: 'usage.updated', timestamp,
        ...(modelRaw && { modelRaw }),
        ...(tokenUsage && { tokenUsage }),
      };
    }
    case 'response_item': {
      const toolCallId = safeIdentifier(payload.call_id, CALL_ID_PATTERN);
      if (!toolCallId) return null;

      switch (payload.type) {
        case 'function_call':
        case 'custom_tool_call': {
          const name = typeof payload.name === 'string' ? payload.name : '';
          const label = TOOL_LABELS.get(name);
          return {
            type: 'tool.started', timestamp, toolCallId,
            toolName: label ? name : 'tool',
            toolArgsSummary: name === 'exec_command' && isTestCommand(payload.arguments)
              ? '运行测试'
              : label ?? '调用工具',
          };
        }
        case 'function_call_output':
        case 'custom_tool_call_output':
          return { type: 'tool.completed', timestamp, toolCallId };
        default:
          return null;
      }
    }
    default:
      return null;
  }
}
