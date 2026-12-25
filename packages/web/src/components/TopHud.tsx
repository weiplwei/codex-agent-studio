import React, { useEffect, useRef, useState } from 'react';
import type { DayNightMode, StudioSettings, StudioSnapshot, WeatherMode } from '@studio/shared';
import { Artwork, Icon } from './Icons.js';
import { resolveTimePhase } from '../studio/atmosphere.js';

interface TopHudProps {
  snapshot: StudioSnapshot;
  connected: boolean;
  transport?: 'live' | 'polling' | 'offline';
  onSwitchProject: (projectId: string | null) => void;
  onShowActive: () => void;
  onToggleMode: (mode: 'live' | 'demo') => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
}

const weather = { clear: '晴朗', rain: '细雨', snow: '初雪', sakura: '樱吹雪' };
const times = { auto: '自动', morning: '清晨', day: '白昼', sunset: '傍晚', night: '夜晚' };

export const TopHud: React.FC<TopHudProps> = ({
  snapshot, connected, transport, onSwitchProject, onShowActive, onToggleMode, onUpdateSettings: update,
}) => {
  const { settings, metrics, projects, activeProjectId, isDemo } = snapshot;
  const [open, setOpen] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const available = snapshot.capabilities.transcriptWatcher.available;
  const status = !connected ? '连接中断' : isDemo ? '演示数据' : !available ? '等待日志'
    : transport === 'polling' ? '轮询同步' : '实时同步';
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!controls.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  return <header className="hud-top">
    <div className="hud-glass hud-brand">
      <Artwork name="brand" />
      <div className="wordmark"><strong>Codex 工作室</strong>
        <span className="connection" role="status"><i className={isDemo ? 'demo' : connected && available ? 'ok' : ''}/>{status}</span>
      </div>
      <span className="hud-rule" />
      <label className="project-select">
        <Icon name="folder" />
        <select aria-label="切换项目" value={activeProjectId ?? ''} disabled={isDemo}
          onChange={e => onSwitchProject(e.target.value || null)}>
          <option value="">全部项目</option>
          {projects.filter(p => !p.archived).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <Icon name="arrow" size={14}/>
      </label>
      <button type="button" className="active-count" onClick={onShowActive} title="查看工作中的会话">
        <Icon name="team" size={17}/>{metrics.activeAgentsCount} 人工作中
      </button>
    </div>
    <div className="hud-glass hud-controls" ref={controls}>
      <div className="mode-toggle" data-demo={isDemo}>
        <button aria-pressed={!isDemo} onClick={() => onToggleMode('live')}><Icon name="live" size={16}/>实况</button>
        <button aria-pressed={isDemo} onClick={() => onToggleMode('demo')}><Icon name="demo" size={14}/>演示</button>
      </div>
      <span className="hud-rule" />
      <button className="weather-btn" aria-label="昼夜与天气" onClick={() => setOpen(!open)}>
        <Icon name={resolveTimePhase(settings.dayNightMode) === 'night' ? 'moon' : 'sun'} size={21}/>
        {weather[settings.weather]}
      </button>
      <button className="icon-btn sound-btn" aria-label={settings.muted ? '开启声音' : '静音'} onClick={() => update({ muted: !settings.muted })}>
        <Icon name={settings.muted ? 'muted' : 'sound'}/>
      </button>
      <button className="icon-btn" aria-label="场景设置" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="gear" size={20}/></button>
      {open && <section className="hud-glass scene-settings" aria-label="场景设置">
        <strong>工作室场景</strong>
        <div className="option-row">
          <button aria-pressed={settings.scene !== 'classic'} onClick={() => update({ scene: 'lakeside' })}>星愿浮岛</button>
          <button aria-pressed={settings.scene === 'classic'} onClick={() => update({ scene: 'classic' })}>经典等距视角</button>
        </div>
        <strong>昼夜光照</strong>
        <div className="option-row">{Object.entries(times).map(([key, label]) =>
          <button key={key} aria-pressed={settings.dayNightMode === key} onClick={() => update({ dayNightMode: key as DayNightMode })}>{label}</button>)}</div>
        <strong>天气</strong>
        <div className="option-row">{Object.entries(weather).map(([key, label]) =>
          <button key={key} aria-pressed={settings.weather === key} onClick={() => update({ weather: key as WeatherMode })}>{label}</button>)}</div>
        <div className="check-row">
          <label><input type="checkbox" checked={settings.lowPerformanceMode} onChange={e => update({ lowPerformanceMode: e.target.checked })}/>省电</label>
          <label><input type="checkbox" checked={settings.reducedMotion} onChange={e => update({ reducedMotion: e.target.checked })}/>减少动效</label>
          <label><input type="checkbox" checked={!settings.muted} onChange={e => update({ muted: !e.target.checked })}/>音效</label>
        </div>
      </section>}
    </div>
  </header>;
};
