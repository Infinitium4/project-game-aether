// Économie de démonstration du HUD Aether (aucune dépendance : réutilisable côté jeu Codex).
// Ressources (identifiants internes gardés pour la sauvegarde) : cristaux = Cristaux kyber (mine),
// bois = Élixir (Extracteurs), pierre = Pièces (ventes automatiques aux marchands des airs, voir
// merchants.ts). Les Gemmes sont à part (proto/gemmes.ts). Les bâtiments producteurs remplissent leur petite réserve ;
// le joueur clique la bulle au-dessus pour récolter. Valeurs provisoires, à équilibrer.

export type ResourceId = "cristaux" | "bois" | "pierre";
export type Stock = Record<ResourceId, number>;

export const RESOURCE_IDS: ResourceId[] = ["bois", "pierre", "cristaux"];
export const RESOURCE_LABELS: Record<ResourceId, string> = { cristaux: "Cristaux kyber", bois: "Élixir", pierre: "Pièces" };

export interface BuildingRules {
  cost: Partial<Stock>;
  /** Expérience gagnée à la fin du chantier. */
  xp: number;
  /** Ressource produite, débit par minute, réserve du bâtiment. */
  produces?: { resource: ResourceId; perMinute: number; storage: number };
  /** Capacité ajoutée aux réserves du village (par ressource). */
  addsCapacity?: number;
}

export const RULES: Record<string, BuildingRules> = {
  "maison": { cost: { bois: 120, pierre: 60 }, xp: 20 },
  // La ferme nourrit le village (et compte pour la Sève du Pacte) ; l'élixir vient des Extracteurs.
  "ferme": { cost: { bois: 150, pierre: 100 }, xp: 30 },
  "extracteur": { cost: { pierre: 150, cristaux: 20 }, xp: 30, produces: { resource: "bois", perMinute: 90, storage: 150 } },
  "mine-de-cristal": { cost: { bois: 250, pierre: 150 }, xp: 40, produces: { resource: "cristaux", perMinute: 100 / 60, storage: 500 } },
  // Le port ne produit plus : les Pièces arrivent avec les ventes aux dirigeables marchands (plus avec un port).
  "port": { cost: { bois: 400, pierre: 250, cristaux: 100 }, xp: 60 },
  "hotel-de-ville": { cost: { bois: 500, pierre: 400, cristaux: 200 }, xp: 80, addsCapacity: 1500 },
  "canon": { cost: { bois: 150, pierre: 250, cristaux: 50 }, xp: 35 },
  "tour-archers": { cost: { bois: 220, pierre: 120, cristaux: 30 }, xp: 35 },
  "mortier": { cost: { bois: 120, pierre: 320, cristaux: 90 }, xp: 45 },
  "caserne": { cost: { bois: 300, pierre: 250, cristaux: 60 }, xp: 50 },
  "dragonnerie": { cost: { bois: 400, pierre: 350, cristaux: 150 }, xp: 70 },
  // Exclusifs des Voies : leur ressource (Éther raffiné, Sève d'Aube) est comptée dans proto/voies.ts.
  "fonderie-ether": { cost: { bois: 300, pierre: 350, cristaux: 120 }, xp: 60 },
  "arbre-sanctuaire": { cost: { bois: 350, pierre: 250, cristaux: 80 }, xp: 60 },
};

export const START_STOCK: Stock = { cristaux: 300, bois: 900, pierre: 600 };
export const BASE_CAPACITY = 2000;
export const BUILDERS = 2;

export const xpForLevel = (level: number) => 60 + level * 40;

export interface Producer { key: string; typeId: string; stored: number; level?: number; }

/** Production et réserve d'un bâtiment amélioré : +35 % par niveau. */
export const levelFactor = (level = 1) => 1 + 0.35 * (level - 1);

export interface EconomyState {
  stock: Stock;
  capacity: number;
  level: number;
  xp: number;
  /** Chantiers en cours (clé → type). */
  sites: Record<string, string>;
  producers: Record<string, Producer>;
}

export function initialEconomy(): EconomyState {
  return { stock: { ...START_STOCK }, capacity: BASE_CAPACITY, level: 1, xp: 0, sites: {}, producers: {} };
}

/** Ressources qui manquent pour payer ce bâtiment (vide si on peut payer). */
export function missing(state: EconomyState, typeId: string): Partial<Stock> {
  const out: Partial<Stock> = {};
  const cost = RULES[typeId]?.cost ?? {};
  for (const r of RESOURCE_IDS) {
    const need = (cost[r] ?? 0) - state.stock[r];
    if (need > 0) out[r] = need;
  }
  return out;
}

/** Raison de refuser un chantier, ou undefined. */
export function refusal(state: EconomyState, typeId: string): string | undefined {
  if (Object.keys(state.sites).length >= BUILDERS) return "Tous les bâtisseurs sont occupés : attends la fin d'un chantier.";
  const lack = missing(state, typeId);
  const parts = RESOURCE_IDS.filter(r => lack[r]).map(r => `${lack[r]} ${RESOURCE_LABELS[r].toLowerCase()}`);
  return parts.length ? `Il manque ${parts.join(", ")}.` : undefined;
}

export function startBuild(state: EconomyState, key: string, typeId: string): EconomyState {
  const cost = RULES[typeId]?.cost ?? {};
  const stock = { ...state.stock };
  for (const r of RESOURCE_IDS) stock[r] = Math.max(0, stock[r] - (cost[r] ?? 0));
  return { ...state, stock, sites: { ...state.sites, [key]: typeId } };
}

export function finishBuild(state: EconomyState, key: string, typeId: string): EconomyState {
  const rules = RULES[typeId];
  const sites = { ...state.sites };
  delete sites[key];
  let { level, xp } = state;
  xp += rules?.xp ?? 0;
  while (xp >= xpForLevel(level)) { xp -= xpForLevel(level); level += 1; }
  const producers = rules?.produces ? { ...state.producers, [key]: { key, typeId, stored: 0 } } : state.producers;
  return { ...state, sites, producers, level, xp, capacity: state.capacity + (rules?.addsCapacity ?? 0) };
}

/** Avance la production de dt secondes. */
export function tick(state: EconomyState, dt: number, saved = false): EconomyState {
  let changed = false;
  const producers: Record<string, Producer> = {};
  for (const p of Object.values(state.producers)) {
    const prod = RULES[p.typeId]?.produces;
    const f = levelFactor(p.level);
    const stored = prod && !(saved && p.typeId === "mine-de-cristal") ? Math.min(prod.storage * f, p.stored + prod.perMinute * f * dt / 60) : p.stored;
    if (stored !== p.stored) changed = true;
    producers[p.key] = { ...p, stored };
  }
  return changed ? { ...state, producers } : state;
}

/** Récolte un bâtiment (limitée par la place dans les réserves). */
export function collect(state: EconomyState, key: string): EconomyState {
  const p = state.producers[key];
  const prod = p && RULES[p.typeId]?.produces;
  if (!p || !prod) return state;
  const room = state.capacity - state.stock[prod.resource];
  const take = Math.min(Math.floor(p.stored), room);
  if (take <= 0) return state;
  return {
    ...state,
    stock: { ...state.stock, [prod.resource]: state.stock[prod.resource] + take },
    producers: { ...state.producers, [key]: { ...p, stored: p.stored - take } },
  };
}

/** Paie un coût quelconque (formation de troupes) : nouvel état, ou la raison du refus. */
export function pay(state: EconomyState, cost: Partial<Stock>): EconomyState | string {
  const lack = RESOURCE_IDS.filter(r => (cost[r] ?? 0) > state.stock[r]);
  if (lack.length) return `Il manque ${lack.map(r => `${(cost[r] ?? 0) - Math.floor(state.stock[r])} ${RESOURCE_LABELS[r].toLowerCase()}`).join(", ")}.`;
  const stock = { ...state.stock };
  for (const r of RESOURCE_IDS) stock[r] -= cost[r] ?? 0;
  return { ...state, stock };
}

export function addResource(state: EconomyState, r: ResourceId, amount: number): EconomyState {
  return { ...state, stock: { ...state.stock, [r]: Math.min(state.capacity, state.stock[r] + amount) } };
}
