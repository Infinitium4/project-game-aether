// Décor du prototype : ciel en dégradé, mer de nuages animée sous l'île et nuages qui dérivent.
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector2, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";

/** Réglages du décor, en mètres et en secondes. */
export const BACKDROP = {
  seaLevel: -150, // l'île descend jusqu'à environ -108 m
  wind: new Vector3(3.2, 0, 1.1), // vitesse de dérive des nuages (m/s)
  puffs: 22,
  horizon: new Color3(0.86, 0.9, 0.95),
  zenith: new Color3(0.3, 0.52, 0.84),
  sunGlow: new Color3(1.0, 0.86, 0.62),
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

Effect.ShadersStore.aetherSkyVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = worldViewProjection * vec4(position, 1.0);
  gl_Position = p.xyww; // toujours au fond
}`;

Effect.ShadersStore.aetherSkyFragmentShader = `
precision highp float;
varying vec3 vDir;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 sunGlow;
uniform vec3 sunDir;
uniform vec3 band;
uniform float bandAmt;
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, -1.0, 1.0);
  vec3 sky = mix(horizon, zenith, pow(max(up, 0.0), 0.55));
  // Rendu féerique : une bande rose-violet entre l'horizon doré et le zénith.
  sky = mix(sky, band, bandAmt * smoothstep(0.0, 0.12, up) * (1.0 - smoothstep(0.12, 0.5, up)));
  // Sous l'horizon : la même brume que l'horizon des nuages.
  sky = mix(sky, horizon * vec3(0.97, 0.96, 1.0), smoothstep(0.0, -0.08, up));
  float s = max(dot(d, -sunDir), 0.0);
  sky += sunGlow * (pow(s, 6.0) * 0.25 + pow(s, 64.0) * 0.5 + pow(s, 900.0) * 2.0);
  gl_FragColor = vec4(sky, 1.0);
}`;

Effect.ShadersStore.aetherCloudSeaVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vWorld;
void main() {
  vec4 w = world * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = viewProjection * w;
}`;

Effect.ShadersStore.aetherCloudSeaFragmentShader = `
precision highp float;
varying vec3 vWorld;
uniform vec3 cameraPosition;
uniform vec3 horizon;
uniform vec3 sunGlow;
uniform vec3 sunDir;
uniform vec2 wind;
uniform float time;
uniform vec3 cShadow;
uniform vec3 cLit;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  vec2 p = vWorld.xz * 0.006;
  vec2 drift = wind * time * 0.006;
  // Deux couches qui glissent à des vitesses différentes : les nuages bougent et se déforment.
  float n = fbm(p - drift) * 0.65 + fbm(p * 1.7 - drift * 1.6 + 3.1) * 0.35;
  // Relief simulé : le côté tourné vers le soleil est plus clair.
  float e = 0.02;
  float nx = fbm(p + vec2(e, 0.0) - drift) - fbm(p - vec2(e, 0.0) - drift);
  float nz = fbm(p + vec2(0.0, e) - drift) - fbm(p - vec2(0.0, e) - drift);
  vec3 normal = normalize(vec3(-nx * 6.0, 1.0, -nz * 6.0));
  float light = clamp(dot(normal, -sunDir) * 0.6 + 0.5, 0.0, 1.0);
  vec3 shadow = cShadow;
  vec3 lit = cLit;
  vec3 col = mix(shadow, lit, smoothstep(0.32, 0.72, n) * 0.7 + light * 0.3);
  col += sunGlow * pow(light, 8.0) * 0.12;
  // Au loin, la mer de nuages se fond dans l'horizon.
  float dist = length(vWorld.xz - cameraPosition.xz);
  col = mix(col, horizon, smoothstep(250.0, 1700.0, dist));
  gl_FragColor = vec4(col, 1.0);
}`;

export function createBackdrop(scene: Scene, sunDirection: Vector3) {
  const sunDir = sunDirection.normalizeToNew();
  scene.clearColor = Color4.FromColor3(BACKDROP.horizon, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR; // : les nuages lointains s'estompent
  scene.fogColor = BACKDROP.horizon;
  scene.fogStart = 600;
  scene.fogEnd = 2800;

  // --- Ciel ---------------------------------------------------------------------------------
  const sky = CreateSphere("ciel-voute", { diameter: 2, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
  sky.infiniteDistance = true;
  sky.isPickable = false;
  sky.applyFog = false;
  sky.scaling.setAll(1000);
  const skyMat = new ShaderMaterial("ciel-mat", scene, "aetherSky", {
    attributes: ["position"],
    uniforms: ["worldViewProjection", "zenith", "horizon", "sunGlow", "sunDir", "band", "bandAmt"],
  });
  skyMat.backFaceCulling = false;
  skyMat.disableDepthWrite = true;
  skyMat.setColor3("zenith", BACKDROP.zenith);
  skyMat.setColor3("horizon", BACKDROP.horizon);
  skyMat.setColor3("sunGlow", BACKDROP.sunGlow);
  skyMat.setVector3("sunDir", sunDir);
  sky.material = skyMat;
  sky.renderingGroupId = 0;
  sky.alphaIndex = -1;

  // --- Mer de nuages --------------------------------------------------------------------------
  const sea = CreateGround("mer-de-nuages", { width: 5000, height: 5000, subdivisions: 1 }, scene);
  sea.position.y = BACKDROP.seaLevel;
  sea.isPickable = false;
  const seaMat = new ShaderMaterial("mer-de-nuages-mat", scene, "aetherCloudSea", {
    attributes: ["position"],
    uniforms: ["world", "viewProjection", "cameraPosition", "horizon", "sunGlow", "sunDir", "wind", "time", "cShadow", "cLit"],
  });
  seaMat.setColor3("horizon", BACKDROP.horizon);
  seaMat.setColor3("sunGlow", BACKDROP.sunGlow);
  seaMat.setVector3("sunDir", sunDir);
  seaMat.setVector2("wind", new Vector2(BACKDROP.wind.x, BACKDROP.wind.z));
  sea.material = seaMat;

  // --- Nuages qui dérivent -----------------------------------------------------------------
  const puffMat = new StandardMaterial("nuage-mat", scene);
  puffMat.diffuseColor = new Color3(1, 1, 1);
  puffMat.emissiveColor = new Color3(0.4, 0.42, 0.52);
  puffMat.specularColor = Color3.Black();

  const LIMIT = 900; // au-delà, un nuage repart de l'autre côté
  const puffs: Mesh[] = [];
  for (let i = 0; i < BACKDROP.puffs; i++) {
    const parts: Mesh[] = [];
    const size = rand(14, 32);
    const blobs = Math.floor(rand(4, 8));
    for (let b = 0; b < blobs; b++) {
      const s = CreateSphere(`nuage-${i}-${b}`, { diameter: size * rand(0.7, 1.3), segments: 10 }, scene);
      s.position.set(rand(-1, 1) * size * 1.2, rand(0, 0.35) * size, rand(-0.6, 0.6) * size);
      parts.push(s);
    }
    const puff = Mesh.MergeMeshes(parts, true)!;
    puff.name = `nuage-${i}`;
    puff.scaling.y = 0.55; // dessous aplati
    puff.material = puffMat;
    puff.isPickable = false;
    // Assez loin pour ne jamais gêner la construction : autour et en dessous de l'île.
    const a = rand(0, Math.PI * 2);
    const r = rand(170, LIMIT);
    const high = r > 420 && Math.random() < 0.35;
    puff.position.set(Math.cos(a) * r, high ? rand(20, 90) : rand(BACKDROP.seaLevel + 5, -70), Math.sin(a) * r);
    puff.metadata = { speed: rand(0.7, 1.3), bob: rand(0, 6) };
    puffs.push(puff);
  }

  /** Couleurs du décor : « classique » (rendu d'origine) ou « féerique » (fin d'après-midi doré). */
  const PALETTES = {
    classique: {
      zenith: BACKDROP.zenith, horizon: BACKDROP.horizon, sunGlow: BACKDROP.sunGlow,
      band: BACKDROP.horizon, bandAmt: 0, cShadow: new Color3(0.52, 0.57, 0.78), cLit: new Color3(1.0, 0.98, 0.95),
      puff: new Color3(0.4, 0.42, 0.52), puffDiffuse: new Color3(1, 1, 1),
    },
    feerique: {
      zenith: new Color3(0.16, 0.36, 0.82), horizon: new Color3(1.0, 0.84, 0.72), sunGlow: new Color3(1.0, 0.74, 0.4),
      band: new Color3(0.98, 0.66, 0.78), bandAmt: 0.55, cShadow: new Color3(0.46, 0.38, 0.74), cLit: new Color3(1.0, 0.84, 0.76),
      puff: new Color3(0.62, 0.48, 0.6), puffDiffuse: new Color3(1, 0.9, 0.86),
    },
  };
  function setPalette(name: keyof typeof PALETTES) {
    const p = PALETTES[name];
    skyMat.setColor3("zenith", p.zenith);
    skyMat.setColor3("horizon", p.horizon);
    skyMat.setColor3("sunGlow", p.sunGlow);
    skyMat.setColor3("band", p.band);
    skyMat.setFloat("bandAmt", p.bandAmt);
    seaMat.setColor3("horizon", p.horizon);
    seaMat.setColor3("sunGlow", p.sunGlow);
    seaMat.setColor3("cShadow", p.cShadow);
    seaMat.setColor3("cLit", p.cLit);
    puffMat.emissiveColor = p.puff;
    puffMat.diffuseColor = p.puffDiffuse;
    scene.clearColor = Color4.FromColor3(p.horizon, 1);
    scene.fogColor = p.horizon;
  }
  setPalette("classique");

  let floorY = BACKDROP.seaLevel;
  let time = 0;
  const obs = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1);
    time += dt;
    seaMat.setFloat("time", time);
    const cam = scene.activeCamera?.globalPosition ?? Vector3.Zero();
    seaMat.setVector3("cameraPosition", cam);
    for (const p of puffs) {
      const m = p.metadata as { speed: number; bob: number };
      p.position.x += BACKDROP.wind.x * m.speed * dt;
      p.position.z += BACKDROP.wind.z * m.speed * dt;
      p.position.y += Math.sin(time * 0.2 + m.bob) * 0.01;
      const r = Math.hypot(p.position.x, p.position.z);
      if (r > LIMIT) { p.position.x *= -0.98; p.position.z *= -0.98; }
      // Éviter qu'un nuage traverse l'île : on le repousse sous elle.
      if (r < 140 && p.position.y > floorY + 35 && p.position.y < 0) p.position.y = floorY + 30;
    }
  });

  return {
    setPalette,
    /** Place la mer de nuages sous l'île (à appeler une fois l'île chargée). */
    setSeaLevel(y: number) {
      const dy = y - sea.position.y;
      sea.position.y = y;
      puffs.forEach(p => { if (p.position.y < -60) p.position.y += dy; });
      floorY = y;
    },
    dispose() {
      scene.onBeforeRenderObservable.remove(obs);
      [sky, sea, ...puffs].forEach(m => m.dispose(false, true));
      puffMat.dispose();
    },
  };
}
