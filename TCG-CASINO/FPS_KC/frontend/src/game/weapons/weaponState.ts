export interface WeaponConfig {
  magSize: number;
  /** secondes entre deux tirs */
  fireInterval: number;
  reloadTime: number;
  damage: number;
  /** `false` = un tir par clic (défaut : tir continu) */
  auto?: boolean;
  /** projectiles par tir (défaut : 1) */
  pellets?: number;
  /** dispersion en rad (demi-angle du cône) */
  spread?: number;
  /** munitions illimitées, jamais de rechargement (couteau) */
  infinite?: boolean;
  /** portée (m) d'une arme de mêlée : le tir est un coup, pas une balle */
  melee?: number;
  /** projectile lancé (dégâts de zone) au lieu d'un tir instantané */
  projectile?: 'rocket' | 'grenade';
  /** grossissement en visée (clic droit) */
  aimZoom?: number;
  /** lunette de précision : réticule plein écran, tir précis uniquement en visée */
  scope?: boolean;
}

export const TRAINING_RIFLE: WeaponConfig = {
  magSize: 30,
  fireInterval: 0.11,
  reloadTime: 1.15,
  damage: 1,
  aimZoom: 1.35,
};

export const PISTOL: WeaponConfig = {
  magSize: 12,
  fireInterval: 0.16,
  reloadTime: 0.85,
  damage: 1,
  auto: false,
  aimZoom: 1.25,
};

export const SHOTGUN: WeaponConfig = {
  magSize: 6,
  fireInterval: 0.85,
  reloadTime: 1.7,
  damage: 1,
  auto: false,
  pellets: 8,
  spread: 0.045,
  aimZoom: 1.2,
};

export const SNIPER: WeaponConfig = {
  magSize: 5,
  fireInterval: 1.25,
  reloadTime: 2.4,
  damage: 5,
  auto: false,
  spread: 0.035,
  aimZoom: 4,
  scope: true,
};

export const BAZOOKA: WeaponConfig = {
  magSize: 1,
  fireInterval: 0.6,
  reloadTime: 2.6,
  damage: 0,
  auto: false,
  projectile: 'rocket',
  aimZoom: 1.3,
};

export const GRENADE_LAUNCHER: WeaponConfig = {
  magSize: 4,
  fireInterval: 0.7,
  reloadTime: 2.4,
  damage: 0,
  auto: false,
  projectile: 'grenade',
  aimZoom: 1.25,
};

export const KNIFE: WeaponConfig = {
  magSize: 0,
  fireInterval: 0.42,
  reloadTime: 0,
  damage: 3,
  melee: 2.3,
  infinite: true,
};

/**
 * Logique pure de cadence/munitions. Purement locale (mode entraînement) :
 * en multijoueur, le serveur reste autoritaire sur les munitions.
 */
export class WeaponState {
  ammo: number;
  reloading = false;
  private cooldown = 0;
  private reloadLeft = 0;
  private triggerWasHeld = false;

  constructor(readonly config: WeaponConfig) {
    this.ammo = config.magSize;
  }

  /** Chargeur plein, rechargement annulé (arme ramassée). */
  refill(): void {
    this.ammo = this.config.magSize;
    this.reloading = false;
  }

  startReload(): boolean {
    if (this.config.infinite || this.reloading || this.ammo === this.config.magSize) return false;
    this.reloading = true;
    this.reloadLeft = this.config.reloadTime;
    return true;
  }

  /** Retourne `true` si un tir part pendant ce pas. */
  update(dt: number, triggerHeld: boolean): boolean {
    const pulled = triggerHeld && !this.triggerWasHeld;
    this.triggerWasHeld = triggerHeld;
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading) {
      this.reloadLeft -= dt;
      if (this.reloadLeft <= 0) {
        this.reloading = false;
        this.ammo = this.config.magSize;
      }
      return false;
    }
    if (!triggerHeld || this.cooldown > 0) return false;
    if (this.config.auto === false && !pulled) return false;
    if (this.ammo <= 0 && !this.config.infinite) {
      this.startReload();
      return false;
    }
    if (!this.config.infinite) this.ammo--;
    this.cooldown = this.config.fireInterval;
    return true;
  }
}
