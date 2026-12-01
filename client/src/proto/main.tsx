import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BUILDINGS, VILLAGERS } from "./catalog";
import { createBuildScene, type ProtoController } from "./buildScene";
import { Logger } from "@babylonjs/core/Misc/logger";
import { GameHud } from "../hud/GameHud";
import { useAetherHud } from "../hud/useAetherHud";
import { clearSavedIsland, readIsland, saveBuilding } from "./save";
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
  const { hud, sceneCallbacks, reset } = useAetherHud(BUILDINGS, VILLAGERS.max);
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
      onBuildStarted: (key, typeId, pose) => {
        sceneCallbacks.onBuildStarted?.(key, typeId);
        if (!savingRef.current) return;
        saveBuilding(typeId, pose).catch(e => {
          if (!abort.signal.aborted) setError(`Sauvegarde refusée : ${e?.message ?? e} Recharge la page pour revoir l'île sauvegardée.`);
        });
      },
    }, abort.signal)
      .then(async c => {
        if (abort.signal.aborted) return;
        controller.current = c;
        setProject(() => c.project);
        // Bâtiments sauvegardés sur le serveur (sans serveur : mode local, sans sauvegarde).
        const saved = await readIsland(abort.signal);
        if (abort.signal.aborted) return;
        savingRef.current = saved !== undefined;
        setSaving(saved !== undefined);
        if (saved?.length) c.restore(saved);
      })
      .catch(e => { if (!abort.signal.aborted) setError(`Impossible de charger le prototype : ${e?.message ?? e}`); });
    return () => { abort.abort(); controller.current = undefined; };
  }, [sceneCallbacks]);

  return (
    <main className="proto">
      <canvas ref={canvasRef} />
      <GameHud
        {...hud}
        ready={ready}
        selectedId={selected}
        status={error || status}
        errors={renderErrors}
        project={project}
        onSelect={id => controller.current?.select(id)}
        onClear={count.placed > 0 ? () => {
          controller.current?.clearIsland();
          reset();
          if (savingRef.current) clearSavedIsland().catch(e => setError(`Sauvegarde : ${e?.message ?? e}`));
        } : undefined}
        help={<>
          <p><b>Boutique</b> : choisis un bâtiment, puis clique sur la grille pour le poser.</p>
          <p><b>R</b> : tourner · <b>Échap</b> ou clic droit : annuler.</p>
          <p>Clic gauche glissé : tourner la vue · clic droit glissé : déplacer · molette : zoom.</p>
          <p>Clique les bulles au-dessus de la ferme, de la mine et du port pour récolter.</p>
          <p><b>Canon de défense</b> : il vise et tire seul sur les navires de la Secte X. <b>T</b> : lancer un raid · <b>M</b> : couper le son.</p>
          {saving !== undefined && <p>{saving
            ? "Sauvegarde active : tes bâtiments restent après un rechargement."
            : "Mode local, sans sauvegarde (le serveur de sauvegarde n'est pas lancé)."}</p>}
        </>}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Prototype />);
