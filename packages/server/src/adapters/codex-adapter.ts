import fs from 'node:fs';
import { open, readdir, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { redactText, type CapabilityStatus, type StudioEvent } from '@studio/shared';
import type { StudioEventBus } from '../core/event-bus.js';
import { projectCodexRecord } from './codex-record.js';

interface Options {
  sessionsDir: string;
  bus: StudioEventBus;
  recentLimit: number;
  pollIntervalMs: number;
  onStatus?: (status: CapabilityStatus) => void;
}
interface Thread {
  conversationId: string;
  parentConversationId: string | null;
  workspacePath: string | null;
  roleHint: string;
  typeNameHint?: string;
}
interface Cursor {
  offset: number;
  birth: number;
  modified: number;
  thread?: Thread;
  skipping?: boolean;
}

const HEAD = 256 * 1024;
const CHUNK = 1024 * 1024;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const knownRole = /^(?:architect|developer|worker|explorer|tester|reviewer|quick-worker|default|researcher|designer|writer|devops|qa|security|backend|frontend)$/;
const specializations = /(?:^|[-_/])(design|ui|docs|writer|devops|deploy|backend|research|test|qa|review|architect)(?:$|[-_/])/i;

// Only these fields leave session_meta. Account, instructions, arbitrary nicknames
// and the task label in agent_path never enter the studio's state or history.
function threadFrom(raw: unknown): Thread | undefined {
  if (!raw || typeof raw !== 'object') return;
  const meta = raw as Record<string, unknown>;
  const id = meta.id ?? meta.thread_id ?? meta.session_id;
  if (typeof id !== 'string' || !idPattern.test(id) || redactText(id) !== id) return;
  const source = meta.source as { subagent?: { thread_spawn?: Record<string, unknown> }; internal?: unknown };
  if (source?.internal) return;
  const spawn = source?.subagent?.thread_spawn;
  const parent = meta.parent_thread_id ?? spawn?.parent_thread_id;
  const parentId = typeof parent === 'string' && parent !== id && idPattern.test(parent) && redactText(parent) === parent ? parent : null;
  const role = meta.agent_role ?? spawn?.agent_role;
  const label = meta.agent_path ?? spawn?.agent_path;
  const workspace = typeof meta.cwd === 'string' && path.isAbsolute(meta.cwd) ? meta.cwd : null;
  return {
    conversationId: id,
    parentConversationId: parentId,
    workspacePath: workspace ? redactText(workspace, 512) : null,
    roleHint: !parentId ? 'main' : typeof role === 'string' && knownRole.test(role) ? role : 'default',
    typeNameHint: parentId && typeof label === 'string' ? label.match(specializations)?.[1].toLowerCase() : undefined,
  };
}

async function readBytes(file: FileHandle, offset: number, size: number): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(size);
  const { bytesRead } = await file.read(buf, 0, size, offset);
  return buf.subarray(0, bytesRead);
}

function parseLine(line: Buffer) {
  try { return JSON.parse(line.toString('utf8')) as { type?: string; payload?: unknown } | null; }
  catch { return null; }
}

// A single attachment may be larger than the entire startup tail. Scan
// backwards in fixed-size blocks for the most recent turn boundary. Read
// only complete, small lifecycle rows, even when a row straddles a block.
async function latestTurnStart(file: FileHandle, first: number, size: number, cutoff: number) {
  let end = size;
  let right = Buffer.alloc(0);
  let candidate = first;
  while (end > first) {
    const start = Math.max(first, end - CHUNK);
    const block = await readBytes(file, start, end - start);
    const bytes = right.length ? Buffer.concat([block, right]) : block;
    let eol = bytes.lastIndexOf(10);
    while (eol > 0) {
      const prev = bytes.lastIndexOf(10, eol - 1);
      if (prev < 0 && start !== first) break;
      const offset = prev + 1;
      const line = bytes.subarray(offset, eol);
      if (line.length < 16384 && (line.includes('task_started') || line.includes('turn_started'))) {
        const event = projectCodexRecord(parseLine(line));
        if (event?.type === 'task.assigned' && event.timestamp) {
          candidate = start + offset;
          if (Date.parse(event.timestamp) < cutoff) return candidate;
        }
      }
      eol = prev;
    }
    const firstBreak = bytes.indexOf(10);
    right = firstBreak >= 0 && firstBreak < 16384 ? Buffer.from(bytes.subarray(0, firstBreak + 1)) : Buffer.alloc(0);
    end = start;
  }
  return candidate;
}

export class CodexAdapter {
  private readonly cursors = new Map<string, Cursor>();
  private timer?: NodeJS.Timeout;
  private inFlight?: Promise<void>;
  private startedAt = 0;
  private previousStatus = '';
  private files: string[] = [];
  private lastScan = 0;

  constructor(private readonly options: Options) {}

  isAvailable(): CapabilityStatus {
    const available = fs.statSync(this.options.sessionsDir, { throwIfNoEntry: false })?.isDirectory() === true;
    return { available, reason: available ? '只读监听本机 Codex 会话' : '尚未找到 Codex 会话目录，正在等待' };
  }

  async start() {
    this.startedAt = Date.now();
    await this.scan(true);
    this.timer = setInterval(() => void this.scan(), Math.max(250, this.options.pollIntervalMs));
  }

  async stop() {
    clearInterval(this.timer);
    await this.inFlight;
  }

  // Refresh the full date tree less frequently. A resumed old thread can
  // legitimately have today's mtime while its file remains in an old folder.
  private async discover(dir: string, depth = 0): Promise<string[]> {
    const files: string[] = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const filename = path.join(dir, entry.name);
      if (entry.isFile() && /^rollout-[^/\\]+\.jsonl$/i.test(entry.name)) files.push(filename);
      if (depth < 3 && entry.isDirectory() && /^\d{2,4}$/.test(entry.name)) {
        files.push(...await this.discover(filename, depth + 1).catch(() => []));
      }
    }
    return files;
  }

  scan(force = false): Promise<void> {
    if (!this.inFlight) {
      this.inFlight = this.poll(force).catch(() => {
        this.report({ available: false, reason: 'Codex 会话目录暂不可读，正在重试' });
      }).finally(() => { this.inFlight = undefined; });
    }
    return this.inFlight;
  }

  private report(status: CapabilityStatus) {
    if (this.previousStatus === status.reason) return;
    this.previousStatus = status.reason;
    this.options.onStatus?.(status);
  }

  private async poll(force: boolean) {
    const status = this.isAvailable();
    this.report(status);
    if (!status.available) { this.lastScan = 0; return; }

    const refresh = force || Date.now() - this.lastScan > 15_000;
    const paths = refresh ? await this.discover(this.options.sessionsDir) : [...this.files];
    if (!refresh) {
      const today = new Date().toISOString().substring(0, 10).split('-');
      const dir = path.join(this.options.sessionsDir, ...today);
      paths.push(...await this.discover(dir, 3).catch(() => []));
    }
    const candidates = [];
    for (const filename of new Set(paths)) {
      const info = await stat(filename).catch(() => null);
      if (info?.isFile()) candidates.push({ filename, info });
    }
    const latest = candidates.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs)
      .slice(0, Math.max(1, this.options.recentLimit));
    this.files = latest.map(item => item.filename);
    if (refresh) this.lastScan = Date.now();
    const keep = new Set(this.files);
    for (const key of this.cursors.keys()) if (!keep.has(key)) this.cursors.delete(key);

    for (const { filename, info } of latest) {
      const old = this.cursors.get(filename);
      const reset = !old || info.size < old.offset || old.birth !== info.birthtimeMs ||
        (info.size === old.offset && old.modified !== info.mtimeMs);
      const cursor = reset ? { offset: 0, modified: 0, birth: info.birthtimeMs } : old;
      if (!info.size || info.size === cursor.offset) continue;
      const handle = await open(filename, 'r').catch(() => null);
      if (!handle) continue;
      try {
        await this.consume(handle, cursor, info.size, reset && !!old);
        cursor.modified = info.mtimeMs;
        this.cursors.set(filename, cursor);
      } catch (err) {
        // Concurrent rotation or a Windows sharing violation is retried on the next poll.
        if (!(err as NodeJS.ErrnoException).code) throw err;
      } finally { await handle.close(); }
    }
  }

  private async consume(file: FileHandle, cursor: Cursor, size: number, replay: boolean) {
    if (!cursor.thread) {
      const head = await readBytes(file, 0, Math.min(HEAD, size));
      const end = head.indexOf(10);
      if (end < 0) return; // Metadata may still be in flight.
      const meta = parseLine(head.subarray(0, end));
      if (meta?.type !== 'session_meta' || !(cursor.thread = threadFrom(meta.payload))) return;
      cursor.offset = end + 1;
      if (size - cursor.offset > CHUNK) {
        cursor.offset = await latestTurnStart(file, cursor.offset, size, this.startedAt);
      }
    }
    const thread = cursor.thread;
    const events: StudioEvent[] = [];
    while (cursor.offset < size) {
      const start = cursor.offset;
      const bytes = await readBytes(file, start, Math.min(CHUNK, size - start));
      let from = 0;
      let end: number;
      while ((end = bytes.indexOf(10, from)) >= 0) {
        const offset = start + from;
        const line = bytes.subarray(from, end);
        from = end + 1;
        if (cursor.skipping) { cursor.skipping = false; continue; }
        // Role, tool and lifecycle headers are small. Do not parse large embedded
        // media, reasoning items or tool output bodies just to discard them.
        if (line.length > 256 * 1024) continue;
        const row = parseLine(line);
        const patch = row && projectCodexRecord(row);
        if (!patch?.type || !patch.timestamp) continue;
        const key = `codex:${thread.conversationId}:${offset}:${patch.timestamp}:${patch.type}`;
        const isReplay = replay || Date.parse(patch.timestamp) < this.startedAt;
        if (isReplay && patch.type === 'task.assigned') events.length = 0;
        if (isReplay && events.length > 80) {
          // Keep the beginning of the turn (start and model), plus recent activity.
          events.splice(4, 40);
        }
        events.push({
          ...patch, ...thread, id: key, dedupeKey: key, type: patch.type, timestamp: patch.timestamp,
          isDemo: false, source: 'codex', replay: isReplay,
        });
      }
      cursor.offset = start + from;
      if (!from && bytes.length === CHUNK) {
        // Skip huge attachments without retaining their data or splitting a UTF-8 character.
        cursor.skipping = true;
        cursor.offset += bytes.length;
      } else if (!from || start + bytes.length === size) break;
    }
    for (const event of events) this.options.bus.publish(event);
  }
}
