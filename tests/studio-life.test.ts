import { describe, expect, it } from 'vitest';
import { createCodexRoster } from '@studio/shared';
import { planStudio, pageSize, movable, commander, visitLength, nearestSeat, dormSeats, roofSeats,
  type Reservations, type Visitor } from '../packages/web/src/studio/studio-life.js';
import { startBreaks, settleBreak } from '../packages/web/src/studio/lounge.js';

const staff: Visitor[] = createCodexRoster().map(p=>({
  key:p.id, room:p.id === commander ? 1:4, available:true, live:false, outfit:p.appearance.crosspetId!,
}));
const party:Reservations = Object.fromEntries(staff.map(p=>[p.key,{ floor:'club',until:visitLength }]));

describe('星愿浮岛本地活动',()=>{
  it('leaves only the commander and two coffee guests in a fully idle building',()=>{
    const {location,lounge} = planStudio(staff,startBreaks(),{},0);
    expect(location.get(commander)).toEqual({floor:'main',seat:1});
    expect(lounge.guests.map(g=>g.key).sort()).toEqual(['emp-arch','emp-dev-1']);
    expect([...location.values()].map(p=>p.floor).sort()).toEqual(
      ['club','club','club','dorm','dorm','main','main','main','roof','roof']);
  });
  it('immediately clears reservations on binding, including hidden bindings',()=>{
    const busy = staff.map((p,i)=>({...p,live:i===1, available:i!==2}));
    const {pins,location} = planStudio(busy,startBreaks(),party,10);
    for (const p of busy.slice(0,3)) {
      expect(movable(p)).toBe(false);
      expect(pins[p.key]).toBeUndefined();
      expect(location.get(p.key)).toEqual({floor:'main',seat:p.room});
    }
    expect(Object.keys(pins)).toHaveLength(7);
    expect(planStudio(staff,startBreaks(),party,visitLength).pins).toEqual({});
  });
  it('keeps each idle person on one floor during rotations and never clones a pinned coffee guest',()=>{
    let state=startBreaks();
    for (let tick=0;tick<145;tick++) {
      const {location,lounge} = planStudio(staff,{...state,tick},{'emp-dev-1':{floor:'main',zone:'7',until:visitLength}},tick*1000);
      expect(location.size).toBe(staff.length);
      expect(lounge.guests.map(g=>g.seat).sort()).toEqual([0,1]);
      expect(new Set(lounge.guests.map(g=>g.key)).size).toBe(2);
      expect(location.get('emp-dev-1')).toEqual({floor:'main',seat:7});
      state=lounge;
    }
  });
  it('sends a nudged visitor to standby without assigning work or changing input',()=>{
    const state=settleBreak(startBreaks(),'emp-qa','nudge');
    const {location} = planStudio(staff,state,{},0);
    expect(location.get('emp-qa')).toEqual({floor:'main',seat:4});
    expect(staff.some(p=>p.live)).toBe(false);
    expect(planStudio(staff,{...state,tick:60},{},60000).location.get('emp-qa')).not.toEqual({floor:'main',seat:4});
  });
  it('retains uninvolved groups when a new guest replaces one at the café',()=>{
    const first=planStudio(staff,startBreaks(),{},0);
    const next=planStudio(staff,{...first.lounge,tick:19},{},19000,first.location);
    const moved=staff.filter(p=>first.location.get(p.key)?.floor !== next.location.get(p.key)?.floor);
    expect(moved).toHaveLength(2);
  });
  it('lays out expanded rosters across pages without losing guests',()=>{
    const extended=Array.from({length:39},(_,index)=>({...staff[1],key:'guest'+index}));
    const moves:Reservations=Object.fromEntries(extended.map(p=>[p.key,{floor:'roof',until:visitLength}]));
    const {location}=planStudio(extended,startBreaks(),moves,10);
    const seats=[...location.values()].map(p=>p.seat);
    expect(new Set(seats).size).toBe(39);
    expect(Math.max(...seats.map(i=>Math.floor(i/pageSize)))).toBe(4);
    for(const i of seats) expect(roofSeats[i%pageSize]).toBeDefined();
  });
  for (const floor of ['roof','dorm'] as const) it('seats all nine at unique '+floor+' anchors and respects a dropped guest',()=>{
    const moves:Reservations = Object.fromEntries(staff.map(p=>[p.key,{floor,until:visitLength}]));
    moves['emp-ops'].zone='0';
    const {location}=planStudio(staff,startBreaks(),moves,1);
    expect(location.get('emp-ops')).toEqual({floor,seat:0});
    const seats=floor==='roof'?roofSeats:dormSeats;
    const assigned=[...location.values()].filter(p=>p.floor===floor).map(p=>p.seat).sort();
    expect(assigned).toEqual(seats.map(([x,y])=>nearestSeat(seats,x,y-55)));
  });
});
