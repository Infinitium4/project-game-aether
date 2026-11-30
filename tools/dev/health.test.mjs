import test from "node:test";
import assert from "node:assert/strict";
const base = process.env.AETHER_URL ?? "http://localhost:8080";
test("API vivante", async () => {
  const response = await fetch(base + "/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {status:"ok"});
});
test("Disponibilité PostgreSQL", async () => {
  assert.equal((await fetch(base + "/api/ready")).status, Number(process.env.AETHER_READY_STATUS ?? 200));
});
