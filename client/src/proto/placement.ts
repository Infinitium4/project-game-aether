/** Règles de placement, sans Babylon : un emplacement BUILD_xx accepte un seul bâtiment. */
export interface Slot {
  id: string;
  x: number;
  z: number;
  /** Rayon de l'emplacement en mètres (extras.radius du GLB). */
  radius: number;
}

export class Placement {
  private readonly occupied = new Map<string, string>();
  readonly slots: readonly Slot[];
  /** Distance d'aimantation, en multiples du rayon de l'emplacement. */
  private readonly snapFactor: number;

  constructor(slots: readonly Slot[], snapFactor = 1.6) {
    this.slots = slots;
    this.snapFactor = snapFactor;
  }

  isFree(slotId: string) {
    return this.slots.some(s => s.id === slotId) && !this.occupied.has(slotId);
  }

  /** Vrai si un bâtiment de ce rayon (m) tient sur cet emplacement. */
  fits(slot: Slot, need: number) {
    return slot.radius >= need;
  }

  /** Vrai si au moins un emplacement de l'île (libre ou non) est assez grand pour ce rayon. */
  anySlotFits(need: number) {
    return this.slots.some(s => this.fits(s, need));
  }

  /**
   * L'emplacement libre le plus proche du point visé et assez grand pour le bâtiment
   * (need = rayon nécessaire en m, 0 = n'importe lequel), ou undefined s'il est trop loin.
   */
  nearestFreeSlot(x: number, z: number, need = 0): Slot | undefined {
    let best: Slot | undefined;
    let bestDistance = Infinity;
    for (const slot of this.slots) {
      if (this.occupied.has(slot.id) || !this.fits(slot, need)) continue;
      const d = Math.hypot(slot.x - x, slot.z - z);
      if (d <= slot.radius * this.snapFactor && d < bestDistance) {
        best = slot;
        bestDistance = d;
      }
    }
    return best;
  }

  /** Occupe l'emplacement. Renvoie false s'il est déjà pris ou inconnu. */
  place(slotId: string, buildingId: string) {
    if (!this.isFree(slotId)) return false;
    this.occupied.set(slotId, buildingId);
    return true;
  }

  buildingAt(slotId: string) {
    return this.occupied.get(slotId);
  }

  get count() {
    return this.occupied.size;
  }

  clear() {
    this.occupied.clear();
  }
}
