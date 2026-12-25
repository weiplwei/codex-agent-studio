import React from 'react';
import { WORK_STATE_LABELS, type AgentInstance, type StudioSnapshot } from '@studio/shared';
import { getCrossPetSpriteUrl, getDepartmentCrossPet } from '../studio/crosspet-sprites.js';
import { Icon } from './Icons.js';
import { filterSessions, type SessionGroup } from './monitor-sessions.js';

interface SessionListProps {
  snapshot: StudioSnapshot;
  groups: SessionGroup[];
  query: string;
  liveOnly: boolean;
  onQuery: (value: string) => void;
  onLiveOnly: (value: boolean) => void;
  onSelectAgent: (id: string) => void;
  onTimeline: (id: string) => void;
}

function badgeColor(agent: AgentInstance) {
  if (agent.workState === 'error') return 'coral';
  if (agent.workState === 'awaiting_approval' || (agent.isLive && agent.isDemo)) return 'amber';
  return agent.isLive ? 'sage' : '';
}

export function SessionList({
  snapshot, groups, query, liveOnly, onQuery, onLiveOnly, onSelectAgent, onTimeline,
}: SessionListProps) {
  const filtered = filterSessions(groups, query, liveOnly);
  const count = filtered.reduce((n, group) => n + group.members.length, 0);
  const roster = new Map(snapshot.roster.map(r => [r.id, r]));
  return (
    <section className="session-list" aria-label="会话与子 Agent">
      <div className="session-heading">
        <h4>{snapshot.isDemo ? '演示会话' : '会话与子 Agent'} <span>{count}</span></h4>
        <label><input type="checkbox" checked={liveOnly} onChange={e => onLiveOnly(e.target.checked)} />只看工作中</label>
      </div>
      <label className="session-search">
        <Icon name="search" size={16} />
        <input type="search" value={query} onChange={e => onQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              onQuery('');
            }
          }}
          aria-label="搜索会话" placeholder="搜索项目、员工、角色、模型或线程 ID" />
      </label>
      {!filtered.length && (
        <div className="session-empty" role="status">
          {!groups.length ? '当前项目暂无会话记录' : query.trim() ? '没有匹配的会话' : '当前没有工作中的会话'}
          {(liveOnly || query) && <button type="button" onClick={() => { onQuery(''); onLiveOnly(false); }}>查看全部</button>}
        </div>
      )}
      {filtered.map(group => (
        <section key={group.id} className="session-group" aria-label={`${group.projectName} · ${group.id}`}>
          <div className="session-group-heading">
            <Icon name="folder" size={15} />
            <strong title={group.projectName}>{group.projectName}</strong>
            <code title={group.id}>#{group.id.slice(-6)}</code>
            <button type="button" onClick={() => onTimeline(group.id)}>本组活动 <Icon name="arrow" size={13} /></button>
          </div>
          {group.members.map(agent => {
            const employee = agent.rosterEmployeeId ? roster.get(agent.rosterEmployeeId) : undefined;
            const avatar = employee?.appearance.crosspetId ?? getDepartmentCrossPet(agent.department);
            const info = [
              !agent.parentId ? '主会话' : agent.roleTitle,
              agent.projectName !== group.projectName && agent.projectName,
              agent.modelDisplay,
              agent.reasoningTier !== '未知' && agent.reasoningTier,
            ].filter(Boolean).join(' · ');
            return (
              <button type="button" className="session-row" key={agent.id} onClick={() => onSelectAgent(agent.id)}>
                {agent.parentId && <span className="session-branch" aria-label="子 Agent" />}
                {snapshot.settings.avatarStyle === 'crosspet' && (
                  <img loading="lazy" alt="" src={getCrossPetSpriteUrl(avatar, 'idle')} />
                )}
                <span className="session-text">
                  <span className="session-name">
                    <strong>{agent.displayName}</strong>
                    {agent.parentId && <code title={agent.id}>#{agent.id.slice(-6)}</code>}
                  </span>
                  <span className="session-info" title={info}>{info}</span>
                </span>
                <span className={`status-badge ${badgeColor(agent)}`}>{WORK_STATE_LABELS[agent.workState]}</span>
              </button>
            );
          })}
        </section>
      ))}
    </section>
  );
}
