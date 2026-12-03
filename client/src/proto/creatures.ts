// Élevage de créatures mystiques à la Dragonnerie : œuf → bébé → adulte.
// L'œuf est posé dans le nid (nœud NID du modèle), éclot, le bébé gambade dans le nid en grandissant,
// puis l'adulte rugit, s'envole, fait des rondes au-dessus de l'île et revient se poser sur son perchoir
// (PERCHOIR_1, PERCHOIR_2). Pendant un raid de la Secte X, les adultes attaquent les navires.
// Les créatures sont décrites dans catalog.ts (CREATURES) : en ajouter une n'exige pas de toucher à ce fichier.
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Material } from "@babylonjs/core/Materials/material";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { CREATURES, DRAGONRY, type CreatureId, type CreatureStage, type CreatureType } from "./catalog";
import type { DefenseFx } from "./fx";
import type { DefenseSfx } from "./sfx";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t: number) => t * t * (3 - 2 * t);

function findNode(root: TransformNode, suffix: string) {
  return root.getDescendants(false).find(n => n.name === suffix || n.name.endsWith(`-${suffix}`)) as TransformNode | undefined;
}
function worldOf(root: TransformNode, suffix: string): Vector3 | undefined {
  const n = findNode(root, suffix);
  if (!n) return undefined;
  n.computeWorldMatrix(true);
  return n.getAbsolutePosition().clone();
}

/** Une Dragonnerie terminée : nid, perchoirs, point d'envol (positions monde). */
interface Nest {
  key: string;
  nid: Vector3;
  perches: Vector3[];
  /** Orientation du bâtiment (façade) et centre au sol. */
  facing: number;
  center: Vector3;
}

type Mode = "nid" | "pousse" | "perche" | "decolle" | "vol" | "retour" | "atterrit" | "combat";

interface Creature {
  uid: number;
  type: CreatureType;
  nest: string;
  slot: number;
  stage: CreatureStage;
  /** Temps restant dans l'étape (œuf, bébé) et durée totale de l'étape (s). */
  left: number;
  total: number;
  egg?: TransformNode;
  body?: TransformNode;
  clips: Map<string, AnimationGroup>;
  clip?: string;
  mode: Mode;
  modeT: number;
  pos: Vector3;
  heading: number;
  /** Ronde : angle autour du nid, rayon, altitude au-dessus du nid. */
  orbit: number;
  radius: number;
  height: number;
  /** Bébé : point visé dans le nid. */
  target?: Vector3;
  from?: Vector3;
  cooldown: number;
  scale: number;
}

export interface CreatureCard {
  uid: number;
  id: CreatureId;
  label: string;
  stage: CreatureStage;
  left: number;
  total: number;
  /** Ce que fait l'adulte en ce moment (affiché dans le menu). */
  doing: string;
}

export interface CreatureSnapshot {
  nests: number;
  cap: number;
  creatures: CreatureCard[];
  counts: Record<CreatureId, number>;
}

export interface CreatureOptions {
  template: (file: string) => Promise<AssetContainer>;
  shadows: ShadowGenerator;
  fx: DefenseFx;
  sfx: DefenseSfx;
  /** Navires de raid à portée (defenses.liveRaiders). */
  raiders: () => { position: Vector3; hit: (damage: number) => void }[];
  /** Effet de la Voie à chaque souffle (position du dragon) ; renvoie le facteur de dégâts. */
  onBreath?: (from: Vector3) => number;
  onStatus: (text: string) => void;
  onChange: (s: CreatureSnapshot) => void;
}

const DOING: Record<Mode, string> = {
  nid: "dans le nid", pousse: "grandit", perche: "sur son perchoir", decolle: "s'envole",
  vol: "survole l'île", retour: "rentre", atterrit: "se pose", combat: "attaque un navire !",
};

export class CreatureSystem {
  private readonly nests = new Map<string, Nest>();
  private readonly list: Creature[] = [];
  private uid = 0;
  private clock = 0;
  private notify = 0;

  constructor(private readonly scene: Scene, private readonly opt: CreatureOptions) {
    // Préchargement des modèles en tâche de fond (le premier œuf apparaît tout de suite).
    for (const c of CREATURES) {
      void opt.template(c.file).catch(() => undefined);
      void opt.template(c.egg).catch(() => undefined);
    }
  }

  // --- Bâtiments ---------------------------------------------------------------------------------
  addNest(key: string, node: TransformNode) {
    node.computeWorldMatrix(true);
    const center = node.position.clone();
    const nid = worldOf(node, "NID") ?? center.add(new Vector3(0, 1.3, 0));
    const perches = ["PERCHOIR_1", "PERCHOIR_2", "PERCHOIR_3", "PERCHOIR_4"].map(n => worldOf(node, n)).filter((p): p is Vector3 => !!p);
    if (perches.length === 0) perches.push(center.add(new Vector3(6, 0.2, 0)), center.add(new Vector3(-6, 0.2, 0)));
    this.nests.set(key, { key, nid, perches, facing: node.rotation.y, center });
    this.changed();
  }

  /** Dragonnerie détruite ou retirée : ses créatures restent (elles volent autour de l'île) sauf les œufs. */
  removeNest(key: string) {
    this.nests.delete(key);
    for (const c of [...this.list]) if (c.nest === key && c.stage === "oeuf") this.remove(c);
    this.changed();
  }

  get capacity() { return this.nests.size * DRAGONRY.perBuilding; }

  /** Raison de refuser un nouvel œuf (hors coût), ou undefined. */
  refusal(id: CreatureId): string | undefined {
    if (!CREATURES.some(c => c.id === id)) return "Créature inconnue.";
    if (this.nests.size === 0) return "Construis d'abord une Dragonnerie.";
    if (this.list.length >= this.capacity) return `Dragonnerie pleine (${this.list.length}/${this.capacity}) : une créature par perchoir.`;
    return undefined;
  }

  /** Pose un œuf dans un nid libre (le coût est payé par le HUD avant). */
  start(id: CreatureId): string | undefined {
    const refused = this.refusal(id);
    if (refused) return refused;
    const type = CREATURES.find(c => c.id === id)!;
    const spot = this.freeSlot();
    if (!spot) return "Aucun perchoir libre.";
    const c = this.create(type, spot.nest, spot.slot, "oeuf");
    void this.showEgg(c);
    this.opt.onStatus(`Œuf de ${type.label.toLowerCase()} posé dans le nid : éclosion dans ${type.hatch} s.`);
    return undefined;
  }

  /** Essai (?dragons=1,1) : créatures adultes données directement, sans œuf ni attente. */
  grant(id: CreatureId, n: number) {
    const type = CREATURES.find(c => c.id === id);
    if (!type) return;
    for (let i = 0; i < n; i++) {
      const spot = this.freeSlot();
      if (!spot) return;
      const c = this.create(type, spot.nest, spot.slot, "adulte");
      void this.showBody(c, type.adultScale).then(() => {
        const perch = this.perchOf(c);
        c.pos.copyFrom(perch);
        this.setMode(c, "perche", rnd(2, 8));
      });
    }
  }

  clear() {
    this.list.splice(0).forEach(c => this.disposeCreature(c));
    this.nests.clear();
    this.changed();
  }

  dispose() { this.clear(); }

  snapshot(): CreatureSnapshot {
    const counts = Object.fromEntries(CREATURES.map(c => [c.id, 0])) as Record<CreatureId, number>;
    this.list.forEach(c => counts[c.type.id]++);
    return {
      nests: this.nests.size, cap: this.capacity, counts,
      creatures: this.list.map(c => ({
        uid: c.uid, id: c.type.id, label: c.type.label, stage: c.stage, left: Math.max(0, c.left), total: c.total,
        doing: c.stage === "oeuf" ? "incubation" : c.stage === "bebe" ? "grandit dans le nid" : DOING[c.mode],
      })),
    };
  }

  /** Nombre de créatures adultes (pour le statut des raids). */
  get adults() { return this.list.filter(c => c.stage === "adulte").length; }

  // --- Mise à jour par image ---------------------------------------------------------------------
  update(dt: number) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.1);
    this.clock += dt;
    let stageChange = false;
    for (const c of [...this.list]) {
      if (c.stage === "oeuf") {
        c.left -= dt;
        this.updateEgg(c);
        if (c.left <= 0) { this.hatch(c); stageChange = true; }
      } else if (c.stage === "bebe") {
        c.left -= dt;
        this.updateBaby(c, dt);
        if (c.left <= 0 && c.body) { this.growUp(c); stageChange = true; }
      } else {
        this.updateAdult(c, dt);
      }
      this.place(c);
    }
    // Le menu suit la progression deux fois par seconde.
    this.notify -= dt;
    if (stageChange || (this.notify <= 0 && this.list.length)) { this.notify = 0.5; this.changed(); }
  }

  // --- Étapes ------------------------------------------------------------------------------------
  private create(type: CreatureType, nest: string, slot: number, stage: CreatureStage): Creature {
    const n = this.nests.get(nest)!;
    const c: Creature = {
      uid: ++this.uid, type, nest, slot, stage,
      left: stage === "oeuf" ? type.hatch : stage === "bebe" ? type.grow : 0,
      total: stage === "oeuf" ? type.hatch : stage === "bebe" ? type.grow : 0,
      clips: new Map(), mode: stage === "adulte" ? "perche" : "nid", modeT: 0,
      pos: this.eggSpot(n, slot), heading: n.facing + Math.PI, orbit: rnd(0, Math.PI * 2),
      radius: rnd(...type.flyRadius), height: rnd(...type.flyHeight), cooldown: 0, scale: 1,
    };
    this.list.push(c);
    this.changed();
    return c;
  }

  private freeSlot(): { nest: string; slot: number } | undefined {
    for (const n of this.nests.values()) {
      for (let s = 0; s < DRAGONRY.perBuilding; s++) {
        if (!this.list.some(c => c.nest === n.key && c.slot === s)) return { nest: n.key, slot: s };
      }
    }
    return undefined;
  }

  private eggSpot(n: Nest, slot: number) {
    // Deux places dans le nid, de part et d'autre du centre (axe de la façade).
    const side = (slot % 2 === 0 ? -1 : 1) * 0.9;
    return n.nid.add(new Vector3(Math.cos(n.facing) * side, 0, -Math.sin(n.facing) * side));
  }

  private perchOf(c: Creature): Vector3 {
    const n = this.nests.get(c.nest) ?? [...this.nests.values()][0];
    if (!n) return c.pos.clone();
    return n.perches[c.slot % n.perches.length].clone();
  }

  private nestOf(c: Creature): Nest | undefined {
    return this.nests.get(c.nest) ?? [...this.nests.values()][0];
  }

  private async showEgg(c: Creature) {
    try {
      const egg = await this.instance(c.type.egg, `oeuf-${c.uid}`);
      if (!this.list.includes(c) || c.stage !== "oeuf") { egg.root.dispose(); return; }
      c.egg = egg.root;
      c.egg.position.copyFrom(c.pos);
    } catch (e) {
      console.warn(`Œuf ${c.type.egg} indisponible :`, e);
    }
  }

  private async showBody(c: Creature, scale: number) {
    const inst = await this.instance(c.type.file, `${c.type.id}-${c.uid}`);
    if (!this.list.includes(c)) { inst.root.dispose(); return; }
    c.body = inst.root;
    c.clips = inst.clips;
    c.scale = scale;
    c.body.scaling.setAll(scale);
    c.clip = undefined;
    this.play(c, "idle");
    this.place(c);
  }

  private updateEgg(c: Creature) {
    if (!c.egg) return;
    // L'œuf tremble de plus en plus fort à l'approche de l'éclosion.
    const k = 1 - c.left / c.total;
    const shake = 0.03 + 0.15 * k * k;
    c.egg.rotation.z = Math.sin(this.clock * (5 + 12 * k) + c.uid) * shake;
    c.egg.rotation.x = Math.cos(this.clock * (4 + 9 * k) + c.uid) * shake * 0.6;
    if (Math.random() < 0.04 + 0.2 * k) {
      this.opt.fx.puff({ pos: c.pos.add(new Vector3(rnd(-0.6, 0.6), rnd(0.3, 1.4), rnd(-0.6, 0.6))), vel: new Vector3(0, rnd(0.6, 1.4), 0),
        size: [0.25, 0.05], life: rnd(0.6, 1.1), color: [c.type.breathColor[0], "#42c9d0"], additive: true });
    }
  }

  private hatch(c: Creature) {
    const at = c.pos.clone();
    c.egg?.dispose();
    c.egg = undefined;
    c.stage = "bebe";
    c.left = c.total = c.type.grow;
    c.mode = "nid";
    for (let i = 0; i < 14; i++) {
      this.opt.fx.puff({ pos: at.add(new Vector3(0, 0.7, 0)), vel: new Vector3(rnd(-3, 3), rnd(2, 5), rnd(-3, 3)), lift: -12, drag: 0.5,
        size: [0.22, 0.12], life: rnd(0.6, 1.1), color: ["#f2e6cc", "#d8c8a0"] });
    }
    this.opt.fx.puff({ pos: at.add(new Vector3(0, 0.8, 0)), size: [1, 3.5], life: 0.5, color: ["#fff8d8", "#42c9d0"], additive: true });
    this.opt.sfx.hatch(at);
    this.opt.onStatus(`Éclosion ! Un bébé ${c.type.label.toLowerCase()} est né. Il sera adulte dans ${c.type.grow} s.`);
    void this.showBody(c, c.type.babyScale[0]).then(() => this.opt.sfx.roar(at, 2.2)).catch(e => console.warn("Créature indisponible :", e));
  }

  private updateBaby(c: Creature, dt: number) {
    if (!c.body) return;
    const n = this.nestOf(c);
    if (!n) return;
    // Il grandit tout au long de l'étape.
    const k = 1 - Math.max(0, c.left) / c.total;
    const [s0, s1] = c.type.babyScale;
    c.scale = (s0 + (s1 - s0) * k) * c.type.adultScale;
    c.body.scaling.setAll(c.scale);
    // Petits trajets dans le nid, avec des pauses.
    c.modeT -= dt;
    if (!c.target && c.modeT <= 0) {
      const a = rnd(0, Math.PI * 2), r = rnd(0, 1.6);
      c.target = n.nid.add(new Vector3(Math.sin(a) * r, 0, Math.cos(a) * r));
    }
    if (c.target) {
      const d = c.target.subtract(c.pos);
      d.y = 0;
      const dist = d.length();
      const speed = 0.6 + 1.2 * k;
      if (dist < 0.1) {
        c.target = undefined;
        c.modeT = rnd(1.5, 4);
        if (Math.random() < 0.25) { this.play(c, "rugir", false); if (Math.random() < 0.5) this.opt.sfx.roar(c.pos, 2.4 - k * 0.8); }
        else this.play(c, "idle");
      } else {
        this.turn(c, Math.atan2(d.x, d.z), dt, 4);
        c.pos.addInPlace(d.scale(Math.min(1, speed * dt / dist)));
        this.play(c, "marche");
      }
    }
  }

  private growUp(c: Creature) {
    c.stage = "adulte";
    c.left = c.total = 0;
    this.setMode(c, "pousse", 2.5);
    c.from = new Vector3(c.scale, 0, 0);
    this.play(c, "rugir", true);
    this.opt.sfx.roar(c.pos, 0.85);
    this.opt.sfx.fanfare();
    this.opt.onStatus(`Ton ${c.type.label.toLowerCase()} est adulte ! Il va prendre son envol.`);
  }

  // --- Adultes : perchoir, vol, combat -----------------------------------------------------------
  private setMode(c: Creature, mode: Mode, t: number) {
    c.mode = mode;
    c.modeT = t;
  }

  private updateAdult(c: Creature, dt: number) {
    if (!c.body) return;
    const n = this.nestOf(c);
    const home = n?.nid ?? c.pos;
    c.modeT -= dt;
    c.cooldown -= dt;
    const threat = this.threat(home);
    // Raid : tout dragon en vol, posé ou qui rentre part au combat.
    if (threat && (c.mode === "perche" || c.mode === "vol" || c.mode === "retour")) {
      if (c.mode === "perche") { this.takeOff(c); }
      else { this.setMode(c, "combat", 0); this.opt.onStatus(`Le ${c.type.label.toLowerCase()} fond sur un navire de la Secte X !`); }
    }
    switch (c.mode) {
      case "pousse": {
        // De bébé à adulte : il grandit d'un coup, en rugissant.
        const k = smooth(1 - Math.max(0, c.modeT) / 2.5);
        c.scale = c.from!.x + (c.type.adultScale - c.from!.x) * k;
        c.body.scaling.setAll(c.scale);
        if (c.modeT <= 0) this.takeOff(c);
        break;
      }
      case "perche": {
        const perch = this.perchOf(c);
        c.pos.copyFrom(perch);
        if (n) this.turn(c, Math.atan2(perch.x - n.center.x, perch.z - n.center.z) || n.facing, dt, 1.5);
        // Au repos, avec de temps en temps un rugissement.
        const roaring = c.clip === "rugir" && (c.clips.get("rugir")?.isPlaying ?? false);
        if (!roaring && Math.random() < 0.15 * dt) { this.play(c, "rugir", false); this.opt.sfx.roar(c.pos, 0.9); }
        else if (!roaring) this.play(c, "idle");
        if (c.modeT <= 0) this.takeOff(c);
        break;
      }
      case "decolle": {
        // Montée verticale pendant le clip de décollage.
        const total = this.duration(c, "decollage") || 2;
        const k = smooth(1 - Math.max(0, c.modeT) / total);
        c.pos.y = c.from!.y + k * 8;
        if (c.modeT <= 0) { this.setMode(c, "vol", rnd(...DRAGONRY.flight)); c.from = c.pos.clone(); }
        break;
      }
      case "vol": {
        this.fly(c, home, dt);
        if (c.modeT <= 0) this.setMode(c, "retour", 30);
        break;
      }
      case "retour": {
        const perch = this.perchOf(c);
        const above = perch.add(new Vector3(0, 8, 0));
        if (this.flyTo(c, above, dt, 0.6) < 2 || c.modeT <= 0) {
          c.pos.copyFrom(above);
          c.from = above.clone();
          this.setMode(c, "atterrit", this.duration(c, "atterrissage") || 2.6);
          this.play(c, "atterrissage", false);
        }
        break;
      }
      case "atterrit": {
        const perch = this.perchOf(c);
        const total = this.duration(c, "atterrissage") || 2.6;
        const k = smooth(1 - Math.max(0, c.modeT) / total);
        c.pos.set(perch.x, c.from!.y + (perch.y - c.from!.y) * k, perch.z);
        if (c.modeT <= 0) { c.pos.copyFrom(perch); this.setMode(c, "perche", rnd(...DRAGONRY.perch)); this.play(c, "idle"); }
        break;
      }
      case "combat": {
        if (!threat) { this.setMode(c, "vol", rnd(6, 12)); break; }
        // Il tourne autour du navire, un peu au-dessus, et souffle dès qu'il est assez près.
        c.orbit += (c.type.flySpeed / 22) * dt;
        const spot = threat.position.add(new Vector3(Math.sin(c.orbit) * 22, 7, Math.cos(c.orbit) * 22));
        this.flyTo(c, spot, dt, 1.6);
        const dist = Vector3.Distance(c.pos, threat.position);
        if (dist < c.type.breath + 10 && c.cooldown <= 0) {
          c.cooldown = c.type.reload;
          this.breathe(c, threat);
        }
        break;
      }
      default:
        break;
    }
  }

  private takeOff(c: Creature) {
    c.from = c.pos.clone();
    this.setMode(c, "decolle", this.duration(c, "decollage") || 2);
    this.play(c, "decollage", false);
    this.opt.fx.dust(c.pos, 4 * c.scale);
  }

  private fly(c: Creature, home: Vector3, dt: number) {
    // Ronde au-dessus de l'île autour de la Dragonnerie, rayon et altitude qui ondulent doucement.
    c.orbit += (c.type.flySpeed / c.radius) * dt;
    const r = c.radius * (1 + 0.15 * Math.sin(this.clock * 0.13 + c.uid));
    const target = home.add(new Vector3(Math.sin(c.orbit) * r, c.height + 3 * Math.sin(this.clock * 0.4 + c.uid), Math.cos(c.orbit) * r));
    this.flyTo(c, target, dt, 1);
  }

  /** Vole vers un point ; renvoie la distance restante. */
  private flyTo(c: Creature, target: Vector3, dt: number, boost: number) {
    const d = target.subtract(c.pos);
    const dist = d.length();
    if (dist > 0.01) {
      const step = Math.min(dist, c.type.flySpeed * boost * dt);
      c.pos.addInPlace(d.scale(step / dist));
      if (Math.hypot(d.x, d.z) > 0.5) this.turn(c, Math.atan2(d.x, d.z), dt, 2.2);
    }
    // Vol plané loin du but, sur place près du but.
    this.play(c, dist > 6 ? "vol" : "vol_surplace");
    return dist;
  }

  private threat(home: Vector3) {
    let best: ReturnType<CreatureOptions["raiders"]>[number] | undefined, bestD = DRAGONRY.raidRange;
    for (const r of this.opt.raiders()) {
      const d = Math.hypot(r.position.x - home.x, r.position.z - home.z);
      if (d < bestD) { best = r; bestD = d; }
    }
    return best;
  }

  /** Souffle de feu (ou d'acide) en jet de particules, dégâts à l'arrivée. */
  private breathe(c: Creature, target: { position: Vector3; hit: (damage: number) => void }) {
    const head = c.pos.add(new Vector3(Math.sin(c.heading) * 3 * c.scale, 1.5 * c.scale, Math.cos(c.heading) * 3 * c.scale));
    const to = target.position.add(new Vector3(0, 2, 0));
    const dir = to.subtract(head);
    const len = dir.length();
    dir.normalize();
    const travel = Math.min(0.9, len / 45);
    for (let i = 0; i < 26; i++) {
      const v = dir.scale(rnd(38, 52)).add(new Vector3(rnd(-3, 3), rnd(-2, 2), rnd(-3, 3)));
      this.opt.fx.puff({ pos: head.clone(), vel: v, drag: 0.4, size: [0.8, rnd(3.5, 5.5)], life: travel + rnd(0.1, 0.35),
        color: c.type.breathColor, additive: true, delay: i * 0.012 });
    }
    this.opt.sfx.fireBreath(head);
    window.setTimeout(() => {
      if (!this.list.includes(c)) return;
      this.opt.fx.explosion(target.position.add(new Vector3(0, 2, 0)), false);
      target.hit(c.type.damage * (this.opt.onBreath?.(c.pos) ?? 1));
    }, travel * 1000);
  }

  // --- Outils ------------------------------------------------------------------------------------
  private turn(c: Creature, target: number, dt: number, rate: number) {
    const delta = wrap(target - c.heading);
    c.heading += Math.sign(delta) * Math.min(Math.abs(delta), rate * dt);
  }

  private place(c: Creature) {
    const node = c.body ?? c.egg;
    if (!node) return;
    node.position.copyFrom(c.pos);
    if (c.body) c.body.rotation.y = c.heading;
  }

  private play(c: Creature, clip: string, loop = true) {
    if (c.clip === clip) return;
    const g = c.clips.get(clip);
    if (!g) return;
    c.clips.forEach(o => { if (o !== g) o.stop(); });
    g.start(loop, 1);
    c.clip = clip;
  }

  private duration(c: Creature, clip: string) {
    const g = c.clips.get(clip);
    if (!g) return 0;
    const fps = g.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    return (g.to - g.from) / fps;
  }

  private async instance(file: string, name: string) {
    const container = await this.opt.template(file);
    const root = new TransformNode(name, this.scene);
    const inst = container.instantiateModelsToScene(n => `${name}-${n}`, false);
    inst.rootNodes.forEach(r => { r.parent = root; });
    const clips = new Map<string, AnimationGroup>();
    for (const g of inst.animationGroups) {
      g.stop();
      // Noms des clips : « <nom>-idle » après instanciation (ou « Clone of idle » selon la version).
      const short = g.name.startsWith(`${name}-`) ? g.name.slice(name.length + 1) : g.name.replace(/^Clone of /, "");
      clips.set(short, g);
    }
    const meshes = root.getChildMeshes(false) as AbstractMesh[];
    const own: Material[] = [];
    for (const m of meshes) {
      m.isPickable = false;
      this.opt.shadows.addShadowCaster(m);
      // Ailes fines : on voit les deux faces.
      if (m.material && !own.includes(m.material)) { m.material.backFaceCulling = false; own.push(m.material); }
    }
    root.onDisposeObservable.add(() => inst.animationGroups.forEach(g => g.dispose()));
    return { root, clips };
  }

  private remove(c: Creature) {
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    this.disposeCreature(c);
  }

  private disposeCreature(c: Creature) {
    c.egg?.dispose();
    c.body?.dispose();
    c.egg = c.body = undefined;
  }

  private changed() {
    this.opt.onChange(this.snapshot());
  }
}
