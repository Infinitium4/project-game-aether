import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { Effects } from '../vehicles/Effects';

export type ProjectileKind = 'rocket' | 'grenade';

/** Rayon (m) et dégâts maximum au centre de chaque explosion. */
export const BLAST: Record<ProjectileKind, { radius: number; damage: number }> = {
  rocket: { radius: 7, damage: 230 },
  grenade: { radius: 5, damage: 150 },
};

const ROCKET_SPEED = 48;
const ROCKET_LIFE = 5;
const GRENADE_SPEED = 26;
const GRENADE_FUSE = 2.4;
const GRAVITY = 17;
const BOUNCE = 0.45;
const FRICTION = 0.78;
const TRAIL_EVERY = 0.025;
const VOID_Y = -30;

interface Projectile {
  kind: ProjectileKind;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  trail: number;
}

export interface ProjectilesOptions {
  scene: THREE.Scene;
  style: RenderStyle;
  /** décor : les grenades y rebondissent, les roquettes y explosent */
  solids: readonly THREE.Object3D[];
  /** cibles, bots et véhicules : tout projectile y explose au contact */
  living(): readonly THREE.Object3D[];
  onExplode(x: number, y: number, z: number, kind: ProjectileKind): void;
}

/**
 * Roquettes (vol droit, explosion à l'impact) et grenades (trajectoire balistique, rebonds,
 * mèche). Les collisions sont des rayons lancés sur le trajet de chaque pas, donc rien ne
 * traverse un mur même à grande vitesse.
 */
export class Projectiles {
  readonly effects: Effects;
  private readonly list: Projectile[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly solidSet: Set<THREE.Object3D>;
  private readonly step = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly rocketMesh: () => THREE.Group;
  private readonly grenadeMesh: () => THREE.Group;

  constructor(private readonly opts: ProjectilesOptions) {
    this.effects = new Effects(opts.scene, opts.style);
    this.solidSet = new Set(opts.solids);
    const toon = opts.style === 'toon';
    const mat = (color: number): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({ color, fog: false });
      this.materials.push(m);
      return m;
    };
    const geo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };
    const body = mat(toon ? 0xff4d5e : 0x9a2f26);
    const metal = mat(toon ? 0x8a9bbd : 0x4a4d52);
    const flame = mat(toon ? 0xffe14d : 0xffc27a);
    const olive = mat(toon ? 0x3d8f5a : 0x3c4a2e);

    const rocketBody = geo(new THREE.CylinderGeometry(0.045, 0.045, 0.36, 12).rotateX(Math.PI / 2));
    const rocketNose = geo(new THREE.CylinderGeometry(0.005, 0.045, 0.14, 12).rotateX(-Math.PI / 2));
    const rocketFlame = geo(new THREE.CylinderGeometry(0.04, 0.005, 0.3, 8).rotateX(-Math.PI / 2));
    this.rocketMesh = () => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(rocketBody, body);
      const n = new THREE.Mesh(rocketNose, metal);
      n.position.z = -0.25;
      const f = new THREE.Mesh(rocketFlame, flame);
      f.position.z = 0.32;
      g.add(b, n, f);
      return g;
    };
    const ball = geo(new THREE.SphereGeometry(0.07, 12, 10));
    const band = geo(new THREE.CylinderGeometry(0.073, 0.073, 0.03, 12));
    this.grenadeMesh = () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(ball, olive), new THREE.Mesh(band, metal));
      return g;
    };
  }

  get active(): number {
    return this.list.length;
  }

  launch(kind: ProjectileKind, from: THREE.Vector3, dir: THREE.Vector3): void {
    const mesh = kind === 'rocket' ? this.rocketMesh() : this.grenadeMesh();
    mesh.position.copy(from);
    this.opts.scene.add(mesh);
    const speed = kind === 'rocket' ? ROCKET_SPEED : GRENADE_SPEED;
    this.list.push({ kind, mesh, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), age: 0, trail: 0 });
  }

  update(dt: number): void {
    this.effects.update(dt);
    if (this.list.length === 0) return;
    const living = this.opts.living();
    const targets = [...this.opts.solids, ...living];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]!;
      if (this.advance(p, dt, targets)) {
        this.remove(i);
        const { x, y, z } = p.pos;
        this.effects.explosion(x, y, z, BLAST[p.kind].radius);
        this.opts.onExplode(x, y, z, p.kind);
      } else if (p.pos.y < VOID_Y) {
        this.remove(i);
      }
    }
  }

  /** Fait avancer un projectile ; `true` s'il explose pendant ce pas. */
  private advance(p: Projectile, dt: number, targets: THREE.Object3D[]): boolean {
    p.age += dt;
    const rocket = p.kind === 'rocket';
    if (rocket ? p.age > ROCKET_LIFE : p.age > GRENADE_FUSE) return true;
    if (!rocket) p.vel.y -= GRAVITY * dt;

    const len = p.vel.length() * dt;
    if (len > 1e-6) {
      this.step.copy(p.vel).normalize();
      this.raycaster.set(p.pos, this.step);
      this.raycaster.far = len + (rocket ? 0.25 : 0.08);
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      if (hit) {
        if (rocket || !this.solidSet.has(hit.object)) {
          // recule un peu le long de la normale : l'explosion éclate devant la surface
          p.pos.copy(hit.point);
          if (hit.face) p.pos.addScaledVector(this.worldNormal(hit), 0.15);
          return true;
        }
        this.bounce(p, hit);
      } else {
        p.pos.addScaledVector(p.vel, dt);
      }
    }

    p.mesh.position.copy(p.pos);
    if (rocket) {
      p.mesh.lookAt(this.look.copy(p.pos).sub(p.vel));
      p.trail -= dt;
      if (p.trail <= 0) {
        p.trail = TRAIL_EVERY;
        this.effects.smoke(p.pos.x - this.step.x * 0.4, p.pos.y - this.step.y * 0.4, p.pos.z - this.step.z * 0.4);
        this.effects.fire(p.pos.x - this.step.x * 0.3, p.pos.y - this.step.y * 0.3, p.pos.z - this.step.z * 0.3);
      }
    } else {
      p.mesh.rotation.x += dt * 9;
      p.mesh.rotation.z += dt * 6;
    }
    return false;
  }

  /** Rebond d'une grenade : réflexion sur la normale, un peu d'énergie perdue. */
  private bounce(p: Projectile, hit: THREE.Intersection): void {
    const n = this.worldNormal(hit);
    p.pos.copy(hit.point).addScaledVector(n, 0.075);
    const vn = p.vel.dot(n);
    p.vel.addScaledVector(n, -vn); // composante tangentielle
    p.vel.multiplyScalar(FRICTION);
    p.vel.addScaledVector(n, -vn * BOUNCE);
    if (p.vel.lengthSq() < 0.4) p.vel.set(0, 0, 0);
  }

  private worldNormal(hit: THREE.Intersection): THREE.Vector3 {
    const n = this.normal.copy(hit.face!.normal).transformDirection(hit.object.matrixWorld);
    if (n.dot(this.raycaster.ray.direction) > 0) n.negate();
    return n;
  }

  private remove(index: number): void {
    const [p] = this.list.splice(index, 1);
    if (p) this.opts.scene.remove(p.mesh);
  }

  dispose(): void {
    while (this.list.length) this.remove(this.list.length - 1);
    this.effects.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
