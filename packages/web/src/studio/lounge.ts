import type { CrossPetCharacterId, RosterEmployee } from '@studio/shared';

export type BreakKind = 'dance' | 'nap' | 'coffee';
export interface Guest {
  key: string;
  seat: number;
  kind: BreakKind;
  since: number;
  until: number;
}
export interface Lounge {
  guests: Guest[];
  recent: string[];
  cooldown: Record<string, number>;
  tick: number;
}
export interface Candidate { key: string; outfit: CrossPetCharacterId }

export function canVisit(person: Pick<RosterEmployee, 'boundAgentId' | 'bindingHidden'>) {
  return person.boundAgentId === null && !person.bindingHidden;
}

export function startBreaks(): Lounge {
  return { guests: [], recent: [], cooldown: {}, tick: 0 };
}

// This clock belongs to the scene. It never advances a task or writes to a snapshot.
export function arrangeBreaks(state: Lounge, pool: Candidate[], capacity: number, coffeeFirst?: string): Lounge {
  const { tick } = state;
  const guests = state.guests.filter(g => g.until > tick && g.seat < capacity && pool.some(p => p.key === g.key));
  const recent = [...state.recent];
  for (let seat = 0; seat < Math.min(2, capacity); seat++) {
    if (guests.some(g => g.seat === seat)) continue;
    const available = pool.filter(p => (state.cooldown[p.key] ?? 0) <= tick && !guests.some(g => g.key === p.key));
    // Start with a dancer and a quiet neighbour, then alternate fairly.
    const priority = (p: Candidate) => {
      const rank = recent.indexOf(p.key);
      if (rank !== -1) return 10 + rank;
      if (seat === 1 && p.key === coffeeFirst) return -3;
      return p.outfit === (seat === 0 ? 'claude' : 'gemini') ? -2 :
        p.outfit === 'deepseek' && seat === 0 ? -1 : 0;
    };
    const next = available.sort((a, b) => priority(a) - priority(b))[0];
    if (!next) continue;
    const dance = ['claude', 'deepseek'].includes(next.outfit);
    const kind = dance ? 'dance' : seat === 0 ? 'nap' : 'coffee';
    const index = recent.indexOf(next.key);
    if (index !== -1) recent.splice(index, 1);
    recent.push(next.key);
    guests.push({ key: next.key, kind, seat, since: tick, until: tick + (tick === 0 && seat === 1 ? 19 : 37) });
  }
  return { ...state, guests, recent };
}

export function settleBreak(state: Lounge, key: string, action: 'nudge' | 'treat'): Lounge {
  if (action === 'treat') {
    return { ...state, guests: state.guests.map(g => g.key === key ? { ...g, until: g.until + 20 } : g) };
  }
  return { ...state, guests: state.guests.filter(g => g.key !== key),
    cooldown: { ...state.cooldown, [key]: state.tick + 60 } };
}
