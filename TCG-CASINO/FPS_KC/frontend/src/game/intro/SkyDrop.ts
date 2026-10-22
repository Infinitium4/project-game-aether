import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RenderStyle } from '../../shared/settings';
import { firstHit } from '../bots/geometry';
import { stepPlayer, type PlayerState } from '../player/playerPhysics';
import type { Effects } from '../vehicles/Effects';
import type { Aabb } from '../world/collision';
import { toonGradient } from '../world/surfaces';

/**
 * Entrée en matière de la grande carte : un homme géant tire un bazooka, tout le monde est sur
 * la roquette. Le joueur saute quand il veut (ou est éjecté au bord de la carte), tombe en chute
 * libre, et le planeur s'ouvre tout seul à basse altitude pour atterrir.
 */
export type DropPhase = 'cinematic' | 'ride' | 'fall' | 'glide' | 'landed';

export interface DropInput {
  /** -1..1, avant positif */
  forward: number;
  strafe: number;
  /** saut pressé pendant ce pas */
  jump: boolean;
  yaw: number;
}

export interface SkyDropOptions {
  scene: THREE.Scene;
  style: RenderStyle;
  boxes: readonly Aabb[];
  effects: Effects;
  halfX: number;
  halfZ: number;
}

/** altitude du tir et de la roquette */
const ALTITUDE = 212;
/** hauteur du bassin du géant = hauteur de sortie de la roquette */
const PELVIS = ALTITUDE;
const GIANT_DISTANCE = 250;
const T_AIM = 2.6;
const T_FIRE = 3.2;
const T_CUT = T_FIRE + 1.7;
const ROCKET_R = 1.8;
const ROCKET_LEN = 16;
const ROCKET_V0 = 25;
const ROCKET_VMAX = 48;
const ROCKET_ACCEL = 9;
const FREEFALL_G = 24;
const TERMINAL = 52;
/** hauteur au-dessus du sol sous laquelle le planeur s'ouvre */
export const DEPLOY_HEIGHT = 85;
const DEPLOY_TIME = 0.8;
const GLIDE_SINK = 5.5;
const GLIDE_BRAKE = 60;
const LINGER = 0.7;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const easeOutBack = (t: number): number => {
  const x = Math.min(1, Math.max(0, t)) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Palette = 'skin' | 'shirt' | 'pants' | 'cap' | 'shoe' | 'dark' | 'white' | 'ground' | 'rocket' | 'metal' | 'wing' | 'flame';

const TOON: Record<Palette, number> = {
  skin: 0xffd2a8, shirt: 0x3b86ff, pants: 0x2b3350, cap: 0xff4d5e, shoe: 0x14182a, dark: 0x14182a,
  white: 0xffffff, ground: 0x7bd36a, rocket: 0xff4d5e, metal: 0x8a9bbd, wing: 0xffd23f, flame: 0xffe14d,
};
const REAL: Record<Palette, number> = {
  skin: 0xc9a07e, shirt: 0x4b5e6a, pants: 0x2c3138, cap: 0x8a2f26, shoe: 0x1c1d1f, dark: 0x1c1d1f,
  white: 0xd8d8d0, ground: 0x4d6b3a, rocket: 0x9a2f26, metal: 0x4a4d52, wing: 0xc7a23a, flame: 0xffc27a,
};

interface BoxPart {
  parent: THREE.Object3D;
  p: Palette;
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  rx: number;
}

/** Fabrique de matériaux et de pièces, avec libération groupée. */
class Kit {
  readonly geometries: THREE.BufferGeometry[] = [];
  readonly materials: THREE.Material[] = [];
  private readonly cache = new Map<Palette, THREE.Material>();
  private readonly outline: THREE.MeshBasicMaterial | null;
  private readonly parts: BoxPart[] = [];

  constructor(readonly toon: boolean) {
    this.outline = toon ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide, fog: false }) : null;
    if (this.outline) this.materials.push(this.outline);
  }

  material(p: Palette): THREE.Material {
    let m = this.cache.get(p);
    if (!m) {
      m = this.toon
        ? new THREE.MeshToonMaterial({ color: TOON[p], gradientMap: toonGradient(), fog: false })
        : new THREE.MeshStandardMaterial({ color: REAL[p], roughness: 0.7, metalness: p === 'metal' ? 0.8 : 0.1, fog: false });
      if (p === 'flame') m = new THREE.MeshBasicMaterial({ color: this.toon ? TOON.flame : REAL.flame, fog: false });
      this.cache.set(p, m);
      this.materials.push(m);
    }
    return m;
  }

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  /** Matériau de contour (toon), `null` en réaliste. */
  get outlineMaterial(): THREE.MeshBasicMaterial | null {
    return this.outline;
  }

  /** Boîte (w, h, d) centrée en (x, y, z), inclinée de `rx` : fusionnée avec ses voisines par `bake`. */
  box(parent: THREE.Object3D, p: Palette, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): void {
    this.parts.push({ parent, p, w, h, d, x, y, z, rx });
  }

  /**
   * Fusionne les boîtes par parent et par matériau (et tous les contours d'un parent en un seul maillage) :
   * le géant entier ne coûte plus qu'une poignée d'appels de rendu au lieu d'une centaine.
   */
  bake(): void {
    const mat = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const solids = new Map<THREE.Object3D, Map<Palette, THREE.BufferGeometry[]>>();
    const hulls = new Map<THREE.Object3D, THREE.BufferGeometry[]>();
    for (const part of this.parts) {
      mat.compose(pos.set(part.x, part.y, part.z), quat.setFromEuler(euler.set(part.rx, 0, 0)), one);
      const byMat = solids.get(part.parent) ?? new Map<Palette, THREE.BufferGeometry[]>();
      solids.set(part.parent, byMat);
      const list = byMat.get(part.p) ?? [];
      byMat.set(part.p, list);
      list.push(new THREE.BoxGeometry(part.w, part.h, part.d).applyMatrix4(mat));
      if (this.outline) {
        const grow = Math.max(part.w, part.h, part.d) * 0.03 + 0.4;
        const hl = hulls.get(part.parent) ?? [];
        hulls.set(part.parent, hl);
        hl.push(new THREE.BoxGeometry(part.w + grow, part.h + grow, part.d + grow).applyMatrix4(mat));
      }
    }
    const emit = (parent: THREE.Object3D, list: THREE.BufferGeometry[], material: THREE.Material): void => {
      const merged = this.geo(mergeGeometries(list, false));
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, material);
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    };
    for (const [parent, byMat] of solids) for (const [p, list] of byMat) emit(parent, list, this.material(p));
    if (this.outline) for (const [parent, list] of hulls) emit(parent, list, this.outline);
    this.parts.length = 0;
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}

export class SkyDrop {
  phase: DropPhase = 'cinematic';
  /** secousse de caméra voulue par l'animation (0..1) */
  shake = 0;
  /** vrai si le joueur est tombé hors de la carte (il faut le replacer au point d'apparition) */
  lost = false;
  /** hauteur au-dessus du sol (m), pour l'altimètre */
  height = ALTITUDE;
  /** la cinématique pilote la caméra : voir `applyCinematicCamera` */
  get cinematic(): boolean {
    return this.phase === 'cinematic';
  }
  get finished(): boolean {
    return this.phase === 'landed' && this.linger <= 0;
  }

  private readonly kit: Kit;
  private readonly root = new THREE.Group();
  private readonly giantX: number;
  private readonly giantZ: number;
  private readonly torso = new THREE.Group();
  private readonly rocket = new THREE.Group();
  private readonly rocketFlame: THREE.Mesh;
  private readonly wing = new THREE.Group();
  private readonly wingSpread = new THREE.Group();
  private readonly muzzle = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly rocketPos = new THREE.Vector3();
  private time = 0;
  private fired = false;
  private rocketSpeed = 0;
  private trail = 0;
  private rocketBoom = false;
  private settled = false;
  private deployT = 0;
  private bank = 0;
  private tick = 0;
  private readonly intent = { forward: 0, strafe: 0, jump: false, sprint: false, yaw: 0 };
  private linger = LINGER;
  private foldT = 0;

  constructor(private readonly opts: SkyDropOptions) {
    const kit = (this.kit = new Kit(opts.style === 'toon'));
    this.giantX = -opts.halfX - GIANT_DISTANCE;
    this.giantZ = (Math.random() - 0.5) * Math.min(80, opts.halfZ);
    this.root.position.set(this.giantX, 0, this.giantZ);

    // sol de l'îlot où se tient le géant
    const disc = new THREE.Mesh(kit.geo(new THREE.CylinderGeometry(190, 170, 40, 40)), kit.material('ground'));
    disc.position.y = -20;
    this.root.add(disc);

    // le géant tourne le dos à la carte : face à -X (donc fesses vers +X), penché en avant, mains sur les genoux
    this.root.rotation.y = Math.PI;
    for (const z of [-26, 26]) {
      kit.box(this.root, 'pants', 40, 200, 40, 0, 100, z);
      kit.box(this.root, 'shoe', 64, 20, 46, 12, 10, z);
      // fesses : deux demi-lunes qui dépassent derrière
      kit.box(this.root, 'pants', 46, 52, 50, -24, PELVIS, z);
    }
    kit.box(this.root, 'dark', 50, 16, 100, 0, PELVIS - 24, 0);
    // haut du corps : pivote autour du bassin quand il se penche
    this.torso.position.set(0, PELVIS, 0);
    kit.box(this.torso, 'shirt', 66, 110, 112, 0, 58, 0);
    this.root.add(this.torso);
    kit.box(this.torso, 'skin', 46, 52, 46, 8, 140, 0);
    kit.box(this.torso, 'cap', 52, 18, 52, 7, 170, 0);
    kit.box(this.torso, 'cap', 30, 6, 50, 41, 162, 0);
    for (const z of [-11, 11]) {
      kit.box(this.torso, 'white', 4, 11, 11, 31.5, 146, z);
      kit.box(this.torso, 'dark', 4.5, 6, 6, 33.5, 145, z);
    }
    kit.box(this.torso, 'skin', 10, 10, 10, 34, 136, 0);
    kit.box(this.torso, 'dark', 3, 5, 24, 31.5, 124, 0);
    // bras qui pendent jusqu'aux genoux
    for (const z of [-68, 68]) {
      kit.box(this.torso, 'shirt', 24, 100, 24, 14, 20, z);
      kit.box(this.torso, 'skin', 28, 28, 28, 14, -40, z);
    }

    // roquette chevauchée : axe +X, dessus plat où se tient le joueur
    const rkt = this.rocket;
    const body = new THREE.Mesh(kit.geo(new THREE.CylinderGeometry(ROCKET_R, ROCKET_R, ROCKET_LEN, 20).rotateZ(-Math.PI / 2)), kit.material('rocket'));
    const nose = new THREE.Mesh(kit.geo(new THREE.ConeGeometry(ROCKET_R, 6, 20).rotateZ(-Math.PI / 2)), kit.material('metal'));
    nose.position.x = ROCKET_LEN / 2 + 3;
    rkt.add(body, nose);
    for (const x of [-4, 1, 6]) {
      const band = new THREE.Mesh(kit.geo(new THREE.CylinderGeometry(ROCKET_R + 0.06, ROCKET_R + 0.06, 1.2, 20).rotateZ(-Math.PI / 2)), kit.material('white'));
      band.position.x = x;
      rkt.add(band);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      kit.box(rkt, 'metal', 4, 0.3, 3.2, -ROCKET_LEN / 2 + 1, Math.sin(a) * (ROCKET_R + 1.2), Math.cos(a) * (ROCKET_R + 1.2), a);
    }
    this.rocketFlame = new THREE.Mesh(kit.geo(new THREE.ConeGeometry(ROCKET_R * 0.8, 9, 14).rotateZ(Math.PI / 2)), kit.material('flame'));
    this.rocketFlame.position.x = -ROCKET_LEN / 2 - 4.5;
    rkt.add(this.rocketFlame);
    rkt.visible = false;

    // planeur : aile delta jaune vue de dessous, quille et sangles
    const shape = new THREE.Shape([new THREE.Vector2(0, 3.2), new THREE.Vector2(3.8, -2.3), new THREE.Vector2(0, -0.9), new THREE.Vector2(-3.8, -2.3)]);
    const wingGeo = kit.geo(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2));
    const wingMesh = new THREE.Mesh(wingGeo, kit.material('wing'));
    wingMesh.scale.y = 1;
    this.wingSpread.add(wingMesh);
    if (kit.toon) {
      const hull = new THREE.Mesh(kit.geo(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(1.05, 1.6, 1.05)), kit.outlineMaterial!);
      hull.position.y = -0.04;
      this.wingSpread.add(hull);
    }
    kit.box(this.wingSpread, 'cap', 0.22, 0.2, 5.2, 0, -0.15, -0.1);
    this.wing.add(this.wingSpread);
    for (const sx of [-1, 1]) {
      const line = new THREE.Mesh(kit.geo(new THREE.CylinderGeometry(0.025, 0.025, 2.4, 6)), kit.material('dark'));
      line.position.set(sx * 0.9, -1.15, 0.5);
      line.rotation.z = sx * 0.4;
      line.rotation.x = -0.1;
      this.wingSpread.add(line);
    }
    this.wing.visible = false;
    kit.bake();

    opts.scene.add(this.root, rkt, this.wing);
    this.updateGiant(0);
  }

  /** Point de sortie de la roquette : derrière le bassin du géant, en coordonnées monde. */
  private muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.root.localToWorld(out.set(-52, PELVIS, 0));
  }

  /** Pose le géant : il se penche en avant, tremble, puis se redresse d'un coup au tir. */
  private updateGiant(t: number): void {
    // une fois le recul terminé, la pose ne change plus
    if (t > T_FIRE + 4 && this.settled) return;
    this.settled = t > T_FIRE + 4;
    const k = this.recoilK(t);
    const bend = 0.5 * smooth(t / T_AIM) * (1 - 0.35 * k);
    const strain = t > T_AIM - 0.8 && t < T_FIRE ? Math.sin(t * 60) * 0.01 : 0;
    this.torso.rotation.z = -bend + strain + 0.1 * k;
  }

  private recoilK(t: number): number {
    if (t < T_FIRE) return 0;
    const u = t - T_FIRE;
    return u < 0.15 ? u / 0.15 : Math.exp(-(u - 0.15) * 2.6);
  }

  /** Pose la caméra de la cinématique : plan large sur le géant, puis suit la roquette. */
  applyCinematicCamera(camera: THREE.PerspectiveCamera): void {
    const t = this.time;
    this.camPos.set(this.giantX + 110 + t * 6, 190, this.giantZ + 450 - t * 8);
    if (t < T_FIRE) {
      const k = smooth(t / T_FIRE);
      this.camTarget.set(this.giantX + k * 50, 330 - k * 110, this.giantZ);
    } else {
      this.camTarget.copy(this.rocketPos);
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camTarget);
    camera.updateMatrixWorld();
  }

  /** Avance l'animation tant que le joueur en dépend. `player` est muté. */
  update(dt: number, input: DropInput, player: PlayerState): void {
    if (this.phase === 'landed') return;
    this.time += dt;
    this.shake = 0;

    if (this.phase === 'cinematic') {
      if (!this.fired && this.time >= T_FIRE) this.fire();
      this.updateGiant(this.time);
      if (this.fired) this.flyRocket(dt);
      this.shake = this.fired && this.time < T_FIRE + 0.6 ? 0.5 : 0;
      this.pose(player);
      if (this.time >= T_CUT) this.phase = 'ride';
      return;
    }

    this.updateGiant(this.time);
    this.flyRocket(dt);
    if (this.phase === 'ride') {
      this.shake = 0.18;
      this.pose(player);
      if (input.jump || player.x > this.opts.halfX - 12) this.jump(player);
      return;
    }

    // l'altitude sol n'a pas besoin d'être exacte à chaque pas : un rayon sur trois suffit
    if (this.tick++ % 3 === 0) this.height = firstHit(this.opts.boxes, player.x, player.y + 0.5, player.z, 0, -1, 0, 2000);
    const f = clamp(input.forward, -1, 1);
    const intent = this.intent;
    intent.strafe = clamp(input.strafe, -1, 1);
    intent.yaw = input.yaw;
    if (this.phase === 'fall') {
      this.shake = 0.35;
      intent.forward = clamp(0.4 + 0.6 * f, 0, 1);
      player.vy = Math.max(player.vy - FREEFALL_G * dt, -TERMINAL);
      stepPlayer(player, intent, dt, this.opts.boxes, { speed: 24, accel: 14 });
      if (this.height <= DEPLOY_HEIGHT || player.y <= DEPLOY_HEIGHT) {
        this.phase = 'glide';
        this.deployT = 0;
        this.wing.visible = true;
        // le géant est loin derrière : plus la peine de le dessiner
        this.root.visible = false;
      }
    } else {
      this.deployT += dt;
      intent.forward = clamp(0.75 + 0.25 * f, 0.4, 1);
      player.vy = Math.min(player.vy + GLIDE_BRAKE * dt, -GLIDE_SINK);
      this.shake = this.deployT < DEPLOY_TIME ? 0.5 * (1 - this.deployT / DEPLOY_TIME) : 0.05;
      stepPlayer(player, intent, dt, this.opts.boxes, { speed: 15, accel: 6 });
      this.bank += (intent.strafe - this.bank) * Math.min(1, dt * 4);
    }
    if (player.y < -25) this.lost = true;
    if (player.onGround || this.lost) {
      this.phase = 'landed';
      this.shake = 0.3;
    }
  }

  /** Après l'atterrissage : le planeur se replie, la roquette finit sa course. */
  idle(dt: number): void {
    this.time += dt;
    this.flyRocket(dt);
    this.foldT += dt;
    this.linger -= dt;
    this.shake = 0;
    this.updateGiant(this.time);
  }

  /** À appeler à chaque image de rendu : accroche roquette et planeur à la caméra interpolée. */
  syncRender(camera: THREE.Vector3, yaw: number): void {
    if (this.phase === 'ride') {
      this.rocket.position.set(camera.x - 3, camera.y - 1.62 - ROCKET_R - 0.05, camera.z);
    }
    if (this.wing.visible) {
      const open = this.phase === 'landed' ? 1 - smooth(this.foldT / LINGER) : easeOutBack(this.deployT / DEPLOY_TIME);
      const s = Math.max(0.02, open);
      this.wing.position.set(camera.x, camera.y + 1.7 + 0.5 * s, camera.z);
      this.wing.rotation.set(0, yaw, -this.bank * 0.35);
      this.wing.translateZ(0.6);
      this.wingSpread.scale.set(s, s, s);
    }
  }

  /** Le joueur est debout sur la roquette (dès son départ, pour que la caméra n'ait pas à traverser la carte). */
  private pose(player: PlayerState): void {
    if (!this.fired) return;
    player.x = this.rocketPos.x + 3;
    player.y = this.rocketPos.y + ROCKET_R + 0.05;
    player.z = this.rocketPos.z;
    player.vx = this.rocketSpeed;
    player.vy = 0;
    player.vz = 0;
    player.onGround = false;
  }

  private fire(): void {
    this.fired = true;
    this.muzzleWorld(this.muzzle);
    this.rocketSpeed = ROCKET_V0;
    this.rocketPos.set(this.muzzle.x + ROCKET_LEN / 2, this.muzzle.y, this.muzzle.z);
    this.rocket.position.copy(this.rocketPos);
    this.rocket.visible = true;
    // souffle à la sortie
    this.opts.effects.explosion(this.muzzle.x + 8, this.muzzle.y - 4, this.muzzle.z, 38);
  }

  private flyRocket(dt: number): void {
    if (!this.fired || this.rocketBoom) return;
    this.rocketSpeed = Math.min(ROCKET_VMAX, this.rocketSpeed + ROCKET_ACCEL * dt);
    this.rocketPos.x += this.rocketSpeed * dt;
    if (this.phase !== 'ride') this.rocket.position.copy(this.rocketPos);
    this.rocketFlame.scale.set(0.8 + Math.random() * 0.5, 0.8 + Math.random() * 0.3, 0.8 + Math.random() * 0.3);
    this.trail -= dt;
    if (this.trail <= 0) {
      this.trail = 0.045;
      const x = this.rocketPos.x - ROCKET_LEN / 2 - 4;
      this.opts.effects.smoke(x, this.rocketPos.y, this.rocketPos.z);
      this.opts.effects.fire(x + 2, this.rocketPos.y, this.rocketPos.z);
    }
    // la roquette éclate loin derrière la carte
    if (this.rocketPos.x > this.opts.halfX + 330) {
      this.rocketBoom = true;
      this.rocket.visible = false;
      this.opts.effects.explosion(this.rocketPos.x, this.rocketPos.y - 40, this.rocketPos.z, 60);
    }
  }

  /** Le joueur quitte la roquette : chute libre avec l'élan de la roquette. */
  private jump(player: PlayerState): void {
    this.phase = 'fall';
    player.vy = 4;
    player.vx = this.rocketSpeed;
    this.shake = 0.4;
  }

  dispose(): void {
    this.opts.scene.remove(this.root, this.rocket, this.wing);
    this.kit.dispose();
  }
}
