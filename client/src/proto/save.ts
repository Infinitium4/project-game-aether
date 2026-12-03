import type { BuildingPose, RestoredBuilding } from "./buildScene";
import { visited, visitId } from "./cloudSave";

const READ_ONLY = "Tu visites l’île d’un autre joueur : rien n’y est modifiable.";

interface SavedBuilding extends BuildingPose {
  id: string;
  buildingId: string;
  level: number;
  readyAt: string;
}

export interface IslandEconomy {
  balance: number;
  perHour: number;
  capacity: number;
  mines: { id: string; stored: number; version: number }[];
}

interface IslandState {
  buildings: SavedBuilding[];
  serverTime: string;
  economy: IslandEconomy;
}

async function problem(response: Response, fallback: string) {
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch { /* Response may be empty. */ }
  return fallback;
}

export async function readIsland(signal: AbortSignal) {
  let response: Response;
  if (visitId) return visited ? toRestored(visited as unknown as IslandState) : undefined;
  try {
    response = await fetch("/api/island", { signal, cache: "no-store" });
  } catch (error) {
    if (signal.aborted) throw error;
    return undefined;
  }
  if ([502, 503, 504].includes(response.status) ||
      response.headers.get("content-type")?.includes("text/html")) return undefined;
  if (!response.ok) throw new Error(await problem(response, "Impossible de charger la sauvegarde de l’île."));
  return toRestored(await response.json());
}

function toRestored(state: IslandState) {
  const now = Date.parse(state.serverTime);
  const buildings: RestoredBuilding[] = state.buildings.map(b => ({
    id: b.id, buildingId: b.buildingId, slotId: b.slotId ?? undefined, x: b.x, y: b.y, z: b.z, angle: b.angle,
    footprint: b.footprint, remainingMs: Math.max(0, Date.parse(b.readyAt) - now),
  }));
  return { buildings, economy: state.economy };
}

export async function saveBuilding(buildingId: string, pose: BuildingPose, signal: AbortSignal) {
  if (visitId) throw new Error(READ_ONLY);
  const response = await fetch("/api/island/buildings", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ buildingId, ...pose }),
  });
  if (!response.ok) throw new Error(await problem(response, "Le serveur n’a pas enregistré ce bâtiment."));
  const { building, balance, serverTime }: { building: SavedBuilding; balance: number; serverTime: string } = await response.json();
  return { id: building.id, balance, remainingMs: Math.max(0, Date.parse(building.readyAt) - Date.parse(serverTime)) };
}

export async function harvestMine(id: string, version: number) {
  if (visitId) throw new Error(READ_ONLY);
  const response = await fetch("/api/island/buildings/" + encodeURIComponent(id) + "/harvest", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version }),
  });
  if (!response.ok) throw new Error(await problem(response, "La récolte est indisponible."));
  return response.json() as Promise<{ harvested: number; economy: IslandEconomy }>;
}

export async function clearSavedIsland() {
  if (visitId) throw new Error(READ_ONLY);
  const response = await fetch("/api/island/buildings", { method: "DELETE" });
  if (!response.ok) throw new Error(await problem(response, "Le serveur n’a pas vidé l’île."));
}
