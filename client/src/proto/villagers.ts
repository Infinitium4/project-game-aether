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
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

export interface Circle { x: number; z: number; r: number }
/** Emprise rectangulaire d'un bâtiment (centre, demi-largeur, demi-profondeur, rotation y). */
export interface Rect { x: number; z: number; hw: number; hd: number; angle: number }

/** Geste de travail joué sur place. */
export type WorkStyle = "recolter" | "arroser" | "discuter" | "prendre" | "poser";
/** Objet porté dans les bras. */
export type Carry = "caisse" | "cristal" | "panier" | "arrosoir";

/** Une étape du plan d'un villageois. */
export type Step =
  /** Marche jusqu'à `to` (chemin calculé autour des murs) ; `max` : abandonne au bout de max
   *  secondes. `fast` : multiplie la vitesse (course, pas pressé). `track` : `to` bouge (on suit
   *  quelqu'un), le chemin est recalculé. `stay` : arrivé, il reste près de la cible tant que
   *  stay() est vrai (escorte, filature). */
  | { k: "go"; to: Vector3; near?: number; max?: number; fast?: number; track?: boolean; stay?: () => boolean; until?: () => boolean }
  /** Marche en ligne droite (pontons du port), hauteur relevée sur `deck` s'il est donné. */
  | { k: "direct"; path: Vector3[]; deck?: AbstractMesh[] }
  /** Geste sur place. « prendre » fait apparaître `what` au sol et le soulève ; « poser » le dépose
   *  puis le retire. Pour ces deux gestes, t est la durée du clip si on ne la donne pas. */
  | { k: "work"; t?: number; style: WorkStyle; face?: Vector3; what?: Carry; rate?: number }
  | { k: "wait"; t: number; face?: Vector3 }
  /** Entre dans un bâtiment (marche vers `face`, disparaît) puis ressort au même endroit. */
  | { k: "hide"; t: number; face?: Vector3 }
  | { k: "carry"; what?: Carry }
  | { k: "call"; fn: () => void }
  /** Joue un clip quelconque du modèle sur place (ex. « guetter » des troupes) pendant t secondes. */
  | { k: "play"; clip: string; t: number; face?: Vector3; rate?: number; until?: () => boolean }
  /** Petite bulle au-dessus de la tête (« ! », « ? », « … », « ♪ ») pendant t secondes. */
  | { k: "emote"; text: string; t?: number }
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
  /** Obstacles fixes du décor (arbres, cristaux) : relevés une seule fois. */
  staticBlockers?: AbstractMesh[];
  /** Emprises au sol des bâtiments : interdites même là où le modèle laisse un trou entre deux murs. */
  footprints?: () => Rect[];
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
  /** Chemin en cours (points de passage) vers dest, et le point visé. */
  path?: Vector3[];
  pathIdx: number;
  /** Multiplicateur de vitesse de l'étape en cours (course, escorte). */
  hurry: number;
  /** Dernière cible suivie (étape « go » avec track). */
  tracked?: Vector3;
  /** Temps avant de recalculer le chemin vers une cible qui bouge. */
  retrack: number;
  /** Sortie d'un bâtiment posé sur lui : il marche jusque-là sans vérifier le sol. */
  escape?: Vector3;
  /** Pas d'évitement des autres pendant ce temps (s) : il vient de buter contre un mur. */
  noAvoid: number;
  /** Direction regardée pendant une pause (il tourne la tête… et le corps). */
  look?: number;
  lookIn: number;
  prevPath?: Vector3[];
  prevIdx: number;
  /** Délai avant de recalculer un chemin (bloqué). */
  repathIn: number;
  /** Temps passé à tourner sur place sans avancer. */
  turning: number;
  /** Délai avant de pouvoir saluer à nouveau quelqu'un qu'il croise. */
  greetIn: number;
  /** Bulle affichée au-dessus de la tête. */
  bubble?: { mesh: Mesh; left: number };
  crowd: VillagerCrowd;
}

/** Tous les marcheurs de toutes les foules (villageois et troupes) : chacun évite les autres. */
const AGENTS = new Set<Villager>();
/** Temps de calcul de chemin dépensé dans l'image en cours, toutes foules confondues (ms). */
const PATH_FRAME_MS = 6;
const pathClock = { frame: -1, spent: 0 };
interface Terrain {
  heights: Map<number, number | null>;
  soil: Map<number, number | null>;
  free: Map<number, boolean>;
  blockers?: AbstractMesh[];
  footprints?: Rect[];
  raster?: { ground: Map<number, { y: number; ny: number }>; water: Map<number, number>; block: Map<number, number> };
  /** Relevé d'avance, en spirale depuis le centre du village (rayon atteint, en cases). */
  warm: { r: number; a: number; frame: number };
}
const TERRAINS = new WeakMap<Scene, Terrain>();
function terrainOf(scene: Scene) {
  let t = TERRAINS.get(scene);
  if (!t) { t = { heights: new Map(), soil: new Map(), free: new Map(), warm: { r: 0, a: 0, frame: -1 } }; TERRAINS.set(scene, t); }
  return t;
}
const NO_PATHS = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("chemins") === "0";

/** Vitesse de marche (m/s) pour laquelle chaque clip de déplacement a été animé : le clip est
 *  accéléré ou ralenti pour que les pieds ne glissent pas. */
export const CLIP_SPEED: Record<string, number> = { marcher: 1.1, porter_marcher: 0.95, pousser_traineau: 0.9, tirer_traineau: 0.9 };
/** Clips qui tournent en boucle (les autres se jouent une fois). */
const LOOPING = new Set(["attendre", "marcher", "porter_marcher", "porter_attendre", "recolter", "arroser", "discuter", "pousser_traineau", "tirer_traineau",
  "garde", "marcher_arme", "guetter", "pointer", "attaquer"]);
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
const TURN_RATE = 5.5; // rad/s : vitesse maximale pour se tourner
const PATH_BUDGET = 3; // calculs de chemin au plus par foule et par image
const MAX_EXPAND = 6000; // cases explorées au plus par calcul de chemin
const AVOID_RANGE = 2.2; // m : distance à laquelle on commence à s'écarter de quelqu'un

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class VillagerCrowd {
  private template?: AssetContainer;
  private readonly villagers: Villager[] = [];
  /** Relevés partagés par toutes les foules de la scène (villageois et troupes) : chaque case n'est
   *  mesurée qu'une fois. */
  private get terrain() { return terrainOf(this.scene); }
  private get heights() { return this.terrain.heights; }
  /** Relevé du sol seul (hauteur, ou null : vide, pente, eau) : ne change pas quand on construit. */
  private get soil() { return this.terrain.soil; }
  /** Case praticable pour un corps entier (cache de walkable par case). */
  private get free() { return this.terrain.free; }
  private readonly bubbles = new Map<string, StandardMaterial>();
  private budget = PATH_BUDGET;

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
    return this.template;
  }

  get count() {
    return this.villagers.length;
  }

  /** Hauteur du sol au centre d'une case, ou null si on ne peut pas y marcher. */
  private cell(i: number, k: number): number | null {
    const key = (i + 4096) * 8192 + (k + 4096);
    const cached = this.heights.get(key);
    if (cached !== undefined) return cached;
    let gy = this.soil.get(key);
    if (gy === undefined) {
      // Relevé du sol fait d'un coup pour toute l'île (voir raster()), puis lu ici case par case.
      const r = this.terrain.raster ??= this.raster();
      const g = r.ground.get(key), w = r.water.get(key), b = r.block.get(key);
      gy = null;
      if (g && Math.abs(g.y) < 3 && g.ny > 0.8 && !(w !== undefined && w > g.y - 0.3) && !(b !== undefined && b > g.y + BLOCK_HEIGHT)) gy = g.y;
      this.soil.set(key, gy);
    }
    let h: number | null = gy;
    if (h !== null) {
      if (this.inFootprint(i * CELL, k * CELL)) h = null;
      else {
        this.ray.origin.set(i * CELL, 150, k * CELL);
        const blocker = this.ray.intersectsMeshes(this.terrain.blockers ??= this.opts.blockers(), false)[0];
        if (blocker?.hit && blocker.pickedPoint && blocker.pickedPoint.y > h + BLOCK_HEIGHT) h = null;
      }
    }
    this.heights.set(key, h);
    return h;
  }

  /** Projette les triangles des maillages sur la grille (vu de dessus) : pour chaque case, la plus
   *  haute surface touchée (et son inclinaison). Bien plus rapide qu'un rayon par case. */
  private raster() {
    const ground = new Map<number, { y: number; ny: number }>();
    const water = new Map<number, number>();
    const block = new Map<number, number>();
    const pass = (meshes: AbstractMesh[], put: (key: number, y: number, ny: number) => void) => {
      for (const m of meshes) {
        const pos = m.getVerticesData("position"), idx = m.getIndices();
        if (!pos || !idx) continue;
        const wm = m.computeWorldMatrix(true);
        const wp = new Float32Array(pos.length);
        const tmp = new Vector3();
        for (let v = 0; v < pos.length; v += 3) {
          Vector3.TransformCoordinatesFromFloatsToRef(pos[v], pos[v + 1], pos[v + 2], wm, tmp);
          wp[v] = tmp.x; wp[v + 1] = tmp.y; wp[v + 2] = tmp.z;
        }
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
          const ax = wp[a], ay = wp[a + 1], az = wp[a + 2], bx = wp[b], by = wp[b + 1], bz = wp[b + 2], cx = wp[c], cy = wp[c + 1], cz = wp[c + 2];
          const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const nl = Math.hypot(nx, ny, nz);
          const det = ux * vz - uz * vx; // aire projetée (x, z)
          if (nl < 1e-9 || Math.abs(det) < 1e-9) continue;
          const nyn = Math.abs(ny) / nl;
          const i0 = Math.ceil(Math.min(ax, bx, cx) / CELL), i1 = Math.floor(Math.max(ax, bx, cx) / CELL);
          const k0 = Math.ceil(Math.min(az, bz, cz) / CELL), k1 = Math.floor(Math.max(az, bz, cz) / CELL);
          for (let i = i0; i <= i1; i++) {
            for (let k = k0; k <= k1; k++) {
              const px = i * CELL - ax, pz = k * CELL - az;
              const s1 = (px * vz - pz * vx) / det, s2 = (ux * pz - uz * px) / det;
              if (s1 < -1e-6 || s2 < -1e-6 || s1 + s2 > 1 + 1e-6) continue;
              put((i + 4096) * 8192 + (k + 4096), ay + s1 * uy + s2 * vy, nyn);
            }
          }
        }
      }
    };
    pass(this.opts.ground, (key, y, ny) => { const g = ground.get(key); if (!g || y > g.y) ground.set(key, { y, ny }); });
    pass(this.opts.water, (key, y) => { if (y > (water.get(key) ?? -Infinity)) water.set(key, y); });
    pass(this.opts.staticBlockers ?? [], (key, y) => { if (y > (block.get(key) ?? -Infinity)) block.set(key, y); });
    return { ground, water, block };
  }

  private inFootprint(x: number, z: number) {
    for (const f of (this.terrain.footprints ??= this.opts.footprints?.() ?? [])) {
      const dx = x - f.x, dz = z - f.z, c = Math.cos(f.angle), s = Math.sin(f.angle);
      // Repère local du bâtiment (rotation.y de Babylon) : X local = (c, -s), Z local = (s, c).
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) < f.hw - 0.1 && Math.abs(lz) < f.hd - 0.1) return true;
    }
    return false;
  }

  /** Vrai si un villageois peut se tenir en (x, z) : sol praticable sous lui et autour de lui. */
  walkable(x: number, z: number) {
    // Par case : la même règle pour le calcul du chemin et pour chaque pas (pas de coin oublié).
    return this.freeCell(Math.round(x / CELL), Math.round(z / CELL));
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
    this.terrain.warm.r = 0; this.terrain.warm.a = 0; // on relève à nouveau, en tâche de fond
    this.terrain.blockers = undefined;
    this.terrain.footprints = undefined;
    this.free.clear();
    for (const v of this.villagers) {
      v.path = undefined; // les chemins passent peut-être là où on vient de construire
      if (this.walkable(v.pos.x, v.pos.z)) continue;
      // Un chantier vient d'être posé sur lui : il en sort à pied, au plus près.
      v.escape = this.nearestWalkable(v.pos, 0.5) ?? this.randomSpot();
    }
  }

  nearestWalkable(p: Vector3, step = 1): Vector3 | undefined {
    for (let r = step; r < 30; r += step) {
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
        pathIdx: 0, prevIdx: 0, hurry: 1, retrack: 0, repathIn: 0, turning: 0, noAvoid: 0, lookIn: rand(1, 4), greetIn: rand(0, 8), crowd: this,
      };
      AGENTS.add(v);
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

  /** Nœud racine d'un villageois (saut des templiers : placé à la main pendant le vol). */
  rootOf(info: VillagerInfo): TransformNode {
    return (info as Villager).root;
  }

  /** Les villageois, pour la vie du village. */
  get all(): readonly VillagerInfo[] {
    return this.villagers;
  }

  /** Retire les n derniers villageois (maison détruite, île vidée). */
  remove(n: number) {
    for (const v of this.villagers.splice(Math.max(0, this.villagers.length - n))) {
      AGENTS.delete(v); v.bubble?.mesh.dispose();
      v.carry?.node.dispose();
      v.clips.forEach(g => g.dispose()); v.root.dispose();
    }
  }

  /** Retire un villageois précis (troupe licenciée). */
  removeOne(info: VillagerInfo) {
    const i = this.villagers.indexOf(info as Villager);
    if (i < 0) return;
    const [v] = this.villagers.splice(i, 1);
    AGENTS.delete(v); v.bubble?.mesh.dispose();
    v.carry?.node.dispose();
    v.clips.forEach(g => g.dispose()); v.root.dispose();
  }

  /** Cache ou montre un villageois (soldat monté sur un canon : c'est un pantin qui le remplace). */
  setVisible(info: VillagerInfo, visible: boolean) {
    (info as Villager).root.setEnabled(visible);
  }

  /** Interrompt le plan d'un villageois (son lieu de travail a disparu…). */
  resetPlan(v: VillagerInfo) {
    delete v.data.scene; // n'est plus dans une scène (altercation, rencontre)
    this.clearPlan(v as Villager);
  }

  private clearPlan(w: Villager) {
    w.plan = [];
    w.dest = undefined;
    w.path = undefined;
    w.root.setEnabled(true);
    this.setCarry(w, undefined);
  }

  /** Vrai si le villageois peut être interrompu sans rien casser : visible, les mains vides, pas
   *  dans une scène (data.scene), pas sur un ponton ni en train d'entrer quelque part. */
  isFree(info: VillagerInfo) {
    const v = info as Villager;
    if (!v.root.isEnabled() || v.carry || v.data.scene || v.escape) return false;
    const k = v.plan[0]?.k;
    return k === undefined || k === "go" || k === "wait" || (k === "work" && (v.plan[0] as { style: string }).style === "discuter");
  }

  /** Remplace le plan d'un villageois (scène de vie, altercation…). */
  setPlan(info: VillagerInfo, steps: Step[]) {
    const v = info as Villager;
    this.clearPlan(v);
    v.plan = steps;
    v.stepTime = 0;
    v.wait = 0;
  }

  /** Bulle au-dessus de la tête : « ! », « ? », « ?! », « … », « ♪ »… */
  emote(info: VillagerInfo, text: string, t = 2.2) {
    const v = info as Villager;
    v.bubble?.mesh.dispose();
    const mesh = CreatePlane(`${v.root.name}-bulle`, { size: 0.62 }, this.scene);
    mesh.material = this.bubbleMaterial(text);
    mesh.parent = v.root;
    mesh.position.y = 2.35;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.scaling.setAll(0.01);
    v.bubble = { mesh, left: t };
  }

  private bubbleMaterial(text: string) {
    let m = this.bubbles.get(text);
    if (m) return m;
    const tex = new DynamicTexture(`bulle-${text}`, { width: 128, height: 128 }, this.scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    // Bulle de BD : rond blanc cerclé, petite pointe vers le bas.
    ctx.fillStyle = "#fffdf4";
    ctx.strokeStyle = "#3a2c1c";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(64, 56, 46, 0, Math.PI * 2);
    ctx.moveTo(52, 98); ctx.lineTo(64, 124); ctx.lineTo(76, 98);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(64, 56, 43, 0, Math.PI * 2); ctx.fill();
    const color: Record<string, string> = { "!": "#d23a1e", "!!": "#d23a1e", "?": "#2a6fd6", "?!": "#e07a10", "…": "#6b6b6b", "♪": "#1f9d55", "☺": "#1f9d55" };
    ctx.fillStyle = color[text] ?? "#3a2c1c";
    ctx.font = `bold ${text.length > 1 ? 52 : 66}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 64, 58);
    tex.update();
    m = new StandardMaterial(`bulle-${text}`, this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.emissiveColor = Color3.White();
    m.disableLighting = true;
    m.backFaceCulling = false;
    this.bubbles.set(text, m);
    return m;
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
    if (Math.hypot(to.x - v.pos.x, to.z - v.pos.z) < 0.05) return;
    this.turn(v, Math.atan2(to.x - v.pos.x, to.z - v.pos.z), dt);
  }

  /** Tourne vers un cap, en douceur et sans dépasser TURN_RATE. Renvoie l'écart restant. */
  private turn(v: Villager, target: number, dt: number, rate = TURN_RATE) {
    const delta = Math.atan2(Math.sin(target - v.heading), Math.cos(target - v.heading));
    const step = Math.sign(delta) * Math.min(Math.abs(delta) * Math.min(1, dt * 7), rate * dt, Math.abs(delta));
    v.heading += step;
    v.root.rotation.y = v.heading;
    return delta - step;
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
    const done = () => { v.plan.shift(); v.stepTime = 0; v.dest = undefined; v.prevPath = v.path; v.prevIdx = v.pathIdx; v.path = undefined; v.directFrom = undefined; v.hurry = 1; v.tracked = undefined; };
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
      case "emote": this.emote(v, step.text, step.t); done(); return true;
      case "play":
        this.face(v, step.face, dt);
        this.play(v, step.clip, (step.rate ?? 1) * v.rate);
        if (v.stepTime >= step.t || step.until?.()) { v.walking = true; done(); }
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
          this.play(v, step.style, (step.rate ?? 1) * v.rate);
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
        // Il se tourne d'abord vers le point suivant (pas de marche en crabe), puis avance.
        const left = dist > 0.05 ? this.turn(v, Math.atan2(dx, dz), dt) : 0;
        const stepLen = this.pace(v) * dt * Math.max(0, (Math.cos(left) - 0.5) / 0.5);
        if (stepLen <= 0) {
          this.play(v, v.carry && HELD.has(v.carry.what) ? "porter_marcher" : "marcher", 0.5 * v.rate);
          v.walking = true;
          return true;
        }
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
        }
        this.setWalking(v, true);
        v.root.position.copyFrom(v.pos);
        v.root.rotation.y = v.heading;
        if (v.directIndex !== undefined && v.directIndex >= step.path.length) { v.directIndex = undefined; done(); }
        return true;
      }
      case "go": {
        v.hurry = step.fast ?? 1;
        // Cible qui bouge : on recalcule la destination quand elle s'est éloignée.
        v.retrack -= dt;
        if (step.track && v.dest && v.retrack <= 0 && Vector3.Distance(step.to, v.tracked ?? v.dest) > 0.8) {
          v.dest = undefined; v.path = undefined;
        }
        if (!v.dest) {
          const spot = this.walkable(step.to.x, step.to.z) ? step.to.clone() : this.nearestWalkable(step.to, 0.5);
          if (!spot) { done(); return true; }
          spot.y = this.groundHeight(spot.x, spot.z) ?? spot.y;
          v.dest = spot;
          // Nouvelle cible tout près de l'ancienne (suivre un chef, une cible qui bouge) : même chemin.
          const old = v.path ?? v.prevPath;
          if (old && old.length > 1 && Vector3.Distance(old[old.length - 1], spot) < 2) {
            const idx = old === v.path ? v.pathIdx : v.prevIdx;
            v.path = old.slice(0, -1).concat(spot);
            v.pathIdx = Math.min(idx, v.path.length - 1);
          }
          v.prevPath = undefined;
          v.tracked = step.to.clone();
          v.retrack = 0.5;
        }
        const near = step.near ?? 0.6;
        // Quand on suit quelqu'un, on s'arrête à « near » de lui (pas sur lui).
        const r = Vector3.Distance(v.pos, step.to) < near && step.track ? "arrived" : this.moveToward(v, dt, near);
        const timeout = v.stepTime > (step.max ?? 90);
        if (step.until?.()) { done(); return true; }
        if (r === "arrived") {
          // Escorte, filature : arrivé, il attend près de la cible tant qu'on le lui demande.
          if (step.stay?.() && !timeout) { this.setWalking(v, false); this.face(v, step.to, dt); return true; }
          done();
          return true;
        }
        if (r === "stuck" && v.stuck > 6) {
          v.stuck = 0;
          if (!step.stay || timeout) done(); else { v.dest = undefined; v.path = undefined; }
          return true;
        }
        if (timeout) done();
        return true;
      }
    }
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.budget = PATH_BUDGET;
    this.prewarm();
    for (const v of this.villagers) {
      this.updateBubble(v, dt);
      v.noAvoid = Math.max(0, v.noAvoid - dt);
      v.greetIn -= dt;
      if (v.escape) {
        // Sortie d'un chantier posé sur lui : quelques pas vers l'extérieur, sans vérifier le sol.
        const e = v.escape, dx = e.x - v.pos.x, dz = e.z - v.pos.z, d = Math.hypot(dx, dz);
        const left = this.turn(v, Math.atan2(dx, dz), dt);
        if (d < 0.15) { v.escape = undefined; v.stuck = 0; continue; }
        const stepLen = Math.min(d, this.pace(v) * 1.2 * dt * Math.max(0, Math.cos(left)));
        v.pos.set(v.pos.x + (dx / d) * stepLen, this.groundHeight(v.pos.x, v.pos.z) ?? v.pos.y, v.pos.z + (dz / d) * stepLen);
        v.root.position.copyFrom(v.pos);
        this.setWalking(v, true);
        continue;
      }
      if (this.runPlan(v, dt)) continue;
      if (v.wait > 0) {
        v.wait -= dt;
        this.setWalking(v, false);
        this.lookAround(v, dt);
        continue;
      }
      if (!v.dest) {
        v.dest = this.randomSpot();
        v.path = undefined;
        if (!v.dest) { v.wait = 1; continue; }
      }
      const r = this.moveToward(v, dt, 0.6);
      if (r === "arrived") {
        v.dest = undefined;
        v.wait = rand(1.5, 6); // fait une pause, regarde autour
        v.lookIn = rand(0.4, 1.5);
      } else if (r === "stuck" && v.stuck > 2.5) {
        v.dest = undefined; v.stuck = 0; v.wait = rand(0.3, 1.2); this.setWalking(v, false);
      }
    }
  }

  /** Relève d'avance les cases autour du village, 2 ms par image au plus : les chemins se
   *  calculent ensuite sans à-coups. */
  private prewarm() {
    const w = this.terrain.warm, frame = this.scene.getFrameId();
    if (w.frame === frame) return; // une seule foule s'en charge à chaque image
    w.frame = frame;
    const maxR = Math.ceil((this.opts.roamRadius + 12) / CELL);
    if (w.r > maxR) return;
    const ci = Math.round(this.opts.center.x / CELL), ck = Math.round(this.opts.center.z / CELL);
    const t0 = performance.now();
    while (w.r <= maxR && performance.now() - t0 < 2) {
      // Anneau carré de rayon r, parcouru case par case.
      const side = Math.max(1, 8 * w.r);
      for (let n = 0; n < 16 && w.a < side; n++, w.a++) {
        const r = w.r, a = w.a, q = Math.floor(a / Math.max(1, 2 * r)), o = a % Math.max(1, 2 * r) - r;
        const [di, dk] = r === 0 ? [0, 0] : q === 0 ? [o, -r] : q === 1 ? [r, o] : q === 2 ? [-o, r] : [-r, -o];
        this.freeCell(ci + di, ck + dk);
      }
      if (w.a >= side) { w.r++; w.a = 0; }
    }
  }

  /** Pendant une pause, il regarde de temps en temps ailleurs (en tournant le corps). */
  private lookAround(v: Villager, dt: number) {
    v.lookIn -= dt;
    if (v.lookIn <= 0) {
      v.look = v.heading + rand(-1.3, 1.3);
      v.lookIn = rand(1.5, 3.5);
    }
    if (v.look !== undefined && Math.abs(this.turn(v, v.look, dt, 1.6)) < 0.02) v.look = undefined;
  }

  private updateBubble(v: Villager, dt: number) {
    const b = v.bubble;
    if (!b) return;
    b.left -= dt;
    // Petit « pop » à l'apparition, rétrécit à la fin.
    const s = b.left < 0.25 ? Math.max(0, b.left / 0.25) : Math.min(1, b.mesh.scaling.x + dt * 7);
    b.mesh.scaling.setAll(Math.max(0.01, s));
    b.mesh.position.y = 2.35 + Math.sin(b.left * 6) * 0.03;
    if (b.left <= 0) { b.mesh.dispose(); v.bubble = undefined; }
  }

  // --- Chemins ---------------------------------------------------------------------------------
  /** Vrai si un corps entier tient sur la case (i, k). */
  private freeCell(i: number, k: number) {
    const key = (i + 4096) * 8192 + (k + 4096);
    let f = this.free.get(key);
    if (f === undefined) {
      // La case et ses quatre voisines (le corps fait BODY_RADIUS de rayon) doivent être praticables.
      const r = Math.round(BODY_RADIUS / CELL);
      f = this.cell(i, k) !== null && this.cell(i + r, k) !== null && this.cell(i - r, k) !== null
        && this.cell(i, k + r) !== null && this.cell(i, k - r) !== null;
      this.free.set(key, f);
    }
    return f;
  }

  /** Case libre la plus proche (spirale), ou undefined. */
  private nearFree(i: number, k: number, radius: number): [number, number] | undefined {
    if (this.freeCell(i, k)) return [i, k];
    for (let r = 1; r <= radius; r++) {
      for (let a = -r; a <= r; a++) {
        for (const [di, dk] of [[a, -r], [a, r], [-r, a], [r, a]]) {
          if (this.freeCell(i + di, k + dk)) return [i + di, k + dk];
        }
      }
    }
    return undefined;
  }

  /** Vrai si on peut marcher tout droit de a à b (sol praticable, pas de marche trop haute). */
  private clearLine(a: Vector3, b: Vector3) {
    // Un couloir de 40 cm : le marcheur dévie un peu de la ligne idéale (virages, évitement).
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 1e-3) return true;
    const px = (-(b.z - a.z) / d) * 0.2, pz = ((b.x - a.x) / d) * 0.2;
    return this.clearRay(a.x, a.z, b.x, b.z) && this.clearRay(a.x + px, a.z + pz, b.x + px, b.z + pz) && this.clearRay(a.x - px, a.z - pz, b.x - px, b.z - pz);
  }

  private clearRay(ax: number, az: number, bx: number, bz: number) {
    const a = { x: ax, z: az }, b = { x: bx, z: bz };
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / 0.12));
    let pi = Math.round(a.x / CELL), pk = Math.round(a.z / CELL);
    let prev = this.cell(pi, pk);
    for (let s = 1; s <= n; s++) {
      const i = Math.round((a.x + ((b.x - a.x) * s) / n) / CELL), k = Math.round((a.z + ((b.z - a.z) * s) / n) / CELL);
      if (i === pi && k === pk) continue;
      if (!this.freeCell(i, k)) return false;
      // En diagonale d'une case à l'autre : les deux cases d'angle aussi (on ne rase pas un coin).
      if (i !== pi && k !== pk && (!this.freeCell(i, pk) || !this.freeCell(pi, k))) return false;
      const h = this.cell(i, k);
      if (h === null || (prev !== null && Math.abs(h - prev) > MAX_SLOPE * CELL * 1.5 + 0.06)) return false;
      prev = h; pi = i; pk = k;
    }
    return true;
  }

  /** Chemin le plus court sur la grille de CELL m (A*), en contournant murs, emprises des bâtiments,
   *  pics rocheux, eau et bord de l'île, puis lissé (on coupe les angles quand la ligne est libre). */
  private findPath(from: Vector3, to: Vector3): Vector3[] {
    if (NO_PATHS) return [to]; // ?chemins=0 : ancien comportement (ligne droite), pour comparer
    if (Math.hypot(to.x - from.x, to.z - from.z) < 30 && this.clearLine(from, to)) return [to];
    const start = this.nearFree(Math.round(from.x / CELL), Math.round(from.z / CELL), 4);
    const goal = this.nearFree(Math.round(to.x / CELL), Math.round(to.z / CELL), 8);
    if (!start || !goal) return [];
    const id = (i: number, k: number) => (i + 4096) * 8192 + (k + 4096);
    const [gi, gk] = goal;
    const h = (i: number, k: number) => {
      const dx = Math.abs(i - gi), dk = Math.abs(k - gk);
      return Math.max(dx, dk) + 0.414 * Math.min(dx, dk);
    };
    const g = new Map<number, number>();
    const parent = new Map<number, number>();
    const closed = new Set<number>();
    // Tas binaire minimal sur f.
    const heap: { f: number; i: number; k: number }[] = [];
    const push = (n: { f: number; i: number; k: number }) => {
      heap.push(n);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p].f <= heap[c].f) break;
        [heap[p], heap[c]] = [heap[c], heap[p]]; c = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1, r = l + 1;
          let m = c;
          if (l < heap.length && heap[l].f < heap[m].f) m = l;
          if (r < heap.length && heap[r].f < heap[m].f) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
        }
      }
      return top;
    };
    const s0 = id(start[0], start[1]);
    g.set(s0, 0);
    push({ f: h(start[0], start[1]), i: start[0], k: start[1] });
    let best = s0, bestH = h(start[0], start[1]), found = false, expanded = 0;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    const t0 = performance.now();
    while (heap.length > 0 && expanded < MAX_EXPAND) {
      // Trop long (cases jamais relevées) : on part vers le point le plus proche trouvé, la suite plus tard.
      if ((expanded & 63) === 63 && performance.now() - t0 > PATH_FRAME_MS) break;
      const cur = pop();
      const cid = id(cur.i, cur.k);
      if (closed.has(cid)) continue;
      closed.add(cid);
      expanded++;
      if (cur.i === gi && cur.k === gk) { best = cid; found = true; break; }
      const ch = h(cur.i, cur.k);
      if (ch < bestH) { bestH = ch; best = cid; }
      const cy = this.cell(cur.i, cur.k);
      for (const [di, dk, cost] of DIRS) {
        const ni = cur.i + di, nk = cur.k + dk;
        const nid = id(ni, nk);
        if (closed.has(nid) || !this.freeCell(ni, nk)) continue;
        // En diagonale, les deux cases d'angle doivent être libres (on ne rase pas les murs).
        if (di !== 0 && dk !== 0 && (!this.freeCell(cur.i + di, cur.k) || !this.freeCell(cur.i, cur.k + dk))) continue;
        const ny = this.cell(ni, nk);
        if (cy === null || ny === null || Math.abs(ny - cy) > MAX_SLOPE * cost * CELL + 0.06) continue;
        const ng = g.get(cid)! + cost;
        if (ng >= (g.get(nid) ?? Infinity)) continue;
        g.set(nid, ng);
        parent.set(nid, cid);
        push({ f: ng + h(ni, nk) * 1.25, i: ni, k: nk });
      }
    }
    // Pas de chemin complet : on va au plus près de la cible.
    const cells: Vector3[] = [];
    for (let c: number | undefined = best; c !== undefined; c = parent.get(c)) {
      const i = Math.floor(c / 8192) - 4096, k = (c % 8192) - 4096;
      cells.push(new Vector3(i * CELL, this.cell(i, k) ?? from.y, k * CELL));
    }
    cells.reverse();
    if (found) cells.push(to);
    // Lissage : du point courant, on saute au point le plus lointain visible en ligne droite.
    const out: Vector3[] = [];
    let anchor = from, i = 0;
    while (i < cells.length) {
      let j = i;
      while (j + 1 < cells.length && j - i < 40 && this.clearLine(anchor, cells[j + 1])) j++;
      out.push(cells[j]);
      anchor = cells[j];
      i = j + 1;
    }
    return out;
  }

  /** Écart à prendre pour ne pas bousculer les autres : on garde sa droite en se croisant. */
  private avoid(v: Villager, dx: number, dz: number): [number, number] {
    if (v.noAvoid > 0) return [dx, dz];
    let ax = 0, az = 0;
    for (const o of AGENTS) {
      if (o === v || !o.root.isEnabled()) continue;
      const rx = o.pos.x - v.pos.x, rz = o.pos.z - v.pos.z;
      const d2 = rx * rx + rz * rz;
      if (d2 > AVOID_RANGE * AVOID_RANGE || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const ahead = (rx * dx + rz * dz) / d;
      if (d < 0.75) { ax -= (rx / d) * (0.75 - d) * 2.5; az -= (rz / d) * (0.75 - d) * 2.5; }
      if (ahead < 0.3) continue;
      const w = (1 - d / AVOID_RANGE) * ahead;
      // Côté droit de la marche (cap atan2(x, z) : la droite est (dz, -dx)).
      ax += dz * w * 0.9;
      az += -dx * w * 0.9;
      // Croisement poli : quand deux passants se croisent de près, l'un salue parfois l'autre.
      const facing = Math.sin(o.heading) * Math.sin(v.heading) + Math.cos(o.heading) * Math.cos(v.heading);
      if (d < 1.8 && facing < -0.6 && v.greetIn <= 0 && o.greetIn <= 0 && o.walking && v.crowd === o.crowd && !v.data.scene) {
        v.greetIn = o.greetIn = rand(12, 25);
        if (Math.random() < 0.45) this.emote(v, Math.random() < 0.5 ? "☺" : "♪", 1.6);
      }
    }
    const x = dx + ax, z = dz + az, n = Math.hypot(x, z);
    return n < 1e-4 ? [dx, dz] : [x / n, z / n];
  }

  /** Avance d'un pas vers v.dest en suivant le chemin calculé ; toujours dans le sens de la marche. */
  private moveToward(v: Villager, dt: number, near: number): "arrived" | "moving" | "stuck" {
    const dest = v.dest!;
    const dist = Math.hypot(dest.x - v.pos.x, dest.z - v.pos.z);
    if (dist < near) { v.path = undefined; this.setWalking(v, false); return "arrived"; }
    if (!v.path) {
      const frame = this.scene.getFrameId();
      if (pathClock.frame !== frame) { pathClock.frame = frame; pathClock.spent = 0; }
      // Calculs limités par image (nombre et temps) : le reste attend l'image suivante.
      if (this.budget <= 0 || pathClock.spent > PATH_FRAME_MS) { this.setWalking(v, false); return "moving"; }
      this.budget--;
      const t0 = performance.now();
      v.path = this.findPath(v.pos, dest);
      pathClock.spent += performance.now() - t0;
      v.pathIdx = 0;
      if (v.path.length === 0) { v.stuck += 1; this.setWalking(v, false); return "stuck"; }
    }
    // Point de passage visé (on passe au suivant dès qu'on en est proche).
    let wp = v.path[v.pathIdx];
    while (wp && v.pathIdx < v.path.length - 1 && Math.hypot(wp.x - v.pos.x, wp.z - v.pos.z) < 0.5) wp = v.path[++v.pathIdx];
    if (!wp) { v.path = undefined; return "moving"; }
    if (v.pathIdx === v.path.length - 1 && Math.hypot(wp.x - v.pos.x, wp.z - v.pos.z) < Math.max(0.3, near)) {
      // Fin d'un chemin incomplet : s'il a avancé, on calcule la suite ; sinon la cible est hors d'atteinte.
      const went = v.path.length > 1;
      v.path = undefined;
      if (Math.hypot(wp.x - dest.x, wp.z - dest.z) > near) {
        if (went) return "moving";
        v.stuck += 3; this.setWalking(v, false); return "stuck";
      }
      this.setWalking(v, false);
      return "arrived";
    }
    let dx = wp.x - v.pos.x, dz = wp.z - v.pos.z;
    const dl = Math.hypot(dx, dz) || 1;
    [dx, dz] = this.avoid(v, dx / dl, dz / dl);
    // Le corps se tourne vers la direction voulue ; il n'avance que dans le sens où il regarde,
    // et presque pas tant qu'il n'est pas tourné (demi-tour sur place, jamais en crabe).
    const left = this.turn(v, Math.atan2(dx, dz), dt);
    const align = Math.cos(left);
    const factor = align > 0.35 ? (align - 0.35) / 0.65 : 0;
    const stepLen = this.pace(v) * v.hurry * factor * dt;
    const hx = Math.sin(v.heading), hz = Math.cos(v.heading);
    let moved = false;
    if (stepLen > 0) {
      const nx = v.pos.x + hx * stepLen, nz = v.pos.z + hz * stepLen;
      const inWall = !this.walkable(v.pos.x, v.pos.z);
      const h = (inWall || this.walkable(nx, nz)) ? this.groundHeight(nx, nz) : null;
      if (h !== null && (inWall || Math.abs(h - v.pos.y) <= MAX_SLOPE * Math.max(stepLen, CELL))) {
        v.pos.set(nx, h, nz);
        moved = true;
      } else {
        // Il frôle un coin : il glisse un peu de côté (petit écart, il continue de regarder devant).
        for (const off of [0.35, -0.35, 0.7, -0.7]) {
          const a = v.heading + off, sx = v.pos.x + Math.sin(a) * stepLen, sz = v.pos.z + Math.cos(a) * stepLen;
          const sh = this.walkable(sx, sz) ? this.groundHeight(sx, sz) : null;
          if (sh === null || Math.abs(sh - v.pos.y) > MAX_SLOPE * Math.max(stepLen, CELL)) continue;
          v.pos.set(sx, sh, sz);
          v.heading += off * 0.15;
          moved = true;
          break;
        }
      }
    }
    // Animation de marche calée sur la vitesse réelle (pieds qui ne glissent pas).
    const held = !!v.carry && HELD.has(v.carry.what);
    const clip = held ? "porter_marcher" : "marcher";
    v.walking = true;
    this.play(v, clip, Math.max(0.45, (this.pace(v) * v.hurry * Math.max(factor, 0.3)) / CLIP_SPEED[clip]) * v.rate);
    v.root.position.copyFrom(v.pos);
    v.repathIn -= dt;
    if (moved) { v.stuck = 0; v.turning = 0; return "moving"; }
    if (factor === 0) {
      // Il tourne sur place : normal un instant ; trop longtemps, c'est que les autres le gênent.
      v.turning += dt;
      if (v.turning > 1.5) { v.noAvoid = 1.2; v.turning = 0; }
      return "moving";
    }
    // Bloqué (souvent un passant qui l'a poussé contre un mur) : sans évitement un moment,
    // puis nouveau chemin (pas plus d'une fois par seconde et demie).
    v.stuck += dt;
    v.noAvoid = 0.8;
    if (v.stuck > 1.5 && dist < 1.6) { v.stuck = 0; v.path = undefined; this.setWalking(v, false); return "arrived"; }
    if (v.stuck > 0.6 && v.repathIn <= 0) { v.path = undefined; v.repathIn = 1.5; }
    return "stuck";
  }

  dispose() {
    this.villagers.splice(0).forEach(v => { AGENTS.delete(v); v.bubble?.mesh.dispose(); v.carry?.node.dispose(); v.clips.forEach(g => g.dispose()); v.root.dispose(); });
    this.bubbles.forEach(m => { m.diffuseTexture?.dispose(); m.dispose(); });
    this.template?.dispose();
  }
}
