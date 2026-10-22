import { STEP_HEIGHT, PLAYER_RADIUS, PLAYER_HEIGHT } from '../player/playerPhysics';
import type { Aabb } from '../world/collision';

export const CELL = 0.75;
const MAX_EXPANSIONS = 30000;
const SQRT2 = Math.SQRT2;

export interface Point2 {
  x: number;
  z: number;
}

/**
 * Grille de navigation 2D bâtie à partir des volumes pleins de la carte.
 * Une cellule est bloquée si un volume la coupe entre la hauteur de marche et la hauteur de tête
 * (marge = rayon du joueur). Les sols bas et les plafonds ne bloquent pas.
 */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly blocked: Uint8Array;
  private readonly reachable: Uint8Array;
  private readonly reachableCells: number[] = [];
  private readonly g: Float32Array;
  private readonly parent: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private search = 0;

  constructor(boxes: readonly Aabb[], readonly halfX: number, readonly halfZ: number) {
    this.cols = Math.max(1, Math.ceil((halfX * 2) / CELL));
    this.rows = Math.max(1, Math.ceil((halfZ * 2) / CELL));
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.reachable = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);

    const margin = PLAYER_RADIUS + 0.05;
    for (const b of boxes) {
      if (b.maxY <= STEP_HEIGHT + 0.05 || b.minY >= PLAYER_HEIGHT - 0.1) continue;
      const x0 = Math.max(0, this.cellX(b.minX - margin));
      const x1 = Math.min(this.cols - 1, this.cellX(b.maxX + margin));
      const z0 = Math.max(0, this.cellZ(b.minZ - margin));
      const z1 = Math.min(this.rows - 1, this.cellZ(b.maxZ + margin));
      for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) this.blocked[cz * this.cols + cx] = 1;
    }
  }

  cellX(x: number): number {
    return Math.floor((x + this.halfX) / CELL);
  }

  cellZ(z: number): number {
    return Math.floor((z + this.halfZ) / CELL);
  }

  worldX(cx: number): number {
    return -this.halfX + (cx + 0.5) * CELL;
  }

  worldZ(cz: number): number {
    return -this.halfZ + (cz + 0.5) * CELL;
  }

  walkable(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.cols && cz < this.rows && this.blocked[cz * this.cols + cx] === 0;
  }

  walkableAt(x: number, z: number): boolean {
    return this.walkable(this.cellX(x), this.cellZ(z));
  }

  /** Marque la zone connectée à ce point : seules ces cellules servent d'apparition / de patrouille. */
  markReachable(x: number, z: number): void {
    const start = this.nearestWalkable(x, z);
    if (start < 0) return;
    this.reachable.fill(0);
    this.reachableCells.length = 0;
    const stack = [start];
    this.reachable[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      this.reachableCells.push(i);
      const cx = i % this.cols;
      const cz = (i - cx) / this.cols;
      for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]] as const) {
        if (!this.walkable(nx, nz)) continue;
        const j = nz * this.cols + nx;
        if (this.reachable[j]) continue;
        this.reachable[j] = 1;
        stack.push(j);
      }
    }
  }

  get reachableCount(): number {
    return this.reachableCells.length;
  }

  randomReachable(rng: () => number): Point2 | null {
    if (!this.reachableCells.length) return null;
    const i = this.reachableCells[Math.floor(rng() * this.reachableCells.length)]!;
    const cx = i % this.cols;
    return { x: this.worldX(cx), z: this.worldZ((i - cx) / this.cols) };
  }

  /** Indice de la cellule libre la plus proche (anneaux croissants), -1 si aucune. */
  nearestWalkable(x: number, z: number, onlyReachable = false): number {
    const cx0 = Math.min(this.cols - 1, Math.max(0, this.cellX(x)));
    const cz0 = Math.min(this.rows - 1, Math.max(0, this.cellZ(z)));
    const ok = (cx: number, cz: number) =>
      this.walkable(cx, cz) && (!onlyReachable || this.reachable[cz * this.cols + cx] === 1);
    if (ok(cx0, cz0)) return cz0 * this.cols + cx0;
    const maxR = Math.max(this.cols, this.rows);
    for (let r = 1; r < maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (ok(cx0 + dx, cz0 + dz)) return (cz0 + dz) * this.cols + cx0 + dx;
        }
      }
    }
    return -1;
  }

  /** Segment entièrement sur des cellules libres (échantillonné au demi-pas). */
  clearLine(ax: number, az: number, bx: number, bz: number): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.ceil(len / (CELL * 0.5));
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      if (!this.walkableAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /**
   * A* 8 voisins (sans couper les coins) puis lissage par visibilité.
   * Retourne les points de passage, ou `null` si aucun chemin. Le but est ramené à la cellule libre la plus proche.
   */
  findPath(sx: number, sz: number, gx: number, gz: number): Point2[] | null {
    const start = this.nearestWalkable(sx, sz);
    const goal = this.nearestWalkable(gx, gz, this.reachableCells.length > 0);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [{ x: this.worldX(goal % this.cols), z: this.worldZ(Math.floor(goal / this.cols)) }];

    const run = ++this.search;
    const gcx = goal % this.cols;
    const gcz = Math.floor(goal / this.cols);
    const heapI: number[] = [];
    const heapF: number[] = [];
    const push = (i: number, f: number) => {
      let k = heapI.length;
      heapI.push(i);
      heapF.push(f);
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapF[p]! <= f) break;
        heapI[k] = heapI[p]!;
        heapF[k] = heapF[p]!;
        k = p;
      }
      heapI[k] = i;
      heapF[k] = f;
    };
    const pop = (): number => {
      const top = heapI[0]!;
      const li = heapI.pop()!;
      const lf = heapF.pop()!;
      const n = heapI.length;
      if (n > 0) {
        let k = 0;
        for (;;) {
          let c = 2 * k + 1;
          if (c >= n) break;
          if (c + 1 < n && heapF[c + 1]! < heapF[c]!) c++;
          if (heapF[c]! >= lf) break;
          heapI[k] = heapI[c]!;
          heapF[k] = heapF[c]!;
          k = c;
        }
        heapI[k] = li;
        heapF[k] = lf;
      }
      return top;
    };
    const h = (cx: number, cz: number) => {
      const dx = Math.abs(cx - gcx);
      const dz = Math.abs(cz - gcz);
      return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
    };

    this.stamp[start] = run;
    this.g[start] = 0;
    this.parent[start] = -1;
    push(start, h(start % this.cols, Math.floor(start / this.cols)));

    let found = false;
    let expansions = 0;
    while (heapI.length && expansions++ < MAX_EXPANSIONS) {
      const cur = pop();
      if (this.closed[cur] === run) continue;
      this.closed[cur] = run;
      if (cur === goal) {
        found = true;
        break;
      }
      const cx = cur % this.cols;
      const cz = (cur - cx) / this.cols;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this.walkable(nx, nz)) continue;
          if (dx !== 0 && dz !== 0 && (!this.walkable(cx + dx, cz) || !this.walkable(cx, cz + dz))) continue;
          const j = nz * this.cols + nx;
          if (this.closed[j] === run) continue;
          const ng = this.g[cur]! + (dx !== 0 && dz !== 0 ? SQRT2 : 1);
          if (this.stamp[j] !== run || ng < this.g[j]!) {
            this.stamp[j] = run;
            this.g[j] = ng;
            this.parent[j] = cur;
            push(j, ng + h(nx, nz));
          }
        }
      }
    }
    if (!found) return null;

    const cells: Point2[] = [];
    for (let i = goal; i >= 0; i = this.parent[i]!) {
      const cx = i % this.cols;
      cells.push({ x: this.worldX(cx), z: this.worldZ((i - cx) / this.cols) });
    }
    cells.reverse();
    return this.smooth(sx, sz, cells);
  }

  /** Lissage : on saute directement au point le plus lointain encore visible en ligne droite. */
  private smooth(sx: number, sz: number, cells: Point2[]): Point2[] {
    const out: Point2[] = [];
    let ax = sx;
    let az = sz;
    let i = 0;
    while (i < cells.length) {
      let far = i;
      for (let j = cells.length - 1; j > i; j--) {
        if (this.clearLine(ax, az, cells[j]!.x, cells[j]!.z)) {
          far = j;
          break;
        }
      }
      const p = cells[far]!;
      out.push(p);
      ax = p.x;
      az = p.z;
      i = far + 1;
    }
    return out;
  }
}
