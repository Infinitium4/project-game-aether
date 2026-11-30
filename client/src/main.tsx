import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { buildingTypes, type Construction } from "./construction";
import { createIslandScene } from "./scene";
import "./style.css";

function App() {
  const host = useRef<HTMLDivElement>(null);
  const [file, setFile] = useState<File>();
  const [stats, setStats] = useState("");
  const [error, setError] = useState("");
  const [construction, setConstruction] = useState<Construction>();
  const [buildingId, setBuildingId] = useState(buildingTypes[0].id);
  const building = buildingTypes.find(item => item.id === buildingId)!;

  useEffect(() => {
    const container = host.current!;
    const controller = new AbortController();
    const failed = (event: Event) => setError((event as CustomEvent<string>).detail);
    container.addEventListener("asseterror", failed);
    setError("");
    setStats("");
    setConstruction(undefined);
    createIslandScene(container, file, setStats, controller.signal, setConstruction).catch(error => {
      if (!controller.signal.aborted) setError(String(error));
    });
    return () => { controller.abort(); container.removeEventListener("asseterror", failed); };
  }, [file]);

  return <main>
    <header>
      <h1>Project Aether</h1>
      <p>Glisse pour tourner autour de l’île et utilise la molette pour zoomer.</p>
      <label>Inspecter un GLB <input type="file" accept=".glb" onChange={event => setFile(event.target.files?.[0])} /></label>
      {file && <button onClick={() => setFile(undefined)}>Revenir à l’île</button>}
      <p>{stats}</p>
      {error && <p role="alert">{error}</p>}
      {construction && construction.slots.length > 0 && <section aria-label="Construction">
        <label>Bâtiment <select value={buildingId} onChange={event => setBuildingId(event.target.value)}>
          {buildingTypes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <div className="build-slots">
          {construction.slots.map(slot => <button key={slot.id}
            disabled={slot.phase !== "free" || slot.radius < building.slotRadius}
            onClick={() => {
              setError("");
              construction.place(slot.id, buildingId).catch(error => {
                if (error?.name !== "AbortError") setError("Construction impossible : " + String(error));
              });
            }}>
            {slot.id} · {slot.phase === "complete" ? "occupé" : slot.phase === "building" ? "chantier" :
              slot.phase === "loading" ? "chargement" : slot.radius < building.slotRadius ? "trop petit" : "libre"}
          </button>)}
        </div>
      </section>}
    </header>
    <div ref={host} />
  </main>;
}
createRoot(document.getElementById("root")!).render(<App />);
