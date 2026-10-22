import type { Aabb } from '../world/collision';
import type { MapDef } from '../world/mapTypes';

export interface ChestSpot {
  x: number;
  y: number;
  z: number;
  /** le coffre regarde (+Z local) vers le point d'apparition */
  yaw: number;
}

const GROUND_TOLERANCE = 0.05;
const MIN_SPACING = 5;
const MIN_FROM_SPAWN = 3;
/** dégagement exigé autour du coffre : strict d'abord, puis assoupli si la carte est étroite */
const CLEARANCES = [2.2, 1.4];

const insideXZ = (b: Aabb, x: number, z: number): boolean => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;

const SCAN_STEP = 2;
const MAX_FLOOR = 12;
/** sous un toit ni trop bas (plafond) ni trop haut (plateforme, mirador) : on est « dans une maison » */
const ROOF_MIN = 1.9;
const ROOF_MAX = 4.5;
const ROOF_PROBES: readonly (readonly [number, number])[] = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]];

interface Candidate extends ChestSpot {
  indoor: boolean;
}

/**
 * Quadrille toute la carte et garde les points où l'on peut poser un objet : sol plat, rien dans
 * un rayon `clearance`. `indoor` = un toit couvre le point et ses voisins (intérieur de bâtiment).
 */
function scanSpots(map: MapDef, boxes: readonly Aabb[], clearance: number): Candidate[] {
  const out: Candidate[] = [];
  const roofAbove = (x: number, z: number, y: number): number => {
    let roof = Infinity;
    for (const b of boxes) if (b.minY >= y + ROOF_MIN && b.minY < roof && insideXZ(b, x, z)) roof = b.minY;
    return roof;
  };
  for (let x = -map.halfX + 1; x < map.halfX - 1; x += SCAN_STEP) {
    for (let z = -map.halfZ + 1; z < map.halfZ - 1; z += SCAN_STEP) {
      const floors = new Set<number>();
      for (const b of boxes) if (b.maxY <= MAX_FLOOR && b.maxY >= -0.5 && insideXZ(b, x, z)) floors.add(b.maxY);
      for (const y of floors) {
        const at = (px: number, pz: number): boolean =>
          boxes.some((b) => Math.abs(b.maxY - y) <= GROUND_TOLERANCE && insideXZ(b, px, pz));
        const c = clearance;
        if (!(at(x, z) && at(x + c, z) && at(x - c, z) && at(x, z + c) && at(x, z - c))) continue;
        const blocked = boxes.some(
          (b) => b.maxY > y + 0.08 && b.minY < y + 1.6 && b.maxX > x - c && b.minX < x + c && b.maxZ > z - c && b.minZ < z + c,
        );
        if (blocked) continue;
        const indoor = ROOF_PROBES.every(([dx, dz]) => roofAbove(x + dx, z + dz, y) - y <= ROOF_MAX);
        out.push({ x, y, z, yaw: Math.atan2(map.spawn.x - x, map.spawn.z - z), indoor });
      }
    }
  }
  return out;
}

/** Choisit des points éloignés les uns des autres, le premier étant le plus proche du spawn. */
function spread(cands: readonly Candidate[], count: number, from: { x: number; z: number }): ChestSpot[] {
  const dist = (a: ChestSpot, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
  const pool = cands.filter((c) => dist(c, from) >= MIN_FROM_SPAWN);
  if (pool.length === 0) return [];
  const chosen: ChestSpot[] = [pool.reduce((a, b) => (dist(b, from) < dist(a, from) ? b : a))];
  while (chosen.length < count) {
    let best: ChestSpot | null = null;
    let bestD = MIN_SPACING;
    for (const c of pool) {
      const d = Math.min(...chosen.map((s) => dist(c, s)));
      if (d >= bestD) {
        best = c;
        bestD = d;
      }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

/**
 * Coffres : uniquement à l'intérieur des bâtiments, répartis sur toute la carte. Sans bâtiment
 * (champ de tir…), retombe sur un anneau autour du point d'apparition.
 */
export function findChestSpots(map: MapDef, boxes: readonly Aabb[], count: number): ChestSpot[] {
  for (const clearance of [1.2, 0.8]) {
    const indoor = scanSpots(map, boxes, clearance).filter((c) => c.indoor);
    if (indoor.length > 0) return spread(indoor, count, map.spawn);
  }
  return ringSpots(map, boxes, count);
}

/**
 * Objets posés au sol (soins, boucliers, armes communes) : un peu partout, dedans comme dehors,
 * à l'écart des coffres. Déterministe pour une carte donnée.
 */
export function findGroundSpots(map: MapDef, boxes: readonly Aabb[], count: number, avoid: readonly ChestSpot[] = []): ChestSpot[] {
  // rez-de-chaussée seulement : ni toits ni étages, inaccessibles ou hors de vue
  const cands = scanSpots(map, boxes, 0.6).filter((c) => c.y <= map.spawn.y + 0.3);
  let seed = Math.floor(map.halfX * 131 + map.halfZ * 17) % 2147483647 || 1;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [cands[i], cands[j]] = [cands[j]!, cands[i]!];
  }
  const out: ChestSpot[] = [];
  for (const c of cands) {
    if (out.length >= count) break;
    if (Math.hypot(c.x - map.spawn.x, c.z - map.spawn.z) < MIN_FROM_SPAWN) continue;
    if (avoid.some((a) => Math.hypot(a.x - c.x, a.z - c.z) < 3)) continue;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < GROUND_SPACING)) continue;
    out.push({ x: c.x, y: c.y, z: c.z, yaw: c.yaw });
  }
  return out;
}

const GROUND_SPACING = 7;

/** Anneaux autour du point d'apparition : sol plat au niveau du joueur, sans obstacle. */
function ringSpots(map: MapDef, boxes: readonly Aabb[], count: number): ChestSpot[] {
  const gy = map.spawn.y;
  const grounded = (x: number, z: number): boolean =>
    boxes.some((b) => Math.abs(b.maxY - gy) <= GROUND_TOLERANCE && insideXZ(b, x, z));
  const free = (x: number, z: number, c: number): boolean =>
    grounded(x, z) &&
    grounded(x + c, z) && grounded(x - c, z) && grounded(x, z + c) && grounded(x, z - c) &&
    !boxes.some(
      (b) => b.maxY > gy + 0.08 && b.minY < gy + 1.6 && b.maxX > x - c && b.minX < x + c && b.maxZ > z - c && b.minZ < z + c,
    );

  const out: ChestSpot[] = [];
  for (const clearance of CLEARANCES) {
    for (let ring = 0; ring < 7 && out.length < count; ring++) {
      const radius = 4 + ring * 2.5;
      const steps = 12;
      for (let k = 0; k < steps && out.length < count; k++) {
        const a = ((k + (ring % 2) * 0.5) / steps) * Math.PI * 2;
        const x = map.spawn.x + Math.sin(a) * radius;
        const z = map.spawn.z + Math.cos(a) * radius;
        if (Math.hypot(x - map.spawn.x, z - map.spawn.z) < MIN_FROM_SPAWN) continue;
        if (out.some((s) => Math.hypot(s.x - x, s.z - z) < MIN_SPACING)) continue;
        if (!free(x, z, clearance)) continue;
        out.push({ x, y: gy, z, yaw: Math.atan2(map.spawn.x - x, map.spawn.z - z) });
      }
    }
  }
  return out;
}
