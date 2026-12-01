// Eau vivante de l'île : la source bouillonne, la rivière coule, la cascade tombe du bord de l'île
// et se disperse dans le vide. Tout est généré ici (shader maison, particules, son WebAudio) :
// aucune texture ni aucun son externe, rien de copié.
//
// Le modèle de l'île (fil artistique) fournit trois maillages d'eau :
//  - SYL_spring : le bassin de la source (pas d'UV, on travaille en coordonnées monde) ;
//  - SYL_river : la rivière (UV : u = travers, v = 1 à la source → 0 au bord de l'île) ;
//  - SYL_waterfall_crown : la chute (UV : u = travers, v = 1 en haut → 0 en bas).
// Si un maillage manque (autre île), la partie correspondante est simplement ignorée.
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import "@babylonjs/core/Particles/particleSystemComponent";
import "@babylonjs/core/Shaders/particles.vertex";
import "@babylonjs/core/Shaders/particles.fragment";
import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { Ray } from "@babylonjs/core/Culling/ray";

// --- Shader de l'eau -----------------------------------------------------------------------------

const VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
#ifndef POOL
attribute vec2 uv;
#endif
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
varying vec3 vPos;
varying vec3 vNrm;
void main() {
  vec4 wp = world * vec4(position, 1.0);
#ifdef POOL
  vUV = vec2(0.0);
#else
  vUV = uv;
#endif
  vPos = wp.xyz;
  vNrm = normalize(mat3(world) * normal);
  gl_Position = viewProjection * wp;
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vUV;
varying vec3 vPos;
varying vec3 vNrm;
uniform float uTime;
uniform float uLen;     // longueur du ruban (m)
uniform float uWidth;   // largeur du ruban (m)
uniform float uS0;      // décalage le long du courant (raccord chute → traîne)
uniform float uK0;      // éclatement en filets : début et fin du ruban (0 = nappe pleine, 1 = gouttes)
uniform float uK1;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uCam;
uniform vec3 uCenter;   // bassin : centre et rayon
uniform float uRadius;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.875;
}

void main() {
  float t = uTime;
  vec3 V = normalize(uCam - vPos);
  float fres = pow(1.0 - abs(dot(V, normalize(vNrm))), 3.0);
  vec3 col;
  float alpha;

#ifdef POOL
  vec2 d = vPos.xz - uCenter.xz;
  float r = clamp(length(d) / uRadius, 0.0, 1.0);
  float n = fbm(d * 0.55 + vec2(t * 0.35, -t * 0.25));
  float rings = (sin(r * 22.0 - t * 3.2) * 0.5 + 0.5) * (1.0 - r);
  float boil = smoothstep(0.32, 0.0, r + (n - 0.5) * 0.25);
  float rim = smoothstep(0.82, 1.0, r + (n - 0.5) * 0.15);
  col = mix(uDeep, uShallow, clamp(n * 0.8 + rings * 0.35, 0.0, 1.0));
  float foam = clamp(boil * (0.6 + 0.4 * sin(t * 5.0 + n * 9.0)) + rim * 0.7, 0.0, 1.0);
  col = mix(col, uFoam, foam);
  col += pow(vnoise(d * 3.0 + t * 0.8), 14.0) * 1.2;
  alpha = 0.86 + 0.12 * foam;
#elif defined(FALL)
  float s = uS0 + (1.0 - vUV.y) * uLen;
  float w = vUV.x;
  float W = uWidth;
  float n1 = fbm(vec2(w * W * 0.7, s * 0.07 - t * 1.5));
  float n2 = fbm(vec2(w * W * 1.6, s * 0.2 - t * 3.6) + 3.1);
  float n3 = vnoise(vec2(w * W * 3.5, s * 0.5 - t * 8.0));
  float streaks = n1 * 0.6 + n2 * 0.4;
  float k = mix(uK0, uK1, clamp((1.0 - vUV.y), 0.0, 1.0));
  float lip = smoothstep(7.0, 0.0, s);
  float foam = clamp(smoothstep(0.42, 0.72, streaks) * 0.9 + lip + smoothstep(0.55, 0.9, n3) * 0.5 + k * 0.35, 0.0, 1.0);
  col = mix(mix(uDeep, uShallow, smoothstep(0.2, 0.8, n1)), uFoam, foam * 0.9);
  col += fres * 0.15;
  float edge = min(w, 1.0 - w);
  float rag = smoothstep(0.0, 0.1 + 0.12 * n2, edge);
  float strands = smoothstep(0.2 + 0.55 * k, 0.32 + 0.55 * k, streaks * 0.75 + n3 * 0.35);
  alpha = rag * mix(0.9, strands * 0.85, smoothstep(0.0, 0.6, k));
  if (uK1 >= 0.99) alpha *= 1.0 - smoothstep(0.55, 1.0, 1.0 - vUV.y);
#else
  float s = (1.0 - vUV.y) * uLen;
  float w = vUV.x;
  float W = uWidth;
  float flow = s - t * 3.2;
  float n1 = fbm(vec2(w * W * 0.55, flow * 0.16));
  float n2 = fbm(vec2(w * W * 1.4, (s - t * 4.4) * 0.42) + 5.3);
  float edge = min(w, 1.0 - w);
  float streak = smoothstep(0.62, 0.8, n1 * 0.55 + n2 * 0.5);
  float bank = smoothstep(0.2, 0.0, edge + (n2 - 0.5) * 0.14);
  float rapids = smoothstep(uLen - 22.0, uLen, s);
  float foam = clamp(streak * 0.7 + bank * 0.8 + rapids * smoothstep(0.35, 0.6, n2), 0.0, 1.0);
  float depth = smoothstep(0.0, 0.45, edge);
  col = mix(uShallow, uDeep, depth * 0.75);
  col = mix(col, uShallow * 1.1, smoothstep(0.45, 0.9, n1) * 0.5);
  col += fres * 0.2 * vec3(0.75, 0.95, 1.0);
  col = mix(col, uFoam, foam);
  col += pow(vnoise(vec2(w * W * 3.0, (s - t * 3.2) * 1.6)), 16.0) * 1.3;
  alpha = (0.82 + 0.16 * foam) * smoothstep(0.0, 0.04, edge);
#endif
  gl_FragColor = vec4(col, alpha);
}`;

Effect.ShadersStore.aetherWaterVertexShader = VERTEX;
Effect.ShadersStore.aetherWaterFragmentShader = FRAGMENT;

// Couleurs Sylvaris (déjà en sRGB : le shader écrit directement la couleur finale).
const DEEP = new Color3(0.05, 0.42, 0.52);
const SHALLOW = new Color3(0.27, 0.86, 0.8);
const FOAM = new Color3(0.93, 1.0, 0.98);

type Kind = "river" | "fall" | "pool";

function waterMaterial(scene: Scene, name: string, kind: Kind) {
  const mat = new ShaderMaterial(name, scene, { vertex: "aetherWater", fragment: "aetherWater" }, {
    attributes: kind === "pool" ? ["position", "normal"] : ["position", "normal", "uv"],
    uniforms: ["world", "viewProjection", "uTime", "uLen", "uWidth", "uS0", "uK0", "uK1", "uDeep", "uShallow", "uFoam", "uCam", "uCenter", "uRadius"],
    defines: kind === "pool" ? ["#define POOL"] : kind === "fall" ? ["#define FALL"] : [],
    needAlphaBlending: true,
  });
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.setColor3("uDeep", DEEP).setColor3("uShallow", SHALLOW).setColor3("uFoam", FOAM);
  mat.setFloat("uS0", 0).setFloat("uK0", 0).setFloat("uK1", 0).setFloat("uRadius", 1);
  mat.setVector3("uCenter", Vector3.Zero());
  return mat;
}

// --- Géométrie : lire les rubans d'eau du modèle --------------------------------------------------

interface Row { v: number; left: Vector3; right: Vector3 }

/** Rangées (gauche/droite, en coordonnées monde) d'un ruban dont v suit le courant, de v=1 à v=0. */
function ribbonRows(mesh: AbstractMesh): Row[] {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!pos || !uv) return [];
  mesh.computeWorldMatrix(true);
  const m = mesh.getWorldMatrix();
  const left = new Map<number, Vector3>(), right = new Map<number, Vector3>();
  for (let i = 0; i < pos.length / 3; i++) {
    const p = Vector3.TransformCoordinates(new Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), m);
    (uv[i * 2] < 0.5 ? left : right).set(uv[i * 2 + 1], p);
  }
  // Associe chaque point gauche au point droit de v le plus proche.
  const rv = [...right.keys()];
  return [...left.entries()]
    .map(([v, l]) => {
      const best = rv.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), rv[0]);
      return { v, left: l, right: right.get(best)! };
    })
    .sort((a, b) => b.v - a.v);
}

function mid(r: Row) { return r.left.add(r.right).scale(0.5); }

function ribbonLength(rows: Row[]) {
  let L = 0;
  for (let i = 1; i < rows.length; i++) L += Vector3.Distance(mid(rows[i - 1]), mid(rows[i]));
  return Math.max(L, 1);
}

function ribbonWidth(rows: Row[]) {
  return rows.reduce((s, r) => s + Vector3.Distance(r.left, r.right), 0) / Math.max(rows.length, 1);
}

/** Point au hasard sur le ruban, entre les fractions de longueur a et b (0 = début, 1 = fin). */
function pointOn(rows: Row[], a: number, b: number, out: Vector3) {
  const f = (a + Math.random() * (b - a)) * (rows.length - 1);
  const i = Math.min(rows.length - 2, Math.floor(f)), k = f - i;
  const across = Math.random();
  const p0 = Vector3.Lerp(rows[i].left, rows[i].right, across);
  const p1 = Vector3.Lerp(rows[i + 1].left, rows[i + 1].right, across);
  return out.copyFrom(Vector3.Lerp(p0, p1, k));
}

/** Même rangée tournée d'un quart de tour autour de la verticale (nappe croisée, `scale` = largeur relative). */
function crossRow(r: Row, scale: number): Row {
  const c = mid(r);
  const half = r.right.subtract(r.left).scale(0.5 * scale);
  const perp = new Vector3(-half.z, 0, half.x).normalize().scale(Math.hypot(half.x, half.z));
  return { v: r.v, left: c.subtract(perp), right: c.add(perp) };
}

/**
 * Seconde nappe, perpendiculaire à la chute, sur sa partie verticale : vue de profil, la cascade
 * garde du volume au lieu de devenir un simple trait.
 */
function createCrossSheet(scene: Scene, rows: Row[], fromY: number) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const kept = rows.filter(r => mid(r).y <= fromY);
  kept.forEach((r, i) => {
    const c = crossRow(r, 0.75);
    positions.push(c.left.x, c.left.y, c.left.z, c.right.x, c.right.y, c.right.z);
    uvs.push(0, r.v, 1, r.v);
    if (i < kept.length - 1) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  if (kept.length < 2) return undefined;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions; vd.indices = indices; vd.uvs = uvs; vd.normals = normals;
  const mesh = new Mesh("cascade-nappe-croisee", scene);
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

/** Ruban de chute construit à partir de rangées (gauche/droite) déjà calculées. */
function ribbonMesh(scene: Scene, name: string, rows: Row[]) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  rows.forEach((r, i) => {
    positions.push(r.left.x, r.left.y, r.left.z, r.right.x, r.right.y, r.right.z);
    uvs.push(0, r.v, 1, r.v);
    if (i < rows.length - 1) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions; vd.indices = indices; vd.uvs = uvs; vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

/**
 * Chute qui jaillit de la roche au-dessus de la source et descend le long de la paroi jusqu'au
 * bassin : la rivière a ainsi une vraie cascade à son départ. On cherche autour de la source la
 * paroi rocheuse la plus proche (à `height` m au-dessus de l'eau), puis on suit sa surface vers le bas.
 */
function wallFallRows(rocks: AbstractMesh[], pool: Vector3, height = 14): Row[] | undefined {
  rocks.forEach(m => { m.computeWorldMatrix(true); m.refreshBoundingInfo({}); });
  const hitAt = (y: number, dir: Vector3, len: number) =>
    new Ray(new Vector3(pool.x, y, pool.z), dir, len).intersectsMeshes(rocks)[0];
  let best: { dir: Vector3; d: number } | undefined;
  for (let a = 0; a < 360; a += 10) {
    const dir = new Vector3(Math.cos(a * Math.PI / 180), 0, Math.sin(a * Math.PI / 180));
    const h = hitAt(pool.y + height, dir, 14);
    if (h?.hit && (!best || h.distance < best.d)) best = { dir, d: h.distance };
  }
  if (!best) return undefined;
  const { dir } = best;
  const perp = new Vector3(-dir.z, 0, dir.x);
  const rows: Row[] = [];
  let d = best.d;
  const steps = Math.ceil(height);
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const y = pool.y + height * (1 - f) + 0.3;
    const h = hitAt(y, dir, d + 6);
    if (h?.hit) d = h.distance;
    const c = new Vector3(pool.x, y, pool.z).addInPlace(dir.scale(Math.max(0.5, d - 0.6 - f * 0.8)));
    const w = 0.9 + 0.7 * f;
    rows.push({ v: 1 - f, left: c.subtract(perp.scale(w)), right: c.add(perp.scale(w)) });
  }
  return rows;
}

/** Traîne sous la chute : la nappe continue dans le vide en s'élargissant puis se disperse. */
function createTail(scene: Scene, bottom: Row, outward: Vector3, length: number) {
  const n = 10;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const center = mid(bottom);
  const crossed = crossRow(bottom, 0.75);
  for (const row of [bottom, crossed]) {
    const base = positions.length / 3;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const spread = 1 + 0.7 * f;
      const drift = outward.scale(f * f * 6);
      for (const [side, u] of [[row.left, 0], [row.right, 1]] as const) {
        const p = center.add(side.subtract(center).scale(spread)).add(drift);
        p.y -= f * length;
        positions.push(p.x, p.y, p.z);
        uvs.push(u, 1 - f);
      }
      if (i < n) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions; vd.indices = indices; vd.uvs = uvs; vd.normals = normals;
  const mesh = new Mesh("cascade-traine", scene);
  vd.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

// --- Particules ----------------------------------------------------------------------------------

function softDot(scene: Scene) {
  const tex = new DynamicTexture("eau-goutte", { width: 64, height: 64 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.7)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Emit {
  name: string;
  capacity: number;
  rate: number;
  life: [number, number];
  size: [number, number];
  color1: Color4;
  color2: Color4;
  dead: Color4;
  gravity: number;
  power?: [number, number];
  additive?: boolean;
  stretched?: boolean;
  position: (out: Vector3) => void;
  direction: (out: Vector3) => void;
}

function emitter(scene: Scene, tex: DynamicTexture, o: Emit) {
  const ps = new ParticleSystem(o.name, o.capacity, scene);
  ps.particleTexture = tex;
  ps.emitter = Vector3.Zero();
  ps.emitRate = o.rate;
  ps.minLifeTime = o.life[0]; ps.maxLifeTime = o.life[1];
  ps.minSize = o.size[0]; ps.maxSize = o.size[1];
  ps.color1 = o.color1; ps.color2 = o.color2; ps.colorDead = o.dead;
  ps.gravity = new Vector3(0, o.gravity, 0);
  ps.minEmitPower = o.power?.[0] ?? 1; ps.maxEmitPower = o.power?.[1] ?? 1;
  ps.blendMode = o.additive ? ParticleSystem.BLENDMODE_ADD : ParticleSystem.BLENDMODE_STANDARD;
  if (o.stretched) ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
  ps.minAngularSpeed = -0.4; ps.maxAngularSpeed = 0.4;
  ps.startPositionFunction = (_m, out) => o.position(out);
  ps.startDirectionFunction = (_m, out) => o.direction(out);
  ps.updateSpeed = 1 / 60;
  ps.start();
  return ps;
}

// --- Son : ruissellement et grondement synthétisés -------------------------------------------------

class WaterSound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private fallGain?: GainNode;
  private riverGain?: GainNode;
  private fallPan?: StereoPannerNode;
  private riverPan?: StereoPannerNode;
  private babble?: BiquadFilterNode;
  private nextBabble = 0;
  muted = false;
  private readonly unlock = () => { this.ensure(); void this.ctx?.resume(); };

  constructor() {
    window.addEventListener("pointerdown", this.unlock);
    window.addEventListener("keydown", this.unlock);
  }

  private ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return undefined;
    const ctx = new AC();
    this.ctx = ctx;
    // Bruit « rose » approché (4 s, en boucle) : plus doux que le bruit blanc, comme de l'eau.
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029591; b1 = 0.985 * b1 + w * 0.032534; b2 = 0.95 * b2 + w * 0.048056;
      d[i] = (b0 + b1 + b2 + w * 0.05) * 2.2;
    }
    const src = (rate: number) => {
      const s = ctx.createBufferSource();
      s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
      s.start(0, Math.random() * 3);
      return s;
    };
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ctx.destination);
    // Grondement de la chute : bruit grave et plein.
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.Q.value = 0.4;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 90;
    this.fallGain = ctx.createGain(); this.fallGain.gain.value = 0;
    this.fallPan = ctx.createStereoPanner();
    src(0.9).connect(hp).connect(lp).connect(this.fallGain).connect(this.fallPan).connect(this.master);
    // Ruissellement de la rivière : bande claire dont la fréquence sautille (glouglous).
    this.babble = ctx.createBiquadFilter(); this.babble.type = "bandpass"; this.babble.frequency.value = 1800; this.babble.Q.value = 2.2;
    this.riverGain = ctx.createGain(); this.riverGain.gain.value = 0;
    this.riverPan = ctx.createStereoPanner();
    src(1.1).connect(this.babble).connect(this.riverGain).connect(this.riverPan).connect(this.master);
    return ctx;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** Volume et panoramique selon la distance de la caméra à la chute et à la rivière. */
  update(cam: Vector3, right: Vector3, fall: Vector3 | undefined, river: Vector3 | undefined) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const place = (at: Vector3 | undefined, gain: GainNode, pan: StereoPannerNode, peak: number, near: number, fade: number) => {
      if (!at) { gain.gain.setTargetAtTime(0, t, 0.2); return; }
      const d = Vector3.Distance(cam, at);
      gain.gain.setTargetAtTime(peak / (1 + Math.max(0, d - near) / fade), t, 0.25);
      const dir = at.subtract(cam).normalize();
      pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, Vector3.Dot(dir, right))), t, 0.25);
    };
    place(fall, this.fallGain!, this.fallPan!, 0.22, 40, 45);
    place(river, this.riverGain!, this.riverPan!, 0.08, 15, 30);
    if (t > this.nextBabble && this.babble) {
      this.babble.frequency.setTargetAtTime(rnd(1100, 3200), t, 0.03);
      this.riverGain!.gain.setTargetAtTime(this.riverGain!.gain.value * rnd(0.7, 1.25), t, 0.04);
      this.nextBabble = t + rnd(0.05, 0.14);
    }
  }

  dispose() {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    void this.ctx?.close();
    this.ctx = undefined;
  }
}

// --- Assemblage ----------------------------------------------------------------------------------

export interface IslandWater {
  /** Nombre d'éléments d'eau animés (0 si l'île n'a ni rivière, ni source, ni cascade). */
  readonly parts: string[];
  setMuted(m: boolean): void;
  dispose(): void;
}

/**
 * Anime l'eau de l'île : remplace le matériau d'eau fixe par un shader qui s'écoule, ajoute
 * l'écume, la brume et les gouttes, et un son d'eau qui dépend de la distance de la caméra.
 * `islandCenter` sert à savoir de quel côté est le vide (les embruns partent vers l'extérieur).
 */
export function createIslandWater(scene: Scene, meshes: AbstractMesh[], islandCenter: Vector3): IslandWater {
  const parts: string[] = [];
  const mats: ShaderMaterial[] = [];
  const extra: { dispose(): void }[] = [];
  const systems: ParticleSystem[] = [];
  const tex = softDot(scene);
  const find = (re: RegExp) => meshes.filter(m => re.test(m.name) && m.getTotalVertices() > 0);

  let riverMid: Vector3 | undefined;
  const fallMids: Vector3[] = [];

  // Rivière.
  for (const river of find(/river/i)) {
    const rows = ribbonRows(river);
    if (rows.length < 2) continue;
    const mat = waterMaterial(scene, `eau-riviere-${parts.length}`, "river");
    mat.setFloat("uLen", ribbonLength(rows)).setFloat("uWidth", ribbonWidth(rows));
    river.material = mat;
    mats.push(mat);
    riverMid = mid(rows[Math.floor(rows.length / 2)]);
    parts.push("rivière");
  }

  // Source (bassin).
  for (const pool of find(/spring/i)) {
    pool.computeWorldMatrix(true);
    const b = pool.getBoundingInfo().boundingBox;
    const mat = waterMaterial(scene, `eau-source-${parts.length}`, "pool");
    mat.setVector3("uCenter", b.centerWorld.clone());
    mat.setFloat("uRadius", Math.max(b.extendSizeWorld.x, b.extendSizeWorld.z));
    pool.material = mat;
    mats.push(mat);
    const c = b.centerWorld.clone(), r = Math.max(b.extendSizeWorld.x, b.extendSizeWorld.z);
    // Bulles et éclats féeriques qui montent de la source.
    systems.push(emitter(scene, tex, {
      name: "source-eclats", capacity: 40, rate: 7, life: [1.2, 2.2], size: [0.25, 0.6],
      color1: new Color4(0.6, 1, 0.95, 0.9), color2: new Color4(0.9, 1, 0.7, 0.8), dead: new Color4(0.4, 0.9, 1, 0),
      gravity: 0.6, power: [0.4, 1], additive: true,
      position: out => out.set(c.x + rnd(-r, r) * 0.35, c.y + 0.15, c.z + rnd(-r, r) * 0.35),
      direction: out => out.set(rnd(-0.3, 0.3), 1, rnd(-0.3, 0.3)),
    }));
    parts.push("source");

    // Cascade de la source : l'eau tombe de la roche voisine dans le bassin.
    const rows = wallFallRows(find(/island_stone/i), c);
    if (rows) {
      const len = ribbonLength(rows);
      const fallMat = waterMaterial(scene, `eau-cascade-source-${parts.length}`, "fall");
      fallMat.setFloat("uLen", len).setFloat("uWidth", ribbonWidth(rows)).setFloat("uK0", 0).setFloat("uK1", 0.2);
      const ribbon = ribbonMesh(scene, "cascade-source", rows);
      ribbon.material = fallMat;
      mats.push(fallMat);
      extra.push(ribbon);
      const top = mid(rows[0]), foot = mid(rows[rows.length - 1]);
      const away = c.subtract(top); away.y = 0; away.normalize();
      fallMids.push(mid(rows[Math.floor(rows.length / 2)]));
      // Jaillissement en haut, là où l'eau sort de la roche.
      systems.push(emitter(scene, tex, {
        name: "source-jaillissement", capacity: 50, rate: 26, life: [0.5, 1], size: [0.4, 1],
        color1: new Color4(1, 1, 1, 0.95), color2: new Color4(0.8, 1, 0.97, 0.85), dead: new Color4(0.7, 0.95, 1, 0),
        gravity: -9, power: [1, 2.5],
        position: out => pointOn(rows, 0, 0.06, out),
        direction: out => out.copyFrom(away).addInPlaceFromFloats(rnd(-0.5, 0.5), rnd(0, 0.8), rnd(-0.5, 0.5)),
      }));
      // Éclaboussures et écume au pied de la chute, dans le bassin.
      systems.push(emitter(scene, tex, {
        name: "source-eclaboussures", capacity: 90, rate: 45, life: [0.5, 1.1], size: [0.5, 1.3],
        color1: new Color4(1, 1, 1, 0.95), color2: new Color4(0.8, 1, 0.97, 0.85), dead: new Color4(0.7, 0.95, 1, 0),
        gravity: -9, power: [2, 4.5],
        position: out => out.set(foot.x + rnd(-1.2, 1.2), foot.y, foot.z + rnd(-1.2, 1.2)),
        direction: out => out.copyFrom(away).scaleInPlace(rnd(0.2, 0.8)).addInPlaceFromFloats(rnd(-0.6, 0.6), 1, rnd(-0.6, 0.6)),
      }));
      systems.push(emitter(scene, tex, {
        name: "source-brume", capacity: 30, rate: 6, life: [2.5, 4], size: [3, 6],
        color1: new Color4(0.85, 1, 0.98, 0.25), color2: new Color4(0.7, 0.95, 1, 0.18), dead: new Color4(0.8, 0.95, 1, 0),
        gravity: 0.4, power: [0.3, 0.9],
        position: out => out.set(foot.x + rnd(-1.5, 1.5), foot.y + 0.5, foot.z + rnd(-1.5, 1.5)),
        direction: out => out.copyFrom(away).addInPlaceFromFloats(rnd(-0.6, 0.6), 0.3, rnd(-0.6, 0.6)),
      }));
      parts.push("cascade de la source");
    }
  }

  // Cascade.
  for (const fall of find(/waterfall/i)) {
    const rows = ribbonRows(fall);
    if (rows.length < 2) continue;
    const len = ribbonLength(rows), width = ribbonWidth(rows);
    const mat = waterMaterial(scene, `eau-cascade-${parts.length}`, "fall");
    mat.setFloat("uLen", len).setFloat("uWidth", width).setFloat("uK0", 0).setFloat("uK1", 0.55);
    fall.material = mat;
    mats.push(mat);

    const top = mid(rows[0]);
    const bottom = rows[rows.length - 1];
    const outward = top.subtract(islandCenter); outward.y = 0; outward.normalize();
    fallMids.push(mid(rows[Math.floor(rows.length / 2)]));

    const cross = createCrossSheet(scene, rows, top.y - 14);
    if (cross) { cross.material = mat; extra.push(cross); }

    // La nappe continue sous l'île et se défait en filets dans le vide.
    const tailLen = 55;
    const tail = createTail(scene, bottom, outward, tailLen);
    const tailMat = waterMaterial(scene, `eau-cascade-traine-${parts.length}`, "fall");
    tailMat.setFloat("uLen", tailLen).setFloat("uWidth", width * 1.35).setFloat("uS0", len).setFloat("uK0", 0.55).setFloat("uK1", 1);
    tail.material = tailMat;
    mats.push(tailMat);
    extra.push(tail);
    const tailRows: Row[] = [bottom, { v: 0, left: bottom.left.add(new Vector3(0, -tailLen, 0)), right: bottom.right.add(new Vector3(0, -tailLen, 0)) }];

    // Écume qui gicle au bord de l'île, là où la rivière bascule.
    systems.push(emitter(scene, tex, {
      name: "cascade-ecume", capacity: 120, rate: 55, life: [0.7, 1.4], size: [0.6, 1.6],
      color1: new Color4(1, 1, 1, 0.95), color2: new Color4(0.8, 1, 0.97, 0.85), dead: new Color4(0.7, 0.95, 1, 0),
      gravity: -9, power: [1.5, 4],
      position: out => pointOn(rows, 0, 0.04, out),
      direction: out => out.copyFrom(outward).scaleInPlace(rnd(0.6, 1.4)).addInPlaceFromFloats(rnd(-0.5, 0.5), rnd(0.4, 1.4), rnd(-0.5, 0.5)),
    }));
    // Brume légère le long de la chute.
    systems.push(emitter(scene, tex, {
      name: "cascade-brume", capacity: 70, rate: 12, life: [4, 6], size: [5, 11],
      color1: new Color4(0.85, 1, 0.98, 0.3), color2: new Color4(0.7, 0.95, 1, 0.22), dead: new Color4(0.8, 0.95, 1, 0),
      gravity: 0.3, power: [0.6, 1.6],
      position: out => pointOn(rows, 0.08, 1, out).addInPlace(outward.scale(rnd(1, 4))),
      direction: out => out.copyFrom(outward).addInPlaceFromFloats(rnd(-0.6, 0.6), rnd(-0.2, 0.3), rnd(-0.6, 0.6)),
    }));
    // Gouttes qui se détachent et tombent dans le vide sous l'île.
    systems.push(emitter(scene, tex, {
      name: "cascade-gouttes", capacity: 160, rate: 60, life: [1.6, 2.8], size: [0.35, 0.9],
      color1: new Color4(0.85, 1, 1, 0.9), color2: new Color4(0.5, 0.95, 0.9, 0.8), dead: new Color4(0.5, 0.9, 1, 0),
      gravity: -16, power: [6, 14], stretched: true,
      position: out => pointOn(tailRows, 0, 0.7, out),
      direction: out => out.set(0, -1, 0).addInPlace(outward.scale(rnd(0.05, 0.35))).addInPlaceFromFloats(rnd(-0.2, 0.2), 0, rnd(-0.2, 0.2)),
    }));
    // Nuage de bruine où la nappe se défait.
    systems.push(emitter(scene, tex, {
      name: "cascade-bruine", capacity: 50, rate: 8, life: [3, 5], size: [8, 16],
      color1: new Color4(0.85, 1, 0.98, 0.2), color2: new Color4(0.75, 0.95, 1, 0.14), dead: new Color4(0.8, 0.95, 1, 0),
      gravity: -1.5, power: [0.5, 1.5],
      position: out => pointOn(tailRows, 0, 0.8, out),
      direction: out => out.set(rnd(-1, 1), -0.4, rnd(-1, 1)).addInPlace(outward),
    }));
    // Quelques éclats féeriques dans les embruns (style Sylvaris).
    systems.push(emitter(scene, tex, {
      name: "cascade-eclats", capacity: 40, rate: 6, life: [1.5, 3], size: [0.3, 0.7],
      color1: new Color4(0.6, 1, 0.9, 1), color2: new Color4(1, 0.95, 0.7, 1), dead: new Color4(0.5, 0.9, 1, 0),
      gravity: 0.4, power: [0.3, 1], additive: true,
      position: out => pointOn(rows, 0.02, 0.9, out).addInPlace(outward.scale(rnd(0.5, 3))),
      direction: out => out.set(rnd(-1, 1), rnd(-0.3, 0.6), rnd(-1, 1)),
    }));
    parts.push("cascade");
  }

  const sound = new WaterSound();
  let time = 0;
  const obs = scene.onBeforeRenderObservable.add(() => {
    time += scene.getEngine().getDeltaTime() / 1000;
    const cam: Camera | null = scene.activeCamera;
    const camPos = cam ? cam.globalPosition : Vector3.Zero();
    for (const m of mats) m.setFloat("uTime", time).setVector3("uCam", camPos);
    if (cam && parts.length) {
      const right = Vector3.TransformNormal(new Vector3(1, 0, 0), cam.getWorldMatrix()).normalize();
      const fallNear = fallMids.reduce<Vector3 | undefined>((a, b) => (!a || Vector3.Distance(b, camPos) < Vector3.Distance(a, camPos) ? b : a), undefined);
      sound.update(camPos, right, fallNear, riverMid);
    }
  });

  return {
    parts,
    setMuted: m => sound.setMuted(m),
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      systems.forEach(s => s.dispose());
      extra.forEach(e => e.dispose());
      mats.forEach(m => m.dispose());
      tex.dispose();
      sound.dispose();
    },
  };
}
