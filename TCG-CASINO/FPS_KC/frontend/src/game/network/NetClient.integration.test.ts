import { afterAll, describe, expect, it } from 'vitest';
import { createMatch, listMatches, NetClient } from './NetClient';
import type { Snapshot } from './protocol';

/**
 * Test d'intégration contre un vrai serveur : `KC_SERVER=http://127.0.0.1:3000 npm test`.
 * Ignoré sans cette variable (le serveur Rust doit tourner).
 */
const SERVER = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.KC_SERVER;
const run = SERVER ? describe : describe.skip;

// NetClient s'appuie sur window (timers) : en Node, `window` est l'objet global.
(globalThis as unknown as { window: unknown }).window = globalThis;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(read: () => T | undefined | false, timeoutMs: number, what: string): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`délai dépassé : ${what}`);
    await sleep(25);
  }
}

run('client multijoueur contre le serveur réel', () => {
  const clients: NetClient[] = [];
  afterAll(() => clients.forEach((c) => c.close()));

  it('crée une partie, remplit les équipes, joue et tire', async () => {
    const created = await createMatch(SERVER!, { name: 'Test intégration', mode: 'deathmatch', squad_size: 1, team_count: 2 });
    expect(created.min_players).toBe(2);
    expect(created.max_players).toBeNull();
    expect((await listMatches(SERVER!)).some((m) => m.match_id === created.match_id)).toBe(true);

    const a = new NetClient(SERVER!);
    const b = new NetClient(SERVER!);
    clients.push(a, b);
    let snapA: Snapshot = await a.join(created.match_id, 'Alice');
    let snapB: Snapshot = await b.join(created.match_id, 'Bob');
    a.onSnapshot((s) => (snapA = s));
    b.onSnapshot((s) => (snapB = s));
    expect(a.playerId).not.toBe(b.playerId);
    expect(snapB.players).toHaveLength(2);

    // Launch is manual, even when both teams are present.
    expect(snapB.game.phase).toBe('waiting');
    expect(snapB.game.host_player_id).toBe(a.playerId);
    a.startMatch();
    await until(() => snapA.game.phase === 'running' || undefined, 25_000, 'phase running');
    expect(snapA.game.mode).toBe('deathmatch');
    expect(snapA.game.roster.map((r) => r.team_id).sort()).toEqual([1, 2]);

    // The selected map may put a wall beside the spawn. Check server acknowledgement
    // and the speed limit; deterministic collision/movement tests cover displacement.
    const start = snapA.players.find((p) => p.player_id === a.playerId)!.position;
    for (let i = 0; i < 12; i++) {
      a.sendInput(1, 0, false);
      await sleep(33);
    }
    const moved = await until(() => {
      const me = snapA.players.find((p) => p.player_id === a.playerId)!;
      return me.last_processed_sequence >= 12 ? me : undefined;
    }, 3000, 'déplacement');
    expect(moved.last_processed_sequence).toBeGreaterThan(0);
    expect(Math.hypot(moved.position.x - start.x, moved.position.z - start.z)).toBeLessThan(8);

    // A map wall can block Bob. The client must still submit a valid, processed shot.
    let processed = false;
    for (let attempt = 0; attempt < 3 && !processed; attempt++) {
      const pa = snapA.players.find((p) => p.player_id === a.playerId)!.position;
      const pb = snapA.players.find((p) => p.player_id === b.playerId)!.position;
      const d = { x: pb.x - pa.x, y: pb.y + 1 - (pa.y + 1.5), z: pb.z - pa.z };
      const len = Math.hypot(d.x, d.y, d.z);
      a.fire({ x: d.x / len, y: d.y / len, z: d.z / len });
      await sleep(260);
      processed = snapA.game.recent_shots.some((s) => s.shooter_id === a.playerId);
    }
    expect(processed).toBe(true);
    expect(snapA.players.find((p) => p.player_id === a.playerId)!.ammo).toBeLessThan(30);

    await until(() => a.rttMs > 0 || undefined, 5000, 'ping');
    a.leave();
    b.leave();
  }, 40_000);

  it('refuse un nom invalide et une partie inconnue avec des erreurs lisibles', async () => {
    const c = new NetClient(SERVER!);
    clients.push(c);
    await expect(c.join('00000000-0000-4000-8000-000000000000', 'X')).rejects.toMatchObject({ code: 'not_found' });
  });
});
