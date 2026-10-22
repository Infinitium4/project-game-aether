import { describe, expect, it } from 'vitest';
import { NET_CHEST_SPOTS, netChestWeapon } from './netChests';
import { rollRarity } from './rarity';

describe('coffres multijoueur', () => {
  it('place les coffres dans l\'arène du serveur', () => {
    expect(NET_CHEST_SPOTS.length).toBeGreaterThan(0);
    for (const s of NET_CHEST_SPOTS) expect(Math.hypot(s.x, s.z)).toBeLessThan(45);
  });

  it('donne la même arme chez tous les joueurs pour un même coffre', () => {
    for (let i = 0; i < NET_CHEST_SPOTS.length; i++) {
      expect(netChestWeapon('match-a', i).id).toBe(netChestWeapon('match-a', i).id);
    }
  });

  it('ne tire que parmi les raretés disponibles', () => {
    expect(rollRarity(0.99, new Set(['rare']))).toBe('rare');
  });
});
