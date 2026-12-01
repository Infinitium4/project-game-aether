// Sauvegarde de l'île sur le serveur (API .NET + PostgreSQL). Sans API (serveur arrêté), le jeu
// reste jouable en mode local, sans sauvegarde.
import type { BuildingPose, RestoredBuilding } from "./buildScene";

interface SavedBuilding extends BuildingPose {
  id: string;
  buildingId: string;
  slotId?: string;
  level: number;
  readyAt: string;
}

interface IslandState {
  buildings: SavedBuilding[];
  serverTime: string;
}

/** Problème renvoyé par l'API (champ detail des réponses d'erreur ASP.NET). */
async function problem(response: Response, fallback: string) {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch { /* réponse sans JSON */ }
  return fallback;
}

/** Vrai si la réponse vient d'un serveur de sauvegarde absent (proxy Vite, page HTML, 503). */
function unavailable(response: Response) {
  return response.status === 502 || response.status === 503 || response.status === 504
    || response.headers.get("content-type")?.includes("text/html") === true;
}

/** Bâtiments sauvegardés, prêts pour restore(), ou undefined si la sauvegarde est indisponible. */
export async function readIsland(signal: AbortSignal): Promise<RestoredBuilding[] | undefined> {
  let response: Response;
  try {
    response = await fetch("/api/island", { signal, cache: "no-store" });
  } catch (error) {
    if (signal.aborted) throw error;
    return undefined;
  }
  if (unavailable(response)) return undefined;
  if (!response.ok) throw new Error(await problem(response, "Impossible de charger la sauvegarde de l'île."));
  const state = await response.json() as IslandState;
  const now = Date.parse(state.serverTime);
  return state.buildings.map(b => ({
    buildingId: b.buildingId, slotId: b.slotId ?? undefined, x: b.x, y: b.y, z: b.z, angle: b.angle,
    footprint: b.footprint, remainingMs: Math.max(0, Date.parse(b.readyAt) - now),
  }));
}

/** Enregistre un chantier lancé par le joueur. Lève une erreur lisible si le serveur refuse. */
export async function saveBuilding(buildingId: string, pose: BuildingPose) {
  const response = await fetch("/api/island/buildings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ buildingId, ...pose }),
  });
  if (!response.ok) throw new Error(await problem(response, "Le serveur n'a pas enregistré ce bâtiment."));
}

/** Retire tous les bâtiments sauvegardés de l'île. */
export async function clearSavedIsland() {
  const response = await fetch("/api/island/buildings", { method: "DELETE" });
  if (!response.ok) throw new Error(await problem(response, "Le serveur n'a pas vidé l'île."));
}
