import { describe, expect, it } from 'vitest';
import { KNIFE, SNIPER, WeaponState } from './weaponState';

const cfg = { magSize: 3, fireInterval: 0.1, reloadTime: 0.5, damage: 1 };

describe('WeaponState', () => {
  it('respecte la cadence de tir', () => {
    const w = new WeaponState(cfg);
    expect(w.update(0.016, true)).toBe(true);
    expect(w.update(0.016, true)).toBe(false);
    expect(w.update(0.1, true)).toBe(true);
    expect(w.ammo).toBe(1);
  });

  it('recharge automatiquement à vide', () => {
    const w = new WeaponState(cfg);
    for (let i = 0; i < 3; i++) w.update(0.2, true);
    expect(w.ammo).toBe(0);
    w.update(0.2, true);
    expect(w.reloading).toBe(true);
    w.update(0.6, false);
    expect(w.reloading).toBe(false);
    expect(w.ammo).toBe(3);
  });

  it('ne tire pas pendant la recharge ni avec chargeur plein', () => {
    const w = new WeaponState(cfg);
    expect(w.startReload()).toBe(false);
    w.update(0.2, true);
    expect(w.startReload()).toBe(true);
    expect(w.update(0.2, true)).toBe(false);
  });

  it('arme semi-automatique : un tir par pression de la gâchette', () => {
    const w = new WeaponState({ ...cfg, auto: false });
    expect(w.update(0.2, true)).toBe(true);
    expect(w.update(0.2, true)).toBe(false);
    expect(w.update(0.2, false)).toBe(false);
    expect(w.update(0.2, true)).toBe(true);
  });
});

describe('armes spéciales', () => {
  it('le couteau ne consomme ni ne recharge jamais', () => {
    const w = new WeaponState(KNIFE);
    for (let i = 0; i < 20; i++) expect(w.update(0.5, true)).toBe(true);
    expect(w.ammo).toBe(0);
    expect(w.startReload()).toBe(false);
    expect(w.reloading).toBe(false);
  });

  it('le sniper tire un coup par clic et se vide', () => {
    const w = new WeaponState(SNIPER);
    expect(w.update(0.02, true)).toBe(true);
    expect(w.update(2, true)).toBe(false); // gâchette maintenue : pas de second tir
    w.update(2, false);
    expect(w.update(0.02, true)).toBe(true);
    expect(w.ammo).toBe(SNIPER.magSize - 2);
  });
});
