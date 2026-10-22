import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import { toonGradient } from '../world/surfaces';
import type { Aabb } from '../world/collision';
import type { MapDef } from '../world/mapTypes';
import type { Tracers } from '../weapons/Tracers';
import { createWeaponModel, type BotWeaponId, type WeaponModel } from '../weapons/weaponModels';
import { BotAgent, SKILLS, type BotSkill, type BotTarget, type BotWorld } from './botAgent';
import { lineOfSight } from './geometry';
import { NavGrid } from './navGrid';

/** PV retirés à un bot par point de dégât de l'arme du joueur ; la tête compte double et demi. */
const DAMAGE_SCALE = 20;
const HEAD_MULT = 2.5;
const RESPAWN_DELAY = 4;
const MIN_SPAWN_DISTANCE = 18;
const OUTLINE = 0.012;
const WEAPONS: readonly BotWeaponId[] = ['ak', 'ak', 'pistol', 'shotgun'];

interface Palette {
  shirt: number;
  pants: number;
  skin: number;
  cap: number;
}

const TOON_PALETTES: Palette[] = [
  { shirt: 0xff4d5e, pants: 0x2b3350, skin: 0xffd2a8, cap: 0x141836 },
  { shirt: 0xffa63d, pants: 0x2b3350, skin: 0xf3b98a, cap: 0x7a3d00 },
  { shirt: 0x9b5cff, pants: 0x2b3350, skin: 0xffd2a8, cap: 0x3a1d80 },
  { shirt: 0x2fd18a, pants: 0x2b3350, skin: 0xe0a074, cap: 0x0f5e3d },
  { shirt: 0xff6fb5, pants: 0x2b3350, skin: 0xffd2a8, cap: 0x8a1f5a },
];
const REAL_PALETTES: Palette[] = [
  { shirt: 0x5a4a3a, pants: 0x2a2c2e, skin: 0xb88f72, cap: 0x1d1e20 },
  { shirt: 0x4a5240, pants: 0x30332f, skin: 0x9c7456, cap: 0x23261f },
  { shirt: 0x3d4550, pants: 0x25282b, skin: 0xc29a7f, cap: 0x15171a },
  { shirt: 0x55433b, pants: 0x2a2c2e, skin: 0x8a6249, cap: 0x1d1e20 },
  { shirt: 0x4b4f55, pants: 0x2a2c2e, skin: 0xb88f72, cap: 0x2c2118 },
];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const FORWARD = new THREE.Vector3(0, 0, 1);

/** Silhouette d'un bot : primitives, contour par coque inversée en toon, matériaux PBR en réaliste. */
class BotView {
  readonly root = new THREE.Group();
  readonly hitMeshes: { mesh: THREE.Mesh; head: boolean }[] = [];
  private readonly upper = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private weapon: WeaponModel | null = null;
  private fall = 0;

  constructor(
    private readonly style: RenderStyle,
    palette: Palette,
    private readonly outline: THREE.MeshBasicMaterial | null,
  ) {
    this.root.rotation.order = 'YXZ';
    this.upper.position.set(0, 1.3, 0);
    this.root.add(this.upper);

    const shirt = this.material(palette.shirt, 0.9);
    const pants = this.material(palette.pants, 0.9);
    const skin = this.material(palette.skin, 0.8);
    const cap = this.material(palette.cap, 0.7);

    this.mesh(this.root, (g) => new THREE.BoxGeometry(0.46 + g, 0.56 + g, 0.26 + g), shirt, [0, 1.13, 0], 'body');
    this.mesh(this.upper, (g) => new THREE.SphereGeometry(0.15 + g / 2, 16, 12), skin, [0, 0.28, 0], 'head');
    this.mesh(this.upper, (g) => new THREE.BoxGeometry(0.31 + g, 0.07 + g, 0.34 + g), cap, [0, 0.4, -0.02], 'head');
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.11, 0.85, 0);
      this.mesh(leg, (g) => new THREE.BoxGeometry(0.18 + g, 0.85 + g, 0.21 + g), pants, [0, -0.425, 0], 'body');
      this.root.add(leg);
      this.legs.push(leg);
    }
    // bras : de l'épaule à la main, dans le repère du buste (qui se penche avec la visée)
    this.limb(shirt, [0.25, 0.05, 0], [0.12, -0.05, -0.14], 0.11);
    this.limb(shirt, [-0.25, 0.05, 0], [0.1, -0.03, -0.46], 0.11);
  }

  setWeapon(id: BotWeaponId): void {
    if (this.weapon) {
      this.upper.remove(this.weapon.root);
      this.weapon.dispose();
    }
    this.weapon = createWeaponModel(id, this.style);
    this.weapon.root.position.set(0.12, -0.05, -0.1);
    this.weapon.root.scale.setScalar(0.85);
    this.weapon.root.rotation.y = 0.04;
    this.upper.add(this.weapon.root);
  }

  /** Pose du corps : position, cap, inclinaison de la visée, balancement des jambes, chute. */
  sync(a: BotAgent, dt: number): void {
    const b = a.body;
    this.root.position.set(b.x, b.y, b.z);
    this.root.rotation.y = a.yaw;
    this.upper.rotation.x = a.pitch;
    if (a.alive) {
      this.fall = Math.max(0, this.fall - dt * 4);
      const amp = Math.min(1, Math.hypot(b.vx, b.vz) / 4) * 0.7;
      this.legs[0]!.rotation.x = Math.sin(a.walkPhase) * amp;
      this.legs[1]!.rotation.x = -Math.sin(a.walkPhase) * amp;
    } else {
      this.fall = Math.min(1, this.fall + dt * 3);
      this.legs.forEach((l) => (l.rotation.x = 0));
    }
    this.root.rotation.x = this.fall * (Math.PI / 2);
    this.root.position.y += this.fall * 0.12;
  }

  dispose(): void {
    this.weapon?.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }

  private material(color: number, roughness: number): THREE.Material {
    const m =
      this.style === 'toon'
        ? new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() })
        : new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 });
    this.materials.push(m);
    return m;
  }

  private mesh(
    parent: THREE.Object3D,
    make: (grow: number) => THREE.BufferGeometry,
    material: THREE.Material,
    at: readonly [number, number, number],
    hit: 'body' | 'head' | 'none',
  ): THREE.Mesh {
    const geometry = make(0);
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.castShadow = true;
    if (this.outline) {
      const hull = make(OUTLINE * 2);
      this.geometries.push(hull);
      mesh.add(new THREE.Mesh(hull, this.outline));
    }
    parent.add(mesh);
    if (hit !== 'none') this.hitMeshes.push({ mesh, head: hit === 'head' });
    return mesh;
  }

  private limb(material: THREE.Material, from: readonly [number, number, number], to: readonly [number, number, number], thick: number): void {
    _a.set(...from);
    _b.set(...to).sub(_a);
    const len = _b.length();
    // les bras ne servent pas de cible : seuls le tronc, les jambes et la tête comptent
    const m = this.mesh(this.upper, (g) => new THREE.BoxGeometry(thick + g, thick + g, len + g), material, [0, 0, 0], 'none');
    m.position.copy(_a).addScaledVector(_b, 0.5);
    m.quaternion.copy(_q.setFromUnitVectors(FORWARD, _b.normalize()));
  }
}

export interface BotsOptions {
  scene: THREE.Scene;
  style: RenderStyle;
  map: MapDef;
  boxes: readonly Aabb[];
  count: number;
  skill: BotSkill;
  tracers: Tracers;
  /** dégâts reçus par le joueur (déjà pondérés par la distance / la tête) */
  onPlayerHit(damage: number, headshot: boolean): void;
}

export interface BotPlayerState {
  x: number;
  y: number;
  z: number;
  alive: boolean;
  /** le joueur vient de tirer : les bots proches l'entendent */
  fired: boolean;
}

export interface BotHitResult {
  killed: boolean;
  head: boolean;
}

/**
 * Adversaires contrôlés par ordinateur : un `BotAgent` (cerveau) et un `BotView` (silhouette) par bot,
 * sur une grille de navigation dérivée des volumes pleins de la carte. Réapparition automatique.
 */
export class Bots {
  readonly count: number;
  private readonly nav: NavGrid;
  private readonly agents: BotAgent[] = [];
  private readonly views: BotView[] = [];
  private readonly byMesh = new Map<THREE.Object3D, { agent: BotAgent; head: boolean }>();
  private readonly outline: THREE.MeshBasicMaterial | null;
  private readonly active: THREE.Mesh[] = [];
  private readonly target: BotTarget = { x: 0, y: 0, z: 0, alive: false, lastShotAt: -10 };
  private readonly world: BotWorld;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private time = 0;

  constructor(private readonly opts: BotsOptions) {
    this.count = opts.count;
    const { map } = opts;
    this.nav = new NavGrid(opts.boxes, map.halfX, map.halfZ);
    this.nav.markReachable(map.spawn.x, map.spawn.z);
    this.outline = opts.style === 'toon' ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;

    this.world = {
      target: this.target,
      boxes: opts.boxes,
      nav: this.nav,
      time: 0,
      rng: Math.random,
      onTracer: (ox, oy, oz, ex, ey, ez) => {
        this.from.set(ox, oy, oz);
        this.to.set(ex, ey, ez);
        opts.tracers.spawn(this.from, this.to);
      },
      onHitPlayer: (damage, headshot) => opts.onPlayerHit(damage, headshot),
    };

    const palettes = opts.style === 'toon' ? TOON_PALETTES : REAL_PALETTES;
    for (let i = 0; i < opts.count; i++) {
      const agent = new BotAgent(i, SKILLS[opts.skill]);
      const view = new BotView(opts.style, palettes[i % palettes.length]!, this.outline);
      opts.scene.add(view.root);
      for (const { mesh, head } of view.hitMeshes) this.byMesh.set(mesh, { agent, head });
      this.agents.push(agent);
      this.views.push(view);
      this.respawn(i, map.spawn.x, map.spawn.z);
    }
  }

  /** Volumes touchables par les tirs du joueur (bots vivants uniquement). */
  activeMeshes(): THREE.Mesh[] {
    this.active.length = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (!this.agents[i]!.alive) continue;
      for (const h of this.views[i]!.hitMeshes) this.active.push(h.mesh);
    }
    return this.active;
  }

  isBotMesh(object: THREE.Object3D): boolean {
    return this.byMesh.has(object);
  }

  /** Applique un tir du joueur ; `null` si l'objet n'est pas un bot vivant. */
  hit(object: THREE.Object3D, damage: number): BotHitResult | null {
    const entry = this.byMesh.get(object);
    if (!entry || !entry.agent.alive) return null;
    const killed = entry.agent.takeDamage(damage * DAMAGE_SCALE * (entry.head ? HEAD_MULT : 1), this.target.x, this.target.z);
    return { killed, head: entry.head };
  }

  /** Dégâts de zone (explosion, véhicule lancé) : retourne le nombre de bots tués. */
  damageArea(x: number, z: number, radius: number, maxDamage: number, falloff: boolean): number {
    let kills = 0;
    for (const agent of this.agents) {
      if (!agent.alive) continue;
      const d = Math.hypot(agent.body.x - x, agent.body.z - z);
      if (d >= radius) continue;
      if (agent.takeDamage(falloff ? maxDamage * (1 - d / radius) : maxDamage, x, z)) kills++;
    }
    return kills;
  }

  get alive(): number {
    return this.agents.filter((a) => a.alive).length;
  }

  update(dt: number, player: BotPlayerState): void {
    this.time += dt;
    this.world.time = this.time;
    const t = this.target;
    t.x = player.x;
    t.y = player.y;
    t.z = player.z;
    t.alive = player.alive;
    if (player.fired) t.lastShotAt = this.time;

    for (let i = 0; i < this.agents.length; i++) {
      const agent = this.agents[i]!;
      agent.update(dt, this.world);
      if (!agent.alive && agent.deadTime > RESPAWN_DELAY) this.respawn(i, player.x, player.z);
      this.views[i]!.sync(agent, dt);
      this.views[i]!.root.updateMatrixWorld(true);
    }
  }

  /** Point d'apparition : loin du joueur, hors de sa vue et des autres bots si possible. */
  private respawn(index: number, px: number, pz: number): void {
    const { nav, opts } = this;
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 24; i++) {
      const p = nav.randomReachable(Math.random);
      if (!p) break;
      const d = Math.hypot(p.x - px, p.z - pz);
      let score = Math.min(d, 60);
      if (d < MIN_SPAWN_DISTANCE) score -= 500;
      if (lineOfSight(opts.boxes, p.x, 1.5, p.z, px, 1.5, pz)) score -= 200;
      for (let j = 0; j < this.agents.length; j++) {
        if (j === index || !this.agents[j]!.alive) continue;
        if (Math.hypot(p.x - this.agents[j]!.body.x, p.z - this.agents[j]!.body.z) < 4) score -= 100;
      }
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    const p = best ?? { x: opts.map.spawn.x, z: opts.map.spawn.z };
    const weapon = WEAPONS[Math.floor(Math.random() * WEAPONS.length)]!;
    this.agents[index]!.spawn(p.x, opts.map.spawn.y, p.z, weapon, Math.random() * Math.PI * 2);
    this.views[index]!.setWeapon(weapon);
  }

  dispose(): void {
    for (const v of this.views) {
      this.opts.scene.remove(v.root);
      v.dispose();
    }
    this.outline?.dispose();
    this.byMesh.clear();
    this.agents.length = 0;
    this.views.length = 0;
  }
}
