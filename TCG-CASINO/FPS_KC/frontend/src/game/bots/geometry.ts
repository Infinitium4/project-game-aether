import type { Aabb } from '../world/collision';

/**
 * Distance le long du rayon `o + t·d` (d normalisé) jusqu'à la boîte, ou `Infinity` si elle
 * n'est pas touchée avant `maxT`. Méthode des « slabs », sans allocation.
 */
export function rayBox(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  b: Aabb, maxT: number,
): number {
  let tMin = 0;
  let tMax = maxT;
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? ox : axis === 1 ? oy : oz;
    const d = axis === 0 ? dx : axis === 1 ? dy : dz;
    const lo = axis === 0 ? b.minX : axis === 1 ? b.minY : b.minZ;
    const hi = axis === 0 ? b.maxX : axis === 1 ? b.maxY : b.maxZ;
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return Infinity;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return Infinity;
  }
  return tMin;
}

/** Premier obstacle rencontré par le rayon (d normalisé), `maxT` si rien. */
export function firstHit(
  boxes: readonly Aabb[],
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxT: number,
): number {
  let best = maxT;
  for (let i = 0; i < boxes.length; i++) {
    const t = rayBox(ox, oy, oz, dx, dy, dz, boxes[i]!, best);
    if (t < best) best = t;
  }
  return best;
}

/** Vrai si aucun volume plein ne coupe le segment A→B. */
export function lineOfSight(
  boxes: readonly Aabb[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  return firstHit(boxes, ax, ay, az, dx / len, dy / len, dz / len, len - 0.02) >= len - 0.02;
}
