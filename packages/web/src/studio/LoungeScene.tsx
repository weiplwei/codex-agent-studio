import React, { useEffect, useRef, useState } from 'react';
import type { CrossPetCharacterId } from '@studio/shared';
import { getCrossPetSpriteUrl, type CrossPetPose } from './crosspet-sprites.js';
import { studioUrl } from './studio-url.js';
import { studioAudio } from './audio.js';
import type { BreakKind } from './lounge.js';
import './lounge.css';

export type LoungeChoice = 'nudge' | 'treat' | 'supervise' | 'dance' | 'pat';

const caughtScenes: Record<BreakKind, { title: string; line: string; pose: CrossPetPose }> = {
  dance: { title: '偷偷练舞', line: '就差最后一个八拍！', pose: 'hum' },
  nap: { title: '打了个盹', line: '咦，咖啡都放凉了！', pose: 'yawn' },
  coffee: { title: '喝杯拿铁', line: '最后一杯拿铁在这儿。', pose: 'drink' },
};

const reactions: Record<LoungeChoice, { title: string; line: string; pose: CrossPetPose; symbol?: string }> = {
  pat: { title: '摸头安抚', line: '嗯！这下精神多啦。', pose: 'forgiven', symbol: '♥' },
  dance: { title: '再跳一支', line: '五、六、七、八！', pose: 'hum', symbol: '♫' },
  nudge: { title: '敲打鞭策', line: '收到，这就回工位！', pose: 'dizzy', symbol: '✦' },
  supervise: { title: '上司督促', line: '收到，马上归队！', pose: 'surprised', symbol: '!' },
  treat: { title: '休息加时', line: '杯子里还剩一小口！', pose: 'happy' },
};

interface Actor {
  name: string;
  outfit: CrossPetCharacterId;
  identity?: CrossPetCharacterId;
}

interface SceneProps extends Actor {
  place?: string;
  activity?: 'garden' | 'games' | 'closet' | 'bed';
  kind: BreakKind;
  motion: boolean;
  close: (result?: LoungeChoice) => void;
  profile: () => void;
  supervisor?: Actor;
}

function ScenePicture({ actor, supervisor, choice, kind, motion, activity }: {
  activity?: SceneProps['activity'];
  actor: Actor;
  supervisor?: Actor;
  choice?: LoungeChoice;
  kind: BreakKind;
  motion: boolean;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const reaction = choice ? reactions[choice] : activity && activity !== 'bed'
    ? {pose:'surprised' as const, title:'被发现啦'} : caughtScenes[kind];
  const target = actor.identity ?? actor.outfit;
  const query = new URLSearchParams({ action: choice ?? 'catch', target, kind });
  if (supervisor) query.set('supervisor', supervisor.identity ?? supervisor.outfit);
  const clip = (!choice && activity && activity !== 'bed') || !motion || choice === 'treat' || unavailable
    ? undefined : studioUrl('/api/lounge-stickers/clip?' + query);
  const showClip = Boolean(clip && loaded);
  const cue = choice && reactions[choice].symbol;

  return <div className="break-picture" data-still={!motion} data-action={choice ?? kind}>
    {!showClip && <div className="break-cast" data-pair={Boolean(supervisor)}>
      {supervisor && <div className="break-actor break-supervisor">
        <img src={getCrossPetSpriteUrl(supervisor.outfit, 'annoyed')} alt={supervisor.name}/>
        <span>该回工位啦！</span>
      </div>}
      <div className="break-actor break-guest">
        <img src={getCrossPetSpriteUrl(actor.outfit, reaction.pose)} alt={actor.name}/>
        {cue && <span className="break-cue" aria-hidden="true">{cue}</span>}
      </div>
    </div>}
    {clip && <img className="break-clip" key={clip} hidden={!showClip} src={clip}
      alt={supervisor ? `${supervisor.name}督促${actor.name}` : `${actor.name} · ${reaction.title}`}
      onLoad={() => setLoaded(true)}
      onError={() => { setLoaded(false); setUnavailable(true); }}/>}
    {!choice && <span className="caught-stamp">抓到啦！</span>}
  </div>;
}

export function LoungeScene({ place, activity, name, outfit, identity, supervisor, kind, motion, close, profile }: SceneProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<LoungeChoice>();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const actor = { name, outfit, identity };
  const actingSupervisor = choice === 'supervise' ? supervisor : undefined;
  const outings = {
    garden: { title: '天台放风', line: '我在数云朵……嘘，别告诉总指挥！' },
    games: { title: '偷偷开了一局', line: '就差最后一分！老板帮我加个油嘛。' },
    closet: { title: '对镜试衣', line: '老板，你觉得这套好看吗？' },
    bed: { title: '躲进被窝', line: '再睡五分钟，就五分钟……' },
  };
  const reaction = choice ? reactions[choice] : activity ? outings[activity] : caughtScenes[kind];
  const title = actingSupervisor ? `${actingSupervisor.name}来督促${name}` : `${name} · ${reaction.title}`;
  const options: LoungeChoice[] = supervisor ? ['pat', 'dance', 'nudge', 'supervise'] : ['pat', 'dance', 'nudge'];
  const returnToDesk = choice === 'nudge' || choice === 'supervise';
  function choose(value: LoungeChoice) {
    setChoice(value);
    studioAudio.playTone(value === 'treat' || value === 'pat' ? 'success' : 'notify');
  }

  return <dialog ref={ref} className="lounge-scene" aria-labelledby="lounge-title"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current) close(); }}>
    <article>
      <header>
        <span>{place ?? '咖啡休息区'}</span>
        <button type="button" aria-label="关闭小剧场" onClick={() => close()}>×</button>
      </header>
      <ScenePicture key={JSON.stringify([choice, motion, kind, outfit, identity, actingSupervisor])}
        actor={actor} supervisor={actingSupervisor} choice={choice} kind={kind} motion={motion} activity={activity}/>
      <div aria-live="polite">
        <h2 id="lounge-title">{title}</h2>
        <p>“{reaction.line}”</p>
      </div>
      {choice ?
        <footer>
          <button type="button" onClick={() => setChoice(undefined)}>返回</button>
          <button type="button" className="accent" autoFocus onClick={() => close(choice)}>
            {returnToDesk ? '送回工位' : choice === 'treat' ? '继续休息' : '演出结束'}
          </button>
        </footer> :
        <footer className="break-choices">
          {options.map(option => <button type="button" key={option} onClick={() => choose(option)}>
            {reactions[option].title}
          </button>)}
          <button type="button" className="accent" onClick={() => choose('treat')}>再歇一会</button>
        </footer>}
      <div className="break-fineprint">
        <span>浮岛小剧场</span>
        {!choice && <button type="button" onClick={profile}>员工档案 ›</button>}
      </div>
    </article>
  </dialog>;
}
