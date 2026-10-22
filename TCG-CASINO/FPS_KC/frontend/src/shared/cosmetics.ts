import catalog from '../../../contracts/cosmetics.json';
import type { CosmeticCatalog, Economy, EconomyAction } from '../../../contracts/economy';
import { accountRequest, type SignedIn } from './accounts';
export type { Economy, EconomyAction, Cosmetic } from '../../../contracts/economy';
export const COSMETICS: CosmeticCatalog = catalog;
export const cosmetic = (id: string) => COSMETICS.skins.find(skin => skin.id === id) ?? COSMETICS.skins[0]!;
export const unlockedTier = (xp: number) => Math.min(COSMETICS.tiers.length, Math.floor(xp / COSMETICS.xp_per_tier) + 1);
export const loadEconomy = (account: SignedIn): Promise<Economy> => accountRequest(account.serverUrl, '/api/v2/profile/economy', account.access_token);
export const changeEconomy = (account: SignedIn, action: EconomyAction): Promise<Economy> => accountRequest(account.serverUrl, '/api/v2/profile/economy', account.access_token, 'POST', action);
