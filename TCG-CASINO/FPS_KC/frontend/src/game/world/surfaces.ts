import * as THREE from 'three';
import type { Surface } from './mapTypes';

/** Taille réelle (m) couverte par une répétition de texture. */
export const TILE_METERS = 3;
const SIZE = 256;

interface SurfaceSpec {
  base: string;
  roughness: number;
  metalness: number;
  /** < 1 : matériau translucide (vitrages) */
  opacity?: number;
  paint(ctx: CanvasRenderingContext2D, rand: () => number): void;
}

function plain(base: string, roughness: number, metalness: number, noise = 0.15, opacity?: number): SurfaceSpec {
  return {
    base,
    roughness,
    metalness,
    opacity,
    paint(ctx, rand) {
      blotches(ctx, rand, 12, 'rgba(0,0,0,0.12)');
      speckle(ctx, rand, 2500, 0.03, noise, false);
      speckle(ctx, rand, 1200, 0.03, noise, true);
    },
  };
}

/** PRNG déterministe : mêmes textures à chaque lancement. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(ctx: CanvasRenderingContext2D, rand: () => number, count: number, minA: number, maxA: number, light: boolean): void {
  for (let i = 0; i < count; i++) {
    const a = minA + rand() * (maxA - minA);
    ctx.fillStyle = light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    const s = 1 + rand() * 2;
    ctx.fillRect(rand() * SIZE, rand() * SIZE, s, s);
  }
}

function blotches(ctx: CanvasRenderingContext2D, rand: () => number, count: number, color: string): void {
  for (let i = 0; i < count; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 15 + rand() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function container(base: string): SurfaceSpec {
  return {
    base,
    roughness: 0.55,
    metalness: 0.7,
    paint(ctx, rand) {
      // ondulations verticales de la tôle
      for (let x = 0; x < SIZE; x += 16) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x, 0, 4, SIZE);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(x + 8, 0, 3, SIZE);
      }
      blotches(ctx, rand, 10, 'rgba(60,35,20,0.35)');
      // coulures de rouille
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = `rgba(110,55,25,${0.1 + rand() * 0.2})`;
        ctx.fillRect(rand() * SIZE, rand() * SIZE * 0.6, 1 + rand() * 2, 20 + rand() * 90);
      }
      speckle(ctx, rand, 1500, 0.05, 0.25, false);
    },
  };
}

const SPECS: Record<Surface, SurfaceSpec> = {
  asphalt: {
    base: '#36383b',
    roughness: 0.95,
    metalness: 0,
    paint(ctx, rand) {
      blotches(ctx, rand, 14, 'rgba(0,0,0,0.25)');
      blotches(ctx, rand, 8, 'rgba(255,255,255,0.05)');
      speckle(ctx, rand, 5000, 0.05, 0.3, true);
      speckle(ctx, rand, 5000, 0.05, 0.3, false);
    },
  },
  concrete: {
    base: '#8b8a85',
    roughness: 0.92,
    metalness: 0,
    paint(ctx, rand) {
      blotches(ctx, rand, 22, 'rgba(60,58,52,0.22)');
      blotches(ctx, rand, 12, 'rgba(255,255,255,0.10)');
      speckle(ctx, rand, 3500, 0.05, 0.25, false);
      speckle(ctx, rand, 2000, 0.05, 0.2, true);
    },
  },
  wood: {
    base: '#7d6140',
    roughness: 0.85,
    metalness: 0,
    paint(ctx, rand) {
      for (let y = 0; y < SIZE; y += 2) {
        ctx.fillStyle = `rgba(30,18,6,${0.05 + rand() * 0.2})`;
        ctx.fillRect(0, y, SIZE, 1);
      }
      for (let y = 0; y < SIZE; y += 64) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0, y, SIZE, 2);
      }
      speckle(ctx, rand, 800, 0.05, 0.2, false);
    },
  },
  containerBlue: container('#2d4258'),
  containerRust: container('#74402e'),
  containerGreen: container('#3b5239'),
  containerGrey: container('#5d6266'),
  glass: plain('#86a6b8', 0.08, 0.1, 0.04, 0.32),
  facade: plain('#8d969c', 0.6, 0.45),
  tile: {
    base: '#bcbbb4',
    roughness: 0.4,
    metalness: 0,
    paint(ctx, rand) {
      speckle(ctx, rand, 1500, 0.03, 0.1, false);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < SIZE; i += 64) {
        ctx.fillRect(i, 0, 2, SIZE);
        ctx.fillRect(0, i, SIZE, 2);
      }
    },
  },
  wallWhite: plain('#dedcd5', 0.9, 0, 0.08),
  carpet: plain('#3b4762', 1, 0, 0.25),
  dark: plain('#2a2d32', 0.5, 0.6, 0.1),
  grass: {
    base: '#4e7a38',
    roughness: 1,
    metalness: 0,
    paint(ctx, rand) {
      blotches(ctx, rand, 24, 'rgba(20,50,10,0.3)');
      blotches(ctx, rand, 14, 'rgba(150,190,80,0.18)');
      speckle(ctx, rand, 6000, 0.05, 0.3, false);
    },
  },
  hedge: plain('#2f5a2c', 1, 0, 0.3),
  leaf: plain('#3f7d3a', 1, 0, 0.3),
  line: plain('#e8e8e0', 0.9, 0, 0.05),
  water: {
    base: '#3f7391',
    roughness: 0.05,
    metalness: 0.2,
    opacity: 0.78,
    paint(ctx, rand) {
      for (let i = 0; i < 70; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.04 + rand() * 0.08})`;
        ctx.fillRect(rand() * SIZE, rand() * SIZE, 20 + rand() * 60, 1 + rand() * 2);
      }
    },
  },
  stone: {
    base: '#c8bca2',
    roughness: 0.9,
    metalness: 0,
    paint(ctx, rand) {
      blotches(ctx, rand, 16, 'rgba(90,70,40,0.16)');
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      for (let y = 0; y < SIZE; y += 32) {
        ctx.fillRect(0, y, SIZE, 2);
        for (let x = ((y / 32) % 2) * 64; x < SIZE; x += 128) ctx.fillRect(x, y, 2, 32);
      }
      speckle(ctx, rand, 2500, 0.03, 0.15, false);
    },
  },
  basin: {
    base: '#46535c',
    roughness: 0.12,
    metalness: 0.3,
    paint(ctx, rand) {
      // dalles de granite en triangles, reflets de ciel
      for (let i = 0; i < 40; i++) {
        ctx.beginPath();
        ctx.moveTo(rand() * SIZE, rand() * SIZE);
        ctx.lineTo(rand() * SIZE, rand() * SIZE);
        ctx.lineTo(rand() * SIZE, rand() * SIZE);
        ctx.closePath();
        const g = 40 + rand() * 70;
        ctx.fillStyle = `rgba(${g},${g + 8},${g + 16},0.6)`;
        ctx.fill();
      }
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = `rgba(150,190,230,${0.1 + rand() * 0.15})`;
        ctx.fillRect(rand() * SIZE, rand() * SIZE, 40 + rand() * 80, 6 + rand() * 14);
      }
    },
  },
  rampart: plain('#8d8372', 0.95, 0, 0.2),
  slate: plain('#4d5662', 0.7, 0.1, 0.1),
  cobble: {
    base: '#8b857a',
    roughness: 0.95,
    metalness: 0,
    paint(ctx, rand) {
      blotches(ctx, rand, 18, 'rgba(0,0,0,0.14)');
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      for (let y = 0; y < SIZE; y += 16) {
        ctx.fillRect(0, y, SIZE, 2);
        for (let x = ((y / 16) % 2) * 16; x < SIZE; x += 32) ctx.fillRect(x, y, 2, 16);
      }
      speckle(ctx, rand, 3000, 0.04, 0.2, true);
    },
  },
};

export interface SurfaceMaterial {
  material: THREE.Material;
  textures: THREE.Texture[];
}

function makeTexture(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Matériau PBR avec texture procédurale (couleur + relief). Aucune ressource externe. */
export function createSurfaceMaterial(surface: Surface, seed: number): SurfaceMaterial {
  const spec = SPECS[surface];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, SIZE, SIZE);
  spec.paint(ctx, rng(seed));

  // relief : luminance de la texture couleur
  const bump = document.createElement('canvas');
  bump.width = bump.height = SIZE;
  const bctx = bump.getContext('2d')!;
  bctx.filter = 'grayscale(1) contrast(1.4)';
  bctx.drawImage(canvas, 0, 0);

  const map = makeTexture(canvas, true);
  const bumpMap = makeTexture(bump, false);
  const material = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 1.2,
    roughness: spec.roughness,
    metalness: spec.metalness,
    ...(spec.opacity !== undefined ? { transparent: true, opacity: spec.opacity, depthWrite: false } : {}),
  });
  return { material, textures: [map, bumpMap] };
}

/**
 * Boîte dont les UV suivent les dimensions réelles : la texture garde la même
 * densité (TILE_METERS par répétition) quelle que soit la taille du bloc.
 */
export function createBoxGeometry(sx: number, sy: number, sz: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv!;
  // ordre des faces de BoxGeometry : +x, -x, +y, -y, +z, -z (4 sommets chacune)
  const dims: [number, number][] = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let face = 0; face < 6; face++) {
    const [w, h] = dims[face]!;
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      uv.setXY(i, (uv.getX(i) * w) / TILE_METERS, (uv.getY(i) * h) / TILE_METERS);
    }
  }
  uv.needsUpdate = true;
  return g;
}

// ---------------------------------------------------------------------------
// Rendu toon : couleurs vives, paliers de lumière nets, motifs plats.
// ---------------------------------------------------------------------------

const TOON_COLORS: Record<Surface, [string, string]> = {
  asphalt: ['#5d6b8c', '#68779a'],
  concrete: ['#efe3c8', '#e3d4b2'],
  wood: ['#f0b25e', '#d9983f'],
  containerBlue: ['#3b86ff', '#2f72e0'],
  containerRust: ['#ff7b45', '#e8652f'],
  containerGreen: ['#3fcf86', '#2fb572'],
  containerGrey: ['#a4b2cc', '#8d9cb8'],
  glass: ['#a9defc', '#a9defc'],
  facade: ['#a8bad0', '#9aaec7'],
  tile: ['#f6f1e6', '#e8e1d0'],
  wallWhite: ['#ffffff', '#f0f0f8'],
  carpet: ['#5f77dd', '#516acb'],
  dark: ['#3a4264', '#323a58'],
  grass: ['#72d46c', '#64c35f'],
  hedge: ['#3fae5a', '#38a053'],
  leaf: ['#58d570', '#4bc464'],
  line: ['#ffffff', '#ffffff'],
  water: ['#53c8ff', '#46b9f2'],
  stone: ['#f4e5bf', '#e8d6a8'],
  cobble: ['#dccfb4', '#cdc0a0'],
  basin: ['#59b8f0', '#7fd0ff'],
  rampart: ['#c8b48e', '#b8a47e'],
  slate: ['#5a6fb0', '#4f63a3'],
};

const CHECKER = new Set<Surface>(['asphalt', 'concrete', 'tile', 'grass', 'cobble', 'stone']);
const TOON_OPACITY: Partial<Record<Surface, number>> = { glass: 0.38, water: 0.72 };

let gradient: THREE.DataTexture | null = null;

/** Rampe de lumière à 3 paliers, sans interpolation (le look « cel shading »). */
export function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export function disposeToonGradient(): void {
  gradient?.dispose();
  gradient = null;
}

export function createToonMaterial(surface: Surface): SurfaceMaterial {
  const [a, b] = TOON_COLORS[surface];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = b;
  if (CHECKER.has(surface)) {
    // damier : lecture claire de l'échelle au sol
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) ctx.fillRect(x * 64, y * 64, 64, 64);
  } else if (surface === 'wood') {
    for (let y = 0; y < SIZE; y += 64) ctx.fillRect(0, y, SIZE, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < SIZE; y += 32) ctx.fillRect(0, y, SIZE, 3);
  } else if (surface === 'water' || surface === 'basin') {
    for (let y = 0; y < SIZE; y += 48) ctx.fillRect(0, y, SIZE, 12);
  } else {
    // tôle ondulée : bandes verticales plates
    for (let x = 0; x < SIZE; x += 32) ctx.fillRect(x, 0, 16, SIZE);
  }
  const map = makeTexture(canvas, true);
  const material = new THREE.MeshToonMaterial({
    map,
    gradientMap: toonGradient(),
    ...(TOON_OPACITY[surface] !== undefined ? { transparent: true, opacity: TOON_OPACITY[surface], depthWrite: false } : {}),
  });
  return { material, textures: [map] };
}
