import { describe, expect, it } from 'vitest';
import { boxFromCenter } from '../world/collision';
import { createPlayerState, MAX_SPEED, stepPlayer, type MoveIntent } from './playerPhysics';

const floor = boxFromCenter(0, -1, 0, 100, 2, 100);
const wall = boxFromCenter(0, 2, -5, 10, 4, 1);
const idle: MoveIntent = { forward: 0, strafe: 0, jump: false, sprint: false, yaw: 0 };
const DT = 1 / 60;

function run(s: ReturnType<typeof createPlayerState>, intent: MoveIntent, steps: number, boxes = [floor, wall]) {
  for (let i = 0; i < steps; i++) stepPlayer(s, intent, DT, boxes);
}

describe('stepPlayer', () => {
  it('se pose sur le sol', () => {
    const s = createPlayerState(0, 3, 0);
    run(s, idle, 120);
    expect(s.onGround).toBe(true);
    expect(s.y).toBeCloseTo(0, 5);
  });

  it('avance vers -Z avec yaw 0', () => {
    const s = createPlayerState(0, 0, 0);
    run(s, idle, 5);
    run(s, { ...idle, forward: 1 }, 30);
    expect(s.z).toBeLessThan(-1);
    expect(Math.abs(s.x)).toBeLessThan(1e-6);
  });

  it('est bloqué par un mur', () => {
    const s = createPlayerState(0, 0, 0);
    run(s, { ...idle, forward: 1 }, 300);
    expect(s.z).toBeGreaterThanOrEqual(-4.5 + 0.4 - 1e-6);
  });

  it('saute uniquement au sol', () => {
    const s = createPlayerState(0, 0, 0);
    run(s, idle, 5);
    stepPlayer(s, { ...idle, jump: true }, DT, [floor]);
    expect(s.vy).toBeGreaterThan(0);
    const vy = s.vy;
    stepPlayer(s, { ...idle, jump: true }, DT, [floor]);
    expect(s.vy).toBeLessThan(vy);
  });

  it('normalise la diagonale', () => {
    const s = createPlayerState(0, 0, 0);
    run(s, idle, 5, [floor]);
    run(s, { ...idle, forward: 1, strafe: 1 }, 120, [floor]);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(MAX_SPEED, 3);
  });

  it('monte une marche basse mais pas un obstacle haut', () => {
    const step = boxFromCenter(0, 0.2, -12, 4, 0.4, 20);
    const s = createPlayerState(0, 0, 0);
    run(s, idle, 5, [floor, step]);
    run(s, { ...idle, forward: 1 }, 120, [floor, step]);
    expect(s.y).toBeCloseTo(0.4, 5);

    const crate = boxFromCenter(0, 0.75, -12, 4, 1.5, 20);
    const t = createPlayerState(0, 0, 0);
    run(t, idle, 5, [floor, crate]);
    run(t, { ...idle, forward: 1 }, 120, [floor, crate]);
    expect(t.y).toBeCloseTo(0, 5);
  });

  it('atteint une caisse de 1 m en sautant', () => {
    const crate = boxFromCenter(0, 0.5, -12, 4, 1, 20);
    const s = createPlayerState(0, 0, 0);
    run(s, idle, 5, [floor, crate]);
    run(s, { ...idle, forward: 1 }, 60, [floor, crate]);
    run(s, { ...idle, forward: 1, jump: true }, 40, [floor, crate]);
    run(s, { ...idle, forward: 1 }, 90, [floor, crate]);
    expect(s.y).toBeCloseTo(1, 5);
  });
});
