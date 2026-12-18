import React from 'react';
import { Artwork, Icon } from './Icons.js';

export type ActiveModal = 'boss' | 'monitor' | 'customize' | 'achievements' | null;

interface BottomDockProps {
  activeModal: ActiveModal;
  attentionCount: number;
  isDemo: boolean;
  onOpenModal: (m: ActiveModal) => void;
  onResetCamera: () => void;
  onTriggerDemo?: (kind: 'approval' | 'error' | 'celebration') => void;
}

const items = [
  ['boss', '任务板'], ['monitor', '项目监控'], ['customize', '员工与换装'], ['achievements', '成就'],
] as const;

export const BottomDock: React.FC<BottomDockProps> = ({
  activeModal, attentionCount, isDemo, onOpenModal, onResetCamera, onTriggerDemo,
}) => (
  <>
    <nav className="hud-glass hud-bottom" aria-label="工作室快捷栏">
      {items.map(([key, text]) => (
        <button key={key} aria-pressed={activeModal === key} onClick={() => onOpenModal(activeModal === key ? null : key)}>
          <Artwork name={key} />{text}
          {key === 'monitor' && attentionCount > 0 && <b>{attentionCount}</b>}
        </button>
      ))}
      <span className="hud-rule"/>
      <button className="reset-btn" title="居中视角" aria-label="居中视角" onClick={onResetCamera}><Icon name="fit" size={20}/></button>
    </nav>
    {isDemo && <aside className="demo-controls hud-glass">
      <strong>演示模式</strong>
      <button onClick={() => onTriggerDemo?.('approval')}>模拟提问</button>
      <button onClick={() => onTriggerDemo?.('celebration')}>模拟交付</button>
    </aside>}
  </>
);
