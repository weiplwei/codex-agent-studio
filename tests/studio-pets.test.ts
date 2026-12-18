import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioPets, type StudioPetFloor } from '../packages/web/src/studio/pet-sprites.js';
import { StudioPets } from '../packages/web/src/studio/StudioPets.js';

const floors: StudioPetFloor[] = ['main', 'roof', 'club', 'dorm'];

describe('studio pets', () => {
  it('assigns two interactive pets to each floor, including a fixed Shiba stop near the café', () => {
    const pets = floors.flatMap(floor => [...studioPets[floor]]);
    expect(new Set(pets.map(pet => pet.id)).size).toBe(8);
    expect(studioPets.main).toContainEqual(expect.objectContaining({ id: 'shiba', x: 760, y: 892 }));
    for (const floor of floors) {
      const markup = renderToStaticMarkup(React.createElement(StudioPets, { floor, motion: false, night: true }));
      const buttons = Array.from(markup.matchAll(/<button[^>]+data-pet="([^"]+)"/g), match => match[1]);
      expect(buttons).toEqual(studioPets[floor].map(pet => pet.id));
      expect(markup).toContain('data-motion="false"');
      expect(markup).toContain('data-night="true"');
      expect(markup).toContain('role="status"');
    }
  });

  it('ships a WebP for every pet and keeps each patrol inside the scene', () => {
    for (const pet of floors.flatMap(floor => [...studioPets[floor]])) {
      const sprite = readFileSync(new URL(`../packages/web/public/sprites/pets/${pet.id}.webp`, import.meta.url));
      expect(sprite.toString('ascii', 8, 12)).toBe('WEBP');
      expect(pet.x - pet.patrol - pet.size / 2).toBeGreaterThan(0);
      expect(pet.x + pet.patrol + pet.size / 2).toBeLessThan(1536);
      expect(pet.y - pet.size - 2).toBeGreaterThan(0);
      expect(pet.y + 2).toBeLessThan(1024);
    }
  });
});
