import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

const base = process.env.AETHER_URL ?? "http://localhost:8080";
const headersFor = cookie => ({ cookie, "Content-Type": "application/json" });
const island = cookie => fetch(base + "/api/island", { headers: cookie ? { cookie } : {} });
const post = (path, cookie, body) => fetch(base + path, {
  method: "POST", headers: headersFor(cookie), body: JSON.stringify(body),
});
const mineAt = (x, z) => ({
  buildingId: "mine-de-cristal", x, y: 0, z, angle: 0,
  footprint: { x, z, hw: 10.5, hd: 10.5, angle: 0 },
});

async function setMineTime(id, column, interval) {
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.ok(["ReadyAt", "ProductionCursor"].includes(column));
  const command = `UPDATE "Buildings" SET "${column}" = now() + interval '${interval}' WHERE "Id" = '${id}'`;
  if (process.env.AETHER_TEST_PG_MODULE) {
    const { default: pg } = await import(process.env.AETHER_TEST_PG_MODULE);
    const client = new pg.Client({ connectionString: process.env.AETHER_TEST_DATABASE });
    await client.connect();
    try { await client.query(command); } finally { await client.end(); }
    return;
  }
  execFileSync("docker", ["compose", "exec", "-T", "db", "psql", "-U", "aether", "-d", "aether",
    "-v", "ON_ERROR_STOP=1", "-c", command], { stdio: "pipe" });
}

test("la mine sur grille produit hors ligne et une ancienne récolte ne peut pas être rejouée", async () => {
  const initial = await island();
  assert.equal(initial.status, 200);
  const cookie = initial.headers.get("set-cookie").split(";", 1)[0];
  const initialEconomy = (await initial.json()).economy;
  assert.equal(initialEconomy.balance, 300);
  assert.equal(initialEconomy.capacity, 500);
  assert.equal(initialEconomy.perHour, 100);

  assert.equal((await post("/api/island/buildings", cookie, mineAt(31.5, -19.5))).status, 400);
  const place = () => post("/api/island/buildings", cookie, mineAt(1.5, 22.5));
  const placed = await place();
  assert.equal(placed.status, 201);
  assert.equal((await place()).status, 409);
  const { building, serverTime } = await placed.json();
  assert.equal(building.level, 1);
  assert.equal(Date.parse(building.readyAt) - Date.parse(serverTime), 3000);

  const state = async () => (await (await island(cookie)).json()).economy;
  const harvest = async (version, session = cookie) => {
    const result = await post(`/api/island/buildings/${building.id}/harvest`, session, { version });
    assert.equal(result.status, 200);
    return result.json();
  };

  await setMineTime(building.id, "ReadyAt", "2 minutes");
  assert.equal((await harvest(0)).harvested, 0);
  await setMineTime(building.id, "ReadyAt", "-8 hours");
  assert.equal((await state()).mines[0].stored, 500);

  const concurrent = await Promise.all([harvest(0), harvest(0)]);
  assert.deepEqual(concurrent.map(result => result.harvested).sort((a, b) => a - b), [0, 500]);
  assert.equal((await state()).balance, 800);
  assert.equal((await state()).mines[0].stored, 0);

  await setMineTime(building.id, "ProductionCursor", "-2 hours");
  const stale = await harvest(0);
  assert.equal(stale.harvested, 0);
  assert.equal(stale.economy.mines[0].stored, 200);
  const secondSession = (await island()).headers.get("set-cookie").split(";", 1)[0];
  assert.equal((await post(`/api/island/buildings/${building.id}/harvest`, secondSession, { version: 1 })).status, 404);
  assert.equal((await harvest(1)).economy.balance, 1000);

  assert.equal((await fetch(base + "/api/island/buildings", { method: "DELETE", headers: { cookie } })).status, 204);
  const cleared = await state();
  assert.equal(cleared.balance, 1000);
  assert.deepEqual(cleared.mines, []);
});

test("la grille de Sylvaris correspond au GLB livre", async () => {
  const grid = JSON.parse(await readFile(new URL("../../server/Islands/sylvaris-grid.json", import.meta.url), "utf8"));
  const model = await readFile(new URL("../../assets/islands/ile-a-v2.glb", import.meta.url));
  assert.equal(createHash("sha256").update(model).digest("hex"), grid.SourceSha256,
    "Mettre a jour la grille serveur lorsque le terrain du GLB change.");
});
