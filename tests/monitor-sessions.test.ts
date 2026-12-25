import { describe, expect, it } from 'vitest';
import type { AgentInstance, ProjectRecord, TimelineEntry } from '@studio/shared';
import { filterSessions, groupSessions, sessionTimeline } from '../packages/web/src/components/monitor-sessions.js';

function session(id: string, fields: Partial<AgentInstance> = {}): AgentInstance {
  return {
    id, conversationId: id, parentId: null, projectId: 'studio', source: 'codex', isDemo: false,
    displayName: 'GPT', roleTitle: '总指挥', modelDisplay: 'gpt-test', isLive: false,
    updatedAt: '2026-01-01T10:00:00Z', ...fields,
  } as AgentInstance;
}

const projects = [
  { id: 'studio', name: '工作室' },
  { id: 'atlas', name: 'Atlas' },
] as ProjectRecord[];

describe('project monitor sessions', () => {
  it('groups child-first updates with their parent and shows active teams before newer history', () => {
    const agents = [
      session('recent', { projectId: 'atlas', updatedAt: '2026-01-01T10:01:00Z' }),
      session('test', { parentId: 'main', isLive: true }),
      session('main'),
      session('review', { parentId: 'main' }),
      session('demo', { source: 'demo', isDemo: true, isLive: true }),
    ];
    const groups = groupSessions({ projects, agents, isDemo: false });
    expect(groups.map(g => g.id)).toEqual(['main', 'recent']);
    expect(groups[0].members.map(a => a.id)).toEqual(['main', 'test', 'review']);
    expect(groups[1].projectName).toBe('Atlas');
    expect(groupSessions({ projects, agents, isDemo: true }).map(g => g.id)).toEqual(['demo']);
  });

  it('finds active children by project, employee, role, model or ID without losing the group for the timeline', () => {
    const agents = [
      session('root-012345'),
      session('child-abc123', { displayName: '千问', parentId: 'root-012345', isLive: true, roleTitle: 'tester' }),
      session('other', { projectId: 'atlas', displayName: '千问', roleTitle: 'tester' }),
    ];
    const groups = groupSessions({ projects, agents, isDemo: false });
    for (const query of [' 工作室 ', '千问', 'TeStEr', 'GPT-TEST', 'abc123', '012345', '#ABC123', '#012345']) {
      const result = filterSessions(groups, query, true);
      expect(result.map(g => g.id)).toEqual(['root-012345']);
      expect(result[0].members.map(a => a.id)).toEqual(['child-abc123']);
    }
    expect(filterSessions(groups, 'atlas', false).map(g => g.id)).toEqual(['other']);
    expect(groups[0].members).toHaveLength(2);
  });

  it('keeps siblings together without inventing an absent parent', () => {
    const agents = [
      session('child-1', { parentId: 'missing' }),
      session('child-2', { parentId: 'missing' }),
      session('grandchild', { parentId: 'child-2' }),
    ];
    const groups = groupSessions({ projects, agents, isDemo: false });
    expect(groups.map(g => g.id)).toEqual(['missing']);
    expect(groups[0].members.map(a => a.id)).toEqual(['child-1', 'child-2', 'grandchild']);
  });

  it('uses each child’s own workspace when searching a team that spans projects', () => {
    const agents = [session('main'), session('child', { parentId: 'main', projectId: 'atlas' })];
    const groups = groupSessions({ projects, agents, isDemo: false });
    expect(filterSessions(groups, 'Atlas', false).flatMap(g => g.members.map(a => a.id))).toEqual(['child']);
    expect(filterSessions(groups, '工作室', false).flatMap(g => g.members.map(a => a.id))).toEqual(['main']);
  });

  it('shows only this team’s activity and never broadens an expired selection to all events', () => {
    const agents = [session('parent'), session('child', { parentId: 'parent' }), session('other')];
    const groups = groupSessions({ projects, agents, isDemo: false });
    const timeline = ['child', 'other', 'parent'].map(agentId => ({ agentId })) as TimelineEntry[];
    expect(sessionTimeline(timeline, groups, 'parent').map(t => t.agentId)).toEqual(['child', 'parent']);
    expect(sessionTimeline(timeline, [], 'parent')).toEqual([]);
    expect(sessionTimeline(timeline, groups, null)).toEqual(timeline);
  });
});
