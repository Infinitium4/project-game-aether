import type { ArenaBlock, MapDef, Surface, TargetSpot } from '../mapTypes';
import { Builder, type Gap, type Rect } from './builder';

/**
 * Campus EPSI Nantes (Île de Nantes) — reconstitution stylisée.
 *
 * Sources : photos publiques du site epsi.fr (bâtiment moderne de 3 niveaux, grande façade
 * vitrée à trame fine, bandeaux horizontaux, arbres, parking, boulevard) et la liste des
 * espaces annoncée sur la page du campus. Le plan intérieur N'EST PAS relevé : il est
 * imaginé à partir de cette liste (hall, restauration, salles info/MAC, learning lab,
 * labo d'innovation, studio TV, coworking, terrasse). Aucun logo ni enseigne reproduit.
 *
 * Repère : +X est, +Z sud (vers le boulevard), Y haut. Un étage = 4 m (dalle de 0,4 m).
 */


const FLOOR_H = 4;
const WALL_H = 3.6;
const SLAB_T = 0.4;
/** emprise du bâtiment */
const B: Rect = { x0: -22, x1: 22, z0: -19, z1: 7 };

function subtract(r: Rect, h: Rect): Rect[] {
  const hx0 = Math.max(h.x0, r.x0);
  const hx1 = Math.min(h.x1, r.x1);
  const hz0 = Math.max(h.z0, r.z0);
  const hz1 = Math.min(h.z1, r.z1);
  if (hx0 >= hx1 || hz0 >= hz1) return [r];
  return [
    { x0: r.x0, x1: hx0, z0: r.z0, z1: r.z1 },
    { x0: hx1, x1: r.x1, z0: r.z0, z1: r.z1 },
    { x0: hx0, x1: hx1, z0: r.z0, z1: hz0 },
    { x0: hx0, x1: hx1, z0: hz1, z1: r.z1 },
  ].filter((p) => p.x1 - p.x0 > 1e-6 && p.z1 - p.z0 > 1e-6);
}

function slab(b: Builder, top: number, holes: Rect[], surface: Surface): void {
  let pieces: Rect[] = [B];
  for (const h of holes) pieces = pieces.flatMap((p) => subtract(p, h));
  for (const p of pieces) b.box(p.x0, p.x1, top - SLAB_T, top, p.z0, p.z1, surface);
}

/** Escalier droit : 10 marches de 0,4 m × 0,9 m, franchissables en marchant. */
function flight(b: Builder, cx: number, yBase: number, zStart: number): void {
  for (let i = 1; i <= 10; i++) {
    b.box(cx - 1.2, cx + 1.2, yBase, yBase + 0.4 * i, zStart - 0.9 * i, zStart - 0.9 * (i - 1), 'concrete');
  }
}

function exterior(b: Builder, floor: number): void {
  const y0 = floor * FLOOR_H;
  const T = 0.5;
  const SP = 0.9;
  const door: Gap[] = floor === 0 ? [[-2.5, 2.5]] : [];
  const eastDoor: Gap[] = floor === 0 ? [[0.5, 3.5]] : [];
  const lintel = y0 + 2.6;

  b.wallX(B.z1 - T / 2, B.x0, B.x1, y0, y0 + SP, T, 'facade', door);
  b.wallX(B.z1 - T / 2, B.x0, B.x1, y0 + SP, y0 + WALL_H, T, 'glass', door, lintel);
  b.wallX(B.z0 + T / 2, B.x0, B.x1, y0, y0 + SP, T, 'facade', door);
  b.wallX(B.z0 + T / 2, B.x0, B.x1, y0 + SP, y0 + WALL_H, T, 'glass', door, lintel);
  b.wallZ(B.x0 + T / 2, B.z0, B.z1, y0, y0 + SP, T, 'facade');
  b.wallZ(B.x0 + T / 2, B.z0, B.z1, y0 + SP, y0 + WALL_H, T, 'glass');
  b.wallZ(B.x1 - T / 2, B.z0, B.z1, y0, y0 + SP, T, 'facade', eastDoor);
  b.wallZ(B.x1 - T / 2, B.z0, B.z1, y0 + SP, y0 + WALL_H, T, 'glass', eastDoor, lintel);
}

/** Trame de la façade (décor) : meneaux verticaux et bandeaux de dalle. */
function facadeGrid(b: Builder): void {
  const top = 3 * FLOOR_H;
  for (let i = 0; i <= 16; i++) {
    const x = B.x0 + 2.75 * i;
    if (Math.abs(x) < 2.8) continue;
    b.box(x - 0.12, x + 0.12, 0, top, B.z1, B.z1 + 0.35, 'dark', false);
    b.box(x - 0.12, x + 0.12, 0, top, B.z0 - 0.35, B.z0, 'dark', false);
  }
  for (let i = 0; i <= 10; i++) {
    const z = B.z0 + 2.6 * i;
    b.box(B.x0 - 0.35, B.x0, 0, top, z - 0.12, z + 0.12, 'dark', false);
    if (z > 0.2 && z < 3.8) continue;
    b.box(B.x1, B.x1 + 0.35, 0, top, z - 0.12, z + 0.12, 'dark', false);
  }
  for (const y0 of [FLOOR_H, 2 * FLOOR_H, 3 * FLOOR_H]) {
    const y = [y0 - 0.5, y0 + 0.08] as const;
    b.box(B.x0 - 0.35, B.x1 + 0.35, y[0], y[1], B.z1 - 0.5, B.z1 + 0.35, 'facade', false);
    b.box(B.x0 - 0.35, B.x1 + 0.35, y[0], y[1], B.z0 - 0.35, B.z0 + 0.5, 'facade', false);
    b.box(B.x0 - 0.35, B.x0 + 0.5, y[0], y[1], B.z0, B.z1, 'facade', false);
    b.box(B.x1 - 0.5, B.x1 + 0.35, y[0], y[1], B.z0, B.z1, 'facade', false);
  }
  // acrotère et groupes de climatisation
  const r = 3 * FLOOR_H;
  b.box(B.x0 - 0.3, B.x1 + 0.3, r, r + 0.8, B.z1 - 0.3, B.z1, 'facade', false);
  b.box(B.x0 - 0.3, B.x1 + 0.3, r, r + 0.8, B.z0, B.z0 + 0.3, 'facade', false);
  b.box(B.x0 - 0.3, B.x0, r, r + 0.8, B.z0, B.z1, 'facade', false);
  b.box(B.x1, B.x1 + 0.3, r, r + 0.8, B.z0, B.z1, 'facade', false);
  for (const x of [-12, 0, 12]) b.prop(x, r, -6, 3, 1.4, 2, 'dark', false);
}

function partitions(b: Builder, floor: number): void {
  const y0 = floor * FLOOR_H;
  const y1 = y0 + WALL_H;
  const lintel = y0 + 2.2;
  const T = 0.3;
  const S: Surface = 'wallWhite';
  const stairDoor: Gap[] = floor === 0 ? [[4.6, 6.6]] : floor === 1 ? [[-6.5, -4.5]] : [[-17, -15]];

  // cages d'escalier le long des façades ouest et est
  b.wallZ(-18.85, B.z0, B.z1, y0, y1, T, S, stairDoor, lintel);
  b.wallZ(18.85, B.z0, B.z1, y0, y1, T, S, stairDoor, lintel);
  // séparation avant / arrière
  b.wallX(-2, -19, -3, y0, y1, T, S, [[-15, -12.6]], lintel);
  b.wallX(-2, 3, 19, y0, y1, T, S, [[12.6, 15]], lintel);
  // hall central
  b.wallZ(-8, -2, B.z1, y0, y1, T, S, [[1.5, 4.5]], lintel);
  b.wallZ(8, -2, B.z1, y0, y1, T, S, [[1.5, 4.5]], lintel);
  // couloir central et portes des salles
  const doors: Gap[] = [[-6.2, -4.4], [-11.9, -10.1], [-17.4, -15.6]];
  b.wallZ(-3, B.z0, -2, y0, y1, T, S, doors, lintel);
  b.wallZ(3, B.z0, -2, y0, y1, T, S, doors, lintel);
  for (const z of [-8.5, -14]) {
    b.wallX(z, -19, -3, y0, y1, T, S);
    b.wallX(z, 3, 19, y0, y1, T, S);
  }
}

function desks(b: Builder, y0: number, xs: number[], zs: number[]): void {
  for (const x of xs) for (const z of zs) b.prop(x, y0, z, 1.6, 0.75, 0.7, 'wood');
}

function pods(b: Builder, y0: number): void {
  for (const x of [8.5, 12, 15.5]) {
    b.prop(x, y0, -16.7, 0.2, 1.5, 2.2, 'wood');
    b.prop(x + 1.4, y0, -15.2, 1.4, 0.75, 0.7, 'wood');
  }
}

function groundFloorProps(b: Builder): void {
  const y0 = 0;
  // sol intérieur (décor) et moquette du hall
  b.box(-21.5, 21.5, 0, 0.03, -18.5, 6.5, 'tile', false);
  b.box(-7.7, 7.7, 0.03, 0.05, -1.7, 6.4, 'carpet', false);

  // hall : accueil, piano, babyfoot, canapés, piliers
  b.box(-6, -1, y0, 1.1, 0.05, 0.95, 'wood');
  b.prop(5.5, y0, 5.2, 1.6, 1.1, 0.8, 'dark');
  b.prop(-5.8, y0, 5, 1.5, 0.85, 0.8, 'wood');
  b.prop(3, y0, 0.7, 2, 0.5, 0.8, 'carpet');
  b.prop(3, y0, 2.7, 2, 0.5, 0.8, 'carpet');
  for (const x of [-6.5, 6.5]) b.prop(x, y0, -1.2, 0.5, WALL_H, 0.5, 'concrete');

  // salle informatique / salle MAC
  for (const z of [0.4, 2.8, 5.2]) for (const x of [-16, -11.4]) b.prop(x, y0, z, 3.4, 0.75, 0.8, 'wood');

  // espace restauration
  for (const z of [0.7, 3, 5.3]) for (const x of [10.8, 16]) b.prop(x, y0, z, 1.2, 0.75, 1.2, 'wood');
  b.box(8.6, 12.2, y0, 1.05, -1.8, -1.0, 'wood');
  b.box(8.6, 12.2, 1.05, 1.5, -1.8, -1.0, 'glass', false);

  // salles de cours
  desks(b, y0, [-16.5, -13, -9.5, -6], [-7.3, -5.3, -3.3]);
  desks(b, y0, [-16.5, -13, -9.5, -6], [-12.6, -9.9]);
  b.box(-18.7, -18.65, 1, 2.4, -7.8, -3, 'dark', false);

  // learning lab
  b.prop(-10.5, y0, -16.3, 7, 0.85, 1.4, 'wood');
  b.prop(-16.5, y0, -16.5, 1.2, 0.4, 1.2, 'carpet');
  b.prop(-5.5, y0, -17.5, 1.2, 0.4, 1.2, 'carpet');

  // studio TV
  b.prop(13, y0, -6.4, 6, 0.4, 2.4, 'dark');
  b.prop(13, y0 + 0.4, -6.4, 4, 0.5, 0.6, 'wood');
  b.prop(7, y0, -3.4, 0.4, 1.5, 0.4, 'dark');
  b.prop(7.5, y0, -6, 0.4, 1.5, 0.4, 'dark');

  // laboratoire d'innovation
  b.prop(12, y0, -12, 8, 0.9, 0.8, 'wood');
  b.prop(12, y0, -9.6, 8, 0.9, 0.7, 'wood');
  b.prop(18.25, y0, -11.2, 0.7, 2.2, 4.4, 'dark');

  // coworking
  pods(b, y0);

  // couloir
  b.prop(2.3, y0, -7.7, 0.8, 0.5, 2.5, 'wood');
  b.prop(-2.3, y0, -13.7, 0.8, 0.5, 2.5, 'wood');
}

function upperFloorProps(b: Builder, floor: number): void {
  const y0 = floor * FLOOR_H;
  desks(b, y0, [-16.5, -13, -9.5, -6], [-7.3, -5.3, -3.3]);
  desks(b, y0, [-16.5, -13, -9.5, -6], [-12.6, -9.9]);
  for (const z of [0.4, 2.8, 5.2]) for (const x of [-16, -11.4]) b.prop(x, y0, z, 3.4, 0.75, 0.8, 'wood');
  // espace de détente / open space
  b.prop(3, y0, 0.7, 2, 0.5, 0.8, 'carpet');
  b.prop(-3, y0, 3.4, 2, 0.5, 0.8, 'carpet');
  b.prop(0, y0, 5, 4, 0.9, 0.2, 'wood');
  b.prop(14, y0, 3, 3, 0.5, 0.9, 'carpet');
  b.prop(14, y0, 1, 1.2, 0.75, 1.2, 'wood');
  if (floor === 1) {
    pods(b, y0);
    b.prop(12, y0, -6, 6, 0.8, 1.2, 'wood');
  } else {
    b.prop(12, y0, -12, 8, 0.9, 0.8, 'wood');
    b.prop(12, y0, -5.5, 1.6, 1.4, 1.6, 'dark');
    b.prop(-10.5, y0, -16.3, 7, 0.85, 1.4, 'wood');
  }
}

function outdoors(b: Builder): void {
  // sol, haies d'enceinte
  b.box(-43, 43, -2, 0, -33, 33, 'asphalt');
  b.box(-43, -40, 0, 3, -33, 33, 'hedge');
  b.box(40, 43, 0, 3, -33, 33, 'hedge');
  b.box(-43, 43, 0, 3, -33, -30, 'hedge');
  b.box(-43, 43, 0, 3, 30, 33, 'hedge');

  // parvis, pelouses, marquage du boulevard (décor)
  b.box(-30, 30, 0, 0.02, 7.2, 15.5, 'concrete', false);
  b.box(-40, 40, 0, 0.02, 28, 30, 'concrete', false);
  b.box(-40, 40, 0, 0.03, -30, -19.2, 'grass', false);
  b.box(22.2, 40, 0, 0.03, -19.2, 16, 'grass', false);
  b.box(-26, -22.2, 0, 0.03, -19.2, 16, 'grass', false);
  b.box(-40, -26, 0, 0.03, -19.2, -14, 'grass', false);
  for (let x = -38; x < 38; x += 4) b.box(x, x + 2, 0, 0.04, 21.9, 22.1, 'line', false);

  // parking (côté ouest) : places, voitures, food trucks
  for (let k = 0; k <= 9; k++) b.box(-37, -32, 0, 0.04, -13.55 + 3 * k, -13.45 + 3 * k, 'line', false);
  const carColors: Surface[] = ['containerBlue', 'containerGrey', 'containerRust', 'containerGreen', 'containerGrey', 'containerBlue'];
  [0, 1, 3, 4, 6, 8].forEach((k, i) => {
    const z = -12 + 3 * k;
    b.prop(-34.5, 0.25, z, 4.2, 0.75, 1.8, carColors[i]!);
    b.prop(-34.8, 1.0, z, 2.2, 0.5, 1.6, 'dark');
  });
  for (const z of [-8, 6]) {
    b.prop(-29, 0.2, z, 2.4, 2.6, 6, 'containerRust');
    b.box(-27.8, -27.7, 1.2, 2, z - 0.8, z + 0.8, 'dark', false);
  }

  // arbres : tronc plein, couronne décor
  const trees: [number, number][] = [
    [-26, 12], [-18, 11], [-10, 12.5], [10, 12.5], [18, 11], [26, 12], [34, -5], [34, 9],
    [30, -24], [-30, -24], [0, -25], [14, -25], [-14, -25], [-23.5, -8], [23.8, -12],
  ];
  for (const [x, z] of trees) {
    b.prop(x, 0, z, 0.5, 3, 0.5, 'wood');
    b.prop(x, 2.8, z, 3.8, 2.8, 3.8, 'leaf', false);
  }

  // entrée : auvent, poteaux, bancs
  b.box(-4.5, 4.5, 3.2, 3.5, B.z1, 10, 'facade', false);
  for (const x of [-4.2, 4.2]) b.prop(x, 0, 9.7, 0.3, 3.2, 0.3, 'dark');
  for (const x of [-8, 8]) b.prop(x, 0, 11, 1.8, 0.5, 0.5, 'wood');

  // arrêt de tram : abri vitré, toit, banc, lampadaires
  b.box(-14, -10, 0, 2.3, 15.8, 15.95, 'glass');
  b.box(-14.3, -9.7, 2.3, 2.45, 14.6, 16.2, 'dark', false);
  b.prop(-12, 0, 15.3, 2, 0.5, 0.4, 'wood');
  for (let i = 0; i < 5; i++) b.prop(-30 + 15 * i, 0, 15.2, 0.2, 6, 0.2, 'dark', false);

  // terrasse : platelage, tables, jardinières
  b.box(22, 30, 0, 0.3, -1, 5, 'wood');
  for (const [x, z] of [[25, 0.6], [25, 3.4], [28, 2]] as const) b.prop(x, 0.3, z, 1.2, 0.75, 1.2, 'wood');
  b.box(29.4, 30, 0.3, 1, -1, 5, 'hedge');
}

function build(): ArenaBlock[] {
  const b = new Builder();
  outdoors(b);
  for (let f = 0; f < 3; f++) {
    exterior(b, f);
    partitions(b, f);
  }
  slab(b, FLOOR_H, [
    { x0: -21.4, x1: -19, z0: -5, z1: 4 },
    { x0: 19, x1: 21.4, z0: -5, z1: 4 },
  ], 'tile');
  slab(b, 2 * FLOOR_H, [
    { x0: -21.4, x1: -19, z0: -15, z1: -6 },
    { x0: 19, x1: 21.4, z0: -15, z1: -6 },
  ], 'tile');
  slab(b, 3 * FLOOR_H, [], 'concrete');
  for (const cx of [-20.2, 20.2]) {
    flight(b, cx, 0, 4);
    flight(b, cx, FLOOR_H, -6);
  }
  groundFloorProps(b);
  upperFloorProps(b, 1);
  upperFloorProps(b, 2);
  facadeGrid(b);
  return b.blocks;
}

const TARGETS: TargetSpot[] = [
  [0, 0, 11], [-20, 0, 13], [20, 0, 13], [-31.5, 0, -2], [26, 0.3, 4.2], [0, 0, -24],
  [0, 0, 3.5], [-13.2, 0, 4.2], [13.4, 0, 6], [0, 0, -12], [-11, 0, -5.2], [11, 0, -4.2],
  [-12, 4, -4.5], [12, 4, -11], [0, 4, 2],
  [-12, 8, -11], [9, 8, -4], [0, 8, -14],
];

export const EPSI_NANTES: MapDef = {
  id: 'epsi-nantes',
  name: 'Campus EPSI Nantes',
  description: 'Le campus de l\'Île de Nantes : façade vitrée, hall, labs, studio TV, terrasse et parking.',
  halfX: 42,
  halfZ: 32,
  spawn: { x: 0, y: 0.01, z: 18 },
  ambientBoost: 1.5,
  blocks: build(),
  targets: TARGETS,
};
