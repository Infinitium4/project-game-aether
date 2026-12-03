// Effets visuels des défenses : flamme de bouche, fumée, étincelles, explosions, traînée du
// boulet. Petites « bouffées » (plans toujours face caméra) recyclées dans une réserve, sans
// système de particules ni texture externe : la texture ronde et douce est dessinée au démarrage.
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

export interface PuffOptions {
  pos: Vector3;
  vel?: Vector3;
  /** Taille au début et à la fin (m). */
  size: [number, number];
  life: number;
  /** Couleur au début et à la fin (hex). */
  color: [string, string];
  alpha?: number;
  /** Mélange additif : flammes et étincelles (brille), sinon fumée. */
  additive?: boolean;
  /** Freinage par seconde (0 = aucun). */
  drag?: number;
  /** Accélération verticale (m/s², négatif = retombe, positif = monte). */
  lift?: number;
  delay?: number;
}

interface Puff {
  mesh: Mesh;
  mat: StandardMaterial;
  busy: boolean;
  t: number;
  o: Required<Omit<PuffOptions, "pos" | "vel" | "color">> & { c0: Color3; c1: Color3 };
  vel: Vector3;
  spin: number;
}

const POOL = 260;
const BUDGET = 140;
const UP = new Vector3(0, 1, 0);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function jitter(v: Vector3, s: number) {
  return new Vector3(v.x + rnd(-s, s), v.y + rnd(-s, s), v.z + rnd(-s, s));
}

export class DefenseFx {
  private readonly puffs: Puff[] = [];
  private readonly texture: DynamicTexture;
  /** Bouffées en cours : au-delà de BUDGET, on en saute une partie (gros raid = moins de surdessin). */
  private busy = 0;

  constructor(private readonly scene: Scene) {
    // Disque blanc au bord très doux (sert de masque alpha à toutes les bouffées).
    const tex = new DynamicTexture("fx-bouffee", { width: 64, height: 64 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.45, "rgba(255,255,255,0.75)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.update();
    tex.hasAlpha = true;
    this.texture = tex;
  }

  private take(): Puff | undefined {
    let p = this.puffs.find(x => !x.busy);
    if (!p && this.puffs.length < POOL) {
      const mesh = CreatePlane(`fx-${this.puffs.length}`, { size: 1 }, this.scene);
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      mesh.isPickable = false;
      const mat = new StandardMaterial(`fx-mat-${this.puffs.length}`, this.scene);
      mat.diffuseTexture = this.texture;
      mat.opacityTexture = this.texture;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mesh.material = mat;
      p = { mesh, mat, busy: false, t: 0, vel: new Vector3(), spin: 0, o: undefined as unknown as Puff["o"] };
      this.puffs.push(p);
    }
    return p;
  }

  puff(opt: PuffOptions) {
    if (this.busy > BUDGET && Math.random() < (this.busy - BUDGET) / (POOL - BUDGET)) return;
    const p = this.take();
    if (!p) return;
    p.busy = true;
    this.busy++;
    p.t = -(opt.delay ?? 0);
    p.vel.copyFrom(opt.vel ?? Vector3.Zero());
    p.spin = rnd(-1.5, 1.5);
    p.o = {
      size: opt.size, life: opt.life, alpha: opt.alpha ?? 1, additive: !!opt.additive, drag: opt.drag ?? 0,
      lift: opt.lift ?? 0, delay: opt.delay ?? 0,
      c0: Color3.FromHexString(opt.color[0]), c1: Color3.FromHexString(opt.color[1]),
    };
    p.mesh.position.copyFrom(opt.pos);
    p.mat.alphaMode = p.o.additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    p.mesh.renderingGroupId = 1;
    p.mesh.setEnabled(p.t >= 0);
    p.mesh.scaling.setAll(opt.size[0]);
    p.mat.emissiveColor.copyFrom(p.o.c0);
    p.mat.alpha = 0;
  }

  update(dt: number) {
    for (const p of this.puffs) {
      if (!p.busy) continue;
      p.t += dt;
      if (p.t < 0) continue;
      if (!p.mesh.isEnabled()) p.mesh.setEnabled(true);
      const k = p.t / p.o.life;
      if (k >= 1) { p.busy = false; this.busy--; p.mesh.setEnabled(false); continue; }
      if (p.o.drag) p.vel.scaleInPlace(Math.max(0, 1 - p.o.drag * dt));
      p.vel.y += p.o.lift * dt;
      p.mesh.position.addInPlace(p.vel.scale(dt));
      const e = 1 - (1 - k) * (1 - k); // grossit vite puis ralentit
      p.mesh.scaling.setAll(p.o.size[0] + (p.o.size[1] - p.o.size[0]) * e);
      Color3.LerpToRef(p.o.c0, p.o.c1, Math.min(1, k * 1.6), p.mat.emissiveColor);
      p.mat.diffuseColor.copyFrom(p.mat.emissiveColor);
      // Apparition très rapide, disparition douce
      p.mat.alpha = p.o.alpha * Math.min(1, k * 12) * Math.pow(1 - k, 1.3);
      p.mesh.rotation.z += p.spin * dt;
    }
  }

  /** Coup de canon : éclair, langue de feu, gros nuage de fumée qui roule, étincelles. */
  muzzleBlast(pos: Vector3, dir: Vector3) {
    const d = dir.normalizeToNew();
    // Éclair blanc-jaune (très bref)
    this.puff({ pos: pos.add(d.scale(0.8)), size: [2.6, 4.2], life: 0.12, color: ["#fff6d0", "#ffb040"], additive: true });
    // Langue de feu
    for (let i = 0; i < 7; i++) {
      this.puff({ pos: pos.add(d.scale(0.3 + i * 0.35)), vel: d.scale(rnd(10, 22)), drag: 6,
        size: [rnd(0.8, 1.4), rnd(1.6, 2.4)], life: rnd(0.14, 0.26), color: ["#ffe7a0", "#ff6a1a"], additive: true });
    }
    // Fumée : grosse bouffée qui part devant, freine, s'élargit et monte doucement
    for (let i = 0; i < 16; i++) {
      const v = jitter(d.scale(rnd(4, 16)), 2.2);
      this.puff({ pos: jitter(pos.add(d.scale(rnd(0.5, 1.5))), 0.3), vel: v, drag: 2.2, lift: rnd(0.6, 1.4),
        size: [rnd(0.9, 1.6), rnd(4, 6.5)], life: rnd(2.2, 3.6), color: ["#d8d3c8", "#f4f2ee"], alpha: rnd(0.55, 0.8),
        delay: rnd(0, 0.06) });
    }
    // Fumée qui sort aussi de la culasse (vers l'arrière)
    for (let i = 0; i < 4; i++) {
      this.puff({ pos: jitter(pos.subtract(d.scale(4.2)), 0.3), vel: jitter(d.scale(-2), 1).add(UP.scale(1.5)), drag: 1.5, lift: 0.5,
        size: [0.6, 2.4], life: rnd(1.4, 2), color: ["#cfc9bd", "#efece6"], alpha: 0.45, delay: 0.05 });
    }
    // Étincelles qui retombent
    for (let i = 0; i < 14; i++) {
      this.puff({ pos, vel: jitter(d.scale(rnd(12, 26)), 6), drag: 1.2, lift: -18,
        size: [0.22, 0.08], life: rnd(0.35, 0.8), color: ["#fff2b0", "#ff7a20"], additive: true });
    }
  }

  /** Poussière soulevée autour du socle par le souffle. */
  dust(center: Vector3, radius: number) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rnd(-0.2, 0.2);
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a));
      this.puff({ pos: center.add(dir.scale(radius)).add(UP.scale(0.4)), vel: dir.scale(rnd(3, 6)).add(UP.scale(rnd(0.5, 1.5))),
        drag: 2, size: [1, 2.6], life: rnd(0.9, 1.4), color: ["#d9c79b", "#efe6cf"], alpha: 0.4, delay: rnd(0, 0.05) });
    }
  }

  /** Traînée du boulet en vol. */
  trail(pos: Vector3) {
    this.puff({ pos: jitter(pos, 0.1), vel: jitter(Vector3.Zero(), 0.4), size: [0.45, 1.3], life: 0.7, color: ["#e9e4da", "#f6f4f0"], alpha: 0.35, lift: 0.4 });
    if (Math.random() < 0.5) this.puff({ pos, size: [0.5, 0.2], life: 0.12, color: ["#ffd27a", "#ff8a3a"], additive: true });
  }

  /** Explosion à l'impact : boule de feu, fumée noire qui monte, éclats. */
  explosion(pos: Vector3, big = false) {
    const s = big ? 1.8 : 1;
    this.puff({ pos, size: [3 * s, 7 * s], life: 0.18, color: ["#fff4c8", "#ff9a30"], additive: true });
    for (let i = 0; i < (big ? 18 : 10); i++) {
      this.puff({ pos: jitter(pos, 0.6 * s), vel: jitter(Vector3.Zero(), 9 * s), drag: 4,
        size: [rnd(1, 2) * s, rnd(2.5, 4) * s], life: rnd(0.35, 0.7), color: ["#ffd070", "#c2381a"], additive: true, delay: rnd(0, 0.08) });
    }
    for (let i = 0; i < (big ? 22 : 12); i++) {
      this.puff({ pos: jitter(pos, 1 * s), vel: jitter(UP.scale(rnd(2, 5) * s), 3 * s), drag: 1.6, lift: rnd(0.5, 1.5),
        size: [rnd(1.2, 2) * s, rnd(4, 7) * s], life: rnd(2, 3.8), color: ["#3a3236", "#8d8790"], alpha: rnd(0.5, 0.75), delay: rnd(0.05, 0.25) });
    }
    for (let i = 0; i < (big ? 26 : 14); i++) {
      this.puff({ pos, vel: jitter(UP.scale(rnd(4, 10)), 12 * s), drag: 0.6, lift: -22,
        size: [0.35, 0.2], life: rnd(0.6, 1.3), color: ["#ffcf6a", "#6b3a20"], additive: i % 2 === 0 });
    }
  }

  /** Fumée et flammes d'un navire touché (appelé chaque image tant qu'il brûle). */
  burning(pos: Vector3, heavy: boolean) {
    if (Math.random() < (heavy ? 0.9 : 0.35)) {
      this.puff({ pos: jitter(pos, 1.5), vel: UP.scale(rnd(2, 4)), lift: 1, drag: 0.5,
        size: [1.4, heavy ? 6 : 4], life: rnd(1.6, 2.8), color: ["#2c2428", "#7d777f"], alpha: 0.6 });
    }
    if (Math.random() < (heavy ? 0.8 : 0.3)) {
      this.puff({ pos: jitter(pos, 1.2), vel: UP.scale(rnd(1, 3)), size: [1.2, 0.4], life: rnd(0.3, 0.5),
        color: ["#ffd070", "#ff4a10"], additive: true });
    }
  }

  /** Traînée lumineuse du carreau de baliste (cristal turquoise). */
  arrowTrail(pos: Vector3) {
    this.puff({ pos, size: [0.5, 0.1], life: 0.28, color: ["#bff8ff", "#2fb7c4"], additive: true, alpha: 0.9 });
    if (Math.random() < 0.35) this.puff({ pos: jitter(pos, 0.05), vel: jitter(Vector3.Zero(), 0.3), size: [0.25, 0.6], life: 0.45, color: ["#e6f6f2", "#f6f4f0"], alpha: 0.25 });
  }

  /** Départ du carreau : petit éclat turquoise et poussière de bois. */
  bowRelease(pos: Vector3, dir: Vector3) {
    const d = dir.normalizeToNew();
    this.puff({ pos: pos.add(d.scale(0.4)), size: [0.9, 1.6], life: 0.12, color: ["#e8ffff", "#42c9d0"], additive: true });
    for (let i = 0; i < 5; i++) {
      this.puff({ pos, vel: jitter(d.scale(rnd(3, 6)), 1.5), drag: 3, lift: 0.3, size: [0.3, 0.9], life: rnd(0.4, 0.7),
        color: ["#d9cfb8", "#efe9dc"], alpha: 0.35 });
    }
  }

  /** Carreau qui touche : éclats de bois et étincelles de cristal. */
  arrowHit(pos: Vector3) {
    this.puff({ pos, size: [1.2, 2.4], life: 0.14, color: ["#e8ffff", "#42c9d0"], additive: true });
    for (let i = 0; i < 8; i++) {
      this.puff({ pos, vel: jitter(UP.scale(rnd(2, 5)), 6), drag: 0.8, lift: -18, size: [0.22, 0.12], life: rnd(0.4, 0.8),
        color: i % 2 ? ["#9a7455", "#5a3a2a"] : ["#bff8ff", "#2fb7c4"], additive: i % 2 === 0 });
    }
    this.puff({ pos: jitter(pos, 0.3), vel: UP.scale(1.5), drag: 1, size: [0.8, 2.2], life: 1.1, color: ["#bdb6ad", "#ece8e2"], alpha: 0.35 });
  }

  /** Départ du mortier : flamme vers le haut, énorme anneau de fumée, onde de poussière au sol. */
  mortarBlast(pos: Vector3, dir: Vector3, base: Vector3) {
    const d = dir.normalizeToNew();
    this.puff({ pos: pos.add(d.scale(0.6)), size: [3.2, 5.5], life: 0.14, color: ["#fff6d0", "#ffb040"], additive: true });
    for (let i = 0; i < 8; i++) {
      this.puff({ pos: pos.add(d.scale(0.3 + i * 0.4)), vel: d.scale(rnd(14, 26)), drag: 6,
        size: [rnd(1, 1.6), rnd(2, 3)], life: rnd(0.15, 0.3), color: ["#ffe7a0", "#ff6a1a"], additive: true });
    }
    // Colonne de fumée épaisse qui monte
    for (let i = 0; i < 20; i++) {
      this.puff({ pos: jitter(pos.add(d.scale(rnd(0.5, 3))), 0.6), vel: jitter(d.scale(rnd(5, 14)), 2.5), drag: 2, lift: rnd(0.8, 1.6),
        size: [rnd(1.2, 2), rnd(5, 8)], life: rnd(2.6, 4.2), color: ["#d2ccc0", "#f2f0ec"], alpha: rnd(0.55, 0.8), delay: rnd(0, 0.08) });
    }
    // Anneau de poussière soufflée tout autour de la fosse
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = new Vector3(Math.cos(a), 0, Math.sin(a));
      this.puff({ pos: base.add(r.scale(3.2)).add(UP.scale(0.6)), vel: r.scale(rnd(5, 9)).add(UP.scale(rnd(0.5, 1.2))), drag: 2.4,
        size: [1.2, 3.2], life: rnd(1, 1.6), color: ["#d9c79b", "#efe6cf"], alpha: 0.45, delay: rnd(0, 0.05) });
    }
  }

  /** Traînée de l'obus : fumée grasse + braise turquoise. */
  shellTrail(pos: Vector3) {
    this.puff({ pos: jitter(pos, 0.15), vel: jitter(Vector3.Zero(), 0.5), size: [0.8, 2.4], life: 1.2, color: ["#cfc8bc", "#f2efe9"], alpha: 0.45, lift: 0.5 });
    this.puff({ pos, size: [1.1, 0.3], life: 0.18, color: ["#bff8ff", "#2fb7c4"], additive: true });
  }

  /** Explosion d'obus : boule de feu turquoise et or, onde de choc horizontale de rayon r. */
  shellBlast(pos: Vector3, r: number) {
    this.explosion(pos, true);
    this.puff({ pos, size: [4, r * 1.4], life: 0.35, color: ["#e8ffff", "#42c9d0"], additive: true, alpha: 0.8 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const dir = new Vector3(Math.cos(a), rnd(-0.1, 0.15), Math.sin(a));
      this.puff({ pos, vel: dir.scale(r * 2.4), drag: 3.5, size: [1.4, 3.6], life: rnd(0.5, 0.8),
        color: ["#fff1c0", "#8d8790"], alpha: 0.55, additive: i % 3 === 0 });
    }
  }

  // --- Raid : canons des navires pirates ------------------------------------------------------------
  /** Bordée pirate : flamme rouge orangé, fumée sombre et soufrée de la Secte X. */
  pirateMuzzle(pos: Vector3, dir: Vector3) {
    const d = dir.normalizeToNew();
    this.puff({ pos: pos.add(d.scale(0.6)), size: [2.2, 3.6], life: 0.12, color: ["#fff0c0", "#ff5a2a"], additive: true });
    for (let i = 0; i < 5; i++) {
      this.puff({ pos: pos.add(d.scale(0.3 + i * 0.3)), vel: d.scale(rnd(10, 20)), drag: 6,
        size: [rnd(0.7, 1.2), rnd(1.4, 2.2)], life: rnd(0.14, 0.24), color: ["#ffc070", "#d0302a"], additive: true });
    }
    for (let i = 0; i < 9; i++) {
      this.puff({ pos: jitter(pos.add(d.scale(rnd(0.5, 1.5))), 0.3), vel: jitter(d.scale(rnd(4, 12)), 2), drag: 2.2, lift: rnd(0.6, 1.2),
        size: [rnd(0.8, 1.4), rnd(3.5, 5.5)], life: rnd(1.8, 3), color: ["#6a5a66", "#b9b0b8"], alpha: rnd(0.5, 0.7), delay: rnd(0, 0.05) });
    }
    for (let i = 0; i < 6; i++) {
      this.puff({ pos, vel: jitter(d.scale(rnd(10, 22)), 5), drag: 1.2, lift: -18,
        size: [0.2, 0.08], life: rnd(0.3, 0.7), color: ["#ffd090", "#ff3a20"], additive: true });
    }
  }

  /** Traînée du boulet pirate : braises rouges et fumée violacée. */
  pirateTrail(pos: Vector3) {
    this.puff({ pos: jitter(pos, 0.1), vel: jitter(Vector3.Zero(), 0.4), size: [0.5, 1.4], life: 0.6, color: ["#7a5a78", "#c9bfc8"], alpha: 0.4, lift: 0.4 });
    this.puff({ pos, size: [0.6, 0.2], life: 0.14, color: ["#ffb070", "#ff3a3a"], additive: true });
  }

  /** Éclats de bois et de pierre projetés par un boulet qui touche un bâtiment. */
  debris(pos: Vector3) {
    for (let i = 0; i < 12; i++) {
      this.puff({ pos: jitter(pos, 0.5), vel: jitter(UP.scale(rnd(5, 11)), 7), drag: 0.4, lift: -24,
        size: [rnd(0.25, 0.5), rnd(0.2, 0.35)], life: rnd(0.8, 1.4), color: i % 3 ? ["#6b4a2c", "#3a2a1c"] : ["#a9a196", "#6f6a62"] });
    }
    for (let i = 0; i < 5; i++) {
      this.puff({ pos: jitter(pos, 1), vel: jitter(UP.scale(1.5), 2), drag: 1.5, lift: 0.3,
        size: [1.2, 3.8], life: rnd(1.2, 2), color: ["#c9b48c", "#e8dfcc"], alpha: 0.45, delay: rnd(0, 0.1) });
    }
  }

  // --- Chantiers -----------------------------------------------------------------------------
  /** Pose d'un chantier : anneau de poussière au sol et nuage qui monte. */
  buildStart(center: Vector3, radius: number) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rnd(-0.15, 0.15);
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a));
      this.puff({ pos: center.add(dir.scale(radius * 0.8)).add(UP.scale(0.5)), vel: dir.scale(rnd(4, 8)).add(UP.scale(rnd(0.5, 2))),
        drag: 2.2, size: [1.4, 3.6], life: rnd(1.1, 1.7), color: ["#d9c79b", "#f1e9d6"], alpha: 0.5, delay: rnd(0, 0.08) });
    }
    for (let i = 0; i < 6; i++) {
      this.puff({ pos: jitter(center, radius * 0.4).add(UP.scale(1)), vel: jitter(UP.scale(3), 1.5), drag: 1.2, lift: 0.5,
        size: [2, 5], life: rnd(1.4, 2.2), color: ["#cbb88f", "#efe8d8"], alpha: 0.35, delay: rnd(0.05, 0.3) });
    }
  }

  /** Pendant le chantier : petites bouffées de poussière et copeaux, ici ou là. */
  buildWork(center: Vector3, radius: number) {
    const p = center.add(new Vector3(rnd(-radius, radius) * 0.7, rnd(0.5, 3), rnd(-radius, radius) * 0.7));
    this.puff({ pos: p, vel: jitter(UP.scale(1.2), 1), drag: 1.5, size: [0.6, 1.8], life: rnd(0.7, 1.1),
      color: ["#d4c29a", "#ece4d2"], alpha: 0.45 });
    for (let i = 0; i < 3; i++) {
      this.puff({ pos: p, vel: jitter(UP.scale(rnd(3, 5)), 2.5), lift: -18, size: [0.15, 0.1], life: rnd(0.5, 0.8),
        color: ["#b07a45", "#6b4a2c"] });
    }
  }

  /** Fin de chantier : gerbe d'étincelles dorées, pétales de lumière qui montent, souffle au sol. */
  buildDone(center: Vector3, radius: number, height: number) {
    for (let i = 0; i < 28; i++) {
      const a = rnd(0, Math.PI * 2);
      const dir = new Vector3(Math.cos(a), 0, Math.sin(a));
      this.puff({ pos: center.add(UP.scale(height * rnd(0.4, 0.9))), vel: dir.scale(rnd(4, 10)).add(UP.scale(rnd(4, 10))),
        drag: 1.2, lift: -6, size: [rnd(0.35, 0.6), 0.1], life: rnd(0.9, 1.5), color: ["#fff2b0", "#e6a83a"], additive: true, delay: rnd(0, 0.15) });
    }
    for (let i = 0; i < 14; i++) {
      this.puff({ pos: jitter(center, radius * 0.7).add(UP.scale(rnd(0.5, 2))), vel: jitter(UP.scale(rnd(2, 4)), 0.6), drag: 0.6, lift: 1,
        size: [0.5, 0.2], life: rnd(1.6, 2.6), color: ["#8fffe0", "#3fd0b4"], additive: true, delay: rnd(0.1, 0.6) });
    }
    this.dust(center, radius * 0.9);
  }

  dispose() {
    this.puffs.forEach(p => { p.mat.dispose(); p.mesh.dispose(); });
    this.puffs.length = 0;
    this.texture.dispose();
  }
}
