// Villageois qui se promènent sur l'île : marche, pauses, visites des bâtiments.
// Le modèle n'a pas encore de squelette : la marche est simulée (rebond, balancement).
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { Ray } from "@babylonjs/core/Culling/ray";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

export interface Circle { x: number; z: number; r: number }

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
  /** Bâtiments à contourner. */
  obstacles: () => Circle[];
  shadows?: ShadowGenerator;
}

interface Villager {
  root: TransformNode;
  body: TransformNode;
  pos: Vector3;
  heading: number;
  speed: number;
  phase: number;
  dest?: Vector3;
  wait: number;
  stuck: number;
}

const CELL = 1; // mètre : finesse du relevé de hauteur
const MAX_STEP = 0.9; // dénivelé maximum accepté pour un pas de 1 m (évite les pics rocheux)

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class VillagerCrowd {
  private template?: AssetContainer;
  private readonly villagers: Villager[] = [];
  private readonly heights = new Map<string, number | null>();
  private readonly ray = new Ray(Vector3.Zero(), new Vector3(0, -1, 0), 400);
  private readonly scene: Scene;
  private readonly opts: CrowdOptions;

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

  /** Hauteur du sol praticable en (x, z), ou null si c'est de l'eau, du vide ou un pic. */
  groundHeight(x: number, z: number): number | null {
    const key = `${Math.round(x / CELL)},${Math.round(z / CELL)}`;
    if (this.heights.has(key)) return this.heights.get(key)!;
    this.ray.origin.set(Math.round(x / CELL) * CELL, 150, Math.round(z / CELL) * CELL);
    let h: number | null = null;
    const ground = this.ray.intersectsMeshes(this.opts.ground, false)[0];
    if (ground?.hit && ground.pickedPoint && Math.abs(ground.pickedPoint.y) < 3) {
      const n = ground.getNormal(true);
      const water = this.ray.intersectsMeshes(this.opts.water, false)[0];
      if ((!n || n.y > 0.8) && !(water?.hit && water.pickedPoint && water.pickedPoint.y > ground.pickedPoint.y - 0.3)) {
        h = ground.pickedPoint.y;
      }
    }
    this.heights.set(key, h);
    return h;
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
      if (this.insideObstacle(x, z, 0.5)) continue;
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
          const y = this.groundHeight(x, z);
          if (y !== null && !this.insideObstacle(x, z, 0.5)) spot = new Vector3(x, y, z);
        }
      }
      spot ??= this.randomSpot();
      if (!spot) continue;
      const name = `villageois-${this.villagers.length + 1}`;
      const root = new TransformNode(name, this.scene);
      const body = new TransformNode(`${name}-corps`, this.scene);
      body.parent = root;
      const inst = this.template.instantiateModelsToScene(nm => `${name}-${nm}`, false);
      inst.rootNodes.forEach(r => { r.parent = body; });
      const scale = rand(0.92, 1.06); // petites différences de taille
      body.scaling.setAll(scale);
      root.getChildMeshes(false).forEach(m => {
        m.isPickable = false;
        this.opts.shadows?.addShadowCaster(m);
      });
      root.position.copyFrom(spot);
      const heading = rand(0, Math.PI * 2);
      root.rotation.y = heading;
      this.villagers.push({ root, body, pos: spot.clone(), heading, speed: rand(1.1, 1.7), phase: rand(0, 6), wait: rand(0, 3), stuck: 0 });
    }
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    for (const v of this.villagers) {
      if (v.wait > 0) {
        v.wait -= dt;
        // Au repos : se redresse doucement.
        v.body.position.y *= 0.85;
        v.body.rotation.z *= 0.85;
        v.body.rotation.x *= 0.85;
        continue;
      }
      if (!v.dest) {
        v.dest = this.randomSpot();
        if (!v.dest) { v.wait = 1; continue; }
      }
      const dx = v.dest.x - v.pos.x, dz = v.dest.z - v.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6) {
        v.dest = undefined;
        v.wait = rand(1.5, 6); // fait une pause, regarde autour
        continue;
      }
      let dirX = dx / dist, dirZ = dz / dist;
      // Contourner les bâtiments : glisser le long du bord.
      const ahead = this.insideObstacle(v.pos.x + dirX * 2, v.pos.z + dirZ * 2, 0.4);
      if (ahead) {
        const ox = v.pos.x - ahead.x, oz = v.pos.z - ahead.z;
        const ol = Math.hypot(ox, oz) || 1;
        const side = ox * dirZ - oz * dirX > 0 ? 1 : -1;
        dirX = (-oz / ol) * side + (ox / ol) * 0.3;
        dirZ = (ox / ol) * side + (oz / ol) * 0.3;
        const l = Math.hypot(dirX, dirZ);
        dirX /= l; dirZ /= l;
      }
      const step = v.speed * dt;
      const nx = v.pos.x + dirX * step, nz = v.pos.z + dirZ * step;
      const ny = this.groundHeight(nx, nz);
      if (ny === null || Math.abs(ny - v.pos.y) > MAX_STEP * Math.max(step, CELL) || this.insideObstacle(nx, nz)) {
        // Rivière, pic ou mur : on change d'idée.
        if (++v.stuck > 3) { v.dest = undefined; v.stuck = 0; v.wait = rand(0.3, 1.2); }
        continue;
      }
      v.stuck = 0;
      v.pos.set(nx, v.pos.y + (ny - v.pos.y) * Math.min(1, dt * 8), nz);
      // Face du modèle : -Z dans Babylon.
      const target = Math.atan2(-dirX, -dirZ);
      let delta = target - v.heading;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      v.heading += delta * Math.min(1, dt * 6);
      v.root.position.copyFrom(v.pos);
      v.root.rotation.y = v.heading;
      // Pas simulés : petit rebond, balancement et buste penché vers l'avant.
      v.phase += dt * v.speed * 5.2;
      v.body.position.y = Math.abs(Math.sin(v.phase)) * 0.07;
      v.body.rotation.z = Math.sin(v.phase) * 0.06;
      v.body.rotation.x = -0.05;
    }
  }

  dispose() {
    this.villagers.splice(0).forEach(v => v.root.dispose());
    this.template?.dispose();
  }
}
