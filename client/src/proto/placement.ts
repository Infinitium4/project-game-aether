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

  /** L'emplacement libre le plus proche du point visé, ou undefined s'il est trop loin. */
  nearestFreeSlot(x: number, z: number): Slot | undefined {
    let best: Slot | undefined;
    let bestDistance = Infinity;
    for (const slot of this.slots) {
      if (this.occupied.has(slot.id)) continue;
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
