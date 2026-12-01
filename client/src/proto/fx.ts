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
const UP = new Vector3(0, 1, 0);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function jitter(v: Vector3, s: number) {
  return new Vector3(v.x + rnd(-s, s), v.y + rnd(-s, s), v.z + rnd(-s, s));
}

export class DefenseFx {
  private readonly puffs: Puff[] = [];
  private readonly texture: DynamicTexture;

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
    const p = this.take();
    if (!p) return;
    p.busy = true;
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
      if (k >= 1) { p.busy = false; p.mesh.setEnabled(false); continue; }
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

  dispose() {
    this.puffs.forEach(p => { p.mat.dispose(); p.mesh.dispose(); });
    this.puffs.length = 0;
    this.texture.dispose();
  }
}
