import type { BuildingPose } from "./buildScene";
import { visitId } from "./cloudSave";
// Progression du joueur : bâtiments débloqués par niveau et tutoriel de départ (joué une seule fois).
// Tout est gardé dans le navigateur (localStorage). Paramètres d'URL de test :
//   ?tuto=1  rejoue le tutoriel    ·    ?tuto=0  le saute

/** Niveau du joueur à partir duquel chaque bâtiment apparaît dans la Boutique. */
export const UNLOCK_LEVEL: Record<string, number> = {
  // Départ : le strict nécessaire, construit pendant le tutoriel.
  "hotel-de-ville": 1, "extracteur": 1, "maison": 1, "canon": 1,
  // Niveau 2 : nourrir le village et creuser le kyber.
  "ferme": 2, "mine-de-cristal": 2,
  // Niveau 3 : armée, défense rapide, commerce (et les bâtiments de Voie, qui demandent en plus un Serment).
  "caserne": 3, "tour-archers": 3, "port": 3, "fonderie-ether": 3, "arbre-sanctuaire": 3,
  // Plus tard.
  "mortier": 4, "dragonnerie": 5,
};

const LEVEL_KEY = "aether-niveau-max-v1";
const TUTO_KEY = "aether-tuto-v1";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* navigation privée */ }
}

// --- Partie : une seule source de vérité pour l'état de départ et la sauvegarde locale -----------
// « aether-partie-v1 » contient les ressources, le niveau, l'XP, les bâtiments posés sans le serveur et
// l'étape du tutoriel. Une nouvelle partie (pas encore de sauvegarde, ou ?tuto=1) efface TOUT l'ancien
// état du navigateur : Voie, gemmes, niveaux des bâtiments, ancien tutoriel.
const PARTIE_KEY = "aether-partie-v1";
const OLD_KEYS = ["aether-voies-v1", "aether-gemmes-v1", "aether.niveaux-canons", LEVEL_KEY, TUTO_KEY];

export interface LocalBuilding extends BuildingPose {
  id: string; buildingId: string;
  /** Fin du chantier (ms, horloge du navigateur). */
  readyAt: number;
}
export interface Partie {
  version: 1;
  economy?: { stock: Record<"cristaux" | "bois" | "pierre", number>; level: number; xp: number };
  buildings: LocalBuilding[];
  /** Étape du tutoriel en cours (absente : pas commencé). */
  tutoStep?: number;
  /** Étapes du tutoriel dont le cadeau a déjà été remis. */
  gifts?: number[];
}

export const newGame = (() => {
  if (visitId) return false;
  const t = new URLSearchParams(location.search).get("tuto");
  return t === "1" || read(PARTIE_KEY) === null;
})();
if (newGame) OLD_KEYS.forEach(k => write(k, null));
// ?tuto=1 ne sert qu'une fois : on le retire de l'adresse, sinon chaque rechargement recommencerait la partie.
if (new URLSearchParams(location.search).get("tuto") === "1") {
  const url = new URL(location.href);
  url.searchParams.delete("tuto");
  history.replaceState(null, "", url);
}

let partieState: Partie = (() => {
  if (newGame) return { version: 1, buildings: [] };
  try {
    const s = JSON.parse(read(PARTIE_KEY) ?? "") as Partie;
    if (s?.version === 1) return { ...s, buildings: s.buildings ?? [] };
  } catch { /* sauvegarde illisible : partie neuve */ }
  return { version: 1, buildings: [] };
})();
const savePartie = () => write(PARTIE_KEY, JSON.stringify(partieState));
savePartie();

export const partie = {
  get state() { return partieState; },
  saveEconomy(e: NonNullable<Partie["economy"]>) { partieState = { ...partieState, economy: e }; savePartie(); },
  addBuilding(b: LocalBuilding) { partieState = { ...partieState, buildings: [...partieState.buildings, b] }; savePartie(); },
  clearBuildings() { partieState = { ...partieState, buildings: [] }; savePartie(); },
  giftGiven(step: number) { return (partieState.gifts ?? []).includes(step); },
  markGift(step: number) { partieState = { ...partieState, gifts: [...(partieState.gifts ?? []), step] }; savePartie(); },
  setTutoStep(step: number | undefined) { partieState = { ...partieState, tutoStep: step }; savePartie(); },
};

let bestLevel = Math.max(1, Number(read(LEVEL_KEY)) || 1);

export const progression = {
  get level() { return bestLevel; },
  noteLevel(level: number) {
    if (level > bestLevel) { bestLevel = level; write(LEVEL_KEY, String(level)); }
  },
  /** Raison pour laquelle le bâtiment est encore verrouillé, ou undefined. */
  lockReason(id: string, level: number): string | undefined {
    const need = UNLOCK_LEVEL[id] ?? 1;
    return Math.max(level, bestLevel) < need ? `Débloqué au niveau ${need}` : undefined;
  },
};

/** Le tutoriel doit-il se jouer à ce chargement ? */
export function tutorialWanted(): boolean {
  if (visitId) return false;
  const param = new URLSearchParams(location.search).get("tuto");
  if (param === "0") return false;
  if (param === "1") return true;
  return read(TUTO_KEY) !== "fini";
}
export function finishTutorial() { write(TUTO_KEY, "fini"); }

/** Événements de la scène écoutés par le tutoriel. */
export type TutoEvent =
  | { kind: "started"; typeId: string }
  | { kind: "finished"; typeId: string; top: { x: number; y: number; z: number } }
  | { kind: "collect"; typeId?: string }
  | { kind: "level"; typeId: string; level: number }
  | { kind: "survivors" }
  | { kind: "raid"; victory: boolean };
const listeners = new Set<(e: TutoEvent) => void>();
export const tutoEvents = {
  emit(e: TutoEvent) { listeners.forEach(l => l(e)); },
  on(l: (e: TutoEvent) => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
