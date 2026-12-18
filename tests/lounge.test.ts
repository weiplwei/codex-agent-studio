import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CROSSPET_CATALOG, getCrossPetSpriteUrl } from '../packages/web/src/studio/crosspet-sprites.js';
import { arrangeBreaks, canVisit, settleBreak, startBreaks, type Candidate } from '../packages/web/src/studio/lounge.js';

const pool: Candidate[] = ['gpt', 'glm', 'gemini', 'claude', 'deepseek'].map(key =>
  ({ key, outfit: key as Candidate['outfit'] }));

describe('lakeside breaks', () => {
  it('only invites explicitly unbound staff, excluding filtered bindings', () => {
    expect(canVisit({ boundAgentId: null })).toBe(true);
    expect(canVisit({ boundAgentId: null, bindingHidden: true })).toBe(false);
    expect(canVisit({ boundAgentId: 'not-in-this-snapshot' })).toBe(false);
  });

  it('staggered breaks eventually include all eligible employees without double booking', () => {
    let state = startBreaks();
    const seen = new Set<string>();
    for (let tick = 0; tick < 128; tick++) {
      state = arrangeBreaks({ ...state, tick }, pool, 2);
      expect(new Set(state.guests.map(g => g.key)).size).toBe(2);
      expect(new Set(state.guests.map(g => g.seat)).size).toBe(2);
      for (const guest of state.guests) seen.add(guest.key);
    }
    expect(seen).toEqual(new Set(pool.map(p => p.key)));
  });

  it('a new assignment cancels even an extended break immediately', () => {
    const state = arrangeBreaks(startBreaks(), pool, 2);
    const guest = state.guests[0];
    const extended = settleBreak(state, guest.key, 'treat');
    expect(extended.guests[0].until).toBeGreaterThan(guest.until);
    const next = arrangeBreaks(extended, pool.filter(p => p.key !== guest.key), 2);
    expect(next.guests.some(g => g.key === guest.key)).toBe(false);
    expect(arrangeBreaks(state, pool, 0).guests).toHaveLength(0);
  });

  it('a nudge clears a seat and leaves the employee at their desk for a cooldown', () => {
    const single = pool.slice(0, 1);
    const state = arrangeBreaks(startBreaks(), single, 2);
    expect(state.guests).toHaveLength(1);
    const dismissed = settleBreak(state, single[0].key, 'nudge');
    expect(arrangeBreaks(dismissed, single, 2).guests).toHaveLength(0);
    expect(arrangeBreaks({ ...dismissed, tick: 60 }, single, 2).guests).toHaveLength(1);
    expect(state.guests).toHaveLength(1);
  });

  it('ships every fallback pose for all outfits without needing a personal sticker library', () => {
    for (const { id } of CROSSPET_CATALOG) {
      for (const pose of ['annoyed', 'happy', 'hum', 'drink', 'surprised', 'forgiven', 'dizzy', 'stretch', 'yawn', 'sleeping'] as const) {
        const url = new URL(getCrossPetSpriteUrl(id, pose), 'http://localhost');
        const file = path.join('packages/web/public',url.pathname);
        expect(fs.existsSync(file), file).toBe(true);
      }
    }
  });
});
