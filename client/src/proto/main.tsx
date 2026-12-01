import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BUILDINGS, ISLAND_FILE, islandFileFromUrl, VILLAGERS } from "./catalog";
import { createBuildScene, type ProtoController } from "./buildScene";
import { Logger } from "@babylonjs/core/Misc/logger";
import { GameHud } from "../hud/GameHud";
import { useAetherHud } from "../hud/useAetherHud";
import { clearSavedIsland, harvestMine, readIsland, saveBuilding, type IslandEconomy } from "./save";
import "./proto.css";

/** Erreurs d'affichage (shaders, chargements) recopiées à l'écran pour pouvoir les signaler. */
const renderErrors: string[] = [];
const errorListeners = new Set<() => void>();
function pushError(text: string) {
  if (renderErrors.includes(text) || renderErrors.length > 6) return;
  renderErrors.push(text);
  errorListeners.forEach(l => l());
}
Logger.OnNewCacheEntry = entry => {
  const box = document.createElement("div");
  box.innerHTML = entry;
  const text = box.textContent ?? entry;
  if (/error/i.test(text)) pushError(JSON.stringify(text).slice(1, -1).slice(0, 400));
};
window.addEventListener("error", e => pushError(String(e.message).slice(0, 300)));

function Prototype() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ProtoController>(undefined);
  const [status, setStatus] = useState("Démarrage…");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [count, setCount] = useState({ placed: 0, total: 0 });
  const [, refresh] = useState(0);
  const [project, setProject] = useState<ProtoController["project"]>();
  const [economy, setEconomy] = useState<IslandEconomy>();
  const mutation = useRef(false);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const { hud, sceneCallbacks, reset } = useAetherHud(BUILDINGS, VILLAGERS.max, economy);
  /** undefined : sauvegarde pas encore vérifiée ; true : active ; false : mode local. */
  const [saving, setSaving] = useState<boolean>();
  const savingRef = useRef(false);
  useEffect(() => {
    const l = () => refresh(n => n + 1);
    errorListeners.add(l);
    return () => { errorListeners.delete(l); };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    createBuildScene(canvasRef.current!, {
      onStatus: setStatus,
      onPlacedCount: (placed, total) => setCount({ placed, total }),
      onReady: () => setReady(true),
      onSelectionChange: setSelected,
      ...sceneCallbacks,
      onBuildRequest: async (typeId, pose) => {
        if (mutation.current) throw new Error("Une autre action est en cours.");
        if (!savingRef.current) return undefined;
        mutation.current = true;
        revision.current++;
        setBusy(true);
        try {
          const result = await saveBuilding(typeId, pose, abort.signal);
          if (!abort.signal.aborted) {
            setEconomy(previous => previous && { ...previous, balance: result.balance });
            setError("");
          }
          return result;
        } finally {
          revision.current++;
          mutation.current = false;
          if (!abort.signal.aborted) setBusy(false);
        }
      },
    }, abort.signal)
      .then(async c => {
        if (abort.signal.aborted) return;
        controller.current = c;
        setProject(() => c.project);
        // Bâtiments sauvegardés sur le serveur (sans serveur : mode local, sans sauvegarde).
        const saved = islandFileFromUrl() === ISLAND_FILE ? await readIsland(abort.signal) : undefined;
        if (abort.signal.aborted) return;
        savingRef.current = saved !== undefined;
        setSaving(saved !== undefined);
        setEconomy(saved?.economy);
        if (saved?.buildings.length) c.restore(saved.buildings);
      })
      .catch(e => { if (!abort.signal.aborted) setError(`Impossible de charger le prototype : ${e?.message ?? e}`); });
    return () => { abort.abort(); controller.current = undefined; };
  }, [sceneCallbacks]);

  useEffect(() => {
    if (!saving) return;
    const abort = new AbortController();
    const timer = window.setInterval(async () => {
      if (mutation.current) return;
      const current = revision.current;
      try {
        const saved = await readIsland(abort.signal);
        if (!abort.signal.aborted && saved && current === revision.current) setEconomy(saved.economy);
      } catch {
        // Keep the last confirmed balance while the server is temporarily unavailable.
      }
    }, 5000);
    return () => { abort.abort(); window.clearInterval(timer); };
  }, [saving]);

  async function collect(key: string) {
    const mine = economy?.mines.find(item => item.id === key);
    if (!mine) { hud.onCollect(key); return; }
    if (mutation.current || mine.stored === 0) return;
    mutation.current = true;
    revision.current++;
    try {
      const result = await harvestMine(key, mine.version);
      setEconomy(result.economy);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      revision.current++;
      mutation.current = false;
    }
  }

  return (
    <main className="proto">
      <canvas ref={canvasRef} />
      <GameHud
        {...hud}
        ready={ready && saving !== undefined && !busy}
        selectedId={selected}
        status={error || status}
        errors={renderErrors}
        project={project}
        onSelect={id => controller.current?.select(id)}
        onCollect={key => void collect(key)}
        onClear={count.placed > 0 && !busy ? async () => {
          if (mutation.current) return;
          mutation.current = true;
          revision.current++;
          setBusy(true);
          try {
            if (savingRef.current) {
              await clearSavedIsland();
              setEconomy(previous => previous && { ...previous, mines: [] });
            }
            controller.current?.clearIsland();
            reset();
            setError("");
          } catch (error) {
            setError(error instanceof Error ? error.message : String(error));
          } finally {
            revision.current++;
            mutation.current = false;
            setBusy(false);
          }
        } : undefined}
        help={<>
          <p><b>Boutique</b> : choisis un bâtiment, puis clique sur la grille pour le poser.</p>
          <p><b>R</b> : tourner · <b>Échap</b> ou clic droit : annuler.</p>
          <p>Clic gauche glissé : tourner la vue · clic droit glissé : déplacer · molette : zoom.</p>
          <p>Clique les bulles au-dessus de la ferme, de la mine et du port pour récolter.</p>
          {saving !== undefined && <p>{saving
            ? "Sauvegarde active : tes bâtiments restent après un rechargement."
            : "Mode local, sans sauvegarde pour cette session."}</p>}
        </>}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Prototype />);
