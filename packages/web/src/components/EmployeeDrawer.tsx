import React, { useEffect, useState } from 'react';
import {
  DEPARTMENTS,
  ENTERTAINMENT_DISCLAIMER,
  WORK_STATE_LABELS,
  xpForNextLevel,
  type AgentInstance,
  type AvatarAppearance,
  type CrossPetCharacterId,
  type DepartmentId,
  type RosterEmployee,
  type StudioSnapshot,
} from '@studio/shared';
import {
  CROSSPET_CATALOG,
  getCrossPetSpriteUrl,
  getDepartmentCrossPet,
  getOutfitsForCrossPet,
} from '../studio/crosspet-sprites.js';
import type { SelectedEntity } from '../studio/StudioCanvas.js';

interface EmployeeDrawerProps {
  selected: SelectedEntity;
  snapshot: StudioSnapshot;
  returnToMonitor?: boolean;
  onClose: () => void;
  onSelectAgent: (agentId: string) => void;
  onCustomizeRoster: (
    id: string,
    patch: Partial<Pick<RosterEmployee, 'name' | 'department' | 'personalityTag' | 'appearance'>>,
  ) => Promise<boolean>;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export const EmployeeDrawer: React.FC<EmployeeDrawerProps> = ({
  selected,
  snapshot,
  returnToMonitor,
  onClose,
  onSelectAgent,
  onCustomizeRoster,
}) => {
  const roster = selected.rosterId ? snapshot.roster.find((r) => r.id === selected.rosterId) : undefined;
  const selectedAgent = selected.agentId ? snapshot.agents.find((a) => a.id === selected.agentId) : undefined;
  const agent = selectedAgent ?? snapshot.agents.find((a) => a.id === roster?.boundAgentId);

  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(roster?.name ?? '');
  const [deptDraft, setDeptDraft] = useState<DepartmentId>(roster?.department ?? 'engineering');
  const [tagDraft, setTagDraft] = useState(roster?.personalityTag ?? '');
  const [crosspetId, setCrosspetId] = useState<CrossPetCharacterId>(roster?.appearance.crosspetId ?? 'doubao');
  const [hairStyle, setHairStyle] = useState<AvatarAppearance['hairStyle']>(roster?.appearance.hairStyle ?? 'bob');
  const [outfitColor, setOutfitColor] = useState(roster?.appearance.outfitColor ?? '#5B8E7D');
  const [hairColor, setHairColor] = useState(roster?.appearance.hairColor ?? '#3B2F2F');

  useEffect(() => {
    if (!roster) return;
    setNameDraft(roster.name);
    setDeptDraft(roster.department);
    setTagDraft(roster.personalityTag);
    setCrosspetId(roster.appearance.crosspetId ?? 'doubao');
    setHairStyle(roster.appearance.hairStyle);
    setOutfitColor(roster.appearance.outfitColor);
    setHairColor(roster.appearance.hairColor);
  }, [roster?.id, roster?.appearance.crosspetId]);

  if (!roster && !agent) return null;

  const deptMeta = DEPARTMENTS[agent?.department ?? roster?.department ?? 'hq'];
  const parentAgent = agent?.parentId ? snapshot.agents.find((a) => a.id === agent.parentId) : undefined;
  const childAgents = (agent?.childIds ?? [])
    .map((cid) => snapshot.agents.find((a) => a.id === cid))
    .filter((x): x is AgentInstance => Boolean(x));

  const saveEdit = async () => {
    if (!roster) return;
    const saved = await onCustomizeRoster(roster.id, {
      name: nameDraft.trim() || roster.name,
      department: deptDraft,
      personalityTag: tagDraft.trim(),
      appearance: {
        ...roster.appearance,
        crosspetId,
        hairStyle,
        outfitColor,
        hairColor,
      },
    });
    if (saved) setEditing(false);
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()} aria-label="员工详情面板">
        <div className="panel-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {snapshot.settings.avatarStyle === 'crosspet' && (
                <img
                  src={getCrossPetSpriteUrl(roster?.appearance.crosspetId ?? getDepartmentCrossPet(deptMeta.id), 'idle')}
                  alt=""
                  style={{ width: 42, height: 42, objectFit: 'contain', borderRadius: 10, background: '#FFFDF8', border: '1.5px solid #D9BFA3' }}
                />
              )}
              <div>
                <h3 className="panel-title">
                  <span>{roster?.name ?? agent?.displayName}</span>
                  {roster?.rankBadge && (
                    <span className={`status-badge ${roster.id === 'emp-gm' ? 'amber' : ''}`}>
                      {roster.rankBadge}
                    </span>
                  )}
                  <span className={`status-badge ${agent?.isLive ? (agent.isDemo ? 'amber' : 'sage') : ''}`}>
                    {agent
                      ? agent.isLive
                        ? agent.isDemo
                          ? '● 演示运行中'
                          : '● 真实运行中'
                        : agent.workState === 'unknown' ? '暂无新状态' : '历史实例'
                      : roster?.bindingHidden ? '其他项目已绑定' : '空闲'}
                  </span>
                </h3>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 3 }}>
                  {deptMeta.name} · {roster?.roleTitle ?? agent?.roleTitle}
                </div>
                {roster?.reportsTo && (
                  <div style={{ fontSize: 11, color: '#8F5C0C', marginTop: 2, fontWeight: 600 }}>
                    汇报关系：直属上级为 {roster.reportsTo}
                  </div>
                )}
                {roster?.capabilityBasis && (
                  <div style={{ fontSize: 11, color: '#5C768D', marginTop: 2 }}>
                    岗位分工：{roster.capabilityBasis}
                  </div>
                )}
              </div>
            </div>
          </div>
          <button type="button" className="cozy-btn" onClick={onClose}>
            {returnToMonitor ? '← 返回监控' : '✕ 关闭'}
          </button>
        </div>

        <div className="panel-body">
          {!agent && roster && (
            <div className="cozy-card" style={{ background: '#F7F1E3' }}>
              <h4>{roster.bindingHidden ? '其他项目已绑定' : '自由活动'}</h4>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-muted)' }}>
                {roster.bindingHidden ? '切换到全部项目查看当前任务。' : '当前没有绑定 Codex 会话或子 Agent，接到任务会自动归队。'}
              </p>
            </div>
          )}

          {agent && (
            <>
              <div className="cozy-card">
                <h4>{agent.isDemo ? '演示实例' : agent.parentId ? 'Codex 子 Agent' : 'Codex 会话'}</h4>
                <div className="kv-grid">
                  <div>
                    <div className="kv-label">当前状态</div>
                    <div className="kv-value">{WORK_STATE_LABELS[agent.workState]}</div>
                  </div>
                  <div>
                    <div className="kv-label">本轮已记录时长</div>
                    <div className="kv-value">{formatDuration(agent.runtimeMs)}</div>
                  </div>
                  <div>
                    <div className="kv-label">{agent.isDemo ? '演示模型' : '会话模型'}</div>
                    <div className="kv-value">{agent.modelDisplay}</div>
                  </div>
                  <div>
                    <div className="kv-label">会话角色</div>
                    <div className="kv-value">{agent.roleTitle}</div>
                  </div>
                  <div>
                    <div className="kv-label">推理等级</div>
                    <div className="kv-value">{agent.reasoningTier}</div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div className="kv-label">{agent.currentTaskSummary ? '当前任务摘要' : '所属项目'}</div>
                    <div className="kv-value">{agent.currentTaskSummary || snapshot.projects.find(p => p.id === agent.projectId)?.name || '未指定工作区'}</div>
                  </div>
                  {agent.source === 'codex' && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="kv-label">线程 ID</div>
                      <code style={{ overflowWrap: 'anywhere', userSelect: 'all' }}>{agent.id}</code>
                    </div>
                  )}
                  {agent.waitingReason && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="kv-label">等待原因</div>
                      <div className="kv-value" style={{ color: '#9e422b' }}>{agent.waitingReason}</div>
                    </div>
                  )}
                  {agent.stepProgress && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div className="kv-label">已上报的任务清单进度</div>
                      <div className="kv-value">
                        {agent.stepProgress.completed} / {agent.stepProgress.total} 步
                        {agent.stepProgress.currentTitle ? ` · ${agent.stepProgress.currentTitle}` : ''}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {(parentAgent || childAgents.length > 0) && (
                <div className="cozy-card">
                  <h4>上下级协同关系</h4>
                  {parentAgent && (
                    <div style={{ marginBottom: 6, fontSize: 12 }}>
                      父会话
                      <button
                        type="button"
                        className="cozy-btn"
                        style={{ marginLeft: 6, padding: '2px 8px' }}
                        onClick={() => onSelectAgent(parentAgent.id)}
                      >
                        {parentAgent.displayName} · {parentAgent.roleTitle}
                      </button>
                    </div>
                  )}
                  {childAgents.length > 0 && (
                    <div style={{ fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <span>子 Agent</span>
                      {childAgents.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="cozy-btn"
                          style={{ padding: '2px 8px' }}
                          onClick={() => onSelectAgent(c.id)}
                        >
                          {c.displayName} · {c.id.slice(-4)} · {WORK_STATE_LABELS[c.workState]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="cozy-card">
                <h4>Token 消耗统计</h4>
                {agent.tokenUsage.available ? (
                  <div className="kv-grid">
                    <div>
                      <div className="kv-label">Input Tokens</div>
                      <div className="kv-value">{agent.tokenUsage.inputTokens?.toLocaleString() ?? '未知'}</div>
                    </div>
                    <div>
                      <div className="kv-label">Cache Read</div>
                      <div className="kv-value">{agent.tokenUsage.cacheReadTokens?.toLocaleString() ?? '未知'}</div>
                    </div>
                    <div>
                      <div className="kv-label">Output Tokens</div>
                      <div className="kv-value">{agent.tokenUsage.outputTokens?.toLocaleString() ?? '未知'}</div>
                    </div>
                    <div>
                      <div className="kv-label">总计 (In + Out)</div>
                      <div className="kv-value">{agent.tokenUsage.totalTokens?.toLocaleString() ?? '未知'}</div>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>未知 / 当前事件源未上报 Token 用量字段</div>
                )}
              </div>

              {agent.lastError && (
                <div className="cozy-card" style={{ borderColor: '#E07A5F', background: '#FFF5F3' }}>
                  <h4>最近错误信息 (已脱敏)</h4>
                  <div style={{ fontSize: 12, color: '#9E2A2B', wordBreak: 'break-word' }}>{agent.lastError}</div>
                </div>
              )}

              <div className="cozy-card">
                <h4>最近工具调用</h4>
                {agent.recentTools.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>暂无工具调用记录</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {agent.recentTools.slice(0, 6).map((tc) => (
                      <div
                        key={tc.id}
                        style={{
                          fontSize: 11,
                          padding: '6px 8px',
                          borderRadius: 8,
                          background: '#FBF7F0',
                          border: '1px solid #EADBC8',
                        }}
                      >
                        <div style={{ fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                          <span>{tc.name}</span>
                          <span>{tc.status === 'error' ? '❌ 失败' : tc.status === 'running' ? (agent.isLive ? '执行中' : '未记录结果') : '✓ 完成'}</span>
                        </div>
                        {tc.summary && <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>{tc.summary}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {agent.modifiedFiles.length > 0 && (
                <div className="cozy-card">
                  <h4>最近修改的文件 ({agent.modifiedFiles.length})</h4>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: 'var(--ink-primary)' }}>
                    {agent.modifiedFiles.slice(0, 10).map((f) => (
                      <li key={f} style={{ wordBreak: 'break-all' }}>{f}</li>
                    ))}
                  </ul>
                </div>
              )}

              {agent.lastDeliverableSummary && (
                <div className="cozy-card">
                  <h4>工作成果摘要</h4>
                  <div style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{agent.lastDeliverableSummary}</div>
                </div>
              )}
            </>
          )}

          {roster && (
            <div className="cozy-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <h4 style={{ margin: 0 }}>员工档案与趣味养成</h4>
                <button type="button" className="cozy-btn" onClick={() => setEditing(!editing)}>
                  {editing ? '取消编辑' : '✏️ 自定义形象'}
                </button>
              </div>
              <div className="kv-grid" style={{ marginBottom: 8 }}>
                <div>
                  <div className="kv-label">性格标签</div>
                  <div className="kv-value">{roster.personalityTag}</div>
                </div>
                <div>
                  <div className="kv-label">趣味等级 (娱乐指标)</div>
                  <div className="kv-value">
                    Lv.{roster.level} ({roster.xp}/{xpForNextLevel(roster.level)} XP · 真实完成 {roster.completedTasksCount} 次)
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{ENTERTAINMENT_DISCLAIMER}</div>

              {editing && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px dashed #DFCBB2', paddingTop: 10 }}>
                  <label style={{ fontSize: 12 }}>
                    员工名称：
                    <input className="cozy-input" style={{ width: '100%', marginTop: 4 }} value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    所属部门：
                    <select className="cozy-select" style={{ width: '100%', marginTop: 4 }} value={deptDraft} onChange={(e) => setDeptDraft(e.target.value as DepartmentId)}>
                      {Object.values(DEPARTMENTS).map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: 12 }}>
                    性格标签：
                    <input className="cozy-input" style={{ width: '100%', marginTop: 4 }} value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} />
                  </label>
                  <label style={{ fontSize: 12 }}>
                    CrossPet 角色立绘与服饰 (CC BY-NC-SA 4.0)：
                    {getOutfitsForCrossPet(crosspetId).length > 1 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 4 }}>
                        {getOutfitsForCrossPet(crosspetId).map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            className={`cozy-btn ${crosspetId === o.id ? 'primary' : ''}`}
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => setCrosspetId(o.id)}
                          >
                            {o.shortLabel}
                          </button>
                        ))}
                      </div>
                    )}
                    <select className="cozy-select" style={{ width: '100%', marginTop: 4 }} value={crosspetId} onChange={(e) => setCrosspetId(e.target.value as CrossPetCharacterId)}>
                      {CROSSPET_CATALOG.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 11 }}>
                      发型
                      <select className="cozy-select" style={{ width: '100%', marginTop: 3 }} value={hairStyle} onChange={(e) => setHairStyle(e.target.value as AvatarAppearance['hairStyle'])}>
                        <option value="bob">波波头</option>
                        <option value="spiky">刺猬短发</option>
                        <option value="bun">丸子头</option>
                        <option value="ponytail">马尾</option>
                        <option value="parted">分头</option>
                        <option value="curly">自然卷</option>
                      </select>
                    </label>
                    <label style={{ fontSize: 11 }}>
                      服装色
                      <input type="color" style={{ width: '100%', height: 28, display: 'block', marginTop: 3 }} value={outfitColor} onChange={(e) => setOutfitColor(e.target.value)} />
                    </label>
                    <label style={{ fontSize: 11 }}>
                      发色
                      <input type="color" style={{ width: '100%', height: 28, display: 'block', marginTop: 3 }} value={hairColor} onChange={(e) => setHairColor(e.target.value)} />
                    </label>
                  </div>
                  <button type="button" className="cozy-btn primary" onClick={saveEdit}>
                    💾 保存员工外观
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
