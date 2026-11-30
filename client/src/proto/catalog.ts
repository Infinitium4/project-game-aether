/** Bâtiments proposés dans le menu du prototype. Les fichiers viennent de art/exports/batiments/. */
export interface BuildingType {
  id: string;
  label: string;
  /** Modèle terminé (niveau 1). */
  file: string;
  /** Version « en chantier » affichée pendant la construction. */
  siteFile: string;
  color: string;
}

export const BUILDINGS: BuildingType[] = [
  { id: "maison", label: "Maison", file: "batiments/maison.glb", siteFile: "batiments/maison-chantier.glb", color: "#5fc9b0" },
  { id: "ferme", label: "Ferme", file: "batiments/ferme.glb", siteFile: "batiments/ferme-chantier.glb", color: "#d9b85c" },
  { id: "mine-de-cristal", label: "Mine de cristal", file: "batiments/mine-de-cristal.glb", siteFile: "batiments/mine-de-cristal-chantier.glb", color: "#a98be0" },
  { id: "hotel-de-ville", label: "Hôtel de ville", file: "batiments/hotel-de-ville.glb", siteFile: "batiments/hotel-de-ville-chantier.glb", color: "#e8d9a8" },
];

export const VILLAGER_FILE = "personnages/villageois-base-jeu.glb";
/** Villageois présents au départ, puis ajoutés à chaque maison terminée (jusqu'au maximum). */
export const VILLAGERS = { start: 10, perHouse: 2, max: 26 };
export const ISLAND_FILE = "ile-a-travail/ile-a-texturee.glb";
export const ASSET_ROOT = "/proto-assets/";
/** Durée de l'échafaudage avant d'afficher le bâtiment terminé (secondes). */
export const BUILD_SECONDS = 3;
