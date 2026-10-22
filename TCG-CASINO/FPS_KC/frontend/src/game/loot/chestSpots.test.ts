import { describe, expect, it } from 'vitest';
import { overlaps } from '../world/collision';
import { solidBoxes } from '../world/mapTypes';
import { MAP_LIST } from '../world/maps';
import { findChestSpots } from './chestSpots';

describe.each(MAP_LIST.map((m) => [m.id, m] as const))('coffres, carte %s', (_id, map) => {
  const boxes = solidBoxes(map);
  const spots = findChestSpots(map, boxes, 4);

  it('trouve des emplacements dégagés', () => {
    expect(spots.length).toBeGreaterThan(0);
    for (const s of spots) {
      const chest = { minX: s.x - 0.7, maxX: s.x + 0.7, minY: s.y + 0.05, maxY: s.y + 0.8, minZ: s.z - 0.7, maxZ: s.z + 0.7 };
      expect(boxes.some((b) => overlaps(chest, b)), `coffre (${s.x}, ${s.z}) dans un bloc`).toBe(false);
    }
  });

  it('espace les coffres', () => {
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(5);
  });
});
