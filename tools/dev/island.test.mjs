import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.AETHER_URL ?? "http://localhost:8080";
const state = cookie => fetch(base + "/api/island", { headers: cookie ? { cookie } : {} });
const place = (cookie, body) => fetch(base + "/api/island/buildings", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(cookie && { cookie }) },
  body: JSON.stringify(body),
});
const clear = cookie => fetch(base + "/api/island/buildings", { method: "DELETE", headers: cookie ? { cookie } : {} });
const playerCookie = response => response.headers.get("set-cookie")?.split(";", 1)[0];

/** Bâtiment de la grille (cases de 3 m) centré en (x, z). */
const onGrid = (buildingId, cells, x, z) => ({
  buildingId, x, y: 2, z, angle: 0, footprint: { x, z, hw: cells * 1.5, hd: cells * 1.5, angle: 0 },
});
const port = (x, z) => ({
  buildingId: "port", slotId: "BUILD_PORT", x, y: 1, z, angle: 1.2, footprint: { x, z, hw: 9, hd: 6, angle: 1.2 },
});

test("île sauvegardée : bâtiments sur la grille, port sur son emplacement, sessions séparées", async () => {
  assert.equal((await place(null, onGrid("maison", 4, 0, 0))).status, 401);

  const first = await state();
  assert.equal(first.status, 200);
  assert.deepEqual((await first.json()).buildings, []);
  const cookie = playerCookie(first);
  assert.ok(cookie?.startsWith("aether-island="));

  assert.equal((await place(cookie, onGrid("inconnu", 4, 0, 0))).status, 400);
  assert.equal((await place(cookie, onGrid("maison", 5, 0, 0))).status, 400, "emprise de la mauvaise taille");
  assert.equal((await place(cookie, { ...port(0, 0), slotId: "BUILD_01" })).status, 400, "port hors de BUILD_PORT");

  // Tous les bâtiments de la grille sont acceptés, bord à bord.
  const accepted = [onGrid("maison", 4, 0, 0), onGrid("ferme", 6, 15, 0), onGrid("mine-de-cristal", 7, 1.5, 22.5),
    onGrid("hotel-de-ville", 8, -18, 0)];
  for (const body of accepted) assert.equal((await place(cookie, body)).status, 201, body.buildingId);
  assert.equal((await place(cookie, onGrid("maison", 4, 3, 3))).status, 409, "chevauchement refusé");

  // Deux ports en même temps sur BUILD_PORT : un seul passe.
  const attempts = await Promise.all([place(cookie, port(40, 40)), place(cookie, port(40, 60))]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409]);
  const { building, serverTime } = await attempts.find(response => response.status === 201).json();
  assert.equal(building.slotId, "BUILD_PORT");
  assert.equal(building.level, 1);
  assert.equal(Date.parse(building.readyAt) - Date.parse(serverTime), 3000);

  const reloaded = await (await state(cookie)).json();
  assert.equal(reloaded.buildings.length, 5);
  assert.deepEqual(reloaded.buildings.find(b => b.buildingId === "port"), building);
  assert.deepEqual(reloaded.buildings.find(b => b.buildingId === "ferme").footprint, { x: 15, z: 0, hw: 9, hd: 9, angle: 0 });

  const second = await state();
  assert.notEqual(playerCookie(second), cookie);
  assert.deepEqual((await second.json()).buildings, []);

  assert.equal((await clear(cookie)).status, 204);
  assert.deepEqual((await (await state(cookie)).json()).buildings, []);
});
