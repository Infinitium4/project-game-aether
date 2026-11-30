import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { buildingTypes, type Construction, type ConstructionSlot } from "./construction";
import { createIslandScene } from "./scene";
import { BuildTray, Hud } from "./ui/gameHud";
import { Button, Icon, Modal, Tooltip, type IconName } from "./ui/primitives";
import "./style.css";

function App() {
  const host = useRef<HTMLDivElement>(null);
  const sceneSignal = useRef<AbortSignal>(null);
  const [file, setFile] = useState<File>();
  const [stats, setStats] = useState("");
  const [error, setError] = useState("");
  const [construction, setConstruction] = useState<Construction>();
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [inspectedSlot, setInspectedSlot] = useState<string | null>(null);
  const slots = construction?.slots ?? [];
  const activeSlot = slots.find(slot => slot.id === inspectedSlot);
  const inspectedBuilding = buildingTypes.find(item => item.id === activeSlot?.buildingId);

  useEffect(() => {
    const container = host.current!;
    const controller = new AbortController();
    sceneSignal.current = controller.signal;
    const failed = (event: Event) => setError((event as CustomEvent<string>).detail);
    container.addEventListener("asseterror", failed);
    setError("");
    setStats("");
    setConstruction(undefined);
    setSelected(null);
    setInspectedSlot(null);
    createIslandScene(container, file, setStats, controller.signal, setConstruction, setInspectedSlot).catch(error => {
      if (!controller.signal.aborted) setError(String(error));
    });
    return () => { controller.abort(); container.removeEventListener("asseterror", failed); };
  }, [file]);

  function cancelSelection() {
    setSelected(null);
    setError("");
  }

  useEffect(() => {
    if (!selected || menu || inspectedSlot) return;
    function cancel(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelected(null);
        setError("");
      }
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [selected, menu, inspectedSlot]);

  function selectBuilding(id: string) {
    const type = buildingTypes.find(item => item.id === id)!;
    if (!slots.length) return setError("Aucun emplacement n’est disponible sur cette île.");
    if (!slots.some(slot => slot.radius >= type.slotRadius)) {
      return setError(`${type.label} demande un emplacement d’au moins ${type.slotRadius} m de rayon.`);
    }
    if (!slots.some(slot => slot.phase === "free" && slot.radius >= type.slotRadius)) {
      return setError("Tous les emplacements assez grands sont occupés.");
    }
    setError("");
    setSelected(previous => previous === id ? null : id);
  }

  function chooseSlot(slot: ConstructionSlot) {
    if (!selected) {
      if (slot.buildingId) setInspectedSlot(slot.id);
      else setError("Choisis un bâtiment avant de sélectionner un emplacement.");
      return;
    }
    const type = buildingTypes.find(item => item.id === selected)!;
    if (slot.phase !== "free") return setError("Cet emplacement est déjà occupé.");
    if (slot.radius < type.slotRadius) return setError(`Emplacement trop petit. Rayon nécessaire : ${type.slotRadius} m.`);
    const signal = sceneSignal.current;
    setError("");
    void construction?.place(slot.id, selected).catch(error => {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : String(error));
    });
  }

  return <main className="game" data-theme="sylvaris">
    <Hud onMenu={() => setMenu(true)} inspecting={Boolean(file)} />
    <div className={`world${selected ? " world--placing" : ""}`} onContextMenu={event => {
      if (selected) { event.preventDefault(); cancelSelection(); }
    }}>
      <div className="world__scene" ref={host} />
      {error && <div className="world__feedback" role="alert">
        <span>{error}</span><Button className="ui-button--quiet" onClick={() => setError("")}>Fermer</Button>
      </div>}
      <p className="world__hint">Glisser pour tourner · Molette pour zoomer
        {construction && (construction.saving ? " · Sauvegarde active" : " · Mode local, sans sauvegarde")}
      </p>
    </div>
    <BuildTray slots={slots} selected={selected} onSelect={selectBuilding} onCancel={cancelSelection}
      onSlot={chooseSlot} inspecting={Boolean(file)} />
    {menu && <Modal title="Menu" onClose={() => setMenu(false)}>
      <p>Les ressources, les coûts et le nombre de villageois sont provisoires.</p>
      <label className="file-control">Inspecter un GLB <input type="file" accept=".glb" onChange={event => {
        const picked = event.target.files?.[0];
        if (picked) { setFile(picked); setMenu(false); }
      }} /></label>
      {file && <Button onClick={() => { setFile(undefined); setMenu(false); }}>Revenir à l’île</Button>}
      {stats && <p className="render-stats">{stats}</p>}
    </Modal>}
    {activeSlot && inspectedBuilding && <Modal title={inspectedBuilding.label} onClose={() => setInspectedSlot(null)}>
      <div className="building-info">
        <Icon name={inspectedBuilding.id as IconName} />
        <dl><div><dt>Niveau</dt><dd>{activeSlot.level ?? 1}</dd></div>
          <div><dt>État</dt><dd>{activeSlot.phase === "complete" ? "Terminé" :
            activeSlot.phase === "loading" ? "Chargement" : "En construction"}</dd></div>
          <div><dt>Emplacement</dt><dd>{activeSlot.id.slice(6)}</dd></div></dl>
      </div>
      <div className="modal-actions">
        <Tooltip text="Action prévue pour une prochaine version.">
          {id => <Button aria-disabled="true" aria-describedby={id}>Améliorer</Button>}
        </Tooltip>
        <Tooltip text="Action prévue pour une prochaine version.">
          {id => <Button aria-disabled="true" aria-describedby={id}>Déplacer</Button>}
        </Tooltip>
      </div>
    </Modal>}
  </main>;
}

createRoot(document.getElementById("root")!).render(<App />);
