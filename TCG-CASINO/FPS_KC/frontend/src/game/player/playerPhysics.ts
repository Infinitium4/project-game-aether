import { overlaps, type Aabb } from '../world/collision';

export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;

export const MAX_SPEED = 5.2;
const SPRINT_MULT = 1.5;
const GROUND_ACCEL = 38;
const AIR_ACCEL = 5;
const JUMP_SPEED = 7.1;
const GRAVITY = 22;
const MAX_FALL = 50;
/** Hauteur maximale franchie automatiquement en marchant (marche d'escalier). */
export const STEP_HEIGHT = 0.5;
/** Pénétration verticale maximale corrigée en un pas (> plus grande chute en un pas : 50 m/s ÷ 60). */
const MAX_PENETRATION = 1;

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
}

export interface MoveIntent {
  /** -1..1, avant positif */
  forward: number;
  /** -1..1, droite positive */
  strafe: number;
  jump: boolean;
  sprint: boolean;
  yaw: number;
}

export function createPlayerState(x: number, y: number, z: number): PlayerState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, onGround: false };
}

const probe: Aabb = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

function setProbe(s: PlayerState): void {
  probe.minX = s.x - PLAYER_RADIUS;
  probe.maxX = s.x + PLAYER_RADIUS;
  probe.minY = s.y;
  probe.maxY = s.y + PLAYER_HEIGHT;
  probe.minZ = s.z - PLAYER_RADIUS;
  probe.maxZ = s.z + PLAYER_RADIUS;
}

/** Vol (chute libre, planeur) : vitesse horizontale visée et réactivité ; la gravité et `vy` sont gérées par l'appelant. */
export interface AirMode {
  speed: number;
  accel: number;
}

/** Avance le joueur d'un pas fixe `dt`. Mute `s` (aucune allocation). */
export function stepPlayer(s: PlayerState, intent: MoveIntent, dt: number, boxes: readonly Aabb[], air?: AirMode): void {
  // direction souhaitée dans le repère monde (yaw 0 = regarde vers -Z)
  const sin = Math.sin(intent.yaw);
  const cos = Math.cos(intent.yaw);
  let wx = -sin * intent.forward + cos * intent.strafe;
  let wz = -cos * intent.forward - sin * intent.strafe;
  const len = Math.hypot(wx, wz);
  if (len > 1) {
    wx /= len;
    wz /= len;
  }
  const speed = air ? air.speed : MAX_SPEED * (intent.sprint ? SPRINT_MULT : 1);
  const accel = (air ? air.accel : s.onGround ? GROUND_ACCEL : AIR_ACCEL) * dt;
  s.vx = approach(s.vx, wx * speed, accel);
  s.vz = approach(s.vz, wz * speed, accel);

  if (!air) {
    if (intent.jump && s.onGround) {
      s.vy = JUMP_SPEED;
      s.onGround = false;
    }
    s.vy = Math.max(s.vy - GRAVITY * dt, -MAX_FALL);
  }

  s.x += s.vx * dt;
  resolve(s, boxes, 0);
  s.z += s.vz * dt;
  resolve(s, boxes, 2);
  s.y += s.vy * dt;
  s.onGround = false;
  resolve(s, boxes, 1);
}

function approach(v: number, target: number, maxDelta: number): number {
  if (v < target) return Math.min(v + maxDelta, target);
  return Math.max(v - maxDelta, target);
}

function resolve(s: PlayerState, boxes: readonly Aabb[], axis: 0 | 1 | 2): void {
  setProbe(s);
  // montée cumulée dans cet appel : une marche franchie ne peut pas en entraîner d'autres en cascade
  let lifted = 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (!overlaps(probe, b)) continue;
    if (axis !== 1 && s.onGround) {
      // seul un bloc qui descend jusqu'aux pieds est une marche (pas un linteau ni une dalle suspendue)
      const rise = b.maxY - s.y;
      if (rise > 0 && rise + lifted <= STEP_HEIGHT && b.minY <= s.y + 0.1) {
        s.y = b.maxY;
        lifted += rise;
        setProbe(s);
        i = -1; // la montée peut recouvrir un bloc déjà examiné : on rescanne
        continue;
      }
    }
    if (axis === 0) {
      s.x = s.vx > 0 ? b.minX - PLAYER_RADIUS : b.maxX + PLAYER_RADIUS;
      s.vx = 0;
    } else if (axis === 2) {
      s.z = s.vz > 0 ? b.minZ - PLAYER_RADIUS : b.maxZ + PLAYER_RADIUS;
      s.vz = 0;
    } else if (s.vy > 0) {
      if (probe.maxY - b.minY > MAX_PENETRATION) continue;
      s.y = b.minY - PLAYER_HEIGHT;
      s.vy = 0;
    } else {
      // enfoncé de plus d'un pas de chute : bloc d'une autre colonne, pas un sol sous les pieds
      if (b.maxY - s.y > MAX_PENETRATION) continue;
      s.y = b.maxY;
      s.vy = 0;
      s.onGround = true;
    }
    setProbe(s);
  }
}
