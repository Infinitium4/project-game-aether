// Bateaux volants : chaque point d'amarrage (DOCK_xx) reçoit des bateaux qui arrivent de loin,
// restent amarrés en se balançant, puis repartent. Décor seulement : pas de clic, pas d'ombres.
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { createPlaceholderShip } from "./placeholders";

export const AIRSHIPS = {
  cruiseSpeed: 22, // m/s en approche
  docked: [12, 22], // secondes à quai
  emptyBerth: [3, 10], // secondes avant l'arrivée du bateau suivant
  bob: 0.35, // balancement vertical à quai (m)
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Berth {
  id: string;
  /** Quai (DOCK_xx) : sert à choisir le bateau. */
  dock: string;
  /** Point d'amarrage : l'ancre de proue du bateau (ANCHOR_mooring) vient s'y poser. */
  pos: Vector3;
  /** Direction horizontale vers l'extérieur de l'île : les bateaux arrivent et repartent par là. */
  out: Vector3;
  ship?: Ship;
  wait: number;
  /** Nombre de bateaux déjà venus : sert à alterner les modèles du quai. */
  arrivals: number;
}

interface Ship {
  root: TransformNode;
  body: TransformNode;
  clips: AnimationGroup[];
  /** Position du pivot du bateau une fois amarré. */
  moor: Vector3;
  state: "arriving" | "docked" | "leaving";
  path: Vector3[]; // courbe de Bézier cubique
  t: number;
  duration: number;
  wait: number;
  heading: number;
  phase: number;
}

function bezier(p: Vector3[], t: number) {
  const u = 1 - t;
  return p[0].scale(u * u * u).add(p[1].scale(3 * u * u * t)).add(p[2].scale(3 * u * t * t)).add(p[3].scale(t * t * t));
}
function bezierLength(p: Vector3[]) {
  let len = 0, prev = p[0];
  for (let i = 1; i <= 20; i++) { const q = bezier(p, i / 20); len += Vector3.Distance(prev, q); prev = q; }
  return len;
}

export class AirshipFleet {
  private readonly berths = new Map<string, Berth[]>();
  private readonly scene: Scene;
  /** Modèles de bateaux chargés, par fichier. */
  private readonly models = new Map<string, AssetContainer>();
  /** Fichiers de bateaux attitrés à chaque quai, dans l'ordre d'arrivée. */
  private pools: Record<string, string[]> = {};
  private shipCount = 0;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  /** Bateaux attitrés à chaque quai (voir SHIPS_BY_DOCK). */
  setDockShips(pools: Record<string, string[]>) {
    this.pools = pools;
  }

  /** Modèle de bateau livré par le fil artistique. Sans aucun modèle, bateau provisoire. */
  useModel(file: string, container: AssetContainer) {
    this.models.set(file, container);
  }

  /** Modèle du prochain bateau pour ce quai : à tour de rôle parmi ceux qui sont chargés. */
  private modelFor(b: Berth): AssetContainer | undefined {
    const ready = (this.pools[b.dock] ?? []).filter(f => this.models.has(f));
    if (ready.length > 0) return this.models.get(ready[b.arrivals % ready.length]);
    return this.models.values().next().value;
  }

  /**
   * Déclare les points d'amarrage d'un port. Les DOCK_xx sont cherchés dans le modèle du port.
   * Les bateaux arrivent par l'avant du port (son +Z, là où sont les quais), tous parallèles,
   * pour ne pas se croiser ; islandCenter ne sert que si le port n'a pas d'avant lisible.
   */
  addPort(portId: string, port: TransformNode, islandCenter: Vector3) {
    port.computeWorldMatrix(true);
    port.getDescendants(false).forEach(n => (n as TransformNode).computeWorldMatrix?.(true));
    const docks = port.getDescendants(false).filter(n => /DOCK_\d+$/.test(n.name)) as TransformNode[];
    const front = Vector3.TransformNormal(new Vector3(0, 0, 1), port.getWorldMatrix());
    front.y = 0;
    const list: Berth[] = docks.map(d => {
      const pos = d.getAbsolutePosition().clone();
      let out = front.clone();
      if (out.lengthSquared() < 1e-6) out = new Vector3(pos.x - islandCenter.x, 0, pos.z - islandCenter.z);
      if (out.lengthSquared() < 1e-6) out.set(0, 0, 1);
      const dock = /DOCK_\d+$/.exec(d.name)![0];
      return { id: d.name, dock, pos, out: out.normalize(), wait: rand(1, 4), arrivals: 0 };
    });
    list.sort((a, b) => a.dock.localeCompare(b.dock));
    this.berths.set(portId, list);
    return list.length;
  }

  removePort(portId: string) {
    this.berths.get(portId)?.forEach(b => { if (b.ship) this.destroy(b.ship); });
    this.berths.delete(portId);
  }

  clear() {
    [...this.berths.keys()].forEach(k => this.removePort(k));
  }

  /** Quais de ce port où un bateau est amarré en ce moment (pour les dockers). */
  dockedAt(portId: string): { dock: string; pos: Vector3; out: Vector3 }[] {
    return (this.berths.get(portId) ?? []).filter(b => b.ship?.state === "docked").map(b => ({ dock: b.dock, pos: b.pos, out: b.out }));
  }

  /** Premier port construit : milieu de ses quais et direction vers l'extérieur (dirigeable marchand). */
  firstPort(): { pos: Vector3; out: Vector3 } | undefined {
    const list = this.berths.values().next().value as Berth[] | undefined;
    if (!list || list.length === 0) return undefined;
    const pos = list.reduce((a, b) => a.add(b.pos), Vector3.Zero()).scale(1 / list.length);
    return { pos, out: list[0].out.clone() };
  }

  /** Tous les quais de ce port. */
  docksOf(portId: string): { dock: string; pos: Vector3; out: Vector3 }[] {
    return (this.berths.get(portId) ?? []).map(b => ({ dock: b.dock, pos: b.pos, out: b.out }));
  }

  get activeShips() {
    let n = 0;
    this.berths.forEach(list => list.forEach(b => { if (b.ship) n++; }));
    return n;
  }

  private destroy(s: Ship) {
    s.clips.forEach(g => g.dispose());
    s.root.dispose();
  }

  /**
   * Crée un bateau à l'origine, sans rotation, et renvoie la position locale de son ancre de
   * proue (ANCHOR_mooring) ; à défaut, l'avant de sa boîte englobante.
   */
  private makeShip(model: AssetContainer | undefined) {
    const name = `bateau-volant-${++this.shipCount}`;
    const root = new TransformNode(name, this.scene);
    const body = new TransformNode(`${name}-corps`, this.scene);
    body.parent = root;
    let clips: AnimationGroup[] = [];
    if (model) {
      const inst = model.instantiateModelsToScene(n => `${name}-${n}`, false);
      inst.rootNodes.forEach(r => { r.parent = body; });
      clips = inst.animationGroups;
      clips.forEach(g => g.stop());
      const idle = clips.find(g => /idle$/i.test(g.name)) ?? clips[0];
      idle?.start(true, 1, idle.from, idle.to);
      if (idle) idle.goToFrame(idle.from + Math.random() * (idle.to - idle.from));
    } else {
      createPlaceholderShip(this.scene, `${name}-provisoire`).parent = body;
    }
    root.getChildMeshes(false).forEach(m => { m.isPickable = false; });
    root.computeWorldMatrix(true);
    body.getDescendants(false).forEach(n => (n as TransformNode).computeWorldMatrix?.(true));
    const anchorNode = body.getDescendants(false).find(n => /ANCHOR_mooring$/.test(n.name)) as TransformNode | undefined;
    let anchor: Vector3;
    if (anchorNode) {
      anchor = anchorNode.getAbsolutePosition().clone();
    } else {
      const { min, max } = root.getHierarchyBoundingVectors(true);
      anchor = new Vector3(0, (min.y + max.y) / 2, max.z);
    }
    return { root, body, clips, anchor };
  }

  private launch(b: Berth) {
    const { root, body, clips, anchor } = this.makeShip(this.modelFor(b));
    b.arrivals++;
    const heading = Math.atan2(-b.out.x, -b.out.z); // l'avant (+Z) vers le quai
    // Le pivot se place pour que l'ancre de proue tombe pile sur le point d'amarrage.
    const moor = b.pos.subtract(Vector3.TransformCoordinates(anchor, Matrix.RotationY(heading)));
    const side = new Vector3(-b.out.z, 0, b.out.x).scale(rand(-150, 150));
    const path = [
      moor.add(b.out.scale(520)).add(side).add(new Vector3(0, rand(40, 120), 0)),
      moor.add(b.out.scale(170)).add(new Vector3(0, 25, 0)),
      moor.add(b.out.scale(40)).add(new Vector3(0, 3, 0)),
      moor.clone(),
    ];
    root.position.copyFrom(path[0]);
    root.rotation.y = heading;
    b.ship = { root, body, clips, moor, state: "arriving", path, t: 0, duration: bezierLength(path) / AIRSHIPS.cruiseSpeed * 1.4, wait: 0, heading, phase: rand(0, 6) };
  }

  private depart(b: Berth, s: Ship) {
    const side = new Vector3(-b.out.z, 0, b.out.x).scale(rand(-1, 1) > 0 ? 1 : -1);
    const m = s.moor;
    s.path = [
      m.clone(),
      m.add(b.out.scale(25)).add(new Vector3(0, 6, 0)),
      m.add(b.out.scale(160)).add(side.scale(90)).add(new Vector3(0, 50, 0)),
      m.add(b.out.scale(650)).add(side.scale(250)).add(new Vector3(0, 160, 0)),
    ];
    s.state = "leaving";
    s.t = 0;
    s.duration = bezierLength(s.path) / AIRSHIPS.cruiseSpeed * 1.3;
  }

  update(dt: number, time: number) {
    dt = Math.min(dt, 0.1);
    this.berths.forEach(list => list.forEach(b => {
      if (!b.ship) {
        b.wait -= dt;
        if (b.wait <= 0) this.launch(b);
        return;
      }
      const s = b.ship;
      if (s.state === "docked") {
        s.wait -= dt;
        s.root.position.copyFrom(s.moor);
        s.body.position.y = Math.sin(time * 0.9 + s.phase) * AIRSHIPS.bob;
        s.body.rotation.z = Math.sin(time * 0.6 + s.phase) * 0.025;
        s.body.rotation.x = Math.sin(time * 0.45 + s.phase) * 0.015;
        if (s.wait <= 0) this.depart(b, s);
        return;
      }
      s.t = Math.min(1, s.t + dt / s.duration);
      // Arrivée : ralentit en approchant. Départ : accélère doucement.
      const e = s.state === "arriving" ? 1 - (1 - s.t) * (1 - s.t) : s.t * s.t;
      const p = bezier(s.path, e);
      const ahead = bezier(s.path, Math.min(1, e + 0.01));
      const dx = ahead.x - p.x, dz = ahead.z - p.z;
      if (dx * dx + dz * dz > 1e-6) {
        const target = Math.atan2(dx, dz);
        let delta = Math.atan2(Math.sin(target - s.heading), Math.cos(target - s.heading));
        // À l'arrivée, l'avant reste tourné vers le quai ; le virage est progressif.
        if (s.state === "arriving" && e > 0.9) delta = 0;
        s.heading += delta * Math.min(1, dt * 1.2);
        s.body.rotation.z = -delta * 0.25; // s'incline dans les virages
      }
      s.root.position.copyFrom(p);
      s.root.rotation.y = s.heading;
      s.body.position.y = Math.sin(time * 0.9 + s.phase) * AIRSHIPS.bob * 0.5;
      if (s.t >= 1) {
        if (s.state === "arriving") {
          s.state = "docked";
          s.wait = rand(AIRSHIPS.docked[0], AIRSHIPS.docked[1]);
        } else {
          this.destroy(s);
          b.ship = undefined;
          b.wait = rand(AIRSHIPS.emptyBerth[0], AIRSHIPS.emptyBerth[1]);
        }
      }
    }));
  }

  dispose() {
    this.clear();
  }
}
