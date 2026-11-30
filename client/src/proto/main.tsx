import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BUILDINGS } from "./catalog";
import { createBuildScene, type ProtoController } from "./buildScene";
import { Logger } from "@babylonjs/core/Misc/logger";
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
  const [villagers, setVillagers] = useState(0);
  const [, refresh] = useState(0);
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
      onVillagers: setVillagers,
    }, abort.signal)
      .then(c => { if (!abort.signal.aborted) controller.current = c; })
      .catch(e => { if (!abort.signal.aborted) setError(`Impossible de charger le prototype : ${e?.message ?? e}`); });
    return () => { abort.abort(); controller.current = undefined; };
  }, []);

  return (
    <main className="proto">
      <canvas ref={canvasRef} />
      <header className="hud">
        <h1>Aether · prototype de construction</h1>
        <p>{error ? "" : status}</p>
        {error && <p role="alert" className="error">{error}</p>}
        {renderErrors.map(e => <p key={e} className="error small">{e}</p>)}
        <p className="help">Clic gauche glissé : tourner · Clic droit glissé : déplacer · Molette : zoom</p>
      </header>
      <nav className="menu" aria-label="Bâtiments">
        {BUILDINGS.map(b => (
          <button key={b.id} disabled={!ready} aria-pressed={selected === b.id}
            style={{ "--accent": b.color } as React.CSSProperties}
            onClick={() => controller.current?.select(selected === b.id ? undefined : b.id)}>
            {b.label}
          </button>
        ))}
        <span className="count">{count.placed} bâtiment{count.placed > 1 ? "s" : ""} · {villagers} villageois</span>
        <button className="secondary" disabled={!ready || count.placed === 0} onClick={() => controller.current?.clearIsland()}>Vider l'île</button>
      </nav>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Prototype />);
