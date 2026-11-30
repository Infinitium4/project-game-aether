/**
 * Règles de placement, sans Babylon. Les bâtiments se posent librement : seule compte leur
 * emprise au sol, qui ne doit chevaucher aucune autre. Les emplacements BUILD_xx restent une
 * aide (aimantation) ; BUILD_PORT est réservé au port.
 */

// --- Emprises au sol ----------------------------------------------------------------------
export interface Footprint {
  x: number;
  z: number;
  /** Demi-largeur (axe X local du bâtiment), en m. */
  hw: number;
  /** Demi-profondeur (axe Z local du bâtiment), en m. */
  hd: number;
  /** Rotation autour de Y (radians, même sens que rotation.y de Babylon). */
  angle: number;
}

/** Axes X et Z locaux du rectangle dans le repère du monde (rotation.y de Babylon). */
function axes(f: Footprint): [[number, number], [number, number]] {
  const c = Math.cos(f.angle), s = Math.sin(f.angle);
  return [[c, -s], [s, c]];
}

/**
 * Emprise d'un bâtiment posé en (x, z) avec ce cap, à partir de son rectangle englobant local
 * (min/max en X et Z quand il n'est pas tourné, pivot à l'origine).
 */
export function footprintAt(local: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, angle: number): Footprint {
  const cx = (local.minX + local.maxX) / 2, cz = (local.minZ + local.maxZ) / 2;
  const f: Footprint = { x: 0, z: 0, hw: (local.maxX - local.minX) / 2, hd: (local.maxZ - local.minZ) / 2, angle };
  const [ax, az] = axes(f);
  f.x = x + ax[0] * cx + az[0] * cz;
  f.z = z + ax[1] * cx + az[1] * cz;
  return f;
}

/** Les quatre coins, dans l'ordre. */
export function corners(f: Footprint): [number, number][] {
  const [ax, az] = axes(f);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
    f.x + ax[0] * f.hw * i + az[0] * f.hd * j,
    f.z + ax[1] * f.hw * i + az[1] * f.hd * j,
  ]);
}

/** Points répartis sur l'emprise (coins compris), espacés d'environ `step` m. */
export function samplePoints(f: Footprint, step = 2): [number, number][] {
  const [ax, az] = axes(f);
  const nx = Math.max(1, Math.ceil((2 * f.hw) / step)), nz = Math.max(1, Math.ceil((2 * f.hd) / step));
  const out: [number, number][] = [];
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= nz; j++) {
      const u = -f.hw + (2 * f.hw * i) / nx, v = -f.hd + (2 * f.hd * j) / nz;
      out.push([f.x + ax[0] * u + az[0] * v, f.z + ax[1] * u + az[1] * v]);
    }
  }
  return out;
}

/** Vrai si les deux rectangles se chevauchent, avec un écart minimal `gap` (m) entre eux. */
export function overlaps(a: Footprint, b: Footprint, gap = 0) {
  const A = { ...a, hw: a.hw + gap / 2, hd: a.hd + gap / 2 };
  const B = { ...b, hw: b.hw + gap / 2, hd: b.hd + gap / 2 };
  const ca = corners(A), cb = corners(B);
  // Théorème des axes séparateurs : 4 axes (2 par rectangle).
  for (const [x, z] of [...axes(A), ...axes(B)]) {
    const pa = ca.map(([px, pz]) => px * x + pz * z), pb = cb.map(([px, pz]) => px * x + pz * z);
    if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
  }
  return true;
}

/** Vrai si le point (x, z) est dans le rectangle. */
export function contains(f: Footprint, x: number, z: number) {
  const [ax, az] = axes(f);
  const dx = x - f.x, dz = z - f.z;
  return Math.abs(dx * ax[0] + dz * ax[1]) <= f.hw && Math.abs(dx * az[0] + dz * az[1]) <= f.hd;
}

/** Rayon du cercle qui entoure le rectangle. */
export function outerRadius(f: Footprint) {
  return Math.hypot(f.hw, f.hd);
}

// --- Grille de construction (façon Clash of Clans) ----------------------------------------
/** Grille carrée : case (i, k) = carré [ox + i·size, ox + (i+1)·size] × [oz + k·size, …]. */
export interface Grid {
  size: number;
  ox: number;
  oz: number;
}

export const cellKey = (i: number, k: number) => `${i},${k}`;

/**
 * Cases occupées par un bâtiment de n × n cases dont le centre est le plus près possible du point
 * visé : centre sur une intersection si n est pair, au milieu d'une case s'il est impair.
 */
export function snapToGrid(g: Grid, x: number, z: number, n: number) {
  const i0 = Math.round((x - g.ox) / g.size - n / 2) + 0; // + 0 : pas de -0
  const k0 = Math.round((z - g.oz) / g.size - n / 2) + 0;
  const cells: [number, number][] = [];
  for (let i = i0; i < i0 + n; i++) for (let k = k0; k < k0 + n; k++) cells.push([i, k]);
  return { i0, k0, cells, x: g.ox + (i0 + n / 2) * g.size, z: g.oz + (k0 + n / 2) * g.size };
}

/** Garde les cases dont les 8 voisines sont aussi dans l'ensemble, `times` fois (marge de bord). */
export function erode(cells: Set<string>, times: number) {
  let cur = cells;
  for (let t = 0; t < times; t++) {
    const next = new Set<string>();
    for (const key of cur) {
      const [i, k] = key.split(",").map(Number);
      let inside = true;
      for (let di = -1; di <= 1 && inside; di++) for (let dk = -1; dk <= 1; dk++) {
        if (!cur.has(cellKey(i + di, k + dk))) { inside = false; break; }
      }
      if (inside) next.add(key);
    }
    cur = next;
  }
  return cur;
}

// --- Placement ---------------------------------------------------------------------------
export interface PlacedBuilding {
  key: string;
  buildingId: string;
  footprint: Footprint;
  slotId?: string;
}
export interface Slot {
  id: string;
  x: number;
  z: number;
  /** Rayon de l'emplacement en mètres (extras.radius du GLB). */
  radius: number;
  /** Emplacement réservé à un type de bâtiment (BUILD_PORT → "port"). */
  reservedFor?: string;
  /** Bâtiment conseillé par l'île (extras.role_suggere) : il y est accepté même sur terrain accidenté. */
  suggested?: string;
}

export class Placement {
  private readonly occupied = new Map<string, string>();
  private readonly buildings = new Map<string, PlacedBuilding>();
  private nextKey = 0;
  /** Écart minimal entre deux emprises (m). */
  readonly gap: number;
  readonly slots: readonly Slot[];
  /** Distance d'aimantation, en multiples du rayon de l'emplacement. */
  private readonly snapFactor: number;

  constructor(slots: readonly Slot[], snapFactor = 1.6, gap = 0.6) {
    this.slots = slots;
    this.snapFactor = snapFactor;
    this.gap = gap;
  }

  /** Libre : ni pris par un bâtiment aimanté, ni recouvert par l'emprise d'un bâtiment. */
  isFree(slotId: string) {
    const slot = this.slots.find(s => s.id === slotId);
    if (!slot || this.occupied.has(slotId)) return false;
    for (const b of this.buildings.values()) if (contains(b.footprint, slot.x, slot.z)) return false;
    return true;
  }

  /** Bâtiment déjà posé dont l'emprise chevauche celle-ci, ou undefined si la place est libre. */
  collision(footprint: Footprint): PlacedBuilding | undefined {
    for (const b of this.buildings.values()) if (overlaps(b.footprint, footprint, this.gap)) return b;
    return undefined;
  }

  /**
   * Pose un bâtiment. Renvoie sa clé, ou undefined si son emprise touche un autre bâtiment
   * ou si l'emplacement demandé est déjà pris.
   */
  add(buildingId: string, footprint: Footprint, slotId?: string): string | undefined {
    if (this.collision(footprint)) return undefined;
    if (slotId !== undefined && !this.isFree(slotId)) return undefined;
    const key = `b${++this.nextKey}`;
    this.buildings.set(key, { key, buildingId, footprint, slotId });
    if (slotId !== undefined) this.occupied.set(slotId, buildingId);
    return key;
  }

  get placed(): readonly PlacedBuilding[] {
    return [...this.buildings.values()];
  }

  /**
   * Vrai si un bâtiment de ce rayon (m) tient sur cet emplacement. Avec buildingId : un
   * emplacement réservé n'accepte que son type, et un type qui a des emplacements réservés
   * ne va que sur ceux-là.
   */
  fits(slot: Slot, need: number, buildingId?: string) {
    if (buildingId !== undefined) {
      if (slot.reservedFor && slot.reservedFor !== buildingId) return false;
      if (slot.reservedFor !== buildingId && this.slots.some(s => s.reservedFor === buildingId)) return false;
    }
    return slot.radius >= need;
  }

  /** Vrai si au moins un emplacement de l'île (libre ou non) est assez grand pour ce rayon. */
  anySlotFits(need: number, buildingId?: string) {
    return this.slots.some(s => this.fits(s, need, buildingId));
  }

  /**
   * L'emplacement libre le plus proche du point visé et assez grand pour le bâtiment
   * (need = rayon nécessaire en m, 0 = n'importe lequel), ou undefined s'il est trop loin.
   */
  nearestFreeSlot(x: number, z: number, need = 0, buildingId?: string): Slot | undefined {
    let best: Slot | undefined;
    let bestDistance = Infinity;
    for (const slot of this.slots) {
      if (!this.isFree(slot.id) || !this.fits(slot, need, buildingId)) continue;
      const d = Math.hypot(slot.x - x, slot.z - z);
      if (d <= slot.radius * this.snapFactor && d < bestDistance) {
        best = slot;
        bestDistance = d;
      }
    }
    return best;
  }

  /** Occupe l'emplacement sans emprise (ancien mode). Renvoie false s'il est déjà pris ou inconnu. */
  place(slotId: string, buildingId: string) {
    if (!this.isFree(slotId)) return false;
    this.occupied.set(slotId, buildingId);
    return true;
  }

  buildingAt(slotId: string) {
    return this.occupied.get(slotId);
  }

  get count() {
    const free = [...this.occupied.keys()].filter(id => ![...this.buildings.values()].some(b => b.slotId === id));
    return this.buildings.size + free.length;
  }

  clear() {
    this.occupied.clear();
    this.buildings.clear();
  }
}
