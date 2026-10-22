import { BAZOOKA, GRENADE_LAUNCHER, KNIFE, SNIPER } from '../weapons/weaponState';
import { LOOT_WEAPONS, type LootWeapon } from './weaponCatalog';

/** Armes spéciales du mode entraînement (le multijoueur ne les gère pas : elles ne sont pas dans `LOOT_WEAPONS`). */
const SPECIAL: readonly LootWeapon[] = [
  { id: 'knife', name: 'COUTEAU', rarity: 'common', model: 'knife', config: KNIFE },
  { id: 'sniper', name: 'SNIPER', rarity: 'ultra_rare', model: 'sniper', config: SNIPER },
  { id: 'grenade', name: 'LANCE-GRENADES', rarity: 'epic', model: 'grenade', config: GRENADE_LAUNCHER },
  { id: 'bazooka', name: 'BAZOOKA', rarity: 'legendary', model: 'bazooka', config: BAZOOKA },
];

/** Catalogue de coffres de l'entraînement local : armes classiques + armes spéciales. */
export const TRAINING_WEAPONS: readonly LootWeapon[] = [...LOOT_WEAPONS, ...SPECIAL.filter((w) => !LOOT_WEAPONS.some((l) => l.id === w.id))];
