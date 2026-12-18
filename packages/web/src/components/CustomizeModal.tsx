import React, { useState } from 'react';
import {
  createCodexRoster,
  DEPARTMENTS,
  ENTERTAINMENT_DISCLAIMER,
  type AvatarStyle,
  type CrossPetCharacterId,
  type OfficeTheme,
  type RosterEmployee,
  type StudioSettings,
  type StudioSnapshot,
} from '@studio/shared';
import {
  CROSSPET_OUTFIT_GROUPS,
  getCrossPetSpriteUrl,
  getDepartmentCrossPet,
  getOutfitsForCrossPet,
  type CrossPetOutfitOption,
} from '../studio/crosspet-sprites.js';
import { Artwork } from './Icons.js';
import '../styles/wardrobe.css';

interface CustomizeModalProps {
  mode: 'customize' | 'achievements';
  snapshot: StudioSnapshot;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  onCustomizeRoster: (
    id: string,
    patch: Partial<Pick<RosterEmployee, 'appearance'>>,
  ) => Promise<void>;
  onSelectEmployee: (rosterId: string, boundAgentId: string | null) => void;
}

const defaultCostumes = new Map(createCodexRoster().map((employee) => [employee.id, employee.appearance.crosspetId]));
const avatarStyles: Array<[AvatarStyle, string]> = [['crosspet', 'CrossPet 原始立绘'], ['chibi_vector', '矢量 Q 版']];
const themes: Array<[OfficeTheme, string]> = [['warm_oak', '暖橡木工坊'], ['mint_studio', '薄荷森系室'], ['sunset_loft', '落日砖墙阁楼']];

function originalCostume(employee: RosterEmployee): CrossPetCharacterId {
  return defaultCostumes.get(employee.id) ?? getDepartmentCrossPet(employee.department);
}

export const CustomizeModal: React.FC<CustomizeModalProps> = ({
  mode,
  snapshot,
  onClose,
  onUpdateSettings,
  onCustomizeRoster,
  onSelectEmployee,
}) => {
  const { settings, roster, achievements } = snapshot;
  const [tab, setTab] = useState<'wardrobe' | 'preferences'>('wardrobe');
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ employeeId: string; costume: CrossPetCharacterId } | null>(null);
  const employee = roster.find((item) => item.id === employeeId) ?? roster[0];
  const activeAgents = new Map(snapshot.agents.filter((agent) => agent.isLive).map((agent) => [agent.id, agent]));

  const wornBy = (item: RosterEmployee) =>
    pending?.employeeId === item.id ? pending.costume : item.appearance.crosspetId ?? originalCostume(item);

  const current = employee ? wornBy(employee) : undefined;
  const originalOutfits = employee ? getOutfitsForCrossPet(originalCostume(employee)) : [];
  const borrowedOutfits = originalOutfits.some((outfit) => outfit.id === current) ? [] : getOutfitsForCrossPet(current);
  const activeAgent = employee?.boundAgentId ? activeAgents.get(employee.boundAgentId) : undefined;

  const equip = async (costume: CrossPetCharacterId) => {
    if (!employee || pending || current === costume) return;
    setPending({ employeeId: employee.id, costume });
    try {
      await onCustomizeRoster(employee.id, { appearance: { ...employee.appearance, crosspetId: costume } });
    } finally {
      setPending(null);
    }
  };

  const outfitButton = (outfit: CrossPetOutfitOption) => (
    <button key={outfit.id} type="button" className="wardrobe-outfit" aria-pressed={outfit.id === current}
      aria-label={outfit.fullLabel} title={outfit.fullLabel} disabled={Boolean(pending)} onClick={() => void equip(outfit.id)}>
      <span className="wardrobe-outfit-art">
        <img src={getCrossPetSpriteUrl(outfit.id, 'idle')} alt="" loading="lazy" />
      </span>
      <span>{outfit.shortLabel}</span>
    </button>
  );

  if (mode === 'achievements') {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <section className="modal-card" role="dialog" aria-modal="true" aria-label="工作室成就" onClick={(event) => event.stopPropagation()}>
          <div className="panel-header">
            <h3 className="panel-title"><Artwork name="achievements" />工作室成就与里程碑</h3>
            <button type="button" className="cozy-btn" onClick={onClose}>关闭</button>
          </div>
          <div className="panel-body">
            <div className="cozy-card" style={{ background: '#F7F1E3', fontSize: 12 }}>{ENTERTAINMENT_DISCLAIMER}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
              {achievements.map((ach) => (
                <div key={ach.id} className="cozy-card" style={{
                  background: ach.unlocked ? '#EBF7F1' : '#FBF7F0',
                  borderColor: ach.unlocked ? '#4EA885' : '#E6D3bd',
                }}>
                  <div style={{ fontSize: 22 }}>{ach.icon}</div>
                  <div style={{ fontWeight: 800, fontSize: 13, marginTop: 4 }}>{ach.title} {ach.unlocked ? '· 已解锁' : ''}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 3 }}>{ach.description}</div>
                  <div style={{ fontSize: 11, marginTop: 6, fontWeight: 700 }}>进度 {ach.progress} / {ach.target}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="modal-backdrop wardrobe-backdrop" onClick={onClose}>
      <section className="modal-card wardrobe-modal" role="dialog" aria-modal="true" aria-labelledby="wardrobe-title"
        onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
        <header className="wardrobe-header">
          <h2 id="wardrobe-title"><Artwork name="customize" />员工与换装</h2>
          <button type="button" className="wardrobe-close" aria-label="关闭衣橱" onClick={onClose} autoFocus>×</button>
        </header>
        <nav className="wardrobe-nav" aria-label="员工与换装分页">
          <button type="button" aria-pressed={tab === 'wardrobe'} onClick={() => setTab('wardrobe')}>名册衣橱</button>
          <button type="button" aria-pressed={tab === 'preferences'} onClick={() => setTab('preferences')}>场景偏好</button>
        </nav>

        {tab === 'wardrobe' && (
          <div className="wardrobe-layout">
            <div className="wardrobe-roster" role="group" aria-label="选择员工">
              {roster.map((item) => {
                const instance = item.boundAgentId ? activeAgents.get(item.boundAgentId) : undefined;
                const status = instance ? (instance.isDemo ? '演示中' : '会话活跃') : '待命';
                return (
                  <button key={item.id} type="button" className="wardrobe-employee"
                    aria-pressed={item.id === employee?.id} aria-label={`${item.name}，${item.roleTitle}，${status}`}
                    onClick={() => setEmployeeId(item.id)}>
                    <span className="wardrobe-avatar"><img src={getCrossPetSpriteUrl(wornBy(item), 'idle')} alt="" /></span>
                    <span className="wardrobe-employee-name">
                      <strong>{item.name}</strong>
                      <span>{DEPARTMENTS[item.department].name}</span>
                    </span>
                    <span className="wardrobe-indicator" data-state={instance ? (instance.isDemo ? 'demo' : 'live') : 'idle'} title={status} />
                  </button>
                );
              })}
            </div>

            {employee && current ? (
              <div className="wardrobe-main">
                <div className="wardrobe-profile">
                  <div className="wardrobe-portrait">
                    <img src={getCrossPetSpriteUrl(current, 'idle')} alt={`${employee.name}的当前立绘`} />
                  </div>
                  <div className="wardrobe-info">
                    <p className="wardrobe-role">{employee.roleTitle}</p>
                    <h3>{employee.name}</h3>
                    <p className="wardrobe-responsibilities">{employee.responsibilities}</p>
                    {activeAgent && <p className="wardrobe-model">{activeAgent.roleTitle} · {activeAgent.modelDisplay}</p>}
                    <button type="button" className="wardrobe-detail" onClick={() => {
                      onClose();
                      onSelectEmployee(employee.id, employee.boundAgentId);
                    }}>员工详情 <span aria-hidden="true">→</span></button>
                  </div>
                </div>

                <div className="wardrobe-closet" aria-busy={Boolean(pending)}>
                  <div className="wardrobe-closet-head">
                    <h4>角色服装</h4>
                    <select aria-label="切换全部角色服装" className="wardrobe-select" value={current}
                      disabled={Boolean(pending)} onChange={(event) => void equip(event.target.value as CrossPetCharacterId)}>
                      {CROSSPET_OUTFIT_GROUPS.map((group) => (
                        <optgroup key={group.baseId} label={group.baseName}>
                          {group.outfits.map((outfit) => <option key={outfit.id} value={outfit.id}>{outfit.fullLabel}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div className="wardrobe-outfits" role="group" aria-label="原角色服装">
                    {originalOutfits.map(outfitButton)}
                  </div>
                  {borrowedOutfits.length > 0 && (
                    <div className="wardrobe-outfits wardrobe-borrowed" role="group" aria-label="当前角色服装">
                      {borrowedOutfits.map(outfitButton)}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="wardrobe-empty">名册暂无员工</p>
            )}
          </div>
        )}

        {tab === 'preferences' && (
          <div className="wardrobe-preferences">
            <section className="wardrobe-pref-card">
              <h3>角色形象</h3>
              <div className="wardrobe-options" role="group" aria-label="角色形象">
                {avatarStyles.map(([id, label]) => (
                  <button type="button" key={id} aria-pressed={settings.avatarStyle === id}
                    onClick={() => void onUpdateSettings({ avatarStyle: id })}>{label}</button>
                ))}
              </div>
              <label className="wardrobe-setting">
                同屏角色上限
                <select className="wardrobe-select" value={settings.maxVisibleAgents}
                  onChange={(event) => void onUpdateSettings({ maxVisibleAgents: Number(event.target.value) })}>
                  {Array.from({ length: 37 }, (_, index) => index + 4).map((limit) => <option key={limit} value={limit}>{limit}</option>)}
                </select>
              </label>
            </section>
            <section className="wardrobe-pref-card">
              <h3>办公室主题</h3>
              <div className="wardrobe-options" role="group" aria-label="办公室主题">
                {themes.map(([id, label]) => (
                  <button type="button" key={id} aria-pressed={settings.officeTheme === id}
                    onClick={() => void onUpdateSettings({ officeTheme: id })}>{label}</button>
                ))}
              </div>
              <label className="wardrobe-setting">
                <input type="checkbox" checked={settings.showDecorProps}
                  onChange={(event) => void onUpdateSettings({ showDecorProps: event.target.checked })} />
                显示房间标牌
              </label>
              <label className="wardrobe-setting">
                <input type="checkbox" checked={settings.showPet}
                  onChange={(event) => void onUpdateSettings({ showPet: event.target.checked })} />
                显示 Mochi 小柴
              </label>
            </section>
          </div>
        )}
        <footer className="wardrobe-credit">CrossPet 立绘 · lokicorvus/crosspet · CC BY-NC-SA 4.0</footer>
      </section>
    </div>
  );
};
