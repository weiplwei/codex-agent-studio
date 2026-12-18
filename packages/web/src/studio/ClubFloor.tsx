import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CrossPetCharacterId } from '@studio/shared';
import { getCrossPetSpriteUrl } from './crosspet-sprites.js';
import { renderClubForegroundEffects } from './club-effects.js';
import {
  CLUB_ROOMS,
  computeClubActorMotion,
  createClubState,
  getClubActorPlacement,
  getClubRoomById,
  syncClubParticipants,
  tickClubMatches,
  triggerClubCheer,
  triggerClubRematch,
  type ClubMatchState,
  type ClubRoomId,
} from './recreation-club.js';
import { studioUrl } from './studio-url.js';
import './club-floor.css';

export { clubDropZone } from './recreation-club.js';

interface ClubGuest {
  key: string;
  name: string;
  outfit: CrossPetCharacterId;
}

interface ClubFloorProps {
  vector?: (key:string)=>React.ReactNode;
  guests: ClubGuest[];
  night: boolean;
  motion: boolean;
  onGuest: (key: string) => void;
  placements: Record<string, string>;
  shuffle: number;
  cheer: number;
}

function useClubFrame(motion: boolean): number {
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!motion) return;
    let frame: number;
    let previous = 0;
    const draw = (now: number) => {
      if (now - previous >= 1000 / 30) {
        previous = now;
        setTime(now);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [motion]);
  return motion ? time : 0;
}

export function ClubFloor({ vector, guests, night, motion, onGuest, placements, shuffle, cheer }: ClubFloorProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef<ClubMatchState | null>(null);
  if (!state.current) state.current = createClubState();
  const lastSignals = useRef({ shuffle, cheer });
  const [match, setMatch] = useState(() => structuredClone(state.current!));
  const [announcement, setAnnouncement] = useState<{ message: string; show: boolean } | null>(null);
  const animated = motion && guests.length > 0;
  const frame = useClubFrame(animated);

  useLayoutEffect(() => {
    const club = state.current!;
    const actors = guests.map(guest => ({ ...guest, wantLounge: true }));
    const rooms = new Map<string, ClubRoomId>();
    for (const guest of guests) {
      const room = getClubRoomById(placements[guest.key]);
      if (room) rooms.set(guest.key, room.id);
    }
    const now = Date.now();
    const previousSignature = club.lastParticipantSig;
    let nextAnnouncement: typeof announcement = null;
    if (shuffle > lastSignals.current.shuffle) {
      club.shuffleSeed += shuffle - lastSignals.current.shuffle - 1;
      nextAnnouncement = { ...triggerClubRematch(club, actors, rooms, now), show: true };
    } else {
      syncClubParticipants(club, actors, rooms, now);
    }
    if (cheer > lastSignals.current.cheer) {
      const result = triggerClubCheer(club, undefined, new Map(guests.map(guest => [guest.key, guest.name])), now);
      nextAnnouncement = { message: result.message, show: !result.winnerKey };
    }
    if (nextAnnouncement) setAnnouncement(nextAnnouncement);
    if (nextAnnouncement || club.lastParticipantSig !== previousSignature) setMatch(structuredClone(club));
    lastSignals.current = { shuffle, cheer };
  }, [guests, placements, shuffle, cheer]);

  useEffect(() => {
    if (!guests.length) return;
    const timer = window.setInterval(() => {
      const club = state.current!;
      if (tickClubMatches(club, Date.now())) setMatch(structuredClone(club));
    }, 250);
    return () => window.clearInterval(timer);
  }, [guests.length]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(null), 2800);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    renderClubForegroundEffects(ctx, match, frame, !animated);
    ctx.restore();
  }, [match, frame, animated]);

  const backdrop = studioUrl(night ? '/scenes/club-night.png' : '/scenes/club.png');
  const arena = match.rooms['b1-esports'];
  const duel = arena.leftKey && arena.rightKey;
  return <section className="club-floor" data-night={night} data-motion={animated} aria-label="B1 星愿潮玩娱乐会所">
      <img className="lake-art" alt="星愿浮岛 · 潮玩会所" draggable={false} src={backdrop} />
      <div className="club-screen" aria-hidden>
        <b>{duel ? '星愿对决' : arena.leftKey ? '单人排位' : '星愿竞技场'}</b>
        {duel ? <strong>{arena.leftScore}　✦　{arena.rightScore}</strong> :
          <span>{arena.leftKey ? '挑战中' : '等待玩家'}</span>}
      </div>
      {CLUB_ROOMS.map(room => {
        const { leftKey, rightKey, leftScore, rightScore, burstText } = match.rooms[room.id];
        const score = room.id === 'b1-gym'
          ? [leftKey && `${leftScore} 组`, rightKey && `${rightScore} 组`].filter(Boolean).join(' · ')
          : leftKey && rightKey ? `${leftScore} : ${rightScore}`
            : leftKey && room.id === 'b1-billiards' ? `${leftScore} 分` : '';
        return <section key={room.id} className="club-room" aria-label={room.label}
          style={{ left: room.x, top: room.y, width: room.w, height: room.h, '--club-accent': room.accent } as React.CSSProperties}>
          <header>
            <h2 className="room-sign">{room.label}</h2>
            {score && room.id !== 'b1-esports' && <span className="club-score">{score}</span>}
          </header>
          {burstText && <div className="club-burst">{burstText}</div>}
        </section>;
      })}
      {guests.map(guest => {
        const slot = getClubActorPlacement(match, guest.key);
        const action = computeClubActorMotion(match, guest.key, frame, !animated);
        if (!slot || !action) return null;
        const pose = guest.outfit === 'claude' && action.poseOverride === 'happy' ? 'happy-2' : action.poseOverride;
        const idle = getCrossPetSpriteUrl(guest.outfit, 'idle');
        const src = pose === 'redhot' || pose === 'proud'
          ? studioUrl(`/sprites/crosspet/${guest.outfit}/${pose}.webp`)
          : getCrossPetSpriteUrl(guest.outfit, pose);
        return <button key={guest.key} type="button" className="club-guest" data-employee={guest.key}
          aria-label={`${guest.name}，${slot.duelBadge}`}
          onClick={() => onGuest(guest.key)}
          style={{ left: slot.x, top: slot.y, zIndex: Math.round(slot.y) }}>
          {!action.hideShadow && <span className="club-guest-shadow" />}
          {vector ? <span className="club-vector" style={{transform:`translate(${action.offsetX}px, ${action.offsetY}px)`}}>{vector(guest.key)}</span> :
          <img alt="" draggable={false} src={src}
            onError={event => {
              if (event.currentTarget.getAttribute('src') !== idle) event.currentTarget.src = idle;
            }}
            style={{ height: action.spriteHeight,
              clipPath: action.seatedClipY ? `inset(0 0 ${slot.y - action.seatedClipY}px 0 round 6px)` : undefined,
              transform: `translate(${action.offsetX}px, ${action.offsetY}px) rotate(${action.tiltRad}rad) scale(${slot.facingLeft ? -action.scaleX : action.scaleX}, ${action.scaleY})` }} />}
          <span className="employee-label"><b>{guest.name}</b>
            {slot.duelBadge && !/\d+[分组]/.test(slot.duelBadge) && <span>{slot.duelBadge.replace(/^\S+ /,'')}</span>}
          </span>
        </button>;
      })}
      <canvas className="club-effects" ref={canvas} width={1536} height={1024} aria-hidden="true" />
      <div role="status" className={announcement?.show ? 'club-announcement' : 'club-status'}>
        {announcement?.message}
      </div>
      {!guests.length && <p className="club-empty">B1 暂无待命员工</p>}
  </section>;
}
