// Voies d'AEDROMA dans la scène : les deux visiteurs (navire noir de la Voix du Sceau en vol
// stationnaire près du port, Maëlis la Dernière Chanteuse au cœur du village), la transformation
// de l'île au Serment (palette, particules, bouffées de suie ou de floraison, musique synthétisée),
// puis les effets de la Voie (fumée des ateliers selon la Souillure, régénération du Pacte pendant
// les raids, raid punitif de la Secte). Aucun nouveau modèle 3D : le navire sombre des raids, le
// villageois du jeu et des bouffées recyclées de fx.ts. L'état vit dans voies.ts.
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Engine } from "@babylonjs/core/Engines/engine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { Material } from "@babylonjs/core/Materials/material";
import type { DefenseFx } from "./fx";
import type { DefenseSfx } from "./sfx";
import type { Puppet, VillagerCrowd } from "./villagers";
import { voies, VOIES, voiesHooks, type Voie } from "./voies";

export interface VoiesSceneOptions {
  engine: Engine;
  template: (file: string) => Promise<AssetContainer>;
  shipFile: string;
  center: Vector3;
  islandRadius: number;
  islandTop: number;
  port: () => { pos: Vector3; out: Vector3 } | undefined;
  crowd: () => VillagerCrowd | undefined;
  /** Bâtiments terminés : clé → type, et leur nœud. */
  buildings: () => { kind: string; node: TransformNode }[];
  ambiance?: { setVoie(v: Voie, instant?: boolean): void; setTaint(n: number): void };
  fx: DefenseFx;
  sfx: DefenseSfx;
  raiding: () => boolean;
  raidNow: () => void;
  /** Vrai si un raid peut avoir lieu (au moins une défense ou un dragon adulte). */
  canRaid: () => boolean;
  /** Pacte : soigne les bâtiments abîmés (siege.heal). */
  heal: (dt: number) => void;
  /** Paie un coût sur les réserves du HUD (cristaux de la Fonderie) ; renvoie la raison du refus. */
  pay: (cost: Partial<Record<"cristaux" | "bois" | "pierre", number>>) => string | undefined;
  adultDragons: () => number;
  onStatus: (text: string) => void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const UP = new Vector3(0, 1, 0);

function bezier(p: Vector3[], t: number) {
  const u = 1 - t;
  return p[0].scale(u * u * u).add(p[1].scale(3 * u * u * t)).add(p[2].scale(3 * u * t * t)).add(p[3].scale(t * t * t));
}
function bezierLength(p: Vector3[]) {
  let len = 0, prev = p[0];
  for (let i = 1; i <= 20; i++) { const q = bezier(p, i / 20); len += Vector3.Distance(prev, q); prev = q; }
  return len;
}

/** Étiquette flottante (nom d'un visiteur), toujours face caméra. */
function label(scene: Scene, name: string, text: string, sub: string, color: string, width: number) {
  const tex = new DynamicTexture(`${name}-tex`, { width: 512, height: 128 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = "rgba(12,10,18,0.72)";
  ctx.beginPath(); ctx.roundRect(8, 10, 496, 108, 26); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff6dc";
  ctx.font = "bold 44px Georgia, serif";
  ctx.fillText(text, 256, 60);
  ctx.fillStyle = color;
  ctx.font = "italic 28px Georgia, serif";
  ctx.fillText(sub, 256, 100);
  tex.update();
  const mat = new StandardMaterial(`${name}-mat`, scene);
  mat.diffuseTexture = tex; mat.opacityTexture = tex; mat.emissiveColor = Color3.White();
  mat.disableLighting = true; mat.backFaceCulling = false;
  const plane = CreatePlane(name, { width, height: width / 4 }, scene);
  plane.material = mat;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.isPickable = false;
  plane.renderingGroupId = 1;
  return plane;
}
function disposeLabel(tag: Mesh) {
  const m = tag.material as StandardMaterial | null;
  m?.diffuseTexture?.dispose();
  m?.dispose();
  tag.dispose();
}

interface Envoy {
  root: TransformNode;
  body: TransformNode;
  tag: Mesh;
  state: "arriving" | "hovering" | "leaving";
  path: Vector3[];
  t: number;
  duration: number;
  hoverAt: Vector3;
  heading: number;
  glow: number;
}

interface Singer {
  puppet: Puppet;
  tag: Mesh;
  mats: StandardMaterial[];
  pos: Vector3;
  appear: number;
  leaving: boolean;
  glow: number;
}

export function createVoiesScene(scene: Scene, o: VoiesSceneOptions) {
  let envoy: Envoy | undefined;
  let singer: Singer | undefined;
  let shipModel: AssetContainer | undefined;
  let loadingShip: Promise<void> | undefined;
  let shipFailed = false;
  let voie: Voie = voies.state.voie;
  let visitors = voies.state.visitors;
  let tickClock = 0;
  let pitClock = 0;
  let smokeClock = 0;
  let pollenClock = 0;
  let workClock = 0;
  let pumpTime = 0, bubbleClock = 0;
  /** Balancier de la pompe de chaque Extracteur (null si le modèle n'en a pas). */
  const pumps = new WeakMap<TransformNode, TransformNode | null>();
  /** Points des nœuds FUMEE_n / SEVE d'un bâtiment (mis en cache par nœud). */
  const spotCache = new WeakMap<TransformNode, Vector3[]>();
  function spotsOf(node: TransformNode, re: RegExp) {
    let s = spotCache.get(node);
    if (!s) {
      s = node.getChildTransformNodes(false).filter(n => re.test(n.name)).map(n => n.getAbsolutePosition().clone());
      if (s.length === 0) s = [node.position.add(new Vector3(0, 6, 0))];
      spotCache.set(node, s);
    }
    return s;
  }
  const timers: number[] = [];
  // Coût par image (ms) du module, moyenne glissante : __aetherProto.voies.cout().
  let costAvg = 0, frames = 0;

  // Chant de guérison (Faveur du Pacte) : soigne tout d'un coup.
  voiesHooks.healAll = () => {
    o.heal(60);
    for (const b of o.buildings()) {
      if (b.kind === "port") continue;
      o.fx.puff({ pos: b.node.position.add(new Vector3(0, 3, 0)), vel: UP.scale(2), size: [1, 4], life: 1.6, color: ["#d8ffb0", "#7fe0a0"], additive: true });
    }
    o.onStatus("Maëlis chante : les murs se referment, les toits se redressent.");
  };

  // --- Caserne aux couleurs de la Voie (copies teintées des matériaux, sans nouveau modèle) ---------
  // Caserne et Dragonnerie : la Dragonnerie devient Fosse de dressage (Sceau, fer et braise) ou Sanctuaire des dragons (Pacte, jade et or).
  type Tint = { albedo: Color3; emissive: Color3 } | undefined;
  const TINTS: Record<string, Record<Voie, Tint>> = {
    caserne: {
      aucune: undefined,
      sceau: { albedo: new Color3(0.62, 0.5, 0.6), emissive: new Color3(0.12, 0.0, 0.05) },
      pacte: { albedo: new Color3(0.88, 1.0, 0.82), emissive: new Color3(0.02, 0.07, 0.03) },
    },
    dragonnerie: {
      aucune: undefined,
      sceau: { albedo: new Color3(0.5, 0.42, 0.46), emissive: new Color3(0.16, 0.03, 0.0) },
      pacte: { albedo: new Color3(0.85, 1.0, 0.8), emissive: new Color3(0.06, 0.07, 0.01) },
    },
  };
  const tinted = new WeakMap<TransformNode, Voie>();
  const originals = new WeakMap<object, Material>();
  function tintVoieBuildings() {
    for (const b of o.buildings()) {
      const set = TINTS[b.kind];
      if (!set || (tinted.get(b.node) ?? "aucune") === voie) continue;
      tinted.set(b.node, voie);
      const t = set[voie];
      for (const m of b.node.getChildMeshes(false)) {
        const orig = originals.get(m) ?? m.material;
        if (!orig) continue;
        originals.set(m, orig);
        if (m.material && m.material !== orig) m.material.dispose();
        if (!t) { m.material = orig; continue; }
        const c = orig.clone(`${orig.name}-${voie}`);
        if (!c) continue;
        const pbr = c as unknown as { albedoColor?: Color3; diffuseColor?: Color3; emissiveColor?: Color3 };
        if (pbr.albedoColor) pbr.albedoColor = pbr.albedoColor.multiply(t.albedo);
        else if (pbr.diffuseColor) pbr.diffuseColor = pbr.diffuseColor.multiply(t.albedo);
        if (pbr.emissiveColor) pbr.emissiveColor = pbr.emissiveColor.add(t.emissive);
        m.material = c;
      }
    }
  }

  // Au chargement, la Voie déjà jurée s'applique sans transition.
  if (voie !== "aucune") {
    o.ambiance?.setVoie(voie, true);
    o.sfx.voieAmbience(voie);
  }

  const ensureShip = () => {
    loadingShip ??= o.template(o.shipFile).then(c => { shipModel = c; }).catch(e => { shipFailed = true; console.warn("Navire de l'émissaire indisponible :", e); });
    return loadingShip;
  };

  // --- La Voix du Sceau : navire noir pacifique près du port -------------------------------------
  function hoverSpot() {
    const port = o.port();
    if (port) {
      const side = new Vector3(-port.out.z, 0, port.out.x);
      const at = port.pos.add(port.out.scale(26)).add(side.scale(-30));
      at.y = port.pos.y + 10;
      return { at, out: port.out, where: "au port aérien" };
    }
    const out = o.center.subtract(Vector3.Zero()); out.y = 0;
    const dir = out.lengthSquared() > 1 ? out.normalize() : new Vector3(1, 0, 0);
    const at = o.center.add(dir.scale(o.islandRadius + 16));
    at.y = o.islandTop + 12;
    return { at, out: dir, where: "au bord de l'île" };
  }

  async function sendEnvoy() {
    await ensureShip();
    if (!shipModel || envoy || voies.state.visitors !== "arrivent") return;
    const { at, out, where } = hoverSpot();
    const root = new TransformNode("emissaire-sceau", scene);
    const body = new TransformNode("emissaire-sceau-corps", scene);
    body.parent = root;
    const inst = shipModel.instantiateModelsToScene(n => `emissaire-${n}`, false);
    inst.rootNodes.forEach(r => { (r as TransformNode).parent = body; });
    inst.animationGroups.forEach(g => g.start(true));
    root.getChildMeshes(false).forEach(m => { m.isPickable = false; });
    const side = new Vector3(-out.z, 0, out.x);
    const from = at.add(out.scale(420)).add(side.scale(rand(-150, 150))).add(new Vector3(0, 70, 0));
    const path = [from, at.add(out.scale(150)).add(new Vector3(0, 30, 0)), at.add(side.scale(-35)).add(new Vector3(0, 3, 0)), at.clone()];
    root.position.copyFrom(from);
    const tag = label(scene, "etiquette-voix-du-sceau", "La Voix du Sceau", "émissaire de la Secte X", "#d65a8c", 13);
    tag.parent = root;
    tag.position.y = 16;
    envoy = { root, body, tag, state: "arriving", path, t: 0, duration: bezierLength(path) / 30, hoverAt: at, heading: Math.atan2(side.x, side.z), glow: 0 };
    o.onStatus(`Un navire noir approche ${where}… mais ses sabords sont fermés et il porte le Sceau pourpre.`);
  }

  function updateEnvoy(dt: number) {
    const e = envoy;
    if (!e) return;
    if (e.state === "hovering") {
      e.root.position.copyFrom(e.hoverAt);
      e.root.position.y += Math.sin(performance.now() / 1000 * 0.8) * 0.6;
      e.body.rotation.z = Math.sin(performance.now() / 1000 * 0.6) * 0.03;
    } else {
      e.t = Math.min(1, e.t + dt / e.duration);
      const k = e.t * e.t * (3 - 2 * e.t);
      const p = bezier(e.path, k);
      const ahead = bezier(e.path, Math.min(1, k + 0.02));
      const dir = ahead.subtract(p);
      if (dir.lengthSquared() > 1e-4) e.root.rotation.y = Math.atan2(dir.x, dir.z);
      e.root.position.copyFrom(p);
      if (e.t >= 1) {
        if (e.state === "leaving") { disposeLabel(e.tag); e.root.dispose(); envoy = undefined; return; }
        e.state = "hovering";
        e.root.rotation.y = e.heading;
      }
    }
    // Lueur pourpre autour du navire (quelques bouffées par seconde).
    e.glow -= dt;
    if (e.glow <= 0) {
      e.glow = 0.35;
      o.fx.puff({ pos: e.root.position.add(new Vector3(rand(-3, 3), rand(2, 6), rand(-3, 3))), vel: UP.scale(rand(0.5, 1.5)),
        size: [1.2, 3], life: 1.6, color: ["#b0306a", "#3a1030"], alpha: 0.45, additive: true });
    }
  }

  function leaveEnvoy() {
    const e = envoy;
    if (!e || e.state === "leaving") return;
    const out = e.path[0].subtract(e.hoverAt); out.y = 0; out.normalize();
    const side = new Vector3(-out.z, 0, out.x);
    e.path = [e.root.position.clone(), e.hoverAt.add(side.scale(40)).add(new Vector3(0, 6, 0)),
      e.hoverAt.add(out.scale(180)).add(side.scale(90)).add(new Vector3(0, 40, 0)),
      e.hoverAt.add(out.scale(560)).add(side.scale(160)).add(new Vector3(0, 120, 0))];
    e.state = "leaving";
    e.t = 0;
    e.duration = bezierLength(e.path) / 20;
  }

  // --- Maëlis, la Dernière Chanteuse --------------------------------------------------------------
  function sendSinger() {
    const crowd = o.crowd();
    if (singer || !crowd) return;
    const puppet = crowd.puppet("maelis-gardienne");
    if (!puppet) return;
    // Au cœur du village, sur un sol où l'on marche.
    let pos: Vector3 | undefined;
    for (let i = 0; i < 30 && !pos; i++) {
      const a = rand(0, Math.PI * 2), d = rand(4, 14);
      pos = crowd.nearestWalkable(new Vector3(o.center.x + Math.cos(a) * d, 0, o.center.z + Math.sin(a) * d));
    }
    pos ??= o.center.clone();
    const y = crowd.groundHeight(pos.x, pos.z);
    pos.y = y ?? o.islandTop;
    puppet.root.position.copyFrom(pos);
    puppet.root.rotation.y = Math.atan2(o.center.x - pos.x, o.center.z - pos.z) + Math.PI;
    puppet.root.scaling.setAll(0.01);
    puppet.play("attendre", 0.7);
    // Ses propres matériaux (copies) : une lueur de jade et d'or la distingue des villageois.
    const mats: StandardMaterial[] = [];
    puppet.root.getChildMeshes(false).forEach(m => {
      if (!m.material) return;
      const c = m.material.clone(`${m.material.name}-maelis`);
      if (!c) return;
      const em = c as unknown as { emissiveColor?: Color3 };
      if (em.emissiveColor) em.emissiveColor = new Color3(0.18, 0.42, 0.26);
      m.material = c;
      mats.push(c as StandardMaterial);
    });
    const tag = label(scene, "etiquette-maelis", "Maëlis", "la Dernière Chanteuse", "#7fe0a8", 7);
    tag.parent = puppet.root;
    tag.position.y = 3.6;
    singer = { puppet, tag, mats, pos, appear: 0, leaving: false, glow: 0 };
    o.fx.dust(pos, 1.5);
    for (let i = 0; i < 16; i++) {
      o.fx.puff({ pos: pos.add(new Vector3(rand(-1, 1), rand(0, 2), rand(-1, 1))), vel: new Vector3(rand(-2, 2), rand(1, 3), rand(-2, 2)),
        drag: 1.5, size: [0.4, 1.4], life: rand(1.2, 2.2), color: ["#d8ffb0", "#ffe08a"], additive: true, delay: rand(0, 0.5) });
    }
    o.onStatus("Une silhouette sort du bois sacré, entourée de lucioles : Maëlis, la Dernière Chanteuse.");
  }

  function updateSinger(dt: number) {
    const s = singer;
    if (!s) return;
    s.appear = Math.max(0, Math.min(1, s.appear + (s.leaving ? -dt / 1.2 : dt / 1.2)));
    s.puppet.root.scaling.setAll(Math.max(0.01, s.appear));
    s.glow -= dt;
    if (s.glow <= 0) {
      s.glow = 0.22;
      const a = rand(0, Math.PI * 2);
      o.fx.puff({ pos: s.pos.add(new Vector3(Math.cos(a) * 1.2, rand(0.3, 2.4), Math.sin(a) * 1.2)), vel: UP.scale(rand(0.3, 0.8)),
        size: [0.35, 0.15], life: rand(1.4, 2.4), color: ["#e6ffb8", "#7fe0c8"], additive: true });
    }
    if (s.leaving && s.appear <= 0) {
      disposeLabel(s.tag);
      s.mats.forEach(m => m.dispose());
      s.puppet.dispose();
      singer = undefined;
    }
  }

  // --- Transformation au Serment ---------------------------------------------------------------
  function transform(next: Voie) {
    o.ambiance?.setVoie(next);
    o.sfx.voieAmbience(next);
    if (next === "aucune") return;
    o.sfx.oath(next);
    const list = o.buildings();
    list.forEach(({ node }, i) => {
      const base = node.position;
      for (let k = 0; k < 10; k++) {
        const delay = i * 0.25 + k * 0.12;
        const pos = base.add(new Vector3(rand(-3, 3), rand(0.5, 3), rand(-3, 3)));
        if (next === "sceau") {
          o.fx.puff({ pos, vel: UP.scale(rand(2, 4)), lift: 0.8, drag: 0.6, size: [1.5, 5], life: rand(2, 3.4), color: ["#2a2026", "#6d5a66"], alpha: 0.6, delay });
          if (k % 3 === 0) o.fx.puff({ pos, vel: new Vector3(rand(-3, 3), rand(3, 7), rand(-3, 3)), drag: 1, size: [0.4, 0.2], life: 1.2, color: ["#ff7a3a", "#a01040"], additive: true, delay });
        } else {
          o.fx.puff({ pos, vel: new Vector3(rand(-1.5, 1.5), rand(2, 4), rand(-1.5, 1.5)), drag: 1.2, size: [0.5, 1.8], life: rand(1.6, 2.6), color: ["#e8ffb0", "#ffd27a"], additive: true, delay });
          if (k % 2 === 0) o.fx.puff({ pos, vel: new Vector3(rand(-2, 2), rand(1, 2), rand(-2, 2)), drag: 0.8, size: [0.3, 0.6], life: 2.4, color: ["#ffb8e0", "#b8ffd8"], additive: true, delay: delay + 0.3 });
        }
      }
    });
    if (next === "sceau") {
      o.onStatus("Serment prêté. Le Sceau pourpre flotte sur ton île : les ateliers s'allument, la fumée monte.");
      timers.push(window.setTimeout(() => {
        o.sfx.roar(undefined, 1.5);
        o.onStatus("Au loin, une créature blessée fuit l'île en lançant un cri d'alerte. Maëlis ne reviendra pas.");
      }, 9000));
    } else {
      o.onStatus("Le Pacte est renoué. La Sève d'Aube s'éveille sous les racines, les lucioles reviennent.");
      timers.push(window.setTimeout(() => o.onStatus("La Voix du Sceau s'éloigne : « La Secte n'oublie jamais un refus. »"), 9000));
    }
  }

  // --- Réaction aux changements d'état ------------------------------------------------------------
  const unsubscribe = voies.subscribe(() => {
    const s = voies.state;
    if (s.voie !== voie) { const prev = voie; voie = s.voie; if (prev === "aucune" || s.voie === "aucune") transform(s.voie); else { o.ambiance?.setVoie(s.voie); o.sfx.voieAmbience(s.voie); } }
    if (s.visitors !== visitors) {
      visitors = s.visitors;
      if (visitors === "arrivent") { void sendEnvoy(); sendSinger(); }
      if (visitors === "partent") { leaveEnvoy(); if (singer) singer.leaving = true; }
      if (visitors === "absents") { if (envoy) { disposeLabel(envoy.tag); envoy.root.dispose(); } envoy = undefined; if (singer) singer.leaving = true; }
    }
  });
  if (visitors === "arrivent") { void sendEnvoy(); timers.push(window.setTimeout(sendSinger, 1500)); }

  const obs = scene.onBeforeRenderObservable.add(() => {
    const t0 = performance.now();
    const dt = Math.min(0.1, o.engine.getDeltaTime() / 1000);
    updateEnvoy(dt);
    updateSinger(dt);
    const s = voies.state;
    // Arrivée terminée (navire au port, ou sans navire si son modèle manque) : la scène s'ouvre.
    if (s.visitors === "arrivent" && (!singer || singer.appear >= 1) && (envoy?.state === "hovering" || (shipFailed && !envoy))) {
      if (!singer) sendSinger();
      if (singer) voies.visitorsArrived();
    }
    if (s.visitors === "partent" && !envoy && !singer) voies.visitorsGone();

    // Effets de la Voie.
    if (s.voie === "sceau") {
      // Fumée des ateliers : plus la Souillure monte, plus il y a de panaches.
      smokeClock -= dt;
      if (smokeClock <= 0) {
        smokeClock = 1.6 - Math.min(1.2, s.souillure / 80);
        const works = o.buildings().filter(b => b.kind === "ferme" || b.kind === "mine-de-cristal" || b.kind === "caserne" || b.kind === "hotel-de-ville");
        const b = works[Math.floor(Math.random() * works.length)];
        if (b) {
          const top = b.node.getHierarchyBoundingVectors(true).max.y;
          o.fx.puff({ pos: new Vector3(b.node.position.x + rand(-1, 1), top + 0.5, b.node.position.z + rand(-1, 1)), vel: new Vector3(rand(0.3, 1), rand(2, 3), rand(-0.3, 0.3)),
            lift: 0.4, drag: 0.3, size: [1.2, 4.5], life: rand(3, 4.5), color: ["#3a2e34", "#8a7f86"], alpha: 0.35 + s.souillure / 300 });
        }
      }
    }
    // Extracteurs d'élixir (toutes les Voies) : le balancier de la pompe oscille, bulles roses au sommet.
    pumpTime += dt;
    for (const b of o.buildings()) {
      if (b.kind !== "extracteur") continue;
      let arm = pumps.get(b.node);
      if (arm === undefined) {
        arm = b.node.getChildTransformNodes(false).find(n => /BALANCIER$/.test(n.name)) ?? null;
        if (arm) arm.rotationQuaternion = null;
        pumps.set(b.node, arm);
      }
      if (arm) arm.rotation.z = Math.sin(pumpTime * 2.2 + b.node.position.x) * 0.22;
    }
    bubbleClock -= dt;
    if (bubbleClock <= 0) {
      bubbleClock = 0.5;
      for (const b of o.buildings()) {
        if (b.kind !== "extracteur") continue;
        const p = spotsOf(b.node, /ELIXIR$/)[0];
        o.fx.puff({ pos: p.add(new Vector3(rand(-0.2, 0.2), 0, rand(-0.2, 0.2))), vel: new Vector3(rand(-0.3, 0.3), rand(1, 1.8), rand(-0.3, 0.3)),
          size: [0.35, 0.1], life: rand(1.2, 1.8), color: ["#ffb8ec", "#e43fb0"], additive: true });
      }
    }
    // Bâtiments des Voies : fumée pourpre des cheminées de la Fonderie, lueurs d'or au bassin de l'Arbre.
    workClock -= dt;
    if (workClock <= 0) {
      workClock = 0.3;
      for (const b of o.buildings()) {
        if (b.kind !== "fonderie-ether" && b.kind !== "arbre-sanctuaire") continue;
        const spots = spotsOf(b.node, b.kind === "fonderie-ether" ? /FUMEE_\d$/ : /SEVE$/);
        const p = spots[Math.floor(Math.random() * spots.length)];
        if (!p) continue;
        if (b.kind === "fonderie-ether") {
          o.fx.puff({ pos: p.add(new Vector3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3))), vel: new Vector3(rand(0.2, 0.8), rand(2.5, 3.5), rand(-0.3, 0.3)),
            lift: 0.5, drag: 0.3, size: [0.9, 3.6], life: rand(2.4, 3.4), color: ["#4a1832", "#7a6a74"], alpha: 0.5 });
          if (Math.random() < 0.4) o.fx.puff({ pos: p, vel: new Vector3(rand(-1, 1), rand(3, 5), rand(-1, 1)), drag: 1, size: [0.3, 0.1], life: 1, color: ["#ff6aa0", "#a01040"], additive: true });
        } else {
          o.fx.puff({ pos: p.add(new Vector3(rand(-1, 1), 0, rand(-1, 1))), vel: new Vector3(rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3)),
            size: [0.35, 0.15], life: rand(1.6, 2.6), color: ["#ffe08a", "#9ff0b8"], additive: true });
        }
      }
    }
    // Dragonnerie selon la Voie : braises et fumée sombre de la Fosse, lucioles d'or du Sanctuaire.
    pitClock -= dt;
    if (pitClock <= 0 && s.voie !== "aucune") {
      pitClock = 0.45;
      for (const b of o.buildings()) {
        if (b.kind !== "dragonnerie") continue;
        const p = b.node.position.add(new Vector3(rand(-3.5, 3.5), rand(0.5, 2), rand(-3.5, 3.5)));
        if (s.voie === "sceau") {
          o.fx.puff({ pos: p, vel: new Vector3(rand(-0.5, 0.5), rand(1.5, 3), rand(-0.5, 0.5)), lift: 0.4, drag: 0.4, size: [0.8, 3], life: rand(2, 3), color: ["#2a1a1e", "#5a4a50"], alpha: 0.45 });
          if (Math.random() < 0.6) o.fx.puff({ pos: p, vel: new Vector3(rand(-1, 1), rand(2, 4), rand(-1, 1)), drag: 1, size: [0.25, 0.08], life: 1.1, color: ["#ff8a3a", "#a01a10"], additive: true });
        } else {
          o.fx.puff({ pos: p.add(new Vector3(0, rand(1, 4), 0)), vel: new Vector3(rand(-0.6, 0.6), rand(0.3, 0.9), rand(-0.6, 0.6)), size: [0.3, 0.12], life: rand(2, 3), color: ["#fff0a0", "#a8f0c0"], additive: true });
        }
      }
    }
    if (s.voie === "pacte" && o.raiding()) {
      // La Sève d'Aube soigne les bâtiments pendant le raid.
      o.heal(dt * VOIES.regenDuringRaid * voies.regenFactor());
      pollenClock -= dt;
      if (pollenClock <= 0) {
        pollenClock = 0.4;
        const list = o.buildings().filter(b => b.kind !== "port");
        const b = list[Math.floor(Math.random() * list.length)];
        if (b) o.fx.puff({ pos: b.node.position.add(new Vector3(rand(-2, 2), rand(1, 4), rand(-2, 2))), vel: UP.scale(rand(1, 2)),
          size: [0.5, 1.6], life: 1.4, color: ["#c8ffb0", "#7fe0a0"], additive: true });
      }
    }

    // Une fois par seconde : jauges, ressources, événements, arrivées.
    tickClock += dt;
    if (tickClock >= 1) {
      tintVoieBuildings();
      const list = o.buildings();
      const count = (k: string) => list.filter(b => b.kind === k).length;
      // La Fonderie raffine les cristaux : 1 cristal par seconde et par Fonderie, sinon elle s'arrête.
      const foundries = s.voie === "sceau" ? count("fonderie-ether") : 0;
      const starved = foundries > 0 && !!o.pay({ cristaux: Math.max(1, Math.round(foundries * VOIES.foundryCrystalsPerSecond * tickClock)) });
      const { notes, punitive } = voies.tick(tickClock, {
        level: voies.level, raiding: o.raiding(),
        producers: count("ferme") + count("mine-de-cristal") + count("port") + count("caserne"),
        mines: count("mine-de-cristal"), farms: count("ferme"), adultDragons: o.adultDragons(),
        foundries: starved ? 0 : foundries, starved, trees: s.voie === "pacte" ? count("arbre-sanctuaire") : 0,
      });
      tickClock = 0;
      notes.forEach(n => o.onStatus(n));
      if (s.voie === "sceau") o.ambiance?.setTaint(voies.state.souillure);
      if (punitive && !o.raiding()) {
        if (o.canRaid()) {
          o.onStatus("La Secte X n'oublie jamais un refus : raid punitif !");
          o.raidNow();
        } else o.onStatus("Un navire noir passe au loin et observe ton île sans défense. La Secte X reviendra.");
      }
    }
    const spent = performance.now() - t0;
    frames++;
    costAvg += (spent - costAvg) / Math.min(frames, 120);
  });

  return {
    /** Coût moyen du module par image (ms). */
    cost: () => Math.round(costAvg * 1000) / 1000,
    dispose() {
      unsubscribe();
      voiesHooks.healAll = undefined;
      scene.onBeforeRenderObservable.remove(obs);
      timers.forEach(t => window.clearTimeout(t));
      o.sfx.voieAmbience(undefined);
      if (envoy) { disposeLabel(envoy.tag); envoy.root.dispose(); }
      if (singer) { disposeLabel(singer.tag); singer.mats.forEach(m => m.dispose()); singer.puppet.dispose(); }
    },
  };
}
