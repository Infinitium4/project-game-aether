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
