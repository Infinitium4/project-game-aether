import type { Aabb } from '../collision';
import type { ArenaBlock, MapDef, Surface, TargetSpot } from '../mapTypes';
import { Builder, type Gap } from './builder';

/**
 * « Grande Plaine » — carte de battle royale pour une dizaine de joueurs (≈ 180 × 180 m).
 *
 * Points d'intérêt : village central, zone industrielle (entrepôts, conteneurs, grue), fort sur plateau,
 * forêt avec cabanes, marais avec ponton et île, ferme (granges, silos, champs), station-service,
 * colline radio, dune, six miradors. Routes en anneau et en croix, falaises en bordure.
 * Les bâtiments sont enterables (porte) ; collines et plateaux se gravissent à pied (marches de 0,4 m).
 *
 * Repère : +X est, +Z sud, Y haut. Aucun multijoueur ici : la carte est jouable en entraînement
 * (cibles sur les routes, bots).
 */

const HALF = 90;
const RING = 66;
const ROAD = 8;

type Rect = { x0: number; x1: number; z0: number; z1: number };

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inside = (x: number, z: number, r: Rect, m = 0): boolean => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;

/** Zones occupées par un point d'intérêt (pas d'arbres ni de rochers aléatoires dedans). */
const POI: Rect[] = [
  { x0: -38, x1: 38, z0: -38, z1: 38 }, // village
  { x0: -85, x1: -25, z0: -85, z1: -25 }, // zone industrielle
  { x0: 23, x1: 82, z0: -82, z1: -23 }, // fort
  { x0: 26, x1: 84, z0: -22, z1: 52 }, // marais
  { x0: -5, x1: 78, z0: 18, z1: 86 }, // ferme
  { x0: -20, x1: 20, z0: -82, z1: -42 }, // colline radio
  { x0: -40, x1: 0, z0: 32, z1: 78 }, // dune
  { x0: -68, x1: -32, z0: -30, z1: -2 }, // station-service
  { x0: -86, x1: -32, z0: 0, z1: 84 }, // forêt (arbres posés à part)
];

/** Emprise des routes : anneau à ±66 et croix axes. */
function onRoad(x: number, z: number, m = 0): boolean {
  const h = ROAD / 2 + m;
  return (
    (Math.abs(Math.abs(x) - RING) < h && Math.abs(z) < RING + h) ||
    (Math.abs(Math.abs(z) - RING) < h && Math.abs(x) < RING + h) ||
    (Math.abs(x) < h && Math.abs(z) < HALF - 10) ||
    (Math.abs(z) < h && Math.abs(x) < HALF - 10)
  );
}

/** Pyramide d'ardoise (décor) faite de gradins qui rétrécissent. */
function roof(b: Builder, cx: number, cz: number, size: number, y0: number, steps: number): void {
  for (let k = 0; k < steps; k++) b.prop(cx, y0 + k * 1.6, cz, size * (1 - k * 0.28), 1.6, size * (1 - k * 0.28), 'slate');
}

type Door = 'n' | 's' | 'e' | 'w';

/** Maison enterable : murs de 3,2 m, une porte, fenêtres (décor), toit plein, mobilier. */
function house(b: Builder, cx: number, cz: number, w: number, d: number, door: Door, wall: Surface = 'wallWhite', roofS: Surface = 'slate'): void {
  const H = 3.2;
  const T = 0.3;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  const gap = (c: number): Gap[] => [[c - 0.8, c + 0.8]];
  b.wallX(z0, x0, x1, 0, H, T, wall, door === 'n' ? gap(cx) : [], 2.2);
  b.wallX(z1, x0, x1, 0, H, T, wall, door === 's' ? gap(cx) : [], 2.2);
  b.wallZ(x0, z0, z1, 0, H, T, wall, door === 'w' ? gap(cz) : [], 2.2);
  b.wallZ(x1, z0, z1, 0, H, T, wall, door === 'e' ? gap(cz) : [], 2.2);
  b.box(x0 - 0.3, x1 + 0.3, H, H + 0.3, z0 - 0.3, z1 + 0.3, roofS);
  // toit à deux gradins
  b.box(x0 + 0.2, x1 - 0.2, H + 0.3, H + 0.9, z0 + 0.2, z1 - 0.2, roofS);
  b.box(x0 + w * 0.2, x1 - w * 0.2, H + 0.9, H + 1.5, z0 + d * 0.2, z1 - d * 0.2, roofS);
  for (const dx of [-w / 4, w / 4]) {
    if (door !== 'n') b.box(cx + dx - 0.5, cx + dx + 0.5, 1.1, 2.2, z0 - T / 2 - 0.05, z0 - T / 2, 'dark', false);
    if (door !== 's') b.box(cx + dx - 0.5, cx + dx + 0.5, 1.1, 2.2, z1 + T / 2, z1 + T / 2 + 0.05, 'dark', false);
  }
  for (const dz of [-d / 4, d / 4]) {
    if (door !== 'w') b.box(x0 - T / 2 - 0.05, x0 - T / 2, 1.1, 2.2, cz + dz - 0.5, cz + dz + 0.5, 'dark', false);
    if (door !== 'e') b.box(x1 + T / 2, x1 + T / 2 + 0.05, 1.1, 2.2, cz + dz - 0.5, cz + dz + 0.5, 'dark', false);
  }
  b.prop(cx, 0, cz, 1.4, 0.75, 0.8, 'wood');
  b.prop(x0 + 1, 0, z0 + 1, 0.9, 0.9, 0.9, 'wood');
  // cheminée
  b.prop(x1 - 1.2, H + 0.3, z0 + 1.2, 0.8, 2.4, 0.8, 'stone');
  b.prop(x1 - 1.2, H + 2.7, z0 + 1.2, 1.1, 0.2, 1.1, 'dark');
  porch(b, door, cx, cz, x0, x1, z0, z1, T);
  // appuis et volets des fenêtres (décor)
  for (const dx of [-w / 4, w / 4]) {
    if (door !== 'n') trim(b, 'x', cx + dx, z0 - T / 2, -1);
    if (door !== 's') trim(b, 'x', cx + dx, z1 + T / 2, 1);
  }
  for (const dz of [-d / 4, d / 4]) {
    if (door !== 'w') trim(b, 'z', cz + dz, x0 - T / 2, -1);
    if (door !== 'e') trim(b, 'z', cz + dz, x1 + T / 2, 1);
  }
}

/** Appui de fenêtre et deux volets sur un mur (`axis` x : mur le long de X à la cote z `at`). */
function trim(b: Builder, axis: 'x' | 'z', c: number, at: number, side: -1 | 1): void {
  const a0 = side < 0 ? at - 0.14 : at;
  const a1 = side < 0 ? at : at + 0.14;
  const t0 = side < 0 ? at - 0.06 : at;
  const t1 = side < 0 ? at : at + 0.06;
  for (const [lo, hi, y0, y1, p0, p1, s] of [
    [c - 0.65, c + 0.65, 1.0, 1.1, a0, a1, 'concrete'],
    [c - 0.8, c - 0.55, 1.1, 2.2, t0, t1, 'wood'],
    [c + 0.55, c + 0.8, 1.1, 2.2, t0, t1, 'wood'],
  ] as const) {
    if (axis === 'x') b.box(lo, hi, y0, y1, p0, p1, s as Surface, false);
    else b.box(p0, p1, y0, y1, lo, hi, s as Surface, false);
  }
}

/** Perron, auvent et deux poteaux devant la porte. */
function porch(b: Builder, door: Door, cx: number, cz: number, x0: number, x1: number, z0: number, z1: number, T: number): void {
  const t = T / 2;
  if (door === 'n' || door === 's') {
    const s = door === 'n' ? -1 : 1;
    const wall = door === 'n' ? z0 - t * 1 : z1 + t;
    const out = (d: number): number => wall + s * d;
    b.box(cx - 1.3, cx + 1.3, 0, 0.15, Math.min(wall, out(0.9)), Math.max(wall, out(0.9)), 'concrete');
    b.box(cx - 1.4, cx + 1.4, 2.5, 2.65, Math.min(wall, out(1.3)), Math.max(wall, out(1.3)), 'wood');
    for (const k of [-1, 1]) b.prop(cx + k * 1.3, 0, out(1.2), 0.12, 2.5, 0.12, 'wood');
  } else {
    const s = door === 'w' ? -1 : 1;
    const wall = door === 'w' ? x0 - t : x1 + t;
    const out = (d: number): number => wall + s * d;
    b.box(Math.min(wall, out(0.9)), Math.max(wall, out(0.9)), 0, 0.15, cz - 1.3, cz + 1.3, 'concrete');
    b.box(Math.min(wall, out(1.3)), Math.max(wall, out(1.3)), 2.5, 2.65, cz - 1.4, cz + 1.4, 'wood');
    for (const k of [-1, 1]) b.prop(out(1.2), 0, cz + k * 1.3, 0.12, 2.5, 0.12, 'wood');
  }
}

/** Hangar : grande porte au sud, petite porte au nord, toit plat avec acrotère, palettes. */
function warehouse(b: Builder, cx: number, cz: number, w: number, d: number, h: number, wall: Surface): void {
  const T = 0.4;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  b.wallX(z1, x0, x1, 0, h, T, wall, [[cx - 3, cx + 3]], 4.5);
  b.wallX(z0, x0, x1, 0, h, T, wall, [[cx + w / 4 - 1, cx + w / 4 + 1]], 2.4);
  b.wallZ(x0, z0, z1, 0, h, T, wall);
  b.wallZ(x1, z0, z1, 0, h, T, wall);
  b.box(x0 - 0.2, x1 + 0.2, h, h + 0.4, z0 - 0.2, z1 + 0.2, 'concrete');
  b.box(x0 - 0.2, x1 + 0.2, h + 0.4, h + 1.2, z1 - 0.1, z1 + 0.2, 'concrete');
  b.box(x0 - 0.2, x1 + 0.2, h + 0.4, h + 1.2, z0 - 0.2, z0 + 0.1, 'concrete');
  for (let i = -2; i <= 2; i++) b.prop(cx + i * (w / 6), 0, cz - d / 4, 1.2, 1, 1.2, 'wood');
  b.prop(cx - w / 4, 0, cz + 1, 6, 2.6, 2.4, 'containerBlue');
  for (let k = -1; k <= 1; k++) b.prop(x0 - 0.9, 0, cz + k * 1.1, 0.8, 1, 0.8, 'containerRust');
}

function container(b: Builder, x: number, z: number, along: 'x' | 'z', color: Surface, stack = 1): void {
  for (let k = 0; k < stack; k++) {
    if (along === 'x') b.prop(x, k * 2.6, z, 12, 2.6, 2.4, color);
    else b.prop(x, k * 2.6, z, 2.4, 2.6, 12, color);
  }
}

/** Colline en gradins de 0,4 m (gravissable à pied depuis tous les côtés). */
function hill(b: Builder, cx: number, cz: number, size: number, steps: number, surface: Surface): void {
  for (let i = 1; i <= steps; i++) {
    const s = size - ((i - 1) * (size - 8)) / (steps - 1);
    b.prop(cx, 0, cz, s, 0.4 * i, s, surface);
  }
}

/** Mirador : 4 pieds, plateforme à 6 m avec garde-corps, escalier au sud (marches de 0,5 m). */
function tower(b: Builder, cx: number, cz: number): void {
  for (const dx of [-1.8, 1.8]) for (const dz of [-1.8, 1.8]) b.prop(cx + dx, 0, cz + dz, 0.4, 5, 0.4, 'wood');
  // plateforme épaisse : son bord descend jusqu'à la dernière marche (montée automatique)
  b.box(cx - 2.3, cx + 2.3, 5, 6, cz - 2.3, cz + 2.3, 'wood');
  b.wallX(cz - 2.2, cx - 2.2, cx + 2.2, 6, 7, 0.12, 'wood');
  b.wallZ(cx - 2.2, cz - 2.2, cz + 2.2, 6, 7, 0.12, 'wood');
  b.wallZ(cx + 2.2, cz - 2.2, cz + 2.2, 6, 7, 0.12, 'wood');
  b.wallX(cz + 2.2, cx - 2.2, cx + 2.2, 6, 7, 0.12, 'wood', [[cx - 0.8, cx + 0.8]]);
  for (let i = 1; i <= 11; i++) b.box(cx - 0.8, cx + 0.8, 0, 0.5 * i, cz + 2.3 + 0.8 * (11 - i), cz + 2.3 + 0.8 * (12 - i), 'wood');
}

/** Table d'armes (voir `weaponRacks`) : plateau de 3,8 m posé sur `y0`. */
function rackTable(b: Builder, x: number, y0: number, z: number): { x: number; y: number; z: number } {
  b.prop(x, y0, z, 3.8, 0.9, 0.9, 'wood');
  b.prop(x, y0 + 0.9, z, 3.9, 0.04, 1, 'dark', false);
  return { x, y: y0 + 0.94, z };
}

function terrain(b: Builder): void {
  const G = HALF + 8;
  b.box(-G, G, -2, 0, -G, G, 'grass');
  // falaises en bordure
  b.box(-G - 2, G + 2, 0, 14, -G, -HALF, 'rampart');
  b.box(-G - 2, G + 2, 0, 14, HALF, G, 'rampart');
  b.box(-G, -HALF, 0, 14, -HALF, HALF, 'rampart');
  b.box(HALF, G, 0, 14, -HALF, HALF, 'rampart');

  // routes : anneau et croix (décor), pointillés centraux
  const road = (x0: number, x1: number, z0: number, z1: number): void => b.box(x0, x1, 0, 0.03, z0, z1, 'asphalt', false);
  const h = ROAD / 2;
  for (const s of [-1, 1]) {
    road(s * RING - h, s * RING + h, -RING - h, RING + h);
    road(-RING - h, RING + h, s * RING - h, s * RING + h);
  }
  const arm = HALF - 10;
  road(-h, h, -arm, arm);
  road(-arm, arm, -h, h);
  for (let t = -arm + 2; t <= arm - 2; t += 7) {
    b.box(-0.1, 0.1, 0, 0.04, t, t + 3, 'line', false);
    b.box(t, t + 3, 0, 0.04, -0.1, 0.1, 'line', false);
  }
  for (const s of [-1, 1]) {
    for (let t = -RING; t <= RING; t += 7) {
      b.box(s * RING - 0.1, s * RING + 0.1, 0, 0.04, t, t + 3, 'line', false);
      b.box(t, t + 3, 0, 0.04, s * RING - 0.1, s * RING + 0.1, 'line', false);
    }
  }
}

function village(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  const specs: [number, number, number, number, Door][] = [
    [14, -12, 9, 8, 'w'], [14, -26, 9, 8, 'w'], [28, -12, 8, 8, 's'], [28, -26, 8, 8, 's'],
    [14, 12, 9, 8, 'w'], [14, 26, 9, 8, 'w'], [28, 12, 8, 8, 'n'], [28, 26, 8, 8, 'n'],
  ];
  const walls: Surface[] = ['wallWhite', 'stone', 'wallWhite', 'stone'];
  specs.forEach(([x, z, w, d, door], i) => {
    house(b, x, z, w, d, door, walls[i % 4]);
    const mirror: Door = door === 'w' ? 'e' : door;
    house(b, -x, z, w, d, mirror, walls[(i + 1) % 4], 'containerRust');
  });
  // fontaine au centre et quatre bancs autour
  b.prop(0, 0, 0, 5, 0.7, 5, 'basin');
  b.box(-2, 2, 0.7, 0.72, -2, 2, 'water', false);
  b.prop(0, 0.7, 0, 0.8, 2.2, 0.8, 'stone');
  b.prop(0, 2.9, 0, 2, 0.3, 2, 'basin');
  for (const s of [-1, 1]) {
    b.prop(s * 4.4, 0, 0, 0.5, 0.45, 1.8, 'wood');
    b.prop(s * 4.65, 0.45, 0, 0.1, 0.5, 1.8, 'wood');
  }
  racks.push(rackTable(b, 0, 0, 9));
  for (const [x, z] of [[-7, -7], [7, -7], [-7, 7]] as const) b.prop(x, 0, z, 1.8, 0.5, 0.5, 'wood');
  b.prop(7, 0, 7, 1.6, 1.1, 1.6, 'rampart');
}

function industrial(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  warehouse(b, -78, -84, 24, 14, 8, 'containerGrey');
  warehouse(b, -52, -84, 16, 14, 7, 'containerBlue');
  warehouse(b, -78, -56, 18, 12, 7, 'containerGrey');
  racks.push(rackTable(b, -78, 0, -52));
  container(b, -90, -70, 'x', 'containerRust', 2);
  container(b, -76, -70, 'x', 'containerGreen');
  container(b, -62, -70, 'x', 'containerBlue', 2);
  container(b, -48, -66, 'z', 'containerGrey');
  container(b, -92, -96, 'x', 'containerRust');
  // grue
  b.prop(-50, 0, -62, 1.6, 28, 1.6, 'containerRust');
  b.box(-64, -48, 27, 28.6, -62.8, -61.2, 'containerRust');
  b.prop(-64, 14, -62, 0.2, 14, 0.2, 'dark');
}

function fort(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  const cx = 70;
  const cz = -70;
  b.box(cx - 25, cx + 25, 0, 3.2, cz - 25, cz + 25, 'rampart');
  // rampes (7 marches de 0,4 m) sur les quatre côtés
  for (let i = 1; i <= 7; i++) {
    const top = 3.2 - 0.4 * i;
    const a = 25 + 1.2 * (i - 1);
    const c = 25 + 1.2 * i;
    b.box(cx + a, cx + c, 0, top, cz - 3, cz + 3, 'rampart');
    b.box(cx - c, cx - a, 0, top, cz - 3, cz + 3, 'rampart');
    b.box(cx - 3, cx + 3, 0, top, cz + a, cz + c, 'rampart');
    b.box(cx - 3, cx + 3, 0, top, cz - c, cz - a, 'rampart');
  }
  // enceinte avec quatre portes, tours d'angle, donjon
  const gate: Gap[] = [[cx - 3, cx + 3]];
  const gateZ: Gap[] = [[cz - 3, cz + 3]];
  b.wallX(cz - 22, cx - 22, cx + 22, 3.2, 8.2, 1.2, 'rampart', gate);
  b.wallX(cz + 22, cx - 22, cx + 22, 3.2, 8.2, 1.2, 'rampart', gate);
  b.wallZ(cx - 22, cz - 22, cz + 22, 3.2, 8.2, 1.2, 'rampart', gateZ);
  b.wallZ(cx + 22, cz - 22, cz + 22, 3.2, 8.2, 1.2, 'rampart', gateZ);
  for (const [tx, tz] of [[-20, -20], [20, -20], [-20, 20], [20, 20]] as const) {
    b.prop(cx + tx, 3.2, cz + tz, 8, 10, 8, 'rampart');
    roof(b, cx + tx, cz + tz, 8.4, 13.2, 3);
  }
  for (let p = -20; p <= 20; p += 2.4) {
    if (Math.abs(p) < 4) continue;
    b.box(cx + p, cx + p + 1.2, 8.2, 9.4, cz - 22.6, cz - 21.6, 'rampart');
    b.box(cx + p, cx + p + 1.2, 8.2, 9.4, cz + 21.6, cz + 22.6, 'rampart');
    b.box(cx - 22.6, cx - 21.6, 8.2, 9.4, cz + p, cz + p + 1.2, 'rampart');
    b.box(cx + 21.6, cx + 22.6, 8.2, 9.4, cz + p, cz + p + 1.2, 'rampart');
  }
  b.wallX(cz - 8, cx - 8, cx + 8, 3.2, 11.2, 0.8, 'stone');
  b.wallX(cz + 8, cx - 8, cx + 8, 3.2, 11.2, 0.8, 'stone', [[cx - 1.2, cx + 1.2]], 5.4);
  b.wallZ(cx - 8, cz - 8, cz + 8, 3.2, 11.2, 0.8, 'stone');
  b.wallZ(cx + 8, cz - 8, cz + 8, 3.2, 11.2, 0.8, 'stone');
  b.box(cx - 8.4, cx + 8.4, 11.2, 11.6, cz - 8.4, cz + 8.4, 'slate');
  roof(b, cx, cz, 14, 11.6, 3);
  racks.push(rackTable(b, cx, 3.2, cz + 16));
  b.prop(cx - 14, 3.2, cz + 12, 1.2, 1, 1.2, 'wood');
  b.prop(cx + 14, 3.2, cz - 12, 1.6, 1.1, 1.6, 'rampart');
}

function marsh(b: Builder): void {
  b.box(58, 100, 0, 0.02, -14, 24, 'water', false);
  b.box(102, 110, 0.02, 0.05, 14, 26, 'grass', false);
  // ponton sur pilotis
  b.box(58, 82, 0.3, 0.45, 8.5, 11.5, 'wood');
  for (let x = 60; x <= 82; x += 4) for (const z of [8.6, 11.4]) b.prop(x, 0, z, 0.2, 0.3, 0.2, 'wood');
  for (let x = 62; x <= 98; x += 6) b.prop(x, 0, -10 + ((x * 7) % 9), 0.15, 1.4, 0.15, 'hedge');
  for (const [x, z] of [[56, -14], [100, -16], [102, 22], [57, 24]] as const) b.prop(x, 0, z, 3, 1.8, 2.4, 'concrete');
}

function farm(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  warehouse(b, 50, 98, 20, 12, 7, 'wood');
  warehouse(b, 82, 98, 16, 12, 6, 'containerRust');
  racks.push(rackTable(b, 50, 0, 96));
  house(b, 30, 90, 9, 8, 'e', 'wallWhite', 'containerRust');
  for (const x of [66, 71]) b.prop(x, 0, 90, 4, 12, 4, 'containerGrey');
  for (let i = 0; i < 6; i++) b.prop(36 + i * 2.1, 0, 78 + (i % 2) * 1.8, 1.6, 1.4, 1.6, 'wood');
  for (let i = 0; i < 13; i++) b.box(16, 70, 0, 0.5, 52 + i * 2, 52.8 + i * 2, 'leaf', false);
}

function gasStation(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  const cx = -62;
  const cz = -15;
  for (const dx of [-6.5, 6.5]) for (const dz of [-3.5, 3.5]) b.prop(cx + dx, 0, cz + dz, 0.5, 5, 0.5, 'dark');
  b.box(cx - 7.5, cx + 7.5, 5, 5.4, cz - 4.5, cz + 4.5, 'facade');
  for (const x of [-65, -59]) for (const z of [-17, -13]) b.prop(x, 0, z, 0.6, 1.4, 0.6, 'dark');
  house(b, cx, -26, 10, 6, 's', 'wallWhite', 'facade');
  racks.push(rackTable(b, cx, 0, cz + 1.5));
  b.prop(-70, 0, -8, 4.2, 0.75, 1.8, 'containerBlue');
  b.prop(-70, 0.75, -8, 2.2, 0.5, 1.6, 'dark');
  b.prop(-53, 0, -10, 1.8, 0.75, 4.2, 'containerRust');
}

function highGround(b: Builder, racks: ReturnType<typeof rackTable>[]): void {
  // colline radio (11 gradins, sommet à 4,4 m) et son mât
  hill(b, -30, -60, 32, 11, 'grass');
  b.prop(-30, 4.4, -60, 1.2, 30, 1.2, 'dark');
  for (const y of [14, 22, 29]) b.box(-32.5, -27.5, 4.4 + y - 0.2, 4.4 + y, -60.1, -59.9, 'dark');
  racks.push(rackTable(b, -30, 4.4, -57.5));
}

/** Miradors répartis sur le pourtour. */
const TOWERS: [number, number][] = [[22, -46], [-40, 24], [-80, -14], [84, -8], [80, 46], [0, 72]];

/** Décalage de la forêt (grille d'arbres et cabanes) par rapport à son plan d'origine. */
const FOREST = { x: 18, z: -14 };

/** Emprises (avec marge) des bâtiments semés : les arbres les évitent. */
const placed: Rect[] = [];

/** Lampadaires le long de l'anneau, hors des points d'intérêt déjà bâtis. */
function lamps(b: Builder): void {
  const occ = b.blocks.filter((bl) => bl.box.maxY > 0.15).map((bl) => bl.box);
  const free = (x: number, z: number): boolean => !occ.some((o) => x > o.minX - 1 && x < o.maxX + 1 && z > o.minZ - 1 && z < o.maxZ + 1);
  const off = RING + ROAD / 2 + 1.5;
  for (const s of [-1, 1]) {
    for (let t = -RING + 6; t <= RING - 6; t += 16) {
      for (const [x, z] of [[s * off, t], [t, s * off]] as const) {
        if (!free(x, z)) continue;
        b.prop(x, 0, z, 0.16, 4.6, 0.16, 'dark');
        b.prop(x, 4.5, z, 0.9, 0.12, 0.12, 'dark');
        b.prop(x, 4.3, z, 0.55, 0.2, 0.55, 'facade');
      }
    }
  }
}

/** Orientation de la porte : vers le centre de la carte. */
function doorToCenter(x: number, z: number): Door {
  if (Math.abs(x) > Math.abs(z)) return x > 0 ? 'w' : 'e';
  return z > 0 ? 'n' : 's';
}

/** Immeuble massif (couverture et repère) : façade vitrée en décor, acrotère, citerne sur le toit. */
function block(b: Builder, cx: number, cz: number, w: number, d: number): void {
  const h = 12;
  b.prop(cx, 0, cz, w, h, d, 'facade');
  for (let f = 0; f < 4; f++) {
    const y = 2.2 + f * 2.6;
    b.box(cx - w / 2 + 1, cx + w / 2 - 1, y, y + 1.2, cz - d / 2 - 0.06, cz - d / 2, 'glass', false);
    b.box(cx - w / 2 + 1, cx + w / 2 - 1, y, y + 1.2, cz + d / 2, cz + d / 2 + 0.06, 'glass', false);
    b.box(cx - w / 2 - 0.06, cx - w / 2, y, y + 1.2, cz - d / 2 + 1, cz + d / 2 - 1, 'glass', false);
    b.box(cx + w / 2, cx + w / 2 + 0.06, y, y + 1.2, cz - d / 2 + 1, cz + d / 2 - 1, 'glass', false);
  }
  b.box(cx - w / 2, cx + w / 2, h, h + 0.6, cz - d / 2, cz - d / 2 + 0.3, 'concrete');
  b.box(cx - w / 2, cx + w / 2, h, h + 0.6, cz + d / 2 - 0.3, cz + d / 2, 'concrete');
  b.box(cx - w / 2, cx - w / 2 + 0.3, h, h + 0.6, cz - d / 2, cz + d / 2, 'concrete');
  b.box(cx + w / 2 - 0.3, cx + w / 2, h, h + 0.6, cz - d / 2, cz + d / 2, 'concrete');
  b.prop(cx + 2, h, cz, 2.4, 2, 2.4, 'containerGrey');
}

/**
 * Sème maisons, cabanons, hangars et immeubles dans les espaces libres : tirage déterministe,
 * refusé s'il touche un volume existant, une route ou le marais.
 */
function scatter(b: Builder): void {
  const r = rng(77123);
  const occ: Aabb[] = b.blocks.filter((bl) => bl.box.maxY > 0.15).map((bl) => bl.box);
  const reach = HALF - 12;
  const SIZES = {
    house: [[9, 8], [8, 8], [10, 7]],
    shed: [[4, 4], [5, 4]],
    block: [[10, 10]],
    depot: [[14, 10]],
  } as const;
  const WALLS: Surface[] = ['wallWhite', 'stone', 'wood', 'wallWhite'];
  const ROOFS: Surface[] = ['slate', 'containerRust', 'facade'];
  const DEPOT_WALLS: Surface[] = ['containerGrey', 'containerBlue', 'containerRust'];
  const plan = [['block', 3], ['depot', 3], ['house', 18], ['shed', 8]] as const;
  for (const [kind, count] of plan) {
    let n = 0;
    for (let tries = 0; tries < 1200 && n < count; tries++) {
      const [w, d] = SIZES[kind][Math.floor(r() * SIZES[kind].length)]!;
      const x = (r() * 2 - 1) * reach;
      const z = (r() * 2 - 1) * reach;
      const m = 3.5;
      const rect: Rect = { x0: x - w / 2 - m, x1: x + w / 2 + m, z0: z - d / 2 - m, z1: z + d / 2 + m };
      const corners = [[rect.x0, rect.z0], [rect.x1, rect.z0], [rect.x0, rect.z1], [rect.x1, rect.z1], [x, z]] as const;
      if (corners.some(([px, pz]) => onRoad(px, pz, 1.5))) continue;
      if (inside(x, z, POI[3]!, 4)) continue;
      if (occ.some((o) => o.minX < rect.x1 && o.maxX > rect.x0 && o.minZ < rect.z1 && o.maxZ > rect.z0)) continue;
      const door = doorToCenter(x, z);
      if (kind === 'block') block(b, x, z, w, d);
      else if (kind === 'depot') warehouse(b, x, z, w, d, 6, DEPOT_WALLS[n % DEPOT_WALLS.length]!);
      else house(b, x, z, w, d, door, WALLS[Math.floor(r() * WALLS.length)]!, kind === 'shed' ? 'containerRust' : ROOFS[Math.floor(r() * ROOFS.length)]!);
      occ.push({ minX: x - w / 2, maxX: x + w / 2, minY: 0, maxY: 6, minZ: z - d / 2, maxZ: z + d / 2 });
      placed.push(rect);
      n++;
    }
  }
}

/** Sapin : tronc et quatre étages de feuillage qui rétrécissent (tailles fixes, donc dessinés en instances). */
function pine(b: Builder, x: number, z: number): void {
  b.prop(x, 0, z, 0.5, 2.6, 0.5, 'wood');
  [[5.4, 1.7], [4.0, 1.7], [2.6, 1.7], [1.4, 1.2]].forEach(([s, h], k) => b.prop(x, 2.2 + k * 1.6, z, s!, h!, s!, 'leaf'));
}

function wilderness(b: Builder): void {
  const r = rng(20261021);
  const trees: [number, number][] = [];
  // cabanes dans la forêt
  const cabins: [number, number, number, number, Door][] = [[-75, 45, 7, 6, 'e'], [-85, 80, 7, 6, 'n']];
  b.at(FOREST.x, FOREST.z, () => {
    for (const [x, z, w, d, door] of cabins) house(b, x, z, w, d, door, 'wood', 'containerRust');
  });
  const reach = HALF - 6;
  const blocked = (x: number, z: number): boolean =>
    Math.abs(x) > reach || Math.abs(z) > reach || onRoad(x, z, 4) || placed.some((p) => inside(x, z, p, 2));
  // forêt dense
  for (let gx = -104; gx <= -50; gx += 9) {
    for (let gz = 20; gz <= 104; gz += 9) {
      if (r() < 0.2) continue;
      const x = gx + FOREST.x + (r() - 0.5) * 6;
      const z = gz + FOREST.z + (r() - 0.5) * 6;
      if (blocked(x, z) || cabins.some(([cx, cz]) => Math.hypot(x - (cx + FOREST.x), z - (cz + FOREST.z)) < 9)) continue;
      trees.push([x, z]);
    }
  }
  // arbres et rochers dispersés hors des points d'intérêt et des routes
  for (let i = 0; i < 500 && trees.length < 120; i++) {
    const x = (r() * 2 - 1) * reach;
    const z = (r() * 2 - 1) * reach;
    if (blocked(x, z) || POI.slice(0, 8).some((p) => inside(x, z, p, 4))) continue;
    if (inside(x, z, POI[8]!)) continue;
    trees.push([x, z]);
  }
  trees.forEach(([x, z], i) => {
    if (i % 2 === 0) {
      pine(b, x, z);
    } else {
      b.prop(x, 0, z, 0.6, 6, 0.6, 'wood');
      b.prop(x, 4.5, z, 5, 4, 5, 'leaf');
    }
  });
  const rocks: [number, number, number][] = [[2.5, 1.8, 2.2], [3.4, 2.4, 2.8], [1.8, 1.2, 1.6]];
  for (let i = 0, n = 0; i < 300 && n < 20; i++) {
    const x = (r() * 2 - 1) * reach;
    const z = (r() * 2 - 1) * reach;
    if (blocked(x, z) || POI.some((p) => inside(x, z, p, 2))) continue;
    const [sx, sy, sz] = rocks[n % rocks.length]!;
    b.prop(x, 0, z, sx, sy, sz, 'concrete');
    n++;
  }
}

/** Positions candidates des cibles (pieds) : on ne garde que celles dégagées, voir `targetsFor`. */
const TARGET_CANDIDATES: TargetSpot[] = [
  [66, 0, -15], [66, 0, 15], [66, 0, 45], [-66, 0, -15], [-66, 0, 15], [-66, 0, 45],
  [-45, 0, 66], [-15, 0, 66], [15, 0, 66], [45, 0, 66], [-45, 0, -66], [-15, 0, -66], [15, 0, -66],
  [0, 0, -30], [0, 0, 35], [0, 0, 55], [-20, 0, 0], [20, 0, 0], [45, 0, 0], [-45, 0, 0],
  [0, 0, 82], [82, 0, 0], [-82, 0, 0], [0, 0, -82], [55, 0, 70], [-55, 0, 60],
  [43, 3.2, -69], [22, 6, -46],
];

function targetsFor(blocks: readonly ArenaBlock[]): TargetSpot[] {
  const solid = blocks.filter((bl) => bl.solid !== false).map((bl) => bl.box);
  return TARGET_CANDIDATES.filter(([x, y, z]) => {
    const free = !solid.some(
      (bx) => x + 0.4 > bx.minX && x - 0.4 < bx.maxX && z + 0.4 > bx.minZ && z - 0.4 < bx.maxZ && y + 1.8 > bx.minY && y + 0.05 < bx.maxY,
    );
    const ground = solid.some((bx) => Math.abs(bx.maxY - y) < 0.02 && x > bx.minX && x < bx.maxX && z > bx.minZ && z < bx.maxZ);
    return free && ground;
  });
}

type Rack = { x: number; y: number; z: number };

function build(): { blocks: ArenaBlock[]; racks: Rack[] } {
  const b = new Builder();
  const racks: Rack[] = [];
  /** Pose un point d'intérêt décalé de (ox, oz), tables d'armes comprises. */
  const place = (ox: number, oz: number, poi: (r: Rack[]) => void): void => {
    const from = racks.length;
    b.at(ox, oz, () => poi(racks));
    for (let i = from; i < racks.length; i++) {
      racks[i]!.x += ox;
      racks[i]!.z += oz;
    }
  };
  terrain(b);
  place(0, 0, (r) => village(b, r));
  place(15, 15, (r) => industrial(b, r));
  place(-15, 15, (r) => fort(b, r));
  place(-22, 0, () => marsh(b));
  place(-15, -22, (r) => farm(b, r));
  place(12, 0, (r) => gasStation(b, r));
  place(30, -2, (r) => highGround(b, r));
  // dune (8 gradins, 3,2 m)
  b.at(0, -20, () => hill(b, -20, 75, 28, 8, 'grass'));
  for (const [x, z] of TOWERS) tower(b, x, z);
  lamps(b);
  scatter(b);
  wilderness(b);
  racks.push(rackTable(b, -66, 0, 38));
  return { blocks: b.blocks, racks };
}

const built = build();

export const BATTLE_ROYALE: MapDef = {
  id: 'battle-royale',
  name: 'Grande Plaine — battle royale',
  description: 'Carte de 180 m pour une dizaine de joueurs : village, zone industrielle, fort, forêt, marais, ferme, miradors.',
  halfX: HALF,
  halfZ: HALF,
  spawn: { x: 0, y: 0.01, z: 44 },
  weaponRacks: built.racks,
  blocks: built.blocks,
  targets: targetsFor(built.blocks),
};
