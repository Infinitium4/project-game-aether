import { describe, expect, it } from 'vitest';
import { moveAxes, reconcile, ServerClock, SnapshotBuffer, stepPredicted, type Predicted } from './netMath';
import { SERVER } from './protocol';

const fresh = (): Predicted => ({ x: 0, y: 0, z: 0, vy: 0, grounded: true });

describe('moveAxes', () => {
  it('avancer sans rotation va vers -Z', () => {
    const m = moveAxes(0, 1, 0);
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeCloseTo(-1);
  });

  it('cap tourné à gauche : avancer va vers -X, aller à droite vers -Z', () => {
    const yaw = Math.PI / 2;
    expect(moveAxes(yaw, 1, 0).x).toBeCloseTo(-1);
    expect(moveAxes(yaw, 0, 1).z).toBeCloseTo(-1);
  });

  it('la diagonale est normalisée', () => {
    const m = moveAxes(0, 1, 1);
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1);
  });
});

describe('stepPredicted', () => {
  it('avance à la vitesse du serveur', () => {
    const s = fresh();
    for (let i = 0; i < 60; i++) stepPredicted(s, 1, 0, false, 1 / 60);
    expect(s.x).toBeCloseTo(SERVER.speed, 1);
  });

  it('saute puis retombe au sol', () => {
    const s = fresh();
    stepPredicted(s, 0, 0, true, 1 / 60);
    expect(s.y).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) stepPredicted(s, 0, 0, false, 1 / 60);
    expect(s.y).toBe(0);
    expect(s.grounded).toBe(true);
  });

  it('ne dépasse pas les bords de l\'arène', () => {
    const s = fresh();
    for (let i = 0; i < 60 * 20; i++) stepPredicted(s, 1, 0, false, 1 / 60);
    expect(s.x).toBe(SERVER.bound);
  });
});

describe('reconcile', () => {
  it('se rapproche doucement du serveur', () => {
    const s = fresh();
    reconcile(s, { x: 1, y: 0, z: 0 }, { x: 0, z: 0 }, 0);
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(1);
  });

  it('recale d\'un coup si l\'écart est grand', () => {
    const s = fresh();
    reconcile(s, { x: 20, y: 0, z: 5 }, { x: 0, z: 0 }, 0);
    expect(s.x).toBe(20);
    expect(s.z).toBe(5);
  });
});

describe('SnapshotBuffer', () => {
  const p = (x: number) => new Map([['a', { x, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }]]);

  it('reuses output samples without changing snapshots and removes departed players', () => {
    const buffer=new SnapshotBuffer(),original=p(10);
    buffer.push(1000,p(0));buffer.push(1050,original);
    const output=buffer.sample(1025),sample=output.get('a');
    expect(buffer.sample(1030,output)).toBe(output);
    expect(output.get('a')).toBe(sample);
    expect(sample!.x).toBeCloseTo(6);
    expect(original.get('a')!.x).toBe(10);
    buffer.push(1100,new Map());buffer.sample(1100,output);expect(output.size).toBe(0);
  });

  it('interpole entre deux snapshots', () => {
    const b = new SnapshotBuffer();
    b.push(1000, p(0));
    b.push(1050, p(10));
    expect(b.sample(1025).get('a')!.x).toBeCloseTo(5);
  });

  it('extrapole brièvement avec la vitesse, puis plafonne', () => {
    const b = new SnapshotBuffer();
    b.push(1000, new Map([['a', { x: 0, y: 0, z: 0, vx: 10, vy: 0, vz: 0 }]]));
    expect(b.sample(1100).get('a')!.x).toBeCloseTo(1);
    expect(b.sample(5000).get('a')!.x).toBeCloseTo(1.5);
  });

  it('ignore un snapshot plus ancien', () => {
    const b = new SnapshotBuffer();
    b.push(1000, p(0));
    b.push(900, p(99));
    expect(b.sample(1000).get('a')!.x).toBe(0);
  });
});

describe('ServerClock', () => {
  it('suit le temps serveur', () => {
    const c = new ServerClock();
    c.observe(5000, 1000);
    expect(c.now(1500)).toBe(5500);
  });
});
