// Villageois de l'île. Chacun suit un plan (liste d'étapes : aller quelque part, travailler,
// entrer dans un bâtiment, porter quelque chose…) fourni par la vie du village (life.ts) ; sans
// plan, il se promène. Chaque geste est un vrai clip animé par os du modèle (voir CLIPS) :
// marcher, attendre, porter, récolter, arroser, prendre / poser, entrer / sortir, discuter…
// Les objets portés sont accrochés à l'os « prop » du modèle, qui suit les mains.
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
export type WorkStyle = "recolter" | "arroser" | "discuter" | "prendre" | "poser";
/** Objet porté dans les bras. */
export type Carry = "caisse" | "cristal" | "panier" | "arrosoir";

/** Une étape du plan d'un villageois. */
export type Step =
  /** Marche jusqu'à `to` ; `max` : abandonne au bout de max secondes (suivre un chef qui bouge). */
  | { k: "go"; to: Vector3; near?: number; max?: number }
  /** Marche en ligne droite (pontons du port), hauteur relevée sur `deck` s'il est donné. */
  | { k: "direct"; path: Vector3[]; deck?: AbstractMesh[] }
  /** Geste sur place. « prendre » fait apparaître `what` au sol et le soulève ; « poser » le dépose
   *  puis le retire. Pour ces deux gestes, t est la durée du clip si on ne la donne pas. */
  | { k: "work"; t?: number; style: WorkStyle; face?: Vector3; what?: Carry }
  | { k: "wait"; t: number; face?: Vector3 }
  /** Entre dans un bâtiment (marche vers `face`, disparaît) puis ressort au même endroit. */
  | { k: "hide"; t: number; face?: Vector3 }
  | { k: "carry"; what?: Carry }
  | { k: "call"; fn: () => void }
  /** Joue un clip quelconque du modèle sur place (ex. « guetter » des troupes) pendant t secondes. */
  | { k: "play"; clip: string; t: number; face?: Vector3 }
  /** Attend sur place (pose de repos) que fn() renvoie vrai, au plus `max` secondes. */
  | { k: "until"; fn: () => boolean; max?: number; face?: Vector3 };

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
  /** Remplace des clips par d'autres du même modèle (troupes : « attendre » → « garde »). */
  clipMap?: Record<string, string>;
  /** Vitesse de marche (m/s) tirée entre ces bornes ; les troupes marchent au même pas. */
  speedRange?: [number, number];
  /** Préfixe des noms de nœuds (« villageois » par défaut). */
  name?: string;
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
  /** Clips du modèle, par nom (« marcher », « attendre »…). */
  clips: Map<string, AnimationGroup>;
  /** Clip en cours. */
  clip?: string;
  /** Os « prop » du modèle : là où l'objet porté est tenu. */
  prop?: TransformNode;
  walking: boolean;
  /** Petite variation de rythme propre à chaque villageois. */
  rate: number;
  /** Côté préféré pour contourner un obstacle (1 ou -1). */
  side?: number;
}

/** Vitesse de marche (m/s) pour laquelle chaque clip de déplacement a été animé : le clip est
 *  accéléré ou ralenti pour que les pieds ne glissent pas. */
export const CLIP_SPEED: Record<string, number> = { marcher: 1.1, porter_marcher: 0.95, pousser_traineau: 0.9, tirer_traineau: 0.9 };
/** Clips qui tournent en boucle (les autres se jouent une fois). */
const LOOPING = new Set(["attendre", "marcher", "porter_marcher", "porter_attendre", "recolter", "arroser", "discuter", "pousser_traineau", "tirer_traineau",
  "garde", "marcher_arme", "guetter", "pointer"]);
/** Objets tenus à deux mains devant soi (marche « porter »). */
const HELD = new Set<Carry>(["caisse", "panier", "cristal"]);
/** Un villageois chargé marche un peu moins vite. */
const LOADED_SPEED = 0.85;
const ENTER_TIME = 36 / 30; // durée du clip « entrer »
const EXIT_TIME = 45 / 30; // durée du clip « sortir »
const PICK_TIME = 42 / 30; // durée de « prendre » et « poser »

/** Un villageois sans intelligence, animé par quelqu'un d'autre (celui qui pousse le traîneau). */
export interface Puppet {
  root: TransformNode;
  play(clip: string, rate?: number): void;
  dispose(): void;
}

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

  nearestWalkable(p: Vector3): Vector3 | undefined {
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
  spawn(n: number, near?: Vector3, ring: [number, number] = [5, 9]): VillagerInfo[] {
    const born: VillagerInfo[] = [];
    if (!this.template) return born;
    for (let i = 0; i < n; i++) {
      let spot: Vector3 | undefined;
      if (near) {
        for (let k = 0; k < 20 && !spot; k++) {
          const a = rand(0, Math.PI * 2), d = rand(ring[0], ring[1]);
          const x = near.x + Math.cos(a) * d, z = near.z + Math.sin(a) * d;
          const y = this.walkable(x, z) ? this.groundHeight(x, z) : null;
          if (y !== null) spot = new Vector3(x, y, z);
        }
      }
      spot ??= this.randomSpot();
      if (!spot) continue;
      const name = `${this.opts.name ?? "villageois"}-${this.nextId + 1}`;
      const root = new TransformNode(name, this.scene);
      const body = new TransformNode(`${name}-corps`, this.scene);
      body.parent = root;
      // doNotInstantiate : chaque villageois reçoit son propre squelette et ses propres clips.
      const { clips, prop } = this.instantiate(name, body);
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
        root, body, pos: spot.clone(), heading, speed: rand(...(this.opts.speedRange ?? [0.95, 1.3])), phase: rand(0, 6), wait: rand(0, 3), stuck: 0,
        clips, prop, walking: true, rate: rand(0.9, 1.1),
      };
      this.setWalking(v, false);
      // Décale le départ du clip pour que les villageois ne bougent pas tous en même temps.
      const idle = clips.get("attendre");
      if (idle) idle.goToFrame(idle.from + Math.random() * (idle.to - idle.from));
      this.villagers.push(v);
      born.push(v);
    }
    return born;
  }

  /** Copie du modèle : ses clips (par nom) et l'os où l'on accroche l'objet porté. */
  private instantiate(name: string, parent: TransformNode) {
    // doNotInstantiate : chaque villageois reçoit son propre squelette et ses propres clips.
    const inst = this.template!.instantiateModelsToScene(nm => `${name}-${nm}`, false, { doNotInstantiate: true });
    inst.rootNodes.forEach(r => { r.parent = parent; });
    const clips = new Map<string, AnimationGroup>();
    inst.animationGroups.forEach(g => {
      g.stop();
      g.enableBlending = true;
      g.blendingSpeed = 0.1; // fondu court entre deux gestes
      clips.set(g.name.slice(name.length + 1), g);
    });
    const prop = parent.getChildTransformNodes(false).find(n => n.name === `${name}-prop`);
    return { clips, prop };
  }

  /** Joue un clip (sans le relancer s'il tourne déjà) ; rate = vitesse de lecture. */
  private play(v: Villager, clip: string, rate = 1) {
    clip = this.opts.clipMap?.[clip] ?? clip;
    const g = v.clips.get(clip);
    if (!g) return;
    if (v.clip === clip) {
      g.speedRatio = rate;
      return;
    }
    if (v.clip) v.clips.get(v.clip)?.stop();
    v.clip = clip;
    g.start(LOOPING.has(clip), rate, g.from, g.to);
  }

  /** Vitesse réelle de marche (plus lente avec une charge dans les bras). */
  private pace(v: Villager) {
    return v.carry && HELD.has(v.carry.what) ? v.speed * LOADED_SPEED : v.speed;
  }

  /** Marche ou attente, avec ou sans charge dans les bras. */
  private setWalking(v: Villager, walking: boolean) {
    v.walking = walking;
    const held = !!v.carry && HELD.has(v.carry.what);
    if (walking) {
      const clip = held ? "porter_marcher" : "marcher";
      this.play(v, clip, (this.pace(v) / CLIP_SPEED[clip]) * v.rate);
    } else {
      this.play(v, held ? "porter_attendre" : "attendre", v.rate);
    }
  }

  /** Un villageois de plus, animé de l'extérieur (traîneau de la mine). */
  puppet(name: string): Puppet | undefined {
    if (!this.template) return undefined;
    const root = new TransformNode(name, this.scene);
    const { clips } = this.instantiate(name, root);
    root.getChildMeshes(false).forEach(m => { m.isPickable = false; this.opts.shadows?.addShadowCaster(m); });
    let current: string | undefined;
    return {
      root,
      play: (clip, rate = 1) => {
        clip = this.opts.clipMap?.[clip] ?? clip;
        const g = clips.get(clip);
        if (!g) return;
        if (current === clip) { g.speedRatio = rate; return; }
        if (current) clips.get(current)?.stop();
        current = clip;
        g.start(LOOPING.has(clip), rate, g.from, g.to);
      },
      dispose: () => { clips.forEach(g => g.dispose()); root.dispose(); },
    };
  }

  /** Les villageois, pour la vie du village. */
  get all(): readonly VillagerInfo[] {
    return this.villagers;
  }

  /** Retire les n derniers villageois (maison détruite, île vidée). */
  remove(n: number) {
    for (const v of this.villagers.splice(Math.max(0, this.villagers.length - n))) {
      v.carry?.node.dispose();
      v.clips.forEach(g => g.dispose()); v.root.dispose();
    }
  }

  /** Retire un villageois précis (troupe licenciée). */
  removeOne(info: VillagerInfo) {
    const i = this.villagers.indexOf(info as Villager);
    if (i < 0) return;
    const [v] = this.villagers.splice(i, 1);
    v.carry?.node.dispose();
    v.clips.forEach(g => g.dispose()); v.root.dispose();
  }

  /** Cache ou montre un villageois (soldat monté sur un canon : c'est un pantin qui le remplace). */
  setVisible(info: VillagerInfo, visible: boolean) {
    (info as Villager).root.setEnabled(visible);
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
    // Accroché à l'os « prop », qui suit les mains : l'objet est centré sur cet os (caisse,
    // panier, cristal) ou pend sous la main droite par sa poignée (arrosoir).
    if (v.prop) node.parent = v.prop;
    else { node.parent = v.body; node.position.set(0, 1.0, 0.35); }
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

  /** Le villageois le plus proche (pour discuter face à face). */
  private nearest(v: Villager, maxDist: number): Vector3 | undefined {
    let best: Villager | undefined, bd = maxDist;
    for (const o of this.villagers) {
      if (o === v || !o.root.isEnabled()) continue;
      const d = Vector3.Distance(o.pos, v.pos);
      if (d < bd) { bd = d; best = o; }
    }
    return best?.pos;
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
        // Entrer (marche jusqu'au mur), rester dedans, puis ressortir face à l'extérieur.
        const inside = ENTER_TIME, out = ENTER_TIME + step.t;
        if (v.stepTime < inside) {
          this.face(v, step.face, dt * 3);
          this.play(v, "entrer", v.rate);
        } else if (v.stepTime < out) {
          if (v.root.isEnabled()) {
            v.root.setEnabled(false);
            if (step.face) { v.heading += Math.PI; v.root.rotation.y = v.heading; } // ressortira dos au bâtiment
            v.clip && v.clips.get(v.clip)?.stop();
            v.clip = undefined;
          }
        } else {
          if (!v.root.isEnabled()) v.root.setEnabled(true);
          this.play(v, "sortir", 1);
          if (v.stepTime >= out + EXIT_TIME) { v.walking = false; done(); }
        }
        return true;
      }
      case "play":
        this.face(v, step.face, dt);
        this.play(v, step.clip, v.rate);
        if (v.stepTime >= step.t) { v.walking = true; done(); }
        return true;
      case "until":
        this.setWalking(v, false);
        this.face(v, step.face, dt);
        if (step.fn() || v.stepTime >= (step.max ?? Infinity)) done();
        return true;
      case "wait":
        this.setWalking(v, false);
        this.face(v, step.face, dt);
        if (v.stepTime >= step.t) done();
        return true;
      case "work": {
        this.face(v, step.face ?? (step.style === "discuter" ? this.nearest(v, 4) : undefined), dt);
        const t = step.t ?? PICK_TIME;
        if (step.style === "prendre") {
          if (v.stepTime <= dt) this.setCarry(v, step.what ?? "caisse");
          this.play(v, "prendre", 1);
        } else if (step.style === "poser") {
          this.play(v, "poser", 1);
        } else {
          this.play(v, step.style, v.rate);
        }
        if (v.stepTime >= t) {
          if (step.style === "poser") this.setCarry(v, undefined);
          v.walking = true; // force le retour à « attendre » ou « marcher » au prochain pas
          done();
        }
        return true;
      }
      case "direct": {
        v.directIndex ??= 0;
        const to = step.path[v.directIndex];
        if (!to) { v.directIndex = undefined; done(); return true; }
        const dx = to.x - v.pos.x, dz = to.z - v.pos.z, dist = Math.hypot(dx, dz);
        const stepLen = this.pace(v) * dt;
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
        if (r === "arrived" || v.stepTime > (step.max ?? 90) || (r === "stuck" && v.stuck > 12)) { v.stuck = 0; done(); }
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
    const step = this.pace(v) * dt;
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
    v.pos.set(v.pos.x + dirX * step, ny, v.pos.z + dirZ * step);
    // Le villageois regarde vers +Z dans Babylon (vérifié en vue de côté).
    const target = Math.atan2(dirX, dirZ);
    const delta = Math.atan2(Math.sin(target - v.heading), Math.cos(target - v.heading));
    v.heading += delta * Math.min(1, dt * 6);
    v.root.position.copyFrom(v.pos);
    v.root.rotation.y = v.heading;
    return "moving";
  }

  dispose() {
    this.villagers.splice(0).forEach(v => { v.carry?.node.dispose(); v.clips.forEach(g => g.dispose()); v.root.dispose(); });
    this.template?.dispose();
  }
}
