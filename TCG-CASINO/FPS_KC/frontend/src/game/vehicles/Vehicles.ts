import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { NavGrid } from '../bots/navGrid';
import type { Aabb } from '../world/collision';
import type { MapDef } from '../world/mapTypes';
import { Effects } from './Effects';
import {
  createBody, crashDamage, footprintBlocked, SPECS, stepVehicle, vehicleBlockers,
  type DriveInput, type VehicleBody, type VehicleKind, type VehicleSpec,
} from './vehiclePhysics';
import { createVehicleView, type VehicleView } from './vehicleModels';

/** PV retirés par point de dégât d'une arme du joueur. */
const DAMAGE_SCALE = 8;
export const EXPLOSION_RADIUS = 9;
const SMOKE_BELOW = 0.45;
const FIRE_BELOW = 0.2;
const RESPAWN_DELAY = 40;
const CHAIN_DELAY = 0.18;
/** au-delà de cette vitesse, un véhicule renverse ce qu'il touche */
const RUN_OVER_SPEED = 5;
export const KINDS: readonly VehicleKind[] = ['moto', 'suv', 'racer'];

export interface Vehicle {
  readonly id: number;
  readonly kind: VehicleKind;
  readonly spec: VehicleSpec;
  readonly body: VehicleBody;
  readonly view: VehicleView;
  hp: number;
  exploded: boolean;
  occupied: boolean;
  /** consigne de conduite (renseignée par le joueur ; sinon frein à main) */
  readonly input: DriveInput;
  respawnIn: number;
  flash: number;
  smokeTimer: number;
  burnTimer: number;
  lastOdo: number;
}

export interface VehiclesOptions {
  scene: THREE.Scene;
  style: RenderStyle;
  map: MapDef;
  boxes: readonly Aabb[];
  /** explosion d'un véhicule : dégâts au joueur, aux bots… (les autres véhicules sont gérés ici) */
  onExplosion(x: number, z: number, radius: number, vehicle: Vehicle): void;
  /** véhicule lancé sur un point : renverser ce qui s'y trouve ; retourne le nombre de victimes */
  onRunOver(x: number, z: number, speed: number, vehicle: Vehicle): void;
  /** choc contre un décor : pour la secousse de caméra, etc. */
  onCrash?(vehicle: Vehicle, impact: number): void;
}

const _v = new THREE.Vector3();

/**
 * Motos, SUV et voitures de course : placement sur la carte, conduite, PV, dégâts, explosions en chaîne.
 * Les épaves restent sur place puis un nouveau véhicule apparaît ailleurs.
 */
export class Vehicles {
  readonly list: Vehicle[] = [];
  private readonly nav: NavGrid;
  private readonly blockers: Aabb[];
  private readonly effects: Effects;
  private readonly byMesh = new Map<THREE.Object3D, Vehicle>();
  private readonly active: THREE.Mesh[] = [];
  private readonly pending: { vehicle: Vehicle; delay: number; x: number; z: number }[] = [];
  private nextId = 0;

  constructor(private readonly opts: VehiclesOptions) {
    const { map } = opts;
    this.blockers = vehicleBlockers(opts.boxes);
    this.nav = new NavGrid(opts.boxes, map.halfX, map.halfZ);
    this.nav.markReachable(map.spawn.x, map.spawn.z);
    this.effects = new Effects(opts.scene, opts.style);
    for (const kind of KINDS) this.spawn(kind);
  }

  private spawn(kind: VehicleKind): Vehicle | null {
    const { map } = this.opts;
    const spec = SPECS[kind];
    let best: { x: number; z: number; h: number; score: number } | null = null;
    for (let i = 0; i < 120; i++) {
      const p = this.nav.randomReachable(Math.random);
      if (!p) break;
      const h = Math.random() * Math.PI * 2;
      if (footprintBlocked(p.x, p.z, h, spec, this.blockers, 0.7)) continue;
      // vrai dégagement : au moins 6 des 8 directions libres à 5 m
      let open = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (this.nav.walkableAt(p.x + Math.cos(a) * 5, p.z + Math.sin(a) * 5)) open++;
      }
      if (open < 6) continue;
      let score = Math.min(Math.hypot(p.x - map.spawn.x, p.z - map.spawn.z), 40);
      for (const o of this.list) score += Math.min(Math.hypot(p.x - o.body.x, p.z - o.body.z), 30) * 0.5;
      if (!best || score > best.score) best = { x: p.x, z: p.z, h, score };
    }
    if (!best) return null;

    const view = createVehicleView(kind, this.opts.style);
    const vehicle: Vehicle = {
      id: this.nextId++, kind, spec, view,
      body: createBody(best.x, best.z, best.h),
      hp: spec.maxHp, exploded: false, occupied: false,
      input: { throttle: 0, steer: 0, handbrake: true },
      respawnIn: 0, flash: 0, smokeTimer: 0, burnTimer: 0, lastOdo: 0,
    };
    view.root.position.set(best.x, map.spawn.y, best.z);
    view.root.rotation.y = best.h;
    this.opts.scene.add(view.root);
    for (const m of view.hitMeshes) this.byMesh.set(m, vehicle);
    this.list.push(vehicle);
    return vehicle;
  }

  private remove(v: Vehicle): void {
    this.opts.scene.remove(v.view.root);
    for (const m of v.view.hitMeshes) this.byMesh.delete(m);
    v.view.dispose();
    this.list.splice(this.list.indexOf(v), 1);
  }

  /** Volumes touchables par les tirs (véhicules intacts et épaves : les balles s'y arrêtent). */
  meshes(): THREE.Mesh[] {
    this.active.length = 0;
    for (const v of this.list) for (const m of v.view.hitMeshes) this.active.push(m);
    return this.active;
  }

  /** Applique un tir du joueur ; `null` si l'objet n'appartient pas à un véhicule. */
  hit(object: THREE.Object3D, damage: number): { vehicle: Vehicle; destroyed: boolean } | null {
    const vehicle = this.byMesh.get(object);
    if (!vehicle) return null;
    if (vehicle.exploded) return { vehicle, destroyed: false };
    return { vehicle, destroyed: this.damage(vehicle, damage * DAMAGE_SCALE) };
  }

  /** Retourne `true` si ce coup détruit le véhicule. */
  damage(v: Vehicle, amount: number): boolean {
    if (v.exploded || amount <= 0) return false;
    v.hp -= amount;
    v.flash = 1;
    if (v.hp > 0) return false;
    v.hp = 0;
    this.explode(v);
    return true;
  }

  /** Véhicule intact et libre le plus proche, dans le rayon d'accès. */
  nearest(x: number, z: number, maxDist: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = maxDist;
    for (const v of this.list) {
      if (v.exploded || v.occupied) continue;
      const d = Math.hypot(v.body.x - x, v.body.z - z) - v.spec.width / 2;
      if (d < bestD) {
        best = v;
        bestD = d;
      }
    }
    return best;
  }

  enter(v: Vehicle): void {
    v.occupied = true;
    v.view.setOccupied(true);
  }

  /** Libère le véhicule ; retourne un point de sortie dégagé (côté gauche, droit, puis derrière). */
  exit(v: Vehicle): { x: number; z: number } {
    v.occupied = false;
    v.view.setOccupied(false);
    v.input.throttle = 0;
    v.input.steer = 0;
    v.input.handbrake = true;
    const { x, z, heading } = v.body;
    const rx = Math.cos(heading);
    const rz = -Math.sin(heading);
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const gap = v.spec.width / 2 + 1;
    const candidates: [number, number][] = [
      [x - rx * gap, z - rz * gap],
      [x + rx * gap, z + rz * gap],
      [x - fx * (v.spec.length / 2 + 1), z - fz * (v.spec.length / 2 + 1)],
      [x + fx * (v.spec.length / 2 + 1), z + fz * (v.spec.length / 2 + 1)],
    ];
    for (const [cx, cz] of candidates) if (this.nav.walkableAt(cx, cz)) return { x: cx, z: cz };
    return { x, z };
  }

  private explode(v: Vehicle): void {
    v.exploded = true;
    v.view.setWreck();
    v.view.flash(0);
    const { x, z } = v.body;
    const y = this.opts.map.spawn.y;
    this.effects.explosion(x, y, z, EXPLOSION_RADIUS);
    v.respawnIn = RESPAWN_DELAY;
    v.input.throttle = 0;
    v.body.vx = 0;
    v.body.vz = 0;
    this.opts.onExplosion(x, z, EXPLOSION_RADIUS, v);
    // réaction en chaîne : les véhicules proches sont touchés avec un léger retard
    for (const o of this.list) {
      if (o === v || o.exploded) continue;
      const d = Math.hypot(o.body.x - x, o.body.z - z);
      if (d < EXPLOSION_RADIUS) this.pending.push({ vehicle: o, delay: CHAIN_DELAY + d * 0.03, x, z });
    }
  }

  /** Distance de l'épicentre → dégâts (pleins au centre, nuls au bord). */
  static blastDamage(distance: number, radius: number, max: number): number {
    return distance >= radius ? 0 : max * (1 - distance / radius);
  }

  update(dt: number): void {
    const groundY = this.opts.map.spawn.y;

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      p.delay -= dt;
      if (p.delay > 0) continue;
      this.pending.splice(i, 1);
      const o = p.vehicle;
      if (o.exploded || !this.list.includes(o)) continue;
      const d = Math.hypot(o.body.x - p.x, o.body.z - p.z);
      this.damage(o, Vehicles.blastDamage(d, EXPLOSION_RADIUS, 200) + 40);
    }

    for (const v of this.list.slice()) {
      const b = v.body;
      if (v.exploded) {
        v.respawnIn -= dt;
        this.burn(v, dt);
        if (v.respawnIn <= 0) {
          this.remove(v);
          this.spawn(v.kind);
        }
        continue;
      }

      const input = v.occupied ? v.input : IDLE;
      const impact = stepVehicle(b, v.spec, input, dt, this.blockers);
      if (impact > 0) {
        this.opts.onCrash?.(v, impact);
        const dmg = crashDamage(v.spec, impact);
        if (dmg > 0) this.damage(v, dmg);
      }
      if (v.exploded) continue;

      // renverse ce qui se trouve devant le pare-chocs
      if (Math.abs(b.speed) > RUN_OVER_SPEED) {
        const dir = Math.sign(b.speed);
        const reach = v.spec.length / 2 + 0.3;
        this.opts.onRunOver(b.x - Math.sin(b.heading) * reach * dir, b.z - Math.cos(b.heading) * reach * dir, Math.abs(b.speed), v);
      }

      v.view.root.position.set(b.x, groundY, b.z);
      v.view.root.rotation.y = b.heading;
      v.view.setSteer(b.steer);
      v.view.spin(b.odometer - v.lastOdo);
      v.lastOdo = b.odometer;
      v.view.lean(-b.steer * Math.min(1, Math.abs(b.speed) / 12) * 0.35);
      v.flash = Math.max(0, v.flash - dt * 5);
      v.view.flash(v.flash * 0.6);
      this.burn(v, dt);
      v.view.root.updateMatrixWorld(true);
    }
    this.effects.update(dt);
  }

  private burn(v: Vehicle, dt: number): void {
    const ratio = v.exploded ? 0 : v.hp / v.spec.maxHp;
    if (!v.exploded && ratio > SMOKE_BELOW) return;
    _v.copy(v.view.engine).applyMatrix4(v.view.root.matrixWorld);
    v.smokeTimer -= dt;
    if (v.smokeTimer <= 0) {
      v.smokeTimer = v.exploded ? 0.12 : 0.07 + ratio * 0.2;
      this.effects.smoke(_v.x, _v.y, _v.z);
    }
    v.burnTimer -= dt;
    if (v.burnTimer <= 0 && (v.exploded || ratio < FIRE_BELOW)) {
      v.burnTimer = v.exploded ? 0.09 : 0.14;
      this.effects.fire(_v.x, _v.y - 0.1, _v.z);
    }
  }

  dispose(): void {
    for (const v of this.list) {
      this.opts.scene.remove(v.view.root);
      v.view.dispose();
    }
    this.list.length = 0;
    this.byMesh.clear();
    this.effects.dispose();
  }
}

const IDLE: DriveInput = { throttle: 0, steer: 0, handbrake: true };
