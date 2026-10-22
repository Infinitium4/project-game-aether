export interface Cosmetic {
  id: string; name: string; description: string; rarity: string;
  color: string; accent: string; price: number | null; shape: string;
}
export interface PassTier { tier: number; coins: number; skin_id: string | null }
export interface CosmeticCatalog {
  season: string; currency: string; xp_per_tier: number; tiers: PassTier[]; skins: Cosmetic[];
}
export interface Economy {
  coins: number; xp: number; equipped_skin: string; owned_skins: string[];
  claimed_tiers: number[]; catalog: CosmeticCatalog;
}
export type EconomyAction = { action: 'claim'; tier: number } | { action: 'buy' | 'equip'; skin_id: string };
