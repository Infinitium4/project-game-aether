import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import type { MapDef, Surface } from './mapTypes';
import { arenaBatches } from './arenaBatches';
import type { GraphicsQuality } from '../engine/AdaptiveResolution';
import { createSurfaceMaterial, createToonMaterial, disposeToonGradient } from './surfaces';

interface Look {
  skyStops: [number, string][];
  fog: number;
  fogRange: [number, number];
  hemi: [number, number, number];
  sun: [number, number];
}

const LOOKS: Record<RenderStyle, Look> = {
  realistic: {
    skyStops: [[0, '#5f7388'], [0.45, '#9eacb8'], [0.5, '#b4bcc2'], [0.52, '#4a4f54'], [1, '#2a2d30']],
    fog: 0xaeb6bd,
    fogRange: [30, 120],
    hemi: [0xb9c7d6, 0x3a3630, 1.0],
    sun: [0xffe7c4, 3.4],
  },
  toon: {
    skyStops: [[0, '#2f8cff'], [0.35, '#6fc3ff'], [0.5, '#d8f3ff'], [0.52, '#7fd08a'], [1, '#4aa56a']],
    fog: 0xd8f3ff,
    fogRange: [45, 170],
    hemi: [0xffffff, 0xaec2ff, 1.6],
    sun: [0xfff2d8, 2.6],
  },
};

/** Above this map size, the shadow projection follows the player. */
const FOLLOW_ABOVE = 70;
const SHADOW_HALF = 70;

function createSkyTexture(stops: [number, string][]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(canvas);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Dépôt industriel. Deux rendus : réaliste (PBR procédural, brume, ACES)
 * ou toon (couleurs vives, paliers de lumière, contours par « coque inversée »).
 */
export class Arena {
  /** Tous les maillages de la carte (instanciés ou non) : cibles des tirs. */
  readonly meshes: THREE.Mesh[] = [];
  private objects: THREE.Object3D[] = [];
  private disposables: { dispose(): void }[] = [];
  private lights: THREE.Light[];
  private sun: THREE.DirectionalLight;
  private following: boolean;

  constructor(readonly scene: THREE.Scene, private readonly style: RenderStyle, map: MapDef, quality: GraphicsQuality = 'auto') {
    const look = LOOKS[style];
    const sky = createSkyTexture(look.skyStops);
    scene.background = sky;
    scene.fog = new THREE.Fog(look.fog, look.fogRange[0], look.fogRange[1]);
    this.disposables.push(sky);

    const hemi = new THREE.HemisphereLight(look.hemi[0], look.hemi[1], look.hemi[2] * (map.ambientBoost ?? 1));
    const sun = new THREE.DirectionalLight(look.sun[0], look.sun[1]);
    sun.castShadow = true;
    const shadowSize = quality === 'quality' ? 4096 : quality === 'performance' ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    const sc = sun.shadow.camera;
    // grandes cartes : l'ombre ne couvre qu'une zone autour du joueur (voir followShadow)
    this.following = Math.max(map.halfX, map.halfZ) > FOLLOW_ABOVE;
    if (this.following) {
      sc.left = sc.bottom = -SHADOW_HALF;
      sc.right = sc.top = SHADOW_HALF;
      sc.near = 1;
      sc.far = 160;
      sun.position.set(-44, 40, 28);
      scene.add(sun.target);
      this.objects.push(sun.target);
    } else {
      sun.position.set(-22, 20, 14);
      sc.left = -map.halfX - 6;
      sc.right = map.halfX + 6;
      sc.top = map.halfZ + 6;
      sc.bottom = -map.halfZ - 6;
      sc.near = 1;
      sc.far = 90;
    }
    scene.add(hemi, sun);
    this.lights = [hemi, sun];
    this.sun = sun;

    const outline = style === 'toon' ? new THREE.MeshBasicMaterial({ color: 0x14182a, side: THREE.BackSide }) : null;
    if (outline) this.disposables.push(outline);

    const materials = new Map<Surface, ReturnType<typeof createSurfaceMaterial>>();
    let seed = 1;
    for (const batch of arenaBatches(map.blocks, !!outline)) {
      let mat = materials.get(batch.surface);
      if (!mat) {
        mat = style === 'toon' ? createToonMaterial(batch.surface) : createSurfaceMaterial(batch.surface, seed++ * 7919);
        materials.set(batch.surface, mat);
        this.disposables.push(mat.material, ...mat.textures);
      }
      const main = new THREE.Mesh(batch.geometry, mat.material);
      main.castShadow = batch.castShadow; main.receiveShadow = true;
      main.updateMatrix(); main.matrixAutoUpdate = false;
      scene.add(main); this.meshes.push(main); this.objects.push(main);
      this.disposables.push(batch.geometry);
      if (batch.hull && outline) {
        const hull = new THREE.Mesh(batch.hull, outline);
        hull.updateMatrix(); hull.matrixAutoUpdate = false;
        scene.add(hull); this.objects.push(hull); this.disposables.push(batch.hull);
      }
    }
  }

  /** Recentre la zone d'ombre du soleil sur le joueur (grandes cartes uniquement). */
  followShadow(x: number, z: number): void {
    if (!this.following) return;
    const snap = 0.5;
    const tx = Math.round(x / snap) * snap;
    const tz = Math.round(z / snap) * snap;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx - 44, 40, tz + 28);
  }

  dispose(): void {
    this.scene.remove(...this.objects, ...this.lights);
    this.lights.forEach((l) => l.dispose());
    this.disposables.forEach((d) => d.dispose());
    if (this.style === 'toon') disposeToonGradient();
    this.scene.background = null;
    this.scene.fog = null;
  }
}
