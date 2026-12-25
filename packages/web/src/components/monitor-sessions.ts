import type { AgentInstance, StudioSnapshot, TimelineEntry } from '@studio/shared';

export interface SessionGroup {
  id: string;
  projectName: string;
  members: Array<AgentInstance & { projectName: string }>;
}

// Follow only links present in the current snapshot. A parent can arrive later,
// or be outside this workspace. Its ID still groups siblings without a fake row.
function groupId(agent: AgentInstance, sessions: Map<string, AgentInstance>): string {
  const seen = new Set<string>();
  while (agent.parentId) {
    if (seen.has(agent.id)) return agent.id;
    seen.add(agent.id);
    const parent = sessions.get(agent.parentId);
    if (!parent) return agent.parentId;
    agent = parent;
  }
  return agent.id;
}

export function groupSessions({ agents, projects, isDemo }: Pick<StudioSnapshot, 'agents' | 'projects' | 'isDemo'>): SessionGroup[] {
  const projectNames = new Map(projects.map(p => [p.id, p.name]));
  const sessions = agents.filter(a => a.isDemo === isDemo && (isDemo || a.source === 'codex'))
    .map(a => ({ ...a, projectName: projectNames.get(a.projectId ?? '') ?? '未指定工作区' }));
  const byId = new Map(sessions.map(a => [a.id, a]));
  const groups = new Map<string, SessionGroup>();

  sessions.sort((a, b) => Number(b.isLive) - Number(a.isLive) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  for (const agent of sessions) {
    const id = groupId(agent, byId);
    let group = groups.get(id);
    if (!group) {
      group = { id, members: [], projectName: (byId.get(id) ?? agent).projectName };
      groups.set(id, group);
    }
    if (agent.id === id) group.members.unshift(agent);
    else group.members.push(agent);
  }
  return [...groups.values()];
}

export function filterSessions(groups: SessionGroup[], query: string, liveOnly: boolean): SessionGroup[] {
  const term = query.trim().replace(/^#(?=[\w-])/, '').toLowerCase();
  return groups.map(group => ({
    ...group,
    members: group.members.filter(agent => (!liveOnly || agent.isLive) && (
      !term || [agent.projectName, group.id, agent.id, agent.displayName, agent.roleTitle, agent.modelDisplay]
        .some(value => value.toLowerCase().includes(term))
    )),
  })).filter(group => group.members.length > 0);
}

export function sessionTimeline(timeline: TimelineEntry[], groups: SessionGroup[], id: string | null): TimelineEntry[] {
  if (id === null) return timeline;
  const group = groups.find(g => g.id === id);
  const ids = new Set(group?.members.map(agent => agent.id));
  return timeline.filter(entry => entry.agentId && ids.has(entry.agentId));
}
