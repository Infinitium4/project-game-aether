// Troupes de Sylvaris : formation à la caserne, escouades en patrouille, servants des canons.
//
// - Chaque type de troupe (catalog.ts, TROOPS) a son modèle : le villageois habillé d'une armure,
//   avec son arme et des gestes de troupe (garde, marche armée, guet, servir le canon).
// - Les troupes sont des « villageois » (VillagerCrowd) dont le plan est donné ici :
//     soldats de terre  → escouades de 3 qui font le tour de l'île et s'arrêtent pour guetter le vide ;
//     soldats de mer/air → d'abord servants des canons (un par canon), sinon garde du port à deux ;
//     gardes du village  → rondes à deux entre les bâtiments, avec des haltes pour discuter.
// - Un soldat qui prend un canon monte sur la plateforme : il est remplacé par un pantin accroché à
//   la tourelle (il tourne avec elle) qui vise, met le feu et recharge à chaque tir.
// Tout est côté client (pas de sauvegarde des troupes pour l'instant).
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Material } from "@babylonjs/core/Materials/material";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARMY, ASSET_ROOT, SOLDIER_FIGHT, TEMPLARS, TROOPS, WEAPONS, type DefenseId, type TroopId } from "./catalog";
import { VillagerCrowd, type Circle, type Puppet, type Rect, type Step, type VillagerInfo } from "./villagers";
import { Incidents, type IncidentKind, type Patrol } from "./incidents";

/** Ennemi à terre (templier de la Secte X) : position suivie en direct et points de vie. */
export interface Foe { id: number; pos: Vector3; hp: number }

export interface TroopQueueItem { id: TroopId; label: string; left: number; total: number; active: boolean }

/** Ce que le HUD affiche de l'armée. */
export interface TroopSnapshot {
  barracks: number;
  cap: number;
  total: number;
  counts: Record<TroopId, number>;
  queue: TroopQueueItem[];
  cannons: number;
  crewed: number;
  squads: number;
}

export interface TroopOptions {
  ground: AbstractMesh[];
  water: AbstractMesh[];
  blockers: () => AbstractMesh[];
  footprints?: () => Rect[];
  staticBlockers?: AbstractMesh[];
  obstacles: () => Circle[];
  /** Les villageois (altercations avec les gardes). */
  civilians?: VillagerCrowd;
  pointsOfInterest: () => Vector3[];
  /** Centre de l'île et rayon de la zone praticable (rondes de reconnaissance). */
  center: Vector3;
  roamRadius: number;
  /** Bâtiments du village (rondes des gardes) et port (garde des aéronautes). */
  villagePoints: () => Vector3[];
  portPoint: () => Vector3 | undefined;
  shadows?: ShadowGenerator;
  onStatus: (text: string) => void;
  onChange: (s: TroopSnapshot) => void;
  /** Petite fanfare quand une troupe sort de la caserne. */
  onTrained?: (id: TroopId) => void;
}

interface Squad {
  key: string;
  type: TroopId;
  members: Soldier[];
  route: { at: Vector3; look?: Vector3; pause?: "guetter" | "discuter" | "garde" }[];
  leg: number;
  /** Rang de l'escouade (point de départ et sens de la ronde). */
  index: number;
  /** Cap du chef (rad) et sa dernière position, pour placer les suiveurs. */
  heading: number;
  last?: Vector3;
  /** Halte en cours du chef (les suiveurs l'imitent) et direction regardée. */
  pause?: "guetter" | "discuter" | "garde";
  look?: Vector3;
}

interface Soldier {
  info: VillagerInfo;
  type: TroopId;
  crowd: VillagerCrowd;
  squad?: Squad;
  post?: CannonPost;
  mounted?: boolean;
  /** Combat contre les templiers : points de vie, adversaire, temps depuis le dernier coup. */
  hp: number;
  foe?: Foe;
  swing: number;
}

interface CannonPost {
  key: string;
  kind: DefenseId;
  root: TransformNode;
  turret?: TransformNode;
  muzzle?: TransformNode;
  /** Distance du servant derrière l'axe de la tourelle (m), selon le niveau du canon. */
  crewOffset?: number;
  crew?: Soldier;
  puppet?: Puppet;
  /** Geste en cours du servant (s écoulées). */
  anim: { state: "pointer" | "feu" | "recharge"; t: number };
}

interface Barracks { key: string; exit: Vector3 }

/** Nom du poste dans les messages. */
const POST_NAME: Record<DefenseId, string> = { "canon": "un canon", "tour-archers": "une tour d'archers", "mortier": "un mortier" };
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const CLIPS = { attendre: "garde", marcher: "marcher_arme" };
/** Durées des gestes du servant (clips mettre_feu : 24 images, recharger : 66 images à 30 i/s). */
const FIRE_T = 24 / 30, RELOAD_T = 66 / 30;

function findNode(root: TransformNode, suffix: string) {
  return root.getDescendants(false).find(n => n.name === suffix || n.name.endsWith(`-${suffix}`)) as TransformNode | undefined;
}

export class TroopSystem {
  private readonly crowds = new Map<TroopId, VillagerCrowd>();
  private readonly soldiers: Soldier[] = [];
  private readonly byInfo = new Map<VillagerInfo, Soldier>();
  private readonly barracks = new Map<string, Barracks>();
  private readonly posts = new Map<string, CannonPost>();
  private squads = new Map<string, Squad>();
  private queue: { id: TroopId; left: number; total: number }[] = [];
  private ready = false;
  private edge?: { at: Vector3; out: Vector3 }[];
  private notifyIn = 0;
  private incidents?: Incidents;
  /** Raid en cours : direction des navires (gardes et soldats de terre se mettent en alerte). */
  private alertAt?: Vector3;
  /** Templiers à terre (templars.ts). */
  private foes: () => Foe[] = () => [];
  private scanIn = 0;

  constructor(private readonly scene: Scene, private readonly opt: TroopOptions) {
    for (const t of TROOPS) {
      const crowd: VillagerCrowd = new VillagerCrowd(scene, {
        ground: opt.ground, water: opt.water, center: opt.center, roamRadius: opt.roamRadius,
        pointsOfInterest: opt.pointsOfInterest, obstacles: opt.obstacles, blockers: opt.blockers, footprints: opt.footprints, staticBlockers: opt.staticBlockers, shadows: opt.shadows,
        clipMap: CLIPS, name: `troupe-${t.id}`,
        // Même pas pour toute l'escouade (le clip de marche est animé pour 1,1 m/s).
        speedRange: t.id === "police" ? [1.0, 1.0] : [1.2, 1.2],
        nextPlan: v => this.plan(v),
      });
      this.crowds.set(t.id, crowd);
    }
    if (opt.civilians) {
      this.incidents = new Incidents({
        civilians: opt.civilians,
        guards: this.crowds.get("police")!,
        // Le poste de garde : devant la caserne, sinon le centre du village.
        station: () => [...this.barracks.values()][0]?.exit.clone() ?? opt.center.clone(),
      });
    }
  }

  /** Rondes de gardes disponibles pour une altercation (chef visible, pas en halte). */
  private patrols(): Patrol[] {
    return [...this.squads.values()].filter(sq => sq.type === "police" && sq.members[0] && !sq.members[0].post && (!sq.pause || sq.members[0].info.data.scene))
      .map(sq => ({
        guard: sq.members[0].info,
        hold: (look: Vector3 | undefined) => { sq.pause = look ? "garde" : undefined; sq.look = look; },
      }));
  }

  /** Essai : lance une altercation tout de suite (« controle », « fuite » ou « querelle »). */
  incident(kind: IncidentKind = "controle") {
    // Pour l'essai, même un garde en halte peut intervenir.
    const all = [...this.squads.values()].filter(sq => sq.type === "police" && sq.members[0] && !sq.members[0].post && !sq.members[0].info.data.scene)
      .map(sq => ({ guard: sq.members[0].info, hold: (look: Vector3 | undefined) => { sq.pause = look ? "garde" : undefined; sq.look = look; } }));
    return this.incidents?.start(kind, all) ?? false;
  }

  async load() {
    await Promise.all(TROOPS.map(async t => {
      const c = await this.crowds.get(t.id)!.load(ASSET_ROOT + t.file);
      // Unité teintée (Gardien du Sanctuaire) : copies des matériaux, pour ne pas toucher le modèle partagé.
      if (t.tint) for (const m of c.meshes) {
        if (!m.material) continue;
        const k = m.material.clone(`${m.material.name}-${t.id}`) as unknown as { albedoColor?: Color3; diffuseColor?: Color3 } | null;
        if (!k) continue;
        const tint = new Color3(...t.tint);
        if (k.albedoColor) k.albedoColor = k.albedoColor.multiply(tint);
        else if (k.diffuseColor) k.diffuseColor = k.diffuseColor.multiply(tint);
        m.material = k as unknown as Material;
      }
    }));
    this.ready = true;
  }

  // --- Bâtiments --------------------------------------------------------------------------------
  addBarracks(key: string, node: TransformNode) {
    node.computeWorldMatrix(true);
    const sortie = findNode(node, "SORTIE");
    let exit: Vector3;
    if (sortie) { sortie.computeWorldMatrix(true); exit = sortie.getAbsolutePosition().clone(); }
    else exit = node.position.add(new Vector3(Math.sin(node.rotation.y), 0, Math.cos(node.rotation.y)).scale(9));
    this.barracks.set(key, { key, exit });
    this.notify();
  }

  /** Poste de défense (canon, tour d'archers, mortier) : un servant viendra y monter. */
  addCannon(key: string, root: TransformNode, kind: DefenseId = "canon", crewOffset?: number) {
    this.posts.set(key, {
      key, kind, root, crewOffset, turret: findNode(root, "TOURELLE"), muzzle: findNode(root, "MUZZLE"),
      anim: { state: "pointer", t: 0 },
    });
    this.reorganize();
  }

  /** Défense détruite : son servant descend et rejoint une escouade. */
  removeCannon(key: string) {
    const p = this.posts.get(key);
    if (!p) return;
    this.dismount(p);
    this.posts.delete(key);
    this.reorganize();
  }

  /** Alerte au raid : les escouades à pied interrompent leur ronde, le chef crie, court vers le
   *  bord menacé, montre les navires puis tout le monde guette. undefined = fin d'alerte. */
  alert(threat: Vector3 | undefined) {
    this.alertAt = threat?.clone();
    for (const sq of this.squads.values()) {
      if (sq.type === "ciel") continue;
      sq.pause = undefined;
      for (const m of sq.members) {
        if (m.info.data.scene) continue;
        m.crowd.resetPlan(m.info);
        if (threat) m.crowd.emote(m.info, m === sq.members[0] ? "!!" : "!", 2);
      }
    }
  }

  /** Vrai si le canon a un servant à son poste (il tire alors à pleine cadence). */
  crewed(key: string) {
    const p = this.posts.get(key);
    return !!p?.crew?.mounted;
  }

  /** Un canon vient de tirer : son servant met le feu puis recharge. */
  fired(key: string) {
    const p = this.posts.get(key);
    if (!p?.puppet) return;
    p.anim = { state: "feu", t: 0 };
    p.puppet.play("mettre_feu");
  }

  invalidate() {
    this.crowds.forEach(c => c.invalidate());
    this.edge = undefined;
  }

  // --- Formation -------------------------------------------------------------------------------
  get cap() { return this.barracks.size * ARMY.perBarracks; }

  /** Raison de refuser une formation (sans compter le coût, payé par le HUD), ou undefined. */
  refusal(id: TroopId): string | undefined {
    if (!TROOPS.some(t => t.id === id)) return "Troupe inconnue.";
    if (this.barracks.size === 0) return "Construis d'abord une caserne.";
    if (!this.ready) return "Les troupes arrivent, réessaie dans un instant.";
    if (this.queue.length >= ARMY.queueMax) return `File d'entraînement pleine (${ARMY.queueMax} au plus).`;
    if (this.soldiers.length + this.queue.length >= this.cap) return `Caserne pleine : ${this.cap} places. Construis une autre caserne.`;
    return undefined;
  }

  train(id: TroopId) {
    const t = TROOPS.find(x => x.id === id)!;
    this.queue.push({ id, left: t.seconds, total: t.seconds });
    this.opt.onStatus(`${t.label} à l'entraînement (${t.seconds} s).`);
    this.notify();
  }

  /** Annule la dernière formation d'un type (le HUD rembourse). Renvoie vrai si une a été retirée. */
  cancel(id: TroopId) {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].id !== id) continue;
      this.queue.splice(i, 1);
      this.notify();
      return true;
    }
    return false;
  }

  /** Ajoute directement des troupes formées (tests, ?troupes=3,2,2 dans l'adresse). */
  grant(id: TroopId, n: number) {
    for (let i = 0; i < n; i++) this.spawnSoldier(id);
    this.reorganize();
  }

  private spawnSoldier(id: TroopId) {
    const crowd = this.crowds.get(id)!;
    const b = [...this.barracks.values()][Math.floor(Math.random() * Math.max(1, this.barracks.size))];
    const [info] = crowd.spawn(1, b?.exit, [0.3, 2.2]);
    if (!info) return undefined;
    const s: Soldier = { info, type: id, crowd, hp: TROOPS.find(t => t.id === id)?.hp ?? SOLDIER_FIGHT.hp, swing: 0 };
    this.soldiers.push(s);
    this.byInfo.set(info, s);
    return s;
  }

  // --- Organisation : servants des canons, puis escouades ----------------------------------------
  private reorganize() {
    // Postes : un servant par défense, dans l'ordre de préférence de l'arme (WEAPONS[kind].crew) :
    // aéronaute d'abord pour canons et mortiers, soldat de terre d'abord pour les tours d'archers.
    for (const p of this.posts.values()) {
      if (p.crew && !this.soldiers.includes(p.crew)) this.dismount(p);
      if (p.crew) continue;
      const free = (t: TroopId) => this.soldiers.filter(s => s.type === t && !s.post);
      const [first, second] = WEAPONS[p.kind].crew;
      const pick = free(first)[0] ?? (second ? free(second).slice(-1)[0] : undefined);
      if (!pick) continue;
      pick.post = p;
      pick.mounted = false;
      p.crew = pick;
      pick.squad = undefined;
      pick.crowd.resetPlan(pick.info);
      this.opt.onStatus(`${TROOPS.find(t => t.id === pick.type)!.label} en route vers ${POST_NAME[p.kind]}.`);
    }
    // Escouades : les soldats libres, groupés par type dans l'ordre d'arrivée.
    const next = new Map<string, Squad>();
    for (const t of TROOPS) {
      const free = this.soldiers.filter(s => s.type === t.id && !s.post);
      const size = ARMY.squad[t.id];
      for (let i = 0; i < free.length; i += size) {
        const members = free.slice(i, i + size);
        const key = `${t.id}:${members.map(m => m.info.id).join(",")}`;
        const squad = this.squads.get(key) ?? this.makeSquad(key, t.id, members, next.size);
        next.set(key, squad);
      }
    }
    for (const [key, sq] of next) {
      for (const m of sq.members) {
        if (m.squad?.key === key) continue;
        m.squad = sq;
        m.crowd.resetPlan(m.info);
      }
    }
    this.squads = next;
    this.notify();
  }

  private makeSquad(key: string, type: TroopId, members: Soldier[], index: number): Squad {
    return { key, type, members, route: [], leg: 0, index, heading: 0 };
  }

  /** Points du bord de l'île (praticables), chacun avec la direction du vide. */
  private edgePoints() {
    if (this.edge) return this.edge;
    const crowd = this.crowds.get("terre")!;
    const c = this.opt.center, out: { at: Vector3; out: Vector3 }[] = [];
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
      // Le plus loin possible vers le bord, sur un sol praticable.
      let found: Vector3 | undefined;
      for (let r = this.opt.roamRadius * 1.15; r > 8 && !found; r -= 3) {
        const x = c.x + dir.x * r, z = c.z + dir.z * r;
        if (!crowd.walkable(x, z)) continue;
        const y = crowd.groundHeight(x, z);
        if (y !== null) found = new Vector3(x, y, z);
      }
      if (found) out.push({ at: found, out: found.add(dir.scale(20)) });
    }
    this.edge = out;
    return out;
  }

  /** Itinéraire d'une escouade selon son type. */
  private buildRoute(sq: Squad) {
    const idx = sq.index;
    if (sq.type === "police") {
      // Ronde du village : d'un bâtiment à l'autre, par ordre d'angle autour du centre.
      const c = this.opt.center;
      let pts = this.opt.villagePoints();
      if (pts.length < 2) pts = [0, 1, 2, 3].map(k => c.add(new Vector3(Math.sin(k * 1.57 + idx) * 15, 0, Math.cos(k * 1.57 + idx) * 15)));
      pts = [...pts].sort((a, b) => Math.atan2(a.x - c.x, a.z - c.z) - Math.atan2(b.x - c.x, b.z - c.z));
      const shift = idx % pts.length;
      pts = [...pts.slice(shift), ...pts.slice(0, shift)];
      if (idx % 2) pts.reverse();
      sq.route = pts.map((p, k) => {
        // S'arrêter devant le bâtiment, côté centre du village.
        const toward = c.subtract(p); toward.y = 0;
        const at = p.add(toward.normalize().scale(9));
        return { at, look: p, pause: k % 2 ? "discuter" : "garde" };
      });
      return;
    }
    if (sq.type === "ciel") {
      const port = this.opt.portPoint();
      if (port) {
        const c = this.opt.center;
        const back = c.subtract(port); back.y = 0; back.normalize();
        const side = new Vector3(back.z, 0, -back.x);
        sq.route = [
          { at: port.add(back.scale(9)).add(side.scale(6)), look: port.subtract(back.scale(20)), pause: "guetter" },
          { at: port.add(back.scale(14)), look: port, pause: "garde" },
          { at: port.add(back.scale(9)).subtract(side.scale(6)), look: port.subtract(back.scale(20)), pause: "guetter" },
          { at: port.add(back.scale(20)), look: c, pause: "garde" },
        ];
        return;
      }
    }
    // Reconnaissance : tour de l'île par le bord, halte de guet au-dessus du vide un point sur deux.
    const edge = this.edgePoints();
    if (edge.length === 0) { sq.route = [{ at: this.opt.center, pause: "garde" }]; return; }
    const start = (idx * 3) % edge.length;
    const dir = idx % 2 ? -1 : 1;
    sq.route = edge.map((_, k) => {
      const e = edge[(start + dir * k + edge.length * 4) % edge.length];
      return { at: e.at, look: e.out, pause: k % 2 === 0 ? "guetter" : undefined };
    });
  }

  /** Place d'un suiveur dans la formation (colonne par deux derrière le chef), selon le cap du chef. */
  private slotPoint(sq: Squad, slot: number) {
    const lead = sq.members[0].info.pos;
    const fwd = new Vector3(Math.sin(sq.heading), 0, Math.cos(sq.heading));
    const side = new Vector3(fwd.z, 0, -fwd.x);
    const offs = [[0, 0], [1.3, -1.5], [-1.3, -1.5], [0, -3.0]][slot % 4];
    return lead.add(side.scale(offs[0])).add(fwd.scale(offs[1]));
  }

  // --- Plans (appelés par la foule quand un soldat a fini le précédent) -------------------------
  private plan(v: VillagerInfo): Step[] | undefined {
    const s = this.byInfo.get(v);
    if (!s) return undefined;
    if (!s.post) {
      const fight = this.fightPlan(s);
      if (fight) return fight;
    }
    if (s.post) return this.crewPlan(s, s.post);
    const sq = s.squad;
    if (!sq) return undefined;
    const slot = sq.members.indexOf(s);
    if (slot > 0) return this.followPlan(sq, s, slot);
    // Alerte : le chef court quelques mètres vers les navires, les montre, puis guette.
    if (this.alertAt && sq.type !== "ciel") {
      const look = this.alertAt;
      const toward = look.subtract(v.pos); toward.y = 0; toward.normalize();
      const spot = this.crowds.get(sq.type)!.nearestWalkable(v.pos.add(toward.scale(rand(6, 10))), 0.5) ?? v.pos.clone();
      return [
        { k: "call", fn: () => { sq.pause = undefined; } },
        { k: "go", to: spot, near: 1, fast: 1.6, max: 6 },
        { k: "call", fn: () => { sq.pause = "guetter"; sq.look = look; } },
        { k: "play", clip: "pointer", t: 1.6, face: look },
        { k: "play", clip: "guetter", t: rand(4, 6), face: look },
      ];
    }
    // Chef d'escouade : il suit l'itinéraire, attend ses hommes, puis fait halte.
    if (sq.route.length === 0) this.buildRoute(sq);
    const leg = sq.leg;
    const stop = sq.route[leg % sq.route.length];
    const together = () => sq.members.every((m, i) => i === 0 || !this.soldiers.includes(m)
      || Vector3.Distance(m.info.pos, this.slotPoint(sq, i)) < 2.2);
    const steps: Step[] = [
      { k: "call", fn: () => { sq.pause = undefined; } },
      { k: "go", to: stop.at, near: 0.8 },
      // Ralliement : il attend que l'escouade soit en formation (au plus 20 s).
      { k: "until", max: 20, face: stop.look, fn: together },
      { k: "call", fn: () => { sq.pause = stop.pause; sq.look = stop.look; } },
    ];
    if (stop.pause === "guetter") steps.push({ k: "play", clip: "guetter", t: rand(4.5, 5.5), face: stop.look });
    else if (stop.pause === "discuter") steps.push({ k: "work", style: "discuter", t: rand(4, 6), face: sq.members[1]?.info.pos });
    else if (stop.pause === "garde") steps.push({ k: "wait", t: rand(2, 3.5), face: stop.look });
    steps.push({ k: "call", fn: () => { sq.pause = undefined; sq.leg = leg + 1; } });
    return steps;
  }

  /** Suiveur : reste à sa place derrière le chef et imite ses haltes. */
  private followPlan(sq: Squad, s: Soldier, slot: number): Step[] {
    const spot = this.slotPoint(sq, slot);
    const far = Vector3.Distance(s.info.pos, spot);
    // Distancé (le chef court après quelqu'un) : il presse le pas.
    if (far > 1.1) return [{ k: "go", to: spot, near: 0.6, max: far > 8 ? 2.5 : 0.8, fast: far > 3 ? 1.7 : 1 }];
    const lead = sq.members[0].info.pos;
    if (sq.pause === "guetter") return [{ k: "play", clip: "guetter", t: 1, face: sq.look }];
    if (sq.pause === "discuter") return [{ k: "work", style: "discuter", t: 1, face: lead }];
    const ahead = s.info.pos.add(new Vector3(Math.sin(sq.heading), 0, Math.cos(sq.heading)).scale(5));
    return [{ k: "wait", t: 0.4, face: sq.pause ? sq.look : ahead }];
  }

  private crewPlan(s: Soldier, p: CannonPost): Step[] {
    if (s.mounted) return [{ k: "until", fn: () => !s.mounted || s.post !== p }];
    // Au pied de l'escalier de la plateforme (côté opposé à la gueule au repos).
    const back = new Vector3(-Math.sin(p.root.rotation.y), 0, -Math.cos(p.root.rotation.y));
    const foot = p.root.position.add(back.scale(5.6));
    return [
      { k: "go", to: foot, near: 1.2 },
      { k: "call", fn: () => { if (s.post === p && this.soldiers.includes(s)) this.mount(s, p); } },
    ];
  }

  /** Le soldat monte au canon : un pantin le remplace sur la plateforme, accroché à la tourelle. */
  private mount(s: Soldier, p: CannonPost) {
    const puppet = s.crowd.puppet(`servant-${p.key}`);
    if (!puppet) return;
    // L'arme reste au râtelier pendant le service.
    puppet.root.getChildTransformNodes(false).concat(puppet.root.getChildMeshes(false))
      .filter(n => /ARME_/.test(n.name)).forEach(n => n.setEnabled(false));
    const turret = p.turret ?? p.root;
    turret.computeWorldMatrix(true);
    p.muzzle?.computeWorldMatrix(true);
    const piv = turret.getAbsolutePosition().clone();
    const muz = p.muzzle ? p.muzzle.getAbsolutePosition().clone() : piv.add(new Vector3(Math.sin(p.root.rotation.y), 0, Math.cos(p.root.rotation.y)));
    const d = muz.subtract(piv); d.y = 0; d.normalize();
    puppet.root.position.copyFrom(piv.subtract(d.scale(p.crewOffset ?? WEAPONS[p.kind].crewOffset)));
    puppet.root.rotation.y = Math.atan2(d.x, d.z);
    puppet.root.computeWorldMatrix(true);
    puppet.root.setParent(turret);
    puppet.play("pointer");
    p.puppet = puppet;
    p.anim = { state: "pointer", t: 0 };
    s.mounted = true;
    s.crowd.setVisible(s.info, false);
    this.opt.onStatus(p.kind === "tour-archers" ? "Un soldat est monté en haut de la tour : la baliste tire à pleine cadence."
      : `Un servant a pris place ${p.kind === "mortier" ? "au mortier" : "au canon"} : il tire à pleine cadence.`);
    this.notify();
  }

  private dismount(p: CannonPost) {
    p.puppet?.dispose();
    p.puppet = undefined;
    const s = p.crew;
    p.crew = undefined;
    if (!s) return;
    s.post = undefined;
    if (s.mounted && this.soldiers.includes(s)) s.crowd.setVisible(s.info, true);
    s.mounted = false;
  }

  // --- Combat contre les templiers de la Secte X ------------------------------------------------
  setFoes(fn: () => Foe[]) { this.foes = fn; }

  /** Soldats engagés contre un templier (pour les templiers : qui les frappe). */
  fighters(): { info: VillagerInfo; foe: Foe }[] {
    return this.soldiers.filter(s => s.foe && s.foe.hp > 0).map(s => ({ info: s.info, foe: s.foe! }));
  }

  isAlive(info: VillagerInfo) { return this.byInfo.has(info); }

  private nearestFoe(at: Vector3, range: number) {
    let best: Foe | undefined, bd = range;
    for (const f of this.foes()) {
      const d = Math.hypot(f.pos.x - at.x, f.pos.z - at.z);
      if (f.hp > 0 && d < bd) { best = f; bd = d; }
    }
    return best;
  }

  /** Un templier en vue : le soldat court l'affronter et frappe jusqu'à ce qu'il tombe. */
  private fightPlan(s: Soldier): Step[] | undefined {
    const foe = this.nearestFoe(s.info.pos, SOLDIER_FIGHT.sight);
    s.foe = foe;
    if (!foe) return undefined;
    const gone = () => foe.hp <= 0;
    return [
      { k: "go", to: foe.pos, track: true, near: 1.5, fast: 1.5, max: 25, until: gone },
      { k: "play", clip: "attaquer", t: 3, face: foe.pos, until: () => gone() || Math.hypot(foe.pos.x - s.info.pos.x, foe.pos.z - s.info.pos.z) > SOLDIER_FIGHT.reach + 1 },
    ];
  }

  /** Coup d'épée d'un templier : renvoie vrai si le soldat tombe. */
  wound(info: VillagerInfo, dmg: number) {
    const s = this.byInfo.get(info);
    if (!s) return false;
    s.hp -= dmg;
    s.crowd.emote(info, "!", 0.6);
    if (s.hp > 0) return false;
    const i = this.soldiers.indexOf(s);
    if (i >= 0) this.soldiers.splice(i, 1);
    this.byInfo.delete(info);
    s.foe = undefined;
    s.crowd.setPlan(info, [
      { k: "play", clip: "mourir", t: 3.5 },
      { k: "call", fn: () => s.crowd.removeOne(info) },
    ]);
    this.opt.onStatus(`${TROOPS.find(t => t.id === s.type)!.label} tombé au combat contre un templier !`);
    this.reorganize();
    return true;
  }

  private updateFights(dt: number) {
    this.scanIn -= dt;
    const scan = this.scanIn <= 0;
    if (scan) this.scanIn = 0.5;
    for (const s of this.soldiers) {
      if (s.post) continue;
      const foe = s.foe;
      if (foe && foe.hp > 0) {
        // Au contact : un coup au rythme du clip « attaquer ».
        if (Math.hypot(foe.pos.x - s.info.pos.x, foe.pos.z - s.info.pos.z) <= SOLDIER_FIGHT.reach) {
          s.swing += dt;
          if (s.swing >= TEMPLARS.swing) { s.swing = 0; foe.hp -= TROOPS.find(t => t.id === s.type)?.damage ?? SOLDIER_FIGHT.damage; }
        } else s.swing = Math.min(s.swing, TEMPLARS.swing * 0.5);
        continue;
      }
      // Adversaire abattu, ou templier en vue : nouveau plan.
      if (foe || (scan && !s.info.data.scene && this.nearestFoe(s.info.pos, SOLDIER_FIGHT.sight))) {
        s.foe = undefined;
        s.crowd.resetPlan(s.info);
      }
    }
  }

  // --- Boucle ----------------------------------------------------------------------------------
  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.crowds.forEach(c => c.update(dt));
    this.updateFights(dt);
    this.incidents?.update(dt, this.patrols().filter(p => !p.guard.data.scene));
    // Formation : autant de troupes en parallèle que de casernes.
    let active = 0;
    let trained = false;
    for (let i = 0; i < this.queue.length && active < this.barracks.size; i++) {
      const q = this.queue[i];
      active++;
      if (this.soldiers.length >= this.cap) continue;
      q.left -= dt;
      if (q.left > 0) continue;
      this.queue.splice(i, 1); i--;
      const s = this.spawnSoldier(q.id);
      if (s) {
        trained = true;
        const t = TROOPS.find(x => x.id === q.id)!;
        this.opt.onStatus(`${t.label} formé ! Il rejoint ${q.id === "ciel" && [...this.posts.values()].some(p => !p.crew) ? "une défense" : "son escouade"}.`);
        this.opt.onTrained?.(q.id);
      }
    }
    if (trained) this.reorganize();
    // Cap de chaque chef d'escouade (les suiveurs se placent derrière lui).
    for (const sq of this.squads.values()) {
      const p = sq.members[0]?.info.pos;
      if (!p) continue;
      if (sq.last) {
        const dx = p.x - sq.last.x, dz = p.z - sq.last.z;
        if (dx * dx + dz * dz > 0.02 * 0.02) {
          const want = Math.atan2(dx, dz);
          sq.heading += Math.atan2(Math.sin(want - sq.heading), Math.cos(want - sq.heading)) * Math.min(1, dt * 3);
        }
        sq.last.copyFrom(p);
      } else sq.last = p.clone();
    }
    // Gestes des servants : mise à feu → rechargement → visée.
    for (const p of this.posts.values()) {
      if (!p.puppet) continue;
      p.anim.t += dt;
      if (p.anim.state === "feu" && p.anim.t >= FIRE_T) { p.anim = { state: "recharge", t: 0 }; p.puppet.play("recharger"); }
      else if (p.anim.state === "recharge" && p.anim.t >= RELOAD_T) { p.anim = { state: "pointer", t: 0 }; p.puppet.play("pointer"); }
    }
    this.notifyIn -= dt;
    if (this.queue.length > 0 && this.notifyIn <= 0) this.notify();
  }

  snapshot(): TroopSnapshot {
    const counts = { terre: 0, ciel: 0, police: 0, templier: 0, gardien: 0 } as Record<TroopId, number>;
    this.soldiers.forEach(s => { counts[s.type]++; });
    let active = 0;
    return {
      barracks: this.barracks.size, cap: this.cap, total: this.soldiers.length, counts,
      queue: this.queue.map(q => {
        const on = active < this.barracks.size && this.soldiers.length < this.cap;
        active++;
        return { id: q.id, label: TROOPS.find(t => t.id === q.id)!.label, left: Math.max(0, q.left), total: q.total, active: on };
      }),
      cannons: this.posts.size,
      crewed: [...this.posts.values()].filter(p => p.crew?.mounted).length,
      squads: this.squads.size,
    };
  }

  private notify() {
    this.notifyIn = 0.25;
    this.opt.onChange(this.snapshot());
  }

  /** Pour les tests : positions et rôles. */
  debug() {
    return {
      soldiers: this.soldiers.map(s => ({ type: s.type, id: s.info.id, pos: s.info.pos.asArray().map(n => Math.round(n * 10) / 10), squad: s.squad?.key, leg: s.squad?.leg, post: s.post?.key, mounted: !!s.mounted })),
      posts: [...this.posts.values()].map(p => ({ key: p.key, crew: p.crew?.info.id, mounted: !!p.crew?.mounted, anim: p.anim.state })),
      queue: this.queue,
    };
  }

  /** Vider l'île : plus de caserne, de canons ni de troupes. */
  clear() {
    this.posts.forEach(p => this.dismount(p));
    this.posts.clear();
    this.barracks.clear();
    this.squads.clear();
    this.queue = [];
    for (const s of this.soldiers.splice(0)) s.crowd.removeOne(s.info);
    this.byInfo.clear();
    this.edge = undefined;
    this.notify();
  }

  dispose() {
    this.posts.forEach(p => p.puppet?.dispose());
    this.crowds.forEach(c => c.dispose());
  }
}
