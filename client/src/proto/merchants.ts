// Dirigeable des marchands : de temps en temps, un dirigeable arrive de loin, reste en vol
// stationnaire près du port aérien (ou au bord de l'île s'il n'y a pas encore de port), puis repart.
// Décor seulement : pas de clic, pas de commerce pour l'instant. Il ne vient pas pendant un raid.
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

export const MERCHANTS = {
  /** Modèle : art/exports/marchands/dirigeable-marchand.glb (pivot sous la nacelle, proue vers +Z). */
  file: "marchands/dirigeable-marchand.glb",
  /** Première visite après le chargement, puis délai entre deux visites (s). */
  firstVisit: 35,
  /** Pièces de la vente automatique à chaque visite : sans port aérien / avec port. */
  sale: 150,
  saleWithPort: 400,
  every: [150, 220] as [number, number],
  /** Temps passé en vol stationnaire près du port (s). */
  stay: [40, 60] as [number, number],
  /** Vitesse d'approche (m/s), hauteur au-dessus du port / de l'île (m), écart sur le côté des quais (m). */
  speed: 14,
  hover: 14,
  sideOffset: 34,
  outOffset: 30,
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function bezier(p: Vector3[], t: number) {
  const u = 1 - t;
  return p[0].scale(u * u * u).add(p[1].scale(3 * u * u * t)).add(p[2].scale(3 * u * t * t)).add(p[3].scale(t * t * t));
}
function bezierLength(p: Vector3[]) {
  let len = 0, prev = p[0];
  for (let i = 1; i <= 20; i++) { const q = bezier(p, i / 20); len += Vector3.Distance(prev, q); prev = q; }
  return len;
}

export interface MerchantOptions {
  center: Vector3;
  islandRadius: number;
  islandTop: number;
  /** Premier port aérien construit (point des quais et direction vers l'extérieur), s'il y en a un. */
  port: () => { pos: Vector3; out: Vector3 } | undefined;
  /** Vrai pendant un raid de la Secte X. */
  raiding: () => boolean;
  onStatus: (text: string) => void;
  /** Vente automatique quand le dirigeable repart sans fuir (avec ou sans port aérien). */
  onSale?: (withPort: boolean) => void;
}

interface Visit {
  root: TransformNode;
  body: TransformNode;
  clips: AnimationGroup[];
  state: "arriving" | "hovering" | "leaving";
  path: Vector3[];
  t: number;
  duration: number;
  stay: number;
  hoverAt: Vector3;
  heading: number;
}

export class MerchantAirship {
  private model?: AssetContainer;
  private visit?: Visit;
  private wait = MERCHANTS.firstVisit;
  private time = 0;
  private count = 0;

  constructor(private readonly scene: Scene, private readonly opt: MerchantOptions) {}

  useModel(container: AssetContainer) { this.model = container; }

  /** Pour les essais : fait venir le dirigeable tout de suite. */
  callNow(rush = false) { if (!this.visit) { this.wait = 0; this.rush = rush; } }
  /** Arrivée accélérée (tutoriel). */
  private rush = false;

  /** Point où le dirigeable se tient en vol stationnaire (undefined s'il n'est pas là). */
  get hoverPoint() { return this.visit?.hoverAt; }

  get state() { return this.visit?.state ?? "absent"; }

  private spot() {
    const o = this.opt;
    const port = o.port();
    if (port) {
      const side = new Vector3(-port.out.z, 0, port.out.x);
      const at = port.pos.add(port.out.scale(MERCHANTS.outOffset)).add(side.scale(MERCHANTS.sideOffset));
      at.y = port.pos.y + MERCHANTS.hover;
      return { at, out: port.out, where: "près du port aérien" };
    }
    const a = rand(0, Math.PI * 2);
    const out = new Vector3(Math.sin(a), 0, Math.cos(a));
    const at = o.center.add(out.scale(o.islandRadius + 18));
    at.y = o.islandTop + MERCHANTS.hover;
    return { at, out, where: "au bord de l'île" };
  }

  private arrive() {
    if (!this.model) return;
    const { at, out, where } = this.spot();
    const name = `dirigeable-marchand-${++this.count}`;
    const root = new TransformNode(name, this.scene);
    const body = new TransformNode(`${name}-corps`, this.scene);
    body.parent = root;
    const inst = this.model.instantiateModelsToScene(n => `${name}-${n}`, false);
    inst.rootNodes.forEach(r => { (r as TransformNode).parent = body; });
    inst.animationGroups.forEach(g => g.start(true));
    root.getChildMeshes(false).forEach(m => { m.isPickable = false; });
    // Il arrive de l'extérieur, de biais, et se présente le flanc tourné vers l'île.
    const side = new Vector3(-out.z, 0, out.x);
    const from = at.add(out.scale(480)).add(side.scale(rand(-200, 200))).add(new Vector3(0, rand(40, 90), 0));
    const path = [from, at.add(out.scale(160)).add(new Vector3(0, 30, 0)), at.add(side.scale(-40)).add(new Vector3(0, 4, 0)), at.clone()];
    root.position.copyFrom(from);
    const heading = Math.atan2(side.x, side.z);
    this.visit = { root, body, clips: inst.animationGroups, state: "arriving", path, t: 0, duration: bezierLength(path) / (MERCHANTS.speed * (this.rush ? 3 : 1)), stay: rand(...MERCHANTS.stay), hoverAt: at, heading };
    this.opt.onStatus(`Un dirigeable marchand arrive ${where}.`);
  }

  private leave(v: Visit) {
    const out = v.path[0].subtract(v.hoverAt); out.y = 0; out.normalize();
    const side = new Vector3(-out.z, 0, out.x);
    v.path = [v.hoverAt.clone(), v.hoverAt.add(side.scale(50)).add(new Vector3(0, 8, 0)),
      v.hoverAt.add(out.scale(200)).add(side.scale(120)).add(new Vector3(0, 50, 0)),
      v.hoverAt.add(out.scale(620)).add(side.scale(200)).add(new Vector3(0, 140, 0))];
    v.state = "leaving";
    v.t = 0;
    v.duration = bezierLength(v.path) / MERCHANTS.speed * 0.9;
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const v = this.visit;
    if (!v) {
      if (!this.model || this.opt.raiding()) return;
      this.wait -= dt;
      if (this.wait <= 0) this.arrive();
      return;
    }
    if (v.state === "hovering") {
      v.stay -= dt;
      if (v.stay <= 0 || this.opt.raiding()) {
        this.leave(v);
        if (this.opt.raiding()) this.opt.onStatus("Le dirigeable marchand s'enfuit devant la Secte X !");
        else this.opt.onSale?.(!!this.opt.port());
      }
      v.root.position.copyFrom(v.hoverAt);
      v.body.position.y = Math.sin(this.time * 0.7) * 0.6;
      v.body.rotation.z = Math.sin(this.time * 0.5) * 0.02;
      v.root.rotation.y = v.heading + Math.sin(this.time * 0.15) * 0.08;
      return;
    }
    v.t = Math.min(1, v.t + dt / Math.max(1, v.duration));
    // ralentit en fin d'approche
    const k = v.state === "arriving" ? 1 - (1 - v.t) * (1 - v.t) : v.t * v.t;
    const prev = v.root.position.clone();
    v.root.position.copyFrom(bezier(v.path, k));
    const d = v.root.position.subtract(prev);
    if (d.x * d.x + d.z * d.z > 1e-4) {
      const want = Math.atan2(d.x, d.z);
      let delta = want - v.root.rotation.y;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      v.root.rotation.y += delta * Math.min(1, dt * 1.2);
    }
    if (v.t >= 1) {
      if (v.state === "arriving") { v.state = "hovering"; v.heading = v.root.rotation.y; }
      else {
        v.clips.forEach(g => g.dispose());
        v.root.dispose();
        this.visit = undefined;
        this.wait = rand(...MERCHANTS.every);
      }
    }
  }

  dispose() {
    if (this.visit) { this.visit.clips.forEach(g => g.dispose()); this.visit.root.dispose(); }
    this.visit = undefined;
  }
}
