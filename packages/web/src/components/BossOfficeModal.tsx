import React, { useState } from 'react';
import {
  DEPARTMENTS,
  type DepartmentId,
  type StudioSnapshot,
  type StudioTask,
  type TaskPriority,
} from '@studio/shared';

interface QueueDraft {
  title: string;
  prompt: string;
  priority: TaskPriority;
  assignedDepartment: DepartmentId;
}

interface BossOfficeModalProps {
  snapshot: StudioSnapshot;
  onClose: () => void;
  onCreateTask: (payload: QueueDraft) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onToast: (msg: string) => void;
}

const STATUS_LABELS: Record<StudioTask['status'], string> = {
  queued: '待执行',
  blocked: '等待前置任务',
  running: '运行中',
  awaiting_approval: '等待授权',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

const PRIORITY_LABELS: Record<TaskPriority, string> = { low: '低', normal: '普通', high: '高', urgent: '紧急' };

export const BossOfficeModal: React.FC<BossOfficeModalProps> = ({
  snapshot,
  onClose,
  onCreateTask,
  onDeleteTask,
  onToast,
}) => {
  const [tab, setTab] = useState<'draft' | 'queue' | 'approvals'>('draft');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [department, setDepartment] = useState<DepartmentId>('hq');
  const [busy, setBusy] = useState(false);
  const pendingApprovals = snapshot.approvals.filter((approval) => !approval.resolved);
  const ready = Boolean(title.trim() && prompt.trim());

  const saveDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready || busy || snapshot.isDemo) return;
    setBusy(true);
    try {
      await onCreateTask({ title: title.trim(), prompt: prompt.trim(), priority, assignedDepartment: department });
      setTitle('');
      setPrompt('');
      setTab('queue');
      onToast('任务已加入本地队列');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '任务保存失败');
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async (taskTitle: string, taskPrompt: string) => {
    try {
      await navigator.clipboard.writeText(`# ${taskTitle.trim()}\n\n${taskPrompt.trim()}`);
      onToast('提示词已复制，可粘贴到 Codex');
    } catch {
      onToast('剪贴板不可用，请手动选中并复制提示词');
    }
  };

  const removeTask = async (task: StudioTask) => {
    setBusy(true);
    try {
      await onDeleteTask(task.id);
      onToast('任务已从本地队列移除');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '移除任务失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal-card" onClick={(e) => e.stopPropagation()} aria-label="本地任务">
        <div className="panel-header">
          <h3 className="panel-title">本地任务</h3>
          <button type="button" className="cozy-btn" onClick={onClose}>关闭</button>
        </div>
        <div className="tab-bar">
          <button type="button" className={`cozy-btn ${tab === 'draft' ? 'primary' : ''}`} onClick={() => setTab('draft')}>
            新建任务
          </button>
          <button type="button" className={`cozy-btn ${tab === 'queue' ? 'primary' : ''}`} onClick={() => setTab('queue')}>
            任务队列 ({snapshot.tasks.length})
          </button>
          <button type="button" className={`cozy-btn ${tab === 'approvals' ? 'primary' : ''}`} onClick={() => setTab('approvals')}>
            授权提醒 ({pendingApprovals.length})
          </button>
        </div>

        <div className="panel-body">
          {tab === 'draft' && (
            <form className="cozy-card" onSubmit={saveDraft} style={{ display: 'grid', gap: 12 }}>
              <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 13 }}>
                {snapshot.isDemo ? '演示模式支持试写和复制提示词，保存任务请切回监控模式。' : '在此整理本地任务，复制提示词后到 Codex 会话执行。'}
              </p>
              <label style={{ display: 'grid', gap: 4 }}>
                任务标题
                <input className="cozy-input" required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                目标与验收要求
                <textarea className="cozy-textarea" required rows={7} maxLength={2000} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
              </label>
              <div className="kv-grid">
                <label style={{ display: 'grid', gap: 4 }}>
                  责任部门
                  <select className="cozy-select" value={department} onChange={(event) => setDepartment(event.target.value as DepartmentId)}>
                    {Object.values(DEPARTMENTS).filter((item) => item.isWorkZone).map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  优先级
                  <select className="cozy-select" value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>
                    {Object.entries(PRIORITY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="submit" className="cozy-btn primary" disabled={!ready || busy || snapshot.isDemo}>加入队列</button>
                <button type="button" className="cozy-btn" disabled={!ready} onClick={() => copyPrompt(title, prompt)}>复制提示词</button>
              </div>
            </form>
          )}

          {tab === 'queue' && (
            <div style={{ display: 'grid', gap: 8 }}>
              {snapshot.tasks.length === 0 && <p className="cozy-card">当前项目还没有本地任务。</p>}
              {snapshot.tasks.map((task) => (
                <article key={task.id} className="cozy-card" style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <strong>{task.title}</strong>
                    <span className="status-badge">{STATUS_LABELS[task.status]} · {PRIORITY_LABELS[task.priority]}</span>
                    <span className="status-badge">{DEPARTMENTS[task.assignedDepartment].name}</span>
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text', fontSize: 13 }}>{task.prompt}</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="cozy-btn primary" onClick={() => copyPrompt(task.title, task.prompt)}>复制提示词</button>
                    <button type="button" className="cozy-btn" disabled={busy || snapshot.isDemo} onClick={() => removeTask(task)}>移除</button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {tab === 'approvals' && (
            <div style={{ display: 'grid', gap: 8 }}>
              <p className="cozy-card">{snapshot.capabilities.approvalAction.reason}</p>
              {pendingApprovals.length === 0 && <p className="cozy-card">当前没有待处理的授权提醒。</p>}
              {pendingApprovals.map((approval) => (
                <article key={approval.id} className="cozy-card" style={{ borderColor: '#E9A83B' }}>
                  <h4>{approval.agentName}</h4>
                  <div>{approval.questionSummary}</div>
                  <small>{approval.note}</small>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
