import type { ArenaBlock, Surface } from '../mapTypes';

export type Gap = readonly [number, number];
export interface Rect { x0: number; x1: number; z0: number; z1: number }

/** Assemble une carte à partir de boîtes alignées sur les axes (murs avec ouvertures, accessoires). */
export class Builder {
  readonly blocks: ArenaBlock[] = [];
  private ox = 0;
  private oz = 0;

  /** Exécute `build` avec tout décalé de (ox, oz) : déplace un point d'intérêt sans toucher à son plan. */
  at(ox: number, oz: number, build: () => void): void {
    const px = this.ox;
    const pz = this.oz;
    this.ox += ox;
    this.oz += oz;
    build();
    this.ox = px;
    this.oz = pz;
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, surface: Surface, solid = true): void {
    if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6 || z1 - z0 < 1e-6) return;
    this.blocks.push({
      box: { minX: x0 + this.ox, maxX: x1 + this.ox, minY: y0, maxY: y1, minZ: z0 + this.oz, maxZ: z1 + this.oz },
      surface,
      solid,
    });
  }

  /** boîte par centre/dimensions, posée sur `y0` */
  prop(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, surface: Surface, solid = true): void {
    this.box(cx - sx / 2, cx + sx / 2, y0, y0 + sy, cz - sz / 2, cz + sz / 2, surface, solid);
  }

  private segments(from: number, to: number, gaps: readonly Gap[]): [number, number][] {
    const out: [number, number][] = [];
    let cur = from;
    for (const [g0, g1] of [...gaps].sort((a, b) => a[0] - b[0])) {
      if (g0 > cur) out.push([cur, g0]);
      cur = Math.max(cur, g1);
    }
    if (to > cur) out.push([cur, to]);
    return out;
  }

  /** mur courant le long de X, centré sur `z` ; ouvertures `gaps` (en X), linteau à partir de `lintelFrom` */
  wallX(z: number, x0: number, x1: number, y0: number, y1: number, t: number, s: Surface, gaps: readonly Gap[] = [], lintelFrom = y1): void {
    for (const [a, b] of this.segments(x0, x1, gaps)) this.box(a, b, y0, y1, z - t / 2, z + t / 2, s);
    if (lintelFrom < y1) for (const [a, b] of gaps) this.box(a, b, lintelFrom, y1, z - t / 2, z + t / 2, s);
  }

  /** mur courant le long de Z, centré sur `x` ; ouvertures `gaps` (en Z) */
  wallZ(x: number, z0: number, z1: number, y0: number, y1: number, t: number, s: Surface, gaps: readonly Gap[] = [], lintelFrom = y1): void {
    for (const [a, b] of this.segments(z0, z1, gaps)) this.box(x - t / 2, x + t / 2, y0, y1, a, b, s);
    if (lintelFrom < y1) for (const [a, b] of gaps) this.box(x - t / 2, x + t / 2, lintelFrom, y1, a, b, s);
  }
}
