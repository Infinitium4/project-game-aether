// Améliorations communes à tous les bâtiments (le canon garde ses 10 niveaux propres, voir catalog.ts).
// Règle : un bâtiment ne dépasse pas le niveau de l'Hôtel de ville (le canon : 2 × ce niveau).
import { RESOURCE_IDS, RULES, levelFactor, type Stock } from "../hud/economy";

export const BUILDING_MAX = 5;
/** Durée du chantier pour atteindre chaque niveau (s). Courte pour le prototype, à équilibrer. */
const SECONDS = [0, 0, 10, 20, 35, 50];
/** Réserves ajoutées par niveau d'Hôtel de ville au-delà du premier. */
export const HOTEL_CAPACITY_PER_LEVEL = 1000;

export const upgradeSeconds = (to: number) => SECONDS[Math.min(to, SECONDS.length - 1)];

/** Niveau maximum autorisé pour ce type, selon le niveau de l'Hôtel de ville (0 s'il n'y en a pas). */
export function levelCap(typeId: string, hotelLevel: number, own = BUILDING_MAX): number {
  if (typeId === "hotel-de-ville") return own;
  if (typeId === "canon") return Math.min(own, Math.max(1, hotelLevel * 2));
  return Math.min(own, Math.max(1, hotelLevel));
}

/** Coût pour passer au niveau `to` : le prix de construction × 1,2 au niveau 2, jusqu'à × 3 au niveau 5. */
export function upgradeCost(typeId: string, to: number): Partial<Stock> {
  const base = RULES[typeId]?.cost ?? {};
  const out: Partial<Stock> = {};
  for (const r of RESOURCE_IDS) if (base[r]) out[r] = Math.round(base[r]! * (0.6 + 0.6 * (to - 1)) / 10) * 10;
  return out;
}

/** Ce que change chaque niveau, pour le panneau (valeur au niveau donné). */
export function levelStats(typeId: string, level: number): { label: string; value: string }[] {
  const prod = RULES[typeId]?.produces;
  const f = levelFactor(level);
  const n = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  if (prod) return [
    { label: "Production", value: `${n(prod.perMinute * f)} / min` },
    { label: "Réserve du bâtiment", value: n(prod.storage * f) },
  ];
  if (typeId === "hotel-de-ville") return [
    { label: "Réserves du village", value: `+${n((RULES[typeId].addsCapacity ?? 0) + HOTEL_CAPACITY_PER_LEVEL * (level - 1))}` },
    { label: "Niveau max des bâtiments", value: String(level) },
  ];
  return [{ label: "Taille et finitions", value: `${Math.round(100 * levelScale(level))} %` }];
}

/** Légère croissance visuelle par niveau. */
export const levelScale = (level: number) => 1 + 0.04 * (level - 1);
