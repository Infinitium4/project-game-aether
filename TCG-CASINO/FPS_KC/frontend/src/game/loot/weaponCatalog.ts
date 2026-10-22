import type { WeaponId } from '../weapons/weaponModels';
import { PISTOL, SHOTGUN, SNIPER, TRAINING_RIFLE, type WeaponConfig } from '../weapons/weaponState';
import { rollRarity, type Rarity } from './rarity';

/** Une arme pouvant tomber d'un coffre. `model` désigne le modèle 3D à afficher. */
export interface LootWeapon {
  id: string;
  name: string;
  rarity: Rarity;
  model: WeaponId;
  config: WeaponConfig;
}

/**
 * Catalogue des armes de coffre : une entrée par arme (nom, rareté, modèle, statistiques).
 * Entrées provisoires, qui réutilisent les trois modèles existants.
 */
export const LOOT_WEAPONS: readonly LootWeapon[] = [
  { id: 'pistol', name: 'PISTOLET', rarity: 'common', model: 'pistol', config: PISTOL },
  { id: 'ak', name: 'AK', rarity: 'rare', model: 'ak', config: TRAINING_RIFLE },
  { id: 'shotgun', name: 'FUSIL À POMPE', rarity: 'epic', model: 'shotgun', config: SHOTGUN },
  { id: 'sniper', name: 'SNIPER', rarity: 'legendary', model: 'sniper', config: SNIPER },
];

/**
 * Tire d'abord la rareté (parmi celles du catalogue), puis une arme de cette rareté. `r1` et
 * `r2` dans [0, 1[ viennent de l'appelant : déterministes (mêmes coffres chez tous) ou aléatoires.
 */
export function rollLootWeapon(r1: number, r2: number, catalog: readonly LootWeapon[] = LOOT_WEAPONS): LootWeapon {
  const rarity = rollRarity(r1, new Set(catalog.map((w) => w.rarity)));
  const pool = catalog.filter((w) => w.rarity === rarity);
  return pool[Math.min(pool.length - 1, Math.floor(r2 * pool.length))]!;
}
