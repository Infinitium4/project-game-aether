export interface SavedBuilding {
  slotId: string;
  buildingId: string;
  level: number;
  readyAt: string;
}

export interface IslandState {
  buildings: SavedBuilding[];
  serverTime: string;
}

export async function readIsland(signal: AbortSignal): Promise<IslandState | undefined> {
  const response = await fetch("/api/island", { signal, cache: "no-store" });
  if (response.status === 503 || response.status === 502 ||
      response.headers.get("content-type")?.includes("text/html")) return undefined;
  if (!response.ok) throw new Error("Impossible de charger la sauvegarde de l’île.");
  return response.json();
}

export async function saveBuilding(slotId: string, buildingId: string, signal: AbortSignal) {
  const response = await fetch("/api/island/buildings", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slotId, buildingId }),
  });
  if (response.status === 409) throw new Error("Cet emplacement est déjà occupé. Recharge l’île pour voir la sauvegarde.");
  if (!response.ok) throw new Error("Le serveur n’a pas confirmé le placement.");
  return response.json() as Promise<{building: SavedBuilding; serverTime: string}>;
}

export function remainingTime(building: SavedBuilding, serverTime: string) {
  return Math.max(0, Date.parse(building.readyAt) - Date.parse(serverTime));
}
