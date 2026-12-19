import { arrangeBreaks, type Candidate, type Lounge } from './lounge.js';

export type Floor = 'main' | 'club' | 'roof' | 'dorm';
export const floors = { main: '主楼', roof: '天台花园', club: '潮玩会所', dorm: '星梦宿舍' };
export interface Reservation { floor: Floor; until: number; zone?: string }
export type Reservations = Record<string, Reservation>;
export const visitLength = 300_000;
export const commander = 'emp-gm';
export interface Visitor extends Candidate { available?: boolean; room: number; live: boolean }
export function movable(p: Visitor) {
  return !!p.available && !p.live;
}

export function supervisorFor(people: Visitor[], target: string) {
  return [commander, 'emp-arch'].find(key =>
    key !== target && people.some(p => p.key === key && movable(p)));
}

// Filter before rendering. Even the first frame of a real assignment wins over a drag.
export function validReservations(all: Reservations, people: Visitor[], now: number): Reservations {
  return Object.fromEntries(people.filter(p => movable(p) && all[p.key]?.until > now)
    .map(p => [p.key, all[p.key]]));
}

export const roofSeats = [[302,407],[1068,469],[670,652],[407,760],[840,459],
  [607,467],[1310,469],[888,850],[951,646],[644,855]];
export const dormSeats = [[766,485],[521,485],[1010,485],[280,485],[1255,485],
  [562,875],[770,875],[978,875],[354,875],[1186,875]];
export function nearestSeat(seats: number[][], x: number, y: number) {
  const distances = seats.map(([a,b]) => Math.hypot(a - x, b - 55 - y));
  return distances.indexOf(Math.min(...distances));
}

export type Spot = {floor: Floor; seat: number};
export const pageSize = roofSeats.length;

export function planStudio(people: Visitor[], state: Lounge, moves: Reservations, now: number,
  previous: ReadonlyMap<string,Spot> = new Map()) {
  const pins = validReservations(moves, people, now);
  const pool = people.filter(movable);
  const desks = people.filter(p => !movable(p) || pins[p.key]?.floor === 'main' && pins[p.key].zone !== '7'
    || !pins[p.key] && state.cooldown[p.key] > state.tick);
  const booked = new Set(desks.map(p => p.key));
  const loungeOpen = !desks.some(p => p.room === 7);
  const coffee = pool.filter(p => pins[p.key]?.zone === '7' && pins[p.key]?.floor === 'main').slice(0, loungeOpen ? 2 : 0);
  const free = pool.filter(p => !pins[p.key] && !booked.has(p.key));
  const lounge = arrangeBreaks(state, free, loungeOpen ? 2 - coffee.length : 0, commander);
  const location = new Map<string, Spot>();
  const occupied = new Set(desks.filter(p => !pins[p.key]).map(p => p.room));
  for (const p of desks) {
    const requested = Number(pins[p.key]?.zone);
    const seat = requested >= 0 && requested <= 8 && requested !== 1 && requested !== 7 &&
      !occupied.has(requested) ? requested : p.room;
    location.set(p.key, { floor:'main', seat });
    occupied.add(seat);
  }
  coffee.forEach((p,i) => lounge.guests.push({ key:p.key, seat:1-i, kind:'coffee', since:state.tick, until:state.tick+1 }));
  for (const guest of lounge.guests) location.set(guest.key, { floor:'main', seat:7 });
  // Keep a pair in the club even on quiet days. Only rotate one group at a time.
  const cycle: Exclude<Floor,'main'>[] = ['club','club','roof','dorm','club','roof','dorm'];

  const taken = { roof:new Set<number>(), dorm:new Set<number>(), club:new Set<number>() };
  const remainder = pool.filter(p => !location.has(p.key));
  const freeCount = remainder.filter(p => !pins[p.key] || pins[p.key].floor === 'main').length;
  const vacancies = Array.from({length: freeCount}, (_,i) => cycle[i % cycle.length]);
  const destinations = new Map<string, Exclude<Floor,'main'>>();
  for (const p of remainder) {
    const target = pins[p.key]?.floor;
    if (target && target !== 'main') {
      destinations.set(p.key,target);
      continue;
    }
    const last = previous.get(p.key);
    if (!last || last.floor === 'main') continue;
    const index = vacancies.indexOf(last.floor);
    if (index >= 0) destinations.set(p.key, vacancies.splice(index,1)[0]);
  }
  const priority = (p:Visitor) => pins[p.key]?.zone ? 2 : destinations.has(p.key) ? 1 : 0;
  for (const p of remainder.sort((a,b) => priority(b)-priority(a))) {
    const request = pins[p.key];
    const floor = destinations.get(p.key) ?? vacancies.shift()!;
    const last = previous.get(p.key);
    let seat = Number(request?.zone ?? (last?.floor === floor ? last.seat : undefined));
    if (!Number.isInteger(seat) || seat < 0 || seat >= pageSize || taken[floor].has(seat)) {
      seat = 0;
      while (taken[floor].has(seat)) seat++;
    }
    taken[floor].add(seat);
    location.set(p.key, {floor,seat});
  }
  return {location, lounge, pins};
}
