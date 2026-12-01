// Rendu « féerique » : étalonnage des couleurs, bloom, lumière dorée de fin d'après-midi, ciel rose
// et or, cristaux qui pulsent, lucioles, étincelles de cristal, pétales et feuillage au vent.
// Touche V ou ?rendu=ancien pour comparer avec le rendu d'origine ; ?qualite=basse|moyenne|haute.
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Shaders/imageProcessing.fragment";
import "@babylonjs/core/Shaders/extractHighlights.fragment";
import "@babylonjs/core/Shaders/kernelBlur.vertex";
import "@babylonjs/core/Shaders/kernelBlur.fragment";
import "@babylonjs/core/Shaders/bloomMerge.fragment";
import "@babylonjs/core/Shaders/fxaa.vertex";
import "@babylonjs/core/Shaders/fxaa.fragment";
import "@babylonjs/core/Shaders/particles.vertex";
import "@babylonjs/core/Shaders/particles.fragment";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ColorCurves } from "@babylonjs/core/Materials/colorCurves";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import type { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import type { Scene } from "@babylonjs/core/scene";
import type { Voie } from "./voies";

export type Quality = "basse" | "moyenne" | "haute";

interface AmbianceOptions {
  camera: Camera;
  sun: DirectionalLight;
  sky: HemisphericLight;
  shadows: ShadowGenerator;
  backdrop: { setPalette(name: "classique" | "feerique"): void };
  islandMeshes: AbstractMesh[];
  /** Zone de l'île (monde) où faire voler lucioles et pétales. */
  area: { minX: number; maxX: number; minZ: number; maxZ: number; groundY: number };
}

/** Feuillage qui ondule doucement au vent (décalage des sommets dans le shader PBR). */
class WindSwayPlugin extends MaterialPluginBase {
  time = 0;
  constructor(material: Material) {
    super(material, "AetherWindSway", 200, { AETHER_SWAY: false });
    this._enable(true);
  }
  isEnabled = true;
  prepareDefines(defines: Record<string, unknown>) { defines.AETHER_SWAY = this.isEnabled; }
  getClassName() { return "AetherWindSway"; }
  getUniforms() {
    return { ubo: [{ name: "aetherSwayTime", size: 1, type: "float" }], vertex: "#ifdef AETHER_SWAY\nuniform float aetherSwayTime;\n#endif" };
  }
  bindForSubMesh(ubo: UniformBuffer) { ubo.updateFloat("aetherSwayTime", this.time); }
  getCustomCode(shaderType: string) {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef AETHER_SWAY
  float aPh = worldPos.x * 0.31 + worldPos.z * 0.23;
  float aSw = sin(aetherSwayTime * 1.7 + aPh) * 0.6 + sin(aetherSwayTime * 2.9 + aPh * 1.7) * 0.4;
  worldPos.xz += vec2(aSw, aSw * 0.6) * 0.09;
#endif
`,
    };
  }
}

function spriteTexture(name: string, scene: Scene, draw: (ctx: CanvasRenderingContext2D, s: number) => void) {
  const size = 64;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  tex.update();
  return tex;
}

/** Palette du rendu féerique, par Voie : Sylvaris (Sans serment), Sceau (suie, pourpre, laiton),
 *  Pacte (émeraude, turquoise, or). Le passage de l'une à l'autre se fait en douceur (setVoie). */
interface Palette {
  sun: Color3; sunI: number; sky: Color3; ground: Color3; skyI: number;
  vignette: Color4; vignetteW: number; contrast: number; exposure: number; sat: number;
  hiHue: number; hiDen: number; shHue: number; shDen: number; crystal: Color3; bloom: number;
  /** Teinte d'ensemble de l'image (ColorCurves.globalHue / globalDensity). */
  gHue: number; gDen: number;
}
const PALETTES: Record<Voie, Palette> = {
  aucune: {
    sun: new Color3(1.0, 0.86, 0.66), sunI: 2.7, sky: new Color3(0.8, 0.9, 1.0), ground: new Color3(0.46, 0.34, 0.56), skyI: 0.95,
    vignette: new Color4(0.22, 0.1, 0.32, 0), vignetteW: 1.6, contrast: 1.22, exposure: 1.0, sat: 38,
    hiHue: 40, hiDen: 22, shHue: 265, shDen: 30, crystal: new Color3(0.25, 1, 0.95), bloom: 0.38, gHue: 30, gDen: 0,
  },
  sceau: {
    sun: new Color3(1.0, 0.72, 0.56), sunI: 2.55, sky: new Color3(0.86, 0.76, 0.84), ground: new Color3(0.42, 0.2, 0.28), skyI: 0.9,
    vignette: new Color4(0.28, 0.02, 0.08, 0), vignetteW: 3.2, contrast: 1.34, exposure: 0.88, sat: 6,
    hiHue: 22, hiDen: 34, shHue: 320, shDen: 50, crystal: new Color3(0.85, 0.06, 0.3), bloom: 0.5, gHue: 345, gDen: 22,
  },
  pacte: {
    sun: new Color3(1.0, 0.93, 0.72), sunI: 2.8, sky: new Color3(0.74, 1.0, 0.92), ground: new Color3(0.3, 0.5, 0.42), skyI: 1.0,
    vignette: new Color4(0.04, 0.24, 0.17, 0), vignetteW: 1.5, contrast: 1.18, exposure: 1.04, sat: 52,
    hiHue: 55, hiDen: 30, shHue: 160, shDen: 34, crystal: new Color3(0.3, 1, 0.38), bloom: 0.44, gHue: 95, gDen: 14,
  },
};
/** Particules par Voie : nombre (multiplicateur) et couleurs. Lucioles → braises (Sceau) ou
 *  lucioles d'or et de jade (Pacte) ; pétales → cendres (Sceau) ou feuilles et pollen (Pacte). */
const VOIE_PARTICLES: Record<Voie, { fireflies: number; petals: number; glow: Color4[]; petal: [Color4, Color4, Color4]; rise: number }> = {
  aucune: { fireflies: 1, petals: 1, rise: 0,
    glow: [new Color4(1, 0.85, 0.4, 0), new Color4(1, 0.88, 0.45, 1), new Color4(0.5, 1, 0.9, 0.9), new Color4(1, 0.8, 1, 0.8), new Color4(1, 0.9, 0.6, 0)],
    petal: [new Color4(1, 0.72, 0.86, 1), new Color4(0.82, 0.66, 1, 1), new Color4(1, 0.95, 0.9, 0)] },
  sceau: { fireflies: 0.75, petals: 0.9, rise: 0.9,
    glow: [new Color4(1, 0.5, 0.15, 0), new Color4(1, 0.55, 0.18, 1), new Color4(1, 0.25, 0.12, 0.9), new Color4(0.8, 0.1, 0.3, 0.6), new Color4(0.4, 0.05, 0.1, 0)],
    petal: [new Color4(0.24, 0.21, 0.24, 0.85), new Color4(0.42, 0.38, 0.4, 0.8), new Color4(0.5, 0.48, 0.5, 0)] },
  pacte: { fireflies: 1.35, petals: 1.1, rise: 0,
    glow: [new Color4(0.6, 1, 0.5, 0), new Color4(0.7, 1, 0.55, 1), new Color4(1, 0.92, 0.45, 0.95), new Color4(0.4, 1, 0.85, 0.8), new Color4(0.9, 1, 0.7, 0)],
    petal: [new Color4(0.55, 0.85, 0.35, 1), new Color4(1, 0.86, 0.4, 1), new Color4(0.9, 1, 0.75, 0)] },
};

const PARTICLES: Record<Quality, { fireflies: number; petals: number; sparks: number }> = {
  haute: { fireflies: 260, petals: 110, sparks: 160 },
  moyenne: { fireflies: 150, petals: 60, sparks: 90 },
  basse: { fireflies: 70, petals: 0, sparks: 40 },
};

export function createAmbiance(scene: Scene, o: AmbianceOptions) {
  const engine = scene.getEngine();
  const params = new URLSearchParams(window.location.search);
  const askedQuality = params.get("qualite") as Quality | null;
  let quality: Quality = askedQuality && askedQuality in PARTICLES ? askedQuality : "haute";
  const autoQuality = !askedQuality;

  // Valeurs d'origine, pour revenir au rendu classique.
  const old = {
    sunDiffuse: o.sun.diffuse.clone(), sunIntensity: o.sun.intensity,
    skyDiffuse: o.sky.diffuse.clone(), skyGround: o.sky.groundColor.clone(), skyIntensity: o.sky.intensity,
    darkness: o.shadows.getDarkness(),
  };

  // --- Étalonnage, bloom, vignette ----------------------------------------------------------------
  const pipeline = new DefaultRenderingPipeline("rendu-feerique", true, scene, [o.camera]);
  pipeline.fxaaEnabled = true;
  pipeline.bloomEnabled = true;
  pipeline.bloomThreshold = 0.86;
  pipeline.bloomWeight = 0.38;
  pipeline.bloomKernel = 48;
  pipeline.bloomScale = 0.5;
  pipeline.imageProcessingEnabled = true;
  const ip = pipeline.imageProcessing;
  ip.contrast = 1.22;
  ip.exposure = 1.0;
  ip.toneMappingEnabled = false;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.6;
  ip.vignetteStretch = 0.4;
  ip.vignetteColor = new Color4(0.22, 0.1, 0.32, 0);
  const curves = new ColorCurves();
  curves.globalSaturation = 38; // couleurs plus vives
  curves.highlightsHue = 40; curves.highlightsDensity = 22; curves.highlightsSaturation = 20; // hautes lumières dorées
  curves.shadowsHue = 265; curves.shadowsDensity = 30; curves.shadowsSaturation = 25; // ombres violettes
  ip.colorCurvesEnabled = true;
  ip.colorCurves = curves;

  // --- Cristaux qui pulsent, feuillage au vent --------------------------------------------------
  const crystals = o.islandMeshes.filter(m => /crystal/i.test(m.name) && m.getTotalVertices() > 0);
  const crystalMats = [...new Set(crystals.map(m => m.material).filter((m): m is PBRMaterial => m instanceof PBRMaterial))];
  const crystalOld = crystalMats.map(m => ({ m, intensity: m.emissiveIntensity, color: m.emissiveColor.clone() }));
  const foliageMats = [...new Set(o.islandMeshes.filter(m => /foliage/i.test(m.name)).map(m => m.material)
    .filter((m): m is PBRMaterial => m instanceof PBRMaterial))];
  const sway = foliageMats.map(m => new WindSwayPlugin(m));

  // --- Particules ------------------------------------------------------------------------------
  const glowTex = spriteTexture("tex-luciole", scene, (c, s) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.18, "rgba(255,255,240,0.9)");
    g.addColorStop(0.45, "rgba(255,255,220,0.25)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 2;
    c.beginPath(); c.moveTo(s / 2, 4); c.lineTo(s / 2, s - 4); c.moveTo(4, s / 2); c.lineTo(s - 4, s / 2); c.stroke();
  });
  const petalTex = spriteTexture("tex-petale", scene, (c, s) => {
    c.translate(s / 2, s / 2); c.rotate(0.6);
    const g = c.createLinearGradient(0, -s * 0.4, 0, s * 0.4);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(235,225,240,1)");
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, s * 0.2, s * 0.4, 0, 0, Math.PI * 2); c.fill();
  });
  const { minX, maxX, minZ, maxZ, groundY } = o.area;

  const systems: ParticleSystem[] = [];
  function makeSystem(name: string, cap: number) {
    const ps = new ParticleSystem(name, Math.max(cap, 1), scene);
    ps.isLocal = false;
    ps.renderingGroupId = 0;
    ps.preWarmCycles = 150; // déjà en l'air dès l'arrivée sur l'île
    ps.preWarmStepOffset = 4;
    systems.push(ps);
    return ps;
  }

  // Lucioles et poussière dorée au-dessus de l'île.
  const fireflies = makeSystem("lucioles", PARTICLES.haute.fireflies);
  fireflies.particleTexture = glowTex;
  fireflies.blendMode = ParticleSystem.BLENDMODE_ADD;
  fireflies.emitter = new Vector3(0, 0, 0);
  fireflies.startPositionFunction = (_w, pos) => {
    pos.set(minX + Math.random() * (maxX - minX), groundY + 0.6 + Math.random() * 11, minZ + Math.random() * (maxZ - minZ));
  };
  fireflies.direction1 = new Vector3(-0.35, 0.15, -0.35);
  fireflies.direction2 = new Vector3(0.35, 0.45, 0.35);
  fireflies.minEmitPower = 0.4; fireflies.maxEmitPower = 1.1;
  fireflies.minLifeTime = 4; fireflies.maxLifeTime = 8;
  fireflies.minSize = 0.9; fireflies.maxSize = 1.8;
  fireflies.addColorGradient(0, new Color4(1, 0.85, 0.4, 0));
  fireflies.addColorGradient(0.2, new Color4(1, 0.88, 0.45, 1));
  fireflies.addColorGradient(0.5, new Color4(0.5, 1, 0.9, 0.9));
  fireflies.addColorGradient(0.8, new Color4(1, 0.8, 1, 0.8));
  fireflies.addColorGradient(1, new Color4(1, 0.9, 0.6, 0));

  // Étincelles qui montent des cristaux.
  const crystalPoints: Vector3[] = [];
  for (const m of crystals) {
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) continue;
    const wm = m.computeWorldMatrix(true);
    const step = Math.max(1, Math.floor(pos.length / 3 / 300)) * 3;
    for (let i = 0; i < pos.length; i += step) crystalPoints.push(Vector3.TransformCoordinates(new Vector3(pos[i], pos[i + 1], pos[i + 2]), wm));
  }
  const sparks = makeSystem("etincelles-cristaux", PARTICLES.haute.sparks);
  sparks.particleTexture = glowTex;
  sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
  sparks.emitter = new Vector3(0, 0, 0);
  sparks.startPositionFunction = (_w, pos) => {
    const p = crystalPoints[Math.floor(Math.random() * crystalPoints.length)];
    if (p) pos.copyFrom(p); else pos.set(0, -9999, 0);
  };
  sparks.direction1 = new Vector3(-0.2, 0.8, -0.2);
  sparks.direction2 = new Vector3(0.2, 1.6, 0.2);
  sparks.minEmitPower = 0.6; sparks.maxEmitPower = 1.4;
  sparks.minLifeTime = 1.2; sparks.maxLifeTime = 2.6;
  sparks.minSize = 0.7; sparks.maxSize = 1.5;
  sparks.addColorGradient(0, new Color4(0.6, 1, 1, 0));
  sparks.addColorGradient(0.15, new Color4(0.7, 1, 1, 1));
  sparks.addColorGradient(1, new Color4(0.6, 0.7, 1, 0));
  sparks.addSizeGradient(0, 0.3); sparks.addSizeGradient(0.2, 1); sparks.addSizeGradient(1, 0.2);

  // Pétales roses, violets et ivoire qui dérivent dans le vent.
  const petals = makeSystem("petales", PARTICLES.haute.petals);
  petals.particleTexture = petalTex;
  petals.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  petals.emitter = new Vector3(0, 0, 0);
  petals.startPositionFunction = (_w, pos) => {
    pos.set(minX + Math.random() * (maxX - minX), groundY + 8 + Math.random() * 14, minZ + Math.random() * (maxZ - minZ));
  };
  petals.direction1 = new Vector3(1.2, -0.5, 0.3);
  petals.direction2 = new Vector3(2.2, -1.0, 0.9);
  petals.minEmitPower = 0.8; petals.maxEmitPower = 1.4;
  petals.minLifeTime = 7; petals.maxLifeTime = 12;
  petals.minSize = 0.7; petals.maxSize = 1.1;
  petals.minAngularSpeed = -2; petals.maxAngularSpeed = 2;
  petals.color1 = new Color4(1, 0.72, 0.86, 1);
  petals.color2 = new Color4(0.82, 0.66, 1, 1);
  petals.colorDead = new Color4(1, 0.95, 0.9, 0);

  // --- Voie : palette et particules ---------------------------------------------------------------
  let voie: Voie = "aucune";
  /** Souillure (0-100) : plus de cendres dans l'air de la Voie du Sceau. */
  let taint = 0;
  const pal: Palette = { ...PALETTES.aucune, sun: PALETTES.aucune.sun.clone(), sky: PALETTES.aucune.sky.clone(),
    ground: PALETTES.aucune.ground.clone(), vignette: PALETTES.aucune.vignette.clone(), crystal: PALETTES.aucune.crystal.clone() };
  let from: Palette = PALETTES.aucune, to: Palette = PALETTES.aucune, blend = 1;
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  function mixPalette(k: number) {
    Color3.LerpToRef(from.sun, to.sun, k, pal.sun);
    Color3.LerpToRef(from.sky, to.sky, k, pal.sky);
    Color3.LerpToRef(from.ground, to.ground, k, pal.ground);
    Color3.LerpToRef(from.crystal, to.crystal, k, pal.crystal);
    pal.vignette.set(lerp(from.vignette.r, to.vignette.r, k), lerp(from.vignette.g, to.vignette.g, k), lerp(from.vignette.b, to.vignette.b, k), 0);
    for (const n of ["sunI", "skyI", "vignetteW", "contrast", "exposure", "sat", "hiHue", "hiDen", "shHue", "shDen", "bloom", "gHue", "gDen"] as const) pal[n] = lerp(from[n], to[n], k);
  }
  function applyPalette() {
    o.sun.diffuse.copyFrom(pal.sun);
    o.sun.intensity = pal.sunI;
    o.sky.diffuse.copyFrom(pal.sky);
    o.sky.groundColor.copyFrom(pal.ground);
    o.sky.intensity = pal.skyI;
    ip.vignetteColor = pal.vignette;
    ip.vignetteWeight = pal.vignetteW;
    ip.contrast = pal.contrast;
    ip.exposure = pal.exposure;
    curves.globalSaturation = pal.sat;
    curves.highlightsHue = pal.hiHue; curves.highlightsDensity = pal.hiDen;
    curves.shadowsHue = pal.shHue; curves.shadowsDensity = pal.shDen;
    curves.globalHue = pal.gHue; curves.globalDensity = pal.gDen;
    pipeline.bloomWeight = pal.bloom;
    crystalOld.forEach(({ m }) => { m.emissiveColor.copyFrom(pal.crystal); });
  }
  function applyVoieParticles() {
    const v = VOIE_PARTICLES[voie];
    fireflies.removeColorGradient(0); fireflies.removeColorGradient(0.2); fireflies.removeColorGradient(0.5);
    fireflies.removeColorGradient(0.8); fireflies.removeColorGradient(1);
    [0, 0.2, 0.5, 0.8, 1].forEach((g, i) => fireflies.addColorGradient(g, v.glow[i]));
    fireflies.direction1.set(-0.35, 0.15 + v.rise, -0.35);
    fireflies.direction2.set(0.35, 0.45 + v.rise * 1.6, 0.35);
    petals.color1 = v.petal[0]; petals.color2 = v.petal[1]; petals.colorDead = v.petal[2];
    // Cendres : elles tombent plus droit ; feuilles et pétales : elles dérivent dans le vent.
    if (voie === "sceau") { petals.direction1.set(0.3, -0.9, 0.1); petals.direction2.set(0.8, -1.4, 0.5); }
    else { petals.direction1.set(1.2, -0.5, 0.3); petals.direction2.set(2.2, -1.0, 0.9); }
  }

  function applyQuality(q: Quality) {
    quality = q;
    const n = PARTICLES[q];
    const v = VOIE_PARTICLES[voie];
    fireflies.emitRate = n.fireflies / 6 * v.fireflies;
    sparks.emitRate = crystalPoints.length ? n.sparks / 1.9 : 0;
    petals.emitRate = n.petals / 9.5 * v.petals * (voie === "sceau" ? 0.6 + taint / 60 : 1);
    pipeline.samples = q === "haute" && engine.version >= 2 ? 4 : 1;
    pipeline.fxaaEnabled = q !== "haute";
    pipeline.bloomEnabled = q !== "basse";
    pipeline.bloomScale = q === "haute" ? 0.5 : 0.3;
    sway.forEach(p => { p.isEnabled = q !== "basse"; p.markAllDefinesAsDirty(); });
  }

  // --- Interrupteur ---------------------------------------------------------------------------
  let enabled = false;
  let attached = true; // le pipeline s'attache à la caméra dès sa création
  function setEnabled(on: boolean) {
    enabled = on;
    o.backdrop.setPalette(on ? "feerique" : "classique");
    if (on) {
      // Lumière dorée, rebond violet sous les volumes (palette de la Voie, voir PALETTES).
      o.sun.diffuse = pal.sun.clone();
      o.sky.diffuse = pal.sky.clone();
      o.sky.groundColor = pal.ground.clone();
      crystalOld.forEach(({ m }) => { m.emissiveColor = pal.crystal.clone(); });
      applyPalette();
      o.shadows.setDarkness(0.18); // ombres plus douces
      pipeline.imageProcessingEnabled = true;
      scene.imageProcessingConfiguration.applyByPostProcess = true;
      if (!attached) scene.postProcessRenderPipelineManager.attachCamerasToRenderPipeline("rendu-feerique", o.camera);
      attached = true;
      applyQuality(quality);
      systems.forEach(s => { if (s.emitRate > 0) s.start(); });
      sway.forEach(p => { p.isEnabled = quality !== "basse"; p.markAllDefinesAsDirty(); });
    } else {
      o.sun.diffuse = old.sunDiffuse.clone();
      o.sun.intensity = old.sunIntensity;
      o.sky.diffuse = old.skyDiffuse.clone();
      o.sky.groundColor = old.skyGround.clone();
      o.sky.intensity = old.skyIntensity;
      o.shadows.setDarkness(old.darkness);
      crystalOld.forEach(({ m, intensity, color }) => { m.emissiveIntensity = intensity; m.emissiveColor = color.clone(); });
      if (attached) scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline("rendu-feerique", o.camera);
      attached = false;
      // Sans le pipeline, les matériaux refont eux-mêmes la conversion de couleurs, comme avant.
      pipeline.imageProcessingEnabled = false;
      scene.imageProcessingConfiguration.applyByPostProcess = false;
      systems.forEach(s => s.stop());
      sway.forEach(p => { p.isEnabled = false; p.markAllDefinesAsDirty(); });
    }
  }

  // --- Animation et réglage automatique de la qualité ------------------------------------------
  let t = 0, fpsSum = 0, fpsN = 0, fpsClock = 0, warmup = 6;
  const obs = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    t += dt;
    if (!enabled) return;
    if (blend < 1) {
      blend = Math.min(1, blend + dt / 5); // 5 s de transition vers la palette de la Voie
      const k = blend * blend * (3 - 2 * blend);
      mixPalette(k);
      applyPalette();
    }
    sway.forEach(p => { p.time = t; });
    const pulse = 1.5 + Math.sin(t * 2.1) * 0.45 + Math.sin(t * 5.3) * 0.12;
    crystalOld.forEach(({ m }) => { m.emissiveIntensity = pulse; });
    if (!autoQuality || quality === "basse") return;
    warmup -= dt;
    if (warmup > 0) return;
    fpsSum += engine.getFps(); fpsN++; fpsClock += dt;
    if (fpsClock >= 4) {
      const avg = fpsSum / fpsN;
      fpsSum = 0; fpsN = 0; fpsClock = 0;
      if (avg < 40) { applyQuality(quality === "haute" ? "moyenne" : "basse"); systems.forEach(s => { if (s.emitRate === 0) s.stop(); }); warmup = 3; }
    }
  });

  setEnabled(params.get("rendu") !== "ancien");
  (window as unknown as { __aetherAmbiance?: unknown }).__aetherAmbiance = { systems, pipeline };

  return {
    get enabled() { return enabled; },
    get quality() { return quality; },
    get voie() { return voie; },
    toggle() { setEnabled(!enabled); return enabled; },
    /** Change l'ambiance pour une Voie ; `instant` : sans transition (chargement). */
    setVoie(next: Voie, instant = false) {
      if (next === voie) return;
      from = { ...pal, sun: pal.sun.clone(), sky: pal.sky.clone(), ground: pal.ground.clone(), vignette: pal.vignette.clone(), crystal: pal.crystal.clone() };
      to = PALETTES[next];
      voie = next;
      blend = instant ? 1 : 0;
      if (instant) { mixPalette(1); if (enabled) applyPalette(); }
      applyVoieParticles();
      if (enabled) applyQuality(quality);
    },
    /** Souillure (0-100) de la Voie du Sceau : quantité de cendres dans l'air. */
    setTaint(value: number) {
      const next = Math.round(Math.max(0, Math.min(100, value)) / 5) * 5;
      if (next === taint) return;
      taint = next;
      if (enabled && voie === "sceau") applyQuality(quality);
    },
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      systems.forEach(s => s.dispose());
      pipeline.dispose();
      glowTex.dispose(); petalTex.dispose();
    },
  };
}
