// Défenses du village : les canons posés visent, tirent et abattent les navires de raid de la
// Secte X qui tournent autour de l'île. Le modèle canon.glb fournit les nœuds TOURELLE (lacet),
// CANON_PIVOT (hausse), MUZZLE (bout de la gueule) et le clip « tir » (recul + flamme) ;
// ce module ajoute la visée, le boulet, la fumée, les explosions, les sons et le raid de test.
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARMY, DEFENSE } from "./catalog";
import { DefenseFx } from "./fx";
import { DefenseSfx } from "./sfx";

const G = DEFENSE.gravity;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Cannon {
  key: string;
  root: TransformNode;
  yawNode: TransformNode;
  pitchNode: TransformNode;
  muzzle: TransformNode;
  yawRest: Quaternion;
  pitchRest: Quaternion;
  fire?: AnimationGroup;
  yaw: number;
  pitch: number;
  cooldown: number;
  turnSound: number;
  target?: Raider;
}

interface Raider {
  root: TransformNode;
  body: TransformNode;
  hp: number;
  state: "approach" | "orbit" | "sinking";
  angle: number;
  radius: number;
  height: number;
  vel: Vector3;
  heading: number;
  /** Décalage de cap du modèle (le bateau pirate a la proue vers -Z). */
  flip: number;
  sinkT: number;
  clips: AnimationGroup[];
}

interface Ball {
  mesh: Mesh;
  from: Vector3;
  v0: Vector3;
  t: number;
  trail: number;
  target?: Raider;
}

export interface DefenseOptions {
  camera: Camera;
  shadows: ShadowGenerator;
  /** Centre de l'île (sol) et rayon de la zone bâtie, pour la ronde des navires. */
  center: Vector3;
  islandRadius: number;
  islandTop: number;
  /** Charge un modèle de art/exports (même cache que les bâtiments). */
  template: (file: string) => Promise<AssetContainer>;
  onStatus: (text: string) => void;
  /** Vrai si le canon a un servant (troops.ts) ; sans servant, il recharge ARMY.uncrewedReload fois plus lentement. */
  crewed?: (key: string) => boolean;
  /** Appelé à chaque tir (le servant met le feu puis recharge). */
  onFire?: (key: string) => void;
}

function findNode(root: TransformNode, suffix: string): TransformNode | undefined {
  return root.getDescendants(false).find(n => n.name === suffix || n.name.endsWith(`-${suffix}`)) as TransformNode | undefined;
}

export class DefenseSystem {
  private readonly cannons = new Map<string, Cannon>();
  private readonly raiders: Raider[] = [];
  private readonly balls: Ball[] = [];
  readonly fx: DefenseFx;
  readonly sfx: DefenseSfx;
  private readonly ballMat: StandardMaterial;
  private raidTimer: number = DEFENSE.firstRaid;
  private shake = 0;
  private shakeOffset = Vector3.Zero();
  private readonly raidsEnabled = new URLSearchParams(window.location.search).get("raids") !== "off";
  private readonly delayed: { t: number; fn: () => void }[] = [];

  constructor(private readonly scene: Scene, private readonly opt: DefenseOptions) {
    this.fx = new DefenseFx(scene);
    this.sfx = new DefenseSfx({
      position: () => opt.camera.globalPosition,
      right: () => opt.camera.getDirection(new Vector3(1, 0, 0)),
    });
    this.ballMat = new StandardMaterial("boulet-mat", scene);
    this.ballMat.diffuseColor = Color3.FromHexString("#2a2a30");
    this.ballMat.specularColor = new Color3(0.4, 0.4, 0.4);
    this.ballMat.emissiveColor = Color3.FromHexString("#1a1208");
  }

  get cannonCount() { return this.cannons.size; }
  get raiderCount() { return this.raiders.filter(r => r.state !== "sinking").length; }

  /** Un canon vient d'être terminé : on récupère ses nœuds animables. */
  add(key: string, root: TransformNode) {
    const yawNode = findNode(root, "TOURELLE");
    const pitchNode = findNode(root, "CANON_PIVOT");
    const muzzle = findNode(root, "MUZZLE");
    if (!yawNode || !pitchNode || !muzzle) {
      console.warn("canon.glb sans TOURELLE / CANON_PIVOT / MUZZLE : il ne pourra pas tirer.");
      return;
    }
    const groups: AnimationGroup[] = root.metadata?.animationGroups ?? [];
    const fire = groups.find(g => /tir$/i.test(g.name));
    yawNode.rotationQuaternion ??= Quaternion.Identity();
    pitchNode.rotationQuaternion ??= Quaternion.Identity();
    this.cannons.set(key, {
      key, root, yawNode, pitchNode, muzzle, fire,
      yawRest: yawNode.rotationQuaternion.clone(), pitchRest: pitchNode.rotationQuaternion.clone(),
      yaw: 0, pitch: 0, cooldown: rnd(0.3, 1.2), turnSound: 0,
    });
  }

  remove(key: string) { this.cannons.delete(key); }

  /** Vider l'île : plus de canons, plus de raid en cours. */
  clear() {
    this.cannons.clear();
    this.raiders.splice(0).forEach(r => this.disposeRaider(r));
    this.balls.splice(0).forEach(b => b.mesh.dispose());
    this.raidTimer = DEFENSE.firstRaid;
  }

  dispose() {
    this.clear();
    this.fx.dispose();
    this.sfx.dispose();
    this.ballMat.dispose();
  }

  /** Lance un raid tout de suite (test, touche T). */
  raidNow() { this.raidTimer = 0; }

  toggleMute() { return this.sfx.toggleMute(); }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      const d = this.delayed[i];
      d.t -= dt;
      if (d.t <= 0) { this.delayed.splice(i, 1); d.fn(); }
    }
    this.updateRaid(dt);
    this.raiders.forEach(r => this.updateRaider(r, dt));
    this.cannons.forEach(c => this.updateCannon(c, dt));
    this.updateBalls(dt);
    this.fx.update(dt);
    this.updateShake(dt);
  }

  private later(t: number, fn: () => void) { this.delayed.push({ t, fn }); }

  // --- Raid de la Secte X ----------------------------------------------------------------------
  private updateRaid(dt: number) {
    if (!this.raidsEnabled || this.cannons.size === 0 || this.raiders.length > 0) return;
    this.raidTimer -= dt;
    if (this.raidTimer > 0) return;
    this.raidTimer = DEFENSE.raidEvery;
    const n = this.cannons.size >= 3 ? 2 : 1;
    this.opt.onStatus(n > 1 ? "Raid de la Secte X : deux navires noirs approchent !" : "Raid de la Secte X : un navire noir approche !");
    this.sfx.alarm();
    for (let i = 0; i < n; i++) void this.spawnRaider(i * Math.PI);
  }

  private async spawnRaider(offset: number) {
    const o = this.opt;
    const angle = rnd(0, Math.PI * 2) + offset;
    const root = new TransformNode("raid-navire", this.scene);
    const body = new TransformNode("raid-navire-corps", this.scene);
    body.parent = root;
    const raider: Raider = {
      root, body, hp: DEFENSE.raiderHp, state: "approach", angle, radius: o.islandRadius + DEFENSE.orbitMargin,
      height: o.islandTop + rnd(24, 34), vel: Vector3.Zero(), heading: 0, flip: 0, sinkT: 0, clips: [],
    };
    const far = raider.radius + 110;
    root.position.set(o.center.x + Math.sin(angle) * far, raider.height + 25, o.center.z + Math.cos(angle) * far);
    this.raiders.push(raider);
    try {
      const c = await o.template(DEFENSE.raiderFile);
      if (!this.raiders.includes(raider)) return;
      const inst = c.instantiateModelsToScene(n => `raid-${n}`, false);
      inst.rootNodes.forEach(n => { (n as TransformNode).parent = body; });
      inst.animationGroups.forEach(g => g.start(true));
      raider.clips = inst.animationGroups;
      // Les bateaux livrés ont tous la proue vers +Z (comme dans airships.ts) : pas de demi-tour.
      raider.flip = 0;
    } catch (e) {
      console.warn("Navire de raid provisoire :", e);
      const hull = CreateBox("raid-coque", { width: 6, height: 4, depth: 22 }, this.scene);
      const m = new StandardMaterial("raid-coque-mat", this.scene);
      m.diffuseColor = Color3.FromHexString("#2b2030");
      hull.material = m;
      hull.parent = body;
    }
    body.getChildMeshes(false).forEach((m: AbstractMesh) => { m.isPickable = false; this.opt.shadows.addShadowCaster(m); });
  }

  private updateRaider(r: Raider, dt: number) {
    const o = this.opt;
    const prev = r.root.position.clone();
    if (r.state === "sinking") {
      r.sinkT += dt;
      r.vel.y -= 9 * dt;
      r.vel.scaleInPlace(1 - 0.3 * dt);
      r.root.position.addInPlace(r.vel.scale(dt));
      r.body.rotation.z += dt * 0.35;
      r.body.rotation.x += dt * 0.12;
      this.fx.burning(r.root.position, true);
      if (r.sinkT > 7) this.removeRaider(r);
      return;
    }
    if (r.state === "approach") {
      const entry = new Vector3(o.center.x + Math.sin(r.angle) * r.radius, r.height, o.center.z + Math.cos(r.angle) * r.radius);
      const d = entry.subtract(r.root.position);
      const len = d.length();
      if (len < 3) r.state = "orbit";
      else r.root.position.addInPlace(d.scale(Math.min(1, DEFENSE.raiderSpeed * 2.2 * dt / len)));
    } else {
      r.angle += (DEFENSE.raiderSpeed / r.radius) * dt;
      r.root.position.set(o.center.x + Math.sin(r.angle) * r.radius,
        r.height + Math.sin(r.angle * 3) * 1.5, o.center.z + Math.cos(r.angle) * r.radius);
    }
    r.vel = r.root.position.subtract(prev).scale(1 / Math.max(dt, 1e-3));
    if (r.vel.lengthSquared() > 0.01) {
      const want = Math.atan2(r.vel.x, r.vel.z);
      const delta = wrap(want - r.heading);
      r.heading += delta * Math.min(1, dt * 1.5);
      r.body.rotation.z = -delta * 0.3;
    }
    r.root.rotation.y = r.heading + r.flip;
    if (r.hp <= 2) this.fx.burning(r.root.position.add(new Vector3(0, 3, 0)), false);
  }

  private hitRaider(r: Raider, at: Vector3) {
    r.hp--;
    this.fx.explosion(at);
    this.sfx.impact(at);
    r.body.rotation.x += rnd(-0.08, 0.08);
    if (r.hp > 0 || r.state === "sinking") return;
    // Coulé : grosse explosion, il pique du nez et tombe dans le vide en brûlant.
    r.state = "sinking";
    r.clips.forEach(g => g.stop());
    r.vel = r.vel.scale(0.6).add(new Vector3(0, 2, 0));
    this.fx.explosion(r.root.position, true);
    this.sfx.impact(r.root.position, true);
    this.later(0.35, () => this.fx.explosion(r.root.position.add(new Vector3(rnd(-6, 6), 2, rnd(-6, 6))), false));
    this.later(0.8, () => { this.fx.explosion(r.root.position, true); this.sfx.impact(r.root.position, false); });
    this.shake = Math.max(this.shake, 0.5);
    const left = this.raiderCount;
    this.opt.onStatus(left > 0 ? "Navire de la Secte X abattu ! Encore un…" : "Raid repoussé : le navire de la Secte X tombe dans le vide !");
  }

  private removeRaider(r: Raider) {
    const i = this.raiders.indexOf(r);
    if (i >= 0) this.raiders.splice(i, 1);
    this.disposeRaider(r);
  }

  private disposeRaider(r: Raider) {
    r.clips.forEach(g => g.dispose());
    r.root.dispose();
  }

  // --- Canons ----------------------------------------------------------------------------------
  /** Choix de la cible : le navire le plus proche à portée, qui ne coule pas déjà. */
  private pickTarget(c: Cannon) {
    const p = c.root.getAbsolutePosition();
    let best: Raider | undefined, bestD = DEFENSE.range;
    for (const r of this.raiders) {
      if (r.state === "sinking") continue;
      const d = Vector3.Distance(p, r.root.position);
      if (d < bestD) { best = r; bestD = d; }
    }
    return best;
  }

  /** Vitesse de départ du boulet pour toucher la cible là où elle sera (tir anticipé). */
  private solve(from: Vector3, r: Raider) {
    let aim = r.root.position.clone();
    let t = 1;
    for (let i = 0; i < 3; i++) {
      t = Math.min(3.2, Math.max(0.5, Vector3.Distance(from, aim) / DEFENSE.ballSpeed));
      aim = r.root.position.add(r.vel.scale(t));
    }
    const v0 = aim.subtract(from).scale(1 / t);
    v0.y += 0.5 * G * t;
    return { v0, t };
  }

  private updateCannon(c: Cannon, dt: number) {
    c.cooldown -= dt;
    if (c.target && (c.target.state === "sinking" || !this.raiders.includes(c.target))) c.target = undefined;
    c.target ??= this.pickTarget(c);
    let wantYaw = c.yaw, wantPitch = 0;
    let shot: { v0: Vector3; t: number } | undefined;
    if (c.target) {
      c.muzzle.computeWorldMatrix(true);
      shot = this.solve(c.muzzle.getAbsolutePosition(), c.target);
      // Direction de tir exprimée dans le repère du socle (parent de TOURELLE) puis de TOURELLE.
      const parent = c.yawNode.parent as TransformNode;
      const inv = parent.getWorldMatrix().clone().invert();
      const local = Vector3.TransformNormal(shot.v0, inv);
      wantYaw = Math.atan2(local.x, local.z);
      const horiz = Math.hypot(local.x, local.z);
      wantPitch = Math.max(DEFENSE.minPitch, Math.min(DEFENSE.maxPitch, Math.atan2(local.y, horiz)));
    }
    const dy = wrap(wantYaw - c.yaw);
    const stepY = Math.sign(dy) * Math.min(Math.abs(dy), DEFENSE.turnSpeed * dt);
    c.yaw = wrap(c.yaw + stepY);
    c.pitch += Math.sign(wantPitch - c.pitch) * Math.min(Math.abs(wantPitch - c.pitch), DEFENSE.turnSpeed * 0.6 * dt);
    c.yawNode.rotationQuaternion = c.yawRest.multiply(Quaternion.RotationAxis(Vector3.Up(), c.yaw));
    // Hausse : rotation autour de X local ; +Z local tourne vers -Y pour un angle positif.
    c.pitchNode.rotationQuaternion = c.pitchRest.multiply(Quaternion.RotationAxis(Vector3.Right(), -c.pitch));
    c.turnSound -= dt;
    if (Math.abs(stepY) > 0.004 && c.turnSound <= 0) {
      this.sfx.turn(c.root.getAbsolutePosition());
      c.turnSound = 0.3;
    }
    if (!shot || c.cooldown > 0 || Math.abs(dy) > 0.05 || Math.abs(wantPitch - c.pitch) > 0.05) return;
    this.fire(c, shot.v0, c.target);
  }

  private fire(c: Cannon, v0: Vector3, target?: Raider) {
    const crew = this.opt.crewed ? this.opt.crewed(c.key) : true;
    c.cooldown = (DEFENSE.reload + rnd(-0.3, 0.3)) * (crew ? 1 : ARMY.uncrewedReload);
    this.opt.onFire?.(c.key);
    c.fire?.stop();
    c.fire?.start(false, 1.0);
    c.muzzle.computeWorldMatrix(true);
    const from = c.muzzle.getAbsolutePosition().clone();
    // Petite imprécision : certains boulets manquent la cible.
    const spread = v0.length() * DEFENSE.spread;
    const v = v0.add(new Vector3(rnd(-spread, spread), rnd(-spread, spread), rnd(-spread, spread)));
    this.fx.muzzleBlast(from, v);
    const base = c.root.getAbsolutePosition();
    this.fx.dust(base, 4.6);
    this.sfx.cannon(from);
    this.sfx.whistle(from, Math.min(2.5, Vector3.Distance(from, target?.root.position ?? from) / DEFENSE.ballSpeed));
    this.later(1.0, () => this.sfx.reload(base));
    const cam = this.opt.camera.globalPosition;
    this.shake = Math.max(this.shake, Math.max(0.08, 0.35 - Vector3.Distance(cam, from) / 600));
    const mesh = CreateSphere("boulet", { diameter: 0.7, segments: 6 }, this.scene);
    mesh.material = this.ballMat;
    mesh.isPickable = false;
    mesh.position.copyFrom(from);
    this.balls.push({ mesh, from, v0: v, t: 0, trail: 0, target });
  }

  private updateBalls(dt: number) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.t += dt;
      const p = b.from.add(b.v0.scale(b.t));
      p.y -= 0.5 * G * b.t * b.t;
      b.mesh.position.copyFrom(p);
      b.trail -= dt;
      if (b.trail <= 0) { this.fx.trail(p); b.trail = 0.025; }
      const hit = this.raiders.find(r => r.state !== "sinking" && Vector3.Distance(r.root.position, p) < DEFENSE.hitRadius);
      if (hit) {
        this.hitRaider(hit, p);
        b.mesh.dispose();
        this.balls.splice(i, 1);
      } else if (b.t > 6 || p.y < this.opt.islandTop - 160) {
        b.mesh.dispose();
        this.balls.splice(i, 1);
      }
    }
  }

  /** Secousse de caméra : petit décalage de la cible, retiré à l'image suivante. */
  private updateShake(dt: number) {
    const cam = this.opt.camera as Camera & { target?: Vector3 };
    if (!cam.target) return;
    cam.target.subtractInPlace(this.shakeOffset);
    this.shakeOffset.setAll(0);
    if (this.shake <= 0.001) return;
    const s = this.shake;
    this.shakeOffset.set(rnd(-s, s), rnd(-s, s) * 0.6, rnd(-s, s));
    cam.target.addInPlace(this.shakeOffset);
    this.shake *= Math.max(0, 1 - 9 * dt);
  }

  /** Pour les tests : état lisible depuis la console. */
  debug() {
    return {
      cannons: [...this.cannons.values()].map(c => ({ key: c.key, yaw: c.yaw, pitch: c.pitch, target: !!c.target, fireClip: !!c.fire })),
      raiders: this.raiders.map(r => ({ hp: r.hp, state: r.state, pos: r.root.position.asArray() })),
      balls: this.balls.length,
    };
  }
}
