// Vie du village : chaque villageois a une maison et souvent un métier, et enchaîne des tâches
// au lieu d'errer. Fermiers (récolter, arroser, rapporter un panier), mineurs (entrer dans la
// mine, ressortir avec un cristal, le déposer), dockers (décharger les bateaux amarrés au port),
// employé de l'hôtel de ville, et flâneurs qui discutent. Les mines ont aussi un traîneau qu'un
// mineur pousse hors de la galerie, plein, et ramène en le tirant, vide. Objets portés, tas de caisses et de cristaux : faits ici en
// formes simples, en attendant des modèles.
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Scene } from "@babylonjs/core/scene";
import type { AirshipFleet } from "./airships";
import type { Footprint } from "./placement";
import { CLIP_SPEED, type Carry, type Puppet, type Step, type VillagerCrowd, type VillagerInfo } from "./villagers";

/** Places de travail par bâtiment. */
export const JOBS: Record<string, number> = { ferme: 3, "mine-de-cristal": 2, port: 3, "hotel-de-ville": 1 };
/** Habitants par maison. */
export const RESIDENTS = 3;

export interface LifeBuilding {
  key: string;
  type: string;
  node: TransformNode;
  fp: Footprint;
  /** Rotation du modèle (rotation.y) : sa façade (porte) est du côté -Z local. */
  angle: number;
  y: number;
}

export interface LifeOptions {
  fleet: AirshipFleet;
  groundHeight: (x: number, z: number) => number | null;
  /** Fabrique le mineur qui pousse le traîneau (undefined tant que le modèle n'est pas chargé). */
  makeDriver?: (name: string) => Puppet | undefined;
  shadows?: ShadowGenerator;
  /** La foule des villageois (rencontres à deux : on donne aussi un plan à l'autre). */
  crowd?: VillagerCrowd;
}

/** Vitesse du traîneau (m/s), celle des clips « pousser » et « tirer ». */
const SLED_SPEED = 0.9;
/** Distance du centre du traîneau au villageois qui le pousse (derrière) ou le tire (devant). */
const PUSH_GAP = 1.2 + 0.12 + 0.52;
const PULL_GAP = 1.2 + 0.5 + 0.27;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

interface Pile {
  node: TransformNode;
  items: AbstractMesh[];
  make: () => AbstractMesh;
  max: number;
}

interface Sled {
  root: TransformNode;
  load: TransformNode;
  door: Vector3;
  out: Vector3;
  heading: number;
  state: "sortie" | "dehors" | "retour" | "dedans";
  t: number;
  pile: Pile;
  driver?: Puppet;
}

export class VillageLife {
  private readonly scene: Scene;
  private readonly opts: LifeOptions;
  private readonly buildings = new Map<string, LifeBuilding>();
  private readonly piles = new Map<string, Pile>();
  private readonly sleds = new Map<string, Sled>();
  private readonly mats = new Map<string, StandardMaterial>();

  constructor(scene: Scene, opts: LifeOptions) {
    this.scene = scene;
    this.opts = opts;
  }

  // --- Bâtiments ---------------------------------------------------------------------------
  add(b: LifeBuilding) {
    this.buildings.set(b.key, b);
    if (b.type === "mine-de-cristal") {
      const pile = this.makePile(`tas-cristaux-${b.key}`, this.local(b, b.fp.hw * 0.55, -(b.fp.hd + 2.5)), () => this.crystal(0.32), 9);
      this.piles.set(b.key, pile);
      this.sleds.set(b.key, this.makeSled(b, pile));
    }
    if (b.type === "port") {
      // Tas de caisses sur la plateforme, à côté du pivot.
      this.piles.set(b.key, this.makePile(`tas-caisses-${b.key}`, this.fromPivot(b, 5, -3, b.y + 0.05), () => this.crate(), 12));
    }
  }

  clear() {
    this.buildings.clear();
    this.piles.forEach(p => p.node.dispose());
    this.piles.clear();
    this.sleds.forEach(s => { s.root.dispose(); s.driver?.dispose(); });
    this.sleds.clear();
  }

  dispose() {
    this.clear();
    this.mats.forEach(m => m.dispose());
  }

  /** Point du monde à partir d'une position locale au bâtiment (x, z dans son repère tourné). */
  private local(b: LifeBuilding, lx: number, lz: number, y?: number) {
    const c = Math.cos(b.angle), s = Math.sin(b.angle);
    const x = b.fp.x + lx * c + lz * s, z = b.fp.z - lx * s + lz * c;
    return new Vector3(x, y ?? this.opts.groundHeight(x, z) ?? b.y, z);
  }

  /** Comme local(), mais depuis le pivot du modèle (le port : centre de sa plateforme). */
  private fromPivot(b: LifeBuilding, lx: number, lz: number, y?: number) {
    const c = Math.cos(b.angle), s = Math.sin(b.angle), p = b.node.position;
    const x = p.x + lx * c + lz * s, z = p.z - lx * s + lz * c;
    return new Vector3(x, y ?? this.opts.groundHeight(x, z) ?? b.y, z);
  }

  /** Devant la porte (façade côté -Z local). */
  private door(b: LifeBuilding, offset = 0) {
    return this.local(b, offset, -(b.fp.hd + 1.2));
  }

  /** Un point autour du bâtiment, juste à l'extérieur de son emprise. */
  private around(b: LifeBuilding) {
    const side = Math.floor(Math.random() * 4), t = rand(-0.85, 0.85), d = rand(1.3, 3);
    const [lx, lz] = side === 0 ? [t * b.fp.hw, -(b.fp.hd + d)] : side === 1 ? [t * b.fp.hw, b.fp.hd + d]
      : side === 2 ? [-(b.fp.hw + d), t * b.fp.hd] : [b.fp.hw + d, t * b.fp.hd];
    return this.local(b, lx, lz);
  }

  private ofType(type: string) {
    return [...this.buildings.values()].filter(b => b.type === type);
  }

  // --- Métiers -----------------------------------------------------------------------------
  private assign(v: VillagerInfo, all: readonly VillagerInfo[]) {
    const has = (key: unknown) => typeof key === "string" && this.buildings.has(key);
    if (!has(v.data.home)) {
      const counts = new Map<string, number>();
      all.forEach(o => { if (has(o.data.home)) counts.set(o.data.home as string, (counts.get(o.data.home as string) ?? 0) + 1); });
      const houses = this.ofType("maison").filter(h => (counts.get(h.key) ?? 0) < RESIDENTS);
      houses.sort((a, b) => Vector3.Distance(v.pos, this.door(a)) - Vector3.Distance(v.pos, this.door(b)));
      v.data.home = houses[0]?.key;
    }
    // Un villageois sur cinq reste flâneur ; les autres prennent la place libre la plus proche.
    if (!has(v.data.job) && v.id % 5 !== 0) {
      const counts = new Map<string, number>();
      all.forEach(o => { if (has(o.data.job)) counts.set(o.data.job as string, (counts.get(o.data.job as string) ?? 0) + 1); });
      const free = [...this.buildings.values()].filter(b => (JOBS[b.type] ?? 0) > (counts.get(b.key) ?? 0));
      free.sort((a, b) => Vector3.Distance(v.pos, a.node.position) - Vector3.Distance(v.pos, b.node.position));
      v.data.job = free[0]?.key;
    }
  }

  /** Prochaine série de tâches d'un villageois (appelé quand il a fini la précédente). */
  nextPlan(v: VillagerInfo, all: readonly VillagerInfo[]): Step[] | undefined {
    this.assign(v, all);
    const home = this.buildings.get(v.data.home as string);
    const job = this.buildings.get(v.data.job as string);
    // De temps en temps, il rentre chez lui un moment.
    if (home && Math.random() < (job ? 0.18 : 0.3)) {
      return [{ k: "carry" }, { k: "go", to: this.door(home) }, { k: "hide", t: rand(8, 22), face: home.node.position }, { k: "wait", t: rand(0.5, 2) }];
    }
    if (job) {
      switch (job.type) {
        case "ferme": return this.farmer(job);
        case "mine-de-cristal": return this.miner(job);
        case "port": return this.docker(job);
        case "hotel-de-ville": return [{ k: "go", to: this.door(job) }, { k: "hide", t: rand(10, 25), face: job.node.position }, { k: "wait", t: rand(1, 3) }];
      }
    }
    // Parfois une petite rencontre : il retrouve quelqu'un et ils bavardent un moment.
    if (Math.random() < (job ? 0.12 : 0.4)) {
      const meet = this.meet(v, all);
      if (meet) return meet;
    }
    return this.idler();
  }

  /** Deux villageois se retrouvent à mi-chemin, se saluent, bavardent, puis repartent. */
  private meet(v: VillagerInfo, all: readonly VillagerInfo[]): Step[] | undefined {
    const crowd = this.opts.crowd;
    if (!crowd || v.data.scene) return undefined;
    const friends = all.filter(o => o !== v && crowd.isFree(o) && Vector3.Distance(o.pos, v.pos) < 25 && Vector3.Distance(o.pos, v.pos) > 2);
    const f = pick(friends);
    if (!f) return undefined;
    const mid = v.pos.add(f.pos).scale(0.5);
    const u = f.pos.subtract(v.pos); u.y = 0; u.normalize();
    const mine = crowd.nearestWalkable(mid.subtract(u.scale(0.7)), 0.25);
    const theirs = crowd.nearestWalkable(mid.add(u.scale(0.7)), 0.25);
    if (!mine || !theirs) return undefined;
    const scene = { kind: "rencontre" };
    v.data.scene = scene; f.data.scene = scene;
    const talk = rand(5, 10);
    const part = (me: VillagerInfo, spot: Vector3, other: VillagerInfo, otherSpot: Vector3, first: boolean): Step[] => [
      { k: "go", to: spot, near: 0.35, max: 25 },
      { k: "until", fn: () => Vector3.Distance(other.pos, otherSpot) < 0.8, max: 12, face: other.pos },
      ...(first ? [{ k: "emote", text: Math.random() < 0.5 ? "☺" : "♪", t: 1.8 } as Step] : []),
      { k: "wait", t: first ? 0.4 : 1.0, face: other.pos },
      { k: "work", style: "discuter", t: talk, face: other.pos, rate: rand(0.85, 1.15) },
      { k: "wait", t: rand(0.4, 1.2), face: other.pos },
      { k: "call", fn: () => { if (me.data.scene === scene) delete me.data.scene; } },
    ];
    crowd.setPlan(f, part(f, theirs, v, mine, false));
    return part(v, mine, f, theirs, true);
  }

  /** Dépôt des récoltes : hôtel de ville s'il existe, sinon la porte du bâtiment. */
  private depot(fallback: LifeBuilding) {
    const hall = this.ofType("hotel-de-ville")[0];
    return hall ? this.door(hall, rand(-3, 3)) : this.door(fallback, rand(-2, 2));
  }

  private farmer(farm: LifeBuilding): Step[] {
    const steps: Step[] = [];
    const watering = Math.random() < 0.4;
    steps.push({ k: "carry", what: watering ? "arrosoir" : undefined });
    for (let i = 0; i < 3; i++) {
      const spot = this.around(farm);
      steps.push({ k: "go", to: spot }, { k: "work", t: rand(3.5, 7), style: watering ? "arroser" : "recolter", face: farm.node.position });
    }
    if (!watering) {
      // Rapporte le panier de la récolte.
      steps.push({ k: "work", style: "prendre", what: "panier", face: farm.node.position }, { k: "go", to: this.depot(farm) }, { k: "work", style: "poser" });
    }
    steps.push({ k: "carry" });
    return steps;
  }

  private miner(mine: LifeBuilding): Step[] {
    const pile = this.piles.get(mine.key);
    return [
      { k: "carry" },
      { k: "go", to: this.door(mine, rand(-2.5, 2.5)) },
      { k: "hide", t: rand(6, 12), face: mine.node.position }, // dans la galerie
      { k: "work", style: "prendre", what: "cristal", face: mine.node.position }, // ramasse le bloc qu'il a sorti
      { k: "go", to: pile ? pile.node.position.add(new Vector3(rand(-1.5, 1.5), 0, rand(-1.5, 1.5))) : this.depot(mine) },
      { k: "work", style: "poser", face: pile?.node.position },
      { k: "call", fn: () => { if (pile) this.addTo(pile); } },
    ];
  }

  private docker(port: LifeBuilding): Step[] {
    const pile = this.piles.get(port.key);
    const docked = this.opts.fleet.dockedAt(port.key);
    const land = this.fromPivot(port, rand(-3, 3), -13); // sur l'île, derrière la plateforme
    if (docked.length === 0 || !pile) {
      // Pas de bateau : il attend en discutant au bout du quai.
      return [{ k: "go", to: land }, { k: "work", t: rand(4, 8), style: "discuter", face: port.node.position }];
    }
    const d = pick(docked);
    const deck = port.node.getChildMeshes(false);
    const pivot = new Vector3(port.node.position.x, port.y + 0.6, port.node.position.z);
    // Le long de l'axe du ponton (direction des quais), puis jusqu'au point d'amarrage.
    const along = Vector3.Dot(d.pos.subtract(pivot), d.out);
    const axis = pivot.add(d.out.scale(Math.max(0, along - 3)));
    axis.y = d.pos.y - 0.4;
    const berth = d.pos.subtract(d.out.scale(1.5));
    berth.y = d.pos.y - 0.4;
    const stack = pile.node.position.clone();
    const out: Vector3[] = [pivot, axis, berth];
    return [
      { k: "carry" },
      { k: "go", to: land },
      { k: "direct", path: out, deck },
      { k: "wait", t: rand(0.5, 1.5), face: d.pos.add(d.out.scale(4)) },
      { k: "work", style: "prendre", what: "caisse", face: d.pos.add(d.out.scale(4)) },
      { k: "direct", path: [axis, pivot, stack.add(new Vector3(0, 0, -1.2))], deck },
      { k: "work", style: "poser", face: stack },
      { k: "call", fn: () => this.addTo(pile) },
      { k: "direct", path: [pivot, land], deck },
    ];
  }

  private idler(): Step[] | undefined {
    // Flâneur : va discuter près de l'hôtel de ville ou d'une maison, sinon se promène.
    const places = [...this.ofType("hotel-de-ville"), ...this.ofType("maison")];
    if (places.length === 0 || Math.random() < 0.4) return undefined;
    const b = pick(places);
    return [{ k: "go", to: this.around(b) }, { k: "work", t: rand(5, 12), style: "discuter" }];
  }

  // --- Tas et traîneaux --------------------------------------------------------------------
  private makePile(name: string, at: Vector3, make: () => AbstractMesh, max: number): Pile {
    const node = new TransformNode(name, this.scene);
    node.position.copyFrom(at);
    const pile: Pile = { node, items: [], make, max };
    for (let i = 0; i < 3; i++) this.addTo(pile);
    return pile;
  }

  private addTo(pile: Pile) {
    if (pile.items.length >= pile.max) {
      // Plein : une charrette invisible emporte la moitié du tas.
      pile.items.splice(0, Math.floor(pile.max / 2)).forEach(m => m.dispose());
      pile.items.forEach((m, i) => this.placeInPile(m, i));
    }
    const m = pile.make();
    m.parent = pile.node;
    this.placeInPile(m, pile.items.length);
    pile.items.push(m);
  }

  private placeInPile(m: AbstractMesh, i: number) {
    // 3 × 2 au sol, puis un étage au-dessus.
    const layer = Math.floor(i / 6), j = i % 6;
    m.position.set((j % 3 - 1) * 0.62, 0.22 + layer * 0.45, (Math.floor(j / 3) - 0.5) * 0.6);
    m.rotation.y = (i * 0.7) % 0.5;
  }

  private makeSled(mine: LifeBuilding, pile: Pile): Sled {
    const name = `traineau-${mine.key}`;
    const root = new TransformNode(name, this.scene);
    const wood = this.mat("bois", "#8a5a33");
    const iron = this.mat("fer", "#5b5f66");
    const caisse = CreateBox(`${name}-caisse`, { width: 1.3, height: 0.5, depth: 2 }, this.scene);
    caisse.material = wood;
    caisse.parent = root;
    caisse.position.y = 0.55;
    for (const x of [-0.55, 0.55]) {
      const patin = CreateBox(`${name}-patin`, { width: 0.12, height: 0.12, depth: 2.4 }, this.scene);
      patin.material = iron;
      patin.parent = root;
      patin.position.set(x, 0.12, 0);
      const montant = CreateBox(`${name}-montant`, { width: 0.1, height: 0.3, depth: 0.1 }, this.scene);
      montant.material = iron;
      montant.parent = root;
      montant.position.set(x, 0.3, 0.6);
      const montant2 = montant.clone(`${name}-montant2`);
      montant2.position.z = -0.6;
    }
    // Poignée de poussée à l'arrière (-Z), brancards pour tirer à l'avant (+Z).
    const poignee = CreateBox(`${name}-poignee`, { width: 0.95, height: 0.07, depth: 0.07 }, this.scene);
    poignee.material = wood;
    poignee.parent = root;
    poignee.position.set(0, 1.0, -1.32);
    for (const x of [-0.42, 0.42]) {
      const montant = CreateBox(`${name}-montant-poignee`, { width: 0.07, height: 0.6, depth: 0.07 }, this.scene);
      montant.material = wood;
      montant.parent = root;
      montant.position.set(x, 0.72, -1.27);
      montant.rotation.x = -0.15;
      const brancard = CreateBox(`${name}-brancard`, { width: 0.06, height: 0.06, depth: 0.62 }, this.scene);
      brancard.material = wood;
      brancard.parent = root;
      brancard.position.set(x * 0.64, 0.6, 1.47);
      brancard.rotation.x = -0.5;
    }
    const load = new TransformNode(`${name}-chargement`, this.scene);
    load.parent = root;
    for (let i = 0; i < 4; i++) {
      const c = this.crystal(0.3);
      c.parent = load;
      c.position.set((i % 2 - 0.5) * 0.5, 0.95, (Math.floor(i / 2) - 0.5) * 0.8);
    }
    root.getChildMeshes(false).forEach(m => { m.isPickable = false; this.opts.shadows?.addShadowCaster(m); });
    const door = this.door(mine, -mine.fp.hw * 0.4);
    const out = this.local(mine, -mine.fp.hw * 0.4, -(mine.fp.hd + 9));
    // Le traîneau sort de la mine vers l'extérieur : il regarde vers -Z local du bâtiment.
    const heading = mine.angle + Math.PI;
    root.position.copyFrom(door);
    root.rotation.y = heading;
    return { root, load, door, out, heading, state: "dedans", t: rand(0, 3), pile };
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    for (const s of this.sleds.values()) {
      s.t += dt;
      s.driver ??= this.opts.makeDriver?.(`mineur-traineau-${s.root.name}`);
      const travel = Vector3.Distance(s.door, s.out) / SLED_SPEED;
      if (s.state === "dedans") {
        s.root.setEnabled(false);
        s.driver?.root.setEnabled(false);
        if (s.t > 5) { s.state = "sortie"; s.t = 0; s.load.setEnabled(true); s.root.setEnabled(true); }
      } else if (s.state === "sortie" || s.state === "retour") {
        const k = Math.min(1, s.t / travel);
        // Démarrage et arrêt en douceur sur un mètre, vitesse constante entre les deux.
        const ramp = Math.min(0.5, 1 / Math.max(1, travel * SLED_SPEED));
        const e = k < ramp ? (k * k) / (2 * ramp * (1 - ramp)) : k > 1 - ramp ? 1 - ((1 - k) * (1 - k)) / (2 * ramp * (1 - ramp)) : (k - ramp / 2) / (1 - ramp);
        const speed = (k < ramp ? k / ramp : k > 1 - ramp ? (1 - k) / ramp : 1) * SLED_SPEED / (1 - ramp);
        const [a, b] = s.state === "sortie" ? [s.door, s.out] : [s.out, s.door];
        const p = Vector3.Lerp(a, b, e);
        p.y = this.opts.groundHeight(p.x, p.z) ?? p.y;
        s.root.position.copyFrom(p);
        // Il avance toujours l'avant devant (demi-tour au bout).
        const heading = s.state === "sortie" ? s.heading : s.heading + Math.PI;
        s.root.rotation.y = heading;
        s.root.rotation.z = Math.sin(s.t * 9) * 0.015; // cahots
        if (s.driver) {
          // Plein, il le pousse par derrière ; vide, il le tire par les brancards, devant.
          const push = s.state === "sortie";
          const gap = push ? -PUSH_GAP : PULL_GAP;
          const dx = Math.sin(heading) * gap, dz = Math.cos(heading) * gap;
          const at = new Vector3(p.x + dx, p.y, p.z + dz);
          at.y = this.opts.groundHeight(at.x, at.z) ?? p.y;
          s.driver.root.setEnabled(true);
          s.driver.root.position.copyFrom(at);
          s.driver.root.rotation.y = heading;
          const clip = push ? "pousser_traineau" : "tirer_traineau";
          s.driver.play(clip, Math.max(0.35, speed / CLIP_SPEED[clip]));
        }
        if (k >= 1) {
          if (s.state === "sortie") { s.state = "dehors"; s.t = 0; }
          else { s.state = "dedans"; s.t = 0; }
        }
      } else if (s.state === "dehors") {
        s.driver?.play("attendre");
        // Déchargement : les cristaux passent sur le tas.
        if (s.t > 1.5 && s.load.isEnabled()) { s.load.setEnabled(false); this.addTo(s.pile); }
        if (s.t > 3.5) { s.state = "retour"; s.t = 0; }
      }
    }
  }

  // --- Objets ------------------------------------------------------------------------------
  private mat(name: string, hex: string, glow = 0) {
    let m = this.mats.get(name);
    if (!m) {
      m = new StandardMaterial(`vie-${name}`, this.scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = Color3.Black();
      m.emissiveColor = Color3.FromHexString(hex).scale(glow);
      this.mats.set(name, m);
    }
    return m;
  }

  private crate(size = 1): Mesh {
    const box = CreateBox("caisse", { width: 0.55 * size, height: 0.42 * size, depth: 0.5 * size }, this.scene);
    box.material = this.mat("caisse", "#a0703f");
    box.isPickable = false;
    this.opts.shadows?.addShadowCaster(box);
    return box;
  }

  private crystal(size: number): Mesh {
    const c = CreatePolyhedron("cristal", { type: 1, sizeX: size * 0.7, sizeY: size * 1.4, sizeZ: size * 0.7 }, this.scene);
    c.material = this.mat("cristal", "#6fe8ff", 0.55);
    c.isPickable = false;
    return c;
  }

  /** Objet porté par un villageois. Son origine est le point tenu (os « prop » du modèle) :
   *  centre de l'objet tenu à deux mains, ou poignée de l'arrosoir tenu dans la main droite. */
  makeCarry(what: Carry): TransformNode {
    const node = new TransformNode(`porte-${what}`, this.scene);
    if (what === "caisse") {
      this.crate(0.8).parent = node; // 44 cm de large : tient entre les deux mains
    } else if (what === "cristal") {
      const c = this.crystal(0.42);
      c.parent = node;
    } else if (what === "panier") {
      const p = CreateCylinder("panier", { diameterTop: 0.44, diameterBottom: 0.32, height: 0.26, tessellation: 10 }, this.scene);
      p.material = this.mat("osier", "#b88a4a");
      p.parent = node;
      const ble = CreateCylinder("recolte", { diameter: 0.44, height: 0.08, tessellation: 10 }, this.scene);
      ble.material = this.mat("ble", "#e2c35a");
      ble.parent = node;
      ble.position.y = 0.14;
    } else {
      // Tenu par la poignée (l'origine), le corps pend dessous, le bec vers l'avant (+Z).
      const corps = CreateCylinder("arrosoir", { diameter: 0.24, height: 0.26, tessellation: 10 }, this.scene);
      corps.material = this.mat("zinc", "#8aa0ad");
      corps.parent = node;
      corps.position.y = -0.2;
      const anse = CreateBox("arrosoir-anse", { width: 0.03, height: 0.03, depth: 0.2 }, this.scene);
      anse.material = corps.material;
      anse.parent = node;
      const bec = CreateCylinder("arrosoir-bec", { diameter: 0.05, height: 0.34, tessellation: 6 }, this.scene);
      bec.material = corps.material;
      bec.parent = node;
      bec.position.set(0, -0.17, 0.2);
      bec.rotation.x = Math.PI / 3;
    }
    node.getChildMeshes(false).forEach(m => { m.isPickable = false; this.opts.shadows?.addShadowCaster(m); });
    return node;
  }
}
