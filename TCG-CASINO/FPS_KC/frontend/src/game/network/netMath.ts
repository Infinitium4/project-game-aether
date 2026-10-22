import type { Aabb } from '../world/collision';
import { SERVER } from './protocol';

/** Axes monde envoyés au serveur à partir du cap (0 = regarde vers -Z) et des touches. */
export function moveAxes(yaw: number, forward: number, strafe: number): { x: number; z: number } {
  const x = -Math.sin(yaw) * forward + Math.cos(yaw) * strafe;
  const z = -Math.cos(yaw) * forward - Math.sin(yaw) * strafe;
  const len = Math.hypot(x, z);
  return len > 1 ? { x: x / len, z: z / len } : { x, z };
}

export interface Predicted {
  x: number;
  y: number;
  z: number;
  vy: number;
  grounded: boolean;
}

const clampBound = (v: number): number => Math.max(-SERVER.bound, Math.min(SERVER.bound, v));

/** Carte du serveur : boîtes pleines et demi-dimensions. Absente = arène plate historique. */
export interface NetWorld {
  boxes: readonly Aabb[];
  halfX: number;
  halfZ: number;
}

// Mêmes constantes et même algorithme que `backend/src/maps.rs` : à modifier ensemble.
const RADIUS = 0.3;
const HEIGHT = 1.7;
const STEP = 0.5;
const EPS = 0.01;

const onFootprint = (b: Aabb, x: number, z: number): boolean =>
  b.maxX > x - RADIUS && b.minX < x + RADIUS && b.maxZ > z - RADIUS && b.minZ < z + RADIUS;

/** Plus haute face supérieure d'un obstacle qui gêne des pieds à `y` (-Infinity = rien). */
function blockerTop(w: NetWorld, x: number, y: number, z: number): number {
  let top = -Infinity;
  for (const b of w.boxes) if (b.maxY > y + EPS && b.minY < y + HEIGHT && b.maxY > top && onFootprint(b, x, z)) top = b.maxY;
  return top;
}

function floorBelow(w: NetWorld, x: number, y: number, z: number): number {
  let top = -Infinity;
  for (const b of w.boxes) if (b.maxY <= y + EPS && b.maxY > top && onFootprint(b, x, z)) top = b.maxY;
  return top;
}

function ceilingAbove(w: NetWorld, x: number, y: number, z: number): number {
  let low = Infinity;
  for (const b of w.boxes) if (b.minY >= y + HEIGHT - EPS && b.minY < low && onFootprint(b, x, z)) low = b.minY;
  return low;
}

/** Hauteur des pieds après un pas horizontal vers (nx, nz), ou `null` si bloqué (petites marches franchies). */
function tryMove(w: NetWorld, y: number, nx: number, nz: number, grounded: boolean): number | null {
  const top = blockerTop(w, nx, y, nz);
  if (top === -Infinity) return y;
  if (grounded && top - y <= STEP && blockerTop(w, nx, top, nz) === -Infinity) return top;
  return null;
}

function stepInWorld(s: Predicted, moveX: number, moveZ: number, jump: boolean, dt: number, w: NetWorld): void {
  let mx = moveX;
  let mz = moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const bx = w.halfX - 0.5;
  const bz = w.halfZ - 0.5;
  const nx = Math.max(-bx, Math.min(bx, s.x + mx * SERVER.speed * dt));
  const yx = tryMove(w, s.y, nx, s.z, s.grounded);
  if (yx !== null) {
    s.x = nx;
    s.y = yx;
  }
  const nz = Math.max(-bz, Math.min(bz, s.z + mz * SERVER.speed * dt));
  const yz = tryMove(w, s.y, s.x, nz, s.grounded);
  if (yz !== null) {
    s.z = nz;
    s.y = yz;
  }

  if (jump && s.grounded) {
    s.vy = SERVER.jumpSpeed;
    s.grounded = false;
  }
  if (s.grounded) {
    const floor = floorBelow(w, s.x, s.y, s.z);
    if (floor > -Infinity && s.y - floor <= 0.1) {
      s.y = floor;
      s.vy = 0;
    } else {
      s.grounded = false;
    }
  }
  if (!s.grounded) {
    s.vy -= SERVER.gravity * dt;
    let ny = s.y + s.vy * dt;
    if (s.vy > 0) {
      const ceiling = ceilingAbove(w, s.x, s.y, s.z);
      if (ny + HEIGHT > ceiling) {
        ny = ceiling - HEIGHT;
        s.vy = 0;
      }
    } else {
      const floor = floorBelow(w, s.x, s.y, s.z);
      if (floor > -Infinity && ny <= floor) {
        ny = floor;
        s.vy = 0;
        s.grounded = true;
      }
    }
    s.y = ny;
  }
}

/**
 * Même cinématique que le serveur : vitesse fixe, gravité, impulsion de saut, limites de l'arène ;
 * avec `world`, collisions contre les boîtes de la carte (murs, marches, étages, plafonds).
 */
export function stepPredicted(s: Predicted, moveX: number, moveZ: number, jump: boolean, dt: number, world?: NetWorld): void {
  if (world) {
    stepInWorld(s, moveX, moveZ, jump, dt, world);
    return;
  }
  const len = Math.hypot(moveX, moveZ);
  if (len > 0) {
    const k = SERVER.speed / len;
    s.x = clampBound(s.x + moveX * k * dt);
    s.z = clampBound(s.z + moveZ * k * dt);
  }
  if (jump && s.grounded) {
    s.vy = SERVER.jumpSpeed;
    s.grounded = false;
  }
  s.vy -= SERVER.gravity * dt;
  s.y += s.vy * dt;
  if (s.y <= 0) {
    s.y = 0;
    s.vy = 0;
    s.grounded = true;
  }
}

/** Au-delà de cet écart (m), on recale d'un coup (réapparition, départ de partie). */
const SNAP_DISTANCE = 3;
const BLEND = 0.2;

/**
 * Réconciliation douce : le serveur fait foi. On vise sa position avancée de la latence
 * (vitesse x délai) puis on s'en rapproche à chaque snapshot, sans à-coup visible.
 */
export function reconcile(
  s: Predicted,
  server: { x: number; y: number; z: number },
  velocity: { x: number; z: number },
  lagS: number,
  world?: NetWorld,
): void {
  const bx = world ? world.halfX - 0.5 : SERVER.bound;
  const bz = world ? world.halfZ - 0.5 : SERVER.bound;
  let tx = Math.max(-bx, Math.min(bx, server.x + velocity.x * lagS));
  let tz = Math.max(-bz, Math.min(bz, server.z + velocity.z * lagS));
  // avec une carte, ne jamais viser l'intérieur d'un mur : on se contente de la position du serveur
  if (world && blockerTop(world, tx, s.y, tz) > -Infinity) {
    tx = server.x;
    tz = server.z;
  }
  const err = Math.hypot(tx - s.x, tz - s.z);
  if (err > SNAP_DISTANCE || Math.abs(server.y - s.y) > SNAP_DISTANCE) {
    s.x = server.x;
    s.y = server.y;
    s.z = server.z;
    s.vy = 0;
    s.grounded = world ? Math.abs(server.y - floorBelow(world, server.x, server.y, server.z)) <= 0.1 : server.y <= 0;
    return;
  }
  s.x += (tx - s.x) * BLEND;
  s.z += (tz - s.z) * BLEND;
}

export interface PlayerSample { x: number; y: number; z: number; vx: number; vy: number; vz: number }
interface Frame { t: number; players: Map<string, PlayerSample> }

/** Retard d'affichage des autres joueurs (ms) : de quoi toujours avoir deux snapshots à interpoler. */
export const INTERP_DELAY_MS = 100;
const MAX_EXTRAPOLATION_MS = 150;
const KEEP = 24;

/** Historique de snapshots pour interpoler les positions des autres joueurs. */
export class SnapshotBuffer {
  private frames: Frame[] = [];

  push(serverTimeMs: number, players: Map<string, PlayerSample>): void {
    const last = this.frames[this.frames.length - 1];
    if (last && serverTimeMs <= last.t) return;
    this.frames.push({ t: serverTimeMs, players });
    if (this.frames.length > KEEP) this.frames.shift();
  }

  clear(): void {
    this.frames.length = 0;
  }

  /** Position de chaque joueur présent dans le dernier snapshot, au temps serveur `t`. */
  sample(t: number, out = new Map<string, PlayerSample>()): Map<string, PlayerSample> {
    const n = this.frames.length;
    if (n === 0) { out.clear(); return out; }
    const newest = this.frames[n - 1]!;
    for (const id of out.keys()) if (!newest.players.has(id)) out.delete(id);
    let a = this.frames[0]!;
    let b = newest;
    for (let i = n - 1; i > 0; i--) {
      if (this.frames[i - 1]!.t <= t) {
        a = this.frames[i - 1]!;
        b = this.frames[i]!;
        break;
      }
    }
    const extraDt = Math.min(Math.max(0, t - newest.t), MAX_EXTRAPOLATION_MS) / 1000;
    const k = b.t === a.t ? 1 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    for (const [id, pb] of newest.players) {
      let sample = out.get(id);
      if (!sample) { sample = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }; out.set(id, sample); }
      if (t >= newest.t) {
        Object.assign(sample, pb);
        sample.x = pb.x + pb.vx * extraDt; sample.y = Math.max(0, pb.y + pb.vy * extraDt); sample.z = pb.z + pb.vz * extraDt;
        continue;
      }
      const pa = a.players.get(id);
      const pe = b.players.get(id);
      if (!pa || !pe) {
        Object.assign(sample, pb);
        continue;
      }
      Object.assign(sample, {
        x: pa.x + (pe.x - pa.x) * k,
        y: pa.y + (pe.y - pa.y) * k,
        z: pa.z + (pe.z - pa.z) * k,
        vx: pe.vx,
        vy: pe.vy,
        vz: pe.vz,
      });
    }
    return out;
  }
}

/** Estime l'horloge du serveur (temps simulé) à partir des snapshots reçus. */
export class ServerClock {
  private offset: number | null = null;

  /** À appeler à chaque snapshot : `nowMs` = horloge locale monotone. */
  observe(serverTimeMs: number, nowMs: number): void {
    const o = serverTimeMs - nowMs;
    this.offset = this.offset === null ? o : this.offset + (o - this.offset) * 0.1;
  }

  now(nowMs: number): number {
    return nowMs + (this.offset ?? 0);
  }
}
