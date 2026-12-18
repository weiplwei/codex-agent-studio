import type { CrossPetPose } from './crosspet-sprites.js';

export type ClubRoomId = 'b1-esports' | 'b1-pingpong' | 'b1-billiards' | 'b1-gym';

// The artwork, drag targets, actor feet and effects all use the same 1536 × 1024 plane.
export const PING_TABLE = { left: 907, right: 1250, surface: 419, contact: 402, net: 1079 };
export const POOL_TABLE = { leftPocket: 377, rightPocket: 590, pocketY: 749, felt: 760 };

interface ClubActorMotion {
  poseOverride: CrossPetPose | 'redhot' | 'proud';
  offsetX: number;
  offsetY: number;
  tiltRad: number;
  scaleX: number;
  scaleY: number;
  spriteHeight: number;
  hideShadow?: boolean;
  seatedClipY?: number;
}

export interface ClubRoomDef {
  id: ClubRoomId;
  icon: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  accent: string;
  slots: [
    { x: number; y: number; facingLeft: boolean },
    { x: number; y: number; facingLeft: boolean },
    { x: number; y: number; facingLeft: boolean },
  ];
}

export const CLUB_ROOMS: ClubRoomDef[] = [
  {
    id: 'b1-esports', icon: '🎮', label: '电竞开黑房',
    x: 163, y: 211, w: 585, h: 330, accent: '#7C6CE0',
    slots: [
      { x: 337, y: 452, facingLeft: true },
      { x: 622, y: 452, facingLeft: false },
      { x: 478, y: 503, facingLeft: false },
    ],
  },
  {
    id: 'b1-pingpong', icon: '🏓', label: '乒乓球对战室',
    x: 790, y: 211, w: 588, h: 330, accent: '#CA654D',
    slots: [
      { x: 866, y: 484, facingLeft: false },
      { x: 1291, y: 484, facingLeft: true },
      { x: 1077, y: 504, facingLeft: false },
    ],
  },
  {
    id: 'b1-billiards', icon: '🎱', label: '星空台球厅',
    x: 163, y: 571, w: 585, h: 337, accent: '#32877E',
    slots: [
      { x: 287, y: 831, facingLeft: false },
      { x: 674, y: 831, facingLeft: true },
      { x: 479, y: 882, facingLeft: false },
    ],
  },
  {
    id: 'b1-gym', icon: '🏋️', label: '元气健身房',
    x: 790, y: 571, w: 588, h: 337, accent: '#B24F79',
    slots: [
      { x: 918, y: 793, facingLeft: false },
      { x: 1234, y: 793, facingLeft: true },
      { x: 1076, y: 834, facingLeft: false },
    ],
  },
];

export interface ClubRoomMatch {
  roomId: ClubRoomId;
  leftKey: string | null;
  rightKey: string | null;
  extraKeys: string[];
  leftScore: number;
  rightScore: number;
  nextPointAt: number;
  burstText: string | null;
  burstUntil: number;
  cheerSide: 'left' | 'right' | null;
}

export interface ClubMatchState {
  rooms: Record<ClubRoomId, ClubRoomMatch>;
  shuffleSeed: number;
  lastParticipantSig: string;
}

export interface ClubParticipantInput {
  key: string;
  name: string;
  wantLounge: boolean;
}

export function createClubState(nowMs = Date.now()): ClubMatchState {
  const mk = (roomId: ClubRoomId, offsetMs: number): ClubRoomMatch => ({
    roomId,
    leftKey: null,
    rightKey: null,
    extraKeys: [],
    leftScore: 0,
    rightScore: 0,
    nextPointAt: nowMs + offsetMs,
    burstText: null,
    burstUntil: 0,
    cheerSide: null,
  });
  return {
    rooms: {
      'b1-esports': mk('b1-esports', 4200),
      'b1-pingpong': mk('b1-pingpong', 5100),
      'b1-billiards': mk('b1-billiards', 6000),
      'b1-gym': mk('b1-gym', 4800),
    },
    shuffleSeed: 0,
    lastParticipantSig: '',
  };
}

export function getClubRoomById(roomId: string): ClubRoomDef | undefined {
  return CLUB_ROOMS.find((r) => r.id === roomId);
}

export function hitTestClubRoom(worldX: number, worldY: number): ClubRoomDef | null {
  for (const r of CLUB_ROOMS) {
    if (worldX >= r.x && worldX <= r.x + r.w && worldY >= r.y && worldY <= r.y + r.h) {
      return r;
    }
  }
  return null;
}

export function clubDropZone(x: number, y: number): ClubRoomId | null {
  return hitTestClubRoom(x, y)?.id ?? null;
}

/**
 * Assigns ONLY genuinely idle employees into the 4 B1 recreation rooms (2-3 per room, zero live agents).
 */
export function syncClubParticipants(
  state: ClubMatchState,
  actors: ClubParticipantInput[],
  manualRoomOverrides: Map<string, ClubRoomId>,
  nowMs: number,
): void {
  const idle = actors.filter((a) => a.wantLounge);
  const overrideParts = idle
    .map((a) => [a.key, manualRoomOverrides.get(a.key)]);
  const sig = `${state.shuffleSeed}|${JSON.stringify(overrideParts)}`;
  if (sig === state.lastParticipantSig) return;
  state.lastParticipantSig = sig;

  const prevLeftRight = new Map<ClubRoomId, { left: string | null; right: string | null }>();
  for (const r of CLUB_ROOMS) {
    prevLeftRight.set(r.id, { left: state.rooms[r.id].leftKey, right: state.rooms[r.id].rightKey });
    state.rooms[r.id].leftKey = null;
    state.rooms[r.id].rightKey = null;
    state.rooms[r.id].extraKeys = [];
  }

  const assigned = new Set<string>();
  const placeInRoom = (roomId: ClubRoomId, key: string) => {
    const rm = state.rooms[roomId];
    if (!rm.leftKey) rm.leftKey = key;
    else if (!rm.rightKey) rm.rightKey = key;
    else rm.extraKeys.push(key);
    assigned.add(key);
  };

  // Place manually assigned employees before filling open player slots.
  for (const actor of idle) {
    const roomId = manualRoomOverrides.get(actor.key);
    if (roomId) placeInRoom(roomId, actor.key);
  }
  // 2. Enforce strict 2-player pairing for BOTH b1-pingpong AND b1-esports (never 1 solo auto-assigned player!),
  // while b1-billiards and b1-gym naturally support 1, 2, or 3+ players.
  const remaining = idle.filter((a) => !assigned.has(a.key));
  const n = remaining.length;
  const shift = n > 0 ? ((state.shuffleSeed % n) + n) % n : 0;
  const pool = [...remaining.slice(shift), ...remaining.slice(0, shift)];

  const countOf = (rid: ClubRoomId) => {
    const rm = state.rooms[rid];
    return (rm.leftKey ? 1 : 0) + (rm.rightKey ? 1 : 0) + rm.extraKeys.length;
  };

  const pairBase: ClubRoomId[] = ['b1-pingpong', 'b1-esports'];
  const pShift = ((state.shuffleSeed % pairBase.length) + pairBase.length) % pairBase.length;
  const pairOrder = [...pairBase.slice(pShift), ...pairBase.slice(0, pShift)];

  const soloBase: ClubRoomId[] = ['b1-billiards', 'b1-gym'];
  const sShift = ((state.shuffleSeed % soloBase.length) + soloBase.length) % soloBase.length;
  const soloOkOrder = [...soloBase.slice(sShift), ...soloBase.slice(0, sShift)];

  // Auto-pair any manually-dropped solo ping-pong / esports player whenever a peer is available
  for (const prid of pairOrder) {
    if (countOf(prid) === 1 && pool.length >= 1) {
      placeInRoom(prid, pool.shift()!.key);
    }
  }

  // Open first 2-player arena ONLY as a 2-player 1v1 pair
  if (countOf(pairOrder[0]) === 0 && pool.length >= 2) {
    if (!(idle.length === 2 && state.shuffleSeed % 3 === 2)) {
      placeInRoom(pairOrder[0], pool.shift()!.key);
      placeInRoom(pairOrder[0], pool.shift()!.key);
    }
  }

  // Open second 2-player arena ONLY as a 2-player 1v1 pair
  if (countOf(pairOrder[1]) === 0 && pool.length >= 2) {
    if (idle.length >= 5 || (idle.length === 4 && state.shuffleSeed % 2 === 0)) {
      placeInRoom(pairOrder[1], pool.shift()!.key);
      placeInRoom(pairOrder[1], pool.shift()!.key);
    }
  }

  // Fill solo-friendly rooms first, then pair them up, then route 9th+ overflow to yoga-mat / spectators
  const overflowOrder: ClubRoomId[] = ['b1-gym', ...pairOrder, 'b1-billiards'];
  for (const a of pool) {
    let target: ClubRoomId | null = soloOkOrder.find((rid) => countOf(rid) === 0) ?? null;
    if (!target) {
      target = soloOkOrder.find((rid) => countOf(rid) < 2) ?? null;
    }
    if (!target) {
      let bestCount = 99;
      for (const rid of overflowOrder) {
        const cnt = countOf(rid);
        if (cnt < bestCount) {
          bestCount = cnt;
          target = rid;
        }
      }
    }
    if (target) placeInRoom(target, a.key);
  }

  // Reset scores cleanly only when a room's duo changes
  for (const r of CLUB_ROOMS) {
    const rm = state.rooms[r.id];
    const prev = prevLeftRight.get(r.id);
    if (prev && (prev.left !== rm.leftKey || prev.right !== rm.rightKey)) {
      rm.leftScore = 0;
      rm.rightScore = 0;
      rm.burstText = null;
      rm.cheerSide = null;
      rm.nextPointAt = nowMs + 4200 + Math.random() * 2400;
    }
  }
}

export function getClubActorPlacement(
  state: ClubMatchState,
  actorKey: string,
): {
  roomId: ClubRoomId;
  x: number;
  y: number;
  facingLeft: boolean;
  duelBadge: string | null;
} | null {
  for (const roomDef of CLUB_ROOMS) {
    const rm = state.rooms[roomDef.id];
    const isDuelRoom = roomDef.id === 'b1-pingpong' || roomDef.id === 'b1-esports';
    const isSoloFallback = isDuelRoom && !(rm.leftKey && rm.rightKey);
    if (rm.leftKey === actorKey) {
      const s = roomDef.slots[0];
      const badge = isSoloFallback
        ? roomDef.id === 'b1-pingpong'
          ? '🏓 颠球练习'
          : '🎮 单人排位'
        : roomDef.id === 'b1-gym'
          ? `🏃 ${rm.leftScore}组`
          : `${roomDef.icon} ${rm.leftScore}分`;
      return { roomId: roomDef.id, x: s.x, y: s.y, facingLeft: s.facingLeft, duelBadge: badge };
    }
    if (rm.rightKey === actorKey) {
      const s = roomDef.slots[1];
      const badge = isSoloFallback
        ? roomDef.id === 'b1-pingpong'
          ? '🏓 颠球练习'
          : '🎮 单人排位'
        : roomDef.id === 'b1-gym'
          ? `🏃 ${rm.rightScore}组`
          : `${roomDef.icon} ${rm.rightScore}分`;
      return { roomId: roomDef.id, x: s.x, y: s.y, facingLeft: s.facingLeft, duelBadge: badge };
    }
    const extraIdx = rm.extraKeys.indexOf(actorKey);
    if (extraIdx >= 0) {
      const base = roomDef.slots[2];
      const column = extraIdx % 5;
      const row = Math.floor(extraIdx / 5);
      const staggerX = (column % 2 ? -1 : 1) * Math.ceil(column / 2) * 52;
      return {
        roomId: roomDef.id,
        x: base.x + staggerX,
        y: base.y - row * 58,
        facingLeft: base.facingLeft,
        duelBadge: roomDef.id === 'b1-gym' ? '💪 撸铁中' : '🍿 围观助威',
      };
    }
  }
  return null;
}

export function tickClubMatches(state: ClubMatchState, nowMs: number): boolean {
  let changed = false;
  for (const def of CLUB_ROOMS) {
    const rm = state.rooms[def.id];
    if (rm.burstText && nowMs >= rm.burstUntil) {
      changed = true;
      rm.burstText = null;
      rm.cheerSide = null;
    }
    if (!rm.leftKey && !rm.rightKey) continue;
    if ((def.id === 'b1-pingpong' || def.id === 'b1-esports') && !(rm.leftKey && rm.rightKey)) continue;
    if (nowMs < rm.nextPointAt) continue;

    changed = true;
    rm.nextPointAt = nowMs + 4500 + Math.random() * 2500;
    const scoreLeft = !rm.rightKey ? true : Math.random() < 0.52;
    if (scoreLeft) rm.leftScore += 1;
    else rm.rightScore += 1;

    const maxPts = def.id === 'b1-pingpong' ? 11 : def.id === 'b1-gym' ? 12 : 5;
    if (rm.leftScore >= maxPts || rm.rightScore >= maxPts) {
      rm.burstText =
        def.id === 'b1-pingpong'
          ? '🏆 一局决胜！绝杀扣球'
          : def.id === 'b1-esports'
            ? '🏆 VICTORY 水晶推平！'
            : def.id === 'b1-billiards'
              ? '🎱 一杆清台胜利！'
              : '🏅 今日卡路里达标！';
      rm.burstUntil = nowMs + 2800;
      rm.cheerSide = null;
      rm.leftScore = 0;
      rm.rightScore = 0;
    }
  }
  return changed;
}

export function triggerClubCheer(
  state: ClubMatchState,
  targetKeyOrRoomId: string | undefined,
  nameByKey: Map<string, string>,
  nowMs: number,
): { message: string; winnerKey: string | null } {
  let chosenRoom: ClubRoomMatch | null = null;
  let side: 'left' | 'right' = 'left';

  if (targetKeyOrRoomId && getClubRoomById(targetKeyOrRoomId)) {
    chosenRoom = state.rooms[targetKeyOrRoomId as ClubRoomId];
    if (!chosenRoom.leftKey && !chosenRoom.rightKey) chosenRoom = null;
    else side = Math.random() < 0.5 || !chosenRoom.rightKey ? 'left' : 'right';
  } else if (targetKeyOrRoomId) {
    for (const def of CLUB_ROOMS) {
      const rm = state.rooms[def.id];
      if (rm.leftKey === targetKeyOrRoomId) {
        chosenRoom = rm;
        side = 'left';
        break;
      }
      if (rm.rightKey === targetKeyOrRoomId) {
        chosenRoom = rm;
        side = 'right';
        break;
      }
      if (rm.extraKeys.includes(targetKeyOrRoomId)) {
        chosenRoom = rm;
        side = 'left';
        break;
      }
    }
  }

  if (!chosenRoom) {
    const active = CLUB_ROOMS.map((r) => state.rooms[r.id]).filter((rm) => rm.leftKey || rm.rightKey);
    if (active.length === 0) {
      return {
        message: '🌙 B1 会所现在没有待命员工',
        winnerKey: null,
      };
    }
    chosenRoom = active[Math.floor(Math.random() * active.length)];
    side = chosenRoom.rightKey && Math.random() < 0.5 ? 'right' : 'left';
  }

  const def = getClubRoomById(chosenRoom.roomId)!;
  const playerKey = side === 'left' ? chosenRoom.leftKey : chosenRoom.rightKey;
  const playerName = (playerKey && nameByKey.get(playerKey)) || def.label;

  if ((def.id === 'b1-pingpong' || def.id === 'b1-esports') && !(chosenRoom.leftKey && chosenRoom.rightKey)) {
    const soloMsg =
      def.id === 'b1-pingpong'
        ? `🏓 老板加油！${playerName} 颠球连击超稳！`
        : `🎮 老板应援！${playerName} 单排上分势不可挡！`;
    chosenRoom.burstText = soloMsg;
    chosenRoom.burstUntil = nowMs + 2800;
    chosenRoom.cheerSide = side;
    return { message: soloMsg, winnerKey: playerKey };
  }

  if (side === 'left') chosenRoom.leftScore += 2;
  else chosenRoom.rightScore += 2;

  const lines: Record<ClubRoomId, string> = {
    'b1-esports': `⚡ 老板应援！${playerName} 极限操作 +2 分！`,
    'b1-pingpong': `🔥 老板加油！${playerName} 暴扣绝杀 +2 分！`,
    'b1-billiards': `🎱 老板神助攻！${playerName} 一杆双响 +2 分！`,
    'b1-gym': `💪 老板投喂蛋白粉！${playerName} 活力爆表 +2 组！`,
  };

  chosenRoom.burstText = lines[def.id];
  chosenRoom.burstUntil = nowMs + 2800;
  chosenRoom.cheerSide = side;

  return { message: lines[def.id], winnerKey: playerKey };
}

export function triggerClubRematch(
  state: ClubMatchState,
  actors: ClubParticipantInput[],
  manualRoomOverrides: Map<string, ClubRoomId>,
  nowMs: number,
): { message: string } {
  state.shuffleSeed += 1;
  syncClubParticipants(state, actors, manualRoomOverrides, nowMs);
  for (const def of CLUB_ROOMS) {
    const room = state.rooms[def.id];
    room.leftScore = 0;
    room.rightScore = 0;
    room.cheerSide = null;
    room.burstText = null;
    room.nextPointAt = nowMs + 4200 + Math.random() * 2400;
  }
  return { message: '🎲 潮玩会所已重新分组，电竞/乒乓/台球/健身新一轮开局！' };
}

export function getPingPongRallyState(nowMs: number, reducedMotion = false) {
  const halfCycle = 1350;
  const fullCycle = halfCycle * 2;
  const t = reducedMotion ? 900 : nowMs % fullCycle;
  const dir: 1 | -1 = t < halfCycle ? 1 : -1;
  const u = (t % halfCycle) / halfCycle;
  const { left, right, surface, contact, net } = PING_TABLE;
  const startX = dir === 1 ? left : right;
  const endX = dir === 1 ? right : left;
  const bounceX = net + dir * 89;
  const bounceU = 0.7;
  const position = (progress: number) => {
    const rising = progress > bounceU;
    const s = rising ? (progress - bounceU) / (1 - bounceU) : progress / bounceU;
    const x = rising ? bounceX + (endX - bounceX) * s : startX + (bounceX - startX) * s;
    const y = contact + (surface - 5 - contact) * (rising ? 1-s : s)
      - Math.sin(s * Math.PI) * (rising ? 21 : 55);
    return {x,y};
  };
  const {x:bx,y:by} = position(u);
  const trail = [0.04, 0.08].map(lag => position(Math.max(0,u-lag)));

  // Left swings when ball approaches left (dir===-1 && u>0.74) or just left (dir===1 && u<0.18)
  const leftSwing =
    dir === -1 && u > 0.74
      ? (u - 0.74) / 0.26
      : dir === 1 && u < 0.18
        ? 1 - u / 0.18
        : 0;
  const rightSwing =
    dir === 1 && u > 0.74
      ? (u - 0.74) / 0.26
      : dir === -1 && u < 0.18
        ? 1 - u / 0.18
        : 0;

  return {
    dir,
    u,
    bx,
    by,
    bounceX,
    isBounceFlash: u >= 0.67 && u <= 0.84,
    leftSwing,
    rightSwing,
    trail,
  };
}

export function getBilliardsShotState(
  nowMs: number,
  hasLeft: boolean,
  hasRight: boolean,
  reducedMotion = false,
) {
  const cycleMs = 4200;
  const cycleIndex = reducedMotion ? 0 : Math.floor(nowMs / cycleMs);
  const shooterSide: 'left' | 'right' =
    hasLeft && hasRight ? (cycleIndex % 2 === 0 ? 'left' : 'right') : hasRight ? 'right' : 'left';
  const p = reducedMotion ? 0.35 : (nowMs % cycleMs) / cycleMs;

  const isAim = p < 0.44;
  const isThrust = p >= 0.44 && p < 0.60;
  const isCarom = p >= 0.60 && p < 0.90;
  const isCelebrate = p >= 0.90;

  const cueStartX = shooterSide === 'left' ? 411 : 555;
  const objStartX = shooterSide === 'left' ? 503 : 463;
  const objHitX = objStartX + (shooterSide === 'left' ? -9 : 9);
  const pocketX = shooterSide === 'left' ? POOL_TABLE.rightPocket : POOL_TABLE.leftPocket;
  const { pocketY, felt: feltY } = POOL_TABLE;

  let cueBallX = cueStartX;
  const cueBallY = feltY;
  let objBallX = objStartX;
  let objBallY = feltY;
  let objRadius = 4.6;
  let cueStickPull = 0;

  if (isAim) {
    cueStickPull = Math.sin(p * Math.PI * 6) * 3;
  } else if (isThrust) {
    const tp = (p - 0.44) / 0.16;
    cueStickPull = tp < 0.55 ? (tp / 0.55) * 14 : (1 - (tp - 0.55) / 0.45) * 14 - 4;
  } else if (isCarom) {
    const cp = (p - 0.60) / 0.30;
    const hitT = Math.min(1, cp / 0.38);
    cueBallX = cueStartX + (objHitX - cueStartX) * hitT;
    if (cp >= 0.38) {
      const sp = (cp - 0.38) / 0.62;
      objBallX = objStartX + (pocketX - objStartX) * sp;
      objBallY = feltY + (pocketY - feltY) * sp;
      objRadius = sp > 0.8 ? Math.max(0.5, 4.6 * (1 - (sp - 0.8) / 0.2)) : 4.6;
    }
  } else {
    cueBallX = objHitX;
    objBallX = pocketX;
    objBallY = pocketY;
    objRadius = 0;
  }

  return {
    shooterSide,
    p,
    isAim,
    isThrust,
    isCarom,
    isCelebrate,
    cueStartX,
    cueBallX,
    cueBallY,
    objBallX,
    objBallY,
    objRadius,
    cueStickPull,
    isImpactFlash: isCarom && p >= 0.69 && p <= 0.76,
  };
}

/** Computes synchronized CrossPet pose & body transforms (sit/lunge/aim/jog/curl) for B1 players. */
export function computeClubActorMotion(
  state: ClubMatchState,
  actorKey: string,
  nowMs: number,
  reducedMotion: boolean,
): ClubActorMotion | null {
  for (const def of CLUB_ROOMS) {
    const rm = state.rooms[def.id];
    const isLeft = rm.leftKey === actorKey;
    const isRight = rm.rightKey === actorKey;
    const isExtra = rm.extraKeys.includes(actorKey);
    if (!isLeft && !isRight && !isExtra) continue;

    const inBurst = Boolean(rm.burstText);

    if (def.id === 'b1-esports') {
      if (isLeft || isRight) {
        const jiggle = reducedMotion ? 0 : Math.sin(nowMs * 0.028 + (isLeft ? 0 : 1.7)) * 1.2;
        const cycle = Math.floor(nowMs / 3200) % 3;
        return {
          poseOverride: inBurst ? 'redhot' : cycle === 0 ? 'running' : cycle === 1 ? 'hum' : 'proud',
          offsetX: 0,
          offsetY: jiggle,
          tiltRad: isLeft ? -0.07 : 0.07,
          scaleX: 1,
          scaleY: 1,
          hideShadow: true,
          seatedClipY: 447,
          spriteHeight: 119,
        };
      }
      return {
        poseOverride: inBurst ? 'happy' : 'delegating',
        offsetX: 0,
        offsetY: reducedMotion ? 0 : -Math.abs(Math.sin(nowMs * 0.008)) * 3,
        tiltRad: 0,
        scaleX: 1,
        scaleY: 1,
        spriteHeight: 119,
      };
    }

    if (def.id === 'b1-pingpong') {
      if (isLeft || isRight) {
        const hasPair = Boolean(rm.leftKey && rm.rightKey);
        if (!hasPair) {
          return {
            poseOverride: inBurst ? 'proud' : 'hum',
            offsetX: 0,
            offsetY: reducedMotion ? 0 : -Math.abs(Math.sin(nowMs * 0.008)) * 2,
            tiltRad: 0,
            scaleX: 1,
            scaleY: 1,
            spriteHeight: 127,
          };
        }
        const rally = getPingPongRallyState(nowMs, reducedMotion);
        const swing = isLeft ? rally.leftSwing : rally.rightSwing;
        const sway = reducedMotion ? 0 : Math.sin(nowMs * 0.008 + (isLeft ? 0 : 2)) * 3;
        const lungeX = (isLeft ? 9 : -9) * swing;
        const bounce = reducedMotion ? 0 : -Math.abs(Math.sin(nowMs * 0.011)) * 2.5 - swing * 3;
        return {
          poseOverride: inBurst
            ? rm.cheerSide === (isLeft ? 'left' : 'right')
              ? 'redhot'
              : 'proud'
            : swing > 0.35
              ? 'redhot'
              : 'running',
          offsetX: sway + lungeX,
          offsetY: bounce,
          tiltRad: (isLeft ? 0.14 : -0.14) * swing,
          scaleX: 1 + 0.08 * swing,
          scaleY: 1 - 0.06 * swing,
          spriteHeight: 127,
        };
      }
      return {
        poseOverride: inBurst ? 'happy' : 'delegating',
        offsetX: 0,
        offsetY: reducedMotion ? 0 : -Math.abs(Math.sin(nowMs * 0.007)) * 2.5,
        tiltRad: 0,
        scaleX: 1,
        scaleY: 1,
        spriteHeight: 103,
      };
    }

    if (def.id === 'b1-billiards') {
      if (isLeft || isRight) {
        const shot = getBilliardsShotState(nowMs, Boolean(rm.leftKey), Boolean(rm.rightKey), reducedMotion);
        const isShooter = (isLeft && shot.shooterSide === 'left') || (isRight && shot.shooterSide === 'right');
        const lean = isShooter && (shot.isAim || shot.isThrust) ? 1 : 0;
        const pop = isShooter && shot.isCelebrate ? -4 : 0;
        return {
          poseOverride: isShooter
            ? shot.isCelebrate || inBurst
              ? 'proud'
              : shot.isThrust
                ? 'running'
                : 'thinking'
            : shot.isCelebrate
              ? 'surprised'
              : 'hum',
          offsetX: lean * (isLeft ? 4 : -4),
          offsetY: pop + (reducedMotion ? 0 : Math.sin(nowMs * 0.004) * 0.8),
          tiltRad: lean * (isLeft ? 0.1 : -0.1),
          scaleX: 1,
          scaleY: 1,
          spriteHeight: 127,
        };
      }
      return {
        poseOverride: 'happy',
        offsetX: 0,
        offsetY: 0,
        tiltRad: 0,
        scaleX: 1,
        scaleY: 1,
        spriteHeight: 119,
      };
    }

    if (def.id === 'b1-gym') {
      if (isLeft || isRight) {
        // Energetic treadmill jogging cycle
        const stride = reducedMotion ? 0 : nowMs * 0.016 + (isLeft ? 0 : 1.5);
        const jogBounce = reducedMotion ? 0 : -Math.abs(Math.sin(stride)) * 5.5;
        const sprintPhase = Math.floor((nowMs + (isLeft ? 0 : 4000)) / 5000) % 3;
        return {
          poseOverride: inBurst || sprintPhase === 1 ? 'redhot' : sprintPhase === 0 ? 'running' : 'hum',
          offsetX: 0,
          offsetY: jogBounce,
          tiltRad: reducedMotion ? 0 : Math.sin(stride) * 0.06,
          scaleX: 1,
          scaleY: reducedMotion ? 1 : 1 - 0.03 * Math.cos(stride * 2),
          spriteHeight: 119,
        };
      }
      // Center yoga mat dumbbell curl & squat rhythm
      const curl = reducedMotion ? 0 : Math.sin(nowMs * 0.008);
      return {
        poseOverride: inBurst ? 'proud' : curl > 0.35 ? 'stretch' : 'redhot',
        offsetX: 0,
        offsetY: curl * 2.5,
        tiltRad: 0,
        scaleX: 1 + Math.max(0, -curl) * 0.04,
        scaleY: 1 - Math.max(0, -curl) * 0.04,
        spriteHeight: 119,
      };
    }
  }
  return null;
}
