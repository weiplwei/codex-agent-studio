import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCodexRoster, WORK_STATE_LABELS, type AgentWorkState } from '@studio/shared';
import { CROSSPET_OUTFIT_GROUPS, resolveCrossPetPose } from '../packages/web/src/studio/crosspet-sprites.js';

describe('CrossPet wardrobe', () => {
  it('keeps all ten original characters and eighteen outfits with usable poses', () => {
    expect(CROSSPET_OUTFIT_GROUPS.map(group => group.baseId).sort()).toEqual(
      createCodexRoster().map(employee => employee.appearance.crosspetId).sort(),
    );
    const outfits = new Set(CROSSPET_OUTFIT_GROUPS.flatMap(group => group.outfits.map(outfit => outfit.id)));
    expect(outfits.size).toBe(18);
    for (const id of outfits) {
      const poses = new Set(Object.keys(WORK_STATE_LABELS).map(state =>
        resolveCrossPetPose(state as AgentWorkState, false, state !== 'idle', 0, false, id),
      ));
      for (const slot of [5, 11]) poses.add(resolveCrossPetPose('idle', false, false, 1600 * slot, false, id));
      for (const pose of poses) {
        const file = path.resolve('packages/web/public/sprites/crosspet', id, pose + '.webp');
        expect(fs.existsSync(file), file).toBe(true);
      }
    }
  });
});
