import { useSyncExternalStore } from 'react';

/**
 * Pont simulation -> React. La boucle de jeu ne le met à jour que sur événement
 * (tir, rechargement, touche) ou à basse fréquence (FPS), jamais à chaque frame.
 */
export interface HudState {
  health: number;
  shield: number;
  ammo: number;
  magSize: number;
  weaponName: string;
  /** couleur de rareté de l'arme en main (vide = aucune) */
  weaponColor: string;
  reloading: boolean;
  /** lunette de précision à l'écran, et son grossissement (0 = hors lunette) */
  scoped: boolean;
  scopeZoom: number;
  /** timestamp (ms) du dernier impact sur une cible, 0 si aucun */
  lastHitAt: number;
  targetsDestroyed: number;
  kills: number;
  deaths: number;
  /** adversaires vivants / total (0 / 0 = bots désactivés) */
  botsAlive: number;
  botsTotal: number;
  /** timestamp (ms) du dernier dégât reçu */
  damageAt: number;
  dead: boolean;
  /** cases d'inventaire : icônes (data URL), munitions par arme, arme en main */
  weaponIcons: Record<string, string>;
  weaponAmmo: Record<string, number>;
  activeWeapon: string;
  /** les deux armes portées, dans l'ordre des cases (touches 1 et 2) */
  loadout: string[];
  /** boissons portées (noms de parfum, dans l'ordre des cases) et icônes par parfum */
  drinks: string[];
  drinkIcons: Record<string, string>;
  drinking: boolean;
  /** invite d'interaction (vide = aucune) */
  prompt: string;
  /** dernier objet ramassé et son timestamp (ms) */
  pickupText: string;
  pickupAt: number;
  /** conduite : véhicule occupé, ses PV (0..100 %), vitesse (km/h) et invite « monter » */
  inVehicle: boolean;
  vehicleName: string;
  vehicleHp: number;
  speedKmh: number;
  vehiclePrompt: string;
  fps: number;
  backend: string;
  /** en mode test local, santé/bouclier ne sont pas simulés */
  mode: 'local-training' | 'multiplayer';
}

const initial: HudState = {
  health: 100,
  shield: 100,
  ammo: 0,
  magSize: 0,
  weaponName: '',
  weaponColor: '',
  reloading: false,
  scoped: false,
  scopeZoom: 0,
  lastHitAt: 0,
  targetsDestroyed: 0,
  kills: 0,
  deaths: 0,
  botsAlive: 0,
  botsTotal: 0,
  damageAt: 0,
  dead: false,
  weaponIcons: {},
  weaponAmmo: {},
  activeWeapon: '',
  loadout: [],
  drinks: [],
  drinkIcons: {},
  drinking: false,
  prompt: '',
  pickupText: '',
  pickupAt: 0,
  inVehicle: false,
  vehicleName: '',
  vehicleHp: 100,
  speedKmh: 0,
  vehiclePrompt: '',
  fps: 0,
  backend: '',
  mode: 'local-training',
};

export class HudStore {
  private state: HudState = { ...initial };
  private listeners = new Set<() => void>();

  getSnapshot = (): HudState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  patch(p: Partial<HudState>): void {
    let changed = false;
    for (const k of Object.keys(p) as (keyof HudState)[]) {
      if (this.state[k] !== p[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...p };
    this.listeners.forEach((l) => l());
  }
}

export function useHud(store: HudStore): HudState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
