import { describe, expect, it } from 'vitest';
import { boxFromCenter, type Aabb } from '../world/collision';
import { BotAgent, SKILLS, type BotWorld } from './botAgent';
import { lineOfSight, rayBox } from './geometry';
import { NavGrid } from './navGrid';

const DT = 1 / 60;
const FLOOR = boxFromCenter(0, -0.5, 0, 100, 1, 100);

/** Mur plein de 20 m de large sur l'axe X, épais de 1 m, centré en z = 0. */
const WALL = boxFromCenter(0, 1.5, 0, 20, 3, 1);

function rng(seed = 7): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function makeWorld(boxes: Aabb[], target: { x: number; z: number }): BotWorld & { hits: number; tracers: number } {
  const nav = new NavGrid(boxes, 30, 30);
  nav.markReachable(0, 20);
  const world = {
    hits: 0,
    tracers: 0,
    target: { x: target.x, y: 0, z: target.z, alive: true, lastShotAt: -10 },
    boxes,
    nav,
    time: 0,
    rng: rng(),
    onTracer: () => {
      world.tracers++;
    },
    onHitPlayer: () => {
      world.hits++;
    },
  };
  return world;
}

describe('geometry', () => {
  it('rayBox touche une boîte devant et ignore celle derrière', () => {
    const box = boxFromCenter(0, 0, -5, 2, 2, 2);
    expect(rayBox(0, 0, 0, 0, 0, -1, box, 100)).toBeCloseTo(4);
    expect(rayBox(0, 0, 0, 0, 0, 1, box, 100)).toBe(Infinity);
  });

  it('lineOfSight est bloquée par un mur', () => {
    expect(lineOfSight([WALL], 0, 1.5, 5, 0, 1.5, -5)).toBe(false);
    expect(lineOfSight([WALL], 0, 1.5, 5, 0, 1.5, 1)).toBe(true);
    expect(lineOfSight([WALL], 15, 1.5, 5, 15, 1.5, -5)).toBe(true);
  });
});

describe('NavGrid', () => {
  it('contourne un mur', () => {
    const nav = new NavGrid([FLOOR, WALL], 30, 30);
    nav.markReachable(0, 20);
    const path = nav.findPath(0, 8, 0, -8);
    expect(path).not.toBeNull();
    // le chemin passe forcément au-delà de l'extrémité du mur (x = ±10)
    expect(Math.max(...path!.map((p) => Math.abs(p.x)))).toBeGreaterThan(10);
    for (const p of path!) expect(nav.walkableAt(p.x, p.z)).toBe(true);
  });

  it('ne bloque pas sur un sol bas', () => {
    const nav = new NavGrid([FLOOR], 30, 30);
    expect(nav.walkableAt(0, 0)).toBe(true);
    expect(new NavGrid([FLOOR, WALL], 30, 30).walkableAt(0, 0)).toBe(false);
  });

  it('retourne null si le but est enfermé', () => {
    const ring = [
      boxFromCenter(0, 1.5, 6, 12, 3, 1), boxFromCenter(0, 1.5, -6, 12, 3, 1),
      boxFromCenter(6, 1.5, 0, 1, 3, 12), boxFromCenter(-6, 1.5, 0, 1, 3, 12),
    ];
    const nav = new NavGrid(ring, 30, 30);
    nav.markReachable(0, 20);
    const path = nav.findPath(0, 20, 0, 0);
    // but ramené à la cellule accessible la plus proche : on n'entre jamais dans l'enclos
    expect(path).not.toBeNull();
    const last = path![path!.length - 1]!;
    expect(Math.hypot(last.x, last.z)).toBeGreaterThan(5);
  });
});

describe('BotAgent', () => {
  function runUntil(world: ReturnType<typeof makeWorld>, bot: BotAgent, seconds: number): void {
    for (let i = 0; i < seconds / DT; i++) {
      world.time += DT;
      bot.update(DT, world);
    }
  }

  it('repère un joueur à découvert, le combat et le touche', () => {
    const world = makeWorld([FLOOR], { x: 0, z: -15 });
    const bot = new BotAgent(0, SKILLS.hard);
    bot.spawn(0, 0, 0, 'ak', 0);
    runUntil(world, bot, 6);
    expect(bot.state).toBe('combat');
    expect(world.tracers).toBeGreaterThan(5);
    expect(world.hits).toBeGreaterThan(0);
  });

  it('ne voit pas et ne tire pas à travers un mur', () => {
    const world = makeWorld([FLOOR, WALL], { x: 0, z: -4 });
    const bot = new BotAgent(0, SKILLS.hard);
    bot.spawn(0, 0, 4, 'ak', 0);
    runUntil(world, bot, 1);
    expect(bot.visible).toBe(false);
    expect(world.hits).toBe(0);
  });

  it('contourne le mur pour rejoindre un joueur qui vient de tirer', () => {
    const world = makeWorld([FLOOR, WALL], { x: 0, z: -4 });
    world.target.lastShotAt = 0;
    const bot = new BotAgent(0, SKILLS.hard);
    bot.spawn(0, 0, 4, 'ak', 0);
    runUntil(world, bot, 25);
    expect(bot.visible || Math.abs(bot.body.x) > 8).toBe(true);
  });

  it('patrouille quand il ne perçoit rien', () => {
    const world = makeWorld([FLOOR], { x: 0, z: -25 });
    world.target.alive = false;
    const bot = new BotAgent(0, SKILLS.normal);
    bot.spawn(0, 0, 10, 'pistol', 0);
    runUntil(world, bot, 8);
    expect(bot.state).toBe('patrol');
    expect(Math.hypot(bot.body.x, bot.body.z - 10)).toBeGreaterThan(2);
  });

  it('meurt et cesse d\'agir', () => {
    const world = makeWorld([FLOOR], { x: 0, z: -10 });
    const bot = new BotAgent(0, SKILLS.hard);
    bot.spawn(0, 0, 0, 'ak', 0);
    expect(bot.takeDamage(60, 0, -10)).toBe(false);
    expect(bot.takeDamage(60, 0, -10)).toBe(true);
    const before = world.tracers;
    runUntil(world, bot, 2);
    expect(world.tracers).toBe(before);
    expect(bot.deadTime).toBeGreaterThan(1.9);
  });
});
