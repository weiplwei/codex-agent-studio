import React, { useEffect, useState } from 'react';
import type { StudioSnapshot } from '@studio/shared';
import { studioUrl } from '../studio/studio-url.js';
import { groupSessions, sessionTimeline } from './monitor-sessions.js';
import { SessionList } from './SessionList.js';
import '../styles/monitor.css';

interface GitInspectResponse {
  available: boolean;
  reason?: string;
  branch?: string;
  statusLines: string[];
  diffStat: string;
  diffPreview: string;
  recentCommits: string[];
}

interface ProjectMonitorDrawerProps {
  snapshot: StudioSnapshot;
  connection: 'live' | 'polling' | 'offline';
  initialLiveOnly?: boolean;
  onSelectAgent: (agentId: string) => void;
  onClose: () => void;
  onCreateProject: (payload: { name: string; workspacePath: string; description: string }) => Promise<void>;
  onSwitchProject: (id: string | null) => Promise<void>;
  onArchiveProject: (id: string, archived: boolean) => Promise<void>;
  onToast: (msg: string) => void;
}

export const ProjectMonitorDrawer: React.FC<ProjectMonitorDrawerProps> = ({
  snapshot,
  connection,
  initialLiveOnly = false,
  onSelectAgent,
  onClose,
  onCreateProject,
  onSwitchProject,
  onArchiveProject,
  onToast,
}) => {
  const [tab, setTab] = useState<'overview' | 'timeline' | 'git' | 'projects'>('overview');
  const [query, setQuery] = useState('');
  const [liveOnly, setLiveOnly] = useState(initialLiveOnly);
  const [timelineGroupId, setTimelineGroupId] = useState<string | null>(null);
  const [gitInfo, setGitInfo] = useState<GitInspectResponse | null>(null);
  const [newName, setNewName] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [savingProject, setSavingProject] = useState(false);

  const activeProj = snapshot.projects.find((p) => p.id === snapshot.activeProjectId);

  useEffect(() => {
    setTimelineGroupId(null);
    setQuery('');
  }, [snapshot.activeProjectId, snapshot.isDemo]);

  useEffect(() => {
    setGitInfo(null);
    if (tab !== 'git' || !snapshot.activeProjectId || snapshot.isDemo) return;
    const controller = new AbortController();
    fetch(studioUrl(`/api/git/${encodeURIComponent(snapshot.activeProjectId)}`), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<GitInspectResponse>;
      })
      .then((result) => {
        if (!controller.signal.aborted) setGitInfo(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setGitInfo({ available: false, reason: 'Git 检查请求失败', statusLines: [], diffStat: '', diffPreview: '', recentCommits: [] });
        }
      });
    return () => controller.abort();
  }, [tab, snapshot.activeProjectId, snapshot.isDemo]);

  const { metrics } = snapshot;
  const queuedTasks = snapshot.tasks.filter((task) => task.status === 'queued' || task.status === 'blocked').length;
  const groups = groupSessions(snapshot);
  const timeline = sessionTimeline(snapshot.timeline, groups, timelineGroupId);
  const capabilities = [
    ['Codex 本地会话读取', snapshot.capabilities.transcriptWatcher],
    ['授权提醒', snapshot.capabilities.approvalAction],
    ['Git 工作区检查', snapshot.capabilities.gitInspection],
  ] as const;
  const connectionLabel = connection === 'live' ? '实时连接' : connection === 'polling' ? '轮询同步' : '连接中断 · 显示上次同步数据';

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel project-monitor" onClick={(e) => e.stopPropagation()} aria-label="项目监控面板">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">项目监控</h3>
            <div className="monitor-caption">
              {activeProj ? activeProj.name : '全部项目'} · {snapshot.isDemo ? '演示数据' : 'Codex 本地会话'}
            </div>
          </div>
          <button type="button" className="cozy-btn" onClick={onClose}>
            ✕ 关闭
          </button>
        </div>

        <div className="tab-bar">
          <button type="button" className={`cozy-btn ${tab === 'overview' ? 'primary' : ''}`} onClick={() => setTab('overview')}>
            运行概览
          </button>
          <button type="button" className={`cozy-btn ${tab === 'timeline' ? 'primary' : ''}`} onClick={() => { setTimelineGroupId(null); setTab('timeline'); }}>
            活动时间线
          </button>
          <button type="button" className={`cozy-btn ${tab === 'git' ? 'primary' : ''}`} onClick={() => setTab('git')}>
            Git 变更
          </button>
          <button type="button" className={`cozy-btn ${tab === 'projects' ? 'primary' : ''}`} onClick={() => setTab('projects')}>
            项目管理
          </button>
        </div>

        <div className="panel-body" key={tab}>
          {tab === 'overview' && (
            <>
              <section className="cozy-card monitor-summary">
                <div className="monitor-sync" data-transport={connection} role="status">
                  {connectionLabel}
                  <time dateTime={snapshot.generatedAt}>上次同步 {new Date(snapshot.generatedAt).toLocaleTimeString()}</time>
                </div>
                <dl>
                  <div><dt>工作中</dt><dd>{metrics.activeAgentsCount}</dd></div>
                  <div><dt>待执行</dt><dd>{queuedTasks}</dd></div>
                  <div><dt>已完成</dt><dd>{metrics.completedTasksCount}</dd></div>
                  <div><dt>失败</dt><dd className={metrics.failedTasksCount ? 'alert' : ''}>{metrics.failedTasksCount}</dd></div>
                  <div><dt>需介入</dt><dd className={metrics.attentionRequiredCount ? 'alert' : ''}>{metrics.attentionRequiredCount}</dd></div>
                </dl>
              </section>
              <SessionList snapshot={snapshot} groups={groups} query={query} liveOnly={liveOnly}
                onQuery={setQuery} onLiveOnly={setLiveOnly} onSelectAgent={onSelectAgent}
                onTimeline={id => { setTimelineGroupId(id); setTab('timeline'); }} />

              <div className="cozy-card">
                <h4>{snapshot.isDemo ? '演示模型分布' : '已记录的模型分布'}</h4>
                {Object.keys(metrics.modelUsageCounts).length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>暂无已记录的模型调用</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {Object.entries(metrics.modelUsageCounts).map(([model, count]) => (
                      <div key={model} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                        <span>{model}</span>
                        <strong>{count} 个实例</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="cozy-card">
                <h4>{snapshot.isDemo ? '演示 Token 用量' : '已记录的 Token 用量'}</h4>
                <div className="kv-grid">
                  <div>
                    <div className="kv-label">Input Tokens</div>
                    <div className="kv-value">{metrics.totalInputTokens?.toLocaleString() ?? '未知/不可用'}</div>
                  </div>
                  <div>
                    <div className="kv-label">Cache Read Tokens</div>
                    <div className="kv-value">{metrics.totalCacheReadTokens?.toLocaleString() ?? '未知/不可用'}</div>
                  </div>
                  <div>
                    <div className="kv-label">Output Tokens</div>
                    <div className="kv-value">{metrics.totalOutputTokens?.toLocaleString() ?? '未知/不可用'}</div>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 8 }}>{metrics.tokenAccountingNote}</div>
              </div>

              <div className="cozy-card">
                <h4>本地接入状态</h4>
                <dl style={{ display: 'grid', gap: 6, fontSize: 12, margin: 0 }}>
                  {capabilities.map(([label, status]) => (
                    <React.Fragment key={label}>
                      <dt><strong>{label}</strong></dt>
                      <dd style={{ margin: '0 0 4px', color: 'var(--ink-muted)' }}>{status.reason}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              </div>
            </>
          )}

          {tab === 'timeline' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="monitor-timeline-scope">
                <strong>{timelineGroupId ? `会话组 #${timelineGroupId.slice(-6)}` : '全部活动'} · {timeline.length} 条</strong>
                {timelineGroupId && <button type="button" className="cozy-btn" onClick={() => setTimelineGroupId(null)}>查看全部</button>}
              </div>
              {timeline.length === 0 ? (
                <div className="cozy-card" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {timelineGroupId ? '最近的活动中没有这组会话的记录。' : '暂无事件记录'}
                </div>
              ) : (
                timeline.map((ev) => (
                  <div
                    key={ev.id}
                    className="cozy-card"
                    style={{
                      padding: '8px 12px',
                      borderLeft: `4px solid ${
                        ev.severity === 'error'
                          ? '#E05252'
                          : ev.severity === 'warning'
                            ? '#E9A83B'
                            : ev.severity === 'success'
                              ? '#4EA885'
                              : '#81B29A'
                      }`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-muted)' }}>
                      <span>{ev.agentName} {ev.agentId && <code>#{ev.agentId.slice(-6)}</code>}</span>
                      <time dateTime={ev.timestamp}>{new Date(ev.timestamp).toLocaleString()}</time>
                    </div>
                    <div style={{ fontSize: 12, marginTop: 3 }}>{ev.summary}</div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'git' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {snapshot.isDemo ? (
                <div className="cozy-card">切回 Codex 监控后可检查本地 Git 工作区。</div>
              ) : !snapshot.activeProjectId ? (
                <div className="cozy-card">从项目列表选择一个工作区来查看 Git 变更。</div>
              ) : !gitInfo ? (
                <div className="cozy-card" style={{ fontSize: 12 }}>正在检查 Git 工作区...</div>
              ) : !gitInfo.available ? (
                <div className="cozy-card" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {gitInfo.reason || '当前项目未关联可检查的 Git 仓库'}
                </div>
              ) : (
                <>
                  <div className="cozy-card">
                    <h4>分支：{gitInfo.branch}</h4>
                    <div style={{ fontSize: 12 }}>变更文件数：{gitInfo.statusLines.length}</div>
                    {gitInfo.statusLines.length > 0 && (
                      <pre className="code-box" style={{ marginTop: 8 }}>{gitInfo.statusLines.join('\n')}</pre>
                    )}
                  </div>
                  {gitInfo.diffPreview && (
                    <div className="cozy-card">
                      <h4>Diff 预览 (已脱敏)</h4>
                      <pre className="code-box">{gitInfo.diffPreview}</pre>
                    </div>
                  )}
                  {gitInfo.recentCommits.length > 0 && (
                    <div className="cozy-card">
                      <h4>最近提交</h4>
                      <pre className="code-box">{gitInfo.recentCommits.join('\n')}</pre>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'projects' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="cozy-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h4>新建工作室项目</h4>
                <input className="cozy-input" placeholder="项目名称" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <input className="cozy-input" placeholder="本地工作区路径 (可选，如 D:\AI\MyApp)" value={newPath} onChange={(e) => setNewPath(e.target.value)} />
                <input className="cozy-input" placeholder="项目简述" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
                <button
                  type="button"
                  className="cozy-btn primary"
                  disabled={savingProject || snapshot.isDemo}
                  onClick={async () => {
                    if (!newName.trim()) {
                      onToast('请输入项目名称');
                      return;
                    }
                    setSavingProject(true);
                    try {
                      await onCreateProject({ name: newName.trim(), workspacePath: newPath.trim(), description: newDesc.trim() });
                      setNewName('');
                      setNewPath('');
                      setNewDesc('');
                      onToast('已创建并切换到新项目');
                    } catch (error) {
                      onToast(error instanceof Error ? error.message : '创建项目失败');
                    } finally {
                      setSavingProject(false);
                    }
                  }}
                >
                  ➕ 创建项目
                </button>
              </div>

              <div className="cozy-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <h4 style={{ margin: 0 }}>项目列表</h4>
                  {!snapshot.isDemo && (
                    <a className="cozy-btn" href={studioUrl('/api/export')} target="_blank" rel="noreferrer">
                      导出脱敏 JSON
                    </a>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {snapshot.projects.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        background: p.id === snapshot.activeProjectId ? '#E6F5EE' : '#FBF7F0',
                        border: '1px solid #DFCBB2',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{p.name} {p.archived ? '(已归档)' : ''}</strong>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {!p.isDemo && (
                            <>
                              {!p.archived && p.id !== snapshot.activeProjectId && (
                                <button type="button" className="cozy-btn" onClick={() => onSwitchProject(p.id)}>
                                  切换
                                </button>
                              )}
                              <button type="button" className="cozy-btn" onClick={() => {
                                void onArchiveProject(p.id, !p.archived).catch((error: unknown) => {
                                  onToast(error instanceof Error ? error.message : '项目更新失败');
                                });
                              }}>
                                {p.archived ? '恢复' : '归档'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3 }}>
                        {p.workspacePath || '未绑定本地路径'} · {p.description}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
