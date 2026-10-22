import * as THREE from 'three';
import type { RenderStyle } from '../../shared/settings';
import type { GraphicsQuality } from './AdaptiveResolution';

export type RenderBackend = 'webgpu' | 'webgl2';

/** Sous-ensemble commun de WebGLRenderer et WebGPURenderer utilisé par le jeu. */
export interface GameRenderer {
  readonly domElement: HTMLCanvasElement;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setPixelRatio(ratio: number): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

export interface RendererHandle {
  renderer: GameRenderer;
  backend: RenderBackend;
}

/** Toon : couleurs plates sans tone mapping. Réaliste : ACES. */
function applyLook(r: { toneMapping: THREE.ToneMapping; toneMappingExposure: number }, style: RenderStyle): void {
  r.toneMapping = style === 'toon' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.9;
}

async function tryWebGpu(style: RenderStyle, quality: GraphicsQuality): Promise<GameRenderer | null> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return null;
  try {
    if (!(await gpu.requestAdapter())) return null;
    const { WebGPURenderer } = await import('three/webgpu');
    const renderer = new WebGPURenderer({ antialias: quality !== 'performance' });
    await renderer.init();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    applyLook(renderer, style);
    return renderer as unknown as GameRenderer;
  } catch (err) {
    console.warn('[renderer] WebGPU indisponible, fallback WebGL2', err);
    return null;
  }
}

export async function createRenderer(style: RenderStyle, quality: GraphicsQuality = 'auto'): Promise<RendererHandle> {
  const gpu = await tryWebGpu(style, quality);
  if (gpu) return { renderer: gpu, backend: 'webgpu' };

  const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'performance', powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  applyLook(renderer, style);
  return { renderer, backend: 'webgl2' };
}
