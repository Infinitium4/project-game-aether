// Lancer : node --test tests/placement.test.ts (Node 22.18 ou plus récent)
import { test } from "node:test";
import assert from "node:assert/strict";
import { Placement, type Slot } from "../src/proto/placement.ts";

const slots: Slot[] = [
  { id: "BUILD_01", x: 0, z: 0, radius: 5.6 },
  { id: "BUILD_02", x: 20, z: 0, radius: 5.6 },
];

test("aimante sur l'emplacement libre le plus proche", () => {
  const p = new Placement(slots);
  assert.equal(p.nearestFreeSlot(3, 1)?.id, "BUILD_01");
  assert.equal(p.nearestFreeSlot(17, -2)?.id, "BUILD_02");
});

test("rien quand le curseur est loin de tout emplacement", () => {
  const p = new Placement(slots);
  assert.equal(p.nearestFreeSlot(10, 30), undefined);
});

test("un seul bâtiment par emplacement", () => {
  const p = new Placement(slots);
  assert.equal(p.place("BUILD_01", "maison"), true);
  assert.equal(p.place("BUILD_01", "ferme"), false);
  assert.equal(p.buildingAt("BUILD_01"), "maison");
  assert.equal(p.count, 1);
});

test("un emplacement occupé n'attire plus le fantôme", () => {
  const p = new Placement(slots);
  p.place("BUILD_01", "maison");
  assert.equal(p.nearestFreeSlot(1, 0), undefined);
});

test("vider l'île libère tout", () => {
  const p = new Placement(slots);
  p.place("BUILD_01", "maison");
  p.place("BUILD_02", "ferme");
  p.clear();
  assert.equal(p.count, 0);
  assert.equal(p.nearestFreeSlot(0, 0)?.id, "BUILD_01");
});

test("emplacement inconnu refusé", () => {
  const p = new Placement(slots);
  assert.equal(p.place("BUILD_99", "maison"), false);
});

test("un grand bâtiment ne va que sur un grand emplacement", () => {
  const p = new Placement([
    { id: "PETIT", x: 0, z: 0, radius: 5.6 },
    { id: "GRAND", x: 30, z: 0, radius: 12 },
  ]);
  assert.equal(p.nearestFreeSlot(1, 0, 10), undefined); // le petit, sous le curseur, ne suffit pas
  assert.equal(p.nearestFreeSlot(28, 0, 10)?.id, "GRAND");
  assert.equal(p.nearestFreeSlot(1, 0, 5)?.id, "PETIT"); // une maison va sur le petit
  assert.equal(p.anySlotFits(10), true);
  assert.equal(p.anySlotFits(20), false);
});

test("un petit bâtiment peut aussi aller sur un grand emplacement", () => {
  const p = new Placement([{ id: "GRAND", x: 0, z: 0, radius: 12 }]);
  assert.equal(p.nearestFreeSlot(3, 3, 5)?.id, "GRAND");
});

test("BUILD_PORT est réservé au port, et le port ne va que là s'il existe", () => {
  const p = new Placement([
    { id: "BUILD_01", x: 0, z: 0, radius: 10 },
    { id: "BUILD_PORT", x: 40, z: 0, radius: 12, reservedFor: "port" },
  ]);
  assert.equal(p.nearestFreeSlot(40, 0, 5, "maison")?.id, undefined); // une maison ne prend pas le port
  assert.equal(p.nearestFreeSlot(0, 0, 5, "maison")?.id, "BUILD_01");
  assert.equal(p.nearestFreeSlot(0, 0, 5, "port"), undefined); // le port refuse BUILD_01
  assert.equal(p.nearestFreeSlot(41, 0, 5, "port")?.id, "BUILD_PORT");
  // Sans emplacement réservé (île A v1), le port va partout.
  const v1 = new Placement([{ id: "BUILD_01", x: 0, z: 0, radius: 5.6 }]);
  assert.equal(v1.nearestFreeSlot(0, 0, 5, "port")?.id, "BUILD_01");
});

import { footprintAt, overlaps, contains, samplePoints } from "../src/proto/placement.ts";

test("emprises : chevauchement, écart et rotation", () => {
  const a = { x: 0, z: 0, hw: 5, hd: 3, angle: 0 };
  assert.equal(overlaps(a, { x: 9, z: 0, hw: 5, hd: 3, angle: 0 }), true);
  assert.equal(overlaps(a, { x: 10.2, z: 0, hw: 5, hd: 3, angle: 0 }), false);
  assert.equal(overlaps(a, { x: 10.2, z: 0, hw: 5, hd: 3, angle: 0 }, 0.6), true); // trop près
  // Tourné de 90° : sa largeur (hw) passe dans l'axe Z, il ne déborde plus que de hd en X.
  assert.equal(overlaps(a, { x: 8.5, z: 0, hw: 5, hd: 3, angle: Math.PI / 2 }), false);
  assert.equal(overlaps(a, { x: 8.5, z: 0, hw: 3, hd: 5, angle: Math.PI / 2 }), true);
  // Losange (45°) contre carré, coin contre coin.
  assert.equal(overlaps({ x: 0, z: 0, hw: 1, hd: 1, angle: 0 }, { x: 2.3, z: 0, hw: 1, hd: 1, angle: Math.PI / 4 }), true);
  assert.equal(overlaps({ x: 0, z: 0, hw: 1, hd: 1, angle: 0 }, { x: 2.5, z: 0, hw: 1, hd: 1, angle: Math.PI / 4 }), false);
});

test("emprise décentrée : le centre suit la rotation du bâtiment", () => {
  // Pivot à l'arrière : le bâtiment s'étend de z = 0 à z = 10.
  const local = { minX: -2, maxX: 2, minZ: 0, maxZ: 10 };
  const f0 = footprintAt(local, 0, 0, 0);
  assert.deepEqual([f0.x, f0.z], [0, 5]);
  const f90 = footprintAt(local, 0, 0, Math.PI / 2); // rotation.y = 90° : +Z local → +X monde
  assert.ok(Math.abs(f90.x - 5) < 1e-9 && Math.abs(f90.z) < 1e-9);
  assert.equal(contains(f90, 9, 0), true);
  assert.equal(contains(f90, 0, 9), false);
  assert.equal(samplePoints(f0, 2).length, 3 * 6); // 4 m × 10 m, un point tous les 2 m
});

test("placement libre : refus si les emprises se touchent, emplacements recouverts", () => {
  const p = new Placement([{ id: "BUILD_01", x: 0, z: 0, radius: 5.6 }]);
  assert.ok(p.add("ferme", { x: 2, z: 0, hw: 4, hd: 4, angle: 0 }));
  assert.equal(p.isFree("BUILD_01"), false); // la ferme recouvre le centre de l'ancre
  assert.equal(p.add("maison", { x: 8, z: 0, hw: 2, hd: 2, angle: 0 }), undefined); // touche la ferme
  assert.ok(p.add("maison", { x: 9, z: 0, hw: 2, hd: 2, angle: 0 }));
  assert.equal(p.count, 2);
  p.clear();
  assert.equal(p.isFree("BUILD_01"), true);
});

import { snapToGrid, erode, cellKey } from "../src/proto/placement.ts";

test("grille : centre sur une intersection (taille paire) ou au milieu d'une case (impaire)", () => {
  const g = { size: 3, ox: 0, oz: 0 };
  const even = snapToGrid(g, 7.2, 5.9, 4);
  assert.deepEqual([even.x, even.z, even.cells.length], [6, 6, 16]);
  const odd = snapToGrid(g, 7.2, 5.9, 3);
  assert.deepEqual([odd.x, odd.z, odd.cells.length], [7.5, 4.5, 9]); // case qui contient le point
});

test("grille : la bordure est retirée", () => {
  const all = new Set<string>();
  for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) all.add(cellKey(i, k));
  const inner = erode(all, 1);
  assert.equal(inner.size, 9);
  assert.equal(inner.has(cellKey(0, 0)), false);
  assert.equal(inner.has(cellKey(2, 2)), true);
});
