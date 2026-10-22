import type { Aabb } from '../world/collision';
import type { MapDef } from '../world/mapTypes';
import { findChestSpots, type ChestSpot } from './chestSpots';
import { rollLootWeapon, type LootWeapon } from './weaponCatalog';

/** Rayon de l'anneau de coffres et nombre de coffres : répartis sur l'arène (X/Z dans [-50, 50]). */
const RINGS: readonly { radius: number; count: number; offset: number }[] = [
  { radius: 14, count: 4, offset: 0.25 },
  { radius: 30, count: 8, offset: 0 },
];

/** Nombre de coffres d'une partie multijoueur (dans les bâtiments de la carte tirée au sort). */
const NET_CHEST_COUNT = 10;

/** Coffres d'une carte multijoueur : mêmes positions chez tous les joueurs (recherche déterministe). */
export function netChestSpots(map: MapDef, boxes: readonly Aabb[]): ChestSpot[] {
  return findChestSpots(map, boxes, NET_CHEST_COUNT);
}

/** Coffres de l'arène plate d'origine : positions fixes, identiques chez tous les joueurs. */
export const NET_CHEST_SPOTS: readonly ChestSpot[] = RINGS.flatMap(({ radius, count, offset }) =>
  Array.from({ length: count }, (_, k) => {
    const a = ((k + offset) / count) * Math.PI * 2;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    return { x, y: 0.01, z, yaw: Math.atan2(-x, -z) };
  }),
);

/** PRNG déterministe (mulberry32). */
function seeded(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Arme du coffre `index` pour une partie donnée : tirage déterministe à partir de l'identifiant
 * de partie, donc le même coffre contient la même arme chez tous les joueurs.
 */
export function netChestWeapon(matchId: string, index: number): LootWeapon {
  let h = 2166136261;
  for (const ch of `${matchId}:${index}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rand = seeded(h);
  return rollLootWeapon(rand(), rand());
}
