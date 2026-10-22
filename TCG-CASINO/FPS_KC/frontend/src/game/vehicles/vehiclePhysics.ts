import type { Aabb } from '../world/collision';

export type VehicleKind = 'moto' | 'suv' | 'racer';

export interface VehicleSpec {
  name: string;
  maxHp: number;
  /** m/s */
  maxSpeed: number;
  accel: number;
  brake: number;
  /** vitesse max en marche arrière */
  reverseMax: number;
  /** rad/s de rotation à pleine direction */
  steerRate: number;
  /** adhérence latérale : grand = colle à la route, petit = dérive */
  grip: number;
  drag: number;
  length: number;
  width: number;
  /** PV perdus par m/s d'impact au-delà de `CRASH_FREE_SPEED` */
  crash: number;
}

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  moto: {
    name: 'MOTO', maxHp: 70, maxSpeed: 28, accel: 17, brake: 26, reverseMax: 4,
    steerRate: 2.7, grip: 7, drag: 0.02, length: 2, width: 0.8, crash: 8,
  },
  suv: {
    name: 'SUV', maxHp: 260, maxSpeed: 18, accel: 9, brake: 20, reverseMax: 6,
    steerRate: 1.5, grip: 5.5, drag: 0.02, length: 4.6, width: 2, crash: 3,
  },
  racer: {
    name: 'VOITURE DE COURSE', maxHp: 120, maxSpeed: 38, accel: 22, brake: 30, reverseMax: 7,
    steerRate: 1.9, grip: 3.6, drag: 0.02, length: 4.2, width: 1.9, crash: 6,
  },
};

export const CRASH_FREE_SPEED = 5;
const RESTITUTION = 0.25;

export interface VehicleBody {
  x: number;
  z: number;
  /** cap : 0 = vers -Z, positif = vers la gauche */
  heading: number;
  vx: number;
  vz: number;
  /** direction lissée (-1 gauche .. 1 droite) */
  steer: number;
  /** vitesse signée le long du cap */
  speed: number;
  /** distance parcourue (rotation des roues) */
  odometer: number;
}

export interface DriveInput {
  /** -1 (marche arrière / frein) .. 1 (accélère) */
  throttle: number;
  /** -1 gauche .. 1 droite */
  steer: number;
  handbrake: boolean;
}

export function createBody(x: number, z: number, heading: number): VehicleBody {
  return { x, z, heading, vx: 0, vz: 0, steer: 0, speed: 0, odometer: 0 };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Volumes qui arrêtent un véhicule : ni sols bas, ni plafonds. */
export function vehicleBlockers(boxes: readonly Aabb[]): Aabb[] {
  return boxes.filter((b) => b.maxY > 0.55 && b.minY < 1.7);
}

/** Centres des cercles qui approximent l'emprise (le long du cap). */
export function footprintOffsets(spec: VehicleSpec): number[] {
  const d = spec.length / 2 - spec.width / 2;
  return spec.length > 3.5 ? [-d, 0, d] : [-d, d];
}

/**
 * Pas de simulation « arcade » : accélération/freinage le long du cap, adhérence latérale,
 * direction qui s'atténue avec la vitesse, collisions cercles ↔ boîtes.
 * Retourne la vitesse d'impact la plus forte du pas (0 sans collision).
 */
export function stepVehicle(
  b: VehicleBody,
  spec: VehicleSpec,
  input: DriveInput,
  dt: number,
  blockers: readonly Aabb[],
): number {
  const sin = Math.sin(b.heading);
  const cos = Math.cos(b.heading);
  const fx = -sin;
  const fz = -cos;
  const rx = cos;
  const rz = -sin;

  let vF = b.vx * fx + b.vz * fz;
  let vR = b.vx * rx + b.vz * rz;

  const t = clamp(input.throttle, -1, 1);
  if (t > 0) {
    if (vF < -0.5) vF += spec.brake * t * dt;
    else vF += spec.accel * t * dt * Math.max(0, 1 - vF / spec.maxSpeed);
  } else if (t < 0) {
    if (vF > 0.5) vF -= spec.brake * -t * dt;
    else vF -= spec.accel * 0.6 * -t * dt * Math.max(0, 1 - -vF / spec.reverseMax);
  } else {
    // roue libre : le frottement ramène doucement à l'arrêt
    const slow = 2.2 * dt;
    vF = Math.abs(vF) <= slow ? 0 : vF - Math.sign(vF) * slow;
  }
  vF -= vF * spec.drag * dt;
  if (input.handbrake) vF *= Math.exp(-1.7 * dt);
  vR *= Math.exp(-(input.handbrake ? spec.grip * 0.22 : spec.grip) * dt);

  b.steer += (clamp(input.steer, -1, 1) - b.steer) * Math.min(1, dt * 8);
  const speedFactor = clamp(vF / 4, -1, 1) * (1 - 0.45 * Math.min(1, Math.abs(vF) / spec.maxSpeed));
  b.heading -= b.steer * spec.steerRate * speedFactor * (input.handbrake ? 1.5 : 1) * dt;

  b.vx = fx * vF + rx * vR;
  b.vz = fz * vF + rz * vR;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.odometer += vF * dt;

  const impact = collide(b, spec, blockers);
  const nf = -Math.sin(b.heading);
  const nz = -Math.cos(b.heading);
  b.speed = b.vx * nf + b.vz * nz;
  return impact;
}

/** Repousse les cercles de l'emprise hors des boîtes ; renvoie l'impact maximal. */
function collide(b: VehicleBody, spec: VehicleSpec, blockers: readonly Aabb[]): number {
  const r = spec.width / 2 + 0.05;
  const offsets = footprintOffsets(spec);
  let impact = 0;
  for (let pass = 0; pass < 2; pass++) {
    const fx = -Math.sin(b.heading);
    const fz = -Math.cos(b.heading);
    for (const off of offsets) {
      const cx = b.x + fx * off;
      const cz = b.z + fz * off;
      for (let i = 0; i < blockers.length; i++) {
        const box = blockers[i]!;
        if (cx < box.minX - r || cx > box.maxX + r || cz < box.minZ - r || cz > box.maxZ + r) continue;
        const px = clamp(cx, box.minX, box.maxX);
        const pz = clamp(cz, box.minZ, box.maxZ);
        let dx = cx - px;
        let dz = cz - pz;
        let d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-6) {
          // centre dans la boîte : sortie par la face la plus proche
          const l = cx - box.minX;
          const rr = box.maxX - cx;
          const f = cz - box.minZ;
          const bk = box.maxZ - cz;
          const m = Math.min(l, rr, f, bk);
          dx = m === l ? -1 : m === rr ? 1 : 0;
          dz = m === f ? -1 : m === bk ? 1 : 0;
          if (dx === 0 && dz === 0) dz = 1;
          d = -m;
        }
        const n = Math.hypot(dx, dz) || 1;
        const nx = dx / n;
        const nzz = dz / n;
        const pen = r - d;
        b.x += nx * pen;
        b.z += nzz * pen;
        const vn = b.vx * nx + b.vz * nzz;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          b.vx -= (1 + RESTITUTION) * vn * nx;
          b.vz -= (1 + RESTITUTION) * vn * nzz;
        }
      }
    }
  }
  return impact;
}

/** Vrai si l'emprise du véhicule (marge incluse) touche un obstacle. */
export function footprintBlocked(
  x: number, z: number, heading: number, spec: VehicleSpec, blockers: readonly Aabb[], margin = 0.4,
): boolean {
  const r = spec.width / 2 + margin;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  for (const off of footprintOffsets(spec)) {
    const cx = x + fx * off;
    const cz = z + fz * off;
    for (const box of blockers) {
      const px = clamp(cx, box.minX, box.maxX);
      const pz = clamp(cz, box.minZ, box.maxZ);
      if (Math.hypot(cx - px, cz - pz) < r) return true;
    }
  }
  return false;
}

/** PV perdus pour un impact à cette vitesse. */
export function crashDamage(spec: VehicleSpec, impact: number): number {
  return Math.max(0, impact - CRASH_FREE_SPEED) * spec.crash;
}
