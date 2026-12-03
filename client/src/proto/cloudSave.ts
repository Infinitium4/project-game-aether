// Sauvegarde serveur de la partie. Le jeu garde son état dans le navigateur (localStorage, clés
// « aether… ») ; ce module le recopie sur le serveur (/api/island/save) et le recharge au démarrage.
// Sans serveur (API ou base arrêtée), le navigateur reste la sauvegarde de secours, rien ne bloque.

const STAMP_KEY = "aether-sauvegarde-horodatage";
const ENDPOINT = "/api/island/save";
const PERIOD_MS = 5000;

function gameKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("aether") && k !== STAMP_KEY) keys.push(k);
  }
  return keys.sort();
}
function snapshot(): string {
  const data: Record<string, string> = {};
  for (const k of gameKeys()) data[k] = localStorage.getItem(k) ?? "";
  return JSON.stringify(data);
}
const localStamp = () => Number(localStorage.getItem(STAMP_KEY)) || 0;

/** État de la liaison, affichable pour le débogage : window.aetherSave. */
export const cloudSave = { online: false, lastPush: 0, lastError: "", publicId: "", name: "" };

/** Île d'un autre joueur visitée (?visite=<identifiant public>) : tout est en lecture seule. */
export const visitId = new URLSearchParams(location.search).get("visite") ?? undefined;
export interface VisitedIsland {
  name: string | null; level: number; data: string;
  buildings: unknown[]; serverTime: string; economy: unknown;
}
export let visited: VisitedIsland | undefined;

/** Stockage en mémoire : pendant une visite, le jeu lit l'île visitée et n'écrit rien dans le navigateur. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

async function enterVisit(id: string) {
  const response = await fetch("/api/island/players/" + encodeURIComponent(id), { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("Cette île est introuvable.");
  visited = await response.json() as VisitedIsland;
  const memory = new MemoryStorage();
  const saved = JSON.parse(visited.data || "{}") as Record<string, string>;
  for (const [k, v] of Object.entries(saved)) if (k.startsWith("aether")) memory.setItem(k, v);
  Object.defineProperty(window, "localStorage", { configurable: true, value: memory });
}

/** Ma propre île : identifiant public et pseudo (lus sur le serveur). */
export async function setMyName(name: string) {
  const response = await fetch("/api/island/name", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.detail ?? "Le serveur n’a pas enregistré ce nom.");
  cloudSave.name = body.name;
  cloudSave.publicId = body.publicId;
}

export interface PlayerEntry { id: string; name: string | null; level: number; updatedAt: string; me: boolean }
export async function listPlayers(): Promise<PlayerEntry[]> {
  const response = await fetch("/api/island/players", { cache: "no-store" });
  if (!response.ok) throw new Error("La liste des îles est indisponible (serveur arrêté ?).");
  return (await response.json()).players;
}

/**
 * Au démarrage, avant que le jeu ne lise le navigateur : si le serveur a une partie plus récente que
 * celle du navigateur (jouée ailleurs, ou navigateur vidé), elle remplace l'état local.
 */
export async function restoreFromServer(timeoutMs = 2500): Promise<void> {
  if (visitId) {
    try { await enterVisit(visitId); }
    catch (error) {
      alert((error instanceof Error ? error.message : String(error)) + " Retour sur ton île.");
      location.replace(location.pathname);
      await new Promise(() => {});
    }
    return;
  }
  try {
    const response = await fetch(ENDPOINT, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok || !response.headers.get("content-type")?.includes("json")) return;
    const { data, stamp, publicId, name } = await response.json() as { data: string | null; stamp: number; publicId: string | null; name: string | null };
    cloudSave.online = true;
    cloudSave.publicId = publicId ?? "";
    cloudSave.name = name ?? "";
    if (!data || stamp <= localStamp()) return;
    const saved = JSON.parse(data) as Record<string, string>;
    for (const k of gameKeys()) if (!(k in saved)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(saved)) if (k.startsWith("aether")) localStorage.setItem(k, v);
    localStorage.setItem(STAMP_KEY, String(stamp));
  } catch { /* serveur absent ou lent : on joue sur la sauvegarde du navigateur */ }
}

let pushed = "";
async function push(keepalive = false) {
  const data = snapshot();
  if (data === pushed) return;
  const stamp = Math.max(Date.now(), localStamp() + 1);
  try { localStorage.setItem(STAMP_KEY, String(stamp)); } catch { /* navigation privée */ }
  try {
    const response = await fetch(ENDPOINT, {
      method: "PUT", keepalive, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, stamp }),
    });
    cloudSave.online = response.ok;
    if (response.ok) {
      pushed = data; cloudSave.lastPush = Date.now(); cloudSave.lastError = "";
      const body = await response.json().catch(() => ({}));
      if (body?.publicId) cloudSave.publicId = body.publicId;
    }
    else cloudSave.lastError = "HTTP " + response.status;
  } catch (error) {
    cloudSave.online = false;
    cloudSave.lastError = String(error);
  }
}

/** Recopie l'état du navigateur sur le serveur toutes les 5 s quand il change, et en quittant la page. */
export function startCloudSync() {
  if (visitId) return;
  (window as unknown as { aetherSave: typeof cloudSave }).aetherSave = cloudSave;
  // Ce qui vient d'être restauré est déjà sur le serveur : pas besoin de le renvoyer.
  if (cloudSave.online) pushed = snapshot();
  setInterval(() => void push(), PERIOD_MS);
  const flush = () => void push(true);
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}
