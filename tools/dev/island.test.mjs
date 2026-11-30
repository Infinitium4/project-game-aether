import test from "node:test";
import assert from "node:assert/strict";

const base = process.env.AETHER_URL ?? "http://localhost:8080";
const state = cookie => fetch(base + "/api/island", { headers: cookie ? { cookie } : {} });
const place = (cookie, slotId, buildingId) => fetch(base + "/api/island/buildings", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(cookie && { cookie }) },
  body: JSON.stringify({ slotId, buildingId }),
});
const playerCookie = response => response.headers.get("set-cookie")?.split(";", 1)[0];

test("persistent island: rejects invalid placements, reserves one slot and isolates sessions", async () => {
  const anonymous = await place(null, "BUILD_01", "maison");
  assert.equal(anonymous.status, 401);

  const first = await state();
  assert.equal(first.status, 200);
  assert.deepEqual((await first.json()).buildings, []);
  const cookie = playerCookie(first);
  assert.ok(cookie?.startsWith("aether-island="));

  assert.equal((await place(cookie, "BUILD_09", "maison")).status, 400);
  assert.equal((await place(cookie, "BUILD_01", "unsupported")).status, 400);
  assert.equal((await place(cookie, "BUILD_01", "mine-de-cristal")).status, 422);

  const attempts = await Promise.all([
    place(cookie, "BUILD_01", "maison"), place(cookie, "BUILD_01", "maison"),
  ]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 409]);
  const { building, serverTime } = await attempts.find(response => response.status === 201).json();
  assert.equal(building.slotId, "BUILD_01");
  assert.equal(building.buildingId, "maison");
  assert.equal(building.level, 1);
  assert.equal(Date.parse(building.readyAt) - Date.parse(serverTime), 3000);

  const reloaded = await state(cookie);
  assert.deepEqual((await reloaded.json()).buildings, [building]);
  const second = await state();
  assert.notEqual(playerCookie(second), cookie);
  assert.deepEqual((await second.json()).buildings, []);
});
