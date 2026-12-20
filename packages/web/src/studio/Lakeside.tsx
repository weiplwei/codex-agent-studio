import React, { useEffect, useRef, useState } from 'react';
import type { AgentInstance, AvatarAppearance, DepartmentId, StudioSnapshot } from '@studio/shared';
import type { StudioCanvasProps } from './StudioCanvas.js';
import { getCrossPetSpriteUrl, getDepartmentCrossPet, resolveCrossPetPose } from './crosspet-sprites.js';
import { studioUrl } from './studio-url.js';
import { studioAudio } from './audio.js';
import { renderChibiCharacter } from './chibi-renderer.js';
import { createWeatherParticles, renderConfetti, renderWeather, resolveTimePhase, spawnCelebrationConfetti, type ConfettiPiece } from './atmosphere.js';
import { Icon } from '../components/Icons.js';
import { createCodexRoster } from '@studio/shared';
import { canVisit, settleBreak, startBreaks, type Guest } from './lounge.js';
import { ClubFloor, clubDropZone } from './ClubFloor.js';
import { paceSceneAnimations, runSceneFrames, useScenePace, type ScenePace } from './scene-pacing.js';
import { StudioPets } from './StudioPets.js';
import { Souvenirs, useSouvenirs } from './Souvenirs.js';
import { commander, pageSize, type Spot, dormSeats, floors, movable, nearestSeat, planStudio, roofSeats, supervisorFor, visitLength, type Floor, type Reservations } from './studio-life.js';
import { LoungeScene } from './LoungeScene.js';
import './lakeside.css';

// All positions are in the artwork's native coordinate system. The two
// lighting plates share anchors, so outfits and hit boxes stay aligned.
const W = 1536, H = 1024;
const rooms = [
  { title: '架构设计', left: 163, right: 522, top: 210, floor: 404, seat: 366 },
  { title: '总指挥室', left: 558, right: 980, top: 210, floor: 410, seat: 768 },
  { title: '情报研究', left: 1018, right: 1375, top: 210, floor: 405, seat: 1160 },
  { title: '创意设计', left: 161, right: 513, top: 450, floor: 642, seat: 365 },
  { title: '软件开发', left: 551, right: 985, top: 450, floor: 644, seat: 768 },
  { title: '文档知识', left: 1022, right: 1377, top: 450, floor: 642, seat: 1190 },
  { title: '测试与审查', left: 155, right: 499, top: 685, floor: 886, seat: 325 },
  { title: '咖啡休息区', left: 538, right: 992, top: 685, floor: 888, seat: 770 },
  { title: '运维部署', left: 1038, right: 1387, top: 685, floor: 887, seat: 1204 },
];
// Light glints follow the gems in both plates. Leave the character hit areas alone.
const jewels = [[768, 132], [85, 272], [1451, 271], [1416, 861], [108, 841], [1164, 754]];
const roomByDept: Record<DepartmentId, number> = {
  architecture: 0, hq: 1, boss_office: 1, research: 2,
  design: 3, engineering: 4, docs: 5,
  qa: 6, security_review: 6, meeting_room: 7, lounge: 7, devops: 8,
};

interface Employee {
  key: string;
  rosterId: string | null;
  agent?: AgentInstance;
  name: string;
  look: AvatarAppearance;
  room: number;
  available?: boolean;
}
function arrange(snap: StudioSnapshot) {
  const byId = new Map(snap.agents.map(a => [a.id, a]));
  const staff: Employee[] = snap.roster.map(emp => {
    const agent = byId.get(emp.boundAgentId ?? '');
    return { key: emp.id, rosterId: emp.id, agent, name: emp.name, look: emp.appearance, available: canVisit(emp),
      room: emp.id === commander ? 1 : roomByDept[agent?.department ?? emp.department] ?? 4 };
  });
  for (const agent of snap.agents) {
    if (!agent.isLive || agent.rosterEmployeeId) continue;
    const look = snap.roster.find(item => item.department === agent.department)?.appearance;
    staff.push({ key: agent.id, rosterId: null, agent, name: agent.displayName,
      look: look ?? { ...snap.roster[0].appearance, crosspetId: getDepartmentCrossPet(agent.department) },
      room: roomByDept[agent.department] ?? 4 });
  }
  // Prioritize live sessions when the user chooses a smaller staff limit.
  const prioritized = [...staff].sort((a, b) => Number(!!b.agent?.isLive) - Number(!!a.agent?.isLive));
  return prioritized.slice(0, snap.settings.maxVisibleAgents);
}

function breakPose(guest: Guest, id: string, tick: number, motion: boolean) {
  const time = tick - guest.since;
  if (guest.kind === 'nap') return id === 'claude' ? 'sleeping-2' : 'sleeping';
  if (guest.kind === 'coffee') return motion && time % 7 > 4 ? 'idle' : 'drink';
  return motion && time % 4 > 1 ? 'stretch' : 'hum';
}

function VectorPerson({ person }: { person: Employee }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 260, 300);
    ctx.save();
    ctx.scale(5, 5);
    renderChibiCharacter(ctx, { x: 26, y: 49, name: person.name, appearance: person.look,
      workState: person.agent?.workState ?? 'idle', isLiveBound: !!person.agent?.isLive,
      isSelected: false, isWalking: false, nowMs: 0, reducedMotion: true,
      isDemo: !!person.agent?.isDemo, avatarStyle: 'chibi_vector', skipOverlay: true });
    ctx.restore();
  }, [person]);
  return <canvas width={260} height={300} ref={ref}/>;
}

function Atmosphere({ snapshot, pace, motion }: { snapshot: StudioSnapshot; pace: ScenePace; motion: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pieces = useRef<ConfettiPiece[]>([]);
  const particles = useRef<ReturnType<typeof createWeatherParticles>>([]);
  const previous = useRef({ mode: snapshot.mode, trigger: snapshot.celebrationTrigger });
  const { weather } = snapshot.settings;
  useEffect(() => {
    const old = previous.current;
    previous.current = { mode: snapshot.mode, trigger: snapshot.celebrationTrigger };
    if (snapshot.mode === old.mode && snapshot.celebrationTrigger > old.trigger) {
      studioAudio.playTone('success');
      if (motion) pieces.current = spawnCelebrationConfetti(innerWidth / 2, innerHeight / 3);
    } else if (snapshot.mode !== old.mode || !motion) pieces.current = [];
  }, [snapshot.celebrationTrigger, snapshot.mode, motion]);
  useEffect(() => {
    const el = canvas.current;
    if (!el || pace === 'hidden') return;
    if (!motion || (weather === 'clear' && !pieces.current.length)) {
      if (el.width) el.width = 0;
      return;
    }
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const resize = () => {
      if (el.width === el.clientWidth && el.height === el.clientHeight) return;
      el.width = el.clientWidth;
      el.height = el.clientHeight;
      particles.current = createWeatherParticles(85, el.width, el.height);
    };
    resize();
    window.addEventListener('resize', resize);
    const stop = runSceneFrames(pace, 1000 / 30, (_, elapsed) => {
      ctx.clearRect(0, 0, el.width, el.height);
      renderWeather(ctx, weather, particles.current, el.width, el.height, elapsed / 30);
      pieces.current = renderConfetti(ctx, pieces.current, elapsed / 30);
      if (!pieces.current.length && weather === 'clear') {
        el.width = 0;
        cleanup();
      }
    });
    function cleanup() {
      stop();
      window.removeEventListener('resize', resize);
    }
    return cleanup;
  }, [weather, motion, pace, snapshot.celebrationTrigger, snapshot.mode]);
  return <canvas className="atmosphere" width={0} ref={canvas} aria-hidden/>;
}

const home = { x: 0, y: 0, zoom: 1 };
type Camera = typeof home;
const identities = new Map(createCodexRoster().map(p => [p.id, p.appearance.crosspetId]));
const actor = (person: Employee) => ({ key:person.key, name:person.name, outfit:person.look.crosspetId ?? 'claude' as const,
  identity:identities.get(person.key) });
const asVisitor = (person: Employee) => ({...actor(person), room:person.room, live:!!person.agent?.isLive, available:person.available});

export function Lakeside({ snapshot, onSelect, selected, resetCameraSeq, onOpenWardrobe }: StudioCanvasProps) {
  const { settings } = snapshot;
  const pace = useScenePace();
  const hidden = pace === 'hidden';
  const scene = useRef<HTMLDivElement>(null);
  const staff = arrange(snapshot);
  const people = staff.map(asVisitor);
  const [breaks, setBreaks] = useState(startBreaks);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [area, setArea] = useState<Floor>('main');
  const [moves, setMoves] = useState<Reservations>({});
  const [shuffle, setShuffle] = useState(0);
  const [cheer, setCheer] = useState(0);
  const [showAlbum, setShowAlbum] = useState(false);
  const {badges, earn} = useSouvenirs(snapshot.isDemo);
  const [message, setMessage] = useState('');
  const [carry, setCarry] = useState<{key:string;x:number;y:number;dizzy:boolean} | null>(null);
  const building = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [page, setPage] = useState(0);
  const lastSeats = useRef(new Map<string,Spot>());
  const {location, lounge, pins} = planStudio(people,breaks,moves,clock,lastSeats.current);
  useEffect(() => { lastSeats.current = location; }, [location]);
  const groups = rooms.map(() => [] as Employee[]);
  const occupants = (level: Floor) => staff.filter(p => location.get(p.key)?.floor === level);
  for (const person of occupants('main').sort((a,b)=>Number(b.key===commander)-Number(a.key===commander))) {
    let index = location.get(person.key)!.seat;
    if (groups[index].length >= 3 || (index === 1 && groups[index].some(p=>p.key===commander))) {
      const overflow = [4,0,2,3,5,6,8].find(i=>groups[i].length < 3) ?? -1;
      if (overflow >= 0) index = overflow;
    }
    groups[index].push(person);
  }
  const leisure = occupants(area);
  const pages = area === 'roof' || area === 'dorm' ? Math.max(1,Math.ceil(leisure.length/pageSize)) : 1;
  const activePage = Math.min(page,pages-1);
  const canMove = (key: string) => people.some(p => p.key === key && movable(p));
  const visitor = lounge.guests.find(g => g.key === inspecting);
  const caught = leisure.find(p => p.key === inspecting && canMove(p.key) && (area !== 'main' || visitor));
  const supervisorId = caught && supervisorFor(people, caught.key);
  const supervisor = staff.find(p => p.key === supervisorId);
  const captain = staff.find(p => p.key === commander);
  const away = canMove(commander) && location.get(commander);
  const destination = away && (away.floor === 'main' ? rooms[away.seat].title : floors[away.floor]);
  const movingPerson = carry && staff.find(p => p.key === carry.key && canMove(p.key));
  const validKeys = Object.keys(pins).sort().join('|');
  useEffect(() => {
    if (Object.keys(moves).length !== Object.keys(pins).length) setMoves(pins);
  }, [validKeys,moves]);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(''),2600);
    return () => window.clearTimeout(id);
  }, [message]);
  const [systemQuiet, setSystemQuiet] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  const [camera, setCamera] = useState(home);
  const [floor, setFloor] = useState(0);
  const [moving, setMoving] = useState(false);
  const drag = useRef({ id: -1, x: 0, y: 0, origin: home, moved: false, key:"", last:0, swings:0, direction:0 });
  const motion = !settings.reducedMotion && !settings.lowPerformanceMode && !systemQuiet;
  useEffect(() => {
    if (scene.current && motion) return paceSceneAnimations(scene.current, pace);
  }, [motion, pace]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemQuiet(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!caught) setInspecting(null);
  }, [caught]);
  // Keep the clock independent of frequent WebSocket snapshots. Pin a guest while the dialogue is open.
  const current = useRef(lounge);
  current.current = lounge;
  useEffect(() => {
    function resize() { setSize({ w: innerWidth, h: innerHeight }); setCamera(home); setFloor(0); }
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [resetCameraSeq]);
  useEffect(() => {
    if (hidden) return;
    const timer = window.setInterval(() => {
      setClock(Date.now());
      if (!caught && !selected && !(drag.current.id !== -1 && drag.current.key)) setBreaks({ ...current.current, tick: current.current.tick + 1 });
    }, motion ? 1000 : 2000);
    return () => window.clearInterval(timer);
  }, [hidden, motion, !!caught, !!selected]);

  const { w, h } = size;
  const compact = w < 760;
  // Fit the illustrated island intact. Additional space reveals sky, never stretched furniture.
  const usableHeight = Math.min(h - 14, Math.max(310, (h - (compact ? 155 : 143)) / .79));
  const fullWidth = Math.min(w * (compact ? 1.06 : 1), usableHeight * W / H);
  const fullHeight = fullWidth * H / W;
  const scale = fullWidth / W * camera.zoom;

  const constrain = (c: Camera) => {
    const limit = (n: number, span: number) => Math.max(-span, Math.min(n, span));
    // Leave room to pan the upper and lower floors to the middle even on tall side panels.
    const floorTravel = fullHeight * Math.min(.3 * c.zoom, .75 * (c.zoom - 1));
    return { ...c, x: limit(c.x, Math.max(0, (fullWidth * c.zoom - w) / 2)),
      y: limit(c.y, Math.max(0, floorTravel, (fullHeight * c.zoom - h) / 2)) };
  };
  const zoomAt = (factor: number, dx = 0, dy = 0) => {
    setFloor(0);
    setCamera(c => {
      const zoom = Math.min(3.4, Math.max(Math.min(1, w / fullWidth), c.zoom * factor));
      return constrain({ x: dx - (dx - c.x) * zoom / c.zoom, y: dy - (dy - c.y) * zoom / c.zoom, zoom });
    });
  };
  const chooseFloor = (n: number) => {
    const target = n === floor ? 0 : n;
    setFloor(target);
    if (!target) { setCamera(home); return; }
    const zoom = Math.min(3.4, Math.max(1.75, h * 1.6 / fullHeight));
    const y = H / 2 - [0, 802, 555, 325][target];
    setCamera(constrain({ x: 0, y: y * fullHeight / H * zoom, zoom }));
  };

  const visit = (to: Floor) => {
    setArea(to); setPage(0); setFloor(0); setCamera(home);
  };
  const call = (to: Floor) => {
    const free = people.filter(movable);
    if (!free.length) { setMessage('大家都在忙，晚点再来吧'); return; }
    const until = Date.now() + (to === 'main' ? 60_000 : visitLength);
    setMoves(Object.fromEntries(free.map(p => [p.key,{floor:to,until}])));
    setBreaks({...startBreaks(),tick:lounge.tick});
    visit(to);
    if (to === 'main') earn('roll');
    if (to === 'roof') earn('party');
    studioAudio.playTone('notify');
    setMessage('📣 ' + free.length + ' 位空闲员工' + (to === 'main' ? '回工位待命 1 分钟' : '在' + floors[to] + '集合 5 分钟'));
  };
  const release = () => {
    lastSeats.current.clear(); setMoves({}); setBreaks({...startBreaks(),tick:lounge.tick}); setMessage('大家自由活动啦');
  };
  const putDown = (key:string, clientX:number, clientY:number) => {
    const box = building.current?.getBoundingClientRect();
    if (!box || !canMove(key)) return;
    const x = (clientX - box.left) * W / box.width, y = (clientY - box.top) * H / box.height;
    const button = document.elementFromPoint(clientX,clientY)?.closest<HTMLElement>('[data-destination]');
    const to = (button?.dataset.destination as Floor | undefined) ?? area;
    let zone: string | undefined;
    if (button?.dataset.level) {
      const level = Number(button.dataset.level);
      const start = (3-level)*3;
      const seat = [start,start+1,start+2].find(i=>i!==1 && i!==7 && groups[i].length===0);
      if (seat === undefined) { setMessage(level+' 楼没有空工位了'); return; }
      zone = String(seat);
      setFloor(0); setCamera(home);
    } else if (!button) {
      if (x < 0 || x > W || y < 0 || y > H) return;
      if (to === 'main') {
        const i = rooms.findIndex(r => x >= r.left && x <= r.right && y >= r.top && y <= r.floor+25);
        if (i < 0 || i === 1 || groups[i].some(p => !canMove(p.key)) || (i !== 7 && groups[i].some(p=>p.key !== key))) {
          setMessage('拖到空房间、咖啡区或楼层按钮'); return;
        }
        if (i === 7 && Object.values(pins).filter(p=>p.floor==='main' && p.zone==='7').length >= 2) {
          setMessage('咖啡区的两个座位都预订了'); return;
        }
        zone = String(i);
      } else if (to === 'club') {
        zone = clubDropZone(x,y) ?? undefined;
        if (!zone) return;
      } else {
        zone = String(nearestSeat(to === 'roof' ? roofSeats : dormSeats,x,y));
      }
    }
    const until = Date.now() + visitLength;
    if (zone && (to === 'roof' || to === 'dorm')) setPage(0);
    setMoves(prev => {
      const next = {...prev};
      if (zone && (to === 'roof' || to === 'dorm')) {
        for (const [id,hold] of Object.entries(next)) {
          if (hold.floor === to && hold.zone === zone) next[id] = {...hold,zone:undefined};
        }
      }
      return {...next,[key]:{floor:to,zone,until}};
    });
    if (to !== area) visit(to);
    earn('move');
    setMessage(people.find(p=>p.key===key)!.name + ' · ' + floors[to] + '停留 5 分钟，接到任务即归队');
  };
  const phase = resolveTimePhase(settings.dayNightMode);
  const suffix = phase === 'night' ? '-night.png' : '.png';
  const chatTurn = lounge.tick % 24;
  const picnicChat = phase === 'night' ? ['流星！快许愿','许个长假吧'] : ['那朵云像不像猫？','像你的午饭！'];
  const imageUrl = studioUrl('/scenes/' + (area === 'main' ? 'starhouse' : area) + suffix);
  const skyUrl = studioUrl('/scenes/sky' + suffix);
  const captionSize = Math.min(28, Math.max(14, 11.5 / scale));
  return <div ref={scene} className="lake" data-area={area} data-phase={phase} data-theme={settings.officeTheme} data-motion={motion} data-pace={pace}
    data-demo={snapshot.isDemo}>
    <div className="lake-bleed" style={{ backgroundImage: 'url(' + skyUrl + ')' }}/>
    <div className="camera-area" data-moving={moving}
      onWheel={e => zoomAt(Math.exp(-e.deltaY * 0.0013), e.clientX - w / 2, e.clientY - h / 2)}
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return;
        const key = (e.target as Element).closest<HTMLElement>('[data-employee]')?.dataset.employee;
        drag.current = { id:e.pointerId, x:e.clientX, y:e.clientY, origin:camera, moved:false,
          key:key && canMove(key) ? key : '', last:e.clientX, swings:0, direction:0 };
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (e.pointerId !== d.id || !e.buttons) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < 5 && !d.moved) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        d.moved = true;
        setMoving(true);
        if (d.key) {
          const delta = e.clientX - d.last;
          if (Math.abs(delta)>22) {
            if (d.direction * delta < 0) d.swings++;
            d.direction = Math.sign(delta);
            d.last = e.clientX;
          }
          setCarry({key:d.key,x:e.clientX,y:e.clientY,dizzy:d.swings>=3});
          return;
        }
        setFloor(0);
        setCamera(constrain({ ...d.origin, x: d.origin.x + dx, y: d.origin.y + dy }));
      }}
      onPointerUp={e => {
        const d = drag.current;
        if (d.id !== e.pointerId) return;
        if (d.moved && d.key) putDown(d.key,e.clientX,e.clientY);
        d.id = -1; setMoving(false); setCarry(null);
      }}
      onPointerCancel={() => { drag.current.id = -1; setMoving(false); setCarry(null); }}
      onClickCapture={e => { if (e.detail && drag.current.moved) e.stopPropagation(); }}>
      <div ref={building} className="lake-building" style={{
        width: W, height: H, transform: `translate(${(w - W * scale) / 2 + camera.x}px,${(h - H * scale) / 2 + camera.y}px) scale(${scale})`,
      }}>
        {area === 'club' ? <ClubFloor guests={leisure.map(actor)} motion={motion} pace={pace} night={phase==='night'}
          vector={settings.avatarStyle === 'chibi_vector' ? key=><VectorPerson person={leisure.find(p=>p.key===key)!}/> : undefined}
          placements={Object.fromEntries(leisure.map(p=>[p.key,pins[p.key]?.zone ?? '']))}
          onGuest={setInspecting} shuffle={shuffle} cheer={cheer}/> :
          <img className="lake-art" alt={area === 'main' ? '星愿工作室的猫耳浮岛办公楼' : floors[area]} draggable={false} src={imageUrl}/>}
        {(area === 'roof' || area === 'dorm') && leisure.map(person => {
          const {key, name} = person;
          const anchor = location.get(key)!.seat;
          if (Math.floor(anchor / pageSize) !== activePage) return null;
          const seat = anchor % pageSize;
          const roof = area === 'roof';
          const [base,y] = (roof ? roofSeats : dormSeats)[seat];
          const t = (lounge.tick + seat * 7) % 26;
          const nap = !roof && seat < 5;
          const wander = motion && roof && !pins[key]?.zone && !carry && !caught && [1,2,3,4,5,7,8].includes(seat);
          const x = base + (wander && t >= 6 && t < 19 ? (seat % 2 ? -30 : 30) : 0);
          const walking = wander && [6,7,19,20].includes(t);
          const look = actor(person).outfit;
          const mood = roof ? (seat === 1 || seat === 6 ? (phase==='night' ? '看星星' : '看云朵')
            : seat === 3 ? '野餐' : seat === 0 ? '荡秋千' : seat === 2 || seat === 8 ? '闲聊'
            : phase==='night' ? '吹晚风' : '晒太阳') : nap ? 'Zz' : '试新衣';
          const chatting = motion && roof && leisure.length >= 2 &&
            ((seat === 0 && chatTurn >= 6 && chatTurn <= 9) || (seat === 1 && chatTurn >= 10 && chatTurn <= 13));
          const pose = nap ? (look==='claude' ? 'sleeping-2' : 'sleeping') :
            walking ? 'running' : motion && t > 21 ? 'stretch' : seat===3 ? 'drink' : seat%2 ? 'hum' : 'happy';
          return <button key={key} className="person holiday" data-employee={key} data-break={nap ? 'nap':'relax'}
            data-walk={walking} data-swing={roof && seat===0} data-bed={nap} data-carried={movingPerson?.key===key} title={name+' · '+mood+' · 点击互动，拖动换位置'}
            aria-label={name+' · '+mood} onClick={()=>setInspecting(key)}
            style={{left:x, top:y, width:174, height:nap ? 175 : 161, fontSize:captionSize,
              transform:'translate(-50%,-100%)','--delay':-seat*.55+'s','--enter':'42%'} as React.CSSProperties}>
            <span className="figure">
              {settings.avatarStyle === 'chibi_vector' ? <VectorPerson person={person}/> : <>
              <img alt="" draggable={false} src={getCrossPetSpriteUrl(look,pose)}/>
              <img alt="" draggable={false} className="startled" src={getCrossPetSpriteUrl(look,'surprised')}/></>}
            </span>
            <span className={chatting ? 'break-hint chat-bubble' : 'break-hint'}>{chatting ? picnicChat[seat] : mood}</span>
            <span className="employee-label"><b>{name}</b></span>
          </button>;
        })}
        {area === 'dorm' && <>
          <button className="dorm-door closet" onClick={onOpenWardrobe}>✧ 换装</button>
          <button className="dorm-door cabinet" onClick={()=>setShowAlbum(true)}>✦ 收藏柜 · {badges.length}</button>
        </>}
        {(area==='main' || area==='club') && motion && jewels.slice(0,area==='club' ? 5 : jewels.length).map(([left, top], i) => <i key={i} className="jewel-light" aria-hidden
          style={{ left, top, animationDelay: (-i * 1.39) + 's' }}/>)}
        {area==='main' && rooms.map((room, i) => {
          const members = groups[i];
          const spacing = (room.right - room.left) / Math.max(1, members.length);
          return <React.Fragment key={i}>
            {members.some(p=>p.agent?.isLive) && <div className="work-light" style={{left:room.left, top:room.top, width:room.right-room.left, height:room.floor-room.top+15}}/>}
            {settings.showDecorProps && <span className="room-sign" style={{ left: room.left + 6, top: room.top + 6,
              fontSize: Math.min(24, captionSize - 1) }}>{room.title}</span>}
            {i === 1 && !members.length && captain && away && <button className="captain-note"
              style={{fontSize:captionSize}} title={'去' + destination + '找' + captain.name}
              onClick={() => {
                visit(away.floor);
                if (away.floor === 'roof' || away.floor === 'dorm') setPage(Math.floor(away.seat/pageSize));
                if (away.floor === 'main' && away.seat === 7) setInspecting(commander);
              }}>{captain.name} 在{destination} ›</button>}
            {members.map((person, index) => {
              const { agent, look, name, key } = person;
              const guest = lounge.guests.find(g => g.key === key);
              const live = !!agent?.isLive;
              const state = agent?.workState ?? (person.available ? 'idle' : 'unknown');
              const id = look.crosspetId ?? 'claude';
              const phaseOffset = i * 5 + index * 9;
              const step = (lounge.tick + phaseOffset) % 24;
              const solo = members.length === 1;
              const seatX = solo ? room.seat
                : room.left + (index + 0.5) * spacing;
              const hq = i === 1 && solo && !guest;
              const strolling = !guest && motion && !!person.available && !hq && !selected;
              const leaving = strolling && step >= 5 && step < 15;
              const walking = strolling && (step === 5 || step === 6 || step === 15 || step === 16);
              const distance = solo ? (seatX > (room.left + room.right) / 2 ? -75 : 72)
                : Math.min(32, Math.max(0, (spacing - 132) / 2)) * (index % 2 ? -1 : 1);
              const x = guest ? [628, 901][guest.seat] : seatX + (leaving ? distance : 0);
              const y = guest ? [882, 891][guest.seat] : hq ? 380 :
                room.floor - (solo ? 0 : index % 2 ? -2 : 4) + (leaving ? 4 : 0);
              const height = guest ? 125 : hq ? 140 : Math.min(live ? 136 : 126, spacing * .91);
              const pose = guest ? breakPose(guest, id, lounge.tick, motion) :
                strolling && step === 12 ? 'stretch' : strolling && step === 21 ? 'yawn' :
                resolveCrossPetPose(state, walking, live, clock, !motion, id, phaseOffset * 851);
              const tag = agent?.stateLabel ?? (person.available ? '待命' : '状态未知');
              const hint = guest ? '待命 · 点击抓摸鱼' : agent ? agent.modelDisplay + ' · ' + tag : tag;
              const label = guest ? name + ' · 抓摸鱼' : name + ' · ' + tag;
              const returned = (lounge.cooldown[key] ?? 0) > lounge.tick + 57;
              return <button className="person" data-employee={key} data-carried={movingPerson?.key===key} key={key + (guest ? ':lounge' : ':office')} data-live={live} data-desk={hq}
                data-walk={walking} data-break={guest?.kind} data-back={returned && person.available}
                aria-label={label} title={name + ' · ' + hint}
                style={{
                  left: x, top: y, width: height * 1.13, height, fontSize: captionSize,
                  transform: 'translate(-50%, -100%)',
                  '--delay': -phaseOffset * .39 + 's', '--enter': guest?.seat === 0 ? '-65%' : '65%',
                } as React.CSSProperties}
                onClick={() => {
                  studioAudio.playTone('click');
                  if (guest) setInspecting(key);
                  else onSelect({ rosterId: person.rosterId, agentId: agent?.id ?? null });
                }}>
                <span className="figure">
                  {settings.avatarStyle === 'chibi_vector' ? <VectorPerson person={person}/> : <>
                    <img draggable={false} alt="" src={getCrossPetSpriteUrl(id, pose)}
                      onError={e => { if (pose !== 'idle') e.currentTarget.src = getCrossPetSpriteUrl(id, 'idle'); }}/>
                    {guest && <img className="startled" draggable={false} alt="" src={getCrossPetSpriteUrl(id, 'surprised')}/>}
                  </>}
                </span>
                {guest && <span aria-hidden className="break-hint">{guest.kind === 'dance' ? '♫' : guest.kind === 'nap' ? 'Zz' : '☕'}<b>抓摸鱼</b></span>}
                <span className="employee-label" data-dense={!guest && spacing < 192}>
                  {live && <i/>}<b>{name}</b>{!guest && <span>{tag}</span>}
                </span>
              </button>;
            })}
          </React.Fragment>;
        })}
        {settings.showPet && <StudioPets floor={area} night={phase==='night'} motion={motion} onPet={()=>earn('pet')}/>}
      </div>
    </div>
    <Atmosphere snapshot={snapshot} pace={pace} motion={motion}/>
    {caught && <LoungeScene {...actor(caught)} place={area==='main' ? '咖啡休息区' : floors[area]}
      activity={area==='roof' ? 'garden' : area==='club' ? 'games' : area==='dorm' ?
        location.get(caught.key)!.seat % pageSize < 5 ? 'bed' : 'closet' : undefined}
      kind={visitor?.kind ?? (area==='dorm' ? 'nap' : area==='club' ? 'dance':'coffee')}
      supervisor={supervisor ? actor(supervisor) : undefined} motion={motion && settings.avatarStyle !== 'chibi_vector'}
      close={choice => {
        if (choice) {
          earn(choice);
          if (choice==='nudge' || choice==='supervise') {
            setBreaks(settleBreak(lounge,caught.key,'nudge'));
            setMoves(prev=>{const next={...prev}; delete next[caught.key]; return next;});
            setMessage(caught.name+' 回工位待命啦');
            visit('main');
          } else if (choice==='treat') {
            setBreaks(settleBreak(lounge,caught.key,'treat'));
            if (!visitor || pins[caught.key]) {
              const until = Math.max(Date.now()+37_000,pins[caught.key]?.until ?? 0)+20_000;
              setMoves(prev=>({...prev,[caught.key]:{...prev[caught.key],floor:area,until}}));
            }
          }
        }
        setInspecting(null);
      }}
      profile={() => {
        setInspecting(null);
        onSelect({ rosterId: caught.rosterId, agentId: null });
      }}/>}
    {showAlbum && <Souvenirs badges={badges} demo={snapshot.isDemo} close={()=>setShowAlbum(false)}/>}
    {movingPerson && carry && <div className="carry-ghost" style={{left:carry.x,top:carry.y}}>
      {settings.avatarStyle === 'chibi_vector' ? <VectorPerson person={movingPerson}/> :
      <img alt="" src={getCrossPetSpriteUrl(actor(movingPerson).outfit,carry.dizzy ? 'dizzy' : 'surprised')}/>}
      <span>{carry.dizzy ? '晕啦，慢一点！' : '拖到楼层按钮或房间'}</span>
    </div>}
    <nav className="hud-glass floor-nav" aria-label="楼层视角" data-carry={!!movingPerson}>
      {(['roof','main','club','dorm'] as const).map(to=><React.Fragment key={to}>
        <button data-destination={to} aria-pressed={area===to && !floor} title={floors[to]+' · 可拖入空闲员工'}
          aria-label={floors[to]+'，'+occupants(to).length+'人'} onClick={()=>visit(to)}>
          {to==='main'? <Icon name="office"/>: to==='roof'?'天台':to==='club'?'B1':'B2'}
          <small>{to==='main'?'主楼':to==='roof'?'花园':to==='club'?'会所':'宿舍'}</small>
          <b>{occupants(to).length}</b>
        </button>
        {to==='main' && area==='main' && [3,2,1].map(n=><button key={n} data-destination="main" data-level={n}
          title={n+' 楼 · 拖入空闲员工安排空工位'} aria-pressed={floor===n}
          onClick={()=>chooseFloor(n)}>{n}F</button>)}
      </React.Fragment>)}
    </nav>
    <div className="hud-glass life-actions">
      {pages > 1 && <button onClick={()=>setPage((activePage+1)%pages)}>换页 {activePage+1}/{pages}</button>}
      <button onClick={()=>call(area)} title="只召集空闲员工，真实任务优先">
        <Icon name="sound" size={16}/>{area==='main'?'点名归位':area==='roof'?'天台集合':area==='club'?'一起来玩':'集体午休'}</button>
      {area==='club' && <>
        <button disabled={!leisure.length} onClick={()=>{
          setMoves(prev=>Object.fromEntries(Object.entries(prev).map(([id,hold])=>[id,hold.floor==='club'?{...hold,zone:undefined}:hold])));
          setShuffle(n=>n+1);
        }}>换对手</button>
        <button disabled={!leisure.length} onClick={()=>{setCheer(n=>n+1);earn('cheer');}}>加油</button></>}
      {Object.keys(pins).length>0 && <button onClick={release}>自由活动</button>}
    </div>
    {message && <div className="life-message" role="status">{message}</div>}
    <div className="hud-glass zoom-buttons">
      <button onClick={() => zoomAt(0.8)} aria-label="缩小"><Icon name="minus" size={16}/></button>
      <button aria-label="恢复缩放" onClick={() => { setFloor(0); setCamera(home); }}>{Math.round(camera.zoom * 100)}%</button>
      <button onClick={() => zoomAt(1.25)} aria-label="放大"><Icon name="plus" size={16}/></button>
    </div>
  </div>;
}
