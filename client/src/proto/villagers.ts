// Villageois de l'île. Chacun suit un plan (liste d'étapes : aller quelque part, travailler,
// entrer dans un bâtiment, porter quelque chose…) fourni par la vie du village (life.ts) ; sans
// plan, il se promène. Le modèle animé joue « walk » en marchant et « idle » à l'arrêt ; les
// gestes de travail sont des mouvements du corps entier par-dessus « idle ».
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Ray } from "@babylonjs/core/Culling/ray";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

export interface Circle { x: number; z: number; r: number }

/** Geste de travail joué sur place. */
export type WorkStyle = "recolter" | "arroser" | "frapper" | "discuter";
/** Objet porté dans les bras. */
export type Carry = "caisse" | "cristal" | "panier" | "arrosoir";

/** Une étape du plan d'un villageois. */
export type Step =
  | { k: "go"; to: Vector3; near?: number }
  /** Marche en ligne droite (pontons du port), hauteur relevée sur `deck` s'il est donné. */
  | { k: "direct"; path: Vector3[]; deck?: AbstractMesh[] }
  | { k: "work"; t: number; style: WorkStyle; face?: Vector3 }
  | { k: "wait"; t: number; face?: Vector3 }
  /** Entre dans un bâtiment (disparaît) puis ressort au même endroit. */
  | { k: "hide"; t: number }
  | { k: "carry"; what?: Carry }
  | { k: "call"; fn: () => void };

/** Ce que la vie du village voit d'un villageois. */
export interface VillagerInfo {
  id: number;
  pos: Vector3;
  /** Libre pour la vie du village (métier, maison…). */
  data: Record<string, unknown>;
}

export interface CrowdOptions {
  /** Sol praticable (la roche de l'île). */
  ground: AbstractMesh[];
  /** Surfaces interdites (rivière, source). */
  water: AbstractMesh[];
  /** Centre et rayon de la zone de promenade. */
  center: Vector3;
  roamRadius: number;
  /** Lieux à visiter (emplacements de construction, place). */
  pointsOfInterest: () => Vector3[];
  /** Bâtiments posés (pour s'arrêter à côté d'eux). */
  obstacles: () => Circle[];
  /** Tout ce qui bloque le passage : murs des bâtiments, arbres, cristaux. */
  blockers: () => AbstractMesh[];
  /** Prochain plan d'un villageois qui a fini le précédent ; undefined = promenade. */
  nextPlan?: (v: VillagerInfo) => Step[] | undefined;
  /** Fabrique l'objet porté (caisse, cristal…). */
  makeCarry?: (what: Carry) => TransformNode;
  shadows?: ShadowGenerator;
}

interface Villager extends VillagerInfo {
  root: TransformNode;
  plan: Step[];
  /** Temps passé sur l'étape en cours (s). */
  stepTime: number;
  carry?: { what: Carry; node: TransformNode };
  /** Point de départ d'une marche en ligne droite. */
  directFrom?: Vector3;
  directIndex?: number;
  body: TransformNode;
  pos: Vector3;
  heading: number;
  speed: number;
  phase: number;
  dest?: Vector3;
  wait: number;
  stuck: number;
  idle?: AnimationGroup;
  walk?: AnimationGroup;
  walking: boolean;
  idleRate: number;
  /** Côté préféré pour contourner un obstacle (1 ou -1). */
  side?: number;
}

/** Vitesse de marche pour laquelle le clip « walk » a été animé (m/s). */
const WALK_CLIP_SPEED = 1.1;

const CELL = 0.5; // mètre : finesse du relevé de hauteur et des obstacles
const MAX_SLOPE = 0.9; // dénivelé maximum par mètre (évite les pics rocheux)
const BLOCK_HEIGHT = 1.2; // un objet plus haut que ça au-dessus du sol bloque le passage
const BODY_RADIUS = 0.35; // demi-largeur d'un villageois

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class VillagerCrowd {
  private template?: AssetContainer;
  private readonly villagers: Villager[] = [];
  private readonly heights = new Map<string, number | null>();
  private readonly ray = new Ray(Vector3.Zero(), new Vector3(0, -1, 0), 400);
  private readonly scene: Scene;
  private readonly opts: CrowdOptions;
  private nextId = 0;

  constructor(scene: Scene, opts: CrowdOptions) {
    this.scene = scene;
    this.opts = opts;
  }

  async load(file: string) {
    this.template = await LoadAssetContainerAsync(file, this.scene);
  }

  get count() {
    return this.villagers.length;
  }

  /** Hauteur du sol au centre d'une case, ou null si on ne peut pas y marcher. */
  private cell(i: number, k: number): number | null {
    const key = `${i},${k}`;
    const cached = this.heights.get(key);
    if (cached !== undefined) return cached;
    this.ray.origin.set(i * CELL, 150, k * CELL);
    let h: number | null = null;
    const ground = this.ray.intersectsMeshes(this.opts.ground, false)[0];
    if (ground?.hit && ground.pickedPoint && Math.abs(ground.pickedPoint.y) < 3) {
      const gy = ground.pickedPoint.y;
      const n = ground.getNormal(true);
      const water = this.ray.intersectsMeshes(this.opts.water, false)[0];
      const blocker = this.ray.intersectsMeshes(this.opts.blockers(), false)[0];
      const wet = water?.hit && water.pickedPoint && water.pickedPoint.y > gy - 0.3;
      const blocked = blocker?.hit && blocker.pickedPoint && blocker.pickedPoint.y > gy + BLOCK_HEIGHT;
      if ((!n || n.y > 0.8) && !wet && !blocked) h = gy;
    }
    this.heights.set(key, h);
    return h;
  }

  /** Vrai si un villageois peut se tenir en (x, z) : sol praticable sous lui et autour de lui. */
  walkable(x: number, z: number) {
    for (const [ox, oz] of [[0, 0], [BODY_RADIUS, 0], [-BODY_RADIUS, 0], [0, BODY_RADIUS], [0, -BODY_RADIUS]]) {
      if (this.cell(Math.round((x + ox) / CELL), Math.round((z + oz) / CELL)) === null) return false;
    }
    return true;
  }

  /** Hauteur du sol lissée (interpolation entre les cases voisines), ou null si impraticable. */
  groundHeight(x: number, z: number): number | null {
    const fx = x / CELL, fz = z / CELL;
    const i = Math.floor(fx), k = Math.floor(fz);
    const tx = fx - i, tz = fz - k;
    let sum = 0, weight = 0;
    for (const [di, dk, w] of [[0, 0, (1 - tx) * (1 - tz)], [1, 0, tx * (1 - tz)], [0, 1, (1 - tx) * tz], [1, 1, tx * tz]]) {
      const h = this.cell(i + di, k + dk);
      if (h !== null && w > 0) { sum += h * w; weight += w; }
    }
    if (weight === 0) return null;
    return sum / weight;
  }

  /** À appeler quand un bâtiment apparaît ou disparaît : recalcule les zones bloquées. */
  invalidate() {
    this.heights.clear();
    for (const v of this.villagers) {
      if (this.walkable(v.pos.x, v.pos.z)) continue;
      // Il se retrouve dans un mur : on le pose juste à côté.
      const spot = this.nearestWalkable(v.pos) ?? this.randomSpot();
      if (spot) { v.pos.copyFrom(spot); v.root.position.copyFrom(spot); }
      v.dest = undefined;
    }
  }

  private nearestWalkable(p: Vector3): Vector3 | undefined {
    for (let r = 1; r < 30; r += 1) {
      for (let a = 0; a < 16; a++) {
        const x = p.x + Math.cos(a / 16 * Math.PI * 2) * r, z = p.z + Math.sin(a / 16 * Math.PI * 2) * r;
        const y = this.walkable(x, z) ? this.groundHeight(x, z) : null;
        if (y !== null) return new Vector3(x, y, z);
      }
    }
    return undefined;
  }

  private insideObstacle(x: number, z: number, margin = 0) {
    return this.opts.obstacles().find(o => Math.hypot(x - o.x, z - o.z) < o.r + margin);
  }

  private randomSpot(): Vector3 | undefined {
    for (let i = 0; i < 30; i++) {
      let x: number, z: number;
      const pois = this.opts.pointsOfInterest();
      if (pois.length > 0 && Math.random() < 0.55) {
        // Aller voir un emplacement ou un bâtiment : s'arrêter à côté, pas dessus.
        const p = pois[Math.floor(Math.random() * pois.length)];
        const a = rand(0, Math.PI * 2);
        const obstacle = this.insideObstacle(p.x, p.z);
        const d = (obstacle ? obstacle.r : 3) + rand(1, 4);
        x = p.x + Math.cos(a) * d;
        z = p.z + Math.sin(a) * d;
      } else {
        const a = rand(0, Math.PI * 2);
        const d = Math.sqrt(Math.random()) * this.opts.roamRadius;
        x = this.opts.center.x + Math.cos(a) * d;
        z = this.opts.center.z + Math.sin(a) * d;
      }
      if (this.insideObstacle(x, z, 0.5) || !this.walkable(x, z)) continue;
      const y = this.groundHeight(x, z);
      if (y !== null) return new Vector3(x, y, z);
    }
    return undefined;
  }

  /** Ajoute n villageois, autour d'un point si fourni. */
  spawn(n: number, near?: Vector3) {
    if (!this.template) return;
    for (let i = 0; i < n; i++) {
      let spot: Vector3 | undefined;
      if (near) {
        for (let k = 0; k < 20 && !spot; k++) {
          const a = rand(0, Math.PI * 2), d = rand(5, 9);
          const x = near.x + Math.cos(a) * d, z = near.z + Math.sin(a) * d;
          const y = this.walkable(x, z) ? this.groundHeight(x, z) : null;
          if (y !== null) spot = new Vector3(x, y, z);
        }
      }
      spot ??= this.randomSpot();
      if (!spot) continue;
      const name = `villageois-${this.villagers.length + 1}`;
      const root = new TransformNode(name, this.scene);
      const body = new TransformNode(`${name}-corps`, this.scene);
      body.parent = root;
      // doNotInstantiate : chaque villageois reçoit son propre squelette et ses propres clips.
      const inst = this.template.instantiateModelsToScene(nm => `${name}-${nm}`, false, { doNotInstantiate: true });
      inst.rootNodes.forEach(r => { r.parent = body; });
      const idle = inst.animationGroups.find(g => g.name.endsWith("idle"));
      const walk = inst.animationGroups.find(g => g.name.endsWith("walk"));
      inst.animationGroups.forEach(g => { g.stop(); g.enableBlending = true; g.blendingSpeed = 0.08; });
      const scale = rand(0.92, 1.06); // petites différences de taille
      body.scaling.setAll(scale);
      root.getChildMeshes(false).forEach(m => {
        m.isPickable = false;
        this.opts.shadows?.addShadowCaster(m);
      });
      root.position.copyFrom(spot);
      const heading = rand(0, Math.PI * 2);
      root.rotation.y = heading;
      const v: Villager = {
        id: ++this.nextId, data: {}, plan: [], stepTime: 0,
        root, body, pos: spot.clone(), heading, speed: rand(0.95, 1.3), phase: rand(0, 6), wait: rand(0, 3), stuck: 0,
        idle, walk, walking: true, idleRate: rand(0.85, 1.15),
      };
      this.setWalking(v, false);
      // Décale le départ du clip pour que les villageois ne bougent pas tous en même temps.
      if (idle) idle.goToFrame(idle.from + Math.random() * (idle.to - idle.from));
      this.villagers.push(v);
    }
  }

  private setWalking(v: Villager, walking: boolean) {
    if (v.walking === walking) return;
    v.walking = walking;
    if (!v.idle || !v.walk) return;
    if (walking) {
      v.idle.stop();
      v.walk.start(true, (v.speed / WALK_CLIP_SPEED) * rand(0.95, 1.05));
    } else {
      v.walk.stop();
      v.idle.start(true, v.idleRate);
    }
  }

  /** Les villageois, pour la vie du village. */
  get all(): readonly VillagerInfo[] {
    return this.villagers;
  }

  /** Retire les n derniers villageois (maison détruite, île vidée). */
  remove(n: number) {
    for (const v of this.villagers.splice(Math.max(0, this.villagers.length - n))) {
      v.carry?.node.dispose();
      v.idle?.dispose(); v.walk?.dispose(); v.root.dispose();
    }
  }

  /** Interrompt le plan d'un villageois (son lieu de travail a disparu…). */
  resetPlan(v: VillagerInfo) {
    const w = v as Villager;
    w.plan = [];
    w.dest = undefined;
    w.root.setEnabled(true);
    this.setCarry(w, undefined);
  }

  private setCarry(v: Villager, what: Carry | undefined) {
    if (v.carry?.what === what) return;
    v.carry?.node.dispose();
    v.carry = undefined;
    if (!what || !this.opts.makeCarry) return;
    const node = this.opts.makeCarry(what);
    node.parent = v.body;
    // Dans les bras, devant la poitrine (le modèle regarde vers +Z).
    node.position.set(0, what === "arrosoir" ? 0.85 : 1.0, 0.38);
    node.getChildMeshes(false).forEach(m => { m.isPickable = false; });
    v.carry = { what, node };
  }

  private face(v: Villager, to: Vector3 | undefined, dt: number) {
    if (!to) return;
    const target = Math.atan2(to.x - v.pos.x, to.z - v.pos.z);
    const delta = Math.atan2(Math.sin(target - v.heading), Math.cos(target - v.heading));
    v.heading += delta * Math.min(1, dt * 5);
    v.root.rotation.y = v.heading;
  }

  /** Revient doucement à la pose debout. */
  private relax(v: Villager) {
    v.body.position.y *= 0.85;
    v.body.rotation.z *= 0.85;
    v.body.rotation.x *= 0.85;
    if (v.carry) v.carry.node.rotation.x *= 0.85;
  }

  /** Exécute l'étape en cours du plan. Renvoie true tant que le plan occupe le villageois. */
  private runPlan(v: Villager, dt: number): boolean {
    if (v.plan.length === 0) {
      const next = this.opts.nextPlan?.(v);
      if (!next || next.length === 0) return false;
      v.plan = next;
      v.stepTime = 0;
    }
    const step = v.plan[0];
    const done = () => { v.plan.shift(); v.stepTime = 0; v.dest = undefined; v.directFrom = undefined; };
    v.stepTime += dt;
    switch (step.k) {
      case "call": step.fn(); done(); return true;
      case "carry": this.setCarry(v, step.what); done(); return true;
      case "hide": {
        v.root.setEnabled(false);
        this.setWalking(v, false);
        if (v.stepTime >= step.t) { v.root.setEnabled(true); done(); }
        return true;
      }
      case "wait":
      case "work": {
        this.setWalking(v, false);
        this.face(v, step.face, dt);
        if (step.k === "wait" || step.style === "discuter") {
          this.relax(v);
          if (step.k === "work") v.body.rotation.y = Math.sin(v.stepTime * 2.2 + v.phase) * 0.15;
        } else {
          const t = v.stepTime * 3 + v.phase;
          if (step.style === "recolter") {
            // Penché vers le sol, il ramasse.
            v.body.rotation.x += (0.55 + Math.sin(t) * 0.12 - v.body.rotation.x) * Math.min(1, dt * 6);
            v.body.position.y += (-0.18 - v.body.position.y) * Math.min(1, dt * 6);
          } else if (step.style === "arroser") {
            v.body.rotation.x += (0.15 - v.body.rotation.x) * Math.min(1, dt * 6);
            if (v.carry) v.carry.node.rotation.x = 0.6 + Math.sin(t * 0.7) * 0.15;
          } else {
            // Coups répétés (pioche, marteau, décharger).
            v.body.rotation.x = Math.max(0, Math.sin(t * 1.6)) * 0.45;
          }
        }
        if (v.stepTime >= step.t) { v.body.rotation.y = 0; this.relax(v); done(); }
        return true;
      }
      case "direct": {
        v.directIndex ??= 0;
        const to = step.path[v.directIndex];
        if (!to) { v.directIndex = undefined; done(); return true; }
        const dx = to.x - v.pos.x, dz = to.z - v.pos.z, dist = Math.hypot(dx, dz);
        const stepLen = v.speed * dt;
        if (dist <= stepLen) {
          v.pos.set(to.x, to.y, to.z);
          v.directIndex++;
        } else {
          v.pos.x += (dx / dist) * stepLen;
          v.pos.z += (dz / dist) * stepLen;
          let y: number | undefined;
          if (step.deck) {
            this.ray.origin.set(v.pos.x, v.pos.y + 3, v.pos.z);
            const hit = this.ray.intersectsMeshes(step.deck, false)[0];
            if (hit?.hit && hit.pickedPoint && hit.pickedPoint.y < v.pos.y + 1) y = hit.pickedPoint.y;
          }
          v.pos.y = y ?? v.pos.y + (to.y - v.pos.y) * Math.min(1, stepLen / dist);
          const target = Math.atan2(dx, dz);
          const delta = Math.atan2(Math.sin(target - v.heading), Math.cos(target - v.heading));
          v.heading += delta * Math.min(1, dt * 6);
        }
        this.setWalking(v, true);
        this.relax(v);
        v.root.position.copyFrom(v.pos);
        v.root.rotation.y = v.heading;
        if (v.directIndex !== undefined && v.directIndex >= step.path.length) { v.directIndex = undefined; done(); }
        return true;
      }
      case "go": {
        if (!v.dest) {
          const spot = this.walkable(step.to.x, step.to.z) ? step.to.clone() : this.nearestWalkable(step.to);
          if (!spot) { done(); return true; }
          spot.y = this.groundHeight(spot.x, spot.z) ?? spot.y;
          v.dest = spot;
        }
        const r = this.moveToward(v, dt, step.near ?? 0.6);
        // Arrivé, ou bloqué trop longtemps : on passe à la suite.
        if (r === "arrived" || v.stepTime > 90 || (r === "stuck" && v.stuck > 12)) { v.stuck = 0; done(); }
        return true;
      }
    }
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    for (const v of this.villagers) {
      if (this.runPlan(v, dt)) continue;
      if (v.wait > 0) {
        v.wait -= dt;
        this.setWalking(v, false);
        this.relax(v);
        continue;
      }
      if (!v.dest) {
        v.dest = this.randomSpot();
        if (!v.dest) { v.wait = 1; continue; }
      }
      const r = this.moveToward(v, dt, 0.6);
      if (r === "arrived") {
        v.dest = undefined;
        v.wait = rand(1.5, 6); // fait une pause, regarde autour
      } else if (r === "stuck" && v.stuck > 3) {
        v.dest = undefined; v.stuck = 0; v.wait = rand(0.3, 1.2); this.setWalking(v, false);
      }
    }
  }

  /** Avance d'un pas vers v.dest en contournant les obstacles. */
  private moveToward(v: Villager, dt: number, near: number): "arrived" | "moving" | "stuck" {
    const dest = v.dest!;
    const dx = dest.x - v.pos.x, dz = dest.z - v.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < near) { this.setWalking(v, false); return "arrived"; }
    const step = v.speed * dt;
    // Tout droit si possible, sinon on longe l'obstacle en tournant de plus en plus.
    const base = Math.atan2(dx, dz);
    let dirX = 0, dirZ = 0, ny: number | null = null;
    for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.8, -1.8]) {
      const a = base + turn * (v.side ?? 1);
      const cx = Math.sin(a), cz = Math.cos(a);
      const lookX = v.pos.x + cx * 0.6, lookZ = v.pos.z + cz * 0.6;
      if (!this.walkable(lookX, lookZ) || !this.walkable(v.pos.x + cx * step, v.pos.z + cz * step)) continue;
      const h = this.groundHeight(v.pos.x + cx * step, v.pos.z + cz * step);
      if (h === null || Math.abs(h - v.pos.y) > MAX_SLOPE * Math.max(step, CELL)) continue;
      dirX = cx; dirZ = cz; ny = h;
      break;
    }
    if (ny === null) {
      // Coincé : il essaie l'autre côté.
      v.side = -(v.side ?? 1);
      if (!this.walkable(v.pos.x, v.pos.z)) {
        // Pris dans un mur (bâtiment posé sur lui) : on le sort de là.
        const spot = this.nearestWalkable(v.pos);
        if (spot) { v.pos.copyFrom(spot); v.root.position.copyFrom(spot); }
      }
      v.stuck++;
      return "stuck";
    }
    v.stuck = 0;
    this.setWalking(v, true);
    this.relax(v);
    v.pos.set(v.pos.x + dirX * step, ny, v.pos.z + dirZ * step);
    // Le villageois regarde vers +Z dans Babylon (vérifié en vue de côté).
    const target = Math.atan2(dirX, dirZ);
    const delta = Math.atan2(Math.sin(target - v.heading), Math.cos(target - v.heading));
    v.heading += delta * Math.min(1, dt * 6);
    v.root.position.copyFrom(v.pos);
    v.root.rotation.y = v.heading;
    if (!v.walk) {
      // Pas simulés (modèle sans clips) : petit rebond, balancement et buste penché vers l'avant.
      v.phase += dt * v.speed * 5.2;
      v.body.position.y = Math.abs(Math.sin(v.phase)) * 0.07;
      v.body.rotation.z = Math.sin(v.phase) * 0.06;
      v.body.rotation.x = -0.05;
    }
    return "moving";
  }

  dispose() {
    this.villagers.splice(0).forEach(v => { v.carry?.node.dispose(); v.idle?.dispose(); v.walk?.dispose(); v.root.dispose(); });
    this.template?.dispose();
  }
}
