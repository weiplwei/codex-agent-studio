import React, { useEffect, useRef, useState } from 'react';

const memories = {
  pet: ['♥','毛茸茸的朋友','摸摸巡逻中的小动物'],
  move: ['✥','空中飞人','把员工拖到另一个位置'],
  dance: ['♫','舞池之星','在小剧场再跳一支'],
  nudge: ['!','老板来啦','送摸鱼的员工回工位'],
  supervise: ['♛','亲自督促','请上司出面督促'],
  treat: ['☕','奶泡加倍','给员工延长休息'],
  pat: ['♡','温柔鼓励','摸摸员工的头'],
  party: ['☀','屋顶派对','到天台召集空闲员工'],
  cheer: ['⚑','最佳应援','去 B1 为比赛加油'],
  roll: ['☆','点名时间','用喇叭召回空闲员工'],
};
type Memory = keyof typeof memories;
const storageKey = 'codex-studio.starhouse.souvenirs.v1';
export function useSouvenirs(demo:boolean) {
  const [badges,setBadges] = useState<Memory[]>(() => {
    if (!demo) try {
      const keys = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(keys)) return Object.keys(memories).filter(key => keys.includes(key)) as Memory[];
    } catch { /* Private windows can disable storage. */ }
    return [];
  });
  useEffect(() => {
    if (!demo && badges.length) try { localStorage.setItem(storageKey, JSON.stringify(badges)); } catch { /* session only */ }
  }, [demo,badges]);
  const earn = (key:Memory) => setBadges(list => list.includes(key) ? list : [...list,key]);
  return { badges, earn };
}

export function Souvenirs({badges, demo, close}:{badges:Memory[]; demo:boolean; close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  },[]);
  return <dialog ref={ref} className="lounge-scene keepsakes" onCancel={close}
    aria-label="浮岛纪念册" onClick={e=>{if(e.target === ref.current)close();}}>
    <article>
      <header>浮岛纪念册 · {badges.length} / {Object.keys(memories).length}
        <button onClick={close} aria-label="关闭纪念册">×</button></header>
      {Object.entries(memories).map(([key,[icon,title,hint]]) =>
        <div key={key} data-earned={badges.includes(key as Memory)}>
          <b>{icon}</b><strong>{title}</strong><small>{hint}</small>
        </div>)}
      <small>{demo ? '演示中的纪念章仅在本次演示中显示' : '纪念章仅保存在这个浏览器中，和工作成就分开记录'}</small>
    </article>
  </dialog>;
}
