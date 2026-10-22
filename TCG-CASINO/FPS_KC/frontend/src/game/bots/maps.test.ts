import { describe, expect, it } from 'vitest';
import { solidBoxes } from '../world/mapTypes';
import { MAP_LIST } from '../world/maps';
import { NavGrid } from './navGrid';

describe.each(MAP_LIST.map((m) => [m.id, m] as const))('navigation sur la carte %s', (_id, map) => {
  const nav = new NavGrid(solidBoxes(map), map.halfX, map.halfZ);
  nav.markReachable(map.spawn.x, map.spawn.z);

  it('offre une zone praticable assez grande depuis le point d\'apparition', () => {
    expect(nav.reachableCount).toBeGreaterThan(200);
  });

  it('relie le point d\'apparition à des points éloignés', () => {
    let seed = 3;
    const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let i = 0; i < 20; i++) {
      const p = nav.randomReachable(rng)!;
      const path = nav.findPath(map.spawn.x, map.spawn.z, p.x, p.z);
      expect(path, `vers (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).not.toBeNull();
    }
  });
});
