/** Bâtiments proposés dans le menu du prototype. Les fichiers viennent de art/exports/batiments/. */
export interface BuildingType {
  id: string;
  label: string;
  /** Modèle terminé (niveau 1). */
  file: string;
  /** Version « en chantier » affichée pendant la construction. */
  siteFile: string;
  color: string;
  /** Rayon d'emplacement nécessaire (m), comparé à extras.radius des ancres BUILD_xx (port). */
  slotRadius: number;
  /** Côté de l'emprise en cases de la grille de construction (GRID_CELL m par case). */
  cells: number;
}

export const BUILDINGS: BuildingType[] = [
  { id: "maison", label: "Maison", file: "batiments/maison.glb", siteFile: "batiments/maison-chantier.glb", color: "#5fc9b0", slotRadius: 5, cells: 4 },
  { id: "ferme", label: "Ferme", file: "batiments/ferme.glb", siteFile: "batiments/ferme-chantier.glb", color: "#d9b85c", slotRadius: 9, cells: 6 },
  { id: "mine-de-cristal", label: "Mine de cristal", file: "batiments/mine-de-cristal.glb", siteFile: "batiments/mine-de-cristal-chantier.glb", color: "#a98be0", slotRadius: 8, cells: 7 },
  // Port aérien : art/exports/port/port.glb (modèle provisoire dans le code s'il manque).
  // Ses points d'amarrage sont les nœuds DOCK_01, DOCK_02… du modèle.
  { id: "port", label: "Port aérien", file: "port/port.glb", siteFile: "port/port-chantier.glb", color: "#6fb6e8", slotRadius: 5, cells: 0 },
  { id: "hotel-de-ville", label: "Hôtel de ville", file: "batiments/hotel-de-ville.glb", siteFile: "batiments/hotel-de-ville-chantier.glb", color: "#e8d9a8", slotRadius: 11, cells: 8 },
];

export const VILLAGER_FILE = "personnages/villageois-base-jeu.glb";
/** Villageois présents au départ, puis ajoutés à chaque maison terminée (jusqu'au maximum). */
export const VILLAGERS = { start: 4, perHouse: 3, max: 40 };
/**
 * Île chargée par défaut, chemin relatif à art/exports/. Pour en essayer une autre sans toucher
 * au code : ajouter ?ile=chemin/vers/ile.glb à l'adresse (ex. /?ile=ile-a-travail/ile-a-texturee.glb).
 */
export const ISLAND_FILE = "ile-a-travail/ile-a-v2.glb";

export function islandFileFromUrl(): string {
  const asked = new URLSearchParams(window.location.search).get("ile");
  return asked && /^[\w\-/]+\.glb$/.test(asked) && !asked.includes("..") ? asked : ISLAND_FILE;
}
/**
 * Bateaux qui s'amarrent à chaque quai du port (nœuds DOCK_xx du modèle), à tour de rôle dans
 * l'ordre de la liste : le premier de la liste arrive en premier. Les fichiers absents sont
 * ignorés ; un quai sans bateau disponible reçoit n'importe quel bateau livré, ou le provisoire.
 */
export const SHIPS_BY_DOCK: Record<string, string[]> = {
  DOCK_01: ["port/bateau-pirate.glb", "port/bateau-galion.glb", "port/bateau-pirate-sombre.glb"],
  DOCK_02: ["port/bateau-caravelle.glb"],
  DOCK_03: ["port/bateau-planeur.glb"],
};

export const ASSET_ROOT = "/proto-assets/";

export function modelUrl(file: string) {
  if (file === ISLAND_FILE) return "/assets/islands/ile-a-v2.glb";
  if (/^batiments\/(maison|mine-de-cristal)(-chantier)?\.glb$/.test(file)) {
    return "/assets/buildings/" + file.slice("batiments/".length);
  }
  return ASSET_ROOT + file;
}
/** Durée de l'échafaudage avant d'afficher le bâtiment terminé (secondes). */
/** Taille d'une case de la grille de construction (m) et marge de bord, en cases. */
export const GRID_CELL = 3;
export const GRID_BORDER = 1;

export const BUILD_SECONDS = 3;
