import React, { useEffect, useState } from 'react';
import type { StudioSettings } from '@studio/shared';
import { StudioCanvas, type SelectedEntity } from './studio/StudioCanvas.js';
import { studioAudio } from './studio/audio.js';
import { useStudioConnection } from './hooks/useStudioConnection.js';
import { TopHud } from './components/TopHud.js';
import { BottomDock, type ActiveModal } from './components/BottomDock.js';
import { EmployeeDrawer } from './components/EmployeeDrawer.js';
import { BossOfficeModal } from './components/BossOfficeModal.js';
import { ProjectMonitorDrawer } from './components/ProjectMonitorDrawer.js';
import { CustomizeModal } from './components/CustomizeModal.js';

export const App: React.FC = () => {
  const { snapshot, transport, error, apiCall } = useStudioConnection();
  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [monitorLiveOnly, setMonitorLiveOnly] = useState(false);
  const [resetCameraSeq, setResetCameraSeq] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSelected(null);
        if (!selected) setActiveModal(null);
      }
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [selected]);

  useEffect(() => {
    if (activeModal === 'monitor' && selected?.agentId && !snapshot?.agents.some(a => a.id === selected.agentId)) {
      setSelected(null);
    }
  }, [activeModal, selected, snapshot]);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (snapshot) {
      studioAudio.setMuted(snapshot.settings.muted);
    }
  }, [snapshot?.settings.muted]);

  const handleAction = async (action: () => Promise<unknown>, fallback: string) => {
    try {
      await action();
    } catch (err) {
      showToast(err instanceof Error ? err.message : fallback);
    }
  };

  const switchProject = async (projectId: string | null) => {
    if (snapshot?.isDemo) return;
    await handleAction(async () => {
      await apiCall('/api/projects/switch', { method: 'POST', body: JSON.stringify({ projectId }) });
      setSelected(null);
    }, '项目切换失败');
  };

  const selectAgent = (agentId: string) => {
    const agent = snapshot?.agents.find(item => item.id === agentId);
    if (agent) setSelected({ rosterId: agent.rosterEmployeeId, agentId });
  };

  const handleUpdateSettings = async (patch: Partial<StudioSettings>) => {
    try {
      await apiCall('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新设置失败');
    }
  };

  const handleCustomizeRoster = async (
    id: string,
    patch: Record<string, unknown>,
    successMsg: string,
  ) => {
    try {
      await apiCall(`/api/roster/${encodeURIComponent(id)}`, {
        method: 'POST',
        body: JSON.stringify(patch),
      });
      showToast(successMsg);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '员工换装或档案更新失败');
      return false;
    }
  };

  if (!snapshot) {
    return (
      <div className="studio-viewport" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 40 }}>🏡</div>
        <div style={{ fontWeight: 800, fontSize: 18 }}>正在连接 Codex 工作室…</div>
        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
          {error ? `等待本地服务连接 (${error})` : '正在读取本地工作室状态'}
        </div>
      </div>
    );
  }

  return (
    <main className="studio-viewport">
      <StudioCanvas
        onOpenWardrobe={() => { setSelected(null); setActiveModal('customize'); }}
        snapshot={snapshot}
        selected={selected}
        onSelect={setSelected}
        resetCameraSeq={resetCameraSeq}
      />

      <TopHud
        snapshot={snapshot}
        connected={transport !== 'offline'}
        transport={transport}
        onSwitchProject={switchProject}
        onShowActive={() => {
          setSelected(null);
          setMonitorLiveOnly(true);
          setActiveModal('monitor');
        }}
        onToggleMode={(mode) => handleAction(async () => {
          await apiCall('/api/mode', { method: 'POST', body: JSON.stringify({ mode }) });
          setSelected(null);
          showToast(mode === 'demo' ? '已进入独立的演示空间' : '已返回 Codex 会话监控');
        }, '模式切换失败')}
        onUpdateSettings={handleUpdateSettings}
      />

      <BottomDock
        activeModal={activeModal}
        attentionCount={snapshot.metrics.attentionRequiredCount}
        isDemo={snapshot.isDemo}
        onOpenModal={(modal) => {
          setSelected(null);
          setMonitorLiveOnly(false);
          setActiveModal(modal);
        }}
        onResetCamera={() => setResetCameraSeq((n) => n + 1)}
        onTriggerDemo={(kind) => handleAction(
          () => apiCall('/api/demo/trigger', { method: 'POST', body: JSON.stringify({ kind }) }),
          '演示事件触发失败',
        )}
      />

      {selected && (
        <EmployeeDrawer
          key={selected.rosterId ?? selected.agentId}
          selected={selected}
          snapshot={snapshot}
          returnToMonitor={activeModal === 'monitor'}
          onClose={() => setSelected(null)}
          onSelectAgent={selectAgent}
          onCustomizeRoster={(id, patch) => handleCustomizeRoster(id, patch, '员工外观与档案已更新')}
        />
      )}

      {activeModal === 'boss' && (
        <BossOfficeModal
          snapshot={snapshot}
          onClose={() => setActiveModal(null)}
          onCreateTask={async (payload) => {
            await apiCall('/api/tasks', {
              method: 'POST',
              body: JSON.stringify({ ...payload, projectId: snapshot.activeProjectId ?? undefined }),
            });
          }}
          onDeleteTask={async (taskId) => {
            await apiCall(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
          }}
          onToast={showToast}
        />
      )}

      {activeModal === 'monitor' && (
        <div hidden={!!selected}>
          <ProjectMonitorDrawer
            snapshot={snapshot}
            connection={transport}
            initialLiveOnly={monitorLiveOnly}
            onSelectAgent={selectAgent}
            onClose={() => setActiveModal(null)}
            onCreateProject={async (payload) => {
              await apiCall('/api/projects', { method: 'POST', body: JSON.stringify(payload) });
            }}
            onSwitchProject={switchProject}
            onArchiveProject={async (id, archived) => {
              await apiCall(`/api/projects/${encodeURIComponent(id)}/archive`, {
                method: 'POST',
                body: JSON.stringify({ archived }),
              });
            }}
            onToast={showToast}
          />
        </div>
      )}

      {(activeModal === 'customize' || activeModal === 'achievements') && (
        <CustomizeModal
          mode={activeModal}
          snapshot={snapshot}
          onClose={() => setActiveModal(null)}
          onUpdateSettings={handleUpdateSettings}
          onCustomizeRoster={async (id, patch) => {
            await handleCustomizeRoster(id, patch, '员工服饰已更新');
          }}
          onSelectEmployee={(rosterId, boundAgentId) => {
            setActiveModal(null);
            setSelected({ rosterId, agentId: boundAgentId });
          }}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </main>
  );
};
