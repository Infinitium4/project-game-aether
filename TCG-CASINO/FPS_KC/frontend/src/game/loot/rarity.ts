export const RARITIES = ['common', 'rare', 'ultra_rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

export interface RarityInfo {
  label: string;
  /** couleur d'affichage (halo au sol, texte du HUD) */
  color: string;
  /** chance relative de tomber d'un coffre */
  weight: number;
}

export const RARITY: Record<Rarity, RarityInfo> = {
  common: { label: 'COMMUN', color: '#b8c0cc', weight: 35 },
  rare: { label: 'RARE', color: '#3d9bff', weight: 30 },
  ultra_rare: { label: 'ULTRA RARE', color: '#b45cff', weight: 18 },
  epic: { label: 'ÉPIQUE', color: '#ff7a2f', weight: 12 },
  legendary: { label: 'LÉGENDAIRE', color: '#ffd23f', weight: 5 },
};

/** Tire une rareté selon les poids, parmi `available` ; `r` dans [0, 1[. */
export function rollRarity(r: number, available: ReadonlySet<Rarity> = new Set(RARITIES)): Rarity {
  const pool = RARITIES.filter((x) => available.has(x));
  let t = r * pool.reduce((s, x) => s + RARITY[x].weight, 0);
  for (const x of pool) {
    t -= RARITY[x].weight;
    if (t < 0) return x;
  }
  return pool[pool.length - 1] ?? 'common';
}
