import { describe, expect, it } from 'vitest';
import { createPlayerState, stepPlayer } from '../../player/playerPhysics';
import { solidBoxes } from '../mapTypes';
import { EPSI_NANTES } from './epsiNantes';
import { NANTES_CHATEAU } from './nantesChateau';

/**
 * Régression : le joueur ne doit jamais « se téléporter » (ex. de la terrasse au toit de l'EPSI).
 * Promenades aléatoires déterministes (marche, sprint, sauts) : aucun saut vertical anormal.
 */
function lcg(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

describe('pas de téléportation verticale', () => {
  it('campus EPSI : on ne se retrouve jamais sur le toit (promenade qui avait provoqué le bug)', () => {
    const boxes = solidBoxes(EPSI_NANTES);
    const rnd = lcg(7);
    let maxY = 0;
    let maxRise = 0;
    for (let run = 0; run < 64; run++) {
      const s = createPlayerState(EPSI_NANTES.spawn.x + (rnd() - 0.5) * 20, 0.01, 10 + rnd() * 20);
      let yaw = rnd() * Math.PI * 2;
      for (let i = 0; i < 60 * 40; i++) {
        if (i % 45 === 0) yaw = rnd() * Math.PI * 2;
        const before = s.y;
        stepPlayer(s, { forward: 1, strafe: 0, jump: rnd() < 0.05, sprint: true, yaw }, 1 / 60, boxes);
        maxRise = Math.max(maxRise, s.y - before);
        maxY = Math.max(maxY, s.y);
      }
    }
    expect(maxRise).toBeLessThan(1);
    expect(maxY).toBeLessThan(9.6); // 2e étage (8 m) + un saut
  }, 15_000); // 153,600 physics steps; this is not a wall-clock performance benchmark.

  it('château de Nantes : pas de saut vertical anormal', () => {
    const boxes = solidBoxes(NANTES_CHATEAU);
    const rnd = lcg(11);
    let maxRise = 0;
    for (let run = 0; run < 16; run++) {
      const s = createPlayerState((rnd() - 0.5) * 40, 0.01, 10 + rnd() * 15);
      let yaw = rnd() * Math.PI * 2;
      for (let i = 0; i < 60 * 30; i++) {
        if (i % 45 === 0) yaw = rnd() * Math.PI * 2;
        const before = s.y;
        stepPlayer(s, { forward: 1, strafe: 0, jump: rnd() < 0.05, sprint: true, yaw }, 1 / 60, boxes);
        maxRise = Math.max(maxRise, s.y - before);
      }
    }
    expect(maxRise).toBeLessThan(1);
  });
});
